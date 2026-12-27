/**
 * Bundle I, wave I1: the four Sabbat clan openings and their data vampires
 * (docs/sabbat-clans-design.md §0.1, §1): Dylan (200394), Lazverinus
 * (200823), Calebos (200234), Jost Werner (200727), Ingram Frizer (200633),
 * Skryta Zyleta (201296), Miller Delmardigan (200989), Mitru (201002),
 * Christanius (200272), and Jessica ADV (200700).
 *
 * No new engine code: each effect is measured against a vampire with no
 * ability. In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { GameState, PricedCard, VtesEngine } from "../../src/engine/index.ts";
import {
  currentIntercept, currentStealth, effectiveTitle, handSizeOf, isBlackHand, playCostFor,
} from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeMinion, runTrace, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, board, combat, drive, events, give, intoCombat, must, offered, pick, seat, strikeTime, taken,
} from "./block-combat.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;

const DYLAN = "Dylan (G2)";
const LAZ = "Lazverinus, Thrall of Lambach (G2)";
const CALEBOS = "Calebos (G2)";
const JOST = "Jost Werner (G2)";
const FRIZER = "Ingram Frizer (G3)";
const SKRYTA = "Skryta Zyleta (G3)";
const MILLER = "Miller Delmardigan, Teacher of Bahari (G2)";
const MITRU = "Mitru the Hunter (G4)";
const CHRIS = "Christanius Lionel, The Mad Chronicler (G2)";
const JESSICA = "Jessica (G2 ADV)";

// ---------------------------------------------------------------------------
// The openings
// ---------------------------------------------------------------------------

describe("the openings (§0.1)", () => {
  const entry = (id: number) => reg.entries[id];
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;
  const OPENED: Record<string, number[]> = {
    "Ventrue antitribu": [2],
    "Nosferatu antitribu": [2, 3],
    "Toreador antitribu": [2, 3],
    "Gangrel antitribu": [3, 4],
  };

  const FREE: Record<number, string> = {
    200509: "Gerard (G2)",
    200635: "Ingrid Russo (G2)",
    200729: "Juan Cali (G2)",
    200940: "Marlene, The Infernalist (G2)",
    201425: "Vanessa (G2)",
    200315: "Dani (G2)",
    200719: "Josef (G2)",
    201077: "Olivia (G2)",
    201377: "Tock (G3)",
    200617: "Ian Wallingford (G2)",
    200699: "Jessica (G2)",
    200802: "Lachlan, Noddist (G2)",
    200849: "Lolita (G2)",
    201218: "Sabrina (G3)",
    200701: "Jesús Alcalá (G3)",
    201251: "Scarlet Carson O'Toole (G3)",
    200336: "Denette Stensen (G4)",
    200687: "Jeffrey Mullins (G4)",
    200198: "Billy (G2)",
    201231: "Samson (G2)",
    200020: "Agatha (G2)",
    201058: "Nigel the Shunned (G2)",
    201088: "Ox, Viceroy of the Hollows (G2)",
    201276: "Shannon Price, the Whisperer (G2)",
    201380: "Tommy (G2)",
    200251: "Carter (G2)",
    200978: "Mercy, Knight Inquisitor (G2)",
    201178: "Remilliard, Devout Crusader (G2)",
    201441: "Victor Revell, Loyalist (G2)",
    200299: "Creamy Jade (G3)",
    201055: "Nicholas Chang (G3)",
    200922: "Maria Stone (G3)",
    200197: "Bill Butler (G4)",
    200267: "Charlie Tyne (G4)",
    200484: "Frère Marc (G4)",
    200882: "Lula Burch (G4)",
    201479: "Xendil Charmer (G4)",
  };
  const BUILT = [200394, 200823, 200234, 200727, 200633, 201296, 200989, 201002, 200272, 200700];
  // Vampires later I waves build; each wave adds its own here.
  const LATER: number[] = [
    200179, 200424, 200232, // Beast, Enkidu, Cailean (I3)
    200367, 200540, 200960, 201354, 201489, // Donatien, Greta, Matteus, Teresita, Yong-Sun ADV (I4)
    201140, 201448, // Quentin, Vincent Day (I5)
    200797, 201435, // Kyle Strathcona, Venere (I6)
    200771, // Kendrick (I7)
    200357, // Dominique (I8)
    200574, // Harry Reese (I10)
    200575, 201123, // Hartmut Stover, Phillipe Rigaud (I11)
  ];

  // Bundle J opened Nosferatu antitribu 4 (red-list-openings-wave.test.ts).
  it("opens the four clans' groups, and Banu Haqim 4 with wave I3", () => {
    expect(open).toContainEqual({ clan: "Ventrue antitribu", groups: [2] });
    expect(open).toContainEqual({ clan: "Nosferatu antitribu", groups: [2, 3, 4] });
    expect(open).toContainEqual({ clan: "Toreador antitribu", groups: [2, 3, 4, 5] });
    expect(open).toContainEqual({ clan: "Gangrel antitribu", groups: [3, 4] });
    expect(open).toContainEqual({ clan: "Banu Haqim", groups: [4] });
  });

  // Antara (200108) is Bundle J's, wave J3. Kamau Jafari (200748) prints
  // "Laibon." and nothing more, and has been free since Bundle K let the
  // Laibon in (docs/laibon-design.md §0.1).
  it("Banu Haqim 4 admits Michael diCarlo, Antara, and Kamau Jafari alone", () => {
    const four = Object.values(reg.entries)
      .map((e) => e.card)
      .filter((c) => c.kind === "crypt" && c.clan === "Banu Haqim" && Number(c.group) === 4);
    expect(four.map((c) => c.id).sort()).toEqual([200108, 200748, 200981]);
  });

  it("admits the 37 vampires that print no ability", () => {
    expect(Object.keys(FREE)).toHaveLength(37);
    for (const [id, name] of Object.entries(FREE)) {
      const c = entry(Number(id))?.card;
      expect(c?.kind, name).toBe("crypt");
      expect(c?.name).toBe(name);
      expect(/^[^.:]*\.\s*$/.test(c && "cardText" in c ? String(c.cardText) : ""), name).toBe(true);
    }
  });

  it("admits exactly those 37, the ten built, and the later waves', from the opened groups", () => {
    const legacy = Object.values(reg.entries)
      .map((e) => e.card)
      .filter((c) => c.kind === "crypt" && OPENED[c.clan]?.includes(Number(c.group)))
      .filter((c) => !c.sets.some((s) => /Fifth Edition|Sabbat V5|New Blood/.test(s)))
      .map((c) => c.id)
      .sort();
    expect(legacy).toEqual([...Object.keys(FREE).map(Number), ...BUILT, ...LATER].sort());
  });

  it("admits the built vampires as supported", () => {
    for (const id of [...BUILT, ...LATER]) expect(entry(id)?.supported, String(id)).toBe(true);
  });
});

describe("sect and title come from the printed line", () => {
  it.each([
    [200394, "Ventrue antitribu", null],
    [200823, "Ventrue antitribu", "archbishop"],
    [200234, "Nosferatu antitribu", "bishop"],
    [200727, "Toreador antitribu", null],
    [200633, "Nosferatu antitribu", null],
    [201296, "Gangrel antitribu", null],
    [200989, "Toreador antitribu", "bishop"],
    [201002, "Gangrel antitribu", null],
    [200272, "Nosferatu antitribu", null],
    [200700, "Toreador antitribu", "bishop"],
  ])("%i is Sabbat, %s, title %s", (id, clan, title) => {
    const c = importCryptCard(id);
    expect([c.sect, c.clan, c.title]).toEqual(["sabbat", clan, title]);
  });
});

// ---------------------------------------------------------------------------
// The flat statics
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
    // M needs intercept to block through Jost's stealth.
    must(s, "M").attached.push({
      card: { id: "eyes", name: "Test Eyes" }, locked: false, usedThisPhase: false, statics: { intercept: 1 }, tags: [],
    });
  });
  drive(engine, strikeTime(engine, "Alice"));
  combat(state)!.range = "close";
  pick(engine, "strike:hand");
  drive(engine, () => taken(state, "M").length > 0);
  return taken(state, "M")[0]![0];
}

function actionOf(state: GameState): string {
  const af = state.frames.find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action underway");
  return af.actionId;
}

/** V1's stealth on a bleed, and M's intercept against it. */
function stealthAndIntercept(cryptName?: string): [number, number] {
  const { state, engine } = board((s) => {
    if (cryptName) asVampire(s, "V1", cryptName);
  });
  runTrace(engine, [["Alice", "bleed:V1"]]);
  return [currentStealth(state, actionOf(state)), currentIntercept(state, actionOf(state), "M")];
}

