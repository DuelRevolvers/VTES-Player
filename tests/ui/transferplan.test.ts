/**
 * Transfer planning (docs/meialua-ideas-design.md §4.2): the plan is UI
 * state, Confirm sends its steps one `choose()` each, and a step that has
 * stopped being offered stops the run.
 */

import { describe, expect, it } from "vitest";
import type { DecisionPoint, GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import {
  nudgePlan,
  planButtons,
  planTransfers,
  runPlan,
  transferRows,
  transfersLeft,
} from "../../src/ui/transferplan.ts";

/** Alice's influence phase, with two uncontrolled vampires: U1 empty, U2
 *  holding one counter. */
function influence(transfers: number): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  const alice = state.seats.find((s) => s.id === "Alice")!;
  alice.uncontrolled.push(
    { card: makeMinion("U1", "Alice", { capacity: 4 }), counters: 0 },
    { card: makeMinion("U2", "Alice", { capacity: 5 }), counters: 1 },
  );
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.seat = "Alice";
  tf.phase = "influence";
  tf.transfersLeft = transfers;
  return { state, engine: new VtesEngine(state, testRegistry) };
}

describe("the engine states what a transfer costs", () => {
  it("1 to move pool on, 2 to take a counter back", () => {
    const { engine } = influence(4);
    const dp = engine.decision()!;
    const add = dp.options.find((o) => o.id === "inf:add:U1");
    const take = dp.options.find((o) => o.id === "inf:take:U2");
    expect(add?.kind === "transferToVampire" && add.transfers).toBe(1);
    expect(take?.kind === "transferToPool" && take.transfers).toBe(2);
  });
});

describe("planning", () => {
  it("+1 three times plans three adds, and the count matches the options' fields", () => {
    const { state, engine } = influence(4);
    const dp = engine.decision()!;
    let plan = nudgePlan(null, dp, "U1", 1, transfersLeft(state));
    plan = nudgePlan(plan, dp, "U1", 1, 4);
    plan = nudgePlan(plan, dp, "U2", 1, 4);
    expect(plan?.steps).toEqual(["inf:add:U1", "inf:add:U1", "inf:add:U2"]);
    expect(planTransfers(plan, dp)).toBe(3);
    expect(transferRows(dp, plan).get("U1")?.delta).toBe(2);
  });

  it("−1 undoes a planned +1 rather than planning a take-back", () => {
    const { engine } = influence(4);
    const dp = engine.decision()!;
    let plan = nudgePlan(null, dp, "U2", 1, 4);
    plan = nudgePlan(plan, dp, "U2", -1, 4);
    expect(plan).toBeNull();
  });

  it("never plans past the transfers left", () => {
    const { engine } = influence(2);
    const dp = engine.decision()!;
    let plan = nudgePlan(null, dp, "U2", -1, 2); // a take: 2 transfers
    expect(planTransfers(plan, dp)).toBe(2);
    plan = nudgePlan(plan, dp, "U1", 1, 2);
    expect(plan?.steps).toEqual(["inf:take:U2"]);
    // ...and the button that would do nothing is drawn disabled.
    expect(planButtons(plan, dp, 2).get("U1")?.up).toBe(false);
    expect(planButtons(plan, dp, 2).get("U2")?.up).toBe(true);
  });

  it("a plan made on another decision is dropped", () => {
    const { engine } = influence(4);
    const dp = engine.decision()!;
    const plan = nudgePlan(null, dp, "U1", 1, 4);
    const later: DecisionPoint = { ...dp, seq: dp.seq + 1 };
    expect(transferRows(later, plan).get("U1")?.delta).toBe(0);
    expect(planTransfers(plan, later)).toBe(0);
  });
});

describe("confirming", () => {
  it("a three-step plan sends three commands", async () => {
    const { state, engine } = influence(4);
    const t = { decision: () => engine.decision(), choose: async (id: string) => engine.choose(id) };
    const r = await runPlan(["inf:add:U1", "inf:add:U1", "inf:add:U2"], "Alice", t);
    expect(r).toEqual({ sent: 3, stopped: null });
    const alice = state.seats.find((s) => s.id === "Alice")!;
    expect(alice.uncontrolled.map((u) => u.counters)).toEqual([2, 2]);
    expect(transfersLeft(state)).toBe(1);
  });

  it("a step that stops being offered stops the run there, and says which", async () => {
    // One transfer left: the first add spends it, so the second is gone.
    const { engine } = influence(1);
    const sent: string[] = [];
    const t = {
      decision: () => engine.decision(),
      choose: async (id: string) => {
        sent.push(id);
        engine.choose(id);
      },
    };
    const r = await runPlan(["inf:add:U1", "inf:add:U2"], "Alice", t);
    expect(r).toEqual({ sent: 1, stopped: "inf:add:U2" });
    expect(sent).toEqual(["inf:add:U1"]);
  });
});
