/**
 * The host/peer wire protocol (docs/multiplayer-design.md) — phase 6.
 *
 * Everything the two sides say to each other, and nothing about HOW it is
 * carried. PeerJS is one carrier; an in-memory pair of queues is another,
 * and that is what the tests use. Keeping the protocol above the carrier
 * is the same move as `LocalServer : public Server` one level down
 * (docs/cockatrice-lessons.md §2): the interesting half is testable
 * without a network.
 *
 * THE HOST IS AUTHORITATIVE. A peer never holds a `GameState` it can act
 * on — it holds the last masked snapshot the host chose to send, and every
 * intent goes back to the host to be validated against the legal-move
 * generator. That was already true of the engine before any of this
 * existed: it enumerates every legal option and rejects anything else, so
 * the host-authoritative half needed no engine work at all.
 *
 * Two properties of the message shapes are load-bearing:
 *
 *  1. **A `sync` carries a MASKED state.** Not the game state with a note
 *     saying what to hide — the hidden cards are already gone when it
 *     leaves the host. A peer cannot leak what it was never sent.
 *  2. **A `choose` names the decision it is answering** (`seq`). Over a
 *     network a click can arrive after the decision it was made against
 *     has already been answered by somebody else; the host refuses it
 *     rather than applying it to whatever is current now.
 */

import type { DecisionPoint, GameState, SeatId } from "../engine/index.ts";
import type { DeckToCopy } from "../ui/deckcopy.ts";
import type { PingTarget } from "../ui/ping.ts";
import type { TimeLeft } from "../ui/tournament.ts";
import type { LogNotice, RewindKind } from "../ui/transport.ts";

/** The protocol version. A peer on a different one is turned away with a
 *  message rather than left to fail in a confusing way later. 2: undo asks
 *  the table (`rewindAsk`, `rewindAnswer`, `rewindSettled`). 3: dropped
 *  seats wait and the table votes (`SyncMsg.drops`, `dropVote`). 4: a
 *  slow player can be nudged (`SyncMsg.asking`, `nudge`, `nudged`). 5: a
 *  card or mat can be pinged (`ping`, `pinged`). */
export const PROTOCOL_VERSION = 5;

// --- peer → host -----------------------------------------------------------

/** "Let me in." Sent once on connect, and again on a reconnect — the same
 *  `seat` re-attaches to that seat rather than taking a new one. */
export interface HelloMsg {
  type: "hello";
  version: number;
  /** The seat this peer is claiming, as assigned by the lobby. Ignored
   *  when `spectate` is set — a spectator claims none. */
  seat: SeatId;
  /** The sender's profile name. The host does NOT show it: a player is
   *  written under their seat, which the lobby may have numbered. */
  name?: string;
  /** The colour their name is written in, `#rrggbb`. Re-sent here as well
   *  as on `join` because a RECONNECT arrives straight at the session. */
  chatColor?: string;
  /**
   * Watch rather than play. A spectator is sent the table masked to
   * NOBODY — every hand face down, including the one they might have been
   * given — and never a decision, so there is nothing for them to answer
   * and nothing of anyone's to read.
   */
  spectate?: boolean;
}

/** "I choose this option, in answer to decision `seq`." */
export interface ChooseMsg {
  type: "choose";
  /** Per-peer request id, echoed in the ack so a caller can await it. */
  id: number;
  /** The `DecisionPoint.seq` this answers. Stale answers are refused. */
  seq: number;
  option: string;
}

/**
 * "I would like a seat at this table." Sent on arriving in a LOBBY, where
 * the host assigns the seat — unlike `hello`, which names a seat already
 * held and is how a dropped player comes back to a game in progress.
 */
