/**
 * Bundle E, wave E5 (docs/tzimisce-design.md §1 and §8.6): marks left on the
 * opponent.
 *
 * Bonecraft (100238), Fleshcraft (100750), Dr. Morrow (200381), Violet
 * Tremain (201449), and Sascha Vykos (201244).
 *
 * In combat, Alice's V1 bleeds and Bob's M blocks, with 7 blood of 8 and
 * 1 strength each.
 */

import { describe, expect, it } from "vitest";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { capacityOf, currentStealth, handSizeOf } from "../../src/engine/index.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, events, give, ids, intoCombat, must, offered, pick,
  seat, stock, strikeTime, taken,
} from "./block-combat.ts";

const VIC = { vic: "superior" } as const;
type Tweak = (s: GameState) => void;

const on = (state: GameState, minion: string, name: string): boolean =>
  must(state, minion).attached.some((p) => p.card.name === name);
const ash = (state: GameState, who: string): string[] => (seat(state, who).ashHeap ?? []).map((c) => c.name);
/** What `minion`'s action has now. */
const stealthNow = (state: GameState): number => {
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action");
  return currentStealth(state, af.actionId);
};

/** Alice's V1 or Bob's M holds one craft card, and both strike in the first
 *  round: the holder with the card, the other by hand. */
function craft(
  holder: "V1" | "M",
  name: string,
  mode: "basic" | "superior",
  tweak: Tweak = () => {},
  other = "strike:hand",
): { state: GameState; engine: VtesEngine } {
  const mine = holder === "V1" ? "Alice" : "Bob";
  const theirs = holder === "V1" ? "Bob" : "Alice";
  const r = intoCombat((s) => {
    must(s, holder).disciplines = { ...VIC };
    give(s, mine, name);
    tweak(s);
  });
  const play = () => {
    drive(r.engine, strikeTime(r.engine, mine));
    pick(r.engine, `play:${name}:${mode}`);
  };
  const answer = () => {
    drive(r.engine, strikeTime(r.engine, theirs));
    pick(r.engine, other);
  };
  if (holder === "V1") {
    play();
    answer();
  } else {
    answer();
    play();
  }
  return r;
}

describe.each([
  ["V1", "M"],
  ["M", "V1"],
] as const)("Bonecraft (100238), played by %s on %s", (holder, victim) => {
  const bone = (mode: "basic" | "superior", tweak: Tweak = () => {}, other?: string) =>
    craft(holder, "Bonecraft", mode, tweak, other);

  it("deals 1 damage, and the victim's blow in the same step has full strength", () => {
    const { state, engine } = bone("superior", (s) => {
      must(s, victim).strength = 3;
    });
    drive(engine, combatOver(state));
    expect(taken(state, victim)).toEqual([[1, false]]);
    expect(taken(state, holder)).toEqual([[3, false]]);
    expect(on(state, victim, "Bonecraft")).toBe(true);
    // Bonecraft's own blood, and the 3 damage.
    expect(blood(state, holder)).toBe(7 - 1 - 3);
  });

  it("weakens an additional strike in the same round, by 1 or 2", () => {
    for (const [mode, left] of [["basic", 2], ["superior", 1]] as const) {
      const { state, engine } = bone(mode, (s) => {
        must(s, victim).strength = 3;
      });
      drive(engine, () => combat(state)?.step === "damageResolution");
      combat(state)!.additionalStrikes[victim === "V1" ? "acting" : "opposing"] = 1;
      drive(engine, combatOver(state));
      expect(taken(state, holder)).toEqual([[3, false], [left, false]]);
    }
  });

  it("lets the answering strike of a first-strike pair have full strength", () => {
    const { state, engine } = bone("superior", (s) => {
      must(s, victim).strength = 3;
      attach(s, holder, "fast", "Blood Doll", { statics: { firstStrike: true } });
    });
    drive(engine, combatOver(state));
    expect(taken(state, holder)).toEqual([[3, false]]);
    // The holder's damage landed first.
    const order = events(state, "DamageInflicted").map((e) => e.minion);
    expect(order).toEqual([victim, holder]);
  });

  it("stays when its damage is prevented, and not when the strike is dodged [LSJ 19990106-2]", () => {
    const who = victim === "V1" ? "Alice" : "Bob";
    const soaked = bone("basic", (s) => {
      must(s, victim).disciplines = { for: "basic" };
      give(s, who, "Soak");
    });
    drive(soaked.engine, can(soaked.engine, "play:Soak"));
    pick(soaked.engine, "play:Soak");
    drive(soaked.engine, combatOver(soaked.state));
    expect(events(soaked.state, "DamagePrevented").map((e) => e.minion)).toEqual([victim]);
    expect(on(soaked.state, victim, "Bonecraft")).toBe(true);

    const dodged = bone(
      "basic",
      (s) => {
        must(s, victim).disciplines = { ani: "basic" };
        give(s, who, "Voracious Vermin");
      },
      "play:Voracious Vermin:basic",
    );
    drive(dodged.engine, combatOver(dodged.state));
    expect(taken(dodged.state, victim)).toEqual([]);
    expect(on(dodged.state, victim, "Bonecraft")).toBe(false);
    expect(ash(dodged.state, holder === "V1" ? "Alice" : "Bob")).toContain("Bonecraft");
  });

  it("does nothing at long range", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, holder).disciplines = { ...VIC };
      give(s, holder === "V1" ? "Alice" : "Bob", "Bonecraft");
    });
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.range = "long";
    drive(engine, combatOver(state), ["play:Bonecraft:superior"]);
    expect(events(state, "CardPlayed").map((e) => e.name)).toContain("Bonecraft");
    expect(taken(state, victim)).toEqual([]);
    expect(on(state, victim, "Bonecraft")).toBe(false);
  });
});

