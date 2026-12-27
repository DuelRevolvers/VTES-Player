/**
 * Bundle E, wave E1: the Tzimisce opening and its data vampires
 * (docs/tzimisce-design.md §0.2, §1): Anton (200113), Corine Marcón
 * (200290), Ludmijla Rakoczy (200879), Meshenka (200980), and Lady Zara
 * Slatikov (200805).
 *
 * No new engine code: each effect is measured against a vampire with no
 * ability. In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { GameState, PricedCard, VtesEngine } from "../../src/engine/index.ts";
import { currentIntercept, playCostFor, pollingOptionsFor } from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion, runTrace, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, blood, board, combat, combatOver, drive, give, ids, intoCombat, must, offered, pick, seat, strikeTime, taken,
} from "./block-combat.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;

// ---------------------------------------------------------------------------
// The opening
// ---------------------------------------------------------------------------

describe("the opening (§0.2)", () => {
  const entry = (id: number) => reg.entries[id];
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;

  const FREE: Record<number, string> = {
    201512: "America Johnson (G5)",
    200339: "Devin Bisley (G2)",
    200415: "Elizabeth Westcott (G3)",
    200603: "Horatio (G2)",
    200627: "Ilias cel Frumos (G4)",
    200850: "Lolita Houston (G2)",
    201357: "Terrence (G2)",
    201494: "Yuri Kerezenski (G4)",
    200075: "Ana Rita Montaña (G3)",
    200236: "Caliban (G2)",
    200388: "Droescher One-Eye (G4)",
    201205: "The Rose (G3)",
    201466: "Wendy Wade (G2)",
  };
  const BUILT = [200113, 200290, 200879, 200980, 200805];
  // Vampires later E waves built; each wave adds its own here.
  const LATER = [
    201519, // Rurik Rakoczy, E2
    201319, // Stravinsky, E2
    200671, // Jane Sims, E2
    200386, // Dragos, E2
    201150, // Radu Bistri, E2
    200810, // Lambach, E4
    201516, // Lady Vadislava, E4
    200807, // Laika, E4
    200381, // Dr. Morrow, E5
    201449, // Violet Tremain, E5
    201244, // Sascha Vykos, E5
    200296, // Count Vladimir Rustovitch, E8
    200391, // Duality, E8
  ];
  /** Guedado (G4), "Laibon." and nothing more: free since Bundle K let the
   *  Laibon in (docs/laibon-design.md §0.1). */
  const GUEDADO = 200543;

  it("opens Tzimisce 2–5, one clan", () => {
    expect(open).toContainEqual({ clan: "Tzimisce", groups: [2, 3, 4, 5] });
  });

  it("admits the 13 vampires that print no ability", () => {
    expect(Object.keys(FREE)).toHaveLength(13);
    for (const [id, name] of Object.entries(FREE)) {
      const c = entry(Number(id))?.card;
      expect(c?.kind, name).toBe("crypt");
      expect(c?.name).toBe(name);
      expect(/^[^.:]*\.\s*$/.test(c && "cardText" in c ? String(c.cardText) : ""), name).toBe(true);
    }
  });

  it("admits exactly those 13, the five built, and the later waves', and no other legacy Tzimisce", () => {
    const legacy = Object.values(reg.entries)
      .map((e) => e.card)
      .filter((c) => c.kind === "crypt" && c.clan === "Tzimisce")
      .filter((c) => !c.sets.some((s) => /Fifth|Sabbat V5|New Blood/.test(s)))
      .map((c) => c.id)
      .sort();
    expect(legacy).toEqual([...Object.keys(FREE).map(Number), ...BUILT, ...LATER, GUEDADO].sort());
  });

  it("keeps out Piotr Andreikov (an unbuilt ability)", () => {
    const names = Object.values(reg.entries).map((e) => e.card.name);
    expect(names.filter((n) => /Piotr Andreikov/.test(n))).toEqual([]);
  });

  it("admits the built vampires as supported", () => {
    for (const id of [...BUILT, ...LATER]) expect(entry(id)?.supported, String(id)).toBe(true);
  });
});

