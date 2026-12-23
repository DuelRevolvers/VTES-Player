/**
 * Bundle E, wave E4 (docs/tzimisce-design.md §1 and §8.5): hand strikes made
 * aggravated for a round, before OR after strikes are chosen [RTR 19960112],
 * and a strike bought with blood.
 *
 * Body Arsenal (100228), Chiropteran Marauder (100344), Lambach (200810),
 * Lady Vadislava (201516), and Laika (200807). Then the built cards the
 * second window reaches: Claws of the Dead, Wolf Claws, Bone Spur, and
 * Crossbreaker.
 *
 * Alice's V1 bleeds and Bob's M blocks, with 7 blood of 8 and 1 strength each.
 */

import { describe, expect, it } from "vitest";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { DISCIPLINES } from "../../src/engine/index.ts";
import {
  asVampire, attach, blood, can, combat, combatOver, events, give, ids, intoCombat, must, offered, pending, seat,
  strikeTime, taken,
} from "./block-combat.ts";

const VIC = { vic: "superior" } as const;
const BASIC = { vic: "basic" } as const;
type Disciplines = Record<string, "basic" | "superior">;
type Tweak = (s: GameState) => void;

const LATE = "combat.beforeResolution";
const EARLY = "combat.beforeStrikes";

/** V1 with these Disciplines and cards, as `who` if named. */
const dressed =
  (disciplines: Disciplines, cards: string[], who: string | null = null): Tweak =>
  (s) => {
    must(s, "V1").disciplines = { ...disciplines };
    if (who) asVampire(s, "V1", who);
    give(s, "Alice", ...cards);
  };

const both =
  (...tweaks: Tweak[]): Tweak =>
  (s) => {
    for (const t of tweaks) t(s);
  };

/** A press for each round, so a combat can go on. */
const presses: Tweak = (s) => {
  attach(s, "M", "presser", "Blood Doll", { statics: { pressPerCombat: 1 } });
};

/** A card in Alice's library that could be played after strikes are chosen,
 *  so she's asked then even when she has nothing to use. */
const asked: Tweak = (s) => {
  seat(s, "Alice").library.push({ id: "A-l0", name: "Rötschreck" });
};

const gun: Tweak = (s) => {
  attach(s, "V1", "gun1", ".44 Magnum");
};

