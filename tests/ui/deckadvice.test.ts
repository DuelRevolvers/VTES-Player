/**
 * The deck advisor (docs/deck-advice-design.md, phase 1).
 *
 * Positives AND negatives for every tip family, because a tip that never
 * fires and a tip that always fires look the same from a green run
 * ("empty for the wrong reason", CLAUDE.md).
 */

import { describe, expect, it } from "vitest";
import catalogJson from "../../src/cards/catalog.json";
import registryJson from "../../src/cards/registry.json";
import normsJson from "../../src/cards/deck-norms.json";
import rulesJson from "../../config/deck-advice.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import {
  ADVICE_DISMISSED_KEY,
  ADVICE_SETTINGS_KEY,
  ARCHETYPES,
  MEASURES,
  adviseDeck,
  buildNorms,
  chanceOfNone,
  fillTemplate,
  guessArchetype,
  isCheckId,
  isMeasureId,
  loadAdviceSettings,
  measureDeck,
  saveAdviceSettings,
  scopeOfRows,
  guideVars,
  stepNow,
  substitutesFor,
  tipsForStep,
  type AdviceRules,
  type DeckNorms,
} from "../../src/ui/deckadvice.ts";
import { sectionOf } from "../../src/ui/deckbuild.ts";
import { scopeMiss } from "../../src/ui/cardsearch.ts";

const catalog = catalogJson as unknown as CatalogFile;
const rules = rulesJson as unknown as AdviceRules;
const norms = normsJson as unknown as DeckNorms;
const byId = new Map(catalog.cards.map((c) => [c.id, c]));
type Row = { card: CatalogCard; copies: number };

/** Library cards by predicate, so a fixture builds what it needs. */
const pick = (n: number, ok: (c: CatalogCard) => boolean): CatalogCard[] => {
  const got = catalog.cards.filter((c) => c.kind === "library" && ok(c)).slice(0, n);
  expect(got.length, "the catalogue has enough cards for this fixture").toBe(n);
  return got;
};

const fullPrecons: Row[][] = (
  registryJson as unknown as { precons: Array<{ cards: Array<{ id: number; copies: number }> }> }
).precons
  .map((p) => p.cards.flatMap((c) => (byId.has(c.id) ? [{ card: byId.get(c.id)!, copies: c.copies }] : [])))
  .filter((rows) => {
    const m = measureDeck(rows);
    return m.cryptSize >= 12 && m.librarySize >= 60;
  });

const tipIds = (rows: Row[]): string[] => adviseDeck(rows, rules, norms).tips.map((t) => t.id);

describe("exact odds", () => {
  it("matches the worked example: 3 Obfuscate vampires in 12, none in the first 4", () => {
    expect(chanceOfNone(12, 3, 4)).toBeCloseTo(126 / 495, 12);
  });
  it("is certain with no hits and impossible when the draw must hit", () => {
    expect(chanceOfNone(12, 0, 4)).toBe(1);
    expect(chanceOfNone(12, 9, 4)).toBe(0);
    expect(chanceOfNone(4, 1, 4)).toBe(0);
  });
});

