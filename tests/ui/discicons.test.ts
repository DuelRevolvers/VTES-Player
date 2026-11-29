/**
 * Discipline icons in front of a discipline's name
 * (docs/deck-builder-design.md §22, 0.11.85).
 *
 * The icons are KRCG's. These tests never touch the network: they pin the
 * URL each code is drawn from, the three gaps KRCG has, and that the one
 * row of the card detail that carries icons is the only one left
 * unescaped.
 */

import { describe, expect, it } from "vitest";
import catalog from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { DISCIPLINE_NAMES, VIRTUE_CODES } from "../../src/cards/catalog.ts";
import { cardDetailMarkup, disciplineLine } from "../../src/ui/cardsearch.ts";
import { disciplineIcon, disciplineIconUrl, disciplineLabel } from "../../src/ui/discicons.ts";

const cards = (catalog as unknown as CatalogFile).cards as CatalogCard[];
const byName = (name: string): CatalogCard => {
  const c = cards.find((x) => x.name === name);
  if (!c) throw new Error(`fixture card missing from the catalogue: ${name}`);
  return c;
};
const icons = (html: string): number => (html.match(/class="discicon"/g) ?? []).length;

describe("disciplineIconUrl", () => {
  it("draws every discipline the V5 crypt has from KRCG, basic and superior", () => {
    for (const d of ["ani", "aus", "cel", "dom", "for", "obf", "obl", "pot", "pre", "pro", "tha"]) {
      expect(disciplineIconUrl(d)).toBe(`https://static.krcg.org/svg/disc/inf/${d}.svg`);
      expect(disciplineIconUrl(d, true)).toBe(`https://static.krcg.org/svg/disc/sup/${d}.svg`);
    }
  });

  it("gives an icon to every catalogue code except Judgment and Vision", () => {
    const missing = Object.keys(DISCIPLINE_NAMES).filter((d) => disciplineIconUrl(d) === null);
    expect(missing.sort()).toEqual(["jud", "viz"]);
  });

  it("falls back to the basic icon where there is no superior level", () => {
    // Judgment and Vision have no icon at all, which the test above pins.
    const levelless = ["flight", ...VIRTUE_CODES].filter((d) => d !== "jud" && d !== "viz");
    expect(levelless.length).toBe(6);
    for (const d of levelless) {
      expect(disciplineIconUrl(d, true)).toBe(`https://static.krcg.org/svg/disc/inf/${d}.svg`);
    }
  });

  it("NEGATIVE SPACE: a code the catalogue does not know gets no icon", () => {
    // Positive control: a known code does get one.
    expect(disciplineIcon("dom")).toContain("discicon");
    expect(disciplineIconUrl("xyz")).toBeNull();
    expect(disciplineIconUrl("toString")).toBeNull();
    expect(disciplineIconUrl('dom"><b>')).toBeNull();
    expect(disciplineIcon("xyz")).toBe("");
  });
});

describe("disciplineLabel", () => {
  it("puts the icon in front of the name", () => {
    const html = disciplineLabel("dom");
    expect(html.indexOf("discicon")).toBeLessThan(html.indexOf("Dominate"));
    expect(html).toContain("--icon:url(https://static.krcg.org/svg/disc/inf/dom.svg)");
  });

  it("escapes the name it is given", () => {
    expect(disciplineLabel("dom", false, "<b>")).toContain("&lt;b&gt;");
  });

  it("writes the bare name where there is no icon", () => {
    expect(disciplineLabel("jud")).toBe("Judgment");
  });
});

describe("the card detail", () => {
  it("marks a vampire's superior disciplines with the superior icon", () => {
    const v = cards.find(
      (c) =>
        c.kind === "crypt" &&
        Object.values(c.levels).includes("superior") &&
        Object.values(c.levels).includes("basic"),
    );
    if (!v) throw new Error("no vampire with both levels in the catalogue");
    const line = disciplineLine(v);
    expect(icons(line)).toBe(v.disciplines.length);
    for (const d of v.disciplines) {
      const level = v.levels[d] === "superior" ? "sup" : "inf";
      expect(line).toContain(`/svg/disc/${level}/${d}.svg`);
    }
  });

  it("draws the icons as markup and still escapes every other row", () => {
    const c = byName("Abandoning the Flesh");
    const html = cardDetailMarkup(c, [["Note", "<i>x</i>"]]);
    expect(icons(html)).toBe(c.disciplines.length);
    expect(html).not.toContain("&lt;span");
    expect(html).toContain("&lt;i&gt;x&lt;/i&gt;");
  });

  it("NEGATIVE SPACE: a card that needs no discipline has no icon", () => {
    const c = cards.find((x) => x.kind !== "crypt" && x.disciplines.length === 0);
    if (!c) throw new Error("no library card without a discipline in the catalogue");
    expect(icons(cardDetailMarkup(c))).toBe(0);
  });
});
