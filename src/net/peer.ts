/**
 * The peer side of a networked game (docs/multiplayer-design.md).
 *
 * `PeerTransport` is a `GameTransport`, so `DebugApp` renders a networked
 * game with no change whatsoever — which is what the seam was built for
 * (docs/cockatrice-lessons.md §2.1). The four properties that were written
 * into that interface a month early all pay out here, in order:
 *
 *  - **`choose()` is async.** Here the answer genuinely does arrive later.
 *  - **`view()` is a snapshot, not a handle.** A peer only ever has the
 *    last masked state the host sent; there is nothing to reach into.
 *  - **Agents are stepped by the authority.** A peer runs none, and does
 *    not know or care which seats are AI.
 *  - **`history` is a nullable privilege.** A peer cannot unilaterally
 *    rewind a shared game, so it is `null` and the UI omits the controls.
 *
 * Nothing here validates a move. The host does that with the same
 * legal-move generator it uses for its own clicks, and a refusal comes
 * back as a rejected promise — the same failure the UI already handles for
 * a local illegal id.
 */

import type { DecisionPoint, GameState } from "../engine/index.ts";
import { addChat } from "../ui/chat.ts";
import { CONNECT_AFTER_MS, LOST_PENDING } from "../ui/connection.ts";
import { cleanDecks } from "../ui/deckcopy.ts";
import type { DeckToCopy } from "../ui/deckcopy.ts";
import type { DropView } from "../ui/dropseat.ts";
import type { NudgeView } from "../ui/nudge.ts";
import type { Ping, PingTarget } from "../ui/ping.ts";
import { PING_GAP_MS } from "../ui/ping.ts";
import type { RewindView } from "../ui/rewindask.ts";
import type { SeatId } from "../engine/index.ts";
import type { DrawView, TimeLeft } from "../ui/tournament.ts";
import { timeLeftOf } from "../ui/tournament.ts";
import type { GameHistory, GameTransport, LogNotice, RewindKind } from "../ui/transport.ts";
import type { PassSwitches } from "../ui/passswitches.ts";
import type {
  HostMessage,
  PeerChannel,
  SetAutoPassMsg,
  SyncMsg,
  WireDraw,
  WireDrop,
} from "./protocol.ts";
import { PROTOCOL_VERSION } from "./protocol.ts";

