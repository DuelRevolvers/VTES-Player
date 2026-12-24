/**
 * Bundle G, wave G6: strikes that a card gives each round
 * (docs/lasombra-design.md §1, §8.6).
 *
 * Antón de Concepción (G4, 200114), Aurora Van Brande, Paladin (G2, 200150),
 * Luca Italicus (G4, 200867), Lord Leopold Valdemar (G5, 201517), and
 * Tinglestripe (101985). Then the two shared rules the wave corrected: Aid
 * from Bats's superior maneuver, and "for additional strikes, any strike can
 * be chosen, even if a maneuver of a strike card or a weapon has been used"
 * (p. 30).
 *
 * Alice's V1 acts and Bob's M blocks. Both have 7 blood and strength 1.
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import { makeAlly } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, combat, combatOver, drive, events, give, ids, must, offered, pick, seat, stock,
  strikeTime, taken,
} from "./block-combat.ts";

const BATS = "Aid from Bats";
const TING = "Tinglestripe";
const ARMS = "Arms of the Abyss";
const AURORA = "Aurora Van Brande, Paladin (G2)";
const LUCA = "Luca Italicus (G4)";
const LEO = "Lord Leopold Valdemar (G5)";
type Tweak = (s: GameState) => void;

const having = (engine: VtesEngine, part: string): string[] => ids(engine).filter((i) => i.includes(part));
const levels = (engine: VtesEngine, card: string): string[] =>
  having(engine, `play:${card}:`).map((i) => i.split(":")[2]!);
const own = (name: string): string => `ability:${name}:V1:strike`;

/** V1 bleeds with `cards` in Alice's hand, and `blocker` blocks. V1 has a
 *  press for each round, so the fight can go on. */
function fight(tweak: Tweak, disc: MinionState["disciplines"] = {}, cards: string[] = [], blocker = "M") {
  const r = board((s) => {
    must(s, "V1").disciplines = disc;
    give(s, "Alice", ...cards);
    for (const who of ["Alice", "Bob", "Carol"]) stock(s, who, 8, "Vessel");
    tweak(s);
  });
  pick(r.engine, "bleed:V1");
  drive(r.engine, () => combat(r.state) !== undefined, [`block:${blocker}`]);
  return r;
}
const pressing: Tweak = (s) => attach(s, "V1", "pr", "Vessel", { statics: { pressPerCombat: 3 } });
const toRange = (engine: VtesEngine, state: GameState): void =>
  drive(engine, () => combat(state)?.step === "range" && engine.decision()?.seat === "Alice");
function atStrike(engine: VtesEngine, state: GameState, range: "close" | "long" = "close"): void {
  drive(engine, strikeTime(engine, "Alice"));
  combat(state)!.range = range;
}
/** On to Alice's strike in round `n`, striking by hand on the way. */
const roundOf = (engine: VtesEngine, state: GameState, n: number): void =>
  drive(engine, () => combat(state)!.round === n && strikeTime(engine, "Alice")(), ["press:continue"]);
function play(state: GameState, engine: VtesEngine, id: string): void {
  pick(engine, id);
  drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
}
const steals = (state: GameState, minion: string): number =>
  events(state, "BloodGained").filter((e) => e.minion === minion).reduce((n, e) => n + e.amount, 0);

// ---------------------------------------------------------------------------
// Aid from Bats: "As above" repeats the maneuver
// ---------------------------------------------------------------------------

describe("Aid from Bats (100029): the superior has the maneuver too", () => {
  it("[ANI] is played to maneuver, commits its strike, and still gives the press", () => {
    const { state, engine } = fight(() => {}, { ani: "superior" }, [BATS]);
    toRange(engine, state);
    expect(levels(engine, BATS)).toEqual(["basic", "superior"]);
    play(state, engine, `play:${BATS}:superior`);
    expect(combat(state)!.range).toBe("long");
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toEqual(["strike:card"]);
    pick(engine, "strike:card");
    drive(engine, () => offered(engine, "press:continue"));
    expect(engine.decision()?.seat).toBe("Alice");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
    expect(taken(state, "V1")).toEqual([]);
  });

  it("NEGATIVE: [ani] gives the maneuver and no press", () => {
    const { state, engine } = fight(() => {}, { ani: "basic" }, [BATS]);
    toRange(engine, state);
    expect(levels(engine, BATS)).toEqual(["basic"]);
    play(state, engine, `play:${BATS}:basic`);
    let pressed = false;
    drive(engine, () => {
      pressed ||= offered(engine, "press:");
      return combatOver(state)();
    }, ["strike:card"]);
    expect(pressed).toBe(false);
    expect(taken(state, "M")).toEqual([[1, false]]);
  });
});