describe("the tips file", () => {
  it("names only measures, checks and sources that exist", () => {
    for (const r of rules.rules) {
      expect(r.when !== undefined || r.check !== undefined, `${r.id} has a trigger`).toBe(true);
      for (const c of r.when ?? []) expect(isMeasureId(c.measure), `${r.id}: ${c.measure}`).toBe(true);
      if (r.check) expect(isCheckId(r.check), `${r.id}: ${r.check}`).toBe(true);
      // "norms" is the one source resolved from the norms file's own credit,
      // so a tip cites the TWDA or the precons by whichever built the file.
      for (const s of r.sources) {
        if (s !== "norms") expect(rules.sources[s], `${r.id}: source ${s}`).toBeDefined();
      }
      expect(r.sources.length, `${r.id} cites something`).toBeGreaterThan(0);
    }
    expect(new Set(rules.rules.map((r) => r.id)).size).toBe(rules.rules.length);
  });

  it("fills every placeholder in every tip", () => {
    const m = measureDeck(fullPrecons[0]!);
    // Every variable any check gives; the lopsided tip's two shares too.
    const checkVars = {
      discipline: "Obfuscate",
      demand: "8",
      supply: "3",
      crypt: "12",
      odds: "25%",
      libShare: "40%",
      cryptShare: "15%",
    };
    for (const r of rules.rules) {
      const vars = r.check ? checkVars : {};
      expect(fillTemplate(r.say, m, norms, vars), `${r.id} say`).not.toBeNull();
      expect(fillTemplate(r.why, m, norms, vars), `${r.id} why`).not.toBeNull();
    }
    expect(fillTemplate("{m:mastrs}", m, norms)).toBeNull();
    expect(fillTemplate("{n:masters.p99}", m, norms)).toBeNull();
  });

  it("never words a tip as a rule", () => {
    for (const r of rules.rules) expect(`${r.say} ${r.why}`, r.id).not.toMatch(/\bmust\b|\billegal\b/i);
  });

  it("keeps the bot style words out of everything the advisor shows", () => {
    const shown = [JSON.stringify(rulesJson), ...Object.keys(ARCHETYPES), ...Object.values(ARCHETYPES)].join(" ");
    expect(shown).not.toMatch(/bruiser|stalker|turtle|politician|playstyle/i);
  });
});

describe("the guided build (§6.3)", () => {
  const steps = rules.steps;
  const tipTopics = new Set(rules.rules.map((r) => r.topic));

  it("has the six steps, in the design's order", () => {
    expect(steps.map((s) => s.id)).toEqual(["theme", "crypt", "payload", "defence", "masters", "review"]);
  });

  it("names only tip topics that exist, and every topic has a step of its own", () => {
    for (const s of steps) {
      if (s.topics === "all") continue;
      for (const t of s.topics) expect(tipTopics.has(t), `${s.id}: topic ${t}`).toBe(true);
    }
    // "size" is the review step's own subject; every other topic must be
    // reachable before the review, or the guide would teach it nowhere.
    const named = new Set(steps.flatMap((s) => (s.topics === "all" ? [] : s.topics)));
    for (const t of tipTopics) if (t !== "size") expect(named.has(t), `topic ${t}`).toBe(true);
    expect(steps.filter((s) => s.topics === "all").map((s) => s.id)).toEqual(["review"]);
  });

  it("cites sources that exist", () => {
    for (const s of steps) {
      expect(s.sources.length, s.id).toBeGreaterThan(0);
      for (const id of s.sources) expect(rules.sources[id], `${s.id}: ${id}`).toBeDefined();
    }
  });

  it("fills every step's line on a precon AND on an empty deck, which Start from scratch opens", () => {
    for (const s of steps) {
      expect(stepNow(s, fullPrecons[0]!, norms), `${s.id} on a precon`).not.toBeNull();
      expect(stepNow(s, [], norms), `${s.id} on an empty deck`).not.toBeNull();
    }
    expect(guideVars([])).toEqual({ archetype: "has no clear archetype yet", disciplines: "none yet" });
    expect(guideVars(fullPrecons[0]!).disciplines).not.toBe("none yet");
  });

  it("shows a step only its own tips, and the review step all of them", () => {
    const vampires = catalog.cards.filter((c) => c.kind === "crypt" && c.status === "playable");
    // 30 masters in 90: more than nine in ten winning decks run, so the
    // masters tip fires whatever the norms say the usual range is.
    const masters = pick(30, (c) => c.types.includes("Master") && !/\btrifle\b/i.test(c.text));
    const plain = pick(60, (c) => c.types.length === 1 && c.types[0] === "Action" && c.disciplines.length === 0);
    const deck: Row[] = [
      ...vampires.slice(0, 12).map((c) => ({ card: c, copies: 1 })),
      ...masters.map((c) => ({ card: c, copies: 1 })),
      ...plain.map((c) => ({ card: c, copies: 1 })),
    ];
    const tips = adviseDeck(deck, rules, norms).tips;
    const topics = new Set(tips.map((t) => t.topic));
    expect(topics.has("masters") && topics.has("crypt"), "fixture: tips of two topics").toBe(true);
    const at = (id: string) => steps.find((s) => s.id === id)!;
    expect(tipsForStep(tips, at("masters")).every((t) => t.topic === "masters")).toBe(true);
    expect(tipsForStep(tips, at("masters")).length).toBeGreaterThan(0);
    expect(tipsForStep(tips, at("crypt")).some((t) => t.topic === "masters")).toBe(false);
    expect(tipsForStep(tips, at("theme"))).toEqual([]);
    expect(tipsForStep(tips, at("review"))).toEqual(tips);
  });
});