const inWindow = (engine: VtesEngine, who: string, w: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === w;
const round = (state: GameState, n: number) => (): boolean => combat(state)?.round === n;

// `runTrace` skips a step where everybody can only pass, and that step is
// what these tests look at. So these answer the engine directly, unlike the
// helpers with the same names in `block-combat.ts`.

/** Whoever is asked takes the first option with this prefix. */
function pick(engine: VtesEngine, prefix: string): void {
  const id = ids(engine).find((x) => x.startsWith(prefix));
  if (!id) throw new Error(`no ${prefix} in ${engine.decision()?.window}: ${ids(engine).join(", ")}`);
  engine.choose(id);
}

/** Pass, or strike by hand, until the condition holds, taking `prefer`ed
 *  options on the way. Throws if it never does. */
function drive(engine: VtesEngine, until: () => boolean, prefer: string[] = []): void {
  for (let i = 0; i < 300; i++) {
    if (until()) return;
    const o = ids(engine);
    const id = [...prefer, "pass", "strike:hand", ""]
      .map((p) => o.find((x) => x.startsWith(p)))
      .find((x) => x !== undefined);
    if (id === undefined) throw new Error("game ended before the condition held");
    engine.choose(id);
  }
  throw new Error(`condition never held; now in ${engine.decision()?.window}`);
}

/** Play the first option with this prefix, and pass its as-played period. */
function resolve(state: GameState, engine: VtesEngine, prefix: string): void {
  pick(engine, prefix);
  drive(engine, () => pending(state) === undefined);
}

/** Alice chooses `mine`, Bob strikes by hand, and Alice is asked in the step
 *  between the choice and the resolution. */
function chosen(tweak: Tweak, mine = "strike:hand") {
  const r = intoCombat(both(tweak, asked));
  drive(r.engine, strikeTime(r.engine, "Alice"));
  pick(r.engine, mine);
  drive(r.engine, inWindow(r.engine, "Alice", LATE), ["strike:hand"]);
  return r;
}

/** Each way in the pool to make a round's hand strikes aggravated: what the
 *  option's id starts with, V1's setup, and the blood it takes. */
const WAYS: [name: string, prefix: string, setup: Tweak, spent: number][] = [
  ["Body Arsenal [vic]", "play:Body Arsenal:basic", dressed(BASIC, ["Body Arsenal"]), 2],
  ["Body Arsenal [VIC]", "play:Body Arsenal:superior", dressed(VIC, ["Body Arsenal"]), 2],
  ["Chiropteran Marauder [VIC]", "play:Chiropteran Marauder:superior", dressed(VIC, ["Chiropteran Marauder"]), 1],
  ["Lambach", "ability:Lambach (G2):V1:aggravated", dressed(VIC, [], "Lambach (G2)"), 1],
  ["Lady Vadislava", "ability:Lady Vadislava (G5):V1:aggravated", dressed(VIC, [], "Lady Vadislava (G5)"), 1],
  // Built before this wave, with the same ruling [RTR 19960112].
  ["Claws of the Dead", "play:Claws of the Dead", dressed({ pro: "basic" }, ["Claws of the Dead"]), 1],
  ["Wolf Claws", "play:Wolf Claws", dressed({ pro: "basic" }, ["Wolf Claws"]), 1],
  ["Bone Spur [pro]", "play:Bone Spur:basic", dressed({ pro: "basic" }, ["Bone Spur"]), 1],
  // No ruling, and no timing printed.
  ["Crossbreaker", "ability:Crossbreaker (G6):V1:aggravated", dressed({}, [], "Crossbreaker (G6)"), 1],
];

describe.each(WAYS)("%s: hand strikes aggravated for a round", (_name, prefix, setup, spent) => {
  it("after both strikes are chosen, makes the current strike aggravated", () => {
    const { state, engine } = chosen(setup);
    expect(combat(state)!.strikes.acting).not.toBeNull();
    expect(combat(state)!.strikes.opposing).not.toBeNull();
    expect(taken(state, "M")).toEqual([]);
    expect(offered(engine, prefix)).toBe(true);
    resolve(state, engine, prefix);
    expect(events(state, "BloodBurned").filter((e) => e.minion === "V1").map((e) => e.amount)).toEqual([spent]);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[expect.any(Number), true]]);
    // M's own strike is untouched.
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("before strikes are chosen, too, and not while they're being chosen", () => {
    const { state, engine } = intoCombat(setup);
    drive(engine, inWindow(engine, "Alice", EARLY));
    expect(offered(engine, prefix)).toBe(true);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, prefix)).toBe(false);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[expect.any(Number), false]]);
  });

  it("NEGATIVE SPACE: not once the strikes resolve", () => {
    const { state, engine } = chosen(setup);
    pick(engine, "pass");
    let later = 0;
    drive(engine, () => {
      if (combatOver(state)()) return true;
      const dp = engine.decision();
      if (dp?.seat === "Alice" && dp.window !== LATE) {
        later++;
        expect(offered(engine, prefix)).toBe(false);
      }
      return false;
    });
    expect(later).toBeGreaterThan(0);
    expect(taken(state, "M")).toEqual([[expect.any(Number), false]]);
  });

  it("NEGATIVE SPACE: not late when V1's own strike is a dodge or a gun's", () => {
    const dodge = chosen(
      both(setup, (s) => {
        must(s, "V1").disciplines["cel"] = "basic";
        give(s, "Alice", "Stutter-Step");
      }),
      "play:Stutter-Step:basic",
    );
    expect(combat(dodge.state)!.strikes.acting!.dodge).toBe(true);
    expect(offered(dodge.engine, prefix)).toBe(false);

    const armed = chosen(both(setup, gun), "ability:.44 Magnum:gun1:strike");
    expect(combat(armed.state)!.strikes.acting!.source).toBe("weapon");
    expect(offered(armed.engine, prefix)).toBe(false);
  });

  it("NEGATIVE SPACE: used early, it doesn't make a gun's strike aggravated", () => {
    const { state, engine } = intoCombat(both(setup, gun));
    drive(engine, inWindow(engine, "Alice", EARLY));
    resolve(state, engine, prefix);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:.44 Magnum:gun1:strike");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("Bundi's strike is a hand strike, so it is aggravated", () => {
    const { state, engine } = chosen(
      both(setup, (s) => void attach(s, "V1", "bundi1", "Bundi")),
      "ability:Bundi:bundi1:strike",
    );
    expect(offered(engine, prefix)).toBe(true);
    resolve(state, engine, prefix);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[expect.any(Number), true]]);
  });

  it("is gone in the next round", () => {
    const { state, engine } = chosen(both(setup, presses));
    resolve(state, engine, prefix);
    expect(combat(state)!.handStrikesAggravated.acting).toBe(true);
    // Out of reach, or the aggravated damage would send M to torpor.
    combat(state)!.range = "long";
    drive(engine, round(state, 2), ["press:continue"]);
    expect(taken(state, "M")).toEqual([]);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[expect.any(Number), false]]);
  });
});

