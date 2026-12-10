/**
 * The end screen's length line and the share image's data and layout
 * (docs/meialua-ideas-design.md §9.2). The drawing itself needs a browser
 * canvas and is checked there; everything it is given is checked here.
 */
import { describe, expect, it } from "vitest";
import { PlayClock } from "../../src/ui/playclock.ts";
import { lengthText, turnsPlayed, type SeatStats } from "../../src/ui/stats.ts";
import {
  bestVampires,
  FOOTER_Y,
  SHARE_H,
  SHARE_W,
  shareInputFrom,
  shareLayout,
} from "../../src/ui/shareimage.ts";
import { isSavedGame } from "../../src/ui/history.ts";
import { CREDITS, DARK_PACK_NOTICE } from "../../src/ui/rules.ts";
import type { FinishedView } from "../../src/ui/render.ts";
import type { GameEvent, GameState } from "../../src/engine/index.ts";

describe("the play clock", () => {
  it("counts from the time already played", () => {
    const c = new PlayClock(60_000, 1_000);
    expect(c.ms(31_000)).toBe(90_000);
  });

  it("stops at the end of the game and stays stopped", () => {
    const c = new PlayClock(0, 0);
    c.stop(10_000);
    c.stop(50_000);
    expect(c.ms(99_000)).toBe(10_000);
  });

  it("never counts backwards", () => {
    expect(new PlayClock(-5, 100).ms(50)).toBe(0);
  });
});

describe("the game's length", () => {
  it("reads the last turn begun", () => {
    const events = [
      { type: "TurnBegan", seat: "A", turnNumber: 1 },
      { type: "TurnBegan", seat: "B", turnNumber: 2 },
      { type: "PoolBurned", seat: "A", amount: 1 },
    ] as GameEvent[];
    expect(turnsPlayed(events)).toBe(2);
    expect(turnsPlayed([])).toBe(0);
  });

  it.each([
    [12, 48 * 60_000, "12 turns · 48 minutes"],
    [1, 20_000, "1 turn · under a minute"],
    [3, 60_000, "3 turns · 1 minute"],
    [20, 60 * 60_000, "20 turns · 1 hour"],
    [20, 65 * 60_000, "20 turns · 1 hour 5 minutes"],
    [30, 121 * 60_000, "30 turns · 2 hours 1 minute"],
  ])("%i turns, %i ms → %s", (turns, ms, text) => {
    expect(lengthText(turns, ms)).toBe(text);
  });
});

describe("a save's play time", () => {
  const base = { version: 1, setup: { decks: [] }, commands: [] };
  it("is optional, and a real duration when present", () => {
    expect(isSavedGame(base)).toBe(true);
    expect(isSavedGame({ ...base, playedMs: 125_000 })).toBe(true);
  });
  it("rejects anything that is not a duration", () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, "5", null]) {
      expect(isSavedGame({ ...base, playedMs: bad })).toBe(false);
    }
  });
});

// A finished game, built by hand: only the fields `bestVampires` reads.
const vamp = (id: string, name: string, capacity: number) => ({ id, name, capacity, kind: "vampire" });
const entered = (seat: string, minion: string) => ({ type: "VampireEnteredPlay", seat, minion, blood: 0 });
function game(seats: Array<{ id: string; minions?: object[]; ashHeap?: object[] }>, events: object[]): GameState {
  return {
    seats: seats.map((s) => ({ minions: [], ashHeap: [], ...s })),
    eventLog: events,
  } as unknown as GameState;
}

describe("each seat's vampire for the image", () => {
  it("is the highest-capacity one that came into play", () => {
    const state = game(
      [{ id: "A", minions: [vamp("a1", "Small", 3), vamp("a2", "Big", 9)] }, { id: "B" }],
      [entered("A", "a1"), entered("A", "a2")],
    );
    expect(bestVampires(state).get("A")).toEqual({ name: "Big", capacity: 9 });
  });

  it("finds a burned one in its owner's ash heap, at the capacity it burned at", () => {
    const state = game(
      [
        { id: "A", minions: [vamp("a1", "Small", 3)], ashHeap: [{ id: "a2", name: "Gone", crypt: true, capacity: 11 }] },
        { id: "B" },
      ],
      [entered("A", "a1"), entered("A", "a2")],
    );
    expect(bestVampires(state).get("A")).toEqual({ name: "Gone", capacity: 11 });
  });

  it("is null for a seat that never brought one out", () => {
    const state = game([{ id: "A" }, { id: "B", minions: [vamp("b1", "Hers", 5)] }], [entered("B", "b1")]);
    expect(bestVampires(state).get("A")).toBeNull();
    expect(bestVampires(state).get("B")?.name).toBe("Hers");
  });

  it("goes to the seat that brought it out, not whoever holds it now", () => {
    // A vampire that changed hands is still the one A played.
    const state = game([{ id: "A" }, { id: "B", minions: [vamp("a1", "Taken", 7)] }], [entered("A", "a1")]);
    expect(bestVampires(state).get("A")?.name).toBe("Taken");
    expect(bestVampires(state).get("B")).toBeNull();
  });

  it("keeps the first of two the same size", () => {
    const state = game(
      [{ id: "A", minions: [vamp("a1", "First", 6), vamp("a2", "Second", 6)] }],
      [entered("A", "a1"), entered("A", "a2")],
    );
    expect(bestVampires(state).get("A")?.name).toBe("First");
  });

  it("skips a face-down vampire, an ash-heap LIBRARY card and one it cannot find", () => {
    const state = game(
      [
        {
          id: "A",
          minions: [vamp("a1", "", 10)],
          // Same id, but not a crypt card: a library card is never a vampire.
          ashHeap: [{ id: "a2", name: "Not a vampire", capacity: 12 }],
        },
      ],
      [entered("A", "a1"), entered("A", "a2"), entered("A", "gone")],
    );
    expect(bestVampires(state).get("A")).toBeNull();
  });
});

