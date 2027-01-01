/**
 * Play stats in the profile (docs/play-stats-design.md).
 *
 * `TableStats` is driven with a made-up table for the cases that take a whole
 * game to reach, and with a real transport for the end of a game and undo.
 * The shell needs a browser, so its wiring is checked in its source.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { GameState } from "../../src/engine/index.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { gameIdOf, isSavedGame, newGameId, readSaveFile, toSave } from "../../src/ui/history.ts";
import { playStatsPanel } from "../../src/ui/menuview.ts";
import {
  DEFAULT_SORT,
  TableStats,
  clearPlayStats,
  deckName,
  deckRows,
  endLine,
  leaveLine,
  loadPlayStats,
  nextSort,
  rateText,
  sortRows,
  totals,
  unfinishedLine,
  withGame,
  withLeaderboard,
  withResult,
  type PlayRecord,
  type PlayResult,
  type PlayStats,
} from "../../src/ui/playstats.ts";
import type { GameResult } from "../../src/ui/results.ts";
import { autoSave, loadSaves, saveAs } from "../../src/ui/savedgames.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const KEY = "vtes-playstats";
const DAY = "2026-12-31T12:00:00.000Z";

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const none: PlayStats = { games: [], leaderboardAdded: true };
const rec = (id: string, deck: string | null, result: PlayResult | null): PlayRecord => ({ id, date: DAY, deck, result });
const held = (id: string): PlayRecord | undefined => loadPlayStats().games.find((g) => g.id === id);

const row = (over: Partial<GameResult>): GameResult => ({
  played: DAY,
  seats: [
    { name: "Aaron", victoryPoints: 2, ousted: false, bot: false, deck: "Malkavian" },
    { name: "Bot 1", victoryPoints: 0, ousted: true, bot: true, deck: "Ventrue" },
  ],
  winner: "Aaron",
  you: "Aaron",
  ...over,
});

/** A table whose state the test sets. Aaron sits at it. */
function madeUp(opts: { seat?: string | null; kept?: boolean; deck?: string | null } = {}) {
  const at = {
    id: "g1",
    seat: opts.seat === undefined ? "Aaron" : opts.seat,
    out: false,
    points: 0,
    tournament: false,
    over: false,
    winner: null as string | null,
  };
  const state = (): GameState =>
    ({
      seats: [
        { id: "Aaron", ousted: at.out, victoryPoints: at.points },
        { id: "Bot 1", ousted: false, victoryPoints: 0 },
      ],
      eventLog: [{ type: "TurnBegan" }, ...(at.over ? [{ type: "GameEnded", winner: at.winner }] : [])],
      ...(at.tournament ? { tournament: { timeLimitMs: null } } : {}),
    }) as unknown as GameState;
  const stats = new TableStats({
    id: () => at.id,
    state,
    idle: () => at.over,
    seat: () => at.seat,
    deck: () => (opts.deck === undefined ? "Malkavian" : opts.deck),
    kept: opts.kept ?? true,
  });
  stats.look();
  return { at, stats };
}

describe("rule 1: a finished game counts when it ends", () => {
  it("stores the result before the end screen is answered", () => {
    const { at, stats } = madeUp();
    at.over = true;
    at.winner = "Aaron";
    stats.look();
    expect(held("g1")).toMatchObject({ deck: "Malkavian", result: "win" });
    expect(stats.endLine()).toEqual({ lead: "Counted in your play stats:", text: "a win with Malkavian." });
  });

  it.each([
    ["Aaron", "win"],
    [null, "draw"],
    ["Bot 1", "loss"],
  ] as const)("a game won by %s is a %s", (winner, result) => {
    const { at, stats } = madeUp();
    at.over = true;
    at.winner = winner;
    stats.look();
    expect(held("g1")?.result).toBe(result);
  });

  it("is stored once, however often the table repaints", () => {
    const { at, stats } = madeUp();
    at.over = true;
    at.winner = "Aaron";
    stats.look();
    const write = vi.spyOn(localStorage, "setItem");
    for (let i = 0; i < 5; i++) stats.look();
    expect(write).not.toHaveBeenCalled();
    expect(stats.endLine()?.lead).toBe("Counted in your play stats:");
    expect(loadPlayStats().games).toHaveLength(1);
  });

  it("counts a loss when the bots finish the game after you're ousted", () => {
    const { at, stats } = madeUp();
    at.out = true;
    stats.look();
    expect(held("g1")?.result).toBeNull();
    at.over = true;
    at.winner = "Bot 1";
    stats.look();
    expect(held("g1")?.result).toBe("loss");
  });

  it("doesn't count a table where you have no seat", () => {
    const { at, stats } = madeUp({ seat: null });
    at.over = true;
    at.winner = "Bot 1";
    stats.look();
    stats.leave();
    expect(loadPlayStats().games).toEqual([]);
    expect(stats.endLine()).toBeNull();
    expect(stats.leaveLine()).toBeNull();
  });
});

