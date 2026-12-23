/**
 * Bundle D, wave D7: Flak Jacket (100739) and Bundi (100267)
 * (docs/brujah-camarilla-design.md §13).
 *
 * In every fixture Alice's V1 bleeds and Bob's M blocks. Both have 7 blood
 * and strength 1. The defects that this wave fixed first are in
 * tests/cards/hand-strike-kinds.test.ts.
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const JACKET = "Flak Jacket";
const BUNDI = "Bundi";
const CLEAVER = "Meat Cleaver";
const MAGNUM = ".44 Magnum";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
const seat = (state: GameState, id: string): GameState["seats"][number] =>
  state.seats.find((s) => s.id === id)!;
function combat(state: GameState): CombatFrame | undefined {
  const f = state.frames.find((x) => x.kind === "combat");
  return f?.kind === "combat" ? f : undefined;
}
const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];
const offered = (engine: VtesEngine, prefix: string): boolean =>
  ids(engine).some((x) => x.startsWith(prefix));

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
      o[0];
    if (!id) throw new Error(`${dp.seat} has no options at ${dp.window}`);
    runTrace(engine, [[dp.seat, id]]);
  }
  throw new Error("condition never held");
}

function intoCombat(tweak: (s: GameState) => void = () => {}) {
  const state = threeSeatGame();
  seat(state, "Alice").hand = [];
  seat(state, "Bob").hand = [];
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 7, capacity: 8, strength: 1 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 7, capacity: 8, strength: 1 });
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
const at = (engine: VtesEngine, who: string, window: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === window;
const strikeTime = (engine: VtesEngine, who: string) => at(engine, who, "combat.chooseStrike");
const combatOver = (state: GameState) => (): boolean => combat(state) === undefined;
const give = (s: GameState, who: string, ...names: string[]): void => {
  names.forEach((name, i) => seat(s, who).hand.push({ id: `${who}-h${i}`, name }));
};
/** Every packet of damage inflicted on `minion`, before prevention:
 *  [amount, aggravated]. */
const taken = (state: GameState, minion: string): [number, boolean][] =>
  state.eventLog.flatMap((e): [number, boolean][] =>
    e.type === "DamageInflicted" && e.minion === minion ? [[e.amount, e.aggravated === true]] : [],
  );

/** Is the damage at the head of the queue on `minion`, for its seat to answer? */
const hurt = (state: GameState, minion: string) => (): boolean =>
  combat(state)?.step === "damageResolution" && combat(state)!.pendingDamage[0]?.minion === minion;
const blood = (state: GameState, minion: string): number => must(state, minion).blood;
const equipped = (state: GameState, minion: string, card: string): boolean =>
  must(state, minion).attached.some((p) => p.card.id === card);

// ---------------------------------------------------------------------------

