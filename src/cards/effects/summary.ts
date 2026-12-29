/**
 * WHAT A PLAY WOULD DO, coarsely — the richer-options principle applied to
 * the largest remaining gap (docs/richer-options-design.md §5).
 *
 * The AI scored every `playCard` option by its live cost and the window it
 * was offered in, and by nothing else: a 4-pool master that wins the game
 * and a 4-pool master that does nothing scored identically. Measured, that
 * is **11.7% of every real choice** in a game.
 *
 * The fix is the same one the block arithmetic and the live bleed took:
 * **the engine is the only thing that knows what an option does, so it
 * says.** The alternative — teaching the policy to read card text — would
 * be a second model of the card pool, drifting away from the first from
 * the day it was written.
 *
 * This is deliberately a SUMMARY and not a description. It answers "what
 * family of thing does this do, and how big", which is what a scoring
 * policy needs and roughly what a player reads off a card at a glance. It
 * is not enough to simulate a play, and it is not meant to be: a search
 * agent evaluates by applying the move, not by reading this.
 *
 * THE TABLE IS EXHAUSTIVE ON PURPOSE. `Record<EffectPrimitive["kind"], …>`
 * means TypeScript refuses to compile when a 136th primitive is added
 * without classifying it. A `default:` case would have been shorter and
 * would have let a new primitive be silently worth nothing — this
 * project's oldest failure shape, where a value that is empty for the
 * wrong reason looks exactly like one that is correctly empty. Classifying
 * a new primitive is one line; noticing that a card silently scores as
 * furniture is an afternoon.
 */

import type { PlayEffect, PlayEffectTag } from "../../engine/options.ts";
import { TITLE_VOTES } from "../../engine/state.ts";
import type { ConditionalStatic, PermanentStatics } from "../../engine/state.ts";
import type { CardSpec, EffectPrimitive } from "./spec.ts";

/**
 * Every primitive, and the family it belongs to. `null` means "carries no
 * value a policy can weigh" rather than "not classified yet" — the
 * distinction matters, because the compiler cannot tell them apart and a
 * reader can.
 *
 * Signs are NOT encoded here. A tag says which currency a play deals in;
 * the amount says how much, and a modifier that reduces an opponent's
 * total carries a negative one. Who benefits is decided by the reader,
 * which is why `modifyBlockerIntercept` is tagged `stealth`: it lowers an
 * intercept, but it is played to get an action through.
 */