describe("Bonecraft (100238): what it leaves behind", () => {
  const boned = (minion: string, id = "bc"): Tweak => (s) =>
    void attach(s, minion, id, "Bonecraft", { statics: { strength: -1 }, controller: "Bob" });

  it("weakens the next combat's strikes, and never below 0", () => {
    const one = intoCombat((s) => {
      must(s, "V1").strength = 3;
      boned("V1")(s);
    });
    drive(one.engine, combatOver(one.state));
    expect(taken(one.state, "M")).toEqual([[2, false]]);

    // Strength 1 less 3 is 0, so a strike at +1 damage deals 1, not nothing.
    const claws = intoCombat((s) => {
      for (const id of ["b1", "b2", "b3"]) boned("V1", id)(s);
      must(s, "V1").disciplines = { pot: "superior" };
      attach(s, "V1", "bun", "Bundi");
    });
    drive(claws.engine, strikeTime(claws.engine, "Alice"));
    pick(claws.engine, "ability:Bundi:bun:strike");
    drive(claws.engine, combatOver(claws.state));
    expect(taken(claws.state, "M")).toEqual([[1, false]]);
  });

  it("is burned by its bearer, at +1 stealth, for 2 blood", () => {
    const { state, engine } = board((s) => {
      boned("V1")(s);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 5, capacity: 6 }));
    });
    const burns = ids(engine).filter((x) => x.startsWith("act:Bonecraft"));
    expect(burns).toEqual(["act:Bonecraft:bc:burn:V1"]); // not V2
    pick(engine, burns[0]!);
    expect(stealthNow(state)).toBe(1);
    expect(blood(state, "V1")).toBe(7);
    drive(engine, () => state.frames.length === 1);
    expect(blood(state, "V1")).toBe(5);
    expect(on(state, "V1", "Bonecraft")).toBe(false);
    // To the ash heap of the Methuselah who played it (p. 16).
    expect(ash(state, "Bob")).toContain("Bonecraft");
    expect(ash(state, "Alice")).not.toContain("Bonecraft");
  });

  it("isn't burned by a vampire with 1 blood, or by an ally, who can't pay blood", () => {
    const poor = board((s) => {
      boned("V1")(s);
      must(s, "V1").blood = 1;
    });
    expect(offered(poor.engine, "bleed:V1")).toBe(true);
    expect(offered(poor.engine, "act:Bonecraft")).toBe(false);

    const ally = board((s) => {
      seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 4));
      boned("A1")(s);
    });
    expect(offered(ally.engine, "bleed:A1")).toBe(true);
    expect(offered(ally.engine, "act:Bonecraft")).toBe(false);
  });

  it("isn't offered to the Methuselah who played it, on another's minion", () => {
    const { engine } = board((s) => {
      attach(s, "M", "bc", "Bonecraft", { statics: { strength: -1 }, controller: "Alice" });
    });
    expect(offered(engine, "act:Bonecraft")).toBe(false);
  });
});

