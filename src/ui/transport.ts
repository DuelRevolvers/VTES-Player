/**
 * The transport seam (docs/cockatrice-lessons.md §2).
 *
 * The UI never touches the engine directly. It asks a GameTransport for the
 * current decision and the state to render, and submits option ids back.
 * Two implementations are intended:
 *
 *   - LocalTransport (here): the engine runs in this browser. Hotseat, solo
 *     testing against agents, and the phase-6 HOST all use it.
 *   - a peer transport (phase 6): sends the option id to the host over
 *     PeerJS and awaits the state the host sends back.
 *
 * This mirrors Cockatrice's `LocalServer : public Server` — single-player is
 * not a special code path, it is the real authority running in-process. The
 * two shapes that force the seam to exist NOW rather than later:
 *
 *   1. `choose()` is async, because over a network it is a round trip.
 *   2. `view()` returns a snapshot to render, not a live object the caller
 *      may reach into whenever it likes — a peer only ever has the last
 *      state the host sent.
 *
 * The engine needs no changes to support a remote client: it already
 * enumerates every legal option and rejects any id that is not one of them,
 * which is the whole of the host-authoritative half.
 */

import type {
  Agent,
  CommandLogEntry,
  DecisionPoint,
  GameEvent,
  GameState,
  LegalOption,
  SeatId,
} from "../engine/index.ts";
import { botOptions } from "../cards/effects/handplay.ts";
import {
  AGREED_DRAW,
  HAND_PLAY_OFF,
  HAND_PLAY_ON,
  TIME_UP,
  concedeTo,
  handPlayBuiltOn,
  redactFor,
  turnSeatOf,
  type VtesEngine,
  viewFor,
} from "../engine/index.ts";
import type { TimeLeft } from "./tournament.ts";
import { TimeLimitClock } from "./tournament.ts";
import type { PassSwitches } from "./passswitches.ts";
import { NO_PASS_SWITCHES, cleanPassSwitches, loneEnd, switchedPass } from "./passswitches.ts";
import type { DeckList, GameSetup } from "./decks.ts";
import { dealtDecks } from "./deckcopy.ts";
import type { GameLog } from "./gamelog.ts";
import type { SavedGame } from "./history.ts";
import { difficultyOf, playstyleOf } from "./botagent.ts";
import { decisionsIn, eventsKept, freshEngine, gameIdOf, replay, toSave, undo, undoToActionStart } from "./history.ts";
import type { GameResult } from "./results.ts";
import { resultFrom } from "./results.ts";

/**
 * Rewinding and persistence. Separate from GameTransport because it is a
 * privilege, not a given: a connected peer cannot unilaterally rewind a
 * shared game, so its transport reports `history: null` and the UI hides
 * the buttons. The host keeps it.
 */
/** The three rewinds a shared game asks the table about
 *  (docs/meialua-ideas-design.md §2.1). Load is not one: it is hidden
 *  while the game is shared. */
export type RewindKind = "undo" | "undoAction" | "restart";

export interface GameHistory {
  canUndo(): boolean;
  undo(count?: number): Promise<void>;
  /** Back to just before the current action was announced. */
  undoToActionStart(): Promise<void>;
  restart(): Promise<void>;
  /**
   * Where a rewind of this kind WOULD land, without going there: how many
   * decisions (`decisionsIn`) and how many of today's events would be left. A shared game asks the table
   * first and shows each player how far back it reaches, as an event count,
   * so the preview sends no new text (docs/meialua-ideas-design.md §2.1).
   * Optional, so a history with no preview keeps the interface.
   */
  rewindTarget?(kind: RewindKind): { decisions: number; events: number };
  /** Setup + command log — replays to this exact position anywhere. */
  snapshot(): SavedGame;
  load(save: SavedGame): Promise<void>;
}

/**
 * A log line that is not an engine event, and where it belongs.
 *
 * `afterEvent` is the length of the event log when it was written, which
 * is what lets the panel INTERLEAVE it rather than append it: the line
 * sits after that many events and before the next one, which is where it
 * actually happened.
 */
export interface LogNotice {
  text: string;
  afterEvent: number;
}

export interface GameTransport {
  /** The decision this client must answer, or null (game over, or it is
   *  another seat's turn and we are a spectator/peer). */
  decision(): DecisionPoint | null;
  /** The state to render. Local/host: the raw state, since the debug table
   *  is deliberately omniscient. A peer gets the masked view it was sent. */
  view(): GameState;
  /** Submit an option id. Rejects if the authority refuses it. */
  choose(optionId: string): Promise<void>;
  /** Notify on any state change. Returns an unsubscribe function. */
  onChanged(cb: () => void): () => void;
  /** Non-null when this client may rewind and save. */
  readonly history: GameHistory | null;
  /**
   * Milliseconds left before the table passes for the seat being asked,
   * or null when no clock is running on this decision.
   *
   * On the transport rather than computed in the UI because the AUTHORITY
   * owns the clock: the host runs it for every seat, including seats on
   * other machines, and a guest is TOLD how long it has left rather than
   * running a second timer that could disagree
   * (docs/pass-timeout-design.md §4).
   *
   * Optional, so a transport with no clock (and every test that predates
   * one) satisfies the interface unchanged.
   */
  passClockMs?(): number | null;
  /**
   * May the seat being asked press Wait on the pass clock now? True only
   * while a clock runs on this client's own decision and that decision has
   * not been extended yet (docs/meialua-ideas-design.md §4.7). The host's
   * own transport knows; a guest is TOLD (`SyncMsg.mayWait`).
   *
   * Optional for the reason `passClockMs` is: a transport with no clock
   * satisfies the interface unchanged.
   */
  passWaitOpen?(): boolean;
  /**
   * Press Wait: ask for one more interval on the clock running on the
   * decision now on the table. Never answers anything itself, and a press
   * the authority refuses (the decision moved on, already extended, no
   * clock) is ignored quietly.
   */
  passWait?(): void;
  /**
   * A GUEST tells the authority its own seat's auto-pass: the lone-pass
   * toggle and the standing switches (docs/meialua-ideas-design.md §4.4).
   * Only a remote transport has it; the authority's own screen calls
   * `LocalTransport.setAutoPass` and `setPassSwitches` directly.
   */
  sendAutoPass?(on: boolean, switches: PassSwitches): void;
  /** What is left of a tournament table's time limit, or null with none
   *  (docs/meialua-ideas-design.md §9.4.4). */
  timeLeft?(): TimeLeft | null;
  /**
   * Lines for the on-screen game log that are not engine events.
   *
   * "Bea was removed by the host; a bot is playing that seat now" is not
   * something the engine can know — nothing in the GAME changed — but it
   * changes who is answering, so it belongs in the log every player is
   * reading rather than in the chat, which is a conversation and scrolls
   * away (owner request). Newest last, the order the log is drawn in.
   *
   * Each carries `afterEvent`: how many engine events had happened when
   * it was written, so the log can put it back WHERE it happened. Without
   * that they could only be appended after everything, which left them
   * piled at the foot of the log with newer events above them — reported
   * as "stuck at the bottom" (owner, 2026-09-07).
   */
  notices?(): LogNotice[];
  /**
   * Seat id → what to CALL it, when that differs from its id.
   *
   * A seat a bot took over mid-game is "Bea Bot" on the mat. DISPLAY
   * ONLY, and that distinction is the whole of it: the seat name IS the
   * engine's identifier, so renaming it would invalidate every option id,
   * the command log and every saved game.
   *
   * It lives on the TRANSPORT rather than on the host session because
   * everybody at the table has to see it, and the transport is the one
   * thing both ends have — a label kept only on the host's side was a
   * relabelled mat on one screen out of four (owner request 2026-09-07).
   */
  botNames?(): Record<string, string>;
  /** Whose decision it is when this client is not the one being asked, so
   *  an off-turn player is told who they are waiting for rather than
   *  being shown an empty bar. Null when the game is over. */
  decidingSeat?(): SeatId | null;
  /**
   * The connection to the host closed with no goodbye, so the last table is
   * still here to read and nothing on it can be answered
   * (docs/meialua-ideas-design.md §6.2). Only a guest's transport has one.
   */
  readonly lost?: boolean;
  /**
   * When this client's oldest unanswered answer was sent, or null: what
   * the table's "Connecting to the host…" is measured from. Only a guest's
   * transport has one — an answer to the host's own engine never waits.
   */
  awaitingSince?(): number | null;
}

