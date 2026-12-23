/**
 * Bundle E, wave E3: the data combat cards (docs/tzimisce-design.md §1).
 *
 * Horrid Form (100934), Starvation of Marena (101861), Plasmic Form (101402),
 * Breath of the Dragon (100250), Meld with the Land (101196), and Inner
 * Essence (100986). Then Meshenka's and Jane Sims's prices on them, which E1
 * and E2 left for the first paid Vicissitude cards.
 *
 * Alice's V1 bleeds and Bob's M blocks, with 7 blood of 8 and 1 strength each.
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption, VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, events, give, hurt, ids, intoCombat, must, offered,
  pending, pick, seat, strikeTime, taken,
} from "./block-combat.ts";

const VIC = { vic: "superior" } as const;
const BASIC = { vic: "basic" } as const;

type Play = Extract<LegalOption, { kind: "playCard" }>;

/** The offered play whose id starts with `prefix`. */
function play(engine: VtesEngine, prefix: string): Play {
  const o = engine.decision()?.options.find((x) => x.id.startsWith(prefix));
  if (o?.kind !== "playCard") throw new Error(`${prefix} isn't offered: ${ids(engine).join(", ")}`);
  return o;
}

/** V1 with these Disciplines and cards, as `who` if named. */
const dressed =
  (disciplines: Record<string, "basic" | "superior">, cards: string[], who: string | null = null) =>
  (s: GameState): void => {
    must(s, "V1").disciplines = disciplines;
    if (who) asVampire(s, "V1", who);
    give(s, "Alice", ...cards);
  };

const window = (engine: VtesEngine): string | undefined => engine.decision()?.window;
const inWindow = (engine: VtesEngine, who: string, w: string) => (): boolean =>
  engine.decision()?.seat === who && window(engine) === w;
/** Everybody passes the rest of this round's strikes, up to `round`. */
const round = (state: GameState, n: number) => (): boolean => combat(state)?.round === n;

/** Play the first option with this prefix, and pass its as-played period. */
function resolve(state: GameState, engine: VtesEngine, prefix: string): void {
  pick(engine, prefix);
  drive(engine, () => pending(state) === undefined);
}

/** V1's combat with M, at V1's strike, at this range. */
function atStrike(range: "close" | "long", tweak: (s: GameState) => void) {
  const r = intoCombat(tweak);
  drive(r.engine, strikeTime(r.engine, "Alice"));
  combat(r.state)!.range = range;
  return r;
}

/** V1 bleeds, up to where Alice can answer M's attempt to block. */
function atBlock(tweak: (s: GameState) => void) {
  const { state, engine } = board(tweak);
  pick(engine, "bleed:V1");
  drive(
    engine,
    () => engine.decision()?.seat === "Alice" && state.frames.some((f) => f.kind === "blockAttempt"),
    ["block:M"],
  );
  return { state, engine };
}

/** A press for each round, so a combat can go on. */
const presses = (s: GameState): void => {
  attach(s, "M", "presser", "Blood Doll", { statics: { pressPerCombat: 1 } });
};

// ---------------------------------------------------------------------------

