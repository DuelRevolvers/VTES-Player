/**
 * The card search, and the catalogue under it
 * (docs/deck-builder-design.md).
 *
 * TWO THINGS ARE BEING TESTED AND THEY FAIL DIFFERENTLY.
 *
 * The catalogue is GENERATED, so what can go wrong with it is drift: it
 * and the registry are built from the same snapshot by two scripts, and
 * the day somebody runs one without the other, `status` starts lying
 * about which cards this platform plays. Those assertions pin the
 * RELATIONSHIP between the two files, not a count in either.
 *
 * The search is pure, so what can go wrong with it is the thing no
 * screenshot shows: a filter that excludes too much, or one that excludes
 * nothing at all. Both look like a plausible list of cards. So nearly
 * every case here asserts the NEGATIVE SPACE — what is missing from the
 * answer and why — because "the filter returned some cards" is the
 * assertion that has cost this project the most time (CLAUDE.md, "Tests
 * that lie").
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import catalog from "../../src/cards/catalog.json";
import registry from "../../src/cards/registry.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { DISCIPLINE_NAMES, VIRTUE_CODES } from "../../src/cards/catalog.ts";
import type { CardRegistry } from "../../src/cards/types.ts";
import { TITLE_SECT } from "../../src/engine/state.ts";
import {
  cardDetailMarkup,
  costLine,
  DEFAULT_PAGE_SIZE,
  emptyQuery,
  facetsOf,
  filtersAreDefault,
  filtersMarkup,
  fold,
  hiddenCounts,
  PAGE_SIZES,
  pagerMarkup,
  pageWindow,
  paginate,
  queryIsEmpty,
  resultsFootMarkup,
  resultsMarkup,
  searchCards,
  SORTS_WITH_DIRECTION,
  statusBadge,
  traitLine,
  type CardQuery,
} from "../../src/ui/cardsearch.ts";
import { readBar } from "../../src/ui/libraryview.ts";

const file = catalog as unknown as CatalogFile;
const cards = file.cards;
const reg = registry as unknown as CardRegistry;
const facets = facetsOf(file);
const byName = (name: string): CatalogCard => {
  const found = cards.find((c) => c.name === name);
  // A FIXTURE A TEST NEEDS, THE TEST ASSERTS IS THERE. A `?? cards[0]`
  // here would turn "that card left the catalogue" into a test about a
  // completely different card, and it would still pass.
  if (!found) throw new Error(`no card named "${name}" in the catalogue`);
  return found;
};

describe("the catalogue", () => {
  it("holds every card in the game, not just the pool", () => {
    // The registry is the POOL and is an order of magnitude smaller. If
    // these two are ever the same number, the catalogue has been built
    // from the wrong source and the search silently stops being able to
    // answer "what am I missing?".
    expect(cards.length).toBeGreaterThan(4000);
    // The relationship, not a ratio: "three times the pool" stopped holding
    // as the pool grew (wave F4, 1,386 × 3 > 4,149). What the wrong source
    // would lose is every card OUTSIDE the pool, so count those.
    const absent = cards.filter((c) => c.status === "absent").length;
    expect(absent).toBeGreaterThan(0);
    expect(cards.length).toBe(Object.keys(reg.entries).length + absent);
  });

  it("agrees with the registry about what is in the pool", () => {
    // The relationship, not the count: every card the registry knows is
    // in the catalogue and is not marked absent, and every card marked
    // NOT absent is in the registry. Drift in either direction fails.
    const inRegistry = new Set(Object.keys(reg.entries).map(Number));
    const notAbsent = new Set(cards.filter((c) => c.status !== "absent").map((c) => c.id));
    for (const id of inRegistry) expect(notAbsent.has(id)).toBe(true);
    for (const id of notAbsent) expect(inRegistry.has(id)).toBe(true);
  });

  it("has nothing in the half-implemented state", () => {
    // "No partial cards" is a binding rule (CLAUDE.md), and this is the
    // same assertion `tests/cards/no-partial-cards.test.ts` makes, stated
    // where a PLAYER would see it break: a `pool` badge on screen.
    expect(cards.filter((c) => c.status === "pool")).toEqual([]);
  });

  it("does not call an abilityless vampire unsupported", () => {
    // 118 V5 vampires print no ability, so nothing flips them in
    // config/supported.json — and reading that flag alone would badge
    // every one of them as broken. This is the case that made `status` a
    // three-state derivation rather than a boolean.
    const flagless = cards.filter(
      (c) => c.kind === "crypt" && reg.entries[c.id] && !reg.entries[c.id]!.supported,
    );
    expect(flagless.length).toBeGreaterThan(0);
    for (const c of flagless) expect(c.status).toBe("playable");
  });

  it("names every discipline code it uses", () => {
    // A code with no entry in the map is drawn as the raw code and
    // matches no search for its name — invisible, because the card still
    // appears and still looks right.
    for (const c of cards) {
      for (const d of c.disciplines) expect(DISCIPLINE_NAMES[d]).toBeTruthy();
    }
  });

  it("keeps `ven`/`viz` as virtues and `vis` as a discipline", () => {
    // The near-miss this pair invites: `ven` reads as Ventrue and `viz`
    // as Visceratika, and either mistake mislabels a card while leaving
    // the screen looking entirely normal.
    expect(DISCIPLINE_NAMES["ven"]).toBe("Vengeance");
    expect(DISCIPLINE_NAMES["viz"]).toBe("Vision");
    expect(DISCIPLINE_NAMES["vis"]).toBe("Visceratika");
    expect(VIRTUE_CODES).toContain("ven");
    expect(VIRTUE_CODES).not.toContain("vis");
  });

  it("records the level of a crypt discipline and not of a library one", () => {
    const vampire = cards.find((c) => c.kind === "crypt" && c.disciplines.length > 0)!;
    expect(Object.keys(vampire.levels).length).toBe(vampire.disciplines.length);
    const libWithDisc = cards.find((c) => c.kind === "library" && c.disciplines.length > 0)!;
    // A library card's discipline is a REQUIREMENT, not a level — storing
    // one would make "superior" mean two different things in one field.
    expect(libWithDisc.levels).toEqual({});
  });
});

describe("the facets", () => {
  it("are derived from the cards, so nothing is unsearchable", () => {
    // A hand-kept clan list is wrong the first time a set adds one, and
    // wrong SILENTLY: the clan simply cannot be picked.
    const clans = new Set(cards.flatMap((c) => c.clans));
    expect(new Set(facets.clans)).toEqual(clans);
    const types = new Set(cards.flatMap((c) => c.types));
    expect(new Set(facets.types)).toEqual(types);
  });

  it("put the virtues after the disciplines", () => {
    const firstVirtue = facets.disciplines.findIndex((d) => VIRTUE_CODES.includes(d));
    const lastDiscipline = facets.disciplines.reduce(
      (acc, d, i) => (VIRTUE_CODES.includes(d) ? acc : i),
      -1,
    );
    expect(firstVirtue).toBeGreaterThan(lastDiscipline);
  });

  it("list the sets newest first, by the SET's date and not a card's", () => {
    // THE BUG THIS CAUGHT. Deriving a set's date from its cards' earliest
    // printing put New Blood III (2025) behind a 2023 promo, because New
    // Blood III reprints cards from 1994. The assertion is the ORDERING,
    // not a name: pinning "New Blood III is first" would be a hostage to
    // the next set KRCG adds (CLAUDE.md, "an assertion about a total set
    // is a hostage to every future change").
    for (let i = 1; i < facets.sets.length; i++) {
      const prev = file.sets[facets.sets[i - 1]!]!;
      const here = file.sets[facets.sets[i]!]!;
      expect(prev >= here).toBe(true);
    }
    // And the concrete case, stated as the relation it is.
    expect(facets.sets.indexOf("New Blood III")).toBeLessThan(
      facets.sets.indexOf("2023 Chapters Promo"),
    );
  });

  it("sorts ANY after the numbered crypt groups", () => {
    expect(facets.groups[facets.groups.length - 1]).toBe("ANY");
    expect(facets.groups[0]).toBe("1");
  });
});

describe("searching by text", () => {
  it("finds a card by any of its words, in any order", () => {
    const q = { ...emptyQuery(), text: "magnum 44", scope: "name" as const };
    expect(searchCards(cards, q).map((c) => c.name)).toContain(".44 Magnum");
  });

  it("ignores accents, so an English keyboard can find the card", () => {
    // Alabástrom, Béatrice, Muaziz: typed without the accent, a plain
    // substring match returns nothing and the card looks absent.
    expect(fold("Alabástrom")).toBe("alabastrom");
    const hits = searchCards(cards, { ...emptyQuery(), text: "alabastrom" });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.name).toContain("Alab");
  });

  it("scopes to the name, and the scope actually excludes", () => {
    // The positive AND the negative: a word that appears in many cards'
    // TEXT must vanish when the scope is the name. Without the second
    // half, a scope that was never applied would pass.
    const inText = searchCards(cards, { ...emptyQuery(), text: "torpor", scope: "text" });
    const inName = searchCards(cards, { ...emptyQuery(), text: "torpor", scope: "name" });
    expect(inText.length).toBeGreaterThan(inName.length);
    for (const c of inName) expect(fold(c.name)).toContain("torpor");
  });

  it("tells 'no filters' from 'nothing at all', so Clear can appear", () => {
    // Two questions, because typing does not repaint: the Clear button
    // asks about FILTERS only, so it shows the moment one is set rather
    // than one interaction later.
    const typed = { ...emptyQuery(), text: "blood" };
    expect(filtersAreDefault(typed)).toBe(true);
    expect(queryIsEmpty(typed)).toBe(false);
    const filtered = { ...emptyQuery(), clans: ["Brujah"] };
    expect(filtersAreDefault(filtered)).toBe(false);
  });

  it("returns everything when nothing is typed", () => {
    // An empty search meaning "no cards" is the classic empty-for-the-
    // wrong-reason: a blank screen on arrival that looks like a load
    // failure.
    expect(searchCards(cards, emptyQuery()).length).toBe(cards.length);
    expect(queryIsEmpty(emptyQuery())).toBe(true);
  });
});

describe("the filters", () => {
  it("treat an empty list as 'do not filter', never as 'match nothing'", () => {
    const q = emptyQuery();
    expect(q.clans).toEqual([]);
    expect(searchCards(cards, q).length).toBe(cards.length);
  });

  it("filter by clan, and exclude the other clans", () => {
    const hits = searchCards(cards, { ...emptyQuery(), clans: ["Tremere"] });
    expect(hits.length).toBeGreaterThan(0);
    for (const c of hits) expect(c.clans).toContain("Tremere");
    // The negative: a Nosferatu is gone.
    expect(hits.some((c) => c.clans.includes("Nosferatu") && !c.clans.includes("Tremere"))).toBe(
      false,
    );
  });

  it("tell 'any of these disciplines' from 'all of them'", () => {
    const both = ["dom", "obf"];
    const any = searchCards(cards, { ...emptyQuery(), disciplines: both });
    const all = searchCards(cards, {
      ...emptyQuery(),
      disciplines: both,
      disciplineMode: "all",
    });
    expect(all.length).toBeGreaterThan(0);
    expect(all.length).toBeLessThan(any.length);
    for (const c of all) {
      expect(c.disciplines).toContain("dom");
      expect(c.disciplines).toContain("obf");
    }
  });

  it("exclude a card that has no number when a bound is set on it", () => {
    // THE CASE THAT LOOKS RIGHT WHILE BEING WRONG: most library cards
    // have no capacity, so a "capacity 4 to 6" that let a null through
    // would return the whole library alongside the vampires and still
    // look like a sensible list of cards.
    const hits = searchCards(cards, { ...emptyQuery(), capacityMin: 4, capacityMax: 6 });
    expect(hits.length).toBeGreaterThan(0);
    for (const c of hits) {
      expect(c.capacity).not.toBeNull();
      expect(c.capacity!).toBeGreaterThanOrEqual(4);
      expect(c.capacity!).toBeLessThanOrEqual(6);
    }
    // And the library IS excluded, apart from the cards that genuinely
    // print a capacity — see below.
    expect(hits.filter((c) => c.kind === "library").length).toBeLessThan(hits.length / 10);
  });

  it("keeps the fifteen LIBRARY cards that print a capacity", () => {
    // A find, not an accident (2026-09-22). Abomination, Create
    // Gargoyle, Childe of the Revolution and their kin are Action cards
    // that put a vampire into play, and the capacity on them is that
    // vampire's (docs/token-vampire-design.md). "Only the crypt has a
    // capacity" is the obvious assumption and it is wrong; a search that
    // acted on it would hide exactly the cards somebody hunting for a
    // capacity-4 vampire wants to know about.
    const withCapacity = cards.filter((c) => c.kind === "library" && c.capacity !== null);
    expect(withCapacity.length).toBeGreaterThan(0);
    for (const c of withCapacity) {
      // Fourteen Actions and one Master (Trophy: Progeny), and Create
      // Gargoyle says "gargoyle" where the rest say "vampire" — so the
      // test pins the one thing all fifteen share, which is that the
      // number in the field is a capacity the CARD TEXT is talking
      // about. The card type is nearly but not quite uniform, and the
      // creature's name is not uniform at all.
      expect(fold(c.text)).toContain("capacity");
    }
    const hits = searchCards(cards, { ...emptyQuery(), capacityMin: 4, capacityMax: 4 });
    expect(hits.map((c) => c.name)).toContain("Abomination");
  });

  it("filter on what this platform can play", () => {
    const built = searchCards(cards, { ...emptyQuery(), status: "built" });
    const unbuilt = (["hand", "absent", "scope"] as const).flatMap((status) =>
      searchCards(cards, { ...emptyQuery(), status }),
    );
    expect(built.length + unbuilt.length).toBe(cards.length);
    for (const c of built) expect(reg.entries[c.id]).toBeDefined();
    for (const c of unbuilt) expect(reg.entries[c.id]).toBeUndefined();
  });

  it("combine, rather than one filter winning", () => {
    // Two filters that are each satisfiable but whose INTERSECTION is
    // narrower than either — the tell for a filter chain that stops at
    // the first match.
    const q = { ...emptyQuery(), pile: "crypt" as const, clans: ["Malkavian"], sects: ["Camarilla"] };
    const hits = searchCards(cards, q);
    expect(hits.length).toBeGreaterThan(0);
    for (const c of hits) {
      expect(c.kind).toBe("crypt");
      expect(c.clans).toContain("Malkavian");
      expect(c.sect).toBe("Camarilla");
    }
    expect(hits.length).toBeLessThan(searchCards(cards, { ...emptyQuery(), clans: ["Malkavian"] }).length);
  });

  it("finds nothing when nothing matches, rather than everything", () => {
    const hits = searchCards(cards, { ...emptyQuery(), text: "qqzzxx no such card" });
    expect(hits).toEqual([]);
  });
});

describe("sorting", () => {
  it("is total, so equal cards keep a stable order", () => {
    // Two cards of the same capacity must not swap places between
    // repaints; the name is the tie-break that stops the list reshuffling
    // under the cursor.
    const hits = searchCards(cards, { ...emptyQuery(), pile: "crypt", sort: "capacity" });
    for (let i = 1; i < hits.length; i++) {
      const a = hits[i - 1]!;
      const b = hits[i]!;
      const ca = a.capacity ?? 99;
      const cb = b.capacity ?? 99;
      expect(ca <= cb).toBe(true);
      if (ca === cb) expect(a.name.localeCompare(b.name, "en") <= 0).toBe(true);
    }
  });

  it("orders by printing date both ways", () => {
    const q = { ...emptyQuery(), clans: ["Brujah"] };
    const oldest = searchCards(cards, { ...q, sort: "oldest" });
    const newest = searchCards(cards, { ...q, sort: "newest" });
    expect(oldest[0]!.firstPrinted <= oldest[oldest.length - 1]!.firstPrinted).toBe(true);
    expect(newest[0]!.firstPrinted >= newest[newest.length - 1]!.firstPrinted).toBe(true);
  });
});

describe("what the screen says about a card", () => {
  it("badges a playable card and an absent one differently", () => {
    const playable = cards.find((c) => c.status === "playable")!;
    const absent = cards.find((c) => c.status === "absent")!;
    expect(statusBadge(playable)).toContain("Fully built");
    expect(statusBadge(absent)).not.toContain("Fully built");
  });

  it("writes a vampire's traits and a library card's cost", () => {
    const gun = byName(".44 Magnum");
    // Equipment is bought with POOL (p. 11); the gun costs 2.
    expect(costLine(gun)).toBe("2 pool");
    expect(traitLine(gun)).toContain("Equipment");
    // And a card that costs blood says blood, so the line is not simply
    // printing one word for everything.
    const bloodCard = cards.find((c) => c.bloodCost !== null && c.poolCost === null)!;
    expect(costLine(bloodCard)).toContain("blood");

    const vampire = cards.find((c) => c.kind === "crypt" && c.title !== null)!;
    const line = traitLine(vampire);
    expect(line).toContain(`capacity ${vampire.capacity}`);
    expect(line).toContain(vampire.title!);
  });

  it("puts the whole card in the detail panel, escaped", () => {
    const gun = byName(".44 Magnum");
    const html = cardDetailMarkup(gun);
    expect(html).toContain("Equipment");
    expect(html).toContain(gun.image);
    // Card text arrives from a data file and is written into innerHTML.
    expect(cardDetailMarkup({ ...gun, text: "<script>x</script>" })).not.toContain("<script>");
  });

  it("draws only one page of results, and says which", () => {
    // 4,149 card scans requested at once is what clearing the search box
    // would otherwise do.
    const all = searchCards(cards, emptyQuery());
    const html = resultsMarkup(all, { view: "grid", selectedId: null, total: cards.length, page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect((html.match(/class="cscard/g) ?? []).length).toBe(DEFAULT_PAGE_SIZE);
    const foot = resultsFootMarkup(all, { total: cards.length, page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(foot).toContain(`1–${DEFAULT_PAGE_SIZE} of ${all.length} matches`);
  });

  it("says how many were searched when nothing matched", () => {
    const html = resultsMarkup([], { view: "list", selectedId: null, total: cards.length, page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(html).toContain("No card matches");
    expect(html).toContain(String(cards.length));
    expect(html, "nothing hidden, so nothing to show").not.toContain("cs-anystatus");
  });

  it("names the cards the In this player filter hid, and offers to show them", () => {
    const base = { view: "list" as const, selectedId: null, total: cards.length, page: 1, pageSize: DEFAULT_PAGE_SIZE };
    const one = resultsMarkup([], { ...base, hiddenByStatus: 1 });
    expect(one).toContain("1 card does");
    expect(one).toContain('id="cs-anystatus"');
    expect(one).toContain("Show it");
    expect(one, "the old sentence said no card exists").not.toContain("cards were searched");
    expect(resultsMarkup([], { ...base, hiddenByStatus: 4 })).toContain("4 cards do");
  });

  it("names the cards the crypt filter hid, and the ones only both filters together hid", () => {
    const base = { view: "list" as const, selectedId: null, total: cards.length, page: 1, pageSize: DEFAULT_PAGE_SIZE };
    const scope = resultsMarkup([], { ...base, hiddenByScope: 2 });
    expect(scope).toContain("2 cards do");
    expect(scope).toContain("Only cards my crypt can play");
    expect(scope).toContain('id="cs-anyscope"');
    expect(scope, "the status filter hid nothing").not.toContain("cs-anystatus");
    expect(scope).not.toContain("cards were searched");
    const both = resultsMarkup([], { ...base, hiddenByStatus: 1, hiddenByScope: 3 });
    expect(both).toContain('id="cs-anystatus"');
    expect(both).toContain('id="cs-anyscope"');
    const together = resultsMarkup([], { ...base, hiddenByBoth: 1 });
    expect(together).toContain('id="cs-anyboth"');
    expect(together).toContain("Show it");
  });

  it("counts what each filter hid from the real catalogue (hiddenCounts)", () => {
    // An unimplemented card needing a discipline the scope lacks: each
    // filter alone still hides it, so only the both-off count finds it.
    const card = cards.find(
      (c) =>
        c.kind === "library" && c.status === "absent" &&
        c.disciplines.length === 1 && c.disciplines[0] === "dom" &&
        c.requiresClans.length === 0 && c.requiresSects.length === 0,
    )!;
    expect(card, "fixture: an absent Dominate card").toBeDefined();
    const notDom = { disciplines: ["obf"], clans: [], sects: [] };
    const q = (status: CardQuery["status"], withinCrypt: CardQuery["withinCrypt"]): CardQuery => ({
      ...emptyQuery(),
      text: card.name,
      scope: "name",
      status,
      withinCrypt,
    });
    const exact = (x: CardQuery) => searchCards(cards, x).filter((c) => c.name === card.name).length;
    expect(exact(q("any", null)), "fixture: the name search finds it with both filters off").toBe(1);
    const hidden = hiddenCounts(cards.filter((c) => c.name === card.name), q("built", notDom));
    expect(hidden).toEqual({ byStatus: 0, byScope: 0, byBoth: 1, byVampires: 0 });
    // A playable Dominate card is hidden by the scope alone.
    const playable = cards.find((c) => c.kind === "library" && c.status === "playable" && c.disciplines.length === 1 && c.disciplines[0] === "dom" && c.requiresClans.length === 0 && c.requiresSects.length === 0)!;
    const only = [playable];
    expect(hiddenCounts(only, { ...q("built", notDom), text: playable.name })).toEqual({ byStatus: 0, byScope: 1, byBoth: 0, byVampires: 0 });
    // Nothing on, nothing counted.
    expect(hiddenCounts(only, { ...q("any", null), text: "zzzz-no-such-card" })).toEqual({ byStatus: 0, byScope: 0, byBoth: 0, byVampires: 0 });
  });

  it("ticks the page size in use, not the number of cards on the page", () => {
    // A last page of 30 out of 50 would otherwise tick "30", and the
    // dropdown would silently disagree with the paging it describes.
    const all = searchCards(cards, emptyQuery());
    const last = Math.ceil(all.length / 50);
    const html = resultsFootMarkup(all, { total: cards.length, page: last, pageSize: 50 });
    expect(html).toContain(`<option value="50" selected>`);
    expect(html).not.toContain(`<option value="30" selected>`);
  });
});

describe("paging", () => {
  const all = searchCards(cards, emptyQuery());

  it("offers exactly the four sizes asked for, smallest by default", () => {
    expect(PAGE_SIZES).toEqual([30, 50, 75, 100]);
    expect(DEFAULT_PAGE_SIZE).toBe(30);
  });

  it("cuts the results into pages that tile them exactly", () => {
    // Every card appears on exactly one page: no gap at a boundary and
    // no card shown twice. An off-by-one here is invisible on screen —
    // page 2 simply starts one card late and nothing looks wrong.
    const seen: number[] = [];
    const pages = Math.ceil(all.length / 50);
    for (let i = 1; i <= pages; i++) {
      const p = paginate(all, i, 50);
      expect(p.from).toBe(seen.length + 1);
      seen.push(...p.cards.map((c) => c.id));
      expect(p.to).toBe(seen.length);
    }
    expect(seen.length).toBe(all.length);
    expect(new Set(seen).size).toBe(all.length);
  });

  it("clamps a page past the end to the last one that exists", () => {
    // THE CASE THAT MATTERS: the page number outlives the list it
    // indexes. On page 40, typing a narrower search leaves 40 pointing
    // past the end — and an unclamped slice returns [], which looks
    // exactly like "nothing matched".
    const few = searchCards(cards, { ...emptyQuery(), clans: ["Salubri"] });
    expect(few.length).toBeGreaterThan(0);
    const p = paginate(few, 999, 30);
    expect(p.page).toBe(p.pages);
    expect(p.cards.length).toBeGreaterThan(0);
  });

  it("clamps a nonsense page rather than throwing", () => {
    for (const bad of [0, -5, Number.NaN]) {
      expect(paginate(all, bad, 30).page).toBe(1);
    }
    // An unknown size falls back to the default rather than slicing by NaN.
    expect(paginate(all, 1, 999).size).toBe(DEFAULT_PAGE_SIZE);
  });

  it("reports one page, and draws no pager, when everything fits", () => {
    const p = paginate(all.slice(0, 5), 1, 30);
    expect(p.pages).toBe(1);
    expect(pagerMarkup(p)).toBe("");
  });

  it("says nothing is there without pretending there is a page 0", () => {
    const p = paginate([], 1, 30);
    expect(p).toMatchObject({ page: 1, pages: 1, from: 0, to: 0, total: 0 });
  });

  it("windows the page buttons instead of drawing 139 of them", () => {
    // 4,149 cards at 30 a page really is 139 pages.
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(70, 139)).toEqual([1, null, 69, 70, 71, null, 139]);
    // The first and last page are always reachable in one click.
    for (const at of [1, 2, 70, 138, 139]) {
      const w = pageWindow(at, 139);
      expect(w[0]).toBe(1);
      expect(w[w.length - 1]).toBe(139);
      expect(w).toContain(at);
    }
  });

  it("disables the arrow that would walk off the end", () => {
    const pages = Math.ceil(all.length / 30);
    const first = pagerMarkup(paginate(all, 1, 30));
    // Previous points at page 0 and is disabled; Next is live.
    expect(first).toMatch(/data-page="0" disabled>‹ Previous/);
    expect(first).toMatch(/data-page="2">Next ›/);

    const last = pagerMarkup(paginate(all, 9999, 30));
    // …and the mirror image on the clamped last page. Both halves, or a
    // pager that disabled BOTH arrows would pass the first check alone.
    expect(last).toMatch(new RegExp(`data-page="${pages + 1}" disabled>Next ›`));
    expect(last).toMatch(new RegExp(`data-page="${pages - 1}">‹ Previous`));
  });

  it("draws one pager, in the foot that stays in view", () => {
    // Owner, 2026-12-27: the page numbers stay at the bottom of the column,
    // so the results no longer carry a second set above them.
    const html = resultsMarkup(all, { view: "grid", selectedId: null, total: cards.length, page: 2, pageSize: 30 });
    expect(html).not.toContain("cspager");
    const foot = resultsFootMarkup(all, { total: cards.length, page: 2, pageSize: 30 });
    expect((foot.match(/cspager/g) ?? []).length).toBe(1);
    expect(foot).toContain("csshown");
    expect(foot).toContain(`id="cs-size"`);
  });

  it("draws no pager when there is one page", () => {
    const foot = resultsFootMarkup(all.slice(0, 5), { total: cards.length, page: 1, pageSize: 30 });
    expect(foot).not.toContain("cspager");
  });
});

describe("the advanced panel", () => {
  it("shows Sort by whether or not the panel is open", () => {
    const q = { ...emptyQuery(), sort: "cost" as const };
    for (const open of [false, true]) {
      const html = filtersMarkup(q, facets, open);
      expect(html).toContain(`id="cs-sort"`);
      // The direction follows the sort, outside the panel too.
      expect(html).toContain(`id="cs-sortdir"`);
      // And it is in the advanced ROW, not inside the filter panel.
      const panel = html.indexOf("csfilters");
      if (panel > -1) expect(html.indexOf(`id="cs-sort"`)).toBeLessThan(panel);
    }
  });

  it("keeps every filter inside the open panel, and none when closed", () => {
    const ids = ["cs-pile", "cs-scope", "cs-status", "cs-types", "cs-clans", "cs-disc",
      "cs-discmode", "cs-sects", "cs-titles", "cs-sets", "cs-groups",
      "cs-capmin", "cs-capmax", "cs-costmin", "cs-costmax"];
    const open = filtersMarkup(emptyQuery(), facets, true);
    const closed = filtersMarkup(emptyQuery(), facets, false);
    const panel = open.indexOf("csfilters");
    for (const id of ids) {
      expect(open.indexOf(`id="${id}"`), id).toBeGreaterThan(panel);
      expect(closed, id).not.toContain(`id="${id}"`);
    }
  });
});

describe("the deck builder screen", () => {
  // Source-level, in the manner of tests/ui/pages-ready.test.ts: the
  // shell has no jsdom, and these are the three structural facts the
  // owner asked for — a way in, the deck things having MOVED rather than
  // been copied, and a reserved place for the builder proper.
  const shell = readShell();

  it("has a Library button on the main menu (renamed from Deck Builder, 2026-12-06)", () => {
    expect(shell).toContain(`<button id="m-decks">Library</button>`);
    expect(shell).toContain("<h1>Library</h1>");
    expect(shell).not.toContain(">Deck Builder<");
  });

  it("holds the deck library and the importer, and the profile no longer does", () => {
    // MOVED, not copied: two deck libraries would be two places to save a
    // deck and one of them would drift out of the other's sight.
    const builder = section(shell, "private deckBuilderScreen", "private buildPanel");
    expect(builder).toContain("this.deckLibrary()");
    const profile = section(shell, "private profileScreen", "private loadGameScreen");
    expect(profile).not.toContain("this.deckLibrary()");
    const menu = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "menuview.ts"), "utf8");
    const drawn = section(menu, "export function profileScreenMarkup", "export const DELETE_PROFILE_ASK");
    expect(drawn).toContain(`"p-decks"`);
    expect(drawn).not.toContain("deckLibrary");
  });

  it("asks before ANY save that replaces a saved deck — its own included", () => {
    // Owner request, 2026-09-22, reversing 0.11.12's exemption: saving
    // the deck you opened under its own name is not a COLLISION, but it
    // is an OVERWRITE of the only other copy there is. So the question
    // is driven by "is something saved being replaced", which covers the
    // clash AND the deck that was opened.
    const save = section(shell, "private async saveDraft", "private wireCardSearch");
    expect(save).toContain("const replaced = clash?.name ?? draft.savedAs;");
    expect(save).toContain("if (replaced !== null)");
    expect(save).not.toContain("isSelf");
    // Two wordings: the deck you are editing, and somebody else's name.
    expect(save).toMatch(/Overwrite your saved deck/);
    expect(save).toMatch(/You already have a deck called[^?]*Overwrite it\?/);
    // Cancelling is not a failure, so it must not leave an error behind.
    // (`return false`: a cancelled save reports that it did not save, so
    // the close dialog's Save leaves the deck open.)
    expect(save).toMatch(
      /const overwrite = await askConfirm\(\{ title: question[^}]*\}\);\s*if \(!overwrite\) \{[\s\S]{0,300}return false;/,
    );
  });

  it("does NOT ask when a brand-new deck lands on nothing", () => {
    // The negative control. Nothing saved is replaced, so there is no
    // question to ask — a confirm here would be nagging.
    const save = section(shell, "private async saveDraft", "private wireCardSearch");
    // `replaced` is null exactly when there is no clash and no opened deck.
    expect(save).toMatch(/clash\?\.name \?\? draft\.savedAs/);
  });

  it("offers every way to start a deck (owner request)", () => {
    // From a precon, from a saved deck, from nothing, and from a pasted
    // list (0.11.81). The panel that used to be a reserved placeholder is
    // the real builder as of 0.11.09.
    expect(shell).toContain("private buildPanel");
    expect(shell).toContain("Build a deck");
    const start = section(shell, "private deckStart", "private pastePanel");
    expect(start).toContain("startBar()");
    expect(start).toContain(`this.savedDecksMarkup("build")`);
    expect(start).toContain("precons: supportedPrecons()");
    const view = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "libraryview.ts"), "utf8");
    expect(view).toContain(`"db-scratch"`);
    expect(view).toContain(`"db-paste"`);
  });

  it("has three tabs, in the order the owner asked for", () => {
    const order = shell.slice(
      shell.indexOf("const DECK_TABS"),
      shell.indexOf("export class Shell"),
    );
    expect(order.indexOf("My decks")).toBeGreaterThan(-1);
    expect(order.indexOf("My decks")).toBeLessThan(order.indexOf("Build a deck"));
    expect(order.indexOf("Build a deck")).toBeLessThan(order.indexOf("Card search"));
  });

  it("draws one tab's body rather than hiding two with CSS", () => {
    // The search tab is up to a hundred card scans. Building it and then
    // setting display:none would cost every one of those requests to
    // show somebody their deck list.
    const css = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "ui", "style.css"),
      "utf8",
    );
    expect(css).not.toMatch(/\.dbtab[^{]*\{[^}]*display:\s*none/);
    const screen = section(shell, "private deckBuilderScreen", "private buildPanel");
    expect(screen).toContain("this.deckTab ===");
  });

  it("loads the catalogue lazily, off the first paint", () => {
    // 3MB of card text imported statically would land in the menu's first
    // paint, which docs/pages-design.md counts to the kilobyte.
    const catalogSrc = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "cards", "catalog.ts"),
      "utf8",
    );
    expect(catalogSrc).toMatch(/import\("\.\/catalog\.json"\)/);
    expect(shell).not.toMatch(/^import .*catalog\.json/m);
  });
});

function readShell(): string {
  return readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");
}

/** The slice of the source between two markers — the body of one method. */
function section(src: string, from: string, to: string): string {
  const start = src.indexOf(from);
  const end = src.indexOf(to, start + from.length);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
}