export interface JoinMsg {
  type: "join";
  version: number;
  name: string;
  /** Watch rather than take a seat. A spectator is subject to none of the
   *  seat rules — any number may watch — and is sent the table masked to
   *  nobody once the game begins. */
  spectate?: boolean;
  /**
   * The joiner's avatar, as a data URI, so the table can put a face to a
   * name. Optional — a player with no picture is not a problem — and it
   * comes from their own profile, which is the only place one exists.
   *
   * Capped by the same limit the profile enforces (64KB, downscaled to
   * 128px), so it cannot be used to push a large payload at the host.
   */
  avatar?: string;
  /**
   * The colour this player's name is written in, `#rrggbb`.
   *
   * It arrives with the join for the same reason the avatar does: it is a
   * property of the PERSON, and the host stamps it onto every line it
   * relays so everybody at the table sees them the same way. The host
   * validates it — a peer's message is data, and this one ends up in a
   * `style` attribute.
   */
  chatColor?: string;
}

/** "This is the deck I am bringing." Re-sent freely: the lobby revalidates
 *  and tells everyone whether the table can start. */
export interface SetDeckMsg {
  type: "setDeck";
  /** A precon by set and name, or a deck list (named when it is a saved deck). */
  deck:
    | { kind: "precon"; set: string; name: string }
    | { kind: "paste"; text: string; name?: string };
}

/** "Let the table copy my deck list once the game is over" — or not.
 *  On by default; refused once the game has started, because the others
 *  sat down knowing the answer (docs/meialua-ideas-design.md §9.3). */
export interface SetShareMsg {
  type: "setShare";
  share: boolean;
}

/**
 * "Call me this instead."
 *
 * A name arrives from the joiner's profile, which is the right default;
 * changing it in the lobby is a separate act, because a seat name IS the
 * engine's seat id and two players at one table cannot share one. The host
 * decides the final name (it may number a clash) and says so in the next
 * lobby broadcast — the client never assumes its request was taken.
 *
 * Refused once the game has started: the name is the seat id by then, and
 * renaming it would rewrite the command log's subject halfway through.
 */
/**
 * "Write my name in this colour from now on."
 *
 * Sent when a player changes their colour, in the lobby or at the table.
 * The colour arrives with the `join` / `hello` too, but that is only the
 * value they had ON ARRIVAL — the host stamps every relayed line from
 * what IT recorded, so without this a guest could pick a colour and go on
 * being written in the old one for the rest of the session (owner report
 * 2026-09-07). Validated by the host like any other value off the wire:
 * it ends up in a `style` attribute.
 */
export interface SetColorMsg {
  type: "setColor";
  color: string;
}

export interface SetNameMsg {
  type: "setName";
  name: string;
}

/** "I am leaving." Distinct from simply vanishing: it frees the seat. */
export interface LeaveMsg {
  type: "leave";
}

/**
 * Something a player said, going UP to the host to be relayed.
 *
 * Carried on the same channel in BOTH phases, which is what lets one
 * conversation span the lobby and the game (src/ui/chat.ts). The host is
 * the only relay, so everyone lists it in the same order.
 */
export interface ChatMsg {
  type: "chat";
  text: string;
}

/** A seated peer's answer to the host's `rewindAsk`. A spectator's is
 *  ignored: only seated players are asked. */
export interface RewindAnswerMsg {
  type: "rewindAnswer";
  id: number;
  accept: boolean;
}

/** A seated peer's vote on a dropped seat (docs/meialua-ideas-design.md
 *  §6.1): `bot` gives it to a bot, false waits longer. `id` is the vote's,
 *  from `SyncMsg.drops`. A spectator's is ignored. */
export interface DropVoteMsg {
  type: "dropVote";
  id: number;
  bot: boolean;
}

/** "Nudge the player deciding `seq`" (docs/meialua-ideas-design.md
 *  §5.2). The host checks it and refuses quietly: a nudge is a courtesy. */
export interface NudgeMsg {
  type: "nudge";
  seq: number;
}

/**
 * "Give me one more interval on the pass clock" (docs/meialua-ideas-design.md
 * §4.7). Names the decision it was pressed against, as `choose` does: a
 * press that crossed the wire with the answer is for a decision that has
 * moved on, and the host ignores it. The host checks, too, that it is the
 * sender's own decision, that a clock is running on it, and that it has not
 * been extended already; anything else, malformed included, is ignored
 * quietly. It never answers or chooses anything.
 */
export interface WaitMsg {
  type: "wait";
  seq: number;
}

