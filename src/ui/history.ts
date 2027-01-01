/**
 * Undo, save and load for the debug UI (docs/debug-ui-design.md §5).
 *
 * All three are the SAME operation: rebuild a fresh engine from the setup
 * and replay a prefix of the command log. `GameState.commandLog` records
 * (seq, seat, option) and the setup fixes the RNG seed, so replaying is
 * exact — architecture principle 2 (deterministic + event-sourced) paying
 * out. No snapshot stack, no state diffing.
 */

import { isPlaystyle } from "../ai/playstyles.ts";
import { buildHandlerRegistry } from "../cards/effects/cards.ts";
import { registryFor } from "../cards/effects/handplay.ts";
import type { CommandLogEntry, GameState, HandlerRegistry, RegistryBuilder } from "../engine/index.ts";
import { HAND_PLAY_OFF, HAND_PLAY_ON, VtesEngine, handPlayBuiltOn, isHandPlaySwitch } from "../engine/index.ts";
import type { GameSetup } from "./decks.ts";
import { buildGame } from "./decks.ts";
import { isDifficulty } from "./settings.ts";

export interface SavedGame {
  version: 1;
  setup: GameSetup;
  commands: CommandLogEntry[];
  /**
   * Which seats an AI was playing when this was saved.
   *
   * NOT game state, and it does not contradict `settings.ts`'s rule that a
   * save carries no preferences: that rule is about REPLAY, and it still
   * holds — the answers are all in `commands`, so this game replays
   * identically whoever is handed the seats afterwards. What it fixes is
   * a game coming back UNPLAYABLE: without it, loading a private table
   * leaves three bot seats with nobody driving them and one human being
   * asked to answer for all four.
   *
   * Optional because it was added after saves already existed — a file or
   * a slot written before this field simply does not have it, and the
   * loader says what it assumed rather than guessing silently.
   */
  botSeats?: string[];
  /**
   * How each bot seat was PLAYING when this was saved, keyed by seat id.
   *
   * It passes the same test `botSeats` beside it does, and for the same
   * reason: the rule that a save carries no preferences is about REPLAY,
   * which is unaffected — the answers are all in `commands`. What a
   * playstyle affects is the decisions a bot makes **from here**, so a
   * save without it resumes a different game from the same board. That
   * is the continuity problem `botSeats` was added to solve, one step
   * further in (owner decision, 2026-09-18).
   *
   * Keyed by SEAT rather than positional: the Profile panel's list is
   * "Bot 1…5" slots, and a save knows real seats.
   *
   * Optional, and `version` stays 1 — a save written before this field
   * simply does not have it, and an absent field falls back to the DECK's
   * style, which is exactly the "Default" behaviour. The
   * backwards-compatible path and the correct path are the same path.
   */
  botPlaystyles?: Record<string, string>;
  /**
   * Which bot seats were Hard, keyed by seat id, for the same reason as
   * `botPlaystyles`. Only Hard seats are written; an absent entry (and so
   * every older save) is Normal.
   */
  botDifficulties?: Record<string, string>;
  /**
   * How long the game has been PLAYED, in milliseconds — the table's
   * `PlayClock`, which counts only while a table is open
   * (docs/meialua-ideas-design.md §9.2).
   *
   * Not game state, for the same reason as the two fields above: replay
   * never reads it. Optional, and `version` stays 1 — an older save just
   * resumes the clock from 0.
   */
  playedMs?: number;
  /**
   * Time used on a tournament table's clock (docs/meialua-ideas-design.md
   * §9.4.4), so a load resumes the time limit where it was. Not replay
   * state: when time was CALLED is in `commands`. Absent with no limit.
   */
  timeUsedMs?: number;
  /**
   * Which game this is, so the play stats count it once however many times
   * it is saved and loaded (docs/play-stats-design.md §3). Not replay state.
   * Absent in an older save: `gameIdOf` works one out.
   */
  gameId?: string;
}

/** Is this a game's id? It can come from a file or from another player. */
export const isGameId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;

/** A random id for a new game. `randomUUID` needs HTTPS or localhost, so this
 *  doesn't use it. */
export function newGameId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A save's id, or the one worked out from its setup when it has none. Every
 *  save of one game has the same setup, so they all get the same id. */
export function gameIdOf(save: SavedGame): string {
  if (save.gameId !== undefined) return save.gameId;
  const text = JSON.stringify(save.setup);
  const hash = (start: number): string => {
    let h = start;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, "0");
  };
  return `old-${hash(0x811c9dc5)}${hash(text.length)}`;
}

/** Built once: each undo builds an engine, and the by-hand versions are
 *  cached by the registry they come from. Nothing writes on it. */
let shared: HandlerRegistry | undefined;