describe("sort direction (owner request, 2026-09-22)", () => {
  const all = searchCards(cards, { ...emptyQuery(), pile: "crypt" });

  it("offers a direction only for the sorts it means something for", () => {
    // "Oldest set" and "Newest set" ARE the two directions of one sort;
    // a second control beside them would let the two contradict.
    expect(SORTS_WITH_DIRECTION).toEqual(["capacity", "cost"]);
    expect(SORTS_WITH_DIRECTION).not.toContain("newest");
    expect(SORTS_WITH_DIRECTION).not.toContain("name");
  });

  it("reverses capacity, and stays total either way", () => {
    const q = { ...emptyQuery(), pile: "crypt" as const, sort: "capacity" as const };
    const up = searchCards(cards, q).map((c) => c.capacity!);
    const down = searchCards(cards, { ...q, sortDir: "desc" }).map((c) => c.capacity!);
    expect(up.length).toBe(all.length);
    expect(down.length).toBe(all.length);
    for (let i = 1; i < up.length; i++) expect(up[i - 1]!).toBeLessThanOrEqual(up[i]!);
    for (let i = 1; i < down.length; i++) expect(down[i - 1]!).toBeGreaterThanOrEqual(down[i]!);
    expect(down[0]).toBe(up[up.length - 1]);
  });

  it("keeps the name tie-break ASCENDING in both directions", () => {
    // Reversing the whole comparator would reverse the tie-break too, so
    // equal-capacity cards would flip order when you changed direction —
    // a list that reshuffles for no reason the reader can see.
    const q = {
      ...emptyQuery(),
      pile: "crypt" as const,
      sort: "capacity" as const,
      sortDir: "desc" as const,
    };
    const out = searchCards(cards, q);
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1]!;
      const b = out[i]!;
      if (a.capacity === b.capacity) expect(a.name.localeCompare(b.name, "en")).toBeLessThan(0);
    }
  });

  it("sorts a card with NO cost last in both directions", () => {
    // THE BUG A DESCENDING OPTION WOULD HAVE INTRODUCED. The old code
    // used `?? 99`, which put costless cards last ascending by accident
    // — and would have put all several hundred of them FIRST on
    // "highest cost first", which is not what anybody means by it.
    const q = { ...emptyQuery(), pile: "library" as const, sort: "cost" as const };
    for (const dir of ["asc", "desc"] as const) {
      const out = searchCards(cards, { ...q, sortDir: dir });
      const firstCostless = out.findIndex((c) => c.poolCost === null && c.bloodCost === null);
      const lastCosted = out.reduce(
        (acc, c, i) => (c.poolCost !== null || c.bloodCost !== null ? i : acc),
        -1,
      );
      expect(firstCostless).toBeGreaterThan(lastCosted);
    }
  });
});