describe("rule 2: a game left early is unfinished", () => {
  it("is listed when the table opens, so closing the tab counts the same", () => {
    madeUp();
    expect(held("g1")).toMatchObject({ deck: "Malkavian", result: null });
    expect(totals(loadPlayStats())).toEqual({ games: 0, wins: 0, losses: 0, draws: 0, unfinished: 1 });
  });

  it("stays unfinished when you leave while still in the game", () => {
    const { stats } = madeUp();
    expect(stats.leaveLine()).toBe(
      "Until you finish it, your play stats count it as unfinished, not as a loss.",
    );
    stats.leave();
    expect(held("g1")?.result).toBeNull();
  });

  it("moves to its result when it's loaded and finished, and keeps its deck", () => {
    madeUp().stats.leave();
    // A save doesn't hold the deck's label.
    const { at, stats } = madeUp({ deck: null });
    at.over = true;
    at.winner = "Aaron";
    stats.look();
    expect(loadPlayStats().games).toHaveLength(1);
    expect(held("g1")).toMatchObject({ deck: "Malkavian", result: "win" });
  });

  it("lists another game that is loaded at the same table", () => {
    const { at, stats } = madeUp();
    at.id = "g2";
    stats.look();
    expect(loadPlayStats().games.map((g) => g.id)).toEqual(["g1", "g2"]);
  });
});

describe("rule 3: leaving once you're out", () => {
  it("is a loss with no victory points", () => {
    const { at, stats } = madeUp();
    at.out = true;
    expect(stats.leaveLine()).toContain("leaving counts as a loss");
    stats.leave();
    expect(held("g1")?.result).toBe("loss");
  });

  it("stays unfinished with a victory point, because you can still win (p. 37)", () => {
    const { at, stats } = madeUp();
    at.out = true;
    at.points = 1;
    expect(stats.leaveLine()).toContain("You're out of the game, but victory points decide the winner. Until you finish it");
    stats.leave();
    expect(held("g1")?.result).toBeNull();
    at.over = true;
    at.winner = "Aaron";
    stats.look();
    expect(held("g1")?.result).toBe("win");
  });

  it("stays unfinished in a tournament game", () => {
    const { at, stats } = madeUp();
    at.out = true;
    at.tournament = true;
    expect(stats.leaveLine()).toContain("victory points decide the winner");
    stats.leave();
    expect(held("g1")?.result).toBeNull();
  });
});

describe("rule 4: the first result stands", () => {
  it("through undo past the end and a different ending", () => {
    const { at, stats } = madeUp();
    at.over = true;
    at.winner = "Bot 1";
    stats.look();
    at.over = false;
    stats.look();
    expect(stats.endLine()).toBeNull();
    expect(stats.leaveLine()).toBe(
      "Your play stats already count this game as a loss. Only a game's first result counts.",
    );
    at.over = true;
    at.winner = "Aaron";
    stats.look();
    expect(held("g1")?.result).toBe("loss");
    expect(stats.endLine()).toEqual({
      lead: "Already in your play stats:",
      text: "a loss with Malkavian. Only a game's first result counts.",
    });
  });

  it("through leaving once out, then loading the game and winning it", () => {
    const first = madeUp();
    first.at.out = true;
    first.stats.leave();
    const again = madeUp();
    again.at.over = true;
    again.at.winner = "Aaron";
    again.stats.look();
    expect(loadPlayStats().games).toHaveLength(1);
    expect(held("g1")?.result).toBe("loss");
  });

  it("in the pure function too, which leaves the store as it was", () => {
    const won = withResult(none, "a", "X", "win", DAY);
    expect(withResult(won, "a", "X", "loss", DAY)).toBe(won);
    expect(withGame(won, "a", "X", DAY)).toBe(won);
    expect(none.games).toEqual([]);
  });
});

