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
 * by themselves that the bot had something to think about. The one question
 * that does get a line is a contested card, which is all face up.
 *
 * A bot that looks ahead has a second kind of reason: what the move gained
 * on the table it led to. `lookaheadReasonFor` holds it to both promises.
 * `guardReasonFor` does the same for a minion phase that ended early to keep
 * a blocker back.
 */

import type { PlayerView } from "../engine/agent.ts";
import type { DecisionPoint, LegalOption } from "../engine/options.ts";
import type { PermanentInPlay, SeatId } from "../engine/state.ts";
import { breaksGuard } from "./guard.ts";
import { predatorOf, relationTo } from "./seats.ts";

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
  /** Paying to keep a contested card, or yielding it because the payment is
   *  this seat's last pool. Only a lookahead gives these. */
  | { kind: "keepContested" }
  | { kind: "lastPoolToContest" }
  /** A part of the score with no sentence. It still counts against the
   *  others, so a choice it mostly decided is not explained. */
  | { kind: "other" };

/** Told each part of a score as it is added. */
export type Trace = (factor: Factor, worth: number) => void;

/** The policy's own scorer, `HeuristicAgent.score`. */
export type Scorer = (o: LegalOption, dp: DecisionPoint, view: PlayerView, trace?: Trace) => number;

/** The parts of what a searched position is worth, by the name of their
 *  weight (`SearchWeights`, src/ai/search.ts). */
export type ValueTerm =
  | "victoryPoints"
  | "pool"
  | "preyPool"
  | "predatorPool"
  | "board"
  | "uncontrolled"
  | "contested"
  | "contestedTitle"
  | "inPlay"
  | "blood"
  | "hand"
  | "ousted";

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
 * engine counts unseen decks to answer it, and `sectGain` because it counts
 * cards in the hand.
 */
export function publicOptions(options: LegalOption[]): LegalOption[] {
  const out: LegalOption[] = [];
  for (const o of options) {
    switch (o.kind) {
      case "pass":
      case "endMinionPhase":
      case "declareBlock":
      case "chooseTerms":
        out.push(o);
        break;
      case "takeAction": {
        const { sectGain: _hand, ...rest } = o;
        out.push(rest);
        break;
      }
      case "castVote": {
        if (o.source.startsWith("card:")) break;
        const { decided: _unseen, ...rest } = o;
        out.push(rest);
        break;
      }
      case "answerChoice":
        if (contestAnswer(o) !== null) out.push(o);
        break;
      default:
        break;
    }
  }
  return out;
}

/** The answer to "pay to keep contesting, or yield?" (p. 17), or null for
 *  any other question. The engine asks it itself, under no card's name. */
