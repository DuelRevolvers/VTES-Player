/**
 * Bundle G, wave G7: taking from the opponent (docs/lasombra-design.md §1,
 * §8.7).
 *
 * Absorb the Mind (100013), Autonomic Mastery (100117), and Darkness Within
 * (100497).
 *
 * Alice's V1 acts and Bob's M blocks. Both have 7 blood, capacity 8, and
 * strength 1.
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import { capacityOf, disciplinesOf } from "../../src/engine/index.ts";
import { makeAlly } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, combat, combatOver, drive, events, give, ids, must, offered, pick, seat, stock,
  strikeTime, taken,
} from "./block-combat.ts";

const MIND = "Absorb the Mind";
const AUTO = "Autonomic Mastery";
const DARK = "Darkness Within";
const ARMS = "Arms of the Abyss";
const BODY = "Shadow Body";
const VITAE = "Theft of Vitae";
const LEO = "Lord Leopold Valdemar (G5)";
type Tweak = (s: GameState) => void;

const having = (engine: VtesEngine, part: string): string[] => ids(engine).filter((i) => i.includes(part));
const levels = (engine: VtesEngine, card: string): string[] =>
  having(engine, `play:${card}:`).map((i) => i.split(":")[2]!);
const played = (state: GameState): string[] => events(state, "CardPlayed").map((e) => e.name);
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));

function fight(disc: MinionState["disciplines"], cards: string[], tweak: Tweak = () => {}, blocker = "M") {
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
const ally = (life: number, ...tags: string[]): Tweak => (s) => {
  const a = makeAlly("AL", "Bob", life);
  a.attached.push({ card: { id: "AL", name: "Vessel" }, locked: false, usedThisPhase: false, statics: {}, tags });
  seat(s, "Bob").minions.push(a);
};
const bob = (disc: MinionState["disciplines"], ...cards: string[]): Tweak => (s) => {
  must(s, "M").disciplines = disc;
  give(s, "Bob", ...cards);
};
function atStrike(engine: VtesEngine, state: GameState, range: "close" | "long" = "close"): void {
  drive(engine, strikeTime(engine, "Alice"));
  combat(state)!.range = range;
}
function play(state: GameState, engine: VtesEngine, id: string): void {
  pick(engine, id);
  drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
}
const bothBlood = (state: GameState): [number, number] => [blood(state, "V1"), blood(state, "M")];

// ---------------------------------------------------------------------------
// Absorb the Mind
// ---------------------------------------------------------------------------

describe("Absorb the Mind (100013)", () => {
  const MYT = { myt: "superior" } as const;
  const master = (id: string, name: string, on = "M"): Tweak => (s) =>
    attach(s, on, id, name, { controller: on === "M" ? "Bob" : "Alice" });
  const attachedTo = (state: GameState, minion: string): string[] =>
    must(state, minion).attached.map((p) => p.card.name);
  /** Alice strikes with the superior, and everyone passes until the end or
   *  until somebody is asked which master to take. */
  function steal(tweak: Tweak, disc: MinionState["disciplines"] = MYT, prefer: string[] = []) {
    const r = fight(disc, [MIND], tweak);
    atStrike(r.engine, r.state, "long");
    play(r.state, r.engine, `play:${MIND}:superior`);
    let asked = false;
    drive(r.engine, () => {
      asked = offered(r.engine, `choice:${MIND}:`);
      return asked || combatOver(r.state)();
    }, prefer);
    return { ...r, asked };
  }

  it("offers the dodge at [dom], and the steals at [myt] and [MYT]", () => {
    const offers = (disc: MinionState["disciplines"]): string[] => {
      const { state, engine } = fight(disc, [MIND]);
      atStrike(engine, state);
      return having(engine, `play:${MIND}:`).map((i) => i.split(":").slice(2, 5).join(":"));
    };
    expect(offers({})).toEqual([]);
    expect(offers({ dom: "basic" })).toHaveLength(1);
    expect(offers({ myt: "basic" })).toHaveLength(1);
    expect(offers({ myt: "superior" })).toHaveLength(2);
    expect(offers({ dom: "basic", myt: "superior" })).toHaveLength(3);
  });

  it("[dom] is a dodge, and takes nothing", () => {
    const { state, engine } = fight({ dom: "basic" }, [MIND], master("m1", "Celerity"));
    atStrike(engine, state);
    play(state, engine, `play:${MIND}:basic`);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([]);
    expect(bothBlood(state)).toEqual([7, 7]);
    expect(attachedTo(state, "M")).toContain("Celerity");
  });

  it("[myt] takes 1 blood from a vampire, never a master, and 1 life from an ally", () => {
    const vs = fight({ myt: "basic" }, [MIND], all(master("m1", "Celerity"), (s) => (must(s, "V1").blood = 5)));
    atStrike(vs.engine, vs.state, "long");
    play(vs.state, vs.engine, `play:${MIND}:basic`);
    drive(vs.engine, combatOver(vs.state));
    expect(bothBlood(vs.state)).toEqual([6, 6]);
    expect(attachedTo(vs.state, "M")).toContain("Celerity");

    const al = fight({ myt: "basic" }, [MIND], all(ally(3), (s) => (must(s, "V1").blood = 5)), "AL");
    atStrike(al.engine, al.state, "long");
    play(al.state, al.engine, `play:${MIND}:basic`);
    drive(al.engine, combatOver(al.state));
    expect([blood(al.state, "V1"), blood(al.state, "AL")]).toEqual([6, 2]);
  });

  it("[MYT] steals the only master with no question, and it works at once under its new controller", () => {
    const { state, asked } = steal(all(master("m1", "Celerity"), (s) => (must(s, "V1").blood = 8)));
    expect(asked).toBe(false);
    expect(attachedTo(state, "M")).not.toContain("Celerity");
    const card = must(state, "V1").attached.find((p) => p.card.id === "m1")!;
    expect(card.controller).toBe("Alice");
    expect(disciplinesOf(must(state, "V1"))["cel"]).toBe("basic");
    expect(disciplinesOf(must(state, "M"))["cel"]).toBeUndefined();
    expect([capacityOf(must(state, "V1")), capacityOf(must(state, "M"))]).toEqual([9, 8]);
    expect(blood(state, "M")).toBe(6);
  });

  it("[MYT] still steals 1 blood with no master to take, and the master from a vampire with no blood [RTR 20010711]", () => {
    const none = steal((s) => (must(s, "V1").blood = 5));
    expect(none.asked).toBe(false);
    expect(bothBlood(none.state)).toEqual([6, 6]);

    const dry = steal(all(master("m1", "Celerity"), (s) => (must(s, "M").blood = 0)));
    expect(attachedTo(dry.state, "V1")).toContain("Celerity");
    expect(blood(dry.state, "V1")).toBe(7);
  });

  it("asks the striker which one, as the strike resolves, and they must take one", () => {
    const { state, engine, asked } = steal(all(master("m1", "Celerity"), master("m2", "Potence")));
    expect(asked).toBe(true);
    expect(engine.decision()?.seat).toBe("Alice");
    // Nothing has moved yet.
    expect(bothBlood(state)).toEqual([7, 7]);
    expect(ids(engine).map((i) => i.split(":").at(-1)).sort()).toEqual(["m1", "m2"]);
    pick(engine, ids(engine).find((i) => i.endsWith(":m2"))!);
    drive(engine, combatOver(state));
    expect(attachedTo(state, "V1")).toContain("Potence");
    expect(attachedTo(state, "V1")).not.toContain("Celerity");
    expect(attachedTo(state, "M")).toContain("Celerity");
  });

  it("NEGATIVE: not a skill card, one for a Discipline at superior [LSJ 20011205-2], or one the thief can't have", () => {
    // Were any of these offered, two candidates would raise the question.
    const { state, asked } = steal(
      all(
        master("sk", "Charisma"),
        master("m1", "Celerity"),
        master("m2", "Abombwe"),
        master("m3", "Potence"),
      ),
      { myt: "superior", cel: "superior" },
    );
    expect(asked).toBe(false);
    expect(attachedTo(state, "V1")).toEqual(["Potence"]);
    expect(attachedTo(state, "M")).toEqual(expect.arrayContaining(["Charisma", "Celerity", "Abombwe"]));

    // Abombwe goes on a vampire with Protean.
    const pro = steal(master("m2", "Abombwe"), { myt: "superior", pro: "basic" });
    expect(attachedTo(pro.state, "V1")).toEqual(["Abombwe"]);
  });

  it("NEGATIVE: a dodge stops both parts (p. 33)", () => {
    const { state, asked } = steal(
      all(master("m1", "Celerity"), master("m2", "Potence"), bob({ obt: "basic" }, ARMS)),
      MYT,
      [`play:${ARMS}:basic`],
    );
    expect(played(state)).toContain(ARMS);
    expect(asked).toBe(false);
    expect(bothBlood(state)).toEqual([7, 7]);
    expect(attachedTo(state, "V1")).toEqual([]);
  });

  it("the victim's capacity falls with the master, and its excess blood drains", () => {
    const { state } = steal(
      all(master("m1", "Celerity"), bob({ tha: "superior" }, VITAE), (s) => (must(s, "M").blood = 9)),
      MYT,
      [`play:${VITAE}:superior`],
    );
    expect(played(state)).toContain(VITAE);
    // It loses 1 and takes 2, up to 9, and then holds 8.
    expect([blood(state, "M"), capacityOf(must(state, "M"))]).toEqual([8, 8]);
    expect(blood(state, "V1")).toBe(6);
  });

  it("works for the blocker, who is asked", () => {
    const { state, engine } = fight(
      {},
      [],
      all(master("a1", "Celerity", "V1"), master("a2", "Potence", "V1"), bob(MYT, MIND)),
    );
    drive(engine, () => offered(engine, `choice:${MIND}:`), [`play:${MIND}:superior`]);
    expect(engine.decision()?.seat).toBe("Bob");
    pick(engine, ids(engine).find((i) => i.endsWith(":a1"))!);
    drive(engine, combatOver(state));
    expect(must(state, "M").attached.find((p) => p.card.id === "a1")!.controller).toBe("Bob");
  });
});