/**
 * A seat id no seat can have, so `redactFor` matches nobody and hides
 * everything. Used for the spectator view of a table with no human at it.
 */
const NO_SEAT = "\u0000nobody";

/** An auto-pass waits this long, drawn uniformly, in ms: a person's pace,
 *  so the speed of a pass says nothing about the hand (owner ruling
 *  2026-12-04, docs/meialua-ideas-design.md §2.2). */
export const AUTO_PASS_DELAY_MS: readonly [number, number] = [1000, 3000];

/** Is this the event that shows the table a choice a bot may explain (§7.1)?
 *  All of them are public to every seat (`EVENT_SIGHT` in `engine/wire.ts`).
 *  `TermsChosen` names no seat: only the caller chooses terms, and only
 *  the choice just applied can have made it. */
function showsChoice(ev: GameEvent, seat: SeatId): boolean {
  switch (ev.type) {
    case "ActionAnnounced":
    case "BlockDeclared":
    case "VoteCast":
    case "ContestPaid":
    case "ContestYielded":
      return ev.seat === seat;
    case "TermsChosen":
      return true;
    default:
      return false;
  }
}

/** The engine, in this browser, behind the transport interface. */
export class LocalTransport implements GameTransport {
  private engine: VtesEngine;
  private setup: GameSetup;
  /**
   * Seat id → the agent playing it. Whether a seat is AI-driven is a
   * CLIENT preference like auto-pass: it never enters the command log, so
   * a replay reproduces the same game whoever was at the controls
   * (docs/ai-v1-design.md §5). Mutable through `setAgent`, so a seat can
   * be handed over or taken back mid-game.
   */
  private readonly agents: Record<SeatId, Agent>;
  private readonly listeners = new Set<() => void>();
  /** Show every seat everything (debug). Off by default: hotseat players
   *  share a screen and must not see each other hidden cards. */
  private omniscient: boolean;
  /**
   * Seat id → answer for this seat when Pass is its ONLY legal option.
   *
   * Per seat and off by default, which is the standing rule: a player is
   * never skipped past a decision they could have made. When the option
   * list is a single `pass` there is no decision to skip — the engine is
   * asking a question with one answer.
   */
  private readonly autoPass: Record<SeatId, boolean>;
  /**
   * Seat id → its standing auto-pass switches (docs/meialua-ideas-design.md
   * §4.4): the block and card questions a player has declined in advance.
   * Off for every seat by default, set only by that seat (its own screen,
   * or its `setAutoPass` message), and like `autoPass` a preference: it
   * never reaches the command log. Ids are REAL ids and per game.
   */
  private readonly passSwitches: Record<SeatId, PassSwitches> = {};
  /**
   * How long to hold the table after an AI seat makes a VISIBLE move, so a
   * human at the same screen can read what happened before the next thing
   * happens. Milliseconds; 0 means step as fast as the engine can.
   *
   * DEFAULT 0, and that is deliberate: the batch harness, the fuzz and
   * every test drive this transport, and a pacing default would make all of
   * them wait on wall-clock time for a preference that only exists for a
   * person watching. The UI turns it on (docs/debug-ui-design.md §10).
   *
   * It is a CLIENT preference like auto-pass and omniscience: it never
   * reaches the command log, so the same game replays identically at any
   * speed. A test pins that.
   */
  private aiDelayMs: number;
  /** Post the reason for a bot's clear choices (§7.1). THE AUTHORITY'S
   *  copy, because the authority runs the bots: a guest only reads the
   *  notes it is sent. Never reaches the command log. */
  private explainBots: boolean;
  /**
   * How long a PERSON may sit on an off-turn decision before this
   * transport passes for them. 0 is off, and off is the default.
   *
   * THE ONE PLACE THE CLOCK LIVES, and it is here for the same reason the
   * agents and the game log are: only the authority sees every seat's
   * decision. A clock on each client would be five clocks with five
   * different ideas of when a decision was raised, and a guest's browser
   * has no reason to cooperate with one anyway — so the host runs it and
   * a guest is only ever TOLD what is left
   * (docs/pass-timeout-design.md §1).
   *
   * It does not break the owner's "never auto-skip a player" rule,
   * because it only ever answers a decision where PASS IS ALREADY LEGAL
   * and never one on the seat's own turn. Like `autoPass`, it is a
   * preference: it never reaches the command log, so the same game
   * replays identically with it on or off.
   */
  private passTimeoutMs: number;
  /** The running pass clock, if one is armed. */
  private passTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * The decision the clock is running on (`DecisionPoint.seq`) and when it
   * runs out (`Date.now()` + the interval).
   *
   * KEYED ON THE SEQ because arming is idempotent: `emit` fires on every
   * change and several paths call `stepAutomatic`, so "arm a clock for
   * this decision" has to be able to run twice without restarting the
   * count — otherwise a repaint would hand a stalling player a fresh
   * minute (docs/pass-timeout-design.md §3).
   */
  private passSeq: number | null = null;
  private passDueAt = 0;
  /**
   * The decision whose clock a Wait press has already extended
   * (docs/meialua-ideas-design.md §4.7): ONE extension per decision.
   *
   * A decision is only ever on the table once, in order, so remembering the
   * latest one is the same as remembering every one. Forgotten wherever the
   * engine is REPLACED (undo, restart, load: `resetPassClock`), because
   * there a seq can come round again attached to a decision the player has
   * not yet been given a Wait on.
   */
  private passExtendedSeq: number | null = null;
  /** The one-off beat before the game's first automatic move. */
  private readonly openingDelayMs: number;
  /**
   * Whether that beat is still owed.
   *
   * ONCE PER GAME. Held until the timer FIRES rather than cleared when
   * it is armed, because `setAgent` cancels any pending pump and the
   * shell attaches every bot in a row — see `pumpLoop`.
   *
   * An undo and a load call `stepAutomatic` again and do NOT re-arm it:
   * they land mid-game, where a hold before the next move would read as
   * the rewind having broken something. A restart deals the setup from
   * the top, genuinely is a new game, and does re-arm — see `history`.
   */
  private openingOwed = false;
  /**
   * The seat the person at this client is playing, if there is exactly
   * one. Null means hotseat: several humans share the screen, so the view
   * follows whoever is being asked instead. A client preference like the
   * rest — it never reaches the command log.
   */
  private localSeat: SeatId | null = null;
  /** Where a finished game is reported, for the leaderboard. Injected, so
   *  the transport does not reach into browser storage — the fuzz, the
   *  batch harness and every test run without one. */
  private readonly results: ((r: GameResult) => void) | null;
  /** What each seat brought, for the leaderboard. Display only: it never
   *  reaches the engine, the command log or a saved game. */
  private readonly deckLabels: Record<string, string>;
  /** This game has already been recorded. Cleared with the engine. */
  private recorded = false;
  /** The pending "take the next automatic step" timer, if one is running. */
  private pump: ReturnType<typeof setTimeout> | null = null;
  /**
   * The pending AUTO-PASS, if one is waiting (docs/meialua-ideas-design.md
   * §2.2). A seat with `autoPass` on is passed for after a random,
   * person-sized wait rather than at once, because a pass that comes back
   * instantly tells the table the seat had nothing to play.
   *
   * SEPARATE FROM `pump` ON PURPOSE. `pump` means "an AI's move is being
   * held back", which hides the option buttons (`isThinking`), stops the
   * pass clock and draws the table through the last human's eyes. Only the
   * last of those is right here: the decision is a person's, so the clock
   * runs exactly as it would for a person thinking (anything else would
   * be the tell again), and they may still click Pass themselves.
   */
  private lonePassTimer: ReturnType<typeof setTimeout> | null = null;
  /** The decision `lonePassTimer` was armed for. */
  private lonePassSeq: number | null = null;
  /** The auto-pass wait, as [shortest, longest] in ms. */
  private readonly autoPassDelay: readonly [number, number];
  /**
   * The last seat a human was actually asked about — whose eyes the table
   * is drawn through while an AI's move sits on the timer. Masking to the
   * *pending* seat instead would put an AI's hand on a shared screen for
   * the length of every pause.
   */
  private humanSeat: SeatId | null = null;
  /** This playthrough's log file, or null when nothing is being written. */
  private readonly log: GameLog | null;

