/**
 * Bundle G, wave G1: the Lasombra and Kiasyd opening and its data vampires
 * (docs/lasombra-design.md §0.2, §1): Carolina Vález (200249), Charles
 * Delmare (201513), Ermenegildo (200435), Lisette Vizquel (200842), Omme
 * Enberbenight (201081), and Roderick Phillips March (201195).
 *
 * No new engine code: each effect is measured against a vampire with no
 * ability. In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { GameState, PricedCard, VtesEngine } from "../../src/engine/index.ts";
import {
  CLANS, DISCIPLINES, currentIntercept, currentStealth, isBlackHand, playCostFor,
} from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion, runTrace, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, combat, drive, events, give, ids, intoCombat, must, offered, pick, seat, taken,
} from "./block-combat.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;

const CAROLINA = "Carolina Vález (G5)";
const CHARLES = "Charles Delmare (G5)";
const ERMENEGILDO = "Ermenegildo, The Rake (G4)";
const LISETTE = "Lisette Vizquel (G2)";
const OMME = "Omme Enberbenight (G4)";
const RODERICK = "Roderick Phillips March (G4)";

// ---------------------------------------------------------------------------
// The opening
// ---------------------------------------------------------------------------

describe("the opening (§0.2)", () => {
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;

  const FREE: Record<number, string> = {
    // In the three decks (8).
    200239: "Cameron (G2)",
    200622: "Ignacio, The Black Priest (G2)",
    201157: "Ramiro (G2)",
    200085: "Andrew Emory (G4)",
    200203: "Black Wallace (G4)",
    200857: "Lord Vauxhall (G4)",
    201518: "Percival (G5)",
    200311: "Dame Hollerton (G4)",
    // Not in them (4).
    200003: "Aaron Duggan, Cameron's Toady (G2)",
    200544: "Guido Lucciano (G2)",
    200878: "Lucy Markowitz (G4)",
    200970: "Melinda Galbraith (G4)",
  };
  const BUILT = [200249, 201513, 200435, 200842, 201081, 201195];
  // Vampires later G waves built; each wave adds its own here.
  const LATER: number[] = [
    // G2: Isanwayen, Pherydima, Francisco, Virginie, Angelica. (Mitchell is
    // Pander: lasombra-payers.test.ts.)
    200644, 201120, 200476, 201452, 200092,
    // G4: Lucita (G2).
    200874,
    // G6: Antón (G4), Aurora (G2), Luca (G4), Leopold (G5).
    200114, 200150, 200867, 201517,
    // G9: Alvaro, Antonio, Gratiano (all G2).
    200063, 200117, 200534,
  ];

  const crypt = Object.values(reg.entries)
    .map((e) => e.card)
    .filter((c) => c.kind === "crypt");

  it("opens Lasombra 2, 4 and 5 and Kiasyd 4; Bundle J added Lasombra 3", () => {
    expect(open).toContainEqual({ clan: "Lasombra", groups: [2, 3, 4, 5] });
    expect(open).toContainEqual({ clan: "Kiasyd", groups: [4] });
  });

  it("admits the 12 vampires that print no ability", () => {
    expect(Object.keys(FREE)).toHaveLength(12);
    for (const [id, name] of Object.entries(FREE)) {
      const c = reg.entries[Number(id)]?.card;
      expect(c?.kind, name).toBe("crypt");
      expect(c?.name).toBe(name);
      expect(/^[^.:]*\.\s*$/.test(c && "cardText" in c ? String(c.cardText) : ""), name).toBe(true);
    }
  });

  it("admits exactly those 12, the six built, and the later waves', and no other legacy Lasombra or Kiasyd", () => {
    const legacy = crypt
      .filter((c) => c.clan === "Lasombra" || c.clan === "Kiasyd")
      // Group 3 is Bundle J's: red-list-openings-wave.test.ts lists it.
      .filter((c) => Number(c.group) !== 3)
      .filter((c) => !c.sets.some((s) => /Fifth|Sabbat V5|New Blood/.test(s)))
      .map((c) => c.id)
      .sort();
    expect(legacy).toEqual([...Object.keys(FREE).map(Number), ...BUILT, ...LATER].sort());
  });

  // Onaedo and Otieno are Laibon, whom Bundle K let in, but each prints an
  // ability that isn't built (docs/laibon-design.md §0.1).
  it("keeps out Onaedo, Otieno, and Claudia, whose abilities aren't built", () => {
    const names = crypt.map((c) => c.name);
    expect(names.filter((n) => /^(Onaedo|Otieno|Claudia)\b/.test(n))).toEqual([]);
  });

  it("admits the built vampires as supported", () => {
    for (const id of BUILT) expect(reg.entries[id]?.supported, String(id)).toBe(true);
  });

  it("adds Kiasyd to the clans and Mytherceria to the Disciplines", () => {
    expect(CLANS).toContain("Kiasyd");
    expect(DISCIPLINES).toContain("myt");
  });
});

describe("sect, title and clan come from the printed line", () => {
  it.each([
    [200249, "archbishop", "Lasombra"],
    [201513, "cardinal", "Lasombra"],
    [200435, null, "Lasombra"],
    [200842, "bishop", "Lasombra"],
    [201081, "priscus", "Kiasyd"],
    [201195, null, "Kiasyd"],
  ])("%i is Sabbat, title %s, %s", (id, title, clan) => {
    const c = importCryptCard(id);
    expect([c.sect, c.title, c.clan]).toEqual(["sabbat", title, clan]);
  });
});

// ---------------------------------------------------------------------------
// Carolina
// ---------------------------------------------------------------------------

describe("Carolina Vález (200249): immune to damage from allies and retainers", () => {
  /** V1's bleed blocked by Bob's ally, up to the end of the combat. */
  function allyFight(cryptName?: string) {
    const { state, engine } = board((s) => {
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 3, { strength: 2 }));
      if (cryptName) asVampire(s, "V1", cryptName);
    });
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, () => combat(state) !== undefined, ["block:AL"]);
    drive(engine, () => combat(state) === undefined);
    return { state, engine };
  }

  it("takes nothing from an ally's hand strike, and still hits the ally", () => {
    const { state } = allyFight(CAROLINA);
    expect(taken(state, "V1")).toEqual([]);
    expect(events(state, "DamageImmune")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 2, source: "AL" }]);
    expect(blood(state, "V1")).toBe(7);
    expect(taken(state, "AL")).toHaveLength(1);
  });

  it("CONTROL: a plain vampire takes the ally's 2", () => {
    const { state } = allyFight();
    expect(taken(state, "V1")).toEqual([[2, false]]);
  });

  /** V1's bleed blocked by M, who employs Murder of Crows (1R a round). */
  function crowFight(cryptName?: string) {
    const { state, engine } = intoCombat((s) => {
      attach(s, "M", "crow", "Murder of Crows", { life: 1 });
      if (cryptName) asVampire(s, "V1", cryptName);
    });
    drive(engine, () => combat(state) === undefined);
    return state;
  }

  it("takes nothing from a retainer, and takes the vampire's own strike", () => {
    const state = crowFight(CAROLINA);
    expect(taken(state, "V1")).toEqual([[1, false]]); // M's hand strike
    expect(events(state, "DamageImmune")).toEqual([{ type: "DamageImmune", minion: "V1", amount: 1, source: null }]);
  });

  it("CONTROL: a plain vampire takes both", () => {
    const state = crowFight();
    expect(taken(state, "V1")).toEqual([[1, false], [1, false]]);
    expect(events(state, "DamageImmune")).toEqual([]);
  });

  it("is immune outside combat too, to an ally's damage and not a vampire's [LSJ 20090304-1]", () => {
    const { state, engine } = board((s) => {
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 3));
      asVampire(s, "V1", CAROLINA);
    });
    engine.applyDamageOutsideCombat("V1", 2, false, "AL");
    expect(blood(state, "V1")).toBe(7);
    engine.applyDamageOutsideCombat("V1", 2, false, "M");
    expect(blood(state, "V1")).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Charles
