/**
 * The 2026-11-28 Deck Builder bundle (docs/deck-builder-design.md §20):
 * discipline levels and counts, the three new balance tips, "Only vampires
 * that can play my cards", and the Theme suggestions box.
 */

import { describe, expect, it } from "vitest";
import catalogJson from "../../src/cards/catalog.json";
import adviceJson from "../../config/deck-advice.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import {
  CHECKS,
  disciplineLevels,
  disciplineTable,
  measureDeck,
  type DeckMeasures,
} from "../../src/ui/deckadvice.ts";
import { THEME_IDS } from "../../src/ui/deckthemes.ts";
import {
  emptyQuery,
  facetsOf,
  filtersAreDefault,
  filtersMarkup,
  hiddenCounts,
  searchCards,
} from "../../src/ui/cardsearch.ts";

const catalog = catalogJson as unknown as CatalogFile;
const cards = catalog.cards;
type Row = { card: CatalogCard; copies: number };
const named = (n: string): CatalogCard => {
  const c = cards.find((x) => x.name === n);
  if (!c) throw new Error(`fixture: no card named ${n}`);
  return c;
};
const vampire = (pred: (c: CatalogCard) => boolean, why: string): CatalogCard => {
  const c = cards.find((x) => x.kind === "crypt" && pred(x));
  if (!c) throw new Error(`fixture: no vampire ${why}`);
  return c;
};
const domBasic = vampire((c) => c.levels["dom"] === "basic" && !("aus" in c.levels), "with basic Dominate");
const domSup = vampire((c) => c.levels["dom"] === "superior", "with superior Dominate");
const noDom = vampire((c) => c.disciplines.length > 0 && !c.disciplines.includes("dom"), "without Dominate");
const govern = named("Govern the Unaligned"); // [dom] ... [DOM] ...

describe("discipline levels (§20.5, rulebook p. 6)", () => {
  it("reads a vampire's level from the catalogue", () => {
    expect(new Map(disciplineLevels(domBasic)).get("dom")).toEqual({ basic: true, sup: false });
    expect(new Map(disciplineLevels(domSup)).get("dom")).toEqual({ basic: false, sup: true });
  });

  it("reads a library card's levels from its text, and an untagged one as basic", () => {
    expect(govern.text).toContain("[dom]");
    expect(govern.text).toContain("[DOM]");
    expect(new Map(disciplineLevels(govern)).get("dom")).toEqual({ basic: true, sup: true });
    const untagged = cards.find(
      (c) => c.kind === "library" && c.disciplines.length === 1 && !/\[[A-Za-z]{3}\]/.test(c.text),
    )!;
    expect(new Map(disciplineLevels(untagged)).get(untagged.disciplines[0]!)).toEqual({ basic: true, sup: false });
  });

  it("counts copies, both sides, and a library card with both effects in both", () => {
    const rows: Row[] = [
      { card: domBasic, copies: 3 },
      { card: domSup, copies: 2 },
      { card: govern, copies: 4 },
    ];
    const dom = disciplineTable(rows).find((c) => c.discipline === "dom")!;
    expect(dom).toEqual({ discipline: "dom", cryptBasic: 3, cryptSup: 2, libBasic: 4, libSup: 4 });
    const m = measureDeck(rows);
    expect(m.supplySup["dom"]).toBe(2);
    expect(m.demandSup["dom"]).toBe(4);
  });
});