describe("Horrid Form (100934)", () => {
  const PLAY = "play:Horrid Form";

  it("[vic] +1 strength this combat, in round 2 as well, and no prevention", () => {
    const { state, engine } = intoCombat((s) => {
      dressed(BASIC, ["Horrid Form"])(s);
      presses(s);
    });
    drive(engine, can(engine, PLAY));
    expect(offered(engine, `${PLAY}:superior`)).toBe(false);
    pick(engine, `${PLAY}:basic`);
    expect(blood(state, "V1")).toBe(6);
    drive(engine, hurt(state, "V1"), ["strike:hand"]);
    expect(offered(engine, "prevent:credit")).toBe(false);
    expect(taken(state, "M")).toEqual([[2, false]]);
    drive(engine, round(state, 2), ["press:continue"]);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, false]]);
    expect(taken(state, "V1")).toEqual([[1, false], [1, false]]);
  });

  it("[VIC] also prevents 1 damage, and again in the next round", () => {
    const { state, engine } = intoCombat((s) => {
      dressed(VIC, ["Horrid Form"])(s);
      must(s, "M").strength = 2;
      presses(s);
    });
    drive(engine, can(engine, `${PLAY}:superior`));
    pick(engine, `${PLAY}:superior`);
    for (const n of [1, 2]) {
      drive(engine, () => combat(state)?.round === n && hurt(state, "V1")(), ["press:continue"]);
      expect(offered(engine, "prevent:credit")).toBe(true);
      pick(engine, "prevent:credit");
      // One point each round: the other point of 2 can't be prevented.
      expect(hurt(state, "V1")()).toBe(true);
      expect(offered(engine, "prevent:credit")).toBe(false);
      pick(engine, "pass");
    }
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, false]]);
  });

  it("NEGATIVE SPACE: not after range is determined, and not without Vicissitude", () => {
    const { engine } = intoCombat(dressed(VIC, ["Horrid Form"]));
    drive(engine, can(engine, PLAY));
    drive(engine, inWindow(engine, "Alice", "combat.range"));
    expect(offered(engine, PLAY)).toBe(false);
    drive(engine, inWindow(engine, "Alice", "combat.beforeStrikes"));
    expect(offered(engine, PLAY)).toBe(false);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, PLAY)).toBe(false);

    const none = intoCombat(dressed({ pro: "superior" }, ["Horrid Form"]));
    drive(none.engine, inWindow(none.engine, "Alice", "combat.beforeRange"));
    expect(offered(none.engine, PLAY)).toBe(false);
  });
});

describe("Starvation of Marena (101861)", () => {
  const PLAY = "play:Starvation of Marena";

  it.each([
    ["basic", BASIC, 2],
    ["superior", VIC, 3],
  ] as const)("%s: hits at long range for %s", (level, disciplines, damage) => {
    const { state, engine } = atStrike("long", dressed(disciplines, ["Starvation of Marena"]));
    pick(engine, `${PLAY}:${level}`);
    expect(blood(state, "V1")).toBe(6);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[damage, false]]);
    // M's hands don't reach.
    expect(taken(state, "V1")).toEqual([]);
  });

  it("has one optional press, this round only [TOM 19960521]", () => {
    const { state, engine } = atStrike("close", dressed(BASIC, ["Starvation of Marena"]));
    expect(offered(engine, `${PLAY}:superior`)).toBe(false);
    pick(engine, `${PLAY}:basic`);
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    expect(offered(engine, "press:continue")).toBe(true);
    pick(engine, "press:continue");
    drive(engine, round(state, 2));
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    expect(offered(engine, "press:")).toBe(false);
  });

  it("an unused press doesn't wait for a later round", () => {
    const { state, engine } = atStrike("close", (s) => {
      dressed(BASIC, ["Starvation of Marena"])(s);
      presses(s);
    });
    pick(engine, `${PLAY}:basic`);
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    pick(engine, "pass");
    drive(engine, round(state, 2), ["press:continue"]);
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    expect(offered(engine, "press:")).toBe(false);
  });
});

