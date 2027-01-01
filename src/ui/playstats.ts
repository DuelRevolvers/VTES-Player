/**
 * Play stats: every game you played on this device, and how it went
 * (docs/play-stats-design.md).
 *
 * The functions at the top are pure: they take a store and return a new one,
 * or read one. `TableStats` follows one open table. Only the last section
 * touches browser storage, and every access there is guarded.
 */

import type { GameState } from "../engine/index.ts";
import { loadResults, type GameResult } from "./results.ts";

const KEY = "vtes-playstats";

export type PlayResult = "win" | "loss" | "draw";

/** One game. It holds the deck's label, never its list. */
export interface PlayRecord {
  id: string;
  /** ISO date: when the game finished, or started if it hasn't. */
  date: string;
  deck: string | null;
  /** Null: left unfinished. */
  result: PlayResult | null;
}

export interface PlayStats {
  games: PlayRecord[];
  /** The leaderboard's games were added, or never will be. */
  leaderboardAdded: boolean;
}

// --- recording ----------------------------------------------------------------

export const gameIn = (stats: PlayStats, id: string): PlayRecord | null => stats.games.find((g) => g.id === id) ?? null;

export const resultOf = (winner: string | null, you: string): PlayResult =>
  winner === null ? "draw" : winner === you ? "win" : "loss";

/** A table opened: list its game as unfinished, unless it's known already. */
export function withGame(stats: PlayStats, id: string, deck: string | null, date: string): PlayStats {
  const known = gameIn(stats, id);
  if (!known) return { ...stats, games: [...stats.games, { id, date, deck, result: null }] };
  if (known.deck !== null || deck === null) return stats;
  return { ...stats, games: stats.games.map((g) => (g === known ? { ...g, deck } : g)) };
}

/** A game's result. The first one stands: a later one changes nothing. */
export function withResult(
  stats: PlayStats,
  id: string,
  deck: string | null,
  result: PlayResult,
  date: string,
): PlayStats {
  const listed = withGame(stats, id, deck, date);
  if (gameIn(listed, id)!.result !== null) return listed;
  return { ...listed, games: listed.games.map((g) => (g.id === id ? { ...g, result, date } : g)) };
}

/** Add the leaderboard's games, once. A row counts only if your seat is in it. */
export function withLeaderboard(stats: PlayStats, rows: GameResult[]): PlayStats {
  if (stats.leaderboardAdded) return stats;
  const added = rows.flatMap((r, i): PlayRecord[] => {
    const seat = r.you ? r.seats.find((s) => s?.name === r.you) : undefined;
    if (!seat) return [];
    const deck = typeof seat.deck === "string" && seat.deck ? seat.deck : null;
    return [{ id: `leaderboard-${i}-${r.played}`, date: r.played, deck, result: resultOf(r.winner ?? null, seat.name) }];
  });
  return { games: [...added, ...stats.games], leaderboardAdded: true };
}

// --- reading ------------------------------------------------------------------

export interface Tally {
  games: number;
  wins: number;
  losses: number;
  draws: number;
}

export interface DeckRow extends Tally {
  /** As it's shown. */
  deck: string;
}

const emptyTally = (): Tally => ({ games: 0, wins: 0, losses: 0, draws: 0 });

function count(t: Tally, result: PlayResult): void {
  t.games += 1;
  if (result === "win") t.wins += 1;
  else if (result === "loss") t.losses += 1;
  else t.draws += 1;
}

export function totals(stats: PlayStats): Tally & { unfinished: number } {
  const all = { ...emptyTally(), unfinished: 0 };
  for (const g of stats.games) {
    if (g.result === null) all.unfinished += 1;
    else count(all, g.result);
  }
  return all;
}

/** What `deckLabels` calls a list that was pasted and never named. */
const PASTED = "a pasted deck list";

/** A deck's name in the table. */
export const deckName = (label: string | null): string =>
  label === null ? "Deck not recorded" : label === PASTED ? "Pasted deck list" : label;

/** One row for each deck with a finished game. */
export function deckRows(stats: PlayStats): DeckRow[] {
  const rows = new Map<string | null, DeckRow>();
  for (const g of stats.games) {
    if (g.result === null) continue;
    const row = rows.get(g.deck) ?? { deck: deckName(g.deck), ...emptyTally() };
    count(row, g.result);
    rows.set(g.deck, row);
  }
  return [...rows.values()];
}