  constructor(opts: {
    setup: GameSetup;
    agents?: Record<SeatId, Agent>;
    /** Resume by replaying these commands at construction. */
    commands?: CommandLogEntry[];
    /** Debug: show all hidden information. Default false. */
    omniscient?: boolean;
    /** Seats that auto-answer a lone Pass. Default: none. */
    autoPass?: Record<SeatId, boolean>;
    /**
     * How long an auto-pass waits, as [shortest, longest] in ms; each wait
     * is drawn uniformly between them from `Math.random`, never from the
     * game's random state, so replays and saves are untouched. Default
     * `AUTO_PASS_DELAY_MS`, 1 to 3 seconds (owner ruling 2026-12-04).
     *
     * ON BY DEFAULT, unlike `aiDelayMs`, because it is the safe side: it
     * only does anything for a seat with `autoPass` on, which the fuzz and
     * the batch harness never set, and every table the shell or the lobby
     * builds gets it without being told. A test that wants the old instant
     * answer passes `[0, 0]`.
     */
    autoPassDelayMs?: readonly [number, number];
    /** Pause after each visible AI move, in ms. Default 0 (instant). */
    aiDelayMs?: number;
    /** Post why a bot made a clear choice, as a log note
     *  (docs/meialua-ideas-design.md §7.1). Default false HERE, like the
     *  pacing: the fuzz, the batch harness and the card tests drive this
     *  transport. The player's setting is on by default, and every table
     *  the shell or the lobby builds passes it in. */
    explainBots?: boolean;
    /**
     * Pass for a person who sits on an OFF-TURN decision this long, in
     * ms. Default 0 (off).
     *
     * 0 for the same reason `aiDelayMs` is: the fuzz, the batch harness
     * and every card test drive this transport, and a clock would make
     * them depend on wall-clock time for a courtesy that only exists for
     * people sharing a table.
     */
    passTimeoutMs?: number;
    /**
     * Hold before the FIRST automatic move of the game, in ms.
     *
     * A table that opens with bots ahead of you played their whole first
     * round before anybody had looked at it — not because the pacing was
     * broken, but because there was no beat between the deal and the
     * first move, so the game appeared to start already in progress
     * (owner report 2026-09-07). This is that beat: the opening board
     * sits still long enough to be read, and then play begins.
     *
     * Separate from `aiDelayMs` because it answers a different question —
     * that one is the rhythm BETWEEN moves, this one is the pause before
     * anything happens at all — and because it must stay 0 for the fuzz,
     * the batch harness and every test, which finish thousands of games
     * and must never wait.
     */
    openingDelayMs?: number;
    /**
     * Write this playthrough to a log file. It belongs to the AUTHORITY
     * for the same reason the agents do: only this side sees every move,
     * including the ones no human is ever shown — an AI seat's turn, an
     * auto-pass, a rewind. A logger in the UI would record a game with
     * holes in it.
     */
    log?: GameLog;
    /** Called once, with the result, when the game ends. Injected rather
     *  than reaching into storage from here: the fuzz and the batch
     *  harness finish thousands of games and must record none of them. */
    onResult?: (r: GameResult) => void;
    /** Seat id → the deck label they brought, for the leaderboard row.
     *  A label, never a list — see `SeatResult.deck`. */
    deckLabels?: Record<string, string>;
    /** Time already used on a tournament table's clock, from a save
     *  (docs/meialua-ideas-design.md §9.4.4). Default 0. */
    timeUsedMs?: number;
    /** This game's id, for the play stats. It goes in every save and to
     *  every guest (docs/play-stats-design.md §3). */
    gameId?: string;
  }) {
    this.gameIdNow = opts.gameId ?? null;
    this.timeClock = new TimeLimitClock(opts.timeUsedMs ?? 0);
    this.deckLabels = opts.deckLabels ?? {};
    this.setup = opts.setup;
    this.agents = opts.agents ?? {};
    this.omniscient = opts.omniscient ?? false;
    this.autoPass = { ...(opts.autoPass ?? {}) };
    {
      const [lo, hi] = opts.autoPassDelayMs ?? AUTO_PASS_DELAY_MS;
      const min = Math.max(0, lo);
      this.autoPassDelay = [min, Math.max(min, hi)];
    }
    this.aiDelayMs = Math.max(0, opts.aiDelayMs ?? 0);
    this.explainBots = opts.explainBots ?? false;
    this.passTimeoutMs = Math.max(0, opts.passTimeoutMs ?? 0);
    this.openingDelayMs = Math.max(0, opts.openingDelayMs ?? 0);
    this.log = opts.log ?? null;
    this.results = opts.onResult ?? null;
    this.engine = opts.commands?.length
      ? replay(this.setup, opts.commands)
      : freshEngine(this.setup);
    this.openingOwed = this.openingDelayMs > 0;
    this.stepAutomatic();
    this.record();
    this.syncTimeLimit();
  }

  /**
   * The tournament time limit's clock (docs/meialua-ideas-design.md
   * §9.4.4). THE AUTHORITY'S ALONE, as the pass clock is: a guest is told
   * what is left. At zero it calls time once, through the table command,
   * so the log, a replay and a save all say when.
   */
  private timeClock: TimeLimitClock;
  /** Undo and restart keep it: they take back the same game. Load changes it. */
  private gameIdNow: string | null;

  /** The id of the game on the table, or null if nobody gave it one. */
  gameId(): string | null {
    return this.gameIdNow;
  }

  private timeTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  /** What is left of the time limit, or null on a table without one. */
  timeLeft(): TimeLeft | null {
    const limit = this.engine.state.tournament?.timeLimitMs;
    if (limit === undefined || limit === null) return null;
    const called = this.engine.state.timeCalled !== undefined;
    return {
      ms: called ? 0 : Math.max(0, limit - this.timeClock.used()),
      running: this.timeClock.running && !called && this.engine.decision() !== null,
    };
  }

  /** Stop or restart the clock: the host does while a seat is dropped, as
   *  a judge extends a table's time (VEKN 2.8, 3.3.3). */
  pauseTimeLimit(paused: boolean): void {
    if (paused === !this.timeClock.running) return;
    if (paused) this.timeClock.pause();
    else this.timeClock.resume();
    this.syncTimeLimit();
    this.emit();
  }

  /** Every seat still in agreed to a draw (VEKN 3.6, §9.4.5). */
  agreeDraw(): Promise<void> {
    return this.choose(AGREED_DRAW);
  }

  /** Every seat still in but `winner` concedes to it (VEKN 3.5,
   *  §9.4.9). */
  concede(winner: SeatId): Promise<void> {
    return this.choose(concedeTo(winner));
  }

