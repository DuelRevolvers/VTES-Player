/**
 * The guide's theme buttons and Card suggestions
 * (docs/deck-advice-design.md §11).
 *
 * The key-card builder is tested on small made-up decks, where every
 * number can be worked out by hand; the suggestions are tested on the real
 * catalogue, because which cards a label finds is a claim about real text.
 */

import { describe, expect, it } from "vitest";
import catalogJson from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import {
  ARCHETYPES,
  MIN_ARCHETYPE_DECKS,
  doesTheme,
  guessArchetype,
  markersOf,
  THEME_SHOWN,
  themeCandidates,
  themeSource,
  type DeckNorms,
} from "../../src/ui/deckadvice.ts";
import normsJson from "../../src/cards/deck-norms.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { THEME_KEEP, themeKeyCards } from "../../src/ui/decknorms.ts";
import { NARROW_SAYS, NARROW_THEMES, THEME_IDS, findTheme } from "../../src/ui/deckthemes.ts";
import { draftToText, emptyDraft, indexCatalog, parseDraft } from "../../src/ui/deckbuild.ts";
import { importDeck } from "../../src/ui/deckimport.ts";
import { emptyQuery, freezeSuggestions, queryIsEmpty, searchCards, suggestionsKey, suggestionsShown } from "../../src/ui/cardsearch.ts";

const catalog = catalogJson as unknown as CatalogFile;
const norms = normsJson as unknown as DeckNorms;
const { byId, byName } = indexCatalog(catalog);
type Row = { card: CatalogCard; copies: number };
const named = (n: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === n);
  if (!c) throw new Error(`fixture: no card named ${n}`);
  return c;
};

const library = catalog.cards.filter((c) => c.kind === "library");
// Cards that say nothing the archetype guess reads.
const blank = library.filter(
  (c) => c.types.length === 1 && c.types[0] === "Action" && c.disciplines.length === 0 && markersOf(c).size === 0,
);
const [X, K, E, R] = blank;
// A bleed card the guess counts toward Bleed and nothing else.
const bleeder = library.find((c) => {
  const m = markersOf(c);
  return m.has("bleedBonus") && m.size === 1 && !c.types.includes("Political Action");
})!;
const vampire = catalog.cards.find((c) => c.kind === "crypt")!;

describe("the theme list (§11.1)", () => {
  it("is Codex's six archetypes, then the four narrower labels, each with its words", () => {
    expect(new Set(THEME_IDS.filter((t) => !NARROW_THEMES.includes(t)))).toEqual(new Set(Object.keys(ARCHETYPES)));
    expect(THEME_IDS.length).toBe(Object.keys(ARCHETYPES).length + NARROW_THEMES.length);
    for (const t of NARROW_THEMES) expect(NARROW_SAYS[t], t).toBeTruthy();
  });

  it("says where each theme's suggestions come from", () => {
    for (const t of ["Bleed", "Vote", "Wall", "Rush"] as const) expect(themeSource(t)).toBe("measured");
    expect(themeSource("Combo")).toBe("withDeck");
    expect(themeSource("Toolbox")).toBe("withDeck");
    for (const t of NARROW_THEMES) expect(themeSource(t)).toBe("does");
  });
});

describe("saved with the deck (owner, 2026-11-28)", () => {
  it("reads a Theme line, whatever its case, and no theme it doesn't know", () => {
    expect(findTheme(["Deck Name: x", "Theme: Bleed"])).toBe("Bleed");
    expect(findTheme(["theme = stealth BLEED"])).toBe("Stealth bleed");
    expect(findTheme(["Theme: Aggro"])).toBeNull();
    expect(findTheme(["Deck Name: Theme park"])).toBeNull();
  });

  it("round-trips through the deck text, and the game's importer ignores the line", () => {
    const draft = { ...emptyDraft("Themed"), theme: "Weenie" as const };
    draft.counts[vampire.id] = 12;
    draft.counts[X!.id] = 60;
    const text = draftToText(draft, byId);
    expect(text).toContain("Theme: Weenie");
    expect(parseDraft(text, byName).draft.theme).toBe("Weenie");
    expect(parseDraft(draftToText(emptyDraft("Plain"), byId), byName).draft.theme ?? null).toBeNull();
    const without = text.replace("Theme: Weenie\n", "");
    expect(without).not.toContain("Theme:");
    expect(JSON.stringify(importDeck(text, "A"))).toBe(JSON.stringify(importDeck(without, "A")));
  });
});

