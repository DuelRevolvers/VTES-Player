/**
 * The engine core always generates every decision, Pass-only ones
 * included: it never answers for a seat. The per-seat "pass when Pass is
 * the only option" switch lives in `LocalTransport`, outside the core, and
 * answers after a person-sized wait (docs/meialua-ideas-design.md §2.2;
 * tested in tests/ui/autopass-wait.test.ts). Also a first termination
 * check: a full bleed action driven by a pass-everything agent ends, with
 * a bounded number of decisions.
 */

import { describe, expect, it } from "vitest";
import { PassAgent, viewFor, VtesEngine } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "./fixtures.ts";

function playOut(engine: VtesEngine): number {
  const agent = new PassAgent();
  let decisions = 0;
  for (let i = 0; i < 10_000; i++) {
    const dp = engine.decision();
    if (!dp) return decisions;
    decisions += 1;
    const choice = agent.decide(dp, dp.options, viewFor(engine.state, dp.seat));
    engine.choose(choice);
  }
  throw new Error("game did not terminate within 10k decisions");
}

describe("the engine asks every seat (§9.4)", () => {
  it("every seat is asked, even with only Pass available", () => {
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    const asked = playOut(engine);
    // PassAgent takes the first option when there is no pass: it bleeds
    // with V1, then passes everything, then ends the phase. All the no-op
    // passes are surfaced.
    expect(asked).toBeGreaterThan(8);
    expect(state.commandLog.length).toBe(asked);
    const resolved = state.eventLog.find((e) => e.type === "ActionResolved");
    expect(resolved).toMatchObject({ success: true });
  });

  it("a Pass-only decision is still put to the seat", () => {
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    let passOnly = 0;
    for (let i = 0; i < 10_000; i++) {
      const dp = engine.decision();
      if (!dp) break;
      if (dp.options.length === 1 && dp.options[0]!.kind === "pass") passOnly += 1;
      engine.choose(new PassAgent().decide(dp, dp.options, viewFor(engine.state, dp.seat)));
    }
    expect(passOnly).toBeGreaterThan(0);
  });
});
