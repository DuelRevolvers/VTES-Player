/**
 * Phase 3 of the deck advisor: the TWDA norms and what reads them
 * (docs/deck-advice-design.md §5.4, §6.2, §9.2, §9.3).
 *
 * The builder is tested on small made-up decks, where every number can be
 * worked out by hand; the snapshot itself is not committed.
 */

import { describe, expect, it } from "vitest";
import catalogJson from "../../src/cards/catalog.json";
import registryJson from "../../src/cards/registry.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import {
  MIN_ARCHETYPE_DECKS,
  ageNote,
  affinityScores,
  eraNote,
  guessArchetype,
  latestPrinting,
  measureDeck,
  normsFor,
  scopeOfRows,
  sortScore,
  substitutesFor,
  suggestFor,
  type DeckNorms,
} from "../../src/ui/deckadvice.ts";
import {
  affinityLists,
  archetypeNorms,
  cardNorms,
  eraShifts,
  type DatedDeck,
} from "../../src/ui/decknorms.ts";
import { emptyQuery, scopeMiss, searchCards } from "../../src/ui/cardsearch.ts";

const catalog = catalogJson as unknown as CatalogFile;
const byId = new Map(catalog.cards.map((c) => [c.id, c]));
type Row = { card: CatalogCard; copies: number };

const library = catalog.cards.filter((c) => c.kind === "library");
// Cards anyone can play: no discipline, clan or sect to require.
const plain = library.filter(
  (c) =>
    c.types.length === 1 && c.types[0] === "Action" && c.disciplines.length === 0 &&
    c.requiresClans.length === 0 && c.requiresSects.length === 0,
);
const vampire = catalog.cards.find((c) => c.kind === "crypt")!;
const [X, Y, Z, W, Q] = plain;
const one = (...cards: CatalogCard[]): Row[] => cards.map((card) => ({ card, copies: 1 }));

describe("affinity (§5.4)", () => {
  // 20 decks. X and Y share the same 10, so Y turns up beside X twice as
  // often as chance: lift = 10 × 20 / (10 × 10) = 2. Z is in every deck,
  // so beside X it is exactly chance (lift 1). W is beside X in 6 decks
  // but plays in only 6 in all — too few to be anyone's partner.
  const decks = Array.from({ length: 20 }, (_, i) => ({
    rows: [
      ...one(Z!, vampire),
      ...(i < 10 ? one(X!, Y!) : one(Q!)),
      ...(i < 6 ? one(W!) : []),
    ],
  }));
  const lists = affinityLists(decks);

  it("is lift, not a raw count: a card in every deck is nobody's partner", () => {
    expect(lists[String(X!.id)]).toEqual([[Y!.id, 2]]);
    expect(lists[String(Y!.id)]).toEqual([[X!.id, 2]]);
  });

  it("names only partners with enough decks of their own", () => {
    for (const l of Object.values(lists)) expect(l.map(([id]) => id)).not.toContain(W!.id);
    expect(lists[String(W!.id)], "W has too few decks for a list").toBeUndefined();
  });

  it("names only LIBRARY partners, though a vampire may have a list", () => {
    for (const l of Object.values(lists)) expect(l.map(([id]) => id)).not.toContain(vampire.id);
    // The vampire is in every deck, like Z, so nothing beats chance beside it.
    expect(lists[String(vampire.id)]).toBeUndefined();
  });
});

describe("card norms", () => {
  it("counts decks, the median copies, and the 10th/50th/90th percentile year", () => {
    const decks: DatedDeck[] = [2001, 2003, 2005, 2010, 2020].map((year, i) => ({
      year,
      rows: [{ card: X!, copies: i + 1 }],
    }));
    // Years 2001..2020: p10 = 2001 + 0.4 × 2 = 2001.8 → 2002; p90 = 2010 + 0.6 × 10 = 2016.
    expect(cardNorms(decks)[String(X!.id)]).toEqual([5, 3, 2002, 2005, 2016]);
  });
});

