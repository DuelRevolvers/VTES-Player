/**
 * The lobby (docs/lobby-design.md) — the room people gather in before a
 * game starts.
 *
 * It holds a `TableConfig` (the same one the private-play screen builds)
 * and lets arriving players take the seats marked open and say what deck
 * they are bringing. When the host starts, it builds the game, hands it to
 * a `HostSession`, and the very same channels carry the game from then on.
 *
 * ONE CONNECTION, TWO PHASES. A peer does not reconnect when the game
 * begins: the lobby messages and the game messages share a channel, so
 * there is no window in which a player is connected to neither.
 *
 * WHAT A PEER IS TOLD is a summary, never the table's data: seat names,
 * whether each has a deck, and why the game cannot start. A deck LIST is
 * not sent to anyone — it is the sender's business and, once the game
 * starts, hidden information.
 */

import { attachNewBots } from "../ui/botagent.ts";
import { addChat } from "../ui/chat.ts";
import { sharesDeck } from "../ui/deckcopy.ts";
import { dropWaitOf } from "../ui/dropseat.ts";
import { DevServerSink, GameLog } from "../ui/gamelog.ts";
import { newGameId } from "../ui/history.ts";
import type { SeatConfig, TableConfig } from "../ui/newgame.ts";
import { buildTable, deckLabel, MAX_SEATS, seatDeckHash } from "../ui/newgame.ts";
import { LOST_SENTENCE } from "../ui/connection.ts";
import type { HandPlayCatalog } from "../ui/deckimport.ts";
import { avatarProblem, colorProblem, nameProblem } from "../ui/profile.ts";
import type { GameResult } from "../ui/results.ts";
import { recordResult } from "../ui/results.ts";
import { loadSettings, OPENING_DELAY_MS } from "../ui/settings.ts";
import { LocalTransport } from "../ui/transport.ts";
import { HostSession } from "./host.ts";
import type {
  HostChannel,
  HostMessage,
  LobbySeat,
  PeerChannel,
  JoinMsg,
  PeerMessage,
  SetDeckMsg,
  SetShareMsg,
  SetNameMsg,
} from "./protocol.ts";
import { PROTOCOL_VERSION } from "./protocol.ts";

/** A colour off the wire, or nothing. One gate, both join paths. */
const cleanColor = (c: string | undefined): string | null =>
  c && !colorProblem(c) ? c : null;

interface LobbyGuest {
  channel: HostChannel;
  name: string;
  /** The seat they were given, or null if the table was full. */
  seat: string | null;
  /** Their chosen name colour, validated on arrival. The HOST holds it so
   *  it can be stamped onto every line it relays for them. */
  chatColor: string | null;
  off: () => void;
}

export class LobbyHost {
  private readonly guests: LobbyGuest[] = [];
  private session: HostSession | null = null;

  private started = false;

  /** The catalogue, once the host's screen has loaded it. An Any card
   *  table needs it to deal unbuilt cards; until it lands, `buildTable`
   *  reports the table not ready (docs/hand-play-design.md §9.1). */
  catalog: HandPlayCatalog | undefined = undefined;

  /** Every table question goes through here, with the catalogue. */
  private build(): ReturnType<typeof buildTable> {
    return buildTable(this.table, this.catalog);
  }

  constructor(
    public readonly code: string,
    private table: TableConfig,
    /** Called when the game starts, so the host's own screen can hand over
     *  to the table. */
    private readonly onStart: (t: LocalTransport, s: HostSession) => void,
    /**
     * The finished game, when there is one.
     *
     * HELD RATHER THAN RECORDED: the leaderboard row is the player's to
     * accept at the end-of-game prompt (owner request), so this hands it
     * over rather than writing it. Defaults to `recordResult` so a caller
     * that has no prompt — a test — keeps the old behaviour.
     */
    private readonly onResult: (r: GameResult) => void = recordResult,
  ) {}