describe("Plasmic Form (101402)", () => {
  const PLAY = "play:Plasmic Form";

  it("[vic] is +1 stealth, offered only when it's needed (p. 26)", () => {
    const { state, engine } = board(dressed(BASIC, ["Plasmic Form"]));
    pick(engine, "bleed:V1");
    const early: string[][] = [];
    drive(
      engine,
      () => {
        if (engine.decision()?.seat === "Alice" && !state.frames.some((f) => f.kind === "blockAttempt")) {
          early.push(ids(engine));
        }
        return engine.decision()?.seat === "Alice" && state.frames.some((f) => f.kind === "blockAttempt");
      },
      ["block:M"],
    );
    expect(early.length).toBeGreaterThan(0);
    expect(early.flat().filter((x) => x.startsWith(PLAY))).toEqual([]);
    expect(offered(engine, `${PLAY}:superior`)).toBe(false);
    pick(engine, `${PLAY}:basic`);
    drive(engine, () => events(state, "ActionResolved").length > 0);
    // Stealth 1 beats M's 0 intercept, so the bleed lands with no combat.
    expect(events(state, "CombatEnded")).toEqual([]);
    expect(seat(state, "Bob").pool).toBe(9);
  });

  it("[VIC] is a dodge in combat, where the stealth isn't offered", () => {
    const { state, engine } = atStrike("close", dressed(VIC, ["Plasmic Form"]));
    expect(offered(engine, `${PLAY}:basic`)).toBe(false);
    pick(engine, `${PLAY}:superior`);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([]);
    expect(taken(state, "M")).toEqual([]);
  });

  it("NEGATIVE SPACE: the dodge isn't offered to a vampire with basic Vicissitude", () => {
    const { engine } = atStrike("close", dressed(BASIC, ["Plasmic Form"]));
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, PLAY)).toBe(false);
  });

  it("Jane Sims pays 2 for the action modifier and 1 for the combat card", () => {
    const JANE = "Jane Sims (G4)";
    const mod = atBlock(dressed(VIC, ["Plasmic Form"], JANE));
    expect(play(mod.engine, `${PLAY}:basic`).cost).toEqual({ blood: 2, pool: 0 });
    pick(mod.engine, `${PLAY}:basic`);
    expect(blood(mod.state, "V1")).toBe(5);

    const fight = atStrike("close", dressed(VIC, ["Plasmic Form"], JANE));
    expect(play(fight.engine, `${PLAY}:superior`).cost).toEqual({ blood: 1, pool: 0 });
    pick(fight.engine, `${PLAY}:superior`);
    expect(blood(fight.state, "V1")).toBe(6);
  });
});

describe("Meshenka (200980) and the paid Vicissitude cards", () => {
  const MESHENKA = "Meshenka (G2)";

  it("pays 0 for either half of Plasmic Form", () => {
    const mod = atBlock(dressed(VIC, ["Plasmic Form"], MESHENKA));
    expect(play(mod.engine, "play:Plasmic Form:basic").cost).toEqual({ blood: 0, pool: 0 });
    pick(mod.engine, "play:Plasmic Form:basic");
    expect(blood(mod.state, "V1")).toBe(7);

    const fight = atStrike("close", dressed(VIC, ["Plasmic Form"], MESHENKA));
    pick(fight.engine, "play:Plasmic Form:superior");
    expect(blood(fight.state, "V1")).toBe(7);
  });

  it("is offered 1-blood Vicissitude cards at 0 blood, and pays nothing", () => {
    const { state, engine } = intoCombat(dressed(VIC, ["Horrid Form", "Starvation of Marena"], MESHENKA));
    must(state, "V1").blood = 0;
    drive(engine, can(engine, "play:Horrid Form"));
    pick(engine, "play:Horrid Form:superior");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Starvation of Marena:superior");
    expect(blood(state, "V1")).toBe(0);
  });

  it("NEGATIVE SPACE: a plain vampire at 0 blood isn't, and she pays for other Disciplines", () => {
    const plain = intoCombat(dressed(VIC, ["Horrid Form"]));
    must(plain.state, "V1").blood = 0;
    drive(plain.engine, inWindow(plain.engine, "Alice", "combat.beforeRange"));
    expect(offered(plain.engine, "play:Horrid Form")).toBe(false);

    const her = intoCombat(dressed({ ...VIC, pro: "basic" }, ["Claws of the Dead"], MESHENKA));
    drive(her.engine, can(her.engine, "play:Claws of the Dead"));
    expect(play(her.engine, "play:Claws of the Dead").cost).toEqual({ blood: 1, pool: 0 });
  });
});

