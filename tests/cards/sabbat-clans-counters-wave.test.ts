/**
 * Bundle I, wave I9 (docs/sabbat-clans-design.md §8): the rest of Black Hand's
 * Nosferatu antitribu and Toreador antitribu decks. Poker (101408), Brick
 * Laying (100253), and Deploy the Hand (100525). The last block is the wave's
 * fix to what an ability's prevention logs.
 *
 * It starts in Alice's turn. Her V1 fights Bob's M, her prey is Bob (W and M),
 * and Carol (N) is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, PermanentInPlay, ReferendumFrame, VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, combat, combatOver, drive, events, give, hurt, ids, intoCombat, must, offered, pick, seat, stock, strikeTime, taken,
} from "./block-combat.ts";

const POKER = "Poker";
const BRICK = "Brick Laying";
const DEPLOY = "Deploy the Hand";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
/** Something for `id`, a minion already on the board. */
const as = (id: string, over: Partial<ReturnType<typeof must>>): Tweak => (s) => void Object.assign(must(s, id), over);
const vamp = (id: string, who: string, over: Parameters<typeof makeMinion>[2] = {}): Tweak => (s) =>
  void seat(s, who).minions.push(makeMinion(id, who, { capacity: 6, blood: 3, ...over }));
const ally = (id: string, who: string, life = 2): Tweak => (s) =>
  void seat(s, who).minions.push(makeAlly(id, who, life));
const onIt = (minion: string, id: string, name: string, over: Partial<PermanentInPlay> = {}): Tweak => (s) =>
  void attach(s, minion, id, name, over);
const hand = (who: string, ...names: string[]): Tweak => (s) => give(s, who, ...names);
const inPlay = (s: GameState, id: string): boolean =>
  s.seats.some((x) => [...x.permanents, ...x.minions.flatMap((m) => m.attached)].some((p) => p.card.id === id));

const minionPhase = (engine: VtesEngine, who: string) => at(engine, who, "turn.minion");
const bot = (engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(engine.state, dp.seat));
};
const score = (engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(engine.state, dp.seat));
};
const prevented = (s: GameState, minion: string): number[] =>
  events(s, "DamagePrevented").flatMap((e) => (e.minion === minion ? [e.amount] : []));

// ---------------------------------------------------------------------------