  /** The lobby as the host's own screen shows it. */
  get seats(): SeatConfig[] {
    return this.table.seats;
  }

  get canStart(): boolean {
    return !this.started && this.build().setup !== null;
  }

  /** Why not, for the host's screen and for every guest. */
  get problems(): string[] {
    return this.build().problems.map((p) =>
      p.seat ? `${p.seat}: ${p.problem}` : p.problem,
    );
  }

  /** Change the table from the host's own screen (seat count, bots, decks). */
  update(table: TableConfig): void {
    this.table = table;
    this.broadcast();
  }

  accept(channel: HostChannel): void {
    const off = channel.onMessage((msg) => this.handle(channel, msg, off));
  }

  /** People watching this table rather than sitting at it. */
  get spectatorCount(): number {
    return this.guests.filter((g) => g.seat === null && g.channel.open).length;
  }

  /**
   * Tell the host's own screen that something changed.
   *
   * Every guest already learns through `broadcast`; the host learned
   * nothing, so a player joining, renaming or choosing a deck updated the
   * host's `TableConfig` and left the screen showing the state before it
   * (owner-reported 2026-09-06, "the host lobby doesn't update"). The
   * screen is a pure function of this object, so it only ever needed to
   * be told to repaint.
   */
  onChanged(cb: () => void): () => void {
    this.watchers.add(cb);
    return () => this.watchers.delete(cb);
  }

  private readonly watchers = new Set<() => void>();

  /** Say something as the host, and relay it to everyone. */
  say(text: string, from: string, system = false, color: string | null = null): void {
    const tint = color && !colorProblem(color) ? { color } : {};
    const line = {
      type: "chatLine" as const,
      from,
      text,
      at: Date.now(),
      ...(system ? { system: true } : {}),
      ...tint,
    };
    addChat({ from, text, at: line.at, ...(system ? { system: true } : {}), ...tint });
    for (const g of this.guests) if (g.channel.open) g.channel.send(line);
    // THE HOST'S OWN SCREEN HAS TO BE TOLD, exactly as it does for a seat
    // change. Without this a guest's message reached the store and sat
    // there until something else happened to repaint — the same bug as
    // "the host lobby doesn't update", one message type along.
    this.notify();
  }

  private handle(channel: HostChannel, msg: PeerMessage, off: () => void): void {
    if (msg.type === "join") this.onJoin(channel, msg, off);
    else if (msg.type === "setDeck") this.onSetDeck(channel, msg);
    else if (msg.type === "setShare") this.onSetShare(channel, msg);
    else if (msg.type === "setName") this.onSetName(channel, msg);
    else if (msg.type === "setColor") {
      // The colour the host stamps on this player's lines from now on.
      // Validated here, like the one that came with the join: it is data
      // off the wire and it ends up in a `style` attribute.
      const guest = this.guests.find((g) => g.channel === channel);
      if (guest) guest.chatColor = cleanColor(msg.color);
    }
    else if (msg.type === "leave") this.onLeave(channel);
    else if (msg.type === "chat") {
      // The host is the only relay, so everybody lists the conversation in
      // the same order — including the sender, who does not add it locally.
      // The colour comes from what the HOST recorded at join, not from
      // the message — a guest may not write somebody else's name into the
      // conversation, and may not paint one either.
      const guest = this.guests.find((g) => g.channel === channel);
      this.say(msg.text, guest?.name ?? "someone", false, guest?.chatColor ?? null);
    }
    // Game-phase messages are the HostSession's business once it exists;
    // it has its own subscription on the same channel.
  }