export type DeckSortKey = "deck" | "games" | "wins" | "losses" | "draws" | "rate";
export interface DeckSort {
  key: DeckSortKey;
  down: boolean;
}

/** The most played deck first. */
export const DEFAULT_SORT: DeckSort = { key: "games", down: true };

/** A click on a column: sort by it, or reverse it. Names start from A, and
 *  numbers from the highest. */
export const nextSort = (now: DeckSort, key: DeckSortKey): DeckSort => ({
  key,
  down: key === now.key ? !now.down : key !== "deck",
});

const rate = (t: Tally): number => (t.games === 0 ? 0 : t.wins / t.games);
export const rateText = (t: Tally): string => `${Math.round(100 * rate(t))}%`;

export function sortRows(rows: DeckRow[], sort: DeckSort): DeckRow[] {
  const by = (a: DeckRow, b: DeckRow): number => {
    if (sort.key === "deck") return a.deck.localeCompare(b.deck);
    if (sort.key === "rate") return rate(a) - rate(b);
    return a[sort.key] - b[sort.key];
  };
  return [...rows].sort(
    (a, b) => by(a, b) * (sort.down ? -1 : 1) || b.games - a.games || a.deck.localeCompare(b.deck),
  );
}

// --- what the player is told ----------------------------------------------------

/** A line that starts with a few strong words. Plain text, not markup. */
export interface StatsLine {
  lead: string;
  text: string;
}

/** About the games outside the numbers, or null with none. `numbers` is false
 *  before the first finished game, when there are no numbers to be outside. */
export function unfinishedLine(n: number, numbers = true): StatsLine | null {
  if (n === 0) return null;
  const one = n === 1;
  const outside = one ? "It isn't in these numbers. " : "They aren't in these numbers. ";
  return {
    lead: `${n} game${one ? "" : "s"} left unfinished.`,
    text: `${numbers ? outside : ""}If you load ${one ? "it" : "one"} and finish it, it counts.`,
  };
}

const ONCE = "Only a game's first result counts.";

/** What leaving now does to your stats. */
export function leaveLine(at: {
  /** The result the stats already hold. */
  result: PlayResult | null;
  /** You were ousted, or you withdrew. */
  out: boolean;
  /** You're out, and leaving now is a loss (design §2.3). */
  lost: boolean;
  /** The game is kept on this device, so you can finish it later. */
  kept: boolean;
}): string {
  if (at.result !== null) return `Your play stats already count this game as a ${at.result}. ${ONCE}`;
  if (at.lost) {
    return `You're out of the game with no victory points, so leaving counts as a loss in your play stats.${
      at.kept ? " Loading the game later doesn't change that." : ""
    }`;
  }
  const why = at.out ? "You're out of the game, but victory points decide the winner. " : "";
  return at.kept
    ? `${why}Until you finish it, your play stats count it as unfinished, not as a loss.`
    : `${why}Your play stats count it as unfinished, not as a loss.`;
}

/** The end screen's line. `counted` is false when the game had a result
 *  before this ending. */
export function endLine(record: PlayRecord & { result: PlayResult }, counted: boolean): StatsLine {
  const what = `a ${record.result}${record.deck === null ? "" : ` with ${record.deck}`}.`;
  return counted
    ? { lead: "Counted in your play stats:", text: what }
    : { lead: "Already in your play stats:", text: `${what} ${ONCE}` };
}

/** Every tutorial game's id. It's in a tutorial's saves too, so loading one
 *  doesn't count either (docs/play-stats-design.md §2). */
export const TUTORIAL_GAME = "tutorial";

// --- one open table ---------------------------------------------------------------

/** What `TableStats` asks of the table it follows. */
export interface StatsTable {
  /** This game's id. It changes when another game is loaded at the table. */
  id(): string;
  state(): GameState;
  /** Nobody is being asked anything, so the game may be over. */
  idle(): boolean;
  /** Your seat in this state, or null if you have none. */
  seat(state: GameState): string | null;
  /** The label of your deck in this game, or null if it isn't known. */
  deck(seat: string, id: string): string | null;
  kept: boolean;
}

