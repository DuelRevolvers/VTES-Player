/**
 * READY-MINION GLOW (docs/meialua-ideas-design.md §3.8).
 *
 * In your own minion phase, a minion glows when the decision offers it an
 * action. It reads the options, never the lock state: a ready minion with
 * no legal action doesn't glow, and the engine is the only one who knows
 * which minions have one.
 *
 * Only a decision this client may answer lights anything; the caller
 * passes none otherwise, so another seat's options never reach your table.
 */

import type { DecisionPoint, GameState } from "../engine/index.ts";

/** The minions offered an action, in the deciding seat's own minion
 *  phase, with nothing open on top of it. Empty otherwise. */
export function glowingMinions(dp: DecisionPoint | null, state: GameState): Set<string> {
  const out = new Set<string>();
  const top = state.frames[state.frames.length - 1];
  if (!dp || !top || top.kind !== "turn" || top.phase !== "minion" || top.seat !== dp.seat) {
    return out;
  }
  for (const o of dp.options) if (o.kind === "takeAction") out.add(o.minion);
  return out;
}
