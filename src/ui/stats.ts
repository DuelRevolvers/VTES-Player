/**
 * End-of-game stats (docs/meialua-ideas-design.md §9.1).
 *
 * Read from the event log ONLY, and only from public events, so a guest's
 * masked log gives the host's numbers. Nothing here asks the engine a rule:
 * each stat counts an event the engine already wrote down.
 *
 * - A BLEED is the one `PoolBurned` the engine marks with `bleedBy` (p. 21).
 *   A bleed for 0 burns nothing, so it is never counted (FAQ p. 46). Major
 *   Boon's payer burns in the target's place, and the bleed is still the
 *   acting seat's ("the bleed is still successful").
 * - PREY OUSTED goes to the ousted seat's PREDATOR, "no matter how or by
 *   whom your prey was ousted" (p. 37). Seats ousted together are one batch
 *   (the engine's `oustBatch` emits their `Ousted` events back to back), and
 *   each one's predator is read before any of them leaves, so a predator
 *   ousted in the same batch still gets the credit.
 * - A WITHDRAWN seat leaves the table but is not ousted, and its predator
 *   gets nothing (p. 38).
 */
import type { GameEvent, GameState, MinionId, SeatId } from "../engine/index.ts";
import { findMinion } from "../engine/index.ts";

export interface SeatStats {
  seat: SeatId;
  /** The most pool one successful bleed burned. */
  biggestBleed: number;
  /** All the pool this seat's successful bleeds burned. */
  poolBled: number;
  /** Prey of this seat that were ousted while it was their predator. */
  preyOusted: number;
  /** Block attempts by this seat's minions that succeeded. */
  blocks: number;
  /** Every vote this seat cast, for or against. */
  votesCast: number;
  referendumsCalled: number;
  referendumsPassed: number;
  diableries: number;
  /** How the seat left the game, or null if it was still in at the end. */
  left: "ousted" | "withdrew" | null;
  /** The turn it left on (the last `TurnBegan` before it), or null. */
  leftOnTurn: number | null;
}

function blank(seat: SeatId): SeatStats {
  return {
    seat,
    biggestBleed: 0,
    poolBled: 0,
    preyOusted: 0,
    blocks: 0,
    votesCast: 0,
    referendumsCalled: 0,
    referendumsPassed: 0,
    diableries: 0,
    left: null,
    leftOnTurn: null,
  };
}

/** How many turns the game ran: the last `TurnBegan`'s number, the same
 *  count `leftOnTurn` uses (§9.2). 0 before the first turn. */
export function turnsPlayed(events: readonly GameEvent[]): number {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.type === "TurnBegan") return e.turnNumber;
  }
  return 0;
}

/** "12 turns · 48 minutes", for the end screen and the share image. */
export function lengthText(turns: number, playedMs: number): string {
  const t = `${turns} ${turns === 1 ? "turn" : "turns"}`;
  const mins = Math.round(playedMs / 60_000);
  if (mins < 1) return `${t} · under a minute`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const minText = (n: number): string => `${n} ${n === 1 ? "minute" : "minutes"}`;
  if (h === 0) return `${t} · ${minText(m)}`;
  const hText = `${h} ${h === 1 ? "hour" : "hours"}`;
  return `${t} · ${m === 0 ? hText : `${hText} ${minText(m)}`}`;
}

/**
 * Each seat's stats, in `seats` order (the table's seating, which is the
 * prey order: a seat's prey is the next seat still in).
 *
 * `state` is a fallback for a minion the log never ties to a seat; the log
 * is read first, so a minion that changed hands is credited to whoever
 * controlled it at the time.
 */
