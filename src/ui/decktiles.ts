/**
 * Saved decks as TILES (docs/deck-builder-design.md §18, owner request
 * 2026-11-28): a picture of the deck's first vampire with a few facts
 * under it, on My decks and on Build a deck, with a toggle back to the
 * list.
 *
 * Pure apart from the store it is handed, so the facts can be tested
 * against the real catalogue without a browser.
 */

import type { CatalogCard } from "../cards/catalog.ts";
import type { CardView } from "./cardsearch.ts";
import type { DeckDraft } from "./deckbuild.ts";
import { byCryptOrder, countsOf, draftCards } from "./deckbuild.ts";

/** What a tile says about a deck. */
export interface DeckTileFacts {
  /**
   * The vampire on the tile: the FIRST one in the crypt, in the order the
   * deck view lists it (`byCryptOrder` — biggest capacity, then A to Z).
   * Null for a deck with no vampires yet.
   */
  top: CatalogCard | null;
  crypt: number;
  library: number;
  /** The crypt's clans, most copies first, at most three. */
  clans: string[];
  halfDeck: boolean;
}

export function deckTileFacts(draft: DeckDraft, byId: Map<number, CatalogCard>): DeckTileFacts {
  const rows = draftCards(draft, byId);
  const counts = countsOf(rows);
  const crypt = rows.filter((r) => r.card.kind === "crypt").sort(byCryptOrder);
  const perClan = new Map<string, number>();
  for (const r of crypt) {
    for (const clan of r.card.clans) perClan.set(clan, (perClan.get(clan) ?? 0) + r.copies);
  }
  const clans = [...perClan.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en"))
    .slice(0, 3)
    .map(([clan]) => clan);
  return {
    top: crypt[0]?.card ?? null,
    crypt: counts.crypt,
    library: counts.library,
    clans,
    halfDeck: draft.halfDeck,
  };
}

// ---------------------------------------------------------------------------
// The grid/list choice, remembered PER TAB (owner, 2026-11-28)
// ---------------------------------------------------------------------------

/** Under `vtes-`, so the backup file carries it (docs/backup-design.md). */
export const DECK_TILES_KEY = "vtes-deck-tiles";

/** Which tab's saved-deck list. */
export type DeckListTab = "decks" | "build";

export type DeckTileViews = Record<DeckListTab, CardView>;

type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

/** Grid unless the person chose list (owner: "a grid rather than a list"). */
export function loadDeckTileViews(store: KeyValueStore): DeckTileViews {
  const view = (v: unknown): CardView => (v === "list" ? "list" : "grid");
  try {
    const raw = JSON.parse(store.getItem(DECK_TILES_KEY) ?? "{}") as Partial<DeckTileViews>;
    return { decks: view(raw.decks), build: view(raw.build) };
  } catch {
    return { decks: "grid", build: "grid" };
  }
}

export function saveDeckTileViews(store: KeyValueStore, views: DeckTileViews): void {
  store.setItem(DECK_TILES_KEY, JSON.stringify(views));
}