  private onJoin(channel: HostChannel, msg: JoinMsg, off: () => void): void {
    const { version, name } = msg;
    if (version !== PROTOCOL_VERSION) {
      channel.send({
        type: "bye",
        reason: `this table speaks protocol ${PROTOCOL_VERSION}, you speak ${version}`,
      });
      channel.close();
      return;
    }
    // BEFORE THE SPECTATOR'S PATH, which only puts them in the room: once
    // the game has been dealt nothing calls `start()` again, so a watcher
    // taken in that way waited for ever for a table.
    if (this.started) {
      this.onLateJoin(channel, name, msg, off);
      return;
    }
    // A SPECTATOR takes no seat, so none of the seat rules apply and there
    // is no limit on how many may watch. They are kept in the same guest
    // list with `seat: null`, which means they are handed to the game
    // session at start along with everyone else.
    if (msg.spectate) {
      this.take({
        channel,
        name: name.trim() || "Spectator",
        seat: null,
        chatColor: cleanColor(msg.chatColor),
        off,
      });
      this.broadcast();
      return;
    }
    const open = this.table.seats.find((s) => s.kind === "open");
    if (!open) {
      channel.send({ type: "bye", reason: "this table is full" });
      channel.close();
      return;
    }
    // The seat takes the player's name, because a seat name IS the
    // engine's seat id and the mat is labelled with it. Two players with
    // the same name is the one uniqueness rule that exists at all without
    // an account server, so the later arrival is numbered.
    open.name = this.uniqueName(name);
    // Mark it TAKEN, or the next arrival finds the same open seat and
    // renames it out from under this player. Found by the second-guest
    // test, which is why there is one.
    open.kind = "remote";
    // Their picture travels with them, so the table can put a face to the
    // name. Refused unless it is a small image data URI — the same check
    // the profile makes on the way in, applied again here because this one
    // arrived over the wire from somebody else's client.
    open.avatar = msg.avatar && !avatarProblem(msg.avatar) ? msg.avatar : null;
    this.take({
      channel,
      name: open.name,
      seat: open.name,
      chatColor: cleanColor(msg.chatColor),
      off,
    });
    this.broadcast();
  }

  /**
   * Somebody arrives after the game has been dealt.
   *
   * They used to be hung up on ("that game has already started"), which
   * made an accidental back-button permanent: the seat went to a bot and
   * there was no way back into it. Now there are exactly two outcomes.
   *
   *  - **Their old seat back**, if the name they arrive under matches a
   *    seat that a person was playing, nobody is holding it now, and the
   *    host did not remove them. `HostSession.seatIsRejoinable` answers
   *    all three — asked there rather than re-derived here, because the
   *    session is the only thing that knows who is still connected.
   *  - **A spectator's view otherwise**, which is every other case: the
   *    table is full, the name is new, the seat was a bot from the start,
   *    or they were kicked. Watching needs no seat and has no limit.
   *
   * The client needs no new message: it is sent the lobby snapshot (which
   * is what tells it whether it has a seat) and then `started`, which is
   * the same pair a player who was here from the beginning receives.
   */
  private onLateJoin(
    channel: HostChannel,
    name: string,
    msg: JoinMsg,
    off: () => void,
  ): void {
    const session = this.session;
    if (!session) {
      channel.send({ type: "bye", reason: "that game has already started" });
      channel.close();
      return;
    }
    const wanted = name.trim();
    const seat =
      !msg.spectate &&
      wanted !== "" &&
      this.table.seats.some((s) => s.name === wanted) &&
      session.seatIsRejoinable(wanted)
        ? wanted
        : null;
    const guest: LobbyGuest = {
      channel,
      name: seat ?? (wanted || "Spectator"),
      seat,
      chatColor: cleanColor(msg.chatColor),
      off,
    };
    this.take(guest);
    // The snapshot first — it carries `you`, which is how their client
    // learns whether it is sitting down or watching — then the handover.
    channel.send(this.lobbyFor(guest));
    channel.send({ type: "started" });
    // The lobby stops listening on this channel; the session takes over,
    // exactly as it does for everybody at `start()`.
    guest.off();
    session.accept(channel);
    // SAID WHEN THEY SIT DOWN, not when they knock. A rejoin that is not
    // given its seat hangs up without a hello, and every such try used to
    // tell the table that somebody was watching. Subscribed after the
    // session, so by now it has answered the hello, or refused it and
    // hung up.
    const offHello = channel.onMessage((m) => {
      if (m.type !== "hello") return;
      offHello();
      if (!channel.open) return;
      this.say(
        seat ? `${seat} has rejoined the table.` : `${guest.name} is watching this game.`,
        "table",
        true,
      );
    });
  }