describe("the eras (§9.2)", () => {
  const masters = library.filter((c) => c.types.includes("Master") && !/\btrifle\b/i.test(c.text));
  const crypt = catalog.cards.filter((c) => c.kind === "crypt").slice(0, 12);
  const deck = (year: number, nMasters: number): DatedDeck => ({
    year,
    rows: [...one(...crypt), ...one(...masters.slice(0, nMasters)), ...one(...plain.slice(0, 60 - nMasters))],
  });

  it("reports a median that moved by more than the spread of all decks, and nothing else", () => {
    // 15 decks before with 5 masters, 5 since with 25: the spread of all
    // twenty is 5 to 10, and the medians are 20 apart.
    const decks = [...Array.from({ length: 15 }, () => deck(2010, 5)), ...Array.from({ length: 5 }, () => deck(2022, 25))];
    const moved = eraShifts(decks, 2020);
    expect(moved.masters).toEqual([5, 25]);
    expect(moved.cryptSize, "the crypt is the same in both eras").toBeUndefined();
  });

  it("blends a shift no bigger than the spread", () => {
    // Ten and ten: the spread is 5 to 25 and the medians are 20 apart.
    const decks = [...Array.from({ length: 10 }, () => deck(2010, 5)), ...Array.from({ length: 10 }, () => deck(2022, 25))];
    expect(eraShifts(decks, 2020).masters).toBeUndefined();
  });

  it("says so in a tip only when it moved", () => {
    const n: DeckNorms = { source: "s", decks: 1, measures: {}, eras: { cutoff: 2020, moved: { masters: [14, 11] } } };
    expect(eraNote("masters", n)).toBe(" Across all winning decks, the median was 14 before 2020 and 11 since.");
    expect(eraNote("trifles", n)).toBe("");
    expect(eraNote("masters", null)).toBe("");
  });
});

describe("per-archetype norms (§5.3, §8.5)", () => {
  const fullPrecons: Row[][] = (
    registryJson as unknown as { precons: Array<{ cards: Array<{ id: number; copies: number }> }> }
  ).precons
    .map((p) => p.cards.flatMap((c) => (byId.has(c.id) ? [{ card: byId.get(c.id)!, copies: c.copies }] : [])))
    .filter((rows) => measureDeck(rows).cryptSize >= 12);

  it("learns from the decks the guess is SURE about, and never from Toolbox", () => {
    const by = archetypeNorms(fullPrecons);
    const sure = fullPrecons.map(guessArchetype).filter((g) => g?.sure);
    expect(sure.length, "fixture: some precon has a sure guess").toBeGreaterThan(0);
    const total = Object.values(by).reduce((n, s) => n + s!.decks, 0);
    expect(total).toBe(sure.length);
    expect(by.Toolbox).toBeUndefined();
  });

  it("holds a deck to its archetype's norms only when the guess is sure and the decks are enough", () => {
    const root: DeckNorms = {
      source: "tournament-winning decks",
      decks: 4000,
      measures: { masters: { min: 0, p10: 12, p25: 14, p50: 17, p75: 21, p90: 27, max: 76 } },
      byArchetype: {
        Bleed: { decks: MIN_ARCHETYPE_DECKS, measures: { masters: { min: 0, p10: 10, p25: 12, p50: 14, p75: 16, p90: 20, max: 40 } } },
        Rush: { decks: MIN_ARCHETYPE_DECKS - 1, measures: {} },
      },
    };
    const bleed = normsFor(root, { name: "Bleed", sure: true })!;
    expect(bleed.source).toBe("tournament-winning Bleed decks");
    expect(bleed.decks).toBe(MIN_ARCHETYPE_DECKS);
    expect(bleed.measures.masters!.p10).toBe(10);
    expect(normsFor(root, { name: "Bleed", sure: false })).toBe(root);
    expect(normsFor(root, { name: "Rush", sure: true }), "too few Rush decks").toBe(root);
    expect(normsFor(root, null)).toBe(root);
  });
});

