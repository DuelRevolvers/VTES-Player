/**
 * Built cards played by hand (docs/hand-play-built-cards-design.md).
 *
 * Handlers are found by card name in many places, so a card can't have two.
 * `withByHand` puts both versions of a built card in one handler: the built
 * one, and one whose effect is its player's hand window (`handplay.ts`). A
 * card that stays in play enters as built whichever way it's played, and is
 * the built card from then on (§5). A by-hand play is marked in its `params` and in its variant, and each hook
 * reads the mark to find the version that was played. `registryFor` calls
 * it, and nothing else does.
 */

import type {
  ActionFrame,
  CardHandler,
  CardPlayFrame,
  ChoiceFrame,
  DeckGatedWindow,
  DisciplineLevel,
  HandCardDef,
  HandlerRegistry,
  LegalOption,
  PlayContext,
  ReferendumFrame,
} from "../../engine/index.ts";
import { BY_HAND_PARAM, handCards, handPlayBuiltOn, playedByHand } from "../../engine/index.ts";
import { handBuiltCantDo, handBuiltDef } from "../hand-built.ts";
import registryFile from "../registry.json";
import type { CardRegistry, LibraryCardDef } from "../types.ts";
import type { ByHandCard, WrittenPlay } from "./byhand-cards.ts";
import { BY_HAND_CARDS, LEFT_OUT } from "./byhand-cards.ts";
import { backfillCentralQueries, bespokeHandlers, cardSpecs } from "./cards.ts";
import { HAND_WINDOW_KEY, combatWindowFor, compileSpec, isPollingOnly, setsStrike } from "./compile.ts";
import { HAND_LOOK_KEY, handSpecFor, withHandLimits, withHandWindow } from "./handplay.ts";
import type { CardMode, CardSpec, EffectPrimitive, PartyCondition, UsabilityRule } from "./spec.ts";

type PlayOption = Extract<LegalOption, { kind: "playCard" }>;
type Effect<K extends EffectPrimitive["kind"]> = Extract<EffectPrimitive, { kind: K }>;

// ---------------------------------------------------------------------------
// Every hook, by what it is about (§4)
// ---------------------------------------------------------------------------

/** Where a hook that belongs to the PLAY finds the by-hand mark. */
type Mark =
  /** `(mode, variant)`: a by-hand variant starts with "hand". */
  | "mode"
  /** `(actor, mode, variant)`. */
  | "actorMode"
  /** `(option, …)`: the option's params. */
  | "option"
  /** `(play, …)`: the card play frame's params. */
  | "play"
  /** `(af, …)`: the params of the action's card. */
  | "action"
  /** `(frame, …)`: `ReferendumFrame.byHand`. */
  | "referendum"
  /** `(frame, …)`: the hand window's keys. */
  | "choice"
  /** `(mode, params)`. */
  | "params";

type Hook =
  /** Answered by the version that was played. */
  | { of: "play"; mark: Mark }
  /** The same word on the card whichever way it's played, but printed for
   *  each line: the built version answers, for the line that was played. */
  | { of: "printedLine" }
  /** A plain value, or one whose being there is what matters. The engine
   *  reads it through `playedVersion`, so the wrapper keeps the built one. */
  | { of: "playedVersion" }
  /** Put together from both versions, in `withByHand`. */
  | { of: "both" }
  /** What the card says of itself. The built version answers. */
  | { of: "printedCard" }
  /** The card in play, a counter it left, or how it enters play (§5). The
   *  built version answers. */
  | { of: "cardInPlay" };

const byMode: Hook = { of: "play", mark: "mode" };
const byReferendum: Hook = { of: "play", mark: "referendum" };
const byChoice: Hook = { of: "play", mark: "choice" };
const printedLine: Hook = { of: "printedLine" };
const playedVersionHook: Hook = { of: "playedVersion" };
const both: Hook = { of: "both" };
const printed: Hook = { of: "printedCard" };
const inPlay: Hook = { of: "cardInPlay" };

/**
 * Every hook a handler can have. A `Record`, so a new hook is a type error
 * until somebody says which version answers it. A hook sent to the wrong
 * version makes an effect happen twice, or not at all.
 */
