/**
 * A bot keeps a blocker back when its predator's bleeds could oust it
 * (docs/ai-keep-blocker-design.md).
 *
 * Acting locks a minion (p. 18), and so does blocking (p. 27). A locked
 * minion can't block, and the predator's turn comes before the bot's next
 * unlock phase. So an option that locks a minion, or spends pool, can be the
 * one that lets the predator oust the bot.
 *
 * Both bots ask this module, so they can't drift apart. No weight, style, or
 * difficulty is read here. Everything that is read is face up.
 */

import type { PlayerView } from "../engine/agent.ts";
import type { DecisionPoint, LegalOption } from "../engine/options.ts";
import type { MinionId, MinionState, SeatId } from "../engine/state.ts";
import { isReady } from "../engine/state.ts";
import { effectiveTitle } from "../engine/titles.ts";
import { predatorOf, preyOf } from "./seats.ts";

/**
 * THE GUARD: the fewest blockers that keep a seat on `pool` alive, when each
 * one stops the biggest bleed left. Null when `have` blockers aren't enough.
 */
export function guardNeeded(bleeds: readonly number[], pool: number, have: number): number | null {
  const biggestFirst = [...bleeds].sort((a, b) => b - a);
  let through = biggestFirst.reduce((n, b) => n + b, 0);
  for (let k = 0; k <= have; k++) {
    if (through < pool) return k;
    through -= biggestFirst[k] ?? 0;
  }
  return null;
}

/** The predator's bleeds that are coming, and who could stop them. */
interface Threat {
  predator: SeatId;
  pool: number;
  bleeds: number[];
  /** This seat's possible blockers. */
  blockers: MinionId[];
}

/**
 * The bleeds in `view.predatorBleeds`, less the one that `bleeding` is making
 * now, against the blockers there are. Without `bleeding`, that's the
 * predator's next turn.
 *
 * Null when there are none, and when only two players are left. The rule is
 * off then: both bots would hold back, and the game would stall (§4).
 */
function threatTo(view: PlayerView, bleeding?: MinionId): Threat | null {
  const coming = view.predatorBleeds?.filter((b) => b.minion !== bleeding) ?? [];
  if (coming.length === 0 || view.seats.filter((s) => !s.ousted).length < 3) return null;
  const predator = predatorOf(view, view.you);
  const me = view.seats.find((s) => s.id === view.you);
  if (predator === null || !me) return null;
  const bleeders = (view.seats.find((s) => s.id === predator)?.minions ?? []).filter((m) =>
    coming.some((b) => b.minion === m.id),
  );
  // One on loan until the end of the turn goes home before that next turn.
  const goesHome = (m: MinionState): boolean =>
    bleeding === undefined &&
    m.controlRevertsTo !== undefined &&
    (m.controlRevertsAt ?? "endOfTurn") === "endOfTurn";
  return {
    predator,
    pool: me.pool,
    bleeds: coming.map((b) => b.amount),
    blockers: me.minions
      .filter((m) => isReady(m) && !m.locked && !goesHome(m) && canBlockOne(m, predator, bleeders))
      .map((m) => m.id),
  };
}

/** Is there one of those bleeds that no card on `m` bars it from blocking?
 *  The bars are the blocker's own in `mayBlock`, for a bleed at its
 *  controller. */
function canBlockOne(m: MinionState, predator: SeatId, bleeders: MinionState[]): boolean {
  const barred = m.attached.some(
    (p) =>
      p.statics.cannotBlock ||
      p.statics.blocksOnlyForSelf ||
      (p.statics.cannotBlockControllersMinions && p.controller === predator),
  );
  if (barred) return false;
  return bleeders.some((b) => {
    const title = effectiveTitle(b);
    return !m.attached.some(
      ({ statics: s }) =>
        s.cannotBlockKind === b.kind ||
        (b.clan != null && s.cannotBlockClans?.includes(b.clan)) ||
        (title !== null && s.cannotBlockTitles?.includes(title)) ||
        (s.cannotBlockTitledWhileUntitled && b.kind === "vampire" && title !== null && effectiveTitle(m) === null),
    );
  });
}

/** The threat of the predator's next turn, and the guard against it. */
interface Guard extends Threat {
  /** Null when all the blockers together aren't enough. */
  needed: number | null;
}

/** Worked out once for each view, because every option asks. An agent gets a
 *  new view for each decision, and nothing writes to one. */
const guards = new WeakMap<PlayerView, Guard | null>();