describe("the norms file", () => {
  it("is built from the TWDA, with every measure the advisor has", () => {
    // The snapshot is not committed, so this cannot rebuild the file the
    // way phase 1's test did. It pins what can be checked without it: the
    // source, and that a measure added since the last build is a failure
    // here rather than a tip that silently falls back to its number.
    expect(norms.source).toBe("tournament-winning decks");
    expect(norms.decks).toBeGreaterThan(4000);
    expect(Object.keys(norms.measures).sort()).toEqual(Object.keys(MEASURES).sort());
    expect(norms.credit?.url).toMatch(/^https?:\/\//);
  });

  it("names only cards the catalogue has (§5.4)", () => {
    const ids = [
      ...Object.keys(norms.cards ?? {}).map(Number),
      ...Object.keys(norms.affinity ?? {}).map(Number),
      ...Object.values(norms.affinity ?? {}).flatMap((l) => l.map(([id]) => id)),
    ];
    expect(ids.length).toBeGreaterThan(1000);
    for (const id of ids) expect(byId.has(id), `card ${id}`).toBe(true);
    // Partners are library cards: a suggestion is something to ADD.
    for (const l of Object.values(norms.affinity ?? {})) {
      for (const [id] of l) expect(byId.get(id)!.kind).toBe("library");
    }
  });

  it("holds statistics only: no deck list, no player, no event (§9.1 decision 2)", () => {
    // Every string in the file, wherever it sits. A deck name, a player or
    // an event would be a string; the statistics are all numbers.
    const strings: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(normsJson);
    expect(strings.sort()).toEqual([norms.credit!.title, norms.credit!.url!, norms.source].sort());
    // `themes` (§11.2) is card ids and percentages: numbers, like the rest.
    const allowed = ["source", "credit", "decks", "measures", "byArchetype", "eras", "cards", "affinity", "themes"];
    for (const k of Object.keys(normsJson)) expect(allowed, k).toContain(k);
  });

  it("still builds the phase 1 precon norms, the fallback with no snapshot", () => {
    const precons = buildNorms("full precons", fullPrecons);
    expect(precons.decks).toBe(fullPrecons.length);
    expect(Object.keys(precons.measures).sort()).toEqual(Object.keys(MEASURES).sort());
  });
});

describe("tips on the precons", () => {
  it("no tip fires on every full precon — one that did would be noise", () => {
    const fired = new Map<string, number>();
    for (const deck of fullPrecons) {
      for (const id of new Set(tipIds(deck).map((t) => t.split(":")[0]!))) {
        fired.set(id, (fired.get(id) ?? 0) + 1);
      }
    }
    for (const [id, n] of fired) expect(n, id).toBeLessThan(fullPrecons.length);
  });
});

describe("each tip family, both ways", () => {
  const vampires = catalog.cards.filter((c) => c.kind === "crypt" && c.status === "playable");
  const crypt12: Row[] = vampires.slice(0, 12).map((c) => ({ card: c, copies: 1 }));
  const plain = pick(80, (c) => c.types.length === 1 && c.types[0] === "Action" && c.disciplines.length === 0);
  const masters = pick(30, (c) => c.types.includes("Master") && !/\btrifle\b/i.test(c.text));
  const lib = (nMasters: number, nOther: number): Row[] => [
    ...masters.slice(0, nMasters).map((c) => ({ card: c, copies: 1 })),
    ...plain.slice(0, nOther).map((c) => ({ card: c, copies: 1 })),
  ];

  it("masters-many: 28 of 88 fires; 20 of 80, which VEKN's 20% would flag, does not", () => {
    // Phase 3 finding: half the winning decks run more than VEKN's 20%, so
    // the tip fires above the 90th percentile of the norms instead.
    expect(norms.measures.nonTrifleMasters!.p90, "fixture: 28 is above the norm").toBeLessThan(28);
    expect(norms.measures.masterShare!.p90, "fixture: 25% is under the norm").toBeGreaterThan(0.25);
    expect(tipIds([...crypt12, ...lib(28, 60)])).toContain("masters-many");
    expect(tipIds([...crypt12, ...lib(20, 60)])).not.toContain("masters-many");
    expect(tipIds([...crypt12, ...lib(12, 65)])).not.toContain("masters-many");
  });

  it("masters-few: 5 of 77 fires; 12 of 77 does not", () => {
    expect(tipIds([...crypt12, ...lib(5, 72)])).toContain("masters-few");
    expect(tipIds([...crypt12, ...lib(12, 65)])).not.toContain("masters-few");
  });

  it("library-large: 90 fires; 80 does not", () => {
    expect(tipIds([...crypt12, ...lib(14, 76)])).toContain("library-large");
    expect(tipIds([...crypt12, ...lib(14, 66)])).not.toContain("library-large");
  });

  it("star-copies: twelve singletons fires; a vampire at 3 copies does not", () => {
    expect(tipIds([...crypt12, ...lib(12, 65)])).toContain("star-copies");
    const triple = [{ card: vampires[0]!, copies: 3 }, ...crypt12.slice(1, 10)];
    expect(tipIds([...triple, ...lib(12, 65)])).not.toContain("star-copies");
  });

  it("thin-discipline: 3 Obfuscate vampires of 12 fires at 25%; 6 of 12 does not", () => {
    const obf = vampires.filter((c) => c.disciplines.includes("obf"));
    const noObf = vampires.filter((c) => !c.disciplines.includes("obf"));
    const obfCards = pick(8, (c) => c.disciplines.length === 1 && c.disciplines[0] === "obf");
    const withObf = (k: number): Row[] => [
      ...obf.slice(0, k).map((c) => ({ card: c, copies: 1 })),
      ...noObf.slice(0, 12 - k).map((c) => ({ card: c, copies: 1 })),
      ...obfCards.map((c) => ({ card: c, copies: 1 })),
      ...lib(12, 57),
    ];
    const thin = adviseDeck(withObf(3), rules, norms).tips.find((t) => t.id.startsWith("thin-discipline"));
    expect(thin?.say).toContain("Obfuscate");
    expect(thin?.why).toContain("25%");
    expect(tipIds(withObf(6)).some((t) => t.startsWith("thin-discipline"))).toBe(false);
  });

  it("no-combat-management: fires on a deck with no combat cards, but not on a Bleed deck", () => {
    // A stealth Bleed deck avoids combat by not being blocked, so a low
    // combat share is its plan (owner, 2026-11-28). Both decks have none.
    const sneaky = pick(20, (c) =>
      c.types.length === 1 && c.types[0] === "Action" &&
      /\+1 stealth/i.test(c.text) &&
      // No combat card, and nothing that also reads as Vote, Wall or Rush,
      // which would make the guess Toolbox.
      !/dodge|maneuver|press|prevent|vote|intercept|enter combat|additional strike|as (?:though|if) un/i.test(c.text));
    // Many plain actions say "+1 stealth" too, so the base is built from
    // ones that do not: the only difference between the decks is `sneaky`.
    // Only 17 such cards exist, so they go in at 5 copies each.
    const quiet = pick(13, (c) =>
      c.types.length === 1 && c.types[0] === "Action" && c.disciplines.length === 0 &&
      !/stealth|bleed|dodge|maneuver|press|prevent/i.test(c.text));
    const base = (n: number): Row[] => [
      ...crypt12,
      ...masters.slice(0, 12).map((c) => ({ card: c, copies: 1 })),
      ...quiet.slice(0, n / 5).map((c) => ({ card: c, copies: 5 })),
    ];
    const bleedDeck = [...base(45), ...sneaky.map((c) => ({ card: c, copies: 1 }))];
    const plainDeck = base(65);
    expect(guessArchetype(bleedDeck)?.name, "fixture: the panel calls it Bleed").toBe("Bleed");
    expect(guessArchetype(plainDeck)?.name ?? null).not.toBe("Bleed");
    expect(MEASURES.combatShare(measureDeck(bleedDeck))).toBeLessThan(0.07);
    expect(tipIds(plainDeck)).toContain("no-combat-management");
    expect(tipIds(bleedDeck)).not.toContain("no-combat-management");
  });

  it("stays quiet on an empty deck", () => {
    expect(tipIds([])).toEqual([]);
    expect(guessArchetype([])).toBeNull();
  });
});

describe("the archetype guess", () => {
  it("never guesses Combo, which a count of card kinds cannot see", () => {
    for (const deck of fullPrecons) expect(guessArchetype(deck)?.name).not.toBe("Combo");
  });
});

describe("substitutes", () => {
  const absent = catalog.cards.find(
    (c) => c.kind === "library" && c.status === "absent" && c.types[0] === "Action Modifier" && c.disciplines.includes("obf"),
  )!;
  const obfVampire = catalog.cards.find(
    (c) => c.kind === "crypt" && c.status === "playable" && c.disciplines.includes("obf"),
  )!;
  const scope = scopeOfRows([{ card: obfVampire, copies: 1 }]);

  it("offers only playable cards of the same section that the crypt can play", () => {
    expect(absent, "fixture: an absent Obfuscate modifier exists").toBeDefined();
    const subs = substitutesFor(absent, catalog.cards, scope);
    expect(subs.length).toBeGreaterThan(0);
    for (const s of subs) {
      expect(s.status).toBe("playable");
      expect(sectionOf(s)).toBe(sectionOf(absent));
      expect(scopeMiss(s, scope)).toBeNull();
      expect(s.id).not.toBe(absent.id);
    }
  });

  it("ranks by shared words when the markers tie: Scouting Mission first for Chain of Command", () => {
    // All three earlier picks shared only "+1 stealth" and Dominate, so the
    // order fell to the alphabet. Scouting Mission is the one that also
    // puts blood on a younger vampire in your uncontrolled region.
    const chain = catalog.cards.find((c) => c.name === "Chain of Command")!;
    const malkDom = catalog.cards.find(
      (c) => c.kind === "crypt" && c.status === "playable" && c.clans.includes("Malkavian") && c.disciplines.includes("dom"),
    )!;
    expect(chain?.status, "fixture: Chain of Command is not implemented").toBe("absent");
    const subs = substitutesFor(chain, catalog.cards, scopeOfRows([{ card: malkDom, copies: 1 }]));
    expect(subs[0]?.name).toBe("Scouting Mission");
  });

  it("offers nothing for a vampire", () => {
    expect(substitutesFor(obfVampire, catalog.cards, scope)).toEqual([]);
  });
});

describe("settings", () => {
  const store = (): Pick<Storage, "getItem" | "setItem"> => {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  };
  it("defaults tips on, and remembers off", () => {
    const s = store();
    expect(loadAdviceSettings(s).tips).toBe(true);
    saveAdviceSettings(s, { tips: false, guide: true });
    expect(loadAdviceSettings(s).tips).toBe(false);
    expect(loadAdviceSettings(s).guide, "turning Tips off leaves the guide alone").toBe(true);
  });

  it("defaults the Tutorial guide on, and remembers off (§9.4)", () => {
    const s = store();
    expect(loadAdviceSettings(s).guide).toBe(true);
    saveAdviceSettings(s, { tips: true, guide: false });
    expect(loadAdviceSettings(s)).toEqual({ tips: true, guide: false });
  });
  it("stores under the vtes- prefix, so the backup carries it", () => {
    expect(ADVICE_SETTINGS_KEY.startsWith("vtes-")).toBe(true);
    expect(ADVICE_DISMISSED_KEY.startsWith("vtes-")).toBe(true);
  });
});