/** [bleed, strength, stealth, intercept, Black Hand] of V1 as this card. */
function profile(cryptName?: string): [number, number, number, number, boolean] {
  const { state } = board((s) => {
    if (cryptName) asVampire(s, "V1", cryptName);
  });
  const [stealth, intercept] = stealthAndIntercept(cryptName);
  return [bleedFor(cryptName), handStrike(cryptName), stealth, intercept, isBlackHand(must(state, "V1"))];
}

describe("the flat statics", () => {
  const PLAIN: [number, number, number, number, boolean] = [1, 1, 0, 0, false];

  it("a vampire with no ability: the control", () => {
    expect(profile()).toEqual(PLAIN);
  });

  it.each<[string, [number, number, number, number, boolean]]>([
    [DYLAN, [2, 1, 0, 0, false]],
    [LAZ, [1, 3, 0, 0, false]],
    [CALEBOS, [1, 2, 0, 0, false]],
    [JOST, [1, 1, 1, 0, false]],
    [FRIZER, [1, 1, 0, 0, true]],
    [SKRYTA, [1, 1, 0, 0, true]],
    [MILLER, [1, 2, 0, 0, false]],
    [MITRU, [1, 1, 0, 0, false]],
    [CHRIS, [1, 1, 0, 0, false]],
    [JESSICA, [1, 1, 0, 0, false]], // nothing on a bleed
  ])("%s has its own trait and nothing else", (name, want) => {
    expect(profile(name)).toEqual(want);
  });
});

