/**
 * Why a hand card has no legal play (docs/meialua-ideas-design.md §4.6), and
 * why one version of a card has none while another does (§4.6.2).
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
  /** The version (`versionKey`) that a gate inside a mode loop dropped. Only
   *  between a gate and the sink: no reason the sink gives back has it. */
  mode?: string;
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

/**
 * The same order for ONE version of a card, with two differences (§4.6.2).
 * The Discipline is the first gate inside a mode loop, so any other reason
 * comes from a minion that has it, and "Needs superior Auspex" would be wrong.
 * And a window reason with a detail ("stealth not needed") is about the game
 * and not one minion, so it's true whoever plays the card.
 */
function versionRank(r: Refusal): number {
  if (r.code === "discipline") return -1;
  if (r.code === "window" && r.detail !== undefined) return REFUSAL_RANK.barred + 1;
  return REFUSAL_RANK[r.code];
}

/** One printed version of a card: its level, and its variant if it has one. */
export function versionKey(level: string, variant?: string): string {
  return variant ? `${level}:${variant}` : level;
}

/** `versionKey` taken apart. */
export function versionOf(key: string): { level: string; variant?: string } {
  const at = key.indexOf(":");
  return at < 0 ? { level: key } : { level: key.slice(0, at), variant: key.slice(at + 1) };
}

/** One decision's refusals, keyed by card. Derived, never stored. */
export class RefusalSink {
  private readonly best = new Map<CardInstanceId, Refusal>();
  private readonly askedIds = new Set<CardInstanceId>();
  private readonly versions = new Map<CardInstanceId, Map<string, Refusal>>();
  private readonly allowed = new Map<CardInstanceId, Set<string>>();

  /** The decision asked this card's handler for options. */
  asked(card: CardInstanceId): void {
    this.askedIds.add(card);
  }

  /** Keep the highest-ranked reason; on a tie, the first stays. */
  record(card: CardInstanceId, r: Refusal): void {
    const { mode, ...why } = r;
    const cur = this.best.get(card);
    if (!cur || REFUSAL_RANK[why.code] > REFUSAL_RANK[cur.code]) this.best.set(card, why);
    if (mode === undefined) return;
    let versions = this.versions.get(card);
    if (!versions) this.versions.set(card, (versions = new Map()));
    const was = versions.get(mode);
    if (!was || versionRank(why) > versionRank(was)) versions.set(mode, why);
  }

  /** A filter dropped every option the gates gave this card, so the
   *  filter's reason replaces theirs: the gates let it through. */
  set(card: CardInstanceId, r: Refusal): void {
    this.best.set(card, r);
  }

  /** The gates let this version through. If a later filter drops it, the
   *  gates' reasons aren't why it's missing. */
  allow(card: CardInstanceId, version: string): void {
    let set = this.allowed.get(card);
    if (!set) this.allowed.set(card, (set = new Set()));
    set.add(version);
  }

  /** The card's reason. Never asked is `window`; asked with no reason
   *  recorded is `other` (§4.6.1). */
  reasonFor(card: CardInstanceId): Refusal {
    return this.best.get(card) ?? { code: this.askedIds.has(card) ? "other" : "window" };
  }

  /** The reason for each version that no minion can play, given the versions
   *  `offered`; null when there are none. A version without a variant isn't
   *  listed beside an offered one at its level: they'd read the same. */
  versionsRefused(card: CardInstanceId, offered: ReadonlySet<string>): Record<string, Refusal> | null {
    const versions = this.versions.get(card);
    if (!versions || offered.size === 0) return null;
    const allowed = this.allowed.get(card);
    const levels = new Set([...offered].map((k) => versionOf(k).level));
    const out: Record<string, Refusal> = {};
    let any = false;
    for (const [key, why] of versions) {
      if (offered.has(key) || allowed?.has(key) || levels.has(key)) continue;
      out[key] = why;
      any = true;
    }
    return any ? out : null;
  }
}
