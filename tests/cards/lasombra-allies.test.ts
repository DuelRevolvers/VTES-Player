/**
 * Bundle G, wave G8 (docs/lasombra-design.md §1 and §8.8): minions entering
 * play. Zillah's Valley (102207), Shade (101734), Mylan Horseed (101261),
 * Jake Washington (101019), and Nocturn (101293).
 */
import { describe, expect, it } from "vitest";
import { findMinion } from "../../src/engine/index.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { currentStealth } from "../../src/engine/derived.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, strikeTime,
  taken,
} from "./block-combat.ts";

const NOCTURN = "Nocturn";
const SHADE = "Shade";
const MYLAN = "Mylan Horseed";
const JAKE = "Jake Washington";
const VALLEY = "Zillah's Valley";

/** Set the turn frame to this phase, with its automatic parts done. */
function phase(s: GameState, name: "unlock" | "master" | "influence", more: Record<string, unknown> = {}): void {
  const tf = s.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn");
  Object.assign(tf, { phase: name, ...more });
}

/** Only the turn frame is left. */
const settled = (s: GameState) => (): boolean => s.frames.every((f) => f.kind === "turn");

/** `ally` in play as its own handler puts it there. */
function inPlay(s: GameState, who: string, id: string, name: string, over: Record<string, unknown> = {}): void {
  const e = testRegistry[name]!.allyEntry!("basic");
  seat(s, who).minions.push(
    makeAlly(id, who, e.life, {
      name,
      strength: e.strength,
      bleedAmount: e.bleed,
      ...(e.disciplines ? { playsAsVampire: e.disciplines } : {}),
      ...over,
    }),
  );
  const p = attach(s, id, id, name, { statics: e.statics ?? {}, tags: e.tags ?? [] });
  p.controller = who;
}

// ---------------------------------------------------------------------------
// Zillah's Valley
// ---------------------------------------------------------------------------

