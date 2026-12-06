/**
 * SEAT BADGES RELATIVE TO YOU (docs/meialua-ideas-design.md §3.7).
 *
 * A badge on each mat names the seat's relation to you, in a colour fixed
 * per relation. Walked with the engine's `preyOf` and `predatorOf`, so it
 * stays right after an oust: "when your prey is ousted, the next
 * Methuselah to your left becomes your new prey" (p. 15).
 *
 * A spectator, an ousted player and your own mat get no badge.
 */

import type { GameState } from "../engine/index.ts";
import { predatorOf, preyOf } from "../engine/index.ts";

export type SeatBadge = "prey" | "grandprey" | "grandpredator" | "predator" | "across";

/** The words on each badge. A `Record`, so a new relation is a compile
 *  error until it has words. */
export const BADGE_LABEL: Record<SeatBadge, string> = {
  prey: "your prey",
  grandprey: "grand-prey",
  grandpredator: "grand-predator",
  predator: "your predator",
  across: "across",
};

/**
 * `seat`'s relation to `you`, or null for no badge.
 *
 * The seat that is both grand-prey and grand-predator (the one opposite
 * you at four seats) and the one past both (the one opposite you at six)
 * are "across".
 */
export function seatBadge(state: GameState, you: string | null, seat: string): SeatBadge | null {
  if (you === null || you === seat) return null;
  const me = state.seats.find((s) => s.id === you);
  const them = state.seats.find((s) => s.id === seat);
  if (!me || me.ousted || !them || them.ousted) return null;
  if (state.seats.filter((s) => !s.ousted).length < 2) return null;
  const prey = preyOf(state, you);
  const predator = predatorOf(state, you);
  if (seat === prey) return "prey";
  if (seat === predator) return "predator";
  const grandPrey = preyOf(state, prey);
  const grandPredator = predatorOf(state, predator);
  if (grandPrey === grandPredator) return "across";
  if (seat === grandPrey) return "grandprey";
  if (seat === grandPredator) return "grandpredator";
  return "across";
}
