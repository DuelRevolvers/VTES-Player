/**
 * THE CARD CHAIN: the cards played into the current action, in order
 * (docs/meialua-ideas-design.md §3.3).
 *
 * DERIVED FROM THE LOG on every paint and never stored. The event log is
 * the one record of what was played and when; a list kept beside it would
 * be a second record that could drift from it, and it would also have to be
 * cleared at every one of the ways an action ends.
 *
 * IT REVEALS NOTHING NEW. It reads `CardPlayed` and `CardCanceled`, which
 * `wire.ts` declares PUBLIC — every seat, and every spectator, already has
 * these lines in their log.
 */

import type { GameState, SeatId } from "../engine/index.ts";
import { startingSeatOrder } from "../engine/derived.ts";

export interface ChainLink {
  card: string;
  seat: SeatId;
  mode: string | null;
  /** Played in the action's combat: drawn under **Combat**. */
  inCombat: boolean;
  /** Cancelled as it was played. Still in the chain, because it WAS
   *  played, but drawn struck through so it does not read as an effect. */
  canceled?: boolean;
  /** The hand card that it brings in, announced by name as it's played. */
  playsCard?: string;
}

/**
 * The innermost open action's card plays, oldest first; empty when no
 * action is open.
 *
 * Walks the log back to the event that announced that action, then forward
 * through the plays after it. A combat inside the action (a block, a rush)
 * is tracked by its begin and end events, so a card played during it is
 * marked `inCombat`, however many rounds it ran.
 */
export function chainFor(state: GameState): ChainLink[] {
  const af = state.frames.filter((f) => f.kind === "action").at(-1);
  if (!af || af.kind !== "action") return [];
  const log = state.eventLog;
  let from = -1;
  for (let i = log.length - 1; i >= 0; i--) {
    const ev = log[i]!;
    if (ev.type === "ActionAnnounced" && ev.actionId === af.actionId) {
      from = i;
      break;
    }
  }
  if (from < 0) return [];

  const links: ChainLink[] = [];
  const byCard = new Map<string, ChainLink>();
  let combats = 0;
  for (let i = from + 1; i < log.length; i++) {
    const ev = log[i]!;
    switch (ev.type) {
      case "CombatBegan":
        combats++;
        break;
      case "CombatEnded":
        combats = Math.max(0, combats - 1);
        break;
      case "CardPlayed": {
        const link: ChainLink = {
          card: ev.name,
          seat: ev.seat,
          mode: ev.mode,
          inCombat: combats > 0,
          ...(ev.playsCard ? { playsCard: ev.playsCard } : {}),
        };
        links.push(link);
        byCard.set(ev.cardId, link);
        break;
      }
      case "CardCanceled": {
        const link = byCard.get(ev.cardId);
        if (link) link.canceled = true;
        break;
      }
      default:
        break;
    }
  }
  return links;
}

/**
 * A fixed colour for each seat by its position at the table, so the same
 * seat frames its cards the same way all game.
 *
 * Not the chat colour: nothing maps a chat sender to a seat today, and a
 * colour that changed when somebody re-picked theirs mid-game would make
 * the chain harder to read, not easier.
 */
export const SEAT_COLORS: readonly string[] = [
  "#d9822b", // amber
  "#3fa7d6", // blue
  "#9b6ad6", // violet
  "#59b36b", // green
  "#d65a8b", // rose
  "#c9c24a", // olive
];

export function seatColorFor(state: GameState, seat: SeatId): string {
  // By the STARTING seating, so a colour follows its Methuselah when
  // Dramatic Upheaval moves them (docs/malkavian-design.md §15.5).
  const at = startingSeatOrder(state).indexOf(seat);
  return SEAT_COLORS[(at < 0 ? 0 : at) % SEAT_COLORS.length]!;
}
