/**
 * Bundle D, wave D8: Stutter-Step (101889), and the equipment bar on cards
 * that strike with a weapon (docs/brujah-camarilla-design.md §13.8 defect
 * 11, §14.3).
 *
 * "[cel] Strike: dodge. [CEL] Strike: hand strike and dodge. Only usable if
 * both strike: hand strike and strike: dodges could be chosen
 * (individually). Only usable at close range. Not usable as an additional
 * strike, and this vampire cannot use any additional strikes this round."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import {
  attach, blood, combat, combatOver, drive, give, hurt, ids, intoCombat, must, offered, pick,
  strikeTime, taken, can,
} from "./block-combat.ts";

const STEP = "Stutter-Step";
const SUP = `play:${STEP}:superior`;
const BAS = `play:${STEP}:basic`;
const CLEAVER = "Meat Cleaver";

/** V1 has superior Celerity and a Stutter-Step. */
const stepper = (s: GameState): void => {
  must(s, "V1").disciplines = { cel: "superior" };
  give(s, "Alice", STEP);
};
/** V1 plays Stutter-Step at superior against whatever M does. */
function exchange(tweak: (s: GameState) => void, bobStrike = "strike:hand", prefer: string[] = []) {
  const g = intoCombat((s) => {
    stepper(s);
    tweak(s);
  });
  drive(g.engine, strikeTime(g.engine, "Alice"), prefer);
  pick(g.engine, SUP);
  drive(g.engine, strikeTime(g.engine, "Bob"), prefer);
  pick(g.engine, bobStrike);
  drive(g.engine, combatOver(g.state), prefer);
  return g;
}