/**
 * An engine on `state`, at the deal or in mid-game — the one place the UI
 * builds one. On an Any card table it runs on the game's own registry, the
 * shared one plus the cards played by hand (docs/hand-play-design.md §9.2).
 *
 * It also gives the engine the function that builds that registry, because
 * the "Play cards by hand" switch changes it in the middle of a game and the
 * engine can't import card code (docs/hand-play-built-cards-design.md §7).
 */
export function engineOn(state: GameState): VtesEngine {
  const build: RegistryBuilder = (s) => registryFor(s, (shared ??= buildHandlerRegistry()));
  return new VtesEngine(state, build(state), build);
}

/** A brand new engine dealt from `setup`. */
export function freshEngine(setup: GameSetup): VtesEngine {
  return engineOn(buildGame(setup));
}

/** Replay `commands` (or a prefix of them) into a brand new engine. */
export function replay(setup: GameSetup, commands: CommandLogEntry[]): VtesEngine {
  const engine = freshEngine(setup);
  for (const cmd of commands) {
    // A prefix of a valid log is always itself valid; if it ever is not,
    // that is a determinism bug worth surfacing loudly rather than
    // silently truncating the game.
    engine.choose(loggedOption(engine, cmd.option));
  }
  return engine;
}

/**
 * The option a logged command names now. A log written before the prisci block
 * (docs/ballots-design.md §5) has a priscus casting `vote:<minion>:<way>`,
 * and what that vampire casts now is `vote:ballot:<minion>:<way>`: the same
 * vampire voting the same way. Every other id is itself, and one that isn't
 * offered still fails loudly in `choose`. Only a vote asks the engine for its
 * options here, so a long replay costs no more.
 *
 * The rush into a marked Red List minion is the other one: it was the
 * minion's own card's, `act:<card>:<id>:rush:<actor>:<target>`, and is now the
 * rulebook's, `redlist:rush:<actor>:<target>` (docs/red-list-design.md §8).
 */
export function loggedOption(engine: VtesEngine, id: string): string {
  const rush = /^act:.+:rush:(.+)$/.exec(id);
  if (rush) {
    const now = `redlist:rush:${rush[1]}`;
    const offered = (engine.decision()?.options ?? []).map((o) => o.id);
    return !offered.includes(id) && offered.includes(now) ? now : id;
  }
  const old = /^vote:(.+):(for|against)$/.exec(id);
  if (!old || old[1]!.startsWith("ballot:")) return id;
  const options = engine.decision()?.options ?? [];
  const ballot = `vote:ballot:${old[1]}:${old[2]}`;
  const offered = (x: string): boolean => options.some((o) => o.id === x);
  return !offered(id) && offered(ballot) ? ballot : id;
}

/**
 * How many commands a rewind can step back over: every one but the "Play
 * cards by hand" switch, which is a setting and not a move
 * (docs/hand-play-built-cards-design.md §7).
 */
export function decisionsIn(commands: readonly CommandLogEntry[]): number {
  return commands.filter((c) => !isHandPlaySwitch(c.option)).length;
}

/**
 * Step back `count` decisions. Returns a fresh engine.
 *
 * The switch keeps its last setting: it isn't counted, and if the commands
 * taken back held it, it is sent again at the end, where the game now is.
 */
export function undo(setup: GameSetup, commands: CommandLogEntry[], count = 1): VtesEngine {
  let keep = commands.length;
  for (let left = count; left > 0 && keep > 0; keep--) {
    if (!isHandPlaySwitch(commands[keep - 1]!.option)) left--;
  }
  const engine = replay(setup, commands.slice(0, keep));
  const on = commands.filter((c) => isHandPlaySwitch(c.option)).at(-1)?.option === HAND_PLAY_ON;
  if (handPlayBuiltOn(engine.state) !== on) engine.choose(on ? HAND_PLAY_ON : HAND_PLAY_OFF);
  return engine;
}

/**
 * How many of the old game's events are still in the log after a rewind
 * from `before`: all of the new log, except the switch's own line when
 * `undo` had to send it again. The command after the ones that are kept is
 * always a decision, so a switch in its place is one sent again.
 */
export function eventsKept(before: readonly CommandLogEntry[], rewound: GameState): number {
  const at = rewound.commandLog.length - 1;
  const last = rewound.commandLog[at];
  const sentAgain = last !== undefined && isHandPlaySwitch(last.option) && before[at]?.option !== last.option;
  return rewound.eventLog.length - (sentAgain ? 1 : 0);
}

/**
 * Step back to just before the current action was announced — usually what
 * you actually want after a card resolves wrongly. Falls back to a single
 * undo when no action boundary is behind us.
 */
