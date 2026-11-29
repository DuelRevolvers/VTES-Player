/**
 * Building the deck norms from the TWDA (docs/deck-advice-design.md
 * §5.4, phase 3).
 *
 * BUILD TIME ONLY: `scripts/build-deck-norms.mts` calls this, and nothing
 * the browser loads imports it. It lives in `src/ui/` beside its reader,
 * `deckadvice.ts`, so Vitest can test it on small made-up decks and the
 * two share one set of types.
 *
 * It takes decks as dated rows and returns statistics only. A deck's
 * name, player and event never reach it: the script drops them while
 * reading the snapshot.
 */

import type { CatalogCard } from "../cards/catalog.ts";
import {
  MEASURES,
  MIN_ARCHETYPE_DECKS,
  buildNorms,
  guessArchetype,
  type Archetype,
  type CardNormRow,
  type DeckNorms,
  type EraShift,
  type MeasureId,
  type NormSet,
  type TipSource,
} from "./deckadvice.ts";

type Row = { card: CatalogCard; copies: number };

export interface DatedDeck {
  year: number;
  rows: Row[];
}

/** The V5 line (§9.2): the norms are compared before and since. */
export const ERA_CUTOFF = 2020;

/** An affinity list is kept only for a card played in this many decks, and names only partners that are too. */
export const AFFINITY_MIN_DECKS = 10;
/** ...and names a partner only when they share this many decks... */
export const AFFINITY_MIN_SHARED = 5;
/** ...and the partner is in at least this share of the card's decks... */
export const AFFINITY_MIN_CONFIDENCE = 0.1;
/** ...and turns up this many times more often than chance. */
export const AFFINITY_MIN_LIFT = 1.5;
/** The partners kept per card. */
export const AFFINITY_KEEP = 8;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The R-7 percentile, as `buildNorms` uses, for a sorted list. */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0]!;
  const at = (sorted.length - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

const normSet = (decks: Row[][]): NormSet => {
  const n = buildNorms("", decks);
  return { decks: n.decks, measures: n.measures };
};

/**
 * Norms per archetype, from the decks whose guess is SURE. Toolbox is
 * never sure, so it gets none and a Toolbox deck is held to everyone's
 * norms (§8.5).
 */
export function archetypeNorms(decks: Row[][]): Partial<Record<Archetype, NormSet>> {
  const groups = new Map<Archetype, Row[][]>();
  for (const rows of decks) {
    const g = guessArchetype(rows);
    if (!g?.sure) continue;
    const list = groups.get(g.name) ?? [];
    list.push(rows);
    groups.set(g.name, list);
  }
  const out: Partial<Record<Archetype, NormSet>> = {};
  for (const [name, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0], "en"))) {
    out[name] = normSet(list);
  }
  return out;
}

/**
 * The measures whose median moved across the V5 line by MORE than the
 * spread (25th to 75th percentile) of all decks, with the two medians
 * (§9.2). Everything else blends, because the difference is smaller than
 * how much decks of one era differ from each other.
 */
export function eraShifts(decks: DatedDeck[], cutoff = ERA_CUTOFF): Partial<Record<MeasureId, EraShift>> {
  const all = buildNorms("", decks.map((d) => d.rows)).measures;
  const before = buildNorms("", decks.filter((d) => d.year < cutoff).map((d) => d.rows)).measures;
  const since = buildNorms("", decks.filter((d) => d.year >= cutoff).map((d) => d.rows)).measures;
  const out: Partial<Record<MeasureId, EraShift>> = {};
  for (const id of Object.keys(MEASURES) as MeasureId[]) {
    const a = all[id];
    const b = before[id];
    const s = since[id];
    if (!a || !b || !s) continue;
    if (Math.abs(b.p50 - s.p50) > a.p75 - a.p25) out[id] = [b.p50, s.p50];
  }
  return out;
}

/** Per card: decks, median copies, and the 10th/50th/90th percentile year. */
export function cardNorms(decks: DatedDeck[]): Record<string, CardNormRow> {
  const copies = new Map<number, number[]>();
  const years = new Map<number, number[]>();
  for (const d of decks) {
    const seen = new Map<number, number>();
    for (const { card, copies: n } of d.rows) seen.set(card.id, (seen.get(card.id) ?? 0) + n);
    for (const [id, n] of seen) {
      (copies.get(id) ?? copies.set(id, []).get(id)!).push(n);
      (years.get(id) ?? years.set(id, []).get(id)!).push(d.year);
    }
  }
  const out: Record<string, CardNormRow> = {};
  for (const id of [...copies.keys()].sort((a, b) => a - b)) {
    const c = copies.get(id)!.sort((a, b) => a - b);
    const y = years.get(id)!.sort((a, b) => a - b);
    out[String(id)] = [
      c.length,
      Math.round(percentile(c, 0.5)),
      Math.round(percentile(y, 0.1)),
      Math.round(percentile(y, 0.5)),
      Math.round(percentile(y, 0.9)),
    ];
  }
  return out;
}

