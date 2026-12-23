/**
 * What the bots make of Bundle E's wave E9 (docs/tzimisce-design.md §8.10):
 * a vampire saved from being burned, damage dealt back, and a strike taken
 * back. The policy's choice is pinned; the Hard bot has only to answer each
 * new question with an option that was offered.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  at, can, combat, combatOver, drive, give, ids, intoCombat, must, offered, pick, strikeTime,
} from "../cards/block-combat.ts";
import { testRegistry } from "../engine/fixtures.ts";

const VIC = { vic: "superior" } as const;

/** The policy's answer to the open decision, once the Hard bot has given a
 *  legal one. */
function answer(state: GameState, engine: VtesEngine): string {
  const dp = engine.decision()!;
  const view = viewFor(state, dp.seat);
  const hard = new SearchAgent({ registry: testRegistry, seed: 5 });
  expect(ids(engine)).toContain(hard.decide(dp, dp.options, view, redactFor(state, dp.seat)));
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, view);
}

describe("Reform Body", () => {
  const burning = (disciplines: Record<string, "basic" | "superior">) => {
    const r = intoCombat((s) => {
      must(s, "M").disciplines = { ...disciplines };
      give(s, "Bob", "Reform Body");
    });
    combat(r.state)!.handStrikesAggravated.acting = true;
    must(r.state, "V1").strength = 9;
    drive(r.engine, () => r.engine.decision()?.window === "burning");
    return r;
  };

  it("saves the vampire, at superior when it can", () => {
    const best = burning(VIC);
    expect(answer(best.state, best.engine)).toBe("play:Reform Body:superior:M:Bob-h0");
    const basic = burning({ vic: "basic" });
    expect(answer(basic.state, basic.engine)).toBe("play:Reform Body:basic:M:Bob-h0");
  });
});

describe("Blood of Acid", () => {
  const ACID = "play:Blood of Acid";
  const before = (theirs: number, tweak: (s: GameState) => void = () => {}): string => {
    const { state, engine } = intoCombat((s) => {
      must(s, "M").disciplines = { ...VIC };
      must(s, "V1").strength = theirs;
      give(s, "Bob", "Blood of Acid");
    });
    drive(engine, can(engine, ACID));
    tweak(state);
    expect(offered(engine, `${ACID}:basic`)).toBe(true);
    return answer(state, engine);
  };

  it("is played against a minion that hits hard, aggravated", () => {
    expect(before(3)).toContain(`${ACID}:superior`);
  });

  it("isn't against one that hits for 1, or with the last blood", () => {
    expect(before(1)).toBe("pass");
    expect(before(3, (s) => void (must(s, "M").blood = 2))).toBe("pass");
  });
});

describe("Primal Instincts", () => {
  it("keeps the strike it chose", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { aus: "superior" };
      must(s, "V1").blood = 3;
      must(s, "M").strength = 1;
      give(s, "Alice", "Primal Instincts");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "strike:hand");
    drive(engine, at(engine, "Alice", "combat.beforeResolution"));
    expect(offered(engine, "play:Primal Instincts:superior")).toBe(true);
    expect(answer(state, engine)).toBe("pass");
  });
});

describe("Kraken's Kiss", () => {
  it("is a strike at long range, where hands don't reach", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { ...VIC };
      give(s, "Alice", "Kraken's Kiss");
    });
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.range = "long";
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(answer(state, engine)).toContain("play:Kraken's Kiss");
    drive(engine, combatOver(state));
  });
});