export const HOOKS: Record<keyof CardHandler, Hook> = {
  name: printed,
  byHand: both,
  options: both,
  deckGatedWindows: both,

  // The play.
  resolve: { of: "play", mark: "play" },
  resolveCardAction: { of: "play", mark: "action" },
  prePlayPicks: { of: "play", mark: "option" },
  prePlayPlan: { of: "play", mark: "option" },
  printedXBlood: { of: "play", mark: "params" },
  disciplinesUsed: { of: "play", mark: "actorMode" },
  entersCombat: byMode,
  requiresSuperiorDiscipline: byMode,
  playableWhenActionWouldSucceed: byMode,
  outOfTurnMasterIn: byMode,
  replacesOnResolve: byMode,
  // What a line is, to the cards that ask: a strike card, a card that would
  // restrict the choice of strikes, a cancel.
  restrictsStrikeChoice: printedLine,
  isStrikeCard: printedLine,
  setsStrike: printedLine,
  cancelsAsPlayed: printedLine,
  playedAsAnnounced: byMode,
  requiresDisciplines: byMode,
  costTypes: byMode,
  playEffects: byMode,
  redirectsBleed: printedLine,
  isFrenzy: printedLine,
  frenzyTargetsOpponent: printedLine,
  successUnlocksActor: playedVersionHook,
  beforeActionSuccess: playedVersionHook,
  referendumEffect: playedVersionHook,
  referendumSeats: playedVersionHook,
  callsReferendum: playedVersionHook,
  referendumSetup: byReferendum,
  referendumTerms: byReferendum,
  onTermsChosen: byReferendum,
  applyReferendum: byReferendum,
  applyReferendumFailed: byReferendum,
  choiceOptions: byChoice,
  applyChoice: byChoice,

  // The printed card.
  // Asked only about a card in a hand, or on a Magazine or another store,
  // and never about a play. A by-hand play loads a gun with a bare mark.
  ammoLoad: printed,
  bloodCost: printed,
  poolCost: printed,
  isActionCard: printed,
  huntAction: printed,
  diablerieAction: printed,
  extraEquipStealth: printed,
  delayedReplace: printed,
  delayedReplaceUntil: printed,
  burnOptionDiscardable: printed,
  couldReplaceBurn: printed,
  isMasterCard: printed,
  isEventCard: printed,
  isTrifle: printed,
  isOutOfTurnMaster: printed,
  isCombatCard: printed,
  combatLimit: printed,
  isReactionCard: printed,
  isEquipment: printed,
  isRetainer: printed,
  isAlly: printed,
  isPoliticalAction: printed,
  isCryptCard: printed,
  isTitleGrant: printed,
  isUnique: printed,
  canBleed: printed,
  cardKeywords: printed,
  payToCancelFor: printed,
  disciplinesListed: printed,
  requiresClans: printed,
  requiresSects: printed,
  requiresTitles: printed,
  referendumRequiresTitle: printed,
  worksForSect: printed,
  idleOn: printed,
  oncePerGameName: printed,
  oncePerTurnName: printed,
  modesPlayableBy: printed,
  masterTags: printed,
  removedFromGameAfterPlay: printed,

  // The card in play, and how it gets there.
  playerKeepsControl: inPlay,
  weaponStrike: inPlay,
  ownStrike: inPlay,
  weaponProfile: inPlay,
  trophy: inPlay,
  onTrophyAwarded: inPlay,
  exclusiveKey: inPlay,
  employOnTarget: inPlay,
  movesOffBurningBearer: inPlay,
  cancelShield: inPlay,
  holdsCardForReferendum: inPlay,
  attachOnSuccess: inPlay,
  putsInPlayOnSuccess: inPlay,
  permanentStatics: inPlay,
  permanentTags: inPlay,
  storePlay: inPlay,
  permanentEntry: inPlay,
  couldBePutOn: inPlay,
  masterEntry: inPlay,
  cryptEntry: inPlay,
  merged: inPlay,
  allyEntry: inPlay,
  becomesVampireOnSuccess: inPlay,
  onControllerUnlock: inPlay,
  onAnyUnlock: inPlay,
  onSeatOusted: inPlay,
  onSeatWithdrew: inPlay,
  onCardCanceled: inPlay,
  onGameEnd: inPlay,
  claimsVictoryPoint: inPlay,
  onBleedSuccess: inPlay,
  onActionPerformed: inPlay,
  onActionResolved: inPlay,
  onCombatBegan: inPlay,
  onCombatEnding: inPlay,
  onActionEnded: inPlay,
  onCombatEnded: inPlay,
  onStrikeResolved: inPlay,
  onBlockDeclared: inPlay,
  beforeHuntPays: inPlay,
  onHuntSuccess: inPlay,
  onCombatLeave: inPlay,
  abilityAnySeat: inPlay,
  seatCounterOptions: inPlay,
  useSeatCounter: inPlay,
  onSeatCounterUnlock: inPlay,
  onBearerUpkeep: inPlay,
  abilityInAsPlayed: inPlay,
  abilityBetweenActions: inPlay,
  actionOptions: inPlay,
  useActionOption: inPlay,
  referendumOptions: inPlay,
  noteReferendumCalled: inPlay,
  canRedirectDraw: inPlay,
  resolveSecret: inPlay,
  onLeaveReady: inPlay,
  onTorporPrevented: inPlay,
  onActionAnnounced: inPlay,
  onBlocksDeclined: inPlay,
  onDiscardPhase: inPlay,
  onMinionPhase: inPlay,
  onMinionPhaseEnd: inPlay,
  onGehennaPlayed: inPlay,
  onCardPlayed: inPlay,
  onInfluencePhaseEnd: inPlay,
  onTransferToUncontrolled: inPlay,
  burnWhenLinkedUncontrolledLeaves: inPlay,
  onReferendumLost: inPlay,
  onReferendumPassed: inPlay,
  onPoliticalActionResolved: inPlay,
  onTitleGained: inPlay,
  onBlockFailed: inPlay,
  onInfluencePhase: inPlay,
  onDiablerie: inPlay,
  onMasterPhase: inPlay,
  onDiscard: inPlay,
  onEnterPlay: inPlay,
  onLeavePlay: inPlay,
  onControlChanged: inPlay,
  onContested: inPlay,
  onContestWon: inPlay,
  resolveGrantedAction: inPlay,
  interceptPrice: inPlay,
  abilityOptions: inPlay,
  useAbility: inPlay,
};

// ---------------------------------------------------------------------------
// Which cards have no by-hand option (§10)
// ---------------------------------------------------------------------------

/** Built library cards by name. Read once, when a table first uses the
 *  switch. */
let libraryCards: Map<string, LibraryCardDef> | undefined;
function libraryCard(name: string): LibraryCardDef | undefined {
  libraryCards ??= new Map(
    Object.values((registryFile as unknown as CardRegistry).entries).flatMap((e) =>
      e.supported && e.card.kind === "library" ? [[e.card.name, e.card] as const] : [],
    ),
  );
  return libraryCards.get(name);
}

let specs: Map<string, CardSpec> | undefined;
const specOf = (name: string): CardSpec | undefined =>
  (specs ??= new Map(cardSpecs.map((s) => [s.name, s]))).get(name);

let bespoke: Set<string> | undefined;
const isBespoke = (name: string): boolean =>
  (bespoke ??= new Set(bespokeHandlers().map((h) => h.name))).has(name);

/** Effects that put the played card in play, or keep it for that. */
const PLACES: ReadonlySet<EffectPrimitive["kind"]> = new Set<EffectPrimitive["kind"]>([
  "attachSelf",
  "putInPlayOnSuccess",
  "becomesVampire",
  "attachToOpponent",
  "attachToBlockedActor",
  "attachToActorOnBlock",
  "attachFromAshHeapOnPass",
  "putInPlayOnNarrowPass",
  "takeSoughtTitle",
  "afterResolutionAttach",
  "contestLocation",
  "refPutInPlay",
  "refPutInPlayOnSeats",
  "refAttachToChosen",
  // In a combat: on a combatant, on a gun, or in play until the combat ends.
  "attachInCombat",
  "attachSelfWeapon",
  "burnAttachedToAttach",
  "combatBloodDrain",
  "combatBloodStore",
  "strikeAttachSelfWeapon",
  "strikeAttachToVictim",
  "trapPress",
]);

/** Does this effect leave the played card in play? A rush can by its
 *  outcome (Pillars Fall, Monomancy), and a block can by its price for not
 *  blocking (Dogged Pursuit). Blood Brother Ambush becomes an ally, and Pass
 *  Through Shadow goes on its vampire once its strike has ended combat. */