describe("rule 5: the leaderboard's games", () => {
  it("are added once, by your seat, and only when it's in the row", () => {
    const rows = [
      row({}),
      row({ winner: "Bot 1" }),
      row({ winner: null }),
      row({ you: null }),
      row({ you: "Somebody else" }),
      // The name matches the winner, but not a seat.
      row({ you: "Carol", winner: "Carol" }),
    ];
    store.set("vtes-results", JSON.stringify(rows));
    const first = loadPlayStats();
    expect(first.games.map((g) => g.result)).toEqual(["win", "loss", "draw"]);
    expect(first.games.every((g) => g.deck === "Malkavian")).toBe(true);
    expect(loadPlayStats()).toEqual(first);
    // The leaderboard itself isn't touched.
    expect(JSON.parse(store.get("vtes-results")!)).toEqual(rows);
  });

  it("come before anything else is stored, and a later row isn't added", () => {
    store.set("vtes-results", JSON.stringify([row({})]));
    const { at, stats } = madeUp();
    at.over = true;
    at.winner = "Aaron";
    stats.look();
    // The player says yes to the leaderboard: the same game, once more.
    store.set("vtes-results", JSON.stringify([row({}), row({})]));
    expect(totals(loadPlayStats()).games).toBe(2);
  });

  it("have no deck when the row has none", () => {
    const old = row({ seats: [{ name: "Aaron", victoryPoints: 1, ousted: false, bot: false }] });
    expect(withLeaderboard({ games: [], leaderboardAdded: false }, [old]).games[0]!.deck).toBeNull();
  });
});

describe("rule 6: deleting the profile", () => {
  it("deletes the stats, and the leaderboard's games stay out", () => {
    store.set("vtes-results", JSON.stringify([row({})]));
    madeUp();
    expect(loadPlayStats().games).toHaveLength(2);
    clearPlayStats();
    expect(loadPlayStats()).toEqual(none);
    expect(store.has("vtes-results")).toBe(true);
  });
});

describe("storage that refuses or holds garbage", () => {
  it("never throws, and claims nothing it didn't store", () => {
    const refuse = (): never => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    const { at, stats } = madeUp();
    expect(stats.leaveLine()).toBeNull();
    at.over = true;
    stats.look();
    expect(stats.endLine()).toBeNull();
    stats.leave();
    clearPlayStats();
    expect(loadPlayStats().games).toEqual([]);
  });

  it.each(["not json", "null", "3", "[]", `{"games":7,"leaderboardAdded":true}`])("reads %s as no games", (raw) => {
    store.set(KEY, raw);
    expect(loadPlayStats()).toEqual(none);
  });

  it("drops a broken record and keeps the rest", () => {
    const good = rec("a", null, "win");
    const bad = [null, 4, { id: 1 }, { ...good, result: "maybe" }, { ...good, deck: 5 }];
    store.set(KEY, JSON.stringify({ games: [...bad, good], leaderboardAdded: true }));
    expect(loadPlayStats().games).toEqual([good]);
  });
});