describe("the measured key cards (§11.2)", () => {
  const fill = (n: number, card: CatalogCard): Row => ({ card, copies: n });
  // 30 Bleed decks and 30 decks of nothing. The bleeder and K are only in
  // the Bleed decks (K in 20 of them, 67%): lift 2. E is in every deck:
  // lift 1. R is in 3 Bleed decks: 10%, under the share floor.
  const bleedDecks = (n: number): Row[][] =>
    Array.from({ length: n }, (_, i) => [
      fill(12, vampire),
      fill(20, bleeder),
      fill(20, X!),
      fill(1, E!),
      ...(i < 20 ? [fill(1, K!)] : []),
      ...(i < 3 ? [fill(1, R!)] : []),
    ]);
  const others = Array.from({ length: 30 }, () => [fill(12, vampire), fill(40, X!), fill(1, E!)]);

  it("fixture: the Bleed decks are sure, the others are no archetype", () => {
    expect(guessArchetype(bleedDecks(1)[0]!)).toEqual({ name: "Bleed", sure: true });
    expect(guessArchetype(others[0]!)).toBeNull();
  });

  it("keeps the cards a theme plays often AND more than everyone, most played first", () => {
    const themes = themeKeyCards([...bleedDecks(MIN_ARCHETYPE_DECKS), ...others]);
    expect(themes.Bleed).toEqual([
      [bleeder.id, 100],
      [K!.id, 67],
    ]);
    expect(Object.keys(themes)).toEqual(["Bleed"]);
  });

  it("learns nothing from too few sure decks", () => {
    expect(themeKeyCards([...bleedDecks(MIN_ARCHETYPE_DECKS - 1), ...others]).Bleed).toBeUndefined();
  });

  it("keeps at most THEME_KEEP cards a theme", () => {
    expect(THEME_KEEP).toBeGreaterThanOrEqual(20);
  });
});