export const EFFECT_TAGS: Record<EffectPrimitive["kind"], PlayEffectTag | null> = {
  // Getting an action through, and stopping one.
  actionStealth: "stealth",
  bankStealth: "stealth",
  modifyStealth: "stealth",
  coinFlipUnblockable: "stealth",
  unlockActorAtEndOfTurn: "unlock",
  removeTopOfTargetCrypt: "deny",
  lookAtTargetLibrary: "deny",
  lookAtAllHandsThisTurn: "look",
  burnActingSeatPool: "poolDrain",
  drawOnBleedSuccess: "board",
  unlockOnBleedSuccess: "unlock",
  actionUnlockMinion: "unlock",
  actionLockMinion: "deny",
  actionBurnHavenOrLock: "deny",
  actionStripTitle: "deny",
  actionDamageMinion: "damage",
  actionTorporVampire: "damage",
  torporCombatOpponent: "damage",
  actionBurnBloodOrDamage: "damage",
  actionBurnLife: "damage",
  actionOthersDiscardRandom: "deny",
  actionDrawThenDiscard: "board",
  eachUnlockedVampireGainsBlood: "bloodGain",
  otherMinionPaysBlood: "stealth",
  blockCost: "stealth",
  blockRestriction: "stealth",
  blockersNeedDiscipline: "stealth",
  modifyBlockerIntercept: "stealth",
  modifyAllIntercept: "intercept",
  modifyFilteredIntercept: "intercept",
  modifyIntercept: "intercept",
  grantBurnForIntercept: "intercept",
  setStealthZero: "intercept",
  unlockAndAttemptBlock: "intercept",
  giveBlockerIntercept: "intercept",

  // A card played by hand (docs/hand-play-design.md §9.2): what it does is
  // applied by its player, so the engine knows only that it touches the
  // board. `board` is the most neutral family, and a bot never holds one
  // (§4). Not `null`: the untagged kinds are capped, deliberately.
  handWindow: "board",
  actionTargetSeat: "board",
  // A combat card played by hand (§9.5 step 4): a combat card, whatever
  // its player applies.
  handCombat: "combat",

  // Bleeding.
  actionBleed: "bleed",
  modifyBleed: "bleed",

  // Pool, in both directions — the currency the game is won in.
  poolGainOnBleedSuccess: "poolGain",
  moveOwnVampireBloodToPool: "poolGain",
  refClanBoon: "poolGain",
  // Both directions live in one primitive, so one tag has to cover a pool
  // gain, a pool burn and a blood burn. "poolGain" is the shape three of
  // the four cards using it take.
  refPerMinion: "poolGain",
  refPerSeatCards: "poolGain",
  // Tranche 3 wave 7 — the one-shot masters.
  gainPool: "poolGain",
  gainPoolThreshold: "poolGain",
  preyBurnsPoolIfRicher: "poolDrain",
  // Diablerie is a board swing the summary vocabulary has no word for, and
  // so is a table-wide blood burn: both report as board effects.
  actionDiablerize: "board",
  actionRescue: "board",
  refClanBloodBurn: "board",
  // Churning a hand changes what you can do next rather than the board, and
  // the vocabulary has no "cards" currency — `board` is the honest bucket.
  discardHandRedraw: "board",
  tableDiscardRedraw: "board",
  extraOnReplace: "board",
  redeemVampireFromAsh: "poolGain",
  actionGainPool: "poolGain",
  eachOwnReadyVampireBloodToPool: "poolGain",
  burnTorpidVampire: "deny",
  burnVampire: "deny",
  burnLocation: "deny",
  burnCostlyWeapon: "deny",
  rearrangeEquipment: "board",
  moveToVampires: "board",
  cryptToUncontrolled: null,
  lockAllMatching: "deny",
  barPreyMinionThisTurn: "barsMinion",
  contestLocation: "steal",
  distributePerVoteMargin: "poolGain",
  actionStealPool: "poolDrain",
  burnPoolVotedAgainst: "poolDrain",
  refAllocateBurn: "poolDrain",
  refBurnSeatOrLocation: "poolDrain",
  // A steal is a drain from the table's point of view: what the reader
  // wants warned about is losing pool, not the caller's matching gain.
  refStealPerSeat: "poolDrain",
  refClanDiversity: "poolGain",
  refLockClan: null,
  // One CHOSEN Methuselah's minions, the `lockAllMatching` reading — unlike
  // `refLockClan`, which locks the caller's own as readily as anyone's.
  refLockSeatMinions: "deny",
  refSwitchSeats: "seatSwap",
  refRemoveChosenMinion: null,
  refBurnAllKeepable: null,
  refEachSeatChoosesVampire: null,
  takeControlOfMinion: "board",
  refChooseSeatsBurn: "poolDrain",
  refLockAndAllocate: "poolDrain",
  refAllocateBloodBurn: "deny",

  // Blood.
  actionAddBloodToVampire: "bloodGain",
  actionGainBlood: "bloodGain",
  // A vampire back on the board: the `torporRescue` classification.
  leaveTorpor: "board",
  addBloodToReadyVampire: "bloodGain",
  addUncontrolledBlood: "bloodGain",
  bloodOnBleedSuccess: "bloodGain",
  bloodPerVoteMargin: "bloodGain",
  bloodToUncontrolledKin: "bloodGain",
  eachKinBloodToUncontrolled: "bloodGain",
  combatBloodStore: "bloodGain",
  combatBloodDrain: "steal",
  strikeBurnAllyOrRetainer: "damage",
  gainOpposingBloodLost: "bloodGain",
  refSectPayout: "bloodGain",
  uncontrolledSectBlood: "bloodGain",
  bankBloodSweep: "bloodGain",
  bankBloodSplit: "bloodGain",

  // Hurting a minion.
  aimRider: "damage",
  burnHandForStrength: "strengthForCards",
  // Ammo is a damage effect on four of the five cards; Caseless Rounds
  // buys an extra strike instead, but the tag names the family's usual
  // shape, the way `strikeDamage` does.
  loadAmmo: "damage",
  handStrikesAggravated: "damage",
  handStrikesThisAction: "handsThisAction",
  roundDamage: "damage",
  selfDamageAfterAction: "damage",
  strikeWeaponCost: "damage",
  cancelBlockCombat: "stealth",
  haymaker: "damage",
  strikePreventHandStrike: "prevent",
  strikeDamage: "damage",
  strikeHandBonus: "damage",
  strikeIncapacitate: "damage",

  // Not being hurt.
  autoPreventAfterFirst: "prevent",
  frenzyShield: "prevent",
  nullifyOpposingWeaponDamage: "prevent",
  prevent: "prevent",
  preventAll: "prevent",
  preventAllThisRound: "prevent",
  initialStrikeBuy: "prevent",
  disciplineStrikeBonus: "combat",
  preventEachRound: "prevent",
  treatAggravatedAsNormal: "prevent",
  treatOpposingStrikeAsNormal: "prevent",
  strikeDestroyEquipment: "combat",
  opposingStrength: "combat",
  strikeWeaponDamage: "combat",
  strikesUndodgeableRound: "combat",
  firstStrikeThisRound: "combat",
  swapStrikeOrder: "combat",
  handSizeOnNextRound: "combat",
  strikeStealEquipment: "combat",
  preventAllAggravated: "prevent",
  handStrikesAggravatedCombat: "combat",
  preventForOther: "prevent",
  strikeDodge: "prevent",

  // Positional advantage in a fight, which is not damage by itself.
  actionEnterCombat: "rush",
  actionPairCombat: "combat",
  actorCombatRider: "combat",
  addStrength: "combat",
  additionalStrike: "combat",
  noAdditionalStrikesSelf: "combat",
  afterCombatEnds: "combat",
  blockerCombatCostMod: "combat",
  blockerCombatRider: "combat",
  combatCredits: "combat",
  grantCloseManeuver: "combat",
  grantPress: "combat",
  takeEdge: "poolGain",
  burnEdgeForBleed: "bleed",
  preyMayTakeEdge: "poolGain",
  refGiveEdge: "poolGain",
  pressToStrikerIfDamaged: "combat",
  maneuver: "combat",
  setRangeLong: "combat",
  press: "combat",
  trapPress: "combat",
  // A card a round, and no "cards" currency, so `board`.
  pressStepDraw: "board",
  longRangeStrike: "combat",
  maneuverForBlood: "combat",
  roundCloseManeuver: "combat",
  rushRiders: "combat",
  setStrength: "combat",
  startNewRound: "restartCombat",
  queueRematch: "restartCombat",
  reactAfterBlockCombat: "combat",

  // Politics.
  autoPassReferendum: "votes",
  autoPassNextOnPass: "votes",
  callChosenReferendum: "votes",
  autoPassNextNow: "votes",
  burnCallerOnFail: "poolDrain",
  payVotedForOnly: "poolGain",
  burnCallerAfterEffects: "poolDrain",
  burnPoolVotedForOnPass: "poolDrain",
  mirrorPoolLossToCaller: "poolDrain",
  attachFromAshHeapOnPass: "votes",
  putInPlayOnNarrowPass: "votes",
  // How many is the title's, in `summarisePermanent`.
  takeSoughtTitle: "votes",
  forceAbstain: "votes",
  changeVotes: "votes",
  modifyAllVotes: "votes",
  modifyVotes: "votes",
  restrictVotes: "votes",

  // Being able to act, and being able to react.
  discardPhaseUnlockOnBleed: "unlock",
  lockCardToUnlockBearer: "unlock",
  unlockActor: "unlock",
  // The hunt's referendum isn't called (Rebirth), as `cancelReferendum`.
  noBloodHunt: "deny",
  unlockAfterResolution: "unlock",
  unlockIfSuccessful: "unlock",
  huntBonus: "huntBonus",
  unlockMinion: "unlock",
  lockSelfUnlockOther: "unlock",
  unlockViaCorruption: "unlock",
  wake: "wake",
  noLockForBlocking: "wake",
  waiveBlockLock: "wake",
  bloodForVotes: "votes",
  taxVotesAgainst: "votes",
  wakeOther: "wake",

  // Taking away: cancels, failures, locks and bars. The whole family is
  // "the opponent does not get to do the thing", which is worth a lot in
  // VTES and was worth nothing to the policy.
  actionOnPermanent: "deny",
  actionRemoveFromAshHeap: "deny",
  actionStun: "deny",
  actionMakeRedList: "makesRedList",
  burnIfNotBlocking: "deny",
  cancelReferendum: "deny",
  // A second choice of strike, once the other strike is known.
  cancelOwnStrike: "strikeAgain",
  returnStrikeDamage: "returnedDamage",
  cancelStrikeCard: "deny",
  cancelCombatCard: "deny",
  cancelFrenzyOnSelf: "deny",
  combatCostModOnOpponent: "deny",
  // Inner Essence: cheaper combat cards, and nothing until one is played.
  combatCostCredit: "combat",
  continueAsUnblocked: "deny",
  corruptFailBlock: "deny",
  grantInterceptPenaltyBurn: "deny",
  endAction: "deny",
  failAction: "deny",
  actorToTorpor: "deny",
  actorBurnsBloodOrLife: "deny",
  cancelAction: "cancelsAction",
  blockerBurnsBlood: "deny",
  blockerToTorpor: "deny",
  failBlockAttempt: "deny",
  handStrikesOnly: "deny",
  interposeOnBlocker: "deny",
  lockFailedBlockers: "deny",
  lockMinion: "deny",
  lockTargetMinionOnBleed: "deny",
  noReactionsFromChosen: "deny",
  peekAndDiscard: "deny",
  preventUnlockDuringAction: "deny",
  redirectBleed: "deny",
  refBurnPerMinion: "deny",
  refExpelMinions: "deny",
  restrictOpponent: "deny",
  // Aura Reading's open hand — the effect form of `revealsOpposingHand`.
  openOpposingHand: "deny",
  setBleedZero: "deny",
  strikeCombatEnds: "deny",
  targetDiscardsOnBleed: "deny",
  targetLocksOwnMinion: "deny",
  // "Move an uncontrolled minion from your prey's uncontrolled region to
  // the bottom of his or her crypt" (Memory's Fading Glimpse).
  actionBuryUncontrolled: "deny",

  // Taking what belongs to somebody else.
  actionSteal: "steal",
  actionStealBlood: "steal",
  grantStealBloodStrike: "steal",
  refMoveLocation: "steal",
  stealMinionOnSuccess: "steal",
  strikeStealBlood: "steal",

  // Putting something on the table that lasts.
  afterResolutionAttach: "board",
  attachInCombat: "board",
  attachSelf: "board",
  attachSelfWeapon: "board",
  strikeAttachSelfWeapon: "board",
  attachToActorOnBlock: "board",
  attachToBlockedActor: "board",
  attachToOpponent: "board",
  becomesVampire: "board",
  burnAttachedToAttach: "board",
  cryptDrawOnBleedSuccess: "board",
  putInPlayOnSuccess: "board",
  refAttachToChosen: "board",
  refPutInPlay: "board",
  refPutInPlayOnSeats: "board",
  refNextOustPool: "poolGain",
  refSeatCounters: "damage",
  // Cards back from the ash heap: no "cards" currency, so `board`.
  refAshHeapToLibrary: "board",
  strikeAttachToVictim: "board",
  // "Equip with a weapon from your hand, cost as normal" (Angel's Gift,
  // Contraband, Piper) — the card that arrives is what the play is for.
  playFromHand: "board",
  moveFromAshHeap: "board",

  searchEquip: "search",
  // A vampire from the crypt to the uncontrolled region (Recruitment).
  searchCrypt: "search",

  // Real effects that a scoring policy has no way to weigh: they change
  // the price or the timing of something else rather than doing anything
  // themselves. Tagged `null` deliberately, not left out.
  delayReplaceFor: null,
  handSizeBonus: null,
  offerBlockerCancel: null,
  playCostMod: null,
};

