/**
 * PHASE TIPS (docs/meialua-ideas-design.md §8.4).
 *
 * One plain line under the header: what the step you're being asked about
 * is for, or, while somebody else decides, what at the table involves you.
 *
 * `WINDOW_TIP` is a `Record` over the engine's `WindowId`, so a new window
 * is a compile error here until it has a tip — the `referendumPolarity`
 * precedent (§0), chosen over a JSON file by the owner on 2026-12-10.
 *
 * PURE AND DERIVED, and PUBLIC. A tip reads the frame stack, seat ids,
 * minion names and lock states, titles, and who holds the Edge. Another
 * seat's options are never read: the caller passes `deciding` only for a
 * decision this client may answer, as the glow does (§3.8).
 */

import {
  blockEligibleSeats,
  findMinion,
  huntedControllerVotes,
  ownBloodVoteOf,
  vampireBallots,
  vampireMayVote,
  vampireVotes,
  type ActionFrame,
  type DecisionPoint,
  type Frame,
  type GameState,
  type ReferendumFrame,
  type SeatId,
  type TurnPhase,
  type WindowId,
} from "../engine/index.ts";

/** "window": the step you're deciding. "watch": something at the table
 *  that involves you while someone else decides. */
export interface PhaseTip {
  kind: "window" | "watch";
  text: string;
}

/** One line for each window the engine asks in. */
export const WINDOW_TIP: Record<WindowId, string> = {
  "turn.unlock":
    "Unlock phase: your locked cards have unlocked. Play a card that's used in the unlock phase, or go on.",
  "turn.master":
    "Master phase: play a master card for each master phase action you have (the count is on the phase bar), or go on.",
  "turn.minion":
    "Minion phase: each ready minion may take one action, such as bleeding your prey or hunting. End the phase when you're done.",
  "turn.betweenActions":
    "Between actions: another Methuselah's action is over. Use a card that can be used before their next one, or pass.",
  "turn.influence":
    "Influence phase: 1 transfer moves 1 pool onto an uncontrolled vampire. 4 transfers and 1 pool bring out a new crypt card, or merge two versions of a vampire. Transfers left are on the phase bar.",
  "turn.discard":
    "Discard phase: discard a card and draw a new one, or end your turn.",
  "action.announce":
    "The action was just announced. Cards played as an action is announced go now, before stealth, intercept or blocks.",
  "action.effects":
    "The action is under way. The acting minion can add stealth, and a Methuselah who may block can add intercept and try to block.",
  "action.afterResolution":
    "The action has resolved. Cards played after an action resolves go now.",
  "action.afterDiablerie":
    "The diablerie succeeded. Cards played before the blood hunt go now.",
  "action.afterBlockCombat":
    "The block's combat is over and the action is still blocked. Cards played after a combat with a blocking minion go now.",
  "action.beforeReferendum":
    "The political action succeeded. Cards played before its referendum go now.",
  "card.asPlayed":
    "A card was just played. A card that cancels another as it is played goes now, before it takes effect.",
  "combat.beforeRange":
    "Combat is starting. Cards played before range is chosen go now.",
  "combat.range":
    "Range: combat is at close range unless a maneuver moves it to long. Play a maneuver, or pass.",
  "combat.beforeStrikes":
    "Range is set. Cards played before strikes are chosen go now.",
  "combat.chooseStrike":
    "Choose a strike: a hand strike deals damage equal to strength, or play a strike card.",
  "combat.beforeResolution":
    "Strikes are chosen. Cards played before a strike resolves go now.",
  "combat.damageResolution":
    "Damage is resolving. Prevent it with a card, or pass to take it.",
  "combat.goingToTorpor":
    "A vampire is going to torpor. A card that stops it goes now.",
  "combat.press":
    "Press: play a press to continue combat for another round, or pass.",
  "combat.endOfRound":
    "The round is over. Cards played at the end of a round go now.",
  "referendum.terms":
    "Choose the referendum's terms, as the card describes them.",
  "referendum.polling":
    "Polling: cast votes for or against with your titled vampires, the Edge, or vote cards, then pass.",
  "referendum.afterResolution":
    "The referendum passed. Cards played after a referendum passes go now.",
  "diablerie.offer":
    "Diablerie: your vampire may diablerize the vampire in torpor. A blood hunt referendum follows.",
  oust: "A Methuselah has no pool left and is about to be ousted. A card that stops it goes now.",
  torpor: "A vampire is going to torpor. A card that stops it goes now.",
  burning: "Your vampire is about to be burned. A card that sends them to torpor instead goes now.",
  choice: "A card is asking you a question. Pick an answer below.",
};

const PHASE_NAME: Record<TurnPhase, string> = {
  unlock: "unlock",
  master: "master",
  minion: "minion",
  influence: "influence",
  discard: "discard",
};

