/**
 * THE HINT BUTTON (docs/meialua-ideas-design.md §7.3).
 *
 * The bot's five best-scored options for the decision in front of you,
 * best first. It is the same `HeuristicAgent.score` a bot seat plays by,
 * run over YOUR options and YOUR view (`viewFor`), so it knows nothing
 * you don't: another player's hand never reaches it.
 *
 * It says how a bot WOULD play, not how to win. No playstyle has beaten
 * the default (docs/ai-playstyles-design.md §9.2), and the panel says so.
 *
 * Pure: no DOM, no state. Derived on every paint while the panel is open,
 * so it can never describe a decision that has moved on.
 */

import { HeuristicAgent } from "../ai/heuristic.ts";
import { PLAYSTYLES, type Playstyle } from "../ai/playstyles.ts";
import { viewFor, type DecisionPoint, type GameState } from "../engine/index.ts";
import { builtPlays } from "./byhandplays.ts";

/** How many options the panel lists. */
export const HINT_COUNT = 5;

export interface HintEntry {
  /** The option's id, so the panel can point at it. */
  id: string;
  label: string;
  /** Bar length, 0–1: the best is 1, the lowest-scored legal option 0. */
  bar: number;
}

/**
 * The best `HINT_COUNT` options for `dp`, as a bot of `style` scores them.
 *
 * Ties keep the order the engine offered them in, so the same decision
 * always gives the same list. (A bot breaks ties with its seeded random
 * stream; a hint has no stream to draw from, and must not invent one.)
 *
 * The bar is measured against the LOWEST score of all the options, not
 * just the five shown, because a raw score means nothing from one
 * decision to the next: only the distance from the best does.
 */
export function hintsFor(state: GameState, dp: DecisionPoint, style: Playstyle): HintEntry[] {
  // A hint never suggests a by-hand play, and none is scored against one
  // (docs/hand-play-built-cards-design.md §9).
  const options = builtPlays(dp.options);
  if (options.length === 0) return [];
  const asked = options.length === dp.options.length ? dp : { ...dp, options };
  const agent = new HeuristicAgent({ weights: PLAYSTYLES[style] });
  const view = viewFor(state, dp.seat);
  const scored = options.map((o, i) => ({ o, i, s: agent.score(o, asked, view) }));
  scored.sort((a, b) => (b.s === a.s ? a.i - b.i : b.s - a.s));
  const finite = scored.map((x) => x.s).filter(Number.isFinite);
  const hi = finite.length > 0 ? Math.max(...finite) : 0;
  const lo = finite.length > 0 ? Math.min(...finite) : 0;
  return scored.slice(0, HINT_COUNT).map(({ o, s }) => ({
    id: o.id,
    label: o.label,
    bar:
      s === Infinity || (Number.isFinite(s) && hi === lo)
        ? 1
        : Number.isFinite(s)
          ? (s - lo) / (hi - lo)
          : 0,
  }));
}