describe("Stutter-Step [CEL]: one strike, both a hand strike and a dodge", () => {
  it("dodges the opponent's hand strike and inflicts strength damage", () => {
    const { state } = exchange((s) => void (must(s, "V1").strength = 2));
    expect(taken(state, "V1")).toEqual([]);
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("dodges a first strike, and still inflicts in normal resolution [ANK 20180913-1]", () => {
    // Granted on the frame, as Haymaker grants it.
    const { state, engine } = intoCombat(stepper);
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.firstStrikeRound = { acting: false, opposing: true };
    pick(engine, SUP);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([]);
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("inflicts nothing against a combat-ends strike", () => {
    const { state } = exchange((s) => {
      must(s, "M").disciplines = { pre: "basic" };
      give(s, "Bob", "Majesty");
    }, "play:Majesty");
    expect(taken(state, "M")).toEqual([]);
    expect(taken(state, "V1")).toEqual([]);
  });

  it("doesn't dodge an undodgeable strike: both take damage", () => {
    const { state } = exchange((s) => {
      must(s, "M").disciplines = { ani: "basic" };
      must(s, "M").sect = "anarch";
      give(s, "Bob", "Dust Up");
    }, "play:Dust Up");
    expect(taken(state, "V1")).toEqual([[2, false]]);
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("is dodged by a plain dodge, and by another Stutter-Step", () => {
    const cel = (card: string) => (s: GameState) => {
      must(s, "M").disciplines = { cel: "superior" };
      give(s, "Bob", card);
    };
    for (const [card, strike] of [["Side Strike", "play:Side Strike:basic"], [STEP, SUP]] as const) {
      const { state } = exchange(cel(card), strike);
      expect(taken(state, "M")).toEqual([]);
      expect(taken(state, "V1")).toEqual([]);
    }
  });

  it("is aggravated with Wolf Claws, and Forearm Block prevents 2 of it", () => {
    const claws = exchange((s) => {
      must(s, "V1").disciplines = { cel: "superior", pro: "basic" };
      give(s, "Alice", "Wolf Claws");
    }, "strike:hand", ["play:Wolf Claws:basic"]);
    expect(taken(claws.state, "M")).toEqual([[1, true]]);

    const block = exchange((s) => {
      must(s, "V1").strength = 3;
      give(s, "Bob", "Forearm Block");
    }, "play:Forearm Block");
    expect(taken(block.state, "M")).toEqual([[3, false]]);
    expect(blood(block.state, "M")).toBe(6);
  });

  it("lets Rötschreck answer its aggravated damage; a plain dodge doesn't", () => {
    const asked = (mode: string): boolean => {
      const { state, engine } = intoCombat((s) => {
        must(s, "V1").disciplines = { cel: "superior", pro: "basic" };
        give(s, "Alice", STEP, "Wolf Claws");
        give(s, "Bob", "Rötschreck");
      });
      drive(engine, strikeTime(engine, "Alice"), ["play:Wolf Claws:basic"]);
      expect(combat(state)!.handStrikesAggravated.acting).toBe(true);
      pick(engine, mode);
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "play:Rötschreck");
        return combatOver(state)();
      });
      return seen;
    };
    expect(asked(SUP)).toBe(true);
    expect(asked(BAS)).toBe(false);
  });

  it("still inflicts under Blood Fury, which stops weapon strikes", () => {
    const { state } = exchange((s) => {
      must(s, "M").disciplines = { tha: "basic" };
      give(s, "Bob", "Blood Fury");
    }, "play:Blood Fury");
    expect(taken(state, "M")).toEqual([[1, false]]);
    expect(taken(state, "V1")).toEqual([]);
  });
});

describe("Stutter-Step: when each mode is offered", () => {
  it("both modes at close range; only [cel] at long range", () => {
    const { state, engine } = intoCombat(stepper);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, SUP)).toBe(true);
    expect(offered(engine, BAS)).toBe(true);
    combat(state)!.range = "long";
    expect(offered(engine, SUP)).toBe(false);
    expect(offered(engine, BAS)).toBe(true);
  });

  it("[CEL] needs superior Celerity", () => {
    const { engine } = intoCombat((s) => {
      stepper(s);
      must(s, "V1").disciplines = { cel: "basic" };
    });
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, SUP)).toBe(false);
    expect(offered(engine, BAS)).toBe(true);
  });

  it("neither under Immortal Grapple [LSJ 20010919]", () => {
    const { engine } = intoCombat((s) => {
      stepper(s);
      must(s, "M").disciplines = { pot: "basic" };
      give(s, "Bob", "Immortal Grapple");
    });
    drive(engine, strikeTime(engine, "Alice"), ["play:Immortal Grapple"]);
    expect(ids(engine)).toEqual(["strike:hand"]);
  });

  it("neither after Haymaker, nor after a gun's maneuver", () => {
    const hay = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      give(s, "Alice", STEP, "Haymaker");
    });
    drive(hay.engine, strikeTime(hay.engine, "Alice"), ["play:Haymaker"]);
    expect(ids(hay.engine)).toEqual(["strike:hand"]);

    const gun = intoCombat((s) => {
      stepper(s);
      attach(s, "V1", "gun", ".44 Magnum");
    });
    drive(gun.engine, () => offered(gun.engine, "ability:.44 Magnum:gun:maneuver"));
    pick(gun.engine, "ability:.44 Magnum:gun:maneuver");
    drive(gun.engine, strikeTime(gun.engine, "Alice"));
    expect(offered(gun.engine, "ability:.44 Magnum:gun:strike")).toBe(true);
    // At close range again, so that the range isn't what refuses it.
    combat(gun.state)!.range = "close";
    expect(offered(gun.engine, `play:${STEP}`)).toBe(false);
  });

  it("only [cel] as an additional strike, and [cel] leaves additional strikes alone", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      give(s, "Alice", STEP, STEP, "Blur");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Blur:superior");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, BAS);
    expect(combat(state)!.additionalStrikes.acting).toBe(2);
    drive(engine, () => combat(state)!.strikeRound === "additional" && strikeTime(engine, "Alice")());
    expect(combat(state)!.range).toBe("close");
    expect(offered(engine, BAS)).toBe(true);
    expect(offered(engine, SUP)).toBe(false);
  });
});

