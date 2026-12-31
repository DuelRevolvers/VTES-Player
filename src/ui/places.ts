/**
 * WHERE EACH CARD OF A SECTION SITS (docs/still-table-design.md §2).
 *
 * A card keeps its place while it's in the section. One that leaves leaves a
 * gap, which the next card to arrive fills. Pure, and worked out from what
 * this viewer is shown, so it can say nothing that the table doesn't.
 */

/** One thing drawn in a section: a card, or a stack of identical copies. */
export interface Tile {
  /** The card, or every copy in the stack. */
  ids: readonly string[];
  /** What the copies have in common. When a stack splits, the part that
   *  still looks like it keeps its place. */
  look?: string;
}

/** One place of a section, or null for a gap. */
export type Place = Tile | null;

/** Every section's places, by `sectionKey`. One table owns one of these. */
export type Places = Map<string, readonly Place[]>;

export function sectionKey(seat: string, section: string): string {
  return `${section}:${seat}`;
}

/** The section's places now: `before`, without what left, and with what
 *  arrived. Gaps at the end are dropped. */
export function arrange<T extends Tile>(before: readonly Place[], tiles: readonly T[]): Array<T | null> {
  const left = new Set(tiles);
  const out = before.map((place): T | null => {
    if (!place) return null;
    let best: T | null = null;
    let bestScore = 0;
    for (const tile of left) {
      const shared = tile.ids.filter((id) => place.ids.includes(id)).length;
      if (shared === 0) continue;
      const score = shared + (tile.look === place.look ? place.ids.length : 0);
      if (score > bestScore) [best, bestScore] = [tile, score];
    }
    if (best) left.delete(best);
    return best;
  });
  for (const tile of left) {
    const gap = out.indexOf(null);
    if (gap < 0) out.push(tile);
    else out[gap] = tile;
  }
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

/** `arrange`, remembering the answer. Without a table's places (the
 *  full-width view), the cards are in play order with no gaps. */
export function placesFor<T extends Tile>(
  places: Places | null | undefined,
  key: string,
  tiles: readonly T[],
): Array<T | null> {
  const now = arrange(places?.get(key) ?? [], tiles);
  places?.set(key, now.map((t) => t && { ids: [...t.ids], ...(t.look === undefined ? {} : { look: t.look }) }));
  return now;
}
