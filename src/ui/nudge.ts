/**
 * Nudge a slow player (docs/meialua-ideas-design.md §5.2).
 *
 * When a decision has been open for 20 seconds, every OTHER player sees
 * Nudge on the asked seat's mat. A press goes to the host, which plays the
 * §5.1 alert on the asked player's table, whatever their alert settings,
 * and writes it in the log. One nudge per player per decision; bots can't
 * be nudged.
 *
 * A NUDGE DOES NOTHING ELSE. Meia Lua's warnings end in removing the
 * player, which the owner's rule **Never auto-skip a player** rules out.
 *
 * The questions are pure and tested here; the host asks `nudgeRefusal`
 * before it acts, and the table draws `nudgeButton`.
 */

import type { SeatId } from "../engine/index.ts";

/** How long a decision is open before the table may nudge. */
export const NUDGE_AFTER_MS = 20_000;

/**
 * The open decision as the host tracks it for nudging: which decision,
 * whose, when it was first asked (on the host's clock), and who has
 * nudged it so far.
 */
export interface Asking {
  seq: number;
  seat: SeatId;
  at: number;
  nudgedBy: ReadonlySet<SeatId>;
}

/**
 * Track the open decision: the same one keeps its clock and its nudges;
 * a new one (a new `seq`) starts both again. Null when no decision is
 * open.
 */
export function trackAsking(
  prev: Asking | null,
  dp: { seq: number; seat: SeatId } | null,
  now: number,
): Asking | null {
  if (!dp) return null;
  if (prev && prev.seq === dp.seq && prev.seat === dp.seat) return prev;
  return { seq: dp.seq, seat: dp.seat, at: now, nudgedBy: new Set() };
}

/**
 * Why the host refuses a nudge, or null to play it.
 *
 * `person` is whether the asked seat is played by a person who can hear
 * it: not a bot, and not a seat whose player has dropped (§6.1).
 */
export function nudgeRefusal(
  asking: Asking | null,
  seq: number,
  from: SeatId,
  person: boolean,
  now: number,
  /** A constructor option on the host, so the tests need not wait. */
  afterMs = NUDGE_AFTER_MS,
): string | null {
  if (!asking || asking.seq !== seq) return "that decision has already moved on";
  if (asking.seat === from) return "you can't nudge yourself";
  if (!person) return "only a player can be nudged";
  if (now - asking.at < afterMs) return "the decision hasn't been open long enough";
  if (asking.nudgedBy.has(from)) return "you've already nudged this decision";
  return null;
}

/** Record a nudge the host played. */
export function withNudge(asking: Asking, from: SeatId): Asking {
  return { ...asking, nudgedBy: new Set([...asking.nudgedBy, from]) };
}

/** The log line every table reads. */
export function nudgeNote(from: string, to: string): string {
  return `${from} nudged ${to}.`;
}

/** What the nudged player's notice says. */
export function nudgedMessage(from: string): string {
  return `${from} nudged you: the table is waiting for your decision.`;
}

/**
 * The open decision as one screen sees it, for drawing the button: whose
 * it is, when it was asked on THIS screen's clock, and whether this player
 * has nudged it.
 */
export interface NudgeView {
  seat: SeatId;
  askedAt: number;
  sent: boolean;
}

/** The button on the asked seat's mat. `dueAt` is when it shows. */
export interface NudgeButton {
  seat: SeatId;
  dueAt: number;
  sent: boolean;
}

/**
 * The Nudge button this screen draws, or null. None for a spectator, who
 * holds no seat, and none on your own decision.
 */
export function nudgeButton(view: NudgeView | null, localSeat: SeatId | null): NudgeButton | null {
  if (!view || localSeat === null || view.seat === localSeat) return null;
  return { seat: view.seat, dueAt: view.askedAt + NUDGE_AFTER_MS, sent: view.sent };
}