export function statsFrom(
  events: readonly GameEvent[],
  seats: readonly SeatId[],
  state?: GameState,
): SeatStats[] {
  const out = new Map<SeatId, SeatStats>(seats.map((s) => [s, blank(s)]));
  const gone = new Set<SeatId>();
  // Who controls each minion, as the log last said.
  const controller = new Map<MinionId, SeatId>();
  const caller = new Map<string, SeatId>();
  const blockerSeat = new Map<string, SeatId>();
  let turn = 0;
  let batch: SeatId[] = [];

  const at = (seat: SeatId | null | undefined): SeatStats | undefined =>
    seat === null || seat === undefined ? undefined : out.get(seat);
  const seatOf = (minion: MinionId): SeatId | undefined =>
    controller.get(minion) ?? (state ? findMinion(state, minion)?.controller : undefined);
  // The seating as it stood at each event. `seats` is the order the game
  // ENDED in; Dramatic Upheaval can have moved Methuselahs since the start,
  // so the walk begins from the order with every swap undone and replays
  // each one where the log has it (docs/malkavian-design.md §15.5).
  const order = [...seats];
  const swap = (a: SeatId, b: SeatId): void => {
    const i = order.indexOf(a);
    const j = order.indexOf(b);
    if (i < 0 || j < 0) return;
    order[i] = b;
    order[j] = a;
  };
  for (let k = events.length - 1; k >= 0; k--) {
    const ev = events[k]!;
    if (ev.type === "SeatsSwitched") swap(ev.a, ev.b);
  }
  // The predator is the nearest seat to the right still in, as
  // `predatorOf` reads it — but over the seats gone BEFORE this batch.
  const predatorOf = (seat: SeatId): SeatId | undefined => {
    const n = order.length;
    const i = order.indexOf(seat);
    if (i < 0) return undefined;
    for (let k = 1; k < n; k++) {
      const s = order[(i - k + n) % n]!;
      if (!gone.has(s)) return s;
    }
    return undefined;
  };
  const closeBatch = (): void => {
    if (batch.length === 0) return;
    const credited = batch.map(predatorOf);
    credited.forEach((p) => {
      const st = at(p);
      if (st) st.preyOusted += 1;
    });
    for (const v of batch) gone.add(v);
    batch = [];
  };

  for (const ev of events) {
    if (ev.type !== "Ousted") closeBatch();
    switch (ev.type) {
      case "TurnBegan":
        turn = ev.turnNumber;
        break;
      case "SeatsSwitched":
        swap(ev.a, ev.b);
        break;
      case "ActionAnnounced":
        controller.set(ev.acting, ev.seat);
        break;
      case "CardPlayed":
        if (ev.minion) controller.set(ev.minion, ev.seat);
        break;
      case "AllyEnteredPlay":
        controller.set(ev.minion, ev.seat);
        break;
      case "ControlChanged":
        if (ev.target === "minion") controller.set(ev.id, ev.to);
        break;
      case "PoolBurned": {
        if (ev.bleedBy === undefined) break;
        const st = at(ev.bleedBy);
        if (!st) break;
        st.poolBled += ev.amount;
        st.biggestBleed = Math.max(st.biggestBleed, ev.amount);
        break;
      }
      case "BlockDeclared":
        controller.set(ev.blocker, ev.seat);
        blockerSeat.set(`${ev.actionId}|${ev.blocker}`, ev.seat);
        break;
      case "BlockSucceeded": {
        const st = at(blockerSeat.get(`${ev.actionId}|${ev.blocker}`) ?? seatOf(ev.blocker));
        if (st) st.blocks += 1;
        break;
      }
      case "VoteCast": {
        if (ev.minion) controller.set(ev.minion, ev.seat);
        const st = at(ev.seat);
        // A ballot isn't a vote: the votes it wins are the prisci block's.
        if (st && !ev.ballot) st.votesCast += ev.count;
        break;
      }
      case "ReferendumCalled": {
        caller.set(ev.actionId, ev.seat);
        const st = at(ev.seat);
        if (st) st.referendumsCalled += 1;
        break;
      }
      case "ReferendumResolved": {
        if (!ev.passed) break;
        const st = at(caller.get(ev.actionId));
        if (st) st.referendumsPassed += 1;
        break;
      }
      case "DiablerieCommitted": {
        const st = at(seatOf(ev.diablerist));
        if (st) st.diableries += 1;
        break;
      }
      case "Ousted": {
        batch.push(ev.seat);
        const st = at(ev.seat);
        if (st) {
          st.left = "ousted";
          st.leftOnTurn = turn;
        }
        break;
      }
      case "Withdrew": {
        gone.add(ev.seat);
        const st = at(ev.seat);
        if (st) {
          st.left = "withdrew";
          st.leftOnTurn = turn;
        }
        break;
      }
      default:
        break;
    }
  }
  closeBatch();
  return seats.map((s) => out.get(s)!);
}