describe("Flak Jacket (100739)", () => {
  const VEST = `ability:${JACKET}:fj:vest`;
  const jacket = (s: GameState): void => void attach(s, "V1", "fj", JACKET);

  it("is equipped for 1 pool", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand = [{ id: "h", name: JACKET }];
    const engine = new VtesEngine(state, testRegistry);
    pick(engine, `play:${JACKET}`);
    drive(engine, () => equipped(state, "V1", "h"));
    drive(engine, () => state.frames.length === 1);
    expect(seat(state, "Alice").pool).toBe(9);
  });

  it("prevents 1 of 2 damage, and the other 1 is mended", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      must(s, "M").strength = 2;
    });
    drive(engine, hurt(state, "V1"));
    pick(engine, VEST);
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(6);
  });

  it("is optional: declining takes the whole damage", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      must(s, "M").strength = 2;
    });
    drive(engine, hurt(state, "V1"));
    expect(offered(engine, VEST)).toBe(true);
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(5);
  });

  it("prevents 1 from a gun, not Kevlar Vest's 2", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      attach(s, "M", "gun", MAGNUM);
    });
    drive(engine, hurt(state, "V1"), [`ability:${MAGNUM}:gun:strike`]);
    pick(engine, VEST);
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(6);
  });

  it("prevents environmental damage", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      must(s, "M").disciplines = { ani: "basic", cel: "basic" };
      give(s, "Bob", "Carrion Crows", "Side Strike");
    });
    drive(engine, hurt(state, "V1"), ["play:Carrion Crows", "play:Side Strike"]);
    expect(combat(state)!.pendingDamage[0]!.source).toBeNull();
    pick(engine, VEST);
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(7);
  });

  it("isn't offered twice in one combat, in the second round either", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      must(s, "M").strength = 2;
      must(s, "V1").disciplines = { cel: "basic" };
      give(s, "Alice", "Flash");
    });
    drive(engine, hurt(state, "V1"));
    pick(engine, VEST);
    expect(hurt(state, "V1")()).toBe(true); // 1 damage is left
    expect(offered(engine, VEST)).toBe(false);
    drive(engine, () => combat(state)?.step === "press" && offered(engine, "play:Flash"));
    pick(engine, "play:Flash");
    drive(engine, () => combat(state)?.round === 2 && hurt(state, "V1")());
    expect(engine.decision()!.seat).toBe("Alice");
    expect(offered(engine, VEST)).toBe(false);
  });

  it("is offered again in a new combat with the same minion", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      must(s, "V1").disciplines = { cel: "superior" };
      give(s, "Alice", "Psyche!");
    });
    drive(engine, hurt(state, "V1"));
    pick(engine, VEST);
    drive(engine, () => offered(engine, "play:Psyche!:superior"));
    pick(engine, "play:Psyche!:superior");
    drive(engine, () => combat(state)?.usedThisCombat.length === 0 && hurt(state, "V1")());
    expect(offered(engine, VEST)).toBe(true);
  });

  it("prevents 1 for each copy", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      attach(s, "V1", "fj2", JACKET);
      must(s, "M").strength = 3;
    });
    drive(engine, hurt(state, "V1"));
    pick(engine, VEST);
    pick(engine, `ability:${JACKET}:fj2:vest`);
    expect(offered(engine, `ability:${JACKET}`)).toBe(false);
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(6);
  });

  it("isn't offered for the opposing minion's damage", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      must(s, "M").disciplines = { cel: "basic" };
      give(s, "Bob", "Side Strike");
    });
    drive(engine, hurt(state, "M"));
    for (; hurt(state, "M")(); ) {
      expect(offered(engine, `ability:${JACKET}`)).toBe(false);
      pick(engine, "pass");
    }
  });

  it("isn't offered for a retainer's damage, nor for unpreventable damage", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      attach(s, "V1", "crow", "Murder of Crows").life = 2;
      must(s, "M").disciplines = { tha: "basic", cel: "basic" };
      give(s, "Bob", "Weather Control");
    });
    const life = (): number | undefined =>
      must(state, "V1").attached.find((p) => p.card.id === "crow")?.life;
    drive(engine, () => offered(engine, "play:Weather Control"));
    pick(engine, "play:Weather Control");
    let seen = false;
    drive(engine, () => {
      if (life() === 2 || combat(state)?.step === "chooseStrike") return life() !== 2;
      seen ||= offered(engine, `ability:${JACKET}`);
      return false;
    });
    expect(life()).toBe(1);
    expect(blood(state, "V1")).toBe(6);
    expect(seen).toBe(false);
  });

  it("isn't offered while its bearer can't use equipment (Terror Frenzy)", () => {
    const { state, engine } = intoCombat((s) => {
      jacket(s);
      must(s, "M").disciplines = { ani: "basic" };
      give(s, "Bob", "Terror Frenzy");
    });
    drive(engine, () => offered(engine, "play:Terror Frenzy:basic"));
    pick(engine, "play:Terror Frenzy:basic");
    drive(engine, hurt(state, "V1"));
    expect(engine.decision()!.seat).toBe("Alice");
    expect(offered(engine, `ability:${JACKET}`)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Bundi (100267): the strike", () => {
  const STRIKE = `ability:${BUNDI}:bun:strike`;
  const bundi = (s: GameState): void => void attach(s, "V1", "bun", BUNDI);

  it("is equipped for 2 pool", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand = [{ id: "h", name: BUNDI }];
    const engine = new VtesEngine(state, testRegistry);
    pick(engine, `play:${BUNDI}`);
    drive(engine, () => equipped(state, "V1", "h"));
    drive(engine, () => state.frames.length === 1);
    expect(seat(state, "Alice").pool).toBe(8);
  });

  it("is for strength+1, at close range only", () => {
    const { state, engine } = intoCombat(bundi);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STRIKE);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);

    const far = intoCombat(bundi);
    drive(far.engine, strikeTime(far.engine, "Alice"));
    combat(far.state)!.range = "long";
    pick(far.engine, STRIKE);
    drive(far.engine, combatOver(far.state));
    expect(taken(far.state, "M")).toEqual([]);
  });

  it("can be chosen under Immortal Grapple, by itself and with Brute Force [LSJ 20090114]", () => {
    const { state, engine } = intoCombat((s) => {
      bundi(s);
      attach(s, "V1", "clv", CLEAVER);
      must(s, "V1").disciplines = { pot: "basic" };
      must(s, "M").disciplines = { pot: "basic" };
      give(s, "Alice", "Brute Force", "Earthshock");
      give(s, "Bob", "Immortal Grapple");
    });
    drive(engine, () => offered(engine, "play:Immortal Grapple"));
    // Alice holds Potence too, but not the Grapple.
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, "play:Immortal Grapple");
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, STRIKE)).toBe(true);
    expect(offered(engine, `ability:${CLEAVER}`)).toBe(false);
    expect(offered(engine, "play:Earthshock")).toBe(false);
    const brute = ids(engine).filter((x) => x.startsWith("play:Brute Force"));
    expect(brute).toHaveLength(2);
    expect(brute.some((x) => x.includes("clv"))).toBe(false);
    pick(engine, brute.find((x) => x.includes(":bun"))!);
    drive(engine, combatOver(state));
    // Strength 1, Bundi's 1, and Brute Force's 2 for a weapon strike.
    expect(taken(state, "M")).toEqual([[4, false]]);
  });

  it("is aggravated with Wolf Claws and with Hektor's ability; a cleaver's isn't", () => {
    const hit = (tweak: (s: GameState) => void, strike: string): [number, boolean][] => {
      const { state, engine } = intoCombat((s) => {
        bundi(s);
        attach(s, "V1", "clv", CLEAVER);
        tweak(s);
      });
      drive(engine, strikeTime(engine, "Alice"), ["play:Wolf Claws:basic"]);
      pick(engine, strike);
      drive(engine, combatOver(state));
      return taken(state, "M");
    };
    const claws = (s: GameState): void => {
      must(s, "V1").disciplines = { pro: "basic" };
      give(s, "Alice", "Wolf Claws");
    };
    const hektor = (s: GameState): void => void attach(s, "V1", "hek", "Hektor (G4)");
    for (const tweak of [claws, hektor]) {
      expect(hit(tweak, STRIKE)).toEqual([[2, true]]);
      expect(hit(tweak, `ability:${CLEAVER}:clv:strike`)).toEqual([[2, false]]);
    }
  });

  it("is a hand strike to Forearm Block, which prevents 2 of its damage", () => {
    const { state, engine } = intoCombat((s) => {
      bundi(s);
      must(s, "V1").strength = 2;
      give(s, "Bob", "Forearm Block");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STRIKE);
    drive(engine, combatOver(state), ["play:Forearm Block"]);
    expect(taken(state, "M")).toEqual([[3, false]]);
    expect(blood(state, "M")).toBe(6);
  });

  it("is a weapon strike to Blood Fury, so it inflicts nothing", () => {
    const hit = (strike: string): [number, boolean][] => {
      const { state, engine } = intoCombat((s) => {
        bundi(s);
        must(s, "M").disciplines = { tha: "basic" };
        give(s, "Bob", "Blood Fury");
      });
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, strike);
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, "play:Blood Fury");
      drive(engine, combatOver(state));
      expect(taken(state, "V1")).toEqual([[2, false]]);
      return taken(state, "M");
    };
    expect(hit(STRIKE)).toEqual([]);
    expect(hit("strike:hand")).toEqual([[1, false]]); // control
  });

  it("is a separate choice with Undead Strength, whose hand strike doesn't get Bundi's +1", () => {
    const hit = (weapon: boolean): [number, boolean][] => {
      const { state, engine } = intoCombat((s) => {
        bundi(s);
        must(s, "V1").disciplines = { pot: "basic" };
        give(s, "Alice", "Undead Strength");
      });
      drive(engine, strikeTime(engine, "Alice"));
      const plays = ids(engine).filter((x) => x.startsWith("play:Undead Strength"));
      expect(plays).toHaveLength(2);
      pick(engine, plays.find((x) => x.includes(":bun") === weapon)!);
      drive(engine, combatOver(state));
      return taken(state, "M");
    };
    expect(hit(false)).toEqual([[2, false]]);
    expect(hit(true)).toEqual([[3, false]]);
  });

  it("isn't offered after Haymaker, whose strike is a plain hand strike", () => {
    const { engine } = intoCombat((s) => {
      bundi(s);
      give(s, "Alice", "Haymaker");
    });
    drive(engine, () => offered(engine, "play:Haymaker"));
    pick(engine, "play:Haymaker");
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toEqual(["strike:hand"]);
  });

  it("is destroyed by Armor of Vitality at superior, as the melee weapon that struck", () => {
    const after = (strike: string): boolean => {
      const { state, engine } = intoCombat((s) => {
        bundi(s);
        must(s, "M").disciplines = { for: "superior" };
        give(s, "Bob", "Armor of Vitality");
      });
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, strike);
      drive(engine, () => offered(engine, "play:Armor of Vitality:superior"));
      pick(engine, "play:Armor of Vitality:superior");
      drive(engine, combatOver(state));
      return equipped(state, "V1", "bun");
    };
    expect(after(STRIKE)).toBe(false);
    expect(after("strike:hand")).toBe(true); // control
  });
});