function contestAnswer(o: LegalOption): string | null {
  return o.kind === "answerChoice" && o.id.startsWith("choice:contest:")
    ? (o.params["answer"] ?? null)
    : null;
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
    case "answerChoice":
      return contestAnswer(o) ?? "none";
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

/** A choice as the table could have been asked it, or null when it isn't
 *  one the table can follow. */
function publicQuestion(
  chosen: LegalOption,
  dp: DecisionPoint,
  options: LegalOption[],
  view: PlayerView,
): { pick: LegalOption; others: LegalOption[]; asked: DecisionPoint; seen: PlayerView } | null {
  const answer = answerOf(chosen);
  if (answer === "none") return null;
  const field = publicOptions(options);
  const pick = field.find((o) => o.id === chosen.id);
  if (!pick) return null;
  // Built field by field: `unplayable` names the cards in this seat's hand.
  const asked: DecisionPoint = { seq: dp.seq, seat: dp.seat, window: dp.window, options: field };

  // THE NEXT DIFFERENT ANSWER. With none there was no choice to explain (a
  // vampire that must hunt).
  const others = field.filter((o) => answerOf(o) !== answer);
  return others.length === 0 ? null : { pick, others, asked, seen: publicOf(view) };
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
  score: Scorer,
): string | null {
  const q = publicQuestion(chosen, dp, options, view);
  if (!q) return null;
  const { pick, others, asked, seen } = q;
  const parts: Array<{ factor: Factor; worth: number }> = [];
  const best = score(pick, asked, seen, (factor, worth) => parts.push({ factor, worth }));
  const next = Math.max(...others.map((o) => score(o, asked, seen)));
  if (!isClear(best, next)) return null;

  const factor = decidingFactor(parts);
  return factor ? sentence(factor, pick, seen) : null;
}

/** How many other answers a lookahead reason is measured against, most
 *  promising first. Each one costs a simulation. */
const RIVAL_ANSWERS = 4;

/**
 * The reason for `chosen` in what it GAINED on the table it led to, or null.
 *
 * `look` simulates an option and says what the position is worth to the seat,
 * part by part, or null when it couldn't. It must play on a copy that shows
 * only public facts; then this line, like its absence, is a function of the
 * public table and the public choice, as in `reasonFor`. The numbers are the
 * search's own formula, the policy's score plus the value after the move, so
 * what is named is what that formula gained over the next best answer.
 *
 * Only facts that the policy's trace already names for this choice get a
 * sentence, and only where they speak FOR it. The rest count as `other`.
 */
export function lookaheadReasonFor(
  chosen: LegalOption,
  dp: DecisionPoint,
  options: LegalOption[],
  view: PlayerView,
  score: Scorer,
  look: (o: LegalOption) => Record<ValueTerm, number> | null,
): string | null {
  const q = publicQuestion(chosen, dp, options, view);
  if (!q) return null;
  const { pick, others, asked, seen } = q;
  const facts: Factor[] = [];
  // A contested TITLE asks the same question under its vampire's id, and gets
  // no line: neither sentence is about one. A contested vampire is not in
  // play, so it is no minion here.
  const title = seen.seats.some((s) => s.minions.some((m) => pick.id.startsWith(`choice:contest:${m.id}:`)));
  const contest = title ? null : contestAnswer(pick);
  if (contest === "pay") facts.push({ kind: "keepContested" });
  if (contest === "yield") facts.push({ kind: "lastPoolToContest" });
  const policy = score(pick, asked, seen, (factor, worth) => {
    if (factor.kind !== "other" && worth > 0) facts.push(factor);
  });
  // Nothing to say whatever the numbers are, so don't simulate for them.
  if (facts.length === 0) return null;

  // One option for each different answer: the policy's favourite.
  const byAnswer = new Map<string, { o: LegalOption; policy: number }>();
  for (const o of others) {
    const s = score(o, asked, seen);
    const held = byAnswer.get(answerOf(o));
    if (!held || s > held.policy) byAnswer.set(answerOf(o), { o, policy: s });
  }
  const rivals = [...byAnswer.values()].sort((a, b) => b.policy - a.policy).slice(0, RIVAL_ANSWERS);

  const worth = (parts: Record<ValueTerm, number>): number =>
    Object.values(parts).reduce((a, b) => a + b, 0);
  const mine = look(pick);
  if (!mine) return null;
  const best = policy + worth(mine);
  let next: { policy: number; parts: Record<ValueTerm, number>; total: number } | null = null;
  for (const r of rivals) {
    const parts = look(r.o);
    // An answer nobody looked at might have been as good.
    if (!parts) return null;
    const total = r.policy + worth(parts);
    if (!next || total > next.total) next = { policy: r.policy, parts, total };
  }
  if (!next || !(best > next.total)) return null;

  // What was gained over that answer, each part under the fact it is about.
  const gained = new Map<Factor, number>();
  const parts: Array<{ factor: Factor; worth: number }> = [
    { factor: { kind: "other" }, worth: policy - next.policy },
  ];
  for (const term of Object.keys(mine) as ValueTerm[]) {
    const gain = mine[term] - next.parts[term];
    const fact = facts.find((f) => accountsFor(f, term, seen));
    if (fact) gained.set(fact, (gained.get(fact) ?? 0) + gain);
    else parts.push({ factor: { kind: "other" }, worth: gain });
  }
  for (const [factor, w] of gained) parts.push({ factor, worth: w });
  const factor = decidingFactor(parts);
  return factor ? sentence(factor, pick, seen) : null;
}

/**
 * The reason for ending the minion phase to keep a blocker back, or null
 * when that isn't why (docs/ai-keep-blocker-design.md §6).
 *
 * It's why when a basic action that the guard refuses beats ending the phase
 * by the bot's own formula: `ordinary`, the policy's score without the guard,
 * plus `look` for a bot that looks ahead, which must play on a copy that
 * shows only public facts. An action card, or an action that a card in play
 * grants, is never the refused action here, so a bot that holds back only a
 * card says nothing: a line would tell the table what is in its hand.
 */
export function guardReasonFor(
  chosen: LegalOption,
  dp: DecisionPoint,
  options: LegalOption[],
  view: PlayerView,
  ordinary: (o: LegalOption, dp: DecisionPoint, view: PlayerView) => number,
  look: (o: LegalOption) => number | null = () => 0,
): string | null {
  if (chosen.kind !== "endMinionPhase" || view.predatorBleeds === undefined) return null;
  const field = publicOptions(options);
  const seen = publicOf(view);
  const asked: DecisionPoint = { seq: dp.seq, seat: dp.seat, window: dp.window, options: field };
  const refused = field
    .filter((o) => breaksGuard(o, asked, seen))
    .map((o) => ({ o, policy: ordinary(o, asked, seen) }))
    .sort((a, b) => b.policy - a.policy)
    .slice(0, RIVAL_ANSWERS);
  const predator = predatorOf(view, view.you);
  if (refused.length === 0 || predator === null) return null;
  const ended = look(chosen);
  if (ended === null) return null;
  const end = ordinary(chosen, asked, seen) + ended;
  const wanted = refused.some(({ o, policy }) => {
    const after = look(o);
    return after !== null && policy + after > end;
  });
  return wanted ? `Keeps a blocker back: ${who(view, predator)}, could take ${view.you}'s last pool.` : null;
}

/** Is this part of a position's worth what the fact is about? */
function accountsFor(f: Factor, term: ValueTerm, view: PlayerView): boolean {
  const relation =
    f.kind === "bleed" || f.kind === "pool" ? relationTo(view, view.you, f.seat) : null;
  switch (term) {
    case "pool":
      return f.kind === "stopBleed" || relation === "me";
    case "preyPool":
      return relation === "prey";
    case "predatorPool":
      return relation === "predator";
    case "victoryPoints":
      return (f.kind === "bleed" || f.kind === "pool") && f.last && relation === "prey";
    case "ousted":
      return f.kind === "lastPoolToContest" || (f.kind === "stopBleed" && f.last);
    case "contested":
      return f.kind === "keepContested";
    default:
      return false;
  }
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
  if (o.kind === "answerChoice") {
    // The event above the line names the card.
    if (f.kind === "keepContested") {
      // Yielding the last copy to a Political Seizure hands the card over.
      return o.params["seizedBy"] !== undefined
        ? "Pays to keep the contested card, which yielding would give up."
        : "Pays to keep the contested card, which yielding would burn.";
    }
    if (f.kind === "lastPoolToContest") {
      return `Yields the contested card: paying would take ${view.you}'s last pool.`;
    }
    return null;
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
