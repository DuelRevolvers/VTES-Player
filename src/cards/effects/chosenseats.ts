/**
 * What a chosen Methuselah burns, and why (Empires Fall, Eat the Rich,
 * Neonate Breach, Finding the Path). ONE answer for the referendum's effect
 * and for the selection panel, so what the panel says is what is burned.
 * `perSeat` on the option isn't: it's a floor that leaves the bonuses out.
 * docs/selection-panel-design.md §2
 */

import type { GameState, MinionState, SeatId } from "../../engine/index.ts";
import { capacityOf, effectiveTitle, isFaceDown, isReady } from "../../engine/index.ts";
import type { EffectPrimitive } from "./spec.ts";

export type ChooseSeatsBurn = Extract<EffectPrimitive, { kind: "refChooseSeatsBurn" }>;

export interface ChosenSeatBurn {
  /** What being chosen costs. `everySeatBurns` is apart: everybody pays it. */
  amount: number;
  /** Which vampire makes it more, or that none does. Null where the card
   *  asks about none. */
  reason: string | null;
}

/** "capacity 8 or more", from the bounds that the card prints. */
function capacityWords(bonus: NonNullable<ChooseSeatsBurn["capBonus"]>): string {
  const { atLeast, atMost } = bonus;
  if (atLeast !== undefined && atMost !== undefined) return `capacity ${atLeast} to ${atMost}`;
  return atLeast !== undefined ? `capacity ${atLeast} or more` : `capacity ${atMost} or less`;
}

const nameOf = (m: MinionState): string => (isFaceDown(m) ? "a face-down vampire" : m.name);

/** Read as it's asked: a vampire that goes to torpor before the referendum
 *  passes no longer counts. */
export function chosenSeatBurn(primitive: ChooseSeatsBurn, state: GameState, seatId: SeatId): ChosenSeatBurn {
  const ready = (state.seats.find((s) => s.id === seatId)?.minions ?? []).filter(
    (m) => m.kind === "vampire" && isReady(m),
  );
  let amount = primitive.base;
  const has: string[] = [];
  const lacks: string[] = [];
  const bonus = primitive.capBonus;
  if (bonus) {
    const hit = ready.find(
      (m) =>
        (bonus.atMost === undefined || capacityOf(m) <= bonus.atMost) &&
        (bonus.atLeast === undefined || capacityOf(m) >= bonus.atLeast),
    );
    if (hit) {
      amount += bonus.extra;
      has.push(`Controls ${nameOf(hit)}, capacity ${capacityOf(hit)}`);
    } else lacks.push(`No ready vampire of ${capacityWords(bonus)}`);
  }
  // "…plus 3 additional pool if they control a ready TITLED vampire" (Eat the
  // Rich): `capBonus`'s sibling, a different question about the same ready
  // vampires. docs/in-this-referendum-design.md §3
  const titled = primitive.titledBonus;
  if (titled) {
    const hit = ready.find((m) => effectiveTitle(m) !== null);
    if (hit) {
      amount += titled.extra;
      has.push(`Controls ${nameOf(hit)}, a titled vampire`);
    } else lacks.push("No ready titled vampire");
  }
  return { amount, reason: (has.length > 0 ? has : lacks).join(". ") || null };
}

/** What the card does to whoever is chosen, in plain words, or null where the
 *  card's own text has to say it. */
export function effectOnChosen(primitive: EffectPrimitive): string | null {
  switch (primitive.kind) {
    case "refChooseSeatsBurn": {
      const { base, capBonus, titledBonus, everySeatBurns, othersGain } = primitive;
      const more = [
        ...(capBonus ? [[capBonus.extra, `a ready vampire of ${capacityWords(capBonus)}`] as const] : []),
        ...(titledBonus ? [[titledBonus.extra, "a ready titled vampire"] as const] : []),
      ];
      const burns =
        more.length === 1
          ? `${base} pool, or ${base + more[0]![0]} with ${more[0]![1]}`
          : [`${base} pool`, ...more.map(([n, who]) => `${n} more with ${who}`)].join(", and ");
      return [
        everySeatBurns === undefined
          ? `Each burns ${burns}.`
          : `Every Methuselah burns ${everySeatBurns} pool. Each chosen one also burns ${burns}.`,
        othersGain === undefined ? "" : `Each of the others gains ${othersGain} pool.`,
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "refAllocateBurn":
      return `Each burns 1 pool for each point.${
        primitive.beneficiary ? ` The chosen Methuselah gains ${primitive.beneficiary.gainPool} pool.` : ""
      }`;
    case "refExpelMinions":
      return "They can’t play reaction cards, block, or cast votes or ballots this turn.";
    case "refAshHeapToLibrary":
      return `Each shuffles up to ${primitive.upTo} library cards from their ash heap into their library.`;
    case "refSeatCounters":
      return `Each gets a ${primitive.counter} counter.`;
    default:
      return null;
  }
}