function places(e: EffectPrimitive): boolean {
  if (PLACES.has(e.kind)) return true;
  if (e.kind === "cancelBlockCombat") return e.outcome === "ambush";
  if (e.kind === "afterCombatEnds") return e.attachSelf === true;
  if (e.kind === "actionEnterCombat") return e.opposingMayEnd !== undefined || e.outcome?.effect.kind === "attachToActor";
  return e.kind === "unlockAndAttemptBlock" && e.penaltyIfNoBlock === "attach";
}

/** The hooks that a bespoke handler puts its card in play through. */
const ENTRY_HOOKS = [
  "attachOnSuccess",
  "putsInPlayOnSuccess",
  "becomesVampireOnSuccess",
  "permanentEntry",
  "masterEntry",
  "allyEntry",
  "holdsCardForReferendum",
] as const satisfies ReadonlyArray<keyof CardHandler>;

const ONE_SHOT_TYPES: ReadonlySet<string> = new Set([
  "Action", "Action Modifier", "Combat", "Reaction", "Master", "Political Action",
]);
const PERMANENT_TYPES: ReadonlySet<string> = new Set(["Ally", "Equipment", "Event", "Retainer"]);

/** What `byhand-cards.ts` has for this card, if anything. */
const writtenFor = (name: string): ByHandCard | undefined => (Object.hasOwn(BY_HAND_CARDS, name) ? BY_HAND_CARDS[name] : undefined);

/** Cards that put themselves in play in their own `resolve`, where no hook
 *  or spec says so. The rest that do are "entersAsBuilt". */
const ENTER_IN_CODE: ReadonlySet<string> = new Set(["Dark Influences", "Life Boon", "Not to Be", "Rötschreck", "Tainted Vitae"]);

/** Does this built card, or one line of it, stay in play (§5)? */
export function staysInPlay(name: string, built: CardHandler): boolean {
  const card = libraryCard(name);
  if (!card) return false;
  const def = handBuiltDef(card);
  const spec = specOf(name);
  return (
    writtenFor(name) === "entersAsBuilt" ||
    ENTER_IN_CODE.has(name) ||
    PERMANENT_TYPES.has(card.types[0] ?? "") ||
    def?.staysInPlay !== undefined ||
    def?.ally !== undefined ||
    spec?.permanent !== undefined ||
    spec?.ally !== undefined ||
    spec?.modes.some((m) => m.effects.some(places)) === true ||
    ENTRY_HOOKS.some((k) => built[k] !== undefined && built[k] !== false)
  );
}

/**
 * Does the built play put the card in the wrong place? A by-hand play enters
 * the same way, so there's none until the built one is mended (§5, "As
 * built"). It does for a combat line of an Action/Combat card: the engine
 * plays every line of an action card as an action, so the combat one is
 * free, and the card is in no zone once it's played.
 */
const misfiled = (spec: CardSpec | undefined): boolean => spec?.cardType === "actionOrCombat";

/**
 * Why this built card has no by-hand option, or null when it has one.
 * Undefined for a name that isn't a built library card. The reasons for
 * today's cards are plain sentences for the owner (§10). A card built later
 * that needs something written for it gets one of the last three, and the
 * test that pins the list fails until somebody writes it.
 */
export function noHandPlay(name: string, built: CardHandler): string | null | undefined {
  const card = libraryCard(name);
  if (!card) return undefined;
  if (Object.hasOwn(LEFT_OUT, name)) return LEFT_OUT[name]!;
  const spec = specOf(name);
  if (misfiled(spec)) return "Played in combat, the built card costs nothing and disappears from the game, and a by-hand play would do the same.";
  if (writtenFor(name) || staysInPlay(name, built)) return null;
  const type = card.types[0] ?? "";
  if (!ONE_SHOT_TYPES.has(type)) return `Nothing says how to play ${type} cards by hand.`;
  if (handBuiltDef(card) && !fromBuiltSpec(card)) return null;
  if (!spec || isBespoke(name)) return "It has rules of its own, so byhand-cards.ts has to say how it's played by hand.";
  const unread = spec.modes
    .filter((m) => isActionLine(spec, m))
    .flatMap((m) => m.effects)
    .find((e) => !(e.kind in ACTION_SHAPE));
  return unread ? `ACTION_SHAPE has to say whom its action is aimed at (${unread.kind}).` : null;
}

/** Combat cards and cards with two types always use their built spec, even
 *  if the readers read them: it has every window and limit of each line, and
 *  which type the line is (§3, "As built (step 5)"). */
const fromBuiltSpec = (card: LibraryCardDef): boolean => card.types.length > 1 || card.types[0] === "Combat";

/** "[REFLEX] Cancel a frenzy card played on this vampire as it is played". */
const isReflex = (m: CardMode): boolean => m.effects.some((e) => e.kind === "cancelFrenzyOnSelf");

/** Which half of a card with two types a line is. A card with one type is
 *  that type on every line. */
const isCombatLine = (spec: CardSpec, m: CardMode): boolean =>
  (spec.cardType === "combat" || spec.cardType === "modifierOrCombat" || spec.cardType === "actionOrCombat") &&
  combatWindowFor(m) !== null;
const isActionLine = (spec: CardSpec, m: CardMode): boolean =>
  spec.cardType === "action" || (spec.cardType === "actionOrCombat" && !isCombatLine(spec, m));

// ---------------------------------------------------------------------------
// The by-hand spec, from the built one (§3)
// ---------------------------------------------------------------------------

/**
 * What each part of a built spec is to a by-hand play (§2): "keep" for what
 * the engine still checks or does for the card as printed, "drop" for a part
 * of its effect, and "set" for what `derivedSpec` writes. A `Record`, so a
 * new field is a type error until it's sorted. A card that stays in play
 * drops nothing: those parts are how it enters, and what it is there (§5).
 */
