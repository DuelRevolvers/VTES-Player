/**
 * Which state a card is in for a player — the badge and the filter's one
 * question (owner request, 2026-12-07).
 *
 * `CatalogCard.status` is GENERATED and knows only the registry: built or
 * not. Since hand play (docs/hand-play-design.md) an unbuilt card can
 * still be dealt at an Any card table, and whether it can is decided by
 * the readers the deck importer uses, `handCardDef` and `handVampireDef`.
 * Asking them here, rather than writing a fourth status into the
 * catalogue at build time, means the badge cannot say "Hand playable"
 * about a card the importer would refuse: there is one reader, and it is
 * asked in the browser, after any change to it.
 */

import type { CatalogCard } from "../cards/catalog.ts";
import { handCardDef, handVampireDef } from "./handcards.ts";

/**
 * - `built` — in the registry and whole: dealt at every table.
 * - `partial` — in the registry and NOT whole. Nothing is in this state;
 *   `tests/cards/no-partial-cards.test.ts` keeps it empty. It has a badge
 *   so a regression is visible, and no filter option, because an option
 *   that always matches nothing is a test that lies.
 * - `hand` — not built, but dealt at an Any card table and played by hand.
 * - `absent` — not built, and the hand readers refuse it for now.
 * - `scope` — never dealt under the current rules: imbued cards (Power,
 *   Conviction and the Imbued crypt) and sect changes (CLAUDE.md, "Known
 *   deviations").
 */
export type CardState = "built" | "partial" | "hand" | "absent" | "scope";

/** The filter's choices. `builtOrHand` is "everything an Any card table deals". */
export type StateFilter = "any" | "built" | "hand" | "builtOrHand" | "absent" | "scope";

const IMBUED_TYPES: ReadonlySet<string> = new Set(["Imbued", "Power", "Conviction"]);

const cache = new WeakMap<CatalogCard, CardState>();

export function cardState(c: CatalogCard): CardState {
  const known = cache.get(c);
  if (known) return known;
  const state = readState(c);
  cache.set(c, state);
  return state;
}

function readState(c: CatalogCard): CardState {
  if (c.status === "playable") return "built";
  if (c.status === "pool") return "partial";
  if (c.types.some((t) => IMBUED_TYPES.has(t))) return "scope";
  const verdict = c.kind === "crypt" ? handVampireDef(c) : handCardDef(c);
  if (!("refused" in verdict)) return "hand";
  return /out of scope/.test(verdict.refused) ? "scope" : "absent";
}

export function matchesState(c: CatalogCard, f: StateFilter): boolean {
  if (f === "any") return true;
  const s = cardState(c);
  return f === "builtOrHand" ? s === "built" || s === "hand" : s === f;
}

export const STATE_LABEL: Record<CardState, string> = {
  built: "Fully built",
  partial: "Partly built",
  hand: "Hand playable",
  absent: "Not in the player",
  scope: "Out of scope",
};

/** The filter's options, in the order drawn. No `partial`: see above. */
export const STATE_FILTERS: ReadonlyArray<readonly [StateFilter, string]> = [
  ["any", "Any"],
  ["built", "Fully built"],
  ["hand", "Hand playable"],
  ["builtOrHand", "Fully built or hand playable"],
  ["absent", "Not in the player"],
  ["scope", "Out of scope"],
];