describe("the discipline-balance tips (§20.6)", () => {
  // A measure set built by hand, so each check sees exactly one story.
  const base = (over: Partial<DeckMeasures>): DeckMeasures => ({ ...measureDeck([]), ...over });

  it("superior mismatch: many superior effects, few superior vampires", () => {
    const m = base({ cryptSize: 12, librarySize: 60, supply: { dom: 10 }, supplySup: { dom: 1 }, demand: { dom: 12 }, demandSup: { dom: 12 } });
    const [f] = CHECKS.superiorDiscipline(m);
    expect(f).toMatchObject({ discipline: "Dominate", demand: "12", supply: "only 1", crypt: "12" });
    expect(CHECKS.superiorDiscipline(base({ ...m, supplySup: { dom: 8 } })), "enough superior vampires").toEqual([]);
    expect(CHECKS.superiorDiscipline(base({ ...m, demandSup: { dom: 5 } })), "too few superior effects").toEqual([]);
    expect(CHECKS.superiorDiscipline(base({ ...m, supplySup: {} }))[0]!.supply).toBe("none");
  });

  it("unused discipline: half the crypt has it and no library card uses it", () => {
    const m = base({ cryptSize: 12, librarySize: 60, supply: { ani: 6, dom: 12 }, demand: { dom: 20 } });
    expect(CHECKS.unusedDiscipline(m)).toEqual([{ discipline: "Animalism", supply: "6", crypt: "12" }]);
    expect(CHECKS.unusedDiscipline(base({ ...m, supply: { ani: 5, dom: 12 } })), "under half").toEqual([]);
  });

  it("lopsided split: far more of the library than of the crypt, unless the thin tip has it", () => {
    // Library: 12 Obfuscate of 20 discipline cards (60%). Crypt: 2 copies
    // with Obfuscate, so the opening four have none 42% of the time and
    // the thin tip reports it instead.
    const thin = base({ cryptSize: 12, librarySize: 60, supply: { obf: 2, dom: 12, pre: 12 }, demand: { obf: 12, dom: 8 } });
    expect(CHECKS.thinDiscipline(thin).map((f) => f.discipline)).toContain("Obfuscate");
    expect(CHECKS.lopsidedDiscipline(thin)).toEqual([]);
    // Now 4 Obfuscate vampires and 14 of 20 cards: thin no longer (14%
    // chance of none), but Obfuscate is 70% of the library and on only
    // 33% of the crypt cards.
    const lop = base({ ...thin, supply: { obf: 4, dom: 12, pre: 12 }, demand: { obf: 14, dom: 6 } });
    expect(CHECKS.thinDiscipline(lop)).toEqual([]);
    expect(CHECKS.lopsidedDiscipline(lop)).toEqual([{ discipline: "Obfuscate", libShare: "70%", cryptShare: "33%" }]);
    // A discipline every vampire has is never lopsided, however much of
    // the library it is (the Ventrue precon's Presence).
    const all = base({ ...thin, supply: { pre: 12, dom: 6 }, demand: { pre: 16, dom: 4 } });
    expect(CHECKS.lopsidedDiscipline(all)).toEqual([]);
  });

  it("every new tip in the config names a check that exists, and says how to fix it", () => {
    const rules = (adviceJson as { rules: Array<{ id: string; check?: string; why: string }> }).rules;
    for (const id of ["thin-discipline", "superior-discipline", "unused-discipline", "lopsided-discipline"]) {
      const r = rules.find((x) => x.id === id)!;
      expect(r, id).toBeTruthy();
      expect(Object.keys(CHECKS), id).toContain(r.check);
      expect(r.why, id).toContain("To balance it");
    }
  });
});

describe("Only vampires that can play my cards (§20.3)", () => {
  const q = { ...emptyQuery(), vampiresFor: ["dom"] };

  it("hides vampires with none of the library's disciplines, and never a library card", () => {
    const got = new Set(searchCards(cards, q).map((c) => c.id));
    expect(got.has(domBasic.id)).toBe(true);
    expect(got.has(domSup.id)).toBe(true);
    expect(got.has(noDom.id)).toBe(false);
    const plainLibrary = cards.find((c) => c.kind === "library" && c.disciplines.length === 0)!;
    expect(got.has(plainLibrary.id)).toBe(true);
    expect(got.has(govern.id)).toBe(true);
  });

  it("hides nothing with an empty list, and counts what it hid when a search finds nothing", () => {
    expect(searchCards(cards, { ...emptyQuery(), vampiresFor: [] }).length).toBe(cards.length);
    const hid = hiddenCounts(cards, { ...q, text: noDom.name, scope: "name" });
    expect(hid.byVampires).toBeGreaterThan(0);
  });

  it("is a filter, and so is a theme, for Clear filters", () => {
    expect(filtersAreDefault(emptyQuery())).toBe(true);
    expect(filtersAreDefault(q)).toBe(false);
    expect(filtersAreDefault({ ...emptyQuery(), theme: "Wall" })).toBe(false);
  });
});

describe("the Theme suggestions box (§20.1)", () => {
  it("lists all ten themes, and shows the one chosen", () => {
    const html = filtersMarkup({ ...emptyQuery(), theme: "Bounce" }, facetsOf(catalog), true);
    expect(html).toContain('id="cs-theme"');
    for (const t of THEME_IDS) expect(html, t).toContain(`<option value="${t}"`);
    expect(html).toContain('<option value="Bounce" selected>');
  });
});