/**
 * This guest's auto-pass for ITS OWN seat (docs/meialua-ideas-design.md
 * §4.4): the lone-pass toggle and the three standing switches, all in one
 * message, sent whenever one changes and once when the table opens (a
 * reconnect included). The host takes the seat from the connection, never
 * from the message, so nobody sets another seat's. Ids are this peer's
 * stand-in ids; the host maps them back and keeps only minions that seat
 * controls and cards in its hand. A malformed message is ignored whole; a
 * spectator's is ignored.
 *
 * `endPhase` (§4.8) came later and is OPTIONAL on the wire: a guest on an
 * older version never sends it, and its message still applies, with that
 * switch off. No protocol version bump, as `wait` and this message had none.
 */
export interface SetAutoPassMsg {
  type: "setAutoPass";
  /** Answer a lone Pass (the existing toggle). */
  on: boolean;
  /** Don't ask me to block undirected actions. */
  undirected: boolean;
  /** Only these minions block, or null for off. */
  onlyBlockers: string[] | null;
  /** Don't wait on these hand cards. */
  skipCards: string[];
  /** End my phase when there's nothing to do (§4.8). Absent reads as off. */
  endPhase?: boolean;
}

/** "Look at this" (docs/meialua-ideas-design.md §6.3): a face-up card,
 *  by this peer's stand-in id, or a mat. The host checks it and refuses
 *  quietly. */
export interface PingMsg {
  type: "ping";
  target: PingTarget;
}

/** "I offer a draw" (docs/meialua-ideas-design.md §9.4.5), from a seated
 *  player still in. The host checks it and refuses quietly. */
export interface DrawOfferMsg {
  type: "drawOffer";
  /** An offer to concede to this seat (VEKN 3.5, §9.4.9) instead of a
   *  draw. The host checks it as it checks a draw. */
  concedeTo?: SeatId;
}

/** A seated player's answer to the open draw offer, `SyncMsg.draw.id`. */
export interface DrawAnswerMsg {
  type: "drawAnswer";
  id: number;
  accept: boolean;
}

export type PeerMessage =
  | HelloMsg
  | DrawOfferMsg
  | DrawAnswerMsg
  | ChooseMsg
  | JoinMsg
  | SetDeckMsg
  | SetShareMsg
  | SetNameMsg
  | SetColorMsg
  | LeaveMsg
  | ChatMsg
  | RewindAnswerMsg
  | DropVoteMsg
  | NudgeMsg
  | WaitMsg
  | SetAutoPassMsg
  | PingMsg;

/**
 * One dropped seat, as `SyncMsg.drops` carries it. IN THE SYNC rather than
 * in a message of its own, for the reason `botNames` is: a player who
 * reconnects mid-vote then needs no catch-up.
 */
export interface WireDrop {
  seat: SeatId;
  /** The player who dropped. */
  name: string;
  /** Milliseconds left on the clock, as `passIn` is; absent while the
   *  table votes. */
  clockMs?: number;
  /** The open vote; absent while the clock runs. */
  voteId?: number;
}

// --- host → peer -----------------------------------------------------------

/** "You are in, and you are this seat." */
export interface WelcomeMsg {
  type: "welcome";
  version: number;
  /** Null for a SPECTATOR: someone watching a seat they do not hold. */
  seat: SeatId | null;
  /** Every seat at the table, in seating order. */
  seats: SeatId[];
}

/**
 * The whole of what a peer knows: the table as this peer may see it, and
 * the decision it is being asked for — `null` when the game is waiting on
 * somebody else.
 *
 * The decision is withheld rather than merely ignored, because a
 * `DecisionPoint` carries the seat's legal OPTIONS, and another seat's
 * option list says what is in their hand.
 */
