/**
 * The host side of a networked game (docs/multiplayer-design.md).
 *
 * The host runs the real engine — a `LocalTransport`, exactly the one
 * hotseat uses — and serves every other player from it. That is the whole
 * of Cockatrice's `LocalServer : public Server` lesson: single-player is
 * not a special code path, it is the authority running in-process, and
 * this class is the same authority with sockets attached.
 *
 * What it adds over the local game is only what the network makes
 * necessary:
 *
 *  - **Masking per recipient.** Each peer is sent `stateFor(their seat)`,
 *    never the deciding seat's view and never the raw state.
 *  - **Withholding decisions.** A peer is sent a `DecisionPoint` only when
 *    it is theirs; another seat's option list would say what is in their
 *    hand.
 *  - **Refusing stale answers.** A click made against decision 41 must not
 *    be applied to decision 42.
 *  - **Stand-in card IDs.** A dealt card's ID is its place in the deck
 *    list, so every ID a peer is sent is rewritten first, and the event log
 *    is masked per viewer (`AliasBook`, docs/stand-in-ids-design.md). An
 *    answer comes back in stand-ins and is mapped to the real option here;
 *    one that maps to nothing is refused, so a peer cannot test a guessed
 *    real ID against the engine.
 *
 * Everything else was already true: the engine enumerates every legal
 * option and rejects anything else, so an intent from a peer is validated
 * by the same code that validates a click.
 */

import type { DecisionPoint, SeatId } from "../engine/index.ts";
import { botAgentFor } from "../ui/botagent.ts";
import { addChat } from "../ui/chat.ts";
import { gameEnded } from "../ui/deckcopy.ts";
import type { DeckList } from "../ui/decks.ts";
import type { DropView, DropVote } from "../ui/dropseat.ts";
import {
  castDropVote,
  dropVerdict,
  dropVoter,
  dropWaitOf,
  HOST_VOTER,
  openDropVote,
  waitWords,
} from "../ui/dropseat.ts";
import { decisionsIn } from "../ui/history.ts";
import type { Asking, NudgeView } from "../ui/nudge.ts";
import { NUDGE_AFTER_MS, nudgeNote, nudgeRefusal, trackAsking, withNudge } from "../ui/nudge.ts";
import { colorProblem } from "../ui/profile.ts";
import type { RewindRequest, RewindView } from "../ui/rewindask.ts";
import {
  answerRewind,
  openRewind,
  REWIND_ASK_MS,
  refuser,
  rewindNote,
  rewinds,
  rewindVerdict,
  runRewind,
} from "../ui/rewindask.ts";
import type { DeckSource } from "../ui/newgame.ts";
import type { Ping, PingTarget } from "../ui/ping.ts";
import { PING_GAP_MS, isPingTarget, pingColor, pingRefusal } from "../ui/ping.ts";
import type { DrawOffer, DrawOutcome, DrawView, TimeLeft } from "../ui/tournament.ts";
import {
  DRAW_ASK_MS,
  answerDraw,
  concedeAsks,
  concedeTargets,
  drawAsks,
  drawNote,
  drawVerdict,
  openDraw,
} from "../ui/tournament.ts";
import type { LocalTransport, RewindKind } from "../ui/transport.ts";
import { AliasBook } from "./aliases.ts";
import type {
  ChooseMsg,
  DrawAnswerMsg,
  DrawOfferMsg,
  DropVoteMsg,
  HelloMsg,
  HostChannel,
  HostMessage,
  NudgeMsg,
  PeerMessage,
  PingMsg,
  SyncMsg,
  RewindAnswerMsg,
  SetAutoPassMsg,
  WaitMsg,
  WireDraw,
  WireDrop,
} from "./protocol.ts";
import { PROTOCOL_VERSION } from "./protocol.ts";

interface Connected {
  seat: SeatId;
  channel: HostChannel;
  name: string;
  /** Their name colour, so the host can stamp it on what it relays. */
  chatColor: string | null;
  off: () => void;
}

export class HostSession {
  /** Seat id → the peer playing it. A seat with no entry is played at the
   *  host's own screen, or by an AI, which the transport already handles. */
  private readonly peers = new Map<SeatId, Connected>();
  /**
   * Connections watching rather than playing. Kept in a list rather than
   * the seat map because they hold no seat — there is nothing to key them
   * by, and nothing they can be asked.
   */
  private readonly spectators: HostChannel[] = [];
  private readonly offChanged: () => void;
  private closed = false;

  /**
   * The seats that were held by a PERSON when the game was dealt.
   *
   * Only these can be claimed by somebody arriving mid-game. A seat that
   * was a bot from the start is the table's, not a latecomer's: the other
   * players agreed to a game with that many opponents played that way,
   * and letting a stranger take one over changes the game they sat down
   * to (owner rule). A seat whose player has since left is still in here
   * — it is where they came back to.
   */
  private readonly humanSeats: Set<SeatId>;
  /**
   * Seats whose holder the host REMOVED. A kick is not a disconnection,
   * so the door does not reopen for them.
   */
  private readonly banned = new Set<SeatId>();

  /** Every stand-in this table has handed out. A reload of the host's page
   *  starts a new one, and peers then see every card under a new alias. */
  private readonly aliases = new AliasBook();
  /**
   * Each seated peer's open decision, as it was SENT: the decision's `seq`
   * and the way from each aliased option ID back to the real one. Replaced
   * on every sync, so it can never answer a decision the peer was not shown.
   */
  private readonly answers = new Map<SeatId, { seq: number; real: Map<string, string> }>();

