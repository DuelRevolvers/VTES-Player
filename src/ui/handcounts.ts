/**
 * The play count: how often each unbuilt card was played by hand at this
 * browser's tables, and how often each unbuilt vampire was dealt
 * (docs/hand-play-design.md, "The play count" and step 7).
 *
 * PER DEVICE, like results and profiles: there is no server to pool the
 * counts with, so they measure your own tables, not everyone's.
 *
 * ONLY WHAT THIS BROWSER SAW (fault 11). The host's browser holds every
 * deck, so counting what was DEALT would record other players' crypts —
 * which `results.ts` refuses on principle. `handPlaysIn` therefore reads
 * only public things and the viewer's own: cards played (a `CardPlayed`
 * is public), vampires face up in play or in an ash heap (both public),
 * and the viewer's own uncontrolled region. A peer runs it on the masked
 * state it is sent, so it can't count more than it saw.
 *
 * The same split as `results.ts`: `handPlaysIn` is PURE, and only
 * `loadHandCounts`/`recordHandCounts` touch storage, every access guarded.
 */

import type { GameState, SeatId } from "../engine/index.ts";
import { isFaceDown } from "../engine/index.ts";

const KEY = "vtes-hand-play-counts";

/** Times seen, by printed card name. */
export type HandCounts = Record<string, number>;

/**
 * What one finished game adds to the count, as `viewer` saw it.
 *
 * A library card counts once per play. A vampire counts once per copy:
 * the copies face up in play or torpor, the vampire cards in any ash heap,
 * and the viewer's own uncontrolled vampires (dealt, though perhaps never
 * brought out). Another seat's uncontrolled region and every crypt are
 * left out: those are hidden from this seat.
 */
export function handPlaysIn(state: GameState, viewer: SeatId | null): HandCounts {
  const hand = state.handPlay;
  if (!hand) return {};
  const cardNames = new Set(Object.values(hand.cards).map((d) => d.name));
  const vampireNames = new Set(Object.values(hand.vampires ?? {}).map((d) => d.name));
  const out: HandCounts = {};
  const add = (name: string): void => {
    out[name] = (out[name] ?? 0) + 1;
  };
  for (const ev of state.eventLog) {
    if (ev.type === "CardPlayed" && cardNames.has(ev.name)) add(ev.name);
  }
  if (vampireNames.size === 0) return out;
  for (const seat of state.seats) {
    for (const m of seat.minions) {
      if (!isFaceDown(m) && vampireNames.has(m.name)) add(m.name);
    }
    for (const c of seat.ashHeap ?? []) {
      if (c.crypt && vampireNames.has(c.name)) add(c.name);
    }
    if (seat.id !== viewer) continue;
    for (const u of seat.uncontrolled) {
      if (vampireNames.has(u.card.name)) add(u.card.name);
    }
  }
  return out;
}

/** The stored counts; empty if there are none or storage refuses. */
export function loadHandCounts(): HandCounts {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return {};
  }
  return parse(raw);
}

function parse(raw: string | null): HandCounts {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const out: HandCounts = {};
    for (const [name, n] of Object.entries(parsed)) {
      if (typeof n === "number" && Number.isInteger(n) && n > 0) out[name] = n;
    }
    return out;
  } catch {
    return {};
  }
}

/** Add one game's counts to the store. Silently does nothing if storage
 *  refuses: a count is a convenience, as a leaderboard row is. */
export function recordHandCounts(game: HandCounts): void {
  if (Object.keys(game).length === 0) return;
  const next = loadHandCounts();
  for (const [name, n] of Object.entries(game)) next[name] = (next[name] ?? 0) + n;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Quota, or site data blocked.
  }
}

/**
 * The stored count for one card, for the Deck Builder's badge and sort,
 * which ask once per card per paint. Re-parsed only when the stored
 * string changes, so a game recorded or a backup restored shows at once.
 */
let cachedRaw: string | null = null;
let cached: HandCounts = {};

export function handCountsNow(): HandCounts {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parse(raw);
  }
  return cached;
}

export function handCountOf(name: string): number {
  return handCountsNow()[name] ?? 0;
}
