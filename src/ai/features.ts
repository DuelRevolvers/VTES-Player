/**
 * A position as named numbers, for one seat
 * (docs/ai-value-function-design.md §5.9).
 *
 * This is the shared half of the fitted value function: the offline fit
 * (scripts/fit-search-weights.mts) records these numbers from bot games,
 * and an evaluation multiplies the same numbers by the weights it found.
 * One function for both, so a weight can't be applied to something other
 * than what it was fitted on.
 *
 * Everything here is face up, or a count that anyone can make: pool, blood,
 * counters, capacities, how many cards are in a hand. It reads the same
 * from the full state as from a seat's masked copy, which
 * tests/ai/features.test.ts checks. No card is ever named: a weight for one
 * card would be a second, hidden card table.
 */

import { handCount } from "../engine/derived.ts";
import { isReady, type GameState, type MinionState, type SeatId } from "../engine/state.ts";
import { predatorOf, preyOf } from "./seats.ts";

/** Pool below this is priced apart from pool above it. */
export const POOL_SPLIT = 8;

export const FEATURES = [
  "victoryPoints",
  "poolLow",
  "poolHigh",
  "preyPoolLow",
  "preyPoolHigh",
  /** 0 at a table of two, where that seat is already counted as the prey,
   *  as is `predatorCapacity`. */
  "predatorPool",
  /** My minions out of torpor, locked or not. */
  "capacity",
  "unlockedCapacity",
  "blood",
  /** Counters on my uncontrolled vampires. */
  "uncontrolled",
  "hand",
  /** My permanents, and the cards on my minions out of torpor. */
  "cardsInPlay",
  /** Cards I hold in a contest. */
  "contested",
  "edge",
  "preyCapacity",
  "predatorCapacity",
  "othersCapacity",
  "seatsLeft",
  "ousted",
] as const;

export type FeatureName = (typeof FEATURES)[number];
export type Features = Record<FeatureName, number>;

const sum = <T>(xs: T[], of: (x: T) => number): number => xs.reduce((a, x) => a + of(x), 0);
const capacityOf = (minions: MinionState[]): number => sum(minions, (m) => m.capacity);

export function features(state: GameState, me: SeatId): Features {
  const f = Object.fromEntries(FEATURES.map((name) => [name, 0])) as Features;
  f.seatsLeft = state.seats.filter((s) => !s.ousted).length;
  const mine = state.seats.find((s) => s.id === me);
  if (!mine) {
    f.ousted = 1;
    return f;
  }
  const standing = mine.minions.filter((m) => !m.inTorpor);
  f.victoryPoints = mine.victoryPoints;
  f.ousted = mine.ousted ? 1 : 0;
  f.poolLow = Math.min(mine.pool, POOL_SPLIT);
  f.poolHigh = Math.max(mine.pool - POOL_SPLIT, 0);
  f.hand = handCount(state, me);
  f.capacity = capacityOf(standing);
  f.blood = sum(standing, (m) => m.blood);
  f.unlockedCapacity = capacityOf(standing.filter((m) => isReady(m) && !m.locked));
  f.cardsInPlay = mine.permanents.length + sum(standing, (m) => m.attached.length);
  f.contested = mine.contested?.length ?? 0;
  f.uncontrolled = sum(mine.uncontrolled, (u) => u.counters);
  f.edge = state.edge === me ? 1 : 0;

  const prey = preyOf(state, me);
  const predator = predatorOf(state, me);
  for (const s of state.seats) {
    if (s.id === me || s.ousted) continue;
    const ready = capacityOf(s.minions.filter(isReady));
    // Prey first: at a table of two the same seat is both.
    if (s.id === prey) {
      f.preyPoolLow = Math.min(s.pool, POOL_SPLIT);
      f.preyPoolHigh = Math.max(s.pool - POOL_SPLIT, 0);
      f.preyCapacity = ready;
    } else if (s.id === predator) {
      f.predatorPool = s.pool;
      f.predatorCapacity = ready;
    } else {
      f.othersCapacity += ready;
    }
  }
  return f;
}