  /**
   * The rewind the table is being asked about, if any: the request, where
   * the rewind lands, and the timer at which silence accepts. One at a
   * time — the buttons are disabled while one is open.
   */
  private rewind: {
    req: RewindRequest;
    target: { decisions: number; events: number };
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private nextRewindId = 1;
  private readonly rewindListeners = new Set<() => void>();
  /** How long the table has to refuse. A constructor option so the tests
   *  need not wait 30 seconds. */
  private readonly rewindAskMs: number;

  /**
   * Seats whose connection closed without Leave, and the player waited for
   * (docs/meialua-ideas-design.md §6.1). While the clock runs, `timer` ends
   * it and `vote` is null; once it has run out, the table votes and
   * `timer` is null. A seat here is in no `peers` entry and has no bot.
   */
  private readonly drops = new Map<
    SeatId,
    {
      name: string;
      endsAt: number;
      timer: ReturnType<typeof setTimeout> | null;
      vote: DropVote | null;
    }
  >();
  private nextDropId = 1;
  private readonly dropListeners = new Set<() => void>();
  /** How long the table waits for a dropped player. Set in the lobby; a
   *  constructor option, so the tests need not wait two minutes. */
  private readonly dropWaitMs: number;

  /**
   * The open decision, for Nudge (docs/meialua-ideas-design.md §5.2): when
   * it was first asked, on this clock, and who has nudged it. Kept current
   * on every change, so a new decision starts its clock when it opens.
   */
  private asking: Asking | null = null;
  private readonly nudgedListeners = new Set<(from: string) => void>();
  /** How long a decision is open before the table may nudge. A
   *  constructor option, so the tests need not wait 20 seconds. */
  private readonly nudgeAfterMs: number;
  /** Ping (docs/meialua-ideas-design.md §6.3): when each seat last
   *  pinged, on this clock, and who hears about it on the host's screen. */
  private readonly lastPing = new Map<SeatId, number>();
  private readonly pingListeners = new Set<(p: Ping) => void>();
  private readonly pingGapMs: number;
  private readonly sharedSeats: ReadonlySet<SeatId>;
  private readonly deckOf: (seat: SeatId) => DeckSource | null;

  /**
   * The decks the table may copy (docs/meialua-ideas-design.md §9.3):
   * the shared seats' dealt decks, and NOTHING until the game has ended —
   * before that a deck list is hidden information. The one answer for
   * the host's own end screen and every guest's sync.
   */
  copyableDecks(): Record<string, DeckList> {
    if (!gameEnded(this.transport.spectatorState().eventLog)) return {};
    const out: Record<string, DeckList> = {};
    for (const [seat, deck] of Object.entries(this.transport.dealtDecks())) {
      if (this.sharedSeats.has(seat)) out[seat] = deck;
    }
    return out;
  }

  /** The host allowed the Hint button at this table (§7.3), fixed at the
   *  deal. Every seat is told in each sync, the host's own screen here. */
  readonly hints: boolean;

  private decksField(): { decks?: Record<string, DeckList> } {
    const decks = this.copyableDecks();
    return Object.keys(decks).length > 0 ? { decks } : {};
  }

  constructor(
    private readonly transport: LocalTransport,
    humanSeats: readonly SeatId[] = [],
    opts: {
      rewindAskMs?: number;
      dropWaitMs?: number;
      nudgeAfterMs?: number;
      pingGapMs?: number;
      /** Seats whose deck the table may copy after the game (§9.3).
       *  Absent means none: a session nobody configured shares nothing. */
      sharedSeats?: readonly SeatId[];
      /** How long a draw offer waits for answers (§9.4.5). */
      drawAskMs?: number;
      /** The table allows the Hint button (§7.3). Absent means no. */
      hints?: boolean;
      /** The deck a seat was dealt, which gives a bot that takes the seat
       *  over its style. Absent means Balanced. */
      deckOf?: (seat: SeatId) => DeckSource | null;
    } = {},
  ) {
    this.deckOf = opts.deckOf ?? (() => null);
    this.hints = opts.hints === true;
    this.sharedSeats = new Set(opts.sharedSeats ?? []);
    this.drawAskMs = opts.drawAskMs ?? DRAW_ASK_MS;
    this.rewindAskMs = opts.rewindAskMs ?? REWIND_ASK_MS;
    this.nudgeAfterMs = opts.nudgeAfterMs ?? NUDGE_AFTER_MS;
    this.pingGapMs = opts.pingGapMs ?? PING_GAP_MS;
    this.trackAsking();
    // Any length a test asks for, but only a lobby choice from a setting.
    this.dropWaitMs =
      typeof opts.dropWaitMs === "number" && opts.dropWaitMs > 0
        ? opts.dropWaitMs
        : dropWaitOf(undefined);
    this.humanSeats = new Set(humanSeats);
    // One subscription for the whole session: every change — a local
    // click, a peer's intent, an AI seat's move, an auto-pass — reaches
    // every peer the same way. Nothing has to remember to broadcast.
    this.offChanged = this.transport.onChanged(() => this.broadcast());
  }

  /** Seats currently played by a connected peer. */
  get connectedSeats(): SeatId[] {
    return [...this.peers.keys()];
  }

  /** Who is at the table, for a lobby to show. */
  get roster(): Array<{ seat: SeatId; name: string }> {
    return [...this.peers.values()].map((p) => ({ seat: p.seat, name: p.name }));
  }

  /**
   * Whether the game is SHARED: a connected peer holds at least one seat.
   * While it is, a rewind asks the table, Load is hidden, and Show all
   * hidden cards is off (docs/meialua-ideas-design.md §2.1). Spectators
   * don't count: they hold no seat and have nothing to lose.
   */
  get shared(): boolean {
    return [...this.peers.values()].some((p) => p.channel.open);
  }

  /** Called whenever the open request changes, so the host's banner
   *  repaints when an answer arrives. */
  onRewindChanged(cb: () => void): () => void {
    this.rewindListeners.add(cb);
    return () => this.rewindListeners.delete(cb);
  }

  /** The open request as the host's own screen sees it, or null. */
  rewindView(): RewindView | null {
    if (!this.rewind) return null;
    const { req } = this.rewind;
    return {
      kind: req.kind,
      toEvent: req.toEvent,
      expiresAt: req.expiresAt,
      role: "host",
      mine: null,
      waiting: req.asked.filter((s) => !(s in req.answers)).length,
      asked: req.asked.length,
    };
  }

  /**
   * The host clicked Undo, Undo action or Restart.
   *
   * A game nobody else is seated at rewinds at once, as hotseat and bot
   * games always have. A shared one asks every seated peer first; bots
   * aren't asked, because a rewind can't harm a bot's interest.
   */
  async askRewind(kind: RewindKind): Promise<void> {
    if (this.closed || this.rewind) return;
    const history = this.transport.history;
    if (!this.shared) {
      await runRewind(history, kind);
      return;
    }
    const target = history.rewindTarget
      ? history.rewindTarget(kind)
      : { decisions: 0, events: 0 };
    const asked = [...this.peers.values()].filter((p) => p.channel.open).map((p) => p.seat);
    const req = openRewind(
      this.nextRewindId++,
      kind,
      target.events,
      asked,
      Date.now(),
      this.rewindAskMs,
    );
    const timer = setTimeout(() => void this.settleRewind(), this.rewindAskMs);
    this.rewind = { req, target, timer };
    this.sendAll({
      type: "rewindAsk",
      id: req.id,
      kind,
      toEvent: req.toEvent,
      expiresInMs: this.rewindAskMs,
    });
    this.emitRewind();
  }

  private onRewindAnswer(channel: HostChannel, msg: RewindAnswerMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    if (!peer || !this.rewind || this.rewind.req.id !== msg.id) return;
    this.rewind.req = answerRewind(this.rewind.req, peer.seat, msg.accept);
    if (rewindVerdict(this.rewind.req, Date.now()) === "pending") this.emitRewind();
    else void this.settleRewind();
  }

  /**
   * End the open request, if its verdict is in. Every table is told first,
   * so no banner is left marking lines the rewind has already removed;
   * then the game rewinds, if it does; then every log gets the note, which
   * lands after the rewind so it sits where the game now is.
   */
  private async settleRewind(): Promise<void> {
    const open = this.rewind;
    if (!open) return;
    const outcome = rewindVerdict(open.req, Date.now());
    if (outcome === "pending") return;
    clearTimeout(open.timer);
    this.rewind = null;
    this.sendAll({ type: "rewindSettled", id: open.req.id, outcome });
    if (rewinds(outcome)) await this.rewindTo(open.req.kind, open.target.decisions);
    const who = refuser(open.req);
    this.transport.note(rewindNote(open.req.kind, outcome, who ? this.nameOf(who) : null));
    this.emitRewind();
  }

  /**
   * Rewind to where the request said, not one step back from wherever the
   * game is now: if somebody moved while the table was answering, the
   * marked lines grew to include it, and that is what the table agreed to.
   */
  private async rewindTo(kind: RewindKind, decisions: number): Promise<void> {
    const history = this.transport.history;
    if (kind === "restart") {
      await history.restart();
      return;
    }
    // In decisions, as `undo` counts: the host may have used the "Play cards
    // by hand" switch while the table was answering.
    const count = decisionsIn(history.snapshot().commands) - decisions;
    if (count > 0) await history.undo(count);
  }

  private nameOf(seat: SeatId): string {
    return this.peers.get(seat)?.name ?? seat;
  }

  /** One message to every seated peer and every spectator. */
  private sendAll(msg: HostMessage): void {
    for (const p of this.peers.values()) if (p.channel.open) p.channel.send(msg);
    for (const c of this.spectators) if (c.open) c.send(msg);
  }

  /** The open request again, for somebody who arrived while it was open —
   *  with the time that is LEFT, as on the first send. */
  private resendRewind(channel: HostChannel): void {
    if (!this.rewind || !channel.open) return;
    const { req } = this.rewind;
    channel.send({
      type: "rewindAsk",
      id: req.id,
      kind: req.kind,
      toEvent: req.toEvent,
      expiresInMs: Math.max(0, req.expiresAt - Date.now()),
    });
  }

  private emitRewind(): void {
    for (const cb of [...this.rewindListeners]) cb();
  }

  /**
   * SHOW ALL HIDDEN CARDS IS OFF WHILE ANYBODY ELSE IS SEATED. The host's
   * transport hands its own screen the whole state when the switch is on,
   * so in a shared game it read every hand (docs/meialua-ideas-design.md
   * §2.1). Turned off here, the moment a peer sits down, and said in every
   * log; the table hides the switch while the game is shared.
   */
  private closeHiddenCards(): void {
    if (!this.transport.isOmniscient) return;
    this.transport.setOmniscient(false);
    this.transport.note("Show all hidden cards is off: another player is seated at this table.");
  }

  /**
   * Take a new connection. The channel is not bound to a seat until the
   * peer says which one it is claiming, because a reconnecting peer names
   * the seat it already had.
   *
   * `dealtTo` is the seat this connection was dealt, when the lobby knows
   * it. If the line dies before its hello, the seat is waited for like any
   * other dropped one: it has a person, and nobody else would ever answer
   * for it. After the hello, `onHello` watches the line.
   */
  accept(channel: HostChannel, dealtTo: SeatId | null = null): void {
    let greeted = false;
    const off = channel.onMessage((msg) => {
      if (msg.type === "hello") greeted = true;
      this.handle(channel, msg, off);
    });
    if (dealtTo === null) return;
    channel.onClose?.(() => {
      if (greeted || this.closed) return;
      // They may have come back on another line, and even gone again, before
      // this one was missed: then the seat is already looked after.
      if (this.peers.has(dealtTo) || this.drops.has(dealtTo)) return;
      if (this.transport.botNames()[dealtTo] !== undefined) return;
      off();
      this.dropSeat(dealtTo, dealtTo);
    });
  }

  private handle(channel: HostChannel, msg: PeerMessage, off: () => void): void {
    if (this.closed) return;
    if (msg.type === "hello") this.onHello(channel, msg, off);
    else if (msg.type === "choose") this.onChoose(channel, msg);
    // The conversation carries on into the game on the same channel: the
    // host is still the only relay, so the order is still one order
    // (src/ui/chat.ts).
    else if (msg.type === "chat") {
      const who = [...this.peers.values()].find((p) => p.channel === channel);
      // A chat ban is enforced HERE, at the relay, not on the sender's
      // client — a banned player's browser has no reason to cooperate.
      // They are not told, and nothing of theirs reaches anybody.
      if (who && this.chatBanned.has(who.seat)) return;
      this.say(msg.text, who?.name ?? "someone", false, who?.chatColor ?? null);
    }
    else if (msg.type === "setColor") {
      // The colour this player is written in from now on. The host stamps
      // every relayed line from what IT recorded, so a colour picked
      // mid-game has to be sent — see SetColorMsg.
      const who = [...this.peers.values()].find((p) => p.channel === channel);
      if (who) who.chatColor = msg.color && !colorProblem(msg.color) ? msg.color : null;
    }
    // A peer that says goodbye mid-game leaves its seat to a bot rather
    // than to nobody — see `onLeave`.
    else if (msg.type === "leave") this.onLeave(channel);
    else if (msg.type === "rewindAnswer") this.onRewindAnswer(channel, msg);
    else if (msg.type === "dropVote") this.onDropVote(channel, msg);
    else if (msg.type === "nudge") this.onNudge(channel, msg);
    else if (msg.type === "wait") this.onWait(channel, msg);
    else if (msg.type === "setAutoPass") this.onSetAutoPass(channel, msg);
    else if (msg.type === "ping") this.onPing(channel, msg);
    else if (msg.type === "drawOffer") this.onDrawOffer(channel, msg);
    else if (msg.type === "drawAnswer") this.onDrawAnswer(channel, msg);
  }

  // --- wait (docs/meialua-ideas-design.md §4.7) ----------------------------

  /**
   * A seated guest presses Wait on the pass clock. The clock is the
   * transport's, and the transport's `extendPassClock` is the one place
   * that decides: the decision `seq` names must still be the open one, it
   * must be THIS peer's own, a clock must be running on it and it must not
   * have been extended already. Anything else is ignored quietly, with no
   * ack: the press carries no request id, and the only one who could be
   * told is somebody pressing a button that was already gone.
   *
   * The sender's seat comes from the connection, never from the message,
   * so a guest cannot ask for time on anybody else's decision. Idempotent
   * on the decision by the transport's own record, so a message delivered
   * twice, or one arriving after the clock was re-armed, adds nothing.
   */
  private onWait(channel: HostChannel, msg: WaitMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    // A spectator holds no seat, so has nothing to wait for. `seq` is data
    // off the wire: a number or nothing.
    if (!peer || typeof msg.seq !== "number") return;
    this.transport.extendPassClock(msg.seq, peer.seat);
  }

  // --- auto-pass (docs/meialua-ideas-design.md §4.4) ----------------------

  /**
   * A seated guest's auto-pass for its own seat: the lone-pass toggle and
   * the standing switches. Before this message a guest's toggle was stored
   * on its own screen and never reached the host, so it did nothing.
   *
   * The seat comes from the connection, never from the message, so a guest
   * cannot set anybody else's. Every field is data off the wire: a
   * malformed message is ignored whole, with no ack. Ids arrive as this
   * peer's stand-ins and are mapped back through the alias book;
   * `setPassSwitches` then keeps only minions the seat controls and cards
   * in its hand.
   */
  private onSetAutoPass(channel: HostChannel, msg: SetAutoPassMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    // A spectator holds no seat, so has no auto-pass to set.
    if (!peer || typeof msg.on !== "boolean") return;
    // `endPhase` is passed on exactly as it came, absent included:
    // `cleanPassSwitches` reads an absent field (a guest on an older version)
    // as off, and refuses a present one that is not a boolean.
    const switches = {
      undirected: msg.undirected,
      onlyBlockers: msg.onlyBlockers,
      skipCards: msg.skipCards,
      endPhase: msg.endPhase,
    };
    // The switches first, so a refused shape sets nothing at all.
    if (!this.transport.setPassSwitches(peer.seat, switches, (id) => this.aliases.real(id))) return;
    this.transport.setAutoPass(peer.seat, msg.on);
  }

  // --- ping (docs/meialua-ideas-design.md §6.3) ---------------------------

  /** Called for every ping played, with a card under its REAL id: the
   *  host's own screen draws the real state. */
  onPinged(cb: (p: Ping) => void): () => void {
    this.pingListeners.add(cb);
    return () => this.pingListeners.delete(cb);
  }

  /** The host pings from its own seat. A card is named by its real id. */
  ping(target: PingTarget, from: SeatId, color: string | null): void {
    if ("seat" in target) return this.playPing(target, from, color);
    const alias = this.aliases.known(target.card);
    if (alias !== undefined) this.playPing({ card: alias }, from, color);
  }

  private onPing(channel: HostChannel, msg: PingMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    // A spectator holds no seat, so has no colour at the table to ping in.
    if (!peer || !isPingTarget(msg.target)) return;
    this.playPing(msg.target, peer.seat, peer.chatColor);
  }

  /**
   * Check a ping and send it to every table. `target` names a card by its
   * stable alias, which is the id every guest and spectator knows a
   * face-up card by; only the host's own screen needs the real id back.
   * Refused quietly, and never logged.
   */
  private playPing(target: PingTarget, from: SeatId, color: string | null): void {
    if (this.closed) return;
    const now = Date.now();
    const spectator = this.transport.spectatorState();
    const refused = pingRefusal(
      target,
      {
        lastAt: this.lastPing.get(from) ?? null,
        now,
        seats: spectator.seats.map((s) => s.id),
        isPublic: (alias) => this.aliases.publicAliases(spectator).has(alias),
      },
      this.pingGapMs,
    );
    if (refused !== null) return;
    this.lastPing.set(from, now);
    const ping: Ping = { target, from: this.nameOf(from), color: pingColor(color) };
    const msg: HostMessage = { type: "pinged", ...ping };
    for (const p of this.peers.values()) if (p.channel.open) p.channel.send(msg);
    for (const c of this.spectators) if (c.open) c.send(msg);
    const real = "card" in target ? this.aliases.real(target.card) : undefined;
    const mine: Ping = real === undefined ? ping : { ...ping, target: { card: real } };
    for (const cb of [...this.pingListeners]) cb(mine);
  }

  // --- nudge (docs/meialua-ideas-design.md §5.2) --------------------------

  /** The open decision, brought up to date: a new `seq` starts the clock
   *  and the nudges again. */
  private trackAsking(dp: DecisionPoint | null = this.closed ? null : this.transport.decision()): Asking | null {
    this.asking = trackAsking(this.asking, this.closed ? null : dp, Date.now());
    return this.asking;
  }

  /**
   * Whether a PERSON who can hear a nudge plays this seat: a connected
   * peer, or the host's own screen. Not a bot, and not a dropped seat,
   * whose player can't hear it (§6.1).
   */
  private isPerson(seat: SeatId): boolean {
    if (this.transport.agentSeats[seat] || this.drops.has(seat)) return false;
    const peer = this.peers.get(seat);
    if (peer) return peer.channel.open;
    // A seat no peer holds is the host's own, unless a guest was dealt it
    // and hasn't sat down yet.
    return !this.humanSeats.has(seat);
  }

  /** Called when somebody nudges the host's own seat, with their name. */
  onNudged(cb: (from: string) => void): () => void {
    this.nudgedListeners.add(cb);
    return () => this.nudgedListeners.delete(cb);
  }

  /** The open decision as the host's own screen sees it, or null when no
   *  person is asked. `localSeat` is the host's seat. */
  nudgeView(localSeat: SeatId | null): NudgeView | null {
    // Kept current by `broadcast`, which runs on every change: building
    // the decision again on every repaint would cost a decision each time.
    const asking = this.asking;
    if (!asking || !this.isPerson(asking.seat)) return null;
    return {
      seat: asking.seat,
      askedAt: asking.at,
      sent: localSeat !== null && asking.nudgedBy.has(localSeat),
    };
  }

  /** The host nudges the player deciding `seq`, from its own seat. */
  nudge(seq: number, from: SeatId): void {
    this.playNudge(seq, from);
  }

  private onNudge(channel: HostChannel, msg: NudgeMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    // A spectator holds no seat, so has nobody to nudge as.
    if (peer) this.playNudge(msg.seq, peer.seat);
  }

  /**
   * Check a nudge and play it: the alert on the asked player's table, and
   * a line in every log. Refused quietly: a nudge is a courtesy, and the
   * only one who could be told is somebody pressing a button too soon.
   */
  private playNudge(seq: number, from: SeatId): void {
    if (this.closed) return;
    const asking = this.trackAsking();
    if (!asking) return;
    const refused = nudgeRefusal(
      asking,
      seq,
      from,
      this.isPerson(asking.seat),
      Date.now(),
      this.nudgeAfterMs,
    );
    if (refused !== null) return;
    this.asking = withNudge(asking, from);
    const fromName = this.nameOf(from);
    const target = this.peers.get(asking.seat);
    if (target) {
      target.channel.send({ type: "nudged", from: fromName });
    } else {
      for (const cb of [...this.nudgedListeners]) cb(fromName);
    }
    // The note emits on the transport, so every table repaints and the
    // button the nudger pressed shows it was sent.
    this.transport.note(nudgeNote(fromName, this.nameOf(asking.seat)));
  }

  /** The open decision as one peer's sync carries it, or nothing. */
  private askingField(seat: SeatId | null): Pick<SyncMsg, "asking"> {
    const asking = this.asking;
    if (!asking || !this.isPerson(asking.seat)) return {};
    return {
      asking: {
        seq: asking.seq,
        seat: asking.seat,
        forMs: Math.max(0, Date.now() - asking.at),
        nudged: seat !== null && asking.nudgedBy.has(seat),
      },
    };
  }

  // --- dropped seats (docs/meialua-ideas-design.md §6.1) -----------------

  /** Called whenever a dropped seat's clock or vote changes, so the host's
   *  banner repaints when a vote arrives. */
  onDropChanged(cb: () => void): () => void {
    this.dropListeners.add(cb);
    return () => this.dropListeners.delete(cb);
  }

  /** Every dropped seat as the host's own screen sees it. */
  dropViews(): DropView[] {
    return [...this.drops].map(([seat, d]) => ({
      seat,
      name: d.name,
      endsAt: d.vote ? null : d.endsAt,
      voteId: d.vote?.id ?? null,
      mine: d.vote?.votes[HOST_VOTER] ?? null,
      canVote: d.vote !== null,
    }));
  }

  /** The host's own vote. */
  voteDrop(seat: SeatId, bot: boolean): void {
    this.castDrop(seat, HOST_VOTER, bot);
  }

  /**
   * A seated peer's connection closed without Leave. The seat waits for
   * them, with no bot: a bot now would play the turns of somebody whose
   * router blinked. Every table sees the clock.
   */
  private onDrop(peer: Connected): void {
    peer.off();
    this.peers.delete(peer.seat);
    // A voter who dropped no longer counts in anybody else's vote.
    this.leaveVotes(peer.seat);
    this.dropSeat(peer.seat, peer.name);
  }

  /** Nobody is on the line for this seat: start its clock and say so. */
  private dropSeat(seat: SeatId, name: string): void {
    if (this.goneAfterEnd(name)) return;
    this.drops.set(seat, { name, endsAt: 0, timer: null, vote: null });
    this.startDropClock(seat);
    this.transport.note(
      `${name} lost connection. The table waits ${waitWords(this.dropWaitMs)} for them to come back.`,
    );
    this.emitDrop();
  }

  private startDropClock(seat: SeatId): void {
    const drop = this.drops.get(seat);
    if (!drop) return;
    drop.endsAt = Date.now() + this.dropWaitMs;
    drop.vote = null;
    drop.timer = setTimeout(() => this.openDropVote(seat), this.dropWaitMs);
  }

  /** The clock ran out: every connected player votes, the host included. */
  private openDropVote(seat: SeatId): void {
    const drop = this.drops.get(seat);
    if (!drop || this.closed) return;
    drop.timer = null;
    const voters = [HOST_VOTER, ...[...this.peers.values()].filter((p) => p.channel.open).map((p) => p.seat)];
    drop.vote = openDropVote(this.nextDropId++, voters);
    this.transport.note(
      `${drop.name} hasn't come back. The table votes: give ${seat} to a bot, or wait longer.`,
    );
    this.emitDrop();
  }

  private onDropVote(channel: HostChannel, msg: DropVoteMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    if (!peer) return;
    const seat = [...this.drops].find(([, d]) => d.vote?.id === msg.id)?.[0];
    if (seat !== undefined) this.castDrop(seat, peer.seat, msg.bot);
  }

  private castDrop(seat: SeatId, voter: string, bot: boolean): void {
    const drop = this.drops.get(seat);
    if (!drop?.vote) return;
    drop.vote = castDropVote(drop.vote, voter, bot);
    this.settleDrop(seat);
  }

  /** Take a departed voter out of every open vote, then see where each
   *  stands: a vote they were holding up may now be decided. */
  private leaveVotes(voter: string): void {
    for (const [seat, drop] of this.drops) {
      if (!drop.vote) continue;
      drop.vote = dropVoter(drop.vote, voter);
      this.settleDrop(seat);
    }
  }

  /** End a vote whose verdict is in. A bot takes the seat by the same path
   *  Leave uses; waiting longer starts the clock again. */
  private settleDrop(seat: SeatId): void {
    const drop = this.drops.get(seat);
    if (!drop?.vote) return;
    const verdict = dropVerdict(drop.vote);
    if (verdict === "pending") {
      this.emitDrop();
      // A vote changes no game state, so the peers' banners need a sync.
      this.broadcast();
      return;
    }
    if (verdict === "bot") {
      this.drops.delete(seat);
      this.takeOver(seat, drop.name, "lost connection and the table voted for a bot");
    } else {
      this.startDropClock(seat);
      this.transport.note(
        `The table voted to wait ${waitWords(this.dropWaitMs)} more for ${drop.name}.`,
      );
    }
    this.emitDrop();
  }

  /** A dropped player is back: the clock or vote ends. */
  private endDrop(seat: SeatId): boolean {
    const drop = this.drops.get(seat);
    if (!drop) return false;
    if (drop.timer) clearTimeout(drop.timer);
    this.drops.delete(seat);
    this.emitDrop();
    return true;
  }

  private wireDrops(): WireDrop[] {
    const now = Date.now();
    return [...this.drops].map(([seat, d]) =>
      d.vote
        ? { seat, name: d.name, voteId: d.vote.id }
        : { seat, name: d.name, clockMs: Math.max(0, d.endsAt - now) },
    );
  }

  private emitDrop(): void {
    // The time limit stops while anybody is dropped, as a judge extends a
    // table's time (VEKN 2.8, 3.3.3; §9.4.4). It emits only on a change.
    if (!this.closed) this.transport.pauseTimeLimit(this.drops.size > 0);
    // A person who dropped can't answer a draw offer, and a bot taking the
    // seat never agrees: the offer is off (§9.4.5).
    if (this.drawOpen && this.drops.size > 0) this.endDraw("refused", null);
    for (const cb of [...this.dropListeners]) cb();
  }

  // --- draw by agreement (docs/meialua-ideas-design.md §9.4.5) -------------

  private readonly drawAskMs: number;
  private drawOpen: { offer: DrawOffer; timer: ReturnType<typeof setTimeout> } | null = null;
  private nextDrawId = 1;
  private readonly drawListeners = new Set<() => void>();

  onDrawChanged(cb: () => void): () => void {
    this.drawListeners.add(cb);
    return () => this.drawListeners.delete(cb);
  }

  /** The seats an offer from `from` would ask, or null when it can't be
   *  made (`drawAsks`). The one question, for the button and the message. */
  drawAsksFor(from: SeatId): SeatId[] | null {
    if (this.closed || this.drawOpen) return null;
    const state = this.transport.view();
    return drawAsks(state.seats, from, {
      tournament: state.tournament !== undefined,
      over: this.transport.decision() === null,
      isPerson: (s) => this.isPerson(s),
    });
  }

  /** `from` offers a draw. The host's own seat calls this directly. */
  offerDraw(from: SeatId): void {
    const asked = this.drawAsksFor(from);
    if (!asked) return;
    const offer = openDraw(this.nextDrawId++, from, asked, Date.now(), this.drawAskMs);
    const timer = setTimeout(() => this.settleDraw(), this.drawAskMs);
    this.drawOpen = { offer, timer };
    this.transport.note(`${this.nameOf(from)} offers a draw (VEKN 3.6). Everyone still in must agree.`);
    this.emitDraw();
  }

  /** The seats an offer from `from` to concede to `winner` would ask, or
   *  null when it can't be made (`concedeAsks`, §9.4.9). */
  concedeAsksFor(from: SeatId, winner: SeatId): SeatId[] | null {
    if (this.closed || this.drawOpen) return null;
    return concedeAsks(this.transport.view().seats, from, winner, this.agreementRules());
  }

  /** Every seat `from` may offer to concede to now. */
  concedeTargetsFor(from: SeatId): SeatId[] {
    if (this.closed || this.drawOpen) return [];
    return concedeTargets(this.transport.view().seats, from, this.agreementRules());
  }

  private agreementRules(): { tournament: boolean; over: boolean; isPerson: (s: SeatId) => boolean } {
    return {
      tournament: this.transport.view().tournament !== undefined,
      over: this.transport.decision() === null,
      isPerson: (s) => this.isPerson(s),
    };
  }

  /** `from` offers to concede to `winner` (VEKN 3.5). It shares the draw's
   *  slot and agreement step; with two left nobody is asked, and it ends
   *  the game at once. The host's own seat calls this directly. */
  offerConcession(from: SeatId, winner: SeatId): void {
    const asked = this.concedeAsksFor(from, winner);
    if (!asked) return;
    const offer = openDraw(this.nextDrawId++, from, asked, Date.now(), this.drawAskMs, winner);
    const timer = setTimeout(() => this.settleDraw(), this.drawAskMs);
    this.drawOpen = { offer, timer };
    if (asked.length > 0) {
      this.transport.note(
        `${this.nameOf(from)} offers to concede to ${this.nameOf(winner)} (VEKN 3.5). Everyone else still in must agree.`,
      );
    }
    this.settleDraw();
  }

  /** An answer to the open offer. The host's own seat calls this directly. */
  answerDraw(seat: SeatId, accept: boolean): void {
    if (!this.drawOpen) return;
    this.drawOpen.offer = answerDraw(this.drawOpen.offer, seat, accept);
    this.settleDraw();
  }

  /** The open offer as one client's table shows it. */
  drawView(local: SeatId | null): DrawView | null {
    if (!this.drawOpen) return null;
    const { offer } = this.drawOpen;
    const answered = local !== null && local in offer.answers ? offer.answers[local]! : null;
    return {
      winner: offer.winner ? this.nameOf(offer.winner) : null,
      from: this.nameOf(offer.from),
      mine: offer.from === local,
      canAnswer: local !== null && offer.asked.includes(local) && answered === null,
      answered,
      waiting: offer.asked.filter((s) => !(s in offer.answers)).length,
      expiresAt: offer.expiresAt,
    };
  }

  private onDrawOffer(channel: HostChannel, msg: DrawOfferMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    if (!peer) return;
    if (msg.concedeTo === undefined) this.offerDraw(peer.seat);
    else if (typeof msg.concedeTo === "string") this.offerConcession(peer.seat, msg.concedeTo);
  }

  private onDrawAnswer(channel: HostChannel, msg: DrawAnswerMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    if (!peer || this.drawOpen?.offer.id !== msg.id || typeof msg.accept !== "boolean") return;
    this.answerDraw(peer.seat, msg.accept);
  }

  private settleDraw(): void {
    if (!this.drawOpen) return;
    const verdict = drawVerdict(this.drawOpen.offer, Date.now());
    if (verdict === "pending") {
      this.emitDraw();
      return;
    }
    const { offer } = this.drawOpen;
    const refusedBy = offer.asked.find((s) => offer.answers[s] === false) ?? null;
    this.endDraw(verdict, refusedBy);
  }

  /** Close the offer, say how it ended, and on agreement end the game. */
  private endDraw(outcome: DrawOutcome, refusedBy: SeatId | null): void {
    const open = this.drawOpen;
    if (!open) return;
    clearTimeout(open.timer);
    this.drawOpen = null;
    const { winner } = open.offer;
    const note = drawNote(
      outcome,
      this.nameOf(open.offer.from),
      refusedBy ? this.nameOf(refusedBy) : null,
      winner ? this.nameOf(winner) : null,
    );
    if (note) this.transport.note(note);
    // Still a game to end: a draw agreed as the last oust landed is moot.
    if (outcome === "agreed" && this.transport.decision() !== null) {
      void (winner ? this.transport.concede(winner) : this.transport.agreeDraw());
    }
    this.emitDraw();
  }

  /** The offer changes no game state, so the peers' banners need a sync. */
  private emitDraw(): void {
    for (const cb of [...this.drawListeners]) cb();
    this.broadcast();
  }

  private concedeField(seat: SeatId): { mayConcedeTo?: SeatId[] } {
    const targets = this.concedeTargetsFor(seat);
    return targets.length > 0 ? { mayConcedeTo: targets } : {};
  }

  private drawField(): { draw?: WireDraw } {
    if (!this.drawOpen) return {};
    const { offer } = this.drawOpen;
    return {
      draw: {
        id: offer.id,
        from: offer.from,
        waiting: offer.asked.filter((s) => !(s in offer.answers)),
        accepted: offer.asked.filter((s) => offer.answers[s] === true),
        expiresInMs: Math.max(0, offer.expiresAt - Date.now()),
        ...(offer.winner ? { winner: offer.winner } : {}),
      },
    };
  }

  private timeField(): { timeLeft?: TimeLeft } {
    const left = this.transport.timeLeft();
    return left ? { timeLeft: left } : {};
  }

  /** Seats whose chat the host is dropping. Not game state: it is about
   *  the room, never the table, and nothing here reaches the engine. */
  private readonly chatBanned = new Set<SeatId>();

  get bannedSeats(): SeatId[] {
    return [...this.chatBanned];
  }

  setChatBan(seat: SeatId, banned: boolean): void {
    if (banned) this.chatBanned.add(seat);
    else this.chatBanned.delete(seat);
    this.say(
      banned ? `${seat} can no longer use the chat.` : `${seat} can use the chat again.`,
      "",
      true,
    );
  }

  /**
   * Remove a player. Their seat is handed to a bot, exactly as if they had
   * left of their own accord — the table plays on.
   */
  kick(seat: SeatId, reason = "the host removed you from this table"): void {
    const peer = this.peers.get(seat);
    if (!peer) return;
    if (peer.channel.open) {
      // The reason goes to the person it is about, in the `bye` they were
      // already being sent — being removed with no explanation is the
      // thing worth avoiding here, and the field existed all along.
      peer.channel.send({ type: "bye", reason });
      // HANG UP ON THE NEXT TICK, not in the same breath. `close()` tears
      // the data channel down, and a message written and then closed over
      // in one synchronous run can go out with it — which is how a kicked
      // player got dropped without ever seeing the reason. The task queue
      // is enough: the send has already been handed to the channel.
      const { channel } = peer;
      setTimeout(() => {
        if (channel.open) channel.close();
      }, 0);
    }
    this.banned.add(peer.seat);
    this.peers.delete(peer.seat);
    this.leaveVotes(peer.seat);
    this.takeOver(peer.seat, peer.name, `was removed by the host: ${reason}`);
  }

  /** Can somebody arriving now sit in this seat? Asked by the lobby, which
   *  is where a mid-game arrival lands. One question, one place. */
  seatIsRejoinable(seat: SeatId): boolean {
    if (this.banned.has(seat)) return false;
    if (this.humanSeats.size > 0 && !this.humanSeats.has(seat)) return false;
    const held = this.peers.get(seat);
    return !held || !held.channel.open;
  }

  /** Relay a chat line to every peer, and to the host's own screen. */
  say(text: string, from: string, system = false, color: string | null = null): void {
    const at = Date.now();
    const tint = color ? { color } : {};
    addChat({ from, text, at, ...(system ? { system: true } : {}), ...tint });
    const line = {
      type: "chatLine" as const,
      from,
      text,
      at,
      ...(system ? { system: true } : {}),
      ...tint,
    };
    for (const p of this.peers.values()) if (p.channel.open) p.channel.send(line);
    for (const c of this.spectators) if (c.open) c.send(line);
  }

  /**
   * A player leaves mid-game: a BOT takes the seat (owner request).
   *
   * The alternative is a seat nobody can answer, which stalls the table
   * for everyone else — a game of VTES cannot skip a Methuselah's turn.
   * A bot is the same `Agent` the seat could have been played by from the
   * start, so nothing about the game changes shape; `stepAutomatic` picks
   * it up on the next decision.
   *
   * It is announced in the GAME LOG, not the chat (owner request). The
   * chat is a conversation and scrolls away; a seat changing hands is a
   * fact about the table that every player is entitled to find later,
   * which is what the log is for.
   */
  private onLeave(channel: HostChannel): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    if (!peer) return;
    peer.off();
    this.peers.delete(peer.seat);
    this.leaveVotes(peer.seat);
    if (this.goneAfterEnd(peer.name)) return;
    this.takeOver(peer.seat, peer.name, "left");
  }

