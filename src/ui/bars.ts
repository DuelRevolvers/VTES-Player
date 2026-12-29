/**
 * THE TWO FIXED BARS: their data and wording (docs/table-bars-design.md).
 *
 * PURE AND DERIVED, like phasetips.ts. Everything read is public, except the
 * options of a decision this client may answer. All output is plain text;
 * the caller escapes it.
 */

import {
  actionTargets,
  blockEligibleSeats,
  currentBleed,
  currentIntercept,
  currentStealth,
  damageToCome,
  findMinion,
  castCounts,
  prisciBlock,
  resolvePerSeat,
  type ActionFrame,
  type ActionKind,
  type CardPlayFrame,
  type CombatFrame,
  type DecisionPoint,
  type Frame,
  type GameState,
  type LegalOption,
  type MinionId,
  type ReferendumFrame,
  type SeatId,
  type WindowId,
} from "../engine/index.ts";
import { isByHand } from "./byhandplays.ts";
import { chainFor, type ChainLink } from "./chain.ts";
import { answerWording, shortNames } from "./choices.ts";
import { minionName, owned } from "./narrate.ts";
import { phaseTipFor } from "./phasetips.ts";
import { strikeShown, voteBreakdown } from "./stagewindow.ts";
import { PHASE_LABEL, trackerFor, type Tracker } from "./steps.ts";

export interface NowView {
  title: string;
  /** trackerFor(...) of the frame it describes; null for a plain phase. */
  tracker: Tracker | null;
  /** Short plain-text facts, most important first; the bar joins them with " · ". */
  facts: string[];
  /** Multi-line plain text for the tooltip: everything that doesn't fit. */
  detail: string;
  frame: "action" | "combat" | "referendum" | null;
}

export interface PlayedCard {
  name: string;
  mode: string | null;
  seat: SeatId;
  by: string;
  chose: string[];
  canceled: boolean;
  inCombat: boolean;
  resolving: boolean;
}

export interface AskView {
  q: string;
  why: string;
}

const Q_MAX = 45;
const WHY_MAX = 100;

/** The first wording, unless a long name pushes it past `max`. */
const fit = (long: string, short: string, max: number): string => (long.length <= max ? long : short);

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const whose = (seat: SeatId, you: SeatId | null): string => (seat === you ? "your" : `${seat}'s`);

const theirs = (state: GameState, id: MinionId, seat: SeatId, you: SeatId | null): string =>
  `${whose(seat, you)} ${minionName(state, id)}`;

// ---------------------------------------------------------------------------
// Now
// ---------------------------------------------------------------------------

type StageFrame = ActionFrame | CombatFrame | ReferendumFrame;

function innermost(state: GameState): StageFrame | null {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind === "action" || f.kind === "combat" || f.kind === "referendum") return f;
  }
  return null;
}

/**
 * The innermost action, combat or referendum, else the turn's phase.
 * `windowOpen`: that frame's window over the table is open, so facts it
 * already shows are left out (the tooltip keeps them).
 */
export function nowFor(
  state: GameState,
  dp: DecisionPoint | null,
  you: SeatId | null,
  windowOpen: boolean,
): NowView {
  const view = fullNow(state, dp, you, windowOpen);
  const { title, facts, detail, tracker } = view;
  const s = shortNames(state, [title, ...facts, detail]);
  return {
    ...view,
    title: s(title),
    facts: facts.map(s),
    detail: s(detail),
    tracker: tracker && { ...tracker, line: s(tracker.line) },
  };
}

function fullNow(
  state: GameState,
  dp: DecisionPoint | null,
  you: SeatId | null,
  windowOpen: boolean,
): NowView {
  const f = innermost(state);
  if (!f) return phaseNow(state, you);
  const tracker = trackerFor(f, dp, you);
  const view =
    f.kind === "action"
      ? actionNow(state, f, you)
      : f.kind === "combat"
        ? combatNow(state, f, you, windowOpen)
        : referendumNow(state, f, you, windowOpen);
  return {
    ...view,
    tracker,
    frame: f.kind,
    detail: [view.title, ...(tracker ? [tracker.line] : []), ...view.detail].join("\n"),
  };
}