describe("Zillah's Valley (102207): 4 blood to an uncontrolled vampire of capacity 8 or more", () => {
  const region = (caps: number[], who = "Alice", pool = 10) =>
    board((s) => {
      phase(s, "master", { masterActionsLeft: 1 });
      seat(s, "Alice").pool = pool;
      caps.forEach((capacity, i) =>
        seat(s, who).uncontrolled.push({
          card: makeMinion(`U${i}`, who, { capacity, blood: 0 }),
          counters: 0,
        }),
      );
      give(s, "Alice", VALLEY);
    });

  it("adds 4 and costs 5 pool, and names only vampires of capacity 8 or more", () => {
    const { state, engine } = region([8, 7, 9]);
    expect(ids(engine).filter((o) => o.startsWith(`play:${VALLEY}`))).toHaveLength(2);
    expect(ids(engine).some((o) => o.startsWith(`play:${VALLEY}`) && o.includes("U1"))).toBe(false);
    pick(engine, ids(engine).find((o) => o.startsWith(`play:${VALLEY}`) && o.includes("U0"))!);
    drive(engine, settled(state));
    expect(seat(state, "Alice").uncontrolled.map((u) => u.counters)).toEqual([4, 0, 0]);
    expect(seat(state, "Alice").pool).toBe(5);
  });

  it("isn't offered with only younger vampires there, for another Methuselah's region, or under 5 pool", () => {
    expect(offered(region([7, 5]).engine, `play:${VALLEY}`)).toBe(false);
    expect(offered(region([8], "Bob").engine, `play:${VALLEY}`)).toBe(false);
    expect(offered(region([8], "Alice", 4).engine, `play:${VALLEY}`)).toBe(false);
    expect(offered(region([8], "Alice", 5).engine, `play:${VALLEY}`)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Shade
// ---------------------------------------------------------------------------

describe("Shade (101734): a demon that hits at close range", () => {
  const employ = (level: "basic" | "superior") => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { obt: level };
      give(s, "Alice", SHADE);
    });
    pick(engine, `play:${SHADE}:${level}:V1`);
    drive(engine, settled(state));
    const p = must(state, "V1").attached.find((x) => x.card.name === SHADE);
    if (!p) throw new Error("no Shade");
    return { state, p };
  };

  it("has 2 life at basic and 3 at superior, for 1 blood, and is a demon retainer", () => {
    const low = employ("basic");
    expect(low.p.life).toBe(2);
    expect(low.p.tags).toEqual(expect.arrayContaining(["demon", "retainer"]));
    expect(blood(low.state, "V1")).toBe(6);
    expect(employ("superior").p.life).toBe(3);
  });

  /** Bob's M blocks V1, and Bob's M has the Shade. */
  const fight = (tweak: (s: GameState) => void = () => {}, prefer: string[] = []) => {
    const { state, engine } = board((s) => {
      attach(s, "M", "sh", SHADE, { life: 2, statics: { combatRoundDamage: { amount: 1, ranged: false } } });
      tweak(s);
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, () => combat(state) === undefined, prefer);
    return state;
  };

  it("inflicts 1 beside the bearer's own strike, and lands despite a dodge [PIB 20140324]", () => {
    expect(taken(fight(), "V1")).toEqual([[1, false], [1, false]]);
    // Bronwen can strike: dodge, once each combat.
    const dodged = fight((s) => asVampire(s, "V1", "Bronwen (G2)"), ["strike:dodge", "ability:Bronwen (G2)"]);
    expect(taken(dodged, "V1")).toEqual([[1, false]]);
  });

  it("inflicts nothing on Carolina, at long range, or after a strike that ends combat", () => {
    // M's own hand strike is the 1 that she takes.
    expect(taken(fight((s) => asVampire(s, "V1", "Carolina Vález (G5)")), "V1")).toEqual([[1, false]]);
    const far = fight((s) => {
      must(s, "V1").disciplines = { obt: "basic" };
      give(s, "Alice", "Fae Contortion");
    }, ["play:Fae Contortion"]);
    expect(events(far, "RangeSet").at(-1)!.range).toBe("long");
    expect(taken(far, "V1")).toEqual([]);
    const ended = fight((s) => {
      must(s, "V1").disciplines = { obt: "basic" };
      give(s, "Alice", "Shadow Body");
    }, ["play:Shadow Body"]);
    expect(taken(ended, "V1")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Mylan Horseed
// ---------------------------------------------------------------------------

describe("Mylan Horseed (101261)", () => {
  const USE = `act:${MYLAN}:my:granted:my:unlock:`;
  const table = (tweak: (s: GameState) => void = () => {}) =>
    board((s) => {
      inPlay(s, "Alice", "my", MYLAN);
      Object.assign(must(s, "V1"), { capacity: 8, locked: true, sect: "sabbat" });
      tweak(s);
    });

  it("is recruited for 1 pool as a unique changeling, and can't act that turn", () => {
    const { state, engine } = board((s) => {
      s.seats[0]!.minions[0]!.capacity = 8;
      give(s, "Alice", MYLAN);
    });
    pick(engine, `play:${MYLAN}`);
    drive(engine, settled(state));
    const m = state.seats[0]!.minions.find((x) => x.name === MYLAN)!;
    expect(m).toMatchObject({ kind: "ally", blood: 1, strength: 0, bleedAmount: 1, cannotActThisTurn: true });
    expect(m.attached[0]!.tags).toContain("changeling");
    expect(seat(state, "Alice").pool).toBe(9);
    expect(testRegistry[MYLAN]!.isUnique).toBe(true);
  });

  it("unlocks your vampire with an undirected +1 stealth action [PIB 20121028]", () => {
    const { state, engine } = table();
    pick(engine, `${USE}V1`);
    const said = events(state, "ActionAnnounced").at(-1)!;
    expect(said).toMatchObject({ acting: "my", directed: false, targetMinion: "V1" });
    expect(currentStealth(state, said.actionId)).toBe(1);
    drive(engine, settled(state));
    expect(must(state, "V1").locked).toBe(false);
    expect(must(state, "my").locked).toBe(true);
  });

  it("is directed at the controller of another Methuselah's vampire [PIB 20121028]", () => {
    const { state, engine } = table((s) => Object.assign(must(s, "N"), { capacity: 9, locked: true }));
    pick(engine, `${USE}N`);
    expect(events(state, "ActionAnnounced").at(-1)).toMatchObject({ directed: true, target: "Carol" });
    drive(engine, settled(state));
    expect(must(state, "N").locked).toBe(false);
  });

  it("isn't offered for a Camarilla vampire, one of capacity 7, an unlocked one, one in torpor, or an ally", () => {
    const over = (o: Record<string, unknown>): boolean =>
      offered(table((s) => Object.assign(must(s, "V1"), o)).engine, USE);
    expect(over({})).toBe(true);
    expect(over({ sect: "camarilla" })).toBe(false);
    expect(over({ capacity: 7 })).toBe(false);
    expect(over({ locked: false })).toBe(false);
    expect(over({ inTorpor: true })).toBe(false);
    expect(over({ kind: "ally" })).toBe(false);
  });

  it("does nothing when the vampire went to torpor first [LSJ 20070411]", () => {
    const { state, engine } = table();
    pick(engine, `${USE}V1`);
    must(state, "V1").inTorpor = true;
    drive(engine, settled(state));
    expect(must(state, "V1").locked).toBe(true);
    expect(events(state, "ActionResolved").at(-1)!.success).toBe(true);
  });

  it("can block an ally but not a vampire, and strikes: dodge once each combat", () => {
    const { state, engine } = board((s) => {
      inPlay(s, "Bob", "my", MYLAN);
      seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 3));
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "block:"));
    expect(offered(engine, "block:M")).toBe(true);
    expect(offered(engine, "block:my")).toBe(false);
    drive(engine, settled(state));
    pick(engine, "bleed:AL");
    drive(engine, strikeTime(engine, "Bob"), ["block:my"]);
    pick(engine, `ability:${MYLAN}`);
    pick(engine, "strike:dodge");
    drive(engine, () => combat(state) === undefined);
    expect(taken(state, "my")).toEqual([]);
    expect(findMinion(state, "my")).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Jake Washington
// ---------------------------------------------------------------------------

describe("Jake Washington (101019): a master that becomes an ally", () => {
  const USE = `ability:${JAKE}:jk:burnforblood:`;

  it("enters play as a mortal ally with 1 life, and can act the turn he's played (p. 22)", () => {
    const { state, engine } = board((s) => {
      phase(s, "master", { masterActionsLeft: 1 });
      give(s, "Alice", JAKE);
    });
    pick(engine, `play:${JAKE}`);
    drive(engine, settled(state));
    const jake = seat(state, "Alice").minions.find((m) => m.name === JAKE)!;
    expect(jake).toMatchObject({ kind: "ally", blood: 1, capacity: 1, strength: 0, bleedAmount: 0, cannotActThisTurn: false });
    expect(jake.attached[0]!.tags).toContain("mortal");
    expect(seat(state, "Alice").ashHeap ?? []).toEqual([]);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(offered(engine, `bleed:${jake.id}`)).toBe(true);
  });

  it("a second copy isn't offered while you control one", () => {
    const { engine } = board((s) => {
      phase(s, "master", { masterActionsLeft: 1 });
      inPlay(s, "Alice", "jk", JAKE);
      give(s, "Alice", JAKE);
    });
    expect(offered(engine, `play:${JAKE}`)).toBe(false);
  });

  const unlocking = (tweak: (s: GameState) => void = () => {}, turn = "Alice") => {
    const { state, engine } = board((s) => {
      const tf = s.frames[0]!;
      if (tf.kind !== "turn") throw new Error("no turn");
      Object.assign(tf, { phase: "unlock", seat: turn, unlockAbilitiesDone: false });
      inPlay(s, "Alice", "jk", JAKE);
      must(s, "V1").blood = 0;
      tweak(s);
    });
    return { state, engine };
  };

  it("burns to add up to 4 blood, and how much is a choice", () => {
    const { state, engine } = unlocking();
    pick(engine, `${USE}V1`);
    expect(findMinion(state, "jk")).toBeNull();
    expect(seat(state, "Alice").ashHeap?.map((c) => c.name)).toEqual([JAKE]);
    expect(ids(engine)).toEqual([1, 2, 3, 4].map((n) => `choice:${JAKE}:jk:addUpTo:${n}`));
    pick(engine, `choice:${JAKE}:jk:addUpTo:3`);
    expect(blood(state, "V1")).toBe(3);
  });

  it("adds no more than the vampire can hold", () => {
    const { engine } = unlocking((s) => (must(s, "V1").capacity = 2));
    pick(engine, `${USE}V1`);
    expect(ids(engine)).toHaveLength(2);
  });

  it("reaches another Methuselah's empty vampire, since the card names no controller", () => {
    const { state, engine } = unlocking((s) => (must(s, "N").blood = 0));
    pick(engine, `${USE}N`);
    pick(engine, `choice:${JAKE}:jk:addUpTo:4`);
    expect(blood(state, "N")).toBe(4);
  });

  it("isn't offered for a vampire with 1 blood or in torpor, or in another Methuselah's unlock phase", () => {
    const over = (o: Record<string, unknown>): boolean =>
      offered(unlocking((s) => Object.assign(must(s, "V1"), o)).engine, USE);
    expect(over({})).toBe(true);
    expect(over({ blood: 1 })).toBe(false);
    expect(over({ inTorpor: true })).toBe(false);
    const { state, engine } = unlocking(() => {}, "Bob");
    let seen = false;
    drive(engine, () => {
      seen ||= offered(engine, USE);
      const tf = state.frames[0]!;
      return tf.kind === "turn" && tf.phase === "minion";
    });
    expect(seen).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Nocturn
// ---------------------------------------------------------------------------

describe("Nocturn (101293): the recruit, and the recruit again", () => {
  const table = (level: "basic" | "superior", copies = 1, tweak: (s: GameState) => void = () => {}) =>
    board((s) => {
      must(s, "V1").disciplines = { obt: level };
      give(s, "Alice", ...Array.from({ length: copies }, () => NOCTURN));
      tweak(s);
    });
  const recruits = (state: GameState): number =>
    seat(state, "Alice").minions.filter((m) => m.name === NOCTURN).length;
  const spent = (state: GameState): number => 7 - blood(state, "V1");

  /** Recruit at this level, and unlock the vampire for the next one. */
  const recruit = (state: GameState, engine: VtesEngine, level: string): void => {
    pick(engine, `play:${NOCTURN}:${level}:V1`);
    drive(engine, settled(state));
  };

  it("can act at once, and unlocks the vampire on the first recruit of the turn only", () => {
    const { state, engine } = table("superior", 2);
    recruit(state, engine, "superior");
    const demon = seat(state, "Alice").minions.find((m) => m.name === NOCTURN)!;
    expect(demon).toMatchObject({ blood: 1, strength: 1, bleedAmount: 1, cannotActThisTurn: false });
    expect(demon.attached[0]!.tags).toContain("demon");
    expect(must(state, "V1").locked).toBe(false);
    expect(offered(engine, `bleed:${demon.id}`)).toBe(true);
    recruit(state, engine, "superior");
    expect(recruits(state)).toBe(2);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("costs 1, then 2, then 3 at superior", () => {
    const { state, engine } = table("superior", 3);
    const prices: number[] = [];
    for (let i = 0; i < 3; i++) {
      const before = spent(state);
      recruit(state, engine, "superior");
      prices.push(spent(state) - before);
      must(state, "V1").locked = false;
    }
    expect(prices).toEqual([1, 2, 3]);
    expect(recruits(state)).toBe(3);
  });

  it("isn't offered when the raised price is more than the vampire has", () => {
    const { state, engine } = table("superior", 2, (s) => (must(s, "V1").blood = 2));
    recruit(state, engine, "superior");
    expect(blood(state, "V1")).toBe(1);
    expect(offered(engine, `play:${NOCTURN}`)).toBe(false);
  });

  it("isn't repeatable after the basic, whether it's first or a repeat", () => {
    const { state, engine } = table("superior", 3);
    recruit(state, engine, "superior");
    recruit(state, engine, "basic"); // a repeat, so 2 blood
    expect(spent(state)).toBe(3);
    must(state, "V1").locked = false;
    expect(offered(engine, `play:${NOCTURN}`)).toBe(false);
    const plain = table("basic", 2);
    recruit(plain.state, plain.engine, "basic");
    expect(must(plain.state, "V1").locked).toBe(false);
    expect(offered(plain.engine, `play:${NOCTURN}`)).toBe(false);
  });

  it("isn't repeatable after a blocked superior", () => {
    const { state, engine } = table("superior", 2, (s) =>
      attach(s, "M", "eye", "Darksight", { statics: { intercept: 2 } }));
    pick(engine, `play:${NOCTURN}:superior:V1`);
    drive(engine, settled(state), ["block:M"]);
    expect(events(state, "ActionResolved").at(-1)!.success).toBe(false);
    expect(recruits(state)).toBe(0);
    must(state, "V1").locked = false;
    expect(offered(engine, `play:${NOCTURN}`)).toBe(false);
  });

  it("the price and the permission are gone next turn", () => {
    const { state, engine } = table("superior", 2);
    recruit(state, engine, "superior");
    expect(must(state, "V1").actionSurcharge).toEqual({ [NOCTURN]: 1 });
    drive(engine, () => events(state, "TurnBegan").length > 0, ["end"]);
    expect(must(state, "V1").actionSurcharge).toBeUndefined();
  });

  it("burns in your unlock phase, with no pool option, and not before", () => {
    const { state, engine } = table("superior");
    recruit(state, engine, "superior");
    const pool = seat(state, "Alice").pool;
    const id = seat(state, "Alice").minions.find((m) => m.name === NOCTURN)!.id;
    const turnOf = (): string => (state.frames[0]!.kind === "turn" ? state.frames[0]!.seat : "");
    drive(engine, () => turnOf() === "Carol", ["end"]);
    expect(findMinion(state, id)).not.toBeNull();
    drive(engine, () => turnOf() === "Alice", ["end"]);
    drive(engine, () => findMinion(state, id) === null, ["end"]);
    const tf = state.frames[0]!;
    expect(tf.kind === "turn" && tf.phase).toBe("unlock");
    expect(seat(state, "Alice").pool).toBe(pool);
  });
});

describe("Nocturn plays non-ally cards requiring basic Obtenebration", () => {
  const withDemon = (life: number, ...hand: string[]) =>
    board((s) => {
      inPlay(s, "Alice", "nc", NOCTURN, { blood: life, capacity: life });
      give(s, "Alice", ...hand);
    });

  it("employs a Shade at basic only, and is never offered another Nocturn", () => {
    const { state, engine } = withDemon(2, SHADE, NOCTURN);
    expect(offered(engine, `play:${SHADE}:basic:nc`)).toBe(true);
    expect(offered(engine, `play:${SHADE}:superior:nc`)).toBe(false);
    expect(ids(engine).filter((o) => o.startsWith(`play:${NOCTURN}`))).toEqual([]);
    pick(engine, `play:${SHADE}:basic:nc`);
    drive(engine, settled(state));
    expect(must(state, "nc").attached.map((p) => p.card.name)).toContain(SHADE);
    expect(blood(state, "nc")).toBe(1);
  });

  it("can recruit an ally that requires no Discipline, as any ready minion can (p. 22)", () => {
    const { engine } = withDemon(1, "Vagabond Mystic");
    expect(offered(engine, "play:Vagabond Mystic:basic:nc")).toBe(true);
  });

  it("doesn't have the Discipline [LSJ 19980303], and meets one of two, not both [LSJ 20011217]", () => {
    expect(must(withDemon(1).state, "nc").disciplines).toEqual({});
    const stealth = (card: string, dom: boolean): boolean => {
      const { state, engine } = board((s) => {
        inPlay(s, "Alice", "nc", NOCTURN);
        if (dom) must(s, "nc").disciplines = { dom: "basic" };
        give(s, "Alice", card);
      });
      pick(engine, "bleed:nc");
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, `play:${card}`);
        return settled(state)();
      }, ["block:M"]);
      return seen;
    };
    expect(stealth("Shroud of Absence", false)).toBe(false);
    expect(stealth("Shroud of Absence", true)).toBe(true);
  });

  it("its last life paid for a modifier makes the action fail [ANK 20180928-1]", () => {
    const { state, engine } = withDemon(1, "Shadow Play");
    pick(engine, "bleed:nc");
    drive(engine, can(engine, "play:Shadow Play:basic:nc"), ["block:M"]);
    pick(engine, "play:Shadow Play:basic:nc");
    drive(engine, settled(state));
    expect(findMinion(state, "nc")).toBeNull();
    expect(events(state, "ActionResolved").at(-1)!.success).toBe(false);
    expect(seat(state, "Bob").pool).toBe(10);
  });

  it("its last life paid for a strike ends combat before strikes resolve [ANK 20180928-1]", () => {
    const { state, engine } = withDemon(1, "Shadow Strike");
    pick(engine, "bleed:nc");
    drive(engine, can(engine, "play:Shadow Strike:basic:nc"), ["block:M"]);
    pick(engine, "play:Shadow Strike:basic:nc");
    drive(engine, () => combat(state) === undefined);
    expect(findMinion(state, "nc")).toBeNull();
    expect(taken(state, "M")).toEqual([]);
  });

  it("its last life paid for an action still lets the action resolve [LSJ 20080512]", () => {
    const { state, engine } = withDemon(1, SHADE);
    pick(engine, `play:${SHADE}:basic:nc`);
    drive(engine, settled(state));
    expect(events(state, "ActionResolved").at(-1)!.success).toBe(true);
    expect(events(state, "PermanentEnteredPlay").some((e) => e.name === SHADE)).toBe(true);
    expect(findMinion(state, "nc")).toBeNull();
  });

  it("pays Tenebrous Form's toll by being barred: it doesn't have Obtenebration", () => {
    const blockers = (demon: boolean): string[] => {
      const { state, engine } = board((s) => {
        must(s, "V1").disciplines = { obt: "superior" };
        if (demon) inPlay(s, "Bob", "nc", NOCTURN);
        else seat(s, "Bob").minions.push(makeMinion("nc", "Bob", { disciplines: { obt: "basic" }, blood: 0 }));
        give(s, "Alice", "Tenebrous Form");
      });
      attach(state, "nc", "eye", "Darksight", { statics: { intercept: 3 } });
      pick(engine, "bleed:V1");
      drive(engine, can(engine, "play:Tenebrous Form:superior:V1"), ["block:nc"]);
      pick(engine, "play:Tenebrous Form:superior:V1");
      drive(engine, () => can(engine, "block:")() || settled(state)() || combat(state) !== undefined);
      return combat(state) ? ["blocked"] : ids(engine).filter((o) => o.startsWith("block:nc"));
    };
    expect(blockers(true)).toEqual([]);
    expect(blockers(false).length).toBeGreaterThan(0);
  });

  it("Spectral Servitor's bar is untouched: no action card at all", () => {
    const { engine } = board((s) => {
      inPlay(s, "Alice", "ss", "Spectral Servitor");
      give(s, "Alice", SHADE, NOCTURN);
    });
    expect(ids(engine).filter((o) => o.startsWith("play:"))).toEqual([]);
  });
});
