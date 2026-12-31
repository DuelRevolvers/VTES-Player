/**
 * STACKED COPIES (docs/meialua-ideas-design.md §3.4).
 *
 * Identical cards in play are drawn once, marked ×N, when nothing tells
 * them apart: three plain copies of one master are one tile.
 *
 * AN ENTRY WITH AN OPTION IS DRAWN ALONE. A stack hides which copy an
 * option belongs to, and an option drawn on a card is a claim about that
 * card. So is anything else that makes one copy different: counters, cards
 * set aside on it, a boon, or any other field of its own. Two entries stack
 * only when every field but the card id matches.
 */

import type { PermanentInPlay } from "../engine/index.ts";

export interface PermStack {
  /** The copy drawn: the first in play order. */
  entry: PermanentInPlay;
  /** Every copy in the stack, first included. */
  ids: string[];
  /** Everything about the copies but their ids. */
  look: string;
}

/** Whether nothing on the entry could tell it from another copy. */
function plain(p: PermanentInPlay): boolean {
  return !p.counters && !p.namedCounters && (p.stored ?? []).length === 0 && !p.boonTarget && !p.boonCreditor;
}

/** Everything about the entry but its id. Two copies with equal keys can
 *  only be told apart by the id. */
function stackKey(p: PermanentInPlay): string {
  return JSON.stringify({ ...p, card: { ...p.card, id: "" } });
}

/**
 * The permanents in play order, identical plain copies stacked at the
 * first copy's place.
 *
 * `alone(id)` names the entries that must be drawn alone: one with an
 * option in the current decision, or the open one. `spread` holds the
 * first copies of the stacks the player has clicked open.
 */
export function stackPermanents(
  perms: readonly PermanentInPlay[],
  alone: (id: string) => boolean,
  spread: ReadonlySet<string> = new Set(),
): PermStack[] {
  const out: PermStack[] = [];
  const byKey = new Map<string, PermStack>();
  for (const p of perms) {
    const look = stackKey(p);
    if (!plain(p) || alone(p.card.id)) {
      out.push({ entry: p, ids: [p.card.id], look });
      continue;
    }
    const key = look;
    const stack = byKey.get(key);
    if (stack && !spread.has(stack.entry.card.id)) {
      stack.ids.push(p.card.id);
      continue;
    }
    const fresh = { entry: p, ids: [p.card.id], look };
    if (!stack) byKey.set(key, fresh);
    out.push(fresh);
  }
  return out;
}