  /** The game is over, so there is nothing to wait for and nothing for a bot
   *  to play: a player who goes, either way, has just left. */
  private goneAfterEnd(name: string): boolean {
    if (!gameEnded(this.transport.spectatorState().eventLog)) return false;
    this.transport.note(`${name} left.`);
    return true;
  }

  /** One place a seat changes hands, so a kick and a departure cannot
   *  drift apart in what they leave behind. */
  private takeOver(seat: SeatId, name: string, how: string): void {
    this.peers.delete(seat);
    this.chatBanned.delete(seat);
    // Normal, with the deck's style, like the "AI" box (`handSeat`): the
    // Settings → Bots rows are for the seats that were bots at the deal.
    this.transport.setAgent(seat, botAgentFor(seat, { deck: this.deckOf(seat) }));
    // MARK THE SEAT AS A BOT'S, but only for display. The seat name IS the
    // engine's seat id — renaming it would invalidate every option id, the
    // command log and every saved game — so the suffix is a label the mat
    // draws and nothing else ever sees.
    //
    // It is kept on the TRANSPORT, not here, because everybody at the
    // table has to see it: the labels ride along with each sync, so a
    // guest's mat is relabelled by the same fact that relabels the host's
    // (owner request 2026-09-07). This class holding them privately meant
    // one screen out of four told the truth.
    this.transport.setBotName(seat, `${seat} Bot`);
    // ONE ANNOUNCEMENT, IN THE GAME LOG. `note` writes the log file and
    // the on-screen panel, and the panel's contents reach every peer in
    // the next sync — so the host and the guests read the same line in
    // the same place. It is deliberately NOT in the table chat.
    this.transport.note(
      `${name} ${how} — ${seat} is played by a bot from now on, as "${seat} Bot".`,
    );
    // `note` emits on the transport, so every screen — the host's and, via
    // the next sync, every peer's — repaints and picks up the new label
    // without this class knowing anything about a screen.
  }