describe("how a game is recognized", () => {
  const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
  const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 1 };
  const seats = config.decks.map((d) => d.seat);

  it("gives every new game its own id", () => {
    expect(newGameId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newGameId()).not.toBe(newGameId());
  });

  it("carries the id through a save, the automatic slot, a named slot, a file, and a load", async () => {
    const t = new LocalTransport({ setup, gameId: "g1" });
    const save = t.history.snapshot();
    expect(save).toMatchObject({ version: 1, gameId: "g1" });
    autoSave(save, { turn: 1, seats });
    saveAs("Mine", save, { turn: 1, seats });
    expect(loadSaves().map((s) => gameIdOf(s.game))).toEqual(["g1", "g1"]);
    expect(gameIdOf(await readSaveFile({ text: async () => JSON.stringify(save) } as File))).toBe("g1");
    const other = new LocalTransport({ setup, gameId: "g2" });
    await other.history.load(save);
    expect(other.gameId()).toBe("g1");
    await other.history.restart();
    expect(other.gameId()).toBe("g1");
  });

  it("gives an older save the same id each time, and another game another", async () => {
    const old = toSave(setup, []);
    expect(old.gameId).toBeUndefined();
    expect(isSavedGame(old)).toBe(true);
    const reread = JSON.parse(JSON.stringify({ ...old, playedMs: 5 }));
    expect(gameIdOf(reread)).toBe(gameIdOf(old));
    expect(gameIdOf(toSave({ ...setup, seed: setup.seed + 1 }, []))).not.toBe(gameIdOf(old));
    // Saved again, it holds the id, so it stays this game.
    const t = new LocalTransport({ setup, gameId: gameIdOf(old) });
    expect(gameIdOf(t.history.snapshot())).toBe(gameIdOf(old));
  });

  it("refuses a file whose id isn't one", () => {
    for (const gameId of ["", 7, null, "x".repeat(65)]) {
      expect(isSavedGame({ ...toSave(setup, []), gameId }), JSON.stringify(gameId)).toBe(false);
    }
  });

  /** Follow a real game, as the shell does. */
  const follow = (t: LocalTransport): TableStats => {
    const stats = new TableStats({
      id: () => t.gameId()!,
      state: () => t.view(),
      idle: () => t.decision() === null,
      seat: () => seats[0]!,
      deck: () => null,
      kept: true,
    });
    stats.look();
    t.onChanged(() => stats.look());
    return stats;
  };

  it("counts a real game at its end, and not again after undo", async () => {
    const t = new LocalTransport({ setup, gameId: "real" });
    for (const s of seats.slice(1)) t.setAgent(s, new HeuristicAgent({ seed: 3 }));
    const stats = follow(t);
    const playOn = async (): Promise<void> => {
      for (let i = 0; i < 500 && t.decision(); i++) {
        const ids = t.decision()!.options.map((o) => o.id);
        await t.choose(ids.find((o) => o === "pass") ?? ids.find((o) => o === "end") ?? ids[0]!);
      }
    };
    expect(t.decision()).not.toBeNull();
    expect(held("real")?.result).toBeNull();
    await playOn();
    expect(t.decision()).toBeNull();
    const first = held("real");
    expect(first?.result).not.toBeNull();
    expect(stats.endLine()?.lead).toBe("Counted in your play stats:");
    await t.history.undo();
    expect(t.decision()).not.toBeNull();
    expect(stats.endLine()).toBeNull();
    await playOn();
    expect(held("real")).toEqual(first);
    expect(stats.endLine()?.lead).toBe("Already in your play stats:");
  });
});