// ---------------------------------------------------------------------------
// Miller and Mitru
// ---------------------------------------------------------------------------

/** What a card costs Alice's V1 as `cryptName`, and Bob's plain M. */
function costs(cryptName: string, card: Partial<PricedCard>): [number, number] {
  const { state } = board((s) => asVampire(s, "V1", cryptName));
  const priced: PricedCard = {
    name: "Test Card", bloodCost: 1, poolCost: 0, types: ["combat"], requires: [], ...card,
  };
  return [
    playCostFor(state, priced, must(state, "V1"), null, null).blood,
    playCostFor(state, priced, must(state, "M"), null, null).blood,
  ];
}

describe.each([MILLER, MITRU])("%s: Celerity costs 1 less blood", (name) => {
  it("cuts the Celerity line of any card type, and never below 0", () => {
    expect(costs(name, { requires: ["cel"] })).toEqual([0, 1]);
    expect(costs(name, { requires: ["cel", "pre"], types: ["action"], bloodCost: 2 })).toEqual([1, 2]);
    expect(costs(name, { requires: ["cel"], bloodCost: 0 })).toEqual([0, 0]);
  });

  it("NEGATIVE SPACE: not another Discipline, no Discipline, or a pool cost", () => {
    expect(costs(name, { requires: ["pre"] })).toEqual([1, 1]);
    expect(costs(name, { requires: [] })).toEqual([1, 1]);
    const { state } = board((s) => asVampire(s, "V1", name));
    const ally: PricedCard = { name: "Test Card", bloodCost: 0, poolCost: 2, types: ["ally"], requires: ["cel"] };
    expect(playCostFor(state, ally, must(state, "V1"), null, null)).toEqual({ blood: 0, pool: 2 });
  });
});

// ---------------------------------------------------------------------------
// Christanius
// ---------------------------------------------------------------------------