  /**
   * Keep a guest for as long as their connection lasts.
   *
   * A closed tab or a dead network says no `leave`, and a guest who went that
   * way kept their seat: the table looked ready, and was dealt with a seat
   * nobody could answer for. In the lobby there is nothing to wait for, so
   * it is the same as leaving. Once the game is dealt it is the session that
   * keeps the seat (§6.1), and coming back is a new arrival.
   */
  private take(guest: LobbyGuest): void {
    this.guests.push(guest);
    guest.channel.onClose?.(() => this.onLeave(guest.channel));
  }

  private uniqueName(name: string): string {
    const taken = new Set(this.table.seats.map((s) => s.name));
    const base = name.trim() || "Player";
    if (!taken.has(base)) return base;
    for (let n = 2; n < MAX_SEATS + 2; n++) {
      if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
    }
    return `${base} ${Date.now() % 1000}`;
  }

  private onSetDeck(channel: HostChannel, msg: SetDeckMsg): void {
    const guest = this.guests.find((g) => g.channel === channel);
    if (!guest || !guest.seat || this.started) return;
    const seat = this.table.seats.find((s) => s.name === guest.seat);
    if (!seat) return;
    seat.deck = msg.deck;
    // Validation is the host's, and its RESULT goes to everyone: a player
    // whose deck is refused must be told why, and the others must be told
    // why the game is not starting.
    this.broadcast();
  }

  /** A guest choosing whether their list can be copied after the game
   *  (§9.3). Theirs to set, and only before the deal. */
  private onSetShare(channel: HostChannel, msg: SetShareMsg): void {
    const guest = this.guests.find((g) => g.channel === channel);
    if (!guest || !guest.seat || this.started) return;
    if (typeof msg.share !== "boolean") return;
    const seat = this.table.seats.find((s) => s.name === guest.seat);
    if (!seat) return;
    seat.share = msg.share;
    this.broadcast();
  }

  /**
   * A guest renaming themselves.
   *
   * The HOST decides the final name, because a seat name is the engine's
   * seat id and two seats cannot share one — so a clash is numbered, the
   * same rule an arrival gets. The guest is told the result by the
   * broadcast rather than assuming its request stood.
   *
   * Refused once the game has started: by then the name is a seat id
   * threaded through the command log, the event log and the save file.
   */
  private onSetName(channel: HostChannel, msg: SetNameMsg): void {
    const guest = this.guests.find((g) => g.channel === channel);
    if (!guest || !guest.seat || this.started) return;
    const seat = this.table.seats.find((s) => s.name === guest.seat);
    if (!seat) return;
    const wanted = msg.name.trim();
    if (wanted === "" || wanted === seat.name) return;
    if (nameProblem(wanted)) return;
    // `uniqueName` measures against every seat INCLUDING this one, so a
    // guest re-sending their own name would be numbered. Free it first.
    seat.name = "";
    seat.name = this.uniqueName(wanted);
    guest.seat = seat.name;
    guest.name = seat.name;
    this.broadcast();
  }

  private onLeave(channel: HostChannel): void {
    const i = this.guests.findIndex((g) => g.channel === channel);
    if (i < 0) return;
    const [guest] = this.guests.splice(i, 1);
    if (!guest) return;
    guest.off();
    // The table is dealt: the seats are the session's, and nobody is looking
    // at a lobby.
    if (this.started) return;
    const seat = this.table.seats.find((s) => s.name === guest.seat);
    if (seat) {
      // The seat opens again, empty. Keeping their deck would deal a game
      // with a deck nobody at the table brought; their picture and their
      // answer about copying the deck are not the next player's either.
      // Numbered when two have left: seats can't share a name.
      seat.name = "";
      seat.name = this.uniqueName("Open seat");
      seat.kind = "open";
      seat.deck = null;
      seat.avatar = null;
      delete seat.share;
    }
    this.broadcast();
  }

