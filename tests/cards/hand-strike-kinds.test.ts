/**
 * What is a hand strike, and what isn't
 * (docs/brujah-camarilla-design.md §13.3 and §13.8).
 *
 * The engine defects that wave D7 fixes before Bundi: a minion committed to
 * a gun under Immortal Grapple, "use a melee weapon strike" under Immortal
 * Grapple, Wolf Claws on a sword, a card's "Strike: hand strike", Kevlar
 * Vest under Terror Frenzy, and Haymaker's bonus on an additional strike.
 *
 * In every fixture Alice's V1 bleeds and Bob's M blocks.
 */
import { describe, expect, it } from "vitest";
import catalog from "../../src/cards/catalog.json";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import type { CombatFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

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

// ---------------------------------------------------------------------------

describe("a minion committed to a gun under Immortal Grapple (defect 8)", () => {
  /** V1 maneuvers with a .44, M maneuvers back, and M plays the Grapple. */
  function grappled() {
    const g = intoCombat((s) => {
      attach(s, "V1", "gun", MAGNUM);
      must(s, "M").disciplines = { cel: "basic", pot: "basic" };
      give(s, "Bob", "Flash", "Immortal Grapple");
    });
    drive(g.engine, at(g.engine, "Alice", "combat.range"));
    pick(g.engine, `ability:${MAGNUM}:gun:maneuver`);
    drive(g.engine, () => offered(g.engine, "play:Flash"));
    pick(g.engine, "play:Flash");
    drive(g.engine, () => offered(g.engine, "play:Immortal Grapple"));
    expect(combat(g.state)!.range).toBe("close");
    expect(combat(g.state)!.committedStrike.acting).toBe("gun");
    pick(g.engine, "play:Immortal Grapple");
    return g;
  }

  it("gets no strike [TOM 19951217], and the game goes on", () => {
    const { state, engine } = grappled();
    drive(engine, () => engine.decision()?.window === "combat.chooseStrike");
    // V1 would choose first, but has no strike to choose.
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, "strike:hand");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false]]);
    expect(taken(state, "M")).toEqual([]);
  });

  it("loses only that strike: an additional strike can be a hand strike", () => {
    const { state, engine } = grappled();
    drive(engine, strikeTime(engine, "Bob"));
    combat(state)!.additionalStrikes.acting = 1;
    pick(engine, "strike:hand");
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toContain("strike:hand");
    expect(offered(engine, `ability:${MAGNUM}`)).toBe(false);
  });

  it("CONTROL: a gun that made no maneuver leaves the hand strike", () => {
    const { engine } = intoCombat((s) => {
      attach(s, "V1", "gun", MAGNUM);
      must(s, "M").disciplines = { pot: "basic" };
      give(s, "Bob", "Immortal Grapple");
    });
    drive(engine, () => offered(engine, "play:Immortal Grapple"));
    pick(engine, "play:Immortal Grapple");
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toEqual(["strike:hand"]);
  });

  it("CONTROL: a committed gun strikes as usual without the Grapple", () => {
    const { state, engine } = intoCombat((s) => void attach(s, "V1", "gun", MAGNUM));
    drive(engine, at(engine, "Alice", "combat.range"));
    pick(engine, `ability:${MAGNUM}:gun:maneuver`);
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toEqual([`ability:${MAGNUM}:gun:strike`]);
    pick(engine, `ability:${MAGNUM}:gun:strike`);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
  });
});

describe("card strikes under Immortal Grapple (defect 2)", () => {
  function underGrapple(card: string, disciplines: MinionState["disciplines"], grapple: boolean) {
    const { engine } = intoCombat((s) => {
      attach(s, "V1", "clv", CLEAVER);
      must(s, "V1").disciplines = disciplines;
      must(s, "M").disciplines = { pot: "basic" };
      give(s, "Alice", card);
      if (grapple) give(s, "Bob", "Immortal Grapple");
    });
    if (grapple) {
      drive(engine, () => offered(engine, "play:Immortal Grapple"));
      pick(engine, "play:Immortal Grapple");
    }
    drive(engine, strikeTime(engine, "Alice"));
    return ids(engine).filter((x) => x.startsWith(`play:${card}`));
  }

  it("offers Brute Force by hand only", () => {
    const pot = { pot: "basic" as const };
    expect(underGrapple("Brute Force", pot, false)).toHaveLength(2); // control
    const left = underGrapple("Brute Force", pot, true);
    expect(left).toHaveLength(1);
    expect(left[0]).not.toContain("clv");
  });

  it("doesn't offer Earthshock, whose strength damage is ranged", () => {
    const pot = { pot: "superior" as const };
    expect(underGrapple("Earthshock", pot, false)).toHaveLength(2); // control
    expect(underGrapple("Earthshock", pot, true)).toEqual([]);
  });

  it("offers Sculpt the Flesh at both levels: each is a hand strike", () => {
    const { engine } = intoCombat((s) => {
      Object.assign(must(s, "V1"), { disciplines: { pro: "superior" }, clan: "Tzimisce" });
      must(s, "M").disciplines = { pot: "basic" };
      give(s, "Alice", "Sculpt the Flesh");
      give(s, "Bob", "Immortal Grapple");
    });
    drive(engine, () => offered(engine, "play:Immortal Grapple"));
    pick(engine, "play:Immortal Grapple");
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "play:Sculpt the Flesh:basic")).toBe(true);
    expect(offered(engine, "play:Sculpt the Flesh:superior")).toBe(true);
  });
});