export function undoToActionStart(
  setup: GameSetup,
  commands: CommandLogEntry[],
): VtesEngine {
  // Walk back through the log, replaying each prefix is too slow to do
  // naively; instead replay once and look at where actions began.
  const decisions = decisionsIn(commands);
  for (let n = 1; n < decisions; n++) {
    const engine = undo(setup, commands, n);
    const inAction = engine.state.frames.some((f) => f.kind === "action");
    if (!inAction) return engine;
  }
  return undo(setup, commands, decisions);
}

export function toSave(
  setup: GameSetup,
  commands: CommandLogEntry[],
  botSeats?: string[],
  botPlaystyles?: Record<string, string>,
  botDifficulties?: Record<string, string>,
): SavedGame {
  return {
    version: 1,
    setup,
    commands,
    ...(botSeats ? { botSeats } : {}),
    // Omitted entirely when empty, so a table of humans writes the same
    // save it always did.
    ...(botPlaystyles && Object.keys(botPlaystyles).length > 0 ? { botPlaystyles } : {}),
    ...(botDifficulties && Object.keys(botDifficulties).length > 0 ? { botDifficulties } : {}),
  };
}

/**
 * Is this really a save?
 *
 * ONE PREDICATE, because there are two ways in — a file somebody hands
 * over with a bug report, and a slot read back out of localStorage — and
 * "one question asked in two places will drift". Both are data this code
 * did not write: a file may be anything at all, and a slot may have been
 * written by an older version of this app.
 *
 * It checks the SHAPE, not the contents. A structurally valid save whose
 * command log does not replay is a determinism bug, and it should surface
 * loudly from `replay` rather than being quietly rejected here as "not a
 * save".
 */
export function isSavedGame(value: unknown): value is SavedGame {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Partial<SavedGame>;
  if (s.version !== 1) return false;
  if (typeof s.setup !== "object" || s.setup === null) return false;
  if (!Array.isArray(s.setup.decks)) return false;
  if (!Array.isArray(s.commands)) return false;
  if (s.botSeats !== undefined) {
    if (!Array.isArray(s.botSeats)) return false;
    if (!s.botSeats.every((b) => typeof b === "string")) return false;
  }
  if (s.botPlaystyles !== undefined) {
    // A save file is untrusted input — it is the one that arrives
    // attached to a bug report. An unknown style is REJECTED rather than
    // trusted, because these values select a weight table.
    if (typeof s.botPlaystyles !== "object" || s.botPlaystyles === null) return false;
    if (Array.isArray(s.botPlaystyles)) return false;
    if (!Object.values(s.botPlaystyles).every((v) => isPlaystyle(v))) return false;
  }
  if (s.botDifficulties !== undefined) {
    if (typeof s.botDifficulties !== "object" || s.botDifficulties === null) return false;
    if (Array.isArray(s.botDifficulties)) return false;
    if (!Object.values(s.botDifficulties).every((v) => isDifficulty(v))) return false;
  }
  if (s.playedMs !== undefined) {
    if (typeof s.playedMs !== "number" || !Number.isFinite(s.playedMs) || s.playedMs < 0) return false;
  }
  if (s.timeUsedMs !== undefined) {
    if (typeof s.timeUsedMs !== "number" || !Number.isFinite(s.timeUsedMs) || s.timeUsedMs < 0) return false;
  }
  if (s.gameId !== undefined && !isGameId(s.gameId)) return false;
  return true;
}

/** Offer any value as a .json download, named `<prefix>-<time>.json`. */
export function downloadJson(value: unknown, prefix: string): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${prefix}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * The game inside a file: a saved game as it is, or the `save` a host's
 * problem report carries (§8.5, `report.ts`). The report's kind is checked
 * by its string here rather than by importing `report.ts`, which imports
 * this file.
 */
export function savedGameFrom(parsed: unknown): SavedGame {
  if (isSavedGame(parsed)) return parsed;
  if (typeof parsed === "object" && parsed !== null && (parsed as { kind?: unknown }).kind === "vtes-report") {
    const { save, guest } = parsed as { save?: unknown; guest?: unknown };
    if (isSavedGame(save)) return save;
    // A GUEST'S REPORT holds only what that seat could see, and no
    // command log, so there is no game in it to load.
    if (save === undefined && guest !== undefined) {
      throw new Error("that report is from a guest's seat, so it holds no game to load");
    }
  }
  throw new Error("that file is not a saved game");
}

/** Read a save back from a file input: a saved game or a host's report. */
export async function readSaveFile(file: File): Promise<SavedGame> {
  const text = await file.text();
  // A file is whatever somebody chose in a picker, so JSON.parse throwing
  // is an ordinary outcome here, not a bug — say which of the two it was.
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("that file is not a saved game");
  }
  return savedGameFrom(parsed);
}