const SPEC_FIELDS: Record<keyof CardSpec, "keep" | "drop" | "set"> = {
  krcgId: "keep",
  name: "keep",
  cardType: "keep",
  bloodCost: "keep",
  poolCost: "keep",
  poolCostX: "keep",
  trifle: "keep",
  multiDiscipline: "keep",
  combatLimit: "keep",
  unique: "keep",
  payToCancel: "keep",
  keywords: "keep",
  requiresTitle: "keep",
  requiresTitled: "keep",
  requiresNonSterile: "keep",
  requiresSect: "keep",
  requiresNotSect: "keep",
  requiresUntitled: "keep",
  requiresRedList: "keep",
  requiresNotRedList: "keep",
  requiresClan: "keep",
  requiresAttachedTag: "keep",
  requiresActing: "keep",
  requiresCapacity: "keep",
  requiresMaxCapacity: "keep",
  requiresVampire: "keep",
  requiresControlledPath: "keep",
  requiresControlledTitle: "keep",
  requiresControlledSect: "keep",
  requiresControlledClan: "keep",
  requiresControlledCapacityAbove: "keep",
  requiresOtherGehennaEvents: "keep",
  gehennaGateOthersOnly: "keep",
  requiresEdge: "keep",
  clanSymbol: "keep",
  ifBledForMoreThan: "keep",
  usable: "keep",
  blockedAsTorpor: "keep",
  actionTags: "keep",
  huntAction: "keep",
  frenzy: "keep",
  burnOption: "keep",
  removedFromGameAfterPlay: "keep",
  delayedReplace: "keep",
  delayedReplaceUntil: "keep",
  notIfCopyInPlay: "keep",
  onePerMethuselah: "keep",
  onlyIfNoIntercept: "keep",
  oncePerTurnByName: "keep",
  oncePerGameByName: "keep",
  oncePerTurnPerVampire: "keep",
  notWithThisAction: "keep",

  successUnlocksActor: "drop",
  referendumSeats: "drop",
  referendumFail: "drop",
  referendumRiders: "drop",
  eachMethuselah: "drop",
  playerKeepsControl: "drop",
  employOnAnyMinion: "drop",
  trophy: "drop",
  permanent: "drop",
  ally: "drop",
  weapon: "drop",
  merged: "drop",
  rush: "drop",

  referendumEffect: "set",
  modes: "set",
};

/** Whom an action is aimed at (p. 25), when its card's effect says so:
 *  "other" for something another Methuselah controls, "either" for a target
 *  on any side, "shape" for an effect that is itself part of the
 *  announcement and stays, and "none" for an effect with no target there. */
const ACTION_SHAPE: Partial<Record<EffectPrimitive["kind"], "shape" | "other" | "either" | "none">> = {
  actionBleed: "shape",
  actionStealth: "shape",
  actionTargetSeat: "shape",
  actionEnterCombat: "shape",
  rushRiders: "shape",
  // Its card can go on the minion named (Shadow Twin).
  actionDamageMinion: "shape",
  // Which referendum it calls (Charming Lobby).
  callChosenReferendum: "shape",

  actionStealBlood: "other",
  peekAndDiscard: "other",
  actionSteal: "other",
  actionBuryUncontrolled: "other",
  stealMinionOnSuccess: "other",
  // "Choose a ready vampire controlled by your predator and another
  // controlled by your prey": no single Methuselah.
  actionPairCombat: "either",
  actionOnPermanent: "either",
  actionDiablerize: "either",
  actionRescue: "either",
  actionAddBloodToVampire: "either",
  actionMakeRedList: "either",
  actionStripTitle: "either",

  leaveTorpor: "none",
  actionGainBlood: "none",
  actionRemoveFromAshHeap: "none",
  moveToVampires: "none",
  searchCrypt: "none",
  searchEquip: "none",
  playFromHand: "none",
  lookAtAllHandsThisTurn: "none",
  // Riders on a bleed, a block, or the end of the action.
  blockRestriction: "none",
  blockersNeedDiscipline: "none",
  bloodOnBleedSuccess: "none",
  lockTargetMinionOnBleed: "none",
  selfDamageAfterAction: "none",
  targetLocksOwnMinion: "none",
};

/**
 * A rush keeps whom it can be aimed at, and the maneuver and press it gives,
 * as an unbuilt rush played by hand does (`actionEffects`, handplay.ts): the
 * combat is the action, and no hand tool starts one. What else the card adds
 * to the combat is left out, and the window names it.
 */
function plainRush(e: Effect<"actionEnterCombat">): EffectPrimitive {
  const riders = {
    ...(e.riders?.maneuver ? { maneuver: e.riders.maneuver } : {}),
    ...(e.riders?.press ? { press: e.riders.press } : {}),
    ...(e.riders?.pressContinueOnly ? { pressContinueOnly: e.riders.pressContinueOnly } : {}),
  };
  return {
    kind: "actionEnterCombat",
    targets: e.targets,
    ...(e.lockedOnly ? { lockedOnly: true } : {}),
    ...(e.othersOnly ? { othersOnly: true } : {}),
    ...(e.controlledBy ? { controlledBy: e.controlledBy } : {}),
    ...(e.sect !== undefined ? { sect: e.sect } : {}),
    ...(e.olderOnly ? { olderOnly: true } : {}),
    ...(e.youngerOnly ? { youngerOnly: true } : {}),
    ...(e.maxBlood !== undefined ? { maxBlood: e.maxBlood } : {}),
    ...(e.orAnyLocked ? { orAnyLocked: true } : {}),
    ...(Object.keys(riders).length > 0 ? { riders } : {}),
  };
}

/** What is left of an action's effects: its announcement (§3). */
function announcement(effects: readonly EffectPrimitive[]): EffectPrimitive[] {
  const out: EffectPrimitive[] = [];
  let aim: "other" | "either" | null = null;
  for (const e of effects) {
    const shape = ACTION_SHAPE[e.kind];
    if (e.kind === "actionBleed") out.push({ kind: "actionBleed", bonus: 0 });
    else if (e.kind === "actionEnterCombat") out.push(plainRush(e));
    // The referendum is the action, as it is for a political action card
    // played by hand. The votes are the player's, with the votes tool.
    else if (e.kind === "callChosenReferendum") out.push({ kind: "callChosenReferendum" });
    else if (e.kind === "actionDamageMinion") out.push({ ...e, namedOnly: true });
    else if (e.kind === "rushRiders") {
      if (e.maneuver || e.press) {
        out.push({ kind: "rushRiders", ...(e.maneuver ? { maneuver: e.maneuver } : {}), ...(e.press ? { press: e.press } : {}) });
      }
    } else if (shape === "shape") out.push(e);
    else if (e.kind === "actionOnPermanent") aim = e.includeOwn ? "either" : "other";
    else if (shape === "other" || shape === "either") aim = shape;
  }
  const aimed = out.some(
    (e) => e.kind === "actionBleed" || e.kind === "actionEnterCombat" || e.kind === "actionTargetSeat" || e.kind === "actionDamageMinion",
  );
  if (aim && !aimed) out.push({ kind: "actionTargetSeat", ...(aim === "either" ? { orUndirected: true as const } : {}) });
  return out;
}