  private lobbyFor(guest: LobbyGuest | null): HostMessage {
    const build = this.build();
    const seats: LobbySeat[] = this.table.seats.map((s) => ({
      name: s.name,
      kind: s.kind,
      mine: guest?.seat === s.name,
      // A LABEL, never the list. What is in a deck is its owner's
      // business, and after the deal it is hidden information.
      deck: s.deck === null ? null : deckLabel(s.deck, "a pasted deck list"),
      // The fingerprint IS shared, and that is the point of it: it says
      // two decks are the same without saying what either contains.
      deckHash: seatDeckHash(s, this.table.handPlay ? this.catalog : undefined),
      ready: s.deck !== null,
      share: sharesDeck(s),
      avatar: s.avatar ?? null,
    }));
    return {
      type: "lobby",
      code: this.code,
      seats,
      you: guest?.seat ?? null,
      problems: build.problems.map((p) => (p.seat ? `${p.seat}: ${p.problem}` : p.problem)),
      canStart: build.setup !== null,
      // Nobody joins an Any card table by surprise (hand-play-design §3).
      ...(this.table.handPlay ? { handPlay: true } : {}),
      // Nor a tournament table (docs/meialua-ideas-design.md §9.4.2).
      ...(this.table.tournament ? { tournament: { timeLimitMs: this.table.tournament.timeLimitMs } } : {}),
      ...(this.table.legalDecks ? { legalDecks: true } : {}),
      // Nor a table with hints (§7.3).
      ...(hintsAllowed(this.table) ? { hints: true } : {}),
    };
  }

  /** Tell this client's own screen. A chat line changes nothing about the
   *  table, so it needs this and not a whole `broadcast`. */
  private notify(): void {
    for (const cb of [...this.watchers]) cb();
  }

  private broadcast(): void {
    this.notify();
    for (const guest of this.guests) {
      if (guest.channel.open) guest.channel.send(this.lobbyFor(guest));
    }
  }

  /**
   * Deal the game and hand every channel to a `HostSession`.
   *
   * The guests are told `started` first, so a client knows to stop
   * rendering a lobby before the first `sync` lands on it.
   */
  start(): { transport: LocalTransport; session: HostSession } | null {
    const build = this.build();
    if (!build.setup || this.started) return null;
    this.started = true;

    const transport = new LocalTransport({
      setup: build.setup,
      gameId: newGameId(),
      log: new GameLog(new DevServerSink(), build.setup),
      // The HOST computes the result: it is the only side that sees the
      // game end, since a peer is simply told the final state. What is
      // done with it is the caller's — see `onResult`.
      onResult: this.onResult,
      // The pacing has to be live BEFORE the agents are attached below,
      // or every bot turn ahead of the first human decision is answered
      // instantly and the game opens on a board they already played
      // (owner report 2026-09-07). The host runs the agents, so this is
      // the one side that has to know — a peer only ever sees the result,
      // and sees it paced because the host paced it.
      aiDelayMs: loadSettings().aiDelayMs,
      // The host's setting, for the same reason: the lines are posted here
      // and guests are sent them (docs/meialua-ideas-design.md §7.1).
      explainBots: loadSettings().explainBots,
      openingDelayMs: OPENING_DELAY_MS,
      // What each seat brought, for the leaderboard row. A label, never a
      // list; resolved from the same seats the game is dealt from.
      deckLabels: Object.fromEntries(
        this.table.seats.flatMap((s) =>
          s.deck === null
            ? []
            : [[s.name, deckLabel(s.deck, "a pasted deck list")] as const],
        ),
      ),
    });
    // The host's Settings → Bots rows, as in a game with no guests: the bots
    // run in this browser.
    attachNewBots(transport, this.table, loadSettings());
    const decks = new Map(this.table.seats.map((s) => [s.name, s.deck]));
    // The seats a PERSON is sitting in as the game is dealt. Only these
    // can be reclaimed later; a seat that was a bot from the start stays
    // the table's (owner rule).
    const session = new HostSession(
      transport,
      this.table.seats.filter((s) => s.kind === "remote").map((s) => s.name),
      // Only a wait the lobby offers: this decides when a seat may change
      // hands (§6.1).
      {
        dropWaitMs: dropWaitOf(this.table.dropWaitMs),
        // Whose decks the table may copy once it ends (§9.3), fixed at the
        // deal: a seat that later changes hands keeps its player's answer.
        sharedSeats: this.table.seats.filter(sharesDeck).map((s) => s.name),
        hints: hintsAllowed(this.table),
        deckOf: (seat) => decks.get(seat) ?? null,
      },
    );

    for (const guest of [...this.guests]) {
      guest.off(); // the lobby stops listening; the session takes over
      guest.channel.send({ type: "started" });
      // Named, so a player whose line dies before they say hello is waited
      // for like any other.
      session.accept(guest.channel, guest.seat);
    }

    this.session = session;
    this.onStart(transport, session);
    return { transport, session };
  }

