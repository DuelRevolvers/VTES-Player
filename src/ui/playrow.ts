/**
 * Cards you can play now, beside the choice they change
 * (docs/meialua-ideas-design.md §4.1).
 *
 * In combat, a block or a vote, the buttons sit in the decision bar and
 * the cards that answer the same question sit in the hand, a screen-width
 * away — so a player looking at "Strike" could miss the combat card that
 * would beat it. The bar gets a row of the cards that can be played now.
 *
 * THE ROW IS A CLAIM, and it claims both ways. A card in it can be played
 * (it comes off the hand's own index, `playsByCard`, never a second rules
 * question), and a card missing from it cannot — so the row is never
 * filtered. Leaving a playable card out would be the false claim the other
 * way round.
 */

import type { DecisionPoint, LegalOption, WindowId } from "../engine/index.ts";
import { builtPlays } from "./byhandplays.ts";

/**
 * The windows that draw the row: the ones where a card play answers the
 * same question as the bar's buttons. A `Record` over every window, so a
 * window added to the engine is a compile error here until somebody says
 * whether the row belongs in it. A block question is the other case, and
 * it is recognised by its options (`rowApplies`), not by a window.
 */
export const PLAY_ROW: Record<WindowId, boolean> = {
  "turn.unlock": false,
  "turn.master": false,
  "turn.minion": false,
  "turn.betweenActions": false,
  "turn.influence": false,
  "turn.discard": false,
  "action.announce": false,
  "action.effects": false,
  "action.afterResolution": false,
  "action.afterDiablerie": false,
  "action.afterBlockCombat": false,
  "action.beforeReferendum": false,
  "card.asPlayed": false,
  "combat.beforeRange": true,
  "combat.range": true,
  "combat.beforeStrikes": true,
  "combat.chooseStrike": true,
  "combat.beforeResolution": true,
  "combat.damageResolution": false,
  "combat.goingToTorpor": false,
  "combat.press": true,
  "combat.endOfRound": false,
  "referendum.terms": false,
  "referendum.polling": true,
  "referendum.afterResolution": false,
  "diablerie.offer": false,
  oust: false,
  torpor: false,
  burning: false,
  choice: false,
};

/** Does this decision draw the row: one of `PLAY_ROW`'s windows, or a
 *  block question, wherever the engine asks it. */
export function rowApplies(dp: DecisionPoint | null): boolean {
  if (!dp) return false;
  return PLAY_ROW[dp.window] || dp.options.some((o) => o.kind === "declareBlock");
}

export interface RowCard {
  /** The hand card's instance id — what a click selects. */
  card: string;
  /** Its name, for the scan. */
  name: string;
  /** How many legal plays it has now. */
  plays: number;
}

/**
 * The row for this decision, one entry per playable card, in the order
 * the index holds them.
 *
 * `byCard` is `playsByCard(dp)` — the hand's own index, passed in rather
 * than rebuilt. A play carries its card's name; a discard does not, so
 * `nameOf` looks it up in the hand.
 */
export function playRowFor(
  dp: DecisionPoint | null,
  byCard: ReadonlyMap<string, readonly LegalOption[]>,
  nameOf: (card: string) => string | null,
): RowCard[] {
  if (!rowApplies(dp)) return [];
  const row: RowCard[] = [];
  for (const [card, all] of byCard) {
    // A card with only by-hand options isn't one you can play now.
    const plays = builtPlays(all);
    if (plays.length === 0) continue;
    const named = plays.find((o) => o.kind === "playCard");
    const name = (named && named.kind === "playCard" ? named.name : null) ?? nameOf(card) ?? card;
    row.push({ card, name, plays: plays.length });
  }
  return row;
}
