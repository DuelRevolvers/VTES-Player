/**
 * What the AI makes of wave D8's cards (docs/brujah-camarilla-design.md
 * §14.7): Akram's question, Stutter-Step's hand strike and dodge, and
 * Infernal Pursuit's discard. Every option comes from the real engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, can, combat, drive, give, ids, intoCombat, must, offered, pick, seat, stock, strikeTime,
} from "../cards/block-combat.ts";

/** The AI's answer to the decision that's open. */
function answer(state: GameState, engine: VtesEngine): string {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
}

describe("Akram's question", () => {
  const ASK = "choice:Akram (G2):V1:rematch:yes";
  /** The question, with each side's blood as it stands when it's asked. */
  const at = (mine: number, theirs: number, tweak: (s: GameState) => void = () => {}) => {
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "V1", "Akram (G2)");
      tweak(s);
    });
    drive(engine, can(engine, ASK));
    must(state, "V1").blood = mine;
    must(state, "M").blood = theirs;
    return { state, engine };
  };
  const says = (g: { state: GameState; engine: VtesEngine }): string => answer(g.state, g.engine);

  it("fights on when he's winning", () => {
    expect(says(at(6, 6))).toBe(ASK);
    expect(says(at(6, 1))).toBe(ASK);
  });

  it("stops when he'd be losing, counting the blood it costs", () => {
    // M strikes for 2: at 2 blood he'd fight on 1, and go to torpor. At 3
    // he'd fight on 2, mend with both, and stay up (p. 31).
    const strong = (s: GameState): void => void (must(s, "M").strength = 2);
    expect(says(at(2, 6, strong))).toBe("pass");
    expect(says(at(3, 6, strong))).toBe(ASK);
  });

  it("never spends his last blood", () => {
    expect(says(at(1, 1))).toBe("pass");
  });

  it("doesn't undo a combat that his own strike ended", () => {
    const { state, engine } = at(6, 6);
    expect(answer(state, engine)).toBe(ASK);
    const c = combat(state)!;
    c.endedPrematurely = true;
    c.strikes.acting = { ...c.strikes.acting!, combatEnds: true };
    expect(viewFor(state, "Alice").combat?.endedByMyStrike).toBe(true);
    expect(answer(state, engine)).toBe("pass");
  });
});

describe("Stutter-Step", () => {
  const BOTH = "play:Stutter-Step:superior";
  const strike = (mine: number, theirs: number, strength = 1) => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      must(s, "V1").blood = mine;
      Object.assign(must(s, "M"), { blood: theirs, strength });
      give(s, "Alice", "Stutter-Step");
    });
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, "play:Stutter-Step:basic")).toBe(true);
    return answer(state, engine);
  };

  it("[CEL] beats a hand strike and a plain dodge, winning or losing", () => {
    expect(strike(6, 6)).toContain(BOTH);
    // Two damage sends V1 to torpor from 1 blood, and one sends M from 0.
    expect(strike(1, 6, 2)).toContain(BOTH);
    expect(strike(1, 0, 2)).toContain(BOTH);
  });

  it("a hand strike that ends the fight still beats the dodge alone", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "basic" };
      must(s, "M").blood = 0;
      give(s, "Alice", "Stutter-Step");
    });
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, BOTH)).toBe(false);
    expect(answer(state, engine)).toBe("strike:hand");
  });
});

describe("Infernal Pursuit's discard", () => {
  it("sheds the card there are most of", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      give(s, "Alice", "Infernal Pursuit", "Blood Doll", "Deflection", "Deflection");
      stock(s, "Alice", 1, "Conditioning");
      stock(s, "Alice", 1, "Vessel");
      // Ids must be unique.
      seat(s, "Alice").library.forEach((c, i) => (c.id = `Alice-l${i}`));
    });
    drive(engine, can(engine, "play:Infernal Pursuit:superior"));
    expect(answer(state, engine)).toContain("play:Infernal Pursuit:superior");
    pick(engine, "play:Infernal Pursuit:superior");
    drive(engine, can(engine, "choice:Infernal Pursuit:"));
    expect(ids(engine)).toHaveLength(5);
    expect(answer(state, engine)).toMatch(/replaceExtraDiscard:Alice-h[23]$/);
  });
});
