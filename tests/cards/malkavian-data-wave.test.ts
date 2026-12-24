/**
 * Bundle F, wave F1 — the Malkavian and Malkavian antitribu opening and its
 * data vampires (docs/malkavian-design.md §0.2, §1): Kite (200786),
 * Persephone Tar-Anis (201110), Rodolfo (201196), The Colonel (200287),
 * Roger Farnsworth (201198), Muriel Foucade (201024), Quira, The Bitch
 * Queen (201146), Bloody Mary (200209) and Lazarus James (200822).
 *
 * No new engine code: each card is a flat static or the Black Hand tag, so
 * each test measures the effect against a vampire with no ability.
 *
 * In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { CombatFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentIntercept } from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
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
function bleedFor(state: GameState): number {
  const engine = new VtesEngine(state, testRegistry);
  const before = seat(state, "Bob").pool;
  runTrace(engine, [["Alice", "bleed:V1"]]);
  drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
  return before - seat(state, "Bob").pool;
}

/** Bob's W's intercept against Alice's V1 bleeding, at the block decision. */
function interceptOfW(cryptName?: string): number {
  const state = threeSeatGame();
  if (cryptName) asVampire(must(state, "W"), cryptName);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", "bleed:V1"]]);
  drive(engine, () => engine.decision()?.options.some((o) => o.id === "block:W") ?? false);
  const ev = [...state.eventLog].reverse().find((e) => e.type === "ActionAnnounced");
  if (!ev || ev.type !== "ActionAnnounced") throw new Error("no action announced");
  return currentIntercept(state, ev.actionId, "W");
}