function guardOf(view: PlayerView): Guard | null {
  let guard = guards.get(view);
  if (guard === undefined) {
    const t = threatTo(view);
    guard = t && { ...t, needed: guardNeeded(t.bleeds, t.pool, t.blockers.length) };
    guards.set(view, guard);
  }
  return guard;
}

/** The minion that an option would send on an action, which locks it, or
 *  null. An ability in play (`useAbility`) never announces an action: a
 *  granted action is a `useEntryAction`. */
function actorOf(o: LegalOption): MinionId | null {
  switch (o.kind) {
    case "takeAction":
    case "useEntryAction":
      return o.minion;
    case "playCard":
      return o.announces ? o.minion : null;
    default:
      return null;
  }
}

/** Would this action's bleed, as announced, take the prey's last pool? */
function oustsPrey(o: LegalOption, view: PlayerView): boolean {
  const prey = preyOf(view, view.you);
  const pool = view.seats.find((s) => s.id === prey)?.pool;
  if (pool === undefined) return false;
  if (o.kind === "useEntryAction") return o.bleedAt?.seat === prey && o.bleedAt.amount >= pool;
  return (o.kind === "takeAction" || o.kind === "playCard") && o.bleed !== undefined && o.bleed >= pool;
}

/** Can the minion phase be ended now? Not while an action is mandatory: those
 *  come first (p. 19). Read from the end, where the engine puts the option. */
function canEndPhase(dp: DecisionPoint): boolean {
  for (let i = dp.options.length - 1; i >= 0; i--) {
    if (dp.options[i]!.kind === "endMinionPhase") return true;
  }
  return false;
}

/**
 * DOES THIS OPTION BREAK THE GUARD: could the seat be saved from its
 * predator's bleeds before it, and not after it?
 *
 * No for a seat that all its possible blockers can't save. It plays on as it
 * would without the rule.
 */
export function breaksGuard(o: LegalOption, dp: DecisionPoint, view: PlayerView): boolean {
  const actor = actorOf(o);
  const locks = actor ?? (o.kind === "declareBlock" ? o.minion : null);
  // The three uses of transfers that cost a pool (pp. 36–37).
  const paysPool = o.kind === "transferToVampire" || o.kind === "cryptDraw" || o.kind === "mergeVampires";
  if (locks === null && !paysPool) return false;

  const guard = guardOf(view);
  if (guard === null || guard.needed === null) return false;
  const { bleeds, pool, blockers } = guard;

  // Place 4: transfers. A seat with no minion in play is exempt: hoarding
  // pool behind an empty table is only a slower way to lose.
  if (paysPool) {
    const boardless = view.seats.find((s) => s.id === view.you)?.minions.length === 0;
    return !boardless && guardNeeded(bleeds, pool - 1, blockers.length) === null;
  }

  // Locking this minion changes nothing if it couldn't block anyway, or if
  // the rest are enough.
  if (locks === null || !blockers.includes(locks) || blockers.length - 1 >= guard.needed) return false;

  // Place 1: its own actions.
  if (actor !== null) return !oustsPrey(o, view) && canEndPhase(dp);

  // Place 2: another player's action, before the predator's turn.
  const act = view.action;
  if (!act || act.actingSeat === guard.predator) return false;
  // A bleed at this seat costs pool if it's let through. When the guard
  // couldn't save the seat after that, holding back is no safer.
  const lost = act.kind === "bleed" && act.target === view.you ? (act.bleed ?? 0) : 0;
  return guardNeeded(bleeds, pool - lost, blockers.length) !== null;
}

/** The options that keep the guard, or all of them when none does: a forced
 *  choice still gets made. The same list when the rule isn't triggered. */
export function guardedOptions(options: LegalOption[], dp: DecisionPoint, view: PlayerView): LegalOption[] {
  if (view.predatorBleeds === undefined) return options;
  const kept = options.filter((o) => !breaksGuard(o, dp, view));
  return kept.length === 0 || kept.length === options.length ? options : kept;
}

/**
 * Place 3, on the predator's turn: would this bleed and the ones still to
 * come oust the seat, and would `blocker` stopping this one save it, with the
 * other blockers taking the rest?
 */
export function stopsOustingBleeds(view: PlayerView, blocker: MinionId): boolean {
  const act = view.action;
  if (!act || act.kind !== "bleed" || act.target !== view.you) return false;
  const rest = threatTo(view, act.acting);
  if (!rest || act.actingSeat !== rest.predator) return false;
  const all = rest.bleeds.reduce((n, b) => n + b, act.bleed ?? 0);
  if (all < rest.pool) return false;
  const others = rest.blockers.filter((id) => id !== blocker);
  return guardNeeded(rest.bleeds, rest.pool, others.length) !== null;
}