describe("Stutter-Step [CEL]: no additional strikes this round", () => {
  it("loses the strikes Blur gave before it", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      give(s, "Alice", STEP, "Blur");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Blur:superior");
    drive(engine, strikeTime(engine, "Alice"));
    expect(combat(state)!.additionalStrikes.acting).toBe(2);
    pick(engine, SUP);
    drive(engine, () => combat(state)?.noAdditionalStrikes?.acting === true);
    expect(combat(state)!.additionalStrikes).toEqual({ acting: 0, opposing: 0 });
    let extra = false;
    drive(engine, () => {
      extra ||= combat(state)?.strikeRound === "additional";
      return combatOver(state)();
    });
    expect(extra).toBe(false);
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("bars Blur and Acrobatics that round, not the next, and not the opponent's", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      must(s, "M").disciplines = { cel: "superior" };
      give(s, "Alice", STEP, "Blur", "Acrobatics", "Flash");
      give(s, "Bob", "Blur");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, SUP);
    drive(engine, strikeTime(engine, "Bob"));
    expect(offered(engine, "play:Blur")).toBe(true);
    pick(engine, "play:Blur:basic");
    // Ask the gate itself: with the strike slot open again, the bar is what
    // refuses them, and a card with no additional strike is still offered.
    drive(engine, strikeTime(engine, "Bob"));
    const cf = combat(state)!;
    const mine = cf.strikes.acting;
    cf.strikes.acting = null;
    expect(strikeTime(engine, "Alice")()).toBe(true);
    expect(offered(engine, "play:Blur")).toBe(false);
    expect(offered(engine, "play:Acrobatics")).toBe(false);
    expect(offered(engine, "strike:hand")).toBe(true);
    cf.strikes.acting = mine;
    // Bob alone strikes in the additional round.
    const strikers: string[] = [];
    drive(engine, () => {
      const dp = engine.decision();
      if (combat(state)?.strikeRound === "additional" && dp?.window === "combat.chooseStrike") {
        strikers.push(dp.seat);
      }
      return combat(state)?.step === "press" && offered(engine, "play:Flash");
    });
    expect(new Set(strikers)).toEqual(new Set(["Bob"]));
    pick(engine, "play:Flash");
    drive(engine, () => combat(state)?.round === 2 && strikeTime(engine, "Alice")());
    expect(offered(engine, "play:Blur")).toBe(true);
    expect(offered(engine, "play:Acrobatics:superior")).toBe(true);
  });

  it("has none of its effects if it's canceled as it's played", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      give(s, "Alice", STEP, "Blur");
      give(s, "Bob", "Direct Intervention");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, SUP);
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    drive(engine, strikeTime(engine, "Alice"));
    expect(combat(state)!.noAdditionalStrikes?.acting ?? false).toBe(false);
    expect(offered(engine, "play:Blur")).toBe(true);
    drive(engine, hurt(state, "V1")); // no dodge either
  });
});

describe("a card's weapon strike asks whether the minion can use equipment (defect 11)", () => {
  /** V1's options at its strike, with Terror Frenzy [ani] on it or not. */
  const plays = (card: string, disciplines: Record<string, "basic">, weapon: string, frenzy: boolean) => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = disciplines;
      attach(s, "V1", "wpn", weapon);
      give(s, "Alice", card);
      if (frenzy) {
        must(s, "M").disciplines = { ani: "basic" };
        give(s, "Bob", "Terror Frenzy");
      }
    });
    drive(engine, strikeTime(engine, "Alice"), ["play:Terror Frenzy:basic"]);
    expect(combat(state)!.restrict.acting.equipment).toBe(frenzy);
    return ids(engine).filter((x) => x.startsWith(`play:${card}`));
  };

  for (const [card, disc, weapon] of [
    ["Undead Strength", { pot: "basic" }, CLEAVER],
    ["Brute Force", { pot: "basic" }, CLEAVER],
    ["Projectile", { cel: "basic" }, ".44 Magnum"],
  ] as const) {
    it(`${card}: the weapon only without Terror Frenzy, its own strike always`, () => {
      const free = plays(card, disc, weapon, false);
      expect(free).toHaveLength(2);
      expect(free.filter((x) => x.includes(":wpn"))).toHaveLength(1);
      const barred = plays(card, disc, weapon, true);
      expect(barred).toHaveLength(1);
      expect(barred[0]).not.toContain(":wpn");
    });
  }
});