describe("Christanius (200272): +1 hand size while ready", () => {
  const size = (cryptName: string | null, tweak: (s: GameState) => void = () => {}): number => {
    const { state } = board((s) => {
      if (cryptName) asVampire(s, "V1", cryptName);
      tweak(s);
    });
    return handSizeOf(state, "Alice") - handSizeOf(state, "Bob");
  };

  it("adds 1 to his controller's hand size only", () => {
    expect(size(CHRIS)).toBe(1);
    expect(size(null)).toBe(0);
  });

  it("gives nothing in torpor", () => {
    expect(size(CHRIS, (s) => void (must(s, "V1").inTorpor = true))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Jessica and Lachlan
// ---------------------------------------------------------------------------

/** V1's stealth as she calls a political action. */
function politicalStealth(cryptName?: string): number {
  const { state, engine } = board((s) => {
    if (cryptName) asVampire(s, "V1", cryptName);
    give(s, "Alice", "Anarchist Uprising");
  });
  pick(engine, "play:Anarchist Uprising");
  drive(engine, () => state.frames.some((f) => f.kind === "action"));
  return currentStealth(state, actionOf(state));
}

/** A minion as this vampire card prints it. */
function printed(state: GameState, minion: string, id: number): void {
  const c = importCryptCard(id);
  Object.assign(must(state, minion), {
    name: c.name, clan: c.clan, sect: c.sect, title: c.title, capacity: c.capacity,
    ...(c.titleCity !== undefined ? { titleCity: c.titleCity } : {}),
  });
}

/** The titles contested once V1 and M sit down as these two cards. */
function contested(mine: number, theirs: number): string[] {
  const { state, engine } = board((s) => {
    printed(s, "V1", mine);
    printed(s, "M", theirs);
  });
  engine.decision();
  return events(state, "TitleContested").map((e) => `${e.minion} ${e.title} ${e.city}`).sort();
}

/** Alice's influence phase, Jessica's base card ready as V1, the advanced
 *  card uncontrolled, and Lucubratio across the table. */
function influence(): { state: GameState; engine: VtesEngine } {
  return board((s) => {
    const tf = s.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    Object.assign(tf, { phase: "influence", transfersLeft: 4, turnNumber: 5 });
    seat(s, "Alice").pool = 20;
    printed(s, "V1", 200699);
    printed(s, "M", 200877);
    const holder = makeMinion("adv", "Alice", { name: JESSICA, clan: "Toreador antitribu", sect: "sabbat", capacity: 8, blood: 0 });
    seat(s, "Alice").minions.push(holder);
    asVampire(s, "adv", JESSICA);
    seat(s, "Alice").minions.pop();
    seat(s, "Alice").uncontrolled.push({ card: holder, counters: 0 });
  });
}

describe("Jessica (200700)", () => {
  it("has +1 stealth on a political action", () => {
    expect(politicalStealth(JESSICA)).toBe(politicalStealth() + 1);
  });

  it("merged, is Archbishop of Brussels and contests Lucubratio", () => {
    const { state, engine } = influence();
    expect(events(state, "TitleContested")).toEqual([]);
    expect(offered(engine, "inf:merge:adv")).toBe(true);
    runTrace(engine, [["Alice", "inf:merge:adv"]]);
    const m = must(state, "V1");
    expect(m).toMatchObject({ name: JESSICA, sect: "sabbat" });
    expect(events(state, "TitleGranted")).toMatchObject([{ minion: "V1", title: "archbishop", city: "Brussels" }]);
    expect(events(state, "TitleContested").map((e) => e.minion).sort()).toEqual(["M", "V1"]);
    // While it's contested, she's treated as if she had no title (p. 18).
    expect(effectiveTitle(m)).toBeNull();
  });

  it("NEGATIVE SPACE: unmerged, she's a bishop and contests nothing", () => {
    expect(importCryptCard(200700)).toMatchObject({ title: "bishop" });
    expect(importCryptCard(200700).titleCity).toBeUndefined();
    expect(contested(200700, 200877)).toEqual([]);
    expect(testRegistry[JESSICA]!.merged).toEqual({ title: "archbishop", city: "Brussels" });
  });
});

describe("Lachlan (200802)", () => {
  it("contests Archbishop of Chicago with Antón de Concepción", () => {
    expect(contested(200802, 200114)).toEqual(["M archbishop Chicago", "V1 archbishop Chicago"]);
  });

  it("NEGATIVE SPACE: Lazverinus of Houston doesn't", () => {
    expect(contested(200823, 200114)).toEqual([]);
  });
});