/** The effects whose own gate is printed timing, or timing the rulebook
 *  gives the effect: `effectsRefusal` asks it, and nothing applies it. */
const GATES: ReadonlySet<EffectPrimitive["kind"]> = new Set<EffectPrimitive["kind"]>([
  // "Only usable if a younger vampire is bleeding you"; and never during a
  // block attempt (p. 27).
  "redirectBleed",
  // "…other than this vampire".
  "reactAfterBlockCombat",
  // "…after a combat involving this vampire and a non-titled Sabbat vampire".
  "torporCombatOpponent",
  // The as-played window, where p. 7 allows only cancels and wakes.
  "wake",
  "wakeOther",
  // "…a frenzy card played on this vampire as it is played" (p. 13).
  "cancelFrenzyOnSelf",
  // "Only usable when this vampire is blocked (play before combat)", in the
  // first window of the block's combat.
  "cancelBlockCombat",
]);

interface Timing {
  usable: UsabilityRule[];
  actingIf?: PartyCondition;
  blockerIf?: PartyCondition;
}

/** Printed timing that the built card keeps in an effect, as the rule that
 *  says the same. Every other timing is in the spec already. */
function timingOf(effects: readonly EffectPrimitive[]): Timing {
  const out: Timing = { usable: [] };
  for (const e of effects) {
    switch (e.kind) {
      // "Only usable if a minion attempts to block"; "the blocking minion
      // gets -1 intercept".
      case "failBlockAttempt":
        out.usable.push("duringBlockAttempt");
        if (e.blockerAllyOrYounger) out.blockerIf = { allyOrYounger: true };
        break;
      case "modifyBlockerIntercept":
        out.usable.push("duringBlockAttempt");
        break;
      // "…before votes and ballots are cast".
      case "restrictVotes":
        out.usable.push("beforeVotesCast");
        break;
      case "forceAbstain":
        if (e.beforeVotesCast) out.usable.push("beforeVotesCast");
        break;
      // "…successfully blocks an ally or a younger vampire".
      case "noLockForBlocking":
        out.actingIf = { allyOrYounger: true };
        break;
      // "Usable by a locked vampire. Choose a locked wraith or zombie ally
      // you control" (Shadow Sentinel).
      case "wakeOther":
        out.usable.push("alsoByLockedMinion");
        break;
      default:
        break;
    }
  }
  return out;
}

/** The icons of a printed line, as the level and Disciplines of a mode. */
function lineIsOf(at: string, mode: CardMode): boolean {
  if (at === "") return true;
  const icons = [...at.matchAll(/\[([a-zA-Z]{3})\]/g)].map((m) => m[1]!);
  const superior = icons.every((i) => i === i.toUpperCase());
  if (superior !== (mode.level === "superior")) return false;
  const d = mode.discipline;
  const needs = d === null ? [] : typeof d === "string" ? [d] : Array.isArray(d) ? d : d.all;
  return needs.length === 0 || icons.some((i) => needs.includes(i.toLowerCase()));
}

/** The text that the hand tools can't do, for one line of the card, a line
 *  for each printed line (§12 question 1). `stays`: a card that stays in play
 *  goes there, and works from there, as built, so a clause about "this card"
 *  isn't one that its player has to do. */
const cantDoOf = (name: string, mode: CardMode, stays = false): string =>
  handBuiltCantDo(name)
    .filter((l) => lineIsOf(l.at, mode))
    .map((l) => (stays ? l.text.split(/(?<=[.;])\s+/).filter((clause) => !/\bthis card\b/i.test(clause)).join(" ") : l.text))
    .filter((text) => text !== "")
    .join("\n");

/** A by-hand variant starts with "hand", so an option ID never equals a
 *  built one and every hook given the variant can tell. */
const HAND_VARIANT = "hand";

/** "Play this card from your hand to your ash heap … to gain 3 votes" (Vox
 *  Senis): the built play has the variant "hand" already, and an option ID
 *  never changes. Its by-hand variant is a longer word, and that built play
 *  isn't one made by hand. */
const OWN_STEM: Readonly<Record<string, string>> = { "Vox Senis": "hand-play" };
const stemOf = (name: string): string => OWN_STEM[name] ?? HAND_VARIANT;

const isHandVariant = (v: string | undefined, stem: string): boolean => v === stem || v?.startsWith(`${stem}-`) === true;
const handVariantOf = (m: { variant?: string }, stem: string): string => (m.variant === undefined ? stem : `${stem}-${m.variant}`);
/** `handVariantOf`, undone. */
const builtVariantOf = (v: string | undefined, stem: string): string | undefined =>
  isHandVariant(v, stem) ? v!.slice(stem.length + 1) || undefined : v;

// ---------------------------------------------------------------------------
// Cards that stay in play (§5)
// ---------------------------------------------------------------------------

/**
 * Is this effect of a card that stays in play part of how it enters, or of
 * its announcement? It runs as built (§5). Every other effect on the line is
 * the player's, with the hand tools.
 */
function entersWith(e: EffectPrimitive): boolean {
  // "During your minion phase, this vampire can lock this card to unlock"
  // (Rutor's Hand) is an ability in play.
  return places(e) || e.kind === "lockCardToUnlockBearer" || e.kind === "actionStealth" || e.kind === "actionTargetSeat";
}

/** Is there nothing on this line but the card entering play? Then the play
 *  has no window. A strike that puts its card on a minion is how the card
 *  enters, so it runs as built, and so does the combat-ends strike that Pass
 *  Through Shadow's entry rides on. */
const onlyEnters = (m: CardMode): boolean =>
  m.effects.every(entersWith) || m.effects.some((e) => e.kind === "afterCombatEnds" && places(e));

/**
 * Is the built handler, whole, the by-hand version too? It is when the card
 * has one line, and that line only puts the card in play: the by-hand part
 * ends as the card enters (§5), so nothing is left to do by hand. The entry
 * can be the card's own code (The Rack, a Justicar), and asks what it asks
 * of a built play.
 */
const entersAsBuilt = (spec: CardSpec | undefined): boolean =>
  spec === undefined || (spec.modes.length === 1 && spec.modes[0]!.variant === undefined && spec.modes.every(onlyEnters));

