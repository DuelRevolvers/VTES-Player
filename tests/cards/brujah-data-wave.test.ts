/**
 * Bundle D, wave D1 — the Brujah opening and its data vampires
 * (docs/brujah-camarilla-design.md §0.2, §1): Gwendolyn (200554), Reginald
 * Moore (201176), Adana de Sforza (200011) and Jann Berger (200675).
 *
 * No new engine code: each card is a flat static, a conditional strength,
 * a block or rush bar, or a play-cost modifier, so each test measures the
 * effect against a vampire with no ability.
 *
 * In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { CombatFrame, GameState, MinionState, PricedCard } from "../../src/engine/index.ts";
import { VtesEngine, playCostFor } from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function combat(state: GameState): CombatFrame | undefined {
  const f = state.frames.find((x) => x.kind === "combat");
  return f?.kind === "combat" ? f : undefined;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** Put a real crypt card's ability onto a minion, as a dealt deck does. */
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  return m;
}

/** Step, preferring to do nothing, until `until` holds. */
function drive(engine: VtesEngine, until: () => boolean, limit = 200): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!]]);
  }
  throw new Error("condition never held");
}

/** Pool Bob loses to Alice's V1 bleeding him, unblocked. */
function bleedFor(cryptName?: string): number {
  const state = threeSeatGame();
  if (cryptName) asVampire(must(state, "V1"), cryptName);
  const engine = new VtesEngine(state, testRegistry);
  const before = seat(state, "Bob").pool;
  runTrace(engine, [["Alice", "bleed:V1"]]);
  drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
  return before - seat(state, "Bob").pool;
}

/** Blood Bob's M (of `clan`) has left after Alice's V1 hits it once with a
 *  hand strike, M having blocked V1's bleed. */
function handStrikeDamage(clan: string, cryptName?: string): number {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 5, capacity: 8, strength: 1, clan });
  if (cryptName) asVampire(must(state, "V1"), cryptName);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ]);
  expect(combat(state)).toBeDefined();
  drive(engine, () => engine.decision()?.window === "combat.chooseStrike");
  combat(state)!.range = "close";
  runTrace(engine, [["Alice", "strike:hand"]]);
  drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "combat.chooseStrike");
  runTrace(engine, [["Bob", "strike:hand"]]);
  drive(engine, () => state.eventLog.some((e) => e.type === "CombatEnded"));
  return 5 - must(state, "M").blood;
}

/** Bob's blocks offered against Alice's V1 (of `clan`) bleeding, with Bob's
 *  W as `cryptName`. Bob's M, a plain vampire, is the control. */