export interface SyncMsg {
  type: "sync";
  state: GameState;
  decision: DecisionPoint | null;
  /**
   * WHOSE decision it is, when it is not this peer's.
   *
   * The options are withheld — they say what is in somebody's hand — but
   * the NAME is public: everyone at a real table can see who is being
   * waited on. Without it an off-turn peer had `decision: null` and
   * nothing to tell it apart from a finished game, which is exactly what
   * it drew (owner report: "it says Game over on other players' turns").
   * Null when the game really is over.
   */
  deciding?: SeatId | null;
  /**
   * Log lines that are not engine events — a seat changing hands, say.
   * Sent whole rather than as a delta: a game produces a handful, and a
   * reconnecting peer needs the ones it missed.
   */
  notices?: LogNotice[];
  /**
   * Seat id → what to CALL it, when a bot has taken it over ("Bea Bot").
   *
   * DISPLAY ONLY: the seat id in `state` is untouched, because it is the
   * engine's identifier and every option id is written in terms of it.
   * Sent whole on every sync rather than as an event, for the same reason
   * the state is — a reconnecting peer then needs no catch-up.
   */
  botNames?: Record<string, string>;
  /**
   * Milliseconds left before the host passes for this peer, when the pass
   * clock is running on their decision (docs/pass-timeout-design.md §4).
   *
   * THE HOST'S CLOCK IS THE ONLY CLOCK. It runs the engine, so it is the
   * only side that knows when the decision was raised; a guest counting
   * for itself would be a second timer that disagreed with the one that
   * actually fires. What travels is therefore how much is LEFT, measured
   * as this message was built, and the guest counts down from receiving
   * it — which is also why this is not an absolute time: two browsers'
   * clocks are not the same clock.
   *
   * Absent means no clock is running, which is the ordinary case: the
   * setting is off by default, it never applies on the peer's own turn,
   * and a peer is sent no `decision` at all when the decision is not
   * theirs.
   */
  passIn?: number;
  /**
   * This peer may press Wait now (docs/meialua-ideas-design.md §4.7): the
   * clock runs on THEIR decision and has not been extended. Sent with
   * `passIn` and under the same rule, only to the peer being waited on.
   * TOLD, not worked out, so a guest who reloads or reconnects after the
   * press is shown no second button. Absent means no, as from an older
   * host, which also never sends a clock a guest could extend.
   */
  mayWait?: true;
  /** Seats whose player dropped and hasn't come back yet, with each one's
   *  clock or vote (docs/meialua-ideas-design.md §6.1). Absent when none. */
  drops?: WireDrop[];
  /**
   * The open decision, for Nudge (docs/meialua-ideas-design.md §5.2): its
   * `seq`, whose it is, how long it has been open (measured as this
   * message was built, as `passIn` is), and whether THIS peer has nudged
   * it. Who is thinking, and for how long, is public at a real table.
   * Absent when no PERSON is asked: a bot, a dropped seat, or a finished
   * game.
   */
  asking?: { seq: number; seat: SeatId; forMs: number; nudged: boolean };
  /**
   * Seat id → the deck that seat was dealt, for Copy deck
   * (docs/meialua-ideas-design.md §9.3). ONLY once the game has ended,
   * and only the seats whose player chose to share; a bot's always.
   * Before `GameEnded` a deck list is hidden information.
   */
  decks?: Record<string, DeckToCopy>;
  /** A tournament table's time limit (docs/meialua-ideas-design.md
   *  §9.4.4): what is LEFT as this message was built, as `passIn` is, and
   *  whether it runs. Absent on a table without a limit. */
  timeLeft?: TimeLeft;
  /** The open draw offer (§9.4.5), as `drops` is: in the sync, so a peer
   *  who reconnects mid-offer needs no catch-up. Absent when none. */
  draw?: WireDraw;
  /** The host says this seat may offer a draw now (`drawAsks`): one
   *  question, asked where every seat's player is known. */
  mayOfferDraw?: true;
  /** The seats this seat may offer to concede to now (`concedeAsks`,
   *  §9.4.9). Absent when none. */
  mayConcedeTo?: SeatId[];
  /** The host allows the Hint button at this table
   *  (docs/meialua-ideas-design.md §7.3). Absent means no, as from an
   *  older host. */
  hints?: true;
  /** The game's id, for the guest's own play stats, so that leaving and
   *  rejoining is one game (docs/play-stats-design.md §3). Absent from an
   *  older host, and an older guest ignores it. */
  gameId?: string;
}

