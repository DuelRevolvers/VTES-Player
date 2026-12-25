/**
 * WHERE THE GAME IS, as a row of cells a player recognizes
 * (docs/meialua-ideas-design.md §3.1 and §3.12).
 *
 * The phase bar in the header and the step trackers on the stage share one
 * shape, `Tracker`, and one set of styles. Each vocabulary here is a
 * `Record` over the engine's union, so a new phase or step is a compile
 * error until it is named — the `referendumPolarity` precedent.
 *
 * PURE AND DERIVED. Nothing here is stored: a tracker is scoped to a live
 * frame, and a frame ends four different ways, so it is worked out again on
 * every paint. Everything it reads is public — the turn, the phase, the
 * counts the turn frame holds, and the step a frame is at.
 */

import type {
  ActionFrame,
  ActionKind,
  ActionStep,
  CombatFrame,
  CombatStep,
  DecisionPoint,
  Frame,
  GameState,
  ReferendumFrame,
  SeatId,
  TurnPhase,
} from "../engine/index.ts";
import { actionTargets } from "../engine/index.ts";

export type CellState = "done" | "current" | "next";

export interface TrackerCell {
  label: string;
  state: CellState;
  /** A count the CURRENT cell carries: master phase actions left in the
   *  master phase, transfers left in the influence phase. Public. */
  count?: number;
}

export interface Tracker {
  cells: TrackerCell[];
  /** One plain sentence: what is happening now. */
  line: string;
  /** Phase bar only: the turn belongs to this client's seat. */
  yours?: boolean;
}

/**
 * Cells in order, with the current one lit. Shared by every tracker, so
 * "earlier is done, later is next" is written once.
 */
function cellsFor<C extends string>(
  labels: Record<C, string>,
  current: C,
  count?: number,
): TrackerCell[] {
  // The Record's own key order IS the order of the row: one list, not a
  // label table plus an order array that could disagree with it.
  const order = Object.keys(labels) as C[];
  const at = order.indexOf(current);
  return order.map((c, i) => {
    const cell: TrackerCell = {
      label: labels[c],
      state: i < at ? "done" : i === at ? "current" : "next",
    };
    if (i === at && count !== undefined) cell.count = count;
    return cell;
  });
}

// ---------------------------------------------------------------------------
// 3.12 The phase bar
// ---------------------------------------------------------------------------

/** The five phases of a turn (p. 17), in order. */
export const PHASE_LABEL: Record<TurnPhase, string> = {
  unlock: "Unlock",
  master: "Master",
  minion: "Minion",
  influence: "Influence",
  discard: "Discard",
};

/**
 * The header's phase bar, or null with no turn in progress.
 *
 * It stays on the TURN's phase while other seats act out of turn: a combat
 * or a referendum is the stage's business, not the bar's. `you` is the
 * seat this client holds, when it holds exactly one; null in hotseat,
 * where whose turn it is needs no badge.
 */
export function phaseBarFor(state: GameState, you: SeatId | null = null): Tracker | null {
  const tf = state.frames.find((f) => f.kind === "turn");
  if (!tf || tf.kind !== "turn") return null;
  const count =
    tf.phase === "master"
      ? tf.masterActionsLeft
      : tf.phase === "influence"
        ? tf.transfersLeft
        : undefined;
  return {
    cells: cellsFor(PHASE_LABEL, tf.phase, count),
    line: `Turn ${tf.turnNumber} · ${tf.seat}`,
    yours: you !== null && tf.seat === you,
  };
}

// ---------------------------------------------------------------------------
// 3.1 Step trackers on the action, combat and referendum panels
// ---------------------------------------------------------------------------

/**
 * THE CELLS ARE THE STEPS A PLAYER RECOGNIZES, not every engine step. Each
 * engine step maps to the cell a player would say they are in, so the
 * internal ones (`blocked`, `rushCombat`, `goingToTorpor`) land on a real
 * cell rather than on a gap.
 *
 * Each map is a `Record` over the engine's step union: a new step is a
 * compile error here until it has a cell and a sentence. A new combat step
 * must also be listed in `settleCombat`, `combatDecision` and
 * `applyCombatPass`; this is the fourth list, and the one built so that it
 * cannot be forgotten.
 */
export type ActionCell = "announce" | "blocks" | "resolve" | "after";
export type CombatCell = "beforeRange" | "range" | "strikes" | "damage" | "press" | "endOfRound";
export type VoteCell = "terms" | "votes" | "result" | "after";

const ACTION_LABEL: Record<ActionCell, string> = {
  announce: "Announce",
  blocks: "Blocks",
  resolve: "Resolve",
  after: "After",
};
const COMBAT_LABEL: Record<CombatCell, string> = {
  beforeRange: "Before range",
  range: "Range",
  strikes: "Strikes",
  damage: "Damage",
  press: "Press",
  endOfRound: "End of round",
};
const VOTE_LABEL: Record<VoteCell, string> = {
  terms: "Terms",
  votes: "Votes",
  result: "Result",
  after: "After",
};

/** Each action step's cell (p. 27, "Detailed course of an action"). */
export const ACTION_CELL: Record<ActionStep, ActionCell> = {
  announce: "announce",
  A: "blocks", // no block attempt open; blocks may be declared
  B: "blocks", // a block attempt is under way
  C: "resolve", // every Methuselah declined to block; last effects
  blocked: "blocks",
  afterBlockCombat: "blocks",
  burning: "resolve", // a card may still save the vampire it would burn
  afterDiablerie: "resolve", // the blood hunt, part of the action, is next
  rushCombat: "resolve", // a successful rush's combat runs inside resolution
  beforeReferendum: "resolve",
  referendum: "resolve",
  afterResolution: "after",
};