describe("keeping the search to what a crypt can play", () => {
  it("keeps a card the crypt has a discipline for, and drops one it has not", () => {
    const scope = ["dom"];
    const out = searchCards(cards, { ...emptyQuery(), pile: "library", withinCrypt: { disciplines: scope, clans: [], sects: [] } });
    expect(out.length).toBeGreaterThan(0);
    for (const c of out) {
      // Either it needs nothing, or it needs something we have.
      expect(c.disciplines.length === 0 || c.disciplines.includes("dom")).toBe(true);
    }
    // The negative: an Obfuscate-only card is gone.
    const obfOnly = cards.find(
      (c) => c.kind === "library" && c.disciplines.length === 1 && c.disciplines[0] === "obf",
    )!;
    expect(out.map((c) => c.id)).not.toContain(obfOnly.id);
  });

  it("keeps every card that needs NO discipline", () => {
    // The case that makes it a filter rather than a way of hiding most
    // of the library: masters, and plenty else, require nothing.
    const scope = ["dom"];
    const free = cards.filter((c) => c.kind === "library" && c.disciplines.length === 0);
    expect(free.length).toBeGreaterThan(0);
    const out = new Set(
      searchCards(cards, { ...emptyQuery(), pile: "library", withinCrypt: { disciplines: scope, clans: [], sects: [] } }).map(
        (c) => c.id,
      ),
    );
    for (const c of free) expect(out.has(c.id)).toBe(true);
  });

  it("keeps a multi-discipline card when the crypt has ANY of them", () => {
    // p. 10: any one of the listed disciplines satisfies the card.
    const multi = cards.find((c) => c.kind === "library" && c.disciplines.length > 1)!;
    const one = multi.disciplines[1]!;
    const out = searchCards(cards, {
      ...emptyQuery(),
      pile: "library",
      withinCrypt: { disciplines: [one], clans: [], sects: [] },
    });
    expect(out.map((c) => c.id)).toContain(multi.id);
  });

  it("never filters the crypt itself", () => {
    // The scope is about which LIBRARY cards your vampires can play. A
    // vampire is not gated by it, and hiding vampires while you are
    // still building the crypt would be self-defeating.
    const out = searchCards(cards, {
      ...emptyQuery(),
      pile: "crypt",
      withinCrypt: { disciplines: ["dom"], clans: ["Tremere"], sects: ["Camarilla"] },
    });
    expect(out.length).toBe(searchCards(cards, { ...emptyQuery(), pile: "crypt" }).length);
  });

  it("does nothing at all when the crypt is empty", () => {
    // EMPTY FOR THE WRONG REASON. A deck started from scratch has no
    // disciplines, clans or sects, and applying that literally would
    // hide most of the library — a blank screen that reads as a broken
    // search. Each half is independent, so a crypt with clans but no
    // sects must not have the sect gate applied either.
    const none = { disciplines: [], clans: [], sects: [] };
    expect(searchCards(cards, { ...emptyQuery(), withinCrypt: none }).length).toBe(cards.length);
  });

  it("is off by default", () => {
    expect(emptyQuery().withinCrypt).toBeNull();
    expect(queryIsEmpty(emptyQuery())).toBe(true);
    expect(
      queryIsEmpty({
        ...emptyQuery(),
        withinCrypt: { disciplines: ["dom"], clans: [], sects: [] },
      }),
    ).toBe(false);
  });

  it("keeps a card whose CLAN the crypt has, and drops one it has not", () => {
    const scope = { disciplines: [], clans: ["Tremere"], sects: [] };
    const out = searchCards(cards, { ...emptyQuery(), pile: "library", withinCrypt: scope });
    expect(out.length).toBeGreaterThan(0);
    for (const c of out) {
      expect(c.requiresClans.length === 0 || c.requiresClans.includes("Tremere")).toBe(true);
    }
    // The negative: a Brujah-only minion card is gone.
    const brujahOnly = cards.find(
      (c) => c.requiresClans.length === 1 && c.requiresClans[0] === "Brujah",
    )!;
    expect(out.map((c) => c.id)).not.toContain(brujahOnly.id);
  });

  it("NEVER hides a master for its clan icon", () => {
    // p. 10: a clan icon on a MINION card is a requirement. On a master
    // it is a label — 179 of them carry one, and Achilles' Heel is
    // played on somebody else's vampire entirely. Hiding those would
    // remove cards every deck can play, and it would look plausible.
    const masters = cards.filter((c) => c.types.includes("Master") && c.clans.length > 0);
    expect(masters.length).toBeGreaterThan(100);
    for (const m of masters) expect(m.requiresClans).toEqual([]);
    const out = new Set(
      searchCards(cards, {
        ...emptyQuery(),
        withinCrypt: { disciplines: [], clans: ["Tremere"], sects: [] },
      }).map((c) => c.id),
    );
    for (const m of masters) expect(out.has(m.id)).toBe(true);
  });

  it("keeps a card whose SECT the crypt has, and drops one it has not", () => {
    const out = searchCards(cards, {
      ...emptyQuery(),
      pile: "library",
      withinCrypt: { disciplines: [], clans: [], sects: ["Sabbat"] },
    });
    for (const c of out) {
      expect(c.requiresSects.length === 0 || c.requiresSects.includes("Sabbat")).toBe(true);
    }
    const anarchOnly = cards.find(
      (c) => c.requiresSects.length === 1 && c.requiresSects[0] === "Anarch",
    )!;
    expect(out.map((c) => c.id)).not.toContain(anarchOnly.id);
  });

  it("keeps a card that takes EITHER of two sects", () => {
    // "Requires an Independent or Anarch vampire" — eight cards say it,
    // and any one of the two satisfies it.
    const both = cards.find((c) => c.requiresSects.length > 1)!;
    for (const sect of both.requiresSects) {
      const out = searchCards(cards, {
        ...emptyQuery(),
        withinCrypt: { disciplines: [], clans: [], sects: [sect] },
      });
      expect(out.map((c) => c.id)).toContain(both.id);
    }
  });

  it("applies the three gates independently", () => {
    // A card must clear ALL of them, not just one. Take a card with both
    // a discipline and a clan requirement and satisfy only the clan.
    const gated = cards.find(
      (c) => c.requiresClans.length > 0 && c.disciplines.length > 0,
    )!;
    const clanOnly = searchCards(cards, {
      ...emptyQuery(),
      withinCrypt: {
        disciplines: ["for"].filter((d) => !gated.disciplines.includes(d)),
        clans: gated.requiresClans,
        sects: [],
      },
    });
    expect(clanOnly.map((c) => c.id)).not.toContain(gated.id);
    // …and with the discipline too, it comes back.
    const both2 = searchCards(cards, {
      ...emptyQuery(),
      withinCrypt: {
        disciplines: [gated.disciplines[0]!],
        clans: gated.requiresClans,
        sects: [],
      },
    });
    expect(both2.map((c) => c.id)).toContain(gated.id);
  });
});