/** Before or during blocks: the steps where a block can still come. */
const BLOCKABLE_STEPS = new Set<ActionFrame["step"]>(["announce", "A", "B", "C"]);

/**
 * The tip for this paint, or null.
 *
 * `you` is the seat this client holds; null in hotseat, where the deciding
 * seat is "you". `deciding` is true only when `dp` is this client's to
 * answer.
 */
export function phaseTipFor(
  state: GameState,
  dp: DecisionPoint | null,
  you: SeatId | null,
  deciding: boolean,
): PhaseTip | null {
  if (deciding && dp && (you === null || dp.seat === you)) {
    return { kind: "window", text: windowTip(state, dp) };
  }
  if (you === null) return null;
  const text = watchTip(state, you);
  return text === null ? null : { kind: "watch", text };
}

function windowTip(state: GameState, dp: DecisionPoint): string {
  const me = dp.seat;
  const top = state.frames[state.frames.length - 1];
  // A block to make: say whose action it is.
  if (top?.kind === "action" && dp.options.some((o) => o.id.startsWith("block:"))) {
    return `${actionLine(state, top, me)} Block with a ready minion, or pass to let it through.`;
  }
  // Out of turn in a turn window: the phase is somebody else's. The window
  // between actions always is, and says so itself.
  if (dp.window.startsWith("turn.") && dp.window !== "turn.betweenActions") {
    const tf = state.frames.find((f) => f.kind === "turn");
    if (tf?.kind === "turn" && tf.seat !== me) {
      return `It's ${tf.seat}'s ${PHASE_NAME[tf.phase]} phase. Play a card that can be played now, or pass.`;
    }
  }
  return WINDOW_TIP[dp.window];
}

/** Innermost first: a combat inside an action is what's happening. */
function watchTip(state: GameState, me: SeatId): string | null {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i] as Frame;
    if (f.kind === "combat") {
      if (f.actingSeat !== me && f.opposingSeat !== me) return null;
      const mine = f.actingSeat === me ? f.acting : f.opposing;
      const theirs = f.actingSeat === me ? f.opposing : f.acting;
      const otherSeat = f.actingSeat === me ? f.opposingSeat : f.actingSeat;
      const a = findMinion(state, mine)?.name ?? "minion";
      const b = findMinion(state, theirs)?.name ?? "a minion";
      return `Your ${a} is in combat with ${otherSeat}'s ${b}.`;
    }
    if (f.kind === "referendum") return referendumTip(state, f, me);
    if (f.kind === "action") {
      if (f.actingSeat === me || !BLOCKABLE_STEPS.has(f.step)) return null;
      const bledByThem = f.actionKind === "bleed" && f.target === me;
      if (!bledByThem && !blockEligibleSeats(state, f).includes(me)) return null;
      const ready = state.seats
        .find((s) => s.id === me)
        ?.minions.some((m) => !m.locked && !m.inTorpor);
      return `${actionLine(state, f, me)} ${
        ready ? "A ready minion can block." : "You have no ready minion to block with."
      }`;
    }
  }
  return null;
}

function actionLine(state: GameState, af: ActionFrame, me: SeatId): string {
  if (af.actionKind === "bleed" && af.target === me) return `${af.actingSeat} is bleeding you.`;
  const name = findMinion(state, af.acting)?.name;
  return `${af.actingSeat}'s ${name ?? "minion"} is taking an action you may block.`;
}

function referendumTip(state: GameState, rf: ReferendumFrame, me: SeatId): string {
  const who = rf.caller === me ? "You called" : `${rf.caller} called`;
  const seat = state.seats.find((s) => s.id === me);
  const titled = (seat?.minions ?? []).some((m) => {
    if (m.kind !== "vampire" || !vampireMayVote(rf, m)) return false;
    // A priscus's ballot is its say, though it has no votes (p. 40).
    if (vampireBallots(rf, m) > 0) return true;
    // Votes that go one way, or count only in a blood hunt (Karsh), too.
    const v = vampireVotes(state, rf, m);
    return v.votes + Math.max(v.for, v.against) > 0;
  });
  // Sundown's vote, bought by his own text.
  const seller = (seat?.minions ?? []).find(
    (m) => m.kind === "vampire" && vampireMayVote(rf, m) && ownBloodVoteOf(rf, m) !== null,
  );
  // Ilyana Ravidovich's votes, her controller's own (§14.17.20).
  const hunted = huntedControllerVotes(state, rf, me);
  const sources = [
    titled ? "your titled vampires" : null,
    hunted ? `${hunted.vampire.name}'s ability` : null,
    seller ? `${seller.name}'s ability` : null,
    state.edge === me ? "the Edge" : null,
  ]
    .filter((s): s is string => s !== null)
    .join(" and ");
  return sources
    ? `${who} a referendum. You can vote with ${sources} when polling reaches you.`
    : `${who} a referendum. You have no votes on the table, but a vote card in your hand can still be played.`;
}