describe("Card suggestions (§11.4)", () => {
  const cards = catalog.cards;
  const ids = (t: Parameters<typeof themeCandidates>[0], rows: Row[] = [], norms: DeckNorms | null = null) =>
    themeCandidates(t, rows, cards, norms);

  it("reads a measured theme from the norms, leaving out what the deck has", () => {
    const [a, b] = blank;
    const norms: DeckNorms = { source: "s", decks: 1, measures: {}, themes: { Wall: [[a!.id, 80], [b!.id, 50]] } };
    expect(ids("Wall", [], norms)).toEqual([a!.id, b!.id]);
    expect(ids("Wall", [{ card: a!, copies: 1 }], norms)).toEqual([b!.id]);
    expect(ids("Vote", [], norms), "no measured list, nothing to suggest").toEqual([]);
  });

  it("has nothing for Toolbox or Combo until the deck has cards", () => {
    expect(ids("Combo")).toEqual([]);
    expect(ids("Toolbox")).toEqual([]);
  });

  it("finds the bounce cards by their text, and not the cards that punish a bounce", () => {
    const got = new Set(ids("Bounce"));
    for (const n of ["Deflection", "Redirection", "Lost in Translation", "Two Wrongs", "My Enemy's Enemy"]) {
      expect(got.has(named(n).id), n).toBe(true);
    }
    for (const n of ["Narrow Minds", "Contingency Planning", "Determine"]) {
      expect(got.has(named(n).id), n).toBe(false);
    }
  });

  it("ranks a narrower label by how many winning decks play each card", () => {
    const norms: DeckNorms = {
      source: "s",
      decks: 100,
      measures: {},
      cards: { [named("Redirection").id]: [50, 1, 2000, 2010, 2020], [named("Deflection").id]: [90, 2, 2000, 2010, 2020] },
    };
    const got = ids("Bounce", [], norms);
    expect(got.indexOf(named("Deflection").id)).toBe(0);
    expect(got.indexOf(named("Redirection").id)).toBe(1);
  });

  it("finds only what each narrower label names, and finds some", () => {
    for (const t of ["Stealth bleed", "Allies"] as const) {
      const got = ids(t);
      expect(got.length, t).toBeGreaterThan(0);
      for (const id of got) expect(doesTheme(t, byId.get(id)!), `${t}: ${byId.get(id)!.name}`).toBe(true);
    }
    for (const id of ids("Allies")) expect(byId.get(id)!.types).toContain("Ally");
  });

  it("offers a Weenie deck small vampires from the groups its crypt can use", () => {
    const four = cards.find((c) => c.kind === "crypt" && c.group === "4")!;
    const got = ids("Weenie", [{ card: four, copies: 1 }]).map((id) => byId.get(id)!);
    expect(got.some((c) => c.group === "3"), "one group either side").toBe(true);
    expect(got.some((c) => c.group === "5"), "one group either side").toBe(true);
    for (const c of got) {
      expect(c.kind).toBe("crypt");
      expect(c.capacity!).toBeLessThanOrEqual(4);
      expect(["3", "4", "5", "ANY"]).toContain(c.group);
    }
    expect(ids("Weenie").some((c) => byId.get(c)!.group === "6"), "an empty crypt fits every group").toBe(true);
  });
});