  close(reason = "the table closed"): void {
    this.session?.close(reason);
    // EMPTIED FIRST: closing a line runs `take`'s listener, which would pull
    // the guest out from under this loop and open their seat again.
    for (const guest of this.guests.splice(0)) {
      guest.off();
      if (guest.channel.open) {
        guest.channel.send({ type: "bye", reason });
        guest.channel.close();
      }
    }
  }
}

/**
 * The guest side of a lobby.
 *
 * Holds the last lobby the host sent and calls back when the game starts,
 * at which point the caller swaps its lobby screen for a `PeerTransport`
 * on the SAME channel.
 */
export class LobbyPeer {
  private lobby: LobbyState | null = null;
  private goodbye: string | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;
  /** We left, or the transport took the channel: its closing is not news. */
  private left = false;
  private detached = false;

  constructor(
    private readonly channel: PeerChannel,
    name: string,
    /** Fires once, when the host starts the game. */
    private readonly onStarted: () => void,
    /** Watch rather than play. */
    private readonly spectate = false,
    /** This player's picture, so the table can put a face to the name. */
    avatar: string | null = null,
    /** The colour their name is written in, so everyone sees them the
     *  same way. Travels with the join, like the picture. */
    chatColor: string | null = null,
  ) {
    this.off = this.channel.onMessage((msg) => this.receive(msg));
    // A connection that dies in the lobby sends no goodbye. Without this the
    // join screen waited for ever on a host that was already gone. A channel
    // that closed before we got here is reported too, as soon as the caller
    // reads `closedReason`.
    this.channel.onClose?.(() => {
      if (this.left || this.detached || this.goodbye !== null) return;
      this.goodbye = LOST_SENTENCE;
      this.emit();
    });
    this.channel.send({
      type: "join",
      version: PROTOCOL_VERSION,
      name,
      ...(spectate ? { spectate: true } : {}),
      ...(avatar ? { avatar } : {}),
      ...(chatColor ? { chatColor } : {}),
    });
  }

  /** True when this client is watching rather than taking a seat. */
  get spectating(): boolean {
    return this.spectate;
  }

  /**
   * The seat to play once the game starts, or null to WATCH.
   *
   * Null for somebody who came to play and got no seat, too: they arrived
   * after the deal, and the host hands them the table face down
   * (`LobbyHost.onLateJoin`).
   */
  get gameSeat(): string | null {
    return this.spectate ? null : (this.lobby?.you ?? null);
  }