  /**
   * Turn "Play cards by hand" on or off for the whole table: the host's
   * switch for built cards (docs/hand-play-built-cards-design.md §7). A
   * guest's transport has no such method, and no message asks for it. The
   * current setting is `handPlayBuiltOn(view())`, never a stored preference.
   * The Settings switch calls this.
   *
   * The question on the table stays the same question (`seq` is unchanged),
   * so whatever is being timed on it runs on:
   * - A bot's held move, or the opening beat, keeps its timer. Stepping here
   *   would cut the pause short and move the bot at the click.
   * - The pass clock keeps its time, and a Wait that was used stays used.
   * - A waiting auto-pass keeps its wait, unless the seat now has something
   *   to play. A seat left with a lone pass starts waiting.
   */
  setHandPlay(on: boolean): void {
    if (this.closed || !this.engine.decision()) return;
    if (handPlayBuiltOn(this.engine.state) === on) return;
    this.engine.choose(on ? HAND_PLAY_ON : HAND_PLAY_OFF);
    if (this.pump === null) {
      const dp = this.engine.decision();
      if (dp && !this.agents[dp.seat] && !this.autoPassOption(dp)) this.cancelPump();
      this.pumpLoop();
    }
    this.emit();
  }

  /** The table is left: no clock, bot or pass fires after this. */
  close(): void {
    this.closed = true;
    if (this.timeTimer !== null) clearTimeout(this.timeTimer);
    this.timeTimer = null;
    this.cancelPump();
    this.cancelPassClock();
  }

  /** Arm the timer for what is left. Re-armed on every change; stopped
   *  once time is called, the game is over, or the clock is paused. */
  private syncTimeLimit(): void {
    if (this.timeTimer !== null) clearTimeout(this.timeTimer);
    this.timeTimer = null;
    const limit = this.engine.state.tournament?.timeLimitMs;
    if (limit === undefined || limit === null || this.closed) return;
    if (!this.engine.decision()) {
      this.timeClock.pause();
      return;
    }
    if (this.engine.state.timeCalled || !this.timeClock.running) return;
    const left = Math.max(0, limit - this.timeClock.used());
    this.timeTimer = setTimeout(() => this.timeExpired(), left);
  }

  private timeExpired(): void {
    this.timeTimer = null;
    const left = this.timeLeft();
    if (this.closed || !left || this.engine.state.timeCalled || !this.engine.decision()) return;
    if (left.ms > 0) {
      this.syncTimeLimit();
      return;
    }
    this.engine.choose(TIME_UP);
    this.stepAutomatic();
    this.emit();
  }

  /** Write down whatever has happened, and close the file once the game
   *  is over. One call site, so nothing can be recorded twice or missed. */
  private record(): void {
    this.recordEnding();
    if (!this.log) return;
    if (this.engine.decision()) this.log.observe(this.engine.state);
    else this.log.finish(this.engine.state);
  }

  /**
   * Record a finished game for the leaderboard, exactly once.
   *
   * In the transport for the same reason the game log is: only the
   * AUTHORITY sees a game that bots finish. With three AI seats and
   * auto-pass on, the UI is never asked anything after the last human
   * decision, so a recorder in `DebugApp` would miss precisely the games
   * that ran to a conclusion on their own.
   *
   * `recorded` is the once-only latch, and it is reset by `undo`, `load`
   * and `restart` along with the engine — replaying past the end of a
   * game and playing it out again is a second game, and should count.
   */
  private recordEnding(): void {
    if (this.recorded || !this.results) return;
    if (this.engine.decision()) return;
    const result = resultFrom(this.engine.state, {
      bots: this.agentSeats,
      you: this.localSeat,
      decks: this.deckLabels,
    });
    if (!result) return;
    this.recorded = true;
    this.results(result);
  }

  decision(): DecisionPoint | null {
    return this.engine.decision();
  }

  /** Every seat's deck as it was dealt, for Copy deck (§9.3). Read from
   *  the live setup, which `load` replaces. Who may SEE them is the
   *  caller's question, not this one's. */
  dealtDecks(): Record<string, DeckList> {
    return dealtDecks(this.setup.decks);
  }

  /**
   * In hotseat, everyone shares one screen, so the view is masked to
   * whichever seat is being asked to decide — you see your own hand and
   * uncontrolled region and nobody else's, exactly as a peer will in phase
   * 6. `omniscient` turns that off for debugging.
   *
   * Between decisions (game over) there is nobody to mask to, so the raw
   * state is shown.
   *
   * WHILE AN AI'S MOVE IS ON THE TIMER the current decision belongs to that
   * AI — and masking to it would reveal its hand for the length of every
   * pause. So the pause is drawn through the last human's eyes instead; if
   * no human has been asked yet (every seat is an AI, and the table is
   * being spectated), it is drawn through nobody's, which hides everything.
   */
  view(): GameState {
    if (this.omniscient) return this.engine.state;
    // ONE HUMAN AT THIS CLIENT: mask to them, always. Following the
    // deciding seat is a HOTSEAT rule — it exists because several people
    // share the screen — and applying it to a solo game took the player's
    // own hand away from them every time a bot was thinking, which is
    // precisely when there is time to read it. Same masking rule, and now
    // the same subject as `stateFor` uses for a peer.
    if (this.localSeat !== null) return redactFor(this.engine.state, this.localSeat);
    const dp = this.engine.decision();
    if (!dp) return this.engine.state;
    // An auto-pass waiting on its timer is drawn like an AI's pause: the
    // seat is not looking, so a shared screen must not turn to its hand.
    if (!this.pump && !this.lonePassTimer) return redactFor(this.engine.state, dp.seat);
    return redactFor(this.engine.state, this.humanSeat ?? NO_SEAT);
  }

  /**
   * Name the one seat a person is playing at this client, if there is one.
   *
   * Null is HOTSEAT — several humans, one screen, no single "you" — and is
   * the default, so every existing caller and test is unchanged.
   */
  setLocalSeat(seat: SeatId | null): void {
    this.localSeat = seat;
    this.emit();
  }

  get localSeatId(): SeatId | null {
    return this.localSeat;
  }

  /**
   * The table as ONE named seat may see it — what the host sends a peer
   * (docs/multiplayer-design.md).
   *
   * `view()` masks to whichever seat is being ASKED, which is right for a
   * shared screen and wrong for a peer: a peer must see their own hand all
   * the time, and never anyone else's, whoever the game is currently
   * waiting on. Same masking rule, different subject.
   *
   * Deliberately ignores `omniscient`. That is a local debugging switch,
   * and a host flipping it must not start broadcasting everyone's hand to
   * the table.
   */
  stateFor(seat: SeatId): GameState {
    return redactFor(this.engine.state, seat);
  }

  /**
   * The table as a SPECTATOR may see it: masked to nobody, so every hand,
   * crypt and uncontrolled region is face down — including the ones a
   * player at the table can read.
   *
   * Masking to a seat id no seat holds is the whole implementation, which
   * is the payoff for `redactFor` being a total function of the seat
   * rather than a set of special cases.
   */
  spectatorState(): GameState {
    return redactFor(this.engine.state, NO_SEAT);
  }

  /** True while an AI's move is being held back so it can be watched. The
   *  UI shows a notice and hides the option buttons: the pending decision
   *  is the AI's, and a human must not be able to answer it for them. */
  get isThinking(): boolean {
    return this.pump !== null;
  }

  /** The pause after each visible AI move, in milliseconds. */
  get aiDelay(): number {
    return this.aiDelayMs;
  }

  /** Change the AI pacing. Dropping it to 0 releases a pause already in
   *  progress rather than making the player sit out the old interval. */
  setAiDelay(ms: number): void {
    this.aiDelayMs = Math.max(0, ms);
    this.stepAutomatic();
    this.emit();
  }

  /** Are bots' reasons being posted (§7.1)? */
  get explainsBots(): boolean {
    return this.explainBots;
  }

  /** Turn bots' reasons on or off from here on. Lines already posted stay:
   *  they were true when they were written. */
  setExplainBots(on: boolean): void {
    this.explainBots = on;
  }