describe("the numbers", () => {
  const games = (deck: string | null, w: number, l: number, d: number): PlayRecord[] =>
    [...Array(w).fill("win"), ...Array(l).fill("loss"), ...Array(d).fill("draw")].map((r, i) =>
      rec(`${deck}-${i}`, deck, r as PlayResult),
    );
  const stats: PlayStats = {
    leaderboardAdded: true,
    games: [
      ...games("B", 1, 0, 0),
      ...games("A", 1, 2, 1),
      ...games("C", 0, 1, 0),
      ...games(null, 0, 1, 1),
      rec("u1", "A", null),
      rec("u2", "Never finished", null),
    ],
  };

  it("adds up only finished games", () => {
    expect(totals(stats)).toEqual({ games: 8, wins: 2, losses: 4, draws: 2, unfinished: 2 });
    expect(rateText(totals(stats))).toBe("25%");
    expect(deckRows(stats).map((r) => r.deck)).not.toContain("Never finished");
    expect(deckRows(stats).find((r) => r.deck === "A")).toEqual({ deck: "A", games: 4, wins: 1, losses: 2, draws: 1 });
  });

  it("names a pasted deck and a missing one", () => {
    expect(deckName("a pasted deck list")).toBe("Pasted deck list");
    expect(deckName(null)).toBe("Deck not recorded");
    expect(deckName("My deck")).toBe("My deck");
  });

  it("starts with the most played deck, and sorts by any column both ways", () => {
    const names = (sort: typeof DEFAULT_SORT): string[] => sortRows(deckRows(stats), sort).map((r) => r.deck);
    expect(names(DEFAULT_SORT)).toEqual(["A", "Deck not recorded", "B", "C"]);
    expect(names({ key: "games", down: false })).toEqual(["B", "C", "Deck not recorded", "A"]);
    expect(names({ key: "deck", down: false })).toEqual(["A", "B", "C", "Deck not recorded"]);
    expect(names({ key: "rate", down: true })).toEqual(["B", "A", "Deck not recorded", "C"]);
    expect(names({ key: "losses", down: true })[0]).toBe("A");
    expect(names({ key: "draws", down: true })[0]).toBe("A");
    expect(names({ key: "wins", down: true }).slice(0, 2)).toEqual(["A", "B"]);
  });

  it("reverses on a second click, and starts names from A", () => {
    expect(nextSort(DEFAULT_SORT, "games")).toEqual({ key: "games", down: false });
    expect(nextSort(DEFAULT_SORT, "wins")).toEqual({ key: "wins", down: true });
    expect(nextSort(DEFAULT_SORT, "deck")).toEqual({ key: "deck", down: false });
  });
});

describe("the words", () => {
  it("has one and many unfinished games right, and nothing at 0", () => {
    const text = (n: number): string => {
      const l = unfinishedLine(n)!;
      return `${l.lead} ${l.text}`;
    };
    expect(unfinishedLine(0)).toBeNull();
    expect(text(1)).toBe("1 game left unfinished. It isn't in these numbers. If you load it and finish it, it counts.");
    expect(text(3)).toBe(
      "3 games left unfinished. They aren't in these numbers. If you load one and finish it, it counts.",
    );
  });

  it("doesn't promise a guest a game they can pick up later", () => {
    const guest = { result: null, lost: false, kept: false };
    expect(leaveLine({ ...guest, out: false })).toBe("Your play stats count it as unfinished, not as a loss.");
    expect(leaveLine({ ...guest, out: true, lost: true })).toBe(
      "You're out of the game with no victory points, so leaving counts as a loss in your play stats.",
    );
    expect(leaveLine({ ...guest, out: true })).not.toMatch(/until|load/i);
  });

  it("says a loss can't be taken back where the game could be loaded", () => {
    expect(leaveLine({ result: null, out: true, lost: true, kept: true })).toContain(
      "Loading the game later doesn't change that.",
    );
  });

  it("names no deck on the end screen when none is known", () => {
    expect(endLine({ ...rec("a", null, "draw"), result: "draw" }, true).text).toBe("a draw.");
    expect(endLine({ ...rec("a", "a pasted deck list", "win"), result: "win" }, true).text).toBe(
      "a win with a pasted deck list.",
    );
  });
});

describe("the panel", () => {
  const many = (n: number): PlayStats => ({
    leaderboardAdded: true,
    games: Array.from({ length: n }, (_, i) => rec(`g${i}`, `Deck ${i}`, "win")),
  });
  const draw = (stats: PlayStats, all = false, sort = DEFAULT_SORT): string => playStatsPanel({ stats, sort, all });
  const rows = (html: string): number => html.match(/<th scope="row">/g)?.length ?? 0;

  it("says there are no finished games yet, and still names one left unfinished", () => {
    expect(draw(none)).toContain("No finished games yet");
    expect(draw(none)).not.toContain("unfinished");
    const left = draw({ ...none, games: [rec("a", "X", null)] });
    expect(left).toContain("No finished games yet");
    expect(left).toContain("1 game left unfinished.</b> If you load it and finish it, it counts.");
  });

  it("shows six decks until you ask for all of them", () => {
    expect(rows(draw(many(6)))).toBe(6);
    expect(draw(many(6))).not.toContain("ps-all");
    expect(rows(draw(many(9)))).toBe(6);
    expect(draw(many(9))).toContain("Show all 9 decks");
    expect(draw(many(9))).toContain(`aria-expanded="false"`);
    expect(rows(draw(many(9), true))).toBe(9);
    expect(draw(many(9), true)).toContain("Show 6 decks");
  });

  it("says which column sorts, on that column only", () => {
    const html = draw(many(2), false, { key: "wins", down: false });
    expect(html.match(/aria-sort="ascending"/g)).toHaveLength(1);
    expect(html.match(/aria-sort="none"/g)).toHaveLength(5);
    expect(html).toMatch(/aria-sort="ascending"><button type="button" id="ps-by-wins"/);
  });

  it("escapes a deck's name", () => {
    const html = draw({ ...none, games: [rec("a", "<img src=x>", "win")] });
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toContain("<img");
  });
});

