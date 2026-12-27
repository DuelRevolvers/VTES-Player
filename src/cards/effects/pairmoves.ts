/**
 * "Move blood, equipment and/or retainers between any two ready vampires you
 * control" (Heidelberg Castle, Germany): one use, several moves, each way.
 *
 * The moves are planned one at a time and carried out together, as Nod's are
 * (docs/brujah-camarilla-design.md §10), because the card makes one move of
 * everything. The plan lives in the choice frame's params, never on the board.
 * Each card moves at most once and blood goes at most once each way, so the
 * questions always end. docs/red-list-design.md §8
 */

import type { EngineOps, GameState, HandlerRegistry, MinionId, MinionState, PermanentInPlay } from "../../engine/index.ts";
import { bearerBarsCard, cannotBeEquipped, findMinion, mayTakeEquipment } from "../../engine/index.ts";

/** One answer to "what moves?". `params` say what it does (a bot reads them),
 *  and `plan` is the frame's plan with it added. */
export interface PairMove {
  key: string;
  label: string;
  params: Record<string, string>;
  plan: Record<string, string>;
}

const listOf = (raw: string | undefined): string[] => (raw ?? "").split(",").filter(Boolean);

/** The two vampires of a plan, or null once either has left play. */
function pairOf(state: GameState, plan: Record<string, string>): [MinionState, MinionState] | null {
  const a = findMinion(state, plan["a"] ?? "");
  const b = findMinion(state, plan["b"] ?? "");
  return a && b ? [a, b] : null;
}

/**
 * May `p` go from `from` to `to`, once the cards in `gone` have left `to` and
 * those with the keys in `arriving` have come?
 *
 * "Cannot place a card on a vampire that is prohibited to have it" (Enkidu)
 * [LSJ 19980831]: `mayTakeEquipment` for equipment, the same two questions for
 * a retainer, and Martinelli's Ring for both.
 */
function mayGo(
  registry: HandlerRegistry,
  from: MinionState,
  p: PermanentInPlay,
  to: MinionState,
  gone: readonly string[],
  arriving: readonly string[],
): boolean {
  const h = registry[p.card.name];
  if (bearerBarsCard(to, { clans: h?.requiresClans?.() ?? [], disciplines: h?.requiresDisciplines?.(null) ?? [] })) {
    return false;
  }
  const left: MinionState = { ...to, attached: to.attached.filter((x) => !gone.includes(x.card.id)) };
  if (!p.tags.includes("retainer")) return mayTakeEquipment(registry, from, p, left, arriving);
  const key = h?.exclusiveKey;
  if (key !== undefined && (arriving.includes(key) || left.attached.some((x) => x.tags.includes(key)))) return false;
  return !cannotBeEquipped(left, "retainer");
}

/** Every move that can still be added to the plan, "done" not included. */
export function pairMoves(state: GameState, registry: HandlerRegistry, plan: Record<string, string>): PairMove[] {
  const pair = pairOf(state, plan);
  if (!pair) return [];
  const planned = listOf(plan["cards"]);
  const add = (cards: string[]): Record<string, string> => ({ ...plan, cards: [...planned, ...cards].join(",") });
  const keysFrom = (m: MinionState): string[] =>
    m.attached
      .filter((p) => planned.includes(p.card.id))
      .map((p) => registry[p.card.name]?.exclusiveKey)
      .filter((k): k is string => k !== undefined);
  const out: PairMove[] = [];
  const [a, b] = pair;
  for (const [from, to, way] of [
    [a, b, "ab"],
    [b, a, "ba"],
  ] as const) {
    for (const p of from.attached) {
      if (planned.includes(p.card.id)) continue;
      if (mayGo(registry, from, p, to, planned, keysFrom(from))) {
        out.push({
          key: p.card.id,
          label: `move ${p.card.name} from ${from.name} to ${to.name}`,
          params: { card: p.card.id, from: from.id, to: to.id },
          plan: add([p.card.id]),
        });
        continue;
      }
      // Two cards that a minion can have only one of can still change places,
      // because everything moves at once.
      if (way === "ba") continue;
      const key = registry[p.card.name]?.exclusiveKey;
      if (key === undefined) continue;
      for (const q of to.attached) {
        if (planned.includes(q.card.id) || registry[q.card.name]?.exclusiveKey !== key) continue;
        if (!mayGo(registry, from, p, to, [...planned, q.card.id], keysFrom(from))) continue;
        if (!mayGo(registry, to, q, from, [...planned, p.card.id], keysFrom(to))) continue;
        out.push({
          key: `${p.card.id}:${q.card.id}`,
          label: `swap ${p.card.name} on ${from.name} with ${q.card.name} on ${to.name}`,
          params: { card: p.card.id, swap: q.card.id, from: from.id, to: to.id },
          plan: add([p.card.id, q.card.id]),
        });
      }
    }
    // As much as it has, more than the other can hold included: the rest goes
    // to the blood bank [ANK 20170804].
    if (plan[way] !== undefined) continue;
    for (let n = 1; n <= from.blood; n++) {
      out.push({
        key: `${way}:${n}`,
        label: `move ${n} blood from ${from.name} to ${to.name}`,
        params: { blood: String(n), from: from.id, to: to.id },
        plan: { ...plan, [way]: String(n) },
      });
    }
  }
  return out;
}

/** Does the plan move anything yet? */
export function pairPlanned(plan: Record<string, string>): boolean {
  return listOf(plan["cards"]).length > 0 || plan["ab"] !== undefined || plan["ba"] !== undefined;
}

/** The plan in words, for the answer that carries it out. */
export function pairPlanText(state: GameState, plan: Record<string, string>): string {
  const pair = pairOf(state, plan);
  if (!pair) return "nothing";
  const [a, b] = pair;
  const cards = listOf(plan["cards"]);
  const parts: string[] = [];
  for (const [from, to, n] of [
    [a, b, plan["ab"]],
    [b, a, plan["ba"]],
  ] as const) {
    const what = from.attached.filter((p) => cards.includes(p.card.id)).map((p) => p.card.name);
    if (n !== undefined) what.push(`${n} blood`);
    if (what.length > 0) parts.push(`${what.join(", ")} to ${to.name}`);
  }
  return parts.join("; ");
}

/** Carry out the plan. All the blood leaves before any arrives, so neither
 *  vampire hands over what it is only now getting. */
export function applyPairPlan(ops: EngineOps, plan: Record<string, string>): void {
  const pair = pairOf(ops.state, plan);
  if (!pair) return;
  const [a, b] = pair;
  const cards = listOf(plan["cards"]);
  const moving = ([[a, b], [b, a]] as const).flatMap(([from, to]) =>
    from.attached.filter((p) => cards.includes(p.card.id)).map((p) => ({ p, from: from.id, to: to.id })),
  );
  for (const { p, from, to } of moving) {
    if (p.tags.includes("retainer")) ops.moveAttachment(p.card.id, to);
    else ops.emit({ type: "EquipmentMoved", cardId: p.card.id, from, to });
  }
  const blood: Array<{ from: MinionId; to: MinionId; amount: number }> = [
    { from: a.id, to: b.id, amount: Number(plan["ab"] ?? "0") },
    { from: b.id, to: a.id, amount: Number(plan["ba"] ?? "0") },
  ].filter((x) => x.amount > 0);
  for (const { from, amount } of blood) ops.emit({ type: "BloodBurned", minion: from, amount });
  for (const { to, amount } of blood) ops.emit({ type: "BloodGained", minion: to, amount });
}