describe("Breath of the Dragon (100250)", () => {
  const PLAY = "play:Breath of the Dragon";

  it("at long range it hits, and the striker takes nothing", () => {
    const { state, engine } = atStrike("long", dressed(BASIC, ["Breath of the Dragon"]));
    pick(engine, `${PLAY}:basic`);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, true]]);
    expect(taken(state, "V1")).toEqual([]);
    expect(must(state, "V1").inTorpor).toBe(false);
  });

  it("at close range the striker takes 1 aggravated, even if the target dodges", () => {
    const { state, engine } = atStrike("close", (s) => {
      dressed(BASIC, ["Breath of the Dragon"])(s);
      give(s, "Bob", "Dodge");
    });
    pick(engine, `${PLAY}:basic`);
    drive(engine, can(engine, "play:Dodge"));
    pick(engine, "play:Dodge");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([]);
    expect(taken(state, "V1")).toEqual([[1, true]]);
    expect(must(state, "V1").inTorpor).toBe(true);
  });

  it("[VIC] 2 points on an unwounded vampire: torpor, and 1 blood burned (p. 32)", () => {
    const { state, engine } = atStrike("close", (s) => {
      dressed(VIC, ["Breath of the Dragon"])(s);
      give(s, "Bob", "Dodge");
    });
    pick(engine, `${PLAY}:superior`);
    drive(engine, can(engine, "play:Dodge"));
    pick(engine, "play:Dodge");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[2, true]]);
    expect(must(state, "V1").inTorpor).toBe(true);
    // 7, less 1 for the card, less 1 for the second point.
    expect(blood(state, "V1")).toBe(5);
  });

  it("is environmental [LSJ 19970801]: a cut to the opposing minion's damage doesn't touch it", () => {
    // Nephandus's clause, on the striker: M's blow is cut, the breath isn't.
    const { state, engine } = atStrike("close", (s) => {
      dressed(BASIC, ["Breath of the Dragon"])(s);
      attach(s, "V1", "cut", "Nephandus", { statics: { opposingDamageReduction: 1 }, tags: [] });
      must(s, "M").strength = 2;
    });
    pick(engine, `${PLAY}:basic`);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false], [1, true]]);
  });

  it("…and neither does preventing the opposing minion's damage (Skin of Steel)", () => {
    const { state, engine } = atStrike("close", (s) => {
      dressed({ ...BASIC, for: "superior" }, ["Breath of the Dragon", "Skin of Steel"])(s);
    });
    pick(engine, `${PLAY}:basic`);
    drive(engine, can(engine, "play:Skin of Steel:superior"));
    pick(engine, "play:Skin of Steel:superior");
    drive(engine, combatOver(state));
    // M's hand strike is gone, and the breath still wounds.
    expect(events(state, "DamagePrevented").map((e) => [e.minion, e.amount])).toEqual([["V1", 1]]);
    expect(must(state, "V1").inTorpor).toBe(true);
  });

  it("Burst of Sunlight still hurts its striker at any range: the control", () => {
    const { state, engine } = atStrike("long", dressed({ tha: "basic" }, ["Burst of Sunlight"]));
    pick(engine, "play:Burst of Sunlight:basic");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, true]]);
  });
});