describe("what the image says", () => {
  const stat = (seat: string, over: Partial<SeatStats> = {}): SeatStats => ({
    seat, biggestBleed: 0, poolBled: 0, preyOusted: 0, blocks: 0, votesCast: 0,
    referendumsCalled: 0, referendumsPassed: 0, diableries: 0, left: null, leftOnTurn: null, ...over,
  });
  const finished: FinishedView = {
    winner: "A",
    standings: [
      { seat: "A", victoryPoints: 3, ousted: false },
      { seat: "B", victoryPoints: 1, ousted: true },
      { seat: "C", victoryPoints: 0, ousted: false },
    ],
    stats: [
      stat("A", { poolBled: 9, preyOusted: 1 }),
      stat("B", { left: "ousted", leftOnTurn: 7 }),
      stat("C", { left: "withdrew", leftOnTurn: 9 }),
    ],
    turns: 12,
    playedMs: 48 * 60_000,
    copyable: [],
  };
  const state = game(
    [{ id: "A", minions: [vamp("a1", "Scanned", 8)] }, { id: "B", minions: [vamp("b1", "Unscanned", 4)] }, { id: "C" }],
    [entered("A", "a1"), entered("B", "b1")],
  );
  const input = shareInputFrom(state, finished, new Date("2026-12-10T15:00:00Z"), (n) =>
    n === "Scanned" ? "https://static.krcg.org/card/scanned.jpg" : null,
  );

  it("names the winner, the length and the day", () => {
    expect(input.title).toBe("A wins");
    expect(input.subtitle).toBe("12 turns · 48 minutes · 2026-12-10");
    expect(input.day).toBe("2026-12-10");
    expect(shareInputFrom(state, { ...finished, winner: null }, new Date(0)).title).toBe("A draw");
  });

  it("keeps standings order, marks only the winner, and says how each seat left", () => {
    expect(input.seats.map((s) => s.seat)).toEqual(["A", "B", "C"]);
    expect(input.seats.map((s) => s.won)).toEqual([true, false, false]);
    expect(input.seats.map((s) => s.left)).toEqual(["", "Ousted, turn 7", "Withdrew, turn 9"]);
    expect(input.seats[0]).toMatchObject({ poolBled: 9, preyOusted: 1, victoryPoints: 3 });
  });

  it("carries the scan when there is one, the name when there is not, and nothing for no vampire", () => {
    expect(input.seats[0]!.vampire).toEqual({ name: "Scanned", capacity: 8, image: "https://static.krcg.org/card/scanned.jpg" });
    expect(input.seats[1]!.vampire).toEqual({ name: "Unscanned", capacity: 4, image: null });
    expect(input.seats[2]!.vampire).toBeNull();
  });
});

describe("the image's layout", () => {
  it.each([1, 2, 3, 4, 5, 6])("fits %i seats inside the margins without overlap", (n) => {
    const cols = shareLayout(n);
    expect(cols).toHaveLength(n);
    cols.forEach((c, i) => {
      expect(c.x).toBeGreaterThanOrEqual(40);
      expect(c.x + c.w).toBeLessThanOrEqual(SHARE_W - 40);
      if (i > 0) expect(c.x).toBeGreaterThan(cols[i - 1]!.x + cols[i - 1]!.w);
      // The card sits inside its column, at a scan's shape.
      expect(c.card.x).toBeGreaterThanOrEqual(c.x);
      expect(c.card.x + c.card.w).toBeLessThanOrEqual(c.x + c.w);
      expect(c.card.h / c.card.w).toBeCloseTo(500 / 358, 1);
      // Every line of text is above the footer, which is on the image.
      expect(c.lines[3]).toBeLessThan(FOOTER_Y);
    });
    expect(FOOTER_Y).toBeLessThan(SHARE_H);
  });

  it("is centred", () => {
    const cols = shareLayout(4);
    const left = cols[0]!.x;
    const right = SHARE_W - (cols[3]!.x + cols[3]!.w);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
  });
});

describe("the Dark Pack notice", () => {
  it("is one wording, shared by How to play and the image", () => {
    expect(DARK_PACK_NOTICE).toContain("Dark Pack agreement");
    expect(DARK_PACK_NOTICE).toContain("Paradox Interactive AB");
    expect(CREDITS).toContain(DARK_PACK_NOTICE.replace("worldofdarkness.com", "<b>worldofdarkness.com</b>"));
  });
});