describe("Bone Spur [PRO] (100237)", () => {
  it("has both windows as well, and lasts the combat", () => {
    const { state, engine } = chosen(both(dressed({ pro: "superior" }, ["Bone Spur"]), presses));
    expect(offered(engine, "play:Bone Spur:superior")).toBe(true);
    resolve(state, engine, "play:Bone Spur:superior");
    combat(state)!.range = "long"; // or M would go to torpor
    drive(engine, round(state, 2), ["press:continue"]);
    expect(taken(state, "M")).toEqual([]);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, true]]);
  });
});

describe("Body Arsenal (100228)", () => {
  const PLAY = "play:Body Arsenal";

  it("[VIC] the strength lasts the combat, the aggravation one round", () => {
    const { state, engine } = intoCombat(both(dressed(VIC, ["Body Arsenal"]), presses));
    drive(engine, inWindow(engine, "Alice", EARLY));
    resolve(state, engine, `${PLAY}:superior`);
    combat(state)!.range = "long"; // or M would go to torpor
    drive(engine, round(state, 2), ["press:continue"]);
    expect(taken(state, "M")).toEqual([]);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("[VIC] played late, the strength counts for the strike already chosen", () => {
    const { state, engine } = chosen(dressed(VIC, ["Body Arsenal"]));
    resolve(state, engine, `${PLAY}:superior`);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, true]]);
  });

  it("[vic] gives no strength, and the superior isn't offered", () => {
    const { state, engine } = chosen(dressed(BASIC, ["Body Arsenal"]));
    expect(offered(engine, `${PLAY}:superior`)).toBe(false);
    resolve(state, engine, `${PLAY}:basic`);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, true]]);
  });

  it("NEGATIVE SPACE: not at 1 blood", () => {
    const { engine } = chosen((s) => {
      dressed(VIC, ["Body Arsenal", "Chiropteran Marauder"])(s);
      must(s, "V1").blood = 1;
    });
    expect(offered(engine, PLAY)).toBe(false);
    expect(offered(engine, "play:Chiropteran Marauder:superior")).toBe(true);
  });
});