  /** The pass clock's interval, in milliseconds. 0 means off. */
  get passTimeout(): number {
    return this.passTimeoutMs;
  }

  /**
   * Change the pass clock, or turn it off with 0.
   *
   * Re-arms against the decision on the table right now, so turning it on
   * mid-stall starts counting immediately rather than waiting for the next
   * decision — and turning it OFF releases the seat instead of letting the
   * old interval run out under them.
   */
  setPassTimeout(ms: number): void {
    this.passTimeoutMs = Math.max(0, ms);
    // The clock in flight was measured against the OLD interval, so it is
    // dropped rather than adjusted: a player who has been sitting there
    // for ten seconds is given the new interval in full, which is the
    // reading that can never take time away from somebody.
    this.cancelPassClock();
    this.syncPassClock();
    this.emit();
  }

  /**
   * Milliseconds left on the pass clock, or null when none is running.
   *
   * Rounded UP to the next whole millisecond so a live countdown never
   * shows 0 while the decision is still answerable.
   */
  passClockMs(): number | null {
    if (this.passTimer === null) return null;
    return Math.max(0, Math.ceil(this.passDueAt - Date.now()));
  }

  /**
   * Is a Wait press worth drawing? A clock is running, it has not run out,
   * and its decision has not been extended (docs/meialua-ideas-design.md
   * §4.7).
   *
   * Reads the clock's own record rather than asking the engine for the
   * decision: this is asked on every repaint and every sync, and a
   * `decision()` builds its legal options afresh. A running clock is armed
   * for the decision on the table (`syncPassClock` runs after every change
   * and every replacement drops it), so `passSeq` IS that decision.
   */
  passWaitOpen(): boolean {
    return (
      this.passTimer !== null &&
      this.passSeq !== null &&
      this.passExtendedSeq !== this.passSeq &&
      this.passDueAt > Date.now()
    );
  }

  /** The seat at THIS screen presses Wait, for the decision now on the
   *  table: the same extension a guest's `wait` message asks the host for,
   *  without the message (docs/meialua-ideas-design.md §4.7). */
  passWait(): void {
    const dp = this.engine.decision();
    if (dp) this.extendPassClock(dp.seq, dp.seat);
  }

  /**
   * Give the seat being asked one more interval on the pass clock, once for
   * this decision. The ONE place a Wait is granted: the host's own press
   * (`passWait`) and a guest's `wait` message (`HostSession.onWait`) both
   * end here, so neither can be granted a rule the other is refused.
   *
   * Returns whether it was granted. Refused, and quietly, when:
   *  - `seq` is not the decision now on the table (a press that crossed the
   *    wire with the answer), or it is not `seat`'s decision;
   *  - no clock is running on it (off, a bot, the seat's own turn, a
   *    decision with no pass in it: `passClockApplies`);
   *  - its clock has already run out (the pass is on its way); or
   *  - it was extended once already.
   *
   * ADDS an interval to what is left rather than restarting the count, so a
   * press can never take time away from somebody: the same rule
   * `setPassTimeout` follows the other way. The decision is unchanged and
   * nothing is chosen — the clock is the only thing that moves, and the
   * pass it will eventually take is still the engine's own offered `pass`
   * (docs/pass-timeout-design.md §0).
   */
  extendPassClock(seq: number, seat: SeatId): boolean {
    if (this.closed || this.passTimer === null) return false;
    const dp = this.engine.decision();
    if (!dp || dp.seq !== seq || dp.seat !== seat) return false;
    // ARMED FOR THIS decision, not merely armed: see `syncPassClock`.
    if (this.passSeq !== seq || this.passExtendedSeq === seq) return false;
    if (!this.passClockApplies(dp) || this.passDueAt <= Date.now()) return false;
    this.passExtendedSeq = seq;
    clearTimeout(this.passTimer);
    this.passDueAt += this.passTimeoutMs;
    this.passTimer = setTimeout(
      () => this.passClockExpired(),
      Math.max(0, this.passDueAt - Date.now()),
    );
    // AFTER the extension is recorded: `note` emits, and every screen
    // repaints from what is true by then, with no Wait left to press.
    this.note(`${dp.seat} asked for more time.`);
    return true;
  }

  /** True while the table is showing everything (the debug view). */
  get isOmniscient(): boolean {
    return this.omniscient;
  }

  setOmniscient(on: boolean): void {
    this.omniscient = on;
    this.emit();
  }

  /** Which seats currently auto-answer a lone Pass (a copy — settings are
   *  changed through setAutoPass, never by mutating this). */
  get autoPassSeats(): Record<SeatId, boolean> {
    return { ...this.autoPass };
  }

  /** Turn auto-pass on or off for one seat. Turning it ON steps forward
   *  immediately if that seat is sitting on a lone Pass right now. */
  setAutoPass(seat: SeatId, on: boolean): void {
    this.autoPass[seat] = on;
    this.stepAutomatic();
    this.emit();
  }

  /** One seat's standing switches (a copy): all off unless that seat set
   *  them (docs/meialua-ideas-design.md §4.4). */
  passSwitchesFor(seat: SeatId): PassSwitches {
    const sw = this.passSwitches[seat] ?? NO_PASS_SWITCHES;
    return {
      undirected: sw.undirected,
      onlyBlockers: sw.onlyBlockers === null ? null : [...sw.onlyBlockers],
      skipCards: [...sw.skipCards],
      endPhase: sw.endPhase,
    };
  }

  /**
   * Set one seat's standing switches. CHECKED HERE, the one place: a
   * malformed shape is refused whole, and an id that is not a minion the
   * seat controls, or a card in its hand, is dropped (`cleanPassSwitches`).
   * `real` turns a guest's stand-in ids back into real ones; the host's own
   * screen already holds real ids. Returns whether anything was set.
   *
   * Like `setAutoPass`, it steps forward at once if the seat is sitting on
   * a question its switches now decline — after the same random wait.
   */
  setPassSwitches(
    seat: SeatId,
    raw: unknown,
    real?: (id: string) => string | undefined,
  ): boolean {
    if (!this.engine.state.seats.some((s) => s.id === seat)) return false;
    const sw = cleanPassSwitches(raw, this.engine.state, seat, real);
    if (!sw) return false;
    this.passSwitches[seat] = sw;
    this.stepAutomatic();
    this.emit();
    return true;
  }

  /** Which seats an AI is currently playing (a copy). */
  get agentSeats(): Record<SeatId, boolean> {
    const out: Record<SeatId, boolean> = {};
    for (const id of Object.keys(this.agents)) out[id] = true;
    return out;
  }

  /** The agent playing a seat, or null for a person. */
  agentAt(seat: SeatId): Agent | null {
    return this.agents[seat] ?? null;
  }

  /**
   * Hand a seat to an AI, or take it back (phase 5).
   *
   * Seat-by-seat, like auto-pass, and for the same reason: the owner's
   * standing rule is that a player is never skipped past a decision, so
   * giving a seat away is an explicit act. `stepAutomatic` then plays that
   * seat exactly as it already played a scripted agent — the transport
   * needed no new machinery, which is what the seam was for.
   */
  setAgent(seat: SeatId, agent: Agent | null): void {
    if (agent) this.agents[seat] = agent;
    else delete this.agents[seat];
    this.stepAutomatic();
    this.emit();
  }

  /**
   * Write a line into the play log that is not a decision or an event.
   *
   * A player disconnecting and a bot taking their seat is not something
   * the engine can know — nothing in the game changed — but it changes who
   * is answering, so a log read afterwards has to say it happened. No-op
   * when there is no log (the fuzz, the batch harness, most tests).
   */
  note(text: string): void {
    this.log?.note(text);
    // …AND ON SCREEN. The log FILE is read afterwards; the players are
    // reading the panel, and a seat quietly changing hands mid-game is
    // exactly the thing they must not have to be told twice about.
    // STAMPED WITH WHERE IT HAPPENED, so the panel can put it back among
    // the events rather than piling it at the end.
    this.uiNotices.push({ text, afterEvent: this.engine.state.eventLog.length });
    this.emit();
  }