describe("sect and title come from the printed line", () => {
  it.each([
    [200113, null],
    [200290, null],
    [200879, "bishop"],
    [200980, "priscus"],
    [200805, "bishop"],
  ])("%i is a Sabbat Tzimisce, title %s", (id, title) => {
    const c = importCryptCard(id);
    expect(c.sect).toBe("sabbat");
    expect(c.title).toBe(title);
    expect(c.clan).toBe("Tzimisce");
  });
});

// ---------------------------------------------------------------------------
// Anton and Corine
// ---------------------------------------------------------------------------

/** Pool Bob loses to Alice's V1 bleeding him, unblocked. */
function bleedFor(cryptName?: string): number {
  const { state, engine } = board((s) => {
    if (cryptName) asVampire(s, "V1", cryptName);
  });
  const before = seat(state, "Bob").pool;
  runTrace(engine, [["Alice", "bleed:V1"]]);
  drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
  return before - seat(state, "Bob").pool;
}

/** What V1 inflicts on M with one hand strike. */
function handStrike(cryptName?: string): number {
  const { state, engine } = intoCombat((s) => {
    if (cryptName) asVampire(s, "V1", cryptName);
  });
  drive(engine, strikeTime(engine, "Alice"));
  combat(state)!.range = "close";
  pick(engine, "strike:hand");
  drive(engine, () => taken(state, "M").length > 0);
  return taken(state, "M")[0]![0];
}

/** Bob's M's intercept against V1's bleed. */
function interceptOf(cryptName?: string): number {
  const { state, engine } = board((s) => {
    if (cryptName) asVampire(s, "M", cryptName);
  });
  runTrace(engine, [["Alice", "bleed:V1"]]);
  const af = state.frames.find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action underway");
  return currentIntercept(state, af.actionId, "M");
}

describe("Anton (200113) and Corine Marcón (200290)", () => {
  it("Anton has +1 intercept, and nothing else changes", () => {
    expect(interceptOf("Anton (G2)")).toBe(1);
    expect(bleedFor("Anton (G2)")).toBe(1);
    expect(handStrike("Anton (G2)")).toBe(1);
  });
  it("Corine has +1 strength, and nothing else changes", () => {
    expect(handStrike("Corine Marcón (G2)")).toBe(2);
    expect(bleedFor("Corine Marcón (G2)")).toBe(1);
    expect(interceptOf("Corine Marcón (G2)")).toBe(0);
  });
  it("a vampire with no ability has neither: the control", () => {
    expect([interceptOf(), handStrike(), bleedFor()]).toEqual([0, 1, 1]);
  });
});

// ---------------------------------------------------------------------------
// Ludmijla and Meshenka
// ---------------------------------------------------------------------------

/** What a card costs Alice's V1 as `cryptName`, and Bob's plain W. */
function costs(cryptName: string, card: Partial<PricedCard>): [number, number] {
  const { state } = board((s) => asVampire(s, "V1", cryptName));
  const priced: PricedCard = {
    name: "Test Card", bloodCost: 1, poolCost: 0, types: ["combat"], requires: [], ...card,
  };
  return [
    playCostFor(state, priced, must(state, "V1"), null, null).blood,
    playCostFor(state, priced, must(state, "W"), null, null).blood,
  ];
}

