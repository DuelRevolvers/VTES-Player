/**
 * Smaller helpers (docs/meialua-ideas-design.md §3.9): the table cards an
 * option names, and whose they are.
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { groupByOwner, optionTargets, tableOwner } from "../../src/ui/pointers.ts";

function minionPhase(): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.seat = "Alice";
  tf.phase = "minion";
  return state;
}

const minionOf = (state: GameState, seat: string): string =>
  state.seats.find((s) => s.id === seat)!.minions[0]!.id;

describe("tableOwner", () => {
  it("names the seat controlling a minion, and nothing for a seat or a stray value", () => {
    const state = minionPhase();
    expect(tableOwner(state, minionOf(state, "Bob"))).toBe("Bob");
    expect(tableOwner(state, "Bob")).toBeNull();
    expect(tableOwner(state, "3")).toBeNull();
  });
});

describe("optionTargets", () => {
  it("an action names its acting minion", () => {
    const state = minionPhase();
    const dp = new VtesEngine(state, testRegistry).decision()!;
    const act = dp.options.find((o) => o.kind === "takeAction");
    // The fixture must offer an action, or this proves nothing.
    expect(act).toBeDefined();
    expect(optionTargets(act!, state)).toContain((act as Extract<LegalOption, { kind: "takeAction" }>).minion);
  });

  it("finds a table card in the params, and leaves a seat and a number out", () => {
    const state = minionPhase();
    const bob = minionOf(state, "Bob");
    const o = {
      id: "play:x",
      kind: "playCard",
      label: "x",
      name: "x",
      card: "h1",
      mode: null,
      minion: null,
      params: { target: bob, seat: "Carol", n: "2" },
    } as unknown as LegalOption;
    expect(optionTargets(o, state)).toEqual([bob]);
  });

  it("names nothing for a pass", () => {
    const state = minionPhase();
    expect(optionTargets({ id: "pass", kind: "pass", label: "Pass" } as LegalOption, state)).toEqual([]);
  });
});

describe("groupByOwner", () => {
  it("groups targets by their controller, in table order", () => {
    const state = minionPhase();
    const [a, b, c] = ["Alice", "Bob", "Carol"].map((s) => minionOf(state, s));
    const g = groupByOwner([c!, a!, "2", b!], (v) => v, state);
    expect(g).toEqual([
      { seat: "Alice", items: [a] },
      { seat: "Bob", items: [b] },
      { seat: "Carol", items: [c] },
      { seat: null, items: ["2"] },
    ]);
  });

  it("one group when every target is one seat's", () => {
    const state = minionPhase();
    const a = minionOf(state, "Alice");
    expect(groupByOwner([a], (v) => v, state)).toEqual([{ seat: "Alice", items: [a] }]);
  });
});