/** A line played in a combat: its window has the combat tools, and the built
 *  line goes along to say when it can be played (`asBuiltLine`). The two
 *  riders that the tools have for a combat-ends strike are the line's own. */
function combatLine(spec: CardSpec, m: CardMode, stays: boolean): CardMode {
  const after = m.effects.find((e): e is Effect<"afterCombatEnds"> => e.kind === "afterCombatEnds");
  const on = after?.continueAction;
  // "They can burn 1 blood to continue the action with +1 stealth" (Form of
  // Mist): the tool gives neither, so the window names it.
  const unblocked = on && on.bloodCost === 0 && on.stealth === 0 ? (on.action ?? "any") : undefined;
  const placed = stays ? m.effects.filter(entersWith) : [];
  return {
    ...m,
    effects: [
      {
        kind: "handCombat",
        window: combatWindowFor(m) as Effect<"handCombat">["window"],
        ...(m.effects.some(setsStrike) ? { strike: true as const } : {}),
        ...(unblocked ? { unblocked } : {}),
        ...(after?.burnBloodOpposing ? { afterCombatBurn: after.burnBloodOpposing } : {}),
        builtCard: {
          cantDo: cantDoOf(spec.name, m, stays),
          line: m.effects,
          ...(placed.length > 0 ? { enters: true as const } : {}),
        },
      },
      ...placed,
    ],
  };
}

/** The by-hand spec of a card that the readers refuse (§3, source 2), of
 *  every card that stays in play, and of every combat card and card with two
 *  types (`fromBuiltSpec`). */
function derivedSpec(spec: CardSpec, stays = false): CardSpec {
  const kept = stays
    ? spec
    : (Object.fromEntries(Object.entries(spec).filter(([k]) => SPEC_FIELDS[k as keyof CardSpec] === "keep")) as unknown as CardSpec);
  const modes = spec.modes.map((m): CardMode => {
    if (stays && onlyEnters(m)) return m;
    if (isCombatLine(spec, m)) return combatLine(spec, m, stays);
    const { effects, ...mode } = m;
    const timing = timingOf(effects);
    const usable = [...new Set([...(m.usable ?? []), ...timing.usable])];
    const gate = effects.find((e) => GATES.has(e.kind));
    const bleed = effects.some((e) => e.kind === "actionBleed");
    return {
      ...mode,
      ...(usable.length > 0 ? { usable } : {}),
      ...(timing.actingIf ? { actingIf: { ...timing.actingIf, ...m.actingIf } } : {}),
      ...(timing.blockerIf ? { blockerIf: { ...timing.blockerIf, ...m.blockerIf } } : {}),
      effects: [
        ...(isActionLine(spec, m) ? announcement(effects) : []),
        {
          kind: "handWindow",
          ...(bleed ? { beforeBurn: true as const } : {}),
          ...(effects.some(isPollingOnly) ? { polling: true as const } : {}),
          builtCard: {
            // The cancel tool does all of a "[REFLEX]" line.
            cantDo: isReflex(m) ? "" : cantDoOf(spec.name, m, stays),
            ...(gate ? { gate } : {}),
            ...(effects.some((e) => e.kind === "leaveTorpor") ? { leavesTorpor: true as const } : {}),
          },
        },
        ...(stays ? effects.filter((e) => entersWith(e) && ACTION_SHAPE[e.kind] !== "shape") : []),
      ],
    };
  });
  return { ...kept, ...(!stays && spec.cardType === "politicalAction" ? { referendumEffect: "other" as const } : {}), modes };
}

// ---------------------------------------------------------------------------
// The by-hand spec, from the hand readers (§3)
// ---------------------------------------------------------------------------

/** What the engine applies for an unbuilt card, because its player can't. For
 *  a built card it would be a second way to play the built effect, so the
 *  player does it, or the window names it. */
const ENGINE_APPLIED: ReadonlySet<EffectPrimitive["kind"]> = new Set<EffectPrimitive["kind"]>([
  "blockRestriction",
  "noReactionsFromChosen",
  "playFromHand",
  "moveFromAshHeap",
  "searchEquip",
]);

/** The built line that a line the readers read is: at its level, with a
 *  Discipline in common when the card has several there. */
function builtLineOf(spec: CardSpec | undefined, m: CardMode): CardMode | undefined {
  const at = (spec?.modes ?? []).filter((b) => b.level === m.level && !isReflex(b));
  const same = at.find((b) => JSON.stringify(b.discipline) === JSON.stringify(m.discipline));
  return same ?? at[0];
}

/** Rules that limit the card's own plays. */
const isLimitRule = (r: UsabilityRule): boolean => r.startsWith("oncePer");

/** The by-hand spec that the readers' def gives, with what the built card
 *  says and the readers don't look for: which lines are a frenzy and which
 *  wake, and the tags its action is announced with. */
function readSpec(def: HandCardDef, built: CardSpec | undefined): CardSpec {
  const spec = handSpecFor(def);
  const modes = spec.modes.map((m): CardMode => {
    const line = builtLineOf(built, m);
    const wake = line?.effects.find((e) => e.kind === "wake" || e.kind === "wakeOther");
    const kept = m.effects.filter((e) => !ENGINE_APPLIED.has(e.kind));
    const window = kept.some((e) => e.kind === "handWindow" || e.kind === "actionEnterCombat");
    const effects = window ? kept : [...kept, { kind: "handWindow" as const }];
    // "[ani] or [cel] …": the readers keep the first icon only. No unbuilt
    // card prints one, so the built line answers here.
    const either = line?.discipline;
    const orIcons = Array.isArray(either) && typeof m.discipline === "string" && either.includes(m.discipline);
    return {
      ...m,
      ...(orIcons ? { discipline: either } : {}),
      ...(line?.frenzy ? { frenzy: true as const } : {}),
      effects: effects.map((e) =>
        e.kind === "handWindow" ? { ...e, builtCard: { cantDo: cantDoOf(def.name, m), ...(wake ? { gate: wake } : {}) } } : e,
      ),
    };
  });
  const limits = leveledLimits(def) ? (built?.usable ?? []).filter(isLimitRule) : [];
  return {
    ...spec,
    ...(limits.length > 0 ? { usable: [...spec.usable, ...limits] } : {}),
    ...(built?.frenzy ? { frenzy: true } : {}),
    ...(built?.actionTags ? { actionTags: built.actionTags } : {}),
    // "Lost in Crowds and Into Thin Air cannot both be played on the same
    // action", whichever way either is played (§6).
    ...(built?.notWithThisAction ? { notWithThisAction: built.notWithThisAction } : {}),
    modes,
  };
}