/**
 * For each card in enough decks, the library cards most over-represented
 * beside it. Lift is P(both) / (P(A) × P(B)): 1 is chance, 2 is twice as
 * often as chance. The support floors keep a card that appears in six
 * decks from topping every list on one lucky pairing (§8.2).
 *
 * Partners are LIBRARY cards only: a suggestion is something to add to
 * the library, and a vampire from another group would break the crypt's
 * grouping rule (p. 14).
 */
export function affinityLists(decks: Array<{ rows: Row[] }>): Record<string, Array<[number, number]>> {
  const total = decks.length;
  const inDecks = new Map<number, number>();
  const pairs = new Map<number, Map<number, number>>();
  const library = new Set<number>();
  for (const d of decks) {
    const ids = [...new Set(d.rows.map((r) => r.card.id))];
    for (const r of d.rows) if (r.card.kind === "library") library.add(r.card.id);
    for (const a of ids) inDecks.set(a, (inDecks.get(a) ?? 0) + 1);
    for (const a of ids) {
      let row = pairs.get(a);
      if (!row) pairs.set(a, (row = new Map()));
      for (const b of ids) {
        if (b === a || !library.has(b)) continue;
        row.set(b, (row.get(b) ?? 0) + 1);
      }
    }
  }
  const out: Record<string, Array<[number, number]>> = {};
  for (const a of [...inDecks.keys()].sort((x, y) => x - y)) {
    const nA = inDecks.get(a)!;
    if (nA < AFFINITY_MIN_DECKS) continue;
    const floor = Math.max(AFFINITY_MIN_SHARED, Math.ceil(nA * AFFINITY_MIN_CONFIDENCE));
    const kept: Array<{ b: number; lift: number; shared: number }> = [];
    for (const [b, shared] of pairs.get(a) ?? []) {
      // Both cards need the same evidence: a partner in six decks is one
      // lucky pairing away from topping every list it is in.
      if (shared < floor || inDecks.get(b)! < AFFINITY_MIN_DECKS) continue;
      const lift = (shared * total) / (nA * inDecks.get(b)!);
      if (lift >= AFFINITY_MIN_LIFT) kept.push({ b, lift, shared });
    }
    kept.sort((x, y) => y.lift - x.lift || y.shared - x.shared || x.b - y.b);
    if (kept.length > 0) out[String(a)] = kept.slice(0, AFFINITY_KEEP).map((k) => [k.b, round2(k.lift)]);
  }
  return out;
}

/** A card is key to a theme when at least this share of its decks play it (§11.2). */
export const THEME_MIN_SHARE = 0.15;
/** ...and they play it at least this many times as often as all winners do. */
export const THEME_MIN_LIFT = 1.5;
/** How many key cards a theme keeps, so the crypt filter leaves enough. */
export const THEME_KEEP = 40;

/**
 * Per archetype, the library cards key to it (§11.2): in at least 15% of
 * the decks the guess is SURE about, and at least 1.5 times as often as
 * in all decks. The lift floor is what keeps Blood Doll and the other
 * cards every deck plays off every list. Most played first.
 *
 * Toolbox is never sure and Combo never guessed, so neither gets a list:
 * their Card suggestions are "Often played with this deck" instead.
 */
export function themeKeyCards(decks: Row[][]): Partial<Record<Archetype, Array<[number, number]>>> {
  const libraryIds = (rows: Row[]): Set<number> =>
    new Set(rows.filter((r) => r.card.kind === "library").map((r) => r.card.id));
  const all = new Map<number, number>();
  const groups = new Map<Archetype, Array<Set<number>>>();
  for (const rows of decks) {
    const ids = libraryIds(rows);
    for (const id of ids) all.set(id, (all.get(id) ?? 0) + 1);
    const g = guessArchetype(rows);
    if (!g?.sure) continue;
    (groups.get(g.name) ?? groups.set(g.name, []).get(g.name)!).push(ids);
  }
  const out: Partial<Record<Archetype, Array<[number, number]>>> = {};
  for (const [name, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0], "en"))) {
    if (list.length < MIN_ARCHETYPE_DECKS) continue;
    const inTheme = new Map<number, number>();
    for (const ids of list) for (const id of ids) inTheme.set(id, (inTheme.get(id) ?? 0) + 1);
    const kept = [...inTheme]
      .map(([id, n]) => ({ id, share: n / list.length, lift: n / list.length / (all.get(id)! / decks.length) }))
      .filter((k) => k.share >= THEME_MIN_SHARE && k.lift >= THEME_MIN_LIFT)
      .sort((a, b) => b.share - a.share || a.id - b.id)
      .slice(0, THEME_KEEP);
    if (kept.length > 0) out[name] = kept.map((k) => [k.id, Math.round(k.share * 100)]);
  }
  return out;
}

/** Everything `deck-norms.json` holds when it is built from the TWDA. */
export function buildTwdaNorms(decks: DatedDeck[], credit: TipSource): DeckNorms {
  const rows = decks.map((d) => d.rows);
  const overall = buildNorms("tournament-winning decks", rows);
  return {
    source: overall.source,
    credit,
    decks: overall.decks,
    measures: overall.measures,
    byArchetype: archetypeNorms(rows),
    eras: { cutoff: ERA_CUTOFF, moved: eraShifts(decks) },
    cards: cardNorms(decks),
    affinity: affinityLists(decks),
    themes: themeKeyCards(rows),
  };
}