function phaseNow(state: GameState, you: SeatId | null): NowView {
  const tf = state.frames.find((f) => f.kind === "turn");
  if (!tf || tf.kind !== "turn") {
    return { title: "No turn in progress", tracker: null, facts: [], detail: "No turn in progress", frame: null };
  }
  const title = `${cap(whose(tf.seat, you))} ${PHASE_LABEL[tf.phase].toLowerCase()} phase`;
  const facts: string[] = [];
  if (tf.phase === "master") {
    const n = tf.masterActionsLeft;
    facts.push(`${n} master phase ${n === 1 ? "action" : "actions"} left`);
  }
  if (tf.phase === "influence") {
    facts.push(`${tf.transfersLeft} ${tf.transfersLeft === 1 ? "transfer" : "transfers"} left`);
  }
  return { title, tracker: null, facts, detail: [title, `Turn ${tf.turnNumber}`, ...facts].join("\n"), frame: null };
}

type Body = Pick<NowView, "title" | "facts"> & { detail: string[] };

/** After the actor's name: what they're doing. */
const DOES: Record<ActionKind, string> = {
  bleed: "bleeds",
  hunt: "hunts",
  leaveTorpor: "leaves torpor",
  diablerize: "commits diablerie",
  rescue: "attempts a rescue",
  equip: "equips",
  becomeAnarch: "tries to become Anarch",
  cardEffect: "takes an action",
};

function actionNow(state: GameState, af: ActionFrame, you: SeatId | null): Body {
  const actor = cap(theirs(state, af.acting, af.actingSeat, you));
  // Several, for "each other Methuselah" (Border Skirmish).
  const at = af.directed ? actionTargets(af) : af.target === null ? [] : [af.target];
  const target = at.length === 0 ? null : at.map((s) => (s === you ? "you" : s)).join(" and ");
  let title: string;
  if (af.actionKind === "bleed") {
    title = `${actor} bleeds ${target ?? "nobody"} for ${currentBleed(state, af)}`;
  } else {
    title = `${actor} ${DOES[af.actionKind]}`;
    if (af.directed && target) title += ` against ${target}`;
  }

  const stealth = currentStealth(state, af.actionId);
  const blockers = state.seats
    .filter((s) => s.id !== af.actingSeat && !s.ousted)
    .flatMap((s) => s.minions.filter((m) => !m.inTorpor).map((m) => ({ seat: s.id, m })))
    .map((b) => ({ ...b, intercept: currentIntercept(state, af.actionId, b.m.id) }));

  const facts = [`Stealth ${stealth}`];
  // "Best" counts only minions that could still try: eligible seat, unlocked or awake.
  const eligible = blockEligibleSeats(state, af);
  const able = blockers.filter(
    (b) => eligible.includes(b.seat) && (!b.m.locked || b.m.awake) && (you === null || b.seat === you),
  );
  if (able.length > 0) {
    const best = able.reduce((a, b) => (b.intercept > a.intercept ? b : a));
    facts.push(
      you === null
        ? `Best intercept ${best.intercept} (${owned(state, best.m.id)})`
        : `Your best intercept ${best.intercept}`,
    );
  }
  if (af.card) facts.push(`With ${af.card.instance.name}`);

  const detail = [
    af.directed && target ? `Directed at ${target}` : "Undirected",
    ...(af.card ? [`Action card: ${af.card.instance.name}`] : []),
    `Stealth ${stealth}`,
    "Intercept against this action:",
    ...(blockers.length > 0
      ? blockers.map((b) => `  ${cap(theirs(state, b.m.id, b.seat, you))}: ${b.intercept}`)
      : ["  no minion"]),
  ];
  return { title, facts, detail };
}