/** An open draw offer, as `SyncMsg.draw` carries it. */
export interface WireDraw {
  id: number;
  /** Who offered it. */
  from: SeatId;
  /** Seats still to answer, and seats that accepted. */
  waiting: SeatId[];
  accepted: SeatId[];
  /** Milliseconds left, measured as the message was built. */
  expiresInMs: number;
  /** A concession's remaining player (§9.4.9). Absent on a draw. */
  winner?: SeatId;
}

/** The answer to one `choose`. `error` means the host refused it. */
export interface AckMsg {
  type: "ack";
  id: number;
  error?: string;
}

/** Turned away, or the game has ended. */
export interface ByeMsg {
  type: "bye";
  reason: string;
}

/** One seat as the lobby shows it. Deliberately a SUMMARY: a peer sees
 *  that a seat has a deck, never what is in it. */
export interface LobbySeat {
  name: string;
  /** "remote" is a seat another player has taken; "you" is the host's own.
   *  A recipient tells their own seat apart by `mine`, not by this. */
  kind: "you" | "ai" | "open" | "remote";
  /** Whose it is, from the recipient's point of view. */
  mine: boolean;
  /** A label such as "Brujah — Fifth Edition (Anarch)", or null. */
  deck: string | null;
  /**
   * The deck's fingerprint, so two players can confirm they have the same
   * cards without reading 90 lines aloud (docs/lobby-design.md §9). Null
   * when the deck has no valid build — there is nothing to fingerprint.
   */
  deckHash: string | null;
  ready: boolean;
  /** Whether this seat's deck list can be copied after the game (§9.3).
   *  Absent from an older host; a bot's is always true. */
  share?: boolean;
  /** This player's avatar, as a data URI, or null (a bot, or a player
   *  with no picture). Shown in the lobby and on the mat in game. */
  avatar?: string | null;
}

/** The whole lobby, re-sent on every change. Same reasoning as `sync`:
 *  small enough to re-send, and no divergence to debug. */
export interface LobbyMsg {
  type: "lobby";
  code: string;
  seats: LobbySeat[];
  /** The seat this peer holds, or null while still waiting for one. */
  you: string | null;
  /** Why the host cannot start yet. Everyone sees it, so nobody has to
   *  ask why the button is greyed out. */
  problems: string[];
  canStart: boolean;
  /** An Any card table, where unbuilt cards are played by hand. Absent
   *  from an older host, which is a Whole cards only table.
   *  docs/hand-play-design.md §3, §9.1 */
  handPlay?: boolean;
  /** Tournament rules and the time limit, null for none (§9.4.2). Absent
   *  when Off, and from an older host. */
  tournament?: { timeLimitMs: number | null };
  /** Tournament-legal decks only (§9.4.2). */
  legalDecks?: boolean;
  /** The host allows the Hint button (§7.3). Absent means no. */
  hints?: boolean;
}

/** The lobby is over; the game messages start now. */
export interface StartedMsg {
  type: "started";
}

/** A chat line going DOWN to everyone, the host having ordered it. */
export interface ChatLineMsg {
  type: "chatLine";
  from: string;
  text: string;
  at: number;
  /** A join, a leave, a bot taking over — nobody typed it. */
  system?: boolean;
  /** The sender's name colour, `#rrggbb`. Stamped by the host from what it
   *  knows about that player, never copied from their own message. */
  color?: string;
}

/**
 * The host asks to rewind a shared game (docs/meialua-ideas-design.md
 * §2.1). Sent to every seated peer, and to spectators, who see the banner
 * without the buttons.
 *
 * THE PREVIEW IS AN EVENT COUNT, not a description. Each peer's masked log
 * is as long as the host's, so `toEvent` lets a peer mark the lines it
 * already has after that point. The host sends no new text, so the preview
 * cannot leak.
 */
export interface RewindAskMsg {
  type: "rewindAsk";
  id: number;
  kind: RewindKind;
  /** The event count the game goes back to. */
  toEvent: number;
  /** How long is LEFT, as `SyncMsg.passIn` is: two browsers' clocks are
   *  not the same clock. */
  expiresInMs: number;
}