// ---------------------------------------------------------------------------

describe("Bundi (100267): the prevention", () => {
  const PARRY = `ability:${BUNDI}:bun:parry`;
  /** M carries the Bundi, and V1 strikes M. */
  const bearer = (tweak: (s: GameState) => void) =>
    intoCombat((s) => {
      attach(s, "M", "bun", BUNDI);
      tweak(s);
    });

  it("prevents 1 from a sword, and 1 again from its additional strike", () => {
    const { state, engine } = bearer((s) => {
      must(s, "V1").clan = "Brujah antitribu";
      attach(s, "V1", "sw", "Sword of Judgment");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:Sword of Judgment:sw:additional");
    pick(engine, "ability:Sword of Judgment:sw:strike");
    drive(engine, hurt(state, "M"));
    pick(engine, PARRY);
    // Once for one strike: 1 damage is left, and the option isn't.
    expect(hurt(state, "M")()).toBe(true);
    expect(offered(engine, PARRY)).toBe(false);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:Sword of Judgment:sw:strike");
    drive(engine, hurt(state, "M"));
    pick(engine, PARRY);
    drive(engine, combatOver(state));
    expect(blood(state, "M")).toBe(7 - 2);
  });

  it("is optional", () => {
    const { state, engine } = bearer((s) => void attach(s, "V1", "clv", CLEAVER));
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${CLEAVER}:clv:strike`);
    drive(engine, hurt(state, "M"));
    expect(offered(engine, PARRY)).toBe(true);
    drive(engine, combatOver(state));
    expect(blood(state, "M")).toBe(5);
  });

  it("prevents 1 from Brute Force's melee weapon strike, not from its hand strike", () => {
    const at = (weapon: boolean) => {
      const g = bearer((s) => {
        attach(s, "V1", "clv", CLEAVER);
        must(s, "V1").disciplines = { pot: "basic" };
        give(s, "Alice", "Brute Force");
      });
      drive(g.engine, strikeTime(g.engine, "Alice"));
      pick(g.engine, ids(g.engine).find((x) => x.startsWith("play:Brute") && x.includes(":clv") === weapon)!);
      drive(g.engine, hurt(g.state, "M"));
      return g;
    };
    expect(offered(at(false).engine, PARRY)).toBe(false);
    const { state, engine } = at(true);
    pick(engine, PARRY);
    drive(engine, combatOver(state));
    expect(blood(state, "M")).toBe(7 - (1 + 1 + 2) + 1);
  });

  it("doesn't ask what the bearer strikes with, and doesn't commit the next strike [LSJ 19971215]", () => {
    const { state, engine } = bearer((s) => {
      attach(s, "V1", "clv", CLEAVER);
      must(s, "M").disciplines = { cel: "basic" };
      give(s, "Bob", "Flash");
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${CLEAVER}:clv:strike`);
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, "strike:hand");
    drive(engine, hurt(state, "M"));
    pick(engine, PARRY);
    expect(combat(state)!.committedStrike.opposing).toBeNull();
    drive(engine, () => combat(state)?.step === "press" && offered(engine, "play:Flash"));
    pick(engine, "play:Flash");
    drive(engine, () => combat(state)?.round === 2 && strikeTime(engine, "Bob")());
    expect(ids(engine)).toContain("strike:hand");
  });

  it("is offered to a bearer who dodged a strike that can't be dodged", () => {
    const { state, engine } = bearer((s) => {
      attach(s, "V1", "clv", CLEAVER);
      must(s, "M").disciplines = { cel: "basic" };
      give(s, "Bob", "Side Strike");
    });
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.strikesUndodgeableRound = { acting: true, opposing: false };
    pick(engine, `ability:${CLEAVER}:clv:strike`);
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, "play:Side Strike:basic");
    drive(engine, hurt(state, "M"));
    expect(offered(engine, PARRY)).toBe(true);
  });

  it("isn't offered against a hand strike, a gun, an ally's printed strike, or environmental damage", () => {
    const cases: [string, string, (s: GameState) => void][] = [
      ["hand", "strike:hand", () => {}],
      ["gun", `ability:${MAGNUM}:x:strike`, (s) => void attach(s, "V1", "x", MAGNUM)],
      ["ally", "ability:Escaped Mental Patient:x:strike", (s) => void attach(s, "V1", "x", "Escaped Mental Patient")],
      ["crows", "play:Side Strike:basic", (s) => {
        must(s, "V1").disciplines = { ani: "basic", cel: "basic" };
        give(s, "Alice", "Side Strike", "Carrion Crows");
      }],
    ];
    for (const [what, strike, tweak] of cases) {
      const { state, engine } = bearer(tweak);
      drive(engine, strikeTime(engine, "Alice"), ["play:Carrion Crows"]);
      pick(engine, strike);
      drive(engine, hurt(state, "M"));
      expect(engine.decision()!.seat, what).toBe("Bob");
      expect(offered(engine, `ability:${BUNDI}`), what).toBe(false);
    }
  });

  it("isn't offered for damage to the opposing minion", () => {
    const { state, engine } = bearer((s) => void attach(s, "V1", "clv", CLEAVER));
    drive(engine, strikeTime(engine, "Bob"), [`ability:${CLEAVER}:clv:strike`]);
    pick(engine, `ability:${BUNDI}:bun:strike`);
    drive(engine, hurt(state, "V1"));
    for (; hurt(state, "V1")(); ) {
      expect(offered(engine, PARRY)).toBe(false);
      pick(engine, "pass");
    }
  });

  it("isn't offered while its bearer can't use equipment (Terror Frenzy)", () => {
    const { state, engine } = bearer((s) => {
      attach(s, "V1", "clv", CLEAVER);
      must(s, "V1").disciplines = { ani: "basic" };
      give(s, "Alice", "Terror Frenzy");
    });
    drive(engine, () => offered(engine, "play:Terror Frenzy:basic"));
    pick(engine, "play:Terror Frenzy:basic");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${CLEAVER}:clv:strike`);
    drive(engine, hurt(state, "M"));
    expect(engine.decision()!.seat).toBe("Bob");
    expect(offered(engine, `ability:${BUNDI}`)).toBe(false);
  });

  it("prevents 1 for each copy, from one strike", () => {
    const { state, engine } = bearer((s) => {
      attach(s, "V1", "clv", CLEAVER);
      attach(s, "M", "bun2", BUNDI);
      must(s, "V1").strength = 2;
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${CLEAVER}:clv:strike`);
    drive(engine, hurt(state, "M"));
    pick(engine, PARRY);
    pick(engine, `ability:${BUNDI}:bun2:parry`);
    expect(offered(engine, `ability:${BUNDI}`)).toBe(false);
    drive(engine, combatOver(state));
    expect(blood(state, "M")).toBe(6);
  });

  it("works for both bearers when Bundi meets Bundi", () => {
    const { state, engine } = bearer((s) => void attach(s, "V1", "bun9", BUNDI));
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, `ability:${BUNDI}:bun9:strike`);
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, `ability:${BUNDI}:bun:strike`);
    drive(engine, hurt(state, "V1"));
    pick(engine, `ability:${BUNDI}:bun9:parry`);
    drive(engine, hurt(state, "M"));
    pick(engine, PARRY);
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(6);
    expect(blood(state, "M")).toBe(6);
  });
});