function combatNow(state: GameState, cf: CombatFrame, you: SeatId | null, windowOpen: boolean): Body {
  const sides = [
    { side: "acting" as const, id: cf.acting, seat: cf.actingSeat },
    { side: "opposing" as const, id: cf.opposing, seat: cf.opposingSeat },
  ];
  // Yours is named last, without the other side's seat: "Ryan and your Liliana".
  const mine = sides.find((s) => s.seat === you);
  const other = sides.find((s) => s !== mine)!;
  const title = mine
    ? `Combat: ${minionName(state, other.id)} and your ${minionName(state, mine.id)}`
    : `Combat: ${theirs(state, cf.acting, cf.actingSeat, you)} and ${theirs(state, cf.opposing, cf.opposingSeat, you)}`;

  const range = `${cap(cf.range)} range`;
  const strikes = sides.map((s) => {
    const strike = strikeShown(cf, s.side);
    return { who: minionName(state, s.id), what: strike ? (strike.name ?? strike.source) : null };
  });
  const damage = damageToCome(cf).map(
    (d) => `${d.amount}${d.aggravated ? " aggravated" : ""} on ${minionName(state, d.minion)}`,
  );

  // The open window's title says the round and range, and its sides the
  // strikes and damage; the bar says them only while it's minimized.
  const facts: string[] = [];
  if (!windowOpen) {
    facts.push(`Round ${cf.round}`, range);
    if (strikes.some((s) => s.what)) {
      facts.push(`Strikes: ${strikes.map((s) => `${s.who} ${s.what ?? "not chosen"}`).join(", ")}`);
    }
    if (damage.length > 0) facts.push(`Damage to come: ${damage.join(", ")}`);
  }
  const detail = [
    `Round ${cf.round}, ${range.toLowerCase()}`,
    ...strikes.map((s) => `${s.who}'s strike: ${s.what ?? "not chosen"}`),
    // The old strip drew each combatant's blood.
    ...sides.map((s) => {
      const m = findMinion(state, s.id);
      return `${minionName(state, s.id)}: ${m ? `${m.blood} ${m.kind === "vampire" ? "blood" : "life"}` : "gone"}`;
    }),
    `Damage to come: ${damage.length > 0 ? damage.join(", ") : "none"}`,
  ];
  return { title, facts, detail };
}

/** The announced terms: pool by seat where the card declared a seat map. */
function termsText(rf: ReferendumFrame, you: SeatId | null): string {
  if (rf.step === "terms") return "";
  if (rf.seatMap) {
    const parts = Object.entries(resolvePerSeat(rf.terms, rf.seatMap))
      .filter(([, n]) => n !== 0)
      .map(([seat, n]) => `${seat === you ? "You" : seat} ${n < 0 ? "−" : "+"}${Math.abs(n)}`);
    if (parts.length > 0) return parts.join(", ");
  }
  return rf.termsLabel ?? "";
}

function referendumNow(
  state: GameState,
  rf: ReferendumFrame,
  you: SeatId | null,
  windowOpen: boolean,
): Body {
  const what = rf.variant === "bloodHunt" ? "Blood hunt" : (rf.cardName ?? "Referendum");
  const title = rf.variant === "bloodHunt" ? what : `${cap(whose(rf.caller, you))} referendum: ${what}`;

  const counted = rf.votes.filter(castCounts);
  const cast = (seat: SeatId, inFavor: boolean): number =>
    counted.filter((v) => v.seat === seat && v.inFavor === inFavor).reduce((n, v) => n + v.count, 0);
  const block = prisciBlock(rf);
  let totalFor = block.votes.for;
  let totalAgainst = block.votes.against;
  for (const v of counted) {
    if (v.inFavor) totalFor += v.count;
    else totalAgainst += v.count;
  }
  // Ties fail (p. 28).
  const tally = `${totalFor} for, ${totalAgainst} against`;
  const reading = totalFor > totalAgainst ? "would pass" : "would fail";
  const terms = termsText(rf, you);
  const hunt = rf.variant === "bloodHunt" ? `Any "votes against blood hunts" are added at the tally` : "";

  const facts: string[] = [];
  if (!windowOpen) {
    if (terms) facts.push(terms);
    else if (rf.step === "terms") facts.push("Terms not chosen yet");
    facts.push(tally, cap(reading));
    if (hunt) facts.push(hunt);
  }

  const b = voteBreakdown(state, rf);
  const list = (l: { label: string; count: number }[]): string =>
    l.length === 0 ? "none" : l.map((e) => `${e.label} ${e.count}`).join(", ");
  const detail = [
    `Called by ${rf.caller === you ? "you" : rf.caller}`,
    rf.step === "terms" ? "Terms: not chosen yet" : `Terms: ${terms || "none to choose"}`,
    `${tally}: ${reading}`,
    "Votes by seat:",
    ...state.seats
      .filter((s) => !s.ousted)
      .map((s) => `  ${s.id === you ? "You" : s.id}: ${cast(s.id, true)} for, ${cast(s.id, false)} against`),
    ...((rf.ballots ?? []).length > 0
      ? [
          `Prisci block: ${block.ballots.for} ballots for, ${block.ballots.against} against; ` +
            `${block.votes.for} votes for, ${block.votes.against} against`,
        ]
      : []),
    `For: ${list(b.for)}`,
    `Against: ${list(b.against)}`,
    ...(hunt ? [hunt] : []),
  ];
  return { title, facts, detail };
}

// ---------------------------------------------------------------------------
// Cards played
// ---------------------------------------------------------------------------