/** How a `rewindAsk` ended. "expired" went through: silence accepts. */
export interface RewindSettledMsg {
  type: "rewindSettled";
  id: number;
  outcome: "done" | "refused" | "expired";
}

/** "Somebody nudged you" (§5.2): play the alert, whatever the settings. */
export interface NudgedMsg {
  type: "nudged";
  from: string;
}

/** Somebody pinged a card or mat (§6.3), sent to every table. A card is
 *  named by the id THIS table knows it by; `color` is stamped by the host
 *  from what it knows about the pinger, as a chat line's is. */
export interface PingedMsg {
  type: "pinged";
  target: PingTarget;
  from: string;
  color: string;
}

export type HostMessage =
  | WelcomeMsg
  | SyncMsg
  | AckMsg
  | ByeMsg
  | LobbyMsg
  | StartedMsg
  | ChatLineMsg
  | RewindAskMsg
  | RewindSettledMsg
  | NudgedMsg
  | PingedMsg;

/**
 * A two-way link carrying one side's messages to the other.
 *
 * Deliberately tiny, and deliberately not a PeerJS type: a `DataConnection`
 * satisfies it with a few lines of adapter, and so does a pair of arrays.
 * Nothing above this line knows which it is talking to.
 */
export interface Channel<In, Out> {
  send(msg: Out): void;
  onMessage(cb: (msg: In) => void): () => void;
  close(): void;
  /** True until `close()`. A send on a closed channel is dropped, not an
   *  error: a peer disappearing is ordinary, not exceptional. */
  readonly open: boolean;
  /**
   * Called once when the channel shuts from EITHER end — including a
   * browser tab closed or a network gone, which send no goodbye. Optional
   * so a hand-built test channel need not have one.
   */
  onClose?(cb: () => void): void;
}

export type HostChannel = Channel<PeerMessage, HostMessage>;
export type PeerChannel = Channel<HostMessage, PeerMessage>;

/**
 * A connected pair of channels, for tests and for a same-tab "join your own
 * game" mode. Messages are delivered ASYNCHRONOUSLY (a resolved promise, so
 * on the microtask queue) on purpose: a loopback that delivered
 * synchronously would let a re-entrancy bug through that a real network
 * would find immediately.
 */
export function loopback(): { host: HostChannel; peer: PeerChannel } {
  const toHost: Array<(m: PeerMessage) => void> = [];
  const toPeer: Array<(m: HostMessage) => void> = [];
  let open = true;
  const closers: Array<() => void> = [];
  // Either end closing shuts both, and tells whoever asked — later, like
  // a real network would.
  const shut = (): void => {
    if (!open) return;
    open = false;
    void Promise.resolve().then(() => {
      for (const cb of closers.splice(0)) cb();
    });
  };

  // A message is dropped only if the channel was ALREADY closed when it
  // was sent. Once it is on the wire a later close does not recall it —
  // which matters because every goodbye is "send bye, then close", and a
  // loopback that cancelled it would make a peer look like it silently
  // vanished when in fact it had been told why.
  const deliver = <T>(subs: Array<(m: T) => void>, msg: T): void => {
    if (!open) return;
    void Promise.resolve().then(() => {
      for (const cb of [...subs]) cb(msg);
    });
  };

  return {
    host: {
      send: (m) => deliver(toPeer, m),
      onMessage: (cb) => {
        toHost.push(cb);
        return () => {
          const i = toHost.indexOf(cb);
          if (i >= 0) toHost.splice(i, 1);
        };
      },
      close: shut,
      onClose: (cb) => {
        closers.push(cb);
      },
      get open() {
        return open;
      },
    },
    peer: {
      send: (m) => deliver(toHost, m),
      onMessage: (cb) => {
        toPeer.push(cb);
        return () => {
          const i = toPeer.indexOf(cb);
          if (i >= 0) toPeer.splice(i, 1);
        };
      },
      close: shut,
      onClose: (cb) => {
        closers.push(cb);
      },
      get open() {
        return open;
      },
    },
  };
}
