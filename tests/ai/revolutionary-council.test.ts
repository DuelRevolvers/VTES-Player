/**
 * What the bots make of Revolutionary Council's questions: X, the Anarchs one
 * at a time, and where each point goes (docs/last-buildable-design.md §4).
 * Every option comes from the engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { must, offered, seat } from "../cards/block-combat.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

/** Alice's baron calls it with three other Anarchs. Alice and Bob each have a
 *  location in play. */
function toTerms(): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { sect: "anarch", title: "baron", blood: 4 });
  for (const id of ["V2", "V3", "V4"]) {
    seat(state, "Alice").minions.push(makeMinion(id, "Alice", { name: id, sect: "anarch" }));
  }
  for (const [who, id] of [["Alice", "mine"], ["Bob", "theirs"]] as const) {
    seat(state, who).permanents.push({
      card: { id, name: "Alamut" },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["location"],
    });
  }
  seat(state, "Alice").hand = [{ id: "rc", name: "Revolutionary Council" }];
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", "play:Revolutionary Council"]]);
  for (let i = 0; i < 30 && !offered(engine, "terms:"); i++) engine.choose("pass");
  expect(offered(engine, "terms:x:3")).toBe(true);
  return { state, engine };
}

type Bot = { decide: HeuristicAgent["decide"] | SearchAgent["decide"] };
const bots: Array<[string, () => Bot]> = [
  ["the policy", () => new HeuristicAgent({ seed: 4 })],
  ["the Hard bot's search", () => new SearchAgent({ registry: testRegistry, seed: 4 })],
];

describe("the bots and Revolutionary Council", () => {
  it.each(bots)("%s finishes the questions, and spares its own pool and card", (_name, make) => {
    const { state, engine } = toTerms();
    const bot = make();
    let asked = 0;
    while (engine.decision()!.window === "referendum.terms") {
      const dp = engine.decision()!;
      expect(dp.seat).toBe("Alice");
      const id = bot.decide(dp, dp.options, viewFor(state, "Alice"), redactFor(state, "Alice"));
      expect(id).not.toMatch(/^terms:to:(Alice|card:mine):/);
      engine.choose(id);
      expect(++asked).toBeLessThan(12);
    }
    const rf = state.frames.find((f) => f.kind === "referendum")!;
    if (rf.kind !== "referendum") throw new Error("no referendum");
    const anarchs = rf.terms["minions"]!.split(",").length;
    const points = rf.terms["alloc"]!.split(",").reduce((n, part) => n + Number(part.split("=")[1]), 0);
    expect(points).toBe(2 * anarchs);
  });
});