/** Does the def limit one line of the card ("only one X at superior each
 *  turn")? Such a limit counts plays by their variant, which a built play
 *  and a by-hand play don't share. The built card's own rule counts both. */
const leveledLimits = (def: HandCardDef): boolean =>
  (def.limits ?? []).some((l) => l.level !== undefined || l.disciplines !== undefined);

// ---------------------------------------------------------------------------
// The two versions in one handler (§4)
// ---------------------------------------------------------------------------

/** A built card's by-hand version. */
export interface ByHandVersion {
  handler: CardHandler;
  /** Whether the readers read the card, its built spec gave the version,
   *  `byhand-cards.ts` did, or it's the built handler itself, for a card
   *  that only enters play. */
  from: "readers" | "spec" | "written" | "built";
  /** What each of its variants starts with (`OWN_STEM`). */
  stem: string;
  /** Each by-hand line, by `lineKey`, as the built line's level and variant. */
  builtLine: Map<string, { level: DisciplineLevel; variant: string | undefined }>;
}

const lineKey = (level: DisciplineLevel | null, variant: string | undefined): string => `${level ?? ""}|${variant ?? ""}`;

const versions = new WeakMap<CardHandler, ByHandVersion | null>();

/** The by-hand version of a built card, or null when it has none
 *  (`noHandPlay`). */
export function byHandVersion(name: string, built: CardHandler): ByHandVersion | null {
  const known = versions.get(built);
  if (known !== undefined) return known;
  const v = noHandPlay(name, built) === null ? makeVersion(name, built) : null;
  versions.set(built, v);
  return v;
}

/** The part of a card that its spec gives, when `byhand-cards.ts` has code
 *  for the rest (Decapitate's strike). */
function specPart(name: string, level: DisciplineLevel): CardHandler {
  const spec = specOf(name)!;
  const part = derivedSpec({ ...spec, modes: spec.modes.filter((m) => m.level === level) });
  return withHandWindow(compileSpec({ ...part, modes: part.modes.map((m) => ({ ...m, variant: handVariantOf(m, HAND_VARIANT) })) }));
}

/** The by-hand version of a card with code in `byhand-cards.ts`. */
function writtenVersion(name: string, built: CardHandler, written: WrittenPlay): ByHandVersion {
  const stem = stemOf(name);
  const part = written.fromSpec && specPart(name, written.fromSpec);
  const builtLine: ByHandVersion["builtLine"] = new Map();
  for (const l of [...written.lines, ...(written.fromSpec ? [{ level: written.fromSpec }] : [])]) {
    builtLine.set(lineKey(l.level, handVariantOf(l, stem)), { level: l.level, variant: "variant" in l ? l.variant : undefined });
  }
  const h: Record<string, unknown> = { ...built };
  for (const key of Object.keys(HOOKS) as Array<keyof CardHandler>) {
    const hook = HOOKS[key];
    if (hook.of !== "play" && hook.of !== "playedVersion") continue;
    delete h[key];
    // What the play is, to the engine: the same as the built line.
    const at = hook.of !== "play" ? -1 : hook.mark === "mode" ? 1 : hook.mark === "actorMode" ? 2 : -1;
    const b = built[key] as AnyFn | undefined;
    if (at >= 0 && b) h[key] = (...args: unknown[]) => b.apply(built, args.map((a, i) => (i === at ? builtVariantOf(a as string | undefined, stem) : a)));
    // …and what its part from the spec asks before it's played.
    else if (part?.[key] !== undefined) h[key] = part[key];
  }
  const options: CardHandler["options"] = (card, ctx) => [
    ...(part?.options(card, ctx) ?? []),
    ...(written.options?.(built, card, ctx) ?? built.options(card, ctx)).map((o) => {
      if (o.kind !== "playCard") return o;
      const variant = handVariantOf(o.params, stem);
      return { ...o, id: `${o.id}:${variant}`, params: { ...o.params, variant } } satisfies PlayOption;
    }),
  ];
  const resolve: CardHandler["resolve"] = (play, ops) => {
    if (part && play.mode === written.fromSpec) return part.resolve(play, ops);
    const { variant, ...params } = play.params;
    const line = builtVariantOf(variant, stem);
    written.resolve({ ...play, params: { ...params, ...(line !== undefined ? { variant: line } : {}) } }, ops, built);
  };
  const handler = withHandWindow(Object.assign(h as unknown as CardHandler, { options, resolve }));
  return { handler, from: "written", stem, builtLine };
}

function makeVersion(name: string, handler: CardHandler): ByHandVersion {
  const written = writtenFor(name);
  if (typeof written === "object" && "resolve" in written) return writtenVersion(name, handler, written);
  const built = specOf(name);
  const stem = stemOf(name);
  const builtLine: ByHandVersion["builtLine"] = new Map();
  const stays = staysInPlay(name, handler);
  if (stays && (written === "entersAsBuilt" || entersAsBuilt(built))) {
    const level = built?.modes[0]!.level ?? "basic";
    builtLine.set(lineKey(level, stem), { level, variant: undefined });
    return { handler, from: "built", stem, builtLine };
  }
  // A card that stays in play has its built spec's checks, even if the
  // readers read it: they find the same ones (§5, "As built").
  const card = libraryCard(name)!;
  const own = typeof written === "object" ? written.spec : undefined;
  const def = stays || own || fromBuiltSpec(card) ? undefined : handBuiltDef(card);
  const spec = own ?? (def ? readSpec(def, built) : derivedSpec(built!, stays));
  const modes = spec.modes.map((m): CardMode => {
    const variant = handVariantOf(m, stem);
    // The built card has one line, for whichever Disciplines play it.
    const line = own ? { level: m.level, variant: undefined } : def ? builtLineOf(built, m) : m;
    if (line) builtLine.set(lineKey(m.level, variant), { level: line.level, variant: line.variant });
    return { ...m, variant };
  });
  const compiled = compileSpec({ ...spec, modes });
  const h = withHandWindow(compiled);
  if (def) {
    // The limits that no built rule spells count plays by name, so either
    // way of playing the card uses them for both (§6).
    const limits = (def.limits ?? []).filter((l) => l.level === undefined && l.disciplines === undefined);
    withHandLimits({ ...def, limits }, h);
  }
  if (own) {
    // "More than one Discipline can be used to play this card": the play is
    // with every one that the actor has, as the built one is, and not only
    // with the one that its line needs.
    const { requiresDisciplines, disciplinesUsed } = handler;
    delete (h as Partial<CardHandler>).requiresDisciplines;
    delete (h as Partial<CardHandler>).disciplinesUsed;
    Object.assign(h, { ...(requiresDisciplines ? { requiresDisciplines } : {}), ...(disciplinesUsed ? { disciplinesUsed } : {}) });
  }
  backfillCentralQueries(h);
  return { handler: h, from: own ? "written" : def ? "readers" : "spec", stem, builtLine };
}