describe("the wiring in the shell and the table", () => {
  const read = (name: string): string =>
    readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", name), "utf8");
  const shell = read("shell.ts");
  const between = (text: string, from: string, to: string): string => {
    const start = text.indexOf(from);
    const end = text.indexOf(to, start + from.length);
    expect(start, from).toBeGreaterThan(-1);
    expect(end, to).toBeGreaterThan(start);
    return text.slice(start, end);
  };

  it("looks before the table draws, and never counts the tutorial, loaded or not", () => {
    const open = between(shell, "  private toTable(", "new DebugApp(");
    expect(open).toContain("const stats = this.statsFor(transport);");
    expect(between(shell, "private startTutorial(", "private async openRoom(")).toContain("gameId: TUTORIAL_GAME");
    expect(between(shell, "private statsFor(", "const me = this.mySeat();")).toContain(
      "if (id() === TUTORIAL_GAME) return null;",
    );
    expect(open).toContain("stats.look();");
  });

  it("doesn't follow a replay", () => {
    expect(between(shell, "private openReport(", "private async loadSavedGame(")).not.toContain("playStats");
  });

  it("settles the game before the table is closed, and when the tab is", () => {
    const leave = between(shell, "private leaveTable(): void {", "this.lobbyHost?.close();");
    expect(leave).toContain("this.playStats?.leave();");
    expect(shell).toContain(`window.addEventListener("pagehide", () => this.playStats?.leave());`);
  });

  it("deletes the stats with the profile, after asking", () => {
    const del = between(shell, `this.on("#pclear"`, "this.wireSavedGames();");
    expect(del.indexOf("askConfirm")).toBeLessThan(del.indexOf("clearPlayStats()"));
  });

  it("gives both kinds of new game an id, and a loaded one its own", () => {
    expect(between(shell, "  private start(): void {", "private startTutorial(")).toContain("gameId: newGameId()");
    expect(between(shell, "private async loadSavedGame(", "private wireNewGame(")).toContain("gameId: gameIdOf(game)");
  });

  it("sorts through paint, which keeps the unsaved form and puts the keyboard back by id", () => {
    expect(between(shell, `this.on("[data-decksort]"`, "this.wireSavedGames();")).toContain("this.paint();");
    const paint = between(shell, "  private paint(): void {", "  private shownIn(");
    expect(paint.indexOf("this.keepProfileDraft();")).toBeGreaterThan(-1);
    expect(paint.indexOf("this.keepProfileDraft();")).toBeLessThan(paint.indexOf("this.root.innerHTML ="));
    expect(paint).toContain("focus?.();");
    expect(between(shell, "private savedFocus(", "private restoreScroll(")).toContain("`#${el.id}`");
  });

  it("asks the stats in Leave, and before another game is loaded", () => {
    const loop = read("loop.ts");
    expect(between(loop, `on("#leave-btn"`, "leave();")).toContain("this.table.playStats?.leaving()");
    const load = between(loop, "const choice = await this.overMenu", "attachSavedBots(");
    expect(load.indexOf("playStats?.loading(save)")).toBeGreaterThan(-1);
    expect(load.indexOf("playStats?.loading(save)")).toBeLessThan(load.indexOf("history.load(save)"));
  });
});
