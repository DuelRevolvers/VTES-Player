/**
 * CardSpec → CardHandler compiler (docs/card-primitives.md). The single
 * place where card-type rules live: who may play a modifier vs a
 * reaction vs a combat card, cost gating, once-per-action, "(limited)",
 * the stealth/intercept "only when needed" rules, wake's locked-only +
 * as-played window access, and combat window placement. Card specs stay
 * pure data.
 */

import type {
  ActionFrame,
  AshRevive,
  BlockAttemptFrame,
  CardActionParams,
  CardHandler,
  CardInstance,
  CardInstanceId,
  CardPlayFrame,
  ChoiceFrame,
  DisciplineLevel,
  EngineOps,
  GameState,
  HandDamage,
  HandlerRegistry,
  LegalOption,
  MinionId,
  CombatFrame,
  CombatRoundDamageRider,
  MinionState,
  SeatId,
  PermanentInPlay,
  PermanentStatics,
  PlayContext,
  PlayCostCardType,
  ReferendumFrame,
  RushTargetFilter,
  CardRequirement,
  Sect,
  VampireTitle,
  WindowId,
  DeckGatedWindow,
} from "../../engine/index.ts";
import {
  ashReviveChoices,
  pricedCardOf,
  isDeckGatedWindow,
  maneuverBarred,
  noTimingWindow,
  pressBarred,
  actionCardTypes,
  actionRequiresClans,
  receivedVictoryPointSinceLastTurn,
  committedDiablerieSinceLastTurn,
  enteredPlaySinceLastTurn,
  blockEligibleSeats,
  mayAttemptBlock,
  auraBlocksPolitical,
  bleedGateBlood,
  bleedBarred,
  canAct,
  canActFromTorpor,
  heldHostage,
  torporActionTax,
  canReact,
  canRepeatAction,
  canGainBlood,
  capacityOf,
  costSourceAvailable,
  uncontrolledCanTakeCounters,
  CITY_TITLES,
  TITLE_SECT,
  CLANS,
  DISCIPLINES,
  ALL_DISCIPLINES,
  disciplinesOf,
  asThoughGrants,
  currentBleed,
  currentIntercept,
  isUndeadAlly,
  minionHasTag,
  cardRequiresDiscipline,
  otherCopies,
  currentStealth,
  findMinion,
  getMinion,
  getSeat,
  hasVoice,
  referendumOpenToPlay,
  huntAmountFor,
  isReady,
  playCostFor,
  untargetableBy,
  bearerBarsCard,
  barsFrenzyCards,
  predatorOf,
  preyOf,
  rushTargetOk,
  reactionsBarred,
  TROPHY_AWARDED_TAG,
  TROPHY_TAG,
  playOptionId,
  cannotDiablerize,
  meetsClanAsThough,
  meetsTitleAsThough,
  equipmentMovable,
  halvedCost,
} from "../../engine/index.ts";
import type {
  CardMode,
  CardSpec,
  EffectPrimitive,
  ActionCondition,
  ActionSort,
  ModifierCondition,
  PartyCondition,
  PlayFromHandFilter,
  UsabilityRule,
} from "./spec.ts";
import { summariseMode } from "./summary.ts";
import type { Refusal, RefusalCode } from "../../engine/refusals.ts";

// ---------------------------------------------------------------------------
// Refusals (docs/meialua-ideas-design.md §4.6.1): a gate that drops a minion,
// mode or target of the hand card being asked says why, then drops exactly as
// before. `ctx.refuse` is set only while the engine builds a decision for the
// card's own seat, so everywhere else these cost one call and record nothing.
// ---------------------------------------------------------------------------

/** Record why a gate dropped part of this card's options. */
export function refuse(ctx: PlayContext, code: RefusalCode, detail?: string): void {
  ctx.refuse?.(detail === undefined ? { code } : { code, detail });
}

/** Refuse the whole card: record why, and offer nothing. */
export function refuseAll(ctx: PlayContext, code: RefusalCode, detail?: string): LegalOption[] {
  refuse(ctx, code, detail);
  return [];
}

/** Record a refusal a gate function returned; true when it refused. */
export function refused(ctx: PlayContext, r: Refusal | null): boolean {
  if (r === null) return false;
  ctx.refuse?.(r);
  return true;
}

// ---------------------------------------------------------------------------
// The hand window (docs/hand-play-design.md §2, §9.2)
// ---------------------------------------------------------------------------

/** The choice key of a hand window. Raised here by the `handWindow` effect
 *  in each executor; answered by the def's handler in `handplay.ts`. */
export const HAND_WINDOW_KEY = "hand";

/**
 * Open the hand window of a card played by hand: a MANDATORY choice for the
 * card's player alone (§2, owner question 4), answered by the def's handler,
 * which raises it again after every tool until Done. Done is always offered,
 * so the frame can never strand the loop. `actionId` names the action the
 * stealth, intercept and bleed tools may touch while it is still live.
 * `beforeBurn` marks the window a bleed opens BEFORE its pool is burned:
 * the bleed tool is offered there however the action came to succeed, the
 * Go-getter continuation included (docs/hand-play-design.md §9, step 3).
 * `voter` marks a window opened in the polling step: the vampire whose
 * votes the votes tool adds to (§9.4 gap 1). `pending` marks a window
 * opened in another card's as-played window: the card being played, which
 * the cancel tool may cancel while its play is still on the stack (§9.4
 * gap 4).
 */
export function raiseHandWindow(
  ops: EngineOps,
  args: {
    seat: SeatId;
    cardName: string;
    cardId: CardInstanceId;
    actionId?: string | null;
    beforeBurn?: boolean;
    voter?: MinionId;
    pending?: CardInstanceId;
    /** A combat card's window (step 4): its combatant, the window, the
     *  strike being shaped, and what Done needs to rebuild the play. Plain
     *  strings, carried from one raise of the window to the next. */
    combat?: Record<string, string>;
    /** The minion that played the card or used the ability, the source of
     *  damage "this minion inflicts" (§12.2). */
    actor?: MinionId | null;
    /** The damage tool's tally in this window, "<minion>:<n>,…" (§12.2). */
    dealt?: string;
    /** The damage the card prints outside a strike: what the damage tool
     *  may deal (§12.2). */
    damage?: HandDamage;
    /** The card's one-shot "does not unlock as normal during their next
     *  unlock phase": the window offers the `skipUnlock` tool (§12.6). */
    skipUnlock?: boolean;
  },
): void {
  const d = args.damage;
  ops.raiseChoice({
    seat: args.seat,
    cardName: args.cardName,
    cardId: args.cardId,
    key: HAND_WINDOW_KEY,
    params: {
      card: args.cardName,
      ...(args.actionId ? { actionId: args.actionId } : {}),
      ...(args.actor ? { actor: args.actor } : {}),
      ...(args.dealt ? { dealt: args.dealt } : {}),
      ...(d
        ? {
            damage: String(d.amount),
            ...(d.aggravated ? { damageAgg: "1" } : {}),
            ...(d.byMinion ? { damageBy: "1" } : {}),
          }
        : {}),
      ...(args.skipUnlock ? { skipUnlock: "1" } : {}),
      ...(args.beforeBurn ? { beforeBurn: "1" } : {}),
      ...(args.voter ? { voter: args.voter } : {}),
      ...(args.pending ? { pending: args.pending } : {}),
      ...(args.combat ?? {}),
    },
    optional: false,
  });
}

/** A line played by hand only in another card's as-played window. */
export const isHandAsPlayed = (m: CardMode): boolean =>
  m.effects.some((e) => e.kind === "handWindow" && e.asPlayed === true);

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Is the "as the action is announced" window still open? THE one reading,
 * for cards and in-play effects alike (docs/as-announced-design.md):
 *
 *  - state A with no block attempt underway (the effect windows' nearest
 *    point to the announcement), and
 *  - no "regular" action modifier or reaction CARD played on this action
 *    yet, by ANY seat [ANK 20190425]. A card that is itself played as
 *    announced (`playedAsAnnounced`) does not close it.
 *
 * Read off the log since this action's `ActionAnnounced`, so nothing has
 * to be cleared when the action ends.
 */
export function asAnnouncedOpen(ctx: PlayContext, af: ActionFrame): boolean {
  if (af.step !== "A" || ctx.blockAttempt) return false;
  const log = ctx.state.eventLog;
  for (let i = log.length - 1; i >= 0; i--) {
    const ev = log[i]!;
    if (ev.type === "ActionAnnounced" && ev.actionId === af.actionId) return true;
    if (ev.type !== "CardPlayed") continue;
    const h = ctx.registry?.[ev.name];
    const types = h?.costTypes?.(ev.mode, undefined) ?? [];
    if (!types.includes("actionModifier") && !types.includes("reaction")) continue;
    if (h?.playedAsAnnounced?.(ev.mode)) continue;
    return false;
  }
  return true;
}

/** The rules that put a modifier or reaction in `action.afterResolution`. */
const AFTER_RESOLUTION_RULES: readonly UsabilityRule[] = ["afterResolutionByActor", "afterResolutionByTarget"];

/**
 * p. 26: "Stealth can be added during an action only when needed, that
 * is, only if the action is currently being blocked and the blocking
 * minion has enough intercept to block the acting minion." THE one
 * reading, asked by `effectsRefusal` for a built card and by the hand
 * window's stealth tool (docs/hand-play-design.md §9.4), so the two can't
 * drift.
 */
export function stealthNeeded(state: GameState, af: ActionFrame, ba: BlockAttemptFrame | null): boolean {
  if (!ba || ba.actionId !== af.actionId) return false;
  return currentIntercept(state, af.actionId, ba.blocker) >= currentStealth(state, af.actionId);
}

/**
 * p. 26: "…intercept can be added during an action only when needed,
 * only by a blocking minion when the acting minion's stealth exceeds their
 * intercept." The partner of `stealthNeeded`, with the same two readers.
 */
export function interceptNeeded(
  state: GameState,
  af: ActionFrame,
  ba: BlockAttemptFrame | null,
  minion: MinionId,
): boolean {
  if (!ba || ba.actionId !== af.actionId || ba.blocker !== minion) return false;
  return currentStealth(state, af.actionId) > currentIntercept(state, af.actionId, minion);
}

/**
 * A mode effect that belongs to the polling step of a referendum and
 * nowhere else: the kinds in `POLLING_ONLY_EFFECTS`, and the hand window of
 * a card played by hand with a polling timing (§9.4 gap 1). The one
 * predicate both readers ask — the polling branch, and the action loop that
 * keeps such a mode out of the action windows.
 */
function isPollingOnly(e: EffectPrimitive): boolean {
  return POLLING_ONLY_EFFECTS.has(e.kind) || (e.kind === "handWindow" && e.polling === true);
}

function rulesHold(
  rules: UsabilityRule[] | undefined,
  ctx: PlayContext,
  af: ActionFrame,
): boolean {
  for (const rule of rules ?? []) {
    switch (rule) {
      case "onlyDuringBleed":
        if (af.actionKind !== "bleed") return false;
        break;
      case "notDuringBleed":
        if (af.actionKind === "bleed") return false;
        break;
      case "bleedTargetsYou":
        if (af.actionKind !== "bleed" || af.target !== ctx.seat) return false;
        break;
      case "actionDirectedAtYou":
        if (!af.directed || af.target !== ctx.seat) return false;
        break;
      case "afterBlockCombat": {
        // "Only usable after a combat between a blocking minion YOU control
        // … and the acting minion", while the action is still blocked.
        if (af.step !== "afterBlockCombat") return false;
        if (af.blockCombatEnded?.blockerSeat !== ctx.seat) return false;
        // "…enters combat with the acting minion": it must still be there
        // to fight (p. 28; torpor bars combat, p. 34).
        const actor = findMinion(ctx.state, af.acting);
        if (!actor || !isReady(actor)) return false;
        // "Cannot be used to start a new combat if there is already a
        // pending combat queued" [RTR 20020501].
        if (af.queuedCombats.length > 0) return false;
        break;
      }
      case "predatorIsActing":
        // "Only usable if a minion controlled by your predator is
        // ACTING" (Instinctive Reaction) — the plain form of the rule
        // below, with no bleed and no seat-count condition.
        if (af.actingSeat !== predatorOf(ctx.state, ctx.seat)) return false;
        break;
      case "predatorBleedingYou": {
        // The predator clause ONLY. "…and three or more Methuselahs remain"
        // used to live here, welded in for My Enemy's Enemy — and Burnt
        // Offerings prints this clause without that one, so the count moved to
        // its own rule and My Enemy's Enemy now names both.
        // docs/reading-the-outcome-design.md §2
        if (af.actionKind !== "bleed" || af.target !== ctx.seat) return false;
        if (af.actingSeat !== predatorOf(ctx.state, ctx.seat)) return false;
        break;
      }
      case "threeMethuselahsRemain":
        if (ctx.state.seats.filter((s) => !s.ousted).length < 3) return false;
        break;
      case "ifActionFailed":
        // "Only usable after resolution of an UNSUCCESSFUL action" (Zephyr).
        // `resolvedSuccess` is only false for an action that did not resolve —
        // a FIZZLE resolves unblocked and is recorded as successful, which is
        // what keeps this off a fizzle [ANK 20220218]. §4
        if (af.resolvedSuccess !== false) return false;
        break;
      case "afterBlocksDeclined":
        if (!af.declinedBlocks.includes(ctx.seat)) return false;
        break;
      case "asUndeadRecruit": {
        // "As an action to recruit or employ a WRAITH OR ZOMBIE is
        // announced": the ally is not in play yet, so the question is
        // about the announcing CARD, whose sub-types ride on the event.
        // "…is announced": the same window as `onlyAsAnnounced`.
        if (!asAnnouncedOpen(ctx, af)) return false;
        const ann =ctx.state.eventLog.find(
          (e) => e.type === "ActionAnnounced" && e.actionId === af.actionId,
        );
        const tags = ann && ann.type === "ActionAnnounced" ? (ann.cardTags ?? []) : [];
        if (!tags.includes("wraith") && !tags.includes("zombie")) return false;
        break;
      }
      case "actingIsUndeadAlly": {
        const acting = findMinion(ctx.state, af.acting);
        if (!acting || !isUndeadAlly(acting)) return false;
        break;
      }
      case "ifActionWouldSucceed":
        // p. 27 A.4: state C is "every Methuselah has passed" — the action
        // is going through and no block can still be declared.
        if (af.step !== "C") return false;
        break;
      case "onlyAsAnnounced":
        if (!asAnnouncedOpen(ctx, af)) return false;
        break;
      case "asAnnouncedOrBlockAttempt":
        // "[OBT] As above, but usable if a minion is attempting to block"
        // (Nightshades, Day Operation): the line above's as-announced
        // window, OR while a block attempt on this action is underway.
        // docs/hand-play-design.md §9.6 pattern C
        if (!asAnnouncedOpen(ctx, af) && !(ctx.blockAttempt && ctx.blockAttempt.actionId === af.actionId)) {
          return false;
        }
        break;
      case "afterResolutionByActor":
        // The window gate itself is structural (the option enumerator);
        // this only asserts we are actually in it.
        if (af.step !== "afterResolution") return false;
        break;
      case "afterResolutionByTarget":
        // The same window, for the seat the action was aimed AT.
        // docs/reading-the-outcome-design.md §2
        if (af.step !== "afterResolution") return false;
        if (af.target !== ctx.seat) return false;
        break;
      case "ifActionSucceeded":
        if (af.resolvedSuccess !== true) return false;
        break;
      case "ifActionBlocked":
        // "…if the action was BLOCKED" — not merely unsuccessful: a
        // cancelled or self-ended action was never blocked.
        if (af.resolvedSuccess !== false || af.blockedBy === null) return false;
        break;
      case "ifActionDirected":
        if (!af.directed || af.target === null) return false;
        break;
      case "targetHasTheEdge": {
        // "…directed at the METHUSELAH WITH THE EDGE" (Esteem). An action
        // reaches a seat two ways — a bleed names it, a rush names one of
        // its minions — and the Edge belongs to the seat either way.
        if (!af.directed) return false;
        const targetSeat =
          af.target ??
          (af.targetMinion ? findMinion(ctx.state, af.targetMinion)?.controller : undefined) ??
          null;
        if (targetSeat === null || ctx.state.edge !== targetSeat) return false;
        break;
      }
      case "ifBleedSucceeded":
        // "…if the bleed is successful (for 1 or more)" (Fever Pitch). What
        // the bleed WAS for, stamped as it resolved: re-deriving it here
        // reads a board the bleed has already changed (§6, wave 134).
        if (af.actionKind !== "bleed" || af.resolvedSuccess !== true) return false;
        if ((af.resolvedBleed ?? 0) < 1) return false;
        break;
      case "duringBlockAttempt":
      case "aboutToEnterCombat":
      case "byBlockingMinion":
        // A block attempt on this action is underway: the field the
        // `endAction` and `modifyStealth` effect gates read. Which minion
        // is attempting it is `byBlockingMinion`'s per-candidate half.
        // docs/hand-play-design.md §9.4 gap 1
        if (!ctx.blockAttempt || ctx.blockAttempt.actionId !== af.actionId) return false;
        break;
      case "notDuringOrAfterBlock":
        // [ANK 20260316]: not while a block is being attempted, nor once
        // one has succeeded (Mistaken Identity).
        if (ctx.blockAttempt && ctx.blockAttempt.actionId === af.actionId) return false;
        if (af.blockedBy) return false;
        break;
      case "onlyIfNoActionsYet": {
        // "Not usable if any NON-MANDATORY actions have been performed this
        // turn" (Uncontrolled Impulse). THIS action is already counted — it has
        // been announced — so the bar is "more than one".
        // docs/avoiding-the-block-design.md §2
        const tf = [...ctx.state.frames].reverse().find((f) => f.kind === "turn");
        const n = tf?.kind === "turn" ? (tf.nonMandatoryActions ?? 0) : 0;
        if (n > 1) return false;
        break;
      }
      case "byLockedMinion":
      case "alsoByLockedMinion":
      case "byTorporVampire":
      case "oncePerUnlockPhase":
      case "byVampire":
      case "onlyAtLongRange":
      case "onlyAtCloseRange":
      case "oncePerCombatAtSuperior":
      case "oncePerActionAtSuperior":
      case "onlyAfterFirstRound":
      case "onlyFirstRound":
      case "onlyVsVampire":
      case "onlyIfMoreBloodThanFoe":
      case "afterBlockResolution":
      case "whenYourVampireEntersCombat":
        break; // per-minion / combat rules, checked elsewhere
    }
  }
  return true;
}

/** "Requires a …" clauses: the playing vampire's title/sect/clan/capacity
 *  (docs/clan-sect-design.md §3). Allies (no clan/sect/title) fail any
 *  such requirement. */
export function meetsRequirements(m: MinionState, spec: CardSpec): boolean {
  return requirementRefusal(m, spec) === null;
}

/** `meetsRequirements` with its reason: the first clause `m` fails, or
 *  null. ONE function, so the reason and the refusal cannot drift
 *  (docs/meialua-ideas-design.md §4.6.1). */
export function requirementRefusal(m: MinionState, spec: CardSpec): Refusal | null {
  // "She can recruit a werewolf ally as if she met the requirements of
  // playing that card" (Petaniqua): every clause below is met for an ally
  // with a waived tag. docs/hand-play-design.md §12.5 path 3a
  if (spec.cardType === "ally") {
    const tags = spec.permanent?.tags ?? [];
    if (m.attached.some((p) => (p.statics.recruitsAsThoughRequired ?? []).some((t) => tags.includes(t)))) {
      return null;
    }
  }
  // "…as if he were a justicar" (Karl Schrekt) meets it too (§9.7).
  if (spec.requiresTitle && !meetsTitleAsThough(m, spec.requiresTitle)) {
    return { code: "title", detail: spec.requiresTitle.join(" or ") };
  }
  // "Requires a TITLED Camarilla vampire" — any title at all, which is
  // not the same question as `requiresTitle`'s named list. Listing the
  // eleven printed titles instead would be the Priority Contract trap in
  // reverse: a filter that silently narrows.
  if (spec.requiresTitled && m.title === null) return { code: "title", detail: "any title" };
  // "Requires a NON-STERILE …" (p. 42: "sterile vampires cannot perform
  // actions to put new vampires in play"). Nothing in the V5 pool grants
  // the trait, so this passes every vampire today — written because the
  // rulebook defines it and phase 7's importer is where it comes from.
  if (spec.requiresNonSterile && m.sterile === true) return { code: "other", detail: "non-sterile" };
  if (spec.requiresSect && (m.sect === null || !spec.requiresSect.includes(m.sect))) {
    return { code: "sect", detail: spec.requiresSect.join(" or ") };
  }
  // "…as if he were a Tremere" (Abraham Mellon) meets it too (§9.7).
  if (spec.requiresClan && !meetsClanAsThough(m, spec.requiresClan)) {
    return { code: "clan", detail: spec.requiresClan.join(" or ") };
  }
  if (spec.requiresCapacity !== undefined && capacityOf(m) < spec.requiresCapacity) {
    return { code: "capacity", detail: `${spec.requiresCapacity} or more` };
  }
  // "Requires a vampire with capacity 5 OR LESS" (Atonement) — the ceiling,
  // checked here beside the floor so a card with both is one question.
  if (spec.requiresMaxCapacity !== undefined && capacityOf(m) > spec.requiresMaxCapacity) {
    return { code: "capacity", detail: `${spec.requiresMaxCapacity} or less` };
  }
  // "Requires a (ready) VAMPIRE" (Surprise Influence, Sense the Savage
  // Way, Ghoul Escort) — an ally is a minion and may otherwise play
  // reactions or employ retainers. Found by the 2026-09-14 library audit.
  if (spec.requiresVampire && m.kind !== "vampire") return { code: "actor", detail: "vampire" };
  // "Only usable by a … minion WITH A GUN" (Suppressing Fire) — a card in
  // play on them, read off the tags the equipment compiler already sets.
  if (
    spec.requiresAttachedTag &&
    !m.attached.some((p) => spec.requiresAttachedTag!.some((t) => p.tags.includes(t)))
  ) {
    return { code: "other", detail: spec.requiresAttachedTag.join(" or ") };
  }
  // "The bearer cannot have … cards requiring Malkavian …" (Martinelli's
  // Ring): a retainer or equipment the player would put on THEMSELVES. A
  // retainer employed onto another minion asks the same question of that
  // minion at its own target list, and a card played on someone else is
  // allowed [LSJ 20080212]. docs/keepers-of-tradition-design.md §3
  if (
    (spec.cardType === "retainer" || spec.cardType === "equipment") &&
    !spec.employOnAnyMinion &&
    bearerBarsCard(m, specRequirement(spec))
  ) {
    return { code: "barred" };
  }
  return null;
}

/** "[cel] or [pre]": any one listed discipline unlocks the mode; a
 *  `{ all }` clause requires every listed discipline ("[pot][pre]",
 *  p. 7). */
/**
 * "Requires a ready Anarch" / "…a ready vampire with a city title" — a
 * condition on the METHUSELAH, not on any acting minion: you must control
 * a ready vampire matching every clause the card prints
 * (docs/lock-grant-locations-design.md §6).
 *
 * One helper for all three clauses, because `requiresControlledTitle` was
 * read in exactly one place — the polling branch — so **Papillon's and
 * Expulsion's title requirements were unenforced**. That is the
 * `meetsRequirements` bug again (CLAUDE.md): a requirement line checked at
 * some sites and not others, invisible to the fuzz because a too-permissive
 * option list looks exactly like a correct one.
 */
export function controllerMeetsRequirements(
  state: GameState,
  seatId: SeatId,
  spec: Pick<
    CardSpec,
    | "requiresControlledSect"
    | "requiresControlledClan"
    | "requiresControlledTitle"
    | "requiresControlledPath"
    | "requiresControlledCapacityAbove"
  >,
): boolean {
  return controllerRefusal(state, seatId, spec) === null;
}

/** `controllerMeetsRequirements` with its reason. With no ready vampire
 *  at all it is `actor`; otherwise the first clause failed by the ready
 *  vampire who met the most clauses (docs/meialua-ideas-design.md §4.6.1). */
export function controllerRefusal(
  state: GameState,
  seatId: SeatId,
  spec: Pick<
    CardSpec,
    | "requiresControlledSect"
    | "requiresControlledClan"
    | "requiresControlledTitle"
    | "requiresControlledPath"
    | "requiresControlledCapacityAbove"
  >,
): Refusal | null {
  const reqSect = spec.requiresControlledSect;
  const reqClan = spec.requiresControlledClan;
  const reqTitle = spec.requiresControlledTitle;
  const reqCapAbove = spec.requiresControlledCapacityAbove;
  // "Requires 2 OR MORE ready vampires who follow the Path of <x>"
  // (Privileged Position) — a COUNT, which the per-vampire walk below
  // cannot express, so it is its own test (docs/path-cards-design.md §4).
  const reqPath = spec.requiresControlledPath;
  if (reqPath) {
    const n = getSeat(state, seatId).minions.filter(
      (m) => m.kind === "vampire" && isReady(m) && m.path === reqPath.path,
    ).length;
    if (n < reqPath.count) {
      return { code: "other", detail: `${reqPath.count} ready vampires on the Path of ${reqPath.path}` };
    }
  }
  if (!reqSect && !reqClan && !reqTitle && reqCapAbove === undefined) return null;
  const ready = getSeat(state, seatId).minions.filter((m) => m.kind === "vampire" && isReady(m));
  if (ready.length === 0) return { code: "actor", detail: "ready vampire" };
  let best: { met: number; first: Refusal } | null = null;
  for (const m of ready) {
    const failed: Refusal[] = [];
    if (reqSect && (m.sect === null || !reqSect.includes(m.sect))) {
      failed.push({ code: "sect", detail: reqSect.join(" or ") });
    }
    // "YOU and Gem can play cards requiring a Ventrue": the controller's
    // master counts her as one (§9.7).
    if (reqClan && !meetsClanAsThough(m, reqClan, true)) {
      failed.push({ code: "clan", detail: reqClan.join(" or ") });
    }
    if (reqTitle && (m.title === null || !reqTitle.includes(m.title))) {
      failed.push({ code: "title", detail: reqTitle.join(" or ") });
    }
    if (reqCapAbove !== undefined && capacityOf(m) <= reqCapAbove) {
      failed.push({ code: "capacity", detail: `above ${reqCapAbove}` });
    }
    if (failed.length === 0) return null;
    const met = 4 - failed.length;
    if (best === null || met > best.met) best = { met, first: failed[0]! };
  }
  return best!.first;
}

/** Toy Chest Test's target: a vampire of the sect, below the capacity,
 *  put into play since `seat`'s last turn and never contested. ANY
 *  Methuselah's, ready or in torpor (owner, 2026-12-03). ONE predicate for
 *  the offer and the resolution. docs/brujah-antitribu-design.md §5.2 */
function recentVampireOk(
  state: GameState,
  m: MinionState,
  seat: SeatId,
  e: { sect: Sect; capacityBelow: number },
): boolean {
  return (
    m.kind === "vampire" &&
    m.sect === e.sect &&
    capacityOf(m) < e.capacityBelow &&
    m.contested !== true &&
    enteredPlaySinceLastTurn(state, m, seat)
  );
}

/**
 * The single per-minion gate on playing one mode of one card: the
 * Discipline requirement, plus any card on the minion that bars this card
 * BY NAME ("they cannot play cards named /Torn Signpost/", Preternatural
 * Strength).
 *
 * The name check lives here rather than beside `cannotPlayCardTypes` —
 * which is checked at the two recruit/employ sites — because the card it
 * bars is a COMBAT card, so the restriction has to reach every window a
 * minion can play in. Eleven call sites funnel through this function; one
 * of them learning a new rule and the other ten not is exactly how
 * `modifyVotes`/`restrictVotes` drifted (docs/ledger-closeout.md §2).
 */
/** `state` is optional for ONE caller: `modesPlayableBy`, a handler query
 *  asked outside any action, where the action-scoped bar cannot apply. */
export function canPlayMode(
  m: MinionState,
  mode: CardMode,
  spec: Pick<CardSpec, "name">,
  state: GameState | null,
): boolean {
  return modeRefusal(m, mode, spec, state) === null;
}

/** `canPlayMode` with its reason. The Discipline detail is the level and
 *  the codes, such as "superior ani" or "basic cel or pre"; the screen
 *  names them (docs/meialua-ideas-design.md §4.6.1). */
export function modeRefusal(
  m: MinionState,
  mode: CardMode,
  spec: Pick<CardSpec, "name">,
  state: GameState | null,
): Refusal | null {
  if (
    m.attached.some((p) => (p.statics.cannotPlayCardNames ?? []).includes(spec.name))
  ) {
    return { code: "barred" };
  }
  // "This vampire cannot play cards requiring Disciplines until the action
  // is complete" (Concoction of Vitality) — read off the live action frame,
  // so it ends with the action. A mode that requires no Discipline is not
  // barred. docs/tremere-antitribu-design.md §7.3
  if (mode.discipline !== null && state !== null) {
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind === "action" && af.disciplineCardsBarred?.includes(m.id)) return { code: "barred" };
  }
  if (disciplineOk(m, mode)) return null;
  const d = mode.discipline!;
  const codes =
    typeof d === "object" && !Array.isArray(d)
      ? d.all.join(" and ")
      : Array.isArray(d)
        ? d.join(" or ")
        : d;
  return { code: "discipline", detail: `${mode.level} ${codes}` };
}

/**
 * The Discipline requirement, met by what the minion HAS or by one "plays
 * as though" effect (`asThoughGrants`) — the only reader of those, so they
 * stay a play permission and never a Discipline [LSJ 19980303].
 *
 * An "all" requirement ([pot][pre]) missing ONE Discipline may have it
 * covered by one effect; missing two or more it is refused, because one
 * effect meets only one requirement [LSJ 20011217] and two effects cannot
 * be combined to meet a card missing more than one [LSJ 20020218]. Effects
 * never stack to superior [ANK 20180111]: each is asked on its own.
 * docs/tremere-antitribu-design.md §6.3
 */
function disciplineOk(m: MinionState, mode: CardMode): boolean {
  if (mode.discipline === null) return true;
  const has = disciplinesOf(m);
  const atLevel = (lvl: DisciplineLevel | undefined): boolean =>
    lvl !== undefined && (mode.level === "basic" || lvl === "superior");
  const hasAt = (d: string): boolean => atLevel(has[d]);
  const grants = asThoughGrants(m);
  const grantedAt = (d: string): boolean =>
    grants.some(
      (g) => (g.disciplines === "any" || g.disciplines.includes(d)) && atLevel(g.level),
    );
  if (typeof mode.discipline === "object" && !Array.isArray(mode.discipline)) {
    const missing = mode.discipline.all.filter((d) => !hasAt(d));
    return missing.length === 0 || (missing.length === 1 && grantedAt(missing[0]!));
  }
  const list = Array.isArray(mode.discipline) ? mode.discipline : [mode.discipline];
  return list.some((d) => hasAt(d) || grantedAt(d));
}

/** Which `PlayCostMod` types each spec card type counts as. A dual-typed
 *  card counts under BOTH halves of its printed type line, which is what
 *  makes "reaction cards cost +1" reach an Action Modifier/Reaction.
 *  docs/play-cost-design.md §2 */
const COST_TYPES_BY_CARD_TYPE: Record<CardSpec["cardType"], PlayCostCardType[]> = {
  action: ["action"],
  event: ["event"],
  actionModifier: ["actionModifier"],
  reaction: ["reaction"],
  modifierOrReaction: ["actionModifier", "reaction"],
  modifierOrCombat: ["actionModifier", "combat"],
  actionOrCombat: ["action", "combat"],
  combat: ["combat"],
  master: ["master"],
  equipment: ["equipment"],
  retainer: ["retainer"],
  ally: ["ally"],
  politicalAction: ["politicalAction"],
  // A crypt card has no printed LIBRARY type, so it counts under none.
  // That is what it should answer: "cards requiring Dominate cost +1"
  // and every other play-cost modifier is about cards you play, and a
  // vampire is never played (docs/crypt-plan.md §4).
  crypt: [],
};

/**
 * An action card's announced tags (`ActionAnnounced.cardTags`): its printed
 * `actionTags`, and `putsVampireInPlay` for a card that becomes a vampire
 * (The Embrace and its five kin — "actions to put vampires in play", João
 * Bilé, Azaneal, Jibade). Gather stays out: its vampire moves later, in the
 * influence phase. ONE helper for the handler, which payment reads, and for
 * `costOf`, the gate: the gate read the spec's permanent tags alone, so
 * Azaneal's discount was charged but never reachable.
 * docs/hand-play-design.md §12.5 path 2
 */
function actionTagsOf(spec: CardSpec): string[] {
  const tags = [...(spec.actionTags ?? [])];
  const becomes = spec.modes.some((m) => m.effects.some((e) => e.kind === "becomesVampire"));
  if (spec.cardType === "action" && becomes && !tags.includes("putsVampireInPlay")) tags.push("putsVampireInPlay");
  return tags;
}

/**
 * What a card costs the given minion to play right now — the printed cost
 * put through `playCostFor` (docs/play-cost-design.md §3). Every
 * affordability gate in this file calls this rather than reading
 * `spec.bloodCost`, so a surcharge cannot let a minion announce something
 * it can no longer pay for and a discount is reachable in exactly the
 * case it exists for.
 */
function costOf(
  spec: CardSpec,
  ctx: PlayContext,
  minion: MinionState | null,
  mode?: CardMode,
  /** The minion this play would TARGET (a master's attach target), for
   *  modifiers keyed to the target rather than the payer (design §2). */
  target?: MinionId | null,
): { blood: number; pool: number } {
  const types = [...COST_TYPES_BY_CARD_TYPE[spec.cardType]];
  if (mode && combatWindowFor(mode) === "combat.chooseStrike") types.push("strike");
  // A bleed action card's announcement costs Tainted Vitae's blood on top
  // of the card's own, which is paid later, at resolution (p. 27) — so the
  // GATE asks for both and the payment sites each charge their own.
  // docs/hunt-success-design.md §3
  const announceTax =
    minion && mode?.effects.some((e) => e.kind === "actionBleed")
      ? // …and Tryphosa's surcharge, owed on success (malkavian-design §6.2).
        bleedGateBlood(ctx.state, minion, preyOf(ctx.state, minion.controller))
      : 0;
  const price = playCostFor(
    ctx.state,
    {
      name: spec.name,
      bloodCost: spec.bloodCost,
      poolCost: spec.poolCost ?? 0,
      types,
      requires: mode ? modeDisciplines(mode) : [],
      requiresClans: spec.requiresClan ?? [],
      tags: [...(spec.permanent?.tags ?? []), ...(spec.cardType === "action" ? actionTagsOf(spec) : [])],
    },
    minion,
    ctx.action,
    ctx.combat,
    target,
    ctx.seat,
  );
  return { blood: price.blood + announceTax, pool: price.pool };
}

// ---------------------------------------------------------------------------
// The shared gates, for a HAND-WRITTEN handler (docs/meialua-ideas-design.md
// §4.6.1). A handler that builds its own option list never reached
// `canPlayMode` or `costOf`, so 51 of them re-spelled a Discipline check and
// read their printed cost — and missed Concoction of Vitality's bar, the
// "cannot play cards named" bar, "plays as though" grants and every
// play-cost modifier. These read the handler itself, so the gate prices a
// play exactly as the engine's payment (`priceOf`) will.
// ---------------------------------------------------------------------------

/** What a hand-written handler's card costs `minion` to play right now:
 *  `priceOf`'s own assembly (`pricedCardOf`) put through `playCostFor`. */
export function handPlayCost(
  ctx: PlayContext,
  handler: CardHandler,
  minion: MinionState | null,
  mode: DisciplineLevel | null,
  target?: MinionId | null,
): { blood: number; pool: number } {
  return playCostFor(
    ctx.state,
    pricedCardOf(handler, mode, undefined),
    minion,
    ctx.action,
    ctx.combat,
    target,
    ctx.seat,
  );
}

/** May `m` play this mode of a hand-written minion card, and pay for it?
 *  `canPlayMode`'s bars and Discipline, then the price, with pool read as
 *  the compiled minion-card gates read it (`seat.pool < cost.pool`). The
 *  card's own requirement line stays the handler's to check. */
export function handMinionCanPlay(
  ctx: PlayContext,
  handler: CardHandler,
  m: MinionState,
  level: DisciplineLevel,
  discipline: CardMode["discipline"],
  target?: MinionId | null,
): boolean {
  if (refused(ctx, modeRefusal(m, { level, discipline, effects: [] }, handler, ctx.state))) {
    return false;
  }
  const cost = handPlayCost(ctx, handler, m, level, target);
  if (m.blood >= cost.blood && getSeat(ctx.state, ctx.seat).pool >= cost.pool) return true;
  refuse(ctx, "cost");
  return false;
}

/** Can the seat pay for a hand-written MASTER? "Only a Methuselah with
 *  enough pool can play a card with a pool cost" (p. 9), and paying the
 *  last of it is legal and ousts them (p. 44; owner ruling 2026-12-05). */
export function handMasterAffordable(
  ctx: PlayContext,
  handler: CardHandler,
  target?: MinionId | null,
): boolean {
  if (getSeat(ctx.state, ctx.seat).pool >= handPlayCost(ctx, handler, null, null, target).pool) {
    return true;
  }
  refuse(ctx, "cost");
  return false;
}

/**
 * The Disciplines a mode REQUIRES, flattened out of all three shapes of
 * `CardMode.discipline` — the enabling query behind every "cards
 * requiring X" effect (docs/discipline-filtered-design.md §2).
 *
 * Note that `{ all: [...] }` and a plain array flatten the same way here.
 * That is deliberate: the question these cards ask is "does this card
 * require Fortitude at all", not "how do its requirements combine".
 */
/** Everything a spec-compiled card requires, as "cards requiring X" asks
 *  it: its clan requirement and every Discipline any of its modes needs. */
export function specRequirement(spec: CardSpec): CardRequirement {
  return {
    clans: spec.requiresClan ?? [],
    disciplines: [...new Set(spec.modes.flatMap((md) => modeDisciplines(md)))],
  };
}

export function modeDisciplines(mode: CardMode): string[] {
  if (mode.discipline === null) return [];
  if (typeof mode.discipline === "object" && !Array.isArray(mode.discipline)) {
    return [...mode.discipline.all];
  }
  return Array.isArray(mode.discipline) ? [...mode.discipline] : [mode.discipline];
}

/** Does this mode's Discipline requirement collide with a "cannot be
 *  prevented by cards requiring X" restriction on the damage? */
function blockedByNoPrevent(mode: CardMode, pd: { noPreventBy?: string[] }): boolean {
  if (!pd.noPreventBy?.length) return false;
  return modeDisciplines(mode).some((d) => pd.noPreventBy!.includes(d));
}

export function hasLimitedBleedIncrease(state: GameState, af: ActionFrame): boolean {
  // "(limited)": an action modifier cannot increase the bleed if it is
  // already being increased by another modifier (p. 20). An action card's
  // own bonus (Govern) does not count — its event carries limited: false.
  // The hand window's limited bleed tool is asked the same question and
  // writes the same event (docs/hand-play-design.md §9.4).
  return state.eventLog.some(
    (ev) =>
      ev.type === "BleedAmountModified" &&
      ev.actionId === af.actionId &&
      ev.limited &&
      ev.delta > 0,
  );
}

/**
 * Every way this minion could pay a play's cost using counters on cards
 * in play (docs/cost-sources-design.md §4). The first entry is always
 * "pay it all yourself", so the plain option keeps its usual id and
 * prefix-matching traces are unaffected. Each entry reports what the
 * player still owes, so the caller applies its normal affordability
 * check to that instead of the printed cost.
 */
export function paymentSplits(
  ctx: PlayContext,
  minion: MinionState,
  cost: { blood: number; pool: number },
  cardType: "action" | "equipment",
): Array<{ params: Record<string, string>; blood: number; pool: number }> {
  const splits = [{ params: {} as Record<string, string>, ...cost }];
  if (cost.blood === 0 && cost.pool === 0) return splits;
  // "THE VAMPIRE WITH THIS CARD can use these counters" (Trophy: Wealth):
  // a source on the paying minion itself, beside the seat's own.
  for (const entry of [...getSeat(ctx.state, ctx.seat).permanents, ...minion.attached]) {
    const src = entry.costSource;
    if (!src || src.for !== cardType) continue;
    if (src.clan !== undefined && minion.clan !== src.clan) continue;
    // "…can lock this location to use those counters": a locked source
    // has nothing left to offer this turn.
    if (src.locks && entry.locked) continue;
    // A FLAT source (The Line) pays its fixed amount; a counter source pays
    // what is on it. The same read the spend makes, so the two cannot differ.
    const available = costSourceAvailable(entry);
    const payable =
      (src.pays.includes("blood") ? cost.blood : 0) +
      (src.pays.includes("pool") ? cost.pool : 0);
    for (let n = 1; n <= Math.min(available, payable); n++) {
      // Blood first when the source pays both — the cheaper resource to
      // a Methuselah is their vampire's blood, and no card in the pool
      // has a cost on both sides anyway.
      const blood = src.pays.includes("blood") ? Math.min(n, cost.blood) : 0;
      splits.push({
        params: { payFrom: `${entry.card.id}/${blood}/${n - blood}` },
        blood: cost.blood - blood,
        pool: cost.pool - (n - blood),
      });
    }
  }
  return splits;
}

function makeOption(
  spec: CardSpec,
  card: CardInstance,
  minion: MinionState,
  mode: CardMode,
  params: Record<string, string>,
): LegalOption {
  const extras = Object.values(params);
  const tags = mode.variant ? [mode.variant, ...extras] : extras;
  return {
    // Minion, variant, params, and card-instance ids keep option ids
    // unique across minions, printed variants, targets, and copies.
    id: playOptionId(spec.name, mode.level, minion.id, ...tags, card.id),
    kind: "playCard",
    label: `${spec.name} (${mode.level}${mode.variant ? ` ${mode.variant}` : ""}) — ${minion.name}${
      extras.length > 0 ? ` → ${extras.join(", ")}` : ""
    }`,
    card: card.id,
    name: spec.name,
    minion: minion.id,
    mode: mode.level,
    params: mode.variant ? { ...params, variant: mode.variant } : params,
  };
}

// ---------------------------------------------------------------------------
// "…from your hand (requirements and cost apply as normal)"
// docs/play-from-hand-design.md
// ---------------------------------------------------------------------------

/**
 * Every way a `playFromHand` effect can be satisfied right now: which
 * card in hand, on which bearer, in which printed version, and how it is
 * paid for. The answer rides in the option id (`from` / `fmode` / `fpay`
 * / `fblood`), so the whole choice is fixed at play time with no extra
 * decision point — the seat playing the card is already being asked.
 *
 * "Requirements apply as normal" is honoured by asking the incoming
 * card's own handler (`modesPlayableBy`, `isUnique`, `costTypes`,
 * `requiresDisciplines`), never by re-deriving them here. What is
 * deliberately NOT checked is `canAct` and the one-action-per-turn rule:
 * those gate taking an ACTION, and none of this family is one — three of
 * the five are played mid-combat, where the bearer is necessarily locked
 * (design §6).
 */
export function playFromHandChoices(
  ctx: PlayContext,
  filter: PlayFromHandFilter,
  defaultBearer: MinionState | null,
): Array<{ params: Record<string, string>; label: string }> {
  const seat = getSeat(ctx.state, ctx.seat);
  const bearers: MinionState[] = filter.actor
    ? seat.minions.filter(
        (m) =>
          m.kind === "vampire" &&
          isReady(m) &&
          (!filter.actor?.unlockedOnly || !m.locked) &&
          (!filter.actor?.sect || m.sect === filter.actor.sect),
      )
    : defaultBearer
      ? [defaultBearer]
      : [];
  const out: Array<{ params: Record<string, string>; label: string }> = [];
  // The pile: the hand, or each ash heap the filter reaches (hand play
  // §12.10.4), with the seat whose heap it is.
  const heap = filter.ashHeap;
  const pile: Array<{ card: CardInstance; heap: SeatId | null }> = heap
    ? ctx.state.seats
        .filter((s) => !s.ousted && (heap.seats === "any" || s.id !== ctx.seat))
        .flatMap((s) => (s.ashHeap ?? []).map((card) => ({ card, heap: s.id })))
    : seat.hand.map((card) => ({ card, heap: null }));
  for (const bearer of bearers) {
    for (const { card, heap: heapSeat } of pile) {
      const h = ctx.registry[card.name];
      if (!h) continue;
      const types = h.costTypes?.(null, undefined) ?? [];
      if (!filter.types.some((t) => types.includes(t))) continue;
      // "a melee weapon", "an animal retainer" — printed sub-types the
      // permanent already carries as tags.
      const tags = h.permanentTags ?? [];
      if ((filter.tags ?? []).some((t) => !tags.includes(t))) continue;
      // "a NON-UNIQUE equipment" (Contraband) — the printed keyword, a
      // different question from whether this seat already has a copy.
      if (filter.nonUniqueOnly && h.isUnique) continue;
      // "a non-unique NON-LOCATION equipment" (Grasp the Ghostly).
      if (filter.nonLocationOnly && tags.includes("location")) continue;
      // "The weapon cannot inflict (WITH A REGULAR STRIKE) aggravated
      // damage or 4 or more damage" (Concealed Weapon, §4). A card with
      // no weapon profile at all is not a weapon, and the `tags` filter
      // above has already excluded it; these two only ever narrow.
      if (filter.maxDamage !== undefined && (h.weaponProfile?.damage ?? 0) > filter.maxDamage) {
        continue;
      }
      if (filter.noAggravated && h.weaponProfile?.aggravated) continue;
      if (bearerRefuses(ctx.state, ctx.seat, bearer, h, card.name, tags, types)) continue;
      // "It can't replay a card playable once a game" [LSJ 20040518].
      if (heap?.noOncePerGame && h.oncePerGameName !== undefined) continue;
      // A card MOVED from an ash heap ignores requirements and comes in at
      // its inferior version; Filchware's equip action keeps them.
      const ignores = heap !== undefined && !heap.requirementsApply;
      const playable = h.modesPlayableBy?.(bearer, filter.ignoreRequirements || ignores) ?? [];
      const modes = ignores && playable.includes("basic") ? (["basic"] as const) : playable;
      for (const mode of modes) {
        const printed = playCostFor(
          ctx.state,
          {
            name: h.name,
            bloodCost: h.bloodCost,
            poolCost: h.poolCost ?? 0,
            types,
            requires: h.requiresDisciplines?.(mode, undefined) ?? [],
          },
          bearer,
          ctx.action,
          ctx.combat,
          bearer.id,
          ctx.seat,
        );
        // Kiss of Lachesis: half the cost from your own ash heap, none from
        // another's; Grasp the Ghostly: none (hand play §12.10.4).
        const cost =
          heap?.cost === "free" || (heap?.cost === "halfOwnFreeOthers" && heapSeat !== ctx.seat)
            ? { ...printed, pool: 0, blood: 0 }
            : heap?.cost === "halfOwnFreeOthers"
              ? { ...printed, ...halvedCost(printed) }
              : // Filchware's Pawn Shop: +1 pool from your own ash heap.
                heap?.ownSurcharge && heapSeat === ctx.seat
                ? { ...printed, pool: printed.pool + heap.ownSurcharge }
                : printed;
        // "…otherwise, the action costs 1 less pool or blood" (Filchware's).
        const cutRule = heap?.othersCut && heapSeat !== ctx.seat ? heap.othersCut : filter.costCut;
        // "The weapon CANNOT COST 3 OR MORE POOL" (Concealed Weapon, §4)
        // — measured on `cost`, the figure this bearer would actually
        // pay, which is what the ruling asks for: Black Cat's reduction
        // is not limited to cards "played", so it counts, and Centralized
        // Background Check's increase counts the other way
        // [LSJ 20040701] [ANK 20181216].
        if (filter.maxPoolCost !== undefined && cost.pool > filter.maxPoolCost) continue;
        // "…can pay up to half the cost rounded down with their blood"
        // (Contraband superior): one option per legal split.
        // "…reduced by 1 pool OR by up to 2 blood" (Jack of Both Sides):
        // one option per resource the card costs, the cut capped at it.
        for (const cut of costCuts(cutRule, cost)) {
          const pool = cost.pool - cut.pool;
          const bloodCost = cost.blood - cut.blood;
          const maxBlood = filter.halfCostInBlood ? Math.floor(pool / 2) : 0;
          for (let b = 0; b <= maxBlood; b++) {
            if (bearer.blood < bloodCost + b) continue;
            if (seat.pool < pool - b) continue; // p. 9: enough pool, the last of it included
            const params: Record<string, string> = { from: card.id, fmode: mode ?? "-" };
            // The seat whose ash heap the card is in (§12.10.4).
            if (heapSeat !== null) params["fheap"] = heapSeat;
            // Only a card that CHOOSES its bearer records one; for the rest
            // it is the playing minion, already in the option id.
            if (filter.actor) params["fbearer"] = bearer.id;
            if (b > 0) params["fblood"] = String(b);
            // One param, its resource in the value: an option id carries
            // values only, and "1 pool less" must not read as "1 blood less".
            if (cut.pool > 0) params["fcut"] = `pool${cut.pool}`;
            if (cut.blood > 0) params["fcut"] = `blood${cut.blood}`;
            const cutLabel =
              cut.pool > 0 ? `, ${cut.pool} pool less` : cut.blood > 0 ? `, ${cut.blood} blood less` : "";
            out.push({
              params,
              label: `${card.name}${mode ? ` (${mode})` : ""}${heapSeat !== null ? ` from ${heapSeat}'s ash heap` : ""} on ${bearer.name}${
                b > 0 ? `, ${b} blood` : ""
              }${cutLabel}`,
            });
          }
        }
      }
    }
  }
  return out;
}

/** Move the minion card chosen as `aheap`/`acard` (hand play §12.10.4
 *  build 2), if it is still there and still qualifies: the list is
 *  re-derived, since the card may have left the ash heap in between. */
function applyAshRevive(ops: EngineOps, revive: AshRevive, seat: SeatId, params: Record<string, string>): void {
  const heap = params["aheap"];
  const cardId = params["acard"];
  if (!heap || !cardId) return;
  const ok = ashReviveChoices(ops.state, ops.registry, seat, revive).some((f) => f.heap === heap && f.card.id === cardId);
  if (!ok) return;
  ops.moveMinionFromAshHeap(seat, heap, cardId, {
    region: revive.region,
    blood: revive.blood,
    locked: revive.lock === true,
  });
}

/** "A vampire who has committed diablerie since your last turn" — every
 *  seat's, yours included (Carlton Van Wyk). The window is the one
 *  `committedDiablerieSinceLastTurn` already keeps [LSJ 20020429]. */
function diableristsSince(state: GameState, seat: SeatId): MinionState[] {
  return state.seats.flatMap((s) =>
    s.minions.filter(
      (m) => m.kind === "vampire" && committedDiablerieSinceLastTurn(state, m, seat),
    ),
  );
}

/**
 * "Search your library and/or hand for a \<sub-type\> ally HE COULD PLAY …
 * and pay its cost as normal" (Antonio d'Erlette). The candidates, read on
 * the BEARER: the ally's requirements through `modesPlayableBy` (the same
 * gate a hand play uses), whatever refuses an incoming card, and a price
 * this bearer and seat can pay — cost cuts included [LSJ 20090920-2],
 * since `playCostFor` is the figure `playCardFromHand` will charge.
 * One per card, in the pile it is in.
 */
export function allyFetchCandidates(
  state: GameState,
  registry: HandlerRegistry,
  seatId: SeatId,
  bearer: MinionState,
  /** The printed sub-type an ally must carry (Antonio d'Erlette), or
   *  `"retainer"` for any retainer (Trophy: Retainers). */
  tag: string,
): Array<{ card: CardInstance; zone: "hand" | "library"; mode: DisciplineLevel | null }> {
  const seat = getSeat(state, seatId);
  const out: Array<{ card: CardInstance; zone: "hand" | "library"; mode: DisciplineLevel | null }> =
    [];
  for (const [zone, pile] of [
    ["hand", seat.hand],
    ["library", seat.library],
  ] as const) {
    for (const card of pile) {
      const h = registry[card.name];
      const tags = h?.permanentTags ?? [];
      if (!h || (tag === "retainer" ? !h.isRetainer : !h.isAlly || !tags.includes(tag))) continue;
      const types = h.costTypes?.(null, undefined) ?? [];
      if (bearerRefuses(state, seatId, bearer, h, card.name, tags, types)) continue;
      for (const mode of h.modesPlayableBy?.(bearer) ?? []) {
        const cost = playCostFor(
          state,
          {
            name: h.name,
            bloodCost: h.bloodCost,
            poolCost: h.poolCost ?? 0,
            types,
            requires: h.requiresDisciplines?.(mode, undefined) ?? [],
          },
          bearer,
          null,
          null,
          bearer.id,
          seatId,
        );
        if (bearer.blood < cost.blood) continue;
        if (seat.pool < cost.pool) continue; // p. 9: enough pool, the last of it included
        out.push({ card, zone, mode });
        break;
      }
    }
  }
  return out;
}

/** What refuses an incoming permanent whatever brought it in — from the
 *  hand (`playFromHandChoices`) or out of the library (Alastor's fetch) —
 *  so the two cannot disagree. */
function bearerRefuses(
  state: GameState,
  seat: SeatId,
  bearer: MinionState,
  h: CardHandler,
  cardName: string,
  tags: string[],
  types: PlayCostCardType[],
): boolean {
  // Own-copy uniqueness, and "a minion can have only one vehicle".
  if (h.isUnique && seatControlsCopy(state, seat, cardName)) return true;
  if (tags.includes("vehicle") && bearer.attached.some((p) => p.tags.includes("vehicle"))) {
    return true;
  }
  // "This vampire cannot recruit allies or employ retainers" (Depravity) —
  // a restriction on the BEARER, matched against the incoming card's
  // printed type.
  return bearer.attached.some((p) =>
    (p.statics.cannotPlayCardTypes ?? []).some((t) => types.includes(t)),
  );
}

/**
 * "Search your library for an equipment card and put this card and the
 * equipment on the chosen vampire (ignore requirements; shuffle
 * afterward); pay half the cost rounded down of the equipment" (Alastor).
 * One option per card the search could find and pay for; the requirement
 * waiver is the hand version's `modesPlayableBy(bearer, true)`, and a card
 * with a discipline version comes in as its INFERIOR one [RBK equip]. The
 * chosen vampire pays a blood cost [LSJ 20040518] and the caller a pool
 * cost, the last of it included (p. 9; owner ruling 2026-12-05).
 * docs/equipment-rush-design.md §3
 */
function fetchEquipmentChoices(
  state: GameState,
  registry: HandlerRegistry,
  seatId: SeatId,
  bearer: MinionState,
): Array<{ card: CardInstanceId; name: string; mode: DisciplineLevel | null; cost: { blood: number; pool: number } }> {
  const seat = getSeat(state, seatId);
  const out: Array<{ card: CardInstanceId; name: string; mode: DisciplineLevel | null; cost: { blood: number; pool: number } }> = [];
  for (const card of seat.library) {
    if (!searchMatches(card, registry, ["equipment"], false)) continue;
    const h = registry[card.name];
    if (!h) continue;
    const modes = h.modesPlayableBy?.(bearer, true) ?? [];
    if (modes.length === 0) continue;
    const mode = modes.includes("basic") ? "basic" : (modes[0] ?? null);
    const types = h.costTypes?.(mode, undefined) ?? [];
    if (bearerRefuses(state, seatId, bearer, h, card.name, h.permanentTags ?? [], types)) continue;
    const full = playCostFor(
      state,
      {
        name: h.name,
        bloodCost: h.bloodCost,
        poolCost: h.poolCost ?? 0,
        types,
        requires: h.requiresDisciplines?.(mode, undefined) ?? [],
      },
      bearer,
      null,
      null,
      bearer.id,
      seatId,
    );
    const cost = halvedCost(full);
    if (bearer.blood < cost.blood) continue;
    if (seat.pool < cost.pool) continue; // p. 9: enough pool, the last of it included
    out.push({ card: card.id, name: card.name, mode, cost });
  }
  return out;
}

/** Apply a `playFromHand` choice recorded in the option params. Exported
 *  for a hand vampire's before-range equip (§12.5 path 3b). */
export function applyPlayFromHand(
  ops: EngineOps,
  filter: PlayFromHandFilter,
  seat: SeatId,
  defaultBearer: MinionId | null,
  params: Record<string, string>,
): void {
  const cardId = params["from"];
  if (!cardId) throw new Error("playFromHand: no card chosen");
  const bearer = filter.actor ? params["fbearer"] : defaultBearer;
  if (!bearer) throw new Error("playFromHand: no bearer");
  // "Lock a ready unlocked Anarch you control" (Piper) — the price of
  // doing it without an action.
  if (filter.actor?.lock) ops.emit({ type: "MinionLocked", minion: bearer });
  const mode = params["fmode"];
  const blood = Number(params["fblood"] ?? 0);
  // The cut chosen with the card (Jack of Both Sides), only where the
  // filter prints one.
  // From an ash heap (hand play §12.10.4): moved, at the filter's price.
  const heap = filter.ashHeap;
  const heapSeat = params["fheap"];
  if (heap && !heapSeat) throw new Error("playFromHand: no ash heap chosen");
  // The cut chosen with the card (Jack of Both Sides; Filchware's from
  // another's ash heap), only where the filter prints one.
  const cutRule = heap?.othersCut && heapSeat !== seat ? heap.othersCut : filter.costCut;
  const cut = cutRule ? /^(pool|blood)(\d+)$/.exec(params["fcut"] ?? "") : null;
  const cutPool = cut?.[1] === "pool" ? Number(cut[2]) : 0;
  const cutBlood = cut?.[1] === "blood" ? Number(cut[2]) : 0;
  // It can have left the ash heap since announcement: the move fails.
  if (heap && !ops.state.seats.find((s) => s.id === heapSeat)?.ashHeap?.some((c) => c.id === cardId)) return;
  const price =
    heap?.cost === "free" || (heap?.cost === "halfOwnFreeOthers" && heapSeat !== seat)
      ? { free: true }
      : heap?.cost === "halfOwnFreeOthers"
        ? { halfCost: true }
        : heap?.ownSurcharge && heapSeat === seat
          ? { surcharge: heap.ownSurcharge }
          : {};
  ops.playCardFromHand({
    cardId,
    seat,
    minion: bearer,
    mode: mode === "-" || mode === undefined ? null : (mode as "basic" | "superior"),
    ...(blood > 0 ? { blood } : {}),
    ...(cutPool > 0 || cutBlood > 0 ? { cut: { pool: cutPool, blood: cutBlood } } : {}),
    ...(heap && heapSeat
      ? {
          from: { zone: "ashHeap" as const, seat: heapSeat },
          ...price,
          ...(heap.counters !== undefined ? { counters: heap.counters } : {}),
          ...(heap.statics ? { statics: heap.statics } : {}),
        }
      : {}),
  });
}

/** Every `k`-sized subset of `xs`, in order — one option per way of
 *  paying a cost spent in specific cards ("discard two master cards").
 *  Empty when `xs` is too short, which is what makes an unpayable
 *  ability un-enumerable. */
function combinations<T>(xs: T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i <= xs.length - k; i++) {
    for (const rest of combinations(xs.slice(i + 1), k - 1)) {
      out.push([xs[i]!, ...rest]);
    }
  }
  return out;
}

/** "Choose X ready unlocked Anarchs you control" — every non-empty subset,
 *  because X is the player's choice and decides how many points there are
 *  (Revolutionary Council). docs/last-buildable-design.md §4 */
function nonEmptySubsets<T>(xs: T[]): T[][] {
  const out: T[][] = [];
  for (let k = 1; k <= xs.length; k++) out.push(...combinations(xs, k));
  return out;
}

/**
 * "The FIRST equipment you find in your library, working down from the
 * top" (Vast Wealth) — the one search in the pool with no choice in it,
 * because the card names the card by POSITION. Still shuffles (p. 14).
 */
/** "The cost of that card is reduced by 1 pool or by up to 2 blood": one
 *  cut per resource the card costs, each capped at what it costs, so the
 *  cost never goes below 0. A card that costs neither, or no printed cut,
 *  gets the one answer with nothing taken off. */
function costCuts(
  cut: { pool: number; blood: number } | undefined,
  cost: { pool: number; blood: number },
): Array<{ pool: number; blood: number }> {
  const out: Array<{ pool: number; blood: number }> = [];
  if (cut) {
    if (cut.pool > 0 && cost.pool > 0) out.push({ pool: Math.min(cut.pool, cost.pool), blood: 0 });
    if (cut.blood > 0 && cost.blood > 0) out.push({ pool: 0, blood: Math.min(cut.blood, cost.blood) });
  }
  if (out.length === 0) out.push({ pool: 0, blood: 0 });
  return out;
}

/**
 * Every card a resolved search into play can find (Magic of the Smith,
 * The Summoning, Children of Stone; p. 48). "Requirements and cost apply
 * as normal": the printed type and sub-types, a version this bearer could
 * play, whatever refuses an incoming card (`bearerRefuses`, the question
 * `playFromHandChoices` asks), and a price after any cut that the bearer
 * and seat can pay. One per card and cut, in the pile it is in.
 * docs/hand-play-design.md §12.5 path 3c
 */
function searchFinds(
  state: GameState,
  registry: HandlerRegistry,
  seatId: SeatId,
  bearer: MinionState,
  eff: Extract<EffectPrimitive, { kind: "searchEquip" }>,
): Array<{
  card: CardInstance;
  zone: "library" | "hand";
  mode: DisciplineLevel | null;
  cut: { pool: number; blood: number } | null;
}> {
  const seat = getSeat(state, seatId);
  const out: ReturnType<typeof searchFinds> = [];
  const piles: Array<["library" | "hand", CardInstance[]]> = [
    ["library", seat.library],
    ...(eff.alsoHand ? [["hand", seat.hand] as ["hand", CardInstance[]]] : []),
  ];
  for (const [zone, pile] of piles) {
    for (const card of pile) {
      if (!searchFound(card, registry, eff)) continue;
      const h = registry[card.name]!;
      // A master's own kinds first: a bespoke master handler can carry
      // `permanentTags` without its exclusivity key (Secure Haven's haven).
      const tags = h.masterTags?.() ?? h.permanentTags ?? [];
      // "…if the location is a HAVEN, you may put it on this vampire
      // instead" (Goblinism): the rest of its finds only go to the hand.
      if (eff.toHand && !eff.toHand.intoPlayTags.some((t) => tags.includes(t))) continue;
      // A master goes in only where `playCardFromHand` can place it.
      if (h.isMasterCard && !h.masterEntry?.(state, seatId, bearer)) continue;
      const mode = (h.modesPlayableBy?.(bearer) ?? [])[0];
      if (mode === undefined) continue;
      const types = h.costTypes?.(mode, undefined) ?? [];
      if (bearerRefuses(state, seatId, bearer, h, card.name, tags, types)) continue;
      const cost = playCostFor(
        state,
        {
          name: h.name,
          bloodCost: h.bloodCost,
          poolCost: h.poolCost ?? 0,
          types,
          requires: h.requiresDisciplines?.(mode, undefined) ?? [],
        },
        bearer,
        null,
        null,
        bearer.id,
        seatId,
      );
      for (const cut of costCuts(eff.costCut, cost)) {
        // p. 9: enough pool, the last of it included.
        if (bearer.blood < cost.blood - cut.blood || seat.pool < cost.pool - cut.pool) continue;
        out.push({ card, zone, mode, cut: cut.pool > 0 || cut.blood > 0 ? cut : null });
      }
    }
  }
  return out;
}

/** Does this card answer the search's printed description: its type, its
 *  name where the card names them (Bindusara), and its sub-types
 *  (a gargoyle creature retainer, a location)? A master's kinds come from
 *  `masterTags`, since a master carries no `permanentTags`. */
function searchFound(
  card: CardInstance,
  registry: HandlerRegistry,
  eff: Extract<EffectPrimitive, { kind: "searchEquip" }>,
): boolean {
  if (!searchMatches(card, registry, eff.cardTypes, false)) return false;
  if (eff.names && !eff.names.includes(card.name)) return false;
  const h = registry[card.name]!;
  const tags = h.masterTags?.() ?? h.permanentTags ?? [];
  return (eff.tags ?? []).every((t) => tags.includes(t));
}

/**
 * The resolved search's answers and their effect (p. 48), for a card
 * whose action searches (`searchEquip`) and for a hand vampire whose
 * action does (Bindusara). `effFor` reads the version played off the
 * frame. Every answer is fixed here: into play, priced as normal
 * (`searchFinds`); to the hand, shown, where the card prints it
 * (Goblinism); or nothing. The library is shuffled whatever is found.
 */
export function searchChoice(
  cardName: string,
  effFor: (params: Record<string, string>) => Extract<EffectPrimitive, { kind: "searchEquip" }>,
): {
  options: (frame: ChoiceFrame, state: GameState, registry: HandlerRegistry) => LegalOption[];
  apply: (frame: ChoiceFrame, choice: Extract<LegalOption, { kind: "answerChoice" }>, ops: EngineOps) => void;
} {
  return {
    options: (frame, state, registry) => {
      const eff = effFor(frame.params);
      const bearer = findMinion(state, frame.params["minion"] ?? "");
      const out: LegalOption[] = [];
      for (const f of bearer ? searchFinds(state, registry, frame.seat, bearer, eff) : []) {
        const h = registry[f.card.name]!;
        const verb = h.isAlly
          ? "Recruit"
          : h.isRetainer
            ? "Employ"
            : h.isMasterCard
              ? h.masterEntry?.(state, frame.seat, bearer!)?.attaches
                ? `Put on ${bearer!.name}:`
                : "Put in play:"
              : "Equip with";
        // One param, its resource in the value, as `playFromHandChoices`.
        const fcut = f.cut ? (f.cut.pool > 0 ? `pool${f.cut.pool}` : `blood${f.cut.blood}`) : null;
        out.push({
          id: `choice:${cardName}:${frame.cardId}:searchEquip:${f.card.id}${fcut ? `:${fcut}` : ""}`,
          kind: "answerChoice",
          label: `${verb} ${f.card.name}${f.zone === "hand" ? " from your hand" : ""}${
            f.cut ? (f.cut.pool > 0 ? `, ${f.cut.pool} pool less` : `, ${f.cut.blood} blood less`) : ""
          }`,
          params: { pick: f.card.id, zone: f.zone, fmode: f.mode ?? "-", ...(fcut ? { fcut } : {}) },
        });
      }
      // "Show it to the other players and put it in your hand" (Goblinism):
      // any find, with no requirement or cost, since it isn't played.
      if (eff.toHand) {
        for (const c of getSeat(state, frame.seat).library) {
          if (!searchFound(c, registry, eff)) continue;
          out.push({
            id: `choice:${cardName}:${frame.cardId}:searchEquip:${c.id}:hand`,
            kind: "answerChoice",
            label: `Show ${c.name} and put it in your hand`,
            params: { pick: c.id, zone: "library", dest: "hand" },
          });
        }
      }
      // "You are free not to find any" — always legal, even when matches
      // exist (p. 48). Never auto-taken.
      out.push({
        id: `choice:${cardName}:${frame.cardId}:searchEquip:none`,
        kind: "answerChoice",
        label: "Find nothing",
        params: { pick: "none" },
      });
      return out;
    },
    apply: (frame, choice, ops) => {
      const eff = effFor(frame.params);
      const pick = choice.params["pick"] ?? "none";
      const minion = frame.params["minion"];
      const seat = getSeat(ops.state, frame.seat);
      if (pick !== "none" && choice.params["dest"] === "hand" && eff.toHand) {
        const card = seat.library.find((c) => c.id === pick);
        if (card) {
          // "Show it to the other players": no `hidden`, so the table sees it.
          ops.emit({ type: "CardSearchedToHand", seat: frame.seat, cardId: card.id, name: card.name });
        }
      } else if (pick !== "none" && minion) {
        // "…library and/or HAND" (Children of Stone) — only where it prints it.
        const zone = choice.params["zone"] === "hand" && eff.alsoHand ? "hand" : "library";
        const card = (zone === "hand" ? seat.hand : seat.library).find((c) => c.id === pick);
        const bearer = findMinion(ops.state, minion);
        if (card && bearer) {
          const fmode = choice.params["fmode"];
          const mode =
            fmode === undefined
              ? ((ops.registry[card.name]?.modesPlayableBy?.(bearer) ?? [null])[0] ?? null)
              : fmode === "-"
                ? null
                : (fmode as DisciplineLevel);
          // The cut chosen with the card, only where the mode prints one.
          const cut = eff.costCut ? /^(pool|blood)(\d+)$/.exec(choice.params["fcut"] ?? "") : null;
          ops.playCardFromHand({
            cardId: pick,
            seat: frame.seat,
            minion,
            mode,
            from: { zone },
            ...(cut
              ? { cut: { pool: cut[1] === "pool" ? Number(cut[2]) : 0, blood: cut[1] === "blood" ? Number(cut[2]) : 0 } }
              : {}),
          });
        }
      }
      // "…you still shuffle the library" (p. 48), found or not.
      ops.shuffleLibrary(frame.seat);
      // "Shuffle and DISCARD afterward" (Goblinism): down to hand size.
      if (eff.toHand) ops.discardDownToHandSize(frame.seat, cardName, frame.cardId);
    },
  };
}

function searchEquipDeterministic(
  spec: CardSpec,
  e: Extract<EffectPrimitive, { kind: "searchEquip" }>,
  seatId: SeatId,
  minion: MinionId,
  ops: EngineOps,
): void {
  const seat = getSeat(ops.state, seatId);
  const bearer = findMinion(ops.state, minion);
  const found = bearer
    ? seat.library.find(
        (c) =>
          searchMatches(c, ops.registry, e.cardTypes, false) &&
          (ops.registry[c.name]?.modesPlayableBy?.(bearer) ?? []).length > 0,
      )
    : undefined;
  if (found && bearer) {
    // "…requirements and cost apply as normal": priced and paid exactly as
    // an equip action would (docs/play-from-hand-design.md §4).
    const h = ops.registry[found.name]!;
    const mode = (h.modesPlayableBy?.(bearer) ?? [null])[0] ?? null;
    const cost = playCostFor(
      ops.state,
      {
        name: h.name,
        bloodCost: h.bloodCost,
        poolCost: h.poolCost ?? 0,
        types: h.costTypes?.(mode, undefined) ?? [],
        requires: h.requiresDisciplines?.(mode, undefined) ?? [],
      },
      bearer,
      ops.action(),
      null,
      bearer.id,
      seatId,
    );
    // "You are free not to find any" (p. 48) — and an unaffordable card
    // is not found, rather than played for free.
    if (bearer.blood >= cost.blood && seat.pool >= cost.pool) {
      ops.playCardFromHand({
        cardId: found.id,
        seat: seatId,
        minion: bearer.id,
        mode,
        from: { zone: "library" },
      });
    }
  }
  void spec;
  ops.shuffleLibrary(seatId);
}

/** "If this location has no cards on it, burn it" — checked wherever a
 *  store shrinks (Black Market Cache). */
function burnEmptyStore(
  st: NonNullable<NonNullable<CardSpec["permanent"]>["store"]>,
  cardId: CardInstanceId,
  ops: EngineOps,
): void {
  if (!st.burnWhenEmpty) return;
  const entry = allPermanents(ops.state).find((p) => p.card.id === cardId);
  if (entry && (entry.stored ?? []).length === 0) ops.burnPermanent(cardId);
}

/**
 * Apply one after-referendum payout. Separate from the action-modifier
 * switch because these resolve with NO action frame: a political action
 * pops before its referendum is pushed, so the margin and the seat come
 * off the referendum frame instead (docs/referendum-margin-design.md §2).
 */
function applyReferendumPayout(
  e: EffectPrimitive,
  play: CardPlayFrame,
  ops: EngineOps,
): void {
  const rf = ops.state.frames.find((f) => f.kind === "referendum");
  if (rf?.kind !== "referendum") return;
  const margin = rf.margin ?? 0;
  if (e.kind === "burnActingSeatPool") {
    // "The controller of the acting vampire burns N pool" (Political
    // Backlash). A referendum's acting seat is its caller's; there is no
    // action frame left to read it off.
    if (!getSeat(ops.state, rf.caller).ousted) {
      ops.emit({ type: "PoolBurned", seat: rf.caller, amount: e.amount });
    }
    return;
  }
  if (e.kind === "autoPassNextNow") {
    // "Only usable ON A SUCCESSFUL referendum" (Cryptic Rider) — this
    // window only opens on a pass, so the condition is the window.
    ops.armAutoPassReferendum(play.seat, {
      ...(e.thisTurnOnly ? { thisTurnOnly: true } : {}),
    });
    return;
  }
  if (e.kind === "bloodPerVoteMargin") {
    if (!play.minion) return;
    const toPool = Math.min(Number(play.params["x"] ?? "0"), margin);
    if (margin - toPool > 0) {
      ops.emit({ type: "BloodGained", minion: play.minion, amount: margin - toPool });
    }
    if (toPool > 0) ops.emit({ type: "PoolGained", seat: play.seat, amount: toPool });
    return;
  }
  if (e.kind === "distributePerVoteMargin") {
    for (const id of (play.params["to"] ?? "").split(",").filter((x) => x && x !== "-")) {
      // Capped at 1 blood each by the card, which is why the option
      // carries a subset rather than an allocation (design §4).
      ops.emit({ type: "BloodGained", minion: id, amount: 1 });
    }
    const p = Number(play.params["x"] ?? "0");
    if (p > 0) ops.emit({ type: "PoolGained", seat: play.seat, amount: p });
    return;
  }
  if (e.kind === "uncontrolledSectBlood") {
    const region = getSeat(ops.state, play.seat).uncontrolled.filter(
      (u) => u.card.sect === e.sect,
    );
    const targets = e.each
      ? region.map((u) => u.card.id)
      : [play.params["target"]].filter((x): x is string => !!x);
    for (const id of targets) {
      ops.emit({
        type: "UncontrolledBloodAdded",
        seat: play.seat,
        minion: id,
        amount: e.amount,
      });
    }
  }
}

/**
 * Options for one mode of an after-referendum payout card
 * (docs/referendum-margin-design.md). All three read the margin off the
 * frame rather than recomputing it, so a card cannot disagree with the
 * result that was announced.
 */
function referendumPayoutOptions(
  spec: CardSpec,
  card: CardInstance,
  caller: MinionState,
  mode: CardMode,
  rf: ReferendumFrame,
  ctx: PlayContext,
): LegalOption[] {
  const margin = rf.margin ?? 0;
  const out: LegalOption[] = [];
  for (const e of mode.effects) {
    if (e.kind === "autoPassNextNow") {
      // No margin condition and nothing to choose (Cryptic Rider): the
      // window itself is the card's whole "only usable on a successful
      // referendum".
      out.push(makeOption(spec, card, caller, mode, {}));
    } else if (e.kind === "bloodPerVoteMargin") {
      if (margin <= 0) continue;
      // "…move UP TO N of those blood to your pool instead": the split is
      // chosen at play time, one option per amount (the `x=N` shape).
      const maxPool = Math.min(e.toPool ?? 0, margin);
      for (let p = 0; p <= maxPool; p++) {
        out.push(makeOption(spec, card, caller, mode, p > 0 ? { x: String(p) } : {}));
      }
    } else if (e.kind === "distributePerVoteMargin") {
      if (margin <= 0) continue;
      const titled = caller.title !== null;
      const poolCap = Math.min(titled ? e.poolCapIfTitled : e.poolCap, margin);
      const eligible = getSeat(ctx.state, ctx.seat)
        .minions.filter((m) => m.kind === "vampire" && isReady(m) && m.clan === e.clan)
        .map((m) => m.id);
      // Every recipient is capped at 1 blood, so a distribution is just a
      // SUBSET of them plus a pool amount, together no larger than the
      // margin. "Distribute" need not be exhausted (design §4).
      for (let n = 0; n <= Math.min(eligible.length, margin); n++) {
        for (const set of combinations(eligible, n)) {
          for (let p = 0; p <= Math.min(poolCap, margin - n); p++) {
            if (n === 0 && p === 0) continue; // an option that does nothing
            out.push(
              makeOption(spec, card, caller, mode, {
                to: set.join(",") || "-",
                x: String(p),
              }),
            );
          }
        }
      }
    } else if (e.kind === "uncontrolledSectBlood") {
      const region = getSeat(ctx.state, ctx.seat).uncontrolled.filter(
        (u) => u.card.sect === e.sect,
      );
      if (region.length === 0) continue;
      if (e.each) {
        out.push(makeOption(spec, card, caller, mode, {}));
      } else {
        for (const u of region) {
          out.push(makeOption(spec, card, caller, mode, { target: u.card.id }));
        }
      }
    }
  }
  return out;
}

/** Every card in play, at seat level or attached — the set a ChoiceFrame
 *  has to search by card id, since it carries no owner. */
function allPermanents(state: GameState): PermanentInPlay[] {
  return state.seats.flatMap((s) => [
    ...s.permanents,
    ...s.minions.flatMap((m) => m.attached),
  ]);
}

/** Does a library card match a search filter? Its printed types come from
 *  its own handler (`costTypes`), the query built two waves ago — the
 *  card doing the searching has no reference to the other card's spec. */
function searchMatches(
  card: CardInstance,
  registry: HandlerRegistry,
  cardTypes: PlayCostCardType[] | undefined,
  nonUniqueOnly: boolean | undefined,
): boolean {
  const h = registry[card.name];
  if (!h) return false;
  if (nonUniqueOnly && h.isUnique) return false;
  if (!cardTypes) return true;
  const types = h.costTypes?.(null, undefined) ?? [];
  return cardTypes.some((t) => types.includes(t));
}

/**
 * "…cards REQUIRING Protean [pro]" — a card that requires the discipline in
 * ANY of its modes. The requirement is printed per mode (a card requiring
 * [pro] only at superior still "requires Protean"), and a handler answers
 * per mode, so all three are asked. docs/store-plays-design.md §4
 */
function requiresDiscipline(
  registry: HandlerRegistry,
  card: CardInstance,
  discipline: string,
): boolean {
  return cardRequiresDiscipline(registry, card.name, [discipline]);
}

/**
 * The verb segment of a `vulnerableTo` granted action's option id —
 * `act:<Name>:<cardId>:<verb>:<actor>`.
 *
 * ONE function, because the id is written here and RECOGNISED three
 * thousand lines away, where the granted-action providers decide which of
 * them owns a chosen id. That recogniser was a regex spelling the verbs,
 * and adding an outcome to this family without editing it produced a card
 * whose action enumerated perfectly and threw the moment it was used —
 * half-right, which is the worst state for a bug. `VULNERABLE_VERBS` is
 * derived from this function so the two cannot disagree.
 * docs/uncontrolled-graduation-design.md §6
 */
function vulnerableVerb(outcome: string | undefined, political: boolean): string {
  if (political) return "vote";
  switch (outcome) {
    case "steal":
      return "steal";
    case "shuffleIntoLibrary":
      return "shuffle";
    case "burnCounters":
      return "strip";
    case "takeCounters":
      return "raid";
    case "addCounter":
      return "feed";
    default:
      return "burn";
  }
}

/** Every verb `vulnerableVerb` can produce — the recogniser's list, built
 *  from the producer rather than spelled again. */
const VULNERABLE_VERBS = [
  vulnerableVerb(undefined, true),
  ...(
    [
      undefined,
      "steal",
      "shuffleIntoLibrary",
      "burnCounters",
      "takeCounters",
      "addCounter",
    ] as const
  ).map((o) => vulnerableVerb(o, false)),
];

/**
 * "…unless that vampire would CONTEST a vampire in play" (Gather).
 *
 * A vampire coming out of the uncontrolled region contests a vampire in
 * play with the SAME NAME (p. 17) — a crypt card's uniqueness is its name,
 * and a contest is keyed on it. Any seat's copy counts: the contest is
 * between the two cards, not between two Methuselahs.
 * docs/uncontrolled-graduation-design.md §3
 */
function wouldContestInPlay(state: GameState, minion: MinionId): boolean {
  const entry = state.seats.flatMap((s) => s.uncontrolled).find((u) => u.card.id === minion);
  if (!entry) return false;
  return state.seats.some((s) => s.minions.some((m) => m.name === entry.card.name));
}

/** Does an unlock drain apply to the Methuselah whose phase it is?
 *  (docs/pool-drain-design.md §3). */
function drainConditionHolds(
  state: GameState,
  when: NonNullable<NonNullable<CardSpec["permanent"]>["unlockDrain"]>["when"],
  unlockingSeat: SeatId,
  bearer: MinionId | null,
): boolean {
  if (!when) return true;
  if (when.kind === "bearerInTorpor") {
    // A condition on the CARD's bearer, not on the unlocking seat — which
    // is why it shares the union: all three answer "does it apply now".
    const m = bearer === null ? null : findMinion(state, bearer);
    return m !== null && m.inTorpor;
  }
  const seat = getSeat(state, unlockingSeat);
  if (when.kind === "noReadySect") {
    return !seat.minions.some(
      (m) => m.kind === "vampire" && isReady(m) && m.sect === when.sect,
    );
  }
  // "…controlling a non-Camarilla vampire": Camarilla is a SECT, and an
  // untagged vampire is not of it, so it counts — exactly as `notClan`
  // reads elsewhere.
  return seat.minions.some((m) => m.kind === "vampire" && m.sect !== when.sect);
}

/** Locate the mode a play refers to (level + optional variant tag). */
/**
 * "More than one Discipline can be used to play this card" (Make the
 * Misere, Break the Bonds, The Platinum Protocol) — the ADDITIVE mode
 * shape, where every other card's modes are exclusive.
 *
 * Collapsing them into one synthetic mode is what keeps this from
 * branching the whole compiler: enumeration and resolution both keep
 * using the paths they already have, and the only difference is that the
 * mode list has one entry chosen by the actor's Disciplines instead of
 * several chosen by the player. A mode with `discipline: null` is the
 * card's unconditional clause (the rush itself, or the bleed) and is
 * always included. docs/rush-outcome-design.md §6
 */
function combinedMode(spec: CardSpec, m: MinionState): CardMode {
  const effects: EffectPrimitive[] = [];
  for (const mode of spec.modes) {
    // No state: this card is the ACTION already announced, and Concoction
    // of Vitality's bar does not reach back to it [LSJ 20100402].
    if (!canPlayMode(m, mode, spec, null)) continue;
    effects.push(...mode.effects);
  }
  return { level: "basic", discipline: null, effects };
}

/** The mode list to enumerate for this actor: one synthetic combined mode
 *  for a `multiDiscipline` card, the printed modes otherwise. */
function modesFor(spec: CardSpec, m: MinionState): CardMode[] {
  return spec.multiDiscipline ? [combinedMode(spec, m)] : spec.modes;
}

function modeOf(spec: CardSpec, mode: string | null, variant: string | undefined): CardMode {
  const found =
    spec.modes.find(
      (m) => m.level === mode && (variant === undefined || m.variant === variant),
    ) ?? spec.modes[0];
  if (!found) throw new Error(`${spec.name} has no modes`);
  return found;
}

// ---------------------------------------------------------------------------
// Action cards
// ---------------------------------------------------------------------------

/** Resolve a modifier's conditional "+N more if <condition>" extra
 *  (Aire of Elation, Protection Racket) — 0 when absent or unmet. */
function conditionalExtra(
  bonus: { extra: number; when: ModifierCondition } | undefined,
  play: CardPlayFrame,
  af: ActionFrame,
  ops: EngineOps,
): number {
  if (!bonus) return 0;
  const cond = bonus.when;
  let holds = false;
  switch (cond.kind) {
    case "selfClan": {
      const m = play.minion ? findMinion(ops.state, play.minion) : null;
      holds = m?.clan === cond.clan;
      break;
    }
    case "selfTitled": {
      const m = play.minion ? findMinion(ops.state, play.minion) : null;
      holds = m !== null && m.title !== null;
      break;
    }
    case "actingTitled": {
      const a = findMinion(ops.state, af.acting);
      holds = a !== null && a.title !== null;
      break;
    }
    case "targetPoolAtMost": {
      holds = af.target !== null && getSeat(ops.state, af.target).pool <= cond.value;
      break;
    }
    case "actingSmall": {
      // "…an ALLY or a vampire with capacity N or less" (Nest of Eagles).
      // `capacityOf` rather than the printed capacity, so a granted one
      // counts — the same read `redirectBleed.youngerOnly` takes.
      const a = findMinion(ops.state, af.acting);
      holds = a !== null && (a.kind === "ally" || capacityOf(a) <= cond.capacity);
      break;
    }
  }
  return holds ? bonus.extra : 0;
}

/**
 * "Only usable if a \<kind of\> minion is acting" — the ACTING minion's
 * traits, as against every `requires*`, which ask about the PLAYER'S.
 *
 * One helper, called from the one place `spec.usable` is checked, because
 * the lesson this project keeps relearning is that a question asked in
 * two enumerators drifts between them.
 * docs/acting-minion-reactions-design.md §1
 */
function actingConditionHolds(
  cond: CardSpec["requiresActing"],
  state: GameState,
  af: ActionFrame,
): boolean {
  if (!cond) return true;
  // A DERIVED READ MUST BE TOTAL: the acting minion can leave play
  // mid-action (an ally paying with the life that is its blood), and a
  // card whose condition cannot be evaluated is not playable.
  const a = findMinion(state, af.acting);
  if (!a) return false;
  if (cond.vampire && a.kind !== "vampire") return false;
  if (cond.sects && !(a.sect !== null && cond.sects.includes(a.sect))) return false;
  if (cond.notClans && a.clan !== null && cond.notClans.includes(a.clan)) return false;
  if (cond.notUndeadAlly && isUndeadAlly(a)) return false;
  if (cond.notTags?.some((t) => minionHasTag(a, t))) return false;
  return true;
}

/** Whether `party` (the acting minion or the blocker) meets `c`, where
 *  "younger" and "older" compare with `player`, the minion playing the
 *  card (p. 5: capacity). docs/hand-play-design.md §9.6 pattern A */
function partyHolds(c: PartyCondition, party: MinionState, player: MinionState): boolean {
  const vampire = party.kind === "vampire";
  const younger = vampire && capacityOf(party) < capacityOf(player);
  if (c.vampire && !vampire) return false;
  if (c.ally && party.kind !== "ally") return false;
  if (c.younger && !younger) return false;
  if (c.allyOrYounger && !(party.kind === "ally" || younger)) return false;
  if (c.notOlder && vampire && capacityOf(party) > capacityOf(player)) return false;
  if (c.sects && !(party.sect !== null && c.sects.includes(party.sect))) return false;
  if (c.notSects && party.sect !== null && c.notSects.includes(party.sect)) return false;
  if (c.clans && !(party.clan !== null && c.clans.includes(party.clan))) return false;
  const discs = disciplinesOf(party);
  if (c.hasDiscipline && !c.hasDiscipline.some((d) => discs[d] !== undefined)) return false;
  if (c.lacksDiscipline?.some((d) => discs[d] !== undefined)) return false;
  if (c.lacksSuperior?.some((d) => discs[d] === "superior")) return false;
  if (c.notBlackHand && party.attached.some((e) => e.tags.includes("blackHand"))) return false;
  if (c.tags && !minionHasTag(party, ...c.tags)) return false;
  return true;
}

/** Whether the current action meets `c` (§9.6 pattern B). An equip,
 *  recruit or employ action is known by its announcing card's type
 *  (p. 21–24), a political action by the frame's flag. */
function actionHolds(c: ActionCondition, af: ActionFrame, ctx: PlayContext): boolean {
  const types = actionCardTypes(af, ctx.registry);
  const sorts: ActionSort[] = [];
  if (af.actionKind === "bleed") sorts.push("bleed");
  if (af.actionKind === "hunt") sorts.push("hunt");
  if (af.political || types.includes("politicalAction")) sorts.push("political");
  if (types.includes("equipment")) sorts.push("equip");
  if (types.includes("ally")) sorts.push("recruit");
  if (types.includes("retainer")) sorts.push("employ");
  if (c.kinds && !c.kinds.some((k) => sorts.includes(k))) return false;
  if (c.notKinds?.some((k) => sorts.includes(k))) return false;
  if (c.directed !== undefined && af.directed !== c.directed) return false;
  if (c.atYours) {
    const t = af.targetMinion === null ? null : findMinion(ctx.state, af.targetMinion);
    const minionOk = t !== null && t.controller === ctx.seat;
    const locationOk =
      c.atYours === "minionOrLocation" &&
      af.targetPermanent !== null &&
      getSeat(ctx.state, ctx.seat).permanents.some(
        (p) => p.card.id === af.targetPermanent && p.tags.includes("location"),
      );
    if (!minionOk && !locationOk) return false;
  }
  if (c.announcedTags) {
    const ann = ctx.state.eventLog.find((e) => e.type === "ActionAnnounced" && e.actionId === af.actionId);
    const tags = ann && ann.type === "ActionAnnounced" ? (ann.cardTags ?? []) : [];
    if (!c.announcedTags.some((t) => tags.includes(t))) return false;
  }
  if (c.requiresAny) {
    const card = af.card;
    const discs = card
      ? (ctx.registry[card.instance.name]?.requiresDisciplines?.(card.mode, card.params["variant"]) ?? [])
      : [];
    const clans = actionRequiresClans(af, ctx.registry);
    const ok =
      (c.requiresAny.disciplines ?? []).some((d) => discs.includes(d)) ||
      (c.requiresAny.clans ?? []).some((k) => clans.includes(k));
    if (!ok) return false;
  }
  return true;
}

/** A mode's `actingIf`, `blockerIf` and `actionIf`, for the minion `player`
 *  playing it. Total: a party that has left play fails the condition. */
function partyRefusal(mode: CardMode, player: MinionState, af: ActionFrame, ctx: PlayContext): Refusal | null {
  if (mode.actionIf && !actionHolds(mode.actionIf, af, ctx)) return { code: "window", detail: "the action" };
  if (mode.notByBlocker && ctx.blockAttempt?.actionId === af.actionId && ctx.blockAttempt.blocker === player.id) {
    return { code: "actor", detail: "a minion not attempting to block" };
  }
  if (mode.actingIf) {
    const a = findMinion(ctx.state, af.acting);
    if (!a || !partyHolds(mode.actingIf, a, player)) return { code: "window", detail: "the acting minion" };
  }
  if (mode.blockerIf) {
    const ba = ctx.blockAttempt && ctx.blockAttempt.actionId === af.actionId ? ctx.blockAttempt : null;
    const b = ba ? findMinion(ctx.state, ba.blocker) : null;
    if (b ? !partyHolds(mode.blockerIf, b, player) : !mode.blockerIf.ifAny) {
      return { code: "window", detail: "the blocking minion" };
    }
  }
  // "…this vampire is about to enter combat with …" (§9.6 pattern D): the
  // actor or the blocker plays it, and the other one is what it names.
  if (mode.opposingIf) {
    const ba = ctx.blockAttempt && ctx.blockAttempt.actionId === af.actionId ? ctx.blockAttempt : null;
    const other = !ba ? null : player.id === af.acting ? ba.blocker : player.id === ba.blocker ? af.acting : null;
    if (other === null) return { code: "actor", detail: "a minion about to enter combat" };
    const o = findMinion(ctx.state, other);
    if (!o || !partyHolds(mode.opposingIf, o, player)) return { code: "target", detail: "the opposing minion" };
  }
  return null;
}

/** "Choose X minions and put this card in play" (Bloodlust), if this mode
 *  prints it. docs/bearer-rush-grants-design.md §3 */
function chooseOwnMinionsOf(mode: CardMode): { extra: number } | null {
  for (const e of mode.effects) {
    if (e.kind === "putInPlayOnSuccess" && e.chooseOwnMinions) return e.chooseOwnMinions;
  }
  return null;
}

/** The one effect in a mode that needs an announced target, if any. */
function targetRider(mode: CardMode): EffectPrimitive | null {
  for (const e of mode.effects) {
    if (
      // The SWEEP has no target — "each ready X gains 1 blood" asks
      // nobody anything — so only the split appears here.
      e.kind === "bankBloodSplit" ||
      e.kind === "addUncontrolledBlood" ||
      e.kind === "bloodOnBleedSuccess" ||
      e.kind === "actionEnterCombat" ||
      e.kind === "actionAddBloodToVampire" ||
      e.kind === "stealMinionOnSuccess" ||
      e.kind === "actionStun" ||
      e.kind === "actionStealBlood" ||
      e.kind === "actionDiablerize" ||
      e.kind === "actionSteal" ||
      // Wave 87's family — each picks a minion at announcement.
      // docs/choosing-a-minion-design.md §2
      e.kind === "actionUnlockMinion" ||
      e.kind === "actionLockMinion" ||
      e.kind === "actionDamageMinion" ||
      e.kind === "actionBurnBloodOrDamage" ||
      e.kind === "attachToOpponent" ||
      // "Ⓓ Choose a vampire and put this card in play" (Distant Friend).
      (e.kind === "putInPlayOnSuccess" && e.chooseVampire === true)
    ) {
      return e;
    }
  }
  return null;
}

/** Eligible rush targets: ready minions anywhere, never the actor itself
 *  (rush design §2.2 — own minions are legal, the action is then
 *  undirected; torpor is excluded since that combat cannot happen,
 *  p. 30). */
function enumerateRushTargets(
  state: GameState,
  actor: MinionState,
  e: RushTargetFilter,
): string[] {
  const targets: string[] = [];
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const m of s.minions) {
      if (m.id === actor.id) continue;
      if (!isReady(m)) continue;
      // "…cannot be the target of other Methuselahs' actions" (Secure Haven).
      if (untargetableBy(m, actor.controller, actor)) continue;
      // Every term the card prints — the same function resolution asks
      // again, so the two cannot drift (docs/hand-rush-design.md §4.1).
      if (!rushTargetOk(state, actor, m, e)) continue;
      targets.push(m.id);
    }
  }
  return targets;
}

/** The term part of an `actionEnterCombat`, as the one predicate reads it. */
function rushTargetFilterOf(
  e: Extract<EffectPrimitive, { kind: "actionEnterCombat" }>,
): RushTargetFilter {
  return {
    targets: e.targets,
    ...(e.lockedOnly ? { lockedOnly: true } : {}),
    ...(e.othersOnly ? { othersOnly: true } : {}),
    ...(e.controlledBy ? { controlledBy: e.controlledBy } : {}),
    ...(e.sect !== undefined ? { sect: e.sect } : {}),
    ...(e.olderOnly ? { olderOnly: true } : {}),
    ...(e.youngerOnly ? { youngerOnly: true } : {}),
    ...(e.maxBlood !== undefined ? { maxBlood: e.maxBlood } : {}),
    ...(e.orAnyLocked ? { orAnyLocked: true } : {}),
  };
}

/**
 * "Choose a ready vampire controlled by your predator and another
 * controlled by your prey (not usable when only one other Methuselah is in
 * the game)" (Taunt the Caged Beast `[ANI]`). Both are chosen at
 * announcement (p. 25), so each pair is its own option. Choosing a vampire
 * is targeting it, so a vampire another Methuselah's actions cannot target
 * is not offered. docs/hand-rush-design.md §4.6
 */
function pairCombatChoices(state: GameState, actor: MinionState): Array<Record<string, string>> {
  const seat = actor.controller;
  const pred = predatorOf(state, seat);
  const prey = preyOf(state, seat);
  if (pred === prey || pred === seat) return [];
  const readyVampires = (s: SeatId): MinionState[] =>
    getSeat(state, s).minions.filter(
      (m) => m.kind === "vampire" && isReady(m) && !untargetableBy(m, seat, actor),
    );
  const out: Array<Record<string, string>> = [];
  for (const a of readyVampires(prey)) {
    for (const b of readyVampires(pred)) out.push({ prey: a.id, pred: b.id });
  }
  return out;
}

/**
 * The option params for "remove N cards in <an> ash heap from the game to
 * <payoff>" (Shroud of Decay superior, Psychophagia).
 *
 * Two shapes, and both are chosen at announcement (p. 25):
 *  - a COUNT from one named seat's heap ("remove 7 cards in your PREY's
 *    ash heap") — offered only when there are 7 to remove, since a card
 *    that provably cannot pay its own cost is not a legal play;
 *  - ONE card of a printed type from ANY heap ("remove an ALLY in any
 *    Methuselah's ash heap") — one option per card, times one per payoff.
 *
 * docs/ash-heap-design.md §5–§6
 */
function ashHeapPicks(
  ctx: PlayContext,
  actor: MinionState,
  e: Extract<EffectPrimitive, { kind: "actionRemoveFromAshHeap" }>,
): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  const seats =
    e.whose === "prey"
      ? [getSeat(ctx.state, preyOf(ctx.state, ctx.seat))]
      : ctx.state.seats.filter((s) => !s.ousted);
  // "…to gain 3 blood OR to gain 2 blood and unlock": the payoffs are the
  // player's choice, so each is its own option rather than a decision the
  // card makes for them.
  const payoffs: string[] = [];
  if (e.gainBlood !== undefined) payoffs.push("gain");
  if (e.unlockInstead) payoffs.push("unlock");
  if (payoffs.length === 0) payoffs.push("-");

  // "…OR to add N life to a zombie ally you control" (Putrescent
  // Sustenance): a payoff that names a RECIPIENT, so it is one option per
  // eligible ally rather than one payoff. An ally already at its printed
  // starting life is not offered — the cap is `capacityOf`, and a
  // recipient that could gain nothing is not a choice.
  const lifeRecipients: string[] = [];
  if (e.addAllyLife) {
    for (const m of getSeat(ctx.state, ctx.seat).minions) {
      if (m.kind !== "ally" || !isReady(m)) continue;
      if (!minionHasTag(m, e.addAllyLife.tag)) continue;
      if (m.blood >= capacityOf(m)) continue;
      lifeRecipients.push(m.id);
    }
  }

  for (const s of seats) {
    // Every card that names a COUNT means library cards ("remove 7 cards
    // in your prey's ash heap"); a burnt vampire sits in the heap too and
    // is not one (docs/ledger-closeout.md §9).
    const heap = (s.ashHeap ?? []).filter((c) => !c.crypt);
    if (e.cardTypes) {
      for (const c of heap) {
        // The printed type of a card sitting in an ash heap — the query
        // built for the play-cost wave, asked of a card we do not hold.
        const types = ctx.registry[c.name]?.costTypes?.(null) ?? [];
        if (!e.cardTypes.some((t) => types.includes(t))) continue;
        for (const p of payoffs) out.push({ heap: s.id, card: c.id, payoff: p });
        for (const r of lifeRecipients) {
          out.push({ heap: s.id, card: c.id, payoff: "life", recipient: r });
        }
      }
      continue;
    }
    // A plain count: not offered at all unless the heap can pay it.
    if (heap.length < e.count) continue;
    for (const p of payoffs) out.push({ heap: s.id, payoff: p });
  }
  // "…and unlock" is worth nothing to a minion that is already unlocked,
  // but the card does not say so — both options stay on the table.
  void actor;
  return out;
}

/**
 * The vampires a blood-bank action may feed
 * (docs/blood-bank-actions-design.md §2).
 *
 * ONE PLACE for the filter, shared by the sweep and the split. They ask
 * the same question and only one of them takes a target, which is exactly
 * how a filter ends up written twice and drifting on the third card.
 *
 * A vampire already at capacity is left out: p. 6 drains the excess back
 * to the bank, so feeding it is worth nothing and, for the split, would
 * waste one of the card's two recipients (docs/futile-options-design.md).
 */
function bankBloodRecipients(
  state: GameState,
  seatId: string,
  who: import("./spec.ts").BankBloodFilter,
  /** The acting minion, excluded from an UNLOCKED-only card. It locks at
   *  announcement (p. 25), so it can never satisfy that condition when
   *  the effect resolves — the `actionStun` precedent. Enumeration runs
   *  BEFORE the lock, which is the only reason this argument is needed:
   *  at resolution `m.locked` already answers it. */
  actor?: MinionState,
): MinionState[] {
  const out: MinionState[] = [];
  for (const s of state.seats) {
    if (s.ousted) continue;
    // "…you control" — absent, the card names no controller and the whole
    // table qualifies (Patshiv).
    if (who.ownOnly && s.id !== seatId) continue;
    for (const m of s.minions) {
      if (m.kind !== "vampire" || !isReady(m)) continue;
      if (who.unlockedOnly && (m.locked || m.id === actor?.id)) continue;
      if (who.clan !== undefined && m.clan !== who.clan) continue;
      if (who.sect !== undefined && m.sect !== who.sect) continue;
      if (!canGainBlood(m)) continue;
      out.push(m);
    }
  }
  return out;
}

function enumerateActionTargets(
  state: GameState,
  seatId: string,
  actor: MinionState,
  e: EffectPrimitive,
  /** What the card being played requires, for targets that are protected
   *  from a named Discipline (Aggressive Corpse). */
  cardDisciplines: string[] = [],
): string[] {
  const seat = getSeat(state, seatId);
  const targets: string[] = [];
  const younger = (cap: number, need: boolean): boolean => !need || cap < capacityOf(actor);
  // An uncontrolled vampire whose counters already reach its capacity
  // gains nothing: the excess drains to the blood bank the moment it
  // enters play (p. 6). The same rule the influence phase now applies
  // (docs/futile-options-design.md).
  // Wave 87: three filters, one enumerator. Each is written as the card words
  // it, and each excludes what the card does not name — an unlock that offered
  // an already-unlocked minion, or a lock that offered your own, would be a
  // futile option. docs/choosing-a-minion-design.md §2
  if (e.kind === "putInPlayOnSuccess" && e.chooseVampire === true) {
    // "Ⓓ Choose a vampire" (Distant Friend) — any Methuselah's, in torpor
    // or not: the card waits in play for a referendum, and a torpid vampire
    // may be ready by then. Choosing one's own makes the action undirected
    // (p. 19: the Ⓓ is a reminder, the target decides).
    for (const s of state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire") continue;
        if (untargetableBy(m, seatId, actor)) continue;
        targets.push(m.id);
      }
    }
    return targets;
  }
  if (e.kind === "actionUnlockMinion") {
    for (const s of state.seats) {
      for (const m of s.minions) {
        // No "ready" printed: a vampire in torpor can be unlocked (owner
        // ruling 2026-12-02, docs/tremere-antitribu-design.md §6.7).
        if (!m.locked) continue; // nothing to unlock
        if (e.scope === "anyVampire") {
          if (m.kind !== "vampire") continue;
        } else if (!(m.kind === "ally" || younger(capacityOf(m), true))) {
          continue;
        }
        targets.push(m.id);
      }
    }
    return targets;
  }
  if (e.kind === "actionLockMinion") {
    // "…controlled by your PREDATOR or PREY" — not your own, and not a
    // grand-prey's in a bigger game.
    const near = [predatorOf(state, seatId), preyOf(state, seatId)];
    for (const s of state.seats) {
      if (!near.includes(s.id)) continue;
      for (const m of s.minions) {
        // No "ready" printed: torpor is no bar to being locked (§6.7).
        if (m.locked) continue; // already locked
        targets.push(m.id);
      }
    }
    return targets;
  }
  if (e.kind === "actionDamageMinion") {
    // "…on a READY minion" — any seat's, including the actor's own side.
    for (const s of state.seats) {
      for (const m of s.minions) {
        if (!isReady(m)) continue;
        targets.push(m.id);
      }
    }
    return targets;
  }
  if (e.kind === "actionBurnBloodOrDamage") {
    // "Burn 1 blood on a VAMPIRE, or do 1 unpreventable damage to any ALLY
    // or RETAINER" (Cryptic Mission). Any seat's, as Horseshoes; no
    // "ready", so a vampire in torpor is a target (owner ruling
    // 2026-12-02); a vampire with no blood is not, as nothing would burn
    // (docs/futile-options-design.md). A retainer is named by its CARD,
    // the `actionSteal` shape. docs/tremere-antitribu-design.md §6.1
    for (const s of state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.id === actor.id) continue;
        if (untargetableBy(m, seatId, actor, cardDisciplines)) continue;
        if (m.kind === "ally" || (m.kind === "vampire" && m.blood > 0)) targets.push(m.id);
        for (const p of m.attached) {
          if (p.tags.includes("retainer")) targets.push(p.card.id);
        }
      }
    }
    return targets;
  }
  if (e.kind === "bankBloodSplit") {
    // One option per (split × set of recipients). The recipients ride in
    // the target param joined by `|`, which is what lets a two-recipient
    // card travel on the one-target rider every other action uses.
    const pool = bankBloodRecipients(state, seatId, e.who, actor);
    for (const sp of e.splits) {
      for (const combo of combinations(
        pool.map((m) => m.id),
        sp.targets,
      )) {
        if (combo.length < sp.targets) continue;
        targets.push(combo.join("|"));
      }
    }
    return targets;
  }
  if (e.kind === "addUncontrolledBlood") {
    for (const u of seat.uncontrolled) {
      if (e.clan !== undefined && u.card.clan !== e.clan) continue;
      if (!uncontrolledCanTakeCounters(u)) continue;
      if (younger(capacityOf(u.card), e.youngerOnly)) targets.push(u.card.id);
    }
  } else if (e.kind === "bloodOnBleedSuccess") {
    for (const u of seat.uncontrolled) {
      if (!uncontrolledCanTakeCounters(u)) continue;
      if (younger(capacityOf(u.card), e.youngerOnly)) targets.push(u.card.id);
    }
    if (e.scope === "anywhere") {
      // "…a younger vampire you control" — vampires only, never allies.
      for (const m of seat.minions) {
        if (m.kind !== "vampire" || !canGainBlood(m)) continue;
        if (m.id !== actor.id && younger(capacityOf(m), e.youngerOnly)) targets.push(m.id);
      }
    }
  } else if (e.kind === "actionAddBloodToVampire") {
    // "Another vampire" — any vampire in play, any controller, not self.
    // With `allies`/`self` this becomes "a minion" (Touch of Valeren).
    for (const s of state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire" && !e.allies) continue;
        if (m.id === actor.id && !e.self) continue;
        // A minion at capacity has nothing to gain WHETHER OR NOT the
        // card prints "not to exceed" — p. 6 caps every minion, so the
        // excess drains either way. `capped` used to gate this check,
        // which meant an uncapped card still offered a full vampire an
        // option that did nothing (docs/futile-options-design.md).
        if (!canGainBlood(m)) continue;
        targets.push(m.id);
      }
    }
  } else if (e.kind === "actionStun") {
    // "Stun an UNLOCKED vampire" — any Methuselah's (a Ⓓ action, directed
    // at the target's controller). The actor is excluded: it locks at
    // announcement (p. 25), so it can never satisfy the card's own
    // condition when the effect resolves (docs/stun-design.md §6).
    for (const s of state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        // "an unlocked vampire" — no "ready", so in torpor too (§6.7).
        if (m.kind !== "vampire" || m.locked) continue;
        if (m.id === actor.id) continue;
        // "Cannot be the target of other Methuselahs' actions" (Secure
        // Haven) — asked wherever an action picks a minion target.
        if (untargetableBy(m, seatId, actor)) continue;
        targets.push(m.id);
      }
    }
  } else if (e.kind === "stealMinionOnSuccess") {
    // "…controlled by ANOTHER Methuselah" — never your own.
    for (const s of state.seats) {
      if (s.ousted || s.id === seatId) continue;
      for (const m of s.minions) {
        if (m.kind !== e.kindFilter || !isReady(m)) continue;
        // This branch was the ONE minion-targeting branch that never asked
        // (docs/library-audit.md §2): Secure Haven's "cannot be the target
        // of other Methuselahs' actions" and Aggressive Corpse's
        // Discipline bar both apply to a steal like any other action.
        if (untargetableBy(m, seatId, actor, cardDisciplines)) continue;
        targets.push(m.id);
      }
    }
  } else if (e.kind === "actionDiablerize") {
    // "Diablerize a vampire IN TORPOR" (p. 24): any Methuselah's, the
    // actor's own included — the rules bar neither — and never an ally,
    // which has no blood to drink and no torpor to lie in (p. 22).
    const actorCapacity = capacityOf(actor);
    for (const seat of state.seats) {
      if (seat.ousted) continue;
      for (const m of seat.minions) {
        // "…cannot commit diablerie" (Alastor) bars the card's action too.
        if (m.kind !== "vampire" || !m.inTorpor || cannotDiablerize(actor)) continue;
        // "an OLDER vampire in torpor" (Stealing Years).
        if (e.olderOnly === true && capacityOf(m) <= actorCapacity) continue;
        if (untargetableBy(m, seatId, actor)) continue;
        targets.push(m.id);
      }
    }
  } else if (e.kind === "actionStealBlood") {
    // "…from a minion controlled by YOUR PREY" (Tier of Souls). A minion
    // with nothing to take is not a legal target.
    const from = e.from === "prey" ? [preyOf(state, seatId)] : state.seats.map((s) => s.id);
    for (const s of state.seats) {
      if (s.ousted || !from.includes(s.id)) continue;
      for (const m of s.minions) {
        // "…from a minion" — no "ready", so in torpor too (§6.7).
        if (m.blood <= 0) continue;
        if (untargetableBy(m, seatId, actor)) continue;
        targets.push(m.id);
      }
    }
  } else if (e.kind === "actionSteal") {
    // "Ⓓ Steal a retainer controlled by another VAMPIRE" is weaker than
    // "…an ally controlled by another METHUSELAH": the first allows
    // taking from your own other vampire (§4).
    for (const s of state.seats) {
      if (s.ousted) continue;
      if (e.from === "otherMethuselah" && s.id === seatId) continue;
      for (const m of s.minions) {
        if (e.what === "retainer") {
          if (m.kind !== "vampire" || m.id === actor.id) continue;
          if (untargetableBy(m, seatId, actor)) continue;
          // The target is the RETAINER, not its bearer.
          for (const p of m.attached) {
            if (p.tags.includes("retainer")) targets.push(p.card.id);
          }
          continue;
        }
        if (e.what === "ally") {
          if (m.kind !== "ally") continue;
        } else {
          // "…a vampire IN TORPOR".
          if (m.kind !== "vampire" || !m.inTorpor) continue;
        }
        if (untargetableBy(m, seatId, actor)) continue;
        targets.push(m.id);
      }
    }
  } else if (e.kind === "attachToOpponent") {
    const scope =
      e.whose === "predator" ? [predatorOf(state, seatId)] : state.seats.map((s) => s.id);
    for (const s of state.seats) {
      if (s.ousted || !scope.includes(s.id)) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire" || m.id === actor.id) continue;
        // "…on a YOUNGER vampire" — `capacityOf`, so a granted point
        // counts, as everywhere since the derived-traits wave.
        if (e.whose === "younger" && capacityOf(m) >= capacityOf(actor)) continue;
        if (untargetableBy(m, seatId, actor)) continue;
        targets.push(m.id);
      }
    }
  }
  return targets;
}

/**
 * Cards in play that "Ⓓ Burn a location" / "…an equipment" / "Ⓓ Steal a
 * location" can name. Locations sit at seat level and equipment on
 * minions, so both zones are scanned; a card the actor's own Methuselah
 * controls is excluded, since every card in this family says the target
 * belongs to someone else by being a directed action.
 */
function enumeratePermanentTargets(
  state: GameState,
  seatId: string,
  e: Extract<EffectPrimitive, { kind: "actionOnPermanent" }>,
  registry: HandlerRegistry,
): string[] {
  const out: string[] = [];
  // "…a location that is FREE OR COSTS 1 blood or pool" (New Management) —
  // the PRINTED cost, whichever currency it is in. Read off the handler, the
  // one place a card's cost lives; an unknown card is not assumed free.
  // docs/taking-by-force-design.md §3
  const cheapEnough = (name: string): boolean => {
    if (e.maxCost === undefined) return true;
    const h = registry[name];
    if (!h) return false;
    return (h.poolCost ?? 0) + (h.bloodCost ?? 0) <= e.maxCost;
  };
  for (const s of state.seats) {
    if (s.ousted || s.id === seatId) continue;
    if (e.what === "location") {
      for (const p of s.permanents) {
        if (p.tags.includes("location") && cheapEnough(p.card.name)) out.push(p.card.id);
      }
    } else {
      for (const m of s.minions) {
        for (const p of m.attached) {
          if (p.tags.includes("equipment")) out.push(p.card.id);
        }
      }
    }
  }
  return out;
}

/** Action cards: playing the card announces the action (rulebook p. 25). */
function compileActionCard(spec: CardSpec): CardHandler {
  const hasAttachSelf = spec.modes.some((m) =>
    m.effects.some((e) => e.kind === "attachSelf"),
  );
  const handler: CardHandler = {
    name: spec.name,
    bloodCost: spec.bloodCost,
    // Omitted until 2026-08-31, so an action card with a pool cost was
    // GATED on the pool at enumeration (which reads the spec) and then
    // charged nothing at resolution (which reads the handler) —
    // Aranthebes, The Immortal was free. Nothing asserts a number that is
    // never charged, and the fuzz cannot see a cost that is not taken.
    poolCost: spec.poolCost ?? 0,
    isActionCard: true,
    ...(actionTagsOf(spec).length > 0 ? { permanentTags: actionTagsOf(spec) } : {}),

    options(card, ctx) {
      if (ctx.window !== "turn.minion") return refuseAll(ctx, "window");
      const seat = getSeat(ctx.state, ctx.seat);
      // A unique card that puts itself in play cannot be played twice (Under
      // Siege) — own-copy check.
      if (spec.unique && seatControlsCopy(ctx.state, ctx.seat, spec.name)) {
        return refuseAll(ctx, "limit", "unique, already in play");
      }
      // "Requires a prince or primogen" on an ACTION card is a condition on
      // the Methuselah (Expulsion), and was checked only in the polling
      // branch until now.
      if (refused(ctx, controllerRefusal(ctx.state, ctx.seat, spec))) return [];
      const options: LegalOption[] = [];
      // "Only usable by a vampire in torpor" (Recure of the Homeland): the
      // actor is a TORPID vampire, the one exception p. 34 makes to "a
      // vampire in torpor cannot act". Torpid Blood's tax is part of the
      // cost, so a vampire who cannot pay it is not offered the card
      // (p. 9); it is paid on success (§9.3).
      const fromTorpor = spec.usable.includes("byTorporVampire");
      const torporOpts = {
        allowLocked: spec.usable.includes("alsoByLockedMinion"),
        leavesTorpor: spec.modes.some((md) => md.effects.some((e) => e.kind === "leaveTorpor")),
      };
      const torporTax = fromTorpor ? torporActionTax(ctx.state) : 0;
      for (const m of seat.minions) {
        if (fromTorpor ? !canActFromTorpor(m, torporOpts) : !canAct(m)) {
          refuse(ctx, "actor");
          continue;
        }
        // "…can play NON-ACTION cards … as a vampire" (Spectral Servitor).
        if (playsNonActionOnly(m)) {
          refuse(ctx, "actor");
          continue;
        }
        /**
         * One option per way of paying, the plain one first.
         *
         * "Only a vampire with enough blood can play a card with a blood
         * cost" (p. 9), even though it is paid at resolution — counters
         * on a cost source (Ravnos Carnival) count toward affording it.
         * The cost is read PER MODE, because a play-cost modifier can key
         * on the Disciplines the chosen mode requires (Libertas), so one
         * mode of a card can be affordable while another is not
         * (docs/play-cost-design.md §3).
         */
        const push = (mode: CardMode, params: Record<string, string>): void => {
          const cost = costOf(spec, ctx, m, mode);
          const splits = paymentSplits(
            ctx,
            m,
            cost,
            "action",
          ).filter((s) => m.blood >= s.blood + torporTax && seat.pool >= s.pool);
          if (splits.length === 0) {
            refuse(
              ctx,
              "cost",
              seat.pool < cost.pool ? `${cost.pool} pool` : `${cost.blood + torporTax} blood`,
            );
          }
          for (const s of splits) {
            options.push(makeOption(spec, card, m, mode, { ...params, ...s.params }));
          }
        };
        // Same named action card once per turn, even if they unlock (p. 20).
        if (m.playedSinceUnlock.includes(spec.name)) {
          refuse(ctx, "limit", "once per turn");
          continue;
        }
        // "…cannot perform the same action again this turn" (Change of
        // Target, Obedience, Delaying Tactics) — the action key for a
        // card-announced action is the card name.
        if (!canRepeatAction(ctx.state, m, spec.name)) {
          refuse(ctx, "limit", "not again this turn");
          continue;
        }
        // "Requires a prince or justicar" / "…an Anarch" etc.
        if (refused(ctx, requirementRefusal(m, spec))) continue;
        for (const mode of modesFor(spec, m)) {
          if (refused(ctx, modeRefusal(m, mode, spec, ctx.state))) continue;
          const bleeds = mode.effects.some((e) => e.kind === "actionBleed");
          // An enhanced bleed is still a bleed action: once per turn (p. 20).
          if (bleeds && m.bledThisTurn) {
            refuse(ctx, "limit", "one bleed a turn");
            continue;
          }
          // "Cannot be played when the target crypt is empty"
          // [RTR 20000501] — the SAME ruling Effective Management carries
          // (a master), so the same gate, on the same effect.
          if (
            seat.crypt.length === 0 &&
            mode.effects.some((e) => e.kind === "cryptToUncontrolled")
          ) {
            refuse(ctx, "target", "empty crypt");
            continue;
          }
          // A crypt search with no vampire to find can only find nothing
          // (Soul Scan) — the master path's gate, on the action path.
          // docs/tremere-antitribu-design.md §10.3
          if (
            !seat.crypt.some((c) => c.kind === "vampire") &&
            mode.effects.some((e) => e.kind === "searchCrypt")
          ) {
            refuse(ctx, "target", "no vampire in crypt");
            continue;
          }
          // "A vampire can have only one Heart of the City / Preternatural
          // Strength" — own-duplicate prevention by card name. When the
          // card names its own target ("put this card on a minion you
          // control") the check belongs on the target, below.
          const attach = mode.effects.find((e) => e.kind === "attachSelf");
          if (
            attach?.kind === "attachSelf" &&
            attach.target === undefined &&
            m.attached.some((p) => p.tags.includes(spec.name))
          ) {
            refuse(ctx, "limit", "one per minion");
            continue;
          }
          if (attach?.kind === "attachSelf" && attach.target !== undefined) {
            // Target fixed at announcement (p. 25), one option each.
            // "…a minion you control" vs a bare "a minion" (Phantasmagoria).
            const pool =
              attach.target === "ownMinion"
                ? seat.minions
                : ctx.state.seats.filter((s) => !s.ousted).flatMap((s) => s.minions);
            const filter = attach.targetFilter;
            for (const t of pool) {
              if (!attach.stacks && t.attached.some((p) => p.tags.includes(spec.name))) {
                refuse(ctx, "target");
                continue;
              }
              // "…on a YOUNGER READY VAMPIRE" (Kaymakli Barrier). Ready is
              // p. 6's ready — a vampire in torpor is not one — and
              // "younger" is smaller capacity than the acting vampire.
              if (filter?.kind !== undefined && t.kind !== filter.kind) {
                refuse(ctx, "target");
                continue;
              }
              if (filter !== undefined && filter.inTorporToo !== true && !isReady(t)) {
                refuse(ctx, "target");
                continue;
              }
              if (filter?.youngerThanActor === true && capacityOf(t) >= capacityOf(m)) {
                refuse(ctx, "target");
                continue;
              }
              // "…on a vampire who is not a prince, a justicar or an Inner
              // Circle member" (Blood Hunt) — the title it holds NOW, so a
              // card-held title bars it as a printed one does.
              if (filter?.notTitles !== undefined && t.title !== null && filter.notTitles.includes(t.title)) {
                refuse(ctx, "target");
                continue;
              }
              // "…cannot be the target of other Methuselahs' actions".
              if (untargetableBy(t, ctx.seat, m)) {
                refuse(ctx, "target");
                continue;
              }
              // "The bearer cannot have or be the target of cards requiring
              // … Dementation" (Martinelli's Ring): The Haunting is both.
              // docs/malkavian-design.md §7
              if (bearerBarsCard(t, specRequirement(spec))) {
                refuse(ctx, "barred");
                continue;
              }
              // "Frenzy cards cannot be played on him" (Gotsdam): Enrage
              // is put ON its target.
              if (spec.frenzy && barsFrenzyCards(t)) {
                refuse(ctx, "target");
                continue;
              }
              push(mode, { target: t.id });
            }
            continue;
          }
          const chooseOwn = chooseOwnMinionsOf(mode);
          if (chooseOwn) {
            // "Cost: X blood. Choose X minions" (Bloodlust): one option per
            // X, which the acting vampire must be able to pay (p. 9) and
            // which must leave enough distinct minions to choose. The
            // minions themselves are picked before announcement.
            // Only minions a frenzy card may be played ON count (Gotsdam).
            const choosable = seat.minions.filter((c) => !(spec.frenzy && barsFrenzyCards(c))).length;
            if (chooseOwn.extra > choosable) refuse(ctx, "target", "not enough minions");
            for (let x = 0; x <= m.blood && x + chooseOwn.extra <= choosable; x++) {
              push(mode, { xBlood: String(x) });
            }
            continue;
          }
          if (mode.effects.some((e) => e.kind === "actionPairCombat")) {
            const pairs = pairCombatChoices(ctx.state, m);
            if (pairs.length === 0) refuse(ctx, "target");
            for (const p of pairs) push(mode, p);
            continue;
          }
          const rider = targetRider(mode);
          const removeFromAsh = mode.effects.find(
            (e) => e.kind === "actionRemoveFromAshHeap",
          ) as Extract<EffectPrimitive, { kind: "actionRemoveFromAshHeap" }> | undefined;
          if (rider && rider.kind === "actionEnterCombat") {
            // Rush target fixed at announcement (p. 25).
            const req = { ...rider, sourceRequires: specRequirement(spec) };
            const rushTargets = enumerateRushTargets(ctx.state, m, req);
            if (rushTargets.length === 0) refuse(ctx, "target");
            for (const t of rushTargets) {
              // "Frenzy cards cannot be played on him" (Gotsdam): Deep
              // Song superior enters combat with its target.
              const tm = spec.frenzy ? findMinion(ctx.state, t) : null;
              if (tm && barsFrenzyCards(tm)) {
                refuse(ctx, "target");
                continue;
              }
              push(mode, { target: t });
            }
          } else if (mode.effects.some((e) => e.kind === "actionOnPermanent")) {
            // "Ⓓ Burn a location" — one option per legal card in play,
            // fixed at announcement (p. 25). Equipment lives on minions,
            // locations at seat level, so both zones are scanned.
            const eff = mode.effects.find((e) => e.kind === "actionOnPermanent") as Extract<
              EffectPrimitive,
              { kind: "actionOnPermanent" }
            >;
            const permTargets = enumeratePermanentTargets(ctx.state, ctx.seat, eff, ctx.registry);
            if (permTargets.length === 0) refuse(ctx, "target");
            for (const t of permTargets) {
              push(mode, { permanent: t });
            }
          } else if (mode.effects.some((e) => e.kind === "playFromHand")) {
            // "Employ an animal retainer from your hand" — the hand card
            // and its version are chosen at announcement like any other
            // target (p. 25), and ride in the option id.
            const eff = mode.effects.find((e) => e.kind === "playFromHand") as Extract<
              EffectPrimitive,
              { kind: "playFromHand" }
            >;
            const handChoices = playFromHandChoices(ctx, eff, m);
            if (handChoices.length === 0) refuse(ctx, "target");
            for (const c of handChoices) push(mode, c.params);
          } else if (mode.effects.some((e) => e.kind === "moveFromAshHeap")) {
            // "Move a vampire from your ash heap to …" (Possession): the
            // card is chosen at announcement and rides in the option id,
            // as Kiss of Lachesis's does (hand play §12.10.4 build 2).
            const eff = mode.effects.find((e) => e.kind === "moveFromAshHeap") as Extract<
              EffectPrimitive,
              { kind: "moveFromAshHeap" }
            >;
            const found = ashReviveChoices(ctx.state, ctx.registry, ctx.seat, eff.revive);
            if (found.length === 0) refuse(ctx, "target");
            for (const f of found) push(mode, { aheap: f.heap, acard: f.card.id });
          } else if (
            mode.effects.some((e) => e.kind === "actionStealPool" || e.kind === "actionTargetSeat")
          ) {
            // "…from another Methuselah": a SEAT target, one option each,
            // fixed at announcement like any other target (p. 25). The
            // generic `actionTargetSeat` shares the branch, and its
            // resolution below sets `targetSeat` the same way, so the two
            // lists cannot answer the question differently.
            // "…your predator or prey" narrows it (§9.4 gap 3); the ring walk
            // is the one in `predatorOf`/`preyOf`, and at two seats the two
            // are one seat, offered once.
            const ts = mode.effects.find((e) => e.kind === "actionTargetSeat");
            const near =
              ts?.kind === "actionTargetSeat" && ts.seats === "predatorOrPrey"
                ? new Set([predatorOf(ctx.state, ctx.seat), preyOf(ctx.state, ctx.seat)])
                : null;
            for (const s of ctx.state.seats) {
              if (s.ousted || s.id === ctx.seat) continue;
              if (near && !near.has(s.id)) {
                refuse(ctx, "target", "your predator or prey");
                continue;
              }
              push(mode, { seat: s.id });
            }
          } else if (removeFromAsh) {
            // "Remove N cards in <whose> ash heap from the game to
            // <payoff>". The cards are chosen at announcement like any
            // other target (p. 25); the action is UNDIRECTED whatever the
            // ash heap belongs to (glossary), so no target seat is set.
            const picks = ashHeapPicks(ctx, m, removeFromAsh);
            if (picks.length === 0) refuse(ctx, "target");
            for (const pick of picks) {
              push(mode, pick);
            }
          } else if (rider) {
            // Target fixed at announcement (p. 25).
            const targets = enumerateActionTargets(
              ctx.state,
              ctx.seat,
              m,
              rider,
              modeDisciplines(mode),
            );
            if (targets.length === 0) refuse(ctx, "target");
            for (const t of targets) {
              // "…and this acting vampire CAN burn N blood to move the
              // stolen vampire to your ready region" (Graverobbing
              // superior): optional and priced, so it is a second choice
              // made at announcement — one option per way, never decided
              // for the player (docs/taking-actions-design.md §5).
              if (rider.kind === "actionSteal" && rider.thenReady) {
                push(mode, { target: t, ready: "0" });
                if (m.blood >= rider.thenReady.bloodCost) {
                  push(mode, { target: t, ready: "1" });
                } else {
                  refuse(ctx, "cost", `${rider.thenReady.bloodCost} blood`);
                }
                continue;
              }
              push(mode, { target: t });
            }
          } else {
            push(mode, {});
          }
        }
      }
      return options;
    },

    resolve(play, ops) {
      // A multi-Discipline card has no mode to look up: which riders apply
      // is decided by the acting minion's Disciplines, read HERE, which is
      // announcement time for an action card (§6).
      const mode =
        spec.multiDiscipline && play.minion
          ? combinedMode(spec, getMinion(ops.state, play.minion))
          : modeOf(spec, play.mode, play.params["variant"]);
      const params: CardActionParams = { actionKind: spec.huntAction ? "hunt" : "cardEffect" };
      // "During that combat" credits ACCUMULATE: a multi-Discipline card
      // hangs one off each Discipline (Make the Misere), and both
      // spellings — `actionEnterCombat.riders` and the standalone
      // `rushRiders` clause — write here, so they cannot drift.
      const riders: NonNullable<CardActionParams["rushRiders"]> = {};
      let anyRider = false;
      const addRiders = (r: NonNullable<CardActionParams["rushRiders"]>): void => {
        anyRider = true;
        if (r.maneuver) riders.maneuver = (riders.maneuver ?? 0) + r.maneuver;
        if (r.press) riders.press = (riders.press ?? 0) + r.press;
        if (r.strength) riders.strength = (riders.strength ?? 0) + r.strength;
        if (r.noCombatEndsFirstRound) riders.noCombatEndsFirstRound = true;
        if (r.pressContinueOnly) {
          riders.pressContinueOnly = (riders.pressContinueOnly ?? 0) + r.pressContinueOnly;
        }
        if (r.handSize) riders.handSize = (riders.handSize ?? 0) + r.handSize;
        if (r.opposingMayEnd) riders.opposingMayEnd = true;
      };
      for (const e of mode.effects) {
        if (e.kind === "actionBleed") {
          params.actionKind = "bleed";
          params.bleedBonus = e.bonus;
        }
        if (e.kind === "actionStealth") {
          params.inherentStealth = e.amount;
        }
        if (e.kind === "rushRiders") {
          addRiders(e);
        }
        if (e.kind === "actionEnterCombat") {
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no rush target`);
          params.targetMinion = target;
          if (e.riders) addRiders(e.riders);
          // Every target term is a gate at announcement AND at resolution:
          // the target can unlock, gain blood or change capacity in
          // between (docs/hand-rush-design.md §4.1).
          params.rushTargetFilter = { ...rushTargetFilterOf(e), sourceRequires: specRequirement(spec) };
          // "If this acting vampire is not ready at the end of the action,
          // you burn 1 pool" (Rumble).
          if (e.burnPoolIfActorNotReady) {
            params.poolBurnIfActorNotReady = e.burnPoolIfActorNotReady;
          }
          // "That vampire may end combat before range is chosen … If he or
          // she does so, put this card on him or her" (Monomancy): the offer
          // rides on the rush combat, and the attachment is the card's
          // outcome, held aside until the combat is over (§4.4).
          if (e.opposingMayEnd && play.minion) {
            addRiders({ opposingMayEnd: true });
            params.combatOutcome = {
              kind: "outcome",
              actor: play.minion,
              seat: play.seat,
              cardId: play.card.id,
              name: spec.name,
              when: "opposingTookEnd",
              effect: { kind: "attachToOpposing", statics: e.opposingMayEnd.statics, tags: [spec.name] },
            };
          }
          // "…and LOCK a vampire" (Deep Song superior) — on success, and
          // consistent with the inversion below: an acting minion is
          // normally locked at announcement (p. 25).
          if (e.lockTarget) params.lockTarget = true;
          // "The target vampire is considered the acting minion during
          // that combat" (§3).
          if (e.invertRoles) params.invertCombatRoles = true;
          // "At the end of that combat, …" — fixed at announcement (p. 25)
          // and installed on the rush's own combat by `finishAction`.
          if (e.outcome && play.minion) {
            const eff = e.outcome.effect;
            params.combatOutcome = {
              kind: "outcome",
              actor: play.minion,
              seat: play.seat,
              cardId: play.card.id,
              name: spec.name,
              when: e.outcome.when,
              effect:
                eff.kind === "attachToActor"
                  ? { kind: "attachToActor", statics: eff.statics, tags: eff.tags ?? [spec.name] }
                  : eff,
            };
          }
        }
        if (e.kind === "attachSelf" && e.target === "anyMinion") {
          // "Ⓓ Put this card on a minion": the Ⓓ makes it directed, and
          // directedness derives from the named minion's controller
          // (p. 25). It does NOT fight them — the Mind Numb shape.
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no attach target`);
          params.targetMinion = target;
          params.noCombat = true;
        }
        if (e.kind === "actionDiablerize") {
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no diablerie target`);
          params.targetMinion = target;
        }
        if (e.kind === "actionStealBlood") {
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no steal target`);
          params.targetMinion = target;
          params.noCombat = true;
        }
        if (e.kind === "putInPlayOnSuccess" && e.chooseVampire === true) {
          // Named for directedness (p. 25), never to fight — the stun shape.
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no vampire chosen`);
          params.targetMinion = target;
          params.noCombat = true;
        }
        if (e.kind === "actionStun") {
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no stun target`);
          // Named for directedness (p. 25), NOT to fight: without
          // `noCombat` a successful action with a targetMinion rushes it.
          params.targetMinion = target;
          params.noCombat = true;
        }
        if (
          e.kind === "actionUnlockMinion" ||
          e.kind === "actionLockMinion" ||
          e.kind === "actionDamageMinion"
        ) {
          // Wave 87's find: `targetRider` OFFERING a target is not the same as
          // the target REACHING the frame. The option list and this params
          // switch are two lists answering one question, and these three
          // primitives were in the first only — so every option enumerated
          // correctly and every payoff silently did nothing.
          // docs/choosing-a-minion-design.md §5
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no target minion`);
          params.targetMinion = target;
          // Named to be AFFECTED, never to be fought (the Mind Numb shape).
          params.noCombat = true;
          // And the Ⓓ is the card's, not the target's: Precognizant Mobility
          // unlocks another Methuselah's vampire without being directed at
          // them (p. 25).
          if (!e.directed) params.targetNotDirecting = true;
        }
        if (e.kind === "actionBurnBloodOrDamage") {
          // One list, two kinds of target: a minion rides as
          // `targetMinion`, a retainer (a card in play) as
          // `targetPermanent`. Both make the Ⓓ point at the controller
          // (p. 25), and neither is fought. §6.1
          const target = play.params["target"];
          if (!target) throw new Error(`${spec.name}: no target`);
          if (findMinion(ops.state, target)) {
            params.targetMinion = target;
            params.noCombat = true;
          } else {
            params.targetPermanent = target;
          }
        }
        if (e.kind === "actionStealPool" || e.kind === "actionTargetSeat") {
          const seat = play.params["seat"];
          if (!seat) throw new Error(`${spec.name}: no target Methuselah`);
          params.targetSeat = seat;
        }
        if (e.kind === "actionOnPermanent") {
          const permanent = play.params["permanent"];
          if (!permanent) throw new Error(`${spec.name}: no target card in play`);
          params.targetPermanent = permanent;
        }
      }
      if (anyRider) params.rushRiders = riders;
      if (spec.blockedAsTorpor) params.blockedAsTorpor = true;
      ops.announceCardAction(play, params);
      // Effects that must be in place BEFORE the block window, not at
      // resolution: "titled vampires cannot block THIS action", and "if
      // this action is blocked, the actor gets X in the resulting
      // combat". A blocked action never resolves, so registering these in
      // `resolveCardAction` would mean they never applied in exactly the
      // case they are written for. docs/bleed-riders-sweep.md
      for (const e of mode.effects) {
        if (e.kind === "blockRestriction") {
          if (e.who === "chosen") {
            const t = play.params["target"];
            if (t) ops.restrictBlocking("chosen", t);
          } else {
            ops.restrictBlocking(e.who);
          }
        }
        // "Anarchs get −1 intercept DURING THIS ACTION" (Fiendish Tongue)
        // shapes the block window, so it belongs here for the same reason
        // the two clauses below do.
        if (e.kind === "modifyFilteredIntercept") {
          ops.modifyFilteredIntercept(e.amount, spec.name, {
            ...(e.kinds ? { kinds: e.kinds } : {}),
            ...(e.younger ? { younger: true } : {}),
            ...(e.sects ? { sects: e.sects } : {}),
          });
        }
        if (e.kind === "actorCombatRider") {
          const riders: Parameters<EngineOps["grantActorCombatRider"]>[0] = {};
          if (e.prevent) riders.prevent = e.prevent;
          if (e.strength) riders.strength = e.strength;
          if (e.maneuver) riders.maneuver = e.maneuver;
          if (e.maneuverFirstRound) riders.maneuverFirstRound = e.maneuverFirstRound;
          if (e.press) riders.press = e.press;
          if (e.handStrikesAggravated) riders.handStrikesAggravated = true;
          if (e.combatAggravated) riders.combatAggravated = true;
          ops.grantActorCombatRider(riders);
        }
      }
    },

    resolveCardAction(af, ops) {
      // A multi-Discipline card resolves the SAME combined mode it
      // announced — `modeOf` would find only the first printed clause,
      // which is the trap the next card of this shape (Break the Bonds,
      // whose riders fire on bleed success) would have fallen into.
      const actor = spec.multiDiscipline ? findMinion(ops.state, af.acting) : null;
      const mode = actor
        ? combinedMode(spec, actor)
        : modeOf(spec, af.card?.mode ?? null, af.card?.params["variant"]);
      const bleedOk =
        af.actionKind !== "bleed" || currentBleed(ops.state, af) >= 1;
      // "Only usable by a vampire in torpor": if the actor has left torpor
      // by resolution, the action FIZZLES — the cost is paid, it counts as
      // successful, and nothing else happens [ANK 20220218]. One check for
      // the family, ahead of every effect (docs/tremere-antitribu-design.md §9.3).
      if (spec.usable.includes("byTorporVampire") && !findMinion(ops.state, af.acting)?.inTorpor) {
        return;
      }
      for (const e of mode.effects) {
        switch (e.kind) {
          case "leaveTorpor": {
            // To the ready region, lock state unchanged, no blood paid
            // [ANK 20181017]. A hostage counter placed mid-action bars the
            // move (Carver's Meat Packing).
            const actor = findMinion(ops.state, af.acting);
            if (actor?.inTorpor && !heldHostage(actor)) {
              ops.emit({ type: "LeftTorpor", minion: actor.id });
            }
            break;
          }
          case "becomesVampire": {
            // The token itself entered play through
            // `becomesVampireOnSuccess`, which the engine runs before the
            // effects; this is the second sentence. "You CAN search…" is
            // optional and finding nothing is always legal (p. 14, p. 48),
            // but the frame is NOT `optional`: declining an optional frame
            // never calls `applyChoice`, which would skip the shuffle
            // p. 14 makes mandatory. "Find nothing" is an ordinary answer.
            // Choice frames are a STACK — the last raised is asked first — so
            // they are raised in REVERSE printed order: the blood question
            // goes on first, the Discipline master search on top of it. That
            // way a +1-capacity master has landed before the blood is offered,
            // and the offer includes the room it made
            // (docs/new-vampires-design.md §4).
            if (e.bloodFromActor !== undefined) {
              ops.raiseChoice({
                seat: af.actingSeat,
                cardName: spec.name,
                cardId: af.card?.instance.id ?? "",
                key: "tokenBlood",
                params: {
                  minion: af.card?.instance.id ?? "",
                  actor: af.acting,
                  max: String(e.bloodFromActor),
                },
                optional: false,
              });
            }
            if (e.searchDisciplineMaster || e.disciplineMasterFromHand) {
              ops.raiseChoice({
                seat: af.actingSeat,
                cardName: spec.name,
                cardId: af.card?.instance.id ?? "",
                key: "searchDiscipline",
                params: {
                  minion: af.card?.instance.id ?? "",
                  // Tumnimos: "…FROM YOUR HAND" — so no library, and no shuffle.
                  ...(e.disciplineMasterFromHand ? { zones: "hand" } : {}),
                },
                optional: false,
              });
            }
            break;
          }
          case "attachSelf":
            // "…and unlock them" (Abbot). The card itself attaches via
            // `attachOnSuccess`; this is the extra clause.
            if (e.unlockActor) {
              const actor = findMinion(ops.state, af.acting);
              if (actor?.locked) ops.emit({ type: "MinionUnlocked", minion: af.acting });
            }
            break;
          case "selfDamageAfterAction":
            // "…this vampire takes 1 unpreventable environmental
            // aggravated damage" (Rutor's Hand). Here — in
            // `resolveCardAction`, which fires only on SUCCESS — because
            // p. 27 is unambiguous that a blocked action's card effects do
            // not happen (docs/action-attachments-design.md §8.2).
            ops.damageAfterAction(
              af.acting,
              e.amount,
              e.aggravated,
              e.optOutBlood !== undefined && af.card
                ? {
                    blood: e.optOutBlood,
                    cardName: spec.name,
                    cardId: af.card.instance.id,
                  }
                : undefined,
            );
            break;
          case "actionDiablerize": {
            // "Ⓓ Diablerize a vampire in torpor" — the engine's own
            // five-step resolution (p. 34). This card's riders are read
            // BEFORE it, because step 3 burns the victim and step 5 calls the
            // blood hunt (docs/torpor-prey-design.md §2).
            const victimId = af.card?.params["target"];
            if (!victimId) throw new Error(`${spec.name}: no diablerie target`);
            const prey = findMinion(ops.state, victimId);
            const eater = findMinion(ops.state, af.acting);
            if (!prey || !eater || !prey.inTorpor) break;
            // "…may gain one level of a Discipline THE VICTIM HAD": read now,
            // because after step 3 there is no victim to read.
            const victimDisciplines =
              e.gainVictimDiscipline === true ? Object.keys(prey.disciplines) : [];
            if (e.bloodHuntVotes) {
              const rider: { minion?: MinionId; sect?: Sect; amount: number } = {
                amount: e.bloodHuntVotes.amount,
              };
              if (e.bloodHuntVotes.actor === true) rider.minion = eater.id;
              if (e.bloodHuntVotes.sect !== undefined) rider.sect = e.bloodHuntVotes.sect;
              eater.bloodHuntVoteRiders = [...(eater.bloodHuntVoteRiders ?? []), rider];
            }
            // QUEUED, not committed here: the engine commits it once this
            // card's effects are done, still inside the action, and the blood
            // hunt it pushes runs before anything printed for after action
            // resolution (docs/hand-rush-design.md §5.4).
            af.pendingDiablerie = { diablerist: eater.id, victim: prey.id };
            if (victimDisciplines.length > 0) {
              ops.raiseChoice({
                seat: af.actingSeat,
                cardName: spec.name,
                cardId: af.card?.instance.id ?? "",
                // NOT `diablerieDiscipline`: that key is the ENGINE's, for
                // step 4's master-Discipline search (p. 34), and a choice key
                // is a GLOBAL namespace — raising a frame under a key the
                // engine owns sends the answer to the engine's handler and
                // the card's own question is never asked.
                key: "victimDiscipline",
                // "MAY gain": declining is a plain pass.
                optional: true,
                params: { minion: eater.id, disciplines: victimDisciplines.join(",") },
              });
            }
            break;
          }
          case "actionStealBlood": {
            // "Steal 1 blood or life": it MOVES, so the victim burns and
            // the actor gains — clamped to what the victim actually has.
            const target = af.card?.params["target"];
            if (!target) throw new Error(`${spec.name}: no steal target`);
            const victim = findMinion(ops.state, target);
            const actor = findMinion(ops.state, af.acting);
            if (!victim || !actor) break;
            const amount = Math.min(e.amount, victim.blood);
            if (amount <= 0) break;
            ops.emit({ type: "BloodBurned", minion: victim.id, amount });
            ops.emit({ type: "BloodGained", minion: actor.id, amount });
            break;
          }
          case "addUncontrolledBlood": {
            const target = af.card?.params["target"];
            if (!target) throw new Error(`${spec.name}: no uncontrolled target`);
            ops.emit({
              type: "UncontrolledBloodAdded",
              seat: af.actingSeat,
              minion: target,
              amount: e.amount,
            });
            break;
          }
          case "actionGainBlood": {
            // "This vampire gains N blood" on a successful action
            // (Restoration); excess over capacity drains as usual.
            //
            // "IF this vampire has 4 or more blood" (Entrenching) — read
            // NOW, on a TOTAL lookup: the actor can have left play, and
            // the blood it spent on the way here counts against it.
            if (e.ifActorBloodAtLeast !== undefined) {
              const actor = findMinion(ops.state, af.acting);
              if (!actor || actor.blood < e.ifActorBloodAtLeast) break;
            }
            ops.emit({ type: "BloodGained", minion: af.acting, amount: e.amount });
            break;
          }
          case "actionGainPool":
            // "…and YOU gain N pool" (Spoils of War) — the acting
            // minion's CONTROLLER, which is the seat that played the card.
            ops.emit({ type: "PoolGained", seat: af.actingSeat, amount: e.amount });
            break;
          case "cryptToUncontrolled":
            // "Move the top card from your crypt to your uncontrolled
            // region" (Kindred Intelligence) — the action twin of the
            // master (Effective Management), sharing both the effect and
            // its empty-crypt ruling.
            ops.drawFromCrypt(af.actingSeat);
            break;
          case "playFromHand":
            // "Employ an animal retainer from your hand ignoring
            // requirements" (Biothaumaturgic Experiment) — the choice was
            // fixed at announcement and rides in the action's params.
            applyPlayFromHand(ops, e, af.actingSeat, af.acting, af.card?.params ?? {});
            break;
          case "moveFromAshHeap":
            applyAshRevive(ops, e.revive, af.actingSeat, af.card?.params ?? {});
            break;
          case "searchEquip": {
            // p. 48: "You do NOT search your library until the action is
            // successful", and the card is never announced — so this is
            // raised HERE, at resolution, not fixed in the option id like
            // every other target (docs/library-search-design.md §2).
            if (e.deterministic) {
              searchEquipDeterministic(spec, e, af.actingSeat, af.acting, ops);
              break;
            }
            ops.raiseChoice({
              seat: af.actingSeat,
              cardName: spec.name,
              cardId: af.card?.instance.id ?? "",
              key: "searchEquip",
              // The version played: Children of Stone's levels differ.
              params: { minion: af.acting, ...(af.card?.mode ? { level: af.card.mode } : {}) },
              // See the note on searchStore: "Find nothing" is the decline,
              // because a plain pass would skip the mandatory shuffle.
              optional: false,
            });
            break;
          }
          case "searchCrypt": {
            // "Search your crypt for a younger vampire…" (Soul Scan) — on
            // success, at resolution, measured against the actor then. The
            // MODE's filter rides on the frame, since the two levels differ.
            ops.raiseChoice({
              seat: af.actingSeat,
              cardName: spec.name,
              cardId: af.card?.instance.id ?? "",
              key: "searchCrypt",
              params: {
                minion: af.acting,
                ...(e.youngerThanActor ? { younger: "1" } : {}),
                ...(e.maxObfuscate ? { maxObf: e.maxObfuscate } : {}),
              },
              optional: false,
            });
            break;
          }
          case "actionStun": {
            // The target was fixed at announcement; it can have left play
            // or been sent to torpor in between.
            const t = af.targetMinion;
            if (t && findMinion(ops.state, t)) ops.stun(t);
            break;
          }
          case "bankBloodSweep": {
            // "Each ready <filter> vampire gains N blood from the blood
            // bank" — re-derived AT RESOLUTION, never from a list taken at
            // announcement: the action locks the actor (p. 25) and a
            // reaction can burn, lock or torpor a vampire in between.
            for (const m of bankBloodRecipients(ops.state, af.actingSeat, e.who)) {
              ops.emit({ type: "BloodGained", minion: m.id, amount: e.amount });
            }
            break;
          }
          case "bankBloodSplit": {
            const chosen = (af.card?.params["target"] ?? "").split("|").filter(Boolean);
            if (chosen.length === 0) throw new Error(`${spec.name}: no blood recipients`);
            // The split is identified by HOW MANY it feeds, which is what
            // the option id already carries. Both printed splits differ in
            // that number, and a card whose two splits fed the same count
            // would need the index in the id instead.
            const sp = e.splits.find((x) => x.targets === chosen.length);
            if (!sp) break;
            // Re-derived, not trusted: a recipient chosen at announcement
            // can be burned, locked or filled up before the action
            // resolves, and the card's filter is a condition on the
            // MOMENT THE BLOOD MOVES.
            const still = new Set(
              bankBloodRecipients(ops.state, af.actingSeat, e.who).map((m) => m.id),
            );
            for (const id of chosen) {
              if (!still.has(id)) continue;
              ops.emit({ type: "BloodGained", minion: id, amount: sp.amount });
            }
            break;
          }
          case "actionAddBloodToVampire": {
            // "Add N blood to another vampire" — the chosen in-play
            // vampire (Fifth Tradition: Hospitality).
            const target = af.card?.params["target"];
            if (!target) throw new Error(`${spec.name}: no blood target`);
            const t = findMinion(ops.state, target);
            if (!t) break; // it can leave play between announce and resolve
            // "…not to exceed their starting life": the BloodGained clamp
            // covers vampires, but an ally's capacity is a reference and
            // not a cap (p. 11), so the amount is trimmed here instead.
            const amount = e.capped
              ? Math.max(0, Math.min(e.amount, capacityOf(t) - t.blood))
              : e.amount;
            if (amount > 0) {
              ops.emit({ type: "BloodGained", minion: target, amount });
            }
            break;
          }
          case "poolGainOnBleedSuccess":
            // "If the bleed is successful (for 1 or more)".
            if (bleedOk) {
              ops.emit({ type: "PoolGained", seat: af.actingSeat, amount: e.amount });
            }
            break;
          case "drawOnBleedSuccess":
            // The same condition paid in CARDS. "(Discard afterward)" is p. 7's
            // discard-down, which `drawUpToHandSize` already enforces on the way
            // back — so the draw is written, not the discard.
            // docs/bleed-payoffs-design.md §3
            if (bleedOk) {
              ops.drawCards(af.actingSeat, e.count);
              // DISCARD down, not draw up. `drawUpToHandSize` refills a short
              // hand, which is the opposite of what "(discard afterward)" asks
              // for: a hand under size should be left alone, and the two ops
              // are only interchangeable when the hand is already full.
              ops.discardDownToHandSize(af.actingSeat, spec.name, af.card?.instance.id ?? "");
            }
            break;
          case "actionUnlockMinion": {
            // The target was chosen at announcement and rides on the frame. A
            // TOTAL read: it can have left play since (§2).
            const who = af.targetMinion;
            const m2 = who ? findMinion(ops.state, who) : null;
            if (m2?.locked) ops.emit({ type: "MinionUnlocked", minion: m2.id });
            break;
          }
          case "actionLockMinion": {
            const who = af.targetMinion;
            const m2 = who ? findMinion(ops.state, who) : null;
            if (m2 && !m2.locked) ops.emit({ type: "MinionLocked", minion: m2.id });
            break;
          }
          case "actionDamageMinion": {
            const who = af.targetMinion;
            if (!who || !findMinion(ops.state, who)) break;
            // Environmental: nobody's damage, so no prevention window opens and
            // no reaction reads it (§4).
            ops.applyEnvironmentalDamage(who, e.amount, false);
            break;
          }
          case "actionBurnBloodOrDamage": {
            // Fixed at announcement (p. 25), so either target can be gone
            // by now — a TOTAL read. §6.1
            const who = af.targetMinion ? findMinion(ops.state, af.targetMinion) : null;
            if (who?.kind === "vampire") {
              const n = Math.min(e.blood, who.blood);
              if (n > 0) ops.emit({ type: "BloodBurned", minion: who.id, amount: n });
            } else if (who) {
              // "Unpreventable": environmental, so no prevention window
              // opens. An ally it burns is burned by THIS Ⓓ action
              // [ANK 20220507], which `burnerOf` reads off the frame.
              ops.applyEnvironmentalDamage(who.id, e.damage, false);
            } else if (af.targetPermanent && ops.controllerOfEntry(af.targetPermanent) !== null) {
              ops.burnRetainerLife(af.targetPermanent, e.damage);
            }
            break;
          }
          case "actionDrawThenDiscard":
            ops.drawCards(af.actingSeat, e.count);
            ops.discardDownToHandSize(
              af.actingSeat,
              spec.name,
              af.card?.instance.id ?? "",
            );
            break;
          case "unlockOnBleedSuccess": {
            // The third on-success rider, in the same switch as the other two
            // so it actually runs for an ACTION card (§3).
            if (!bleedOk) break;
            const actor = findMinion(ops.state, af.acting);
            if (actor?.locked) ops.emit({ type: "MinionUnlocked", minion: actor.id });
            break;
          }
          case "eachUnlockedVampireGainsBlood": {
            // "Each of your UNLOCKED vampires gains N blood from the blood
            // bank" — vampires only, so an unlocked ally is not one, and the
            // actor is locked by its own announcement and so is excluded by the
            // card's own wording. §4
            for (const mm of getSeat(ops.state, af.actingSeat).minions) {
              if (mm.kind !== "vampire" || mm.locked || mm.inTorpor) continue;
              ops.emit({ type: "BloodGained", minion: mm.id, amount: e.amount });
            }
            break;
          }
          case "actionOnPermanent": {
            const id = af.targetPermanent;
            if (!id) break;
            // It can leave play between announcement and resolution.
            const owner = ops.controllerOfEntry(id);
            if (owner === null) break;
            // Rewilding: "…and burn 2 pool from its controller" — read
            // BEFORE the card leaves play, since burning it may change
            // what `controllerOfEntry` can find.
            if (e.poolFromController) {
              ops.emit({ type: "PoolBurned", seat: owner, amount: e.poolFromController });
            }
            if (e.outcome === "steal") ops.changePermanentControl(id, af.actingSeat);
            else ops.burnPermanent(id);
            break;
          }
          case "actionStealPool": {
            // "Ⓓ Steal N pool from another Methuselah" — it moves, so the
            // target burns exactly what the actor gains.
            const victim = af.target;
            if (victim === null) break;
            const took = Math.min(e.amount, getSeat(ops.state, victim).pool);
            if (took <= 0) break;
            ops.emit({ type: "PoolBurned", seat: victim, amount: took });
            ops.emit({ type: "PoolGained", seat: af.actingSeat, amount: took });
            break;
          }
          case "stealMinionOnSuccess": {
            const target = af.card?.params["target"];
            if (!target) throw new Error(`${spec.name}: no steal target`);
            // It can leave play between announcement and resolution.
            if (!findMinion(ops.state, target)) break;
            ops.changeMinionControl(target, af.actingSeat);
            break;
          }
          case "actionSteal": {
            const target = af.card?.params["target"];
            if (!target) throw new Error(`${spec.name}: no steal target`);
            if (e.what === "retainer") {
              // A retainer is a card in play on a minion: it moves with
              // the attachment op, and its controller changes with it
              // (p. 16). The bearer is looked up rather than trusted —
              // the retainer or its host can be gone by resolution.
              const host = ops.state.seats
                .flatMap((s) => s.minions)
                .find((m) => m.attached.some((p) => p.card.id === target));
              if (!host) break;
              ops.moveAttachment(target, af.acting, af.actingSeat);
              break;
            }
            // An ally IS a minion, and so is a torpid vampire: control of
            // the whole MinionState moves, carrying everything on it.
            if (!findMinion(ops.state, target)) break;
            if (e.untilEndOfTurn) ops.borrowMinion(target, af.actingSeat);
            else ops.changeMinionControl(target, af.actingSeat);
            // "…and this acting vampire can burn N blood to move the
            // stolen vampire to your ready region" — optional and priced,
            // so the choice rides in the option id (§5).
            if (e.thenReady && af.card?.params["ready"] === "1") {
              const actor = findMinion(ops.state, af.acting);
              const stolen = findMinion(ops.state, target);
              if (actor && stolen && actor.blood >= e.thenReady.bloodCost && stolen.inTorpor) {
                if (e.thenReady.bloodCost > 0) {
                  ops.emit({
                    type: "BloodBurned",
                    minion: actor.id,
                    amount: e.thenReady.bloodCost,
                  });
                }
                ops.emit({ type: "LeftTorpor", minion: stolen.id });
              }
            }
            break;
          }
          case "actionPairCombat": {
            // "The chosen vampires enter combat" (Taunt the Caged Beast
            // `[ANI]`) — both chosen at announcement, queued so the combat
            // re-checks that both are still ready. The PREY's vampire takes
            // the first slot because it goes first [LSJ 20070319]; neither
            // is the acting minion of this action (§4.6).
            const first = af.card?.params["prey"];
            const second = af.card?.params["pred"];
            if (!first || !second || !af.card) break;
            ops.queueCombat(first, second, {
              kind: "outcome",
              actor: first,
              seat: af.actingSeat,
              cardId: af.card.instance.id,
              name: spec.name,
              when: "oneCombatantReady",
              effect: { kind: "readyGainsBlood", amount: e.readyGainsBlood },
            });
            break;
          }
          case "attachToOpponent": {
            const target = af.card?.params["target"];
            if (!target || !af.card) throw new Error(`${spec.name}: no attach target`);
            const bearer = findMinion(ops.state, target);
            if (!bearer) break;
            ops.putPermanentInPlay({
              card: af.card.instance,
              seat: bearer.controller,
              attachTo: bearer.id,
              statics: {},
              tags: [spec.name],
              // p. 16: it stays the acting Methuselah's card even though
              // it sits on somebody else's vampire.
              controller: af.actingSeat,
              // The vampire that PLAYED it — this card feeds and dies
              // with them, not with its bearer (§6).
              linkedMinion: af.acting,
              // "The attached vampire does not unlock as normal" — the
              // persistent form built for Toreador Grand Ball, set at
              // entry because that is where the field is written.
              ...(e.preventsUnlock ? { preventsUnlock: bearer.id } : {}),
            });
            if (e.lockBearer && !bearer.locked) {
              ops.emit({ type: "MinionLocked", minion: bearer.id });
            }
            break;
          }
          case "actionRemoveFromAshHeap": {
            const heapSeat = af.card?.params["heap"];
            if (!heapSeat) throw new Error(`${spec.name}: no ash heap chosen`);
            // Library cards only, matching what was enumerated: a burnt
            // vampire is in the heap and is not one of "N cards".
            const heap = (getSeat(ops.state, heapSeat).ashHeap ?? []).filter((c) => !c.crypt);
            const one = af.card?.params["card"];
            if (one) {
              // "Remove AN ALLY in any Methuselah's ash heap".
              ops.removeFromAshHeap(heapSeat, one);
            } else {
              // "Remove 7 cards in your prey's ash heap" — the cards are
              // not named on the card, so the top N go. Re-read here
              // rather than at announcement: the heap can have changed.
              for (const c of heap.slice(0, e.count)) {
                ops.removeFromAshHeap(heapSeat, c.id);
              }
            }
            if (e.burnPool) {
              ops.emit({ type: "PoolBurned", seat: heapSeat, amount: e.burnPool });
            }
            const payoff = af.card?.params["payoff"];
            const actor = findMinion(ops.state, af.acting);
            // On a HUNT action (Psychophagia) the blood is the hunt's: it
            // takes "+N hunt", Masquerade Endangered can strip it, and only
            // gaining it makes the hunt successful.
            // docs/hunt-success-design.md §1
            const gain = (amount: number): void => {
              if (!actor) return;
              if (af.actionKind === "hunt") ops.payHunt(af, amount);
              else ops.emit({ type: "BloodGained", minion: actor.id, amount });
            };
            if (actor && payoff === "gain" && e.gainBlood) gain(e.gainBlood);
            if (actor && payoff === "unlock" && e.unlockInstead) {
              gain(e.unlockInstead.blood);
              ops.emit({ type: "MinionUnlocked", minion: actor.id });
            }
            // "…or to add N life to a zombie ally you control". The
            // recipient was fixed at announcement; re-read it, because it
            // can have left play since (the `findMinion` rule).
            if (payoff === "life" && e.addAllyLife) {
              const to = findMinion(ops.state, af.card?.params["recipient"] ?? "");
              if (to) {
                // `BloodGained` clamps an ally at `capacityOf`, which for
                // an ally is its printed starting life (p. 11) — so "not
                // to exceed" needs no arithmetic here.
                ops.emit({ type: "BloodGained", minion: to.id, amount: e.addAllyLife.amount });
              }
            }
            break;
          }
          case "targetDiscardsOnBleed": {
            if (!bleedOk || af.target === null) break;
            const hand = getSeat(ops.state, af.target).hand;
            if (hand.length === 0 || !af.card) break;
            // "…discards N cards OF THEIR CHOICE" — asked of the TARGET,
            // repeatedly, the Fragment of the Book of Nod shape.
            ops.raiseChoice({
              seat: af.target,
              cardName: spec.name,
              cardId: af.card.instance.id,
              key: "targetDiscard",
              params: { left: String(e.count) },
            });
            break;
          }
          case "discardPhaseUnlockOnBleed": {
            // `bleedOk` above already means "the bleed was for 1 or more",
            // and resolveCardAction runs only on success.
            if (!bleedOk) break;
            const actor = findMinion(ops.state, af.acting);
            if (!actor || actor.clan !== e.clan) break;
            ops.grantDiscardPhaseUnlock(actor.id);
            break;
          }
          case "peekAndDiscard": {
            // "Look at your prey's hand and discard one card of your
            // choice from it" — the choice belongs to the ACTOR, and the
            // prey's seat rides in the params. An empty hand raises
            // nothing (a frame with no answers would hang the settle loop
            // — the fuzz found that with The Rack).
            if (!af.card) break;
            const victim = preyOf(ops.state, af.actingSeat);
            const seen = getSeat(ops.state, victim).hand;
            if (seen.length === 0) break;
            // THE LOOK IS THE EVENT. Recorded here, at the moment the card
            // says "look at your prey's hand", and not in the choice's
            // option list — an option list is a pure read, and the actor
            // has seen the hand whether or not they go on to discard from
            // it. Without this the actor forgot the cards they did not
            // take the instant the frame popped
            // (docs/knowledge-design.md).
            ops.emit({
              type: "CardsRevealed",
              to: af.actingSeat,
              cards: seen.map((c) => c.id),
            });
            ops.raiseChoice({
              seat: af.actingSeat,
              cardName: spec.name,
              cardId: af.card.instance.id,
              key: "peekDiscard",
              params: { victim, left: String(e.count) },
            });
            break;
          }
          case "lockTargetMinionOnBleed": {
            if (!bleedOk || af.target === null) break;
            // "…you CAN lock a minion controlled by the target
            // Methuselah": one legal answer means it is automatic, several
            // raise a choice — the Brujah Debate precedent.
            const seatOf = ops.state.seats.find((s) => s.id === af.target);
            // "a minion" — no "ready", so in torpor too (§6.7).
            const targets = (seatOf?.minions ?? []).filter((m) => !m.locked);
            if (targets.length === 0) break;
            if (targets.length === 1) {
              ops.emit({ type: "MinionLocked", minion: targets[0]!.id });
              break;
            }
            if (af.card) {
              ops.raiseChoice({
                seat: af.actingSeat,
                cardName: spec.name,
                cardId: af.card.instance.id,
                key: "lockTarget",
                params: { target: af.target },
                optional: true,
              });
            }
            break;
          }
          case "cryptDrawOnBleedSuccess": {
            if (!bleedOk) break;
            const actor = findMinion(ops.state, af.acting);
            if (!actor || actor.blood < e.bloodCost) break;
            if (getSeat(ops.state, af.actingSeat).crypt.length === 0) break;
            // "…CAN burn N blood to draw": optional, so it is asked.
            if (af.card) {
              ops.raiseChoice({
                seat: af.actingSeat,
                cardName: spec.name,
                cardId: af.card.instance.id,
                key: "cryptDraw",
                params: { minion: af.acting, cost: String(e.bloodCost) },
                optional: true,
              });
            }
            break;
          }
          case "targetLocksOwnMinion": {
            // The choice belongs to the BLEED TARGET, not to the actor.
            if (af.target === null || !af.card) break;
            ops.raiseChoice({
              seat: af.target,
              cardName: spec.name,
              cardId: af.card.instance.id,
              key: "lockOwnMinion",
            });
            break;
          }
          case "bloodOnBleedSuccess": {
            if (!bleedOk) break;
            const target = af.card?.params["target"];
            if (!target) throw new Error(`${spec.name}: no blood target`);
            const controlled = getSeat(ops.state, af.actingSeat).minions.some(
              (m) => m.id === target,
            );
            if (controlled) {
              ops.emit({ type: "BloodGained", minion: target, amount: e.amount });
            } else {
              ops.emit({
                type: "UncontrolledBloodAdded",
                seat: af.actingSeat,
                minion: target,
                amount: e.amount,
              });
            }
            break;
          }
          case "handWindow": {
            // A card played by hand: success is when its effect is due
            // (docs/hand-play-design.md §2). A bleed's window already
            // opened before the burn (`beforeActionSuccess`), so not twice.
            // Raised while choices are deferred, it is asked the moment
            // the action's resolution is over.
            if (e.beforeBurn || !af.card) break;
            raiseHandWindow(ops, {
              seat: af.actingSeat,
              cardName: spec.name,
              cardId: af.card.instance.id,
              actionId: af.actionId,
              actor: af.acting,
              ...(e.damage ? { damage: e.damage } : {}),
              ...(e.skipUnlock ? { skipUnlock: true } : {}),
            });
            break;
          }
          default:
            break;
        }
      }
    },

    // "When it succeeds, the hand window opens BEFORE the pool is burned"
    // (docs/hand-play-design.md §9.2, the owner's option (a)): a bleed played
    // by hand prints its own "+N bleed", and the player adds it with the
    // bleed tool while the engine still has the burn to do.
    ...(spec.modes.some((m) => m.effects.some((e) => e.kind === "handWindow" && e.beforeBurn))
      ? {
          beforeActionSuccess(af: ActionFrame, ops: EngineOps): void {
            if (!af.card) return;
            const mode = modeOf(spec, af.card.mode, af.card.params["variant"]);
            const w = mode.effects.find((e) => e.kind === "handWindow" && e.beforeBurn);
            if (w?.kind !== "handWindow") return;
            raiseHandWindow(ops, {
              seat: af.actingSeat,
              cardName: spec.name,
              cardId: af.card.instance.id,
              actionId: af.actionId,
              beforeBurn: true,
              actor: af.acting,
              ...(w.damage ? { damage: w.damage } : {}),
              ...(w.skipUnlock ? { skipUnlock: true } : {}),
            });
          },
        }
      : {}),

    /**
     * Choices raised by an action's own effects. Generic rather than
     * bespoke per card, so any spec using these primitives gets them:
     * `cryptDraw` is the actor's optional "burn N blood to draw", and
     * `lockOwnMinion` belongs to the BLEED TARGET, not the actor.
     * docs/bleed-riders-sweep.md
     */
    choiceOptions(frame, state) {
      if (frame.key === "cryptDraw") {
        const minion = frame.params?.["minion"];
        const cost = frame.params?.["cost"] ?? "0";
        if (!minion) return [];
        return [
          {
            id: `choice:${spec.name}:${frame.cardId}:cryptDraw:yes`,
            kind: "answerChoice" as const,
            label: `${spec.name}: burn ${cost} blood to draw a crypt card`,
            params: { minion, cost },
          },
        ];
      }
      if (frame.key === "lockOwnMinion") {
        return getSeat(state, frame.seat)
          .minions.filter((m) => isReady(m) && !m.locked)
          .map((m) => ({
            id: `choice:${spec.name}:${frame.cardId}:lockOwnMinion:${m.id}`,
            kind: "answerChoice" as const,
            label: `${spec.name}: lock ${m.name}`,
            params: { minion: m.id },
          }));
      }
      return [];
    },
    applyChoice(frame, choice, ops) {
      const minion = choice.params["minion"];
      if (!minion) return;
      if (frame.key === "lockOwnMinion") {
        ops.emit({ type: "MinionLocked", minion });
        return;
      }
      if (frame.key === "cryptDraw") {
        const cost = Number(choice.params["cost"] ?? "0");
        const top = getSeat(ops.state, frame.seat).crypt[0];
        if (!top) return;
        if (cost > 0) ops.emit({ type: "BloodBurned", minion, amount: cost });
        // A crypt card drawn goes to its owner's uncontrolled region (p. 3).
        ops.emit({ type: "CryptCardDrawn", seat: frame.seat, minion: top.id });
      }
    },
  };
  if (hasAttachSelf) {
    handler.attachOnSuccess = (modeLevel) => {
      const mode = modeOf(spec, modeLevel, undefined);
      const eff = mode.effects.find((e) => e.kind === "attachSelf") as
        | Extract<EffectPrimitive, { kind: "attachSelf" }>
        | undefined;
      // The clause can sit on ONE printed version only (Biothaumaturgic
      // Experiment): the other version burns as normal.
      if (!eff) return null;
      // The shorthand fields, then anything the card spells out in full.
      const statics: PermanentStatics = { ...(eff.statics ?? {}) };
      if (eff.bleed) statics.bleed = eff.bleed;
      if (eff.strength) statics.strength = eff.strength;
      if (eff.conditional) statics.conditional = eff.conditional;
      if (eff.maneuverPerCombat) statics.maneuverPerCombat = eff.maneuverPerCombat;
      const r: {
        statics: PermanentStatics;
        tags: string[];
        locked?: boolean;
        bearerFromTarget?: boolean;
        grantsTitle?: VampireTitle;
        grantsTitleCity?: string;
      } = { statics, tags: [spec.name, ...(eff.tags ?? [])] };
      if (eff.locked) r.locked = true;
      // "…to represent the unique Anarch title of Baron of Boston" — the
      // "title" tag is what the master path already sets, so a card in
      // play that IS a title is recognisable the same way whichever
      // compiler put it there.
      if (eff.grantsTitle) {
        r.grantsTitle = eff.grantsTitle;
        r.tags = [...r.tags, "title"];
        if (eff.grantsTitleCity !== undefined) r.grantsTitleCity = eff.grantsTitleCity;
      }
      // Only a card that names its own bearer reads `params.target` as
      // one; otherwise that param belongs to a different clause (§9).
      if (eff.target !== undefined) r.bearerFromTarget = true;
      return r;
    };
  }
  // "An action to enter combat" — what Enrage superior's toll exempts,
  // asked of a play option before any action exists. The announced action
  // answers the same question from its frame (`entersCombat` in the
  // engine), and both come down to "a rush target, and nothing saying it
  // does not fight".
  handler.entersCombat = (level) =>
    spec.modes.some(
      (m) =>
        (level === null || m.level === level) &&
        m.effects.some((e) => e.kind === "actionEnterCombat"),
    );
  if (spec.modes.some((m) => chooseOwnMinionsOf(m) !== null)) {
    handler.prePlayPicks = (option, state) => {
      const extra = chooseOwnMinionsOf(modeOf(spec, option.mode, option.params["variant"]))?.extra;
      const actor = option.minion ? findMinion(state, option.minion) : null;
      if (extra === undefined || !actor) return null;
      const want = Number(option.params["xBlood"] ?? "0") + extra;
      const picked = (option.params["chosen"] ?? "").split(",").filter(Boolean);
      // Distinct minions YOU control, ready or in torpor, the acting
      // vampire among them (design §4).
      const candidates = getSeat(state, actor.controller)
        .minions.filter((m) => !picked.includes(m.id))
        // "Frenzy cards cannot be played on him" (Gotsdam).
        .filter((m) => !(spec.frenzy && barsFrenzyCards(m)))
        .map((m) => m.id);
      return { remaining: want - picked.length, candidates };
    };
  }
  // "Put this card in play. It becomes a 1-capacity vampire"
  // (docs/token-vampire-design.md §2).
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "becomesVampire"))) {
    handler.becomesVampireOnSuccess = (modeLevel, actor) => {
      const mode = modeOf(spec, modeLevel, undefined);
      const eff = mode.effects.find((e) => e.kind === "becomesVampire") as
        | Extract<EffectPrimitive, { kind: "becomesVampire" }>
        | undefined;
      if (!eff) return null;
      return {
        capacity: eff.capacity,
        // "…of the same clan as the acting vampire" (Childe) is read ONCE,
        // here; nothing links the two afterwards (§7).
        clan: eff.clanFromActor ? (actor?.clan ?? null) : (eff.clan ?? null),
        // "…and SECT" (The Embrace, Tumnimos) — read once too.
        // docs/new-vampires-design.md §2
        sect: eff.sectFromActor ? (actor?.sect ?? null) : (eff.sect ?? null),
        ...(eff.disciplines ? { disciplines: eff.disciplines } : {}),
        ...(eff.cannotActThisTurn ? { cannotActThisTurn: true } : {}),
      };
    };
  }
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "putInPlayOnSuccess"))) {
    handler.putsInPlayOnSuccess = (modeLevel, playParams) => {
      const mode = modeOf(spec, modeLevel, undefined);
      const eff = mode.effects.find((e) => e.kind === "putInPlayOnSuccess") as
        | Extract<EffectPrimitive, { kind: "putInPlayOnSuccess" }>
        | undefined;
      // THE MODE THAT WAS PLAYED DECIDES. The handler is registered when
      // ANY mode puts the card in play, so a card whose superior does and
      // whose basic does not was putting itself in play either way — this
      // returned a default entry for a mode with no such effect at all.
      // Revelations basic ("look at your prey's hand and discard one") was
      // leaving a permanent that opens the prey's hand for the rest of the
      // game, which is the superior's whole text.
      //
      // The same shape as Wall of Filth's aggravated filter: a handler
      // lookup cannot answer a question whose answer differs by mode
      // (docs/combat-attachments-design.md §3).
      if (!eff) return null;
      const r: {
        counters?: number;
        tags: string[];
        statics?: PermanentStatics;
        locked?: boolean;
        chosenMinion?: MinionId;
        chosenMinions?: MinionId[];
      } = {
        tags: eff.tags ?? [spec.name, "location"],
      };
      if (eff.counters !== undefined) r.counters = eff.counters;
      // "Choose a vampire and put this card in play" (Distant Friend): the
      // vampire chosen at announcement goes onto the entry.
      const chosen = playParams?.["target"];
      if (eff.chooseVampire === true && chosen !== undefined) r.chosenMinion = chosen;
      // "Choose X minions and put this card in play" (Bloodlust): the
      // minions picked before announcement, as a list.
      if (eff.chooseOwnMinions) {
        r.chosenMinions = (playParams?.["chosen"] ?? "").split(",").filter(Boolean);
      }
      // "Put this card in play, LOCKED" (Gather) — the card pays a turn
      // before its own ability is available.
      if (eff.locked === true) r.locked = true;
      // "Your prey plays with an open hand" (Revelations superior) — the
      // card in play carries statics like any other permanent.
      if (spec.permanent?.statics) r.statics = spec.permanent.statics;
      return r;
    };
  }
  return handler;
}

// ---------------------------------------------------------------------------
// Combat cards
// ---------------------------------------------------------------------------

/** The combat window a mode's primitives live in (design doc §2). */
/**
 * Which combatant a frenzy card's mode is used ON — the question
 * "frenzy cards cannot be used on this vampire" (Tranquility Shield) and
 * "cancel a frenzy card as it is played on a Salubri you control"
 * (Meditative Grove, not yet built) both ask.
 *
 * Derived from the mode's own effects rather than from a list of card
 * names, so a new frenzy card classifies itself: a mode that reaches
 * across at the other combatant is used on them; any other frenzy mode
 * (Rage of Apedemak, a self-buff) is used on its player.
 * docs/round-recurring-combat-design.md §6
 */
export function frenzyTargetSide(
  mode: CardMode,
  playerSide: "acting" | "opposing",
): "acting" | "opposing" {
  const other = playerSide === "acting" ? "opposing" : "acting";
  return mode.effects.some(
    (e) => e.kind === "restrictOpponent" || e.kind === "combatCostModOnOpponent",
  )
    ? other
    : playerSide;
}

function combatWindowFor(mode: CardMode): WindowId | null {
  for (const e of mode.effects) {
    switch (e.kind) {
      // A combat card played by hand: its window is DATA, read from the
      // printed shape by `handCardDef` the way this switch reads a built
      // card's effects (docs/hand-play-design.md §9.5 step 4, answer 4).
      // Through here, `deckGatedWindowsOf` indexes it by name in the
      // per-game registry, so `combat.damageResolution` opens for a seat
      // that could hold it.
      case "handCombat":
        return e.window;
      case "strikeHandBonus":
      case "strikeCombatEnds":
      case "strikeDodge":
      case "strikeDamage":
      case "strikeWeaponCost":
      case "strikeWeaponDamage":
      case "strikeDestroyEquipment":
      case "strikeStealEquipment":
      case "strikePreventHandStrike":
      case "strikeStealBlood":
      case "strikeAttachToVictim":
      case "strikeAttachSelfWeapon":
      case "strikeIncapacitate":
      case "additionalStrike":
        return "combat.chooseStrike";
      // The only primitive whose window is DATA. One printed mechanic
      // ("put this card on <a combatant>") arrives with two different
      // timings — Wall of Filth before range, Disarm at end of round —
      // and splitting it into two identically-resolving primitives to
      // satisfy this switch is how `modifyVotes`/`restrictVotes` drifted.
      // docs/combat-attachments-design.md §2
      case "cancelBlockCombat":
        // "Play BEFORE COMBAT" / "when an action is blocked" — the first
        // window of the combat the block produced, which is where the
        // engine already puts every "after block resolution" card.
        return "combat.beforeRange";
      case "haymaker":
        // "Play AFTER RANGE IS DETERMINED" — the step between the range
        // and the strikes, which is exactly what beforeStrikes is.
        return "combat.beforeStrikes";
      case "attachInCombat":
        return e.when === "endOfRound" ? "combat.endOfRound" : "combat.beforeRange";
      case "setStrength":
      case "addStrength":
      // "The OPPOSING minion gets -N strength" — same window as its
      // self-facing siblings (§2).
      case "opposingStrength":
      // "Only usable before range is determined. This combat, you get +1
      // hand size" (Rage of Apedemak).
      case "handSizeBonus":
      // "Only usable before range is chosen" (Aura Reading).
      case "openOpposingHand":
      case "restrictOpponent":
      case "attachSelfWeapon":
      case "combatCredits":
      case "combatCostModOnOpponent":
      // "Only usable before range is determined" — the whole
      // play-from-hand family (docs/play-from-hand-design.md).
      case "playFromHand":
      case "roundCloseManeuver":
      case "burnAttachedToAttach":
      // "Only usable before range is determined" — the whole
      // round-recurring family (docs/round-recurring-combat-design.md).
      case "preventEachRound":
      // "Only usable before range is determined" (Increased Strength).
      case "disciplineStrikeBonus":
      case "roundDamage":
      case "autoPreventAfterFirst":
      case "frenzyShield":
      case "combatBloodStore":
      // "Only usable before range is determined during the first round"
      // (Trap). docs/commons-design.md §2
      case "trapPress":
        return "combat.beforeRange";
      // "…and if another round of combat starts" — a press rider, played at
      // the press step with the press itself (§4).
      case "handSizeOnNextRound":
        return "combat.press";
      // Its window is DATA: the two modes differ only in timing (§3).
      case "strikesUndodgeableRound":
        return e.window === "chooseStrike" ? "combat.chooseStrike" : "combat.beforeStrikes";
      case "swapStrikeOrder":
        return "combat.chooseStrike";
      case "handStrikesAggravated":
      // The combat-long sibling, same window (Bone Spur's two modes).
      case "handStrikesAggravatedCombat":
      // "…strikes with weapons inflict no damage this round" is a rider
      // on a strike card, so it shares that card's window; on its own it
      // belongs beside handStrikesAggravated.
      case "nullifyOpposingWeaponDamage":
      // "Only usable at close range BEFORE STRIKES ARE CHOSEN"
      // (Immortal Grapple, docs/round-end-design.md §2).
      case "handStrikesOnly":
        return "combat.beforeStrikes";
      // "Only usable BEFORE RESOLUTION OF A GUN'S STRIKE" — after strikes
      // are declared, before they resolve ([RTR 19990105]).
      case "loadAmmo":
        return "combat.beforeResolution";
      // "Only usable BEFORE RANGE IS DETERMINED" (Hunger of Marduk).
      case "grantStealBloodStrike":
        return "combat.beforeRange";
      // "Only usable at the END OF A ROUND of combat" (Taste of Vitae).
      case "gainOpposingBloodLost":
        return "combat.endOfRound";
      // A combat card that acts inside ANOTHER card's as-played period,
      // which p. 7 reserves for cancels — and this is one (§4).
      case "cancelStrikeCard":
      // The same window, one condition wider: any combat card the foe
      // plays, not only a strike (Death Seeker).
      case "cancelCombatCard":
        return "card.asPlayed";
      case "maneuver":
      case "grantCloseManeuver":
        return "combat.range";
      // "Play BEFORE RANGE IS DETERMINED to set the range for the round."
      case "setRangeLong":
        return "combat.beforeRange";
      // "Only usable if combat would end" — the End of Round window,
      // where `willContinue` is already decided (§1).
      case "startNewRound":
      case "queueRematch":
        return "combat.endOfRound";
      // "Only usable AS THIS MINION CHOOSES A STRIKE" (Target Vitals, §3).
      case "aimRider":
        return "combat.chooseStrike";
      case "press":
        return "combat.press";
      case "prevent":
      case "preventAll":
      case "preventForOther":
      case "preventAllThisRound":
      // Superior Mettle's per-round buy rides with its `preventAll`.
      case "initialStrikeBuy":
      // Not prevention, but played in the same window and gated the same
      // way: "cannot be used if there is no damage to prevent"
      // [LSJ 20001114] is the window's own rule (Skin of Night).
      case "treatAggravatedAsNormal":
      // Both of Adaptability's modes read the damage being resolved, so
      // both belong in the same window as prevention.
      case "treatOpposingStrikeAsNormal":
      case "preventAllAggravated":
        return "combat.damageResolution";
      default:
        break;
    }
  }
  return null;
}

/** Combat cards: playable only by the two combatants; being locked does
 *  not matter in combat (p. 28); no once-per-action limit applies. */
/**
 * Options for one outside-the-combat mode played by vampire `v`.
 *
 * The victim is chosen at play time — "a minion **or retainer** in combat"
 * (Martyr's Resilience) or "that minion", the one the player controls
 * (Touch of Valeren superior) — so it rides in the option id. A variable
 * "burn X blood to prevent X+1" emits one option per affordable X, the
 * shape `bankStealth` established. docs/outside-combat-design.md
 */
/**
 * Target Leg's filter: does this mode REQUIRE one of these Disciplines?
 *
 * `allowed` null or absent means no restriction is in force, which is the
 * normal state of every combat — so the answer is yes and nothing is
 * gated. A mode with no Discipline requirement at all fails the filter,
 * which is the point of the card: the common maneuver is a basic-level
 * card anyone can play.
 *
 * `{ all: [...] }` ("[pot][pre]") requires every listed Discipline, so it
 * passes if any ONE of them is allowed — the card asks whether the
 * maneuver requires Obfuscate, not whether that is all it requires.
 */
function modeRequiresOneOf(mode: CardMode, allowed: string[] | null | undefined): boolean {
  if (!allowed) return true;
  const d = mode.discipline;
  if (d === null) return false;
  const list = typeof d === "string" ? [d] : Array.isArray(d) ? d : d.all;
  // A string[] is "any ONE of these" — the player picks, so it only
  // qualifies if EVERY choice is allowed; otherwise the option would let
  // them satisfy it with a Discipline the card does not name.
  return Array.isArray(d) ? list.every((x) => allowed.includes(x))
    : list.some((x) => allowed.includes(x));
}

function outsidePreventOptions(
  spec: CardSpec,
  card: CardInstance,
  ctx: PlayContext,
  cf: CombatFrame,
  v: MinionState,
  mode: CardMode,
): LegalOption[] {
  const eff = mode.effects.find((e) => e.kind === "preventForOther") as
    | Extract<EffectPrimitive, { kind: "preventForOther" }>
    | undefined;
  if (!eff) return [];
  // Only damage that is actually pending can be prevented — the p. 26
  // "only when needed" instinct, applied to prevention.
  const victims = [...new Set(cf.pendingDamage.map((p) => p.minion))].filter((id) => {
    // Same Discipline filter as the ordinary prevention window, read off
    // the item `preventDamageFor` would actually reduce — the FIRST
    // pending item for that minion (§3).
    const item = cf.pendingDamage.find((p) => p.minion === id);
    if (item && blockedByNoPrevent(mode, item)) return false;
    if (!eff.ownOnly) return true;
    const target = findMinion(ctx.state, id);
    return target?.controller === ctx.seat;
  });
  if (victims.length === 0) refuse(ctx, "target", "no damage to prevent");
  const out: LegalOption[] = [];
  for (const victim of victims) {
    if (eff.perBlood) {
      const most = Math.min(eff.perBlood.max, v.blood - costOf(spec, ctx, v, mode).blood);
      if (most < 0) refuse(ctx, "cost", `${costOf(spec, ctx, v, mode).blood} blood`);
      for (let x = 0; x <= most; x++) {
        out.push(makeOption(spec, card, v, mode, { victim, x: String(x) }));
      }
    } else {
      out.push(makeOption(spec, card, v, mode, { victim }));
    }
  }
  return out;
}

/**
 * A combat card played by hand, in its window (docs/hand-play-design.md
 * §9.5 step 4): the gate a built card of the same shape meets there, and
 * nothing else. The window is the card's own (`combatWindowFor`), checked
 * by the caller; the range, round and superior-limit gates above the
 * caller's window switch already ran, from the mode's `usable`.
 *
 * - The strike step: this minion's strike not chosen yet (p. 30).
 * - The range and press steps: this side's turn (`cf.awaiting`), and the
 *   bars a built maneuver or press card meets (`maneuverBarred`, Target
 *   Leg's Discipline filter).
 * - Damage resolution: damage pending on THIS minion (p. 31), which the
 *   card's Disciplines may prevent (`blockedByNoPrevent`).
 */
function handCombatRefusal(
  hc: Extract<EffectPrimitive, { kind: "handCombat" }>,
  mode: CardMode,
  cf: CombatFrame,
  side: "acting" | "opposing",
  m: MinionState,
): Refusal | null {
  switch (hc.window) {
    case "combat.chooseStrike":
      return cf.strikes[side] !== null ? { code: "window", detail: "strike already chosen" } : null;
    case "combat.range":
      if (cf.awaiting !== side) return { code: "window" };
      if (maneuverBarred(cf, side)) return { code: "barred", detail: "cannot maneuver" };
      if (!modeRequiresOneOf(mode, cf.moveDisciplines?.[side])) {
        return { code: "barred", detail: "maneuver needs a named Discipline" };
      }
      return null;
    case "combat.press":
      if (cf.awaiting !== side) return { code: "window" };
      if (!modeRequiresOneOf(mode, cf.moveDisciplines?.[side])) {
        return { code: "barred", detail: "press needs a named Discipline" };
      }
      return null;
    case "combat.damageResolution": {
      const pd = cf.pendingDamage[0];
      if (!pd) return { code: "window", detail: "no damage to prevent" };
      if (pd.minion !== m.id) return { code: "actor", detail: "not the minion taking damage" };
      if (blockedByNoPrevent(mode, pd)) return { code: "barred", detail: "this damage" };
      return null;
    }
    case "combat.beforeRange":
    case "combat.beforeStrikes":
      return null;
  }
}

function compileCombatCard(spec: CardSpec): CardHandler {
  const handler: CardHandler = {
    name: spec.name,
    bloodCost: spec.bloodCost,
    // No V5 combat card charges pool, but the two sides must agree: see
    // the note in compileActionCard.
    poolCost: spec.poolCost ?? 0,
    isCombatCard: true,

    // What this card puts into a gun, if it is an ammo card at all. Read
    // by Magazine, which holds one and must use "the effect of the ammo
    // card" without re-deriving it (§4).
    ammoLoad(modeLevel) {
      for (const mode of spec.modes) {
        if (modeLevel !== null && mode.level !== modeLevel) continue;
        const e = mode.effects.find((x) => x.kind === "loadAmmo");
        if (e?.kind !== "loadAmmo") continue;
        return {
          cardId: "",
          name: spec.name,
          ...(e.damage !== undefined ? { damage: e.damage } : {}),
          ...(e.damageByRange ? { damageByRange: e.damageByRange } : {}),
          ...(e.aggravatedDamage !== undefined ? { aggravatedDamage: e.aggravatedDamage } : {}),
          ...(e.burnGunAfterStrike ? { burnGunAfterStrike: true } : {}),
          ...(e.additionalStrikeSelf ? { additionalStrikeSelf: true } : {}),
          ...(e.minGunUses !== undefined ? { minGunUses: e.minGunUses } : {}),
        };
      }
      return undefined;
    },

    options(card, ctx) {
      const cf = ctx.combat;
      if (!cf) return refuseAll(ctx, "window");

      // "Only usable by a vampire not involved in the combat" (p. 28) —
      // and such a card may come from ANY Methuselah, so this runs before
      // the combatant-seat gate below. The playing vampire must not BE a
      // combatant; its controller may well be one.
      // docs/outside-combat-design.md
      const outside: LegalOption[] = [];
      for (const mode of spec.modes) {
        const needsUnlocked = mode.usable?.includes("byOutsideUnlockedVampire") ?? false;
        const needsReady = mode.usable?.includes("byOutsideVampire") ?? false;
        if (!needsUnlocked && !needsReady) continue;
        if (combatWindowFor(mode) !== ctx.window) { refuse(ctx, "window"); continue; }
        for (const v of getSeat(ctx.state, ctx.seat).minions) {
          if (v.kind !== "vampire" || !isReady(v)) { refuse(ctx, "actor"); continue; }
          if (v.id === cf.acting || v.id === cf.opposing) { refuse(ctx, "actor", "in this combat"); continue; } // in it
          if (needsUnlocked && v.locked) { refuse(ctx, "actor", "locked"); continue; }
          if (v.blood < costOf(spec, ctx, v, mode).blood) {
            refuse(ctx, "cost", `${costOf(spec, ctx, v, mode).blood} blood`);
            continue;
          }
          if (refused(ctx, requirementRefusal(v, spec))) continue;
          if (refused(ctx, modeRefusal(v, mode, spec, ctx.state))) continue;
          outside.push(...outsidePreventOptions(spec, card, ctx, cf, v, mode));
          // "Put this card on a Nosferatu IN COMBAT. … You may play this
          // card even if you are not involved in the current combat."
          // The bearer is a combatant, not this vampire, so it rides in
          // the option id like every other chosen target (p. 25).
          const att = mode.effects.find((x) => x.kind === "attachInCombat");
          if (att?.kind === "attachInCombat" && att.to === "anyInCombat") {
            for (const id of [cf.acting, cf.opposing]) {
              const t = findMinion(ctx.state, id);
              if (!t) { refuse(ctx, "target"); continue; }
              if (att.targetClan !== undefined && t.clan !== att.targetClan) {
                refuse(ctx, "target", `no ${att.targetClan} in combat`);
                continue;
              }
              if (t.attached.some((p) => p.tags.includes(spec.name))) {
                refuse(ctx, "limit", "already on that minion");
                continue;
              }
              outside.push(makeOption(spec, card, v, mode, { target: t.id }));
            }
          }
        }
      }

      const side =
        cf.actingSeat === ctx.seat
          ? ("acting" as const)
          : cf.opposingSeat === ctx.seat
            ? ("opposing" as const)
            : null;
      if (!side) {
        refuse(ctx, "actor", "not in this combat");
        return outside;
      }
      // A combatant can leave play mid-combat (a burned ally, Touch of
      // Oblivion) while the frame is still winding down through its End
      // of Round step (p. 32) — it plays no more cards.
      const m = findMinion(ctx.state, side === "acting" ? cf.acting : cf.opposing);
      if (!m) {
        refuse(ctx, "actor", "left play");
        return outside;
      }
      // Affordability is per MODE below — a strike-card surcharge
      // (Ensnare a Beast) applies only to the modes that set a strike.
      // "Requires an Anarch" etc. (Diversion) — the combatant must qualify.
      if (refused(ctx, requirementRefusal(m, spec))) return outside;
      // "A VAMPIRE can play only one X each round/combat" (p. 32) — per
      // VAMPIRE, which is what the card says and what this gate did not
      // do. It read `playedThisRound`/`playedThisCombat`, which hold NAMES
      // only and are frame-wide, so one combatant playing a Leathery Hide
      // barred the other from playing their own. `playedHistory` has
      // carried {name, minion, round} since wave 29 (it was added for
      // Haymaker) and answers the question exactly.
      // docs/one-each-round-design.md §1
      if (spec.combatLimit) {
        const mine = (cf.playedHistory ?? []).filter(
          (h) => h.minion === m.id && h.name === spec.name,
        );
        if (spec.combatLimit === "round" && mine.some((h) => h.round === cf.round)) {
          refuse(ctx, "limit", "once each round");
          return outside;
        }
        if (spec.combatLimit === "combat" && mine.length > 0) {
          refuse(ctx, "limit", "once each combat");
          return outside;
        }
      }

      const options: LegalOption[] = [...outside];
      for (const mode of spec.modes) {
        if (combatWindowFor(mode) !== ctx.window) { refuse(ctx, "window"); continue; }
        // An outside-the-combat mode was enumerated above, from a vampire
        // that is NOT in this combat; a combatant may not play it.
        if (
          (mode.usable ?? []).some(
            (u) => u === "byOutsideVampire" || u === "byOutsideUnlockedVampire",
          )
        ) {
          refuse(ctx, "actor", "only a vampire not in this combat");
          continue;
        }
        if (refused(ctx, modeRefusal(m, mode, spec, ctx.state))) continue;
        // "The bearer cannot use [ser] or [dem] cards on themselves"
        // [LSJ 20080212] (Martinelli's Ring). A mode that is not a strike
        // (Deny's press) is the bearer's own, as an action modifier on its
        // own action is (owner ruling 2026-11-25). A strike aims at the
        // opposing minion, which the ruling leaves open; the first such
        // strike in the pool (Coma, wave F5) answers that half.
        // docs/malkavian-design.md §6.1
        if (
          combatWindowFor(mode) !== "combat.chooseStrike" &&
          bearerBarsCard(m, specRequirement(spec))
        ) {
          refuse(ctx, "barred");
          continue;
        }
        // "Frenzy cards cannot be used ON this vampire" (Tranquility
        // Shield). Which vampire a frenzy mode is used on comes from its
        // own effects, not a list of card names — see
        // docs/round-recurring-combat-design.md §6.
        if (spec.frenzy) {
          const on = frenzyTargetSide(mode, side);
          if (cf.frenzyImmune[on]) { refuse(ctx, "barred", "frenzy cards"); continue; }
          // …and the standing form (Gotsdam).
          const onMinion = findMinion(ctx.state, on === "acting" ? cf.acting : cf.opposing);
          if (onMinion && barsFrenzyCards(onMinion)) {
            refuse(ctx, "barred", "frenzy cards");
            continue;
          }
        }
        // "A vampire can play only one <card> at SUPERIOR each combat"
        // (Terror Frenzy, Aura Reading) — a per-mode limit, and per VAMPIRE
        // as printed: it was per combat FRAME until wave 130, so a second
        // combatant's superior play was wrongly refused.
        if (
          mode.usable?.includes("oncePerCombatAtSuperior") &&
          (cf.playedHistory ?? []).some(
            (h) => h.minion === m.id && h.name === spec.name && h.mode === mode.level,
          )
        ) {
          refuse(ctx, "limit", "one at superior each combat");
          continue;
        }
        // "…only one at superior each ROUND" (Sideslip) — the same per-mode
        // limit one scope shorter.
        if (
          mode.usable?.includes("oncePerRoundAtSuperior") &&
          (cf.playedHistory ?? []).some(
            (h) =>
              h.minion === m.id &&
              h.name === spec.name &&
              h.mode === mode.level &&
              h.round === cf.round,
          )
        ) {
          refuse(ctx, "limit", "one at superior each round");
          continue;
        }
        // "…only one at superior each ACTION" (Form of Mist) — the same
        // per-mode limit, scoped to the enclosing action instead.
        if (
          mode.usable?.includes("oncePerActionAtSuperior") &&
          ctx.action?.played.some((p) => p.card === spec.name && p.mode === mode.level)
        ) {
          refuse(ctx, "limit", "one at superior each action");
          continue;
        }
        if (m.blood < costOf(spec, ctx, m, mode).blood) {
          refuse(ctx, "cost", `${costOf(spec, ctx, m, mode).blood} blood`);
          continue;
        }
        // RANGE GATES, hoisted above the window switch. They used to sit
        // inside `combat.chooseStrike`, so a card played in any other
        // combat window (Haymaker: "play after range is determined")
        // carried a range clause that did nothing.
        if (mode.usable?.includes("onlyAtLongRange") && cf.range !== "long") {
          refuse(ctx, "window", "long range only");
          continue;
        }
        if (mode.usable?.includes("onlyAtCloseRange") && cf.range !== "close") {
          refuse(ctx, "window", "close range only");
          continue;
        }
        // ROUND GATES, hoisted for the same reason (wave 73). They were
        // left behind when the range gates moved: "not usable first round"
        // was checked only inside `combat.chooseStrike` and "only usable
        // during the first round" only inside `combat.beforeRange`, so
        // either clause printed on a card whose effect lives in any other
        // window did nothing at all. docs/thrown-objects-design.md §3
        if (mode.usable?.includes("onlyAfterFirstRound") && cf.round <= 1) {
          refuse(ctx, "window", "not in the first round");
          continue;
        }
        if (mode.usable?.includes("onlyFirstRound") && cf.round > 1) {
          refuse(ctx, "window", "first round only");
          continue;
        }
        // "…OPPOSING VAMPIRE gets +1 strength" (Drawing Out the Beast): not
        // against an ally (owner ruling 2026-11-29).
        if (mode.usable?.includes("onlyVsVampire")) {
          const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
          if (!foe || foe.kind !== "vampire") {
            refuse(ctx, "target", "only against a vampire");
            continue;
          }
        }
        // "Only usable if this vampire has MORE BLOOD than the opposing
        // vampire" (Mercy for the Weak) — strictly more, and only against a
        // VAMPIRE: an ally has life, not blood, so the comparison has no
        // meaning against one. docs/after-combat-payoffs-design.md §4
        if (mode.usable?.includes("onlyIfMoreBloodThanFoe")) {
          const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
          if (!foe || foe.kind !== "vampire") {
            refuse(ctx, "target", "only against a vampire");
            continue;
          }
          if (m.blood <= foe.blood) {
            refuse(ctx, "other", "needs more blood than the opposing vampire");
            continue;
          }
        }
        // A combat card played by hand (docs/hand-play-design.md §9.5 step
        // 4): its window's own gate, the one a built card of the same
        // shape meets, and nothing about the effect, which is its player's.
        const hc = mode.effects.find((e) => e.kind === "handCombat");
        if (hc?.kind === "handCombat") {
          const why = handCombatRefusal(hc, mode, cf, side, m);
          if (why) {
            refuse(ctx, why.code, why.detail);
            continue;
          }
          // "A vampire can have only one <its name>" on a hand combat card
          // that puts itself on this vampire (0.12.66): the gate the built
          // `attachInCombat` self cards meet below, by the same tag.
          const exKey = spec.permanent?.exclusiveKey;
          if (
            exKey !== undefined &&
            mode.effects.some((e) => e.kind === "attachInCombat" && e.to === "self") &&
            m.attached.some((p) => p.tags.includes(exKey))
          ) {
            refuse(ctx, "limit", "already has one");
            continue;
          }
          options.push(makeOption(spec, card, m, mode, {}));
          continue;
        }
        switch (ctx.window) {
          case "combat.chooseStrike": {
            if (cf.strikes[side] !== null) { refuse(ctx, "window", "strike already chosen"); continue; }
            // "…and only if THIS VAMPIRE WOULD CHOOSE HIS OR HER STRIKE
            // FIRST" (Rapid Thought superior). The acting minion chooses
            // first by default (p. 30), so this is the side that has not yet
            // chosen and whose turn it is — and never twice, because the
            // swap makes the other side first. §2
            if (mode.effects.some((e) => e.kind === "swapStrikeOrder")) {
              if (cf.opposingChoosesFirst) { refuse(ctx, "window", "only when choosing first"); continue; }
              if (side !== "acting") { refuse(ctx, "window", "only when choosing first"); continue; }
              if (cf.strikes.opposing !== null) {
                refuse(ctx, "window", "only when choosing first");
                continue;
              }
            }
            // "Strikes that are NOT HAND STRIKES cannot be used this
            // round (by either combatant)" (Immortal Grapple). A mode
            // that sets a hand strike survives; a weapon strike, a fixed
            // damage strike, a dodge and a combat-ends strike do not.
            // A gate on OPTIONS (docs/round-end-design.md §2).
            if (
              cf.handStrikesOnly &&
              !mode.effects.some((e) => e.kind === "strikeHandBonus")
            ) {
              refuse(ctx, "barred", "only hand strikes this round");
              continue;
            }
            // "Only usable AS THIS MINION CHOOSES A STRIKE" plus "a
            // minion can play only one AIM each strike" — a per-KEYWORD
            // limit, where `combatLimit` counts by card name (§3).
            if (
              (spec.keywords ?? []).includes("aim") &&
              (cf.aimsThisStrike ?? []).includes(m.id)
            ) {
              refuse(ctx, "limit", "one aim each strike");
              continue;
            }
            // (The range AND round gates now sit above the window switch,
            // so every combat window gets them.)
            // "Minions in combat with the employer cannot strike: combat
            // ends" (Dog Pack) — a static on the OPPONENT gates this
            // minion's combat-ends strikes.
            if (mode.effects.some((e) => e.kind === "strikeCombatEnds")) {
              // "…BURNS 1 BLOOD to end combat" — the strike's own price, on
              // top of the card's cost, so it gates the option (§2).
              const ce = mode.effects.find((e) => e.kind === "strikeCombatEnds");
              const extra = ce?.kind === "strikeCombatEnds" ? (ce.bloodCost ?? 0) : 0;
              if (extra > 0 && m.blood < costOf(spec, ctx, m, mode).blood + extra) {
                refuse(ctx, "cost", `${costOf(spec, ctx, m, mode).blood + extra} blood`);
                continue;
              }
              const opponent = getMinion(
                ctx.state,
                side === "acting" ? cf.opposing : cf.acting,
              );
              const me = getMinion(ctx.state, side === "acting" ? cf.acting : cf.opposing);
              if (opponent.attached.some((p) => barsCombatEnds(p, me))) {
                refuse(ctx, "barred", "combat cannot end");
                continue;
              }
              // The same bar, granted by a rush action for the first round
              // only (Hunter's Mark superior) — keyed by the barred side.
              // docs/rush-outcome-design.md §5
              if (cf.noCombatEndsFirstRound[side] && cf.round === 1) {
                refuse(ctx, "barred", "combat cannot end this round");
                continue;
              }
            }
            const addl = mode.effects.find((e) => e.kind === "additionalStrike");
            if (addl && addl.kind === "additionalStrike") {
              // "…cannot use any additional strikes … this round" (Target
              // Head). [LSJ 20011214-5] is explicit that the barred
              // minion cannot play such a card "even if just to benefit
              // from another effect", so this is a gate on the OPTION and
              // not merely on the grant. docs/aim-design.md §5
              if (cf.noAdditionalStrikes?.[side]) {
                refuse(ctx, "barred", "no additional strikes this round");
                continue;
              }
              // Additional strikes are granted in the normal strike pair,
              // not during an additional sub-round; the "(limited)" source
              // is spent once per round (p. 32).
              if (cf.strikeRound !== "normal") {
                refuse(ctx, "window", "not during an additional strike");
                continue;
              }
              if (addl.limited && cf.usedLimitedAddl[side]) {
                refuse(ctx, "limit", "one limited additional strike each round");
                continue;
              }
              if (addl.perBloodX) {
                // "Burn X blood to get X additional strikes" — X beyond the
                // card's own blood cost.
                const maxX = m.blood - costOf(spec, ctx, m, mode).blood;
                if (maxX < 1) refuse(ctx, "cost", `${costOf(spec, ctx, m, mode).blood + 1} blood`);
                for (let x = 1; x <= maxX; x++) {
                  options.push(makeOption(spec, card, m, mode, { x: String(x) }));
                }
                break;
              }
            }
            // "Strike: hand strike OR USE A MELEE WEAPON STRIKE, at +N
            // damage" (Anticipation) — one option per legal weapon
            // alongside the hand strike, the choice in the option id (§4).
            const hb = mode.effects.find((x) => x.kind === "strikeHandBonus");
            if (hb?.kind === "strikeHandBonus" && hb.orMeleeWeapon) {
              for (const p of m.attached) {
                if (!p.tags.includes("weapon") || !p.tags.includes("melee")) continue;
                options.push(
                  makeOption(spec, card, m, mode, { weapon: p.card.id }),
                );
              }
            }
            // "…OR USE A RANGED WEAPON STRIKE" (Projectile) — the sibling of
            // the melee clause above, on the fixed-damage primitive. Written
            // as its own block rather than folded in, because the two filter
            // on the tag the CARD printed and a card names one or the other.
            // docs/undodgeable-strikes-design.md §3
            const sd = mode.effects.find((x) => x.kind === "strikeDamage");
            if (sd?.kind === "strikeDamage" && sd.orRangedWeapon) {
              for (const p of m.attached) {
                if (!p.tags.includes("weapon") || p.tags.includes("melee")) continue;
                options.push(makeOption(spec, card, m, mode, { weapon: p.card.id }));
              }
            }
            // "NOT USABLE against a minion with FLIGHT" (Earthshock) — a gate
            // on the option, checked against the minion this strike would
            // answer. No V5 vampire prints flight, so it only ever arrives
            // from a card in play. §4
            if (
              mode.effects.some((x) => x.kind === "strikeHandBonus" && x.notVsFlight)
            ) {
              const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
              if (foe?.attached.some((p) => p.tags.includes("flight"))) {
                refuse(ctx, "target", "not against a minion with flight");
                continue;
              }
            }
            // "Choose A WEAPON POSSESSED BY THE OPPOSING MINION. Strike:
            // X damage, where X is its pool cost" (Up Yours!, §2). One
            // option per weapon; with none there is nothing to choose and
            // the card is not offered at all.
            if (
              mode.effects.some(
                (x) => x.kind === "strikeWeaponCost" || x.kind === "strikeWeaponDamage",
              )
            ) {
              const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
              const before = options.length;
              for (const p of foe?.attached ?? []) {
                if (!p.tags.includes("weapon")) continue;
                options.push(makeOption(spec, card, m, mode, { weapon: p.card.id }));
              }
              if (options.length === before) refuse(ctx, "target", "no weapon to choose");
              break;
            }
            // "…and this vampire can burn X blood to get +X damage" (Eldritch
            // Glimmer) — one option per affordable X, the `prevent` shape (§2).
            {
              const sdx = mode.effects.find((x) => x.kind === "strikeDamage");
              if (sdx?.kind === "strikeDamage" && sdx.perBloodX) {
                const maxX = Math.max(0, m.blood - costOf(spec, ctx, m, mode).blood);
                for (let x = 0; x <= maxX; x++) {
                  options.push(makeOption(spec, card, m, mode, { x: String(x) }));
                }
                break;
              }
            }
            // "Strike: destroy equipment" / "Strike: steal weapon" — one
            // option per card that can be taken, the same shape as Up
            // Yours! above. With nothing to take the card is NOT OFFERED,
            // which is the whole of its "if there is one" clause: an option
            // that resolved to nothing would be a futile option.
            // docs/equipment-stripping-design.md §2
            {
              const strip = mode.effects.find(
                (x) =>
                  x.kind === "strikeDestroyEquipment" || x.kind === "strikeStealEquipment",
              );
              if (strip) {
                const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
                // Destroying takes any EQUIPMENT; stealing takes a WEAPON.
                const wants =
                  strip.kind === "strikeStealEquipment" ? "weapon" : "equipment";
                const before = options.length;
                for (const p of foe?.attached ?? []) {
                  if (!p.tags.includes(wants)) continue;
                  // A steal MOVES the card; a destroy does not.
                  if (strip.kind === "strikeStealEquipment" && foe && !equipmentMovable(foe, p)) {
                    continue;
                  }
                  options.push(makeOption(spec, card, m, mode, { equipment: p.card.id }));
                }
                if (options.length === before) refuse(ctx, "target", `no ${wants} to take`);
                break;
              }
            }
            options.push(makeOption(spec, card, m, mode, {}));
            break;
          }
          case "card.asPlayed": {
            // "Burn N blood to cancel the OPPOSING minion's STRIKE CARD
            // as it is played" (Anticipation superior, §4). `isStrike`
            // is denormalized onto the frame, so no card reads another
            // card's spec.
            const pending = ctx.pendingCard;
            const foe = side === "acting" ? cf.opposing : cf.acting;
            // "Cancel a COMBAT CARD played by the opposing minion" (Death
            // Seeker) — the same window with the strike condition dropped.
            const cc = mode.effects.find((x) => x.kind === "cancelCombatCard");
            if (cc?.kind === "cancelCombatCard") {
              if (!pending || pending.isCombat !== true || pending.minion !== foe) {
                refuse(ctx, "target", "no opposing combat card to cancel");
                continue;
              }
              // "…cancel A GRAPPLE CARD as it is played" (Disengage) —
              // read off the frame's denormalized keywords, never the
              // other card's spec.
              if (cc.keywords && !cc.keywords.some((k) => pending.keywords?.includes(k))) {
                refuse(ctx, "target", "no opposing combat card to cancel");
                continue;
              }
              // "…that would RESTRICT THIS ANARCH'S CHOICE OF STRIKES
              // this round" (Groundfighting, §3). The equipment bar
              // restricts nothing for a minion holding no weapon —
              // *"can cancel cards preventing the use of equipment IF THE
              // TARGET HAS A WEAPON"* [LSJ 20050221] — which is why this
              // is a question about THIS minion and not only about the
              // card being played.
              if (cc.restrictsStrikeChoice) {
                const bar = pending.restrictsStrikeChoice;
                if (!bar) {
                  refuse(ctx, "target", "no opposing card restricting strikes");
                  continue;
                }
                if (bar === "equipment" && !m.attached.some((p) => p.tags.includes("weapon"))) {
                  refuse(ctx, "target", "no weapon to protect");
                  continue;
                }
              }
              // "The card cannot be played if the minion cannot afford to
              // burn the blood" [ANK 20210226] — a gate on the OPTION,
              // which is what that ruling means in a legal-move engine.
              if (m.blood < (cc.bloodCost ?? 0)) {
                refuse(ctx, "cost", `${cc.bloodCost ?? 0} blood`);
                continue;
              }
              options.push(makeOption(spec, card, m, mode, {}));
              break;
            }
            const cs = mode.effects.find((x) => x.kind === "cancelStrikeCard");
            if (cs?.kind !== "cancelStrikeCard") { refuse(ctx, "window"); continue; }
            if (
              !pending ||
              pending.isStrike !== true ||
              pending.minion !== foe ||
              m.blood < cs.bloodCost
            ) {
              if (!pending || pending.isStrike !== true || pending.minion !== foe) {
                refuse(ctx, "target", "no opposing strike card to cancel");
              } else {
                refuse(ctx, "cost", `${cs.bloodCost} blood`);
              }
              continue;
            }
            options.push(makeOption(spec, card, m, mode, {}));
            break;
          }
          case "combat.range": {
            if (cf.awaiting !== side) { refuse(ctx, "window"); continue; }
            // "The opposing minion cannot maneuver to close range" (Terror
            // Frenzy), "…to long range" (Drawing Out the Beast).
            if (maneuverBarred(cf, side)) { refuse(ctx, "barred", "cannot maneuver"); continue; }
            // "…may use maneuvers only if they REQUIRE Obfuscate, Blood
            // Sorcery or Flight this action" (Target Leg). §5
            if (!modeRequiresOneOf(mode, cf.moveDisciplines?.[side])) {
              refuse(ctx, "barred", "maneuver needs a named Discipline");
              continue;
            }
            // "Maneuver, ONLY USABLE TO GET TO CLOSE RANGE" (Dance with
            // the Devil) — worth nothing once the range is already close,
            // the same gate `closeManeuvers` uses (§4).
            const man = mode.effects.find((e) => e.kind === "maneuver");
            if (man?.kind === "maneuver" && man.onlyToClose && cf.range === "close") {
              refuse(ctx, "other", "already at close range");
              continue;
            }
            // The mirror: "only usable to go to LONG range" (High Ground).
            if (man?.kind === "maneuver" && man.onlyToLong && cf.range === "long") {
              refuse(ctx, "other", "already at long range");
              continue;
            }
            options.push(makeOption(spec, card, m, mode, {}));
            break;
          }
          case "combat.press": {
            if (cf.awaiting !== side) { refuse(ctx, "window"); continue; }
            // "…or presses only if they require …" (Target Leg). §5
            if (!modeRequiresOneOf(mode, cf.moveDisciplines?.[side])) {
              refuse(ctx, "barred", "press needs a named Discipline");
              continue;
            }
            const press = mode.effects.find((e) => e.kind === "press");
            if (!press || press.kind !== "press") { refuse(ctx, "window"); continue; }
            // "Cannot press to continue" (Terror Frenzy) and "cannot use
            // presses to end combat" (Drawing Out the Beast) bar one
            // direction each.
            if (!cf.willContinue) {
              // "Only usable to END combat" (Open Grate) — nothing to end
              // while no press is standing, so it is not offered here.
              if (press.endOnly || pressBarred(cf, side, true)) {
                if (press.endOnly) refuse(ctx, "other", "only to end combat");
                else refuse(ctx, "barred", "cannot press to continue");
                continue;
              }
              options.push(makeOption(spec, card, m, mode, { press: "continue" }));
            } else if (!press.continueOnly && !pressBarred(cf, side, false)) {
              // Cancel the standing press to continue (p. 32).
              options.push(makeOption(spec, card, m, mode, { press: "cancel" }));
            } else if (press.continueOnly) {
              refuse(ctx, "other", "only to continue combat");
            } else {
              refuse(ctx, "barred", "cannot press to end combat");
            }
            break;
          }
          case "combat.beforeRange": {
            // ("Only usable during the first round" is hoisted above.)
            // "If THIS minion has flight and the opposing minion does
            // not" (High Ground) — an asymmetry, not a property, so both
            // sides are read.
            const srl = mode.effects.find((e) => e.kind === "setRangeLong");
            if (srl?.kind === "setRangeLong" && srl.requiresFlightAdvantage) {
              const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
              // ANY attached card, not `minionHasTag` — that reads the
              // SELF-attached entry, which is "what does this minion
              // PRINT". No vampire in the pool prints flight (the
              // Gargoyles are not in it), so flight only ever arrives
              // GRANTED, and the printed-only question is the wrong one
              // here. docs/one-each-round-design.md §3
              const flies = (x: MinionState): boolean =>
                x.attached.some((p) => p.tags.includes("flight"));
              if (!flies(m)) { refuse(ctx, "other", "needs flight"); continue; }
              if (!foe || flies(foe)) {
                refuse(ctx, "other", "the opposing minion must not have flight");
                continue;
              }
            }
            // "Equip this vampire with a melee weapon from your hand" —
            // one option per legal (hand card × version × payment split),
            // all of it in the option id (docs/play-from-hand-design.md).
            const from = mode.effects.find((e) => e.kind === "playFromHand");
            if (from?.kind === "playFromHand") {
              const before = options.length;
              for (const c of playFromHandChoices(ctx, from, m)) {
                options.push(makeOption(spec, card, m, mode, c.params));
              }
              if (options.length === before) refuse(ctx, "target", "nothing in hand to play");
              break;
            }
            // "Burn an animal retainer employed by this vampire to put
            // this card on this vampire" (Pack Alpha superior).
            const burn = mode.effects.find((e) => e.kind === "burnAttachedToAttach");
            if (burn?.kind === "burnAttachedToAttach") {
              const key = spec.permanent?.exclusiveKey;
              if (key && m.attached.some((p) => p.tags.includes(key))) {
                refuse(ctx, "limit", "already has one");
                break;
              }
              const before = options.length;
              for (const p of m.attached) {
                if (!burn.tags.every((t) => p.tags.includes(t))) continue;
                options.push(makeOption(spec, card, m, mode, { burn: p.card.id }));
              }
              if (options.length === before) refuse(ctx, "target", "nothing to burn");
              break;
            }
            // "A vampire can have only one Wall of Filth" — own-duplicate
            // prevention by tag, the same gate the action side uses.
            const selfAttach = mode.effects.find((e) => e.kind === "attachInCombat");
            if (
              selfAttach?.kind === "attachInCombat" &&
              selfAttach.to === "self" &&
              m.attached.some((p) => p.tags.includes(spec.name))
            ) {
              refuse(ctx, "limit", "already has one");
              break;
            }
            // "Put this card on A GUN on this minion, and put an ammo card
            // from your hand on this card" (Magazine) — two choices, both
            // fixed at play time and both riding in the option id, so the
            // card never opens a decision point of its own.
            if (selfAttach?.kind === "attachInCombat" && selfAttach.to === "gunOnSelf") {
              const ammo = getSeat(ctx.state, ctx.seat).hand.filter(
                (c) => ctx.registry[c.name]?.ammoLoad?.(null) !== undefined,
              );
              if (ammo.length === 0) {
                refuse(ctx, "target", "no ammo in hand");
                break;
              }
              const before = options.length;
              for (const p of m.attached) {
                if (!p.tags.includes("gun")) continue;
                // "A gun may have only one Magazine" is not printed, but a
                // second one on the same gun would leave two magazines
                // claiming the same shot; the card's own name gate is what
                // every other attachment here uses.
                if (m.attached.some((q) => q.tags.includes(`gun:${p.card.id}`))) continue;
                for (const a of ammo) {
                  options.push(
                    makeOption(spec, card, m, mode, { gun: p.card.id, ammo: a.id }),
                  );
                }
              }
              if (options.length === before) refuse(ctx, "target", "no gun to put it on");
              break;
            }
            // "Put this card in play and move UP TO N blood from the
            // opposing vampire to this card" (Morbidity) — the amount is
            // the player's choice, one option each (§6).
            const store = mode.effects.find((e) => e.kind === "combatBloodStore");
            if (store?.kind === "combatBloodStore") {
              const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
              // "…in combat with a VAMPIRE" — an ally holds life, not
              // blood, and there is nothing to move.
              if (!foe || foe.kind !== "vampire") {
                refuse(ctx, "target", "only against a vampire");
                break;
              }
              for (let x = 0; x <= Math.min(store.max, foe.blood); x++) {
                options.push(makeOption(spec, card, m, mode, { x: String(x) }));
              }
              break;
            }
            options.push(makeOption(spec, card, m, mode, {}));
            break;
          }
          case "combat.beforeStrikes": {
            // "NOT USABLE if this minion played a <this card> LAST round"
            // (Haymaker). Checked here, in the combat enumerator, because
            // combat cards never reach `effectsLegal` — and the only
            // record that survives the round reset is `playedHistory`,
            // which is why it exists. docs/first-strike-cards-design.md §3
            const hm = mode.effects.find((x) => x.kind === "haymaker");
            if (
              hm?.kind === "haymaker" &&
              hm.notAfterOwnLastRound &&
              (cf.playedHistory ?? []).some(
                (h) => h.name === spec.name && h.minion === m.id && h.round === cf.round - 1,
              )
            ) {
              refuse(ctx, "limit", "played last round");
              continue;
            }
            options.push(makeOption(spec, card, m, mode, {}));
            break;
          }
          case "combat.beforeResolution": {
            const load = mode.effects.find((e) => e.kind === "loadAmmo");
            if (load?.kind !== "loadAmmo") { refuse(ctx, "window"); continue; }
            const gun = ammoTargetGun(cf, side, m, load.minGunUses);
            if (!gun) { refuse(ctx, "target", "no gun to load"); continue; }
            options.push(makeOption(spec, card, m, mode, { gun }));
            break;
          }
          case "combat.endOfRound": {
            // "Only usable at close range at the end of a round during
            // which this vampire successfully inflicted more damage than
            // the opposing vampire. Not usable by a vampire being burned
            // or going to torpor." (Disarm — §4.)
            if (mode.usable?.includes("onlyAtCloseRange") && cf.range !== "close") {
              refuse(ctx, "window", "close range only");
              continue;
            }
            if (mode.usable?.includes("byStillReadyCombatant") && !isReady(m)) {
              refuse(ctx, "actor", "not ready");
              continue;
            }
            if (mode.usable?.includes("onlyIfInflictedMoreThisRound")) {
              const mine = cf.damageTakenThisRound[side];
              const theirs = cf.damageTakenThisRound[side === "acting" ? "opposing" : "acting"];
              if (theirs <= mine) {
                refuse(ctx, "other", "needs more damage inflicted this round");
                continue;
              }
            }
            // "Only usable if COMBAT WOULD END" — a finished fact by the
            // time this window opens, because the press step ran first.
            // A combat that ended PREMATURELY (a combatant left the ready
            // region, p. 30) cannot be restarted, which is why both cards
            // also print "if both combatants are still ready" (§1).
            if (
              mode.usable?.includes("onlyIfCombatWouldEnd") &&
              (cf.willContinue || cf.endedPrematurely)
            ) {
              refuse(ctx, "window", "only if combat would end");
              continue;
            }
            // Psyche! has REPLACED the ending with a queued combat, so a
            // replacement played "when a combat would end" (Telepathic
            // Tracking) can no longer be played [ANK 20191219], and neither
            // can a second Psyche!.
            if (mode.usable?.includes("onlyIfCombatWouldEnd") && cf.rematch) {
              refuse(ctx, "window", "another combat is already queued");
              continue;
            }
            if (mode.effects.some((e) => e.kind === "queueRematch")) {
              // "(Not usable if there is already a combat queued.)"
              // [RTR 20020501] — Hedonism's queue counts too.
              const af = ctx.state.frames.find((f) => f.kind === "action");
              if (af?.kind === "action" && af.queuedCombats.length > 0) {
                refuse(ctx, "other", "a combat is already queued");
                continue;
              }
            }
            if (mode.usable?.includes("onlyIfBothCombatantsReady")) {
              const a = findMinion(ctx.state, cf.acting);
              const o = findMinion(ctx.state, cf.opposing);
              if (!a || !o || !isReady(a) || !isReady(o)) {
                refuse(ctx, "other", "both combatants must be ready");
                continue;
              }
            }
            const restart = mode.effects.find((e) => e.kind === "startNewRound");
            if (restart && restart.kind === "startNewRound") {
              if (m.blood < (restart.bloodCost ?? 0)) {
                refuse(ctx, "cost", `${restart.bloodCost ?? 0} blood`);
                continue;
              }
              options.push(makeOption(spec, card, m, mode, {}));
              break;
            }
            const attach = mode.effects.find((e) => e.kind === "attachInCombat");
            if (!attach) {
              // Any OTHER end-of-round effect (Taste of Vitae's blood
              // gain) — the branch used to demand an attach, which was
              // fine while attaching was the only thing done here.
              options.push(makeOption(spec, card, m, mode, {}));
              break;
            }
            // A card that attaches to the opposing vampire needs one to
            // attach to: it can have been burned earlier in the round and
            // End of Round still runs (p. 32).
            if (attach.kind === "attachInCombat" && attach.to === "opposing") {
              const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
              if (!foe) { refuse(ctx, "target", "the opposing minion left play"); continue; }
              // "Put this card on the opposing VAMPIRE" (Pulled Fangs): an
              // ally has no place to take it.
              if (mode.usable?.includes("onlyVsVampire") && foe.kind !== "vampire") {
                refuse(ctx, "target", "the opposing minion is not a vampire");
                continue;
              }
              // "A vampire can have only one Disarm."
              if (foe.attached.some((p) => p.tags.includes(spec.name))) {
                refuse(ctx, "limit", "already on the opposing minion");
                continue;
              }
            }
            options.push(makeOption(spec, card, m, mode, {}));
            break;
          }
          case "combat.damageResolution": {
            // Only the minion currently taking damage may prevent (p. 31).
            const pd = cf.pendingDamage[0];
            if (!pd || pd.minion !== m.id) {
              if (!pd) refuse(ctx, "window", "no damage to prevent");
              else refuse(ctx, "actor", "not the minion taking damage");
              continue;
            }
            // "This damage cannot be prevented by cards requiring
            // Fortitude" — a gate on the OPTION, so the card is never
            // offered against damage it cannot touch (§3).
            if (blockedByNoPrevent(mode, pd)) { refuse(ctx, "barred", "this damage"); continue; }
            // "Prevent ALL damage from the opposing minion's strike"
            // (Touch of Valeren basic combat) and "…all damage from their
            // strikes THIS ROUND" (Rolling with the Punches superior) are
            // prevention too. Only `prevent` used to be enumerated here,
            // which made Touch of Valeren's combat mode unreachable — the
            // Terror Frenzy class of bug: a mode nothing asserts.
            const all = mode.effects.find(
              (e) => e.kind === "preventAll" || e.kind === "preventAllThisRound",
            );
            if (all) {
              // The extra blood some of them charge is on top of the
              // card's own cost, so it gates the option. Superior Mettle's
              // per-round burn counts too: "the card cannot be played if the
              // minion cannot afford to burn the blood" [ANK 20210226].
              const buy = mode.effects.find((e) => e.kind === "initialStrikeBuy");
              const extra =
                (all.kind === "preventAllThisRound" ? all.bloodCost : 0) +
                (buy?.kind === "initialStrikeBuy" ? buy.bloodCost : 0);
              if (m.blood < costOf(spec, ctx, m, mode).blood + extra) {
                refuse(ctx, "cost", `${costOf(spec, ctx, m, mode).blood + extra} blood`);
                continue;
              }
              options.push(makeOption(spec, card, m, mode, {}));
              break;
            }
            const prevent = mode.effects.find((e) => e.kind === "prevent");
            if (!prevent || prevent.kind !== "prevent") {
              // "This vampire treats aggravated damage as normal damage for
              // the remainder of this round" with NO prevention attached
              // (Skin of Night basic) — the only thing it can do is convert,
              // so against damage that is already normal it is futile and is
              // not offered. The superior mode also prevents 1, so it falls
              // through to the `prevent` gate below instead of here.
              // docs/armour-design.md §3
              if (mode.effects.some((e) => e.kind === "treatAggravatedAsNormal")) {
                if (!pd.aggravated) { refuse(ctx, "target", "no aggravated damage"); continue; }
                if (m.blood < costOf(spec, ctx, m, mode).blood) {
                  refuse(ctx, "cost", `${costOf(spec, ctx, m, mode).blood} blood`);
                  continue;
                }
                options.push(makeOption(spec, card, m, mode, {}));
              }
              // Adaptability, both modes: they act on AGGRAVATED damage from
              // the OPPOSING minion, so neither is offered against normal
              // damage or against damage the opponent did not deal (a
              // retainer's output, or Burst of Sunlight's own recoil, which
              // is environmental). §3
              if (
                mode.effects.some(
                  (e) =>
                    e.kind === "treatOpposingStrikeAsNormal" ||
                    e.kind === "preventAllAggravated",
                )
              ) {
                if (!pd.aggravated) { refuse(ctx, "target", "no aggravated damage"); continue; }
                const foe = side === "acting" ? cf.opposing : cf.acting;
                if (pd.source !== foe) {
                  refuse(ctx, "target", "not damage from the opposing minion");
                  continue;
                }
                if (m.blood < costOf(spec, ctx, m, mode).blood) {
                  refuse(ctx, "cost", `${costOf(spec, ctx, m, mode).blood} blood`);
                  continue;
                }
                options.push(makeOption(spec, card, m, mode, {}));
              }
              continue;
            }
            // "Prevent N NON-AGGRAVATED damage" (Soak, Wall of Filth
            // basic) — a gate on the option, the `noPreventBy` precedent:
            // never offer a card against damage it provably cannot touch.
            // docs/combat-attachments-design.md §3
            if (prevent.nonAggravated && pd.aggravated) {
              refuse(ctx, "target", "aggravated damage");
              continue;
            }
            if (prevent.perBloodX) {
              const maxX = Math.min(
                m.blood - costOf(spec, ctx, m, mode).blood,
                Math.max(0, pd.amount - prevent.base),
              );
              if (maxX < 0) refuse(ctx, "cost", `${costOf(spec, ctx, m, mode).blood} blood`);
              for (let x = 0; x <= maxX; x++) {
                options.push(makeOption(spec, card, m, mode, { x: String(x) }));
              }
            } else {
              options.push(makeOption(spec, card, m, mode, {}));
            }
            break;
          }
          default:
            refuse(ctx, "window");
            break;
        }
      }
      return options;
    },

    resolve(play, ops) {
      const mode = modeOf(spec, play.mode, play.params["variant"]);
      for (const e of mode.effects) {
        switch (e.kind) {
          case "handCombat": {
            // A combat card played by hand: its player's window opens on top
            // of the combat, which waits for Done. Everything Done needs to
            // hand a strike to `chooseCardStrike` rides in the window.
            if (!play.minion) break;
            const variant = play.params["variant"];
            raiseHandWindow(ops, {
              seat: play.seat,
              cardName: spec.name,
              cardId: play.card.id,
              combat: {
                combatant: play.minion,
                window: e.window,
                ...(play.mode ? { mode: play.mode } : {}),
                ...(variant !== undefined ? { variant } : {}),
                ...(mode.discipline !== null ? { disciplines: modeDisciplines(mode).join(",") } : {}),
                ...(e.strike ? { strike: "1", sk: "hand", sn: "0" } : {}),
              },
            });
            break;
          }
          case "strikeHandBonus":
            ops.chooseCardStrike(play, {
              // "…at +1 damage OR use a melee weapon strike AT +2" (Brute
              // Force): the weapon variant can be worth more than the hand
              // one, and the two used to share a single number (§2).
              handBonus:
                play.params["weapon"] && e.weaponBonus !== undefined
                  ? e.weaponBonus
                  : e.bonus,
              ...(e.aggravated ? { aggravated: true } : {}),
              ...(e.undodgeable ? { undodgeable: true } : {}),
              ...(e.firstStrike ? { firstStrike: true } : {}),
              ...(e.capDamage !== undefined ? { capDamage: e.capDamage } : {}),
              // "Strike: STRENGTH RANGED damage" (Earthshock) — strength for
              // the amount, but the blow reaches (§2).
              ...(e.ranged ? { ranged: true } : {}),
              ...(play.params["weapon"] ? { useWeapon: play.params["weapon"] } : {}),
              ...(e.riders?.noPreventBy ? { noPreventBy: e.riders.noPreventBy } : {}),
            });
            if (e.riders?.maneuver) {
              for (let i = 0; i < e.riders.maneuver; i++) ops.grantManeuverCredit(play);
            }
            // "…with an optional press" — the PER-ROUND pool. All four
            // rider sites used to grant a combat-long press, so the credit
            // outlived the round its strike happened in: "the optional
            // press can only be used during the current round"
            // [TOM 19960521]. `grantCombatPress` is for a card that SAYS
            // "this combat" (Form of the Wolf).
            // docs/thrown-objects-design.md §3
            if (e.riders?.press) {
              for (let i = 0; i < e.riders.press; i++) ops.grantPress(play);
            }
            // "…with an optional press ONLY USABLE TO CONTINUE combat"
            // (Mighty Grapple superior) — the same round, one direction.
            for (let i = 0; i < (e.riders?.pressContinueOnly ?? 0); i++) {
              ops.grantRoundContinueOnlyPress(play);
            }
            break;
          case "strikeCombatEnds":
            // "This vampire BURNS 1 BLOOD to end combat" (Preternatural
            // Evasion superior) — paid as the strike is declared, the shape
            // `grantCloseManeuver` and `startNewRound` already use (§2).
            if (e.bloodCost && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            ops.chooseCardStrike(play, {
              combatEnds: true,
              unlockSelf: e.unlockSelf,
            });
            break;
          case "strikePreventHandStrike": {
            // The strike itself deals nothing; what it does is arm two
            // riders on the round (§2).
            ops.chooseCardStrike(play, { damage: 0, ranged: true });
            ops.armHandStrikePrevention(play, e.amount);
            if (e.firstStrikeNextRound) ops.grantFirstStrikeNextRound(play);
            break;
          }
          case "haymaker": {
            // One op sets both halves of the sentence: this minion's
            // forced strike and the OPPOSING minion's first strike.
            ops.forceHandStrike(play, e.bonus);
            ops.armBiggerHitterPress();
            break;
          }
          case "strikeDodge":
            ops.chooseCardStrike(play, { dodge: true });
            for (let i = 0; i < (e.riders?.press ?? 0); i++) ops.grantPress(play);
            for (let i = 0; i < (e.riders?.maneuver ?? 0); i++) ops.grantManeuverCredit(play);
            break;
          case "grantStealBloodStrike":
            // A grant, not a strike: offered later in the round, and
            // gone at the round boundary (§3).
            if (play.minion) {
              ops.grantStrikeToMinion(play.minion, {
                kind: "stealBlood",
                amount: e.amount,
                roundOnly: true,
              });
            }
            break;
          case "gainOpposingBloodLost":
            ops.gainOpposingBloodLost(play);
            break;
          case "cancelStrikeCard":
            if (e.bloodCost > 0 && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            // "…and its cost is not paid" — the Sudden Reversal wording,
            // which refunds. "The minion chooses a strike again" is the
            // settle loop's own doing: the slot was never filled (§4).
            ops.cancelPendingCard(true);
            break;
          case "cancelCombatCard":
            // "BURN 1 BLOOD to cancel …" — an effect, not the card's
            // cost, so cost reducers do not touch it [ANK 20210226].
            if (e.bloodCost && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            // "…and its cost is not paid" — the refunding cancel, which
            // is the CARD's clause and not the cancel's: Death Seeker and
            // Disengage print it, Groundfighting does not, and without it
            // the general rule stands — a cancelled non-action card's
            // cost is still paid [RBK cancel-a-card] [ANK 20260216].
            // Either way the card has still been PLAYED, which is the ash
            // heap's business and not this call's [ANK 20190104].
            ops.cancelPendingCard(!e.costIsStillPaid);
            break;
          case "pressToStrikerIfDamaged":
            ops.grantPressToStrikerIfDamaged(play);
            break;
          case "setRangeLong":
            ops.setCombatRange("long");
            break;
          case "strikeDestroyEquipment": {
            const eq = play.params["equipment"];
            if (!eq) throw new Error(`${spec.name}: no equipment chosen`);
            ops.chooseCardStrike(play, {
              burnEquipment: eq,
              ...(e.damage !== undefined ? { damage: e.damage } : {}),
              ...(e.ranged ? { ranged: true } : {}),
              ...(e.firstStrike ? { firstStrike: true } : {}),
            });
            break;
          }
          case "strikeStealEquipment": {
            const eq = play.params["equipment"];
            if (!eq) throw new Error(`${spec.name}: no weapon chosen`);
            ops.chooseCardStrike(play, {
              stealEquipment: eq,
              ...(e.firstStrike ? { firstStrike: true } : {}),
            });
            break;
          }
          case "nullifyOpposingWeaponDamage":
            ops.nullifyOpposingWeaponDamage(play);
            break;
          case "initialStrikeBuy":
            ops.grantInitialStrikeBuy(play, e.bloodCost);
            break;
          case "disciplineStrikeBonus":
            ops.addDisciplineStrikeBonus(play, e.discipline, e.amount);
            break;
          case "preventAllThisRound":
            if (e.bloodCost > 0 && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            ops.preventAllFromOpponentThisRound(play);
            break;
          case "afterCombatEnds": {
            if (!play.minion) break;
            if (e.damage) {
              ops.addAfterCombatRider({
                kind: "damage",
                source: play.minion,
                amount: e.damage.amount,
                closeRangeOnly: e.damage.closeRangeOnly,
              });
            }
            if (e.stun) {
              ops.addAfterCombatRider({
                kind: "stun",
                source: play.minion,
                closeRangeOnly: e.stun.closeRangeOnly,
              });
            }
            if (e.attachSelf) {
              ops.addAfterCombatRider({
                kind: "attachSelf",
                minion: play.minion,
                seat: play.seat,
                cardId: play.card.id,
                name: play.card.name,
              });
            }
            if (e.continueAction) {
              ops.addAfterCombatRider({
                kind: "continueAction",
                minion: play.minion,
                bloodCost: e.continueAction.bloodCost,
                stealth: e.continueAction.stealth,
              });
            }
            // "Opposing vampire gains N blood (even at long range)" (Mercy for
            // the Weak) — the opponent is read from the live frame, since the
            // rider has to name a minion (§2).
            if (e.gainBloodOpposing) {
              const cfNow = ops.state.frames.find((f) => f.kind === "combat");
              if (cfNow?.kind === "combat") {
                const foe = cfNow.acting === play.minion ? cfNow.opposing : cfNow.acting;
                ops.addAfterCombatRider({
                  kind: "gainBlood",
                  minion: foe,
                  amount: e.gainBloodOpposing,
                });
              }
            }
            break;
          }
          case "combatCostModOnOpponent":
            ops.addCombatCostModOnOpponent(play, e.mod);
            break;
          case "strikeWeaponCost": {
            // X is read AT RESOLUTION from the card chosen at play time.
            // A weapon burned in between leaves X at 0 — the strike still
            // happens, it just deals nothing, which is what a strike with
            // no damage already does ([RTR 19960221]).
            const chosen = play.params["weapon"];
            const owner = chosen
              ? ops.state.seats
                  .flatMap((s) => s.minions)
                  .find((mm) => mm.attached.some((p) => p.card.id === chosen))
              : undefined;
            const wep = owner?.attached.find((p) => p.card.id === chosen);
            const cost = wep ? (ops.registry[wep.card.name]?.poolCost ?? 0) : 0;
            ops.chooseCardStrike(play, { damage: cost, ranged: false });
            break;
          }
          case "strikeWeaponDamage": {
            // X is captured HERE, as the card resolves — "the current damage
            // amount is set when Machine Blitz is announced"
            // [LSJ 19970224]. `weaponProfile.damage` is the figure the ruling
            // defines, and reading it through the registry rather than the
            // weapon's strike path is what keeps this from counting as USING
            // the weapon [LSJ 20010806-1]. §3
            const chosenW = play.params["weapon"];
            const holder = chosenW
              ? ops.state.seats
                  .flatMap((s) => s.minions)
                  .find((mm) => mm.attached.some((p) => p.card.id === chosenW))
              : undefined;
            const wName = holder?.attached.find((p) => p.card.id === chosenW)?.card.name;
            const base = wName ? (ops.registry[wName]?.weaponProfile?.damage ?? 0) : 0;
            ops.chooseCardStrike(play, {
              damage: base + (e.plus ?? 0),
              ranged: true,
              aggravated: false,
            });
            break;
          }
          case "strikeDamage":
            // "…burn X blood to get +X damage" — the blood is burned as the
            // strike is declared, and X rides in the option id (§2).
            if (e.perBloodX) {
              const x = Number(play.params["x"] ?? "0");
              if (x > 0 && play.minion) {
                ops.emit({ type: "BloodBurned", minion: play.minion, amount: x });
              }
              ops.chooseCardStrike(play, {
                damage: e.amount + x,
                ranged: e.ranged,
                aggravated: e.aggravated,
                ...(e.undodgeable ? { undodgeable: true } : {}),
              });
              break;
            }
            ops.chooseCardStrike(play, {
              damage: e.amount,
              ranged: e.ranged,
              aggravated: e.aggravated,
              ...(e.undodgeable ? { undodgeable: true } : {}),
              ...(play.params["weapon"] ? { useWeapon: play.params["weapon"] } : {}),
              ...(e.riders?.noPreventBy ? { noPreventBy: e.riders.noPreventBy } : {}),
              ...(e.riders?.selfDamage ? { selfDamage: e.riders.selfDamage } : {}),
              ...(e.riders?.preventOpposing ? { preventOpposing: e.riders.preventOpposing } : {}),
              ...(e.riders?.celerityEscape ? { escapeBlood: e.riders.celerityEscape } : {}),
            });
            if (e.riders?.maneuver) {
              for (let i = 0; i < e.riders.maneuver; i++) ops.grantManeuverCredit(play);
            }
            if (e.riders?.press) {
              for (let i = 0; i < e.riders.press; i++) ops.grantPress(play);
            }
            break;
          case "playFromHand":
            applyPlayFromHand(ops, e, play.seat, play.minion, play.params);
            break;
          case "roundCloseManeuver":
            ops.grantCloseManeuver(play);
            break;
          case "burnAttachedToAttach": {
            if (!play.minion) throw new Error(`${spec.name}: no combatant`);
            const victim = play.params["burn"];
            if (!victim) throw new Error(`${spec.name}: nothing chosen to burn`);
            ops.burnPermanent(victim);
            ops.putPermanentInPlay({
              card: play.card,
              seat: play.seat,
              attachTo: play.minion,
              statics: {
                ...(spec.permanent?.statics ?? {}),
                ...(e.strength !== undefined ? { strength: e.strength } : {}),
              },
              tags: [
                ...(spec.permanent?.tags ?? []),
                ...(spec.permanent?.exclusiveKey ? [spec.permanent.exclusiveKey] : []),
              ],
            });
            break;
          }
          case "attachSelfWeapon": {
            // "Put this card with N counters on it on this minion; it
            // becomes a … weapon equipment" (Weighted Walking Stick,
            // Zip Gun).
            if (!play.minion) throw new Error(`${spec.name}: no combatant`);
            ops.putPermanentInPlay({
              card: play.card,
              seat: play.seat,
              attachTo: play.minion,
              statics: spec.permanent?.statics ?? {},
              tags: spec.permanent?.tags ?? [],
              counters: e.counters,
            });
            break;
          }
          case "strikeAttachSelfWeapon":
            // "Ranged strike: put this card on this minion; it becomes a
            // weapon equipment" (Molotov Cocktail) — the attach IS the
            // strike, so it waits for strike resolution rather than
            // happening here.
            ops.chooseCardStrike(play, {
              ranged: e.ranged,
              attachToSelf: {
                statics: spec.permanent?.statics ?? {},
                tags: spec.permanent?.tags ?? [],
              },
            });
            break;
          case "strikeAttachToVictim":
            ops.chooseCardStrike(play, {
              // "…at +1 damage AND put this card on the opposing minion"
              // (Sculpt the Flesh superior): the attach rides on a real
              // hand strike, where Touch of Oblivion's attach IS the
              // strike. docs/combat-attachments-design.md §1
              ...(e.handBonus !== undefined ? { handBonus: e.handBonus } : {}),
              attachToVictim: {
                ...(e.counters !== undefined ? { counters: e.counters } : {}),
                ...(e.counterSink !== undefined ? { counterSink: e.counterSink } : {}),
                ...(e.statics !== undefined ? { statics: e.statics } : {}),
                ...(e.bearerUnlockBurn !== undefined
                  ? { bearerUnlockBurn: e.bearerUnlockBurn }
                  : {}),
              },
            });
            break;
          case "strikeIncapacitate":
            ops.chooseCardStrike(play, { incapacitate: true });
            break;
          case "attachInCombat": {
            // The prevention clause travels ON THE ENTRY, not on the
            // handler: Wall of Filth's two modes differ by exactly the
            // aggravated filter, and a handler-level lookup would find
            // the first mode's (§3).
            const statics: PermanentStatics = { ...(e.statics ?? {}) };
            if (e.burnToPrevent) statics.burnToPrevent = e.burnToPrevent;
            if (e.burnToDiscountCombatCard !== undefined) {
              statics.burnToDiscountCombatCard = e.burnToDiscountCombatCard;
            }
            const tags = [...(e.tags ?? [])];
            // "Put this card ON A GUN on this minion": the engine attaches
            // cards to MINIONS, so the gun is recorded as a link rather
            // than modelled as a second attachment point. Nothing in the
            // rules asks where the card physically sits — only "when using
            // THIS gun", which the link answers (§4).
            if (e.to === "gunOnSelf") tags.push(`gun:${play.params["gun"] ?? ""}`);
            const bearer = ops.attachInCombat(play, e.to, statics, tags, {
              ...(e.bloodOnCard ? { counters: e.bloodOnCard } : {}),
              ...(e.to === "anyInCombat" && play.params["target"]
                ? { bearerId: play.params["target"] }
                : {}),
            });
            // "…and put an ammo card from your hand ON THIS CARD" — the
            // card-onto-card zone `storeCard` already owns (Black Market
            // Cache), face up: everybody can see what is in the magazine.
            if (e.storeAmmoFromHand && bearer && play.params["ammo"]) {
              ops.storeCard({
                holder: play.card.id,
                from: "hand",
                cardId: play.params["ammo"],
                faceUp: true,
              });
            }
            // "…and send them to torpor" (Disarm). Ordering matters the
            // way Rewilding's did: the card has to be ON them first, or
            // `onLeaveReady` fires with nothing attached to see.
            if (bearer && e.torporTarget) ops.sendToTorpor(bearer);
            // "…this minion inflicts 1 damage on them" (Pulled Fangs), on
            // the vampire the card is now on.
            if (bearer && e.damageTarget) {
              ops.applyDamageOutsideCombat(bearer, e.damageTarget, false, play.minion);
            }
            break;
          }
          case "trapPress":
            ops.putTrapInPlay(play);
            break;
          case "combatBloodStore":
            ops.storeCombatBlood(play, Number(play.params["x"] ?? "0"));
            break;
          case "strikeStealBlood":
            ops.chooseCardStrike(play, { stealBlood: e.amount, ranged: true });
            if (e.riders?.maneuver) {
              for (let i = 0; i < e.riders.maneuver; i++) ops.grantManeuverCredit(play);
            }
            if (e.riders?.press) {
              for (let i = 0; i < e.riders.press; i++) ops.grantPress(play);
            }
            break;
          case "additionalStrike": {
            let count = e.count;
            if (e.perBloodX) {
              const x = Number(play.params["x"] ?? "0");
              if (x > 0 && play.minion) {
                ops.emit({ type: "BloodBurned", minion: play.minion, amount: x });
              }
              count = x;
            }
            ops.grantAdditionalStrike(play, count, e.limited);
            // "…: burn weapon" — the extra strike is specified, offered
            // in the chooseStrike step the way a granted combat-ends
            // strike is (§4).
            if (e.burnEquipment) ops.grantBurnEquipmentStrike(play);
            // "…: dodge" — the extra strike is not a free choice at all.
            if (e.forcedDodge) ops.forceAdditionalStrike(play, "dodge");
            break;
          }
          case "setStrength":
            ops.setCombatStrength(play, e.value);
            break;
          case "addStrength":
            ops.addCombatStrength(play, e.amount);
            break;
          case "handSizeBonus":
            // "YOU get +1 hand size" — the card's player. They draw up
            // now and shed the excess when the combat ends (p. 7).
            ops.addHandSizeBonus({
              seat: play.seat,
              amount: e.amount,
              scope: "combat",
              cardName: spec.name,
              cardId: play.card.id,
            });
            break;
          case "openOpposingHand":
            ops.openOpposingHand(play);
            break;
          case "restrictOpponent":
            ops.restrictCombatOpponent(play, {
              maneuver: e.maneuver ?? false,
              press: e.press ?? false,
              equipment: e.equipment ?? false,
            });
            break;
          case "handStrikesAggravated":
            ops.setHandStrikesAggravated(play);
            break;
          case "maneuver":
            ops.applyManeuver(play);
            break;
          case "grantCloseManeuver":
            if (e.bloodCost && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            ops.grantCloseManeuver(play);
            break;
          case "press":
            ops.applyPressCard(play, play.params["press"] !== "cancel");
            break;
          case "queueRematch":
            ops.queueRematch();
            break;
          case "startNewRound":
            if (e.bloodCost && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            ops.startNewRound();
            break;
          case "handStrikesOnly":
            ops.restrictToHandStrikes();
            if (e.skipNextRange) ops.skipNextRangeStep();
            break;
          case "aimRider":
            ops.addAimRider(
              play,
              {
                cardName: play.card.name,
                cardId: play.card.id,
                ...(e.damage !== undefined ? { damage: e.damage } : {}),
                ...(e.barPress ? { barPress: true } : {}),
                ...(e.barAdditionalStrikes ? { barAdditionalStrikes: true } : {}),
                ...(e.setRangeNextRound ? { setRangeNextRound: true } : {}),
                ...(e.strengthPenalty !== undefined
                  ? { strengthPenalty: e.strengthPenalty }
                  : {}),
                ...(e.destroyWeapon ? { destroyWeapon: true } : {}),
                ...(e.moveDisciplines ? { moveDisciplines: e.moveDisciplines } : {}),
              },
              e.strikeDamage ?? 0,
            );
            break;
          case "loadAmmo":
            // The gun rode in the option id, chosen by the player from
            // the guns the enumerator vetted — so nothing is re-derived
            // here and nothing can pick a different one.
            ops.loadAmmo(play.params["gun"] ?? "", {
              cardId: play.card.id,
              name: play.card.name,
              ...(e.damage !== undefined ? { damage: e.damage } : {}),
              ...(e.damageByRange ? { damageByRange: e.damageByRange } : {}),
              ...(e.aggravatedDamage !== undefined
                ? { aggravatedDamage: e.aggravatedDamage }
                : {}),
              ...(e.burnGunAfterStrike ? { burnGunAfterStrike: true } : {}),
              ...(e.additionalStrikeSelf ? { additionalStrikeSelf: true } : {}),
            });
            break;
          case "preventAll":
            // "Prevent all damage from the opposing minion's strike" — the
            // op clamps to whatever is actually pending.
            ops.preventDamage(play, Number.MAX_SAFE_INTEGER);
            break;
          case "prevent": {
            const x = Number(play.params["x"] ?? "0");
            if (x > 0 && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: x });
            }
            ops.preventDamage(
              play,
              e.base + x,
              e.destroyMeleeWeapon ? { destroyMeleeWeapon: true } : undefined,
            );
            break;
          }
          case "preventForOther": {
            const victim = play.params["victim"];
            if (!victim) throw new Error(`${spec.name} played without a victim`);
            let amount = e.amount;
            if (e.perBlood) {
              const x = Number(play.params["x"] ?? "0");
              if (x > 0 && play.minion) {
                ops.emit({ type: "BloodBurned", minion: play.minion, amount: x });
              }
              amount = x + e.perBlood.plus;
            }
            if (e.all) {
              // "Prevent ALL damage from the opposing minion's strike" —
              // a number large enough that the op clamps to what is there.
              amount = Number.MAX_SAFE_INTEGER;
            }
            ops.preventDamageFor(victim, amount);
            break;
          }
          case "grantPress":
            if (e.combat) ops.grantCombatPress(play);
            else ops.grantPress(play);
            break;
          case "combatCredits": {
            // Credits to spend later in the round, granted from the
            // before-range window (Obedient Flesh superior).
            if (e.strength) ops.addRoundStrength(play, e.strength);
            for (let i = 0; i < (e.maneuver ?? 0); i++) ops.grantManeuverCredit(play);
            for (let i = 0; i < (e.press ?? 0); i++) ops.grantPress(play);
            // The mode's disciplines ride the credit: a `noPreventBy`
            // filter names disciplines, and a credit that forgot its own
            // was unfilterable (§4).
            if (e.prevent) ops.grantPreventCredit(play, e.prevent, modeDisciplines(mode));
            // "…an additional strike (limited) with +1 strength during this
            // round" (Shadow of the Wolf) — the extra strike as a before-range
            // credit (§3).
            if (e.additionalStrike) {
              ops.grantAdditionalStrike(play, e.additionalStrike.count, e.additionalStrike.limited);
            }
            break;
          }
          case "opposingStrength": {
            // "The OPPOSING minion gets -N strength." The minion-addressed
            // strength ops already resolve the side themselves, so a negative
            // amount on the foe needs no new op (§2).
            if (!play.minion) throw new Error(`${spec.name}: no combatant`);
            const cfNow = ops.state.frames.find((f) => f.kind === "combat");
            if (cfNow?.kind !== "combat") break;
            const foe = cfNow.acting === play.minion ? cfNow.opposing : cfNow.acting;
            if (e.scope === "round") ops.addRoundStrengthTo(foe, e.amount);
            // A frenzy card's strength is recorded, so Tranquility Shield
            // can take it back (Drawing Out the Beast).
            else if (spec.frenzy) ops.addFrenzyStrengthTo(foe, e.amount);
            else ops.addCombatStrengthTo(foe, e.amount);
            break;
          }
          case "preventEachRound":
            ops.grantPreventEachRound(play, e.amount);
            break;
          case "strikesUndodgeableRound":
            ops.setStrikesUndodgeableRound(play);
            break;
          case "swapStrikeOrder":
            ops.swapStrikeOrder();
            break;
          case "handSizeOnNextRound":
            ops.oweHandSizeNextRound(play.seat, e.amount);
            break;
          case "treatAggravatedAsNormal":
            ops.treatAggravatedAsNormal(play);
            break;
          case "treatOpposingStrikeAsNormal":
            ops.treatOpposingStrikeAggravatedAsNormal(play);
            break;
          case "preventAllAggravated":
            ops.preventAllAggravatedFrom(play);
            break;
          case "handStrikesAggravatedCombat":
            ops.setHandStrikesAggravatedForCombat(play);
            break;
          case "roundDamage": {
            // Built field by field, never by spread: an optional field
            // spread in conditionally bypasses excess-property checking
            // and can be silently dropped (the Shadow Cast lesson).
            const rider: Omit<CombatRoundDamageRider, "from" | "startRound"> = {
              amount: e.amount,
              targets: e.targets,
              ranged: e.ranged,
              when: e.when,
            };
            if (e.retainers) rider.retainers = true;
            if (e.unpreventable) rider.unpreventable = true;
            if (e.escalate) rider.escalate = true;
            ops.addRoundDamage(play, rider);
            break;
          }
          case "autoPreventAfterFirst":
            ops.setAutoPreventAfterFirst(play, e.aggravated);
            break;
          case "frenzyShield":
            ops.shieldFromFrenzy(play);
            break;
          default:
            break;
        }
      }
    },
  };
  if (spec.combatLimit) handler.combatLimit = spec.combatLimit;
  // A combat card that BECOMES a weapon (Zip Gun, Molotov Cocktail) gets
  // the same ability block an equipment card does. Until wave 55 this
  // block was welded inside `compileEquipment`, which is why Weighted
  // Walking Stick needed a bespoke handler for a strike that is nothing
  // but `spec.weapon` (docs/armed-mid-combat-design.md §1).
  addWeaponAbilities(spec, handler);
  // (`delayedReplace` is wired centrally in compileSpec — see there.)
  return handler;
}

// ---------------------------------------------------------------------------
// Action modifiers and reactions
// ---------------------------------------------------------------------------

function effectsLegal(
  effects: EffectPrimitive[],
  ctx: PlayContext,
  af: ActionFrame,
  minion: MinionState,
): boolean {
  return effectsRefusal(effects, ctx, af, minion) === null;
}

/** `effectsLegal` with its reason: the first effect gate `minion` fails
 *  with this mode, or null. ONE function, so the reason and the refusal
 *  cannot drift (docs/meialua-ideas-design.md §4.6.1). Most are `window`
 *  ("not when needed", "not this step"); p. 10's one limited bleed
 *  increase is `limit`; an empty target crypt is `target`; a clause about
 *  WHICH minion plays it is `actor`. */
function effectsRefusal(
  effects: EffectPrimitive[],
  ctx: PlayContext,
  af: ActionFrame,
  minion: MinionState,
): Refusal | null {
  for (const e of effects) {
    switch (e.kind) {
      case "modifyBleed":
        if (af.actionKind !== "bleed") return { code: "window", detail: "not a bleed" };
        // "…by 1 for each point of stealth" with no stealth on the table
        // reduces the bleed by nothing, and the card costs a blood. A
        // futile option is not a choice (docs/futile-options-design.md).
        if (e.perActingStealth && currentStealth(ctx.state, af.actionId) <= 0) {
          return { code: "window", detail: "no stealth" };
        }
        // "+X bleed (limited)" is always an increase, whatever X turns out
        // to be, so a variable bonus is gated the same way a fixed one is.
        if (
          e.limited &&
          (e.amount > 0 || e.xRange !== undefined) &&
          hasLimitedBleedIncrease(ctx.state, af)
        ) {
          return { code: "limit", detail: "one limited bleed increase per action" };
        }
        break;
      case "modifyStealth": {
        // Stealth only "when needed": an ongoing block attempt whose
        // blocker currently has enough intercept (p. 26).
        const ba = ctx.blockAttempt;
        if (!ba) return { code: "window", detail: "no block attempt" };
        if (!stealthNeeded(ctx.state, af, ba)) {
          return { code: "window", detail: "stealth not needed" };
        }
        break;
      }
      case "removeTopOfTargetCrypt": {
        // "Cannot be played when the target crypt is EMPTY" [RTR 20000501] — a
        // gate on the OPTION rather than a no-op at resolution, and it needs
        // the action to have had a target at all.
        // docs/reading-the-outcome-design.md §3
        if (!af.target) return { code: "target" };
        if (getSeat(ctx.state, af.target).crypt.length === 0) {
          return { code: "target", detail: "empty crypt" };
        }
        break;
      }
      case "modifyIntercept": {
        // Intercept only "when needed", and only by the blocking minion
        // itself (p. 26).
        const ba = ctx.blockAttempt;
        if (!ba) return { code: "window", detail: "no block attempt" };
        if (ba.blocker !== minion.id) return { code: "actor", detail: "the blocking minion" };
        if (!interceptNeeded(ctx.state, af, ba, minion.id)) {
          return { code: "window", detail: "intercept not needed" };
        }
        break;
      }
      case "wake":
        if (!minion.locked) return { code: "actor", detail: "locked minion" };
        break;
      case "noLockForBlocking": {
        // "Only usable when THIS vampire successfully blocks an ally or a
        // younger vampire." The window (`afterBlockResolution`) already
        // says the block succeeded and that this minion is the blocker;
        // what is left is who it blocked. An ally has no capacity to
        // compare and always qualifies.
        const actor = findMinion(ctx.state, af.acting);
        if (!actor) return { code: "target" };
        if (actor.kind === "vampire" && capacityOf(actor) >= capacityOf(minion)) {
          return { code: "target", detail: "ally or younger vampire" };
        }
        // Nothing to refund if the block did not lock it after all.
        if (!minion.locked) return { code: "actor", detail: "locked minion" };
        break;
      }
      case "reactAfterBlockCombat": {
        // "…a blocking minion you control OTHER THAN THIS VAMPIRE" — and
        // "this vampire", so never an ally. The window (`afterBlockCombat`)
        // already says whose blocker it was.
        if (minion.kind !== "vampire") return { code: "actor", detail: "vampire" };
        if (minion.id === af.blockCombatEnded?.blocker) {
          return { code: "actor", detail: "not the blocking minion" };
        }
        break;
      }
      case "unlockAndAttemptBlock": {
        // Only while blocks may still be declared (state A, no attempt in
        // progress). Whether the vampire must be locked is governed by the
        // mode's `byLockedMinion` (Sense the Savage Way) vs an unlocked
        // reactor (Eagle's Sight). Normal block eligibility applies unless
        // the card ignores it (Eagle's Sight); intercept need not be "yet
        // needed" — the card creates the attempt.
        if (af.step !== "A" || ctx.blockAttempt) return { code: "window" };
        // "During this action, minions cannot unlock" (The Sleeping Mind)
        // takes the whole unlock-and-block cluster off the table.
        if (af.noUnlock) return { code: "barred", detail: "minions cannot unlock" };
        if (!e.ignoreRestrictions && !blockEligibleSeats(ctx.state, af).includes(ctx.seat)) {
          return { code: "window", detail: "cannot block this action" };
        }
        break;
      }
      case "unlockMinion":
        // "Unlock this vampire" so it can then block — blocks still
        // declarable (locked-ness comes from the mode's byLockedMinion).
        if (af.step !== "A" || ctx.blockAttempt) return { code: "window" };
        // "During this action, minions cannot unlock" (The Sleeping Mind).
        if (af.noUnlock) return { code: "barred", detail: "minions cannot unlock" };
        // "…burns 1 blood to unlock" (Deep Ecology): a minion that
        // cannot pay is not offered the card (p. 9).
        if (e.bloodCost !== undefined && minion.blood < e.bloodCost) {
          return { code: "cost", detail: `${e.bloodCost} blood` };
        }
        break;
      case "blockCost":
      case "modifyAllIntercept":
      case "modifyFilteredIntercept":
        // Both push the block barrier up, so they are only worth playing
        // while blocks can still be declared or attempted.
        if (af.step !== "A" && af.step !== "B") return { code: "window" };
        break;
      case "corruptFailBlock": {
        // Only during a block attempt whose blocker carries the acting
        // seat's corruption.
        const ba = ctx.blockAttempt;
        if (!ba) return { code: "window", detail: "no block attempt" };
        // `findMinion`: the blocker may already have left play (an ally
        // that paid its last life), and a usability test must be total.
        const blocker = findMinion(ctx.state, ba.blocker);
        if (!blocker) return { code: "target" };
        if ((blocker.corruption?.[af.actingSeat] ?? 0) < 1) {
          return { code: "target", detail: "a blocker with your corruption" };
        }
        break;
      }
      case "failBlockAttempt": {
        // "Only usable if a minion attempts to block" — and the extra
        // blood the mode charges has to be there (p. 9).
        const ba = ctx.blockAttempt;
        if (!ba) return { code: "window", detail: "no block attempt" };
        if (e.bloodCost !== undefined && minion.blood < e.bloodCost) {
          return { code: "cost", detail: `${e.bloodCost} blood` };
        }
        // "…if an ALLY or YOUNGER VAMPIRE attempts to block" (Crocodile's
        // Tongue) — younger than the minion playing it; age is capacity.
        if (e.blockerAllyOrYounger) {
          const blocker = findMinion(ctx.state, ba.blocker);
          if (!blocker) return { code: "target" };
          if (blocker.kind === "vampire") {
            if (minion.kind !== "vampire" || capacityOf(blocker) >= capacityOf(minion)) {
              return { code: "target", detail: "ally or younger vampire" };
            }
          } else if (blocker.kind !== "ally") {
            return { code: "target", detail: "ally or younger vampire" };
          }
        }
        break;
      }
      case "endAction": {
        // "Only usable if this minion is blocked, BEFORE BLOCK
        // RESOLUTION" — so there must be an attempt still open. Delaying
        // Tactics ends a referendum instead and has no attempt.
        if (!ctx.blockAttempt) return { code: "window", detail: "no block attempt" };
        break;
      }
      case "lockFailedBlockers":
        // Nothing to lock unless an action is underway.
        if (!ctx.action) return { code: "window" };
        break;
      case "interposeOnBlocker": {
        // "…if a minion attempts to block" (Hedonism), and the vampire
        // stepping in must not be the blocker it is stepping in front of.
        const ba = ctx.blockAttempt;
        if (!ba) return { code: "window", detail: "no block attempt" };
        if (ba.blocker === minion.id) return { code: "actor", detail: "not the blocking minion" };
        break;
      }
      case "cancelBlockCombat":
        // Handled by its own branch, in the first window of the combat a
        // block produced. The generic modifier path would otherwise
        // offer it in the ordinary action window, where there is no
        // block to cancel. docs/no-combat-design.md §1
        return { code: "window" };
      case "modifyBlockerIntercept": {
        // Pushing the blocker down is only legal while there is a blocker,
        // and only while the block would otherwise succeed — the mirror of
        // the p. 26 "only when needed" rule the blocker plays under.
        const ba = ctx.blockAttempt;
        if (!ba) return { code: "window", detail: "no block attempt" };
        if (
          currentIntercept(ctx.state, af.actionId, ba.blocker) <
          currentStealth(ctx.state, af.actionId)
        ) {
          return { code: "window", detail: "the block would fail anyway" };
        }
        break;
      }
      case "redirectBleed": {
        if (af.actionKind !== "bleed") return { code: "window", detail: "not a bleed" };
        // The target cannot be changed during a block attempt (p. 27 B.2).
        if (ctx.blockAttempt) return { code: "window", detail: "during a block attempt" };
        // "Only usable if a YOUNGER vampire is bleeding you"
        // (Redirection basic) — capacity on both sides, so a granted
        // point counts (docs/bleed-answers-design.md §2).
        // A younger VAMPIRE: an ally's capacity reads 0, which made every
        // ally bleed "younger" until Murmur of the False Will's wave
        // (docs/bleed-redirects-design.md §4).
        if (e.youngerOnly) {
          const actor = findMinion(ctx.state, af.acting);
          if (!actor || actor.kind !== "vampire") {
            return { code: "window", detail: "a younger vampire bleeding" };
          }
          if (capacityOf(actor) >= capacityOf(minion)) {
            return { code: "window", detail: "a younger vampire bleeding" };
          }
        }
        // "…an ALLY OR younger vampire is bleeding you" (Lost in
        // Translation): an ally has no capacity to compare and always
        // qualifies, so only a vampire is measured.
        if (e.allyOrYoungerOnly) {
          const actor = findMinion(ctx.state, af.acting);
          if (!actor) return { code: "window" };
          if (actor.kind === "vampire" && capacityOf(actor) >= capacityOf(minion)) {
            return { code: "window", detail: "an ally or younger vampire bleeding" };
          }
        }
        break;
      }
      case "setBleedZero":
        if (af.actionKind !== "bleed") return { code: "window", detail: "not a bleed" };
        // Nothing to reduce.
        if (currentBleed(ctx.state, af) <= 0) return { code: "window", detail: "nothing to reduce" };
        break;
      default:
        break;
    }
  }
  return null;
}

function compileModifierOrReaction(spec: CardSpec): CardHandler {
  // p. 7 allows wakes in another card's as-played window. Waking somebody
  // ELSE is still a wake, so Shadow Sentinel's superior belongs there too.
  const hasWake = spec.modes.some((m) =>
    m.effects.some((e) => e.kind === "wake" || e.kind === "wakeOther"),
  );

  const handler: CardHandler = {
    name: spec.name,
    bloodCost: spec.bloodCost,
    // As in compileActionCard: enumeration reads the spec, payment reads
    // the handler, and the two must not disagree.
    poolCost: spec.poolCost ?? 0,
    // "Cards that change the target of a bleed" (what Narrow Minds
    // taxes) — declared by the handler so the price reads a fact about
    // the card rather than re-deriving its effects. Per mode: Murmur of the
    // False Will's modifier half bleeds, only its reaction half redirects.
    ...(spec.modes.some((m) => m.effects.some((e) => e.kind === "redirectBleed"))
      ? {
          redirectsBleed: (mode: DisciplineLevel | null, variant?: string) =>
            modeOf(spec, mode, variant).effects.some((e) => e.kind === "redirectBleed"),
        }
      : {}),
    // "Put this card into play; it represents an ally" (Blood Brother
    // Ambush) — a MODIFIER that becomes a minion, so it answers the same
    // stats question an ally card does. docs/no-combat-design.md §3
    ...(spec.ally
      ? { allyEntry: allyEntryFor(spec), permanentTags: allyTags(spec) }
      : {}),

    options(card, ctx) {
      // "After block resolution: unlock the vampire that blocked" (Cats'
      // Guidance, Forced Vigilance) — offered in the first window of the
      // combat that a successful block produced, to the locked blocker.
      if (ctx.window === "combat.beforeRange") {
        const cf = ctx.combat;
        // "Cancel the block and combat" / "combat does not occur" — the
        // ACTING side's answer, in the same window the blocker's
        // `afterBlockResolution` cards use. Both cards print as action
        // modifiers and both say "play before combat", which in this
        // engine is the first window of the combat the block produced.
        // docs/no-combat-design.md §1
        const cbcMode = spec.modes.find((mo) =>
          mo.effects.some((e) => e.kind === "cancelBlockCombat"),
        );
        if (cbcMode && cf?.fromBlock && cf.round === 1 && ctx.seat === cf.actingSeat) {
          const eff = cbcMode.effects.find((e) => e.kind === "cancelBlockCombat");
          const actor = findMinion(ctx.state, cf.acting);
          const blocker = findMinion(ctx.state, cf.opposing);
          if (!actor || !blocker) return refuseAll(ctx, "actor");
          if (refused(ctx, modeRefusal(actor, cbcMode, spec, ctx.state))) return [];
          const cbcCost = costOf(spec, ctx, actor, cbcMode).blood;
          if (actor.blood < cbcCost) return refuseAll(ctx, "cost", `${cbcCost} blood`);
          if (
            eff?.kind === "cancelBlockCombat" &&
            eff.requiresSameClanBlocker &&
            (blocker.kind !== "vampire" ||
              blocker.clan === null ||
              blocker.clan !== actor.clan)
          ) {
            return refuseAll(ctx, "target", "a blocker of your clan");
          }
          return [makeOption(spec, card, actor, cbcMode, {})];
        }
        // "Only usable when another vampire you control enters combat"
        // (Legacy of Power, §9.6 pattern D): round 1's first window, any
        // combat, a reaction by a ready unlocked minion of yours outside it.
        const entryModes = spec.usable.includes("whenYourVampireEntersCombat")
          ? spec.modes
          : spec.modes.filter((mo) => mo.usable?.includes("whenYourVampireEntersCombat"));
        if (entryModes.length > 0) {
          if (!cf || cf.round !== 1) return refuseAll(ctx, "window");
          if (ctx.seat === cf.actingSeat) return refuseAll(ctx, "actor", "a reacting minion");
          const ours = [cf.acting, cf.opposing].some((id) => {
            const v = findMinion(ctx.state, id);
            return v !== null && v.controller === ctx.seat && v.kind === "vampire";
          });
          if (!ours) return refuseAll(ctx, "window", "a vampire you control entering combat");
          const entryOptions: LegalOption[] = [];
          for (const m of getSeat(ctx.state, ctx.seat).minions) {
            if (m.id === cf.acting || m.id === cf.opposing) continue;
            if (!isReady(m) || m.locked) {
              refuse(ctx, "actor", "a ready unlocked minion");
              continue;
            }
            for (const em of entryModes) {
              if (refused(ctx, modeRefusal(m, em, spec, ctx.state))) continue;
              const emCost = costOf(spec, ctx, m, em).blood;
              if (m.blood < emCost) {
                refuse(ctx, "cost", `${emCost} blood`);
                continue;
              }
              entryOptions.push(makeOption(spec, card, m, em, {}));
            }
          }
          return entryOptions;
        }
        // The modes that carry the rule: each its own, or every mode when the
        // card prints it once for all its lines ("Only usable when this
        // vampire successfully blocks …" above [for] and [FOR], Hard Case,
        // played by hand; §9.6 pattern C). The built cards carry it on one
        // mode each.
        const abrModes = spec.usable.includes("afterBlockResolution")
          ? spec.modes
          : spec.modes.filter((mo) => mo.usable?.includes("afterBlockResolution"));
        if (!cf || !cf.fromBlock || abrModes.length === 0) return refuseAll(ctx, "window");
        if (ctx.seat !== cf.opposingSeat) return refuseAll(ctx, "actor", "the blocking minion");
        const m = getMinion(ctx.state, cf.opposing);
        if (!m.locked) return refuseAll(ctx, "actor", "locked blocker");
        // "Only usable by a VAMPIRE who successfully blocks" (Veil of Silence).
        if (spec.usable.includes("byVampire") && m.kind !== "vampire") return refuseAll(ctx, "actor", "vampire");
        const abrOptions: LegalOption[] = [];
        for (const abrMode of abrModes) {
          if (refused(ctx, modeRefusal(m, abrMode, spec, ctx.state))) continue;
          if (abrMode.usable?.includes("byVampire") && m.kind !== "vampire") {
            refuse(ctx, "actor", "vampire");
            continue;
          }
          const abrCost = costOf(spec, ctx, m, abrMode).blood;
          if (m.blood < abrCost) {
            refuse(ctx, "cost", `${abrCost} blood`);
            continue;
          }
          const actor = findMinion(ctx.state, cf.acting);
          // "…blocks an ALLY OR A YOUNGER vampire" (Minor Irritation). This
          // branch never consulted a card's own conditions, because every
          // card that reached it was unconditional. It still does not call
          // `effectsLegal` wholesale: the effect gates there are written for
          // state A (an `unlockAndAttemptBlock` is illegal once a combat has
          // started, and Cats' Guidance would fail its own window). So the
          // condition is asked directly. docs/lock-as-currency-design.md §1
          if (abrMode.effects.some((e) => e.kind === "noLockForBlocking")) {
            if (!actor) {
              refuse(ctx, "target");
              continue;
            }
            if (actor.kind === "vampire" && capacityOf(actor) >= capacityOf(m)) {
              refuse(ctx, "target", "ally or younger vampire");
              continue;
            }
          }
          // The same question in its general form (§9.6 pattern A): Hard
          // Case's "…blocks an ally or younger vampire", played by hand.
          if (abrMode.actingIf && !(actor && partyHolds(abrMode.actingIf, actor, m))) {
            refuse(ctx, "target", "the acting minion");
            continue;
          }
          abrOptions.push(makeOption(spec, card, m, abrMode, {}));
        }
        return abrOptions;
      }
      // Vote-granting cards live in the polling step (p. 28).
      if (ctx.window === "referendum.polling") {
        const ref = ctx.referendum;
        if (!ref) return refuseAll(ctx, "window");
        // "Only usable during a referendum BEFORE (any) votes and ballots
        // are cast" — and so never on one passing automatically, where
        // none ever are [PIB 20150105]. Elder Kindred Network, Bribes and
        // Malkavian Rider Clause print it and were offered after a vote
        // until wave 110 (docs/referendum-outcomes-design.md §3.3).
        if (spec.usable.includes("beforeVotesCast") && !referendumOpenToPlay(ref, { beforeVotes: true })) {
          return refuseAll(ctx, "window", "before votes are cast");
        }
        // "Non-<sect> vampires cannot cast votes" — a caller-only modifier,
        // playable once, before votes are cast (p. 28).
        const restrictMode = spec.modes.find((m) =>
          m.effects.some((e) => e.kind === "restrictVotes"),
        );
        if (restrictMode) {
          if (ctx.seat !== ref.caller) return refuseAll(ctx, "actor", "the calling vampire");
          if (ref.voteRestriction) return refuseAll(ctx, "limit", "once per referendum");
          if (!referendumOpenToPlay(ref, { beforeVotes: true })) {
            return refuseAll(ctx, "window", "before votes are cast");
          }
          const cm = ref.callingMinion ? findMinion(ctx.state, ref.callingMinion) : null;
          if (!cm) return refuseAll(ctx, "actor", "the calling vampire");
          // "Requires a prince/justicar/…": the controller must hold a ready
          // vampire with one of these titles.
          if (refused(ctx, controllerRefusal(ctx.state, ctx.seat, spec))) return [];
          return [makeOption(spec, card, cm, restrictMode, {})];
        }
        // Everything else that happens during polling: vote grants, and
        // the referendum-interference family (docs/abstain-gate-design.md).
        // `restrictVotes` is excluded — it was handled by its own branch
        // just above and returned early.
        const voteModes = spec.modes.filter(
          (mode) =>
            mode.effects.some((e) => isPollingOnly(e) && e.kind !== "restrictVotes") &&
            // A rider that charges or joins "the vampire calling the
            // referendum" has nothing to act on without one — a blood hunt
            // has no calling vampire (docs/referendum-outcomes-design.md §2).
            !(ref.callingMinion === null && mode.effects.some((e) => NEEDS_CALLING_VAMPIRE.has(e.kind))),
        );
        if (voteModes.length === 0) return refuseAll(ctx, "window");
        const isCaller = ctx.seat === ref.caller;
        const asModifier =
          spec.cardType === "actionModifier" || spec.cardType === "modifierOrReaction";
        const asReaction =
          spec.cardType === "reaction" || spec.cardType === "modifierOrReaction";
        // Action modifiers: the calling vampire. Reactions: another
        // Methuselah's ready unlocked vampires (p. 28).
        let candidates: MinionState[] = [];
        if (isCaller && asModifier && ref.callingMinion) {
          const caller = findMinion(ctx.state, ref.callingMinion);
          if (caller) candidates = [caller];
        } else if (!isCaller && asReaction) {
          candidates = getSeat(ctx.state, ctx.seat).minions.filter(
            (m) => canReact(m) && m.kind === "vampire",
          );
        }
        if (candidates.length === 0) refuse(ctx, "actor");
        const voteOptions: LegalOption[] = [];
        for (const m of candidates) {
          if (refused(ctx, requirementRefusal(m, spec))) continue;
          for (const mode of voteModes) {
            if (refused(ctx, modeRefusal(m, mode, spec, ctx.state))) continue;
            // The same clause printed on one line only (a card played by
            // hand; no built mode carries it). §9.4 gap 1
            if (mode.usable?.includes("beforeVotesCast") && !referendumOpenToPlay(ref, { beforeVotes: true })) {
              refuse(ctx, "window", "before votes are cast");
              continue;
            }
            // A dual-typed line marked "[REACTION]" or "[ACTION MODIFIER]"
            // (Madrigal, played by hand) is played that one way: by the
            // caller as a modifier, by anyone else as a reaction. No built
            // polling mode carries a role, so none changes.
            if (spec.cardType === "modifierOrReaction" && mode.role !== undefined && (mode.role === "modifier") !== isCaller) {
              refuse(ctx, "actor");
              continue;
            }
            const voteCost = costOf(spec, ctx, m, mode).blood;
            if (m.blood < voteCost) {
              refuse(ctx, "cost", `${voteCost} blood`);
              continue;
            }
            const abstain = mode.effects.find((e) => e.kind === "forceAbstain") as
              | Extract<EffectPrimitive, { kind: "forceAbstain" }>
              | undefined;
            if (abstain) {
              // "Choose a vampire …" — one option per legal target. Scalpel
              // Tongue restricts it to a vampire who HAS CAST votes or
              // ballots; Telepathic Vote Counting says only "a vampire".
              // "Cannot be used during a referendum that is automatically
              // passing" — no votes are cast, so there is nothing to
              // cancel [PIB 20150105].
              if (abstain.notWhenAutoPassing && !referendumOpenToPlay(ref)) {
                refuse(ctx, "window", "automatically passing");
                continue;
              }
              // "…BEFORE votes and ballots are cast" (Under the Skin).
              if (abstain.beforeVotesCast && !referendumOpenToPlay(ref, { beforeVotes: true })) {
                refuse(ctx, "window", "before votes are cast");
                continue;
              }
              const targets: MinionState[] = [];
              for (const s of ctx.state.seats) {
                for (const t of s.minions) {
                  if (t.kind !== "vampire" || !isReady(t)) continue;
                  if (ref.abstaining?.includes(t.id)) continue;
                  // "…the ACTING vampire" (Irregular Protocol).
                  if (abstain.callingMinionOnly && t.id !== ref.callingMinion) continue;
                  // "…of the SAME CLAN as this reacting minion"
                  // (Conflict of Interests). `m` is the reactor.
                  if (abstain.sameClanAsReactor && (m.clan === null || t.clan !== m.clan)) {
                    continue;
                  }
                  // Age is capacity, against the minion playing the card.
                  if (abstain.age === "younger" && capacityOf(t) >= capacityOf(m)) continue;
                  if (abstain.age === "notOlder" && capacityOf(t) > capacityOf(m)) continue;
                  // A cast records its vampire whatever the source — title,
                  // granted or bought (docs/vampire-votes-design.md §4.4).
                  const hasCast = ref.votes.some((v) => v.minion === t.id);
                  if (abstain.onlyIfVoted && !hasCast) continue;
                  // A vampire with nothing to cast, buy or take back has
                  // nothing to abstain from — asked through the ONE vote
                  // count, which this used to approximate from the title
                  // alone (docs/vote-changing-design.md §3.1). A lock on a
                  // pass lands either way, so it is never futile.
                  if (!abstain.onlyIfVoted && !abstain.lockOnPass && !hasVoice(ctx.state, ref, t)) {
                    continue;
                  }
                  targets.push(t);
                }
              }
              if (targets.length === 0) refuse(ctx, "target");
              if (abstain.xTargets) {
                // "Force X vampires…", Cost: X blood — every unordered
                // choice the reactor can pay for, X riding as `xBlood`.
                const maxX = Math.min(targets.length, m.blood - costOf(spec, ctx, m, mode).blood);
                if (targets.length > 0 && maxX < 1) refuse(ctx, "cost", "X blood");
                for (let x = 1; x <= maxX; x++) {
                  for (const combo of combinations(targets, x)) {
                    voteOptions.push(
                      makeOption(spec, card, m, mode, {
                        targets: combo.map((t) => t.id).join(","),
                        xBlood: String(x),
                      }),
                    );
                  }
                }
                continue;
              }
              for (const t of targets) {
                voteOptions.push(makeOption(spec, card, m, mode, { target: t.id }));
              }
              continue;
            }
            voteOptions.push(makeOption(spec, card, m, mode, {}));
          }
        }
        return voteOptions;
      }
      // "Only usable after resolution of a political action whose
      // referendum passed" — its own window, and the ACTION frame is long
      // gone by then (a political action pops before its referendum is
      // pushed), so this is handled before the `ctx.action` gate below.
      // docs/referendum-margin-design.md §2
      const wantsRef = (r: UsabilityRule): boolean =>
        spec.usable.includes(r) || spec.modes.some((mo) => mo.usable?.includes(r) ?? false);
      // "Only usable when a referendum FAILS" (Political Backlash): the same
      // impulse, opened on a fail as well since wave 110, and this rule
      // checks its OWN outcome the way the pass rule below checks its own.
      // A reaction — another Methuselah's ready unlocked vampire (p. 24) —
      // and never a blood hunt, which has no acting vampire to charge.
      // docs/referendum-outcomes-design.md §4.4
      if (wantsRef("whenReferendumFails")) {
        if (ctx.window !== "referendum.afterResolution") return refuseAll(ctx, "window");
        const rf = ctx.referendum;
        if (!rf || rf.step !== "afterResolution" || rf.passed !== false) {
          return refuseAll(ctx, "window", "a referendum that failed");
        }
        if (rf.variant === "bloodHunt") return refuseAll(ctx, "window", "blood hunt");
        if (ctx.seat === rf.caller) return refuseAll(ctx, "actor", "another Methuselah's vampire");
        const out: LegalOption[] = [];
        for (const m of getSeat(ctx.state, ctx.seat).minions) {
          if (m.kind !== "vampire" || !canReact(m)) {
            refuse(ctx, "actor");
            continue;
          }
          if (refused(ctx, requirementRefusal(m, spec))) continue;
          for (const mode of spec.modes) {
            if (!mode.usable?.includes("whenReferendumFails")) {
              refuse(ctx, "window");
              continue;
            }
            if (refused(ctx, modeRefusal(m, mode, spec, ctx.state))) continue;
            const failCost = costOf(spec, ctx, m, mode).blood;
            if (m.blood < failCost) {
              refuse(ctx, "cost", `${failCost} blood`);
              continue;
            }
            out.push(makeOption(spec, card, m, mode, {}));
          }
        }
        return out;
      }
      const afterRef = wantsRef("afterReferendumPassed");
      if (ctx.window === "referendum.afterResolution" || afterRef) {
        if (!afterRef || ctx.window !== "referendum.afterResolution") return refuseAll(ctx, "window");
        const rf = ctx.referendum;
        if (!rf || rf.step !== "afterResolution" || rf.passed !== true) {
          return refuseAll(ctx, "window", "a referendum that passed");
        }
        // An action modifier is played by the acting minion — here, the
        // vampire that called the referendum.
        if (ctx.seat !== rf.caller || rf.callingMinion === null) {
          return refuseAll(ctx, "actor", "the calling vampire");
        }
        const caller = findMinion(ctx.state, rf.callingMinion);
        if (!caller) return refuseAll(ctx, "actor", "the calling vampire");
        const out: LegalOption[] = [];
        for (const mode of spec.modes) {
          if (!mode.usable?.includes("afterReferendumPassed")) {
            refuse(ctx, "window");
            continue;
          }
          if (refused(ctx, modeRefusal(caller, mode, spec, ctx.state))) continue;
          if (refused(ctx, requirementRefusal(caller, spec))) continue;
          const passCost = costOf(spec, ctx, caller, mode).blood;
          if (caller.blood < passCost) {
            refuse(ctx, "cost", `${passCost} blood`);
            continue;
          }
          const payout = referendumPayoutOptions(spec, card, caller, mode, rf, ctx);
          if (payout.length === 0) refuse(ctx, "target");
          out.push(...payout);
        }
        return out;
      }
      const af = ctx.action;
      if (!af) return refuseAll(ctx, "window");
      // Modifiers and reactions live in the action's effect windows; wake
      // effects are additionally legal inside the as-played window (p. 44).
      // "Only usable after action resolution" (Freak Drive) lives in its
      // own window and NOWHERE else, so a card that wants it is excluded
      // from the ordinary effect windows and vice versa.
      const wantsAfter = (r: UsabilityRule): boolean =>
        spec.usable.includes(r) || spec.modes.some((mo) => mo.usable?.includes(r) ?? false);
      // Either after-resolution rule opens that window. It used to be only the
      // actor's, so a reaction the VICTIM plays after resolution could not be
      // offered at all (docs/reading-the-outcome-design.md §2).
      const afterOnly =
        wantsAfter("afterResolutionByActor") || wantsAfter("afterResolutionByTarget");
      // "Only usable after a combat between a blocking minion … and the
      // acting minion" (Fast Reaction) lives in ITS window and nowhere else,
      // the same partition as after-resolution.
      const afterBlockOnly = wantsAfter("afterBlockCombat");
      if (afterBlockOnly !== (ctx.window === "action.afterBlockCombat")) {
        return refuseAll(ctx, "window");
      }
      if (ctx.window === "action.afterBlockCombat") {
        // its own window: nothing more to check here
      } else if (ctx.window === "action.afterResolution") {
        if (!afterOnly) return refuseAll(ctx, "window");
      } else {
        // A card played by hand whose line cancels "as it is played" is
        // also legal there: a cancel is the other thing p. 7 allows inside
        // that window (§9.4 gap 4). Which line, is gated per mode below.
        const windowOk =
          ctx.window === "action.effects" ||
          ((hasWake || spec.modes.some(isHandAsPlayed)) && ctx.window === "card.asPlayed");
        if (!windowOk) return refuseAll(ctx, "window");
      }
      if (!rulesHold(spec.usable, ctx, af)) return refuseAll(ctx, "window");
      // "…successfully bled for MORE THAN 2 pool" (Vendetta): what the bleed
      // was for as it resolved — never re-derived, because the bleed itself
      // moved the Edge (owner ruling 2026-12-06).
      if (
        spec.ifBledForMoreThan !== undefined &&
        (af.actionKind !== "bleed" || (af.resolvedBleed ?? 0) <= spec.ifBledForMoreThan)
      ) {
        return refuseAll(ctx, "window", `a bleed for more than ${spec.ifBledForMoreThan}`);
      }
      // "BURN THE EDGE to …" (Leverage) — you cannot burn what you do not
      // hold, so this is a gate on the option. Same shape as the blood
      // gate on a cancel: in a legal-move engine "you may only play this
      // if you can pay" means the option is not there.
      if (spec.requiresEdge === "self" && ctx.state.edge !== ctx.seat) {
        return refuseAll(ctx, "other", "the Edge");
      }
      // "Only usable if a <kind of> minion is acting" — beside
      // `rulesHold` rather than inside it, because `UsabilityRule` is a
      // string union and this clause carries parameters.
      if (!actingConditionHolds(spec.requiresActing, ctx.state, af)) return refuseAll(ctx, "other");

      // A dual-typed card can have a MODIFIER mode (played by the acting
      // minion) and a REACTION mode (played by anyone else). Candidates
      // are picked once, before the per-mode loop, so a `modifierOrReaction`
      // card used to be treated as a reaction outright and its modifier
      // half was unreachable — Form of the Bat is the first card with one.
      // Widen if any mode wants it and gate per mode below, the shape
      // `byLockedMinion` and `byOtherVampire` already use.
      // docs/blocker-riders-design.md §5
      const modeRole = (m: CardMode): "modifier" | "reaction" =>
        m.role ?? (spec.cardType === "actionModifier" ? "modifier" : "reaction");
      const actsAsModifier =
        spec.cardType === "actionModifier" ||
        spec.modes.some((m) => m.role === "modifier");
      const actsAsReaction =
        spec.cardType === "reaction" ||
        (spec.cardType === "modifierOrReaction" &&
          spec.modes.some((m) => modeRole(m) === "reaction"));

      let candidates: MinionState[];
      if (actsAsModifier && (!actsAsReaction || ctx.seat === af.actingSeat)) {
        // Only the acting minion plays modifiers; being locked is fine
        // (p. 26; Cloak ruling p. 48).
        if (ctx.seat !== af.actingSeat) return refuseAll(ctx, "actor", "the acting minion");
        // Total, not `getMinion`: by the after-resolution window the actor
        // can have been burned (a blocked action's combat killed them), and
        // it can be in TORPOR and still play Freak Drive (p. 48) — which is
        // why nothing here filters on `isReady`.
        const actor = findMinion(ctx.state, af.acting);
        if (!actor) return refuseAll(ctx, "actor", "the acting minion");
        // "The bearer cannot have or be the target of cards requiring …
        // Dementation or Serpentis" (Martinelli's Ring). An action modifier
        // lands on the acting minion's own action, whoever plays it: the
        // acting bearer would use it "on themselves" [LSJ 20080212], and
        // another vampire's would make the bearer its target. Neither is
        // offered (owner ruling 2026-11-25). Until wave D2 no such modifier
        // was in the pool, so only retainers and equipment were gated
        // (`meetsRequirements`). docs/keepers-of-tradition-design.md §0
        // item 5; docs/data-cards-plan.md §6.5
        if (bearerBarsCard(actor, specRequirement(spec))) return refuseAll(ctx, "barred");
        candidates = [actor];
        // Exception (p. 12): "some action modifier cards are played by
        // minions OTHER THAN the acting minion. Only minions controlled by
        // the same Methuselah can play those cards." Widen the candidate
        // list if any mode wants it and gate per mode below — the same
        // shape `byLockedMinion` uses for a reaction that mixes modes.
        // docs/other-vampire-modifiers-design.md
        const wantsOther = (r: UsabilityRule): boolean =>
          spec.usable.includes(r) || spec.modes.some((mo) => mo.usable?.includes(r) ?? false);
        const anyReady = wantsOther("byOtherVampire");
        const anyUnlocked = wantsOther("byOtherUnlockedVampire");
        if (anyReady || anyUnlocked) {
          const others = getSeat(ctx.state, ctx.seat).minions.filter(
            (m) =>
              m.id !== af.acting &&
              m.kind === "vampire" && // all four cards say "vampire"
              isReady(m) &&
              (anyUnlocked && !anyReady ? !m.locked : true),
          );
          candidates = [...candidates, ...others];
        }
      } else {
        // Reactions: another Methuselah's ready minions, unlocked or
        // woken — or locked-only for wake cards (p. 12, p. 44). A card may
        // mix modes (Eyes of Argus: an unlocked-blocker intercept mode and
        // a locked-vampire wake mode), so include locked minions whenever
        // any mode is locked-only, and gate per mode below. "Only usable by
        // a … vampire" excludes allies.
        if (ctx.seat === af.actingSeat) return refuseAll(ctx, "actor", "another Methuselah's minion");
        const anyModeLocked =
          spec.usable.includes("byLockedMinion") ||
          spec.modes.some((mode) => mode.usable?.includes("byLockedMinion"));
        candidates = getSeat(ctx.state, ctx.seat)
          .minions.filter((m) => {
            const ok = spec.usable.includes("byLockedMinion")
              ? isReady(m) && m.locked
              : canReact(m) ||
                ((anyModeLocked || spec.usable.includes("alsoByLockedMinion")) &&
                  isReady(m) &&
                  m.locked);
            if (!ok) refuse(ctx, "actor");
            return ok;
          })
          .filter((m) => {
            const ok = !spec.usable.includes("byVampire") || m.kind === "vampire";
            if (!ok) refuse(ctx, "actor", "vampire");
            return ok;
          })
          // "The chosen minion cannot play reaction cards this action"
          // (Unleashing the Bestial Soul). It bars reaction CARDS only —
          // blocking is enumerated elsewhere and is untouched.
          .filter((m) => {
            const ok = !reactionsBarred(ctx.state, af, m.id);
            if (!ok) refuse(ctx, "barred");
            return ok;
          });
        if (candidates.length === 0) refuse(ctx, "actor");
      }

      const options: LegalOption[] = [];
      for (const m of candidates) {
        // Affordability is checked PER MODE below, not here: a play-cost
        // modifier can key on the Disciplines the chosen mode requires
        // (Libertas), so one mode of a card can be affordable while
        // another is not (docs/play-cost-design.md §3).
        // "Requires an Anarch" / "…a Nosferatu" / "…a prince" — the playing
        // minion must qualify (docs/clan-sect-design.md §3). This was only
        // being checked in the polling branch above, so ten cards were
        // ignoring their requirement line entirely.
        if (refused(ctx, requirementRefusal(m, spec))) continue;
        // Same modifier/reaction card once per action per minion (p. 10).
        if (af.played.some((p) => p.minion === m.id && p.card === spec.name)) {
          refuse(ctx, "limit", "once per action");
          continue;
        }
        // "A vampire can have only one Fever Pitch" — the attach half of
        // an after-resolution modifier obeys the same exclusivity a
        // permanent does (docs/after-resolution-design.md §5).
        // "A minion can have only one Shattered Mirror": a card that puts
        // itself on the ACTING minion asks the actor, not the player.
        const exKey = spec.permanent?.exclusiveKey;
        const onActor = spec.modes.some((md) =>
          md.effects.some((e) => e.kind === "afterResolutionAttach" && e.onActor === true),
        );
        const exBearer = onActor ? findMinion(ctx.state, af.acting) : m;
        if (exKey !== undefined && exBearer?.attached.some((p) => p.tags.includes(exKey))) {
          refuse(ctx, "limit", onActor ? "the acting minion already has one" : "only one per vampire");
          continue;
        }
        if (
          spec.usable.includes("oncePerUnlockPhase") &&
          m.playedSinceUnlock.includes(spec.name)
        ) {
          refuse(ctx, "limit");
          continue;
        }
        // "Only one <card> can be played each action" — across EVERY
        // minion, unlike the p. 10 limit just above, which is per minion.
        if (
          spec.usable.includes("oncePerAction") &&
          af.played.some((p) => p.card === spec.name)
        ) {
          refuse(ctx, "limit", "one each action");
          continue;
        }
        for (const mode of spec.modes) {
          // Polling-only modes belong to the branch above; offered here
          // they would resolve with no referendum to touch. This list has
          // now been the source of the same bug three times (modifyVotes,
          // then restrictVotes, then the abstain family), so it lives in
          // ONE place — see POLLING_ONLY_EFFECTS and `isPollingOnly`.
          if (mode.effects.some(isPollingOnly)) {
            refuse(ctx, "window");
            continue;
          }
          // "When this vampire successfully blocks" belongs to the first
          // window of the block's combat (`afterBlockResolution`, its own
          // branch), never to the action's windows. The built cards were
          // kept out by their effects being illegal here; a hand card's
          // window has no such effect (§9.6 pattern C).
          if (
            spec.usable.includes("afterBlockResolution") ||
            mode.usable?.includes("afterBlockResolution") ||
            spec.usable.includes("whenYourVampireEntersCombat") ||
            mode.usable?.includes("whenYourVampireEntersCombat")
          ) {
            refuse(ctx, "window");
            continue;
          }
          if (refused(ctx, modeRefusal(m, mode, spec, ctx.state))) continue;
          if (refused(ctx, partyRefusal(mode, m, af, ctx))) continue;
          // A dual-typed card's halves go to different minions: a MODIFIER
          // mode only to the acting minion, a REACTION mode only to
          // somebody else (design §5).
          if (spec.cardType === "modifierOrReaction") {
            const wantsActor = modeRole(mode) === "modifier";
            if (wantsActor !== (ctx.seat === af.actingSeat)) {
              refuse(ctx, "actor");
              continue;
            }
          }
          const modeCost = costOf(spec, ctx, m, mode).blood;
          if (m.blood < modeCost) {
            refuse(ctx, "cost", `${modeCost} blood`);
            continue;
          }
          // Per-mode "other than the acting minion" gate: such a mode goes
          // ONLY to a non-acting vampire, and a mode without it goes ONLY
          // to the acting minion. Cloak the Gathering carries the rule on
          // its superior mode alone, so one card offers both shapes at
          // once — hence the gate is per mode, not per card. A dual-typed
          // card's MODIFIER half obeys it too (Touch of Clarity, played by
          // hand; docs/hand-play-design.md §9.4 gap 2): no built
          // `modifierOrReaction` mode carries either rule, which
          // `tests/cards/hand-play-timing.test.ts` counts.
          if (
            spec.cardType === "actionModifier" ||
            (spec.cardType === "modifierOrReaction" && modeRole(mode) === "modifier")
          ) {
            const readyOther =
              spec.usable.includes("byOtherVampire") ||
              (mode.usable?.includes("byOtherVampire") ?? false);
            const unlockedOther =
              spec.usable.includes("byOtherUnlockedVampire") ||
              (mode.usable?.includes("byOtherUnlockedVampire") ?? false);
            if (readyOther || unlockedOther) {
              if (m.id === af.acting) {
                refuse(ctx, "actor", "a vampire other than the acting minion");
                continue;
              }
              if (unlockedOther && m.locked) {
                refuse(ctx, "actor", "unlocked vampire");
                continue;
              }
            } else if (m.id !== af.acting) {
              refuse(ctx, "actor", "the acting minion");
              continue;
            }
          }
          // Per-mode lock gate (Eyes of Argus): a locked-only mode is for
          // locked minions, a normal mode for those who can react.
          //
          // Keyed on the MODE's role, not the card's type: playing an
          // action modifier does not require being unlocked (p. 26, the
          // Cloak ruling p. 48), and the acting minion is always locked —
          // so applying the reaction gate to a dual-typed card's modifier
          // half ruled it out every time.
          if (modeRole(mode) !== "modifier") {
            const modeLocked =
              spec.usable.includes("byLockedMinion") ||
              (mode.usable?.includes("byLockedMinion") ?? false);
            if (modeLocked && !(isReady(m) && m.locked)) {
              refuse(ctx, "actor", "locked minion");
              continue;
            }
            // "USABLE by a locked vampire" allows both states, so the
            // ordinary canReact gate would throw the locked half away.
            if (!modeLocked && !canReact(m) && !spec.usable.includes("alsoByLockedMinion")) {
              refuse(ctx, "actor");
              continue;
            }
          }
          // "Only one <card> can be played at superior each turn" — per
          // seat, per turn, and only the superior mode is limited.
          if (
            (spec.usable.includes("oncePerTurnAtSuperior") ||
              (mode.usable?.includes("oncePerTurnAtSuperior") ?? false)) &&
            mode.level === "superior" &&
            (getSeat(ctx.state, ctx.seat).superiorPlaysThisTurn ?? []).includes(spec.name)
          ) {
            refuse(ctx, "limit", "once each turn at superior");
            continue;
          }
          if (!rulesHold(mode.usable, ctx, af)) {
            refuse(ctx, "window");
            continue;
          }
          // The after-resolution window is for the modes that ask for it.
          // A built card's other modes never got this far there, because
          // their EFFECTS refuse it (stealth, intercept and bleed are over
          // once the action has resolved); a hand card's effect is its
          // window, which refuses nothing, so the window says it here
          // (docs/hand-play-design.md §9.4 gap 1).
          if (
            ctx.window === "action.afterResolution" &&
            !AFTER_RESOLUTION_RULES.some((r) => spec.usable.includes(r) || (mode.usable?.includes(r) ?? false))
          ) {
            refuse(ctx, "window");
            continue;
          }
          // A hand line that cancels "as it is played" is played in another
          // card's as-played window and nowhere else, while that card can
          // still be cancelled; in that window, it is the only line offered
          // (p. 7: only cancels and wakes there). docs/hand-play-design.md
          // §9.4 gap 4
          if (spec.modes.some(isHandAsPlayed)) {
            const inAsPlayed = ctx.window === "card.asPlayed";
            if (inAsPlayed !== isHandAsPlayed(mode)) {
              refuse(ctx, "window");
              continue;
            }
            if (inAsPlayed && (!ctx.pendingCard || ctx.pendingCard.canceled)) {
              refuse(ctx, "target", "no card being played to cancel");
              continue;
            }
          }
          // "Only usable if THIS vampire blocks" / "by a blocking vampire":
          // the minion attempting the block, which `rulesHold` (asked per
          // card, not per minion) cannot see.
          if (
            (spec.usable.includes("byBlockingMinion") || (mode.usable?.includes("byBlockingMinion") ?? false)) &&
            ctx.blockAttempt?.blocker !== m.id
          ) {
            refuse(ctx, "actor", "the blocking minion");
            continue;
          }
          // Martinelli's Ring on a blocker's reaction (Voice of Madness,
          // Shattered Mirror). "The bearer cannot use [dem] cards on
          // themselves" [LSJ 20080212]: a mode that locks THIS blocking
          // vampire is not offered to a bearer. And a card that lands on
          // the bearer is not offered at all (owner, 2026-11-25, the
          // modifier reading): one that goes on, or burns blood from, a
          // bearing ACTOR. A mode aimed only at someone else stands.
          // docs/malkavian-design.md §8.3
          {
            const req = specRequirement(spec);
            const locksSelf =
              ctx.blockAttempt?.blocker === m.id &&
              mode.effects.some((e) => e.kind === "endAction" && e.lockBlocker === true);
            if (locksSelf && bearerBarsCard(m, req)) {
              refuse(ctx, "barred", "Martinelli's Ring");
              continue;
            }
            const landsOnActor = mode.effects.some(
              (e) => (e.kind === "afterResolutionAttach" && e.onActor === true) || e.kind === "actorBurnsBloodOrLife",
            );
            const bearingActor = landsOnActor ? findMinion(ctx.state, af.acting) : null;
            if (bearingActor && bearerBarsCard(bearingActor, req)) {
              refuse(ctx, "barred", "Martinelli's Ring");
              continue;
            }
          }
          // "Not usable by a vampire with more than 0 intercept"
          // (Legwork). Per-minion, so it lives here rather than in
          // `rulesHold`, which is asked once per card.
          if (spec.onlyIfNoIntercept && currentIntercept(ctx.state, af.actionId, m.id) > 0) {
            refuse(ctx, "other", "no intercept");
            continue;
          }
          // "A vampire may play only one <this> each turn" (Fillip) — per
          // VAMPIRE, so it reads the minion's own history and not the
          // seat's. `playedSinceUnlock` is cleared by the unlock phase.
          if (spec.oncePerTurnPerVampire && m.playedSinceUnlock.includes(spec.name)) {
            refuse(ctx, "limit", "once each turn");
            continue;
          }
          // "A vampire cannot play both X and Y during the same action"
          // (Pack Tactics / Elder Intervention) — per VAMPIRE, so the
          // action's `played` list is filtered by minion, not just by name.
          if (
            spec.notWithThisAction?.some((n) =>
              af.played.some((p) => p.minion === m.id && p.card === n),
            )
          ) {
            refuse(ctx, "limit");
            continue;
          }
          // "even if stealth is not yet needed" (Form of the Cobra) skips
          // the p. 26 only-when-needed gate for this mode.
          if (
            !mode.usable?.includes("evenIfNotNeeded") &&
            refused(ctx, effectsRefusal(mode.effects, ctx, af, m))
          ) {
            continue;
          }
          if (mode.effects.some((e) => e.kind === "redirectBleed")) {
            // My Enemy's Enemy redirects to a computed seat (no choice);
            // Deflection lets the reactor pick any other Methuselah.
            const toComputed = mode.effects.some(
              (e) => e.kind === "redirectBleed" && e.toPredatorsPredator,
            );
            // "A bleed from this vampire cannot be redirected to you either"
            // (Minor Boon) [PIB 20130711] — a destination the acting minion
            // could not have bled is not one a redirect can send it to.
            const bleeder = findMinion(ctx.state, af.acting);
            const barred = (to: SeatId): boolean => !!bleeder && bleedBarred(bleeder, to);
            if (toComputed) {
              if (!barred(predatorOf(ctx.state, predatorOf(ctx.state, ctx.seat)))) {
                options.push(makeOption(spec, card, m, mode, {}));
              } else {
                refuse(ctx, "barred");
              }
            } else {
              const before = options.length;
              for (const seat of ctx.state.seats) {
                if (seat.ousted) continue;
                if (seat.id === ctx.seat || seat.id === af.actingSeat) continue;
                if (barred(seat.id)) continue;
                options.push(makeOption(spec, card, m, mode, { target: seat.id }));
              }
              if (options.length === before) refuse(ctx, "target");
            }
          } else if (
            mode.effects.some(
              (e) => e.kind === "blockRestriction" && e.who === "chosen",
            )
          ) {
            // "Choose a (younger) vampire; it cannot block this action."
            const eff = mode.effects.find(
              (e) => e.kind === "blockRestriction",
            ) as Extract<EffectPrimitive, { kind: "blockRestriction" }>;
            const before = options.length;
            for (const seat of ctx.state.seats) {
              if (seat.ousted) continue;
              for (const mm of seat.minions) {
                if (mm.kind !== "vampire" || mm.id === m.id) continue;
                if (eff.chosenScope === "younger" && capacityOf(mm) >= capacityOf(m)) {
                  continue;
                }
                // "Choose a locked vampire" (The Sleeping Mind) — the
                // clause only bites on someone who would have to unlock
                // (or wake) to block in the first place.
                if (eff.chosenScope === "locked" && !mm.locked) continue;
                options.push(makeOption(spec, card, m, mode, { target: mm.id }));
              }
            }
            if (options.length === before) refuse(ctx, "target");
          } else if (mode.effects.some((e) => e.kind === "otherMinionPaysBlood")) {
            // "Choose ANOTHER ready <sect> vampire you control; they burn
            // N blood" (Stealth Ritus) — one option per helper who can
            // actually pay. An unaffordable helper is not offered, which
            // is what keeps "or this card has no effect" from being a
            // trap the player can walk into (§3).
            const eff = mode.effects.find(
              (e) => e.kind === "otherMinionPaysBlood",
            ) as Extract<EffectPrimitive, { kind: "otherMinionPaysBlood" }>;
            const before = options.length;
            let helperShort = false;
            for (const mm of getSeat(ctx.state, ctx.seat).minions) {
              if (mm.id === m.id || !isReady(mm)) continue;
              if (eff.sect && mm.sect !== eff.sect) continue;
              if (eff.clan && mm.clan !== eff.clan) continue;
              if (mm.blood < eff.amount) {
                helperShort = true;
                continue;
              }
              options.push(makeOption(spec, card, m, mode, { helper: mm.id }));
            }
            if (options.length === before) {
              if (helperShort) refuse(ctx, "cost", `a helper with ${eff.amount} blood`);
              else refuse(ctx, "target");
            }
          } else if (mode.effects.some((e) => e.kind === "wakeOther")) {
            // "Choose a LOCKED wraith or zombie ally you control. The
            // chosen ally wakes." A woken ally is not unlocked (p. 44), so
            // the target must be locked for the card to do anything.
            const who = (mode.effects.find((e) => e.kind === "wakeOther") as
              Extract<EffectPrimitive, { kind: "wakeOther" }>).who;
            const before = options.length;
            for (const mm of getSeat(ctx.state, ctx.seat).minions) {
              if (!mm.locked) continue;
              if (who === "undeadAlly" && !isUndeadAlly(mm)) continue;
              // "Choose a YOUNGER locked vampire you control" (Fillip) —
              // younger than the vampire playing the card, and never the
              // player itself.
              if (who === "youngerLockedVampire") {
                if (mm.kind !== "vampire" || mm.id === m.id) continue;
                if (capacityOf(mm) >= capacityOf(m)) continue;
              }
              options.push(makeOption(spec, card, m, mode, { target: mm.id }));
            }
            if (options.length === before) refuse(ctx, "target");
          } else if (mode.effects.some((e) => e.kind === "noReactionsFromChosen")) {
            // "Choose a minion" (Unleashing the Bestial Soul) — the same
            // shape as blockRestriction's chosen scope just above, but
            // unqualified: any minion of any Methuselah, including the
            // acting one's own stablemates.
            for (const seat of ctx.state.seats) {
              if (seat.ousted) continue;
              for (const mm of seat.minions) {
                options.push(makeOption(spec, card, m, mode, { target: mm.id }));
              }
            }
          } else if (mode.effects.some((e) => e.kind === "bankStealth")) {
            // "Burn X blood to give the next X actions +1 stealth" — X is
            // chosen now, so one option per affordable X, capped by the
            // spec so a full vampire does not flood the list. X = 0 is
            // offered too: the mode's other clause (+1 stealth on this
            // action) is worth playing on its own.
            const eff = mode.effects.find((e) => e.kind === "bankStealth") as Extract<
              EffectPrimitive,
              { kind: "bankStealth" }
            >;
            const most = Math.min(eff.max, m.blood);
            for (let x = 0; x <= most; x++) {
              options.push(makeOption(spec, card, m, mode, { x: String(x) }));
            }
          } else if (
            mode.effects.some((e) => e.kind === "modifyBleed" && e.xRange !== undefined)
          ) {
            // "+X bleed (limited). X must be 1, 2 or 3" (Monkey Wrench) —
            // X is chosen as the card is played, so one option per legal
            // value with the answer in the option id (§5).
            const eff = mode.effects.find(
              (e) => e.kind === "modifyBleed" && e.xRange !== undefined,
            ) as Extract<EffectPrimitive, { kind: "modifyBleed" }>;
            const r = eff.xRange!;
            for (let x = r.min; x <= r.max; x++) {
              options.push(makeOption(spec, card, m, mode, { x: String(x) }));
            }
          } else {
            options.push(makeOption(spec, card, m, mode, {}));
          }
        }
      }
      return options;
    },

    resolve(play, ops) {
      const mode = modeOf(spec, play.mode, play.params["variant"]);
      // Record the superior play before its effects run, so the limit
      // holds even if an effect below throws the impulse elsewhere.
      if (
        (spec.usable.includes("oncePerTurnAtSuperior") ||
          (mode.usable?.includes("oncePerTurnAtSuperior") ?? false)) &&
        play.mode === "superior"
      ) {
        ops.recordSuperiorPlay(play.seat, spec.name);
      }
      // Referendum interference — like the vote grant below, these resolve
      // during polling, where there is NO action frame (the referendum is
      // pushed after the action pops), so they cannot fall through to the
      // main effect switch. docs/abstain-gate-design.md
      if (
        mode.effects.some(
          (e) =>
            e.kind === "forceAbstain" ||
            e.kind === "cancelReferendum" ||
            e.kind === "burnPoolVotedAgainst" ||
            e.kind === "burnCallerOnFail" ||
            e.kind === "payVotedForOnly" ||
            e.kind === "autoPassNextOnPass" ||
            e.kind === "bloodForVotes" ||
            e.kind === "taxVotesAgainst" ||
            e.kind === "burnCallerAfterEffects" ||
            e.kind === "burnPoolVotedForOnPass" ||
            e.kind === "mirrorPoolLossToCaller" ||
            e.kind === "attachFromAshHeapOnPass",
        )
      ) {
        for (const e of mode.effects) {
          if (e.kind === "forceAbstain") {
            // "Force X vampires to abstain" (Kindred Coercion) — chosen as
            // played; any that left play since are skipped, not failed.
            const many = play.params["targets"];
            if (many !== undefined) {
              const ids = many.split(",").filter((id) => findMinion(ops.state, id) !== null);
              if (e.changeInstead) {
                // "…you may change the votes … instead": what happens to each
                // target is asked of the player, one question per target.
                // Choice frames are a stack, so they are raised in REVERSE
                // to be asked in the order chosen.
                for (const id of [...ids].reverse()) {
                  ops.raiseChoice({
                    seat: play.seat,
                    cardName: spec.name,
                    cardId: play.card.id,
                    key: "coerce",
                    params: { target: id },
                  });
                }
              } else {
                for (const id of ids) ops.forceAbstain(id);
              }
              continue;
            }
            const target = play.params["target"];
            if (!target) throw new Error(`${spec.name} played without a target`);
            // Lock and blood burn BEFORE the abstention, so the log reads
            // in the order the card does.
            if (e.lockTarget) ops.emit({ type: "MinionLocked", minion: target });
            // "LOCK THIS REACTING VAMPIRE to force…" — the player's own
            // cost, and it is paid whether or not the abstention lands.
            if (e.lockSelf && play.minion) {
              ops.emit({ type: "MinionLocked", minion: play.minion });
            }
            if (e.burnTargetBlood) {
              ops.emit({ type: "BloodBurned", minion: target, amount: e.burnTargetBlood });
            }
            ops.forceAbstain(target);
            // "…lock that vampire at the end of the action if the
            // referendum passes" (Under the Skin superior).
            if (e.lockOnPass) ops.addPostTally({ kind: "lockOnPass", minion: target });
          } else if (e.kind === "cancelReferendum") {
            // The bar and the caller are read BEFORE the cancel, which
            // drops the frame they live on (Delaying Tactics).
            if (e.barRepeat) ops.barRepeatAction(e.barRepeat);
            const rf0 = ops.state.frames.find((f) => f.kind === "referendum");
            const caller = rf0?.kind === "referendum" ? rf0.callingMinion : null;
            ops.cancelReferendum();
            if (e.unlockCaller && caller) {
              ops.emit({ type: "MinionUnlocked", minion: caller });
            }
          } else if (e.kind === "bloodForVotes") {
            const rf1 = ops.state.frames.find((f) => f.kind === "referendum");
            if (rf1?.kind === "referendum") {
              (rf1.bloodVoteOffers ??= []).push({
                ...(e.minCapacity !== undefined ? { minCapacity: e.minCapacity } : {}),
                ...(e.sect !== undefined ? { sect: e.sect } : {}),
                votesPerBlood: e.votesPerBlood,
                ...(e.bigCapacity !== undefined ? { bigCapacity: e.bigCapacity } : {}),
                ...(e.bigVotesPerBlood !== undefined
                  ? { bigVotesPerBlood: e.bigVotesPerBlood }
                  : {}),
                ...(e.maxBloodPerMinion !== undefined
                  ? { maxBloodPerMinion: e.maxBloodPerMinion }
                  : {}),
              });
            }
          } else if (e.kind === "taxVotesAgainst") {
            const rf2 = ops.state.frames.find((f) => f.kind === "referendum");
            if (rf2?.kind === "referendum") {
              rf2.againstBloodTaxAtTally = (rf2.againstBloodTaxAtTally ?? 0) + e.blood;
            }
          } else if (e.kind === "burnPoolVotedAgainst") {
            ops.addPostTally({ kind: "burnPoolVotedAgainst", amount: e.amount });
          } else if (e.kind === "burnCallerOnFail") {
            ops.addPostTally({
              kind: "burnCallerOnFail",
              base: e.base,
              perMargin: e.perMargin,
            });
          } else if (e.kind === "gainPool") {
            // "GAIN 1 POOL. Any other Methuselah who…" (Bribes) — a
            // polling-step card may carry an ordinary effect alongside
            // its rider, and this branch returns, so the ordinary one has
            // to be handled here or it is silently skipped.
            ops.emit({ type: "PoolGained", seat: play.seat, amount: e.amount });
          } else if (e.kind === "payVotedForOnly") {
            ops.addPostTally({
              kind: "payVotedForOnly",
              amount: e.amount,
              seat: play.seat,
            });
          } else if (e.kind === "autoPassNextOnPass") {
            ops.addPostTally({
              kind: "autoPassNextOnPass",
              seat: play.seat,
              ...(e.thisTurnOnly ? { thisTurnOnly: true } : {}),
            });
          } else if (e.kind === "burnPoolVotedForOnPass") {
            // At the TALLY, before the effects (Treachery superior).
            ops.addPostTally({ kind: "burnVotedForOnPass", amount: e.amount });
          } else if (e.kind === "burnCallerAfterEffects") {
            // AFTER the effects, choices and all (Treachery).
            // docs/referendum-outcomes-design.md §4.1
            ops.addAfterEffect({ kind: "burnCallerPool", amount: e.amount });
          } else if (e.kind === "mirrorPoolLossToCaller") {
            // "…causes YOU to lose pool" — the player of the card.
            ops.addAfterEffect({ kind: "mirrorPoolLoss", seat: play.seat });
          } else if (e.kind === "attachFromAshHeapOnPass") {
            // The card is in the ash heap by the time the referendum
            // passes, and has no effect if it has left [ANK 20220805] —
            // which the rider checks when it runs, not now.
            if (play.minion === null) throw new Error(`${spec.name}: needs its acting vampire`);
            ops.addAfterEffect({
              kind: "attachFromAshHeap",
              seat: play.seat,
              cardId: play.card.id,
              name: spec.name,
              minion: play.minion,
              statics: e.statics,
              counters: e.counters,
            });
          }
        }
        return;
      }
      // Polling-step vote grant — no action underway. "THIS vampire gets +2
      // votes": the playing vampire's, cast with its group [p. 47].
      // docs/vampire-votes-design.md §4.1
      if (mode.effects.some((e) => e.kind === "modifyVotes")) {
        if (play.minion === null) throw new Error(`${spec.name}: a vote grant needs its vampire`);
        for (const e of mode.effects) {
          if (e.kind === "modifyVotes") {
            ops.grantVotes({ minion: play.minion }, e.amount, e.direction ?? "any");
          }
        }
        return;
      }
      // A card played by hand in the polling step (§9.4 gap 1): its window
      // has no action to touch, and its votes tool grants to the vampire
      // that played it — "This vampire gets +N votes" — as `modifyVotes`
      // does just above.
      if (mode.effects.some((e) => e.kind === "handWindow" && e.polling)) {
        raiseHandWindow(ops, {
          seat: play.seat,
          cardName: spec.name,
          cardId: play.card.id,
          ...(play.minion !== null ? { voter: play.minion } : {}),
        });
        return;
      }
      // Polling-step "vampires who do not follow the Path of X get −1
      // vote" — a modifier on EVERY vampire, not a grant to the player.
      if (mode.effects.some((e) => e.kind === "modifyAllVotes")) {
        for (const e of mode.effects) {
          if (e.kind === "modifyAllVotes") {
            ops.modifyAllReferendumVotes(
              e.amount,
              e.exceptPath === undefined ? undefined : e.exceptPath,
            );
          }
        }
        return;
      }
      // Polling-step "non-<sect> vampires cannot cast votes" restriction.
      if (mode.effects.some((e) => e.kind === "restrictVotes")) {
        for (const e of mode.effects) {
          if (e.kind === "restrictVotes") ops.restrictReferendumVotes(e.sect);
        }
        return;
      }
      // The after-referendum payouts resolve with NO action frame at all —
      // a political action pops before its referendum is pushed
      // (docs/referendum-margin-design.md §2).
      if (
        mode.usable?.includes("afterReferendumPassed") ||
        mode.usable?.includes("whenReferendumFails")
      ) {
        for (const e of mode.effects) applyReferendumPayout(e, play, ops);
        return;
      }
      const af = ops.action();
      if (!af) throw new Error(`${spec.name} resolved outside an action`);
      for (const e of mode.effects) {
        switch (e.kind) {
          case "handWindow": {
            // A modifier or reaction played by hand: its effect is due as it
            // resolves, and its PLAYER applies it — the acting Methuselah for
            // a modifier, the reacting one for a reaction
            // (docs/hand-play-design.md §2). The action is live, so the
            // stealth, intercept and bleed tools can reach it. Played in an
            // as-played window, its own play is popped and the card being
            // played is the top frame: the window names it, so the cancel
            // tool reaches that card and no other (§9.4 gap 4).
            const top = ops.state.frames.at(-1);
            const pending = e.asPlayed && top?.kind === "cardPlay" && !top.canceled ? top.card.id : undefined;
            raiseHandWindow(ops, {
              seat: play.seat,
              cardName: spec.name,
              cardId: play.card.id,
              actionId: af.actionId,
              ...(pending !== undefined ? { pending } : {}),
              actor: play.minion,
              ...(e.damage ? { damage: e.damage } : {}),
              ...(e.skipUnlock ? { skipUnlock: true } : {}),
            });
            break;
          }
          case "cancelBlockCombat": {
            const cf2 = ops.state.frames.find((f) => f.kind === "combat");
            const blocker =
              cf2?.kind === "combat" ? findMinion(ops.state, cf2.opposing) : null;
            if (e.outcome === "ambush") {
              // "Combat does not occur … this ally enters combat with the
              // blocking minion." The card leaves the cancelled combat
              // and starts its own.
              ops.cancelCombat("actionBlocked");
              const ally = ops.putAllyFromCardInPlay(play, "basic");
              if (ally && blocker) ops.queueCombat(ally, blocker.id);
              break;
            }
            // "…and no vampires of that clan may block the acting
            // vampire for the remainder of the turn" — read BEFORE the
            // cancel, while the blocker is still the one we know about.
            if (e.barBlockerClanThisTurn && blocker?.clan && play.minion) {
              ops.barClanFromBlocking(play.minion, blocker.clan);
            }
            // "UNLOCK the blocking minion" (Horrific Countenance) — read here
            // for the same reason as the clause above: after the cancel there
            // is no combat frame left to ask who was blocking.
            // docs/avoiding-the-block-design.md §4
            if (e.unlockBlocker && blocker) {
              ops.emit({ type: "MinionUnlocked", minion: blocker.id });
            }
            ops.cancelCombat("continueAction");
            // "…and it is now unblockable" — AFTER the cancel, because the
            // action frame is what carries the restriction and the cancel is
            // what hands the action back. §4
            if (e.thenUnblockable) ops.restrictBlocking("all");
            break;
          }
          case "modifyBleed":
            ops.emit({
              type: "BleedAmountModified",
              actionId: af.actionId,
              delta:
                // "…by 1 for each point of stealth the acting minion has
                // WHEN THIS CARD IS PLAYED" (Keep it Simple) — read now,
                // once. `currentStealth` is the same fold the block
                // machinery reads, so a modifier already played counts
                // and one played later does not.
                (e.perActingStealth
                  ? -currentStealth(ops.state, af.actionId)
                  : e.xRange
                    ? Number(play.params["x"] ?? "0")
                    : e.amount) + conditionalExtra(e.bonus, play, af, ops),
              source: spec.name,
              limited: e.limited,
            });
            break;
          case "takeEdge":
            ops.takeEdge(play.seat);
            break;
          case "burnEdgeForBleed":
            // "BURN THE EDGE to get +1 bleed that does not count against
            // the limit." The burn first: it is the price, and the option
            // gate has already established this seat holds it.
            ops.burnEdge(play.seat);
            ops.emit({
              type: "BleedAmountModified",
              actionId: af.actionId,
              delta: e.amount,
              source: spec.name,
              // "…that DOES NOT COUNT AGAINST THE LIMIT" — so an ordinary
              // limited modifier can still be played before or after
              // [LSJ 20100218] [RTR 20180511-2].
              limited: false,
            });
            // "You cannot gain the Edge this action. If you would get the
            // Edge, it is burned instead" — without this, p. 21 hands the
            // token straight back on the successful bleed this card was
            // played to swell.
            ops.suppressEdgeGainThisAction();
            break;
          case "modifyStealth":
            ops.emit({
              type: "StealthModified",
              actionId: af.actionId,
              delta: e.amount,
              source: spec.name,
            });
            break;
          case "coinFlipUnblockable": {
            // "Flip a coin" — through the seeded RNG, never `Math.random`, so
            // the same command log replays the same way (principle 2). The
            // engine's own op is the only channel a card has to randomness.
            // docs/avoiding-the-block-design.md §3
            const heads = ops.randomIndex(2) === 0;
            if (heads) {
              ops.restrictBlocking("all");
            } else if (play.minion && e.tailsDamage > 0) {
              // "Unpreventable ENVIRONMENTAL damage": nobody's damage, so no
              // prevention window and no reaction reads it.
              ops.applyEnvironmentalDamage(play.minion, e.tailsDamage, false);
            }
            break;
          }
          case "modifyIntercept": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.emit({
              type: "InterceptModified",
              actionId: af.actionId,
              minion: play.minion,
              delta: e.amount + conditionalExtra(e.bonus, play, af, ops),
              source: spec.name,
            });
            break;
          }
          case "wake": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.emit({ type: "MinionWoke", minion: play.minion });
            break;
          }
          case "wakeOther": {
            const target = play.params["target"];
            if (!target) throw new Error(`${spec.name}: no wake target`);
            ops.emit({ type: "MinionWoke", minion: target });
            break;
          }
          case "noLockForBlocking": {
            // "This vampire doesn't lock for successfully blocking." The
            // lock has already happened — p. 27's two consequences are
            // simultaneous and this card is played after them — so the
            // card is an UNDO, not a suppression.
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.emit({ type: "MinionUnlocked", minion: play.minion });
            break;
          }
          case "unlockAfterResolution": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.addAfterResolutionUnlock({
              payer: play.minion,
              target: e.target === "self" ? play.minion : af.acting,
              blood: e.blood,
              ...(e.ifSuccessful ? { ifSuccessful: true } : {}),
              cardName: spec.name,
              cardId: play.card.id,
            });
            break;
          }
          case "blockerCombatRider": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            const riders: Parameters<EngineOps["grantBlockerCombatRider"]>[1] = {};
            if (e.maneuver) riders.maneuver = e.maneuver;
            if (e.press) riders.press = e.press;
            if (e.noStrikeFirstRound) riders.noStrikeFirstRound = true;
            if (e.prevent) riders.prevent = e.prevent;
            if (e.noEquipment) riders.noEquipment = true;
            if (e.unlockForBlood) riders.unlockForBlood = e.unlockForBlood;
            if (e.combatEndsStrike) riders.combatEndsStrike = true;
            ops.grantBlockerCombatRider(play.minion, riders);
            break;
          }
          case "reactAfterBlockCombat": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.reactAfterBlockCombat(play.minion, e.press);
            break;
          }
          case "unlockAndAttemptBlock": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            const opts: {
              interceptBonus?: number;
              bloodCost?: number;
              noBlockPenalty?: { kind: "lock" } | { kind: "attach"; cardId: string; cardName: string };
            } = {};
            if (e.interceptBonus) opts.interceptBonus = e.interceptBonus;
            if (e.bloodCost) opts.bloodCost = e.bloodCost;
            if (e.penaltyIfNoBlock === "lock") opts.noBlockPenalty = { kind: "lock" };
            else if (e.penaltyIfNoBlock === "attach") {
              opts.noBlockPenalty = { kind: "attach", cardId: play.card.id, cardName: spec.name };
            }
            ops.unlockAndAttemptBlock(play.minion, opts);
            break;
          }
          case "unlockMinion": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            // "This vampire burns 1 blood to unlock" (Deep Ecology).
            if (e.bloodCost) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            ops.unlockReactingMinion(play.minion);
            break;
          }
          case "setBleedZero": {
            // "…to 0. (The acting minion can still increase the bleed
            // amount.)" — `currentBleed` is a fold, so subtracting the
            // current total IS the reduction and later modifiers still
            // add on top (docs/bleed-answers-design.md §3).
            const bleed = currentBleed(ops.state, af);
            if (bleed > 0) {
              ops.emit({
                type: "BleedAmountModified",
                actionId: af.actionId,
                delta: -bleed,
                limited: false,
                source: spec.name,
              });
            }
            // "LOCK this vampire to reduce a bleed…" — the price, paid
            // whether or not there was anything left to reduce.
            if (e.lockSelf && play.minion) {
              ops.emit({ type: "MinionLocked", minion: play.minion });
            }
            break;
          }
          case "grantBurnForIntercept": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.grantBurnForIntercept(play.minion);
            break;
          }
          case "attachToActorOnBlock": {
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.attachToActorOnBlock(play.minion, play.card.id, spec.name, play.seat);
            break;
          }
          case "burnIfNotBlocking":
            ops.registerNotBlockPenalty(play, e.amount);
            break;
          case "redirectBleed": {
            // "…to your predator's predator" (My Enemy's Enemy) vs a chosen
            // Methuselah (Deflection).
            const to = e.toPredatorsPredator
              ? predatorOf(ops.state, predatorOf(ops.state, play.seat))
              : play.params["target"];
            if (!to) throw new Error(`${spec.name} played without a target`);
            ops.emit({
              type: "TargetChanged",
              actionId: af.actionId,
              from: play.seat,
              to,
            });
            if (e.lockSelf && play.minion) {
              // Locking the reacting vampire is a no-op if they were
              // already locked under a wake (ruling p. 48).
              ops.emit({ type: "MinionLocked", minion: play.minion });
            }
            break;
          }
          case "blockRestriction": {
            if (e.who === "chosen") {
              const to = play.params["target"];
              if (!to) throw new Error(`${spec.name} played without a target`);
              ops.restrictBlocking("chosen", to);
            } else {
              ops.restrictBlocking(e.who);
            }
            break;
          }
          case "playCostMod":
            ops.addPlayCostMod(e.mod);
            break;
          case "delayReplaceFor":
            ops.delayReplaceFor(e.cardTypes);
            break;
          case "noReactionsFromChosen": {
            const who = play.params["target"];
            if (!who) throw new Error(`${spec.name} played without a target`);
            ops.barReactionsFrom(who);
            break;
          }
          case "blockerCombatCostMod":
            if (play.minion) ops.grantBlockerCombatRider(play.minion, { playCostMod: e.mod });
            break;
          case "corruptFailBlock":
            ops.corruptFailBlock(play.seat);
            break;
          case "grantInterceptPenaltyBurn":
            if (play.minion) ops.grantInterceptPenaltyBurn(play.minion, spec.name);
            break;
          case "failBlockAttempt": {
            // "Burn 1 blood to have that attempt fail" (Stygian Shroud).
            if (e.bloodCost !== undefined && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            ops.failBlockAttempt(e.barBlockersSeat === true);
            break;
          }
          case "failAction":
            // "Instead, the bleed … is unsuccessful" (Spying Mission).
            // Runs after any attach clause on the same mode, which is why
            // the effect order in the spec matters: the attach reads
            // `af.target` and this does not touch it.
            ops.failAction();
            break;
          case "actorToTorpor": {
            // "…and the acting vampire goes to torpor" (Mistaken Identity),
            // after the action has failed.
            const af = ops.action();
            if (af) ops.sendToTorpor(af.acting);
            break;
          }
          case "actorBurnsBloodOrLife": {
            // "…and the acting minion burns 1 blood or life" (Voice of
            // Madness superior). Listed before `endAction`, so the frame
            // still names the actor; an actor with nothing left burns
            // nothing.
            const af = ops.action();
            const actor = af ? findMinion(ops.state, af.acting) : null;
            const n = actor ? Math.min(e.amount, actor.blood) : 0;
            if (actor && n > 0) ops.emit({ type: "BloodBurned", minion: actor.id, amount: n });
            break;
          }
          case "continueAsUnblocked":
            // "This vampire burns 1 blood to continue the action as if
            // unblocked" (Go-getter superior). The blood is the cost of
            // the effect and is paid here; the continuation itself happens
            // when the after-resolution window closes.
            if (e.bloodCost > 0 && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: e.bloodCost });
            }
            ops.continueActionAsUnblocked();
            break;
          case "endAction": {
            // The bar goes on FIRST, while the action frame is still
            // there to read its key from (docs/end-action-design.md §4).
            if (e.barRepeat) ops.barRepeatAction(e.barRepeat);
            ops.endAction({
              ...(e.unlockActor ? { unlockActor: true } : {}),
              ...(e.lockBlocker ? { lockBlocker: true } : {}),
            });
            break;
          }
          case "lockFailedBlockers":
            ops.lockFailedBlockers();
            break;
          case "setStealthZero": {
            // "Reduce the acting minion's stealth to 0. (The acting minion
            // can still increase their stealth.)" — `currentStealth` is a
            // fold over the log, so subtracting the current total IS the
            // reduction, and anything played afterwards still adds on top,
            // which is what the parenthetical asks for.
            // docs/blocker-riders-design.md §4
            const cur = currentStealth(ops.state, af.actionId);
            if (cur !== 0) {
              ops.emit({
                type: "StealthModified",
                actionId: af.actionId,
                delta: -cur,
                source: spec.name,
              });
            }
            break;
          }
          case "actionGainBlood":
          case "actionGainPool": {
            // "This vampire gains 1 blood and you gain 1 pool" (Spoils of
            // War) — the ACTION-MODIFIER path. The identical cases in
            // `applySuccessEffects` belong to action CARDS and never run
            // for a modifier, which is exactly the "one question asked in
            // two places" shape: both switches now answer it.
            const afm = ops.action();
            if (!afm) break;
            if (e.kind === "actionGainPool") {
              ops.emit({ type: "PoolGained", seat: afm.actingSeat, amount: e.amount });
              break;
            }
            // TOTAL: the actor can have left play since the action began.
            if (findMinion(ops.state, afm.acting)) {
              ops.emit({ type: "BloodGained", minion: afm.acting, amount: e.amount });
            }
            break;
          }
          case "unlockActor": {
            // "Unlock this vampire" (Freak Drive) — in the after-resolution
            // window, where the actor may be in torpor (p. 48). Unlocking a
            // torpid vampire is legal and simply leaves them in torpor.
            const af2 = ops.action();
            const actor = af2 ? findMinion(ops.state, af2.acting) : null;
            if (actor?.locked) ops.emit({ type: "MinionUnlocked", minion: actor.id });
            break;
          }
          case "unlockActorAtEndOfTurn": {
            // "Unlock this vampire AT THE END OF THE TURN" (Zephyr basic) — the
            // same payoff one clock later, so the vampire stays locked for the
            // rest of this turn. Owed on the turn frame and paid at its end.
            // docs/reading-the-outcome-design.md §4
            const afZ = ops.action();
            if (afZ) ops.oweUnlockAtEndOfTurn(afZ.acting);
            break;
          }
          case "burnActingSeatPool": {
            // "Your predator burns N pool" — the acting seat of the bleed being
            // answered. The card's `predatorBleedingYou` gate has already
            // established that seat IS the predator, so reading it off the
            // frame cannot disagree with a second ring walk. §2
            const afP = ops.action();
            if (afP) ops.emit({ type: "PoolBurned", seat: afP.actingSeat, amount: e.amount });
            break;
          }
          case "removeTopOfTargetCrypt": {
            // "Remove the top card of THAT METHUSELAH's crypt from the game" —
            // the seat the bleed was aimed at, not the card's own player. The
            // option is gated on that crypt being non-empty
            // [RTR 20000501], so there is nothing to check here. §3
            const afC = ops.action();
            if (afC?.target) ops.removeTopOfCryptFromGame(afC.target);
            break;
          }
          case "afterResolutionAttach": {
            const af3 = ops.action();
            if (!af3 || !play.minion) break;
            if (e.onActor) {
              // "Put this card on the ACTING minion" (Vendetta): on another
              // Methuselah's minion, still answering to the player who
              // played it (p. 16) — `attachInCombat`'s shape. An actor
              // that has left play has nothing to carry it.
              const bearer = findMinion(ops.state, af3.acting);
              if (!bearer) break;
              ops.putPermanentInPlay({
                card: play.card,
                seat: bearer.controller,
                attachTo: bearer.id,
                statics: e.statics ?? {},
                tags: [spec.name, ...e.tags],
                controller: play.seat,
              });
              break;
            }
            ops.putPermanentInPlay({
              card: play.card,
              seat: play.seat,
              attachTo: play.minion,
              statics: e.statics ?? {},
              tags: [spec.name, ...e.tags],
              // "…directed at the SAME Methuselah" (Shadow Cast): the seat
              // is fixed now, from the action that placed the card.
              ...(e.recordTarget && af3.target ? { againstSeat: af3.target } : {}),
            });
            break;
          }
          case "bankStealth": {
            const x = Number(play.params["x"] ?? "0");
            if (x > 0 && play.minion) {
              ops.emit({ type: "BloodBurned", minion: play.minion, amount: x });
              ops.grantStealthCharges(play.seat, x);
            }
            break;
          }
          case "interposeOnBlocker":
            // The blocker is read inside the op: resolve() has no
            // PlayContext, and the engine is where the block-attempt frame
            // lives anyway.
            if (play.minion) ops.interposeOnBlocker(play.minion, e.combat);
            break;
          case "modifyBlockerIntercept":
            ops.modifyBlockerIntercept(e.amount, spec.name);
            break;
          case "blockCost": {
            const cost: {
              amount: number;
              payWith: "blood" | "bloodOrLife";
              exemptDiscipline?: string;
              kinds?: Array<"vampire" | "ally">;
            } = { amount: e.amount, payWith: e.payWith };
            if (e.exemptDiscipline) cost.exemptDiscipline = e.exemptDiscipline;
            if (e.kinds) cost.kinds = e.kinds;
            ops.imposeBlockCost(cost, spec.name);
            break;
          }
          case "modifyAllIntercept":
            ops.modifyAllIntercept(e.amount, spec.name, e.appliesTo, e.exemptDisciplines);
            break;
          case "modifyFilteredIntercept":
            // "Allies AND younger vampires" — a UNION of two sets, and
            // "younger" is relative to the ACTING minion
            // (docs/opposing-statics-design.md §1).
            ops.modifyFilteredIntercept(e.amount, spec.name, {
              ...(e.kinds ? { kinds: e.kinds } : {}),
              ...(e.younger ? { younger: true } : {}),
              ...(e.sects ? { sects: e.sects } : {}),
              // "…younger than this MODIFYING Ravnos" (§2).
              ...(e.youngerThanPlayer && play.minion ? { youngerThan: play.minion } : {}),
            });
            break;
          case "otherMinionPaysBlood": {
            // "The chosen vampire burns N blood, OR THIS CARD HAS NO
            // EFFECT" (§3). The helper is chosen at play time and rides in
            // the option id; the option was only offered while they could
            // afford it, so the "no effect" branch is unreachable by
            // construction rather than by a check here — except that the
            // helper can have left play in between, which is the total
            // read below.
            const helper = play.params["helper"];
            const m = helper ? findMinion(ops.state, helper) : null;
            if (!m || m.blood < e.amount) break;
            ops.emit({ type: "BloodBurned", minion: m.id, amount: e.amount });
            if (e.thenStealth) {
              ops.emit({
                type: "StealthModified",
                actionId: af.actionId,
                delta: e.thenStealth,
                source: spec.name,
              });
            }
            break;
          }
          case "actorCombatRider": {
            const riders: {
              prevent?: number;
              strength?: number;
              maneuver?: number;
              maneuverFirstRound?: number;
              press?: number;
              handStrikesAggravated?: boolean;
              combatAggravated?: boolean;
              noEquipment?: boolean;
            } = {};
            if (e.prevent) riders.prevent = e.prevent;
            if (e.strength) riders.strength = e.strength;
            if (e.maneuver) riders.maneuver = e.maneuver;
            if (e.maneuverFirstRound) riders.maneuverFirstRound = e.maneuverFirstRound;
            if (e.press) riders.press = e.press;
            if (e.handStrikesAggravated) riders.handStrikesAggravated = true;
            if (e.noEquipment) riders.noEquipment = true;
            if (e.combatAggravated) riders.combatAggravated = true;
            ops.grantActorCombatRider(riders);
            break;
          }
          case "offerBlockerCancel":
            ops.offerBlockerCancel();
            break;
          case "preventUnlockDuringAction":
            ops.preventUnlockDuringAction();
            break;
          case "selfDamageAfterAction":
            if (!play.minion) throw new Error(`${spec.name}: no playing minion`);
            ops.damageAfterAction(play.minion, e.amount, e.aggravated);
            break;
          case "unlockViaCorruption":
            if (play.minion) ops.registerCorruptionUnlock(play.minion, play.seat);
            break;
          default:
            break;
        }
      }
    },
  };
  // (`delayedReplace` is wired centrally in compileSpec — see there.)
  return handler;
}

// ---------------------------------------------------------------------------
// Master cards (one-shots; permanents arrive with the cards-in-play model)
// ---------------------------------------------------------------------------

/** Does this seat already control a copy of the named card in play? A
 *  Methuselah cannot voluntarily contest with themself (p. 17). */
export function seatControlsCopy(
  state: GameState,
  seatId: string,
  name: string,
): boolean {
  const seat = getSeat(state, seatId);
  return (
    seat.permanents.some((p) => p.card.name === name) ||
    seat.minions.some((m) => m.attached.some((p) => p.card.name === name))
  );
}

/** Ready minions a `permanent.attach` master may be put on
 *  (docs/granted-rush-design.md §5), from the playing seat's point of
 *  view. */
export function attachTargets(
  state: GameState,
  seatId: SeatId,
  spec: CardSpec,
): MinionState[] {
  const a = spec.permanent?.attach;
  if (!a) return [];
  const seats =
    a.scope === "own"
      ? [getSeat(state, seatId)]
      : a.scope === "prey"
        ? [getSeat(state, preyOf(state, seatId))]
        : state.seats.filter((s) => !s.ousted);
  const out: MinionState[] = [];
  for (const s of seats) {
    if (s.ousted) continue;
    for (const m of s.minions) {
      // "Ready" only where the card prints it (owner ruling 2026-12-02):
      // p. 34 bars a vampire in torpor from acting, not from having a card
      // put on it. docs/tremere-antitribu-design.md §6.7
      if (a.readyOnly === true && !isReady(m)) continue;
      if (a.kind !== undefined && m.kind !== a.kind) continue;
      // "…a vampire who has committed diablerie since your last turn"
      // (Rogue), asked of the seat playing the card.
      if (a.diablerizedSinceYourLastTurn && !committedDiablerieSinceLastTurn(state, m, seatId)) {
        continue;
      }
      if (a.clan !== undefined && m.clan !== a.clan) continue;
      if (a.sect !== undefined && m.sect !== a.sect) continue;
      // "…on a ready vampire who follows the Path of <x>" (Terrifying
      // Visage) — a printed crypt trait, like the two filters above it.
      if (a.path !== undefined && m.path !== a.path) continue;
      if (a.minCapacity !== undefined && capacityOf(m) < a.minCapacity) continue;
      // "…on a Black Hand vampire" (Dominion): the trait is an attached
      // `blackHand` tag, the same one `notBlackHand` reads.
      if (a.blackHand && !m.attached.some((p) => p.tags.includes("blackHand"))) continue;
      // "…on a Laibon OR on a vampire with Protean" (Abombwe): one match
      // among the alternatives is enough.
      if (
        a.anyOf !== undefined &&
        !a.anyOf.some(
          (alt) =>
            (alt.sect === undefined || m.sect === alt.sect) &&
            (alt.clan === undefined || m.clan === alt.clan) &&
            (alt.discipline === undefined || disciplinesOf(m)[alt.discipline] !== undefined),
        )
      ) {
        continue;
      }
      // "Cannot be put on a vampire with superior Celerity [CEL]" — the
      // Discipline master cards, which raise a level and so have nothing
      // left to give once the vampire is already at superior.
      if (
        a.notSuperiorDiscipline !== undefined &&
        disciplinesOf(m)[a.notSuperiorDiscipline] === "superior"
      ) {
        continue;
      }
      // "A vampire can have only one archetype."
      const key = spec.permanent?.exclusiveKey;
      if (key !== undefined && m.attached.some((p) => p.tags.includes(key))) continue;
      out.push(m);
    }
  }
  return out;
}

/**
 * An EVENT card (docs/events-design.md). p. 37: put into play with a
 * DISCARD phase action, no more than one per phase, and each event only
 * once each game.
 *
 * Everything after that is a master card's life — it goes into play, it
 * is controlled by whoever played it, its text is a static or a hook —
 * so this is the master compiler with a different window and two extra
 * gates, rather than a second way to put a card into play.
 */
/** Every Gehenna event in play, anywhere on the table. The keyword is a
 *  printed tag, so the count is a tag count — and it includes the asking
 *  card, which is why the cards that gate on it say "other".
 *  docs/gehenna-events-design.md §1 */
function gehennaEventsInPlay(state: GameState): PermanentInPlay[] {
  return state.seats.flatMap((s) => s.permanents).filter((p) => p.tags.includes("gehenna"));
}

/** The ready vampires one seat controls — the region a "chooses a ready
 *  vampire" clause reads. docs/gehenna-unlock-design.md §3 */
/** The LIBRARY cards in a seat's ash heap — a burned vampire is a crypt
 *  card and is never offered (Reinforcements). */
function ashLibraryCards(state: GameState, seat: SeatId): CardInstance[] {
  return (getSeat(state, seat).ashHeap ?? []).filter((c) => !c.crypt);
}

function readyVampiresOf(state: GameState, seat: SeatId): MinionState[] {
  return getSeat(state, seat).minions.filter((m) => m.kind === "vampire" && isReady(m));
}

/** "If that Methuselah controls N or more vampires of the SAME CLAN, they
 *  burn one of THOSE vampires" — the legal targets are the members of the
 *  clans that reached N, not every vampire they control, and a clanless
 *  vampire is in no such group. docs/gehenna-unlock-design.md §4 */
function sameClanBurnTargets(state: GameState, seat: SeatId, n: number): MinionState[] {
  const vamps = getSeat(state, seat).minions.filter((m) => m.kind === "vampire");
  const counts = new Map<string, number>();
  for (const m of vamps) if (m.clan) counts.set(m.clan, (counts.get(m.clan) ?? 0) + 1);
  return vamps.filter((m) => !!m.clan && (counts.get(m.clan) ?? 0) >= n);
}

/**
 * THE FOUR RULES EVERY AMMO CARD PRINTS, in one place, so a sixth ammo
 * card cannot ship having forgotten one:
 *
 *  1. it goes on a gun THIS minion just declared a strike with — "before
 *     resolution of A GUN'S STRIKE";
 *  2. never an opponent's weapon [LSJ 20020425], which falls out of (1)
 *     because `m` is this seat's own combatant;
 *  3. "no more than one ammo card can be used on a gun each combat";
 *  4. Glaser's "not the first time the gun is used".
 *
 * It USED to live inside the hand enumerator, and its own comment claimed
 * "one place" — true only while every caller came from a hand. Magazine
 * reaches this window holding an ammo card that was never in one, so the
 * rules had to become a question about a (gun, load) pair rather than a
 * step in enumerating cards. docs/before-range-attachments-design.md §4
 */
function ammoTargetGun(
  cf: CombatFrame,
  side: "acting" | "opposing",
  m: MinionState,
  minGunUses: number | undefined,
): CardInstanceId | null {
  const strike = cf.strikes[side];
  const gun = strike?.weaponCard;
  if (!gun || strike.source !== "weapon") return null;
  // A weapon is a gun only if the card in play says so; the strike alone
  // cannot tell a gun from a sword.
  const entry = m.attached.find((p) => p.card.id === gun);
  if (!entry || !entry.tags.includes("gun")) return null;
  // "AMMO CARDS CANNOT BE USED WITH THIS GUN" (Zip Gun) — a tag, for the
  // same reason "gun" is one: this is the combat layer asking a card in
  // play what it is, with no handler and no spec in hand.
  if (entry.tags.includes("noAmmo")) return null;
  if (cf.ammo[gun]) return null;
  if ((cf.gunUses[gun] ?? 0) < (minGunUses ?? 1)) return null;
  return gun;
}

function compileEventCard(spec: CardSpec): CardHandler {
  const master = compileMasterCard(spec);
  return {
    ...master,
    isMasterCard: false,
    isEventCard: true,
    options(card, ctx) {
      if (ctx.window !== "turn.discard") return refuseAll(ctx, "window");
      const tf = ctx.state.frames.find((f) => f.kind === "turn");
      if (tf?.kind !== "turn" || (tf.discardActionsLeft ?? 1) <= 0) {
        return refuseAll(ctx, "limit", "no discard action left");
      }
      // "Each event card may only be played once each game" — by NAME,
      // and it stays barred after the card leaves play.
      if ((ctx.state.eventsPlayed ?? []).includes(spec.name)) {
        return refuseAll(ctx, "limit", "once per game");
      }
      // "Requires N or more OTHER Gehenna events in play" — "other" means
      // this card is not in play yet, so every one counted is another.
      // A PLAY-TIME gate only [PIB 20121031]: nothing re-checks it later.
      const needed = spec.requiresOtherGehennaEvents ?? 0;
      // "…controlled by OTHER Methuselahs" narrows the same count to the
      // play areas that are not the player's own. An event sits in a SEAT
      // play area, so "controlled by" is which seat holds it.
      const pool = spec.gehennaGateOthersOnly
        ? ctx.state.seats
            .filter((s) => s.id !== ctx.seat)
            .flatMap((s) => s.permanents)
            .filter((p) => p.tags.includes("gehenna"))
        : gehennaEventsInPlay(ctx.state);
      if (needed > 0 && pool.length < needed) {
        return refuseAll(ctx, "other", `needs ${needed} other Gehenna events`);
      }
      if (refused(ctx, controllerRefusal(ctx.state, ctx.seat, spec))) return [];
      // The master compiler's own enumeration answers the rest, but it
      // only speaks in the master window — so ask it as if we were there.
      return master.options?.(card, { ...ctx, window: "turn.master" }) ?? [];
    },
  };
}

/**
 * "Lock to give a [clan/sect] minion you control +N stealth/intercept"
 * and the rest of the `permanent.lockGrant` family (docs/clan-sect-design.md
 * §4). Shared by the master compiler (locations) and the ally compiler
 * (Rom Gypsy, wave 46): it lived inside `compileMasterCard` alone, so an
 * ally printing the same sentence compiled to nothing — the
 * `delayedReplace` shape (docs/table-rule-events-design.md) again.
 */
function addLockGrant(spec: CardSpec, handler: CardHandler): void {
  const lg0 = spec.permanent?.lockGrant;
  if (!lg0) return;
  // "…to give a Follower of Set you control +1 stealth, +1 intercept, OR
  // +1 bleed" (Saatet-ta): ONE lock, three answers. The option list is the
  // choice — `useAbility` already dispatches on `params.grant`, so only
  // the enumerator needs to run once per grant.
  // docs/mummies-design.md §2
  const grantList = lg0.grants ?? [lg0.grant];
  const lg = lg0;
    const matches = (m: MinionState): boolean =>
      (!lg.vampireOnly || m.kind === "vampire") &&
      (lg.clan === undefined || m.clan === lg.clan) &&
      (lg.sect === undefined || m.sect === lg.sect) &&
      // "…each TITLED Camarilla vampire you control" (Elysium).
      (!lg.titled || m.title !== null) &&
      // "…with capacity 5 or more" (Kumpania) reads the DERIVED capacity:
      // a granted +1 capacity really does make a 4 into a 5.
      (lg.minCapacity === undefined || capacityOf(m) >= lg.minCapacity);
    // "…with an additional +1 vote if the card named /Ventrue
    // Headquarters/ is not in play" (The Mausoleum, Venice). ONE helper,
    // because the answer is needed for the option's label and again for
    // the grant, and those two drifting apart is how a player gets told
    // "+2 votes" and handed 1. Attached cards are searched as well as seat
    // permanents: nothing named here is attached today, but a lookup that
    // only reads `seat.permanents` is the recurring bug in this codebase.
    const voteAmount = (state: GameState): number => {
      const extra = lg.extraUnlessInPlay;
      if (!extra) return lg.amount;
      const inPlay = state.seats.some(
        (s) =>
          s.permanents.some((p) => p.card.name === extra.card) ||
          s.minions.some((m) => m.attached.some((p) => p.card.name === extra.card)),
      );
      return lg.amount + (inPlay ? 0 : extra.amount);
    };
    const optionsForGrant = (
      lg: NonNullable<NonNullable<CardSpec["permanent"]>["lockGrant"]>,
      entry: PermanentInPlay,
      owner: { seat: SeatId; minion: MinionId | null },
      ctx: PlayContext,
    ): LegalOption[] => {
      // Club Illusion is a standing permission, not a lock: being locked
      // (it never is) does not gate it (§2).
      if (entry.locked && !lg.noLock) return [];
      if (lg.grant === "votes") {
        // "Lock this location during the polling step … to get +N votes."
        if (ctx.window !== "referendum.polling" || ctx.seat !== owner.seat) return [];
        // "…during the referendum OF A POLITICAL ACTION" (Esgrima).
        if (lg.politicalOnly && ctx.referendum?.variant !== "political") return [];
        if (lg.toVampire) {
          // "…to give 3 additional votes to A VAMPIRE with a capacity above
          // 6" (Esgrima): any Methuselah's ready vampire — only a ready
          // vampire votes (p. 28) — and the votes are its own.
          const out: LegalOption[] = [];
          for (const s of ctx.state.seats) {
            if (s.ousted) continue;
            for (const m of s.minions) {
              if (m.kind !== "vampire" || !isReady(m) || !matches(m)) continue;
              out.push({
                id: `ability:${spec.name}:${entry.card.id}:votes:${m.id}`,
                kind: "useAbility",
                label: `${spec.name}: lock to give ${m.name} +${lg.amount} votes`,
                source: entry.card.id,
                params: { grant: "votes", target: m.id },
              });
            }
          }
          return out;
        }
        if (lg.perClanMinion) {
          // "Give each [clan] you control +N votes" (Power Structure).
          const n = getSeat(ctx.state, owner.seat).minions.filter(
            (m) => m.kind === "vampire" && isReady(m) && matches(m),
          ).length;
          if (n === 0) return [];
          return [
            {
              id: `ability:${spec.name}:${entry.card.id}:votes`,
              kind: "useAbility",
              label: `${spec.name}: lock for +${lg.amount * n} votes`,
              source: entry.card.id,
              params: { grant: "votes", n: String(n) },
            },
          ];
        }
        if (lg.perPoolX) {
          // Oxford: "lock and burn X pool → +2X votes".
          const pool = getSeat(ctx.state, owner.seat).pool;
          const opts: LegalOption[] = [];
          for (let x = 1; x <= pool; x++) {
            opts.push({
              id: `ability:${spec.name}:${entry.card.id}:votes:${x}`,
              kind: "useAbility",
              label: `${spec.name}: burn ${x} pool for +${lg.amount * x} votes`,
              source: entry.card.id,
              params: { grant: "votes", x: String(x) },
            });
          }
          return opts;
        }
        // "ONCE EACH TURN, you can burn 1 pool to get +3 votes"
        // (Ferraille): a fixed price, no lock, one use per turn.
        if (lg.oncePerTurn && entry.usedThisTurn) return [];
        if (lg.poolCost !== undefined && getSeat(ctx.state, owner.seat).pool < lg.poolCost) {
          return [];
        }
        return [
          {
            id: `ability:${spec.name}:${entry.card.id}:votes`,
            kind: "useAbility",
            label:
              lg.poolCost !== undefined
                ? `${spec.name}: burn ${lg.poolCost} pool for +${lg.amount} votes`
                : `${spec.name}: lock for +${voteAmount(ctx.state)} votes`,
            source: entry.card.id,
            params: { grant: "votes" },
          },
        ];
      }
      if (lg.grant === "uncontrolledBlood") {
        // "Lock during your influence phase to add N blood to a [clan] in
        // your uncontrolled region" (Arcane Library etc.).
        if (ctx.window !== "turn.influence" || ctx.seat !== owner.seat) return [];
        const seat = getSeat(ctx.state, owner.seat);
        return seat.uncontrolled
          .filter((u) => lg.clan === undefined || u.card.clan === lg.clan)
          .map((u) => ({
            id: `ability:${spec.name}:${entry.card.id}:${u.card.id}`,
            kind: "useAbility" as const,
            label: `${spec.name}: add ${lg.amount} blood to ${u.card.name}`,
            source: entry.card.id,
            params: { grant: "uncontrolledBlood", target: u.card.id },
          }));
      }
      const af = ctx.action;
      if (!af) return [];
      // "…once as they announce" (Club Illusion): once per ACTION, across
      // every use of this card (§4).
      if (lg.oncePerAction && (af.usedInPlayAbilities ?? []).includes(entry.card.id)) {
        return [];
      }
      // "As <someone> ANNOUNCES an action" (Creepshow Casino, Warsaw
      // Station, Club Illusion) — read as state A with no attempt
      // underway, the same way `onlyAsAnnounced` is (§2), and closed by a
      // regular modifier or reaction [ANK 20190425].
      if (lg.atAnnouncement && !asAnnouncedOpen(ctx, af)) return [];
      if (lg.grant === "stealth" || lg.grant === "bleed" || lg.grant === "unlockOnSuccess") {
        // Boosts the acting minion when it matches the clan/sect and (for
        // "you control" locations) belongs to the location's controller.
        // The acting minion can leave play mid-action (burned by a card
        // played in the same window) while the frame lives on.
        const actor = findMinion(ctx.state, af.acting);
        if (!actor) return [];
        if (ctx.seat !== owner.seat) return [];
        if (lg.ownOnly && actor.controller !== owner.seat) return [];
        if (!matches(actor)) return [];
        if (lg.undirectedOnly && af.directed) return [];
        // "+1 bleed during that action" is only meaningful on a bleed.
        if (lg.grant === "bleed" && af.actionKind !== "bleed") return [];
        // The recipient pays, and so must be able to (§2).
        if (lg.recipientCost && actor.blood < lg.recipientCost.blood) return [];
        if (lg.grant === "stealth") {
          // Stealth is offered "only when needed" (p. 26) unless the card
          // says otherwise in so many words (Creepshow Casino).
          if (!lg.evenIfNotNeeded && !stealthIsNeeded(ctx, af.actionId)) return [];
        }
        const verb = lg.noLock ? "use" : "lock";
        const cost = lg.recipientCost ? ` (${actor.name} burns ${lg.recipientCost.blood} blood)` : "";
        const what =
          lg.grant === "unlockOnSuccess"
            ? `unlock ${actor.name} if the action succeeds`
            : `give ${actor.name} +${lg.amount} ${lg.grant}`;
        return [
          {
            id: `ability:${spec.name}:${entry.card.id}:${lg.grant}`,
            kind: "useAbility",
            label: `${spec.name}: ${verb} to ${what}${cost}`,
            source: entry.card.id,
            params: { grant: lg.grant },
          },
        ];
      }
      // "Lock this card during an action to choose A VAMPIRE; the chosen
      // vampire can burn N blood to get +M intercept" (The Rumor Mill) —
      // any Methuselah's, one option each, and the RECIPIENT pays (§2).
      // It is offered during the action rather than only against a live
      // block attempt, so it comes before the blocker branch below.
      if (lg.anyVampire) {
        if (ctx.seat !== owner.seat) return [];
        const out: LegalOption[] = [];
        for (const s of ctx.state.seats) {
          if (s.ousted) continue;
          for (const m of s.minions) {
            if (m.kind !== "vampire" || !isReady(m)) continue;
            if (!matches(m)) continue;
            if (lg.recipientCost && m.blood < lg.recipientCost.blood) continue;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:intercept:${m.id}`,
              kind: "useAbility",
              label:
                `${spec.name}: lock — ${m.name} burns ` +
                `${lg.recipientCost?.blood ?? 0} blood for +${lg.amount} intercept`,
              source: entry.card.id,
              params: { grant: "intercept", blocker: m.id },
            });
          }
        }
        return out;
      }
      // grant "intercept": boosts a blocking minion when it matches, only
      // when intercept is needed (p. 26).
      const ba = ctx.blockAttempt;
      if (!ba || ctx.seat !== owner.seat) return [];
      // "During an undirected action" (Wall Street Night).
      if (lg.undirectedOnly && af.directed) return [];
      // "Not usable during the first action in a minion phase"
      // (Channel 10). The counter is incremented at announcement, so
      // during the first action it reads exactly 1.
      if (lg.notFirstMinionAction) {
        const tf = ctx.state.frames.find((f) => f.kind === "turn");
        const taken = tf && tf.kind === "turn" ? (tf.minionActionsThisPhase ?? 0) : 0;
        if (taken <= 1) return [];
      }
      const blocker = findMinion(ctx.state, ba.blocker);
      if (!blocker) return [];
      if (!matches(blocker)) return [];
      if (
        currentStealth(ctx.state, af.actionId) <=
        currentIntercept(ctx.state, af.actionId, ba.blocker)
      ) {
        return [];
      }
      // "…a minion you control" and, separately for KRCG News Radio,
      // "…and burn N pool to give a minion controlled by ANOTHER
      // Methuselah" — the same lock, told apart by whose blocker it is.
      // "Give a minion +N intercept" with no "you control" (WMRH Talk
      // Radio): the same single option whoever the blocker belongs to.
      const own = blocker.controller === owner.seat || !!lg.anyController;
      if (own) {
        return [
          {
            id: `ability:${spec.name}:${entry.card.id}:intercept`,
            kind: "useAbility",
            label: `${spec.name}: lock to give ${blocker.name} +${lg.amount} intercept`,
            source: entry.card.id,
            params: { grant: "intercept", blocker: ba.blocker },
          },
        ];
      }
      const other = lg.otherMethuselah;
      if (!other) return [];
      if (getSeat(ctx.state, owner.seat).pool < other.poolCost) return [];
      return [
        {
          id: `ability:${spec.name}:${entry.card.id}:intercept:other`,
          kind: "useAbility",
          label:
            `${spec.name}: burn ${other.poolCost} pool to give ` +
            `${blocker.name} (${blocker.controller}) +${lg.amount} intercept`,
          source: entry.card.id,
          params: { grant: "intercept", blocker: ba.blocker, pay: String(other.poolCost) },
        },
      ];
    };
    handler.abilityOptions = (entry, owner, ctx) =>
      grantList.flatMap((g) =>
        optionsForGrant(g === lg0.grant ? lg0 : { ...lg0, grant: g }, entry, owner, ctx),
      );
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["grant"] === "votes") {
        // Ferraille pays in pool and never locks; everything else locks.
        if (!lg.noLock) ops.lockPermanent(entry.card.id);
        if (lg.oncePerTurn) entry.usedThisTurn = true;
        if (lg.poolCost !== undefined && lg.poolCost > 0) {
          ops.emit({ type: "PoolBurned", seat: owner.seat, amount: lg.poolCost });
        }
        if (lg.toVampire) {
          // The chosen vampire can leave the ready region between the
          // offer and the lock; the lock is still paid.
          const t = findMinion(ops.state, choice.params["target"] ?? "");
          if (t && isReady(t)) ops.grantVotes({ minion: t.id }, lg.amount);
          return;
        }
        if (lg.perClanMinion) {
          // "Give EACH Lasombra you control +1 vote": each one's own vote,
          // cast with its group (p. 28). Re-derived now, by the same
          // filter the option counted. docs/vampire-votes-design.md §3
          for (const m of getSeat(ops.state, owner.seat).minions) {
            if (m.kind !== "vampire" || !isReady(m) || !matches(m)) continue;
            ops.grantVotes({ minion: m.id }, lg.amount);
          }
          return;
        }
        const x = lg.perPoolX ? Number(choice.params["x"] ?? "1") : 1;
        if (lg.perPoolX && x > 0) {
          ops.emit({ type: "PoolBurned", seat: owner.seat, amount: x });
        }
        // Read NOW, not at enumeration: the card it names can leave play
        // between the option being offered and the lock being paid.
        // "…to get +N votes" — the Methuselah's, a source of its own.
        ops.grantVotes(
          { seat: owner.seat, card: entry.card.id, name: spec.name },
          voteAmount(ops.state) * x,
        );
        return;
      }
      if (choice.params["grant"] === "uncontrolledBlood") {
        const target = choice.params["target"];
        if (!target) throw new Error(`${spec.name}: no uncontrolled target`);
        ops.lockPermanent(entry.card.id);
        ops.emit({
          type: "UncontrolledBloodAdded",
          seat: owner.seat,
          minion: target,
          amount: lg.amount,
        });
        return;
      }
      const af = ops.action();
      if (!af) throw new Error(`${spec.name}: no action`);
      // Club Illusion is a standing permission and never locks (§2); it
      // is limited per action instead.
      if (lg.noLock) ops.markInPlayAbilityUsed(entry.card.id);
      else ops.lockPermanent(entry.card.id);
      if (lg.oncePerAction && !lg.noLock) ops.markInPlayAbilityUsed(entry.card.id);
      const grant = choice.params["grant"];
      if (grant === "stealth") {
        // "The chosen vampire CAN BURN N blood": the recipient pays, and
        // pays whether or not the bonus ends up mattering.
        if (lg.recipientCost) {
          ops.emit({ type: "BloodBurned", minion: af.acting, amount: lg.recipientCost.blood });
        }
        ops.emit({
          type: "StealthModified",
          actionId: af.actionId,
          delta: lg.amount,
          source: spec.name,
        });
      } else if (grant === "bleed") {
        if (lg.recipientCost) {
          ops.emit({ type: "BloodBurned", minion: af.acting, amount: lg.recipientCost.blood });
        }
        ops.emit({
          type: "BleedAmountModified",
          actionId: af.actionId,
          delta: lg.amount,
          source: spec.name,
          // Club Illusion does not print "(limited)", and the p. 20 rule
          // is about action MODIFIER cards; this is an ability of a card
          // in play. So it does not consume the limited allowance.
          limited: false,
        });
      } else if (grant === "unlockOnSuccess") {
        ops.registerUnlockOnSuccess(af.acting);
      } else {
        const blocker = choice.params["blocker"];
        if (!blocker) throw new Error(`${spec.name}: no blocker`);
        // The pool for helping another Methuselah's blocker (KRCG News
        // Radio) is burned with the lock, not on a successful block.
        const pay = Number(choice.params["pay"] ?? "0");
        if (pay > 0) ops.emit({ type: "PoolBurned", seat: owner.seat, amount: pay });
        // The Rumor Mill's recipient pays their own blood for it.
        if (lg.recipientCost) {
          ops.emit({ type: "BloodBurned", minion: blocker, amount: lg.recipientCost.blood });
        }
        ops.emit({
          type: "InterceptModified",
          actionId: af.actionId,
          minion: blocker,
          delta: lg.amount,
          source: spec.name,
        });
        // "If that minion does not block the action, burn N pool after
        // action resolution" (WMRH Talk Radio) — a deferred bill on this
        // card's controller (§3).
        if (lg.notBlockPoolPenalty) {
          ops.registerNotBlockPoolPenalty(blocker, lg.notBlockPoolPenalty, owner.seat);
        }
      }
    };
}

function compileMasterCard(spec: CardSpec): CardHandler {
  const handler: CardHandler = {
    name: spec.name,
    bloodCost: 0,
    poolCost: spec.poolCost ?? 0,
    isMasterCard: true,
    isTrifle: spec.trifle === true,

    options(card, ctx) {
      // The engine only surfaces this window while a master phase action
      // remains; requirements beyond cost are card-specific.
      if (ctx.window !== "turn.master") return refuseAll(ctx, "window");
      const seat = getSeat(ctx.state, ctx.seat);
      // A master's cost can be raised by a card in play (Villein's own
      // "+1 pool to play on this vampire"), so read the live cost.
      const masterMode =
        spec.modes[0] ?? { level: "basic" as const, discipline: null, effects: [] };
      // "Only a Methuselah with enough pool can play a card with a pool
      // cost" (p. 9). Paying the last of it is legal and ousts them
      // (p. 44; owner ruling 2026-12-05).
      const masterPool = costOf(spec, ctx, null, masterMode).pool;
      if (seat.pool < masterPool) return refuseAll(ctx, "cost", `${masterPool} pool`);
      if (spec.unique && seatControlsCopy(ctx.state, ctx.seat, spec.name)) {
        return refuseAll(ctx, "limit", "unique, already in play");
      }
      // "Requires a ready Anarch" / "…a ready Sabbat vampire" — a
      // condition on the METHUSELAH, not on any acting minion: you must
      // control a ready vampire of that sect/clan to play the card
      // (docs/lock-grant-locations-design.md §6).
      if (refused(ctx, controllerRefusal(ctx.state, ctx.seat, spec))) return [];
      // "Only one Instability may be played each turn" — by NAME and
      // across the table, so the record is on the turn frame.
      if (spec.oncePerTurnByName) {
        const tf = ctx.state.frames.find((f) => f.kind === "turn");
        if (tf?.kind === "turn" && (tf.oncePerTurnCards ?? []).includes(spec.name)) {
          return refuseAll(ctx, "limit", "once per turn");
        }
      }
      // "Only usable if your prey controls the Edge or the Edge is
      // UNCONTROLLED" (Instability, §4) — a gate on where the token sits.
      if (spec.requiresEdge === "preyOrUncontrolled") {
        const e = ctx.state.edge;
        if (e !== null && e !== preyOf(ctx.state, ctx.seat)) {
          return refuseAll(ctx, "other", "your prey or no one must have the Edge");
        }
      } else if (spec.requiresEdge === "self" && ctx.state.edge !== ctx.seat) {
        return refuseAll(ctx, "other", "you must have the Edge");
      }
      const options: LegalOption[] = [];
      // "Lock a ready unlocked Anarch you control. That Anarch recruits or
      // employs an ally or retainer from your hand" (Piper) — the chosen
      // Anarch and the chosen card both ride in the option id
      // (docs/play-from-hand-design.md §5).
      // "Move a vampire in your ash heap … to your ready region" (Blessed
      // Resilience, hand play §12.10.4 build 2): the card rides in the
      // option id, chosen as the master is played.
      const revive = masterMode.effects.find((e) => e.kind === "moveFromAshHeap");
      if (revive?.kind === "moveFromAshHeap") {
        for (const f of ashReviveChoices(ctx.state, ctx.registry, ctx.seat, revive.revive)) {
          options.push(makeMasterOption(spec, card, { aheap: f.heap, acard: f.card.id }, `${f.card.name} from ${f.heap}'s ash heap`));
        }
        if (options.length === 0) refuse(ctx, "target");
        return options;
      }
      const fromHand = masterMode.effects.find((e) => e.kind === "playFromHand");
      if (fromHand?.kind === "playFromHand") {
        for (const c of playFromHandChoices(ctx, fromHand, null)) {
          options.push(makeMasterOption(spec, card, c.params, c.label));
        }
        if (options.length === 0) refuse(ctx, "target");
        return options;
      }
      if (spec.permanent?.attachClan) {
        // "Put this card on a [clan] you control" (Sight Beyond Sight).
        for (const m of seat.minions) {
          if (m.kind === "vampire" && m.clan === spec.permanent.attachClan) {
            options.push(makeMasterOption(spec, card, { target: m.id }, `on ${m.name}`));
          }
        }
        if (options.length === 0) refuse(ctx, "clan", spec.permanent.attachClan);
        return options;
      }
      if (spec.permanent?.attachAnyMinion) {
        // "Put this card on a ready minion" — anyone's (Pentex™
        // Subversion); the card stays controlled by its player (p. 16).
        for (const s of ctx.state.seats) {
          if (s.ousted) continue;
          for (const m of s.minions) {
            if (!isReady(m)) continue;
            options.push(
              makeMasterOption(spec, card, { target: m.id }, `on ${m.name} (${s.id})`),
            );
          }
        }
        if (options.length === 0) refuse(ctx, "target");
        return options;
      }
      if (spec.permanent?.attach) {
        // The general "put this card on <a minion>" targeting
        // (docs/granted-rush-design.md §5).
        const targets = attachTargets(ctx.state, ctx.seat, spec);
        if (targets.length === 0) refuse(ctx, "target");
        for (const m of targets) {
          // Priced PER TARGET: a card in play can raise the cost of
          // cards aimed at the minion it sits on (Secure Haven), and
          // Villein raises its own price on a vampire already carrying
          // one (design §2).
          const cost = costOf(spec, ctx, null, masterMode, m.id);
          if (seat.pool < cost.pool) {
            refuse(ctx, "cost", `${cost.pool} pool`);
            continue;
          }
          const move = spec.permanent.bloodToPool;
          if (move) {
            // "Move 2 to 5 blood from that vampire to your pool"
            // (Villein) — the amount is chosen as the card is played, so
            // one option per legal amount, capped by what they have (§4).
            const most = Math.min(move.max, m.blood);
            if (most < move.min) refuse(ctx, "target", `${move.min} blood to move`);
            for (let x = move.min; x <= most; x++) {
              options.push(
                makeMasterOption(
                  spec,
                  card,
                  { target: m.id, x: String(x) },
                  `on ${m.name} — move ${x} blood to your pool`,
                ),
              );
            }
            continue;
          }
          options.push(
            makeMasterOption(
              spec,
              card,
              { target: m.id },
              `on ${m.name} (${m.controller})`,
            ),
          );
        }
        return options;
      }
      if (spec.permanent) {
        options.push(makeMasterOption(spec, card, {}, "put in play"));
        return options;
      }
      const mode = spec.modes[0];
      if (!mode) return refuseAll(ctx, "other");
      for (const e of mode.effects) {
        switch (e.kind) {
          case "lockMinion":
            for (const s of ctx.state.seats) {
              if (s.ousted) continue;
              for (const m of s.minions) {
                // "Lock a minion" — no "ready" (§6.7).
                if (!m.locked) {
                  options.push(makeMasterOption(spec, card, { target: m.id }, `Lock ${m.name}`));
                }
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "takeControlOfMinion":
            // "…controlled by ANOTHER Methuselah" is in all three cards, so it
            // is the rule here rather than a filter: taking your own minion is
            // not a legal play, and offering it would be a futile option.
            // docs/borrowed-minions-design.md §3
            for (const s of ctx.state.seats) {
              if (s.ousted || s.id === ctx.seat) continue;
              if (e.who.controllerMaxPool !== undefined && s.pool > e.who.controllerMaxPool) {
                continue;
              }
              for (const m of s.minions) {
                if (e.who.kind !== undefined && m.kind !== e.who.kind) continue;
                if (e.who.clan !== undefined && m.clan !== e.who.clan) continue;
                if (e.who.ready === true && !isReady(m)) continue;
                // "Not usable to take control of a VAMPIRE with capacity 7 or
                // more" — the cap is about vampires, and an ally's `capacity`
                // is its life, so reading it for an ally would be a different
                // card (docs/borrowed-minions-design.md §3).
                if (
                  e.who.maxCapacity !== undefined &&
                  m.kind === "vampire" &&
                  capacityOf(m) > e.who.maxCapacity
                ) {
                  continue;
                }
                options.push(
                  makeMasterOption(spec, card, { target: m.id }, `Take ${m.name} (${s.id})`),
                );
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "addBloodToReadyVampire":
            // "Add 1 blood to a ready vampire" — vampires only (allies
            // are not vampires, p. 11).
            for (const s of ctx.state.seats) {
              if (s.ousted) continue;
              for (const m of s.minions) {
                if (m.kind === "vampire" && isReady(m)) {
                  options.push(
                    makeMasterOption(spec, card, { target: m.id }, `Blood to ${m.name}`),
                  );
                }
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "bloodToUncontrolledKin":
            // "Move up to N blood from a ready vampire you control to a
            // YOUNGER vampire of the same clan in your uncontrolled
            // region" (Grooming the Protégé). One option per (donor,
            // recipient, amount) — the choice rides in the option id, so
            // the card needs no ChoiceFrame (§3).
            for (const donor of seat.minions) {
              if (donor.kind !== "vampire" || !isReady(donor) || donor.blood < 1) continue;
              for (const u of seat.uncontrolled) {
                if (u.card.clan === null || u.card.clan !== donor.clan) continue;
                // "Younger" compares the RECIPIENT to the DONOR (§3).
                if (capacityOf(u.card) >= capacityOf(donor)) continue;
                const most = Math.min(e.max, donor.blood);
                for (let x = 1; x <= most; x++) {
                  options.push(
                    makeMasterOption(
                      spec,
                      card,
                      { from: donor.id, target: u.card.id, x: String(x) },
                      `${x} blood: ${donor.name} → ${u.card.name}`,
                    ),
                  );
                }
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "addUncontrolledBlood":
            // "Add N blood to a [titled] [clan/sect] vampire in your
            // uncontrolled region" (Unholy Sacrament).
            for (const u of seat.uncontrolled) {
              if (e.clan !== undefined && u.card.clan !== e.clan) continue;
              if (e.sect !== undefined && u.card.sect !== e.sect) continue;
              if (e.titledOnly && u.card.title === null) continue;
              options.push(
                makeMasterOption(spec, card, { target: u.card.id }, `${e.amount} blood to ${u.card.name}`),
              );
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "searchCrypt":
            // "Find nothing" is always legal once searching, but with no
            // vampire in the crypt that is ALL the card could do, so it is
            // not offered (docs/futile-options-design.md).
            if (!seat.crypt.some((c) => c.kind === "vampire")) {
              return refuseAll(ctx, "target", "no vampire in crypt");
            }
            break;
          case "burnTorpidVampire":
            for (const s of ctx.state.seats) {
              if (s.ousted) continue;
              for (const m of s.minions) {
                if (m.kind === "vampire" && m.inTorpor) {
                  options.push(makeMasterOption(spec, card, { target: m.id }, `Burn ${m.name}`));
                }
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "burnRecentVampire":
            for (const s of ctx.state.seats) {
              if (s.ousted) continue;
              for (const m of s.minions) {
                if (recentVampireOk(ctx.state, m, ctx.seat, e)) {
                  options.push(makeMasterOption(spec, card, { target: m.id }, `Burn ${m.name}`));
                }
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "redeemVampireFromAsh":
            // "Choose A VAMPIRE in your ash heap" — `crypt` is the flag
            // that tells a burnt vampire from a burnt library card, and
            // every filter that does not ask the registry needs it.
            for (const c of getSeat(ctx.state, ctx.seat).ashHeap ?? []) {
              if (!c.crypt) continue;
              const x = Math.floor((c.capacity ?? 0) / e.divisor);
              options.push(
                makeMasterOption(spec, card, { vamp: c.id }, `${c.name} — gain ${x} pool`),
              );
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "burnLocation":
            // Keyed on the printed `location` TAG, not on the card type:
            // an equipment card can print "represents a location" (Living
            // Manse), and it is a location for every card that names one.
            for (const s of ctx.state.seats) {
              if (s.ousted) continue;
              for (const p of s.permanents) {
                if (p.tags.includes("location")) {
                  options.push(
                    makeMasterOption(spec, card, { target: p.card.id }, `Burn ${p.card.name}`),
                  );
                }
              }
              for (const m of s.minions) {
                for (const p of m.attached) {
                  if (p.tags.includes("location")) {
                    options.push(
                      makeMasterOption(spec, card, { target: p.card.id }, `Burn ${p.card.name}`),
                    );
                  }
                }
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          case "cryptToUncontrolled":
            // "Cannot be played when the target crypt is empty"
            // [RTR 20000501] — a gate on OPTIONS, so an empty crypt makes
            // the card unplayable rather than a wasted master phase.
            if (seat.crypt.length === 0) return refuseAll(ctx, "target", "empty crypt");
            break;
          case "moveOwnVampireBloodToPool":
            for (const m of seat.minions) {
              if (m.kind !== "vampire") continue;
              for (let x = 1; x <= m.blood; x++) {
                options.push(
                  makeMasterOption(
                    spec,
                    card,
                    { target: m.id, x: String(x) },
                    `Move ${x} from ${m.name}`,
                  ),
                );
              }
            }
            if (options.length === 0) refuse(ctx, "target");
            return options;
          default:
            break;
        }
      }
      options.push(makeMasterOption(spec, card, {}, spec.name));
      return options;
    },

    resolve(play, ops) {
      // "Only one Instability may be played each turn" — recorded FIRST,
      // before any early return below can skip it, and at resolution
      // rather than at play so a cancelled card does not spend the turn's
      // one use.
      if (spec.oncePerTurnByName) {
        const tf = ops.state.frames.find((f) => f.kind === "turn");
        if (tf?.kind === "turn") (tf.oncePerTurnCards ??= []).push(spec.name);
      }
      // A master whose whole text moves a minion from an ash heap (Blessed
      // Resilience) puts no card of its own in play.
      const revive = (spec.modes[0]?.effects ?? []).find((e) => e.kind === "moveFromAshHeap");
      if (revive?.kind === "moveFromAshHeap") {
        applyAshRevive(ops, revive.revive, play.seat, play.params);
        return;
      }
      // A master whose whole text is "that minion plays a card from your
      // hand" (Piper) puts no card of its own in play.
      const fromHand = (spec.modes[0]?.effects ?? []).find((e) => e.kind === "playFromHand");
      if (fromHand?.kind === "playFromHand") {
        applyPlayFromHand(ops, fromHand, play.seat, null, play.params);
        return;
      }
      if (spec.permanent) {
        // "Gain 3 pool … IN EITHER CASE, put this card in play" (King's
        // Rising). A master that both pays out and stays on the table had
        // no way to do the first: this branch put the card in play and
        // returned, so a one-shot effect beside a `permanent` block was
        // silently dropped. Only the pool payouts are run here — they are
        // the clauses that read the board BEFORE the card arrives, and
        // every other effect in the vocabulary belongs to a master that
        // does not stay. docs/transfer-currency-design.md §3
        for (const e of spec.modes[0]?.effects ?? []) {
          if (e.kind === "gainPool") {
            ops.emit({ type: "PoolGained", seat: play.seat, amount: e.amount });
          } else if (e.kind === "gainPoolThreshold") {
            const pool = getSeat(ops.state, play.seat).pool;
            ops.emit({
              type: "PoolGained",
              seat: play.seat,
              amount: pool <= e.atOrBelow ? e.ifAtOrBelow : e.otherwise,
            });
          }
        }
        const attaches =
          spec.permanent.attachClan ||
          spec.permanent.attachAnyMinion ||
          spec.permanent.attach !== undefined;
        const tags = [...(spec.permanent.tags ?? [])];
        // "A vampire can have only one archetype" — the exclusivity key
        // rides as a tag so the next copy can see it (§5).
        if (spec.permanent.exclusiveKey) tags.push(spec.permanent.exclusiveKey);
        if (spec.permanent.grantsTitle) tags.push("title");
        const args: Parameters<EngineOps["putPermanentInPlay"]>[0] = {
          card: play.card,
          seat: play.seat,
          // attachClan / attachAnyMinion / attach masters go on the
          // chosen minion.
          attachTo: attaches ? (play.params["target"] ?? null) : null,
          statics: spec.permanent.statics,
          tags,
        };
        // "Put 5 blood on this card when it is played" / "put X blood on
        // this card, where X is the capacity of a ready Sabbat vampire you
        // control" (docs/blood-banking-locations-design.md §3). The
        // largest eligible vampire, not a choice: more counters is
        // strictly better on both cards that print this.
        const start = spec.permanent.bloodStore?.start;
        if (typeof start === "number") args.counters = start;
        else if (start && "perMethuselah" in start) {
          // "…with X blood where X is the number of METHUSELAHS IN THE GAME"
          // (Slave Auction) — the ones still in it: an ousted Methuselah has
          // left the game (p. 36). Read at play, fixed thereafter.
          // docs/investments-design.md §2
          args.counters = ops.state.seats.filter((s) => !s.ousted).length;
        } else if (start && "perX" in start) {
          // "…move 2X blood … to this card" (Secret Horde), "put X+1
          // counters on this card" (Bounty): the X paid at play.
          // docs/x-cost-investments-design.md §2.3
          args.counters = start.perX * Number(play.params["xPool"] ?? "0") + (start.plus ?? 0);
        } else if (start) {
          const w = start.capacityOfReady;
          const sizes = getSeat(ops.state, play.seat)
            .minions.filter(
              (m) =>
                m.kind === "vampire" &&
                isReady(m) &&
                (w.sect === undefined || m.sect === w.sect) &&
                (w.clan === undefined || m.clan === w.clan),
            )
            .map((m) => capacityOf(m));
          args.counters = sizes.length > 0 ? Math.max(...sizes) : 0;
        }
        if (spec.permanent.aura) args.aura = spec.permanent.aura;
        if (spec.permanent.auras) args.auras = spec.permanent.auras;
        if (spec.permanent.costSource) args.costSource = spec.permanent.costSource;
        // "A master card in play is controlled by the Methuselah who played
        // it, even if it is played on a card controlled by another
        // Methuselah" (p. 16).
        const foreign =
          spec.permanent.attach !== undefined && spec.permanent.attach.scope !== "own";
        if (spec.permanent.attachAnyMinion || foreign) {
          args.controller = play.seat;
        }
        // "A trophy may be put into play using a master phase action … It
        // has no effect until it is moved to a vampire" (p. 9): in play
        // with nothing but its tag, until `TrophyAwarded` gives it the rest.
        if (spec.trophy) {
          args.statics = {};
          // Its printed kind stays ("Trophy: Hunting Ground … is a hunting
          // ground even if not active yet" [ANK 20170430]); only its effects
          // wait for the award.
          args.tags = [TROPHY_TAG, ...(spec.permanent.tags ?? [])];
          delete args.aura;
          delete args.auras;
          delete args.costSource;
          delete args.counters;
        }
        ops.putPermanentInPlay(args);
        // "If put into play with no counters (X=0), it burns immediately"
        // [LSJ 20070308]. Only a store sized by X: Powerbase: New York
        // enters empty on purpose and must survive (`settleBloodStore`).
        if (
          start &&
          typeof start === "object" &&
          "perX" in start &&
          spec.permanent.bloodStore?.burnWhenEmpty &&
          (args.counters ?? 0) <= 0
        ) {
          ops.burnPermanent(play.card.id);
        }
        // "…to represent the unique Sabbat title of regent" (§7).
        const target = play.params["target"];
        if (spec.permanent.grantsTitle && target) {
          ops.emit({ type: "TitleGranted", minion: target, title: spec.permanent.grantsTitle });
        }
        // "Move N blood from that vampire to your pool" (Villein) — the
        // amount was chosen as the card was played.
        if (spec.permanent.bloodToPool && target) {
          const x = Number(play.params["x"] ?? "0");
          if (x > 0) {
            ops.emit({ type: "BloodBurned", minion: target, amount: x });
            ops.emit({ type: "PoolGained", seat: play.seat, amount: x });
          }
        }
        return;
      }
      const mode = spec.modes[0];
      if (!mode) return;
      for (const e of mode.effects) {
        switch (e.kind) {
          case "handWindow":
            // A master played by hand: its effect is due as it resolves,
            // and only its player applies it (docs/hand-play-design.md §2).
            raiseHandWindow(ops, {
              seat: play.seat,
              cardName: spec.name,
              cardId: play.card.id,
              actor: play.minion,
              ...(e.damage ? { damage: e.damage } : {}),
              ...(e.skipUnlock ? { skipUnlock: true } : {}),
            });
            break;
          case "lockMinion": {
            const t = play.params["target"];
            if (!t) throw new Error(`${spec.name}: no target`);
            ops.emit({ type: "MinionLocked", minion: t });
            break;
          }
          case "takeControlOfMinion": {
            const t = play.params["target"];
            if (!t) throw new Error(`${spec.name}: no target`);
            // TOTAL read: the master phase is short, but the target is chosen
            // when the option is built and read when the card resolves.
            if (!findMinion(ops.state, t)) break;
            if (e.until === "permanent") ops.changeMinionControl(t, play.seat);
            else ops.borrowMinion(t, play.seat, e.until);
            break;
          }
          case "addBloodToReadyVampire": {
            const t = play.params["target"];
            if (!t) throw new Error(`${spec.name}: no target`);
            ops.emit({ type: "BloodGained", minion: t, amount: e.amount });
            break;
          }
          case "gainPool":
            ops.emit({ type: "PoolGained", seat: play.seat, amount: e.amount });
            break;
          case "searchCrypt":
            // Chosen now, never in the option id: a search is not announced
            // (docs/library-search-design.md §2).
            ops.raiseChoice({
              seat: play.seat,
              cardName: spec.name,
              cardId: play.card.id,
              key: "searchCrypt",
              params: {},
              optional: false,
            });
            break;
          case "discardHandRedraw": {
            // "Discard your hand and draw a new one." The card itself is
            // already out of hand (it is being played), and its replacement
            // is what the printed clause is about: drawn BEFORE this would
            // land in the hand about to be thrown away, so the card defers it
            // and this redraw is what fills the hand
            // (docs/hand-churn-design.md §2).
            for (const c of [...getSeat(ops.state, play.seat).hand]) {
              // No replacement per card: the redraw below is the refill, and
              // replacing each one first would draw the new hand twice.
              ops.discardFromHand(play.seat, c.id, false);
            }
            ops.drawUpToHandSize(play.seat);
            break;
          }
          case "tableDiscardRedraw": {
            // "EACH Methuselah (including you) discards N cards of his or her
            // CHOICE, then draws back up to his or her hand size." The choice
            // is each Methuselah's own, so one frame per seat — and they
            // answer in stack order (§4).
            for (const s of ops.state.seats) {
              if (s.ousted) continue;
              if (s.hand.length === 0) continue;
              ops.raiseChoice({
                seat: s.id,
                cardName: spec.name,
                cardId: play.card.id,
                key: "tableDiscard",
                params: { left: String(e.count) },
                // NOT optional: the card says "discards", and the refill
                // rides on the last answer.
                optional: false,
              });
            }
            break;
          }
          case "preyBurnsPoolIfRicher": {
            // "If your prey has more pool than you (after paying the cost of
            // this card), your prey burns 3 pool" — both read now, the cost
            // having been paid when the card was played.
            const prey = preyOf(ops.state, play.seat);
            if (getSeat(ops.state, prey).pool > getSeat(ops.state, play.seat).pool) {
              ops.emit({ type: "PoolBurned", seat: prey, amount: e.amount });
            }
            break;
          }
          case "gainPoolThreshold": {
            // "If you have 5 OR FEWER pool, gain 3 pool. Otherwise, gain 1."
            // The pool is read here, at resolution, and nothing else in the
            // card's resolution has touched it yet.
            const pool = getSeat(ops.state, play.seat).pool;
            ops.emit({
              type: "PoolGained",
              seat: play.seat,
              amount: pool <= e.atOrBelow ? e.ifAtOrBelow : e.otherwise,
            });
            break;
          }
          case "preyMayTakeEdge":
            // "YOUR PREY MAY TAKE THE EDGE IF IT IS UNCONTROLLED"
            // (Instability, §4). The play gate already established that
            // the Edge is uncontrolled OR the prey's; this clause exists
            // only for the first case, and does nothing in the second
            // because the prey already has it. "MAY" is the prey's word,
            // so it is a question put to THEM — the only thing in the
            // pool where a master asks the seat it is played against.
            if (ops.state.edge !== null) break;
            ops.raiseChoice({
              seat: preyOf(ops.state, play.seat),
              cardName: spec.name,
              cardId: play.card.id,
              key: "preyEdge",
              // Declining is plain `pass` (the option-id conventions), so
              // the frame needs exactly one answer.
              optional: true,
            });
            break;
          case "redeemVampireFromAsh": {
            // "Choose a vampire in your ash heap" — chosen at play time, so
            // it rides in the option id like every other target (p. 25).
            const id = play.params["vamp"];
            const seat = getSeat(ops.state, play.seat);
            const card = (seat.ashHeap ?? []).find((c) => c.id === id && c.crypt);
            // READ, never splice: the state moves by events only, and the
            // fuzz proves that by replaying the log.
            if (!card) break;
            // "…where X is half of the capacity of that vampire (round
            // down)". The capacity is on the ash entry, recorded as the
            // vampire burned: reading it back off the registry by name
            // would answer nothing for a token vampire (§2).
            const x = Math.floor((card.capacity ?? 0) / e.divisor);
            if (x > 0) ops.emit({ type: "PoolGained", seat: play.seat, amount: x });
            ops.emit({
              type: "CardRemovedFromGame",
              seat: play.seat,
              cardId: card.id,
              name: card.name,
            });
            break;
          }
          case "burnTorpidVampire": {
            const t = play.params["target"];
            if (!t) throw new Error(`${spec.name}: no target`);
            // TOTAL, not `getMinion`: the chosen vampire was fixed when
            // the card was played and can have left play since.
            if (findMinion(ops.state, t)) ops.burnMinion(t);
            break;
          }
          case "burnRecentVampire": {
            const t = play.params["target"];
            if (!t) throw new Error(`${spec.name}: no target`);
            // Re-derived at resolution with the predicate that offered it:
            // the vampire can have left play, or been contested, since.
            const m = findMinion(ops.state, t);
            if (m && recentVampireOk(ops.state, m, play.seat, e)) ops.burnMinion(t);
            break;
          }
          case "burnLocation": {
            const t = play.params["target"];
            if (!t) throw new Error(`${spec.name}: no target`);
            if (ops.controllerOfEntry(t) !== null) ops.burnPermanent(t);
            break;
          }
          case "cryptToUncontrolled":
            ops.drawFromCrypt(play.seat);
            break;
          case "eachOwnReadyVampireBloodToPool": {
            // EACH ready vampire, so no target and no choice — and a
            // vampire with no blood contributes nothing rather than
            // blocking the card [ANK 20210717].
            for (const m of getSeat(ops.state, play.seat).minions) {
              if (m.kind !== "vampire" || !isReady(m)) continue;
              const n = Math.min(e.amount, m.blood);
              if (n <= 0) continue;
              ops.emit({ type: "BloodBurned", minion: m.id, amount: n });
              ops.emit({ type: "PoolGained", seat: play.seat, amount: n });
            }
            break;
          }
          case "lockAllMatching":
            for (const s of ops.state.seats) {
              if (s.ousted) continue;
              for (const m of s.minions) {
                if (e.clan !== undefined && m.clan !== e.clan) continue;
                if (e.sect !== undefined && m.sect !== e.sect) continue;
                if (!isReady(m) || m.locked) continue;
                ops.emit({ type: "MinionLocked", minion: m.id });
              }
            }
            break;
          case "addUncontrolledBlood": {
            const t = play.params["target"];
            if (!t) throw new Error(`${spec.name}: no uncontrolled target`);
            ops.emit({ type: "UncontrolledBloodAdded", seat: play.seat, minion: t, amount: e.amount });
            break;
          }
          case "bloodToUncontrolledKin": {
            const from = play.params["from"];
            const to = play.params["target"];
            const x = Number(play.params["x"] ?? "0");
            if (!from || !to || x <= 0) throw new Error(`${spec.name}: bad groom params`);
            // The blood MOVES: burnt from the donor, added to the
            // uncontrolled vampire's counters — which p. 35–36 says
            // "become its blood on taking control", so that pile is the
            // blood, not a separate one (§3).
            ops.emit({ type: "BloodBurned", minion: from, amount: x });
            ops.emit({ type: "UncontrolledBloodAdded", seat: play.seat, minion: to, amount: x });
            break;
          }
          case "moveOwnVampireBloodToPool": {
            const t = play.params["target"];
            const x = Number(play.params["x"] ?? "0");
            if (!t || x <= 0) throw new Error(`${spec.name}: bad move params`);
            ops.emit({ type: "BloodBurned", minion: t, amount: x });
            ops.emit({ type: "PoolGained", seat: play.seat, amount: x });
            break;
          }
          case "autoPassReferendum":
            // "…on this turn" is Día de los Muertos' own clause, and so is
            // the sect it names; both ride on the grant rather than being
            // written into the engine.
            ops.armAutoPassReferendum(play.seat, {
              ...(e.sect ? { sect: e.sect } : {}),
              thisTurnOnly: true,
            });
            break;
          default:
            break;
        }
      }
    },
  };
  // "If a vampire successfully hunts, move N blood from that vampire to
  // this card; burn it at M" (Hunger Moon). ANY vampire's hunt — the hook
  // fires for every card in play, and this one deliberately does not ask
  // whose minion it was. docs/events-design.md §2
  // "During your unlock phase, burn this card" on a SEAT permanent (Festivo
  // dello Estinto) — the same helper the two attached spellings use. §5
  if (spec.permanent?.burnAtControllerUnlock) burnAtControllerUnlock(handler);
  if (spec.permanent?.discardPhaseCountdown) discardPhaseCountdown(handler);
  const ht = spec.permanent?.huntTax;
  if (ht) {
    handler.onHuntSuccess = (entry, _owner, info, ops) => {
      const hunter = findMinion(ops.state, info.actingMinion);
      // TOTAL READ: the hunter can be gone by "after resolution".
      if (!hunter || hunter.kind !== "vampire") return;
      const taken = Math.min(ht.blood, hunter.blood);
      if (taken <= 0) return;
      ops.emit({ type: "BloodBurned", minion: hunter.id, amount: taken });
      ops.addCounters(entry.card.id, taken);
      if ((entry.counters ?? 0) >= ht.burnAt) ops.burnPermanent(entry.card.id);
    };
  }

  addLockGrant(spec, handler);

  // Hunting ground: "during your unlock phase, a ready vampire you control
  // can gain N blood; a vampire uses only one hunting ground per turn"
  // (p. 21). Once per turn per location (entry.usedThisPhase, reset each
  // unlock), once per turn per vampire (usedHuntingGroundThisTurn).
  const hg = spec.permanent?.huntingGround;
  if (hg) {
    /** How many grants this location may make this phase: one, or two
     *  while "if you control a ready baron" holds (Carfax Abbey). */
    const allowance = (state: GameState, seat: SeatId): number => {
      // "…up to X ready anarchs, where X is the number of NON-DERIVATIVE
      // hunting grounds controlled by OTHER Methuselahs" (Poacher's). Read
      // off the table on every ask, so a ground burned mid-phase lowers it.
      // docs/hunting-ground-variants-design.md §4
      if (hg.allowanceFromOthersGrounds) {
        let x = 0;
        for (const s of state.seats) {
          if (s.ousted || s.id === seat) continue;
          // A trophy hunting ground on a vampire counts, and so does one not
          // yet awarded [ANK 20170430] [LSJ 20080610].
          for (const p of [...s.permanents, ...s.minions.flatMap((m) => m.attached)]) {
            if (p.tags.includes("huntingGround") && !p.tags.includes("derivative")) x += 1;
          }
        }
        return x;
      }
      if (!hg.extraIfControlsTitle) return 1;
      const has = getSeat(state, seat).minions.some(
        (m) =>
          m.kind === "vampire" &&
          isReady(m) &&
          m.title !== null &&
          hg.extraIfControlsTitle!.includes(m.title),
      );
      return has ? 2 : 1;
    };
    /** Can this vampire take blood from a hunting ground now? The per-vampire
     *  limit and the futile-option rule, shared by every branch below. */
    const canFeed = (m: MinionState): boolean =>
      m.kind === "vampire" && isReady(m) && !m.usedHuntingGroundThisTurn && canGainBlood(m);
    if (hg.rentForPool !== undefined) handler.abilityAnySeat = true;
    /** Who HOLDS this location — read off the table, because `useAbility`'s
     *  `owner.seat` is the DECIDING seat for a seat permanent (§3). */
    const holderOf = (state: GameState, entry: PermanentInPlay): SeatId | undefined =>
      entry.controller ??
      state.seats.find((s) => s.permanents.some((p) => p.card.id === entry.card.id))?.id;
    handler.abilityOptions = (entry, owner, ctx) => {
      if (ctx.window !== "turn.unlock") return [];
      const controller = holderOf(ctx.state, entry) ?? owner.seat;
      // "ANY OTHER Methuselah may give you a pool during HIS OR HER unlock
      // phase to lock this card…" (Kingston Penitentiary) — the renter's own
      // unlock phase, and the lock is what limits it.
      // docs/hunting-ground-variants-design.md §3
      if (hg.rentForPool !== undefined && ctx.seat !== controller) {
        if (ctx.turnSeat !== ctx.seat || entry.locked) return [];
        if (getSeat(ctx.state, ctx.seat).pool < hg.rentForPool) return []; // p. 9: the last pool may pay it
        return getSeat(ctx.state, ctx.seat)
          .minions.filter(canFeed)
          .map((m) => ({
            id: `ability:${spec.name}:${entry.card.id}:rent:${m.id}`,
            kind: "useAbility" as const,
            label: `${spec.name}: pay ${controller} ${hg.rentForPool} pool — ${m.name} gains 1 blood`,
            source: entry.card.id,
            params: { target: m.id, rent: "1" },
          }));
      }
      if (ctx.seat !== owner.seat) return [];
      // "During YOUR unlock phase" — not every Methuselah's (the window is
      // offered to other seats for Homunculus-style abilities).
      if (ctx.turnSeat !== owner.seat) return [];
      if ((entry.phaseUses ?? 0) >= allowance(ctx.state, owner.seat)) return [];
      const options: LegalOption[] = [];
      // "…to EACH OF THE TWO OLDEST ready vampires you control" (Gurchon
      // Hall): ONE use, two FIXED recipients. Oldest is capacity; a tie for
      // the second place is the controller's to break, so each legal pair is
      // one option. Offered while at least one of the pair can still feed.
      // docs/hunting-ground-variants-design.md §2
      if (hg.twoOldest) {
        const ready = getSeat(ctx.state, owner.seat)
          .minions.filter((m) => m.kind === "vampire" && isReady(m))
          .sort((a, b) => capacityOf(b) - capacityOf(a));
        if (ready.length === 0) return [];
        const second = capacityOf(ready[Math.min(1, ready.length - 1)]!);
        const must = ready.filter((m) => capacityOf(m) > second);
        const tied = ready.filter((m) => capacityOf(m) === second);
        const pairs =
          ready.length === 1
            ? [[ready[0]!]]
            : combinations(tied, 2 - must.length).map((rest) => [...must, ...rest]);
        for (const pair of pairs) {
          if (!pair.some(canFeed)) continue;
          const ids = pair.map((m) => m.id);
          options.push({
            id: `ability:${spec.name}:${entry.card.id}:${ids.join("+")}`,
            kind: "useAbility",
            label: `${spec.name}: ${pair.map((m) => m.name).join(" and ")} gain 1 blood each`,
            source: entry.card.id,
            params: { target: ids.join(",") },
          });
        }
        return options;
      }
      for (const m of getSeat(ctx.state, owner.seat).minions) {
        // "THE VAMPIRE WITH THIS CARD gains 2 blood" (Trophy: Hunting
        // Ground): the bearer, ready or not.
        if (hg.bearerOnly ? m.id !== owner.minion || m.kind !== "vampire" : m.kind !== "vampire" || !isReady(m)) continue;
        // "…who follows the Path of <x>" (Burial Site Hunting Ground) — a
        // printed crypt trait, filtered like the clan and sect tests
        // below (docs/path-cards-design.md §6).
        if (hg.path !== undefined && m.path !== hg.path) continue;
        // "A vampire can gain blood from only one hunting ground each
        // turn" — which is also what stops Carfax Abbey's second grant
        // going to the same vampire twice (design §8.1).
        if (m.usedHuntingGroundThisTurn) continue;
        // A vampire at capacity gains nothing (p. 6), and the option
        // would spend the location's once-per-phase use for nothing —
        // all thirteen hunting grounds shared this
        // (docs/futile-options-design.md).
        if (!canGainBlood(m)) continue;
        if (hg.clan !== undefined && m.clan !== hg.clan) continue;
        if (hg.sect !== undefined && m.sect !== hg.sect) continue;
        if (hg.title === "any" && m.title === null) continue;
        if (hg.title === "city" && (m.title === null || !CITY_TITLES.includes(m.title))) {
          continue;
        }
        options.push({
          id: `ability:${spec.name}:${entry.card.id}:${m.id}`,
          kind: "useAbility",
          label: `${spec.name}: ${m.name} gains ${hg.amount} blood`,
          source: entry.card.id,
          params: { target: m.id },
        });
      }
      // "…OR a wraith or zombie ally you control can gain 1 LIFE, not to
      // exceed its starting life" (Burial Site Hunting Ground). A separate
      // branch, not another filter: allies hold LIFE, are capped at their
      // printed starting life, and are outside the "a vampire can gain
      // blood from only one hunting ground each turn" limit, which names
      // vampires.
      if (hg.undeadAllyLife !== undefined) {
        for (const m of getSeat(ctx.state, owner.seat).minions) {
          if (!isUndeadAlly(m) || !isReady(m)) continue;
          if (!canGainBlood(m)) continue; // already at its starting life
          options.push({
            id: `ability:${spec.name}:${entry.card.id}:life:${m.id}`,
            kind: "useAbility",
            label: `${spec.name}: ${m.name} gains ${hg.undeadAllyLife} life`,
            source: entry.card.id,
            params: { target: m.id, grant: "life" },
          });
        }
      }
      return options;
    };
    handler.useAbility = (entry, owner, choice, ops) => {
      const target = choice.params["target"];
      if (!target) throw new Error(`${spec.name}: no hunting-ground target`);
      // A RENTAL (Kingston Penitentiary): the renter pays the location's
      // controller, the card locks, and the renter's vampire feeds. It is not
      // one of the owner's uses, so it leaves `phaseUses` alone. §3
      if (choice.params["rent"]) {
        // NOT `owner.seat`: for a seat permanent, `useAbility` is handed the
        // DECIDING seat as its owner — here the renter — so "pay the owner"
        // written with it pays the renter back his own pool. The other
        // any-seat cards pass the seat in `params` for the same reason; this
        // one reads the holder off the table. The CLAUDE.md "which seat an
        // ability belongs to" lesson, a sixth time. §3
        const controller = holderOf(ops.state, entry);
        const renter = findMinion(ops.state, target)?.controller;
        if (!renter || !controller) return;
        ops.emit({ type: "PoolBurned", seat: renter, amount: hg.rentForPool! });
        ops.emit({ type: "PoolGained", seat: controller, amount: hg.rentForPool! });
        ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
        ops.emit({ type: "BloodGained", minion: target, amount: 1 });
        ops.emit({ type: "HuntingGroundUsed", minion: target });
        return;
      }
      entry.usedThisPhase = true; // this location is spent for the turn
      entry.phaseUses = (entry.phaseUses ?? 0) + 1;
      // Two fixed recipients (Gurchon Hall). Each is fed only if it still can:
      // "a vampire can gain blood from only one hunting ground each turn" binds
      // each of them separately. §2
      if (target.includes(",")) {
        for (const id of target.split(",")) {
          const m = findMinion(ops.state, id);
          if (!m || !canFeed(m)) continue;
          ops.emit({ type: "BloodGained", minion: id, amount: hg.amount });
          ops.emit({ type: "HuntingGroundUsed", minion: id });
        }
        return;
      }
      if (choice.params["grant"] === "life") {
        // An ally's life lives in the same field as a vampire's blood
        // (p. 11), and `BloodGained` is already clamped by `capacityOf`.
        ops.emit({ type: "BloodGained", minion: target, amount: hg.undeadAllyLife! });
        return;
      }
      ops.emit({ type: "BloodGained", minion: target, amount: hg.amount });
      ops.emit({ type: "HuntingGroundUsed", minion: target });
    };
  }
  if (spec.poolCostX) {
    // "Cost: X pool" — every way of playing the card, once per X the seat
    // can pay (p. 9), from 0 up [LSJ 20030502]. Paying the last pool is
    // legal and ousts (p. 44; owner, 2026-12-05). X rides as `xPool`, paid
    // at play beside the printed cost.
    // docs/x-cost-investments-design.md §2.2
    const base = handler.options!.bind(handler);
    handler.options = (card, ctx) => {
      const pool = getSeat(ctx.state, ctx.seat).pool;
      const masterMode =
        spec.modes[0] ?? { level: "basic" as const, discipline: null, effects: [] };
      const out: LegalOption[] = [];
      for (const o of base(card, ctx)) {
        if (o.kind !== "playCard") {
          out.push(o);
          continue;
        }
        const printed = costOf(spec, ctx, null, masterMode, o.params["target"] ?? null).pool;
        if (pool < printed) refuse(ctx, "cost");
        for (let x = 0; pool >= printed + x; x++) {
          const params = { ...o.params, xPool: String(x) };
          out.push({
            ...o,
            id: playOptionId(spec.name, null, ...Object.values(params), card.id),
            label: `${o.label} (X = ${x})`,
            params,
            // What it costs, X included, so the UI and the bot's pool floor
            // read the whole price (docs/richer-options-design.md §2).
            cost: { blood: 0, pool: printed + x },
          });
        }
      }
      return out;
    };
  }
  return handler;
}

/**
 * "Minions can burn this card as a Ⓓ action" (docs/granted-actions-design
 * .md §4.5) — the counter-play clause shared by ~25 cards, compiled from
 * `permanent.vulnerableTo` onto any card in play. The action is offered to
 * every Methuselah's minions (the engine scans all seats' cards in play),
 * is directed at this card's controller — who alone may block — and burns
 * the card on success. One per minion per copy per turn (p. 20).
 */
/**
 * "<who> can enter combat with <target> as a [+N stealth] Ⓓ action"
 * granted by a card in play (docs/granted-rush-design.md §3). Unlike the
 * ally/retainer `rush`, the actor need not be controlled by the card's
 * controller, so this is enumerated for whichever seat is acting.
 */
/**
 * "This vampire can BLEED as a Ⓓ action that costs 1 blood" (Codex of the
 * Edenic Groundskeepers) — the granted-action sibling of `rushGrant`.
 *
 * The only thing that makes it different from every other granted action
 * is `actionKind: "bleed"`, which `announceEntryAction` now takes; the
 * p. 23 bleed rules (one per minion per turn, prey as target, directed)
 * then apply from the one place that owns them.
 * docs/granted-bleed-and-target-costs-design.md §1
 */
/** "…can equip with the first equipment you find in your library as a +N
 *  stealth equip action" (Vast Wealth) — a granted action whose effect is
 *  a deterministic search (docs/library-search-design.md §4). */
export function searchEquipGrant(
  spec: CardSpec,
): Pick<CardHandler, "actionOptions" | "useActionOption" | "resolveGrantedAction"> {
  const g = spec.permanent?.searchEquipGrant;
  return {
    actionOptions(entry, owner, ctx) {
      if (!g || ctx.window !== "turn.minion") return [];
      // "If you control this minion" — the bearer, and only for the
      // Methuselah who controls them right now (p. 16).
      if (owner.minion === null || ctx.seat !== owner.seat) return [];
      const m = findMinion(ctx.state, owner.minion);
      if (!m || !canAct(m)) return [];
      if (
        entry.grantedActionUses?.some(
          (u) => u.minion === m.id && u.key === "searchEquip",
        )
      ) {
        return [];
      }
      return [
        {
          id: `act:${spec.name}:${entry.card.id}:equip:${m.id}`,
          kind: "useEntryAction",
          label: `${m.name}: equip from your library (${spec.name})`,
          source: entry.card.id,
          minion: m.id,
          params: {},
        },
      ];
    },
    useActionOption(entry, _owner, choice, ops) {
      if (!g) return;
      ops.announceEntryAction(entry, choice.minion, {
        effect: { key: "searchEquip" },
        ...(g.stealth ? { stealth: g.stealth } : {}),
      });
    },
    resolveGrantedAction(_entry, af, ops) {
      if (af.grantedEffect?.key !== "searchEquip") return;
      const g2 = spec.permanent?.searchEquipGrant;
      if (!g2) return;
      searchEquipDeterministic(
        spec,
        { kind: "searchEquip", cardTypes: g2.cardTypes, deterministic: true },
        af.actingSeat,
        af.acting,
        ops,
      );
    },
  };
}

/**
 * The requirement a GRANTED action confers: it "is considered to be an
 * action requiring the listed clan" [LSJ 20080604], and the list is the
 * grant's own WHO — the same filter that decides who may act, so the two
 * cannot disagree. Clans only, by owner decision (2026-10-27): nothing in
 * the pool reads a granted sect, capacity or title. Spread into the
 * `announceEntryAction` args. docs/granted-action-requirements-design.md §3.2
 */
export function grantRequirement(
  who: { clan?: string | string[] } | undefined,
): { requires?: { clans: string[] } } {
  const clan = who?.clan;
  if (clan === undefined) return {};
  return { requires: { clans: Array.isArray(clan) ? [...clan] : [clan] } };
}

/**
 * "<who> can add N counters to this card as a [+M stealth] action" — a
 * granted action whose whole effect is an accumulator (The Gate of
 * Acheron). Pit of Contemplation's identical clause is hand-rolled and
 * deliberately left that way (docs/unlock-tolls-design.md §4); the option
 * id uses the same `:counter:` verb segment so the two spell it alike.
 */
export function permanentCounterGrant(
  spec: CardSpec,
): Pick<CardHandler, "actionOptions" | "useActionOption" | "resolveGrantedAction"> {
  const g = spec.permanent?.counterGrant;
  return {
    actionOptions(entry, owner, ctx) {
      if (!g || ctx.window !== "turn.minion") return [];
      // "<Clan> YOU CONTROL" — the card's controller only.
      const controller = entry.controller ?? owner.seat;
      if (ctx.seat !== controller) return [];
      const out: LegalOption[] = [];
      for (const m of getSeat(ctx.state, controller).minions) {
        if (!canAct(m)) continue;
        if (g.who.kind !== undefined && m.kind !== g.who.kind) continue;
        if (g.who.clan !== undefined && m.clan !== g.who.clan) continue;
        if (g.who.sect !== undefined && m.sect !== g.who.sect) continue;
        if (g.who.minCapacity !== undefined && capacityOf(m) < g.who.minCapacity) continue;
        // Per minion, per action, per copy (p. 20).
        if ((entry.grantedActionUses ?? []).some((u) => u.minion === m.id && u.key === "addCounter")) {
          continue;
        }
        out.push({
          id: `act:${spec.name}:${entry.card.id}:counter:${m.id}`,
          kind: "useEntryAction",
          label: `${m.name}: add a counter to ${spec.name}`,
          source: entry.card.id,
          minion: m.id,
          params: {},
        });
      }
      return out;
    },
    useActionOption(entry, _owner, choice, ops) {
      if (!g) return;
      ops.announceEntryAction(entry, choice.minion, {
        effect: { key: "addCounter" },
        ...(g.stealth ? { stealth: g.stealth } : {}),
        // "Hecata you control with capacity 4 or more can add 1 counter"
        // (The Gate of Acheron): this action requires Hecata.
        ...grantRequirement(g.who),
      });
    },
    resolveGrantedAction(entry, af, ops) {
      if (!g || af.grantedEffect?.key !== "addCounter") return;
      ops.addCounters(entry.card.id, g.amount);
    },
  };
}

export function permanentBleedGrant(
  spec: CardSpec,
): Pick<CardHandler, "actionOptions" | "useActionOption"> {
  const g = spec.permanent?.bleedGrant;
  return {
    actionOptions(entry, owner, ctx) {
      if (!g || ctx.window !== "turn.minion") return [];
      const pool =
        g.who.scope === "bearer"
          ? owner.minion === null
            ? []
            : [findMinion(ctx.state, owner.minion)].filter((m): m is MinionState => !!m)
          : getSeat(ctx.state, owner.seat).minions;
      const out: LegalOption[] = [];
      for (const m of pool) {
        if (m.controller !== ctx.seat) continue;
        if (m.kind !== "vampire" || !canAct(m)) continue;
        // One bleed per minion per turn (p. 20) — the same gate the
        // built-in bleed option uses.
        if (m.bledThisTurn) continue;
        if (g.who.clan !== undefined && m.clan !== g.who.clan) continue;
        if (g.who.sect !== undefined && m.sect !== g.who.sect) continue;
        // The grant's cost is paid at resolution (p. 27); Tainted Vitae's
        // is paid at announcement — the gate asks for both.
        // docs/hunt-success-design.md §3
        const tax = bleedGateBlood(ctx.state, m, preyOf(ctx.state, m.controller));
        if (m.blood < (g.cost?.blood ?? 0) + tax) continue;
        if (getSeat(ctx.state, ctx.seat).pool < (g.cost?.pool ?? 0)) continue;
        // Per minion, per action, per copy (p. 20).
        if ((entry.grantedActionUses ?? []).some((u) => u.minion === m.id && u.key === "bleed")) {
          continue;
        }
        out.push({
          id: `act:${spec.name}:${entry.card.id}:bleed:${m.id}`,
          // Was "useAbility" until 2026-08-31, which routed the option to
          // `handler.useAbility` — a method a granted-action card does not
          // have — so taking the bleed threw. Its test asserted only that
          // the option was OFFERED, which is why nothing caught it.
          kind: "useEntryAction",
          label: `${m.name}: bleed (${spec.name})`,
          source: entry.card.id,
          minion: m.id,
          params: { minion: m.id },
          ...(g.cost ? { cost: g.cost } : {}),
        });
      }
      return out;
    },
    useActionOption(entry, owner, choice, ops) {
      if (!g) return;
      const minion = choice.params["minion"];
      if (!minion) throw new Error(`${spec.name}: no acting minion`);
      ops.announceEntryAction(entry, minion, {
        actionKind: "bleed",
        ...(g.stealth ? { stealth: g.stealth } : {}),
        ...(g.cost ? { cost: g.cost } : {}),
        ...grantRequirement(g.who),
      });
      // "…gets +N bleed if the target Methuselah controls no ready
      // unlocked minions" — evaluated now, at announcement, when the
      // target is fixed (p. 25) and where every other bleed modifier
      // lands (§1).
      const bonus = g.bonusIfTargetHasNoUnlocked;
      const af = ops.action();
      if (bonus && af && af.target !== null) {
        const anyUnlocked = getSeat(ops.state, af.target).minions.some(
          (m) => isReady(m) && !m.locked,
        );
        if (!anyUnlocked) {
          ops.emit({
            type: "BleedAmountModified",
            actionId: af.actionId,
            delta: bonus,
            source: spec.name,
            // Not printed "(limited)", and p. 20's rule is about action
            // modifier CARDS.
            limited: false,
          });
        }
      }
      void owner;
    },
  };
}

export function permanentRushGrant(
  spec: CardSpec,
): Pick<CardHandler, "actionOptions" | "useActionOption"> {
  const g = spec.permanent?.rushGrant;
  const matches = (
    m: MinionState,
    f: {
      kind?: "vampire" | "ally";
      clan?: string | string[];
      notClan?: string;
      sect?: Sect;
    },
  ): boolean => {
    if (f.kind !== undefined && m.kind !== f.kind) return false;
    // A list is the UNION reading ("Tremere or Tremere antitribu").
    if (f.clan !== undefined) {
      const want = Array.isArray(f.clan) ? f.clan : [f.clan];
      if (!want.some((c) => m.clan === c)) return false;
    }
    // "A non-Salubri vampire": an untagged minion is not of that clan.
    if (f.notClan !== undefined && m.clan === f.notClan) return false;
    if (f.sect !== undefined && m.sect !== f.sect) return false;
    return true;
  };
  const actors = (
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ctx: PlayContext,
  ): MinionState[] => {
    if (!g) return [];
    const acting = getSeat(ctx.state, ctx.seat);
    let pool: MinionState[];
    switch (g.who.scope) {
      case "bearer": {
        const b = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
        pool = b ? [b] : [];
        break;
      }
      case "chosen": {
        // One chosen minion (`chosen`), or several: "choose X minions and
        // put this card in play" (Bloodlust). Either can have left play.
        const picked = [...(entry.chosen ? [entry.chosen] : []), ...(entry.chosenMinions ?? [])];
        pool = picked.flatMap((id) => {
          const c = findMinion(ctx.state, id);
          return c ? [c] : [];
        });
        break;
      }
      case "controller":
        // "Vampires YOU CONTROL" means the CARD's controller, which is
        // not the seat holding the bearer when the card sits on somebody
        // else's minion (Hunting the Quarry — "you still control this
        // card", p. 16). docs/round-end-design.md §5
        pool = getSeat(ctx.state, entry.controller ?? owner.seat).minions;
        break;
      default:
        pool = ctx.state.seats.flatMap((s) => (s.ousted ? [] : s.minions));
        break;
    }
    // "Any vampire CONTROLLED BY ANOTHER METHUSELAH" (Blood Hunt): the
    // bearer's own side is not offered the rush. Without the flag it is,
    // as War Party's "any vampire" prints (owner ruling 2026-10-27).
    if (g.who.othersOnly) {
      const b = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      if (b && b.controller === acting.id) return [];
    }
    // Only the seat being asked can act, whatever the card says. An actor
    // who cannot pay "a Ⓓ action that costs 1 blood" (Warrant) is not
    // offered it.
    return pool.filter(
      (m) =>
        m.controller === acting.id &&
        canAct(m) &&
        matches(m, g.who) &&
        m.blood >= (g.cost?.blood ?? 0),
    );
  };
  // The printed target terms, as the ONE predicate reads them — here, as
  // the option is offered, and again at resolution (`startRushCombat`), so
  // a target that stopped qualifying fizzles the action [LSJ 20070411].
  // Until wave 134 a rush granted by a card IN PLAY passed no terms to its
  // action, so Scourge's capacity bound and Templar's "controlled by another
  // Methuselah" were asked only when offered: wave 116 had fixed the ally
  // and crypt rush (`rushGrant`) and not this one.
  // docs/brujah-antitribu-design.md §6
  const targetFilter: RushTargetFilter | null = g
    ? {
        // A printed target kind; none means any minion. Vendetta prints
        // "this vampire" and takes any bearer (owner, §9.5 answer 13).
        targets: g.target.kind ?? "minion",
        ...(g.target.notClan !== undefined ? { notClan: g.target.notClan } : {}),
        // "…with a vampire with capacity 4 or less OR WITH AN ALLY"
        // (Scourge): the bound is on vampires, so an ally passes it.
        ...(g.target.vampireMaxCapacity !== undefined
          ? { vampireMaxCapacity: g.target.vampireMaxCapacity }
          : {}),
        // "…a ready vampire CONTROLLED BY ANOTHER METHUSELAH" (Templar).
        ...(g.target.othersOnly ? { othersOnly: true } : {}),
      }
    : null;
  const targets = (
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    actor: MinionState,
    state: GameState,
  ): MinionState[] => {
    if (!g || !targetFilter) return [];
    if (g.target.scope === "bearer") {
      const b = owner.minion === null ? null : findMinion(state, owner.minion);
      // Secure Haven protects the bearer too (owner, §9.5 answer 12): Blood
      // Hunt's, Haven Uncovered's and Vendetta's rushes are other
      // Methuselahs' actions like any other.
      return b &&
        b.id !== actor.id &&
        isReady(b) &&
        rushTargetOk(state, actor, b, targetFilter) &&
        !untargetableBy(b, actor.controller, actor)
        ? [b]
        : [];
    }
    // "Your prey" is the card controller's prey (§3).
    const seats =
      g.target.scope === "prey"
        ? [getSeat(state, preyOf(state, entry.controller ?? owner.seat))]
        : state.seats.filter((s) => !s.ousted);
    const out: MinionState[] = [];
    for (const s of seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.id === actor.id || !isReady(m)) continue;
        if (!rushTargetOk(state, actor, m, targetFilter)) continue;
        // "…cannot be the target of other Methuselahs' actions" (Secure
        // Haven). The hand rush (`enumerateRushTargets`) always asked; this
        // granted one never did, so Archon could rush into a Secure Haven.
        if (untargetableBy(m, actor.controller, actor)) continue;
        out.push(m);
      }
    }
    return out;
  };
  const stealthFor = (target: MinionState, actor: MinionState): number => {
    let n = g?.stealth ?? 0;
    for (const r of g?.stealthByTarget ?? []) {
      if (r.clan !== undefined && target.clan !== r.clan) continue;
      if (r.sect !== undefined && target.sect !== r.sect) continue;
      n += r.delta;
    }
    // "Vampires with Auspex [aus] get +1 stealth on that action" (Rogue) —
    // the actor's derived disciplines, at either level.
    for (const r of g?.stealthByActor ?? []) {
      if (disciplinesOf(actor)[r.discipline] !== undefined) n += r.delta;
    }
    return n;
  };
  return {
    actionOptions(entry, owner, ctx) {
      if (!g) return [];
      if (ctx.window !== "turn.minion") return [];
      // "[pre] … may enter combat with any minion" — the inferior Enrage
      // grants it, the superior on the same card in play does not.
      if (g.requiresTag !== undefined && !entry.tags.includes(g.requiresTag)) return [];
      const tf = ctx.state.frames[0];
      if (g.whileMarked && !(tf?.kind === "turn" && owner.minion !== null && tf.redListMarked?.includes(owner.minion))) {
        return [];
      }
      const options: LegalOption[] = [];
      for (const actor of actors(entry, owner, ctx)) {
        if (g.oncePerTurnPerVampire && tf?.kind === "turn" && tf.redListActed?.includes(actor.id)) continue;
        // One use per minion per copy per turn (p. 20).
        if (
          entry.grantedActionUses?.some(
            (u) => u.minion === actor.id && u.key === "enterCombat",
          )
        ) {
          continue;
        }
        for (const t of targets(entry, owner, actor, ctx.state)) {
          options.push({
            id: `act:${spec.name}:${entry.card.id}:rush:${actor.id}:${t.id}`,
            kind: "useEntryAction",
            label: `${actor.name}: enter combat with ${t.name} (${spec.name})`,
            source: entry.card.id,
            minion: actor.id,
            params: { target: t.id },
            entersCombat: true,
            ...(g.cost ? { cost: g.cost } : {}),
          });
        }
      }
      return options;
    },
    useActionOption(entry, _owner, choice, ops) {
      const target = choice.params["target"];
      if (!target) throw new Error(`${spec.name}: no rush target`);
      const args: Parameters<EngineOps["announceEntryAction"]>[2] = {
        targetMinion: target,
      };
      const stealth = stealthFor(getMinion(ops.state, target), getMinion(ops.state, choice.minion));
      if (stealth !== 0) args.stealth = stealth;
      if (g?.cost) args.cost = g.cost;
      // The same terms the option was offered on, asked again at resolution.
      // "Your prey" too: the card controller's prey, whom an oust during
      // the action can change.
      if (targetFilter) {
        args.rushTargetFilter =
          g?.target.scope === "prey"
            ? { ...targetFilter, preyOfSeat: entry.controller ?? _owner.seat }
            : targetFilter;
      }
      // Spent at ANNOUNCEMENT: "perform this action" is the attempt (p. 41).
      if (g?.oncePerTurnPerVampire) {
        const tf = ops.state.frames[0];
        if (tf?.kind === "turn") tf.redListActed = [...(tf.redListActed ?? []), choice.minion];
      }
      ops.announceEntryAction(entry, choice.minion, { ...args, ...grantRequirement(g?.who) });
      // "Vampires you control can BURN THIS CARD to attempt to enter
      // combat with the attached minion" (Hunting the Quarry) — the
      // grant spends the card that offers it, at ANNOUNCEMENT, because
      // the card is the price of trying rather than of succeeding.
      if (g?.burnsCard) ops.burnPermanent(entry.card.id);
    },
  };
}

/**
 * "Burn this card if it has no blood."
 *
 * ONE PLACE, called after every change a `bloodStore` makes to its own
 * counters — the controller's draw-down, the mandatory unlock drip and
 * the raid all empty the card by different doors, and the rule is the
 * same at each. Never called at put-in-play, which is what lets
 * Powerbase: New York enter empty and survive
 * (docs/blood-banking-locations-design.md §3).
 */
function settleBloodStore(spec: CardSpec, entry: PermanentInPlay, ops: EngineOps): void {
  if (!spec.permanent?.bloodStore?.burnWhenEmpty) return;
  if ((entry.counters ?? 0) > 0) return;
  ops.burnPermanent(entry.card.id);
}

export function vulnerableGrant(
  spec: CardSpec,
): Pick<CardHandler, "actionOptions" | "useActionOption" | "resolveGrantedAction"> {
  const v = spec.permanent?.vulnerableTo;
  const stealthFor = (m: MinionState): number => {
    let extra = 0;
    for (const r of v?.stealthFor ?? []) {
      if (r.clan !== undefined && m.clan !== r.clan) continue;
      if (r.sect !== undefined && m.sect !== r.sect) continue;
      // "TITLED vampires get +1 stealth on that action" (Powerbase:
      // Barranquilla) — printed or card-granted, the same `m.title` the
      // `who.titled` filter four lines down already reads.
      if (r.titled && m.title == null) continue;
      extra += r.delta;
    }
    return extra;
  };
  const political = v?.via === "politicalAction";
  // The granted action's effect key, which is also what the engine records
  // as the per-minion use (p. 20). The use check compared against
  // `burnCard` for every outcome, so it never matched any other — one
  // derivation for both readers now (docs/brujah-antitribu-design.md §9.3).
  const effectKey = political
    ? "referendumBurn"
    : v?.actionsToBurn !== undefined
      ? "countTowardBurn"
      : v?.outcome === "steal"
        ? "stealCard"
        : v?.outcome === "shuffleIntoLibrary"
          ? "shuffleCard"
          : v?.outcome === "burnCounters"
            ? "stripCounters"
            : v?.outcome === "takeCounters"
              ? "takeCounters"
              : v?.outcome === "addCounter"
                ? "addCounterToCard"
                : "burnCard";
  const eligible = (
    state: GameState,
    m: MinionState,
    ownerSeat: SeatId,
    bearer: MinionId | null,
  ): boolean => {
    const who = v?.who;
    if (!canAct(m)) return false;
    // "Vampires can call a referendum…" — only vampires call political
    // actions (p. 10), one per vampire per turn (p. 24).
    if (political && (m.kind !== "vampire" || m.calledPoliticalThisTurn)) return false;
    // "Primogen cannot attempt political actions" (Beyond Reproach) —
    // asked at all THREE political enumerators, because the last time a
    // gate went into one of them the siblings went without.
    if (political && auraBlocksPolitical(state, m)) return false;
    if (!who) return true;
    if (who.excludeBearer && m.id === bearer) return false;
    if (who.bearerOnly && m.id !== bearer) return false;
    if (who.kind !== undefined && m.kind !== who.kind) return false;
    if (who.clan !== undefined && m.clan !== who.clan) return false;
    // "Non-Ravnos minions": an untagged minion is not of that clan, so it
    // qualifies (allies have no clan at all).
    if (who.notClan !== undefined && m.clan === who.notClan) return false;
    if (who.sect !== undefined && m.sect !== who.sect) return false;
    if (who.minCapacity !== undefined && capacityOf(m) < who.minCapacity) return false;
    // "TITLED vampires can call a referendum…" — printed or granted, both
    // of which land on `m.title`.
    if (who.titled && m.title == null) return false;
    if (who.othersOnly && m.controller === ownerSeat) return false;
    // "CHANGELING allies" — a printed sub-type, carried by the tags of the
    // minion's own card entry. No V5 ally has this tag, so the clause
    // correctly enumerates nothing (docs/politics-locations-design.md §5).
    if (who.tag !== undefined && !m.attached.some((p) => p.tags.includes(who.tag!))) {
      return false;
    }
    return true;
  };
  return {
    actionOptions(entry, owner, ctx) {
      if (!v) return [];
      if (ctx.window !== "turn.minion") return [];
      // Enumerated for the acting seat, whoever controls the card.
      const acting = getSeat(ctx.state, ctx.seat);
      const verb = vulnerableVerb(v.outcome, political);
      const options: LegalOption[] = [];
      for (const m of acting.minions) {
        if (!eligible(ctx.state, m, owner.seat, owner.minion)) continue;
        if (v.cost?.blood !== undefined && m.blood < v.cost.blood) continue;
        if (v.cost?.pool !== undefined && acting.pool < v.cost.pool) continue;
        if (
          entry.grantedActionUses?.some(
            (u) => u.minion === m.id && u.key === effectKey,
          )
        ) {
          continue;
        }
        options.push({
          // The verb segment keeps this distinct from a card's other
          // granted actions (Pit of Contemplation grants two).
          id: `act:${spec.name}:${entry.card.id}:${verb}:${m.id}`,
          kind: "useEntryAction",
          label: political
            ? `${m.name}: call a referendum to burn ${spec.name} (${owner.seat}'s)`
            : `${m.name}: ${verb} ${spec.name} (${owner.seat}'s)`,
          source: entry.card.id,
          minion: m.id,
          params: {},
          ...(v?.cost ? { cost: v.cost } : {}),
        });
      }
      return options;
    },
    useActionOption(entry, _owner, choice, ops) {
      if (!v) return;
      const actor = getMinion(ops.state, choice.minion);
      const args: Parameters<EngineOps["announceEntryAction"]>[2] = political
        ? {
            // A political action is UNDIRECTED (p. 24) — anyone may block
            // it — so no `targetPermanent`, even though the card it aims
            // at is the one granting the action. The referendum, not the
            // action's success, decides the card's fate.
            effect: { key: "referendumBurn" },
            political: true,
            referendumSource: {
              cardName: spec.name,
              cardInstanceId: entry.card.id,
              fromCardInPlay: true,
            },
          }
        : {
            effect: { key: effectKey },
            // An UNDIRECTED grant passes no `targetPermanent` — that field
            // is what makes an action directed at the card's controller
            // when they are somebody else, and Heartblood of the Clan
            // prints no Ⓓ. The resolve is handed the entry either way.
            ...(v.undirected === true ? {} : { targetPermanent: entry.card.id }),
          };
      const stealth = (v.stealth ?? 0) + stealthFor(actor);
      if (stealth !== 0) args.stealth = stealth;
      if (v.cost) args.cost = v.cost;
      ops.announceEntryAction(entry, choice.minion, { ...args, ...grantRequirement(v.who) });
    },
    resolveGrantedAction(entry, af, ops) {
      // The political variant burns nothing on success: the referendum it
      // just called is what decides (docs/pool-drain-design.md §6).
      if (af.grantedEffect?.key === "referendumBurn") return;
      if (af.grantedEffect?.key === "stealCard") {
        // Control moves to the acting minion's controller (p. 16); the
        // card stays in play with its counters and lock state.
        ops.changePermanentControl(entry.card.id, af.actingSeat);
        return;
      }
      if (af.grantedEffect?.key === "shuffleCard") {
        ops.shuffleIntoLibrary(entry.card.id);
        return;
      }
      if (af.grantedEffect?.key === "countTowardBurn") {
        // "Any vampire(s) can burn this card with two +1 stealth actions"
        // (Pulled Fangs): the counter records one of the two; the second
        // burns the card [ANK 20170202-2].
        ops.addCounters(entry.card.id, 1);
        if ((entry.counters ?? 0) >= (v?.actionsToBurn ?? 1)) ops.burnPermanent(entry.card.id);
        return;
      }
      if (af.grantedEffect?.key === "addCounterToCard") {
        // "Any Assamite can ADD 1 BLOOD to this card as an action"
        // (Heartblood of the Clan). The blood comes off the acting vampire
        // — the cost `v.cost.blood` already took it at resolution (p. 27) —
        // and lands on the card as a counter; p. 5 says the two are the
        // same physical thing.
        ops.addCounters(entry.card.id, 1);
        return;
      }
      if (af.grantedEffect?.key === "stripCounters") {
        // "Burn ALL THE COUNTERS from this card" (Powerbase: Madrid) — the
        // card survives. Legal against an empty card, and then it does
        // nothing: the printed clause names no precondition (§5).
        ops.removeCounters(entry.card.id, entry.counters ?? 0);
        return;
      }
      if (af.grantedEffect?.key === "takeCounters") {
        // "Move ALL the blood on this card to his or her controller's
        // pool" (the Powerbase raid) — the counters go somewhere, which is
        // the whole difference from `stripCounters` beside it. Legal
        // against an empty card and then worth nothing, exactly as the
        // printed clause names no precondition.
        const taken = entry.counters ?? 0;
        if (taken > 0) {
          ops.removeCounters(entry.card.id, taken);
          ops.emit({ type: "PoolGained", seat: af.actingSeat, amount: taken });
        }
        // "Burn this card if it has no blood" — the store's own rule, run
        // through the one helper, because a raid empties the card by the
        // same door its controller does (design §3).
        settleBloodStore(spec, entry, ops);
        return;
      }
      if (af.grantedEffect?.key !== "burnCard") return;
      // "…if that action is successful, this Anarch is locked and does
      // not unlock as normal during their next unlock phase" (Stolen
      // Police Cruiser) — read BEFORE the burn, since the bearer is only
      // findable through the entry (the Rewilding ordering lesson).
      const penalty = v?.bearerPenalty;
      if (penalty) {
        const bearer = bearerOf(ops.state, entry.card.id);
        if (bearer) {
          if (penalty.lock && !bearer.locked) {
            ops.emit({ type: "MinionLocked", minion: bearer.id });
          }
          if (penalty.skipNextUnlock) bearer.skipNextUnlock = true;
        }
      }
      // "This minion may burn this card AND UNLOCK as a Ⓓ action" (Burden
      // the Mind) — read BEFORE the burn, like the penalty above, because
      // the bearer is only findable through the entry.
      if (v?.unlockBearerOnBurn === true) {
        const bearer = bearerOf(ops.state, entry.card.id);
        if (bearer?.locked === true) {
          ops.emit({ type: "MinionUnlocked", minion: bearer.id });
        }
      }
      // "…that inflicts 1 unpreventable environmental damage on acting
      // vampires" (the Path masters). VAMPIRES: an ally may take the
      // action and pays nothing for it, which is what the card says.
      const hurt = v?.actorDamage;
      if (hurt) {
        const actor = findMinion(ops.state, af.acting);
        if (actor && actor.kind === "vampire") {
          ops.damageAfterAction(actor.id, hurt.amount, hurt.aggravated === true);
        }
      }
      ops.burnPermanent(entry.card.id);
    },
  };
}

/**
 * "Once each turn, a Sabbat vampire can call a referendum to have their
 * controller gain 2 pool as a +1 stealth political action" (Black Forest
 * Base) — a granted POLITICAL action with an ordinary payout.
 *
 * Everything the burn version (`vulnerableTo.via: "politicalAction"`)
 * proved out is reused: `announceEntryAction` with `political: true`
 * (undirected, one per vampire per turn, p. 24) and a `referendumSource`
 * carrying `fromCardInPlay`, which is how a card in play tells its own
 * referendums apart. docs/politics-locations-design.md §5
 */
export function politicalGrant(
  spec: CardSpec,
): Pick<CardHandler, "actionOptions" | "useActionOption" | "applyReferendum"> {
  const g = spec.permanent?.politicalGrant;
  return {
    actionOptions(entry, owner, ctx) {
      if (!g) return [];
      if (ctx.window !== "turn.minion") return [];
      if (g.oncePerTurn && entry.usedThisTurn) return [];
      const options: LegalOption[] = [];
      for (const m of getSeat(ctx.state, ctx.seat).minions) {
        // Only vampires call political actions (p. 10), one per vampire
        // per turn (p. 24).
        if (m.kind !== "vampire" || !canAct(m) || m.calledPoliticalThisTurn) continue;
        if (auraBlocksPolitical(ctx.state, m)) continue;
        if (g.who?.clan !== undefined && m.clan !== g.who.clan) continue;
        if (g.who?.sect !== undefined && m.sect !== g.who.sect) continue;
        if (g.who?.minCapacity !== undefined && capacityOf(m) < g.who.minCapacity) continue;
        if (g.who?.self && m.id !== owner.minion) continue;
        options.push({
          id: `act:${spec.name}:${entry.card.id}:referendum:${m.id}`,
          kind: "useEntryAction",
          label: `${m.name}: call a referendum (${spec.name})`,
          source: entry.card.id,
          minion: m.id,
          params: {},
        });
      }
      return options;
    },
    useActionOption(entry, _owner, choice, ops) {
      if (!g) return;
      if (g.oncePerTurn) entry.usedThisTurn = true;
      const args: Parameters<EngineOps["announceEntryAction"]>[2] = {
        effect: { key: "politicalGrant" },
        political: true,
        referendumSource: {
          cardName: spec.name,
          cardInstanceId: entry.card.id,
          fromCardInPlay: true,
        },
      };
      if (g.stealth) args.stealth = g.stealth;
      ops.announceEntryAction(entry, choice.minion, { ...args, ...grantRequirement(g.who) });
    },
    applyReferendum(frame, ops) {
      if (!g) return;
      // "…to have THEIR CONTROLLER gain 2 pool": the Sabbat vampire is the
      // acting minion, so its controller is the calling seat.
      if (g.effect.gainPool > 0) {
        ops.emit({ type: "PoolGained", seat: frame.caller, amount: g.effect.gainPool });
      }
      // "…to give YOU +1 hand size until the end of the game" (Benjamin
      // Rose): "you" is his controller, the calling seat.
      if (g.effect.handSizeForGame && frame.cardInstanceId) {
        ops.addHandSizeBonus({
          seat: frame.caller,
          amount: g.effect.handSizeForGame,
          scope: "game",
          cardName: spec.name,
          cardId: frame.cardInstanceId,
        });
      }
    },
  };
}

function makeMasterOption(
  spec: CardSpec,
  card: CardInstance,
  params: Record<string, string>,
  label: string,
): LegalOption {
  const extras = Object.values(params);
  return {
    id: playOptionId(spec.name, null, ...extras, card.id),
    kind: "playCard",
    label: `${spec.name} — ${label}`,
    card: card.id,
    name: spec.name,
    minion: null,
    mode: null,
    params,
  };
}

/** Equipment: played as an equip action (undirected, +1 stealth, p. 20);
 *  attaches to the acting minion on success, burned if blocked. */
function compileEquipment(spec: CardSpec): CardHandler {
  const handler: CardHandler = {
    name: spec.name,
    bloodCost: spec.bloodCost,
    poolCost: spec.poolCost ?? 0,
    isActionCard: true,
    isEquipment: true,
    permanentStatics: spec.permanent?.statics ?? {},
    // The exclusive key rides in the tags, because that is what the
    // "already has one" test reads (Living Manse).
    permanentTags: [
      ...(spec.permanent?.tags ?? []),
      ...(spec.permanent?.exclusiveKey ? [spec.permanent.exclusiveKey] : []),
    ],

    options(card, ctx) {
      if (ctx.window !== "turn.minion") return refuseAll(ctx, "window");
      const seat = getSeat(ctx.state, ctx.seat);
      if (spec.unique && seatControlsCopy(ctx.state, ctx.seat, spec.name)) {
        return refuseAll(ctx, "limit", "unique, already in play");
      }
      const vehicle = (spec.permanent?.tags ?? []).includes("vehicle");
      const options: LegalOption[] = [];
      for (const m of seat.minions) {
        if (!canAct(m)) {
          refuse(ctx, "actor");
          continue;
        }
        if (m.playedSinceUnlock.includes(spec.name)) {
          refuse(ctx, "limit", "once per turn");
          continue;
        }
        // "This ally cannot have or use equipment" (Bone Shambler,
        // Gravebound Drone) — a gate on OPTIONS: it is never offered as a
        // bearer, which is both halves of "have or use" at once.
        if (cannotBeEquipped(m, "equipment")) {
          refuse(ctx, "barred", m.name);
          continue;
        }
        // "A minion can have only one vehicle" (Sport Bike).
        if (vehicle && m.attached.some((p) => p.tags.includes("vehicle"))) {
          refuse(ctx, "limit", "one vehicle per minion");
          continue;
        }
        // "Requires a Tzimisce" / "Requires an Anarch". THIS COMPILER NEVER
        // ASKED — the third instance of the `meetsRequirements` bug (after
        // the modifier/reaction loop and `requiresControlledTitle`), and it
        // left the requirement lines on Shilmulo Tarot, Treasured Samadji
        // and Stolen Police Cruiser unenforced. Nothing asserted it, and
        // the fuzz structurally cannot see a too-permissive option list.
        if (refused(ctx, requirementRefusal(m, spec))) continue;
        // "A vampire can have only one Living Manse" — equipment reached
        // play through this branch without ever consulting `exclusiveKey`,
        // which until now no equipment card carried.
        const exKey = spec.permanent?.exclusiveKey;
        if (exKey !== undefined && m.attached.some((p) => p.tags.includes(exKey))) {
          refuse(ctx, "limit", "one per minion");
          continue;
        }
        const mode = spec.modes[0] ?? { level: "basic" as const, discipline: null, effects: [] };
        // Per minion, because a play-cost modifier can name one of them
        // (docs/play-cost-design.md §3).
        const cost = costOf(spec, ctx, m, mode);
        // "Only a Methuselah with enough pool can play a card with a pool
        // cost" (p. 9); paid at resolution for action cards. Counters on
        // a cost source (Ravnos Cache) count toward affording it.
        for (const split of paymentSplits(ctx, m, cost, "equipment")) {
          if (m.blood < split.blood || seat.pool < split.pool) {
            refuse(
              ctx,
              "cost",
              seat.pool < split.pool ? `${split.pool} pool` : `${split.blood} blood`,
            );
            continue;
          }
          options.push(makeOption(spec, card, m, mode, split.params));
        }
      }
      return options;
    },

    resolve(play, ops) {
      // The equip action: undirected, +1 stealth by default (p. 20).
      ops.announceCardAction(play, {
        actionKind: "cardEffect",
        // "…with an ADDITIONAL +1 stealth" (Unlicensed Taxicab) sits on
        // top of the equip action's own +1.
        inherentStealth: 1 + (spec.permanent?.extraEquipStealth ?? 0),
      });
    },
  };
  addWeaponAbilities(spec, handler);
  return handler;
}

/**
 * What a WEAPON lets its bearer do (docs/weapons-design.md) — the strike,
 * its maneuver, the sniper's long range, the keyword cancel and the
 * unlock-on-kill rider, data-driven from `spec.weapon`.
 *
 * This lived INSIDE `compileEquipment` until wave 55, which is the only
 * reason "a combat card that becomes a weapon" needed a bespoke handler
 * for its strike (Weighted Walking Stick's doc comment says so in as many
 * words). Nothing about a weapon's abilities is particular to the
 * equipment card type: what a weapon does is a question about the ENTRY
 * IN PLAY, and the card that put it there is not part of it.
 * docs/armed-mid-combat-design.md §1
 *
 * It COMPOSES rather than assigns, the way `addEquipmentAbilities` does —
 * a combat card that becomes a weapon already has ability options of its
 * own, and assigning over `abilityOptions` is how the `choiceByKey`
 * family of bugs starts.
 */
function addWeaponAbilities(spec: CardSpec, handler: CardHandler): void {
  const w = spec.weapon;
  if (w) {
    // What this weapon would inflict with a regular strike against a
    // generic opponent [RTR 19980623] — the only thing anyone asks a
    // weapon still sitting in a hand (Concealed Weapon, §4). A
    // combat-ends strike inflicts nothing; a strength-based weapon is
    // measured off the base 1 strength, because no bonus counts
    // [LSJ 20020821].
    handler.weaponProfile = {
      damage: w.combatEndsStrike ? 0 : (w.damage ?? 1 + (w.handBonus ?? 0)),
      aggravated: w.aggravated,
      ranged: w.ranged,
    };
    // The weapon's STRIKE, as opposed to the measure above. "Strike: hand
    // strike OR USE A MELEE WEAPON STRIKE at +N damage" (Anticipation, Undead
    // Strength, Brute Force) has to build that weapon's own strike and add N
    // — and the engine had no way to see it, so it built a bare
    // strength-plus-N strike and the weapon's own damage was dropped.
    // docs/bigger-strikes-design.md §3
    handler.weaponStrike = {
      damage: w.damage ?? null,
      handBonus: w.handBonus ?? 0,
      ranged: w.ranged,
      aggravated: w.aggravated,
    };
    const priorOptions = handler.abilityOptions?.bind(handler);
    const priorUse = handler.useAbility?.bind(handler);
    const priorEnded = handler.onCombatEnded?.bind(handler);
    // "If bearer has another Beretta 9mm" — the printed alternative profile,
    // asked of the bearer on every read (§1 of keepers-of-tradition-design).
    const base = w;
    const pairedOn = (entryId: string, minion: MinionId | null, state: GameState): boolean => {
      if (!base.pairedWithAnother || minion === null) return false;
      const bearer = findMinion(state, minion);
      return (
        bearer?.attached.some((p) => p.card.name === spec.name && p.card.id !== entryId) ?? false
      );
    };
    const profileOf = (entryId: string, minion: MinionId | null, state: GameState) =>
      pairedOn(entryId, minion, state)
        ? { ...base, damage: base.pairedWithAnother!.damage, maneuverPerCombat: true }
        : base;
    const weaponOptions: NonNullable<CardHandler["abilityOptions"]> = (entry, owner, ctx) => {
      const w = profileOf(entry.card.id, owner.minion, ctx.state);
      const paired = pairedOn(entry.card.id, owner.minion, ctx.state);
      const cf = ctx.combat;
      if (!cf || owner.minion === null) return [];
      const side =
        cf.acting === owner.minion
          ? ("acting" as const)
          : cf.opposing === owner.minion
            ? ("opposing" as const)
            : null;
      if (!side) return [];
      // A weapon offered to EVERY seat (Meat Hook's destroy strike, which
      // the opposing vampire may make) is still USED only by its bearer's
      // controller.
      if (findMinion(ctx.state, owner.minion)?.controller !== ctx.seat) return [];
      // "The opposing minion cannot use equipment" (Terror Frenzy).
      if (cf.restrict[side].equipment) return [];
      // "…NOT USABLE THE ROUND IT IS PUT IN PLAY" (Molotov Cocktail). The
      // maneuver goes with the strike: [LSJ 20021028] says a weapon's
      // optional maneuver cannot be used if its strike cannot be, so this
      // sits above every option this weapon offers, not just the strike.
      if (w.notUsableAttachRound && entry.attachedRound === cf.round) return [];
      const maneuverLimit = w.maneuversPerCombat ?? (w.maneuverPerCombat ? 1 : 0);
      if (maneuverLimit > 0 && ctx.window === "combat.range") {
        if (cf.awaiting !== side) return [];
        // A weapon's maneuver is a maneuver: a bar on the direction applies
        // to it as to any other (Terror Frenzy, Drawing Out the Beast).
        if (maneuverBarred(cf, side)) return [];
        // One weapon per side, but that weapon may have more than one.
        const spentByThis = cf.weaponManeuversUsed?.[entry.card.id] ?? 0;
        const sideSlot = cf.usedWeaponManeuver[side];
        // A paired Beretta may follow ANOTHER Beretta's maneuver from an
        // earlier round — "only one Beretta 9mm to maneuver each round" —
        // but never any other weapon's, and never in the same round.
        const slotIsSibling =
          paired &&
          sideSlot !== null &&
          findMinion(ctx.state, owner.minion)?.attached.find((p) => p.card.id === sideSlot)?.card
            .name === spec.name;
        if (sideSlot !== null && sideSlot !== entry.card.id && !slotIsSibling) return [];
        if (paired && cf.usedThisRound.includes(`maneuver:${spec.name}`)) return [];
        if (spentByThis >= maneuverLimit) return [];
        // "…only usable to get to CLOSE RANGE" (Blade of Bellona): a
        // maneuver flips the range, so only a long round can reach close.
        if (w.maneuverToCloseOnly && cf.range !== "long") return [];
        return [
          {
            id: `ability:${spec.name}:${entry.card.id}:maneuver`,
            kind: "useAbility",
            label: `${spec.name}: maneuver (commits the weapon's strike)`,
            source: entry.card.id,
            params: { action: "maneuver" },
          },
        ];
      }
      if (ctx.window === "combat.chooseStrike") {
        // WHOSE STRIKE IS IT — the engine's `nextStriker` rule, not a
        // guess. "`strikes.acting === null` means it is the acting side's
        // turn" is true in a normal round and WRONG in an additional
        // sub-round, where only the minions with additional strikes
        // strike (p. 32) and a non-participant's `strikes[side]` stays
        // null for the whole sub-round. That made a weapon offer nothing
        // to the one side that was actually striking — and when that
        // weapon had also COMMITTED the strike (the AK-47 rider), the
        // hand strike was barred too and the striker had no legal option
        // at all. The fuzz found it as an empty option list.
        const participates = (s: "acting" | "opposing"): boolean =>
          cf.strikeRound === "normal" || cf.additionalStrikes[s] > 0;
        const chooser =
          participates("acting") && cf.strikes.acting === null
            ? "acting"
            : participates("opposing") && cf.strikes.opposing === null
              ? "opposing"
              : null;
        if (chooser !== side || cf.strikes[side] !== null) return [];
        const committed = cf.committedStrike[side];
        if (committed !== null && committed !== entry.card.id) return [];
        // "Strikes that are not hand strikes cannot be used this round"
        // (Immortal Grapple) — a weapon strike is not one.
        if (cf.handStrikesOnly) return [];
        // "Strike: 2R damage, ONLY USABLE AT LONG RANGE" (Sniper Rifle) —
        // a gate on options (§3).
        if (w.onlyAtLongRange && cf.range !== "long") return [];
        // "Only usable AFTER THE FIRST ROUND of combat" (RPG Launcher) —
        // rounds are 1-based, so the first round is the one to exclude.
        if (w.notFirstRound && cf.round <= 1) return [];
        // "…only usable once each combat/round". By CARD INSTANCE, per
        // the ruling that a second copy allows a second use
        // [ANK 20230316] — both markers are already instance-keyed.
        if (w.usableOnce === "combat" && cf.usedThisCombat.includes(entry.card.id)) return [];
        if (w.usableOnce === "round" && cf.usedThisRound.includes(entry.card.id)) return [];
        // "NOT USABLE AGAINST a vampire with Celerity, an ally, or a
        // retainer" (Waxen Poetica) — read from the opposing minion, and
        // a gate on the option rather than a fizzle, so the bearer is
        // never asked to spend a one-shot on a strike that does nothing.
        // A retainer is not a combatant in this engine, so the clause's
        // third case can never arise and is not tested for.
        const nua = w.notUsableAgainst;
        if (nua) {
          const foe = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
          if (!foe) return [];
          if (nua.allies && foe.kind === "ally") return [];
          if ((nua.disciplines ?? []).some((d) => disciplinesOf(foe)[d] !== undefined)) return [];
        }
        const dmg = w.combatEndsStrike
          ? "combat ends"
          : w.damage === null
            ? `strength+${w.handBonus ?? 0}`
            : `${w.damage}${w.ranged ? "R" : ""}`;
        return [
          {
            id: `ability:${spec.name}:${entry.card.id}:strike`,
            kind: "useAbility",
            label: `${spec.name}: strike (${dmg}${w.aggravated && !w.combatEndsStrike ? " aggravated" : ""})`,
            source: entry.card.id,
            params: { action: "strike" },
          },
        ];
      }
      // "If the bearer BLOCKS, they can, before range is determined, set
      // the range for the first round to long, and their initial strike
      // that round must be with this weapon" (Sniper Rifle, §3).
      if (
        w.blockSetsLongRange &&
        ctx.window === "combat.beforeRange" &&
        cf.fromBlock &&
        cf.round === 1 &&
        cf.range !== "long" &&
        // The BEARER must be the one who blocked — the blocker is the
        // opposing side of an action's combat.
        side === "opposing"
      ) {
        return [
          {
            id: `ability:${spec.name}:${entry.card.id}:snipe`,
            kind: "useAbility",
            label: `${spec.name}: set the range to long (commits this weapon's strike)`,
            source: entry.card.id,
            params: { action: "snipe" },
          },
        ];
      }
      // "Once each combat, burn N blood to cancel a <keyword> card as it
      // is played by the OPPOSING minion" (Sword of the Archangel, §5).
      const ck = w.cancelKeywordCard;
      if (ck && ctx.window === "card.asPlayed") {
        const bearer = findMinion(ctx.state, owner.minion);
        const pending = ctx.pendingCard;
        const foe = side === "acting" ? cf.opposing : cf.acting;
        if (
          bearer &&
          pending &&
          pending.minion === foe &&
          (pending.keywords ?? []).some((k) => ck.keywords.includes(k)) &&
          bearer.blood >= ck.blood &&
          !cf.usedThisCombat.includes(entry.card.id)
        ) {
          return [
            {
              id: `ability:${spec.name}:${entry.card.id}:cancelkw`,
              kind: "useAbility",
              label: `${spec.name}: burn ${ck.blood} blood to cancel ${pending.card.name}`,
              source: entry.card.id,
              params: { action: "cancelKeyword" },
            },
          ];
        }
      }
      return [];
    };
    // "At close range, a vampire with Potence [pot] may destroy this weapon
    // as a strike with first strike that costs 1 blood" (Meat Hook). Offered
    // to whichever COMBATANT is choosing a strike — the bearer or the
    // opposing minion (owner answer, tremere-antitribu-design §5 item 3) —
    // so the card's abilities reach every seat and this enumerator decides
    // who. docs/tremere-antitribu-design.md §8
    const destroyOptions: NonNullable<CardHandler["abilityOptions"]> = (entry, owner, ctx) => {
      const ds = w.destroyStrike;
      const cf = ctx.combat;
      if (!ds || !cf || owner.minion === null || ctx.window !== "combat.chooseStrike") return [];
      // The hook must be on a combatant: it is destroyed AS A STRIKE.
      if (cf.acting !== owner.minion && cf.opposing !== owner.minion) return [];
      if (cf.range !== "close") return [];
      // Whose strike it is — the same rule the weapon strike reads above.
      const participates = (s: "acting" | "opposing"): boolean =>
        cf.strikeRound === "normal" || cf.additionalStrikes[s] > 0;
      const chooser =
        participates("acting") && cf.strikes.acting === null
          ? ("acting" as const)
          : participates("opposing") && cf.strikes.opposing === null
            ? ("opposing" as const)
            : null;
      if (!chooser) return [];
      const striker = findMinion(ctx.state, chooser === "acting" ? cf.acting : cf.opposing);
      if (!striker || striker.controller !== ctx.seat) return [];
      // "A VAMPIRE with Potence" — not an ally that plays as one.
      if (striker.kind !== "vampire" || disciplinesOf(striker)[ds.discipline] === undefined) return [];
      if (striker.blood < ds.blood) return [];
      // A strike committed to a weapon must be made with it (.44 ruling),
      // and "strikes that are not hand strikes cannot be used" (Immortal
      // Grapple) bars this one as it bars a weapon's.
      if (cf.committedStrike[chooser] !== null) return [];
      if (cf.handStrikesOnly) return [];
      return [
        {
          id: `ability:${spec.name}:${entry.card.id}:destroy:${striker.id}`,
          kind: "useAbility",
          label: `${spec.name}: ${striker.name} destroys it as a strike (first strike, ${ds.blood} blood)`,
          source: entry.card.id,
          params: { action: "destroy", striker: striker.id },
        },
      ];
    };
    if (w.destroyStrike) handler.abilityAnySeat = true;
    // The cancel acts inside another card's as-played period, which p. 7
    // otherwise reserves for cancels and wakes — the Meditative Grove
    // opt-in.
    if (w.cancelKeywordCard) handler.abilityInAsPlayed = true;
    // "Once each turn, if the opposing vampire is burned DURING THIS
    // WEAPON'S STRIKE RESOLUTION and the bearer remains ready, the bearer
    // can unlock at the end of combat" (§6). Fired after the pop, so the
    // "remains ready" test is read then — the bearer can die later in the
    // same combat.
    if (w.unlockOnKill || w.burnAtEndOfCombat) {
      handler.onCombatEnded = (entry, owner, info, ops) => {
        priorEnded?.(entry, owner, info, ops);
        // "Burn after use OR AT THE END OF COMBAT" (Molotov Cocktail) —
        // unconditional, and first, because a weapon that leaves play can
        // hardly unlock anyone afterwards.
        if (w.burnAtEndOfCombat) {
          ops.burnPermanent(entry.card.id);
          return;
        }
        if (!owner.minion || entry.usedThisTurn) return;
        if (!info.burnedByStrike.includes(spec.name)) return;
        const bearer = findMinion(ops.state, owner.minion);
        if (!bearer || !isReady(bearer) || !bearer.locked) return;
        entry.usedThisTurn = true;
        ops.emit({ type: "MinionUnlocked", minion: bearer.id });
      };
    }
    const weaponUse: NonNullable<CardHandler["useAbility"]> = (entry, owner, choice, ops) => {
      if (!owner.minion) throw new Error(`${spec.name}: no bearer`);
      const w = profileOf(entry.card.id, owner.minion, ops.state);
      const act = choice.params["action"];
      if (act === "destroy") {
        // Paid when the strike is CHOSEN ("a strike … that costs 1 blood").
        const striker = choice.params["striker"];
        if (!striker || !w.destroyStrike) throw new Error(`${spec.name}: bad destroy strike`);
        ops.emit({ type: "BloodBurned", minion: striker, amount: w.destroyStrike.blood });
        ops.chooseBurnEquipmentStrike(striker, spec.name, entry.card.id, { firstStrike: true });
        return;
      }
      if (act === "maneuver") {
        ops.useWeaponManeuver(
          owner.minion,
          entry.card.id,
          pairedOn(entry.card.id, owner.minion, ops.state) ? spec.name : undefined,
        );
        return;
      }
      if (act === "snipe") {
        ops.setCombatRange("long");
        // "…and their initial strike that round must be with this
        // weapon" — the .44 ruling's commitment (§3).
        ops.commitStrikeTo(owner.minion, entry.card.id);
        return;
      }
      if (act === "cancelKeyword") {
        ops.emit({
          type: "BloodBurned",
          minion: owner.minion,
          amount: w.cancelKeywordCard!.blood,
        });
        ops.markUsedThisCombat(entry.card.id);
        // "…and its cost is not paid" — the Sudden Reversal wording,
        // which refunds.
        ops.cancelPendingCard(true);
        return;
      }
      ops.chooseWeaponStrike(owner.minion, entry.card.id, {
        name: spec.name,
        damage: w.damage,
        ranged: w.ranged,
        handBonus: w.handBonus ?? 0,
        aggravated: w.aggravated,
        ...(w.burnAfterUse ? { burnAfterUse: true } : {}),
        ...(w.combatEndsStrike ? { combatEnds: true } : {}),
        ...(w.selfDamageOnStrike ? { selfDamageOnStrike: w.selfDamageOnStrike } : {}),
        ...(w.selfDamageAtCloseRange
          ? { selfDamageAtCloseRange: w.selfDamageAtCloseRange }
          : {}),
        ...(w.pressOnCloseStrike ? { pressOnCloseStrike: true } : {}),
      });
      // "Only usable once each combat/round" — spent when the strike is
      // CHOSEN, not when it resolves. A dodged or cancelled strike was
      // still a use of the weapon (p. 30: the strike is chosen, then
      // resolved), and reading it at resolution would hand a free second
      // strike to anyone whose first one was answered.
      if (w.usableOnce === "combat") ops.markUsedThisCombat(entry.card.id);
      else if (w.usableOnce === "round") ops.markUsedThisRound(entry.card.id);
      // "After the bearer strikes with this gun, they get 1 optional
      // additional strike (limited), only usable to strike with this
      // gun, this round" (AK-47, §2).
      if (w.additionalStrikeSelf) {
        ops.grantAdditionalStrikeTo(owner.minion, 1, true);
        ops.commitStrikeTo(owner.minion, entry.card.id);
      }
    };
    handler.abilityOptions = (entry, owner, ctx) => [
      ...(priorOptions?.(entry, owner, ctx) ?? []),
      ...weaponOptions(entry, owner, ctx),
      ...destroyOptions(entry, owner, ctx),
    ];
    // Dispatch on the `action` param the weapon options carry, so a card
    // that is a weapon AND something else keeps both. Anything else was
    // never ours.
    const WEAPON_ACTIONS = ["maneuver", "strike", "snipe", "cancelKeyword", "destroy"];
    handler.useAbility = (entry, owner, choice, ops) => {
      if (WEAPON_ACTIONS.includes(choice.params["action"] ?? "")) {
        weaponUse(entry, owner, choice, ops);
        return;
      }
      priorUse?.(entry, owner, choice, ops);
    };
  }
}

/** Shared option enumeration for the three "bring a permanent resource
 *  into play" actions (p. 20): any ready minion that can act, with the
 *  cost in hand and the discipline for the mode, once per turn. */
function permanentActionOptions(
  spec: CardSpec,
  card: CardInstance,
  ctx: PlayContext,
): LegalOption[] {
  if (ctx.window !== "turn.minion") return refuseAll(ctx, "window");
  const seat = getSeat(ctx.state, ctx.seat);
  if (spec.unique && seatControlsCopy(ctx.state, ctx.seat, spec.name)) {
    return refuseAll(ctx, "limit", "unique, already in play");
  }
  const myTypes = COST_TYPES_BY_CARD_TYPE[spec.cardType];
  const options: LegalOption[] = [];
  for (const m of seat.minions) {
    if (!canAct(m)) {
      refuse(ctx, "actor");
      continue;
    }
    if (m.playedSinceUnlock.includes(spec.name)) {
      refuse(ctx, "limit", "once per turn");
      continue;
    }
    // "…can play NON-ACTION cards … as a vampire" (Spectral Servitor):
    // every card enumerated here is played AS AN ACTION (recruit, employ,
    // equip), so such an ally is simply not a candidate.
    if (playsNonActionOnly(m)) {
      refuse(ctx, "actor");
      continue;
    }
    // "This vampire cannot recruit allies or employ retainers"
    // (Depravity) — a restriction carried by a card on the actor,
    // matched against this card's printed type
    // (docs/conditional-statics-design.md §4).
    const typeBar = m.attached.find((p) =>
      (p.statics.cannotPlayCardTypes ?? []).some((t) => myTypes.includes(t)),
    );
    if (typeBar) {
      refuse(ctx, "barred", typeBar.card.name);
      continue;
    }
    // "This ally cannot have or use equipment OR RETAINERS" (Bone
    // Shambler). A retainer's bearer IS the minion employing it, so
    // barring the actor is the whole clause.
    if (spec.cardType === "retainer" && cannotBeEquipped(m, "retainer")) {
      refuse(ctx, "barred", m.name);
      continue;
    }
    // "Requires a Malkavian" / "Requires an Anarch" — the FOURTH instance
    // of the `meetsRequirements` bug (after the modifier/reaction loop,
    // `requiresControlledTitle` and the equipment compiler). This is the
    // shared recruit-ally / employ-retainer / put-permanent enumerator, so
    // every clan- and sect-gated ally and retainer in the pool was offered
    // to any minion at all. Nothing threw, and the fuzz structurally
    // cannot see a too-permissive option list.
    if (refused(ctx, requirementRefusal(m, spec))) continue;
    for (const mode of spec.modes) {
      if (refused(ctx, modeRefusal(m, mode, spec, ctx.state))) continue;
      // "Only a Methuselah with enough pool can play a card with a pool
      // cost" (p. 9); paid at resolution for action cards.
      const cost = costOf(spec, ctx, m, mode);
      if (seat.pool < cost.pool || m.blood < cost.blood) {
        refuse(ctx, "cost", seat.pool < cost.pool ? `${cost.pool} pool` : `${cost.blood} blood`);
        continue;
      }
      if (spec.employOnAnyMinion) {
        // "Put Charnas on a minion": one option per minion in play that
        // can have a retainer — the actor, another of yours, or a rival's.
        const targets = employTargets(ctx.state);
        if (targets.length === 0) refuse(ctx, "target");
        for (const t of targets) {
          // "The bearer cannot have … cards requiring …" (Martinelli's Ring).
          if (bearerBarsCard(t, specRequirement(spec))) {
            refuse(ctx, "barred");
            continue;
          }
          options.push(makeOption(spec, card, m, mode, { target: t.id }));
        }
        continue;
      }
      options.push(makeOption(spec, card, m, mode, {}));
    }
  }
  return options;
}

/** Every minion in play a retainer can be put on (Charnas the Imp). A
 *  minion in torpor is still in play; one that "cannot have retainers"
 *  (Bone Shambler) is not a candidate. docs/first-blood-tremere-design.md */
export function employTargets(state: GameState): MinionState[] {
  const out: MinionState[] = [];
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const t of s.minions) {
      if (!cannotBeEquipped(t, "retainer")) out.push(t);
    }
  }
  return out;
}

/** "Can enter combat with a minion/vampire as a Ⓓ action" granted by a
 *  card in play (rush design §2.5) — to the ally itself (self-entry) or
 *  the employer (Twisted Bloodhound). One use per copy per turn (p. 20). */
function rushGrant(
  spec: CardSpec,
): Pick<CardHandler, "actionOptions" | "useActionOption"> {
  // The printed target terms, built ONCE: the option list and the
  // resolution re-ask read this same object, so a term added to one
  // (Amelia's capacity bound, Salinger's clans — wave 134) cannot be
  // missing from the other. Until then the offer spread the whole spec
  // field and the re-ask listed its terms by hand.
  const rushSpec = spec.rush;
  const filter: RushTargetFilter | null = rushSpec
    ? {
        targets: rushSpec.targets,
        ...(rushSpec.lockedOnly ? { lockedOnly: true } : {}),
        ...(rushSpec.othersOnly ? { othersOnly: true } : {}),
        ...(rushSpec.controlledBy ? { controlledBy: rushSpec.controlledBy } : {}),
        ...(rushSpec.vampireMaxCapacity !== undefined
          ? { vampireMaxCapacity: rushSpec.vampireMaxCapacity }
          : {}),
        ...(rushSpec.clans ? { clans: rushSpec.clans } : {}),
        ...(rushSpec.youngerOnly ? { youngerOnly: true } : {}),
        ...(rushSpec.olderOnly ? { olderOnly: true } : {}),
        sourceRequires: specRequirement(spec),
      }
    : null;
  return {
    actionOptions(entry, owner, ctx) {
      const rush = spec.rush;
      if (!rush || !filter) return [];
      if (ctx.window !== "turn.minion") return [];
      if (owner.minion === null || ctx.seat !== owner.seat) return [];
      // One rush per minion per copy per turn (p. 20).
      if (
        entry.grantedActionUses?.some(
          (u) => u.minion === owner.minion && u.key === "enterCombat",
        )
      ) {
        return [];
      }
      const actor = getMinion(ctx.state, owner.minion);
      if (!canAct(actor)) return [];
      const options: LegalOption[] = [];
      for (const t of enumerateRushTargets(ctx.state, actor, filter)) {
        const target = getMinion(ctx.state, t);
        options.push({
          id: `act:${spec.name}:${entry.card.id}:${t}`,
          kind: "useEntryAction",
          label: `${actor.name}: enter combat with ${target.name} (${spec.name})`,
          source: entry.card.id,
          minion: actor.id,
          params: { target: t },
          entersCombat: true,
          ...(rush.cost ? { cost: rush.cost } : {}),
        });
      }
      return options;
    },
    useActionOption(entry, _owner, choice, ops) {
      const target = choice.params["target"];
      if (!target) throw new Error(`${spec.name}: no rush target`);
      const rush = spec.rush;
      ops.announceEntryAction(entry, choice.minion, {
        targetMinion: target,
        // "…as a Ⓓ action that costs 1 life" (Rotting Behemoth) — paid at
        // resolution, only on success (p. 27).
        ...(rush?.cost ? { cost: rush.cost } : {}),
        // "…as a +1 stealth Ⓓ action" (Amelia).
        ...(rush?.stealth ? { stealth: rush.stealth } : {}),
        // The printed target terms, asked again at resolution: a target
        // that stopped qualifying fizzles the rush [LSJ 20070411]. Before
        // 0.11.66 a granted rush was never re-asked.
        ...(filter ? { rushTargetFilter: filter } : {}),
      });
    },
  };
}

/** An ally's printed stats, as `CardHandler.allyEntry`. Shared, because
 *  Blood Brother Ambush is a COMBAT card that becomes an ally — the stats
 *  question is the same one an ally card answers.
 *  docs/no-combat-design.md §3 */
function allyEntryFor(spec: CardSpec): NonNullable<CardHandler["allyEntry"]> {
  return (mode) => {
    const stats = spec.ally;
    if (!stats) throw new Error(`${spec.name}: ally spec without stats`);
    const m = spec.modes.find((x) => x.level === mode);
    return {
      life: m?.ally?.life ?? stats.life,
      strength: m?.ally?.strength ?? stats.strength,
      bleed: m?.ally?.bleed ?? stats.bleed,
      statics: { ...(spec.permanent?.statics ?? {}), ...(m?.statics ?? {}) },
      tags: allyTags(spec),
      ...(stats.playsAsVampire ? { disciplines: stats.playsAsVampire } : {}),
      ...(stats.actsWhenRecruited ? { actsWhenRecruited: true } : {}),
    };
  };
}

/**
 * A retainer's tags in play: whatever it declares, plus "retainer". Three
 * readers ask for that tag — The Coven's "steal a retainer", Can't Take it
 * with You's count and Cryptic Mission's target list — and until 0.11.94
 * NO employed retainer carried it, only the test fixtures that built one
 * by hand; so the first two found nothing in a real game. Found by wave
 * 128 (docs/tremere-antitribu-design.md §6.6).
 */
function retainerTags(spec: CardSpec): string[] {
  const tags = spec.permanent?.tags ?? [];
  return tags.includes("retainer") ? tags : [...tags, "retainer"];
}

/** Retainers: played as an employ retainer action (undirected, +1
 *  stealth, p. 22); attaches to the acting minion with its mode's life. */
function compileRetainer(spec: CardSpec): CardHandler {

  return {
    ...rushGrant(spec),
    name: spec.name,
    bloodCost: spec.bloodCost,
    poolCost: spec.poolCost ?? 0,
    isActionCard: true,
    isRetainer: true,
    ...(spec.employOnAnyMinion ? { employOnTarget: true } : {}),
    permanentStatics: spec.permanent?.statics ?? {},
    permanentTags: retainerTags(spec),

    permanentEntry(mode) {
      const m = spec.modes.find((x) => x.level === mode) ?? spec.modes[0];
      const entry: { statics: PermanentStatics; tags: string[]; life?: number } = {
        statics: { ...(spec.permanent?.statics ?? {}), ...(m?.statics ?? {}) },
        tags: retainerTags(spec),
      };
      if (m?.retainerLife !== undefined) entry.life = m.retainerLife;
      return entry;
    },

    options(card, ctx) {
      return permanentActionOptions(spec, card, ctx);
    },

    resolve(play, ops) {
      // The employ retainer action: undirected, +1 stealth (p. 22).
      // "…this is a +1 stealth Ⓓ action if the target minion is controlled
      // by another Methuselah" (Charnas): the target names the minion for
      // directedness only — no combat on success (the Mind Numb shape).
      const t = spec.employOnAnyMinion ? play.params["target"] : undefined;
      const rival =
        t !== undefined &&
        (findMinion(ops.state, t)?.controller ?? play.seat) !== play.seat;
      ops.announceCardAction(play, {
        actionKind: "cardEffect",
        inherentStealth: 1,
        ...(rival ? { targetMinion: t, noCombat: true } : {}),
      });
    },
  };
}

/**
 * "This ally cannot have or use equipment (or retainers)" (Bone Shambler,
 * Gravebound Drone). Read off the minion's OWN card text — an ally carries
 * it as a self-attached entry — so a piece of equipment already on some
 * other minion can never make this true by accident.
 * docs/wraith-zombie-design.md §4
 */
/** "This ally can play NON-ACTION cards requiring basic \<D\> as a
 *  vampire" (Spectral Servitor) — read off its own card text.
 *  docs/wraith-zombie-design.md §7 */
export function playsNonActionOnly(m: MinionState): boolean {
  return (
    m.attached.find((e) => e.card.id === m.id)?.statics.playsAsVampireNonActionOnly === true
  );
}

export function cannotBeEquipped(m: MinionState, kind: "equipment" | "retainer"): boolean {
  const st = m.attached.find((e) => e.card.id === m.id)?.statics.cannotBeEquipped;
  if (!st) return false;
  return kind === "equipment" ? true : st.retainers === true;
}

/** An ally's tags: whatever the spec declares, plus its printed SUB-TYPE
 *  ("Wraith with 1 life"). One source, so a card cannot declare its
 *  sub-type in one place and be filtered in another.
 *  docs/wraith-zombie-design.md §2 */
function allyTags(spec: CardSpec): string[] {
  const tags = [...(spec.permanent?.tags ?? [])];
  const sub = spec.ally?.subtype;
  if (sub && !tags.includes(sub)) tags.push(sub);
  return tags;
}

/** Allies: played as a recruit ally action (undirected, +1 stealth,
 *  p. 22); becomes a minion on success, with its card text riding along
 *  as a self-attached entry. */
function compileAlly(spec: CardSpec): CardHandler {
  return {
    ...rushGrant(spec),
    name: spec.name,
    bloodCost: spec.bloodCost,
    poolCost: spec.poolCost ?? 0,
    isActionCard: true,
    isAlly: true,
    // Omitted until 2026-09-01, so a card filtering by printed sub-type
    // ("a ghoul (ally or retainer)", Fleshforge Chamber) silently skipped
    // every ALLY — War Ghoul is a ghoul and would never have matched.
    // Equipment and retainers had always exposed this.
    permanentTags: allyTags(spec),

    allyEntry: allyEntryFor(spec),

    options(card, ctx) {
      const base = permanentActionOptions(spec, card, ctx);
      const burn = spec.ally?.enterPlayBurn;
      if (!burn) return base;
      // "After this ally enters play, burn an ally or retainer you
      // control" — the victim is chosen at ANNOUNCEMENT and rides in the
      // option id, the shape War Ghoul introduced. `self` is a legal
      // choice: the clause names a set the newcomer belongs to
      // (docs/vozhd-allies-design.md §1).
      const seat = getSeat(ctx.state, ctx.seat);
      const victims: string[] = burn.allowSelf === false ? [] : ["self"];
      for (const m of seat.minions) {
        if (burn.kinds.includes("ally") && m.kind === "ally") victims.push(m.id);
        if (burn.kinds.includes("retainer")) {
          for (const p of m.attached) if (p.life !== undefined) victims.push(p.card.id);
        }
      }
      if (victims.length === 0 && base.some((o) => o.kind === "playCard")) {
        refuse(ctx, "target", "nothing to burn");
      }
      const out: LegalOption[] = [];
      for (const o of base) {
        if (o.kind !== "playCard") {
          out.push(o);
          continue;
        }
        for (const v of victims) {
          out.push({
            // play:<Name>:<mode>:<minion>:<victim>:<cardId> — the card
            // instance stays LAST, as every trace test assumes.
            id: playOptionId(spec.name, o.mode, o.minion ?? "-", v, card.id),
            kind: "playCard",
            label: `${o.label} → burn ${v}`,
            card: o.card,
            name: o.name,
            minion: o.minion,
            mode: o.mode,
            params: { ...o.params, burn: v },
          });
        }
      }
      return out;
    },

    resolve(play, ops) {
      // The recruit ally action: undirected, +1 stealth (p. 22).
      ops.announceCardAction(play, {
        actionKind: "cardEffect",
        inherentStealth: 1,
      });
    },

    resolveCardAction(af, ops) {
      const burn = spec.ally?.enterPlayBurn;
      if (!burn) return;
      // Runs after the ally entered play (engine order guarantees it), so
      // "self" is a real minion by now.
      const pick = af.card?.params["burn"];
      if (!pick) return;
      const target = pick === "self" ? af.card!.instance.id : pick;
      if (findMinion(ops.state, target)) ops.burnMinion(target);
      // The target was chosen at ANNOUNCEMENT and can be gone by
      // resolution — burned in the combat this action provoked, or
      // carried off with the minion it was attached to. This read has to
      // be TOTAL: `burnPermanent` throws on a missing card, and a throw
      // here surfaces as a game nobody can answer rather than an error
      // somebody can act on. `controllerOfEntry` is the total lookup.
      else if (ops.controllerOfEntry(target) !== null) ops.burnPermanent(target);
    },
  };
}

// ---------------------------------------------------------------------------
// Political actions (docs/politics-design.md)
// ---------------------------------------------------------------------------

/** All ways to allocate `points` among ≥ `minTargets` of `seats`, each
 *  chosen seat getting at least 1 (p. 28 card texts: "allocate N points
 *  among two or more Methuselahs"). */
/** The minion this card in play is attached to, if any. */
function bearerOf(state: GameState, cardId: CardInstanceId): MinionState | null {
  for (const s of state.seats) {
    for (const m of s.minions) {
      if (m.attached.some((p) => p.card.id === cardId)) return m;
    }
  }
  return null;
}

/** Is this card still in play anywhere? A location can leave between the
 *  terms being chosen and the tally. */
function entryStillInPlay(state: GameState, cardId: CardInstanceId): boolean {
  return state.seats.some(
    (s) =>
      s.permanents.some((p) => p.card.id === cardId) ||
      s.minions.some((m) => m.attached.some((p) => p.card.id === cardId)),
  );
}

/** Every location in play, whoever controls it — the target list three
 *  referendums range over (docs/referendum-terms-design.md §2). */
function allLocations(state: GameState): PermanentInPlay[] {
  const out: PermanentInPlay[] = [];
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const p of s.permanents) if (p.tags.includes("location")) out.push(p);
  }
  return out;
}

export function enumerateAllocations(
  seats: string[],
  points: number,
  minTargets: number,
  /** Per-target ceiling, indexed like `seats`. A location or equipment is
   *  BURNED by one point, so a second on it is wasted and is not a
   *  distinct choice — the cap is what keeps a heterogeneous allocation
   *  (Revolutionary Council) finite as well as correct.
   *  docs/last-buildable-design.md §4 */
  caps?: number[],
): Array<Record<string, number>> {
  const results: Array<Record<string, number>> = [];
  const current: number[] = new Array(seats.length).fill(0);
  const recurse = (i: number, left: number): void => {
    if (i === seats.length) {
      if (left !== 0) return;
      const nonZero = current.filter((x) => x > 0).length;
      if (nonZero < minTargets) return;
      const alloc: Record<string, number> = {};
      current.forEach((x, k) => {
        if (x > 0) alloc[seats[k]!] = x;
      });
      results.push(alloc);
      return;
    }
    const most = Math.min(left, caps?.[i] ?? left);
    for (let x = 0; x <= most; x++) {
      current[i] = x;
      recurse(i + 1, left - x);
    }
    current[i] = 0;
  };
  recurse(0, points);
  return results;
}

export function allocToParams(alloc: Record<string, number>): string {
  return Object.entries(alloc)
    .map(([seat, x]) => `${seat}=${x}`)
    .join(",");
}

export function parseAlloc(s: string): Array<[string, number]> {
  return s.split(",").map((part) => {
    const [seat, x] = part.split("=");
    return [seat!, Number(x)];
  });
}

/**
 * Effects that are ONLY legal during a referendum's polling step.
 *
 * A mode carrying one of these is enumerated by the polling branch and
 * must be skipped by the ordinary action-modifier/reaction loop — offered
 * there, it resolves with no referendum to act on and throws.
 *
 * This has caused the same bug three times (`modifyVotes`, then
 * `restrictVotes`, then the abstain family), each time because a new
 * polling effect was added and one of the two sites was not updated. Both
 * sites now read this set, so a fourth cannot drift.
 */
const POLLING_ONLY_EFFECTS: ReadonlySet<EffectPrimitive["kind"]> = new Set([
  "modifyVotes",
  "modifyAllVotes",
  "restrictVotes",
  "forceAbstain",
  "cancelReferendum",
  "burnPoolVotedAgainst",
  // The wave-21 outcome riders. `autoPassNextNow` is deliberately NOT
  // here: Cryptic Rider is played in the after-resolution window, which
  // is not the polling step.
  "burnCallerOnFail",
  "payVotedForOnly",
  "autoPassNextOnPass",
  // Wave 38: both are offers registered on the referendum frame, and both
  // are meaningless anywhere else.
  "bloodForVotes",
  "taxVotesAgainst",
  // Wave 110: riders that act after the tally or after the whole effect.
  "burnCallerAfterEffects",
  "burnPoolVotedForOnPass",
  "mirrorPoolLossToCaller",
  "attachFromAshHeapOnPass",
]);

/** Polling riders that name "the vampire calling the referendum" or "the
 *  acting vampire" — not playable on a referendum with none (a blood hunt).
 *  Treachery's superior half is here with its basic half: the card is one
 *  play, and without a caller its first sentence has no one to charge.
 *  docs/referendum-outcomes-design.md §2 */
const NEEDS_CALLING_VAMPIRE: ReadonlySet<EffectPrimitive["kind"]> = new Set([
  "burnCallerAfterEffects",
  "burnPoolVotedForOnPass",
  "mirrorPoolLossToCaller",
  "attachFromAshHeapOnPass",
]);

/** Every minion in play, in seat order — the candidate pool for a
 *  referendum that chooses minions rather than Methuselahs. */
function ops_allMinionIds(state: GameState): MinionId[] {
  return state.seats.filter((s) => !s.ousted).flatMap((s) => s.minions.map((m) => m.id));
}

/**
 * WHICH WAY A REFERENDUM MOVES POOL — burn, gain, or neither.
 *
 * Owner ruling, 2026-09-18 (docs/ai-referendum-view-design.md §5, option
 * a): **the primitive declares it.** An agent asked to vote could see
 * which seats the terms named and not whether being named was good or
 * bad, so it could not tell a burn from a gift — and the alternative,
 * a table of card names in the AI, is a second model of the card pool
 * that goes stale on every card wave in silence.
 *
 * `Record` over the extracted `ref*` kinds rather than a `switch` with a
 * default, so **a new referendum primitive is a COMPILE ERROR until it
 * declares**. A primitive that silently defaulted would be worse than no
 * declaration at all: a wrong sign aims a burn at the voter's own prey.
 *
 * "other" is a real answer, not a shrug — most referendums move minions,
 * locations, titles or cards rather than pool, and saying so is what
 * keeps a scorer from inventing a pool swing that never happens.
 */
export type ReferendumEffectKind = "burn" | "gain" | "other";

type ReferendumPrimitive = Extract<EffectPrimitive, { kind: `ref${string}` }>;

const REFERENDUM_POLARITY: Record<ReferendumPrimitive["kind"], ReferendumEffectKind> = {
  // Pool OFF a Methuselah.
  refAllocateBurn: "burn",
  refBurnPerMinion: "burn",
  refBurnSeatOrLocation: "burn",
  refChooseSeatsBurn: "burn",
  // "Take pool from each Methuselah with more than you" — the seats it
  // names lose it, which is what a voter is deciding about.
  refStealPerSeat: "burn",
  // Pool ONTO a Methuselah.
  refClanBoon: "gain",
  refClanDiversity: "gain",
  refSectPayout: "gain",
  // Neither: these move minions, cards, titles, locations or the Edge.
  // Corruption's Purge takes BLOOD off a clan and torpors the empty ones:
  // costly to the table, but not in the pool the scorer weighs.
  refClanBloodBurn: "other",
  refAttachToChosen: "other",
  refBurnAllKeepable: "other",
  // Both cards in this family move pool in BOTH directions on every seat, so
  // there is no sign to declare: a 10-capacity vampire makes Ancient Influence
  // a gain and a 3-capacity one makes it a loss.
  refEachSeatChoosesVampire: "other",
  refExpelMinions: "other",
  refGiveEdge: "other",
  refLockAndAllocate: "other",
  refLockClan: "other",
  refLockSeatMinions: "other",
  refMoveLocation: "other",
  refPerSeatCards: "other",
  refPutInPlay: "other",
  // Hand size, not pool: the sign a scorer weighs is pool, and this moves
  // none (docs/tremere-antitribu-design.md §10.6).
  refPutInPlayOnSeats: "other",
  // Library cards back from the ash heap: no pool moves.
  refAshHeapToLibrary: "other",
  refRemoveChosenMinion: "other",
  // Decided by its own `effect` field rather than by its kind — see below.
  refPerMinion: "other",
};

/**
 * HOW A REFERENDUM'S DECLARED TERMS MAP TO POOL MOVING.
 *
 * `referendumPolarity` says which way; this says **onto whom, and how
 * much**. They are separate because they were learned separately: a first
 * cut folded the terms into per-seat deltas generically, on the
 * assumption that `alloc` always names the seats that LOSE. Parity Shift
 * is the reverse — "allocate 3 of THEIR pool among 1 or more other
 * Methuselahs" — so the chosen seat loses and the allocated seats gain.
 *
 * **The same key carries opposite signs on different cards**, so the card
 * has to say. Derived from the primitive where there is one, exactly as
 * the polarity is, so a new card in an existing family is covered without
 * anybody remembering to declare.
 *
 * `each` absent means the amounts live in the key itself, which is true
 * of `alloc` and of nothing else.
 */
export interface ReferendumSeatMap {
  /** Terms key naming the seats that LOSE pool. */
  losers?: { key: string; each?: number };
  /** Terms key naming the seats that GAIN it. */
  gainers?: { key: string; each?: number };
}

/**
 * The seat map for a primitive, or null where the terms name no seats.
 *
 * Null is the common case and an honest answer: most pool-moving
 * referendums charge the whole table from the BOARD rather than from the
 * terms (Anarch Salon per Sabbat vampire, Tithings per seat with more
 * pool, Diversity per distinct clan). Those need the board walked, not
 * the terms parsed, and a scorer gets `kind` without `perSeat` — which is
 * strictly more than it had and honestly less than everything.
 */
export function referendumSeatMap(primitive: EffectPrimitive | null): ReferendumSeatMap | null {
  if (!primitive) return null;
  switch (primitive.kind) {
    case "refAllocateBurn":
      // "Allocate N points … each Methuselah burns 1 pool for each point
      // allocated" (Kine Resources Contested, Conservative Agitation,
      // Reckless Agitation), plus the one card that also pays somebody:
      // "…and the chosen Methuselah gains 1 pool" (Camarilla's Iron Fist).
      return {
        losers: { key: "alloc" },
        ...(primitive.beneficiary
          ? { gainers: { key: "chosen", each: primitive.beneficiary.gainPool } }
          : {}),
      };
    case "refChooseSeatsBurn":
      // "Each chosen Methuselah burns `base` pool", plus a conditional
      // extra this does NOT model — `capBonus` depends on what they
      // control, so counting it would mean walking the board. The SIGN is
      // exact and the magnitude is a floor, which is the right way round:
      // a scorer that under-rates a burn still votes for it.
      return { losers: { key: "seats", each: primitive.base } };
    case "refBurnSeatOrLocation":
      // "The chosen Methuselah burns 3 pool" (Cold War). The location
      // half names no seat and is left out rather than guessed at.
      return { losers: { key: "seat", each: primitive.poolBurn } };
    default:
      return null;
  }
}

/** The polarity of one card's referendum primitive, or null when the card
 *  has none (a bespoke handler, or a granted referendum with no spec). */
/**
 * The payout of Ancient Influence and Reins of Power, run ONCE, after the last
 * seat has answered (docs/once-in-a-game-design.md §2).
 *
 * It runs for every STANDING seat, not only the ones that were asked: "each
 * Methuselah … then burns 5 pool" charges a seat with no vampire too, and its
 * gain is simply 0. Both halves name where they read their capacity, so the
 * two cards cannot quietly swap.
 */
function payEachSeatChoice(
  primitive: Extract<EffectPrimitive, { kind: "refEachSeatChoosesVampire" }>,
  ops: EngineOps,
): void {
  const seats = ops.state.seats.filter((s) => !s.ousted);
  const capacityOfChoice = (seatId: SeatId): number => {
    const chosen = getSeat(ops.state, seatId).referendumVampireChoice;
    if (!chosen) return 0;
    // TOTAL read: the whole sweep of questions sits between the tally and this
    // payout, and a vampire can leave play inside it.
    const m = findMinion(ops.state, chosen);
    return m ? capacityOf(m) : 0;
  };
  // Every amount is computed BEFORE any pool moves, so one seat's payout cannot
  // be changed by another's — the cards read capacities, not pools, and that
  // stays true only if nothing is emitted mid-loop.
  const deltas = seats.map((s) => ({
    seat: s.id,
    gain: "flat" in primitive.gain ? primitive.gain.flat : capacityOfChoice(s.id),
    burn:
      "flat" in primitive.burn
        ? primitive.burn.flat
        : capacityOfChoice(predatorOf(ops.state, s.id) ?? s.id),
  }));
  for (const d of deltas) {
    if (d.gain > 0) ops.emit({ type: "PoolGained", seat: d.seat, amount: d.gain });
    // "…THEN burns": a seat that cannot pay is ousted by it, which is the
    // card working, and the engine's own oust processing handles it.
    if (d.burn > 0) ops.emit({ type: "PoolBurned", seat: d.seat, amount: d.burn });
  }
  for (const s of seats) delete getSeat(ops.state, s.id).referendumVampireChoice;
}

/**
 * "IN THIS REFERENDUM, …" — apply a political action's own vote riders as its
 * referendum opens. The ONE implementation: spec-compiled cards reach it through
 * `referendumSetup`, and the bespoke `titleGrant` (the Justicars, Investiture)
 * calls it too, so "each <clan> gets +1 vote" is not spelled twice.
 * docs/in-this-referendum-design.md §2
 */
export function applyReferendumRiders(
  frame: ReferendumFrame,
  state: GameState,
  riders: NonNullable<CardSpec["referendumRiders"]>,
): void {
  if (riders.voteBanSect !== undefined) frame.voteBan = { sect: riders.voteBanSect };
  if (riders.edgeVoteBonus !== undefined) {
    frame.edgeVoteBonus = (frame.edgeVoteBonus ?? 0) + riders.edgeVoteBonus;
  }
  if (riders.titledVoteDelta !== undefined) {
    frame.voteModifiers = [
      ...(frame.voteModifiers ?? []),
      { amount: riders.titledVoteDelta, titledOnly: true },
    ];
  }
  // "Each <clan> / each CARDINAL gets +1 vote" — each matching vampire's own
  // vote, cast with its group (p. 28). Read as votes are counted, not now,
  // so a vampire that leaves the ready region during polling loses it.
  // docs/vampire-votes-design.md §4.2
  const clan = riders.voteBonusClan;
  const title = riders.voteBonusTitle;
  if (clan === undefined && title === undefined) return;
  frame.extraVotes = [
    ...(frame.extraVotes ?? []),
    { ...(clan !== undefined ? { clan } : {}), ...(title !== undefined ? { title } : {}), amount: 1 },
  ];
}

export function referendumPolarity(primitive: EffectPrimitive | null): ReferendumEffectKind | null {
  if (!primitive) return null;
  // `refPerMinion` is the one primitive whose polarity is a property of
  // the INSTANCE, not of the kind: the same primitive gains pool on one
  // card and burns blood on another. A field that exists at two levels
  // needs its reader checked, not its spelling.
  if (primitive.kind === "refPerMinion") {
    return primitive.effect === "gainPool"
      ? "gain"
      : primitive.effect === "burnPool"
        ? "burn"
        : // burnBlood is charged to MINIONS, so it is not a pool swing at
          // all and must not be scored as one.
          "other";
  }
  return REFERENDUM_POLARITY[primitive.kind as ReferendumPrimitive["kind"]] ?? null;
}

/** Every non-empty subset of `seats`, or only those of size `exactly` — the
 *  terms of "choose one or more Methuselahs" (Eat the Rich, Year of
 *  Fortune) and "choose a Methuselah" (Hand Intervention). One walk for
 *  both kinds, so the two cannot enumerate seats differently. */
function seatSubsets(seats: SeatId[], exactly?: number): SeatId[][] {
  const out: SeatId[][] = [];
  for (let mask = 1; mask < 1 << seats.length; mask++) {
    const chosen = seats.filter((_, i) => mask & (1 << i));
    if (exactly !== undefined && chosen.length !== exactly) continue;
    out.push(chosen);
  }
  return out;
}

/** The standing Methuselahs a `refPutInPlayOnSeats` card may still name:
 *  "a Methuselah may be chosen for only one Hand Intervention at a time",
 *  "…who are not chosen for any other Year of Fortune in play". Any
 *  controller's copy counts. ONE helper for the terms and the play gate
 *  [LSJ 20100129]. docs/tremere-antitribu-design.md §10.3 */
function freeChosenSeats(state: GameState, name: string): SeatId[] {
  const taken = new Set<SeatId>();
  for (const s of state.seats) {
    for (const p of [...s.permanents, ...s.minions.flatMap((m) => m.attached)]) {
      if (p.card.name !== name) continue;
      for (const c of p.chosenSeats ?? []) taken.add(c);
    }
  }
  return state.seats.filter((s) => !s.ousted && !taken.has(s.id)).map((s) => s.id);
}

/** "Choose a Camarilla vampire" (Archon), "choose a younger ready vampire"
 *  (Warrant): the vampires a `refAttachToChosen` may name — any
 *  Methuselah's, since the card is normally aimed at somebody else's.
 *  ONE helper for the terms and the play gate [LSJ 20100129], so the two
 *  cannot disagree. "Younger" is measured from the calling vampire; with
 *  no caller to measure from, nothing qualifies.
 *  docs/marked-vampires-design.md §3 */
function attachToChosenCandidates(
  state: GameState,
  who: Extract<EffectPrimitive, { kind: "refAttachToChosen" }>["who"],
  caller: MinionId | null,
): MinionState[] {
  const c = caller === null ? null : findMinion(state, caller);
  if ((who.younger || who.sameSectAsCaller) && !c) return [];
  const out: MinionState[] = [];
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const m of s.minions) {
      // "Ready" only where printed (§6.7): Archon's "a Camarilla vampire"
      // may name one in torpor, Warrant's "younger ready vampire" may not.
      if (m.kind !== "vampire" || (who.ready === true && !isReady(m))) continue;
      if (who.sect !== undefined && m.sect !== who.sect) continue;
      if (who.clan !== undefined && m.clan !== who.clan) continue;
      if (who.younger && c && capacityOf(m) >= capacityOf(c)) continue;
      // "Choose a vampire OF THE SAME SECT" (Scourge): the caller's sect as
      // the terms are chosen, and "a vampire" includes the caller. A
      // caller with no sect has no "same" to match.
      if (who.sameSectAsCaller && c && (c.sect === null || m.sect !== c.sect)) continue;
      // "A vampire can have only one Alastor."
      if (who.notHoldingTag !== undefined && m.attached.some((p) => p.tags.includes(who.notHoldingTag!))) {
        continue;
      }
      out.push(m);
    }
  }
  return out;
}

/** Political action cards: only vampires may play them (p. 10); one
 *  political action per vampire per turn (p. 24); undirected +1 stealth;
 *  success calls the referendum, whose terms and effects come from the
 *  spec's referendum primitive. */
function compilePoliticalAction(spec: CardSpec): CardHandler {
  const primitive = spec.modes[0]?.effects[0] ?? null;
  // The primitive where there is one; the spec's own declaration for a
  // card whose terms are bespoke and whose `effects` are therefore empty.
  const polarity = referendumPolarity(primitive) ?? spec.referendumEffect ?? null;
  const seatMap = referendumSeatMap(primitive) ?? spec.referendumSeats ?? null;

  return {
    name: spec.name,
    bloodCost: spec.bloodCost,
    poolCost: spec.poolCost ?? 0,
    isActionCard: true,
    isPoliticalAction: true,
    ...(polarity ? { referendumEffect: polarity } : {}),
    ...(seatMap ? { referendumSeats: seatMap } : {}),

    options(card, ctx) {
      if (ctx.window !== "turn.minion") return refuseAll(ctx, "window");
      // "Only one <card> can be played or called in a GAME" (Political
      // Stranglehold). A QUERY over the event log, not a latch: there is
      // nothing to reset and nothing to forget to serialize, and "played
      // OR called" is one event either way.
      if (
        spec.oncePerGameByName &&
        ctx.state.eventLog.some((ev) => ev.type === "CardPlayed" && ev.name === spec.name)
      ) {
        return refuseAll(ctx, "limit", "once per game");
      }
      // NOTE: the same bar now also lives in the engine's ONE hand-play
      // enumerator (`handler.oncePerGameName`), because it was honoured HERE
      // ONLY — a master or an action card carrying `oncePerGameByName` could
      // be played twice. This check is the narrower copy and is kept because
      // a political action reaches this enumerator by its own path.
      // docs/hand-churn-design.md §4
      // "You may not play this card if another National Guard Support is
      // in play" — ANY Methuselah's copy, seat or attached.
      if (
        spec.notIfCopyInPlay &&
        ctx.state.seats.some(
          (s) =>
            s.permanents.some((p) => p.card.name === spec.name) ||
            s.minions.some((m) => m.attached.some((p) => p.card.name === spec.name)),
        )
      ) {
        return refuseAll(ctx, "barred", spec.name);
      }
      const seat = getSeat(ctx.state, ctx.seat);
      // "Cannot be used or played if the conditions for the terms of the
      // referendum cannot be met (e.g. no legal selection)" [LSJ 20100129]
      // — asked through the same helper the terms use, so the gate and the
      // choice cannot disagree (Lextalionis).
      if (
        primitive?.kind === "refLockSeatMinions" &&
        !ctx.state.seats.some(
          (s) => !s.ousted && receivedVictoryPointSinceLastTurn(ctx.state, s.id, ctx.seat),
        )
      ) {
        return refuseAll(ctx, "target");
      }
      // "A Methuselah may be chosen for only one Hand Intervention at a
      // time" — with every seat taken there is no legal selection
      // [LSJ 20100129]; the same helper the terms ask.
      if (
        primitive?.kind === "refPutInPlayOnSeats" &&
        freeChosenSeats(ctx.state, spec.name).length === 0
      ) {
        return refuseAll(ctx, "target");
      }
      const options: LegalOption[] = [];
      for (const m of seat.minions) {
        if (m.kind !== "vampire") {
          refuse(ctx, "actor");
          continue;
        }
        if (!canAct(m)) {
          refuse(ctx, "actor");
          continue;
        }
        if (m.calledPoliticalThisTurn) {
          refuse(ctx, "limit", "one political action a turn");
          continue;
        }
        if (auraBlocksPolitical(ctx.state, m)) {
          refuse(ctx, "barred");
          continue;
        }
        if (m.playedSinceUnlock.includes(spec.name)) {
          refuse(ctx, "limit", "once per turn");
          continue;
        }
        // "…cannot perform the same action again this turn" (Change of
        // Target, Obedience, Delaying Tactics) — the action key for a
        // card-announced action is the card name.
        if (!canRepeatAction(ctx.state, m, spec.name)) {
          refuse(ctx, "limit", "not again this turn");
          continue;
        }
        if (refused(ctx, requirementRefusal(m, spec))) continue;
        // "Cannot be used or played if the conditions for the terms of the
        // referendum cannot be met (e.g. no legal selection)"
        // [LSJ 20100129] — per calling vampire, since Warrant's "younger"
        // is measured from it; the same helper as the terms.
        if (
          primitive?.kind === "refAttachToChosen" &&
          attachToChosenCandidates(ctx.state, primitive.who, m.id).length === 0
        ) {
          refuse(ctx, "target");
          continue;
        }
        // EVERY printed mode the vampire qualifies for, as every other
        // compiler offers them: "[mel] … / [MEL] As above, and …" (Lily
        // Prelude) is two plays, and a vampire with superior Melpominee may
        // call either. Read `modes[0]` alone, the superior mode was never
        // offered (docs/hand-play-design.md §9, step 3). Every built
        // political action prints one mode, so its options are unchanged.
        const modes: CardMode[] =
          spec.modes.length > 0 ? spec.modes : [{ level: "basic", discipline: null, effects: [] }];
        for (const mode of modes) {
          // The Discipline the mode prints, and any card that bars this one
          // by name — the one per-minion gate every other compiler asks
          // (p. 10). Never asked here before: no built political action
          // prints a Discipline, so it was empty for the right reason until
          // a political action could be played by hand ("[mel] …", Lily
          // Prelude). docs/hand-play-design.md §9.2
          if (refused(ctx, modeRefusal(m, mode, spec, ctx.state))) continue;
          const cost = costOf(spec, ctx, m, mode);
          if (seat.pool < cost.pool || m.blood < cost.blood) {
            refuse(ctx, "cost", seat.pool < cost.pool ? `${cost.pool} pool` : `${cost.blood} blood`);
            continue;
          }
          options.push(makeOption(spec, card, m, mode, {}));
        }
      }
      return options;
    },

    resolve(play, ops) {
      // The political action: undirected, +1 stealth (p. 24).
      ops.announceCardAction(play, {
        actionKind: "cardEffect",
        inherentStealth: 1,
        political: true,
      });
    },

    referendumTerms(frame, state) {
      if (!primitive) return [];
      const standing = state.seats.filter((s) => !s.ousted).map((s) => s.id);
      const options: LegalOption[] = [];
      if (primitive.kind === "refAllocateBurn") {
        const points =
          primitive.points === "numSeats" ? standing.length : primitive.points;
        // "…among two or more OTHER Methuselahs" (Reckless Agitation).
        const targets = primitive.excludeSelf
          ? standing.filter((id) => id !== frame.caller)
          : standing;
        if (primitive.beneficiary) {
          // "Choose a Methuselah AND allocate N among two or more OTHER
          // Methuselahs" — "other" is measured from the CHOSEN seat (§2).
          for (const chosen of standing) {
            const others = standing.filter((id) => id !== chosen);
            for (const alloc of enumerateAllocations(others, points, primitive.minTargets)) {
              const s = allocToParams(alloc);
              options.push({
                id: `terms:${chosen}:${s}`,
                kind: "chooseTerms",
                label: `${chosen} gains; allocate ${s}`,
                params: { chosen, alloc: s },
              });
            }
          }
          return options;
        }
        for (const alloc of enumerateAllocations(targets, points, primitive.minTargets)) {
          const s = allocToParams(alloc);
          options.push({
            id: `terms:${s}`,
            kind: "chooseTerms",
            label: `Allocate: ${s}`,
            params: { alloc: s },
          });
        }
      } else if (primitive.kind === "refClanBoon" || primitive.kind === "refLockClan") {
        // "You must choose an EXISTING clan, even if no vampires of the
        // chosen clan are in play" (p. 49) — so the terms are the pool's
        // fourteen clans, not the ones on the table (§1). Condemnation
        // asks the same question as Boon and must answer it the same way:
        // one enumeration, two cards, per the "one question asked in two
        // places will drift" rule.
        for (const clan of CLANS) {
          options.push({
            id: `terms:${clan}`,
            kind: "chooseTerms",
            label: `Choose ${clan}`,
            params: { clan },
          });
        }
      } else if (primitive.kind === "refLockSeatMinions") {
        // "Choose a Methuselah who has received a victory point since your
        // last turn" — the caller included, if they qualify.
        for (const s of standing) {
          if (!receivedVictoryPointSinceLastTurn(state, s, frame.caller)) continue;
          options.push({
            id: `terms:${s}`,
            kind: "chooseTerms",
            label: `${s} locks every minion, which do not unlock next turn`,
            params: { seat: s },
          });
        }
      } else if (primitive.kind === "refBurnSeatOrLocation") {
        const locations = allLocations(state);
        const caller = findMinion(state, frame.callingMinion ?? "");
        // The title is read WHEN THE TERMS ARE CHOSEN, which is the only
        // moment the answer is stable (§2).
        const both =
          !!caller && caller.title !== null && primitive.bothIfTitle.includes(caller.title);
        for (const s of standing) {
          options.push({
            id: `terms:${s}`,
            kind: "chooseTerms",
            label: `${s} burns ${primitive.poolBurn} pool`,
            params: { seat: s },
          });
        }
        for (const l of locations) {
          options.push({
            id: `terms:loc:${l.card.id}`,
            kind: "chooseTerms",
            label: `Burn ${l.card.name}`,
            params: { location: l.card.id },
          });
        }
        if (both) {
          for (const s of standing) {
            for (const l of locations) {
              options.push({
                id: `terms:${s}:loc:${l.card.id}`,
                kind: "chooseTerms",
                label: `${s} burns ${primitive.poolBurn} pool AND ${l.card.name} is burned`,
                params: { seat: s, location: l.card.id },
              });
            }
          }
        }
      } else if (primitive.kind === "refAttachToChosen") {
        for (const m of attachToChosenCandidates(state, primitive.who, frame.callingMinion ?? null)) {
          options.push({
            id: `terms:${m.id}`,
            kind: "chooseTerms",
            label: `Choose ${m.name}`,
            params: { minion: m.id },
          });
        }
      } else if (primitive.kind === "refMoveLocation") {
        for (const l of allLocations(state)) {
          for (const s of standing) {
            options.push({
              id: `terms:${l.card.id}:${s}`,
              kind: "chooseTerms",
              label: `${s} takes control of ${l.card.name}`,
              params: { location: l.card.id, seat: s },
            });
          }
        }
      } else if (primitive.kind === "refRemoveChosenMinion") {
        // "Choose a ready <filter>" — any Methuselah's, since these cards
        // are normally aimed at somebody else's minion, the caller's own
        // included: nothing on them says "another".
        const w = primitive.who;
        // "…the same clan as the acting vampire" is read from the CALLER,
        // once, here — and a caller with no clan matches nothing rather
        // than matching every clanless minion.
        const callerClan = w.sameClanAsCaller
          ? (findMinion(state, frame.callingMinion ?? "")?.clan ?? null)
          : null;
        for (const s of state.seats) {
          if (s.ousted) continue;
          for (const m of s.minions) {
            if (w.kind !== undefined && m.kind !== w.kind) continue;
            if (w.ready === true && !isReady(m)) continue;
            if (w.clan !== undefined && m.clan !== w.clan) continue;
            if (w.sameClanAsCaller && (callerClan === null || m.clan !== callerClan)) continue;
            if (w.maxCapacity !== undefined && capacityOf(m) > w.maxCapacity) continue;
            if (w.title !== undefined && (m.title === null || !w.title.includes(m.title))) continue;
            options.push({
              id: `terms:${m.id}`,
              kind: "chooseTerms",
              label: `Choose ${m.name}`,
              params: { minion: m.id },
            });
          }
        }
      } else if (primitive.kind === "refGiveEdge") {
        // "CHOOSE A METHUSELAH" — exactly one, and every standing seat is
        // a legal answer including the caller's own, since "gets the
        // Edge" says nothing about who. The terms are the legal-move
        // generator's answer to "who may this name", so the arity lives
        // here rather than in the tally.
        for (const s of standing) {
          options.push({
            id: `terms:${s}`,
            kind: "chooseTerms",
            label: `Choose ${s}`,
            params: { seats: s },
          });
        }
      } else if (primitive.kind === "refAshHeapToLibrary") {
        // "Choose one or more Methuselahs" (Reinforcements) — the caller
        // included, since the card does not say "other".
        for (const chosen of seatSubsets(standing)) {
          options.push({
            id: `terms:${chosen.join(",")}`,
            kind: "chooseTerms",
            label: `Choose: ${chosen.join(", ")}`,
            params: { seats: chosen.join(",") },
          });
        }
      } else if (primitive.kind === "refChooseSeatsBurn") {
        // Non-empty subsets of standing Methuselahs, or exactly N of them
        // when the card says "choose A Methuselah".
        for (const chosen of seatSubsets(standing, primitive.chooseExactly)) {
          options.push({
            id: `terms:${chosen.join(",")}`,
            kind: "chooseTerms",
            label: `Choose: ${chosen.join(", ")}`,
            params: { seats: chosen.join(",") },
          });
        }
      } else if (primitive.kind === "refPutInPlayOnSeats" && !frame.fromCardInPlay) {
        // "Choose a Methuselah" / "one or more Methuselahs who are not
        // chosen for any other Year of Fortune in play" — the caller
        // included, since neither card says "another". Not for the LATER
        // referendum to burn the card in play (Year of Fortune), which
        // chooses nobody.
        const free = freeChosenSeats(state, spec.name);
        for (const chosen of seatSubsets(free, primitive.choose === "one" ? 1 : undefined)) {
          options.push({
            id: `terms:${chosen.join(",")}`,
            kind: "chooseTerms",
            label: `${spec.name} on ${chosen.join(", ")}`,
            params: { seats: chosen.join(",") },
          });
        }
      }
      if (primitive.kind === "refExpelMinions") {
        // "Choose up to two minions" — every subset of that size or
        // smaller, the empty one included: "up to" permits none, and the
        // legal-move generator does not get to leave a legal choice out.
        const all = ops_allMinionIds(state);
        const subsets: string[][] = [[]];
        for (let i = 0; i < all.length; i++) {
          subsets.push([all[i]!]);
          for (let j = i + 1; j < all.length; j++) {
            if (primitive.upTo >= 2) subsets.push([all[i]!, all[j]!]);
          }
        }
        for (const chosen of subsets) {
          options.push({
            id: `terms:${chosen.join(",") || "none"}`,
            kind: "chooseTerms",
            label: chosen.length === 0 ? "Choose nobody" : `Expel: ${chosen.join(", ")}`,
            params: { minions: chosen.join(",") },
          });
        }
      }
      if (primitive.kind === "refLockAndAllocate") {
        // "Choose X ready unlocked Anarchs you control and allocate 2X
        // points among one or more Methuselahs, locations, and equipment."
        // Both halves ride in the option id: X is not known until the
        // Anarchs are chosen, so the two cannot be separate decisions (§4).
        const caller = state.seats.find((s) => s.id === frame.caller);
        const pool = (caller?.minions ?? []).filter(
          (m) => isReady(m) && !m.locked && m.sect === primitive.sect,
        );
        // Recipients: every standing Methuselah (uncapped — a point is
        // 1 pool), plus every location and equipment in play (capped at 1
        // — a point BURNS the card, so a second is wasted).
        const cards: string[] = [];
        const capsFor: number[] = standing.map(() => Infinity);
        for (const s of state.seats) {
          if (s.ousted) continue;
          for (const p of s.permanents) {
            if (p.tags.includes("location")) cards.push(`card:${p.card.id}`);
          }
          for (const m of s.minions) {
            for (const p of m.attached) {
              if (p.tags.includes("equipment")) cards.push(`card:${p.card.id}`);
            }
          }
        }
        const targets = [...standing, ...cards];
        const caps = [...capsFor, ...cards.map(() => 1)];
        for (const subset of nonEmptySubsets(pool.map((m) => m.id))) {
          const points = subset.length * primitive.pointsEach;
          for (const alloc of enumerateAllocations(targets, points, 1, caps)) {
            const s = allocToParams(alloc);
            options.push({
              id: `terms:${subset.join(",")}:${s}`,
              kind: "chooseTerms",
              label: `Lock ${subset.join(", ")}; allocate ${s}`,
              params: { minions: subset.join(","), alloc: s },
            });
          }
        }
      }
      return options; // refBurnPerMinion: no terms
    },

    applyReferendum(frame, ops) {
      if (!primitive) return;
      const standing = ops.state.seats.filter((s) => !s.ousted);
      switch (primitive.kind) {
        case "handWindow":
          // A political action played by hand: its effect is due when the
          // referendum PASSES, and the caller applies it
          // (docs/hand-play-design.md §2). This runs inside the passed
          // referendum's aftermath scope, so the window is part of the
          // effect and the referendum waits for Done.
          raiseHandWindow(ops, {
            seat: frame.caller,
            cardName: spec.name,
            cardId: frame.cardInstanceId ?? "",
            ...(primitive.damage ? { damage: primitive.damage } : {}),
            ...(primitive.skipUnlock ? { skipUnlock: true } : {}),
          });
          break;
        case "refBurnPerMinion": {
          for (const s of standing) {
            const n = s.minions.filter((m) => !primitive.lockedOnly || m.locked).length;
            if (n > 0) ops.emit({ type: "PoolBurned", seat: s.id, amount: n });
          }
          break;
        }
        case "refAllocateBurn": {
          // Terms may be absent when no legal choice existed (the
          // referendum then passes with no effect).
          const alloc = frame.terms["alloc"];
          if (!alloc) break;
          for (const [seat, x] of parseAlloc(alloc)) {
            ops.emit({ type: "PoolBurned", seat, amount: x });
          }
          // "…and the chosen Methuselah gains 1 pool" (§2).
          const chosen = frame.terms["chosen"];
          if (primitive.beneficiary && chosen) {
            ops.emit({
              type: "PoolGained",
              seat: chosen,
              amount: primitive.beneficiary.gainPool,
            });
          }
          break;
        }
        case "refSectPayout": {
          for (const s of standing) {
            const anarchs = s.minions.filter(
              (m) => m.kind === "vampire" && m.sect === primitive.sect,
            );
            // The two halves count DIFFERENT things: every qualifying
            // vampire gains blood, but the Methuselah gains once (§3). And
            // only the first prints "ready": "each READY Anarch gains 1
            // blood", "each Methuselah controlling AN Anarch gains 1 pool"
            // (Anarch Salon), so a torpid Anarch earns the pool (§6.7).
            for (const m of anarchs) {
              if (primitive.blood > 0 && isReady(m)) {
                ops.emit({ type: "BloodGained", minion: m.id, amount: primitive.blood });
              }
            }
            if (anarchs.length > 0 && primitive.poolPerController > 0) {
              ops.emit({
                type: "PoolGained",
                seat: s.id,
                amount: primitive.poolPerController,
              });
            }
          }
          break;
        }
        case "refClanBloodBurn": {
          // "Each <clan> burns N blood. Each <clan> with ZERO blood THEN
          // goes into torpor" — two steps, in that order: the torpor reads
          // what the burn left, which is the whole card. A vampire who was
          // already empty goes to torpor too, which is what "each with zero
          // blood" says (docs/torpor-prey-design.md §6).
          const hit: MinionId[] = [];
          for (const seat of standing) {
            for (const m of seat.minions) {
              if (m.kind !== "vampire" || m.clan !== primitive.clan) continue;
              const owed = Math.min(primitive.blood, m.blood);
              if (owed > 0) ops.emit({ type: "BloodBurned", minion: m.id, amount: owed });
              hit.push(m.id);
            }
          }
          if (primitive.torporAtZero === true) {
            for (const id of hit) {
              const m = findMinion(ops.state, id);
              if (m && !m.inTorpor && m.blood === 0) ops.sendToTorpor(id);
            }
          }
          break;
        }
        case "refClanBoon": {
          const clan = frame.terms["clan"];
          if (!clan) break;
          for (const s of standing) {
            // "For each VAMPIRE of the chosen clan" — an ally has no clan
            // at all, so it is excluded by construction (§1).
            const n = s.minions.filter((m) => m.kind === "vampire" && m.clan === clan).length;
            if (n > 0) {
              ops.emit({
                type: "PoolGained",
                seat: s.id,
                amount: n * primitive.poolPerVampire,
              });
            }
          }
          break;
        }
        case "refPerMinion": {
          const w = primitive.who ?? {};
          const matches = (m: MinionState): boolean =>
            (w.kind === undefined || m.kind === w.kind) &&
            (w.ready !== true || isReady(m)) &&
            (w.inTorpor === undefined || m.inTorpor === w.inTorpor) &&
            (w.maxCapacity === undefined || capacityOf(m) <= w.maxCapacity) &&
            (w.minCapacity === undefined || capacityOf(m) >= w.minCapacity) &&
            (w.clan === undefined || m.clan === w.clan) &&
            (w.sects === undefined || (m.sect !== null && w.sects.includes(m.sect)));
          for (const s of standing) {
            const hits = s.minions.filter(matches);
            // "X+1 pool, where X is …" is charged at X = 0 too, so the
            // early return can only skip a seat when there is no flat
            // term either (design §3).
            if (primitive.effect === "gainBlood") {
              // "…gains 1 blood from the blood bank" — the BloodGained
              // applier returns any excess over capacity to the bank (p. 21).
              for (const m of hits) ops.emit({ type: "BloodGained", minion: m.id, amount: primitive.amount });
              // "…and each vampire with capacity of 8 or more IN ANY
              // UNCONTROLLED REGION gains 1 blood" (Honor the Elders).
              if (primitive.alsoUncontrolled) {
                for (const u of s.uncontrolled) {
                  const cap = u.card.capacity ?? 0;
                  if (w.minCapacity !== undefined && cap < w.minCapacity) continue;
                  if (w.maxCapacity !== undefined && cap > w.maxCapacity) continue;
                  if (w.clan !== undefined && u.card.clan !== w.clan) continue;
                  ops.emit({
                    type: "UncontrolledBloodAdded",
                    seat: s.id,
                    minion: u.card.id,
                    amount: primitive.amount,
                  });
                }
              }
              continue;
            }
            if (hits.length === 0 && !primitive.plus) continue;
            if (primitive.effect === "burnBlood") {
              for (const m of hits) {
                // A vampire with less blood than the card asks for burns
                // what it has and is not burned for the shortfall — the
                // card says "burn 1 blood", not "burn 1 blood or be
                // burned" (contrast Robert Carter).
                const n = Math.min(primitive.amount, m.blood);
                if (n > 0) ops.emit({ type: "BloodBurned", minion: m.id, amount: n });
              }
            } else {
              const total = hits.length * primitive.amount + (primitive.plus ?? 0);
              if (total > 0) {
                ops.emit({
                  type: primitive.effect === "gainPool" ? "PoolGained" : "PoolBurned",
                  seat: s.id,
                  amount: total,
                });
              }
            }
          }
          break;
        }
        case "refPerSeatCards": {
          // The counts are taken for EVERY seat before any pool moves, so
          // an ousting earlier in the table cannot change a later seat's
          // tally — the `refStealPerSeat` precedent one case down.
          const count = primitive.count;
          /** Every entry on the table, bucketed by who CONTROLS it.
           *
           *  `seat.permanents` alone is wrong here and would be wrong
           *  quietly: an equipment or a retainer lives on a MINION, so a
           *  count of "each equipment, location or retainer you control"
           *  taken off the seat's own list would see only the locations.
           *  The `allEntries` lesson, in a tally rather than a hook. And
           *  the controller is read off the entry, since a master played
           *  on another Methuselah's minion stays yours (p. 16). */
          const tagHits = new Map<string, number>();
          if (count.of === "permanents") {
            for (const s of ops.state.seats) {
              const entries = [...s.permanents, ...s.minions.flatMap((m) => m.attached)];
              for (const p of entries) {
                if (!count.tags.some((t) => p.tags.includes(t))) continue;
                const owner = p.controller ?? s.id;
                tagHits.set(owner, (tagHits.get(owner) ?? 0) + 1);
              }
            }
          }
          const tallies = standing.map((s) => {
            if (count.of === "preyAshHeapCrypt") {
              // "…in his or her PREY's ash heap" — this seat's bill is
              // read off somebody else's zone, which is what stops this
              // being a `refPerMinion`. `crypt` is the flag a burnt
              // vampire's ash entry carries; without it the count would
              // quietly include library cards.
              const prey = preyOf(ops.state, s.id);
              const heap = prey === null ? [] : (getSeat(ops.state, prey).ashHeap ?? []);
              return { seat: s.id, n: heap.filter((c) => c.crypt === true).length };
            }
            return { seat: s.id, n: tagHits.get(s.id) ?? 0 };
          });
          for (const { seat, n } of tallies) {
            // "Each Methuselah GAINS 1 pool. Each Methuselah THEN burns…"
            // — both halves run for every standing seat, including one
            // whose tally is zero, which is how a seat with nothing in
            // play comes out ahead.
            if (primitive.everyoneGains) {
              ops.emit({ type: "PoolGained", seat, amount: primitive.everyoneGains });
            }
            const total = n * primitive.amount;
            if (total > 0) {
              ops.emit({
                type: primitive.effect === "gainPool" ? "PoolGained" : "PoolBurned",
                seat,
                amount: total,
              });
            }
          }
          break;
        }
        case "refStealPerSeat": {
          const caller = ops.state.seats.find((s) => s.id === frame.caller);
          if (!caller || caller.ousted) break;
          // The condition is read for EVERY seat before any pool moves,
          // so the caller's own gains cannot change who qualifies further
          // down the table.
          const qualifies = (s: (typeof standing)[number]): boolean => {
            if (s.id === caller.id) return false; // "each Methuselah" ≠ you
            if ("morePoolThanCaller" in primitive.from) return s.pool > caller.pool;
            const bound = primitive.from.noVampireAboveCapacity;
            return !s.minions.some((m) => m.kind === "vampire" && capacityOf(m) > bound);
          };
          const victims = standing.filter(qualifies);
          for (const v of victims) {
            // A steal takes what is there. A seat with 0 pool gives
            // nothing, and one with 1 gives 1 even when the card says 2 —
            // the caller gains only what actually moved.
            const n = Math.min(primitive.amount, v.pool);
            if (n <= 0) continue;
            ops.emit({ type: "PoolBurned", seat: v.id, amount: n });
            ops.emit({ type: "PoolGained", seat: caller.id, amount: n });
          }
          break;
        }
        case "refClanDiversity": {
          for (const s of standing) {
            // DISTINCT clans of READY vampires. An ally has no clan and a
            // vampire in torpor is not ready, so both drop out here
            // rather than being counted and subtracted.
            const clans = new Set(
              s.minions
                .filter((m) => m.kind === "vampire" && isReady(m) && m.clan !== null)
                .map((m) => m.clan as string),
            );
            if (clans.size > 0) {
              ops.emit({
                type: "PoolGained",
                seat: s.id,
                amount: clans.size * primitive.poolPerClan,
              });
            }
          }
          break;
        }
        case "refLockClan": {
          const clan = frame.terms["clan"];
          if (!clan) break;
          for (const s of standing) {
            for (const m of s.minions) {
              // "ALL vampires of that clan" — every Methuselah's, the
              // caller's own included, and locking an already-locked
              // vampire is a no-op rather than an error.
              if (m.kind === "vampire" && m.clan === clan && !m.locked) {
                ops.emit({ type: "MinionLocked", minion: m.id });
              }
            }
          }
          break;
        }
        case "refLockSeatMinions": {
          const seat = frame.terms["seat"];
          if (!seat || getSeat(ops.state, seat).ousted) break;
          // "…must immediately lock ALL of his or her minions" — a vampire
          // or ally (p. 43), in torpor too, the `refLockClan` reading;
          // "the minions do not unlock as normal during the Methuselah's
          // next unlock phase" is the one-shot `skipNextUnlock`, set on an
          // already-locked minion as well, since it is about the next
          // unlock and not about this lock.
          for (const m of getSeat(ops.state, seat).minions) {
            if (!m.locked) ops.emit({ type: "MinionLocked", minion: m.id });
            m.skipNextUnlock = true;
          }
          break;
        }
        case "refBurnSeatOrLocation": {
          const seat = frame.terms["seat"];
          const location = frame.terms["location"];
          if (seat) ops.emit({ type: "PoolBurned", seat, amount: primitive.poolBurn });
          // The location can have left play between the terms and the
          // tally, so this is a find rather than an assumption.
          if (location && entryStillInPlay(ops.state, location)) ops.burnPermanent(location);
          break;
        }
        case "refAttachToChosen": {
          if (!frame.cardInstanceId) break;
          // The card's own later referendum ("Camarilla vampires can call
          // a referendum to burn this card") is the same instance —
          // `fromCardInPlay` is what tells the two apart, as War of Ages
          // established.
          if (frame.fromCardInPlay) {
            ops.burnPermanent(frame.cardInstanceId);
            break;
          }
          const bearer = frame.terms["minion"];
          if (!bearer || !findMinion(ops.state, bearer)) break;
          ops.putPermanentInPlay({
            card: { id: frame.cardInstanceId, name: spec.name },
            seat: frame.caller,
            attachTo: bearer,
            statics: spec.permanent?.statics ?? {},
            tags: spec.permanent?.tags ?? [],
            // On somebody else's vampire, but it answers to the Methuselah
            // who called it (p. 16) — the Priority Contract record. Left
            // out, the bearer's controller read as its controller.
            controller: frame.caller,
          });
          // "…and UNLOCK THIS ACTING VAMPIRE" (Scourge) — on a pass only,
          // which is the only way here. Delaying Tactics' guard: a caller
          // still in play and still locked.
          if (primitive.unlockCaller && frame.callingMinion) {
            const c = findMinion(ops.state, frame.callingMinion);
            if (c?.locked) ops.emit({ type: "MinionUnlocked", minion: c.id });
          }
          // "…search your library for an equipment card" (Alastor): the
          // caller searches after the card is on, and finding nothing is
          // an answer [LSJ 20050331-2].
          if (primitive.fetchEquipment) {
            ops.raiseChoice({
              seat: frame.caller,
              cardName: spec.name,
              cardId: frame.cardInstanceId,
              key: "fetchEquipment",
              params: { bearer },
              optional: false,
            });
          }
          break;
        }
        case "refMoveLocation": {
          const location = frame.terms["location"];
          const seat = frame.terms["seat"];
          if (!location || !seat || !entryStillInPlay(ops.state, location)) break;
          ops.changePermanentControl(location, seat);
          break;
        }
        case "refPutInPlayOnSeats": {
          // The later referendum "to burn this card" (Year of Fortune).
          if (!frame.cardInstanceId) break;
          if (frame.fromCardInPlay) {
            ops.burnPermanent(frame.cardInstanceId);
            break;
          }
          // Re-read at resolution: a chosen seat can be ousted during the
          // polling, and a card that names nobody still enters play, as the
          // card says it does [LSJ 20021008].
          const chosen = (frame.terms["seats"] ?? "").split(",").filter(Boolean);
          ops.putPermanentInPlay({
            card: { id: frame.cardInstanceId, name: spec.name },
            seat: frame.caller,
            attachTo: null,
            statics: spec.permanent?.statics ?? {},
            tags: [...(spec.permanent?.tags ?? [])],
            chosenSeats: chosen,
          });
          break;
        }
        case "refPutInPlay": {
          // "Successful referendum means this card is put in play" (War of
          // Ages). The card was held aside at action resolution rather
          // than burned (`holdsCardForReferendum`), so it is here to place.
          //
          // The same handler also owns the LATER referendum its own
          // `vulnerableTo` grants ("vampires can call a referendum to burn
          // this card"), which is the same card instance — `fromCardInPlay`
          // is what tells the two apart (design §6).
          if (!frame.cardInstanceId) break;
          if (frame.fromCardInPlay) {
            ops.burnPermanent(frame.cardInstanceId);
            break;
          }
          // "Put this card ON THE ACTING VAMPIRE to represent the unique
          // Camarilla title of Prince of <city>" (Praxis Seizure). The
          // title itself is a tag plus a TitleGranted event, exactly as
          // `permanent.grantsTitle` does it for a master — one convention,
          // so a card that filters on titled minions cannot see one and
          // not the other. A second copy of the same city makes a
          // CONTESTED title, which the engine owns
          // (docs/contested-design.md).
          const onActor = primitive.onActor === true ? frame.callingMinion : null;
          ops.putPermanentInPlay({
            card: { id: frame.cardInstanceId, name: spec.name },
            seat: frame.caller,
            attachTo: onActor,
            statics: spec.permanent?.statics ?? {},
            tags: [...(spec.permanent?.tags ?? []), ...(primitive.grantsTitle ? ["title"] : [])],
            // The aura rides on the entry, as the master compiler passes it.
            // Left off here until wave 121, so a political action that put
            // an aura in play (National Guard Support) radiated nothing.
            ...(spec.permanent?.aura ? { aura: spec.permanent.aura } : {}),
            ...(spec.permanent?.auras ? { auras: spec.permanent.auras } : {}),
          });
          if (primitive.grantsTitle && onActor) {
            ops.emit({
              type: "TitleGranted",
              minion: onActor,
              title: primitive.grantsTitle,
              ...(primitive.grantsTitleCity !== undefined
                ? { city: primitive.grantsTitleCity }
                : {}),
            });
          }
          // "…and if this vampire is NOT an Assamite, lock all Assamites"
          // (Praxis Seizure: Istanbul) — every seat's, read after the title
          // lands; the new prince's own clan is the whole condition.
          // docs/in-this-referendum-design.md §4
          const lockClan = primitive.lockAllOfClanUnlessBearer;
          if (lockClan !== undefined) {
            const prince = onActor ? findMinion(ops.state, onActor) : null;
            if (!prince || prince.clan !== lockClan) {
              for (const s of ops.state.seats) {
                if (s.ousted) continue;
                for (const m of s.minions) {
                  // "lock all Assamites" — no "ready" (§6.7).
                  if (m.kind === "vampire" && !m.locked && m.clan === lockClan) {
                    ops.emit({ type: "MinionLocked", minion: m.id });
                  }
                }
              }
            }
          }
          break;
        }
        case "refExpelMinions": {
          const chosen = frame.terms["minions"];
          if (!chosen) break; // "up to" — the caller may have chosen none
          for (const id of chosen.split(",")) ops.expelMinion(id);
          break;
        }
        case "refLockAndAllocate": {
          const minions = frame.terms["minions"];
          const alloc = frame.terms["alloc"];
          if (!minions || !alloc) break;
          // "…each chosen Anarch is locked" — first, so the log reads in
          // the order the card does.
          for (const id of minions.split(",")) {
            const m = findMinion(ops.state, id);
            if (m && !m.locked) ops.emit({ type: "MinionLocked", minion: id });
          }
          for (const [target, x] of parseAlloc(alloc)) {
            if (target.startsWith("card:")) {
              // "…each location or equipment allocated a point is burned."
              ops.burnPermanent(target.slice("card:".length));
            } else {
              ops.emit({ type: "PoolBurned", seat: target, amount: x });
            }
          }
          break;
        }
        case "refRemoveChosenMinion": {
          const id = frame.terms["minion"];
          if (!id) break;
          // Re-read at resolution. The polling step sits between the
          // choice and the effect, and the chosen minion can be burned,
          // torpored or removed inside it — a derived read must be TOTAL.
          const target = findMinion(ops.state, id);
          if (!target) break;
          switch (primitive.outcome) {
            case "loseTitle":
              // Already untitled is not an error: the title can have been
              // lost between the terms and the tally, and the card is
              // satisfied either way.
              if (target.title !== null) ops.emit({ type: "TitleLost", minion: target.id });
              break;
            case "burn":
              ops.burnMinion(target.id);
              break;
            case "removeFromGame":
              ops.removeMinionFromGame(target.id);
              break;
          }
          break;
        }
        case "refAshHeapToLibrary": {
          // Re-read at resolution: a chosen seat can be ousted during the
          // polling. Asked from the caller to the left (owner, 2026-12-06);
          // a STACK, so raised in reverse. A seat with no library card in
          // its ash heap has nothing to choose and is not asked.
          const chosen = new Set((frame.terms["seats"] ?? "").split(",").filter(Boolean));
          const ring = ops.state.seats.map((s) => s.id);
          const from = Math.max(0, ring.indexOf(frame.caller));
          const order = [...ring.slice(from), ...ring.slice(0, from)].filter(
            (id) =>
              chosen.has(id) &&
              !getSeat(ops.state, id).ousted &&
              ashLibraryCards(ops.state, id).length > 0,
          );
          for (const s of [...order].reverse()) {
            ops.raiseChoice({
              seat: s,
              cardName: frame.cardName,
              cardId: frame.cardInstanceId ?? frame.actionId,
              key: "ashToLibrary",
              params: { left: String(primitive.upTo), moved: "0" },
              optional: false,
            });
          }
          break;
        }
        case "refEachSeatChoosesVampire": {
          // Ask every seat that HAS a ready vampire; the payout then runs for
          // every standing seat, asked or not — "each Methuselah … then burns
          // 5 pool" charges a seat with nothing in play too.
          const askable = standing.filter((s) => readyVampiresOf(ops.state, s.id).length > 0);
          if (askable.length === 0) {
            payEachSeatChoice(primitive, ops);
            break;
          }
          // A STACK, so raising in reverse asks in table order from the caller.
          // Nothing moves between the answers (a choice frame asks nobody else
          // anything), so this is presentation, not a rules requirement.
          for (const s of [...askable].reverse()) {
            ops.raiseChoice({
              seat: s.id,
              cardName: frame.cardName,
              cardId: frame.cardInstanceId ?? frame.actionId,
              key: "tableVampireChoice",
              optional: false,
            });
          }
          break;
        }
        case "refBurnAllKeepable": {
          // Gather every card in scope across the table FIRST, then raise
          // one question each. Nothing is burned here: the burn lives in
          // the answer, so a card cannot be destroyed before its
          // controller has been asked about it.
          type Ransom = { seat: SeatId; id: string; name: string; cost: number };
          const targets: Ransom[] = [];
          const costOf = (name: string): number => ops.registry[name]?.poolCost ?? 0;
          for (const s of standing) {
            if (primitive.what === "location") {
              for (const p of s.permanents) {
                if (p.tags.includes("location")) {
                  targets.push({ seat: s.id, id: p.card.id, name: p.card.name, cost: costOf(p.card.name) });
                }
              }
            } else if (primitive.what === "weapon") {
              // "…his or her MINIONS' weapons": attached, not at seat
              // level, and every minion's, allies included.
              for (const m of s.minions) {
                for (const p of m.attached) {
                  if (p.tags.includes("weapon")) {
                    targets.push({ seat: s.id, id: p.card.id, name: p.card.name, cost: costOf(p.card.name) });
                  }
                }
              }
            } else {
              for (const m of s.minions) {
                if (m.kind === "ally") {
                  targets.push({ seat: s.id, id: m.id, name: m.name, cost: costOf(m.name) });
                }
              }
            }
          }
          // Frames are a STACK, so raising in reverse asks in table order
          // from the caller. The answers are independent — one seat's
          // ransom cannot change another's — so this is presentation
          // rather than a rules requirement, and is documented as such.
          for (const t of [...targets].reverse()) {
            ops.raiseChoice({
              seat: t.seat,
              cardName: frame.cardName,
              cardId: frame.cardInstanceId ?? t.id,
              key: "keepOrBurn",
              params: {
                target: t.id,
                cost: String(t.cost),
                what: primitive.what,
                label: t.name,
              },
            });
          }
          break;
        }
        case "refGiveEdge": {
          // "Successful referendum means THE CHOSEN METHUSELAH GETS THE
          // EDGE" (Regaining the Upper Hand, §5). The term is the same
          // "choose a Methuselah" the burn riders use, so the chosen seat
          // arrives the same way — and "gets" is a take, not a gift from
          // the caller: it may already be the caller's own.
          const chosen = frame.terms["seats"];
          if (!chosen) break;
          const seatId = chosen.split(",")[0];
          if (seatId) ops.takeEdge(seatId);
          break;
        }
        case "refChooseSeatsBurn": {
          const seats = frame.terms["seats"];
          if (!seats) break;
          // "…means EACH Methuselah burns 1 pool AND the chosen
          // Methuselah burns an additional pool": the table's share
          // first, then the chosen seat's own on top of it.
          if (primitive.everySeatBurns !== undefined) {
            for (const s of standing) {
              ops.emit({ type: "PoolBurned", seat: s.id, amount: primitive.everySeatBurns });
            }
          }
          for (const seatId of seats.split(",")) {
            let amount = primitive.base;
            const bonus = primitive.capBonus;
            if (bonus) {
              const seat = ops.state.seats.find((s) => s.id === seatId);
              const hit = seat?.minions.some(
                (m) =>
                  m.kind === "vampire" &&
                  isReady(m) &&
                  (bonus.atMost === undefined || capacityOf(m) <= bonus.atMost) &&
                  (bonus.atLeast === undefined || capacityOf(m) >= bonus.atLeast),
              );
              if (hit) amount += bonus.extra;
            }
            // "…plus 3 additional pool if they control a ready TITLED vampire"
            // (Eat the Rich) — `capBonus`'s sibling, a different question about
            // the same ready vampires. docs/in-this-referendum-design.md §3
            const tb = primitive.titledBonus;
            if (tb) {
              const seat = ops.state.seats.find((s) => s.id === seatId);
              const titled = seat?.minions.some(
                (m) => m.kind === "vampire" && isReady(m) && m.title !== null,
              );
              if (titled) amount += tb.extra;
            }
            ops.emit({ type: "PoolBurned", seat: seatId, amount });
          }
          break;
        }
        default:
          break;
      }
    },

    // "If this referendum FAILS, the acting vampire burns 1 blood" (The
    // Final Nights). A total lookup: the caller can have left play during
    // its own referendum, and a throw here would surface as a game nobody
    // can answer.
    ...(spec.referendumFail
      ? {
          applyReferendumFailed(frame: ReferendumFrame, ops: EngineOps): void {
            const fail = spec.referendumFail!;
            const caller = frame.callingMinion ? findMinion(ops.state, frame.callingMinion) : null;
            if (!caller) return;
            const n = Math.min(fail.callingVampireBurnsBlood ?? 0, caller.blood);
            if (n > 0) ops.emit({ type: "BloodBurned", minion: caller.id, amount: n });
            // "…this acting vampire takes N unpreventable damage" (Rant!)
            // — environmental, so nothing can dodge or prevent it (p. 31).
            if (fail.callingVampireDamage) {
              ops.applyEnvironmentalDamage(caller.id, fail.callingVampireDamage, false);
            }
          },
        }
      : {}),
  };
}

export function compileSpec(spec: CardSpec): CardHandler {
  const handler = compileByType(spec);
  // Frenzy keyword (p. 32): a hook for frenzy-referencing effects.
  if (spec.frenzy) {
    handler.isFrenzy = true;
    // …and WHICH combatant this mode is used ON, so a cancel/immunity
    // effect never has to read another card's spec. Central here for the
    // same reason as `requiresDisciplines`.
    handler.frenzyTargetsOpponent = (mode, variant) =>
      spec.modes.length > 0 &&
      frenzyTargetSide(modeOf(spec, mode, variant), "acting") === "opposing";
  }
  // "Cards requiring Fortitude / Auspex / …" — added here rather than in
  // each compiler so every spec-compiled card answers the question and no
  // card author has to remember it (docs/discipline-filtered-design.md §2).
  // Total by construction: this runs on EVERY card play, so a spec with
  // no modes must answer "requires nothing" rather than throw.
  handler.requiresDisciplines = (mode, variant) =>
    spec.modes.length === 0 ? [] : modeDisciplines(modeOf(spec, mode, variant));
  // "Cards requiring 1 or more Disciplines AT THE SUPERIOR LEVEL" (The
  // Slow Withering) — the level half of the same question, asked of the
  // chosen mode. docs/gehenna-taxes-design.md §2
  handler.requiresSuperiorDiscipline = (mode, variant) => {
    if (spec.modes.length === 0) return false;
    const m = modeOf(spec, mode, variant);
    return m.level === "superior" && modeDisciplines(m).length > 0;
  };
  // "Do not replace until …", in both its forms. CENTRAL, because it used
  // to be wired in the combat and modifier compilers only — so an EVENT
  // carrying the clause (Narrow Minds, wave 31) silently replaced its card
  // at once. A question asked in two places drifts; asked in none, it is
  // simply wrong.
  if (spec.delayedReplace) handler.delayedReplace = spec.delayedReplace;
  if (spec.delayedReplaceUntil) handler.delayedReplaceUntil = spec.delayedReplaceUntil;
  if (spec.successUnlocksActor) handler.successUnlocksActor = spec.successUnlocksActor;
  if (spec.huntAction) handler.huntAction = true;
  // The printed type line, for cancel-as-played effects that name a type.
  // A dual-typed Action Modifier/Reaction really is a reaction card, so it
  // counts as one however this particular play is being made.
  if (spec.cardType === "reaction" || spec.cardType === "modifierOrReaction") {
    handler.isReactionCard = true;
  }
  // "Unique." and "which printed versions could this minion bring into
  // play" — both asked by a DIFFERENT card ("equip this vampire with a
  // non-unique equipment from your hand"), which has no reference to this
  // spec. Central here for the same reason as `costTypes` below.
  // docs/play-from-hand-design.md §7
  if (spec.unique) handler.isUnique = true;
  // A master put in play from a pile (docs/hand-play-design.md §12.10.2
  // question 11): its kinds as it would sit in play, as `compileMasterCard`
  // tags it, and the entry itself for a PLAIN master only. Everything that
  // master's own resolution does beyond placing it (counters, an aura, a
  // title, a payout, a chosen minion of another seat) is a reason to leave
  // it out rather than a clause to drop.
  if (spec.cardType === "master" && spec.permanent) {
    const p = spec.permanent;
    const tags = [...(p.tags ?? []), ...(p.exclusiveKey ? [p.exclusiveKey] : [])];
    handler.masterTags = () => [...tags];
    const mode = spec.modes[0];
    const plain =
      !spec.trophy &&
      !spec.oncePerTurnByName &&
      !spec.oncePerGameByName &&
      spec.modes.length <= 1 &&
      (mode === undefined || (mode.discipline === null && mode.effects.length === 0)) &&
      p.bloodStore === undefined &&
      p.aura === undefined &&
      p.auras === undefined &&
      p.costSource === undefined &&
      p.grantsTitle === undefined &&
      !p.bloodToPool &&
      !p.attachClan &&
      !p.attachAnyMinion &&
      (p.attach === undefined || p.attach.scope === "own") &&
      spec.requiresControlledSect === undefined &&
      spec.requiresControlledClan === undefined &&
      spec.requiresControlledTitle === undefined &&
      spec.requiresControlledPath === undefined &&
      spec.requiresControlledCapacityAbove === undefined;
    if (plain) {
      handler.masterEntry = (state, seat, bearer) => {
        const attaches = p.attach !== undefined;
        // "Put this card on a minion you control" (Secure Haven): the
        // bearer must be one its own play could have chosen.
        if (attaches && !attachTargets(state, seat, spec).some((m) => m.id === bearer.id)) return null;
        return { statics: p.statics, tags: [...tags], attaches };
      };
    }
  }
  handler.modesPlayableBy = (m, ignoreRequirements) => {
    if (!ignoreRequirements && !meetsRequirements(m, spec)) return [];
    if (spec.modes.length === 0) return ["basic"];
    return spec.modes
      .filter((mode) => ignoreRequirements || canPlayMode(m, mode, spec, null))
      .map((mode) => mode.level);
  };
  // The types a play-cost modifier can key on. Central for the same
  // reason as `requiresDisciplines` (docs/play-cost-design.md §2).
  handler.costTypes = (mode, variant) => {
    const types = [...COST_TYPES_BY_CARD_TYPE[spec.cardType]];
    // "Strike cards" is narrower than a type line: a combat card whose
    // CHOSEN mode sets a strike (Ensnare a Beast names these).
    if (spec.modes.length > 0) {
      const m = modeOf(spec, mode, variant);
      if (combatWindowFor(m) === "combat.chooseStrike") types.push("strike");
    }
    return types;
  };
  // What this mode would DO, in families — so an agent can weigh one play
  // against another without reading card text, and the screen could one
  // day say (docs/richer-options-design.md §5). Per MODE, because the
  // answer differs by mode: a card whose superior bleeds and whose
  // inferior only adds stealth must not report the same summary for both.
  handler.playEffects = (mode, variant) =>
    summariseMode(spec, spec.modes.length === 0 ? [] : modeOf(spec, mode, variant).effects);
  // A mode that cancels the card it is played against (Anticipation's
  // superior, Death Seeker, Disengage) — per MODE, since Anticipation's
  // basic does not. docs/out-of-turn-cancels-design.md §4
  const cancelKinds = new Set(["cancelStrikeCard", "cancelCombatCard"]);
  if (spec.modes.some((m) => m.effects.some((e) => cancelKinds.has(e.kind)))) {
    handler.cancelsAsPlayed = (mode) =>
      modeOf(spec, mode, undefined).effects.some((e) => cancelKinds.has(e.kind));
  }
  // A card played by hand whose line cancels "as it is played" says so too,
  // so Dark Influences' shield sees it as it sees a built cancel. Any line
  // at the level: only such a line is offered in an as-played window, and
  // `cancels` is stamped only there (§9.4 gap 4).
  if (spec.modes.some(isHandAsPlayed)) {
    handler.cancelsAsPlayed = (mode) => spec.modes.some((m) => m.level === mode && isHandAsPlayed(m));
  }
  // Played "as the action is announced" — per MODE, since Form of the
  // Cobra's superior is and its strike is not [ANK 20190425].
  const asAnnouncedRules: UsabilityRule[] = ["onlyAsAnnounced", "asUndeadRecruit"];
  const asAnn = (rules: UsabilityRule[] | undefined) =>
    (rules ?? []).some((r) => asAnnouncedRules.includes(r));
  if (asAnn(spec.usable) || spec.modes.some((m) => asAnn(m.usable))) {
    handler.playedAsAnnounced = (mode) =>
      asAnn(spec.usable) || (spec.modes.length > 0 && asAnn(modeOf(spec, mode, undefined).usable));
  }
  // "The blocking minion's controller can burn 1 pool to cancel this card
  // as it is played" (True Love's Face). Computed from the STATE, not the
  // option's params: "the blocking minion" is a fact about the live block
  // attempt (docs/cheap-tail-design.md §6).
  if (spec.payToCancel) {
    const ptc = spec.payToCancel;
    handler.payToCancelFor = (state, seat, _params, mode) => {
      const extra = {
        ...(ptc.discardCombatCards ? { discardCombatCards: ptc.discardCombatCards } : {}),
        ...(ptc.refundsCost ? { refundsCost: true } : {}),
      };
      if (ptc.who === "anyMethuselah") {
        // Who the card would hurt, read off the board as it is played (the
        // cost already paid) — the one effect that names a victim. Absent
        // means it would hurt nobody as things stand, which is the bot's
        // cue not to pay. docs/out-of-turn-cancels-design.md §6
        const burn = (spec.modes[0]?.effects ?? []).find((e) => e.kind === "preyBurnsPoolIfRicher");
        const prey = preyOf(state, seat);
        const harms =
          burn && getSeat(state, prey).pool > getSeat(state, seat).pool ? { harms: prey } : {};
        return { seat: "any" as const, pool: ptc.pool, ...extra, ...harms };
      }
      if (ptc.who === "opposingMinion") {
        // "THEY can discard…" on a combat card is the other combatant's
        // controller — the seat playing the card is the one side, so the
        // payer is whichever combatant is not theirs.
        const cf = state.frames.find((f) => f.kind === "combat");
        if (cf?.kind !== "combat") return null;
        const foe = cf.actingSeat === seat ? cf.opposingSeat : cf.actingSeat;
        return { seat: foe, pool: ptc.pool, ...extra };
      }
      const ba = state.frames.find((f) => f.kind === "blockAttempt");
      if (ba?.kind !== "blockAttempt") return null;
      const blocker = findMinion(state, ba.blocker);
      if (!blocker) return null;
      // "The blocking MINION can burn N blood or life" (Crocodile's
      // Tongue) — priced by the level played, paid by the minion.
      if (ptc.blockerBlood) {
        const amount = ptc.blockerBlood[mode === "superior" ? "superior" : "basic"];
        if (amount === undefined) return null;
        return {
          seat: blocker.controller,
          pool: 0,
          minionBlood: { minion: blocker.id, amount },
          ...extra,
        };
      }
      return { seat: blocker.controller, pool: ptc.pool, ...extra };
    };
  }
  // "Cancel a STRIKE card as it is played" (The Vozhd of Gravesend) — the
  // same question `costTypes` already answers, exposed on its own so it
  // can be stamped onto the card-play frame (docs/vozhd-allies-design.md
  // §5). Per MODE: a dual-mode combat card can have one strike mode and
  // one that is not.
  handler.isStrikeCard = (mode, variant) => {
    if (spec.modes.length === 0) return false;
    return combatWindowFor(modeOf(spec, mode, variant)) === "combat.chooseStrike";
  };
  // Printed keywords ("Grapple.", "Aim."), central for the same reason as
  // the queries above (docs/weapon-riders-design.md §5).
  handler.cardKeywords = () => spec.keywords ?? [];
  if (spec.trophy) {
    const t = spec.trophy;
    handler.trophy = () => ({
      statics: spec.permanent?.statics ?? {},
      tags: [TROPHY_TAG, TROPHY_AWARDED_TAG, ...(spec.permanent?.tags ?? [])],
      ...(t.maxPerVampire !== undefined ? { maxPerVampire: t.maxPerVampire } : {}),
      ...(t.counters !== undefined ? { counters: t.counters } : {}),
      ...(spec.permanent?.costSource ? { costSource: spec.permanent.costSource } : {}),
      ...(t.becomesVampire ? { becomesVampire: t.becomesVampire } : {}),
    });
  }
  // "Only usable if a bleed WOULD BE SUCCESSFUL" (Spying Mission superior) —
  // what a Major Boon leaves playable [LSJ 20090205]. Central for the same
  // reason, and per mode. docs/boons-design.md §3
  if (spec.modes.some((m) => m.usable?.includes("ifActionWouldSucceed"))) {
    handler.playableWhenActionWouldSucceed = (mode) =>
      spec.modes.some(
        (m) => (mode === null || m.level === mode) && m.usable?.includes("ifActionWouldSucceed"),
      );
  }
  // "Only one X may be played in a game" — read by the engine's one hand-play
  // enumerator, so it holds for every card TYPE rather than for the one type
  // whose compiler happened to check it (docs/hand-churn-design.md §4).
  if (spec.oncePerGameByName) handler.oncePerGameName = spec.name;
  // Does this MODE restrict the opposing minion's CHOICE OF STRIKES?
  // Central for the same reason, and scoped by the rulings rather than by
  // what looks like a restriction: "cannot use equipment" and "hand
  // strikes only" are in; maneuvers, presses, range, dodges, additional
  // strikes, equipment destruction and Discipline bars are OUT
  // [LSJ 20050221]. `restrictOpponent` carries all three of maneuver,
  // press and equipment, so the test is on the FIELD, not the kind.
  // docs/cancel-in-combat-design.md §3
  handler.restrictsStrikeChoice = (mode, variant) => {
    if (spec.modes.length === 0) return null;
    const effects = modeOf(spec, mode, variant).effects;
    // Named rather than a boolean, because the two bars are cancellable
    // under different conditions (§3): the equipment one restricts
    // nothing for a minion holding no weapon.
    if (effects.some((e) => e.kind === "handStrikesOnly")) return "strikes";
    if (effects.some((e) => e.kind === "restrictOpponent" && e.equipment === true)) {
      return "equipment";
    }
    return null;
  };
  // What this card becomes once in play. Two type compilers set these;
  // every other card that carries a `permanent` block — a political
  // action that attaches itself (Archon), an action that puts itself in
  // play — answered `undefined`, which is the silent-default failure
  // `backfillCentralQueries` was written for.
  if (spec.permanent) {
    handler.permanentStatics ??= spec.permanent.statics;
    handler.permanentTags ??= spec.permanent.tags ?? [];
  }
  // The clan half of the "Requires a …" line, central for exactly the same
  // reason ("after a successful action requiring HECATA or [obl]" —
  // Cappadocian Crypt; docs/blood-locations-design.md §5).
  handler.requiresClans = () => spec.requiresClan ?? [];
  // The burn option icon (p. 17): discardable when NO minion this seat
  // controls meets the card's requirements or is a legal target for it —
  // the spec's own `requires*` fields and its attach filter, read over
  // every controlled minion (a Salubri in torpor is still "a minion who
  // meets the requirements"). docs/burn-option-design.md
  if (spec.burnOption) {
    handler.burnOptionDiscardable = (state, seatId) => {
      const clan = spec.permanent?.attachClan;
      return !getSeat(state, seatId).minions.some(
        (m) =>
          meetsRequirements(m, spec) &&
          (clan === undefined || (m.kind === "vampire" && m.clan === clan)) &&
          (!spec.permanent?.attach || attachTargets(state, seatId, spec).some((t) => t.id === m.id)),
      );
    };
  }
  // "…one card in your ash heap REQUIRING AN ANARCH" (Garibaldi-Meucci
  // Museum) — the exact sibling of requiresClans and requiresDisciplines,
  // added centrally so every spec answers it. docs/ash-heap-design.md §6
  // A required TITLE requires its sect too (pp. 39–40, [LSJ 20080603]):
  // Open War "requires a baron" and so requires an Anarch.
  // docs/granted-action-requirements-design.md §5
  handler.requiresSects = () => [
    ...new Set([
      ...(spec.requiresSect ?? []),
      ...(spec.requiresTitle ?? []).map((t) => TITLE_SECT[t]).filter((s): s is Sect => s !== null),
    ]),
  ];
  // Recurring pool drains and their removal clauses
  // (docs/pool-drain-design.md). Added centrally, because the six cards
  // that carry them are a Master, two Actions and a Political Action —
  // the mechanism crosses card types, so no one compiler owns it.
  const perm = spec.permanent;
  /**
   * ChoiceFrame hooks, keyed by `frame.key`.
   *
   * Two independent spec clauses now raise choices (a search and a
   * store), and assigning `handler.choiceOptions` from each would mean
   * the second silently clobbered the first on any card carrying both.
   * That is the `POLLING_ONLY_EFFECTS` failure mode — a drift that only
   * shows up when a card finally combines the two — so they register by
   * key and one dispatcher reads the map.
   */
  const choiceByKey: Record<
    string,
    {
      options: (frame: ChoiceFrame, state: GameState, registry: HandlerRegistry) => LegalOption[];
      apply: (
        frame: ChoiceFrame,
        choice: Extract<LegalOption, { kind: "answerChoice" }>,
        ops: EngineOps,
      ) => void;
    }
  > = {};

  // "This vampire can burn N blood to be IMMUNE to this damage" (Rutor's
  // Hand superior). The engine raises this frame from the
  // after-resolution damage loop, INSTEAD of inflicting, because the
  // question has to precede the damage.
  //
  // Registered ONLY for a spec that carries `optOutBlood`. Registering it
  // for every card would make `choiceByKey` non-empty everywhere, and the
  // dispatcher at the end of this function installs on exactly that
  // condition — so every card whose choice handling comes from elsewhere
  // would have it overwritten. That is the wraith/zombie wave's own bug
  // from the other side, and it broke Enthrall and Propaganda the first
  // time this was written (docs/ledger-closeout.md §10).
  // "Your prey MAY take the Edge if it is uncontrolled" (Instability) —
  // asked of the PREY, whose frame this is, and answered only while the
  // Edge is still sitting in the middle: between the play and the answer
  // nothing else moves, but reading it again costs nothing and the
  // alternative is a stale offer.
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "preyMayTakeEdge"))) {
    choiceByKey["preyEdge"] = {
      options: (frame, state) =>
        state.edge !== null
          ? []
          : [
              {
                id: `choice:${spec.name}:${frame.cardId}:preyEdge:take`,
                kind: "answerChoice" as const,
                label: `${spec.name}: take the Edge`,
                params: {},
              },
            ],
      apply: (frame, _choice, ops) => {
        if (ops.state.edge === null) ops.takeEdge(frame.seat);
      },
    };
  }

  if (
    spec.modes.some((m) =>
      m.effects.some((e) => e.kind === "selfDamageAfterAction" && e.optOutBlood !== undefined),
    )
  ) {
    choiceByKey["damageOptOut"] = {
    options: (frame) => {
      const blood = frame.params["blood"] ?? "0";
      const amount = frame.params["amount"] ?? "0";
      return [
        {
          id: `choice:${spec.name}:${frame.cardId}:damageOptOut:pay`,
          kind: "answerChoice" as const,
          label: `${spec.name}: burn ${blood} blood to be immune`,
          params: { pay: "1" },
        },
        {
          id: `choice:${spec.name}:${frame.cardId}:damageOptOut:take`,
          kind: "answerChoice" as const,
          label: `Take ${amount} aggravated damage`,
          params: { pay: "" },
        },
      ];
    },
      apply: (frame, choice, ops) => {
        const minion = frame.params["minion"] ?? "";
        const amount = Number(frame.params["amount"] ?? "0");
        const aggravated = frame.params["aggravated"] === "1";
        if (choice.params["pay"]) {
          const blood = Number(frame.params["blood"] ?? "0");
          if (blood > 0) ops.emit({ type: "BloodBurned", minion, amount: blood });
          return;
        }
        ops.applyEnvironmentalDamage(minion, amount, aggravated);
      },
    };
  }

  // "Each Methuselah can choose a ready vampire they control" (Ancient
  // Influence, Reins of Power). MANDATORY with a "nobody" answer: the payout
  // reads EVERY seat's answer, so a declined optional choice — which the
  // handler is never told about — would strand it forever (§2).
  const eachSeatChoice = spec.modes
    .flatMap((m) => m.effects)
    .find((e) => e.kind === "refEachSeatChoosesVampire") as
    | Extract<EffectPrimitive, { kind: "refEachSeatChoosesVampire" }>
    | undefined;
  // "Each chosen Methuselah chooses up to three library cards in their ash
  // heap and shuffles them into their library" (Reinforcements). One card
  // per answer, re-raised while picks remain; MANDATORY with a "done"
  // answer, because the shuffle comes after the last pick and a declined
  // optional choice never reaches the handler.
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "refAshHeapToLibrary"))) {
    choiceByKey["ashToLibrary"] = {
      options: (frame, state) => {
        const opts: LegalOption[] = ashLibraryCards(state, frame.seat).map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:ashToLibrary:${c.id}`,
          kind: "answerChoice" as const,
          label: `${spec.name}: shuffle ${c.name} into your library`,
          params: { card: c.id },
        }));
        opts.push({
          id: `choice:${spec.name}:${frame.cardId}:ashToLibrary:done`,
          kind: "answerChoice" as const,
          label: `${spec.name}: done`,
          params: { card: "" },
        });
        return opts;
      },
      apply: (frame, choice, ops) => {
        const card = choice.params["card"] ?? "";
        let moved = Number(frame.params["moved"] ?? "0");
        const left = Number(frame.params["left"] ?? "0") - (card === "" ? 0 : 1);
        if (card !== "") {
          ops.ashToLibrary(frame.seat, card, "bottom");
          moved += 1;
          if (left > 0 && ashLibraryCards(ops.state, frame.seat).length > 0) {
            ops.raiseChoice({
              seat: frame.seat,
              cardName: frame.cardName,
              cardId: frame.cardId,
              key: "ashToLibrary",
              params: { left: String(left), moved: String(moved) },
              optional: false,
            });
            return;
          }
        }
        // "…and shuffles them into their library": nothing to shuffle in
        // when nothing moved (owner, 2026-12-06).
        if (moved > 0) ops.shuffleLibrary(frame.seat);
      },
    };
  }

  if (eachSeatChoice) {
    choiceByKey["tableVampireChoice"] = {
      options: (frame, state) => {
        const opts: LegalOption[] = [];
        for (const m of readyVampiresOf(state, frame.seat)) {
          opts.push({
            id: `choice:${spec.name}:${frame.cardId}:tableVampireChoice:${m.id}`,
            kind: "answerChoice" as const,
            label: `${spec.name}: choose ${m.name} (capacity ${capacityOf(m)})`,
            params: { minion: m.id },
          });
        }
        opts.push({
          id: `choice:${spec.name}:${frame.cardId}:tableVampireChoice:none`,
          kind: "answerChoice" as const,
          label: `${spec.name}: choose nobody`,
          params: { minion: "" },
        });
        return opts;
      },
      apply: (frame, choice, ops) => {
        const chosen = choice.params["minion"] ?? "";
        getSeat(ops.state, frame.seat).referendumVampireChoice = chosen === "" ? null : chosen;
        // The LAST answer pays the table. "Asked" is recomputed rather than
        // remembered: nothing can have changed it, because a choice frame asks
        // nobody else anything.
        const pending = ops.state.seats.filter((s) => !s.ousted).filter(
          (s) =>
            readyVampiresOf(ops.state, s.id).length > 0 &&
            s.referendumVampireChoice === undefined,
        );
        if (pending.length === 0) payEachSeatChoice(eachSeatChoice, ops);
      },
    };
  }

  // "All <X> are burned. Any Methuselah can keep <theirs> by repaying
  // their pool cost" (Jericho Founding, Kindred Segregation, Peace
  // Treaty). One frame per card; the answer either pays the ransom or
  // burns it.
  if (
    spec.modes.some((m) => m.effects.some((e) => e.kind === "refBurnAllKeepable"))
  ) {
    choiceByKey["keepOrBurn"] = {
      options: (frame, state) => {
        const target = frame.params["target"] ?? "";
        const cost = Number(frame.params["cost"] ?? "0");
        const label = frame.params["label"] ?? target;
        const opts: LegalOption[] = [];
        // The ransom is only offered when the seat can actually pay it.
        // Reading the pool HERE rather than at raise time is what makes
        // that true: an earlier answer in this same sweep may already
        // have spent the pool this one needed.
        if (getSeat(state, frame.seat).pool >= cost) {
          opts.push({
            id: `choice:${spec.name}:${frame.cardId}:keepOrBurn:pay:${target}`,
            kind: "answerChoice" as const,
            label: `${spec.name}: pay ${cost} pool to keep ${label}`,
            params: { target, keep: "1", cost: String(cost) },
          });
        }
        opts.push({
          id: `choice:${spec.name}:${frame.cardId}:keepOrBurn:burn:${target}`,
          kind: "answerChoice" as const,
          label: `Let ${label} burn`,
          params: { target, keep: "" },
        });
        return opts;
      },
      apply: (frame, choice, ops) => {
        const target = choice.params["target"] ?? "";
        if (!target) return;
        if (choice.params["keep"]) {
          const cost = Number(choice.params["cost"] ?? "0");
          if (cost > 0) ops.emit({ type: "PoolBurned", seat: frame.seat, amount: cost });
          return;
        }
        // Total reads on both arms: the whole sweep sits between the
        // referendum and this answer, and an ally can leave play inside
        // it (its life IS its blood).
        if (frame.params["what"] === "ally") {
          if (findMinion(ops.state, target)) ops.burnMinion(target);
          return;
        }
        if (entryStillInPlay(ops.state, target)) ops.burnPermanent(target);
      },
    };
  }

  // "Search your library for an equipment card and equip this vampire
  // with it" — the choice is raised at RESOLUTION (p. 48), so its options
  // and its answer live here rather than in the option id.
  const searchMode = spec.modes.find((m) =>
    m.effects.some((e) => e.kind === "searchEquip"),
  );
  if (searchMode) {
    // The version played rides on the frame: Children of Stone's two
    // levels search on different terms. A frame with none is the first
    // searching mode's, which is every card with one such mode.
    const effFor = (params: Record<string, string>): Extract<EffectPrimitive, { kind: "searchEquip" }> => {
      const m =
        spec.modes.find((x) => x.level === params["level"] && x.effects.some((e) => e.kind === "searchEquip")) ??
        searchMode;
      return m.effects.find((e) => e.kind === "searchEquip") as Extract<EffectPrimitive, { kind: "searchEquip" }>;
    };
    choiceByKey["searchEquip"] = searchChoice(spec.name, effFor);
  }
  // "Search your crypt for a vampire" (Recruitment, Soul Scan) — raised at
  // resolution; its answers are the searcher's own crypt, which only the
  // searcher is asked about. docs/tremere-antitribu-design.md §10.3
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "searchCrypt"))) {
    choiceByKey["searchCrypt"] = {
      options: (frame, state) => {
        const seat = getSeat(state, frame.seat);
        const actor = findMinion(state, frame.params["minion"] ?? "");
        const younger = frame.params["younger"] === "1";
        const maxObf = frame.params["maxObf"];
        const out: LegalOption[] = [];
        const seen = new Set<string>();
        for (const c of seat.crypt) {
          if (c.kind !== "vampire") continue;
          // "Younger" is strictly less capacity, as every younger filter
          // reads it; with no actor left to measure from, nothing is.
          if (younger && (!actor || capacityOf(c) >= capacityOf(actor))) continue;
          const obf = disciplinesOf(c)["obf"];
          if (maxObf === "none" && obf !== undefined) continue;
          if (maxObf === "basic" && obf === "superior") continue;
          // Two copies of one vampire are the same find.
          if (seen.has(c.name)) continue;
          seen.add(c.name);
          out.push({
            id: `choice:${spec.name}:${frame.cardId}:searchCrypt:${c.id}`,
            kind: "answerChoice",
            label: `Find ${c.name}`,
            params: { pick: c.id },
          });
        }
        // p. 14: "searching can result in not finding the card" — always
        // an answer, and it carries the shuffle.
        out.push({
          id: `choice:${spec.name}:${frame.cardId}:searchCrypt:none`,
          kind: "answerChoice",
          label: "Find nothing",
          params: { pick: "none" },
        });
        return out;
      },
      apply: (frame, choice, ops) => {
        const pick = choice.params["pick"] ?? "none";
        const found = getSeat(ops.state, frame.seat).crypt.find((c) => c.id === pick);
        // "Show it to all players and place it face down in your
        // uncontrolled region" — the event's log line names it to every seat.
        if (found) {
          ops.emit({ type: "CryptCardSearched", seat: frame.seat, minion: found.id, name: found.name });
        }
        // "Shuffle afterward", found or not (p. 14).
        ops.emit({ type: "CryptShuffled", seat: frame.seat });
      },
    };
  }
  // "At the end of that combat, if <who is standing>, <payoff>" — the two
  // payoffs that ask a question (docs/rush-outcome-design.md §4). The
  // rider was installed at announcement and the question is raised once
  // the combat frame has popped, so the answer lands here.
  const outcomeMode = spec.modes.find((m) =>
    m.effects.some((e) => e.kind === "actionEnterCombat" && e.outcome),
  );
  if (outcomeMode) {
    const rush = outcomeMode.effects.find(
      (e) => e.kind === "actionEnterCombat" && e.outcome,
    ) as Extract<EffectPrimitive, { kind: "actionEnterCombat" }>;
    const eff = rush.outcome!.effect;
    if (eff.kind === "attachToActor") {
      choiceByKey["attachOutcome"] = {
        options: (frame) => {
          const minion = frame.params["minion"];
          if (!minion) return [];
          return [
            {
              id: `choice:${spec.name}:${frame.cardId}:attachOutcome:yes`,
              kind: "answerChoice",
              label: `Put ${spec.name} on the acting vampire`,
              params: { minion, take: "yes" },
            },
            // "You CAN": declining is a real answer, not a pass — a pass
            // would pop the frame without calling apply, and the card
            // (held back from the ash heap at resolution) would vanish.
            {
              id: `choice:${spec.name}:${frame.cardId}:attachOutcome:no`,
              kind: "answerChoice",
              label: `Decline (burn ${spec.name})`,
              params: { minion, take: "no" },
            },
          ];
        },
        apply: (frame, choice, ops) => {
          const minion = choice.params["minion"];
          if (choice.params["take"] === "yes" && minion && findMinion(ops.state, minion)) {
            ops.putPermanentInPlay({
              card: { id: frame.cardId, name: spec.name },
              seat: frame.seat,
              attachTo: minion,
              statics: eff.statics,
              tags: eff.tags ?? [spec.name],
            });
            return;
          }
          ops.emit({ type: "CardBurned", cardId: frame.cardId, name: spec.name });
        },
      };
    }
    if (eff.kind === "bloodToUncontrolled") {
      choiceByKey["bloodToUncontrolled"] = {
        options: (frame, state) => {
          const amount = Number(frame.params["amount"] ?? "0");
          const clan = frame.params["clan"];
          return getSeat(state, frame.seat)
            .uncontrolled.filter((u) => clan === undefined || u.card.clan === clan)
            .map((u) => ({
              id: `choice:${spec.name}:${frame.cardId}:bloodToUncontrolled:${u.card.id}`,
              kind: "answerChoice" as const,
              label: `Add ${amount} blood to ${u.card.name}`,
              params: { pick: u.card.id },
            }));
        },
        apply: (frame, choice, ops) => {
          const pick = choice.params["pick"];
          if (!pick) return;
          ops.emit({
            type: "UncontrolledBloodAdded",
            seat: frame.seat,
            minion: pick,
            amount: Number(frame.params["amount"] ?? "0"),
          });
        },
      };
    }
  }
  // "…the target Methuselah discards N cards of their choice" (Shroud of
  // Decay). Repeated, non-optional: the target picks WHICH cards go, not
  // whether. docs/ash-heap-design.md §6
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "targetDiscardsOnBleed"))) {
    choiceByKey["targetDiscard"] = {
      options: (frame, state) =>
        getSeat(state, frame.seat).hand.map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:targetDiscard:${c.id}`,
          kind: "answerChoice" as const,
          label: `Discard ${c.name}`,
          params: { pick: c.id, left: frame.params["left"] ?? "1" },
        })),
      apply: (frame, choice, ops) => {
        const pick = choice.params["pick"];
        if (!pick) return;
        // REPLACED. p. 7 is categorical: "whenever an effect changes your
        // hand size or adds or removes cards from your hand, immediately
        // discard down to or draw up to match your hand size." Only a card
        // that says otherwise (Mirror Walk) leaves the hand short, and this
        // one does not. It passed `false` until 2026-09-02.
        ops.discardFromHand(frame.seat, pick, true);
        const left = Number(choice.params["left"] ?? "1") - 1;
        // Ask again until the count is met or the hand runs out — the
        // repeated-frame shape, re-raised rather than looped, so each
        // answer is its own decision in the command log.
        if (left > 0 && getSeat(ops.state, frame.seat).hand.length > 0) {
          ops.raiseChoice({
            seat: frame.seat,
            cardName: spec.name,
            cardId: frame.cardId,
            key: "targetDiscard",
            params: { left: String(left) },
          });
        }
      },
    };
  }
  // "Look at your prey's hand and discard one card of your choice from it"
  // (Revelations basic) — the frame is addressed to the ACTOR and its
  // options name another seat's cards, which is the whole point of the
  // card. docs/last-buildable-design.md §2
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "peekAndDiscard"))) {
    choiceByKey["peekDiscard"] = {
      options: (frame, state) => {
        const victim = frame.params["victim"];
        if (!victim) return [];
        return getSeat(state, victim).hand.map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:peekDiscard:${c.id}`,
          kind: "answerChoice" as const,
          label: `Discard ${c.name} from ${victim}'s hand`,
          params: { pick: c.id, victim, left: frame.params["left"] ?? "1" },
        }));
      },
      apply: (frame, choice, ops) => {
        const pick = choice.params["pick"];
        const victim = choice.params["victim"];
        if (!pick || !victim) return;
        // Replaced, p. 7: a card leaving a hand is drawn back up whatever
        // took it out.
        ops.discardFromHand(victim, pick, true);
        const left = Number(choice.params["left"] ?? "1") - 1;
        if (left > 0 && getSeat(ops.state, victim).hand.length > 0) {
          ops.raiseChoice({
            seat: frame.seat,
            cardName: spec.name,
            cardId: frame.cardId,
            key: "peekDiscard",
            params: { victim, left: String(left) },
          });
        }
      },
    };
  }
  // "If the bleed is successful, you can lock a minion controlled by the
  // target Methuselah" (Break the Bonds) — raised only when several are
  // legal; one is automatic, none does nothing (the Brujah Debate
  // precedent). docs/taking-actions-design.md §7
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "lockTargetMinionOnBleed"))) {
    choiceByKey["lockTarget"] = {
      options: (frame, state) => {
        const out: LegalOption[] = [];
        for (const s of state.seats) {
          if (s.ousted) continue;
          for (const m of s.minions) {
            // "a minion" — no "ready" (§6.7); the auto-pick above agrees.
            if (m.locked) continue;
            // The frame's seat is the ACTOR's; the lockable minions
            // belong to the bleed target, recorded when it was raised.
            if (s.id !== frame.params["target"]) continue;
            out.push({
              id: `choice:${spec.name}:${frame.cardId}:lockTarget:${m.id}`,
              kind: "answerChoice" as const,
              label: `Lock ${m.name}`,
              params: { pick: m.id },
            });
          }
        }
        return out;
      },
      apply: (_frame, choice, ops) => {
        const pick = choice.params["pick"];
        if (pick && findMinion(ops.state, pick)) {
          ops.emit({ type: "MinionLocked", minion: pick });
        }
      },
    };
  }
  // "…then move the same number of cards from your hand to the bottom of
  // your library" (Heart of Nizchetus). Repeated and non-optional: the
  // player picks WHICH cards go, not whether — the bury is the price of
  // the draw, one sentence and one ability (docs/cheap-tail-design.md §5).
  if (perm?.unlockDrawBury) {
    choiceByKey["bury"] = {
      options: (frame, state) =>
        getSeat(state, frame.seat).hand.map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:bury:${c.id}`,
          kind: "answerChoice" as const,
          label: `Bury ${c.name}`,
          params: { pick: c.id, left: frame.params["left"] ?? "1" },
        })),
      apply: (frame, choice, ops) => {
        const pick = choice.params["pick"];
        if (!pick) return;
        ops.buryInLibrary(frame.seat, pick);
        const left = Number(choice.params["left"] ?? "1") - 1;
        if (left > 0 && getSeat(ops.state, frame.seat).hand.length > 0) {
          ops.raiseChoice({
            seat: frame.seat,
            cardName: spec.name,
            cardId: frame.cardId,
            key: "bury",
            params: { left: String(left) },
          });
        }
      },
    };
  }
  // "For each counter on this card, that Methuselah burns 1 pool or
  // <something else>" — one unit at a time, asked of the payer
  // (docs/unlock-tolls-design.md §2). The rulebook rules Smiling Jack by
  // name: the units "mix between multiple vampires and the pool", so this
  // is a repeated one-unit question, not a split chosen up front.
  if (perm?.unlockToll) {
    const toll = perm.unlockToll;
    choiceByKey["unlockToll"] = {
      options: (frame, state) => {
        const seat = getSeat(state, frame.seat);
        const left = frame.params["left"] ?? "1";
        const of = ` (${left} left)`;
        // Pool is always payable. A Methuselah who cannot afford it is a
        // Methuselah being ousted, which is the ordinary path, not an
        // illegal option.
        const out: LegalOption[] = [
          {
            id: `choice:${spec.name}:${frame.cardId}:unlockToll:pool`,
            kind: "answerChoice" as const,
            label: `Burn 1 pool${of}`,
            params: { pay: "pool", left },
          },
        ];
        if (toll.alternative === "blood") {
          for (const m of seat.minions) {
            // "…or a VAMPIRE blood", and "failing to burn 1 blood from an
            // empty vampire will not lessen the obligation" (p. 50) — so
            // an empty vampire is not a way to pay at all. No "ready": a
            // cost is not an action, so a vampire in torpor pays (§6.7).
            if (m.kind !== "vampire" || m.blood < 1) continue;
            out.push({
              id: `choice:${spec.name}:${frame.cardId}:unlockToll:blood:${m.id}`,
              kind: "answerChoice" as const,
              label: `Burn 1 blood from ${m.name}${of}`,
              params: { pay: "blood", pick: m.id, left },
            });
          }
        } else if (toll.alternative === "randomDiscard" && seat.hand.length > 0) {
          out.push({
            id: `choice:${spec.name}:${frame.cardId}:unlockToll:hand`,
            kind: "answerChoice" as const,
            label: `Burn a card at random from your hand${of}`,
            params: { pay: "hand", left },
          });
        } else if (
          toll.alternative === "removeAshHeapCard" &&
          // "a LIBRARY card at random in their ash heap" (The Gate of
          // Acheron) — a burnt vampire is in the heap too and is not one.
          (seat.ashHeap ?? []).some((c) => !c.crypt)
        ) {
          out.push({
            id: `choice:${spec.name}:${frame.cardId}:unlockToll:ash`,
            kind: "answerChoice" as const,
            label: `Remove a card at random from your ash heap${of}`,
            params: { pay: "ash", left },
          });
        }
        return out;
      },
      apply: (frame, choice, ops) => {
        const seat = getSeat(ops.state, frame.seat);
        switch (choice.params["pay"]) {
          case "blood": {
            const pick = choice.params["pick"];
            if (pick && findMinion(ops.state, pick)) {
              ops.emit({ type: "BloodBurned", minion: pick, amount: 1 });
            }
            break;
          }
          case "hand": {
            if (seat.hand.length > 0) {
              const card = seat.hand[ops.randomIndex(seat.hand.length)]!;
              // Replaced: "whenever an effect … removes cards from your
              // hand, immediately … draw up to match your hand size"
              // (p. 7). Unlike a discard-DOWN, which is a hand-size cut.
              ops.discardFromHand(frame.seat, card.id, true);
            }
            break;
          }
          case "ash": {
            const heap = (seat.ashHeap ?? []).filter((x) => !x.crypt);
            if (heap.length > 0) {
              ops.removeFromAshHeap(frame.seat, heap[ops.randomIndex(heap.length)]!.id);
            }
            break;
          }
          default:
            ops.emit({ type: "PoolBurned", seat: frame.seat, amount: 1 });
        }
        const left = Number(choice.params["left"] ?? "1") - 1;
        // The repeated-frame shape (Shroud of Decay's targetDiscard): one
        // frame at a time, so every option list is computed against the
        // board the previous answer left behind.
        if (left > 0 && !getSeat(ops.state, frame.seat).ousted) {
          ops.raiseChoice({
            seat: frame.seat,
            cardName: spec.name,
            cardId: frame.cardId,
            key: "unlockToll",
            params: { left: String(left) },
          });
        }
      },
    };
  }
  // "Lock during your discard phase to move a card from your ash heap to
  // the BOTTOM of your library" (Waste Management Operation) — the same
  // family as `store.addFromAshHeap` with no store in between: the card
  // goes straight back. Written beside the store rather than inside it
  // because there is nothing to store (docs/ash-heap-resource-design.md §3).
  if (perm?.ashToLibrary) {
    const a2l = perm.ashToLibrary;
    const priorOptions = handler.abilityOptions?.bind(handler);
    const priorUse = handler.useAbility?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out = priorOptions ? [...priorOptions(entry, owner, ctx)] : [];
      const controller = entry.controller ?? owner.seat;
      if (ctx.seat !== controller || ctx.turnSeat !== controller) return out;
      if (ctx.window !== `turn.${a2l.window}`) return out;
      if (entry.locked) return out;
      for (const c of getSeat(ctx.state, controller).ashHeap ?? []) {
        // "…move A CARD from your ash heap to your library": a burnt
        // VAMPIRE belongs to the crypt and cannot be shuffled into a
        // library. `crypt` is the flag that says so.
        if (c.crypt) continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:a2l:${c.id}`,
          kind: "useAbility",
          label: `${spec.name}: lock it to put ${c.name} on the ${a2l.to} of your library`,
          source: entry.card.id,
          params: { act: "ashToLibrary", card: c.id },
        });
      }
      return out;
    };
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "ashToLibrary") {
        priorUse?.(entry, owner, choice, ops);
        return;
      }
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.ashToLibrary(
        entry.controller ?? owner.seat,
        choice.params["card"]!,
        a2l.to,
      );
    };
  }
  // Out-of-play stores on a card in play (docs/library-search-design.md
  // §5–§7). Central, because the three cards that carry one are two
  // Masters and an Equipment.
  if (perm?.store) {
    const st = perm.store;
    if (st.fillOnEntry) {
      const fill = st.fillOnEntry;
      handler.onEnterPlay = (entry, owner, ops) => {
        if (fill.from === "libraryTop") {
          for (let i = 0; i < (fill.count === "all" ? 0 : fill.count); i++) {
            ops.storeCard({ holder: entry.card.id, from: "library", faceUp: st.faceUp });
          }
          return;
        }
        // "…with any number of cards requiring Protean from your hand."
        // One card at a time, so the option list is linear in the hand
        // rather than a power set of it (§4).
        if (fill.from === "hand") {
          ops.raiseChoice({
            seat: entry.controller ?? owner.seat,
            cardName: spec.name,
            cardId: entry.card.id,
            key: "fillStore",
            params: { left: fill.count === "all" ? "all" : String(fill.count) },
            optional: false,
          });
          return;
        }
        // "Search your library for up to three …" — a real search, so it
        // is asked, may find nothing, and shuffles either way (p. 14).
        ops.raiseChoice({
          seat: entry.controller ?? owner.seat,
          cardName: spec.name,
          cardId: entry.card.id,
          key: "searchStore",
          // NOT optional: declining an optional ChoiceFrame pops it without
          // calling applyChoice, which would skip the shuffle p. 14 makes
          // mandatory. "Find nothing" is the decline, and it shuffles.
          optional: false,
        });
      };
    }
    if (st.redirectsDraw) {
      handler.canRedirectDraw = (entry, owner, state) => {
        if (!st.requiresReadyBearer) return true;
        // "While this Ravnos is ready" — the equipment's bearer.
        const m = owner.minion === null ? null : findMinion(state, owner.minion);
        return m !== null && isReady(m);
      };
    }
    // "During your unlock phase, you can move the top card of your library
    // to this equipment"; "during your master phase, you can put a ghoul
    // from your hand on this location."
    // `playableFrom` is deliberately NOT in this list: a card played out of
    // a store is offered by the engine's ordinary hand-play enumerator, not
    // by an ability of the store (docs/store-plays-design.md §2). Two routes
    // to one sentence is how the two drift.
    if (
      st.addTopInUnlockPhase ||
      st.addFromHandInMasterPhase ||
      st.addFromAshHeap ||
      st.exchangeWithHandInMasterPhase ||
      st.toLibraryInMasterPhase
    ) {
      handler.abilityOptions = (entry, owner, ctx) => {
        const controller = entry.controller ?? owner.seat;
        if (ctx.seat !== controller) return [];
        const seat = getSeat(ctx.state, controller);
        const out: LegalOption[] = [];
        // "…you can move THE TOP CARD of your library to this equipment"
        // — one card, once. The unlock window is re-offered until the seat
        // passes (`turnDecision`'s unlock case), so an ability with no
        // latch is offered again the moment it is used: Shilmulo Tarot let
        // a player shovel their whole library onto it in one phase (owner
        // report). `usedThisTurn` is the engine's own once-each-turn latch,
        // cleared for every entry on TurnBegan, and the seat's unlock phase
        // happens once a turn — so per turn and per unlock phase are the
        // same latch here.
        if (
          st.addTopInUnlockPhase &&
          ctx.window === "turn.unlock" &&
          ctx.turnSeat === controller &&
          !entry.usedThisTurn &&
          seat.library.length > 0
        ) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:addTop`,
            kind: "useAbility",
            label: `${spec.name}: move the top library card onto it`,
            source: entry.card.id,
            params: { act: "addTop" },
          });
        }
        const add = st.addFromHandInMasterPhase;
        // "…if it doesn't already have one": the cap is on the STORE, so
        // it is checked once rather than per candidate card.
        const roomInStore =
          add?.max === undefined || (entry.stored ?? []).length < add.max;
        if (add && roomInStore && ctx.window === "turn.master" && ctx.turnSeat === controller) {
          for (const c of seat.hand) {
            const h = ctx.registry[c.name];
            if (!h) continue;
            const types = h.costTypes?.(null, undefined) ?? [];
            if (add.cardTypes && !add.cardTypes.some((t) => types.includes(t))) continue;
            if ((add.tags ?? []).some((t) => !(h.permanentTags ?? []).includes(t))) continue;
            // "a NON-LOCATION equipment card" — a Living Manse is an
            // equipment card by type and a location by sub-type, so the
            // type filter alone would take it.
            if ((add.notTags ?? []).some((t) => (h.permanentTags ?? []).includes(t))) continue;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:store:${c.id}`,
              kind: "useAbility",
              label: `${spec.name}: put ${c.name} on it`,
              source: entry.card.id,
              params: { act: "store", card: c.id },
            });
          }
        }
        // "LOCK this card to move a library card from your (or your
        // prey's) ash heap to this card, face down." The ash heap is
        // public (p. 16), so every candidate is a real, visible choice
        // and the card names WHICH heap.
        const ash = st.addFromAshHeap;
        const ashRoom = ash?.max === undefined || (entry.stored ?? []).length < (ash.max ?? 0);
        if (ash && ashRoom && !entry.locked && ctx.window === "turn.master" && ctx.turnSeat === controller) {
          const fromSeat =
            ash.whose === "prey" ? preyOf(ctx.state, controller) : controller;
          for (const c of getSeat(ctx.state, fromSeat).ashHeap ?? []) {
            // "a LIBRARY card": a burnt vampire is not one, and `crypt`
            // is the flag that says so without asking the registry.
            if (c.crypt) continue;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:fromash:${c.id}`,
              kind: "useAbility",
              label: `${spec.name}: lock it to take ${c.name} from ${fromSeat}'s ash heap`,
              source: entry.card.id,
              params: { act: "fromAsh", card: c.id, seat: fromSeat },
            });
          }
        }
        // "You may use a MASTER PHASE ACTION to move a card from this
        // location to the top of your library" — the way back out.
        if (
          st.toLibraryInMasterPhase &&
          ctx.window === "turn.master" &&
          ctx.turnSeat === controller &&
          (entry.stored ?? []).length > 0
        ) {
          for (const c of entry.stored ?? []) {
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:tolib:${c.id}`,
              kind: "useAbility",
              label: `${spec.name}: move ${c.name} to the ${st.toLibraryInMasterPhase} of your library`,
              source: entry.card.id,
              params: { act: "toLibrary", card: c.id },
            });
          }
        }
        // "During your master phase, you may EXCHANGE a card in your hand
        // for the card on this Storage Annex" — a swap, so it needs both a
        // card in hand and a card on the store, and it is one option per
        // hand card (the store holds one).
        if (
          st.exchangeWithHandInMasterPhase &&
          ctx.window === "turn.master" &&
          ctx.turnSeat === controller &&
          (entry.stored ?? []).length > 0
        ) {
          const held = (entry.stored ?? [])[0]!;
          for (const c of seat.hand) {
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:swap:${c.id}`,
              kind: "useAbility",
              label: `${spec.name}: exchange ${c.name} for the card on it`,
              source: entry.card.id,
              params: { act: "swap", card: c.id, held: held.id },
            });
          }
        }
        return out;
      };
      handler.useAbility = (entry, owner, choice, ops) => {
        const controller = entry.controller ?? owner.seat;
        const act = choice.params["act"];
        if (act === "addTop") {
          // Spent here rather than at enumeration: the latch means "the
          // card has been moved", and only this path moves it.
          entry.usedThisTurn = true;
          ops.storeCard({ holder: entry.card.id, from: "library", faceUp: st.faceUp });
          return;
        }
        if (act === "store") {
          ops.storeCard({
            holder: entry.card.id,
            from: "hand",
            cardId: choice.params["card"]!,
            faceUp: st.faceUp,
          });
          return;
        }
        if (act === "fromAsh") {
          ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
          ops.storeCard({
            holder: entry.card.id,
            from: "ashHeap",
            cardId: choice.params["card"]!,
            fromSeat: choice.params["seat"]!,
            faceUp: st.faceUp,
          });
          return;
        }
        if (act === "toLibrary") {
          ops.storedToLibrary(
            entry.card.id,
            choice.params["card"]!,
            st.toLibraryInMasterPhase ?? "top",
          );
          return;
        }
        if (act === "swap") {
          // The stored card comes back to hand FIRST and the chosen card
          // goes out second: the other order would briefly put two cards on
          // a store that holds one, and `max` is checked at enumeration.
          ops.emit({
            type: "StoredCardDrawn",
            seat: controller,
            holder: entry.card.id,
            cardId: choice.params["held"]!,
          });
          ops.storeCard({
            holder: entry.card.id,
            from: "hand",
            cardId: choice.params["card"]!,
            faceUp: st.faceUp,
          });
          return;
        }
      };
    }
    // "…can play cards from this card as if from your hand": a HANDLER
    // field the engine's own play enumerator reads, so the card is offered
    // in every window its type belongs in (§2).
    if (st.playableFrom) {
      handler.storePlay = {
        ...(st.playableFrom.bearer === true ? { bearerOnly: true } : {}),
        ...(st.playableFrom.clan !== undefined ? { clan: st.playableFrom.clan } : {}),
        ...(st.burnWhenEmpty === true ? { burnWhenEmpty: true } : {}),
      };
    }
    // The store's search and its draw redirect are two ChoiceFrames on
    // the same card, so they register under their own keys.
    choiceByKey["drawFrom"] = {
      options: (frame, state) => {
        const entry = allPermanents(state).find((p) => p.card.id === frame.cardId);
        const out: LegalOption[] = (entry?.stored ?? []).map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:drawFrom:${c.id}`,
          kind: "answerChoice" as const,
          label: `Draw ${c.name} from ${spec.name}`,
          params: { pick: c.id },
        }));
        out.push({
          id: `choice:${spec.name}:${frame.cardId}:drawFrom:library`,
          kind: "answerChoice",
          label: "Draw from your library as normal",
          params: { pick: "library" },
        });
        return out;
      },
      apply: (frame, choice, ops) => {
        if (choice.params["pick"] === "library") {
          // Straight to the library draw, NOT back through the ordinary
          // one, which would re-raise this very choice (§6).
          ops.drawFromLibrary(frame.seat);
          return;
        }
        ops.emit({
          type: "StoredCardDrawn",
          seat: frame.seat,
          holder: frame.cardId,
          cardId: choice.params["pick"]!,
        });
        burnEmptyStore(st, frame.cardId, ops);
      },
    };
    choiceByKey["searchStore"] = {
      options: (frame, state, registry) => {
        const fill = st.fillOnEntry;
        if (!fill) return [];
        // "Up to three" — every subset up to that size, plus "find
        // nothing", which p. 14 always allows.
        const eligible = getSeat(state, frame.seat).library.filter((c) =>
          searchMatches(c, registry, fill.cardTypes, fill.nonUniqueOnly),
        );
        const cap = fill.count === "all" ? eligible.length : fill.count;
        const sets: string[][] = [[]];
        for (let n = 1; n <= Math.min(cap, eligible.length); n++) {
          for (const set of combinations(eligible.map((c) => c.id), n)) sets.push(set);
        }
        return sets.map((set) => ({
          id: `choice:${spec.name}:${frame.cardId}:searchStore:${set.join(",") || "none"}`,
          kind: "answerChoice" as const,
          label: set.length === 0 ? "Find nothing" : `Take ${set.length} card(s)`,
          params: { pick: set.join(",") || "none" },
        }));
      },
      apply: (frame, choice, ops) => {
        const pick = choice.params["pick"] ?? "none";
        if (pick !== "none") {
          for (const id of pick.split(",").filter(Boolean)) {
            ops.storeCard({
              holder: frame.cardId,
              from: "library",
              cardId: id,
              faceUp: st.faceUp,
            });
          }
        }
        // "…you still shuffle the library" even when nothing was found
        // (p. 48).
        ops.shuffleLibrary(frame.seat);
        burnEmptyStore(st, frame.cardId, ops);
      },
    };
    // The one-card-at-a-time fill (§4). `left` counts down in the frame's
    // params; a library search shuffles ONCE, when the sequence ends.
    choiceByKey["fillStore"] = {
      options: (frame, state, registry) => {
        const fill = st.fillOnEntry;
        if (!fill) return [];
        const seat = getSeat(state, frame.seat);
        // One zone today; the loop stays because the zone is IN THE OPTION
        // ID and in the apply, which is what a second zone would need.
        const zones: Array<"hand"> = ["hand"];
        const out: LegalOption[] = [];
        for (const zone of zones) {
          const pile = seat.hand;
          for (const c of pile) {
            // "A LIBRARY card": a burnt vampire is not one.
            if (c.crypt) continue;
            if (!searchMatches(c, registry, fill.cardTypes, fill.nonUniqueOnly)) continue;
            if (fill.requires !== undefined && !requiresDiscipline(registry, c, fill.requires)) {
              continue;
            }
            out.push({
              id: `choice:${spec.name}:${frame.cardId}:fillStore:${zone}:${c.id}`,
              kind: "answerChoice" as const,
              label: `Put ${c.name} (${zone}) on ${spec.name}`,
              params: { card: c.id, zone },
            });
          }
        }
        // "PUT a card from your hand on this card when you play it" has no
        // "stop": the clause is mandatory, so the answer is only omitted
        // while nothing has been put on yet. An empty option list pops the
        // frame harmlessly, which is the empty-hand case.
        const first = (frame.params["left"] ?? "") === (fill.count === "all" ? "all" : String(fill.count));
        if (!(fill.mandatory === true && first && out.length > 0)) {
          out.push({
            id: `choice:${spec.name}:${frame.cardId}:fillStore:none`,
            kind: "answerChoice" as const,
            label: out.length === 0 ? "Put nothing on it" : "Put no more on it",
            params: { card: "none" },
          });
        }
        return out;
      },
      apply: (frame, choice, ops) => {
        const fill = st.fillOnEntry;
        if (!fill) return;
        const pick = choice.params["card"] ?? "none";
        const left = frame.params["left"] === "all" ? "all" : Number(frame.params["left"] ?? "0");
        if (pick !== "none") {
          ops.storeCard({
            holder: frame.cardId,
            from: (choice.params["zone"] ?? "hand") as "hand" | "library" | "ashHeap",
            cardId: pick,
            faceUp: st.faceUp,
          });
          const rest = left === "all" ? "all" : left - 1;
          if (rest === "all" || rest > 0) {
            ops.raiseChoice({
              seat: frame.seat,
              cardName: spec.name,
              cardId: frame.cardId,
              key: "fillStore",
              params: { left: rest === "all" ? "all" : String(rest) },
              optional: false,
            });
            return;
          }
        }
        // A fill from HAND searches nothing, so there is no p. 14 shuffle
        // to owe — the moment a zone here is a LIBRARY, one is owed once,
        // when the sequence ends, and owed even if nothing was found (p. 48).
        burnEmptyStore(st, frame.cardId, ops);
      },
    };
  }
  // "Search your library (shuffle afterward), hand, and/or ash heap for a
  // Discipline master card and put it on this new vampire" — three zones
  // at once, which no earlier search reads. The Discipline masters carry
  // `tags: ["discipline"]`, so this is a tag test rather than a list of
  // six card names that could rot. docs/token-vampire-design.md §6
  // Trophy: Progeny asks the same search: "…to find a Discipline card for
  // this new vampire" (docs/hand-play-design.md §9.7).
  if (
    spec.trophy?.becomesVampire ||
    spec.modes.some((m) => m.effects.some((e) => e.kind === "becomesVampire"))
  ) {
    const zones: Array<"library" | "hand" | "ashHeap"> = ["library", "hand", "ashHeap"];
    const pileOf = (state: GameState, seat: SeatId, zone: (typeof zones)[number]) => {
      const s = getSeat(state, seat);
      return zone === "hand" ? s.hand : zone === "library" ? s.library : (s.ashHeap ?? []);
    };
    choiceByKey["searchDiscipline"] = {
      options: (frame, state, registry) => {
        const out: LegalOption[] = [];
        // "…from your HAND" (Tumnimos) narrows the three zones to one.
        const searched = frame.params["zones"] === "hand" ? (["hand"] as const) : zones;
        for (const zone of searched) {
          for (const c of pileOf(state, frame.seat, zone)) {
            if (!(registry[c.name]?.permanentTags ?? []).includes("discipline")) continue;
            out.push({
              id: `choice:${spec.name}:${frame.cardId}:searchDiscipline:${zone}:${c.id}`,
              kind: "answerChoice" as const,
              label: `Put ${c.name} (${zone}) on the new vampire`,
              params: { card: c.id, zone },
            });
          }
        }
        // "You are free not to find any" (p. 48) — and the shuffle still
        // happens, which is why this is an answer and not a decline.
        out.push({
          id: `choice:${spec.name}:${frame.cardId}:searchDiscipline:none`,
          kind: "answerChoice" as const,
          label: "Find nothing",
          params: { card: "none" },
        });
        return out;
      },
      apply: (frame, choice, ops) => {
        const card = choice.params["card"];
        const zone = choice.params["zone"] as "library" | "hand" | "ashHeap" | undefined;
        const minion = frame.params["minion"];
        if (card && card !== "none" && zone && minion && findMinion(ops.state, minion)) {
          ops.attachFromZone({ seat: frame.seat, cardId: card, zone, attachTo: minion });
        }
        // "If you search your library … you must shuffle it afterwards"
        // (p. 14) — either way, because the searcher looked at it. A
        // hand-only put (Tumnimos) never looked, so it never shuffles.
        if (frame.params["zones"] !== "hand") ops.shuffleLibrary(frame.seat);
      },
    };
    // "Move UP TO N blood from the acting vampire to this new vampire"
    // (Creation Rites, Third Tradition: Progeny). Asked AFTER the Discipline
    // master (§4), so the room is read now: a 1-capacity vampire that just
    // gained a +1-capacity master can take 2. Zero is an answer — "up to".
    choiceByKey["tokenBlood"] = {
      options: (frame, state) => {
        const token = findMinion(state, frame.params["minion"] ?? "");
        const actor = findMinion(state, frame.params["actor"] ?? "");
        const max = Number(frame.params["max"] ?? "0");
        const room = token ? capacityOf(token) - token.blood : 0;
        const most = Math.max(0, Math.min(max, actor?.blood ?? 0, room));
        const out: LegalOption[] = [];
        for (let n = 0; n <= most; n++) {
          out.push({
            id: `choice:${spec.name}:${frame.cardId}:tokenBlood:${n}`,
            kind: "answerChoice" as const,
            label: n === 0 ? "Move no blood" : `Move ${n} blood to the new vampire`,
            params: { n: String(n) },
          });
        }
        return out;
      },
      apply: (frame, choice, ops) => {
        const n = Number(choice.params["n"] ?? "0");
        const token = findMinion(ops.state, frame.params["minion"] ?? "");
        const actor = findMinion(ops.state, frame.params["actor"] ?? "");
        if (!token || !actor || n <= 0) return;
        const moved = Math.min(n, actor.blood);
        ops.emit({ type: "BloodBurned", minion: actor.id, amount: moved });
        ops.emit({ type: "BloodGained", minion: token.id, amount: moved });
      },
    };
  }
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "tableDiscardRedraw"))) {
    // "…discards N cards of HIS OR HER CHOICE, then draws back up to his or
    // her hand size" (Lupine Assault). One card at a time, re-raised while
    // any are owed — the `unlockToll` shape, because each answer changes the
    // hand the next option list is computed from. The refill happens when the
    // count runs out, or when the hand does (docs/hand-churn-design.md §4).
    choiceByKey["tableDiscard"] = {
      options: (frame, state) =>
        getSeat(state, frame.seat).hand.map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:tableDiscard:${c.id}`,
          kind: "answerChoice" as const,
          label: `Discard ${c.name}`,
          params: { card: c.id },
        })),
      apply: (frame, choice, ops) => {
        const card = choice.params["card"];
        const left = Number(frame.params["left"] ?? "0") - 1;
        // No replacement per card: the refill below is what the card calls
        // "draws back up to his or her hand size".
        if (card) ops.discardFromHand(frame.seat, card, false);
        if (left > 0 && getSeat(ops.state, frame.seat).hand.length > 0) {
          ops.raiseChoice({
            seat: frame.seat,
            cardName: spec.name,
            cardId: frame.cardId,
            key: "tableDiscard",
            params: { left: String(left) },
            optional: false,
          });
          return;
        }
        ops.drawUpToHandSize(frame.seat);
      },
    };
  }
  // "…may gain ONE LEVEL of a Discipline THE VICTIM HAD" (Cloak of Blood).
  // The victim's list rode into the frame's params, because by the time this
  // is answered the victim has been burned (docs/torpor-prey-design.md §3).
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "actionDiablerize"))) {
    choiceByKey["victimDiscipline"] = {
      options: (frame) => {
        const minion = frame.params["minion"];
        const list = (frame.params["disciplines"] ?? "").split(",").filter(Boolean);
        if (!minion) return [];
        return list.map((d) => ({
          id: `choice:${spec.name}:${frame.cardId}:victimDiscipline:${d}`,
          kind: "answerChoice" as const,
          label: `Gain a level of ${d}`,
          params: { discipline: d, minion },
        }));
      },
      apply: (_frame, choice, ops) => {
        const d = choice.params["discipline"];
        const minion = choice.params["minion"];
        if (!d || !minion) return;
        ops.emit({ type: "DisciplineGained", minion, discipline: d });
      },
    };
  }
  // "…can burn N blood to unlock after action resolution": an OPTIONAL
  // question, so declining is a plain `pass` — which is correct here
  // precisely because declining does nothing at all (the library-search
  // lesson: an optional frame's decline never calls applyChoice).
  const unlockAfter = spec.modes
    .flatMap((m) => m.effects)
    .find((e) => e.kind === "unlockAfterResolution") as
    | Extract<EffectPrimitive, { kind: "unlockAfterResolution" }>
    | undefined;
  if (unlockAfter) {
    choiceByKey["unlockAfterResolution"] = {
      options: (frame, state) => {
        const target = findMinion(state, frame.params["target"] ?? "");
        if (!target) return [];
        return [
          {
            id: `choice:${spec.name}:${frame.cardId}:unlockAfterResolution:yes`,
            kind: "answerChoice" as const,
            label: `${spec.name}: burn ${unlockAfter.blood} blood to unlock ${target.name}`,
            params: {},
          },
        ];
      },
      apply: (frame, _choice, ops) => {
        const payer = frame.params["payer"];
        const target = frame.params["target"];
        if (!payer || !target) return;
        ops.emit({ type: "BloodBurned", minion: payer, amount: unlockAfter.blood });
        ops.emit({ type: "MinionUnlocked", minion: target });
      },
    };
  }
  // "Successful referendum means this card is put in play" — the card is
  // held aside at action resolution instead of being burned, and the
  // referendum decides (the same treatment title grants get).
  if (
    spec.modes.some((m) =>
      m.effects.some(
        (e) =>
          e.kind === "refPutInPlay" ||
          e.kind === "refPutInPlayOnSeats" ||
          e.kind === "refAttachToChosen",
      ),
    )
  ) {
    handler.holdsCardForReferendum = true;
  }
  if (spec.removedFromGameAfterPlay) handler.removedFromGameAfterPlay = true;
  // A card in play whose removal clause is a referendum needs to know what
  // a passed one means. A political action CARD already has its own
  // `applyReferendum` (War of Ages handles both of its referendums there),
  // so this only fills the gap for everything else — Anarch Revolt is a
  // Master. docs/pool-drain-design.md §6
  if (perm?.vulnerableTo?.via === "politicalAction" && !handler.applyReferendum) {
    handler.applyReferendum = (frame, ops) => {
      if (frame.cardInstanceId) ops.burnPermanent(frame.cardInstanceId);
    };
  }
  // "…during THAT referendum, non-Anarch titles are worth -1 vote" (Fee
  // Stake). `referendumSetup` is the one hook that fires as a referendum
  // opens, and `fromCardInPlay` is how a card in play tells its own
  // referendums from any other bearing the same name.
  const rvm = perm?.vulnerableTo?.refVoteModifier;
  if (rvm && !handler.referendumSetup) {
    handler.referendumSetup = (frame) => {
      if (!frame.fromCardInPlay) return;
      frame.voteModifiers = [...(frame.voteModifiers ?? []), rvm];
    };
  }
  // "…in that referendum, each counter represents a vote in favor of
  // burning the card" (National Guard Support). Grafted like the riders
  // below, and read off the card being burned as its referendum opens.
  // docs/keepers-of-tradition-design.md §0 item 4
  if (perm?.vulnerableTo?.countersAsVotesFor) {
    const priorSetup = handler.referendumSetup?.bind(handler);
    handler.referendumSetup = (frame, state) => {
      priorSetup?.(frame, state);
      if (!frame.fromCardInPlay || !frame.cardInstanceId) return;
      const id = frame.cardInstanceId;
      const target = state.seats
        .flatMap((s) => [...s.permanents, ...s.minions.flatMap((m) => m.attached)])
        .find((p) => p.card.id === id);
      const n = target?.counters ?? 0;
      if (n > 0) frame.unownedVotesFor = (frame.unownedVotesFor ?? 0) + n;
    };
  }
  // "IN THIS REFERENDUM, …" (Eat the Rich, Praxis Seizure: Istanbul) — the
  // card's OWN referendum, so `fromCardInPlay` is the case to skip. Grafted,
  // not assigned: the Fee Stake setup above claims the same hook.
  // docs/in-this-referendum-design.md §2
  const riders = spec.referendumRiders;
  if (riders) {
    const priorSetup = handler.referendumSetup?.bind(handler);
    handler.referendumSetup = (frame, state) => {
      priorSetup?.(frame, state);
      if (frame.fromCardInPlay) return;
      applyReferendumRiders(frame, state, riders);
    };
  }
  if (perm?.unlockDrain || perm?.selfBurn?.whenPreyHasNoTorpor) {
    handler.onAnyUnlock = (entry, owner, unlockingSeat, ops) => {
      const controller = entry.controller ?? owner.seat;
      const prey = preyOf(ops.state, controller);
      const d = perm.unlockDrain;
      if (d) {
        // "Each of your PREDATOR AND PREY" (Arcanum Chapterhouse) — named, not
        // left to fall through: `whose !== "any"` used to mean "prey", and a
        // third value reaching that test would have charged the prey alone.
        // docs/stores-you-fill-design.md §4
        const whoseOk =
          d.whose === "any" ||
          unlockingSeat === prey ||
          (d.whose === "predatorOrPrey" && unlockingSeat === predatorOf(ops.state, controller));
        const applies =
          whoseOk && drainConditionHolds(ops.state, d.when, unlockingSeat, owner.minion);
        if (applies) {
          const seat = getSeat(ops.state, unlockingSeat);
          // "…for EACH vampire in torpor they control" (Augury of Doom), or
          // "…for EACH HUNTING GROUND he or she controls" (Arcanum).
          const times = d.perTorporVampire
            ? seat.minions.filter((m) => m.kind === "vampire" && m.inTorpor).length
            : d.perHuntingGround
              ? seat.permanents.filter((p) => p.tags.includes("huntingGround")).length
              : 1;
          const amount = d.amount * times;
          if (amount > 0 && !seat.ousted) {
            ops.emit({ type: "PoolBurned", seat: unlockingSeat, amount });
          }
        }
      }
      // "If your prey controls no vampires in torpor … burn this card" —
      // read at the same moment, and off the same board state, as the
      // count above (design §5).
      if (perm.selfBurn?.whenPreyHasNoTorpor && unlockingSeat === prey) {
        const none = !getSeat(ops.state, prey).minions.some(
          (m) => m.kind === "vampire" && m.inTorpor,
        );
        if (none) ops.burnPermanent(entry.card.id);
      }
    };
  }
  // "If you control the Edge during your unlock phase, burn this card"
  // (King's Rising) — YOUR unlock phase, so it fires on the controller's
  // and nobody else's. Composed, for the reason the toll below is.
  if (perm?.burnWhenControllerHasEdgeAtUnlock) {
    const priorEdgeBurn = handler.onAnyUnlock;
    handler.onAnyUnlock = (entry, owner, unlockingSeat, ops) => {
      priorEdgeBurn?.(entry, owner, unlockingSeat, ops);
      const controller = entry.controller ?? owner.seat;
      if (unlockingSeat !== controller) return;
      if (ops.state.edge !== controller) return;
      ops.burnPermanent(entry.card.id);
    };
  }
  // "Burn this card if this minion goes to torpor" (Vendetta). Fired
  // before the event, so the bearer is still where the hook can see them;
  // composed, so a card with another leave-ready clause keeps it.
  if (perm?.burnWhenBearerToTorpor) {
    const priorLeave = handler.onLeaveReady?.bind(handler);
    handler.onLeaveReady = (entry, owner, info, ops) => {
      priorLeave?.(entry, owner, info, ops);
      if (info.minion !== owner.minion || info.how !== "torpor") return;
      ops.burnPermanent(entry.card.id);
    };
  }
  if (perm?.unlockToll) {
    const toll = perm.unlockToll;
    // Composed rather than assigned: `unlockDrain` above owns the same
    // hook, and a card carrying both would silently lose one of them —
    // the `choiceByKey` failure mode one layer up.
    const prior = handler.onAnyUnlock;
    handler.onAnyUnlock = (entry, owner, unlockingSeat, ops) => {
      prior?.(entry, owner, unlockingSeat, ops);
      const controller = entry.controller ?? owner.seat;
      // "Each OTHER Methuselah" / "your prey" — never the controller.
      if (unlockingSeat === controller) return;
      if (toll.whose === "prey" && unlockingSeat !== preyOf(ops.state, controller)) return;
      const seat = getSeat(ops.state, unlockingSeat);
      if (seat.ousted) return;
      const units = entry.counters ?? 0;
      if (units <= 0) return;
      ops.raiseChoice({
        seat: unlockingSeat,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "unlockToll",
        params: { left: String(units) },
      });
    };
  }
  if (perm?.bloodStore?.unlockToPool) {
    const drip = perm.bloodStore.unlockToPool;
    // "During EACH of your unlock phases, move 1 blood from this card to
    // your pool" — no "may", so it is a hook and not an offer, and the
    // card burns itself the turn it runs dry.
    const prior = handler.onControllerUnlock;
    handler.onControllerUnlock = (entry, owner, ops) => {
      prior?.(entry, owner, ops);
      const controller = entry.controller ?? owner.seat;
      if (getSeat(ops.state, controller).ousted) return;
      const take = Math.min(drip, entry.counters ?? 0);
      if (take > 0) {
        ops.removeCounters(entry.card.id, take);
        ops.emit({ type: "PoolGained", seat: controller, amount: take });
      }
      settleBloodStore(spec, entry, ops);
    };
  }
  if (perm?.unlockCounter) {
    const acc = perm.unlockCounter;
    const prior = handler.onControllerUnlock;
    handler.onControllerUnlock = (entry, owner, ops) => {
      prior?.(entry, owner, ops);
      const controller = entry.controller ?? owner.seat;
      if (getSeat(ops.state, controller).ousted) return;
      // "You HAVE TO move 1 pool to the card EVEN IF IT OUSTS YOU" (p. 50)
      // — so no affordability guard. That guard was there until 2026-09-02
      // and quietly stopped the card on its controller's last pool.
      if (acc.fromPool) {
        ops.emit({ type: "PoolBurned", seat: controller, amount: acc.amount });
      }
      ops.addCounters(entry.card.id, acc.amount);
    };
  }
  if (perm?.leaveReadyDrain) {
    const d = perm.leaveReadyDrain;
    handler.onLeaveReady = (entry, owner, info, ops) => {
      if (d.how !== undefined && info.how !== d.how) return;
      if (d.bearerOnly && info.minion !== owner.minion) return;
      if (getSeat(ops.state, info.controller).ousted) return;
      // The leaver's controller is read from `info`, which the engine
      // captures BEFORE the minion leaves — the reason this hook fires
      // ahead of the event (design §4).
      ops.emit({ type: "PoolBurned", seat: info.controller, amount: d.amount });
    };
  }
  if (perm?.selfBurn?.onPreyOusted) {
    const s = perm.selfBurn.onPreyOusted;
    handler.onSeatOusted = (entry, owner, oustedSeat, ops) => {
      const controller = entry.controller ?? owner.seat;
      if (preyOf(ops.state, controller) !== oustedSeat) return;
      if (s.gainPool) {
        ops.emit({ type: "PoolGained", seat: controller, amount: s.gainPool });
      }
      ops.burnPermanent(entry.card.id);
    };
  }
  // --- The wraith/zombie counter locations (docs/wraith-zombie-design.md).
  //     Wired here rather than in one type compiler, because the two cards
  //     are a Master and an Action — the pool-drain precedent.
  // "After a vampire who follows the Path of <x> you control bleeds, if the
  // bleed is successful (for 1 or more), add 1 counter to this card;
  // otherwise, burn 1 counter" + "after such a vampire performs an action,
  // you can burn 2 counters to unlock them" (Forward Momentum).
  //
  // Both clauses hang off `onActionResolved`, which fires from the single
  // `ActionResolved` emit — win or lose — with the frame still on the
  // stack, so the bleed amount is still readable.
  // docs/path-cards-design.md §5
  if (perm?.pathBleedCounters) {
    const pbc = perm.pathBleedCounters;
    const prior = handler.onActionResolved?.bind(handler);
    handler.onActionResolved = (entry, owner, info, ops) => {
      prior?.(entry, owner, info, ops);
      if (info.actionKind !== "bleed") return;
      if (info.actingSeat !== owner.seat) return;
      const actor = findMinion(ops.state, info.acting);
      if (!actor || actor.kind !== "vampire" || actor.path !== pbc.path) return;
      const af = ops.action();
      // ONE definition of "successful (for 1 or more)", used by both
      // directions — the whole reason this is a single hook. A blocked
      // bleed never transfers pool, and one reduced to 0 resolves without
      // succeeding; both burn a counter.
      const landed = info.success && af !== null && currentBleed(ops.state, af) >= 1;
      if (landed) {
        ops.addCounters(entry.card.id, pbc.amount);
      } else if ((entry.counters ?? 0) > 0) {
        // Clamped: the card names no penalty for being empty, and nothing
        // on it burns the card at zero.
        ops.addCounters(entry.card.id, -Math.min(pbc.amount, entry.counters ?? 0));
      }
    };
  }
  if (perm?.pathUnlockForCounters) {
    const puc = perm.pathUnlockForCounters;
    const priorOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
      // The window immediately before the action frame pops, so the actor
      // and what they did are both still readable.
      if (ctx.window !== "action.afterResolution" || ctx.seat !== owner.seat) return out;
      if ((entry.counters ?? 0) < puc.counters) return out;
      const af = ctx.action;
      if (!af || af.actingSeat !== owner.seat) return out;
      const actor = findMinion(ctx.state, af.acting);
      // "Performs an action" is not "performs a SUCCESSFUL action": a
      // vampire whose action was blocked has still performed one, which is
      // exactly the case the card exists for.
      if (!actor || actor.kind !== "vampire" || actor.path !== puc.path) return out;
      if (!actor.locked) return out;
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:unlock`,
        kind: "useAbility",
        label: `${spec.name}: burn ${puc.counters} counters to unlock ${actor.name}`,
        source: entry.card.id,
        params: { do: "pathUnlock" },
      });
      return out;
    };
    const priorUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["do"] !== "pathUnlock") {
        priorUse?.(entry, owner, choice, ops);
        return;
      }
      const af = ops.action();
      if (!af) return;
      ops.addCounters(entry.card.id, -puc.counters);
      ops.emit({ type: "MinionUnlocked", minion: af.acting });
    };
  }
  if (perm?.afterReferendumBurn) {
    const arb = perm.afterReferendumBurn;
    const priorOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
      // "…after a referendum … PASSES". The window used to open only on a
      // pass, which made this test unnecessary; it opens on a fail too
      // since wave 110 (docs/referendum-outcomes-design.md §4.4).
      if (ctx.window !== "referendum.afterResolution" || ctx.seat !== owner.seat) return out;
      if (entry.locked) return out;
      const rf = ctx.referendum;
      if (!rf || rf.passed !== true || rf.callingMinion === null) return out;
      // "Called by a vampire YOU CONTROL."
      const caller = findMinion(ctx.state, rf.callingMinion);
      if (!caller || caller.controller !== owner.seat) return out;
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:drain`,
        kind: "useAbility",
        label: `${spec.name}: lock to burn ${arb.amount} pool from your prey`,
        source: entry.card.id,
        params: { do: "afterRefBurn" },
      });
      return out;
    };
    const priorUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["do"] !== "afterRefBurn") {
        priorUse?.(entry, owner, choice, ops);
        return;
      }
      ops.lockPermanent(entry.card.id);
      // "Your prey" is derived on every read: an oust rewrites the seating,
      // so who that is can change under a card that has sat in play for
      // turns (the rule docs/retainer-wave-design.md §1 states).
      ops.emit({
        type: "PoolBurned",
        seat: preyOf(ops.state, owner.seat),
        amount: arb.amount,
      });
    };
  }
  if (perm?.counterOnUndeadBurned) {
    const c = perm.counterOnUndeadBurned;
    // An ALLY is a minion: it leaves the ready region.
    const priorLeaveReady = handler.onLeaveReady?.bind(handler);
    handler.onLeaveReady = (entry, owner, info, ops) => {
      priorLeaveReady?.(entry, owner, info, ops);
      if (info.how !== "burned") return;
      const m = info.minion ? findMinion(ops.state, info.minion) : null;
      // The minion is on its way out, so it can still be read.
      if (!m || m.controller !== owner.seat || !minionHasTag(m, c.tag)) return;
      ops.addCounters(entry.card.id, c.amount);
    };
    // The printed clause says "(ally OR RETAINER)", and the retainer half
    // is deliberately not wired: `onLeavePlay` is a SELF-notification (the
    // card leaving play is the one told), so observing another card's burn
    // would need a new broadcast — and **the V5 pool contains no wraith or
    // zombie retainers at all**, so the branch would enumerate nothing.
    // The Wall Street Night precedent: written where it can be seen, built
    // when a card needs it. docs/wraith-zombie-design.md §6
  }
  // "Unlock this vampire if this is their FIRST successful recruit ally
  // action this turn" (Spectral Servitor). Counted from the event log
  // rather than stored: the log already records every announcement with
  // the announcing card's printed types (§7).
  if (spec.ally?.unlockRecruiterOnFirst) {
    const priorEnter = handler.onEnterPlay?.bind(handler);
    handler.onEnterPlay = (entry, owner, ops) => {
      priorEnter?.(entry, owner, ops);
      const af = ops.action();
      if (!af) return;
      const recruiter = findMinion(ops.state, af.acting);
      if (!recruiter) return;
      // Everything since this turn began.
      const log = ops.state.eventLog;
      let from = 0;
      for (let i = log.length - 1; i >= 0; i--) {
        if (log[i]!.type === "TurnBegan") {
          from = i;
          break;
        }
      }
      const earlier = log.slice(from).some(
        (e) =>
          e.type === "ActionAnnounced" &&
          e.acting === recruiter.id &&
          e.actionId !== af.actionId &&
          (e.cardTypes ?? []).includes("ally") &&
          log.some((r) => r.type === "ActionResolved" && r.actionId === e.actionId && r.success),
      );
      if (!earlier) ops.emit({ type: "MinionUnlocked", minion: recruiter.id });
    };
  }
  // "During your unlock phase, burn this ally" — and, at superior, "you
  // can burn 1 pool instead" (Spectral Servitor). Per-mode, so it is read
  // off the ENTRY's statics rather than the spec.
  if (
    [spec.permanent?.statics, ...spec.modes.map((m) => m.statics)].some((s) => s?.unlockSelfBurn)
  ) {
    const priorUnlock = handler.onControllerUnlock?.bind(handler);
    handler.onControllerUnlock = (entry, owner, ops) => {
      priorUnlock?.(entry, owner, ops);
      const up = entry.statics.unlockSelfBurn;
      if (!up || owner.minion === null) return;
      const pool = up.payPoolInstead;
      // "You CAN burn N pool INSTEAD": a real choice, but only when it can
      // be paid — otherwise the ally simply burns.
      if (pool !== undefined && getSeat(ops.state, owner.seat).pool >= pool) {
        ops.raiseChoice({
          seat: owner.seat,
          cardName: spec.name,
          cardId: entry.card.id,
          key: "unlockUpkeep",
          params: { minion: owner.minion },
          optional: false,
        });
        return;
      }
      ops.burnMinion(owner.minion);
    };
    choiceByKey["unlockUpkeep"] = {
      options: (frame, state) => {
        const up = spec.modes
          .map((m) => m.statics?.unlockSelfBurn)
          .find((u) => u?.payPoolInstead !== undefined);
        const pool = up?.payPoolInstead ?? 1;
        const minion = findMinion(state, frame.params["minion"] ?? "");
        return [
          {
            id: `choice:${spec.name}:${frame.cardId}:unlockUpkeep:pool`,
            kind: "answerChoice" as const,
            label: `Burn ${pool} pool to keep ${minion?.name ?? spec.name}`,
            params: { pay: "pool" },
          },
          {
            id: `choice:${spec.name}:${frame.cardId}:unlockUpkeep:burn`,
            kind: "answerChoice" as const,
            label: `Burn ${minion?.name ?? spec.name}`,
            params: { pay: "burn" },
          },
        ];
      },
      apply: (frame, choice, ops) => {
        const minion = frame.params["minion"];
        if (choice.params["pay"] === "pool") {
          const up = spec.modes
            .map((m) => m.statics?.unlockSelfBurn)
            .find((u) => u?.payPoolInstead !== undefined);
          ops.emit({ type: "PoolBurned", seat: frame.seat, amount: up?.payPoolInstead ?? 1 });
          return;
        }
        if (minion && findMinion(ops.state, minion)) ops.burnMinion(minion);
      },
    };
  }
  // "After this ally enters play, burn it unless you remove an ally or
  // vampire in your ash heap from the game" (Rotting Behemoth).
  const ashCost = spec.ally?.enterPlayAshCost;
  if (ashCost) {
    const candidates = (state: GameState, seat: SeatId, registry: HandlerRegistry) =>
      (getSeat(state, seat).ashHeap ?? []).filter((c) => {
        // "…an ally OR VAMPIRE": a burnt vampire's card carries no handler
        // and so answers no printed type — it is admitted by the flag.
        if (c.crypt) return ashCost.includeCrypt === true;
        return (registry[c.name]?.costTypes?.(null, undefined) ?? []).some((t) =>
          ashCost.cardTypes.includes(t),
        );
      });
    const priorEnter = handler.onEnterPlay?.bind(handler);
    handler.onEnterPlay = (entry, owner, ops) => {
      priorEnter?.(entry, owner, ops);
      if (owner.minion === null) return;
      if (candidates(ops.state, owner.seat, ops.registry).length === 0) {
        // Nothing to pay with: the "unless" cannot be satisfied.
        ops.burnMinion(owner.minion);
        return;
      }
      ops.raiseChoice({
        seat: owner.seat,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "ashCost",
        params: { minion: owner.minion },
        // NOT optional: declining an optional frame never calls
        // applyChoice, and the ally would then quietly survive unpaid.
        // "Let it burn" is an ordinary answer instead.
        optional: false,
      });
    };
    choiceByKey["ashCost"] = {
      options: (frame, state, registry) => [
        ...candidates(state, frame.seat, registry).map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:ashCost:${c.id}`,
          kind: "answerChoice" as const,
          label: `Remove ${c.name} from the game to keep ${spec.name}`,
          params: { card: c.id },
        })),
        {
          id: `choice:${spec.name}:${frame.cardId}:ashCost:none`,
          kind: "answerChoice" as const,
          label: `Let ${spec.name} burn`,
          params: { card: "none" },
        },
      ],
      apply: (frame, choice, ops) => {
        const card = choice.params["card"];
        const minion = frame.params["minion"];
        if (card && card !== "none") {
          ops.removeFromAshHeap(frame.seat, card);
          return;
        }
        if (minion && findMinion(ops.state, minion)) ops.burnMinion(minion);
      },
    };
  }
  if (perm?.unlockCountdown) {
    const uc = perm.unlockCountdown;
    const priorOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
      if (ctx.window !== "turn.unlock" || ctx.seat !== owner.seat) return out;
      if (ctx.turnSeat !== owner.seat) return out; // "during YOUR unlock phase"
      if ((entry.counters ?? 0) <= 0 || entry.usedThisPhase) return out;
      // "You can burn counters from no more than N <card>s each unlock
      // phase" — a limit across COPIES, counted over the seat's own cards
      // in play rather than stored anywhere.
      const ticked = getSeat(ctx.state, owner.seat).permanents.filter(
        (p) => p.card.name === spec.name && p.usedThisPhase,
      ).length;
      if (ticked >= uc.maxCardsPerPhase) return out;
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:tick`,
        kind: "useAbility",
        label: `${spec.name}: burn a counter (${entry.counters} left)`,
        source: entry.card.id,
        params: { do: "tick" },
      });
      return out;
    };
    const priorUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["do"] !== "tick") {
        priorUse?.(entry, owner, choice, ops);
        return;
      }
      entry.usedThisPhase = true;
      ops.addCounters(entry.card.id, -1);
      if ((entry.counters ?? 0) > 0) return;
      // "If this card has no counters, burn it and move a wraith or zombie
      // ally from your ash heap to your ready region."
      ops.burnPermanent(entry.card.id);
      const candidates = (getSeat(ops.state, owner.seat).ashHeap ?? []).filter((c) => {
        const h = ops.registry[c.name];
        return h?.isAlly === true && (h.permanentTags ?? []).some((t) => t === "wraith" || t === "zombie");
      });
      if (candidates.length === 0) return;
      ops.raiseChoice({
        seat: owner.seat,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "returnAlly",
        optional: false,
      });
    };
    choiceByKey["returnAlly"] = {
      options: (frame, state, registry) =>
        (getSeat(state, frame.seat).ashHeap ?? [])
          .filter((c) => {
            const h = registry[c.name];
            return (
              h?.isAlly === true &&
              (h.permanentTags ?? []).some((t) => t === "wraith" || t === "zombie")
            );
          })
          .map((c) => ({
            id: `choice:${spec.name}:${frame.cardId}:returnAlly:${c.id}`,
            kind: "answerChoice" as const,
            label: `Return ${c.name} to your ready region`,
            params: { card: c.id },
          })),
      apply: (frame, choice, ops) => {
        const card = choice.params["card"];
        if (card) ops.returnAllyFromAshHeap(frame.seat, card);
      },
    };
  }
  if (perm?.bleedForCounter || perm?.combatGrantForCounter) {
    const bfc = perm.bleedForCounter;
    const cgc = perm.combatGrantForCounter;
    const priorOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
      if (ctx.seat !== owner.seat || (entry.counters ?? 0) <= 0) return out;

      // "During a bleed action, burn 1 counter to give a <tagged> ally you
      // control +1 bleed." The bleed amount only ever belongs to the
      // acting minion, so that is who it must be.
      if (bfc && ctx.action?.actionKind === "bleed") {
        const actor = findMinion(ctx.state, ctx.action.acting);
        if (actor && actor.controller === owner.seat && minionHasTag(actor, bfc.tag)) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:bleedcounter`,
            kind: "useAbility",
            label: `${spec.name}: burn a counter for +${bfc.amount} bleed`,
            source: entry.card.id,
            params: { do: "bleedcounter" },
          });
        }
      }

      // "Once each combat, burn 1 counter to give a wraith or zombie ally
      // you control 1 maneuver or press."
      if (cgc && ctx.window === "combat.beforeRange" && ctx.combat) {
        const cf = ctx.combat;
        if (!cf.usedThisCombat.includes(entry.card.id)) {
          for (const id of [cf.acting, cf.opposing]) {
            const m = findMinion(ctx.state, id);
            if (!m || m.controller !== owner.seat || !isUndeadAlly(m)) continue;
            for (const grant of cgc.grants) {
              out.push({
                id: `ability:${spec.name}:${entry.card.id}:combatgrant:${grant}:${m.id}`,
                kind: "useAbility",
                label: `${spec.name}: burn a counter to give ${m.name} 1 ${grant}`,
                source: entry.card.id,
                params: { do: "combatgrant", grant, target: m.id },
              });
            }
          }
        }
      }
      return out;
    };

    const priorUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      const what = choice.params["do"];
      if (what === "bleedcounter") {
        const af = ops.action();
        if (!af) return;
        ops.addCounters(entry.card.id, -1);
        ops.emit({
          type: "BleedAmountModified",
          actionId: af.actionId,
          delta: bfc!.amount,
          source: spec.name,
          limited: false,
        });
        return;
      }
      if (what === "combatgrant") {
        ops.addCounters(entry.card.id, -1);
        ops.markUsedThisCombat(entry.card.id);
        const target = choice.params["target"]!;
        if (choice.params["grant"] === "maneuver") ops.grantManeuverCreditTo(target);
        else ops.grantCombatPressToMinion(target);
        // "If this card has no counters, burn it."
        if (cgc?.burnWhenEmpty && (entry.counters ?? 0) <= 0) {
          ops.burnPermanent(entry.card.id);
        }
        return;
      }
      priorUse?.(entry, owner, choice, ops);
    };
  }
  if (perm?.masterPhaseBurn) {
    const mb = perm.masterPhaseBurn;
    // "Methuselahs can …" — every seat, not just the controller.
    handler.abilityAnySeat = true;
    handler.abilityOptions = (entry, owner, ctx) => {
      // "…during their master phase": their OWN, so the window's seat must
      // be the seat whose turn it is.
      if (ctx.window !== "turn.master" || ctx.seat !== ctx.turnSeat) return [];
      const seat = getSeat(ctx.state, ctx.seat);
      const tf = ctx.state.frames.find((f) => f.kind === "turn");
      if (mb.usesMasterAction && (tf?.kind !== "turn" || tf.masterActionsLeft <= 0)) {
        return [];
      }
      // An ability nobody can pay for is never offered. The specific
      // cards to spend ride in the option id, one option per way of
      // paying — the `paymentSplits` shape.
      const discardSets =
        mb.discardMasters === undefined
          ? [[]]
          : combinations(
              seat.hand
                .filter((c) => ctx.registry[c.name]?.isMasterCard === true)
                .map((c) => c.id),
              mb.discardMasters,
            );
      if (discardSets.length === 0) return [];
      const victims = mb.burnOwnMinion
        ? seat.minions.filter(
            (m) =>
              (mb.burnOwnMinion?.kind === undefined || m.kind === mb.burnOwnMinion.kind) &&
              (mb.burnOwnMinion?.notSect === undefined || m.sect !== mb.burnOwnMinion.notSect),
          )
        : [];
      if (mb.burnOwnMinion && victims.length === 0) return [];
      const base = `ability:${spec.name}:${entry.card.id}:razeMaster`;
      const out: LegalOption[] = [];
      for (const set of discardSets) {
        const discard = set.join(",");
        const push = (victim: MinionState | null): void => {
          const parts = [victim?.id ?? "-", discard || "-"];
          out.push({
            id: `${base}:${parts.join(":")}`,
            kind: "useAbility",
            label:
              `Burn ${spec.name} (${owner.seat}'s)` +
              (victim ? ` — burning ${victim.name}` : "") +
              (discard ? ` — discarding ${set.length} master cards` : ""),
            source: entry.card.id,
            params: {
              seat: ctx.seat,
              ...(victim ? { victim: victim.id } : {}),
              ...(discard ? { discard } : {}),
            },
          });
        };
        if (mb.burnOwnMinion) for (const m of victims) push(m);
        else push(null);
      }
      return out;
    };
    handler.useAbility = (entry, owner, choice, ops) => {
      const seatId = choice.params["seat"] ?? owner.seat;
      if (mb.usesMasterAction) ops.spendMasterAction();
      // "Discard two master cards" is a COST, not a play — but p. 7 does
      // not care why a card left the hand: "whenever an effect … removes
      // cards from your hand, immediately … draw up to match your hand
      // size." So it IS replaced; only a card that prints otherwise leaves
      // the hand short. Passed `false` until 2026-09-02.
      for (const id of (choice.params["discard"] ?? "").split(",").filter(Boolean)) {
        ops.discardFromHand(seatId, id, true);
      }
      const victim = choice.params["victim"];
      if (victim) ops.burnMinion(victim);
      ops.burnPermanent(entry.card.id);
    };
  }
  // "Any Methuselah may use a master phase action to put 1 blood counter on
  // this card from his or her pool" (Strained Vitae Supply) — every seat,
  // in its own master phase, the `masterPhaseBurn` shape. Grafted, so a
  // card can carry other abilities beside it.
  // docs/tremere-antitribu-design.md §7.3
  if (perm?.masterPhaseCounter) {
    const mpc = perm.masterPhaseCounter;
    handler.abilityAnySeat = true;
    const priorMpcOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorMpcOptions?.(entry, owner, ctx) ?? [])];
      if (ctx.window !== "turn.master" || ctx.seat !== ctx.turnSeat) return out;
      const tf = ctx.state.frames.find((f) => f.kind === "turn");
      if (tf?.kind !== "turn" || tf.masterActionsLeft <= 0) return out;
      // Paid from pool, the last of it included: that is legal and ousts
      // the seat (p. 9, p. 44; owner ruling 2026-12-05).
      if (getSeat(ctx.state, ctx.seat).pool < mpc.pool) return out;
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:counter`,
        kind: "useAbility",
        label: `${spec.name} (${owner.seat}'s): use a master phase action to put ${mpc.pool} blood on it from your pool`,
        source: entry.card.id,
        params: { act: "masterCounter", seat: ctx.seat },
      });
      return out;
    };
    const priorMpcUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "masterCounter") {
        if (!priorMpcUse) throw new Error(`${spec.name} has no ability`);
        priorMpcUse(entry, owner, choice, ops);
        return;
      }
      const seatId = choice.params["seat"] ?? owner.seat;
      ops.spendMasterAction();
      ops.emit({ type: "PoolBurned", seat: seatId, amount: mpc.pool });
      ops.addCounters(entry.card.id, mpc.pool);
      ops.burnCountedOutCards();
    };
  }
  // Actions this card grants once in play, from independent spec clauses:
  // "minions can burn this card" (§4.5) and "<who> can enter combat with
  // <target>" (docs/granted-rush-design.md). A card can have both (Haven
  // Uncovered), so the providers are merged rather than overwritten:
  // options concatenate and the two dispatch hooks go to whichever
  // provider produced the option (docs/granted-rush-design.md §4).
  const providers: GrantedActionProvider[] = [];
  if (spec.permanent?.vulnerableTo) {
    providers.push({
      // act:<Name>:<cardId>:<verb>:<actor>, where the verbs are exactly the
      // ones `vulnerableVerb` writes — the list is derived from the producer
      // rather than spelled here, which is what this line got wrong once.
      owns: (id) => VULNERABLE_VERBS.some((verb) => id.includes(`:${verb}:`)),
      ...vulnerableGrant(spec),
    });
  }
  if (spec.permanent?.rushGrant) {
    // act:<Name>:<cardId>:rush:<actor>:<target>
    providers.push({ owns: (id) => id.includes(":rush:"), ...permanentRushGrant(spec) });
  }
  if (spec.permanent?.bleedGrant) {
    // act:<Name>:<cardId>:bleed:<actor>
    providers.push({ owns: (id) => id.includes(":bleed:"), ...permanentBleedGrant(spec) });
  }
  if (spec.permanent?.counterGrant) {
    // act:<Name>:<cardId>:counter:<actor>
    providers.push({ owns: (id) => id.includes(":counter:"), ...permanentCounterGrant(spec) });
  }
  if (spec.permanent?.searchEquipGrant) {
    // act:<Name>:<cardId>:equip:<actor>
    providers.push({ owns: (id) => id.includes(":equip:"), ...searchEquipGrant(spec) });
  }
  if (spec.permanent?.politicalGrant) {
    // act:<Name>:<cardId>:referendum:<actor>
    const pg = politicalGrant(spec);
    providers.push({
      owns: (id) => id.includes(":referendum:"),
      actionOptions: pg.actionOptions!,
      useActionOption: pg.useActionOption!,
    });
    // A passed referendum's payout is not a granted-action provider — it
    // is keyed by the referendum's card NAME, so it goes on the handler.
    handler.applyReferendum = pg.applyReferendum!;
  }
  if (providers.length > 0) {
    if (handler.actionOptions) {
      // The ally/retainer `rush` field and bespoke handlers own their own
      // ids; they take everything the grafted clauses do not claim.
      const own: GrantedActionProvider = { owns: () => true };
      if (handler.actionOptions) own.actionOptions = handler.actionOptions.bind(handler);
      if (handler.useActionOption) own.useActionOption = handler.useActionOption.bind(handler);
      if (handler.resolveGrantedAction) {
        own.resolveGrantedAction = handler.resolveGrantedAction.bind(handler);
      }
      providers.push(own);
    }
    Object.assign(handler, mergeGrantedActions(providers));
  }
  // One dispatcher over every registered choice key, so two independent
  // clauses on the same card cannot overwrite each other's hooks.
  //
  // INSTALLED LAST, after every clause has had its chance to register:
  // it used to sit mid-function, so a clause registering a key BELOW it
  // (Split the Veil's) found no dispatcher installed at all and its
  // question was silently never asked. docs/wraith-zombie-design.md §5
  // "During each Methuselah's PHASE, that Methuselah …" — the recurring
  // Gehenna event (docs/gehenna-events-design.md §2). ONE card, in ONE
  // play area, firing in EVERY seat's phase: the subject is the seat whose
  // phase it is, never `owner`, which is why the hook's seat argument is
  // used throughout and the owner is deliberately ignored.
  const each = spec.eachMethuselah;
  if (each) {
    const fire = (entry: PermanentInPlay, turnSeat: SeatId, ops: EngineOps): void => {
      const eff = each.effect;
      if (eff.kind === "burnPoolPerTorpidVampire") {
        const torpid = getSeat(ops.state, turnSeat).minions.filter(
          (m) => m.kind === "vampire" && m.inTorpor,
        ).length;
        if (torpid > 0) {
          ops.emit({ type: "PoolBurned", seat: turnSeat, amount: eff.amount * torpid });
        }
        return;
      }
      if (eff.kind === "burnBloodUnlessHunted") {
        // "…capacity less than the number of Gehenna events in play" —
        // the count INCLUDES this card, so a lone Thirst bites nothing
        // and each further Gehenna event raises the waterline by one.
        const limit = gehennaEventsInPlay(ops.state).length;
        for (const m of getSeat(ops.state, turnSeat).minions) {
          if (m.kind !== "vampire" || !isReady(m)) continue;
          if (capacityOf(m) >= limit || m.huntedThisPhase) continue;
          const burn = Math.min(eff.amount, m.blood);
          if (burn > 0) ops.emit({ type: "BloodBurned", minion: m.id, amount: burn });
        }
        return;
      }
      if (eff.kind === "damageReadyVampire") {
        // "…chooses a ready vampire" — the subject is the seat whose
        // phase it is, and `whose` says which ready region is read.
        const region = eff.whose === "prey" ? preyOf(ops.state, turnSeat) : turnSeat;
        if (!readyVampiresOf(ops.state, region).length) return;
        ops.raiseChoice({
          seat: turnSeat,
          cardName: spec.name,
          cardId: entry.card.id,
          key: "gehennaPickVampire",
          params: { region },
          ...(eff.optional ? { optional: true } : {}),
        });
        return;
      }
      if (eff.kind === "burnSameClanVampire") {
        // "…that Methuselah ignores this effect until the end of the
        // game" — per SEAT, and kept on this copy of the card.
        if ((entry.exemptSeats ?? []).includes(turnSeat)) return;
        const legal = sameClanBurnTargets(ops.state, turnSeat, eff.sameClan);
        if (legal.length === 0) return;
        ops.raiseChoice({
          seat: turnSeat,
          cardName: spec.name,
          cardId: entry.card.id,
          key: "gehennaSameClan",
          params: { region: turnSeat },
        });
        return;
      }
      // The phase's Methuselah picks first; the location's CONTROLLER
      // answers the ransom. Two questions, two seats, two frames.
      const prey = preyOf(ops.state, turnSeat);
      if (getSeat(ops.state, prey).permanents.some((p) => p.tags.includes("location"))) {
        ops.raiseChoice({
          seat: turnSeat,
          cardName: spec.name,
          cardId: entry.card.id,
          key: "gehennaPickLocation",
          optional: true,
        });
      }
    };
    if (each.effect.kind === "damageReadyVampire") {
      const amount = each.effect.amount;
      choiceByKey["gehennaPickVampire"] = {
        options: (frame, state) =>
          readyVampiresOf(state, frame.params?.["region"] ?? frame.seat).map((m) => ({
            id: `choice:${spec.name}:${frame.cardId}:gehennaPickVampire:${m.id}`,
            kind: "answerChoice" as const,
            label: `${spec.name}: ${m.name} takes ${amount} damage`,
            params: { minion: m.id },
          })),
        apply: (frame, choice, ops) => {
          const id = choice.params["minion"];
          if (!id || !findMinion(ops.state, id)) return;
          // Unpreventable environmental damage: source null, so nothing
          // can dodge or prevent it (p. 31).
          ops.applyEnvironmentalDamage(id, amount, false);
        },
      };
    }
    if (each.effect.kind === "burnSameClanVampire") {
      const eff = each.effect;
      choiceByKey["gehennaSameClan"] = {
        options: (frame, state) =>
          sameClanBurnTargets(state, frame.params?.["region"] ?? frame.seat, eff.sameClan).map(
            (m) => ({
              id: `choice:${spec.name}:${frame.cardId}:gehennaSameClan:${m.id}`,
              kind: "answerChoice" as const,
              label: `${spec.name}: burn ${m.name}`,
              params: { minion: m.id },
            }),
          ),
        apply: (frame, choice, ops) => {
          const id = choice.params["minion"];
          const m = id ? findMinion(ops.state, id) : null;
          if (!m) return;
          // The order is printed: they burn one of those vampires, and
          // THEN the capacity of the one they burned decides whether the
          // card can ever ask them again.
          const big = capacityOf(m) >= eff.exemptFromCapacity;
          ops.burnMinion(m.id);
          if (!big) return;
          const entry = allPermanents(ops.state).find((p) => p.card.id === frame.cardId);
          if (entry) (entry.exemptSeats ??= []).push(frame.seat);
        },
      };
    }
    if (each.effect.kind === "burnPreyLocation") {
      const ransom = each.effect.ransom;
      choiceByKey["gehennaPickLocation"] = {
        options: (frame, state) =>
          getSeat(state, preyOf(state, frame.seat))
            .permanents.filter((p) => p.tags.includes("location"))
            .map((p) => ({
              id: `choice:${spec.name}:${frame.cardId}:gehennaPickLocation:${p.card.id}`,
              kind: "answerChoice" as const,
              label: `${spec.name}: threaten ${p.card.name}`,
              params: { location: p.card.id },
            })),
        apply: (frame, choice, ops) => {
          const loc = choice.params["location"];
          if (!loc || !entryStillInPlay(ops.state, loc)) return;
          ops.raiseChoice({
            seat: ops.controllerOfEntry(loc) ?? frame.seat,
            cardName: spec.name,
            cardId: frame.cardId,
            key: "gehennaRansom",
            params: { location: loc, ransom: String(ransom) },
          });
        },
      };
      choiceByKey["gehennaRansom"] = {
        options: (frame, state) => {
          const loc = frame.params?.["location"];
          if (!loc || !entryStillInPlay(state, loc)) return [];
          const name = allPermanents(state).find((p) => p.card.id === loc)?.card.name ?? loc;
          const out: LegalOption[] = [];
          // "…unless its controller burns N pool": the pay arm needs the
          // pool, the last of it included (p. 9, p. 44; owner ruling
          // 2026-12-05), and the burn arm is always there to keep the
          // frame answerable.
          if (getSeat(state, frame.seat).pool >= ransom) {
            out.push({
              id: `choice:${spec.name}:${frame.cardId}:gehennaRansom:pay`,
              kind: "answerChoice" as const,
              label: `${spec.name}: burn ${ransom} pool to keep ${name}`,
              params: { location: loc, pay: "yes" },
            });
          }
          out.push({
            id: `choice:${spec.name}:${frame.cardId}:gehennaRansom:burn`,
            kind: "answerChoice" as const,
            label: `${spec.name}: let ${name} burn`,
            params: { location: loc, pay: "no" },
          });
          return out;
        },
        apply: (frame, choice, ops) => {
          const loc = choice.params["location"];
          if (!loc || !entryStillInPlay(ops.state, loc)) return;
          if (choice.params["pay"] === "yes") {
            ops.emit({ type: "PoolBurned", seat: frame.seat, amount: ransom });
            return;
          }
          ops.burnPermanent(loc);
        },
      };
    }
    if (each.when === "unlock") {
      handler.onAnyUnlock = (entry, _owner, seatId, ops) => fire(entry, seatId, ops);
    } else if (each.when === "discard") {
      handler.onDiscardPhase = (entry, _owner, turnSeat, ops) => fire(entry, turnSeat, ops);
    } else {
      handler.onMinionPhaseEnd = (entry, _owner, turnSeat, ops) => fire(entry, turnSeat, ops);
    }
  }
  addCryptAbilities(spec, handler, choiceByKey);
  if (Object.keys(choiceByKey).length > 0) {
    handler.choiceOptions = (frame, state, registry) =>
      choiceByKey[frame.key]?.options(frame, state, registry) ?? [];
    handler.applyChoice = (frame, choice, ops) => {
      choiceByKey[frame.key]?.apply(frame, choice, ops);
    };
  }
  addLocationAbilities(spec, handler);
  addChosenSeatEdgeBurn(spec, handler);
  addPreyEdgeBurn(spec, handler);
  addAttachedCardBehaviour(spec, handler);
  addDiscardPhaseUnlock(spec, handler);
  addCombatAttachBehaviour(spec, handler);
  addOpponentAttachBehaviour(spec, handler);
  // "Lock to give a Ravnos you control +1 stealth" on an ALLY (Rom Gypsy)
  // is the location sentence; masters get it inside compileMasterCard.
  if (spec.cardType !== "master") addLockGrant(spec, handler);
  addAllyAbilities(spec, handler);
  addAllyBurnRules(spec, handler);
  addRetainerAbilities(spec, handler);
  addUnlockUpkeep(spec, handler);
  addMasterPhaseBearerBlood(spec, handler);
  addUnlockDamageOwnMinion(spec, handler);
  addEquipmentAbilities(spec, handler);
  addDeclinedBleedBonus(spec, handler);
  addOptionCost(spec, handler);
  return handler;
}

/**
 * The crypt clauses that are not plain statics (docs/crypt-wave-2.md).
 *
 * Grafted rather than assigned over, for the reason `addLocationAbilities`
 * records: a vampire can carry several of these at once, and assigning
 * `abilityOptions` is how the `choiceByKey` family of bugs starts.
 */
/** The noun for a `discardFor` payoff, for the option label. */
function saleGrantNoun(grant: string): string {
  return grant === "combatStrength" ? "strength" : grant;
}

/**
 * Does this card on the OPPOSING minion bar `me` from striking "combat
 * ends"? Unconditional for Dog Pack; Faruq's form asks whether the card's
 * controller has corrupted the striker.
 *
 * "YOUR corruption counters" is the CARD's controller, which is not
 * always the bearer's (p. 16 — the `controllerOfEntry` reading).
 * docs/crypt-wave-5.md §3
 */
/** May `side` strike "combat ends" now? The two bars the built strike
 *  gate asks (a card on the opponent; Hunter's Mark's first round), for a
 *  strike shaped by hand (docs/hand-play-design.md §9.5 step 4). */
export function combatEndsBarred(state: GameState, cf: CombatFrame, side: "acting" | "opposing"): boolean {
  const me = findMinion(state, side === "acting" ? cf.acting : cf.opposing);
  const foe = findMinion(state, side === "acting" ? cf.opposing : cf.acting);
  if (me && foe?.attached.some((p) => barsCombatEnds(p, me))) return true;
  return cf.noCombatEndsFirstRound[side] && cf.round === 1;
}

function barsCombatEnds(entry: PermanentInPlay, me: MinionState): boolean {
  const bar = entry.statics.opposingCannotCombatEnds;
  if (bar === undefined || bar === false) return false;
  if (bar === true) return true;
  const owner = entry.controller;
  if (owner === undefined) return false;
  return (me.corruption?.[owner] ?? 0) > 0;
}

function addCryptAbilities(
  spec: CardSpec,
  handler: CardHandler,
  choiceByKey: Record<
    string,
    {
      options: (frame: ChoiceFrame, state: GameState, registry: HandlerRegistry) => LegalOption[];
      apply: (
        frame: ChoiceFrame,
        choice: Extract<LegalOption, { kind: "answerChoice" }>,
        ops: EngineOps,
      ) => void;
    }
  >,
): void {
  const perm = spec.permanent;
  const ua = perm?.unlockAfterAction;
  const edge = perm?.unlockForEdge;
  const afterRef = perm?.unlockAfterOwnReferendum;
  const search = perm?.searchToHand;

  // "…can unlock after performing a successful action" and its family.
  if (ua) {
    const prior = handler.onActionResolved?.bind(handler);
    handler.onActionResolved = (entry, owner, info, ops) => {
      prior?.(entry, owner, info, ops);
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      if (!bearer || !info.success) return;
      // Nothing to do for a bearer who is not locked — unless the clause
      // unlocks somebody ELSE.
      const controller = entry.controller ?? owner.seat;
      if (ua.ownTurnOnly) {
        const tf = ops.state.frames.find((f) => f.kind === "turn");
        if (tf?.kind !== "turn" || tf.seat !== controller) return;
      }
      if (ua.oncePerTurn && entry.usedThisTurn) return;

      const actor = findMinion(ops.state, info.acting);
      if (!actor) return;
      // Whose action was it?
      if (ua.whose === "self") {
        if (actor.id !== bearer.id) return;
      } else {
        if (actor.id === bearer.id) return;
        if (actor.controller !== controller) return;
        if (ua.otherSect !== undefined && actor.sect !== ua.otherSect) return;
        if (ua.otherClan !== undefined && actor.clan !== ua.otherClan) return;
      }
      if (ua.actionKinds && !ua.actionKinds.includes(info.actionKind)) return;

      // "…an action REQUIRING <x>" is a property of the CARD played, so
      // a built-in action (a plain bleed) requires nothing and never
      // matches. Answered by the central queries, never by reading
      // another card's spec.
      const af = ops.action();
      const card = af?.card;
      if (ua.actionCardTypes || ua.requiresClan || ua.requiresDiscipline || ua.requiresPath) {
        if (!af) return;
        // The type and clan tests are asked of the ACTION, not the card: a
        // granted referendum is a political action (p. 24), and a granted
        // action requires the clans its grant lists [LSJ 20080604] —
        // neither has a card. docs/granted-action-requirements-design.md
        if (ua.actionCardTypes) {
          const types = actionCardTypes(af, ops.registry);
          if (!ua.actionCardTypes.some((t) => types.includes(t))) return;
        }
        // "Requiring Hecata OR Oblivion [obl]" ("Mother" Anja Giovanni): a
        // UNION when both are named, as Cappadocian Crypt reads the same
        // words. Until 0.11.54 the two were separate gates, so Anja fired
        // only for a card requiring BOTH — never for an Oblivion card
        // without a Hecata icon, and never for a granted action, which
        // lists no discipline. A grant lists no discipline, so that half
        // still needs a card.
        if (ua.requiresClan || ua.requiresDiscipline) {
          const clans = actionRequiresClans(af, ops.registry);
          const clanOk = (ua.requiresClan ?? []).some((c) => clans.includes(c));
          let discOk = false;
          if (ua.requiresDiscipline && card) {
            // The chosen mode, for the queries that vary by it.
            const mode = (card.params["mode"] ?? null) as "basic" | "superior" | null;
            const disc =
              ops.registry[card.instance.name]?.requiresDisciplines?.(mode, card.params["variant"]) ??
              [];
            discOk = ua.requiresDiscipline.some((d) => disc.includes(d));
          }
          if (!clanOk && !discOk) return;
        }
        // Paths are printed on the CRYPT card, so "an action requiring the
        // Path of …" is a property of the acting vampire, not of the card
        // (docs/path-cards-design.md §0) — but it still asks for a card.
        if (ua.requiresPath !== undefined && (!card || actor.path !== ua.requiresPath)) return;
      }

      const target = ua.unlocks === "actor" ? actor : bearer;
      if (!target.locked) return;
      if (ua.bloodCost && bearer.blood < ua.bloodCost) return;

      // The offer is registered rather than taken: every one of these
      // prints "can", and several cost blood. `addAfterResolutionUnlock`
      // raises it the instant the action is over, which is exactly "after
      // action resolution" (docs/wraith-zombie-design.md §4).
      ops.addAfterResolutionUnlock({
        payer: bearer.id,
        target: target.id,
        blood: ua.bloodCost ?? 0,
        cardName: spec.name,
        cardId: entry.card.id,
      });
      if (ua.oncePerTurn) entry.usedThisTurn = true;
    };

    // The op RAISES the question; somebody has to ANSWER it. The
    // `unlockAfterResolution` key is registered by the card effect of the
    // same name (Gifts From Hereafter), which these cards do not use — so
    // without this the frame would be raised, find no options, and pop
    // harmlessly. A question nobody answers is silence, not an error
    // (docs/crypt-wave-2.md §2).
    choiceByKey["unlockAfterResolution"] = {
      options: (frame, state) => {
        const target = findMinion(state, frame.params["target"] ?? "");
        if (!target) return [];
        const cost = ua.bloodCost ?? 0;
        return [
          {
            id: `choice:${spec.name}:${frame.cardId}:unlockAfterResolution:yes`,
            kind: "answerChoice" as const,
            label: cost > 0
              ? `${spec.name}: burn ${cost} blood to unlock ${target.name}`
              : `${spec.name}: unlock ${target.name}`,
            params: {},
          },
        ];
      },
      apply: (frame, _choice, ops) => {
        const payer = frame.params["payer"];
        const target = frame.params["target"];
        if (!payer || !target) return;
        const cost = ua.bloodCost ?? 0;
        if (cost > 0) ops.emit({ type: "BloodBurned", minion: payer, amount: cost });
        ops.emit({ type: "MinionUnlocked", minion: target });
      },
    };
  }

  // "…can search your library for a <type> card, reveal it and move it to
  // your hand as a +N stealth action." A granted action, so it announces
  // like any other and the SEARCH happens at resolution — p. 48 is
  // explicit that you do not search until the action succeeds, which is
  // also why finding nothing has to stay legal (docs/crypt-wave-2.md §3).
  if (search) {
    const priorActions = handler.actionOptions?.bind(handler);
    handler.actionOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorActions?.(entry, owner, ctx) ?? [])];
      if (ctx.window !== "turn.minion" || owner.minion === null) return out;
      if (ctx.seat !== (entry.controller ?? owner.seat)) return out;
      const actor = findMinion(ctx.state, owner.minion);
      if (!actor || !canAct(actor)) return out;
      out.push({
        id: `act:${spec.name}:${entry.card.id}:search:${actor.id}`,
        kind: "useEntryAction",
        label: `${actor.name}: search your library (${spec.name})`,
        source: entry.card.id,
        minion: actor.id,
        params: { act: "search" },
      });
      return out;
    };
    const priorUseAction = handler.useActionOption?.bind(handler);
    handler.useActionOption = (entry, owner, choice, ops) => {
      if (choice.params?.["act"] !== "search") {
        priorUseAction?.(entry, owner, choice, ops);
        return;
      }
      ops.announceEntryAction(entry, choice.minion, {
        // The effect KEY is what routes resolution back to
        // `resolveGrantedAction`. Without one, `announceEntryAction`
        // defaults to "enterCombat" and the action resolves as a no-op —
        // the search would simply never happen
        // (docs/crypt-wave-2.md §3).
        effect: { key: "searchToHand" },
        stealth: search.stealth,
      });
    };
    const priorGranted = handler.resolveGrantedAction?.bind(handler);
    handler.resolveGrantedAction = (entry, af, ops) => {
      priorGranted?.(entry, af, ops);
      ops.raiseChoice({
        seat: af.actingSeat,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "searchToHand",
        // NOT optional: declining an optional frame never calls
        // `applyChoice`, and the mandatory shuffle would be skipped —
        // the library-search gate's own lesson.
        optional: false,
      });
    };
    choiceByKey["searchToHand"] = {
      options: (frame, state, registry) => {
        const out: LegalOption[] = [];
        for (const c of getSeat(state, frame.seat).library) {
          if (search.cardTypes && !searchMatches(c, registry, search.cardTypes, false)) continue;
          if (search.tag && !(registry[c.name]?.permanentTags ?? []).includes(search.tag)) {
            continue;
          }
          out.push({
            id: `choice:${spec.name}:${frame.cardId}:searchToHand:${c.id}`,
            kind: "answerChoice" as const,
            label: `Take ${c.name}`,
            params: { pick: c.id },
          });
        }
        // "You are free not to find any … you still shuffle the library"
        // (p. 48). An ordinary answer, not a decline.
        out.push({
          id: `choice:${spec.name}:${frame.cardId}:searchToHand:none`,
          kind: "answerChoice" as const,
          label: "Find nothing",
          params: { pick: "none" },
        });
        return out;
      },
      apply: (frame, choice, ops) => {
        const pick = choice.params["pick"];
        if (pick && pick !== "none") {
          const card = getSeat(ops.state, frame.seat).library.find((c) => c.id === pick);
          if (card) {
            ops.emit({
              type: "CardSearchedToHand",
              seat: frame.seat,
              cardId: card.id,
              name: card.name,
            });
          }
        }
        // "If you search your library … you must shuffle it afterwards"
        // (p. 14) — whether or not anything was found.
        ops.shuffleLibrary(frame.seat);
      },
    };
  }

  // "…search your library for an equipment card and put this card and the
  // equipment on the chosen vampire" (Alastor) — raised by the referendum
  // pass, answered here. The options and the payment both go through
  // `fetchEquipmentChoices`, so what is offered is what can be paid.
  if (spec.modes.some((m) => m.effects.some((e) => e.kind === "refAttachToChosen" && e.fetchEquipment))) {
    choiceByKey["fetchEquipment"] = {
      options: (frame, state, registry) => {
        const bearer = findMinion(state, frame.params["bearer"] ?? "");
        const found = bearer ? fetchEquipmentChoices(state, registry, frame.seat, bearer) : [];
        const price = (c: { blood: number; pool: number }): string =>
          c.blood === 0 && c.pool === 0
            ? "free"
            : [c.blood > 0 ? `${c.blood} blood` : "", c.pool > 0 ? `${c.pool} pool` : ""]
                .filter((s) => s !== "")
                .join(" and ");
        return [
          ...found.map((f) => ({
            id: `choice:${spec.name}:${frame.cardId}:fetchEquipment:${f.card}`,
            kind: "answerChoice" as const,
            label: `Put ${f.name} on ${bearer?.name ?? "the vampire"} (${price(f.cost)})`,
            params: { pick: f.card },
          })),
          // "You are free not to find any" (p. 48), and Alastor stays on.
          {
            id: `choice:${spec.name}:${frame.cardId}:fetchEquipment:none`,
            kind: "answerChoice" as const,
            label: "Find nothing",
            params: { pick: "none" },
          },
        ];
      },
      apply: (frame, choice, ops) => {
        const pick = choice.params["pick"];
        const bearer = findMinion(ops.state, frame.params["bearer"] ?? "");
        if (pick && pick !== "none" && bearer) {
          // Re-derived, not trusted: the same list the options came from.
          const f = fetchEquipmentChoices(ops.state, ops.registry, frame.seat, bearer).find(
            (x) => x.card === pick,
          );
          if (f) {
            ops.playCardFromHand({
              cardId: f.card,
              seat: frame.seat,
              minion: bearer.id,
              mode: f.mode,
              from: { zone: "library" },
              halfCost: true,
            });
          }
        }
        // "…shuffle afterward" (p. 14) — whether or not anything was found.
        ops.shuffleLibrary(frame.seat);
      },
    };
  }

  // "<This vampire> can <do Y> as a [+N stealth] [Ⓓ] action [that costs 1
  // blood]" — six crypt cards, one clause (docs/crypt-wave-5.md §1).
  // A card may grant SEVERAL actions (Gregory Winter, Amam the Devourer —
  // docs/plain-allies-design.md §5): each grant compiles in its own turn
  // of this loop, chaining onto the handlers the previous one installed,
  // and every option, use and resolution carries the grant's INDEX so the
  // resolver for one grant never answers for another.
  const grants = [
    ...(perm?.grantedAction ? [perm.grantedAction] : []),
    ...(perm?.grantedActions ?? []),
  ];
  grants.forEach((ga, gaIndex) => {
    /** Every legal answer to this action, each carrying its own params.
     *  Enumerated at ANNOUNCEMENT (p. 25), so a blocked action has
     *  already fixed what it would have done. */
    const answers = (
      state: GameState,
      seat: SeatId,
      actor: MinionState,
      registry: HandlerRegistry,
    ): Array<{
      key: string;
      label: string;
      params: Record<string, string>;
      targetMinion?: MinionId;
      targetPermanent?: CardInstanceId;
    }> => {
      const out: Array<{
        key: string;
        label: string;
        params: Record<string, string>;
        targetMinion?: MinionId;
        targetPermanent?: CardInstanceId;
      }> = [];
      switch (ga.do) {
        case "burnSelfForBlood": {
          // "This vampire can burn this retainer to gain N blood"
          // (Zombie) — one option, no target: the actor is the employer
          // and the price is the card offering the action. Offered even
          // at capacity is wrong for the same reason `addBlood` guards,
          // so the bearer must be able to hold it.
          // The actor IS the employer — a retainer's granted action is
          // announced by the minion it sits on.
          if (canGainBlood(actor)) {
            out.push({
              key: "burnself",
              label: `burn ${spec.name} to gain ${ga.amount ?? 1} blood`,
              params: { target: actor.id },
              targetMinion: actor.id,
            });
          }
          break;
        }
        case "addBlood": {
          for (const m of getSeat(state, seat).minions) {
            if (!isReady(m)) continue;
            // "…to a ready VAMPIRE you control" (Procurer).
            if (ga.vampiresOnly && m.kind !== "vampire") continue;
            // An option whose WHOLE content is "gain N blood" does
            // nothing for a minion already at capacity, and taking it
            // spends a real action (docs/futile-options-design.md).
            if (!canGainBlood(m)) continue;
            out.push({
              key: `blood:${m.id}`,
              label: `add ${ga.amount ?? 1} to ${m.name}`,
              params: { target: m.id },
              targetMinion: m.id,
            });
          }
          break;
        }
        case "burnSelfAndBurnMinion": {
          // "…burn himself AND a <clan> [with capacity N or less]
          // controlled by your prey" — a Ⓓ action, so never his own seat's.
          const allowed = new Set<SeatId>(
            ga.scope === "prey"
              ? [preyOf(state, seat)]
              : ga.scope === "predatorOrPrey"
                ? [preyOf(state, seat), predatorOf(state, seat)]
                : state.seats.filter((s) => s.id !== seat).map((s) => s.id),
          );
          for (const s of state.seats) {
            if (s.ousted || s.id === seat || !allowed.has(s.id)) continue;
            for (const m of s.minions) {
              if (ga.targetClan !== undefined && m.clan !== ga.targetClan) continue;
              if (ga.maxCapacity !== undefined && capacityOf(m) > ga.maxCapacity) continue;
              out.push({
                key: `kill:${m.id}`,
                label: `burn ${spec.name} and ${m.name} (${s.id})`,
                params: { target: m.id },
                targetMinion: m.id,
              });
            }
          }
          break;
        }
        case "stealEquipment": {
          for (const s of state.seats) {
            for (const m of s.minions) {
              // "…from a vampire IN TORPOR" (Tutu).
              if (ga.fromTorporOnly && !m.inTorpor) continue;
              for (const p of m.attached) {
                if (!p.tags.includes("equipment")) continue;
                if (!equipmentMovable(m, p)) continue;
                out.push({
                  key: `equip:${p.card.id}`,
                  label: `steal ${p.card.name} from ${m.name}`,
                  params: { card: p.card.id },
                  targetPermanent: p.card.id,
                });
              }
            }
          }
          break;
        }
        case "burnBlood": {
          // "…from a vampire" (Thadius Zho): a Ⓓ action, so another
          // Methuselah's — the burnPermanent convention. NOT "ready": none
          // of the four cards prints it, and p. 34 bars a vampire in
          // torpor from acting, not from being a target (owner ruling
          // 2026-12-02, docs/tremere-antitribu-design.md §6.2).
          for (const s of state.seats) {
            if (s.ousted || s.id === seat) continue;
            for (const m of s.minions) {
              // "…1 blood OR LIFE … from a MINION" (Succubus): an ally too.
              if (!ga.anyMinion && m.kind !== "vampire") continue;
              // A STEAL names a vampire with no blood [RTR 20010711]
              // (Gregory Winter); a plain burn of nothing is a futile
              // option (docs/futile-options-design.md), so it is dropped.
              if (!ga.steal && m.kind === "vampire" && m.blood <= 0) continue;
              // "…from a LOCKED vampire with a capacity LESS THAN 8" (Young
              // Bloods) — filters on the target, so they gate the option.
              if (ga.lockedOnly && !m.locked) continue;
              if (ga.maxCapacity !== undefined && capacityOf(m) >= ga.maxCapacity) continue;
              // "…from a YOUNGER vampire" (Terrell Harding).
              if (ga.youngerOnly && capacityOf(m) >= capacityOf(actor)) continue;
              out.push({
                key: `blood:${m.id}`,
                label: `${ga.steal ? "steal" : "burn"} ${ga.amount ?? 1} ${
                  m.kind === "ally" ? "life" : "blood"
                } from ${m.name} (${s.id})`,
                params: { target: m.id },
                targetMinion: m.id,
              });
            }
          }
          break;
        }
        case "burnTorporVampire": {
          // "…a vampire in torpor" (ECTU Operative) — another Methuselah's.
          for (const s of state.seats) {
            if (s.ousted || s.id === seat) continue;
            for (const m of s.minions) {
              if (m.kind !== "vampire" || !m.inTorpor) continue;
              out.push({
                key: `torpor:${m.id}`,
                label: `burn ${m.name} (${s.id}, in torpor)`,
                params: { target: m.id },
                targetMinion: m.id,
              });
            }
          }
          break;
        }
        case "takeControl": {
          // "…control of a Tremere antitribu" (Ayelea): a Ⓓ action, so
          // another Methuselah's vampire (borrowed-minions §3). No "ready"
          // printed, so a vampire in torpor is a target (§5).
          for (const s of state.seats) {
            if (s.ousted || s.id === seat) continue;
            for (const m of s.minions) {
              if (m.kind !== "vampire" || m.clan !== ga.targetClan) continue;
              if (untargetableBy(m, seat, actor)) continue;
              out.push({
                key: `control:${m.id}`,
                label: `take control of ${m.name} (${s.id}) until the end of your next turn`,
                params: { target: m.id },
                targetMinion: m.id,
              });
            }
          }
          break;
        }
        case "burnPermanent": {
          // "…controlled by YOUR PREY" / "…by your predator or prey" —
          // the scope is part of the card, so it gates the option rather
          // than being checked at resolution: a target that was never
          // legal should not be announceable.
          const allowed = new Set<SeatId>(
            ga.scope === "prey"
              ? [preyOf(state, seat)]
              : ga.scope === "predatorOrPrey"
                ? [preyOf(state, seat), predatorOf(state, seat)]
                : state.seats.filter((s) => s.id !== seat).map((s) => s.id),
          );
          for (const s of state.seats) {
            // Never your own, and an ousted seat controls nothing.
            if (s.ousted || s.id === seat || !allowed.has(s.id)) continue;
            if (ga.what === "location") {
              for (const p of s.permanents) {
                if (!p.tags.includes("location")) continue;
                out.push({
                  key: `burn:${p.card.id}`,
                  label: `burn ${p.card.name} (${s.id})`,
                  params: { card: p.card.id },
                  targetPermanent: p.card.id,
                });
              }
            } else {
              for (const m of s.minions) {
                for (const p of m.attached) {
                  if (!p.tags.includes("equipment")) continue;
                  out.push({
                    key: `burn:${p.card.id}`,
                    label: `burn ${p.card.name} on ${m.name}`,
                    params: { card: p.card.id },
                    targetPermanent: p.card.id,
                  });
                }
              }
            }
          }
          break;
        }
        case "ashExchange": {
          // One option per (hand card, ash-heap card) pair: the card's
          // own text makes it a single decision (the Garibaldi shape).
          for (const give of getSeat(state, seat).hand) {
            for (const take of getSeat(state, seat).ashHeap ?? []) {
              // "A LIBRARY card in your ash heap" — burnt vampires are in
              // there too, and a vampire card has no handler.
              if (take.crypt) continue;
              out.push({
                key: `swap:${give.id}:${take.id}`,
                label: `swap ${give.name} for ${take.name}`,
                params: { give: give.id, take: take.id },
              });
            }
          }
          break;
        }
        case "reviveAlly": {
          for (const c of getSeat(state, seat).ashHeap ?? []) {
            if (c.crypt) continue;
            const h = registry[c.name];
            if (!h?.allyEntry) continue;
            // "Requiring Hecata OR Oblivion" — a UNION, the English-"and"
            // reading (docs/opposing-statics-design.md).
            const clanOk =
              ga.requiresClan !== undefined &&
              (h.requiresClans?.() ?? []).some((x) => ga.requiresClan!.includes(x));
            const discOk =
              ga.requiresDiscipline !== undefined &&
              (h.requiresDisciplines?.(null) ?? []).some((x) =>
                ga.requiresDiscipline!.includes(x),
              );
            if (ga.requiresClan || ga.requiresDiscipline) {
              if (!clanOk && !discOk) continue;
            }
            out.push({ key: `ally:${c.id}`, label: `return ${c.name}`, params: { card: c.id } });
          }
          break;
        }
        case "reorderTop": {
          if (getSeat(state, seat).library.length === 0) break;
          out.push({ key: "reorder", label: "look at your library", params: {} });
          break;
        }
        case "stripMinion": {
          for (const s of state.seats) {
            for (const m of s.minions) {
              // "From ANOTHER ready minion" — never the actor.
              if (m.id === actor.id || !isReady(m)) continue;
              if ((m.corruption?.[seat] ?? 0) > 0) {
                out.push({
                  key: `corrupt:${m.id}`,
                  label: `burn a corruption counter on ${m.name}`,
                  params: { target: m.id, what: "corruption" },
                  targetMinion: m.id,
                });
              }
              for (const p of m.attached) {
                // "A card REQUIRING A DISCIPLINE" — off the central
                // query, so a card that requires none is not a target.
                // A minion's own self-attached card requires nothing, so
                // it falls out rather than needing a rule.
                const req = registry[p.card.name]?.requiresDisciplines?.(null) ?? [];
                if (req.length === 0) continue;
                out.push({
                  key: `card:${p.card.id}`,
                  label: `burn ${p.card.name} on ${m.name}`,
                  params: { target: m.id, what: "card", card: p.card.id },
                  targetMinion: m.id,
                });
              }
            }
          }
          break;
        }
      }
      return out;
    };

    const priorGaActions = handler.actionOptions?.bind(handler);
    handler.actionOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorGaActions?.(entry, owner, ctx) ?? [])];
      if (ctx.window !== "turn.minion" || owner.minion === null) return out;
      const controller = entry.controller ?? owner.seat;
      if (ctx.seat !== controller) return out;
      const actor = findMinion(ctx.state, owner.minion);
      if (!actor || !canAct(actor)) return out;
      // The cost gates the OPTION as well as being paid: a price the
      // actor cannot meet is not a choice. Paid at RESOLUTION (p. 27),
      // so a blocked action spends nothing.
      if (ga.bloodCost !== undefined && actor.blood < ga.bloodCost) return out;
      // …and the same for a POOL price (Felix), read off the controller.
      if (ga.poolCost !== undefined && getSeat(ctx.state, controller).pool < ga.poolCost) {
        return out;
      }
      for (const a of answers(ctx.state, controller, actor, ctx.registry)) {
        out.push({
          id: `act:${spec.name}:${entry.card.id}:granted:${actor.id}:${a.key}`,
          kind: "useEntryAction",
          label: `${actor.name}: ${a.label} (${spec.name})`,
          source: entry.card.id,
          minion: actor.id,
          params: { act: "granted", grant: String(gaIndex), ...a.params },
        });
      }
      return out;
    };

    const priorGaUse = handler.useActionOption?.bind(handler);
    handler.useActionOption = (entry, owner, choice, ops) => {
      if (
        choice.params?.["act"] !== "granted" ||
        (choice.params?.["grant"] ?? "0") !== String(gaIndex)
      ) {
        priorGaUse?.(entry, owner, choice, ops);
        return;
      }
      const params = { ...choice.params };
      const target = params["target"];
      const card = params["card"];
      ops.announceEntryAction(entry, choice.minion, {
        // The effect KEY is what routes resolution; without one,
        // `announceEntryAction` defaults to "enterCombat" and the action
        // resolves as a silent no-op (docs/crypt-wave-2.md §3).
        effect: { key: "cryptGrantedAction", params },
        ...(ga.stealth !== undefined ? { stealth: ga.stealth } : {}),
        ...(ga.bloodCost !== undefined || ga.poolCost !== undefined
          ? {
              cost: {
                ...(ga.bloodCost !== undefined ? { blood: ga.bloodCost } : {}),
                ...(ga.poolCost !== undefined ? { pool: ga.poolCost } : {}),
              },
            }
          : {}),
        // Ⓓ: directed at the target's controller, who alone may block.
        ...(ga.directed && target ? { targetMinion: target } : {}),
        ...(ga.directed && card && (ga.do === "stealEquipment" || ga.do === "burnPermanent")
          ? { targetPermanent: card }
          : {}),
        // No `noCombat` needed: the combat-on-success gate already fires
        // only for a granted effect whose key is "enterCombat", so a
        // named key opts out by construction (engine.ts `rushLike`).
      });
    };

    const priorGaResolve = handler.resolveGrantedAction?.bind(handler);
    handler.resolveGrantedAction = (entry, af, ops) => {
      priorGaResolve?.(entry, af, ops);
      if (af.grantedEffect?.key !== "cryptGrantedAction") return;
      const p = af.grantedEffect.params;
      if ((p["grant"] ?? "0") !== String(gaIndex)) return;
      const seat = af.actingSeat;
      switch (ga.do) {
        case "burnSelfForBlood": {
          const m = p["target"] ? findMinion(ops.state, p["target"]) : null;
          // Blood FIRST, then the burn: the retainer pays for a gain that
          // has already happened, and a derived read must be total —
          // the bearer can have gone since the action was announced.
          if (m) ops.emit({ type: "BloodGained", minion: m.id, amount: ga.amount ?? 1 });
          ops.burnPermanent(entry.card.id);
          return;
        }
        case "addBlood": {
          const m = p["target"] ? findMinion(ops.state, p["target"]) : null;
          if (!m) return;
          let amount = ga.amount ?? 1;
          if (ga.capped) {
            // An ally's `capacity` already holds its printed starting
            // life, so `capacityOf` is the ceiling for both kinds of
            // minion (docs/outside-combat-design.md).
            amount = Math.min(amount, Math.max(0, capacityOf(m) - m.blood));
          }
          if (amount > 0) ops.emit({ type: "BloodGained", minion: m.id, amount });
          return;
        }
        case "stealEquipment": {
          const cardId = p["card"];
          const actor = findMinion(ops.state, af.acting);
          // Both can have left play between announcement and resolution.
          if (!cardId || !actor) return;
          // A torpid bearer rescued in between is ready again, and the Eye
          // of Hazimel stays put (§3) — re-derived here, not trusted.
          const holder = bearerOf(ops.state, cardId);
          const held = holder?.attached.find((x) => x.card.id === cardId);
          if (holder && held && !equipmentMovable(holder, held)) return;
          ops.moveAttachment(cardId, actor.id, seat);
          return;
        }
        case "burnBlood": {
          // Target and actor were fixed at announcement and either can
          // have left play since — a derived read must be total.
          const m = p["target"] ? findMinion(ops.state, p["target"]) : null;
          if (!m) return;
          // "…from a YOUNGER vampire": a capacity change since announcement
          // makes the target illegal, and the action fizzles.
          if (ga.youngerOnly) {
            const actor = findMinion(ops.state, af.acting);
            if (!actor || capacityOf(m) >= capacityOf(actor)) return;
          }
          const amount = Math.min(ga.amount ?? 1, m.blood);
          if (amount <= 0) return;
          ops.emit({ type: "BloodBurned", minion: m.id, amount });
          if (ga.steal) {
            const actor = findMinion(ops.state, af.acting);
            if (actor) ops.emit({ type: "BloodGained", minion: actor.id, amount });
          }
          return;
        }
        case "burnSelfAndBurnMinion": {
          // The PRICE is the actor, and it is paid whether or not the
          // target is still there — "burn himself AND …" is one sentence
          // with two burns, not a burn bought with a burn.
          const actor = findMinion(ops.state, af.acting);
          const victim = p["target"] ? findMinion(ops.state, p["target"]) : null;
          if (victim) ops.burnMinion(victim.id);
          if (actor) ops.burnMinion(actor.id);
          return;
        }
        case "takeControl": {
          // "…until the end of your NEXT turn" — `borrowerNextTurnEnd`, which
          // the borrower's next unlock phase turns into an end-of-turn loan.
          // A target that left play, or that the acting Methuselah already
          // controls, is nothing to take (`borrowMinion` no-ops on the latter).
          const m = p["target"] ? findMinion(ops.state, p["target"]) : null;
          if (!m) return;
          ops.borrowMinion(m.id, af.actingSeat, "borrowerNextTurnEnd");
          return;
        }
        case "burnTorporVampire": {
          const m = p["target"] ? findMinion(ops.state, p["target"]) : null;
          // Rescued between announcement and resolution: nothing to burn.
          if (!m || !m.inTorpor) return;
          ops.burnMinion(m.id);
          if (ga.gainLife) {
            const actor = findMinion(ops.state, af.acting);
            if (actor) ops.emit({ type: "BloodGained", minion: actor.id, amount: ga.gainLife });
          }
          return;
        }
        case "burnPermanent": {
          const cardId = p["card"];
          // The target was fixed at announcement (p. 25) and can have
          // left play since — burnt by its own controller, or by another
          // Methuselah's card in the action's own impulse windows. A
          // vanished target is not a failed action, it is an action with
          // nothing left to do.
          if (!cardId || ops.controllerOfEntry(cardId) === null) return;
          ops.burnPermanent(cardId);
          return;
        }
        case "ashExchange": {
          // BOTH CARDS ARE CHOSEN AT ANNOUNCEMENT (p. 25) AND MOVED AT
          // RESOLUTION, so either can be gone by the time we get here —
          // the hand card most easily of all, since the action's own
          // impulse cycle is a window in which its owner can play it.
          // `stealEquipment`, four cases up in this same switch, has
          // guarded against exactly this since it was written; this one
          // did not, and threw `card not in hand` instead.
          //
          // It is ONE exchange with one cost, so a missing give-card
          // cancels both halves rather than handing over a free retrieval
          // (docs/cheap-tail-design.md). No replacement draw either way,
          // because an exchange is not a discard.
          const give = p["give"];
          const take = p["take"];
          if (!give || !getSeat(ops.state, seat).hand.some((c) => c.id === give)) return;
          ops.discardFromHand(seat, give, false);
          if (take) ops.takeFromAshHeap(seat, take);
          return;
        }
        case "reviveAlly": {
          if (!p["card"]) return;
          ops.returnAllyFromAshHeap(seat, p["card"]);
          // "…LOCKED": `returnAllyFromAshHeap` puts an ally into the
          // ready region unlocked (Split the Veil says nothing), so the
          // lock is this card's own clause.
          ops.emit({ type: "MinionLocked", minion: p["card"] });
          return;
        }
        case "reorderTop": {
          if (ga.unlockActor) ops.emit({ type: "MinionUnlocked", minion: af.acting });
          ops.raiseChoice({
            seat,
            cardName: spec.name,
            cardId: entry.card.id,
            key: "reorderTop",
            // Repeated and NOT optional, the `unlockToll` shape: one card
            // placed at a time and the frame re-raised, because each
            // answer changes the list the next one is chosen from.
            optional: false,
          });
          return;
        }
        case "stripMinion": {
          const m = p["target"] ? findMinion(ops.state, p["target"]) : null;
          if (!m) return;
          if (p["what"] === "corruption") ops.removeCorruption(m.id, seat, 1);
          else if (p["card"]) ops.burnPermanent(p["card"]);
          return;
        }
      }
    };

    if (ga.do === "reorderTop") {
      // "Look at and REORDER the top N cards": the player names which card
      // goes on top next, and the frame is re-raised until the window is
      // ordered. One frame at a time rather than one option per permutation
      // — 5 cards is 120 orderings, which is a decision nobody can read.
      const window = ga.amount ?? 5;
      choiceByKey["reorderTop"] = {
        options: (frame, state) => {
          const lib = getSeat(state, frame.seat).library;
          const placed = Number(frame.params?.["placed"] ?? "0");
          const n = Math.min(window, lib.length);
          if (placed >= n - 1) return [];
          return lib.slice(placed, n).map((c) => ({
            id: `choice:${spec.name}:${frame.cardId}:reorderTop:${c.id}`,
            kind: "answerChoice" as const,
            label: `Put ${c.name} at position ${placed + 1}`,
            params: { pick: c.id, placed: String(placed) },
          }));
        },
        apply: (frame, choice, ops) => {
          const placed = Number(choice.params["placed"] ?? "0");
          ops.moveLibraryCardTo(frame.seat, choice.params["pick"]!, placed);
          const lib = getSeat(ops.state, frame.seat).library;
          const n = Math.min(window, lib.length);
          if (placed + 1 < n - 1) {
            ops.raiseChoice({
              seat: frame.seat,
              cardName: spec.name,
              cardId: frame.cardId,
              key: "reorderTop",
              optional: false,
              params: { placed: String(placed + 1) },
            });
          }
        },
      };
    }
  });

  // "After a minion in combat with <this vampire> leaves the ready
  // region, their controller burns N pool" (Egidia Arrú).
  const leaveDrain = perm?.combatLeaveDrain;
  if (leaveDrain !== undefined) {
    const priorLeave = handler.onCombatLeave?.bind(handler);
    handler.onCombatLeave = (entry, owner, info, ops) => {
      priorLeave?.(entry, owner, info, ops);
      // `other` is the survivor: this fires only when the vampire this
      // card sits on is the one still standing.
      if (info.other !== owner.minion) return;
      const leaver = findMinion(ops.state, info.leaver);
      // The minion is on its way out, so its controller still reads.
      if (!leaver) return;
      ops.emit({ type: "PoolBurned", seat: leaver.controller, amount: leaveDrain });
    };
  }

  // "If <this vampire> is unlocked during your discard phase, lock them"
  // (Roy). Automatic — the card says "lock him", not "you can".
  if (perm?.lockAtDiscardPhase) {
    const priorDiscard = handler.onDiscardPhase?.bind(handler);
    handler.onDiscardPhase = (entry, owner, seatId, ops) => {
      priorDiscard?.(entry, owner, seatId, ops);
      if (seatId !== (entry.controller ?? owner.seat)) return;
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      if (bearer && !bearer.locked) ops.emit({ type: "MinionLocked", minion: bearer.id });
    };
  }

  const aggro = perm?.aggravatedForBlood;
  const preventOther = perm?.preventForOther;
  if (aggro || preventOther) {
    const priorOpts = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorOpts?.(entry, owner, ctx) ?? [])];
      const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      const cf = ctx.combat;
      if (!bearer || ctx.seat !== (entry.controller ?? owner.seat)) return out;

      // "Once each ROUND of combat … make the damage from their hand
      // strikes aggravated that round" (Crossbreaker). Before strikes,
      // because that is when the flag has to be set to matter.
      if (aggro && cf && ctx.window === "combat.beforeStrikes") {
        const side = cf.acting === bearer.id ? "acting" : cf.opposing === bearer.id ? "opposing" : null;
        if (side && bearer.blood >= aggro.blood && !cf.handStrikesAggravated[side]) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:aggravated`,
            kind: "useAbility",
            label: `${spec.name}: burn ${aggro.blood} blood — hand strikes aggravated this round`,
            source: entry.card.id,
            params: { act: "aggravated" },
          });
        }
      }

      // "Once each combat involving a minion you control, burn N blood to
      // prevent up to M damage to that minion." The bystander prevention
      // Martyr's Resilience built — the bearer need not be in the combat
      // (docs/outside-combat-design.md).
      if (
        preventOther &&
        cf &&
        ctx.window === "combat.damageResolution" &&
        bearer.blood >= preventOther.blood &&
        !cf.usedThisCombat.includes(entry.card.id)
      ) {
        const pd = cf.pendingDamage[0];
        const victim = pd ? findMinion(ctx.state, pd.minion) : null;
        const ok =
          pd &&
          victim &&
          victim.controller === ctx.seat &&
          victim.id !== bearer.id &&
          (preventOther.kind !== "vampire" || victim.kind === "vampire") &&
          // "…up to 2 NON-AGGRAVATED damage" (Opikun): a gate on OPTIONS,
          // the `noPreventBy` precedent — a card that provably cannot
          // prevent this damage is not offered.
          (!preventOther.nonAggravated || !pd.aggravated);
        if (ok) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:preventOther`,
            kind: "useAbility",
            label: `${spec.name}: burn ${preventOther.blood} blood to prevent ${preventOther.amount} damage to ${victim.name}`,
            source: entry.card.id,
            params: { act: "preventOther", target: victim.id },
          });
        }
      }
      return out;
    };

    const priorUse2 = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      const act = choice.params["act"];
      if (act === "aggravated" && aggro) {
        if (owner.minion) {
          ops.emit({ type: "BloodBurned", minion: owner.minion, amount: aggro.blood });
          ops.setHandStrikesAggravatedFor(owner.minion);
        }
        return;
      }
      if (act === "preventOther" && preventOther) {
        const target = choice.params["target"];
        if (owner.minion && target) {
          ops.emit({ type: "BloodBurned", minion: owner.minion, amount: preventOther.blood });
          ops.preventDamageFor(target, preventOther.amount);
          ops.markUsedThisCombat(entry.card.id);
        }
        return;
      }
      if (!priorUse2) throw new Error(`${spec.name} has no ability`);
      priorUse2(entry, owner, choice, ops);
    };
  }

  // "If <this vampire> is ready during your discard phase, you can <do
  // Y>" (Mora, Luciano) — a phase hook that asks its controller.
  const dpc = perm?.discardPhaseChoice;
  if (dpc) {
    const priorDpc = handler.onDiscardPhase?.bind(handler);
    handler.onDiscardPhase = (entry, owner, turnSeat, ops) => {
      priorDpc?.(entry, owner, turnSeat, ops);
      const controller = entry.controller ?? owner.seat;
      if (turnSeat !== controller) return;
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      if (!bearer || !isReady(bearer)) return;
      // Carlton's question has an answer only when some vampire has
      // diablerized in the window; an empty optional frame asks nothing.
      if (
        dpc.do === "burnSelfBurnDiablerist" &&
        diableristsSince(ops.state, controller).length === 0
      ) {
        return;
      }
      ops.raiseChoice({
        seat: controller,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "discardPhaseChoice",
        // "You CAN" — declining does nothing, which is exactly when an
        // optional frame is right (the library-search lesson: it is
        // wrong when a decline would skip something mandatory).
        optional: true,
      });
    };
    choiceByKey["discardPhaseChoice"] = {
      options: (frame, state, registry) => {
        const out: LegalOption[] = [];
        if (dpc.do === "burnSelfBurnDiablerist") {
          // "…burn Carlton to burn a vampire who has committed diablerie
          // since your last turn" — any vampire, any seat, yours included.
          for (const v of diableristsSince(state, frame.seat)) {
            out.push({
              id: `choice:${spec.name}:${frame.cardId}:discardPhaseChoice:${v.id}`,
              kind: "answerChoice" as const,
              label: `Burn ${spec.name} to burn ${v.name}`,
              params: { victim: v.id },
            });
          }
          return out;
        }
        if (dpc.do === "ashToLibraryBottom") {
          for (const c of getSeat(state, frame.seat).ashHeap ?? []) {
            // "A LIBRARY card in your ash heap" — burnt vampires are in
            // there too since the ledger closeout.
            if (c.crypt) continue;
            out.push({
              id: `choice:${spec.name}:${frame.cardId}:discardPhaseChoice:${c.id}`,
              kind: "answerChoice" as const,
              label: `Put ${c.name} on the bottom of your library`,
              params: { card: c.id },
            });
          }
        } else {
          // "Move an animal retainer FROM a vampire you control TO
          // ANOTHER vampire you control" — one option per (card, new
          // bearer) pair, the choice made in one decision.
          // No "ready" printed (§6.7).
          const mine = getSeat(state, frame.seat).minions.filter((m) => m.kind === "vampire");
          for (const from of mine) {
            for (const p of from.attached) {
              if (dpc.tag && !p.tags.includes(dpc.tag)) continue;
              if (!(registry[p.card.name]?.isRetainer ?? false)) continue;
              for (const to of mine) {
                if (to.id === from.id) continue;
                out.push({
                  id: `choice:${spec.name}:${frame.cardId}:discardPhaseChoice:${p.card.id}:${to.id}`,
                  kind: "answerChoice" as const,
                  label: `Move ${p.card.name} to ${to.name}`,
                  params: { card: p.card.id, to: to.id },
                });
              }
            }
          }
        }
        return out;
      },
      apply: (frame, choice, ops) => {
        if (dpc.do === "burnSelfBurnDiablerist") {
          const victim = choice.params["victim"];
          // Carlton IS the cost, so he burns first; both are re-read,
          // since the frame was raised a moment ago and nothing promises
          // either is still in play.
          const self = bearerOf(ops.state, frame.cardId);
          if (!self || !victim || !findMinion(ops.state, victim)) return;
          ops.burnMinion(self.id);
          ops.burnMinion(victim);
          return;
        }
        const card = choice.params["card"];
        if (!card) return;
        if (dpc.do === "ashToLibraryBottom") {
          // The library is drawn from the FRONT, so "the bottom" is the
          // end — `takeFromAshHeap` would put it in the HAND instead.
          ops.ashHeapToLibraryBottom(frame.seat, card);
        } else if (choice.params["to"]) {
          ops.moveAttachment(card, choice.params["to"]);
        }
      },
    };
  }

  // "As a minion ANNOUNCES an action directed at <this vampire>, flip a
  // coin; if it is tails, the action fails" (Evan Klein). Automatic — the
  // card says "flip", not "you can flip".
  const coin = perm?.coinFlipOnDirected;
  if (coin) {
    const priorAnn = handler.onActionAnnounced?.bind(handler);
    handler.onActionAnnounced = (entry, owner, info, ops) => {
      priorAnn?.(entry, owner, info, ops);
      // "…directed at HIM" is a MINION target, which is narrower than
      // "directed at you": a bleed targets a SEAT and so never qualifies
      // (the Szlachta Bodyguard reading).
      if (owner.minion === null || info.targetMinion !== owner.minion) return;
      // Rolled here, at the moment the card acts — never during
      // enumeration, which is a pure read.
      const tails = ops.randomIndex(2) === 0;
      // Recorded EITHER WAY: the flip happened, and a log that only shows
      // the tails is a log in which a heads is indistinguishable from the
      // card never having fired.
      ops.emit({ type: "CoinFlipped", minion: owner.minion, tails });
      if (tails) ops.failAction();
    };
  }

  // "After playing a master card during your master phase, you can add N
  // blood to a ready <clan> you control" (Nonu Dis).
  const amp = perm?.afterMasterPlayed;
  if (amp) {
    const priorAmpOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorAmpOptions?.(entry, owner, ctx) ?? [])];
      const controller = entry.controller ?? owner.seat;
      if (ctx.window !== "turn.master" || ctx.seat !== controller) return out;
      if (ctx.turnSeat !== controller) return out;
      const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      if (!bearer || !isReady(bearer) || entry.usedThisPhase) return out;
      // "AFTER PLAYING a master card" needs no bookkeeping: the event log
      // is the record of everything ever played (the Week of Nightmares
      // lesson). Only this turn's plays count, so the scan starts at the
      // last TurnBegan.
      const from = ctx.state.eventLog.map((e) => e.type).lastIndexOf("TurnBegan");
      const played = ctx.state.eventLog
        .slice(from < 0 ? 0 : from)
        .some(
          (e) =>
            e.type === "CardPlayed" &&
            e.seat === controller &&
            (ctx.registry[e.name]?.costTypes?.(null) ?? []).includes("master"),
        );
      if (!played) return out;
      for (const m of getSeat(ctx.state, controller).minions) {
        if (!isReady(m) || m.clan !== amp.clan) continue;
        // An option whose whole content is "gain blood" does nothing for
        // a minion at capacity (docs/futile-options-design.md).
        if (!canGainBlood(m)) continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:masterblood:${m.id}`,
          kind: "useAbility",
          label: `${spec.name}: add ${amp.blood} blood to ${m.name}`,
          source: entry.card.id,
          params: { act: "masterBlood", target: m.id },
        });
      }
      return out;
    };
    const priorAmpUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "masterBlood") {
        if (!priorAmpUse) throw new Error(`${spec.name} has no ability`);
        priorAmpUse(entry, owner, choice, ops);
        return;
      }
      const target = choice.params["target"];
      if (target) ops.emit({ type: "BloodGained", minion: target, amount: amp.blood });
      entry.usedThisPhase = true;
    };
  }

  // "During an action <this vampire> performs, you can reveal the top card
  // of your library. If it is a master card, he burns 1 blood; otherwise,
  // he gets +1 stealth" (Gathii).
  const reveal = perm?.revealTopCard;
  if (reveal) {
    const priorRevOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorRevOptions?.(entry, owner, ctx) ?? [])];
      const controller = entry.controller ?? owner.seat;
      if (ctx.seat !== controller || owner.minion === null) return out;
      const af = ctx.action;
      // "an action HE performs" — his own, not any of yours.
      if (!af || af.acting !== owner.minion) return out;
      const bearer = findMinion(ctx.state, owner.minion);
      if (!bearer) return out;
      // ONCE per action. The revealed card STAYS on top of the library,
      // so an unlatched reveal is the same gamble answered over and over
      // — the Shilmulo Tarot lesson: an enumerator in a window that
      // re-offers needs its own latch, and this one consumes nothing
      // observable. Action-scoped, so the next action offers it again.
      if (af.usedInPlayAbilities.includes(entry.card.id)) return out;
      const top = getSeat(ctx.state, controller).library[0];
      // Nothing to reveal, and the gamble cannot be taken. Note the
      // OPTION deliberately does not say what the card is: knowing would
      // make it a choice rather than a gamble, and the top of your own
      // library is not something you may read (p. 14).
      if (!top) return out;
      // He must be able to pay the penalty if it lands.
      if (bearer.blood < reveal.thenBurnBlood) return out;
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:reveal`,
        kind: "useAbility",
        label: `${spec.name}: reveal the top card of your library`,
        source: entry.card.id,
        params: { act: "revealTop" },
      });
      return out;
    };
    const priorRevUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "revealTop") {
        if (!priorRevUse) throw new Error(`${spec.name} has no ability`);
        priorRevUse(entry, owner, choice, ops);
        return;
      }
      const controller = entry.controller ?? owner.seat;
      const top = getSeat(ops.state, controller).library[0];
      const af = ops.action();
      if (!top || !af || owner.minion === null) return;
      ops.markInPlayAbilityUsed(entry.card.id);
      const types = ops.registry[top.name]?.costTypes?.(null) ?? [];
      const hit = types.some((t) => reveal.ifTypes.includes(t));
      // REVEALED, so the card is named to the whole table — unlike a
      // reorder, which names nothing. It stays on top of the library.
      ops.emit({ type: "LibraryTopRevealed", seat: controller, name: top.name });
      if (hit) {
        ops.emit({ type: "BloodBurned", minion: owner.minion, amount: reveal.thenBurnBlood });
      } else {
        ops.emit({
          type: "StealthModified",
          actionId: af.actionId,
          delta: reveal.elseStealth,
          source: spec.name,
        });
      }
    };
  }

  // "Once each action, Paul can remove the top card of your crypt from the
  // game to get +1 intercept or +1 stealth" (Paul Cordwood). Stealth while
  // he acts, intercept while he is the minion attempting the block — each
  // only when it can still change the block (p. 26), which also keeps a
  // crypt card from being thrown away for nothing.
  // docs/tremere-antitribu-design.md §7.3
  const cfsi = perm?.cryptForStealthOrIntercept;
  if (cfsi) {
    const priorCfOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorCfOptions?.(entry, owner, ctx) ?? [])];
      const controller = entry.controller ?? owner.seat;
      if (ctx.seat !== controller || owner.minion === null) return out;
      const af = ctx.action;
      if (!af) return out;
      // ONCE each action, across both answers.
      if (af.usedInPlayAbilities.includes(entry.card.id)) return out;
      // The cost: no crypt, no ability.
      if (getSeat(ctx.state, controller).crypt.length === 0) return out;
      const paul = findMinion(ctx.state, owner.minion);
      if (!paul) return out;
      if (af.acting === paul.id && stealthIsNeeded(ctx, af.actionId)) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:cryptStealth`,
          kind: "useAbility",
          label: `${spec.name}: remove the top card of your crypt from the game for +${cfsi.amount} stealth`,
          source: entry.card.id,
          params: { act: "cryptCost", grant: "stealth" },
        });
      }
      const ba = ctx.blockAttempt;
      if (
        ba?.blocker === paul.id &&
        currentIntercept(ctx.state, af.actionId, paul.id) < currentStealth(ctx.state, af.actionId)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:cryptIntercept`,
          kind: "useAbility",
          label: `${spec.name}: remove the top card of your crypt from the game for +${cfsi.amount} intercept`,
          source: entry.card.id,
          params: { act: "cryptCost", grant: "intercept" },
        });
      }
      return out;
    };
    const priorCfUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "cryptCost") {
        if (!priorCfUse) throw new Error(`${spec.name} has no ability`);
        priorCfUse(entry, owner, choice, ops);
        return;
      }
      const controller = entry.controller ?? owner.seat;
      const af = ops.action();
      if (!af || owner.minion === null) return;
      if (getSeat(ops.state, controller).crypt.length === 0) return;
      ops.markInPlayAbilityUsed(entry.card.id);
      ops.removeTopOfCryptFromGame(controller);
      if (choice.params["grant"] === "intercept") {
        ops.emit({
          type: "InterceptModified",
          actionId: af.actionId,
          minion: owner.minion,
          delta: cfsi.amount,
          source: spec.name,
        });
      } else {
        ops.emit({
          type: "StealthModified",
          actionId: af.actionId,
          delta: cfsi.amount,
          source: spec.name,
        });
      }
    };
  }

  // "Once each turn, if <this vampire> is ready after a successful bleed
  // AGAINST YOU, she can look at the acting minion's controller's hand,
  // then she can discard 1 card at random from it" (Ilonka).
  if (perm?.peekAndRandomDiscard) {
    const priorPeek = handler.onBleedSuccess?.bind(handler);
    handler.onBleedSuccess = (entry, owner, info, ops) => {
      priorPeek?.(entry, owner, info, ops);
      const controller = entry.controller ?? owner.seat;
      // "AGAINST YOU": the bleed's target is her controller, and it was
      // not her controller's own minion doing the bleeding.
      if (info.target !== controller || info.actingSeat === controller) return;
      if (entry.usedThisTurn) return;
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      if (!bearer || !isReady(bearer)) return;
      if (getSeat(ops.state, info.actingSeat).hand.length === 0) return;
      entry.usedThisTurn = true;
      ops.raiseChoice({
        seat: controller,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "peekAndDiscard",
        params: { from: info.actingSeat },
        // "she CAN look … then she CAN discard": declining does nothing,
        // which is when an optional frame is right.
        optional: true,
      });
    };
    choiceByKey["peekAndDiscard"] = {
      options: (frame, state) => {
        const from = frame.params?.["from"];
        if (!from) return [];
        const hand = getSeat(state, from).hand;
        if (hand.length === 0) return [];
        // ONE option, naming no card: the discard is at random, so
        // offering a choice would be a lie about what the card does. The
        // hand itself is the "look", and it reaches only this seat —
        // a ChoiceFrame is addressed to one Methuselah (Revelations).
        return [
          {
            id: `choice:${spec.name}:${frame.cardId}:peekAndDiscard:go`,
            kind: "answerChoice" as const,
            label: `Look at their hand (${hand.map((c) => c.name).join(", ")}), then discard 1 at random`,
            params: { from },
          },
        ];
      },
      apply: (frame, choice, ops) => {
        const from = choice.params["from"];
        if (!from) return;
        const hand = getSeat(ops.state, from).hand;
        if (hand.length === 0) return;
        // Rolled at USE, never at enumeration.
        const card = hand[ops.randomIndex(hand.length)];
        // Replaced: p. 7 does not care why a card left the hand.
        if (card) ops.discardFromHand(from, card.id, true);
      },
    };
  }

  // "If the referendum of a political action called by <this vampire> is
  // canceled or fails, he goes to torpor after resolution" (Cedrick).
  if (perm?.torporOnReferendumLoss) {
    const priorLost = handler.onReferendumLost?.bind(handler);
    handler.onReferendumLost = (entry, owner, info, ops) => {
      priorLost?.(entry, owner, info, ops);
      // "…called by HIM": the calling minion must be the bearer, so a
      // referendum somebody else lost costs him nothing.
      if (owner.minion === null || info.callingMinion !== owner.minion) return;
      // He can have left play during the referendum — a card can burn a
      // minion mid-poll, and a torpor for a vampire who is gone would
      // throw rather than do nothing.
      if (!findMinion(ops.state, owner.minion)) return;
      ops.sendToTorpor(owner.minion);
    };
  }

  // "If <this vampire> is ready during YOUR unlock phase, your prey
  // chooses a ready minion they control; that minion takes N
  // unpreventable damage" (Aemilius).
  const upd = perm?.unlockPhaseDamage;
  if (upd) {
    const priorUpd = handler.onAnyUnlock?.bind(handler);
    handler.onAnyUnlock = (entry, owner, unlockingSeat, ops) => {
      priorUpd?.(entry, owner, unlockingSeat, ops);
      const controller = entry.controller ?? owner.seat;
      // "YOUR unlock phase" — the window is offered on every seat's
      // unlock, which is the 2026-08-02 bug this gate exists for.
      if (unlockingSeat !== controller) return;
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      if (!bearer || !isReady(bearer)) return;
      const prey = preyOf(ops.state, controller);
      if (!getSeat(ops.state, prey).minions.some((m) => isReady(m))) return;
      ops.raiseChoice({
        seat: prey,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "unlockPhaseDamage",
        // "Your prey CHOOSES" — not "can choose". Mandatory, so the
        // decline that an optional frame allows would be wrong.
        optional: false,
      });
    };
    choiceByKey["unlockPhaseDamage"] = {
      options: (frame, state) =>
        getSeat(state, frame.seat)
          .minions.filter((m) => isReady(m))
          .map((m) => ({
            id: `choice:${spec.name}:${frame.cardId}:unlockPhaseDamage:${m.id}`,
            kind: "answerChoice" as const,
            label: `${m.name} takes ${upd.amount} damage`,
            params: { minion: m.id },
          })),
      apply: (frame, choice, ops) => {
        const m = choice.params["minion"];
        // "UNPREVENTABLE" needs no modelling: prevention lives in
        // combat's damage window and there is none here
        // (docs/block-tax-design.md — Daring the Dawn's reading).
        if (m) ops.applyEnvironmentalDamage(m, upd.amount, upd.aggravated ?? false);
      },
    };
  }

  // "If <this vampire> is ready at the start of your discard phase, you
  // get +N discard phase actions" (Sreelekha). p. 37's default is set
  // just before this hook fires, so the bonus adds to it.
  const dpa = perm?.discardPhaseActions;
  if (dpa) {
    const priorDp = handler.onDiscardPhase?.bind(handler);
    handler.onDiscardPhase = (entry, owner, turnSeat, ops) => {
      priorDp?.(entry, owner, turnSeat, ops);
      const controller = entry.controller ?? owner.seat;
      if (turnSeat !== controller) return;
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      // "READY" is the ready REGION — a LOCKED vampire is still ready
      // (p. 16, the cheap-tail reading); torpor is what takes them out.
      if (!bearer || !isReady(bearer)) return;
      ops.addDiscardPhaseActions(dpa);
    };
  }

  // "Once each turn, after resolution of an action performed by <this
  // vampire> during which your prey burned 1 or more pool, you can gain
  // N pool" (Věnceslava).
  const apg = perm?.actionPoolGain;
  if (apg) {
    const priorApg = handler.onActionResolved?.bind(handler);
    handler.onActionResolved = (entry, owner, info, ops) => {
      priorApg?.(entry, owner, info, ops);
      if (owner.minion === null || info.acting !== owner.minion) return;
      if (apg.oncePerTurn && entry.usedThisTurn) return;
      const controller = entry.controller ?? owner.seat;
      if (apg.preyBurnedPool) {
        // "DURING WHICH your prey burned pool" — read off the event log
        // for this action id. The record already exists, so there is
        // nothing to bookkeep (the Week of Nightmares lesson).
        const prey = preyOf(ops.state, controller);
        const start = ops.state.eventLog.findIndex(
          (e) => e.type === "ActionAnnounced" && e.actionId === info.actionId,
        );
        if (start < 0) return;
        const burned = ops.state.eventLog
          .slice(start)
          .some((e) => e.type === "PoolBurned" && e.seat === prey && e.amount >= 1);
        if (!burned) return;
      }
      ops.emit({ type: "PoolGained", seat: controller, amount: apg.amount });
      if (apg.oncePerTurn) entry.usedThisTurn = true;
    };
  }

  // "After <this vampire> successfully bleeds, you get +N hand size until
  // your next discard phase" (Fotini).
  const bleedHand = perm?.bleedSuccessHandSize;
  if (bleedHand) {
    const priorBh = handler.onBleedSuccess?.bind(handler);
    handler.onBleedSuccess = (entry, owner, info, ops) => {
      priorBh?.(entry, owner, info, ops);
      if (owner.minion === null || info.actingMinion !== owner.minion) return;
      if (info.amount < 1) return;
      const controller = entry.controller ?? owner.seat;
      if (bleedHand.preyOnly && info.target !== preyOf(ops.state, controller)) return;
      ops.addHandSizeBonus({
        seat: controller,
        amount: bleedHand.amount,
        scope: "turn",
        cardName: spec.name,
        cardId: entry.card.id,
        until: "discardPhase",
      });
    };
  }

  // "After <this vampire> successfully bleeds your prey, he can gain N
  // blood" (Gostoso) — automatic, for the reason the spec records.
  const bleedBlood = perm?.bleedSuccessBlood;
  if (bleedBlood) {
    const priorBleed = handler.onBleedSuccess?.bind(handler);
    handler.onBleedSuccess = (entry, owner, info, ops) => {
      priorBleed?.(entry, owner, info, ops);
      if (owner.minion === null || info.actingMinion !== owner.minion) return;
      if (info.amount < 1) return;
      // "YOUR prey" is the card's controller's prey, which is not always
      // the bearer's — the Tier of Souls reading of p. 16.
      const controller = entry.controller ?? owner.seat;
      if (bleedBlood.preyOnly && info.target !== preyOf(ops.state, controller)) return;
      ops.emit({ type: "BloodGained", minion: owner.minion, amount: bleedBlood.amount });
    };
  }

  // "<This vampire> can DISCARD a card requiring <Discipline> to get
  // <bonus>" — seven crypt cards, one clause (docs/crypt-wave-4.md §1).
  const sale = perm?.discardFor;
  if (sale) {
    const priorSaleOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorSaleOptions?.(entry, owner, ctx) ?? [])];
      const controller = entry.controller ?? owner.seat;
      const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      if (!bearer || ctx.seat !== controller) return out;
      if (sale.oncePerTurn && entry.usedThisTurn) return out;
      if (sale.oncePerCombat && ctx.combat?.usedThisCombat.includes(entry.card.id)) return out;

      // Which minion the bonus lands on, and whether the window is open.
      // Each arm answers both, because for two of them the recipient is
      // not the bearer.
      const af = ctx.action;
      const cf = ctx.combat;
      const targets: Array<{ id: MinionId; name: string; extra: string }> = [];
      let open = false;
      switch (sale.when) {
        case "polling":
          open = ctx.window === "referendum.polling" && ctx.referendum !== null;
          break;
        case "bleedAction":
          // "During a bleed action, <bearer> can discard … to get +1
          // BLEED" — the bonus is the bearer's own, so the bearer has to
          // be the one bleeding. Checking only "is this a bleed" offered
          // it on a stablemate's bleed, where the discard bought nothing:
          // `modifyBleed` is action-scoped, so it would have raised
          // ANOTHER vampire's bleed. Owner-reported, 2026-09-06.
          open = af !== null && af.actionKind === "bleed" && af.acting === bearer.id;
          break;
        case "anyAction":
          open = af !== null;
          break;
        case "beforeRange":
          open =
            ctx.window === "combat.beforeRange" &&
            cf !== null &&
            (cf.acting === bearer.id || cf.opposing === bearer.id);
          break;
        case "chooseStrike":
          open =
            ctx.window === "combat.chooseStrike" &&
            cf !== null &&
            (cf.acting === bearer.id || cf.opposing === bearer.id);
          break;
        case "ownMinionCombat": {
          // "If <bearer> is READY during a combat involving a minion you
          // control" — the bearer need not be in the fight, so the
          // recipient is enumerated rather than assumed. A LOCKED minion
          // is still ready (p. 16, the cheap-tail reading); torpor is
          // what takes them out.
          if (ctx.window !== "combat.beforeRange" || !cf || !isReady(bearer)) break;
          for (const id of [cf.acting, cf.opposing]) {
            const m = findMinion(ctx.state, id);
            if (m && m.controller === controller) {
              targets.push({ id: m.id, name: m.name, extra: `:${m.id}` });
            }
          }
          open = targets.length > 0;
          break;
        }
      }
      if (!open) return out;

      // Which bonuses are actually usable. Stealth and intercept are
      // offered ONLY WHEN NEEDED (p. 26) and from opposite ends of the
      // block, so each is gated separately; the rest always apply.
      const grants: Array<{ key: string; label: string }> = [];
      if (sale.grant === "interceptOrStealth") {
        if (af && bearer.id === af.acting && stealthIsNeeded(ctx, af.actionId)) {
          grants.push({ key: "stealth", label: `+${sale.amount} stealth` });
        }
        if (
          af &&
          ctx.blockAttempt?.blocker === bearer.id &&
          currentIntercept(ctx.state, af.actionId, bearer.id) < currentStealth(ctx.state, af.actionId)
        ) {
          grants.push({ key: "intercept", label: `+${sale.amount} intercept` });
        }
      } else if (targets.length > 0) {
        for (const t of targets) {
          grants.push({ key: `${sale.grant}${t.extra}`, label: `1 maneuver to ${t.name}` });
        }
      } else {
        const label =
          sale.grant === "dodge" ? "strike: dodge" : `+${sale.amount} ${saleGrantNoun(sale.grant)}`;
        grants.push({ key: sale.grant, label });
      }
      if (grants.length === 0) return out;

      // Which cards can pay. A RANDOM discard is one option with no card
      // named — the player is not choosing, and offering them the choice
      // would be a lie about what the card does.
      const hand = getSeat(ctx.state, controller).hand;
      const payers: Array<{ id: string; label: string }> = [];
      if (sale.fromAshHeap !== undefined) {
        // Paid from the ASH HEAP, not the hand — the same trade with a
        // different currency. The player does not pick which cards go,
        // any more than Phaibun picks which card is discarded.
        const heap = getSeat(ctx.state, controller).ashHeap ?? [];
        if (heap.length >= sale.fromAshHeap) {
          payers.push({ id: "ashheap", label: `${sale.fromAshHeap} cards from your ash heap` });
        }
      } else if (sale.random) {
        if (hand.length > 0) payers.push({ id: "random", label: "a card at random" });
      } else {
        for (const c of hand) {
          const h = ctx.registry[c.name];
          if (sale.requiresDiscipline) {
            // "A card REQUIRING Animalism" is a property of the CARD, not
            // of a mode being chosen — and this card is being discarded,
            // never played, so there is no chosen mode to read. The
            // central query falls back to the FIRST mode when asked for
            // none, so the union is taken explicitly: a card whose
            // superior alone requires the Discipline still qualifies.
            const req = new Set([
              ...(h?.requiresDisciplines?.(null) ?? []),
              ...(h?.requiresDisciplines?.("basic") ?? []),
              ...(h?.requiresDisciplines?.("superior") ?? []),
            ]);
            if (!req.has(sale.requiresDiscipline)) continue;
          }
          if (sale.cardTypes) {
            const types = h?.costTypes?.(null) ?? [];
            if (!types.some((t) => sale.cardTypes!.includes(t))) continue;
          }
          payers.push({ id: c.id, label: c.name });
        }
      }

      for (const p of payers) {
        for (const g of grants) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:discardFor:${g.key}:${p.id}`,
            kind: "useAbility",
            label: `${spec.name}: discard ${p.label} for ${g.label}`,
            source: entry.card.id,
            params: { act: "discardFor", grant: g.key, card: p.id },
          });
        }
      }
      return out;
    };

    const priorSaleUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "discardFor") {
        if (!priorSaleUse) throw new Error(`${spec.name} has no ability`);
        priorSaleUse(entry, owner, choice, ops);
        return;
      }
      const controller = entry.controller ?? owner.seat;
      const named = choice.params["card"]!;
      if (named === "ashheap") {
        // REMOVED from the game, not discarded: p. 16 gives such a card
        // no zone at all, so `CardLeftZone` with nowhere to go IS the
        // removal, and nothing can retrieve it.
        const heap = [...(getSeat(ops.state, controller).ashHeap ?? [])];
        for (const c of heap.slice(0, sale.fromAshHeap ?? 0)) {
          ops.emit({
            type: "CardLeftZone",
            seat: controller,
            cardId: c.id,
            name: c.name,
            zone: "ashHeap",
          });
        }
      } else {
        const hand = getSeat(ops.state, controller).hand;
        // The random discard is rolled HERE, at use, not at enumeration —
        // an option list is a pure read, and rolling in it would consume
        // the RNG every time the engine asked what was legal.
        const card =
          named === "random" ? hand[ops.randomIndex(hand.length)] : hand.find((c) => c.id === named);
        if (!card) return;
        // Replaced: p. 7 does not care why a card left the hand, and a
        // cost is still a removal (the unlock-tolls reading).
        ops.discardFromHand(controller, card.id, true);
      }

      const [grant, targetId] = (choice.params["grant"] ?? "").split(":");
      const af = ops.action();
      switch (grant) {
        case "votes":
          // "<They> can discard a card … to get +1 vote" — the vampire's
          // own, cast with its group. docs/vampire-votes-design.md §3
          if (owner.minion === null) throw new Error(`${spec.name}: no vampire to vote`);
          ops.grantVotes({ minion: owner.minion }, sale.amount);
          break;
        case "bleed":
          if (af) {
            ops.emit({
              type: "BleedAmountModified",
              actionId: af.actionId,
              delta: sale.amount,
              source: spec.name,
              // An ability of a card in play, not an action MODIFIER
              // card — the Club Illusion reading of p. 20.
              limited: false,
            });
          }
          break;
        case "stealth":
          if (af) {
            ops.emit({
              type: "StealthModified",
              actionId: af.actionId,
              delta: sale.amount,
              source: spec.name,
            });
          }
          break;
        case "intercept":
          if (af && owner.minion) {
            ops.emit({
              type: "InterceptModified",
              actionId: af.actionId,
              minion: owner.minion,
              delta: sale.amount,
              source: spec.name,
            });
          }
          break;
        case "combatStrength":
          ops.addCombatStrengthTo(owner.minion, sale.amount);
          break;
        case "dodge":
          if (owner.minion) ops.grantStrikeToMinion(owner.minion, { kind: "dodge" });
          break;
        case "maneuverToCombatant":
          if (targetId) ops.grantManeuverCreditTo(targetId);
          break;
      }
      if (sale.oncePerTurn) entry.usedThisTurn = true;
      if (sale.oncePerCombat) ops.markUsedThisCombat(entry.card.id);
    };
  }

  // "During an action, <this vampire> can burn N blood to give an ally or
  // younger vampire you control +M stealth" (Abderrahim). The recipient
  // is the ACTING minion, so the p. 26 gate is the ordinary one.
  const sg = perm?.stealthGrant;
  if (sg) {
    const priorSgOptions = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out: LegalOption[] = [...(priorSgOptions?.(entry, owner, ctx) ?? [])];
      const controller = entry.controller ?? owner.seat;
      const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      const af = ctx.action;
      if (!bearer || ctx.seat !== controller || !af) return out;
      if (bearer.blood < sg.blood) return out;
      const actor = findMinion(ctx.state, af.acting);
      if (!actor || actor.controller !== controller) return out;
      // "An ally OR younger vampire" is a UNION of two groups — the
      // reading recorded in docs/opposing-statics-design.md, where the
      // intersection would make the clause nearly inert (an ally has no
      // capacity to be younger *than*).
      // `self` is the bearer's OWN action (Father Juan), never a
      // stablemate's: the −1 bleed lands on whoever is acting.
      const eligible =
        (sg.who.self === true && actor.id === bearer.id) ||
        (sg.who.allies === true && actor.kind === "ally") ||
        (sg.who.younger === true &&
          actor.kind === "vampire" &&
          capacityOf(actor) < capacityOf(bearer));
      if (!eligible) return out;
      if (sg.actionKinds && !sg.actionKinds.includes(af.actionKind)) return out;
      // No latch: the blood burn limits it, and p. 26 stops it once the
      // stealth is no longer needed.
      if (!stealthIsNeeded(ctx, af.actionId)) return out;
      const bleedNote = sg.bleed !== undefined ? ` and ${sg.bleed} bleed` : "";
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:stealthGrant:${actor.id}`,
        kind: "useAbility",
        label: `${spec.name}: burn ${sg.blood} blood for +${sg.amount} stealth${bleedNote} on ${actor.name}`,
        source: entry.card.id,
        params: { act: "stealthGrant" },
      });
      return out;
    };

    const priorSgUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "stealthGrant") {
        if (!priorSgUse) throw new Error(`${spec.name} has no ability`);
        priorSgUse(entry, owner, choice, ops);
        return;
      }
      const af = ops.action();
      if (!af || owner.minion === null) return;
      ops.emit({ type: "BloodBurned", minion: owner.minion, amount: sg.blood });
      // `modifyStealth` is ACTION-scoped: "the acting minion gets +N
      // stealth", played by somebody else, is the same primitive — only
      // the question of who may grant it moved
      // (docs/other-vampire-modifiers-design.md).
      ops.emit({
        type: "StealthModified",
        actionId: af.actionId,
        delta: sg.amount,
        source: spec.name,
      });
      // "…to get −1 bleed and +1 stealth" (Father Juan): an ability of a
      // card in play, not an action modifier card, so not limited (p. 20).
      if (sg.bleed !== undefined) {
        ops.emit({
          type: "BleedAmountModified",
          actionId: af.actionId,
          delta: sg.bleed,
          source: spec.name,
          limited: false,
        });
      }
    };
  }

  if (!edge && !afterRef) return;

  const priorOptions = handler.abilityOptions?.bind(handler);
  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
    const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
    if (!bearer || ctx.seat !== (entry.controller ?? owner.seat)) return out;

    // "During your turn, you can burn the Edge to unlock <them>" (Kalinda);
    // "During your DISCARD PHASE, …" (Emily Carson) narrows it to one
    // window. No latch is needed: using it unlocks her, and a ready
    // vampire is not offered it again.
    if (
      edge &&
      bearer.locked &&
      ctx.state.edge === ctx.seat &&
      ctx.turnSeat === ctx.seat &&
      (edge !== "discardPhase" || ctx.window === "turn.discard")
    ) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:edgeUnlock`,
        kind: "useAbility",
        label: `${spec.name}: burn the Edge to unlock ${bearer.name}`,
        source: entry.card.id,
        params: { act: "edgeUnlock" },
      });
    }

    // "You can unlock <them> after a referendum called by them PASSES."
    // The window opens on a fail too since wave 110, so "passes" is
    // tested here (docs/referendum-outcomes-design.md §4.4).
    if (afterRef && ctx.window === "referendum.afterResolution" && bearer.locked) {
      const rf = ctx.referendum;
      if (rf && rf.passed === true && rf.callingMinion === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:refUnlock`,
          kind: "useAbility",
          label: `${spec.name}: unlock ${bearer.name}`,
          source: entry.card.id,
          params: { act: "refUnlock" },
        });
      }
    }
    return out;
  };

  const priorUse = handler.useAbility?.bind(handler);
  handler.useAbility = (entry, owner, choice, ops) => {
    const act = choice.params["act"];
    if (act === "edgeUnlock") {
      ops.emit({ type: "EdgeBurned", seat: owner.seat });
      if (owner.minion) ops.emit({ type: "MinionUnlocked", minion: owner.minion });
      return;
    }
    if (act === "refUnlock") {
      if (owner.minion) ops.emit({ type: "MinionUnlocked", minion: owner.minion });
      return;
    }
    if (!priorUse) throw new Error(`${spec.name} has no ability`);
    priorUse(entry, owner, choice, ops);
  };
}

/**
 * Report what each `playCard` option COSTS (docs/richer-options-design.md).
 *
 * Every enumerator already priced the play — that is how it decided the
 * card was affordable — and then dropped the number, so the UI could not
 * put a price on the button and an agent could not weigh one play against
 * another. Both would otherwise have to re-derive it, and the AI's
 * version would be a second, drifting model of `cards.ts`.
 *
 * Done ONCE here rather than at the forty `makeOption` call sites: those
 * are forty chances to forget, and a cost that appears on some cards and
 * not others is worse than none. The live cost is used, not the printed
 * one — a play-cost modifier in force now is the one that applies
 * (docs/play-cost-design.md).
 */
function addOptionCost(spec: CardSpec, handler: CardHandler): void {
  const inner = handler.options?.bind(handler);
  if (!inner) return;
  handler.options = (card, ctx) =>
    inner(card, ctx).map((o) => {
      if (o.kind !== "playCard" || o.cost !== undefined) return o;
      const minion = o.minion === null ? null : findMinion(ctx.state, o.minion);
      // A spec with no modes prices off the card alone; `modeOf` throws
      // on one, so it is asked only when there is a mode to find.
      const mode = spec.modes.length > 0 ? modeOf(spec, o.mode, o.params["variant"]) : undefined;
      const target = o.params["target"] ?? null;
      const cost = costOf(spec, ctx, minion, mode, target);
      return { ...o, cost };
    });
}

/**
 * What an EQUIPMENT card's own text lets its bearer do (§§2–4).
 *
 * Composed onto whatever `compileEquipment` already built for
 * `spec.weapon`, the way `addAllyAbilities` composes: a card can be both
 * a weapon and something else, and assigning over `abilityOptions` is how
 * the `choiceByKey` family of bugs starts.
 */
function addEquipmentAbilities(spec: CardSpec, handler: CardHandler): void {
  const eq = spec.permanent?.equipmentAbilities;
  if (!eq) return;

  const priorOptions = handler.abilityOptions?.bind(handler);
  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
    if (owner.minion === null || ctx.seat !== (entry.controller ?? owner.seat)) return out;
    const bearer = findMinion(ctx.state, owner.minion);
    if (!bearer) return out;

    // "The bearer with superior Auspex can burn 1 blood DURING AN ACTION
    // to get an additional +1 intercept" — offered only while the bearer
    // is the minion attempting the block and their intercept still falls
    // short, which is p. 26's only-when-needed rule and also the reason
    // the card needs no printed use limit (§2).
    const ifb = eq.interceptForBlood;
    if (ifb && ctx.action && ctx.blockAttempt) {
      const have = disciplinesOf(bearer)[ifb.requiresDiscipline];
      const levelOk = ifb.level === "superior" ? have === "superior" : have !== undefined;
      if (
        levelOk &&
        bearer.blood >= ifb.blood &&
        ctx.blockAttempt.blocker === bearer.id &&
        currentIntercept(ctx.state, ctx.action.actionId, bearer.id) <
          currentStealth(ctx.state, ctx.action.actionId)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:intercept`,
          kind: "useAbility",
          label: `${spec.name}: burn ${ifb.blood} blood for +${ifb.amount} intercept`,
          source: entry.card.id,
          params: { do: "intercept" },
        });
      }
    }

    // "…burn 1 blood and this card AS THEY ANNOUNCE AN ACTION to make
    // that action unblockable by vampires" (§3).
    const au = eq.announceUnblockable;
    if (au && ctx.window === "action.announce" && ctx.action) {
      // "THIS VAMPIRE" / "the VAMPIRE with this card" (Flaming Candle,
      // Concoction of Vitality): an ally carrying it cannot use it.
      if (
        bearer.kind === "vampire" &&
        ctx.action.acting === bearer.id &&
        bearer.blood >= au.blood &&
        (!au.counter || (entry.counters ?? 0) >= 1)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:unblockable`,
          kind: "useAbility",
          label: au.counter
            ? `${spec.name}: burn a counter — unblockable`
            : au.blood > 0
              ? `${spec.name}: burn ${au.blood} blood and this card — unblockable by ${au.who}`
              : `${spec.name}: burn this card — unblockable by ${au.who}` +
                (au.barsDisciplineCards ? `; ${bearer.name} cannot play Discipline cards this action` : ""),
          source: entry.card.id,
          params: { do: "unblockable" },
        });
      }
    }

    // "…may BURN IT to get +2 intercept for the current action" (§2). The
    // same p. 26 gate as `interceptForBlood` — the bearer must be the one
    // attempting the block and still short — but no discipline test and
    // no repeat, because the price is the card.
    const bfi = eq.burnForIntercept;
    if (bfi !== undefined && ctx.action && ctx.blockAttempt) {
      if (
        ctx.blockAttempt.blocker === bearer.id &&
        currentIntercept(ctx.state, ctx.action.actionId, bearer.id) <
          currentStealth(ctx.state, ctx.action.actionId)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:burnintercept`,
          kind: "useAbility",
          label: `${spec.name}: burn it for +${bfi} intercept`,
          source: entry.card.id,
          params: { do: "burnintercept" },
        });
      }
    }

    // "…may burn this card to PREVENT 2 POINTS OF DAMAGE in combat" (§1).
    // Offered against the damage actually pending on the bearer, which is
    // also both rulings: prevention is applied to what is being resolved
    // and nothing carries over [RTR 20041202] [ANK 20200318].
    if (eq.burnToPrevent !== undefined && ctx.window === "combat.damageResolution") {
      const cf = ctx.combat;
      const pd = cf?.pendingDamage[0];
      if (cf && pd && pd.minion === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:burnprevent`,
          kind: "useAbility",
          label: `${spec.name}: burn it to prevent ${eq.burnToPrevent} damage`,
          source: entry.card.id,
          params: { do: "burnprevent" },
        });
      }
    }

    // "…or to GAIN 2 BLOOD (ignore excess blood)" (§1). The card prints no
    // window, so it is offered wherever its controller has an impulse; the
    // only gate is the futile-option one — a vampire at capacity gains
    // nothing, which is what "ignore excess" says happens.
    if (
      eq.burnForBlood !== undefined &&
      bearer.kind === "vampire" &&
      canGainBlood(bearer)
    ) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:burnblood`,
        kind: "useAbility",
        label: `${spec.name}: burn it to gain ${eq.burnForBlood} blood`,
        source: entry.card.id,
        params: { do: "burnblood" },
      });
    }

    // "…can burn this card DURING YOUR MASTER PHASE to lock any vampire"
    // (§2). "Any" is the whole table, your own vampires included — and an
    // already-locked one is not a legal target, since locking it does
    // nothing the second sentence could then hang on.
    const btl = eq.burnToLockVampire;
    if (btl && ctx.window === "turn.master" && ctx.seat === ctx.turnSeat) {
      for (const s of ctx.state.seats) {
        if (s.ousted) continue;
        for (const m of s.minions) {
          if (m.kind !== "vampire" || m.locked || m.inTorpor) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:lockvamp:${m.id}`,
            kind: "useAbility",
            label: `${spec.name}: burn it to lock ${m.name}`,
            source: entry.card.id,
            params: { do: "lockvamp", target: m.id },
          });
        }
      }
    }

    // "…to gain 1 level of ANY ONE DISCIPLINE until your next unlock
    // phase. The vampire cannot choose a Discipline he or she already has
    // at the superior level" (§3). One option per Discipline in the pool,
    // read through `disciplinesOf` so a granted superior disqualifies
    // itself the same way a printed one does.
    const bfd = eq.burnForDiscipline;
    if (bfd && bearer.kind === "vampire") {
      const have = disciplinesOf(bearer);
      for (const d of DISCIPLINES) {
        if (have[d] === "superior") continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:disc:${d}`,
          kind: "useAbility",
          label: `${spec.name}: burn it for +${bfd.levels} level of ${d}`,
          source: entry.card.id,
          params: { do: "disc", disc: d },
        });
      }
    }

    // "After resolving a SUCCESSFUL action, this minion may lock the
    // Helicopter to unlock" (§2). `action.afterResolution` is the window
    // that means "successful"; the bearer must be the actor and must
    // actually be locked, or the option buys nothing.
    if (
      eq.lockToUnlockAfterSuccess &&
      ctx.window === "action.afterResolution" &&
      !entry.locked &&
      bearer.locked &&
      ctx.action?.acting === bearer.id
    ) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:unlockme`,
        kind: "useAbility",
        label: `${spec.name}: lock it to unlock ${bearer.name}`,
        source: entry.card.id,
        params: { do: "unlockme" },
      });
    }

    // "If the anarch with this card is READY, he or she can burn N blood
    // to cause an action DIRECTED AT HIM OR HER to fail" (§3).
    const bba = eq.burnBloodToFailAction;
    if (bba && ctx.action && isReady(bearer) && bearer.blood >= bba.blood) {
      const af = ctx.action;
      const aimed = af.targetMinion ? findMinion(ctx.state, af.targetMinion) : null;
      // *"Cannot be used while a block is being attempted, or has already
      // been successful"* [ANK 20260316] [LSJ 20041022] — state A, which
      // is the same gate the ally form already reads.
      const sectOk = bba.requiresSect === undefined || bearer.sect === bba.requiresSect;
      if (sectOk && aimed?.id === bearer.id && af.step === "A" && !ctx.blockAttempt) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:failaction`,
          kind: "useAbility",
          label: `${spec.name}: burn ${bba.blood} blood to make this action fail`,
          source: entry.card.id,
          params: { do: "failaction" },
        });
      }
    }

    // "They can burn this card before range is determined to end combat."
    if (eq.burnToEndCombat && ctx.window === "combat.beforeRange" && ctx.combat) {
      const cf = ctx.combat;
      if (cf.acting === bearer.id || cf.opposing === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:endcombat`,
          kind: "useAbility",
          label: `${spec.name}: burn it to end combat`,
          source: entry.card.id,
          params: { do: "endcombat" },
        });
      }
    }

    // "Bearer may burn Leather Jacket to prevent ALL the damage from the
    // OPPOSING MINION'S strike" — the item being resolved must be the
    // bearer's and come from the other combatant, and with nothing to
    // prevent it is not offered [LSJ 20001114]. docs/equip-unlocks-design.md §3
    if (eq.burnToPreventStrike && ctx.window === "combat.damageResolution" && ctx.combat) {
      const cf = ctx.combat;
      const pd = cf.pendingDamage[0];
      const opponent = cf.acting === bearer.id ? cf.opposing : cf.acting;
      if (
        pd &&
        pd.minion === bearer.id &&
        pd.source === opponent &&
        pd.amount > 0 &&
        !pd.unpreventable
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:burnpreventstrike`,
          kind: "useAbility",
          label: `${spec.name}: burn it to prevent all ${pd.amount} damage`,
          source: entry.card.id,
          params: { do: "burnpreventstrike" },
        });
      }
    }

    // "The bearer can burn this equipment before range is determined in a
    // round of combat" — the bearer's own combat, any round (§4).
    const ban = eq.burnToBanDisciplines;
    if (ban && ctx.window === "combat.beforeRange" && ctx.combat) {
      const cf = ctx.combat;
      if (cf.acting === bearer.id || cf.opposing === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:ban`,
          kind: "useAbility",
          label: `${spec.name}: burn it to bar the opposing minion's ${ban.disciplines.join("/")} cards this combat`,
          source: entry.card.id,
          params: { do: "ban" },
        });
      }
    }
    return out;
  };

  const priorUse = handler.useAbility?.bind(handler);
  handler.useAbility = (entry, owner, choice, ops) => {
    const act = choice.params["do"];
    if (act === "intercept" && eq.interceptForBlood && owner.minion) {
      const af = ops.action();
      if (!af) return;
      ops.emit({
        type: "BloodBurned",
        minion: owner.minion,
        amount: eq.interceptForBlood.blood,
      });
      ops.emit({
        type: "InterceptModified",
        actionId: af.actionId,
        minion: owner.minion,
        delta: eq.interceptForBlood.amount,
        source: spec.name,
      });
      return;
    }
    if (act === "burnintercept" && eq.burnForIntercept !== undefined && owner.minion) {
      const af = ops.action();
      if (!af) return;
      // Burn first: the card is the price, and a price paid after the
      // benefit is a price a later effect can dodge.
      ops.burnPermanent(entry.card.id);
      ops.emit({
        type: "InterceptModified",
        actionId: af.actionId,
        minion: owner.minion,
        delta: eq.burnForIntercept,
        source: spec.name,
      });
      return;
    }
    // The four burn-the-card arms (§§1–3). Every one of them burns FIRST:
    // the card is the price, and a price paid after the benefit is a price
    // a later effect can dodge.
    if (act === "burnprevent" && eq.burnToPrevent !== undefined && owner.minion) {
      ops.burnPermanent(entry.card.id);
      ops.preventDamageFor(owner.minion, eq.burnToPrevent);
      return;
    }
    if (act === "burnblood" && eq.burnForBlood !== undefined && owner.minion) {
      ops.burnPermanent(entry.card.id);
      ops.emit({ type: "BloodGained", minion: owner.minion, amount: eq.burnForBlood });
      return;
    }
    if (act === "lockvamp" && eq.burnToLockVampire) {
      const target = choice.params["target"];
      if (!target) throw new Error(`${spec.name}: no lock target`);
      ops.burnPermanent(entry.card.id);
      ops.emit({ type: "MinionLocked", minion: target });
      if (eq.burnToLockVampire.skipNextUnlock) {
        const m = findMinion(ops.state, target);
        if (m) m.skipNextUnlock = true;
      }
      return;
    }
    if (act === "disc" && eq.burnForDiscipline && owner.minion) {
      const disc = choice.params["disc"];
      if (!disc) throw new Error(`${spec.name}: no Discipline chosen`);
      ops.burnPermanent(entry.card.id);
      const m = findMinion(ops.state, owner.minion);
      if (m) m.disciplineBoostUntilUnlock = disc;
      return;
    }
    if (act === "unlockme" && eq.lockToUnlockAfterSuccess && owner.minion) {
      ops.lockPermanent(entry.card.id);
      ops.emit({ type: "MinionUnlocked", minion: owner.minion });
      return;
    }
    if (act === "failaction" && eq.burnBloodToFailAction && owner.minion) {
      ops.emit({
        type: "BloodBurned",
        minion: owner.minion,
        amount: eq.burnBloodToFailAction.blood,
      });
      ops.failAction();
      return;
    }
    if (act === "unblockable" && eq.announceUnblockable && owner.minion) {
      if (eq.announceUnblockable.blood > 0) {
        ops.emit({
          type: "BloodBurned",
          minion: owner.minion,
          amount: eq.announceUnblockable.blood,
        });
      }
      if (eq.announceUnblockable.counter) {
        ops.addCounters(entry.card.id, -1);
        if ((entry.counters ?? 0) <= 0) ops.burnPermanent(entry.card.id);
      } else ops.burnPermanent(entry.card.id);
      ops.restrictBlocking(eq.announceUnblockable.who);
      // "…this vampire cannot play cards requiring Disciplines until the
      // action is complete" — on the frame, read by `canPlayMode`.
      const afBar = ops.action();
      if (eq.announceUnblockable.barsDisciplineCards && afBar) {
        afBar.disciplineCardsBarred = [...(afBar.disciplineCardsBarred ?? []), owner.minion];
      }
      return;
    }
    if (act === "endcombat" && eq.burnToEndCombat) {
      ops.burnPermanent(entry.card.id);
      ops.endCombatFromOutside();
      return;
    }
    if (act === "burnpreventstrike" && eq.burnToPreventStrike && owner.minion) {
      const cf = [...ops.state.frames].reverse().find((f) => f.kind === "combat");
      const pd = cf?.kind === "combat" ? cf.pendingDamage[0] : undefined;
      ops.burnPermanent(entry.card.id);
      if (pd && pd.minion === owner.minion) ops.preventDamageFor(owner.minion, pd.amount);
      return;
    }
    if (act === "ban" && eq.burnToBanDisciplines && owner.minion) {
      const cf = [...ops.state.frames].reverse().find((f) => f.kind === "combat");
      if (cf?.kind !== "combat") return;
      const opponent = cf.acting === owner.minion ? cf.opposing : cf.acting;
      ops.burnPermanent(entry.card.id);
      ops.banDisciplineCardsThisCombat(opponent, eq.burnToBanDisciplines.disciplines);
      // "…and if the opposing minion is a werewolf, they get -2 strength
      // until the end of combat." The tag Double Deuce carries.
      const opp = findMinion(ops.state, opponent);
      if (opp && minionHasTag(opp, "werewolf")) {
        ops.addCombatStrengthTo(opponent, eq.burnToBanDisciplines.werewolfStrength);
      }
      return;
    }
    priorUse?.(entry, owner, choice, ops);
  };
}

/**
 * "The next time this vampire is about to successfully bleed the same
 * Methuselah, burn this card and this vampire gets +N bleed" (Spying
 * Mission, §6). Mandatory, so it fires from the hook with nothing asked —
 * the Rebel precedent.
 */
function addDeclinedBleedBonus(spec: CardSpec, handler: CardHandler): void {
  const d = spec.permanent?.declinedBleedBonus;
  if (!d) return;
  const prior = handler.onBlocksDeclined?.bind(handler);
  handler.onBlocksDeclined = (entry, owner, info, ops) => {
    prior?.(entry, owner, info, ops);
    if (info.actionKind !== "bleed") return;
    if (owner.minion === null || info.acting !== owner.minion) return;
    if (d.sameSeat && entry.againstSeat !== undefined && info.target !== entry.againstSeat) {
      return;
    }
    if (d.burnSelf !== false) ops.burnPermanent(entry.card.id);
    ops.emit({
      type: "BleedAmountModified",
      actionId: info.actionId,
      delta: d.amount,
      source: spec.name,
      // NOT "(limited)": by now this is an ability of a card in play, and
      // p. 20's one-limited-bonus rule is about action modifier CARDS —
      // the Club Illusion precedent (§6).
      limited: false,
    });
  };
}

/**
 * "During your unlock phase, the employer burns N blood, or this retainer
 * is burned" (Robert Carter, docs/retainer-upkeep-design.md §3) and "burn
 * 1 pool or burn this equipment" (Eye of Hazimel). One rule, whatever the
 * card type: it is a question about the card in play
 * (docs/equipment-rush-design.md §3). A real question only while the price
 * can be paid; otherwise the card is simply burned, because a frame with
 * one answer is a frame nobody should be asked. The last pool may pay it,
 * which ousts the seat (p. 9, p. 44; owner ruling 2026-12-05, replacing
 * the Spectral Servitor "pool to spare" reading of §4).
 */
/**
 * "During your master phase, the vampire with this location gains 1 blood"
 * (Palatial Estate). Automatic text, so a hook rather than an option; on
 * the CONTROLLER's master phase only, and never past capacity (p. 6).
 * docs/malkavian-design.md §7
 */
function addMasterPhaseBearerBlood(spec: CardSpec, handler: CardHandler): void {
  if (spec.permanent?.statics.masterPhaseBearerBlood === undefined) return;
  const prior = handler.onMasterPhase?.bind(handler);
  handler.onMasterPhase = (entry, owner, turnSeat, ops) => {
    prior?.(entry, owner, turnSeat, ops);
    const n = entry.statics.masterPhaseBearerBlood ?? 0;
    if (n <= 0 || owner.minion === null || turnSeat !== (entry.controller ?? owner.seat)) return;
    const m = findMinion(ops.state, owner.minion);
    if (!m || m.kind !== "vampire") return;
    const gain = Math.min(n, capacityOf(m) - m.blood);
    if (gain > 0) ops.emit({ type: "BloodGained", minion: m.id, amount: gain });
  };
}

function addUnlockUpkeep(spec: CardSpec, handler: CardHandler): void {
  const up = spec.permanent?.unlockUpkeep;
  if (!up) return;
  const blood = up.blood ?? 0;
  const pool = up.pool ?? 0;
  const canPay = (state: GameState, seat: SeatId, bearer: MinionState | null): boolean =>
    (blood === 0 || (bearer !== null && bearer.blood >= blood)) &&
    getSeat(state, seat).pool >= pool;
  const price = [blood > 0 ? `${blood} blood` : "", pool > 0 ? `${pool} pool` : ""]
    .filter((s) => s !== "")
    .join(" and ");
  const priorUnlock = handler.onAnyUnlock?.bind(handler);
  handler.onAnyUnlock = (entry, owner, unlockingSeat, ops) => {
    priorUnlock?.(entry, owner, unlockingSeat, ops);
    const controller = entry.controller ?? owner.seat;
    if (unlockingSeat !== controller) return;
    const m = owner.minion ? findMinion(ops.state, owner.minion) ?? null : null;
    if (!canPay(ops.state, controller, m)) {
      ops.burnPermanent(entry.card.id);
      return;
    }
    ops.raiseChoice({
      seat: controller,
      cardName: spec.name,
      cardId: entry.card.id,
      key: "upkeep",
    });
  };
  const priorOptions = handler.choiceOptions?.bind(handler);
  handler.choiceOptions = (frame, state, registry) => {
    if (frame.key !== "upkeep") return priorOptions?.(frame, state, registry) ?? [];
    return [
      {
        id: `choice:${spec.name}:${frame.cardId}:upkeep:pay`,
        kind: "answerChoice" as const,
        label: `${spec.name}: burn ${price} to keep it`,
        params: { pay: "yes" },
      },
      {
        id: `choice:${spec.name}:${frame.cardId}:upkeep:burn`,
        kind: "answerChoice" as const,
        label: `${spec.name}: let it burn`,
        params: { pay: "no" },
      },
    ];
  };
  const priorApply = handler.applyChoice?.bind(handler);
  handler.applyChoice = (frame, choice, ops) => {
    if (frame.key !== "upkeep") {
      priorApply?.(frame, choice, ops);
      return;
    }
    const bearer = bearerOf(ops.state, frame.cardId ?? "") ?? null;
    if (choice.params["pay"] === "yes" && canPay(ops.state, frame.seat, bearer)) {
      if (blood > 0 && bearer) ops.emit({ type: "BloodBurned", minion: bearer.id, amount: blood });
      if (pool > 0) ops.emit({ type: "PoolBurned", seat: frame.seat, amount: pool });
      return;
    }
    if (frame.cardId) ops.burnPermanent(frame.cardId);
  };
}

/**
 * "If the bearer is ready during your unlock phase, this weapon inflicts 3
 * unpreventable damage on a ready minion you control" (Talbot's Chainsaw).
 * Mandatory, and the bearer is a legal choice (§4); weapon damage that the
 * bearer does not inflict and that is not environmental [LSJ 20090304-1],
 * which outside combat is damage with no source and no prevention window.
 * One ready minion is still asked — the frame names whom it hits.
 * docs/equipment-rush-design.md §3
 */
function addUnlockDamageOwnMinion(spec: CardSpec, handler: CardHandler): void {
  const hit = spec.permanent?.statics.unlockDamageOwnMinion;
  if (!hit) return;
  const victims = (state: GameState, seat: SeatId): MinionState[] =>
    getSeat(state, seat).minions.filter((m) => isReady(m));
  const priorUnlock = handler.onAnyUnlock?.bind(handler);
  handler.onAnyUnlock = (entry, owner, unlockingSeat, ops) => {
    priorUnlock?.(entry, owner, unlockingSeat, ops);
    const controller = entry.controller ?? owner.seat;
    if (unlockingSeat !== controller) return;
    const bearer = owner.minion ? findMinion(ops.state, owner.minion) : null;
    if (!bearer || !isReady(bearer)) return;
    if (victims(ops.state, controller).length === 0) return;
    ops.raiseChoice({
      seat: controller,
      cardName: spec.name,
      cardId: entry.card.id,
      key: "unlockDamage",
    });
  };
  const priorOptions = handler.choiceOptions?.bind(handler);
  handler.choiceOptions = (frame, state, registry) => {
    if (frame.key !== "unlockDamage") return priorOptions?.(frame, state, registry) ?? [];
    return victims(state, frame.seat).map((m) => ({
      id: `choice:${spec.name}:${frame.cardId}:unlockDamage:${m.id}`,
      kind: "answerChoice" as const,
      label: `${spec.name}: ${hit.amount} unpreventable damage to ${m.name}`,
      params: { minion: m.id },
    }));
  };
  const priorApply = handler.applyChoice?.bind(handler);
  handler.applyChoice = (frame, choice, ops) => {
    if (frame.key !== "unlockDamage") {
      priorApply?.(frame, choice, ops);
      return;
    }
    const m = choice.params["minion"];
    if (m) ops.applyEnvironmentalDamage(m, hit.amount, false);
  };
}

/**
 * What a RETAINER's card text gives its employer once it is in play
 * (docs/retainer-wave-design.md). Grafted, never assigned over, for the
 * reason `addLocationAbilities` records.
 */
function addRetainerAbilities(spec: CardSpec, handler: CardHandler): void {
  const ra = spec.permanent?.retainerAbilities;
  if (!ra) return;

  // "If the vampire with this retainer is IN TORPOR, he or she gains N
  // blood at the beginning of his or her minion phase" (§2). Automatic —
  // "gains", not "you can" — and gated on the EMPLOYER's phase, which is
  // what "his or her minion phase" names.
  const tb = ra.torporBloodAtMinionPhase;
  if (tb !== undefined) {
    handler.onMinionPhase = (entry, owner, turnSeat, ops) => {
      if (turnSeat !== (entry.controller ?? owner.seat)) return;
      const m = owner.minion ? findMinion(ops.state, owner.minion) : null;
      if (!m || !m.inTorpor || !canGainBlood(m)) return;
      ops.emit({ type: "BloodGained", minion: m.id, amount: tb });
    };
  }

  // "During your minion phase, you may look at ONE CARD PICKED AT RANDOM
  // from your prey's hand" (§4). Once a phase, and only while the prey
  // actually holds a card — a look at an empty hand is the futile option.
  if (ra.peekPreyRandomCard) {
    const priorAbility = handler.abilityOptions?.bind(handler);
    handler.abilityOptions = (entry, owner, ctx) => {
      const out = [...(priorAbility?.(entry, owner, ctx) ?? [])];
      const controller = entry.controller ?? owner.seat;
      if (ctx.seat !== controller || ctx.turnSeat !== controller) return out;
      if (ctx.window !== "turn.minion" || entry.usedThisPhase) return out;
      if (getSeat(ctx.state, preyOf(ctx.state, controller)).hand.length === 0) return out;
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:peek`,
        kind: "useAbility",
        label: `${spec.name}: look at a random card in your prey's hand`,
        source: entry.card.id,
        params: { act: "retainerPeek" },
      });
      return out;
    };
    const priorUse = handler.useAbility?.bind(handler);
    handler.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["act"] !== "retainerPeek") {
        priorUse?.(entry, owner, choice, ops);
        return;
      }
      const controller = entry.controller ?? owner.seat;
      const hand = getSeat(ops.state, preyOf(ops.state, controller)).hand;
      if (hand.length === 0) return;
      // Through the seeded generator, never Math.random: a replay must
      // see the same card (docs/retainer-upkeep-design.md §4).
      const card = hand[ops.randomIndex(hand.length)];
      if (!card) return;
      entry.usedThisPhase = true;
      ops.emit({ type: "CardsRevealed", to: controller, cards: [card.id] });
    };
  }

  // "If the action to employ this retainer is successful, unlock this
  // vampire" — at one of two moments, and the basic's delay is a real
  // drawback rather than flavour (§3).
  if (ra.unlockEmployer) {
    // WHEN is a mode static, since that is the only difference between
    // Feral Hound's two modes and mode statics merge into the entry (§3).
    handler.onEnterPlay = (entry, owner, ops) => {
      if (!owner.minion) return;
      if (entry.statics.unlockEmployerAt === "afterResolution") {
        ops.registerUnlockOnSuccess(owner.minion);
      } else {
        entry.chosen = owner.minion; // remembered for the discard phase
      }
    };
    handler.onDiscardPhase = (entry, owner, seat, ops) => {
      if (entry.statics.unlockEmployerAt !== "discardPhase") return;
      if (seat !== (entry.controller ?? owner.seat)) return;
      const m = entry.chosen ? findMinion(ops.state, entry.chosen) : null;
      // "unlock this vampire" — no "ready"; torpor does not stop an unlock
      // (§6.7).
      if (!m || !m.locked) return;
      delete entry.chosen;
      ops.emit({ type: "MinionUnlocked", minion: m.id });
    };
  }

  const priorOptions = handler.abilityOptions?.bind(handler);
  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
    if (owner.minion === null || ctx.seat !== (entry.controller ?? owner.seat)) return out;
    const bearer = findMinion(ctx.state, owner.minion);
    if (!bearer) return out;
    const life = entry.life ?? 0;

    // "If this vampire is BLOCKED, burn N life from this retainer BEFORE
    // BLOCK RESOLUTION to lock the blocking minion and continue the
    // action as if unblocked" (§2).
    if (ra.breakBlock && life >= ra.breakBlock.life) {
      const af = ctx.action;
      const ba = ctx.blockAttempt;
      if (af && ba && af.acting === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:breakblock`,
          kind: "useAbility",
          label: `${spec.name}: burn ${ra.breakBlock.life} life — lock the blocker and continue`,
          source: entry.card.id,
          params: { act: "breakBlock" },
        });
      }
    }

    // "You can lock this retainer to give the employer +N intercept."
    if (ra.lockForIntercept && !entry.locked && ctx.action) {
      const af = ctx.action;
      const ba = ctx.blockAttempt;
      // Intercept is worth something only while this minion is the one
      // attempting the block (p. 26's only-when-needed, from the other
      // side).
      if (ba && ba.blocker === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:intercept`,
          kind: "useAbility",
          label: `${spec.name}: lock for +${ra.lockForIntercept} intercept`,
          source: entry.card.id,
          params: { act: "retainerIntercept", action: af.actionId },
        });
      }
    }

    // "Vampire with this retainer may burn X blood to get +X intercept
    // for the current action" (Corpse Minion, §1). One point at a time,
    // repeatable — the card is never spent, so nothing latches. Offered
    // on the same terms as `lockForIntercept`: only while this minion is
    // the one attempting the block (p. 26, from the blocker's side).
    if (ra.burnBloodForIntercept && ctx.action) {
      const af = ctx.action;
      const ba = ctx.blockAttempt;
      if (ba && ba.blocker === bearer.id && bearer.blood >= 1) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:bloodintercept`,
          kind: "useAbility",
          label: `${spec.name}: burn 1 blood for +1 intercept`,
          source: entry.card.id,
          params: { act: "retainerBloodIntercept", action: af.actionId },
        });
      }
    }

    // "The employer may lock this retainer to get +N stealth for the
    // current action" (Malajit, §2). The mirror of `lockForIntercept`,
    // and gated the same way p. 26 gates every stealth card: only when
    // stealth is actually needed.
    if (ra.lockForStealth && !entry.locked && ctx.action) {
      const af = ctx.action;
      const ba = ctx.blockAttempt;
      // A block attempt must be underway and winning: the same gate
      // `modifyStealth` applies to every stealth card, which is p. 26's
      // only-when-needed rule and the first of the three gates in
      // CLAUDE.md that make an option vanish.
      const needed =
        af.acting === bearer.id &&
        !!ba &&
        currentIntercept(ctx.state, af.actionId, ba.blocker) >=
          currentStealth(ctx.state, af.actionId);
      if (needed) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:stealth`,
          kind: "useAbility",
          label: `${spec.name}: lock for +${ra.lockForStealth.amount} stealth`,
          source: entry.card.id,
          params: { act: "retainerStealth", action: af.actionId },
        });
      }
    }

    // "The employer can burn N blood to SET THE RANGE for the round,
    // before range is determined, during the first round" (Omael Kuman,
    // §3).
    if (ra.burnBloodToSetRange && ctx.window === "combat.beforeRange") {
      const cf = ctx.combat;
      if (cf && cf.round === 1 && bearer.blood >= ra.burnBloodToSetRange.blood) {
        for (const range of ["close", "long"] as const) {
          if (cf.range === range) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:range:${range}`,
            kind: "useAbility",
            label: `${spec.name}: burn ${ra.burnBloodToSetRange.blood} blood — set the range to ${range}`,
            source: entry.card.id,
            params: { act: "retainerSetRange", range },
          });
        }
      }
    }

    // "When this vampire is BLOCKED, they may burn this retainer and
    // unlock instead of entering combat" (Ghoul Escort). The first window
    // of the combat the block produced, to the acting side only.
    //
    // "Cannot be used if blocked when LEAVING TORPOR, as no combat would
    // happen" [ANK 20181122-1] — a blocked leave-torpor never pushes a
    // combat at all, so this option cannot arise there.
    if (ra.burnToAvoidCombat && ctx.window === "combat.beforeRange") {
      const cf = ctx.combat;
      if (cf?.fromBlock && cf.round === 1 && cf.acting === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:escort`,
          kind: "useAbility",
          label: `${spec.name}: burn it — unlock instead of entering combat`,
          source: entry.card.id,
          params: { act: "retainerEscort" },
        });
      }
    }

    // "The employer can lock this retainer to prevent N damage in combat."
    if (ra.lockToPrevent && !entry.locked && ctx.window === "combat.damageResolution") {
      const cf = ctx.combat;
      const pd = cf?.pendingDamage[0];
      if (pd && pd.minion === bearer.id) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:prevent`,
          kind: "useAbility",
          label: `${spec.name}: lock to prevent ${ra.lockToPrevent} damage`,
          source: entry.card.id,
          params: { act: "retainerPrevent" },
        });
      }
    }

    // "The minion with this retainer may prevent N damage EACH COMBAT"
    // (Resplendent Protector). No lock and no burn — the latch is the
    // per-combat one, which is what "each combat" means.
    if (ra.preventPerCombat && ctx.window === "combat.damageResolution") {
      const cf = ctx.combat;
      const pd = cf?.pendingDamage[0];
      if (
        cf &&
        pd &&
        pd.minion === bearer.id &&
        // "…prevent 1 NON-AGGRAVATED damage each combat" (Nephren-Ka).
        !(ra.preventNonAggOnly && pd.aggravated) &&
        !cf.usedThisCombat.includes(entry.card.id)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:preventcombat`,
          kind: "useAbility",
          label: `${spec.name}: prevent ${ra.preventPerCombat} damage (once each combat)`,
          source: entry.card.id,
          params: { act: "retainerPreventCombat" },
        });
      }
    }

    // "You can burn this retainer to have an action directed at A MINION
    // YOU CONTROL fail" — narrower than "directed at you": a bleed is
    // directed at a SEAT and does not qualify (§5).
    if (ra.burnToFailAction) {
      const af = ctx.action;
      const aimed = af?.targetMinion ? findMinion(ctx.state, af.targetMinion) : null;
      if (af && aimed && aimed.controller === ctx.seat) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:failaction`,
          kind: "useAbility",
          label: `${spec.name}: burn it to make this action fail`,
          source: entry.card.id,
          params: { act: "retainerFailAction" },
        });
      }
    }

    // "Burn this retainer to reduce the cost of <a card> they play."
    if (ra.burnForDiscount && ctx.window === "turn.minion" && ctx.seat === ctx.turnSeat) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:discount`,
        kind: "useAbility",
        label: `${spec.name}: burn it for a ${-ra.burnForDiscount.amount} cost reduction`,
        source: entry.card.id,
        params: { act: "retainerDiscount" },
      });
    }
    return out;
  };

  const priorUse = handler.useAbility?.bind(handler);
  handler.useAbility = (entry, owner, choice, ops) => {
    const act = choice.params["act"];
    const me = owner.minion;
    switch (act) {
      case "breakBlock":
        ops.burnRetainerLife(entry.card.id, ra.breakBlock!.life);
        // p. 49: Mirror Walk "explicitly locks the blocking minion" where
        // Change of Target does not — this card locks. "Continue the
        // action as if unblocked" is what a FAILED attempt already does.
        {
          const ba = ops.state.frames.find((f) => f.kind === "blockAttempt");
          if (ba?.kind === "blockAttempt") {
            ops.emit({ type: "MinionLocked", minion: ba.blocker });
          }
        }
        ops.failBlockAttempt();
        return;
      case "retainerIntercept": {
        const af = ops.action();
        const ba = ops.state.frames.find((f) => f.kind === "blockAttempt");
        if (!af || ba?.kind !== "blockAttempt") return;
        ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
        ops.emit({
          type: "InterceptModified",
          actionId: af.actionId,
          minion: ba.blocker,
          delta: ra.lockForIntercept!,
          source: spec.name,
        });
        return;
      }
      case "retainerBloodIntercept": {
        const af = ops.action();
        const ba = ops.state.frames.find((f) => f.kind === "blockAttempt");
        if (!af || ba?.kind !== "blockAttempt" || !me) return;
        ops.emit({ type: "BloodBurned", minion: me, amount: 1 });
        ops.emit({
          type: "InterceptModified",
          actionId: af.actionId,
          minion: ba.blocker,
          delta: 1,
          source: spec.name,
        });
        return;
      }
      case "retainerStealth": {
        const af = ops.action();
        if (!af) return;
        ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
        ops.emit({
          type: "StealthModified",
          actionId: af.actionId,
          delta: ra.lockForStealth!.amount,
          source: spec.name,
        });
        return;
      }
      case "retainerSetRange": {
        if (!me) return;
        ops.emit({ type: "BloodBurned", minion: me, amount: ra.burnBloodToSetRange!.blood });
        ops.setCombatRange(choice.params["range"] === "long" ? "long" : "close");
        return;
      }
      case "retainerEscort": {
        // Burn FIRST, then cancel: the retainer is the price, and the
        // cancel drops the frame the ability was offered in.
        ops.burnPermanent(entry.card.id);
        if (me) ops.emit({ type: "MinionUnlocked", minion: me });
        ops.cancelCombat("actionBlocked");
        return;
      }
      case "retainerPrevent":
        if (!me) return;
        ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
        ops.preventDamageFor(me, ra.lockToPrevent!);
        return;
      case "retainerPreventCombat":
        if (!me) return;
        // Spent by the per-combat latch, not by locking or burning: the
        // retainer is still there and still fighting.
        ops.markUsedThisCombat(entry.card.id);
        ops.preventDamageFor(me, ra.preventPerCombat!);
        return;
      case "retainerFailAction":
        ops.burnPermanent(entry.card.id);
        ops.failAction();
        return;
      case "retainerDiscount":
        ops.burnPermanent(entry.card.id);
        ops.addSeatPlayCostMod(entry.controller ?? owner.seat, ra.burnForDiscount!.mod);
        return;
      default:
        priorUse?.(entry, owner, choice, ops);
    }
  };
}

/**
 * What an ALLY's own card text gives it once it is a minion in play
 * (docs/vozhd-allies-design.md §2 and §4). Every clause hangs off the
 * ally's SELF-ATTACHED entry, which is why the permanent machinery
 * reaches it at all.
 *
 * Grafted rather than assigned over, for the reason `addLocationAbilities`
 * records: several clauses want the same two hooks.
 */
/**
 * "Stealth is only offered when NEEDED" (p. 26): there must be a live
 * block attempt whose blocker's intercept has caught up with the action's
 * stealth. Shared by `permanent.lockGrant`'s locations and by an ally's
 * own `lockForStealth`, so the two cannot drift on the rule.
 */
function stealthIsNeeded(ctx: PlayContext, actionId: string): boolean {
  const ba = ctx.blockAttempt;
  if (!ba) return false;
  return currentIntercept(ctx.state, actionId, ba.blocker) >= currentStealth(ctx.state, actionId);
}

/**
 * What happens when an ally LEAVES, and what it pays to stay
 * (docs/plain-allies-design.md §5). Three clauses, one hook each:
 *
 *  - `burnBounty` — "if a vampire controlled by another Methuselah burns
 *    this ally in combat or as an action, he or she gains N blood"
 *    (Young Bloods). The burner is DERIVED from the live frame rather
 *    than plumbed through every burn path: the other combatant if this
 *    ally is in a combat, otherwise the acting minion of an action aimed
 *    at it. "In combat or as an action" is the card naming exactly those
 *    two frames, so a burn from anywhere else (an event, an upkeep) pays
 *    nothing — which is what the sentence says.
 *  - `shuffleIntoLibraryOnBurn` — "if this ally is burned, shuffle him
 *    into his owner's library" (Amam). Fired from `onLeaveReady`, which
 *    runs BEFORE `burnMinion` walks the attachments, so the entry is
 *    already gone by the time the burn would have sent it to the ash heap.
 *  - `unlockBurnLife` — "during your unlock phase, this ally burns 1
 *    life" (Gregory Winter).
 */
function addAllyBurnRules(spec: CardSpec, handler: CardHandler): void {
  const a = spec.ally;
  const upkeep = [spec.permanent?.statics, ...spec.modes.map((m) => m.statics)].find(
    (s) => s?.unlockBurnLife !== undefined,
  )?.unlockBurnLife;
  const phaseUnlock = [spec.permanent?.statics, ...spec.modes.map((m) => m.statics)].some(
    (s) => s?.unlockAtMinionPhase,
  );
  if (
    !a?.burnBounty &&
    !a?.shuffleIntoLibraryOnBurn &&
    !a?.opposingBurnedGainLife &&
    !phaseUnlock &&
    upkeep === undefined
  ) {
    return;
  }

  if (a?.burnBounty || a?.shuffleIntoLibraryOnBurn) {
    const prior = handler.onLeaveReady?.bind(handler);
    handler.onLeaveReady = (entry, owner, info, ops) => {
      prior?.(entry, owner, info, ops);
      if (info.minion !== owner.minion || info.how !== "burned") return;
      if (a.burnBounty) {
        const burner = burnerOf(ops.state, info.minion);
        if (burner && burner.kind === "vampire" && burner.controller !== owner.seat) {
          ops.emit({ type: "BloodGained", minion: burner.id, amount: a.burnBounty.blood });
        }
      }
      if (a.shuffleIntoLibraryOnBurn) ops.shuffleIntoLibrary(entry.card.id);
    };
  }

  if (a?.opposingBurnedGainLife) {
    const gain = a.opposingBurnedGainLife;
    const prior = handler.onLeaveReady?.bind(handler);
    handler.onLeaveReady = (entry, owner, info, ops) => {
      prior?.(entry, owner, info, ops);
      if (info.how !== "burned" || owner.minion === null || info.minion === owner.minion) return;
      const cf = ops.state.frames.find((f) => f.kind === "combat");
      if (cf?.kind !== "combat") return;
      const mine = cf.acting === owner.minion ? cf.opposing : cf.acting;
      if (mine !== info.minion) return;
      const me = findMinion(ops.state, owner.minion);
      // "…CAN gain 1 life": optional, but a gain that is already capped at
      // starting life has no downside, and an option list nobody would
      // ever decline is what `docs/futile-options-design.md` is about.
      if (me && canGainBlood(me)) ops.emit({ type: "BloodGained", minion: me.id, amount: gain });
    };
  }

  // "During your minion phase, <this ally> can unlock" (Tutu). Fired on
  // the minion phase OPENING — the hook wave 43 had to build — and only
  // in its own controller's phase, which is what "your" names.
  if (
    [spec.permanent?.statics, ...spec.modes.map((m) => m.statics)].some(
      (s) => s?.unlockAtMinionPhase,
    )
  ) {
    const priorPhase = handler.onMinionPhase?.bind(handler);
    handler.onMinionPhase = (entry, owner, turnSeat, ops) => {
      priorPhase?.(entry, owner, turnSeat, ops);
      if (turnSeat !== (entry.controller ?? owner.seat) || owner.minion === null) return;
      const me = findMinion(ops.state, owner.minion);
      if (me?.locked) ops.emit({ type: "MinionUnlocked", minion: me.id });
    };
  }

  if (upkeep !== undefined) {
    const prior = handler.onControllerUnlock?.bind(handler);
    handler.onControllerUnlock = (entry, owner, ops) => {
      prior?.(entry, owner, ops);
      const n = entry.statics.unlockBurnLife;
      if (n === undefined || owner.minion === null) return;
      const me = findMinion(ops.state, owner.minion);
      if (me) ops.emit({ type: "BloodBurned", minion: me.id, amount: Math.min(n, me.blood) });
    };
  }
}

/**
 * Who just burned `victim`, for `ally.burnBounty`. Derived from the live
 * frames — "in combat or as an action" names exactly two — and total: a
 * burn from anywhere else has no burner and returns null.
 */
function burnerOf(state: GameState, victim: MinionId): MinionState | null {
  const cf = state.frames.find((f) => f.kind === "combat");
  if (cf?.kind === "combat" && (cf.acting === victim || cf.opposing === victim)) {
    return findMinion(state, cf.acting === victim ? cf.opposing : cf.acting);
  }
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  // `targetMinion`, not `target`: `target` is the SEAT an action is
  // directed at, so this compared a seat with a minion and no action ever
  // paid Young Bloods' bounty until 0.11.94 (docs/tremere-antitribu-design.md §6.6).
  if (af?.kind === "action" && af.targetMinion === victim) return findMinion(state, af.acting);
  return null;
}

function addAllyAbilities(spec: CardSpec, handler: CardHandler): void {
  const strike = spec.ally?.strike;
  const ab = spec.permanent?.allyAbilities;
  // Some ally abilities are carried as STATICS rather than in the
  // `allyAbilities` block, because they differ by MODE and mode statics
  // already merge into the entry (the Feral Hound shape). Without them in
  // this guard the block returns early and those cards are silently
  // inert — the failure this project keeps finding.
  const statics = [spec.permanent?.statics, ...spec.modes.map((m) => m.statics)];
  const usesStatics = statics.some(
    (s) =>
      s?.bleedFromCopy ??
      s?.bleedFromClanBlood ??
      s?.preventForCopy ??
      s?.pressForLife ??
      s?.burnLifeForBleed,
  );
  if (!strike && !ab && !usesStatics) return;

  // "Cancel a strike card as it is played" acts inside another card's
  // as-played period, which p. 7 otherwise reserves for cancels and
  // wakes — so the handler opts in, the Meditative Grove shape.
  if (ab?.cancelOpposingStrikeCard) handler.abilityInAsPlayed = true;

  const priorOptions = handler.abilityOptions?.bind(handler);
  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = [...(priorOptions?.(entry, owner, ctx) ?? [])];
    if (owner.minion === null) return out;
    const me = findMinion(ctx.state, owner.minion);
    if (!me) return out;
    const cf = ctx.combat;
    const side =
      cf && cf.acting === me.id
        ? ("acting" as const)
        : cf && cf.opposing === me.id
          ? ("opposing" as const)
          : null;

    // "It can strike: 3R damage" — the ally's own attack. Deliberately
    // NOT gated on `cf.restrict[side].equipment`: a body is not equipment.
    if (strike && cf && side && ctx.window === "combat.chooseStrike" && !cf.handStrikesOnly) {
      const chooser = cf.strikes.acting === null ? "acting" : "opposing";
      const committed = cf.committedStrike[side];
      if (
        chooser === side &&
        cf.strikes[side] === null &&
        (committed === null || committed === entry.card.id)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:strike`,
          kind: "useAbility",
          label: `${spec.name}: strike (${strike.damage}${strike.ranged ? "R" : ""}${
            strike.aggravated ? " aggravated" : ""
          })`,
          source: entry.card.id,
          params: { do: "strike" },
        });
      }
    }
    // --- "another copy of this ally you control" (§3). The record already
    //     exists: a minion knows its own name, so this is a lookup.
    const st = entry.statics;
    if (st.bleedFromCopy && ctx.action?.actionKind === "bleed" && ctx.seat === owner.seat) {
      const bfc = st.bleedFromCopy;
      // The bleed amount belongs to the acting minion, so this ally must
      // be the one bleeding.
      if (ctx.action.acting === me.id) {
        for (const copy of otherCopies(ctx.state, me)) {
          const payable =
            bfc.cost === "lockCopy" ? !copy.locked && isReady(copy) : copy.blood >= 1;
          if (!payable) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:copybleed:${copy.id}`,
            kind: "useAbility",
            label:
              bfc.cost === "lockCopy"
                ? `${spec.name}: lock another copy for +${bfc.amount} bleed`
                : `${spec.name}: burn 1 life from another copy for +${bfc.amount} bleed`,
            source: entry.card.id,
            params: { do: "copybleed", target: copy.id },
          });
        }
      }
    }
    // "Once each turn, she may burn 1 life to get +1 bleed for the current
    // action" (Succubus) — only during HER bleed and before Action
    // Resolution [ANK 20231124]; once during each player's turn
    // [ANK 20180719-4], latched on the entry when TAKEN.
    if (
      st.burnLifeForBleed &&
      ctx.action?.actionKind === "bleed" &&
      ctx.action.acting === me.id &&
      ctx.action.resolvedSuccess === undefined &&
      !ctx.combat &&
      ctx.seat === owner.seat &&
      !entry.usedThisTurn &&
      me.blood >= st.burnLifeForBleed.life
    ) {
      const b = st.burnLifeForBleed;
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:lifebleed`,
        kind: "useAbility",
        label: `${spec.name}: burn ${b.life} life for +${b.amount} bleed`,
        source: entry.card.id,
        params: { do: "lifebleed" },
      });
    }
    if (st.bleedFromClanBlood && ctx.action?.actionKind === "bleed" && ctx.seat === owner.seat) {
      const b = st.bleedFromClanBlood;
      if (ctx.action.acting === me.id) {
        for (const v of getSeat(ctx.state, owner.seat).minions) {
          if (v.kind !== "vampire" || v.clan !== b.clan || v.blood < b.blood) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:clanbleed:${v.id}`,
            kind: "useAbility",
            label: `${spec.name}: ${v.name} burns ${b.blood} blood for +${b.amount} bleed`,
            source: entry.card.id,
            params: { do: "clanbleed", target: v.id },
          });
        }
      }
    }
    // "Burn N life to prevent M damage to ANOTHER COPY of this ally you
    // control in combat" — the preventer is a bystander, not the victim.
    if (st.preventForCopy && ctx.window === "combat.damageResolution" && ctx.seat === owner.seat) {
      const p = st.preventForCopy;
      const cf = ctx.combat;
      const pending = cf?.pendingDamage[0];
      if (cf && pending && me.blood >= p.life && !pending.unpreventable) {
        const victim = findMinion(ctx.state, pending.minion);
        if (victim && victim.id !== me.id && otherCopies(ctx.state, me).some((c) => c.id === victim.id)) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:copyprevent`,
            kind: "useAbility",
            label: `${spec.name}: burn ${p.life} life to prevent ${p.amount} damage to ${victim.name}`,
            source: entry.card.id,
            params: { do: "copyprevent", target: victim.id },
          });
        }
      }
    }

    if (!ab) return out;

    if (ctx.seat === owner.seat && cf && side && ctx.window === "combat.damageResolution") {
      const pd = cf.pendingDamage[0];
      const mine = pd && pd.minion === me.id;
      // "Prevent 1 damage each round of combat" — War Ghoul's ability.
      if (ab?.preventPerRound && mine && !cf.usedThisRound.includes(entry.card.id)) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:prevent`,
          kind: "useAbility",
          label: `${spec.name}: prevent ${ab?.preventPerRound} damage (once per round)`,
          source: entry.card.id,
          params: { do: "prevent" },
        });
      }
      // "Once each COMBAT, discard a card requiring Protean to prevent 2."
      const byDiscard = ab?.preventByDiscard;
      if (byDiscard && mine && !cf.usedThisCombat.includes(entry.card.id)) {
        for (const c of getSeat(ctx.state, owner.seat).hand) {
          const h = ctx.registry?.[c.name];
          const req = h?.requiresDisciplines?.(null) ?? [];
          if (!req.some((d) => byDiscard.requiresDiscipline.includes(d))) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:preventdiscard:${c.id}`,
            kind: "useAbility",
            label: `${spec.name}: discard ${c.name} to prevent ${byDiscard.amount} damage`,
            source: entry.card.id,
            params: { do: "preventdiscard", card: c.id },
          });
        }
      }
    }

    // "During your unlock phase, …" — the controller's OWN, which the
    // 2026-08-02 bug taught has to read `turnSeat`, not just `seat`.
    if (ctx.window === "turn.unlock" && ctx.seat === owner.seat && ctx.turnSeat === owner.seat) {
      const gain = ab?.unlockDiscardForLife;
      if (gain && !entry.usedThisPhase) {
        for (const c of getSeat(ctx.state, owner.seat).hand) {
          const types = ctx.registry?.[c.name]?.costTypes?.(null) ?? [];
          if (!types.some((t) => gain.cardTypes.includes(t))) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:life:${c.id}`,
            kind: "useAbility",
            label: `${spec.name}: discard ${c.name} for ${gain.life} life`,
            source: entry.card.id,
            params: { do: "life", card: c.id },
          });
        }
      }
      const siphon = ab?.unlockSiphon;
      if (siphon && !entry.usedThisPhase) {
        // "…not to exceed its starting life": an ally's `capacity` field
        // holds exactly that (p. 11's "a reference, not a cap").
        const room = siphon.capped ? capacityOf(me) - me.blood : Infinity;
        for (const donor of getSeat(ctx.state, owner.seat).minions) {
          if (donor.kind !== "vampire" || donor.clan !== siphon.clan) continue;
          const most = Math.min(donor.blood, room);
          // "ANY amount" — one option per amount, the paymentSplits shape.
          for (let x = 1; x <= most; x++) {
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:siphon:${donor.id}:${x}`,
              kind: "useAbility",
              label: `${spec.name}: take ${x} blood from ${donor.name}`,
              source: entry.card.id,
              params: { do: "siphon", target: donor.id, x: String(x) },
            });
          }
        }
      }
    }

    // "During any OTHER Methuselah's minion phase, a <clan> you control
    // can burn 1 blood to unlock this ally."
    //
    // `turn.minion` is the TURN SEAT's own window — nobody else is asked
    // in it — so the moments another Methuselah actually gets an impulse
    // inside that phase are the action windows. That is also when the
    // ability is worth anything: it exists to unlock the ally in time to
    // block. docs/vozhd-allies-design.md §4
    const foreign = ab?.foreignPhaseUnlock;
    const turn = ctx.state.frames.find((f) => f.kind === "turn");
    const inForeignMinionPhase =
      turn?.kind === "turn" && turn.phase === "minion" && ctx.turnSeat !== owner.seat;
    if (
      foreign &&
      inForeignMinionPhase &&
      (ctx.window === "action.announce" || ctx.window === "action.effects") &&
      ctx.seat === owner.seat &&
      me.locked
    ) {
      for (const payer of getSeat(ctx.state, owner.seat).minions) {
        if (payer.kind !== "vampire" || payer.clan !== foreign.clan) continue;
        if (!isReady(payer) || payer.blood < foreign.blood) continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:unlock:${payer.id}`,
          kind: "useAbility",
          label: `${spec.name}: ${payer.name} burns ${foreign.blood} blood to unlock it`,
          source: entry.card.id,
          params: { do: "unlock", target: payer.id },
        });
      }
    }

    // "Lock to add 1 life to an ally you control who has fewer life than
    // its STARTING LIFE" — which is `capacityOf` for an ally (p. 11).
    const heal = ab?.lockToHealAlly;
    if (heal && ctx.seat === owner.seat && !me.locked && !ctx.combat) {
      for (const t of getSeat(ctx.state, owner.seat).minions) {
        if (t.kind !== "ally" || !isReady(t) || !canGainBlood(t)) continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:heal:${t.id}`,
          kind: "useAbility",
          label: `${spec.name}: lock to add ${heal.life} life to ${t.name}`,
          source: entry.card.id,
          params: { do: "heal", target: t.id },
        });
      }
    }

    // "Burn 1 life to give a minion you control 1 press." One
    // implementation, two places it can be DECLARED: `allyAbilities` is
    // card-level (Underbridge Stray), per-mode statics belong to one mode
    // (Rotting Behemoth's superior). Writing it twice is how
    // `modifyVotes`/`restrictVotes` drifted.
    const press = entry.statics.pressForLife ?? ab?.burnLifeForPress;
    if (
      press &&
      ctx.seat === owner.seat &&
      cf &&
      me.blood >= press.life &&
      // "During the FIRST ROUND of each combat" (Rotting Behemoth
      // superior) — Underbridge Stray's has no such limit.
      (!press.firstRoundOnly || cf.round === 1)
    ) {
      for (const t of [cf.acting, cf.opposing]) {
        const target = findMinion(ctx.state, t);
        if (!target || target.controller !== owner.seat) continue;
        // "…THIS ALLY can burn 1 life to get 1 press": the press is for
        // itself, not for any minion you control (Underbridge Stray's is).
        if (press.selfOnly && target.id !== me.id) continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:press:${target.id}`,
          kind: "useAbility",
          label: `${spec.name}: burn ${press.life} life to give ${target.name} a press`,
          source: entry.card.id,
          params: { do: "press", target: target.id },
        });
      }
    }

    // "During an action directed at you (or a card you control), you can
    // burn this ally IF IT IS NOT BLOCKING to unlock a ready minion you
    // control." An action aimed at a card in play is already directed at
    // that card's controller (p. 25), which is what `af.target` records —
    // so the parenthetical needs no second condition (§3).
    if (ab?.burnToUnlock && ctx.seat === owner.seat) {
      const af = ctx.action;
      // Blocking is the ATTEMPT and, once it succeeds, the combat it starts:
      // reading only the attempt frame let a successful blocker burn itself
      // out of its own combat, leaving a combat with one combatant
      // (docs/auctions-design.md §5).
      const blocking = ctx.blockAttempt?.blocker === me.id || af?.blockedBy === me.id;
      if (af && af.directed && af.target === owner.seat && !blocking && isReady(me)) {
        for (const t of getSeat(ctx.state, owner.seat).minions) {
          if (t.id === me.id || !isReady(t) || !t.locked) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:burnunlock:${t.id}`,
            kind: "useAbility",
            label: `${spec.name}: burn it to unlock ${t.name}`,
            source: entry.card.id,
            params: { do: "burnunlock", target: t.id },
          });
        }
      }
    }

    // "This ally can lock to give a <clan> you control +1 stealth."
    const lfs = ab?.lockForStealth;
    if (lfs && ctx.seat === owner.seat && !me.locked && ctx.action) {
      const af = ctx.action;
      const actor = findMinion(ctx.state, af.acting);
      if (
        actor &&
        actor.controller === owner.seat &&
        (lfs.clan === undefined || actor.clan === lfs.clan) &&
        (lfs.sect === undefined || actor.sect === lfs.sect) &&
        stealthIsNeeded(ctx, af.actionId)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:stealth`,
          kind: "useAbility",
          label: `${spec.name}: lock to give ${actor.name} +${lfs.amount} stealth`,
          source: entry.card.id,
          params: { do: "stealth" },
        });
      }
    }

    // "Burn this ally to give a minion controlled by your PREDATOR OR
    // PREY −1 stealth." Offered only while it can matter: there must be a
    // live block attempt whose blocker's intercept is short by no more
    // than the penalty, which is the mirror of p. 26's only-when-needed
    // rule that `modifyBlockerIntercept` already takes.
    const bsp = ab.burnForStealthPenalty;
    if (bsp && ctx.seat === owner.seat && ctx.action) {
      const af = ctx.action;
      const actor = findMinion(ctx.state, af.acting);
      const neighbours = [predatorOf(ctx.state, owner.seat), preyOf(ctx.state, owner.seat)];
      const ba = ctx.blockAttempt;
      if (actor && neighbours.includes(actor.controller) && ba) {
        const short =
          currentStealth(ctx.state, af.actionId) -
          currentIntercept(ctx.state, af.actionId, ba.blocker);
        if (short > 0 && short <= bsp.amount) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:stealthpenalty`,
            kind: "useAbility",
            label: `${spec.name}: burn it to give ${actor.name} −${bsp.amount} stealth`,
            source: entry.card.id,
            params: { do: "stealthpenalty" },
          });
        }
      }
    }

    // "Burn this ally as an action directed at an ALLY you control is
    // announced to have it fail." The action FAILS — it is not blocked —
    // so no combat follows.
    const bfa = ab.burnToFailAction;
    if (bfa && ctx.seat === owner.seat && ctx.action) {
      const af = ctx.action;
      const aimed = af.targetMinion ? findMinion(ctx.state, af.targetMinion) : null;
      const kindOk = bfa.targetKind === "minion" || aimed?.kind === "ally";
      // "As it is ANNOUNCED": state A, before any block attempt, and
      // before any regular modifier or reaction [ANK 20190425].
      if (aimed && aimed.controller === owner.seat && kindOk && asAnnouncedOpen(ctx, af)) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:failaction`,
          kind: "useAbility",
          label: `${spec.name}: burn it to make this action fail`,
          source: entry.card.id,
          params: { do: "failaction" },
        });
      }
    }

    // "Fiorella can lock to give ANOTHER wraith or zombie ally you
    // control +1 stealth or +1 intercept" — `lockForStealth` with two
    // grants and a sub-type filter. Each grant is only offered when it
    // can matter: stealth by p. 26's rule, intercept by its mirror (the
    // recipient must actually be attempting the block).
    const lfg = ab.lockForGrant;
    if (lfg && ctx.seat === owner.seat && !me.locked && ctx.action) {
      const af = ctx.action;
      for (const target of getSeat(ctx.state, owner.seat).minions) {
        // "ANOTHER wraith or zombie ally": never itself.
        if (target.id === me.id || !isUndeadAlly(target)) continue;
        for (const grant of lfg.grants) {
          const usable =
            grant === "stealth"
              ? target.id === af.acting && stealthIsNeeded(ctx, af.actionId)
              : ctx.blockAttempt?.blocker === target.id &&
                currentIntercept(ctx.state, af.actionId, target.id) <
                  currentStealth(ctx.state, af.actionId);
          if (!usable) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:grant:${grant}:${target.id}`,
            kind: "useAbility",
            label: `${spec.name}: lock to give ${target.name} +${lfg.amount} ${grant}`,
            source: entry.card.id,
            params: { do: "grant", grant, target: target.id },
          });
        }
      }
    }

    // "He may lock to give a Brujah antitribu you control a maneuver"
    // (Survivalist). Before range, where Dance of the Dead hands out its
    // maneuver; the credit is for this round (owner, 2026-12-13). A
    // combatant barred from maneuvering at all (Target Leg's Discipline
    // gate included) is offered nothing: an option drawn is a claim the
    // card can do it. docs/brujah-antitribu-design.md §9.3
    const lfm = ab.lockForManeuver;
    if (
      lfm &&
      ctx.window === "combat.beforeRange" &&
      cf &&
      ctx.seat === owner.seat &&
      !me.locked &&
      isReady(me)
    ) {
      for (const s of ["acting", "opposing"] as const) {
        const target = findMinion(ctx.state, s === "acting" ? cf.acting : cf.opposing);
        if (!target || target.controller !== owner.seat) continue;
        if (target.kind !== "vampire" || target.clan !== lfm.clan) continue;
        if (cf.restrict[s].maneuver || (cf.moveDisciplines?.[s] ?? null) !== null) continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:maneuver:${target.id}`,
          kind: "useAbility",
          label: `${spec.name}: lock to give ${target.name} a maneuver`,
          source: entry.card.id,
          params: { do: "lockmaneuver", target: target.id },
        });
      }
    }

    // "Burn 1 life to cancel a STRIKE card as it is played by the
    // OPPOSING minion" (§5).
    const cancel = ab.cancelOpposingStrikeCard;
    if (cancel && ctx.window === "card.asPlayed" && ctx.seat === owner.seat && cf && side) {
      const pending = ctx.pendingCard;
      const foe = side === "acting" ? cf.opposing : cf.acting;
      if (
        pending &&
        pending.isStrike === true &&
        pending.minion === foe &&
        me.blood >= cancel.life
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:cancelstrike`,
          kind: "useAbility",
          label: `${spec.name}: burn ${cancel.life} life to cancel ${pending.card.name}`,
          source: entry.card.id,
          params: { do: "cancelstrike" },
        });
      }
    }
    return out;
  };

  const priorUse = handler.useAbility?.bind(handler);
  handler.useAbility = (entry, owner, choice, ops) => {
    const what = choice.params["do"];
    if (!what) {
      priorUse?.(entry, owner, choice, ops);
      return;
    }
    const me = owner.minion;
    if (!me) throw new Error(`${spec.name}: ability with no bearer`);
    switch (what) {
      case "strike":
        ops.chooseWeaponStrike(me, entry.card.id, {
          name: spec.name,
          damage: strike!.damage,
          ranged: strike!.ranged,
          ...(strike!.aggravated ? { aggravated: true } : {}),
        });
        return;
      case "prevent":
        ops.preventDamageAbility(me, entry.card.id, ab!.preventPerRound!, "round");
        return;
      case "preventdiscard":
        ops.discardFromHand(owner.seat, choice.params["card"]!, true);
        ops.preventDamageAbility(me, entry.card.id, ab!.preventByDiscard!.amount, "combat");
        return;
      case "life": {
        entry.usedThisPhase = true;
        // Replaced, like every other card that leaves a hand (p. 7).
        ops.discardFromHand(owner.seat, choice.params["card"]!, true);
        ops.emit({ type: "BloodGained", minion: me, amount: ab!.unlockDiscardForLife!.life });
        return;
      }
      case "siphon": {
        entry.usedThisPhase = true;
        const x = Number(choice.params["x"] ?? "0");
        // The blood MOVES and becomes life (p. 11).
        ops.emit({ type: "BloodBurned", minion: choice.params["target"]!, amount: x });
        ops.emit({ type: "BloodGained", minion: me, amount: x });
        return;
      }
      case "unlock":
        ops.emit({
          type: "BloodBurned",
          minion: choice.params["target"]!,
          amount: ab!.foreignPhaseUnlock!.blood,
        });
        ops.emit({ type: "MinionUnlocked", minion: me });
        return;
      case "heal":
        // An ally IS a minion, so "lock this ally" locks the minion —
        // not the self-attached entry carrying its card text.
        ops.emit({ type: "MinionLocked", minion: me });
        ops.emit({
          type: "BloodGained",
          minion: choice.params["target"]!,
          amount: ab!.lockToHealAlly!.life,
        });
        return;
      case "press":
        ops.emit({ type: "BloodBurned", minion: me, amount: ab!.burnLifeForPress!.life });
        ops.grantCombatPressToMinion(choice.params["target"]!);
        return;
      case "burnunlock":
        ops.emit({ type: "MinionUnlocked", minion: choice.params["target"]! });
        ops.burnMinion(me);
        return;
      case "stealth": {
        const af = ops.action();
        if (!af) return;
        // Locks the ALLY (a minion), not its self-attached card entry.
        ops.emit({ type: "MinionLocked", minion: me });
        ops.emit({
          type: "StealthModified",
          actionId: af.actionId,
          delta: ab!.lockForStealth!.amount,
          source: spec.name,
        });
        return;
      }
      case "copybleed": {
        const af = ops.action();
        if (!af) return;
        const copy = choice.params["target"]!;
        const bfc = entry.statics.bleedFromCopy!;
        if (bfc.cost === "lockCopy") ops.emit({ type: "MinionLocked", minion: copy });
        else ops.emit({ type: "BloodBurned", minion: copy, amount: 1 });
        ops.emit({
          type: "BleedAmountModified",
          actionId: af.actionId,
          delta: bfc.amount,
          source: spec.name,
          limited: false,
        });
        return;
      }
      case "lifebleed": {
        const af = ops.action();
        if (!af) return;
        const b = entry.statics.burnLifeForBleed!;
        entry.usedThisTurn = true;
        ops.emit({ type: "BloodBurned", minion: me, amount: b.life });
        ops.emit({
          type: "BleedAmountModified",
          actionId: af.actionId,
          delta: b.amount,
          source: spec.name,
          limited: false,
        });
        return;
      }
      case "clanbleed": {
        const af = ops.action();
        if (!af) return;
        const b = entry.statics.bleedFromClanBlood!;
        ops.emit({ type: "BloodBurned", minion: choice.params["target"]!, amount: b.blood });
        ops.emit({
          type: "BleedAmountModified",
          actionId: af.actionId,
          delta: b.amount,
          source: spec.name,
          limited: false,
        });
        return;
      }
      case "copyprevent": {
        const p = entry.statics.preventForCopy!;
        ops.emit({ type: "BloodBurned", minion: me, amount: p.life });
        ops.preventDamageFor(choice.params["target"]!, p.amount);
        return;
      }
      case "stealthpenalty": {
        const af = ops.action();
        if (!af) return;
        // Stealth is a FOLD over the event log, so a negative modifier is
        // the whole implementation and later increases still land.
        ops.emit({
          type: "StealthModified",
          actionId: af.actionId,
          delta: -ab!.burnForStealthPenalty!.amount,
          source: spec.name,
        });
        ops.burnMinion(me);
        return;
      }
      case "failaction":
        ops.failAction();
        ops.burnMinion(me);
        return;
      case "grant": {
        const af = ops.action();
        if (!af) return;
        // Locks the ALLY (a minion), not its self-attached card entry.
        ops.emit({ type: "MinionLocked", minion: me });
        const amount = ab!.lockForGrant!.amount;
        if (choice.params["grant"] === "stealth") {
          ops.emit({
            type: "StealthModified",
            actionId: af.actionId,
            delta: amount,
            source: spec.name,
          });
        } else {
          ops.emit({
            type: "InterceptModified",
            actionId: af.actionId,
            minion: choice.params["target"]!,
            delta: amount,
            source: spec.name,
          });
        }
        return;
      }
      case "lockmaneuver":
        // Locks the ALLY (a minion), not its self-attached card entry.
        ops.emit({ type: "MinionLocked", minion: me });
        ops.grantRoundManeuverTo(choice.params["target"]!);
        return;
      case "cancelstrike":
        ops.emit({ type: "BloodBurned", minion: me, amount: ab!.cancelOpposingStrikeCard!.life });
        // "…and its cost is not paid" — the Sudden Reversal wording, which
        // refunds. The cancelled play never sets `cf.strikes[side]`, so
        // "the minion chooses a strike again" is the settle loop's own
        // behaviour and needs no code (§5).
        ops.cancelPendingCard(true);
        return;
      default:
        priorUse?.(entry, owner, choice, ops);
    }
  };
}

/**
 * What an `attachToOpponent` card does once it is sitting on somebody
 * else's vampire (docs/taking-actions-design.md §6).
 *
 * The two cards in the family are Puppet Master (freeze them, then cash
 * the card in to borrow them) and Slaughtering the Herd (siphon a blood
 * every time they act). Grafted rather than assigned over, for the reason
 * `addLocationAbilities` records.
 */
function addOpponentAttachBehaviour(spec: CardSpec, handler: CardHandler): void {
  const eff = spec.modes
    .flatMap((m) => m.effects)
    .find((e) => e.kind === "attachToOpponent") as
    | Extract<EffectPrimitive, { kind: "attachToOpponent" }>
    | undefined;
  if (!eff) return;

  if (eff.siphonOnAnnounce) {
    const amount = eff.siphonOnAnnounce;
    handler.onActionAnnounced = (entry, owner, info, ops) => {
      // "Each time THE ATTACHED VAMPIRE announces an action…"
      if (!owner.minion || info.minion !== owner.minion) return;
      const bearer = findMinion(ops.state, owner.minion);
      const to = entry.linkedMinion ? findMinion(ops.state, entry.linkedMinion) : null;
      if (!bearer || !to) return;
      // The blood MOVES: burnt from one, gained by the other, clamped by
      // the receiver's capacity like every other gain (p. 11).
      const moved = Math.min(amount, bearer.blood);
      if (moved <= 0) return;
      ops.emit({ type: "BloodBurned", minion: bearer.id, amount: moved });
      ops.emit({ type: "BloodGained", minion: to.id, amount: moved });
    };
  }

  if (eff.burnWhenActorLeavesReady) {
    // "Burn this card after THIS ACTING VAMPIRE leaves the ready region"
    // — the player's vampire, not the bearer, which is the whole reason
    // the entry records `linkedMinion`.
    handler.onLeaveReady = (entry, _owner, info, ops) => {
      if (entry.linkedMinion && info.minion === entry.linkedMinion) {
        ops.burnPermanent(entry.card.id);
      }
    };
  }

  const cashIn = eff.cashIn;
  if (!cashIn) return;
  // The entry sits on ANOTHER Methuselah's vampire, so `abilityOptionsFor`
  // scans it under THEIR seat — and skips foreign handlers that do not opt
  // in. The ability belongs to the card's controller, who is exactly the
  // "foreign" seat here, so this is the opt-in the flag exists for; the
  // `ctx.seat === controller` gate below does the real work.
  //
  // The mirror of Disarm's buy-off, which belongs to the seat holding the
  // minion and therefore needs no flag. Which seat an ability belongs to
  // is a per-card question, and getting it backwards silently offers the
  // card to nobody. docs/taking-actions-design.md §3
  handler.abilityAnySeat = true;
  const baseOptions = handler.abilityOptions?.bind(handler);
  const baseUse = handler.useAbility?.bind(handler);

  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = baseOptions ? [...baseOptions(entry, owner, ctx)] : [];
    const controller = entry.controller ?? owner.seat;
    // "During YOUR next minion phase" — the card's controller, on their
    // own turn (the 2026-08-02 `turnSeat` bug).
    if (ctx.window !== "turn.minion") return out;
    if (ctx.seat !== controller || ctx.turnSeat !== controller) return out;
    const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
    if (!bearer) return out;
    out.push({
      id: `ability:${spec.name}:${entry.card.id}:cashin`,
      kind: "useAbility",
      label: `${spec.name}: burn it to take control of ${bearer.name} this turn`,
      source: entry.card.id,
      params: { act: "cashIn" },
    });
    return out;
  };

  handler.useAbility = (entry, owner, choice, ops) => {
    if (choice.params["act"] === "cashIn") {
      const controller = entry.controller ?? owner.seat;
      const bearerId = owner.minion;
      // Burn the card FIRST: it is what was freezing the bearer, and
      // `preventsUnlock` is read off the entry.
      ops.burnPermanent(entry.card.id);
      if (!bearerId || !findMinion(ops.state, bearerId)) return;
      if (cashIn.unlockBearer) ops.emit({ type: "MinionUnlocked", minion: bearerId });
      if (cashIn.borrowUntilEndOfTurn) ops.borrowMinion(bearerId, controller);
      return;
    }
    if (!baseUse) throw new Error(`${spec.name} has no ability`);
    baseUse(entry, owner, choice, ops);
  };
}

/**
 * What a COMBAT card does once it has put itself into play
 * (docs/combat-attachments-design.md). The sibling of
 * `addAttachedCardBehaviour`, kept separate because the clauses are
 * different ones, and grafted onto whatever the type compiler produced
 * for the same reason: a card can carry more than one.
 *
 * Three clauses, from three cards:
 *   - `attachInCombat.burnToPrevent` — Wall of Filth;
 *   - `attachSelf.combatLockGrant`  — Monstrous Form superior;
 *   - `permanent.bearerCanBurn`     — Disarm;
 * plus `strikeAttachToVictim.bearerUnlockBurn` — Sculpt the Flesh.
 */
function addCombatAttachBehaviour(spec: CardSpec, handler: CardHandler): void {
  const effects = spec.modes.flatMap((m) => m.effects);
  const attach = effects.find((e) => e.kind === "attachInCombat") as
    | Extract<EffectPrimitive, { kind: "attachInCombat" }>
    | undefined;
  const selfAttach = effects.find((e) => e.kind === "attachSelf") as
    | Extract<EffectPrimitive, { kind: "attachSelf" }>
    | undefined;
  const victimAttach = effects.find((e) => e.kind === "strikeAttachToVictim") as
    | Extract<EffectPrimitive, { kind: "strikeAttachToVictim" }>
    | undefined;
  // Whether the card CAN prevent is a spec question; the amount and the
  // filter are read off the entry, which knows which mode created it.
  const canPrevent = attach?.burnToPrevent !== undefined;
  const canDiscount = attach?.burnToDiscountCombatCard !== undefined;
  const holdsAmmo = attach?.storeAmmoFromHand === true;
  const lockGrant = selfAttach?.combatLockGrant;
  const buyOff = spec.permanent?.bearerCanBurn;
  const unlockBurn = victimAttach?.bearerUnlockBurn;

  if (unlockBurn) {
    // "During their unlock phase, the attached minion burns 1 blood or
    // life." `owner.seat` on this hook is the seat whose unlock phase it
    // is, so it already means "their". Allies hold life, not blood
    // (p. 22) — the block-tax wave's distinction.
    const priorUnlock = handler.onControllerUnlock;
    handler.onControllerUnlock = (entry, owner, ops) => {
      priorUnlock?.(entry, owner, ops);
      if (!owner.minion) return;
      const bearer = findMinion(ops.state, owner.minion);
      if (!bearer) return;
      // An ally's life lives in the same `blood` field behind the `kind`
      // discriminant (docs/allies-retainers-design.md), so "1 blood or
      // life" is one emit; the depletion sweep burns an ally that hits 0.
      const amount = Math.min(unlockBurn, bearer.blood);
      if (amount <= 0) return;
      ops.emit({ type: "BloodBurned", minion: bearer.id, amount });
      void entry;
    };
  }

  if (!canPrevent && !lockGrant && !buyOff && !canDiscount && !holdsAmmo) return;

  const baseOptions = handler.abilityOptions?.bind(handler);
  const baseUse = handler.useAbility?.bind(handler);

  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = baseOptions ? [...baseOptions(entry, owner, ctx)] : [];
    const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
    if (!bearer) return out;
    const controller = entry.controller ?? owner.seat;

    // "This vampire can burn this card to prevent N damage in combat"
    // (Wall of Filth) — the bearer's own card, so its controller asks.
    const prevent = entry.statics.burnToPrevent;
    if (prevent && ctx.window === "combat.damageResolution" && ctx.seat === controller) {
      const cf = ctx.combat;
      const pd = cf?.pendingDamage[0];
      if (cf && pd && pd.minion === bearer.id) {
        // "…prevent N NON-AGGRAVATED damage" — a gate on the option, so
        // the card is never offered against damage it cannot touch (§3).
        if (!(prevent.nonAggravated && pd.aggravated)) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:prevent`,
            kind: "useAbility",
            label: `${spec.name}: burn it to prevent ${prevent.amount} damage`,
            source: entry.card.id,
            params: { act: "burnToPrevent" },
          });
        }
      }
    }

    // "This vampire can burn this card to reduce the cost of a combat
    // card THEY play by 1 blood" (Focus the Blood). Offered before range,
    // where the blood is still worth spending, and only to the bearer's
    // own controller — "a combat card THEY play" is the whole scope.
    const discount = entry.statics.burnToDiscountCombatCard;
    if (
      discount !== undefined &&
      ctx.seat === controller &&
      ctx.combat &&
      ctx.window === "combat.beforeRange"
    ) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:discount`,
        kind: "useAbility",
        label: `${spec.name}: burn it — ${bearer.name}'s next combat card costs ${discount} less blood`,
        source: entry.card.id,
        params: { act: "combatDiscount" },
      });
    }

    // "When using this gun, you may use the effect of the ammo card as if
    // it were played from your hand" (Magazine). The gun is the one this
    // card was put on, and the FOUR AMMO RULES are asked through the same
    // helper the hand path uses — the whole reason that helper exists (§4).
    if (holdsAmmo && ctx.seat === controller && ctx.window === "combat.beforeResolution") {
      const cf = ctx.combat;
      const side =
        cf && bearer.id === cf.acting
          ? "acting"
          : cf && bearer.id === cf.opposing
            ? "opposing"
            : null;
      const linked = entry.tags.find((t) => t.startsWith("gun:"))?.slice(4);
      const held = entry.stored?.[0];
      if (cf && side && linked && held) {
        const load = ctx.registry[held.name]?.ammoLoad?.(null);
        // "…requirements and cost apply as normal": no ammo card in the
        // pool has either, so the parenthetical costs nothing today —
        // recorded rather than silently skipped.
        if (load && ammoTargetGun(cf, side, bearer, load.minGunUses) === linked) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:ammo`,
            kind: "useAbility",
            label: `${spec.name}: fire ${held.name} from the magazine`,
            source: entry.card.id,
            params: { act: "magazineAmmo", gun: linked },
          });
        }
      }
    }

    // "During combat, you can lock this card to give this vampire +1
    // strength this round, or 1 maneuver or press" (Monstrous Form).
    if (lockGrant && ctx.seat === controller && !entry.locked && ctx.combat) {
      const cf = ctx.combat;
      const side =
        bearer.id === cf.acting ? "acting" : bearer.id === cf.opposing ? "opposing" : null;
      if (side) {
        if (lockGrant.strengthRound && ctx.window === "combat.beforeStrikes") {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:strength`,
            kind: "useAbility",
            label: `${spec.name}: lock it for +${lockGrant.strengthRound} strength this round`,
            source: entry.card.id,
            params: { act: "combatStrength" },
          });
        }
        // A maneuver and a press each belong in the step that spends
        // them, so the card is offered exactly where it is usable.
        if (lockGrant.maneuver && ctx.window === "combat.beforeRange") {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:maneuver`,
            kind: "useAbility",
            label: `${spec.name}: lock it for 1 maneuver`,
            source: entry.card.id,
            params: { act: "combatManeuver" },
          });
        }
        if (lockGrant.press && ctx.window === "combat.beforeRange") {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:press`,
            kind: "useAbility",
            label: `${spec.name}: lock it for 1 press`,
            source: entry.card.id,
            params: { act: "combatPress" },
          });
        }
      }
    }

    // "They can burn N blood to burn this card" (Disarm) — the BEARER'S
    // controller, not the card's, and with NO timing restriction, because
    // the card prints none (§5). Gating it to `turn.*` was the first
    // attempt and made it unreachable in exactly the case it exists for:
    // a vampire put in torpor by Disarm at End of Round is stuck there
    // until their controller's next turn comes round.
    // `abilityOptionsFor` scans the seat's own cards in play, and a card
    // attached to their minion is one.
    //
    // The seat to compare is the BEARER'S controller, read off the
    // minion. `owner.seat` is `entry.controller ?? holder`, i.e. the
    // card's own controller — which for Disarm is the player who PLAYED
    // it, and offering them the buy-off would be exactly backwards.
    if (buyOff && ctx.seat === bearer.controller) {
      if (bearer.kind === "vampire" && bearer.blood >= buyOff.blood) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:buyoff`,
          kind: "useAbility",
          label: `${bearer.name}: burn ${buyOff.blood} blood to burn ${spec.name}`,
          source: entry.card.id,
          params: { act: "bearerBurn", bearer: bearer.id },
        });
      }
    }
    return out;
  };

  handler.useAbility = (entry, owner, choice, ops) => {
    const act = choice.params["act"];
    if (act === "burnToPrevent" && owner.minion) {
      const p = entry.statics.burnToPrevent;
      if (!p) throw new Error(`${spec.name}: no prevention on this card`);
      ops.preventDamageFor(owner.minion, p.amount);
      ops.burnPermanent(entry.card.id);
      return;
    }
    // Focus the Blood: the blood is ALREADY on the card, so burning it is
    // the payment. A one-shot `playCostMod` scoped to this bearer — the
    // combat frame holds both combatants' plays, so without the minion
    // scope the opposing vampire would spend it.
    if (act === "combatDiscount" && owner.minion) {
      const n = entry.statics.burnToDiscountCombatCard;
      if (n === undefined) throw new Error(`${spec.name}: no discount on this card`);
      ops.addCombatPlayCostMod({
        amount: -n,
        pays: "blood",
        cardTypes: ["combat"],
        once: true,
        minionId: owner.minion,
      });
      ops.burnPermanent(entry.card.id);
      return;
    }
    // Magazine: "use the effect of the ammo card as if it were played from
    // your hand" — the SAME `loadAmmo` the hand path calls, with the
    // stored card's own id, so the one-ammo-per-gun rule counts it.
    if (act === "magazineAmmo") {
      const held = entry.stored?.[0];
      const gun = choice.params["gun"];
      const load = held ? ops.registry[held.name]?.ammoLoad?.(null) : undefined;
      if (!held || !gun || !load) return;
      ops.loadAmmo(gun, { ...load, cardId: held.id, name: held.name });
      ops.burnStoredCard(entry.card.id, held.id);
      return;
    }
    if (act === "combatStrength" && lockGrant?.strengthRound && owner.minion) {
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.addRoundStrengthTo(owner.minion, lockGrant.strengthRound);
      return;
    }
    if (act === "combatManeuver" && owner.minion) {
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.grantManeuverCreditTo(owner.minion);
      return;
    }
    if (act === "combatPress" && owner.minion) {
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.grantCombatPressToMinion(owner.minion);
      return;
    }
    if (act === "bearerBurn" && buyOff) {
      const on = choice.params["bearer"];
      if (!on) throw new Error(`${spec.name}: no bearer`);
      ops.emit({ type: "BloodBurned", minion: on, amount: buyOff.blood });
      ops.burnPermanent(entry.card.id);
      return;
    }
    if (!baseUse) throw new Error(`${spec.name} has no ability`);
    baseUse(entry, owner, choice, ops);
  };
}

/**
 * What an action card DOES once it has attached itself to a minion
 * (docs/action-attachments-design.md). The static half is
 * `attachOnSuccess`; this is everything after it lands — the hooks that
 * burn it, the payout when the prey is ousted, and the two abilities it
 * offers its bearer.
 *
 * Grafted onto whatever the type compiler produced, never assigned over
 * it, for the reason `addLocationAbilities` records: a card can carry more
 * than one of these clauses.
 */
/**
 * "During your unlock phase, burn this card" — ONE implementation for the
 * three spellings that ask for it: `attachSelf.burnAtControllerUnlock`
 * (Khabar: Glory), `afterResolutionAttach.burnInUnlockPhase` (Shadow Cloak)
 * and `permanent.burnAtControllerUnlock` (Festivo dello Estinto).
 *
 * The second of those had been declared in the spec and read NOWHERE, so
 * Shadow Cloak sat on its vampire for the rest of the game — a partial card
 * in the pool that no test could see, because nothing fails when a field is
 * merely ignored. docs/hunt-payouts-design.md §5
 */
/**
 * "During your discard phase, burn 1 counter from this card. Burn this card
 * if it has no counters" (Palla Grande). YOUR discard phase — the card
 * controller's — and grafted, never assigned over. The burn-when-empty
 * check runs right after the tick because the tick is the only thing that
 * takes counters off this card.
 */
function discardPhaseCountdown(handler: CardHandler): void {
  const prior = handler.onDiscardPhase?.bind(handler);
  handler.onDiscardPhase = (entry, owner, turnSeat, ops) => {
    prior?.(entry, owner, turnSeat, ops);
    if (turnSeat !== (entry.controller ?? owner.seat)) return;
    if (!entryStillInPlay(ops.state, entry.card.id)) return;
    if ((entry.counters ?? 0) > 0) ops.addCounters(entry.card.id, -1);
    // Re-read after the event: the reducer, not this closure, owns the count.
    const now = allPermanents(ops.state).find((p) => p.card.id === entry.card.id);
    if (now && (now.counters ?? 0) <= 0) ops.burnPermanent(entry.card.id);
  };
}

function burnAtControllerUnlock(handler: CardHandler): void {
  const priorUnlock = handler.onControllerUnlock;
  handler.onControllerUnlock = (entry, owner, ops) => {
    priorUnlock?.(entry, owner, ops);
    ops.burnPermanent(entry.card.id);
  };
}

/**
 * "If this vampire is \<clan\>, they unlock during your next discard phase"
 * (Crusade: Berlin, Crusade: Istanbul).
 *
 * Feral Hound's shape, lifted out of the retainer compiler where it lived:
 * the bearer is REMEMBERED as the card enters play (the clan is read then,
 * because that is when "this vampire" is named), and the unlock is spent once,
 * in the card controller's next discard phase. Grafted, never assigned over,
 * for the `addLocationAbilities` reason. docs/title-riders-design.md §3
 */
function addDiscardPhaseUnlock(spec: CardSpec, handler: CardHandler): void {
  const clan = spec.permanent?.unlockBearerAtNextDiscardIfClan;
  if (clan === undefined) return;
  const priorEnter = handler.onEnterPlay?.bind(handler);
  handler.onEnterPlay = (entry, owner, ops) => {
    priorEnter?.(entry, owner, ops);
    const bearer = owner.minion ? findMinion(ops.state, owner.minion) : null;
    if (bearer && bearer.clan === clan) entry.chosen = bearer.id;
  };
  const priorDiscard = handler.onDiscardPhase?.bind(handler);
  handler.onDiscardPhase = (entry, owner, seat, ops) => {
    priorDiscard?.(entry, owner, seat, ops);
    // "YOUR next discard phase" — the card controller's, and only once.
    if (seat !== (entry.controller ?? owner.seat)) return;
    const id = entry.chosen;
    if (id === undefined) return;
    delete entry.chosen;
    const m = findMinion(ops.state, id);
    // No "ready" printed (§6.7).
    if (m && m.locked) ops.emit({ type: "MinionUnlocked", minion: m.id });
  };
}

function addAttachedCardBehaviour(spec: CardSpec, handler: CardHandler): void {
  const eff = spec.modes
    .flatMap((m) => m.effects)
    .find((e) => e.kind === "attachSelf") as
    | Extract<EffectPrimitive, { kind: "attachSelf" }>
    | undefined;
  const unlockAbility = spec.modes
    .flatMap((m) => m.effects)
    .some((e) => e.kind === "lockCardToUnlockBearer");
  // BEFORE the early return: an `afterResolutionAttach` card has no
  // `attachSelf` effect, so Shadow Cloak left this function immediately and
  // its printed "burn this card during your unlock phase" was never wired.
  // docs/hunt-payouts-design.md §5
  const burnsAtUnlock = spec.modes
    .flatMap((m) => m.effects)
    .some((e) => e.kind === "afterResolutionAttach" && e.burnInUnlockPhase === true);
  if (burnsAtUnlock) burnAtControllerUnlock(handler);
  if (!eff && !unlockAbility) return;

  if (eff?.burnWhenBearerLeavesReady) {
    // "Burn this card if this vampire is in torpor" (Heroic Might) — the
    // hook already distinguishes torpor from being burned.
    handler.onLeaveReady = (entry, owner, info, ops) => {
      if (info.minion !== owner.minion) return;
      ops.burnPermanent(entry.card.id);
    };
  }
  if (eff?.burnAtControllerUnlock) {
    // "Burn this card during your unlock phase" (Khabar: Glory).
    burnAtControllerUnlock(handler);
  }
  if (eff?.huntBonusBlood) {
    // "Once each turn, when this vampire successfully hunts, they gain 1
    // additional blood" (Harvest Rites) — the BEARER's hunt only, and a TOTAL
    // read of the hunter, who can be gone by the time this fires.
    // docs/hunt-payouts-design.md §4
    const hb = eff.huntBonusBlood;
    const priorHunt = handler.onHuntSuccess;
    handler.onHuntSuccess = (entry, owner, info, ops) => {
      priorHunt?.(entry, owner, info, ops);
      if (owner.minion === null || owner.minion !== info.actingMinion) return;
      if (hb.oncePerTurn && entry.usedThisTurn === true) return;
      const hunter = findMinion(ops.state, info.actingMinion);
      if (!hunter) return;
      if (hb.oncePerTurn) entry.usedThisTurn = true;
      ops.emit({ type: "BloodGained", minion: hunter.id, amount: hb.amount });
    };
  }
  if (eff?.poolWhenPreyOusted) {
    const gain = eff.poolWhenPreyOusted;
    // Fired BEFORE the Ousted event, which is the only moment
    // `preyOf(controller)` still names the seat going out
    // (docs/pool-drain-design.md).
    handler.onSeatOusted = (entry, owner, ousted, ops) => {
      const controller = entry.controller ?? owner.seat;
      if (preyOf(ops.state, controller) !== ousted) return;
      ops.emit({ type: "PoolGained", seat: controller, amount: gain });
    };
  }

  const baseOptions = handler.abilityOptions?.bind(handler);
  const baseUse = handler.useAbility?.bind(handler);
  if (
    !eff?.grantsBurnEquipmentStrike &&
    eff?.grantsRangedDamageStrike === undefined &&
    !unlockAbility
  ) {
    return;
  }

  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = baseOptions ? [...baseOptions(entry, owner, ctx)] : [];
    const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
    if (!bearer) return out;
    if (unlockAbility && ctx.window === "turn.minion") {
      // "During your minion phase, this vampire can lock this card to
      // unlock" (Rutor's Hand).
      if (ctx.seat === (entry.controller ?? owner.seat) && !entry.locked && bearer.locked) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:unlock`,
          kind: "useAbility",
          label: `${spec.name}: lock it to unlock ${bearer.name}`,
          source: entry.card.id,
          params: { act: "unlockBearer" },
        });
      }
    }
    if (
      (eff?.grantsBurnEquipmentStrike || eff?.grantsRangedDamageStrike !== undefined) &&
      ctx.window === "combat.chooseStrike"
    ) {
      const cf = ctx.combat;
      if (!cf) return out;
      const side = bearer.id === cf.acting ? "acting" : bearer.id === cf.opposing ? "opposing" : null;
      if (!side) return out;
      const chooser = cf.strikes.acting === null ? "acting" : "opposing";
      if (chooser !== side || cf.strikes[side] !== null) return out;
      // "Strikes that are not hand strikes cannot be used this round"
      // (Immortal Grapple) — a granted strike is not a hand strike.
      if (cf.handStrikesOnly) return out;
      // "…strike: 2R damage" (Heroic Might superior) — the second granted
      // strike on the same card. Both live in this one block and are told
      // apart by the verb in the option id.
      if (eff.grantsRangedDamageStrike !== undefined) {
        const dmg = eff.grantsRangedDamageStrike;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:rangedstrike`,
          kind: "useAbility",
          label: `${spec.name}: strike — ${dmg}R damage`,
          source: entry.card.id,
          params: { act: "rangedDamageStrike" },
        });
      }
      const victim = findMinion(ctx.state, side === "acting" ? cf.opposing : cf.acting);
      // "…strike: burn equipment" with nothing to burn is not offered:
      // a strike that provably does nothing is not worth the round's
      // strike (docs/action-attachments-design.md §8.1).
      for (const p of victim?.attached ?? []) {
        if (!p.tags.includes("equipment")) continue;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:strike:${p.card.id}`,
          kind: "useAbility",
          label: `${spec.name}: strike — burn ${p.card.name}`,
          source: entry.card.id,
          params: { act: "burnEquipmentStrike", equipment: p.card.id },
        });
      }
    }
    return out;
  };

  handler.useAbility = (entry, owner, choice, ops) => {
    const act = choice.params["act"];
    if (act === "unlockBearer") {
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      if (owner.minion) ops.emit({ type: "MinionUnlocked", minion: owner.minion });
      return;
    }
    if (act === "burnEquipmentStrike") {
      const equipment = choice.params["equipment"];
      if (!owner.minion || !equipment) throw new Error(`${spec.name}: bad strike`);
      ops.chooseBurnEquipmentStrike(owner.minion, spec.name, equipment);
      return;
    }
    if (act === "rangedDamageStrike") {
      if (!owner.minion || eff?.grantsRangedDamageStrike === undefined) {
        throw new Error(`${spec.name}: bad strike`);
      }
      // A fixed-damage ranged strike from a card in play — the same op the
      // weapons use, which carries no equipment assumption of its own.
      ops.chooseWeaponStrike(owner.minion, entry.card.id, {
        name: spec.name,
        damage: eff.grantsRangedDamageStrike,
        ranged: true,
      });
      return;
    }
    if (!baseUse) throw new Error(`${spec.name} has no ability`);
    baseUse(entry, owner, choice, ops);
  };
}

/**
 * "…one card in your ash heap requiring an Anarch" — which cards those are
 * (Garibaldi-Meucci Museum; docs/cheap-tail-design.md §1).
 *
 * ONE helper, because the question is now asked in two places that must
 * agree: the unlock-phase gate ("is there anything to retrieve?", which
 * decides whether the pool is worth burning) and the picker the frame
 * offers once it has been. Two copies of this filter would drift the day
 * the sect list gained a second entry, and the failure mode is an empty
 * picker after a paid cost — the shape CLAUDE.md's "one question asked in
 * two places" lesson names.
 */
function ashExchangeTargets(
  state: GameState,
  seat: SeatId,
  exchange: { poolCost: number; requiresSect?: Sect[] },
  registry: HandlerRegistry,
): CardInstance[] {
  const want: string[] = exchange.requiresSect ?? [];
  return (getSeat(state, seat).ashHeap ?? []).filter((c) => {
    // "one CARD in your ash heap" reads as a library card: a burnt vampire
    // does not require a sect, it HAS one. Excluded explicitly rather than
    // by the accident that crypt cards have no handler — that is what the
    // granted-action sibling (Lenelle) does, and the two should agree.
    if (c.crypt) return false;
    const sects = registry[c.name]?.requiresSects?.() ?? [];
    return want.length === 0 || sects.some((s) => want.includes(s));
  });
}

/**
 * The two location abilities that fire in windows no other `lockGrant`
 * uses — Cappadocian Crypt's post-action blood and Meditative Grove's
 * frenzy cancel (docs/blood-locations-design.md §5–§6).
 *
 * Grafted onto whatever `abilityOptions`/`useAbility` the type compiler
 * already produced rather than assigning over them: Meditative Grove is
 * ALSO a hunting ground, and clobbering would have silently removed its
 * blood grant. That is the `choiceByKey` lesson, applied before it bit —
 * each clause claims its options by an `act` param and one dispatcher
 * reads the map.
 */
/**
 * "That Methuselah may burn this card by burning the Edge" (Hand
 * Intervention). Its own small graft rather than one more clause in
 * `addLocationAbilities`, whose guard is a second list every clause must
 * join: this one is offered to a seat that does NOT control the card, so
 * the handler opts in with `abilityAnySeat`, and nothing else the card
 * does is asked of a foreign seat. For a seat-level card, `useAbility`'s
 * `owner.seat` is the DECIDING seat — here the chosen one.
 * docs/tremere-antitribu-design.md §10.3
 */
function addChosenSeatEdgeBurn(spec: CardSpec, handler: CardHandler): void {
  if (!spec.permanent?.chosenSeatBurnsForEdge) return;
  const priorOptions = handler.abilityOptions?.bind(handler);
  const priorUse = handler.useAbility?.bind(handler);
  handler.abilityAnySeat = true;
  handler.abilityOptions = (entry, owner, ctx) => {
    const controller = entry.controller ?? owner.seat;
    // The card's other abilities stay the controller's.
    const out = ctx.seat === controller ? (priorOptions?.(entry, owner, ctx) ?? []) : [];
    if (
      entry.chosenSeats?.includes(ctx.seat) &&
      ctx.state.edge === ctx.seat &&
      noTimingWindow(ctx.window)
    ) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:edgeBurn`,
        kind: "useAbility",
        label: `${spec.name}: burn the Edge to burn this card`,
        source: entry.card.id,
        params: { act: "chosenEdgeBurn" },
      });
    }
    return out;
  };
  handler.useAbility = (entry, owner, choice, ops) => {
    if (choice.params["act"] !== "chosenEdgeBurn") {
      priorUse?.(entry, owner, choice, ops);
      return;
    }
    const seat = owner.seat;
    if (!entry.chosenSeats?.includes(seat) || ops.state.edge !== seat) return;
    ops.burnEdge(seat);
    ops.burnPermanent(entry.card.id);
  };
}

/**
 * "Your prey can burn the Edge during your unlock phase to burn 1 blood
 * from Keith" (Keith Moody). A crypt ability another seat uses: the prey
 * is asked in the controller's unlock phase by `nextUnlockAbilitySeat`,
 * which reaches this card only through `abilityAnySeat`. On an attached
 * entry `owner.seat` is the BEARER's seat, not the deciding one, so the
 * prey is re-derived from the bearer's controller rather than read off
 * `owner` (docs/hunting-ground-variants-design.md §1).
 * docs/tremere-antitribu-design.md §10.3
 */
function addPreyEdgeBurn(spec: CardSpec, handler: CardHandler): void {
  const amount = spec.permanent?.preyBurnsEdgeToBurnBlood;
  if (amount === undefined) return;
  const priorOptions = handler.abilityOptions?.bind(handler);
  const priorUse = handler.useAbility?.bind(handler);
  handler.abilityAnySeat = true;
  handler.abilityOptions = (entry, owner, ctx) => {
    const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
    if (!bearer) return [];
    const controller = bearer.controller;
    const out = ctx.seat === controller ? (priorOptions?.(entry, owner, ctx) ?? []) : [];
    if (
      ctx.window === "turn.unlock" &&
      ctx.turnSeat === controller &&
      ctx.seat !== controller &&
      ctx.seat === preyOf(ctx.state, controller) &&
      ctx.state.edge === ctx.seat &&
      // With no blood to lose the burn does nothing, so it is not offered
      // (docs/futile-options-design.md).
      bearer.blood > 0 &&
      !entry.usedThisPhase
    ) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:preyEdgeBurn`,
        kind: "useAbility",
        label: `${spec.name}: burn the Edge to burn ${amount} blood from ${bearer.name}`,
        source: entry.card.id,
        params: { act: "preyEdgeBurn" },
      });
    }
    return out;
  };
  handler.useAbility = (entry, owner, choice, ops) => {
    if (choice.params["act"] !== "preyEdgeBurn") {
      priorUse?.(entry, owner, choice, ops);
      return;
    }
    const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
    if (!bearer) return;
    const prey = preyOf(ops.state, bearer.controller);
    if (ops.state.edge !== prey) return;
    entry.usedThisPhase = true;
    ops.burnEdge(prey);
    ops.emit({ type: "BloodBurned", minion: bearer.id, amount: Math.min(amount, bearer.blood) });
  };
}

function addLocationAbilities(spec: CardSpec, handler: CardHandler): void {
  const perm = spec.permanent;
  const afterBlood = perm?.afterActionBlood;
  const huntBlood = perm?.huntBlood;
  const lockToLock = perm?.lockToLockMinion;
  const frenzy = perm?.frenzyCancel;
  const exchange = perm?.ashExchange;
  const combatEnd = perm?.combatEndGrant;
  const drawBury = perm?.unlockDrawBury;
  const strikeGrant = perm?.grantsStrikePerCombat;
  const vest = perm?.preventByStrikeSource;
  const bleedSale = perm?.discardForBleed;
  const rescue = perm?.torporRescue;
  const transfers = perm?.transferAbilities;
  const handSize = perm?.handSizeLock;
  const payUnlock = perm?.payToUnlock;
  const carry = perm?.carryTransfer;
  const pairPool = perm?.pairForPool;
  const burnTorpid = perm?.burnTorpid;
  const punish = perm?.blockedBleedPunish;
  const unc = perm?.uncontrolled;
  const peek = perm?.cryptPeek;
  const ambush = perm?.preReferendumAmbush;
  const store = perm?.bloodStore;
  /** A blood store that is ALSO a hunting ground (Threestar Cab Company):
   *  its blood to a vampire obeys "a vampire can gain blood from only one
   *  hunting ground card each turn". docs/stores-you-fill-design.md §2 */
  const isHuntingGround = perm?.tags?.includes("huntingGround") === true;
  const offers = store?.offers ?? [];
  if (
    offers.length === 0 &&
    !handSize &&
    !payUnlock &&
    !carry &&
    !pairPool &&
    !perm?.gehennaDraw &&
    !burnTorpid &&
    !punish &&
    !perm?.statics?.lockInsteadOfBlocker &&
    !unc &&
    !afterBlood &&
    // Wave 88: this guard is a SECOND list of the same clauses, and reading
    // the first one is not reading this one — a clause absent here compiles,
    // typechecks and installs no enumerator at all (§5).
    !huntBlood &&
    !lockToLock &&
    !frenzy &&
    !exchange &&
    !combatEnd &&
    !drawBury &&
    !strikeGrant &&
    !vest &&
    !bleedSale &&
    !rescue &&
    !transfers &&
    !peek &&
    !ambush
  ) {
    return;
  }

  const baseOptions = handler.abilityOptions?.bind(handler);
  const baseUse = handler.useAbility?.bind(handler);
  const extraUse: Record<
    string,
    (
      entry: PermanentInPlay,
      owner: { seat: SeatId; minion: MinionId | null },
      choice: Extract<LegalOption, { kind: "useAbility" }>,
      ops: EngineOps,
    ) => void
  > = {};

  if (frenzy) handler.abilityInAsPlayed = true;
  // "ANY Methuselah can …": the options above are built for `ctx.seat`, and
  // without this flag the engine only asks the controller's card at all.
  if (transfers?.burnByAnySeat || transfers?.tutor) handler.abilityAnySeat = true;
  // The pay-to-unlock offer belongs to the BEARER's controller, who is
  // usually not the card's controller — Detection and Children of Osiris are
  // played at somebody else's vampires (docs/pay-to-unlock-design.md §3).
  if (payUnlock) handler.abilityAnySeat = true;
  // "During EACH Methuselah's unlock phase, THAT Methuselah can…" (Blood
  // Trade): one card in one play area, used by everyone in their own phase.
  if (carry?.anySeat === true) handler.abilityAnySeat = true;

  handler.abilityOptions = (entry, owner, ctx) => {
    const out: LegalOption[] = baseOptions ? [...baseOptions(entry, owner, ctx)] : [];
    const controller = entry.controller ?? owner.seat;
    // "ANY Methuselah can … during HIS OR HER influence phase" — offered
    // before the controller gate below, because the whole point of these
    // two is that they are not the controller's (§4, §5). The payer is
    // `ctx.seat`, whose phase it is, and whose transfers and pool are
    // spent — which is why nothing here reads `controller`.
    if (
      (transfers?.burnByAnySeat || transfers?.tutor) &&
      ctx.window === "turn.influence" &&
      ctx.seat === ctx.turnSeat
    ) {
      const tf = ctx.state.frames[0];
      const left = tf?.kind === "turn" ? tf.transfersLeft : 0;
      const payer = getSeat(ctx.state, ctx.seat);
      const burn = transfers.burnByAnySeat;
      // A price you cannot pay is not an option. Paying your last pool is
      // legal and ousts you (p. 9, p. 44; owner ruling 2026-12-05).
      if (burn && left >= burn.transfers && payer.pool >= burn.poolCost) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:burnfor:${ctx.seat}`,
          kind: "useAbility",
          label: `${spec.name}: burn it (${burn.poolCost} pool, ${burn.transfers} transfers)`,
          source: entry.card.id,
          params: { act: "burnByAnySeat", payer: ctx.seat },
        });
      }
      const tutor = transfers.tutor;
      // "…AND remove a vampire in his or her uncontrolled region from the
      // game": one clause, one cost, so it is offered only when both halves
      // can happen — the `cryptDraw` reading, beside it.
      if (tutor && left >= tutor.transfers) {
        for (const u of payer.uncontrolled) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:tutor:${ctx.seat}:${u.card.id}`,
            kind: "useAbility",
            label: `${spec.name}: remove ${u.card.name} to search your library (${tutor.transfers} transfers)`,
            source: entry.card.id,
            params: { act: "tutor", payer: ctx.seat, target: u.card.id },
          });
        }
      }
    }
    // "…may burn 1 blood to unlock" (docs/pay-to-unlock-design.md §3). Built
    // for `ctx.seat` and BEFORE the controller gate: the vampire whose unlock
    // is being bought belongs to the asking Methuselah, not to whoever played
    // the card. Getting this backwards offers the card to nobody, silently.
    if (payUnlock) {
      const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      const who = payUnlock.who;
      const inWindow =
        payUnlock.window === "unlock"
          ? ctx.window === "turn.unlock" && ctx.turnSeat === ctx.seat
          : payUnlock.window === "minion"
            ? ctx.window === "turn.minion" && ctx.turnSeat === ctx.seat
            : ctx.action !== null && ctx.window === "action.effects";
      if (inWindow) {
        // Every arm names who UNLOCKS and who PAYS: the bearer for
        // themselves, each own vampire of a clan for itself (Children of
        // Osiris has no bearer at all), and the bearer for Firebrand's
        // younger anarch.
        const candidates: Array<{ unlocks: MinionState; payer: MinionState }> = [];
        if (who === "bearer") {
          if (bearer && bearer.controller === ctx.seat) {
            candidates.push({ unlocks: bearer, payer: bearer });
          }
        } else if ("clan" in who) {
          for (const m of getSeat(ctx.state, ctx.seat).minions) {
            if (m.clan !== who.clan) continue;
            candidates.push({ unlocks: m, payer: m });
          }
        } else if (bearer && bearer.controller === ctx.seat) {
          for (const m of getSeat(ctx.state, ctx.seat).minions) {
            if (m.id === bearer.id) continue;
            if (m.sect !== who.sect) continue;
            if (who.youngerThanBearer === true && capacityOf(m) >= capacityOf(bearer)) {
              continue;
            }
            candidates.push({ unlocks: m, payer: bearer });
          }
        }
        for (const c of candidates) {
          // Nothing to buy for a vampire who is already unlocked, a vampire
          // in torpor is not ready (p. 6), and a price that cannot be paid
          // is not an option.
          if (!c.unlocks.locked || (c.unlocks.inTorpor && payUnlock.evenInTorpor !== true)) continue;
          if (c.payer.blood < payUnlock.blood) continue;
          const af = ctx.action;
          if (payUnlock.oncePerAction && af && entry.payUnlockAction === af.actionId) continue;
          // "…to unlock AND ATTEMPT TO BLOCK" is only for a vampire that may
          // attempt to block this action: not your own, not past the prey
          // and predator limits [ANK 20180623], not after your seat declined
          // [LSJ 20010714-2]. Asked in state A, as Guard Duty's is. Eternal
          // Vigilance was offered all of these until 0.12.52.
          if (
            payUnlock.andBlock === true &&
            (!af ||
              af.step !== "A" ||
              ctx.blockAttempt ||
              af.pendingAutoBlock ||
              !blockEligibleSeats(ctx.state, af).includes(ctx.seat) ||
              af.declinedBlocks.includes(ctx.seat) ||
              !mayAttemptBlock(ctx.state, af, c.unlocks))
          ) {
            continue;
          }
          // Paying your last pool is legal and ousts you (p. 9, p. 44;
          // owner ruling 2026-12-05).
          const poolPrice = payUnlock.pool ?? 0;
          if (getSeat(ctx.state, ctx.seat).pool < poolPrice) continue;
          const price = [
            ...(payUnlock.blood > 0 ? [`${c.payer.name}: burn ${payUnlock.blood} blood`] : []),
            ...(poolPrice > 0 ? [`burn ${poolPrice} pool`] : []),
          ].join(" and ");
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:payunlock:${c.unlocks.id}`,
            kind: "useAbility",
            label:
              `${price} to unlock ${c.unlocks.name}` +
              (payUnlock.andBlock === true ? " and attempt to block" : ""),
            source: entry.card.id,
            params: { act: "payUnlock", target: c.unlocks.id, payer: c.payer.id },
          });
        }
      }
    }
    // Moving blood and equipment between minions
    // (docs/blood-and-gear-design.md). Before the controller gate, because
    // Blood Trade is used by every Methuselah in their own unlock phase.
    if (carry) {
      const mine = carry.anySeat === true ? ctx.seat : controller;
      const inWindow =
        carry.window === "master"
          ? ctx.window === "turn.master" && ctx.turnSeat === mine
          : ctx.window === "turn.unlock" && ctx.turnSeat === mine;
      // "During X, do Y" is once per phase (p. 16) — and for the cards that
      // lock, the lock says so as well.
      const spent = (entry.phaseUses ?? 0) > 0 || (carry.lock === true && entry.locked);
      if (inWindow && !spent && (carry.anySeat === true || ctx.seat === controller)) {
        const who = carry.who ?? {};
        const eligible = getSeat(ctx.state, mine).minions.filter(
          (m) =>
            // "Ready" only where printed (Cathedral, Spawning Pool) (§6.7).
            (who.ready !== true || isReady(m)) &&
            (who.sect === undefined || m.sect === who.sect) &&
            (who.clan === undefined || m.clan === who.clan),
        );
        if (carry.blood !== undefined) {
          const amount = carry.blood;
          for (const from of eligible) {
            if (from.blood < amount) continue;
            if (carry.toCard === true) {
              out.push({
                id: `ability:${spec.name}:${entry.card.id}:carryblood:${from.id}:card`,
                kind: "useAbility",
                label: `${spec.name}: move ${amount} blood from ${from.name} onto it`,
                source: entry.card.id,
                params: { act: "carryBlood", from: from.id, to: "card" },
              });
              continue;
            }
            // "…to a vampire controlled by ANOTHER Methuselah" (Blood Trade)
            // vs "between any two ready Sabbat YOU control" (Cathedral).
            const targets = carry.crossSeat === true
              ? ctx.state.seats
                  .filter((s) => s.id !== mine && !s.ousted)
                  .flatMap((s) => s.minions)
                  // "…to a vampire controlled by another Methuselah": no
                  // "ready" (§6.7).
                  .filter((m) => m.kind === "vampire")
              : eligible.filter((m) => m.id !== from.id);
            for (const to of targets) {
              // A vampire already at capacity gains nothing: the counter
              // would drain straight back (docs/futile-options-design.md).
              if (to.kind === "vampire" && to.blood >= capacityOf(to)) continue;
              out.push({
                id: `ability:${spec.name}:${entry.card.id}:carryblood:${from.id}:${to.id}`,
                kind: "useAbility",
                label: `${spec.name}: move ${amount} blood from ${from.name} to ${to.name}`,
                source: entry.card.id,
                params: { act: "carryBlood", from: from.id, to: to.id },
              });
            }
          }
        }
        if (carry.equipment === true) {
          for (const from of eligible) {
            for (const p of from.attached) {
              if (!p.tags.includes("weapon") && !p.tags.includes("equipment")) {
                // Equipment is recognised by the entry's own tags; a card
                // with neither tag is a retainer, a title or an action card
                // sitting on the vampire, and none of those transfer.
                if (ctx.registry[p.card.name]?.isEquipment !== true) continue;
              }
              if (!equipmentMovable(from, p)) continue;
              for (const to of eligible) {
                if (to.id === from.id) continue;
                out.push({
                  id: `ability:${spec.name}:${entry.card.id}:carrygear:${p.card.id}:${to.id}`,
                  kind: "useAbility",
                  label: `${spec.name}: move ${p.card.name} from ${from.name} to ${to.name}`,
                  source: entry.card.id,
                  params: { act: "carryGear", card: p.card.id, from: from.id, to: to.id },
                });
              }
            }
          }
        }
      }
    }
    // "If a minion you control blocks a bleed against you, you may lock this
    // card during the SECOND ROUND of the resulting combat…" (The Spawning
    // Pool, docs/blood-and-gear-design.md §4).
    if (punish && !entry.locked && ctx.seat === controller) {
      const cf = ctx.combat;
      const af = ctx.action;
      const held = entry.counters ?? 0;
      if (
        cf !== null &&
        af !== null &&
        held > 0 &&
        cf.round === punish.round &&
        af.actionKind === "bleed" &&
        af.target === controller &&
        findMinion(ctx.state, cf.opposing)?.controller === controller
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:punish`,
          kind: "useAbility",
          label: `${spec.name}: lock it to inflict ${held * punish.perCounter} unpreventable damage`,
          source: entry.card.id,
          params: { act: "punish", target: cf.acting },
        });
      }
    }
    if (ctx.seat !== controller) return out;
    // The uncontrolled region (docs/uncontrolled-graduation-design.md).
    if (unc && ctx.window === "turn.influence" && ctx.turnSeat === controller) {
      const seat = getSeat(ctx.state, controller);
      const grad = unc.graduateChosen;
      const chosen = entry.linkedUncontrolled;
      if (grad && chosen !== undefined && !(grad.lock === true && entry.locked)) {
        // The chosen vampire may have left the region since — a card that
        // names a vampire has to re-ask where they are (a derived read must
        // be TOTAL).
        const still = seat.uncontrolled.some((u) => u.card.id === chosen);
        // "…UNLESS that vampire would contest a vampire in play": a gate on
        // the option, not a no-op on use, so the player is never offered a
        // move that cannot happen (§3).
        const contested =
          grad.notIfContest === true && wouldContestInPlay(ctx.state, chosen);
        if (still && !contested) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:graduate:${chosen}`,
            kind: "useAbility",
            label: `${spec.name}: move ${chosen} to your ready region`,
            source: entry.card.id,
            params: { act: "graduate", target: chosen },
          });
        }
      }
      // "During your influence phase, remove this vampire from the game and
      // move all the blood counters from that vampire to an OLDER vampire in
      // your uncontrolled region" (Social Ladder) — the bearer is the price.
      const spend = unc.spendBearer;
      const bearer = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      if (spend && bearer) {
        for (const u of seat.uncontrolled) {
          if (spend.olderOnly === true && capacityOf(u.card) <= capacityOf(bearer)) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:spendbearer:${u.card.id}`,
            kind: "useAbility",
            label: `${spec.name}: remove ${bearer.name} from the game, moving their blood to ${u.card.name}`,
            source: entry.card.id,
            params: { act: "spendBearer", target: u.card.id },
          });
        }
      }
    }
    // "Lock to get +1 hand size THIS TURN" (Ennoia's Theater) — the card
    // prints no timing restriction, so it is offered wherever its
    // controller has an impulse, like Dreams of the Sphinx's own hand-size
    // "Lock this card and discard TWO COPIES OF THE SAME CARD from your hand
    // to gain 1 pool" (Specialization, docs/hand-churn-design.md §3). One
    // option per NAME the hand holds twice — a question about the hand's
    // shape, and the two copies are chosen for the player because any two
    // copies of one name are the same two cards.
    if (
      pairPool &&
      !entry.locked &&
      ctx.seat === controller &&
      ctx.window === "turn.unlock" &&
      ctx.turnSeat === controller
    ) {
      const hand = getSeat(ctx.state, controller).hand;
      const seen = new Set<string>();
      for (const c of hand) {
        if (seen.has(c.name)) continue;
        if (hand.filter((x) => x.name === c.name).length < 2) continue;
        seen.add(c.name);
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:pairpool:${c.name}`,
          kind: "useAbility",
          label: `${spec.name}: discard two ${c.name} for ${pairPool.pool} pool`,
          source: entry.card.id,
          params: { act: "pairPool", name: c.name },
        });
      }
    }
    // "Lock during your unlock phase to burn a vampire in torpor with no
    // blood" (Crematorium, docs/torpor-prey-design.md §5). ANY Methuselah's
    // torpid vampire: the card names no controller, and a vampire lying empty
    // in torpor is the same target whoever put them there.
    if (
      burnTorpid &&
      !entry.locked &&
      ctx.window === "turn.unlock" &&
      ctx.turnSeat === controller
    ) {
      for (const seat of ctx.state.seats) {
        if (seat.ousted) continue;
        for (const m of seat.minions) {
          if (m.kind !== "vampire" || !m.inTorpor) continue;
          if (burnTorpid.requireNoBlood === true && m.blood > 0) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:burntorpid:${m.id}`,
            kind: "useAbility",
            label: `${spec.name}: lock it to burn ${m.name}`,
            source: entry.card.id,
            params: { act: "burnTorpid", target: m.id },
          });
        }
      }
    }
    // clause (docs/temporary-hand-size-design.md).
    if (handSize && !entry.locked) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:handsize`,
        kind: "useAbility",
        label: `${spec.name}: lock it for +${handSize.amount} hand size this turn`,
        source: entry.card.id,
        params: { act: "handSize" },
      });
    }
    // The Powerbase blood store (docs/blood-banking-locations-design.md §2).
    // "During X, do Y" is once per phase (p. 16) and the offers are an
    // EITHER/OR — Chicago banks a blood or cashes the pile, never both —
    // so one `phaseUses` latch covers the whole set rather than one per
    // offer, which is what the card says.
    if (offers.length > 0 && (entry.phaseUses ?? 0) === 0) {
      const seat = getSeat(ctx.state, controller);
      const tf = ctx.state.frames.find((f) => f.kind === "turn");
      const held = entry.counters ?? 0;
      for (const [i, o] of offers.entries()) {
        const inWindow =
          o.window === "unlock"
            ? ctx.window === "turn.unlock" && ctx.turnSeat === controller
            : o.window === "influence"
              ? ctx.window === "turn.influence" && ctx.turnSeat === controller
              : ctx.window === "turn.master" && ctx.seat === ctx.turnSeat;
        if (!inWindow) continue;
        if (o.usesMasterAction && (tf?.kind !== "turn" || tf.masterActionsLeft <= 0)) continue;
        // "LOCK during … to …" — the lock is the price (Threestar Cab
        // Company). docs/stores-you-fill-design.md §2
        if (o.locks && entry.locked) continue;
        const price = o.poolCost ?? 0;
        // A price you cannot pay is not an option. Paying your last pool
        // for a card that pays you back later is legal, and ousts you now
        // (p. 9, p. 44; owner ruling 2026-12-05).
        if (seat.pool < price) continue;
        if (o.kind === "bankToCard") {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:store:${i}`,
            kind: "useAbility",
            label: `${spec.name}: add ${o.amount} blood from the blood bank`,
            source: entry.card.id,
            params: { act: "bloodStore", offer: String(i) },
          });
        } else if (o.kind === "cardToPool") {
          const take = o.amount === "all" ? held : Math.min(o.amount, held);
          // "Move 2 blood from this card to your pool" on a card holding
          // one moves one — the printed amount is a ceiling, not a
          // requirement — but on an EMPTY card it is worth nothing and
          // spends the phase's one use (docs/futile-options-design.md).
          if (take <= 0) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:store:${i}`,
            kind: "useAbility",
            label: `${spec.name}: move ${take} blood to your pool`,
            source: entry.card.id,
            params: { act: "bloodStore", offer: String(i) },
          });
        } else if (o.kind === "cardToUncontrolled") {
          // "Move ANY AMOUNT of blood from this card to an <clan> in your
          // uncontrolled region" — one option per (vampire, amount). The
          // ceiling is what the vampire can still hold: counters past
          // capacity drain back to the bank the moment they arrive (p. 6),
          // so offering them is offering nothing
          // (docs/futile-options-design.md).
          for (const u of seat.uncontrolled) {
            if (o.clan !== undefined && u.card.clan !== o.clan) continue;
            const room = capacityOf(u.card) - u.counters;
            for (let n = 1; n <= Math.min(held, room); n++) {
              out.push({
                id: `ability:${spec.name}:${entry.card.id}:store:${i}:${u.card.id}:${n}`,
                kind: "useAbility",
                label: `${spec.name}: move ${n} blood to ${u.card.name}`,
                source: entry.card.id,
                params: {
                  act: "bloodStore",
                  offer: String(i),
                  amount: String(n),
                  target: u.card.id,
                },
              });
            }
          }
        } else if (o.kind === "cardToVampire") {
          // "…to a ready vampire you control" (Threestar Cab Company). On a
          // HUNTING GROUND the one-ground-per-vampire rule binds too.
          // docs/stores-you-fill-design.md §2
          if (held <= 0) continue;
          for (const m of seat.minions) {
            if (m.kind !== "vampire" || !isReady(m) || !canGainBlood(m)) continue;
            // "…to a ready Giovanni you control" (Swiss Cut).
            if (o.clan !== undefined && m.clan !== o.clan) continue;
            if (isHuntingGround && m.usedHuntingGroundThisTurn) continue;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:store:${i}:${m.id}`,
              kind: "useAbility",
              label: `${spec.name}: move ${Math.min(o.amount, held)} blood to ${m.name}`,
              source: entry.card.id,
              params: { act: "bloodStore", offer: String(i), target: m.id },
            });
          }
        } else if (o.kind === "cardToBearer") {
          // "…if the vampire with this equipment is ready, you may move 1
          // blood from this card to this vampire" (Cooler). A vampire at
          // capacity would drain it straight back (p. 6), so that is no
          // option (docs/futile-options-design.md). malkavian-design §7
          if (held <= 0 || owner.minion === null) continue;
          const bearer = findMinion(ctx.state, owner.minion);
          if (!bearer || bearer.kind !== "vampire" || !isReady(bearer) || !canGainBlood(bearer)) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:store:${i}`,
            kind: "useAbility",
            label: `${spec.name}: move ${Math.min(o.amount, held)} blood to ${bearer.name}`,
            source: entry.card.id,
            params: { act: "bloodStore", offer: String(i) },
          });
        } else if (o.kind === "poolToCard") {
          // "…move 1 counter from your pool to this card" (Grand Temple of
          // Set). Never your last pool (p. 6). §3
          if (seat.pool - price <= o.amount) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:store:${i}`,
            kind: "useAbility",
            label: `${spec.name}: move ${o.amount} pool to this card`,
            source: entry.card.id,
            params: { act: "bloodStore", offer: String(i) },
          });
        } else if (o.kind === "burnToSteal") {
          // "Lock and burn X counters … to steal a vampire controlled by your
          // PREY with capacity LESS THAN X" — X = capacity + 1, the smallest
          // that takes it; more buys nothing. §3
          const prey = preyOf(ctx.state, controller);
          const preySeat = ctx.state.seats.find((s) => s.id === prey);
          for (const m of preySeat?.minions ?? []) {
            if (m.kind !== "vampire") continue;
            const x = capacityOf(m) + 1;
            if (x > held) continue;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:store:${i}:${m.id}`,
              kind: "useAbility",
              label: `${spec.name}: burn ${x} counters to steal ${m.name}`,
              source: entry.card.id,
              params: { act: "bloodStore", offer: String(i), target: m.id, amount: String(x) },
            });
          }
        } else {
          // "Move up to N pool to this card and add 1 blood from the blood
          // bank for each pool you move" — one option per amount, since
          // the choice of how much is the player's.
          for (let n = 1; n <= o.max; n++) {
            if (seat.pool - price <= n) break;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:store:${i}:${n}`,
              kind: "useAbility",
              label: `${spec.name}: move ${n} pool here and match it from the bank`,
              source: entry.card.id,
              params: { act: "bloodStore", offer: String(i), amount: String(n) },
            });
          }
        }
      }
    }
    // "Lock to give a vampire who successfully hunts an additional blood from
    // the blood bank" (Inbase Discotek) and "Lock WHEN an anarch ANNOUNCES a
    // hunting action" (Hospital Food) — one clause, two windows, because the
    // moment the lock is spent is the difference between the cards.
    // docs/hunt-payouts-design.md §2
    if (huntBlood && !entry.locked && ctx.action !== null) {
      const af = ctx.action;
      const hunter = af.actionKind === "hunt" ? findMinion(ctx.state, af.acting) : null;
      const window =
        huntBlood.when === "success" ? "action.afterResolution" : "action.announce";
      // `resolvedSuccess` is OPTIONAL, not nullable: it is absent until the
      // action resolves, so "not yet resolved" is `undefined` and a `=== null`
      // test is false at every moment of the action's life.
      const timing =
        huntBlood.when === "success"
          ? af.resolvedSuccess === true
          : af.resolvedSuccess === undefined;
      const ok =
        ctx.window === window &&
        timing &&
        hunter !== null &&
        hunter.kind === "vampire" &&
        (huntBlood.sect === undefined || hunter.sect === huntBlood.sect) &&
        // A full vampire gains nothing and this costs a lock
        // (docs/futile-options-design.md). At ANNOUNCEMENT the hunt has not
        // paid out yet, so the room is measured against what the hunt itself
        // will put on: that is the honest read of "an ADDITIONAL blood".
        (huntBlood.when === "success"
          ? canGainBlood(hunter)
          : hunter.blood + huntAmountFor(ctx.state, hunter) < capacityOf(hunter));
      if (ok && hunter) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:huntBlood:${hunter.id}`,
          kind: "useAbility",
          label: `${spec.name}: ${hunter.name} gains ${huntBlood.amount} additional blood${
            huntBlood.when === "announce" ? " if the hunt succeeds" : ""
          }`,
          source: entry.card.id,
          params: { act: "huntBlood", target: hunter.id },
        });
      }
    }
    // "You can lock this location to lock a Toreador. If you control the
    // Prince of Paris, … a minion" (The Louvre). No printed timing, read the
    // Dreams of the Sphinx way: the controller's own turn phases, plus any
    // action's impulse windows — its own actions included, because locking a
    // would-be BLOCKER before blocks are declared is what the card is for
    // (a locked minion cannot block, p. 25). It locks itself on use, so the
    // re-offering windows cannot be farmed.
    // docs/stealable-locations-design.md §3
    if (lockToLock && !entry.locked && ctx.seat === controller) {
      if (noTimingWindow(ctx.window)) {
        const widened =
          lockToLock.anyMinionIfTitle !== undefined &&
          getSeat(ctx.state, controller).minions.some(
            (m) =>
              m.kind === "vampire" &&
              m.title === lockToLock.anyMinionIfTitle!.title &&
              m.titleCity === lockToLock.anyMinionIfTitle!.city,
          );
        for (const s of ctx.state.seats) {
          if (s.ousted) continue;
          for (const m of s.minions) {
            // Locking a locked minion changes nothing and costs the location
            // (docs/futile-options-design.md). A TORPID one is not futile:
            // its abilities work in torpor [LSJ 20011022], and a lock denies
            // the ones that lock it (§6.7).
            if (m.locked) continue;
            if (!widened && m.clan !== lockToLock.clan) continue;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:lockMinion:${m.id}`,
              kind: "useAbility",
              label: `${spec.name}: lock ${m.name} (${s.id})`,
              source: entry.card.id,
              params: { act: "lockToLockMinion", target: m.id },
            });
          }
        }
      }
    }
    if (afterBlood && ctx.window === "action.afterResolution" && !entry.locked) {
      const af = ctx.action;
      const card = af?.card;
      const ok =
        af !== null &&
        (!afterBlood.successOnly || af.resolvedSuccess === true) &&
        (() => {
          // "requiring Hecata OR Oblivion [obl]" — either list matching is
          // enough, which is what the card says. The clan half is asked of
          // the ACTION: a granted one requires the clans its grant lists
          // [LSJ 20080604]. A grant lists no discipline, so that half needs
          // a card. docs/granted-action-requirements-design.md §3.3
          const clans = actionRequiresClans(af, ctx.registry);
          const disc = card
            ? (ctx.registry[card.instance.name]?.requiresDisciplines?.(
                card.mode,
                card.params["variant"],
              ) ?? [])
            : [];
          return (
            (afterBlood.requiresClan ?? []).some((c) => clans.includes(c)) ||
            (afterBlood.requiresDiscipline ?? []).some((d) => disc.includes(d))
          );
        })();
      if (ok) {
        for (const m of getSeat(ctx.state, controller).minions) {
          // "a Hecata you control" — no "ready" (§6.7).
          if (m.kind !== "vampire") continue;
          // A full vampire gains nothing, and this ability locks the card
          // to use (docs/futile-options-design.md).
          if (!canGainBlood(m)) continue;
          if (afterBlood.clan !== undefined && m.clan !== afterBlood.clan) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:blood:${m.id}`,
            kind: "useAbility",
            label: `${spec.name}: ${m.name} gains ${afterBlood.amount} blood`,
            source: entry.card.id,
            params: { act: "afterActionBlood", target: m.id },
          });
        }
      }
    }
    // "Lock this location and burn N pool during your unlock phase to
    // exchange one card from your hand for one card in your ash heap
    // requiring an Anarch" — ONE option, then two card pickers
    // (docs/cheap-tail-design.md §1, rewritten 2026-09-21).
    //
    // It used to be one option per (hand card, ash-heap card) PAIR, which
    // is a true reading of "a single decision" and an unreadable menu: a
    // seven-card hand and four Anarch cards in the heap drew
    // twenty-eight lines of "swap X for Y" onto the card, all alike.
    // The pair is now assembled from two choice frames — take first, then
    // pay — so each half is asked as a grid of card images, which is what
    // the ash heap needs to be readable at all (owner request).
    if (
      exchange &&
      ctx.window === "turn.unlock" &&
      ctx.turnSeat === controller &&
      !entry.locked &&
      getSeat(ctx.state, controller).pool >= exchange.poolCost &&
      // BOTH halves must be payable before the cost is. The cost is paid
      // on activation and the pickers cannot be declined, so an offer with
      // an empty hand or an empty heap would be a pool burned for nothing
      // (docs/futile-options-design.md).
      getSeat(ctx.state, controller).hand.length > 0 &&
      ashExchangeTargets(ctx.state, controller, exchange, ctx.registry).length > 0
    ) {
      out.push({
        id: `ability:${spec.name}:${entry.card.id}:exchange`,
        kind: "useAbility",
        label: `${spec.name}: exchange a card with your ash heap`,
        source: entry.card.id,
        params: { act: "ashExchange" },
      });
    }
    // "Lock this location before range is determined to end a combat
    // involving an <X> you control and ANOTHER <X>" — both combatants
    // must qualify, and one must be the controller's (§1).
    if (combatEnd && ctx.window === "combat.beforeRange" && !entry.locked) {
      const cf = ctx.combat;
      const a = cf ? findMinion(ctx.state, cf.acting) : null;
      const b = cf ? findMinion(ctx.state, cf.opposing) : null;
      const bearer = owner.minion ? findMinion(ctx.state, owner.minion) : null;
      // Garibaldi: BOTH combatants of the named sect, one of them yours.
      const bySect =
        combatEnd.sect !== undefined &&
        a?.sect === combatEnd.sect &&
        b?.sect === combatEnd.sect &&
        (a.controller === controller || b.controller === controller);
      // Tommaso: one combatant is a TAGGED minion you control; the other
      // side is unconstrained, because the card names only the ally.
      const byTag =
        combatEnd.ownMinionTags !== undefined &&
        [a, b].some(
          (m) =>
            m !== null &&
            m.controller === controller &&
            combatEnd.ownMinionTags!.some((t) => minionHasTag(m, t)),
        );
      // Savannah: "a combat involving an ACTING VAMPIRE YOU CONTROL" — the
      // acting side is mine and the other side is unconstrained.
      const byActing =
        combatEnd.ownActing === true && a !== null && a.controller === controller;
      const affordable =
        combatEnd.bloodCost === undefined ||
        (bearer !== null && bearer.blood >= combatEnd.bloodCost);
      const readyOk =
        !combatEnd.requiresBearerReady || (bearer !== null && isReady(bearer));
      if (
        (bySect || byTag || byActing) &&
        affordable &&
        readyOk &&
        !(combatEnd.oncePerTurn && entry.usedThisTurn)
      ) {
        if (combatEnd.lockOtherLocation === true) {
          // "You may lock ANY OTHER UNIQUE LOCATION YOU CONTROL to …": the
          // price is a different card's lock, so it is one option per
          // candidate and the chosen card rides in the id. A seat with no
          // other unlocked unique location cannot pay, and is offered
          // nothing at all.
          for (const p of getSeat(ctx.state, controller).permanents) {
            if (p.card.id === entry.card.id) continue;
            if (p.locked) continue;
            if (!p.tags.includes("location")) continue;
            if (ctx.registry[p.card.name]?.isUnique !== true) continue;
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:endcombat:${p.card.id}`,
              kind: "useAbility",
              label: `${spec.name}: lock ${p.card.name} to end this combat`,
              source: entry.card.id,
              params: { act: "endCombat", lock: p.card.id },
            });
          }
        } else {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:endcombat`,
            kind: "useAbility",
            label:
              combatEnd.bloodCost !== undefined
                ? `${spec.name}: burn ${combatEnd.bloodCost} blood to end this combat`
                : `${spec.name}: lock to end this combat`,
            source: entry.card.id,
            params: { act: "endCombat" },
          });
        }
      }
    }
    // "When a vampire you control blocks a <sect> vampire, you may lock THIS
    // CARD instead of locking the blocking vampire" (Elysium: Sforzesco
    // Castle). Offered in the first window of the resulting combat, where the
    // blocker's controller has an impulse: block resolution is not a decision
    // point, so the lock is TRADED BACK rather than skipped — same end state,
    // and the log says what happened (docs/lock-as-price-design.md §2).
    const sub = entry.statics.lockInsteadOfBlocker;
    if (sub && ctx.window === "combat.beforeRange" && !entry.locked) {
      const cf = ctx.combat;
      const acting = cf ? findMinion(ctx.state, cf.acting) : null;
      const blocker = cf ? findMinion(ctx.state, cf.opposing) : null;
      if (
        acting?.sect === sub.sect &&
        blocker !== null &&
        blocker.controller === controller &&
        blocker.locked
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:lockinstead:${blocker.id}`,
          kind: "useAbility",
          label: `${spec.name}: lock it instead of ${blocker.name}`,
          source: entry.card.id,
          params: { act: "lockInstead", target: blocker.id },
        });
      }
    }
    // "If the bearer is ready during your unlock phase, you can draw up to
    // N cards without discarding…" — one option per count (§5).
    if (drawBury && ctx.window === "turn.unlock" && ctx.turnSeat === controller) {
      const bearer = owner.minion ? findMinion(ctx.state, owner.minion) : null;
      const seat = getSeat(ctx.state, controller);
      if (bearer && isReady(bearer) && !entry.usedThisPhase) {
        const most = Math.min(drawBury.max, seat.library.length);
        for (let x = 1; x <= most; x++) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:drawbury:${x}`,
            kind: "useAbility",
            label: `${spec.name}: draw ${x}, then bury ${x}`,
            source: entry.card.id,
            params: { act: "drawBury", x: String(x) },
          });
        }
      }
    }
    // "Once each combat, this Ravnos can strike: dodge" (Treasured
    // Samadji) — equipment granting a SPECIFIED strike (§7).
    if (
      strikeGrant &&
      ctx.window === "combat.chooseStrike" &&
      owner.minion &&
      !ctx.combat?.handStrikesOnly // Immortal Grapple bars a dodge too
    ) {
      const cf = ctx.combat;
      const bearer = findMinion(ctx.state, owner.minion);
      const side =
        cf && cf.acting === owner.minion
          ? ("acting" as const)
          : cf && cf.opposing === owner.minion
            ? ("opposing" as const)
            : null;
      const chooser = cf && cf.strikes.acting === null ? "acting" : "opposing";
      if (
        cf &&
        side &&
        bearer &&
        chooser === side &&
        cf.strikes[side] === null &&
        (strikeGrant.clan === undefined || bearer.clan === strikeGrant.clan) &&
        // A price the bearer cannot pay is not an option (Agnieszka).
        bearer.blood >= (strikeGrant.bloodCost ?? 0) &&
        !cf.usedThisCombat.includes(entry.card.id) &&
        !(cf.grantedStrikes?.[side] ?? []).some((g) => g.kind === strikeGrant.kind)
      ) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:grantstrike`,
          kind: "useAbility",
          label: `${spec.name}: strike ${strikeGrant.kind}`,
          source: entry.card.id,
          params: { act: "grantStrike" },
        });
      }
    }
    // "Lock this card and burn 1 pool OR 1 blood from a ready <clan> you
    // control during your master phase to move a <clan> from torpor to
    // THEIR CONTROLLER's ready region" (Chantry, §4).
    if (
      rescue &&
      ctx.window === "turn.master" &&
      ctx.turnSeat === controller &&
      !entry.locked
    ) {
      // The payment is a CHOICE: the pool, or any one ready clansman with
      // blood — one option per way of paying (the paymentSplits shape).
      const payers: string[] = [];
      if (getSeat(ctx.state, controller).pool >= 1) payers.push("pool");
      for (const m of getSeat(ctx.state, controller).minions) {
        if (m.kind === "vampire" && m.clan === rescue.clan && isReady(m) && m.blood >= 1) {
          payers.push(m.id);
        }
      }
      // "A <clan>" — ANY Methuselah's, which is what makes the card
      // interesting; filtering to your own would silently narrow it.
      for (const s of ctx.state.seats) {
        if (s.ousted) continue;
        for (const t of s.minions) {
          if (t.kind !== "vampire" || !t.inTorpor || t.clan !== rescue.clan) continue;
          for (const pay of payers) {
            out.push({
              id: `ability:${spec.name}:${entry.card.id}:rescue:${t.id}:${pay}`,
              kind: "useAbility",
              label: `${spec.name}: free ${t.name} (pay ${pay === "pool" ? "1 pool" : `1 blood from ${pay}`})`,
              source: entry.card.id,
              params: { act: "torporRescue", target: t.id, pay },
            });
          }
        }
      }
    }

    // "You can use N transfers to …" — both clauses are influence-phase
    // abilities, because transfers are (§2).
    if (transfers && ctx.window === "turn.influence" && ctx.turnSeat === controller) {
      const tf = ctx.state.frames[0];
      const left = tf?.kind === "turn" ? tf.transfersLeft : 0;
      const seat = getSeat(ctx.state, controller);
      const draw = transfers.cryptDraw;
      // "Draw 1 card from your crypt AND THEN remove a crypt card in your
      // uncontrolled region" is ONE clause with one cost, so it is
      // offered only when both halves can happen.
      if (draw && left >= draw.transfers && seat.crypt.length > 0) {
        for (const u of seat.uncontrolled) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:cryptdraw:${u.card.id}`,
            kind: "useAbility",
            label: `${spec.name}: draw from your crypt, removing ${u.card.name} (${draw.transfers} transfer)`,
            source: entry.card.id,
            params: { act: "cryptDraw", target: u.card.id },
          });
        }
      }
      // "WHILE ANTONIO IS READY, you can use 4 transfers to search …" —
      // offered on the transfers and the vampire alone: what the library
      // holds is hidden until it is searched, and finding nothing is an
      // answer (p. 48), the Inconnu Tutelage reading.
      const fetch = transfers.fetchAlly;
      const fetcher = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
      if (fetch && left >= fetch.transfers && fetcher && isReady(fetcher)) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:fetchally`,
          kind: "useAbility",
          label: `${spec.name}: search for a ${fetch.tag} ally (${fetch.transfers} transfers)`,
          source: entry.card.id,
          params: { act: "fetchAlly" },
        });
      }
      const cash = transfers.cashOut;
      if (cash && left >= cash.transfers) {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:cashout`,
          kind: "useAbility",
          label: `${spec.name}: burn it for ${cash.gainPool} pool (${cash.transfers} transfers)`,
          source: entry.card.id,
          params: { act: "cashOut" },
        });
      }
      // "Lock during your influence phase to get +1 transfer" — gaining,
      // not spending, so there is no `left` gate; the lock is the limit
      // (§2). "Can be used AT ANY MOMENT during the influence phase to get
      // the additional transfer" [RTR 20180303].
      const gain = transfers.gain;
      if (gain && !(gain.lock === true && entry.locked)) {
        const edgeOk = gain.burnEdge !== true || ctx.state.edge === controller;
        if (edgeOk) {
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:gaintransfers`,
            kind: "useAbility",
            label:
              `${spec.name}: ${gain.lock ? "lock" : "use"} it` +
              `${gain.burnEdge ? " and burn the Edge" : ""} for +${gain.transfers} transfer` +
              `${gain.transfers === 1 ? "" : "s"}`,
            source: entry.card.id,
            params: { act: "gainTransfers" },
          });
        }
      }
    }

    // "If a political action is successful, BEFORE THE REFERENDUM, you
    // can lock this location and a ready unlocked <sect> vampire you
    // control to have that vampire enter combat with the acting vampire"
    // (Yawp Court, §5). Its own window since 0.11.61: the after-resolution
    // one comes AFTER the referendum now (docs/hand-rush-design.md §5.3).
    if (
      ambush &&
      ctx.window === "action.beforeReferendum" &&
      ctx.seat === controller &&
      !entry.locked
    ) {
      const af = ctx.action;
      const target = af ? findMinion(ctx.state, af.acting) : null;
      // "If a POLITICAL ACTION is successful" — a referendum is pending
      // either because a card in play granted the action
      // (`referendumSource`) or because the card played from hand is a
      // political action, which is what `finishAction` itself asks. The
      // first gate written here checked only the former and so never
      // fired for the ordinary case.
      // Truthiness, not `!== null`: the frame spread OMITS the field when
      // there is no source, so it is `undefined` — and `undefined !== null`
      // is true, which made this gate pass for every action including a
      // plain bleed. Caught by the negative test.
      const referendumPending =
        !!af &&
        (!!af.referendumSource ||
          (!!af.card && !!ctx.registry[af.card.instance.name]?.isPoliticalAction));
      // "Your minions cannot enter combat with other minions you control"
      // (p. 28) — so not on your own political action.
      if (
        af &&
        af.resolvedSuccess === true &&
        referendumPending &&
        target &&
        target.controller !== controller
      ) {
        for (const m of getSeat(ctx.state, controller).minions) {
          if (m.kind !== "vampire" || m.sect !== ambush.sect) continue;
          if (!isReady(m) || m.locked || m.id === target.id) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:ambush:${m.id}`,
            kind: "useAbility",
            label: `${spec.name}: ${m.name} ambushes ${target.name} before the referendum`,
            source: entry.card.id,
            params: { act: "ambush", minion: m.id },
          });
        }
      }
    }

    // "During a bleed action, a <clan> you control can discard a combat
    // card to get +1 bleed" (Haqim's Law: Retribution, §4).
    if (bleedSale && ctx.action) {
      const af = ctx.action;
      const actor = findMinion(ctx.state, af.acting);
      if (
        af.actionKind === "bleed" &&
        actor &&
        actor.controller === controller &&
        (bleedSale.clan === undefined || actor.clan === bleedSale.clan)
      ) {
        for (const c of getSeat(ctx.state, controller).hand) {
          const types = ctx.registry[c.name]?.costTypes?.(null) ?? [];
          if (!types.some((t) => bleedSale.cardTypes.includes(t))) continue;
          out.push({
            id: `ability:${spec.name}:${entry.card.id}:bleedsale:${c.id}`,
            kind: "useAbility",
            label: `${spec.name}: discard ${c.name} for +${bleedSale.amount} bleed`,
            source: entry.card.id,
            params: { act: "bleedSale", card: c.id },
          });
        }
      }
    }
    // "Once each combat, the bearer can prevent N damage from GUN
    // strikes or M from any other source" (Kevlar Vest, §5).
    if (vest && ctx.window === "combat.damageResolution" && owner.minion) {
      const cf = ctx.combat;
      const pd = cf?.pendingDamage[0];
      // "…from an OPPOSING MINION'S STRIKE" (Lodin): the item's source is
      // the other combatant. `source` is null for environmental damage and
      // for a striker's damage to itself.
      const sourceOk =
        !vest.opposingStrikesOnly || (pd?.source != null && pd.source !== owner.minion);
      if (
        cf &&
        pd &&
        sourceOk &&
        pd.minion === owner.minion &&
        !cf.usedThisCombat.includes(entry.card.id)
      ) {
        const amount = pd.fromGun ? vest.fromGun : vest.otherwise;
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:vest`,
          kind: "useAbility",
          label: `${spec.name}: prevent ${amount} damage`,
          source: entry.card.id,
          params: { act: "vest", amount: String(amount) },
        });
      }
    }
    if (frenzy && ctx.window === "card.asPlayed" && !entry.locked) {
      const play = ctx.pendingCard;
      const cf = ctx.combat;
      const offerCancel = (): void => {
        out.push({
          id: `ability:${spec.name}:${entry.card.id}:cancel`,
          kind: "useAbility",
          label: `${spec.name}: cancel ${play?.card.name ?? "the card"}`,
          source: entry.card.id,
          params: { act: "frenzyCancel" },
        });
      };
      const shielded = (id: string): boolean => {
        const m = findMinion(ctx.state, id);
        return !!m && m.controller === controller && (frenzy.clan === undefined || m.clan === frenzy.clan);
      };
      if (play && play.isFrenzy && play.asAction) {
        // A frenzy ACTION card "is played on" the minions it names as it is
        // played: the vampire Enrage goes on, the vampire Deep Song
        // superior enters combat with, any minion Bloodlust chooses (owner
        // ruling 2026-10-28, docs/bearer-rush-grants-design.md §5). All are
        // fixed before the as-played window opens (p. 25).
        const named = [play.params["target"] ?? "", ...(play.params["chosen"] ?? "").split(",")];
        if (named.some((id) => id !== "" && shielded(id))) offerCancel();
      } else if (play && play.isFrenzy && cf && play.minion === null) {
        // A frenzy MASTER has no playing minion: it names the vampire it is
        // put on (Rötschreck). docs/commons-design.md §4.1
        const named = play.params["target"] ?? "";
        if (named !== "" && shielded(named)) offerCancel();
      } else if (play && play.isFrenzy && cf) {
        // Which combatant the frenzy card is used ON, derived from its
        // own mode's effects — the query the round-recurring wave built
        // for Tranquility Shield's immunity (§6).
        const playerSide = play.minion === cf.acting ? "acting" : "opposing";
        const other = playerSide === "acting" ? "opposing" : "acting";
        const target = play.frenzyOnOpponent ? other : playerSide;
        const victim = target === "acting" ? cf.acting : cf.opposing;
        if (shielded(victim)) offerCancel();
      }
    }
    return out;
  };

  if (afterBlood) {
    extraUse["afterActionBlood"] = (entry, _owner, choice, ops) => {
      const target = choice.params["target"];
      if (!target) throw new Error(`${spec.name}: no blood target`);
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.emit({ type: "BloodGained", minion: target, amount: afterBlood.amount });
    };
  }
  if (lockToLock) {
    extraUse["lockToLockMinion"] = (entry, _owner, choice, ops) => {
      const target = choice.params["target"];
      if (!target) throw new Error(`${spec.name}: no minion to lock`);
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      // TOTAL read: nothing moves between offer and use today, but a lock
      // that throws on a vanished minion is the bug the next card finds.
      const m = findMinion(ops.state, target);
      if (m && !m.locked) ops.emit({ type: "MinionLocked", minion: m.id });
    };
  }
  if (huntBlood) {
    extraUse["huntBlood"] = (entry, _owner, choice, ops) => {
      const target = choice.params["target"];
      if (!target) throw new Error(`${spec.name}: no hunt-blood target`);
      // The lock is paid either way. What differs is WHEN the blood lands:
      // after a hunt that has already succeeded, or on the action frame, to be
      // collected only if the announced hunt gets there.
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      if (huntBlood.when === "success") {
        ops.emit({ type: "BloodGained", minion: target, amount: huntBlood.amount });
      } else {
        ops.addHuntBonusBlood(target, huntBlood.amount);
      }
    };
  }
  if (offers.length > 0) {
    extraUse["bloodStore"] = (entry, owner, choice, ops) => {
      const o = offers[Number(choice.params["offer"] ?? "-1")];
      if (!o) throw new Error(`${spec.name}: no blood-store offer`);
      const controller = entry.controller ?? owner.seat;
      entry.phaseUses = (entry.phaseUses ?? 0) + 1;
      if (o.usesMasterAction) ops.spendMasterAction();
      if (o.poolCost) ops.emit({ type: "PoolBurned", seat: controller, amount: o.poolCost });
      if (o.kind === "bankToCard") {
        ops.addCounters(entry.card.id, o.amount);
      } else if (o.kind === "cardToPool") {
        const held = entry.counters ?? 0;
        const take = o.amount === "all" ? held : Math.min(o.amount, held);
        ops.removeCounters(entry.card.id, take);
        ops.emit({ type: "PoolGained", seat: controller, amount: take });
      } else if (o.kind === "cardToUncontrolled") {
        const n = Number(choice.params["amount"] ?? "0");
        const target = choice.params["target"];
        if (!target || n <= 0) return;
        // The counters MOVE: off the card, onto the vampire. Read now
        // rather than trusted from enumeration — a card's counters can
        // change between the option being offered and this line.
        const take = Math.min(n, entry.counters ?? 0);
        if (take <= 0) return;
        ops.removeCounters(entry.card.id, take);
        ops.emit({
          type: "UncontrolledBloodAdded",
          seat: controller,
          minion: target,
          amount: take,
        });
      } else if (o.kind === "cardToVampire") {
        const target = choice.params["target"];
        const m = target ? findMinion(ops.state, target) : null;
        const take = Math.min(o.amount, entry.counters ?? 0);
        if (m && take > 0) {
          ops.removeCounters(entry.card.id, take);
          ops.emit({ type: "BloodGained", minion: m.id, amount: take });
          // A hunting ground's blood uses up the vampire's one ground a turn.
          if (isHuntingGround) ops.emit({ type: "HuntingGroundUsed", minion: m.id });
        }
      } else if (o.kind === "cardToBearer") {
        // To the vampire the card sits on, read now: it may have moved.
        const m = owner.minion !== null ? findMinion(ops.state, owner.minion) : null;
        const take = Math.min(o.amount, entry.counters ?? 0);
        if (m && take > 0) {
          ops.removeCounters(entry.card.id, take);
          ops.emit({ type: "BloodGained", minion: m.id, amount: take });
        }
      } else if (o.kind === "poolToCard") {
        ops.emit({ type: "PoolBurned", seat: controller, amount: o.amount });
        ops.addCounters(entry.card.id, o.amount);
      } else if (o.kind === "burnToSteal") {
        const target = choice.params["target"];
        const x = Number(choice.params["amount"] ?? "0");
        const m = target ? findMinion(ops.state, target) : null;
        // Read now: the counters and the vampire can both have changed.
        if (m && x > 0 && (entry.counters ?? 0) >= x) {
          ops.removeCounters(entry.card.id, x);
          ops.changeMinionControl(m.id, controller);
        }
      } else {
        const n = Number(choice.params["amount"] ?? "0");
        ops.emit({ type: "PoolBurned", seat: controller, amount: n });
        // The pool moved sits on the card as a counter alongside the blood
        // the bank matches it with — p. 5, they are the same counter.
        ops.addCounters(entry.card.id, n * 2);
      }
      // "LOCK during … to …" — paid on use (§2).
      if (o.locks) ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      settleBloodStore(spec, entry, ops);
    };
  }
  if (frenzy) {
    extraUse["frenzyCancel"] = (entry, _owner, _choice, ops) => {
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      // "(cost is still paid)" — no refund, the flag Sudden Reversal
      // already distinguishes. An ACTION card has paid nothing yet (p. 27)
      // and a cancelled one would pay nothing at all (p. 16); the Grove's
      // text says it still does, and card text wins (p. 16).
      ops.payPendingActionCost();
      ops.cancelPendingCard(false);
    };
  }
  if (exchange) {
    extraUse["ashExchange"] = (entry, owner, _choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      // THE COST IS PAID ON ACTIVATION, and the two pickers that follow
      // cannot be declined: "you can lock this location and burn 1 pool
      // TO exchange…" makes the lock and the pool the price of asking, not
      // of the answer. Which is why the option is only offered when both
      // halves have something to pick (the gate in `abilityOptions`).
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.emit({ type: "PoolBurned", seat: controller, amount: exchange.poolCost });
      // TAKE FIRST, THEN PAY (owner request, 2026-09-21): the retrieval is
      // what the player is deciding — which card to give up only makes
      // sense once they know what they are getting. Nothing can move
      // between the two: a choice frame has no impulse cycle and nobody
      // else is asked anything (docs/choice-frames-design.md §3).
      ops.raiseChoice({
        seat: controller,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "ashExchangeTake",
        optional: false,
      });
    };
    // The two pickers, grafted onto whatever choice handling the type
    // compiler already produced — the reason this whole function is
    // written that way, and this card is a MASTER, so `compileMasterCard`
    // has already installed its own dispatcher.
    //
    // Both are answered as a GRID OF CARD IMAGES with no work here: the
    // engine backfills `answerChoice.card` from any param that names a
    // card, and the table draws a picker whenever an answer names one
    // (`withPickedCardName`, render.ts §picks). So the picked card — and
    // only the picked card — must be the card named in the option's own
    // params; the take id rides on the FRAME instead of on the give
    // option, or the second picker would show the first picker's answer.
    const priorExchangeOptions = handler.choiceOptions?.bind(handler);
    const priorExchangeApply = handler.applyChoice?.bind(handler);
    handler.choiceOptions = (frame, state, registry) => {
      if (frame.key === "ashExchangeTake") {
        return ashExchangeTargets(state, frame.seat, exchange, registry).map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:ashExchangeTake:${c.id}`,
          kind: "answerChoice" as const,
          label: `Take ${c.name} from your ash heap`,
          params: { take: c.id },
        }));
      }
      if (frame.key === "ashExchangeGive") {
        return getSeat(state, frame.seat).hand.map((c) => ({
          id: `choice:${spec.name}:${frame.cardId}:ashExchangeGive:${c.id}`,
          kind: "answerChoice" as const,
          label: `Give up ${c.name}`,
          params: { give: c.id },
        }));
      }
      return priorExchangeOptions ? priorExchangeOptions(frame, state, registry) : [];
    };
    handler.applyChoice = (frame, choice, ops) => {
      if (frame.key === "ashExchangeTake") {
        const take = choice.params["take"];
        if (!take) return;
        ops.raiseChoice({
          seat: frame.seat,
          cardName: spec.name,
          cardId: frame.cardId,
          key: "ashExchangeGive",
          params: { take },
          optional: false,
        });
        return;
      }
      if (frame.key === "ashExchangeGive") {
        // The hand card goes to the ash heap and the ash-heap card comes
        // back: an EXCHANGE, so no replacement draw either way.
        //
        // Guarded although the give was picked out of the hand a moment
        // ago and nothing was asked in between: a derived read must be
        // TOTAL, and the granted-action twin (Lenelle, who fixes both
        // cards at announcement) needs the guard for real. A guard on one
        // path and not on its twin is how these two would drift apart.
        const give = choice.params["give"];
        if (!give || !getSeat(ops.state, frame.seat).hand.some((c) => c.id === give)) return;
        ops.discardFromHand(frame.seat, give, false);
        // Give first, then take: two moves in the same ash heap, and the
        // card arriving is not the card leaving, so the order is only
        // about what the log reads like.
        const take = frame.params["take"];
        if (take) ops.takeFromAshHeap(frame.seat, take);
        return;
      }
      priorExchangeApply?.(frame, choice, ops);
    };
  }
  if (rescue) {
    extraUse["torporRescue"] = (entry, owner, choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      const pay = choice.params["pay"];
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      if (pay === "pool") ops.emit({ type: "PoolBurned", seat: controller, amount: 1 });
      else if (pay) ops.emit({ type: "BloodBurned", minion: pay, amount: 1 });
      // `LeftTorpor` returns the minion to THEIR OWN controller's ready
      // region, which is what the card says (§4).
      ops.emit({ type: "LeftTorpor", minion: choice.params["target"]! });
    };
  }
  if (transfers) {
    extraUse["cryptDraw"] = (entry, owner, choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      ops.spendTransfers(transfers.cryptDraw!.transfers);
      ops.drawFromCrypt(controller);
      // REMOVAL, not burning (p. 16) — the two are different fates, and
      // the target is in the UNCONTROLLED region, not in play.
      ops.removeUncontrolledFromGame(controller, choice.params["target"]!);
    };
    extraUse["fetchAlly"] = (entry, owner, _choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      ops.spendTransfers(transfers.fetchAlly!.transfers);
      ops.raiseChoice({
        seat: controller,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "fetchAlly",
        // NOT optional: the library shuffle rides on the answer, and
        // "find nothing" is one (p. 48).
        optional: false,
      });
    };
    extraUse["cashOut"] = (entry, owner, _choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      ops.spendTransfers(transfers.cashOut!.transfers);
      ops.emit({ type: "PoolGained", seat: controller, amount: transfers.cashOut!.gainPool });
      ops.burnPermanent(entry.card.id);
    };
    void 0;
  }
  if (perm?.statics?.lockInsteadOfBlocker) {
    extraUse["lockInstead"] = (entry, _owner, choice, ops) => {
      const target = choice.params["target"];
      if (!target) return;
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.emit({ type: "MinionUnlocked", minion: target });
    };
  }
  if (carry) {
    extraUse["carryBlood"] = (entry, _owner, choice, ops) => {
      const from = choice.params["from"];
      const to = choice.params["to"];
      const amount = carry.blood ?? 0;
      if (!from || !to || amount <= 0) return;
      if (carry.lock === true) ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      entry.phaseUses = (entry.phaseUses ?? 0) + 1;
      ops.emit({ type: "BloodBurned", minion: from, amount });
      if (to === "card") ops.addCounters(entry.card.id, amount);
      else ops.emit({ type: "BloodGained", minion: to, amount });
    };
    extraUse["carryGear"] = (entry, _owner, choice, ops) => {
      const card = choice.params["card"];
      const from = choice.params["from"];
      const to = choice.params["to"];
      if (!card || !from || !to) return;
      if (carry.lock === true) ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      entry.phaseUses = (entry.phaseUses ?? 0) + 1;
      ops.emit({ type: "EquipmentMoved", cardId: card, from, to });
    };
  }
  // "After any Methuselah plays a Gehenna card, you may draw two additional
  // cards from your library IF THIS VAMPIRE IS READY. Discard down to your
  // hand size afterward" (Servitor of Irad, docs/hand-churn-design.md §5).
  //
  // "You MAY" with no cost is taken: this project's direction is that a
  // costless, purely beneficial option is taken (Show of Force) while one
  // with a price is asked. The discard-down that follows is p. 7's, and it IS
  // asked — it is a real choice about which cards to lose.
  if (perm?.gehennaDraw) {
    const gd = perm.gehennaDraw;
    const priorGehenna = handler.onGehennaPlayed;
    handler.onGehennaPlayed = (entry, owner, ops) => {
      priorGehenna?.(entry, owner, ops);
      const controller = entry.controller ?? owner.seat;
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      if (gd.requiresBearerReady === true && (bearer === null || !isReady(bearer))) return;
      ops.drawCards(controller, gd.cards);
      ops.discardDownToHandSize(controller, spec.name, entry.card.id);
    };
  }
  // "BURN ALL BOONS" (Blood Trade) — as the card arrives, over every seat's
  // play area, reading the entry's own tags. It was written when no boon in
  // the pool stayed in play; five do now (Life, Lesser, Major, Minor and
  // Extremis Boon), and `putPermanentInPlay` tags each one from its printed
  // keyword — Life Boon arrived untagged and this burn could not see it
  // (docs/blood-and-gear-design.md §5, docs/boons-design.md §6).
  if (perm?.statics?.barsBoons === true) {
    const priorBoonBurn = handler.onEnterPlay;
    handler.onEnterPlay = (entry, owner, ops) => {
      priorBoonBurn?.(entry, owner, ops);
      for (const p of allPermanents(ops.state)) {
        if (p.card.id === entry.card.id) continue;
        if (!p.tags.includes("boon")) continue;
        ops.burnPermanent(p.card.id);
      }
    };
  }
  if (pairPool) {
    extraUse["pairPool"] = (entry, owner, choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      const name = choice.params["name"];
      if (!name) return;
      // Re-read the hand: it can have changed since the option was offered.
      const copies = getSeat(ops.state, controller)
        .hand.filter((c) => c.name === name)
        .slice(0, 2);
      if (copies.length < 2) return;
      if (pairPool.lock === true) {
        ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      }
      // "(draw afterward)" — the parenthetical describes the ordinary
      // replacement for a discarded card, so both copies replace as normal
      // and nothing extra is needed. Five instances of this shape.
      for (const c of copies) ops.discardFromHand(controller, c.id, true);
      ops.emit({ type: "PoolGained", seat: controller, amount: pairPool.pool });
    };
  }
  if (burnTorpid) {
    extraUse["burnTorpid"] = (entry, _owner, choice, ops) => {
      const target = choice.params["target"];
      if (!target) return;
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      // Read again: the vampire could have left torpor — or play — between
      // the option being offered and the lock being paid. A derived read in
      // an apply must be as total as one in an enumerator.
      const m = findMinion(ops.state, target);
      if (!m || !m.inTorpor) return;
      if (burnTorpid.requireNoBlood === true && m.blood > 0) return;
      ops.burnMinion(target);
    };
  }
  if (punish) {
    extraUse["punish"] = (entry, _owner, choice, ops) => {
      const target = choice.params["target"];
      if (!target) return;
      const held = entry.counters ?? 0;
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      // "THIS DAMAGE CANNOT BE PREVENTED": the environmental path is the one
      // that lands damage with no prevention window (p. 31), which is what
      // the card asks for even though this damage happens inside a combat.
      // docs/blood-and-gear-design.md §4
      if (held > 0) ops.applyEnvironmentalDamage(target, held * punish.perCounter, false);
    };
  }
  if (payUnlock) {
    extraUse["payUnlock"] = (_entry, _owner, choice, ops) => {
      const target = choice.params["target"];
      const payer = choice.params["payer"];
      if (!target || !payer) return;
      const af = ops.action();
      if (payUnlock.oncePerAction && af) _entry.payUnlockAction = af.actionId;
      if (payUnlock.blood > 0) ops.emit({ type: "BloodBurned", minion: payer, amount: payUnlock.blood });
      const poolPrice = payUnlock.pool ?? 0;
      const seat = findMinion(ops.state, target)?.controller;
      if (poolPrice > 0 && seat !== undefined) ops.emit({ type: "PoolBurned", seat, amount: poolPrice });
      if (payUnlock.andBlock === true) {
        // The op emits the unlock AND registers the block attempt — and it
        // charges Burden the Mind's surcharge on the way through, which is
        // exactly the interaction that funnel was built for.
        ops.unlockAndAttemptBlock(target, {});
        return;
      }
      // No block to attempt: a plain unlock, in the phase the card names.
      ops.emit({ type: "MinionUnlocked", minion: target });
    };
  }
  if (unc) {
    extraUse["graduate"] = (entry, owner, choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      const target = choice.params["target"];
      if (!target) return;
      if (unc.graduateChosen?.lock === true) {
        ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      }
      // One helper for the move, so the pool tax and the counters-become-
      // blood rule are the phase's own (§2).
      ops.moveUncontrolledToReady(controller, target);
    };
    extraUse["spendBearer"] = (entry, owner, choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      const target = choice.params["target"];
      const bearer = owner.minion === null ? null : findMinion(ops.state, owner.minion);
      if (!target || !bearer) return;
      // The blood MOVES: off the vampire being spent, onto the vampire in
      // the uncontrolled region. Both halves, so the table's blood is
      // conserved and the log reads as the card does.
      //
      // The amount is read ONCE, INTO A LOCAL, because `emit` applies
      // immediately: reading `bearer.blood` again for the second event
      // reads it after the first event emptied him, and the vampire in the
      // region silently got nothing (docs/uncontrolled-graduation-design.md §7).
      const moved = bearer.blood;
      if (moved > 0) {
        ops.emit({ type: "BloodBurned", minion: bearer.id, amount: moved });
        ops.emit({
          type: "UncontrolledBloodAdded",
          seat: controller,
          minion: target,
          amount: moved,
        });
      }
      // REMOVED from the game (p. 16) — not burned, so nothing reaches the
      // ash heap and no card that watches for a burn fires.
      ops.removeMinionFromGame(bearer.id);
    };
  }
  if (handSize) {
    extraUse["handSize"] = (entry, owner, _choice, ops) => {
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.addHandSizeBonus({
        seat: entry.controller ?? owner.seat,
        amount: handSize.amount,
        // "THIS TURN": a grant on the turn frame lapses when the frame is
        // replaced, which is AFTER the discard phase — the p. 50 reading
        // Dreams of the Sphinx is built on.
        scope: "turn",
        cardName: spec.name,
        cardId: entry.card.id,
      });
    };
  }
  if (transfers) {
    extraUse["gainTransfers"] = (entry, owner, _choice, ops) => {
      const gain = transfers.gain!;
      const controller = entry.controller ?? owner.seat;
      if (gain.lock === true) ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      if (gain.burnEdge === true) ops.emit({ type: "EdgeBurned", seat: controller });
      // One funnel for the count, in the other direction (§2).
      ops.spendTransfers(-gain.transfers);
    };
    extraUse["burnByAnySeat"] = (entry, _owner, choice, ops) => {
      const burn = transfers.burnByAnySeat!;
      const payer = choice.params["payer"]!;
      ops.spendTransfers(burn.transfers);
      if (burn.poolCost > 0) {
        ops.emit({ type: "PoolBurned", seat: payer, amount: burn.poolCost });
      }
      ops.burnPermanent(entry.card.id);
    };
    extraUse["tutor"] = (entry, _owner, choice, ops) => {
      const tutor = transfers.tutor!;
      const payer = choice.params["payer"]!;
      ops.spendTransfers(tutor.transfers);
      // REMOVAL, not burning (p. 16) — and out of the UNCONTROLLED region,
      // which is not play.
      ops.removeUncontrolledFromGame(payer, choice.params["target"]!);
      ops.raiseChoice({
        seat: payer,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "searchAnyToHand",
        // NOT optional: the shuffle p. 14 makes mandatory rides on the
        // answer, and "find nothing" is an answer (p. 48).
        optional: false,
      });
    };
  }
  if (unc) {
    // "…and choose a younger <clan> in your uncontrolled region" (Gather);
    // "the controller chooses a vampire in his or her uncontrolled region"
    // (Tomb) — asked as the card ARRIVES. Composed onto whatever else owns
    // the arrival hook.
    if (unc.chooseOnEntry) {
      const priorEnter = handler.onEnterPlay;
      handler.onEnterPlay = (entry, owner, ops) => {
        priorEnter?.(entry, owner, ops);
        ops.raiseChoice({
          seat: entry.controller ?? owner.seat,
          cardName: spec.name,
          cardId: entry.card.id,
          key: "chooseUncontrolled",
          // "CHOOSE a vampire": not optional. With nobody there the frame
          // pops harmlessly and the card sits there naming no one, which is
          // exactly what the card does on an empty region.
          optional: false,
        });
      };
    }
    // "For each blood counter you transfer to the chosen vampire during your
    // influence phase, move one counter from the blood bank to this card."
    if (unc.matchTransfers) {
      handler.onTransferToUncontrolled = (entry, owner, turnSeat, minion, ops) => {
        const controller = entry.controller ?? owner.seat;
        if (turnSeat !== controller) return;
        if (entry.linkedUncontrolled !== minion) return;
        ops.addCounters(entry.card.id, 1);
      };
    }
    // "At the end of your influence phase, if the total number of counters on
    // the chosen vampire and on this card equals or exceeds that vampire's
    // capacity, you MAY move the vampire to the ready region."
    if (unc.graduateAtPhaseEnd) {
      handler.onInfluencePhaseEnd = (entry, owner, turnSeat, ops) => {
        const controller = entry.controller ?? owner.seat;
        if (turnSeat !== controller) return;
        const chosen = entry.linkedUncontrolled;
        if (chosen === undefined) return;
        const u = getSeat(ops.state, controller).uncontrolled.find((x) => x.card.id === chosen);
        if (!u) return;
        // "…AND ON THIS CARD": the Tomb's own counters count toward the
        // threshold without ever moving onto the vampire.
        if (u.counters + (entry.counters ?? 0) < capacityOf(u.card)) return;
        ops.raiseChoice({
          seat: controller,
          cardName: spec.name,
          cardId: entry.card.id,
          key: "graduateAtEnd",
          // "you MAY": declining an optional frame is a plain pass.
          optional: true,
        });
      };
    }
    if (unc.burnWhenChosenLeaves) handler.burnWhenLinkedUncontrolledLeaves = true;
    const priorUncOptions = handler.choiceOptions?.bind(handler);
    const priorUncApply = handler.applyChoice?.bind(handler);
    handler.choiceOptions = (frame, state, registry) => {
      if (frame.key === "chooseUncontrolled") {
        const choose = unc.chooseOnEntry;
        if (!choose) return [];
        const entry = allPermanents(state).find((p) => p.card.id === frame.cardId);
        const actor =
          entry?.linkedMinion === undefined ? null : findMinion(state, entry.linkedMinion);
        return getSeat(state, frame.seat)
          .uncontrolled.filter((u) => {
            if (choose.clan !== undefined && u.card.clan !== choose.clan) return false;
            // "a YOUNGER <clan>" — younger than the vampire who played the
            // card, and with that vampire gone there is nothing to be
            // younger than, so the filter cannot be answered and nobody
            // qualifies.
            if (choose.youngerOnly === true) {
              if (!actor) return false;
              if (capacityOf(u.card) >= capacityOf(actor)) return false;
            }
            return true;
          })
          .map((u) => ({
            id: `choice:${spec.name}:${frame.cardId}:chooseUncontrolled:${u.card.id}`,
            kind: "answerChoice" as const,
            label: `${spec.name}: choose ${u.card.name}`,
            params: { pick: u.card.id },
          }));
      }
      if (frame.key === "graduateAtEnd") {
        return [
          {
            id: `choice:${spec.name}:${frame.cardId}:graduateAtEnd:yes`,
            kind: "answerChoice" as const,
            label: `${spec.name}: move the vampire to your ready region`,
            params: {},
          },
        ];
      }
      return priorUncOptions ? priorUncOptions(frame, state, registry) : [];
    };
    handler.applyChoice = (frame, choice, ops) => {
      if (frame.key === "chooseUncontrolled") {
        const pick = choice.params["pick"];
        if (pick) ops.linkUncontrolled(frame.cardId, pick);
        return;
      }
      if (frame.key === "graduateAtEnd") {
        const entry = allPermanents(ops.state).find((p) => p.card.id === frame.cardId);
        const chosen = entry?.linkedUncontrolled;
        // Re-read: the answer is given after the phase has closed, and the
        // vampire could have left the region in between.
        if (!chosen) return;
        if (!getSeat(ops.state, frame.seat).uncontrolled.some((u) => u.card.id === chosen)) {
          return;
        }
        ops.moveUncontrolledToReady(frame.seat, chosen);
        return;
      }
      priorUncApply?.(frame, choice, ops);
    };
  }
  // Antonio d'Erlette's search, grafted on the same way as the tutor below.
  if (transfers?.fetchAlly) {
    const fetch = transfers.fetchAlly;
    const baseChoiceOptions = handler.choiceOptions?.bind(handler);
    const baseApplyChoice = handler.applyChoice?.bind(handler);
    handler.choiceOptions = (frame, state, registry) => {
      if (frame.key !== "fetchAlly") {
        return baseChoiceOptions ? baseChoiceOptions(frame, state, registry) : [];
      }
      const bearer = bearerOf(state, frame.cardId);
      const found = bearer
        ? allyFetchCandidates(state, registry, frame.seat, bearer, fetch.tag)
        : [];
      const out: LegalOption[] = found.map((f) => ({
        id: `choice:${spec.name}:${frame.cardId}:fetchAlly:${f.card.id}`,
        kind: "answerChoice" as const,
        label: `Put ${f.card.name} in play (from your ${f.zone})`,
        params: { pick: f.card.id, zone: f.zone, fmode: f.mode ?? "-" },
      }));
      out.push({
        id: `choice:${spec.name}:${frame.cardId}:fetchAlly:none`,
        kind: "answerChoice" as const,
        label: "Find nothing",
        params: { pick: "none" },
      });
      return out;
    };
    handler.applyChoice = (frame, choice, ops) => {
      if (frame.key !== "fetchAlly") {
        baseApplyChoice?.(frame, choice, ops);
        return;
      }
      const pick = choice.params["pick"];
      const zone = choice.params["zone"] === "hand" ? "hand" : "library";
      const bearer = bearerOf(ops.state, frame.cardId);
      if (pick && pick !== "none" && bearer) {
        const fmode = choice.params["fmode"];
        // "Put that ally in play … and pay its cost as normal" — the
        // play-from-a-pile op prices it on Antonio, who is the vampire
        // "he could play" names, and enters it as a recruit would.
        ops.playCardFromHand({
          cardId: pick,
          seat: frame.seat,
          minion: bearer.id,
          mode: !fmode || fmode === "-" ? null : (fmode as DisciplineLevel),
          from: { zone },
        });
      }
      // "Search your library (SHUFFLE AFTERWARD)".
      ops.shuffleLibrary(frame.seat);
    };
  }
  // "…to search for ANY CARD in his or her library and put it in his or her
  // hand (discarding and shuffling afterward)" — grafted onto whatever
  // choice handling the type compiler already produced, for the reason
  // this whole function is written that way.
  if (transfers?.tutor) {
    const baseChoiceOptions = handler.choiceOptions?.bind(handler);
    const baseApplyChoice = handler.applyChoice?.bind(handler);
    handler.choiceOptions = (frame, state, registry) => {
      if (frame.key !== "searchAnyToHand") {
        return baseChoiceOptions ? baseChoiceOptions(frame, state, registry) : [];
      }
      // The searching seat is the frame's, not the card's controller: this
      // card is played by one Methuselah and used by all of them.
      const out: LegalOption[] = getSeat(state, frame.seat).library.map((c) => ({
        id: `choice:${spec.name}:${frame.cardId}:searchAnyToHand:${c.id}`,
        kind: "answerChoice" as const,
        label: `Take ${c.name}`,
        params: { pick: c.id },
      }));
      out.push({
        id: `choice:${spec.name}:${frame.cardId}:searchAnyToHand:none`,
        kind: "answerChoice" as const,
        label: "Find nothing",
        params: { pick: "none" },
      });
      return out;
    };
    handler.applyChoice = (frame, choice, ops) => {
      if (frame.key !== "searchAnyToHand") {
        baseApplyChoice?.(frame, choice, ops);
        return;
      }
      const pick = choice.params["pick"];
      if (pick && pick !== "none") {
        const card = getSeat(ops.state, frame.seat).library.find((c) => c.id === pick);
        if (card) {
          ops.emit({
            type: "CardSearchedToHand",
            seat: frame.seat,
            cardId: card.id,
            name: card.name,
            // Inconnu Tutelage never says "reveal it", unlike Dominica and
            // Sakhar: the table does not learn what was found.
            hidden: true,
          });
        }
      }
      ops.shuffleLibrary(frame.seat);
      // "(DISCARDING and shuffling afterward)": the card searched for puts
      // the hand over its size, and p. 7 sheds the excess — the card names
      // the rule rather than adding one.
      ops.discardDownToHandSize(frame.seat, spec.name, frame.cardId);
    };
  }
  if (ambush) {
    extraUse["ambush"] = (entry, owner, choice, ops) => {
      const af = ops.action();
      const mine = choice.params["minion"];
      if (!af || !mine) return;
      ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      ops.emit({ type: "MinionLocked", minion: mine });
      // Entered NOW, on top of the action: the referendum waits for this
      // window to close, so the combat comes before the vote. Queued, it
      // would wait for the end of the action — after the referendum.
      // docs/hand-rush-design.md §5.3
      ops.enterCombatNow(mine, af.acting, {
        kind: "outcome",
        actor: mine,
        seat: entry.controller ?? owner.seat,
        cardId: entry.card.id,
        name: spec.name,
        // "If the acting vampire is STILL READY at the end of combat" —
        // the ambush did not work, and the damage is the price of trying.
        when: "opposingStillReady",
        effect: { kind: "selfDamage", amount: ambush.damageIfTargetReady },
      });
    };
  }
  if (peek) {
    // "Reveal the top card of your crypt…" — an instruction with no "you
    // can", so it resolves without asking (the Rebel precedent, §1).
    handler.onEnterPlay = (entry, owner, ops) => {
      const controller = entry.controller ?? owner.seat;
      const top = getSeat(ops.state, controller).crypt[0];
      if (!top) return;
      if (top.clan === peek.clan) {
        ops.drawFromCrypt(controller);
        ops.emit({
          type: "UncontrolledBloodAdded",
          seat: controller,
          minion: top.id,
          amount: peek.blood,
        });
      } else {
        ops.buryInCrypt(controller, top.id);
      }
    };
  }
  if (bleedSale) {
    extraUse["bleedSale"] = (entry, owner, choice, ops) => {
      const af = ops.action();
      if (!af) return;
      ops.discardFromHand(entry.controller ?? owner.seat, choice.params["card"]!, true);
      ops.emit({
        type: "BleedAmountModified",
        actionId: af.actionId,
        delta: bleedSale.amount,
        source: spec.name,
        // Not printed "(limited)", and p. 20's rule is about action
        // MODIFIER cards; this is an ability of a card in play — the
        // Club Illusion reading.
        limited: false,
      });
    };
  }
  if (vest) {
    extraUse["vest"] = (entry, owner, choice, ops) => {
      if (!owner.minion) return;
      ops.preventDamageAbility(
        owner.minion,
        entry.card.id,
        Number(choice.params["amount"] ?? "0"),
        "combat",
      );
    };
  }
  if (strikeGrant) {
    extraUse["grantStrike"] = (entry, owner, _choice, ops) => {
      if (!owner.minion) return;
      ops.markUsedThisCombat(entry.card.id);
      // "…can BURN 1 BLOOD to strike: combat ends" (Agnieszka). Paid when
      // the strike is taken; the option is not offered without it.
      if (strikeGrant.bloodCost) {
        ops.emit({ type: "BloodBurned", minion: owner.minion, amount: strikeGrant.bloodCost });
      }
      ops.grantStrikeToMinion(owner.minion, { kind: strikeGrant.kind });
    };
  }
  if (combatEnd) {
    extraUse["endCombat"] = (entry, owner, choice, ops) => {
      // Blood INSTEAD of locking (Tommaso), not as well: the card names
      // one price, and locking a vampire is not something his own text
      // asks for.
      if (combatEnd.bloodCost !== undefined) {
        if (owner.minion) {
          ops.emit({ type: "BloodBurned", minion: owner.minion, amount: combatEnd.bloodCost });
        }
      } else if (combatEnd.lockOtherLocation === true) {
        // Savannah locks the OTHER location and stays unlocked itself, which
        // is why it can do this every combat as long as you have locations.
        const other = choice.params["lock"];
        if (!other) return;
        ops.emit({ type: "PermanentLocked", cardId: other });
      } else {
        ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
      }
      if (combatEnd.oncePerTurn) entry.usedThisTurn = true;
      ops.endCombatFromOutside();
    };
  }
  if (drawBury) {
    extraUse["drawBury"] = (entry, owner, choice, ops) => {
      const controller = entry.controller ?? owner.seat;
      const x = Number(choice.params["x"] ?? "0");
      entry.usedThisPhase = true;
      ops.drawCards(controller, x);
      // "…and THEN move the same number to the bottom": N successive
      // choices, re-raised one at a time so each list is computed against
      // the hand the previous answer left (the targetDiscard shape).
      ops.raiseChoice({
        seat: controller,
        cardName: spec.name,
        cardId: entry.card.id,
        key: "bury",
        params: { left: String(x) },
      });
    };
  }

  handler.useAbility = (entry, owner, choice, ops) => {
    const act = choice.params["act"];
    const fn = act ? extraUse[act] : undefined;
    if (fn) {
      fn(entry, owner, choice, ops);
      return;
    }
    if (!baseUse) throw new Error(`${spec.name} has no ability`);
    baseUse(entry, owner, choice, ops);
  };
}


type GrantedActionProvider = Pick<
  CardHandler,
  "actionOptions" | "useActionOption" | "resolveGrantedAction"
> & {
  /** Does this provider own the given option id? Checked in order, so the
   *  card's own catch-all provider goes last. */
  owns: (id: string) => boolean;
};

/** Concatenate several granted-action providers into one: options
 *  concatenate, `useActionOption` goes to the provider that owns the
 *  chosen id, and `resolveGrantedAction` is offered to all of them (each
 *  ignores effect keys it did not raise). */
function mergeGrantedActions(
  providers: GrantedActionProvider[],
): Pick<CardHandler, "actionOptions" | "useActionOption" | "resolveGrantedAction"> {
  return {
    actionOptions(entry, owner, ctx) {
      return providers.flatMap((p) => p.actionOptions?.(entry, owner, ctx) ?? []);
    },
    useActionOption(entry, owner, choice, ops) {
      const p = providers.find((x) => x.owns(choice.id));
      if (!p) throw new Error(`no granted-action provider owns ${choice.id}`);
      p.useActionOption?.(entry, owner, choice, ops);
    },
    resolveGrantedAction(entry, af, ops) {
      for (const p of providers) p.resolveGrantedAction?.(entry, af, ops);
    },
  };
}

/**
 * Cards printed as both an action modifier and a combat card (Swallowed
 * by the Night, Rapid Change, Swift Cover, Resist Earth's Grasp): each
 * *mode* is one or the other, so the spec is split by mode and each half
 * compiled by the compiler that already knows its rules. Options come
 * from both halves — the windows never overlap — and a play resolves
 * through whichever half owns the chosen mode.
 */
function compileModifierOrCombat(spec: CardSpec): CardHandler {
  const isCombatMode = (m: CardMode): boolean => combatWindowFor(m) !== null;
  const combatModes = spec.modes.filter(isCombatMode);
  const modifierModes = spec.modes.filter((m) => !isCombatMode(m));
  const combat = compileCombatCard({ ...spec, cardType: "combat", modes: combatModes });
  const modifier = compileModifierOrReaction({
    ...spec,
    cardType: "actionModifier",
    modes: modifierModes,
  });
  return {
    ...modifier,
    isCombatCard: true,
    options(card, ctx) {
      return [
        ...(combatModes.length > 0 ? (combat.options?.(card, ctx) ?? []) : []),
        ...(modifierModes.length > 0 ? (modifier.options?.(card, ctx) ?? []) : []),
      ];
    },
    resolve(play, ops) {
      const mode = modeOf(spec, play.mode, play.params["variant"]);
      (isCombatMode(mode) ? combat : modifier).resolve(play, ops);
    },
  };
}

/**
 * Action/Combat cards (Touch of Valeren) — the same split
 * `compileModifierOrCombat` uses: a mode is a COMBAT mode iff
 * `combatWindowFor` gives it a window, and each half goes to the compiler
 * that already owns its law. The action half must also keep
 * `resolveCardAction`, which is where an action's effects land.
 */
function compileActionOrCombat(spec: CardSpec): CardHandler {
  const isCombatMode = (m: CardMode): boolean => combatWindowFor(m) !== null;
  const combatModes = spec.modes.filter(isCombatMode);
  const actionModes = spec.modes.filter((m) => !isCombatMode(m));
  const combat = compileCombatCard({ ...spec, cardType: "combat", modes: combatModes });
  const action = compileActionCard({ ...spec, cardType: "action", modes: actionModes });
  return {
    ...action,
    isCombatCard: true,
    options(card, ctx) {
      return [
        ...(combatModes.length > 0 ? (combat.options?.(card, ctx) ?? []) : []),
        ...(actionModes.length > 0 ? (action.options?.(card, ctx) ?? []) : []),
      ];
    },
    resolve(play, ops) {
      const mode = modeOf(spec, play.mode, play.params["variant"]);
      (isCombatMode(mode) ? combat : action).resolve(play, ops);
    },
  };
}

/**
 * A CRYPT card. It is never played — a vampire reaches the table by being
 * influenced out — so this handler has no `options` and no `resolve`. All
 * it has to answer is what the vampire's own card puts on them, and the
 * clause compilers `compileSpec` runs afterwards then hang every hook and
 * ability off it exactly as they do for an ally (docs/crypt-plan.md §2).
 */
function compileCrypt(spec: CardSpec): CardHandler {
  return {
    name: spec.name,
    bloodCost: 0,
    poolCost: 0,
    isCryptCard: true,
    permanentStatics: spec.permanent?.statics ?? {},
    permanentTags: spec.permanent?.tags ?? [],
    // A vampire is never played from hand — it is influenced out of the
    // uncontrolled region — so there is no window that could offer it and
    // nothing to resolve. Both are required by `CardHandler`; making them
    // optional would ripple through every call site for one card type.
    options: () => [],
    resolve: () => {
      throw new Error(`${spec.name} is a crypt card and cannot be played`);
    },
    cryptEntry() {
      return {
        statics: spec.permanent?.statics ?? {},
        tags: spec.permanent?.tags ?? [],
        ...(spec.permanent?.aura ? { aura: spec.permanent.aura } : {}),
      };
    },
    // "\<This vampire\> can enter combat with a minion as a Ⓓ action"
    // (Theo Bell and friends). The SAME clause an ally's card prints, and
    // the same compiler — a crypt card's text rides on a self-attached
    // entry exactly as an ally's does, so the rush needed nothing new
    // (docs/crypt-wave-2.md §1).
    ...rushGrant(spec),
  };
}

/**
 * The deck-gated windows a spec card can ever be played in from hand
 * (docs/meialua-ideas-design.md §2.2). Read off the SAME two tests the
 * option enumerators use, so the index cannot disagree with them:
 * `combatWindowFor` for a combat mode (`compileCombatCard`, both its
 * combatant and its outside-the-combat halves), and the after-resolution
 * usability rules for a modifier or reaction (`compileModifierOrReaction`,
 * "either after-resolution rule opens that window"). Conditions are
 * deliberately ignored: the question is whether the deck COULD hold an
 * answer, not whether the hand holds a playable one.
 */
function deckGatedWindowsOf(spec: CardSpec): DeckGatedWindow[] {
  const out = new Set<DeckGatedWindow>();
  const combatType =
    spec.cardType === "combat" ||
    spec.cardType === "modifierOrCombat" ||
    spec.cardType === "actionOrCombat";
  if (combatType) {
    for (const mode of spec.modes) {
      const w = combatWindowFor(mode);
      if (w && isDeckGatedWindow(w)) out.add(w);
    }
  }
  // The family `compileByType` sends to `compileModifierOrReaction`: its
  // fallthrough, plus the non-combat half of a Modifier/Combat card.
  const explicit = new Set([
    "crypt", "actionOrCombat", "combat", "master", "event", "equipment",
    "retainer", "ally", "politicalAction", "action",
  ]);
  const modifierFamily = !explicit.has(spec.cardType);
  if (modifierFamily) {
    const modes =
      spec.cardType === "modifierOrCombat"
        ? spec.modes.filter((m) => combatWindowFor(m) === null)
        : spec.modes;
    const wants = (r: UsabilityRule): boolean =>
      spec.usable.includes(r) || modes.some((mo) => mo.usable?.includes(r) ?? false);
    if (wants("afterResolutionByActor") || wants("afterResolutionByTarget")) {
      out.add("action.afterResolution");
    }
  }
  return [...out];
}

function compileByType(spec: CardSpec): CardHandler {
  const handler = compileHandlerByType(spec);
  const gated = deckGatedWindowsOf(spec);
  if (gated.length > 0) handler.deckGatedWindows = gated;
  return handler;
}

function compileHandlerByType(spec: CardSpec): CardHandler {
  if (spec.cardType === "crypt") return compileCrypt(spec);
  if (spec.cardType === "actionOrCombat") return compileActionOrCombat(spec);
  if (spec.cardType === "modifierOrCombat") return compileModifierOrCombat(spec);
  if (spec.cardType === "action") return compileActionCard(spec);
  if (spec.cardType === "combat") return compileCombatCard(spec);
  if (spec.cardType === "master") return compileMasterCard(spec);
  if (spec.cardType === "event") return compileEventCard(spec);
  if (spec.cardType === "equipment") return compileEquipment(spec);
  if (spec.cardType === "retainer") return compileRetainer(spec);
  if (spec.cardType === "ally") return compileAlly(spec);
  if (spec.cardType === "politicalAction") return compilePoliticalAction(spec);
  return compileModifierOrReaction(spec);
}