describe("Poker (101408): strength+1, aggravated against a Kiasyd, burned by Fortitude", () => {
  const FOR = as("M", { disciplines: { for: "superior", val: "superior" } });
  /** V1 strikes M with Poker, up to M's damage. */
  function struck(tweak: Tweak = () => {}) {
    const { state, engine } = intoCombat(all(onIt("V1", "poker", POKER), tweak));
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, ids(engine).find((x) => x.includes("poker"))!);
    drive(engine, () => hurt(state, "M")() && engine.decision()?.seat === "Bob");
    return { state, engine };
  }
  /** M takes these, and the fight goes on past the strike resolution. */
  function answer(tweak: Tweak, ...takes: string[]) {
    const { state, engine } = struck(tweak);
    for (const t of takes) {
      drive(engine, () => offered(engine, t));
      pick(engine, t);
      // A card's as-played period, which nobody uses.
      drive(engine, () => state.frames.at(-1)?.kind !== "cardPlay");
    }
    drive(engine, combatOver(state));
    return { burned: !inPlay(state, "poker"), lost: 7 - blood(state, "M"), prevented: prevented(state, "M"), state };
  }

  it("does strength+1, and the hand strike beside it does strength", () => {
    const { state } = struck();
    expect(combat(state)!.pendingDamage[0]).toMatchObject({ minion: "M", amount: 2, aggravated: false });
  });

  it("is aggravated against a Kiasyd, and only in its own strike", () => {
    const kiasyd = as("M", { clan: "Kiasyd" });
    expect(combat(struck(kiasyd).state)!.pendingDamage[0]).toMatchObject({ amount: 2, aggravated: true });

    const { state, engine } = intoCombat(all(onIt("V1", "poker", POKER), kiasyd));
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "strike:hand");
    drive(engine, hurt(state, "M"));
    expect(combat(state)!.pendingDamage[0]).toMatchObject({ amount: 1, aggravated: false });
  });

  it("isn't a weapon that does aggravated damage [LSJ 20020729]", () => {
    expect(testRegistry[POKER]!.weaponStrike).toMatchObject({ aggravated: false });
  });

  it("burns when one Fortitude card prevents all of it", () => {
    expect(answer(all(FOR, hand("Bob", "Soak")), "play:Soak")).toMatchObject({ burned: true, lost: 0, prevented: [2] });
  });

  it("burns when two Fortitude cards do it between them", () => {
    const two = answer(all(FOR, hand("Bob", "Resilience", "Indomitability")), "play:Resilience:basic:M", "play:Indomitability:basic:M");
    expect(two).toMatchObject({ burned: true, lost: 0, prevented: [1, 1] });
  });

  it("burns after strike resolution, before another round", () => {
    const { state, engine } = struck(all(FOR, hand("Bob", "Soak")));
    pick(engine, "play:Soak");
    drive(engine, () => !inPlay(state, "poker"));
    expect(combat(state)).toMatchObject({ round: 1, pendingDamage: [] });
    expect(events(state, "PermanentBurned").map((e) => e.cardId)).toEqual(["poker"]);
    expect(seat(state, "Alice").ashHeap?.map((c) => c.name) ?? []).toContain(POKER);
  });

  it("stays when 1 damage lands, or anything but a Fortitude card prevents 1", () => {
    expect(answer(all(FOR, hand("Bob", "Resilience")), "play:Resilience:basic:M")).toMatchObject({ burned: false, lost: 1 });
    // Glancing Blow requires no Discipline. The order doesn't matter.
    const mix = all(FOR, hand("Bob", "Resilience", "Glancing Blow"));
    expect(answer(mix, "play:Resilience:basic:M", "play:Glancing Blow")).toMatchObject({ burned: false, lost: 0 });
    expect(answer(mix, "play:Glancing Blow", "play:Resilience:basic:M")).toMatchObject({ burned: false, lost: 0 });
    // An ability of a card in play isn't a card that requires Fortitude.
    const vest = all(FOR, hand("Bob", "Resilience"), onIt("M", "vest", "Kevlar Vest"));
    expect(answer(vest, "ability:Kevlar Vest", "play:Resilience:basic:M")).toMatchObject({ burned: false, lost: 0 });
  });

  it("stays when the strike does no damage at all, by a dodge", () => {
    const { state, engine } = intoCombat(
      all(onIt("V1", "poker", POKER), as("M", { disciplines: { cel: "superior", for: "superior" } }), hand("Bob", "Sideslip")),
    );
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, ids(engine).find((x) => x.includes("poker"))!);
    drive(engine, combatOver(state), ["play:Sideslip"]);
    expect([blood(state, "M"), inPlay(state, "poker")]).toEqual([7, true]);
  });

  describe("every way that a Fortitude card prevents it later", () => {
    // Each of these prevents from something the card left behind.
    it("2 points each round (Tranquility Shield)", () => {
      const { state, engine } = intoCombat(all(onIt("V1", "poker", POKER), FOR, as("M", { clan: "Salubri" }), hand("Bob", "Tranquility Shield")));
      drive(engine, strikeTime(engine, "Alice"), ["play:Tranquility Shield:superior:M"]);
      pick(engine, ids(engine).find((x) => x.includes("poker"))!);
      drive(engine, combatOver(state), ["prevent:credit"]);
      expect([prevented(state, "M"), inPlay(state, "poker")]).toEqual([[1, 1], false]);
    });

    it("everything for the round (Skin of Steel and Rolling with the Punches, superior)", () => {
      for (const card of ["Skin of Steel", "Rolling with the Punches"]) {
        // Each burns 1 blood of M's, and prevents the 2 damage.
        const done = answer(all(FOR, hand("Bob", card)), `play:${card}:superior:M`);
        expect(done, card).toMatchObject({ burned: true, lost: 1, prevented: [2] });
      }
    });

    it("a later strike in that round, which never reaches the damage window", () => {
      // The first strike is by hand, and Poker is the additional one.
      const { state, engine } = intoCombat(
        all(
          onIt("V1", "poker", POKER),
          as("V1", { disciplines: { cel: "superior" } }),
          FOR,
          hand("Alice", "Blur"),
          hand("Bob", "Skin of Steel"),
        ),
      );
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, "play:Blur:basic");
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, "strike:hand");
      drive(engine, () => offered(engine, "play:Skin of Steel:superior:M"));
      pick(engine, "play:Skin of Steel:superior:M");
      drive(engine, strikeTime(engine, "Alice"));
      expect(inPlay(state, "poker")).toBe(true);
      pick(engine, "ability:Poker");
      let asked = false;
      drive(engine, () => { asked ||= hurt(state, "M")(); return combat(state) === undefined; });
      expect([asked, prevented(state, "M"), inPlay(state, "poker")]).toEqual([false, [1, 2], false]);
    });

    it("the initial strike of a later round, for a blood (Superior Mettle, superior)", () => {
      const { state, engine } = intoCombat(all(onIt("V1", "poker", POKER), FOR, hand("Bob", "Superior Mettle")));
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, "strike:hand");
      drive(engine, () => offered(engine, "play:Superior Mettle:superior:M"));
      pick(engine, "play:Superior Mettle:superior:M");
      combat(state)!.presses.acting = 1;
      drive(engine, () => combat(state)?.round === 2 && strikeTime(engine, "Alice")(), ["press:continue"]);
      expect(inPlay(state, "poker")).toBe(true);
      pick(engine, ids(engine).find((x) => x.includes("poker"))!);
      drive(engine, combatOver(state), ["prevent:initialStrike"]);
      // 1 blood for the card and 1 for the prevention, and none to a strike.
      expect([inPlay(state, "poker"), blood(state, "M"), prevented(state, "M")]).toEqual([false, 5, [1, 2]]);
    });

    it("damage to that minion prevented from outside the combat (Touch of Valeren, superior)", () => {
      const touch = all(FOR, as("W", { disciplines: { for: "superior" }, blood: 5, clan: "Salubri" }), hand("Bob", "Touch of Valeren"));
      const done = answer(touch, "play:Touch of Valeren:superior:W");
      expect(done).toMatchObject({ burned: true, lost: 0 });
    });
  });

  it("each built effect that prevents and requires Fortitude names it", () => {
    // A guard for the next one: every way of preventing damage goes through a
    // record of what its card required. If this list grows, check that the new
    // effect reaches `lowerDamage` with it, and add a case above.
    const kinds = new Set(
      cardSpecs.flatMap((c) =>
        c.modes
          .filter((m) => JSON.stringify(m.discipline).includes('"for"'))
          .flatMap((m) => m.effects)
          .map((e) => e.kind)
          .filter((k) => /prevent|initialStrikeBuy/i.test(k)),
      ),
    );
    expect([...kinds].sort()).toMatchInlineSnapshot(`
      [
        "initialStrikeBuy",
        "prevent",
        "preventAll",
        "preventAllThisRound",
        "preventEachRound",
        "preventForOther",
      ]
    `);
  });

  it("the bot equips it, and strikes with it", () => {
    const { engine } = board(hand("Alice", POKER));
    expect(score(engine, "play:Poker")).toBeGreaterThan(0);
    const fight = intoCombat(onIt("V1", "poker", POKER));
    drive(fight.engine, strikeTime(fight.engine, "Alice"));
    expect(bot(fight.engine)).toContain("poker");
  });
});