  /** The same lines, for the panel. Kept whole rather than windowed: a
   *  game produces a handful of these, not a stream. */
  private uiNotices: LogNotice[] = [];

  /** Which of `uiNotices` are bots' reasons, so a rewind can take back the
   *  ones about moves that no longer happened. */
  private readonly reasons = new Set<LogNotice>();

  /**
   * Post why `seat`'s bot made the choice just applied (§7.1).
   *
   * ONLY ONCE THE TABLE HAS SEEN THE CHOICE. The proof is the public event
   * the choice made, looked for among the events since `from`; with none
   * there, nothing is posted. The line is placed right after that event,
   * so it reads before whatever the choice went on to cause.
   *
   * EACH BOT SAYS A LINE ONCE A GAME. A bot bleeds its prey every turn for
   * the same reason, and saying it every time buried the log (measured: about
   * 78 lines a game at five seats, 21 this way). What has been said is
   * public, so a line kept back tells nobody anything new.
   *
   * Doesn't `emit`: every path that steps a bot ends in one.
   */
  private postReason(seat: SeatId, why: string, from: number): void {
    const events = this.engine.state.eventLog;
    const at = events.findIndex((ev, i) => i >= from && showsChoice(ev, seat));
    if (at < 0) return;
    const text = `${seat}: ${why}`;
    for (const said of this.reasons) if (said.text === text) return;
    // The log file is written as things happen: the events first, or the
    // reason would come before the move it is about.
    this.log?.observe(this.engine.state);
    this.log?.note(text);
    const notice: LogNotice = { text, afterEvent: at + 1 };
    this.reasons.add(notice);
    this.uiNotices.push(notice);
  }

  /** The engine was replaced by a shorter game: drop the reasons for moves
   *  past its end. The bots choose again, and may choose differently. */
  private dropReasonsAfter(events: number): void {
    this.uiNotices = this.uiNotices.filter((n) => {
      if (n.afterEvent <= events || !this.reasons.has(n)) return true;
      this.reasons.delete(n);
      return false;
    });
  }

  notices(): LogNotice[] {
    return [...this.uiNotices];
  }

  /**
   * Relabel a seat a bot has taken over. Display only — see
   * `GameTransport.botNames`.
   *
   * Emits, because the label is drawn on a mat: nothing in the GAME
   * changed, so without this the screens go on showing the old name until
   * something else happens to repaint them.
   */
  setBotName(seat: SeatId, label: string): void {
    // AN EMPTY LABEL REMOVES IT. The mats read "is there a bot label?" to
    // decide whether a seat is a bot's, so storing "" would leave a seat
    // a returning player has just taken back still drawn as a bot's
    // (`seatFaces` tests the key, not the value).
    if (label === "") delete this.botLabels[seat];
    else this.botLabels[seat] = label;
    this.emit();
  }

  private readonly botLabels: Record<SeatId, string> = {};

  botNames(): Record<string, string> {
    return { ...this.botLabels };
  }

  decidingSeat(): SeatId | null {
    return this.engine.decision()?.seat ?? null;
  }

  async choose(optionId: string): Promise<void> {
    // Async by contract, synchronous in fact: a local authority answers
    // immediately, a remote one will not.
    try {
      this.engine.choose(optionId);
    } catch (err) {
      // A rejected option is a UI or engine bug (or, in phase 6, the host
      // disagreeing). It is exactly what the log file exists for, so it is
      // written down before it is re-thrown to be shown to the player.
      this.log?.error(`rejected option "${optionId}"`, err);
      throw err;
    }
    this.stepAutomatic();
    this.emit();
  }