describe("Fleshcraft (100750)", () => {
  it("deals 1 damage and leaves -1 or -2 stealth, with no strength lost", () => {
    for (const [mode, delta] of [["basic", -1], ["superior", -2]] as const) {
      const { state, engine } = craft("V1", "Fleshcraft", mode);
      drive(engine, combatOver(state));
      expect(taken(state, "M")).toEqual([[1, false]]);
      expect(taken(state, "V1")).toEqual([[1, false]]);
      const entry = must(state, "M").attached.find((p) => p.card.name === "Fleshcraft")!;
      expect(entry.statics).toEqual({ stealth: delta });
      expect(entry.controller).toBe("Alice");
    }
  });

  it("isn't left on a minion that dodged", () => {
    const { state, engine } = craft(
      "V1",
      "Fleshcraft",
      "basic",
      (s) => {
        must(s, "M").disciplines = { ani: "basic" };
        give(s, "Bob", "Voracious Vermin");
      },
      "play:Voracious Vermin:basic",
    );
    drive(engine, combatOver(state));
    expect(on(state, "M", "Fleshcraft")).toBe(false);
  });

  const flesh = (minion: string, id: string, stealth: number): Tweak => (s) =>
    void attach(s, minion, id, "Fleshcraft", { statics: { stealth }, controller: "Bob" });

  it("costs its bearer's actions stealth, its own burn too, and adds up [LSJ 19970224]", () => {
    for (const [cards, now] of [[[-1], 0], [[-2], -1], [[-1, -2], -2]] as const) {
      const { state, engine } = board((s) => {
        cards.forEach((c, i) => flesh("V1", `f${i}`, c)(s));
      });
      pick(engine, "act:Fleshcraft:f0:burn:V1");
      expect(stealthNow(state)).toBe(now);
      drive(engine, () => state.frames.length === 1);
      expect(blood(state, "V1")).toBe(7); // free
      expect(must(state, "V1").attached.map((p) => p.card.id)).not.toContain("f0");
      expect(must(state, "V1").attached.filter((p) => p.card.name === "Fleshcraft")).toHaveLength(cards.length - 1);
    }
  });

  it("is burned by an ally that bears it, and by nobody else", () => {
    const { engine } = board((s) => {
      seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 4));
      flesh("A1", "f0", -1)(s);
      flesh("M", "f1", -1)(s);
    });
    expect(ids(engine).filter((x) => x.startsWith("act:Fleshcraft"))).toEqual(["act:Fleshcraft:f0:burn:A1"]);
  });
});