// ---------------------------------------------------------------------------

describe("Brick Laying (100253): burn a haven, or lock an ally or younger vampire", () => {
  /** V1 has capacity 8 and Potence at `level`. M is older, and N younger. */
  function table(level: "basic" | "superior", tweak: Tweak = () => {}) {
    return board(
      all(
        as("V1", { disciplines: { pot: level }, capacity: 8 }),
        as("M", { capacity: 9 }),
        as("W", { capacity: 5, blood: 3 }),
        as("N", { capacity: 8 }),
        hand("Alice", BRICK),
        tweak,
      ),
    );
  }
  const targets = (engine: VtesEngine, level: string): string[] =>
    engine.decision()!.options.flatMap((o) =>
      o.kind === "playCard" && o.id.startsWith(`play:${BRICK}`) && o.id.includes(`:${level}`) ? [o.params["target"]!] : [],
    ).sort();
  /** V1 does it to `target`, and nobody blocks. */
  function lay(level: "basic" | "superior", target: string, tweak: Tweak = () => {}) {
    const { state, engine } = table(level, tweak);
    const o = engine.decision()!.options.find(
      (x) => x.kind === "playCard" && x.id.includes(`:${level}`) && x.params["target"] === target,
    );
    if (!o) throw new Error(`no ${target}: ${ids(engine).join(", ")}`);
    pick(engine, o.id);
    drive(engine, minionPhase(engine, "Alice"));
    return { state, engine };
  }

  it("[pot] locks an ally or a younger vampire, of any other Methuselah", () => {
    const { engine } = table("basic", all(ally("A1", "Bob"), ally("Mine", "Alice"), vamp("Y", "Alice", { capacity: 2 })));
    // Not M or N, who aren't younger, and not Alice's own (Ⓓ).
    expect(targets(engine, "basic")).toEqual(["A1", "W"]);
    const { state } = lay("basic", "W");
    expect([must(state, "W").locked, blood(state, "W"), must(state, "M").locked]).toEqual([true, 3, false]);
  });

  it("names a vampire in torpor, and not a locked one, whom locking does nothing to", () => {
    expect(targets(table("basic", as("W", { inTorpor: true })).engine, "basic")).toEqual(["W"]);
    expect(targets(table("basic", as("W", { locked: true })).engine, "basic")).toEqual([]);
    // [POT] still inflicts the damage.
    expect(targets(table("superior", as("W", { locked: true })).engine, "superior")).toEqual(["W"]);
  });

  it("is directed at that minion's Methuselah, who alone can block", () => {
    const { state, engine } = table("basic", ally("A2", "Carol"));
    pick(engine, engine.decision()!.options.find((x) => x.kind === "playCard" && x.params["target"] === "A2")!.id);
    // Announced once the card's as-played period closes.
    drive(engine, () => events(state, "ActionAnnounced").length > 0);
    expect(events(state, "ActionAnnounced").at(-1)).toMatchObject({ directed: true, target: "Carol", targetMinion: "A2" });
    const asked = new Set<string>();
    drive(engine, () => {
      if (offered(engine, "block:")) asked.add(engine.decision()!.seat);
      return minionPhase(engine, "Alice")();
    });
    expect([...asked]).toEqual(["Carol"]);
    expect(must(state, "A2").locked).toBe(true);
  });

  it("[pot] burns a haven, and doesn't lock its minion", () => {
    const { state } = lay("basic", "zaire", onIt("W", "zaire", "Zaire River Ferry"));
    expect([inPlay(state, "zaire"), must(state, "W").locked, blood(state, "W")]).toEqual([false, false, 3]);
    // A haven on an older vampire is out of reach, and so is what isn't one.
    const { engine } = table("basic", all(onIt("M", "zaire", "Zaire River Ferry"), onIt("W", "vest", "Kevlar Vest")));
    expect(targets(engine, "basic")).toEqual(["W"]);
  });

  it("[POT] burns a haven, and inflicts 1 damage on its minion", () => {
    const { state } = lay("superior", "bag", onIt("W", "bag", "Body Bag"));
    expect([inPlay(state, "bag"), must(state, "W").locked, blood(state, "W")]).toEqual([false, false, 2]);
    expect(taken(state, "W")).toEqual([[1, false]]);
  });

  it("[pot] burns Secure Haven, and [POT] can't (owner)", () => {
    // Played as the card is, so that the entry is the one a game makes.
    const secured: Tweak = all(as("W", {}), onIt("W", "haven", "Secure Haven", { tags: ["Secure Haven", "location", "haven"] }));
    const { engine } = table("superior", secured);
    expect(targets(engine, "basic")).toEqual(["haven"]);
    expect(targets(engine, "superior")).toEqual([]);
    expect(inPlay(lay("basic", "haven", secured).state, "haven")).toBe(false);
  });

  it("Secure Haven enters play as a haven", () => {
    const { state, engine } = board(
      all(hand("Alice", "Secure Haven"), (s) => void Object.assign(s.frames[0]!, { phase: "master", masterActionsLeft: 1 })),
    );
    pick(engine, "play:Secure Haven");
    drive(engine, () => must(state, "V1").attached.length > 0);
    expect(must(state, "V1").attached[0]!.tags).toContain("haven");
  });

  it("[POT] locks and inflicts 1 damage, and an ally it burns is burned by a Ⓓ action [ANK 20220507]", () => {
    const hit = lay("superior", "W").state;
    expect([must(hit, "W").locked, blood(hit, "W")]).toEqual([true, 2]);
    // Young Bloods gives 2 blood to the vampire that burns it as an action.
    const { state } = lay("superior", "yb", all(ally("yb", "Bob", 1), onIt("yb", "yb", "Young Bloods"), as("V1", { blood: 3 })));
    expect(seat(state, "Bob").minions.map((m) => m.id)).not.toContain("yb");
    expect(blood(state, "V1")).toBe(5);
  });

  it("does nothing to a target that has gone, or is no longer younger", () => {
    const { state, engine } = table("superior");
    pick(engine, engine.decision()!.options.find((x) => x.kind === "playCard" && x.id.includes(":superior") && x.params["target"] === "W")!.id);
    must(state, "W").capacity = 9;
    drive(engine, minionPhase(engine, "Alice"));
    expect([must(state, "W").locked, blood(state, "W")]).toEqual([false, 3]);
  });

  it("the bot goes for the prey's unlocked minion first", () => {
    const { engine } = table("basic", all(ally("A1", "Bob"), ally("A2", "Carol")));
    const price = (t: string) => score(engine, engine.decision()!.options.find((x) => x.kind === "playCard" && x.params["target"] === t)!.id);
    expect(price("A1")).toBeGreaterThan(price("A2"));
    const sup = table("superior", all(ally("A1", "Bob", 4), ally("Held", "Bob", 4), as("W", { capacity: 9 }), (s) => { must(s, "Held").locked = true; }));
    const of = (t: string) => score(sup.engine, sup.engine.decision()!.options.find((x) => x.kind === "playCard" && x.id.includes(":superior") && x.params["target"] === t)!.id);
    expect(of("A1")).toBeGreaterThan(of("Held"));
  });
});

