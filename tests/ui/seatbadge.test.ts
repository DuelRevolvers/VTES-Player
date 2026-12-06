/**
 * Seat badges relative to you (docs/meialua-ideas-design.md §3.7).
 */

import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { threeSeatGame } from "../engine/fixtures.ts";
import { seatBadge } from "../../src/ui/seatbadge.ts";

/** The three-seat fixture grown to `n` seats, in table order A, B, C, D… */
function table(n: number): GameState {
  const state = threeSeatGame();
  const template = state.seats[0]!;
  const ids = ["Alice", "Bob", "Carol", "Dave", "Erin", "Fay"];
  state.seats = ids.slice(0, n).map((id, i) => state.seats[i] ?? { ...template, id, minions: [] });
  return state;
}

const badges = (state: GameState, you: string | null): Array<string | null> =>
  state.seats.map((s) => seatBadge(state, you, s.id));

describe("seatBadge", () => {
  it("names every seat at five", () => {
    expect(badges(table(5), "Alice")).toEqual([null, "prey", "grandprey", "grandpredator", "predator"]);
  });

  it("the seat opposite you at six is across", () => {
    expect(badges(table(6), "Alice")).toEqual([
      null,
      "prey",
      "grandprey",
      "across",
      "grandpredator",
      "predator",
    ]);
  });

  it("after your prey is ousted, the old grand-prey's badge reads prey", () => {
    const state = table(5);
    expect(seatBadge(state, "Alice", "Carol")).toBe("grandprey");
    state.seats[1]!.ousted = true;
    expect(seatBadge(state, "Alice", "Carol")).toBe("prey");
    expect(seatBadge(state, "Alice", "Bob")).toBeNull();
  });

  it("a spectator sees no badges", () => {
    expect(badges(table(5), null).every((b) => b === null)).toBe(true);
  });
});