  /**
   * Seats a bot took over, and what to CALL them.
   *
   * Delegated to the transport, which is where they now live so that
   * every client sees them — see `takeOver`. Kept as a getter because
   * this is the name the moderation panel and the tests ask by, and one
   * question asked in two places will drift.
   */
  get botSeatNames(): Record<string, string> {
    return this.transport.botNames();
  }

  /** How many people are watching without a seat. */
  get spectatorCount(): number {
    return this.spectators.filter((c) => c.open).length;
  }

  private onHello(channel: HostChannel, msg: HelloMsg, off: () => void): void {
    if (msg.spectate) {
      // A spectator claims no seat, so none of the seat checks apply —
      // and there is no "already taken" case, because any number of
      // people can watch.
      this.spectators.push(channel);
      channel.send({
        type: "welcome",
        version: PROTOCOL_VERSION,
        seat: null,
        seats: this.transport.view().seats.map((s) => s.id),
      });
      this.syncSpectator(channel);
      this.resendRewind(channel);
      return;
    }
    if (msg.version !== PROTOCOL_VERSION) {
      // Say so rather than letting them fail confusingly three messages
      // later on a shape they do not understand.
      channel.send({
        type: "bye",
        reason: `this table speaks protocol ${PROTOCOL_VERSION}, you speak ${msg.version}`,
      });
      channel.close();
      return;
    }
    const seats = this.transport.view().seats.map((s) => s.id);
    if (!seats.includes(msg.seat)) {
      channel.send({ type: "bye", reason: `there is no seat "${msg.seat}" at this table` });
      channel.close();
      return;
    }
    // A KICK IS NOT A DISCONNECTION. Rejoining is for somebody whose
    // connection dropped or who backed out by accident; a player the host
    // removed stays removed.
    if (this.banned.has(msg.seat)) {
      channel.send({ type: "bye", reason: "the host removed you from this table" });
      channel.close();
      return;
    }
    // ONLY A SEAT SOMEBODY WAS PLAYING. A seat that was a bot when the
    // game was dealt is part of the game the others agreed to; a latecomer
    // watches instead of taking it over.
    if (this.humanSeats.size > 0 && !this.humanSeats.has(msg.seat)) {
      channel.send({ type: "bye", reason: `seat "${msg.seat}" was never a player's` });
      channel.close();
      return;
    }
    const existing = this.peers.get(msg.seat);
    if (existing && existing.channel !== channel && existing.channel.open) {
      channel.send({ type: "bye", reason: `seat "${msg.seat}" is already taken` });
      channel.close();
      return;
    }
    // A RECONNECT is not a special case. The state is re-sent in full on
    // every change anyway, so a returning peer needs no catch-up
    // machinery: it just gets the next sync, which is the whole game.
    if (existing) existing.off();
    // BACK BEFORE THE TABLE GAVE UP ON THEM: the clock or vote ends, and
    // the seat, which no bot took, is theirs as it was.
    if (this.endDrop(msg.seat)) {
      this.transport.note(`${msg.seat} is back.`);
    }
    // TAKE THE SEAT BACK OFF THE BOT. A seat whose player left is handed
    // to a bot (`takeOver`), and that agent goes on
    // answering for it — so without this a returning player would sit
    // down and watch a bot play their turns. The label goes with it:
    // the mat says "Bot" for exactly as long as a bot is there.
    if (this.transport.botNames()[msg.seat] !== undefined) {
      this.transport.setAgent(msg.seat, null);
      this.transport.setBotName(msg.seat, "");
      this.transport.note(`${msg.seat} is back — ${msg.seat} is theirs again.`);
    }
    this.peers.set(msg.seat, {
      seat: msg.seat,
      channel,
      // The SEAT, never `msg.name`: the seat is the name the lobby gave out,
      // numbered when two players share one ("Aaron 2"). Their profile name
      // would put the other player's name on this one's log lines and chat.
      name: msg.seat,
      chatColor: msg.chatColor && !colorProblem(msg.chatColor) ? msg.chatColor : null,
      off,
    });
    channel.send({ type: "welcome", version: PROTOCOL_VERSION, seat: msg.seat, seats });
    // Before the sync, so the note it may write goes out in it.
    this.closeHiddenCards();
    // On a tournament table everyone is told, not just the arrival: who
    // is a person decides whether a draw can be offered (§9.4.5), and the
    // seats synced before this player sat down were told no.
    if (this.transport.view().tournament) this.broadcast();
    else this.syncOne(msg.seat);
    // A player who dropped during an ask comes back to it, and may still
    // answer: their seat was asked when the host asked.
    if (this.rewind?.req.asked.includes(msg.seat)) this.resendRewind(channel);
    // A DROPPED CONNECTION. Closing the tab or losing the network sends no
    // "leave", and the seat once sat there with nobody to answer it (owner
    // report 2026-09-25). It waits on a clock, then the table votes
    // (§6.1). Only while this channel is still the seat's: a kick, a Leave
    // or a reconnect has already moved the seat on.
    channel.onClose?.(() => {
      if (this.closed) return;
      const peer = this.peers.get(msg.seat);
      if (!peer || peer.channel !== channel) return;
      this.onDrop(peer);
    });
  }