/**
 * A card whose work is done from PLAY has no effects to summarise.
 *
 * MEASURED, and the reason this half exists: with only the primitive
 * table above, 36% of the `playCard` options in real games carried an
 * empty summary — and they were dominated by masters, allies and
 * retainers (Vessel, hunting grounds, Raven Spy, the Vozhd). Those are
 * exactly the cards an economy decision turns on, so leaving them blank
 * would have priced a Blood Doll and a blank sheet of paper the same.
 *
 * THESE TWO MAPS ARE PARTIAL, deliberately, where `EFFECT_TAGS` is
 * exhaustive. The asymmetry is the point: an unclassified *primitive*
 * would make a card silently worth nothing, while an unclassified
 * *permanent clause* still reports `board` — coarse, but true, since the
 * card really does put something lasting on the table. A missing entry
 * here loses precision; a missing entry there loses the card.
 */
const STATIC_TAGS: Partial<Record<keyof PermanentStatics, PlayEffectTag>> = {
  bleed: "bleed",
  bleedAgainstPrey: "bleed",
  bleedPerAttached: "bleed",
  bleedPerTargetAshVampire: "bleed",
  bleedFromCopy: "bleed",
  bleedFromClanBlood: "bleed",
  stealth: "stealth",
  intercept: "intercept",
  votes: "votes",
  ballots: "votes",
  voteBonus: "votes",
  ownBloodHuntControllerVotes: "votes",
  ownBloodVote: "votes",
  controllerPoliticalVotes: "votes",
  edgeVoteBonus: "votes",
  votesAfterEdgeBurned: "votes",
  strength: "combat",
  strengthFromLastRound: "combat",
  continuePressIfDamaged: "combat",
  pressPerCombat: "combat",
  mergedPressPerCombat: "combat",
  opposingCannotUseWeapons: "deny",
  continuePressPerCombat: "combat",
  maneuverPerCombat: "combat",
  maneuverFirstRound: "combat",
  maneuverForBloodPerCombat: "combat",
  meleeWeaponDamage: "combat",
  rangedDamageBonus: "combat",
  combatRoundDamage: "damage",
  burnToPrevent: "prevent",
  preventForCopy: "prevent",
  // Making yourself harder to stop is what a stealth card does, whether it
  // is spelled as stealth, as a toll on the blocker, or as a bar.
  blockToll: "stealth",
  burnsAllyBlocker: "stealth",
  globalBlockToll: "stealth",
  opposingInterceptPenalty: "stealth",
  cannotBeBlockedBy: "stealth",
  // Taking something away from the other side.
  cannotBlock: "deny",
  cannotHuntAsNormal: "deny",
  cannotBlockKind: "deny",
  cannotBlockTitledWhileUntitled: "deny",
  cannotBlockClans: "deny",
  cannotRushClans: "deny",
  cannotPlayCardTypes: "deny",
  cannotPlayActionCards: "deny",
  cannotPlayCardNames: "deny",
  untargetableByOthers: "deny",
  opposingCannotCombatEnds: "deny",
  opposingHandSizePenalty: "deny",
  revealsOpposingHand: "deny",
  opensPreyHand: "deny",
};