describe("Dr. Morrow, The Skindoctor (G5) (200381)", () => {
  const NAME = "Dr. Morrow, The Skindoctor (G5)";
  const PUT = `act:${NAME}:V1:granted:V1:counter:`;
  const allies: Tweak = (s) => {
    asVampire(s, "V1", NAME);
    seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 3));
    seat(s, "Bob").minions.push(makeAlly("B1", "Bob", 3));
    seat(s, "Carol").minions.push(makeAlly("C1", "Carol", 3));
    attach(s, "M", "spy", "Raven Spy");
  };
  const graft = (s: GameState, id: string): number => must(s, id).counters?.["graft"] ?? 0;

  it("names any ally, and no vampire or retainer", () => {
    const { engine } = board(allies);
    expect(ids(engine).filter((x) => x.startsWith(`act:${NAME}`)).sort()).toEqual(
      ["A1", "B1", "C1"].map((a) => `${PUT}${a}`),
    );
  });

  it("is directed at another Methuselah's ally, whose controller alone may block", () => {
    const blockers = (target: string): Set<string> => {
      const { state, engine } = board(allies);
      pick(engine, `${PUT}${target}`);
      const seen = new Set<string>();
      drive(engine, () => {
        const dp = engine.decision()!;
        if (dp.options.some((o) => o.id.startsWith("block:"))) seen.add(dp.seat);
        return state.frames.length === 1;
      });
      expect(graft(state, target)).toBe(1);
      return seen;
    };
    expect([...blockers("C1")]).toEqual(["Carol"]);
    expect([...blockers("B1")]).toEqual(["Bob"]);
    expect([...blockers("A1")].sort()).toEqual(["Bob", "Carol"]);
  });

  it("puts nothing on the ally when it's blocked", () => {
    const { state, engine } = board(allies);
    pick(engine, `${PUT}B1`);
    drive(engine, () => state.frames.length === 1, ["block:M"]);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect(graft(state, "B1")).toBe(0);
  });

  it("costs an ally with counters 1 stealth, however many, with Morrow in play or not", () => {
    for (const [n, stealth] of [[0, 0], [1, -1], [3, -1]] as const) {
      const { state, engine } = board((s) => {
        seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 3, { counters: { graft: n } }));
      });
      expect(must(state, "V1").attached).toEqual([]); // no Morrow anywhere
      pick(engine, "bleed:A1");
      expect(stealthNow(state)).toBe(stealth);
    }
  });

  it("does nothing to a vampire's stealth, and one ally's counter isn't another's", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").counters = { graft: 1 };
      seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 3, { counters: { graft: 1 } }));
      seat(s, "Alice").minions.push(makeAlly("A2", "Alice", 3));
    });
    pick(engine, "bleed:V1");
    expect(stealthNow(state)).toBe(0);
    drive(engine, () => state.frames.length === 1);
    pick(engine, "bleed:A2");
    expect(stealthNow(state)).toBe(0);
  });

  it("is Black Hand", () => {
    const { state } = board((s) => asVampire(s, "V1", NAME));
    expect(must(state, "V1").attached[0]!.tags).toContain("blackHand");
  });
});