describe("Chiropteran Marauder (100344)", () => {
  const PLAY = "play:Chiropteran Marauder";

  it("[vic] is a maneuver, and only that", () => {
    const { state, engine } = intoCombat(dressed(BASIC, ["Chiropteran Marauder"]));
    drive(engine, inWindow(engine, "Alice", "combat.range"));
    expect(offered(engine, `${PLAY}:basic`)).toBe(true);
    expect(offered(engine, `${PLAY}:superior`)).toBe(false);
    resolve(state, engine, `${PLAY}:basic`);
    expect(blood(state, "V1")).toBe(7);
    drive(engine, inWindow(engine, "Alice", EARLY));
    expect(combat(state)!.range).toBe("long");
    expect(combat(state)!.handStrikesAggravated.acting).toBe(false);
  });

  it("[VIC] isn't offered in the range step", () => {
    const { engine } = intoCombat(dressed(VIC, ["Chiropteran Marauder"]));
    drive(engine, inWindow(engine, "Alice", "combat.range"));
    expect(offered(engine, `${PLAY}:basic`)).toBe(true);
    expect(offered(engine, `${PLAY}:superior`)).toBe(false);
  });

  it("[VIC] isn't offered at 0 blood, early or late [ANK 20210226]", () => {
    const { state, engine } = intoCombat(both(dressed(VIC, ["Chiropteran Marauder"]), asked));
    must(state, "V1").blood = 0;
    drive(engine, inWindow(engine, "Alice", EARLY));
    expect(offered(engine, PLAY)).toBe(false);
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    expect(offered(engine, PLAY)).toBe(false);
  });

  it.each(["Meshenka (G2)", "Dragos (G2)"])("%s doesn't make the burn cheaper", (who) => {
    const { state, engine } = chosen(dressed(VIC, ["Chiropteran Marauder"], who));
    resolve(state, engine, `${PLAY}:superior`);
    expect(blood(state, "V1")).toBe(6);

    const poor = intoCombat(dressed(VIC, ["Chiropteran Marauder"], who));
    must(poor.state, "V1").blood = 0;
    drive(poor.engine, inWindow(poor.engine, "Alice", EARLY));
    expect(offered(poor.engine, PLAY)).toBe(false);
  });

  it("Inner Essence doesn't fit the burn, and isn't spent on it", () => {
    const { state, engine } = intoCombat(dressed(VIC, ["Inner Essence", "Chiropteran Marauder"]));
    drive(engine, can(engine, "play:Inner Essence:superior"));
    resolve(state, engine, "play:Inner Essence:superior");
    expect(blood(state, "V1")).toBe(8);
    drive(engine, inWindow(engine, "Alice", EARLY));
    const plays = ids(engine).filter((x) => x.startsWith(PLAY));
    expect(plays).toHaveLength(1);
    expect(plays[0]!.endsWith(":credit")).toBe(false);
    resolve(state, engine, PLAY);
    expect(blood(state, "V1")).toBe(7);
    expect(combat(state)!.playCostMods).toHaveLength(1);
  });
});