export class PeerTransport implements GameTransport {
  private state: GameState | null = null;
  private dp: DecisionPoint | null = null;
  private seatId: string | null = null;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: () => void; reject: (e: Error) => void; at: number }
  >();
  private readonly listeners = new Set<() => void>();
  /** Why the host closed us out, if it did. */
  private goodbye: string | null = null;

  /**
   * How the link to the host stands (docs/meialua-ideas-design.md §6.2).
   * `lost` is a connection that closed with no goodbye; `resuming` is a new
   * one that has said hello and not yet been sent the table. Only a sync
   * puts it back to `up`, so a rejoin that reached nobody never reads as
   * one that worked.
   */
  private link: "up" | "lost" | "resuming" = "up";
  /** `close()` or `hangUp()` ran: leaving was deliberate, not a loss. */
  private leaving = false;
  /** Which channel is current. A message or a close from an earlier one is
   *  ignored, so an abandoned connection cannot speak for this one. */
  private generation = 0;
  private offMessages: (() => void) | null = null;
  /** The channel in use. It changes when a rejoin swaps in a new one. */
  private channel: PeerChannel;
  /** The seat the first hello asked for, for a rejoin made before `welcome`. */
  private readonly firstSeat: string | null;

  /**
   * A peer cannot rewind, save or load a game it does not own, so the
   * whole control group is absent rather than shown disabled.
   */
  readonly history: GameHistory | null = null;

  /** True when this client is watching rather than playing. */
  readonly spectating: boolean;

  constructor(
    channel: PeerChannel,
    seat: string | null,
    private readonly name?: string,
    /** Their chat name colour, so a RECONNECT (which arrives straight at
     *  the session, never through the lobby) still carries it. */
    private chatColor?: string | null,
  ) {
    // A null seat means SPECTATE: watch a table you hold no seat at. The
    // host then sends everything face down and never a decision, so there
    // is nothing here to answer and nothing of anyone's to read.
    this.spectating = seat === null;
    this.firstSeat = seat;
    this.channel = channel;
    this.listen(channel);
    this.sendHello();
  }

  /** Listen to `channel` as the current one. */
  private listen(channel: PeerChannel): void {
    const mine = ++this.generation;
    this.offMessages?.();
    this.offMessages = channel.onMessage((msg) => {
      if (mine === this.generation) this.receive(msg);
    });
    channel.onClose?.(() => {
      if (mine === this.generation) this.channelClosed();
    });
  }

  /** The hello for the channel in use. A rejoin sends the same one: the
   *  seat is the one the host confirmed, which it may have numbered. */
  private sendHello(): void {
    this.channel.send({
      type: "hello",
      version: PROTOCOL_VERSION,
      seat: this.rejoinSeat ?? "",
      ...(this.spectating ? { spectate: true } : {}),
      ...(this.name === undefined ? {} : { name: this.name }),
      ...(this.chatColor ? { chatColor: this.chatColor } : {}),
    });
  }

  /** The seat this client is playing, or null while unconfirmed — and
   *  always null for a spectator. */
  get seat(): string | null {
    return this.seatId;
  }

  /** The seat to ask for on a new connection: the confirmed one, else the
   *  one first asked for. Null for a spectator. */
  get rejoinSeat(): string | null {
    return this.spectating ? null : (this.seatId ?? this.firstSeat);
  }

  /** The decks this table may copy (§9.3): empty until the host's sync
   *  after the game ends carries the shared ones. */
  copyableDecks(): Record<string, DeckToCopy> {
    return this.decks;
  }

  /** Set once the host has sent anything at all. Until then there is
   *  nothing to render and the UI shows a connecting state. False while the
   *  connection is lost, though the last table is still there to read. */
  get connected(): boolean {
    return this.state !== null && this.goodbye === null && this.link === "up";
  }

  /**
   * The connection closed under us, with no goodbye from the host and not
   * by our own doing. The last table stays readable; nothing can be
   * answered. It clears when the first sync arrives on a rejoined channel.
   */
  get lost(): boolean {
    return this.link !== "up";
  }

  /** A new connection has said hello and no sync has come back yet. */
  get resuming(): boolean {
    return this.link === "resuming";
  }

  /** When this client's oldest unanswered answer was sent, or null. The
   *  table says "Connecting" only from this, never from a quiet host. */
  awaitingSince(): number | null {
    return this.pending.values().next().value?.at ?? null;
  }

  /** Why we were turned away, if we were: the HOST's goodbye. A connection
   *  that dropped says nothing, and reads as `lost` instead. */
  get closedReason(): string | null {
    return this.goodbye;
  }

  /** Whose decision it is, when it is not ours. The host sends the NAME
   *  without the options — see SyncMsg.deciding. */
  private deciding: string | null = null;
  /** Log lines the host sent that are not engine events. */
  private uiNotices: LogNotice[] = [];
  /**
   * The pass clock as the host last reported it: how much was left, and
   * when we heard.
   *
   * TWO NUMBERS, because the wire carries a REMAINING time rather than a
   * deadline — two browsers' clocks are not the same clock, so an absolute
   * time from the host would be read against the wrong one here. The
   * countdown is therefore "what the host said, less however long ago it
   * said it", which is right to within the latency of one message and
   * cannot drift: every sync replaces it.
   */
  private passLeftMs: number | null = null;
  private passHeardAt = 0;
  /** The host said Wait is still ours to press (`SyncMsg.mayWait`), and the
   *  decision a press was already sent for, so the button is gone at once
   *  rather than when the host's next sync says so. */
  private mayWaitHeard = false;
  private waitSentSeq: number | null = null;

  decision(): DecisionPoint | null {
    return this.dp;
  }

  decidingSeat(): string | null {
    return this.deciding;
  }

  notices(): LogNotice[] {
    return [...this.uiNotices];
  }

  /**
   * Milliseconds left before the HOST passes for us, or null when no
   * clock is running (docs/pass-timeout-design.md §4).
   *
   * Never negative: once it reaches zero the pass has either already been
   * made and the next sync will say so, or the message carrying it is
   * still on its way. A countdown that went negative would be a client
   * arguing with the authority about a decision that is not its to make.
   */
  passClockMs(): number | null {
    if (this.passLeftMs === null) return null;
    return Math.max(0, this.passLeftMs - (Date.now() - this.passHeardAt));
  }

  /**
   * Is Wait ours to press (docs/meialua-ideas-design.md §4.7)? The host
   * said so with the clock it sent, we have a decision to ask about, and no
   * press has gone for it yet. A spectator is sent neither.
   */
  passWaitOpen(): boolean {
    return (
      !this.spectating &&
      this.mayWaitHeard &&
      this.dp !== null &&
      this.passLeftMs !== null &&
      this.waitSentSeq !== this.dp.seq
    );
  }

  /** Press Wait: one message naming the decision, once per decision. The
   *  host checks it again and ignores it if it is stale. */
  passWait(): void {
    if (!this.passWaitOpen() || !this.dp || !this.channel.open) return;
    this.waitSentSeq = this.dp.seq;
    this.channel.send({ type: "wait", seq: this.dp.seq });
    this.emit();
  }

  /**
   * Auto-pass for this seat, enforced by the HOST (docs/meialua-ideas-design.md
   * §4.4): the lone-pass toggle, the three standing switches and (§4.8) the
   * end-my-phase switch, sent whole.
   * Ids are the stand-ins this client was sent. The last one is kept, so
   * `autoPassSent` can say what the host was told, and a rejoin can say it
   * again. Kept even while the connection is down: a switch changed then is
   * the one to send on coming back. A spectator has no seat, so sends
   * nothing.
   */
  sendAutoPass(on: boolean, switches: PassSwitches): void {
    if (this.spectating) return;
    const msg: SetAutoPassMsg = {
      type: "setAutoPass",
      on,
      undirected: switches.undirected,
      onlyBlockers: switches.onlyBlockers === null ? null : [...switches.onlyBlockers],
      skipCards: [...switches.skipCards],
      endPhase: switches.endPhase,
    };
    this.autoPassLast = msg;
    if (this.channel.open) this.channel.send(msg);
  }

  /** What `sendAutoPass` last asked for, or null. */
  get autoPassSent(): SetAutoPassMsg | null {
    return this.autoPassLast;
  }

  private autoPassLast: SetAutoPassMsg | null = null;

  /** The host's time limit, as `passIn` is told (§9.4.4): what was left
   *  when the sync was built, counted down from its arrival while it runs. */
  private timeHeard: TimeLeft | null = null;

  timeLeft(): TimeLeft | null {
    if (!this.timeHeard) return null;
    const { ms, running } = this.timeHeard;
    return { ms: running ? Math.max(0, ms - (Date.now() - this.passHeardAt)) : ms, running };
  }

  /**
   * The host's open request to rewind, as this client was told it, with
   * the deadline moved onto THIS clock (the wire carries the time left,
   * as `passIn` does), and this player's answer so far.
   */
  private asked: {
    id: number;
    kind: RewindKind;
    toEvent: number;
    expiresAt: number;
    mine: boolean | null;
  } | null = null;

  /** The open request as this screen draws it, or null. */
  rewindView(): RewindView | null {
    if (!this.asked) return null;
    return {
      kind: this.asked.kind,
      toEvent: this.asked.toEvent,
      expiresAt: this.asked.expiresAt,
      role: this.spectating ? "spectator" : "seated",
      mine: this.asked.mine,
    };
  }

  /** Accept or refuse the host's request. Once: the first answer stands,
   *  and a spectator has none to give. */
  answerRewind(accept: boolean): void {
    if (!this.asked || this.asked.mine !== null || this.spectating) return;
    this.asked = { ...this.asked, mine: accept };
    if (this.channel.open) this.channel.send({ type: "rewindAnswer", id: this.asked.id, accept });
    this.emit();
  }

  /** The open draw offer as the last sync said it, its deadline on THIS
   *  clock, and whether the host says this seat may offer one (§9.4.5). */
  private drawHeard: WireDraw | null = null;
  private drawExpiresAt = 0;
  private drawAnswered: { id: number; accept: boolean } | null = null;
  private mayOffer = false;

  canOfferDraw(): boolean {
    return this.mayOffer && !this.spectating;
  }

  /** The host allows the Hint button (§7.3), as the last sync said. */
  private hintsHeard = false;

  hintsAllowed(): boolean {
    return this.hintsHeard;
  }

  offerDraw(): void {
    if (this.canOfferDraw() && this.channel.open) this.channel.send({ type: "drawOffer" });
  }

  /** The seats the host says this seat may concede to now (§9.4.9). */
  private concedeHeard: SeatId[] = [];

  concedeTargets(): SeatId[] {
    return this.spectating ? [] : this.concedeHeard;
  }

  concede(winner: SeatId): void {
    if (this.concedeTargets().includes(winner) && this.channel.open) {
      this.channel.send({ type: "drawOffer", concedeTo: winner });
    }
  }

  drawView(): DrawView | null {
    const d = this.drawHeard;
    if (!d) return null;
    const me = this.spectating ? null : this.seatId;
    const answered =
      this.drawAnswered?.id === d.id
        ? this.drawAnswered.accept
        : me !== null && d.accepted.includes(me)
          ? true
          : null;
    return {
      winner: d.winner ? (this.labels[d.winner] ?? d.winner) : null,
      from: this.labels[d.from] ?? d.from,
      mine: d.from === me,
      canAnswer: me !== null && d.waiting.includes(me) && answered === null,
      answered,
      waiting: d.waiting.length,
      expiresAt: this.drawExpiresAt,
    };
  }

  answerDraw(accept: boolean): void {
    const view = this.drawView();
    if (!this.drawHeard || !view?.canAnswer) return;
    this.drawAnswered = { id: this.drawHeard.id, accept };
    if (this.channel.open) this.channel.send({ type: "drawAnswer", id: this.drawHeard.id, accept });
    this.emit();
  }

  /**
   * Dropped seats as the last sync said, stamped with when it arrived, so
   * each clock counts down on THIS clock (as `passLeftMs` does), and this
   * player's vote on each open vote, by its id.
   */
  private drops: WireDrop[] = [];
  /** The decks the host let this table copy, once the game is over (§9.3). */
  private decks: Record<string, DeckToCopy> = {};
  private dropsHeardAt = 0;
  private readonly myDropVotes = new Map<number, boolean>();

  /** Every dropped seat as this screen draws it
   *  (docs/meialua-ideas-design.md §6.1). */
  dropViews(): DropView[] {
    return this.drops.map((d) => ({
      seat: d.seat,
      name: d.name,
      endsAt: d.clockMs === undefined ? null : this.dropsHeardAt + d.clockMs,
      voteId: d.voteId ?? null,
      mine: d.voteId === undefined ? null : (this.myDropVotes.get(d.voteId) ?? null),
      canVote: d.voteId !== undefined && !this.spectating,
    }));
  }

  /** Vote on a dropped seat. Once: the first vote stands. */
  voteDrop(seat: string, bot: boolean): void {
    const id = this.drops.find((d) => d.seat === seat)?.voteId;
    if (id === undefined || this.spectating || this.myDropVotes.has(id)) return;
    this.myDropVotes.set(id, bot);
    if (this.channel.open) this.channel.send({ type: "dropVote", id, bot });
    this.emit();
  }

  /**
   * The open decision as the last sync said, for Nudge
   * (docs/meialua-ideas-design.md §5.2), and when it was asked on THIS
   * clock: the wire carries how long it has been open, as `passIn` carries
   * what is left. `sentSeq` is the decision this player nudged, so the
   * button shows it before the host's next sync says so.
   */
  private asking: NonNullable<SyncMsg["asking"]> | null = null;
  private askedAt = 0;
  private sentSeq: number | null = null;
  private readonly nudgedListeners = new Set<(from: string) => void>();

  /** The open decision as this screen draws Nudge, or null. */
  nudgeView(): NudgeView | null {
    const a = this.asking;
    if (!a) return null;
    return {
      seat: a.seat,
      askedAt: this.askedAt,
      sent: a.nudged || this.sentSeq === a.seq,
    };
  }

  /** Nudge the player deciding now. Once per decision; a spectator has
   *  no seat to nudge as. The host checks it again. */
  nudge(): void {
    const a = this.asking;
    if (!a || this.spectating || a.seat === this.seatId) return;
    if (a.nudged || this.sentSeq === a.seq) return;
    this.sentSeq = a.seq;
    if (this.channel.open) this.channel.send({ type: "nudge", seq: a.seq });
    this.emit();
  }

  /** Called when somebody nudges this player, with their name. */
  onNudged(cb: (from: string) => void): () => void {
    this.nudgedListeners.add(cb);
    return () => this.nudgedListeners.delete(cb);
  }

  // --- ping (docs/meialua-ideas-design.md §6.3) ---------------------------

  private lastPingAt: number | null = null;
  private readonly pingListeners = new Set<(p: Ping) => void>();

  /** Ping a card, by this table's id for it, or a mat. A spectator has no
   *  seat to ping from. One a second: the host checks that, and the rest,
   *  again. Nothing shows until the host sends it back. */
  ping(target: PingTarget): void {
    if (this.spectating || !this.channel.open) return;
    const now = Date.now();
    if (this.lastPingAt !== null && now - this.lastPingAt < PING_GAP_MS) return;
    this.lastPingAt = now;
    this.channel.send({ type: "ping", target });
  }

  /** Called for every ping on this table. */
  onPinged(cb: (p: Ping) => void): () => void {
    this.pingListeners.add(cb);
    return () => this.pingListeners.delete(cb);
  }

  /** Seat id → what to call it, when a bot has taken it over. Display
   *  only: the ids in `view()` are untouched. */
  private labels: Record<string, string> = {};

  botNames(): Record<string, string> {
    return { ...this.labels };
  }

  /**
   * The masked table the host last sent.
   *
   * Throwing before the first sync is deliberate: an empty `GameState`
   * would render as a table with nothing on it, which looks like a game
   * rather than like a client that has not connected yet. Callers check
   * `connected` first.
   */
  view(): GameState {
    if (!this.state) throw new Error("not connected to the table yet");
    return this.state;
  }

  async choose(optionId: string): Promise<void> {
    // BEFORE the decision check: a lost connection has no decision, and
    // "it is not your decision" would blame the player for a dead wire.
    if (this.link !== "up") throw new Error(LOST_PENDING);
    if (!this.dp) throw new Error("it is not your decision");
    // An answer sent into a closed channel is dropped, and nothing would
    // ever settle it. The close event may not have been heard yet.
    if (!this.channel.open) throw new Error(this.leaving ? "left the table" : LOST_PENDING);
    const id = this.nextId++;
    // The decision this answers travels WITH the answer. Over a network a
    // click can arrive after somebody else has already moved the game on,
    // and the host refuses it rather than applying it to whatever is
    // current now.
    const seq = this.dp.seq;
    return new Promise<void>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, at: Date.now() });
      this.channel.send({ type: "choose", id, seq, option: optionId });
    });
  }

  onChanged(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Say something to the table; the host relays it to everyone. */
  say(text: string): void {
    if (this.channel.open) this.channel.send({ type: "chat", text });
  }

  /** Change the colour the host writes this player's name in. The host
   *  stamps every relayed line from what IT recorded, so a colour picked
   *  mid-game has to be sent — see SetColorMsg. */
  setColor(color: string): void {
    // Kept for the hello of a rejoin, which the host reads afresh.
    this.chatColor = color;
    if (this.channel.open) this.channel.send({ type: "setColor", color });
  }

  /**
   * Leave the table.
   *
   * `leave` is SENT before the channel closes, so the host learns this was
   * deliberate and hands the seat to a bot rather than leaving a seat
   * nobody can answer — a game of VTES cannot skip a Methuselah's turn,
   * so a silent disappearance would stall the table for everyone else.
   */
  close(): void {
    this.leaving = true;
    this.failPending("left the table");
    if (this.channel.open) this.channel.send({ type: "leave" });
    this.channel.close();
  }

  /**
   * Hang up without saying `leave`: the host sees a connection that closed,
   * as it does when the shell shuts the channel itself. Our own doing all
   * the same, so it is never read as a loss.
   */
  hangUp(): void {
    this.leaving = true;
    this.failPending("left the table");
    this.channel.close();
  }

  /**
   * Carry on over a new connection (docs/meialua-ideas-design.md §6.2).
   *
   * Resumed IN PLACE: the table's screen, scroll and open panels belong to
   * the object that draws them, and a second one would start over. The new
   * channel says the same hello a first connection does, then the last
   * auto-pass again — what was set while the line was down is the one the
   * host should hold. `lost` clears when the first sync arrives.
   *
   * False when there is nothing to resume: the connection is not lost, or
   * this client has left, or the host said goodbye in the meantime. The
   * caller closes the channel it was holding.
   */
  resume(channel: PeerChannel): boolean {
    if (this.leaving || this.goodbye !== null || this.link === "up") return false;
    const old = this.channel;
    this.channel = channel;
    this.listen(channel);
    this.link = "resuming";
    // The generation has moved on, so this close cannot be mistaken for ours.
    if (old !== channel && old.open) old.close();
    this.sendHello();
    if (this.autoPassLast && !this.spectating) channel.send(this.autoPassLast);
    this.emit();
    return true;
  }

  /**
   * The current channel closed. Not a loss when we closed it ourselves, or
   * the host said goodbye first (`bye` comes before the close).
   */
  private channelClosed(): void {
    // Said once: a second close for the same channel changes nothing.
    if (this.leaving || this.goodbye !== null || this.link === "lost") return;
    this.link = "lost";
    // Nothing in flight will be answered, and nothing offered can be taken.
    this.failPending(LOST_PENDING);
    this.dp = null;
    this.passLeftMs = null;
    this.mayWaitHeard = false;
    this.asked = null;
    this.drawHeard = null;
    this.mayOffer = false;
    this.concedeHeard = [];
    this.drops = [];
    this.asking = null;
    // The time limit stops counting where it stood: the host pauses it for
    // a dropped seat, and ours is one.
    const left = this.timeLeft();
    this.timeHeard = left ? { ms: left.ms, running: false } : null;
    // Close our end too, so the host hears it if its own side has not.
    this.channel.close();
    this.emit();
  }

  private receive(msg: HostMessage): void {
    switch (msg.type) {
      case "welcome":
        this.seatId = msg.seat;
        return;
      case "sync":
        this.link = "up";
        this.state = msg.state;
        this.dp = msg.decision;
        this.deciding = msg.deciding ?? null;
        this.uiNotices = msg.notices ?? [];
        this.labels = msg.botNames ?? {};
        // Stamped with the arrival, not with the send: see `passLeftMs`.
        this.passLeftMs = msg.passIn ?? null;
        this.passHeardAt = Date.now();
        this.mayWaitHeard = msg.mayWait === true;
        this.timeHeard = timeLeftOf(msg.timeLeft);
        this.drawHeard = msg.draw ?? null;
        if (msg.draw) this.drawExpiresAt = this.passHeardAt + msg.draw.expiresInMs;
        this.mayOffer = msg.mayOfferDraw === true;
        this.concedeHeard = Array.isArray(msg.mayConcedeTo)
          ? msg.mayConcedeTo.filter((s): s is SeatId => typeof s === "string")
          : [];
        this.hintsHeard = msg.hints === true;
        this.drops = msg.drops ?? [];
        this.decks = cleanDecks(msg.decks);
        this.dropsHeardAt = this.passHeardAt;
        // "Asked at", on THIS clock. The same decision keeps the earliest
        // reading: a sync that was slow to arrive must not move it later.
        if (msg.asking) {
          const at = this.passHeardAt - msg.asking.forMs;
          this.askedAt = msg.asking.seq === this.asking?.seq ? Math.min(this.askedAt, at) : at;
        }
        this.asking = msg.asking ?? null;
        this.emit();
        return;
      case "ack": {
        const waiting = this.pending.get(msg.id);
        if (!waiting) return;
        this.pending.delete(msg.id);
        if (msg.error) waiting.reject(new Error(msg.error));
        else waiting.resolve();
        // The table may be saying "Connecting" by now; the sync that came
        // first was drawn while this answer was still out.
        if (Date.now() - waiting.at > CONNECT_AFTER_MS) this.emit();
        return;
      }
      case "chatLine":
        // Ordered by the host, like every other client (src/ui/chat.ts).
        addChat({
          from: msg.from,
          text: msg.text,
          at: msg.at,
          ...(msg.system ? { system: true } : {}),
          ...(msg.color ? { color: msg.color } : {}),
        });
        return;
      case "bye":
        this.goodbye = msg.reason;
        // Anything still in flight will never be answered now; failing it
        // is what stops the UI sitting with its buttons disabled for ever.
        this.failPending(msg.reason);
        this.dp = null;
        this.asked = null;
        this.emit();
        return;
      case "rewindAsk":
        this.asked = {
          id: msg.id,
          kind: msg.kind,
          toEvent: msg.toEvent,
          expiresAt: Date.now() + msg.expiresInMs,
          // A request re-sent after a reconnect is the same request: an
          // answer already given still stands.
          mine: this.asked?.id === msg.id ? this.asked.mine : null,
        };
        this.emit();
        return;
      case "rewindSettled":
        if (this.asked?.id !== msg.id) return;
        this.asked = null;
        this.emit();
        return;
      case "nudged":
        for (const cb of [...this.nudgedListeners]) cb(msg.from);
        return;
      case "pinged": {
        const ping: Ping = { target: msg.target, from: msg.from, color: msg.color };
        for (const cb of [...this.pingListeners]) cb(ping);
        return;
      }
    }
  }

  private failPending(reason: string): void {
    for (const [, waiting] of this.pending) waiting.reject(new Error(reason));
    this.pending.clear();
  }

  private emit(): void {
    for (const cb of [...this.listeners]) cb();
  }
}
