/**
 * Ready-minion glow (docs/meialua-ideas-design.md §3.8): read from the
 * options, never from the lock state.
 */

import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { glowingMinions } from "../../src/ui/glow.ts";

function phase(p: "minion" | "influence"): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.seat = "Alice";
  tf.phase = p;
  return state;
}

const aliceMinions = (state: GameState): string[] =>
  state.seats.find((s) => s.id === "Alice")!.minions.map((m) => m.id);

describe("glowingMinions", () => {
  it("in your minion phase, every minion offered an action glows", () => {
    const state = phase("minion");
    const engine = new VtesEngine(state, testRegistry);
    const dp = engine.decision()!;
    const offered = new Set(dp.options.flatMap((o) => (o.kind === "takeAction" ? [o.minion] : [])));
    // The fixture must offer an action, or this proves nothing.
    expect(offered.size).toBeGreaterThan(0);
    expect(glowingMinions(dp, state)).toEqual(offered);
  });

  it("a ready minion with no legal action doesn't glow", () => {
    const state = phase("minion");
    for (const m of state.seats.find((s) => s.id === "Alice")!.minions) m.locked = true;
    const engine = new VtesEngine(state, testRegistry);
    expect(glowingMinions(engine.decision(), state).size).toBe(0);
    expect(aliceMinions(state).length).toBeGreaterThan(0);
  });

  it("nothing glows outside the minion phase", () => {
    const state = phase("influence");
    const engine = new VtesEngine(state, testRegistry);
    expect(glowingMinions(engine.decision(), state).size).toBe(0);
  });

  it("nothing glows with no decision to answer", () => {
    expect(glowingMinions(null, phase("minion")).size).toBe(0);
  });
});