/** Newest first: the action's chain, with the cards still on the stack
 *  merged in (a master outside an action only has its frame). */
export function playedFor(state: GameState): PlayedCard[] {
  const links = chainFor(state);
  const plays = state.frames.filter((f): f is CardPlayFrame => f.kind === "cardPlay");

  // Each frame claims the newest unclaimed link of the same card and seat.
  const claimed = new Map<ChainLink, CardPlayFrame>();
  const loose: CardPlayFrame[] = [];
  for (const f of [...plays].reverse()) {
    const link = [...links]
      .reverse()
      .find((l) => !claimed.has(l) && l.card === f.card.name && l.seat === f.seat);
    if (link) claimed.set(link, f);
    else loose.unshift(f);
  }

  const entry = (link: ChainLink | null, f: CardPlayFrame | null): PlayedCard & { playsCard: string | undefined } => {
    const seat = f?.seat ?? link!.seat;
    return {
      // A card's name, so it isn't shortened as a minion's is.
      playsCard: f?.playsCard ?? link?.playsCard,
      name: f?.card.name ?? link!.card,
      mode: f ? f.mode : link!.mode,
      seat,
      by: f?.minion ? owned(state, f.minion) : seat,
      chose: (f?.params["chosen"] ?? "")
        .split(",")
        .filter(Boolean)
        .map((id) => owned(state, id)),
      canceled: link?.canceled ?? false,
      inCombat: link ? link.inCombat : state.frames.some((x) => x.kind === "combat"),
      resolving: f !== null,
    };
  };
  const cards = [
    ...links.map((l) => entry(l, claimed.get(l) ?? null)),
    ...loose.map((f) => entry(null, f)),
  ].reverse();
  const s = shortNames(state, cards.flatMap((c) => [c.by, ...c.chose]));
  return cards.map(({ playsCard, ...c }) => ({
    ...c,
    by: s(c.by),
    chose: [...c.chose.map(s), ...(playsCard ? [playsCard] : [])],
  }));
}

// ---------------------------------------------------------------------------
// The question
// ---------------------------------------------------------------------------

const ask = (q: string, why: string): AskView => ({ q, why });

function shortAsk(state: GameState, { q, why }: AskView): AskView {
  const s = shortNames(state, [q, why]);
  return ask(s(q), s(why));
}

/** The usual wording for each window, from WINDOW_TIP. `askFor` changes it
 *  where the options or the frames say something more exact. */
const ASK: Record<WindowId, AskView> = {
  "turn.unlock": ask("Anything in your unlock phase?", "Your locked cards have unlocked. Use an unlock phase card, or go on."),
  "turn.master": ask("Play a master card?", "Play one for each master phase action you have, or go on."),
  "turn.minion": ask("Which minion acts?", "Each ready minion can take one action, such as bleeding your prey or hunting."),
  "turn.betweenActions": ask("Use anything between actions?", "The last action is over. Use a card before the next one, or go on."),
  "turn.influence": ask(
    "Where do your transfers go?",
    "1 transfer moves 1 pool onto a vampire. 4 transfers and 1 pool draw a new crypt card.",
  ),
  "turn.discard": ask("Discard a card?", "Discard a card and draw a new one, or end your turn."),
  "action.announce": ask("Play anything as it's announced?", "These cards go now, before stealth, intercept or blocks."),
  "action.effects": ask("Play anything on this action?", "Stealth, intercept and other cards for this action go now."),
  "action.afterResolution": ask("Play anything now it's resolved?", "Cards played after an action resolves go now."),
  "action.afterDiablerie": ask("Play anything before the blood hunt?", "Cards played after a successful diablerie go now."),
  "action.afterBlockCombat": ask(
    "Play anything after the combat?",
    "The action is still blocked. Cards for after a combat with a blocking minion go now.",
  ),
  "action.beforeReferendum": ask("Play anything before the vote?", "Cards played before the referendum go now."),
  "card.asPlayed": ask("Answer the card just played?", "A card that cancels it goes now, before it takes effect."),
  "combat.beforeRange": ask("Play anything before range?", "Cards played before range is chosen go now."),
  "combat.range": ask("Maneuver?", "Combat is at close range unless a maneuver moves it to long."),
  "combat.beforeStrikes": ask("Play anything before strikes?", "Cards played before strikes are chosen go now."),
  "combat.chooseStrike": ask("Choose a strike", "A hand strike deals damage equal to strength."),
  "combat.beforeResolution": ask("Play anything before strikes hit?", "Cards played before a strike resolves go now."),
  "combat.damageResolution": ask("Prevent the damage?", "A card that prevents damage goes now."),
  "combat.goingToTorpor": ask("Stop the trip to torpor?", "A card that stops it goes now."),
  "combat.press": ask("Press for another round?", "A press continues combat for another round."),
  "combat.endOfRound": ask("Play anything as the round ends?", "Cards played at the end of a round go now."),
  "referendum.terms": ask("Choose the referendum's terms", "Choose them as the card describes."),
  "referendum.polling": ask("How do you vote?", "Cast votes for or against, then choose Done voting."),
  "referendum.afterResolution": ask("Play anything after the vote?", "The referendum passed. Cards for after it go now."),
  "diablerie.offer": ask("Diablerize the vampire in torpor?", "A blood hunt referendum follows."),
  oust: ask("Stop the ousting?", "A Methuselah has no pool left. A card that stops the ousting goes now."),
  torpor: ask("Stop the trip to torpor?", "A card that stops it goes now."),
  burning: ask("Save your vampire from burning?", "A card that sends them to torpor instead goes now."),
  choice: ask("Choose an answer", "A card is asking you a question."),
};