  private onChoose(channel: HostChannel, msg: ChooseMsg): void {
    const peer = [...this.peers.values()].find((p) => p.channel === channel);
    if (!peer) {
      channel.send({ type: "ack", id: msg.id, error: "you are not seated at this table" });
      return;
    }
    const dp = this.transport.decision();
    if (!dp) {
      channel.send({ type: "ack", id: msg.id, error: "the game is over" });
      return;
    }
    // Two refusals a local click can never need, and both are about the
    // gap between deciding and arriving.
    //
    // WHICH decision is checked before WHOSE, and the order is deliberate:
    // a stale answer is usually stale *because* the game has moved on to
    // somebody else, so testing the seat first would report the symptom
    // ("it is Carol's decision") instead of the cause.
    if (dp.seq !== msg.seq) {
      // The decision they were looking at has already been answered.
      // Applying this to whatever is current now would be answering a
      // question they were never asked.
      channel.send({ type: "ack", id: msg.id, error: "that decision has already moved on" });
      this.syncOne(peer.seat);
      return;
    }
    if (dp.seat !== peer.seat) {
      channel.send({ type: "ack", id: msg.id, error: `it is ${dp.seat}'s decision, not yours` });
      return;
    }
    // BACK FROM STAND-INS. The peer answers in the IDs it was sent; only
    // the options it was shown map to anything. A real ID, or anything else
    // it made up, is refused here rather than tried — the engine's answer to
    // a guessed `play:…:Carol-lib-12` would say whether the guess was right.
    const sent = this.answers.get(peer.seat);
    const option = sent && sent.seq === msg.seq ? sent.real.get(msg.option) : undefined;
    if (option === undefined) {
      channel.send({
        type: "ack",
        id: msg.id,
        error: `illegal option "${msg.option}" for ${dp.seat}`,
      });
      return;
    }
    void this.transport
      .choose(option)
      .then(() => {
        // The sync goes out first (through onChanged), so by the time the
        // caller's promise settles their view is already current.
        channel.send({ type: "ack", id: msg.id });
      })
      .catch((err: unknown) => {
        channel.send({ type: "ack", id: msg.id, error: (err as Error).message });
        this.syncOne(peer.seat);
      });
  }