describe("Violet Tremain (G2) (201449)", () => {
  const NAME = "Violet Tremain (G2)";
  /** V1 is Violet, with this strength, and fights the vampire M. */
  const fight = (strength: number, tweak: Tweak = () => {}) =>
    intoCombat((s) => {
      asVampire(s, "V1", NAME);
      must(s, "V1").strength = strength;
      tweak(s);
    });
  const lost = (state: GameState): [string, number][] =>
    events(state, "CapacityReduced").map((e) => [e.minion, e.amount]);

  it("costs the opposing vampire 1 capacity as the combat ends, and not before", () => {
    const { state, engine } = fight(2, (s) => {
      must(s, "M").blood = 8;
      attach(s, "M", "vest", "Blood Doll", { statics: { pressPerCombat: 1 } });
    });
    drive(engine, () => {
      if (combat(state)) expect(capacityOf(must(state, "M"))).toBe(8);
      return !combat(state);
    });
    expect(lost(state)).toEqual([["M", 1]]);
    expect(capacityOf(must(state, "M"))).toBe(7);
    expect(must(state, "M").capacity).toBe(8); // the printed number
  });

  it("burns the blood over the new capacity (p. 8)", () => {
    // Three blood damage in a full vampire is mended, so refill it first.
    const { state, engine } = fight(2);
    drive(engine, () => (combat(state)?.damageTakenThisRound.opposing ?? 0) > 0);
    must(state, "M").blood = 8;
    drive(engine, combatOver(state));
    drive(engine, () => state.frames.length === 1);
    expect(blood(state, "M")).toBe(7);
  });

  it("does nothing for 2 damage with 1 prevented, for two strikes of 1, or for a weapon", () => {
    const prevented = fight(2, (s) => {
      attach(s, "M", "vest", "Flak Jacket");
    });
    drive(prevented.engine, combatOver(prevented.state), ["ability:Flak Jacket"]);
    expect(events(prevented.state, "DamagePrevented").length).toBeGreaterThan(0);
    expect(blood(prevented.state, "M")).toBe(6);
    expect(lost(prevented.state)).toEqual([]);

    const twice = fight(1);
    drive(twice.engine, () => combat(twice.state)?.step === "damageResolution");
    combat(twice.state)!.additionalStrikes.acting = 1;
    drive(twice.engine, combatOver(twice.state));
    expect(taken(twice.state, "M")).toEqual([[1, false], [1, false]]);
    expect(lost(twice.state)).toEqual([]);

    const armed = fight(2, (s) => void attach(s, "V1", "gun", ".44 Magnum"));
    drive(armed.engine, strikeTime(armed.engine, "Alice"));
    pick(armed.engine, "ability:.44 Magnum:gun:strike");
    drive(armed.engine, combatOver(armed.state));
    expect(taken(armed.state, "M")).toEqual([[2, false]]);
    expect(lost(armed.state)).toEqual([]);
  });

  it("counts a Bundi strike for 2 [LSJ 20090902]", () => {
    const { state, engine } = fight(1, (s) => void attach(s, "V1", "bun", "Bundi"));
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:Bundi:bun:strike");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
    expect(lost(state)).toEqual([["M", 1]]);
  });

  it("costs 1 for each combat at most, and doesn't touch an ally or the other side's strike", () => {
    const two = fight(2);
    drive(two.engine, () => combat(two.state)?.step === "damageResolution");
    combat(two.state)!.additionalStrikes.acting = 1;
    drive(two.engine, combatOver(two.state));
    expect(taken(two.state, "M")).toHaveLength(2);
    expect(lost(two.state)).toEqual([["M", 1]]);

    const ally = fight(2, (s) => {
      Object.assign(must(s, "M"), { kind: "ally", blood: 5, capacity: 5 });
      must(s, "M").strength = 2;
    });
    drive(ally.engine, combatOver(ally.state));
    expect(taken(ally.state, "M")).toEqual([[2, false]]);
    expect(taken(ally.state, "V1")).toEqual([[2, false]]);
    expect(lost(ally.state)).toEqual([]);
  });

  it("happens even when Psyche! starts another combat, before it [LSJ 20090215]", () => {
    const { state, engine } = fight(2, (s) => {
      must(s, "V1").disciplines = { cel: "superior" };
      give(s, "Alice", "Psyche!");
    });
    drive(engine, can(engine, "play:Psyche!:superior"));
    pick(engine, "play:Psyche!:superior");
    drive(engine, () => events(state, "CombatBegan").length === 2);
    expect(lost(state)).toEqual([["M", 1]]);
  });

  it("leaves a vampire of capacity 1 at 1 [RTR 19990712]", () => {
    const { state, engine } = fight(2, (s) => {
      Object.assign(must(s, "M"), { capacity: 1, blood: 1 });
    });
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(lost(state)).toEqual([]);
    expect(capacityOf(must(state, "M"))).toBe(1);
  });

  it("changes who is older: the rulebook's comparisons read the new capacity", () => {
    // Cave of Apples names "an ally or younger vampire".
    const names = (loss: number): string[] => {
      const { engine } = board((s) => {
        Object.assign(must(s, "V1"), { clan: "Ministry", capacity: 5, blood: 4 });
        Object.assign(must(s, "M"), { capacity: 5, blood: 4, ...(loss ? { capacityLoss: loss } : {}) });
        Object.assign(must(s, "W"), { capacity: 5 });
        seat(s, "Alice").permanents.push({
          card: { id: "cave", name: "Cave of Apples" },
          locked: false,
          usedThisPhase: false,
          statics: {},
          tags: ["location"],
        });
      });
      return ids(engine).filter((x) => x.startsWith("act:Cave of Apples"));
    };
    expect(names(0)).toEqual([]);
    expect(names(1)).toEqual(["act:Cave of Apples:cave:corrupt:V1:M"]);
  });
});