describe("the sect requirement parse", () => {
  const lib = cards.filter((c) => c.kind === "library");

  it("only claims a sect for a card that prints 'Requires'", () => {
    expect(lib.filter((c) => c.requiresSects.length > 0).length).toBeGreaterThan(150);
    for (const c of lib) {
      if (c.requiresSects.length > 0) expect(c.text).toMatch(/Requires\s/i);
    }
  });

  it("does not read a DESCRIPTION of a requirement as one", () => {
    // An Anarch Manifesto gives "+1 stealth on actions that require an
    // anarch" — a statement about other cards. An earlier parse used
    // `Requires?` anywhere in the text and claimed it.
    const manifesto = cards.find((c) => c.name.startsWith("Anarch Manifesto"))!;
    expect(manifesto.requiresSects).toEqual([]);
  });

  it("does not read a NEGATION as a requirement", () => {
    // "Requires a ready anarch. Only usable when an older non-Anarch
    // vampire blocks" must take the first clause and ignore the second.
    const bear = cards.find((c) => c.name === "Bear-Baiting");
    if (bear) expect(bear.requiresSects).toEqual(["Anarch"]);
    for (const c of lib) {
      // Nothing may claim a sect it only ever mentions as "non-<sect>".
      // A Requires sentence demands a sect by naming it or by naming one
      // of its titles: Closed Session requires a prince and also prints
      // "non-Camarilla".
      for (const sect of c.requiresSects) {
        const titles = Object.entries(TITLE_SECT)
          .filter(([, s]) => s === sect.toLowerCase())
          .map(([t]) => (t === "innerCircle" ? "inner circle" : t));
        const onlyNegated =
          new RegExp(`non-${sect}`, "i").test(c.text) &&
          !new RegExp(`Requires[^.]*\\b(?:${[sect, ...titles].join("|")})\\b`, "i").test(c.text);
        expect(onlyNegated).toBe(false);
      }
    }
  });

  it("reads a TITLE requirement as its title's sect", () => {
    // "Requires a baron" needs an Anarch (pp. 39–40). The engine has read
    // titles this way since 0.11.54 (`TITLE_SECT`); the catalogue named
    // sects only, so these cards had no sect at all.
    const sectOf = (name: string): string[] =>
      cards.find((c) => c.kind === "library" && c.name === name)!.requiresSects;
    expect(sectOf("Bait and Switch")).toEqual(["Anarch"]); // a baron
    expect(sectOf("Anathema")).toEqual(["Camarilla"]); // a prince or justicar
    expect(sectOf("Blood Feast")).toEqual(["Sabbat"]); // a ready archbishop, priscus, cardinal or regent
    // Two words, with "member" after them.
    expect(sectOf("Wrath of the Inner Circle")).toEqual(["Camarilla"]);
    // "non-sterile" sits between the article and the title.
    expect(sectOf("Childe of the Revolution")).toEqual(["Anarch"]);
    // The list stops at a word that is not a title: "cardinal, regent or
    // Inquisitor".
    expect(sectOf("Auto-da-fé")).toEqual(["Sabbat"]);
  });

  it("does not read a title MENTIONED outside a Requires sentence", () => {
    // Fear of Mekhet goes ON a justicar; Framing an Ancient Grudge CHOOSES
    // a prince. Neither is a rule about who may play the card.
    for (const name of ["Fear of Mekhet", "Framing an Ancient Grudge"]) {
      const card = cards.find((c) => c.name === name)!;
      expect(card.text).toMatch(/\b(?:justicar|prince)\b/i);
      expect(card.requiresSects).toEqual([]);
    }
  });

  it("normalises the spelling, because the cards print both", () => {
    // 54 cards print "Anarch" and 26 print "anarch". Two spellings in
    // the set would make the filter miss half of them.
    for (const c of lib) {
      for (const s of c.requiresSects) expect(s).toMatch(/^[A-Z][a-z]+$/);
    }
  });
});