/** The named clauses of a `permanent` / `ally` block, where one says
 *  something sharper than "puts a card in play". Partial, as above. */
const PERMANENT_TAGS: Record<string, PlayEffectTag | PlayEffectTag[]> = {
  huntingGround: "bloodGain",
  moveBetweenVampires: "bloodGain",
  huntBloodToPool: "poolGain",
  unlockBloodForEdge: "bloodGain",
  afterActionBlood: "bloodGain",
  bleedSuccessBlood: "bloodGain",
  bleedSuccessPool: "poolGain",
  bloodToPool: "poolGain",
  actionPoolGain: "poolGain",
  unlockDrain: "poolDrain",
  unlockDrainOrBurnVampire: "poolDrain",
  unlockToll: "poolDrain",
  leaveReadyDrain: "poolDrain",
  combatLeaveDrain: "poolDrain",
  unlockPhaseDamage: "damage",
  bleedGrant: "bleed",
  declinedBleedBonus: "bleed",
  bleedForCounter: "bleed",
  stealthGrant: "stealth",
  bleedForBlood: "bleed",
  discardForIntercept: "intercept",
  interceptForBlood: "intercept",
  strengthForBlood: "combat",
  setRange: "combat",
  lockToChangeVotes: "votes",
  forcesAbstention: "votes",
  reduceBleedForBlood: "prevent",
  burnToFailBlock: "stealth",
  burnToFailAction: "prevent",
  gainIfAbstained: "bloodGain",
  freeDiscardUnlockOnPass: "unlock",
  // Aimed at its bearer, whose votes are what the card is worth.
  votesFromLostBearer: ["deny", "votes"],
  extraEquipStealth: "stealth",
  rushGrant: "combat",
  combatGrantForCounter: "combat",
  grantsStrikePerCombat: "combat",
  ownStrike: "damage",
  strike: "combat",
  preventForOther: "prevent",
  grantsTitle: "votes",
  politicalGrant: "votes",
  searchToHand: "search",
  searchEquipGrant: "search",
  masterSearchGrant: "search",
  torporRescue: "board",
  frenzyCancel: "deny",
  cancelMinionCardForBlood: "deny",
  // Poison for its bearer, so never for one of your own.
  bearerPoison: ["deny", "hurtsTarget"],
  bearerBurnsBloodOrIsBurned: ["deny", "drainsBearer"],
  preReferendumAmbush: "deny",
};

