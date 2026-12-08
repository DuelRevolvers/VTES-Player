/**
 * The card states the badge and the filter show (owner request,
 * 2026-12-07; src/ui/cardstate.ts): Fully built, Hand playable, Not in
 * the player, Out of scope — and Partly built, which must stay empty.
 */
import { describe, expect, it } from "vitest";
import catalog from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { cardState, type CardState, STATE_FILTERS } from "../../src/ui/cardstate.ts";
import { emptyQuery, facetsOf, searchCards, searchPanelMarkup, statusBadge } from "../../src/ui/cardsearch.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { draftCards, emptyDraft, indexCatalog, reviewDraft, setCount } from "../../src/ui/deckbuild.ts";
import { MIN_LIBRARY } from "../../src/ui/decks.ts";

const file = catalog as unknown as CatalogFile;
const cards = file.cards;
const { byId, byName } = indexCatalog(file);

function card(name: string): CatalogCard {
  const found = byName.get(name.toLowerCase());
  if (!found) throw new Error(`no card named "${name}" in the catalogue`);
  return found;
}

const byState = (s: CardState): CatalogCard[] => cards.filter((c) => cardState(c) === s);

describe("every card is in exactly one state", () => {
  it("has cards in each state a player can see, and none partly built", () => {
    for (const s of ["built", "hand", "absent", "scope"] as const) {
      expect(byState(s).length, s).toBeGreaterThan(0);
    }
    expect(byState("partial")).toEqual([]);
  });

  it("calls a card hand playable exactly when the importer's reader deals it", () => {
    for (const c of cards) {
      const s = cardState(c);
      if (s === "built" || s === "scope") continue;
      const v = c.kind === "crypt" ? handVampireDef(c) : handCardDef(c);
      expect("def" in v, `${c.name}: ${s}`).toBe(s === "hand");
    }
  });

  it("puts imbued cards and sect changes out of scope", () => {
    for (const c of byState("scope")) {
      const v = c.kind === "crypt" ? handVampireDef(c) : handCardDef(c);
      expect("refused" in v, c.name).toBe(true);
    }
    expect(cards.filter((c) => c.types.includes("Imbued")).every((c) => cardState(c) === "scope")).toBe(true);
    expect(cards.filter((c) => c.types.includes("Power")).every((c) => cardState(c) === "scope")).toBe(true);
    // Negative space: a refusal that is only "not yet" stays Not in the player.
    const notYet = byState("absent").find((c) => c.kind === "library")!;
    const v = handCardDef(notYet);
    expect("refused" in v && /out of scope/.test(v.refused)).toBe(false);
  });
});

describe("the badge", () => {
  it("draws each state's label in its own class", () => {
    const labels: Record<Exclude<CardState, "partial">, string> = {
      built: "Fully built",
      hand: "Hand playable",
      absent: "Not in the player",
      scope: "Out of scope",
    };
    for (const [s, label] of Object.entries(labels)) {
      const badge = statusBadge(byState(s as CardState)[0]!);
      expect(badge).toContain(`class="cstat ${s}"`);
      expect(badge).toContain(label);
    }
  });
});

describe("the filter", () => {
  it("offers every state but partly built, plus built-or-hand", () => {
    const html = searchPanelMarkup(emptyQuery(), facetsOf(file), true, "grid");
    for (const [v, label] of STATE_FILTERS) {
      expect(html).toContain(`<option value="${v}"`);
      expect(html).toContain(label);
    }
    expect(STATE_FILTERS.map(([v]) => v)).not.toContain("partial");
    expect(html).not.toContain("Partly implemented");
  });

  it("filters to one state, and built-or-hand is the two together", () => {
    for (const s of ["built", "hand", "absent", "scope"] as const) {
      const hits = searchCards(cards, { ...emptyQuery(), status: s });
      expect(hits.length).toBe(byState(s).length);
    }
    const both = searchCards(cards, { ...emptyQuery(), status: "builtOrHand" });
    expect(both.length).toBe(byState("built").length + byState("hand").length);
  });
});

describe("the deck panel", () => {
  it("counts a hand playable card as dealt at an Any card table, not unplayable", () => {
    const vampires = cards.filter((c) => c.kind === "crypt" && c.group === "6" && cardState(c) === "built").slice(0, 4);
    expect(vampires.length).toBe(4);
    const lib = cards.find((c) => c.kind === "library" && cardState(c) === "built" && c.requiresClans.length === 0 && c.disciplines.length === 0 && c.requiresSects.length === 0)!;
    const hand = cards.find((c) => c.kind === "library" && cardState(c) === "hand" && c.requiresClans.length === 0 && c.disciplines.length === 0 && c.requiresSects.length === 0)!;
    expect(hand, "fixture: an unbuilt card with no requirement").toBeDefined();
    let d = emptyDraft();
    for (const v of vampires) d = setCount(d, v.id, 3);
    d = setCount(setCount(d, lib.id, MIN_LIBRARY - 4), hand.id, 4);
    expect(draftCards(d, byId).length).toBe(6);
    const review = reviewDraft(d, byId);
    expect(review.legal).toBe(true);
    expect(review.unplayable).toEqual([]);
    expect(review.handOnly.map((u) => u.card.id)).toEqual([hand.id]);
    expect(review.dealable).toBe(false);
    expect(review.anyCardTable).toBe(true);

    // Negative space: a refused card makes it unplayable everywhere.
    const refused = byState("absent").find((c) => c.kind === "library")!;
    const worse = reviewDraft(setCount(d, refused.id, 1), byId);
    expect(worse.unplayable.map((u) => u.card.id)).toEqual([refused.id]);
    expect(worse.anyCardTable).toBe(false);
  });

  it("names a real deck's states by the same reader", () => {
    expect(cardState(card(".44 Magnum"))).toBe("built");
  });
});