// ---------------------------------------------------------------------------
// Autonomic Mastery
// ---------------------------------------------------------------------------

describe("Autonomic Mastery (100117)", () => {
  const retainer = (id: string, name: string): Tweak => (s) => attach(s, "M", id, name, { life: 2 });
  const servant = retainer("fs", "Faithful Servant");
  const spirit = retainer("vs", "Vengeful Spirit");
  const foeCapacity = (n: number): Tweak => (s) => (must(s, "M").capacity = n);
  const basic = (engine: VtesEngine): string[] => having(engine, `play:${AUTO}:basic`);

  describe("[dom]", () => {
    const strikeAt = (tweak: Tweak, blocker = "M", range: "close" | "long" = "close") => {
      const r = fight({ dom: "basic" }, [AUTO], tweak, blocker);
      atStrike(r.engine, r.state, range);
      return r;
    };

    it("NEGATIVE: not against a wraith ally, or a vampire with no retainer or only a wraith one", () => {
      expect(basic(strikeAt(ally(2, "wraith"), "AL").engine)).toEqual([]);
      expect(basic(strikeAt(() => {}).engine)).toEqual([]);
      expect(basic(strikeAt(spirit).engine)).toEqual([]);
      // Equipment is no retainer.
      expect(basic(strikeAt((s) => attach(s, "M", "bike", "Sport Bike")).engine)).toEqual([]);
    });

    it("NEGATIVE: not at long range", () => {
      const { engine } = strikeAt(servant, "M", "long");
      expect(basic(engine)).toEqual([]);
      expect(offered(engine, "strike:hand")).toBe(true);
    });

    it("burns the retainer chosen, and no other, with no damage", () => {
      const { state, engine } = strikeAt(all(servant, spirit));
      const [option, ...rest] = basic(engine);
      expect(rest).toEqual([]);
      expect(option!.split(":")).toContain("fs");
      play(state, engine, option!);
      drive(engine, combatOver(state));
      const names = must(state, "M").attached.map((p) => p.card.name);
      expect(names).not.toContain("Faithful Servant");
      expect(names).toContain("Vengeful Spirit");
      expect(taken(state, "M")).toEqual([]);
      // The hand strike and the spirit still hit V1.
      expect(blood(state, "V1")).toBe(5);
    });

    it("a dodge doesn't protect the retainer (p. 33)", () => {
      const { state, engine } = strikeAt(all(servant, bob({ obt: "basic" }, ARMS)));
      play(state, engine, basic(engine)[0]!);
      drive(engine, combatOver(state), [`play:${ARMS}:basic`]);
      expect(played(state)).toContain(ARMS);
      expect(must(state, "M").attached.map((p) => p.card.name)).not.toContain("Faithful Servant");
    });

    it("burns a non-wraith ally, whose own strike still lands", () => {
      const { state, engine } = strikeAt(ally(5, "mortal"), "AL");
      expect(basic(engine)).toHaveLength(1);
      play(state, engine, basic(engine)[0]!);
      drive(engine, combatOver(state));
      expect(seat(state, "Bob").minions.map((m) => m.id)).not.toContain("AL");
      expect(taken(state, "V1")).toEqual([[1, false]]);
    });

    // Strikes resolve simultaneously (p. 30), whichever side the ally is on.
    it.each([
      [AUTO, { dom: "basic" }],
      ["Entombment", { obt: "basic" }],
    ] as const)("%s, played by the blocker, burns an acting ally whose own strike still lands", (card, disc) => {
      const { state, engine } = board((s) => {
        seat(s, "Alice").minions.push(makeAlly("AA", "Alice", 5));
        bob(disc, card)(s);
        for (const who of ["Alice", "Bob"]) stock(s, who, 4, "Vessel");
      });
      pick(engine, "bleed:AA");
      drive(engine, () => combat(state) !== undefined, ["block:M"]);
      const before = blood(state, "M");
      drive(engine, combatOver(state), [`play:${card}:basic`]);
      expect(played(state)).toContain(card);
      expect(seat(state, "Alice").minions.map((m) => m.id)).not.toContain("AA");
      expect(taken(state, "M")).toEqual([[1, false]]);
      // Entombment costs 2.
      expect(blood(state, "M")).toBe(before - 1 - (card === AUTO ? 0 : 2));
    });

    it("chooses between an ally and the retainer it has", () => {
      const { engine } = strikeAt(
        all(ally(5, "mortal"), (s) => attach(s, "AL", "fs", "Faithful Servant", { life: 1 })),
        "AL",
      );
      expect(basic(engine)).toHaveLength(2);
      expect(basic(engine).filter((i) => i.split(":").includes("fs"))).toHaveLength(1);
    });
  });

  describe("[DOM]", () => {
    const DOM = { dom: "superior" } as const;
    const offers = (tweak: Tweak, blocker = "M", range: "close" | "long" = "close"): string[] => {
      const { state, engine } = fight(DOM, [AUTO], tweak, blocker);
      atStrike(engine, state, range);
      return levels(engine, AUTO);
    };

    it("NEGATIVE: not against an older vampire, one of the same age, or a wraith; and only at close range", () => {
      expect(offers(foeCapacity(9))).toEqual([]);
      expect(offers(foeCapacity(8))).toEqual([]);
      expect(offers(ally(2, "wraith"), "AL")).toEqual([]);
      expect(offers(foeCapacity(7), "M", "long")).toEqual([]);
      // Positive controls.
      expect(offers(foeCapacity(7))).toEqual(["superior"]);
      expect(offers(ally(2, "mortal"), "AL")).toEqual(["basic", "superior"]);
    });

    it("does no damage at any strength, takes the opposing strike, and ends combat before anything else", () => {
      const { state, engine } = fight(DOM, [AUTO], all(foeCapacity(7), pressing, (s) => (must(s, "V1").strength = 3)));
      atStrike(engine, state);
      combat(state)!.strengthBonus.acting = 2;
      combat(state)!.additionalStrikes.acting = 1;
      play(state, engine, `play:${AUTO}:superior`);
      const seen: string[] = [];
      drive(engine, () => {
        const cf = combat(state);
        if (cf?.strikeRound === "additional" || cf?.step === "press") seen.push(cf.step);
        return combatOver(state)();
      });
      expect(seen).toEqual([]);
      expect(taken(state, "M")).toEqual([]);
      expect(blood(state, "M")).toBe(7);
      expect(taken(state, "V1")).toEqual([[1, false]]);
    });

    it("NEGATIVE: dodged, it doesn't end combat", () => {
      const { state, engine } = fight(DOM, [AUTO], all(foeCapacity(7), pressing, bob({ obt: "basic" }, ARMS)));
      atStrike(engine, state);
      play(state, engine, `play:${AUTO}:superior`);
      drive(engine, () => combat(state)!.round === 2, [`play:${ARMS}:basic`, "press:continue"]);
      expect(played(state)).toContain(ARMS);
    });
  });
});

