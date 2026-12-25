/**
 * The bots and Bloodlust's minions, which can be anyone's
 * (docs/bearer-rush-grants-design.md §9.3): a press and a rush for a rival's
 * minion only help the rival. Every option comes from the engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { must } from "../cards/block-combat.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const PLAY = "play:Bloodlust:basic:V1:";
const PICK = "choice:Bloodlust:bl:prePlayPick:";

/** Alice has V1 and V2, and enough blood to choose the whole table. */
function game() {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: { pre: "basic" }, blood: 5 });
  state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
  state.seats[0]!.hand = [{ id: "bl", name: "Bloodlust" }];
  return { state, engine: new VtesEngine(state, testRegistry) };
}

describe("the bots and Bloodlust", () => {
  it("never play it at an X that has to help a rival's minion", () => {
    const { state, engine } = game();
    const dp = engine.decision()!;
    const plays = dp.options.filter((o) => o.kind === "playCard" && o.name === "Bloodlust");
    expect(plays.map((o) => o.id)).toEqual([0, 1, 2, 3, 4, 5].map((x) => `${PLAY}${x}:bl`));
    const bot = new HeuristicAgent({ seed: 5 });
    const view = viewFor(state, "Alice");
    const scores = plays.map((o) => bot.score(o, dp, view));
    // Two of them are Alice's, so X = 3 is the first that spills over.
    expect(scores.map((s) => s > 0)).toEqual([true, true, true, false, false, false]);
  });

  it.each(["Normal", "Hard"])("%s: choose their own minions, one after the other", (which) => {
    const { state, engine } = game();
    engine.choose(`${PLAY}2:bl`);
    const bot =
      which === "Hard" ? new SearchAgent({ registry: testRegistry, seed: 5 }) : new HeuristicAgent({ seed: 5 });
    const picked: string[] = [];
    for (let i = 0; i < 2; i++) {
      const dp = engine.decision()!;
      expect(dp.options.map((o) => o.id)).toContain(`${PICK}W`);
      const id = bot.decide(dp, dp.options, viewFor(state, "Alice"), redactFor(state, "Alice"));
      picked.push(id);
      engine.choose(id);
    }
    expect(picked.sort()).toEqual([`${PICK}V1`, `${PICK}V2`]);
  });
});
