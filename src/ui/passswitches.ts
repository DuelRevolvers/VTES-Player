/**
 * Standing auto-pass switches (docs/meialua-ideas-design.md §4.4).
 *
 * Three switches a player turns on for THEIR OWN seat, beside the lone-pass
 * toggle, each off by default:
 *
 *  - **Don't ask me to block undirected actions** — a block option on an
 *    action not directed at this seat (p. 25; glossary p. 42) is one the
 *    player has already declined. A directed action still asks.
 *  - **Only these minions block** — a block option for any other minion is
 *    declined.
 *  - **Don't wait on these cards** — a hand play of a marked card (by the
 *    option's `card`, its instance id) is declined.
 *
 * A decision is passed for the seat only when EVERY non-`pass` option is
 * one some switch that is on declines, at least one such option is there,
 * and the engine offers a `pass`. The answer is that `pass` — the engine's
 * own, never an invented one — so the command log, replays and saves are
 * exactly what a click would have made (docs/pass-timeout-design.md §0).
 *
 * A FOURTH switch sits beside them but is not one of them
 * (docs/meialua-ideas-design.md §4.8): **End my phase when there's nothing
 * to do**. It answers a question with ONE option, `end`, on the seat's OWN
 * turn (`loneEnd`), where the three above never act on it. The master and
 * influence phases end with a lone `pass`, which the lone-pass toggle already
 * answers on any turn.
 *
 * PURE: the transport asks it with the state and decision it already has.
 */

import type {
  CardInstanceId,
  DecisionPoint,
  GameState,
  LegalOption,
  MinionId,
  SeatId,
} from "../engine/index.ts";
import { actionDirectedAt } from "../engine/index.ts";

export interface PassSwitches {
  /** Don't ask me to block undirected actions. */
  undirected: boolean;
  /** Only these minions block; null is off. An EMPTY list with the switch
   *  on means none of them does. */
  onlyBlockers: MinionId[] | null;
  /** Don't wait on these hand cards (instance ids). Empty is off. */
  skipCards: CardInstanceId[];
  /** End my phase when there's nothing to do (§4.8): on the seat's own turn,
   *  answer a minion phase whose only option is `end`. */
  endPhase: boolean;
}

export const NO_PASS_SWITCHES: PassSwitches = Object.freeze({
  undirected: false,
  onlyBlockers: null,
  skipCards: [],
  endPhase: false,
}) as PassSwitches;

/** Whether any of the three PASS switches (§4.4) is on. `endPhase` is not
 *  one of them: it never passes anything, and `switchedPass` must not run
 *  on its account. */
export function anySwitchOn(sw: PassSwitches): boolean {
  return sw.undirected || sw.onlyBlockers !== null || sw.skipCards.length > 0;
}

/**
 * The `end` to take for this seat under "End my phase when there's nothing
 * to do" (§4.8), or null when the seat must be asked.
 *
 * ONE OPTION, AND IT IS `end`. A minion phase that offers anything else, or
 * `end` beside anything else, is a real choice. A mandatory hunt or bleed
 * (p. 19) is a minion phase with no `end` at all, which the engine
 * withholds, so a lone option of any other kind is never taken here: this
 * reads the option's KIND, never `options[0]`'s id.
 *
 * The caller owns the turn test (`onOwnTurn`): this switch acts on the
 * seat's own turn and nowhere else, which is the opposite of the three
 * pass switches.
 */
export function loneEnd(dp: DecisionPoint, sw: PassSwitches): LegalOption | null {
  if (!sw.endPhase) return null;
  if (dp.window !== "turn.minion" || dp.options.length !== 1) return null;
  const only = dp.options[0]!;
  return only.kind === "endMinionPhase" ? only : null;
}

/**
 * Is the block question on the table about an action directed at `seat`?
 * Block options come only from the action frame on top, at step A
 * (`blockOptions` in the engine). Anything else answers TRUE — the
 * conservative side: a question this cannot read is asked.
 */
function blockQuestionDirectedAt(state: GameState, seat: SeatId): boolean {
  const top = state.frames.at(-1);
  if (!top || top.kind !== "action") return true;
  return actionDirectedAt(top, seat);
}

/** Does a switch that is on decline this option? */
function declined(o: LegalOption, sw: PassSwitches, state: GameState, seat: SeatId): boolean {
  if (o.kind === "declareBlock") {
    if (sw.undirected && !blockQuestionDirectedAt(state, seat)) return true;
    if (sw.onlyBlockers !== null && !sw.onlyBlockers.includes(o.minion)) return true;
    return false;
  }
  if (o.kind === "playCard") return sw.skipCards.includes(o.card);
  return false;
}

/**
 * The `pass` to take for this seat under its switches, or null when the
 * seat must be asked. Never a lone pass: that question is the lone-pass
 * toggle's, and a switch must not turn it on by the back door.
 */
export function switchedPass(
  dp: DecisionPoint,
  state: GameState,
  sw: PassSwitches,
): LegalOption | null {
  if (!anySwitchOn(sw)) return null;
  const pass = dp.options.find((o) => o.kind === "pass");
  if (!pass) return null;
  const others = dp.options.filter((o) => o.kind !== "pass");
  if (others.length === 0) return null;
  return others.every((o) => declined(o, sw, state, dp.seat)) ? pass : null;
}

/**
 * Switches for `seat`, checked against the REAL state: booleans must be
 * booleans, a blocker must be a minion that seat controls, and a card must
 * be in that seat's hand. A malformed shape is refused whole (null); an id
 * that names nothing of the seat's is dropped on its own.
 *
 * `endPhase` (§4.8) arrived after the rest, so a message from a guest on an
 * older version has NO such field: ABSENT reads as off and the rest of the
 * message still applies. A field that is present must be a boolean, and
 * anything else refuses the whole message as `undirected` does.
 *
 * `real` maps an id as the sender knows it to the real one (a guest's
 * stand-in ids, `AliasBook.real`); the identity for the host's own screen.
 */
export function cleanPassSwitches(
  raw: unknown,
  state: GameState,
  seat: SeatId,
  real: (id: string) => string | undefined = (id) => id,
): PassSwitches | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r["undirected"] !== "boolean") return null;
  const blockers = r["onlyBlockers"];
  if (blockers !== null && !Array.isArray(blockers)) return null;
  const cards = r["skipCards"];
  if (!Array.isArray(cards)) return null;
  const endPhase = r["endPhase"];
  if (endPhase !== undefined && typeof endPhase !== "boolean") return null;
  const s = state.seats.find((x) => x.id === seat);
  if (!s) return null;
  const mine = (ids: unknown[], have: ReadonlySet<string>): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (typeof id !== "string") continue;
      const r2 = real(id);
      if (r2 !== undefined && have.has(r2) && !out.includes(r2)) out.push(r2);
    }
    return out;
  };
  return {
    undirected: r["undirected"],
    onlyBlockers:
      blockers === null
        ? null
        : mine(blockers as unknown[], new Set(s.minions.filter((m) => m.controller === seat).map((m) => m.id))),
    skipCards: mine(cards, new Set(s.hand.map((c) => c.id))),
    endPhase: endPhase === true,
  };
}