  private broadcast(): void {
    // ONE DECISION FOR THE WHOLE BROADCAST. `decision()` builds the legal
    // options afresh on every call, so asking it once per peer made a
    // broadcast cost a decision per connection.
    const dp = this.transport.decision();
    // Before any sync, so a decision that just opened starts its clock now.
    this.trackAsking(dp);
    for (const seat of this.peers.keys()) this.syncOne(seat, dp);
    for (const channel of this.spectators) this.syncSpectator(channel, dp);
  }

  /** Everything face down, and never a decision. */
  private syncSpectator(
    channel: HostChannel,
    dp: DecisionPoint | null = this.transport.decision(),
  ): void {
    if (!channel.open) return;
    channel.send({
      type: "sync",
      state: this.aliases.state(this.transport.spectatorState(), null),
      decision: null,
      deciding: dp?.seat ?? null,
      notices: this.transport.notices(),
      botNames: this.transport.botNames(),
      ...this.dropsField(),
      ...this.askingField(null),
      ...this.decksField(),
      ...this.timeField(),
      ...this.drawField(),
    });
  }

  private gameIdField(): { gameId?: string } {
    const gameId = this.transport.gameId();
    return gameId === null ? {} : { gameId };
  }

  private dropsField(): { drops?: WireDrop[] } {
    return this.drops.size > 0 ? { drops: this.wireDrops() } : {};
  }