// ---------------------------------------------------------------------------

/** The rounds in which `who` is offered a press to continue, up to the end
 *  of this combat. Every one is taken. */
function pressRounds(state: GameState, engine: VtesEngine, who: string): number[] {
  const out: number[] = [];
  for (let i = 0; combat(state); i++) {
    if (i > 100) throw new Error("the combat never ended");
    const dp = engine.decision()!;
    const press = dp.seat === who && offered(engine, "press:continue");
    if (press) out.push(combat(state)!.round);
    const quiet = ids(engine).find((x) => x === "pass") ?? ids(engine)[0]!;
    runTrace(engine, [[dp.seat, press ? "press:continue" : quiet]]);
  }
  return out;
}

describe("Charles Delmare (201513): 1 optional press each combat", () => {
  it("presses once, and again in the next combat", () => {
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "M", CHARLES);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 5 }));
    });
    expect(pressRounds(state, engine, "Bob")).toEqual([1]); // round 2 has none
    drive(engine, at(engine, "Alice", "turn.minion"));
    must(state, "M").locked = false;
    runTrace(engine, [["Alice", "bleed:V2"]]);
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    expect(pressRounds(state, engine, "Bob")).toEqual([1]);
  });

  it("NEGATIVE SPACE: his opponent gets none, and a plain vampire has none", () => {
    const his = intoCombat((s) => asVampire(s, "M", CHARLES));
    expect(pressRounds(his.state, his.engine, "Alice")).toEqual([]);
    const plain = intoCombat();
    expect(pressRounds(plain.state, plain.engine, "Bob")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Ermenegildo
// ---------------------------------------------------------------------------

describe("Ermenegildo (200435): Black Hand", () => {
  /** Alice's V1 bleeds with Circumspect Revelation (requires Black Hand) in
   *  hand, and Bob's Sabbat M attempts to block. */
  function attempt(cryptName: string | undefined, sect: "sabbat" | "camarilla") {
    const { state, engine } = board((s) => {
      Object.assign(must(s, "V1"), { sect });
      Object.assign(must(s, "M"), { sect: "sabbat" });
      if (cryptName) asVampire(s, "V1", cryptName);
      give(s, "Alice", "Circumspect Revelation");
    });
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, () => state.eventLog.some((e) => e.type === "BlockDeclared") && engine.decision()?.seat === "Alice", ["block:M"]);
    return { state, engine };
  }

  it("is Black Hand, whatever his sect [LSJ 20070322]", () => {
    for (const sect of ["sabbat", "camarilla"] as const) {
      const { state, engine } = attempt(ERMENEGILDO, sect);
      expect(isBlackHand(must(state, "V1")), sect).toBe(true);
      expect(offered(engine, "play:Circumspect Revelation"), sect).toBe(true);
    }
  });

  it("NEGATIVE SPACE: a plain Sabbat vampire is not, and neither is another of his Methuselah's", () => {
    const { state, engine } = attempt(undefined, "sabbat");
    expect(isBlackHand(must(state, "V1"))).toBe(false);
    expect(offered(engine, "play:Circumspect Revelation")).toBe(false);
    const his = board((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      asVampire(s, "V1", ERMENEGILDO);
    });
    expect(isBlackHand(must(his.state, "V2"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Lisette
// ---------------------------------------------------------------------------

describe("Lisette Vizquel (200842): +1 intercept during diablerie actions", () => {
  /** Bob's M's intercept against Alice's V1 announcing `option`, with a
   *  vampire of Bob's in torpor. */
  function interceptAgainst(option: string, cryptName?: string): number {
    const { state, engine } = board((s) => {
      seat(s, "Bob").minions.push(makeMinion("T", "Bob", { inTorpor: true, blood: 0 }));
      if (cryptName) asVampire(s, "M", cryptName);
    });
    pick(engine, option);
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action underway");
    return currentIntercept(state, af.actionId, "M");
  }

  it("has it against a diablerie", () => {
    expect(interceptAgainst("diablerize:V1:T", LISETTE)).toBe(1);
    expect(interceptAgainst("diablerize:V1:T")).toBe(0);
  });

  it("NEGATIVE SPACE: not against a rescue or a bleed", () => {
    expect(interceptAgainst("rescue:V1:T", LISETTE)).toBe(0);
    expect(interceptAgainst("bleed:V1", LISETTE)).toBe(0);
  });

  it("gives no other vampire of her Methuselah the bonus", () => {
    const { state, engine } = board((s) => {
      seat(s, "Bob").minions.push(
        makeMinion("T", "Bob", { inTorpor: true, blood: 0 }),
        makeMinion("M2", "Bob"),
      );
      asVampire(s, "M", LISETTE);
    });
    pick(engine, "diablerize:V1:T");
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action underway");
    expect(currentIntercept(state, af.actionId, "M2")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Omme
// ---------------------------------------------------------------------------

describe("Omme Enberbenight (201081): Mytherceria costs 1 less blood", () => {
  /** What a card costs Alice's V1 as Omme, and Bob's plain M. */
  function costs(card: Partial<PricedCard>): [number, number] {
    const { state } = board((s) => asVampire(s, "V1", OMME));
    const priced: PricedCard = {
      name: "Test Card", bloodCost: 1, poolCost: 0, types: ["combat"], requires: [], ...card,
    };
    return [
      playCostFor(state, priced, must(state, "V1"), null, null).blood,
      playCostFor(state, priced, must(state, "M"), null, null).blood,
    ];
  }

  // No Mytherceria card is in the pool yet (wave G3 brings the first).
  it("cuts the Mytherceria mode, any card type, and never goes below 0", () => {
    expect(costs({ requires: ["myt"] })).toEqual([0, 1]);
    expect(costs({ requires: ["myt"], bloodCost: 2, types: ["reaction"] })).toEqual([1, 2]);
    expect(costs({ requires: ["myt"], bloodCost: 0 })).toEqual([0, 0]);
  });

  it("NEGATIVE SPACE: not the Obtenebration mode, a card with no Discipline, or a pool cost", () => {
    expect(costs({ requires: ["obt"] })).toEqual([1, 1]);
    expect(costs({ requires: [] })).toEqual([1, 1]);
    const { state } = board((s) => asVampire(s, "V1", OMME));
    const card: PricedCard = { name: "Test Card", bloodCost: 0, poolCost: 2, types: ["ally"], requires: ["myt"] };
    expect(playCostFor(state, card, must(state, "V1"), null, null)).toEqual({ blood: 0, pool: 2 });
  });

  it("doesn't reduce blood that an effect burns", () => {
    // Phantasmagoria's superior on Omme: blocked, she burns 1 blood.
    const { state, engine } = board((s) => {
      asVampire(s, "V1", OMME);
      attach(s, "V1", "ph", "Phantasmagoria", {
        statics: { blockedToll: { amount: 1, payWith: "blood" } },
      });
    });
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    expect(blood(state, "V1")).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// Roderick
// ---------------------------------------------------------------------------

describe("Roderick Phillips March (201195): +1 stealth on equip actions", () => {
  /** Give `minion` Roderick's ability, aura included, as the setup does. */
  function asRoderick(state: GameState, minion: string): void {
    const entry = testRegistry[RODERICK]!.cryptEntry!();
    attach(state, minion, `${minion}-rod`, RODERICK, {
      statics: entry.statics, tags: entry.tags, ...(entry.aura ? { aura: entry.aura } : {}),
    });
  }

  /** V1's stealth on the action `prefix` announces. V2 carries a Leather
   *  Jacket and Alice holds another, and a Procurer. `holder` is the minion
   *  made Roderick. */
  function stealthOf(prefix: string, holder: string | null, tweak: (s: GameState) => void = () => {}): number {
    const { state, engine } = board((s) => {
      seat(s, "Alice").minions.push(
        makeMinion("V2", "Alice"),
        makeMinion("RP", "Alice", { capacity: 7, blood: 5 }),
      );
      attach(s, "V2", "lj", "Leather Jacket");
      give(s, "Alice", "Leather Jacket", "Procurer");
      if (holder) asRoderick(s, holder);
      tweak(s);
    });
    // `choose`, not a trace: a trace would pass the action to its end.
    const id = ids(engine).find((x) => x.startsWith(prefix));
    if (!id) throw new Error(`no ${prefix}: ${ids(engine).join(", ")}`);
    engine.choose(id);
    // A card is announced as an action after its as-played period.
    for (let i = 0; i < 9 && !state.frames.some((f) => f.kind === "action"); i++) {
      engine.choose("pass");
    }
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action underway");
    expect(af.acting).toBe("V1");
    return currentStealth(state, af.actionId);
  }

  const CARD = "play:Leather Jacket:basic:V1";
  const TAKE = "equip:V1:V2:lj";
  const RECRUIT = "play:Procurer:basic:V1";

  it("gives an equip card +1", () => {
    expect(stealthOf(CARD, null)).toBe(1);
    expect(stealthOf(CARD, "RP")).toBe(2);
  });

  it("gives taking equipment from your own minion +1, once", () => {
    expect(stealthOf(TAKE, null)).toBe(1);
    expect(stealthOf(TAKE, "RP")).toBe(2);
  });

  it("counts for Roderick's own equip action", () => {
    expect(stealthOf(CARD, "V1")).toBe(2);
  });

  it("NEGATIVE SPACE: no bonus to recruit, or to bleed", () => {
    expect(stealthOf(RECRUIT, "RP")).toBe(stealthOf(RECRUIT, null));
    expect(stealthOf("bleed:V1", "RP")).toBe(0);
  });

  it("NEGATIVE SPACE: not for another Methuselah's minions", () => {
    expect(stealthOf(CARD, "M")).toBe(1);
  });

  it("NEGATIVE SPACE: not while he's in torpor", () => {
    expect(stealthOf(CARD, "RP", (s) => { must(s, "RP").inTorpor = true; })).toBe(1);
    expect(stealthOf(TAKE, "RP", (s) => { must(s, "RP").inTorpor = true; })).toBe(1);
  });
});