describe("Ludmijla Rakoczy (200879): Animalism costs 1 less blood", () => {
  /** V1, with superior Animalism and no blood, at her strike with Flesh Bond
   *  (1 blood, [ani]) and Song in the Dark (2 blood, [ani]) in hand. */
  function strikeAt(bloodLeft: number, cryptName?: string) {
    const r = intoCombat((s) => {
      Object.assign(must(s, "V1"), { disciplines: { ani: "superior" } });
      if (cryptName) asVampire(s, "V1", cryptName);
      give(s, "Alice", "Flesh Bond", "Song in the Dark");
    });
    must(r.state, "V1").blood = bloodLeft; // at 0 she would have had to hunt
    drive(r.engine, strikeTime(r.engine, "Alice"));
    return r;
  }

  it("is offered a 1-blood card at 0 blood, and pays nothing", () => {
    const { state, engine } = strikeAt(0, "Ludmijla Rakoczy (G5)");
    expect(offered(engine, "play:Song in the Dark")).toBe(false); // still 1
    pick(engine, "play:Flesh Bond:superior:V1");
    expect(blood(state, "V1")).toBe(0);
    drive(engine, combatOver(state));
    expect(state.eventLog.some((e) => e.type === "BloodBurned" && e.minion === "V1")).toBe(false);
  });

  it("pays 1 for a 2-blood card", () => {
    const { state, engine } = strikeAt(3, "Ludmijla Rakoczy (G5)");
    pick(engine, "play:Song in the Dark:basic:V1");
    expect(blood(state, "V1")).toBe(2);
  });

  it("NEGATIVE SPACE: a plain vampire with 0 blood is offered neither", () => {
    const { engine } = strikeAt(0);
    expect(ids(engine).filter((x) => x.startsWith("play:"))).toEqual([]);
  });

  it("reads the chosen mode's Discipline, any card type, and never goes below 0", () => {
    const L = "Ludmijla Rakoczy (G5)";
    expect(costs(L, { requires: ["ani"] })).toEqual([0, 1]);
    expect(costs(L, { requires: ["ani", "pro"], types: ["action"] })).toEqual([0, 1]);
    expect(costs(L, { requires: ["ani"], bloodCost: 0 })).toEqual([0, 0]);
    expect(costs(L, { requires: ["vic"] })).toEqual([1, 1]);
    expect(costs(L, { requires: [] })).toEqual([1, 1]);
  });

  it("a card with an Animalism line and another line is cut on the Animalism line only", () => {
    // Break the Bonds: [ani] / [obf] / [pre], priced as if it cost 1.
    const h = testRegistry["Break the Bonds"]!;
    const line = (variant?: string) => ({ requires: h.requiresDisciplines!("basic", variant) });
    expect(line().requires).toEqual(["ani"]);
    expect(line("obf").requires).toEqual(["obf"]);
    expect(costs("Ludmijla Rakoczy (G5)", line())).toEqual([0, 1]);
    expect(costs("Ludmijla Rakoczy (G5)", line("obf"))).toEqual([1, 1]);
  });
});

describe("Meshenka (200980): Vicissitude costs 1 less blood", () => {
  const M = "Meshenka (G2)";
  it("cuts a Vicissitude card, and nothing else", () => {
    expect(costs(M, { requires: ["vic"] })).toEqual([0, 1]);
    expect(costs(M, { requires: ["vic"], types: ["reaction"], bloodCost: 2 })).toEqual([1, 2]);
    expect(costs(M, { requires: ["vic"], bloodCost: 0 })).toEqual([0, 0]);
    expect(costs(M, { requires: ["ani"] })).toEqual([1, 1]);
  });

  it("doesn't cut a pool cost", () => {
    const { state } = board((s) => asVampire(s, "V1", M));
    const card: PricedCard = { name: "Test Card", bloodCost: 0, poolCost: 2, types: ["ally"], requires: ["vic"] };
    expect(playCostFor(state, card, must(state, "V1"), null, null)).toEqual({ blood: 0, pool: 2 });
  });

  // Changeling is the only Vicissitude card in the pool, and it's free.
  it("still pays 0 for Changeling, never less", () => {
    const h = testRegistry["Changeling"]!;
    expect(costs(M, { name: h.name, bloodCost: h.bloodCost, requires: h.requiresDisciplines!("basic") })).toEqual([0, 0]);
  });

  it("casts a ballot as a priscus, not a vote", () => {
    const c = importCryptCard(200980);
    const { state, engine } = board((s) => {
      Object.assign(must(s, "M"), { title: c.title, sect: c.sect, capacity: c.capacity });
      asVampire(s, "M", M);
      give(s, "Alice", "Anarchist Uprising");
    });
    pick(engine, "play:Anarchist Uprising");
    drive(engine, () => state.frames.some((f) => f.kind === "referendum"));
    const ref = state.frames.find((f) => f.kind === "referendum");
    if (ref?.kind !== "referendum") throw new Error("no referendum");
    const votes = pollingOptionsFor(state, ref, "Bob", () => false).map((o) => o.id);
    expect(votes).toContain("vote:ballot:M:for");
    expect(votes).toContain("vote:ballot:M:against");
    expect(votes).not.toContain("vote:M:for");
  });
});

