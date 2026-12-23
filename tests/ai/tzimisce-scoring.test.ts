/**
 * What the AI makes of Bundle E's combat waves, E3 and E4
 * (docs/tzimisce-design.md §8.4 and §8.5): hand strikes made aggravated,
 * Laika's strike for blood, and Inner Essence's discount. Every option comes
 * from the real engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, at, can, combat, drive, give, intoCombat, must, offered, pending, pick, strikeTime,
} from "../cards/block-combat.ts";

const VIC = { vic: "superior" } as const;

/** The AI's answer to the decision that's open. */
function answer(state: GameState, engine: VtesEngine): string {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
}

describe("aggravated hands", () => {
  const LAMBACH = "ability:Lambach (G2):V1:aggravated";
  const MARAUDER = "play:Chiropteran Marauder:superior";
  const setup = (s: GameState): void => {
    must(s, "V1").disciplines = { ...VIC };
    give(s, "Alice", "Chiropteran Marauder");
  };
  /** Alice before strikes are chosen, with one of the two on offer. */
  function early(way: string, tweak: (s: GameState) => void = () => {}) {
    const r = intoCombat((s) => {
      if (way === LAMBACH) asVampire(s, "V1", "Lambach (G2)");
      else setup(s);
    });
    drive(r.engine, at(r.engine, "Alice", "combat.beforeStrikes"));
    tweak(r.state);
    expect(offered(r.engine, way)).toBe(true);
    return answer(r.state, r.engine);
  }

  it.each([LAMBACH, MARAUDER])("%s is used when a hand strike can land", (way) => {
    expect(early(way)).toContain(way);
  });

  it.each([LAMBACH, MARAUDER])("%s isn't used at long range, with the last blood, or on an ally", (way) => {
    expect(early(way, (s) => void (combat(s)!.range = "long"))).toBe("pass");
    expect(early(way, (s) => void (must(s, "V1").blood = 1))).toBe("pass");
    expect(early(way, (s) => void (must(s, "M").kind = "ally"))).toBe("pass");
  });

  it("isn't used after the other side chooses a dodge, and is after a hand strike", () => {
    const late = (theirs: string): string => {
      const { state, engine } = intoCombat((s) => {
        setup(s);
        must(s, "M").disciplines = { cel: "basic" };
        give(s, "Bob", "Stutter-Step");
      });
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, "strike:hand");
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, theirs);
      drive(engine, at(engine, "Alice", "combat.beforeResolution"));
      expect(offered(engine, MARAUDER)).toBe(true);
      expect(viewFor(state, "Alice").combat?.myStrikeStopped).toBe(theirs !== "strike:hand");
      expect(viewFor(state, "Bob").combat?.myStrikeStopped).toBe(false);
      return answer(state, engine);
    };
    expect(late("strike:hand")).toContain(MARAUDER);
    expect(late("play:Stutter-Step:basic")).toBe("pass");
  });
});

describe("Laika's strike", () => {
  const STRIKE = "ability:Laika (G4):V1:strike";
  const strike = (tweak: (s: GameState) => void): string => {
    const { state, engine } = intoCombat((s) => asVampire(s, "V1", "Laika (G4)"));
    drive(engine, strikeTime(engine, "Alice"));
    tweak(state);
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, STRIKE)).toBe(true);
    return answer(state, engine);
  };

  it("is worth its blood when it does more than her hands", () => {
    expect(strike(() => {})).toBe(STRIKE);
    expect(strike((s) => void (combat(s)!.range = "long"))).toBe(STRIKE);
    // 2 damage ends it, and 1 doesn't.
    expect(strike((s) => void (must(s, "M").blood = 2))).toBe(STRIKE);
  });

  it("isn't when her hands do as much, or it takes her last blood", () => {
    expect(strike((s) => void (must(s, "V1").strength = 2))).toBe("strike:hand");
    expect(strike((s) => void (must(s, "V1").blood = 1))).toBe("strike:hand");
  });

  it("says that she reaches at long range, while she has the blood", () => {
    const maneuver = (blood: number): boolean | undefined => {
      const { state, engine } = intoCombat((s) => {
        asVampire(s, "V1", "Laika (G4)");
        must(s, "V1").attached[0]!.statics = { maneuverPerCombat: 1 };
      });
      must(state, "V1").blood = blood;
      drive(engine, can(engine, "maneuver:"));
      const o = engine.decision()!.options.find((x) => x.kind === "useManeuver");
      return o?.kind === "useManeuver" ? o.rangedStrikeAvailable : undefined;
    };
    expect(maneuver(3)).toBe(true);
    expect(maneuver(0)).not.toBe(true);
  });
});

describe("Inner Essence", () => {
  it("is played, and its discount is taken", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { ...VIC };
      give(s, "Alice", "Inner Essence", "Horrid Form");
    });
    drive(engine, can(engine, "play:Inner Essence:superior"));
    pick(engine, "play:Inner Essence:superior");
    drive(engine, () => pending(state) === undefined && offered(engine, "play:Horrid Form:superior"));
    const chosen = answer(state, engine);
    expect(chosen).toContain("play:Horrid Form");
    expect(chosen.endsWith(":credit")).toBe(true);
  });
});
