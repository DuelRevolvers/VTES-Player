/**
 * The Red List question (p. 41), on its own so that a bot can ask it of the
 * minions in its `PlayerView` without importing the engine's derived reads,
 * as `titles.ts` is. docs/red-list-design.md §8
 */
import type { MinionState } from "./state.ts";

/** "Red List." (p. 41) rides as a tag on the minion's own card, or on a card
 *  that makes its bearer Red List (Trumped-Up Charges). */
export const RED_LIST_TAG = "redList";

/** Is this minion Red List (p. 41)? A trait [LSJ 20081120-1], printed or on
 *  a card it bears (the tag), or gained for good (`MinionState.redList`).
 *  THE one question, whoever asks. */
export function isRedList(m: MinionState): boolean {
  return m.redList === true || m.attached.some((p) => p.tags.includes(RED_LIST_TAG));
}
