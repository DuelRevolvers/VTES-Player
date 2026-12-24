/**
 * A precon as it was before its last cards were built.
 *
 * `scripts/` leaves a whole precon out of the catalogue's `handPrecons`,
 * because the registry deals it. A hand-play test of such a deck puts its list
 * back, and marks the cards it's about as unbuilt, so that hand play still has
 * to accept each one.
 */
import registry from "../../src/cards/registry.json" with { type: "json" };
import type { CatalogFile } from "../../src/cards/catalog.ts";
import type { PreconDeck } from "../../src/cards/types.ts";

export function asHalfBuilt(file: CatalogFile, set: string, name: string, unbuilt: string[]): CatalogFile {
  const deck = (registry.precons as PreconDeck[]).find((d) => d.set === set && d.name === name);
  if (!deck) throw new Error(`no ${set} | ${name} in the registry`);
  for (const card of unbuilt) {
    const c = file.cards.find((x) => x.name === card);
    if (!c || !deck.cards.some((d) => d.id === c.id)) throw new Error(`${card} isn't in ${name}`);
  }
  return {
    ...file,
    cards: file.cards.map((c) => (unbuilt.includes(c.name) ? { ...c, status: "absent" as const } : c)),
    handPrecons: [deck],
  };
}