describe("suggestions (§6.2, §9.3)", () => {
  const obfVampire = catalog.cards.find((c) => c.kind === "crypt" && c.status === "playable" && c.disciplines.includes("obf") && !c.disciplines.includes("dom"))!;
  const domCard = library.find((c) => c.status === "playable" && c.disciplines.length === 1 && c.disciplines[0] === "dom")!;
  const absent = library.find(
    (c) =>
      c.status === "absent" && c.types[0] === "Action Modifier" &&
      c.disciplines.length === 1 && c.disciplines[0] === "obf" &&
      c.requiresClans.length === 0 && c.requiresSects.length === 0,
  )!;
  const deck = one(obfVampire, X!, Y!);
  const norms: DeckNorms = {
    source: "tournament-winning decks",
    decks: 100,
    measures: {},
    cards: { [Z!.id]: [40, 2, 2005, 2010, 2015], [Q!.id]: [10, 1, 2020, 2022, 2024], [absent.id]: [7, 3, 2001, 2004, 2009] },
    affinity: {
      [X!.id]: [[Y!.id, 5], [Z!.id, 2], [domCard.id, 9], [absent.id, 1.5]],
      [Y!.id]: [[Q!.id, 2], [Z!.id, 1]],
    },
  };

  it("sums the lifts over the deck's cards and leaves out what the deck already has", () => {
    const s = affinityScores(deck, norms);
    expect(s.get(Z!.id)).toBe(3);
    expect(s.get(Q!.id)).toBe(2);
    expect(s.has(Y!.id), "Y is in the deck").toBe(false);
  });

  it("ranks by the summed lift and leaves out a card the crypt can't play, however high it scores", () => {
    expect(scopeMiss(domCard, scopeOfRows(deck)), "fixture: no Dominate in the crypt").not.toBeNull();
    const list = suggestFor(deck, catalog.cards, norms, catalog.sets);
    expect(list.map((s) => s.card.id)).toEqual([Z!.id, Q!.id, absent.id]);
    expect(list[0]!.decks).toBe(40);
  });

  it("offers substitutes for a suggested card that can't be dealt here, from the one substitutesFor", () => {
    const s = suggestFor(deck, catalog.cards, norms, catalog.sets).find((x) => x.card.id === absent.id)!;
    expect(s.substitutes.length, "fixture: the absent card has substitutes").toBeGreaterThan(0);
    expect(s.substitutes).toEqual(substitutesFor(absent, catalog.cards, scopeOfRows(deck)));
    for (const x of suggestFor(deck, catalog.cards, norms, catalog.sets)) {
      if (x.card.status === "playable") expect(x.substitutes).toEqual([]);
    }
  });

  it("ranks the search's two norm sorts, and falls back to the name without them", () => {
    const pool = [X!, Z!, Q!];
    const played = searchCards(pool, { ...emptyQuery(), sort: "played" }, sortScore("played", [], norms));
    expect(played.map((c) => c.id)).toEqual([Z!.id, Q!.id, X!.id]);
    const withDeck = searchCards(pool, { ...emptyQuery(), sort: "withDeck" }, sortScore("withDeck", deck, norms));
    expect(withDeck.map((c) => c.id)).toEqual([Z!.id, Q!.id, X!.id]);
    const byName = [...pool].sort((a, b) => a.name.localeCompare(b.name, "en")).map((c) => c.id);
    expect(searchCards(pool, { ...emptyQuery(), sort: "played" }).map((c) => c.id)).toEqual(byName);
  });
});

describe("the age of the evidence (§9.2)", () => {
  const reprinted = catalog.cards.find((c) => {
    const years = c.sets.map((s) => Number(catalog.sets[s]!.slice(0, 4))).filter((y) => y < 9000);
    return Math.min(...years) < 2000 && Math.max(...years) >= 2020;
  })!;
  const latest = latestPrinting(reprinted, catalog.sets)!;
  const norms = (y50: number): DeckNorms => ({
    source: "s",
    decks: 1,
    measures: {},
    cards: { [reprinted.id]: [50, 3, 2001, y50, 2012] },
  });

  it("notes when most of a card's winning decks predate its latest printing, and only then", () => {
    expect(latest).toBeGreaterThanOrEqual(2020);
    expect(ageNote(reprinted, norms(2005), catalog.sets)).toBe(
      `Most of the 50 winning decks that play it are older than its ${latest} printing: the middle 80% date from 2001 to 2012.`,
    );
    expect(ageNote(reprinted, norms(latest), catalog.sets)).toBeNull();
    expect(ageNote(reprinted, null, catalog.sets)).toBeNull();
  });

  it("never reads Print on Demand's 9999 as a printing", () => {
    expect(catalog.sets["Print on Demand"]).toMatch(/^9999/);
    const pod = catalog.cards.find((c) => c.sets.includes("Print on Demand") && c.sets.length > 1)!;
    expect(latestPrinting(pod, catalog.sets)).toBeLessThan(9000);
  });
});