/** The def a hand window reads what the card prints from: a look, a counter
 *  it gives, Blind Spot's pair. Undefined for a card the readers refuse. */
export function builtHandDef(name: string): HandCardDef | undefined {
  const card = libraryCard(name);
  return card && handBuiltDef(card);
}

/** The by-hand options: the by-hand version's own, each with the mark, a
 *  "hand" variant, and an ID that has it. Only for a card in hand: a card
 *  stored on another is played as the built one (§2). */
function byHandOptions(version: ByHandVersion, card: Parameters<CardHandler["options"]>[0], ctx: PlayContext): LegalOption[] {
  if (!handPlayBuiltOn(ctx.state)) return [];
  const { handler: hand, stem } = version;
  // "Only one Giant's Blood can be played in a game." The engine asks this
  // of the built handler, but two built cards keep the limit in their own
  // code, where only a built play meets it (§6).
  const once = hand.oncePerGameName;
  if (once !== undefined && ctx.state.eventLog.some((e) => e.type === "CardPlayed" && e.name === once)) return [];
  // One that Charming Lobby set aside is still in the hand [ANK 20220704].
  if (!ctx.state.seats.some((s) => s.id === ctx.seat && handCards(s).some((c) => c.id === card.id))) return [];
  // Its reasons aren't given: "why can't I play this" is about the built card.
  const { refuse: _refuse, ...quiet } = ctx;
  return hand.options(card, quiet).map((o) => {
    if (o.kind !== "playCard") return o;
    // A master, a card played with several Disciplines, and a card that
    // enters as built have no variant.
    const named = isHandVariant(o.params["variant"], stem);
    return {
      ...o,
      id: named ? o.id : `${o.id}:${stem}`,
      params: { ...o.params, ...(named ? {} : { variant: stem }), [BY_HAND_PARAM]: "1" },
    } satisfies PlayOption;
  });
}

type AnyFn = (...args: unknown[]) => unknown;

/** Was the play that this call is about made by hand? */
function markedByHand(mark: Mark, args: unknown[], stem: string): boolean {
  switch (mark) {
    case "mode":
      return isHandVariant(args[1] as string | undefined, stem);
    case "actorMode":
      return isHandVariant(args[2] as string | undefined, stem);
    case "option":
      return playedByHand((args[0] as PlayOption).params);
    case "play":
      return playedByHand((args[0] as CardPlayFrame).params);
    case "action":
      return playedByHand((args[0] as ActionFrame).card?.params);
    case "referendum":
      return (args[0] as ReferendumFrame).byHand === true;
    case "choice": {
      const key = (args[0] as ChoiceFrame).key;
      return key === HAND_WINDOW_KEY || key === HAND_LOOK_KEY;
    }
    case "params":
      return playedByHand(args[1] as Record<string, string>);
  }
}

/**
 * One handler with both versions of a card. A hook that only one version has
 * gives undefined for the other, which is what the engine's optional call
 * would have given. `on`: the by-hand version's windows open only while the
 * switch is on, but everything else stays, so that what is open by hand when
 * it goes off can finish (§7).
 */
function withByHand(built: CardHandler, version: ByHandVersion, on: boolean): CardHandler {
  const hand = version.handler;
  const out: Record<string, unknown> = { ...built };
  for (const key of Object.keys(HOOKS) as Array<keyof CardHandler>) {
    const hook = HOOKS[key];
    if (hook.of !== "play" && hook.of !== "printedLine") continue;
    const b = built[key] as AnyFn | undefined;
    const h = hand[key] as AnyFn | undefined;
    if (hook.of === "printedLine") {
      if (!b) continue;
      out[key] = (mode: DisciplineLevel | null, variant?: string, ...rest: unknown[]) => {
        if (!isHandVariant(variant, version.stem)) return b.call(built, mode, variant, ...rest);
        const line = version.builtLine.get(lineKey(mode, variant));
        return b.call(built, line ? line.level : mode, line?.variant, ...rest);
      };
      continue;
    }
    if (!b && !h) continue;
    const { mark } = hook;
    out[key] = (...args: unknown[]) => (markedByHand(mark, args, version.stem) ? h?.apply(hand, args) : b?.apply(built, args));
  }
  const windows = new Set<DeckGatedWindow>([...(built.deckGatedWindows ?? []), ...(on ? (hand.deckGatedWindows ?? []) : [])]);
  if (windows.size > 0) out["deckGatedWindows"] = [...windows];
  const options: CardHandler["options"] = (card, ctx) => [...built.options(card, ctx), ...byHandOptions(version, card, ctx)];
  out["options"] = options;
  out["byHand"] = hand;
  return out as unknown as CardHandler;
}

/** Per shared registry, one for each setting of the switch. It must not
 *  depend on when it's asked for: a search builds an engine straight from a
 *  state in the middle of a game. */
const wrapped = new WeakMap<HandlerRegistry, { on?: HandlerRegistry; off?: HandlerRegistry }>();

/** `base` with each built card that can be played by hand holding both of
 *  its versions, in a NEW object. For a table that has used the switch. */
export function withBuiltByHand(base: HandlerRegistry, on: boolean): HandlerRegistry {
  let of = wrapped.get(base);
  if (!of) wrapped.set(base, (of = {}));
  const known = on ? of.on : of.off;
  if (known) return known;
  const registry: HandlerRegistry = { ...base };
  for (const [name, built] of Object.entries(base)) {
    const version = byHandVersion(name, built);
    if (version) registry[name] = withByHand(built, version, on);
  }
  of[on ? "on" : "off"] = registry;
  return registry;
}