// ---------------------------------------------------------------------------

describe("Deploy the Hand (100525): target counters", () => {
  const archbishop = (id: string): Tweak => as(id, { title: "archbishop", sect: "sabbat" });
  const holds = (...who: string[]): Tweak => (s) => {
    for (const w of who) seat(s, w).counters = { target: { count: 1, card: DEPLOY, by: "Alice" } };
  };
  const refOf = (s: GameState) => s.frames.find((f): f is ReferendumFrame => f.kind === "referendum");
  const countered = (s: GameState): string[] => s.seats.filter((x) => x.counters?.["target"]).map((x) => x.id);
  /** Alice's V1, an archbishop, calls it, up to the choice of its terms. */
  function called(tweak: Tweak = () => {}) {
    const { state, engine } = board(all(archbishop("V1"), hand("Alice", DEPLOY), tweak));
    pick(engine, `play:${DEPLOY}`);
    drive(engine, () => offered(engine, "terms:"));
    return { state, engine };
  }
  /** `who`'s own unlock phase, from its start. */
  function unlock(who: string, tweak: Tweak = () => {}) {
    const { state, engine } = board(
      // With a library, nobody is offered a withdrawal (p. 38).
      all(tweak, (s) => s.seats.forEach((x) => stock(s, x.id, 30)), (s) =>
        void Object.assign(s.frames[0]!, { seat: who, phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false }),
      ),
    );
    return { state, engine };
  }
  const HURT = `choice:${DEPLOY}:seatCounter:target:seatCounterDamage:`;
  const EDGE = `ability:${DEPLOY}:`;

  it("needs a ready archbishop, cardinal, or regent, and not a priscus", () => {
    const can = (title: string) =>
      offered(board(all(as("V1", { title: title as "bishop", sect: "sabbat" }), hand("Alice", DEPLOY))).engine, `play:${DEPLOY}`);
    expect(["archbishop", "cardinal", "regent"].map(can)).toEqual([true, true, true]);
    expect(["bishop", "priscus"].map(can)).toEqual([false, false]);
  });

  it("Matteus can call it for 1 more blood, and not with none", () => {
    const matteus = (n: number) =>
      board(all((s) => asVampire(s, "V1", "Matteus, Flesh Sculptor (G2)"), as("V1", { title: "bishop", sect: "sabbat", blood: n }), hand("Alice", DEPLOY)));
    const { state, engine } = matteus(3);
    pick(engine, `play:${DEPLOY}`);
    drive(engine, () => offered(engine, "terms:"));
    expect(blood(state, "V1")).toBe(2);
    expect(offered(matteus(0).engine, `play:${DEPLOY}`)).toBe(false);
  });

  it("chooses one or more Methuselahs, yourself included, who have no target counter", () => {
    const terms = (tweak?: Tweak) => ids(called(tweak).engine).filter((x) => x.startsWith("terms:"));
    expect(terms().sort()).toEqual(
      ["Alice", "Bob", "Carol", "Alice,Bob", "Alice,Carol", "Bob,Carol", "Alice,Bob,Carol"].map((x) => `terms:${x}`).sort(),
    );
    expect(terms(holds("Bob")).sort()).toEqual(["terms:Alice", "terms:Alice,Carol", "terms:Carol"]);
  });

  it("can't be called when everybody has one [LSJ 20100129]", () => {
    const { engine } = board(all(archbishop("V1"), hand("Alice", DEPLOY), holds("Alice", "Bob", "Carol")));
    expect(offered(engine, `play:${DEPLOY}`)).toBe(false);
  });

  it("gives each a counter when it passes, and nothing when it fails, and is in the ash heap", () => {
    const run = (vote: string) => {
      const { state, engine } = called();
      pick(engine, "terms:Bob,Carol");
      drive(engine, () => refOf(state) === undefined, [`vote:V1:${vote}`]);
      return state;
    };
    const passed = run("for");
    expect(countered(passed)).toEqual(["Bob", "Carol"]);
    expect(seat(passed, "Bob").counters).toEqual({ target: { count: 1, card: DEPLOY, by: "Alice" } });
    expect(inPlay(passed, "Alice-h0")).toBe(false);
    expect(seat(passed, "Alice").ashHeap?.map((c) => c.name) ?? []).toContain(DEPLOY);
    expect(countered(run("against"))).toEqual([]);
  });

  it("asks that Methuselah for a ready minion in their own unlock phase, each time, and nobody else", () => {
    const { state, engine } = unlock("Bob", all(holds("Bob"), as("W", { inTorpor: true }), vamp("X", "Bob", { blood: 1 }), ally("A1", "Bob")));
    drive(engine, () => offered(engine, HURT));
    // It's mandatory. W is in torpor, so not ready.
    expect(engine.decision()!.seat).toBe("Bob");
    expect(ids(engine).sort()).toEqual([`${HURT}A1`, `${HURT}M`, `${HURT}X`]);
    pick(engine, `${HURT}M`);
    expect(blood(state, "M")).toBe(5);
    expect(countered(state)).toEqual(["Bob"]);
    // Once a phase, and not in Carol's turn, but again in Bob's next one.
    drive(engine, () => offered(engine, HURT), ["hunt:", "end"]);
    expect(engine.decision()!.seat).toBe("Bob");
    expect(events(state, "TurnBegan").map((e) => e.seat)).toEqual(["Carol", "Alice", "Bob"]);
  });

  it("nothing prevents the damage: a vampire with 1 blood goes to torpor", () => {
    const { state, engine } = unlock("Bob", all(holds("Bob"), as("M", { blood: 1, disciplines: { for: "superior" } }), hand("Bob", "Resilience")));
    drive(engine, () => offered(engine, HURT));
    pick(engine, `${HURT}M`);
    expect(must(state, "M").inTorpor).toBe(true);
  });

  it("with no ready minion, nothing is asked and the counter stays", () => {
    const { state, engine } = unlock("Bob", all(holds("Bob"), as("W", { inTorpor: true }), as("M", { inTorpor: true })));
    drive(engine, minionPhase(engine, "Bob"));
    expect(countered(state)).toEqual(["Bob"]);
    expect(events(state, "DamageInflicted")).toEqual([]);
  });

  it("comes after the phase's other effects, or before them if its Methuselah says so (p. 17)", () => {
    const edge: Tweak = (s) => { s.edge = "Bob"; };
    const last = unlock("Bob", all(holds("Bob"), edge));
    drive(last.engine, () => offered(last.engine, "edge:gain"));
    pick(last.engine, "edge:gain");
    pick(last.engine, "pass");
    expect(offered(last.engine, HURT)).toBe(true);

    const first = unlock("Bob", all(holds("Bob"), edge));
    drive(first.engine, () => offered(first.engine, "edge:gain"));
    pick(first.engine, `ability:${DEPLOY}:Bob-target:now`);
    pick(first.engine, `${HURT}M`);
    expect(offered(first.engine, "edge:gain")).toBe(true);
    expect(offered(first.engine, `ability:${DEPLOY}:Bob-target:now`)).toBe(false);
    drive(first.engine, minionPhase(first.engine, "Bob"));
    expect(blood(first.state, "M")).toBe(5);
  });

  describe("burning the Edge to burn the counter", () => {
    const edge = (who: string): Tweak => (s) => { s.edge = who; };

    it("in their own unlock phase, before the choice", () => {
      const { state, engine } = unlock("Bob", all(holds("Bob"), edge("Bob")));
      drive(engine, () => offered(engine, EDGE));
      pick(engine, "edge:gain");
      pick(engine, `${EDGE}Bob-target:edgeBurn`);
      expect([state.edge, countered(state), seat(state, "Bob").pool]).toEqual([null, [], 11]);
      drive(engine, minionPhase(engine, "Bob"));
      expect(events(state, "DamageInflicted")).toEqual([]);
    });

    it("in Hand Intervention's windows: their own phases, and any action", () => {
      const mine = board(all(holds("Alice"), edge("Alice")));
      pick(mine.engine, `${EDGE}Alice-target:edgeBurn`);
      expect([mine.state.edge, countered(mine.state)]).toEqual([null, []]);

      const theirs = board(all(holds("Bob"), edge("Bob")));
      pick(theirs.engine, "bleed:V1");
      drive(theirs.engine, () => offered(theirs.engine, EDGE));
      expect([theirs.engine.decision()!.seat, theirs.engine.decision()!.window.startsWith("action.")]).toEqual(["Bob", true]);
      pick(theirs.engine, EDGE);
      expect([theirs.state.edge, countered(theirs.state)]).toEqual([null, []]);
      // The action goes on.
      drive(theirs.engine, minionPhase(theirs.engine, "Alice"));
      expect(seat(theirs.state, "Bob").pool).toBe(9);
    });

    it("NEGATIVE SPACE: not without the Edge, not without a counter, and not in combat", () => {
      expect(offered(board(holds("Alice")).engine, EDGE)).toBe(false);
      expect(offered(board(edge("Alice")).engine, EDGE)).toBe(false);
      expect(offered(board(all(holds("Bob"), edge("Alice"))).engine, EDGE)).toBe(false);
      const { state, engine } = intoCombat(all(holds("Alice", "Bob"), edge("Bob")));
      let seen = false;
      drive(engine, () => {
        seen ||= combat(state) !== undefined && offered(engine, EDGE);
        return combat(state) === undefined;
      });
      expect(seen).toBe(false);
    });
  });

  describe("the bot", () => {
    it("never chooses itself, votes against a counter of its own, and for its prey's", () => {
      const { engine } = called();
      const best = bot(engine);
      expect(best).toContain("Bob");
      expect(best).not.toContain("Alice");
      const vote = (terms: string) => {
        const { state, engine: e } = called(as("M", { title: "prince", sect: "camarilla" }));
        pick(e, terms);
        drive(e, () => e.decision()?.seat === "Bob" && refOf(state)?.step === "polling" && offered(e, "vote:M"));
        return bot(e);
      };
      expect(vote("terms:Bob")).toContain("against");
      expect(vote("terms:Carol")).toContain("for");
    });

    it("hurts the minion with the most to spare", () => {
      const { engine } = unlock("Bob", all(holds("Bob"), as("W", { blood: 1 }), as("M", { blood: 6 }), ally("A1", "Bob", 4), vamp("X", "Bob", { blood: 2 })));
      drive(engine, () => offered(engine, HURT));
      expect(bot(engine)).toBe(`${HURT}M`);
      expect(score(engine, `${HURT}X`)).toBeGreaterThan(score(engine, `${HURT}W`));
    });

    it("burns the Edge in its own unlock phase, after the pool, and not before or for nobody", () => {
      const { engine } = unlock("Bob", all(holds("Bob"), (s) => { s.edge = "Bob"; }));
      drive(engine, () => offered(engine, "edge:gain"));
      expect(bot(engine)).toBe("edge:gain");
      pick(engine, "edge:gain");
      expect(bot(engine)).toBe(`${EDGE}Bob-target:edgeBurn`);
      const later = board(all(holds("Alice"), (s) => { s.edge = "Alice"; }));
      expect(score(later.engine, EDGE)).toBeLessThan(score(later.engine, "bleed:V1"));
      const alone = unlock("Bob", all(holds("Bob"), as("W", { inTorpor: true }), as("M", { inTorpor: true }), (s) => { s.edge = "Bob"; }));
      drive(alone.engine, () => offered(alone.engine, EDGE));
      expect(score(alone.engine, `${EDGE}Bob-target:edgeBurn`)).toBeLessThan(0);
    });
  });
});

