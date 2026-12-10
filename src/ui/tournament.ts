/**
 * Tournament rules outside the engine (docs/meialua-ideas-design.md §9.4):
 * the time-limit clock, ½ VP as text, and tournament points. No DOM.
 */

/** What is left on a tournament table's clock, and whether it runs. */
export interface TimeLeft {
  ms: number;
  /** False while paused: a seat is dropped (§9.4.4). */
  running: boolean;
}

/**
 * The time a tournament game has USED, which can pause.
 *
 * Kept as used time, not as a deadline, so a save can carry it and a
 * paused clock needs no arithmetic on resume. It runs from construction.
 */
export class TimeLimitClock {
  private banked: number;
  private since: number | null;

  constructor(usedMs = 0, now = Date.now()) {
    this.banked = Math.max(0, usedMs);
    this.since = now;
  }

  get running(): boolean {
    return this.since !== null;
  }

  used(now = Date.now()): number {
    return this.banked + (this.since === null ? 0 : Math.max(0, now - this.since));
  }

  pause(now = Date.now()): void {
    if (this.since === null) return;
    this.banked = this.used(now);
    this.since = null;
  }

  resume(now = Date.now()): void {
    if (this.since === null) this.since = now;
  }
}

/**
 * How a tournament game ended, for the end screen (§9.4.6): on time, by
 * an agreed draw, or neither; and each seat's tournament points, or null
 * at a table size VEKN doesn't score.
 */
export function tournamentEnding(state: {
  seats: ReadonlyArray<{ id: string; victoryPoints: number }>;
  eventLog: ReadonlyArray<{ type: string }>;
}): { ending: "time" | "draw" | null; points: Record<string, number> | null } {
  const ending = state.eventLog.some((e) => e.type === "DrawAgreed")
    ? "draw"
    : state.eventLog.some((e) => e.type === "TimeCalled")
      ? "time"
      : null;
  const tp = tournamentPoints(state.seats.map((s) => s.victoryPoints));
  return {
    ending,
    points: tp ? Object.fromEntries(state.seats.map((s, i) => [s.id, tp[i]!])) : null,
  };
}

// --- Draw by agreement (VEKN 3.6, §9.4.5) ---------------------------------

/** How long the table has to answer a draw offer. */
export const DRAW_ASK_MS = 30_000;

/** One open offer: who made it, who is asked, and the answers so far. */
export interface DrawOffer {
  id: number;
  from: string;
  asked: string[];
  answers: Record<string, boolean>;
  expiresAt: number;
}

export type DrawOutcome = "agreed" | "refused" | "expired";

export function openDraw(
  id: number,
  from: string,
  asked: readonly string[],
  now: number,
  ms: number = DRAW_ASK_MS,
): DrawOffer {
  return { id, from, asked: [...asked], answers: {}, expiresAt: now + ms };
}

/** An answer from a seat that was asked and hasn't answered; any other
 *  changes nothing. */
export function answerDraw(offer: DrawOffer, seat: string, accept: boolean): DrawOffer {
  if (!offer.asked.includes(seat) || seat in offer.answers) return offer;
  return { ...offer, answers: { ...offer.answers, [seat]: accept } };
}

/**
 * Where the offer stands. SILENCE REFUSES, unlike a rewind request: a
 * draw needs every player's agreement (VEKN 3.6), and nobody agrees by
 * looking away. One refusal ends it at once.
 */
export function drawVerdict(offer: DrawOffer, now: number): DrawOutcome | "pending" {
  if (Object.values(offer.answers).some((a) => !a)) return "refused";
  if (offer.asked.every((s) => offer.answers[s] === true)) return "agreed";
  if (now >= offer.expiresAt) return "expired";
  return "pending";
}

/** The log line for how an offer ended. */
export function drawNote(outcome: DrawOutcome, from: string, refusedBy: string | null): string {
  if (outcome === "agreed") return `Everyone agreed to ${from}'s offer of a draw.`;
  if (outcome === "refused") return `${refusedBy ?? "A player"} refused ${from}'s offer of a draw.`;
  return `Not everyone answered in time, so ${from}'s offer of a draw lapsed.`;
}

/**
 * The seats a draw offer asks, or null when no draw can be offered:
 * tournament rules off, the game over, the offerer not still in, or a
 * seat still in that a person doesn't play. A bot plays to win (VEKN
 * 4.8), so a bot never agrees, and a table with one has no draw.
 */
export function drawAsks(
  seats: ReadonlyArray<{ id: string; ousted: boolean }>,
  from: string,
  opts: { tournament: boolean; over: boolean; isPerson: (seat: string) => boolean },
): string[] | null {
  if (!opts.tournament || opts.over) return null;
  const inGame = seats.filter((s) => !s.ousted).map((s) => s.id);
  if (!inGame.includes(from) || inGame.length < 2) return null;
  if (!inGame.every(opts.isPerson)) return null;
  return inGame.filter((s) => s !== from);
}

/** A draw offer as one client's table shows it. */
export interface DrawView {
  from: string;
  /** This client's own offer. */
  mine: boolean;
  /** This client was asked and hasn't answered. */
  canAnswer: boolean;
  /** This client's answer, or null. */
  answered: boolean | null;
  waiting: number;
  expiresAt: number;
}

/** Wire data, checked: what a sync says is left, or null. */
export function timeLeftOf(raw: unknown): TimeLeft | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { ms, running } = raw as { ms?: unknown; running?: unknown };
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  return { ms, running: running === true };
}

/** "1:59:30", or "4:59" under an hour: the clock on the table header. */
export function clockFace(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** Victory points as a table writes them: 1½, ½, 2. */
export function vpText(vp: number): string {
  const whole = Math.floor(vp);
  if (vp === whole) return String(vp);
  return whole === 0 ? "½" : `${whole}½`;
}

/**
 * Tournament points (VEKN 3.7.3), in the order of `vps`: 60, 48, 36, 24
 * and 12 by VP at a five-player table; at four players the third place is
 * a "table bye", so 60, 48, 24, 12. Players tied on VP share the average
 * of the places they take. Null at any other table size, which the rules
 * don't score.
 */
export function tournamentPoints(vps: readonly number[]): number[] | null {
  const places =
    vps.length === 5 ? [60, 48, 36, 24, 12] : vps.length === 4 ? [60, 48, 24, 12] : null;
  if (!places) return null;
  const order = vps.map((vp, i) => ({ vp, i })).sort((a, b) => b.vp - a.vp);
  const out = new Array<number>(vps.length).fill(0);
  for (let k = 0; k < order.length; ) {
    let end = k;
    while (end + 1 < order.length && order[end + 1]!.vp === order[k]!.vp) end++;
    const shared = places.slice(k, end + 1);
    const each = shared.reduce((a, b) => a + b, 0) / shared.length;
    for (let j = k; j <= end; j++) out[order[j]!.i] = each;
    k = end + 1;
  }
  return out;
}