/** Each combat step's cell (p. 29–32). */
export const COMBAT_CELL: Record<CombatStep, CombatCell> = {
  beforeRange: "beforeRange",
  range: "range",
  beforeStrikes: "strikes",
  chooseStrike: "strikes",
  beforeResolution: "strikes",
  damageResolution: "damage",
  goingToTorpor: "damage",
  press: "press",
  endOfRound: "endOfRound",
};

/**
 * Each referendum step's cell (p. 27–28). "Result" is the tally, which
 * asks nobody anything, so it is never the current cell: it shows done
 * once the votes are counted and the after-the-result window opens.
 */
export const REFERENDUM_CELL: Record<ReferendumFrame["step"], VoteCell> = {
  terms: "terms",
  polling: "votes",
  afterResolution: "after",
};

/** What is happening, in plain words, for each step. */
const ACTION_SAYS: Record<ActionStep, string> = {
  announce: "just announced",
  A: "waiting for blocks",
  B: "a block attempt is under way",
  C: "no blocks; last effects before it resolves",
  blocked: "blocked",
  afterBlockCombat: "blocked; the block combat is over",
  burning: "successful; a vampire is about to be burned",
  afterDiablerie: "successful; before the blood hunt",
  rushCombat: "successful; the rush's combat",
  beforeReferendum: "successful; before the referendum",
  referendum: "successful; the referendum is under way",
  afterResolution: "resolved",
};
const COMBAT_SAYS: Record<CombatStep, string> = {
  beforeRange: "before range",
  range: "choosing the range",
  beforeStrikes: "before strikes",
  chooseStrike: "choosing strikes",
  beforeResolution: "strikes chosen, before they resolve",
  damageResolution: "resolving damage",
  goingToTorpor: "a combatant is going to torpor",
  press: "deciding whether to press",
  endOfRound: "end of the round",
};

const ACTION_NAME: Record<ActionKind, string> = {
  bleed: "Bleed",
  hunt: "Hunt",
  leaveTorpor: "Leave torpor",
  diablerize: "Diablerie",
  rescue: "Rescue",
  equip: "Equip",
  becomeAnarch: "Become Anarch",
  cardEffect: "Action",
};

function actionSubject(f: ActionFrame): string {
  // The action card is face up from the announcement (p. 25), so naming
  // it reveals nothing.
  const what = f.card ? f.card.instance.name : ACTION_NAME[f.actionKind];
  const at = actionTargets(f);
  return at.length > 0 ? `${what} at ${at.join(" and ")}` : what;
}

function referendumSubject(f: ReferendumFrame): string {
  if (f.variant === "bloodHunt") return "Blood hunt";
  return f.cardName ? f.cardName : "Referendum";
}

function referendumSays(f: ReferendumFrame): string {
  if (f.step === "terms") return "choosing the terms";
  if (f.step === "polling") return "voting";
  // Tallied: the frame records the result it was resolved with, so this
  // cannot disagree with `resolveReferendum`.
  if (f.passed === undefined) return "tallied";
  const score =
    f.votesFor !== undefined && f.votesAgainst !== undefined
      ? `, ${f.votesFor} to ${f.votesAgainst}`
      : "";
  return `${f.passed ? "passed" : "failed"}${score}`;
}

function combatSays(f: CombatFrame): string {
  return COMBAT_SAYS[f.step];
}

/**
 * Whose decision, when the decision on the table is THIS frame's: its
 * window belongs to the frame's kind ("combat.press" to a combat). Named
 * plainly for every seat, because who is being waited on is public — the
 * `sync` message sends a guest the deciding seat's name and nothing more
 * (`SyncMsg.deciding`). A guest who is not asked has no `dp`, and the
 * decision bar already says who is deciding.
 */
function whoDecides(frame: Frame, dp: DecisionPoint | null, you: SeatId | null): string {
  if (!dp || dp.window.split(".")[0] !== frame.kind) return "";
  return dp.seat === you ? " Your decision." : ` Waiting on ${dp.seat}.`;
}

/**
 * The step tracker for an action, combat or referendum frame; null for any
 * other frame. Derived on every paint and never stored: it is scoped to a
 * live frame.
 */
export function trackerFor(
  frame: Frame,
  dp: DecisionPoint | null,
  you: SeatId | null = null,
): Tracker | null {
  switch (frame.kind) {
    case "action":
      return {
        cells: cellsFor(ACTION_LABEL, ACTION_CELL[frame.step]),
        line: `${actionSubject(frame)}: ${ACTION_SAYS[frame.step]}.${whoDecides(frame, dp, you)}`,
      };
    case "combat":
      return {
        cells: cellsFor(COMBAT_LABEL, COMBAT_CELL[frame.step]),
        line: `Combat, round ${frame.round}: ${combatSays(frame)}.${whoDecides(frame, dp, you)}`,
      };
    case "referendum":
      return {
        cells: cellsFor(VOTE_LABEL, REFERENDUM_CELL[frame.step]),
        line: `${referendumSubject(frame)}: ${referendumSays(frame)}.${whoDecides(frame, dp, you)}`,
      };
    default:
      return null;
  }
}

/** Every cell label each tracker can draw, for the test that none is
 *  empty. */
export const TRACKER_LABELS: readonly string[] = [
  ...Object.values(PHASE_LABEL),
  ...Object.values<string>(ACTION_LABEL),
  ...Object.values<string>(COMBAT_LABEL),
  ...Object.values<string>(VOTE_LABEL),
];