describe("Lambach (200810) and Lady Vadislava (201516)", () => {
  const LAMBACH = "ability:Lambach (G2):V1:aggravated";
  const VADISLAVA = "ability:Lady Vadislava (G5):V1:aggravated";

  it("Lambach strikes at +1 strength; Vadislava doesn't", () => {
    const strength = (who: string): number => {
      const { state, engine } = intoCombat(dressed(VIC, [], who));
      drive(engine, combatOver(state));
      return taken(state, "M")[0]![0];
    };
    expect(strength("Lambach (G2)")).toBe(2);
    expect(strength("Lady Vadislava (G5)")).toBe(1);
  });

  it("Lambach's is once each combat: not in round 2, and again in a new combat", () => {
    const { state, engine } = intoCombat(both(dressed(VIC, [], "Lambach (G2)"), presses, asked));
    drive(engine, inWindow(engine, "Alice", EARLY));
    resolve(state, engine, LAMBACH);
    combat(state)!.range = "long"; // or M would go to torpor
    drive(engine, () => round(state, 2)() && inWindow(engine, "Alice", EARLY)(), ["press:continue"]);
    expect(offered(engine, LAMBACH)).toBe(false);
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    expect(combat(state)!.handStrikesAggravated.acting).toBe(false);
    expect(offered(engine, LAMBACH)).toBe(false);
    // Unlocked for another action, before the minion phase could close.
    drive(engine, () => combat(state)?.step === "endOfRound");
    must(state, "V1").locked = false;
    must(state, "M").locked = false;
    attach(state, "M", "watch", "Blood Doll", { statics: { intercept: 1 } }); // a hunt has 1 stealth
    drive(engine, inWindow(engine, "Alice", "turn.minion"));
    pick(engine, "hunt:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, inWindow(engine, "Alice", EARLY));
    expect(offered(engine, LAMBACH)).toBe(true);
  });

  it("Vadislava's is once each round, in each round", () => {
    const { state, engine } = intoCombat(both(dressed(VIC, [], "Lady Vadislava (G5)"), presses, asked));
    for (const n of [1, 2]) {
      drive(engine, () => round(state, n)() && inWindow(engine, "Alice", EARLY)(), ["press:continue"]);
      expect(offered(engine, VADISLAVA)).toBe(true);
      resolve(state, engine, VADISLAVA);
      expect(offered(engine, VADISLAVA)).toBe(false);
      if (n === 1) combat(state)!.range = "long"; // or M would go to torpor
      drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
      expect(offered(engine, VADISLAVA)).toBe(false);
    }
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, true]]);
  });

  it.each([["Lambach (G2)", LAMBACH], ["Lady Vadislava (G5)", VADISLAVA]])(
    "NEGATIVE SPACE: %s has nothing to offer at 0 blood, or in somebody else's combat",
    (who, prefix) => {
      const poor = intoCombat(dressed(VIC, [], who));
      must(poor.state, "V1").blood = 0;
      drive(poor.engine, inWindow(poor.engine, "Alice", EARLY));
      expect(offered(poor.engine, prefix)).toBe(false);

      // Carol's vampire watches V1 and M fight.
      const watcher = intoCombat((s) => asVampire(s, seat(s, "Carol").minions[0]!.id, who));
      drive(watcher.engine, inWindow(watcher.engine, "Carol", EARLY));
      expect(offered(watcher.engine, `ability:${who}`)).toBe(false);
    },
  );

  it("Vadislava brings Necromancy into the pool's Disciplines (§0.2)", () => {
    expect(DISCIPLINES).toContain("nec");
    expect(DISCIPLINES).toEqual([...DISCIPLINES].sort());
  });
});

describe("Laika (200807)", () => {
  const STRIKE = "ability:Laika (G4):V1:strike";
  const laika = dressed({ vic: "basic" }, [], "Laika (G4)");

  it.each(["close", "long"] as const)("strikes for 2R at %s range, for 1 blood", (range) => {
    const { state, engine } = intoCombat(laika);
    drive(engine, inWindow(engine, "Alice", EARLY));
    expect(offered(engine, STRIKE)).toBe(false);
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.range = range;
    expect(offered(engine, "strike:hand")).toBe(true);
    pick(engine, STRIKE);
    expect(blood(state, "V1")).toBe(6);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
    expect(taken(state, "V1")).toEqual(range === "close" ? [[1, false]] : []);
  });

  it("the hand strike stays free", () => {
    const { state, engine } = intoCombat(laika);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "strike:hand");
    expect(blood(state, "V1")).toBe(7);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("NEGATIVE SPACE: not at 0 blood, and not as Bob's strike", () => {
    const poor = intoCombat(laika);
    must(poor.state, "V1").blood = 0;
    drive(poor.engine, strikeTime(poor.engine, "Alice"));
    expect(offered(poor.engine, "strike:hand")).toBe(true);
    expect(offered(poor.engine, STRIKE)).toBe(false);

    const rich = intoCombat(laika);
    drive(rich.engine, strikeTime(rich.engine, "Alice"));
    expect(offered(rich.engine, STRIKE)).toBe(true);
    pick(rich.engine, "strike:hand");
    drive(rich.engine, strikeTime(rich.engine, "Bob"));
    expect(offered(rich.engine, STRIKE)).toBe(false);
  });

  it("spends the blood even when the target dodges", () => {
    const { state, engine } = intoCombat((s) => {
      laika(s);
      must(s, "M").disciplines = { cel: "basic" };
      give(s, "Bob", "Stutter-Step");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STRIKE);
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, "play:Stutter-Step:basic");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([]);
    expect(blood(state, "V1")).toBe(6);
  });

  it("has no limit: an additional strike can be another, for another blood", () => {
    const { state, engine } = intoCombat((s) => {
      laika(s);
      must(s, "V1").disciplines["cel"] = "basic";
      give(s, "Alice", "Blur");
    });
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, "play:Blur");
    expect(blood(state, "V1")).toBe(6);
    pick(engine, STRIKE);
    expect(offered(engine, STRIKE)).toBe(false);
    drive(engine, can(engine, STRIKE));
    expect(combat(state)!.round).toBe(1);
    expect(taken(state, "M")).toEqual([[2, false]]);
    // One for the first strike, and one mending M's.
    expect(blood(state, "V1")).toBe(4);
    pick(engine, STRIKE);
    expect(blood(state, "V1")).toBe(3);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, false]]);
  });

  it("isn't a hand strike, so Body Arsenal doesn't fit it", () => {
    const { state, engine } = chosen(both(laika, (s) => give(s, "Alice", "Body Arsenal")), STRIKE);
    expect(offered(engine, "play:Body Arsenal")).toBe(false);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("NEGATIVE SPACE: not when only hand strikes can be used (Immortal Grapple)", () => {
    const { state, engine } = intoCombat(laika);
    drive(engine, inWindow(engine, "Alice", EARLY));
    combat(state)!.handStrikesOnly = true;
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, STRIKE)).toBe(false);
  });
});