// ---------------------------------------------------------------------------

describe("an ability's prevention logs only what it prevented", () => {
  const stopped = (state: GameState, engine: VtesEngine, use: string): number[] => {
    drive(engine, () => offered(engine, use));
    pick(engine, use);
    drive(engine, combatOver(state));
    return prevented(state, "M");
  };

  it("The Vozhd of Szczecin's 2, against a strike for 1", () => {
    const VOZHD = "The Vozhd of Szczecin";
    const { state, engine } = intoCombat(
      all(as("M", { kind: "ally", blood: 5, capacity: 5 }), onIt("M", "M", VOZHD), hand("Bob", "Claws of the Dead")),
    );
    expect(stopped(state, engine, `ability:${VOZHD}:M:preventdiscard`)).toEqual([1]);
    expect(blood(state, "M")).toBe(5);
  });

  it("Kevlar Vest's 1, against a strike for 2, still logs all that it prevents", () => {
    const { state, engine } = intoCombat(all(as("V1", { strength: 2 }), onIt("M", "vest", "Kevlar Vest")));
    expect(stopped(state, engine, "ability:Kevlar Vest")).toEqual([1]);
    expect(blood(state, "M")).toBe(6);
  });

  it("Kevlar Vest's 2 from a gun, against the last 1 of it", () => {
    // Assault Rifle does 4. Soak prevents 2, and Resilience 1.
    const { state, engine } = intoCombat(
      all(
        onIt("V1", "gun", "Assault Rifle"),
        onIt("M", "vest", "Kevlar Vest"),
        as("M", { disciplines: { for: "basic" } }),
        hand("Bob", "Soak", "Resilience"),
      ),
    );
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:Assault Rifle");
    for (const card of ["Soak", "Resilience"]) {
      drive(engine, () => offered(engine, `play:${card}`));
      pick(engine, `play:${card}`);
    }
    expect(stopped(state, engine, "ability:Kevlar Vest")).toEqual([2, 1, 1]);
    expect(blood(state, "M")).toBe(7);
  });
});