/** Blood Bob's M has left after Alice's V1 hits it once with a hand strike. */
function handStrikeDamage(cryptName?: string): number {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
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

// ---------------------------------------------------------------------------
// The opening
// ---------------------------------------------------------------------------

describe("the opening (§0.2)", () => {
  const entry = (id: number) => reg.entries[id];
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;

  // Bundle H's wave H1 opened Malkavian group 3 beside F1's 4 and 5.
  it("opens Malkavian antitribu 2–4 and Malkavian 3–5, one clan each", () => {
    expect(open).toContainEqual({ clan: "Malkavian antitribu", groups: [2, 3, 4] });
    expect(open).toContainEqual({ clan: "Malkavian", groups: [3, 4, 5] });
  });

  // Apache Jones, Artemis, Beauregard Krueller, Bloodfeud, Boy Toy, Claven,
  // Dolphin Black, Jackie, Korah, Stavros, Uncle George, Yorik (antitribu);
  // Antoine, Arthur Denholm, Cassandra Langely, Florentina Lengauer, Morel.
  const FREE = [
    200122, 200143, 200182, 200208, 200215, 200281, 200355, 200658, 200791, 201313, 201408,
    201490, 200109, 200144, 200254, 200471, 201010,
  ];
  const BUILT = [200786, 201110, 201196, 200287, 201198, 201024, 201146, 200209, 200822];

  it("admits the 17 vampires that print no ability", () => {
    for (const id of FREE) {
      const c = entry(id)?.card;
      expect(c?.kind, String(id)).toBe("crypt");
      expect(/^[^.:]*\.\s*$/.test(c && "cardText" in c ? String(c.cardText) : ""), String(id)).toBe(true);
    }
  });

  // Vampires later F waves built; each wave adds its own here.
  const LATER = [
    200572, // Harold Zettler, F2a
    200137, // Aristotle de Laurent, F2b
    200186, // Bela, F2b
    201390, // Tryphosa, F2b
    200500, // General Perfidio Díos, F4
    200123, // Apolonia Czarnecki, F6
    200565, // Hannibal, F6
    201451, // Virgil, F6
    201085, // Osric Vladislav, F8
    200890, // Lutz von Hohenzollern, F8
    200498, // Gem Ghastly, F10
    200043, // Aleister Crowley, F10
    200631, // Imogen, F10
    201467, // White Lily, F9
    // Malkavian group 3, H1: the six that print no ability, then David Morgan.
    200012, 200374, 200444, 200990, 201141, 201381, 200326,
    201212, // Ruth McGinley, H3
  ];

  it("admits exactly those 17, the nine built and the later waves', and no other legacy Malkavian", () => {
    const legacy = Object.values(reg.entries)
      .map((e) => e.card)
      .filter((c) => c.kind === "crypt" && /^Malkavian/.test(c.clan ?? ""))
      .filter((c) => !c.sets.some((s) => /Fifth|Sabbat V5|New Blood/.test(s)))
      .map((c) => c.id)
      .sort();
    expect(legacy).toEqual([...FREE, ...BUILT, ...LATER].sort());
  });

  it("admits all nine data vampires as supported", () => {
    for (const id of BUILT) {
      expect(entry(id)?.supported, String(id)).toBe(true);
    }
  });

  // Hannibal (G2) was built in F6; his Advanced card is a different vampire
  // and still isn't.
  it("keeps out a vampire in an open group whose ability isn't built (Hannibal, ADV)", () => {
    expect(entry(200565)?.supported).toBe(true);
    expect(entry(200566)).toBeUndefined();
  });

  // Adelaide Davis (G3) was the example here until H1 opened her group.
  it("keeps out a vampire with no ability in a closed group (Ohanna, G2)", () => {
    expect(entry(201073)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// +1 bleed
// ---------------------------------------------------------------------------

describe("+1 bleed: Persephone Tar-Anis, Rodolfo, Quira, Bloody Mary, Lazarus James", () => {
  for (const name of [
    "Persephone Tar-Anis (G4)",
    "Rodolfo (G3)",
    "Quira, The Bitch Queen (G2)",
    "Bloody Mary (G5)",
    "Lazarus James (G4)",
  ]) {
    it(`${name} bleeds for 2`, () => {
      const state = threeSeatGame();
      asVampire(must(state, "V1"), name);
      expect(bleedFor(state)).toBe(2);
    });
  }

  it("a vampire with no ability bleeds for 1 — the control", () => {
    expect(bleedFor(threeSeatGame())).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Kite: +1 intercept
// ---------------------------------------------------------------------------

describe("Kite (200786) — +1 intercept", () => {
  it("has 1 intercept when blocking", () => {
    expect(interceptOfW("Kite (G2)")).toBe(1);
  });
  it("a vampire with no ability has 0 — the control", () => {
    expect(interceptOfW()).toBe(0);
  });
  it("adds no bleed", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Kite (G2)");
    expect(bleedFor(state)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Muriel Foucade: +1 strength
// ---------------------------------------------------------------------------

describe("Muriel Foucade (201024) — +1 strength", () => {
  it("hits for 2 with a hand strike", () => {
    expect(handStrikeDamage("Muriel Foucade (G2)")).toBe(2);
  });
  it("a vampire with no ability hits for 1 — the control", () => {
    expect(handStrikeDamage()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Black Hand: The Colonel, Roger Farnsworth
// ---------------------------------------------------------------------------

describe("Black Hand (The Colonel, Roger Farnsworth)", () => {
  for (const name of ["The Colonel (G3)", "Roger Farnsworth (G3)"]) {
    it(`${name} carries the blackHand tag and nothing else`, () => {
      const e = testRegistry[name]?.cryptEntry?.();
      expect(e?.tags).toEqual(["blackHand"]);
      expect(e?.statics).toEqual({});
      const state = threeSeatGame();
      asVampire(must(state, "V1"), name);
      expect(bleedFor(state)).toBe(1);
    });
  }

  it("a data vampire with a static carries no blackHand tag — the control", () => {
    expect(testRegistry["Kite (G2)"]?.cryptEntry?.().tags).not.toContain("blackHand");
  });
});

// ---------------------------------------------------------------------------
// Sect and title come from the printed line
// ---------------------------------------------------------------------------

describe("sect and title", () => {
  it("Kite and Rodolfo are Sabbat bishops", () => {
    for (const id of [200786, 201196]) {
      const c = importCryptCard(id);
      expect(c.sect).toBe("sabbat");
      expect(c.title).toBe("bishop");
      expect(c.clan).toBe("Malkavian antitribu");
    }
  });
  it("Bloody Mary is a Camarilla primogen; Lazarus James has no title", () => {
    const mary = importCryptCard(200209);
    expect(mary.sect).toBe("camarilla");
    expect(mary.title).toBe("primogen");
    const laz = importCryptCard(200822);
    expect(laz.sect).toBe("camarilla");
    expect(laz.title).toBeFalsy();
  });
});
