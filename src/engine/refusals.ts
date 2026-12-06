/**
 * Why a hand card has no legal play (docs/meialua-ideas-design.md §4.6).
 *
 * Pure. Each gate that drops a minion, mode or target records its reason
 * here, and the sink keeps the best reason per card: the reason of the
 * minion that got furthest through the gates (§4.6 point 2, §4.6.1).
 */

import type { CardInstanceId } from "./state.ts";

export type RefusalCode =
  | "window" // nothing lets it be played in this window or phase
  | "actor" // no minion of yours can play it now
  | "discipline" // no minion has the Discipline at the level it needs
  | "clan"
  | "sect"
  | "title"
  | "capacity"
  | "cost" // nothing can pay its cost
  | "target" // nothing it could target
  | "limit" // a once-per limit is used up
  | "barred" // a card in play forbids it
  | "other";

export interface Refusal {
  code: RefusalCode;
  detail?: string;
}

/** Gate order (§4.6 point 2): a higher rank got further through the gates. */
export const REFUSAL_RANK: Record<RefusalCode, number> = {
  other: 0,
  window: 1,
  actor: 2,
  discipline: 3,
  clan: 3,
  sect: 3,
  title: 3,
  capacity: 3,
  cost: 4,
  target: 5,
  limit: 6,
  barred: 7,
};

/** One decision's refusals, keyed by card. Derived, never stored. */
export class RefusalSink {
  private readonly best = new Map<CardInstanceId, Refusal>();
  private readonly askedIds = new Set<CardInstanceId>();

  /** The decision asked this card's handler for options. */
  asked(card: CardInstanceId): void {
    this.askedIds.add(card);
  }

  /** Keep the highest-ranked reason; on a tie, the first stays. */
  record(card: CardInstanceId, r: Refusal): void {
    const cur = this.best.get(card);
    if (!cur || REFUSAL_RANK[r.code] > REFUSAL_RANK[cur.code]) this.best.set(card, r);
  }

  /** A filter dropped every option the gates gave this card, so the
   *  filter's reason replaces theirs: the gates let it through. */
  set(card: CardInstanceId, r: Refusal): void {
    this.best.set(card, r);
  }

  /** The card's reason. Never asked is `window`; asked with no reason
   *  recorded is `other` (§4.6.1). */
  reasonFor(card: CardInstanceId): Refusal {
    return this.best.get(card) ?? { code: this.askedIds.has(card) ? "other" : "window" };
  }
}