/** Some primitives name a size; most of the useful ones spell it the same
 *  way. A missing amount is not zero — it is "this one does not count in
 *  units", which the reader must not treat as nothing. */
function amountOf(p: EffectPrimitive): number | undefined {
  const o = p as unknown as Record<string, unknown>;
  for (const key of ["amount", "base", "value", "bonus", "count", "strengthEach"]) {
    const v = o[key];
    if (typeof v === "number") return v;
  }
  return undefined;
}

/** Accumulator: same tag twice collapses to one entry with the amounts
 *  added, because "+1 bleed and +1 bleed" is a two-bleed card and a policy
 *  reading a list would otherwise have to know to sum it. */
function add(byTag: Map<PlayEffectTag, number | undefined>, tag: PlayEffectTag, n?: number): void {
  if (!byTag.has(tag)) {
    byTag.set(tag, n);
    return;
  }
  const had = byTag.get(tag);
  byTag.set(tag, had === undefined ? n : had + (n ?? 0));
}

function finish(byTag: Map<PlayEffectTag, number | undefined>): PlayEffect[] {
  return [...byTag].map(([tag, amount]) => (amount === undefined ? { tag } : { tag, amount }));
}

/** Summarise one mode's effects. */
export function summariseEffects(effects: readonly EffectPrimitive[]): PlayEffect[] {
  const byTag = new Map<PlayEffectTag, number | undefined>();
  for (const e of effects) {
    // A seat's counters hurt its minions (Deploy the Hand) or burn its pool
    // (Sabbat Threat).
    const tag = e.kind === "refSeatCounters" && "unlockPool" in e ? "poolDrain" : EFFECT_TAGS[e.kind];
    if (tag) add(byTag, tag, amountOf(e));
    // The same primitive, with a hand strike in it (Stutter-Step superior).
    if (e.kind === "strikeDodge" && e.withHandStrike) add(byTag, "strikeAndDodge");
    if (e.kind === "strikeHandBonus" && e.endsCombatAfter) add(byTag, "endsCombatAfter");
    if (e.kind === "actionUnlockMinion" && e.unlockActor) add(byTag, "unlocksActor");
    if (e.kind === "actionDamageMinion" || e.kind === "actionBurnLife") add(byTag, "hurtsTarget");
    if (e.kind === "actionBurnHavenOrLock") {
      add(byTag, "locksTarget");
      if (e.damage !== undefined) {
        add(byTag, "damage", e.damage);
        add(byTag, "hurtsTarget");
      }
    }
    if (e.kind === "actionEnterCombat" && e.againstRedList) add(byTag, "huntsRedList");
    if (e.kind === "refAttachToChosen" && e.votesPerRedList) add(byTag, "makesRedList");    if (e.kind === "burnVampire" ||e.kind === "burnTorpidVampire") add(byTag, "burnsVampire");
    // Kindred Coercion's X vampires are picked, and priced, one at a time.
    if (e.kind === "changeVotes" || (e.kind === "forceAbstain" && !e.xTargets)) add(byTag, "silence");
    if (e.kind === "handStrikesAggravated") add(byTag, "aggravatedHands", e.bloodCost ?? 0);
    // Force of Will: the price of the action, whatever comes of it.
    if (e.kind === "selfDamageAfterAction" && e.evenIfBlocked) add(byTag, "hurtsActor", e.amount);
  }
  return finish(byTag);
}