describe("Meld with the Land (101196)", () => {
  const PLAY = "play:Meld with the Land";
  const lockedAt = (range: "close" | "long", tweak: (s: GameState) => void) => {
    const r = atStrike(range, tweak);
    must(r.state, "V1").locked = true;
    must(r.state, "M").locked = true;
    return r;
  };

  it("[vic] at long range, ends combat and unlocks the opposing minion first [RTR 19970630]", () => {
    const { state, engine } = lockedAt("long", dressed(BASIC, ["Meld with the Land"]));
    expect(offered(engine, `${PLAY}:superior`)).toBe(false);
    pick(engine, `${PLAY}:basic`);
    drive(engine, combatOver(state));
    expect(must(state, "M").locked).toBe(false);
    expect(must(state, "V1").locked).toBe(true);
    expect(taken(state, "V1")).toEqual([]);
    const types = state.eventLog.map((e) => e.type);
    expect(types.lastIndexOf("MinionUnlocked")).toBeLessThan(types.lastIndexOf("CombatEnded"));
  });

  it("[VIC] ends combat and unlocks nobody", () => {
    const { state, engine } = lockedAt("close", dressed(VIC, ["Meld with the Land"]));
    pick(engine, `${PLAY}:superior`);
    drive(engine, combatOver(state));
    expect(must(state, "M").locked).toBe(true);
    expect(must(state, "V1").locked).toBe(true);
    expect(taken(state, "M")).toEqual([]);
  });

  it("still unlocks when both sides end combat", () => {
    const { state, engine } = lockedAt("close", (s) => {
      dressed(BASIC, ["Meld with the Land"])(s);
      must(s, "M").disciplines = { vic: "superior" };
      give(s, "Bob", "Meld with the Land");
    });
    pick(engine, `${PLAY}:basic`);
    drive(engine, can(engine, `${PLAY}:superior:M`));
    pick(engine, `${PLAY}:superior:M`);
    drive(engine, combatOver(state));
    expect(must(state, "M").locked).toBe(false);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("the opponent stays unlocked when a card continues the combat [RTR 20020501]", () => {
    const { state, engine } = lockedAt("close", (s) => {
      dressed({ ...BASIC, aus: "superior" }, ["Meld with the Land", "Telepathic Tracking"])(s);
    });
    pick(engine, `${PLAY}:basic`);
    drive(engine, can(engine, "play:Telepathic Tracking:superior"));
    pick(engine, "play:Telepathic Tracking:superior");
    drive(engine, round(state, 2));
    expect(must(state, "M").locked).toBe(false);
    drive(engine, combatOver(state));
    expect(must(state, "M").locked).toBe(false);
  });
});

describe("Inner Essence (100986)", () => {
  const PLAY = "play:Inner Essence";
  const STARVE = "play:Starvation of Marena:superior";
  const priced = (engine: VtesEngine, prefix: string): [boolean, number][] =>
    (engine.decision()?.options ?? [])
      .filter((o): o is Play => o.kind === "playCard" && o.id.startsWith(prefix))
      .map((o) => [o.id.endsWith(":credit"), o.cost!.blood]);
  const creditId = (engine: VtesEngine, prefix: string): string =>
    ids(engine).find((x) => x.startsWith(prefix) && x.endsWith(":credit"))!;

  /** V1's combat, with Inner Essence played at `level`. */
  function primed(level: "basic" | "superior", cards: string[], tweak: (s: GameState) => void = () => {}) {
    const r = intoCombat((s) => {
      dressed(level === "basic" ? BASIC : VIC, ["Inner Essence", ...cards])(s);
      tweak(s);
    });
    drive(r.engine, can(r.engine, `${PLAY}:${level}`));
    resolve(r.state, r.engine, `${PLAY}:${level}`);
    return r;
  }

  it("[vic] gives the credit; [VIC] gives 1 blood too", () => {
    expect(blood(primed("basic", []).state, "V1")).toBe(7);
    expect(blood(primed("superior", []).state, "V1")).toBe(8);
  });

  it("only one each combat for a vampire, and the opponent can still play one", () => {
    const { state, engine } = intoCombat((s) => {
      dressed(VIC, ["Inner Essence", "Inner Essence"])(s);
      must(s, "M").disciplines = { vic: "superior" };
      give(s, "Bob", "Inner Essence");
    });
    drive(engine, can(engine, `${PLAY}:superior:V1`));
    pick(engine, `${PLAY}:superior:V1`);
    drive(engine, inWindow(engine, "Alice", "combat.beforeRange"));
    expect(offered(engine, PLAY)).toBe(false);
    drive(engine, inWindow(engine, "Bob", "combat.beforeRange"));
    expect(offered(engine, `${PLAY}:superior:M`)).toBe(true);
    resolve(state, engine, `${PLAY}:superior:M`);
    expect(combat(state)!.playCostMods.map((mod) => mod.minionId)).toEqual(["V1", "M"]);
  });

  it("NEGATIVE SPACE: not after range is determined", () => {
    const { engine } = intoCombat(dressed(VIC, ["Inner Essence"]));
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, PLAY)).toBe(false);
  });

  it("offers both prices (p. 8), and survives a card bought at full price", () => {
    const { state, engine } = primed("superior", ["Horrid Form", "Starvation of Marena"]);
    expect(blood(state, "V1")).toBe(8);
    drive(engine, can(engine, "play:Horrid Form:superior"));
    expect(priced(engine, "play:Horrid Form:superior")).toEqual([[false, 1], [true, 0]]);
    pick(engine, "play:Horrid Form:superior"); // the plain one, first in the list
    expect(blood(state, "V1")).toBe(7);

    drive(engine, strikeTime(engine, "Alice"));
    expect(priced(engine, STARVE)).toEqual([[false, 1], [true, 0]]);
    engine.choose(creditId(engine, STARVE));
    expect(blood(state, "V1")).toBe(7);
    // Gone after one use.
    expect(combat(state)!.playCostMods).toEqual([]);
  });

  it("isn't offered for a second card after it's used", () => {
    const { engine } = primed("superior", ["Horrid Form", "Starvation of Marena"]);
    drive(engine, can(engine, "play:Horrid Form:superior"));
    engine.choose(creditId(engine, "play:Horrid Form:superior"));
    drive(engine, strikeTime(engine, "Alice"));
    expect(priced(engine, STARVE)).toEqual([[false, 1]]);
  });

  it("pays for a card that the vampire couldn't afford without it", () => {
    const { state, engine } = primed("basic", ["Starvation of Marena"]);
    must(state, "V1").blood = 0;
    drive(engine, strikeTime(engine, "Alice"));
    expect(priced(engine, "play:Starvation of Marena")).toEqual([[true, 0]]);
    expect(engine.decision()!.unplayable).toBeUndefined();
    engine.choose(creditId(engine, "play:Starvation of Marena"));
    expect(blood(state, "V1")).toBe(0);
  });

  it("NEGATIVE SPACE: a free card gets no second option", () => {
    const { engine } = primed("superior", ["Meld with the Land"]);
    drive(engine, strikeTime(engine, "Alice"));
    expect(priced(engine, "play:Meld with the Land:superior")).toEqual([[false, 0]]);
  });

  it("NEGATIVE SPACE: Dragos never needs it", () => {
    const { engine } = primed("superior", ["Starvation of Marena"], (s) => asVampire(s, "V1", "Dragos (G2)"));
    drive(engine, strikeTime(engine, "Alice"));
    expect(priced(engine, STARVE)).toEqual([[false, 0]]);
  });

  it("NEGATIVE SPACE: it's V1's credit, not M's", () => {
    const { engine } = primed("superior", [], (s) => {
      must(s, "M").disciplines = { vic: "superior" };
      give(s, "Bob", "Starvation of Marena");
    });
    drive(engine, strikeTime(engine, "Bob"), ["strike:hand"]);
    expect(priced(engine, `${STARVE}:M`)).toEqual([[false, 1]]);
  });

  it("goes back if the card is canceled: the effect isn't used (p. 8)", () => {
    const { state, engine } = primed("superior", ["Starvation of Marena"], (s) => {
      must(s, "M").clan = "Salubri antitribu";
      give(s, "Bob", "Death Seeker");
    });
    drive(engine, strikeTime(engine, "Alice"));
    engine.choose(creditId(engine, STARVE));
    expect(combat(state)!.playCostMods).toEqual([]);
    drive(engine, can(engine, "play:Death Seeker"));
    pick(engine, "play:Death Seeker");
    drive(engine, strikeTime(engine, "Alice"));
    expect(combat(state)!.playCostMods).toMatchObject([{ optional: "Inner Essence", minionId: "V1" }]);
    expect(blood(state, "V1")).toBe(8);
  });

  it("ends with the combat, unused", () => {
    const { state, engine } = primed("superior", [], (s) => {
      give(s, "Alice", "Psyche!", "Starvation of Marena");
      must(s, "V1").disciplines = { vic: "superior", cel: "superior" };
    });
    drive(engine, can(engine, "play:Psyche!:superior"));
    pick(engine, "play:Psyche!:superior");
    drive(engine, () => events(state, "CombatEnded").length === 1 && combat(state) !== undefined);
    expect(combat(state)!.playCostMods).toEqual([]);
    drive(engine, strikeTime(engine, "Alice"));
    expect(priced(engine, STARVE)).toEqual([[false, 1]]);
  });
});
