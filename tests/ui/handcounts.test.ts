/**
 * The play count (docs/hand-play-design.md, step 7): what an unbuilt card
 * was played or dealt, counted only from what this browser could see.
 *
 * THIS FILE NEEDS A `localStorage` (the store and the badge read it).
 */
import { describe, expect, it } from "vitest";
import catalog from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import type { GameEvent, GameState, HandCardDef, HandVampireDef, SeatState } from "../../src/engine/index.ts";
import { redactFor } from "../../src/engine/agent.ts";
import { makeMinion, threeSeatGame } from "../engine/fixtures.ts";
import { cardState } from "../../src/ui/cardstate.ts";
import { indexCatalog } from "../../src/ui/deckbuild.ts";

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}
const store = new MemoryStorage();
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = store;

const { handPlaysIn, loadHandCounts, recordHandCounts, handCountOf } = await import("../../src/ui/handcounts.ts");
const { searchCards, emptyQuery, sortMarkup, statusBadge } = await import("../../src/ui/cardsearch.ts");

const KEY = "vtes-hand-play-counts";
const file = catalog as unknown as CatalogFile;
const { byName } = indexCatalog(file);
function card(name: string): CatalogCard {
  const c = byName.get(name.toLowerCase());
  if (!c) throw new Error(`no card named "${name}"`);
  return c;
}
const firstIn = (state: ReturnType<typeof cardState>, kind: "crypt" | "library"): CatalogCard => {
  const c = file.cards.find((x) => cardState(x) === state && x.kind === kind);
  if (!c) throw new Error(`no ${kind} card in state ${state}`);
  return c;
};

// Real names, so the badge and sort tests below read real catalogue cards.
const HAND_CARD = firstIn("hand", "library").name;
const HAND_VAMP = firstIn("hand", "crypt").name;
const OTHER_VAMP = file.cards.filter((x) => cardState(x) === "hand" && x.kind === "crypt")[1]!.name;
const BUILT_CARD = firstIn("built", "library").name;

/** An Any card table (the shared three-seat fixture). A (Alice) holds one
 *  hand vampire in play, one uncontrolled and one in the crypt; B (Bob)
 *  holds the other hand vampire only uncontrolled, where A can't see it. */
function table(): GameState {
  const g = threeSeatGame();
  const [a, b] = g.seats as [SeatState, SeatState];
  a.minions.push(makeMinion("hm1", a.id, { name: HAND_VAMP }));
  a.uncontrolled.push({ card: makeMinion("hm2", a.id, { name: HAND_VAMP }), counters: 0 });
  a.crypt.push(makeMinion("hm3", a.id, { name: HAND_VAMP }));
  b.uncontrolled.push({ card: makeMinion("hm4", b.id, { name: OTHER_VAMP }), counters: 0 });
  b.crypt.push(makeMinion("hm5", b.id, { name: OTHER_VAMP }));
  b.ashHeap = [{ id: "hc9", name: HAND_VAMP, crypt: true }];
  g.handPlay = {
    cards: { [HAND_CARD]: { name: HAND_CARD } as HandCardDef },
    vampires: {
      "1": { id: 1, name: HAND_VAMP } as HandVampireDef,
      "2": { id: 2, name: OTHER_VAMP } as HandVampireDef,
    },
  };
  const played = (cardId: string, name: string, seat: string): GameEvent => ({
    type: "CardPlayed",
    cardId,
    name,
    seat,
    minion: null,
    mode: null,
  });
  g.eventLog = [played("hc1", HAND_CARD, b.id), played("hc2", HAND_CARD, a.id), played("hc3", BUILT_CARD, a.id)];
  return g;
}
const A = "Alice";
const B = "Bob";

describe("handPlaysIn", () => {
  it("counts each hand play, and each hand vampire this seat could see", () => {
    expect(handPlaysIn(table(), A)).toEqual({
      [HAND_CARD]: 2,
      // In play, A's own uncontrolled one, and the one in B's ash heap.
      // Not the one in A's crypt: it was never dealt.
      [HAND_VAMP]: 3,
    });
  });

  it("never counts another seat's uncontrolled vampire, nor a built card", () => {
    const fromA = handPlaysIn(table(), A);
    expect(fromA[OTHER_VAMP]).toBeUndefined();
    expect(fromA[BUILT_CARD]).toBeUndefined();
    // B sees its own, and not A's uncontrolled copy.
    expect(handPlaysIn(table(), B)).toEqual({ [HAND_CARD]: 2, [OTHER_VAMP]: 1, [HAND_VAMP]: 2 });
  });

  it("a peer counts no more from its masked view than the host counts for it", () => {
    for (const seat of [A, B]) {
      expect(handPlaysIn(redactFor(table(), seat), seat)).toEqual(handPlaysIn(table(), seat));
    }
  });

  it("counts nothing at a Whole cards only table", () => {
    const { handPlay: _gone, ...whole } = table();
    expect(handPlaysIn(whole as GameState, A)).toEqual({});
  });
});

describe("the store", () => {
  it("adds games together under a vtes- key, and ignores a damaged store", () => {
    store.removeItem(KEY);
    expect(loadHandCounts()).toEqual({});
    recordHandCounts({ [HAND_CARD]: 2 });
    recordHandCounts({ [HAND_CARD]: 1, [HAND_VAMP]: 3 });
    expect(loadHandCounts()).toEqual({ [HAND_CARD]: 3, [HAND_VAMP]: 3 });
    expect(handCountOf(HAND_CARD)).toBe(3);
    store.setItem(KEY, "not json");
    expect(loadHandCounts()).toEqual({});
    expect(handCountOf(HAND_CARD)).toBe(0);
    store.setItem(KEY, JSON.stringify({ [HAND_CARD]: -1, x: "3", [HAND_VAMP]: 2 }));
    expect(loadHandCounts()).toEqual({ [HAND_VAMP]: 2 });
  });
});

describe("the Deck Builder", () => {
  it("shows the count beside an unbuilt card's badge only", () => {
    store.setItem(KEY, JSON.stringify({ [HAND_CARD]: 4, [BUILT_CARD]: 9 }));
    expect(statusBadge(card(HAND_CARD))).toContain("Played by hand ×4");
    expect(statusBadge(card(BUILT_CARD))).not.toContain("csplays");
    store.removeItem(KEY);
    expect(statusBadge(card(HAND_CARD))).not.toContain("csplays");
  });

  it("offers the sort only when the store holds a count", () => {
    const q = { ...emptyQuery(), sort: "handPlays" as const };
    expect(sortMarkup(q)).not.toContain('value="handPlays"');
    expect(sortMarkup(q, { handPlays: true })).toContain('value="handPlays"');
  });

  it("ranks by the count, then by name", () => {
    const pick = [card(BUILT_CARD), card(HAND_CARD), card(HAND_VAMP)];
    const counts: Record<string, number> = { [HAND_VAMP]: 5, [HAND_CARD]: 2 };
    const q = { ...emptyQuery(), sort: "handPlays" as const };
    const ranked = searchCards(pick, q, (c) => counts[c.name] ?? 0).map((c) => c.name);
    expect(ranked).toEqual([HAND_VAMP, HAND_CARD, BUILT_CARD]);
  });
});