describe("the page does not jump to the top when you add a card", () => {
  // Owner-reported, 2026-09-22. Source-level, like the rest of the
  // screen checks: the shell has no jsdom, and the failure is a property
  // of `paint` rather than of any pure function.
  const shell = readShell();
  const css = ["style.css", "library.css"]
    .map((f) => readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", f), "utf8"))
    .join("\n");

  it("saves the scroll position before innerHTML and puts it back after", () => {
    // ORDER IS THE WHOLE THING: reading scrollTop after the assignment
    // reads the new, empty element and restores 0, which is exactly the
    // bug. So the test pins the sequence, not the presence.
    const paint = section(shell, "private paint()", "private savedScroll");
    const save = paint.indexOf("savedScroll()");
    const write = paint.indexOf("this.root.innerHTML");
    const restore = paint.indexOf("restoreScroll(");
    expect(save).toBeGreaterThan(-1);
    expect(save).toBeLessThan(write);
    expect(write).toBeLessThan(restore);
  });

  it("keeps the scroll of every panel the CSS actually scrolls", () => {
    // The list and the stylesheet must agree. A panel made scrollable
    // later and not added here would silently start jumping again —
    // and it would only show up as "the page moved", which is the
    // hardest kind of bug to report.
    const keepers = section(shell, "const SCROLL_KEEPERS", ";");
    // The builder's two columns scroll on their own (owner request,
    // 2026-09-22) — and the deck list inside the left one must NOT be a
    // second scroller nested in it, or grid view gets a scrollbar inside
    // a scrollbar.
    expect(css).toMatch(/\.lib \.dblist \{[^}]*max-height: none[^}]*overflow: visible/);
    expect(css).not.toMatch(/\.dbdeck \{[^}]*position: sticky/);
    for (const sel of [".shell", ".lscroll", ".lside", ".dbdeck", ".dbsearch"]) {
      expect(keepers).toContain(`"${sel}"`);
      // And the stylesheet really does make that element a scroller, so
      // the list cannot quietly name something that never scrolled.
      // The rule that STARTS with the selector — not a descendant rule
      // like `.dbeditor .dblist {`, which contains it and overrides it.
      const at = css.indexOf(`\n${sel} {`);
      expect(at, sel).toBeGreaterThan(-1);
      const rule = css.slice(at);
      expect(rule.slice(0, rule.indexOf("}"))).toContain("overflow-y: auto");
    }
  });
});