  onChanged(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  readonly history: GameHistory = {
    canUndo: () => decisionsIn(this.engine.state.commandLog) > 0,
    undo: async (count = 1) => {
      const before = this.commands();
      this.engine = undo(this.setup, before, count);
      this.recorded = false;
      // EVERY PATH THAT REPLACES THE ENGINE drops the pass clock, because
      // the decision seq it is keyed on can come round again attached to a
      // different question — `syncPassClock` would then see a match and
      // leave a clock running that was armed against a board nobody is
      // looking at any more. The same hazard `cancelPump` answers for the
      // pacing timer, and the clock is cancelled rather than adjusted for
      // the same reason it is on `setPassTimeout`: nobody loses time. The
      // Wait record goes with it (`resetPassClock`): a rewound decision is
      // a fresh one, with its Wait to press (§4.7).
      this.resetPassClock();
      this.rewindPastAutomatic(before);
      this.stepAutomatic();
      this.emit();
    },
    undoToActionStart: async () => {
      const before = this.commands();
      this.engine = undoToActionStart(this.setup, before);
      this.recorded = false;
      this.resetPassClock();
      this.rewindPastAutomatic(before);
      this.stepAutomatic();
      this.emit();
    },
    restart: async () => {
      this.engine = freshEngine(this.setup);
      this.recorded = false;
      this.dropReasonsAfter(-1);
      this.resetPassClock();
      // A restart IS a new game — it deals the same setup from the top —
      // so it re-arms the opening beat, exactly as the deal did. Undo and
      // load do not: those land mid-game, where a hold before the next
      // move would read as the rewind having broken something. For the same
      // reason, "Play cards by hand" is off again, as in every new game
      // (docs/hand-play-built-cards-design.md §12, question 4).
      this.openingOwed = this.openingDelayMs > 0;
      this.stepAutomatic();
      this.emit();
    },
    // THE SAME WALK the rewind takes, on a throwaway engine, so the count
    // the table is shown is the count the rewind lands on.
    rewindTarget: (kind: RewindKind) => {
      const before = this.commands();
      const engine =
        kind === "restart"
          ? freshEngine(this.setup)
          : this.pastAutomatic(
              kind === "undo"
                ? undo(this.setup, before, 1)
                : undoToActionStart(this.setup, before),
            );
      return {
        decisions: decisionsIn(engine.state.commandLog),
        events: eventsKept(before, engine.state),
      };
    },
    // WHO THE BOTS WERE goes in the save, because only this side knows.
    // The transport is what agents are attached to, so a save built
    // anywhere else would have to be told — and would one day not be.
    snapshot: () => ({
      ...toSave(
        this.setup,
        this.commands(),
        Object.keys(this.agentSeats),
        // How each bot was PLAYING, so a load resumes the same game
        // rather than the same board (docs/ai-playstyles-design.md §9.1).
        Object.fromEntries(
          // The agents themselves: `agentSeats` holds only `true`.
          Object.entries(this.agents)
            .map(([seat, agent]) => [seat, playstyleOf(agent)])
            .filter((e): e is [string, string] => e[1] !== null),
        ),
        // Only the Hard ones: an absent entry is Normal.
        Object.fromEntries(
          Object.entries(this.agents)
            .filter(([, agent]) => difficultyOf(agent) === "hard")
            .map(([seat]) => [seat, "hard"]),
        ),
      ),
      // Where the time limit's clock was (§9.4.4); only with a limit.
      ...(this.timeLeft() ? { timeUsedMs: Math.round(this.timeClock.used()) } : {}),
      ...(this.gameIdNow ? { gameId: this.gameIdNow } : {}),
    }),
    load: async (save: SavedGame) => {
      this.setup = save.setup;
      this.engine = replay(save.setup, save.commands);
      this.gameIdNow = gameIdOf(save);
      this.timeClock = new TimeLimitClock(save.timeUsedMs ?? 0);
      this.recorded = false;
      this.dropReasonsAfter(-1);
      this.resetPassClock();
      this.stepAutomatic();
      this.emit();
    },
  };

  private commands(): CommandLogEntry[] {
    return [...this.engine.state.commandLog];
  }

  /**
   * Step through every decision this transport can answer by itself — an
   * agent-driven seat, or a seat whose only option is Pass with auto-pass
   * on — until a human is asked, or the game ends.
   *
   * This belongs to the authority, not the UI: in phase 6 the host runs the
   * agents and peers only ever see the result. It is deliberately OUTSIDE
   * the engine, which keeps offering that lone Pass exactly as it always
   * has; skipping it is a client-side convenience, not a rule.
   *
   * With `aiDelayMs` set it stops after each VISIBLE agent move and comes
   * back on a timer. Cancelling any pending pump first makes this safe to
   * call from anywhere — undo, load and restart all replay into a fresh
   * engine, and a stale timer would then step a game that no longer exists.
   */
  private stepAutomatic(): void {
    this.cancelPump();
    this.pumpLoop();
  }

  /**
   * Answer automatic decisions until a human is asked, the game ends, or a
   * visible AI move earns a pause.
   *
   * ONLY A VISIBLE MOVE IS PACED. An impulse cycle asks every seat in turn
   * and most of those answers are Pass; pausing on each would spend most of
   * the delay budget on nothing happening, and the player would learn to
   * ignore it. A pass is applied instantly and the loop carries on, so what
   * the pacing actually measures out is one beat per thing you can see.
   *
   * The pause is taken AFTER the move is applied — the table shows what
   * happened, then holds — and only when another automatic step is waiting
   * behind it. Handing control back to a human never waits: they set their
   * own pace.
   */
  private pumpLoop(): void {
    this.pumpBody();
    // THE CLOCK MATCHES WHATEVER THE LOOP LEFT ON THE TABLE — a person
    // being asked something off-turn (arm it), an AI's move sitting on the
    // timer, or the end of the game (cancel it). Here rather than at each
    // of the loop's four exits, and here rather than in `stepAutomatic`,
    // because the pacing timers re-enter this method directly.
    this.syncPassClock();
  }

  private pumpBody(): void {
    for (;;) {
      const dp = this.engine.decision();
      if (!dp) return;
      const agent = this.agents[dp.seat];
      if (agent) {
        // THE OPENING BEAT, before anything at all has happened. Taken
        // here rather than in the constructor because that is the only
        // place that knows a bot is actually about to move: with the seat
        // order shuffled at the deal, whether anybody is ahead of you is
        // not decided until the game is. A table where the human leads
        // owes nothing and holds nobody up.
        //
        // `this.pump` is set, so `isThinking` is true and the screen
        // shows "X is deciding…" rather than a live board — the pause
        // reads as the game about to begin instead of as a freeze.
        // The latch is held until the timer actually FIRES, not cleared
        // when it is armed. `setAgent` and `setAiDelay` both call
        // `stepAutomatic`, which cancels any pending pump — and the shell
        // attaches every bot in a row, so arming on the first and
        // clearing the latch there would let the second cancel the hold
        // and step straight through it. Re-arming is harmless: it is
        // still one beat before anything moves.
        if (this.openingOwed) {
          this.pump = setTimeout(() => {
            this.pump = null;
            this.openingOwed = false;
            this.pumpLoop();
            this.emit();
          }, this.openingDelayMs);
          return;
        }
        // The masked state alongside the view: the same information, in
        // the form a SEARCH agent can apply a move to, and the same object
        // `stateFor` sends a peer (docs/ai-v2-design.md §2).
        // A bot never plays a card by hand, and closes a hand window it
        // finds itself in (hand-play §4): a seat can change hands mid-game.
        const id = agent.decide(
          dp,
          botOptions(this.engine.state, this.engine.registry, dp.options),
          viewFor(this.engine.state, dp.seat),
          redactFor(this.engine.state, dp.seat),
        );
        const visible = dp.options.find((o) => o.id === id)?.kind !== "pass";
        // Asked BEFORE the choice is applied, while the facts are the ones
        // it was made on; posted after, once the table has seen it.
        const why = this.explainBots ? (agent.explain?.() ?? null) : null;
        const from = this.engine.state.eventLog.length;
        this.engine.choose(id);
        if (why !== null) this.postReason(dp.seat, why, from);
        if (visible && this.aiDelayMs > 0 && this.nextIsAutomatic()) {
          this.pump = setTimeout(() => {
            this.pump = null;
            this.pumpLoop();
            this.emit();
          }, this.aiDelayMs);
          return;
        }
        continue;
      }
      const answer = this.autoPassOption(dp);
      if (!answer) {
        this.humanSeat = dp.seat;
        return;
      }
      // AN AUTO-PASS WAITS LIKE A PERSON (docs/meialua-ideas-design.md
      // §2.2). Answered at once, it told every screen that the seat had
      // nothing to play. The answer is still the ordinary `pass` command
      // (or, with "End my phase when there's nothing to do", §4.8, the
      // ordinary `end`), so the command log, replays and saves are exactly
      // as before. The same wait, and the same masked view, for a lone
      // pass, for one the standing switches take (§4.4) and for a lone
      // `end`: which of them it was must not show either.
      // Already waiting on this very question: leave it be. Re-drawing the
      // wait on every re-entry would restart it, and leak the old timer.
      if (this.lonePassTimer !== null && this.lonePassSeq === dp.seq) return;
      const wait = this.autoPassWait();
      if (wait > 0) {
        if (this.lonePassTimer !== null) clearTimeout(this.lonePassTimer);
        const seq = dp.seq;
        this.lonePassSeq = seq;
        this.lonePassTimer = setTimeout(() => this.lonePassDue(seq), wait);
        return;
      }
      this.engine.choose(answer.id);
    }
  }

  /** One auto-pass wait, uniform in `autoPassDelay`. `Math.random`, never
   *  the game's random state: drawing from that would change the deal. */
  private autoPassWait(): number {
    const [min, max] = this.autoPassDelay;
    return Math.round(min + Math.random() * (max - min));
  }

  /**
   * The auto-pass wait ran out: answer, if the question is still the one it
   * was armed for. RE-CHECKED, like `passClockExpired`: a timer is the one
   * place in this file that can fire against a game other than the one it
   * was armed against, and the seat may have answered, or switched
   * auto-pass (or the end switch, §4.8) off, in the meantime. The answer is
   * read off the CURRENT option list again, so it is always an option the
   * engine is offering now: a `pass`, or a lone `end`.
   */
  private lonePassDue(seq: number): void {
    this.lonePassTimer = null;
    this.lonePassSeq = null;
    const dp = this.engine.decision();
    const answer = dp && dp.seq === seq ? this.autoPassOption(dp) : null;
    if (answer) this.engine.choose(answer.id);
    this.pumpLoop();
    this.emit();
  }

  /** Is the decision now on the table one this transport answers itself?
   *  If not, there is nothing to pace — the human is next. */
  private nextIsAutomatic(): boolean {
    const dp = this.engine.decision();
    if (!dp) return false;
    return this.agents[dp.seat] !== undefined || this.autoPassOption(dp) !== null;
  }

  /** Cancel BOTH automatic timers: an AI's paced move and a waiting
   *  auto-pass. Every path that replays into a fresh engine comes through
   *  `stepAutomatic`, which calls this, and then re-arms whichever applies. */
  private cancelPump(): void {
    if (this.lonePassTimer !== null) {
      clearTimeout(this.lonePassTimer);
      this.lonePassTimer = null;
      this.lonePassSeq = null;
    }
    if (this.pump === null) return;
    clearTimeout(this.pump);
    this.pump = null;
  }

  /**
   * Make the pass clock agree with the decision on the table: arm one,
   * leave a running one alone, or cancel it.
   *
   * IDEMPOTENT ON THE DECISION. Every call that changes anything ends in
   * `emit`, and several of them re-enter `pumpLoop`, so this runs many
   * times per decision — restarting the count on each would hand a
   * stalling player a fresh interval every time anybody else's screen
   * repainted. The seq is the identity of the question being asked, so
   * "same seq, clock already running" means leave it be.
   */
  private syncPassClock(): void {
    const dp = this.engine.decision();
    if (dp && this.passTimer !== null && this.passSeq === dp.seq) return;
    this.cancelPassClock();
    if (!dp || !this.passClockApplies(dp)) return;
    this.passSeq = dp.seq;
    this.passDueAt = Date.now() + this.passTimeoutMs;
    this.passTimer = setTimeout(() => this.passClockExpired(), this.passTimeoutMs);
  }

  private cancelPassClock(): void {
    if (this.passTimer !== null) clearTimeout(this.passTimer);
    this.passTimer = null;
    this.passSeq = null;
  }

  /** Drop the clock AND the record of which decision was extended: every
   *  path that replaces the engine, where a decision seq can come round
   *  again attached to a different question. A change of interval or a
   *  close only cancels, so a decision's one Wait stays spent. */
  private resetPassClock(): void {
    this.cancelPassClock();
    this.passExtendedSeq = null;
  }

  /**
   * Does a clock run on this decision? (owner request 2026-09-21:
   * *"only … when players are given a choice to play card from their hand
   * or pass during other player's turn, not on their turn"*.)
   *
   * Four conditions, and each one is load-bearing
   * (docs/pass-timeout-design.md §2):
   *
   *  1. **The clock is on.** Off is the default and the owner's standing
   *     rule is that a player is never skipped.
   *  2. **A PERSON is being asked.** A bot answers in microseconds and
   *     already has its own pacing; a clock on it would be a clock on the
   *     pacing.
   *  3. **It is somebody ELSE'S turn.** A player is never hurried through
   *     their own turn, however long they take over it — that is where the
   *     real decisions are, and it is what the owner asked for explicitly.
   *  4. **PASS IS ALREADY LEGAL.** This is the whole safety argument. The
   *     clock never chooses between options, it only takes the one answer
   *     the engine is already offering, so it cannot reach a mandatory
   *     decision (a strike, a discard-down, a forced choice frame) — those
   *     enumerate no `pass` at all, and a table that timed one out would
   *     have to invent an answer to it.
   *
   * The window is deliberately NOT part of the test. Off-turn windows
   * where pass is legal are the reaction and block window, the combat card
   * windows a blocked minion's controller sits in, and a referendum's
   * polling — every one of them a voluntary "do you want to do something
   * about this?", which is exactly the class the request describes.
   */
  private passClockApplies(dp: DecisionPoint): boolean {
    if (this.passTimeoutMs <= 0) return false;
    // An AI's move is being held back to be watched: the decision on the
    // table is the AI's, not a person's, and nobody is stalling.
    if (this.pump !== null) return false;
    if (this.agents[dp.seat] !== undefined) return false;
    if (this.onOwnTurn(dp)) return false;
    return dp.options.some((o) => o.kind === "pass");
  }

  /** Is this decision on the deciding seat's OWN turn? The one test both
   *  the pass clock and the standing switches (§4.4) spare a seat by. */
  private onOwnTurn(dp: DecisionPoint, state: GameState = this.engine.state): boolean {
    return turnSeatOf(state) === dp.seat;
  }

  /**
   * The clock ran out: pass for them, and say so in the log.
   *
   * RE-CHECKED at the moment of firing rather than trusted from the
   * moment of arming. A timer callback is the one place in this file that
   * can run against a game other than the one it was armed against — a
   * load or a restart can land on the same decision seq — so the answer is
   * read off the CURRENT option list or not given at all.
   */
  private passClockExpired(): void {
    this.passTimer = null;
    this.passSeq = null;
    const dp = this.engine.decision();
    if (!dp || !this.passClockApplies(dp)) return;
    const pass = dp.options.find((o) => o.kind === "pass");
    if (!pass) return;
    // BEFORE the pass, so the line is stamped with the event count as it
    // was and the log reads in the order it happened. `note` emits, so
    // every screen has the line even if the choose below throws.
    this.note(`${dp.seat} ran out of time, and the table passed for them.`);
    try {
      this.engine.choose(pass.id);
    } catch (err) {
      // Unreachable in principle — the id came off the list we just read —
      // but a throw inside a timer is invisible, and this is what the log
      // file exists for.
      this.log?.error(`pass clock could not answer "${pass.id}"`, err);
      return;
    }
    this.stepAutomatic();
    this.emit();
  }

  /** A decision this transport would answer for the seat: auto-pass is on
   *  and Pass is the whole option list. */
  private isLonePass(dp: DecisionPoint): boolean {
    return (
      (this.autoPass[dp.seat] ?? false) &&
      dp.options.length === 1 &&
      dp.options[0]!.kind === "pass"
    );
  }

  /**
   * The option this transport takes for a PERSON's seat, or null when they
   * are asked: a lone pass with auto-pass on, a question every real option
   * of which the seat's standing switches decline
   * (docs/meialua-ideas-design.md §4.4), or, on the seat's own turn, a minion
   * phase whose ONLY option is `end` with "End my phase when there's
   * nothing to do" on (§4.8).
   *
   * ALWAYS THE OPTION OF THE RIGHT KIND (`pass`, or `endMinionPhase`), never
   * `options[0]` by position. A seat an agent plays is the agent's (bots are
   * untouched by the switches).
   *
   * THE THREE PASS SWITCHES NEVER ACT ON THE SEAT'S OWN TURN (a build
   * decision, 0.13.66), by the same test the pass clock spares it by (`onOwnTurn`):
   * that is where the real decisions are, so a marked master never ends a
   * master phase. The lone-pass toggle has no turn test, and keeps none: a
   * lone pass is a question with one answer. The END switch is the
   * opposite case and acts ONLY on the own turn: the minion phase it ends
   * exists nowhere else, and its lone option leaves nothing to decide.
   */
  private autoPassOption(
    dp: DecisionPoint,
    state: GameState = this.engine.state,
  ): LegalOption | null {
    if (this.agents[dp.seat] !== undefined) return null;
    if (this.isLonePass(dp)) return dp.options[0]!;
    const sw = this.passSwitches[dp.seat];
    if (!sw) return null;
    if (this.onOwnTurn(dp, state)) return loneEnd(dp, sw);
    return switchedPass(dp, state, sw);
  }

  /**
   * Rewind past decisions this transport answers itself.
   *
   * Undo replays a shorter command log, and `stepAutomatic` then re-answers
   * anything automatic — so undoing onto an auto-passed or agent-driven
   * decision would land right back where it started and the button would
   * look broken. Keep stepping back until a human is being asked something.
   */
  private rewindPastAutomatic(before: readonly CommandLogEntry[]): void {
    this.engine = this.pastAutomatic(this.engine);
    this.dropReasonsAfter(eventsKept(before, this.engine.state));
  }

  /** The walk itself, on any engine — `history.rewindTarget` previews a
   *  rewind with it, so the preview and the rewind cannot disagree. */
  private pastAutomatic(engine: VtesEngine): VtesEngine {
    for (;;) {
      const dp = engine.decision();
      if (!dp) return engine;
      if (!this.agents[dp.seat] && !this.autoPassOption(dp, engine.state)) return engine;
      const commands = [...engine.state.commandLog];
      // Decisions, not commands: `undo` puts the "Play cards by hand" switch
      // back, so the log may never be empty and this would never end.
      if (decisionsIn(commands) === 0) return engine;
      engine = undo(this.setup, commands, 1);
    }
  }

  private emit(): void {
    // Every path that changes the game ends here, so this is the one place
    // the log has to be brought up to date. `record()` is keyed on how far
    // it has already got, so the calls that changed nothing cost nothing.
    this.record();
    // …and the one place the time limit is re-armed (§9.4.4).
    this.syncTimeLimit();
    for (const cb of [...this.listeners]) cb();
  }
}