function blocksAgainst(clan: string, cryptName?: string): string[] {
  const state = threeSeatGame();
  must(state, "V1").clan = clan;
  if (cryptName) asVampire(must(state, "W"), cryptName);
  const engine = new VtesEngine(state, testRegistry);
  engine.choose("bleed:V1");
  for (let i = 0; i < 100; i++) {
    const blocks = ids(engine).filter((id) => id.startsWith("block:"));
    if (blocks.length > 0) {
      expect(engine.decision()!.seat).toBe("Bob");
      return blocks.sort();
    }
    const answer = ids(engine).find((id) => id === "pass");
    if (!answer) throw new Error(`no pass: ${ids(engine).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("Bob was never offered a block");
}

/** The Bum's Rush targets among Bob's three that Alice's V1 (as
 *  `cryptName`) is offered. */
function rushTargets(cryptName?: string): string[] {
  const state = threeSeatGame();
  state.seats[0]!.hand = [{ id: "a0", name: "Bum's Rush" }];
  state.seats[1]!.minions = [
    makeMinion("T1", "Bob", { clan: "Tremere" }),
    makeMinion("T2", "Bob", { clan: "Tremere antitribu" }),
    makeMinion("VE", "Bob", { clan: "Ventrue" }),
  ];
  if (cryptName) asVampire(must(state, "V1"), cryptName);
  const engine = new VtesEngine(state, testRegistry);
  return ids(engine)
    .filter((i) => i.startsWith("play:Bum's Rush:basic:V1:"))
    .map((i) => i.split(":")[4]!)
    .filter((id) => ["T1", "T2", "VE"].includes(id))
    .sort();
}

/** What a 1-blood card of these types and requirements costs Alice's V1 as
 *  `cryptName`, and what it costs Bob's plain W. */
function costs(cryptName: string, card: Omit<PricedCard, "name" | "bloodCost" | "poolCost">): [number, number] {
  const state = threeSeatGame();
  asVampire(must(state, "V1"), cryptName);
  const priced: PricedCard = { name: "Test Card", bloodCost: 1, poolCost: 0, ...card };
  return [
    playCostFor(state, priced, must(state, "V1"), null, null).blood,
    playCostFor(state, priced, must(state, "W"), null, null).blood,
  ];
}

// ---------------------------------------------------------------------------
// The opening
// ---------------------------------------------------------------------------

describe("the opening (§0.2)", () => {
  const entry = (id: number) => reg.entries[id];
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;

  it("opens Brujah 2–4, one clan", () => {
    expect(open).toContainEqual({ clan: "Brujah", groups: [2, 3, 4] });
  });

  // Allison Maller, Arnold Simpson, Brachah, Clifton Derrik, Garret,
  // Hezekiah Rutledge, Jeremy MacNeil, Mazz, Pug Jackson, Raziya Samater,
  // Steve Booth, Tayshawn Kearns.
  const FREE = [
    200056, 200139, 200216, 200283, 200494, 200596, 200693, 200967, 201135, 201169, 201317, 201350,
  ];
  const BUILT = [200554, 201176, 200011, 200675];

  it("admits the 12 vampires that print no ability", () => {
    for (const id of FREE) {
      const c = entry(id)?.card;
      expect(c?.kind, String(id)).toBe("crypt");
      expect(/^[^.:]*\.\s*$/.test(c && "cardText" in c ? String(c.cardText) : ""), String(id)).toBe(true);
    }
  });

  // Vampires later D waves built; each wave adds its own here.
  const LATER = [
    200289, // Constanza Vinti, D2
    201428, // Vasilis, D2
    201379, // Tomaine, D2
    201458, // Volker, D3
    200364, // Dónal O'Connor, D3
    201362, // Theo Bell (G2), D4
    200591, // Herbert Westin, D5
    200975, // Menele, D6
    200033, // Akram, D8
    200502, // Gengis, Bundle H's H8
    200694, // Jeremy MacNeil (ADV), H8
    200292, // Count Germaine, Bundle J's J3
    200293, // Count Germaine (ADV), J3
    200733, // Juggler, Bundle J's J5
    200678, // Jaroslav Pascek, J5
  ];

  it("admits exactly those 12, the four built and the later waves', and no other legacy Brujah", () => {
    const legacy = Object.values(reg.entries)
      .map((e) => e.card)
      .filter((c) => c.kind === "crypt" && c.clan === "Brujah")
      .filter((c) => !c.sets.some((s) => /Fifth|Sabbat V5|New Blood/.test(s)))
      .map((c) => c.id)
      .sort();
    expect(legacy).toEqual([...FREE, ...BUILT, ...LATER].sort());
  });

  it("admits all four data vampires as supported", () => {
    for (const id of BUILT) expect(entry(id)?.supported, String(id)).toBe(true);
  });

  // Theo Bell (G2) was the example here until D4 built him, and Jaroslav
  // Pascek (G3) until Bundle J's J5.
  it("keeps out a vampire in an open group whose ability isn't built (Joshua Tarnopolski, G3)", () => {
    expect(entry(200726)).toBeUndefined();
  });

  it("keeps out a vampire with no ability in a closed group (Don Cerro, G5)", () => {
    expect(entry(200361)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Bleed
// ---------------------------------------------------------------------------

describe("bleed: Gwendolyn and Adana +2, Jann +1", () => {
  it("Gwendolyn bleeds for 3", () => expect(bleedFor("Gwendolyn (G2)")).toBe(3));
  it("Adana de Sforza bleeds for 3", () => expect(bleedFor("Adana de Sforza (G4)")).toBe(3));
  it("Jann Berger bleeds for 2", () => expect(bleedFor("Jann Berger (G4)")).toBe(2));
  it("Reginald Moore adds no bleed", () => expect(bleedFor("Reginald Moore (G4)")).toBe(1));
  it("a vampire with no ability bleeds for 1 — the control", () => expect(bleedFor()).toBe(1));
});

// ---------------------------------------------------------------------------
// Adana de Sforza and Jann Berger: play-cost cuts
// ---------------------------------------------------------------------------

describe("Adana de Sforza (200011) — combat cards cost her 1 fewer blood", () => {
  it("a 1-blood combat card costs her 0, and a plain vampire 1", () => {
    expect(costs("Adana de Sforza (G4)", { types: ["combat"], requires: ["pot"] })).toEqual([0, 1]);
  });
  it("NEGATIVE SPACE: a 1-blood action modifier still costs her 1", () => {
    expect(costs("Adana de Sforza (G4)", { types: ["actionModifier"], requires: ["pre"] })).toEqual([1, 1]);
  });
});

describe("Jann Berger (200675) — cards requiring Potence cost him 1 fewer blood", () => {
  it("a 1-blood Potence combat card costs him 0, and a plain vampire 1", () => {
    expect(costs("Jann Berger (G4)", { types: ["combat"], requires: ["pot"] })).toEqual([0, 1]);
  });
  it("a Potence card of another type is cut too", () => {
    expect(costs("Jann Berger (G4)", { types: ["action"], requires: ["pot"] })).toEqual([0, 1]);
  });
  it("NEGATIVE SPACE: a 1-blood Celerity combat card still costs him 1", () => {
    expect(costs("Jann Berger (G4)", { types: ["combat"], requires: ["cel"] })).toEqual([1, 1]);
  });
});

// ---------------------------------------------------------------------------
// Reginald Moore: the Tremere bars and strength
// ---------------------------------------------------------------------------

describe("Reginald Moore (201176) — Tremere and Tremere antitribu", () => {
  it("hits a Tremere and a Tremere antitribu for 2 with a hand strike", () => {
    expect(handStrikeDamage("Tremere", "Reginald Moore (G4)")).toBe(2);
    expect(handStrikeDamage("Tremere antitribu", "Reginald Moore (G4)")).toBe(2);
  });
  it("NEGATIVE SPACE: hits a Ventrue for 1, and a plain vampire hits a Tremere for 1", () => {
    expect(handStrikeDamage("Ventrue", "Reginald Moore (G4)")).toBe(1);
    expect(handStrikeDamage("Tremere")).toBe(1);
  });

  it("can't block a Tremere or a Tremere antitribu, and blocks a Ventrue", () => {
    expect(blocksAgainst("Tremere", "Reginald Moore (G4)")).toEqual(["block:M"]);
    expect(blocksAgainst("Tremere antitribu", "Reginald Moore (G4)")).toEqual(["block:M"]);
    expect(blocksAgainst("Ventrue", "Reginald Moore (G4)")).toEqual(["block:M", "block:W"]);
  });
  it("NEGATIVE SPACE: a plain vampire blocks a Tremere", () => {
    expect(blocksAgainst("Tremere")).toEqual(["block:M", "block:W"]);
  });

  it("can't take an action to enter combat with a Tremere or a Tremere antitribu", () => {
    expect(rushTargets("Reginald Moore (G4)")).toEqual(["VE"]);
  });
  it("NEGATIVE SPACE: a plain vampire rushes all three", () => {
    expect(rushTargets()).toEqual(["T1", "T2", "VE"]);
  });
});

// ---------------------------------------------------------------------------
// Sect and title come from the printed line
// ---------------------------------------------------------------------------

describe("sect and title", () => {
  it.each([
    [200554, "innerCircle"],
    [200011, "innerCircle"],
    [200675, "prince"],
    [201176, "primogen"],
  ])("%i is a Camarilla Brujah %s", (id, title) => {
    const c = importCryptCard(id);
    expect(c.sect).toBe("camarilla");
    expect(c.title).toBe(title);
    expect(c.clan).toBe("Brujah");
  });
});