describe("looking at a saved deck (owner request, 2026-09-22)", () => {
  const shell = readShell();

  it("makes each deck in My decks open it", () => {
    // Tiles or rows (0.11.81), through the one renderer both tabs use.
    const lib = section(shell, "private savedDecksMarkup", "private savedDraft");
    expect(lib).toContain(`tab === "decks" ? "deckopen" : "dbopensaved"`);
    expect(lib).toContain("data-deck=");
    // The row keeps its other actions rather than the name swallowing them.
    expect(lib).toContain("deckrename");
    expect(lib).toContain("deckdelete");
  });

  it("gives the viewer an Edit button that goes through the builder's own path", () => {
    const viewer = section(shell, "private deckViewer", "private preconDraft");
    // Edit is in the bottom bar.
    expect(viewer).toContain("readBar(saved.name");
    expect(readBar("A", "", 0, 0)).toContain(`id="dv-edit"`);
    expect(viewer).toContain("dv-back");
    // Same review the editor runs, so the two cannot disagree about the
    // same deck's legality.
    expect(viewer).toContain("reviewDraft(draft, byId)");
    expect(viewer).toContain("this.legalityPanel(review, false, draft)");
    // And Edit reuses `openSavedDraft`, so the deck is bound to its saved
    // name and Save overwrites instead of duplicating.
    expect(shell).toMatch(/#dv-edit[\s\S]{0,600}this\.openSavedDraft\(/);
  });

  it("draws a deck's cards through ONE renderer, in both views", () => {
    // The builder and the viewer differ only in `editable` and `view`.
    // A second copy of the crypt/library/section walk is the thing that
    // would drift.
    expect((shell.match(/private deckCardsMarkup/g) ?? []).length).toBe(1);
    expect((shell.match(/this\.deckCardsMarkup\(/g) ?? []).length).toBe(2);
    const render = section(shell, "private deckCardsMarkup", "private deckViewToggle");
    expect(render).toContain('view === "grid"');
    expect(render).toContain("editable");
  });

  it("hides the +/- controls when the deck is only being read", () => {
    const render = section(shell, "private deckCardsMarkup", "private deckViewToggle");
    // Both the grid and the list ask, so a read-only deck cannot be
    // edited from either one.
    expect((render.match(/editable\s*$/gm) ?? []).length + (render.match(/editable\s*\?/g) ?? []).length)
      .toBeGreaterThanOrEqual(3);
  });

  it("binds a card click EXACTLY once, so the toggle is not cancelled", () => {
    // `.dbcard` exists in the builder and in the viewer. Bound in both
    // places it would fire twice — open then immediately close — which
    // looks precisely like a button that does nothing.
    expect((shell.match(/this\.on\("\.dbcard"/g) ?? []).length).toBe(1);
  });

  it("closes the open deck when you leave the My decks tab", () => {
    // Otherwise coming back lands on a deck you stopped thinking about.
    expect(shell).toMatch(/if \(tab !== "decks"\) this\.viewingDeck = null;/);
  });

  it("keeps the deck view separate from the SEARCH view", () => {
    // Pictures while browsing 4,149 cards and rows while checking your
    // own sixty is an ordinary pair of preferences; one field for both
    // would force them to agree.
    expect(shell).toContain("private deckCardView");
    expect(shell).toContain("private cardView");
    // Two toggles, and each sets its OWN field — the failure to catch is
    // one handler writing the other's state, which would silently tie the
    // two together.
    expect(shell).toMatch(/#dk-grid"[\s\S]{0,120}this\.deckCardView = "grid"/);
    expect(shell).toMatch(/#cs-grid"[\s\S]{0,120}this\.cardView = "grid"/);
  });
});

describe("renaming and deleting from the deck view (owner request)", () => {
  const shell = readShell();

  it("reuses the My decks handlers rather than adding a second pair", () => {
    const viewer = section(shell, "private deckViewer", "private preconDraft");
    expect(viewer).toContain("readBar(saved.name");
    expect(readBar("A", "", 0, 0)).toContain("deckrename");
    expect(readBar("A", "", 0, 0)).toContain("deckdelete");
    // ONE binding each, wired in `wire()` and serving both screens.
    expect((shell.match(/this\.on\("\.deckrename"/g) ?? []).length).toBe(1);
    expect((shell.match(/this\.on\("\.deckdelete"/g) ?? []).length).toBe(1);
  });

  it("stops viewing a deck it has just deleted", () => {
    // The viewer is keyed by NAME, so without this it would sit there
    // saying "that deck is no longer there" about something the person
    // deleted on purpose.
    expect(shell).toMatch(
      /deleteDeck\(name\);[\s\S]{0,400}if \(this\.viewingDeck === name\) this\.viewingDeck = null;/,
    );
  });

  it("follows a rename, but only when it succeeded", () => {
    // A refused rename leaves the old name in place, so the viewer has
    // to stay on it — following unconditionally would point the screen
    // at a deck that was never created.
    expect(shell).toMatch(
      /this\.viewingDeck === from && this\.deckError === ""[\s\S]{0,120}this\.viewingDeck = to\.trim\(\)/,
    );
  });
});

describe("the status sentences are gone (owner request, 2026-09-22)", () => {
  it("draws the badge as its label only, with no explanatory tooltip", () => {
    for (const status of ["playable", "absent"] as const) {
      const c = cards.find((x) => x.status === status)!;
      const badge = statusBadge(c);
      expect(badge).not.toContain("title=");
      // The label itself stays — that is the part that was asked to keep.
      expect(badge).toMatch(status === "playable" ? /Fully built/ : /Hand playable|Not in the player|Out of scope/);
    }
  });

  it("leaves the sentences off every card's detail panel", () => {
    for (const status of ["playable", "absent"] as const) {
      const html = cardDetailMarkup(cards.find((x) => x.status === status)!);
      expect(html).not.toContain("does everything it prints");
      expect(html).not.toContain("not yet added to this platform");
    }
  });
});

describe("the hover preview on every Deck Builder tab (owner request)", () => {
  const shell = readShell();

  it("marks every card cell a preview can be read from, in both views", () => {
    // Search results — the Card search tab AND the builder's right column.
    const all = searchCards(cards, emptyQuery());
    for (const view of ["grid", "list"] as const) {
      const html = resultsMarkup(all, {
        view,
        selectedId: null,
        total: cards.length,
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
      });
      expect((html.match(/data-zoomid="/g) ?? []).length).toBe(DEFAULT_PAGE_SIZE);
    }
    // A deck's own cards — the builder's left column and the deck viewer,
    // which is the My decks tab. One renderer, so both views are covered.
    const render = section(shell, "private deckCardsMarkup", "private deckViewToggle");
    expect((render.match(/data-zoomid=/g) ?? []).length).toBe(2);
  });

  it("does not leave a native tooltip on a card to sit over the preview", () => {
    // The table dropped the browser's own tooltip for the same reason: it
    // lingers over the card while the preview is up.
    const html = resultsMarkup(searchCards(cards, emptyQuery()), {
      view: "grid",
      selectedId: null,
      total: cards.length,
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
    expect(html).not.toMatch(/class="cscard[^>]*title=/);
  });

  it("binds its listeners ONCE, not on every paint", () => {
    // They sit on the ROOT, which survives every paint; `wire()` runs on
    // every paint, so binding them there would stack a copy per repaint.
    expect((shell.match(/this\.wireZoom\(\);/g) ?? []).length).toBe(1);
    const ctor = section(shell, "constructor(private readonly root", "private newTable");
    expect(ctor).toContain("this.wireZoom();");
    const wire = section(shell, "  private wire(): void {", "private wireDeckBuild");
    expect(wire).not.toContain("wireZoom");
  });

  it("reads the card from the CATALOGUE, and never touches the table's preview", () => {
    const zoom = section(shell, "private wireZoom", "Fetch the catalogue, once");
    // Most cards here are not in the registry, which is what the table's
    // own preview reads — so it goes by catalogue id instead.
    expect(zoom).toContain("this.catalogIndex!.byId.get(");
    // The table renders into the same root with its own #zoom once a game
    // starts; every handler has to stand down off this screen.
    expect(zoom).toContain('this.screen === "deckbuilder"');
    expect((zoom.match(/if \(!active\(\)\) return;/g) ?? []).length).toBe(4);
    // And the panel is drawn on the Deck Builder screen for it to fill.
    const screenMarkup = section(shell, "private deckBuilderScreen", "private buildPanel");
    expect(screenMarkup).toContain(`id="zoom"`);
  });
});

describe("asking to save before closing a deck (owner request)", () => {
  const shell = readShell();

  it("asks only when there is something to lose", () => {
    const close = section(shell, `this.on("#db-close", () => {`, `this.on("#db-close-save"`);
    expect(close).toContain("if (this.isDraftDirty())");
    expect(close).toContain("this.closeAsk = true;");
    // Clean: straight out, no question.
    expect(close).toContain("this.closeDraft();");
  });

  it("offers exactly the two answers asked for — Save and Close", () => {
    const dialog = section(shell, "private closeDialog", "One card, one step");
    expect(dialog).toContain(`id="db-close-save"`);
    expect(dialog).toContain(`>Save</button>`);
    expect(dialog).toContain(`id="db-close-discard"`);
    expect(dialog).toContain(`>Close</button>`);
  });

  it("closes after Save only if the save went through", () => {
    // A refused save (no name) or a cancelled overwrite must leave the
    // deck OPEN with the reason on screen — closing anyway would lose the
    // very work the dialog exists to protect.
    // AWAITED: the overwrite question is an in-page box (dialog.ts) that
    // does not stop the code, so without the await the deck would close
    // before Overwrite or Cancel was chosen.
    // A save that didn't go through also forgets the deck My decks asked for.
    expect(shell).toMatch(
      /if \(await this\.saveDraft\(\)\) this\.closeDraft\(\);\s*else \{(?:\s*\/\/.*)*\s*this\.pendingStart = null;\s*this\.paint\(\);\s*\}/,
    );
    expect(shell).toContain("private async saveDraft(): Promise<boolean>");
  });

  it("measures 'unsaved' against the deck as it was last opened or saved", () => {
    // Every way a draft is born or saved sets the baseline; one that did
    // not would ask about a deck nobody touched, or fail to ask about one
    // somebody did.
    const marks = (shell.match(/this\.markDraftClean\(\);/g) ?? []).length;
    expect(marks).toBe(4); // scratch, precon, saved deck, successful save
    // Compared as serialised deck TEXT, so adding a card and taking it
    // away again is correctly clean.
    const dirty = section(shell, "private isDraftDirty", "private closeDraft");
    expect(dirty).toContain("this.draftSnapshot()");
  });
});