/** Only call for a decision this client may answer. */
export function askFor(state: GameState, dp: DecisionPoint): AskView {
  return shortAsk(state, fullAsk(state, dp));
}

function fullAsk(state: GameState, dp: DecisionPoint): AskView {
  const me = dp.seat;
  const base = ASK[dp.window];
  // The questions speak about built cards: a by-hand option changes none.
  const has = (kind: LegalOption["kind"]): boolean => dp.options.some((o) => o.kind === kind && !isByHand(o));
  if (dp.options.length === 1 && exitOption(dp)) {
    return ask("Ready to go on?", "You have nothing to play right now.");
  }

  // `turn.betweenActions` is always another Methuselah's turn, and its own
  // line says more than the phase does.
  if (dp.window.startsWith("turn.") && dp.window !== "turn.betweenActions") {
    const tf = state.frames.find((f) => f.kind === "turn");
    if (tf?.kind === "turn" && tf.seat !== me) {
      const phase = PHASE_LABEL[tf.phase].toLowerCase();
      return ask(
        "Play anything now?",
        fit(
          `It's ${tf.seat}'s ${phase} phase. You can use what's offered, or go on.`,
          "It's another Methuselah's turn. Use what's offered, or go on.",
          WHY_MAX,
        ),
      );
    }
  }

  switch (dp.window) {
    case "turn.unlock":
      return has("gainEdgePool") ? ask("Gain 1 pool from the Edge?", base.why) : base;
    case "turn.master":
      return has("playCard") ? base : ask("Use anything this master phase?", "Use what's offered, or go on.");
    case "turn.minion":
      return has("takeAction") || has("useEntryAction") || has("playCard")
        ? base
        : ask("End your minion phase?", "No minion has an action to take now.");
    case "turn.influence":
      return has("transferToVampire") || has("transferToPool") || has("cryptDraw") || has("mergeVampires")
        ? base
        : ask("Finish your influence phase?", "You have no transfers to spend now.");
    case "turn.discard":
      return has("discard") ? base : ask("End your turn?", "No discard is available to you now.");
    case "action.effects":
      return askAction(state, dp, base);
    case "card.asPlayed": {
      const play = [...state.frames].reverse().find((f): f is CardPlayFrame => f.kind === "cardPlay");
      if (!play) return base;
      // The hand card that it brings in is announced by name [LSJ 20100130].
      const names = play.playsCard ? `It names ${play.playsCard}.` : "";
      return ask(
        fit(`React to ${play.card.name}?`, base.q, Q_MAX),
        names ? fit(`${names} ${base.why}`, names, WHY_MAX) : base.why,
      );
    }
    case "combat.range": {
      const cf = combatOf(state);
      return cf?.range === "long" ? ask(base.q, "Combat is at long range. A maneuver can move it back to close.") : base;
    }
    case "combat.chooseStrike": {
      const cf = combatOf(state);
      const q = cf
        ? fit(
            `Choose ${minionName(state, cf.actingSeat === me ? cf.acting : cf.opposing)}'s strike`,
            base.q,
            Q_MAX,
          )
        : base.q;
      return ask(q, has("playCard") ? "A hand strike deals damage equal to strength, or play a strike card." : base.why);
    }
    case "combat.press":
      // A press to continue is standing, so the only press left cancels it (p. 32).
      return combatOf(state)?.willContinue
        ? ask("Cancel the press to continue?", "Another round is coming. A press can cancel it.")
        : base;
    case "combat.damageResolution": {
      const victim = combatOf(state)?.pendingDamage[0]?.minion;
      return victim && findMinion(state, victim)?.controller === me
        ? ask(base.q, "Prevent it with a card, or pass to take it.")
        : base;
    }
    case "referendum.polling":
      return has("castVote")
        ? base
        : ask("Play anything before the count?", "You have no votes to cast here. A vote card or ability can go now.");
    case "choice":
      return askChoice(state, dp, base);
    default:
      return base;
  }
}

