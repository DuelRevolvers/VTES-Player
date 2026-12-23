/**
 * Bundle C, wave 138 — equipment and Rave
 * (docs/brujah-antitribu-design.md §10).
 *
 * Sword of Judgment (101919), Wooden Stake (102192), Pier 13, Port of
 * Baltimore (101400), Rave (101549), and the gaps of §10.5 and §10.6.
 *
 * In every fixture it is Alice's turn; her prey is Bob, Bob's is Carol.
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { currentBleed, isReady, VtesEngine } from "../../src/engine/index.ts";
import { currentStealth, locationsOf, prospectiveBleed } from "../../src/engine/derived.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const SWORD = "Sword of Judgment";
const STAKE = "Wooden Stake";
const PIER = "Pier 13, Port of Baltimore";

function maybe(state: GameState, id: string): MinionState | undefined {
  return state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
}
function must(state: GameState, id: string): MinionState {
  const m = maybe(state, id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string): GameState["seats"][number] {
  return state.seats.find((s) => s.id === id)!;
}
function combat(state: GameState): CombatFrame | undefined {
  const f = state.frames.find((x) => x.kind === "combat");
  return f?.kind === "combat" ? f : undefined;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
const offered = (engine: VtesEngine, prefix: string): boolean =>
  ids(engine).some((x) => x.startsWith(prefix));
const holds = (state: GameState, minion: string, card: string): boolean =>
  must(state, minion).attached.some((p) => p.card.id === card);

/** A card in play on `minion`, as its own handler declares it. */
function attach(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler for ${name}`);
  const p: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) },
    tags: [...(h.permanentTags ?? [])],
  };
  must(state, minion).attached.push(p);
  return p;
}
/** "This ally cannot have or use equipment", as Bone Shambler carries it. */
function unequippable(m: MinionState): MinionState {
  m.attached.push({
    card: { id: m.id, name: "Bone Shambler" },
    locked: false,
    usedThisPhase: false,
    statics: { cannotBeEquipped: { retainers: true } },
    tags: [],
  });
  return m;
}
function pick(engine: VtesEngine, prefix: string): void {
  const dp = engine.decision()!;
  const id = dp.options.map((o) => o.id).find((x) => x.startsWith(prefix));
  if (!id) throw new Error(`no ${prefix} for ${dp.seat}: ${dp.options.map((o) => o.id).join(", ")}`);
  runTrace(engine, [[dp.seat, id]]);
}
function drive(engine: VtesEngine, until: () => boolean, prefer: string[] = [], limit = 200): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    const id =
      prefer.map((p) => o.find((x) => x.startsWith(p))).find((x) => x !== undefined) ??
      o.find((x) => x === "pass") ??
      o.find((x) => x === "strike:hand") ??
      o.find((x) => x === "press:end") ??
      o.find((x) => x === "end") ??
      o[0]!;
    runTrace(engine, [[dp.seat, id]]);
  }
  throw new Error("condition never held");
}

/** Alice's V1 bleeds and Bob's M blocks. Both have 5 blood, strength 1. */
function intoCombat(tweak: (s: GameState) => void = () => {}) {
  const state = threeSeatGame();
  seat(state, "Alice").hand = [];
  seat(state, "Bob").hand = [];
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 5, capacity: 8 });
  tweak(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ]);
  expect(combat(state)).toBeDefined();
  return { state, engine };
}
const strikeTime = (engine: VtesEngine, who: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === "combat.chooseStrike";
const combatOver = (state: GameState) => (): boolean => combat(state) === undefined;

// ---------------------------------------------------------------------------

describe("Sword of Judgment (101919)", () => {
  const armed = (clan = "Brujah antitribu") => (s: GameState) => {
    must(s, "V1").clan = clan;
    attach(s, "V1", "sw", SWORD);
  };

  it("strikes for strength+1", () => {
    const { state, engine } = intoCombat(armed());
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${SWORD}:sw:strike`);
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(3);
  });

  it("gives an additional strike each round, after a hand strike too, and once a round", () => {
    const { state, engine } = intoCombat(armed());
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${SWORD}:sw:additional`);
    expect(offered(engine, `ability:${SWORD}:sw:additional`)).toBe(false);
    pick(engine, "strike:hand");
    drive(engine, () => combat(state)?.strikeRound !== "normal" && strikeTime(engine, "Alice")());
    // The additional strike may be any strike, and grants no other.
    expect(offered(engine, `ability:${SWORD}:sw:additional`)).toBe(false);
    pick(engine, `ability:${SWORD}:sw:strike`);
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(2); // 1 by hand, 2 by the Sword
  });

  it("is offered again in the next round", () => {
    const { state, engine } = intoCombat(armed());
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${SWORD}:sw:additional`);
    combat(state)!.presses.acting = 1;
    drive(engine, () => combat(state)?.round === 2 && strikeTime(engine, "Alice")(), ["press:continue"]);
    expect(offered(engine, `ability:${SWORD}:sw:additional`)).toBe(true);
  });

  it("isn't offered with another limited source, or when additional strikes are barred", () => {
    const { state, engine } = intoCombat(armed());
    drive(engine, strikeTime(engine, "Alice"));
    const cf = combat(state)!;
    cf.usedLimitedAddl.acting = true;
    expect(offered(engine, `ability:${SWORD}:sw:additional`)).toBe(false);
    cf.usedLimitedAddl.acting = false;
    expect(offered(engine, `ability:${SWORD}:sw:additional`)).toBe(true);
    cf.noAdditionalStrikes = { acting: true, opposing: false };
    expect(offered(engine, `ability:${SWORD}:sw:additional`)).toBe(false);
  });

  it("still gives the additional strike under Immortal Grapple, but not the weapon's own", () => {
    const { state, engine } = intoCombat(armed());
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.handStrikesOnly = true;
    expect(offered(engine, `ability:${SWORD}:sw:additional`)).toBe(true);
    expect(offered(engine, `ability:${SWORD}:sw:strike`)).toBe(false);
  });

  it("gives another clan's bearer nothing, a 'melee weapon strike' card included", () => {
    const salubri = (s: GameState): void => {
      armed("Salubri")(s);
      must(s, "V1").disciplines = { aus: "basic" };
      seat(s, "Alice").hand = [{ id: "ant", name: "Anticipation" }];
    };
    const { engine } = intoCombat(salubri);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, `ability:${SWORD}`)).toBe(false);
    expect(ids(engine).filter((o) => o.startsWith("play:Anticipation"))).toHaveLength(1);
    // POSITIVE CONTROL: a weapon anyone can use is a second option.
    const other = intoCombat((s) => {
      salubri(s);
      attach(s, "V1", "st", STAKE);
    });
    drive(other.engine, strikeTime(other.engine, "Alice"));
    expect(ids(other.engine).filter((o) => o.startsWith("play:Anticipation"))).toHaveLength(2);
  });

  it("is played only by a Brujah antitribu, and another clan can take it from them", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand = [{ id: "sw", name: SWORD }];
    expect(offered(new VtesEngine(state, testRegistry), `play:${SWORD}`)).toBe(false);
    must(state, "V1").clan = "Brujah antitribu";
    expect(offered(new VtesEngine(state, testRegistry), `play:${SWORD}`)).toBe(true);
    seat(state, "Alice").hand = [];
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Ventrue" }));
    attach(state, "V1", "sw", SWORD);
    expect(offered(new VtesEngine(state, testRegistry), "equip:V2:V1:sw")).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("Wooden Stake (102192)", () => {
  const staked = (strength: number) => (s: GameState) => {
    must(s, "V1").strength = strength;
    attach(s, "V1", "st", STAKE);
  };
  const HIT = `ability:${STAKE}:st:strike`;
  const strikeWithStake = (engine: VtesEngine): void => {
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, HIT);
  };

  it("sends a vampire to torpor on more than 1 damage, and goes with them", () => {
    const { state, engine } = intoCombat(staked(2));
    strikeWithStake(engine);
    drive(engine, combatOver(state));
    const m = must(state, "M");
    expect(m.blood).toBe(3); // the blood isn't lost: this is no wound
    expect(m.inTorpor).toBe(true);
    expect(holds(state, "M", "st")).toBe(true);
    expect(holds(state, "V1", "st")).toBe(false);
  });

  it("does nothing more on exactly 1 damage", () => {
    const { state, engine } = intoCombat(staked(1));
    strikeWithStake(engine);
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(4);
    expect(must(state, "M").inTorpor).toBe(false);
    expect(holds(state, "V1", "st")).toBe(true);
  });

  it("adds up 1 and 1 over two rounds of the same combat", () => {
    const { state, engine } = intoCombat(staked(1));
    strikeWithStake(engine);
    combat(state)!.presses.acting = 1;
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    expect(must(state, "M").inTorpor).toBe(false);
    strikeWithStake(engine);
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(holds(state, "M", "st")).toBe(true);
  });

  it("keeps its clause when a card says to use a melee weapon strike", () => {
    // Brute Force made the weapon's strike without saying which weapon.
    const { state, engine } = intoCombat((s) => {
      staked(1)(s);
      must(s, "V1").disciplines = { pot: "basic" };
      seat(s, "Alice").hand = [{ id: "bf", name: "Brute Force" }];
    });
    drive(engine, strikeTime(engine, "Alice"));
    const plays = engine
      .decision()!
      .options.map((o) => o.id)
      .filter((o) => o.startsWith("play:Brute Force:"));
    const withStake = plays.find((o) => o.split(":").includes("st"));
    expect(withStake, plays.join(" ")).toBeDefined();
    pick(engine, withStake!);
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(holds(state, "M", "st")).toBe(true);
  });

  it("keeps its clause when the opposing strike destroys it in the same step", () => {
    const { state, engine } = intoCombat((s) => {
      staked(2)(s);
      attach(s, "M", "hm", "Heroic Might").controller = "Bob";
    });
    strikeWithStake(engine);
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, "ability:Heroic Might:hm:strike:st");
    drive(engine, combatOver(state));
    expect(holds(state, "V1", "st")).toBe(false);
    expect(must(state, "M").blood).toBe(3);
    expect(must(state, "M").inTorpor).toBe(true);
    expect(must(state, "M").noUnlockWhileInTorpor).toBe(true);
  });

  it("counts only its own damage", () => {
    const { state, engine } = intoCombat(staked(1));
    strikeWithStake(engine);
    combat(state)!.presses.acting = 1;
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "strike:hand");
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(3);
    expect(must(state, "M").inTorpor).toBe(false);
  });

  it("doesn't count prevented damage", () => {
    const { state, engine } = intoCombat(staked(2));
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.preventCredits.opposing = 1;
    pick(engine, HIT);
    drive(engine, combatOver(state), ["prevent"]);
    expect(must(state, "M").blood).toBe(4);
    expect(must(state, "M").inTorpor).toBe(false);
  });

  it("does nothing more to an ally", () => {
    const { state, engine } = intoCombat((s) => {
      staked(2)(s);
      seat(s, "Bob").minions = [makeAlly("M", "Bob", 4)];
    });
    strikeWithStake(engine);
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(2);
    expect(must(state, "M").inTorpor).toBe(false);
    expect(holds(state, "V1", "st")).toBe(true);
  });

  it("follows a vampire that its damage wounds", () => {
    const { state, engine } = intoCombat((s) => {
      staked(2)(s);
      must(s, "M").blood = 1;
    });
    strikeWithStake(engine);
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(holds(state, "M", "st")).toBe(true);
    expect(must(state, "M").noUnlockWhileInTorpor).toBe(true);
  });

  const toBobsMinionPhase = (state: GameState, engine: VtesEngine): void =>
    drive(engine, () => {
      const tf = state.frames[0];
      return tf?.kind === "turn" && tf.seat === "Bob" && tf.phase !== "unlock";
    });

  it("keeps the vampire locked through their unlock phase, even when the Stake is gone", () => {
    for (const gone of [false, true]) {
      const { state, engine } = intoCombat(staked(2));
      strikeWithStake(engine);
      drive(engine, combatOver(state));
      const m = must(state, "M");
      m.locked = true;
      if (gone) m.attached = [];
      toBobsMinionPhase(state, engine);
      expect(m.locked).toBe(true);
    }
  });

  it("lets a torpid vampire it never touched unlock", () => {
    const { state, engine } = intoCombat(staked(2));
    Object.assign(must(state, "W"), { inTorpor: true, locked: true });
    drive(engine, combatOver(state));
    toBobsMinionPhase(state, engine);
    expect(must(state, "W").locked).toBe(false);
  });

  it("stops holding the vampire once they leave torpor", () => {
    const { state, engine } = intoCombat(staked(2));
    strikeWithStake(engine);
    drive(engine, combatOver(state));
    engine.emit({ type: "LeftTorpor", minion: "M" });
    must(state, "M").locked = true;
    toBobsMinionPhase(state, engine);
    expect(must(state, "M").locked).toBe(false);
  });

  it("burns when the vampire can't have equipment, and still holds them [LSJ 19980831]", () => {
    const { state, engine } = intoCombat((s) => {
      staked(2)(s);
      unequippable(must(s, "M"));
    });
    strikeWithStake(engine);
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(holds(state, "M", "st")).toBe(false);
    expect(holds(state, "V1", "st")).toBe(false);
    expect(must(state, "M").noUnlockWhileInTorpor).toBe(true);
  });

  it("stays with its bearer when a Minor Boon stops the trip", () => {
    const { state, engine } = intoCombat((s) => {
      staked(2)(s);
      seat(s, "Carol").hand = [{ id: "mnb", name: "Minor Boon" }];
    });
    strikeWithStake(engine);
    drive(engine, () => offered(engine, "play:Minor Boon"));
    expect(holds(state, "V1", "st")).toBe(true); // going, not gone
    pick(engine, "play:Minor Boon");
    drive(engine, () => !state.frames.some((f) => f.kind === "torpor" || f.kind === "action"));
    expect(isReady(must(state, "M"))).toBe(true);
    expect(holds(state, "V1", "st")).toBe(true);
    expect(must(state, "M").stakedBy).toBeUndefined();
    expect(must(state, "M").noUnlockWhileInTorpor).toBeUndefined();
  });

  it("waits for the end of combat under Undead Persistence", () => {
    const { state, engine } = intoCombat((s) => {
      staked(2)(s);
      must(s, "M").disciplines = { for: "basic" };
      seat(s, "Bob").hand = [{ id: "up", name: "Undead Persistence" }];
    });
    strikeWithStake(engine);
    drive(engine, () => offered(engine, "play:Undead Persistence:basic:M"));
    pick(engine, "play:Undead Persistence:basic:M");
    drive(engine, () => must(state, "M").torporDeferred === true);
    expect(holds(state, "V1", "st")).toBe(true);
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(holds(state, "M", "st")).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("Pier 13, Port of Baltimore (101400)", () => {
  const EQUIP = `ability:${PIER}:pier:phaseEquip:`;
  /** Alice's influence phase, with Pier 13 on V1 and `hand` in her hand. */
  function influence(hand: string[], tweak: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    attach(state, "V1", "pier", PIER);
    seat(state, "Alice").hand = hand.map((name, i) => ({ id: `h${i}`, name }));
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    tf.phase = "influence";
    tweak(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("costs 2 blood to equip", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand = [{ id: "pier", name: PIER }];
    must(state, "V1").blood = 1;
    expect(offered(new VtesEngine(state, testRegistry), `play:${PIER}`)).toBe(false);
    must(state, "V1").blood = 3;
    const engine = new VtesEngine(state, testRegistry);
    pick(engine, `play:${PIER}`);
    drive(engine, () => holds(state, "V1", "pier"));
    drive(engine, () => !state.frames.some((f) => f.kind === "action"));
    expect(must(state, "V1").blood).toBe(1);
    expect(seat(state, "Alice").pool).toBe(10);
  });

  it("equips from the hand once each influence phase, at the card's own cost", () => {
    const { state, engine } = influence([".44 Magnum", STAKE]);
    const cost = testRegistry[".44 Magnum"]!.poolCost ?? 0;
    expect(ids(engine).filter((o) => o.startsWith(EQUIP))).toHaveLength(2);
    pick(engine, `${EQUIP}h0`);
    expect(holds(state, "V1", "h0")).toBe(true);
    expect(seat(state, "Alice").pool).toBe(10 - cost);
    expect(must(state, "V1").locked).toBe(false); // not an action
    expect(offered(engine, EQUIP)).toBe(false);
  });

  it("works for a locked bearer and one in torpor (owner, 2026-12-22)", () => {
    expect(offered(influence([STAKE], (s) => void (must(s, "V1").locked = true)).engine, EQUIP)).toBe(true);
    const torpid = influence([STAKE], (s) => void (must(s, "V1").inTorpor = true));
    pick(torpid.engine, EQUIP);
    expect(holds(torpid.state, "V1", "h0")).toBe(true);
  });

  it("never takes a unique card, a location, a second 'only one', or one it can't play or pay for", () => {
    // Unique; a location; clan requirement; another seat's influence phase.
    expect(offered(influence(["Bowl of Convergence"]).engine, EQUIP)).toBe(false);
    expect(
      offered(influence(["Living Manse"], (s) => void (must(s, "V1").clan = "Tzimisce")).engine, EQUIP),
    ).toBe(false);
    expect(
      offered(influence(["Laptop Computer"], (s) => void attach(s, "V1", "l", "Laptop Computer")).engine, EQUIP),
    ).toBe(false);
    expect(offered(influence(["Laptop Computer"]).engine, EQUIP)).toBe(true); // control
    expect(offered(influence([".44 Magnum"], (s) => void (seat(s, "Alice").pool = 1)).engine, EQUIP)).toBe(false);
    const bobs = influence([STAKE], (s) => {
      const tf = s.frames[0]!;
      if (tf.kind === "turn") tf.seat = "Bob";
    });
    expect(offered(bobs.engine, EQUIP)).toBe(false);
  });

  it("lets Ravnos Cache pay (§10.5)", () => {
    const { state, engine } = influence([".44 Magnum"], (s) => {
      seat(s, "Alice").permanents.push({
        card: { id: "cache", name: "Ravnos Cache" },
        controller: "Alice",
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["location", "Ravnos Cache"],
        counters: 2,
        costSource: { for: "equipment", pays: ["blood", "pool"], locks: true },
      });
    });
    const cost = testRegistry[".44 Magnum"]!.poolCost ?? 0;
    const pays = ids(engine).filter((o) => o.startsWith(EQUIP));
    expect(new Set(pays).size).toBe(3); // 0, 1 or 2 counters
    pick(engine, pays.find((o) => o.endsWith("cache/0/2"))!);
    const cache = seat(state, "Alice").permanents[0]!;
    expect(cache.counters).toBe(0);
    expect(cache.locked).toBe(true);
    expect(seat(state, "Alice").pool).toBe(10 - (cost - 2));
  });

  it("isn't equipment in play: the equip action never moves it", () => {
    const state = threeSeatGame();
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice"));
    attach(state, "V1", "pier", PIER);
    expect(offered(new VtesEngine(state, testRegistry), "equip:V2:")).toBe(false);
  });
});

describe("a location on a minion that changes control [RTR 19960112]", () => {
  function stolen(name: string, tweak: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    attach(state, "M", "loc", name);
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice"));
    tweak(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("counts as its controller's location", () => {
    const { state } = stolen(PIER);
    expect(locationsOf(state, "Bob").map((p) => p.card.id)).toEqual(["loc"]);
    expect(locationsOf(state, "Alice")).toEqual([]);
  });

  it("is a target for an action that steals a location, and goes on a minion its new controller chooses", () => {
    for (const name of [PIER, "Palatial Estate", "Catacombs", "Living Manse", "Sacré-Cœur Cathedral, France"]) {
      const { state, engine } = stolen(name, (s) => {
        seat(s, "Alice").hand = [{ id: "dk", name: "Dominate Kine" }];
        Object.assign(must(s, "V1"), { disciplines: { dom: "superior" }, blood: 4 });
      });
      pick(engine, "play:Dominate Kine:superior:V1");
      drive(engine, () => offered(engine, `choice:${name}:loc:rehome:`));
      expect(engine.decision()!.seat).toBe("Alice");
      expect(ids(engine)).toEqual([
        `choice:${name}:loc:rehome:V1`,
        `choice:${name}:loc:rehome:V2`,
      ]);
      pick(engine, `choice:${name}:loc:rehome:V2`);
      expect(holds(state, "V2", "loc")).toBe(true);
      expect(holds(state, "M", "loc")).toBe(false);
      expect(locationsOf(state, "Alice").map((p) => p.card.id)).toEqual(["loc"]);
    }
  });

  it("follows its bearer when the bearer is stolen later (p. 10), but Heroic Might doesn't", () => {
    const { state, engine } = stolen(PIER);
    engine.changePermanentControl("loc", "Alice");
    pick(engine, `choice:${PIER}:loc:rehome:V1`);
    // "You still control this card" is written down the same way.
    attach(state, "V1", "hm", "Heroic Might").controller = "Alice";
    engine.changeMinionControl("V1", "Bob");
    expect(must(state, "V1").controller).toBe("Bob");
    expect(locationsOf(state, "Bob").map((p) => p.card.id)).toEqual(["loc"]);
    expect(locationsOf(state, "Alice")).toEqual([]);
    expect(must(state, "V1").attached.find((p) => p.card.id === "hm")!.controller).toBe("Alice");
  });

  it("burns when its new controller has no minion", () => {
    const { state, engine } = stolen(PIER, (s) => void (seat(s, "Carol").minions = []));
    engine.changePermanentControl("loc", "Carol");
    expect(must(state, "M").attached).toEqual([]);
    expect(locationsOf(state, "Carol")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("Rave (101549)", () => {
  /** V1 (3 blood) holds a gun; V2 has room for 3 and V3 for 1. */
  function rave(tweak: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    seat(state, "Alice").hand = [{ id: "rv", name: "Rave" }];
    must(state, "V1").blood = 3;
    seat(state, "Alice").minions.push(
      makeMinion("V2", "Alice", { blood: 2, capacity: 5 }),
      makeMinion("V3", "Alice", { blood: 3, capacity: 4, locked: true }),
    );
    attach(state, "V1", "gun", ".44 Magnum");
    tweak(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const PLAN = "choice:Rave:rv:prePlayPick:";
  const done = (state: GameState) => (): boolean => !state.frames.some((f) => f.kind === "action");
  const announce = (state: GameState, engine: VtesEngine): void =>
    drive(engine, () => state.frames.some((f) => f.kind === "action"));

  it("moves blood and equipment to two vampires, planned before anyone can answer", () => {
    const { state, engine } = rave();
    pick(engine, "play:Rave");
    expect(ids(engine)).toEqual([`${PLAN}gun:V2`, `${PLAN}gun:V3`, `${PLAN}gun:-`]);
    pick(engine, `${PLAN}gun:V3`);
    // No more than a vampire's room, or than the actor has.
    expect(ids(engine)).toEqual([
      `${PLAN}V2:1`, `${PLAN}V2:2`, `${PLAN}V2:3`, `${PLAN}V3:1`, `${PLAN}done`,
    ]);
    expect(state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay")).toBe(false);
    pick(engine, `${PLAN}V2:2`);
    pick(engine, `${PLAN}V3:1`);
    announce(state, engine);
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    expect(af.directed).toBe(false);
    expect(currentStealth(state, af.actionId)).toBe(1);
    drive(engine, done(state));
    expect(must(state, "V1").blood).toBe(0);
    expect(must(state, "V2").blood).toBe(4);
    expect(must(state, "V3").blood).toBe(4);
    expect(holds(state, "V3", "gun")).toBe(true);
  });

  it("always moves something: 'leave' and 'done' aren't offered when they'd leave nothing", () => {
    // Full vampires: only the gun can move.
    const dry = rave((s) => {
      for (const id of ["V2", "V3"]) must(s, id).blood = must(s, id).capacity!;
    });
    pick(dry.engine, "play:Rave");
    expect(ids(dry.engine)).toEqual([`${PLAN}gun:V2`, `${PLAN}gun:V3`]);
    const wet = rave();
    pick(wet.engine, "play:Rave");
    pick(wet.engine, `${PLAN}gun:-`);
    expect(ids(wet.engine)).not.toContain(`${PLAN}done`);
  });

  it("isn't offered with nothing to move or nobody to move it to", () => {
    const full = (s: GameState): void => {
      for (const id of ["V2", "V3"]) Object.assign(must(s, id), { blood: must(s, id).capacity, locked: true });
    };
    expect(offered(rave(full).engine, "play:Rave")).toBe(true); // control: the gun
    const nothing = rave((s) => {
      full(s);
      must(s, "V1").attached = [];
    });
    expect(offered(nothing.engine, "play:Rave")).toBe(false);
    const nobody = rave((s) => {
      const a = seat(s, "Alice");
      a.minions = [must(s, "V1"), makeMinion("T", "Alice", { inTorpor: true }), makeAlly("A", "Alice", 2, { locked: true })];
    });
    expect(offered(nobody.engine, "play:Rave")).toBe(false);
  });

  it("leaves Living Manse and a second 'only one' where they are", () => {
    const { engine } = rave((s) => {
      must(s, "V1").attached = [];
      attach(s, "V1", "manse", "Living Manse");
      attach(s, "V1", "lap", "Laptop Computer");
      attach(s, "V2", "lap2", "Laptop Computer");
    });
    pick(engine, "play:Rave");
    expect(ids(engine)).toEqual([`${PLAN}lap:V3`, `${PLAN}lap:-`]);
  });

  it("moves nothing when it's blocked", () => {
    const { state, engine } = rave((s) => {
      attach(s, "M", "eyes", "Laptop Computer").statics = { intercept: 2 };
    });
    pick(engine, "play:Rave");
    pick(engine, `${PLAN}gun:V2`);
    pick(engine, `${PLAN}V2:2`);
    announce(state, engine);
    drive(engine, () => offered(engine, "block:M"));
    pick(engine, "block:M");
    drive(engine, () => combat(state) !== undefined);
    expect(holds(state, "V1", "gun")).toBe(true);
    drive(engine, done(state));
    expect(holds(state, "V2", "gun")).toBe(false);
    expect(must(state, "V2").blood).toBe(2);
  });

  it("gives a vampire who is no longer ready nothing, and the actor keeps their share", () => {
    const { state, engine } = rave();
    pick(engine, "play:Rave");
    pick(engine, `${PLAN}gun:V2`);
    pick(engine, `${PLAN}V2:2`);
    pick(engine, `${PLAN}V3:1`);
    announce(state, engine);
    must(state, "V2").inTorpor = true;
    drive(engine, done(state));
    expect(must(state, "V1").blood).toBe(2);
    expect(must(state, "V2").blood).toBe(2);
    expect(must(state, "V3").blood).toBe(4);
    expect(holds(state, "V1", "gun")).toBe(true);
  });

  it("fills the vampires in the order named when the actor is short (owner, 2026-12-22)", () => {
    const { state, engine } = rave();
    pick(engine, "play:Rave");
    pick(engine, `${PLAN}gun:-`);
    pick(engine, `${PLAN}V3:1`);
    pick(engine, `${PLAN}V2:2`);
    announce(state, engine);
    must(state, "V1").blood = 2;
    drive(engine, done(state));
    expect(must(state, "V3").blood).toBe(4);
    expect(must(state, "V2").blood).toBe(3);
    expect(must(state, "V1").blood).toBe(0);
  });

  it("lets an ally give their last life, equipment included", () => {
    const { state, engine } = rave((s) => {
      const a = makeAlly("A", "Alice", 2);
      seat(s, "Alice").minions.push(a);
      attach(s, "A", "stk", STAKE);
      must(s, "V1").locked = true;
    });
    const play = ids(engine).find((o) => o.startsWith("play:Rave") && o.includes(":A:"))!;
    pick(engine, play);
    pick(engine, `${PLAN}stk:V2`);
    pick(engine, `${PLAN}V2:2`);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    drive(engine, done(state));
    expect(maybe(state, "A")).toBeUndefined();
    expect(must(state, "V2").blood).toBe(4);
    expect(holds(state, "V2", "stk")).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("equipment that names its bearer (p. 41, [ANK 20180719-3])", () => {
  it("Treasured Samadji and Enchanted Marionette give +1 bleed only to the clan they name", () => {
    for (const [name, clan] of [
      ["Treasured Samadji", "Ravnos"],
      ["Enchanted Marionette", "Malkavian antitribu"],
    ] as const) {
      const state = threeSeatGame();
      attach(state, "V1", "eq", name);
      expect(prospectiveBleed(state, must(state, "V1"), "Bob")).toBe(1);
      must(state, "V1").clan = clan;
      expect(prospectiveBleed(state, must(state, "V1"), "Bob")).toBe(2);
    }
  });

  it("Enchanted Marionette's bleed stealth is its clan's too", () => {
    for (const [clan, stealth] of [["Ravnos", 0], ["Malkavian antitribu", 1]] as const) {
      const state = threeSeatGame();
      must(state, "V1").clan = clan;
      attach(state, "V1", "eq", "Enchanted Marionette");
      const engine = new VtesEngine(state, testRegistry);
      pick(engine, "bleed:V1");
      const af = state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no action");
      expect(currentStealth(state, af.actionId)).toBe(stealth);
      expect(currentBleed(state, af)).toBe(1 + stealth);
    }
  });

  it("Shilmulo Tarot redirects a draw only for a ready Ravnos", () => {
    const state = threeSeatGame();
    const p = attach(state, "V1", "tarot", "Shilmulo Tarot");
    const can = () =>
      testRegistry["Shilmulo Tarot"]!.canRedirectDraw!(p, { seat: "Alice", minion: "V1" }, state);
    expect(can()).toBe(false);
    must(state, "V1").clan = "Ravnos";
    expect(can()).toBe(true);
  });
});

describe("an ally who can't have equipment (§10.5)", () => {
  it("can't equip from the hand outside an action either", () => {
    const at = (tweak: (s: GameState) => void) => {
      const state = threeSeatGame();
      attach(state, "V1", "pier", PIER);
      seat(state, "Alice").hand = [{ id: "h0", name: STAKE }];
      const tf = state.frames[0]!;
      if (tf.kind === "turn") tf.phase = "influence";
      tweak(state);
      return offered(new VtesEngine(state, testRegistry), `ability:${PIER}`);
    };
    expect(at(() => {})).toBe(true); // control
    expect(at((s) => void unequippable(must(s, "V1")))).toBe(false);
  });

  it("isn't offered the equip action from another minion", () => {
    const state = threeSeatGame();
    seat(state, "Alice").minions.push(makeAlly("A", "Alice", 2));
    attach(state, "V1", "gun", ".44 Magnum");
    expect(offered(new VtesEngine(state, testRegistry), "equip:A:")).toBe(true); // control
    unequippable(must(state, "A"));
    expect(offered(new VtesEngine(state, testRegistry), "equip:A:")).toBe(false);
  });
});
