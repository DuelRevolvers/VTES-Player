/**
 * WHY A BOT CHOSE WHAT IT DID, in words the whole table may read
 * (docs/meialua-ideas-design.md §7.1).
 *
 * Two promises, and the second is the harder one:
 *
 *  1. **The reason is true.** It names the factor the score was really
 *     made of. The scorers in `heuristic.ts` report each part of a score
 *     through a `Trace` as they add it, and a sentence is written only for
 *     a part that clearly outweighs all the others put together.
 *  2. **Neither the line nor its absence says anything hidden.** Everything
 *     here is worked out from what a SPECTATOR sees: `publicOf` blanks the
 *     bot's own hand, deck list and uncontrolled region, and `publicOptions`
 *     drops every option that could exist because of a hidden card. So
 *     whether a line appears, and what it says, is a function of the public
 *     table and the public choice, and nothing else. A runner-up the bot
 *     holds in hand changes neither.
 *
 * No line for: a pass, a card played, an ability, combat, influence, a
 * discard, an answered question. Those either turn on hidden cards or say
 * by themselves that the bot had something to think about.
 */

import type { PlayerView } from "../engine/agent.ts";
import type { DecisionPoint, LegalOption } from "../engine/options.ts";
import type { PermanentInPlay, SeatId } from "../engine/state.ts";
import { relationTo } from "./seats.ts";

/** How far ahead the choice must be, as a share of the larger score. */
export const REASON_MARGIN = 0.25;

/** One part of a score, named for the public fact it was read from. */
export type Factor =
  /** A bleed at the prey: whose pool, for how much, and whether it is all
   *  the pool they have. */
  | { kind: "bleed"; seat: SeatId; amount: number; last: boolean }
  /** Blocking a bleed aimed at this seat. */
  | { kind: "stopBleed"; amount: number; last: boolean }
  /** Blocking an action whose success calls a referendum. */
  | { kind: "stopReferendum" }
  | { kind: "stopDiablerie" }
  /** A referendum moving pool to (`gains`) or from a seat. No amount: the
   *  declared one can be a floor (`PlayerView.referendum.perSeat`), and its
   *  sign is exact. */
  | { kind: "pool"; seat: SeatId; gains: boolean; last: boolean }
  /** Trading places leaves this seat a prey with less pool. */
  | { kind: "weakerPrey" }
  /** A blood hunt's target, and whether it is this seat's vampire. */
  | { kind: "bloodHunt"; name: string; mine: boolean }
  /** Nothing priceable in the referendum: whose it is decided. */
  | { kind: "ownReferendum" }
  | { kind: "rivalReferendum"; caller: SeatId }
  /** A part of the score with no sentence. It still counts against the
   *  others, so a choice it mostly decided is not explained. */
  | { kind: "other" };

/** Told each part of a score as it is added. */
export type Trace = (factor: Factor, worth: number) => void;

/**
 * The view as a SPECTATOR has it: no hand, no known cards, no deck list,
 * no uncontrolled vampire, no face-down store. `viewFor` for a seat nobody
 * holds gives the same thing (pinned by a test); this makes it out of the
 * view an agent is handed, since an agent never holds the state.
 */
export function publicOf(view: PlayerView): PlayerView {
  const store = (p: PermanentInPlay): PermanentInPlay =>
    !p.stored || p.storedFaceUp ? p : { ...p, stored: p.stored.map((c) => ({ ...c, name: "" })) };
  return {
    ...view,
    seats: view.seats.map(({ deckList: _private, ...s }) => ({
      ...s,
      hand: { count: Array.isArray(s.hand) ? s.hand.length : s.hand.count, known: [] },
      uncontrolled: s.uncontrolled.map((u) => ({ card: null, counters: u.counters })),
      minions: s.minions.map((m) => ({ ...m, attached: m.attached.map(store) })),
      permanents: s.permanents.map(store),
    })),
  };
}

/**
 * The options every seat could have worked out for itself. A WHITELIST, so
 * a new kind of option is left out until somebody decides it is public.
 *
 * Left out: cards in hand, a vote bought with a card from hand (`card:`),
 * and abilities, which can ask for one. `decided` is stripped because the
 * engine counts unseen decks to answer it.
 */
export function publicOptions(options: LegalOption[]): LegalOption[] {
  const out: LegalOption[] = [];
  for (const o of options) {
    switch (o.kind) {
      case "pass":
      case "endMinionPhase":
      case "takeAction":
      case "declareBlock":
      case "chooseTerms":
        out.push(o);
        break;
      case "castVote": {
        if (o.source.startsWith("card:")) break;
        const { decided: _unseen, ...rest } = o;
        out.push(rest);
        break;
      }
      default:
        break;
    }
  }
  return out;
}

/**
 * What an option SAYS, so that two ways of doing the same thing are one
 * answer: bleeding with either of two vampires is "bleed", and the margin
 * is measured against the best different answer.
 */
function answerOf(o: LegalOption): string {
  switch (o.kind) {
    case "takeAction":
      return o.action;
    case "declareBlock":
      return "block";
    case "castVote":
      return o.inFavor ? "for" : "against";
    case "chooseTerms":
      return o.perSeat ? `terms:${JSON.stringify(Object.entries(o.perSeat).sort())}` : o.id;
    default:
      return "none";
  }
}

