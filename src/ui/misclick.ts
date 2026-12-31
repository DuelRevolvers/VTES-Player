/**
 * The misclick guard (docs/meialua-ideas-design.md §4.3).
 *
 * A block question arrives in somebody else's turn, often while the player
 * is mid-click or mid-keypress on something else — and its **No block** is
 * a Pass, which is exactly what the primary key presses. One stray press
 * threw the block away. So when a block question appears, its Pass stays
 * disabled for a moment, with a bar that fills until it is ready.
 *
 * NOTHING CHOOSES FOR ANYBODY. The guard only DELAYS one answer the player
 * already had; every block stays clickable throughout, and the pass clock
 * is not touched (it neither stops nor extends).
 *
 * Pure: the loop keeps the `GuardKeep` across repaints, the way it keeps
 * scroll, because a repaint must not restart the count.
 */

import type { DecisionPoint, LegalOption } from "../engine/index.ts";
import { autoSelection, optionFor } from "./selection.ts";

/** How long a block question holds its Pass. */
export const BLOCK_GUARD_MS = 1500;

/**
 * How long this decision's Pass is held: 1.5 seconds for a decision that
 * offers a block, and for a selection panel that opens with its Confirm
 * already on, because choosing nobody is legal (Expulsion). Nothing
 * otherwise: in any other panel, Confirm waits for a selection.
 */
export function guardMs(dp: DecisionPoint | null): number {
  if (!dp) return 0;
  const guarded =
    dp.options.some((o) => o.kind === "declareBlock") ||
    autoSelection(dp)?.contexts.some((c) => optionFor(c, {}) !== null) === true;
  return guarded ? BLOCK_GUARD_MS : 0;
}

/** Which of the decision's options the guard holds back: its Pass. */
export function isGuarded(o: LegalOption): boolean {
  return o.kind === "pass";
}

/** When the guard on one decision started. Identity is the decision's
 *  `seq`, the same identity the pass clock uses. */
export interface GuardKeep {
  seq: number;
  startedAt: number;
}

export interface GuardNow {
  /** What to keep for the next repaint. */
  keep: GuardKeep | null;
  /** How much of the guard is left; 0 means none is in force. */
  remainingMs: number;
  /** The whole guard, for drawing how far the bar has filled. */
  totalMs: number;
}

/**
 * The guard on the decision on screen, at `now`.
 *
 * Starts the first time a decision's seq is seen and keeps that start on
 * every later repaint of the same seq; a new seq starts again. Off — or a
 * decision with nothing to guard — keeps nothing and holds nothing.
 */
export function guardNow(
  keep: GuardKeep | null,
  dp: DecisionPoint | null,
  now: number,
  enabled: boolean,
): GuardNow {
  const totalMs = enabled ? guardMs(dp) : 0;
  if (!dp || totalMs === 0) return { keep: null, remainingMs: 0, totalMs: 0 };
  const next = keep && keep.seq === dp.seq ? keep : { seq: dp.seq, startedAt: now };
  return {
    keep: next,
    remainingMs: Math.max(0, totalMs - (now - next.startedAt)),
    totalMs,
  };
}