describe("Sascha Vykos, The Angel of Caine (G2) (201244)", () => {
  const NAME = "Sascha Vykos, The Angel of Caine (G2)";
  const ASK = `choice:${NAME}:V1:torporHandSize:yes`;
  /** V1 is Sascha, who can send M to torpor. */
  const sascha: Tweak = (s) => {
    asVampire(s, "V1", NAME);
    must(s, "V1").strength = 3;
    must(s, "M").blood = 1;
    stock(s, "Alice", 12);
    give(s, "Alice", ...Array.from({ length: 7 }, () => "Conditioning"));
  };
  const asked = (engine: VtesEngine, over: () => boolean): string[] => {
    const seats: string[] = [];
    drive(engine, () => {
      if (offered(engine, `choice:${NAME}`)) seats.push(engine.decision()!.seat);
      return over();
    });
    return seats;
  };

  it("asks after the vampire is in torpor, and gives +2 hand size until the turn ends", () => {
    const { state, engine } = intoCombat(sascha);
    drive(engine, can(engine, ASK));
    expect(engine.decision()!.seat).toBe("Alice");
    expect(ids(engine)).toEqual([ASK, "pass"]);
    expect(must(state, "M").inTorpor).toBe(true);
    pick(engine, ASK);
    expect(handSizeOf(state, "Alice")).toBe(9);
    expect(handSizeOf(state, "Bob")).toBe(7);
    expect(seat(state, "Alice").hand).toHaveLength(9);
    drive(
      engine,
      () => {
        const f = state.frames[0];
        return f?.kind === "turn" && f.seat === "Bob" && engine.decision()?.seat !== "Alice";
      },
      ["end"],
    );
    expect(handSizeOf(state, "Alice")).toBe(7);
    expect(seat(state, "Alice").hand).toHaveLength(7);
  });

  it("may be declined", () => {
    const { state, engine } = intoCombat(sascha);
    drive(engine, can(engine, ASK));
    pick(engine, "pass");
    drive(engine, combatOver(state));
    expect(handSizeOf(state, "Alice")).toBe(7);
    expect(seat(state, "Alice").hand).toHaveLength(7);
  });

  it("gives it once each turn", () => {
    const { state, engine } = intoCombat((s) => {
      sascha(s);
      // Taken already this turn, for another vampire.
      must(s, "V1").attached.find((p) => p.card.name === NAME)!.usedThisTurn = true;
    });
    expect(asked(engine, combatOver(state))).toEqual([]);
    expect(must(state, "M").inTorpor).toBe(true);

    const used = intoCombat(sascha);
    drive(used.engine, can(used.engine, ASK));
    pick(used.engine, ASK);
    expect(must(used.state, "V1").attached.find((p) => p.card.name === NAME)!.usedThisTurn).toBe(true);
  });

  it("isn't asked when Sascha goes, when an ally burns, or when the vampire is burned", () => {
    const self = intoCombat((s) => {
      sascha(s);
      must(s, "V1").strength = 0;
      must(s, "V1").blood = 1;
      must(s, "M").strength = 3;
      must(s, "M").blood = 7;
    });
    expect(asked(self.engine, combatOver(self.state))).toEqual([]);
    expect(must(self.state, "V1").inTorpor).toBe(true);

    const ally = intoCombat((s) => {
      sascha(s);
      Object.assign(must(s, "M"), { kind: "ally", blood: 1, capacity: 1 });
    });
    expect(asked(ally.engine, combatOver(ally.state))).toEqual([]);
    expect(events(ally.state, "MinionBurned").map((e) => e.minion)).toEqual(["M"]);

    const burned = intoCombat((s) => {
      sascha(s);
      must(s, "M").blood = 0;
      must(s, "V1").attached.find((p) => p.card.name === NAME)!.statics = { aggravatedHandStrikes: true };
    });
    expect(asked(burned.engine, combatOver(burned.state))).toEqual([]);
    expect(events(burned.state, "MinionBurned").map((e) => e.minion)).toEqual(["M"]);
  });

  it("isn't asked about someone else's combat", () => {
    const { state, engine } = intoCombat((s) => {
      sascha(s);
      must(s, "V1").attached = [];
      seat(s, "Alice").minions.push(makeMinion("S", "Alice", { blood: 5, capacity: 8 }));
      asVampire(s, "S", NAME);
    });
    expect(asked(engine, combatOver(state))).toEqual([]);
    expect(must(state, "M").inTorpor).toBe(true);
  });
});