// ---------------------------------------------------------------------------
// Antón de Concepción
// ---------------------------------------------------------------------------

describe("Antón de Concepción (200114)", () => {
  const anton: Tweak = (s) => {
    asVampire(s, "V1", "Antón de Concepción (G4)");
    pressing(s);
  };

  it("has 1 optional maneuver in the first round", () => {
    const { state, engine } = fight(anton);
    toRange(engine, state);
    expect(ids(engine).sort()).toEqual(["maneuver:credit", "pass"]);
    pick(engine, "maneuver:credit");
    expect(combat(state)!.range).toBe("long");
  });

  it("NEGATIVE: unused, it's gone in round 2; without him there's none at all", () => {
    const { state, engine } = fight(anton);
    roundOf(engine, state, 1);
    drive(engine, () => combat(state)!.round === 2, ["press:continue"]);
    toRange(engine, state);
    expect(ids(engine)).toEqual(["pass"]);

    const plain = fight(pressing);
    toRange(plain.engine, plain.state);
    expect(ids(plain.engine)).toEqual(["pass"]);
  });
});

// ---------------------------------------------------------------------------
// Aurora, Luca
// ---------------------------------------------------------------------------

describe("Aurora Van Brande, Paladin (200150)", () => {
  const aurora: Tweak = (s) => {
    asVampire(s, "V1", AURORA);
    must(s, "V1").strength = 3;
  };

  it("strikes for 1R at either range, whatever her strength", () => {
    for (const range of ["close", "long"] as const) {
      const { state, engine } = fight(aurora);
      atStrike(engine, state, range);
      expect(having(engine, own(AURORA)), range).toHaveLength(1);
      pick(engine, own(AURORA));
      drive(engine, combatOver(state));
      expect(taken(state, "M"), range).toEqual([[1, false]]);
    }
  });

  it("is there for an additional strike too, and again after she has used it", () => {
    const { state, engine } = fight(aurora, { cel: "superior" }, ["Blur"]);
    atStrike(engine, state);
    play(state, engine, "play:Blur:");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, own(AURORA));
    drive(engine, () => combat(state)?.strikeRound === "additional" && strikeTime(engine, "Alice")());
    expect(having(engine, own(AURORA))).toHaveLength(1);
    pick(engine, own(AURORA));
    drive(engine, () => events(state, "DamageInflicted").filter((e) => e.minion === "M").length === 2);
    expect(taken(state, "M")).toEqual([[1, false], [1, false]]);
  });

  it("NEGATIVE: not while only hand strikes are allowed", () => {
    const { state, engine } = fight(aurora, { pot: "superior" }, ["Immortal Grapple"]);
    drive(engine, () => offered(engine, "play:Immortal Grapple:"));
    play(state, engine, "play:Immortal Grapple:");
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(having(engine, AURORA)).toEqual([]);
  });
});