/**
 * The play stats of the game on the table. `look` runs when the table opens
 * and on every change, before the table is drawn, so a result is stored as
 * soon as the game ends and not when the end screen is answered.
 */
export class TableStats {
  private id: string | null = null;
  /** Set once this ending is stored, with the end screen's line. */
  private ending: { line: StatsLine | null } | null = null;

  constructor(private readonly table: StatsTable) {}

  look(): void {
    const id = this.table.id();
    if (id === this.id && !this.table.idle()) {
      this.ending = null; // the end was taken back, or never came
      return;
    }
    if (id !== this.id) {
      this.id = id;
      this.ending = null;
      const seat = this.table.seat(this.table.state());
      if (seat !== null) update((s) => withGame(s, id, this.table.deck(seat, id), now()));
    }
    const state = this.table.state();
    const ended = [...state.eventLog].reverse().find((e) => e.type === "GameEnded");
    const seat = this.table.seat(state);
    if (!ended || ended.type !== "GameEnded" || seat === null) this.ending = null;
    else this.ending ??= { line: this.store(id, seat, resultOf(ended.winner, seat)) };
  }

  /** Store a result, and say what the stats now hold. Null if this browser
   *  didn't keep it: then nothing was counted. */
  private store(id: string, seat: string, result: PlayResult): StatsLine | null {
    const counted = (gameIn(loadPlayStats(), id)?.result ?? null) === null;
    update((s) => withResult(s, id, this.table.deck(seat, id), result, now()));
    const held = gameIn(loadPlayStats(), id);
    return held && held.result !== null ? endLine({ ...held, result: held.result }, counted) : null;
  }

  endLine(): StatsLine | null {
    return this.ending?.line ?? null;
  }

  /** For "Leave this game?", or null when this game isn't counted. */
  leaveLine(): string | null {
    const me = this.me();
    const held = gameIn(loadPlayStats(), this.table.id());
    if (!me || !held) return null;
    return leaveLine({ result: held.result, out: me.out, lost: me.lost, kept: this.table.kept });
  }

  /** The player is going: a loss if they're out with no victory points
   *  (design §2.3). */
  leave(): void {
    const me = this.me();
    if (!me?.lost) return;
    const id = this.table.id();
    update((s) => withResult(s, id, this.table.deck(me.seat, id), "loss", now()));
  }

  private me(): { seat: string; out: boolean; lost: boolean } | null {
    const state = this.table.state();
    const seat = this.table.seat(state);
    if (seat === null) return null;
    const mine = state.seats.find((s) => s.id === seat);
    const out = mine?.ousted === true;
    // The most victory points wins, even for a player who is out (p. 37).
    return { seat, out, lost: out && mine?.victoryPoints === 0 && state.tournament === undefined };
  }
}

// --- storage ------------------------------------------------------------------------

const now = (): string => new Date().toISOString();

function isRecord(v: unknown): v is PlayRecord {
  if (typeof v !== "object" || v === null) return false;
  const g = v as Partial<PlayRecord>;
  return (
    typeof g.id === "string" &&
    typeof g.date === "string" &&
    (g.deck === null || typeof g.deck === "string") &&
    (g.result === null || g.result === "win" || g.result === "loss" || g.result === "draw")
  );
}

function read(): PlayStats {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<PlayStats> | null;
    return {
      games: Array.isArray(parsed?.games) ? parsed.games.filter(isRecord) : [],
      leaderboardAdded: parsed?.leaderboardAdded === true,
    };
  } catch {
    return { games: [], leaderboardAdded: false };
  }
}

function write(stats: PlayStats): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
    return true;
  } catch {
    return false; // Quota, or site data blocked.
  }
}

/** The stored stats. The first read adds the leaderboard's games. Never throws. */
export function loadPlayStats(): PlayStats {
  const stored = read();
  if (stored.leaderboardAdded) return stored;
  const stats = withLeaderboard(stored, loadResults());
  write(stats);
  return stats;
}

function update(change: (stats: PlayStats) => PlayStats): void {
  const before = loadPlayStats();
  const after = change(before);
  if (after !== before) write(after);
}

/** Delete every game, and leave the mark that keeps the leaderboard's games
 *  from being added again. */
export function clearPlayStats(): void {
  if (write({ games: [], leaderboardAdded: true })) return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to do.
  }
}
