/**
 * Which saved scroll positions a repaint forgets. Pure; the loop keeps them.
 */

/** The panels that list one decision's choices. */
const PER_DECISION = ["picks", "picker-grid", "choice-list", "sel-rows", "hint-panel"] as const;

/** A new decision's list starts at the top; a repaint of the same one stays. */
export function staleScrolls(before: number | null, now: number | null): readonly string[] {
  return before === now ? [] : PER_DECISION;
}
