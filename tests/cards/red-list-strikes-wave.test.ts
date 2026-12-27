/**
 * Bundle J, wave J5 (docs/red-list-design.md §1, §8): strikes and damage.
 * Anastasz di Zagreb (200078), Juggler (200733), and Jaroslav Pascek
 * (200678).
 *
 * In every fixture it is Alice's turn; her prey is Bob (W and M), whose prey
 * is Carol (N). Alice's V1 bleeds, and M blocks. Both have 7 blood and
 * strength 1.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { standingVotes } from "../../src/engine/derived.ts";
import type { ActionFrame, CombatFrame, GameState, VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, combat, combatOver, drive, events, give, ids, intoCombat, must, offered, pick,
  seat, strikeTime, taken,
} from "./block-combat.ts";

type Tweak = (s: GameState) => void;
const all =
  (...tweaks: Tweak[]): Tweak =>
  (s) => tweaks.forEach((t) => t(s));
const cf = (s: GameState): CombatFrame => combat(s)!;
const idle = (s: GameState) => (): boolean => s.frames.length === 1;
const inStep = (s: GameState, step: CombatFrame["step"], round = 1) => (): boolean =>
  combat(s)?.step === step && cf(s).round === round;
const score = (state: GameState, engine: VtesEngine, id: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(id));
  if (!o) throw new Error(`no ${id} in ${ids(engine).join(", ")}`);
  return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(state, dp.seat));
};

// ---------------------------------------------------------------------------

describe("Anastasz di Zagreb (200078)", () => {
  const anastasz: Tweak = (s) => {
    asVampire(s, "V1", "Anastasz di Zagreb (G3)");
    Object.assign(must(s, "V1"), { sect: "camarilla", title: "justicar", clan: "Tremere" });
  };
  const justicar = (id: string): Tweak => (s) =>
    void Object.assign(must(s, id), { sect: "camarilla", title: "justicar" });
  /** The votes he casts for his own referendum. */
  const casts = (tweak: Tweak = () => {}): number | undefined => {
    const { state, engine } = board(all(anastasz, (s) => give(s, "Alice", "Kine Resources Contested"), tweak));
    pick(engine, "play:Kine Resources Contested:");
    drive(engine, idle(state), ["vote:V1:for", "terms:"]);
    return events(state, "VoteCast").find((e) => e.source === "V1")?.count;
  };

  it("has 3 votes alone, and 2 while another justicar is ready, whoever controls it", () => {
    expect(casts()).toBe(3);
    expect(casts(justicar("M"))).toBe(2);
    expect(casts((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { sect: "camarilla", title: "justicar" }));
    })).toBe(2);
    // "1 fewer", however many there are.
    expect(casts(all(justicar("M"), justicar("N")))).toBe(2);
  });

  it.each<[string, Tweak]>([
    ["in torpor", all(justicar("M"), (s) => (must(s, "M").inTorpor = true))],
    ["whose title is dormant", all(justicar("M"), (s) => (must(s, "M").sect = "anarch"))],
    ["who is only a prince", (s) => void Object.assign(must(s, "M"), { sect: "camarilla", title: "prince" })],
  ])("NEGATIVE: not for a vampire %s", (_, tweak) => {
    expect(casts(tweak)).toBe(3);
  });

  it("the other justicar keeps 3, and only his JUSTICAR title loses the vote", () => {
    const { state } = board(all(anastasz, justicar("M")));
    expect(standingVotes(state, must(state, "V1"))).toBe(2);
    expect(standingVotes(state, must(state, "M"))).toBe(3);
    // As a prince, he has a prince's 2 votes, whoever else is one.
    for (const id of ["V1", "N"]) Object.assign(must(state, id), { sect: "camarilla", title: "prince" });
    expect(standingVotes(state, must(state, "V1"))).toBe(2);
    // With a dormant title he has none, not -1.
    Object.assign(must(state, "V1"), { title: "justicar", sect: "anarch" });
    expect(standingVotes(state, must(state, "V1"))).toBe(0);
  });

  it("steals 1 blood at long range, or 1 life from an ally, and it's no damage", () => {
    const { state, engine } = intoCombat(all(anastasz, (s) => (must(s, "V1").blood = 5)));
    drive(engine, strikeTime(engine, "Alice"));
    cf(state).range = "long";
    pick(engine, "ability:Anastasz di Zagreb (G3):V1:strike");
    drive(engine, inStep(state, "press"));
    expect([blood(state, "V1"), blood(state, "M")]).toEqual([6, 6]);
    expect(taken(state, "M")).toEqual([]);

    const ally = intoCombat(all(anastasz, (s) => {
      must(s, "V1").blood = 5;
      Object.assign(must(s, "M"), { kind: "ally", blood: 3, capacity: 3 });
    }));
    drive(ally.engine, strikeTime(ally.engine, "Alice"));
    pick(ally.engine, "ability:Anastasz di Zagreb (G3):V1:strike");
    cf(ally.state).range = "long";
    drive(ally.engine, inStep(ally.state, "press"));
    expect([blood(ally.state, "V1"), blood(ally.state, "M")]).toEqual([6, 2]);
  });
});