function combatOf(state: GameState): CombatFrame | undefined {
  return [...state.frames].reverse().find((f): f is CombatFrame => f.kind === "combat");
}

function askAction(state: GameState, dp: DecisionPoint, base: AskView): AskView {
  const af = [...state.frames].reverse().find((f): f is ActionFrame => f.kind === "action");
  if (!af) return base;
  const blocks = dp.options.filter((o) => o.kind === "declareBlock");
  if (blocks.length > 0) {
    return ask(
      fit(`Do you block ${minionName(state, af.acting)}?`, "Do you block?", Q_MAX),
      blocks.some((o) => o.wouldSucceed)
        ? "Block with a ready minion, or let the action go through."
        : "Its stealth beats your intercept, so a block fails unless you add intercept.",
    );
  }
  return af.actingSeat === dp.seat
    ? ask("Play anything on your action?", "Stealth and other cards for your action go now.")
    : base;
}

function askChoice(state: GameState, dp: DecisionPoint, base: AskView): AskView {
  // A hand play's own Done (hand-play-design.md) is a choice answer.
  const byHand = dp.options.some((o) => o.kind === "answerChoice" && o.params["tool"] === "done");
  const frame: Frame | undefined = state.frames[state.frames.length - 1];
  const card = frame?.kind === "choice" || frame?.kind === "secret" ? frame.cardName : null;
  if (byHand) {
    return ask("Apply the card's effect", "Pick each effect, then choose Done.");
  }
  const then = exitOption(dp) ? "Pick an answer, or decline." : "Pick an answer.";
  const q = answerWording(dp.options)?.q ?? base.q;
  return ask(q, card ? fit(`${card} asks. ${then}`, then, WHY_MAX) : then);
}

/** Someone else decides. `seat` is their name. */
export function waitFor(state: GameState, seat: string, you: SeatId | null): AskView {
  return shortAsk(state, fullWait(state, seat, you));
}

function fullWait(state: GameState, seat: string, you: SeatId | null): AskView {
  const q = fit(`${seat} is deciding`, "Another Methuselah is deciding", Q_MAX);
  // The watch tip reads public state only.
  const tip = phaseTipFor(state, null, you, false)?.text;
  if (tip && tip.length <= WHY_MAX) return ask(q, tip);
  const f = innermost(state);
  const why =
    f?.kind === "referendum"
      ? "A referendum is under way."
      : f?.kind === "combat"
        ? "A combat is under way."
        : f?.kind === "action"
          ? "An action is under way."
          : "Waiting for their choice.";
  return ask(q, why);
}

// ---------------------------------------------------------------------------
// The option that moves on
// ---------------------------------------------------------------------------

/** The one option that moves on (pass, endMinionPhase), or null. */
export function exitOption(dp: DecisionPoint): LegalOption | null {
  return dp.options.find((o) => o.kind === "pass" || o.kind === "endMinionPhase") ?? null;
}

/*
 * What a pass does in the turn windows (engine.ts `applyTurnPass`):
 * - unlock: declines the Edge pool, unlock abilities and withdrawal; other
 *   seats may still be asked. Out of turn it only declines ("Decline").
 * - master, influence: always ends the phase. discard: ends the turn.
 * - minion: no pass; `endMinionPhase` ends it.
 * The engine's labels already say this, so they're kept. The one upgrade:
 * passing with a block on offer (only in action step A) is a lasting
 * decline, unless the target changes (p. 27 A.3).
 */
export function exitLabel(o: LegalOption, dp: DecisionPoint, state: GameState): string {
  if (o.kind !== "pass") return o.label;
  const af = [...state.frames].reverse().find((f): f is ActionFrame => f.kind === "action");
  if (af?.step === "A" && dp.options.some((x) => x.kind === "declareBlock")) return "Don't block";
  return o.label === "pass" ? "Pass" : o.label;
}
