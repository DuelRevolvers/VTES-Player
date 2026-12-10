/**
 * Ping a card (docs/meialua-ideas-design.md §6.3).
 *
 * Alt-clicking a face-up card on the table, or a mat, spreads a ripple in
 * the pinger's colour from it on every table for 1.5 seconds. The host
 * checks each ping and sends every table the card under the id THAT table
 * knows it by. One ping per second per player. Pings aren't logged.
 *
 * Only a face-up card can be pinged: a face-down card has no id the other
 * tables can follow, by design (docs/stand-in-ids-design.md), and a ping
 * that named one would tie it to whatever it later turns out to be.
 */

import type { SeatId } from "../engine/index.ts";
import { DEFAULT_CHAT_COLOR } from "./profile.ts";

/** How long a ripple shows. */
export const PING_MS = 1_500;

/** The least time between two pings from one player. */
export const PING_GAP_MS = 1_000;

/** What a ping points at: a card on the table, or a seat's mat. A card is
 *  named by the id the receiving table knows it by. */
export type PingTarget = { card: string } | { seat: SeatId };

/** One ping as a table draws it. `color` is `#rrggbb`. */
export interface Ping {
  target: PingTarget;
  from: string;
  color: string;
}

/** What the host knows when it checks a ping. */
export interface PingCheck {
  /** When this player last pinged, on the host's clock, or null. */
  lastAt: number | null;
  now: number;
  /** The seats at the table. */
  seats: readonly SeatId[];
  /** Whether the card is face up to every player: it is in the state a
   *  spectator is sent, under its own id. */
  isPublic: (card: string) => boolean;
}

/** Why a ping is refused, or null when it is played. The host drops a
 *  refused ping without a reply: the pinger's own table already waits a
 *  second between pings, and a face-down card draws no ripple anywhere. */
export function pingRefusal(target: PingTarget, check: PingCheck, gapMs = PING_GAP_MS): string | null {
  if (check.lastAt !== null && check.now - check.lastAt < gapMs) return "one ping a second";
  if ("seat" in target) return check.seats.includes(target.seat) ? null : "no such seat";
  return check.isPublic(target.card) ? null : "not face up to every player";
}

/** What a click lands on, read from the element's marks: the innermost
 *  card (`data-tcard`), else the mat (`data-seat` on `section.mat`). */
export function pingTargetOf(tcard: string | undefined, matSeat: string | undefined): PingTarget | null {
  if (tcard) return { card: tcard };
  if (matSeat) return { seat: matSeat };
  return null;
}

/** The widest a ripple grows, so a pinged crypt card doesn't flood the
 *  table. */
export const PING_MAX_PX = 180;

/** The CSS selector for the element a ripple spreads from. A mat's comes
 *  from the seat's name in its header: the mat itself is most of the
 *  table. `escape` is `CSS.escape` in a browser. */
export function pingSelector(target: PingTarget, escape: (s: string) => string): string {
  return "card" in target
    ? `[data-tcard="${escape(target.card)}"]`
    : `section.mat[data-seat="${escape(target.seat)}"] .seatname`;
}

/** The ripple's colour: the pinger's name colour, or the default. */
export function pingColor(color: string | null | undefined): string {
  return color ?? DEFAULT_CHAT_COLOR;
}

/** Whether a wire value is a `PingTarget`. A peer's message is checked
 *  before the host reads it. */
export function isPingTarget(v: unknown): v is PingTarget {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  const keys = Object.keys(r);
  if (keys.length !== 1) return false;
  return typeof r["card"] === "string" || typeof r["seat"] === "string";
}