describe("aggravated hand strikes and melee weapons (defect 3)", () => {
  /** V1 plays `card` before strikes and strikes with `strike`. */
  function hit(card: string, mode: string, strike: string): [number, boolean][] {
    const { state, engine } = intoCombat((s) => {
      attach(s, "V1", "clv", CLEAVER);
      must(s, "V1").disciplines = { pro: "superior" };
      give(s, "Alice", card);
    });
    drive(engine, () => offered(engine, `play:${card}:${mode}`));
    pick(engine, `play:${card}:${mode}`);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, strike);
    drive(engine, combatOver(state));
    return taken(state, "M");
  }

  for (const [card, mode] of [
    ["Wolf Claws", "basic"],
    ["Bone Spur", "basic"],
    ["Bone Spur", "superior"],
  ] as const) {
    it(`${card} (${mode}) makes a hand strike aggravated, and not a cleaver's`, () => {
      expect(hit(card, mode, "strike:hand")).toEqual([[1, true]]);
      expect(hit(card, mode, `ability:${CLEAVER}:clv:strike`)).toEqual([[2, false]]);
    });
  }
});

describe("a card's 'Strike: hand strike' is a hand strike (defect 4)", () => {
  /** V1 plays `card` as the strike; M's strike is `answer`. */
  function strikeWith(
    card: string,
    match: (id: string) => boolean,
    tweak: (s: GameState) => void,
  ) {
    const { state, engine } = intoCombat((s) => {
      attach(s, "V1", "clv", CLEAVER);
      give(s, "Alice", card);
      tweak(s);
    });
    drive(engine, strikeTime(engine, "Alice"));
    const id = ids(engine).find((x) => x.startsWith(`play:${card}`) && match(x));
    if (!id) throw new Error(`no ${card}: ${ids(engine).join(", ")}`);
    runTrace(engine, [["Alice", id]]);
    drive(engine, combatOver(state), ["play:Forearm Block"]);
    return state;
  }
  const byHand = (id: string) => !id.includes("clv");
  const byCleaver = (id: string) => id.includes("clv");
  const hektor = (s: GameState) => {
    must(s, "V1").disciplines = { pot: "superior" };
    attach(s, "V1", "hek", "Hektor (G4)");
  };
  const forearm = (s: GameState) => {
    must(s, "V1").disciplines = { pot: "superior", pro: "superior" };
    must(s, "V1").clan = "Tzimisce";
    give(s, "Bob", "Forearm Block");
  };

  it("Hektor's ability makes Undead Strength's hand strike aggravated, not its weapon strike", () => {
    expect(taken(strikeWith("Undead Strength", byHand, hektor), "M")).toEqual([[2, true]]);
    expect(taken(strikeWith("Undead Strength", byCleaver, hektor), "M")).toEqual([[3, false]]);
  });

  it("Hektor's ability doesn't make Earthshock aggravated", () => {
    const state = strikeWith("Earthshock", (id) => id.includes(":basic"), hektor);
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("Forearm Block prevents 2 of Undead Strength's hand strike, not of its weapon strike", () => {
    const sup = (f: (id: string) => boolean) => (id: string) => id.includes(":superior") && f(id);
    // Strength 1, +2, and +1 more for the cleaver.
    expect(must(strikeWith("Undead Strength", sup(byHand), forearm), "M").blood).toBe(7 - 1);
    expect(must(strikeWith("Undead Strength", sup(byCleaver), forearm), "M").blood).toBe(7 - 4);
  });

  it("Forearm Block prevents all of Sculpt the Flesh's hand strike", () => {
    const state = strikeWith("Sculpt the Flesh", (id) => id.includes(":superior"), forearm);
    expect(taken(state, "M")).toEqual([[2, false]]);
    expect(must(state, "M").blood).toBe(7);
  });

  it("every card that strikes with strength plus a bonus prints 'hand strike', except the ranged ones", () => {
    const text = new Map(catalog.cards.map((c) => [c.id, c.text]));
    const strength = cardSpecs.filter((s) =>
      s.modes.some((m) => m.effects.some((e) => e.kind === "strikeHandBonus")),
    );
    expect(strength.length).toBeGreaterThan(10);
    const other = strength.filter((s) => !/strike: hand strike/i.test(text.get(s.krcgId) ?? ""));
    // Kraken's Kiss: "Strike: strength+1 ranged damage." Shadow Strike:
    // "Strike: strength ranged damage, …"
    expect(other.map((s) => s.name).sort()).toEqual(["Earthshock", "Kraken's Kiss", "Shadow Strike"]);
    for (const m of other.flatMap((s) => s.modes)) {
      const strikes = m.effects.filter((e) => e.kind === "strikeHandBonus");
      expect(strikes).toHaveLength(1);
      expect(strikes.every((e) => e.kind === "strikeHandBonus" && e.ranged === true)).toBe(true);
    }
  });
});

describe("prevention from equipment under Terror Frenzy (defect 5)", () => {
  function vestOffered(card: string, frenzy: boolean): boolean {
    const { state, engine } = intoCombat((s) => {
      attach(s, "V1", "eq", card);
      must(s, "M").disciplines = { ani: "basic" };
      if (frenzy) give(s, "Bob", "Terror Frenzy");
    });
    if (frenzy) {
      drive(engine, () => offered(engine, "play:Terror Frenzy:basic"));
      pick(engine, "play:Terror Frenzy:basic");
    }
    drive(engine, () => combat(state)?.pendingDamage[0]?.minion === "V1");
    expect(engine.decision()!.seat).toBe("Alice");
    return offered(engine, `ability:${card}:eq:vest`);
  }

  for (const card of ["Kevlar Vest", "Talbot's Chainsaw"]) {
    it(`${card} can't prevent while its bearer can't use equipment`, () => {
      expect(vestOffered(card, false)).toBe(true); // control
      expect(vestOffered(card, true)).toBe(false);
    });
  }

  it("Lodin's own ability isn't equipment, so it still works", () => {
    const lodin = "Lodin (Olaf Holte) (G5)";
    expect(vestOffered(lodin, true)).toBe(true);
  });
});

describe("Haymaker's bonus is for the initial strike (defect 7)", () => {
  it("doesn't add to an additional hand strike in the same round", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").clan = "Brujah antitribu";
      attach(s, "V1", "sw", "Sword of Judgment");
      give(s, "Alice", "Haymaker");
    });
    drive(engine, () => offered(engine, "play:Haymaker"));
    pick(engine, "play:Haymaker");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:Sword of Judgment:sw:additional");
    pick(engine, "strike:hand");
    drive(engine, combatOver(state), ["strike:hand"]);
    expect(taken(state, "M")).toEqual([[2, false], [1, false]]);
  });

  it("leaves no other strike for the initial one: not a weapon's, a gun's, or a granted dodge", () => {
    const at = (haymaker: boolean): string[] => {
      const { engine } = intoCombat((s) => {
        must(s, "V1").clan = "Ravnos";
        attach(s, "V1", "clv", CLEAVER);
        attach(s, "V1", "gun", MAGNUM);
        attach(s, "V1", "sam", "Treasured Samadji");
        if (haymaker) give(s, "Alice", "Haymaker");
      });
      if (haymaker) {
        drive(engine, () => offered(engine, "play:Haymaker"));
        pick(engine, "play:Haymaker");
      }
      drive(engine, strikeTime(engine, "Alice"));
      return ids(engine);
    };
    expect(at(false)).toHaveLength(4); // control: hand, cleaver, gun, dodge
    expect(at(true)).toEqual(["strike:hand"]);
  });

  it("nor does Wind Dance's additional dodge", () => {
    const { engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { tha: "superior" };
      attach(s, "V1", "clv", CLEAVER);
      give(s, "Alice", "Wind Dance");
    });
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, `ability:${CLEAVER}`)).toBe(true); // control
    pick(engine, "play:Wind Dance:superior");
    drive(engine, () => strikeTime(engine, "Alice")());
    expect(ids(engine)).toEqual(["strike:dodge"]);
  });
});