/**
 * Summarise what a card puts into PLAY — the half that has no effects.
 *
 * `board` is unconditional for anything lasting, and the refinements go on
 * top rather than replacing it: a hunting ground is a card on the table
 * *and* a source of blood, and a policy weighing whether to spend four
 * pool wants both facts.
 */
export function summarisePermanent(spec: CardSpec): PlayEffect[] {
  const byTag = new Map<PlayEffectTag, number | undefined>();
  const perm = spec.permanent as Record<string, unknown> | undefined;
  if (perm || spec.ally) add(byTag, "board");
  // A weapon is on the table to hit with, which is not what `board`
  // conveys on its own.
  // `damage: null` is a weapon whose strike is not a damage strike, so it
  // contributes the tag without a size rather than a zero.
  if (spec.weapon) add(byTag, "damage", spec.weapon.damage ?? undefined);
  if (spec.rush) add(byTag, "combat");
  if (spec.ally) add(byTag, "combat", spec.ally.strength);
  if (spec.ally?.bleed) add(byTag, "bleed", spec.ally.bleed);
  if (!perm) return finish(byTag);
  for (const key of Object.keys(perm)) {
    if (perm[key] === undefined) continue;
    for (const tag of [PERMANENT_TAGS[key] ?? []].flat()) add(byTag, tag);
  }
  const statics = (perm["statics"] ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(statics)) {
    const v = statics[key];
    if (v === undefined || v === false) continue;
    // "This vampire gets -1 stealth" (New in Town) is something done TO its
    // bearer, not a stealth card.
    if (key === "stealth" && typeof v === "number" && v < 0) {
      add(byTag, "deny");
      add(byTag, "exposesBearer", -v);
      continue;
    }
    const tag = STATIC_TAGS[key as keyof PermanentStatics];
    if (tag) add(byTag, tag, typeof v === "number" ? v : undefined);
  }
  // The votes of the title that the card is (Guruhi Kholo).
  const sought = statics["titleSeeks"] as PermanentStatics["titleSeeks"];
  if (sought) add(byTag, "votes", TITLE_VOTES[sought.title]);
  // "This Malkavian gets +1 bleed" (Childling Muse): its condition is the
  // vampire the card was made for, so it's worth what a flat bonus is.
  for (const c of (statics["conditional"] ?? []) as ConditionalStatic[]) {
    const { bearerClan, bearerSect, ...rest } = c;
    if (bearerClan === undefined && bearerSect === undefined) continue;
    const [first, ...more] = Object.entries(rest);
    const tag = first && more.length === 0 ? STATIC_TAGS[first[0] as keyof PermanentStatics] : undefined;
    if (tag) add(byTag, tag, typeof first![1] === "number" ? first![1] : undefined);
  }
  return finish(byTag);
}

/** One card's whole summary for one mode: what it does, plus what it
 *  leaves on the table. */
export function summariseMode(spec: CardSpec, effects: readonly EffectPrimitive[]): PlayEffect[] {
  const byTag = new Map<PlayEffectTag, number | undefined>();
  for (const e of [...summariseEffects(effects), ...summarisePermanent(spec)]) {
    add(byTag, e.tag, e.amount);
  }
  return finish(byTag);
}