// ---------------------------------------------------------------------------
// Lady Zara Slatikov
// ---------------------------------------------------------------------------

describe("Lady Zara Slatikov (200805)", () => {
  const Z = "Lady Zara Slatikov (G4)";

  /** The rounds in which Alice is offered a press to continue, up to the end
   *  of this combat. She takes every one. */
  function pressRounds(state: GameState, engine: VtesEngine): number[] {
    const out: number[] = [];
    for (let i = 0; combat(state); i++) {
      if (i > 100) throw new Error("the combat never ended");
      const dp = engine.decision()!;
      const press = dp.seat === "Alice" && offered(engine, "press:continue");
      if (press) out.push(combat(state)!.round);
      const quiet = ids(engine).find((x) => x === "pass") ?? ids(engine)[0]!;
      runTrace(engine, [[dp.seat, press ? "press:continue" : quiet]]);
    }
    return out;
  }

  it("has one optional press each combat, and another in the next combat", () => {
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "V1", Z);
      seat(s, "Bob").minions.push(makeMinion("B1", "Bob", { clan: "Baali", blood: 5 }));
    });
    expect(pressRounds(state, engine)).toEqual([1]); // round 2 has none
    drive(engine, at(engine, "Alice", "turn.minion"));
    must(state, "V1").locked = false;
    drive(engine, () => combat(state) !== undefined, [`act:${Z}:V1:B1`]);
    expect(pressRounds(state, engine)).toEqual([1]);
  });

  it("NEGATIVE SPACE: a plain vampire has no press", () => {
    const { state, engine } = intoCombat();
    expect(pressRounds(state, engine)).toEqual([]);
  });

  /** The minions V1 may enter combat with by her printed action. */
  function rushes(tweak: (s: GameState) => void = () => {}, cryptName: string | null = Z): string[] {
    const { engine } = board((s) => {
      seat(s, "Bob").minions = [
        makeMinion("B1", "Bob", { clan: "Baali" }),
        makeMinion("B2", "Bob", { clan: "Baali", inTorpor: true }),
        makeMinion("TZ", "Bob", { clan: "Tzimisce" }),
        makeMinion("NC", "Bob"),
        makeAlly("AL", "Bob", 2),
      ];
      seat(s, "Alice").minions.push(makeMinion("B3", "Alice", { clan: "Baali" }));
      if (cryptName) asVampire(s, "V1", cryptName);
      tweak(s);
    });
    return ids(engine).filter((x) => x.startsWith("act:")).map((x) => x.split(":").at(-1)!).sort();
  }

  it("may enter combat with any ready Baali, her controller's too, and no one else", () => {
    expect(rushes()).toEqual(["B1", "B3"]);
  });
  it("NEGATIVE SPACE: not while locked, and not for a plain vampire", () => {
    expect(rushes((s) => { must(s, "V1").locked = true; })).toEqual([]);
    expect(rushes(undefined, null)).toEqual([]);
  });

  it("the action is directed, and unblocked it starts the combat", () => {
    const { state, engine } = board((s) => {
      must(s, "M").clan = "Baali";
      asVampire(s, "V1", Z);
    });
    pick(engine, `act:${Z}:V1:M`);
    expect(state.eventLog.find((e) => e.type === "ActionAnnounced")).toMatchObject({ target: "Bob", directed: true });
    drive(engine, () => combat(state) !== undefined);
    expect([combat(state)!.acting, combat(state)!.opposing]).toEqual(["V1", "M"]);
  });
});