  private syncOne(seat: SeatId, dp: DecisionPoint | null = this.transport.decision()): void {
    const peer = this.peers.get(seat);
    if (!peer || !peer.channel.open) return;
    // HOW LONG THEY HAVE LEFT, when the pass clock is running on their
    // decision. Only theirs: the clock is a courtesy to the player being
    // waited on, and a countdown on somebody else's decision would be a
    // countdown they could not answer. See SyncMsg.passIn.
    const passIn = dp && dp.seat === seat ? this.transport.passClockMs() : null;
    const redacted = this.transport.stateFor(seat);
    // Theirs, or nothing. A DecisionPoint carries that seat's legal
    // options, and another seat's options say what is in their hand.
    const mine = dp && dp.seat === seat ? this.aliases.decision(dp, redacted) : null;
    if (mine && dp) this.answers.set(seat, { seq: dp.seq, real: mine.answers });
    else this.answers.delete(seat);
    peer.channel.send({
      type: "sync",
      state: this.aliases.state(redacted, seat),
      decision: mine?.decision ?? null,
      // …but WHO is being asked is public, exactly as it is at a real
      // table. This is the whole of the fix for an off-turn peer drawing
      // "Game over" (see SyncMsg.deciding).
      deciding: dp?.seat ?? null,
      notices: this.transport.notices(),
      botNames: this.transport.botNames(),
      ...(passIn === null ? {} : { passIn }),
      // …and told whether Wait is still theirs to press (§4.7), under the
      // same rule: only the peer being waited on, only while a clock runs.
      ...(passIn !== null && this.transport.passWaitOpen() ? { mayWait: true as const } : {}),
      ...this.dropsField(),
      ...this.askingField(seat),
      ...this.decksField(),
      ...this.timeField(),
      ...this.drawField(),
      ...(this.drawAsksFor(seat) ? { mayOfferDraw: true as const } : {}),
      ...this.concedeField(seat),
      ...(this.hints ? { hints: true as const } : {}),
      ...this.gameIdField(),
    });
  }

  /** Drop one peer — they left, or the lobby removed them. */
  disconnect(seat: SeatId, reason = "disconnected"): void {
    const peer = this.peers.get(seat);
    if (!peer) return;
    peer.off();
    if (peer.channel.open) {
      peer.channel.send({ type: "bye", reason });
      peer.channel.close();
    }
    this.peers.delete(seat);
  }

  /** End the session. The game itself is untouched — the host can carry on
   *  playing it locally, which is what happens when everyone else leaves. */
  close(reason = "the table closed"): void {
    if (this.closed) return;
    this.closed = true;
    if (this.rewind) clearTimeout(this.rewind.timer);
    this.rewind = null;
    if (this.drawOpen) clearTimeout(this.drawOpen.timer);
    this.drawOpen = null;
    for (const d of this.drops.values()) if (d.timer) clearTimeout(d.timer);
    this.drops.clear();
    // Everyone else has gone; the host plays on alone, on a clock that runs.
    this.transport.pauseTimeLimit(false);
    this.offChanged();
    for (const seat of [...this.peers.keys()]) this.disconnect(seat, reason);
    for (const channel of this.spectators.splice(0)) {
      if (channel.open) {
        channel.send({ type: "bye", reason });
        channel.close();
      }
    }
  }
}