  /**
   * Stop listening, leaving the channel open.
   *
   * Called when the game starts and a `PeerTransport` takes over the same
   * connection: the lobby has nothing further to say, and leaving it
   * subscribed would have two objects reading one stream.
   */
  detach(): void {
    this.detached = true;
    this.off();
  }

  get state(): LobbyState | null {
    return this.lobby;
  }

  get closedReason(): string | null {
    return this.goodbye;
  }

  /** Say what deck you are bringing. Freely re-sent — the host revalidates
   *  and everyone sees the result. */
  setDeck(deck: SetDeckMsg["deck"]): void {
    this.channel.send({ type: "setDeck", deck });
  }

  /** Say whether the table may copy your deck list after the game. */
  setShare(share: boolean): void {
    this.channel.send({ type: "setShare", share });
  }

  /** Ask to be called something else. The HOST decides the final name —
   *  it is a seat id, and a clash gets numbered — and the answer comes
   *  back in the next lobby broadcast, not from here. */
  setName(name: string): void {
    this.channel.send({ type: "setName", name });
  }

  /** Change the colour the host writes this player's name in. Sent rather
   *  than assumed: the host stamps every line from what IT recorded. */
  setColor(color: string): void {
    if (this.channel.open) this.channel.send({ type: "setColor", color });
  }

  leave(): void {
    this.left = true;
    if (this.channel.open) this.channel.send({ type: "leave" });
    this.channel.close();
  }

  /** Say something. Nothing is added locally: the host relays it back, so
   *  every client lists one conversation in one order (src/ui/chat.ts). */
  say(text: string): void {
    if (this.channel.open) this.channel.send({ type: "chat", text });
  }

  onChanged(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private receive(msg: HostMessage): void {
    if (msg.type === "lobby") {
      this.lobby = {
        code: msg.code,
        seats: msg.seats,
        you: msg.you,
        problems: msg.problems,
        canStart: msg.canStart,
        handPlay: msg.handPlay === true,
        tournament: tournamentOf(msg.tournament),
        legalDecks: msg.legalDecks === true,
        hints: msg.hints === true,
      };
      this.emit();
    } else if (msg.type === "chatLine") {
      addChat({
        from: msg.from,
        text: msg.text,
        at: msg.at,
        ...(msg.system ? { system: true } : {}),
        ...(msg.color ? { color: msg.color } : {}),
      });
      // …and repaint, or the line sits in the store unseen until something
      // else happens. Same omission as the host's `say`.
      this.emit();
    } else if (msg.type === "started") {
      this.onStarted();
    } else if (msg.type === "bye") {
      this.goodbye = msg.reason;
      this.emit();
    }
  }

  private emit(): void {
    for (const cb of [...this.listeners]) cb();
  }
}

export interface LobbyState {
  code: string;
  seats: LobbySeat[];
  you: string | null;
  problems: string[];
  canStart: boolean;
  /** The host's table is an Any card table. */
  handPlay: boolean;
  /** The host's tournament rules (§9.4.2), or null for Off. */
  tournament: { timeLimitMs: number | null } | null;
  /** The host's table takes tournament-legal decks only. */
  legalDecks: boolean;
  /** The host allows the Hint button (§7.3). */
  hints: boolean;
}

/**
 * Whether a shared table allows the Hint button
 * (docs/meialua-ideas-design.md §7.3): only when the host ticked it, and
 * never under tournament rules, where a bot's advice is outside help.
 * The one question, for the lobby message and the session alike.
 */
export function hintsAllowed(table: { hints?: boolean; tournament?: unknown }): boolean {
  return table.hints === true && !table.tournament;
}

/** Wire data, checked: a time limit is a positive number or null. */
function tournamentOf(raw: unknown): { timeLimitMs: number | null } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const ms = (raw as { timeLimitMs?: unknown }).timeLimitMs;
  if (ms === null) return { timeLimitMs: null };
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? { timeLimitMs: ms } : null;
}