// ---------------------------------------------------------------------------
// Darkness Within
// ---------------------------------------------------------------------------

describe("Darkness Within (100497)", () => {
  const OBT = { obt: "superior" } as const;
  const inPlay = (state: GameState, who = "Alice") =>
    seat(state, who).permanents.find((p) => p.card.name === DARK);
  const counters = (state: GameState): number => inPlay(state)?.counters ?? 0;
  const beforeRange = (engine: VtesEngine): void => drive(engine, () => offered(engine, `play:${DARK}:`));
  /** V1 plays it at `level`, with the fight otherwise by hand. */
  function drain(tweak: Tweak = () => {}, level = "basic", disc: MinionState["disciplines"] = OBT, blocker = "M") {
    const r = fight(disc, [DARK], tweak, blocker);
    beforeRange(r.engine);
    expect(levels(r.engine, DARK)).toEqual(["basic", "superior"]);
    play(r.state, r.engine, `play:${DARK}:${level}`);
    expect(inPlay(r.state)).toBeDefined();
    return r;
  }
  const inAsh = (state: GameState): boolean => seat(state, "Alice").ashHeap?.some((c) => c.name === DARK) === true;

  it("two rounds: 2 blood on the card, then 1 to the vampire and 1 to the bank", () => {
    const { state, engine } = drain(pressing);
    expect(counters(state)).toBe(0);
    expect(blood(state, "V1")).toBe(6);
    drive(engine, () => combat(state)!.round === 2, ["press:continue"]);
    expect(counters(state)).toBe(1);
    // 1 drained and 1 from the hand strike.
    expect(blood(state, "M")).toBe(5);
    drive(engine, combatOver(state));
    expect(blood(state, "M")).toBe(3);
    // 6, minus 2 hand strikes, plus half of 2.
    expect(blood(state, "V1")).toBe(5);
    expect(inPlay(state)).toBeUndefined();
    expect(inAsh(state)).toBe(true);
    // It isn't damage: only the hand strikes were.
    expect(taken(state, "M")).toEqual([[1, false], [1, false]]);
  });

  it("three rounds: 3 blood, and half rounded up is 2", () => {
    const { state, engine } = drain(pressing);
    drive(engine, () => combat(state)!.round === 3, ["press:continue"]);
    drive(engine, combatOver(state));
    expect(events(state, "BloodGained").filter((e) => e.minion === "V1").map((e) => e.amount)).toEqual([2]);
    expect(inAsh(state)).toBe(true);
  });

  it("works at long range, and on an ally's life", () => {
    const far = drain();
    atStrike(far.engine, far.state, "long");
    drive(far.engine, combatOver(far.state));
    expect(blood(far.state, "M")).toBe(6);
    expect(taken(far.state, "M")).toEqual([]);
    expect(blood(far.state, "V1")).toBe(7);

    const al = drain(ally(3), "basic", OBT, "AL");
    atStrike(al.engine, al.state, "long");
    drive(al.engine, combatOver(al.state));
    expect(blood(al.state, "AL")).toBe(2);
  });

  it("[OBT] gives 1 maneuver, this round only, and [obt] none", () => {
    const sup = drain(pressing, "superior");
    drive(sup.engine, () => combat(sup.state)?.step === "range" && sup.engine.decision()?.seat === "Alice");
    expect(ids(sup.engine).sort()).toEqual(["maneuver:credit", "pass"]);
    drive(sup.engine, () => combat(sup.state)!.round === 2, ["press:continue"]);
    drive(sup.engine, () => combat(sup.state)?.step === "range" && sup.engine.decision()?.seat === "Alice");
    expect(ids(sup.engine)).toEqual(["pass"]);

    const basic = drain();
    drive(basic.engine, () => combat(basic.state)?.step === "range" && basic.engine.decision()?.seat === "Alice");
    expect(ids(basic.engine)).toEqual(["pass"]);
  });

  it("NEGATIVE: a vampire can't play a second one in the same combat, even in a later round", () => {
    const { state, engine } = fight(OBT, [DARK, DARK], pressing);
    beforeRange(engine);
    play(state, engine, `play:${DARK}:basic`);
    let second = false;
    drive(engine, () => {
      second ||= offered(engine, `play:${DARK}:`);
      return combat(state)!.round === 3;
    }, ["press:continue"]);
    expect(second).toBe(false);
    expect(seat(state, "Alice").hand.map((c) => c.name)).toContain(DARK);
  });

  it("NEGATIVE: nothing moves in a round that ends by 'combat ends' [LSJ 20051123]", () => {
    const { state, engine } = drain(all(pressing, bob({ obt: "basic" }, BODY)));
    drive(engine, combatOver(state), [`play:${BODY}:basic`]);
    expect(played(state)).toContain(BODY);
    // M paid 1 for Shadow Body, and lost nothing else.
    expect(bothBlood(state)).toEqual([6, 6]);
    expect(inAsh(state)).toBe(true);
  });

  it("nothing moves with an additional strike", () => {
    const { state, engine } = drain();
    atStrike(engine, state);
    combat(state)!.additionalStrikes.acting = 1;
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false], [1, false]]);
    expect(blood(state, "M")).toBe(4);
  });

  it("without the vampire, the card burns with all its blood", () => {
    const { state, engine } = drain(pressing);
    drive(engine, () => combat(state)!.round === 2, ["press:continue"]);
    expect(counters(state)).toBe(1);
    engine.burnMinion("V1");
    drive(engine, combatOver(state));
    expect(seat(state, "Alice").minions.map((m) => m.id)).not.toContain("V1");
    expect(inPlay(state)).toBeUndefined();
    expect(inAsh(state)).toBe(true);
    expect(events(state, "BloodGained").filter((e) => e.minion === "V1")).toEqual([]);
  });

  it("a new combat: it takes nothing in it, and still pays out", () => {
    const { state, engine } = drain(bob({ cel: "superior" }, "Psyche!"));
    const first = combat(state)!;
    drive(engine, () => combat(state) !== first, ["play:Psyche!:superior"]);
    expect(counters(state) + events(state, "BloodGained").length).toBe(1);
    const before = events(state, "CountersChanged").filter((e) => e.delta > 0).length;
    drive(engine, combatOver(state));
    expect(events(state, "CountersChanged").filter((e) => e.delta > 0)).toHaveLength(before);
    expect(events(state, "BloodGained").filter((e) => e.minion === "V1").map((e) => e.amount)).toEqual([1]);
    expect(inPlay(state)).toBeUndefined();
  });

  describe("against a strike that steals blood [LSJ 20020301]", () => {
    const ordered = (engine: VtesEngine): boolean => offered(engine, `choice:${DARK}:`);
    const full: Tweak = (s) => (must(s, "M").blood = 8);

    it("the acting minion's controller orders them, when it matters", () => {
      // M is full: the 2 it steals drain away, unless it has lost 1 first.
      for (const [order, left] of [["before", 8], ["after", 7]] as const) {
        const { state, engine } = drain(all(full, bob({ tha: "superior" }, VITAE)));
        atStrike(engine, state, "long");
        drive(engine, () => ordered(engine), [`play:${VITAE}:superior`]);
        expect(engine.decision()?.seat, order).toBe("Alice");
        expect(ids(engine).map((i) => i.split(":").at(-1)), order).toEqual(["before", "after"]);
        expect(blood(state, "M"), order).toBe(8);
        pick(engine, ids(engine).find((i) => i.endsWith(`:${order}`))!);
        drive(engine, combatOver(state));
        expect(blood(state, "M"), order).toBe(left);
        // 6 after the cost, minus 2 stolen, plus half of 1 rounded up.
        expect(blood(state, "V1"), order).toBe(5);
      }
    });

    it("the acting minion's controller, even when the blocker played it", () => {
      const { state, engine } = fight(
        {},
        [],
        all((s) => asVampire(s, "V1", LEO), (s) => (must(s, "V1").blood = 8), bob(OBT, DARK)),
      );
      drive(engine, () => offered(engine, `play:${DARK}:`));
      play(state, engine, `play:${DARK}:basic`);
      drive(engine, () => ordered(engine), [`ability:${LEO}:V1:strike`]);
      expect(engine.decision()?.seat).toBe("Alice");
    });

    it("NEGATIVE: nobody is asked when the order changes nothing, or the steal is dodged", () => {
      const asked = (tweak: Tweak, prefer: string[], mustPlay: string): boolean => {
        const { state, engine } = drain(tweak);
        atStrike(engine, state, "long");
        let seen = false;
        drive(engine, () => {
          seen ||= ordered(engine);
          return combatOver(state)();
        }, prefer);
        expect(played(state)).toContain(mustPlay);
        return seen;
      };
      expect(asked(bob({ tha: "superior" }, VITAE), [`play:${VITAE}:superior`], VITAE)).toBe(true);
      expect(
        asked(all((s) => (must(s, "M").blood = 4), bob({ tha: "superior" }, VITAE)), [`play:${VITAE}:superior`], VITAE),
      ).toBe(false);
      expect(asked(all(full, bob({ obt: "basic" }, ARMS)), [`play:${ARMS}:basic`], ARMS)).toBe(false);
    });
  });
});
