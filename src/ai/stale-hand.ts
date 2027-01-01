/**
 * A bot discards one card from a hand that hasn't changed
 * (docs/ai-keep-blocker-design.md §4).
 *
 * Without this, a hand of cards that the bot can't use stays forever. When
 * every bot has one, the same round repeats, and the game never ends.
 *
 * "Hasn't changed" is since the bot's last discard phase, so it's something
 * to remember, not a price: the view shows one moment. A bot that starts over
 * (a loaded game) waits a turn longer.
 */

import type { PlayerView } from "../engine/agent.ts";
import type { DecisionPoint, LegalOption } from "../engine/options.ts";

export class StaleHand {
  /** The hand when the last discard phase began, by card. */
  private before: string | null = null;
  /** Has this discard phase been weighed? It can ask more than once. */
  private weighed = false;

  /**
   * The card to discard in place of ending the discard phase, or null. Call
   * it for each decision that the bot is asked, whatever it would choose.
   */
  discard(options: LegalOption[], dp: DecisionPoint, view: PlayerView): LegalOption | null {
    if (dp.window !== "turn.discard") {
      this.weighed = false;
      return null;
    }
    if (this.weighed) return null;
    this.weighed = true;
    const me = view.seats.find((s) => s.id === view.you);
    if (!me || !Array.isArray(me.hand)) return null;
    const hand = me.hand;
    const now = hand.map((c) => c.id).sort().join();
    const stale = now === this.before;
    this.before = now;
    // No draw to be had from an empty library (p. 7), and no pool to pay for
    // one (Camarilla Threat).
    if (!stale || me.libraryCount === 0 || discardCostsPool(view)) return null;
    // A second copy first, and then the card held longest: a drawn card goes
    // to the end of the hand.
    const second = hand.find((c, i) => hand.findIndex((x) => x.name === c.name) < i);
    const card = second ?? hand[0];
    return options.find((o) => o.kind === "discard" && o.card === card?.id) ?? null;
  }
}

/** "Must pay an additional pool to use a discard phase action to discard"
 *  (Camarilla Threat), in any play area. */
function discardCostsPool(view: PlayerView): boolean {
  return view.seats.some((s) => s.permanents.some((p) => (p.statics.discardActionPoolTax ?? 0) > 0));
}