describe("the step after strikes are chosen", () => {
  /** Who's asked in it, in V1's combat with M. */
  const asks = (tweak: Tweak): string[] => {
    const { state, engine } = intoCombat(tweak);
    const seats = new Set<string>();
    drive(engine, () => {
      const dp = engine.decision();
      if (dp?.window === LATE) seats.add(dp.seat);
      return combatOver(state)();
    });
    return [...seats];
  };

  it("asks a Methuselah whose hand or library could hold a card for it", () => {
    expect(asks(() => {})).toEqual([]);
    expect(asks((s) => give(s, "Alice", "Horrid Form"))).toEqual([]);
    // V1 has no Protean: what the deck holds decides, not what fits now.
    expect(asks((s) => give(s, "Alice", "Wolf Claws"))).toEqual(["Alice"]);
    expect(asks((s) => void seat(s, "Bob").library.push({ id: "b-l0", name: "Body Arsenal" }))).toEqual(["Bob"]);
    expect(asks((s) => give(s, "Carol", "Rötschreck"))).toEqual(["Carol"]);
  });

  it("asks for a vampire's ability only when it can be used, which is public", () => {
    expect(asks(dressed(VIC, [], "Lambach (G2)"))).toEqual(["Alice"]);
    const { state, engine } = intoCombat(dressed(VIC, [], "Lambach (G2)"));
    must(state, "V1").blood = 0;
    drive(engine, () => {
      expect(engine.decision()?.window).not.toBe(LATE);
      return combatOver(state)();
    });
  });

  it("asks Alice again after Bob uses an ability in it (p. 8)", () => {
    const { state, engine } = intoCombat(both(asked, (s) => asVampire(s, "M", "Lambach (G2)")));
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    pick(engine, "pass");
    expect(inWindow(engine, "Bob", LATE)()).toBe(true);
    pick(engine, "ability:Lambach (G2):M:aggravated");
    expect(inWindow(engine, "Alice", LATE)()).toBe(true);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[2, true]]);
  });

  it("leaves everybody in the steps after it", () => {
    // Only Alice is asked in this step, and the later steps used to copy
    // their order from it.
    const { state, engine } = intoCombat(dressed({ pro: "basic" }, ["Wolf Claws"]));
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    expect(combat(state)!.cycle.order).toEqual(["Alice"]);
    drive(engine, () => combat(state)?.step === "endOfRound");
    expect(combat(state)!.cycle.order).toEqual(["Alice", "Bob", "Carol"]);
  });
});