describe("Luca Italicus (200867)", () => {
  const luca: Tweak = (s) => {
    asVampire(s, "V1", LUCA);
    must(s, "M").blood = 8;
    pressing(s);
  };

  it("strikes for 2R from round 2 on, and again in round 3", () => {
    const { state, engine } = fight(luca);
    roundOf(engine, state, 1);
    // "each round of combat AFTER THE FIRST"
    expect(having(engine, LUCA)).toEqual([]);
    roundOf(engine, state, 2);
    expect(having(engine, own(LUCA))).toHaveLength(1);
    pick(engine, own(LUCA));
    roundOf(engine, state, 3);
    expect(having(engine, own(LUCA))).toHaveLength(1);
    expect(taken(state, "M")).toEqual([[1, false], [2, false]]);
  });

  it("NEGATIVE: once each round, so not for an additional strike in the same one", () => {
    const { state, engine } = fight(luca, { cel: "superior" }, ["Blur"]);
    roundOf(engine, state, 2);
    expect(having(engine, own(LUCA))).toHaveLength(1);
    play(state, engine, "play:Blur:");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, own(LUCA));
    drive(engine, () => combat(state)?.strikeRound === "additional" && strikeTime(engine, "Alice")());
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(having(engine, LUCA)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Lord Leopold Valdemar
// ---------------------------------------------------------------------------

describe("Lord Leopold Valdemar (201517)", () => {
  const leo = (mine: number, theirs: number): Tweak => (s) => {
    asVampire(s, "V1", LEO);
    must(s, "V1").blood = mine;
    must(s, "M").blood = theirs;
  };
  function strike(tweak: Tweak, range: "close" | "long" = "long", blocker = "M") {
    const r = fight(tweak, {}, [], blocker);
    atStrike(r.engine, r.state, range);
    expect(having(r.engine, own(LEO))).toHaveLength(1);
    pick(r.engine, own(LEO));
    return r;
  }

  it("steals 2 blood, ranged, and deals no damage", () => {
    const { state, engine } = strike(leo(3, 7));
    drive(engine, combatOver(state));
    expect([blood(state, "V1"), blood(state, "M")]).toEqual([5, 5]);
    expect(taken(state, "M")).toEqual([]);
  });

  it("takes 1 from a minion with 1, and at full capacity the excess drains", () => {
    const poor = strike(leo(3, 1));
    drive(poor.engine, combatOver(poor.state));
    expect([blood(poor.state, "V1"), blood(poor.state, "M")]).toEqual([4, 0]);

    const full = strike(leo(8, 7));
    drive(full.engine, combatOver(full.state));
    expect([blood(full.state, "V1"), blood(full.state, "M")]).toEqual([8, 5]);
  });

  it("steals an ally's life as blood, and the ally with none left burns", () => {
    const { state, engine } = strike(
      (s) => {
        leo(3, 7)(s);
        seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2));
      },
      "long",
      "AL",
    );
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(5);
    expect(seat(state, "Bob").minions.map((m) => m.id)).not.toContain("AL");
  });

  it("NEGATIVE: a dodge stops it (p. 33), and preventing damage doesn't", () => {
    const dodged = fight(
      (s) => {
        leo(3, 7)(s);
        must(s, "M").disciplines = { obt: "basic" };
        give(s, "Bob", ARMS);
      },
    );
    atStrike(dodged.engine, dodged.state);
    pick(dodged.engine, own(LEO));
    drive(dodged.engine, combatOver(dodged.state), [`play:${ARMS}:basic`]);
    expect(events(dodged.state, "CardPlayed").map((e) => e.name)).toContain(ARMS);
    expect([blood(dodged.state, "V1"), blood(dodged.state, "M")]).toEqual([3, 7]);

    const armored = strike(leo(3, 7));
    combat(armored.state)!.preventCredits.opposing = 2;
    drive(armored.engine, combatOver(armored.state), ["prevent:"]);
    expect([blood(armored.state, "V1"), blood(armored.state, "M")]).toEqual([5, 5]);
  });

  it("two steals move at once (p. 51): a full vampire that loses blood has room for what it takes", () => {
    const { state, engine } = fight((s) => {
      leo(8, 8)(s);
      must(s, "M").disciplines = { tha: "superior" };
      give(s, "Bob", "Theft of Vitae");
    });
    atStrike(engine, state);
    pick(engine, own(LEO));
    drive(engine, combatOver(state), ["play:Theft of Vitae:superior"]);
    expect(events(state, "CardPlayed").map((e) => e.name)).toContain("Theft of Vitae");
    expect([steals(state, "V1"), steals(state, "M")]).toEqual([2, 2]);
    expect([blood(state, "V1"), blood(state, "M")]).toEqual([8, 8]);
  });
});

// ---------------------------------------------------------------------------
// Tinglestripe
// ---------------------------------------------------------------------------

describe("Tinglestripe (101985)", () => {
  const weapon = (superior: boolean): Tweak => (s) =>
    attach(s, "V1", "t", TING, { statics: superior ? { superiorVersion: true } : {} });
  const strikes = (engine: VtesEngine): string[] => having(engine, `ability:${TING}:t:strike`);

  /** What V1 may equip it as, from Alice's hand. */
  const equips = (disc: MinionState["disciplines"]) => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = disc;
      give(s, "Alice", TING);
      stock(s, "Alice", 6, "Vessel");
    });
    return { state, engine, offered: levels(engine, TING) };
  };

  it("is equipped at a level, which is the version its bearer has", () => {
    expect(equips({ myt: "basic" }).offered).toEqual(["basic"]);
    const { state, engine, offered: both } = equips({ myt: "superior" });
    expect(both).toEqual(["basic", "superior"]);
    pick(engine, `play:${TING}:superior`);
    drive(engine, () => must(state, "V1").attached.some((p) => p.card.name === TING));
    expect(must(state, "V1").attached.find((p) => p.card.name === TING)!.statics.superiorVersion).toBe(true);
  });

  it("NEGATIVE: it can't be equipped without Mytherceria", () => {
    expect(equips({}).offered).toEqual([]);
    expect(equips({ dom: "superior" }).offered).toEqual([]);
  });

  it("[myt] strikes for 2R, with no maneuver", () => {
    const { state, engine } = fight(weapon(false), { myt: "basic" });
    toRange(engine, state);
    expect(ids(engine)).toEqual(["pass"]);
    atStrike(engine, state, "long");
    expect(strikes(engine)).toEqual([`ability:${TING}:t:strike`]);
    pick(engine, `ability:${TING}:t:strike`);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("[MYT] strikes for 2R or for 1R", () => {
    for (const [end, damage] of [["strike", 2], ["strike:superior", 1]] as const) {
      const { state, engine } = fight(weapon(true), { myt: "superior" });
      atStrike(engine, state);
      expect(strikes(engine)).toEqual([`ability:${TING}:t:strike`, `ability:${TING}:t:strike:superior`]);
      // The 2R strike is listed first, so its id finds it.
      pick(engine, `ability:${TING}:t:${end}`);
      drive(engine, combatOver(state));
      expect(taken(state, "M"), end).toEqual([[damage, false]]);
    }
  });

  it("[MYT] its maneuver commits to the 1R strike, once each combat", () => {
    const { state, engine } = fight((s) => {
      weapon(true)(s);
      pressing(s);
    }, { myt: "superior" });
    toRange(engine, state);
    pick(engine, `ability:${TING}:t:maneuver`);
    expect(combat(state)!.range).toBe("long");
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toEqual([`ability:${TING}:t:strike:superior`]);
    pick(engine, `ability:${TING}:t:strike:superior`);
    drive(engine, () => combat(state)!.round === 2, ["press:continue"]);
    expect(taken(state, "M")).toEqual([[1, false]]);
    toRange(engine, state);
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("NEGATIVE: one use each round, across both strikes; the additional strike is chosen freely (p. 30)", () => {
    for (const maneuver of [false, true]) {
      const { state, engine } = fight(weapon(true), { myt: "superior" });
      if (maneuver) {
        toRange(engine, state);
        pick(engine, `ability:${TING}:t:maneuver`);
      }
      drive(engine, strikeTime(engine, "Alice"));
      combat(state)!.additionalStrikes.acting = 1;
      pick(engine, `ability:${TING}:t:strike`);
      drive(engine, () => combat(state)?.strikeRound === "additional" && strikeTime(engine, "Alice")());
      expect(strikes(engine), String(maneuver)).toEqual([]);
      expect(offered(engine, "strike:hand"), String(maneuver)).toBe(true);
    }
  });

  it("NEGATIVE: no maneuver when its strike has been used or can't be [LSJ 20021028]", () => {
    const { state, engine } = fight(weapon(true), { myt: "superior" });
    toRange(engine, state);
    expect(offered(engine, `ability:${TING}:t:maneuver`)).toBe(true);
    combat(state)!.usedThisRound.push("t");
    expect(ids(engine)).toEqual(["pass"]);
    drive(engine, strikeTime(engine, "Alice"));
    expect(strikes(engine)).toEqual([]);
  });

  it("a later bearer without Mytherceria has the version it was equipped as (p. 22)", () => {
    // Moved by an effect: "requires a Discipline" is asked only when equipping.
    for (const superior of [false, true]) {
      const { state, engine } = fight(weapon(superior), {});
      atStrike(engine, state);
      expect(strikes(engine)).toHaveLength(superior ? 2 : 1);
    }
  });
});

// ---------------------------------------------------------------------------
// The commitment is to the initial strike only (p. 30)
// ---------------------------------------------------------------------------

describe("a weapon's maneuver commits the initial strike, not the additional ones (p. 30)", () => {
  it(".44 Magnum: only its strike at first, then any strike", () => {
    const { state, engine } = fight((s) => attach(s, "V1", "gun", ".44 Magnum"));
    toRange(engine, state);
    pick(engine, "ability:.44 Magnum:gun:maneuver");
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "strike:hand")).toBe(false);
    combat(state)!.additionalStrikes.acting = 1;
    pick(engine, "ability:.44 Magnum:gun:strike");
    drive(engine, () => combat(state)?.strikeRound === "additional" && strikeTime(engine, "Alice")());
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, "ability:.44 Magnum:gun:strike")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// "Only once each round/combat" counts a use through a strike card
// ---------------------------------------------------------------------------

describe("a weapon with a limit is used up by a card that strikes with it", () => {
  /** The weapon variants of `card` on offer. */
  const withWeapon = (engine: VtesEngine, card: string, weapon: string): string[] =>
    having(engine, `play:${card}:`).filter((i) => i.split(":").includes(weapon));

  it("Projectile uses either strike of Tinglestripe, once each round", () => {
    const { state, engine } = fight(
      (s) => attach(s, "V1", "t", TING, { statics: { superiorVersion: true } }),
      { cel: "basic" },
      ["Projectile", "Projectile"],
    );
    atStrike(engine, state, "long");
    // Each strike, from each of the two copies.
    const weapon = withWeapon(engine, "Projectile", "t");
    expect(weapon).toHaveLength(4);
    const smaller = weapon.filter((i) => i.split(":").includes("superior"));
    expect(smaller).toHaveLength(2);
    combat(state)!.additionalStrikes.acting = 1;
    play(state, engine, smaller[0]!);
    drive(engine, () => combat(state)?.strikeRound === "additional" && strikeTime(engine, "Alice")());
    expect(taken(state, "M")).toEqual([[1, false]]);
    // The second Projectile has its own 1R strike, and not the weapon.
    expect(having(engine, "play:Projectile:")).toHaveLength(1);
    expect(withWeapon(engine, "Projectile", "t")).toEqual([]);
    expect(having(engine, `ability:${TING}:t:strike`)).toEqual([]);
  });

  it("Anticipation uses the Gas-Powered Chainsaw, once each combat", () => {
    const { state, engine } = fight(
      (s) => {
        attach(s, "V1", "saw", "Gas-Powered Chainsaw");
        must(s, "V1").clan = "Salubri";
        must(s, "M").blood = 8;
        pressing(s);
      },
      { aus: "basic" },
      ["Anticipation", "Anticipation"],
    );
    atStrike(engine, state);
    const [first] = withWeapon(engine, "Anticipation", "saw");
    expect(first).toBeDefined();
    play(state, engine, first!);
    drive(engine, () => combat(state)!.round === 2, ["press:continue"]);
    expect(taken(state, "M")).toEqual([[5, false]]);
    drive(engine, strikeTime(engine, "Alice"));
    expect(having(engine, "play:Anticipation:")).toHaveLength(1);
    expect(withWeapon(engine, "Anticipation", "saw")).toEqual([]);
    expect(offered(engine, "ability:Gas-Powered Chainsaw:saw:strike")).toBe(false);
  });
});