/** Is `best` ahead of `next` by the margin? Measured against the larger of
 *  the two sizes, so zero and negative scores need no special case. */
export function isClear(best: number, next: number): boolean {
  if (!Number.isFinite(best)) return false;
  if (next === -Infinity) return true;
  return best > next && best - next >= REASON_MARGIN * Math.max(Math.abs(best), Math.abs(next));
}

/** The one part of a score that outweighs all the rest together, by the
 *  same margin, or null. */
export function decidingFactor(parts: Array<{ factor: Factor; worth: number }>): Factor | null {
  let top: { factor: Factor; worth: number } | null = null;
  let total = 0;
  for (const p of parts) {
    total += Math.abs(p.worth);
    if (!top || p.worth > top.worth) top = p;
  }
  return top && top.worth > 0 && isClear(top.worth, total - top.worth) ? top.factor : null;
}

/**
 * The reason for `chosen`, or null when there is none to give.
 *
 * `score` is the policy's own scorer. It is run again here over the public
 * view, so the numbers compared are ones no hidden card went into.
 */
export function reasonFor(
  chosen: LegalOption,
  dp: DecisionPoint,
  options: LegalOption[],
  view: PlayerView,
  score: (o: LegalOption, dp: DecisionPoint, view: PlayerView, trace?: Trace) => number,
): string | null {
  const answer = answerOf(chosen);
  if (answer === "none") return null;
  const field = publicOptions(options);
  const pick = field.find((o) => o.id === chosen.id);
  if (!pick) return null;
  const seen = publicOf(view);
  // Built field by field: `unplayable` names the cards in this seat's hand.
  const asked: DecisionPoint = { seq: dp.seq, seat: dp.seat, window: dp.window, options: field };

  // THE NEXT DIFFERENT ANSWER. With none there was no choice to explain (a
  // vampire that must hunt).
  const others = field.filter((o) => answerOf(o) !== answer);
  if (others.length === 0) return null;
  const parts: Array<{ factor: Factor; worth: number }> = [];
  const best = score(pick, asked, seen, (factor, worth) => parts.push({ factor, worth }));
  const next = Math.max(...others.map((o) => score(o, asked, seen)));
  if (!isClear(best, next)) return null;

  const factor = decidingFactor(parts);
  return factor ? sentence(factor, pick, seen) : null;
}

/** "Bea, its prey": the relation the score turned on, said beside the
 *  name. */
function who(view: PlayerView, seat: SeatId): string {
  switch (relationTo(view, view.you, seat)) {
    case "me":
      return `${seat} itself`;
    case "prey":
      return `${seat}, its prey`;
    case "predator":
      return `${seat}, its predator`;
    case "cross":
      return seat;
  }
}

function movesPool(view: PlayerView, f: Extract<Factor, { kind: "pool" }>): string {
  if (f.gains) return `give pool to ${who(view, f.seat)}`;
  return `take ${f.last ? "the last " : ""}pool from ${who(view, f.seat)}`;
}

/** The fixed templates. Total over the pairs that can't occur: null. */
function sentence(f: Factor, o: LegalOption, view: PlayerView): string | null {
  if (o.kind === "takeAction") {
    if (f.kind !== "bleed") return null;
    return (
      `Bleeds ${who(view, f.seat)}, for ${f.amount}` +
      (f.last ? ": enough to take their last pool." : ".")
    );
  }
  if (o.kind === "declareBlock") {
    // Not WHICH minion blocks: the reason is for blocking at all, and the
    // event above the line names the blocker.
    switch (f.kind) {
      case "stopBleed":
        return f.last
          ? `Tries to block: the bleed for ${f.amount} would take ${view.you}'s last pool.`
          : `Tries to block: the bleed would take ${f.amount} pool from ${view.you}.`;
      case "stopReferendum":
        return view.action?.cardName
          ? `Tries to block: ${view.action.cardName} would call a referendum.`
          : null;
      case "stopDiablerie":
        return "Tries to block: the action is a diablerie.";
      default:
        return null;
    }
  }
  const ref = view.referendum;
  if (!ref) return null;
  if (o.kind === "chooseTerms") {
    if (f.kind === "pool") return `Sets the terms of ${ref.cardName} to ${movesPool(view, f)}.`;
    if (f.kind === "weakerPrey") {
      return `Sets the terms of ${ref.cardName} to get a prey with less pool.`;
    }
    return null;
  }
  if (o.kind === "castVote") {
    const way = `Votes ${o.inFavor ? "for" : "against"}`;
    switch (f.kind) {
      case "pool":
        return `${way} ${ref.cardName}: it would ${movesPool(view, f)}.`;
      case "weakerPrey":
        return `${way} ${ref.cardName}: it would give ${view.you} a prey with less pool.`;
      case "bloodHunt":
        return `${way} the blood hunt on ${f.name}, ${f.mine ? "its own vampire" : "another player's vampire"}.`;
      case "ownReferendum":
        return `${way} ${ref.cardName}, its own referendum.`;
      case "rivalReferendum":
        return `${way} ${ref.cardName}, which ${f.caller} called.`;
      default:
        return null;
    }
  }
  return null;
}
