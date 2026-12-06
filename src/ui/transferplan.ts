/**
 * TRANSFER PLANNING (docs/meialua-ideas-design.md §4.2).
 *
 * In your influence phase each vampire with a transfer option gets +1 and
 * −1 buttons. The player plans every transfer, sees the plan, and confirms
 * once.
 *
 * THE PLAN IS UI STATE, NEVER A MOVE. Confirm sends its steps one at a time
 * through `choose()`, each an option id the engine was already offering, so
 * the command log, undo and replays are exactly what clicking each transfer
 * by hand would have made. Undo steps back one transfer, not a whole plan.
 *
 * IT COMPUTES NO RULES. What a transfer costs is the option's own
 * `transfers` field, stated by the engine (legacy cards can change it), and
 * whether a step can still be taken is asked of the decision on screen
 * just before it is sent. A step that has stopped being offered stops the
 * plan there, and says which.
 */

import type { DecisionPoint, GameState, LegalOption } from "../engine/index.ts";

export interface TransferPlan {
  /** The decision the plan was made on. A plan is dropped the moment the
   *  decision on screen is another one. */
  seq: number;
  /** The seat planning. */
  seat: string;
  /** Option ids, in the order they are sent. */
  steps: string[];
}

type TransferOption = Extract<LegalOption, { kind: "transferToVampire" | "transferToPool" }>;

/** One vampire the plan can touch. */
export interface TransferRow {
  minion: string;
  /** Move 1 pool onto it, when offered. */
  add: TransferOption | null;
  /** Take 1 counter back, when offered. */
  take: TransferOption | null;
  /** The planned change in its counters: +1 per add, −1 per take. */
  delta: number;
}

function isTransfer(o: LegalOption): o is TransferOption {
  return o.kind === "transferToVampire" || o.kind === "transferToPool";
}

/** The plan, if it still belongs to this decision; null otherwise. */
export function livePlan(
  plan: TransferPlan | null,
  dp: DecisionPoint | null,
): TransferPlan | null {
  if (!plan || !dp || dp.seq !== plan.seq || dp.seat !== plan.seat) return null;
  return plan;
}

/** Every vampire with a transfer option, and its planned change. Empty
 *  when the decision offers no transfer. */
export function transferRows(
  dp: DecisionPoint | null,
  plan: TransferPlan | null,
): Map<string, TransferRow> {
  const rows = new Map<string, TransferRow>();
  for (const o of dp?.options ?? []) {
    if (!isTransfer(o)) continue;
    const row = rows.get(o.minion) ?? { minion: o.minion, add: null, take: null, delta: 0 };
    if (o.kind === "transferToVampire") row.add = o;
    else row.take = o;
    rows.set(o.minion, row);
  }
  const live = livePlan(plan, dp);
  for (const step of live?.steps ?? []) {
    for (const row of rows.values()) {
      if (row.add?.id === step) row.delta += 1;
      if (row.take?.id === step) row.delta -= 1;
    }
  }
  return rows;
}

/** The transfers the plan uses, from the options' own `transfers`. */
export function planTransfers(plan: TransferPlan | null, dp: DecisionPoint | null): number {
  const live = livePlan(plan, dp);
  if (!live || !dp) return 0;
  const cost = new Map<string, number>();
  for (const o of dp.options) if (isTransfer(o)) cost.set(o.id, o.transfers);
  return live.steps.reduce((n, s) => n + (cost.get(s) ?? 0), 0);
}

/** The transfers left this phase, as the turn frame holds them. A number
 *  read, not a rule computed. */
export function transfersLeft(state: GameState): number {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i];
    if (f?.kind === "turn") return f.transfersLeft;
  }
  return 0;
}

/**
 * Press +1 (`dir` 1) or −1 (`dir` −1) on a vampire.
 *
 * A press first undoes the opposite planned step on the same vampire, so
 * +1 then −1 is no plan rather than a move and a take-back that cost three
 * transfers. Otherwise it adds the step when that vampire offers it and
 * the transfers left cover it. Returns the plan unchanged when the press
 * can do nothing, and null when the plan is empty.
 */
export function nudgePlan(
  plan: TransferPlan | null,
  dp: DecisionPoint | null,
  minion: string,
  dir: 1 | -1,
  left: number,
): TransferPlan | null {
  if (!dp) return null;
  const base = livePlan(plan, dp) ?? { seq: dp.seq, seat: dp.seat, steps: [] };
  const row = transferRows(dp, base).get(minion);
  if (!row) return base.steps.length > 0 ? base : null;
  const undo = dir === 1 ? row.take : row.add;
  const doIt = dir === 1 ? row.add : row.take;
  const steps = [...base.steps];
  const at = undo ? steps.lastIndexOf(undo.id) : -1;
  if (at >= 0) {
    steps.splice(at, 1);
  } else if (doIt && planTransfers(base, dp) + doIt.transfers <= left) {
    steps.push(doIt.id);
  }
  return steps.length > 0 ? { ...base, steps } : null;
}

/** What the +1 and −1 buttons on one vampire show. */
export interface PlanButtons {
  delta: number;
  /** Whether +1 would change the plan. */
  up: boolean;
  /** Whether −1 would change the plan. */
  down: boolean;
}

/** The buttons for every vampire with a transfer option. A button that
 *  would change nothing is drawn disabled, asked of `nudgePlan` itself so
 *  the two cannot disagree. */
export function planButtons(
  plan: TransferPlan | null,
  dp: DecisionPoint | null,
  left: number,
): Map<string, PlanButtons> {
  const live = livePlan(plan, dp);
  const now = live?.steps.join("|") ?? "";
  const changes = (minion: string, dir: 1 | -1): boolean =>
    (nudgePlan(live, dp, minion, dir, left)?.steps.join("|") ?? "") !== now;
  const out = new Map<string, PlanButtons>();
  for (const row of transferRows(dp, live).values()) {
    out.set(row.minion, {
      delta: row.delta,
      up: changes(row.minion, 1),
      down: changes(row.minion, -1),
    });
  }
  return out;
}

/** What `runPlan` needs of a transport: the decision on screen and a way
 *  to answer it. `GameTransport` is one. */
export interface PlanRunner {
  decision(): DecisionPoint | null;
  choose(id: string): Promise<void>;
}

export interface PlanResult {
  /** Steps sent. */
  sent: number;
  /** The step that was no longer offered, or null when all were sent. */
  stopped: string | null;
}

/**
 * Send the plan's steps one at a time. Each is checked against the
 * decision on screen JUST BEFORE it is sent: over a network the decision
 * can move between two sends, and the host would refuse a stale answer
 * anyway. The first step not offered stops the run.
 */
export async function runPlan(
  steps: readonly string[],
  seat: string,
  t: PlanRunner,
): Promise<PlanResult> {
  let sent = 0;
  for (const step of steps) {
    const dp = t.decision();
    if (!dp || dp.seat !== seat || !dp.options.some((o) => o.id === step)) {
      return { sent, stopped: step };
    }
    await t.choose(step);
    sent += 1;
  }
  return { sent, stopped: null };
}