describe("the search's suggestions view (§11.4)", () => {
  const playable = library.filter((c) => c.status === "playable");
  const absent = library.find((c) => c.status !== "playable")!;
  const [a, b, c] = [playable[0]!, absent, playable[1]!];
  const view = (keep: number, over: Partial<ReturnType<typeof emptyQuery>> = {}) =>
    searchCards(catalog.cards, { ...emptyQuery(), sort: "suggested", ...over, onlyCards: { ids: [a.id, b.id, c.id], keep } });

  it("shows only its cards, in its order, the first `keep` that pass the filters", () => {
    expect(view(3).map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    expect(view(2).map((x) => x.id)).toEqual([a.id, b.id]);
    // A filtered-out suggestion lets the next one in.
    expect(view(2, { status: "playable" }).map((x) => x.id)).toEqual([a.id, c.id]);
  });

  it("can be re-sorted, and is never an empty query", () => {
    const byName = view(3, { sort: "name" }).map((x) => x.name);
    expect(byName).toEqual([...byName].sort((p, q) => p.localeCompare(q, "en")));
    expect(queryIsEmpty({ ...emptyQuery(), onlyCards: { ids: [], keep: 20 } })).toBe(false);
  });
});

describe("the suggestions are taken once, 35 of them (owner, 2026-12-06)", () => {
  const measured = THEME_IDS.find((t) => themeSource(t) === "measured" && themeCandidates(t, [], catalog.cards, norms).length > THEME_SHOWN)!;

  it("shows 35", () => {
    expect(THEME_SHOWN).toBe(35);
  });

  it("freezes the first 35 the filters let through, best first", () => {
    expect(measured, "fixture: a measured theme with more than 35 candidates").toBeDefined();
    const ids = themeCandidates(measured, [], catalog.cards, norms);
    const q = { ...emptyQuery(), theme: measured, sort: "name" as const };
    const frozen = freezeSuggestions(catalog.cards, q, ids, THEME_SHOWN);
    expect(frozen).toEqual(ids.slice(0, THEME_SHOWN));
    // A filter is applied before the 35 are counted.
    const playable = freezeSuggestions(catalog.cards, { ...q, status: "playable" }, ids, THEME_SHOWN);
    expect(playable.length).toBeGreaterThan(0);
    expect(playable.every((id) => byId.get(id)!.status === "playable")).toBe(true);
    expect(playable).toEqual(ids.filter((id) => playable.includes(id)));
  });

  it("is the list that adding a suggestion used to refill, and now does not", () => {
    const ids = themeCandidates(measured, [], catalog.cards, norms);
    const q = { ...emptyQuery(), theme: measured };
    const frozen = freezeSuggestions(catalog.cards, q, ids, THEME_SHOWN);
    // Add the first suggestion to the deck. Derived afresh, the 36th
    // card comes in: the behaviour the owner asked to stop.
    const added: Row[] = [{ card: byId.get(frozen[0]!)!, copies: 1 }];
    const after = freezeSuggestions(catalog.cards, q, themeCandidates(measured, added, catalog.cards, norms), THEME_SHOWN);
    expect(after).toContain(ids[THEME_SHOWN]);
    // So the screen keeps `frozen` while the key is unchanged, and adding
    // a card does not change the key.
    const crypt = { disciplines: ["dom"], clans: [], sects: [] };
    const wider = { disciplines: ["dom", "pre"], clans: ["Ventrue"], sects: [] };
    expect(suggestionsKey({ ...q, withinCrypt: crypt }, "build")).toBe(suggestionsKey({ ...q, withinCrypt: wider }, "build"));
    expect(suggestionsKey({ ...q, vampiresFor: ["dom"] }, "build")).toBe(suggestionsKey({ ...q, vampiresFor: ["dom", "pre"] }, "build"));
    expect(suggestionsKey({ ...q, sort: "name" }, "build")).toBe(suggestionsKey(q, "build"));
    // A change the person makes takes a fresh list.
    expect(suggestionsKey({ ...q, withinCrypt: crypt }, "build")).not.toBe(suggestionsKey(q, "build"));
    expect(suggestionsKey({ ...q, text: "blood" }, "build")).not.toBe(suggestionsKey(q, "build"));
    expect(suggestionsKey(q, "search")).not.toBe(suggestionsKey(q, "build"));
  });

  it("drops a card once it is in the deck, and nothing new comes in (0.12.03)", () => {
    const ids = themeCandidates(measured, [], catalog.cards, norms);
    const q = { ...emptyQuery(), theme: measured };
    const frozen = freezeSuggestions(catalog.cards, q, ids, THEME_SHOWN);
    const shown = suggestionsShown(frozen, new Set([frozen[0]!]));
    expect(shown).toEqual(frozen.slice(1));
    expect(shown).not.toContain(ids[THEME_SHOWN]);
    // Through the search, the view holds the 34 left.
    const view = searchCards(catalog.cards, { ...q, onlyCards: { ids: shown, keep: THEME_SHOWN } });
    expect(view.map((c) => c.id).sort((a, b) => a - b)).toEqual([...shown].sort((a, b) => a - b));
    // Taken out of the deck again, it is back in its place.
    expect(suggestionsShown(frozen, new Set())).toEqual(frozen);
  });

  it("is kept by the screen, and opening or closing the view takes a fresh one", () => {
    const shell = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");
    const body = (from: string, to: string): string => shell.slice(shell.indexOf(from), shell.indexOf(to, shell.indexOf(from)));
    const withSuggestions = body("private withSuggestions(", "private suggestRows(");
    expect(withSuggestions).toContain("this.suggestFrozen?.key !== key");
    expect(withSuggestions).toContain("onlyCards: { ids: suggestionsShown(this.suggestFrozen.ids, inDeck)");
    expect(body("private openSuggest(", "private closeSuggest(")).toContain("this.suggestFrozen = null");
    expect(body("private closeSuggest(", "private themeSays(")).toContain("this.suggestFrozen = null");
  });
});