// ---------------------------------------------------------------------------

describe("Juggler (200733)", () => {
  const DODGE = "ability:Juggler (G3):V1:grantstrike";
  const juggler: Tweak = (s) => asVampire(s, "V1", "Juggler (G3)");
  /** Alice's strike, at this range. */
  const striking = (range: "close" | "long", tweak: Tweak = () => {}, combatTweak: (c: CombatFrame) => void = () => {}) => {
    const { state, engine } = intoCombat(all(juggler, tweak));
    drive(engine, strikeTime(engine, "Alice"));
    cf(state).range = range;
    combatTweak(cf(state));
    return { state, engine };
  };

  it("at long range, 1 blood buys a dodge and one additional strike", () => {
    const { state, engine } = striking("long", (s) => {
      attach(s, "V1", "g1", ".44 Magnum");
      attach(s, "M", "g2", ".44 Magnum");
    });
    pick(engine, DODGE);
    expect(blood(state, "V1")).toBe(6);
    // Choosing it is the strike: Bob is next to choose.
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, "ability:.44 Magnum:g2:strike");
    drive(engine, () => cf(state).strikeRound === "additional" && strikeTime(engine, "Alice")());
    expect(blood(state, "V1")).toBe(6);
    expect(offered(engine, DODGE)).toBe(false);
    pick(engine, "ability:.44 Magnum:g1:strike");
    drive(engine, inStep(state, "press"));
    // One additional strike, his alone.
    expect(taken(state, "M")).toEqual([[2, false]]);
    expect(taken(state, "V1")).toEqual([]);
    expect(cf(state).usedLimitedAddl).toEqual({ acting: true, opposing: false });
  });

  it("only once each COMBAT, not once each round", () => {
    const { state, engine } = striking("long");
    pick(engine, DODGE);
    drive(engine, inStep(state, "press"));
    cf(state).presses.acting = 1;
    drive(engine, () => cf(state).round === 2 && strikeTime(engine, "Alice")(), ["press:continue"]);
    cf(state).range = "long";
    expect(ids(engine)).toEqual(["strike:hand"]);
  });

  /** A vampire at 0 blood must hunt (p. 21), so his blood goes in combat. */
  const spent = (state: GameState): void => void (must(state, "V1").blood = 0);
  it.each<[string, "close" | "long", Tweak, ((c: CombatFrame) => void) | "no blood"]>([
    ["at close range", "close", () => {}, () => {}],
    ["with no blood", "long", () => {}, "no blood"],
    // "The additional strike is not optional" [ANK 20220204].
    ["with his limited additional strike used", "long", () => {}, (c) => (c.usedLimitedAddl.acting = true)],
    // [LSJ 20011214-5]
    ["when he can't use additional strikes", "long", () => {},
      (c) => (c.noAdditionalStrikes = { acting: true, opposing: false })],
    ["when only hand strikes can be used", "long", () => {}, (c) => (c.handStrikesOnly = true)],
  ])("NEGATIVE: not %s", (_, range, tweak, combatTweak) => {
    expect(offered(striking("long").engine, DODGE)).toBe(true);
    const got = striking(range, tweak, combatTweak === "no blood" ? undefined : combatTweak);
    if (combatTweak === "no blood") spent(got.state);
    expect(offered(got.engine, DODGE)).toBe(false);
  });

  it("NEGATIVE: not as an additional strike, as with a card that gives one", () => {
    const { state, engine } = striking("long", () => {}, (c) => (c.additionalStrikes.acting = 1));
    pick(engine, "strike:hand");
    drive(engine, () => cf(state).strikeRound === "additional" && strikeTime(engine, "Alice")());
    expect(ids(engine)).toEqual(["strike:hand"]);
  });

  const range = (state: GameState, engine: VtesEngine, round = 1) => (): boolean =>
    engine.decision()?.seat === "Alice" && inStep(state, "range", round)();

  it("burns 1 blood for one maneuver each COMBAT, apart from the strike", () => {
    const { state, engine } = intoCombat(all(juggler));
    drive(engine, range(state, engine));
    expect(ids(engine)).toEqual(["pass", "maneuver:blood"]);
    pick(engine, "maneuver:blood");
    expect([blood(state, "V1"), cf(state).range]).toEqual([6, "long"]);
    drive(engine, strikeTime(engine, "Alice"));
    // The strike is still there, for another blood.
    pick(engine, DODGE);
    expect(blood(state, "V1")).toBe(5);
    drive(engine, inStep(state, "press"));
    cf(state).presses.acting = 1;
    drive(engine, range(state, engine, 2), ["press:continue"]);
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("NEGATIVE: no maneuver with no blood, under a bar on maneuvers, or for the other minion", () => {
    const empty = intoCombat(juggler);
    spent(empty.state);
    drive(empty.engine, range(empty.state, empty.engine));
    expect(ids(empty.engine)).toEqual(["pass"]);
    const barred = intoCombat(juggler);
    cf(barred.state).restrict.acting.maneuver = true;
    drive(barred.engine, range(barred.state, barred.engine));
    expect(ids(barred.engine)).toEqual(["pass"]);
    const { state, engine } = intoCombat(juggler);
    drive(engine, () => engine.decision()?.seat === "Bob" && inStep(state, "range")());
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("a bot dodges only a gun that reaches, and never with its last blood", () => {
    const gun: Tweak = (s) => void attach(s, "M", "g2", ".44 Magnum");
    const shot = striking("long", gun);
    expect(score(shot.state, shot.engine, DODGE)).toBeGreaterThan(score(shot.state, shot.engine, "strike:hand"));
    const fists = striking("long");
    expect(score(fists.state, fists.engine, DODGE)).toBeLessThan(score(fists.state, fists.engine, "strike:hand"));
    const last = striking("long", all(gun, (s) => (must(s, "V1").blood = 1)));
    expect(score(last.state, last.engine, DODGE)).toBeLessThan(score(last.state, last.engine, "strike:hand"));
  });
});

// ---------------------------------------------------------------------------

describe("Jaroslav Pascek (200678)", () => {
  const CLAWS = "Bang Nakh — Tiger's Claws";
  const jaroslav = (id: string): Tweak => (s) => asVampire(s, id, "Jaroslav Pascek (G3)");

  /** "Strike: strength aggravated damage." */
  const dagger: Tweak = (s) => void attach(s, "V1", "w1", "Sengir Dagger");

  /** V1 strikes with `strike`, and this is what M takes. */
  const hits = (tweak: Tweak, strike: string, combatTweak: (c: CombatFrame) => void = () => {}) => {
    const { state, engine } = intoCombat(tweak);
    drive(engine, strikeTime(engine, "Alice"));
    combatTweak(cf(state));
    pick(engine, strike);
    drive(engine, () => combatOver(state)() || inStep(state, "press")());
    return taken(state, "M");
  };

  it("adds 2 to a melee weapon's strike, in one packet of its type", () => {
    const claws: Tweak = (s) => void attach(s, "V1", "w1", CLAWS);
    expect(hits(claws, `ability:${CLAWS}`)).toEqual([[3, false]]);
    expect(hits(all(jaroslav("V1"), claws), `ability:${CLAWS}`)).toEqual([[5, false]]);
    // Aggravated damage stays aggravated, all of it [RTR 19970630].
    expect(hits(all(jaroslav("V1"), dagger), "ability:Sengir Dagger")).toEqual([[3, true]]);
  });

  it("NEGATIVE: nothing with bare hands, a gun, or a melee weapon that the other minion holds", () => {
    expect(hits(jaroslav("V1"), "strike:hand")).toEqual([[1, false]]);
    expect(hits(all(jaroslav("V1"), (s) => void attach(s, "V1", "w1", ".44 Magnum")), "ability:.44 Magnum"))
      .toEqual([[2, false]]);
    expect(hits(all(jaroslav("M"), (s) => void attach(s, "V1", "w1", CLAWS)), `ability:${CLAWS}`)).toEqual([[3, false]]);
  });

  it("NEGATIVE: nothing on a strike that deals no damage [RTR 19960221], or that doesn't reach", () => {
    const claws = all(jaroslav("V1"), (s) => void attach(s, "V1", "w1", CLAWS));
    expect(hits(all(jaroslav("V1"), dagger, (s) => (must(s, "V1").strength = 0)), "ability:Sengir Dagger")).toEqual([]);
    expect(hits(claws, `ability:${CLAWS}`, (c) => (c.range = "long"))).toEqual([]);
  });

  it.each<[string, string]>([["V1", "M"], ["M", "V1"]])(
    "keeps the bonus when the opposing strike destroys the weapon at the same moment (%s has it)",
    (him, foe) => {
      const who = { V1: "Alice", M: "Bob" } as Record<string, string>;
      const { state, engine } = intoCombat(all(jaroslav(him), (s) => {
        attach(s, him, "w1", CLAWS);
        must(s, foe).disciplines = { pot: "basic" };
        give(s, who[foe]!, "Fractured Armament");
      }));
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, him === "V1" ? `ability:${CLAWS}` : "play:Fractured Armament");
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, him === "M" ? `ability:${CLAWS}` : "play:Fractured Armament");
      drive(engine, () => combatOver(state)() || inStep(state, "press")());
      expect(must(state, him).attached.map((p) => p.card.id)).not.toContain("w1");
      expect(taken(state, foe)).toEqual([[5, false]]);
    },
  );

  it("has +1 intercept, so a hunt at +1 stealth doesn't get past him", () => {
    const blocks = (tweak: Tweak): boolean => {
      const { state, engine } = board(tweak);
      pick(engine, "hunt:V1");
      drive(engine, () => combat(state) !== undefined || idle(state)(), ["block:M"]);
      return combat(state) !== undefined;
    };
    expect(blocks(jaroslav("M"))).toBe(true);
    expect(blocks(() => {})).toBe(false);
  });

  // The action.
  const EACH = "act:Jaroslav Pascek (G3):V1:granted:V1:damageeach";
  const sabbat = (...who: string[]): Tweak => (s) => who.forEach((id) => (must(s, id).sect = "sabbat"));
  /** Bob gets X as well, a third vampire. */
  const third: Tweak = (s) => void seat(s, "Bob").minions.push(makeMinion("X", "Bob", { blood: 5, sect: "sabbat" }));
  const action = (s: GameState): ActionFrame | undefined => s.frames.find((f): f is ActionFrame => f.kind === "action");
  /** Take the action, and let it succeed. */
  const act = (tweak: Tweak, midway: Tweak = () => {}) => {
    const { state, engine } = board(all(jaroslav("V1"), tweak));
    pick(engine, EACH);
    const frame = action(state)!;
    const at = { directed: frame.directed, target: frame.target, minions: frame.targetMinions ?? [frame.targetMinion] };
    midway(state);
    drive(engine, idle(state));
    const hit = events(state, "DamageInflicted").map((e) => [e.minion, e.amount, e.aggravated, e.source]);
    return { state, engine, at, hit };
  };

  it("inflicts 1 damage on each Sabbat vampire of his prey, in torpor too, as an action directed at the prey", () => {
    const { state, at, hit } = act(all(sabbat("W", "M"), third, (s) => (must(s, "X").inTorpor = true)));
    expect(at).toEqual({ directed: true, target: "Bob", minions: ["W", "M", "X"] });
    expect(hit).toEqual([["W", 1, false, "V1"], ["M", 1, false, "V1"], ["X", 1, false, "V1"]]);
    expect(must(state, "V1").locked).toBe(true);
    expect(blood(state, "M")).toBe(6);
  });

  it("only Bob can block it, even with one vampire to hit", () => {
    const { state, engine } = board(all(jaroslav("V1"), sabbat("W")));
    pick(engine, EACH);
    expect(action(state)).toMatchObject({ directed: true, target: "Bob", targetMinion: "W" });
    const blockers = new Set<string>();
    drive(engine, () => {
      if (offered(engine, "block:")) blockers.add(engine.decision()!.seat);
      return idle(state)();
    });
    expect([...blockers]).toEqual(["Bob"]);
    const blocked = board(all(jaroslav("V1"), sabbat("W")));
    pick(blocked.engine, EACH);
    drive(blocked.engine, idle(blocked.state), ["block:M"]);
    expect(taken(blocked.state, "W")).toEqual([]);
  });

  it("skips a vampire in Secure Haven and hits the others [RTR 20080808]", () => {
    const { at, hit } = act(all(sabbat("W", "M"), third, (s) => void attach(s, "W", "sh", "Secure Haven", { controller: "Bob" })));
    expect(at.minions).toEqual(["M", "X"]);
    expect(hit.map(([m]) => m)).toEqual(["M", "X"]);
  });

  it("skips one that has changed sect, changed hands, or left play since, and hits the others", () => {
    const { hit } = act(all(sabbat("W", "M"), third), (s) => (must(s, "W").sect = "anarch"));
    expect(hit.map(([m]) => m)).toEqual(["M", "X"]);
    const moved = act(all(sabbat("W", "M"), third), (s) => {
      const bob = seat(s, "Bob");
      const [x] = bob.minions.splice(bob.minions.findIndex((m) => m.id === "X"), 1);
      x!.controller = "Carol";
      seat(s, "Carol").minions.push(x!);
      bob.minions.splice(bob.minions.findIndex((m) => m.id === "W"), 1);
    });
    expect(moved.hit.map(([m]) => m)).toEqual(["M"]);
  });

  it("NEGATIVE: never another sect's, an ally, another Methuselah's, or his own side's", () => {
    const { hit } = act(all(sabbat("M", "N"), (s) => {
      must(s, "W").sect = "camarilla";
      seat(s, "Bob").minions.push(makeAlly("A", "Bob", 2, { sect: "sabbat" }));
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { sect: "sabbat" }));
    }));
    expect(hit.map(([m]) => m)).toEqual(["M"]);
  });

  it.each<[string, Tweak]>([
    ["with no Sabbat vampire to hit", sabbat("N")],
    ["when all of them are in Secure Haven", all(sabbat("M"), (s) => void attach(s, "M", "sh", "Secure Haven", { controller: "Bob" }))],
    ["while he's locked", all(sabbat("M"), (s) => (must(s, "V1").locked = true))],
  ])("NEGATIVE: not offered %s", (_, tweak) => {
    expect(offered(board(all(jaroslav("V1"), sabbat("M"))).engine, EACH)).toBe(true);
    expect(offered(board(all(jaroslav("V1"), tweak)).engine, EACH)).toBe(false);
  });

  it("a bot likes it better for each vampire that it hits, and best when one goes to torpor", () => {
    const worth = (tweak: Tweak): number => {
      const { state, engine } = board(all(jaroslav("V1"), third, tweak));
      return score(state, engine, EACH);
    };
    const one = worth(() => {});
    const two = worth(sabbat("M"));
    const down = worth(all(sabbat("M"), (s) => (must(s, "M").blood = 0)));
    const torpid = worth(all(sabbat("M"), (s) => Object.assign(must(s, "M"), { blood: 0, inTorpor: true })));
    expect(two).toBeGreaterThan(one);
    expect(down).toBeGreaterThan(two);
    expect(torpid).toBe(one);
  });
});
