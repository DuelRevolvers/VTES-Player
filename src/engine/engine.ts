/**
 * The sequencing engine (design §2): compute whose decision it is and the
 * complete list of legal options; apply the chosen option; repeat.
 *
 * Structure:
 *  - decision()  — settle automatic transitions, then build the current
 *                  DecisionPoint from the top frame. Idempotent.
 *  - choose(id)  — apply one offered option, append to the command log.
 *  - settle()    — perform every transition that requires no decision
 *                  (quiescent windows closing, block/strike/action
 *                  resolution, phase advances, ousting, game end).
 *  - emit(ev)    — the single mutation channel: log the event, apply it
 *                  to entities, apply frame reactions (e.g. TargetChanged
 *                  reopening blocks, §3.4).
 */

import {
  auraBonus,
  aurasInPlay,
  readAction,
  type ActionRead,
  mayTakeEquipment,
  cannotBeEquipped,
  playBar,
  locationBearers,
  damageAggravatedAgainst,
  immuneToDamage,
  disciplinesOf,
  minionHasTag,
  opposingDamageReductionOf,
  mayAttemptBlock,
  mayBlock,
  conditionalStaticNoAction,
  opposingGrantedStrength,
  uncontrolledCanTakeCounters,
  blockEligibleSeats,
  blockTollFor,
  rescueActorPays,
  rescuePrice,
  combatEndsBarred,
  owesBlockCost,
  rescueDiscountFor,
  blockWouldSucceed,
  capacityOf,
  costSourceAvailable,
  auraFillsHunt,
  bleedAnnounceTax,
  bleedGateBlood,
  bleedSurchargeFor,
  huntBonusOf,
  huntGain,
  huntingRestricted,
  stealHuntTargets,
  libraryBlockToll,
  currentBleed,
  currentIntercept,
  currentStealth,
  standingVotes,
  defendersFor,
  entersCombat,
  handCards,
  handCount,
  handSizeOf,
  baseMasterActions,
  castCounts,
  ignoredWhenFor,
  auraBlocksHunt,
  bearerCannotHunt,
  burnAnsweredAs,
  actionKeyOf,
  canRepeatAction,
  eventsThisTurn,
  heldHostage,
  torporActionTax,
  cannotDiablerize,
  owesDiablerie,
  tallyTaxAgainst,
  isRedList,
  isSecondCopyFor,
  isAdvancedName,
  isMergedCard,
  isOwnCard,
  mergePartner,
  mergeResult,
  vampireNameOf,
  TROPHY_AWARDED_TAG,
  TROPHY_TAG,
  directedActionsBarred,
  slaveBarred,
  slaveClanOf,
  halvedCost,
  playCostFor,
  untargetableBy,
  playCostModApplies,
  typesAsPlayed,
  predatorOf,
  preyOf,
  prospectiveBleed,
  rushTargetOk,
  minionsDirectedAt,
  sequencingOrder,
  startingLifeBonus,
  stealableMasters,
  becomeAnarchCost,
  controlsOtherReady,
  dormantTitleKey,
  effectiveTitle,
  titleContestKey,
  titleContestBloodCost,
  titleFitsSect,
  forcesTitleYield,
  bearerBarsCard,
  unlockSuppressed,
  cardRequiresDiscipline,
  defaultHuntStealthRemoved,
  methuselahsInGame,
  ballotSource,
  castsIn,
  pollingOptionsFor,
  prisciBlock,
  referendumPasses,
  referendumSettled,
  referendumTally,
  votesMayTurn,
  votesNotCast,
  withCostCredit,
  bearerFits,
  mayBearSought,
  oldestForTitle,
} from "./derived.ts";
import { rngInt } from "./rng.ts";
import type {
  CardActionParams,
  CardHandler,
  CardStrikeParams,
  EngineOps,
  HandlerRegistry,
  PlayContext,
  ReferendumCall,
  RegistryBuilder,
  VoteGrantTo,
} from "./handlers.ts";
import {
  deckGatedIndex,
  isGehennaCard,
  isMinionCardPlay,
  playedByHand,
  playedVersion,
  pricedCardOf,
  type DeckGatedWindow,
} from "./handlers.ts";
import type { DecisionPoint, LegalOption, WindowId } from "./options.ts";
import { COST_CREDIT, passOption } from "./options.ts";
import { RefusalSink, versionKey, type Refusal } from "./refusals.ts";
import type {
  ActionFrame,
  ActionKind,
  BlockAttemptFrame,
  BurningFrame,
  BurnPending,
  CardInstance,
  DelayedDrawCondition,
  HeldReplacement,
  OwedDraw,
  DrawDue,
  PlayedBy,
  ReplaceBy,
  ReplaceExtraOwed,
  CardInstanceId,
  CardPlayFrame,
  CastRecord,
  AfterCombatRider,
  AimRider,
  AmmoLoad,
  BloodDrain,
  ChoiceFrame,
  CombatFrame,
  CombatRoundDamageRider,
  ContestedCard,
  DisciplineLevel,
  Frame,
  GameEvent,
  GameState,
  HandSizeGrant,
  MinionKind,
  MinionId,
  RushRiders,
  MinionState,
  SeatState,
  PermanentAura,
  PaidManeuver,
  PermanentInPlay,
  PermanentCostSource,
  PermanentCounterSink,
  PendingDamage,
  EquipmentCreditPool,
  PermanentStatics,
  PlayCostCardType,
  PlayCostMod,
  ReferendumAfterEffect,
  ReferendumFrame,
  RushTargetFilter,
  SecretFrame,
  Sect,
  SeatId,
  Strike,
  StrikeKind,
  GrantedStrike,
  TitleMoveReason,
  TurnFrame,
  VoteGrants,
} from "./state.ts";
import {
  CONCEDE,
  HAND_PLAY_ON,
  HAND_STRIKE,
  NO_STRIKE,
  OUST_POOL,
  TIME_UP,
  TITLE_VOTES,
  gameWinner,
  burnedAtCombatEnd,
  dodgesOnly,
  isHandStrike,
  noteStrikeGifts,
  openGrants,
  ownStrikeOpen,
  ownStrikeRanged,
  weaponSpent,
  strikeChosen,
  strikeGiftsOf,
  takeBackStrike,
  handPlayBuiltOn,
  isHandPlaySwitch,
  isTableCommand,
  resolvePerSeat,
  secretSeat,
  CALLS,
  CALLS_ASIDE,
  CALLS_IN_PLAY,
} from "./state.ts";
import {
  canAct,
  canReact,
  cyclePass,
  cycleQuiescent,
  cycleRewind,
  cycleSeat,
  findMinion,
  findUncontrolled,
  getMinion,
  getSeat,
  isReady,
  maneuverBarred,
  nextStriker,
  pressBarred,
  damagedPresses,
  equipmentUseBarred,
  cardUseBarred,
  EQUIPMENT_USE_STATICS,
  spendCredit,
  usableCredits,
  weaponUseBarred,
  rangeAlreadySet,
  releaseHeldStrike,
  strikeForced,
  mustHunt,
  newCycle,
  standingSeats,
  turnSeatOf,
} from "./state.ts";


/**
 * The one `ChoiceFrame` key the ENGINE answers rather than a card
 * handler: p. 7's "immediately discard down … to match your hand size",
 * reached when a timed hand-size bonus lapses.
 * docs/temporary-hand-size-design.md §4
 */
const HAND_SIZE_DOWN = "handSizeDown";
/** Which way to play the card that Charming Lobby chose: a version of it, or
 *  its X, "chosen at resolution" [LSJ 20100819]. Asked only when there's more
 *  than one, and answered by the engine, which alone lists a card's plays. */
const CALL_VERSION = "callVersion";
/** "…draw an additional card and discard down to your hand size" (Infernal
 *  Pursuit): one discard for each additional card that arrived, answered by
 *  the engine for the same reason. docs/brujah-camarilla-design.md §14.4 */
const REPLACE_EXTRA_DISCARD = "replaceExtraDiscard";
/** Do two records name the same play, as far as `replaceBonusDraw` can tell?
 *  Compared by value: a saved game holds copies. */
const samePlay = (a: PlayedBy | undefined, b: PlayedBy | undefined): boolean =>
  a?.minion === b?.minion &&
  a?.acting === b?.acting &&
  (a?.types ?? []).join() === (b?.types ?? []).join() &&
  (a?.requires ?? []).join() === (b?.requires ?? []).join();
/**
 * Every event that adds a card to play, takes one out, or moves one to
 * another seat — the ways a hand size read off cards in play can change.
 * `emit` compares each seat's hand size around these and applies p. 7's
 * "immediately discard down to or draw up to match your hand size".
 * Before 0.11.98 only an ARRIVING card drew up, and only for its own
 * seat: a burned Elder Library left its controller over hand size, and
 * nothing asked them to discard (docs/tremere-antitribu-design.md §10.3).
 */
const HAND_SIZE_EVENTS: ReadonlySet<GameEvent["type"]> = new Set<GameEvent["type"]>([
  "PermanentEnteredPlay",
  "PermanentBurned",
  "PermanentShuffledIntoLibrary",
  "PermanentMoved",
  "PermanentSetAside",
  "EquipmentMoved",
  "CardTurnedDown",
  "CardTurnedUp",
  "ContestBegan",
  "ContestWon",
  "ControlChanged",
  "MovedToUncontrolled",
  "Ousted",
]);
/** "Send the opposing vampire to torpor. This card is transferred to that
 *  vampire" (Rowan Ring): what its strike does, by its own option or by a card
 *  that says "use a melee weapon strike". docs/laibon-design.md §2, K5 */
const TORPOR_STRIKE = { incapacitate: true, incapacitateVampireOnly: true, weaponFollowsVictim: true } as const;

/** `count` replacements due to one seat. `by` lists the minion plays among
 *  them, and can be shorter. */
function drawsDueFor(seat: SeatId, count: number, by: readonly PlayedBy[] = []): DrawDue[] {
  return Array.from({ length: count }, (_, i): DrawDue => ({ seat, ...(by[i] ? { by: by[i] } : {}) }));
}
/** Diablerie step 4 (p. 34): the older-victim Discipline gain. An
 *  ENGINE-owned choice key like the discard-down — it is a rule of the
 *  game, and no card is involved in it at all. */
const DIABLERIE_DISCIPLINE = "diablerieDiscipline";
/** "Choose X minions" (Bloodlust): the picks a play makes BEFORE it is
 *  announced (`CardHandler.prePlayPicks`). Engine-owned because the card is
 *  still in hand — there is no play frame yet for a handler to answer
 *  from — and the answer ends by playing the card.
 *  docs/bearer-rush-grants-design.md §5 */
const PRE_PLAY_PICK = "prePlayPick";

/**
 * A burnt vampire as it would come back from an ash heap (hand play
 * §12.10.4 build 2): "a new card", with no counters, cards or continuous
 * effects carried over [LSJ 20040726]. Only its printed traits are kept,
 * its printed title and sect restored (`printedTitle`, `printedSect`), and only its own
 * self-attached entry (its printed text), reset. Blood, region and lock
 * are the move's to set.
 */
function freshFromAshHeap(m: MinionState): MinionState {
  const title = m.printedTitle ?? { title: m.title, ...(m.titleCity !== undefined ? { titleCity: m.titleCity } : {}) };
  const self = m.attached.find((p) => p.card.id === m.id);
  return {
    ...(m.path !== undefined ? { path: m.path } : {}),
    ...(title.titleCity !== undefined ? { titleCity: title.titleCity } : {}),
    ...(m.nonUnique ? { nonUnique: true } : {}),
    ...(m.sterile ? { sterile: true } : {}),
    ...(m.playsAsVampire ? { playsAsVampire: { ...m.playsAsVampire } } : {}),
    id: m.id,
    name: m.name,
    kind: m.kind,
    controller: m.owner ?? m.controller,
    owner: m.owner ?? m.controller,
    blood: 0,
    capacity: m.capacity,
    strength: m.strength,
    bleedAmount: m.bleedAmount,
    locked: false,
    awake: false,
    inTorpor: false,
    disciplines: { ...(m.printedDisciplines ?? m.disciplines) },
    bledThisTurn: false,
    calledPoliticalThisTurn: false,
    title: title.title,
    clan: m.clan,
    sect: m.printedSect !== undefined ? m.printedSect : m.sect,
    cannotActThisTurn: false,
    playedSinceUnlock: [],
    attached: self
      ? [
          {
            card: { id: self.card.id, name: self.card.name },
            ...(self.controller !== undefined ? { controller: self.controller } : {}),
            ...(self.owner !== undefined ? { owner: self.owner } : {}),
            locked: false,
            usedThisPhase: false,
            statics: self.statics,
            tags: [...self.tags],
            ...(self.aura ? { aura: self.aura } : {}),
          },
        ]
      : [],
  };
}

/** Keep a vampire's printed title and city the first time either changes
 *  in play, for `freshFromAshHeap`. */
function notePrintedTitle(m: MinionState): void {
  m.printedTitle ??= { title: m.title, ...(m.titleCity !== undefined ? { titleCity: m.titleCity } : {}) };
}

/** "Spend 4 transfers and 1 pool counter" to merge (p. 37). */
const MERGE_TRANSFERS = 4;

/** The advanced card's Disciplines with the levels that `m` gained in play
 *  on top: "the counters and cards on the vampire already in play remain"
 *  (p. 37), and a level gained for good is as much the vampire's. */
function disciplinesMerged(m: MinionState, advanced: MinionState): MinionState["disciplines"] {
  const level = (d: DisciplineLevel | undefined): number => (d === undefined ? 0 : d === "basic" ? 1 : 2);
  const out = { ...advanced.disciplines };
  const printed = m.printedDisciplines ?? m.disciplines;
  for (const [d, now] of Object.entries(m.disciplines)) {
    const gained = level(now) - level(printed[d]);
    if (gained > 0) out[d] = level(out[d]) + gained >= 2 ? "superior" : "basic";
  }
  return out;
}

/**
 * `incoming`, the other version of `m`, joins it (p. 37). The vampire is the
 * one that was in play: its ID, blood, region, lock, counters, cards, and
 * the effects on it stay. "The advanced card applies in full", so the name,
 * clan, capacity, and Disciplines become its, and "the text on the base card
 * still applies, but the rest of the card is ignored". The sect and the
 * title are the engine's next steps (`mergeVampires`), as a sect change and
 * a title gained (`newTitle`).
 *
 * The title that the vampire has stays unless the merge brings one: "if a
 * vampire with a title gains another, they lose the first title" (p. 39),
 * and a contested one is yielded. The caller burns the card that gave the
 * old title (p. 43, "Title"). The base card's printed title is text, so it
 * stays (owner, 2026-12-24), unless the advanced card prints one, which has
 * precedence even if it was lost before the merge.
 *
 * Answers whether the title that the vampire had, or claimed, is gone.
 * docs/anarchs-design.md §8.8, docs/hand-play-merge-design.md §7
 */
function mergeInto(m: MinionState, incoming: MinionState, newTitle: boolean): boolean {
  const was = freshFromAshHeap(m);
  const joined = freshFromAshHeap(incoming);
  const upgrade = isAdvancedName(joined.name);
  const [base, advanced] = upgrade ? [was, joined] : [joined, was];
  let losesTitle = newTitle;
  if (upgrade) {
    const claim = m.titleContest ?? { title: m.title, city: m.titleCity };
    const gained = claim.title !== null && (claim.title !== base.title || claim.city !== base.titleCity);
    if (!gained && advanced.title !== null) losesTitle = true;
    m.disciplines = disciplinesMerged(m, advanced);
    m.name = advanced.name;
    m.clan = advanced.clan;
    m.capacity = advanced.capacity;
    if (advanced.path !== undefined) m.path = advanced.path;
    else delete m.path;
    if (advanced.sterile) m.sterile = true;
    else delete m.sterile;
  }
  if (losesTitle) {
    // A new one takes the old one's place when it's granted, so that "if
    // Sela becomes an archbishop" can see what the title was before.
    if (!newTitle) {
      m.title = null;
      delete m.titleCity;
    }
    delete m.titleContest;
  }
  m.printedTitle = {
    title: advanced.title,
    ...(advanced.titleCity !== undefined ? { titleCity: advanced.titleCity } : {}),
  };
  m.printedSect = advanced.sect;
  m.printedDisciplines = { ...advanced.disciplines };
  m.attached.push(...joined.attached.map((p) => ({ ...p, controller: m.controller })));
  m.merged = { base, advanced };
  return losesTitle;
}

/** Does this rush outcome keep the played card aside, out of the ash heap,
 *  until its combat is over? It may yet go into play: on the actor (Pillars
 *  Fall) or on the target (Monomancy). The outcome rider burns it when the
 *  condition misses. docs/rush-outcome-design.md §2 */
function holdsCardForOutcome(o: AfterCombatRider | null): boolean {
  return (
    o?.kind === "outcome" &&
    (o.effect.kind === "attachToActor" || o.effect.kind === "attachToOpposing")
  );
}

/** What an action costs its actor to ATTEMPT under "must burn 2 blood to
 *  attempt any action except hunts and actions to enter combat" (Enrage
 *  superior) — summed over the bearer's cards, so two copies charge 4. */
function actionTollFor(m: MinionState, kind: "hunt" | "enterCombat" | "other"): number {
  let n = 0;
  for (const p of m.attached) {
    const t = p.statics.actionToll;
    if (t && (kind === "other" || !t.exempt.includes(kind))) n += t.blood;
  }
  return n;
}

/** "Directed actions cost this vampire an additional blood" (Kaymakli
 *  Barrier, Talons of the Dead): two such cards charge 2. */
function directedSurchargeOf(m: MinionState): number {
  return m.attached.reduce((n, p) => n + (p.statics.directedActionBloodTax ?? 0), 0);
}

/**
 * The two questions an aim rider asks (Target Head, Target Hand).
 *
 * ENGINE-owned like the two above, for the reason recorded there: the
 * question is raised long after the card has finished resolving, from a
 * chokepoint the card cannot see, and three of the five aim cards would
 * otherwise each carry their own copy of the same answer.
 * docs/aim-design.md §4
 */
const AIM_SET_RANGE = "aimSetRange";
const AIM_BURN_WEAPON = "aimBurnWeapon";
/** "…discard a card that requires Auspex instead of locking for the block"
 *  (Lucubratio): the blocker's lock, asked as a question. Built in, beside
 *  the lock it replaces, so `lockBlockerForBlocking` stays the one place a
 *  blocker locks. docs/tremere-antitribu-design.md §7.3 */
const BLOCK_LOCK_DISCARD = "blockLockDiscard";
/** "Tremere slave" (p. 41): a blocked Tremere's controller may lock a
 *  slave to fight the blocker in its place. Engine-owned: a rule of the
 *  game, asked before the block's combat begins. */
const SLAVE_SWAP = "slaveSwap";
/** "Any ready vampire they control may enter combat with a marked Red List
 *  minion as a +1 stealth Ⓓ action that costs 1 blood" (p. 41). Ⓓ, so it
 *  can't be at your own minion. */
const RED_LIST_RUSH_COST = 1;
const RED_LIST_RUSH_TARGET: RushTargetFilter = { targets: "minion", othersOnly: true, redList: true };
const TROPHY_AWARD = "trophyAward";
const TROPHY_MOVE = "trophyMove";
/** Paying for, or yielding, a contest during your unlock phase (p. 17-18).
 *  Engine-owned for the same reason again: it is a rule of the game, and
 *  a contest can be over a card whose handler knows nothing about it — or
 *  over a title, where there is no card to ask at all.
 *  docs/contested-design.md §4 */
const CONTEST = "contest";
/** To which of the oldest vampires a title card moves: "move this card to
 *  (ONE OF) the oldest ready untitled Laibon Guruhi" (Guruhi Kholo).
 *  Engine-owned, because the move is (`settleTitleCards`).
 *  docs/laibon-design.md §5 question 3 */
const TITLE_MOVE = "titleMove";
/** "Minions must burn 1 blood to attempt to block", played while a minion is
 *  attempting (Tenebrous Form): pay to carry on, or resign the attempt and
 *  pay nothing [LSJ 20031121-2]. Engine-owned, as the toll is.
 *  docs/block-tax-design.md §3 */
const BLOCK_COST = "blockCost";

/**
 * The strike riders a dodge cancels: "dodge only cancels effects that are
 * directed at the dodging minion" (p. 33). Each of these is an effect on the
 * opposing minion: `burnBlood` (Oubliette: "if the strike is dodged, no
 * blood is burned" [LSJ 19980526]), `burnWindow` (it by hand), `damage` (Catatonic
 * Fear), `stun` (Kiss of Cathari) and `gainBlood` (Mercy for the Weak).
 * `continueAction` (Torrent, Form of Mist, Tool B) and `attachSelf` (Pass
 * Through Shadow) act on the striker or the action, so a dodge leaves them
 * be. Read by `queueStrikeRiders`. Hand play §14.17.2, questions 2 and 4.
 */
const ON_OPPOSING_MINION: ReadonlySet<AfterCombatRider["kind"]> = new Set<AfterCombatRider["kind"]>([
  "burnBlood",
  "burnWindow",
  "damage",
  "stun",
  "gainBlood",
]);

/**
 * What a NEW combat does to each after-combat rider of the combat it
 * replaces: Psyche!'s rematch (`settleCombat`) and Fast Reaction
 * (`reactAfterBlockCombat`). "Effects that end combat and then do something
 * else after combat (include continuing the action as if unblocked) will be
 * lost, except for unlock effects" [LSJ 19980109] [RTR 20020501].
 *
 * - `lost`: the "do something else" of a "Strike: combat ends" card.
 *   `damage` (Catatonic Fear), `attachSelf` (Pass Through Shadow),
 *   `continueAction` (Torrent, Form of Mist, Tool B), `gainBlood` (Mercy for
 *   the Weak), `stun` (Kiss of Cathari), `burnBlood` (Oubliette),
 *   `burnWindow` (Oubliette by hand).
 * - `kept`: a rider that is not the effect that ended the combat. `burnCard`
 *   (Trap's "burn this card at the end of combat"), `returnStoredBlood`
 *   (Morbidity's "after combat ends, move all the blood from this card…"),
 *   `halfStoredBlood` (Darkness Within's) and `outcome` (a rush action's own payoff).
 *
 * Keyed by the kind union, so a new rider kind fails typecheck until it is
 * sorted. An unlock is never a rider: `unlockSelf` is emitted as the strike
 * resolves. Hand play §14.17.3, question 6.
 */
const NEW_COMBAT_FATE: Readonly<Record<AfterCombatRider["kind"], "lost" | "kept">> = {
  damage: "lost",
  attachSelf: "lost",
  continueAction: "lost",
  gainBlood: "lost",
  stun: "lost",
  burnBlood: "lost",
  burnWindow: "lost",
  burnCard: "kept",
  returnStoredBlood: "kept",
  halfStoredBlood: "kept",
  outcome: "kept",
};
const kindsWhere = (fate: "lost" | "kept"): ReadonlySet<AfterCombatRider["kind"]> =>
  new Set(
    (Object.keys(NEW_COMBAT_FATE) as Array<AfterCombatRider["kind"]>).filter((k) => NEW_COMBAT_FATE[k] === fate),
  );
/** The after-combat riders a new combat drops (`NEW_COMBAT_FATE`). Read by
 *  `dropLostToNewCombat`, the one filter. */
export const LOST_TO_NEW_COMBAT: ReadonlySet<AfterCombatRider["kind"]> = kindsWhere("lost");
/** The after-combat riders a new combat keeps (`NEW_COMBAT_FATE`). */
export const KEPT_BY_NEW_COMBAT: ReadonlySet<AfterCombatRider["kind"]> = kindsWhere("kept");
/** Drop the riders that a replaced ending loses. The one filter for Psyche!'s
 *  rematch (`settleCombat`), Fast Reaction (`reactAfterBlockCombat`) and a new
 *  round after an early end (`startNewRound`). Hand play §14.17.17. */
function dropLostToNewCombat(cf: CombatFrame): void {
  cf.afterCombatEnds = cf.afterCombatEnds.filter((r) => !LOST_TO_NEW_COMBAT.has(r.kind));
}

/** "<cardId>/<blood>/<pool>[,…]" — the payment split a play option carried
 *  (docs/cost-sources-design.md §4). */
function parsePayFrom(
  raw: string | undefined,
): Array<{ cardId: CardInstanceId; blood: number; pool: number }> {
  if (!raw) return [];
  return raw.split(",").map((part) => {
    const [cardId, blood, pool] = part.split("/");
    if (!cardId) throw new Error(`bad payFrom: ${raw}`);
    return { cardId, blood: Number(blood ?? 0), pool: Number(pool ?? 0) };
  });
}

/** Prevention points a combatant can still spend on the current damage:
 *  the round-1 pool (Precognition), whatever is left of a per-round RATE
 *  (Bear's Skin superior, Tranquility Shield) and the combat-long pool
 *  (Beast Meld). docs/round-recurring-combat-design.md §2 */
function preventPoints(
  cf: CombatFrame,
  side: "acting" | "opposing",
  pd?: PendingDamage,
): number {
  return (
    cf.preventCredits[side] +
    (cf.round === 1 ? cf.preventCreditsFirstRound[side] : 0) +
    Math.max(0, cf.preventPerRound[side] - cf.preventPerRoundUsed[side]) +
    usableRoundCredits(cf, side, pd).length
  );
}

/**
 * The round pool's entries that this damage can actually be prevented with.
 * "This damage cannot be prevented by cards requiring Fortitude" (Blood
 * Fury, Soul Burn) reaches a CREDIT too, because the credit remembers what
 * its granting card required. docs/armour-design.md §4
 */
function usableRoundCredits(
  cf: CombatFrame,
  side: "acting" | "opposing",
  pd?: PendingDamage,
): string[][] {
  const pool = cf.preventCreditsRound?.[side] ?? [];
  const barred = pd?.noPreventBy;
  if (!barred || barred.length === 0) return pool;
  return pool.filter((ds) => !ds.some((d) => barred.includes(d)));
}

/** A combat card, by its printed type line: the hand cards a forced or
 *  committed strike shuts out (docs/meialua-ideas-design.md §4.6.1). */
function isCombatCard(h: CardHandler): boolean {
  return (h.costTypes?.(null, undefined) ?? []).includes("combat");
}

export class VtesEngine implements EngineOps {
  constructor(
    public readonly state: GameState,
    registry: HandlerRegistry,
    private readonly buildRegistry?: RegistryBuilder,
  ) {
    this.handlers = registry;
  }

  /** Replaced only by `tableCommand`, through `buildRegistry`. */
  private handlers: HandlerRegistry;

  /** Read it each time, and never keep it: the "Play cards by hand" switch
   *  replaces it in the middle of a game (`RegistryBuilder`). */
  get registry(): HandlerRegistry {
    return this.handlers;
  }

  /** Fresh action ids. The counter lives in `GameState`, NOT in a module
   *  variable: two engines in one process (a replay for undo, a batch of
   *  AI simulations) must each start from 1, or the same command log
   *  reproduces a game whose ids differ from the original — which would
   *  break the reproduction guarantee `commandLog` documents. */
  private freshId(prefix: string): string {
    this.state.idSeq = (this.state.idSeq ?? 0) + 1;
    return `${prefix}${this.state.idSeq}`;
  }

  /** While an action is resolving, choices are queued rather than pushed:
   *  the action pops its own frame at the end, which would take a choice
   *  frame with it (docs/choice-frames-design.md §3). Transient — never
   *  part of the serializable state, because it is always empty between
   *  decisions. */
  /** The card whose `resolve` is running, if any — transient, never state.
   *  docs/out-of-turn-cancels-design.md §4 */
  private resolvingPlay: CardPlayFrame | null = null;
  private deferChoices = false;
  private deferredChoices: Array<Parameters<VtesEngine["raiseChoice"]>[0]> = [];

  // -- frame helpers --------------------------------------------------------

  private top(): Frame | null {
    return this.state.frames.at(-1) ?? null;
  }

  private pop(): void {
    const gone = this.state.frames.pop();
    // Before anything that follows the combat reads a retainer or equipment.
    if (gone?.kind === "combat") this.syncCombatEntries();
  }

  /** Make the cards in play match the combats on the stack. Call it wherever
   *  a combat frame leaves the stack. */
  private syncCombatEntries(): void {
    this.syncSilencedCards();
    this.syncBarredEquipment();
  }

  /**
   * "The minion cannot use the discipline nor the maneuver provided if some
   * effect prevents him to use the equipment" [RTR 20010710].
   *
   * The maneuver is a credit, which `usableCredits` answers. The rest is in
   * the equipment's statics, where the readers see a minion and no combat.
   * So this takes `EQUIPMENT_USE_STATICS` out of the entry while its bearer
   * is barred, and puts them back afterward. Like the retainers', the set is
   * derived again from the combats on the stack each time, so equipment that
   * moves, arrives, or leaves in the middle needs no case of its own.
   * docs/anarchs-design.md §8.7
   */
  private syncBarredEquipment(): void {
    // Weapons are barred more often than the rest (Count Germaine).
    const barred = new Set<MinionId>();
    const disarmed = new Set<MinionId>();
    for (const f of this.state.frames) {
      if (f.kind !== "combat") continue;
      for (const side of ["acting", "opposing"] as const) {
        if (equipmentUseBarred(f, side)) barred.add(f[side]);
        if (weaponUseBarred(this.state, f, side)) disarmed.add(f[side]);
      }
    }
    const unusable = (m: MinionState, p: PermanentInPlay): boolean =>
      p.tags.includes("equipment") && (p.tags.includes("weapon") ? disarmed : barred).has(m.id);
    const match = (p: PermanentInPlay, bar: boolean): void => {
      if (bar && !p.withheld) {
        const kept: PermanentStatics = { ...p.statics };
        const withheld: PermanentStatics = {};
        for (const key of EQUIPMENT_USE_STATICS) {
          if (kept[key] === undefined) continue;
          Object.assign(withheld, { [key]: kept[key] });
          delete kept[key];
        }
        if (Object.keys(withheld).length === 0) return;
        // Replaced, never changed in place: a spec's statics are shared.
        p.statics = kept;
        p.withheld = withheld;
      } else if (!bar && p.withheld) {
        p.statics = { ...p.statics, ...p.withheld };
        delete p.withheld;
      }
    };
    for (const s of this.state.seats) {
      for (const p of s.permanents) match(p, false);
      for (const m of s.minions) {
        for (const p of m.attached) match(p, unusable(m, p));
      }
      for (const c of s.contested ?? []) {
        if (c.permanent) match(c.permanent, false);
        for (const p of c.minion?.attached ?? []) match(p, false);
      }
    }
  }

  /**
   * "Retainers employed by minions opposing Stanislava in combat lose their
   * abilities" [approved reading: docs/anarchs-design.md §5, question 11].
   *
   * The set is derived again from the combats on the stack each time, and
   * the entries are made to match it. So a retainer comes back however the
   * combat ends, and one that arrives, moves, or leaves in the middle needs
   * no case of its own. The contested zone is swept because a card there
   * keeps its entry; a burned card doesn't have one. `entering` is a combat
   * whose frame isn't on the stack yet. docs/anarchs-design.md §8.3
   *
   * A card that works only for a bearer of its sect or clan (`onlyForBearer`)
   * is silent on anybody else in the same way, so `emit` calls this as well
   * when a card arrives or moves, or a vampire changes sect.
   */
  private syncSilencedCards(entering?: { acting: MinionId; opposing: MinionId }): void {
    const silencer = (id: MinionId): boolean =>
      (findMinion(this.state, id)?.attached ?? []).some((p) => p.statics.silencesOpposingRetainers === true);
    const opposed = new Set<MinionId>();
    const combats: Array<{ acting: MinionId; opposing: MinionId }> = this.state.frames.filter(
      (f): f is CombatFrame => f.kind === "combat",
    );
    for (const c of entering ? [...combats, entering] : combats) {
      if (silencer(c.acting)) opposed.add(c.opposing);
      if (silencer(c.opposing)) opposed.add(c.acting);
    }
    const match = (p: PermanentInPlay, silent: boolean): void => {
      if (silent && !p.silenced) {
        p.silenced = { statics: p.statics };
        if (p.aura !== undefined) p.silenced.aura = p.aura;
        if (p.auras !== undefined) p.silenced.auras = p.auras;
        // Replaced, never changed in place: a spec's statics are shared.
        p.statics = {};
        delete p.aura;
        delete p.auras;
      } else if (!silent && p.silenced) {
        const had = p.silenced;
        p.statics = had.statics;
        if (had.aura !== undefined) p.aura = had.aura;
        if (had.auras !== undefined) p.auras = had.auras;
        delete p.silenced;
      }
    };
    for (const s of this.state.seats) {
      for (const p of s.permanents) match(p, false);
      for (const m of s.minions) {
        for (const p of m.attached) {
          const only = (p.silenced?.statics ?? p.statics).onlyForBearer;
          match(
            p,
            (opposed.has(m.id) && p.tags.includes("retainer")) || (only !== undefined && !bearerFits(m, only)),
          );
        }
      }
      for (const c of s.contested ?? []) {
        if (c.permanent) match(c.permanent, false);
        for (const p of c.minion?.attached ?? []) match(p, false);
      }
    }
  }

  action(): ActionFrame | null {
    for (let i = this.state.frames.length - 1; i >= 0; i--) {
      const f = this.state.frames[i];
      if (f && f.kind === "action") return f;
    }
    return null;
  }

  /** Whose game turn it is (the turn frame sits at the bottom of the
   *  stack). Cards that say "during your X phase" compare their controller
   *  to this, since some phase windows are offered to every seat.
   *
   *  The rule itself is `turnSeatOf` in state.ts — the transport's pass
   *  timer asks the same question of a state it holds, and two copies of
   *  it would drift. */
  private turnSeat(): SeatId {
    return turnSeatOf(this.state);
  }

  private referendum(): ReferendumFrame | null {
    for (let i = this.state.frames.length - 1; i >= 0; i--) {
      const f = this.state.frames[i];
      if (f && f.kind === "referendum") return f;
    }
    return null;
  }

  /**
   * Send a card that was set aside for an action back to its owner's hand
   * (Telepathic Vote Counting). "Discard down afterward" is the owner's
   * problem and is raised as a choice by the card that caused it — the
   * hand can belong to a Methuselah other than the one who played it.
   */
  private returnCardToHand(seat: SeatId, cardId: CardInstanceId, name: string): void {
    this.emit({ type: "CardReturnedToHand", cardId, name, seat });
  }

  private blockAttempt(): BlockAttemptFrame | null {
    for (let i = this.state.frames.length - 1; i >= 0; i--) {
      const f = this.state.frames[i];
      if (f && f.kind === "blockAttempt") return f;
    }
    return null;
  }

  private combatFrame(): CombatFrame | null {
    for (let i = this.state.frames.length - 1; i >= 0; i--) {
      const f = this.state.frames[i];
      if (f && f.kind === "combat") return f;
    }
    return null;
  }

  private requireCombat(): CombatFrame {
    const cf = this.combatFrame();
    if (!cf) throw new Error("no combat in progress");
    return cf;
  }

  private referendumFrame(): ReferendumFrame | null {
    for (let i = this.state.frames.length - 1; i >= 0; i--) {
      const f = this.state.frames[i];
      if (f && f.kind === "referendum") return f;
    }
    return null;
  }

  private sideOf(cf: CombatFrame, minion: MinionId | null): "acting" | "opposing" {
    if (minion === cf.acting) return "acting";
    if (minion === cf.opposing) return "opposing";
    throw new Error(`minion ${minion} is not a combatant`);
  }

  private findEntry(cardId: string): PermanentInPlay | null {
    for (const seat of this.state.seats) {
      const p = seat.permanents.find((x) => x.card.id === cardId);
      if (p) return p;
      for (const m of seat.minions) {
        const a = m.attached.find((x) => x.card.id === cardId);
        if (a) return a;
      }
    }
    return null;
  }

  /** The minion that a card in play is on, or null for one on none. */
  private bearerOf(cardId: CardInstanceId): MinionState | null {
    return this.state.seats.flatMap((s) => s.minions).find((m) => m.attached.some((p) => p.card.id === cardId)) ?? null;
  }

  private findPermanent(cardId: string): PermanentInPlay {
    const entry = this.findEntry(cardId);
    if (!entry) throw new Error(`no permanent in play: ${cardId}`);
    return entry;
  }

  /** Which Methuselah controls a card in play (p. 16). A recorded
   *  `controller` wins — a master card is controlled by the Methuselah who
   *  played it "even if it is played on a card controlled by another
   *  Methuselah". Absent that, the holder: the seat for a seat-level
   *  entry, the bearer's controller for a minion card (equipment,
   *  retainers), which is the p. 16 default. */
  /** The Methuselah controlling a card in play; null if it is gone.
   *  Public because a card effect needs it to aim at a permanent. */
  controllerOfEntry(cardId: CardInstanceId): SeatId | null {
    for (const seat of this.state.seats) {
      const own = seat.permanents.find((x) => x.card.id === cardId);
      if (own) return own.controller ?? seat.id;
      for (const m of seat.minions) {
        const att = m.attached.find((x) => x.card.id === cardId);
        if (att) return att.controller ?? m.controller;
      }
    }
    return null;
  }

  /**
   * Who an action that targets this card is directed at: its controller by
   * the rulebook. "A minion card in play is controlled by the controller of
   * the minion it is on" (p. 16), so burning your own vampire's Pulled Fangs
   * isn't directed, whoever played it (Lunatic Eruption [LSJ 20010328]).
   * Three kinds answer to the controller on the entry instead: a master
   * (p. 9, Haven Uncovered), a card that says "you still control this card",
   * and a location on a minion [LSJ 20090324].
   *
   * The entry's own `controller` is the PLAYER for every card put on
   * another Methuselah's minion, and ash heaps and payoffs read it, so
   * `controllerOfEntry` stays as it is. docs/tzimisce-design.md §8.7
   */
  private seatTargetedThrough(cardId: CardInstanceId): SeatId | null {
    for (const seat of this.state.seats) {
      for (const m of seat.minions) {
        const att = m.attached.find((x) => x.card.id === cardId);
        if (!att || isOwnCard(m, cardId)) continue;
        const h = this.registry[att.card.name];
        const answersToPlayer =
          h?.isMasterCard === true || h?.playerKeepsControl === true || att.tags.includes("location");
        if (!answersToPlayer) return m.controller;
      }
    }
    return this.controllerOfEntry(cardId);
  }

  /**
   * Whom an action is directed at, from what it targets and nothing else:
   * "if the action targets one or more other Methuselahs or things
   * controlled by other Methuselahs, then the action is called directed"
   * (p. 25). The Ⓓ is a reminder. One helper for action cards and for
   * actions that a card in play grants. docs/tzimisce-design.md §8.7
   */
  private aimOf(
    seat: SeatId,
    at: {
      bleed: boolean;
      minions: MinionId[];
      permanent: CardInstanceId | null;
      seat: SeatId | null;
      eachOther: boolean;
    },
  ): { target: SeatId | null; directed: boolean; targetSeats: SeatId[] | null } {
    // In the order they may block: clockwise from the acting Methuselah.
    const others = sequencingOrder(this.state, seat, []).slice(1);
    if (at.eachOther) return { target: null, directed: true, targetSeats: others };
    const hit = new Set<SeatId | null>(at.minions.map((id) => getMinion(this.state, id).controller));
    if (at.permanent !== null) hit.add(this.seatTargetedThrough(at.permanent));
    hit.add(at.seat);
    const seats = others.filter((s) => hit.has(s));
    if (seats.length > 1) return { target: null, directed: true, targetSeats: seats };
    if (seats.length === 1) return { target: seats[0]!, directed: true, targetSeats: null };
    // Prey is a bleed's default target, and a bleed is always directed (p. 20).
    if (at.bleed) return { target: preyOf(this.state, seat), directed: true, targetSeats: null };
    return { target: null, directed: false, targetSeats: null };
  }

  changeMinionControl(minionId: MinionId, to: SeatId): void {
    const m = getMinion(this.state, minionId);
    if (m.controller === to) return;
    // "You cannot voluntarily contest cards with yourself (IF SOME EFFECT
    // WOULD FORCE YOU TO CONTEST A CARD WITH YOURSELF, THEN YOU SIMPLY
    // BURN THE INCOMING COPY of the unique card)" (p. 17). Stealing is
    // the only effect that can force it, so this is where it belongs —
    // the sweep in settle cannot tell which copy is the incoming one.
    const taker = getSeat(this.state, to);
    const secondCopy =
      m.kind === "vampire"
        ? isSecondCopyFor(taker, m)
        : this.uniqueMinion(m) && taker.minions.some((x) => x.name === m.name);
    if (secondCopy) {
      this.burnMinion(minionId);
      return;
    }
    this.emit({
      type: "ControlChanged",
      target: "minion",
      id: minionId,
      from: m.controller,
      to,
    });
  }

  /**
   * "…take control of them until the end of your turn" (Puppet Master
   * superior). The only borrowed control in the pool: the return address
   * is recorded on the minion and honoured in `endTurn`, beside where
   * "cannot act this turn" expires. docs/taking-actions-design.md §3
   */
  borrowMinion(
    minionId: MinionId,
    to: SeatId,
    until: "endOfTurn" | "borrowerUnlock" | "borrowerNextTurnEnd" = "endOfTurn",
  ): void {
    const m = getMinion(this.state, minionId);
    if (m.controller === to) return;
    // Set BEFORE the move: `changeMinionControl` relocates the object
    // between seats, and the return address has to travel with it.
    m.controlRevertsTo = m.controller;
    // Default `endOfTurn` so Puppet Master, which was here first and says
    // nothing about a duration, means exactly what it always meant.
    if (until === "endOfTurn") delete m.controlRevertsAt;
    else m.controlRevertsAt = until;
    this.changeMinionControl(minionId, to);
  }

  /**
   * Give back every minion whose loan ends at `when`, for the seat whose moment
   * it is — the BORROWER's, never the owner's (§2).
   *
   * One helper for both moments: `endTurn` calls it for `endOfTurn` and the
   * unlock phase for `borrowerUnlock`, so a loan cannot be returned by one rule
   * and forgotten by the other.
   */
  private returnBorrowedMinions(
    borrower: SeatId | null,
    when: "endOfTurn" | "borrowerUnlock",
  ): void {
    for (const seat of [...this.state.seats]) {
      // `null` is every seat, which is what the end-of-turn sweep has always
      // done: a loan made out of turn ends at the next turn boundary, and
      // narrowing that now would change a rule this wave is not about.
      if (borrower !== null && seat.id !== borrower) continue;
      for (const m of [...seat.minions]) {
        const back = m.controlRevertsTo;
        if (back === undefined) continue;
        if ((m.controlRevertsAt ?? "endOfTurn") !== when) continue;
        delete m.controlRevertsTo;
        delete m.controlRevertsAt;
        // Their Methuselah may have been ousted while the loan ran; there
        // is then nobody to give them back to and they stay put.
        if (back !== seat.id && !getSeat(this.state, back).ousted) {
          this.changeMinionControl(m.id, back);
        }
      }
    }
  }

  changePermanentControl(cardId: CardInstanceId, to: SeatId): void {
    const from = this.controllerOfEntry(cardId);
    if (from === null || from === to) return;
    // The same p. 17 rule as for a stolen minion: a forced self-contest
    // burns the incoming copy rather than starting one.
    const moving = this.findEntry(cardId);
    if (moving && this.registry[moving.card.name]?.isUnique === true) {
      const taker = getSeat(this.state, to);
      const already =
        taker.permanents.some((p) => p.card.name === moving.card.name) ||
        taker.minions.some((m) =>
          m.attached.some((p) => !isOwnCard(m, p.card.id) && p.card.name === moving.card.name),
        );
      if (already) {
        this.burnPermanent(cardId);
        return;
      }
    }
    this.emit({ type: "ControlChanged", target: "permanent", id: cardId, from, to });
    // "…or its controller changes" (The Rack): the new controller's copy
    // of the card text runs now.
    const entry = this.findEntry(cardId);
    if (entry) this.registry[entry.card.name]?.onControlChanged?.(entry, to, this, from);
    if (entry) this.rehomeLocation(entry, to);
  }

  /**
   * A location ON A MINION (Palatial Estate, Pier 13) "may be put on any
   * minion if the controller changes. If the new controller has no
   * minions, it is burned" [RTR 19960112]. The location's own handler asks
   * (`rehomeChoice`, compile.ts), as soon as control changes.
   * docs/brujah-antitribu-design.md §10.6
   */
  private rehomeLocation(entry: PermanentInPlay, to: SeatId): void {
    // The printed "represents a location and does not count as equipment".
    // Any other location on a minion would be a master, which stays put.
    if (!entry.tags.includes("location") || !entry.tags.includes("notEquipment")) return;
    const bearer = this.state.seats
      .flatMap((s) => s.minions)
      .find((m) => m.attached.some((p) => p.card.id === entry.card.id));
    if (bearer?.controller === to) return;
    if (locationBearers(this.state, this.registry, entry, to).length === 0) {
      this.burnPermanent(entry.card.id);
      return;
    }
    this.raiseChoice({
      seat: to,
      cardName: entry.card.name,
      cardId: entry.card.id,
      key: "rehome",
    });
  }

  /** Hand size = 7 + statics (p. 7): draw up when it grows. */
  private handSizeOf(seatId: SeatId): number {
    return handSizeOf(this.state, seatId);
  }

  private reconcileHandSize(seatId: SeatId): void {
    const seat = getSeat(this.state, seatId);
    while (handCount(this.state, seatId) < this.handSizeOf(seatId) && seat.library.length > 0) {
      // STOP when the draw did not actually happen. A draw can be
      // redirected to a store (Black Market Cache, Shilmulo Tarot), which
      // asks a question instead of drawing — and this loop's condition is
      // unchanged by asking, so it span forever. Worse, inside action
      // resolution `raiseChoice` only queues, so it emitted no event and
      // pushed no frame: an invisible infinite loop that exhausted the
      // heap. The queued question draws when answered, and the next event
      // brings the hand back here.
      if (!this.drawToReplace(seatId, "extra")) return;
    }
  }

  /** Each standing seat's hand size before a `HAND_SIZE_EVENTS` event, and
   *  the card it is about (read now: a burned card is gone afterward). */
  private handSizesBefore(ev: GameEvent): {
    sizes: Map<SeatId, number>;
    cardName: string;
    cardId: CardInstanceId;
  } {
    const sizes = new Map<SeatId, number>();
    for (const s of this.state.seats) {
      if (!s.ousted) sizes.set(s.id, this.handSizeOf(s.id));
    }
    const cardId = "cardId" in ev && typeof ev.cardId === "string" ? ev.cardId : "";
    const cardName =
      ("name" in ev && typeof ev.name === "string" ? ev.name : undefined) ??
      (cardId ? this.findEntry(cardId)?.card.name : undefined) ??
      "Hand size";
    return { sizes, cardName, cardId: cardId || "rule" };
  }

  /** p. 7: "Whenever an effect changes your hand size … immediately
   *  discard down to or draw up to match your hand size." */
  private reconcileHandSizes(before: {
    sizes: Map<SeatId, number>;
    cardName: string;
    cardId: CardInstanceId;
  }): void {
    for (const [seatId, was] of before.sizes) {
      if (getSeat(this.state, seatId).ousted) continue;
      const now = this.handSizeOf(seatId);
      if (now > was) this.reconcileHandSize(seatId);
      else if (now < was) this.reconcileHandSizeDown(seatId, before.cardName, before.cardId);
    }
  }

  // -- the mutation channel -------------------------------------------------

  emit(ev: GameEvent): void {
    // "A Methuselah cannot gain pool during their own turn unless they
    // have the Edge or at least 1 victory point — instead, any pool they
    // would gain goes to the blood bank" (The Rising). The blood bank is
    // unmodelled and infinite, so the gain simply does not happen — and
    // the event is DROPPED rather than applied as zero, because the fuzz
    // proves pool conservation by replaying the log, and a logged gain
    // that never landed would make the replay disagree with the table.
    if (ev.type === "PoolGained" && this.poolGainBarred(ev.seat)) return;
    // "Remove this card from the game, even if the action or the
    // referendum fails or is canceled" (Reinforcements). `CardBurned` files
    // a card that is NOT in play — a played card on every outcome but a
    // cancel, which the cancel branch handles — so one check here covers
    // every burn site. docs/brujah-antitribu-design.md §8.3
    if (
      ev.type === "CardBurned" &&
      ev.seat !== undefined &&
      this.registry[ev.name]?.removedFromGameAfterPlay
    ) {
      this.emit({ type: "CardRemovedFromGame", seat: ev.seat, cardId: ev.cardId, name: ev.name });
      return;
    }
    // "Do not replace until <condition>" comes due BEFORE the event is
    // applied: "until your prey is ousted" has to read the seating ring
    // as it was when the oust happened.
    this.releaseConditionalDraws(ev);
    // "If … the effect of the referendum causes you to LOSE pool" (Poison
    // Pill): while a passed referendum's effect is being applied, every
    // pool decrease is credited to its seat. The ACTUAL decrease — a seat on
    // 3 told to burn 5 has lost 3 — and gains are never netted against it
    // [ANK 20180813]. Paying is losing [ANK 20180719-2], and every pay and
    // burn of pool is a `PoolBurned`. docs/referendum-outcomes-design.md §4.1
    const aftermath = this.state.referendumAftermath;
    if (aftermath && ev.type === "PoolBurned") {
      const lost = Math.max(0, Math.min(ev.amount, getSeat(this.state, ev.seat).pool));
      if (lost > 0) aftermath.lost[ev.seat] = (aftermath.lost[ev.seat] ?? 0) + lost;
    }
    const sizesBefore = HAND_SIZE_EVENTS.has(ev.type) ? this.handSizesBefore(ev) : null;
    // "If Sela BECOMES an archbishop": the title held before the grant,
    // read here because every `TitleGranted` passes through this point.
    const titleBefore =
      ev.type === "TitleGranted" ? (findMinion(this.state, ev.minion)?.title ?? null) : null;
    // "If a vampire with a contested title gains a title, they immediately
    // yield the contested title" (p. 39). Its card burns below, once the new
    // title says which card stands for it.
    const contested = ev.type === "TitleGranted" ? findMinion(this.state, ev.minion)?.titleContest : undefined;
    if (ev.type === "TitleGranted" && contested) {
      this.emit({ type: "TitleYielded", minion: ev.minion, title: contested.title });
    }
    // A vampire who leaves play with their cards isn't "a ready Laibon"
    // either, so a kholo moves off them first. One who burns, or is removed
    // from the game, is `burnNow`'s and `removeMinionFromGame`'s, because
    // their cards burn one by one. One contested as a card is
    // `settleContests`'s, because every copy goes at that moment.
    // docs/laibon-design.md §5 question 4
    if (ev.type === "MovedToUncontrolled") {
      const going = findMinion(this.state, ev.minion);
      if (going) this.moveTitleCardsOff(going);
    }
    const anathemaWatch = this.combatantsToWatchForEmptying();
    this.state.eventLog.push(ev);
    this.applyToEntities(ev);
    this.markEmptiedInCombat(anathemaWatch);
    this.applyToFrames(ev);
    // Before anything reads the card: a card may do nothing for its new
    // bearer, or for one who has just changed sect (`onlyForBearer`).
    if (HAND_SIZE_EVENTS.has(ev.type) || ev.type === "MinionSectChanged") this.syncSilencedCards();
    if (sizesBefore) this.reconcileHandSizes(sizesBefore);
    if (ev.type === "TitleGranted") {
      this.burnTitleCards(ev.minion, ev.card);
      this.fireTitleGained(ev, titleBefore);
    }
    if (ev.type === "TitleLost" && ev.card === undefined) this.burnTitleCards(ev.minion);
    // A withdrawal in progress is broken by losing blood or pool, or by a
    // minion entering combat (p. 38). Checked at the one point every event
    // passes through, so no future emit site can forget it.
    this.checkWithdrawal(ev);
    this.burnBarredCards(ev);
    if (ev.type === "MinionSectChanged") this.burnOnSectChange(ev.minion);
  }

  /** See `EngineOps.changeSect`. */
  changeSect(minion: MinionId, sect: Sect): void {
    const m = findMinion(this.state, minion);
    if (!m || m.sect === sect) return;
    this.emit({ type: "MinionSectChanged", minion, sect });
  }

  /** "If this vampire changes sects, burn this card" (Go Anarch). Asked
   *  after every sect change, so no path that changes one can forget it.
   *  docs/hand-play-design.md §13.12 */
  private burnOnSectChange(minion: MinionId): void {
    const m = findMinion(this.state, minion);
    if (!m) return;
    for (const p of m.attached.filter((e) => e.statics.burnOnSectChange)) this.burnPermanent(p.card.id);
  }

  /** Anathema: the combatants that carry `burnWhenEmptiedInCombat` and
   *  still have blood, with the seat across from each. Read before an event
   *  is applied, so "reduced to 0" is an actual loss [RTR 19980623] from
   *  ANY source — damage, a cost paid, a steal. docs/brujah-camarilla-design.md §9 */
  private combatantsToWatchForEmptying(): Array<{ minion: MinionId; across: SeatId }> {
    const out: Array<{ minion: MinionId; across: SeatId }> = [];
    for (const f of this.state.frames) {
      if (f.kind !== "combat") continue;
      for (const [mine, theirs, theirSeat] of [
        [f.acting, f.opposing, f.opposingSeat],
        [f.opposing, f.acting, f.actingSeat],
      ] as const) {
        const m = findMinion(this.state, mine);
        if (!m || m.kind !== "vampire" || m.blood <= 0 || m.emptiedInCombatFor !== undefined) continue;
        if (!m.attached.some((p) => p.statics.burnWhenEmptiedInCombat)) continue;
        out.push({ minion: mine, across: findMinion(this.state, theirs)?.controller ?? theirSeat });
      }
    }
    return out;
  }

  private markEmptiedInCombat(watch: Array<{ minion: MinionId; across: SeatId }>): void {
    for (const w of watch) {
      const m = findMinion(this.state, w.minion);
      if (m && m.blood === 0) m.emptiedInCombatFor = w.across;
    }
  }

  /** Anathema pays out once the effect that emptied the vampire has
   *  finished: a vampire burned during damage resolution is gone by then
   *  and pays nothing [LSJ 20021120], and one in torpor is still burned.
   *  The mark is on the vampire, so several Anathemas pay once
   *  [LSJ 20021117]. docs/brujah-camarilla-design.md §9 */
  private burnEmptiedInCombat(): boolean {
    for (const seat of this.state.seats) {
      for (const m of seat.minions) {
        const across = m.emptiedInCombatFor;
        if (across === undefined) continue;
        delete m.emptiedInCombatFor;
        if (!m.attached.some((p) => p.statics.burnWhenEmptiedInCombat)) return true;
        const capacity = capacityOf(m);
        this.burnMinion(m.id);
        if (capacity > 0) this.emit({ type: "PoolGained", seat: across, amount: capacity });
        return true;
      }
    }
    return false;
  }

  /**
   * "A title card is a placeholder for a title. If the title is yielded or
   * lost, the card is burned" (p. 43, "Title"). Burns every title card of
   * the vampire but `stands`, the one for the title that they have now. One
   * that is face down in a contest of its own is yielded, or winning it
   * would give the old title back.
   *
   * Asked wherever a title is gained, lost, or yielded, so no card is left
   * whose burning would take a newer title away.
   * docs/laibon-design.md §7 item 1
   */
  private burnTitleCards(minion: MinionId, stands?: CardInstanceId): void {
    for (const p of [...(findMinion(this.state, minion)?.attached ?? [])]) {
      if (!p.tags.includes("title") || p.card.id === stands) continue;
      // It stands for no title now, so burning it takes none away.
      p.tags = p.tags.filter((t) => t !== "title");
      this.burnPermanent(p.card.id);
    }
    // One whose title is contested is face down, and its title is off the
    // vampire already (Guruhi Kholo).
    for (const p of [...(findMinion(this.state, minion)?.turnedDown ?? [])]) {
      if (p.tags.includes("title")) this.emit({ type: "PermanentBurned", cardId: p.card.id, name: p.card.name });
    }
    for (const s of this.state.seats) {
      for (const held of [...(s.contested ?? [])]) {
        if (held.bearer !== minion || !held.permanent?.tags.includes("title")) continue;
        this.emit({ type: "ContestYielded", seat: s.id, cardId: held.card.id, name: held.card.name });
        this.emit({ type: "CardBurned", cardId: held.card.id, name: held.card.name, seat: held.permanent.owner ?? s.id });
      }
    }
  }

  /** A vampire yields a title: contested, or dormant and claimed by another
   *  (p. 18, p. 39). They have no title then, and no card for one. */
  private yieldTitle(m: MinionState): void {
    const title = m.titleContest?.title ?? m.title;
    if (title === null) return;
    this.emit({ type: "TitleYielded", minion: m.id, title });
    this.burnTitleCards(m.id);
  }

  /** A minion gained a title (Sela). Every card in play is asked, so a
   *  crypt ability is reached as well as a card on the minion.
   *  docs/brujah-antitribu-design.md §8.3 */
  private fireTitleGained(
    ev: Extract<GameEvent, { type: "TitleGranted" }>,
    before: MinionState["title"],
  ): void {
    if (!findMinion(this.state, ev.minion)) return;
    const info = {
      minion: ev.minion,
      title: ev.title,
      before,
      restored: ev.restored === true,
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onTitleGained?.(entry, owner, info, this);
    }
  }

  /** "The bearer cannot have … cards requiring Malkavian, Malkavian
   *  antitribu, Dementation or Serpentis (any of these are burned)"
   *  (Martinelli's Ring). Asked after every event that puts a card on a
   *  minion — the Ring arriving, or a barred card arriving — so no attach
   *  path can forget it. docs/keepers-of-tradition-design.md §3 */
  private burnBarredCards(ev: GameEvent): void {
    const to =
      ev.type === "PermanentEnteredPlay"
        ? ev.attachedTo
        : ev.type === "PermanentMoved" || ev.type === "EquipmentMoved"
          ? ev.to
          : ev.type === "CardTurnedUp"
            ? ev.minion
            : null;
    if (!to) return;
    const m = findMinion(this.state, to);
    if (!m || !m.attached.some((p) => p.statics.barsCardsRequiring)) return;
    for (const p of [...m.attached]) {
      if (isOwnCard(m, p.card.id)) continue;
      const h = this.registry[p.card.name];
      const req = {
        clans: h?.requiresClans?.() ?? [],
        disciplines: h?.requiresDisciplines?.(null) ?? [],
      };
      if (bearerBarsCard(m, req)) this.burnPermanent(p.card.id);
    }
  }

  /** A vampire has left play, so a favor between them and another vampire is
   *  over (King's Favor): the card stays in play and does nothing from now
   *  on, even if they come back. Asked wherever a vampire leaves play with
   *  an ID that can return. docs/laibon-design.md §5 question 10 */
  private endFavorsOf(minion: MinionId): void {
    for (const s of this.state.seats) {
      for (const p of s.permanents) {
        if (p.favor?.to === minion || p.favor?.by === minion) delete p.favor;
      }
    }
  }

  private applyToEntities(ev: GameEvent): void {
    switch (ev.type) {
      case "TurnBegan": {
        // "…more than once each turn" (p. 20): entry-granted action uses
        // reset when a new game turn begins, for every seat.
        for (const seat of this.state.seats) {
          for (const p of seat.permanents) {
            p.grantedActionUses = [];
            p.usedThisTurn = false; // "once each turn" (the archetypes)
          }
          for (const m of seat.minions) {
            for (const p of m.attached) {
              p.grantedActionUses = [];
              p.usedThisTurn = false;
            }
          }
          // "…this turn" (Veil the Legions): unspent stealth charges do
          // not carry, and the superior-once-per-turn limit resets.
          seat.stealthCharges = 0;
          seat.superiorPlaysThisTurn = [];
          // "…on this turn" (Día de los Muertos, Cryptic Rider): an unused
          // auto-pass does not carry into the next turn. A grant that does
          // NOT say "this turn" (Malkavian Rider Clause) waits.
          if (seat.autoPassReferendum?.thisTurnOnly) delete seat.autoPassReferendum;
          // "…this turn" (Expulsion).
          for (const m of seat.minions) m.expelledThisTurn = false;
          // "…cannot perform the same action again THIS TURN" (Change of
          // Target, Obedience, Delaying Tactics).
          seat.cannotRepeat = [];
          for (const m of seat.minions) m.cannotRepeat = [];
          // "…during your NEXT discard phase" (Fiendish Tongue) is one
          // chance, and it is always the discard phase of the same turn
          // the bleed happened in.
          for (const m of seat.minions) m.discardPhaseUnlock = false;
          // The same chance with no price (Antonio Delgado), and "the cost
          // increased by 1 blood" THIS TURN (Nocturn).
          for (const m of seat.minions) {
            delete m.discardPhaseUnlockFree;
            delete m.actionSurcharge;
            delete m.bledSuccessfullyThisTurn;
          }
        }
        break;
      }
      case "ActionRepeatGranted": {
        const m = findMinion(this.state, ev.minion);
        if (!m) break;
        m.playedSinceUnlock = m.playedSinceUnlock.filter((n) => n !== ev.cardName);
        const was = m.actionSurcharge?.[ev.cardName] ?? 0;
        m.actionSurcharge = { ...m.actionSurcharge, [ev.cardName]: was + ev.blood };
        break;
      }
      case "VotesGained": {
        const m = findMinion(this.state, ev.minion);
        if (m) m.votesGained = (m.votesGained ?? 0) + ev.amount;
        break;
      }
      case "MinionExpelled": {
        const m = findMinion(this.state, ev.minion);
        if (m) m.expelledThisTurn = true;
        break;
      }
      case "CardReturnedToHand": {
        const seat = getSeat(this.state, ev.seat);
        // MOVED, not copied: the card that called a referendum is burned when
        // the referendum starts, so it's in the ash heap by the time a cancel
        // returns it (Delaying Tactics, Telepathic Vote Counting).
        if (seat.ashHeap) seat.ashHeap = seat.ashHeap.filter((c) => c.id !== ev.cardId);
        seat.hand.push({ id: ev.cardId, name: ev.name });
        break;
      }
      case "MinionLocked":
        getMinion(this.state, ev.minion).locked = true;
        break;
      case "CapacityReduced": {
        const m = getMinion(this.state, ev.minion);
        m.capacityLoss = (m.capacityLoss ?? 0) + ev.amount;
        break;
      }
      case "MinionUnlocked":
        getMinion(this.state, ev.minion).locked = false;
        break;
      case "MinionWoke":
        getMinion(this.state, ev.minion).awake = true;
        break;
      case "TitleGranted": {
        const gm = getMinion(this.state, ev.minion);
        notePrintedTitle(gm);
        gm.title = ev.title;
        // The city travels WITH the grant. Without it a card-granted
        // prince keyed on nothing and could not be contested at all —
        // which is p. 39's "contested by another vampire who claims ANY
        // title to the same city", silently not happening.
        if (ev.city !== undefined) gm.titleCity = ev.city;
        else delete gm.titleCity;
        break;
      }
      case "TitleLost": {
        const tm = findMinion(this.state, ev.minion);
        if (tm) {
          notePrintedTitle(tm);
          tm.title = null;
          // The claim goes too, or the vampire could win back a title that
          // no card stands for.
          delete tm.titleContest;
        }
        break;
      }
      case "HuntingGroundUsed":
        getMinion(this.state, ev.minion).usedHuntingGroundThisTurn = true;
        break;
      case "MinionCountersChanged": {
        const cm = findMinion(this.state, ev.minion);
        if (cm) {
          const cur = cm.counters ?? {};
          cur[ev.kind] = Math.max(0, (cur[ev.kind] ?? 0) + ev.delta);
          cm.counters = cur;
        }
        break;
      }
      case "CorruptionChanged": {
        const cm = findMinion(this.state, ev.minion);
        if (cm) {
          const cur = cm.corruption ?? {};
          cur[ev.seat] = Math.max(0, (cur[ev.seat] ?? 0) + ev.delta);
          cm.corruption = cur;
        }
        break;
      }
      case "BloodBurned": {
        const m = getMinion(this.state, ev.minion);
        m.blood = Math.max(0, m.blood - ev.amount);
        break;
      }
      case "BloodGained": {
        // "The excess is immediately returned to the blood bank" (p. 21) —
        // vampires only; ally life in excess of starting life does not
        // drain off (p. 11).
        const m = getMinion(this.state, ev.minion);
        // "This ally cannot gain life" (Rotting Behemoth) — read where
        // life is ADDED, so burning and paying still work normally.
        if (m.attached.some((e) => e.card.id === m.id && e.statics.cannotGainLife)) break;
        m.blood =
          m.kind === "ally"
            ? m.blood + ev.amount
            : Math.min(capacityOf(m), m.blood + ev.amount);
        break;
      }
      case "PoolBurned":
        getSeat(this.state, ev.seat).pool -= ev.amount;
        break;
      case "WithdrawalAnnounced":
        getSeat(this.state, ev.seat).withdrawing = true;
        break;
      case "Withdrew": {
        // The seat leaves the game. The PREDATOR gets nothing — no victory
        // point and no pool — which is what makes withdrawing different
        // from being ousted (p. 38). The withdrawer's own point is awarded
        // after this event by `gainVictoryPoint`, the one place a point is
        // given, so a Life Boon on the withdrawer can take it.
        const seat = getSeat(this.state, ev.seat);
        seat.withdrawing = false;
        seat.ousted = true;
        break;
      }
      case "PoolGained":
        getSeat(this.state, ev.seat).pool += ev.amount;
        break;
      case "MinionBarredThisTurn": {
        // Blind Spot (hand play §12.10.4): on the turn frame, beside Clan
        // Loyalty's `clanBlockBars`, so it ends with the turn.
        const tf = this.state.frames.find((f) => f.kind === "turn");
        if (tf?.kind === "turn") (tf.minionBars ??= []).push({ acting: ev.acting, minion: ev.minion, card: ev.card });
        break;
      }
      case "SeatCounterChanged": {
        // Counters on a Methuselah (hand play §13.2): gone at zero, so a
        // seat with none reads as it did before the field existed.
        const seat = getSeat(this.state, ev.seat);
        const now = (seat.counters?.[ev.name]?.count ?? 0) + ev.delta;
        if (now > 0) (seat.counters ??= {})[ev.name] = { count: now, card: ev.card, by: ev.by };
        else if (seat.counters) {
          delete seat.counters[ev.name];
          if (Object.keys(seat.counters).length === 0) delete seat.counters;
        }
        break;
      }
      case "EdgeTaken":
        this.state.edge = ev.seat;
        break;
      case "SeatsSwitched": {
        // Seating positions only: pool, points, cards and the Edge stay
        // with their Methuselah. docs/malkavian-design.md §15.5
        const i = this.state.seats.findIndex((s) => s.id === ev.a);
        const j = this.state.seats.findIndex((s) => s.id === ev.b);
        if (i < 0 || j < 0 || i === j) break;
        const a = this.state.seats[i]!;
        this.state.seats[i] = this.state.seats[j]!;
        this.state.seats[j] = a;
        break;
      }
      case "WentToTorpor": {
        const m = getMinion(this.state, ev.minion);
        m.inTorpor = true;
        // Arrived: no longer merely going (Minor Boon's window).
        delete m.torporPending;
        break;
      }
      case "TorporPending":
        getMinion(this.state, ev.minion).torporPending = {
          other: ev.other,
          otherSeat: ev.otherSeat ?? null,
          by: ev.by ?? null,
          rushBy: ev.rushBy ?? null,
        };
        break;
      case "TorporPrevented":
        delete getMinion(this.state, ev.minion).torporPending;
        // The trip is off, so the Stake that caused it stays where it is
        // (owner, 2026-12-22). `deferTorpor` puts it back: that trip is late.
        delete getMinion(this.state, ev.minion).stakedBy;
        break;
      case "BurnPending": {
        const { type: _type, minion, ...then } = ev;
        getMinion(this.state, minion).burnPending = then;
        break;
      }
      case "BurnReplaced":
        delete getMinion(this.state, ev.minion).burnPending;
        break;
      case "DisciplineGained": {
        // "Gain ONE LEVEL": absent → basic, basic → superior, and superior is
        // the ceiling — there is no third level (p. 11).
        // docs/torpor-prey-design.md §3
        const gained = findMinion(this.state, ev.minion);
        if (!gained) break;
        gained.printedDisciplines ??= { ...gained.disciplines };
        gained.disciplines[ev.discipline] =
          gained.disciplines[ev.discipline] === undefined ? "basic" : "superior";
        break;
      }
      case "DiablerieCommitted": {
        // The diablerist's stamp, for "has committed diablerie since your
        // last turn" (Rogue) — stamped here, like the victory-point receipt
        // below, so a replayed log stamps it too.
        const d = findMinion(this.state, ev.diablerist);
        const turn = this.state.frames[0];
        if (d && turn?.kind === "turn") d.lastDiablerieTurn = turn.turnNumber;
        break;
      }
      case "VictoryPointGained": {
        const seat = getSeat(this.state, ev.seat);
        seat.victoryPoints += ev.half ? 0.5 : 1;
        // The receipt, for "has received a victory point since your last
        // turn" (Lextalionis) — stamped here so a replayed log stamps it too.
        const turn = this.state.frames[0];
        if (turn?.kind === "turn") seat.lastVictoryPointTurn = turn.turnNumber;
        break;
      }
      case "ReferendumResolved": {
        // Tribunal Judgment's "most recent referendum", stamped here for the
        // same reason as the VP receipt above.
        const turn = this.state.frames[0];
        this.state.lastReferendum = {
          turnNumber: turn?.kind === "turn" ? turn.turnNumber : 0,
          votesByMinion: ev.votesByMinion ?? {},
        };
        break;
      }
      case "VictoryPointLost":
        getSeat(this.state, ev.seat).victoryPoints -= 1;
        break;
      case "TimeCalled":
        this.state.timeCalled = { turnNumber: ev.turnNumber, phase: ev.phase };
        break;
      case "HandPlaySwitched":
        this.state.handPlayBuilt = { on: ev.on };
        break;
      case "NextOustPoolSet":
        if (ev.amount === null) delete this.state.nextOustPool;
        else this.state.nextOustPool = ev.amount;
        break;
      case "NextReferendumAutoPassSet":
        if (ev.on) this.state.nextReferendumAutoPasses = true;
        else delete this.state.nextReferendumAutoPasses;
        break;
      case "PoolDebtChanged": {
        const s = getSeat(this.state, ev.seat);
        if (ev.debt > 0) s.poolDebt = ev.debt;
        else delete s.poolDebt;
        break;
      }
      case "Ousted": {
        // "If you are ousted, all the cards you control are removed from
        // the game" (p. 43) — minions and cards in play alike, including
        // any rival's cards this seat had taken control of. Cards this
        // seat OWNS but others control sit in those seats' arrays and
        // "remain in play as normal".
        const seat = getSeat(this.state, ev.seat);
        seat.ousted = true;
        seat.minions = [];
        seat.permanents = [];
        break;
      }
      case "PoolMovedToUncontrolled": {
        getSeat(this.state, ev.seat).pool -= 1;
        findUncontrolled(this.state, ev.seat, ev.minion).counters += 1;
        break;
      }
      case "CounterMovedToPool": {
        getSeat(this.state, ev.seat).pool += 1;
        findUncontrolled(this.state, ev.seat, ev.minion).counters -= 1;
        break;
      }
      case "CryptCardDrawn": {
        const seat = getSeat(this.state, ev.seat);
        const card = seat.crypt.shift();
        if (!card || card.id !== ev.minion) {
          throw new Error(`crypt draw mismatch for ${ev.seat}`);
        }
        seat.uncontrolled.push({ card, counters: 0 });
        break;
      }
      case "CryptCardSearched": {
        // A search takes the NAMED vampire, wherever it sits in the crypt.
        const seat = getSeat(this.state, ev.seat);
        const idx = seat.crypt.findIndex((c) => c.id === ev.minion);
        if (idx < 0) throw new Error(`crypt search mismatch for ${ev.seat}`);
        const [card] = seat.crypt.splice(idx, 1);
        seat.uncontrolled.push({ card: card!, counters: 0 });
        break;
      }
      case "CryptShuffled": {
        // The LibraryShuffled walk, on the crypt (p. 14).
        const crypt = getSeat(this.state, ev.seat).crypt;
        for (let i = crypt.length - 1; i > 0; i--) {
          const j = rngInt(this.state, i + 1);
          const a = crypt[i]!;
          crypt[i] = crypt[j]!;
          crypt[j] = a;
        }
        break;
      }
      case "UncontrolledRemovedFromGame": {
        const seat = getSeat(this.state, ev.seat);
        seat.uncontrolled = seat.uncontrolled.filter((u) => u.card.id !== ev.minion);
        break;
      }
      case "UncontrolledBuried": {
        // Out of the region and onto the BOTTOM of the crypt (`push`: the
        // crypt is drawn from the front). The counters do not travel — the
        // card moved them before this event — and a crypt card carries none.
        const seat = getSeat(this.state, ev.seat);
        const idx = seat.uncontrolled.findIndex((u) => u.card.id === ev.minion);
        if (idx < 0) break;
        const [entry] = seat.uncontrolled.splice(idx, 1);
        if (entry) seat.crypt.push({ ...entry.card, blood: 0 });
        break;
      }
      case "CryptCardBuried": {
        // The crypt is drawn from the FRONT, so "the bottom" is `push` —
        // the same convention (and the same trap) as the library's.
        const seat = getSeat(this.state, ev.seat);
        const i = seat.crypt.findIndex((c) => c.id === ev.minion);
        if (i >= 0) {
          const [card] = seat.crypt.splice(i, 1);
          if (card) seat.crypt.push(card);
        }
        break;
      }
      case "VampireEnteredPlay": {
        const seat = getSeat(this.state, ev.seat);
        const idx = seat.uncontrolled.findIndex((u) => u.card.id === ev.minion);
        if (idx < 0) throw new Error(`no uncontrolled vampire ${ev.minion}`);
        const [entry] = seat.uncontrolled.splice(idx, 1);
        if (!entry) throw new Error("unreachable");
        entry.card.blood = ev.blood; // excess over capacity already drained
        entry.card.locked = false; // enters play face up, unlocked (p. 36)
        entry.card.owner ??= ev.seat; // p. 16: ownership, fixed for the game
        // "Put into play since your last turn" (Toy Chest Test) — stamped
        // here, like the diablerie stamp, so a replayed log stamps it too.
        const enteredOn = this.state.frames[0];
        if (enteredOn?.kind === "turn") entry.card.enteredPlayTurn = enteredOn.turnNumber;
        // "…in any Methuselah's influence phase" (New in Town). A vampire who
        // left play and comes back in another phase loses the older record.
        delete entry.card.enteredInInfluence;
        if (enteredOn?.kind === "turn" && enteredOn.phase === "influence") {
          entry.card.enteredInInfluence = {
            turn: enteredOn.turnNumber,
            phaseOf: enteredOn.seat,
            region: ev.seat,
          };
        }
        seat.minions.push(entry.card);
        break;
      }
      case "VampireMerged": {
        const seat = getSeat(this.state, ev.seat);
        const { card } = findUncontrolled(this.state, ev.seat, ev.cardId);
        seat.uncontrolled = seat.uncontrolled.filter((u) => u.card.id !== ev.cardId);
        // Its owner is written down as it leaves the region, like one that
        // enters play (p. 16).
        card.owner ??= ev.seat;
        const gone = mergeInto(getMinion(this.state, ev.minion), card, ev.newTitle === true);
        // The `TitleGranted` that follows a new title burns the old one's
        // card. The advanced card's printed title has no such event.
        if (gone && ev.newTitle !== true) this.burnTitleCards(ev.minion);
        break;
      }
      case "LeftTorpor":
        getMinion(this.state, ev.minion).inTorpor = false;
        // "…as long as he or she remains in torpor" (Wooden Stake).
        delete getMinion(this.state, ev.minion).noUnlockWhileInTorpor;
        break;
      case "PermanentEnteredPlay": {
        // A card cannot be in play AND in a pile. `resolveCardPlay` files a
        // played card unless it went into play "instead" — and it asks that
        // question at CARD resolution, which is too early for a card whose
        // effect puts it in play at STRIKE resolution (Molotov Cocktail's
        // "ranged strike: put this card on this minion"). So the Cocktail
        // was filed, then attached, and lived in both zones: it was offered
        // twice by every ash-heap card and burned twice at end of combat.
        //
        // Asked HERE, at the one chokepoint every permanent enters through,
        // rather than by teaching the filing guard to predict the future.
        // The strike that never resolves (a dodge, a "combat ends" from the
        // other side) needs no special case either: the card simply stays
        // filed. docs/thrown-objects-design.md §4
        for (const s of this.state.seats) {
          if (s.ashHeap) s.ashHeap = s.ashHeap.filter((c) => c.id !== ev.cardId);
        }
        const entry: PermanentInPlay = {
          card: { id: ev.cardId, name: ev.name },
          locked: false,
          usedThisPhase: false,
          statics: ev.statics,
          tags: [...ev.tags],
        };
        // "Not usable the round it is put in play" (Molotov Cocktail) —
        // stamped here rather than carried on the event, because the
        // combat frame is part of the state a replay rebuilds, so the
        // apply can read it and the event stays as it was.
        const cfNow = this.state.frames.find((f) => f.kind === "combat");
        if (cfNow?.kind === "combat") entry.attachedRound = cfNow.round;
        if (ev.life !== undefined) entry.life = ev.life;
        if (ev.counters !== undefined) entry.counters = ev.counters;
        if (ev.aura !== undefined) entry.aura = ev.aura;
        if (ev.auras !== undefined) entry.auras = ev.auras;
        if (ev.costSource !== undefined) entry.costSource = ev.costSource;
        if (ev.counterSink !== undefined) entry.counterSink = ev.counterSink;
        if (ev.preventsUnlock !== undefined) entry.preventsUnlock = ev.preventsUnlock;
        if (ev.againstSeat !== undefined) entry.againstSeat = ev.againstSeat;
        if (ev.linkedMinion !== undefined) entry.linkedMinion = ev.linkedMinion;
        if (ev.chosenMinion !== undefined) entry.chosenMinion = ev.chosenMinion;
        if (ev.chosenMinions !== undefined) entry.chosenMinions = [...ev.chosenMinions];
        if (ev.chosenSeats !== undefined) entry.chosenSeats = [...ev.chosenSeats];
        if (ev.favor !== undefined) entry.favor = { ...ev.favor };
        if (ev.unblockable !== undefined) entry.unblockable = ev.unblockable;
        // p. 16: a master is controlled by the Methuselah who played it,
        // even on another Methuselah's minion.
        if (ev.controller !== undefined) entry.controller = ev.controller;
        entry.owner = ev.owner ?? ev.controller ?? ev.seat;
        if (ev.attachedTo !== null) {
          getMinion(this.state, ev.attachedTo).attached.push(entry);
        } else {
          getSeat(this.state, ev.seat).permanents.push(entry);
        }
        // "+1 hand size" etc. draws up immediately (p. 7) — in `emit`, which
        // compares every seat's hand size around this event, so a card that
        // changes ANOTHER seat's hand size (Hand Intervention) is seen too.
        break;
      }
      case "CoinFlipped":
      case "LibraryTopRevealed":
        // Both are pure record: the coin's outcome so a replay reproduces
        // it, and the reveal so the log shows what the table saw. Neither
        // moves a card.
        break;
      case "LibraryTopBurned": {
        const seat = getSeat(this.state, ev.seat);
        const i = seat.library.findIndex((c) => c.id === ev.cardId);
        if (i >= 0) {
          const [card] = seat.library.splice(i, 1);
          // A burnt card goes to its OWNER's ash heap (p. 16).
          if (card) this.toAshHeap(ev.seat, card);
        }
        break;
      }
      case "CardToLibraryBottom": {
        // The library is drawn from the FRONT (`shift`), so the bottom is
        // `push` — the `CardBuried` rule.
        getSeat(this.state, ev.seat).library.push({ id: ev.cardId, name: ev.name });
        break;
      }
      case "LibraryCardMoved": {
        const seat = getSeat(this.state, ev.seat);
        const i = seat.library.findIndex((c) => c.id === ev.cardId);
        if (i >= 0) {
          const [card] = seat.library.splice(i, 1);
          if (card) seat.library.splice(ev.position, 0, card);
        }
        break;
      }
      case "CardBuried": {
        // The library is DRAWN FROM THE FRONT (`shift`), so "the bottom"
        // is `push`. Getting that backwards is invisible until a game
        // runs long enough to draw the card again.
        const seat = getSeat(this.state, ev.seat);
        const i = seat.hand.findIndex((c) => c.id === ev.cardId);
        if (i >= 0) {
          const [card] = seat.hand.splice(i, 1);
          if (card) seat.library.push(card);
        }
        break;
      }
      case "CardsRevealed": {
        // "Who has looked at this card" — the one thing structural masking
        // cannot express (docs/knowledge-design.md). Recorded per seat and
        // never expired: you saw that physical card.
        const known = (this.state.knowledge ??= {});
        const seen = new Set(known[ev.to] ?? []);
        for (const id of ev.cards) seen.add(id);
        known[ev.to] = [...seen];
        break;
      }
      case "LibraryShuffled": {
        // "If you search your library or crypt, you must shuffle it
        // afterwards" (p. 14) — through the seeded RNG, like every other
        // shuffle, so a replay reproduces the order.
        const lib = getSeat(this.state, ev.seat).library;
        for (let i = lib.length - 1; i > 0; i--) {
          const j = rngInt(this.state, i + 1);
          const a = lib[i]!;
          lib[i] = lib[j]!;
          lib[j] = a;
        }
        // A card another seat saw in this library (a look at its top,
        // hand-play-design.md §13.3) is lost in the shuffle: once drawn, it
        // can't be told from the rest, so it is no longer known.
        if (this.state.knowledge) {
          const inLib = new Set(lib.map((c) => c.id));
          for (const [s, ids] of Object.entries(this.state.knowledge)) {
            if (s === ev.seat || !ids.some((id) => inLib.has(id))) continue;
            this.state.knowledge[s] = ids.filter((id) => !inLib.has(id));
          }
        }
        break;
      }
      case "CardStored": {
        const seat = getSeat(this.state, ev.fromSeat ?? ev.seat);
        const pile =
          ev.from === "hand"
            ? seat.hand
            : ev.from === "ashHeap"
              ? (seat.ashHeap ??= [])
              : seat.library;
        const i = pile.findIndex((c) => c.id === ev.cardId);
        if (i >= 0) pile.splice(i, 1);
        const holder = this.findPermanent(ev.holder);
        (holder.stored ??= []).push({ id: ev.cardId, name: ev.name });
        holder.storedFaceUp = ev.faceUp;
        break;
      }
      case "AshHeapCardToLibrary": {
        const seat = getSeat(this.state, ev.seat);
        const i = (seat.ashHeap ?? []).findIndex((c) => c.id === ev.cardId);
        if (i >= 0) {
          const [card] = seat.ashHeap!.splice(i, 1);
          if (card) {
            if (ev.to === "top") seat.library.unshift(card);
            else seat.library.push(card);
          }
        }
        break;
      }
      case "StoredCardToLibrary": {
        const holder = this.findPermanent(ev.holder);
        const i = (holder.stored ?? []).findIndex((c) => c.id === ev.cardId);
        if (i >= 0) {
          const [card] = holder.stored!.splice(i, 1);
          if (card) {
            const lib = getSeat(this.state, ev.seat).library;
            if (ev.to === "top") lib.unshift(card);
            else lib.push(card);
          }
        }
        break;
      }
      case "StoredCardDrawn": {
        const holder = this.findPermanent(ev.holder);
        const i = (holder.stored ?? []).findIndex((c) => c.id === ev.cardId);
        if (i >= 0) {
          const [card] = holder.stored!.splice(i, 1);
          if (card) getSeat(this.state, ev.seat).hand.push(card);
        }
        break;
      }
      case "PermanentShuffledIntoLibrary": {
        // Leaves play and goes back into its owner's library, shuffled
        // (Aranthebes). Counters and attached cards do not survive.
        // Seat-level AND attached: this searched `seat.permanents` alone,
        // so shuffling an ATTACHED card (an ally's own entry — Amam, the
        // mummies) left the entry in play and put a copy in the library.
        // The `onMasterPhase` / `onAnyUnlock` family bug, in an apply.
        let removed = false;
        for (const seat of this.state.seats) {
          const idx = seat.permanents.findIndex((p) => p.card.id === ev.cardId);
          if (idx >= 0) {
            seat.permanents.splice(idx, 1);
            removed = true;
            break;
          }
          for (const m of seat.minions) {
            const ai = m.attached.findIndex((p) => p.card.id === ev.cardId);
            if (ai >= 0) {
              m.attached.splice(ai, 1);
              removed = true;
              break;
            }
          }
          if (removed) break;
        }
        const home = getSeat(this.state, ev.seat);
        home.library.push({ id: ev.cardId, name: ev.name });
        for (let i = home.library.length - 1; i > 0; i--) {
          const j = rngInt(this.state, i + 1);
          const a = home.library[i]!;
          home.library[i] = home.library[j]!;
          home.library[j] = a;
        }
        break;
      }
      case "PermanentBurned": {
        // "A burned card goes to its OWNER's ash heap" (p. 16) — read off
        // the entry BEFORE it is filtered out, and from `owner` rather
        // than `controller`, which is the whole reason both are recorded.
        // docs/ash-heap-design.md §2
        const leaving = this.allEntries().find((e) => e.entry.card.id === ev.cardId);
        // `owner` is optional on older fixtures; fall back to the seat
        // holding the card rather than losing it. `removed` skips the
        // filing entirely: a card removed from the game "cannot be
        // retrieved or affected in any way" (p. 16).
        if (leaving && !ev.removed) {
          this.toAshHeap(leaving.entry.owner ?? leaving.owner.seat, leaving.entry.card);
        }
        // One that is out of play burns only with its minion (Kerrie).
        const under = leaving ? null : this.hasTurnedDown(ev.cardId);
        const down = under?.turnedDown?.find((p) => p.card.id === ev.cardId);
        if (under && down) {
          if (!ev.removed) this.toAshHeap(down.owner ?? under.controller, down.card);
          under.turnedDown = under.turnedDown!.filter((p) => p !== down);
          if (under.turnedDown.length === 0) delete under.turnedDown;
        }
        for (const seat of this.state.seats) {
          seat.permanents = seat.permanents.filter((p) => p.card.id !== ev.cardId);
          for (const m of seat.minions) {
            m.attached = m.attached.filter((p) => p.card.id !== ev.cardId);
          }
        }
        break;
      }
      // -- contests (p. 17-18) ---------------------------------------------
      case "ContestBegan": {
        // "Turned face down and are OUT OF PLAY": the card leaves its
        // zone entirely and parks, whole, in the contested pile. Whole,
        // because a contest ends by the card coming back with everything
        // on it — or by being yielded, when "any cards or counters
        // stacked on the yielded card are also burned".
        const seat = getSeat(this.state, ev.seat);
        const held: ContestedCard = { card: { id: ev.cardId, name: ev.name } };
        if (ev.minion !== undefined) {
          const m = seat.minions.find((x) => x.id === ev.minion);
          if (!m) break;
          held.minion = m;
          // "Has been contested" (Toy Chest Test) outlives the contest.
          m.contested = true;
          seat.minions = seat.minions.filter((x) => x.id !== ev.minion);
          this.endFavorsOf(m.id);
        } else if (ev.contests) {
          // Political Seizure goes straight from the hand to the contest: it
          // has no life in play to keep. docs/lasombra-design.md §8.11
          held.contests = { ...ev.contests };
        } else {
          const found = this.allEntries().find((e) => e.entry.card.id === ev.cardId);
          if (!found) break;
          held.permanent = found.entry;
          if (ev.bearer !== undefined) held.bearer = ev.bearer;
          if (ev.title !== undefined) held.title = ev.title;
          for (const s of this.state.seats) {
            s.permanents = s.permanents.filter((p) => p.card.id !== ev.cardId);
            for (const m of s.minions) {
              m.attached = m.attached.filter((p) => p.card.id !== ev.cardId);
            }
          }
        }
        (seat.contested ??= []).push(held);
        break;
      }
      case "ContestPaid":
        break; // the pool moves via PoolBurned; this is the log's record
      case "ContestLapsed":
      case "ContestYielded": {
        // "A yielded card is burned." The pile entry goes; the card is
        // filed in its OWNER's ash heap (p. 16) by the burn below.
        const seat = getSeat(this.state, ev.seat);
        seat.contested = (seat.contested ?? []).filter((c) => c.card.id !== ev.cardId);
        break;
      }
      case "ContestSeized": {
        // Face up and under its new controller at once, unlocked as a card
        // that wins its contest is (p. 17). On the minion it came off while
        // that minion is in play; `seizeContested` moves it if it must move.
        const from = getSeat(this.state, ev.from);
        const held = (from.contested ?? []).find((c) => c.card.id === ev.cardId);
        if (!held?.permanent) break;
        from.contested = (from.contested ?? []).filter((c) => c.card.id !== ev.cardId);
        held.permanent.locked = false;
        held.permanent.controller = ev.seat;
        const bearer = held.bearer === undefined ? null : findMinion(this.state, held.bearer);
        if (bearer) bearer.attached.push(held.permanent);
        else getSeat(this.state, ev.seat).permanents.push(held.permanent);
        break;
      }
      case "ContestWon": {
        // "The card is UNLOCKED and turned face up during your next
        // unlock phase, ending the contest."
        const seat = getSeat(this.state, ev.seat);
        const held = (seat.contested ?? []).find((c) => c.card.id === ev.cardId);
        if (!held) break;
        seat.contested = (seat.contested ?? []).filter((c) => c.card.id !== ev.cardId);
        if (held.minion) {
          held.minion.locked = false;
          held.minion.controller = ev.seat;
          seat.minions.push(held.minion);
        } else if (held.permanent) {
          held.permanent.locked = false;
          const bearer =
            held.bearer === undefined ? null : findMinion(this.state, held.bearer);
          if (held.bearer === undefined) {
            seat.permanents.push(held.permanent);
          } else if (bearer) {
            bearer.attached.push(held.permanent);
            // …and the title comes back with it: the card is in play
            // again, so it grants what it granted before (p. 17, "the
            // card is turned face up, ending the contest").
            if (held.title !== undefined) {
              this.emit({
                type: "TitleGranted",
                minion: bearer.id,
                title: held.title,
                restored: true,
                card: held.card.id,
              });
            }
          } else {
            // The bearer is gone, so an attached card has nowhere to
            // return to and is burned (§5) — a reading, not a citation.
            this.toAshHeap(held.permanent.owner ?? ev.seat, held.permanent.card);
          }
        }
        break;
      }
      case "TitleContested": {
        // "Treated as if they have no title" — the claim parks on the
        // minion and `title` goes null, so every site that reads a title
        // is right with no change of its own.
        const m = findMinion(this.state, ev.minion);
        if (!m) break;
        notePrintedTitle(m);
        m.titleContest = ev.city === undefined ? { title: ev.title } : { title: ev.title, city: ev.city };
        m.title = null;
        break;
      }
      case "TitleYielded": {
        // "…will now have no title and loses the benefits of the title
        // for the remainder of the game." The city goes too, or the
        // vampire would re-enter the contest on the next sweep.
        const m = findMinion(this.state, ev.minion);
        if (!m) break;
        notePrintedTitle(m);
        delete m.titleContest;
        delete m.titleCity;
        m.title = null;
        break;
      }
      case "CardBurned": {
        // Every burn of a card that is NOT in play (an action card at
        // resolution, a held-aside card, a burnt political vote card).
        // The seat is optional only so older logs still replay; every
        // emit site supplies it. docs/ash-heap-design.md §3
        if (ev.seat !== undefined) {
          const s = getSeat(this.state, ev.seat);
          (s.ashHeap ??= []).push({ id: ev.cardId, name: ev.name });
        }
        break;
      }
      case "CardToAshHeap": {
        const seat = getSeat(this.state, ev.seat);
        // Idempotent: a pile holds an instance once. Filing a card that is
        // already filed used to append a second copy, which showed up as a
        // duplicate option id from every card that reads the ash heap
        // (docs/thrown-objects-design.md §4).
        if (!(seat.ashHeap ??= []).some((c) => c.id === ev.cardId)) {
          seat.ashHeap.push({ id: ev.cardId, name: ev.name });
        }
        break;
      }
      case "CardRemovedFromGame": {
        // p. 16: it "cannot be retrieved or affected in any way", so there
        // is deliberately no zone to move it to (§4).
        const seat = getSeat(this.state, ev.seat);
        if (seat.ashHeap) {
          seat.ashHeap = seat.ashHeap.filter((c) => c.id !== ev.cardId);
        }
        break;
      }
      case "CardLeftZone": {
        const seat = getSeat(this.state, ev.seat);
        const pile =
          ev.zone === "hand" ? seat.hand : ev.zone === "library" ? seat.library : seat.ashHeap;
        const idx = (pile ?? []).findIndex((c) => c.id === ev.cardId);
        if (idx >= 0) pile!.splice(idx, 1);
        break;
      }
      case "CardTakenFromAshHeap": {
        const seat = getSeat(this.state, ev.seat);
        const idx = (seat.ashHeap ?? []).findIndex((c) => c.id === ev.cardId);
        if (idx < 0) break;
        const [card] = seat.ashHeap!.splice(idx, 1);
        if (card) seat.hand.push(card);
        break;
      }
      case "CardSearchedToHand": {
        // The card is NAMED in the event because it is revealed to the
        // table (Dominica, Sakhar) — unlike a draw, which is private.
        const seat = getSeat(this.state, ev.seat);
        const idx = seat.library.findIndex((c) => c.id === ev.cardId);
        if (idx < 0) break;
        const [card] = seat.library.splice(idx, 1);
        if (card) seat.hand.push(card);
        break;
      }
      case "PermanentMoved": {
        // Detach from wherever it is and attach to the new bearer; the
        // card keeps its counters, lock state and life.
        let moved: PermanentInPlay | null = null;
        for (const seat of this.state.seats) {
          for (const m of seat.minions) {
            const idx = m.attached.findIndex((p) => p.card.id === ev.cardId);
            if (idx >= 0) moved = m.attached.splice(idx, 1)[0] ?? null;
          }
          const si = seat.permanents.findIndex((p) => p.card.id === ev.cardId);
          if (si >= 0) moved = seat.permanents.splice(si, 1)[0] ?? null;
        }
        if (!moved) throw new Error(`no card to move: ${ev.cardId}`);
        delete moved.cameOff;
        moved.controller = ev.controller;
        getMinion(this.state, ev.to).attached.push(moved);
        break;
      }
      case "MinionSectChanged": {
        const changed = getMinion(this.state, ev.minion);
        if (changed.printedSect === undefined) changed.printedSect = changed.sect;
        changed.sect = ev.sect;
        break;
      }
      case "RedListMarked": {
        const tf = this.state.frames[0];
        if (tf?.kind === "turn") tf.redListMarked = [...(tf.redListMarked ?? []), ev.minion];
        break;
      }
      case "RedListGained":
        getMinion(this.state, ev.minion).redList = true;
        break;
      case "TrophyAwarded": {
        let moved: PermanentInPlay | null = null;
        for (const seat of this.state.seats) {
          const si = seat.permanents.findIndex((p) => p.card.id === ev.cardId);
          if (si >= 0) moved = seat.permanents.splice(si, 1)[0] ?? null;
        }
        if (!moved) throw new Error(`no unawarded trophy: ${ev.cardId}`);
        moved.controller = ev.controller;
        moved.statics = ev.statics;
        moved.tags = [...ev.tags];
        if (ev.costSource !== undefined) moved.costSource = ev.costSource;
        getMinion(this.state, ev.to).attached.push(moved);
        break;
      }
      case "PermanentSetAside": {
        let held: PermanentInPlay | null = null;
        for (const seat of this.state.seats) {
          for (const m of seat.minions) {
            const idx = m.attached.findIndex((p) => p.card.id === ev.cardId);
            if (idx >= 0) held = m.attached.splice(idx, 1)[0] ?? null;
          }
        }
        if (!held) throw new Error(`no card to set aside: ${ev.cardId}`);
        held.controller = ev.seat;
        if (ev.from !== undefined) held.cameOff = ev.from;
        getSeat(this.state, ev.seat).permanents.push(held);
        break;
      }
      case "CountersChanged": {
        const p = this.findPermanent(ev.cardId);
        p.counters = Math.max(0, (p.counters ?? 0) + ev.delta);
        break;
      }
      case "PermanentCountersChanged": {
        const p = this.findPermanent(ev.cardId);
        const had = p.namedCounters?.[ev.kind] ?? 0;
        p.namedCounters = { ...p.namedCounters, [ev.kind]: Math.max(0, had + ev.delta) };
        break;
      }
      case "PermanentLocked":
        this.findPermanent(ev.cardId).locked = true;
        break;
      case "PermanentUnlocked":
        this.findPermanent(ev.cardId).locked = false;
        break;
      case "UncontrolledBloodAdded":
        // From the blood bank — no pool change (Govern/Enchant superior).
        findUncontrolled(this.state, ev.seat, ev.minion).counters += ev.amount;
        break;
      case "UncontrolledBloodBurned": {
        // To the blood bank — no pool change (Cairo Int'l Airport).
        const u = findUncontrolled(this.state, ev.seat, ev.minion);
        u.counters = Math.max(0, u.counters - ev.amount);
        break;
      }
      case "UncontrolledChosen": {
        const found = this.allEntries().find((e) => e.entry.card.id === ev.cardId);
        if (found) found.entry.linkedUncontrolled = ev.minion;
        break;
      }
      case "EquipmentMoved": {
        // The SAME entry, on a different minion — counters, lock state and
        // everything stacked on it travel with it, because it never left
        // play (docs/blood-and-gear-design.md §3).
        const from = findMinion(this.state, ev.from);
        const to = findMinion(this.state, ev.to);
        if (!from || !to) break;
        const i = from.attached.findIndex((p) => p.card.id === ev.cardId);
        if (i < 0) break;
        const [entry] = from.attached.splice(i, 1);
        if (!entry) break;
        // "A minion card in play is controlled by the controller of the
        // minion it is on" (p. 10), so a controller written down by an
        // earlier change of control follows the new bearer.
        if (entry.controller !== undefined) entry.controller = to.controller;
        to.attached.push(entry);
        break;
      }
      case "CardTurnedDown": {
        // Out of play, whole: what is on it comes back with it, as for a
        // contested card. docs/laibon-design.md §2, K5
        const m = findMinion(this.state, ev.minion);
        const entry = m?.attached.find((p) => p.card.id === ev.cardId);
        if (!m || !entry) break;
        m.attached = m.attached.filter((p) => p !== entry);
        (m.turnedDown ??= []).push(entry);
        break;
      }
      case "CardTurnedUp": {
        const m = this.hasTurnedDown(ev.cardId);
        const entry = m?.turnedDown?.find((p) => p.card.id === ev.cardId);
        if (!m || !entry) break;
        m.turnedDown = m.turnedDown!.filter((p) => p !== entry);
        if (m.turnedDown.length === 0) delete m.turnedDown;
        // Its minion can have changed hands meanwhile: a minion card "is
        // controlled by the controller of the minion it is on" (p. 10).
        if (entry.controller !== undefined) entry.controller = m.controller;
        m.attached.push(entry);
        break;
      }
      case "AllyEnteredPlay": {
        // Life comes from the blood bank (p. 22); capacity records the
        // printed starting life (a reference, not a cap — p. 11).
        getSeat(this.state, ev.seat).minions.push({
          id: ev.minion,
          name: ev.name,
          kind: "ally",
          controller: ev.seat,
          // p. 16 — ownership never moves; an ally moved from another
          // Methuselah's ash heap is still theirs (Daemonic Possession).
          owner: ev.owner ?? ev.seat,
          blood: ev.life,
          capacity: ev.life,
          // "…their capacity or cost" (Cave of Apples): an ally is measured
          // by its printed pool cost.
          cost: ev.cost ?? 0,
          strength: ev.strength,
          bleedAmount: ev.bleed,
          locked: false,
          awake: false,
          inTorpor: false,
          // An ally HAS no Disciplines. "Plays cards requiring basic
          // Animalism as a vampire" (p. 11) is a play permission, read by
          // `asThoughGrants` alone: "they do not actually have those
          // Disciplines" [LSJ 19980303]
          // (docs/tremere-antitribu-design.md §6.3).
          disciplines: {},
          ...(ev.disciplines ? { playsAsVampire: ev.disciplines } : {}),
          bledThisTurn: false,
          calledPoliticalThisTurn: false,
          title: null, // only vampires hold the p. 28 titles
          clan: null, // allies are not vampires; no clan/sect
          sect: null,
          cannotActThisTurn: ev.recruited,
          playedSinceUnlock: [],
          attached: [],
        });
        break;
      }
      case "VampireTokenEnteredPlay": {
        // A library card that became a vampire (docs/token-vampire-design
        // .md §2). Ready, unlocked and able to act — p. 22's "cannot act
        // the turn it is recruited" is an ALLY rule, and it has to be able
        // to act or "must hunt this turn" could not be satisfied.
        if (ev.fromPermanent) {
          for (const s of this.state.seats) s.permanents = s.permanents.filter((p) => p.card.id !== ev.cardId);
        }
        getSeat(this.state, ev.seat).minions.push({
          id: ev.minion,
          name: ev.name,
          kind: "vampire",
          controller: ev.seat,
          owner: ev.owner ?? ev.seat, // p. 16 — ownership never moves
          // 0 blood: the card says it must hunt, and a vampire that
          // arrived with blood would have no reason to (§3).
          blood: 0,
          capacity: ev.capacity,
          cost: 0,
          strength: 1,
          bleedAmount: 1,
          locked: false,
          awake: false,
          inTorpor: false,
          disciplines: { ...(ev.disciplines ?? {}) },
          bledThisTurn: false,
          calledPoliticalThisTurn: false,
          title: null,
          // "It becomes a 1-capacity (NON-UNIQUE) vampire" — the only
          // vampires in the game that never contest, which matters now
          // that "all crypt cards represent unique minions" (p. 17) is
          // modelled. Both cards print the word.
          nonUnique: true,
          clan: ev.clan,
          sect: ev.sect,
          // Put into play (Toy Chest Test), like `VampireEnteredPlay`.
          ...(this.state.frames[0]?.kind === "turn"
            ? { enteredPlayTurn: this.state.frames[0].turnNumber }
            : {}),
          // "…and cannot perform actions this turn" (Creation Rites) — the
          // flag recruited allies already use, cleared at the end of the turn.
          // Absent, the 0-blood vampire must hunt (p. 21), which is what the
          // other cards' "must hunt this turn" describes.
          cannotActThisTurn: ev.cannotActThisTurn === true,
          playedSinceUnlock: [],
          attached: [],
        });
        break;
      }
      case "MinionBurned": {
        // "A burned vampire is put in their owner's ash heap" (p. 34).
        // Only VAMPIRES need doing here: an ally's card rides into play as
        // a self-attached entry, so `PermanentBurned` already files it.
        // Marked `crypt` because a vampire card has no handler and the
        // filters that do not consult the registry must be able to tell
        // (docs/ledger-closeout.md §9).
        const burnt = this.state.seats.flatMap((s) => s.minions).find((m) => m.id === ev.minion);
        // What a burnt minion's card records as it is filed (hand play
        // §12.10.4 question 19). A minion in a seat's `minions` is
        // controlled, so it burns FROM PLAY [ANK 20210813].
        const tf = this.state.frames.find((f) => f.kind === "turn");
        const records = burnt
          ? {
              burnedFromPlay: true as const,
              ...(tf?.kind === "turn" ? { burnedTurn: tf.turnNumber } : {}),
              burnedController: burnt.controller,
            }
          : {};
        if (burnt && burnt.kind === "vampire") {
          const file = (printed: MinionState, as: { capacity: number; disciplines: MinionState["disciplines"] }): void => {
            const heap = (getSeat(this.state, printed.owner ?? burnt.controller).ashHeap ??= []);
            // A pile holds an instance once: should the card already be
            // there (an older log that filed a vampire's self entry as a
            // card), this record replaces it.
            const at = heap.findIndex((c) => c.id === printed.id);
            if (at >= 0) heap.splice(at, 1);
            heap.push({
              id: printed.id,
              name: printed.name,
              crypt: true,
              capacity: as.capacity,
              ...records,
              disciplines: { ...as.disciplines },
              printed,
            });
          };
          // DERIVED capacity, not the printed field: a vampire that was
          // carrying a +1-capacity master when it burned was that big,
          // and a token vampire has no printed card to go back to.
          const asBurnt = { capacity: capacityOf(burnt), disciplines: burnt.disciplines };
          if (burnt.merged) {
            // "Treated as a single vampire card … until the vampire is
            // burned" (p. 37): from here on they are two cards, each in its
            // owner's ash heap. The advanced one is what the vampire was.
            // docs/anarchs-design.md §8.8
            file(burnt.merged.base, burnt.merged.base);
            file(burnt.merged.advanced, asBurnt);
          } else {
            file(freshFromAshHeap(burnt), asBurnt);
          }
        } else if (burnt) {
          // An ally's card was filed by its own entry's `PermanentBurned`.
          const owner = burnt.owner ?? burnt.controller;
          const card = (getSeat(this.state, owner).ashHeap ?? []).find((c) => c.id === burnt.id);
          if (card) Object.assign(card, records);
        }
        for (const seat of this.state.seats) {
          seat.minions = seat.minions.filter((m) => m.id !== ev.minion);
        }
        this.endFavorsOf(ev.minion);
        break;
      }
      case "MinionMovedFromAshHeap": {
        // A vampire's card leaves the ash heap and comes back from its
        // `printed` record, as a new card [LSJ 20040726], into `seat`'s
        // uncontrolled region (no blood) or ready region; its owner stays
        // (p. 16). An ally comes back through `AllyEnteredPlay` instead,
        // so this event is a vampire's only.
        const heap = getSeat(this.state, ev.heapSeat).ashHeap ?? [];
        const at = heap.findIndex((c) => c.id === ev.cardId);
        const card = at >= 0 ? heap[at] : undefined;
        if (!card?.printed) break;
        heap.splice(at, 1);
        const fresh: MinionState = {
          ...card.printed,
          controller: ev.seat,
          attached: card.printed.attached.map((p) => ({ ...p, controller: ev.seat })),
        };
        const to = getSeat(this.state, ev.seat);
        if (ev.region === "uncontrolled") {
          to.uncontrolled.push({ card: fresh, counters: ev.blood });
          break;
        }
        const tf = this.state.frames.find((f) => f.kind === "turn");
        to.minions.push({
          ...fresh,
          blood: ev.blood,
          locked: ev.locked,
          // Put into play, so "since your last turn" counts it; and it can
          // act this turn [LSJ 20100204].
          ...(tf?.kind === "turn" ? { enteredPlayTurn: tf.turnNumber } : {}),
        });
        break;
      }
      // The same effect on the board, and deliberately WITHOUT the ash
      // heap: a card removed from the game "cannot be retrieved or
      // affected in any way" (p. 16).
      // docs/cross-table-masters-design.md §3
      case "MinionRemovedFromGame": {
        for (const seat of this.state.seats) {
          seat.minions = seat.minions.filter((m) => m.id !== ev.minion);
        }
        break;
      }
      case "RetainerLifeBurned": {
        const entry = this.findPermanent(ev.cardId);
        entry.life = Math.max(0, (entry.life ?? 0) - ev.amount);
        break;
      }
      case "RetainerLifeGained": {
        const entry = this.findPermanent(ev.cardId);
        entry.life = (entry.life ?? 0) + ev.amount;
        break;
      }
      case "EdgeBurned":
        // "Return it, uncontrolled, to the central area" (p. 28).
        this.state.edge = null;
        break;
      case "ControlChanged": {
        if (ev.target === "minion") {
          // Control of a minion = which seat's array holds it (p. 16).
          // Everything on it travels: blood, counters, corruption,
          // attached cards, lock state, torpor.
          const from = getSeat(this.state, ev.from);
          const idx = from.minions.findIndex((m) => m.id === ev.id);
          if (idx < 0) throw new Error(`no minion to move: ${ev.id}`);
          const [m] = from.minions.splice(idx, 1);
          // Except a MASTER on it: "a master card in play is controlled by
          // the Methuselah who played it" (p. 9), where "a minion card in
          // play is controlled by the controller of the minion it is on"
          // (p. 10). One played on its player's own minion never had a
          // controller written down, so it would travel with the minion.
          // Pin it to the seat losing the minion first. (A trophy follows
          // the vampire, p. 9; no trophy is in the pool.)
          // docs/auctions-design.md §5
          for (const a of m!.attached) {
            if (isOwnCard(m!, a.card.id) || a.controller !== undefined) continue;
            if (this.registry[a.card.name]?.isMasterCard === true) a.controller = ev.from;
          }
          // And a location on it (Pier 13) whose controller IS written down,
          // because it was stolen earlier: it follows its bearer (p. 10).
          // So does a title card that moved by itself (Guruhi Kholo), whose
          // move wrote its controller down. Only these two: "you still
          // control this card" (Heroic Might) writes its player down too,
          // and must not follow.
          for (const a of m!.attached) {
            const follows = a.tags.includes("location") || a.statics.titleSeeks !== undefined;
            if (!follows || a.controller !== ev.from) continue;
            if (this.registry[a.card.name]?.isMasterCard !== true) a.controller = ev.to;
          }
          m!.controller = ev.to;
          getSeat(this.state, ev.to).minions.push(m!);
        } else {
          const entry = this.findPermanent(ev.id);
          const from = getSeat(this.state, ev.from);
          const idx = from.permanents.findIndex((p) => p.card.id === ev.id);
          if (idx >= 0) {
            const [p] = from.permanents.splice(idx, 1);
            p!.controller = ev.to;
            getSeat(this.state, ev.to).permanents.push(p!);
          } else {
            // Attached entries stay on their bearer; only control moves.
            entry.controller = ev.to;
          }
        }
        break;
      }
      case "MovedToUncontrolled": {
        // Banishment (p. 28 card text): blood becomes counters; attached
        // cards stay with it, out of play. `seat` is where the minion is
        // now (its controller); it lands in its OWNER's uncontrolled
        // region (p. 16 — ownership never moves), which differs only once
        // a vampire has been stolen.
        const seat = getSeat(this.state, ev.seat);
        const idx = seat.minions.findIndex((m) => m.id === ev.minion);
        if (idx < 0) throw new Error(`no minion to banish: ${ev.minion}`);
        const [m] = seat.minions.splice(idx, 1);
        // Votes that Political Struggle gave go when the vampire leaves play.
        delete m!.votesGained;
        this.endFavorsOf(ev.minion);
        const home = getSeat(this.state, m!.owner ?? ev.seat);
        m!.controller = home.id;
        // A kholo that nobody could take goes along, and answers to its
        // bearer's controller when they come back (p. 10).
        for (const a of m!.attached) {
          if (a.statics.titleSeeks !== undefined && a.controller !== undefined) a.controller = home.id;
        }
        home.uncontrolled.push({ card: m!, counters: m!.blood });
        break;
      }
      default:
        break; // other events are pure log facts; derived values fold them
    }
  }

  private applyToFrames(ev: GameEvent): void {
    if (ev.type === "BlockFailed") {
      // "Minions who attempt to block this action and fail become locked
      // before action resolution" (Faceless Night). Recorded here, at the
      // one point every failure passes through, rather than at the three
      // emit sites — the reason `minionActionsThisPhase` lives here too.
      // Only failures from NOW on: p. 48 says the card does not lock
      // retroactively, which is why this reads the flag instead of the log.
      const af = this.action();
      if (af && af.lockFailedBlockers && af.actionId === ev.actionId) {
        (af.failedBlockersToLock ??= []).push(ev.blocker);
      }
      // "If Rigby attempts to block … and fails" — asked here for the
      // same reason: all three failure sites pass through this point.
      if (af && af.actionId === ev.actionId) {
        const info = { actionId: ev.actionId, blocker: ev.blocker, acting: af.acting };
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onBlockFailed?.(entry, owner, info, this);
        }
      }
    }
    if (ev.type === "ActionAnnounced") {
      // "Not usable during the first action in a minion phase"
      // (Channel 10). Counted here rather than at the three announce
      // sites — card actions, built-in actions and granted actions — so
      // a fourth one cannot forget to do it.
      const tf = this.state.frames.find((f) => f.kind === "turn");
      if (tf && tf.kind === "turn" && tf.phase === "minion") {
        tf.minionActionsThisPhase = (tf.minionActionsThisPhase ?? 0) + 1;
      }
      // "The next X actions minions you control perform this turn get +1
      // stealth" (Veil the Legions superior) — one charge, spent here for
      // the same reason: every announce site passes through this point.
      // Emitting the StealthModified keeps `currentStealth` a pure fold of
      // the log, with no special case for the bank.
      const seat = this.state.seats.find((s) => s.id === ev.seat);
      if (seat && (seat.stealthCharges ?? 0) > 0) {
        seat.stealthCharges = (seat.stealthCharges ?? 0) - 1;
        this.emit({
          type: "StealthModified",
          actionId: ev.actionId,
          delta: 1,
          source: "Veil the Legions",
        });
      }
    }
    if (ev.type === "MinionBurned") {
      // Remaining damage against a burned minion is moot; combat itself
      // ends via the missing-combatant check in settleCombat (p. 30).
      const cf = this.combatFrame();
      if (cf) {
        cf.pendingDamage = cf.pendingDamage.filter((pd) => pd.minion !== ev.minion);
        if (cf.strikeBatch) {
          cf.strikeBatch.held = cf.strikeBatch.held.filter((pd) => pd.minion !== ev.minion);
        }
      }
    }
    if (ev.type === "TargetChanged") {
      // "If the target of the action is changed … this will reopen block
      // attempts, following the normal rules" (p. 26; p. 27 A.3/C.2).
      const af = this.action();
      if (af && af.actionId === ev.actionId) {
        af.target = ev.to;
        af.declinedBlocks = [];
        if (af.step === "C") af.step = "A";
        af.cycle = newCycle(
          sequencingOrder(this.state, af.actingSeat, defendersFor(this.state, af)),
        );
      }
    }
  }

  // -- settle: transitions that need no decision ----------------------------

  private settle(): void {
    for (;;) {
      const top = this.top();
      if (!top) return;

      // A replacement that waited for its owner to discard down: nothing
      // else goes on before it. docs/held-hand-size-design.md §3
      if (top.kind !== "choice" && top.kind !== "secret" && this.drawDueReplacements()) continue;

      // A retainer that arrived, moved, or was released in the middle of a
      // combat. The combat's own start and end are `pushCombat` and `pop`.
      // Equipment that a side can or can't use is the same: Frenzy bars it
      // in the middle of a round, and the next round ends the bar.
      if (this.state.frames.some((f) => f.kind === "combat")) this.syncCombatEntries();

      // An ally or retainer that has lost its last life is burned (p. 22,
      // p. 31–32) — checked before any frame transition so a combat with a
      // burned combatant ends before its next step.
      if (this.burnDepleted()) continue;

      // A vampire about to be burned, whose controller could play a card
      // that replaces it: asked before anything else goes on (Reform Body).
      // Before Anathema's sweep, because a vampire the damage burns is gone
      // by then [LSJ 20021120]. docs/tzimisce-design.md §8.10
      if (this.openBurning()) continue;

      // "If the attached vampire's blood is reduced to 0 in combat, the
      // attached vampire is burned" (Anathema) — after the effect that
      // emptied it, and before the combat can step on.
      if (this.burnEmptiedInCombat()) continue;

      // "A vampire cannot have more blood than their capacity; the excess
      // is always moved to the blood bank immediately" (p. 11). Capacity is
      // derived, so it can FALL — a Discipline master card granting +1
      // capacity leaves play — which the p. 11 sentence does not explicitly
      // cover (it is written about blood being added). Read as: the
      // invariant holds whenever it becomes false, whichever side moved.
      if (this.drainOverCapacity()) continue;

      // "If more than one unique card with the same name is brought into
      // play … all of the contested cards are turned face down and are
      // out of play" (p. 17), and the same for a unique title (p. 18).
      // A sweep for the same reason as the two above: it holds whenever
      // it becomes false, however the card got there.
      if (this.settleContests()) continue;

      // "Whenever this vampire is not a ready Laibon Guruhi or there is an
      // older ready untitled Laibon Guruhi, move this card" (Guruhi Kholo).
      // After the contests, because a contested title's card is out of play
      // and doesn't move. docs/laibon-design.md §2, K7
      if (this.settleTitleCards()) continue;

      // "Burn this card … when this minion's controller has less than 6
      // pool" (Lesser Boon) — a sweep for the same reason as the three
      // above: it holds however the pool fell. docs/boons-design.md §2
      if (this.burnLapsedBoons()) continue;

      // A vampire GOING to torpor waits for the window a Minor Boon is
      // played in — "after the combat ends" [RTR 19950509-2], so not while
      // one is underway. docs/boons-design.md §4
      //
      // It also waits for a discard down to the hand size, and for the
      // replacement that waits for that. docs/held-hand-size-design.md §3
      const shedding = this.state.frames.some((f) => f.kind === "choice" && f.key === HAND_SIZE_DOWN);
      if (!shedding && this.openTorporWindow()) continue;

      // A passed referendum's effect has been applied IN FULL: the stack is
      // back where the referendum left it, so every choice the effect
      // raised has been answered. After the sweeps above, so a window one
      // of them opens is part of the effect too.
      // docs/referendum-outcomes-design.md §4.1
      if (this.closeReferendumAftermath()) continue;

      // A question with no legal answer is no question at all: pop it
      // rather than offer an empty decision (docs/choice-frames-design.md
      // — an optional choice always has its Decline, so only a mandatory
      // one can strand the loop, e.g. The Rack asking a Methuselah who
      // controls no ready vampire).
      if (top.kind === "choice" && !top.optional && this.choiceOptionsFor(top).length === 0) {
        this.pop();
        continue;
      }

      // A replacement that brings additional cards (Infernal Pursuit) is
      // finished before anything else goes on, but after every question
      // already open: a store's draw, or Learjet's.
      // docs/brujah-camarilla-design.md §14.4
      if (top.kind !== "choice" && top.kind !== "secret" && this.settleReplaceExtra()) continue;

      // The as-played window has closed, so the replacement is drawn, and
      // what it asks is answered, before the card takes effect (p. 7).
      // docs/replacement-timing-design.md §3
      if (top.kind === "cardPlay" && cycleQuiescent(top.cycle)) {
        if (this.settleOwedDraw(top)) continue;
        this.resolveCardPlay(top);
        continue;
      }

      // Everyone who could keep a Methuselah in the game has passed: the
      // oust happens now, to whoever still has no pool.
      if (top.kind === "oust" && cycleQuiescent(top.cycle)) {
        this.pop();
        this.oustBatch(this.oustVictims());
        continue;
      }

      // Nobody else will keep them out: the vampires still going to torpor
      // arrive now.
      if (top.kind === "torpor" && cycleQuiescent(top.cycle)) {
        this.pop();
        this.sendPendingToTorpor();
        continue;
      }

      // Saved, or nobody saved them.
      if (
        top.kind === "burning" &&
        (cycleQuiescent(top.cycle) || !findMinion(this.state, top.minion)?.burnPending)
      ) {
        this.closeBurning(top);
        continue;
      }

      // A canceled action's attempt closes at once: no reaction or modifier
      // can be played afterward [RTR 20180719]. So does one resigned rather
      // than paid for, and one whose minion can't block this action any more:
      // no stealth or intercept could change how that one ends.
      if (
        top.kind === "blockAttempt" &&
        (cycleQuiescent(top.cycle) || top.resigned || this.action()?.canceled || this.attemptBarred(top))
      ) {
        this.resolveBlockAttempt(top);
        continue;
      }

      if (top.kind === "action") {
        // A reaction ("unlock and attempt to block") queued a forced block;
        // convert it now that control is back on the action (p. 25).
        if (top.pendingAutoBlock && top.step === "A") {
          this.startAutoBlock(top);
          continue;
        }
        if (top.step === "announce" && cycleQuiescent(top.cycle)) {
          top.step = "A";
          cycleRewind(top.cycle);
          continue;
        }
        if (top.step === "A" && cycleQuiescent(top.cycle)) {
          // "Once every Methuselah has passed, switch to C" (p. 27 A.4).
          top.step = "C";
          cycleRewind(top.cycle);
          // The one moment an action is known to be going through while
          // the block window is already shut (Spying Mission). Hung on
          // this single transition, the `minionActionsThisPhase` pattern.
          this.notifyBlocksDeclined(top);
          continue;
        }
        if (top.step === "C" && cycleQuiescent(top.cycle)) {
          // The announcing card may ask its question before the success
          // (a bleed played by hand). Once: the latch is on the frame, and
          // the action resumes here when the question is answered.
          if (this.askBeforeSuccess(top)) continue;
          this.resolveAction(top, true);
          continue;
        }
        if (top.step === "afterBlockCombat" && cycleQuiescent(top.cycle)) {
          // Everyone has passed after the block combat (Fast Reaction):
          // the held riders run now, then the blocked action fails as usual.
          this.closeAfterBlockCombat(top);
          continue;
        }
        if (top.step === "blocked" && top.canceled) {
          this.finishCanceledAction(top);
          continue;
        }
        if (top.step === "blocked") {
          // Combat has finished; the blocked action fails (§3.5).
          this.resolveAction(top, false);
          continue;
        }
        if (top.step === "burning") {
          // The vampire's controller has answered: the resolution goes on.
          this.resumeAfterBurnAsked(top);
          continue;
        }
        if (top.step === "afterDiablerie" && cycleQuiescent(top.cycle)) {
          // Everyone has passed after the diablerie: its blood hunt is called,
          // unless a card said that none may be (Rebirth). With no hunt, the
          // next pass finds the action at `referendum`, as over as one whose
          // hunt has been counted. docs/red-list-design.md §8
          const diablerist = top.huntDue ?? null;
          delete top.huntDue;
          top.step = "referendum";
          if (diablerist !== null && findMinion(this.state, diablerist)) this.pushBloodHunt(diablerist);
          continue;
        }
        if (top.step === "beforeReferendum" && cycleQuiescent(top.cycle)) {
          // Everyone has passed on "before the referendum" (Yawp Court),
          // and any ambush it started is over: the referendum is called.
          // docs/hand-rush-design.md §5.3
          if (!this.callReferendum(top)) this.afterActionPayoff(top);
          continue;
        }
        if (top.step === "rushCombat" || top.step === "referendum") {
          // A successful rush's combat, or a political action's referendum,
          // has finished — and with it, every question it raised. On to what
          // was printed for after action resolution, then the end of the
          // action. docs/hand-rush-design.md §5.1–§5.3
          if (this.notifyPoliticalActionResolved(top)) continue;
          this.afterActionPayoff(top);
          continue;
        }
        if (top.step === "afterResolution" && cycleQuiescent(top.cycle)) {
          // The post-resolution impulse is over. THIS is where the window
          // closes — `resolveActionInner` only opens it — so anything that
          // acts on what was played in it belongs here.
          if (top.damageAfterWindow) {
            this.closeWindowBeforeDamage(top);
            continue;
          }
          if (top.continueUnblocked) {
            // Continued as if unblocked, it is about to SUCCEED, so the
            // announcing card's before-success question comes first, as it
            // does at state C: the latch makes it once per action, however
            // the action reaches its success (docs/hand-play-design.md §9,
            // step 3). The flag stays set while it is answered.
            if (this.askBeforeSuccess(top)) continue;
            this.continueActionUnblocked(top);
            continue;
          }
          this.finishAction(top, top.resolvedSuccess === true);
          continue;
        }
        return;
      }

      if (top.kind === "referendum") {
        // Cancelled (Telepathic Vote Counting): it never resolves — no
        // tally, no ReferendumResolved, no applyReferendum, and the
        // calling card was already handed back.
        if (top.cancelled) {
          this.recordReferendumCasters(top);
          this.pop();
          // "…is CANCELED or fails" (Cedrick) — fired after the pop, so a
          // ChoiceFrame a hook raises is not eaten by it.
          this.notifyReferendumLost(top, "cancelled");
          continue;
        }
        if (top.step === "terms") {
          const terms =
            this.handler(top.cardName).referendumTerms?.(top, this.state) ?? [];
          if (terms.length === 0) {
            // No terms to choose — straight to polling (p. 27).
            top.step = "polling";
            continue;
          }
          return;
        }
        // "Passes automatically (SKIP THE POLLING STEP)" — the terms above
        // are still chosen; only the vote is skipped, with a margin of 0
        // because no votes were cast (design §4, §7.1).
        if (top.autoPass && top.margin === undefined) {
          top.votesFor = 0;
          top.votesAgainst = 0;
          top.margin = 0;
          top.passed = true;
          this.resolveReferendum(top);
          continue;
        }
        // "The referendum fails" (Vox Domini) ends polling at ONCE — the
        // votes already cast are tallied and nobody is asked again. Polling
        // only: the after-resolution impulse that follows still runs its
        // cycle (owner ruling 2026-10-24).
        if (cycleQuiescent(top.cycle) || (top.pollingEnded && top.step === "polling")) {
          this.resolveReferendum(top);
          continue;
        }
        return;
      }

      if (top.kind === "combat") {
        if (this.settleCombat(top)) continue;
        return;
      }

      if (top.kind === "turn") {
        if (this.settleTurn(top)) continue;
        return;
      }

      return;
    }
  }

  /** Burn any ally at 0 life and any retainer at 0 life (p. 22). Returns
   *  true if anything burned. */
  /** Drain blood above a vampire's (derived) capacity — see the call site
   *  in settle() for the reading. Allies are exempt: their life may exceed
   *  their printed starting value and does not drain (p. 11). */
  private drainOverCapacity(): boolean {
    for (const seat of this.state.seats) {
      for (const m of seat.minions) {
        if (m.kind !== "vampire") continue;
        const excess = m.blood - capacityOf(m);
        if (excess > 0) {
          this.emit({ type: "BloodBurned", minion: m.id, amount: excess });
          return true;
        }
      }
    }
    return false;
  }

  /** Is this minion a unique card, and so contestable (p. 17)? */
  private uniqueMinion(m: MinionState): boolean {
    if (m.nonUnique === true) return false;
    // "In addition, ALL crypt cards represent unique minions."
    if (m.kind === "vampire") return true;
    // An ally is an ordinary library card: unique only if it says so. Its
    // own card rides in as the SELF-attached entry, which is where the
    // printed type and the "Unique." line live.
    const self = m.attached.find((e) => e.card.id === m.id);
    return self !== undefined && this.registry[self.card.name]?.isUnique === true;
  }

  /** What a unique minion is contested as: an ally by its card's name, and
   *  a vampire by its printed one, because every printing of a vampire,
   *  advanced or not, is the same vampire (p. 17, p. 37).
   *  docs/anarchs-design.md §8.1 */
  private minionContestKey(m: MinionState): string {
    return m.kind === "vampire" ? vampireNameOf(m.name) : m.name;
  }

  /**
   * Start any contest that the board now demands (p. 17-18).
   *
   * A SWEEP, not a hook, and deliberately so. A unique card reaches play
   * down six different paths (a master, an equip action, a recruit, an
   * influence-out, a control change, a card that puts itself in play) and
   * a title arrives down three more — instrumenting each is how
   * `onAnyUnlock` missed attached cards, `onBleedSuccess` missed them
   * again and `onActionAnnounced` fired a step early. This asks the board
   * instead: the invariant holds whenever it becomes false, whichever
   * side moved, which is the reading `drainOverCapacity` above already
   * takes. Returns true if it changed anything, so settle loops.
   */
  private settleContests(): boolean {
    interface Claim {
      seat: SeatId;
      /** Already face down: counts as a claimant, but has nothing to move. */
      held: boolean;
      minion?: MinionState;
      entry?: PermanentInPlay;
      bearer?: MinionId;
    }
    // A location that isn't unique claims nothing by itself, but one that a
    // Political Seizure contests does: a second Seizure goes on contesting
    // what the first has just taken. docs/lasombra-design.md §8.11
    const seized = new Set<string>();
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      for (const c of s.contested ?? []) if (c.contests) seized.add(this.contestKeyOf(c));
    }
    const canClaim = (p: PermanentInPlay): boolean =>
      this.registry[p.card.name]?.isUnique === true ||
      (seized.size > 0 && seized.has(this.contestKey(p.card)));
    /** Every claim on a unique name, in table order: THE one walk, made
     *  twice below, so the two passes cannot disagree about what claims. */
    const eachClaim = (
      visit: (
        name: string,
        seat: SeatId,
        held: boolean,
        minion?: MinionState,
        entry?: PermanentInPlay,
        bearer?: MinionId,
      ) => void,
    ): void => {
      for (const s of this.state.seats) {
        if (s.ousted) continue;
        for (const c of s.contested ?? []) visit(this.contestKeyOf(c), s.id, true);
        for (const p of s.permanents) {
          if (canClaim(p)) {
            // "CONTROL of the card is being contested" (p. 17), so the
            // claimant is the controller — which is not always the seat
            // holding the card, since a master played on another
            // Methuselah's minion stays yours (p. 16).
            visit(this.contestKey(p.card), p.controller ?? s.id, false, undefined, p);
          }
        }
        for (const m of s.minions) {
          if (this.uniqueMinion(m)) visit(this.minionContestKey(m), m.controller, false, m);
          for (const p of m.attached) {
            // The minion's own card is the minion, already counted; count
            // it twice and every unique ally would contest with itself.
            if (isOwnCard(m, p.card.id)) continue;
            if (canClaim(p)) {
              visit(this.contestKey(p.card), p.controller ?? m.controller, false, undefined, p, m.id);
            }
          }
        }
      }
    };
    // Political Seizure contests a location, so once no copy of it is left
    // (its holder was ousted), nothing is contested and the card burns.
    // docs/lasombra-design.md §8.11
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      const stray = (s.contested ?? []).find(
        (c) => c.contests !== undefined && this.contestCopies(this.contestKeyOf(c)) === 0,
      );
      if (stray) {
        this.lapseContest(s.id, stray.card);
        return true;
      }
    }
    // "If MORE THAN ONE unique card with the same name is brought into
    // play" — by more than one Methuselah. A seat cannot contest with
    // itself (p. 17's deck-construction note): the ways to bring out a
    // second copy aren't offered (`isSecondCopyFor`), and the one way that
    // can be forced is handled where control changes. This sweep runs several
    // times a decision and nearly always finds nothing, so the names two
    // seats claim are found first and only those claims are gathered.
    const firstSeat = new Map<string, SeatId>();
    const rivalled = new Set<string>();
    eachClaim((name, seat) => {
      const first = firstSeat.get(name);
      if (first === undefined) firstSeat.set(name, seat);
      else if (first !== seat) rivalled.add(name);
    });
    const claims = new Map<string, Claim[]>();
    if (rivalled.size > 0) {
      eachClaim((name, seat, held, minion, entry, bearer) => {
        if (!rivalled.has(name)) return;
        const list = claims.get(name) ?? [];
        list.push({
          seat,
          held,
          ...(minion ? { minion } : {}),
          ...(entry ? { entry } : {}),
          ...(bearer !== undefined ? { bearer } : {}),
        });
        claims.set(name, list);
      });
    }

    for (const [name, list] of claims) {
      const toMove = list.filter((c) => !c.held);
      if (toMove.length === 0) continue; // already all face down: stable
      // A contested vampire isn't "a ready Laibon", so a kholo moves off them
      // first. All the copies go at one moment, so none of them can take it.
      // docs/laibon-design.md §5 question 4
      const going = toMove.flatMap((c) => c.minion ?? []);
      const leaving = new Set(going.map((m) => m.id));
      for (const m of going) this.moveTitleCardsOff(m, leaving);
      // Each under its own card's name: two printings of one vampire share
      // the key, and the log names the cards.
      for (const c of toMove) this.turnContestedDown(c.entry?.card.name ?? c.minion?.name ?? name, c);
      return true;
    }

    // "…or if their title is contested, they immediately yield the old
    // title" (p. 39): a dormant title that somebody else claims, and a
    // claim in a contest that its vampire's sect no longer fits. Two
    // dormant titles claim nothing, so they don't contest each other.
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire") continue;
        const dormant = dormantTitleKey(m);
        const claimed =
          dormant !== null &&
          this.state.seats.some(
            (o) =>
              !o.ousted && o.minions.some((x) => x.kind === "vampire" && x.id !== m.id && titleContestKey(x) === dormant),
          );
        const unfit = m.titleContest !== undefined && !titleFitsSect(m.sect, m.titleContest.title);
        if (!claimed && !unfit) continue;
        this.yieldTitle(m);
        return true;
      }
    }

    // Titles (p. 18). Same shape, keyed by what makes the title unique.
    const byTitle = new Map<string, MinionState[]>();
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire") continue;
        const key = titleContestKey(m);
        if (key === null) continue;
        byTitle.set(key, [...(byTitle.get(key) ?? []), m]);
      }
    }
    for (const rivals of byTitle.values()) {
      if (rivals.length < 2) continue;
      // Unlike cards, a title contest CAN be within one Methuselah: p. 17
      // forbids contesting a card with yourself and p. 18 says no such
      // thing about titles, so two of your own vampires claiming one city
      // both lose the benefit until one yields.
      const fresh = rivals.filter((m) => m.titleContest === undefined && effectiveTitle(m) !== null);
      if (fresh.length === 0) continue;
      for (const m of fresh) {
        this.emit({
          type: "TitleContested",
          minion: m.id,
          title: m.title!,
          ...(m.titleCity !== undefined ? { city: m.titleCity } : {}),
        });
        // "The card would be turned face down and out of play", as long as the
        // title that it stands for is contested [LSJ 20070808-2]. Only a card
        // that is a title and not a unique card: a unique one has a contest of
        // its own, above. docs/laibon-design.md §5 question 5
        for (const p of m.attached.filter((x) => x.statics.titleSeeks !== undefined)) {
          this.emit({ type: "CardTurnedDown", cardId: p.card.id, name: p.card.name, minion: m.id, contest: true });
        }
      }
      return true;
    }
    return false;
  }

  /**
   * "Whenever this vampire is not a ready Laibon Guruhi or there is an older
   * ready untitled Laibon Guruhi, move this card to (one of) the oldest ready
   * untitled Laibon Guruhi (if any)" (Guruhi Kholo). A sweep, as the contests
   * are: a vampire comes into play, grows older, loses a title, or goes to
   * torpor in too many ways to ask at each.
   *
   * It ends, because a card moves only to a vampire who may have it, and from
   * one who may only to an older one. Returns true if it changed anything.
   * docs/laibon-design.md §2, K7
   */
  private settleTitleCards(): boolean {
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      // Lifted off a bearer who has left play, with two to choose from.
      for (const p of s.permanents) if (p.statics.titleSeeks && this.moveTitleCard(p, null)) return true;
      for (const m of s.minions) {
        for (const p of m.attached) if (p.statics.titleSeeks && this.moveTitleCard(p, m)) return true;
      }
    }
    return false;
  }

  /**
   * Where a title card has to go now, and why, or null if it stays: with a
   * bearer who may have it and is the oldest, or with nobody to take it (in
   * torpor, for example). `leaving`: the vampires who are leaving play.
   */
  private titleCardGoesTo(
    p: PermanentInPlay,
    bearer: MinionState | null,
    leaving: ReadonlySet<MinionId> = new Set(),
  ): { to: MinionState[]; because: TitleMoveReason } | null {
    const seeks = p.statics.titleSeeks;
    if (!seeks) return null;
    const to = oldestForTitle(this.state, seeks, new Set([...leaving, ...(bearer ? [bearer.id] : [])]));
    if (to.length === 0) return null;
    const fits = bearer !== null && !leaving.has(bearer.id) && mayBearSought(bearer, seeks);
    if (fits && capacityOf(to[0]!) <= capacityOf(bearer)) return null;
    return { to, because: fits ? "older" : "unfit" };
  }

  /** Move a title card that has to move, or ask its controller, who is its
   *  bearer's (p. 10), which of the oldest gets it (docs/laibon-design.md §5
   *  question 3). Lifted off a bearer who has left play, with nobody to take
   *  it by now, it burns. */
  private moveTitleCard(p: PermanentInPlay, bearer: MinionState | null): boolean {
    const id = p.card.id;
    const goes = this.titleCardGoesTo(p, bearer);
    if (!goes) {
      if (bearer) return false;
      this.burnPermanent(id);
      return true;
    }
    if (goes.to.length === 1) {
      this.giveTitleCard(p, bearer, goes.to[0]!, goes.because);
      return true;
    }
    // Asked already. No question can be waiting in `deferredChoices`: they're
    // all flushed before anything settles, and this runs only there.
    if (this.state.frames.some((f) => f.kind === "choice" && f.key === TITLE_MOVE && f.cardId === id)) return false;
    this.raiseChoice({ seat: this.controllerOfEntry(id)!, cardName: p.card.name, cardId: id, key: TITLE_MOVE });
    return true;
  }

  /** The card and its title go to `to` together, and `to`'s controller
   *  controls the card from then on: "a minion card in play is controlled by
   *  the controller of the minion it is on" (p. 10;
   *  docs/laibon-design.md §5 question 2). */
  private giveTitleCard(p: PermanentInPlay, bearer: MinionState | null, to: MinionState, because: TitleMoveReason): void {
    const cardId = p.card.id;
    const from = bearer?.id ?? p.cameOff;
    const { title } = p.statics.titleSeeks!;
    if (bearer) this.emit({ type: "TitleLost", minion: bearer.id, card: cardId });
    this.emit({
      type: "PermanentMoved",
      cardId,
      to: to.id,
      controller: to.controller,
      ...(from !== undefined ? { from } : {}),
      because,
    });
    // Their equipment can have burned it on arrival (Martinelli's Ring).
    if (this.findEntry(cardId)) this.emit({ type: "TitleGranted", minion: to.id, title, card: cardId });
  }

  /**
   * A vampire is leaving play, so a title card on them that somebody else can
   * have goes to that vampire first. On a tie it's set aside with their last
   * controller, whom the next `settle` asks. With nobody to take it, it stays,
   * and burns with them or goes where they go. `leaving`: everybody who goes
   * at that moment. docs/laibon-design.md §5 questions 3 and 4
   *
   * Not asked when a Methuselah is ousted or withdraws: they control the card
   * as well as its bearer, so both leave the game together (p. 37, p. 38).
   */
  private moveTitleCardsOff(m: MinionState, leaving: ReadonlySet<MinionId> = new Set([m.id])): void {
    for (const p of [...m.attached]) {
      const goes = this.titleCardGoesTo(p, m, leaving);
      if (!goes) continue;
      if (goes.to.length === 1) {
        this.giveTitleCard(p, m, goes.to[0]!, goes.because);
        continue;
      }
      const cardId = p.card.id;
      this.emit({ type: "TitleLost", minion: m.id, card: cardId });
      this.emit({ type: "PermanentSetAside", cardId, seat: m.controller, from: m.id });
    }
  }

  /** A card in play goes face down in a contest, out of play (p. 17). */
  private turnContestedDown(
    name: string,
    c: { seat: SeatId; minion?: MinionState; entry?: PermanentInPlay; bearer?: MinionId },
  ): void {
    // A TITLE card going face down takes the title with it: the card
    // is "out of play" (p. 17), so the bearer is no longer a prince
    // while the contest stands. `burnPermanent` has always done this
    // for a title card that is burned; the contested path did not,
    // which left a Praxis Seizure's — and a Regent's — bearer holding
    // a title granted by a card that was no longer there.
    const bearer =
      c.bearer !== undefined && c.entry?.tags.includes("title")
        ? findMinion(this.state, c.bearer)
        : null;
    const heldTitle = bearer?.title ?? bearer?.titleContest?.title;
    if (bearer && heldTitle !== undefined) {
      this.emit({ type: "TitleLost", minion: bearer.id, card: c.entry!.card.id });
    }
    this.emit({
      type: "ContestBegan",
      seat: c.seat,
      cardId: c.minion ? c.minion.id : c.entry!.card.id,
      name,
      ...(c.minion ? { minion: c.minion.id } : {}),
      ...(c.bearer !== undefined ? { bearer: c.bearer } : {}),
      ...(heldTitle !== undefined ? { title: heldTitle } : {}),
    });
    // "…burn 4 pool when you lose control (including when it …
    // becomes contested)" (High Museum of Art). The entry object is
    // the one now parked in the contested pile. §12.6
    if (c.entry) this.registry[c.entry.card.name]?.onContested?.(c.entry, c.seat, this);
  }

  /**
   * What a contested card is contested AS (p. 17): its name, for every
   * unique card (a minion's is `minionContestKey`). Political Seizure is contested as the location that it
   * names. A location that isn't unique is contested as that one card, so
   * another copy of it stays in play. docs/lasombra-design.md §8.11
   */
  private contestKeyOf(c: ContestedCard): string {
    if (c.minion) return this.minionContestKey(c.minion);
    return this.contestKey(c.contests ?? c.card);
  }

  private contestKey({ id, name }: { id: CardInstanceId; name: string }): string {
    return this.registry[name]?.isUnique === true ? name : `#${id}`;
  }

  /** How many copies of a contested location there are, in play or held,
   *  without a Political Seizure that only contests one. */
  private contestCopies(key: string): number {
    const held = this.state.seats
      .filter((s) => !s.ousted)
      .flatMap((s) => s.contested ?? [])
      .filter((c) => c.contests === undefined && this.contestKeyOf(c) === key).length;
    const inPlay = this.allEntries().filter(
      ({ entry }) => entry.card.name === key || `#${entry.card.id}` === key,
    ).length;
    return held + inPlay;
  }

  /** "This card contests the chosen location as if it were the same card,
   *  even if the other location is not unique" (Political Seizure): both go
   *  face down. A location that has left play, or that `seat` has come to
   *  control, leaves nothing to contest. docs/lasombra-design.md §8.11 */
  contestLocation(card: CardInstance, seat: SeatId, locationId: CardInstanceId): void {
    const found = this.allEntries().find((e) => e.entry.card.id === locationId);
    const holder = found ? this.controllerOfEntry(locationId) : null;
    if (!found || holder === null || holder === seat) return;
    const { entry, owner } = found;
    this.emit({
      type: "ContestBegan",
      seat,
      cardId: card.id,
      name: card.name,
      contests: { id: locationId, name: entry.card.name },
    });
    this.turnContestedDown(entry.card.name, {
      seat: holder,
      entry,
      ...(owner.minion !== null ? { bearer: owner.minion } : {}),
    });
  }

  /** Burn a card that contested another as if it were the same card, when
   *  its contest is over without its being yielded. */
  private lapseContest(seat: SeatId, card: CardInstance): void {
    this.emit({ type: "ContestLapsed", seat, cardId: card.id, name: card.name });
    this.emit({ type: "CardBurned", cardId: card.id, name: card.name, seat });
  }

  /** Who takes `held` if `from` yields it: the player of the Political
   *  Seizure that contests it, when it's the last copy. Of 2 of them, the
   *  first clockwise from `from`; the other one contests on. */
  private seizerOf(from: SeatId, held: ContestedCard): { seat: SeatId; card: CardInstance } | null {
    if (!held.permanent || held.contests) return null;
    const key = this.contestKeyOf(held);
    const { seats } = this.state;
    const at = seats.findIndex((s) => s.id === from);
    for (const s of [...seats.slice(at + 1), ...seats.slice(0, at)]) {
      const rival = s.ousted
        ? undefined
        : (s.contested ?? []).find((c) => c.contests !== undefined && this.contestKeyOf(c) === key);
      if (rival) return this.contestCopies(key) > 1 ? null : { seat: s.id, card: rival.card };
    }
    return null;
  }

  /**
   * "If the last copy of that location would be yielded, instead burn this
   * card and take control of the other card, face up" (Political Seizure).
   * True if that is what happened to the card that `from` is yielding.
   * docs/lasombra-design.md §8.11
   */
  private seizeContested(from: SeatId, held: ContestedCard): boolean {
    const rival = this.seizerOf(from, held);
    const entry = held.permanent;
    if (!rival || !entry) return false;
    this.lapseContest(rival.seat, rival.card);
    this.emit({ type: "ContestSeized", seat: rival.seat, from, cardId: held.card.id, name: held.card.name });
    // `null`: nobody controlled it while it was contested, so nobody loses
    // control of it now (High Museum of Art paid for that already).
    this.registry[held.card.name]?.onControlChanged?.(entry, rival.seat, this, null);
    // One off a minion goes on any minion of its new controller
    // [RTR 19960112]. A master stays on the minion that it was put on, and
    // with that minion gone it has nowhere to return to, as when a contest
    // is won.
    if (held.bearer !== undefined) {
      const bearerless = !findMinion(this.state, held.bearer);
      if (bearerless && !entry.tags.includes("notEquipment")) this.burnPermanent(entry.card.id);
      else this.rehomeLocation(entry, rival.seat);
    }
    return true;
  }

  /** Every seat holding a copy of this contested card, in play or held. */
  private contestClaimants(name: string): Set<SeatId> {
    const out = new Set<SeatId>();
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      if ((s.contested ?? []).some((c) => this.contestKeyOf(c) === name)) out.add(s.id);
      for (const p of s.permanents) {
        if (p.card.name === name) out.add(p.controller ?? s.id);
      }
      for (const m of s.minions) {
        if (this.uniqueMinion(m) && this.minionContestKey(m) === name) out.add(m.controller);
        for (const p of m.attached) {
          if (!isOwnCard(m, p.card.id) && p.card.name === name) out.add(p.controller ?? m.controller);
        }
      }
    }
    return out;
  }

  /**
   * This seat's half of a contest, during their unlock phase (p. 17-18):
   * collect anything won, force the yields the rules force, and ask about
   * the rest one at a time.
   *
   * Returns true while there is more to do, so `settleTurn` keeps coming
   * back — the repeated-ChoiceFrame shape `unlockToll` already uses,
   * because the answers change the board the next question is asked
   * against.
   */
  private settleUnlockContests(tf: TurnFrame): boolean {
    const seat = getSeat(this.state, tf.seat);
    const handled = (tf.contestsHandled ??= []);

    // 1. "If all other cards contesting your unique card are yielded,
    //    then the card is unlocked and turned face up during your NEXT
    //    unlock phase, ending the contest."
    for (const held of [...(seat.contested ?? [])]) {
      if (this.contestClaimants(this.contestKeyOf(held)).size > 1) continue;
      // Political Seizure has no location of its own to turn face up. Left
      // with only its player's own copy, it burns.
      if (held.contests) {
        this.lapseContest(seat.id, held.card);
        return true;
      }
      this.emit({
        type: "ContestWon",
        seat: seat.id,
        cardId: held.card.id,
        name: held.card.name,
      });
      // Face up again is gaining control of it (owner, 2026-12-18; High
      // Museum of Art). docs/malkavian-design.md §12.8
      if (held.permanent && this.findEntry(held.card.id)) {
        this.registry[held.card.name]?.onContestWon?.(held.permanent, seat.id, this);
      }
      return true;
    }

    // 2. The same for a title: "your vampire acquires the title during
    //    your next unlock phase, ending the contest."
    for (const m of seat.minions) {
      const claim = m.titleContest;
      if (!claim) continue;
      const key = titleContestKey(m);
      const rivals = this.state.seats
        .filter((s) => !s.ousted)
        .flatMap((s) => s.minions)
        .filter((x) => x.id !== m.id && titleContestKey(x) === key);
      if (rivals.length > 0) continue;
      // With its city, or the title that was won names none and can't be
      // contested again (p. 39). The claim is over first, because a title
      // gained makes a vampire yield one that they're still contesting.
      delete m.titleContest;
      // The title's own card comes back with it (Guruhi Kholo).
      const down = m.turnedDown?.find((p) => p.tags.includes("title"));
      if (down) this.emit({ type: "CardTurnedUp", cardId: down.card.id, name: down.card.name, minion: m.id });
      const own = m.attached.find((p) => p.tags.includes("title"));
      this.emit({
        type: "TitleGranted",
        minion: m.id,
        title: claim.title,
        ...(claim.city !== undefined ? { city: claim.city } : {}),
        ...(own ? { card: own.card.id } : {}),
      });
      return true;
    }

    // 3. "Only READY vampires can contest titles. Vampires in torpor must
    //    yield during the unlock phase" — and a vampire with no blood is
    //    "forced to yield". Neither is a question. Nor is "any vampire
    //    contesting Rafael's title must yield during their unlock phase"
    //    (Rafael de Corazon, Hardestadt): the card leaves no choice.
    for (const m of seat.minions) {
      const claim = m.titleContest;
      if (!claim || handled.includes(m.id)) continue;
      if (m.inTorpor || m.blood < 1 || forcesTitleYield(this.state, m)) {
        handled.push(m.id);
        this.yieldTitle(m);
        return true;
      }
    }

    // 4. Everything left is a real choice: pay, or yield.
    for (const held of seat.contested ?? []) {
      if (handled.includes(held.card.id)) continue;
      handled.push(held.card.id);
      this.raiseChoice({
        seat: seat.id,
        cardName: CONTEST,
        cardId: held.card.id,
        key: CONTEST,
        params: { what: "card", id: held.card.id },
      });
      return true;
    }
    for (const m of seat.minions) {
      if (!m.titleContest || handled.includes(m.id)) continue;
      handled.push(m.id);
      this.raiseChoice({
        seat: seat.id,
        cardName: CONTEST,
        cardId: m.id,
        key: CONTEST,
        params: { what: "title", id: m.id },
      });
      return true;
    }
    return false;
  }

  private burnDepleted(): boolean {
    for (const seat of this.state.seats) {
      for (const m of seat.minions) {
        if (m.kind === "ally" && m.blood <= 0) {
          this.burnMinion(m.id);
          return true;
        }
        for (const p of m.attached) {
          if (p.life !== undefined && p.life <= 0) {
            this.emit({ type: "PermanentBurned", cardId: p.card.id, name: p.card.name });
            return true;
          }
        }
      }
    }
    return false;
  }

  burnMinion(minionId: MinionId, gain?: BurnPending["gain"]): void {
    this.wouldBurn(minionId, gain ? { gain } : {});
  }

  /**
   * A minion WOULD BE BURNED: the one door for a burn that a card may
   * replace ("only usable if this vampire would be burned", Reform Body).
   * When its controller could answer, the vampire is only marked, and `settle`
   * asks before anything else happens; otherwise it burns here and now.
   *
   * "Could" is the deck-gated question, so the pause says nothing about a
   * hand: what the vampire could be playing a card as (`burnAnsweredAs`),
   * whether it could play one of the cards that do this, and whether the
   * controller's hand, library or stores hold one by name.
   *
   * Not every burn comes here. A blood hunt's can't be answered
   * [LSJ 20010814-4] [LSJ 20070417], and nothing saves a one-fight ally.
   * docs/tzimisce-design.md §8.10
   */
  private wouldBurn(
    minionId: MinionId,
    then: Omit<BurnPending, "as">,
    beforeAsking?: () => void,
  ): void {
    const m = getMinion(this.state, minionId);
    // Marked already: the first burn is still being asked about, and one
    // answer covers what lands on the vampire meanwhile.
    if (m.burnPending) return;
    const as = burnAnsweredAs(this.state, m);
    if (as === null || !this.burnCanBeAnswered(m)) {
      this.finishBurn(minionId, then);
      return;
    }
    beforeAsking?.();
    const burner = isRedList(m) && !then.diablerist ? this.redListBurner(minionId) : null;
    this.emit({
      type: "BurnPending",
      minion: minionId,
      as,
      ...then,
      ...(burner ? { redListBurner: burner.id } : {}),
    });
  }

  private burnCanBeAnswered(m: MinionState): boolean {
    return this.deckHolds(
      m.controller,
      "burning",
      (name) =>
        this.registry[name]?.couldReplaceBurn?.(m, this.state) === true &&
        !this.bannedInCombat(m.id, name),
    );
  }

  /** Is a vampire about to be burned, and still to be asked about? */
  private burnWaiting(): boolean {
    return this.state.seats.some((s) => s.minions.some((m) => m.burnPending));
  }

  /** Nobody could replace the burn, or nobody did: it happens, with all that
   *  follows from it. */
  private finishBurn(minionId: MinionId, then: Omit<BurnPending, "as">): void {
    if (then.diablerist !== undefined) {
      // The action commits its own diablerie as it goes on resolving.
      if (then.byAction !== true && findMinion(this.state, then.diablerist)) {
        this.commitDiablerieNow(then.diablerist, minionId);
      }
      return;
    }
    this.burnNow(minionId, then.redListBurner ? findMinion(this.state, then.redListBurner) : undefined);
    if (then.damage) this.notifyCombatLeave(minionId, then.damage.by);
    if (then.strike !== undefined) {
      const cf = this.combatFrame();
      if (cf) (cf.burnedByStrike ??= []).push(then.strike);
    }
    if (then.gain && findMinion(this.state, then.gain.minion)) {
      this.emit({ type: "BloodGained", minion: then.gain.minion, amount: then.gain.amount });
    }
  }

  /** Push the `burning` window for a vampire marked `burnPending`, one at a
   *  time, above whatever the burn interrupted. */
  private openBurning(): boolean {
    if (this.state.frames.some((f) => f.kind === "burning")) return false;
    const m = this.state.seats.flatMap((s) => s.minions).find((x) => x.burnPending);
    if (!m) return false;
    this.state.frames.push({ kind: "burning", minion: m.id, cycle: newCycle([m.controller]) });
    return true;
  }

  /** The window is over: burn a vampire nobody saved, and let the damage
   *  that waited behind it go on. */
  private closeBurning(top: BurningFrame): void {
    this.pop();
    const m = findMinion(this.state, top.minion);
    const then = m?.burnPending;
    if (m && then) {
      delete m.burnPending;
      this.finishBurn(m.id, then);
    }
    const cf = this.combatFrame();
    if (cf) this.drainAutoPrevented(cf);
  }

  /**
   * "Instead, this vampire goes to torpor", and at superior "gains 2 blood"
   * (Reform Body). Through the one torpor door, so a vampire in torpor stays
   * there, a Minor Boon can still keep one out, and an Amaranth can still
   * follow [LSJ 20011214-4]. A diablerie that is stopped is "unsuccessful":
   * the diablerist gets nothing from the victim and no blood hunt is called
   * [LSJ 19970224].
   */
  replaceBurn(minionId: MinionId, gainBlood: number): void {
    const m = findMinion(this.state, minionId);
    const then = m?.burnPending;
    if (!m || !then) return;
    this.emit({ type: "BurnReplaced", minion: minionId });
    const af = this.action();
    if (then.byAction === true && af?.burnAsked) af.burnAsked.noDiablerie = true;
    this.vampireToTorpor(minionId, then.damage?.by ?? null);
    if (gainBlood > 0 && findMinion(this.state, minionId)) {
      this.emit({ type: "BloodGained", minion: minionId, amount: gainBlood });
    }
  }

  /** `burner` is named when it was read earlier, before the window. */
  private burnNow(minionId: MinionId, burner?: MinionState | null): void {
    const m = getMinion(this.state, minionId);
    // Red List (p. 41): who burned it, read while the frames still say so.
    // A diablerie names its diablerist itself and owes a blood hunt after.
    const redListBurner =
      burner !== undefined
        ? burner
        : isRedList(m) && !this.diablerieBurning
          ? this.redListBurner(minionId)
          : null;
    // "About to leave the ready region" — cards get their say first
    // (docs/granted-rush-design.md §6); a minion already in torpor is not
    // leaving the ready region, it left when it went there.
    if (!m.inTorpor) this.notifyLeaveReady(minionId, "burned");
    this.moveTitleCardsOff(m);
    // Attached cards (equipment, retainers, the ally's own card entry)
    // burn with the minion (p. 11) — except "If the employer is about to
    // be burned, their controller can put Charnas on another minion".
    // That card is SET ASIDE before the burn and the question raised for
    // the employer's controller; the answer moves it or burns it. With no
    // other minion in play there is nothing to ask.
    // docs/first-blood-tremere-design.md §1
    const elsewhere = this.state.seats.some(
      (s) => !s.ousted && s.minions.some((o) => o.id !== minionId),
    );
    for (const p of [...m.attached]) {
      // A VAMPIRE's own text (its self-attached entry) is not a card of its
      // own: it leaves with the vampire, whose `MinionBurned` files the one
      // card and keeps the entry on the fresh copy (hand play §12.10.4).
      // Burned separately it was filed first, as a second plain card. An
      // ally's entry IS its card, so `PermanentBurned` still files that.
      if (isOwnCard(m, p.card.id) && m.kind === "vampire") continue;
      if (
        !isOwnCard(m, p.card.id) &&
        elsewhere &&
        !p.silenced &&
        this.handler(p.card.name).movesOffBurningBearer
      ) {
        this.emit({
          type: "PermanentSetAside",
          cardId: p.card.id,
          seat: p.controller ?? m.controller,
        });
        this.raiseChoice({
          seat: m.controller,
          cardName: p.card.name,
          cardId: p.card.id,
          key: "moveOffBurned",
          params: { from: minionId },
        });
        continue;
      }
      this.emit({ type: "PermanentBurned", cardId: p.card.id, name: p.card.name });
    }
    this.burnTurnedDown(m);
    this.emit({ type: "MinionBurned", minion: minionId });
    if (redListBurner && findMinion(this.state, redListBurner.id)) this.startTrophyAward(redListBurner, null);
  }

  /** Set while `commitDiablerie` burns its victim: the Red List award is
   *  then the diablerie's step 5 (p. 34), asked before the blood hunt. */
  private diablerieBurning = false;

  /**
   * "Remove a vampire from the game" (Golconda: Inner Peace).
   *
   * p. 16 lists burning and removing as two things in one sentence, and
   * the difference that is real TODAY is the hook: a card keyed on
   * `how: "burned"` (Fame) must not fire for a removal. What the sentence
   * says they share — "any counters or other cards on it are burned" — is
   * shared here too.
   *
   * The ash heap exists now, and this IS the branch that must not put the
   * card there. A minion that is itself a library card — an ally, a token
   * vampire — carries its own card as a SELF-attached entry, and that one
   * is removed rather than burned; its equipment and retainers are still
   * burned, which is exactly what p. 16's own sentence says ("any counters
   * or other cards on it are burned").
   * docs/cross-table-masters-design.md §3, docs/token-vampire-design.md §5
   */
  removeMinionFromGame(minionId: MinionId): void {
    const m = getMinion(this.state, minionId);
    if (!m.inTorpor) this.notifyLeaveReady(minionId, "removed");
    this.moveTitleCardsOff(m);
    for (const p of [...m.attached]) {
      this.emit({
        type: "PermanentBurned",
        cardId: p.card.id,
        name: p.card.name,
        ...(isOwnCard(m, p.card.id) ? { removed: true } : {}),
      });
    }
    this.burnTurnedDown(m);
    this.emit({ type: "MinionRemovedFromGame", minion: minionId });
  }

  /** The cards that a minion leaving play has out of play (Kerrie) burn with
   *  it, as the cards on a yielded card do (p. 17; owner,
   *  docs/laibon-design.md §5 question 17). */
  private burnTurnedDown(m: MinionState): void {
    for (const p of [...(m.turnedDown ?? [])]) {
      this.emit({ type: "PermanentBurned", cardId: p.card.id, name: p.card.name });
    }
  }

  /**
   * "…turn this weapon face down (OUT OF PLAY) until the end of the action"
   * (Kerrie). Every card so turned comes back at once, wherever its minion is
   * by then: in torpor, under another Methuselah, contested, or back in an
   * uncontrolled region. docs/laibon-design.md §2, K5
   *
   * Not a title card: that one waits for the end of its title's contest.
   */
  private turnCardsUp(): void {
    for (const m of this.minionsAnywhere()) {
      for (const p of (m.turnedDown ?? []).filter((x) => !x.tags.includes("title"))) {
        const minion = findMinion(this.state, m.id) ? m.id : null;
        this.emit({ type: "CardTurnedUp", cardId: p.card.id, name: p.card.name, minion });
      }
    }
  }

  /** Every minion that can have a card out of play: in play, contested, or in
   *  an uncontrolled region. */
  private minionsAnywhere(): MinionState[] {
    return this.state.seats.flatMap((s) => [
      ...s.minions,
      ...s.uncontrolled.map((u) => u.card),
      ...(s.contested ?? []).flatMap((c) => (c.minion ? [c.minion] : [])),
    ]);
  }

  /** The minion that has this card out of play. */
  private hasTurnedDown(cardId: CardInstanceId): MinionState | null {
    return this.minionsAnywhere().find((m) => m.turnedDown?.some((p) => p.card.id === cardId)) ?? null;
  }

  burnRetainerLife(cardId: string, amount: number, source?: MinionId): void {
    // "Charnas is immune to damage from the employer": not inflicted at
    // all [LSJ 20010627]. `source` is the minion inflicting it; damage
    // with no source (environmental) is nobody's, so it still lands.
    const target = this.findPermanent(cardId);
    if (
      source !== undefined &&
      target.statics.immuneToEmployerDamage &&
      findMinion(this.state, source)?.attached.some((p) => p.card.id === cardId)
    ) {
      return;
    }
    this.emit({ type: "RetainerLifeBurned", cardId, amount });
    const entry = this.findPermanent(cardId);
    if ((entry.life ?? 0) <= 0) {
      this.emit({ type: "PermanentBurned", cardId, name: entry.card.name });
    }
  }

  /**
   * May this Methuselah announce a withdrawal (p. 38)?
   *
   * "If you have EXHAUSTED YOUR LIBRARY and begin your turn with LESS THAN
   * A FULL HAND, you have the option to withdraw." Both halves matter and
   * the second follows from the first: p. 7 draws you back up to hand size
   * after every play, so a short hand is only possible once there is
   * nothing left to draw.
   *
   * Not offered to a seat already withdrawing — the announcement is made
   * once and then has to survive a turn.
   */
  private canAnnounceWithdrawal(seatId: SeatId): boolean {
    const seat = getSeat(this.state, seatId);
    if (seat.ousted || seat.withdrawing) return false;
    return seat.library.length === 0 && handCount(this.state, seatId) < handSizeOf(this.state, seatId);
  }

  /**
   * A withdrawal in progress is broken by any of p. 38's three conditions.
   *
   * Hung on `emit`, which is the one place every event passes through, for
   * the reason the `ActionAnnounced` chokepoint exists: three or four
   * sites can each lose blood, and a check written at each of them is a
   * check the fifth will forget.
   *
   * "The withdrawal fails if you lose a single blood or pool counter, EVEN
   * IF you also gain enough to make up for the loss" — so this is a latch
   * tripped by the LOSS, never a comparison of totals.
   */
  private checkWithdrawal(ev: GameEvent): void {
    const fail = (seat: SeatId, why: string): void => {
      const s = this.state.seats.find((x) => x.id === seat);
      if (!s?.withdrawing) return;
      s.withdrawing = false;
      this.state.eventLog.push({ type: "WithdrawalFailed", seat, why });
    };
    const ownerOf = (minion: MinionId): SeatId | null =>
      findMinion(this.state, minion)?.controller ?? null;

    switch (ev.type) {
      case "PoolBurned":
        fail(ev.seat, "lost pool");
        break;
      case "BloodBurned": {
        const seat = ownerOf(ev.minion);
        if (seat) fail(seat, "a minion lost blood");
        break;
      }
      case "CombatBegan": {
        // "None of your minions enter combat" — either side of it.
        for (const m of [ev.acting, ev.opposing]) {
          const seat = ownerOf(m);
          if (seat) fail(seat, "a minion entered combat");
        }
        break;
      }
      default:
        break;
    }
  }

  /**
   * Resolve a withdrawal at the start of the announcing seat's next unlock
   * phase (p. 38): "if you have met these conditions when you would start
   * your unlock phase, you successfully withdraw."
   *
   * Worth 1 victory point — and the predator gets NOTHING, neither a
   * victory point nor the pool an oust would hand them. That asymmetry is
   * the whole point of withdrawing rather than being ousted, so it is
   * spelled out here rather than routed through `processOusts`.
   *
   * Under tournament scoring it is worth ½ VP instead: "only a half
   * Victory Point for withdrawing" (VEKN 3.7.2). §9.4.3
   */
  private resolveWithdrawal(seatId: SeatId): void {
    const seat = getSeat(this.state, seatId);
    if (!seat.withdrawing || seat.ousted) return;
    seat.withdrawing = false;
    const half = this.state.tournament !== undefined;
    // Before the event, while "your predator" still names a neighbour
    // (Gambit Accepted, [RTR 20040501]).
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onSeatWithdrew?.(entry, owner, seatId, this);
    }
    this.emit({ type: "Withdrew", seat: seatId,...(half ? { half: true as const } : {}) });
    this.burnCountedOutCards();
    // "If you successfully withdraw, you receive 1 victory point" (p. 38).
    this.gainVictoryPoint(seatId, half);
  }

  /**
   * A table command (docs/meialua-ideas-design.md §9.4.3): time is called,
   * or the table agreed a draw. Logged like a choice, with the seat whose
   * decision was pending, so `decisionSeq` is unchanged: the question that
   * seat was asked is still the question.
   */
  private tableCommand(id: string): void {
    const dp = this.decide(false);
    if (!dp) throw new Error(`${id}: the game is over`);
    if (isHandPlaySwitch(id)) {
      this.switchHandPlay(dp.seat, id);
      return;
    }
    if (!this.state.tournament) throw new Error(`${id}: this table has no tournament rules`);
    if (id === TIME_UP && this.state.timeCalled) throw new Error(`${id}: time was already called`);
    const winner = id.startsWith(CONCEDE) ? id.slice(CONCEDE.length) : null;
    if (winner !== null) {
      // The remaining player must be a Methuselah still in, and someone
      // must be left to concede to them.
      const seat = this.state.seats.find((s) => s.id === winner);
      if (!seat || seat.ousted || seat.pool <= 0) throw new Error(`${id}: ${winner} isn't still in`);
      if (!this.state.seats.some((s) => !s.ousted && s.id !== winner)) {
        throw new Error(`${id}: nobody is left to concede`);
      }
    }
    this.state.commandLog.push({ seq: this.state.decisionSeq, seat: dp.seat, option: id });
    const tf = this.state.frames[0] as TurnFrame;
    if (id === TIME_UP) {
      this.emit({ type: "TimeCalled", turnNumber: tf.turnNumber, phase: tf.phase });
    } else if (winner !== null) {
      this.endByConcession(winner);
    } else {
      // "Agreeing to an intentional draw is the same as playing to the
      // time limit" (VEKN 3.6): ended now, scored as a time-out.
      this.emit({ type: "DrawAgreed" });
      this.endOnTime();
    }
    this.settle();
  }

  /**
   * The host's "Play cards by hand" switch
   * (docs/hand-play-built-cards-design.md §7). It changes which handlers
   * the game runs on and nothing else, so it isn't tied to tournament
   * rules. The setting it already has does nothing and logs nothing.
   */
  private switchHandPlay(seat: SeatId, id: string): void {
    const on = id === HAND_PLAY_ON;
    if (handPlayBuiltOn(this.state) === on) return;
    this.state.commandLog.push({ seq: this.state.decisionSeq, seat, option: id });
    this.emit({ type: "HandPlaySwitched", on });
    // After the event, so the builder reads the new setting.
    if (this.buildRegistry) this.handlers = this.buildRegistry(this.state);
    this.settle();
  }

  /** Has the action or phase time was called in ended (VEKN 3.1.1)? Asked
   *  with the turn frame on top, so no action is on the stack. */
  private timeIsUp(tf: TurnFrame): boolean {
    const at = this.state.timeCalled;
    if (!at) return false;
    return tf.phase === "minion" || tf.phase !== at.phase || tf.turnNumber !== at.turnNumber;
  }

  /**
   * End a game on time, or on an agreed draw: each seat still in gains
   * ½ VP (VEKN 3.7.2) and the game win goes to whoever has it (3.7.1),
   * if anyone does. A seat at 0 pool whose oust is not processed yet is
   * not still in.
   */
  private endOnTime(): void {
    for (const s of this.state.seats) {
      if (!s.ousted && s.pool > 0) this.gainVictoryPoint(s.id, true);
    }
    this.endGame(gameWinner(this.state.seats));
  }

  /**
   * End a game by concession (VEKN 3.5, docs/meialua-ideas-design.md
   * §9.4.9): "recorded as if the remaining player had succeeded in ousting
   * the conceding players in sequence". Each conceder is the remaining
   * player's prey in turn, so it scores 1 VP per conceder (p. 44), and
   * 1 more as the last Methuselah (VEKN 3.7.2). The conceders score no
   * ½ VP: they are ousted, not still in.
   *
   * Left out of a real oust, by the owner's ruling: the 6 pool (p. 37),
   * `onSeatOusted` and `burnCountedOutCards`. The game is over, so they
   * would change nothing but the log.
   */
  private endByConcession(winner: SeatId): void {
    const seats = this.state.seats;
    const at = seats.findIndex((s) => s.id === winner);
    const conceded = [...seats.slice(at + 1), ...seats.slice(0, at)].filter((s) => !s.ousted).map((s) => s.id);
    this.emit({ type: "ConcessionAgreed", winner, conceded });
    // "…until you are BEING ousted" (Life Boon): a conceder's boon on the
    // remaining player takes none of these points.
    this.beingOusted = [...conceded];
    for (const seat of conceded) {
      this.emit({ type: "Ousted", seat });
      this.gainVictoryPoint(winner);
    }
    this.gainVictoryPoint(winner);
    this.beingOusted = [];
    this.endGame(winner);
  }

  /** The seats leaving in the oust being processed — "until you are BEING
   *  ousted" (Life Boon). Set and cleared inside one synchronous
   *  `oustBatch`, so it is never part of the saved state. */
  private beingOusted: SeatId[] = [];

  /** `half`: a tournament ½ VP (VEKN 3.7.2), which a claimant such as
   *  Life Boon takes as it takes a whole one. */
  gainVictoryPoint(seatId: SeatId, half = false): void {
    const amount = half ? { half: true as const } : {};
    // "You gain any victory point gained by that Methuselah instead of
    // them" (Life Boon). Asked of every card in play, in the order the
    // cards were PLAYED, because several boons on one Methuselah "reserve
    // a series of victory points, rather than competing with each other
    // for a single victory point" [RTR 19951017] — the first one played
    // takes the first point. docs/victory-points-design.md §4
    const playedAt = (id: string): number =>
      this.state.eventLog.findIndex((ev) => ev.type === "CardPlayed" && ev.cardId === id);
    const claimants = this.allEntries()
      .filter(({ entry }) => this.registry[entry.card.name]?.claimsVictoryPoint !== undefined)
      .sort((a, b) => playedAt(a.entry.card.id) - playedAt(b.entry.card.id));
    for (const { entry, owner } of claimants) {
      const h = this.registry[entry.card.name];
      if (h?.claimsVictoryPoint?.(entry, owner, seatId, this.beingOusted, this.state)) {
        this.emit({ type: "VictoryPointGained", seat: owner.seat, ...amount });
        // "Burn this card after you have gained 1 victory point from this
        // card" — every claimant so far takes exactly one.
        this.burnPermanent(entry.card.id);
        return;
      }
    }
    this.emit({ type: "VictoryPointGained", seat: seatId, ...amount });
  }

  /** A diablerie burns its victim, so the victim's controller is asked first
   *  (`wouldBurn`): "no effects can be used to interrupt" it once it has
   *  begun (p. 34). A victim who saves himself is out of it whole. */
  commitDiablerie(diablerist: MinionId, victim: MinionId): void {
    this.wouldBurn(victim, { diablerist });
  }

  /** `held`: the diablerie action whose `afterDiablerie` window comes before
   *  the blood hunt, which then waits on the frame (`huntDue`). */
  private commitDiablerieNow(diablerist: MinionId, victim: MinionId, held: ActionFrame | null = null): void {
    // p. 34 — treated as a single unit; no effect interrupts.
    const v = getMinion(this.state, victim);
    // 1. All the victim's blood moves to the diablerist (excess drains).
    if (v.blood > 0) {
      this.emit({ type: "BloodGained", minion: diablerist, amount: v.blood });
    }
    // 2. The diablerist takes the victim's equipment — BEFORE the burn,
    //    or there would be nothing left to take.
    this.takeDiablerieEquipment(diablerist, v);
    // 5. "If the victim was Red List, the diablerist may receive trophies"
    //    — asked below, before the blood hunt (p. 41).
    const victimRedList = isRedList(v);
    this.emit({ type: "DiablerieCommitted", diablerist, victim });
    // Trophy: Diablerie burns "at the end of the action" in which its
    // vampire diablerized: recorded on the action, burned as it ends.
    {
      const af = this.action();
      if (af) af.diablerists = [...(af.diablerists ?? []), diablerist];
    }
    // "Vampires who commit diablerie ignore this effect until a Gehenna
    // event is played" (The Slow Withering) — a mark on the vampire, not
    // on the card, because it outlives the card that granted it.
    {
      const d = findMinion(this.state, diablerist);
      if (d) d.ignoresGehennaTax = true;
    }
    // Cards that answer a diablerie do so before the blood hunt is called
    // (Regent, docs/granted-rush-design.md §6). The victim is still in
    // play here, so a card on it can move itself off before the burn.
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onDiablerie?.(
        entry,
        owner,
        { diablerist, victim, bearer: owner.minion },
        this,
      );
    }
    // 3. The victim is burned; its cards and counters go with it.
    const victimCapacity = capacityOf(v);
    // "If March is diablerized, no blood hunt can be called" (March Halcyon):
    // read while he still has his ability, because it leaves with him.
    const victimBarsHunt = v.attached.some((p) => p.statics.noBloodHuntIfDiablerized === true);
    this.diablerieBurning = true;
    try {
      this.burnNow(victim);
    } finally {
      this.diablerieBurning = false;
    }
    // "Blood hunts cannot be called on vampires with capacity GREATER THAN
    // the number of counters on this card who diablerize a YOUNGER
    // vampire" (Fueled by Heart's Blood). Read here, where both capacities
    // are still known — the victim's was captured above, before the burn.
    const dm = findMinion(this.state, diablerist);
    const shielded =
      victimBarsHunt ||
      (dm !== null &&
        victimCapacity < capacityOf(dm) &&
        this.state.seats.some((s) =>
          s.permanents.some(
            (p) => p.statics.barsBloodHuntAboveCounters && capacityOf(dm) > (p.counters ?? 0),
          ),
        ));
    // The blood hunt: an automatic, immediate referendum (p. 35). After a
    // Red List victim, the trophies come first and the award pushes the
    // hunt at its end — so a trophy received then is on the diablerist
    // when the hunt is called (Trophy: Diablerie [LSJ 20050222]).
    //
    // With a window to open first, the hunt waits on the action instead, and
    // the award is still answered before it: a choice sits on top of the
    // action. The action is not over then, so what is burned at its end
    // (Trophy: Diablerie) is left for `finishAction`.
    if (held) {
      held.huntDue = shielded ? null : diablerist;
      if (victimRedList && dm) this.startTrophyAward(dm, null);
    } else if (victimRedList && dm) this.startTrophyAward(dm, shielded ? null : diablerist, true);
    else if (!shielded) this.pushBloodHunt(diablerist);
    // 4. "If the victim was older, the diablerist may gain a master
    //    Discipline card." A search, so it is a question — raised AFTER the
    //    hunt is pushed because choice frames are a stack: raised last, it
    //    is asked first, and step 4 is part of the diablerie, which comes
    //    before the hunt it causes (p. 34–35). Whether the choice is pushed
    //    now or queued until the action settles, it lands on top of the hunt.
    this.offerDiablerieDiscipline(diablerist, victimCapacity);
  }

  /**
   * Step 2 of the diablerie resolution (p. 34): the diablerist takes the
   * equipment off the victim, instead of it burning with them.
   *
   * TAKEN AUTOMATICALLY, and that is a recorded reading rather than an
   * oversight. The card says "may", and this project's direction is that
   * an optional payoff with a COST is a real choice (Cave of Apples, Dead
   * Pool) while a costless, purely beneficial one is taken (Show of
   * Force). Equipment costs nothing to hold. The stronger reason is the
   * rulebook's own: the resolution is an INDIVISIBLE unit that no effect
   * may interrupt, and asking here cannot work anyway — a choice raised
   * inside action resolution is deferred until the action settles
   * (docs/choice-frames-design.md §3), by which time the victim, and its
   * equipment, are already burned.
   *
   * What is NOT taken burns with the victim:
   * - a second copy of a unique that the diablerist's controller already
   *   has, which is the engine's own-duplicate rule;
   * - what `mayTakeEquipment` refuses, as for every other move: a card for a
   *   vampire that can't have equipment (Beast, Enkidu; burned, as in
   *   [LSJ 19980831]), and a second "only one" card (two vehicles). Asked for
   *   each card, because the one before it may be the first of its kind.
   *   docs/sabbat-clans-design.md §8
   */
  private takeDiablerieEquipment(diablerist: MinionId, victim: MinionState): void {
    const taker = findMinion(this.state, diablerist);
    if (!taker) return;
    const held = new Set(
      getSeat(this.state, taker.controller)
        .minions.flatMap((m) => m.attached)
        .filter((p) => p.tags.includes("unique"))
        .map((p) => p.card.name),
    );
    for (const p of [...victim.attached]) {
      const now = findMinion(this.state, diablerist);
      if (!now || !mayTakeEquipment(this.registry, victim, p, now)) continue;
      if (p.tags.includes("unique") && held.has(p.card.name)) continue;
      this.moveAttachment(p.card.id, diablerist);
    }
  }

  /**
   * Step 4 (p. 34, advanced): a diablerist who drank someone OLDER may
   * search their library, hand and ash heap for a master Discipline card
   * and put it on themselves.
   *
   * "Older" is DERIVED capacity on both sides, so a granted point counts —
   * the rule the rest of the engine uses for younger/older everywhere.
   * The library-search rules carry over unchanged: finding nothing is
   * always legal (p. 48), and the library is shuffled either way (p. 14),
   * which is why "Find nothing" is an ordinary answer rather than a
   * decline — an optional frame's decline never applies, and would skip
   * the shuffle.
   */
  private offerDiablerieDiscipline(diablerist: MinionId, victimCapacity: number): void {
    const m = findMinion(this.state, diablerist);
    if (!m || capacityOf(m) >= victimCapacity) return;
    this.raiseChoice({
      seat: m.controller,
      cardName: DIABLERIE_DISCIPLINE,
      cardId: diablerist,
      key: DIABLERIE_DISCIPLINE,
      params: { minion: diablerist },
    });
  }

  /** Conduct the automatic blood-hunt referendum on a diablerist (p. 35):
   *  not an action, so no terms and no calling-card vote; on a pass the
   *  diablerist is burned. */
  private pushBloodHunt(diablerist: MinionId): void {
    const hunted = getMinion(this.state, diablerist);
    // "Blood hunts cannot be called on the attached vampire" (Archon) —
    // the referendum is never pushed at all, rather than pushed and
    // ignored, so nobody is asked a question with no consequence.
    // docs/opposing-statics-design.md §2
    if (hunted.attached.some((p) => p.statics.noBloodHunt)) return;
    // "If you control a ready prince or justicar, blood hunts cannot be
    // called on Theo" (Theo Bell, G2) — read now, at the call.
    const titles = hunted.attached.flatMap((p) => p.statics.noBloodHuntWhileControllerHasReadyTitle ?? []);
    if (
      titles.length > 0 &&
      getSeat(this.state, hunted.controller).minions.some((m) => {
        const title = effectiveTitle(m);
        return m.kind === "vampire" && isReady(m) && title !== null && titles.includes(title);
      })
    ) {
      return;
    }
    const seat = hunted.controller;
    const actionId = this.freshId("bloodhunt-");
    this.state.frames.push({
      kind: "referendum",
      actionId,
      caller: seat, // sequencing starts with the diablerist's controller
      cardName: "",
      variant: "bloodHunt",
      bloodHuntTarget: diablerist,
      callingMinion: null,
      voteGrants: {},
      step: "polling", // no terms
      terms: {},
      votes: [],
      usedSources: [],
      cycle: newCycle(sequencingOrder(this.state, seat, [])),
      // "In the RESULTING blood hunt referendum…" (Cloak of Blood, Stealing
      // Years): the rider was seeded on the diablerist by the card that made
      // them one, and belongs to THIS referendum alone — so it moves onto the
      // frame and is cleared, never read off the minion again.
      // docs/torpor-prey-design.md §4
      ...(hunted.bloodHuntVoteRiders !== undefined
        ? { extraVotes: hunted.bloodHuntVoteRiders }
        : {}),
    });
    delete hunted.bloodHuntVoteRiders;
  }

  /** Returns true if a transition was made and settling should continue. */
  private settleTurn(tf: TurnFrame): boolean {
    // Pool can only change at frame boundaries in phase 2, so ousting and
    // game end are checked whenever the turn frame surfaces.
    if (this.processOusts()) return true;
    if (this.state.frames.length === 0) return false;

    // After the ousts, so a seat the action took out isn't paid as still
    // in. The turn frame is on top, so no action is underway. §9.4.3
    if (this.timeIsUp(tf)) {
      this.endOnTime();
      return true;
    }

    if (getSeat(this.state, tf.seat).ousted) {
      this.endTurn(tf);
      return true;
    }
    // The discard phase's last replacement draw has been answered.
    if (tf.endTurnWhenSurfaced) {
      delete tf.endTurnWhenSurfaced;
      this.endTurn(tf);
      return true;
    }

    // "The attached vampire cannot hunt; if they must hunt, they go to
    // torpor instead" (Pulled Fangs). A mandatory hunt comes before any
    // other action (p. 19), so this is asked whenever the turn frame
    // surfaces in the minion phase: at its start, and after each action
    // (a vampire can spend its last blood mid-phase). Only a vampire that
    // can act owes an action at all. Not a decision, so not an option.
    // docs/brujah-antitribu-design.md §9.3
    if (tf.phase === "minion") {
      const owing = getSeat(this.state, tf.seat).minions.find(
        (m) =>
          canAct(m) &&
          mustHunt(m) &&
          m.attached.some((p) => p.statics.torporIfMustHunt === true),
      );
      if (owing) {
        this.sendToTorpor(owing.id);
        return true;
      }
    }

    // The action before is entirely over: its queued combats, its blood hunt,
    // and the questions it raised were all above this frame. Closed for good
    // when nobody has anything (left) to use. docs/red-list-design.md §8
    if (tf.betweenActions && this.nextBetweenActionsSeat(tf) === null) {
      delete tf.betweenActions;
      return true;
    }

    if (tf.phase === "unlock") {
      if (!tf.unlockDone) {
        // "If you have met these conditions WHEN YOU WOULD START YOUR
        // UNLOCK PHASE, you successfully withdraw" (p. 38) — before the
        // unlock sweep, because a seat that has just left the game has no
        // cards to unlock and no contests to settle.
        this.resolveWithdrawal(tf.seat);
        if (getSeat(this.state, tf.seat).ousted) {
          this.processOusts();
          return true;
        }
        // "Do not replace until your next unlock phase" comes due FIRST:
        // "the cards are replaced BEFORE unlocking cards — other unlock
        // effects cannot be ordered before" [ANK 20200129, LSJ 20091208].
        // This used to run at the end of the sweep, which is the same
        // result in every case the pool could produce but the wrong order
        // the moment an unlock effect reads the hand.
        // docs/table-rule-events-design.md §1
        const seat = getSeat(this.state, tf.seat);
        // `delayedDrawsBy` is never longer than the count: each entry rode
        // in beside one increment and a cancel takes both (Learjet).
        const unlockDue = drawsDueFor(seat.id, seat.delayedDraws, seat.delayedDrawsBy);
        seat.delayedDraws = 0;
        seat.delayedDrawsBy = [];
        this.releaseReplacements(unlockDue);
        // "…take control of a ready Malkavian … UNTIL YOUR NEXT UNLOCK PHASE"
        // (Malkavian Dementia). BEFORE the unlock sweep, so the minion goes
        // home locked and unlocks in its own controller's phase rather than
        // being handed back rested (docs/borrowed-minions-design.md §2).
        this.returnBorrowedMinions(tf.seat, "borrowerUnlock");
        // "…until the end of your NEXT turn" (Ayelea): this is that next
        // turn, so from here the loan is an ordinary end-of-turn one and
        // the existing `endTurn` sweep gives the vampire back. No turn
        // counter is needed (docs/tremere-antitribu-design.md §9.3).
        for (const m of seat.minions) {
          if (m.controlRevertsTo !== undefined && m.controlRevertsAt === "borrowerNextTurnEnd") {
            delete m.controlRevertsAt;
          }
        }
        // "Unlock all of your cards" — then unlock-phase effects (p. 17).
        for (const m of seat.minions) {
          // "Does not unlock as normal": persistent (a card in play names
          // this minion), one-shot ("during their next unlock phase"), or
          // stun counters.
          //
          // The stun count is SNAPSHOT here, at the top of the sweep,
          // because the ruling burns "all stun counters they had at the
          // beginning of the turn" — and the unlock phase is a window
          // cards act in ("during any Methuselah's unlock phase",
          // Homunculus). A stun landing later in this phase must survive
          // to the next turn rather than being burned the moment it
          // arrives. docs/stun-design.md §2
          const stunCounters = m.counters?.["stun"] ?? 0;
          const suppressed =
            stunCounters > 0 ||
            m.skipNextUnlock === true ||
            unlockSuppressed(this.state, m.id);
          m.skipNextUnlock = false; // the one-shot form is spent either way
          // "…until YOUR next unlock phase" — this sweep IS that phase,
          // and it expires whether or not the minion actually unlocks.
          delete m.disciplineBoostUntilUnlock;
          // Unconditional: the ruling burns them "during that unlock
          // phase", whether or not the minion was locked to begin with.
          if (stunCounters > 0) this.addMinionCounters(m.id, "stun", -stunCounters);
          // "Burns 1 counter from this card instead of unlocking as
          // normal" (Touch of Oblivion): only when unlocking is what
          // would otherwise happen, so no counter is wasted on a minion
          // that is unlocked already or held down by something else.
          const paidFor = m.locked && !suppressed && this.spendUnlockSink(m);
          // "Every Nosferatu burns 1 ADDITIONAL blood to unlock during his
          // or her controller's unlock phase" (Whispers of the Nictuku) —
          // a price on the unlock itself, charged by a card that may sit in
          // ANY seat's play area. A vampire who cannot pay does not unlock;
          // an unlocked vampire is not unlocking and pays nothing.
          // docs/transfer-currency-design.md §4
          const surcharge =
            m.locked && !suppressed && !paidFor ? this.unlockSurchargeFor(m) : 0;
          if (m.locked && !suppressed && !paidFor && surcharge > m.blood) {
            // Cannot pay: it stays locked, and nothing is burned.
          } else if (m.locked && !suppressed && !paidFor) {
            if (surcharge > 0) {
              this.emit({ type: "BloodBurned", minion: m.id, amount: surcharge });
            }
            this.emit({ type: "MinionUnlocked", minion: m.id });
          }
          m.awake = false;
          m.bledThisTurn = false;
          m.calledPoliticalThisTurn = false;
          m.huntedThisPhase = false;
          m.usedHuntingGroundThisTurn = false;
          m.playedSinceUnlock = [];
          for (const p of m.attached) {
            p.unlockedAtTurnStart = !p.locked;
            if (p.locked) this.emit({ type: "PermanentUnlocked", cardId: p.card.id });
          }
        }
        // "Unlock all of your cards" includes permanents (p. 17). "If Club
        // Zombie is unlocked AT THE START OF YOUR TURN" asks about the card
        // before this sweep, so the answer is written down first
        // (docs/master-intercept-design.md §3).
        for (const p of seat.permanents) {
          p.unlockedAtTurnStart = !p.locked;
          if (p.locked) this.emit({ type: "PermanentUnlocked", cardId: p.card.id });
        }
        // "During X, do Y" is once per phase (p. 16), and an unlock phase
        // is a phase for every Methuselah ("during any Methuselah's
        // unlock phase", Homunculus) — reset every seat's latches.
        for (const s of this.state.seats) {
          for (const p of s.permanents) {
            p.usedThisPhase = false;
            p.phaseUses = 0; // the counted form (Carfax Abbey's second grant)
          }
          for (const m of s.minions) {
            for (const p of m.attached) {
              p.usedThisPhase = false;
              p.phaseUses = 0;
            }
          }
        }
        // Automatic unlock-phase card text (Double Deuce's regen).
        for (const m of seat.minions) {
          for (const p of [...m.attached]) {
            this.registry[p.card.name]?.onControllerUnlock?.(
              p,
              { seat: seat.id, minion: m.id },
              this,
            );
          }
        }
        for (const p of [...seat.permanents]) {
          this.registry[p.card.name]?.onControllerUnlock?.(
            p,
            { seat: seat.id, minion: null },
            this,
          );
        }
        // Grasp the Ghostly's pathos (hand play §12.10.4): on a card this
        // seat controls, wherever it sits, 1 counter a phase, and out of the
        // game when none are left.
        for (const { entry, owner } of this.activeEntries()) {
          if (!entry.statics.counterUpkeep || (entry.controller ?? owner.seat) !== seat.id) continue;
          if ((entry.counters ?? 0) > 0) this.emit({ type: "CountersChanged", cardId: entry.card.id, delta: -1 });
          if ((entry.counters ?? 0) <= 0) {
            this.emit({ type: "PermanentBurned", cardId: entry.card.id, name: entry.card.name, removed: true });
          }
        }
        // "During each (other) Methuselah's unlock phase, …" — every card in
        // play sees the unlocking seat (Constant Revolution, Smiling Jack).
        // ATTACHED cards too: this scanned only seat-level permanents until
        // 2026-08-31, which was invisible while every user was a location,
        // and wrong the moment one sat on a vampire (Fame).
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onAnyUnlock?.(entry, owner, seat.id, this);
        }
        tf.unlockDone = true;
        return true;
      }
      // Contests are settled in the unlock phase (p. 17-18), after the
      // cards have unlocked — "any cards or effects that require or allow
      // you to do something during your unlock phase take effect AFTER
      // you have unlocked your cards" (p. 17).
      if (!tf.contestsDone) {
        if (this.settleUnlockContests(tf)) return true;
        tf.contestsDone = true;
        return true;
      }
      const edgeNeeded = this.state.edge === tf.seat && !tf.edgeDone;
      const unlockAbilities =
        !tf.unlockAbilitiesDone &&
        this.unlockWindowOptions(tf.seat).length > 0;
      // What a counter on this Methuselah, or a card on one of their
      // minions, must do in this phase, once they are done with the rest of
      // it. docs/sabbat-clans-design.md §8
      const counters = this.unaskedSeatCounters(tf);
      const upkeeps = this.untakenUpkeeps(tf);
      // A withdrawal is ANNOUNCED in this phase (p. 38), so the phase must
      // not settle past it — the third reason the window stays open, and
      // it has to be named at all three sites that decide that (here,
      // `turnDecision`, and `applyTurnPass`).
      const mayWithdraw = !tf.unlockAbilitiesDone && this.canAnnounceWithdrawal(tf.seat);
      if (!edgeNeeded && !unlockAbilities && !mayWithdraw && counters.length + upkeeps.length > 0) {
        if (counters.length > 0) this.askSeatCounter(tf, counters[0]!);
        else this.takeUpkeep(tf, upkeeps[0]!.entry.card.id);
        return true;
      }
      if (
        !edgeNeeded &&
        !unlockAbilities &&
        !mayWithdraw &&
        this.nextUnlockAbilitySeat(tf) === null
      ) {
        tf.phase = "master";
        // 1 master phase action by default, or the 2 of Rumors of Gehenna,
        // minus the one out-of-turn master that a Methuselah can owe for
        // (p. 8, p. 18).
        const seat = getSeat(this.state, tf.seat);
        tf.masterActionsLeft = baseMasterActions(this.state, seat.id) - (seat.outOfTurnMasterUsed ? 1 : 0);
        seat.outOfTurnMasterUsed = false;
        tf.trifleGained = false;
        // Actions booked for THIS phase while it was somebody else's turn:
        // "at the start of their next master phase" (Wash), and an
        // out-of-turn trifle's gain, which is this phase's one trifle gain
        // (p. 9). docs/out-of-turn-cancels-design.md §5–§6
        tf.masterActionsLeft += seat.masterActionsNext ?? 0;
        delete seat.masterActionsNext;
        if (seat.trifleNextMaster) {
          tf.masterActionsLeft += 1;
          tf.trifleGained = true;
          delete seat.trifleNextMaster;
        }
        // "During each Methuselah's master phase, that Methuselah …"
        // (Brujah Debate) — every card in play sees the phase begin.
        //
        // `allEntries()`, not `seat.permanents`: this scanned only
        // seat-level cards, which is the same bug `onAnyUnlock` had before
        // Fame found it and `onBleedSuccess` had after that. Every crypt
        // ability and every retainer is ATTACHED, so the hook did not
        // exist for them (docs/retainer-upkeep-design.md §1).
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onMasterPhase?.(entry, owner, tf.seat, this);
        }
        return true;
      }
      return false; // the Edge/ability holder decides
    }
    return false; // master/minion/influence/discard all need decisions
  }

  /** The next other seat (clockwise from the turn's seat) with pending
   *  "during any Methuselah's unlock phase" abilities (Homunculus). */
  private nextUnlockAbilitySeat(tf: TurnFrame): SeatId | null {
    for (const seatId of sequencingOrder(this.state, tf.seat, [])) {
      if (seatId === tf.seat) continue;
      if (tf.unlockOthersDone.includes(seatId)) continue;
      if (this.unlockWindowOptions(seatId).length > 0) return seatId;
    }
    return null;
  }

  /** The next seat, clockwise from the turn's, that can use a card in play
   *  between two actions and hasn't passed. The turn's own seat isn't asked:
   *  its minion phase offers the same card. */
  private nextBetweenActionsSeat(tf: TurnFrame): SeatId | null {
    for (const seatId of sequencingOrder(this.state, tf.seat, [])) {
      if (seatId === tf.seat || tf.betweenActions?.includes(seatId)) continue;
      if (this.abilityOptionsFor(seatId, "turn.betweenActions").length > 0) return seatId;
    }
    return null;
  }

  /** The standing seats with no pool — the ones about to be ousted. */
  private oustVictims(): SeatId[] {
    return this.state.seats.filter((s) => !s.ousted && s.pool <= 0).map((s) => s.id);
  }

  private processOusts(): boolean {
    let changed = false;
    const victims = this.oustVictims();
    if (victims.length > 0) {
      changed = true;
      // "Only usable when you are BEING ousted" / "give pool to a
      // Methuselah with no pool to keep them in the game" (Life Boon) —
      // the window between running out of pool and leaving the game. It
      // opens only when some seat can play into it (the OustFrame
      // deviation); its resolution performs the oust, so it cannot reopen.
      const order = sequencingOrder(this.state, this.turnSeat(), []).filter(
        (s) => this.handlerOptions(s, "oust").length > 0,
      );
      if (order.length > 0) {
        this.state.frames.push({ kind: "oust", cycle: newCycle(order) });
        return true;
      }
      this.oustBatch(victims);
    }
    const standing = standingSeats(this.state);
    if (standing.length <= 1 && this.state.frames.length > 0) {
      const winner = standing[0]?.id ?? null;
      if (winner !== null) {
        // "…and for being the last Methuselah in the game" (p. 44).
        this.gainVictoryPoint(winner);
      }
      this.endGame(winner);
      changed = true;
    }
    return changed;
  }

  /**
   * Oust every seat in `victims` AT THE SAME TIME (p. 46): "Every
   * Methuselah whose prey is ousted (even if they are themselves ousted)
   * gain 1 victory point, but only those Methuselahs that survive the
   * action will gain pool for their prey being ousted."
   *
   * This used to oust one seat at a time, re-reading the ring after each.
   * Two seats out at once then scored wrongly both ways round: a predator
   * at 0 pool processed SECOND had already been paid 6 pool for the first
   * and survived, and a predator processed FIRST was gone when its prey
   * went, so the point passed to the next seat round. Every predator is
   * now read before anybody leaves. docs/victory-points-design.md §5
   */
  private oustBatch(victims: SeatId[]): void {
    const predators = victims.map((v) => predatorOf(this.state, v));
    this.beingOusted = [...victims];
    // "After your prey is ousted, burn this card and gain 3 pool" (War
    // of Ages) — fired BEFORE the event for the same reason the predator
    // is read before it: the oust rewrites adjacency, and this is the
    // last moment "your prey" still names this seat.
    for (const v of victims) {
      for (const { entry, owner } of this.activeEntries()) {
        this.registry[entry.card.name]?.onSeatOusted?.(entry, owner, v, this);
      }
    }
    // "The amount of pool the next predator will earn for ousting his or her
    // prey (instead of the usual 6 pool)" (Political Flux): one predator, and
    // the first in turn order if two are paid at once.
    // docs/laibon-design.md §5 question 11
    const paid = predators.filter((p, i) => p !== victims[i] && !victims.includes(p));
    const next = this.state.nextOustPool;
    const fluxed = next === undefined ? undefined : sequencingOrder(this.state, this.turnSeat(), []).find((s) => paid.includes(s));
    for (const v of victims) this.emit({ type: "Ousted", seat: v });
    victims.forEach((v, i) => {
      const predator = predators[i]!;
      if (predator === v) return;
      // "You receive 1 victory point when your prey is ousted" (p. 44) —
      // even a predator going out in the same oust (p. 46).
      this.gainVictoryPoint(predator);
      // …and the 6 pool only to a predator who survives it (p. 37).
      if (victims.includes(predator)) return;
      this.emit({ type: "PoolGained", seat: predator, amount: predator === fluxed ? next! : OUST_POOL });
      // Earned, so it's used up, even if The Rising sends the pool to the
      // blood bank.
      if (predator === fluxed) this.emit({ type: "NextOustPoolSet", amount: null });
    });
    this.beingOusted = [];
    // Fewer Methuselahs in the game (Strained Vitae Supply).
    this.burnCountedOutCards();
  }

  /** The game is over: "at the end of the game" cards answer (Gambit
   *  Accepted), then it ends — whichever way it ended. */
  private endGame(winner: SeatId | null): void {
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onGameEnd?.(entry, owner, this);
    }
    // Under tournament scoring the winner is the game win (VEKN 3.7.1),
    // however the game ended: the last seat standing with fewer than 2 VP,
    // or tied, has none. Read after the cards above, which can move VPs.
    if (this.state.tournament) winner = gameWinner(this.state.seats);
    this.emit({ type: "GameEnded", winner });
    this.state.frames.length = 0;
  }

  private endTurn(tf: TurnFrame): void {
    // Time was called this turn: its last phase is over, and the next turn
    // never begins (VEKN 3.1.1). §9.4.3
    if (this.state.timeCalled) {
      this.endOnTime();
      return;
    }
    // "Cannot act this turn" (recruited allies, p. 22) expires now.
    for (const seat of this.state.seats) {
      for (const m of seat.minions) m.cannotActThisTurn = false;
    }
    // "Any minion who successfully performs an equip action UNLOCKS AT THE
    // END OF THE TURN" (NRA PAC). The flag is on the minion, so the promise
    // is kept whether or not the card is still in play [LSJ 20080619].
    for (const seat of this.state.seats) {
      for (const m of seat.minions) {
        if (m.unlocksAtEndOfTurn !== true) continue;
        m.unlocksAtEndOfTurn = false;
        if (m.locked && !unlockSuppressed(this.state, m.id)) {
          this.emit({ type: "MinionUnlocked", minion: m.id });
        }
      }
    }
    // "…take control of them until the END OF YOUR TURN" (Puppet Master
    // superior, The Art of Love). Reverting is the same op in the other
    // direction, so everything on the minion goes home with it (p. 16).
    // The loans that run a whole turn longer are returned in the unlock phase
    // instead (docs/borrowed-minions-design.md §2), which is why this names its
    // moment rather than sweeping every loan it can see.
    this.returnBorrowedMinions(null, "endOfTurn");
    // "Burn this card at the end of this turn" (Enrage inferior, Bloodlust).
    // The ids are collected first: burning edits the lists being walked.
    const expiring = this.allEntries()
      .filter(({ entry }) => entry.statics.burnAtEndOfTurn)
      .map(({ entry }) => entry.card.id);
    for (const id of expiring) {
      if (this.findEntry(id)) this.burnPermanent(id);
    }
    // "Since your last turn means between the END of your last turn and
    // now" [LSJ 20020429] (Lextalionis).
    getSeat(this.state, tf.seat).lastTurnEnded = tf.turnNumber;
    const next = preyOf(this.state, tf.seat);
    const turnNumber = tf.turnNumber + 1;
    if (this.state.maxTurns !== null && turnNumber > this.state.maxTurns) {
      // Engine safeguard, not a game rule: stop with no winner.
      this.endGame(null);
      return;
    }
    // Pulse of the Canaille's look ends with this frame: the cards drawn
    // while the hands were open were seen too.
    if (tf.handsOpenTo !== undefined) this.recordOpenHands(tf.handsOpenTo);
    this.emit({ type: "TurnBegan", seat: next, turnNumber });
    // The old frame holds these, and it's about to go. They're drawn below,
    // after the hand size that ends with the turn.
    this.holdAsDue(tf.drawAfterTurn, tf.drawAfterTurnBy);
    // Not simply the top frame: a borrowed vampire going home, or a card
    // burning, can have raised a question above it (a discard down to a
    // smaller hand size), and that is still asked.
    this.state.frames[this.state.frames.lastIndexOf(tf)] = {
      kind: "turn",
      seat: next,
      phase: "unlock",
      turnNumber,
      unlockDone: false,
      edgeDone: false,
      unlockAbilitiesDone: false,
      unlockOthersDone: [],
      transfersLeft: 0,
      masterActionsLeft: 0,
      trifleGained: false,
    };
    // "+2 hand size UNTIL THE END OF THE TURN" has just lapsed with the
    // old frame: p. 7 sheds the excess now. AFTER the replacement, so
    // `handSizeOf` already excludes the bonus — and after the discard
    // phase, which is the ordering p. 50 spells out for Dreams of the
    // Sphinx. docs/temporary-hand-size-design.md §3
    this.expireHandSizeBonus(tf.handSizeBonus);
    // "Do not replace until AFTER THE CURRENT TURN" (Sonar) — a reaction is
    // played on somebody else's turn, so the wait is that turn ending, which
    // is here, and not the reacting seat's own discard phase (which is what
    // `delayedDrawsDiscard` waits for and would be a whole round later).
    // docs/conditional-reactions-design.md §3
    //
    // "After" the turn, so it waits for the discard just asked (owner,
    // 2026-12-24). docs/held-hand-size-design.md §6
    this.drawDueReplacements();
    // "Unlock this vampire AT THE END OF THE TURN" (Zephyr basic). A total
    // read: the vampire can have been burned since the card was played.
    // docs/reading-the-outcome-design.md §4
    for (const id of tf.unlockAfterTurn ?? []) {
      const m = findMinion(this.state, id);
      if (m?.locked) this.emit({ type: "MinionUnlocked", minion: id });
    }
    tf.unlockAfterTurn = [];
  }

  private settleCombat(cf: CombatFrame): boolean {
    // "If one or both of the combatants are no longer ready … then the
    // round and the combat end immediately. This is true AT ANY POINT
    // DURING COMBAT, not just during strike resolution" (p. 30). Damage
    // resolution has its own exit, below, which also runs a first strike's
    // second half; every other step had none, so an ally burning its last
    // life for a press before range (Underbridge Stray) left a combat with
    // one combatant. End of Round still occurs (p. 32).
    // docs/auctions-design.md §5
    //
    // A combatant that SHOULD go to torpor is asked about first, before
    // either exit runs: "if a vampire is wounded, they go to torpor after
    // all the damage is handled" (p. 32), so in damage resolution the step
    // waits for the queue to empty — and so comes before a first strike's
    // second half and before the press step. docs/commons-design.md §4.1
    //
    // A Wooden Stake's victim is sent at that same moment, first, so the
    // step can be played into for them too.
    const damageLeft = (): boolean => cf.pendingDamage.length > 0 || cf.strikeBatch !== undefined;
    if (cf.stakeVictims?.length && !damageLeft() && this.sendStakedToTorpor(cf)) {
      return true;
    }
    // "…burn this weapon after strike resolution" (Poker): before the
    // additional strikes it could otherwise make. It can have left play.
    if (cf.weaponsToBurn?.length && !damageLeft()) {
      const burned = cf.weaponsToBurn;
      delete cf.weaponsToBurn;
      for (const card of burned) if (this.findEntry(card)) this.burnPermanent(card);
      return true;
    }
    // "…and, after strike resolution, turn this weapon face down" (Kerrie):
    // the same moment, on whichever minion has it by then.
    if (cf.weaponsToTurnDown?.length && !damageLeft()) {
      const down = cf.weaponsToTurnDown;
      delete cf.weaponsToTurnDown;
      for (const cardId of down) {
        const on = this.allEntries().find((e) => e.entry.card.id === cardId);
        if (!on || on.owner.minion === null) continue;
        this.emit({ type: "CardTurnedDown", cardId, name: on.entry.card.name, minion: on.owner.minion });
      }
      return true;
    }
    if (
      cf.step !== "goingToTorpor" &&
      cf.step !== "endOfRound" &&
      !(cf.step === "damageResolution" && damageLeft()) &&
      this.openGoingToTorpor(cf)
    ) {
      return true;
    }
    if (
      cf.step !== "damageResolution" &&
      cf.step !== "endOfRound" &&
      cf.step !== "goingToTorpor" &&
      (!this.combatantReady(cf.acting) || !this.combatantReady(cf.opposing))
    ) {
      cf.endedPrematurely = true;
      cf.step = "endOfRound";
      cf.cycle = newCycle(this.combatOrder(cf));
      return true;
    }
    switch (cf.step) {
      case "beforeRange":
        if (cycleQuiescent(cf.cycle)) {
          // "Once the range is set, no other effect can be used to reset
          // the range that round, but other pre-range effects can be
          // played afterwards. Skip the Determine Range step for that
          // round" [RTR 19970630] [ANK 20180720]. Before Range ran to
          // quiet; the step a maneuver would reopen is skipped, as the
          // range step's own end does (`applyCombatPass`). No step is
          // added, so `combatDecision` and `applyCombatPass` are
          // unchanged. Hand play §14.17.5.
          if (rangeAlreadySet(cf)) {
            this.emit({ type: "RangeSet", range: cf.range });
            cf.step = "beforeStrikes";
            cf.cycle = newCycle(this.combatOrder(cf));
            return true;
          }
          cf.step = "range";
          cf.awaiting = "acting";
          cf.declines = 0;
          return true;
        }
        return false;
      case "beforeStrikes":
        if (cycleQuiescent(cf.cycle)) {
          // "Neither combatant can strike this round" (One With the Land):
          // both strikes are fixed to a no-op (0 damage), so the round
          // resolves without any strike being chosen.
          if (cf.suppressStrikesRound === cf.round) {
            cf.strikes = { acting: { ...NO_STRIKE }, opposing: { ...NO_STRIKE } };
          }
          // "…the acting minion cannot strike" this round (Fast Reaction):
          // the same no-op, on ONE side. Not asked for a strike, so it
          // cannot use a strike's maneuver either [LSJ 20001126].
          const sb = cf.strikeBarred;
          if (sb && sb.round === cf.round) {
            const side = cf.acting === sb.minion ? "acting" : cf.opposing === sb.minion ? "opposing" : null;
            if (side) cf.strikes[side] = { ...NO_STRIKE };
          }
          // A strike card's strike, chosen for its maneuver, goes with a
          // strike that can't be made, and under Immortal Grapple unless
          // it's a hand strike: the rule below, for a card.
          for (const side of ["acting", "opposing"] as const) {
            const held = cf.heldStrike?.[side];
            if (!held) continue;
            if (cf.strikes[side] !== null) releaseHeldStrike(cf, side);
            else if (cf.handStrikesOnly && !isHandStrike(held) && !strikeForced(cf, side)) {
              releaseHeldStrike(cf, side);
              cf.strikes[side] = { ...NO_STRIKE };
            }
          }
          // "If a minion is committed to a strike other than a hand strike
          // (e.g. used a maneuver from a gun), then he gets no strike"
          // [TOM 19951217], under Immortal Grapple: the same no-op. The
          // commitment is for this strike only (p. 30), so it's spent here
          // and an additional strike is chosen freely. A forced hand strike
          // (Haymaker) is one the minion can make.
          // docs/brujah-camarilla-design.md §13.8
          //
          // The same when the minion can't use the weapon any more: Frenzy
          // played after Sniper Rifle set the range, which stays set
          // [TOM 19960326]. docs/anarchs-design.md §8.7
          for (const side of ["acting", "opposing"] as const) {
            const weapon = cf.committedStrike[side];
            const unusable = weaponUseBarred(this.state, cf, side);
            if (!(cf.handStrikesOnly || unusable) || weapon === null || strikeForced(cf, side)) continue;
            const entry = this.findEntry(weapon);
            if (!entry) continue;
            if (!unusable && this.registry[entry.card.name]?.weaponStrike?.handStrike) continue;
            cf.strikes[side] = { ...NO_STRIKE };
            cf.committedStrike[side] = null;
          }
          cf.step = "chooseStrike";
          return true;
        }
        return false;
      case "chooseStrike":
        noteStrikeGifts(cf);
        if (this.allStrikersChosen(cf)) {
          // STRIKES DECLARED, NOT YET RESOLVED (p. 30). A card that says
          // "before resolution" is played here and nowhere else
          // ([RTR 19990105]); when nobody has one, the step is skipped
          // entirely and resolution follows declaration as it always did.
          if (this.openBeforeResolution(cf)) return true;
          if (this.askAsStrikesResolve(cf)) return true;
          this.resolveStrikes(cf);
          return true;
        }
        return false;
      case "beforeResolution":
        if (cycleQuiescent(cf.cycle)) {
          if (this.askAsStrikesResolve(cf)) return true;
          this.resolveStrikes(cf);
          return true;
        }
        return false;
      case "goingToTorpor":
        if (cycleQuiescent(cf.cycle)) {
          // Back where the combat was. A vampire nobody answered is still
          // going, so the exits above and below end the combat (p. 30) and
          // the Minor Boon window or the arrival follows it.
          const back = cf.torporReturn ?? { step: "damageResolution" as const, order: cf.cycle.order };
          delete cf.torporReturn;
          cf.step = back.step;
          cf.cycle = newCycle(back.order);
          return true;
        }
        return false;
      case "damageResolution":
        // Clear anything at the head that needs no decision before the
        // window is computed, so it never opens on an item nobody can
        // answer (docs/round-recurring-combat-design.md §5).
        if (this.drainAutoPrevented(cf)) return true;
        if (cf.pendingDamage.length === 0 && this.settleStrikeBatch(cf)) return true;
        if (cf.pendingDamage.length === 0 && cf.endsAfterStrikes) {
          // "Combat ends immediately after this strike resolves" (Autonomic
          // Mastery): before an opposing strike that hasn't resolved, any
          // additional strikes, and the press step, whatever has been
          // pressed. The End of Round step still occurs (p. 32).
          delete cf.endsAfterStrikes;
          delete cf.strengthAfterStep;
          cf.pendingSecondStrike = null;
          cf.endedPrematurely = true;
          cf.step = "endOfRound";
          cf.cycle = newCycle(this.combatOrder(cf));
          return true;
        }
        if (cf.pendingDamage.length === 0 && cf.pendingSecondStrike) {
          // THE SECOND HALF OF A FIRST-STRIKE ROUND. The first strike has
          // finished resolving, damage and all, which is the first moment
          // the engine can answer p. 33's question: *"if the opposing
          // minion is burned or sent to torpor, their strike will not be
          // resolved at all."*
          const second = cf.pendingSecondStrike;
          const striker = second === "acting" ? cf.acting : cf.opposing;
          if (this.combatantReady(striker)) {
            // CLEARED AFTER, not before: `resolveStrikes` reads this
            // field to know whose strike the second phase is.
            if (this.askAsStrikesResolve(cf, "second")) return true;
            this.resolveStrikes(cf, "second");
          }
          cf.pendingSecondStrike = null;
          // Not ready → the strike is simply lost, and the checks below
          // end the round exactly as they would for any combatant who is
          // no longer ready (p. 30).
          return true;
        }
        if (cf.pendingDamage.length === 0) {
          // The strike resolution step is over, both halves of a first-strike
          // pair included: Bonecraft's strength loss starts here.
          delete cf.strengthAfterStep;
          // A burned combatant (ally) no longer exists — "no longer
          // ready" covers it (p. 30).
          const actingReady = this.combatantReady(cf.acting);
          const opposingReady = this.combatantReady(cf.opposing);
          if (actingReady && opposingReady) {
            this.giveOwnAdditionalStrike(cf, "acting");
            this.giveOwnAdditionalStrike(cf, "opposing");
          }
          if (!actingReady || !opposingReady) {
            // "The round and the combat end immediately" (p. 30) — but the
            // End of Round step still occurs (p. 32).
            cf.endedPrematurely = true;
            cf.step = "endOfRound";
            cf.cycle = newCycle(this.combatOrder(cf));
          } else if (cf.additionalStrikes.acting > 0 || cf.additionalStrikes.opposing > 0) {
            // Additional strikes remain → an extra strike sub-round at the
            // same range, only for minions with additional strikes (p. 32).
            cf.strikeRound = "additional";
            cf.strikes = { acting: null, opposing: null };
            // Only a forced strike (Haymaker) leaves one held this long, and
            // "for additional strikes, any strike can be chosen" (p. 30).
            releaseHeldStrike(cf, "acting");
            releaseHeldStrike(cf, "opposing");
            // …"even if a maneuver of a strike card or a weapon has been
            // used" (p. 30): the commitment was the initial strike's, unless
            // the additional strike is the gun's own (AK-47).
            // docs/lasombra-design.md §8.6
            for (const side of ["acting", "opposing"] as const) {
              if (!cf.committedAdditional?.[side]) cf.committedStrike[side] = null;
            }
            delete cf.committedAdditional;
            cf.step = "chooseStrike";
          } else {
            // "If either minion inflicts MORE DAMAGE than the other this
            // round, that minion gets an optional press this round"
            // (Haymaker). Settled here, leaving damage resolution, which
            // is the first moment both totals are final — and `damage
            // TakenThisRound` is damage TAKEN, so each side's output is
            // the other side's entry.
            if (cf.pressToBiggerHitter) {
              cf.pressToBiggerHitter = false;
              const byActing = cf.damageTakenThisRound.opposing;
              const byOpposing = cf.damageTakenThisRound.acting;
              if (byActing !== byOpposing) {
                cf.presses[byActing > byOpposing ? "acting" : "opposing"] += 1;
              }
            }
            cf.step = "press";
            cf.awaiting = "acting";
            cf.declines = 0;
            this.enterPressStep(cf);
          }
          return true;
        }
        return false;
      case "endOfRound":
        if (cycleQuiescent(cf.cycle)) {
          // "If three rounds of combat pass with no cards played, combat
          // ends" (Undead Persistence). Counted only while a vampire is
          // persisting; a card played by a combatant's controller resets it
          // (owner ruling 2026-12-01, the Trap rule). docs/commons-design.md §4.2
          if ((cf.persisting ?? []).length > 0) {
            cf.quietRounds = cf.cardPlayedThisRound ? 0 : (cf.quietRounds ?? 0) + 1;
            if (cf.quietRounds >= 3) cf.willContinue = false;
          }
          cf.cardPlayedThisRound = false;
          if (cf.willContinue && !cf.endedPrematurely) {
            cf.round += 1;
            // "…that round is at close range (SKIP the determine range
            // step)" (Immortal Grapple superior). The boundary already
            // forces close range; the flag becomes the round's
            // range-set mark, which skips the step a maneuver would
            // otherwise reopen. The round still opens at Before Range:
            // its own ruling says "other pre-range effects can be played
            // afterwards" [RTR 19970630] [ANK 20180720], and "that effect
            // has priority" over another set-the-range [PIB 20120214].
            // docs/round-end-design.md §2, hand play §14.17.5.
            cf.step = "beforeRange";
            cf.rangeSetThisRound = cf.skipRangeNextRound === true;
            cf.skipRangeNextRound = false;
            cf.range = "close";
            cf.strikes = { acting: null, opposing: null };
            cf.strikeRound = "normal";
            cf.additionalStrikes = { acting: 0, opposing: 0 };
            cf.usedLimitedAddl = { acting: false, opposing: false };
            cf.presses = { acting: 0, opposing: 0 }; // per-round credits
            delete cf.frenzyPresses;
            cf.pressesContinueOnlyRound = { acting: 0, opposing: 0 };
            cf.usedThisRound = []; // "each round" abilities recharge
            cf.playedThisRound = []; // "one X each round" resets
            cf.handStrikesAggravated = { acting: false, opposing: false };
            delete cf.damageReturned; // "each strike resolution THIS ROUND"
            // "…for the remainder of THIS ROUND" (Skin of Night).
            cf.aggravatedAsNormalRound = [];
            // "…may not be dodged THIS ROUND" (Sanguinary Wind), and "instead
            // the opposing minion chooses first" (Rapid Thought superior) —
            // both round-scoped (docs/round-sequencing-design.md §2, §3).
            cf.strikesUndodgeableRound = { acting: false, opposing: false };
            cf.opposingChoosesFirst = false;
            // "…IF ANOTHER ROUND of combat starts, you get +2 hand size for
            // the remainder of combat" (Relentless Pursuit superior). Another
            // round is starting right here, which is the whole condition. §4
            for (const owed of cf.handSizeOnNextRound ?? []) {
              this.addHandSizeBonus({
                seat: owed.seat,
                amount: owed.amount,
                scope: "combat",
                cardName: "Relentless Pursuit",
                cardId: `rp-${cf.round}`,
              });
            }
            cf.handSizeOnNextRound = [];
            // "…that minion's INITIAL STRIKE THIS ROUND gets first
            // strike" (Haymaker) — a round-scoped grant, and the
            // half-finished round it belongs to is over either way.
            cf.firstStrikeRound = {
              // "If ANOTHER ROUND occurs, this minion gets first strike
              // on their initial strike that round" (Forearm Block) —
              // promoted AFTER the clear, which is the whole reason it is
              // a second field and not the same one.
              acting: cf.firstStrikeNextRound?.acting ?? false,
              opposing: cf.firstStrikeNextRound?.opposing ?? false,
            };
            cf.firstStrikeNextRound = { acting: false, opposing: false };
            cf.pendingSecondStrike = null;
            cf.preventHandStrike = { acting: 0, opposing: 0 };
            cf.forcedHandStrike = { acting: null, opposing: null };
            cf.pressToBiggerHitter = false;
            // "…cannot be used THIS ROUND (by either combatant)"
            // (Immortal Grapple) and the aim rider that rides one strike.
            cf.handStrikesOnly = false;
            cf.aimRiders = { acting: [], opposing: [] };
            cf.aimStrikeBonus = { acting: 0, opposing: 0 };
            cf.aimsThisStrike = [];
            // "…cannot use any additional strikes or presses THIS ROUND"
            // (Target Head). `moveDisciplines` is deliberately NOT here:
            // Target Leg says "this ACTION".
            cf.noAdditionalStrikes = { acting: false, opposing: false };
            cf.bloodLostThisRound = { acting: 0, opposing: 0 };
            // "THIS ROUND, this vampire can strike…" (Hunger of Marduk) —
            // a round-scoped grant is gone; a once-per-combat one is not.
            if (cf.grantedStrikes) {
              cf.grantedStrikes.acting = cf.grantedStrikes.acting.filter((g) => !g.roundOnly);
              cf.grantedStrikes.opposing = cf.grantedStrikes.opposing.filter(
                (g) => !g.roundOnly,
              );
            }
            // "…strikes with weapons inflict no damage THIS ROUND".
            cf.weaponDamageNullified = { acting: false, opposing: false };
            // "…this round" (Rolling with the Punches superior).
            cf.preventAllFrom = { acting: false, opposing: false };
            delete cf.preventAllFromBy;
            // "…can prevent 1 damage LATER THIS ROUND" (Unflinching
            // Persistence superior, Obedient Flesh, Bear's Skin basic).
            cf.preventCreditsRound = { acting: [], opposing: [] };
            // "This round, this vampire gets +1 strength" (Obedient Flesh)
            // — unlike strengthBonus, which lasts the whole combat.
            cf.strengthBonusRound = { acting: 0, opposing: 0 };
            // "THIS ROUND, 1 optional maneuver, only to get to close
            // range" (Angel's Gift) — unspent, it is gone.
            cf.closeManeuvers = { acting: 0, opposing: 0 };
            // "…an optional maneuver during the FIRST ROUND" (Alacrity), a
            // maneuver an ally's lock gave this round (Survivalist).
            cf.roundManeuvers = { acting: 0, opposing: 0 };
            // "…can prevent N damage EACH ROUND" is a rate, so what
            // refreshes is the spend, not the grant.
            cf.preventPerRoundUsed = { acting: 0, opposing: 0 };
            // Flesh of Marble asks "in a given round", so the tally of
            // what has landed starts over. Ecstatic Agony asks about "the
            // previous round", which is the one that just ended.
            cf.damageTakenLastRound = cf.damageTakenThisRound;
            cf.damageTakenThisRound = { acting: 0, opposing: 0 };
            // "In THIS ROUND, that vampire cannot …" (Frenzy).
            delete cf.roundFrenzies;
            // Strike commitment is per round; the weapon-maneuver limit
            // and strength overrides last the whole combat.
            cf.committedStrike = { acting: null, opposing: null };
            delete cf.committedAdditional;
            delete cf.heldStrike;
            cf.willContinue = false;
            cf.cycle = newCycle(this.combatOrder(cf));
            // "…before range is determined EACH ROUND this combat"
            // (Weather Control) — the new round has just reached that
            // point. The round it was played in was handled at play time.
            for (const r of cf.roundDamage) {
              if (r.when === "beforeRange") this.inflictRoundDamage(cf, r);
            }
            // "You may SET THE RANGE for the next round" (Target Head) —
            // asked here, the first moment there is known to be a next
            // round. The frame goes on top of the stack, so it is answered
            // before this round's Before Range window opens; answering it
            // sets the range and the mark, and Before Range still runs
            // [RTR 19970630] [ANK 20180720].
            //
            // Not offered when another effect is already setting this
            // round's range [PIB 20120214]: "that effect has priority",
            // and Immortal Grapple superior's mark, set just above, is one.
            const pending = cf.pendingSetRange ?? [];
            cf.pendingSetRange = [];
            if (!rangeAlreadySet(cf)) {
              for (const p of pending) {
                this.raiseChoice({
                  seat: p.seat,
                  cardName: p.cardName,
                  cardId: p.cardId,
                  key: AIM_SET_RANGE,
                  optional: true,
                });
              }
            }
          } else {
            // The combat is complete, and nothing has followed it yet. A
            // card in play may ask its question here (Akram: "after
            // completing combat … begin another combat"), before every
            // after-combat effect, because a new combat makes some of them
            // lost [LSJ 19980109]. Asked once, with the frame still on the
            // stack; `settle` comes back here when it's answered.
            // docs/brujah-camarilla-design.md §14.2
            if (!cf.endingAsked) {
              cf.endingAsked = true;
              for (const { entry, owner } of this.activeEntries()) {
                this.registry[entry.card.name]?.onCombatEnding?.(entry, owner, cf, this);
              }
              if (this.top() !== cf) return true;
            }
            // "Burn this card at the END OF COMBAT" (Blood Brother
            // Ambush) — an ally that exists only for one fight. Before
            // the event, so the combatant list is still intact.
            this.burnOneFightAllies(cf);
            // "…that vampire gets -1 capacity at the end of combat" (Violet
            // Tremain), which a Psyche! doesn't take back [LSJ 20090215]:
            // it lands before the rematch. In torpor or not; a vampire that
            // burned has none to lose, and one at capacity 1 keeps it
            // [RTR 19990712]. `drainOverCapacity` then burns the excess.
            for (const id of cf.capacityLossAtEnd ?? []) {
              const v = findMinion(this.state, id);
              if (v && capacityOf(v) > 1) this.emit({ type: "CapacityReduced", minion: id, amount: 1 });
            }
            delete cf.capacityLossAtEnd;
            // "Effects that end combat and then do something else after
            // combat (include continuing the action as if unblocked) will be
            // lost, except for unlock effects" (Psyche! [LSJ 19980109]
            // [RTR 20020501]). One list with Fast Reaction's,
            // `LOST_TO_NEW_COMBAT`: the riders of a "Strike: combat ends"
            // card go, and Trap's burn, Morbidity's return and a rush's own
            // outcome stay, because none is the effect that ended the
            // combat. Hand play §14.17.3, question 6.
            if (cf.rematch) dropLostToNewCombat(cf);
            this.emit({ type: "CombatEnded", rounds: cf.round });
            // Still owed until they're drawn below, so the hand size counts
            // them after the frame that held them is gone.
            this.holdAsDue(cf.drawAfterCombat, cf.drawAfterCombatBy);
            this.pop();
            // "…out of play until the END OF THE ACTION" (Kerrie), in a
            // combat queued for after its action (Hedonism): that end has
            // passed, so the card comes back with the combat's.
            if (!this.action()) this.turnCardsUp();
            // AFTER the pop, not before: a hook here may raise a choice
            // frame, and the combat's own pop() would eat it and leave the
            // combat frame in place — an infinite end-combat loop. The
            // combatants are read off the captured frame object, which
            // outlives its place on the stack (Monster).
            // A BLOCK combat may open "after a combat between a blocking
            // minion and the acting minion" (Fast Reaction); its riders
            // wait for that window, which can make some of them lost.
            if (!this.openAfterBlockCombat(cf)) this.applyAfterCombatRiders(cf);
            this.notifyCombatEnded(cf);
            // "…inflict N unpreventable environmental damage on the acting
            // vampire AFTER THE COMBAT ENDS" (FBI Special Affairs
            // Division) — drained at the engine's ONE CombatEnded site,
            // with a total read: the target can be gone by now.
            for (const d of cf.damageAfterCombat ?? []) {
              this.applyEnvironmentalDamage(d.minion, d.amount, false);
            }
            cf.damageAfterCombat = [];
            // "THIS COMBAT, you get +1 hand size" lapsed with the pop —
            // and this is the engine's single CombatEnded site, which is
            // what makes the derived model safe (§3).
            this.expireHandSizeBonus(cf.handSizeBonus);
            // "Do not replace until after combat" — flushed at the
            // engine's ONE CombatEnded site, which is what makes this
            // safe: combat ends four different ways and a deferral
            // flushed at three of them is a card that never comes back.
            // It waits for the discard just asked, because the bonus ends
            // with the combat and this comes after it (owner, 2026-12-24).
            // docs/held-hand-size-design.md §6
            this.drawDueReplacements();
            // Psyche!'s queued combat — LAST, so "cards that are only
            // replaced after combat are replaced before the new combat"
            // [LSJ 20001122] (the flush above). Both must still be ready:
            // a minion burned or sent to torpor in between does not fight.
            // The new combat is still part of the current action
            // [LSJ 20021213], so it goes on the stack above the action.
            // "This vampire is sent into torpor after combat" (Undead
            // Persistence). The deferral ends with this combat; it does not
            // carry into a rematch, so a persisting vampire in one fights it
            // already going to torpor [LSJ 20030214].
            const persisting = (cf.persisting ?? []).filter(
              (id) => findMinion(this.state, id)?.torporDeferred,
            );
            for (const id of persisting) delete getMinion(this.state, id).torporDeferred;
            let rematched: MinionId[] = [];
            if (cf.rematch) {
              const a = findMinion(this.state, cf.acting);
              const o = findMinion(this.state, cf.opposing);
              if (a && o && isReady(a) && isReady(o)) {
                this.pushCombat(a.id, a.controller, o.id, o.controller, null, cf.fromBlock);
                rematched = [a.id, o.id];
                // The discard and the replacements belong to the combat that
                // ended, so what they ask comes before the new one.
                this.askReplacementsFirst();
              }
            }
            for (const id of persisting) this.vampireToTorpor(id);
            // "Combat ends. This vampire is locked and sent to torpor"
            // (Rötschreck) — through the one torpor door, so a Minor Boon
            // can still keep it out (owner ruling 2026-12-01). Lost if a
            // rematch started with it: "effects that end combat and then do
            // something else after combat … will be lost" [RTR 20020501].
            // The card stays either way. docs/commons-design.md §4.1
            const r = cf.rotschreck ? findMinion(this.state, cf.rotschreck) : null;
            if (r && !rematched.includes(r.id) && isReady(r)) {
              if (!r.locked) this.emit({ type: "MinionLocked", minion: r.id });
              this.vampireToTorpor(r.id);
            }
          }
          return true;
        }
        return false;
      default:
        return false; // range/press/chooseStrike advance via choose()
    }
  }

  // -- resolutions ----------------------------------------------------------

  /** Tally and resolve (p. 28): more for than against passes; ties
   *  fail. Effects apply only on a pass, with the frame already popped
   *  (like action resolution). */
  private resolveReferendum(rf: ReferendumFrame): void {
    if (rf.margin === undefined) {
      // THE tally (`referendumTally`): the votes cast, the prisci block's 3
      // (p. 40), and the votes nobody owns (Urban Jungle, National Guard
      // Support's counters), which are counted here rather than cast by a
      // seat, so nothing that reads or redirects a vote can touch them. The
      // referendum window reads the same function
      // (docs/meialua-ideas-design.md §3.11).
      const tally = referendumTally(this.state, rf);
      const f = tally.for;
      const a = tally.against;
      // "Any vampire casting votes or ballots AGAINST this referendum
      // burns N blood WHEN THE RESULTS ARE TALLIED" (Cheval de Bataille).
      // Charged HERE rather than at each cast, because the card reaches
      // votes made before it was played [RTR 19951110]. "Any VAMPIRE
      // casting" burns it, so a vampire pays once however it cast: a priscus
      // casting a vote and a ballot is one vampire. The calling vampire's own
      // text can charge it too (Hartmut Stover), whoever controls the voter,
      // and whether the referendum passes or fails.
      const tax = tallyTaxAgainst(this.state, rf);
      if (tax > 0) {
        const voters = new Set(castsIn(rf).flatMap((v) => (!v.inFavor && v.minion !== undefined ? [v.minion] : [])));
        for (const id of voters) {
          const voter = findMinion(this.state, id);
          if (!voter || voter.kind !== "vampire") continue;
          const pay = Math.min(tax, voter.blood);
          if (pay > 0) this.emit({ type: "BloodBurned", minion: voter.id, amount: pay });
        }
      }
      rf.votesFor = f;
      rf.votesAgainst = a;
      rf.margin = f - a;
      // Yoruba Shrine forces a FAILURE — the referendum still resolves, so
      // a title-granting card still burns (p. 27); not a cancellation.
      rf.passed = referendumPasses(rf, tally);
    }
    // "Only usable after resolution of a political action whose referendum
    // PASSED" — an impulse before the frame leaves the stack, offered only
    // when some seat can use it (docs/referendum-margin-design.md §2). It
    // opens on a FAIL as well since wave 110 ("only usable when a
    // referendum fails", Political Backlash), so every card played here
    // checks `passed` itself (docs/referendum-outcomes-design.md §4.4). A
    // cancelled referendum never reaches this function.
    //
    // ALWAYS OPENED (shape A, docs/meialua-ideas-design.md §2.2). It used
    // to open only when some seat could play in it, so a window that opened
    // with nothing in play to explain it told the table that somebody held
    // a card for it. Measured at about one pass per player per game.
    if (rf.step !== "afterResolution") {
      rf.step = "afterResolution";
      cycleRewind(rf.cycle);
      return;
    }
    const votesFor = rf.votesFor ?? 0;
    const votesAgainst = rf.votesAgainst ?? 0;
    const passed = rf.passed === true;
    // VOTES only: "a vampire who cast any VOTES … the number of votes he or
    // she cast" (Tribunal Judgment) counts no ballot, as the cards that count
    // a vampire's votes don't [ANK 20211009] [LSJ 20041025].
    const votesByMinion: Record<MinionId, number> = {};
    for (const v of rf.votes) {
      if (v.minion !== undefined) votesByMinion[v.minion] = (votesByMinion[v.minion] ?? 0) + v.count;
    }
    this.recordReferendumCasters(rf);
    this.pop();
    this.emit({
      type: "ReferendumResolved",
      actionId: rf.actionId,
      passed,
      votesFor,
      votesAgainst,
      votesByMinion,
    });
    // "…once results are tallied" (Scorn of Adonis): after the result is
    // emitted and WHATEVER the outcome — the card does not say "if it
    // passes". Charged per Methuselah, once, however many against-votes
    // they cast, and read off `v.seat` so "including controlling a minion
    // casting" is covered by construction. Every rider here that reads the
    // casts says "votes OR BALLOTS", so they read `castsIn`.
    const casts = castsIn(rf);
    for (const pt of rf.postTally ?? []) {
      if (pt.kind === "burnPoolVotedAgainst") {
        const seats = new Set(casts.filter((v) => !v.inFavor).map((v) => v.seat));
        for (const seat of seats) {
          if (getSeat(this.state, seat).ousted) continue;
          this.emit({ type: "PoolBurned", seat, amount: pt.amount });
        }
      } else if (pt.kind === "burnCallerOnFail") {
        // "If the referendum FAILS, the caller burns 1 pool plus 1 for
        // each VOTE DIFFERENCE" (Elder Kindred Network). The margin is
        // `votesFor - votesAgainst`, so a failed referendum's is zero or
        // negative and the difference is its size — and a tie, which
        // fails with a margin of 0 (p. 28), costs the base alone.
        if (passed) continue;
        if (getSeat(this.state, rf.caller).ousted) continue;
        const diff = Math.abs(rf.margin ?? 0);
        this.emit({
          type: "PoolBurned",
          seat: rf.caller,
          amount: pt.base + pt.perMargin * diff,
        });
      } else if (pt.kind === "payVotedForOnly") {
        // "Any OTHER Methuselah who casts one or more votes or ballots in
        // favor of AND DOES NOT cast votes or ballots against" (Bribes) —
        // both halves are per SEAT, so a Methuselah who hedged gets
        // nothing, and the player who paid for the card is excluded.
        const against = new Set(casts.filter((v) => !v.inFavor).map((v) => v.seat));
        const paid = new Set<SeatId>();
        for (const v of casts) {
          if (!v.inFavor || v.seat === pt.seat || against.has(v.seat)) continue;
          if (paid.has(v.seat) || getSeat(this.state, v.seat).ousted) continue;
          paid.add(v.seat);
          this.emit({ type: "PoolGained", seat: v.seat, amount: pt.amount });
        }
      } else if (pt.kind === "autoPassNextOnPass") {
        if (!passed || getSeat(this.state, pt.seat).ousted) continue;
        this.armAutoPassReferendum(pt.seat, {
          ...(pt.thisTurnOnly ? { thisTurnOnly: true } : {}),
        });
      } else if (pt.kind === "nextReferendumAutoPasses") {
        // "If the referendum passes, then the next referendum called by any
        // vampire thereafter passes automatically" (Charming Lobby): the
        // table's, so it outlives its Methuselah.
        if (passed) this.emit({ type: "NextReferendumAutoPassSet", on: true });
      } else if (pt.kind === "lockOnPass") {
        // "…lock that vampire at the end of the action if the referendum
        // passes" (Under the Skin superior). The referendum is inside the
        // political action (p. 43), whose frame is on top again now, so the
        // action has NOT ended: the lock is recorded on it and comes due in
        // `finishAction` (docs/hand-rush-design.md §5.3). With no action
        // frame under it, the referendum WAS the end, and it locks now.
        // `findMinion`: it may have left play during polling.
        if (!passed) continue;
        const callingAction = this.action();
        if (callingAction && callingAction.actionId === rf.actionId) {
          (callingAction.lockAtEndOfAction ??= []).push(pt.minion);
          continue;
        }
        const m = findMinion(this.state, pt.minion);
        // "lock that vampire" — no "ready" (tremere-antitribu §6.7).
        if (m && !m.locked) this.emit({ type: "MinionLocked", minion: m.id });
      } else if (pt.kind === "burnVotedForOnPass") {
        // "…any OTHER Methuselahs who cast votes or ballots in favor of the
        // referendum burn 1 pool when the votes are tallied" (Treachery
        // superior): only on a pass (owner ruling 2026-10-24), per SEAT
        // however many votes they cast, and "other" than the caller's — so
        // the Methuselah who played Treachery pays too if they voted for.
        if (!passed) continue;
        const seats = new Set(casts.filter((v) => v.inFavor && v.seat !== rf.caller).map((v) => v.seat));
        for (const seat of seats) {
          if (getSeat(this.state, seat).ousted) continue;
          this.emit({ type: "PoolBurned", seat, amount: pt.amount });
        }
      } else if (pt.kind === "putInPlayOnNarrowPass") {
        // "If this Guruhi casts votes in favor, and the referendum passes by
        // the number of votes this Guruhi cast or fewer, put this card in
        // play" (King's Favor): all their votes in favor, whatever gave them,
        // less any that the tally ignores (Overseer). With no acting vampire
        // the card has nobody to name, so it stays in the ash heap.
        // docs/laibon-design.md §5 question 9
        const seat = getSeat(this.state, pt.seat);
        if (!passed || seat.ousted || rf.callingMinion === null) continue;
        const cast = rf.votes
          .filter((v) => v.minion === pt.voter && v.inFavor && castCounts(v))
          .reduce((n, v) => n + v.count, 0);
        if (cast < 1 || (rf.margin ?? 0) > cast) continue;
        const card = (seat.ashHeap ?? []).find((c) => c.id === pt.cardId);
        if (!card) continue;
        const both = findMinion(this.state, pt.voter) && findMinion(this.state, rf.callingMinion);
        this.emit({ type: "CardLeftZone", seat: pt.seat, cardId: card.id, name: card.name, zone: "ashHeap" });
        this.putPermanentInPlay({
          card,
          seat: pt.seat,
          attachTo: null,
          statics: pt.statics,
          tags: pt.tags,
          ...(both ? { favor: { to: pt.voter, by: rf.callingMinion } } : {}),
        });
      }
    }
    if (!passed) {
      // A failed title-granting referendum burns its held card — it was
      // set aside at action resolution rather than burned (p. 27). Guard on
      // cardInstanceId first: a blood hunt has no calling card.
      //
      // NOT a referendum called FROM the card in play ("any vampire may call
      // a referendum to burn this card", Camarilla Threat): that one holds
      // nothing, and its `cardInstanceId` is the card still in play. Failing
      // it used to file a copy in the CALLER's ash heap and leave the card
      // in play, so a second failure made a duplicate.
      // docs/auctions-design.md §5
      if (
        rf.cardInstanceId &&
        !rf.fromCardInPlay &&
        this.handler(rf.cardName).holdsCardForReferendum
      ) {
        this.emit({ type: "CardBurned", cardId: rf.cardInstanceId, name: rf.cardName, seat: rf.caller });
      }
      // The calling card's own failure clause ("If this referendum fails,
      // the acting vampire burns 1 blood" — The Final Nights). Before the
      // in-play sweep below, so the card that CAUSED the referendum acts
      // before cards that merely watched it, and after the card-burn
      // above, which is a cost of the failure rather than an effect of it.
      // A BLOOD HUNT has no calling card and an empty `cardName`, which
      // `handler()` throws on — the guard the line above spells as
      // `rf.cardInstanceId &&`. A registry read rather than `handler()`,
      // so a referendum with no card simply has no failure clause.
      this.registry[rf.cardName]?.applyReferendumFailed?.(rf, this);
      // "…is canceled or FAILS" (Cedrick). The frame is already popped.
      this.notifyReferendumLost(rf, "failed");
      return;
    }
    if (rf.variant === "bloodHunt") {
      // "Cancel that blood hunt" (Absolution of the Diabolist), played in the
      // after-resolution impulse above. docs/blood-hunt-answers-design.md §2
      if (rf.bloodHuntCanceled) return;
      // A passed blood hunt burns the diablerist (p. 35) — if still in
      // play (a mid-referendum effect could have removed them). Lay Low is
      // the first card to USE that guard: the anarch is in the uncontrolled
      // region by now, so there is nobody to burn.
      if (rf.bloodHuntTarget && findMinion(this.state, rf.bloodHuntTarget)) {
        this.emit({ type: "BloodHuntCalled", diablerist: rf.bloodHuntTarget });
        // No card replaces a blood hunt's burn [LSJ 20010814-4]
        // [LSJ 20070417].
        this.burnNow(rf.bloodHuntTarget);
      }
      return;
    }
    // "After the referendum effects are applied" is NOT the line after
    // `applyReferendum`: Ancient Influence and Reins of Power raise a choice
    // per seat and pay out only when the LAST one is answered, decisions
    // from now. So the effect gets a SCOPE, opened here with the stack
    // depth the referendum left, and settle closes it when the stack is
    // back there — at once for an effect with no choices. What waits for
    // it runs at the close: the `onReferendumPassed` sweep (Guru), then
    // the riders (Treachery, Poison Pill, Aura of Invincibility).
    // docs/referendum-outcomes-design.md §4.1
    this.state.referendumAftermath = {
      actionId: rf.actionId,
      caller: rf.caller,
      callingMinion: rf.callingMinion ?? null,
      depth: this.state.frames.length,
      lost: {},
      riders: [...(rf.afterEffects ?? [])],
    };
    this.handler(rf.cardName).applyReferendum?.(rf, this);
  }

  /** A political action's referendum is leaving the stack: who cast in it, on
   *  the action that called it, for `onPoliticalActionResolved`. A blood hunt
   *  is no political action (p. 35). docs/lasombra-design.md §8.9 */
  private recordReferendumCasters(rf: ReferendumFrame): void {
    if (rf.variant !== "political") return;
    const af = this.state.frames.find((f): f is ActionFrame => f.kind === "action" && f.actionId === rf.actionId);
    if (!af) return;
    af.referendumCasters = [...new Set(castsIn(rf).flatMap((v) => (v.minion === undefined ? [] : [v.minion])))];
  }

  /** "After resolution of any political action" (Alvaro): told once, when the
   *  action has surfaced again, so the referendum's effects and questions are
   *  all done. False when there is nothing to tell. */
  private notifyPoliticalActionResolved(af: ActionFrame): boolean {
    const casters = af.referendumCasters;
    if (!casters) return false;
    delete af.referendumCasters;
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onPoliticalActionResolved?.(entry, owner, { actionId: af.actionId, casters }, this);
    }
    return true;
  }

  /**
   * Close the scope `resolveReferendum` opened, once the frame stack is back
   * to its depth. In this order:
   *
   * 1. Any oust the effect caused — "after the referendum effects are
   *    applied, INCLUDING ANY OUST and pool gained from it" [LSJ
   *    20090115-2]. Ousts are otherwise processed only when the turn frame
   *    surfaces, which is after this.
   * 2. The `onReferendumPassed` sweep, moved here from `resolveReferendum`
   *    ("the blood is gained after the referendum effects are applied",
   *    Guru — the same ruling).
   * 3. The riders, in the order they were played.
   *
   * The scope is dropped BEFORE 2 and 3, so pool they move is not "the
   * effect of the referendum" (owner ruling 2026-10-24, Poison Pill). And 2
   * runs before 3 so an Aura of Invincibility that is not on its vampire
   * yet cannot count the pass that puts it there (owner ruling 2026-10-24).
   */
  private closeReferendumAftermath(): boolean {
    const am = this.state.referendumAftermath;
    if (!am || this.state.frames.length !== am.depth) return false;
    if (this.oustVictims().length > 0) {
      this.processOusts();
      return true;
    }
    delete this.state.referendumAftermath;
    const info = { actionId: am.actionId, callingMinion: am.callingMinion };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onReferendumPassed?.(entry, owner, info, this);
    }
    for (const r of am.riders) this.applyAfterEffect(r, am);
    return true;
  }

  private applyAfterEffect(
    r: ReferendumAfterEffect,
    am: NonNullable<GameState["referendumAftermath"]>,
  ): void {
    const caller = getSeat(this.state, am.caller);
    switch (r.kind) {
      case "burnCallerPool":
        if (!caller.ousted) this.emit({ type: "PoolBurned", seat: am.caller, amount: r.amount });
        return;
      case "mirrorPoolLoss": {
        // Measured over the effect alone; nothing if the acting Methuselah
        // is gone. Being ousted yourself does not stop it — the card names
        // the acting Methuselah as the payer.
        const n = am.lost[r.seat] ?? 0;
        if (n > 0 && !caller.ousted) this.emit({ type: "PoolBurned", seat: am.caller, amount: n });
        return;
      }
      case "attachFromAshHeap": {
        // "Goes to the ash heap when played; if it has been removed when the
        // referendum passes, it has no effect" [ANK 20220805] — and none if
        // the vampire has left play. A vampire in torpor is still in play.
        const seat = getSeat(this.state, r.seat);
        const card = (seat.ashHeap ?? []).find((c) => c.id === r.cardId);
        const m = findMinion(this.state, r.minion);
        if (!card || !m || seat.ousted) return;
        // "A vampire can have only one" — kept at the attach as well as at
        // the play, so no path can stack two.
        if (m.attached.some((p) => p.card.name === r.name)) return;
        this.emit({ type: "CardLeftZone", seat: r.seat, cardId: card.id, name: card.name, zone: "ashHeap" });
        this.putPermanentInPlay({
          card,
          seat: m.controller,
          attachTo: m.id,
          statics: r.statics,
          tags: [r.name],
          counters: r.counters,
        });
        return;
      }
    }
  }

  /**
   * "Each time the attached vampire ANNOUNCES an action, …" (Slaughtering
   * the Herd, Evan Klein).
   *
   * Fired from the three sites that PUSH an action frame, not from
   * `applyToFrames` on `ActionAnnounced` — which is where it lived, and
   * which is one step too early: the event is emitted BEFORE the frame is
   * pushed, so a card acting on it saw no action at all. Slaughtering the
   * Herd only emits a bleed and never noticed; Evan Klein calls
   * `failAction()`, which needs a frame to fail and silently did nothing.
   *
   * The chokepoint property the old placement was chosen for is kept: the
   * three callers all go through this one helper, so a fourth announce
   * path cannot forget the hook without also forgetting to push a frame.
   * docs/crypt-wave-7.md §1
   */
  private notifyActionAnnounced(af: ActionFrame): void {
    const info = {
      minion: af.acting,
      seat: af.actingSeat,
      target: af.target,
      directedAt: minionsDirectedAt(this.state, af).map((m) => m.id),
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onActionAnnounced?.(entry, owner, info, this);
    }
  }

  /** "Minions must BURN THE TOP CARD OF THEIR LIBRARY to attempt to block
   *  \<tagged\> allies" (Parijat) — the third block-toll currency, paid at
   *  both attempt sites beside the blood one. Affordability was already
   *  settled by `blockTollFor`, which returns null for a blocker with an
   *  empty library. docs/crypt-wave-7.md §6 */
  private payLibraryBlockToll(blocker: MinionState, actor: MinionState | null): void {
    if (!actor) return;
    const n = libraryBlockToll(this.state, actor);
    for (let i = 0; i < n; i++) {
      const top = getSeat(this.state, blocker.controller).library[0];
      if (!top) return;
      this.emit({
        type: "LibraryTopBurned",
        seat: blocker.controller,
        cardId: top.id,
        name: top.name,
      });
    }
  }

  /** "If the referendum … is CANCELED or FAILS" (Cedrick Calhoun). Two
   *  outcomes the engine deliberately keeps apart — a cancelled
   *  referendum never resolves and emits no `ReferendumResolved` — so one
   *  hook is fired from both paths, with `how` saying which.
   *  docs/crypt-wave-6.md §3 */
  private notifyReferendumLost(rf: ReferendumFrame, how: "cancelled" | "failed"): void {
    const votedAgainst = [
      // "…casts his or her votes OR BALLOTS against" (Traditionalist).
      ...new Set(castsIn(rf).flatMap((v) => (!v.inFavor && v.minion !== undefined ? [v.minion] : []))),
    ];
    const info = {
      callingMinion: rf.callingMinion ?? null,
      how,
      votedAgainst,
      ...(rf.cancelledBy !== undefined ? { cancelledBy: rf.cancelledBy } : {}),
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onReferendumLost?.(entry, owner, info, this);
    }
  }

  /**
   * Does this minion have a strike that REACHES at long range (p. 30)?
   *
   * Walks what they are holding and asks each card's own
   * `weaponProfile`, so there is one answer to "is this weapon ranged"
   * whether the card is spec-compiled or hand-rolled. Granted ranged
   * strikes count too — "1 additional ranged strike" and a blood steal
   * are both ranged by construction.
   *
   * It exists because the AI cannot see it: a weapon's reach is on the
   * card, not on the permanent in play, so the projection has no way to
   * carry it and the policy could only ever tell that a BARE HAND strike
   * does not reach (docs/ai-combat-range-design.md §5.1).
   */
  private hasRangedStrike(minionId: MinionId, side: "acting" | "opposing", cf: CombatFrame): boolean {
    const m = findMinion(this.state, minionId);
    if (!m) return false;
    // "Strikes that are not hand strikes cannot be used this round"
    // (Immortal Grapple) takes every weapon off the table, so nothing
    // reaches however the minion is armed.
    if (cf.handStrikesOnly) return false;
    // The strike card this minion maneuvered with is the strike it makes.
    const held = cf.heldStrike?.[side];
    if (held) return held.ranged;
    for (const p of m.attached) {
      // Asked about both combatants, so a card with no handler has no strike
      // here, as in the other reads of cards in play.
      const h = this.registry[p.card.name];
      const reaches =
        (h?.weaponProfile?.ranged || h?.weaponStrike?.alternate?.ranged) &&
        !cardUseBarred(this.state, cf, side, p.tags);
      if (reaches && !weaponSpent(cf, p.card.id, h?.weaponStrike?.usableOnce)) return true;
      if (h?.ownStrike && ownStrikeRanged(h.ownStrike) && ownStrikeOpen(cf, p, m, h.ownStrike)) return true;
    }
    return openGrants(cf, side).some((g) => g.kind === "stealBlood" || g.kind === "ranged");
  }

  /** Who can strike at long range, for a minion that may change the range:
   *  itself, and the other one. All of it is on the table. */
  private reachOf(
    cf: CombatFrame,
    side: "acting" | "opposing",
  ): { rangedStrikeAvailable: boolean; opposingRangedStrikeAvailable: boolean } {
    const other = side === "acting" ? "opposing" : "acting";
    return {
      rangedStrikeAvailable: this.hasRangedStrike(cf[side], side, cf),
      opposingRangedStrikeAvailable: this.hasRangedStrike(cf[other], other, cf),
    };
  }

  /**
   * IS THE OUTCOME ALREADY SETTLED, whatever anyone does from here?
   *
   * "More for than against passes; ties FAIL" (p. 28). So the referendum
   * is decided when one side wins even if every vote still available goes
   * the other way:
   *
   *  - **pass** when `for > against + everything that could oppose`;
   *  - **fail** when `for + everything that could support <= against`.
   *
   * It exists so an agent does not pay for a vote that cannot matter — a
   * blood toll, a bought vote (docs/ai-vote-economy-design.md). It gates
   * COSTS only, never the direction of a vote, because it has a known
   * false-positive mode: cards still in hands can grant votes during
   * polling, and hands are hidden. Guessing them would be determinization
   * (`ai-v2-design.md` §6).
   *
   * Counted by walking each standing seat's own polling options, so there
   * is ONE enumeration of what a vote source is. A source that offers
   * both directions is counted on BOTH sides — it could go either way —
   * and one the card fixed the direction of is counted only on its own.
   *
   * Deliberately CONSERVATIVE and therefore deliberately slightly wrong
   * in one direction: a blood purchase is repeatable (Mob Rule) and is
   * counted once, so "decided" can be reached a little early. The failure
   * mode is a bot declining to pay for a vote it might have wanted, which
   * is the cheap way to be wrong.
   */
  /** PUBLIC so the tie rule can be tested directly. "Ties fail" (p. 28)
   *  is the likeliest off-by-one in this file, and driving it through a
   *  whole game to observe it would be a test about the fixture. Reading
   *  it changes nothing, so exposing it costs no invariant — the same
   *  argument that made `HeuristicAgent.score` public. */
  /** The tally, the votes still to come and the settle test are ONE count
   *  each, in `derived.ts` (`referendumTally`, `votesNotCast`,
   *  `referendumSettled`), shared with the referendum window
   *  (docs/meialua-ideas-design.md §3.11). The votes nobody owns (Urban
   *  Jungle, National Guard Support) are inside the tally, so a blood hunt
   *  is never called settled while those votes still decide it
   *  (docs/keepers-of-tradition-design.md §4.2). */
  /** `viewer` is the seat the flag is stamped for: its own hand is read
   *  as it is. Every other seat's card vote is judged without its hand
   *  (`cardVotesNotCast`), because the flag reaches remote voters and bots
   *  (owner, question 16, December 5, 2026; docs/meialua-ideas-design.md
   *  §12, docs/meialua-comparison-design.md §7.6). */
  public referendumDecided(rf: ReferendumFrame, viewer?: SeatId): "pass" | "fail" | null {
    const seen = votesNotCast(this.state, rf, () => false);
    const cards = this.cardVotesNotCast(rf, viewer);
    return referendumSettled(referendumTally(this.state, rf), {
      for: seen.for + cards,
      against: seen.against + cards,
    });
  }

  /** The votes from political action cards in hand that could still come
   *  (p. 28: "no more than 1 vote from political action cards", one per
   *  seat, either way). A seat counts when it has not spent that vote, has
   *  a card in hand (hand size is public), and its hand OR library holds a
   *  political action card by name, like `seatCouldPlayIn`: that says
   *  something about a deck, never about a hand. The caller's calling-card
   *  vote spends the same allowance and `votesNotCast` already counts it,
   *  so the caller is skipped while it stands. */
  private cardVotesNotCast(rf: ReferendumFrame, viewer?: SeatId): number {
    let n = 0;
    for (const s of this.state.seats) {
      if (s.ousted || s.hand.length === 0) continue;
      if (rf.usedSources.includes(`cardvote:${s.id}`)) continue;
      if (rf.variant === "political" && s.id === rf.caller) continue;
      const could = s.id === viewer ? s.hand : [...s.hand, ...s.library];
      if (could.some((c) => this.isPoliticalActionName(c.name))) n++;
    }
    return n;
  }

  /** A hand card's answer to "is this a political action?", for
   *  `pollingOptionsFor`, which offers burning one for a vote. */
  private readonly isPoliticalActionName = (name: string): boolean =>
    !!this.registry[name]?.isPoliticalAction;

  /** Vote sources available to `seat` right now (p. 28). The enumeration
   *  lives in `derived.ts` (`pollingOptionsFor`) so the referendum window
   *  walks the same one (docs/meialua-ideas-design.md §3.11). */
  private pollingOptions(rf: ReferendumFrame, seat: SeatId): LegalOption[] {
    return pollingOptionsFor(this.state, rf, seat, this.isPoliticalActionName);
  }

  /** "The same minion cannot play the same action modifier or reaction card
   *  more than once per action" (p. 24) — and a referendum is part of its
   *  action. Applied to every card option in the referendum's windows, spec
   *  and bespoke alike, so no handler has to remember it.
   *  docs/vote-changing-design.md §3.2 */
  private notPlayedTwice(rf: ReferendumFrame, options: LegalOption[]): LegalOption[] {
    const played = rf.played ?? [];
    if (played.length === 0) return options;
    return this.keepOptions(
      options,
      (o) =>
        !(
          o.kind === "playCard" &&
          o.minion !== null &&
          played.some((p) => p.minion === o.minion && p.card === o.name)
        ),
      { code: "limit", detail: "once per minion in this referendum" },
    );
  }

  /** "This referendum is not an action, so it cannot be blocked, and action
   *  modifiers and reaction cards cannot be played" (p. 35, the blood hunt).
   *  Applied beside `notPlayedTwice` to every card option in a blood hunt's
   *  polling step, spec and bespoke alike, and read off `costTypes`, the
   *  printed type line every card answers. Not applied after resolution:
   *  the one card played there in a blood hunt names it (Lay Low), and card
   *  text wins (p. 16). docs/referendum-outcomes-design.md §7 */
  private notInBloodHunt(rf: ReferendumFrame, options: LegalOption[]): LegalOption[] {
    if (rf.variant !== "bloodHunt") return options;
    return this.keepOptions(
      options,
      (o) =>
        o.kind !== "playCard" ||
        !(this.handler(o.name).costTypes?.(o.mode, o.params["variant"]) ?? []).some(
          (t) => t === "reaction" || t === "actionModifier",
        ),
      { code: "window", detail: "blood hunt" },
    );
  }

  private combatantReady(minionId: MinionId): boolean {
    const m = findMinion(this.state, minionId);
    return m !== null && isReady(m);
  }

  private resolveCardPlay(cp: CardPlayFrame): void {
    // Pop before resolving: an action card's resolve() pushes the new
    // ActionFrame, which must land on top of the enclosing frame.
    this.pop();
    const parent = this.top();
    const handler = this.handler(cp.card.name);
    if (!cp.canceled && this.cardPlayerGone(cp)) {
      // The card-player-gone ruling (`cardPlayerGone`): no effect. The card
      // was played, so it goes where a played card goes (p. 8) — an action
      // card too, which no action will ever burn now — and a cost already
      // paid stays paid. A held "do not replace until" waits on an effect
      // that will never happen, so it is released, as a cancel's is.
      this.emit({ type: "CardFailed", cardId: cp.card.id, name: cp.card.name, minion: cp.minion! });
      this.returnSetAside(cp.seat, cp.params);
      if (!this.allEntries().some((e) => e.entry.card.id === cp.card.id)) {
        this.toAshHeap(cp.seat, cp.card);
      }
      if (cp.heldReplacement && this.releaseHeldReplacement(cp.seat, cp.card.id, cp.heldReplacement)) {
        this.replaceOnceOpen(cp.seat, cp.heldReplacement.by);
      }
    } else if (!cp.canceled) {
      // Held for `cancelPendingCard`'s check that a card cancelling
      // another declared that it does (docs/out-of-turn-cancels-design.md §4).
      const outer = this.resolvingPlay;
      this.resolvingPlay = cp;
      // What a strike card gives besides its strike is canceled with it
      // (`noteStrikeGifts`), so the record before it resolves is kept.
      if (cp.isStrike && parent?.kind === "combat" && cp.minion) {
        const side = this.sideOf(parent, cp.minion);
        parent.strikeGiftsFrom = { side, before: strikeGiftsOf(parent, side) };
      }
      try {
        handler.resolve(cp, this);
      } finally {
        this.resolvingPlay = outer;
      }
      this.maneuverWithStrikeCard(cp, parent);
      this.emit({ type: "CardResolved", cardId: cp.card.id, name: cp.card.name });
      // "A card is played by … placing it from the hand in the ash heap
      // UPON RESOLUTION" (p. 8) — but only if it did not go INTO PLAY
      // instead, and not for an action card, which is burned separately
      // at action resolution (p. 27). Both exclusions are checked here
      // rather than guessed: filing a card that entered play would file
      // it a second time when it is later burnt.
      // docs/ash-heap-design.md §3
      // A card that went straight into a contest (Political Seizure) is out
      // of play and face down, not burned.
      const contesting = (getSeat(this.state, cp.seat).contested ?? []).some((c) => c.card.id === cp.card.id);
      if (!cp.asAction && !contesting && !this.allEntries().some((e) => e.entry.card.id === cp.card.id)) {
        this.toAshHeap(cp.seat, cp.card);
      }
      // "Do not replace this card until AFTER you discard your hand" (Deal
      // with the Devil) — the replacement is owed once the card's own
      // resolution is over, which is exactly here. Drawn any earlier it lands
      // in the hand the card throws away.
      //
      // `drawUpToHandSize`, not one card: "replacement" means bringing the
      // hand back to size, and this card's own effect has already drawn a new
      // hand — a flat extra draw would leave it one card OVER size
      // (docs/hand-churn-design.md §2).
      if (handler.delayedReplace === "afterResolve") {
        this.drawUpToHandSize(cp.seat);
        // A draw-up, so Learjet is asked once it is done (§7.2).
        const by = cp.heldReplacement?.by;
        if (by !== undefined) this.offerReplaceBonus(cp.seat, by);
      }
      // "…(including when you draw to replace THIS card)" (Infernal
      // Pursuit): the effect is in force by now, so this draw brings its
      // additional card. docs/brujah-camarilla-design.md §14.4
      if (cp.heldReplacement?.kind === "resolve") {
        this.replaceOnceOpen(cp.seat, cp.heldReplacement.by);
      }
      // An action card's "do not replace until after this action": its
      // action exists now, so the draw waits on it. A card that announced
      // nothing has nothing to wait for. docs/equip-unlocks-design.md §3
      if (cp.heldReplacement?.kind === "ownAction") {
        const af = this.action();
        const by = cp.heldReplacement.by;
        if (af && af.card?.instance.id === cp.card.id) {
          af.drawAfter.push(cp.seat);
          if (by !== undefined) (af.drawAfterBy ??= []).push({ seat: cp.seat, by });
        } else this.drawToReplace(cp.seat, "replace", by);
      }
      // "When a Methuselah successfully plays a trifle, they gain an
      // additional master phase action" — once per master phase (p. 10).
      //
      // An OUT-OF-TURN trifle gains its action "in their next master phase"
      // (p. 9). The only branch here used to be the in-phase one, which an
      // out-of-turn trifle never reaches (it resolves inside another card's
      // as-played window, or on another seat's turn) — so its gain was
      // silently lost. Dormant until Wash, the pool's first out-of-turn
      // trifle. The in-phase branch now also names the seat: THEIR master
      // phase, not whoever's turn it is. docs/out-of-turn-cancels-design.md §5
      if (handler.isTrifle && cp.isOutOfTurnMaster === true) {
        getSeat(this.state, cp.seat).trifleNextMaster = true;
      } else if (
        handler.isTrifle &&
        parent &&
        parent.kind === "turn" &&
        parent.phase === "master" &&
        parent.seat === cp.seat &&
        !parent.trifleGained
      ) {
        parent.masterActionsLeft += 1;
        parent.trifleGained = true;
      }
    } else {
      // A canceled action card never locked its minion and may be played
      // again (p. 16); nothing to undo because everything was deferred.
      this.emit({ type: "CardCanceled", cardId: cp.card.id, name: cp.card.name });
      this.returnSetAside(cp.seat, cp.params);
      // "A cancelled card has no effect, but it is STILL CONSIDERED PLAYED"
      // (p. 16) — so it goes where a played card goes. This branch used to
      // file it nowhere: the card left the hand at play and simply ceased
      // to exist. An action card too; "can play the same action card
      // again" means another copy. docs/out-of-turn-cancels-design.md §5
      if (this.registry[cp.card.name]?.removedFromGameAfterPlay) {
        // "…even if the action … is canceled" (Reinforcements).
        this.emit({
          type: "CardRemovedFromGame",
          seat: cp.seat,
          cardId: cp.card.id,
          name: cp.card.name,
        });
      } else if (!this.allEntries().some((e) => e.entry.card.id === cp.card.id)) {
        this.toAshHeap(cp.seat, cp.card);
      }
      // Cards in play hear the cancel once the card is in the ash heap
      // (Victor Donaldson moves it back out).
      const political = (handler.costTypes?.(cp.mode, cp.params["variant"]) ?? []).includes(
        "politicalAction",
      );
      for (const { entry, owner } of this.activeEntries()) {
        this.registry[entry.card.name]?.onCardCanceled?.(
          entry,
          owner,
          {
            seat: cp.seat,
            cardId: cp.card.id,
            cardName: cp.card.name,
            minion: cp.minion,
            political,
            ...(cp.canceledBy !== undefined ? { by: cp.canceledBy } : {}),
          },
          this,
        );
      }
      // "If the canceled card had a 'do not replace until' clause, that
      // clause is canceled as well and the card is replaced normally"
      // [LSJ 20080630].
      if (cp.heldReplacement && this.releaseHeldReplacement(cp.seat, cp.card.id, cp.heldReplacement)) {
        this.replaceOnceOpen(cp.seat, cp.heldReplacement.by);
      }
    }
    // Playing an effect hands the impulse back to the acting Methuselah in
    // the enclosing window (p. 8). During damage resolution the live cycle
    // is the per-damage-item one, not the combat's round cycle — rewinding
    // the wrong one would let the window close on a seat that had just
    // been given something new to answer.
    if (parent?.kind === "combat" && parent.step === "damageResolution" && parent.damageCycle) {
      cycleRewind(parent.damageCycle);
    } else if (parent && "cycle" in parent) {
      cycleRewind(parent.cycle);
    }
  }

  announceCardAction(play: CardPlayFrame, params: CardActionParams): void {
    if (!play.minion) throw new Error("action card without a minion");
    const m = getMinion(this.state, play.minion);
    const seat = m.controller;
    const actionId = this.freshId("action-");
    // Force of Will and its kind are taken by a vampire who is already
    // locked, so nothing locks.
    if (!m.locked) this.emit({ type: "MinionLocked", minion: m.id });
    // "A minion cannot play the same named action card more than once
    // each turn, even if they unlock" (p. 20) — recorded here, not at
    // play time, so a canceled card can be replayed.
    m.playedSinceUnlock.push(play.card.name);

    // An enhanced bleed follows all bleed rules (p. 23): one bleed per
    // minion per turn, prey as default target, directed.
    if (params.actionKind === "bleed") m.bledThisTurn = true;
    // A hunt action card is a hunt (Thirst's "who did not hunt") — read at
    // announcement like the basic hunt. docs/hunt-success-design.md §1
    if (params.actionKind === "hunt") m.huntedThisPhase = true;
    // One minion alone is `targetMinion`, whatever the card could have named.
    const several = [...new Set(params.targetMinions ?? [])];
    const targetMinion = params.targetMinion ?? (several.length === 1 ? several[0]! : null);
    const targetMinions = several.length > 1 ? several : null;
    const noCombat = params.noCombat === true || several.length > 0;
    const { target, directed, targetSeats } = this.aimOf(seat, {
      bleed: params.actionKind === "bleed",
      minions: targetMinions ?? (targetMinion ? [targetMinion] : []),
      permanent: params.targetPermanent ?? null,
      seat: params.targetSeat ?? null,
      eachOther: params.targetEachOther === true,
    });
    if (params.political) {
      // One political action per vampire per turn (p. 24) — recorded at
      // announcement, like bledThisTurn.
      m.calledPoliticalThisTurn = true;
    }
    // The announcing card's printed types ride along: "recruit and employ
    // actions" are ally/retainer cards, and nothing else distinguishes
    // them from any other cardEffect action (conditional statics §2).
    // An action that equips or employs a hand card is "of the appropriate
    // type for the chosen card" [TOM 19960130], so its types count too.
    const actsAsTypes = [...(params.playsCard?.types ?? []), ...(params.cardTypes ?? [])];
    const announcedTypes = [
      ...(this.handler(play.card.name).costTypes?.(play.mode, play.params["variant"]) ?? []),
      ...actsAsTypes,
    ];
    // …and its printed SUB-TYPES, the sibling of the above off the same
    // central query: "an action to recruit or employ a WRAITH OR ZOMBIE"
    // (Paths in Two Worlds) is a question about the announcing card, and
    // the ally is not in play yet to be asked.
    // docs/wraith-zombie-design.md §4
    const announcedTags = [
      ...(this.handler(play.card.name).permanentTags ?? []),
      ...(params.playsCard?.tags ?? []),
    ];
    // …and the Disciplines that it's played with: "an action that requires
    // Presence" (Marijava Ghoul). What a chosen card requires isn't what the
    // action requires. docs/laibon-design.md §2, K2
    const announcer = this.handler(play.card.name);
    const announcedDisciplines =
      announcer.disciplinesUsed?.(m, play.mode, play.params["variant"]) ??
      announcer.requiresDisciplines?.(play.mode, play.params["variant"]) ??
      [];
    this.emit({
      type: "ActionAnnounced",
      actionId,
      actionKind: params.actionKind,
      acting: m.id,
      seat,
      target,
      directed,
      cardName: play.card.name,
      ...(targetSeats ? { targetSeats } : {}),
      ...(targetMinion ? { targetMinion } : {}),
      ...(targetMinions ? { targetMinions } : {}),
      ...(announcedTypes.length > 0 ? { cardTypes: announcedTypes } : {}),
      ...(announcedTags.length > 0 ? { cardTags: announcedTags } : {}),
      ...(announcedDisciplines.length > 0 ? { cardDisciplines: [...announcedDisciplines] } : {}),
      ...(params.playsCard ? { playsCard: params.playsCard.name } : {}),
      ...(params.callsReferendumOf !== undefined ? { callsReferendumOf: params.callsReferendumOf } : {}),
    });
    // Reached only once the card has survived its as-played window, so a
    // card cancelled as played pays no toll [LSJ 20090208]. After the
    // announcement, which the lock is part of (p. 25; owner, §9.5 answer 14).
    this.chargeActionTolls(
      m,
      directed,
      params.actionKind === "hunt"
        ? "hunt"
        : entersCombat({
              actionKind: params.actionKind,
              targetMinion,
              ...(noCombat ? { noCombatOnSuccess: true } : {}),
              grantedEffect: null,
            })
          ? "enterCombat"
          : "other",
    );
    // Reached only once the card has survived its as-played window, which
    // is Tainted Vitae's "(if it is not canceled as played)".
    if (params.actionKind === "bleed") this.chargeBleedAnnounceTax(m, target);
    const frame: ActionFrame = {
      kind: "action",
      actionId,
      actionKind: params.actionKind,
      card: { instance: play.card, mode: play.mode, params: play.params },
      // Recorded HERE, where the handler is already in hand: this is the
      // only one of the three action-frame sites that has a card at all,
      // the other two being built-in actions and granted entry actions.
      // A card that isn't a political action card can announce a political
      // action too (Charming Lobby), and says so.
      ...(this.handler(play.card.name)?.isPoliticalAction || params.political ? { political: true } : {}),
      acting: m.id,
      actingSeat: seat,
      target,
      directed,
      ...(targetSeats ? { targetSeats: [...targetSeats] } : {}),
      targetMinion,
      ...(targetMinions ? { targetMinions: [...targetMinions] } : {}),
      rushRiders: params.rushRiders
        ? {
            maneuver: params.rushRiders.maneuver ?? 0,
            press: params.rushRiders.press ?? 0,
            ...(params.rushRiders.strength ? { strength: params.rushRiders.strength } : {}),
            ...(params.rushRiders.noCombatEndsFirstRound
              ? { noCombatEndsFirstRound: true }
              : {}),
            ...(params.rushRiders.pressContinueOnly
              ? { pressContinueOnly: params.rushRiders.pressContinueOnly }
              : {}),
            ...(params.rushRiders.handSize ? { handSize: params.rushRiders.handSize } : {}),
            ...(params.rushRiders.opposingMayEnd ? { opposingMayEnd: true } : {}),
            ...(params.rushRiders.againstRedList ? { againstRedList: params.rushRiders.againstRedList } : {}),
          }
        : null,
      // "At the end of that combat, …" — fixed at announcement (p. 25)
      // like every other action detail (docs/rush-outcome-design.md §2).
      combatOutcome: params.combatOutcome ?? null,
      targetPermanent: params.targetPermanent ?? null,
      ...(noCombat ? { noCombatOnSuccess: true } : {}),
      ...(params.invertCombatRoles ? { invertCombatRoles: true } : {}),
      ...(params.lockTarget ? { lockTargetOnSuccess: true } : {}),
      ...(params.rushTargetFilter ? { rushTargetFilter: params.rushTargetFilter } : {}),
      ...(params.poolBurnIfActorNotReady
        ? { poolBurnIfActorNotReady: params.poolBurnIfActorNotReady }
        : {}),
      ...(params.blockedAsTorpor ? { blockedAsTorpor: true } : {}),
      ...this.torporTaxFor(m),
      ...this.bleedSurchargeStamp(m, params.actionKind),
      grantedEffect: null,
      grantedCost: null,
      // "…can use those counters to pay some or all of the cost" — the
      // split the play option carried (docs/cost-sources-design.md §4).
      costFromCards: parsePayFrom(play.params["payFrom"]),
      ...(actsAsTypes.length > 0 ? { grantedCardTypes: actsAsTypes } : {}),
      // A card's rescue has no default cost [ANK 20181017], and the split is
      // the default action's (p. 23): what's left is the acting vampire's.
      rescueSplit:
        params.actionKind === "rescue" && params.targetMinion
          ? { fromActor: rescuePrice(getMinion(this.state, params.targetMinion), "card"), fromVictim: 0 }
          : null,
      step: "announce",
      declinedBlocks: [],
      played: [],
      blockedBy: null,
      notBlockPenalties: [],
      unlockOnSuccess: [],
      drawAfter: [],
      playCostMods: [],
      delayReplaceTypes: [],
      noReactionsFrom: [],
      blockerCombatRiders: {},
      actorCombatRider: {
        prevent: 0,
        strength: 0,
        maneuver: 0,
        press: 0,
        handStrikesAggravated: false,
        combatAggravated: false,
      },
      blockPenalties: [],
      interceptBurnGrants: [],
      attachOnBlock: [],
      usedInPlayAbilities: [],
      corruptionUnlocks: [],
      blockCosts: [],
      noUnlock: false,
      afterResolutionDamage: [],
      queuedCombats: [],
      blockRestrictions: { noAllies: false, noVampires: false, noTitled: false, cannotBlock: [] },
      cycle: newCycle([seat]),
    };
    frame.cycle = newCycle(
      sequencingOrder(this.state, seat, defendersFor(this.state, frame)),
    );
    this.state.frames.push(frame);
    this.notifyActionAnnounced(frame);
    if (params.inherentStealth) {
      this.emit({
        type: "StealthModified",
        actionId,
        delta: params.inherentStealth,
        source: play.card.name,
      });
    }
    if (params.bleedBonus) {
      this.emit({
        type: "BleedAmountModified",
        actionId,
        delta: params.bleedBonus,
        source: play.card.name,
        limited: false, // the card's own bonus is not a bleed modifier
      });
    }
  }

  /** Convert a reaction's queued "unlock and attempt to block" into a real
   *  block attempt — identical to a manual `declareBlock`, plus the card's
   *  intercept bonus applied up front (docs/unlock-and-block-design.md). */
  private startAutoBlock(af: ActionFrame): void {
    const pending = af.pendingAutoBlock!;
    delete af.pendingAutoBlock;
    // The minion may have left the ready region since (torpor), or left
    // PLAY: an ally whose reaction cost its last life (Procurer paying for
    // Eluding the Arms of Morpheus, fuzz seed 9 in 0.11.73). Either way the
    // forced block simply does not happen — so this read must be total.
    const blocker = findMinion(this.state, pending.minion);
    if (!blocker || !isReady(blocker) || af.step !== "A") return;
    // A forced block is still an attempt to block, so it pays the action's
    // toll — and does not happen if the vampire cannot attempt at all: the
    // toll, or any bar a declared block honours [LSJ 20010714-2]
    // (docs/master-intercept-design.md §1).
    if (!mayAttemptBlock(this.state, af, blocker)) return;
    const actor = findMinion(this.state, af.acting);
    const toll = blockTollFor(af, blocker, actor, this.state)!;
    if (toll > 0) this.emit({ type: "BloodBurned", minion: blocker.id, amount: toll });
    this.payLibraryBlockToll(blocker, actor);
    if (pending.interceptBonus !== 0) {
      this.emit({
        type: "InterceptModified",
        actionId: af.actionId,
        minion: blocker.id,
        delta: pending.interceptBonus,
        source: "unlock-and-block",
      });
    }
    af.step = "B";
    this.emit({
      type: "BlockDeclared",
      actionId: af.actionId,
      seat: blocker.controller,
      blocker: blocker.id,
    });
    this.state.frames.push({
      kind: "blockAttempt",
      actionId: af.actionId,
      blockerSeat: blocker.controller,
      blocker: blocker.id,
      cycle: newCycle(
        sequencingOrder(this.state, af.actingSeat, defendersFor(this.state, af)),
      ),
    });
    // A forced block is still a block, so it triggers the same cards a
    // declared one does (docs/block-tax-design.md made the same point
    // about the toll). After the frame push, so a hook that raises a
    // choice gets it answered before the attempt resolves — which is what
    // "before block resolution" asks for (Rebel).
    this.notifyBlockDeclared(af, blocker.id);
  }

  /** "This vampire unlocks and attempts to block" (Sense the Savage Way):
   *  unlock it (persists), pay any blood cost, and queue the forced block. */
  unlockAndAttemptBlock(
    minion: MinionId,
    opts: {
      interceptBonus?: number;
      bloodCost?: number;
      noBlockPenalty?: { kind: "lock" } | { kind: "attach"; cardId: CardInstanceId; cardName: string };
    },
  ): void {
    const af = this.action();
    if (!af) throw new Error("unlockAndAttemptBlock outside an action");
    if (opts.bloodCost) {
      this.emit({ type: "BloodBurned", minion, amount: opts.bloodCost });
    }
    // An unlocked vampire is not unlocked by this, so it pays no unlock tax
    // and fires no unlock — it only attempts to block (Special Report on a
    // vampire already free to block, docs/master-intercept-design.md §2).
    if (findMinion(this.state, minion)?.locked) {
      this.chargeUnlockEffectTax(minion);
      this.emit({ type: "MinionUnlocked", minion });
    }
    // "Can be used by a vampire who is already attempting to block" [ANK
    // 20181122-2]: the attempt is under way, so the intercept goes to it and
    // no second one is queued. docs/tzimisce-design.md §8.8
    const attempt = this.blockAttempt();
    if (attempt && attempt.actionId === af.actionId && attempt.blocker === minion) {
      if (opts.interceptBonus) {
        this.emit({
          type: "InterceptModified",
          actionId: af.actionId,
          minion,
          delta: opts.interceptBonus,
          source: "unlock-and-block",
        });
      }
    } else {
      af.pendingAutoBlock = { minion, interceptBonus: opts.interceptBonus ?? 0 };
    }
    // "If this vampire does not block this action, lock/attach it after
    // action resolution" (Dogged Pursuit).
    if (opts.noBlockPenalty) {
      af.blockPenalties.push({ minion, ...opts.noBlockPenalty });
    }
  }

  /** "This vampire does not lock for the block" (Read the Winds). */
  waiveBlockLock(minion: MinionId): void {
    const af = this.action();
    if (!af) throw new Error("waiveBlockLock outside an action");
    af.noBlockLock = [...(af.noBlockLock ?? []), minion];
  }

  /** "Unlock this vampire" (Guard Dogs) — a locked vampire unlocks so its
   *  controller can block it through the normal flow. */
  unlockReactingMinion(minion: MinionId): void {
    this.chargeUnlockEffectTax(minion);
    this.emit({ type: "MinionUnlocked", minion });
  }

  /**
   * "While it is not this minion's turn, using an effect to unlock this
   * minion or to allow this minion to block as if unlocked costs an
   * additional pool" (Burden the Mind).
   *
   * ONE helper, called by every op that unlocks a minion so it can react —
   * `unlockAndAttemptBlock` and `unlockReactingMinion` are the two doors
   * today, and a third would have to call this rather than quietly skip the
   * clause (the `onAnyUnlock` lesson, before it bites).
   *
   * The payer is the minion's CONTROLLER: the effects that reach this are
   * wakes and their siblings, which a Methuselah plays for their own minion,
   * and the clause charges whoever uses the effect.
   * docs/block-taxes-design.md §5
   */
  /**
   * A blocker locks for blocking (p. 25) — unless a card on them says they
   * do not.
   *
   * ONE helper, because the engine emitted this lock in TWO places: block
   * resolution, and `endAction({ lockBlocker })` for the cards that end an
   * action but lock the blocker anyway (Mirror Walk, p. 49). An exemption
   * honoured in one and not the other is a card that works or not depending
   * on which card ended the action. docs/lock-as-price-design.md §3
   */
  private lockBlockerForBlocking(blocker: MinionId, actor: MinionId): void {
    const m = findMinion(this.state, blocker);
    if (!m) return;
    // "This vampire does not lock for the block" (Read the Winds), promised
    // before the block for this one blocker, whatever it blocks.
    if (this.action()?.noBlockLock?.includes(blocker)) return;
    const blocked = findMinion(this.state, actor);
    // "…does not lock for blocking a vampire THE SAME AGE OR YOUNGER"
    // (Atonement): age is capacity, and an ally has none, so the clause
    // cannot be satisfied by blocking one — which is what the card says.
    const exempt = m.attached.some((p) => {
      const nl = p.statics.noLockForBlocking;
      if (!nl) return false;
      // "…for blocking an ally or a vampire with capacity 4 or less" (Durga
      // Syn), "…a vampire with a capacity below 4" (Justine): §9.7.
      if (nl.allies !== undefined || nl.vampireCapacityAtMost !== undefined) {
        if (blocked === null) return false;
        if (blocked.kind === "ally") return nl.allies === true;
        return nl.vampireCapacityAtMost !== undefined && capacityOf(blocked) <= nl.vampireCapacityAtMost;
      }
      if (nl.sameAgeOrYounger !== true) return true;
      return (
        blocked !== null &&
        blocked.kind === "vampire" &&
        capacityOf(blocked) <= capacityOf(m)
      );
    });
    if (exempt) return;
    // "Once each turn, when Lucubratio blocks, he may discard a card that
    // requires Auspex from your hand INSTEAD OF LOCKING for the block." A
    // paid replacement, so it is a question — asked only when it has an
    // answer besides "lock", and the lock waits for the answer.
    // docs/tremere-antitribu-design.md §7.3
    //
    // "…he may burn a BLOOD instead of locking" (Lucas Halton) is the same
    // question with another price, so it isn't asked at 0 blood.
    // docs/red-list-design.md §8
    const swap = m.attached.find((p) => p.statics.blockLockPrice !== undefined && !p.usedThisTurn);
    const price = swap?.statics.blockLockPrice;
    if (swap && price) {
      const payable =
        "burnsBlood" in price
          ? m.blood >= price.burnsBlood
          : getSeat(this.state, m.controller).hand.some((c) =>
              cardRequiresDiscipline(this.registry, c.name, [price.discardRequiring]),
            );
      if (payable) {
        this.raiseChoice({
          seat: m.controller,
          cardName: swap.card.name,
          cardId: swap.card.id,
          key: BLOCK_LOCK_DISCARD,
          params: {
            minion: m.id,
            ...("burnsBlood" in price ? { blood: String(price.burnsBlood) } : { discipline: price.discardRequiring }),
          },
        });
        return;
      }
    }
    this.emit({ type: "MinionLocked", minion: blocker });
  }

  private chargeUnlockEffectTax(minion: MinionId): void {
    const m = findMinion(this.state, minion);
    if (!m) return;
    const tf = this.state.frames[0];
    // "WHILE IT IS NOT THIS MINION'S TURN" — on their controller's own turn
    // the card says nothing at all.
    if (tf?.kind === "turn" && tf.seat === m.controller) return;
    const tax = m.attached.reduce((n, p) => n + (p.statics.unlockEffectPoolTax ?? 0), 0);
    if (tax > 0) this.emit({ type: "PoolBurned", seat: m.controller, amount: tax });
  }

  /** "Once this action, this vampire may burn 1 blood to give an ally or
   *  younger vampire −1 intercept" (Into Thin Air) — one use per card
   *  played, spent in `penaltyBurnOptions`. docs/malkavian-design.md §6.2 */
  grantInterceptPenaltyBurn(minion: MinionId, source: string): void {
    const af = this.action();
    if (!af) throw new Error("grantInterceptPenaltyBurn outside an action");
    (af.interceptPenaltyGrants ??= []).push({ minion, source });
  }

  /** "During this action, this vampire can burn 1 blood to get +1
   *  intercept" (Eyes of the Wild) — a repeatable, action-scoped grant. */
  grantBurnForIntercept(minion: MinionId, once?: { payer?: SeatId; source: string }): void {
    const af = this.action();
    if (!af) throw new Error("grantBurnForIntercept outside an action");
    // A repeatable grant held twice is the same grant; each "once" grant is
    // its own use (two Special Reports, two uses).
    if (!once && af.interceptBurnGrants.some((g) => g.minion === minion && !g.once)) return;
    af.interceptBurnGrants.push(
      once
        ? {
            minion,
            currency: once.payer === undefined ? "blood" : "pool",
            ...(once.payer === undefined ? {} : { payer: once.payer }),
            once: true,
            source: once.source,
          }
        : { minion, currency: "blood", once: false, source: "Eyes of the Wild" },
    );
  }

  /** "Once during the current action, the chosen vampire may burn 1 blood to
   *  get +1 bleed" (Pentex™ Loves You!) — one use for each lock.
   *  docs/tzimisce-design.md §8.7 */
  grantBurnForBleed(minion: MinionId, amount: number, source: string): void {
    const af = this.action();
    if (!af) throw new Error("grantBurnForBleed outside an action");
    (af.bleedBurnGrants ??= []).push({ minion, amount, source });
  }

  /** The burn that `grantBurnForBleed` allows, asked of the chosen vampire's
   *  controller while it bleeds. */
  private burnForBleedOptions(seat: SeatId): LegalOption[] {
    const af = this.action();
    if (!af || af.actionKind !== "bleed") return [];
    const m = findMinion(this.state, af.acting);
    if (!m || m.controller !== seat || m.blood < 1) return [];
    const grant = af.bleedBurnGrants?.find((g) => g.minion === m.id);
    if (!grant) return [];
    return [
      {
        id: `burn:bleed:${m.id}`,
        kind: "burnForBleed",
        label: `${m.name}: burn 1 blood for +${grant.amount} bleed (${grant.source})`,
        minion: m.id,
      },
    ];
  }

  /**
   * "They can cancel their block attempt" (Dawn Operation) — a built-in
   * option in the blocking seat's own impulse, beside the burn-for-
   * intercept option that established this shape.
   *
   * The card says "if a **vampire** is currently attempting to block", so
   * an ally blocker has no way out. The blocker can also have left play
   * while the attempt was open, hence `findMinion`.
   */
  /**
   * "Their controller can burn N pool to cancel this card as it is
   * played" (Golconda: Inner Peace) — a cancel paid in POOL, by a
   * Methuselah, with no card involved.
   *
   * Built-in rather than a ChoiceFrame for the Dawn Operation reason: the
   * as-played window already cycles every seat, so the payer is already
   * being asked and a frame would interrupt a decision they were about to
   * get anyway. docs/cross-table-masters-design.md §2
   */
  private payToCancelOptions(cp: CardPlayFrame, seat: SeatId): LegalOption[] {
    const p = cp.payToCancel;
    // "ANY Methuselah can cancel this card" (Personal Involvement) — the
    // as-played window already cycles every seat, so each is offered it.
    if (!p || cp.canceled || (p.seat !== "any" && seat !== p.seat)) return [];
    // "They can DISCARD TWO COMBAT CARDS to cancel this card as it is
    // played" (Target Vitals) — the same gate with a different currency,
    // one option per pair (docs/round-end-design.md §3).
    if (p.discardCombatCards) {
      const hand: CardInstance[] = getSeat(this.state, seat).hand.filter(
        (c) => this.registry[c.name]?.isCombatCard,
      );
      const out: LegalOption[] = [];
      // One option per PAIR, the `combinations()` shape — the player
      // chooses which two go, rather than the engine choosing for them.
      const pairs: CardInstance[][] = [];
      const pick = (start: number, acc: CardInstance[]): void => {
        if (acc.length === p.discardCombatCards) {
          pairs.push([...acc]);
          return;
        }
        for (let i = start; i < hand.length; i++) {
          acc.push(hand[i]!);
          pick(i + 1, acc);
          acc.pop();
        }
      };
      pick(0, []);
      for (const pair of pairs) {
        out.push({
          id: `cancelpay:${cp.card.id}:${pair.map((c) => c.id).join(",")}`,
          kind: "payToCancel",
          label: `Discard ${pair.map((c) => c.name).join(" + ")} to cancel ${cp.card.name}`,
          pool: 0,
          params: { discard: pair.map((c) => c.id).join(",") },
        });
      }
      return out;
    }
    // "The blocking minion can burn N blood or life" (Crocodile's Tongue):
    // the minion must have it. An ally may pay its last life — the cancel
    // stands and the attempt then fails with nobody blocking.
    if (p.minionBlood) {
      const payer = findMinion(this.state, p.minionBlood.minion);
      if (!payer || payer.blood < p.minionBlood.amount) return [];
      const what = payer.kind === "ally" ? "life" : "blood";
      return [
        {
          id: `cancelpay:${cp.card.id}`,
          kind: "payToCancel",
          label: `${payer.name} burns ${p.minionBlood.amount} ${what} to cancel ${cp.card.name}`,
          pool: 0,
        },
      ];
    }
    // The pool must cover the payment, the last of it included: that is
    // legal and ousts the seat (p. 9, p. 44; owner ruling 2026-12-05), the
    // same gate every master's own cost uses.
    if (getSeat(this.state, seat).pool < p.pool) return [];
    return [
      {
        id: `cancelpay:${cp.card.id}`,
        kind: "payToCancel",
        label: `Burn ${p.pool} pool to cancel ${cp.card.name}`,
        pool: p.pool,
        ...(p.harms ? { harms: p.harms } : {}),
      },
    ];
  }

  private cancelBlockOptions(ba: BlockAttemptFrame, seat: SeatId): LegalOption[] {
    if (!ba.mayCancel || ba.cancelled || seat !== ba.blockerSeat) return [];
    const m = findMinion(this.state, ba.blocker);
    if (!m) return [];
    return [
      {
        id: `cancelblock:${ba.blocker}`,
        kind: "cancelBlock",
        label: `${m.name}: cancel the block attempt`,
        minion: ba.blocker,
      },
    ];
  }

  /** Into Thin Air's burn, offered to the acting Methuselah during a block
   *  attempt by an ally or a vampire younger than the actor, only while
   *  the blocker's intercept meets the stealth (p. 26: stealth and
   *  intercept only when needed). docs/malkavian-design.md §6.2 */
  private penaltyBurnOptions(ba: BlockAttemptFrame, seat: SeatId): LegalOption[] {
    const af = this.action();
    if (!af || seat !== af.actingSeat) return [];
    const grant = (af.interceptPenaltyGrants ?? []).find((g) => g.minion === af.acting);
    if (!grant) return [];
    const actor = findMinion(this.state, af.acting);
    const blocker = findMinion(this.state, ba.blocker);
    if (!actor || !blocker || actor.blood < 1) return [];
    const allyOrYounger =
      blocker.kind === "ally" ||
      (blocker.kind === "vampire" && actor.kind === "vampire" && capacityOf(blocker) < capacityOf(actor));
    if (!allyOrYounger) return [];
    if (currentIntercept(this.state, ba.actionId, ba.blocker) < currentStealth(this.state, ba.actionId)) {
      return [];
    }
    return [
      {
        id: `penalty:intercept:${ba.blocker}`,
        kind: "burnForPenalty",
        label: `${actor.name}: burn 1 blood to give ${blocker.name} −1 intercept (${grant.source})`,
        minion: ba.blocker,
      },
    ];
  }

  /** Built-in "burn 1 for +1 intercept" options during a block attempt, for
   *  a granted blocker whose intercept still falls short (p. 26). */
  private burnForInterceptOptions(ba: BlockAttemptFrame, seat: SeatId): LegalOption[] {
    const af = this.action();
    if (!af) return [];
    // The blocker can have left play since the attempt began (an ally that
    // paid its last life), and an option enumerator must be total.
    const m = findMinion(this.state, ba.blocker);
    if (!m) return [];
    if (
      currentIntercept(this.state, ba.actionId, ba.blocker) >=
      currentStealth(this.state, ba.actionId)
    ) {
      return [];
    }
    const out: LegalOption[] = [];
    const grants = af.interceptBurnGrants.filter((g) => g.minion === ba.blocker);
    // Blood: the blocker's own, so asked of the blocking seat.
    if (seat === ba.blockerSeat && m.blood >= 1 && grants.some((g) => g.currency === "blood")) {
      out.push({
        id: `burn:intercept:${ba.blocker}`,
        kind: "burnForIntercept",
        label: `${m.name}: burn 1 blood for +1 intercept`,
        minion: ba.blocker,
      });
    }
    // Pool: the granting Methuselah's. The last pool may pay it, and ousts
    // the payer (p. 44; owner, 2026-12-05).
    if (
      grants.some((g) => g.currency === "pool" && g.payer === seat) &&
      getSeat(this.state, seat).pool >= 1
    ) {
      out.push({
        id: `burn:intercept:${ba.blocker}:pool`,
        kind: "burnForIntercept",
        label: `Burn 1 pool for +1 intercept to ${m.name}`,
        minion: ba.blocker,
        currency: "pool",
      });
    }
    return out;
  }

  /** The card in play, controlled by `seat`, that holds `cardId` in its
   *  store AND lets it be played from there. A store nobody may play out
   *  of (Storage Annex) answers null, so its card cannot be played by an
   *  id alone. docs/store-plays-design.md §3 */
  private storeHolding(cardId: CardInstanceId, seat: SeatId): PermanentInPlay | null {
    for (const { entry, owner } of this.activeEntries()) {
      if (!this.registry[entry.card.name]?.storePlay) continue;
      if (owner.seat !== seat) continue;
      if ((entry.stored ?? []).some((c) => c.id === cardId)) return entry;
    }
    return null;
  }

  /** Every card in play with the owner record its hooks expect: seat-level
   *  cards and cards attached to a minion, the latter reporting their
   *  bearer. A snapshot, so a hook may burn or move entries safely. */
  private allEntries(): Array<{
    entry: PermanentInPlay;
    owner: { seat: SeatId; minion: MinionId | null };
  }> {
    const out: Array<{
      entry: PermanentInPlay;
      owner: { seat: SeatId; minion: MinionId | null };
    }> = [];
    for (const s of this.state.seats) {
      for (const p of [...s.permanents]) {
        out.push({ entry: p, owner: { seat: p.controller ?? s.id, minion: null } });
      }
      for (const m of [...s.minions]) {
        for (const p of [...m.attached]) {
          out.push({ entry: p, owner: { seat: p.controller ?? s.id, minion: m.id } });
        }
      }
    }
    return out;
  }

  /** The entries whose text works: every loop that calls a card's hooks
   *  walks this one. A retainer that has lost its abilities (Stanislava) is
   *  still in play, so a search for a card by its ID uses `allEntries`.
   *  docs/anarchs-design.md §8.3 */
  private activeEntries(): ReturnType<VtesEngine["allEntries"]> {
    return this.allEntries().filter(({ entry }) => entry.silenced === undefined);
  }

  /** Notify in-play cards that a minion is about to leave the ready
   *  region (docs/granted-rush-design.md §6). Fired before the burn or
   *  torpor event so the minion, its controller and its attached cards
   *  are all still readable. */
  private notifyLeaveReady(minion: MinionId, how: "burned" | "torpor" | "removed"): void {
    const m = findMinion(this.state, minion);
    if (!m) return;
    this.fbiAllyBurn(m, how);
    const info = { minion, controller: m.controller, how, combat: this.combatLeft(minion) };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onLeaveReady?.(entry, owner, info, this);
    }
  }

  /** The combat `minion` is leaving, if any: the live combat frame, or —
   *  for a vampire that went to torpor through the Minor Boon window and
   *  arrives after its combat ended — the opponent captured when it went.
   *  docs/x-cost-investments-design.md §3.2 */
  private combatLeft(minion: MinionId): { opponent: MinionId; opponentSeat: SeatId } | null {
    const pending = findMinion(this.state, minion)?.torporPending;
    if (pending) {
      if (pending.other === null) return null;
      const seat = pending.otherSeat ?? findMinion(this.state, pending.other)?.controller ?? null;
      return seat === null ? null : { opponent: pending.other, opponentSeat: seat };
    }
    const cf = this.combatFrame();
    if (!cf) return null;
    if (cf.acting === minion) return { opponent: cf.opposing, opponentSeat: cf.opposingSeat };
    if (cf.opposing === minion) return { opponent: cf.acting, opponentSeat: cf.actingSeat };
    return null;
  }

  /**
   * "If an ALLY is burned in combat with an acting vampire, add 1 counter
   * to this card and inflict N unpreventable environmental damage on the
   * acting vampire after the combat ends. If this card has M counters,
   * burn it" (FBI Special Affairs Division).
   *
   * Hung on `notifyLeaveReady`, which fires BEFORE the minion is removed —
   * so the leaver can still be read, which is the only way to know it was
   * an ally. Two of the three rulings fall out of the frame rather than
   * needing code: *"does not trigger if the ally is considered the ACTING
   * minion"* [ANK 20180913-2] is `cf.opposing === leaver`, and *"does
   * trigger if the ally burns by himself at the end of combat"*
   * [LSJ 20100527] follows from asking about the burn rather than about
   * damage. docs/counter-clock-events-design.md §3
   */
  private fbiAllyBurn(leaver: MinionState, how: "burned" | "torpor" | "removed"): void {
    if (how !== "burned" || leaver.kind !== "ally") return;
    const cf = this.combatFrame();
    if (!cf || cf.opposing !== leaver.id) return;
    const acting = findMinion(this.state, cf.acting);
    if (!acting || acting.kind !== "vampire") return;
    for (const s of this.state.seats) {
      for (const p of [...s.permanents]) {
        const rule = p.statics.allyBurnedInCombat;
        if (!rule) continue;
        this.addCounters(p.card.id, 1);
        (cf.damageAfterCombat ??= []).push({ minion: acting.id, amount: rule.damage });
        if ((p.counters ?? 0) >= rule.burnAt) this.burnPermanent(p.card.id);
      }
    }
  }

  /** Notify in-play cards that every Methuselah has declined to block, so
   *  the action is going through (Spying Mission —
   *  docs/last-equipment-modifiers-design.md §6). */
  private notifyBlocksDeclined(af: ActionFrame): void {
    const info = {
      actionId: af.actionId,
      acting: af.acting,
      actingSeat: af.actingSeat,
      actionKind: af.actionKind,
      target: af.target,
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onBlocksDeclined?.(entry, owner, info, this);
    }
  }

  /** Notify in-play cards that a minion performed an action, whatever its
   *  result: resolved or canceled. docs/anarchs-design.md §8.7 */
  private notifyActionPerformed(af: ActionFrame, success: boolean): void {
    const info = {
      actionId: af.actionId,
      success,
      canceled: af.canceled === true,
      acting: af.acting,
      actingSeat: af.actingSeat,
      actionKind: af.actionKind,
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onActionPerformed?.(entry, owner, info, this);
    }
  }

  /** Notify in-play cards that an action resolved, win or lose (the
   *  archetypes — docs/archetypes-design.md §2). */
  private notifyActionResolved(af: ActionFrame, success: boolean): void {
    const info = {
      actionId: af.actionId,
      success,
      acting: af.acting,
      actingSeat: af.actingSeat,
      actionKind: af.actionKind,
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onActionResolved?.(entry, owner, info, this);
    }
    // "Burn this card after resolving this vampire's action" (Enrage
    // superior) — whatever the outcome, and never on the action that put
    // the card there: played on its own acting vampire, it would otherwise
    // burn on its own resolution. A card cancelled as it was played opened
    // no action, so it never reaches here [LSJ 20090208].
    const actor = findMinion(this.state, af.acting);
    const spent = (actor?.attached ?? [])
      .filter((p) => p.statics.burnAfterBearerAction && p.card.id !== af.card?.instance.id)
      .map((p) => p.card.id);
    for (const id of spent) {
      if (this.findEntry(id)) this.burnPermanent(id);
    }
    this.burnDiablerieTrophies(af.diablerists ?? []);
  }

  /**
   * "After combat ends, <do X>" (docs/after-combat-ends-design.md §2).
   * Runs after the frame has POPPED — the captured frame still reads
   * fine, and a rider that raises a ChoiceFrame would otherwise be eaten
   * by the combat's own pop (the lesson `notifyCombatEnded` taught).
   */
  private applyAfterCombatRiders(cf: CombatFrame): void {
    for (const r of cf.afterCombatEnds) {
      switch (r.kind) {
        case "gainBlood": {
          // "Opposing vampire gains 1 blood (EVEN AT LONG RANGE)" (Mercy for
          // the Weak) — no range condition, unlike the `damage` rider below,
          // and a total read because the recipient can have left play during
          // the combat. docs/after-combat-payoffs-design.md §2
          const who = findMinion(this.state, r.minion);
          if (!who) break;
          this.emit({ type: "BloodGained", minion: r.minion, amount: r.amount });
          break;
        }
        case "burnBlood": {
          // "The opposing minion burns 1 blood or life after combat ends
          // (even at long range)" (Oubliette): no range read. One that has
          // left play, or has none left, burns nothing; an ally's last life
          // burns the ally in the settle sweep.
          const who = findMinion(this.state, r.minion);
          const n = Math.min(r.amount, who?.blood ?? 0);
          if (n > 0) this.emit({ type: "BloodBurned", minion: r.minion, amount: n });
          break;
        }
        case "damage": {
          // "…if the range is close" means the range as combat ENDED,
          // which is what the captured frame holds.
          if (r.closeRangeOnly && cf.range !== "close") break;
          const victim = r.source === cf.acting ? cf.opposing : cf.acting;
          const struck = findMinion(this.state, victim);
          if (!struck) break;
          // Damage after combat that comes from the opposing minion's
          // strike is still reduced (Nephandus, [LSJ 20080630]) — the same
          // read the in-combat chokepoint makes.
          // "If any damage from this strike is successfully inflicted … they
          // take +2 damage from this strike" (Target Vitals on Riposte): with
          // the strike's own, before the one reduction, as in combat.
          const aimed = (r.aims ?? []).reduce((n, a) => n + (a.damage ?? 0), r.amount);
          const amount = Math.max(0, aimed - opposingDamageReductionOf(struck));
          if (amount === 0) break;
          // Immune to its source (Carolina Vález): inflicted unsuccessfully
          // (p. 32), through the helper the in-combat chokepoint asks.
          if (immuneToDamage(this.state, struck, r.source)) {
            this.emit({ type: "DamageImmune", minion: victim, amount, source: r.source });
            break;
          }
          // Unpreventable needs no modelling: there is no combat frame
          // left, so there is no prevention window (Daring the Dawn).
          this.applyResolvedDamage({
            minion: victim,
            amount,
            source: r.source,
            // Selena: damage from a werewolf is aggravated wherever it is
            // made — the same helper the chokepoint reads.
            aggravated: damageAggravatedAgainst(this.state, struck, r.source),
          });
          // What else an aim does when the damage is inflicted. Only the
          // weapon outlives the combat (Target Hand): "this round" and a next
          // round are over, and the strength and the moves barred "this
          // action" are kept on the combat (docs/aim-design.md §7).
          for (const a of r.aims ?? []) this.askAimedWeapon(a, victim);
          break;
        }
        case "stun": {
          // "…if the range is close" is the range as combat ENDED, read
          // off the captured frame, exactly as the damage rider does.
          if (r.closeRangeOnly && cf.range !== "close") break;
          this.stun(r.source === cf.acting ? cf.opposing : cf.acting);
          break;
        }
        case "burnCard": {
          // "Burn this card at the end of combat" (Trap). Total: the card
          // may have been burned by something else in the meantime.
          if (this.allEntries().some((e) => e.entry.card.id === r.cardId)) {
            this.burnPermanent(r.cardId);
          }
          break;
        }
        case "returnStoredBlood": {
          // "Move ALL the blood from this card to the opposing vampire
          // and burn this card" (Morbidity). The card burns either way:
          // the recipient can have been burned during the combat, which
          // is the case the card is written for.
          const found = this.allEntries().find((e) => e.entry.card.id === r.cardId);
          if (!found) break;
          const held = found.entry.counters ?? 0;
          const to = findMinion(this.state, r.to);
          if (held > 0 && to) {
            this.emit({ type: "CountersChanged", cardId: r.cardId, delta: -held });
            this.emit({ type: "BloodGained", minion: to.id, amount: held });
          }
          this.burnPermanent(r.cardId);
          break;
        }
        case "halfStoredBlood": {
          // "Move half the blood rounded up from this card to this vampire
          // and burn this card" (Darkness Within). The rest goes to the bank
          // with the card, and so does all of it without the vampire.
          const found = this.allEntries().find((e) => e.entry.card.id === r.cardId);
          if (!found) break;
          const half = Math.ceil((found.entry.counters ?? 0) / 2);
          if (half > 0 && findMinion(this.state, r.to)) {
            this.emit({ type: "CountersChanged", cardId: r.cardId, delta: -half });
            this.emit({ type: "BloodGained", minion: r.to, amount: half });
          }
          this.burnPermanent(r.cardId);
          break;
        }
        case "attachSelf": {
          if (!findMinion(this.state, r.minion)) break;
          this.putPermanentInPlay({
            card: { id: r.cardId, name: r.name },
            seat: r.seat,
            attachTo: r.minion,
            statics: {},
            tags: [r.name, "burnForStealth"],
          });
          break;
        }
        case "outcome": {
          this.applyOutcomeRider(cf, r);
          break;
        }
        case "burnWindow": {
          // "…the opposing minion burns 1 blood or life after combat ends
          // (even at long range)" (Oubliette by hand, §14.13): the card's
          // own window, for its player, above whatever the combat returns
          // to, so it is asked before the action goes on. No range read. A
          // minion that left play in the combat, or has no blood or life
          // left, has nothing to burn: no window.
          const m = findMinion(this.state, r.minion);
          if (!m || m.blood <= 0) break;
          if (this.state.seats.find((s) => s.id === r.seat)?.ousted !== false) break;
          this.raiseChoice({
            seat: r.seat,
            cardName: r.name,
            cardId: r.cardId,
            key: r.key,
            params: { ...r.params },
            optional: false,
          });
          break;
        }
        case "continueAction": {
          // "…continue the action as if unblocked, with +N stealth."
          // Returns to state A, not C: the card grants stealth "even if
          // not yet needed", which is only worth anything while somebody
          // may still block (design §3 — a reading, flagged for review).
          //
          // Queued only as its combat-ends strike resolved (hand play
          // §14.17.2). The actor must still be READY: a vampire in torpor
          // "can perform no action" (p. 34), and "if the acting minion is
          // not ready after the combat, then the action ends" (Yawp Court
          // [LSJ 20060902]; owner, §14.17.7 question 3). If not, nothing is
          // paid (Form of Mist's 1 blood), no stealth is added, and the
          // action stays blocked, so it fails.
          //
          // "If this vampire was blocked": the rider is queued only for the
          // blocked actor (`blockedActionOf`, §14.17.12); asked again here
          // as a backstop, so a blocker's rider never continues the action.
          const af = this.action();
          if (!af || af.step !== "blocked" || af.acting !== r.minion) break;
          const m = findMinion(this.state, r.minion);
          if (!m || !isReady(m) || m.blood < r.bloodCost) break;
          if (r.bloodCost > 0) {
            this.emit({ type: "BloodBurned", minion: r.minion, amount: r.bloodCost });
          }
          af.blockedBy = null;
          af.step = "A";
          cycleRewind(af.cycle);
          if (r.stealth > 0) {
            this.emit({
              type: "StealthModified",
              actionId: af.actionId,
              delta: r.stealth,
              source: "Form of Mist",
            });
          }
          break;
        }
      }
    }
  }

  /**
   * "At the end of that combat, if <who is still standing>, <payoff>"
   * (Abuse of Power, Pillars Fall, Hunting the Beast).
   *
   * Read off the CAPTURED frame, which outlives its place on the stack —
   * the rider runs after the combat's own `pop()`, or a ChoiceFrame it
   * raises would be eaten by that pop (the archetypes lesson). Every
   * survivor question goes through `findMinion`: a combatant burned during
   * the combat is the case these cards exist for, not an edge case.
   * docs/rush-outcome-design.md §2
   */
  private applyOutcomeRider(
    cf: CombatFrame,
    r: Extract<AfterCombatRider, { kind: "outcome" }>,
  ): void {
    const other = r.actor === cf.acting ? cf.opposing : cf.acting;
    const actorReady = (() => {
      const m = findMinion(this.state, r.actor);
      return !!m && isReady(m);
    })();
    const otherM = findMinion(this.state, other);
    const otherReady = !!otherM && isReady(otherM);
    const holds =
      r.when === "oneCombatantReady"
        ? actorReady !== otherReady
        : r.when === "opposingNotReady"
          ? !otherReady
          : // "If the acting vampire is STILL READY" (Yawp Court) — the
            // mirror, and the only condition that fires on a FAILURE.
            r.when === "opposingStillReady"
            ? otherReady
            : // "If he or she does so" (Monomancy): only the card's own
              // offer counts, never another way of ending combat
              // [RTR 20020501].
              r.when === "opposingTookEnd"
              ? cf.opposingMayEnd?.taken === true
              : actorReady && !otherReady;
    const e = r.effect;
    if (!holds) {
      // A card held back for a possible attachment goes to the ash heap
      // after all when the condition misses (p. 27) — see the `entered`
      // suppression at action resolution.
      if (e.kind === "attachToActor" || e.kind === "attachToOpposing") {
        this.emit({ type: "CardBurned", cardId: r.cardId, name: r.name, seat: r.seat });
      }
      return;
    }
    switch (e.kind) {
      case "selfDamage": {
        // "…takes N ENVIRONMENTAL damage" — `source: null` is what
        // environmental has meant since Daring the Dawn, and the combat
        // is over, so this goes through the shared resolution path
        // rather than a pending-damage queue that no longer exists.
        if (!actorReady) return;
        this.applyResolvedDamage({
          minion: r.actor,
          amount: e.amount,
          source: null,
          aggravated: false,
        });
        return;
      }
      case "burnOpposingControllerPool": {
        // "The controller of the opposing minion" — read off the minion
        // if it is still there, else off the frame, since a burned
        // combatant still had a controller when the combat began.
        const seat = otherM?.controller ?? (other === cf.acting ? cf.actingSeat : cf.opposingSeat);
        if (getSeat(this.state, seat).ousted) return;
        this.emit({ type: "PoolBurned", seat, amount: e.amount });
        return;
      }
      case "attachToActor": {
        // "A vampire can have only one <card>" — the tag carries the name.
        const actor = actorReady ? getMinion(this.state, r.actor) : null;
        if (!actor || actor.attached.some((p) => p.tags.includes(r.name))) {
          this.emit({ type: "CardBurned", cardId: r.cardId, name: r.name, seat: r.seat });
          return;
        }
        // "You CAN put this card on this acting vampire" — a choice, not
        // an auto-take (§4). NOT optional: declining an optional frame
        // pops it without calling applyChoice, and the card would then
        // never be burned (the library-search lesson). "Decline" is an
        // ordinary answer that burns it.
        this.raiseChoice({
          seat: r.seat,
          cardName: r.name,
          cardId: r.cardId,
          key: "attachOutcome",
          params: { minion: r.actor },
          optional: false,
        });
        return;
      }
      case "attachToOpposing": {
        // "…put this card on him or her; that vampire gets -1 bleed"
        // (Monomancy). Not a choice: the target chose when it ended the
        // combat. It sits on the target's vampire and stays the card's
        // player's card (p. 16), the `attachToOpponent` treatment.
        const bearer = otherM;
        if (!bearer) {
          this.emit({ type: "CardBurned", cardId: r.cardId, name: r.name, seat: r.seat });
          return;
        }
        this.putPermanentInPlay({
          card: { id: r.cardId, name: r.name },
          seat: bearer.controller,
          attachTo: bearer.id,
          statics: e.statics,
          tags: e.tags,
          controller: r.seat,
        });
        return;
      }
      case "readyGainsBlood": {
        // "…that ready vampire gains …" — EITHER combatant, the actor or
        // the target; the card names no exception (§4.3). The condition
        // has already said exactly one is ready. An ally gains nothing:
        // the card says "vampire".
        const ready = actorReady ? findMinion(this.state, r.actor) : otherM;
        if (!ready || ready.kind !== "vampire") return;
        const loser = actorReady ? other : r.actor;
        const amount = e.opposingCapacity ? this.combatantCapacity(loser) : (e.amount ?? 0);
        // The p. 5 cap is the reducer's: the excess goes back to the bank.
        if (amount > 0) this.emit({ type: "BloodGained", minion: ready.id, amount });
        return;
      }
      case "bloodToUncontrolled": {
        const seat = getSeat(this.state, r.seat);
        const targets = seat.uncontrolled.filter(
          (u) => e.clan === undefined || u.card.clan === e.clan,
        );
        if (targets.length === 0) return;
        if (targets.length === 1) {
          // Exactly one recipient: no question to ask (Brujah Debate).
          this.emit({
            type: "UncontrolledBloodAdded",
            seat: r.seat,
            minion: targets[0]!.card.id,
            amount: e.amount,
          });
          return;
        }
        this.raiseChoice({
          seat: r.seat,
          cardName: r.name,
          cardId: r.cardId,
          key: "bloodToUncontrolled",
          params: { amount: String(e.amount), ...(e.clan ? { clan: e.clan } : {}) },
          optional: false,
        });
        return;
      }
    }
  }

  /** "…the opposing vampire's capacity" (Games of Instinct), asked after
   *  the combat — when that vampire may have been BURNED in it. In play, it
   *  is the derived capacity; burnt, it is the one its ash-heap entry
   *  recorded as it left (docs/ash-heap-resource-design.md §2). */
  private combatantCapacity(id: MinionId): number {
    const m = findMinion(this.state, id);
    if (m) return capacityOf(m);
    for (const s of this.state.seats) {
      const card = (s.ashHeap ?? []).find((c) => c.id === id && c.crypt);
      if (card) return card.capacity ?? 0;
    }
    return 0;
  }

  /** Notify in-play cards that a combat ended (Monster). */
  private notifyCombatEnded(cf: CombatFrame): void {
    const info = {
      acting: cf.acting,
      opposing: cf.opposing,
      rounds: cf.round,
      burnedByStrike: cf.burnedByStrike ?? [],
      rushBy: cf.rushBy ?? null,
      leftReady: cf.leftReady ?? [],
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onCombatEnded?.(entry, owner, info, this);
    }
  }

  /** A strike resolved (Creep Show). A minion who is gone by now neither
   *  strikes nor is struck — the `inflict` rule. */
  private notifyStrikeResolved(cf: CombatFrame, side: "acting" | "opposing", strike: Strike): void {
    const striker = side === "acting" ? cf.acting : cf.opposing;
    const opposing = side === "acting" ? cf.opposing : cf.acting;
    if (!findMinion(this.state, striker)) return;
    const info = { striker, opposing, strike };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onStrikeResolved?.(entry, owner, info, this);
    }
  }

  /**
   * Does the other side's dodge cancel this strike's effects on the dodging
   * minion (p. 33)? THE ONE question, for damage, riders and weapon
   * nullification alike. Not when the strike "cannot be dodged" (Dust Up,
   * docs/last-combat-design.md §1), when the STRIKER's cannot (Aggressive
   * Corpse, docs/library-audit.md §2), or when theirs cannot THIS ROUND
   * (Sanguinary Wind, docs/round-sequencing-design.md §3). The last two are
   * read here rather than stamped on the Strike: hand, weapon and granted
   * strikes are built at five sites, and a flag every site must remember is
   * one a sixth will forget.
   */
  private strikeDodged(cf: CombatFrame, from: "acting" | "opposing", strike: Strike): boolean {
    const answer = from === "acting" ? cf.strikes.opposing : cf.strikes.acting;
    if (!answer?.dodge || strike.undodgeable) return false;
    if (cf.strikesUndodgeableRound?.[from]) return false;
    const striker = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
    return !striker?.attached.some((p) => p.statics.strikesUndodgeable);
  }

  /**
   * The after-combat riders a strike queues as it RESOLVES
   * (`Strike.ridersOnResolve`, hand play §14.13, §14.17.2). Asked at the two
   * places a strike resolves, so a strike that never does (the other side's
   * combat ends, a striker gone, a combatant not ready, p. 30) queues
   * nothing. A dodge "only cancels effects that are directed at the dodging
   * minion" (p. 33), so it is asked PER RIDER: one in `ON_OPPOSING_MINION`
   * is dropped ("if the strike is dodged, no blood is burned", Oubliette
   * [LSJ 19980526] [RTR 20041202]; Catatonic Fear, Kiss of Cathari
   * [LSJ 20070124]), and one on the striker or the action (`continueAction`,
   * `attachSelf`) is still queued. One rider per card per combat: a card
   * already queued is not queued twice.
   */
  private queueStrikeRiders(cf: CombatFrame, side: "acting" | "opposing", strike: Strike): void {
    const riders = strike.ridersOnResolve;
    if (!riders?.length) return;
    if (!findMinion(this.state, side === "acting" ? cf.acting : cf.opposing)) return;
    const dodged = this.strikeDodged(cf, side, strike);
    for (const r of riders) {
      if (dodged && ON_OPPOSING_MINION.has(r.kind)) continue;
      if (
        r.kind === "burnWindow" &&
        cf.afterCombatEnds.some((q) => q.kind === "burnWindow" && q.cardId === r.cardId)
      ) {
        continue;
      }
      if (r.kind !== "damage" || !r.ofStrike) {
        cf.afterCombatEnds.push(r);
        continue;
      }
      // The strike's own damage, done after combat (Riposte): what adds to a
      // strike's damage is read now, as for any strike, and its aims go with it.
      cf.afterCombatEnds.push({
        ...r,
        amount: r.amount + this.strikeBonusOf(cf, side, strike) + this.bonusVsNonMortalAlly(cf, side),
        aims: [...(cf.aimRiders?.[side] ?? [])],
      });
    }
  }

  /** Notify in-play cards that a block was declared, before the attempt
   *  resolves (Rebel). */
  private notifyBlockDeclared(af: ActionFrame, blocker: MinionId): void {
    // The attempt is a fact of the action from here on, failed or not
    // (Blessing of Chaos [LSJ 20080818]).
    (af.blockAttempters ??= []).push(blocker);
    const info = {
      actionId: af.actionId,
      blocker,
      acting: af.acting,
      actingSeat: af.actingSeat,
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onBlockDeclared?.(entry, owner, info, this);
    }
  }

  /** Notify in-play cards that a combatant left the ready region (Dead
   *  Pool) — `other` is the surviving combatant, if this combat has one;
   *  `by` the combatant whose strike sent it, if it was one (Sociopath). */
  private notifyCombatLeave(minion: MinionId, by: MinionId | null = null): void {
    const other = this.combatOpponentOf(minion);
    if (other === null) return;
    // On the frame, for whoever asks once the combat is over (Sociopath).
    const cf = this.combatFrame();
    if (cf) (cf.leftReady ??= []).push({ minion, by });
    this.fireCombatLeave(minion, other, by);
  }

  /** The other combatant, if `minion` is fighting right now. */
  private combatOpponentOf(minion: MinionId): MinionId | null {
    const cf = this.combatFrame();
    if (!cf) return null;
    return cf.acting === minion ? cf.opposing : cf.opposing === minion ? cf.acting : null;
  }

  /** The combat-leave hooks themselves, apart from reading the combat —
   *  a vampire that was GOING to torpor arrives after its combat is over,
   *  and the opponent it left was captured when it went (Minor Boon's
   *  window, docs/boons-design.md §4). */
  private fireCombatLeave(minion: MinionId, other: MinionId, by: MinionId | null): void {
    const info = { leaver: minion, other, by };
    // `allEntries()`, not `seat.permanents`: this read only seat-level
    // cards, so Egidia Arrú's drain — a crypt ability, and every crypt
    // ability is attached — never fired. The bug `onBleedSuccess` and
    // `onAnyUnlock` had before it. docs/archetypes-design.md §7
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onCombatLeave?.(entry, owner, info, this);
    }
  }

  /** Has something barred the minion attempting to block from blocking since
   *  the attempt began ("vampires cannot block this action", Daring the
   *  Dawn)? "If the block attempt becomes illegal, the block attempt fails"
   *  [LSJ 20080326]. docs/block-restrictions-design.md */
  private attemptBarred(ba: BlockAttemptFrame): boolean {
    const af = this.action();
    const blocker = findMinion(this.state, ba.blocker);
    return af !== null && blocker !== null && !mayBlock(this.state, af, blocker);
  }

  private resolveBlockAttempt(ba: BlockAttemptFrame): void {
    const af = this.action();
    if (!af) throw new Error("block attempt without an action");
    this.pop();
    if (ba.cancelled) {
      // WITHDRAWN, not failed. The blocker is not locked (locking follows
      // a successful block, p. 25) and is NOT added to `cannotBlock`:
      // only a Methuselah's decision to make no further attempts is final,
      // and cancelling is not that decision.
      this.emit({ type: "BlockAttemptCancelled", actionId: ba.actionId, blocker: ba.blocker });
      // "The action ends (unsuccessfully)" cancels the attempt AND ends
      // the action (Change of Target). The attempt frame outlives that
      // op, so without this guard it would reset the ended action back to
      // state A and the bleed would resolve after all.
      if (af.step === "blocked") return;
      af.step = "A";
      cycleRewind(af.cycle);
      return;
    }
    if (ba.asIfUnblocked) {
      // "The action resolves as if unblocked INSTEAD" (Lesser Boon): not a
      // success and not a failure. No `BlockSucceeded`, so nothing reading
      // a successful block sees one [RTR 20080808]; the blocker is not
      // locked, since that lock is a consequence of the success (p. 27).
      // "Resolves", not "continues": the block window is over, so the
      // action goes to state C — the A→C transition `settle` makes, hooks
      // and all, because from here it is going through.
      // docs/boons-design.md §2
      af.step = "C";
      cycleRewind(af.cycle);
      this.notifyBlocksDeclined(af);
      return;
    }
    if (ba.forceFail) {
      // "Their block attempt fails, and they cannot attempt to block this
      // action again" (Enchanting Gaze). Does not lock the blocker.
      this.emit({ type: "BlockFailed", actionId: ba.actionId, blocker: ba.blocker });
      if (!af.blockRestrictions.cannotBlock.includes(ba.blocker)) {
        af.blockRestrictions.cannotBlock.push(ba.blocker);
      }
      // "…the blocking minion's CONTROLLER cannot attempt to block this
      // action again" (Crocodile's Tongue).
      if (ba.barSeatOnFail) {
        const bars = af.blockRestrictions.cannotBlockSeats ?? [];
        if (!bars.includes(ba.blockerSeat)) af.blockRestrictions.cannotBlockSeats = [...bars, ba.blockerSeat];
      }
      af.step = "A";
      cycleRewind(af.cycle);
      return;
    }
    // The blocker can leave play while the attempt is still open (burned
    // by a card played in the same window). There is then nobody blocking:
    // the attempt fails and the action carries on.
    if (!findMinion(this.state, ba.blocker)) {
      this.emit({ type: "BlockFailed", actionId: ba.actionId, blocker: ba.blocker });
      af.step = "A";
      cycleRewind(af.cycle);
      return;
    }
    if (!this.attemptBarred(ba) && blockWouldSucceed(this.state, ba.actionId, ba.blocker)) {
      // Two simultaneous consequences (p. 27): lock the blocker, enter
      // combat. The action is blocked; its cost is never paid.
      this.emit({ type: "BlockSucceeded", actionId: ba.actionId, blocker: ba.blocker });
      // "If the attached minion is BLOCKED, they burn 1 blood or life
      // BEFORE block resolution" (Phantasmagoria superior) — ahead of the
      // two consequences p. 25 names, which is exactly where the card
      // puts it (docs/action-attachments-design.md §6).
      const actor = findMinion(this.state, af.acting);
      if (actor) {
        for (const p of actor.attached) {
          const toll = p.statics.blockedToll;
          if (!toll) continue;
          // "1 blood" excludes an ally, who has none; "1 blood or life"
          // lets them pay out of life (p. 22, the block-tax distinction).
          if (actor.kind === "ally" && toll.payWith !== "bloodOrLife") continue;
          const pay = Math.min(actor.blood, toll.amount);
          if (pay > 0) this.emit({ type: "BloodBurned", minion: actor.id, amount: pay });
        }
        // "…If that action is blocked, burn Malajit" — the same moment,
        // and only for a card that was actually SPENT on the action.
        // Locking it is how it is spent, so a locked one is a used one;
        // an untouched retainer pays nothing for a block it never
        // answered. Collected first, because burning mutates `attached`.
        for (const p of actor.attached.filter(
          (x) => x.statics.burnIfEmployerBlocked && x.locked,
        )) {
          this.burnPermanent(p.card.id);
        }
        // "Burn this card if you block this minion again" (Lesser Boon) —
        // "you" being the boon's controller, and "block" a successful one.
        for (const p of actor.attached.filter(
          (x) => x.statics.burnIfBlockedByController && x.controller === ba.blockerSeat,
        )) {
          this.burnPermanent(p.card.id);
        }
        // "When a vampire with capacity less than X is blocked WHILE
        // HUNTING, where X is the number of counters on this card, burn
        // that vampire and all the counters on this card" (Dr. Marisa
        // Fletcher, CDC). A triggered effect of a successful block, which
        // is why it sits beside the tolls [ANK 20220116].
        if (af.actionKind === "hunt" && actor.kind === "vampire") {
          for (const s of this.state.seats) {
            for (const p of [...s.permanents]) {
              if (!p.statics.blockedHuntBurn) continue;
              if (capacityOf(actor) >= (p.counters ?? 0)) continue;
              this.addCounters(p.card.id, -(p.counters ?? 0));
              this.burnMinion(actor.id);
            }
          }
        }
        // The mirror: "the BLOCKING MINION'S CONTROLLER burns 1 pool before
        // block resolution" (Terrifying Visage). Same moment, other side of
        // the block, and paid in pool — hence its own static rather than a
        // payer flag on the one above (docs/path-cards-design.md §3).
        const blockerMinion = findMinion(this.state, ba.blocker);
        if (blockerMinion) {
          for (const p of actor.attached) {
            const toll = p.statics.blockedPoolToll;
            if (!toll) continue;
            // A penalty, not a price: a Methuselah with less pool than the
            // toll pays what they have rather than being barred.
            const owed = Math.min(
              getSeat(this.state, blockerMinion.controller).pool,
              toll.amount,
            );
            if (owed > 0) {
              this.emit({ type: "PoolBurned", seat: blockerMinion.controller, amount: owed });
            }
          }
          // "Any VAMPIRE blocking Dónal burns 1 blood (before combat
          // begins, if any)" — the blocker itself, in blood, on a
          // SUCCESSFUL block. Not a toll: "an empty blocking vampire may
          // still block" [TOM 19951215-1], and it burns "immediately upon
          // successfully blocking … regardless of whether combat begins"
          // [RTR 19960530]. docs/brujah-camarilla-design.md §8
          if (blockerMinion.kind === "vampire") {
            for (const p of actor.attached) {
              const owed = Math.min(blockerMinion.blood, p.statics.blockerBurnsBlood ?? 0);
              if (owed > 0) this.emit({ type: "BloodBurned", minion: blockerMinion.id, amount: owed });
            }
          }
        }
      }
      this.lockBlockerForBlocking(ba.blocker, af.acting);
      af.blockedBy = ba.blocker;
      af.wasBlocked = true;
      af.step = "blocked";
      // "If this vampire blocks, put this card on the acting minion; you
      // still control it" (Melange) — a seat-level permanent of the blocker,
      // tagged with the actor it sits on. A card with its own clause for the
      // minion (Darksight) is on the minion itself. Either one waits in the
      // ash heap, and does nothing if it has left it [ANK 20220805].
      for (const a of af.attachOnBlock) {
        if (a.blocker !== ba.blocker) continue;
        if (!this.state.seats.some((s) => s.ashHeap?.some((c) => c.id === a.cardId))) continue;
        if (a.stealthWhenBleeding !== undefined) {
          const bearer = findMinion(this.state, af.acting);
          if (!bearer) continue;
          this.putPermanentInPlay({
            card: { id: a.cardId, name: a.cardName },
            seat: bearer.controller,
            attachTo: bearer.id,
            statics: { stealthWhenBleeding: { amount: a.stealthWhenBleeding, vampire: a.blocker, seat: a.seat } },
            tags: [a.cardName],
            controller: a.seat,
          });
          continue;
        }
        this.emit({
          type: "PermanentEnteredPlay",
          seat: a.seat,
          cardId: a.cardId,
          name: a.cardName,
          attachedTo: null,
          statics: {},
          tags: [a.cardName, `melangeOn:${af.acting}`],
        });
      }
      // A card that prints the same clause takes the same branch (Recure of
      // the Homeland, Rapid Healing, Regeneration): one path, not two.
      if (af.actionKind === "leaveTorpor" || af.blockedAsTorpor) {
        // A blocked leave-torpor causes no combat — torpor vampires
        // cannot fight (p. 24). If the blocker is a vampire, its
        // controller may diablerise the acting torpor vampire; either way
        // the action then fails (settle resolves af.step "blocked").
        // A blocker that has left play offers no diablerie — and reading
        // it with `getMinion` would throw out of settle (p. 24 only gives
        // the opportunity to a blocking VAMPIRE, which a gone one is not).
        // A blocker that has left play offers no diablerie. Defence in
        // depth rather than a fixed live bug: `resolveBlockAttempt`
        // already fails an attempt whose blocker is gone, so the success
        // path below is not reached today — but p. 24 gives the
        // opportunity to a blocking VAMPIRE, and a gone one is not that.
        const blocker = findMinion(this.state, ba.blocker);
        // Diablerie needs a victim in torpor (p. 23): an actor who has left
        // torpor mid-action (the [ANK 20220218] fizzle case) offers none,
        // and the card's "there is no combat" still holds.
        const victim = findMinion(this.state, af.acting);
        if (blocker?.kind === "vampire" && !cannotDiablerize(blocker) && victim?.inTorpor) {
          this.state.frames.push({
            kind: "diablerieOffer",
            diablerist: ba.blocker,
            victim: af.acting,
            offerSeat: ba.blockerSeat,
          });
        }
        return;
      }
      // A triggered effect of the successful block can have removed the
      // ACTING minion (Dr. Marisa Fletcher burns a blocked hunter). There
      // is then nobody to fight: the action is blocked and over, and
      // pushing a combat would read a minion that is gone.
      if (!findMinion(this.state, af.acting)) return;
      // A Tremere slave may take the blocked Tremere's place (p. 41): a
      // question to the actor's controller, asked before the combat
      // begins, so the combat it cancels never starts.
      if (this.offerSlaveSwap(af, ba.blocker, ba.blockerSeat)) return;
      this.startBlockCombat(af, ba.blocker, ba.blockerSeat);
      return;
    }
    this.failOrdinaryBlock(af, ba);
  }

  /** The combat a successful block begins (p. 27), with both sides' block
   *  riders. Its own method since 0.12.49, so a declined slave swap begins
   *  it after the question (p. 41; docs/hand-play-design.md §9.7). */
  private startBlockCombat(af: ActionFrame, blocker: MinionId, blockerSeat: SeatId): void {
    {
      this.pushCombat(af.acting, af.actingSeat, blocker, blockerSeat, null, true);
      // Lucubratio's "discard instead of locking" was raised by
      // `lockBlockerForBlocking` just before this push. It is the lock FOR
      // THE BLOCK, so it is answered before the combat, not after it: lift
      // it back above the combat frame.
      this.liftBlockLockChoice();
      // "If this vampire blocks, it gets N maneuvers/presses" (Spirit's
      // Touch) — the blocker is the opposing side of this combat.
      const rider = af.blockerCombatRiders[blocker];
      if (rider) {
        const cf = this.combatFrame();
        if (cf) {
          cf.maneuverCredits.opposing += rider.maneuver;
          cf.pressesCombat.opposing += rider.press;
          // "…1 optional maneuver or press" (Eyes of the Night superior).
          if (rider.maneuverOrPress) {
            (cf.maneuverOrPress ??= { acting: 0, opposing: 0 }).opposing += rider.maneuverOrPress;
          }
          // "If they block, neither combatant strikes the first round."
          if (rider.noStrikeFirstRound) cf.suppressStrikesRound = cf.round;
          // "Strike cards cost the acting minion +1 blood or life during
          // the resulting combat" (Ensnare a Beast superior).
          if (rider.playCostMod) cf.playCostMods.push(rider.playCostMod);
          // The blocker-side riders this cluster added
          // (docs/blocker-riders-design.md §2).
          if (rider.prevent) cf.preventCreditsFirstRound.opposing += rider.prevent;
          if (rider.noEquipment) cf.restrict.opposing.equipment = true;
          if (rider.unlockForBlood) cf.unlockForBlood.opposing = rider.unlockForBlood;
          if (rider.combatEndsStrike) cf.grantedCombatEnds.opposing = true;
        }
      }
      // The mirror, for the acting minion: "if this vampire is blocked,
      // they can prevent 1 damage during the resulting combat" (Beast
      // Meld), "+1 strength this action" (Invigorate).
      const own = af.actorCombatRider;
      const cf = this.combatFrame();
      if (cf) {
        cf.preventCredits.acting += own.prevent;
        cf.strengthBonus.acting += own.strength;
        cf.maneuverCredits.acting += own.maneuver;
        // "…during the FIRST ROUND of the resulting combat" (Alacrity
        // superior): the combat has just been pushed, so this is round 1.
        if (own.maneuverFirstRound) {
          (cf.roundManeuvers ??= { acting: 0, opposing: 0 }).acting += own.maneuverFirstRound;
        }
        // "…1 optional maneuver or press during the resulting combat"
        // (Mind Tricks superior): one credit, either kind, combat-long.
        if (own.maneuverOrPress) {
          (cf.maneuverOrPress ??= { acting: 0, opposing: 0 }).acting += own.maneuverOrPress;
        }
        cf.pressesCombat.acting += own.press;
        if (own.handStrikesAggravated) cf.handStrikesAggravated.acting = true;
        // "…and cannot use equipment during the resulting combat" (Form of
        // the Bat's modifier mode) — the actor restricting ITSELF, where
        // `restrictOpponent` restricts the other side.
        if (own.noEquipment) cf.restrict.acting.equipment = true;
        // Symmetric, and combat-long: "all damage inflicted on vampires
        // during the resulting combat is aggravated" (Dawn Operation).
        if (own.combatAggravated) cf.allDamageAggravated = true;
        if (own.combatEndsStrike) cf.grantedCombatEnds.acting = true;
        if (own.mayCancelCombat !== undefined) cf.actorMayCancel = own.mayCancelCombat;
      }
    }
  }

  /** Lucubratio's "discard instead of locking", raised by
   *  `lockBlockerForBlocking` before the block's combat was pushed, is the
   *  lock FOR THE BLOCK: lift it back above the combat frame. */
  private liftBlockLockChoice(): void {
    const fr = this.state.frames;
    const under = fr[fr.length - 2];
    if (under?.kind === "choice" && under.key === BLOCK_LOCK_DISCARD) {
      fr.splice(fr.length - 2, 1);
      fr.push(under);
    }
  }

  /** The actor's ready, unlocked slaves to its clan (p. 41): who could
   *  lock to take its place against the blocker. */
  private slavesFor(actor: MinionState): MinionState[] {
    if (!actor.clan) return [];
    return getSeat(this.state, actor.controller).minions.filter(
      (m) => m.id !== actor.id && slaveClanOf(m) === actor.clan && !m.locked && isReady(m),
    );
  }

  /** "If a member of the specified clan controlled by the same Methuselah
   *  is blocked, the controller can lock the slave to cancel the combat and
   *  to unlock the acting vampire and have the slave enter combat with the
   *  blocking minion instead" (p. 41). Asked before the block's combat
   *  begins; "fight" is always an answer, so the frame never strands.
   *  docs/hand-play-design.md §9.7 */
  private offerSlaveSwap(af: ActionFrame, blocker: MinionId, blockerSeat: SeatId): boolean {
    const actor = findMinion(this.state, af.acting);
    if (!actor || this.slavesFor(actor).length === 0) return false;
    this.state.frames.push({
      kind: "choice",
      seat: actor.controller,
      cardName: "Slave",
      cardId: actor.id,
      key: SLAVE_SWAP,
      params: { blocker, blockerSeat, action: af.actionId },
      optional: false,
    });
    return true;
  }

  /**
   * Who burned a Red List minion "in combat or as a directed action"
   * (p. 41), from the live frames: the other combatant, else the actor of
   * a directed action aimed at it. Diablerie names its diablerist itself
   * (`commitDiablerie`). Only a VAMPIRE earns a trophy.
   */
  private redListBurner(victim: MinionId): MinionState | null {
    const cf = this.state.frames.find((f) => f.kind === "combat");
    let by: MinionState | null = null;
    if (cf?.kind === "combat" && (cf.acting === victim || cf.opposing === victim)) {
      by = findMinion(this.state, cf.acting === victim ? cf.opposing : cf.acting);
    } else {
      const af = [...this.state.frames].reverse().find((f) => f.kind === "action");
      if (af?.kind === "action" && af.directed && af.targetMinion === victim) {
        by = findMinion(this.state, af.acting);
      }
    }
    return by && by.kind === "vampire" && by.id !== victim ? by : null;
  }

  /** Room for one more copy of this trophy on `bearer` ("A vampire may
   *  have no more than two Trophy: Libraries"). */
  private trophyFits(name: string, bearer: MinionState): boolean {
    const max = this.registry[name]?.trophy?.().maxPerVampire;
    return max === undefined || bearer.attached.filter((p) => p.card.name === name).length < max;
  }

  /** The trophies the burner's controller may search out (p. 41: "their
   *  library, ash heap, and/or hand"), one per name per zone. */
  private trophyFinds(burner: MinionState): Array<{ card: CardInstance; zone: "library" | "ashHeap" | "hand" }> {
    const seat = getSeat(this.state, burner.controller);
    const out: Array<{ card: CardInstance; zone: "library" | "ashHeap" | "hand" }> = [];
    const seen = new Set<string>();
    const zones: Array<["library" | "ashHeap" | "hand", CardInstance[]]> = [
      ["library", seat.library],
      ["ashHeap", seat.ashHeap ?? []],
      ["hand", seat.hand],
    ];
    for (const [zone, pile] of zones) {
      for (const card of pile) {
        if (!this.registry[card.name]?.trophy || seen.has(`${zone}:${card.name}`)) continue;
        if (!this.trophyFits(card.name, burner)) continue;
        seen.add(`${zone}:${card.name}`);
        out.push({ card, zone });
      }
    }
    return out;
  }

  /**
   * The Red List award (p. 41): "their controller may search their library,
   * ash heap, and/or hand for a master trophy card to put on that vampire
   * … Other trophies in play that have not been awarded yet may be moved to
   * this vampire as well, as the controller of each trophy wishes. This is
   * done before the blood hunt referendum is called, if any." So `hunt`, the
   * diablerist owed a blood hunt, is carried through the questions and the
   * hunt pushed after the last one. Every question has a "none" answer, so
   * the chain always reaches its end.
   */
  private startTrophyAward(burner: MinionState, hunt: MinionId | null, diablerie = false): void {
    if (this.trophyFinds(burner).length > 0) {
      this.raiseChoice({
        seat: burner.controller,
        cardName: "Red List",
        cardId: burner.id,
        key: TROPHY_AWARD,
        params: { hunt: hunt ?? "", diablerie: diablerie ? "1" : "" },
      });
      return;
    }
    this.nextTrophyMove(burner.id, hunt, [], diablerie);
  }

  private nextTrophyMove(burner: MinionId, hunt: MinionId | null, asked: CardInstanceId[], diablerie = false): void {
    const b = findMinion(this.state, burner);
    if (b) {
      for (const s of this.state.seats) {
        if (s.ousted) continue;
        for (const p of s.permanents) {
          if (!p.tags.includes(TROPHY_TAG) || p.tags.includes(TROPHY_AWARDED_TAG)) continue;
          if (asked.includes(p.card.id) || !this.trophyFits(p.card.name, b)) continue;
          this.raiseChoice({
            seat: p.controller ?? s.id,
            cardName: "Red List",
            cardId: b.id,
            key: TROPHY_MOVE,
            params: { hunt: hunt ?? "", diablerie: diablerie ? "1" : "", trophy: p.card.id, asked: [...asked, p.card.id].join(",") },
          });
          return;
        }
      }
    }
    if (hunt && findMinion(this.state, hunt)) this.pushBloodHunt(hunt);
    // A Trophy: Diablerie received in this diablerie protected the vampire
    // in that blood hunt — by barring it — "then burned at the end of that
    // action" [LSJ 20050222]. The award's questions are asked once the
    // action frame is gone, so its end has already passed by now.
    if (diablerie) this.burnDiablerieTrophies([burner]);
  }

  /** "When this card is moved to a vampire …" (Trophy: Chosen). */
  private notifyTrophyAwarded(cardId: CardInstanceId, bearer: MinionId): void {
    const found = this.allEntries().find((e) => e.entry.card.id === cardId);
    if (found) this.registry[found.entry.card.name]?.onTrophyAwarded?.(found.entry, bearer, this);
  }

  /** "…burn this card at the end of the action" (Trophy: Diablerie), for
   *  every copy on a vampire that diablerized [LSJ 20050222]. */
  private burnDiablerieTrophies(diablerists: MinionId[]): void {
    for (const id of diablerists) {
      const m = findMinion(this.state, id);
      for (const p of [...(m?.attached ?? [])]) {
        if (p.statics.burnAfterDiablerie && this.findEntry(p.card.id)) this.burnPermanent(p.card.id);
      }
    }
  }

  /** Put a trophy found in a zone on the vampire, awarded (p. 9). */
  /** "If this card would be moved to a non-sterile vampire, that vampire's
   *  controller takes control of it instead, and it becomes a non-unique
   *  vampire of the same clan and sect as that vampire with 2 capacity …
   *  Move 2 blood from the blood bank to this new vampire" (Trophy:
   *  Progeny). The token vampires' machinery, the card riding as its own
   *  self-attached entry. Returns the Discipline search for the caller to
   *  raise LAST, so it is asked before the award chain goes on (choice
   *  frames are a stack). Null when the card is moved as normal: no such
   *  clause, or a sterile vampire. docs/hand-play-design.md §9.7 */
  private trophyBecomesVampire(
    card: CardInstance,
    bearer: MinionState,
    owner: SeatId,
    fromPermanent: boolean,
  ): Parameters<VtesEngine["raiseChoice"]>[0] | null {
    const becomes = this.registry[card.name]?.trophy?.()?.becomesVampire;
    if (!becomes || bearer.sterile === true) return null;
    const seat = bearer.controller;
    this.emit({
      type: "VampireTokenEnteredPlay",
      seat,
      minion: card.id,
      cardId: card.id,
      name: card.name,
      capacity: becomes.capacity,
      clan: bearer.clan,
      sect: bearer.sect,
      ...(owner !== seat ? { owner } : {}),
      ...(fromPermanent ? { fromPermanent: true as const } : {}),
    });
    this.emit({
      type: "PermanentEnteredPlay",
      seat,
      cardId: card.id,
      name: card.name,
      attachedTo: card.id,
      statics: {},
      tags: ["vampire"],
      ...(owner !== seat ? { owner } : {}),
    });
    this.notifyEnterPlay(card.id);
    if (becomes.blood > 0) this.emit({ type: "BloodGained", minion: card.id, amount: becomes.blood });
    return { seat, cardName: card.name, cardId: card.id, key: "searchDiscipline", params: { minion: card.id }, optional: false };
  }

  private awardTrophyFromZone(
    burner: MinionState,
    card: CardInstance,
    zone: "library" | "ashHeap" | "hand",
  ): Parameters<VtesEngine["raiseChoice"]>[0] | null {
    const t = this.registry[card.name]?.trophy?.();
    if (!t) return null;
    const seat = burner.controller;
    this.emit({ type: "CardLeftZone", seat, cardId: card.id, name: card.name, zone });
    const search = this.trophyBecomesVampire(card, burner, seat, false);
    if (search) {
      if (zone === "library") this.shuffleLibrary(seat);
      if (zone === "hand") this.drawUpToHandSize(seat);
      return search;
    }
    this.putPermanentInPlay({
      card,
      seat,
      attachTo: burner.id,
      statics: t.statics,
      tags: t.tags,
      ...(t.counters !== undefined ? { counters: t.counters } : {}),
      ...(t.costSource !== undefined ? { costSource: t.costSource } : {}),
    });
    this.notifyTrophyAwarded(card.id, burner.id);
    // "…and then reshuffle their library or draw back up to her hand size
    // as necessary" (p. 41).
    if (zone === "library") this.shuffleLibrary(seat);
    if (zone === "hand") this.drawUpToHandSize(seat);
    return null;
  }

  /** An ordinary failed block attempt (p. 25, p. 27 B.4). */
  private failOrdinaryBlock(af: ActionFrame, ba: BlockAttemptFrame): void {
    {
      // A failed attempt does not lock the blocker; back to state A; the
      // same Methuselah may attempt again with ANOTHER minion (p. 25,
      // p. 27 B.4).
      //
      // But not with THIS one. Stealth persists for the whole action, so a
      // second attempt by the same minion faces the same numbers and fails
      // the same way — and the option was live in every window, so a walker
      // that kept re-declaring it never left state A: the dealt-game test
      // ran 20,000 steps of block → fail → block. This is the `forceFail`
      // path's own bookkeeping (Enchanting Gaze), applied to the ordinary
      // failure beside it.
      //
      // RECORDED READING, for the owner: the alternative is that a minion
      // may re-attempt within one action, which only matters if their
      // intercept has risen since — and then the first attempt was thrown
      // away for nothing. One line either way.
      // docs/lock-as-price-design.md §5
      this.emit({ type: "BlockFailed", actionId: ba.actionId, blocker: ba.blocker });
      if (!af.blockRestrictions.cannotBlock.includes(ba.blocker)) {
        af.blockRestrictions.cannotBlock.push(ba.blocker);
      }
      af.step = "A";
      cycleRewind(af.cycle);
    }
  }

  /** "If an ally blocks Kamiri and combat occurs, burn the ally at the end of
   *  the action" (`burnsAllyBlocker`): the combat has begun, so the burn is
   *  due, whatever ends the combat. The blocked minion is the one that acts
   *  in this action. docs/laibon-design.md §5, question 15 */
  private noteAllyBlocker(blocked: MinionId, blocker: MinionId): void {
    const af = this.action();
    if (!af || af.acting !== blocked || findMinion(this.state, blocker)?.kind !== "ally") return;
    if (!findMinion(this.state, blocked)?.attached.some((p) => p.statics.burnsAllyBlocker)) return;
    // One entry for each combat, so that a canceled one takes back its own.
    (af.burnAtEndOfAction ??= []).push(blocker);
  }

  /** Begin a combat: from a successful block (p. 27) or a successful
   *  rush (rush design §2.3). Rider credits apply only to a rush's own
   *  combat — a blocked rush fights the blocker without them (p. 27). */
  private pushCombat(
    acting: MinionId,
    actingSeat: SeatId,
    opposing: MinionId,
    opposingSeat: SeatId,
    riders: RushRiders | null,
    fromBlock: boolean,
    /** "At the end of that combat, …" — installed only on a rush's OWN
     *  combat (docs/rush-outcome-design.md §2). */
    outcome: AfterCombatRider | null = null,
    /** The actor of the successful rush that entered this combat. */
    rushBy: MinionId | null = null,
  ): void {
    this.emit({ type: "CombatBegan", acting, opposing });
    if (fromBlock) this.noteAllyBlocker(acting, opposing);
    // Before the credits below are read from the retainers.
    this.syncSilencedCards({ acting, opposing });
    // "1 optional press each combat" statics (Dread Mastiff superior):
    // granted once, persisting across rounds until spent.
    const combatPresses = (minionId: MinionId): number => {
      let n = 0;
      const minion = getMinion(this.state, minionId);
      for (const p of minion.attached) {
        n += p.statics.pressPerCombat ?? 0;
        // The same from a [MERGED] line (Count Germaine ADV).
        if (isMergedCard(minion, p.card.id)) n += p.statics.mergedPressPerCombat ?? 0;
      }
      // "Each CHOSEN minion gets an optional press each combat" (Bloodlust)
      // — a seat-level card, so it is not among the minion's attachments.
      for (const s of this.state.seats) {
        for (const p of s.permanents) {
          if (p.chosenMinions?.includes(minionId)) n += p.statics.chosenPressPerCombat ?? 0;
        }
      }
      return n;
    };
    // The restricted sibling: "1 optional press, only usable to CONTINUE
    // combat, each combat" (Righteous Blade, weapon-riders §4).
    const continuePresses = (minionId: MinionId): number => {
      let n = 0;
      for (const p of getMinion(this.state, minionId).attached) {
        n += p.statics.continuePressPerCombat ?? 0;
      }
      return n;
    };
    // The other restricted sibling: "1 optional press each combat, only
    // usable to END combat" (Qetu, docs/mummies-design.md §1).
    const endPresses = (minionId: MinionId): number => {
      let n = 0;
      for (const p of getMinion(this.state, minionId).attached) {
        n += p.statics.endPressPerCombat ?? 0;
      }
      return n;
    };
    // The maneuver sibling: "the attached minion gets 1 optional maneuver
    // each combat" (Biothaumaturgic Experiment superior).
    const combatManeuvers = (minionId: MinionId): number => {
      let n = 0;
      for (const p of getMinion(this.state, minionId).attached) {
        n += p.statics.maneuverPerCombat ?? 0;
      }
      return n;
    };
    // The part of those that equipment gives, which a bar on using
    // equipment takes away while it lasts, and the part of THAT which weapons
    // give (Count Germaine). docs/anarchs-design.md §8.7
    const fromEquipment = (
      minionId: MinionId,
      weaponsOnly = false,
    ): Partial<Record<EquipmentCreditPool, number>> => {
      const own: Partial<Record<EquipmentCreditPool, number>> = {};
      for (const p of getMinion(this.state, minionId).attached) {
        if (!p.tags.includes("equipment") || (weaponsOnly && !p.tags.includes("weapon"))) continue;
        for (const [pool, n] of [
          ["maneuverCredits", p.statics.maneuverPerCombat],
          ["pressesCombat", p.statics.pressPerCombat],
          ["pressesContinueOnly", p.statics.continuePressPerCombat],
        ] as const) {
          if (n) own[pool] = (own[pool] ?? 0) + n;
        }
      }
      return own;
    };
    const equipmentCredits = { acting: fromEquipment(acting), opposing: fromEquipment(opposing) };
    const weaponCredits = { acting: fromEquipment(acting, true), opposing: fromEquipment(opposing, true) };
    const some = (c: typeof equipmentCredits): boolean =>
      Object.keys(c.acting).length + Object.keys(c.opposing).length > 0;
    // "…during the first round of combat" (Antón de Concepción).
    const firstRoundManeuvers = (minionId: MinionId): number =>
      getMinion(this.state, minionId).attached.reduce(
        (n, p) => n + (p.statics.maneuverFirstRound ?? 0),
        0,
      );
    this.state.frames.push({
      kind: "combat",
      acting,
      actingSeat,
      opposing,
      opposingSeat,
      fromBlock,
      ...(rushBy !== null ? { rushBy } : {}),
      kinds: {
        acting: getMinion(this.state, acting).kind,
        opposing: getMinion(this.state, opposing).kind,
      },
      round: 1,
      step: "beforeRange",
      range: "close",
      awaiting: "acting",
      declines: 0,
      strikes: { acting: null, opposing: null },
      strikeRound: "normal",
      additionalStrikes: { acting: 0, opposing: 0 },
      forcedAdditionalStrike: { acting: null, opposing: null },
      usedLimitedAddl: { acting: false, opposing: false },
      strengthOverride: { acting: null, opposing: null },
      // "+N strength during that combat" (Make the Misere) lands in the
      // combat-long slot that already owns it.
      strengthBonus: { acting: riders?.strength ?? 0, opposing: 0 },
      strengthBonusRound: { acting: 0, opposing: 0 },
      handStrikesAggravated: { acting: false, opposing: false },
      weaponDamageNullified: { acting: false, opposing: false },
      ammo: {},
      gunUses: {},
      playCostMods: [],
      afterCombatEnds: outcome ? [outcome] : [],
      preventAllFrom: { acting: false, opposing: false },
      suppressStrikesRound: null,
      presses: { acting: 0, opposing: 0 },
      pressesCombat: {
        acting: combatPresses(acting) + (riders?.press ?? 0),
        opposing: combatPresses(opposing),
      },
      pressesContinueOnly: {
        acting: continuePresses(acting) + (riders?.pressContinueOnly ?? 0),
        opposing: continuePresses(opposing),
      },
      pressesContinueOnlyRound: { acting: 0, opposing: 0 },
      pressesEndOnly: {
        acting: endPresses(acting),
        opposing: endPresses(opposing),
      },
      // Aura credits ("Brujah get … 1 optional maneuver each combat").
      maneuverCredits: {
        acting:
          (riders?.maneuver ?? 0) +
          auraBonus(this.state, getMinion(this.state, acting), "maneuverPerCombat") +
          combatManeuvers(acting),
        opposing:
          auraBonus(this.state, getMinion(this.state, opposing), "maneuverPerCombat") +
          combatManeuvers(opposing),
      },
      ...(some(equipmentCredits) ? { equipmentCredits } : {}),
      ...(some(weaponCredits) ? { weaponCredits } : {}),
      closeManeuvers: { acting: 0, opposing: 0 },
      roundManeuvers: {
        acting: firstRoundManeuvers(acting),
        opposing: firstRoundManeuvers(opposing),
      },
      preventCreditsFirstRound: { acting: 0, opposing: 0 },
      unlockForBlood: { acting: 0, opposing: 0 },
      grantedCombatEnds: { acting: false, opposing: false },
      // "The OPPOSING minion cannot strike: combat ends during the first
      // round" — the rider is the actor's, so the bar is on the other side.
      noCombatEndsFirstRound: {
        acting: false,
        opposing: riders?.noCombatEndsFirstRound ?? false,
      },
      preventCredits: { acting: 0, opposing: 0 },
      preventCreditsRound: { acting: [], opposing: [] },
      preventPerRound: { acting: 0, opposing: 0 },
      preventPerRoundUsed: { acting: 0, opposing: 0 },
      roundDamage: [],
      autoPreventAfterFirst: { acting: null, opposing: null },
      damageTakenThisRound: { acting: 0, opposing: 0 },
      frenzyImmune: { acting: false, opposing: false },
      frenzyRestrict: { acting: false, opposing: false },
      usedThisRound: [],
      usedThisCombat: [],
      playedThisRound: [],
      playedThisCombat: [],
      committedStrike: { acting: null, opposing: null },
      usedWeaponManeuver: { acting: null, opposing: null },
      restrict: {
        acting: { maneuver: false, press: false, equipment: false },
        opposing: { maneuver: false, press: false, equipment: false },
      },
      pendingDamage: [],
      willContinue: false,
      endedPrematurely: false,
      // `combatOrder`, before there is a frame to ask.
      cycle: newCycle(sequencingOrder(this.state, actingSeat, [opposingSeat])),
    });
    // Cards triggered as a combat begins (a hand vampire's "When Michael
    // enters combat", docs/hand-play-design.md §12.4). `allEntries()`, so a
    // crypt card's own entry is reached (hunt-payouts-design.md §5).
    const began = { acting, opposing };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onCombatBegan?.(entry, owner, began, this);
    }
  }

  private allStrikersChosen(cf: CombatFrame): boolean {
    return nextStriker(cf) === null;
  }

  /**
   * Does this side's strike resolve BEFORE a normal one (p. 33)?
   *
   * Three sources, folded here rather than at each construction site:
   * the strike declaration itself (Quick Jab), a static on the striking
   * minion (Muddled Vampire Hunter), and a round-scoped grant from a card
   * (Haymaker). The `strikesUndodgeable` precedent: a flag that every
   * site building a Strike has to remember is one a new site forgets.
   * docs/first-strike-design.md §1
   */
  private hasFirstStrike(cf: CombatFrame, side: "acting" | "opposing"): boolean {
    if (cf.strikes[side]?.firstStrike) return true;
    if (cf.firstStrikeRound?.[side]) return true;
    // TOTAL READ: a combatant can leave play between choosing a strike
    // and resolving it, and a minion who is gone has no statics.
    const m = findMinion(this.state, side === "acting" ? cf.acting : cf.opposing);
    const strike = cf.strikes[side];
    const gun = strike !== null && this.isGunStrike(strike);
    return (m?.attached ?? []).some(
      (p) => p.statics.firstStrike === true || (gun && p.statics.firstStrikeWithGun === true),
    );
  }

  /**
   * Resolve the round's strikes.
   *
   * `phase` splits the work when exactly one side strikes first (p. 33):
   *
   * - `"both"` — the ordinary simultaneous case, and the case where BOTH
   *   sides have first strike, which the rulebook resolves simultaneously.
   * - `"first"` — only the first-striking side; the tail (additional
   *   strikes, retainer output, round damage) is deliberately NOT run,
   *   because the round is not over.
   * - `"second"` — the other side's strike plus that tail. Reached from
   *   the damage-resolution drain, which is the only moment the engine
   *   knows whether the second striker survived.
   */
  /** A combatant's effective strength right now: the printed base with
   *  its statics, auras and conditional bonuses, or a "strength of N this
   *  combat" override, plus this combat's and this round's bonuses. */
  private combatStrength(cf: CombatFrame, side: "acting" | "opposing"): number {
    const minion = getMinion(this.state, side === "acting" ? cf.acting : cf.opposing);
    // Persistent +strength statics (Preternatural Strength) fold into the
    // printed base; a "strength of N this combat" override replaces it.
    let base = minion.strength;
    for (const p of minion.attached) {
      // "-1 strength (AFTER the current strike resolution step)" (Bonecraft).
      if (cf.strengthAfterStep?.includes(p.card.id)) continue;
      base += p.statics.strength ?? 0;
    }
    // Cards in play that radiate strength onto a clan (Gangrel Revel).
    base += auraBonus(this.state, minion, "strength");
    // "While you have the Edge, Anxo gets +1 strength" — a crypt card's
    // conditional static. Read with NO action: a combat can outlive the
    // action that started it (a rush pushes it after the frame pops),
    // so only board conditions are meaningful here.
    base += conditionalStaticNoAction(this.state, minion, "strength");
    // "Brujah get +1 strength in combat with him" (Kevin Jackson) — a
    // bonus granted by the OTHER combatant, read off the live frame.
    base += opposingGrantedStrength(this.state, minion);
    // "+X strength, where X is the amount of damage successfully inflicted
    // on this vampire in the previous round" (Ecstatic Agony). It's this
    // round's bonus, so it's added after a strength override, as the other
    // round bonuses are. docs/anarchs-design.md §8.6
    const agony =
      minion.attached.filter((p) => p.statics.strengthFromLastRound).length *
      (cf.damageTakenLastRound?.[side] ?? 0);
    // Strength is "the amount of damage a minion inflicts" (p. 44), so it is
    // never less than 0: a strike "at +N damage" starts from 0, not below.
    // docs/tzimisce-design.md §8.6
    return Math.max(
      0,
      (cf.strengthOverride[side] ?? base) +
        cf.strengthBonus[side] +
        cf.strengthBonusRound[side] +
        agony,
    );
  }

  /**
   * The damage a declared strike would put into the queue: its amount,
   * whether it is aggravated, and the ammo load it fires. `null` when it
   * inflicts no damage at all: it does not reach at this range, or its
   * weapon's damage is nullified this round.
   *
   * THE ONE computation. Strike resolution calls it, and so does
   * Rötschreck's gate ("attempts to inflict aggravated damage"), so the two
   * cannot disagree about what a strike would do. Both combatants must
   * still be in play. docs/commons-design.md §4.1
   */
  strikeDamageOf(
    cf: CombatFrame,
    from: "acting" | "opposing",
    strike: Strike,
    /** The melee weapon the strike is made with. Resolution passes the one
     *  read before any blow landed (`marksAtStart`). */
    melee: CardInstanceId | null = this.meleeWeaponOf(strike),
  ): { amount: number; aggravated: boolean; load: CombatFrame["ammo"][string] | undefined } | null {
    // "The opposing vampire's strikes with weapons inflict no damage
    // this round" (Blood Fury, Blood Rage, Soul Burn). Keyed on the
    // STRIKING side, and only a real weapon: a card-granted
    // fixed-damage strike is not one. The strike still happens — it
    // just inflicts nothing. docs/discipline-filtered-design.md §4
    // Asked through `isWeaponStrike`: the weapon op also carries strikes
    // printed on cards that are no weapon (Heroic Might, an ally's own).
    if (cf.weaponDamageNullified[from] && this.isWeaponStrike(strike)) return null;
    let amount: number;
    // A hand strike is aggravated if the strike itself is, or if "this
    // vampire's hand strikes are aggravated this round" (Claws of the
    // Dead) — the latter only affects hand strikes, not weapon strikes.
    let aggravated = strike.aggravated;
    // "In combat with a <clan>, any damage he inflicts is aggravated"
    // (Akhenaten). Read HERE, above the hand/weapon split, because the
    // card says "any damage" — `handStrikesAggravated` below covers only
    // half of it. docs/mummies-design.md §4
    {
      const striker = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
      const victim = findMinion(this.state, from === "acting" ? cf.opposing : cf.acting);
      if (
        striker &&
        victim?.clan &&
        striker.attached.some((p) => p.statics.allDamageAggravatedVsClan === victim.clan)
      ) {
        aggravated = true;
      }
      // "Damage inflicted on a Kiasyd by this weapon is aggravated" (Poker):
      // whatever a strike card adds to it too, and no other strike of its
      // bearer's. docs/sabbat-clans-design.md §8
      const weapon = strike.source === "weapon" && strike.weaponCard ? this.findEntry(strike.weaponCard) : null;
      const clan = weapon ? this.registry[weapon.card.name]?.weaponStrike?.aggravatedVsClan : undefined;
      if (clan !== undefined && victim?.clan === clan) aggravated = true;
    }
    if (strike.damage !== null) {
      if (cf.range === "long" && !strike.ranged) return null;
      amount = strike.damage;
    } else {
      // A strength-based strike is a HAND strike for every card that has
      // printed one so far, and a hand strike does not reach (p. 29). But
      // "Strike: STRENGTH RANGED damage" (Earthshock) does, so the gate
      // consults `ranged` exactly as the fixed-damage branch above does —
      // the two branches used to answer the same question differently.
      // docs/undodgeable-strikes-design.md §2
      if (cf.range !== "close" && !strike.ranged) return null;
      amount = this.combatStrength(cf, from) + strike.handBonus;
      // "…will be strike: HAND STRIKE AT +N DAMAGE" (Haymaker) — the
      // bonus rides the round, not the Strike, because the card forces
      // the strike rather than declaring one. The INITIAL strike only: an
      // additional hand strike this round is an ordinary one.
      if (strike.source === "hand" && cf.strikeRound === "normal") {
        amount += cf.forcedHandStrike?.[from] ?? 0;
      }
    }
    // "This vampire's HAND damage is aggravated" — the round-scoped flag
    // (Claws of the Dead), the combat-long one (Bone Spur superior), or the
    // standing one on the minion (Succubus, Hektor). A melee weapon's or
    // Earthshock's strength strike is not a hand strike; Bundi's is.
    // docs/aggravated-damage-design.md §2, brujah-camarilla-design.md §13.3
    if (isHandStrike(strike)) {
      const striker = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
      if (
        cf.handStrikesAggravated[from] ||
        cf.handStrikesAggravatedCombat?.[from] ||
        cf.frenzyHandsAggravated?.[from] ||
        striker?.attached.some((p) => p.statics.aggravatedHandStrikes)
      ) {
        aggravated = true;
      }
      // "This vampire's hand strikes inflict +1 damage, aggravated, until the
      // end of the action" (Uncontrollable Rage): "all the damage is
      // aggravated" [LSJ 20011204]. Off the live action, so it covers every
      // combat in the action. docs/anarchs-design.md §8.7
      for (const b of this.action()?.handStrikesThisAction ?? []) {
        if (b.minion !== striker?.id) continue;
        amount += b.bonus;
        aggravated = true;
      }
    }
    amount += this.strikeBonusOf(cf, from, strike);
    // AMMO, read here rather than stamped on the Strike when it was
    // loaded: "for the remainder of this combat" reaches strikes that
    // do not exist yet, and this is the one place a strike becomes
    // damage. docs/ammo-design.md §4
    const load = strike.weaponCard ? cf.ammo[strike.weaponCard] : undefined;
    if (load) {
      // "+2 damage at close range and -2 at long" (Scattershot) — the
      // range is the frame's, read now, because a gun loaded at close
      // range can still be firing in a later long-range round.
      const byRange = load.damageByRange
        ? (cf.range === "close" ? load.damageByRange.close : load.damageByRange.long)
        : (load.damage ?? 0);
      // "Additional damage inherits all of the properties of the base
      // damage" [TOM 19960225] — so it rides on `amount`, which already
      // carries this strike's aggravated flag and its noPreventBy.
      amount += byRange;
    }
    // "DAMAGE-DEALING strikes" (Harry Reese): any strike that would deal
    // damage, so it's asked after the other bonuses.
    if (amount > 0) {
      amount += this.bonusVsNonMortalAlly(cf, from);
      // "Jaroslav inflicts +2 damage with melee weapons": none on a strike
      // that deals no damage [RTR 19960221]. docs/red-list-design.md §8
      if (melee !== null) {
        const striker = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
        for (const p of striker?.attached ?? []) amount += p.statics.meleeWeaponDamage ?? 0;
      }
    }
    // "If more than N damage is INFLICTED with this strike, ignore the
    // excess" (Quick Jab). Applied here, after every bonus and BEFORE
    // the packet exists, which is [LSJ 20071117]: *"only one damage is
    // inflicted means only one damage needs be prevented"* — a cap
    // applied at prevention time would leave two points to prevent.
    if (strike.capDamage !== undefined) amount = Math.min(amount, strike.capDamage);
    return { amount, aggravated, load };
  }

  /**
   * What is added to a strike's damage by its Discipline and its aim, for a
   * strike resolved in combat (`strikeDamageOf`) and for one whose damage is
   * done after combat (Riposte, `queueStrikeRiders`).
   */
  private strikeBonusOf(cf: CombatFrame, from: "acting" | "opposing", strike: Strike): number {
    let bonus = 0;
    // "For the remainder of combat, all damaging strikes that require
    // Potence made by this vampire inflict +1 damage" (Increased
    // Strength). Read here, like ammo, because it reaches strikes that do
    // not exist yet. On the amount, so it is the strike's own type
    // [RTR 19970630]. docs/commons-design.md §3.1
    for (const b of cf.disciplineStrikeBonus?.[from] ?? []) {
      if (strike.disciplines?.includes(b.discipline)) bonus += b.amount;
    }
    // The same sentence printed on a VAMPIRE, so standing rather than
    // per-combat (Reverend Blackwood). Same loop, so the two cannot read
    // "require" differently. docs/tremere-antitribu-design.md §6.1
    const striker = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
    for (const p of striker?.attached ?? []) {
      const b = p.statics.strikeBonusForDiscipline;
      if (b && strike.disciplines?.includes(b.discipline)) bonus += b.amount;
    }
    // "THE STRIKE DOES +2 DAMAGE" (Target Head) — part of what the
    // strike deals, so it is added here and prevention eats it, unlike
    // the aim RIDER's bonus, which is added at the chokepoint to damage
    // that already got through. [RTR 19960221]: adding damage to a
    // strike that deals none has no effect, which the `amount > 0` gate
    // already is. docs/aim-design.md §3
    return bonus + (cf.aimStrikeBonus?.[from] ?? 0);
  }

  /** "Damage-dealing strikes Harry makes against non-mortal allies are at +1
   *  damage" (Harry Reese). The victim can have left play.
   *  docs/sabbat-clans-design.md §8 */
  private bonusVsNonMortalAlly(cf: CombatFrame, from: "acting" | "opposing"): number {
    const victim = findMinion(this.state, from === "acting" ? cf.opposing : cf.acting);
    if (victim?.kind !== "ally" || minionHasTag(victim, "mortal")) return 0;
    const striker = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
    return (striker?.attached ?? []).reduce((n, p) => n + (p.statics.strikeBonusVsNonMortalAllies ?? 0), 0);
  }

  /**
   * "…when an opposing minion attempts to inflict aggravated damage on him
   * or her, whether the damage would be successfully inflicted or not"
   * (Rötschreck). The `from` side's DECLARED strike, read as resolution
   * would read it (`strikeDamageOf`): it must be a damaging strike that
   * reaches at this range [RTR 19980928], deal more than 0, and be
   * aggravated, printed or made so (Dawn Operation's `allDamageAggravated`,
   * Dragon's Breath Rounds' extra packet). The victim's own strike is NOT
   * asked: a dodge does not stop the play [LSJ 20011005], nor does treating
   * aggravated as normal [ANK 20200130-1]. docs/commons-design.md §4.1
   */
  aggravatedStrikeDamage(cf: CombatFrame, from: "acting" | "opposing"): number {
    const strike = cf.strikes[from];
    if (!strike || dodgesOnly(strike) || strike.combatEnds || strike.stealBlood > 0) return 0;
    if (strike.incapacitate || strike.burnRetainer) return 0;
    const source = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
    const victim = findMinion(this.state, from === "acting" ? cf.opposing : cf.acting);
    if (!source || !victim || victim.kind !== "vampire") return 0;
    // A strike that only burns, steals or attaches deals no damage unless
    // it prints some too — the guard `inflict` uses.
    const riderOnly =
      (strike.attachToVictim || strike.burnEquipment || strike.stealEquipment) &&
      !strike.handBonus &&
      strike.damage === null;
    if (riderOnly) return 0;
    const dmg = this.strikeDamageOf(cf, from, strike);
    if (!dmg) return 0;
    const base = dmg.amount > 0 && (dmg.aggravated || !!cf.allDamageAggravated) ? dmg.amount : 0;
    return base + Math.max(0, dmg.load?.aggravatedDamage ?? 0);
  }

  private resolveStrikes(cf: CombatFrame, phase: "both" | "first" | "second" = "both"): void {
    // In an additional sub-round only the minions with additional strikes
    // strike (p. 32) — a non-striker's `strikes[side]` stays null.
    const sa = cf.strikes.acting;
    const so = cf.strikes.opposing;
    if (phase === "both" && cf.strikeRound === "normal" && (!sa || !so)) {
      throw new Error("strikes not both chosen");
    }
    // FIRST STRIKE, decided once, before anything resolves. Both sides
    // having it is the same as neither: "strikes are resolved
    // simultaneously" (p. 33).
    if (phase === "both") {
      const first = this.firstStriker(cf);
      if (first) {
        cf.pendingSecondStrike = first === "acting" ? "opposing" : "acting";
        this.resolveStrikes(cf, "first");
        return;
      }
    }
    // "If the opposing minion was striking with a weapon that is stolen or
    // destroyed with first strike, then the opposing minion simply loses
    // their strike altogether" (p. 34). Read ONCE, before anything in this
    // call resolves: in a simultaneous resolution a weapon burned by the
    // other strike still strikes, and the second phase of a first-strike
    // round re-reads it after the first blow has landed. Meat Hook's
    // first-strike destroy (wave 130) is what made this reachable.
    const armed = (strike: Strike | null, minion: MinionId): boolean =>
      !strike?.weaponCard ||
      (findMinion(this.state, minion)?.attached.some((p) => p.card.id === strike.weaponCard) ??
        false);
    const armedAtStart = { acting: armed(sa, cf.acting), opposing: armed(so, cf.opposing) };
    // What each weapon IS, read at the same moment and for the same reason:
    // the blows below land one after the other, and a weapon the first one
    // destroys must not lose its marks on the second.
    const marksAtStart = {
      acting: sa ? this.weaponMarksOf(sa) : {},
      opposing: so ? this.weaponMarksOf(so) : {},
    };
    const resolves = (side: "acting" | "opposing"): boolean =>
      armedAtStart[side] &&
      (phase === "both" ||
        (phase === "first" ? side !== cf.pendingSecondStrike : side === cf.pendingSecondStrike));

    // "Combat ends" strikes resolve first of all — before first strike
    // and before any damage (p. 33); End of Round still runs (p. 32).
    if (sa?.combatEnds || so?.combatEnds) {
      if (sa?.combatEnds && sa.unlockSelf) {
        this.emit({ type: "MinionUnlocked", minion: cf.acting });
      }
      if (so?.combatEnds && so.unlockSelf) {
        this.emit({ type: "MinionUnlocked", minion: cf.opposing });
      }
      // "Combat ends, and unlock the opposing minion (at any range) before
      // combat ends" (Meld with the Land): as the strike resolves
      // [RTR 19970630], so a combat that goes on or a new one doesn't undo
      // it [RTR 20020501] [LSJ 20030717]. docs/tzimisce-design.md §8.4
      for (const [s, foe] of [[sa, cf.opposing], [so, cf.acting]] as const) {
        if (s?.combatEnds && s.unlockOpponent && findMinion(this.state, foe)?.locked) {
          this.emit({ type: "MinionUnlocked", minion: foe });
        }
      }
      // Only the combat-ends strikes resolved; anything opposite them did
      // not (Creep Show: "ends combat as a strike").
      if (sa?.combatEnds) this.notifyStrikeResolved(cf, "acting", sa);
      if (so?.combatEnds) this.notifyStrikeResolved(cf, "opposing", so);
      if (sa?.combatEnds) this.queueStrikeRiders(cf, "acting", sa);
      if (so?.combatEnds) this.queueStrikeRiders(cf, "opposing", so);
      // "Burn after use" on a weapon whose OWN strike is the combat-ends
      // strike (Smoke Grenade): *"still burns when used if the opponent
      // uses a 'strike: combat ends' too"* [LSJ 20001127-2]. Its strike
      // resolved — this branch IS its resolution. A grenade on the other
      // side did NOT resolve and is deliberately left alone, which is the
      // same rulings read the other way round.
      for (const s of [sa, so]) {
        if (s?.combatEnds && s.burnWeaponAfterStrike && s.weaponCard) {
          this.burnPermanent(s.weaponCard);
        }
      }
      cf.endedPrematurely = true;
      cf.step = "endOfRound";
      cf.cycle = newCycle(this.combatOrder(cf));
      return;
    }

    // Blood of Acid: this resolution's damage waits until all of it has been
    // through prevention. Before the first item, because an unpreventable
    // one is settled as it's pushed.
    if (cf.damageReturned) cf.strikeBatch = { held: [], returned: false };

    // Hand-based strikes hit for effective strength ("this combat"
    // override or printed strength) plus any card bonus, at close range
    // only; weapon strikes hit for fixed damage, at any range when
    // ranged (p. 30, p. 33). Resolution is simultaneous (p. 30);
    // prevention and mending run acting-minion-first (p. 29).
    const inflict = (from: "acting" | "opposing", strike: Strike | null): void => {
      if (!strike) return;
      // A dodge deals no damage; a minion whose own strike is a dodge is
      // protected from the opposing strike's effects (p. 33). One that is a
      // hand strike too (Stutter-Step) goes on to inflict its damage.
      if (dodgesOnly(strike)) return;
      const victimStrike = from === "acting" ? cf.strikes.opposing : cf.strikes.acting;
      const victim = from === "acting" ? cf.opposing : cf.acting;
      const source = from === "acting" ? cf.acting : cf.opposing;
      // EITHER COMBATANT CAN BE GONE BY NOW. Strikes are chosen in one
      // window and resolved in another, and anything in between can take
      // a minion off the table — an ally paying a cost with the life that
      // IS its blood, a burn, a card that removes it from the game. A
      // minion no longer in play neither strikes nor is struck, and the
      // reads below (`strengthOf`, the incapacitate branch) are the
      // non-total kind that turns that into a game nobody can answer.
      // Found by the fuzz on seed 1 the moment a card that burns allies
      // outside combat entered the deck; the gap predates it.
      if (!findMinion(this.state, source) || !findMinion(this.state, victim)) return;
      // "Steal blood" strikes move blood before damage and deal none (p. 33):
      // `takeByStrikes`, above. One that burns a retainer deals none either:
      // `burnStruckRetainers`, below.
      if (strike.stealBlood > 0 || strike.burnRetainer) return;
      // A dodge "cancels the effects of the opposing strike on this
      // minion" (p. 33) — damage and these non-damage strike effects
      // alike, unless it cannot be dodged (`strikeDodged`).
      // "Destroy this weapon as a strike" when the weapon is the STRIKER's
      // own (Meat Hook: either combatant with Potence may). A dodge cancels
      // only "effects that are directed at the dodging minion" (p. 33), so
      // it cannot save the hook its own bearer destroys — hence above the
      // dodge check. Destroying a weapon is not damage, so nothing follows.
      if (strike.burnEquipment) {
        const own = findMinion(this.state, source)?.attached.find(
          (p) => p.card.id === strike.burnEquipment,
        );
        if (own) {
          this.emit({ type: "PermanentBurned", cardId: own.card.id, name: own.card.name });
          if (!strike.handBonus && strike.damage === null) return;
        }
      }
      if (this.strikeDodged(cf, from, strike)) return;
      // "Once each combat, if this weapon is used to strike at close range
      // and the opponent doesn't dodge the strike, the bearer gets an
      // optional press this round, only usable to continue combat" (Meat
      // Hook). Here, past the dodge, and before the damage, because the
      // card asks only that the strike was made and not dodged. Once each
      // combat PER COPY: the limit is the card's own.
      // docs/tremere-antitribu-design.md §8
      if (strike.pressOnCloseStrike && strike.weaponCard && cf.range === "close") {
        const key = `${strike.weaponCard}:press`;
        if (!cf.usedThisCombat.includes(key)) {
          cf.usedThisCombat.push(key);
          cf.pressesContinueOnlyRound ??= { acting: 0, opposing: 0 };
          cf.pressesContinueOnlyRound[from] += 1;
          this.emit({ type: "PressGranted", minion: source });
        }
      }
      // "Strike: put this card on the opposing minion with N counters"
      // (Touch of Oblivion) — close range only, and not damage, so
      // prevention has nothing to bite on.
      if (strike.attachToVictim) {
        if (cf.range !== "close") return;
        const a = strike.attachToVictim;
        this.putPermanentInPlay({
          card: { id: a.cardId, name: a.name },
          seat: getMinion(this.state, victim).controller,
          attachTo: victim,
          statics: a.statics ?? {},
          tags: [a.name, ...(a.tags ?? [])],
          ...(a.counters !== undefined ? { counters: a.counters } : {}),
          ...(a.counterSink !== undefined ? { counterSink: a.counterSink } : {}),
          // p. 16: the card answers to the Methuselah who played it, not
          // to the minion it sits on.
          controller: a.controller,
        });
        if (a.strengthAfterStep) (cf.strengthAfterStep ??= []).push(a.cardId);
        // "Strike: hand strike at +1 damage AND put this card on the
        // opposing minion" (Sculpt the Flesh superior) — the attach is a
        // RIDER on a damaging strike, where Touch of Oblivion's attach is
        // the whole strike. Only the latter stops here.
        if (!strike.handBonus && strike.damage === null) return;
      }
      // "Strike: burn equipment" (Heroic Might) — a strike that destroys
      // rather than damages. The card was chosen at strike time and rides
      // in the option id; it may have left play in between (a strike that
      // burned its bearer), so this is a total read.
      if (strike.burnEquipment) {
        const v = findMinion(this.state, victim);
        const eq = v?.attached.find((p) => p.card.id === strike.burnEquipment);
        if (eq) {
          this.emit({ type: "PermanentBurned", cardId: eq.card.id, name: eq.card.name });
        }
        // "As above, WITH 1 DAMAGE" (Fractured Armament superior) — the
        // destruction is then a RIDER on a damaging strike rather than the
        // whole strike, exactly the `attachToVictim` split above, whose
        // guard this copies. It used to return unconditionally, so a card
        // printing both would have dealt no damage.
        // docs/equipment-stripping-design.md §2
        if (!strike.handBonus && strike.damage === null) return;
      }
      // "Strike: STEAL weapon" (Fast Hands) — the same choice as burning
      // one, except the card changes bearer instead of leaving play, so
      // its counters and lock state travel with it. §3
      if (strike.stealEquipment) {
        const v = findMinion(this.state, victim);
        const eq = v?.attached.find((p) => p.card.id === strike.stealEquipment);
        const thief = findMinion(this.state, source);
        // Asked again here for a thief that can't have equipment
        // [LSJ 20050315]: every steal, whatever offered it.
        if (eq && thief && !cannotBeEquipped(thief, "equipment", eq.tags)) {
          this.emit({
            type: "EquipmentMoved",
            cardId: eq.card.id,
            from: victim,
            to: source,
          });
        }
        if (!strike.handBonus && strike.damage === null) return;
      }
      // "Strike: send the opposing vampire to torpor or burn the opposing
      // ally" (Touch of Oblivion superior).
      if (strike.incapacitate) {
        if (cf.range !== "close") return;
        const v = findMinion(this.state, victim);
        // "…the opposing VAMPIRE" (Coma): an ally is out of its reach.
        if (strike.incapacitateVampireOnly && v?.kind !== "vampire") return;
        // "…burn the opposing ALLY" (Entombment basic), the mirror.
        if (strike.incapacitateAllyOnly && v?.kind !== "ally") return;
        // "…and the opposing vampire does not unlock as normal during
        // their next unlock phase" (Coma superior), the one-shot form the
        // unlock sweep spends. Redundant on an infernal vampire, who may
        // still pay a pool to unlock [LSJ 20050114]: the sweep reads the
        // two apart.
        if (strike.incapacitateSkipUnlock && v?.kind === "vampire") v.skipNextUnlock = true;
        // "This card is transferred to that vampire" (Rowan Ring), as they
        // arrive in torpor: the Wooden Stake's road (`stakeArrives`).
        // docs/laibon-design.md §2, K5
        if (strike.weaponFollowsVictim && strike.weaponCard && v?.kind === "vampire") {
          v.stakedBy = strike.weaponCard;
        }
        this.sendToTorpor(victim, source);
        return;
      }
      // What the strike deals — the one computation (`strikeDamageOf`).
      const dmg = this.strikeDamageOf(cf, from, strike, marksAtStart[from].fromMeleeWeapon ?? null);
      if (!dmg) return;
      const { amount, aggravated, load } = dmg;
      // "…and prevent 1 damage from the opposing minion's strike during
      // this strike resolution" (Stunt Cycle) — the VICTIM's chosen strike
      // asks it of this one. Read off the strike already chosen, so a
      // first strike that resolves before Stunt Cycle's own is covered too
      // (owner, 2026-12-06). Once per strike: it rides the first packet
      // only (Dragon's Breath Rounds pushes a second).
      // docs/brujah-antitribu-design.md §7.3
      let preventAuto = victimStrike?.preventOpposing ?? 0;
      // "…he or she can burn 1 blood to prevent all damage from THIS
      // strike" — every packet this strike makes.
      const escape = strike.escapeBlood ? { escapeBlood: strike.escapeBlood } : {};
      // False when the victim is immune to this striker (Carolina Vález):
      // the damage is inflicted unsuccessfully (p. 32), so not inflicted
      // [LSJ 20010627], and the riders below that ask for inflicted damage
      // (Backstep's press, Weighted Walking Stick's counters) don't follow.
      // Both packets ask the chokepoint, which answers them alike.
      // docs/hand-play-design.md §14.17.4
      let landed = true;
      // "Immune to damage from weapons" (Mictlantecuhtli): every packet a
      // weapon's strike makes, its ammo's included (§14.17.16).
      const { fromWeapon, fromGun, fromMeleeWeapon, torporOver, burnsIfPreventedBy } = marksAtStart[from];
      if (amount > 0) {
        landed = this.pushPendingDamage(cf, {
          minion: victim,
          amount,
          source,
          aggravated,
          ...(strike.noPreventBy?.length ? { noPreventBy: strike.noPreventBy } : {}),
          ...(fromWeapon ? { fromWeapon } : {}),
          ...(fromGun ? { fromGun } : {}),
          ...(isHandStrike(strike) ? { fromHandStrike: true } : {}),
          ...(fromMeleeWeapon ? { fromMeleeWeapon } : {}),
          ...(torporOver ? { torporOver } : {}),
          ...(burnsIfPreventedBy ? { burnsIfPreventedBy } : {}),
          ...(cf.strikeRound === "normal" ? { fromInitialStrike: true } : {}),
          ...(preventAuto > 0 ? { preventAuto } : {}),
          ...escape,
        });
        preventAuto = 0;
      }
      if (load?.aggravatedDamage) {
        // Dragon's Breath Rounds: "+2 AGGRAVATED damage each strike". A
        // SECOND packet, because [LSJ 20030419-2] says it "does not make
        // the gun base damage aggravated" — so a 2R gun inflicts 2 normal
        // and 2 aggravated, and `resolveStrikes` already sorts normal
        // before aggravated for a given victim (p. 34).
        if (!this.pushPendingDamage(cf, {
          minion: victim,
          amount: load.aggravatedDamage,
          source,
          aggravated: true,
          ...(strike.noPreventBy?.length ? { noPreventBy: strike.noPreventBy } : {}),
          ...(fromWeapon ? { fromWeapon } : {}),
          ...(fromGun ? { fromGun } : {}),
          ...(cf.strikeRound === "normal" ? { fromInitialStrike: true } : {}),
          ...(preventAuto > 0 ? { preventAuto } : {}),
          ...escape,
        })) {
          landed = false;
        }
      }
      if (amount <= 0 || !landed) return;
      // "If the opposing minion's strike SUCCESSFULLY INFLICTS ANY DAMAGE
      // on this minion this round, the opposing minion gets an optional
      // press" (Backstep). Here, at infliction, for the same reason the
      // counter spend below is: "successfully inflicts" is this moment,
      // and prevention afterwards does not take it back. The rider is
      // SPENT, so a second strike in the same round pays nothing more —
      // the card says "an optional press", singular.
      const pid = cf.pressIfDamaged;
      if (pid?.length) {
        const idx = pid.findIndex((r) => r.minion === victim && r.round === cf.round);
        if (idx >= 0) {
          pid.splice(idx, 1);
          cf.presses[from] += 1;
          this.emit({ type: "PressGranted", minion: source });
        }
      }
      // "For each damage inflicted by this strike (even if prevented),
      // burn 1 counter from this card" (Weighted Walking Stick) — spent
      // here, at infliction, so prevention never gets the counters back.
      if (strike.depletesCard) {
        const entry = this.findEntry(strike.depletesCard);
        if (entry) {
          this.addCounters(strike.depletesCard, -Math.min(amount, entry.counters ?? 0));
          if ((entry.counters ?? 0) <= 0) this.burnPermanent(strike.depletesCard);
        }
      }
    };
    // Which side's blow lands is the ONLY thing `phase` changes here: the
    // other side's Strike stays on the frame and is still read, so a
    // dodge still cancels a first strike's effects (p. 33).
    // Reported before any damage (Creep Show: "when a minion opposing this
    // vampire in combat DODGES").
    if (sa && resolves("acting")) this.notifyStrikeResolved(cf, "acting", sa);
    if (so && resolves("opposing")) this.notifyStrikeResolved(cf, "opposing", so);
    // "…burn him at the end of combat if this strike has resolved"
    // (Escaped Mental Patient): marked here, burned when the combat ends.
    if (sa?.burnStrikerAtCombatEnd && resolves("acting")) (cf.burnAtCombatEnd ??= []).push(cf.acting);
    if (so?.burnStrikerAtCombatEnd && resolves("opposing")) (cf.burnAtCombatEnd ??= []).push(cf.opposing);
    // "If this striking minion takes 4 or more damage this combat, they go to
    // torpor" (Kraken's Kiss): in force from here, on what it has taken since
    // the strike was played. docs/tzimisce-design.md §8.10
    for (const [side, strike] of [["acting", sa], ["opposing", so]] as const) {
      if (!strike?.torporAfterDamage || !resolves(side)) continue;
      const minion = side === "acting" ? cf.acting : cf.opposing;
      const watch = { minion, ...strike.torporAfterDamage };
      delete strike.torporAfterDamage;
      if (!this.overDamageWatch(cf, watch, null)) (cf.damageWatch ??= []).push(watch);
    }
    const sides = (["acting", "opposing"] as const).filter((side) => cf.strikes[side] && resolves(side));
    // "Combat ends immediately after this strike resolves, unless it is
    // dodged" (Autonomic Mastery): acted on once this pass's damage is dealt.
    for (const side of sides) {
      const strike = cf.strikes[side]!;
      if (!strike.endsCombatAfter || !this.strikeReaches(cf, strike)) continue;
      if (!this.strikeDodged(cf, side, strike)) cf.endsAfterStrikes = true;
    }
    if (sa && resolves("acting")) this.queueStrikeRiders(cf, "acting", sa);
    if (so && resolves("opposing")) this.queueStrikeRiders(cf, "opposing", so);
    // Before either blow, because two strikes that resolve together are
    // simultaneous; a first strike that already landed is not undone.
    if (sa && resolves("acting")) this.applyWeaponNullification(cf, "acting", sa);
    if (so && resolves("opposing")) this.applyWeaponNullification(cf, "opposing", so);
    this.takeByStrikes(cf, sides, phase);
    // A strike that burns the opposing ally goes last: the two are
    // simultaneous (p. 30), so the ally's own strike still lands.
    const burnsAlly = (strike: Strike | null, victim: MinionId): number =>
      Number(strike?.incapacitate === true && findMinion(this.state, victim)?.kind === "ally");
    const order = [
      { side: "opposing" as const, strike: so, late: burnsAlly(so, cf.acting) },
      { side: "acting" as const, strike: sa, late: burnsAlly(sa, cf.opposing) },
    ].sort((a, b) => a.late - b.late);
    for (const { side, strike } of order) if (resolves(side)) inflict(side, strike);
    // AMMO EFFECTS THAT ARE NOT DAMAGE, applied once per gun strike that
    // actually resolved.
    //
    // Deliberately outside `inflict`, which returns early on a dodge, on
    // a range mismatch and on zero damage. p. 33: a dodge "cancels the
    // effects of the opposing strike ON THIS MINION" — burning your own
    // gun (Dragon's Breath) and granting yourself an extra strike
    // (Caseless) are effects on YOUR side of the table, so a dodge does
    // not reach them. The damage bonus above is an effect on the victim,
    // and a dodge does cancel that.
    //
    // A combat-ends strike never gets here: `resolveStrikes` returned far
    // above, which is exactly [LSJ 19981006] — Dragon's Breath "does not
    // burn the gun if combat ends before the strike resolves".
    const ammoRiders = (from: "acting" | "opposing", strike: Strike | null): void => {
      if (!strike?.weaponCard) return;
      const load = cf.ammo[strike.weaponCard];
      if (!load) return;
      // "Once each round when the bearer strikes with this gun, the
      // bearer gets an optional additional strike (limited), only usable
      // to strike with this gun" (Caseless Rounds) — the AK-47 rider
      // (docs/weapon-riders-design.md §2), bought from a card. Committing
      // the strike is what "only usable to strike with this gun" means,
      // and it is the .44 ruling the engine has held all along.
      if (load.additionalStrikeSelf && load.additionalStrikeRound !== cf.round) {
        load.additionalStrikeRound = cf.round;
        const bearer = from === "acting" ? cf.acting : cf.opposing;
        if (findMinion(this.state, bearer)) {
          this.grantAdditionalStrikeTo(bearer, 1, true);
          this.commitStrikeTo(bearer, strike.weaponCard, true);
        }
      }
      // "Burn the gun after strike resolution" (Dragon's Breath Rounds).
      // Last, so the additional strike above is granted before the gun it
      // names leaves play — the option enumerator already treats a
      // commitment to a card that has gone as no commitment.
      if (load.burnGunAfterStrike) this.burnPermanent(strike.weaponCard);
    };
    if (resolves("opposing")) ammoRiders("opposing", so);
    if (resolves("acting")) ammoRiders("acting", sa);
    // ONE-SHOT WEAPONS — the weapon's own riders, in the same place and
    // for the same reason as the ammo ones: outside `inflict`, which
    // returns early on a dodge, a range mismatch and zero damage. p. 33
    // cancels the effects of a dodged strike ON THE DODGING MINION, and
    // both of these land on the striker's own side of the table.
    // docs/one-shot-weapons-design.md §1–§2
    const oneShotRiders = (from: "acting" | "opposing", strike: Strike | null): void => {
      // NOT gated on `weaponCard` any more. "This striking vampire also
      // takes N aggravated damage" (Burst of Sunlight) is a question about
      // the STRIKE, and the rider used to be unreachable for a strike that
      // came from a card rather than a weapon — the same shape as
      // `spec.weapon` compiled inside `compileEquipment`.
      // docs/aggravated-damage-design.md §4
      if (!strike) return;
      // "If Grenade is used at CLOSE RANGE, the minion with this weapon
      // takes 1 damage." Environmental [LSJ 19970801]: source null, so it
      // is nobody's damage and no "damage from the opposing minion"
      // prevention or reaction can read it.
      const self = strike.bearerSelfDamage;
      // Zip Gun's rider has no range condition at all, and fires only on
      // the gun's first RESOLVED strike this combat — the latch is here,
      // after `resolves()`, and not on `cf.gunUses`, which counts at
      // declaration: a first strike that never resolves would otherwise
      // eat the one use [LSJ 20100310].
      // The latch keys on the WEAPON card, so it only applies to a weapon's
      // rider; a card strike's self damage has no card to latch on and no
      // card that prints `oncePerCombat` without being a weapon.
      const done = cf.bearerSelfDamageDone ?? [];
      const latched =
        self?.oncePerCombat === true &&
        strike.weaponCard !== undefined &&
        done.includes(strike.weaponCard);
      if (self && (self.anyRange || cf.range === "close") && !latched) {
        if (self.oncePerCombat && strike.weaponCard !== undefined) {
          cf.bearerSelfDamageDone = [...done, strike.weaponCard];
        }
        const bearer = from === "acting" ? cf.acting : cf.opposing;
        // A strike can remove its own striker before this runs.
        if (findMinion(this.state, bearer)) {
          this.pushPendingDamage(cf, {
            minion: bearer,
            amount: self.amount,
            source: null,
            aggravated: self.aggravated,
          });
        }
      }
      // "Burn after use" — last, after every rider that names the card.
      // This one genuinely needs the weapon card.
      if (strike.burnWeaponAfterStrike && strike.weaponCard !== undefined) {
        this.burnPermanent(strike.weaponCard);
      }
      // "…and, after strike resolution, turn this weapon face down" (Kerrie):
      // dodged or not, and after its damage is handled (`settleCombat`).
      if (strike.turnsWeaponDown && strike.weaponCard !== undefined) {
        (cf.weaponsToTurnDown ??= []).push(strike.weaponCard);
      }
    };
    if (resolves("opposing")) oneShotRiders("opposing", so);
    if (resolves("acting")) oneShotRiders("acting", sa);
    // "RANGED STRIKE: put this card on THIS minion" (Molotov Cocktail) —
    // the mirror of `attachToVictim`, and it lives out here with the
    // other riders that land on the striker's own side rather than inside
    // `inflict`, which never runs for a strike that does no damage. The
    // `resolves()` gate is the whole of [ANK 20200203-1]: an opposing
    // "combat ends" strike returns above, so the Cocktail is never put
    // down.
    const selfAttachRider = (from: "acting" | "opposing", strike: Strike | null): void => {
      const a = strike?.attachToSelf;
      if (!a) return;
      const bearer = findMinion(this.state, from === "acting" ? cf.acting : cf.opposing);
      if (!bearer) return;
      this.putPermanentInPlay({
        card: { id: a.cardId, name: a.name },
        seat: bearer.controller,
        attachTo: bearer.id,
        statics: a.statics ?? {},
        tags: [a.name, ...(a.tags ?? [])],
        controller: a.controller,
      });
    };
    if (resolves("opposing")) selfAttachRider("opposing", so);
    if (resolves("acting")) selfAttachRider("acting", sa);
    // THE ROUND'S TAIL — additional-strike bookkeeping, retainer output
    // and "each round" damage. Deliberately skipped while a first strike
    // is resolving on its own: the round is not over, and every one of
    // these is "each round", not "each strike".
    if (phase === "first") {
      this.burnStruckRetainers(cf, sides);
      this.sortDamage(cf, cf.pendingDamage);
      cf.step = "damageResolution";
      return;
    }
    // An additional sub-round consumes one additional strike from each
    // minion that struck (p. 32).
    if (cf.strikeRound === "additional") {
      if (sa) cf.additionalStrikes.acting = Math.max(0, cf.additionalStrikes.acting - 1);
      if (so) cf.additionalStrikes.opposing = Math.max(0, cf.additionalStrikes.opposing - 1);
      // A forced strike belongs to the additional strike it came with, so
      // it is spent alongside it: a second extra strike from another
      // source is a free choice again (Wind Dance superior).
      if (sa && cf.additionalStrikes.acting === 0) cf.forcedAdditionalStrike.acting = null;
      if (so && cf.additionalStrikes.opposing === 0) cf.forcedAdditionalStrike.opposing = null;
    }
    // Retainer combat output ("inflicts N damage on the opposing minion
    // each round during normal strike resolution") — environmental
    // damage, source null, cannot be dodged (p. 31). Non-ranged versions
    // apply at close range only.
    const retainerDamage = (side: "acting" | "opposing"): void => {
      // A strike can remove a combatant before this runs (Touch of
      // Oblivion superior burns an ally outright), and a minion that has
      // left play contributes nothing.
      const bearer = findMinion(this.state, side === "acting" ? cf.acting : cf.opposing);
      if (!bearer) return;
      const victim = side === "acting" ? cf.opposing : cf.acting;
      if (!findMinion(this.state, victim)) return;
      for (const p of bearer.attached) {
        const crd = p.statics.combatRoundDamage;
        if (!crd) continue;
        if (cf.range === "long" && !crd.ranged) continue;
        // "…in combat with an ACTING minion, the acting minion takes 2
        // damage" (Elephant Guardian): the one performing the action, so
        // nothing for its own bearer's action or a combat after the action.
        if (crd.onlyVsActing && this.action()?.acting !== victim) continue;
        this.pushPendingDamage(cf, {
          minion: victim,
          amount: crd.amount,
          source: null,
          aggravated: false,
          // A retainer carries life (p. 22) and no other entry does: its
          // output is "damage from a retainer" (Carolina Vález, §14.17.4).
          ...(p.life !== undefined ? { fromRetainer: true } : {}),
        });
      }
    };
    // Retainer output is "each round … during normal strike resolution"
    // (p. 31) — once per round, not in additional sub-rounds.
    if (cf.strikeRound === "normal") {
      retainerDamage("acting");
      retainerDamage("opposing");
      // "…takes 1R environmental damage each round during normal strike
      // resolution" (Carrion Crows) — the same sentence, from a combat
      // card rather than a retainer, so the same moment.
      for (const r of cf.roundDamage) {
        if (r.when === "strikeResolution") this.inflictRoundDamage(cf, r);
      }
    }
    // After the retainers' own output, which is simultaneous with it.
    this.burnStruckRetainers(cf, sides);
    this.sortDamage(cf, cf.pendingDamage);
    cf.step = "damageResolution";
  }

  /** The side whose strike resolves on its own first, or null when they
   *  resolve together: both or neither has first strike (p. 33), or combat
   *  ends before any strike. */
  private firstStriker(cf: CombatFrame): "acting" | "opposing" | null {
    if (cf.strikes.acting?.combatEnds || cf.strikes.opposing?.combatEnds) return null;
    const acting = this.hasFirstStrike(cf, "acting");
    return acting === this.hasFirstStrike(cf, "opposing") ? null : acting ? "acting" : "opposing";
  }

  /** "Strike: burn … a non-wraith retainer on the opposing minion"
   *  (Autonomic Mastery). No dodge is asked: "retainers are not protected"
   *  (p. 33). */
  private burnStruckRetainers(cf: CombatFrame, sides: ReadonlyArray<"acting" | "opposing">): void {
    for (const side of sides) {
      const strike = cf.strikes[side];
      if (!strike?.burnRetainer || !this.strikeReaches(cf, strike)) continue;
      if (this.findEntry(strike.burnRetainer)) this.burnPermanent(strike.burnRetainer);
    }
  }

  /** At long range, only a ranged strike has any effect (p. 30). */
  private strikeReaches(cf: CombatFrame, strike: Strike): boolean {
    return cf.range !== "long" || strike.ranged;
  }

  /**
   * Does this side's strike take blood or life now? The one question for the
   * move and for what is asked before it. It reaches, both minions are in
   * play, and it isn't dodged: a dodge "protects the dodging minion and their
   * possessions from the effects of the opposing strike" (p. 33), and stealing
   * isn't damage, so prevention doesn't come into it.
   */
  private stealLands(cf: CombatFrame, from: "acting" | "opposing"): boolean {
    const strike = cf.strikes[from];
    if (!strike || strike.stealBlood <= 0) return false;
    if (!this.strikeReaches(cf, strike)) return false;
    if (!findMinion(this.state, cf.acting) || !findMinion(this.state, cf.opposing)) return false;
    return !this.strikeDodged(cf, from, strike);
  }

  chooseStolenMaster(strikeCard: CardInstanceId, master: CardInstanceId): void {
    const cf = this.requireCombat();
    for (const side of ["acting", "opposing"] as const) {
      const steal = cf.strikes[side]?.stealMaster;
      if (steal?.cardId === strikeCard) steal.chosen = master;
    }
  }

  orderBloodDrain(cardId: CardInstanceId, order: "before" | "after"): void {
    const drain = this.requireCombat().bloodDrains?.find((d) => d.cardId === cardId);
    if (drain) drain.order = order;
  }

  /** The drains that take something in this pass: "each round this combat
   *  during NORMAL strike resolution", so not while a first strike resolves
   *  on its own, nor with an additional strike. */
  private drainsNow(cf: CombatFrame, phase: "both" | "first" | "second"): BloodDrain[] {
    if (phase === "first" || cf.strikeRound !== "normal") return [];
    return (cf.bloodDrains ?? []).filter(
      (d) =>
        this.findEntry(d.cardId) !== null &&
        findMinion(this.state, d.from === "acting" ? cf.opposing : cf.acting) !== null,
    );
  }

  /**
   * What moves, as events, and where everything ends up. The steals are
   * simultaneous: "if two vampires steal blood from each other, the blood is
   * moved simultaneously" (p. 51), so both leave before either arrives, and a
   * full vampire that loses 2 has room for 2. A drain comes before or after
   * them, by its `order`.
   */
  private bloodMoves(
    cf: CombatFrame,
    steals: ReadonlyArray<"acting" | "opposing">,
    drains: ReadonlyArray<BloodDrain>,
  ): { events: GameEvent[]; result: string } {
    const other = { acting: "opposing", opposing: "acting" } as const;
    const at = (side: "acting" | "opposing") => findMinion(this.state, cf[side]);
    const room = (side: "acting" | "opposing"): number => {
      const m = at(side);
      return m?.kind === "vampire" ? capacityOf(m) : Infinity;
    };
    const blood = { acting: at("acting")?.blood ?? 0, opposing: at("opposing")?.blood ?? 0 };
    const held: Record<CardInstanceId, number> = {};
    const events: GameEvent[] = [];
    const drain = (d: BloodDrain): void => {
      const victim = other[d.from];
      const n = Math.min(d.amount, blood[victim]);
      if (n <= 0) return;
      blood[victim] -= n;
      held[d.cardId] = n;
      events.push({ type: "BloodBurned", minion: cf[victim], amount: n });
      events.push({ type: "CountersChanged", cardId: d.cardId, delta: n });
    };
    drains.filter((d) => d.order === "before").forEach(drain);
    const taken = steals
      .map((from) => ({ from, n: Math.min(blood[other[from]], cf.strikes[from]?.stealBlood ?? 0) }))
      .filter((t) => t.n > 0);
    for (const t of taken) {
      blood[other[t.from]] -= t.n;
      events.push({ type: "BloodBurned", minion: cf[other[t.from]], amount: t.n });
    }
    for (const t of taken) {
      blood[t.from] = Math.max(blood[t.from], Math.min(room(t.from), blood[t.from] + t.n));
      events.push({ type: "BloodGained", minion: cf[t.from], amount: t.n });
    }
    drains.filter((d) => d.order !== "before").forEach(drain);
    // Sorted, so that two drains' order between themselves says nothing.
    const kept = Object.keys(held).sort().map((k) => `${k}=${held[k]}`);
    return { events, result: [blood.acting, blood.opposing, ...kept].join(",") };
  }

  /**
   * What must be decided as strikes resolve, before anything moves. One
   * question a call; the settle loop asks again after each answer. True while
   * one is open.
   *
   *  - Which master: Discipline card to steal, when there's more than one: the
   *    striker's choice, as the strike resolves, so a card played after the
   *    strike was chosen can still change what's there.
   *  - A drain before or after the steals: the acting minion's controller's
   *    [LSJ 20020301], and only when it changes where blood ends up.
   *
   * docs/lasombra-design.md §8.7
   */
  private askAsStrikesResolve(cf: CombatFrame, phase: "both" | "second" = "both"): boolean {
    if (cf.strikes.acting?.combatEnds || cf.strikes.opposing?.combatEnds) return false;
    const first = phase === "both" ? this.firstStriker(cf) : null;
    const alone = phase === "second" ? (cf.pendingSecondStrike ?? null) : first;
    const sides = alone ? [alone] : (["acting", "opposing"] as const);
    const steals = sides.filter((side) => this.stealLands(cf, side));
    for (const side of steals) {
      const steal = cf.strikes[side]?.stealMaster;
      if (!steal || steal.chosen !== undefined) continue;
      if (stealableMasters(this.state, this.registry, cf, side).length < 2) continue;
      const seat = findMinion(this.state, cf[side])!.controller;
      this.raiseChoice({ seat, cardName: steal.name, cardId: steal.cardId, key: "stealMaster" });
      return true;
    }
    if (steals.length === 0) return false;
    const drains = this.drainsNow(cf, first ? "first" : phase);
    for (const d of drains) {
      if (d.order !== undefined) continue;
      // Whatever another drain's order turns out to be.
      const rest = drains.filter((x) => x !== d);
      const worlds = rest.reduce<BloodDrain[][]>(
        (acc, r) =>
          (r.order ? [r.order] : (["before", "after"] as const)).flatMap((order) =>
            acc.map((w) => [...w, { ...r, order }]),
          ),
        [[]],
      );
      const matters = worlds.some(
        (w) =>
          this.bloodMoves(cf, steals, [...w, { ...d, order: "before" }]).result !==
          this.bloodMoves(cf, steals, [...w, { ...d, order: "after" }]).result,
      );
      if (!matters) continue;
      const seat = findMinion(this.state, cf.acting)?.controller ?? cf.actingSeat;
      this.raiseChoice({ seat, cardName: d.name, cardId: d.cardId, key: "drainOrder" });
      return true;
    }
    return false;
  }

  /** The blood, life and master cards that this pass's strikes and drains
   *  move, before any damage (p. 33). */
  private takeByStrikes(
    cf: CombatFrame,
    sides: ReadonlyArray<"acting" | "opposing">,
    phase: "both" | "first" | "second",
  ): void {
    const steals = sides.filter((side) => this.stealLands(cf, side));
    // Each picked before either moves, because they are simultaneous.
    const masters = steals.flatMap((side) => {
      const steal = cf.strikes[side]?.stealMaster;
      if (!steal) return [];
      const there = stealableMasters(this.state, this.registry, cf, side);
      const pick = there.find((p) => p.card.id === steal.chosen) ?? there[0];
      return pick ? [{ card: pick.card.id, to: cf[side] }] : [];
    });
    const drains = this.drainsNow(cf, phase);
    for (const e of this.bloodMoves(cf, steals, drains).events) this.emit(e);
    for (const d of drains) delete d.order;
    for (const m of masters) this.moveAttachment(m.card, m.to);
  }

  startBloodDrain(play: CardPlayFrame, amount: number): void {
    const cf = this.requireCombat();
    if (!play.minion) return;
    this.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: [play.card.name],
      counters: 0,
    });
    (cf.bloodDrains ??= []).push({
      cardId: play.card.id,
      name: play.card.name,
      from: this.sideOf(cf, play.minion),
      amount,
    });
    this.addAfterCombatRider({ kind: "halfStoredBlood", cardId: play.card.id, to: play.minion });
  }

  /** Acting minion's damage is handled first (p. 29); for a given victim,
   *  normal damage resolves before aggravated (p. 34). */
  private sortDamage(cf: CombatFrame, items: PendingDamage[]): void {
    items.sort((a, b) => {
      if (a.minion !== b.minion) {
        return a.minion === cf.acting ? -1 : b.minion === cf.acting ? 1 : 0;
      }
      return Number(a.aggravated) - Number(b.aggravated);
    });
  }

  /**
   * The end of a strike resolution whose damage waited (Blood of Acid),
   * once every item has been through prevention. First what each wielder
   * deals back joins the queue, one environmental item with its own
   * prevention; then everything is applied together, wielder in torpor or
   * not [PIB 20150426]. "Environmental damage" isn't dealt back
   * [RTR 19970630], and it has no source. Returns whether anything moved.
   * docs/tzimisce-design.md §8.10
   */
  private settleStrikeBatch(cf: CombatFrame): boolean {
    const batch = cf.strikeBatch;
    if (!batch) return false;
    if (!batch.returned) {
      batch.returned = true;
      for (const side of ["acting", "opposing"] as const) {
        const back = cf.damageReturned?.[side];
        if (!back) continue;
        const wielder = side === "acting" ? cf.acting : cf.opposing;
        const foe = side === "acting" ? cf.opposing : cf.acting;
        const amount = batch.held
          .filter((pd) => pd.minion === wielder && pd.source === foe)
          .reduce((sum, pd) => sum + pd.amount, 0);
        if (amount <= 0 || !findMinion(this.state, foe)) continue;
        this.pushPendingDamage(cf, { minion: foe, amount, source: null, aggravated: back.aggravated });
      }
      this.sortDamage(cf, cf.pendingDamage);
      // A new item gets its own window, even in a queue of the same length.
      delete cf.damageCycle;
      delete cf.damageCycleLen;
      return true;
    }
    if (!batch.applying) {
      batch.applying = true;
      this.sortDamage(cf, batch.held);
    }
    // A vampire about to be burned is asked about before the next item.
    while (batch.held.length > 0 && !this.burnWaiting()) {
      this.resolveCombatDamage(cf, batch.held.shift()!);
    }
    if (batch.held.length === 0) delete cf.strikeBatch;
    return true;
  }

  /** An item is done being prevented: applied now, or with the rest of its
   *  strike resolution (`strikeBatch`). */
  private damageSettled(cf: CombatFrame, pd: PendingDamage): void {
    if (cf.strikeBatch && !cf.strikeBatch.applying) cf.strikeBatch.held.push(pd);
    else this.resolveCombatDamage(cf, pd);
  }

  /** "During each strike resolution this round, the opposing minion takes
   *  environmental damage equal to the amount of damage they successfully
   *  inflict on this vampire" (Blood of Acid). */
  returnStrikeDamage(play: CardPlayFrame, aggravated: boolean): void {
    const cf = this.requireCombat();
    (cf.damageReturned ??= {})[this.sideOf(cf, play.minion)] = { aggravated };
  }

  // -- combat-card operations (EngineOps) -----------------------------------

  chooseCardStrike(play: CardPlayFrame, strike: CardStrikeParams): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    // "Strikes that REQUIRE POTENCE" (Increased Strength) — the disciplines
    // the card's played mode needed, asked of the one central query, so a
    // bespoke strike card is covered too. Stamped on BOTH branches below:
    // a weapon strike a Potence card made requires Potence (owner ruling
    // 2026-12-01, docs/commons-design.md §3.2).
    const required = this.handler(play.card.name).requiresDisciplines?.(
      play.mode,
      play.params["variant"],
    ) ?? [];
    const disciplines = required.length ? { disciplines: [...required] } : {};
    // "…OR USE A MELEE WEAPON STRIKE, at +N damage" (Anticipation): the
    // weapon's own strike, with the card's bonus added on top. It is a
    // WEAPON strike for every later question — `weaponDamageNullified`
    // and Kevlar Vest both ask (docs/last-combat-design.md §4).
    if (strike.useWeapon && play.minion) {
      const entry = this.findEntry(strike.useWeapon);
      const bearer = findMinion(this.state, play.minion);
      if (entry && bearer?.attached.some((p) => p.card.id === strike.useWeapon)) {
        // The WEAPON'S OWN strike, plus the card's bonus. This used to be a
        // bare strength-plus-bonus strike: `damage: null` and `ranged: false`
        // hard-coded, and the weapon's own handBonus dropped — so a Sword's +1
        // and a gun's reach both vanished when a card said "or use a weapon
        // strike". docs/bigger-strikes-design.md §3
        const ws = this.registry[entry.card.name]?.weaponStrike;
        const cardBonus = strike.handBonus ?? 0;
        // A FIXED-damage weapon (a gun) ignores `handBonus` at resolution, so
        // the card's bonus has to fold into the number; a strength-based one
        // (every melee weapon in the pool) takes it as a bonus.
        // Kerrie's second strike has its own reach and bonus.
        const alt = strike.useAlternateStrike ? ws?.alternate : undefined;
        const own = strike.useSuperiorStrike ? ws?.superiorDamage : ws?.damage;
        const fixed = own ?? null;
        // "Adding damage to the Ring strike will not deal damage"
        // [RTR 19960221].
        const inflicts = !ws?.sendsToTorpor;
        // A use of the weapon like any other: "can be used to strike only
        // once each round".
        if (ws?.usableOnce === "combat") this.markUsedThisCombat(strike.useWeapon);
        else if (ws?.usableOnce === "round") this.markUsedThisRound(strike.useWeapon);
        cf.strikes[side] = {
          source: "weapon",
          // By CARD, as the weapon's own strike names it: Armor of
          // Vitality, the Wooden Stake and Hexaped all ask which weapon.
          weaponCard: strike.useWeapon,
          name: entry.card.name,
          // Bundi's is still a hand strike here [LSJ 20090114].
          ...(ws?.handStrike ? { handStrike: true } : {}),
          handBonus: fixed === null ? ((alt ?? ws)?.handBonus ?? 0) + cardBonus : 0,
          ...disciplines,
          damage: fixed === null ? null : inflicts ? fixed + cardBonus : fixed,
          ranged: (alt ?? ws)?.ranged ?? false,
          ...(alt?.turnsDown ? { turnsWeaponDown: true as const } : {}),
          ...(inflicts ? {} : TORPOR_STRIKE),
          combatEnds: false,
          unlockSelf: false,
          dodge: false,
          aggravated: (ws?.aggravated ?? false) || (strike.aggravated ?? false),
          stealBlood: 0,
          ...(strike.undodgeable ? { undodgeable: true } : {}),
          ...(strike.firstStrike ? { firstStrike: true } : {}),
          ...(strike.capDamage !== undefined ? { capDamage: strike.capDamage } : {}),
        };
        this.emit({
          type: "StrikeChosen",
          minion: play.minion,
          strike: `${entry.card.name} (+${strike.handBonus ?? 0})`,
        });
        return;
      }
    }
    cf.strikes[side] = {
      // A weapon played by hand strikes as that weapon (step 6), by CARD.
      source: strike.weaponCard ? "weapon" : "card",
      ...(strike.weaponCard ? { weaponCard: strike.weaponCard } : {}),
      name: play.card.name,
      ...(strike.handStrike ? { handStrike: true } : {}),
      handBonus: strike.handBonus ?? 0,
      ...disciplines,
      damage: strike.damage ?? null,
      ranged: strike.ranged ?? false,
      combatEnds: strike.combatEnds ?? false,
      unlockSelf: strike.unlockSelf ?? false,
      ...(strike.unlockOpponent ? { unlockOpponent: true as const } : {}),
      dodge: strike.dodge ?? false,
      aggravated: strike.aggravated ?? false,
      stealBlood: strike.stealBlood ?? 0,
      ...(strike.stealMaster ? { stealMaster: { cardId: play.card.id, name: play.card.name } } : {}),
      ...(strike.burnRetainer ? { burnRetainer: strike.burnRetainer } : {}),
      ...(strike.endsCombatAfter ? { endsCombatAfter: true as const } : {}),
      ...(strike.undodgeable ? { undodgeable: true } : {}),
          ...(strike.firstStrike ? { firstStrike: true } : {}),
          ...(strike.capDamage !== undefined ? { capDamage: strike.capDamage } : {}),
      ...(strike.torporAfterDamage !== undefined
        ? { torporAfterDamage: { limit: strike.torporAfterDamage, taken: 0 } }
        : {}),
      // Stunt Cycle's two riders (docs/brujah-antitribu-design.md §7.3).
      ...(strike.preventOpposing ? { preventOpposing: strike.preventOpposing } : {}),
      ...(strike.escapeBlood ? { escapeBlood: strike.escapeBlood } : {}),
      // Hand play §14.13: riders the strike queues only as it resolves.
      ...(strike.ridersOnResolve?.length ? { ridersOnResolve: [...strike.ridersOnResolve] } : {}),
      // "Strike: destroy equipment" / "steal weapon" — the chosen card
      // rides in the option id (§2).
      ...(strike.burnEquipment ? { burnEquipment: strike.burnEquipment } : {}),
      ...(strike.stealEquipment ? { stealEquipment: strike.stealEquipment } : {}),
      // "This striking vampire also takes N aggravated damage" (Burst of
      // Sunlight) — the same field a weapon's `selfDamageOnStrike` fills,
      // and `anyRange` unless the card says "at close range" (Breath of the
      // Dragon), which is what `selfDamageAtCloseRange` is to a weapon.
      ...(strike.selfDamage
        ? {
            bearerSelfDamage: {
              amount: strike.selfDamage.amount,
              aggravated: strike.selfDamage.aggravated ?? false,
              ...(strike.selfDamage.closeRangeOnly ? {} : { anyRange: true }),
            },
          }
        : {}),
      ...(strike.attachToSelf
        ? {
            attachToSelf: {
              cardId: play.card.id,
              name: play.card.name,
              controller: play.seat,
              ...(strike.attachToSelf.statics !== undefined
                ? { statics: strike.attachToSelf.statics }
                : {}),
              ...(strike.attachToSelf.tags !== undefined
                ? { tags: strike.attachToSelf.tags }
                : {}),
            },
          }
        : {}),
      ...(strike.attachToVictim
        ? {
            attachToVictim: {
              cardId: play.card.id,
              name: play.card.name,
              controller: play.seat,
              ...(strike.attachToVictim.counters !== undefined
                ? { counters: strike.attachToVictim.counters }
                : {}),
              ...(strike.attachToVictim.counterSink !== undefined
                ? { counterSink: strike.attachToVictim.counterSink }
                : {}),
              ...(strike.attachToVictim.statics !== undefined
                ? { statics: strike.attachToVictim.statics }
                : {}),
              ...(strike.attachToVictim.bearerUnlockBurn !== undefined
                ? { bearerUnlockBurn: strike.attachToVictim.bearerUnlockBurn }
                : {}),
              ...(strike.attachToVictim.strengthAfterStep ? { strengthAfterStep: true } : {}),
              ...(strike.attachToVictim.tags !== undefined
                ? { tags: strike.attachToVictim.tags }
                : {}),
            },
          }
        : {}),
      ...(strike.incapacitate ? { incapacitate: true } : {}),
      ...(strike.incapacitateVampireOnly ? { incapacitateVampireOnly: true } : {}),
      ...(strike.incapacitateAllyOnly ? { incapacitateAllyOnly: true } : {}),
      ...(strike.incapacitateSkipUnlock ? { incapacitateSkipUnlock: true } : {}),
      ...(strike.noPreventBy?.length ? { noPreventBy: strike.noPreventBy } : {}),
    };
    this.emit({
      type: "StrikeChosen",
      minion: side === "acting" ? cf.acting : cf.opposing,
      strike: play.card.name,
    });
  }

  /** Grant additional strikes for this round (Blur etc.); a "(limited)"
   *  source consumes the one-per-round allowance (p. 32). */
  grantAdditionalStrike(play: CardPlayFrame, count: number, limited: boolean): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    // "…cannot use any additional strikes … this round" (Target Head) —
    // the grant simply does not happen. [LSJ 20011214-5]: the minion
    // "cannot play a card that provides an additional strike, EVEN IF
    // JUST TO BENEFIT FROM ANOTHER EFFECT", which the option enumerator
    // enforces; this is the same bar for a grant from a card in play.
    if (cf.noAdditionalStrikes?.[side]) return;
    cf.additionalStrikes[side] += count;
    if (limited) cf.usedLimitedAddl[side] = true;
  }

  /** "…: burn weapon" — a SPECIFIED strike offered in `chooseStrike`,
   *  the `grantedCombatEnds` shape. docs/cheap-tail-design.md §4 */
  grantBurnEquipmentStrike(play: CardPlayFrame): void {
    this.grantStrikeTo(this.sideOf(this.requireCombat(), play.minion), { kind: "burnEquipment" });
  }

  /** "1 additional strike: dodge" (Wind Dance superior) — the additional
   *  sub-round's strike is FORCED. Where `grantStrikeTo` adds an option,
   *  this removes the others (docs/ledger-closeout.md §3). */
  forceAdditionalStrike(play: CardPlayFrame, kind: StrikeKind): void {
    const cf = this.requireCombat();
    cf.forcedAdditionalStrike[this.sideOf(cf, play.minion)] = kind;
  }

  /** "This vampire gains blood equal to the amount of blood LOST by the
   *  opposing vampire to damage this round" (Taste of Vitae) — blood
   *  lost, which is not damage taken (docs/last-combat-design.md §2). */
  gainOpposingBloodLost(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    const other = side === "acting" ? "opposing" : "acting";
    const gained = cf.bloodLostThisRound?.[other] ?? 0;
    if (gained > 0 && play.minion) {
      this.emit({ type: "BloodGained", minion: play.minion, amount: gained });
    }
  }

  /** Is this strike a GUN's? A weapon strike whose card carries the
   *  `gun` tag — the same pair `weaponDamageNullified` reads. Kevlar
   *  Vest is the only card that asks. docs/last-combat-design.md §5 */
  /**
   * Open the before-resolution window, or say there is nothing to open.
   *
   * RECORDED DEVIATION, and the same one `combat.damageResolution` and
   * `action.afterResolution` already carry: only the seats that could play
   * something here are asked, rather than every seat unconditionally the
   * way beforeRange / beforeStrikes / endOfRound do. This window sits
   * between declaration and resolution of EVERY strike pair in every round
   * of every combat, so an empty question would multiply the decisions.
   *
   * "Could" is the deck-gated question (`seatCouldPlayIn`), asked with the
   * step set. It used to be "can this hand play one now?", which told the
   * table that somebody held one. docs/tzimisce-design.md §8.5,
   * docs/ammo-design.md §2, docs/outside-combat-design.md §2
   */
  private openBeforeResolution(cf: CombatFrame): boolean {
    const { step } = cf;
    cf.step = "beforeResolution";
    const order = this.combatOrder(cf).filter((s) =>
      this.seatCouldPlayIn(s, "combat.beforeResolution"),
    );
    if (order.length === 0) {
      cf.step = step;
      return false;
    }
    cf.cycle = newCycle(order);
    return true;
  }

  /** Who is asked in a combat step, in order: the acting Methuselah, the
   *  defending one, then the rest clockwise (p. 8). Every step that asks the
   *  whole table reads it here. It used to be copied from the step before,
   *  so a step that asks only some seats (`openBeforeResolution`) left the
   *  others out of every later step of that combat.
   *  docs/tzimisce-design.md §8.3 */
  private combatOrder(cf: CombatFrame): SeatId[] {
    return sequencingOrder(this.state, cf.actingSeat, [cf.opposingSeat]);
  }

  /** What the weapon behind this strike marks its damage with. Read before
   *  any blow lands (`marksAtStart`), never as the damage is made. */
  private weaponMarksOf(
    strike: Strike,
  ): Pick<PendingDamage, "fromWeapon" | "fromGun" | "fromMeleeWeapon" | "torporOver" | "burnsIfPreventedBy"> {
    const melee = this.meleeWeaponOf(strike);
    return {
      ...(this.isWeaponStrike(strike) ? { fromWeapon: true } : {}),
      ...(this.isGunStrike(strike) ? { fromGun: true } : {}),
      ...(melee ? { fromMeleeWeapon: melee } : {}),
      ...this.torporOverOf(strike),
      ...this.burnsIfPreventedOf(strike),
    };
  }

  /** The melee weapon this strike was made with, if it was one — by CARD,
   *  never by name, for the reason `isGunStrike` gives. */
  private meleeWeaponOf(strike: Strike): CardInstanceId | null {
    if (strike.source !== "weapon" || !strike.weaponCard) return null;
    return this.findEntry(strike.weaponCard)?.tags.includes("melee") ? strike.weaponCard : null;
  }

  /** The Wooden Stake's clause on this strike's damage, whether the bearer
   *  strikes with it or a card says "use a melee weapon strike". */
  private torporOverOf(strike: Strike): Pick<PendingDamage, "torporOver"> {
    if (strike.source !== "weapon" || !strike.weaponCard) return {};
    const entry = this.findEntry(strike.weaponCard);
    const over = entry ? this.registry[entry.card.name]?.weaponStrike?.torporOverDamage : undefined;
    return over === undefined ? {} : { torporOver: { card: strike.weaponCard, damage: over } };
  }

  /** Poker's burn clause on this strike's damage, on the same terms. */
  private burnsIfPreventedOf(strike: Strike): Pick<PendingDamage, "burnsIfPreventedBy"> {
    if (strike.source !== "weapon" || !strike.weaponCard) return {};
    const entry = this.findEntry(strike.weaponCard);
    const discipline = entry ? this.registry[entry.card.name]?.weaponStrike?.burnsIfPreventedBy : undefined;
    return discipline === undefined ? {} : { burnsIfPreventedBy: { card: strike.weaponCard, discipline } };
  }

  /**
   * Prevent up to `amount` of one item's damage: THE ONE place an item is
   * lowered, so that every prevention logs what it really prevented and says
   * what its card required. "If all of the damage done by this strike is
   * prevented by a card or cards that require Fortitude" (Poker) is over at
   * the first point that anything else prevents, and met when the item
   * reaches 0. The caller takes an empty item off the queue.
   * docs/sabbat-clans-design.md §8
   */
  private lowerDamage(cf: CombatFrame, pd: PendingDamage, amount: number, requires: readonly string[]): void {
    const prevented = Math.min(amount, pd.amount);
    this.emit({ type: "DamagePrevented", minion: pd.minion, amount: prevented });
    pd.amount -= prevented;
    const burns = pd.burnsIfPreventedBy;
    if (!burns) return;
    if (!requires.includes(burns.discipline)) delete pd.burnsIfPreventedBy;
    else if (pd.amount <= 0) (cf.weaponsToBurn ??= []).push(burns.card);
  }

  /** What the card being played requires, at the level it's played at. */
  private playRequires(play: CardPlayFrame): string[] {
    return this.registry[play.card.name]?.requiresDisciplines?.(play.mode, play.params["variant"]) ?? [];
  }

  /**
   * "Damage from weapons" (Mictlantecuhtli, §14.17.16): a strike made WITH
   * a weapon card — its own strike, an additional strike with it, or a
   * card's "use a melee weapon strike at +N" (Anticipation), whose bonus
   * inherits the weapon's properties [TOM 19960225]. Bundi's "hand strike
   * at +1 damage" is "both a hand strike and a melee weapon strike".
   *
   * Asked of the CARD's "weapon" tag, not of `source === "weapon"` alone:
   * the weapon op also carries strikes printed on cards that are no weapon
   * (an ally's "strike: 2R damage", Heroic Might's), which Mictlantecuhtli
   * still takes. By card, then by name, as `isGunStrike` reads it, and a
   * weapon that has left play is read off its handler's printed tags.
   */
  private isWeaponStrike(strike: Strike): boolean {
    if (strike.source !== "weapon") return false;
    if (strike.weaponCard) {
      const entry = this.findEntry(strike.weaponCard);
      if (entry) return entry.tags.includes("weapon");
    }
    if (!strike.name) return false;
    for (const s of this.state.seats) {
      for (const m of s.minions) {
        for (const p of m.attached) {
          if (p.card.name === strike.name) return p.tags.includes("weapon");
        }
      }
    }
    return this.registry[strike.name]?.permanentTags?.includes("weapon") ?? false;
  }

  private isGunStrike(strike: Strike): boolean {
    if (strike.source !== "weapon") return false;
    // BY CARD when the strike names one. The name search below takes the
    // FIRST weapon called that anywhere on the table, which is a wrong
    // answer the moment two minions in a combat both carry a .44 Magnum —
    // and every weapon strike now records its card, so the search is only
    // a fallback for a strike built before that. docs/ammo-design.md §3
    if (strike.weaponCard) {
      return this.findEntry(strike.weaponCard)?.tags.includes("gun") ?? false;
    }
    if (!strike.name) return false;
    for (const s of this.state.seats) {
      for (const m of s.minions) {
        for (const p of m.attached) {
          if (p.card.name === strike.name) return p.tags.includes("gun");
        }
      }
    }
    return false;
  }

  /** A specified strike granted to one side, spent when taken
   *  (docs/weapon-riders-design.md §1). */
  grantStrikeTo(side: "acting" | "opposing", grant: GrantedStrike): void {
    const cf = this.requireCombat();
    cf.grantedStrikes ??= { acting: [], opposing: [] };
    cf.grantedStrikes[side].push(grant);
  }

  /** The minion-addressed form, for a card in play whose bearer is a
   *  combatant (Treasured Samadji). */
  grantStrikeToMinion(minion: MinionId, grant: GrantedStrike): void {
    this.grantStrikeTo(this.sideOf(this.requireCombat(), minion), grant);
  }

  /** "Strike: dodge", chosen outright, for a card in play that gives more with
   *  it (Juggler). `grantStrikeToMinion` only adds an option, and its bearer
   *  may still strike another way. docs/red-list-design.md §8 */
  chooseDodge(minion: MinionId, name: string): void {
    const cf = this.requireCombat();
    cf.strikes[this.sideOf(cf, minion)] = { ...HAND_STRIKE, name, damage: 0, dodge: true };
    this.emit({ type: "StrikeChosen", minion, strike: "dodge" });
  }

  /** "…their initial strike that round must be with this weapon"
   *  (Sniper Rifle) — the .44 ruling's commitment, from a card in play.
   *  `additional`: "an additional strike, only usable to strike with this
   *  gun" (AK-47, Caseless Rounds), so it holds past the initial strike. */
  commitStrikeTo(minion: MinionId, cardId: CardInstanceId, additional = false): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, minion);
    cf.committedStrike[side] = cardId;
    if (additional) (cf.committedAdditional ??= {})[side] = true;
  }

  /** "Set the range for the round": the range, and the round's mark, so
   *  Determine Range is skipped and no other effect can reset it
   *  [RTR 19970630] [ANK 20180720] [PIB 20120214]. Every set-the-range
   *  card calls this, so it is also where "that effect has priority" is
   *  re-derived at resolution: a range already set this round stays, and
   *  the answer is false. Hand play §14.17.5. */
  setCombatRange(range: "close" | "long"): boolean {
    const cf = this.requireCombat();
    if (rangeAlreadySet(cf)) return false;
    cf.range = range;
    cf.rangeSetThisRound = true;
    return true;
  }

  /** "Once each combat" for an ability that is not a prevention (Sword of
   *  the Archangel's cancel) — the same latch `preventDamageAbility`
   *  writes with `scope: "combat"`. */
  markUsedThisCombat(cardId: CardInstanceId): void {
    const cf = this.requireCombat();
    if (!cf.usedThisCombat.includes(cardId)) cf.usedThisCombat.push(cardId);
  }

  /** "Once each round" (Combat Shotgun, Mark V) — the sibling latch, which
   *  the engine already empties at the start of every round. */
  markUsedThisRound(cardId: CardInstanceId): void {
    const cf = this.requireCombat();
    if (!cf.usedThisRound.includes(cardId)) cf.usedThisRound.push(cardId);
  }

  /** The minion-addressed form of `grantAdditionalStrike`, for a card in
   *  play (which has no `CardPlayFrame`). */
  grantAdditionalStrikeTo(minion: MinionId, count: number, limited: boolean): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, minion);
    // "…cannot use any additional strikes … this round" (Target Head) —
    // the grant simply does not happen. [LSJ 20011214-5]: the minion
    // "cannot play a card that provides an additional strike, EVEN IF
    // JUST TO BENEFIT FROM ANOTHER EFFECT", which the option enumerator
    // enforces; this is the same bar for a grant from a card in play.
    if (cf.noAdditionalStrikes?.[side]) return;
    cf.additionalStrikes[side] += count;
    if (limited) cf.usedLimitedAddl[side] = true;
  }

  /**
   * "Once each combat, Black Spiral Buddy gets an additional strike
   * (limited)": he can't choose not to [PIB 20121028]. Additional strikes are
   * announced after the first pair (p. 30), so that is when it's given, in the
   * first round in which he can use it. That isn't a round in which:
   *
   * - he can't use additional strikes (Target Head), or can't strike at all
   *   (One With the Land, Fast Reaction);
   * - another limited source has given him one (p. 30).
   *
   * docs/sabbat-clans-design.md §5 question 9, §8
   */
  private giveOwnAdditionalStrike(cf: CombatFrame, side: "acting" | "opposing"): void {
    if (cf.strikeRound !== "normal") return;
    const m = findMinion(this.state, cf[side]);
    const own = m?.attached.find(
      (p) => p.statics.additionalStrikePerCombat === true && !cf.usedThisCombat.includes(p.card.id),
    );
    if (!m || !own) return;
    if (cf.usedLimitedAddl[side] || cf.noAdditionalStrikes?.[side]) return;
    const cannotStrike = cf.strikeBarred?.round === cf.round && cf.strikeBarred.minion === m.id;
    if (cannotStrike || cf.suppressStrikesRound === cf.round) return;
    this.grantAdditionalStrikeTo(m.id, 1, true);
    this.markUsedThisCombat(own.card.id);
  }

  /** "This vampire cannot use any additional strikes this round"
   *  (Stutter-Step superior). */
  barOwnAdditionalStrikes(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    this.barAdditionalStrikes(cf, this.sideOf(cf, play.minion));
  }

  /** "…cannot USE any additional strikes this round" (Target Head,
   *  Stutter-Step superior). Not only no new ones: a strike already granted
   *  this round is taken away too. */
  private barAdditionalStrikes(cf: CombatFrame, side: "acting" | "opposing"): void {
    cf.noAdditionalStrikes ??= { acting: false, opposing: false };
    cf.noAdditionalStrikes[side] = true;
    cf.additionalStrikes[side] = 0;
  }

  /**
   * Load an ammo card into a gun for the rest of this combat
   * (docs/ammo-design.md §4).
   *
   * Refuses a gun that already has ammo rather than overwriting it: "no
   * more than one ammo card can be used on a gun each combat" is printed
   * on all five cards, and the option enumerator already gates on it — a
   * throw here means the two disagreed, which is a bug worth surfacing
   * rather than a second ammo card silently replacing the first.
   */
  loadAmmo(gun: CardInstanceId, load: AmmoLoad): void {
    const cf = this.requireCombat();
    if (!gun) throw new Error("loadAmmo without a gun");
    if (cf.ammo[gun]) throw new Error("that gun already has ammo this combat");
    cf.ammo[gun] = { ...load };
  }

  /** "Only usable if combat WOULD END. Instead, start a new round"
   *  (Hunting the Quarry superior, Telepathic Tracking superior) — the
   *  ending is replaced, so nothing that would have happened at the end
   *  has happened yet and nothing needs undoing.
   *
   *  After an effect that ended the combat early ("can be played if the
   *  round ends prematurely" [RTR 20030519]), that ending is replaced too:
   *  what it would have done after combat is lost [RTR 20020501]
   *  [LSJ 19980109], Rötschreck's lock and torpor included, and the damage
   *  the ended round never resolved does not reach the new one. The round
   *  boundary in `settleCombat` resets everything else.
   *  docs/round-end-design.md §1, docs/hand-play-design.md §14.17.17 */
  startNewRound(): void {
    const cf = this.requireCombat();
    if (cf.endedPrematurely) {
      cf.endedPrematurely = false;
      dropLostToNewCombat(cf);
      cf.rotschreck = null;
      cf.pendingDamage = [];
      delete cf.strikeBatch;
    }
    cf.willContinue = true;
  }

  /** An "only usable if combat is about to end" card resolved (Hunting the
   *  Quarry basic): "effects that are played when a combat 'would end'
   *  cannot be played afterwards" [ANK 20191219]. */
  markAboutToEndPlayed(): void {
    this.requireCombat().aboutToEndPlayed = true;
  }

  /** "Queue a combat with the opposing minion" (Psyche! superior) — the
   *  combat still ends; `settleCombat` starts the next one at the one
   *  CombatEnded site. docs/keepers-of-tradition-design.md §1 */
  queueRematch(): void {
    this.requireCombat().rematch = true;
  }

  /** "Cancel this acting vampire's strike and choose a new one" (Primal
   *  Instincts superior). The slot is empty again, so `nextStriker` asks this
   *  side alone, and the opposing strike stands. The step before resolution
   *  opens again after the new choice. docs/tzimisce-design.md §8.10 */
  cancelOwnStrike(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    if (!strikeChosen(cf, side)) return;
    takeBackStrike(cf, side);
    cf.step = "chooseStrike";
  }

  /** "Strikes that are not hand strikes cannot be used this round (BY
   *  EITHER COMBATANT)" (Immortal Grapple). */
  restrictToHandStrikes(): void {
    this.requireCombat().handStrikesOnly = true;
  }

  /** "If another round of combat occurs, that round is at close range
   *  (skip the determine range step)" (Immortal Grapple superior). */
  skipNextRangeStep(): void {
    this.requireCombat().skipRangeNextRound = true;
  }

  /**
   * Play an AIM card: the unconditional half now, the rest as a rider.
   *
   * The split is the whole point of the wave. Everything an aim card does
   * to the OPPONENT is written "if any damage from this strike is
   * successfully inflicted on the opposing minion, …", and
   * [RTR 19960221] says so in as many words: an aim can be played on a
   * dodge or a combat-ends strike "but has no effect in that case".
   * Applying any of it here would make that false.
   * docs/aim-design.md §2
   */
  addAimRider(play: CardPlayFrame, rider: Omit<AimRider, "seat">, strikeDamage = 0): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    if (strikeDamage) {
      cf.aimStrikeBonus ??= { acting: 0, opposing: 0 };
      cf.aimStrikeBonus[side] += strikeDamage;
    }
    cf.aimRiders ??= { acting: [], opposing: [] };
    cf.aimRiders[side].push({ ...rider, seat: play.seat });
    if (play.minion) (cf.aimsThisStrike ??= []).push(play.minion);
  }

  /**
   * "…IS SUCCESSFULLY INFLICTED ON THE OPPOSING MINION" — the one moment
   * every aim rider waits for, at the one chokepoint for damage that
   * actually landed.
   *
   * Riders are SPENT as they fire: an aim rides one strike, and a strike
   * can put two packets on a victim (an ammo card's separate aggravated
   * packet), which must not pay the card twice.
   */
  private fireAimRiders(cf: CombatFrame, side: "acting" | "opposing"): void {
    const riders = cf.aimRiders?.[side];
    if (!riders || riders.length === 0) return;
    const victim = side === "acting" ? "opposing" : "acting";
    cf.aimRiders![side] = [];
    for (const r of riders) {
      if (r.barPress) cf.restrict[victim].press = true;
      if (r.barAdditionalStrikes) this.barAdditionalStrikes(cf, victim);
      if (r.strengthPenalty) {
        cf.strengthBonus[victim] -= r.strengthPenalty;
      }
      if (r.moveDisciplines) {
        cf.moveDisciplines ??= { acting: null, opposing: null };
        cf.moveDisciplines[victim] = [...r.moveDisciplines];
      }
      // "You may set the range for the NEXT round" — earned here, asked at
      // the round boundary, because the press step has not run yet and
      // there may be no next round to set a range for.
      if (r.setRangeNextRound) {
        (cf.pendingSetRange ??= []).push({
          seat: r.seat,
          cardName: r.cardName,
          cardId: r.cardId,
        });
      }
      // "You may destroy a weapon he or she has" is answered now: raised
      // here it pushes a choice frame immediately — `deferChoices` is only
      // set while an ACTION resolves — so the weapon is gone before the
      // round can offer another strike with it.
      this.askAimedWeapon(r, side === "acting" ? cf.opposing : cf.acting);
    }
  }

  /** "…and you may destroy a weapon he or she has" (Target Hand), if there
   *  is one. In combat, and after it for a strike whose damage waits until
   *  then (Riposte). */
  private askAimedWeapon(r: AimRider, victim: MinionId): void {
    if (!r.destroyWeapon) return;
    if (!findMinion(this.state, victim)?.attached.some((p) => p.tags.includes("weapon"))) return;
    this.raiseChoice({
      seat: r.seat,
      cardName: r.cardName,
      cardId: r.cardId,
      key: AIM_BURN_WEAPON,
      params: { victim },
      optional: true,
    });
  }

  /** "The bearer gets 1 press (mandatory), only usable to continue combat
   *  during the first round" (Talbot's Chainsaw) — owed while it is round
   *  1, nothing has pressed to continue yet, the side may press at all,
   *  and this side has not spent it. A press to END cancels it like any
   *  other (p. 30; owner ruling 2026-11-02), and then it is spent.
   *  docs/equipment-rush-design.md §3 */
  private mandatoryPressOwed(cf: CombatFrame, side: "acting" | "opposing"): boolean {
    if (cf.step !== "press" || cf.round !== 1 || cf.willContinue) return false;
    if ((cf.moveDisciplines?.[side] ?? null) !== null || pressBarred(cf, side, true)) return false;
    if (cf.mandatoryPressSpent?.includes(side)) return false;
    const m = findMinion(this.state, side === "acting" ? cf.acting : cf.opposing);
    const foe = findMinion(this.state, side === "acting" ? cf.opposing : cf.acting);
    // A press is owed only into a combat that can continue.
    if (!m || !foe || !isReady(m) || !isReady(foe)) return false;
    return m.attached.some((p) => p.statics.mandatoryFirstRoundPress === true);
  }

  grantContinueOnlyPress(minion: MinionId, count: number): void {
    const cf = this.requireCombat();
    cf.pressesContinueOnly ??= { acting: 0, opposing: 0 };
    cf.pressesContinueOnly[this.sideOf(cf, minion)] += count;
  }

  /** "…with an optional press only usable to continue combat" on a STRIKE
   *  (Mighty Grapple superior) — this round only [TOM 19960521].
   *  docs/commons-design.md §2 */
  grantRoundContinueOnlyPress(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    cf.pressesContinueOnlyRound ??= { acting: 0, opposing: 0 };
    cf.pressesContinueOnlyRound[this.sideOf(cf, play.minion)] += 1;
    if (play.minion) this.emit({ type: "PressGranted", minion: play.minion });
  }

  /**
   * The press step has just begun (p. 32). Three things happen before anyone
   * is asked, in this order:
   *
   * 1. "…takes 1 unpreventable damage DURING THE PRESS STEP each round"
   *    (Drawing Out the Beast superior). The step is reached only when both
   *    combatants are still ready, so "it does not happen if combat ends
   *    early" [LSJ 20010312] needs no check of its own. Unpreventable, so
   *    `inflictRoundDamage` resolves it on the spot; if it sends a
   *    combatant to torpor, `settleCombat`'s readiness check ends combat.
   * 2. Each Trap with a counter burns one and "provides 1 press to
   *    continue combat", applied BEFORE any other press [ANK 20200525-1].
   *    It is a standing press, so either combatant may cancel it with a
   *    press to end (p. 32) and the ordinary alternation does the rest.
   *    A Frenzy played this round gives its round a press the same way, and
   *    all of them share one queue, so only one press stands at a time.
   * 3. "During the press step each round, draw one card. Discard down to
   *    your hand size afterward" (Improvised Tactics), before the first
   *    press is asked for, so the card drawn can be the press. Not when
   *    combat ends before this step [LSJ 20010312].
   *
   * docs/commons-design.md §2, docs/anarchs-design.md §8.6
   */
  private enterPressStep(cf: CombatFrame): void {
    for (const r of cf.roundDamage) {
      if (r.when === "pressStep") this.inflictRoundDamage(cf, r);
    }
    if (!this.combatantReady(cf.acting) || !this.combatantReady(cf.opposing)) return;
    this.standProvidedPresses(cf);
    for (const d of cf.pressStepDraws ?? []) {
      this.drawCards(d.seat, 1);
      this.discardDownToHandSize(d.seat, d.name, d.cardId);
    }
  }

  /** The presses that the round's own providers give: each Trap with a
   *  counter, and each Frenzy played this round. */
  private standProvidedPresses(cf: CombatFrame): void {
    let provided = 0;
    for (const f of cf.roundFrenzies ?? []) {
      this.emit({ type: "PressUsed", seat: f.seat, toContinue: true });
      provided += 1;
    }
    for (const id of cf.traps ?? []) {
      const found = this.allEntries().find((e) => e.entry.card.id === id);
      if (!found || (found.entry.counters ?? 0) <= 0) continue;
      this.emit({ type: "CountersChanged", cardId: id, delta: -1 });
      this.emit({ type: "PressUsed", seat: found.owner.seat, toContinue: true });
      provided += 1;
    }
    if (provided === 0) return;
    cf.willContinue = true;
    cf.trapPressesQueued = provided - 1;
  }

  /** A press to END just cancelled the standing press (p. 32). A second
   *  Trap's or Frenzy's press was waiting behind it — "another press to
   *  continue cannot be used while one stands" [ANK 20200525-1] — and now
   *  stands. */
  private restandTrapPress(cf: CombatFrame): void {
    if (cf.willContinue || (cf.trapPressesQueued ?? 0) <= 0) return;
    cf.trapPressesQueued! -= 1;
    cf.willContinue = true;
  }

  /** "Put this card in play with 3 counters … Burn this card at the end of
   *  combat" (Trap). A seat permanent, not an attachment: the card is the
   *  press's source, and a minion that cannot use presses can still play
   *  it [LSJ 20040521]. docs/commons-design.md §2 */
  putTrapInPlay(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    this.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: [play.card.name],
      counters: 3,
    });
    (cf.traps ??= []).push(play.card.id);
    this.addAfterCombatRider({ kind: "burnCard", cardId: play.card.id });
  }

  /** "After any Methuselah plays an investment card, add 1 blood to this
   *  card" (Swiss Cut). Called at both `CardPlayed` sites, beside
   *  `noteCardPlayedInCombat`, so a card played any way is seen, and before
   *  any cancel, because a cancelled card is still played.
   *  docs/x-cost-investments-design.md §3.3 */
  private notifyCardPlayed(
    card: { id: CardInstanceId; name: string },
    seat: SeatId,
    played: { mode: DisciplineLevel | null; variant?: string; minion: MinionId | null },
  ): void {
    const tags = this.registry[card.name]?.permanentTags ?? [];
    const info = {
      cardId: card.id,
      name: card.name,
      seat,
      tags,
      mode: played.mode,
      ...(played.variant !== undefined ? { variant: played.variant } : {}),
      minion: played.minion,
    };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onCardPlayed?.(entry, owner, info, this);
    }
  }

  /** "Each time a card is played this combat, reset the number of counters
   *  on this card to 3" (Trap). Owner ruling 2026-11-29: a card played by
   *  the controller of EITHER combatant, and by nobody outside the combat.
   *  Called at both `CardPlayed` sites. docs/commons-design.md §2 */
  private noteCardPlayedInCombat(seat: SeatId): void {
    const cf = this.combatFrame();
    if (!cf || (seat !== cf.actingSeat && seat !== cf.opposingSeat)) return;
    // "If three rounds of combat pass with no cards played" (Undead
    // Persistence) — the same signal, the same owner ruling (2026-12-01).
    cf.cardPlayedThisRound = true;
    cf.quietRounds = 0;
    for (const id of cf.traps ?? []) {
      const found = this.allEntries().find((e) => e.entry.card.id === id);
      if (!found) continue;
      const delta = 3 - (found.entry.counters ?? 0);
      if (delta !== 0) this.emit({ type: "CountersChanged", cardId: id, delta });
    }
  }

  applyManeuver(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.range = cf.range === "close" ? "long" : "close";
    // The opponent may now offset; no two maneuvers in a row (p. 29).
    cf.awaiting = side === "acting" ? "opposing" : "acting";
    cf.declines = 0;
    this.emit({ type: "RangeSet", range: cf.range });
  }

  /**
   * "To use a maneuver from a strike card, the minion plays the strike card
   * during this step instead of during the choose strike step" and is
   * "effectively choosing their strike as well" (p. 29). The card has just
   * resolved and set its strike, so hold that strike for the minion's turn
   * to choose, commit the minion to it, and make the maneuver.
   * docs/lasombra-design.md §8.5
   */
  private maneuverWithStrikeCard(play: CardPlayFrame, parent: Frame | null): void {
    if (parent?.kind !== "combat" || parent.step !== "range" || !play.minion) return;
    if (parent.acting !== play.minion && parent.opposing !== play.minion) return;
    const side = this.sideOf(parent, play.minion);
    const strike = parent.strikes[side];
    if (!strike) return;
    noteStrikeGifts(parent);
    parent.strikes[side] = null;
    parent.heldStrike = { ...parent.heldStrike, [side]: strike };
    parent.committedStrike[side] = play.card.id;
    this.applyManeuver(play);
  }

  maneuverWithChosenStrike(play: CardPlayFrame): void {
    this.maneuverWithStrikeCard(play, this.requireCombat());
  }

  applyPressCard(play: CardPlayFrame, toContinue: boolean): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.willContinue = toContinue;
    cf.awaiting = side === "acting" ? "opposing" : "acting";
    cf.declines = 0;
    this.emit({
      type: "PressUsed",
      seat: side === "acting" ? cf.actingSeat : cf.opposingSeat,
      toContinue,
    });
    if (toContinue) this.pressToContinueToll(cf, side);
    else this.restandTrapPress(cf);
  }

  /**
   * "A vampire burns 1 blood AFTER USING A PRESS TO CONTINUE combat with
   * her" (Petra). Asked at both places a press is used — a press card and
   * a spent press credit — so neither path can skip it. A VAMPIRE pays; an
   * ally pressing against her owes nothing, as printed.
   * docs/first-blood-nosferatu-design.md §5
   */
  private pressToContinueToll(cf: CombatFrame, side: "acting" | "opposing"): void {
    const presser = findMinion(this.state, side === "acting" ? cf.acting : cf.opposing);
    const foe = findMinion(this.state, side === "acting" ? cf.opposing : cf.acting);
    if (!presser || !foe || presser.kind !== "vampire") return;
    let toll = 0;
    for (const p of foe.attached) toll += p.statics.pressToContinueBloodToll ?? 0;
    const amount = Math.min(toll, presser.blood);
    if (amount > 0) this.emit({ type: "BloodBurned", minion: presser.id, amount });
  }

  /** "If that minion does not block the action, burn N POOL after action
   *  resolution" (WMRH Talk Radio) — the seat-charged variant of the
   *  penalty below. docs/action-time-locations-design.md §3 */
  registerNotBlockPoolPenalty(minion: MinionId, amount: number, seat: SeatId): void {
    const af = this.action();
    if (!af) throw new Error("registerNotBlockPoolPenalty outside an action");
    af.notBlockPenalties.push({ minion, amount, seat });
  }

  /** "After action resolution, if that action was successful, unlock the
   *  acting minion" (Warsaw Station). */
  registerUnlockOnSuccess(minion: MinionId): void {
    const af = this.action();
    if (!af) throw new Error("registerUnlockOnSuccess outside an action");
    af.unlockOnSuccess.push(minion);
  }

  registerNotBlockPenalty(play: CardPlayFrame, amount: number): void {
    const af = this.action();
    if (!af) throw new Error("not-block penalty outside an action");
    if (!play.minion) throw new Error("not-block penalty without a minion");
    af.notBlockPenalties.push({ minion: play.minion, amount });
  }

  /** `entry` is the card that grants the action, or null for the rulebook's
   *  own: the rush into a marked Red List minion (p. 41), whose use is kept
   *  per vampire on the turn frame, not per copy of a card. */
  announceEntryAction(
    entry: PermanentInPlay | null,
    minionId: MinionId,
    args: {
      effect?: { key: string; params?: Record<string, string> };
      targetMinion?: MinionId | null;
      targetMinions?: MinionId[];
      targetPermanent?: CardInstanceId | null;
      stealth?: number;
      cost?: { pool?: number; blood?: number; edge?: true };
      riders?: { maneuver?: number; press?: number; strength?: number };
      /** Defaults to `cardEffect`, which every granted action was before
       *  Codex of the Edenic Groundskeepers wanted a granted BLEED. */
      actionKind?: ActionKind;
      /** "…as a +1 stealth POLITICAL action" (Anarch Revolt, War of Ages):
       *  one per vampire per turn (p. 24), and undirected — which is why
       *  such a grant passes no `targetPermanent` even though it is aimed
       *  at a card in play. docs/pool-drain-design.md §6 */
      political?: boolean;
      /** The card whose referendum a successful political action calls. */
      referendumSource?: { cardName: string; cardInstanceId: CardInstanceId };
      requires?: { clans: string[] };
      rushTargetFilter?: RushTargetFilter;
      targetSeat?: SeatId | null;
      /** "…as an undirected +1 stealth EQUIP action" (Filchware's Pawn
       *  Shop, hand play §12.10.4): the sort the action is, which a card
       *  announcing it would have told by its type (p. 21–24). */
      cardTypes?: PlayCostCardType[];
      cannotBlock?: MinionId[];
    },
  ): void {
    const m = getMinion(this.state, minionId);
    const seat = m.controller;
    const actionId = this.freshId("action-");
    // Taking an action locks the acting minion (p. 19); the per-minion
    // per-copy use is recorded at announcement — it holds even if the
    // action is blocked (p. 20; there is no cancel window for
    // entry-granted actions, only for cards).
    this.emit({ type: "MinionLocked", minion: m.id });
    // The key says which grant was used, so a bleed is a "bleed": filed as
    // a rush, it was never found by the bleed grant's own limit, and would
    // have used up a rush printed on the same card.
    const key = args.effect?.key ?? (args.actionKind === "bleed" ? "bleed" : "enterCombat");
    const grant = args.effect?.params?.["grant"];
    if (entry) {
      (entry.grantedActionUses ??= []).push({
        minion: m.id,
        key,
        ...(grant !== undefined ? { grant } : {}),
      });
    } else {
      // "Each vampire can perform this action only once each turn" (p. 41).
      const tf = this.state.frames[0];
      if (tf?.kind === "turn") tf.redListActed = [...(tf.redListActed ?? []), m.id];
    }

    // "This vampire can BLEED as a Ⓓ action" (Codex of the Edenic
    // Groundskeepers). A granted action was always `cardEffect`; a granted
    // bleed follows all bleed rules (p. 23) exactly as an enhanced bleed
    // from a card does — one per minion per turn, prey as the default
    // target, directed. docs/granted-bleed-design.md
    const actionKind = args.actionKind ?? "cardEffect";
    if (actionKind === "bleed") m.bledThisTurn = true;
    // One political action per vampire per turn (p. 24), recorded at
    // announcement like `bledThisTurn`.
    if (args.political) m.calledPoliticalThisTurn = true;
    // A granted HUNT is a hunt (Week of Nightmares): Thirst's "who did not
    // hunt" is answered by announcing one, as on the built-in path. Its
    // blood is paid by `payHunt`, which resolution calls for a hunt with no
    // card. docs/granted-hunts-design.md §3
    if (actionKind === "hunt") m.huntedThisPhase = true;
    // One minion alone is `targetMinion`, as in `announceCardAction`.
    const several = args.targetMinions ?? [];
    const targetMinion = args.targetMinion ?? (several.length === 1 ? several[0]! : null);
    const targetMinions = several.length > 1 ? several : null;
    const targetPermanent = args.targetPermanent ?? null;
    const { target, directed, targetSeats } = this.aimOf(seat, {
      bleed: actionKind === "bleed",
      minions: targetMinions ?? (targetMinion !== null ? [targetMinion] : []),
      permanent: targetPermanent,
      seat: args.targetSeat ?? null,
      eachOther: false,
    });
    this.emit({
      type: "ActionAnnounced",
      actionId,
      actionKind,
      acting: m.id,
      seat,
      target,
      directed,
      ...(entry ? { cardName: entry.card.name } : {}),
      ...(targetSeats ? { targetSeats } : {}),
      ...(targetMinion !== null ? { targetMinion } : {}),
      ...(targetMinions ? { targetMinions: [...targetMinions] } : {}),
      // A political action is a type of action whatever provided it
      // (p. 24), and `cardTypes` is what the conditional statics ask
      // (Oluwafunmilayo's "+1 intercept against political actions").
      ...(args.political || args.cardTypes
        ? { cardTypes: [...(args.political ? ["politicalAction" as const] : []), ...(args.cardTypes ?? [])] }
        : {}),
    });
    // A granted action is an action (p. 20): Kaymakli Barrier's surcharge
    // and Enrage superior's toll reach it. Both were charged only on the
    // built-in path, which this one never calls. After the announcement
    // (p. 25; owner, §9.5 answer 14).
    this.chargeActionTolls(
      m,
      directed,
      actionKind === "hunt"
        ? "hunt"
        : entersCombat({
              actionKind,
              targetMinion,
              grantedEffect: args.effect ? { key: args.effect.key } : null,
            })
          ? "enterCombat"
          : "other",
    );
    if (actionKind === "bleed") this.chargeBleedAnnounceTax(m, target);
    const frame: ActionFrame = {
      kind: "action",
      actionId,
      actionKind,
      card: null,
      ...this.bleedSurchargeStamp(m, actionKind),
      ...(args.political ? { political: true } : {}),
      ...(args.cardTypes ? { grantedCardTypes: [...args.cardTypes] } : {}),
      // A granted rush's printed target terms, asked again at resolution
      // (the [LSJ 20070411] fizzle), as for a rush played from the hand.
      ...(args.rushTargetFilter ? { rushTargetFilter: args.rushTargetFilter } : {}),
      ...(args.requires && args.requires.clans.length > 0
        ? { grantRequires: { clans: [...args.requires.clans] } }
        : {}),
      ...(entry && m.attached.some((a) => a.card.id === entry.card.id)
        ? { grantedBy: entry.card.id }
        : {}),
      ...(entry
        ? { entryUse: { cardId: entry.card.id, key, ...(grant !== undefined ? { grant } : {}) } }
        : { redListRush: true as const }),
      acting: m.id,
      actingSeat: seat,
      target,
      directed,
      ...(targetSeats ? { targetSeats: [...targetSeats] } : {}),
      targetMinion,
      ...(targetMinions ? { targetMinions: [...targetMinions] } : {}),
      targetPermanent,
      ...(args.referendumSource ? { referendumSource: args.referendumSource } : {}),
      rushRiders: {
        maneuver: args.riders?.maneuver ?? 0,
        press: args.riders?.press ?? 0,
        ...(args.riders?.strength ? { strength: args.riders.strength } : {}),
      },
      combatOutcome: null,
      grantedCost: args.cost ? { ...args.cost } : null,
      // An effect is a card's: the rule's rush has none beyond its combat.
      grantedEffect: args.effect && entry
        ? {
            cardId: entry.card.id,
            cardName: entry.card.name,
            key: args.effect.key,
            params: args.effect.params ?? {},
          }
        : null,
      rescueSplit: null,
      step: "announce",
      declinedBlocks: [],
      played: [],
      blockedBy: null,
      notBlockPenalties: [],
      unlockOnSuccess: [],
      drawAfter: [],
      playCostMods: [],
      delayReplaceTypes: [],
      noReactionsFrom: [],
      blockerCombatRiders: {},
      actorCombatRider: {
        prevent: 0,
        strength: 0,
        maneuver: 0,
        press: 0,
        handStrikesAggravated: false,
        combatAggravated: false,
      },
      blockPenalties: [],
      interceptBurnGrants: [],
      attachOnBlock: [],
      usedInPlayAbilities: [],
      corruptionUnlocks: [],
      blockCosts: [],
      noUnlock: false,
      afterResolutionDamage: [],
      queuedCombats: [],
      blockRestrictions: {
        noAllies: false,
        noVampires: false,
        noTitled: false,
        cannotBlock: [...(args.cannotBlock ?? [])],
      },
      cycle: newCycle([seat]),
    };
    frame.cycle = newCycle(
      sequencingOrder(this.state, seat, defendersFor(this.state, frame)),
    );
    this.state.frames.push(frame);
    this.notifyActionAnnounced(frame);
    // "as a +N stealth action" — the granted action's own stealth, folded
    // in like any other inherent stealth (p. 19).
    if (args.stealth) {
      this.emit({
        type: "StealthModified",
        actionId,
        delta: args.stealth,
        source: entry ? entry.card.name : "Red List",
      });
    }
  }

  preventDamageAbility(
    minionId: MinionId,
    cardId: string,
    amount: number,
    scope: "round" | "combat" | "strike" = "round",
  ): void {
    const cf = this.requireCombat();
    const pd = cf.pendingDamage[0];
    if (!pd) throw new Error("no damage to prevent");
    if (pd.minion !== minionId) {
      throw new Error("only the minion taking damage may prevent it");
    }
    if (scope === "strike") pd.preventedBy = [...(pd.preventedBy ?? []), cardId];
    else if (scope === "combat") cf.usedThisCombat.push(cardId);
    else cf.usedThisRound.push(cardId);
    this.lowerDamage(cf, pd, amount, []);
    if (pd.amount <= 0) cf.pendingDamage.shift();
  }

  putPermanentInPlay(args: {
    card: CardInstance;
    seat: SeatId;
    attachTo: MinionId | null;
    statics: PermanentStatics;
    tags: string[];
    /** "Put this card in play with N counters" (counter cards). */
    counters?: number;
    /** Statics radiated onto other minions (Gangrel Revel). */
    aura?: PermanentAura;
    /** A card printing more than one aura clause (New Carthage). */
    auras?: PermanentAura[];
    /** Counters here may pay another card cost (Ravnos Carnival). */
    costSource?: PermanentCostSource;
    /** "Instead of X as normal, burn a counter from this card". */
    counterSink?: PermanentCounterSink;
    /** "The named minion does not unlock as normal" while this card is
     *  in play (Toreador Grand Ball). */
    preventsUnlock?: MinionId;
    /** "That minion's (non-bleed) actions cannot be blocked". */
    unblockable?: { minion: MinionId; exceptBleed?: boolean };
    /** The controlling Methuselah when it differs from the seat holding
     *  the card — a master on another Methuselah's minion (p. 16). */
    controller?: SeatId;
    againstSeat?: SeatId;
    linkedMinion?: MinionId;
    /** The Methuselahs a referendum's terms named (Hand Intervention). */
    chosenSeats?: SeatId[];
    /** The two vampires that the card names (King's Favor). */
    favor?: { to: MinionId; by: MinionId };
  }): void {
    // A BOON is a printed keyword, and "burn all boons" (Blood Trade) reads
    // the entry's tags — so every boon in play carries the tag, whichever
    // card put itself there. Life Boon entered play without it, so Blood
    // Trade's burn could not see the one boon that stayed in play.
    // docs/boons-design.md §6
    const isBoon = (this.registry[args.card.name]?.cardKeywords?.() ?? []).includes("boon");
    const ev: Extract<GameEvent, { type: "PermanentEnteredPlay" }> = {
      type: "PermanentEnteredPlay",
      seat: args.seat,
      cardId: args.card.id,
      name: args.card.name,
      attachedTo: args.attachTo,
      statics: args.statics,
      tags: isBoon && !args.tags.includes("boon") ? [...args.tags, "boon"] : args.tags,
    };
    if (args.counters !== undefined) ev.counters = args.counters;
    if (args.aura !== undefined) ev.aura = args.aura;
    if (args.auras !== undefined) ev.auras = args.auras;
    if (args.costSource !== undefined) ev.costSource = args.costSource;
    if (args.counterSink !== undefined) ev.counterSink = args.counterSink;
    if (args.controller !== undefined) ev.controller = args.controller;
    if (args.preventsUnlock !== undefined) ev.preventsUnlock = args.preventsUnlock;
    if (args.unblockable !== undefined) ev.unblockable = args.unblockable;
    if (args.againstSeat !== undefined) ev.againstSeat = args.againstSeat;
    if (args.linkedMinion !== undefined) ev.linkedMinion = args.linkedMinion;
    if (args.chosenSeats !== undefined) ev.chosenSeats = [...args.chosenSeats];
    if (args.favor !== undefined) ev.favor = { ...args.favor };
    this.emit(ev);
    this.notifyEnterPlay(args.card.id);
  }

  /** "Put this card in play … and move the top 2 cards of your library
   *  onto it" — card text that runs the moment a permanent arrives. Fired
   *  from both entry paths: this op, and the equip/employ/recruit
   *  pipeline's `enterPermanent`. */
  notifyEnterPlay(cardId: CardInstanceId): void {
    const found = this.allEntries().find((e) => e.entry.card.id === cardId);
    if (!found) return;
    // "This card comes into play WITH N COUNTERS" (Fueled by Heart's
    // Blood). Before the card's own onEnterPlay, so a clause that reads
    // its counters on arrival sees them.
    const start = found.entry.statics.startsWithCounters ?? 0;
    if (start > 0 && (found.entry.counters ?? 0) === 0) this.addCounters(cardId, start);
    this.registry[found.entry.card.name]?.onEnterPlay?.(found.entry, found.owner, this);
  }

  raiseChoice(args: {
    seat: SeatId;
    cardName: string;
    cardId: CardInstanceId;
    key: string;
    params?: Record<string, string>;
    optional?: boolean;
  }): void {
    // Raised from inside action resolution, the frame would be popped by
    // the action's own pop(). Queue it and push once the action frame is
    // gone (docs/choice-frames-design.md §3).
    if (this.deferChoices) {
      this.deferredChoices.push(args);
      return;
    }
    this.state.frames.push({
      kind: "choice",
      seat: args.seat,
      cardName: args.cardName,
      cardId: args.cardId,
      key: args.key,
      params: args.params ?? {},
      optional: args.optional ?? false,
    });
  }

  /** What the table knows about a secret choice besides the answers: how
   *  many answers each OTHER seat has to choose from (the card prints the
   *  ranges, so this is public). A bot's policy prices its pick with it
   *  (§15.6); no rule reads it. */
  private secretHints(frame: SecretFrame, seat: SeatId): Record<string, string> {
    const others = frame.order.filter((s) => s !== seat).map((s) => String(frame.answers[s]?.length ?? 0));
    return { rivalRanges: others.join(",") };
  }

  raiseSecret(args: {
    cardName: string;
    cardId: CardInstanceId;
    key: string;
    round?: number;
    answers: Array<[SeatId, string[]]>;
    params?: Record<string, string>;
  }): void {
    // Only masters raise one today, and a master never resolves inside an
    // action. A deferred secret would need its own queue; refuse loudly
    // rather than push a frame the action's pop() would take.
    if (this.deferChoices) throw new Error(`${args.cardName}: a secret choice inside an action`);
    const asked = args.answers.filter(([, a]) => a.length > 0);
    if (asked.length === 0) return;
    this.state.frames.push({
      kind: "secret",
      cardName: args.cardName,
      cardId: args.cardId,
      key: args.key,
      round: args.round ?? 1,
      order: asked.map(([s]) => s),
      answers: Object.fromEntries(asked),
      picks: {},
      params: args.params ?? {},
    });
  }

  /** Extra cards, not replacements — an empty library simply stops. */
  drawCards(seatId: SeatId, count: number): void {
    for (let i = 0; i < count; i++) this.drawToReplace(seatId, "extra");
  }

  /** Replace cards that left the hand as one set (Angelica). Not a discard
   *  phase action, so Port Authority doesn't hold these. */
  replaceCards(seatId: SeatId, count: number): void {
    for (let i = 0; i < count; i++) this.drawToReplace(seatId);
  }

  /** "…and draw a new one" / "…then draws back up to his or her hand size"
   *  (Deal with the Devil, Lupine Assault) — refill to the size the seat
   *  currently has, which is `handSizeOf` and so honours every temporary
   *  grant in force. An empty library simply stops.
   *  docs/hand-churn-design.md §2 */
  drawUpToHandSize(seatId: SeatId): void {
    // Bounded by the hand size rather than by a count: the draw itself can
    // change what the hand holds (a redirect), so the loop re-reads.
    for (let i = 0; i < 20; i++) {
      if (handCount(this.state, seatId) >= handSizeOf(this.state, seatId)) return;
      if (!this.drawToReplace(seatId, "extra")) return;
    }
  }

  /** "Shuffle this card into your library" (Aranthebes) — it leaves play
   *  and returns to its OWNER's library (p. 16), which is then shuffled. */
  shuffleIntoLibrary(cardId: CardInstanceId): void {
    const entry = this.findPermanent(cardId);
    const seat = entry.owner ?? this.controllerOfEntry(cardId) ?? this.state.seats[0]!.id;
    this.emit({
      type: "PermanentShuffledIntoLibrary",
      cardId,
      name: entry.card.name,
      seat,
    });
  }

  /**
   * "Equip this vampire with a melee weapon from your hand" and its
   * siblings (docs/play-from-hand-design.md §4). The card leaves hand and
   * enters play with no action wrapped around it.
   *
   * The cost is paid HERE and unconditionally. An equip action defers its
   * cost to resolution because a blocked action never resolves (p. 27);
   * there is no action to block in this family — Piper says as much in
   * its own text — so there is no failure branch to refund.
   */
  playCardFromHand(args: {
    cardId: CardInstanceId;
    seat: SeatId;
    minion: MinionId;
    mode: DisciplineLevel | null;
    blood?: number;
    /** Where the card comes from. Defaults to the hand; a search pulls it
     *  from the LIBRARY (Magic of the Smith, Vast Wealth) and Fleshforge
     *  Chamber plays it out of a STORE — the cost and requirement rules
     *  are identical, only the pile differs.
     *  docs/library-search-design.md §7 */
    from?:
      | { zone: "hand" | "library" }
      | { zone: "store"; holder: CardInstanceId }
      | { zone: "ashHeap"; seat: SeatId };
    /** "…pay half the cost rounded down" (Alastor), via `halvedCost`. */
    halfCost?: boolean;
    /** "…pay no cost" (Kiss of Lachesis, Grasp the Ghostly). */
    free?: boolean;
    /** "…costs 1 additional pool" (Filchware's Pawn Shop). */
    surcharge?: number;
    /** "…reduced by 1 pool or by up to 2 blood" (Jack of Both Sides). */
    cut?: { pool: number; blood: number };
    /** Ravnos Cache's counters, as an action card pays with them. */
    payFrom?: string;
    counters?: number;
    statics?: PermanentStatics;
    asAction?: boolean;
  }): void {
    const seat = getSeat(this.state, args.seat);
    const zone = args.from?.zone ?? "hand";
    const heapSeat = args.from?.zone === "ashHeap" ? getSeat(this.state, args.from.seat) : null;
    const pile =
      zone === "store"
        ? (this.findPermanent(
            (args.from as { zone: "store"; holder: CardInstanceId }).holder,
          ).stored ?? [])
        : zone === "library"
          ? seat.library
          : heapSeat
            ? (heapSeat.ashHeap ??= [])
            : seat.hand;
    const i = pile.findIndex((c) => c.id === args.cardId);
    if (i < 0) throw new Error(`card not in ${zone}: ${args.cardId}`);
    const [card] = pile.splice(i, 1);
    if (!card) throw new Error("unreachable");
    const handler = this.handler(card.name);
    const bearer = getMinion(this.state, args.minion);

    // It IS played (p. 9): the event log is what every "only one X in a
    // game" check reads, and the English log should say so. A card MOVED
    // from an ash heap (hand play §12.10.4) is not played.
    if (!heapSeat) {
      this.emit({
        type: "CardPlayed",
        cardId: card.id,
        name: card.name,
        seat: seat.id,
        minion: bearer.id,
        mode: args.mode,
      });
      this.noteCardPlayedInCombat(seat.id);
      this.notifyCardPlayed(card, seat.id, { mode: args.mode, minion: bearer.id });
    }

    const priced = this.priceOf(handler, args.mode, undefined, bearer, bearer.id, seat.id);
    const full = args.free
      ? { ...priced, pool: 0, blood: 0 }
      : args.surcharge
        ? { ...priced, pool: priced.pool + args.surcharge }
        : priced;
    const halved = args.halfCost ? { ...full, ...halvedCost(full) } : full;
    // A cost cut chosen with the card (Jack of Both Sides), never below 0.
    const trimmed = args.cut
      ? {
          ...halved,
          pool: Math.max(0, halved.pool - args.cut.pool),
          blood: Math.max(0, halved.blood - args.cut.blood),
        }
      : halved;
    const covered = this.spendCostSources(parsePayFrom(args.payFrom));
    const price = {
      ...trimmed,
      pool: Math.max(0, trimmed.pool - covered.pool),
      blood: Math.max(0, trimmed.blood - covered.blood),
    };
    this.consumeOncePlayCostMods(handler, args.mode, undefined, bearer.id, seat.id);
    // "…can pay up to half the cost rounded down with their blood"
    // (Contraband superior): blood substitutes for pool, one for one.
    const blood = Math.min(args.blood ?? 0, price.pool) + price.blood;
    const pool = price.pool - Math.min(args.blood ?? 0, price.pool);
    if (blood > 0) {
      this.emit({ type: "BloodBurned", minion: bearer.id, amount: blood });
    }
    if (pool > 0) this.emit({ type: "PoolBurned", seat: seat.id, amount: pool });

    // "…requirements and cost apply as normal" — and so does p. 7's
    // replacement, because this IS a card played from the hand. It goes
    // BEFORE the card enters play: a permanent that grants hand size
    // reconciles the hand on entry, and a hand still short its replacement
    // would have that gap filled as a plain draw-up instead, which no
    // counter sink intercepts (docs/counter-sinks-design.md §2).
    // A search or a store play pulled from no hand and owes nothing.
    this.scheduleReplacement({
      seat: seat.id,
      cardId: card.id,
      handler,
      fromHand: zone === "hand",
      // No action of its own is wrapped around this play, so a card's "do
      // not replace until after THIS action" has nothing to wait for: "if
      // put into play in a special way (eg. using Concealed Weapon), it is
      // replaced immediately" [LSJ 20080702-2] (Baseball Bat).
      // docs/equip-unlocks-design.md §3
      noOwnAction: true,
      delayedByAction:
        !!this.action() &&
        typesAsPlayed(this.state, handler.costTypes?.(args.mode, undefined) ?? [], bearer.id).some((t) =>
          this.action()!.delayReplaceTypes.includes(t),
        ),
    });

    if (args.asAction) this.noteSuccessfulPlay(handler, bearer.id);
    this.enterPermanent({
      card,
      handler,
      mode: args.mode,
      seat: seat.id,
      bearer: bearer.id,
      cost: pool,
      // Ownership never moves (p. 16): a card from another Methuselah's
      // ash heap goes back to theirs when it leaves play [LSJ 20060209].
      ...(heapSeat && heapSeat.id !== seat.id ? { owner: heapSeat.id } : {}),
      ...(args.counters !== undefined ? { counters: args.counters } : {}),
      ...(args.statics ? { statics: args.statics } : {}),
    });
  }

  burnPermanent(cardId: string): void {
    const entry = this.findPermanent(cardId);
    // A title exists only while the card representing it is in play
    // (docs/granted-rush-design.md §7).
    if (!entry.silenced) {
      this.registry[entry.card.name]?.onLeavePlay?.(
        entry,
        { seat: this.controllerOfEntry(cardId) ?? entry.owner ?? this.state.seats[0]!.id, minion: null },
        this,
      );
    }
    // The bearer is found BEFORE the card leaves: a title and the Eye of
    // Hazimel's damage both need it, and afterwards there is none to find.
    const bearer = this.state.seats
      .flatMap((s) => s.minions)
      .find((m) => m.attached.some((p) => p.card.id === cardId));
    if (entry.tags.includes("title") && bearer && (bearer.title !== null || bearer.titleContest)) {
      this.emit({ type: "TitleLost", minion: bearer.id, card: cardId });
    }
    this.emit({ type: "PermanentBurned", cardId, name: entry.card.name });
    this.releaseDrawForLeavingCard(cardId);
    // "If this equipment is burned, it inflicts 5 unpreventable
    // environmental damage on the bearer" (Eye of Hazimel) — every burn,
    // its own upkeep included (§4). docs/equipment-rush-design.md §3
    const hurt = entry.statics.burnDamagesBearer;
    if (hurt && bearer) this.applyEnvironmentalDamage(bearer.id, hurt.amount, false);
  }

  /**
   * A numeric static summed over EVERY seat's seat-level permanents.
   *
   * The Gehenna events rule the whole table from one play area, so "cost
   * +1 blood" is not the payer's own card speaking. One helper, because
   * each of these is asked at an option gate AND again where the cost is
   * actually paid, and those two drifting apart is how a player is offered
   * an action they cannot pay for (docs/play-cost-design.md §3).
   */
  private tableStatic(
    key:
      | "bloodHuntVotesAgainst"
      | "discardActionPoolTax"
      | "influenceOutPoolTax",
  ): number {
    let n = 0;
    for (const s of this.state.seats) {
      for (const p of s.permanents) n += p.statics[key] ?? 0;
    }
    return n;
  }

  /** The Rising's bar, asked at the one point every pool gain passes
   *  through. It reads EVERY seat's permanents, because one Methuselah's
   *  card rules the whole table. */
  private poolGainBarred(seat: SeatId): boolean {
    const tf = this.state.frames[0];
    if (!tf || tf.kind !== "turn" || tf.seat !== seat) return false;
    const barred = this.state.seats.some((s) =>
      s.permanents.some((p) => p.statics.barsPoolGainOnOwnTurn),
    );
    if (!barred) return false;
    const me = this.state.seats.find((s) => s.id === seat);
    if (!me) return false;
    return this.state.edge !== seat && me.victoryPoints < 1;
  }

  /** "Do not replace until a vampire commits diablerie / leaves torpor /
   *  until your prey is ousted" — released by the one event that answers
   *  each. */
  private releaseConditionalDraws(ev: GameEvent): void {
    const waiting = this.state.drawWhenCondition;
    if (!waiting || waiting.length === 0) return;
    const met = (w: { seat: SeatId; until: DelayedDrawCondition }): boolean => {
      if (w.until === "diablerie") return ev.type === "DiablerieCommitted";
      if (w.until === "vampireLeavesTorpor") return ev.type === "LeftTorpor";
      // No event answers it: a hunt's success is decided in `payHunt`,
      // which releases these itself.
      if (w.until === "vampireHunts") return false;
      // "…until a TITLED vampire goes to torpor" (The New Inquisition).
      // Read here, before the event is applied, which is also the ruling:
      // *"when a vampire goes to torpor, the card is replaced before any
      // other effect"* [LSJ 20100527]. A vampire loses nothing on the way
      // in, but reading it after the apply would make the order of two
      // unrelated clauses decide whether a title was still there.
      if (w.until === "titledVampireTorpor") {
        if (ev.type !== "WentToTorpor") return false;
        const m = findMinion(this.state, ev.minion);
        return !!m && m.kind === "vampire" && effectiveTitle(m) !== null;
      }
      // "…until your PREY is ousted": the ring is read here, before the
      // oust is applied and the seating closes up around the gap.
      return ev.type === "Ousted" && preyOf(this.state, w.seat) === ev.seat;
    };
    const due = waiting.filter(met);
    if (due.length === 0) return;
    this.state.drawWhenCondition = waiting.filter((w) => !met(w));
    this.releaseReplacements(due);
  }

  /**
   * Pay out a successful hunt action — the ONE place hunt blood is gained,
   * for the basic hunt, a hunt action card (Psychophagia) and Restricted
   * Vitae's Ⓓ steal hunt alike, so every hunt rule is asked once.
   *
   * "A hunt is not successful if no blood is gained, even if the hunt action
   * is still successful" [LSJ 20050720-2]: a hunt Masquerade Endangered
   * stripped, or a steal from a vampire with none, returns here with the
   * action still successful and the HUNT not — no Hospital Food payout, no
   * `onHuntSuccess`, no `huntSucceeded`, no Restricted Vitae replacement.
   * Blood gained by a full vampire drains (p. 6), and that hunt still
   * succeeded: it gained the blood, the bank took the excess
   * (docs/futile-options-design.md). docs/hunt-success-design.md §1
   */
  /** "The attached vampire must burn 1 additional blood to announce a bleed
   *  action against you" (Tainted Vitae) — charged by all three bleed
   *  announcements, and in full: every bleed's gate already asked
   *  `bleedAnnounceTax`, so this never charges more than the vampire has.
   *
   *  Emitted just AFTER `ActionAnnounced`, never between it and the lock:
   *  "the announcement is immediately preceded by the actor's lock" is a
   *  fuzz invariant, and seed 140 of a 150-seed run caught the first draft
   *  breaking it. docs/hunt-success-design.md §3 */
  private chargeBleedAnnounceTax(m: MinionState, target: SeatId | null): void {
    const tax = bleedAnnounceTax(m, target);
    if (tax > 0) this.emit({ type: "BloodBurned", minion: m.id, amount: tax });
  }

  payHunt(af: ActionFrame, printed: number): void {
    const hunter = findMinion(this.state, af.acting);
    if (!hunter || af.huntGainsNoBlood) return;
    // "The hunt bonus applies to non-standard hunt actions, blood comes from
    // the target of the hunt" [RTR 20030519] — the printed amount plus the
    // minion's "+N hunt" plus this action's (Tainted Vitae).
    const value = printed + huntBonusOf(this.state, hunter) + (af.huntBonus ?? 0);
    let gained = value;
    const victim = af.targetMinion ? findMinion(this.state, af.targetMinion) : null;
    if (af.targetMinion) {
      // "Cannot steal more blood than the target has" [LSJ 20100915].
      gained = victim ? Math.min(value, victim.blood) : 0;
    }
    if (gained <= 0) return;
    if (victim) this.emit({ type: "BloodBurned", minion: victim.id, amount: gained });
    // "You may move 1 of the blood she gains to your pool" (Rabbat): it goes
    // there directly, so a full vampire's hunt gives it too [LSJ 20050331].
    const moved = af.huntBloodToPool ? 1 : 0;
    if (moved > 0) this.emit({ type: "PoolGained", seat: af.actingSeat, amount: moved });
    // "The blood stolen goes to the blood bank if it cannot be gained"
    // [LSJ 20010809-1] — which is what BloodGained over capacity does.
    if (gained > moved) this.emit({ type: "BloodGained", minion: hunter.id, amount: gained - moved });
    // "Sabbat vampires successfully hunting gain enough blood FROM THE BLOOD
    // BANK to reach full capacity" (Festivo dello Estinto) — "not blood gained
    // from the hunt" [RTR 20180511], so a steal hunt takes only its value from
    // the target and the rest comes from the bank. For the basic hunt this is
    // `huntAmountFor`'s larger-wins, in two steps.
    const after = findMinion(this.state, hunter.id);
    if (after && auraFillsHunt(this.state, after) && after.blood < capacityOf(after)) {
      this.emit({
        type: "BloodGained",
        minion: after.id,
        amount: capacityOf(after) - after.blood,
      });
    }
    // "…gains an additional blood" bought at ANNOUNCEMENT (Hospital Food):
    // registered when the location locked, paid only here, which is what
    // makes the lock a commitment rather than a purchase.
    // docs/hunt-payouts-design.md §2
    for (const bonus of af.huntBonusBlood ?? []) {
      this.emit({ type: "BloodGained", minion: bonus.minion, amount: bonus.amount });
    }
    af.huntSucceeded = true;
    // Cards triggered by a successful hunt (The Anarch Free Press). The
    // mirror of onBleedSuccess.
    //
    // `allEntries()`, NOT `seat.permanents`: this loop read seat-level cards
    // only, one line below a sibling that reads both, so an ATTACHED hunt
    // trigger (Harvest Rites, and every crypt ability) never fired.
    // docs/hunt-payouts-design.md §5
    const huntInfo = { actingMinion: af.acting, actingSeat: af.actingSeat };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onHuntSuccess?.(entry, owner, huntInfo, this);
    }
    // "Do not replace until a vampire successfully hunts" (Restricted Vitae).
    // The wait is on the SEAT, so a burned copy still waits [LSJ 20080805].
    const waiting = this.state.drawWhenCondition ?? [];
    const due = waiting.filter((w) => w.until === "vampireHunts");
    if (due.length > 0) {
      this.state.drawWhenCondition = waiting.filter((w) => w.until !== "vampireHunts");
      this.releaseReplacements(due);
    }
  }

  /** "Do not replace as long as this card is in play" (Dragonbound) comes
   *  due HERE — the card left play, so the wait is over. */
  private releaseDrawForLeavingCard(cardId: CardInstanceId): void {
    const waiting = this.state.drawWhenLeavesPlay ?? [];
    const held = waiting.filter((w) => w.cardId === cardId);
    if (held.length === 0) return;
    this.state.drawWhenLeavesPlay = waiting.filter((w) => w.cardId !== cardId);
    this.releaseReplacements(held);
  }

  lockPermanent(cardId: string): void {
    this.emit({ type: "PermanentLocked", cardId });
  }

  /** Move an attached card onto another minion, keeping its counters and
   *  state. Control follows the new bearer unless `controller` says
   *  otherwise (Regent goes to the diablerist and answers to them). */
  moveAttachment(cardId: string, to: MinionId, controller?: SeatId): void {
    const bearer = getMinion(this.state, to);
    this.emit({
      type: "PermanentMoved",
      cardId,
      to,
      controller: controller ?? bearer.controller,
    });
  }

  /** `replace` defaults to true (a discard-phase discard draws a
   *  replacement, p. 7); a forced discard-down is not a play, so it
   *  passes false. */
  discardFromHand(seatId: SeatId, cardId: string, replace = true): void {
    this.discardCard(seatId, cardId, replace);
  }

  /** See `EngineOps.burnFromHandInCombat`. The owed draw is held on the
   *  combat, as `scheduleReplacement` holds the played card's, so the hand
   *  size counts it and all of them come back together. */
  burnFromHandInCombat(seatId: SeatId, cardId: string): void {
    const cf = this.requireCombat();
    const seat = getSeat(this.state, seatId);
    const idx = seat.hand.findIndex((c) => c.id === cardId);
    if (idx < 0) throw new Error(`card not in hand: ${cardId}`);
    const [card] = seat.hand.splice(idx, 1);
    // Burned, not discarded, so no card that waits for a discard hears it
    // (Powerbase: Los Angeles).
    this.emit({ type: "CardDiscarded", seat: seatId, cardId, burned: true });
    this.toAshHeap(seatId, card!);
    (cf.drawAfterCombat ??= []).push(seatId);
  }

  /** "Draw 1 card from your crypt" — the top crypt card goes to the
   *  UNCONTROLLED region (p. 3), not into play.
   *  docs/crypt-and-uncontrolled-design.md §1 */
  drawFromCrypt(seatId: SeatId): void {
    const top = getSeat(this.state, seatId).crypt[0];
    if (!top) return;
    this.emit({ type: "CryptCardDrawn", seat: seatId, minion: top.id });
  }

  /** "Remove a crypt card in your uncontrolled region from the game"
   *  (Wider View) — the uncontrolled region's counterpart to
   *  `removeMinionFromGame`, which only knows about minions in PLAY. */
  /**
   * "If the number of counters on this card equals or exceeds the number of
   * Methuselahs in the game, burn this card" (Strained Vitae Supply). A
   * standing condition, so it is checked whenever EITHER number changes
   * (owner ruling 2026-12-02): after a counter is added, and after an oust
   * or a withdrawal. One helper for all three.
   */
  burnCountedOutCards(): void {
    const n = methuselahsInGame(this.state);
    for (const seat of this.state.seats) {
      if (seat.ousted) continue;
      for (const p of [...seat.permanents]) {
        if (p.statics.burnAtCountersPerSeat && (p.counters ?? 0) >= n) {
          this.burnPermanent(p.card.id);
        }
      }
    }
  }

  removeUncontrolledFromGame(seatId: SeatId, minion: MinionId): void {
    this.emit({ type: "UncontrolledRemovedFromGame", seat: seatId, minion });
    this.notifyUncontrolledLeft(minion);
  }

  /** "Move an uncontrolled minion from your prey's uncontrolled region to
   *  the bottom of his or her crypt" (Memory's Fading Glimpse) — a third
   *  way out of the region, so it opts in to `notifyUncontrolledLeft`.
   *  The caller moves the counters first. docs/malkavian-design.md §11 */
  buryUncontrolled(seatId: SeatId, minion: MinionId): void {
    this.emit({ type: "UncontrolledBuried", seat: seatId, minion });
    this.notifyUncontrolledLeft(minion);
  }

  /** "Choose a vampire in your uncontrolled region" (Gather, Tomb of
   *  Rameses III) — the card in play remembers which one. §2 */
  linkUncontrolled(cardId: CardInstanceId, minion: MinionId): void {
    this.emit({ type: "UncontrolledChosen", cardId, minion });
  }

  /** "…otherwise, move it to the bottom of your crypt" (Family
   *  Gathering). */
  buryInCrypt(seatId: SeatId, minion: MinionId): void {
    this.emit({ type: "CryptCardBuried", seat: seatId, minion });
  }

  /** "You can use N transfers to …" (Wider View) — the influence phase's
   *  currency, spent by a card in play. The `spendMasterAction` shape.
   *  A NEGATIVE n grants transfers ("lock to get +1 transfer", Ennoia's
   *  Theater): one funnel, so the two directions cannot disagree about
   *  where the count lives. docs/crypt-and-uncontrolled-design.md §2 */
  spendTransfers(n: number): void {
    const tf = this.state.frames[0];
    if (tf?.kind !== "turn") throw new Error("spendTransfers outside a turn");
    tf.transfersLeft -= n;
  }

  /**
   * "Move that vampire from your uncontrolled region to your ready region,
   * with any counters he or she has" (Gather, Tomb of Rameses III) — the
   * same move the influence phase's own `inf:out` makes, so it is ONE
   * helper: the pool tax and the counters-become-blood rule are rules of
   * the MOVE, not of the phase, and a card doing it by hand would have
   * either of them wrong. docs/uncontrolled-graduation-design.md §2
   */
  moveUncontrolledToReady(seatId: SeatId, minion: MinionId): void {
    const entry = findUncontrolled(this.state, seatId, minion);
    // "When any Methuselah moves a vampire from uncontrolled to
    // controlled, he or she burns 1 ADDITIONAL POOL" (Masquerade
    // Enforcement).
    const moveTax = this.tableStatic("influenceOutPoolTax");
    if (moveTax > 0) this.emit({ type: "PoolBurned", seat: seatId, amount: moveTax });
    this.emit({
      type: "VampireEnteredPlay",
      seat: seatId,
      minion,
      // Counters become blood; the excess drains immediately (p. 36).
      blood: Math.min(entry.counters, capacityOf(entry.card)),
    });
    this.notifyUncontrolledLeft(minion);
  }

  /**
   * "You can spend 4 transfers and 1 pool counter to move the vampire card
   * from your uncontrolled region to the controlled vampire card" (p. 37).
   * The caller has paid. Not entering play [LSJ 20030519-2], so there is no
   * Masquerade Enforcement tax [LSJ 20030527] and no "put into play" stamp.
   *
   * "Any counters or cards (if any) on the vampire coming from the
   * uncontrolled region are burned": its cards go to their owners' ash
   * heaps (p. 16). Then one sect change, to where the merged vampire ends
   * up: the [MERGED] line's sect, else the advanced card's if that card is
   * the one that joined ("changes sect as it is merged. If it had an anarch
   * token, it is burned" [ANK 20180524]), else the one it has.
   * docs/anarchs-design.md §8.8
   */
  private mergeVampires(seatId: SeatId, cardId: MinionId, minion: MinionId): void {
    const { card, counters } = findUncontrolled(this.state, seatId, cardId);
    const to = mergeResult(getMinion(this.state, minion), card, this.registry);
    if (counters > 0) {
      this.emit({ type: "UncontrolledBloodBurned", seat: seatId, minion: cardId, amount: counters });
    }
    for (const p of card.attached) {
      if (!isOwnCard(card, p.card.id)) this.toAshHeap(p.owner ?? seatId, p.card);
    }
    this.emit({
      type: "VampireMerged",
      seat: seatId,
      minion,
      cardId,
      base: to.base,
      advanced: to.advanced,
      capacity: to.capacity,
      ...(to.title !== null ? { newTitle: true as const } : {}),
    });
    this.notifyUncontrolledLeft(cardId);
    // "[MERGED] Gengis gets +1 level of Auspex [aus] and Celerity [cel]":
    // gained like any other level, so basic becomes superior and superior is
    // the ceiling. They go when the cards come apart, as all gained ones do.
    for (const [discipline, level] of Object.entries(to.disciplines)) {
      const m = getMinion(this.state, minion);
      for (let n = level === "superior" ? 2 : level; n > 0 && m.disciplines[discipline] !== "superior"; n--) {
        this.emit({ type: "DisciplineGained", minion, discipline });
      }
    }
    if (to.sect !== null) this.changeSect(minion, to.sect);
    if (to.title !== null) {
      this.emit({
        type: "TitleGranted",
        minion,
        title: to.title,
        ...(to.city !== undefined ? { city: to.city } : {}),
      });
    }
  }

  /** "Burn this card when this vampire LEAVES the uncontrolled region"
   *  (Tomb of Rameses III) — however it leaves: influenced out by the
   *  phase, graduated by a card, or removed from the game. Called from the
   *  two places a vampire can leave that region, so a third way out would
   *  have to opt in rather than silently skip the clause.
   *  docs/uncontrolled-graduation-design.md §5 */
  private notifyUncontrolledLeft(minion: MinionId): void {
    for (const { entry } of this.allEntries()) {
      if (entry.linkedUncontrolled !== minion) continue;
      if (!this.registry[entry.card.name]?.burnWhenLinkedUncontrolledLeaves) continue;
      this.burnPermanent(entry.card.id);
    }
  }

  /** "Discard down afterward" (p. 7) — asked of the ENGINE, which owns the
   *  question, rather than re-answered per card. */
  discardDownToHandSize(seat: SeatId, cardName: string, cardId: CardInstanceId): void {
    this.reconcileHandSizeDown(seat, cardName, cardId);
  }

  /** The blood a vampire must burn to unlock, summed over every seat's
   *  cards in play — the card is not necessarily in the vampire's
   *  controller's play area. `allEntries`, because a clause like this one
   *  is exactly as true of an attached card as of a location. */
  private unlockSurchargeFor(m: MinionState): number {
    if (m.kind !== "vampire") return 0;
    let n = 0;
    for (const { entry } of this.allEntries()) {
      const s = entry.statics.clanUnlockSurcharge;
      if (s && m.clan === s.clan) n += s.blood;
    }
    return n;
  }

  /** "Move a card from your hand to the bottom of your library" (Heart of
   *  Nizchetus) — not a discard: no ash heap, no replacement draw. */
  buryInLibrary(seatId: SeatId, cardId: CardInstanceId): void {
    const card = getSeat(this.state, seatId).hand.find((c) => c.id === cardId);
    if (!card) return;
    this.emit({ type: "CardBuried", seat: seatId, cardId, name: card.name });
  }

  /** "Move a library card from your ash heap to the BOTTOM of your
   *  library" (Mora). Not `takeFromAshHeap`, which puts the card in the
   *  HAND; and the library is drawn from the FRONT, so "the bottom" is
   *  the end. Getting that backwards is invisible until a game runs long
   *  enough to draw the card again. docs/crypt-wave-5.md §5 */
  ashHeapToLibraryBottom(seatId: SeatId, cardId: CardInstanceId): void {
    const card = (getSeat(this.state, seatId).ashHeap ?? []).find((c) => c.id === cardId);
    if (!card) return;
    this.emit({ type: "CardLeftZone", seat: seatId, cardId, name: card.name, zone: "ashHeap" });
    this.emit({ type: "CardToLibraryBottom", seat: seatId, cardId, name: card.name });
  }

  /** "Look at and REORDER the top N cards of your library" (Eulogio) —
   *  move one card to a given position within the library. The library is
   *  drawn from the FRONT, so position 0 is the next card drawn.
   *
   *  A REORDER, not a search: the cards never leave the library and
   *  nothing is revealed to the table, so unlike `searchToHand` there is
   *  no shuffle and no `CardSearchedToHand`. docs/crypt-wave-5.md §2 */
  moveLibraryCardTo(seatId: SeatId, cardId: CardInstanceId, position: number): void {
    const seat = getSeat(this.state, seatId);
    const from = seat.library.findIndex((c) => c.id === cardId);
    if (from < 0 || from === position) return;
    this.emit({ type: "LibraryCardMoved", seat: seatId, cardId, position });
  }

  /** "A card at random" — the seeded RNG, reached through the ops surface
   *  so a card never touches `state.rngState` (principle 2).
   *  docs/unlock-tolls-design.md §2 */
  randomIndex(n: number): number {
    return n <= 0 ? 0 : rngInt(this.state, n);
  }

  useWeaponManeuver(minion: MinionId, cardId: string, pairedName?: string): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, minion);
    // One WEAPON per side per combat — but a weapon printed with two
    // maneuvers may go again, so the same card is not a repeat. And "a
    // minion may use only one Beretta 9mm to maneuver EACH ROUND": a paired
    // Beretta may follow its sibling's maneuver from an earlier round.
    const slot = cf.usedWeaponManeuver[side];
    const sibling =
      pairedName !== undefined && slot !== null && this.findEntry(slot)?.card.name === pairedName;
    if (slot !== null && slot !== cardId && !sibling) {
      throw new Error("weapon maneuver already used this combat");
    }
    if (pairedName !== undefined) {
      if (cf.usedThisRound.includes(`maneuver:${pairedName}`)) {
        throw new Error(`${pairedName} already maneuvered this round`);
      }
      cf.usedThisRound.push(`maneuver:${pairedName}`);
    }
    cf.usedWeaponManeuver[side] = cardId;
    cf.weaponManeuversUsed = {
      ...(cf.weaponManeuversUsed ?? {}),
      [cardId]: (cf.weaponManeuversUsed?.[cardId] ?? 0) + 1,
    };
    // Using the weapon's maneuver commits its strike (.44 ruling p. 47).
    cf.committedStrike[side] = cardId;
    cf.range = cf.range === "close" ? "long" : "close";
    cf.awaiting = side === "acting" ? "opposing" : "acting";
    cf.declines = 0;
    this.emit({ type: "RangeSet", range: cf.range });
  }

  chooseWeaponStrike(
    minion: MinionId,
    cardId: string,
    strike: {
      name: string;
      damage: number | null;
      ranged: boolean;
      handBonus?: number;
      aggravated?: boolean;
      /** "For each damage inflicted by this strike, burn 1 counter from
       *  this card" (Weighted Walking Stick). */
      depletes?: boolean;
      /** "Burn after use" (Grenade and friends). */
      burnAfterUse?: boolean;
      /** "End combat as a strike" (Smoke Grenade). */
      combatEnds?: boolean;
      /** "…the minion with this weapon takes N damage" at close range. */
      selfDamageAtCloseRange?: { amount: number; aggravated?: boolean };
      /** "…during strike resolution when striking with this gun, but only
       *  once each combat" (Zip Gun) — the same damage at any range. */
      selfDamageOnStrike?: { amount: number; aggravated?: boolean; oncePerCombat?: boolean };
      /** Meat Hook's press after an undodged close-range strike. */
      pressOnCloseStrike?: boolean;
      /** A hand strike printed on an ally (Escaped Mental Patient). */
      hand?: boolean;
      /** A weapon strike that is a hand strike too (Bundi). */
      handStrike?: boolean;
      /** "…burn him at the end of combat if this strike has resolved". */
      burnSelfIfResolved?: boolean;
      /** The Disciplines the strike requires (Heroic Might's 2R). */
      disciplines?: string[];
      /** "Strike, ranged: steal N blood or life" (Leopold), no damage. */
      stealBlood?: number;
      /** "Send a vampire to torpor or burn an ally as a strike" (Rabbat). */
      incapacitate?: boolean;
      /** Rowan Ring's strike. */
      sendsToTorpor?: true;
      /** "…after strike resolution, turn this weapon face down" (Kerrie). */
      turnsDown?: true;
    },
  ): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, minion);
    if (cf.committedStrike[side] !== null && cf.committedStrike[side] !== cardId) {
      throw new Error("strike committed to a different weapon");
    }
    if (strike.hand) {
      // A hand strike on the ally's own body: no weapon card, so no gun
      // count and nothing for "the weapon" riders to find.
      cf.strikes[side] = {
        source: "hand",
        name: strike.name,
        handStrike: true,
        handBonus: strike.handBonus ?? 0,
        damage: strike.damage,
        ranged: false,
        combatEnds: false,
        unlockSelf: false,
        dodge: false,
        aggravated: strike.aggravated ?? false,
        stealBlood: 0,
        ...(strike.burnSelfIfResolved ? { burnStrikerAtCombatEnd: true } : {}),
      };
      this.emit({ type: "StrikeChosen", minion, strike: strike.name });
      return;
    }
    cf.strikes[side] = {
      source: "weapon",
      name: strike.name,
      ...(strike.handStrike ? { handStrike: true } : {}),
      handBonus: strike.handBonus ?? 0,
      damage: strike.damage,
      ranged: strike.ranged,
      combatEnds: strike.combatEnds ?? false,
      unlockSelf: false,
      dodge: false,
      aggravated: strike.aggravated ?? false,
      stealBlood: strike.stealBlood ?? 0,
      ...(strike.incapacitate ? { incapacitate: true } : {}),
      ...(strike.sendsToTorpor ? TORPOR_STRIKE : {}),
      ...(strike.turnsDown ? { turnsWeaponDown: true as const } : {}),
      weaponCard: cardId,
      ...(strike.disciplines?.length ? { disciplines: [...strike.disciplines] } : {}),
      ...(strike.depletes ? { depletesCard: cardId } : {}),
      ...(strike.burnAfterUse ? { burnWeaponAfterStrike: true } : {}),
      ...(strike.pressOnCloseStrike ? { pressOnCloseStrike: true } : {}),
      ...(strike.selfDamageAtCloseRange
        ? {
            bearerSelfDamage: {
              amount: strike.selfDamageAtCloseRange.amount,
              aggravated: strike.selfDamageAtCloseRange.aggravated ?? false,
            },
          }
        : {}),
      ...(strike.selfDamageOnStrike
        ? {
            bearerSelfDamage: {
              amount: strike.selfDamageOnStrike.amount,
              aggravated: strike.selfDamageOnStrike.aggravated ?? false,
              anyRange: true,
              ...(strike.selfDamageOnStrike.oncePerCombat ? { oncePerCombat: true } : {}),
            },
          }
        : {}),
    };
    // COUNTED AT DECLARATION, which is what "the first time the gun is
    // used in a given combat" means for Glaser Rounds ([RTR 19941109]).
    // The ammo window opens after this, so the first use already reads 1.
    cf.gunUses[cardId] = (cf.gunUses[cardId] ?? 0) + 1;
    this.emit({ type: "StrikeChosen", minion, strike: strike.name });
  }

  /** "This vampire can strike: burn equipment" (Heroic Might) — a strike
   *  that destroys instead of damaging. The victim's equipment card was
   *  chosen at strike time, so it rides in with the choice.
   *  docs/action-attachments-design.md §4
   *
   *  The card may be on EITHER combatant (Meat Hook: "a vampire with
   *  Potence may destroy this weapon as a strike with first strike that
   *  costs 1 blood"); resolution finds it wherever it is. The cost is paid
   *  by the caller. docs/tremere-antitribu-design.md §8 */
  chooseBurnEquipmentStrike(
    minion: MinionId,
    name: string,
    equipment: CardInstanceId,
    opts: { firstStrike?: boolean } = {},
  ): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, minion);
    cf.strikes[side] = {
      ...(opts.firstStrike ? { firstStrike: true } : {}),
      source: "card",
      name,
      handBonus: 0,
      damage: null,
      ranged: true, // destroying a weapon is not a hand strike
      combatEnds: false,
      unlockSelf: false,
      dodge: false,
      aggravated: false,
      stealBlood: 0,
      burnEquipment: equipment,
    };
    this.emit({ type: "StrikeChosen", minion, strike: name });
  }

  /** "Reaction cards cost +1 blood or life" (Consign to Oblivion) — a
   *  play-cost modifier for the rest of this action.
   *  docs/play-cost-design.md §2 */
  addPlayCostMod(mod: PlayCostMod): void {
    const af = this.action();
    if (!af) throw new Error("addPlayCostMod outside an action");
    af.playCostMods.push(mod);
  }

  /** The same thing on the COMBAT frame (Focus the Blood): a combat card's
   *  cost is read there, and an action frame may not even be the one this
   *  combat hangs from. */
  addCombatPlayCostMod(mod: PlayCostMod): void {
    this.requireCombat().playCostMods.push(mod);
  }

  /** A card goes straight from an ash heap back to its owner's library
   *  (Waste Management Operation). */
  ashToLibrary(seat: SeatId, cardId: CardInstanceId, to: "top" | "bottom"): void {
    const card = (getSeat(this.state, seat).ashHeap ?? []).find((c) => c.id === cardId);
    if (!card) return;
    this.emit({
      type: "AshHeapCardToLibrary",
      seat,
      cardId: card.id,
      name: card.name,
      to,
    });
  }

  /** A card stored on a card in play goes back to its owner's library,
   *  top or bottom (Maabara). */
  storedToLibrary(holder: CardInstanceId, cardId: CardInstanceId, to: "top" | "bottom"): void {
    const entry = this.findEntry(holder);
    const card = (entry?.stored ?? []).find((c) => c.id === cardId);
    if (!entry || !card) return;
    this.emit({
      type: "StoredCardToLibrary",
      seat: this.controllerOfEntry(holder) ?? this.state.seats[0]!.id,
      holder,
      cardId: card.id,
      name: card.name,
      to,
    });
  }

  /** A card stored on a card in play goes to its owner's ash heap. Its
   *  owner is the holder's controller, which is who put it there. */
  burnStoredCard(holder: CardInstanceId, cardId: CardInstanceId): void {
    const entry = this.findEntry(holder);
    const i = (entry?.stored ?? []).findIndex((c) => c.id === cardId);
    if (!entry || i < 0) return;
    const [card] = entry.stored!.splice(i, 1);
    if (!card) return;
    this.emit({
      type: "CardToAshHeap",
      seat: this.controllerOfEntry(holder) ?? this.state.seats[0]!.id,
      cardId: card.id,
      name: card.name,
    });
  }

  /** "Those cards are not replaced until the end of the action" (Consign
   *  to Oblivion superior) — the dynamic form of `delayedReplace`. */
  delayReplaceFor(types: PlayCostCardType[]): void {
    const af = this.action();
    if (!af) throw new Error("delayReplaceFor outside an action");
    af.delayReplaceTypes.push(...types);
  }

  /** "The chosen minion cannot play reaction cards this action"
   *  (Unleashing the Bestial Soul). It does NOT stop them blocking — the
   *  card says reaction CARDS. */
  barReactionsFrom(minion: MinionId): void {
    const af = this.action();
    if (!af) throw new Error("barReactionsFrom outside an action");
    if (!af.noReactionsFrom.includes(minion)) af.noReactionsFrom.push(minion);
  }

  /**
   * What a card costs to play right now (docs/play-cost-design.md §3) —
   * the printed cost put through every active modifier. Everything
   * `playCostFor` needs is denormalized onto the handler already, so this
   * is assembly, not lookup.
   */
  priceOf(
    handler: CardHandler,
    mode: DisciplineLevel | null,
    variant: string | undefined,
    minion: MinionState | null,
    target?: MinionId | readonly MinionId[] | null,
    payerSeat?: SeatId | null,
    xBlood = 0,
    /** The play uses an optional reducer (`COST_CREDIT`). */
    usesCredit = false,
    /** Another card's action plays this one (`pricedAsAction`). */
    through = false,
  ): { blood: number; pool: number } {
    const cf = this.combatFrame();
    return playCostFor(
      this.state,
      pricedCardOf(handler, mode, variant, xBlood, through),
      minion,
      this.action(),
      cf && usesCredit ? withCostCredit(cf) : cf,
      target,
      payerSeat,
    );
  }

  /**
   * Spend the one-shot modifiers this card just triggered ("the NEXT
   * reaction card costs +1", Unleashing the Bestial Soul superior).
   * Removal happens HERE, at payment, so option enumeration — which runs
   * many times per decision — stays a pure read.
   *
   * Only a modifier that priced THIS play is spent, so the payer and the
   * seat are read as `activePlayCostMods` reads them: an opponent's card
   * doesn't use up a discount that is one minion's (Focus the Blood) or one
   * Methuselah's (Szlachta Assistant).
   */
  private consumeOncePlayCostMods(
    handler: CardHandler,
    mode: DisciplineLevel | null,
    variant: string | undefined,
    payer: MinionId | null,
    payerSeat: SeatId,
    through = false,
  ): void {
    const priced = pricedCardOf(handler, mode, variant, 0, through);
    const card = { ...priced, types: typesAsPlayed(this.state, priced.types, payer) };
    for (const frame of [this.action(), this.combatFrame()]) {
      if (!frame) continue;
      const i = frame.playCostMods.findIndex(
        (mod) =>
          mod.once &&
          // Spent only by a play that says so (`takeCostCredit`).
          mod.optional === undefined &&
          (mod.minionId === undefined || mod.minionId === payer) &&
          playCostModApplies(mod, card),
      );
      if (i >= 0) {
        frame.playCostMods.splice(i, 1);
        return; // one card spends one charge
      }
    }
    // Seat-held modifiers spend the same way (Szlachta Assistant).
    const list = getSeat(this.state, payerSeat).playCostMods;
    if (!list) return;
    const i = list.findIndex((mod) => mod.once && playCostModApplies(mod, card));
    if (i >= 0) list.splice(i, 1);
  }

  /** Spend the optional reducer that this play used (Inner Essence). Named
   *  by card, and it is one minion's. */
  private takeCostCredit(name: string, payer: MinionId | null): PlayCostMod | undefined {
    const mods = this.combatFrame()?.playCostMods ?? [];
    const i = mods.findIndex((mod) => mod.optional === name && mod.minionId === payer);
    return i < 0 ? undefined : mods.splice(i, 1)[0];
  }

  /** A play-cost modifier held by a Methuselah rather than by a frame or
   *  a card in play (docs/retainer-wave-design.md §4). */
  addSeatPlayCostMod(seatId: SeatId, mod: PlayCostMod): void {
    const seat = getSeat(this.state, seatId);
    (seat.playCostMods ??= []).push(mod);
  }

  cancelPendingCard(refundCost: boolean, frame?: CardPlayFrame, payer?: SeatId): void {
    // Called while the canceling card resolves: its own frame is already
    // popped, so the card being canceled is the top frame — UNLESS the
    // caller names it. Paying for a cancel can itself push a frame (a
    // discarded payment is replaced, p. 7, and the draw can ask a
    // question), and then "the top frame" is no longer the card being
    // cancelled. A caller that already holds the frame passes it.
    const top = frame ?? this.top();
    if (!top || top.kind !== "cardPlay") {
      throw new Error("no pending card play to cancel");
    }
    // A CARD that cancels must say so, or Dark Influences' shield cannot see
    // it — enforced here rather than trusted, so every cancel card's own
    // scenario test fails if its handler forgets `cancelsAsPlayed`. An
    // ability or a pool payment is not a card and is not asked.
    // docs/out-of-turn-cancels-design.md §4
    const by = this.resolvingPlay;
    if (by && !by.cancels) {
      throw new Error(`${by.card.name} cancels a card but does not declare cancelsAsPlayed`);
    }
    // "The Methuselah canceling it" (Johannes Castelein): whoever paid to
    // cancel, else the cancelling card's seat. docs/keepers-of-tradition-design.md §2
    const canceler = payer ?? by?.seat;
    if (canceler !== undefined) top.canceledBy = canceler;
    this.markCanceled(top, refundCost);
  }

  payPendingActionCost(): void {
    const top = this.top();
    if (!top || top.kind !== "cardPlay" || !top.asAction || !top.minion) return;
    const m = findMinion(this.state, top.minion);
    if (!m) return;
    const price = this.priceOf(this.handler(top.card.name), top.mode, top.params["variant"], m);
    const blood = Math.min(m.blood, price.blood + Number(top.params["xBlood"] ?? "0"));
    if (blood > 0) this.emit({ type: "BloodBurned", minion: m.id, amount: blood });
    if (price.pool > 0) this.emit({ type: "PoolBurned", seat: top.seat, amount: price.pool });
  }

  /** The cancel itself, with no question about who asked for it — the
   *  engine's own cancels (Dark Influences' shield) come straight here. */
  private markCanceled(top: CardPlayFrame, refundCost: boolean): void {
    top.canceled = true;
    // "If the card is cancelled, then the effect is not used" (p. 8): an
    // optional cost reducer goes back for another card.
    if (top.costCredit) {
      this.combatFrame()?.playCostMods.push(top.costCredit);
      delete top.costCredit;
    }
    if (refundCost) {
      // Refund what was PAID, not what was printed — a surcharge was real
      // money and a `once` modifier has already been spent, so the live
      // cost would no longer be the right answer.
      if (top.paid.pool > 0) {
        this.emit({ type: "PoolGained", seat: top.seat, amount: top.paid.pool });
      }
      // An ally that paid with its last life has burned (p. 11) while the
      // card waited, and there is nobody to give it back to.
      if (top.paid.blood > 0 && top.minion && !top.asAction && findMinion(this.state, top.minion)) {
        this.emit({ type: "BloodGained", minion: top.minion, amount: top.paid.blood });
      }
    }
  }

  /** "You get +N discard phase actions" (Sreelekha). p. 37 grants one by
   *  default, set as the phase opens and just before the hook that calls
   *  this fires, so the bonus adds to it. docs/crypt-wave-4.md §4 */
  addDiscardPhaseActions(n: number): void {
    const tf = this.state.frames.find((f) => f.kind === "turn");
    if (tf?.kind !== "turn") return;
    tf.discardActionsLeft = Math.max(0, (tf.discardActionsLeft ?? 1) + n);
  }

  gainMasterActions(seat: SeatId, n: number, when: "now" | "next"): void {
    if (when === "next") {
      const s = getSeat(this.state, seat);
      s.masterActionsNext = (s.masterActionsNext ?? 0) + n;
      return;
    }
    // "Immediately" means the master phase that is running, and it is only
    // that seat's to use if it is that seat's turn.
    const tf = this.state.frames.find((f) => f.kind === "turn");
    if (tf?.kind === "turn" && tf.seat === seat) tf.masterActionsLeft += n;
  }

  /** Take back the draw a cancelled card's own "do not replace until …"
   *  clause was holding. True when the hold was still there to take — false
   *  means it had already been released, and drawing again would draw
   *  twice. docs/out-of-turn-cancels-design.md §5 */
  private releaseHeldReplacement(
    seatId: SeatId,
    cardId: CardInstanceId,
    held: HeldReplacement,
  ): boolean {
    const seat = getSeat(this.state, seatId);
    const dropOne = (list: SeatId[] | undefined, byList?: ReplaceBy[]): boolean => {
      const i = list?.indexOf(seatId) ?? -1;
      if (!list || i < 0) return false;
      list.splice(i, 1);
      // Learjet's record of this hold goes with it (§7.2).
      if (held.by !== undefined && byList) {
        const j = byList.findIndex((r) => r.seat === seatId && samePlay(r.by, held.by));
        if (j >= 0) byList.splice(j, 1);
      }
      return true;
    };
    const dropBy = (byList: PlayedBy[] | undefined): void => {
      if (held.by === undefined || !byList) return;
      const j = byList.findIndex((r) => samePlay(r, held.by));
      if (j >= 0) byList.splice(j, 1);
    };
    switch (held.kind) {
      case "afterResolve":
      case "resolve":
        // Drawn by `resolveCardPlay` on the resolved path only — a cancelled
        // card never reaches that line, so nothing is held anywhere.
        return true;
      case "afterCombat": {
        const cf = this.combatFrame();
        return dropOne(cf?.drawAfterCombat, cf?.drawAfterCombatBy);
      }
      case "turn": {
        const tf = [...this.state.frames].reverse().find((f) => f.kind === "turn");
        return tf?.kind === "turn" ? dropOne(tf.drawAfterTurn, tf.drawAfterTurnBy) : false;
      }
      case "unlock":
        if (seat.delayedDraws <= 0) return false;
        seat.delayedDraws -= 1;
        dropBy(seat.delayedDrawsBy);
        return true;
      case "discard":
        if ((seat.delayedDrawsDiscard ?? 0) <= 0) return false;
        seat.delayedDrawsDiscard = (seat.delayedDrawsDiscard ?? 0) - 1;
        dropBy(seat.delayedDrawsDiscardBy);
        return true;
      case "influence":
        if ((seat.delayedDrawsInfluence ?? 0) <= 0) return false;
        seat.delayedDrawsInfluence = (seat.delayedDrawsInfluence ?? 0) - 1;
        return true;
      case "condition": {
        const list = this.state.drawWhenCondition ?? [];
        const i = list.findIndex(
          (d) => d.seat === seatId && d.until === held.until && samePlay(d.by, held.by),
        );
        if (i < 0) return false;
        list.splice(i, 1);
        return true;
      }
      case "whileInPlay": {
        // Keyed by the card, which never entered play — so without this it
        // would have waited for ever.
        const list = this.state.drawWhenLeavesPlay ?? [];
        const i = list.findIndex((d) => d.cardId === cardId);
        if (i < 0) return false;
        list.splice(i, 1);
        return true;
      }
      case "afterAction": {
        const af = this.state.frames.find(
          (f) => f.kind === "action" && f.actionId === held.actionId,
        );
        return af?.kind === "action" ? dropOne(af.drawAfter, af.drawAfterBy) : false;
      }
      case "ownAction":
        // Cancelled as played, the action was never announced, so nothing
        // was moved onto one.
        return true;
    }
  }

  /** `direction` is what the GRANTING CARD printed, not what the seat wants:
   *  "+3 votes against the referendum" (Protected District) is a defensive
   *  card and casting it for the referendum it was played to stop is not a
   *  legal option. Defaults to "any", which is every other vote grant in the
   *  pool. docs/polling-votes-design.md §3 */
  grantVotes(to: VoteGrantTo, amount: number, direction: keyof VoteGrants = "any"): void {
    const rf = this.referendumFrame();
    if (!rf) throw new Error("grantVotes outside a referendum");
    if (amount <= 0) return;
    const g =
      "minion" in to
        ? ((rf.minionVoteGrants ??= {})[to.minion] ??= { any: 0, for: 0, against: 0 })
        : (rf.voteGrants[to.card] ??= { seat: to.seat, name: to.name, any: 0, for: 0, against: 0 });
    g[direction] += amount;
  }

  lockVampiresOnVote(exceptSeat?: SeatId): void {
    const rf = this.referendumFrame();
    if (!rf) throw new Error("lockVampiresOnVote outside a referendum");
    // A basic copy already locks everyone; a superior one after it cannot
    // spare anybody the basic copy locks.
    if (rf.lockOnVote && rf.lockOnVote.exceptSeat === undefined) return;
    rf.lockOnVote = exceptSeat !== undefined ? { exceptSeat } : {};
  }

  offerVoteCancel(target: MinionId, sect: Sect, olderOnly: boolean): void {
    const rf = this.referendumFrame();
    if (!rf) throw new Error("offerVoteCancel outside a referendum");
    rf.cancelVoteOffers = [...(rf.cancelVoteOffers ?? []), { target, sect, olderOnly }];
  }

  /** "If this vampire blocks, it gets N maneuvers/presses in the resulting
   *  combat" (Spirit's Touch) — recorded on the action, applied at block. */
  grantBlockerCombatRider(
    minion: MinionId,
    riders: {
      maneuver?: number;
      press?: number;
      noStrikeFirstRound?: boolean;
      playCostMod?: PlayCostMod;
      prevent?: number;
      noEquipment?: boolean;
      unlockForBlood?: number;
      combatEndsStrike?: boolean;
      maneuverOrPress?: number;
    },
  ): void {
    const af = this.action();
    if (!af) throw new Error("grantBlockerCombatRider outside an action");
    const cur = af.blockerCombatRiders[minion] ?? { maneuver: 0, press: 0 };
    cur.maneuver += riders.maneuver ?? 0;
    cur.press += riders.press ?? 0;
    if (riders.noStrikeFirstRound) cur.noStrikeFirstRound = true;
    if (riders.prevent) cur.prevent = (cur.prevent ?? 0) + riders.prevent;
    if (riders.noEquipment) cur.noEquipment = true;
    if (riders.unlockForBlood) cur.unlockForBlood = riders.unlockForBlood;
    if (riders.combatEndsStrike) cur.combatEndsStrike = true;
    if (riders.playCostMod) cur.playCostMod = riders.playCostMod;
    if (riders.maneuverOrPress) {
      cur.maneuverOrPress = (cur.maneuverOrPress ?? 0) + riders.maneuverOrPress;
    }
    af.blockerCombatRiders[minion] = cur;
  }

  /** "If this vampire is blocked, they get X in the resulting combat"
   *  (Beast Meld, Invigorate) — the acting-minion mirror of
   *  grantBlockerCombatRider. Cumulative. */
  grantActorCombatRider(riders: {
    prevent?: number;
    strength?: number;
    maneuver?: number;
    maneuverFirstRound?: number;
    maneuverOrPress?: number;
    press?: number;
    handStrikesAggravated?: boolean;
    combatAggravated?: boolean;
    noEquipment?: boolean;
    combatEndsStrike?: boolean;
    mayCancelCombat?: string;
  }): void {
    const af = this.action();
    if (!af) throw new Error("grantActorCombatRider outside an action");
    const cur = af.actorCombatRider;
    if (riders.combatEndsStrike) cur.combatEndsStrike = true;
    if (riders.mayCancelCombat !== undefined) cur.mayCancelCombat = riders.mayCancelCombat;
    cur.prevent += riders.prevent ?? 0;
    cur.strength += riders.strength ?? 0;
    cur.maneuver += riders.maneuver ?? 0;
    if (riders.maneuverFirstRound) {
      cur.maneuverFirstRound = (cur.maneuverFirstRound ?? 0) + riders.maneuverFirstRound;
    }
    if (riders.maneuverOrPress) {
      cur.maneuverOrPress = (cur.maneuverOrPress ?? 0) + riders.maneuverOrPress;
    }
    cur.press += riders.press ?? 0;
    if (riders.handStrikesAggravated) cur.handStrikesAggravated = true;
    if (riders.combatAggravated) cur.combatAggravated = true;
    if (riders.noEquipment) cur.noEquipment = true;
  }

  /**
   * "If a vampire is currently attempting to block, they can cancel their
   * block attempt" (Dawn Operation inferior).
   *
   * A no-op with no attempt underway: the card's other clause ("if this
   * action is blocked …") is still worth playing, so this must not make
   * the card unplayable. The offer is scoped to the attempt that is open
   * right now — a later re-attempt is a new frame and gets no offer.
   */
  offerBlockerCancel(): void {
    const ba = this.blockAttempt();
    // "If a VAMPIRE is currently attempting to block…": not an ally.
    if (ba && findMinion(this.state, ba.blocker)?.kind === "vampire") ba.mayCancel = true;
  }

  /** "Queue a combat between them" (Hedonism) — a combat between two
   *  minions neither of which is the acting minion, entered once this
   *  action is off the stack. */
  queueCombat(a: MinionId, b: MinionId, outcome?: AfterCombatRider): void {
    const af = this.action();
    if (!af) throw new Error("queueCombat outside an action");
    af.queuedCombats.push({ a, b, ...(outcome ? { outcome } : {}) });
  }

  /**
   * A combat between two minions entered NOW, on top of the action that is
   * asking — "before the referendum, … have that vampire enter combat with
   * the acting vampire" (Yawp Court). `queueCombat` would wait for the end
   * of the action, which is after the referendum since 0.11.61. The action
   * resumes its impulse when the combat pops, and that impulse goes back to
   * the acting Methuselah first, as after any effect (p. 8): `useAbility`
   * rewinds the cycle of whatever is on top, which is the combat by then.
   * Either minion not ready, or both one Methuselah's, and there is no
   * combat (p. 28). docs/hand-rush-design.md §5.3
   */
  enterCombatNow(a: MinionId, b: MinionId, outcome?: AfterCombatRider): void {
    const am = findMinion(this.state, a);
    const bm = findMinion(this.state, b);
    if (!am || !bm || !isReady(am) || !isReady(bm)) return;
    if (am.controller === bm.controller) return;
    const af = this.action();
    if (af && this.top() === af) cycleRewind(af.cycle);
    this.pushCombat(a, am.controller, b, bm.controller, null, false, outcome ?? null);
  }

  /**
   * Hedonism: "that attempt fails and the blocking minion cannot attempt
   * to block this action again. Lock this vampire and the blocking
   * minion, and queue a combat between them."
   *
   * The blocker is read here, before `failBlockAttempt` flags the frame,
   * because the id is needed for the locks and the queued combat.
   */
  /**
   * "Force a vampire to abstain (this cancels their votes and ballots)"
   * (Scalpel Tongue, Telepathic Vote Counting superior, and later
   * Saulot's Guiding Wisdom).
   *
   * Two halves, and both are needed: the votes already in the array are
   * removed (the tally is a fold, so that IS the cancellation), and the
   * vampire joins `abstaining` so the enumeration stops offering them.
   * Every cast of the vampire's records it as `minion` — title, granted
   * and bought votes, and ballots — so removing by vampire takes them all, which
   * is what the parenthetical promises. docs/vampire-votes-design.md §4.4
   *
   * Deliberately does nothing else: Scalpel Tongue's lock and blood burn
   * belong to the card, not to abstaining.
   */
  /**
   * Record one cast: the `castVote` apply without the impulse rewind, so a
   * vote a CARD forces ("force the chosen vampire to cast", Distant Friend
   * superior) pays the same toll and trips the same lock-on-vote as one the
   * seat chose. `seat` is the Methuselah casting — the voter's controller.
   * docs/vote-changing-design.md §2
   */
  private castVoteInto(
    rf: ReferendumFrame,
    seat: SeatId,
    option: Extract<LegalOption, { kind: "castVote" }>,
  ): void {
    // "Vampires must BURN 1 BLOOD to cast votes against" (Alexander
    // Silverson) — paid by the casting vampire, and affordability was
    // already settled at enumeration.
    if (option.toll) {
      this.emit({
        type: "BloodBurned",
        minion: option.tollFrom ?? option.source,
        amount: option.toll,
      });
    }
    const caster = option.minion === undefined ? null : findMinion(this.state, option.minion);
    const record: CastRecord = {
      seat,
      source: option.source,
      count: option.count,
      inFavor: option.inFavor,
      ...(option.minion !== undefined ? { minion: option.minion } : {}),
      // Whichever way they go now: a card may still turn them.
      ...(caster && ignoredWhenFor(rf, caster) ? { ignoredFor: true as const } : {}),
    };
    if (option.ballot) (rf.ballots ??= []).push(record);
    else rf.votes.push(record);
    if (option.source === "edge") {
      rf.usedSources.push("edge");
      this.emit({ type: "EdgeBurned", seat });
    } else if (option.source === "caller") {
      // The calling card's vote spends the seat's one-card-vote
      // allowance (p. 28: "no more than 1 vote from political
      // action cards").
      rf.usedSources.push("caller", `cardvote:${seat}`);
    } else if (option.source.startsWith("card:")) {
      rf.usedSources.push(`cardvote:${seat}`);
      const cardId = option.source.slice("card:".length);
      const hand = getSeat(this.state, seat).hand;
      const idx = hand.findIndex((c) => c.id === cardId);
      if (idx < 0) throw new Error(`political card not in hand: ${cardId}`);
      const [card] = hand.splice(idx, 1);
      this.emit({ type: "CardBurned", cardId: card!.id, name: card!.name, seat });
      this.drawToReplace(seat);
    } else if (/^grant(For|Against)?:/.test(option.source)) {
      // A Methuselah's card-granted votes, keyed by card AND bucket: each
      // card is its own source (p. 28), and spending a flexible grant
      // must not spend a directed one. docs/vampire-votes-design.md §4.1
      rf.usedSources.push(option.source);
    } else if (option.source.startsWith("blood:")) {
      // A bought vote spends blood, not a vote SOURCE — the vampire's
      // own title votes are still theirs to cast, and the offer stays
      // open for another blood (Mob Rule's "one blood at a time").
      const who = option.source.slice("blood:".length);
      rf.bloodVotesBought = {
        ...(rf.bloodVotesBought ?? {}),
        [who]: (rf.bloodVotesBought?.[who] ?? 0) + 1,
      };
    } else {
      rf.usedSources.push(option.source); // a titled vampire, or its ballots
    }
    this.emit({
      type: "VoteCast",
      actionId: rf.actionId,
      seat,
      source: option.source,
      count: option.count,
      inFavor: option.inFavor,
      ...(option.minion !== undefined ? { minion: option.minion } : {}),
      ...(option.ballot ? { ballot: true as const, block: prisciBlock(rf).side } : {}),
      ...(castCounts(record) ? {} : { ignored: true as const }),
    });
    // "When a vampire votes in this referendum, lock him or her"
    // (Disarming Presence) — casting a ballot is voting in the prisci
    // sub-referendum, so a priscus locks too. As the votes are cast
    // [RTR 19970425], and
    // a side effect rather than a cost, so an already-locked vampire
    // votes all the same [RTR 19941109].
    if (rf.lockOnVote && option.minion !== undefined) {
      const voter = findMinion(this.state, option.minion);
      if (voter && !voter.locked && voter.controller !== rf.lockOnVote.exceptSeat) {
        this.emit({ type: "MinionLocked", minion: voter.id });
      }
    }
  }

  /**
   * "Change the votes and ballots of the chosen vampire to votes and ballots
   * of your choice" (Distant Friend, Kindred Coercion superior). The whole
   * group goes one way (owner ruling 2026-10-24): every cast of the vampire,
   * votes and ballots alike, is turned, and the direction is FIXED for those
   * it has not cast, so a
   * vampire that has not voted may still abstain but cannot vote the other
   * way [RTR 19991001] [LSJ 20030828]. A Methuselah's own card votes are a
   * separate source and do not move.
   *
   * `forceCast` — "you can force the chosen vampire to cast his or her
   * votes and ballots" (Distant Friend superior): the vampire's group is
   * cast now, through the seat's own polling options, so a toll is paid and
   * a bar still bars. Bought votes are not forced; buying is its
   * controller's choice. docs/vote-changing-design.md §2
   */
  changeVotes(minion: MinionId, inFavor: boolean, forceCast = false): void {
    const rf = this.referendum();
    if (!rf || rf.abstaining?.includes(minion)) return;
    // Turning Troius's votes against a blood hunt would make them count
    // against it, which is the thing his card forbids.
    const turned = findMinion(this.state, minion);
    if (turned && !votesMayTurn(rf, turned, inFavor)) return;
    const turn = (casts: CastRecord[]): number => {
      let n = 0;
      for (const v of casts) {
        if (v.minion !== minion || v.inFavor === inFavor) continue;
        v.inFavor = inFavor;
        n += v.count;
      }
      return n;
    };
    const changed = turn(rf.votes);
    const ballotsChanged = turn(rf.ballots ?? []);
    rf.votesChangedTo = { ...(rf.votesChangedTo ?? {}), [minion]: inFavor };
    this.emit({
      type: "VotesChanged",
      actionId: rf.actionId,
      minion,
      inFavor,
      votesChanged: changed,
      ...(ballotsChanged > 0 ? { ballotsChanged, block: prisciBlock(rf).side } : {}),
    });
    if (!forceCast) return;
    // "…to cast his or her votes AND BALLOTS": each source in turn, asked
    // again after the first, whose cast can have paid the group's toll.
    for (const source of [minion, ballotSource(minion)]) {
      const voter = findMinion(this.state, minion);
      if (!voter) return;
      const cast = this.pollingOptions(rf, voter.controller).find(
        (o): o is Extract<LegalOption, { kind: "castVote" }> =>
          o.kind === "castVote" && o.source === source && o.inFavor === inFavor,
      );
      if (cast) this.castVoteInto(rf, voter.controller, cast);
    }
  }

  forceAbstain(minion: MinionId): void {
    const rf = this.referendum();
    if (!rf) return;
    const countOf = (casts: CastRecord[]): number =>
      casts.filter((v) => v.minion === minion).reduce((n, v) => n + v.count, 0);
    const cancelled = countOf(rf.votes);
    const ballotsCancelled = countOf(rf.ballots ?? []);
    rf.votes = rf.votes.filter((v) => v.minion !== minion);
    if (rf.ballots) rf.ballots = rf.ballots.filter((v) => v.minion !== minion);
    rf.abstaining = [...(rf.abstaining ?? []), minion];
    this.emit({
      type: "VampireAbstained",
      actionId: rf.actionId,
      minion,
      votesCancelled: cancelled,
      ...(ballotsCancelled > 0 ? { ballotsCancelled, block: prisciBlock(rf).side } : {}),
    });
  }

  /**
   * "Cancel the referendum. If you played a political action card to call
   * this referendum, return it to its owner's hand" (Telepathic Vote
   * Counting inferior).
   *
   * A cancellation is NOT a failure: the frame is popped without
   * `ReferendumResolved` and without `applyReferendum`, so a title-granting
   * card does not burn (p. 27) — it goes back to hand instead.
   */
  cancelReferendum(): void {
    const rf = this.referendum();
    if (!rf) return;
    // NOT `this.pop()`: this runs while the cancelling card's own cardPlay
    // frame is on top, so popping would take that instead and leave the
    // referendum to resolve normally. Flag it and let settle drop it, the
    // way `forcedFail` is honoured at the tally.
    rf.cancelled = true;
    // Who cancelled it (Johannes Castelein): the cancelling card's seat.
    const by = this.resolvingPlay?.seat;
    if (by !== undefined) rf.cancelledBy = by;
    this.emit({ type: "ReferendumCancelled", actionId: rf.actionId, cardName: rf.cardName });
    // "If you PLAYED a political action card": a card in play that calls its
    // own referendum stays there [LSJ 20041130] [LSJ 20100527]. The card that
    // Charming Lobby played goes back, and Lobby doesn't [ANK 20201029-2].
    if (rf.cardInstanceId && !rf.fromCardInPlay) {
      this.returnCardToHand(rf.caller, rf.cardInstanceId, rf.cardName);
      // "(discard down afterward)" — p. 7's standing rule spelled out on
      // the card: a hand over its size sheds one, chosen by its OWNER,
      // who need not be the Methuselah who played the cancel.
      if (handCount(this.state, rf.caller) > this.handSizeOf(rf.caller)) {
        this.raiseChoice({
          seat: rf.caller,
          cardName: "Telepathic Vote Counting",
          cardId: rf.cardInstanceId,
          key: "discardDown",
        });
      }
    }
  }

  /** Yoruba Shrine: the referendum resolves as a FAILURE rather than being
   *  cancelled — so a title-granting card still burns. */
  failReferendum(): void {
    const rf = this.referendum();
    if (rf) rf.forcedFail = true;
  }

  /** Vox Domini: "The referendum fails" — at ONCE. The same forced failure,
   *  plus the end of polling, so settle tallies the votes already cast and
   *  asks for no more (owner ruling 2026-10-24). Still a failure, not a
   *  cancellation: a title-granting card burns (p. 27). */
  endPollingAndFail(): void {
    const rf = this.referendum();
    if (!rf) return;
    rf.forcedFail = true;
    rf.pollingEnded = true;
  }

  /**
   * "…have the action fail" (Yoruba Shrine). Reuses the step the diablerie
   * offer already uses for a failed action: settle resolves `"blocked"` as
   * an unsuccessful action, so the cost is never paid and no effect runs.
   */
  failAction(): void {
    const af = this.action();
    if (af) af.step = "blocked";
  }

  /**
   * "The action ends (unsuccessfully)" played BEFORE block resolution
   * (Change of Target, Mirror Walk, Obedience) — docs/end-action-design.md §3.
   *
   * The pending block attempt is **cancelled, not failed**: p. 47 says the
   * blocking minion "is not locked for blocking", and cancelling is the
   * flag that neither locks them nor spends their right to try again,
   * where `failBlockAttempt` would do both.
   */
  endAction(args: { unlockActor?: boolean; lockBlocker?: boolean } = {}): void {
    const af = this.action();
    if (!af) return;
    const ba = this.blockAttempt();
    if (ba) {
      // "Contrary to Change of Target, Mirror Walk explicitly locks the
      // blocking minion" (p. 49) — the one difference between the two. It is
      // still a lock FOR BLOCKING, so it goes through the same helper as the
      // successful-block path: an exemption that applied to one and not the
      // other would be a card that works or not depending on which card
      // ended the action (docs/lock-as-price-design.md §3).
      if (args.lockBlocker && findMinion(this.state, ba.blocker)) {
        this.lockBlockerForBlocking(ba.blocker, af.acting);
      }
      ba.cancelled = true;
    }
    if (args.unlockActor) {
      const actor = findMinion(this.state, af.acting);
      if (actor?.locked) this.emit({ type: "MinionUnlocked", minion: af.acting });
    }
    af.endedEarly = true;
    af.step = "blocked";
  }

  /**
   * "The block attempt is canceled … and the current action is ended
   * (without combat)" (The Kiss of Ra). Its ruling sets it apart from
   * `endAction`: "the action has not reached resolution, it is effectively
   * canceled" [ANK 20211015] [ANK 20210124]. So:
   *
   * - The attempt is canceled: the blocker doesn't lock, and gets no
   *   diablerie of an actor in torpor [LSJ 19970325].
   * - Nothing that waits for a resolution happens. `settle` sends the action
   *   to `finishCanceledAction`, not `resolveAction`.
   * - A combat queued by Hedonism "does not occur if the action ends
   *   prematurely" [LSJ 20090826].
   * - The minion can take the same action again, "but not if it was blocked
   *   then continued before" [LSJ 20090220] [LSJ 20070709].
   *
   * What counts actions taken still counts this one [ANK 20210124].
   * docs/anarchs-design.md §8.7
   */
  cancelAction(): void {
    const af = this.action();
    if (!af) return;
    const ba = this.blockAttempt();
    if (ba) ba.cancelled = true;
    af.canceled = true;
    af.queuedCombats = [];
    af.step = "blocked";
    if (!af.wasBlocked) this.allowSameActionAgain(af);
  }

  /** Takes back what announcing `af` recorded for "a minion cannot perform
   *  the same action more than once each turn" (p. 20) and for the limits on
   *  bleeds (p. 20) and political actions (p. 24). */
  private allowSameActionAgain(af: ActionFrame): void {
    const m = findMinion(this.state, af.acting);
    if (!m) return;
    if (af.card) {
      const at = m.playedSinceUnlock.lastIndexOf(af.card.instance.name);
      if (at >= 0) m.playedSinceUnlock.splice(at, 1);
    }
    if (af.actionKind === "bleed") m.bledThisTurn = false;
    if (af.political) m.calledPoliticalThisTurn = false;
    // The hunt that steals from a younger vampire (Restricted Vitae) is the
    // one built-in action that keeps its limit here.
    if (af.actionKind === "hunt" && af.targetMinion && !af.card && !af.entryUse) {
      m.cannotRepeat = (m.cannotRepeat ?? []).filter((k) => k !== "stealHunt");
    }
    const tf = this.state.frames[0];
    if (af.redListRush && tf?.kind === "turn") {
      tf.redListActed = (tf.redListActed ?? []).filter((id) => id !== m.id);
    }
    const use = af.entryUse;
    const uses = use ? this.findEntry(use.cardId)?.grantedActionUses : undefined;
    if (use && uses) {
      const at = uses.findIndex((u) => u.minion === m.id && u.key === use.key && u.grant === use.grant);
      if (at >= 0) uses.splice(at, 1);
    }
  }

  /** The end of a canceled action: its card is burned, as a blocked one's is
   *  (p. 27), cards that answer an action performed are told, and
   *  `finishAction` runs what is due as the action ends. There's
   *  no `ActionResolved`, no after-resolution damage, unlock, offer, or
   *  window [RTR 20180719], and no "before action resolution" penalty
   *  (Forced Awakening's comes "when the action begins to resolve"
   *  [LSJ 19990421]). */
  private finishCanceledAction(af: ActionFrame): void {
    this.deferChoices = true;
    try {
      if (af.card) {
        this.emit({
          type: "CardBurned",
          cardId: af.card.instance.id,
          name: af.card.instance.name,
          seat: af.actingSeat,
        });
      }
      this.emit({ type: "ActionCanceled", actionId: af.actionId, acting: af.acting });
      // "The action was still taken" [ANK 20210124].
      this.notifyActionPerformed(af, false);
      this.burnDiablerieTrophies(af.diablerists ?? []);
      af.resolvedSuccess = false;
      this.finishAction(af, false);
    } finally {
      this.flushDeferredChoices();
    }
  }

  /** "This vampire's hand strikes inflict +N damage, aggravated, until the
   *  end of the action" (Uncontrollable Rage). */
  boostHandStrikesThisAction(minion: MinionId, bonus: number): void {
    const af = this.action();
    if (!af) throw new Error("boostHandStrikesThisAction outside an action");
    (af.handStrikesThisAction ??= []).push({ minion, bonus });
  }

  /** "…cannot perform the same action again this turn." The key is the
   *  card's name for a card-announced action, the ActionKind otherwise
   *  (docs/end-action-design.md §4). */
  barRepeatAction(scope: "minion" | "seat"): void {
    // During polling, "the same political action" is read off the
    // REFERENDUM (Delaying Tactics). The action frame is under it since
    // 0.11.61 (docs/hand-rush-design.md §5.3), but its key is the ActionKind
    // when the referendum was called from a card in play, not the card.
    // An action that called another card's referendum is the action that's
    // forbidden: "cannot perform Charming Lobby again" [ANK 20201029-2].
    const rf = this.referendumFrame();
    const af = rf ? null : this.action();
    const key = af ? actionKeyOf(af) : (rf?.calledThrough ?? rf?.cardName);
    const seatId = af ? af.actingSeat : rf?.caller;
    const actorId = af ? af.acting : rf?.callingMinion;
    if (key === undefined || seatId === undefined) return;
    if (scope === "seat") {
      (getSeat(this.state, seatId).cannotRepeat ??= []).push(key);
      return;
    }
    const actor = actorId ? findMinion(this.state, actorId) : null;
    if (actor) (actor.cannotRepeat ??= []).push(key);
  }

  /** "Minions who attempt to block this action and fail become locked
   *  before action resolution" (Faceless Night) — from now on, not
   *  retroactively (p. 48). */
  lockFailedBlockers(): void {
    const af = this.action();
    if (af) af.lockFailedBlockers = true;
  }

  /** "…once results are tallied" (Scorn of Adonis) — an effect registered
   *  now and applied after the tally, whatever the outcome. */
  addPostTally(effect: NonNullable<ReferendumFrame["postTally"]>[number]): void {
    const rf = this.referendum();
    if (!rf) return;
    rf.postTally = [...(rf.postTally ?? []), effect];
  }

  /** "…after the referendum effects are applied" (Treachery, Poison Pill,
   *  Aura of Invincibility) — run when the effect's scope closes, and only
   *  on a pass, because only a pass opens one. */
  addAfterEffect(effect: ReferendumAfterEffect): void {
    const rf = this.referendum();
    if (!rf) return;
    rf.afterEffects = [...(rf.afterEffects ?? []), effect];
  }

  /** "Cannot play reaction cards, block or cast votes or ballots this
   *  turn" (Expulsion). */
  expelMinion(minion: MinionId): void {
    const m = findMinion(this.state, minion);
    if (!m) return;
    this.emit({ type: "MinionExpelled", minion });
  }

  /** "Burn X blood to give the next X actions minions you control perform
   *  this turn +1 stealth" (Veil the Legions superior) — the bank; the
   *  blood is burned by the caller, since X is the mode's chosen cost. */
  /** "The first referendum a Sabbat vampire you control calls on this turn
   *  passes automatically" (Día de los Muertos) — arms the seat; the
   *  referendum push consumes it, and TurnBegan clears an unused one.
   *  docs/politics-locations-design.md §4 */
  armAutoPassReferendum(seat: SeatId, cond: { sect?: Sect; thisTurnOnly?: boolean } = {}): void {
    getSeat(this.state, seat).autoPassReferendum = { ...cond };
  }

  grantStealthCharges(seat: SeatId, count: number): void {
    const s = getSeat(this.state, seat);
    s.stealthCharges = (s.stealthCharges ?? 0) + count;
  }

  /** Record that this seat played `card` at superior this turn — for
   *  "only one <card> can be played at superior each turn". */
  recordSuperiorPlay(seat: SeatId, card: string): void {
    const s = getSeat(this.state, seat);
    s.superiorPlaysThisTurn = [...(s.superiorPlaysThisTurn ?? []), card];
  }

  interposeOnBlocker(interposer: MinionId, combat: boolean): void {
    const ba = this.blockAttempt();
    if (!ba) return;
    const blocker = ba.blocker;
    this.failBlockAttempt();
    this.emit({ type: "MinionLocked", minion: interposer });
    this.emit({ type: "MinionLocked", minion: blocker });
    if (combat) this.queueCombat(interposer, blocker);
  }

  /** Mark a card-in-play's "once each action" ability as used (Under
   *  Siege) — action-scoped. */
  markInPlayAbilityUsed(cardId: CardInstanceId): void {
    const af = this.action();
    if (af && !af.usedInPlayAbilities.includes(cardId)) af.usedInPlayAbilities.push(cardId);
  }

  /** "If this vampire blocks, put this card on the acting minion; you still
   *  control it" (Melange, Darksight) — recorded on the action, attached at
   *  block. */
  attachToActorOnBlock(
    minion: MinionId,
    cardId: CardInstanceId,
    cardName: string,
    seat: SeatId,
    stealthWhenBleeding?: number,
  ): void {
    const af = this.action();
    if (!af) throw new Error("attachToActorOnBlock outside an action");
    af.attachOnBlock.push({
      blocker: minion,
      cardId,
      cardName,
      seat,
      ...(stealthWhenBleeding !== undefined ? { stealthWhenBleeding } : {}),
    });
  }

  /** Add/remove a seat's corruption counters on a minion (The Platinum
   *  Protocol, Cave of Apples). Removal clamps at 0. */
  addCorruption(minion: MinionId, seat: SeatId, amount: number): void {
    this.emit({ type: "CorruptionChanged", minion, seat, delta: amount });
  }

  removeCorruption(minion: MinionId, seat: SeatId, amount: number): void {
    this.emit({ type: "CorruptionChanged", minion, seat, delta: -amount });
  }

  /** "You must shuffle it afterwards" (p. 14) — after EVERY search,
   *  including one that deliberately found nothing (p. 48). */
  shuffleLibrary(seatId: SeatId): void {
    this.emit({ type: "LibraryShuffled", seat: seatId });
  }

  /** Move a card out of play onto a card in play. From the top of the
   *  library when `cardId` is omitted (Shilmulo Tarot), or a named card
   *  from the library (Black Market Cache) or hand (Fleshforge Chamber).
   *  docs/library-search-design.md §5 */
  storeCard(args: {
    holder: CardInstanceId;
    from: "library" | "hand" | "ashHeap";
    cardId?: CardInstanceId;
    faceUp: boolean;
    /** Whose pile to take it from, when that is not the holder's
     *  controller — "from your PREY's ash heap" (Erciyes). */
    fromSeat?: SeatId;
  }): void {
    const seatId = this.controllerOfEntry(args.holder) ?? this.state.seats[0]!.id;
    const fromSeatId = args.fromSeat ?? seatId;
    const seat = getSeat(this.state, fromSeatId);
    const pile =
      args.from === "hand"
        ? seat.hand
        : args.from === "ashHeap"
          ? (seat.ashHeap ??= [])
          : seat.library;
    const card = args.cardId ? pile.find((c) => c.id === args.cardId) : pile[0];
    if (!card) return; // an empty library is simply nothing to move
    this.emit({
      type: "CardStored",
      seat: seatId,
      holder: args.holder,
      cardId: card.id,
      name: card.name,
      from: args.from,
      ...(fromSeatId !== seatId ? { fromSeat: fromSeatId } : {}),
      faceUp: args.faceUp,
    });
  }

  /** Spend the current master phase action (p. 10) — for an ability that
   *  costs one without being a master card (Tension in the Ranks). */
  spendMasterAction(): void {
    const tf = this.state.frames.find((f) => f.kind === "turn");
    if (tf?.kind === "turn" && tf.phase === "master") tf.masterActionsLeft -= 1;
  }

  /** Named counters on a minion that belong to no Methuselah (hostage,
   *  nightmare). Removal clamps at 0. */
  addMinionCounters(minion: MinionId, kind: string, amount: number): void {
    this.emit({ type: "MinionCountersChanged", minion, kind, delta: amount });
  }

  /** Named counters on a card in play (vandal). Removal clamps at 0. */
  addNamedCounters(cardId: CardInstanceId, kind: string, amount: number): void {
    this.emit({ type: "PermanentCountersChanged", cardId, kind, delta: amount });
  }

  /** "Stun a minion": lock them and put a stun counter on them (owner
   *  ruling 2026-08-31, docs/stun-design.md). Both halves live here so the
   *  two cards that stun cannot drift apart. The unlock suppression and
   *  the burn are the unlock sweep's business, off `counters["stun"]`. */
  stun(minion: MinionId): void {
    const m = findMinion(this.state, minion);
    if (!m) return; // it can leave play before an after-combat rider fires
    if (!m.locked) this.emit({ type: "MinionLocked", minion: m.id });
    this.addMinionCounters(m.id, "stun", 1);
  }

  /** Add/remove generic counters on a card in play (Dreams of the Sphinx,
   *  the bespoke counter cards). Removal clamps at 0. */
  addCounters(cardId: CardInstanceId, amount: number): void {
    this.emit({ type: "CountersChanged", cardId, delta: amount });
  }

  removeCounters(cardId: CardInstanceId, amount: number): void {
    this.emit({ type: "CountersChanged", cardId, delta: -amount });
  }

  /** "Non-<sect> vampires cannot cast votes or ballots this referendum." */
  restrictReferendumVotes(sect: Sect): void {
    const rf = this.referendumFrame();
    if (!rf) throw new Error("restrictReferendumVotes outside a referendum");
    rf.voteRestriction = { sect };
  }

  /** "Vampires who do not follow the Path of \<x\> get −1 vote" (Absolute
   *  Tyranny superior) — every vampire's count for this referendum, not a
   *  grant to one player. docs/path-cards-design.md §4 */
  modifyAllReferendumVotes(amount: number, exceptPath?: string): void {
    const rf = this.referendumFrame();
    if (!rf) throw new Error("modifyAllReferendumVotes outside a referendum");
    rf.voteModifiers = [
      ...(rf.voteModifiers ?? []),
      { amount, ...(exceptPath === undefined ? {} : { exceptPath }) },
    ];
  }

  /** "If the bleed is successful, this vampire can burn 2 of your
   *  corruption counters from a minion of the target to unlock" (Revelation
   *  of the Serpent) — recorded on the action, settled at resolution. */
  registerCorruptionUnlock(minion: MinionId, seat: SeatId): void {
    const af = this.action();
    if (af) af.corruptionUnlocks.push({ minion, seat });
  }

  /** "Burn 1 of your corruption counters from a blocking minion to have
   *  their block attempt fail" (Enchanting Gaze) — `seat` is whose
   *  corruption is spent (the acting seat). */
  /** "That block attempt fails and the blocking minion cannot attempt to
   *  block this action again" — the plain form of what Enchanting Gaze
   *  buys with a corruption counter. */
  failBlockAttempt(barSeat?: boolean): void {
    const ba = this.blockAttempt();
    if (!ba) return;
    ba.forceFail = true;
    if (barSeat) ba.barSeatOnFail = true;
  }

  /** "The blocking minion gets -N intercept" — the acting minion pushing
   *  the current blocker down. */
  modifyBlockerIntercept(delta: number, source: string): void {
    const ba = this.blockAttempt();
    if (!ba) return;
    this.emit({
      type: "InterceptModified",
      actionId: ba.actionId,
      minion: ba.blocker,
      delta,
      source,
    });
  }

  corruptFailBlock(seat: SeatId): void {
    const ba = this.blockAttempt();
    if (!ba) return;
    this.emit({ type: "CorruptionChanged", minion: ba.blocker, seat, delta: -1 });
    ba.forceFail = true;
  }

  /** "X cannot block this action" (Seduction, Visions of Gehenna). */
  restrictBlocking(
    who: "allies" | "vampires" | "titled" | "chosen" | "all",
    chosen?: MinionId,
    only: { exceptTag?: string; maxCapacity?: number } = {},
  ): void {
    const af = this.action();
    if (!af) throw new Error("restrictBlocking outside an action");
    const br = af.blockRestrictions;
    // "Non-mortal allies and vampires with capacity less than 5 cannot block
    // this action" (Predator's Mastery): a bar on part of a kind, read as a
    // block is attempted.
    if (who === "allies" && only.exceptTag !== undefined) {
      (br.noAlliesExcept ??= []).push(only.exceptTag);
      return;
    }
    if (who === "vampires" && only.maxCapacity !== undefined) {
      br.noVampiresUpTo = Math.max(br.noVampiresUpTo ?? 0, only.maxCapacity);
      return;
    }
    // "This action is unblockable" (Mantle of the Moon) is the UNION of
    // the two kind bars, not a new kind of state — so every site that
    // already reads them is right with no change of its own.
    if (who === "all") {
      af.blockRestrictions.noAllies = true;
      af.blockRestrictions.noVampires = true;
    } else if (who === "allies") af.blockRestrictions.noAllies = true;
    else if (who === "vampires") af.blockRestrictions.noVampires = true;
    else if (who === "titled") af.blockRestrictions.noTitled = true;
    else if (chosen) af.blockRestrictions.cannotBlock.push(chosen);
  }

  /** "Minions without Celerity [cel] cannot block this action" (Speed of
   *  Thought); superior beats basic if two are set. */
  requireBlockDiscipline(discipline: string, level: DisciplineLevel): void {
    const af = this.action();
    if (!af) throw new Error("requireBlockDiscipline outside an action");
    const had = af.blockRestrictions.requiredDiscipline;
    if (had?.discipline === discipline && had.level === "superior") return;
    af.blockRestrictions.requiredDiscipline = { discipline, level };
  }

  /** "No more action modifiers can be played on this action"
   *  (Approximation of Loyalty superior). */
  closeActionModifiers(): void {
    const af = this.action();
    if (!af) throw new Error("closeActionModifiers outside an action");
    af.modifiersClosed = true;
  }

  /** "Minions [without X] must burn 1 blood [or life] to attempt to block
   *  this action" (docs/block-tax-design.md). Cumulative. */
  imposeBlockCost(
    cost: {
      amount: number;
      payWith: "blood" | "bloodOrLife";
      exemptDiscipline?: string;
      kinds?: MinionKind[];
    },
    source: string,
  ): void {
    const af = this.action();
    if (!af) throw new Error("imposeBlockCost outside an action");
    af.blockCosts.push({ ...cost, source });
    this.emit({
      type: "BlockCostImposed",
      actionId: af.actionId,
      amount: cost.amount,
      source,
    });
    // "A minion previously attempting to block can resign his attempt and
    // pay no blood" [LSJ 20031121-2]: this cost, and only this one, is asked
    // of the attempt under way. What it paid as it began stays paid. An
    // attempt that is already ending has nothing to carry on.
    const ba = this.blockAttempt();
    const blocker = ba && findMinion(this.state, ba.blocker);
    if (!ba || !blocker || ba.cancelled || ba.forceFail || ba.asIfUnblocked) return;
    if (!owesBlockCost(cost, blocker)) return;
    // A minion who can't pay can't carry on (an ally has no blood, p. 22).
    if ((blocker.kind === "ally" && cost.payWith === "blood") || blocker.blood < cost.amount) {
      this.resignBlock(ba);
      return;
    }
    this.raiseChoice({
      seat: ba.blockerSeat,
      cardName: source,
      cardId: blocker.id,
      key: BLOCK_COST,
      params: { amount: String(cost.amount) },
    });
  }

  /** The attempt ends at once, unpaid. As any canceled attempt, it hasn't
   *  failed: the minion isn't locked, and may attempt again at the price. */
  private resignBlock(ba: BlockAttemptFrame): void {
    ba.cancelled = true;
    ba.resigned = true;
  }

  /** "Minions get -1 intercept" (Unthinkable Humiliation superior) — an
   *  action-wide penalty, not one aimed at the current blocker. */
  modifyAllIntercept(
    delta: number,
    source: string,
    appliesTo?: "vampire" | "ally",
    exemptDisciplines?: string[],
  ): void {
    const af = this.action();
    if (!af) throw new Error("modifyAllIntercept outside an action");
    this.emit({
      type: "ActionInterceptModified",
      actionId: af.actionId,
      delta,
      source,
      ...(appliesTo ? { appliesTo } : {}),
      ...(exemptDisciplines && exemptDisciplines.length > 0 ? { exemptDisciplines } : {}),
    });
  }

  /** "Allies and younger vampires get −1 intercept" (Perfect Paragon
   *  superior) — the same event with a two-clause filter, where "younger"
   *  is relative to the ACTING minion and the English "and" is a UNION.
   *  docs/opposing-statics-design.md §1 */
  modifyFilteredIntercept(
    delta: number,
    source: string,
    filter: {
      kinds?: Array<"vampire" | "ally">;
      younger?: boolean;
      sects?: Sect[];
      /** Whom "younger" is measured against, when it is not the acting
       *  minion (Zapaderin: "younger than this modifying Ravnos"). */
      youngerThan?: MinionId;
    },
  ): void {
    const af = this.action();
    if (!af) throw new Error("modifyFilteredIntercept outside an action");
    this.emit({
      type: "ActionInterceptModified",
      actionId: af.actionId,
      delta,
      source,
      filter: {
        ...(filter.kinds ? { kinds: filter.kinds } : {}),
        ...(filter.younger || filter.youngerThan
          ? { youngerThan: filter.youngerThan ?? af.acting }
          : {}),
        ...(filter.sects ? { sects: filter.sects } : {}),
      },
    });
  }

  /** "…can burn 1 blood during your next discard phase to unlock"
   *  (Fiendish Tongue). Not an event: it is a permission, and the option
   *  it enables is the thing that lands in the log. */
  grantDiscardPhaseUnlock(minion: MinionId): void {
    const m = findMinion(this.state, minion);
    if (m) m.discardPhaseUnlock = true;
  }

  /** "…he can unlock during the discard phase" (Antonio Delgado): the same
   *  permission, with nothing to burn. docs/lasombra-design.md §8.9 */
  grantFreeDiscardPhaseUnlock(minion: MinionId): void {
    const m = findMinion(this.state, minion);
    if (m) m.discardPhaseUnlockFree = true;
  }

  /** "During this action, minions cannot unlock" (The Sleeping Mind). */
  preventUnlockDuringAction(): void {
    const af = this.action();
    if (!af) throw new Error("preventUnlockDuringAction outside an action");
    af.noUnlock = true;
  }

  /** "This vampire takes N unpreventable environmental aggravated damage
   *  after action resolution" (Daring the Dawn) — queued on the frame and
   *  applied once the action has resolved. */
  damageAfterAction(
    minion: MinionId,
    amount: number,
    aggravated: boolean,
    optOut?: { blood: number; cardName: string; cardId: string },
  ): void {
    const af = this.action();
    if (!af) throw new Error("damageAfterAction outside an action");
    af.afterResolutionDamage.push({ minion, amount, aggravated, ...(optOut ? { optOut } : {}) });
  }

  continueActionAsUnblocked(): void {
    const af = this.action();
    if (!af) throw new Error("continueActionAsUnblocked outside an action");
    af.continueUnblocked = true;
  }

  resolveBlockAsUnblocked(): void {
    const ba = this.blockAttempt();
    if (ba) ba.asIfUnblocked = true;
  }

  /** Environmental damage outside combat: `source: null`, so nothing can
   *  dodge or prevent it (p. 31). Extracted so a card that defers this
   *  damage behind a question (Rutor's Hand superior) lands it exactly the
   *  way the engine's own loop would. */
  applyEnvironmentalDamage(minion: MinionId, amount: number, aggravated: boolean): void {
    this.applyDamageOutsideCombat(minion, amount, aggravated, null);
  }

  /** Damage outside combat that is not a strike, from a minion ("this
   *  minion inflicts …") or none. docs/hand-play-design.md §12.2 */
  applyDamageOutsideCombat(
    minion: MinionId,
    amount: number,
    aggravated: boolean,
    source: MinionId | null,
    opts: { fromRetainer?: boolean; fromWeapon?: boolean } = {},
  ): void {
    const victim = findMinion(this.state, minion);
    if (!victim) return;
    // "Immune … even if non-preventable or outside combat" [LSJ 20010627]
    // (Carolina Vález, Mictlantecuhtli): the one helper the combat
    // chokepoint asks.
    if (immuneToDamage(this.state, victim, source, opts)) {
      this.emit({ type: "DamageImmune", minion, amount, source });
      return;
    }
    this.emit({ type: "DamageInflicted", minion, amount, source, aggravated });
    this.applyResolvedDamage({ minion, amount, source, aggravated });
  }

  setCombatStrength(play: CardPlayFrame, value: number): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.strengthOverride[side] = value;
    if (play.minion) {
      this.emit({ type: "StrengthSet", minion: play.minion, value });
    }
  }

  addCombatStrength(play: CardPlayFrame, amount: number): void {
    this.addCombatStrengthTo(play.minion, amount);
  }

  /** "Damage from this vampire's hand strikes is aggravated this round"
   *  (Claws of the Dead, Wolf Claws). */
  setHandStrikesAggravated(play: CardPlayFrame): void {
    this.setHandStrikesAggravatedFor(play.minion);
  }

  /**
   * "For the remainder of this COMBAT, this vampire's hand damage is
   * aggravated" (Bone Spur superior) — the combat-long flag, which the
   * round boundary does not clear. docs/aggravated-damage-design.md §2
   */
  setHandStrikesAggravatedForCombat(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    // Provenance for Tranquility Shield (Devil-Channel: Hands).
    const flags = play.isFrenzy
      ? (cf.frenzyHandsAggravated ??= { acting: false, opposing: false })
      : (cf.handStrikesAggravatedCombat ??= { acting: false, opposing: false });
    flags[this.sideOf(cf, play.minion)] = true;
  }

  /**
   * "This vampire treats all aggravated damage from the opposing minion's
   * STRIKE as normal damage" (Adaptability basic) — marked on the ITEMS
   * rather than on the minion, because the scope is one strike. The items
   * from that strike are the ones pending against this minion whose source
   * is the opponent; `aggravated` is deliberately left alone, so a
   * non-aggravated-only prevention still cannot touch them
   * [LSJ 20040812-2]. docs/aggravated-damage-design.md §3
   */
  treatOpposingStrikeAggravatedAsNormal(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    if (!play.minion) return;
    const side = this.sideOf(cf, play.minion);
    const foe = side === "acting" ? cf.opposing : cf.acting;
    for (const pd of cf.pendingDamage) {
      if (pd.minion === play.minion && pd.source === foe && pd.aggravated) {
        pd.treatAsNormal = true;
      }
    }
  }

  /**
   * "Prevent all AGGRAVATED damage from the opposing minion's strike"
   * (Adaptability superior) — `preventAll` narrowed to the aggravated
   * items, so normal damage from the same strike still lands. Every item is
   * swept, not just the first: a gun's ammo can put a normal packet and an
   * aggravated one on the same victim.
   */
  preventAllAggravatedFrom(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    if (!play.minion) return;
    const side = this.sideOf(cf, play.minion);
    const foe = side === "acting" ? cf.opposing : cf.acting;
    for (const pd of [...cf.pendingDamage]) {
      if (pd.minion !== play.minion || pd.source !== foe || !pd.aggravated) continue;
      this.lowerDamage(cf, pd, pd.amount, this.playRequires(play));
    }
    cf.pendingDamage = cf.pendingDamage.filter((pd) => pd.amount > 0);
  }

  /** The same, keyed on the MINION rather than a card play — an ability of
   *  a card in play has no `CardPlayFrame` (Crossbreaker). The
   *  `addRoundStrengthTo` shape (docs/crypt-wave-3.md §3). */
  setHandStrikesAggravatedFor(minion: MinionId | null): void {
    const cf = this.requireCombat();
    cf.handStrikesAggravated[this.sideOf(cf, minion)] = true;
  }

  /** "After combat ends, <do X>" — queue a rider on the current combat
   *  (docs/after-combat-ends-design.md §2). */
  addAfterCombatRider(rider: AfterCombatRider): void {
    this.requireCombat().afterCombatEnds.push(rider);
  }

  /**
   * "Put this card on this vampire" / "…on the opposing vampire" from a
   * combat card that is NOT a strike (Wall of Filth, Disarm).
   *
   * Total in the bearer: End of Round runs even after a combatant has
   * left the ready region (p. 32), which is precisely when Disarm is
   * played, so the opposing minion may be gone by now.
   * docs/combat-attachments-design.md §2
   */
  attachInCombat(
    play: CardPlayFrame,
    to: "self" | "opposing" | "anyInCombat" | "gunOnSelf",
    statics: PermanentStatics,
    tags: string[],
    extra?: { counters?: number; bearerId?: MinionId },
  ): MinionId | null {
    const cf = this.requireCombat();
    // "Put this card on A NOSFERATU IN COMBAT" names its own bearer, and
    // the player may have no minion in the fight at all — which is the
    // whole point of the clause, so `play.minion` cannot be the anchor.
    const bearerId =
      to === "anyInCombat"
        ? extra?.bearerId
        : !play.minion
          ? null
          : to === "self" || to === "gunOnSelf"
            ? play.minion
            : this.sideOf(cf, play.minion) === "acting"
              ? cf.opposing
              : cf.acting;
    if (!bearerId) return null;
    const bearer = findMinion(this.state, bearerId);
    if (!bearer) return null;
    this.putPermanentInPlay({
      card: play.card,
      seat: bearer.controller,
      attachTo: bearer.id,
      statics,
      tags: [play.card.name, ...tags],
      // p. 16: a card put on another Methuselah's minion still answers to
      // the player who played it.
      controller: play.seat,
    });
    // "Put this card AND 1 BLOOD on this Assamite": the blood MOVES off
    // the bearer, so it is a burn plus counters, not counters from air —
    // the fuzz proves pool/blood conservation by replaying the log.
    if (extra?.counters) {
      const move = Math.min(extra.counters, bearer.blood);
      if (move > 0) {
        this.emit({ type: "BloodBurned", minion: bearer.id, amount: move });
        this.addCounters(play.card.id, move);
      }
    }
    return bearer.id;
  }

  /**
   * "…and send them to torpor" (Disarm) — the same reading
   * `strikeIncapacitate` takes: an ally has no torpor to go to (p. 22),
   * so it is burned; a vampire already in torpor is left alone.
   */
  sendToTorpor(minionId: MinionId, by: MinionId | null = null): void {
    const m = findMinion(this.state, minionId);
    if (!m) return;
    if (m.kind === "ally") {
      this.burnMinion(minionId);
      this.notifyCombatLeave(minionId, by);
      return;
    }
    this.vampireToTorpor(minionId, by);
  }

  /**
   * A vampire goes to torpor — THE one place, so a Minor Boon can stop it at
   * every door: damage it cannot mend, aggravated damage, a strike or a card
   * that sends it. It used to be written out at three sites.
   *
   * When some Methuselah could play into the `torpor` window the vampire is
   * only marked as GOING (`TorporPending`), which takes it out of the ready
   * region — its combat ends — and it arrives when that window closes, with
   * the hooks an arrival fires. Otherwise this is exactly what the three
   * sites did. docs/boons-design.md §4
   */
  private vampireToTorpor(id: MinionId, by: MinionId | null = null): void {
    const m = findMinion(this.state, id);
    // A vampire whose torpor waits for its combat's end (Undead
    // Persistence) is not sent again — which is also why a second Undead
    // Persistence is not playable [LSJ 20030214].
    if (!m || m.inTorpor || m.torporPending || m.torporDeferred) return;
    // Marked as GOING when anyone can answer it: a Minor Boon after the
    // combat, or a card in the combat's own going-to-torpor step.
    if (this.torporWindowWanted(m) || this.goingToTorporWanted(m)) {
      this.emit({
        type: "TorporPending",
        minion: id,
        other: this.combatOpponentOf(id),
        otherSeat: this.combatLeft(id)?.opponentSeat ?? null,
        by,
        rushBy: this.combatFrame()?.rushBy ?? null,
      });
      return;
    }
    this.notifyLeaveReady(id, "torpor");
    this.emit({ type: "WentToTorpor", minion: id });
    this.stakeArrives(id);
    this.notifyCombatLeave(id, by);
  }

  /**
   * "If more than 1 damage is inflicted on an opposing vampire by this
   * weapon in a given combat, that vampire is sent to torpor" (Wooden
   * Stake) — once all the damage of the strike resolution is handled
   * (p. 31). A vampire the damage itself wounded is on the way already;
   * the Stake still follows. docs/brujah-antitribu-design.md §10.4
   */
  private sendStakedToTorpor(cf: CombatFrame): boolean {
    const victims = cf.stakeVictims ?? [];
    if (victims.length === 0) return false;
    cf.stakeVictims = [];
    for (const v of victims) {
      const m = findMinion(this.state, v.minion);
      if (!m) continue; // burned by the rest of the damage
      if (v.card === undefined) {
        // Kraken's Kiss: nothing follows the minion there.
        this.sendToTorpor(m.id, v.by);
        continue;
      }
      m.stakedBy = v.card;
      this.vampireToTorpor(m.id, v.by);
      // Wounded by the same damage, and in torpor before this ran.
      this.stakeArrives(m.id);
    }
    return true;
  }

  /**
   * "In that case, this card is transferred to that vampire, and he or she
   * doesn't unlock as normal … as long as he or she remains in torpor" —
   * when the vampire ARRIVES (owner, 2026-12-22). The unlock clause holds
   * even if the Stake is gone, and a vampire that can't have equipment
   * burns it [LSJ 19980831].
   */
  private stakeArrives(id: MinionId): void {
    const m = findMinion(this.state, id);
    if (!m?.inTorpor || m.stakedBy === undefined) return;
    const card = m.stakedBy;
    delete m.stakedBy;
    m.noUnlockWhileInTorpor = true;
    const holder = this.state.seats
      .flatMap((s) => s.minions)
      .find((x) => x.attached.some((p) => p.card.id === card));
    if (!holder || holder.id === m.id) return;
    if (cannotBeEquipped(m, "equipment")) this.burnPermanent(card);
    else this.emit({ type: "EquipmentMoved", cardId: card, from: holder.id, to: m.id });
  }

  /**
   * Could any Methuselah play into the `torpor` window for `m`? Asked with
   * `m` provisionally marked, because "is going into torpor" is the
   * question the card itself asks, and unmarked again before returning:
   * the window is pushed only when somebody can answer it (the OustFrame
   * deviation), so an ordinary torpor asks nobody anything.
   */
  private torporWindowWanted(m: MinionState): boolean {
    m.torporPending = { other: null };
    try {
      return this.state.seats.some(
        (s) => !s.ousted && this.handlerOptions(s.id, "torpor").length > 0,
      );
    } finally {
      delete m.torporPending;
    }
  }

  /** Could any seat play into this combat's going-to-torpor step for `m`
   *  (Amaranth, Undead Persistence)? Asked with `m` provisionally marked,
   *  as `torporWindowWanted` does. Only for a combatant of the live combat.
   *  docs/commons-design.md §4.1 */
  private goingToTorporWanted(m: MinionState): boolean {
    const cf = this.combatFrame();
    if (!cf || (cf.acting !== m.id && cf.opposing !== m.id)) return false;
    m.torporPending = { other: null };
    try {
      return this.state.seats.some(
        (s) => !s.ousted && this.handlerOptions(s.id, "combat.goingToTorpor").length > 0,
      );
    } finally {
      delete m.torporPending;
    }
  }

  /**
   * Open the going-to-torpor step for any combatant newly GOING, or say
   * there is nothing to open. Like `openBeforeResolution`, it opens only
   * when some seat can play into it, and each vampire is asked about once
   * per combat. The step the combat was in is kept and restored when the
   * step closes. docs/commons-design.md §4.1
   */
  private openGoingToTorpor(cf: CombatFrame): boolean {
    const asked = cf.torporAsked ?? [];
    const going = [cf.acting, cf.opposing].filter(
      (id) => findMinion(this.state, id)?.torporPending && !asked.includes(id),
    );
    if (going.length === 0) return false;
    cf.torporAsked = [...asked, ...going];
    const order = sequencingOrder(this.state, cf.actingSeat, []).filter(
      (s) => this.handlerOptions(s, "combat.goingToTorpor").length > 0,
    );
    if (order.length === 0) return false;
    cf.torporReturn = { step: cf.step, order: cf.cycle.order };
    cf.step = "goingToTorpor";
    cf.cycle = newCycle(order);
    return true;
  }

  /**
   * "Instead, this vampire gets an optional press, will not go to torpor
   * until combat ends but is still considered wounded" (Undead
   * Persistence). The vampire is ready again, so it fights on; the press
   * is this round's [TOM 19960521]; its torpor is taken at the combat's one
   * `CombatEnded` site. docs/commons-design.md §4.1
   */
  deferTorpor(minionId: MinionId): void {
    const cf = this.combatFrame();
    const m = findMinion(this.state, minionId);
    if (!cf || !m?.torporPending) return;
    if (cf.acting !== m.id && cf.opposing !== m.id) return;
    const stake = m.stakedBy;
    this.emit({ type: "TorporPrevented", minion: m.id });
    m.torporDeferred = true;
    // The trip is late, not off: the Stake moves when combat ends.
    if (stake !== undefined) m.stakedBy = stake;
    (cf.persisting ??= []).push(m.id);
    cf.presses[this.sideOf(cf, m.id)] += 1;
    this.emit({ type: "PressGranted", minion: m.id });
  }

  /**
   * "Combat ends" (Rötschreck): no strike resolves, no damage is
   * prevented, and nothing more can be played into the round
   * [LSJ 19990217]. End of Round still occurs (p. 32), as for every
   * combat that ends early; the torpor follows at the `CombatEnded` site.
   * docs/commons-design.md §4.1
   */
  endCombatByRotschreck(victim: MinionId): void {
    const cf = this.combatFrame();
    if (!cf || (cf.acting !== victim && cf.opposing !== victim)) return;
    cf.strikes = { acting: null, opposing: null };
    cf.pendingDamage = [];
    delete cf.strikeBatch;
    cf.pendingSecondStrike = null;
    cf.additionalStrikes = { acting: 0, opposing: 0 };
    cf.rotschreck = victim;
    this.endCombatFromOutside();
  }

  /** Push the `torpor` window once no combat is underway, for whoever is
   *  still going — or, if nobody can play into it any more, send them. */
  private openTorporWindow(): boolean {
    if (this.combatFrame()) return false;
    if (this.state.frames.some((f) => f.kind === "torpor")) return false;
    if (!this.state.seats.some((s) => s.minions.some((m) => m.torporPending))) return false;
    const order = sequencingOrder(this.state, this.turnSeat(), []).filter(
      (s) => this.handlerOptions(s, "torpor").length > 0,
    );
    if (order.length > 0) {
      this.state.frames.push({ kind: "torpor", cycle: newCycle(order) });
    } else {
      this.sendPendingToTorpor();
    }
    return true;
  }

  /**
   * "…to prevent that vampire from going to torpor" (Minor Boon). The
   * vampire never left the ready region, so a question its combat's end
   * could not answer yet is answered now (Bravo, owner ruling 2026-10-23).
   * docs/archetypes-design.md §7.5
   */
  preventTorpor(minionId: MinionId): void {
    const m = findMinion(this.state, minionId);
    const pending = m?.torporPending;
    if (!m || !pending) return;
    this.emit({ type: "TorporPrevented", minion: m.id });
    const info = { minion: m.id, rushBy: pending.rushBy ?? null };
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onTorporPrevented?.(entry, owner, info, this);
    }
  }

  /** The window has closed: every vampire nobody kept out arrives, firing
   *  what an arrival fires — the leave-ready hooks (Guardian Angel) before
   *  it, the combat-leave hooks (Dead Pool) after, against the opponent it
   *  left when it went. */
  private sendPendingToTorpor(): void {
    for (const m of this.state.seats.flatMap((s) => s.minions)) {
      const pending = m.torporPending;
      if (!pending || !findMinion(this.state, m.id)) continue;
      this.notifyLeaveReady(m.id, "torpor");
      // A hook can have burned it in between.
      if (!findMinion(this.state, m.id)) continue;
      this.emit({ type: "WentToTorpor", minion: m.id });
      this.stakeArrives(m.id);
      if (pending.other !== null) this.fireCombatLeave(m.id, pending.other, pending.by ?? null);
    }
  }

  /** "…or when this minion's controller has less than 6 pool" (Lesser
   *  Boon). One burn per call; `settle` loops. */
  private burnLapsedBoons(): boolean {
    for (const s of this.state.seats) {
      for (const m of s.minions) {
        for (const p of m.attached) {
          // "Burn this card if the minion is no longer Red List" (Trumped-Up
          // Charges).
          if (p.statics.burnWhenBearerNotRedList && !isRedList(m)) {
            this.burnPermanent(p.card.id);
            return true;
          }
          const below = p.statics.burnWhenBearerControllerPoolBelow;
          if (below === undefined) continue;
          if (getSeat(this.state, m.controller).pool >= below) continue;
          this.burnPermanent(p.card.id);
          return true;
        }
      }
    }
    return false;
  }

  /**
   * "Put this card in play and move up to N blood from the opposing
   * vampire to this card" (Morbidity). The store is the entry's own
   * counters — blood in, blood out — which is the Wasserschloss Anif
   * precedent and needs no new state.
   * docs/combat-attachments-design.md §6
   */
  storeCombatBlood(play: CardPlayFrame, amount: number): void {
    const cf = this.requireCombat();
    if (!play.minion) return;
    const foeId = this.sideOf(cf, play.minion) === "acting" ? cf.opposing : cf.acting;
    const foe = findMinion(this.state, foeId);
    const moved = foe ? Math.min(amount, foe.blood) : 0;
    this.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: [play.card.name],
      counters: moved,
    });
    if (moved > 0 && foe) {
      this.emit({ type: "BloodBurned", minion: foe.id, amount: moved });
    }
    // The return is queued now, while both the card and its victim are
    // known; the victim is re-read at flush, since it can be burned in
    // between (§6).
    this.addAfterCombatRider({
      kind: "returnStoredBlood",
      cardId: play.card.id,
      to: foeId,
    });
  }

  /** "Prevent all damage from the opposing minion's strikes this round"
   *  (Rolling with the Punches superior) — set on the side OPPOSITE the
   *  player, whose strikes are being blunted (§4). */
  preventAllFromOpponentThisRound(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const other = this.sideOf(cf, play.minion) === "acting" ? "opposing" : "acting";
    const source = other === "acting" ? cf.acting : cf.opposing;
    cf.preventAllFrom[other] = true;
    const requires = this.playRequires(play);
    (cf.preventAllFromBy ??= {})[other] = requires;
    // The card is played in the damage-resolution window, so their strike
    // has ALREADY been pushed. "All damage from their strikes this round"
    // includes the item on the table, not only anything still to come.
    for (let i = cf.pendingDamage.length - 1; i >= 0; i--) {
      const pd = cf.pendingDamage[i]!;
      if (pd.source !== source) continue;
      this.lowerDamage(cf, pd, pd.amount, requires);
      cf.pendingDamage.splice(i, 1);
    }
  }

  /** "For the remainder of combat, all damaging strikes that require
   *  <discipline> made by this vampire inflict +N damage" (Increased
   *  Strength). One entry per play, so two plays stack.
   *  docs/commons-design.md §3.1 */
  addDisciplineStrikeBonus(play: CardPlayFrame, discipline: string, amount: number): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.disciplineStrikeBonus ??= { acting: [], opposing: [] };
    cf.disciplineStrikeBonus[side].push({ discipline, amount });
  }

  /** "Each round of this combat, this vampire may burn N blood to prevent
   *  all damage from the opposing minion's initial strike for that round"
   *  (Superior Mettle superior). The current round counts (owner ruling
   *  2026-12-01, docs/commons-design.md §3.2). */
  grantInitialStrikeBuy(play: CardPlayFrame, cost: number): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.initialStrikeBuy ??= {
      cost: { acting: 0, opposing: 0 },
      usedRound: { acting: 0, opposing: 0 },
    };
    cf.initialStrikeBuy.cost[side] = cost;
    (cf.initialStrikeBuy.by ??= {})[side] = this.playRequires(play);
  }

  /** The Superior Mettle buy, offered to the victim's seat against the
   *  head damage item when it is the OPPOSING minion's initial strike,
   *  the buy is unused this round, and the vampire can burn the blood. */
  private initialStrikeBuyOption(
    cf: CombatFrame,
    side: "acting" | "opposing",
    pd: PendingDamage,
  ): LegalOption[] {
    const buy = cf.initialStrikeBuy;
    if (!buy || buy.cost[side] <= 0 || buy.usedRound[side] === cf.round) return [];
    if (!pd.fromInitialStrike) return [];
    const opponent = side === "acting" ? cf.opposing : cf.acting;
    if (pd.source !== opponent) return [];
    const victim = findMinion(this.state, pd.minion);
    if (!victim || victim.kind !== "vampire" || victim.blood < buy.cost[side]) return [];
    return [
      {
        id: "prevent:initialStrike",
        kind: "initialStrikeBuy" as const,
        label: `Burn ${buy.cost[side]} blood: prevent all damage from the opposing initial strike`,
        cost: buy.cost[side],
      },
    ];
  }

  /**
   * "If the opposing minion has Celerity [cel], he or she can burn 1 blood
   * to prevent all damage from this strike" (Stunt Cycle), offered to the
   * struck minion's seat against an item the strike stamped. Any minion
   * with Celerity (owner, 2026-12-06): a vampire's own Disciplines, or an
   * ally's "as a vampire" levels (p. 11), whose blood is its life. Not a
   * card cost, so no cost reducer touches it [ANK 20210226].
   * docs/brujah-antitribu-design.md §7.3
   */
  private strikeEscapeOption(pd: PendingDamage): LegalOption[] {
    const cost = pd.escapeBlood ?? 0;
    if (cost <= 0) return [];
    const victim = findMinion(this.state, pd.minion);
    if (!victim || victim.blood < cost) return [];
    const celerity =
      disciplinesOf(victim)["cel"] !== undefined ||
      (victim.kind === "ally" && victim.playsAsVampire?.["cel"] !== undefined);
    if (!celerity) return [];
    return [
      {
        id: "prevent:escape",
        kind: "strikeEscape" as const,
        label: `Burn ${cost} ${victim.kind === "ally" ? "life" : "blood"}: prevent all damage from this strike`,
        cost,
      },
    ];
  }

  /** "The opposing vampire's strikes with weapons inflict no damage this
   *  round" (Blood Fury, Blood Rage, Soul Burn) — a rider on the strike the
   *  card has just chosen, applied only as that strike RESOLVES
   *  (`applyWeaponNullification`). docs/discipline-filtered-design.md §4 */
  nullifyOpposingWeaponDamage(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const strike = cf.strikes[this.sideOf(cf, play.minion)];
    if (!strike) throw new Error(`${play.card.name}: no strike to carry the weapon clause`);
    strike.nullifiesWeapons = true;
  }

  /**
   * That rider, as the strike resolves [ANK 20170519]: not if it is dodged
   * [LSJ 20040928], and too late for a weapon that struck first
   * [LSJ 20040928]. The side OPPOSITE the striker is marked, and only a
   * VAMPIRE, as the card says: an ally's weapon still does its damage.
   */
  private applyWeaponNullification(
    cf: CombatFrame,
    from: "acting" | "opposing",
    strike: Strike,
  ): void {
    if (!strike.nullifiesWeapons) return;
    if (cf.range === "long" && !strike.ranged) return;
    const other = from === "acting" ? "opposing" : "acting";
    if (!findMinion(this.state, cf[from])) return;
    if (findMinion(this.state, cf[other])?.kind !== "vampire") return;
    if (this.strikeDodged(cf, from, strike)) return;
    cf.weaponDamageNullified[other] = true;
  }

  /** "This combat, combat cards cost the OPPOSING vampire +1 blood"
   *  (Terror Frenzy superior) — the payer is resolved here, at play time,
   *  to whichever combatant is not the player. docs/play-cost-design.md */
  addCombatCostModOnOpponent(play: CardPlayFrame, mod: PlayCostMod): void {
    const cf = this.requireCombat();
    const other = this.sideOf(cf, play.minion) === "acting" ? cf.opposing : cf.acting;
    const applied: PlayCostMod = { ...mod, minionId: other };
    // Provenance for "cancel the effects of frenzy cards already used on
    // this vampire" (Tranquility Shield) — §6.
    if (play.isFrenzy) applied.fromFrenzy = true;
    cf.playCostMods.push(applied);
  }

  /** "This combat, the opposing minion cannot maneuver to close range,
   *  press to continue combat or use equipment" (Terror Frenzy) — applied
   *  to the side opposite the player. A direction bars that direction
   *  only; `true` bars the move outright. docs/commons-design.md §2 */
  restrictCombatOpponent(
    play: CardPlayFrame,
    r: {
      maneuver: boolean | "toClose" | "toLong";
      press: boolean | "toContinue" | "toEnd";
      equipment: boolean;
      strikeCards?: boolean;
    },
  ): void {
    const cf = this.requireCombat();
    const opp = this.sideOf(cf, play.minion) === "acting" ? "opposing" : "acting";
    if (r.maneuver === true) cf.restrict[opp].maneuver = true;
    else if (r.maneuver === "toClose") cf.restrict[opp].noManeuverToClose = true;
    else if (r.maneuver === "toLong") cf.restrict[opp].noManeuverToLong = true;
    if (r.press === true) cf.restrict[opp].press = true;
    else if (r.press === "toContinue") cf.restrict[opp].noPressToContinue = true;
    else if (r.press === "toEnd") cf.restrict[opp].noPressToEnd = true;
    if (r.equipment) cf.restrict[opp].equipment = true;
    if (r.strikeCards) cf.restrict[opp].strikeCards = true;
    // Provenance for Tranquility Shield's cancel clause — §6.
    if (play.isFrenzy && (r.maneuver || r.press || r.equipment)) {
      cf.frenzyRestrict[opp] = true;
    }
  }

  /** Grant a "1 optional press this combat" credit (Form of the Wolf) —
   *  persists across rounds until spent, unlike a per-round grantPress. */
  grantCombatPress(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.pressesCombat[side] += 1;
  }

  /** Same credit, granted by a card in play rather than a card play
   *  (Mob Connections). */
  grantCombatPressTo(side: "acting" | "opposing"): void {
    this.requireCombat().pressesCombat[side] += 1;
  }

  /** "That minion's initial strike this round gets FIRST STRIKE"
   *  (Haymaker). docs/first-strike-design.md §1 */
  grantFirstStrike(side: "acting" | "opposing"): void {
    const cf = this.requireCombat();
    cf.firstStrikeRound ??= { acting: false, opposing: false };
    cf.firstStrikeRound[side] = true;
  }

  /** "This vampire gets first strike this round" (Shadow Feint). */
  grantFirstStrikeThisRound(play: CardPlayFrame): void {
    this.grantFirstStrike(this.sideOf(this.requireCombat(), play.minion));
  }

  /** "If another round occurs, this minion gets first strike on their
   *  initial strike that round" (Forearm Block). */
  grantFirstStrikeNextRound(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    cf.firstStrikeNextRound ??= { acting: false, opposing: false };
    cf.firstStrikeNextRound[this.sideOf(cf, play.minion)] = true;
  }

  /** "Prevent N damage from the opposing minion's next hand strike this
   *  round" (Forearm Block). */
  armHandStrikePrevention(play: CardPlayFrame, amount: number): void {
    const cf = this.requireCombat();
    cf.preventHandStrike ??= { acting: 0, opposing: 0 };
    cf.preventHandStrike[this.sideOf(cf, play.minion)] = amount;
  }

  /** "This minion's initial strike this round will be strike: hand strike
   *  at +N damage" (Haymaker). */
  forceHandStrike(play: CardPlayFrame, bonus: number): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.forcedHandStrike ??= { acting: null, opposing: null };
    cf.forcedHandStrike[side] = bonus;
    // "…and the OPPOSING minion's initial strike this round gets first
    // strike." One op, because the two halves are one sentence and a
    // caller that set only one of them would be a card played wrong.
    this.grantFirstStrike(side === "acting" ? "opposing" : "acting");
  }

  /** "If either minion inflicts more damage than the other this round,
   *  that minion gets an optional press this round" (Haymaker). */
  armBiggerHitterPress(): void {
    this.requireCombat().pressToBiggerHitter = true;
  }

  /**
   * The three grants a card IN PLAY can hand its bearer mid-combat
   * (Monstrous Form superior). The card-play ops beside them
   * (`addRoundStrength`, `grantManeuverCredit`) all take a
   * `CardPlayFrame`, which an in-play ability does not have — so these
   * take the minion and resolve the side themselves.
   * docs/combat-attachments-design.md §7
   */
  addRoundStrengthTo(minion: MinionId, amount: number): void {
    const cf = this.requireCombat();
    cf.strengthBonusRound[this.sideOf(cf, minion)] += amount;
  }

  /** "+N strength THAT COMBAT" (Kasim Bayar) — the combat-long sibling of
   *  `addRoundStrengthTo`. `addCombatStrength` delegates here so there is
   *  one implementation (docs/crypt-wave-3.md §3). */
  addCombatStrengthTo(minion: MinionId | null, amount: number): void {
    const cf = this.requireCombat();
    cf.strengthBonus[this.sideOf(cf, minion)] += amount;
  }

  banDisciplineCardsThisCombat(minion: MinionId, disciplines: string[]): void {
    const cf = this.requireCombat();
    (cf.disciplineBans ??= []).push({ minion, disciplines });
  }

  /** Is `minion` barred from using `cardName` in the live combat? The one
   *  reader of `disciplineBans`, asked by both option gatherers.
   *  docs/equip-unlocks-design.md §4 */
  private bannedInCombat(minion: MinionId | null, cardName: string): boolean {
    if (minion === null) return false;
    const bans = this.combatFrame()?.disciplineBans ?? [];
    return bans.some(
      (b) => b.minion === minion && cardRequiresDiscipline(this.registry, cardName, b.disciplines),
    );
  }

  grantManeuverCreditTo(minion: MinionId): void {
    const cf = this.requireCombat();
    cf.maneuverCredits[this.sideOf(cf, minion)] += 1;
  }

  grantRoundManeuverTo(minion: MinionId): void {
    const cf = this.requireCombat();
    (cf.roundManeuvers ??= { acting: 0, opposing: 0 })[this.sideOf(cf, minion)] += 1;
  }

  grantCombatPressToMinion(minion: MinionId): void {
    const cf = this.requireCombat();
    cf.pressesCombat[this.sideOf(cf, minion)] += 1;
  }

  /** Grant a "1 optional maneuver" credit (Aid from Bats), spendable in a
   *  later range step this combat. */
  /** "This round, this vampire gets +1 strength" (Obedient Flesh) — reset
   *  when the next round begins, unlike addCombatStrength. */
  addRoundStrength(play: CardPlayFrame, amount: number): void {
    const cf = this.requireCombat();
    cf.strengthBonusRound[this.sideOf(cf, play.minion)] += amount;
  }

  /** "This combat, this vampire can prevent N damage EACH ROUND" (Bear's
   *  Skin superior, Tranquility Shield) — a rate, not a pool: it is never
   *  reset, and the per-round SPEND is what the round boundary clears.
   *  docs/round-recurring-combat-design.md §2 */
  grantPreventEachRound(play: CardPlayFrame, amount: number): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.preventPerRound[side] += amount;
    cf.preventPerRoundBy ??= { acting: [], opposing: [] };
    for (let i = 0; i < amount; i++) cf.preventPerRoundBy[side].push(this.playRequires(play));
  }

  /** "This combat, <X> takes N damage each round" (Carrion Crows, Weather
   *  Control). Installed with the round it was played in as its baseline,
   *  then fired immediately: the card is played inside the very window it
   *  names, so waiting for the next round would skip one. §3, §8.1 */
  addRoundDamage(
    play: CardPlayFrame,
    r: Omit<CombatRoundDamageRider, "from" | "startRound">,
  ): void {
    const cf = this.requireCombat();
    const rider: CombatRoundDamageRider = {
      ...r,
      from: this.sideOf(cf, play.minion),
      startRound: cf.round,
    };
    // Provenance for Tranquility Shield (Drawing Out the Beast superior).
    if (play.isFrenzy) rider.fromFrenzy = true;
    cf.roundDamage.push(rider);
    // Fire now only if this round has ALREADY reached the rider's moment.
    // A combat card is played in the before-range window, so a
    // `beforeRange` rider would otherwise skip the round it was cast in
    // (Weather Control), while a `strikeResolution` one has its moment
    // still ahead of it and must wait (Carrion Crows) — firing it here
    // would give the round two hits instead of one.
    if (rider.when === "beforeRange") this.inflictRoundDamage(cf, rider);
  }

  /** "This combat, once a damage lands on this vampire in a round, any
   *  additional damage that round is automatically prevented" (Flesh of
   *  Marble). §5 */
  setAutoPreventAfterFirst(play: CardPlayFrame, aggravated: boolean): void {
    const cf = this.requireCombat();
    cf.autoPreventAfterFirst[this.sideOf(cf, play.minion)] = aggravated ? "all" : "nonAgg";
  }

  /** "This combat, frenzy cards cannot be used on this vampire; cancel
   *  the effects of frenzy cards that have already been used on this
   *  vampire this combat" (Tranquility Shield).
   *
   * The cancel is a removal of TAGGED effects, not a general undo: the
   * two ops that aim a frenzy card at the other combatant record that
   * they did, and this clears exactly those. §6
   */
  shieldFromFrenzy(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.frenzyImmune[side] = true;
    if (cf.frenzyRestrict[side]) {
      // No frenzy card bars strike cards, so that bar isn't one to cancel
      // (Thoughts Betrayed).
      const { strikeCards } = cf.restrict[side];
      cf.restrict[side] = { maneuver: false, press: false, equipment: false, ...(strikeCards ? { strikeCards } : {}) };
      cf.frenzyRestrict[side] = false;
    }
    const me = side === "acting" ? cf.acting : cf.opposing;
    cf.playCostMods = cf.playCostMods.filter((m) => !(m.fromFrenzy && m.minionId === me));
    // Drawing Out the Beast: the strength it gave this vampire, and the
    // press-step damage it aimed at them (a rider aimed at "opposing" from
    // the OTHER side is aimed here). docs/commons-design.md §2
    const gift = cf.frenzyStrength?.[side] ?? 0;
    if (gift !== 0) {
      cf.strengthBonus[side] -= gift;
      cf.frenzyStrength![side] = 0;
    }
    cf.roundDamage = cf.roundDamage.filter(
      (r) => !(r.fromFrenzy && r.targets === "opposing" && r.from !== side),
    );
    // Devil-Channel: Hands, a frenzy that this vampire played on itself: its
    // aggravated hand damage, and its press. The Shield is played before
    // range in the first round, so the press can't have been used.
    // docs/laibon-design.md §8, K3
    if (cf.frenzyHandsAggravated) cf.frenzyHandsAggravated[side] = false;
    if (cf.frenzyPresses) {
      cf.presses[side] -= cf.frenzyPresses[side];
      cf.frenzyPresses[side] = 0;
    }
    // Frenzy: its bars and its press are all effects of a card used on this
    // vampire. docs/anarchs-design.md §8.6
    if (cf.roundFrenzies) cf.roundFrenzies = cf.roundFrenzies.filter((f) => f.on !== side);
  }

  /** "In this round, that vampire cannot use equipment and cannot use
   *  presses to end combat. This round has a press, only usable to continue
   *  combat" (Frenzy), played by `seat`. docs/anarchs-design.md §8.6 */
  frenzyThisRound(minion: MinionId, seat: SeatId): void {
    const cf = this.requireCombat();
    (cf.roundFrenzies ??= []).push({ on: this.sideOf(cf, minion), seat });
  }

  /** "During the press step each round, draw one card" (Improvised Tactics
   *  [aus]), for the rest of the combat. docs/anarchs-design.md §8.6 */
  drawEachPressStep(play: CardPlayFrame): void {
    (this.requireCombat().pressStepDraws ??= []).push({
      seat: play.seat,
      name: play.card.name,
      cardId: play.card.id,
    });
  }

  /** "Once each round, this vampire may burn N blood to get one maneuver"
   *  (Improvised Tactics [pro]), for the rest of the combat, or "once this
   *  round" (Quick Meld [PRO]). Each play sells its own: a vampire can play
   *  Quick Meld twice in a round, or beside Improvised Tactics.
   *  docs/anarchs-design.md §8.6, docs/sabbat-clans-design.md §8 */
  sellManeuver(play: CardPlayFrame, blood: number, lasts: "round" | "combat"): void {
    const cf = this.requireCombat();
    const sold = { blood, name: play.card.name, ...(lasts === "round" ? { onlyRound: cf.round } : {}) };
    ((cf.paidManeuvers ??= {})[this.sideOf(cf, play.minion)] ??= []).push(sold);
  }

  /** The maneuver this side can buy now, or undefined. One that ends with
   *  the round goes first. */
  private maneuverForSale(cf: CombatFrame, side: "acting" | "opposing"): PaidManeuver | undefined {
    const m = findMinion(this.state, cf[side]);
    const blood = m?.blood ?? 0;
    const open = (cf.paidManeuvers?.[side] ?? []).filter(
      (s) => s.usedIn !== cf.round && (s.onlyRound ?? cf.round) === cf.round && blood >= s.blood,
    );
    // "Once each COMBAT, Juggler can burn 1 blood to get a maneuver": his own
    // card's, so it's read off him. It goes last, because a new round doesn't
    // give it back. docs/red-list-design.md §8
    const own = (m?.attached ?? []).flatMap((p): PaidManeuver[] => {
      const price = p.statics.maneuverForBloodPerCombat;
      const perCombat = `${p.card.id}:maneuver`;
      if (price === undefined || blood < price || cf.usedThisCombat.includes(perCombat)) return [];
      return [{ blood: price, name: p.card.name, perCombat }];
    });
    return open.find((s) => s.onlyRound !== undefined) ?? open[0] ?? own[0];
  }

  /** Combat-long strength from a FRENZY card, recorded so Tranquility
   *  Shield can take it back (Drawing Out the Beast). */
  addFrenzyStrengthTo(minion: MinionId, amount: number): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, minion);
    cf.strengthBonus[side] += amount;
    cf.frenzyStrength ??= { acting: 0, opposing: 0 };
    cf.frenzyStrength[side] += amount;
  }

  /** "…and can prevent 1 damage" (Obedient Flesh) — a credit spent in the
   *  damage-resolution step, not prevention applied now. */
  /**
   * "This vampire treats aggravated damage as normal damage for the
   * remainder of this round" (Skin of Night). Recorded on the minion, not
   * on the damage item: the item stays aggravated, so a card that prevents
   * only NON-aggravated damage still cannot touch it
   * [LSJ 20040812-2]. docs/armour-design.md §3
   */
  /** "Unlock this vampire AT THE END OF THE TURN" (Zephyr basic) — owed on the
   *  running turn frame and paid when it ends.
   *  docs/reading-the-outcome-design.md §4 */
  oweUnlockAtEndOfTurn(minion: MinionId): void {
    const tf = [...this.state.frames].reverse().find((f) => f.kind === "turn");
    if (tf?.kind === "turn") (tf.unlockAfterTurn ??= []).push(minion);
  }

  /**
   * "Remove the top card of that Methuselah's CRYPT from the game"
   * (Innocent Bystander). The crypt is face down, so the card is named in the
   * event for the log but nothing puts it on the table; "removed from the game"
   * has no zone by design (p. 16).
   * docs/reading-the-outcome-design.md §3
   */
  removeTopOfCryptFromGame(seatId: SeatId): void {
    const seat = getSeat(this.state, seatId);
    const top = seat.crypt[0];
    if (!top) return;
    this.emit({
      type: "CardRemovedFromGame",
      seat: seatId,
      cardId: top.id,
      name: top.name,
    });
    seat.crypt = seat.crypt.slice(1);
  }

  /** "This vampire's strikes may not be dodged this round" (Sanguinary
   *  Wind). docs/round-sequencing-design.md §3 */
  setStrikesUndodgeableRound(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    cf.strikesUndodgeableRound ??= { acting: false, opposing: false };
    cf.strikesUndodgeableRound[this.sideOf(cf, play.minion)] = true;
  }

  /** "Instead, the opposing minion chooses his or her strike first" (Rapid
   *  Thought superior) — for this round. §2 */
  swapStrikeOrder(): void {
    this.requireCombat().opposingChoosesFirst = true;
  }

  /** "…and if another round of combat starts, you get +N hand size for the
   *  remainder of combat" (Relentless Pursuit superior) — owed now, paid at
   *  the round boundary, because "if another round starts" is not knowable
   *  yet. §4 */
  oweHandSizeNextRound(seat: SeatId, amount: number): void {
    const cf = this.requireCombat();
    cf.handSizeOnNextRound = [...(cf.handSizeOnNextRound ?? []), { seat, amount }];
  }

  treatAggravatedAsNormal(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    if (!play.minion) return;
    cf.aggravatedAsNormalRound ??= [];
    if (!cf.aggravatedAsNormalRound.includes(play.minion)) {
      cf.aggravatedAsNormalRound.push(play.minion);
    }
  }

  /**
   * "…and this vampire can prevent N damage later THIS ROUND"
   * (`combatCredits.prevent`). The round pool, not the combat-long one —
   * the primitive's own spec always said "this round only" and the code
   * put it in the combat pool, so the credit outlived its sentence.
   *
   * `disciplines` is what the granting MODE required, kept per point so
   * `noPreventBy` can filter a credit. docs/armour-design.md §4
   */
  grantPreventCredit(play: CardPlayFrame, amount: number, disciplines: string[] = []): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.preventCreditsRound ??= { acting: [], opposing: [] };
    for (let i = 0; i < amount; i++) cf.preventCreditsRound[side].push([...disciplines]);
  }

  grantManeuverCredit(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    // A combat card's maneuver "must be used that round of combat" (p. 29).
    // One played at the press step is for the round that follows (Telepathic
    // Tracking), so it has to outlast the round boundary.
    if (cf.step === "beforeRange" && play.minion) this.grantRoundManeuverTo(play.minion);
    else cf.maneuverCredits[this.sideOf(cf, play.minion)] += 1;
  }

  grantCloseManeuver(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    cf.closeManeuvers[this.sideOf(cf, play.minion)] += 1;
  }

  preventDamage(play: CardPlayFrame, amount: number, opts?: { destroyMeleeWeapon?: boolean }): void {
    const cf = this.requireCombat();
    // A prevention is CHOSEN in one window and RESOLVES in another, and
    // the minion it protects can leave in between: an ALLY paying the
    // card's own blood cost pays it with the life that IS its blood
    // (p. 11), so a 1-life ally playing a 1-blood prevention burns itself
    // and takes its pending damage off the queue with it. Nothing left to
    // prevent is the card resolving with no effect, not an error.
    if (!play.minion || !findMinion(this.state, play.minion)) return;
    const pd = cf.pendingDamage[0];
    if (!pd) return;
    if (pd.minion !== play.minion) {
      throw new Error("only the minion taking damage may prevent it");
    }
    // "Prevent all damage" is compiled as `Number.MAX_SAFE_INTEGER`
    // (compile.ts, `preventAll`), and `lowerDamage` trims it to what is
    // pending, so the log never says more than there was.
    this.lowerDamage(cf, pd, amount, this.playRequires(play));
    if (pd.amount <= 0) {
      // Fully prevented — nothing left to mend.
      cf.pendingDamage.shift();
    }
    // "…and if any of the damage was from the OPPOSING MINION'S melee
    // weapon, that weapon is destroyed" (Armor of Vitality superior). The
    // damage this card answers is this item; the weapon must still be in
    // play and still on the minion who struck with it.
    if (opts?.destroyMeleeWeapon && pd.fromMeleeWeapon && pd.source !== null) {
      const weapon = pd.fromMeleeWeapon;
      const striker = findMinion(this.state, pd.source);
      if (striker?.attached.some((p) => p.card.id === weapon)) this.burnPermanent(weapon);
    }
  }

  /**
   * "Prevent N damage to a minion or retainer in combat" (Martyr's
   * Resilience, Touch of Valeren superior) — prevention aimed at a NAMED
   * victim, played by a vampire who is not in the combat at all.
   *
   * `preventDamage` above insists the preventer IS the victim, which is
   * right for an ordinary combat card and wrong for these; this one names
   * the victim instead and no-ops if that minion has nothing pending.
   * docs/outside-combat-design.md §3
   */
  preventDamageFor(minion: MinionId, amount: number, requires: readonly string[] = []): void {
    const cf = this.requireCombat();
    const idx = cf.pendingDamage.findIndex((p) => p.minion === minion);
    if (idx < 0) return;
    const pd = cf.pendingDamage[idx]!;
    this.lowerDamage(cf, pd, amount, requires);
    if (pd.amount <= 0) cf.pendingDamage.splice(idx, 1);
  }

  /** "End a combat involving another minion you control" (Saulot's
   *  Guiding Wisdom) — ended from OUTSIDE, by a minion not in it. */
  /**
   * "Cancel the block and combat" / "combat does not occur" — a combat
   * that never happened (docs/no-combat-design.md §1).
   *
   * Not `endCombatFromOutside`, which jumps to End of Round: that step
   * still runs for a combat that ENDED, and every "after combat" rider
   * hangs off it. Here there was no combat, so the frame is dropped and
   * the action is put back where the card says it belongs.
   */
  /** "…or if the combat is CANCELED" — the other half of Blood Brother
   *  Ambush's last sentence. docs/no-combat-design.md §3 */
  private burnOneFightAllies(cf: CombatFrame): void {
    // Nothing saves a striker whose strike burns him [LSJ 20001127-2]. Read
    // total: one burn can take the other minion with it.
    for (const id of burnedAtCombatEnd(this.state, cf)) {
      if (findMinion(this.state, id)) this.burnNow(id);
    }
  }

  cancelCombat(outcome: "continueAction" | "actionBlocked"): void {
    const idx = this.state.frames.findIndex((f) => f.kind === "combat");
    if (idx < 0) return;
    const cf = this.state.frames[idx];
    if (!cf || cf.kind !== "combat") return;
    this.burnOneFightAllies(cf);
    this.state.frames.splice(idx, 1);
    this.syncCombatEntries();
    this.emit({ type: "CombatCancelled", acting: cf.acting, opposing: cf.opposing });
    const af = this.action();
    if (!af) return;
    // A canceled combat didn't occur (Ghoul Escort: "INSTEAD OF entering
    // combat"), so the burn that its beginning noted isn't due (Kamiri).
    const due = af.burnAtEndOfAction?.lastIndexOf(cf.opposing) ?? -1;
    if (due >= 0) af.burnAtEndOfAction!.splice(due, 1);
    if (outcome === "continueAction") {
      // "The action continues as normal" (Clan Loyalty). The block is
      // cancelled, so the blocker is not locked for it either
      // [ANK 20180321] — it locked when the block succeeded, and that is
      // being undone. Back to state A: another minion may still try.
      const blocker = findMinion(this.state, cf.opposing);
      if (blocker?.locked) this.emit({ type: "MinionUnlocked", minion: blocker.id });
      af.blockedBy = null;
      af.step = "A";
      cycleRewind(af.cycle);
    } else {
      // "…unlock INSTEAD OF entering combat" (Ghoul Escort). The action
      // is still blocked and still fails; only the fight is skipped, and
      // "this does not unlock the blocker" is simply not doing anything
      // to them.
      af.step = "blocked";
      af.cycle = newCycle(af.cycle.order);
    }
  }

  /** "No vampires of that clan may block the acting vampire for the
   *  remainder of the turn" (Clan Loyalty). docs/no-combat-design.md §2 */
  barClanFromBlocking(acting: MinionId, clan: string): void {
    const tf = this.state.frames.find((f) => f.kind === "turn");
    if (tf?.kind !== "turn") return;
    (tf.clanBlockBars ??= []).push({ acting, clan });
  }

  /**
   * "Combat does not occur. PUT THIS CARD INTO PLAY … this card
   * represents an ally … this ally enters combat with the blocking
   * minion" (Blood Brother Ambush) — the first card that becomes a minion
   * in the middle of the combat it is cancelling.
   *
   * The card's own `allyEntry` answers what it is, exactly as a recruit
   * would; what differs is that nothing was recruited, so p. 22's
   * "cannot act the turn it is recruited" never applies.
   * docs/no-combat-design.md §3
   */
  putAllyFromCardInPlay(play: CardPlayFrame, mode: DisciplineLevel | null): MinionId | null {
    const handler = this.registry[play.card.name];
    const ally = handler?.allyEntry?.(mode ?? "basic");
    if (!ally) return null;
    this.emit({
      type: "AllyEnteredPlay",
      seat: play.seat,
      minion: play.card.id,
      cardId: play.card.id,
      name: play.card.name,
      life: ally.life,
      strength: ally.strength,
      bleed: ally.bleed,
      recruited: false,
      cost: 0,
      ...(ally.disciplines ? { disciplines: ally.disciplines } : {}),
    });
    this.emit({
      type: "PermanentEnteredPlay",
      seat: play.seat,
      cardId: play.card.id,
      name: play.card.name,
      attachedTo: play.card.id,
      statics: handler?.permanentStatics ?? {},
      tags: handler?.permanentTags ?? [],
    });
    return play.card.id;
  }

  /**
   * "…he may lock before range is determined in any combat that does not
   * involve him to inflict 1 unpreventable damage on each combatant"
   * (Alejandro Aguirre). Weather Control's path — pushed through the one
   * chokepoint, then drained because nobody can prevent it — except the
   * damage has a SOURCE: it is Alejandro's, so a card that makes "damage he
   * inflicts" aggravated applies to it [ANK 20210620]. He is on neither
   * side, so no "damage from the opposing minion" rule reads it.
   * docs/tremere-antitribu-design.md §8
   */
  damageCombatantsFromOutside(source: MinionId, amount: number): void {
    const cf = this.requireCombat();
    for (const id of [cf.acting, cf.opposing]) {
      if (!findMinion(this.state, id)) continue;
      this.pushPendingDamage(cf, {
        minion: id,
        amount,
        source,
        aggravated: false,
        unpreventable: true,
      });
    }
    this.drainAutoPrevented(cf);
  }

  endCombatFromOutside(): void {
    const cf = this.combatFrame();
    if (!cf) return;
    // The same landing a "strike: combat ends" uses: End of Round still
    // runs (p. 32), so this jumps to that step rather than popping.
    cf.endedPrematurely = true;
    cf.step = "endOfRound";
    cf.cycle = newCycle(this.combatOrder(cf));
  }

  /** "You gain the Edge" — one shared token (p. 28), so taking it is
   *  always taking it from whoever held it. */
  takeEdge(seat: SeatId): void {
    if (this.state.edge === seat) return;
    this.emit({ type: "EdgeTaken", seat });
  }

  /** "Burn the Edge to …" — p. 28: it returns uncontrolled to the centre. */
  burnEdge(seat: SeatId): void {
    if (this.state.edge !== seat) return;
    this.emit({ type: "EdgeBurned", seat });
  }

  /** "You cannot gain the Edge this action" (Leverage) — recorded on the
   *  ACTION frame, which is the scope the card names. */
  suppressEdgeGainThisAction(): void {
    const af = this.state.frames.find((f) => f.kind === "action");
    if (af?.kind === "action") af.edgeBurnedInsteadOfTaken = true;
  }

  grantPress(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    const side = this.sideOf(cf, play.minion);
    cf.presses[side] += 1;
    if (play.isFrenzy) (cf.frenzyPresses ??= { acting: 0, opposing: 0 })[side] += 1;
    if (play.minion) {
      this.emit({ type: "PressGranted", minion: play.minion });
    }
  }

  /**
   * "If the opposing minion's strike successfully inflicts any damage on
   * this minion this round, the opposing minion gets an optional press"
   * (Backstep) — a rider on the ROUND, paid out where the damage is
   * inflicted. Backstep gives the press to the player's OPPONENT, which
   * is the price of its maneuver; nothing else in the pool hands a credit
   * across the table, so the rider records the minion to be HIT rather
   * than the one to be paid, and the payer is whoever struck them.
   * docs/cancel-in-combat-design.md §4
   */
  grantPressToStrikerIfDamaged(play: CardPlayFrame): void {
    const cf = this.requireCombat();
    if (!play.minion) return;
    (cf.pressIfDamaged ??= []).push({ minion: play.minion, round: cf.round });
  }

  /** What a successful equip, employ, or recruit promises its actor. One
   *  helper for the action card itself and for an action that equips or
   *  employs a card from the hand (Jack of Both Sides). */
  private noteSuccessfulPlay(handler: CardHandler, acting: MinionId): void {
    // "Any minion who successfully performs an EQUIP action unlocks at the
    // end of the turn" (NRA PAC). Recorded here, where the equip has
    // actually succeeded — "does not affect equip actions performed prior
    // to its arrival in play" [LSJ 20061218] follows from reading the
    // table now rather than at end of turn.
    if (
      handler.isEquipment &&
      this.state.seats.some((s) => s.permanents.some((p) => p.statics.unlockAfterEquip))
    ) {
      const actor = findMinion(this.state, acting);
      if (actor) actor.unlocksAtEndOfTurn = true;
    }
    // "If the action to equip with the Baseball Bat / recruit Repo Man is
    // successful, unlock the acting minion at the end of the turn" — the
    // card's own copy of the NRA PAC promise, kept on the minion for the
    // same reason. Powder of Rigidity's comes due sooner, at the next
    // discard phase. docs/equip-unlocks-design.md §2
    // "If Enkidu successfully performs an action to employ a retainer, he
    // unlocks at the end of the turn" — the same promise, made by the
    // ACTOR's own static for the type of card that came in.
    // docs/hand-play-design.md §12.5 path 3a
    {
      const actor = findMinion(this.state, acting);
      const type: PlayCostCardType | null = handler.isRetainer
        ? "retainer"
        : handler.isAlly
          ? "ally"
          : handler.isEquipment
            ? "equipment"
            : null;
      if (
        actor &&
        type !== null &&
        actor.attached.some((p) => (p.statics.unlockAfterSuccessfulPlay ?? []).includes(type))
      ) {
        actor.unlocksAtEndOfTurn = true;
      }
    }
    if (handler.successUnlocksActor) {
      const actor = findMinion(this.state, acting);
      if (actor && handler.successUnlocksActor === "endOfTurn") actor.unlocksAtEndOfTurn = true;
      if (actor && handler.successUnlocksActor === "discardPhase") {
        actor.unlocksInDiscardPhase = true;
      }
    }
  }

  /** A successful equip/employ attaches the card; a successful recruit
   *  makes the ally a minion with its card text self-attached (p. 20,
   *  p. 22). Returns true if the card entered play (i.e. is not burned). */
  private enterPermanentFromAction(af: ActionFrame): boolean {
    if (!af.card) return false;
    const handler = this.handler(af.card.instance.name);
    // "If this action is successful, unlock the acting minion": the player's
    // to apply when the card is played by hand, so asked of that version.
    this.noteSuccessfulPlay(playedVersion(handler, af.card.params), af.acting);
    if (handler.becomesVampireOnSuccess) {
      // "Put this card in play. It becomes a 1-capacity vampire" — the
      // ally machinery with `kind: "vampire"`. Its own card rides as a
      // SELF-attached entry, which is what files the CARD in the ash heap
      // when the vampire is burned (p. 16); without it the card would
      // vanish. docs/token-vampire-design.md §2
      const actor = findMinion(this.state, af.acting);
      const token = handler.becomesVampireOnSuccess(af.card.mode, actor);
      if (token) {
        const card = af.card.instance;
        this.emit({
          type: "VampireTokenEnteredPlay",
          seat: af.actingSeat,
          minion: card.id,
          cardId: card.id,
          name: card.name,
          capacity: token.capacity,
          clan: token.clan,
          sect: token.sect,
          ...(token.disciplines ? { disciplines: token.disciplines } : {}),
          ...(token.cannotActThisTurn ? { cannotActThisTurn: true } : {}),
        });
        this.emit({
          type: "PermanentEnteredPlay",
          seat: af.actingSeat,
          cardId: card.id,
          name: card.name,
          attachedTo: card.id,
          statics: {},
          tags: ["vampire"],
        });
        this.notifyEnterPlay(card.id);
        return true;
      }
    }
    // Null means THIS MODE does not put the card in play, even though
    // another mode of the same card does — so fall through to the
    // remaining clauses, and failing those the card burns as normal.
    const inPlayEntry = handler.putsInPlayOnSuccess?.(af.card.mode, af.card.params) ?? null;
    if (inPlayEntry) {
      // "Put this card in play with N counters" (Under Siege) — a seat-level
      // permanent, not attached, not burned.
      const entry = inPlayEntry;
      const ev: Extract<GameEvent, { type: "PermanentEnteredPlay" }> = {
        type: "PermanentEnteredPlay",
        seat: af.actingSeat,
        cardId: af.card.instance.id,
        name: af.card.instance.name,
        attachedTo: null,
        statics: entry.statics ?? {},
        tags: entry.tags,
        // WHO put it there. "Choose a YOUNGER Gangrel" (Gather) is younger
        // than the acting vampire, and a seat-level card has no bearer to
        // ask — so the actor is recorded as the card arrives rather than
        // re-derived later, when the action frame is gone.
        linkedMinion: af.acting,
      };
      if (entry.counters !== undefined) ev.counters = entry.counters;
      if (entry.auras !== undefined) ev.auras = entry.auras;
      // "Choose a vampire and put this card in play" (Distant Friend): the
      // vampire chosen at announcement, written down as the card arrives.
      if (entry.chosenMinion !== undefined) ev.chosenMinion = entry.chosenMinion;
      // "Choose X minions and put this card in play" (Bloodlust).
      if (entry.chosenMinions !== undefined) ev.chosenMinions = entry.chosenMinions;
      this.emit(ev);
      // "Put this card in play, LOCKED" (Gather) — after the entry event,
      // which is the only order in which there is a card to lock.
      if (entry.locked === true) {
        this.emit({ type: "PermanentLocked", cardId: af.card.instance.id });
      }
      // `onEnterPlay` is documented as firing "from both entry paths", and
      // these two action paths were neither of them: a card that puts
      // ITSELF in play on a successful action arrived without its own
      // arrival hook ever running. The token-vampire path above fires it;
      // these were written beside it and did not. Gift of Proteus is the
      // first card to need it (docs/store-plays-design.md §5).
      this.notifyEnterPlay(af.card.instance.id);
      return true;
    }
    if (handler.attachOnSuccess) {
      // "Put this card on this vampire" — a static self-attach, not
      // equipment (Heart of the City, Preternatural Strength). "…on a
      // MINION YOU CONTROL" (Biothaumaturgic Experiment superior) chooses
      // its bearer at announcement, and it rides in the params.
      const entry = handler.attachOnSuccess(af.card.mode);
      if (!entry) return false;
      // `params.target` is the bearer ONLY when the card names its own
      // bearer. Otherwise it belongs to another clause of the same card —
      // Tier of Souls' `target` is the minion it steals blood FROM, and
      // reading it here put the card on the victim
      // (docs/action-attachments-design.md §9).
      const chosen = entry.bearerFromTarget ? af.card.params["target"] : undefined;
      // "…on a ready vampire controlled by another Methuselah" (Political
      // Struggle): one that stopped being it, or left play, leaves the card
      // nowhere to go, so it burns.
      if (entry.bearerStillOk) {
        const actor = findMinion(this.state, af.acting);
        const target = chosen ? findMinion(this.state, chosen) : null;
        if (!actor || !target || !entry.bearerStillOk(actor, target)) return false;
      }
      const bearer = chosen && findMinion(this.state, chosen) ? chosen : af.acting;
      // "…they become Anarch" (Go Anarch): before the card lands, so its
      // own "if this vampire changes sects, burn this card" waits for a
      // later change. docs/hand-play-design.md §13.12
      if (entry.becomesSect) this.changeSect(bearer, entry.becomesSect);
      this.emit({
        type: "PermanentEnteredPlay",
        seat: af.actingSeat,
        cardId: af.card.instance.id,
        name: af.card.instance.name,
        attachedTo: bearer,
        statics: entry.statics,
        tags: entry.tags,
        // "You still control this card" (p. 16). Recorded ALWAYS, not just
        // when the bearer belongs to somebody else: without it
        // `controllerOfEntry` infers the controller from the bearer, which
        // p. 16 says is wrong — and it is wrong the moment a card like
        // Phantasmagoria lands on another Methuselah's minion.
        controller: af.actingSeat,
      });
      // "Put this card on this vampire, LOCKED" (Rutor's Hand) — the
      // event already exists, so entry stays one shape.
      if (entry.locked) {
        this.emit({ type: "PermanentLocked", cardId: af.card.instance.id });
      }
      // "…to represent the unique Anarch title of Baron of Boston" (Fee
      // Stake) — the same `TitleGranted` the referendum path emits, with
      // the CITY, which is what `titleContestKey` keys a baron on (p. 39).
      if (entry.grantsTitle) {
        this.emit({
          type: "TitleGranted",
          minion: bearer,
          title: entry.grantsTitle,
          ...(entry.grantsTitleCity !== undefined ? { city: entry.grantsTitleCity } : {}),
          card: af.card.instance.id,
        });
      }
      // The same omission as `putsInPlayOnSuccess` above, for the same
      // reason: this path emits its own event instead of going through
      // `enterPermanent`, so nothing fired the arrival hook.
      this.notifyEnterPlay(af.card.instance.id);
      return true;
    }
    // "Put Charnas on a minion": the bearer was chosen at announcement and
    // rides in `params.target`. Re-checked here — a target that left play
    // during the action leaves the card nowhere to go, so it burns.
    // docs/first-blood-tremere-design.md §1
    let bearer = af.acting;
    if (handler.employOnTarget) {
      const t = af.card.params["target"];
      if (t !== undefined && t !== af.acting) {
        if (!findMinion(this.state, t)) return false;
        bearer = t;
      }
    }
    return this.enterPermanent({
      card: af.card.instance,
      handler,
      mode: af.card.mode,
      seat: af.actingSeat,
      bearer,
      cost: handler.poolCost ?? 0,
    });
  }

  /**
   * The last step of the equip / employ / recruit pipeline, keyed on
   * (card, mode, seat, bearer) rather than on an ActionFrame — so a card
   * that says "equip this vampire with a weapon from your hand" can reach
   * it with no action wrapped around it (docs/play-from-hand-design.md §3).
   *
   * `putsInPlayOnSuccess` and `attachOnSuccess` deliberately stay on the
   * action path: both are a card putting ITSELF in play on success, which
   * is not something another card can do to a card in hand.
   */
  private enterPermanent(args: {
    card: CardInstance;
    handler: CardHandler;
    mode: DisciplineLevel | null;
    seat: SeatId;
    bearer: MinionId;
    cost: number;
    /** The card's owner, when not `seat` (from another's ash heap). */
    owner?: SeatId;
    /** Counters it enters with, and statics the moving card adds
     *  (Grasp the Ghostly, hand play §12.10.4). */
    counters?: number;
    statics?: PermanentStatics;
  }): boolean {
    const { card, handler, mode, seat, bearer } = args;
    if (handler.isEquipment || handler.isRetainer) {
      // The mode chosen at announcement fixes which printed version
      // enters play (p. 22).
      const entry = handler.permanentEntry?.(mode) ?? {
        statics: handler.permanentStatics ?? {},
        tags: handler.permanentTags ?? [],
      };
      const ev: Extract<GameEvent, { type: "PermanentEnteredPlay" }> = {
        type: "PermanentEnteredPlay",
        seat,
        cardId: card.id,
        name: card.name,
        attachedTo: bearer,
        statics: args.statics ? { ...entry.statics, ...args.statics } : entry.statics,
        tags: entry.tags,
        ...(args.owner !== undefined ? { owner: args.owner } : {}),
        ...(args.counters !== undefined ? { counters: args.counters } : {}),
      };
      // "You still control this card" (p. 16) — a retainer employed onto
      // another Methuselah's minion (Charnas the Imp) answers to its
      // player, so the controller is written down rather than inferred
      // from the bearer.
      const host = findMinion(this.state, bearer);
      if (host && host.controller !== seat) ev.controller = seat;
      if (entry.life !== undefined) {
        ev.life = entry.life + startingLifeBonus(this.state, seat, entry.tags);
      }
      this.emit(ev);
      this.notifyEnterPlay(card.id);
      // "When a minion EQUIPS with the Helicopter, lock it." HERE, not in
      // `notifyEnterPlay`: this function IS the equip pipeline, which is
      // the line the rulings draw — equipped in any fashion, locked;
      // directly put into play, not (docs/vehicles-and-havens-design.md §2).
      if (entry.statics.locksOnEquip) {
        this.emit({ type: "PermanentLocked", cardId: card.id });
      }
      return true;
    }
    if (handler.isAlly && handler.allyEntry) {
      // The ally becomes a minion in the ready region with its life from
      // the blood bank, unable to act this turn (p. 22). Its own card
      // text rides along as a self-attached entry so statics/abilities
      // reuse the permanent machinery.
      const ally = handler.allyEntry(mode);
      this.emit({
        type: "AllyEnteredPlay",
        seat,
        minion: card.id,
        cardId: card.id,
        name: card.name,
        // "Zombies you recruit get +1 starting life" (Ashur-uballit).
        // Read from the ARRIVING card's tags: the minion does not exist
        // yet, and its own entry is emitted below this.
        life: ally.life + startingLifeBonus(this.state, seat, ally.tags),
        strength: ally.strength,
        bleed: ally.bleed,
        // "This ally can perform actions the turn it is recruited"
        // (Spectral Servitor) — the exemption from p. 22, which the
        // applier otherwise reads straight off this flag.
        recruited: ally.actsWhenRecruited !== true,
        cost: args.cost,
        ...(ally.disciplines ? { disciplines: ally.disciplines } : {}),
      });
      this.emit({
        type: "PermanentEnteredPlay",
        seat,
        cardId: card.id,
        name: card.name,
        attachedTo: card.id,
        statics: ally.statics,
        tags: ally.tags,
      });
      // The equipment/retainer path above has always fired this; the ALLY
      // path never did, so `onEnterPlay` — documented as firing from both
      // entry paths — was silently dead for every ally. Rotting Behemoth's
      // "after this ally enters play…" is the first card to need it.
      this.notifyEnterPlay(card.id);
      return true;
    }
    // A plain master put in play from a pile (Bindusara's libraries,
    // Goblinism's Secure Haven): placed as its own resolution places it, on
    // the bearer only where it goes on a minion. A unique copy another
    // Methuselah controls is contested by the sweep (p. 17), as it is when
    // the master is played. docs/hand-play-design.md §12.10.2 question 11
    const host = findMinion(this.state, bearer);
    const master = host ? handler.masterEntry?.(this.state, seat, host) : null;
    if (master) {
      this.putPermanentInPlay({
        card,
        seat,
        attachTo: master.attaches ? bearer : null,
        statics: master.statics,
        tags: master.tags,
      });
      return true;
    }
    return false;
  }

  /**
   * Could this seat play something in a DECK-GATED window
   * (`DeckGatedWindow`: after action resolution, and damage resolution's
   * cycle)? THE ONE QUESTION both gates ask (docs/meialua-ideas-design.md
   * §2.2, shape B).
   *
   * It used to ask whether a card in HAND was playable now, so a window
   * that opened with nothing in play to explain it told the whole table
   * that somebody held a card for it. Now it asks two things nobody can
   * learn a hand from:
   *
   *  - an in-play ability for the window — public, so still asked live
   *    (the ability half once went missing and Cappadocian Crypt's window
   *    never opened; docs/blood-locations-design.md §5);
   *  - whether the hand, the library or a store ("as if from your hand")
   *    holds a card that can EVER be played there, by name off the static
   *    index, whatever its conditions. Hand and library together say
   *    something about a deck, never about a hand. Names only: the library
   *    is face down even to its owner (p. 14), and a set question has no
   *    order to read.
   *
   * The step must already be set when this is asked, as before: an
   * ability's usable rule asserts it is in the window.
   */
  private seatCouldPlayIn(seat: SeatId, window: DeckGatedWindow): boolean {
    return this.abilityOptionsFor(seat, window).length > 0 || this.deckHolds(seat, window);
  }

  /** The card half of `seatCouldPlayIn`, by name off the static index.
   *  `which` narrows the names by something the table can see. */
  private deckHolds(seat: SeatId, window: DeckGatedWindow, which?: (name: string) => boolean): boolean {
    const listed = deckGatedIndex(this.registry)[window];
    const names = which ? new Set([...listed].filter(which)) : listed;
    if (names.size === 0) return false;
    const s = getSeat(this.state, seat);
    // With a card that's set aside, or the window would say what it is.
    if (handCards(s).some((c) => names.has(c.name))) return true;
    if (s.library.some((c) => names.has(c.name))) return true;
    for (const { entry, owner } of this.activeEntries()) {
      if (owner.seat !== seat) continue;
      if (!this.registry[entry.card.name]?.storePlay) continue;
      if ((entry.stored ?? []).some((c) => names.has(c.name))) return true;
    }
    return false;
  }

  /** Does the after-resolution window open? For ANY seat that could play
   *  in it, then every seat is asked, as before. */
  private anyAfterResolutionPlay(): boolean {
    return this.state.seats.some(
      (s) => !s.ousted && this.seatCouldPlayIn(s.id, "action.afterResolution"),
    );
  }

  /** "\<This vampire\> can burn N blood to unlock … after action
   *  resolution" — registered when the modifier resolves, offered when the
   *  action does. docs/wraith-zombie-design.md §4 */
  addAfterResolutionUnlock(entry: {
    payer: MinionId;
    target: MinionId;
    blood: number;
    ifSuccessful?: boolean;
    cardName: string;
    cardId: CardInstanceId;
  }): void {
    const af = this.action();
    if (!af) return;
    af.afterResolutionUnlocks = [...(af.afterResolutionUnlocks ?? []), entry];
  }

  /** "Cancel that blood hunt" (Absolution of the Diabolist).
   *  docs/blood-hunt-answers-design.md §2 */
  cancelBloodHunt(): void {
    const rf = this.state.frames.find((f) => f.kind === "referendum");
    if (rf?.kind !== "referendum" || rf.variant !== "bloodHunt") return;
    rf.bloodHuntCanceled = true;
  }

  /** "…the anarch gains an additional blood" if the announced hunt succeeds
   *  (Hospital Food). docs/hunt-payouts-design.md §2 */
  addHuntBonusBlood(minion: MinionId, amount: number): void {
    const af = this.action();
    if (!af) return;
    af.huntBonusBlood = [...(af.huntBonusBlood ?? []), { minion, amount }];
  }

  /**
   * The announcing card's `beforeActionSuccess`, and a hunting vampire's
   * `beforeHuntPays`, asked once per action as it is about to succeed
   * (docs/hand-play-design.md §9.2). Not deferred: the
   * action has not started resolving, so a choice it raises goes straight
   * on the stack and is asked before the success — which is the point of
   * asking here, ahead of the bleed's burn in `applySuccessEffects`.
   * Returns true when it was asked, so `settle` looks again: the action
   * resolves once the stack is back to it, or at once if nothing was raised.
   */
  private askBeforeSuccess(af: ActionFrame): boolean {
    if (af.beforeSuccessAsked) return false;
    // An action whose actor is gone will not succeed, so there is nothing
    // to ask before its success (`actorGone`).
    if (this.actorGone(af)) return false;
    const built = af.card ? this.registry[af.card.instance.name] : undefined;
    const card = built && playedVersion(built, af.card?.params);
    // "If she hunts, you may move 1 of the blood she gains to your pool"
    // (Rabbat): the hunter's own cards, about the blood `payHunt` is about to
    // give. Asked here so that all of it has moved before anything reads her
    // blood after the hunt. docs/red-list-design.md §8
    const hunter = af.actionKind === "hunt" && this.huntFindsBlood(af) ? findMinion(this.state, af.acting) : null;
    const askers = (hunter?.attached ?? []).filter((p) => !p.silenced && this.registry[p.card.name]?.beforeHuntPays);
    if (!card?.beforeActionSuccess && askers.length === 0) return false;
    af.beforeSuccessAsked = true;
    for (const p of askers) this.registry[p.card.name]?.beforeHuntPays?.(p, af, this);
    card?.beforeActionSuccess?.(af, this);
    return true;
  }

  /** Is there blood for this hunt to gain, as `payHunt` will read it? */
  private huntFindsBlood(af: ActionFrame): boolean {
    if (af.huntGainsNoBlood) return false;
    return !af.targetMinion || (findMinion(this.state, af.targetMinion)?.blood ?? 0) > 0;
  }

  /**
   * OWNER RULING (December 6, 2026; docs/hand-play-design.md §9.5, answer
   * 1): an action whose acting minion has left play by resolution FAILS.
   * It is unsuccessful and no effect takes place; a cost already paid
   * before the minion left stays paid, and nothing is refunded. p. 27 ties
   * success to blocks alone and says nothing of an actor who is gone, so
   * this is the owner's reading, for built and hand actions alike.
   *
   * "Left play" is `findMinion` finding nothing: burned, removed from the
   * game, or back in a crypt or hand. A vampire in torpor is still in play,
   * so the [ANK 20220218] fizzle (a torpor action whose actor already left
   * torpor) is untouched. The ONE question, asked where an action could
   * still succeed: before its before-success question, as it resolves,
   * and as a blocked action continues as if unblocked.
   */
  private actorGone(af: ActionFrame): boolean {
    return this.leftPlay(af.acting);
  }

  /**
   * OWNER RULING (December 7, 2026; docs/hand-play-design.md §9.5, answer
   * 8), the actor-gone ruling widened from actions to EVERY card a minion
   * plays: modifiers, reactions, combat cards, action cards in their
   * as-played window, political actions. A card whose playing minion has
   * left play before it resolves FAILS — no effect, a paid cost stays paid —
   * built and hand cards alike. A master or an event is played by a
   * Methuselah, not a minion (an option's minion there names a target), so
   * neither is asked.
   */
  private cardPlayerGone(cp: CardPlayFrame): boolean {
    if (cp.minion === null || cp.isMaster || cp.isEvent === true) return false;
    return this.leftPlay(cp.minion);
  }

  /** "Left play": `findMinion` finds nothing — burned, removed from the
   *  game, back in a crypt or a hand. A vampire in torpor is still in play.
   *  The one question both rulings ask. */
  private leftPlay(minion: MinionId): boolean {
    return findMinion(this.state, minion) === null;
  }

  private resolveAction(af: ActionFrame, success: boolean): void {
    this.deferChoices = true;
    try {
      // The actor-gone ruling (`actorGone`): no actor, no success.
      if (success && this.actorGone(af)) success = false;
      this.resolveActionInner(af, success);
      // A successful rush is still fighting, or a political action has its
      // referendum still to come, and its offers wait for that to end
      // (`afterActionPayoff`).
      // An action waiting on a card that may save its victim comes back.
      if (
        af.step !== "rushCombat" &&
        af.step !== "afterDiablerie" &&
        af.step !== "beforeReferendum" &&
        af.step !== "referendum" &&
        af.step !== "burning"
      ) {
        this.raiseAfterResolutionUnlocks(af, success);
      }
    } finally {
      this.flushDeferredChoices();
    }
  }

  /** The action waited for the controller of a vampire it would burn
   *  (`burning` window): the rest of a successful resolution, in its usual
   *  order. */
  private resumeAfterBurnAsked(af: ActionFrame): void {
    this.deferChoices = true;
    try {
      this.resolveActionRest(af, true, af.burnAsked?.entered === true);
      if (
        af.step !== "rushCombat" &&
        af.step !== "afterDiablerie" &&
        af.step !== "beforeReferendum" &&
        af.step !== "referendum"
      ) {
        this.raiseAfterResolutionUnlocks(af, true);
      }
    } finally {
      this.flushDeferredChoices();
    }
  }

  /**
   * A successful rush's combat is over, or a political action's referendum
   * is, so what the cards printed for "after action resolution" happens
   * now, in `resolveAction`'s order: the unlock, the damage, the window,
   * the unlock offers. Until 0.11.60 the damage and the offers came BEFORE
   * a rush's combat (docs/hand-rush-design.md §5.2), and until 0.11.61 all
   * of it came before a referendum, and Warsaw Station's unlock before both
   * (§5.3).
   *
   * Go-getter's continued action comes back here too. It already resolved,
   * as blocked, and its window has come and gone — so it only finishes.
   */
  private afterActionPayoff(af: ActionFrame): void {
    if (af.afterResolutionOpened) {
      this.openAfterResolution(af, true);
      return;
    }
    this.deferChoices = true;
    try {
      this.applyAfterResolutionUnlock(af, true);
      this.damageThenWindow(af, true);
      this.raiseAfterResolutionUnlocks(af, true);
    } finally {
      this.flushDeferredChoices();
    }
  }

  /** The offers `addAfterResolutionUnlock` registered. Raised while choices
   *  are deferred, they are QUEUED and flushed the instant the action is
   *  over, which is exactly "after action resolution" — no new window, and
   *  no change to the after-resolution probe, which only sees cards. */
  private raiseAfterResolutionUnlocks(af: ActionFrame, success: boolean): void {
    for (const u of af.afterResolutionUnlocks ?? []) {
      if (u.ifSuccessful && !success) continue;
      const payer = findMinion(this.state, u.payer);
      const target = findMinion(this.state, u.target);
      // Both can have left play, and an unlocked target has nothing to
      // gain — the offer is simply not made.
      if (!payer || !target || payer.blood < u.blood || !target.locked) continue;
      this.raiseChoice({
        seat: payer.controller,
        cardName: u.cardName,
        cardId: u.cardId,
        key: "unlockAfterResolution",
        params: { payer: u.payer, target: u.target },
        optional: true,
      });
    }
  }

  /** The action frame (and anything it pushed) is settled; now the
   *  questions it raised can be asked, in the order they were raised. */
  private flushDeferredChoices(): void {
    this.deferChoices = false;
    const queued = this.deferredChoices;
    this.deferredChoices = [];
    for (const c of queued) this.raiseChoice(c);
  }

  /** Spend the counters this action announced it would pay with, and
   *  report what they covered (docs/cost-sources-design.md §4). The spend
   *  clamps to what is actually on the card now — a source that lost its
   *  counters in between just pays less, and the rest comes out of blood
   *  and pool as normal. */
  private spendCostCounters(af: ActionFrame): { blood: number; pool: number } {
    return this.spendCostSources(af.costFromCards ?? []);
  }

  /** The same spend for a card played outside an action (Pier 13,
   *  Concealed Weapon), which has no action frame to carry the split. */
  private spendCostSources(
    wants: ReturnType<typeof parsePayFrom>,
  ): { blood: number; pool: number } {
    const paid = { blood: 0, pool: 0 };
    for (const want of wants) {
      const entry = this.findEntry(want.cardId);
      if (!entry?.costSource) continue;
      // A LOCKING source that is already locked has nothing to give: it was
      // chosen at play time, and something since (another use, a card) has
      // locked it. The offer skipped it for the same reason.
      if (entry.costSource.locks && entry.locked) continue;
      const available = costSourceAvailable(entry);
      const spend = Math.min(available, want.blood + want.pool);
      if (spend <= 0) continue;
      // Blood first: no card in the pool pays both at once, and the split
      // only matters for which side of the cost it reduces.
      paid.blood += Math.min(spend, want.blood);
      paid.pool += Math.max(0, spend - want.blood);
      // A FLAT source pays from nowhere, so there are no counters to take.
      if (entry.costSource.flat === undefined) this.addCounters(want.cardId, -spend);
      // "…can lock this location to use those counters" (Ravnos Cache).
      if (entry.costSource.locks && !entry.locked) this.lockPermanent(want.cardId);
      // "If this location has no counters, burn it" (Ravnos Carnival).
      if (entry.costSource.burnWhenEmpty && (entry.counters ?? 0) <= 0) {
        this.burnPermanent(want.cardId);
      }
    }
    return paid;
  }

  /**
   * Everything an action does when it SUCCEEDS: pay the cost, put a
   * permanent into play, run the card's own effects, and take the
   * bleed/hunt/leave-torpor/rescue/diablerie branch.
   *
   * Split out of `resolveActionInner` so it has a second caller: "continue
   * the action as if unblocked" (Go-getter superior) has to run exactly
   * these effects and NOT the tail below, which has already happened for a
   * blocked action — the card is burned, the block penalties are paid, the
   * replacement draws are done (docs/ledger-closeout.md §11).
   *
   * One function with two callers rather than two copies of the rule: the
   * alternative was a second, drifting definition of what success does.
   */
  /**
   * "Actions performed by vampires in torpor cost +N blood" (Torpid Blood).
   * Read at ANNOUNCEMENT, where "performed by a vampire in torpor" is
   * decided, and stamped on the frame; PAID with the rest of the cost in
   * `applySuccessEffects`, because a cost "is only paid if the action
   * succeeds" (p. 27). Until 0.11.97 every torpor action but the default
   * leave-torpor paid it as it was announced — unreachable until a card let
   * a torpid vampire act. One helper for all three action-frame sites that
   * can see a torpid actor. docs/tremere-antitribu-design.md §9.3
   */
  torporTaxFor(m: MinionState): { torporTax?: number } {
    if (!m.inTorpor) return {};
    const tax = torporActionTax(this.state);
    return tax > 0 ? { torporTax: tax } : {};
  }

  /** "While Tryphosa is ready, any Malkavian's bleed actions cost 1
   *  additional blood": read at announcement, Torpid Blood's shape, and
   *  paid beside it in `applySuccessEffects` — only if the bleed succeeds
   *  [PIB 20121031]. docs/malkavian-design.md §6.2 */
  bleedSurchargeStamp(m: MinionState, kind: ActionKind): { bleedSurcharge?: number } {
    if (kind !== "bleed") return {};
    const n = bleedSurchargeFor(this.state, m);
    return n > 0 ? { bleedSurcharge: n } : {};
  }

  private applySuccessEffects(af: ActionFrame): boolean {
    let entered = false;
    {
      // Torpid Blood's tax, fixed at announcement (`torporTaxFor`). A
      // FIZZLE counts as a success and pays it too [ANK 20220218].
      if (af.torporTax) {
        const actor = findMinion(this.state, af.acting);
        const tax = actor ? Math.min(af.torporTax, actor.blood) : 0;
        if (tax > 0) this.emit({ type: "BloodBurned", minion: af.acting, amount: tax });
      }
      // Tryphosa's surcharge, fixed at announcement (`bleedSurchargeStamp`).
      if (af.bleedSurcharge) {
        const actor = findMinion(this.state, af.acting);
        const extra = actor ? Math.min(af.bleedSurcharge, actor.blood) : 0;
        if (extra > 0) this.emit({ type: "BloodBurned", minion: af.acting, amount: extra });
      }
      // The action's cost is paid at resolution, only on success (p. 27).
      if (af.card) {
        const handler = this.handler(af.card.instance.name);
        // "…can use those counters to pay some or all of the cost": what
        // the counters cover never reaches the minion or the pool
        // (docs/cost-sources-design.md §4).
        const paid = this.spendCostCounters(af);
        // The live cost, not the printed one — an action card's cost is
        // paid HERE, so a modifier in force now is the one that applies.
        const variant = af.card.params["variant"];
        const price = this.priceOf(
          handler,
          af.card.mode,
          variant,
          findMinion(this.state, af.acting),
          null,
          af.actingSeat,
        );
        this.consumeOncePlayCostMods(handler, af.card.mode, variant, af.acting, af.actingSeat);
        // "Cost: X blood" on an ACTION card (Bloodlust) — X rides in the
        // option like Kindred Coercion's, but is paid here, on success,
        // rather than as the card is played.
        const xBlood = Number(af.card.params["xBlood"] ?? "0");
        const blood = Math.max(0, price.blood + xBlood - paid.blood);
        const pool = Math.max(0, price.pool - paid.pool);
        // An actor that has left play has no blood to pay with, as the
        // torpor tax above already says. Since 0.12.35 an action whose
        // actor is gone never reaches here (`actorGone`, the owner's
        // ruling); the guard stays so this read is total
        // (hand-play §9, step 3, found by the fuzz).
        if (blood > 0 && findMinion(this.state, af.acting)) {
          this.emit({ type: "BloodBurned", minion: af.acting, amount: blood });
        }
        if (pool > 0) {
          this.emit({ type: "PoolBurned", seat: af.actingSeat, amount: pool });
        }
      }
      if (af.actionKind === "bleed" && af.target !== null) {
        // "If more than 1 pool is bled in this action, ignore the excess"
        // (Contingency Planning): what is BLED is capped, so every reader
        // below — the burn and the success hooks — sees the capped figure.
        // The AMOUNT is written down first, uncapped: an after-resolution
        // card asks what the bleed was for, and re-deriving it there reads a
        // board the bleed itself has changed (taking the Edge raises
        // Urraca's bleed). docs/brujah-antitribu-design.md §6
        af.resolvedBleed = currentBleed(this.state, af);
        const bleed = Math.min(af.resolvedBleed, af.bleedPoolCap ?? Infinity);
        // "You burn pool for this bleed INSTEAD of the target Methuselah
        // (and the bleed is still successful)" (Major Boon): only the payer
        // changes — the target, the Edge and every success hook below are
        // still the bleed's own. A payer who has left the game takes no
        // replacement with them. docs/boons-design.md §3
        const payer =
          af.bleedPayer !== undefined && !getSeat(this.state, af.bleedPayer).ousted
            ? af.bleedPayer
            : af.target;
        if (bleed > 0) {
          // `bleedBy` marks THIS burn as the bleed's (p. 21), so a reader
          // never has to guess it from timing. Major Boon's payer still
          // counts: "the bleed is still successful".
          this.emit({ type: "PoolBurned", seat: payer, amount: bleed, bleedBy: af.actingSeat });
          if (payer === af.bleedPayer) af.bleedBoonPaid = true;
        }
        if (bleed >= 1) {
          const bleeder = findMinion(this.state, af.acting);
          if (bleeder) bleeder.bledSuccessfullyThisTurn = true;
          // Successful bleed of 1+ → the acting minion's controller takes
          // the Edge, whoever the final target is (p. 21; FAQ p. 46).
          // "If you would get the Edge, it is BURNED INSTEAD" (Leverage):
          // the token still moves, it just goes to the middle of the
          // table. Here rather than at the card, because THIS is the
          // moment the card is talking about.
          if (af.edgeBurnedInsteadOfTaken) {
            if (this.state.edge !== null) {
              this.emit({ type: "EdgeBurned", seat: this.state.edge });
            }
          } else {
            this.emit({ type: "EdgeTaken", seat: af.actingSeat });
          }
          // "Burn 2 of your corruption from a minion of the target to
          // unlock" (Revelation of the Serpent) — auto-taken if affordable.
          for (const cu of af.corruptionUnlocks) {
            const target = af.target;
            if (target === null) continue;
            const victim = getSeat(this.state, target).minions.find(
              (mm) => (mm.corruption?.[cu.seat] ?? 0) >= 2,
            );
            if (victim) {
              this.emit({ type: "CorruptionChanged", minion: victim.id, seat: cu.seat, delta: -2 });
              this.emit({ type: "MinionUnlocked", minion: cu.minion });
            }
          }
          // Cards triggered by a successful bleed (Alamut, Gostoso).
          // `allEntries()`, not `seat.permanents`: this loop read only
          // seat-level cards, which was invisible while every user was a
          // LOCATION and wrong the moment one sat on a vampire. That is
          // the same bug `onAnyUnlock` had before Fame found it
          // (docs/pool-drain-design.md), and it made Gostoso's hook dead.
          const info = { actingMinion: af.acting, actingSeat: af.actingSeat, target: af.target, amount: bleed };
          for (const { entry, owner } of this.activeEntries()) {
            this.registry[entry.card.name]?.onBleedSuccess?.(entry, owner, info, this);
          }
        }
      } else if (af.actionKind === "hunt" && !af.card) {
        // The basic hunt prints 1 blood (p. 21). A hunt ACTION CARD pays its
        // own printed number from its own effect, through the same funnel.
        this.payHunt(af, 1);
      } else if (af.actionKind === "equip" && af.equipFrom) {
        // Each announced card is found again. One that has left the other
        // minion, or that the actor may no longer take, stays where it is,
        // as all of them do if the action fails (p. 20).
        const actor = findMinion(this.state, af.acting);
        const from = findMinion(this.state, af.equipFrom.from);
        if (actor && from && from.controller === af.actingSeat) {
          for (const id of af.equipFrom.cards) {
            const p = from.attached.find((x) => x.card.id === id);
            if (!p || !mayTakeEquipment(this.registry, from, p, actor)) continue;
            this.emit({ type: "EquipmentMoved", cardId: id, from: from.id, to: actor.id });
          }
        }
      } else if (af.actionKind === "leaveTorpor") {
        // Cost (2 blood) is paid at resolution, only on success (p. 24,
        // p. 27); the vampire is no longer wounded. Torpid Blood's tax was
        // paid above, off the frame.
        this.emit({ type: "BloodBurned", minion: af.acting, amount: 2 });
        this.emit({ type: "LeftTorpor", minion: af.acting });
      } else if (af.actionKind === "rescue" && af.targetMinion) {
        // The 2-blood cost, split as fixed at announcement (p. 23) — the
        // exception to paying with the vampire's own resources.
        const split = af.rescueSplit ?? { fromActor: 2, fromVictim: 0 };
        const actorM = findMinion(this.state, af.acting);
        const victimM = findMinion(this.state, af.targetMinion);
        const bonusBlood = actorM && victimM ? rescueDiscountFor(actorM, victimM).bonusBlood : 0;
        const actorPays =
          actorM && victimM
            ? rescueActorPays(this.state, actorM, victimM, split.fromActor)
            : split.fromActor;
        if (actorPays > 0) {
          this.emit({ type: "BloodBurned", minion: af.acting, amount: actorPays });
        }
        // A victim that has left play since announcement (burned by a hand
        // tool in an action window: the hand fuzz, seeds 61 and 90 of 100,
        // 0.12.37) has nothing to pay and nothing to leave: the derived
        // read must be total. The actor's share is paid as before; whether
        // it should be is an open owner question (§9.5, 0.12.37 note).
        if (victimM) {
          if (split.fromVictim > 0) {
            this.emit({ type: "BloodBurned", minion: af.targetMinion, amount: split.fromVictim });
          }
        }
        // "If … the target is no longer in torpor, the action 'fizzles'
        // (cost, if any, is paid, and it is considered successful, but has
        // no effect)" [ANK 20210124] [LSJ 20070411] [LSJ 20090514]. A
        // hostage counter placed mid-action bars the move (Carver's).
        const rescued = victimM !== null && victimM.inTorpor && !heldHostage(victimM);
        if (rescued) {
          // The rescued vampire moves to the ready region, no longer
          // wounded, and does NOT change lock state (p. 23).
          this.emit({ type: "LeftTorpor", minion: af.targetMinion });
          // "…and if the action is successful, the rescued vampire gains 1
          // blood" — after they are out of torpor.
          if (bonusBlood > 0) {
            this.emit({ type: "BloodGained", minion: af.targetMinion, amount: bonusBlood });
          }
        }
        // "Burn this card if this vampire rescues a vampire YOU control from
        // torpor" (Minor Boon) — "you" being the boon's controller.
        // docs/boons-design.md §4
        if (actorM && victimM && rescued) {
          for (const p of actorM.attached.filter(
            (x) => x.statics.burnOnRescueOfController && x.controller === victimM.controller,
          )) {
            this.burnPermanent(p.card.id);
          }
        }
      } else if (af.actionKind === "diablerize" && af.targetMinion) {
        // Cost none (p. 24). The diablerie itself is committed once the
        // card's own effects have run (`commitActionDiablerie`).
      }
      // A granted action's own cost ("…that costs 2 pool"), paid at
      // resolution and only on success (p. 27).
      if (af.grantedCost) {
        if (af.grantedCost.blood) {
          this.emit({
            type: "BloodBurned",
            minion: af.acting,
            amount: af.grantedCost.blood,
          });
        }
        if (af.grantedCost.pool) {
          this.emit({
            type: "PoolBurned",
            seat: af.actingSeat,
            amount: af.grantedCost.pool,
          });
        }
        // "…can burn it" (Hrothulf): the Edge, only if the action succeeds
        // [LSJ 20030519]. An Edge lost since the announcement can't pay, and
        // an action whose "cost can't be paid in full" has no effect
        // [ANK 20220218].
        if (af.grantedCost.edge) {
          if (this.state.edge === af.actingSeat) this.burnEdge(af.actingSeat);
          else af.costUnpaid = true;
        }
      }
      // "If the action is successful, the acting vampire is now of the
      // Anarch sect" (p. 24): no card, and no unlock.
      if (af.actionKind === "becomeAnarch") this.changeSect(af.acting, "anarch");
      // A granted action that is not a rush: its effect belongs to the
      // card that granted it (docs/granted-actions-design.md §4.2). If the
      // granting card left play mid-action, the effect simply does not
      // happen — the same rule the rush branch applies to a lost target.
      if (af.grantedEffect) {
        const found = this.findEntry(af.grantedEffect.cardId);
        if (found) {
          this.registry[af.grantedEffect.cardName]?.resolveGrantedAction?.(
            found,
            af,
            this,
          );
        }
      }
      // Equipment/retainers attach and allies enter play first, so
      // resolveCardAction sees them in play ("after this ally enters
      // play…" riders, War Ghoul).
      if (af.card) entered = this.enterPermanentFromAction(af);
      // The card's own resolution effect (e.g. Govern superior).
      if (af.card) {
        this.handler(af.card.instance.name).resolveCardAction?.(af, this);
      }
    }
    return entered;
  }

  private resolveActionInner(af: ActionFrame, success: boolean): void {
    const entered = success ? this.applySuccessEffects(af) : false;
    // A vampire the action would burn, its own diablerie's victim included,
    // may have a controller to ask for a card first (Reform Body), with
    // everything below still to come: `settle` resumes at `burning`.
    const pair = success ? this.actionDiablerie(af) : null;
    if (pair) this.wouldBurn(pair.victim, { diablerist: pair.diablerist, byAction: true });
    if (success && this.burnWaiting()) {
      af.burnAsked = { entered };
      af.step = "burning";
      return;
    }
    this.resolveActionRest(af, success, entered);
  }

  /** Everything in an action's resolution from its diablerie on. */
  private resolveActionRest(af: ActionFrame, success: boolean, entered: boolean): void {
    // The diablerie IS the action's effect (p. 23), and its blood hunt is
    // conducted "automatically and immediately" (p. 35) — so both happen
    // here, inside the action, like a political action's referendum (§5.3).
    const huntCalled = success && this.commitActionDiablerie(af);
    // "They burn 1 blood before action resolution" unless they blocked
    // (Forced Awakening) — applies whether the action succeeded or not.
    // "…become locked BEFORE ACTION RESOLUTION" (Faceless Night). p. 48:
    // they lock "only once the action resolves, either because it is
    // successful, or because it is blocked" — so here, whichever way it
    // went, and never before.
    for (const id of af.failedBlockersToLock ?? []) {
      const m = findMinion(this.state, id);
      if (m && !m.locked) this.emit({ type: "MinionLocked", minion: id });
    }
    for (const p of af.notBlockPenalties) {
      if (af.blockedBy !== p.minion) {
        // A seat-charged penalty bills a Methuselah's pool instead of the
        // minion's blood (WMRH Talk Radio); the minion still names whose
        // failure to block triggers it.
        // A minion that has left play since the action was announced has no
        // blood to burn (the `blockPenalties` loop below asks the same).
        if (p.seat) this.emit({ type: "PoolBurned", seat: p.seat, amount: p.amount });
        else if (findMinion(this.state, p.minion)) {
          this.emit({ type: "BloodBurned", minion: p.minion, amount: p.amount });
        }
      }
    }
    // "If this vampire did not block this action, lock / attach it"
    // (Dogged Pursuit) — for any forced-block minion that is not the
    // successful blocker and is still in play.
    for (const p of af.blockPenalties) {
      if (af.blockedBy === p.minion) continue;
      const m = findMinion(this.state, p.minion);
      // No "ready" printed (tremere-antitribu §6.7).
      if (!m) continue;
      if (p.kind === "lock") {
        this.emit({ type: "MinionLocked", minion: p.minion });
      } else {
        this.emit({
          type: "PermanentEnteredPlay",
          seat: m.controller,
          cardId: p.cardId,
          name: p.cardName,
          attachedTo: p.minion,
          statics: {},
          tags: [p.cardName, "did-not-block"],
        });
      }
    }
    // A title-granting political action holds its card aside until the
    // referendum resolves (attach on pass, burn on fail) — not burned now.
    if (af.card && success && this.handler(af.card.instance.name).holdsCardForReferendum) {
      entered = true;
    }
    // The same "held aside, not burned yet" treatment for a rush whose
    // payoff may put the card itself into play once the combat is over
    // (Pillars Fall). `applyOutcomeRider` burns it if the condition misses
    // or the player declines. docs/rush-outcome-design.md §2
    if (af.card && success && holdsCardForOutcome(af.combatOutcome)) {
      entered = true;
    }
    // A card's own effect can have put it in play ("Put this card on a younger
    // vampire", Puppet Master), and that path doesn't set `entered`.
    if (af.card && !entered && !this.findEntry(af.card.instance.id)) {
      // The action card is burned at resolution — successful or blocked
      // (p. 27). It was already out of hand (set aside at announcement).
      this.emit({
        type: "CardBurned",
        cardId: af.card.instance.id,
        name: af.card.instance.name,
        seat: af.actingSeat,
      });
    }
    this.emit({ type: "ActionResolved", actionId: af.actionId, success });
    // Cards that answer an action having resolved (the archetypes). Fired
    // with the frame still on the stack, so a handler can still read what
    // was played during it (docs/archetypes-design.md §3).
    this.notifyActionPerformed(af, success);
    this.notifyActionResolved(af, success);
    af.resolvedSuccess = success;
    // The blood hunt is on top of the stack, and everything printed for
    // after action resolution waits for it. `settle` resumes at `referendum`
    // once it is over, the same as a political action's.
    // docs/hand-rush-design.md §5.4
    if (huntCalled) {
      // …or it waits for the cards that come before it (Rebirth).
      af.step = af.huntDue === undefined ? "referendum" : "afterDiablerie";
      if (af.step === "afterDiablerie") cycleRewind(af.cycle);
      return;
    }
    // A successful rush fights NOW, inside resolution — where a blocked
    // action's combat already runs (p. 27) — so the combat comes before the
    // after-resolution damage and window and the end-of-action tail
    // [LSJ 20001120] [LSJ 20101021]. `settle` resumes at `rushCombat` once
    // it is over. docs/hand-rush-design.md §3, §5.1, §5.2
    if (success && this.startRushCombat(af)) return;
    // A successful political action polls NOW, for the same reason: the
    // referendum is "the part of a political action" (p. 43), so it comes
    // before everything printed for after action resolution. `settle`
    // resumes at `referendum` once it is over. docs/hand-rush-design.md §5.3
    if (success && this.beginReferendum(af)) return;
    this.applyAfterResolutionUnlock(af, success);
    this.damageThenWindow(af, success);
  }

  /**
   * The after-resolution damage and window. "Cards usable after action
   * resolution can be played before or after the damage is taken"
   * [LSJ 20010715] (Force of Will; [PIB 20150915] says it of every such
   * effect), so a window that somebody could use opens ahead of the damage
   * too. Nothing is played after an action that `endAction` ended
   * [RTR 20180719], so it isn't asked an extra time there.
   * docs/anarchs-design.md §8.7
   */
  private damageThenWindow(af: ActionFrame, success: boolean): void {
    if (af.afterResolutionDamage.length > 0 && !af.endedEarly) {
      const previous = af.step;
      af.step = "afterResolution";
      if (this.anyAfterResolutionPlay()) {
        af.damageAfterWindow = true;
        cycleRewind(af.cycle);
        return;
      }
      af.step = previous;
    }
    this.applyAfterResolutionDamage(af);
    this.openAfterResolution(af, success);
  }

  /** The window ahead of the damage closes: the damage lands, and then the
   *  usual window opens. */
  private closeWindowBeforeDamage(af: ActionFrame): void {
    delete af.damageAfterWindow;
    this.deferChoices = true;
    try {
      this.applyAfterResolutionDamage(af);
      if (af.continueUnblocked) {
        // Go-getter was played ahead of the damage. The next close of the
        // window continues the action.
        af.afterResolutionOpened = true;
        return;
      }
      this.openAfterResolution(af, af.resolvedSuccess === true);
    } finally {
      this.flushDeferredChoices();
    }
  }

  /**
   * A successful action that diablerises — the "Diablerise a vampire in
   * torpor" action (p. 23) or a card's "Ⓓ Diablerize a vampire in torpor"
   * (Cloak of Blood, Stealing Years) — commits the diablerie now, with the
   * action frame still on the stack. Until 0.11.62 it waited for
   * `finishAction`, after the pop, so the after-resolution window, the
   * replacement draws and the end of wakes all came before the victim was
   * even burned (docs/hand-rush-design.md §5.4). Returns whether a blood
   * hunt was pushed; a shielded diablerist (Archon, Fueled by Heart's
   * Blood) has none, and the action carries on as normal.
   */
  private commitActionDiablerie(af: ActionFrame): boolean {
    // A victim who saved himself is still in torpor, and still not this
    // action's to diablerize [LSJ 19970224].
    if (af.burnAsked?.noDiablerie) return false;
    const pair = this.actionDiablerie(af);
    if (!pair) return false;
    // What the card adds to the diablerie comes with it.
    const d = getMinion(this.state, pair.diablerist);
    if (pair.huntVotes) d.bloodHuntVoteRiders = [...(d.bloodHuntVoteRiders ?? []), pair.huntVotes];
    if (pair.question) this.raiseChoice(pair.question);
    const depth = this.state.frames.length;
    // "Can be played after a diablerie, before the blood hunt"
    // [ANK 20201228]: such a card gets a window of its own (Rebirth). It's an
    // action modifier, so only the acting Methuselah's deck is asked
    // (`seatCouldPlayIn`). docs/red-list-design.md §8
    const held = this.deckHolds(af.actingSeat, "action.afterDiablerie") ? af : null;
    this.commitDiablerieNow(pair.diablerist, pair.victim, held);
    return held !== null || this.state.frames.length > depth;
  }

  /** The diablerie this action commits as it succeeds, if it still can. */
  private actionDiablerie(af: ActionFrame): NonNullable<ActionFrame["pendingDiablerie"]> | null {
    const pair =
      af.pendingDiablerie ??
      (af.actionKind === "diablerize" && af.targetMinion
        ? { diablerist: af.acting, victim: af.targetMinion }
        : null);
    if (!pair) return null;
    const d = findMinion(this.state, pair.diablerist);
    const v = findMinion(this.state, pair.victim);
    // Either can have left play, "only ready vampires can commit
    // diablerie" (p. 34), and a victim who has left torpor cannot be
    // diablerised at all (p. 24).
    return d && isReady(d) && v?.inTorpor ? pair : null;
  }

  /** "After action resolution, if that action was SUCCESSFUL, unlock the
   *  acting Nosferatu" (Warsaw Station) — unlike `notBlockPenalties`, this
   *  one is conditional on the outcome. After a rush's combat and after a
   *  referendum, like the rest of "after action resolution" (§5.3). */
  private applyAfterResolutionUnlock(af: ActionFrame, success: boolean): void {
    if (!success) return;
    for (const id of af.unlockOnSuccess) {
      const m = findMinion(this.state, id);
      if (m?.locked) this.emit({ type: "MinionUnlocked", minion: id });
    }
  }

  /** "This vampire takes N unpreventable environmental aggravated damage
   *  after action resolution" (Daring the Dawn) — no combat, so no
   *  prevention window: it resolves straight away. */
  private applyAfterResolutionDamage(af: ActionFrame): void {
    for (const d of af.afterResolutionDamage) {
      const victim = findMinion(this.state, d.minion);
      if (!victim) continue;
      // "…can burn N blood to be IMMUNE to this damage" (Rutor's Hand
      // superior). The question has to precede the damage, so the frame is
      // raised INSTEAD of inflicting and the card's `applyChoice` does one
      // or the other. Offered only when the price can actually be paid —
      // an unaffordable offer is not a choice
      // (docs/ledger-closeout.md §10).
      if (d.optOut && victim.blood >= d.optOut.blood) {
        this.raiseChoice({
          seat: victim.controller,
          cardName: d.optOut.cardName,
          cardId: d.optOut.cardId,
          key: "damageOptOut",
          params: {
            minion: d.minion,
            amount: String(d.amount),
            aggravated: d.aggravated ? "1" : "",
            blood: String(d.optOut.blood),
          },
          optional: false,
        });
        continue;
      }
      this.applyEnvironmentalDamage(d.minion, d.amount, d.aggravated);
    }
  }

  /**
   * "Only usable AFTER ACTION RESOLUTION" (Freak Drive and its family): an
   * impulse before the frame leaves the stack, so a card can still read
   * what the action was and how it went. Opened only when some seat can
   * actually use it — a recorded deviation, the same one already taken for
   * combat.damageResolution (docs/after-resolution-design.md §3).
   *
   * Probed once per action. A rush continued as if unblocked (Go-getter)
   * fights after this window has already closed, and comes back here.
   */
  /**
   * "Only usable after a combat between a blocking minion you control … and
   * the acting minion" (Fast Reaction): an impulse after the block combat,
   * before the blocked action fails. Opened only when some seat can use it,
   * the `openAfterResolution` deviation. The combat's after-combat riders
   * are HELD while it is open: a card played here starts a new combat, and
   * "effects that end combat and then do something else after combat
   * (include continuing the action as if unblocked) will be lost"
   * [LSJ 19980109] [RTR 20020501]. Returns whether the window opened.
   * docs/tremere-antitribu-design.md §7.3
   */
  private openAfterBlockCombat(cf: CombatFrame): boolean {
    if (!cf.fromBlock || cf.rematch) return false;
    const af = this.action();
    if (!af || this.top() !== af || af.step !== "blocked") return false;
    if (af.blockedBy !== cf.opposing) return false;
    af.blockCombatEnded = { blocker: cf.opposing, blockerSeat: cf.opposingSeat };
    // Set BEFORE probing, as `openAfterResolution` does: a card's own
    // usable rule asserts it is in this window.
    af.step = "afterBlockCombat";
    // Cards only, the same list the decision offers.
    const anyCard = this.state.seats.some(
      (s) => !s.ousted && this.handlerOptions(s.id, "action.afterBlockCombat").length > 0,
    );
    if (anyCard) {
      af.deferredAfterCombat = cf;
      cycleRewind(af.cycle);
      return true;
    }
    af.step = "blocked";
    delete af.blockCombatEnded;
    return false;
  }

  /** The window closes: the held riders (what is left of them) run, and the
   *  action is blocked again, which `settle` resolves as a failure. */
  private closeAfterBlockCombat(af: ActionFrame): void {
    af.step = "blocked";
    delete af.blockCombatEnded;
    const held = af.deferredAfterCombat;
    delete af.deferredAfterCombat;
    if (held) this.applyAfterCombatRiders(held);
  }

  /**
   * "Lock this vampire. This vampire enters combat with the acting minion.
   * The first round of this new combat, the acting minion cannot strike.
   * [AUS] As above, with an optional press" (Fast Reaction).
   *
   * The held riders that "do something else after combat" are lost
   * [LSJ 19980109]; the bookkeeping ones (a card burned or emptied at the
   * end of combat) and a rush's own outcome are not. None is an unlock,
   * the ruling's one exception. The window then answers no second time:
   * the new combat is not one a BLOCKING minion fought.
   *
   * `foe` is the blocking minion instead when the acting Methuselah plays
   * the mirror of it (Hidden Lurker). docs/red-list-design.md §8
   */
  reactAfterBlockCombat(reactor: MinionId, foe: MinionId, press: number): void {
    const af = this.action();
    if (!af) return;
    const held = af.deferredAfterCombat;
    if (held) {
      // Oubliette by hand: "if the combat continues or a new combat begins,
      // no blood is burned" [RTR 20020501]. The same list as Psyche!'s
      // rematch, so the two cannot drift.
      dropLostToNewCombat(held);
    }
    delete af.blockCombatEnded;
    const m = findMinion(this.state, reactor);
    if (!m) return;
    if (!m.locked) this.emit({ type: "MinionLocked", minion: reactor });
    const before = this.state.frames.length;
    this.enterCombatNow(reactor, foe);
    if (this.state.frames.length === before) return; // no combat (p. 28)
    const cf = this.combatFrame();
    if (!cf) return;
    cf.strikeBarred = { minion: foe, round: cf.round };
    if (press > 0) {
      const side = cf.acting === reactor ? "acting" : "opposing";
      cf.pressesCombat[side] += press;
    }
  }

  private openAfterResolution(af: ActionFrame, success: boolean): void {
    if (!af.afterResolutionOpened) {
      af.afterResolutionOpened = true;
      // The step has to be set BEFORE probing: a card's own usable rule
      // asserts it is in this window, so asking first would always answer
      // "nobody can play anything". Set it, ask, and put it back if the
      // window would be empty.
      const previous = af.step;
      af.step = "afterResolution";
      if (this.anyAfterResolutionPlay()) {
        cycleRewind(af.cycle);
        return;
      }
      af.step = previous;
    }
    this.finishAction(af, success);
  }

  /**
   * A successful rush enters combat with its target — if the target is
   * still ready, and still what the card named. The target does NOT lock
   * (only blockers lock, p. 27). Pushed with the action frame still on the
   * stack, which is where a blocked action's combat runs; `settle` picks the
   * action back up at `rushCombat` when the combat pops.
   *
   * Only rush (a cardEffect action) starts combat on success; diablerise
   * and rescue also carry a targetMinion but resolve differently, and so
   * does a granted action that merely targets a minion without entering
   * combat (Cave of Apples' corruption placement) — or a card from HAND
   * that names a minion only for directedness (Mind Numb). That second
   * opt-out did not exist: `grantedEffect` is null for every hand play,
   * so a stun would have rushed its victim (docs/stun-design.md §6).
   *
   * Returns whether a combat was pushed.
   */
  private startRushCombat(af: ActionFrame): boolean {
    if (!af.targetMinion || !entersCombat(af)) return false;
    if (af.costUnpaid) return false;
    const actor = findMinion(this.state, af.acting);
    const target = findMinion(this.state, af.targetMinion);
    // Every term the card printed about its target, re-read HERE. A target
    // that stopped qualifying between announcement and resolution makes the
    // action fizzle: the cost is paid and the action counts as successful,
    // but no combat occurs [Ambush ruling] [LSJ 20070411].
    const filterOk =
      !af.rushTargetFilter ||
      (!!actor && !!target && rushTargetOk(this.state, actor, target, af.rushTargetFilter));
    // "…fizzles if the equipment is not on the acting minion when the
    // action resolves unblocked" [RTR 19960221] — the same fizzle, one
    // more condition: a card on the actor that provided the rush has to
    // still be on the actor. docs/equipment-rush-design.md §3
    const grantOk =
      af.grantedBy === undefined ||
      (actor?.attached.some((a) => a.card.id === af.grantedBy) ?? false);
    if (actor && isReady(actor) && target && isReady(target) && filterOk && grantOk) {
      // "The target vampire is considered the ACTING MINION during that
      // combat" (Deep Song superior): the inversion is these two pairs
      // in the other order, because every "who is acting" question in a
      // combat reads `cf.acting` (docs/last-buildable-design.md §3).
      // "…and LOCK a vampire" — before the combat, so the frame opens
      // with the target already locked.
      if (af.lockTargetOnSuccess && !target.locked) {
        this.emit({ type: "MinionLocked", minion: target.id });
      }
      const [a, aSeat, b, bSeat] = af.invertCombatRoles
        ? ([target.id, target.controller, af.acting, af.actingSeat] as const)
        : ([af.acting, af.actingSeat, target.id, target.controller] as const);
      this.pushCombat(
        a,
        aSeat,
        b,
        bSeat,
        af.rushRiders,
        false, // a rush combat — the target did not block
        af.combatOutcome,
        af.acting,
      );
      af.step = "rushCombat";
      af.rushFought = target.id;
      const cf = this.combatFrame()!;
      // "If that minion is a Red List minion, this minion gets an optional
      // maneuver or press in that combat and unlocks at the end of the
      // action" (Big Game): one credit, spent as either, and only here, so a
      // blocked rush gives neither. "This minion" is the actor, whichever
      // side it is on. docs/red-list-design.md §8
      const hunting = af.rushRiders?.againstRedList;
      if (hunting && isRedList(target)) {
        (cf.maneuverOrPress ??= { acting: 0, opposing: 0 })[cf.acting === af.acting ? "acting" : "opposing"] +=
          hunting.maneuverOrPress;
        af.unlockActorAtEnd = hunting.unlockAtEnd;
      }
      // "That vampire may end combat before range is chosen during the
      // first round" (Monomancy) — the card is not in play, so the offer
      // rides on the frame. docs/hand-rush-design.md §4.4
      if (af.rushRiders?.opposingMayEnd && af.card) {
        cf.opposingMayEnd = {
          minion: target.id,
          cardName: af.card.instance.name,
          cardId: af.card.instance.id,
          taken: false,
        };
      }
      // "In that combat, your hand size is increased by one" (Rumble) — the
      // combat-scoped grant Rage of Apedemak already uses, which draws up
      // now (p. 7) and sheds the excess when this frame pops.
      if (af.rushRiders?.handSize && af.card) {
        this.addHandSizeBonus({
          seat: af.actingSeat,
          amount: af.rushRiders.handSize,
          scope: "combat",
          cardName: af.card.instance.name,
          cardId: af.card.instance.id,
        });
      }
      return true;
    }
    if (af.card && holdsCardForOutcome(af.combatOutcome)) {
      // The combat never happened (a combatant left play, or the action
      // fizzled), so the rider that would have burned the held-aside card
      // never runs. Burn it now, or it vanishes.
      this.emit({
        type: "CardBurned",
        cardId: af.card.instance.id,
        name: af.card.instance.name,
        seat: af.actingSeat,
      });
    }
    return false;
  }

  /**
   * "This vampire burns 1 blood to CONTINUE THE ACTION AS IF UNBLOCKED"
   * (Go-getter superior).
   *
   * The `action.afterResolution` window is the only place it can be played
   * — p. 27 puts the block's combat INSIDE resolution — and by then the
   * card is burned and the block penalties are paid. So continuing runs
   * the SUCCESS EFFECTS ONLY, through `applySuccessEffects`, the same
   * function the ordinary path calls — and a rush's combat, which is its
   * success effect. The end-of-action tail (the replacement draws) has not
   * run yet: it is in `finishAction`, which this reaches exactly once
   * (docs/ledger-closeout.md §11, docs/hand-rush-design.md §5.1).
   *
   * The flag is cleared BEFORE it is acted on, so a second Go-getter
   * played into any window this re-opens cannot loop.
   */
  private continueActionUnblocked(af: ActionFrame): void {
    af.continueUnblocked = false;
    // The actor-gone ruling (`actorGone`): an action whose actor has left
    // play cannot go on to succeed. It already resolved as blocked, so it
    // only finishes, as the failure it was.
    if (this.actorGone(af)) {
      this.finishAction(af, false);
      return;
    }
    af.blockedBy = null;
    this.emit({ type: "ActionContinued", actionId: af.actionId, acting: af.acting });
    // Choices raised by the success effects wait for the action to be
    // over, exactly as in `resolveAction`. Pushed at once, a choice sat on
    // the action frame and `finishAction`'s pop took IT instead: the
    // question vanished, and the action stayed to finish a second time
    // (the hand window of an action played by hand, continued by
    // Go-getter; docs/hand-play-design.md §9, step 3).
    this.deferChoices = true;
    try {
      this.applySuccessEffects(af);
      // Cards keyed on "after a SUCCESSFUL action" read this.
      af.resolvedSuccess = true;
      if (this.startRushCombat(af)) return;
      // A political action continued as if unblocked calls its referendum,
      // still inside the action (§5.3); `afterActionPayoff` only finishes it.
      if (this.beginReferendum(af)) return;
      this.finishAction(af, true);
    } finally {
      this.flushDeferredChoices();
    }
  }

  /**
   * Everything that happens once the action frame is done with: wake
   * expiry, the pop, and the frames it queued. Split out of
   * `resolveActionInner` so the after-resolution window can sit between
   * the two (docs/after-resolution-design.md §2).
   */
  private finishAction(af: ActionFrame, success: boolean): void {
    // The political action card that Charming Lobby chose and didn't play: "if
    // the action is canceled or failed, the political action card stays in
    // hand" [ANK 20220704]. Here, because a blocked action can still go on as
    // if unblocked (Go-getter) until it's over.
    this.returnSetAside(af.actingSeat, af.card?.params);
    // THE END OF THE ACTION: after every combat it caused and after the
    // after-resolution window [LSJ 20001120] [LSJ 20101021]. Every way out
    // of an action passes through here, which is why the tail lives here
    // and nowhere else. docs/hand-rush-design.md §4.5
    // "A Methuselah who has attempted an unsuccessful bleeding action"
    // (Donatien). A bleed is successful only for 1 or more (p. 20, p. 46),
    // though an unblocked bleed for 0 is a successful ACTION, so the amount
    // is what's asked. One that The Kiss of Ra canceled counts, because "the
    // action was still taken" [ANK 20210124]. A canceled action card never
    // becomes an action, so it doesn't come here (p. 16).
    // docs/sabbat-clans-design.md §5, question 4
    const bled = Math.min(af.resolvedBleed ?? 0, af.bleedPoolCap ?? Infinity);
    const onTurn = this.state.frames[0];
    if (af.actionKind === "bleed" && bled < 1 && onTurn?.kind === "turn") {
      getSeat(this.state, af.actingSeat).lastUnsuccessfulBleedTurn = onTurn.turnNumber;
    }
    // "If this acting vampire is not ready at the end of the action, you
    // burn 1 pool" (Rumble) — blocked or not, and a burned actor is not
    // ready either.
    if (af.poolBurnIfActorNotReady) {
      const actor = findMinion(this.state, af.acting);
      if ((!actor || !isReady(actor)) && !getSeat(this.state, af.actingSeat).ousted) {
        this.emit({ type: "PoolBurned", seat: af.actingSeat, amount: af.poolBurnIfActorNotReady });
      }
    }
    // "…lock that vampire at the end of the action if the referendum
    // passes" (Under the Skin superior) — recorded at the tally, due now.
    for (const id of af.lockAtEndOfAction ?? []) {
      const m = findMinion(this.state, id);
      if (m && !m.locked) this.emit({ type: "MinionLocked", minion: id });
    }
    // "…burn the ally at the end of the action" (Kamiri wa Itherero). It's
    // the card's burn and not Kamiri's own [LSJ 20090922] [ANK 20181022].
    for (const id of new Set(af.burnAtEndOfAction ?? [])) {
      if (findMinion(this.state, id)) this.burnMinion(id);
    }
    // "…unlocks at the end of the action if he or she is still ready"
    // (Big Game). Still during the action, so The Sleeping Mind refuses it.
    if (af.unlockActorAtEnd && !af.noUnlock) {
      const actor = findMinion(this.state, af.acting);
      if (actor && isReady(actor) && actor.locked) this.emit({ type: "MinionUnlocked", minion: actor.id });
    }
    // "Do not replace until after this action" comes due now.
    this.holdAsDue(af.drawAfter, af.drawAfterBy);
    this.drawDueReplacements();
    // Wake effects last "for the duration of the action" (p. 44).
    for (const seat of this.state.seats) {
      for (const m of seat.minions) m.awake = false;
    }
    // Take THIS action off the stack, not whatever is on top. The tail
    // above can raise a question — the draw just made asks "draw from
    // Black Market Cache instead?" when a store holds cards — and `pop()`
    // took that question instead. The action stayed at afterResolution,
    // `settle` finished it again, and the game hung for good (wave 134's
    // wide fuzz sweep, seed 57: Arson's delayed replacement). The question
    // stays on the stack and is answered next, after the action has ended,
    // which is when "do not replace until after this action" draws.
    // docs/brujah-antitribu-design.md §6.6
    const at = this.state.frames.lastIndexOf(af);
    if (at >= 0) this.state.frames.splice(at, 1);
    if (onTurn?.kind === "turn") onTurn.betweenActions = [];
    // "…or this card if you don't burn at least 1 pool" (Major Boon) — the
    // bleed was reduced to nothing, or did not succeed at all. Here because
    // every way out of an action passes through this function.
    // docs/boons-design.md §3
    const boon = af.bleedBoonCard;
    if (boon !== undefined && !af.bleedBoonPaid && this.allEntries().some((e) => e.entry.card.id === boon)) {
      this.burnPermanent(boon);
    }
    // "…at the end of the current action" (Vicissitude Poisoning).
    for (const { entry, owner } of this.activeEntries()) {
      this.registry[entry.card.name]?.onActionEnded?.(entry, owner, this);
    }
    // "…until the end of the action" (Kerrie).
    this.turnCardsUp();
    // "Lock this vampire and the blocking minion, and queue a combat
    // between them" (Hedonism). Queued, not entered: the action it was
    // played into had to finish first, so this waits until the frame is
    // off the stack — after the action's own combat or referendum, which
    // run inside it (§5.3). Checked HERE rather than when the card was played:
    // either minion can be burned or sent to torpor in between, and a
    // combat then simply does not happen.
    for (const q of af.queuedCombats) {
      const a = findMinion(this.state, q.a);
      const b = findMinion(this.state, q.b);
      if (!a || !b || !isReady(a) || !isReady(b)) continue;
      this.pushCombat(a.id, a.controller, b.id, b.controller, null, false, q.outcome ?? null);
    }
  }

  /** What calls this action's referendum, if it is a political action. The
   *  one place that question is answered: the before-referendum window and
   *  the call itself must not disagree. */
  private referendumSourceOf(
    af: ActionFrame,
  ): NonNullable<ActionFrame["referendumSource"]> | null {
    return (
      af.referendumSource ??
      (af.card && this.handler(af.card.instance.name).isPoliticalAction
        ? { cardName: af.card.instance.name, cardInstanceId: af.card.instance.id }
        : null)
    );
  }

  // -- a referendum called through another card (Charming Lobby) -------------
  // docs/laibon-design.md §2, K8

  /** Put a card of the hand aside, face down. It stays part of the hand
   *  (`handCount`, `handCards`), and nothing can play or take it. */
  private setCardAside(seat: SeatState, cardId: CardInstanceId): void {
    const at = seat.hand.findIndex((c) => c.id === cardId);
    const [card] = at < 0 ? [] : seat.hand.splice(at, 1);
    if (!card) throw new Error(`card not in hand: ${cardId}`);
    seat.setAside = { card, at };
    this.emit({ type: "CardSetAside", seat: seat.id });
  }

  /** The card that this play or action set aside goes back in its place,
   *  unplayed. Nothing to do once it has been played. */
  private returnSetAside(seatId: SeatId, params: Readonly<Record<string, string>> | undefined): void {
    const seat = getSeat(this.state, seatId);
    if (!seat.setAside || params?.[CALLS] !== CALLS_ASIDE + seat.setAside.card.id) return;
    seat.hand = handCards(seat);
    delete seat.setAside;
    this.emit({ type: "SetAsideReturned", seat: seatId });
  }

  /** The context a minion's referendum choices are asked in. */
  private callingContext(seat: SeatId, minion: MinionId): PlayContext {
    return {
      state: this.state,
      seat,
      turnSeat: this.turnSeat(),
      window: "turn.minion",
      action: this.action(),
      blockAttempt: null,
      inBlockAttempt: false,
      combat: null,
      pendingCard: null,
      referendum: null,
      registry: this.registry,
      callingFor: minion,
    };
  }

  /** The ways that `ctx.callingFor` can play this political action card
   *  through another card's action. "Requirements and cost apply"
   *  [ANK 20220704], and so does a limit on playing the card at all. */
  private playsThrough(card: CardInstance, ctx: PlayContext): LegalOption[] {
    const handler = this.registry[card.name];
    if (!handler?.isPoliticalAction || this.handCardBar(card, ctx.seat)) return [];
    return this.playsOf(handler, card, ctx).filter((o) => o.kind === "playCard" && !this.barOnPlay(handler, o));
  }

  /** The ways that `ctx.callingFor` can call the referendum of a card in
   *  play, whoever controls it. */
  private callsInPlay(ctx: PlayContext): Array<{ entry: PermanentInPlay; seat: SeatId; plays: LegalOption[] }> {
    return this.activeEntries().flatMap(({ entry, owner }) => {
      const plays = this.registry[entry.card.name]?.referendumOptions?.(entry, owner, ctx) ?? [];
      return plays.length > 0 ? [{ entry, seat: entry.controller ?? owner.seat, plays }] : [];
    });
  }

  /** What one of those ways costs, on top of the action's own cost. */
  private callCost(o: LegalOption, minion: MinionId, seat: SeatId): { blood: number; pool: number } {
    if (o.kind === "useEntryAction") return { blood: o.cost?.blood ?? 0, pool: o.cost?.pool ?? 0 };
    if (o.kind !== "playCard") return { blood: 0, pool: 0 };
    const version = playedVersion(this.handler(o.name), o.params);
    const price = this.priceOf(
      version,
      o.mode,
      o.params["variant"],
      findMinion(this.state, minion),
      null,
      seat,
      version.printedXBlood?.(o.mode, o.params) ?? 0,
      false,
      true,
    );
    return {
      blood: price.blood + Number(o.params["xBlood"] ?? "0"),
      pool: price.pool + Number(o.params["xPool"] ?? "0"),
    };
  }

  /** `PlayContext.referendumsFor`: "a referendum listed on a political action
   *  card in your hand … or allowed by an effect in play". Not a card stored
   *  in play, which is only played "as if from hand" [ANK 20201029]. */
  private referendumsFor(seat: SeatId, minion: MinionId): ReferendumCall[] {
    const ctx = this.callingContext(seat, minion);
    const out: ReferendumCall[] = [];
    const add = (call: Omit<ReferendumCall, "cost">): void => {
      const costs = call.plays.map((o) => this.callCost(o, minion, seat));
      const cost = costs.reduce((a, b) => (b.blood + b.pool < a.blood + a.pool ? b : a), costs[0]!);
      out.push({ ...call, cost });
    };
    const named = new Set<string>();
    for (const card of getSeat(this.state, seat).hand) {
      // Two copies of a card are one choice.
      if (named.has(card.name)) continue;
      named.add(card.name);
      const plays = this.playsThrough(card, ctx);
      if (plays.length > 0) add({ calls: CALLS_ASIDE + card.id, name: card.name, plays });
    }
    for (const c of this.callsInPlay(ctx)) {
      add({ calls: CALLS_IN_PLAY + c.entry.card.id, name: c.entry.card.name, inPlayOf: c.seat, plays: c.plays });
    }
    return out;
  }

  /** The ways to call the referendum that this action chose, asked again as
   *  the action succeeds. Null for an action that chose none, or whose card
   *  has been played. None at all is "no referendum": the card can't be paid
   *  for or isn't allowed any more (docs/laibon-design.md §5 question 20). */
  private chosenPlays(af: ActionFrame): LegalOption[] | null {
    const calls = af.card?.params[CALLS];
    if (calls === undefined || af.referendumSource) return null;
    const ctx = this.callingContext(af.actingSeat, af.acting);
    const aside = getSeat(this.state, af.actingSeat).setAside?.card;
    if (aside && calls === CALLS_ASIDE + aside.id) return this.playsThrough(aside, ctx);
    return this.callsInPlay(ctx)
      .filter((c) => calls === CALLS_IN_PLAY + c.entry.card.id)
      .flatMap((c) => c.plays);
  }

  /**
   * The action has succeeded, so the chosen card is played, or the effect in
   * play is used. The card pays its own cost, which isn't the action's (no
   * Ravnos Carnival) [LSJ 20091021], with X chosen now [LSJ 20100819], and is
   * replaced. Nobody can cancel it as it's played [LSJ 20090113-3], so it has
   * no as-played window.
   */
  private playChosen(af: ActionFrame, o: LegalOption): void {
    const through = af.card!.instance.name;
    const cost = this.callCost(o, af.acting, af.actingSeat);
    if (o.kind === "useEntryAction") {
      const entry = this.findPermanent(o.source);
      this.registry[entry.card.name]?.noteReferendumCalled?.(entry);
      af.referendumSource = { cardName: entry.card.name, cardInstanceId: o.source, fromCardInPlay: true, through };
      this.payCallCost(af, cost);
      return;
    }
    const seat = getSeat(this.state, af.actingSeat);
    const card = seat.setAside?.card;
    if (o.kind !== "playCard" || !card || card.id !== o.card) throw new Error(`${through}: no card set aside`);
    delete seat.setAside;
    const handler = this.handler(card.name);
    const variant = o.params["variant"];
    this.emit({
      type: "CardPlayed",
      cardId: card.id,
      name: card.name,
      seat: seat.id,
      minion: af.acting,
      mode: o.mode,
      ...(variant !== undefined ? { variant } : {}),
      ...(playedByHand(o.params) ? { byHand: true as const } : {}),
      through,
    });
    this.noteCardPlayedInCombat(seat.id);
    this.notifyCardPlayed(card, seat.id, {
      mode: o.mode,
      ...(variant !== undefined ? { variant } : {}),
      minion: af.acting,
    });
    af.referendumSource = { cardName: card.name, cardInstanceId: card.id, through, params: { ...o.params } };
    this.consumeOncePlayCostMods(handler, o.mode, variant, af.acting, seat.id, true);
    this.payCallCost(af, cost);
    const types = typesAsPlayed(this.state, handler.costTypes?.(o.mode, variant) ?? [], af.acting);
    this.scheduleReplacement({
      seat: seat.id,
      cardId: card.id,
      handler,
      fromHand: true,
      // It has no action of its own, as for any card that another one plays
      // [LSJ 20080702-2].
      noOwnAction: true,
      delayedByAction: types.some((t) => af.delayReplaceTypes.includes(t)),
      by: {
        minion: af.acting,
        acting: true,
        types: [...types],
        requires: [...(handler.requiresDisciplines?.(o.mode, variant) ?? [])],
      },
    });
    // The referendum decides where a held card goes (a title, a Crusade), as
    // when it's played itself. Every other one is burned now (p. 27).
    if (!handler.holdsCardForReferendum) {
      this.emit({ type: "CardBurned", cardId: card.id, name: card.name, seat: seat.id });
    }
  }

  private payCallCost(af: ActionFrame, cost: { blood: number; pool: number }): void {
    if (cost.blood > 0) this.emit({ type: "BloodBurned", minion: af.acting, amount: cost.blood });
    if (cost.pool > 0) this.emit({ type: "PoolBurned", seat: af.actingSeat, amount: cost.pool });
  }

  /**
   * A successful political action's referendum is coming. First the
   * impulse "if a political action is successful, BEFORE THE REFERENDUM"
   * (Yawp Court). `settle` calls the referendum when that window closes.
   * Returns whether a referendum is coming at all.
   * docs/hand-rush-design.md §5.3
   *
   * ALWAYS OPENED (shape A, docs/meialua-ideas-design.md §2.2): opening it
   * only when some seat could use it told the table that somebody held a
   * card for it. Measured at about one pass per player per game.
   */
  private beginReferendum(af: ActionFrame): boolean {
    // "That card is considered 'played' when the action reaches successful
    // resolution" [ANK 20220704]: before the window below, because the
    // referendum that's coming is that card's. With more than one way to play
    // it, its Methuselah is asked, and `settle` takes that answer first.
    const plays = this.chosenPlays(af);
    if (plays?.length === 0) {
      this.emit({ type: "ReferendumNotCalled", actionId: af.actionId, seat: af.actingSeat });
      return false;
    }
    if (plays && plays.length > 1) {
      this.raiseChoice({
        seat: af.actingSeat,
        cardName: af.card!.instance.name,
        cardId: af.card!.instance.id,
        key: CALL_VERSION,
      });
    } else if (plays) this.playChosen(af, plays[0]!);
    else if (!this.referendumSourceOf(af)) return false;
    af.step = "beforeReferendum";
    cycleRewind(af.cycle);
    return true;
  }

  /**
   * A successful political action calls its referendum (p. 27) — the terms
   * are chosen only now, the one exception to details-at-announcement
   * (p. 25). Pushed with the action frame STILL ON THE STACK, at step
   * `referendum`: the referendum is "the part of a political action"
   * (p. 43), so what is printed for after action resolution, the
   * replacement draws and the end of any wake all wait for it. Until
   * 0.11.61 it was pushed in `finishAction`, after the pop, and all of
   * those came first (docs/hand-rush-design.md §5.3).
   *
   * The source is either the political action card itself, or a card in
   * play that granted the action ("vampires can call a referendum to burn
   * this card") — which has no `af.card` at all, so the old gate could
   * never see it (docs/pool-drain-design.md §6).
   *
   * Callers have already checked that the action succeeded. Returns
   * whether a referendum was pushed.
   */
  private callReferendum(af: ActionFrame): boolean {
    const refSource = this.referendumSourceOf(af);
    if (!refSource && af.card?.params[CALLS] !== undefined) {
      // The card became unplayable while its version was being chosen.
      this.emit({ type: "ReferendumNotCalled", actionId: af.actionId, seat: af.actingSeat });
    }
    if (refSource) {
      const cardName = refSource.cardName;
      // A card played by hand calls its by-hand version's referendum. A
      // card in play that calls one is always the built card. One played
      // through another card has its own play's params.
      const params = refSource.through === undefined ? af.card?.params : refSource.params;
      const byHand = refSource.fromCardInPlay !== true && playedByHand(params);
      const version = byHand ? playedVersion(this.handler(cardName), params) : this.handler(cardName);
      this.emit({
        type: "ReferendumCalled",
        actionId: af.actionId,
        seat: af.actingSeat,
        cardName,
      });
      const refFrame: ReferendumFrame = {
        kind: "referendum",
        actionId: af.actionId,
        caller: af.actingSeat,
        cardName,
        cardInstanceId: refSource.cardInstanceId,
        variant: "political",
        ...(refSource.fromCardInPlay ? { fromCardInPlay: true } : {}),
        ...(refSource.through !== undefined ? { calledThrough: refSource.through } : {}),
        ...(byHand ? { byHand: true as const } : {}),
        ...(this.handler(cardName)?.referendumRequiresTitle?.(refSource.fromCardInPlay === true)
          ? { requiresTitledCaller: true as const }
          : {}),
        bloodHuntTarget: null,
        callingMinion: af.acting,
        voteGrants: {},
        // What this referendum does to pool, declared by the card's
        // referendum primitive. Read HERE, once, rather than on every
        // view: the handler is already in hand at this line.
        ...(version.referendumEffect ? { effectKind: version.referendumEffect } : {}),
        ...(version.referendumSeats ? { seatMap: version.referendumSeats } : {}),
        step: "terms",
        terms: {},
        votes: [],
        usedSources: [],
        cycle: newCycle(sequencingOrder(this.state, af.actingSeat, [])),
        // The referendum is part of the action, so what was played before
        // it still counts against "once per action" (p. 24).
        played: af.played.map((p) => ({ minion: p.minion, card: p.card })),
      };
      // "The FIRST referendum a SABBAT vampire you control calls on this
      // turn passes automatically" (Día de los Muertos) — consumed here,
      // so a second referendum the same turn polls normally.
      const callerSeat = getSeat(this.state, af.actingSeat);
      const caller = findMinion(this.state, af.acting);
      const grant = callerSeat.autoPassReferendum;
      // The granting CARD's condition rides on the grant; the engine only
      // asks whether it is met. Día de los Muertos names a sect, the two
      // wave-21 cards do not.
      if (grant && (grant.sect === undefined || caller?.sect === grant.sect)) {
        delete callerSeat.autoPassReferendum;
        refFrame.autoPass = true;
      }
      // "The next referendum called by ANY VAMPIRE" (Charming Lobby), whoever
      // controls it [PIB 20110719]. Not a blood hunt, which no vampire calls
      // [TOM 19950921] and which never comes here. This referendum is also
      // "the next" one for the caller's own grant above, so it uses up both:
      // each names one referendum, and neither waits for another.
      if (this.state.nextReferendumAutoPasses) {
        this.emit({ type: "NextReferendumAutoPassSet", on: false });
        refFrame.autoPass = true;
      }
      this.state.frames.push(refFrame);
      af.step = "referendum";
      // A card may seed per-seat bonus votes for this referendum ("each
      // Malkavian gets +1 vote", p. 28) before polling begins.
      this.handler(cardName).referendumSetup?.(refFrame, this.state);
      // …and what the card that called it adds (Charming Lobby).
      if (refSource.through !== undefined && af.card) {
        const calling = playedVersion(this.handler(refSource.through), af.card.params);
        calling.callsReferendum?.(refFrame, af.card.mode, this);
      }
      return true;
    }
    return false;
  }

  // -- decision building ----------------------------------------------------

  decision(): DecisionPoint | null {
    return this.decide(true);
  }

  /** Why the deciding seat's hand cards have no option, while a decision
   *  is being built. Opened AFTER `settle()`, so the predicates that decide
   *  whether a window opens record nothing; null everywhere else.
   *  docs/meialua-ideas-design.md §4.6.1 */
  private refusals: RefusalSink | null = null;

  /** `choose` validates against a decision and needs no reasons. */
  private decide(withReasons: boolean): DecisionPoint | null {
    this.settle();
    this.refusals = withReasons ? new RefusalSink() : null;
    try {
      return this.decisionAfterSettle();
    } finally {
      this.refusals = null;
    }
  }

  private decisionAfterSettle(): DecisionPoint | null {
    const top = this.top();
    if (!top) return null;

    switch (top.kind) {
      case "turn":
        return this.turnDecision(top);
      case "action": {
        const window: WindowId =
          top.step === "announce"
            ? "action.announce"
            : top.step === "afterResolution"
              ? "action.afterResolution"
              : top.step === "beforeReferendum"
                ? "action.beforeReferendum"
                : top.step === "afterBlockCombat"
                  ? "action.afterBlockCombat"
                  : top.step === "afterDiablerie"
                    ? "action.afterDiablerie"
                    : "action.effects";
        const seat = cycleSeat(top.cycle);
        if (top.step === "afterBlockCombat" || top.step === "afterDiablerie") {
          // CARDS only: an in-play ability that does not read its window
          // (Gathii's reveal reads only "during an action he performs")
          // must not leak into a window opened for one card family.
          return this.dp(seat, window, [passOption(), ...this.handlerOptions(seat, window)]);
        }
        if (top.bleedBoonApplied && top.step === "C") {
          // "Only modifiers and reactions that can be played 'when the
          // action/bleed would be successful' can be played after Major Boon
          // is played or burned" [LSJ 20090205] — so not a redirect, not a
          // second boon [LSJ 19990218], not a reduction. One filter here
          // rather than a clause in every enumerator that could otherwise
          // fire. docs/boons-design.md §3
          return this.dp(seat, window, [
            passOption(),
            ...this.keepOptions(
              this.handlerOptions(seat, window),
              (o) =>
                o.kind === "playCard" &&
                this.registry[o.name]?.playableWhenActionWouldSucceed?.(o.mode, o.params["variant"]) === true,
              { code: "barred", detail: "Major Boon" },
            ),
          ]);
        }
        return this.dp(seat, window, [
          passOption(),
          ...this.handlerOptions(seat, window),
          ...this.abilityOptionsFor(seat, window),
          // The action has succeeded: nobody is blocking it any more.
          ...(top.step === "afterResolution" || top.step === "beforeReferendum"
            ? []
            : [...this.burnForBleedOptions(seat), ...this.blockOptions(top, seat)]),
        ]);
      }
      case "blockAttempt": {
        const seat = cycleSeat(top.cycle);
        return this.dp(seat, "action.effects", [
          passOption(),
          ...this.cancelBlockOptions(top, seat),
          ...this.burnForInterceptOptions(top, seat),
          ...this.penaltyBurnOptions(top, seat),
          ...this.burnForBleedOptions(seat),
          ...this.handlerOptions(seat, "action.effects"),
          ...this.abilityOptionsFor(seat, "action.effects"),
        ]);
      }
      case "cardPlay": {
        const seat = cycleSeat(top.cycle);
        return this.dp(seat, "card.asPlayed", [
          passOption(),
          ...this.payToCancelOptions(top, seat),
          ...this.handlerOptions(seat, "card.asPlayed"),
          // Cards IN PLAY that are themselves cancels (Meditative Grove).
          // `abilityOptionsFor` admits only handlers that opt in here.
          ...this.abilityOptionsFor(seat, "card.asPlayed"),
        ]);
      }
      case "combat":
        return this.combatDecision(top);
      case "referendum": {
        if (top.step === "terms") {
          // settle() guarantees at least one term option here.
          const terms =
            this.handler(top.cardName).referendumTerms?.(top, this.state) ?? [];
          // WHAT EACH CHOICE WOULD DO, backfilled centrally so no handler
          // has to remember. The caller used to answer this decision in
          // offered order — a bot that landed Parity Shift chose its
          // victim by coin flip (docs/ai-referendum-terms-design.md §1).
          const seatMap = top.seatMap;
          return this.dp(
            top.caller,
            "referendum.terms",
            seatMap
              ? terms.map((o) =>
                  o.kind === "chooseTerms"
                    ? { ...o, perSeat: resolvePerSeat(o.params, seatMap) }
                    : o,
                )
              : terms,
          );
        }
        const seat = cycleSeat(top.cycle);
        if (top.step === "afterResolution") {
          // The vote is over: no more vote sources, only the cards that
          // answer a passed referendum.
          return this.dp(seat, "referendum.afterResolution", [
            passOption(),
            ...this.notPlayedTwice(top, this.handlerOptions(seat, "referendum.afterResolution")),
            ...this.abilityOptionsFor(seat, "referendum.afterResolution"),
          ]);
        }
        // Whether the outcome is already settled, computed ONCE for the
        // decision and stamped onto each vote so an agent does not pay a
        // toll into a referendum it cannot affect. Derived on every read
        // rather than stored: a referendum stops being decided the moment
        // somebody grants votes (docs/ai-vote-economy-design.md).
        const decided = this.referendumDecided(top, seat);
        return this.dp(seat, "referendum.polling", [
          passOption("Done voting"),
          ...this.pollingOptions(top, seat).map((o) =>
            o.kind === "castVote" && decided ? { ...o, decided } : o,
          ),
          // Vote-granting cards and location abilities (p. 28).
          ...this.notPlayedTwice(
            top,
            this.notInBloodHunt(top, this.handlerOptions(seat, "referendum.polling")),
          ),
          ...this.abilityOptionsFor(seat, "referendum.polling"),
        ]);
      }
      case "choice": {
        // One seat answers, immediately; no impulse cycle (design §3).
        const opts = this.choiceOptionsFor(top);
        return this.dp(top.seat, "choice", [
          ...opts,
          ...(top.optional ? [passOption("Decline")] : []),
        ]);
      }
      case "secret": {
        // One seat at a time, as every decision (principle 3); nobody may
        // decline. `secret` marks the option so a search agent answers by
        // policy instead of simulating a pick it cannot see the other
        // side of. docs/malkavian-design.md §15.2
        const seat = secretSeat(top);
        if (seat === null) throw new Error("secret frame with every answer in");
        return this.dp(
          seat,
          "choice",
          (top.answers[seat] ?? []).map((answer) => ({
            id: `choice:${top.cardName}:${top.cardId}:${top.key}:${answer}`,
            kind: "answerChoice" as const,
            label: `${top.cardName}: choose ${answer} (secretly)`,
            params: { answer, secret: "1", ...this.secretHints(top, seat) },
          })),
        );
      }
      case "oust": {
        const seat = cycleSeat(top.cycle);
        const who = this.oustVictims().join(", ");
        return this.dp(seat, "oust", [
          passOption(`Let ${who} be ousted`),
          ...this.handlerOptions(seat, "oust"),
        ]);
      }
      case "torpor": {
        const seat = cycleSeat(top.cycle);
        const who = this.state.seats
          .flatMap((s) => s.minions)
          .filter((m) => m.torporPending)
          .map((m) => m.name)
          .join(", ");
        return this.dp(seat, "torpor", [
          passOption(`Let ${who} go to torpor`),
          ...this.handlerOptions(seat, "torpor"),
        ]);
      }
      case "burning": {
        const seat = cycleSeat(top.cycle);
        const name = findMinion(this.state, top.minion)?.name ?? "the vampire";
        return this.dp(seat, "burning", [
          passOption(`Let ${name} be burned`),
          ...this.handlerOptions(seat, "burning"),
        ]);
      }
      case "diablerieOffer": {
        const victim = getMinion(this.state, top.victim);
        const diablerist = getMinion(this.state, top.diablerist);
        return this.dp(top.offerSeat, "diablerie.offer", [
          {
            id: `diablerize:offer:${top.diablerist}:${top.victim}`,
            kind: "diablerizeOffer",
            label: `${diablerist.name}: diablerise ${victim.name}`,
          },
          passOption("Decline diablerie"),
        ]);
      }
    }
  }

  /** True on a throwaway copy that `announcesBarredDirected` drives: the
   *  copy answers unfiltered, and the caller does the recursion. */
  private speculating = false;

  /** A copy of the game to try something on. The logs only ever grow, so the
   *  copy gets its own lists of the same entries, as the search's copy does
   *  (src/ai/search.ts). */
  private trialCopy(): VtesEngine {
    const { eventLog, commandLog, ...rest } = this.state;
    return new VtesEngine(
      { ...structuredClone(rest), eventLog: [...eventLog], commandLog: [...commandLog] },
      this.registry,
      this.buildRegistry,
    );
  }

  /**
   * "A slave cannot perform a directed action if their controller does not
   * control a ready member of the specified clan" (p. 41), and "she cannot
   * take directed actions" (Rabbat): `directedActionsBarred`.
   *
   * Whether an option announces a DIRECTED action is decided at
   * announcement, from parameters each of three announcing paths reads its
   * own way (a bleed, a seat target, a rush whose target belongs to
   * someone else). Re-deriving that here would be a second copy of the
   * rule, and one question asked in two places drifts. So each candidate
   * is TRIED on a copy of the engine (state is serializable, the RNG
   * seeded) and dropped if the copy announces a directed action by a
   * barred minion. A pre-play question that comes first is followed: the
   * option stays if any answer leads somewhere legal. A basic action says
   * what it targets, so `builtInDirected` answers for it without a copy.
   *
   * Asked only before an action is announced, on the turn seat's minion
   * phase, when it controls a barred minion that could act, so a table with
   * none pays nothing. docs/hand-play-design.md §9.7
   */
  private withoutBarredDirectedActions(seat: SeatId, options: LegalOption[]): LegalOption[] {
    if (this.speculating) return options;
    const tf = this.state.frames[0];
    if (tf?.kind !== "turn" || tf.phase !== "minion" || tf.seat !== seat) return options;
    if (this.state.frames.some((f) => f.kind === "action")) return options;
    const barred = new Set(
      getSeat(this.state, seat)
        .minions.filter((m) => canAct(m) && directedActionsBarred(this.state, m))
        .map((m) => m.id),
    );
    if (barred.size === 0) return options;
    const slaves = [...barred].every((id) => slaveBarred(this.state, getMinion(this.state, id)));
    return this.keepOptions(
      options,
      (o) => {
        if (o.kind === "pass" || o.kind === "endMinionPhase") return true;
        // An option naming its acting minion names a free one: nothing to try.
        const actor =
          o.kind === "takeAction" || o.kind === "useEntryAction" || o.kind === "playCard" ? o.minion : null;
        if (actor !== null && !barred.has(actor)) return true;
        if (o.kind === "takeAction") return !this.builtInDirected(seat, o.action, o.targetMinion ?? null);
        return !this.announcesBarredDirected(o.id, seat, 0);
      },
      {
        code: "barred",
        detail: slaves ? "a slave with no ready member of its clan" : "a minion that can't take directed actions",
      },
    );
  }

  /** Does choosing this option, on a copy, announce a directed action by a
   *  barred minion — on every path through the questions it raises first? */
  private announcesBarredDirected(optionId: string, seat: SeatId, depth: number): boolean {
    const copy = this.trialCopy();
    copy.speculating = true;
    const from = copy.state.eventLog.length;
    const announced = (): Extract<GameEvent, { type: "ActionAnnounced" }> | undefined => {
      for (const ev of copy.state.eventLog.slice(from)) if (ev.type === "ActionAnnounced") return ev;
      return undefined;
    };
    try {
      copy.choose(optionId);
      // An action card is announced once its as-played period is over (p. 7),
      // so here nobody cancels it.
      while (!announced() && copy.decision()?.window === "card.asPlayed") copy.choose("pass");
    } catch {
      return false;
    }
    const ev = announced();
    if (ev) {
      const m = findMinion(copy.state, ev.acting);
      return ev.directed && m !== null && directedActionsBarred(copy.state, m);
    }
    // No action yet: a question the same seat answers first (a pre-play
    // pick). Follow it a few levels; past that, keep the option.
    if (depth >= 3 || copy.state.frames[copy.state.frames.length - 1]?.kind !== "choice") return false;
    const next = copy.decision();
    if (!next || next.seat !== seat || next.options.length === 0) return false;
    return next.options.every((o) => copy.announcesBarredDirected(o.id, seat, depth + 1));
  }

  private dp(seat: SeatId, window: WindowId, options: LegalOption[]): DecisionPoint {
    options = this.withoutBarredDirectedActions(seat, options);
    const dp: DecisionPoint = { seq: this.state.decisionSeq, seat, window, options };
    const sink = this.refusals;
    if (!sink) return dp;
    // A hand card is named by a play, a discard or a burn-option discard;
    // every other hand card of the deciding seat gets its reason (§4.6.1).
    const named = new Set<string>();
    // The versions each card is offered at (§4.6.2).
    const offered = new Map<string, Set<string>>();
    for (const o of options) {
      // The built versions only: a by-hand play of one doesn't explain, or
      // hide, why the built one isn't offered, so a card with nothing but
      // by-hand plays keeps its reason
      // (docs/hand-play-built-cards-design.md §8).
      if (o.kind === "playCard" && playedByHand(o.params)) continue;
      if (o.kind === "playCard" || o.kind === "discard" || o.kind === "burnOptionDiscard") {
        named.add(o.card);
      }
      if (o.kind !== "playCard" || o.mode === null) continue;
      let versions = offered.get(o.card);
      if (!versions) offered.set(o.card, (versions = new Set()));
      versions.add(versionKey(o.mode, o.params["variant"]));
    }
    const unplayable: Record<string, Refusal> = {};
    let any = false;
    const modeRefusals: Record<string, Record<string, Refusal>> = {};
    let anyMode = false;
    for (const c of getSeat(this.state, seat).hand) {
      const versions = offered.get(c.id);
      const why = versions ? sink.versionsRefused(c.id, versions) : null;
      if (why) {
        modeRefusals[c.id] = why;
        anyMode = true;
      }
      if (named.has(c.id)) continue;
      unplayable[c.id] = sink.reasonFor(c.id);
      any = true;
    }
    if (any) dp.unplayable = unplayable;
    if (anyMode) dp.modeRefusals = modeRefusals;
    return dp;
  }

  /** A filter over card options at a call site: each hand card it drops
   *  ENTIRELY gets the filter's reason, which replaces the gates' — the
   *  gates let it through (docs/meialua-ideas-design.md §4.6.1). */
  private keepOptions(
    options: LegalOption[],
    keep: (o: LegalOption) => boolean,
    r: Refusal,
  ): LegalOption[] {
    const out = options.filter(keep);
    const sink = this.refusals;
    if (sink && out.length !== options.length) {
      // The built plays only, as in `dp`.
      const cards = (from: LegalOption[]) =>
        new Set(from.flatMap((o) => (o.kind === "playCard" && !playedByHand(o.params) ? [o.card] : [])));
      const kept = cards(out);
      for (const card of cards(options)) if (!kept.has(card)) sink.set(card, r);
    }
    return out;
  }

  /** A site that never asks the hand: give the reason to each hand card
   *  `which` picks, so it does not read as "not this window". */
  private refuseHand(seat: SeatId, which: (h: CardHandler) => boolean, r: Refusal): void {
    const sink = this.refusals;
    if (!sink) return;
    for (const c of getSeat(this.state, seat).hand) {
      const h = this.registry[c.name];
      if (h && which(h)) sink.record(c.id, r);
    }
  }

  private turnDecision(tf: TurnFrame): DecisionPoint {
    const between = tf.betweenActions ? this.nextBetweenActionsSeat(tf) : null;
    if (between !== null) {
      return this.dp(between, "turn.betweenActions", [
        ...this.abilityOptionsFor(between, "turn.betweenActions"),
        passOption(),
      ]);
    }
    switch (tf.phase) {
      case "unlock": {
        // Reachable when this seat holds the Edge or has unlock-phase
        // permanent abilities (Vessel) — then other seats with "during
        // any Methuselah's unlock phase" abilities (Homunculus).
        const edgeNeeded = this.state.edge === tf.seat && !tf.edgeDone;
        const ownAbilities = tf.unlockAbilitiesDone
          ? []
          : this.unlockWindowOptions(tf.seat);
        // "Announce your intent to withdraw during your unlock phase"
        // (p. 38). Offered only while it is actually available, so a
        // player is never shown a button that cannot work.
        const mayWithdraw = this.canAnnounceWithdrawal(tf.seat) && !tf.unlockAbilitiesDone;
        if (edgeNeeded || ownAbilities.length > 0 || mayWithdraw) {
          const options: LegalOption[] = [];
          if (mayWithdraw) {
            options.push({
              id: "withdraw",
              kind: "announceWithdrawal",
              label: "Announce a withdrawal from the game",
            });
          }
          if (edgeNeeded) {
            options.push({
              id: "edge:gain",
              kind: "gainEdgePool",
              label: "Gain 1 pool from the Edge",
            });
          }
          options.push(...ownAbilities);
          options.push(passOption("End unlock phase"));
          return this.dp(tf.seat, "turn.unlock", options);
        }
        const other = this.nextUnlockAbilitySeat(tf);
        if (other === null) throw new Error("unlock decision with nothing to decide");
        return this.dp(other, "turn.unlock", [
          ...this.unlockWindowOptions(other),
          passOption("Decline"),
        ]);
      }
      case "master":
        if (tf.masterActionsLeft <= 0) {
          this.refuseHand(
            tf.seat,
            (h) => (h.costTypes?.(null, undefined) ?? []).includes("master"),
            { code: "limit", detail: "no master phase action left" },
          );
        }
        return this.dp(tf.seat, "turn.master", [
          passOption("End master phase"),
          // Master cards are only offered while an action remains;
          // in-play abilities (Blood Doll, The Barrens) are free.
          ...(tf.masterActionsLeft > 0
            ? this.handlerOptions(tf.seat, "turn.master")
            : []),
          ...(tf.masterActionsLeft > 0 ? this.redListMarkOptions(tf) : []),
          ...this.abilityOptionsFor(tf.seat, "turn.master"),
        ]);
      case "minion":
        return this.dp(tf.seat, "turn.minion", this.minionPhaseOptions(tf));
      case "influence":
        return this.dp(tf.seat, "turn.influence", [
          ...this.influenceOptions(tf),
          ...this.abilityOptionsFor(tf.seat, "turn.influence"),
        ]);
      case "discard": {
        const options: LegalOption[] = [passOption("End discard phase")];
        // "You receive by default one discard phase action… Discard phase
        // actions not used are lost" (p. 37) — one discard unless an
        // effect granted more (Powerbase: Los Angeles).
        // "Each Methuselah must pay an ADDITIONAL POOL to use a discard
        // phase action to discard a card" (Camarilla Threat). Asked at
        // the option gate and again where it is paid — the pair
        // docs/play-cost-design.md §3 says must not drift. Paying the last
        // pool is legal and ousts the payer (p. 44; owner, 2026-12-05).
        const discardTax = this.tableStatic("discardActionPoolTax");
        if (
          (tf.discardActionsLeft ?? 1) > 0 &&
          (discardTax === 0 || getSeat(this.state, tf.seat).pool >= discardTax)
        ) {
          for (const card of getSeat(this.state, tf.seat).hand) {
            options.push({
              id: `discard:${card.id}`,
              kind: "discard",
              label:
                discardTax > 0
                  ? `Discard ${card.name} (${discardTax} pool)`
                  : `Discard ${card.name}`,
              card: card.id,
            });
          }
        }
        // "…can burn 1 blood during your next discard phase to unlock"
        // (Fiendish Tongue). A built-in, because the card that granted it
        // was burnt at resolution and there is nothing in play to enumerate
        // from. It does NOT consume the discard phase action: the card does
        // not say "discard phase action" (docs/last-buildable-design.md §1).
        for (const m of getSeat(this.state, tf.seat).minions) {
          // No "ready" printed (tremere-antitribu §6.7).
          if (!m.locked) continue;
          // Antonio Delgado's costs nothing, so with both he is asked for
          // that one.
          const free = m.discardPhaseUnlockFree === true;
          if (!free && (!m.discardPhaseUnlock || m.blood < 1)) continue;
          options.push({
            id: `unlock:discard:${m.id}`,
            kind: "burnForUnlock",
            label: free ? `Unlock ${m.name}` : `${m.name}: burn 1 blood to unlock`,
            minion: m.id,
          });
        }
        // EVENTS: "you may use a discard phase action to put an event
        // card into play" (p. 37). Hand cards are enumerated in the
        // master window and had never been enumerated here, because
        // until events there was nothing in hand to play in this phase.
        options.push(...this.handlerOptions(tf.seat, "turn.discard"));
        options.push(...this.abilityOptionsFor(tf.seat, "turn.discard"));
        return this.dp(tf.seat, "turn.discard", options);
      }
    }
  }

  /**
   * "Any Methuselah may use a master phase action to mark a Red List minion
   * for the current turn. Any ready vampire they control may enter combat
   * with a marked Red List minion" (p. 41). Only another Methuselah's
   * minion is offered: the combat is a Ⓓ action, which cannot be directed
   * at your own minion, so marking your own spends a master phase action
   * on nothing (docs/futile-options-design.md). The action itself is
   * `redListRushOptions`.
   */
  private redListMarkOptions(tf: TurnFrame): LegalOption[] {
    const out: LegalOption[] = [];
    for (const s of this.state.seats) {
      if (s.ousted || s.id === tf.seat) continue;
      for (const m of s.minions) {
        if (!isRedList(m) || tf.redListMarked?.includes(m.id)) continue;
        out.push({ id: `redlist:mark:${m.id}`, kind: "markRedList", label: `Mark ${m.name} (Red List)`, minion: m.id });
      }
    }
    return out;
  }

  /**
   * "Any ready vampire they control may enter combat with a marked Red List
   * minion as a +1 stealth Ⓓ action that costs 1 blood. Each vampire can
   * perform this action only once each turn" (p. 41). A rule of the game, so
   * it's asked HERE, once for each vampire and marked minion, however that
   * minion came to be Red List: printed, played by hand, gained, or by a card
   * it bears. It rode on each Red List card before, and a minion with two
   * sources would have offered it twice. docs/red-list-design.md §8
   */
  private redListRushOptions(tf: TurnFrame): LegalOption[] {
    const out: LegalOption[] = [];
    const targets = (tf.redListMarked ?? []).flatMap((id) => {
      const t = findMinion(this.state, id);
      return t && isReady(t) ? [t] : [];
    });
    if (targets.length === 0) return out;
    for (const actor of getSeat(this.state, tf.seat).minions) {
      if (actor.kind !== "vampire" || !canAct(actor) || actor.blood < RED_LIST_RUSH_COST) continue;
      if (tf.redListActed?.includes(actor.id)) continue;
      for (const t of targets) {
        if (!rushTargetOk(this.state, actor, t, RED_LIST_RUSH_TARGET)) continue;
        if (untargetableBy(t, actor.controller, actor)) continue;
        out.push({
          id: `redlist:rush:${actor.id}:${t.id}`,
          kind: "useEntryAction",
          label: `${actor.name}: enter combat with ${t.name} (Red List)`,
          source: t.id,
          minion: actor.id,
          params: { target: t.id },
          rule: "redListRush",
          entersCombat: true,
          cost: { blood: RED_LIST_RUSH_COST },
        });
      }
    }
    return out;
  }

  /** In-play activated/phase abilities available to `seat` right now.
   *  Never inside the as-played period (only cancels and wakes there,
   *  p. 7). */
  /**
   * The unlock-phase window for `seat`: its "during (any) Methuselah's
   * unlock phase" abilities on cards in play, plus the BURN OPTION (p. 17)
   * on cards in HAND — "a Methuselah who does not control a minion who
   * meets the requirements of this card … may discard it during ANY
   * Methuselah's unlock phase and replace it. Each Methuselah is limited
   * to one such discard each unlock phase." One helper for every site
   * that asks, so the turn seat and the other seats cannot drift.
   * docs/burn-option-design.md
   */
  private unlockWindowOptions(seat: SeatId): LegalOption[] {
    const out = this.abilityOptionsFor(seat, "turn.unlock");
    const tf = this.state.frames[0];
    // "You may choose the order in which these effects take place" (p. 17): a
    // counter's own effect waits for the end of the phase, and so does what a
    // card does to its bearer, so each is offered here only when something
    // else is there to put it before.
    // docs/sabbat-clans-design.md §8
    if (tf?.kind === "turn" && tf.seat === seat && !tf.unlockAbilitiesDone) {
      const counters = this.unaskedSeatCounters(tf);
      const upkeeps = this.untakenUpkeeps(tf);
      const others =
        out.length > 0 ||
        counters.length + upkeeps.length > 1 ||
        (this.state.edge === seat && !tf.edgeDone) ||
        this.canAnnounceWithdrawal(seat);
      for (const { entry, bearer } of others ? upkeeps : []) {
        out.push({
          id: `ability:${entry.card.name}:${entry.card.id}:now`,
          kind: "useAbility",
          label: `${entry.card.name}: resolve its effect on ${bearer.name} now`,
          source: entry.card.id,
          params: { act: "upkeepNow", minion: bearer.id },
        });
      }
      for (const name of others ? counters : []) {
        const card = getSeat(this.state, seat).counters![name]!.card;
        out.push({
          id: `ability:${card}:${seat}-${name}:now`,
          kind: "useAbility",
          label: `${card}: resolve your ${name} counter now`,
          source: `seatCounter:${name}`,
          params: { act: "seatCounterNow", card },
        });
      }
    }
    if (!tf || tf.kind !== "turn" || (tf.burnOptionUsed ?? []).includes(seat)) return out;
    for (const card of getSeat(this.state, seat).hand) {
      if (!this.registry[card.name]?.burnOptionDiscardable?.(this.state, seat)) continue;
      out.push({
        id: `burnOption:${card.id}`,
        kind: "burnOptionDiscard",
        label: `${card.name}: burn option — discard and replace`,
        card: card.id,
        seat,
      });
    }
    return out;
  }

  /** The counters on this turn's Methuselah that must still do something in
   *  this unlock phase (Deploy the Hand). Asked of the counter's card by
   *  name, as the card has left play. A Methuselah with no ready minion has
   *  nothing to choose, which the choice itself finds out. */
  private unaskedSeatCounters(tf: TurnFrame): string[] {
    return Object.entries(getSeat(this.state, tf.seat).counters ?? {})
      .filter(([name, c]) => this.registry[c.card]?.onSeatCounterUnlock && !tf.seatCountersAsked?.includes(name))
      .map(([name]) => name);
  }

  /** Raise one such counter's question, once a phase. */
  private askSeatCounter(tf: TurnFrame, name: string): void {
    (tf.seatCountersAsked ??= []).push(name);
    const card = getSeat(this.state, tf.seat).counters?.[name]?.card;
    if (card !== undefined) this.registry[card]?.onSeatCounterUnlock?.(tf.seat, name, this);
  }

  /** The cards on this turn's Methuselah's minions, whoever controls the
   *  card, that must still do something to their bearer in this unlock phase
   *  (Society of Leopold). Derived, so a card that moves here before its
   *  upkeep is taken owes it for its new bearer, and one that moves away owes
   *  nothing. docs/red-list-design.md §8 */
  private untakenUpkeeps(tf: TurnFrame): Array<{ entry: PermanentInPlay; bearer: MinionState }> {
    return getSeat(this.state, tf.seat).minions.flatMap((bearer) =>
      bearer.attached
        .filter((p) => this.registry[p.card.name]?.onBearerUpkeep && !tf.upkeepsTaken?.includes(p.card.id))
        .map((entry) => ({ entry, bearer })),
    );
  }

  /** Take one such upkeep, once a phase. */
  private takeUpkeep(tf: TurnFrame, cardId: CardInstanceId): void {
    const due = this.untakenUpkeeps(tf).find((u) => u.entry.card.id === cardId);
    if (!due) throw new Error(`no upkeep to take: ${cardId}`);
    (tf.upkeepsTaken ??= []).push(cardId);
    this.registry[due.entry.card.name]?.onBearerUpkeep?.(due.entry, due.bearer.id, this);
  }

  /** The context an in-play ability is asked in, for `seat` in `window`. */
  private abilityContext(seat: SeatId, window: WindowId): PlayContext {
    const blockAttempt = this.blockAttempt();
    return {
      state: this.state,
      seat,
      turnSeat: this.turnSeat(),
      window,
      action: this.action(),
      blockAttempt,
      inBlockAttempt: blockAttempt !== null,
      combat: this.combatFrame(),
      pendingCard: (() => {
        const top = this.top();
        return top && top.kind === "cardPlay" ? top : null;
      })(),
      referendum: this.referendumFrame(),
      registry: this.registry,
    };
  }

  private abilityOptionsFor(seat: SeatId, window: WindowId): LegalOption[] {
    // p. 7: only cancels and wakes live in the as-played period. A card in
    // play that IS a cancel (Meditative Grove) opts in per handler — the
    // `abilityAnySeat` shape, so the default stays right and the exception
    // is greppable. docs/blood-locations-design.md §6
    const asPlayed = window === "card.asPlayed";
    // No printed timing names the moment between two actions, so a card opts
    // in there too. docs/red-list-design.md §8
    const between = window === "turn.betweenActions";
    const optedOut = (h: CardHandler | undefined): boolean =>
      (asPlayed && !h?.abilityInAsPlayed) || (between && !h?.abilityBetweenActions);
    const ctx = this.abilityContext(seat, window);
    const options: LegalOption[] = [];
    // A counter on this Methuselah ("a Methuselah with a target counter …",
    // hand-play-design.md §13.2): asked of the counter's card by name, as the
    // card may have left play. Each one says which windows it's for.
    if (!asPlayed && !between) {
      for (const [name, c] of Object.entries(getSeat(this.state, seat).counters ?? {})) {
        options.push(...(this.registry[c.card]?.seatCounterOptions?.(seat, name, ctx) ?? []));
      }
    }
    // Every seat's cards in play, not just this one's: a card can offer an
    // ability to Methuselahs who do not control it ("during any unlock
    // phase, ANY ready vampire can burn 2 blood…" — Carver's Meat
    // Packing), the same way entryActionOptionsFor enumerates granted
    // actions across seats. `owner` is always the card's own controller,
    // so a card that means "you" still compares ctx.seat to it.
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      const foreign = s.id !== seat;
      for (const p of s.permanents) {
        const h = this.registry[p.card.name];
        // A card another Methuselah controls only reaches this seat if it
        // says so: abilities belong to the controller unless the card
        // opts in ("ANY ready vampire can…" — Carver's Meat Packing).
        if (foreign && !h?.abilityAnySeat) continue;
        if (optedOut(h)) continue;
        if (h?.abilityOptions) {
          options.push(
            ...h.abilityOptions(p, { seat: p.controller ?? s.id, minion: null }, ctx),
          );
        }
      }
      for (const m of s.minions) {
        for (const p of m.attached) {
          if (p.silenced) continue;
          const h = this.registry[p.card.name];
          if (foreign && !h?.abilityAnySeat) continue;
          if (optedOut(h)) continue;
          // A card ON the barred minion that required the Discipline is a
          // card they would be using (Powder of Rigidity, §4).
          if (this.bannedInCombat(m.id, p.card.name)) continue;
          if (h?.abilityOptions) {
            options.push(
              ...h.abilityOptions(p, { seat: p.controller ?? s.id, minion: m.id }, ctx),
            );
          }
        }
      }
    }
    return options;
  }

  /** Actions granted by cards in play, for the minion phase (rush design
   *  §2.5): each entry's handler enumerates; the engine owns announce. */
  private entryActionOptionsFor(seat: SeatId): LegalOption[] {
    const ctx: PlayContext = {
      state: this.state,
      seat,
      turnSeat: this.turnSeat(),
      window: "turn.minion",
      action: this.action(),
      blockAttempt: null,
      inBlockAttempt: false,
      combat: null,
      pendingCard: null,
      referendum: this.referendumFrame(),
      registry: this.registry,
    };
    // Every seat's cards in play are scanned, not just the acting seat's:
    // "Minions can burn this card as a Ⓓ action" is a grant from an
    // opponent's card to your minion (docs/granted-actions-design.md §4.4).
    // Each handler decides whom it grants to; `ctx.seat` is the acting
    // seat, `owner` the granting card's side.
    const options: LegalOption[] = [];
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        for (const p of m.attached) {
          const h = this.registry[p.card.name];
          if (h?.actionOptions) {
            options.push(...h.actionOptions(p, { seat: s.id, minion: m.id }, ctx));
          }
        }
      }
      for (const p of s.permanents) {
        const h = this.registry[p.card.name];
        if (h?.actionOptions) {
          options.push(...h.actionOptions(p, { seat: s.id, minion: null }, ctx));
        }
      }
    }
    return options;
  }

  /**
   * How many cards in this Methuselah's hand the given vampire could
   * play — Disciplines, clan, sect, title and capacity against every
   * card's own requirements (docs/richer-options-design.md §7).
   *
   * `modesPlayableBy` is the central query that already answers this per
   * card, added in `compileSpec` and backfilled for hand-rolled handlers,
   * so this is a count over an answer the engine already gives rather
   * than a second reading of the requirement lines.
   *
   * A card with no registered handler is not counted: an unimplemented
   * card cannot be played by anybody, so counting it would make every
   * candidate look equally good — empty for the wrong reason.
   */
  private playableFromHand(seat: SeatState, vampire: MinionState): number {
    let n = 0;
    for (const c of seat.hand) {
      const h = this.registry[c.name];
      if (!h) continue;
      if ((h.modesPlayableBy?.(vampire, false, true) ?? []).length > 0) n++;
    }
    return n;
  }

  /** Transfer spends per rulebook p. 36; influencing a full vampire out is
   *  free and available "at any time during this phase". */
  private influenceOptions(tf: TurnFrame): LegalOption[] {
    const seat = getSeat(this.state, tf.seat);
    const options: LegalOption[] = [passOption("End influence phase")];
    // "You cannot use transfers to move counters TO OR FROM your
    // uncontrolled minions" (King's Rising). It bars the two counter
    // transfers and nothing else: the crypt draw spends transfers without
    // moving a counter onto a minion, and influencing a full vampire out
    // is free (p. 36). docs/transfer-currency-design.md §3
    const barred = seat.permanents.some((p) => p.statics.barsUncontrolledTransfers);
    for (const u of seat.uncontrolled) {
      // A second copy of a vampire this Methuselah already has stays where
      // it is (p. 17) [LSJ 20040722]. Its transfers are ordinary ones: p. 36
      // says "a vampire in your uncontrolled region", and "you may wish to
      // have a second copy handy in case the first is burned" (p. 17).
      // docs/anarchs-design.md §8.1
      const secondCopy = isSecondCopyFor(seat, u.card);
      // The base and the advanced version of one vampire merge instead
      // (p. 37). King's Rising doesn't bar it: no counter moves.
      // docs/anarchs-design.md §8.8
      const partner = secondCopy
        ? mergePartner(seat, u.card, (name) => this.registry[name]?.merged !== undefined)
        : null;
      if (partner && tf.transfersLeft >= MERGE_TRANSFERS && seat.pool >= 1) {
        const to = mergeResult(partner, u.card, this.registry);
        options.push({
          id: `inf:merge:${u.card.id}`,
          kind: "mergeVampires",
          label: `Merge ${u.card.name} with ${partner.name} (${MERGE_TRANSFERS} transfers + 1 pool)`,
          minion: u.card.id,
          with: partner.id,
          transfers: MERGE_TRANSFERS,
          capacity: to.capacity,
          ...(to.sect !== null ? { sect: to.sect } : {}),
          ...(to.title !== null ? { title: to.title } : {}),
          ...(to.city !== undefined ? { city: to.city } : {}),
        });
      }
      // Not past capacity: those counters "drain back to the blood bank"
      // the instant the vampire enters play (p. 6), so the transfer would
      // burn a pool counter for nothing. Found in an owner playtest —
      // 8 counters onto a 7-capacity vampire (docs/futile-options-design.md).
      if (!barred && tf.transfersLeft >= 1 && seat.pool >= 1 && uncontrolledCanTakeCounters(u)) {
        options.push({
          id: `inf:add:${u.card.id}`,
          kind: "transferToVampire",
          label: `Move 1 pool onto ${u.card.name} (1 transfer)`,
          minion: u.card.id,
          playableCards: this.playableFromHand(seat, u.card),
          ...(secondCopy ? { secondCopy: true as const } : {}),
          ...(partner ? { mergesWith: partner.id } : {}),
          transfers: 1,
        });
      }
      if (!barred && tf.transfersLeft >= 2 && u.counters >= 1) {
        options.push({
          id: `inf:take:${u.card.id}`,
          kind: "transferToPool",
          label: `Take 1 counter back from ${u.card.name} (2 transfers)`,
          minion: u.card.id,
          transfers: 2,
        });
      }
      if (
        !secondCopy &&
        u.counters >= capacityOf(u.card) &&
        (this.tableStatic("influenceOutPoolTax") === 0 ||
          // The last pool may pay it, and ousts (owner, 2026-12-05).
          seat.pool >= this.tableStatic("influenceOutPoolTax"))
      ) {
        options.push({
          id: `inf:out:${u.card.id}`,
          kind: "influenceOut",
          label: `Move ${u.card.name} to the ready region`,
          minion: u.card.id,
        });
      }
    }
    if (tf.transfersLeft >= 4 && seat.pool >= 1 && seat.crypt.length > 0) {
      options.push({
        id: "inf:crypt",
        kind: "cryptDraw",
        label: "Move the top crypt card to the uncontrolled region (4 transfers + 1 pool)",
      });
    }
    options.push(...this.handlerOptions(tf.seat, "turn.influence"));
    return options;
  }

  /** Is this option a hunt (a hunt action card, a granted hunt) by a minion
   *  carrying a card that says it cannot hunt (Pulled Fangs, Talbot's
   *  Chainsaw)? The basic hunt asks `auraBlocksHunt`, which reads the same
   *  flag. docs/brujah-antitribu-design.md §9.3 */
  private huntBarredByCard(o: LegalOption): boolean {
    let minion: MinionId | null = null;
    if (o.kind === "playCard" && this.registry[o.name]?.huntAction === true) minion = o.minion;
    if (o.kind === "useEntryAction" && o.huntAction === true) minion = o.minion;
    if (minion === null) return false;
    const m = findMinion(this.state, minion);
    return !!m && bearerCannotHunt(m);
  }

  private minionPhaseOptions(tf: TurnFrame): LegalOption[] {
    const seat = getSeat(this.state, tf.seat);
    const options: LegalOption[] = [];
    const actors = seat.minions.filter((m) => canAct(m));
    // "A ready vampire with no blood must hunt as a mandatory action"; all
    // mandatory actions come before any non-mandatory ones (p. 19).
    // Vampires only — an ally's only basic action is bleed (p. 19), and
    // an ally at 0 life is burned, not hungry.
    // "…cannot perform the same action again this turn" (Change of
    // Target, Obedience). A 0-blood vampire barred from hunting is the
    // rulebook's "stuck" vampire (p. 47): unlocked, with no legal action.
    // A stuck vampire is already out of `actors`, because `canAct` returns
    // false for one — so this is every vampire owing a hunt that can still
    // make one (a 0-blood vampire, or one under XTC-Laced Blood).
    const hungry = actors.filter((m) => mustHunt(m));
    // "…one mandatory action they cannot take, then they are 'stuck' and
    // cannot perform any action (this does not prevent your other minions
    // from performing actions, however)" (p. 19). A hungry vampire whose
    // hunt options come out EMPTY is stuck: it is offered nothing, and it
    // does not hold the others back. Derived on every read — a second
    // Ravnos entering play ends it. `canAct` answers the Change of Target
    // case of the same rule, because card enumerators call it directly.
    // docs/granted-hunts-design.md §3
    const stuck = new Set<MinionId>();
    if (hungry.length > 0) {
      for (const m of hungry) {
        // "…and do not hunt as normal" (Week of Nightmares) — asked here as
        // in the ordinary branch. Only this branch had forgotten it, so a
        // Ravnos with no blood hunted as normal. The non-standard hunts
        // below stay: "other non-standard hunt actions are still permitted"
        // [LSJ 20090606].
        if (!auraBlocksHunt(this.state, m)) {
          options.push({
            id: `hunt:${m.id}`,
            kind: "takeAction",
            label: `${m.name}: hunt (mandatory)`,
            minion: m.id,
            action: "hunt",
            gain: huntGain(this.state, m),
          });
        }
        // "Vampires who must hunt can steal 1 blood from a younger vampire
        // as a Ⓓ hunt action" (Restricted Vitae) — a second way to make
        // the same mandatory hunt. docs/hunt-success-design.md §5
        for (const v of stealHuntTargets(this.state, m)) {
          options.push({
            id: `hunt:${m.id}:steal:${v.id}`,
            kind: "takeAction",
            label: `${m.name}: hunt — steal blood from ${v.name} (Restricted Vitae)`,
            minion: m.id,
            action: "hunt",
            targetMinion: v.id,
            gain: Math.min(v.blood, huntGain(this.state, m)),
          });
        }
      }
      // A HUNT ACTION CARD is a hunt (Psychophagia), so it discharges the
      // obligation too — offered to the hungry minion only.
      // docs/hunt-success-design.md §1
      const hungryIds = new Set(hungry.map((m) => m.id));
      const cardOptions = this.handlerOptions(tf.seat, "turn.minion");
      for (const o of cardOptions) {
        if (o.kind === "playCard" && o.minion !== null && hungryIds.has(o.minion) &&
            this.registry[o.name]?.huntAction === true && !this.huntBarredByCard(o)) {
          options.push(o);
        }
      }
      // …and so is a GRANTED hunt (Week of Nightmares' steal): "a +1
      // stealth hunt action" is the Ravnos's way to make the hunt the aura
      // took its basic one from. docs/granted-hunts-design.md §3
      for (const o of this.entryActionOptionsFor(tf.seat)) {
        if (o.kind === "useEntryAction" && o.huntAction === true && hungryIds.has(o.minion) &&
            !this.huntBarredByCard(o)) {
          options.push(o);
        }
      }
      // A Ⓓ hunt costs a vampire with Talons of the Dead or Kaymakli Barrier
      // a blood, so one with none can't make it: the gate at the end of this
      // list, which these options don't reach.
      const payable = this.withSurcharges(options).filter((o) => this.affordsActionToll(o));
      options.splice(0, options.length, ...payable);
      for (const m of hungry) {
        if (!options.some((o) => "minion" in o && o.minion === m.id)) stuck.add(m.id);
      }
      if (options.length > 0) {
        // Every card the mandatory hunt crowds out says so (§4.6.1). Only
        // here, where it returns: a stuck vampire falls through and the
        // hand is asked again below.
        this.keepOptions(cardOptions, (o) => options.includes(o), {
          code: "actor",
          detail: "a vampire must hunt",
        });
        // Mandatory actions come before other ACTIONS (p. 19). A card that
        // can be used between two actions isn't one, and it can give the
        // hungry vampire its blood. docs/red-list-design.md §8
        return [...options, ...this.abilityOptionsFor(tf.seat, "turn.betweenActions")];
      }
    }
    // "If you control a LOCKED MINION, <this vampire> MUST bleed as a Ⓓ
    // action unless she must hunt" (Elen Kamjian) — the second instance of
    // p. 19's mandatory-action rule, and it sits below the hunt because
    // her own text defers to it. Derived on every read: the locked minion
    // that compels her can unlock, and then she is free again.
    // docs/crypt-wave-7.md §2
    // "a locked minion" — torpid ones count (tremere-antitribu §6.7).
    const controlsLocked = seat.minions.some((m) => m.locked);
    // A bleed goes at the prey unless something redirects it later
    // (p. 21), so that is the target its value is computed against.
    const preySeat = preyOf(this.state, tf.seat);
    // The table's auras, the same for every minion asked about below.
    const auras = aurasInPlay(this.state);
    const mustBleed = actors.filter(
      (m) =>
        // The compulsion first: almost no minion has one, and it is the
        // cheapest question here.
        m.attached.some(
          (p) => p.statics.mustBleed && (!p.statics.mustBleed.whileControlsLocked || controlsLocked),
        ) &&
        !stuck.has(m.id) &&
        !m.bledThisTurn &&
        canRepeatAction(this.state, m, "bleed") &&
        // A bleed she cannot announce is not one she must make — "cannot
        // bleed you" (Minor Boon), or an announcement tax she cannot pay
        // (Tainted Vitae). This gate asked neither. docs/boons-design.md §4
        m.blood >= bleedGateBlood(this.state, m, preySeat, auras) &&
        // …and a toll or surcharge she cannot pay on top of it (Enrage
        // superior, Talons of the Dead).
        this.tollAffordable(m, "other", bleedGateBlood(this.state, m, preySeat, auras), directedSurchargeOf(m)),
    );
    const bleedValue = (m: MinionState): number =>
      prospectiveBleed(this.state, m, preySeat, auras);
    // "When any older vampires are in torpor that Phillipe may diablerize, he
    // must attempt a diablerie action (unless he must hunt)": below the hunt
    // for the same reason, and beside the bleed, because the rules don't put
    // one mandatory action before another (p. 19). Read again each time, so
    // he owes it after an earlier one [ANK 20211010], and owes nothing while
    // there is none that he can take [LSJ 20050514].
    const owedDiableries = this.mandatoryDiableries(
      tf.seat,
      actors.filter((m) => !stuck.has(m.id)),
    );
    if (mustBleed.length > 0 || owedDiableries.length > 0) {
      for (const m of mustBleed) {
        const amount = bleedValue(m);
        options.push({
          id: `bleed:${m.id}`,
          kind: "takeAction",
          label: `${m.name}: bleed ${preySeat} for ${amount} (mandatory)`,
          minion: m.id,
          action: "bleed",
          bleed: amount,
          // These options skip the gate that says so for the others.
          ...(directedSurchargeOf(m) > 0 ? { surcharge: directedSurchargeOf(m) } : {}),
        });
      }
      options.push(...owedDiableries);
      // An action card that isn't one of these says why (§4.6.1).
      this.refuseHand(tf.seat, (h) => h.isActionCard === true, {
        code: "actor",
        detail: mustBleed.length > 0 ? "a vampire must bleed" : "a vampire must diablerize",
      });
      // Not an action, so it needn't wait for this one, as for the hunt.
      return [...options, ...this.abilityOptionsFor(tf.seat, "turn.betweenActions")];
    }
    for (const m of actors) {
      // "…must burn 1 additional blood to announce a bleed action against
      // you" (Tainted Vitae): a bleed it cannot pay for is not offered.
      if (
        !m.bledThisTurn &&
        canRepeatAction(this.state, m, "bleed") &&
        m.blood >= bleedGateBlood(this.state, m, preySeat, auras)
      ) {
        const amount = bleedValue(m);
        options.push({
          id: `bleed:${m.id}`,
          kind: "takeAction",
          label: `${m.name}: bleed ${preySeat} for ${amount}`,
          minion: m.id,
          action: "bleed",
          bleed: amount,
        });
      }
      // Hunting is legal for any ready vampire, even at full capacity
      // (the excess just drains, p. 21) — the generator states the rules,
      // not tactics. Allies cannot hunt (p. 19).
      // "…and do not hunt as normal" (Week of Nightmares). "Vampires cannot
      // hunt unless they must hunt" (Restricted Vitae) — and a vampire who
      // must hunt never reaches this branch.
      if (
        m.kind === "vampire" &&
        !auraBlocksHunt(this.state, m) &&
        !huntingRestricted(this.state) &&
        canRepeatAction(this.state, m, "hunt")
      ) {
        options.push({
          id: `hunt:${m.id}`,
          kind: "takeAction",
          label: `${m.name}: hunt`,
          minion: m.id,
          action: "hunt",
          gain: huntGain(this.state, m),
        });
      }
      for (const o of this.equipFromOptions(seat.minions, m)) options.push(o);
      // "Any ready untitled non-Anarch vampire" can become Anarch (p. 24).
      // The cost is defined now and paid on success, so a vampire who
      // doesn't have it can't take the action (p. 9, p. 25).
      const toAnarch = becomeAnarchCost(this.state, m);
      if (toAnarch !== null && m.blood >= toAnarch && canRepeatAction(this.state, m, "becomeAnarch")) {
        options.push({
          id: `anarch:${m.id}`,
          kind: "takeAction",
          label: `${m.name}: become Anarch (costs ${toAnarch} blood)`,
          minion: m.id,
          action: "becomeAnarch",
          cost: { blood: toAnarch },
          sectGain: this.sectGainOf(seat, m, "anarch"),
        });
      }
    }
    // Action cards: their handlers enumerate legal announcements here. A
    // hunt action card is a hunt, so Restricted Vitae bars it like the
    // basic one (docs/hunt-success-design.md §5).
    const restricted = huntingRestricted(this.state);
    const huntCardOptions = this.keepOptions(
      this.handlerOptions(tf.seat, "turn.minion"),
      (o) => !(restricted && o.kind === "playCard" && this.registry[o.name]?.huntAction === true),
      { code: "barred", detail: "Restricted Vitae" },
    );
    // "The attached vampire cannot hunt" (Pulled Fangs): a hunt action card
    // is a hunt (owner, 2026-12-13).
    // A loop, not `push(...list)`: a spread passes every element as an
    // argument, and a cross-product card (Esbat's recipient pairs at a
    // 200-vampire fuzz table: 561,372 options) overflows the call stack.
    // Found by fuzz seed 88 at 0.13.24.
    for (const o of this.keepOptions(huntCardOptions, (o) => !this.huntBarredByCard(o), {
      code: "barred",
      detail: "this vampire cannot hunt",
    })) {
      options.push(o);
    }
    // Actions granted by cards in play (rush design §2.5) and in-play
    // abilities usable in the minion phase (The Barrens, ruling p. 47).
    // A granted HUNT is barred by Restricted Vitae like a hunt action card;
    // nobody reaching this branch must hunt, or they would be stuck.
    options.push(
      ...this.entryActionOptionsFor(tf.seat).filter(
        (o) =>
          !(restricted && o.kind === "useEntryAction" && o.huntAction === true) &&
          !this.huntBarredByCard(o),
      ),
    );
    options.push(...this.redListRushOptions(tf));
    options.push(...this.abilityOptionsFor(tf.seat, "turn.minion"));
    // A vampire in torpor can perform no action except leave torpor
    // (p. 34): cost 2 blood (paid at resolution, so they must have it),
    // and the vampire must still be unlocked to act.
    for (const m of seat.minions) {
      // "Vampires with any hostage counters cannot be moved to the ready
      // region" (Carver's Meat Packing).
      // "Actions performed by vampires in torpor cost +N blood" (Torpid
      // Blood) joins the printed 2, here and where it is paid.
      if (m.inTorpor && !m.locked && m.blood >= 2 + torporActionTax(this.state) && !heldHostage(m)) {
        options.push({
          id: `leave:${m.id}`,
          kind: "takeAction",
          label: `${m.name}: leave torpor`,
          minion: m.id,
          action: "leaveTorpor",
        });
      }
    }
    // Diablerise and rescue target any vampire in torpor, in any seat
    // (p. 23–24). Only ready vampires may perform them (not allies).
    // "…cannot be moved to the ready region or be diablerized" (Carver's
    // Meat Packing) rules a hostage out of both actions.
    const torpid = this.diablerieVictims();
    for (const actor of actors) {
      if (actor.kind !== "vampire") continue;
      for (const victim of torpid) {
        if (victim.id === actor.id) continue;
        // "…cannot be the target of other Methuselahs' actions" (Secure
        // Haven) — a diablerie and a rescue both name a minion.
        if (untargetableBy(victim, actor.controller, actor)) continue;
        // Alastor bars the diablerie and not the rescue beside it.
        const diablerie = this.diablerizeOption(actor, victim);
        if (diablerie) options.push(diablerie);
        // The 2-blood cost may be paid by the actor, the rescued
        // vampire, or split (p. 23) — fixed at announcement.
        // "Rescuing a non-Tremere vampire costs this Salubri -2 blood"
        // (Saulot's Healing Touch) — the discount is read here as well as
        // at payment, so an actor who could not otherwise afford a split
        // is still offered it.
        const { discount } = rescueDiscountFor(actor, victim);
        const price = rescuePrice(victim, "default");
        for (let fromActor = 0; fromActor <= price; fromActor++) {
          // The discount comes off the ACTION's cost "regardless of who
          // pays" [PIB 20110918], so the two shares add up to
          // `price - discount`. A split whose victim share alone exceeds
          // that total overpays; the payment site takes the discount off the
          // actor's share, so only splits where that share covers it are
          // offered. The ids keep their meaning — the actor's share of the
          // price before discounts, which is 2 unless the victim's own card
          // adds to it. docs/tremere-antitribu-design.md §9.3
          if (fromActor < Math.min(discount, price)) continue;
          const actorPays = rescueActorPays(this.state, actor, victim, fromActor);
          if (actor.blood < actorPays) continue;
          if (victim.blood < price - fromActor) continue;
          options.push({
            id: `rescue:${actor.id}:${victim.id}:${fromActor}`,
            kind: "takeAction",
            label: `${actor.name}: rescue ${victim.name} (pay ${actorPays}/${price - fromActor})`,
            minion: actor.id,
            action: "rescue",
            targetMinion: victim.id,
            rescueActorPortion: fromActor,
          });
        }
      }
    }
    options.push({ id: "end", kind: "endMinionPhase", label: "End minion phase" });
    // "A vampire that can't burn 2 blood can't attempt an action other than
    // a hunt or an action to enter combat" [ANK 20180327] — ONE gate over
    // every action the phase offers, whichever enumerator built it. A stuck
    // vampire "cannot perform any action" (p. 19), whichever enumerator
    // offered it one; an in-play ability is not an action and stays.
    const affordable = this.keepOptions(this.withSurcharges(options), (o) => this.affordsActionToll(o), {
      code: "cost",
      detail: "action toll",
    });
    return this.keepOptions(affordable, (o) => !this.stuckActs(o, stuck), {
      code: "actor",
      detail: "stuck",
    });
  }

  /** The vampires in torpor that a diablerie or rescue can name: any
   *  Methuselah's (pp. 23–24), except a hostage (Carver's Meat Packing). */
  private diablerieVictims(): MinionState[] {
    return this.state.seats.flatMap((s) =>
      s.minions.filter((m) => m.kind === "vampire" && m.inTorpor && !heldHostage(m)),
    );
  }

  /** The basic diablerie of `victim` by `actor`, who can act, or null when
   *  the rules or a card refuse it. THE one answer: the option list offers
   *  it, and `mandatoryDiableries` asks it what a vampire owes. */
  private diablerizeOption(
    actor: MinionState,
    victim: MinionState,
  ): Extract<LegalOption, { kind: "takeAction" }> | null {
    if (actor.kind !== "vampire" || victim.id === actor.id) return null;
    if (untargetableBy(victim, actor.controller, actor) || cannotDiablerize(actor)) return null;
    // "…cannot perform the same action again this turn" (Change of Target).
    if (!canRepeatAction(this.state, actor, "diablerize")) return null;
    return {
      id: `diablerize:${actor.id}:${victim.id}`,
      kind: "takeAction",
      label: `${actor.name}: diablerise ${victim.name}`,
      minion: actor.id,
      action: "diablerize",
      targetMinion: victim.id,
    };
  }

  /**
   * What discharges "he must attempt a diablerie action" (Phillipe Rigaud):
   * the basic action on each older vampire in torpor, and an action card that
   * diablerizes one. Empty when nobody owes one.
   *
   * Every bar that the rest of the phase's options pass is asked here too:
   * the tolls, and a slave's directed actions. A diablerie that he can't take
   * is one that he doesn't owe, so an option dropped after this list was
   * built would leave his controller with no legal move.
   * docs/sabbat-clans-design.md §8
   */
  private mandatoryDiableries(seat: SeatId, actors: MinionState[]): LegalOption[] {
    const owing = new Map(
      actors.filter((m) => m.attached.some((p) => p.statics.mustDiablerizeOlder)).map((m) => [m.id, m]),
    );
    if (owing.size === 0) return [];
    const victims = this.diablerieVictims();
    if (![...owing.values()].some((m) => victims.some((v) => owesDiablerie(m, v)))) return [];
    const out: LegalOption[] = [];
    for (const m of owing.values()) {
      for (const v of victims) {
        const o = owesDiablerie(m, v) ? this.diablerizeOption(m, v) : null;
        if (o) out.push({ ...o, label: `${o.label} (mandatory)` });
      }
    }
    for (const o of this.handlerOptions(seat, "turn.minion")) {
      if (o.kind !== "playCard" || o.minion === null || this.registry[o.name]?.diablerieAction !== true) continue;
      const m = owing.get(o.minion);
      const v = findMinion(this.state, o.params["target"] ?? "");
      if (m && v && owesDiablerie(m, v)) out.push(o);
    }
    const payable = this.withSurcharges(out).filter((o) => this.affordsActionToll(o));
    return this.withoutBarredDirectedActions(seat, payable);
  }

  /**
   * How many of this Methuselah's cards `m` turns on by becoming `sect`,
   * less those that it turns off by leaving its own. A sect that another
   * ready minion of theirs already has is neither gained nor lost.
   * docs/anarchs-design.md §8.2
   */
  private sectGainOf(seat: SeatState, m: MinionState, sect: Sect): number {
    const counted = (s: Sect): number => {
      if (controlsOtherReady(this.state, m, s)) return 0;
      const works = (name: string, zone: "hand" | "play"): boolean =>
        this.registry[name]?.worksForSect?.(m, s, zone) === true;
      return (
        seat.hand.filter((c) => works(c.name, "hand")).length +
        this.allEntries().filter(
          ({ entry, owner }) => (entry.controller ?? owner.seat) === seat.id && works(entry.card.name, "play"),
        ).length
      );
    };
    return counted(sect) - (m.sect === null ? 0 : counted(m.sect));
  }

  /** Whether `o` is an ACTION by a stuck vampire (p. 19). */
  private stuckActs(o: LegalOption, stuck: ReadonlySet<MinionId>): boolean {
    if (stuck.size === 0) return false;
    if (o.kind === "takeAction" || o.kind === "useEntryAction") return stuck.has(o.minion);
    if (o.kind === "playCard") {
      return o.minion !== null && stuck.has(o.minion) && this.registry[o.name]?.isActionCard === true;
    }
    return false;
  }

  /** Whether `m` can pay its action toll AND the action's own blood cost.
   *  The toll burns at announcement and the cost is paid on success
   *  (p. 27), so a vampire who covers only the toll cannot finish the
   *  action it was let start (docs/bearer-rush-grants-design.md §4). */
  private tollAffordable(
    m: MinionState,
    kind: "hunt" | "enterCombat" | "other",
    cost: number,
    /** The option's own `surcharge`: the action is directed. */
    surcharge = 0,
  ): boolean {
    const toll = actionTollFor(m, kind) + surcharge;
    return toll === 0 || m.blood >= toll + cost;
  }

  /**
   * "Directed actions cost this vampire an additional blood" (Kaymakli
   * Barrier, Talons of the Dead): each option of such a vampire's that would
   * announce a DIRECTED action says so in `surcharge`, for the toll gate, the
   * button, and the bots. A minion with no such card pays nothing for this.
   * docs/sabbat-clans-design.md §8
   */
  private withSurcharges(options: LegalOption[]): LegalOption[] {
    return options.map((o) => {
      if (o.kind !== "takeAction" && o.kind !== "useEntryAction" && o.kind !== "playCard") return o;
      if (o.kind === "playCard" && this.registry[o.name]?.isActionCard !== true) return o;
      const m = o.minion === null ? null : findMinion(this.state, o.minion);
      const surcharge = m ? directedSurchargeOf(m) : 0;
      return surcharge > 0 && this.announcesDirected(o) ? { ...o, surcharge } : o;
    });
  }

  /**
   * Whether taking this option announces a DIRECTED action (p. 25).
   *
   * Each card says what its action targets as it announces it, so the card
   * itself is asked, on a copy that stops at the answer: a second reading of
   * every card's targets would drift from the first
   * (`withoutBarredDirectedActions`). The basic actions share `builtInDirected`
   * with the announcement. A card that asks a question before it announces
   * has no answer yet, so it isn't called directed here; the announcement
   * still charges what the vampire has.
   */
  private announcesDirected(o: Extract<LegalOption, { kind: "takeAction" | "useEntryAction" | "playCard" }>): boolean {
    if (o.kind === "takeAction") {
      const actor = getMinion(this.state, o.minion);
      return this.builtInDirected(actor.controller, o.action, o.targetMinion ?? null);
    }
    const copy = this.trialCopy();
    const announced = new Error("announced");
    let directed = false;
    copy.aimOf = (seat, at) => {
      directed = this.aimOf(seat, at).directed;
      throw announced;
    };
    try {
      if (o.kind === "useEntryAction") copy.applyOption(o);
      else {
        copy.handler(o.name).resolve(
          {
            kind: "cardPlay",
            card: { id: o.card, name: o.name },
            seat: getMinion(copy.state, o.minion!).controller,
            minion: o.minion,
            mode: o.mode,
            params: o.params,
            asAction: true,
          } as CardPlayFrame,
          copy,
        );
      }
    } catch (e) {
      if (e !== announced) throw e;
    }
    return directed;
  }

  /** Whether a basic action is directed (pp. 20–24): a bleed; a hunt that
   *  steals; and a rescue or diablerie of another Methuselah's vampire. */
  private builtInDirected(seat: SeatId, kind: ActionKind, target: MinionId | null): boolean {
    if (kind === "bleed") return true;
    if (target === null) return false;
    if (kind === "hunt") return true;
    return (kind === "diablerize" || kind === "rescue") && getMinion(this.state, target).controller !== seat;
  }

  /** The toll gate for one minion-phase option: what kind of action it
   *  would announce and what blood it costs, read from the option. */
  private affordsActionToll(o: LegalOption): boolean {
    if (o.kind === "takeAction") {
      const m = findMinion(this.state, o.minion);
      if (!m) return true;
      if (o.action === "hunt") return this.tollAffordable(m, "hunt", 0, o.surcharge);
      // With no toll the answer is yes whatever the action costs
      // (`tollAffordable`), so the cost is priced only when one is owed.
      if (actionTollFor(m, "other") === 0 && o.surcharge === undefined) return true;
      let cost = 0;
      if (o.action === "bleed") cost = bleedGateBlood(this.state, m, preyOf(this.state, m.controller));
      if (o.action === "becomeAnarch") cost = o.cost?.blood ?? 0;
      if (o.action === "leaveTorpor") cost = 2 + torporActionTax(this.state);
      if (o.action === "rescue" && o.targetMinion) {
        const victim = findMinion(this.state, o.targetMinion);
        if (victim) {
          const share = o.rescueActorPortion ?? rescuePrice(victim, "default");
          cost = rescueActorPays(this.state, m, victim, share);
        }
      }
      return this.tollAffordable(m, "other", cost, o.surcharge);
    }
    if (o.kind === "playCard") {
      const h = this.registry[o.name];
      const m = o.minion ? findMinion(this.state, o.minion) : null;
      if (!m || !h?.isActionCard) return true;
      const kind = h.huntAction ? "hunt" : h.entersCombat?.(o.mode, o.params["variant"]) ? "enterCombat" : "other";
      // "Cost: X blood" (Bloodlust) rides in the option beside the printed cost.
      const cost = (o.cost?.blood ?? 0) + Number(o.params["xBlood"] ?? "0") + (o.more?.blood ?? 0);
      return this.tollAffordable(m, kind, cost, o.surcharge);
    }
    if (o.kind === "useEntryAction") {
      const m = findMinion(this.state, o.minion);
      if (!m) return true;
      const kind = o.huntAction ? "hunt" : o.entersCombat ? "enterCombat" : "other";
      // A granted bleed owes its announcement tax too (Tainted Vitae).
      const tax = o.bleedAt ? bleedGateBlood(this.state, m, o.bleedAt.seat) : 0;
      return this.tollAffordable(m, kind, (o.cost?.blood ?? 0) + tax, o.surcharge);
    }
    return true;
  }

  private blockOptions(af: ActionFrame, seat: SeatId): LegalOption[] {
    if (af.step !== "A") return [];
    if (!blockEligibleSeats(this.state, af).includes(seat)) return [];
    if (af.declinedBlocks.includes(seat)) return [];
    const options: LegalOption[] = [];
    // Everything about the action itself is the same for every blocker, so
    // it is read once, and only when some minion can block at all.
    let read: ActionRead | null = null;
    let actionStealth: number | null = null;
    for (const m of getSeat(this.state, seat).minions) {
      if (!canReact(m)) continue;
      // Every per-minion bar, shared with the forced block an "unlock and
      // attempt to block" queues (docs/master-intercept-design.md §1).
      if (!mayAttemptBlock(this.state, af, m)) continue;
      const toll = blockTollFor(af, m, findMinion(this.state, af.acting), this.state)!;
      // The numbers this decision turns on. They are computed here anyway
      // (the toll to know the minion may attempt at all), so reporting
      // them costs nothing and saves both the UI and an agent from
      // re-deriving them (docs/richer-options-design.md §1).
      read ??= readAction(this.state, af.actionId);
      const intercept = currentIntercept(this.state, af.actionId, m.id, read);
      const stealth = (actionStealth ??= currentStealth(this.state, af.actionId));
      const prices =
        intercept >= stealth
          ? []
          : m.attached.flatMap((p) => {
              const n = this.registry[p.card.name]?.interceptPrice?.(p, m, af, this.state, stealth - intercept) ?? null;
              return n === null ? [] : [n];
            });
      options.push({
        id: `block:${m.id}`,
        kind: "declareBlock",
        label:
          `${m.name}: attempt to block (${intercept} vs ${stealth}` +
          `${intercept >= stealth ? "" : ", would fail"})` +
          (toll > 0 ? ` (burn ${toll})` : ""),
        minion: m.id,
        intercept,
        stealth,
        wouldSucceed: intercept >= stealth,
        toll,
        ...(prices.length > 0 ? { interceptPrice: Math.min(...prices) } : {}),
      });
    }
    return options;
  }

  /**
   * A card's plays, and each one again at the price an optional reducer
   * gives it (Inner Essence, p. 8). The handler is asked a second time with
   * the reducer in force, because a card may be affordable only with it. A
   * play that it wouldn't make cheaper isn't offered twice, so a free card
   * never spends it. docs/tzimisce-design.md §8.4
   */
  private playsOf(handler: CardHandler, card: CardInstance, ctx: PlayContext): LegalOption[] {
    const plays = this.withReferendum(handler, card, handler.options(card, ctx), ctx);
    if (handler.idleOn) {
      for (const o of plays) {
        if (o.kind !== "playCard") continue;
        const bearer = findMinion(this.state, o.params["target"] ?? o.minion ?? "");
        if (bearer && handler.idleOn(bearer, this.state)) o.idle = true;
      }
    }
    const cf = ctx.combat;
    const credits = (cf?.playCostMods ?? []).filter((mod) => mod.optional !== undefined);
    if (!cf || credits.length === 0) return plays;
    const { refuse: _plain, ...rest } = ctx;
    const using: PlayContext = { ...rest, combat: withCostCredit(cf) };
    const out = [...plays];
    for (const o of handler.options(card, using)) {
      if (o.kind !== "playCard" || o.minion === null) continue;
      const credit = credits.find((mod) => mod.minionId === o.minion);
      const payer = findMinion(this.state, o.minion);
      if (!credit?.optional || !payer) continue;
      const price = (usesCredit: boolean): number =>
        this.priceOf(
          handler,
          o.mode,
          o.params["variant"],
          payer,
          findMinion(this.state, o.params["target"] ?? "")?.id ?? null,
          ctx.seat,
          handler.printedXBlood?.(o.mode, o.params) ?? 0,
          usesCredit,
        ).blood;
      if (price(true) >= price(false)) continue;
      out.push({
        ...o,
        id: `${o.id}:credit`,
        label: `${o.label} (using ${credit.optional})`,
        params: { ...o.params, [COST_CREDIT]: credit.optional },
      });
    }
    return out;
  }

  /**
   * What a political action's referendum could do, stamped on its plays. It
   * asks the card's own `referendumTerms` and seat map, as the terms decision
   * does, so a bot can weigh the call before it is made.
   * docs/ai-action-prices-design.md §4
   */
  private withReferendum(
    handler: CardHandler,
    card: CardInstance,
    plays: LegalOption[],
    ctx: PlayContext,
  ): LegalOption[] {
    const seatMap = handler.referendumSeats;
    // Not a by-hand play: its referendum has no terms and does nothing by
    // itself, so the built card's says nothing about it.
    const first = plays.find((o) => o.kind === "playCard" && !playedByHand(o.params));
    if (!handler.isPoliticalAction || !seatMap || first?.kind !== "playCard") return plays;
    // Asked once for the card, for its first caller: which vampire calls it
    // can change what else a choice does (Cold War), but not the pool.
    const frame: ReferendumFrame = {
      kind: "referendum",
      actionId: "",
      caller: ctx.seat,
      cardName: card.name,
      cardInstanceId: card.id,
      variant: "political",
      bloodHuntTarget: null,
      callingMinion: first.minion,
      voteGrants: {},
      step: "terms",
      terms: {},
      votes: [],
      usedSources: [],
      cycle: newCycle([ctx.seat]),
      played: [],
    };
    // Two choices that move the same pool are one choice here, and one that
    // moves none (burn a location instead) says nothing.
    const choices = new Map<string, Record<SeatId, number>>();
    for (const t of handler.referendumTerms?.(frame, this.state) ?? []) {
      if (t.kind !== "chooseTerms") continue;
      const perSeat = resolvePerSeat(t.params, seatMap);
      if (Object.keys(perSeat).length > 0) choices.set(JSON.stringify(perSeat), perSeat);
    }
    if (choices.size === 0) return plays;
    const auras = aurasInPlay(this.state);
    const votes: Record<SeatId, number> = {};
    for (const s of this.state.seats) {
      if (s.ousted) continue;
      votes[s.id] = s.minions
        .filter(isReady)
        .reduce((sum, m) => sum + standingVotes(this.state, m, auras), 0);
    }
    const referendum = { choices: [...choices.values()], votes };
    return plays.map((o) => (o.kind === "playCard" && !playedByHand(o.params) ? { ...o, referendum } : o));
  }

  private handlerOptions(seat: SeatId, window: WindowId): LegalOption[] {
    const blockAttempt = this.blockAttempt();
    const ctx: PlayContext = {
      state: this.state,
      seat,
      turnSeat: this.turnSeat(),
      window,
      action: this.action(),
      blockAttempt,
      inBlockAttempt: blockAttempt !== null,
      combat: this.combatFrame(),
      pendingCard: (() => {
        const top = this.top();
        return top && top.kind === "cardPlay" ? top : null;
      })(),
      referendum: this.referendumFrame(),
      registry: this.registry,
      aggravatedStrikeDamage: (from) => {
        const cf = this.combatFrame();
        return cf ? this.aggravatedStrikeDamage(cf, from) : 0;
      },
      ...(window === "turn.minion" ? { referendumsFor: (m: MinionId) => this.referendumsFor(seat, m) } : {}),
    };
    const options: LegalOption[] = [];
    // Each hand card's refusals go to that card (§4.6.1). A card asked
    // with no reason recorded is `other`, so "no handler" needs no record.
    const sink = this.refusals;
    for (const card of getSeat(this.state, seat).hand) {
      sink?.asked(card.id);
      const handler = this.registry[card.name];
      if (!handler) continue;
      const refusal = this.handCardBar(card, seat);
      if (refusal) {
        sink?.record(card.id, refusal);
        continue;
      }
      if (sink) ctx.refuse = (r) => sink.record(card.id, r);
      // "…cannot use cards requiring Protean" (Powder of Rigidity) — on the
      // minion the option names, so a card the same seat plays with another
      // minion is untouched. docs/equip-unlocks-design.md §4
      for (const opt of this.playsOf(handler, card, ctx)) {
        if (sink && opt.kind === "playCard" && opt.mode !== null && !playedByHand(opt.params)) {
          sink.allow(card.id, versionKey(opt.mode, opt.params["variant"]));
        }
        if (opt.kind === "playCard" && this.bannedInCombat(opt.minion, card.name)) {
          sink?.record(card.id, { code: "barred" });
          continue;
        }
        const bar = this.barOnPlay(handler, opt);
        if (bar) {
          sink?.record(card.id, { code: "barred", detail: bar.card.name });
          continue;
        }
        if (this.strikeCardBarred(handler, opt)) {
          sink?.record(card.id, { code: "barred", detail: "cannot play strike cards this combat" });
          continue;
        }
        options.push(opt);
      }
    }
    // Stored cards are not hand cards: nothing records for them.
    delete ctx.refuse;
    // "…can play cards from this card AS IF FROM YOUR HAND" (Gift of
    // Proteus, Mokolé Blood, Fleshforge Chamber). The same enumerator with
    // the pile swapped — which is the whole point: a stored combat card is
    // offered in the strike window and a stored action card announces an
    // action, because the card's own handler decides that, not the store.
    // docs/store-plays-design.md §2
    for (const { entry, owner } of this.activeEntries()) {
      const sp = this.registry[entry.card.name]?.storePlay;
      if (!sp || (entry.stored ?? []).length === 0) continue;
      if (owner.seat !== seat) continue;
      // "THIS Gangrel can play these cards": a store on a bearer that has
      // somehow lost it offers nothing rather than offering it to the table.
      if (sp.bearerOnly && owner.minion === null) continue;
      for (const c of entry.stored ?? []) {
        const handler = this.registry[c.name];
        if (!handler) continue;
        if (this.barredThisTurn(c.name) || this.printedPlayLimit(handler, seat)) continue;
        for (const opt of this.playsOf(handler, c, ctx)) {
          if (opt.kind !== "playCard") continue;
          // Only a card in hand can be played by hand; a stored card is
          // played as the built card (docs/hand-play-built-cards-design.md §2).
          if (playedByHand(opt.params)) continue;
          if (sp.bearerOnly && opt.minion !== owner.minion) continue;
          if (this.bannedInCombat(opt.minion, c.name)) continue;
          if (this.barOnPlay(handler, opt) || this.strikeCardBarred(handler, opt)) continue;
          if (sp.clan !== undefined) {
            const m = opt.minion === null ? null : findMinion(this.state, opt.minion);
            if (m?.clan !== sp.clan) continue;
          }
          options.push(opt);
        }
      }
    }
    return this.notAfterModifiersClosed(ctx, options);
  }

  /** "That card cannot be played again this turn" (Dark Influences): by NAME
   *  and for everyone. docs/out-of-turn-cancels-design.md §4 */
  private barredThisTurn(name: string): boolean {
    const turn = this.state.frames[0];
    return turn?.kind === "turn" && (turn.barredNames ?? []).includes(name);
  }

  /** Why this hand card can't be played by anybody of `seat` now, whatever
   *  its own conditions, or null. The bars that belong at the one place every
   *  card type's plays come from, and at the other: a card that Charming
   *  Lobby plays. */
  private handCardBar(card: CardInstance, seat: SeatId): Refusal | null {
    const handler = this.handler(card.name);
    if (this.barredThisTurn(card.name)) return { code: "barred", detail: "cannot be played again this turn" };
    // "No more BOONS can be put in play" (Blood Trade) — a bar on a printed
    // KEYWORD rather than on a card (docs/blood-and-gear-design.md §5).
    if (
      (handler.cardKeywords?.() ?? []).includes("boon") &&
      this.state.seats.some((s) => s.permanents.some((p) => p.statics.barsBoons))
    ) {
      return { code: "barred", detail: "no more boons" };
    }
    const spent = this.printedPlayLimit(handler, seat);
    return spent ? { code: "limit", detail: spent } : null;
  }

  /**
   * "Only one X may be played in a game" and "…each turn" (by anybody, or by
   * this seat): the limit that already bars this card, or null. A query over
   * the log, not a latch: nothing to reset, nothing to serialize, and no gap
   * between "played" and "called" (docs/hand-churn-design.md §4). A canceled
   * card counts, because it has still been played: "any card which text
   * prohibits to play more than once cannot be played again" [ANK 20190104].
   */
  private printedPlayLimit(handler: CardHandler, seat: SeatId): string | null {
    const game = handler.oncePerGameName;
    if (game !== undefined && this.state.eventLog.some((ev) => ev.type === "CardPlayed" && ev.name === game)) {
      return "once per game";
    }
    const turn = handler.oncePerTurnName;
    if (!turn) return null;
    const played = eventsThisTurn(this.state).some(
      (ev) => ev.type === "CardPlayed" && ev.name === turn.name && (turn.per === "table" || ev.seat === seat),
    );
    return played ? "once per turn" : null;
  }

  /** The card on the minion making this play that forbids its type
   *  (`playBar`), or null. */
  private barOnPlay(handler: CardHandler, opt: LegalOption): PermanentInPlay | null {
    const m = opt.kind === "playCard" && opt.minion !== null ? findMinion(this.state, opt.minion) : null;
    if (!m || opt.kind !== "playCard") return null;
    return playBar(m, handler.costTypes?.(opt.mode, opt.params["variant"]) ?? []);
  }

  /**
   * "Opposing minion cannot play any strike cards for the duration of this
   * combat" (Thoughts Betrayed superior): is this play one, by the minion
   * that is barred? Asked where every play is collected, so it covers a
   * strike card played for its maneuver, which "is not allowed" either
   * [ANK 20210928-2], one for an additional strike, a stored one, and one
   * that an ally plays as a vampire.
   *
   * A strike card chooses the strike (`setsStrike`). An additional strike, an
   * aim, and a card that arms the minion don't, and "cards that merely
   * provide the ability to strike" are allowed [ANK 20210928-2].
   * docs/sabbat-clans-design.md §8
   */
  private strikeCardBarred(handler: CardHandler, opt: LegalOption): boolean {
    const cf = this.combatFrame();
    if (!cf || opt.kind !== "playCard" || opt.minion === null) return false;
    const side = opt.minion === cf.acting ? "acting" : opt.minion === cf.opposing ? "opposing" : null;
    if (side === null || cf.restrict[side].strikeCards !== true) return false;
    return handler.setsStrike?.(opt.mode, opt.params["variant"]) === true;
  }

  /** "No more action modifiers can be played on this action"
   *  (Approximation of Loyalty superior). In its combat too, where a frenzy
   *  reflex on an action modifier (Predator's Mastery) and a card played as
   *  the block succeeds (Clan Loyalty) are still action modifiers. The type
   *  is the play's own: the combat line of a dual-typed card isn't one, and a
   *  dual Action Modifier / Reaction card is one only when the acting minion
   *  plays it (`typesAsPlayed`). docs/keepers-of-tradition-design.md §3 */
  private notAfterModifiersClosed(ctx: PlayContext, options: LegalOption[]): LegalOption[] {
    if (!ctx.action?.modifiersClosed) return options;
    return this.keepOptions(
      options,
      (o) => {
        if (o.kind !== "playCard") return true;
        const types = this.handler(o.name).costTypes?.(o.mode, o.params["variant"]) ?? [];
        return !typesAsPlayed(this.state, types, o.minion).includes("actionModifier");
      },
      { code: "barred", detail: "no more action modifiers" },
    );
  }

  /**
   * "They can burn N blood to unlock after block resolution" (Truth in
   * Darkness) — offered to that side once combat has begun, and only
   * while they are actually locked and can pay
   * (docs/blocker-riders-design.md §3).
   */
  private unlockForBloodOptions(cf: CombatFrame, seat: SeatId): LegalOption[] {
    const out: LegalOption[] = [];
    for (const side of ["acting", "opposing"] as const) {
      const cost = cf.unlockForBlood[side];
      if (cost <= 0) continue;
      const seatOf = side === "acting" ? cf.actingSeat : cf.opposingSeat;
      if (seatOf !== seat) continue;
      const m = findMinion(this.state, side === "acting" ? cf.acting : cf.opposing);
      if (!m || !m.locked || m.blood < cost) continue;
      out.push({
        id: `unlock:blood:${side}`,
        kind: "useAbility",
        label: `${m.name}: burn ${cost} blood to unlock`,
        source: `unlockForBlood:${side}`,
        params: { side },
      });
    }
    return out;
  }

  /**
   * "That vampire may end combat before range is chosen during the first
   * round of combat" (Monomancy) — offered to the rush TARGET's controller,
   * from a card that is not in play, so it is a frame rider like the
   * unlock offer above rather than an ability. Taking it is what attaches
   * the card; ending combat any other way does not [RTR 20020501].
   * docs/hand-rush-design.md §4.4
   */
  private opposingEndOptions(cf: CombatFrame, seat: SeatId, window: WindowId): LegalOption[] {
    const o = cf.opposingMayEnd;
    if (!o || o.taken || window !== "combat.beforeRange" || cf.round !== 1) return [];
    if (cf.acting !== o.minion && cf.opposing !== o.minion) return [];
    const m = findMinion(this.state, o.minion);
    if (!m || m.controller !== seat) return [];
    return [
      {
        id: `endcombat:${o.cardName}:${o.cardId}`,
        kind: "useAbility",
        label: `${m.name}: end combat (${o.cardName})`,
        source: "opposingMayEnd",
        params: {},
      },
    ];
  }

  /**
   * "…this vampire can choose to cancel the resulting combat if this action
   * is blocked" (Stone Travel) — a promise kept from a card that has gone,
   * so it's a frame rider like the two offers above. Asked where Clan
   * Loyalty is: the first window of the combat that the block began. The
   * action stays blocked. docs/lasombra-design.md §8.3
   */
  private actorCancelOptions(cf: CombatFrame, seat: SeatId, window: WindowId): LegalOption[] {
    if (cf.actorMayCancel === undefined || window !== "combat.beforeRange" || cf.round !== 1) return [];
    if (seat !== cf.actingSeat) return [];
    const m = findMinion(this.state, cf.acting);
    if (!m) return [];
    return [
      {
        id: `cancelcombat:${cf.actorMayCancel}:${m.id}`,
        kind: "useAbility",
        label: `${m.name}: cancel the combat (${cf.actorMayCancel})`,
        source: "actorMayCancel",
        params: { act: "cancelCombat" },
      },
    ];
  }

  private combatDecision(cf: CombatFrame): DecisionPoint {
    switch (cf.step) {
      case "beforeRange":
      case "beforeStrikes":
      case "beforeResolution":
      case "goingToTorpor":
      case "endOfRound": {
        const window: WindowId =
          cf.step === "beforeRange"
            ? "combat.beforeRange"
            : cf.step === "beforeStrikes"
              ? "combat.beforeStrikes"
              : cf.step === "beforeResolution"
                ? "combat.beforeResolution"
                : cf.step === "goingToTorpor"
                  ? "combat.goingToTorpor"
                  : "combat.endOfRound";
        const seat = cycleSeat(cf.cycle);
        return this.dp(seat, window, [
          passOption(),
          ...this.unlockForBloodOptions(cf, seat),
          ...this.opposingEndOptions(cf, seat, window),
          ...this.actorCancelOptions(cf, seat, window),
          ...this.handlerOptions(seat, window),
          // An ability that sets the range: whether its minion has a strike
          // that reaches, as `maneuver:credit` says. Stamped here, so no
          // card has to. docs/sabbat-clans-design.md §8
          ...this.abilityOptionsFor(seat, window).map((o) => {
            if (o.kind !== "useAbility" || !o.setsRange) return o;
            const mine = findMinion(this.state, cf.acting)?.attached.some((p) => p.card.id === o.source);
            const side = mine ? "acting" : "opposing";
            return { ...o, setsRange: { ...o.setsRange, ...this.reachOf(cf, side) } };
          }),
        ]);
      }
      case "range":
      case "press": {
        const window: WindowId =
          cf.step === "range" ? "combat.range" : "combat.press";
        const seat = cf.awaiting === "acting" ? cf.actingSeat : cf.opposingSeat;
        const label = cf.step === "range" ? "No maneuver" : "No press";
        // "1 press (MANDATORY)…" (Talbot's Chainsaw): owed, the bearer has
        // no `pass` — only the press, or a card that continues for it.
        const owed = this.mandatoryPressOwed(cf, cf.awaiting);
        const options: LegalOption[] = owed ? [] : [passOption(label)];
        // "…may use maneuvers or presses ONLY IF THEY REQUIRE Obfuscate,
        // Blood Sorcery or Flight this action" (Target Leg). A CREDIT —
        // a rush rider's maneuver, a weapon's, a press from a card in
        // play — requires no Discipline at all, so none of them survive
        // this: the whole of `abilityOptionsFor` goes with the credits
        // below. Card plays are filtered by the mode's own Discipline,
        // where the compiler can see it. docs/aim-design.md §5
        const gated = (cf.moveDisciplines?.[cf.awaiting] ?? null) !== null;
        if (!gated && cf.step === "range" && !maneuverBarred(cf, cf.awaiting)) {
          // "1 optional maneuver during that combat" (rush riders), or a
          // close-only credit for this round (Angel's Gift), which is
          // worth nothing once the range is already close.
          const closeOnly = cf.closeManeuvers[cf.awaiting] > 0 && cf.range === "long";
          if (
            usableCredits(this.state, cf, cf.awaiting, "maneuverCredits") > 0 ||
            (cf.roundManeuvers?.[cf.awaiting] ?? 0) > 0 ||
            (cf.maneuverOrPress?.[cf.awaiting] ?? 0) > 0 ||
            closeOnly
          ) {
            options.push({
              id: "maneuver:credit",
              kind: "useManeuver",
              label: closeOnly ? "Maneuver to close range" : "Maneuver (rush credit)",
              // Whether opening or closing helps this minion depends on
              // what it is holding, and the card's reach is not on the
              // permanent — so the engine says.
              ...this.reachOf(cf, cf.awaiting),
            });
          }
        }
        // "Once each round, this vampire may BURN 1 BLOOD to get one
        // maneuver" (Improvised Tactics [pro]). An effect, not a card cost,
        // so nothing reduces it [ANK 20210226]. Its own option beside the
        // credits, because it's the one that costs something. The bars on
        // the credits are its bars too. docs/anarchs-design.md §8.6
        if (!gated && cf.step === "range" && !maneuverBarred(cf, cf.awaiting)) {
          const sold = this.maneuverForSale(cf, cf.awaiting);
          if (sold) {
            options.push({
              id: "maneuver:blood",
              kind: "useManeuver",
              label: `Maneuver: burn ${sold.blood} blood (${sold.name})`,
              ...this.reachOf(cf, cf.awaiting),
              blood: sold.blood,
            });
          }
        }
        // "1 optional press, only usable to CONTINUE combat" (Righteous
        // Blade) — a restricted pool that can only ever buy the first of
        // the two options below (docs/weapon-riders-design.md §4).
        // Mighty Grapple's strike press is the same restriction for one
        // round only, so it joins the same count, and so does Ecstatic
        // Agony's, which is there while damage has landed this round.
        const continueOnly =
          usableCredits(this.state, cf, cf.awaiting, "pressesContinueOnly") +
          (cf.pressesContinueOnlyRound?.[cf.awaiting] ?? 0) +
          (cf.step === "press" ? damagedPresses(this.state, cf, cf.awaiting).length : 0);
        // "…only usable to END combat" (Qetu): the mirror pool, which can
        // only ever buy the `press:end` option below.
        const endOnly = cf.pressesEndOnly?.[cf.awaiting] ?? 0;
        const mandatory = owed ? 1 : 0;
        // "1 optional maneuver OR press" (Mind Tricks): the flexible
        // credit counts as a general press here, both directions.
        // Asked only in the press step, as before: a frame outside it may
        // carry no press pools at all.
        const generalPresses = (): number =>
          cf.presses[cf.awaiting] +
          usableCredits(this.state, cf, cf.awaiting, "pressesCombat") +
          (cf.maneuverOrPress?.[cf.awaiting] ?? 0);
        if (
          !gated &&
          cf.step === "press" &&
          generalPresses() + continueOnly + endOnly + mandatory > 0
        ) {
          const general = generalPresses();
          // A press credit continues combat — or cancels a press to
          // continue (p. 32). Each direction can be barred on its own:
          // "cannot press to continue" (Terror Frenzy), "cannot use presses
          // to END combat" (Drawing Out the Beast).
          if (!cf.willContinue) {
            // An END-only credit buys nothing here: there is no press to
            // continue for it to cancel yet.
            if (
              !pressBarred(cf, cf.awaiting, true) &&
              general + continueOnly + mandatory > 0
            ) {
              options.push({
                id: "press:continue",
                kind: "usePress",
                label: "Press: continue combat",
                toContinue: true,
              });
            }
          } else if (
            !pressBarred(cf, cf.awaiting, false) &&
            general + endOnly > 0
          ) {
            options.push({
              id: "press:end",
              kind: "usePress",
              label: "Press: cancel the press to continue",
              toContinue: false,
            });
          }
        }
        options.push(...this.handlerOptions(seat, window));
        if (!gated) options.push(...this.abilityOptionsFor(seat, window));
        return this.dp(seat, window, options);
      }
      case "chooseStrike": {
        // Acting minion chooses first, then the opponent (p. 30); in an
        // additional sub-round, only minions with additional strikes.
        const side = nextStriker(cf) ?? "acting";
        const seat = side === "acting" ? cf.actingSeat : cf.opposingSeat;
        const options: LegalOption[] = [];
        // "1 additional strike: DODGE" (Wind Dance superior) — the extra
        // sub-round's strike is the one the card names, not a free
        // choice. Offered alone, so the restriction is a property of the
        // option list and needs no second check at resolution.
        const forced = cf.strikeRound === "additional" ? cf.forcedAdditionalStrike[side] : null;
        if (forced === "dodge") {
          options.push({
            id: "strike:dodge",
            kind: "chooseStrike",
            label: "Strike: dodge (forced)",
            strike: "dodge",
          });
          options.push(...this.abilityOptionsFor(seat, "combat.chooseStrike"));
          this.refuseHand(seat, isCombatCard, { code: "barred", detail: "the strike is forced: dodge" });
          return this.dp(seat, "combat.chooseStrike", options);
        }
        // "This minion's INITIAL STRIKE this round WILL BE strike: hand
        // strike at +N damage" (Haymaker) — the normal round's twin of
        // the forced additional strike above: offered alone, so nothing
        // has to enforce it again at resolution. The bonus rides the
        // frame and is added where hand damage is computed.
        if (cf.strikeRound === "normal" && cf.forcedHandStrike?.[side] !== null && cf.forcedHandStrike?.[side] !== undefined) {
          options.push({
            id: "strike:hand",
            kind: "chooseStrike",
            label: `Hand strike at +${cf.forcedHandStrike[side]} damage (forced)`,
            strike: "hand",
          });
          options.push(...this.abilityOptionsFor(seat, "combat.chooseStrike"));
          this.refuseHand(seat, isCombatCard, {
            code: "barred",
            detail: "the strike is forced: hand strike",
          });
          return this.dp(seat, "combat.chooseStrike", options);
        }
        // A used weapon maneuver commits that weapon's strike (.44
        // ruling): no other initial strike may be chosen.
        //
        // …unless the committed WEAPON is gone. A commitment names a card,
        // and that card can be burned between the maneuver and the strike
        // (Conceal, a burn-equipment action, the bearer changing). The
        // commitment then bars the hand strike while the weapon it points
        // at offers nothing, and the striker is left with NO legal option
        // at all — which the fuzz found as an empty option list, not as an
        // error. A commitment to a card that has left play is no
        // commitment: the minion strikes with their hands.
        const committedCard = cf.committedStrike[side];
        const held = cf.heldStrike?.[side];
        if (held) {
          // The strike card was played for its maneuver, so this is its
          // strike and no other (p. 30). A card that isn't a strike is
          // still playable: an additional strike, an aim.
          options.push({
            id: "strike:card",
            kind: "chooseStrike",
            label: `Strike: ${held.name ?? "the card you maneuvered with"}`,
            strike: "card",
          });
          options.push(
            ...this.keepOptions(
              this.handlerOptions(seat, "combat.chooseStrike"),
              (o) =>
                o.kind !== "playCard" ||
                !this.handler(o.name).setsStrike?.(o.mode, o.params["variant"]),
              { code: "barred", detail: "the strike is committed to the card you maneuvered with" },
            ),
          );
        } else if (committedCard === null || this.findEntry(committedCard) === null) {
          options.push({
            id: "strike:hand",
            kind: "chooseStrike",
            label: "Hand strike",
            strike: "hand",
          });
          // "…they can strike: combat ends during the first round of the
          // resulting combat" (Night Terrors) — a strike granted by a
          // rider rather than printed on a card.
          if (
            cf.grantedCombatEnds[side] &&
            cf.round === 1 &&
            // "Strikes that are not hand strikes cannot be used this round"
            // (Immortal Grapple), as for the granted strikes below.
            !cf.handStrikesOnly &&
            // "…cannot strike: combat ends" (Dog Pack; Hunter's Mark
            // superior) bars the granted strike too.
            !combatEndsBarred(this.state, cf, side)
          ) {
            options.push({
              id: "strike:combatEnds",
              kind: "chooseStrike",
              label: "Strike: combat ends",
              strike: "combatEnds",
            });
          }
          // SPECIFIED strikes a card has granted — "1 additional ranged
          // strike: burn weapon" (Voracious Vermin), "can strike: dodge"
          // (Treasured Samadji). Spent when taken.
          // docs/weapon-riders-design.md §1
          //
          // "Strikes that are not hand strikes cannot be used this round"
          // (Immortal Grapple) takes them all off the table, along with
          // every weapon and card strike — a gate on OPTIONS, so nothing
          // has to enforce it a second time at resolution (§2).
          // Two grants of the same strike are one option: either pays for it.
          const same = (a: GrantedStrike, b: GrantedStrike): boolean =>
            a.kind === b.kind && (a.amount ?? 1) === (b.amount ?? 1);
          const grants = cf.handStrikesOnly ? [] : openGrants(cf, side);
          for (const g of grants.filter((x, i) => grants.findIndex((y) => same(x, y)) === i)) {
            if (g.kind === "burnEquipment") {
              // With nothing to burn it is simply not offered, the call
              // Heroic Might's version already takes.
              const foe = findMinion(this.state, side === "acting" ? cf.opposing : cf.acting);
              for (const p of foe?.attached ?? []) {
                if (!p.tags.includes("equipment")) continue;
                options.push({
                  id: `strike:burnEquipment:${p.card.id}`,
                  kind: "chooseStrike",
                  label: `Strike: burn ${p.card.name}`,
                  strike: "burnEquipment",
                  params: { equipment: p.card.id },
                });
              }
            } else if (g.kind === "dodge") {
              options.push({
                id: "strike:dodge",
                kind: "chooseStrike",
                label: "Strike: dodge",
                strike: "dodge",
              });
            } else if (g.kind === "stealBlood") {
              options.push({
                id: `strike:stealBlood:${g.amount ?? 1}`,
                kind: "chooseStrike",
                label: `Strike: steal ${g.amount ?? 1} blood (ranged)`,
                strike: "stealBlood",
                params: { amount: String(g.amount ?? 1) },
              });
            } else if (g.kind === "ranged" && g.longRange && cf.range === "long") {
              // "AT LONG RANGE, each round, this minion may strike for 2R
              // damage each strike" (Improvised Tactics).
              options.push({
                id: `strike:ranged:${g.amount ?? 1}`,
                kind: "chooseStrike",
                label: `Strike: ${g.amount ?? 1}R damage (${g.longRange.name})`,
                strike: "ranged",
                params: { amount: String(g.amount ?? 1) },
              });
            }
          }
          options.push(...this.handlerOptions(seat, "combat.chooseStrike"));
        } else {
          this.refuseHand(seat, isCombatCard, {
            code: "barred",
            detail: "the strike is committed to a weapon",
          });
        }
        options.push(...this.abilityOptionsFor(seat, "combat.chooseStrike"));
        // WHICH OF THESE ACTUALLY REACHES. A weapon's strike arrives as an
        // ability, so without this an agent at long range could tell only
        // that its bare hands do not reach and nothing about the gun it is
        // holding (docs/ai-combat-range-design.md §5.1). Stamped centrally
        // here rather than at each weapon, so no card has to remember.
        return this.dp(
          seat,
          "combat.chooseStrike",
          options.map((o) => {
            if (o.kind !== "useAbility") return o;
            const h = this.handler(this.findEntry(o.source)?.card.name ?? "");
            // Of Kerrie's two strikes, only the second reaches.
            const ranged =
              o.params["version"] === "alternate" ? h?.weaponStrike?.alternate?.ranged : h?.weaponProfile?.ranged;
            return ranged || (h?.ownStrike !== undefined && ownStrikeRanged(h.ownStrike))
              ? { ...o, strikeReaches: true }
              : o;
          }),
        );
      }
      case "damageResolution": {
        const pd = cf.pendingDamage[0];
        if (!pd) throw new Error("damageResolution with empty queue");
        const victim = findMinion(this.state, pd.minion);
        const victimSeat = victim?.controller ?? cf.actingSeat;
        // Prevention is an impulse cycle, not a single question: a minion
        // NOT in this combat may prevent damage in it, and it may belong
        // to any Methuselah (p. 28). The victim's controller still goes
        // first (p. 31).
        //
        // RECORDED DEVIATION: the cycle carries the victim's seat plus
        // only those other seats that COULD play something here, where
        // beforeRange/beforeStrikes/endOfRound ask every seat
        // unconditionally. Damage resolution runs once per pending damage
        // item — several times a round — so cycling four seats through an
        // empty window each time multiplies decisions with no content and
        // no outcome. See docs/outside-combat-design.md §2.
        //
        // "Could" is the deck-gated question (shape B,
        // docs/meialua-ideas-design.md §2.2): an in-play ability, or a
        // hand, library or store holding a prevention card at all. Asking
        // whether the HAND held a playable one told the table so.
        if (!cf.damageCycle || cf.damageCycleLen !== cf.pendingDamage.length) {
          const order = sequencingOrder(this.state, victimSeat, []).filter(
            (s) => s === victimSeat || this.seatCouldPlayIn(s, "combat.damageResolution"),
          );
          cf.damageCycle = newCycle(order);
          cf.damageCycleLen = cf.pendingDamage.length;
        }
        const seat = cycleSeat(cf.damageCycle);
        const side = pd.minion === cf.acting ? "acting" : "opposing";
        return this.dp(seat, "combat.damageResolution", [
          passOption("No (more) damage prevention"),
          // "Can prevent N damage during the resulting combat" (Beast
          // Meld) — a stored credit, spent one point at a time.
          // A prevention CREDIT belongs to a combatant (Beast Meld gave it
          // to them), so it is offered only to the victim's own seat — a
          // bystander cannot spend someone else's credit.
          // A first-round-only credit (Precognition) counts here too, and
          // is spent first — it expires with the round. So does a
          // per-round RATE (Bear's Skin superior, Tranquility Shield),
          // whose remaining points are the grant minus what this round
          // has already spent. One button, whichever bucket pays: the
          // player is choosing to prevent a point, not to do bookkeeping.
          // A credit the damage's `noPreventBy` filters out is not offered,
          // the same gate a prevention CARD gets (§4).
          ...(preventPoints(cf, side, pd) > 0 && seat === victimSeat
            ? [
                {
                  id: "prevent:credit",
                  kind: "preventCredit" as const,
                  label: `Prevent 1 damage (credit, ${preventPoints(cf, side, pd)} left)`,
                },
              ]
            : []),
          ...(seat === victimSeat ? this.initialStrikeBuyOption(cf, side, pd) : []),
          ...(seat === victimSeat ? this.strikeEscapeOption(pd) : []),
          ...this.handlerOptions(seat, "combat.damageResolution"),
          // In-play prevention abilities (War Ghoul's each-round 1).
          ...this.abilityOptionsFor(seat, "combat.damageResolution"),
        ]);
      }
    }
  }

  // -- applying choices -----------------------------------------------------

  choose(optionId: string): void {
    if (isTableCommand(optionId)) {
      this.tableCommand(optionId);
      return;
    }
    const dp = this.decide(false);
    if (!dp) throw new Error("no decision pending");
    const option = dp.options.find((o) => o.id === optionId);
    if (!option) {
      throw new Error(
        `illegal option "${optionId}" for ${dp.seat} in ${dp.window}; ` +
          `legal: ${dp.options.map((o) => o.id).join(", ")}`,
      );
    }
    this.state.commandLog.push({
      seq: this.state.decisionSeq,
      seat: dp.seat,
      option: option.id,
    });
    this.state.decisionSeq += 1;
    this.chooser = dp.seat;
    try {
      this.applyOption(option);
    } finally {
      this.chooser = null;
    }
    // Settle immediately so callers observe a stable state after every
    // choice (resolutions, ousting, game end) — decision() stays idempotent.
    this.settle();
  }

  /**
   * The seat answering the decision being applied, set by `choose` around
   * `applyOption` — so `currentSeatOfTop` is, by definition, the seat that
   * chose. It read the FRAME instead, and the turn frame answers with the
   * turn seat even in the window it hands to OTHER Methuselahs ("during
   * any Methuselah's unlock phase"): a seat card used there was credited to
   * the turn seat, and Life Boon's steal paid the debtor back its own pool.
   * Never saved — it lives only inside one `choose`.
   * docs/victory-points-design.md §5
   */
  private chooser: SeatId | null = null;

  private applyOption(option: LegalOption): void {
    const top = this.top();
    if (!top) throw new Error("no frame");

    switch (option.kind) {
      case "pass":
        this.applyPass(top);
        return;
      case "takeAction":
        this.announceAction(top as TurnFrame, option.minion, option.action, {
          targetMinion: option.targetMinion,
          rescueActorPortion: option.rescueActorPortion,
          ...(option.equipFrom && option.equipCards
            ? { equipFrom: { from: option.equipFrom, cards: [...option.equipCards] } }
            : {}),
        });
        return;
      case "endMinionPhase": {
        const tf = top as TurnFrame;
        // "After each Methuselah's minion phase ENDS, …" (Thirst) — fired
        // before the influence phase opens, and before `tf.phase` moves,
        // because the clause asks about the phase that is closing.
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onMinionPhaseEnd?.(entry, owner, tf.seat, this);
        }
        tf.phase = "influence";
        // "Do not replace until your INFLUENCE phase" (Lupine Assault).
        const iseat = getSeat(this.state, tf.seat);
        const influenceDue = drawsDueFor(iseat.id, iseat.delayedDrawsInfluence ?? 0);
        iseat.delayedDrawsInfluence = 0;
        this.releaseReplacements(influenceDue);
        // Transfers are granted at the start of the influence phase:
        // 1/2/3 on the game's first three turns, then 4 (p. 35) — plus
        // statics from permanents (Information Highway).
        let bonus = 0;
        for (const p of getSeat(this.state, tf.seat).permanents) {
          bonus += p.statics.transfers ?? 0;
        }
        // "If Ingrid is ready at the start of your influence phase, you get
        // +2 transfers": this IS that start (§9.7 group 4).
        for (const m of getSeat(this.state, tf.seat).minions) {
          bonus += conditionalStaticNoAction(this.state, m, "transfers");
        }
        tf.transfersLeft = Math.min(tf.turnNumber, 4) + bonus;
        // "During your influence phase, …" (Frontal Assault) — every card
        // in play sees the phase begin (docs/granted-rush-design.md §6).
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onInfluencePhase?.(entry, owner, tf.seat, this);
        }
        return;
      }
      case "useAbility": {
        // A rider's offer, not a card in play: "burn N blood to unlock
        // after block resolution" (Truth in Darkness).
        if (option.source.startsWith("unlockForBlood:")) {
          if (top.kind !== "combat") throw new Error("unlock offer outside combat");
          const side = option.params["side"] === "acting" ? "acting" : "opposing";
          const id = side === "acting" ? top.acting : top.opposing;
          const cost = top.unlockForBlood[side];
          top.unlockForBlood[side] = 0; // one offer, spent either way
          if (cost > 0) this.emit({ type: "BloodBurned", minion: id, amount: cost });
          this.emit({ type: "MinionUnlocked", minion: id });
          return;
        }
        // "That vampire may end combat before range is chosen" (Monomancy):
        // recorded, so the card's outcome attaches it, then ended through
        // the same landing the equipment version uses.
        if (option.source === "opposingMayEnd") {
          if (top.kind !== "combat" || !top.opposingMayEnd) throw new Error("end offer outside combat");
          top.opposingMayEnd.taken = true;
          this.endCombatFromOutside();
          return;
        }
        // "…can choose to cancel the resulting combat" (Stone Travel).
        if (option.source === "actorMayCancel") {
          if (top.kind !== "combat") throw new Error("cancel offer outside combat");
          this.cancelCombat("actionBlocked");
          return;
        }
        // A counter on a Methuselah, not a card in play (§13.2): applied
        // by the card that gave it, by name.
        if (option.source.startsWith("seatCounter:")) {
          const card = option.params["card"] ?? "";
          const h = this.registry[card];
          if (option.params["act"] === "seatCounterNow") {
            if (top.kind !== "turn") throw new Error("a counter's effect outside the unlock phase");
            this.askSeatCounter(top, option.source.slice("seatCounter:".length));
          } else {
            if (!h?.useSeatCounter) throw new Error(`${card} has no seat counter use`);
            h.useSeatCounter(option, this);
          }
        } else if (option.params["act"] === "upkeepNow") {
          if (top.kind !== "turn") throw new Error("a card's upkeep outside the unlock phase");
          this.takeUpkeep(top, option.source);
        } else {
          const dpSeat = this.currentSeatOfTop();
          const entry = this.findPermanent(option.source);
          const handler = this.handler(entry.card.name);
          if (!handler.useAbility) throw new Error(`${entry.card.name} has no ability`);
          // Locate the owner (seat + bearing minion, if attached).
          let owner: { seat: SeatId; minion: MinionId | null } = {
            seat: dpSeat,
            minion: null,
          };
          for (const s of this.state.seats) {
            for (const m of s.minions) {
              if (m.attached.some((p) => p.card.id === option.source)) {
                owner = { seat: s.id, minion: m.id };
              }
            }
          }
          handler.useAbility(entry, owner, option, this);
        }
        // "If at any point any Methuselah uses a card or effect, the
        // acting Methuselah again gets the impulse back" (p. 8) — for
        // windows driven by the impulse cycle. The combat alternation
        // steps (range/press/strike/damage) sequence themselves. Every
        // frame that carries a `cycle` is listed: the referendum was
        // missing, so an ability used in polling (Yoruba Shrine) left the
        // caller's earlier pass counted and polling ended without them.
        // The window is the frame under any question that the ability
        // raised (Michael Luther), or the same would happen again.
        // docs/anarchs-design.md §8.5
        const t = [...this.state.frames].reverse().find((f) => f.kind !== "choice");
        if (
          t &&
          (t.kind === "action" ||
            t.kind === "blockAttempt" ||
            t.kind === "cardPlay" ||
            t.kind === "referendum" ||
            t.kind === "oust" ||
            t.kind === "torpor" ||
            t.kind === "burning")
        ) {
          cycleRewind(t.cycle);
        }
        if (
          t &&
          t.kind === "combat" &&
          (t.step === "beforeRange" ||
            t.step === "beforeStrikes" ||
            t.step === "beforeResolution" ||
            t.step === "endOfRound")
        ) {
          cycleRewind(t.cycle);
        }
        return;
      }
      case "transferToVampire": {
        const tf = top as TurnFrame;
        tf.transfersLeft -= 1;
        this.emit({
          type: "PoolMovedToUncontrolled",
          seat: tf.seat,
          minion: option.minion,
        });
        // "For each blood counter you TRANSFER to the chosen vampire during
        // your influence phase, move one counter from the blood bank to
        // this card" (Tomb of Rameses III) — after the counter has landed,
        // so a card that reads the total sees this one
        // (docs/uncontrolled-graduation-design.md §4).
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onTransferToUncontrolled?.(
            entry,
            owner,
            tf.seat,
            option.minion,
            this,
          );
        }
        return;
      }
      case "transferToPool": {
        const tf = top as TurnFrame;
        tf.transfersLeft -= 2;
        this.emit({
          type: "CounterMovedToPool",
          seat: tf.seat,
          minion: option.minion,
        });
        return;
      }
      case "cryptDraw": {
        const tf = top as TurnFrame;
        tf.transfersLeft -= 4;
        const seat = getSeat(this.state, tf.seat);
        const cryptTop = seat.crypt[0];
        if (!cryptTop) throw new Error("crypt draw from empty crypt");
        this.emit({ type: "PoolBurned", seat: tf.seat, amount: 1 });
        this.emit({ type: "CryptCardDrawn", seat: tf.seat, minion: cryptTop.id });
        return;
      }
      case "mergeVampires": {
        const tf = top as TurnFrame;
        tf.transfersLeft -= option.transfers;
        this.emit({ type: "PoolBurned", seat: tf.seat, amount: 1 });
        this.mergeVampires(tf.seat, option.minion, option.with);
        return;
      }
      case "influenceOut": {
        const tf = top as TurnFrame;
        this.moveUncontrolledToReady(tf.seat, option.minion);
        return;
      }
      case "gainEdgePool": {
        const tf = top as TurnFrame;
        this.emit({ type: "PoolGained", seat: tf.seat, amount: 1 });
        tf.edgeDone = true;
        return;
      }
      case "announceWithdrawal": {
        // The announcement alone does nothing (p. 38): it starts a turn's
        // probation, and the withdrawal succeeds only if the seat reaches
        // its next unlock phase having lost no blood and no pool and
        // fought nothing.
        this.emit({ type: "WithdrawalAnnounced", seat: (top as TurnFrame).seat });
        return;
      }
      case "burnOptionDiscard": {
        // p. 17: discard and replace, once per Methuselah per unlock
        // phase. `top` is the turn frame whether the turn seat or another
        // seat holds the window. docs/burn-option-design.md
        const tf = top as TurnFrame;
        this.discardFromHand(option.seat, option.card, true);
        tf.burnOptionUsed = [...(tf.burnOptionUsed ?? []), option.seat];
        return;
      }
      case "discard": {
        const tf = top as TurnFrame;
        // A discard spends a discard phase action (p. 37); with only the
        // default one, this ends the turn exactly as before.
        tf.discardActionsLeft = (tf.discardActionsLeft ?? 1) - 1;
        const discardTax = this.tableStatic("discardActionPoolTax");
        if (discardTax > 0) {
          this.emit({ type: "PoolBurned", seat: tf.seat, amount: discardTax });
        }
        this.discardCard(tf.seat, option.card);
        if ((tf.discardActionsLeft ?? 0) <= 0) {
          // `endTurn` rewrites the TOP frame. If the replacement draw raised
          // a choice, that is not this frame — wait for it to resolve.
          if (this.top() === tf) this.endTurn(tf);
          else tf.endTurnWhenSurfaced = true;
        }
        return;
      }
      case "playCard":
        // "Choose X minions" (Bloodlust) is asked first, the card still in
        // hand; the last answer plays it.
        if (this.raisePrePlayPick(option)) return;
        this.playCard(option);
        return;
      case "payToCancel": {
        if (top.kind !== "cardPlay") throw new Error("payToCancel outside a card play");
        // Held BEFORE the payment: discarding the price replaces the card
        // (p. 7), and that draw can push a frame of its own.
        const cp = top;
        const ptc = top.payToCancel;
        if (!ptc) throw new Error("payToCancel with no payer");
        // "ANY Methuselah can cancel this card" — whoever took the option.
        const payer = ptc.seat === "any" ? this.currentSeatOfTop() : ptc.seat;
        if (option.pool > 0) {
          this.emit({ type: "PoolBurned", seat: payer, amount: option.pool });
        }
        // Crocodile's Tongue: the blocking minion pays in blood or life.
        // An ally at 0 life is burned by the depletion sweep (p. 8).
        if (ptc.minionBlood && findMinion(this.state, ptc.minionBlood.minion)) {
          this.emit({ type: "BloodBurned", minion: ptc.minionBlood.minion, amount: ptc.minionBlood.amount });
        }
        // The card currency (Target Vitals): the discards are a COST, but
        // p. 7 still replaces them — "whenever an effect removes cards
        // from your hand, immediately draw up to match your hand size".
        for (const id of (option.params?.["discard"] ?? "").split(",").filter(Boolean)) {
          this.discardFromHand(payer, id, true);
        }
        // "Cancel this card as it is played". The cost is NOT refunded:
        // Sudden Reversal prints "its cost is not paid" and Golconda
        // prints nothing of the kind (§2, reading 1) — unless the card
        // says so itself, as Personal Involvement does.
        this.cancelPendingCard(ptc.refundsCost === true, cp, payer);
        return;
      }
      case "cancelBlock": {
        if (top.kind !== "blockAttempt") throw new Error("cancelBlock outside a block");
        // Only flag it. The attempt resolves when the impulse cycle goes
        // quiescent, exactly as `forceFail` does — others may still want
        // to respond in this window, and reusing that path means the
        // withdrawal cannot get the sequencing wrong on its own.
        top.cancelled = true;
        cyclePass(top.cycle);
        return;
      }
      case "burnForIntercept": {
        if (top.kind !== "blockAttempt") throw new Error("burnForIntercept outside a block");
        const af = this.action()!;
        const seat = cycleSeat(top.cycle);
        const currency = option.currency ?? "blood";
        const i = af.interceptBurnGrants.findIndex(
          (g) =>
            g.minion === option.minion &&
            g.currency === currency &&
            (currency === "blood" || g.payer === seat),
        );
        const grant = af.interceptBurnGrants[i]!;
        if (currency === "pool") {
          this.emit({ type: "PoolBurned", seat, amount: 1 });
        } else {
          this.emit({ type: "BloodBurned", minion: option.minion, amount: 1 });
        }
        // "Once this action" is spent; a repeatable grant stays.
        if (grant.once) af.interceptBurnGrants.splice(i, 1);
        this.emit({
          type: "InterceptModified",
          actionId: top.actionId,
          minion: option.minion,
          delta: 1,
          source: grant.source,
        });
        // An effect hands the impulse back to the acting Methuselah (p. 8);
        // a repeatable grant may be burned again on the blocker's next turn
        // in the cycle.
        cycleRewind(top.cycle);
        return;
      }
      case "burnForBleed": {
        if (top.kind !== "blockAttempt" && top.kind !== "action") {
          throw new Error("burnForBleed outside an action");
        }
        const af = this.action()!;
        const grants = af.bleedBurnGrants ?? [];
        const i = grants.findIndex((g) => g.minion === option.minion);
        const grant = grants[i]!;
        // "Once during the current action": spent.
        grants.splice(i, 1);
        this.emit({ type: "BloodBurned", minion: option.minion, amount: 1 });
        // No "(limited)", which is about action modifier cards (p. 20).
        this.emit({
          type: "BleedAmountModified",
          actionId: af.actionId,
          delta: grant.amount,
          source: grant.source,
          limited: false,
        });
        // An effect hands the impulse back to the acting Methuselah (p. 8).
        cycleRewind(top.cycle);
        return;
      }
      case "burnForPenalty": {
        if (top.kind !== "blockAttempt") throw new Error("burnForPenalty outside a block");
        const af = this.action()!;
        const grants = af.interceptPenaltyGrants ?? [];
        const i = grants.findIndex((g) => g.minion === af.acting);
        const grant = grants[i]!;
        // "Once this action": spent.
        grants.splice(i, 1);
        this.emit({ type: "BloodBurned", minion: af.acting, amount: 1 });
        this.emit({
          type: "InterceptModified",
          actionId: top.actionId,
          minion: option.minion,
          delta: -1,
          source: grant.source,
        });
        // An effect hands the impulse back to the acting Methuselah (p. 8).
        cycleRewind(top.cycle);
        return;
      }
      case "markRedList": {
        const tf = top as TurnFrame;
        tf.masterActionsLeft -= 1;
        this.emit({ type: "RedListMarked", seat: tf.seat, minion: option.minion });
        return;
      }
      case "burnForUnlock": {
        // Fiendish Tongue's discard-phase unlock. One chance: the
        // permission is spent whether or not the minion later re-locks.
        const m = getMinion(this.state, option.minion);
        if (m.discardPhaseUnlockFree) {
          this.emit({ type: "MinionUnlocked", minion: option.minion });
          delete m.discardPhaseUnlockFree;
          return;
        }
        this.emit({ type: "BloodBurned", minion: option.minion, amount: 1 });
        this.emit({ type: "MinionUnlocked", minion: option.minion });
        m.discardPhaseUnlock = false;
        return;
      }
      case "declareBlock": {
        if (top.kind !== "action") throw new Error("block outside action");
        const blocker = getMinion(this.state, option.minion);
        // The toll is paid to make the attempt, whether or not it succeeds
        // (docs/block-tax-design.md §3).
        const actor = findMinion(this.state, top.acting);
        const toll = blockTollFor(top, blocker, actor, this.state);
        if (toll) this.emit({ type: "BloodBurned", minion: blocker.id, amount: toll });
        this.payLibraryBlockToll(blocker, actor);
        top.step = "B";
        this.emit({
          type: "BlockDeclared",
          actionId: top.actionId,
          seat: blocker.controller,
          blocker: blocker.id,
        });
        this.state.frames.push({
          kind: "blockAttempt",
          actionId: top.actionId,
          blockerSeat: blocker.controller,
          blocker: blocker.id,
          cycle: newCycle(
            sequencingOrder(this.state, top.actingSeat, defendersFor(this.state, top)),
          ),
        });
        // Cards that answer a block being declared, before the attempt
        // resolves (Rebel). The forced-block path in startAutoBlock fires
        // the same hook — both are blocks.
        this.notifyBlockDeclared(top, blocker.id);
        return;
      }
      case "chooseStrike": {
        if (top.kind !== "combat") throw new Error("strike outside combat");
        const side = nextStriker(top);
        if (!side) throw new Error("no striker awaiting a strike");
        if (option.strike === "card") {
          // Chosen, and announced, when the card was played at range. The
          // commitment was for this strike only (p. 30).
          const held = releaseHeldStrike(top, side);
          if (!held) throw new Error("no strike card held");
          top.strikes[side] = held;
          // What a card played since gave is its own, not this strike's.
          delete top.strikeGiftsFrom;
          return;
        }
        // A granted strike is SPENT when taken, whichever kind it is — for
        // good, or for this round (`eachRound`). Two grants of one kind can
        // differ in size (Hunger of Marduk beside Kraken's Kiss), and the
        // one-time grant is spent before the recurring one.
        const grants = openGrants(top, side)
          .filter(
            (g) =>
              g.kind === option.strike &&
              (g.kind !== "stealBlood" || String(g.amount ?? 1) === (option.params?.["amount"] ?? "1")),
          )
          .sort((a, b) => Number(a.eachRound ?? false) - Number(b.eachRound ?? false));
        const takenGrant = grants[0];
        if (option.strike === "ranged") {
          // "…each strike": taking it doesn't spend it (Improvised Tactics).
          const from = takenGrant?.longRange;
          if (!from) throw new Error("ranged strike with no grant");
          top.strikes[side] = {
            ...HAND_STRIKE,
            source: "card",
            name: from.name,
            damage: takenGrant.amount ?? 1,
            ranged: true,
            disciplines: [...from.disciplines],
          };
          this.emit({
            type: "StrikeChosen",
            minion: side === "acting" ? top.acting : top.opposing,
            strike: from.name,
          });
          return;
        }
        if (takenGrant?.eachRound) takenGrant.takenInRound = top.round;
        else if (takenGrant) {
          const all = top.grantedStrikes![side];
          all.splice(all.indexOf(takenGrant), 1);
        }
        if (option.strike === "burnEquipment") {
          const equipment = option.params?.["equipment"];
          if (!equipment) throw new Error("burnEquipment strike with no equipment");
          this.chooseBurnEquipmentStrike(
            side === "acting" ? top.acting : top.opposing,
            "burn weapon",
            equipment,
          );
          return;
        }
        if (option.strike === "stealBlood") {
          // "Strike, ranged: steal N blood or life (becoming blood)" —
          // the strike moves blood instead of dealing damage (p. 33), and
          // an ally's life is the same field (§3).
          top.strikes[side] = {
            ...HAND_STRIKE,
            damage: 0,
            ranged: true,
            stealBlood: Number(option.params?.["amount"] ?? "1"),
          };
          this.emit({
            type: "StrikeChosen",
            minion: side === "acting" ? top.acting : top.opposing,
            strike: "steal blood",
          });
          return;
        }
        if (option.strike === "dodge") {
          top.strikes[side] = { ...HAND_STRIKE, damage: 0, dodge: true };
          this.emit({
            type: "StrikeChosen",
            minion: side === "acting" ? top.acting : top.opposing,
            strike: "dodge",
          });
          return;
        }
        if (option.strike === "combatEnds") {
          top.grantedCombatEnds[side] = false; // one use
          // A combat-ends strike does no damage, so it is a hand strike
          // with the flag and no damage — the shape `strikeCombatEnds`
          // builds from a card.
          top.strikes[side] = { ...HAND_STRIKE, damage: 0, combatEnds: true };
          this.emit({
            type: "StrikeChosen",
            minion: side === "acting" ? top.acting : top.opposing,
            strike: "combat ends",
          });
          return;
        }
        top.strikes[side] = { ...HAND_STRIKE };
        this.emit({
          type: "StrikeChosen",
          minion: side === "acting" ? top.acting : top.opposing,
          strike: "hand",
        });
        return;
      }
      case "chooseTerms": {
        if (top.kind !== "referendum") throw new Error("terms outside referendum");
        top.terms = { ...(option.step?.terms ?? option.params) };
        // One answer of several: ask the caller for the next. Nothing is
        // announced until the terms are whole (p. 27).
        if (option.step && !option.step.done) return;
        // The sentence the caller was shown, kept for the table's vote
        // bar: the params alone cannot be read back into one safely
        // (`ReferendumFrame.termsLabel`).
        top.termsLabel = option.step?.says ?? option.label;
        this.emit({
          type: "TermsChosen",
          actionId: top.actionId,
          terms: top.terms,
        });
        top.step = "polling";
        // What the CARD does with its own terms before anyone votes; a
        // referendum to burn a card in play isn't its own.
        if (top.cardName && !top.fromCardInPlay) {
          this.handler(top.cardName).onTermsChosen?.(top, this);
        }
        return;
      }
      case "castVote": {
        if (top.kind !== "referendum") throw new Error("vote outside referendum");
        this.castVoteInto(top, cycleSeat(top.cycle), option);
        // Casting is using an effect: the impulse rewinds (p. 8).
        cycleRewind(top.cycle);
        return;
      }
      case "cancelVotes": {
        if (top.kind !== "referendum") throw new Error("cancelVotes outside referendum");
        // "…can lock to cancel that anarch's votes and ballots" (Emissary):
        // the abstain cards' own phrase, so the abstain reading — un-cast
        // and barred (docs/abstain-gate-design.md).
        this.emit({ type: "MinionLocked", minion: option.minion });
        this.forceAbstain(option.target);
        cycleRewind(top.cycle);
        return;
      }
      case "diablerizeOffer": {
        if (top.kind !== "diablerieOffer") throw new Error("offer outside frame");
        // Take the offer: pop first so commitDiablerie's blood-hunt
        // referendum lands on the still-pending (failed) leave-torpor
        // action frame, not on this offer.
        const { diablerist, victim } = top;
        this.pop();
        this.commitDiablerie(diablerist, victim);
        return;
      }
      case "answerChoice": {
        if (top.kind === "secret") {
          const seat = secretSeat(top);
          const answer = option.params["answer"] ?? "";
          if (seat === null || !(top.answers[seat] ?? []).includes(answer)) {
            throw new Error("not a legal secret answer");
          }
          top.picks[seat] = answer;
          this.emit({ type: "SecretPicked", seat, cardId: top.cardId });
          if (secretSeat(top) !== null) return;
          // The last hand is out: show them all at once, then resolve.
          const frame = top;
          this.pop();
          this.emit({ type: "SecretRevealed", cardId: frame.cardId, key: frame.key, picks: { ...frame.picks } });
          this.registry[frame.cardName]?.resolveSecret?.(frame, this);
          return;
        }
        if (top.kind !== "choice") throw new Error("choice outside frame");
        // Pop first, so a handler that raises a follow-up question (the
        // discard-down loop) lands on a clean stack.
        const frame = top;
        this.pop();
        this.applyChoiceFor(frame, option);
        return;
      }
      case "useEntryAction": {
        if (option.rule === "redListRush") {
          this.announceEntryAction(null, option.minion, {
            targetMinion: option.params["target"]!,
            stealth: 1,
            cost: { blood: RED_LIST_RUSH_COST },
            // Asked again at resolution: a minion that is no longer Red List
            // or changed hands makes the action fizzle [LSJ 20070411].
            rushTargetFilter: RED_LIST_RUSH_TARGET,
          });
          return;
        }
        // Locate the entry and its bearer; the handler announces via
        // ops.announceEntryAction.
        const entry = this.findPermanent(option.source);
        let owner: { seat: SeatId; minion: MinionId | null } = {
          seat: this.currentSeatOfTop(),
          minion: null,
        };
        for (const s of this.state.seats) {
          for (const m of s.minions) {
            if (m.attached.some((p) => p.card.id === option.source)) {
              owner = { seat: s.id, minion: m.id };
            }
          }
        }
        const handler = this.handler(entry.card.name);
        if (!handler.useActionOption) {
          throw new Error(`${entry.card.name} grants no actions`);
        }
        handler.useActionOption(entry, owner, option, this);
        return;
      }
      case "useManeuver": {
        if (top.kind !== "combat") throw new Error("maneuver outside combat");
        const side = top.awaiting;
        // Spend the close-only credit first when it is legal: it expires
        // with the round, where an ordinary credit lasts the combat.
        if (option.blood !== undefined) {
          const sold = this.maneuverForSale(top, side);
          if (!sold) throw new Error("no maneuver for sale");
          if (sold.perCombat !== undefined) this.markUsedThisCombat(sold.perCombat);
          else sold.usedIn = top.round;
          this.emit({ type: "BloodBurned", minion: top[side], amount: sold.blood });
        } else if (top.closeManeuvers[side] > 0 && top.range === "long") {
          top.closeManeuvers[side] -= 1;
        } else if (top.roundManeuvers && top.roundManeuvers[side] > 0) {
          // Then the unrestricted round credit, which also expires with
          // the round (Alacrity, Survivalist).
          top.roundManeuvers[side] -= 1;
        } else if (usableCredits(this.state, top, side, "maneuverCredits") > 0) {
          spendCredit(this.state, top, side, "maneuverCredits");
        } else if (top.maneuverOrPress && top.maneuverOrPress[side] > 0) {
          // LAST: the maneuver-or-press credit (Mind Tricks) could still
          // have bought a press, so every narrower credit pays first.
          top.maneuverOrPress[side] -= 1;
        } else {
          throw new Error("maneuver with no credit");
        }
        top.range = top.range === "close" ? "long" : "close";
        top.awaiting = side === "acting" ? "opposing" : "acting";
        top.declines = 0;
        this.emit({ type: "RangeSet", range: top.range });
        return;
      }
      case "initialStrikeBuy": {
        if (top.kind !== "combat") throw new Error("prevention outside combat");
        const pd = top.pendingDamage[0];
        if (!pd || !top.initialStrikeBuy) throw new Error("no initial strike to prevent");
        const side = pd.minion === top.acting ? "acting" : "opposing";
        top.initialStrikeBuy.usedRound[side] = top.round;
        // "…this vampire may BURN 1 blood" — not a card cost, so no cost
        // reducer touches it [ANK 20210226].
        this.emit({ type: "BloodBurned", minion: pd.minion, amount: option.cost });
        // "Prevent ALL damage from the opposing minion's initial strike":
        // every item that strike made on this vampire, not only the head
        // one (Dragon's Breath Rounds pushes a second, aggravated packet).
        for (let i = top.pendingDamage.length - 1; i >= 0; i--) {
          const item = top.pendingDamage[i]!;
          if (item.minion !== pd.minion || item.source !== pd.source || !item.fromInitialStrike) {
            continue;
          }
          this.lowerDamage(top, item, item.amount, top.initialStrikeBuy.by?.[side] ?? []);
          top.pendingDamage.splice(i, 1);
        }
        return;
      }
      case "strikeEscape": {
        if (top.kind !== "combat") throw new Error("prevention outside combat");
        const pd = top.pendingDamage[0];
        if (!pd?.escapeBlood) throw new Error("no strike to escape");
        this.emit({ type: "BloodBurned", minion: pd.minion, amount: option.cost });
        // "Prevent ALL damage from THIS strike": every packet it stamped on
        // this minion (the Superior Mettle sweep above).
        for (let i = top.pendingDamage.length - 1; i >= 0; i--) {
          const item = top.pendingDamage[i]!;
          if (item.minion !== pd.minion || item.source !== pd.source || !item.escapeBlood) continue;
          this.lowerDamage(top, item, item.amount, []);
          top.pendingDamage.splice(i, 1);
        }
        delete top.damageCycle;
        delete top.damageCycleLen;
        return;
      }
      case "preventCredit": {
        if (top.kind !== "combat") throw new Error("prevention outside combat");
        const pd = top.pendingDamage[0];
        if (!pd) throw new Error("no damage to prevent");
        const side = pd.minion === top.acting ? "acting" : "opposing";
        // Shortest-lived bucket first: the first-round pool is gone at the
        // end of round 1, the per-round rate at the end of THIS round,
        // and only `preventCredits` survives the combat (the
        // `closeManeuvers` rule, extended to a third bucket).
        const roundPool = top.preventCreditsRound?.[side] ?? [];
        const usable = usableRoundCredits(top, side, pd);
        // What the card behind the point required. The other two buckets hold
        // points from an action's cards, and no Fortitude card gives one.
        let requires: readonly string[] = [];
        if (top.round === 1 && top.preventCreditsFirstRound[side] > 0) {
          top.preventCreditsFirstRound[side] -= 1;
        } else if (top.preventPerRound[side] - top.preventPerRoundUsed[side] > 0) {
          requires = top.preventPerRoundBy?.[side][top.preventPerRoundUsed[side]] ?? [];
          top.preventPerRoundUsed[side] += 1;
        } else if (usable.length > 0) {
          // The round pool before the combat pool: it is gone at the end of
          // this round either way, and a filtered entry is NOT spendable —
          // so spend a point the filter allows, not simply the first one.
          requires = usable[0]!;
          roundPool.splice(roundPool.indexOf(usable[0]!), 1);
        } else {
          top.preventCredits[side] -= 1;
        }
        this.lowerDamage(top, pd, 1, requires);
        // Fully prevented — nothing left to mend (p. 31).
        if (pd.amount <= 0) top.pendingDamage.shift();
        return;
      }
      case "usePress": {
        if (top.kind !== "combat") throw new Error("press outside combat");
        const side = top.awaiting;
        // Shortest-lived / most restricted first: a continue-only credit
        // is worthless for anything but this option, so spending a
        // general one ahead of it would strand it (the `closeManeuvers`
        // rule, docs/weapon-riders-design.md §4). Then round credits,
        // then per-combat ones (retainer statics).
        const restrictedRound = top.pressesContinueOnlyRound;
        const endOnly = top.pressesEndOnly;
        // The Chainsaw's press is the most restricted of all — one round,
        // one direction — so an owed one is spent before any other. Mighty
        // Grapple's is one round and one direction too, but optional.
        if (option.toContinue && this.mandatoryPressOwed(top, side)) {
          (top.mandatoryPressSpent ??= []).push(side);
        } else if (option.toContinue && restrictedRound && restrictedRound[side] > 0) {
          restrictedRound[side] -= 1;
        } else if (option.toContinue && damagedPresses(this.state, top, side).length > 0) {
          // Ecstatic Agony's: only in a round that hurt, so before the
          // pool that works in any round.
          this.markUsedThisCombat(damagedPresses(this.state, top, side)[0]!.card.id);
        } else if (option.toContinue && usableCredits(this.state, top, side, "pressesContinueOnly") > 0) {
          spendCredit(this.state, top, side, "pressesContinueOnly");
        } else if (!option.toContinue && endOnly && endOnly[side] > 0) endOnly[side] -= 1;
        else if (top.presses[side] > 0) top.presses[side] -= 1;
        else if (usableCredits(this.state, top, side, "pressesCombat") > 0) spendCredit(this.state, top, side, "pressesCombat");
        // LAST: the maneuver-or-press credit (Mind Tricks) could still have
        // bought a maneuver. docs/malkavian-design.md §14.1
        else if (top.maneuverOrPress && top.maneuverOrPress[side] > 0) top.maneuverOrPress[side] -= 1;
        else throw new Error("press with no credit");
        top.willContinue = option.toContinue;
        top.awaiting = side === "acting" ? "opposing" : "acting";
        top.declines = 0;
        this.emit({
          type: "PressUsed",
          seat: side === "acting" ? top.actingSeat : top.opposingSeat,
          toContinue: option.toContinue,
        });
        if (option.toContinue) this.pressToContinueToll(top, side);
        else this.restandTrapPress(top);
        return;
      }
    }
  }

  private applyPass(top: Frame): void {
    switch (top.kind) {
      case "turn":
        this.applyTurnPass(top);
        return;
      case "action":
        // Passing in state A is the sticky decline: "that Methuselah
        // cannot declare any block attempt until the end of the action
        // unless the target of the action changes" (p. 27 A.3).
        if (top.step === "A") {
          const seat = cycleSeat(top.cycle);
          if (
            blockEligibleSeats(this.state, top).includes(seat) &&
            !top.declinedBlocks.includes(seat)
          ) {
            top.declinedBlocks.push(seat);
            this.emit({ type: "BlocksDeclined", actionId: top.actionId, seat });
          }
        }
        cyclePass(top.cycle);
        return;
      case "blockAttempt":
      case "cardPlay":
      case "referendum":
      case "oust":
      case "torpor":
      case "burning":
        cyclePass(top.cycle);
        return;
      case "choice":
        // "You can …" declined: the question simply goes away.
        this.pop();
        return;
      case "secret":
        throw new Error("a secret choice cannot be declined");
      case "diablerieOffer":
        // Declined: pop the offer; the leave-torpor action then fails
        // (settle resolves the underlying af.step "blocked").
        this.pop();
        return;
      case "combat":
        this.applyCombatPass(top);
        return;
    }
  }

  private applyTurnPass(tf: TurnFrame): void {
    const between = tf.betweenActions ? this.nextBetweenActionsSeat(tf) : null;
    if (between !== null) {
      tf.betweenActions?.push(between);
      return;
    }
    switch (tf.phase) {
      case "unlock": {
        // Mirror turnDecision: the turn's seat passes first; afterwards a
        // pass comes from the other seat currently holding the window.
        const edgeNeeded = this.state.edge === tf.seat && !tf.edgeDone;
        const ownAbilities =
          !tf.unlockAbilitiesDone &&
          this.unlockWindowOptions(tf.seat).length > 0;
        // The withdrawal offer opens this window too, so declining it has
        // to close the turn seat's turn at it — otherwise the pass falls
        // through and the OTHER seats' "during any unlock phase" cards
        // never get asked (which is what broke the Homunculus test).
        const mayWithdraw = !tf.unlockAbilitiesDone && this.canAnnounceWithdrawal(tf.seat);
        if (edgeNeeded || ownAbilities || mayWithdraw) {
          tf.edgeDone = true; // declined the Edge pool
          tf.unlockAbilitiesDone = true;
          return;
        }
        const other = this.nextUnlockAbilitySeat(tf);
        if (other !== null) tf.unlockOthersDone.push(other);
        return;
      }
      case "master":
        tf.phase = "minion";
        // "…at the beginning of his or her MINION PHASE" (Faithful
        // Servant). The family had openers for master, influence and
        // discard and a CLOSER for the minion phase, and nothing here
        // (docs/retainer-upkeep-design.md §1).
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onMinionPhase?.(entry, owner, tf.seat, this);
        }
        return;
      case "minion":
        throw new Error("minion phase uses endMinionPhase, not pass");
      case "influence": {
        // "AT THE END OF your influence phase, …" (Tomb of Rameses III) —
        // fired before `tf.phase` moves, because the clause asks about the
        // phase that is closing. The `onMinionPhaseEnd` treatment.
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onInfluencePhaseEnd?.(entry, owner, tf.seat, this);
        }
        tf.phase = "discard";
        // "You receive by default one discard phase action" (p. 37).
        tf.discardActionsLeft = 1;
        // "+1 hand size until your next DISCARD PHASE" (Fotini) — it
        // lifts as the phase OPENS, before the hand is measured, which is
        // what makes it different from an end-of-turn grant.
        {
          const expiring = (tf.handSizeBonus ?? []).filter(
            (g) => g.until === "discardPhase" && g.seat === tf.seat,
          );
          if (expiring.length > 0) {
            tf.handSizeBonus = (tf.handSizeBonus ?? []).filter((g) => !expiring.includes(g));
            this.expireHandSizeBonus(expiring);
          }
        }
        // "Do not replace until your next DISCARD phase" (Mirror Walk)
        // comes due as the phase opens (p. 50), after any discard that the
        // bonus above asked for.
        const dseat = getSeat(this.state, tf.seat);
        const discardDue = drawsDueFor(
          dseat.id,
          dseat.delayedDrawsDiscard ?? 0,
          dseat.delayedDrawsDiscardBy,
        );
        dseat.delayedDrawsDiscard = 0;
        dseat.delayedDrawsDiscardBy = [];
        this.releaseReplacements(discardDue);
        // "…unlock the acting minion during the NEXT discard phase"
        // (Powder of Rigidity) — whoever's phase it is, because the card
        // says "the next", not "your next". docs/equip-unlocks-design.md §2
        for (const s of this.state.seats) {
          for (const m of s.minions) {
            if (m.unlocksInDiscardPhase !== true) continue;
            m.unlocksInDiscardPhase = false;
            if (m.locked && !unlockSuppressed(this.state, m.id)) {
              this.emit({ type: "MinionUnlocked", minion: m.id });
            }
          }
        }
        // "…winner pays 1 pool toward his or her debt during his or her
        // discard phase until the debt is repaid" (Temptation of Greater
        // Power). Not optional, and the last pool counts: a debtor on 1
        // pays it and is ousted. docs/auctions-design.md §4
        const debt = dseat.poolDebt ?? 0;
        if (debt > 0) {
          this.emit({ type: "PoolBurned", seat: dseat.id, amount: 1 });
          this.emit({ type: "PoolDebtChanged", seat: dseat.id, debt: debt - 1 });
        }
        // "During your discard phase, your predator takes control of this
        // card" (The Coven) — every card in play sees the phase begin,
        // the `onMasterPhase` / `onInfluencePhase` pattern.
        // docs/cross-table-masters-design.md §4
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onDiscardPhase?.(entry, owner, tf.seat, this);
        }
        return;
      }
      case "discard":
        this.endTurn(tf);
        return;
    }
  }

  private applyCombatPass(cf: CombatFrame): void {
    switch (cf.step) {
      case "beforeRange":
      case "beforeStrikes":
      case "beforeResolution":
      case "goingToTorpor":
      case "endOfRound":
        cyclePass(cf.cycle);
        return;
      case "range":
      case "press": {
        // Declining in the alternation protocol; two consecutive declines
        // settle the step (p. 29 maneuvers, p. 32 presses).
        cf.declines += 1;
        cf.awaiting = cf.awaiting === "acting" ? "opposing" : "acting";
        if (cf.declines >= 2) {
          if (cf.step === "range") {
            this.emit({ type: "RangeSet", range: cf.range });
            cf.step = "beforeStrikes";
            cf.cycle = newCycle(this.combatOrder(cf));
          } else {
            cf.step = "endOfRound";
            cf.cycle = newCycle(this.combatOrder(cf));
            // A Trap's or Frenzy's press still waiting is spent with the step.
            cf.trapPressesQueued = 0;
          }
        }
        return;
      }
      case "damageResolution": {
        // Prevention is a cycle now (a bystander may prevent, p. 28), so
        // one seat passing is not the end of it — the damage resolves only
        // when everyone has declined.
        if (cf.damageCycle) {
          cyclePass(cf.damageCycle);
          if (!cycleQuiescent(cf.damageCycle)) return;
        }
        const pd = cf.pendingDamage.shift();
        if (!pd) throw new Error("no pending damage");
        delete cf.damageCycle; // the next item gets its own window
        delete cf.damageCycleLen;
        this.damageSettled(cf, pd);
        return;
      }
      case "chooseStrike":
        throw new Error("strike choice cannot be passed");
    }
  }

  /** Damage that is done being prevented, applied (p. 31). Vampires mend:
   *  burn 1 blood per point, torpor if they cannot mend everything. Allies
   *  burn 1 life per point, no mend decision, no torpor — at 0 life the
   *  settle sweep burns them (p. 31–32). Called from combat's damage
   *  resolution step and by unpreventable damage dealt outside combat
   *  (Daring the Dawn — docs/block-tax-design.md §6). */
  /**
   * The ONE place damage enters a combat's pending queue — strikes,
   * retainer output and the `combatRoundDamage` statics all come here.
   *
   * It exists so that "all damage inflicted on vampires during this combat
   * is aggravated" (Dawn Operation) has a single site to act on. There
   * were two push sites before, which is two chances for the next damage
   * source to quietly miss the rule.
   *
   * The clause says "on vampires", so an ally or retainer is untouched —
   * they treat aggravated as normal damage anyway (p. 32), but tagging
   * them would make the log say something the card does not.
   *
   * Returns false only when the damage is inflicted UNSUCCESSFULLY, on a
   * victim immune to its source (p. 32): the strike's own "successfully
   * inflicts" riders in `resolveStrikes` read it.
   */
  private pushPendingDamage(cf: CombatFrame, pd: PendingDamage): boolean {
    const victim = findMinion(this.state, pd.minion);
    // "Carolina is immune to damage from allies and retainers": inflicted
    // unsuccessfully (p. 32), so not inflicted at all, even unpreventable
    // [LSJ 20010627]. First, before any prevention or bonus: no packet, so
    // no prevention window opens and Target Vitals's rider below never
    // fires. docs/hand-play-design.md §14.17.4
    if (victim && immuneToDamage(this.state, victim, pd.source, pd)) {
      this.emit({ type: "DamageImmune", minion: pd.minion, amount: pd.amount, source: pd.source });
      this.backfireWeapons(cf, pd);
      return false;
    }
    // "Prevent all damage from the opposing minion's strikes this round"
    // (Rolling with the Punches superior). Checked HERE, at the single
    // chokepoint, so retainer output and combatRoundDamage statics are
    // covered too — a check in the prevention window would miss both.
    //
    // Which SIDE the damage comes from. A source that is not a combatant
    // (Alejandro Aguirre, who locks from outside the combat — wave 130) is
    // on neither side: before wave 130 every non-null source was taken for
    // a combatant, and anything not the acting minion read as the opposing.
    const srcSide =
      pd.source === null
        ? null
        : pd.source === cf.acting
          ? ("acting" as const)
          : pd.source === cf.opposing
            ? ("opposing" as const)
            : null;
    if (srcSide && cf.preventAllFrom[srcSide]) {
      this.backfireWeapons(cf, pd);
      this.lowerDamage(cf, pd, pd.amount, cf.preventAllFromBy?.[srcSide] ?? []);
      return true;
    }
    // "Damage inflicted on Selena by a werewolf is aggravated" — the
    // victim's own static, read through the one helper every damage site
    // with a source uses. docs/tremere-antitribu-design.md §8
    const aggravated =
      pd.aggravated ||
      (!!cf.allDamageAggravated && victim?.kind === "vampire") ||
      (!!victim && damageAggravatedAgainst(this.state, victim, pd.source));
    // "If ANY damage from this strike is SUCCESSFULLY INFLICTED, they
    // take +N damage from this strike" (Target Vitals) — so the bonus
    // rides an item that already has damage on it, which is neither a
    // strike bonus (applied even when prevented to nothing) nor separate
    // damage (which would get its own prevention window).
    // docs/round-end-design.md §3
    let amount = pd.amount;
    if (srcSide && amount > 0 && cf.aimRiders) {
      const striker = srcSide;
      const struck = striker === "acting" ? cf.opposing : cf.acting;
      // "…on the OPPOSING MINION": a strike that lands on a retainer or on
      // a bystander is not what the card is waiting for.
      if (pd.minion === struck) {
        for (const r of cf.aimRiders[striker]) amount += r.damage ?? 0;
        this.fireAimRiders(cf, striker);
      }
    }
    // "Inflicts +N damage with RANGED strikes" (Noluthando). A property of
    // the STRIKER, added at this one chokepoint so it reaches the damage
    // however the strike was declared. Ranged strikes already work at
    // close range, which is what the card's parenthetical is confirming —
    // so only the bonus is new (docs/crypt-wave-3.md §4).
    if (pd.source !== null && srcSide) {
      const striker = findMinion(this.state, pd.source);
      const side = srcSide;
      if (striker && cf.strikes[side]?.ranged) {
        for (const p of striker.attached) amount += p.statics.rangedDamageBonus ?? 0;
      }
    }
    // "Each strike or damaging effect made by the OPPOSING MINION against
    // Nephandus in combat inflicts 1 less damage." Last, after every bonus
    // above, so the strike is reduced ONCE however it was built — an Aim
    // card's damage is not reduced separately [LSJ 20091123-2] — and an
    // unpreventable packet is reduced too: reducing is not preventing
    // [LSJ 20100519]. Environmental damage has a null source and is not
    // reduced [PIB 20111017]. docs/tremere-antitribu-design.md §4
    if (pd.source !== null && victim && amount > 0) {
      const opposing = pd.minion === cf.acting ? cf.opposing : pd.minion === cf.opposing ? cf.acting : null;
      if (opposing !== null && pd.source === opposing) {
        const cut = opposingDamageReductionOf(victim);
        if (cut > 0) {
          amount = Math.max(0, amount - cut);
          // A strike reduced to nothing inflicts nothing: no packet, and
          // so no prevention window with nothing in it.
          if (amount === 0) return true;
        }
      }
    }
    const resolved: PendingDamage = { ...pd, amount, aggravated };
    this.emit({
      type: "DamageInflicted",
      minion: resolved.minion,
      amount: resolved.amount,
      source: resolved.source,
      aggravated: resolved.aggravated,
    });
    cf.pendingDamage.push(resolved);
    this.backfireWeapons(cf, resolved);
    return true;
  }

  /**
   * "If the opposing minion inflicts any damage on this minion at LONG RANGE
   * (EVEN IF IT IS PREVENTED), this weapon is burned and the bearer takes 2
   * aggravated (non-strike) damage" (Improvised Flamethrower), one trigger for
   * each copy. Asked as damage is inflicted, before any prevention, and also
   * where damage is ignored: "even if it is prevented or ignored"
   * [LSJ 20040802].
   *
   * Only the opposing minion's OWN damage: a retainer is the source of its
   * damage [ANK 20180612], and environmental damage has none (owner,
   * docs/laibon-design.md §5 question 16). The 2 is nobody's strike and nobody's
   * damage, so it triggers nothing here. docs/laibon-design.md §2, K5
   */
  private backfireWeapons(cf: CombatFrame, pd: PendingDamage): void {
    if (cf.range !== "long" || pd.amount <= 0 || pd.fromRetainer) return;
    const foe = pd.minion === cf.acting ? cf.opposing : pd.minion === cf.opposing ? cf.acting : null;
    if (foe === null || pd.source !== foe) return;
    for (const p of [...(findMinion(this.state, pd.minion)?.attached ?? [])]) {
      const hurt = p.statics.backfiresAtLongRange;
      if (!hurt) continue;
      this.burnPermanent(p.card.id);
      this.pushPendingDamage(cf, { minion: pd.minion, amount: hurt.amount, source: null, aggravated: true });
    }
  }

  /**
   * "This combat, <X> takes N damage each round" (Carrion Crows, Weather
   * Control) — one firing of one rider.
   *
   * Environmental damage: `source: null`, so it cannot be dodged and
   * `preventAllFrom` (keyed on the damaging side) does not touch it. It
   * still goes through `pushPendingDamage`, the single chokepoint, so
   * Dawn Operation's combat-wide aggravation applies without this site
   * knowing about it. docs/round-recurring-combat-design.md §3
   */
  private inflictRoundDamage(cf: CombatFrame, r: CombatRoundDamageRider): void {
    if (r.thisRoundOnly && cf.round !== r.startRound) return;
    // A non-ranged "each round" damage applies at close range only, the
    // same rule retainer output follows (p. 31).
    if (!r.ranged && cf.range === "long") return;
    const amount = r.escalate ? r.amount + (cf.round - r.startRound) : r.amount;
    if (amount <= 0) return;
    const victims: MinionId[] =
      r.targets === "both"
        ? [cf.acting, cf.opposing]
        : [r.from === "acting" ? cf.opposing : cf.acting];
    for (const id of victims) {
      const victim = findMinion(this.state, id);
      // A combatant can leave play at any point in a combat.
      if (!victim) continue;
      const pd: PendingDamage = { minion: id, amount, source: null, aggravated: false };
      if (r.unpreventable) pd.unpreventable = true;
      this.pushPendingDamage(cf, pd);
      if (!r.retainers) continue;
      // "…and each retainer on them". A retainer is a card in play, not a
      // MinionId, so it cannot be a PendingDamage victim; its life is
      // burned directly. Honest only because such damage is unpreventable
      // — there is no window being skipped.
      for (const p of [...victim.attached]) {
        if (p.life === undefined) continue;
        this.burnRetainerLife(p.card.id, Math.min(p.life, amount));
      }
    }
    // Damage inflicted outside the damage-resolution step (Weather
    // Control fires before range) has no window to wait for when nobody
    // can answer it; the drain resolves exactly those items.
    this.drainAutoPrevented(cf);
  }

  /**
   * Pop pending-damage items off the HEAD of the queue while they need no
   * decision, and report whether anything moved.
   *
   * Two kinds qualify. **Auto-prevented** (Flesh of Marble): a second
   * damage in a round where one has already landed — discarded with a
   * `DamagePrevented` event. **Unpreventable** (Weather Control): the
   * damage-resolution window contains nothing but prevention, so an item
   * nobody can prevent would open a window whose only option is Pass.
   *
   * Called from the `damageResolution` settle case, which covers both
   * entries into the step — the first item of the round, and every
   * subsequent item once one resolves. docs/round-recurring-combat-design.md §5
   */
  private drainAutoPrevented(cf: CombatFrame): boolean {
    let moved = false;
    for (;;) {
      const pd = cf.pendingDamage[0];
      // A vampire about to be burned is asked about first; `closeBurning`
      // comes back here.
      if (!pd || this.burnWaiting()) return moved;
      const side = pd.minion === cf.acting ? "acting" : pd.minion === cf.opposing ? "opposing" : null;
      // "…and prevent 1 damage from the opposing minion's strike during
      // this strike resolution" (Stunt Cycle) — stamped on the item when
      // it was pushed. Automatic, the Forearm Block rule below: fewer
      // points are all prevented [RTR 20041202] and the rest is lost
      // [ANK 20200318]. docs/brujah-antitribu-design.md §7.3
      if ((pd.preventAuto ?? 0) > 0) {
        const points = pd.preventAuto!;
        delete pd.preventAuto;
        this.lowerDamage(cf, pd, points, []);
        if (pd.amount <= 0) cf.pendingDamage.shift();
        delete cf.damageCycle;
        delete cf.damageCycleLen;
        moved = true;
        continue;
      }
      // "Prevent N damage from the opposing minion's next HAND STRIKE
      // this round" (Forearm Block). Automatic, like every other
      // prevention the engine applies without asking: the card was
      // already played, and its points are not optional.
      const pool = side ? (cf.preventHandStrike?.[side] ?? 0) : 0;
      if (side && pool > 0 && pd.fromHandStrike) {
        // "If FEWER points are being resolved, the effect prevents all of
        // those points" [RTR 20041202] — and the remainder is then LOST,
        // because the card says "prevent", not "can prevent"
        // [ANK 20200318]. One strike, one use.
        cf.preventHandStrike![side] = 0;
        this.lowerDamage(cf, pd, pool, []);
        if (pd.amount <= 0) cf.pendingDamage.shift();
        delete cf.damageCycle;
        delete cf.damageCycleLen;
        moved = true;
        continue;
      }
      const rule = side ? cf.autoPreventAfterFirst[side] : null;
      const auto =
        !!side &&
        rule !== null &&
        // Damage that waits with its strike resolution has landed too: no
        // more of it can be prevented.
        (cf.damageTakenThisRound[side] > 0 ||
          !!cf.strikeBatch?.held.some((h) => h.minion === pd.minion && h.amount > 0)) &&
        (rule === "all" || !pd.aggravated);
      if (auto) {
        // Flesh of Marble requires Protean.
        this.lowerDamage(cf, pd, pd.amount, []);
        cf.pendingDamage.shift();
      } else if (pd.unpreventable) {
        cf.pendingDamage.shift();
        this.damageSettled(cf, pd);
      } else {
        return moved;
      }
      delete cf.damageCycle;
      delete cf.damageCycleLen;
      moved = true;
    }
  }

  /** Damage applied inside a combat: the ordinary resolution plus the
   *  per-round tally `autoPreventAfterFirst` reads. One wrapper rather
   *  than two call sites remembering to bump it — the `pushPendingDamage`
   *  lesson on the other end of the pipe. */
  private resolveCombatDamage(cf: CombatFrame, pd: PendingDamage): void {
    const side = pd.minion === cf.acting ? "acting" : pd.minion === cf.opposing ? "opposing" : null;
    // Only a point that actually lands counts as "successfully inflicted";
    // a fully prevented item never reaches here.
    if (side && pd.amount > 0) cf.damageTakenThisRound[side] += pd.amount;
    const before = findMinion(this.state, pd.minion);
    // "If Violet successfully inflicts 2 or more damage with a hand strike to
    // an opposing vampire": one strike's own packet, after prevention, and
    // Bundi's strike counts [LSJ 20090902]. Noted here, applied as the combat
    // ends, once each combat (owner, docs/tzimisce-design.md §5 question 4).
    if (side && pd.fromHandStrike && before?.kind === "vampire") {
      const striker = pd.source === null ? null : findMinion(this.state, pd.source);
      const opposes = striker?.id === (side === "acting" ? cf.opposing : cf.acting);
      const hit =
        opposes &&
        striker?.attached.some(
          (p) =>
            p.statics.handStrikeCapacityLoss !== undefined &&
            pd.amount >= p.statics.handStrikeCapacityLoss.damage,
        );
      if (hit && !cf.capacityLossAtEnd?.includes(pd.minion)) {
        (cf.capacityLossAtEnd ??= []).push(pd.minion);
      }
    }
    // The Wooden Stake's own damage, over the whole combat, after
    // prevention (owner, 2026-12-18). Only a vampire is sent to torpor.
    if (pd.torporOver && pd.amount > 0 && before?.kind === "vampire") {
      const key = `${pd.torporOver.card}:${pd.minion}`;
      const total = (cf.stakeDamage?.[key] ?? 0) + pd.amount;
      (cf.stakeDamage ??= {})[key] = total;
      if (total > pd.torporOver.damage) {
        (cf.stakeVictims ??= []).push({
          card: pd.torporOver.card,
          minion: pd.minion,
          by: pd.source,
        });
      }
    }
    // Kraken's Kiss: after prevention, from any source. Counted on the strike
    // until it resolves, and on the combat from then on.
    if (side && pd.amount > 0) {
      const chosen = cf.strikes[side]?.torporAfterDamage;
      if (chosen) chosen.taken += pd.amount;
      if (cf.damageWatch) {
        cf.damageWatch = cf.damageWatch.filter((w) => {
          if (w.minion !== pd.minion) return true;
          w.taken += pd.amount;
          return !this.overDamageWatch(cf, w, pd.source);
        });
      }
    }
    // "Blood LOST to damage" is not "damage taken": a vampire who cannot
    // mend everything burns only what they had, and an ally burns life,
    // not blood. Measured across the whole resolution so every path —
    // mend, torpor, aggravated — is covered by one read
    // (docs/last-combat-design.md §2).
    const bloodBefore = before?.kind === "vampire" ? before.blood : null;
    this.applyResolvedDamage(pd);
    // "…if the opposing vampire is BURNED during this weapon's strike
    // resolution" (Sword of the Archangel). Recorded here, the one
    // chokepoint for damage actually inflicted, because an after-combat
    // rider cannot see HOW the victim died (§6).
    if (side && bloodBefore !== null) {
      // A burned vampire is gone, and lost every drop they had.
      const after = findMinion(this.state, pd.minion);
      const lost = bloodBefore - (after?.blood ?? 0);
      if (lost > 0) {
        cf.bloodLostThisRound ??= { acting: 0, opposing: 0 };
        cf.bloodLostThisRound[side] += lost;
      }
    }
    // A VAMPIRE: an ally emptied by damage is now burned on the spot too,
    // and "the opposing vampire is burned" is not about one. One that may
    // still be saved takes the name along, for when it burns.
    const waiting = findMinion(this.state, pd.minion)?.burnPending;
    if (side && before?.kind === "vampire" && (waiting || !findMinion(this.state, pd.minion))) {
      const striker = side === "acting" ? "opposing" : "acting";
      const name = cf.strikes[striker]?.name;
      if (name && waiting) waiting.strike = name;
      else if (name) (cf.burnedByStrike ??= []).push(name);
    }
  }

  /** Has a damage total been reached? Then the minion joins the ones sent to
   *  torpor once the damage is handled (`stakeVictims`). */
  private overDamageWatch(
    cf: CombatFrame,
    w: { minion: MinionId; limit: number; taken: number },
    by: MinionId | null,
  ): boolean {
    if (w.taken < w.limit) return false;
    (cf.stakeVictims ??= []).push({ minion: w.minion, by });
    return true;
  }

  private applyResolvedDamage(pd: PendingDamage): void {
    // A minion can leave play before its damage resolves.
    const m = findMinion(this.state, pd.minion);
    if (!m) return;
    if (m.kind === "ally") {
      // Allies treat aggravated as normal damage (p. 32).
      const burn = Math.min(m.blood, pd.amount);
      if (burn > 0) {
        this.emit({ type: "BloodBurned", minion: m.id, amount: burn });
      }
      // Emptied, it is burned HERE rather than by `burnDepleted` at the
      // next settle, which fired no combat-leave hook — so a minion killed
      // by a strike never left its combat as far as Egidia Arrú or
      // Sociopath could tell, and nothing knew whose strike it was.
      if (burn > 0 && m.blood <= 0) {
        this.burnMinion(m.id);
        this.notifyCombatLeave(m.id, pd.source);
      }
      return;
    }
    // "This vampire treats aggravated damage as normal damage for the
    // remainder of this round" (Skin of Night). Asked HERE, at the one
    // place "aggravated" means "cannot be mended" — the item itself stays
    // aggravated, which is what keeps Resilience's non-aggravated
    // prevention off it [LSJ 20040812-2]. docs/armour-design.md §3
    const cf = this.state.frames.find((f) => f.kind === "combat");
    // "He treats aggravated damage as normal damage IN COMBAT" (Gotsdam) is
    // the standing, whole-combat form of the same question.
    const asNormal =
      pd.treatAsNormal ||
      (cf?.kind === "combat" &&
        ((cf.aggravatedAsNormalRound ?? []).includes(pd.minion) ||
          (isReady(m) && m.attached.some((p) => p.statics.aggravatedAsNormalInCombat === true))));
    if (pd.aggravated && !asNormal) {
      // Aggravated cannot be mended (p. 34). An already-wounded (in
      // torpor) vampire burns 1 blood per point to prevent destruction,
      // else is burned; otherwise it goes straight to torpor (wounded).
      // One GOING to torpor is already wounded (Minor Boon's window), and
      // so is one whose torpor waits for the combat's end (Undead
      // Persistence: "still considered wounded and can be burned as normal").
      // One about to be burned (Reform Body's window) was wounded already.
      if (m.inTorpor || m.torporPending || m.torporDeferred || m.burnPending) {
        if (m.blood >= pd.amount) {
          if (pd.amount > 0) this.emit({ type: "BloodBurned", minion: m.id, amount: pd.amount });
        } else {
          this.burnByDamage(m, pd.source);
        }
      } else {
        // The FIRST point wounds; every point after it lands on a wounded
        // vampire, who "must burn 1 blood to prevent their destruction"
        // (p. 32: Tamoszius, on 2 blood, takes 3 aggravated — "wounded by
        // 1 point, and so he must burn 2 blood … leaving him empty and in
        // torpor"). Burned, "they go directly to the ash heap. They do not
        // go through torpor first." This sent every unwounded vampire to
        // torpor whatever the amount (docs/auctions-design.md §5).
        const rest = Math.max(0, pd.amount - 1);
        if (rest > m.blood) {
          this.burnByDamage(m, pd.source);
          return;
        }
        if (rest > 0) this.emit({ type: "BloodBurned", minion: m.id, amount: rest });
        this.vampireToTorpor(m.id, pd.source);
      }
      return;
    }
    const mendable = Math.min(m.blood, pd.amount);
    if (mendable > 0) {
      this.emit({ type: "BloodBurned", minion: m.id, amount: mendable });
      this.emit({ type: "DamageMended", minion: m.id, amount: mendable });
    }
    if (pd.amount > mendable) this.vampireToTorpor(m.id, pd.source);
  }

  /** Aggravated damage the vampire can't pay for burns it (p. 32). If a card
   *  may still replace that (Reform Body), the points it COULD pay for have
   *  taken its blood first: "must burn 1 blood" for each one. */
  private burnByDamage(m: MinionState, by: MinionId | null): void {
    this.wouldBurn(m.id, { damage: { by } }, () => {
      if (m.blood > 0) this.emit({ type: "BloodBurned", minion: m.id, amount: m.blood });
    });
  }

  /**
   * The tolls a minion's own cards charge it for ATTEMPTING an action, just
   * after `ActionAnnounced` (owner, hand-play-design.md §9.5 answer 14) —
   * ONE helper for all three announce paths (built-in
   * actions, action cards, granted actions), because a toll written into
   * one path is skipped by the other two. Kaymakli Barrier's was, for every
   * directed action card and every granted rush, since it arrived.
   * docs/bearer-rush-grants-design.md §6
   *
   * Both pay what the minion has and never go below zero; the minion phase
   * gate (`affordsActionToll`) keeps a bearer who cannot pay either one from
   * being offered the action at all [ANK 20180327].
   */
  private chargeActionTolls(
    m: MinionState,
    directed: boolean,
    kind: "hunt" | "enterCombat" | "other",
  ): void {
    // "DIRECTED actions cost this vampire an additional blood" (Kaymakli
    // Barrier) — a surcharge carried by a card ON THE ACTOR.
    if (directed) {
      const tax = Math.min(directedSurchargeOf(m), m.blood);
      if (tax > 0) this.emit({ type: "BloodBurned", minion: m.id, amount: tax });
    }
    // "…must burn 2 blood to attempt any action except hunts and actions to
    // enter combat" (Enrage superior).
    const toll = Math.min(actionTollFor(m, kind), m.blood);
    if (toll > 0) this.emit({ type: "BloodBurned", minion: m.id, amount: toll });
  }

  /**
   * The basic equip action from another minion you control (p. 20): one
   * option for each non-empty set of cards `actor` may take from one
   * source, because "the equipment you wish to take must be announced as
   * the action is announced" (owner, 2026-12-18,
   * docs/brujah-camarilla-design.md §12.5). Any other minion you control
   * is a source, a vampire in torpor included; the actor is a ready one.
   */
  private equipFromOptions(own: readonly MinionState[], actor: MinionState): LegalOption[] {
    const out: LegalOption[] = [];
    for (const from of own) {
      if (from.id === actor.id) continue;
      const items = from.attached.filter((p) => mayTakeEquipment(this.registry, from, p, actor));
      // Every subset, by bitmask. A minion carries few items; each set is
      // checked again so that two cards with one "only one" key never ride
      // in the same action.
      for (let mask = 1; mask < 1 << items.length; mask++) {
        const set = items.filter((_, i) => (mask & (1 << i)) !== 0);
        const keys: string[] = [];
        let ok = true;
        for (const p of set) {
          if (!mayTakeEquipment(this.registry, from, p, actor, keys)) {
            ok = false;
            break;
          }
          const k = this.registry[p.card.name]?.exclusiveKey;
          if (k) keys.push(k);
        }
        if (!ok) continue;
        const cards = set.map((p) => p.card.id);
        out.push({
          id: `equip:${actor.id}:${from.id}:${cards.join(",")}`,
          kind: "takeAction",
          label: `${actor.name}: equip with ${set.map((p) => p.card.name).join(", ")} from ${from.name}`,
          minion: actor.id,
          action: "equip",
          equipFrom: from.id,
          equipCards: cards,
        });
      }
    }
    return out;
  }

  private announceAction(
    tf: TurnFrame,
    minionId: string,
    kind: ActionKind,
    opts: {
      targetMinion?: MinionId | undefined;
      rescueActorPortion?: number | undefined;
      equipFrom?: { from: MinionId; cards: CardInstanceId[] };
    } = {},
  ): void {
    const m = getMinion(this.state, minionId);
    const actionId = this.freshId("action-");
    // "Not usable if any NON-MANDATORY actions have been performed this turn"
    // (Uncontrolled Impulse). Counted here, before the hunt spends anything,
    // because a hunt by a vampire with no blood is MANDATORY (p. 21) and a
    // count taken later could not tell the two apart.
    // docs/avoiding-the-block-design.md §2
    // Phillipe Rigaud's diablerie of an older vampire is mandatory too.
    const victim = kind === "diablerize" && opts.targetMinion ? findMinion(this.state, opts.targetMinion) : null;
    if (!(kind === "hunt" && mustHunt(m)) && !(victim && owesDiablerie(m, victim))) {
      tf.nonMandatoryActions = (tf.nonMandatoryActions ?? 0) + 1;
    }
    // "Taking an action locks the acting minion" (p. 19); all details are
    // fixed at announcement (p. 25).
    this.emit({ type: "MinionLocked", minion: m.id });

    let target: SeatId | null = null;
    const directed = this.builtInDirected(tf.seat, kind, opts.targetMinion ?? null);
    let inherentStealth = 0;
    let targetMinion: MinionId | null = null;
    let rescueSplit: { fromActor: number; fromVictim: number } | null = null;
    let cost: { blood: number } | null = null;
    if (kind === "becomeAnarch") {
      // Undirected, +1 stealth (p. 24). "All details of the action are
      // defined when the action is announced, including … the cost" (p. 25),
      // so another Anarch who comes or goes mid-action doesn't move it.
      inherentStealth = 1;
      const blood = becomeAnarchCost(this.state, m);
      if (blood === null) throw new Error(`${m.id} can't become Anarch`);
      cost = { blood };
    } else if (kind === "bleed") {
      m.bledThisTurn = true; // one bleed per minion per turn (p. 20)
      target = preyOf(this.state, tf.seat); // default target: your prey
    } else if (kind === "hunt" && opts.targetMinion) {
      // "…can steal 1 blood from a younger vampire as a Ⓓ HUNT action"
      // (Restricted Vitae): a hunt, so every hunt rule asks about it, but
      // directed at the target's controller, and with no stealth printed —
      // the basic hunt's +1 is the basic hunt's (p. 21). Once per turn
      // [RBK action-card-or-card-in-play]. docs/hunt-success-design.md §5
      targetMinion = opts.targetMinion;
      target = getMinion(this.state, targetMinion).controller;
      m.huntedThisPhase = true;
      (m.cannotRepeat ??= []).push("stealHunt");
    } else if (kind === "hunt" || kind === "leaveTorpor") {
      inherentStealth = 1; // +1 inherent stealth (p. 21, p. 24)
      // "Vampires do not get the normal +1 stealth when hunting" (Strained
      // Vitae Supply). Only here, the DEFAULT hunt: a hunt announced from a
      // card never reaches this line, and keeps what it prints
      // [PIB 20120204]. Leaving torpor keeps its +1.
      if (kind === "hunt" && defaultHuntStealthRemoved(this.state)) inherentStealth = 0;
      // "…who did not hunt during that minion phase" (Thirst) is answered
      // by ANNOUNCING one: "the hunt need not be successful for a vampire
      // to avoid the effect" [LSJ 20050727].
      if (kind === "hunt") m.huntedThisPhase = true;
    } else if (kind === "equip") {
      // Undirected, +1 stealth by default (p. 20). Unlicensed Taxicab "offers
      // the additional stealth on actions to equip it from another friendly
      // minion as well, even with other equipment in the same action"
      // [LSJ 20060222].
      inherentStealth = 1;
      for (const id of opts.equipFrom?.cards ?? []) {
        const name = this.findEntry(id)?.card.name;
        if (name !== undefined) inherentStealth += this.registry[name]?.extraEquipStealth ?? 0;
      }
    } else if (kind === "diablerize" || kind === "rescue") {
      // Directed at the torpor vampire's controller if different, else
      // undirected; +1 stealth when same controller, 0 when different
      // (p. 23, p. 24).
      targetMinion = opts.targetMinion ?? null;
      if (!targetMinion) throw new Error(`${kind} without a target`);
      if (directed) {
        target = getMinion(this.state, targetMinion).controller;
        inherentStealth = 0;
      } else {
        inherentStealth = 1;
      }
      if (kind === "rescue") {
        const price = rescuePrice(getMinion(this.state, targetMinion), "default");
        const fromActor = opts.rescueActorPortion ?? price;
        rescueSplit = { fromActor, fromVictim: price - fromActor };
      }
    }
    this.emit({
      type: "ActionAnnounced",
      actionId,
      actionKind: kind,
      acting: m.id,
      seat: tf.seat,
      target,
      directed,
      ...(targetMinion !== null ? { targetMinion } : {}),
    });
    // No built-in action enters combat; a hunt is exempt by name. After the
    // announcement (p. 25; owner, §9.5 answer 14).
    this.chargeActionTolls(m, directed, kind === "hunt" ? "hunt" : "other");
    if (kind === "bleed") this.chargeBleedAnnounceTax(m, target);
    const frame: ActionFrame = {
      kind: "action",
      actionId,
      actionKind: kind,
      card: null,
      acting: m.id,
      actingSeat: tf.seat,
      target,
      directed,
      targetMinion,
      rushRiders: null,
      combatOutcome: null,
      targetPermanent: null,
      grantedEffect: null,
      grantedCost: cost,
      rescueSplit,
      // The cards announced, and the sort of action this is, which an
      // equip card would have told by its type (Herbert Westin's draw).
      ...(kind === "equip" && opts.equipFrom
        ? {
            equipFrom: { from: opts.equipFrom.from, cards: [...opts.equipFrom.cards] },
            grantedCardTypes: ["equipment" as const],
          }
        : {}),
      ...this.torporTaxFor(m),
      ...this.bleedSurchargeStamp(m, kind),
      step: "announce",
      declinedBlocks: [],
      played: [],
      blockedBy: null,
      notBlockPenalties: [],
      unlockOnSuccess: [],
      drawAfter: [],
      playCostMods: [],
      delayReplaceTypes: [],
      noReactionsFrom: [],
      blockerCombatRiders: {},
      actorCombatRider: {
        prevent: 0,
        strength: 0,
        maneuver: 0,
        press: 0,
        handStrikesAggravated: false,
        combatAggravated: false,
      },
      blockPenalties: [],
      interceptBurnGrants: [],
      attachOnBlock: [],
      usedInPlayAbilities: [],
      corruptionUnlocks: [],
      blockCosts: [],
      noUnlock: false,
      afterResolutionDamage: [],
      queuedCombats: [],
      blockRestrictions: { noAllies: false, noVampires: false, noTitled: false, cannotBlock: [] },
      cycle: newCycle([tf.seat]), // placeholder; rebuilt below
    };
    frame.cycle = newCycle(
      sequencingOrder(this.state, tf.seat, defendersFor(this.state, frame)),
    );
    this.state.frames.push(frame);
    this.notifyActionAnnounced(frame);
    if (inherentStealth > 0) {
      this.emit({ type: "StealthModified", actionId, delta: inherentStealth, source: kind });
    }
  }

  /**
   * "Cards that are burned or discarded are returned to their OWNER's ash
   * heap" (p. 16). The single funnel, so a fifth caller cannot invent its
   * own spelling — the `minionActionsThisPhase` pattern.
   * docs/ash-heap-design.md §3
   */
  private toAshHeap(seatId: SeatId, card: CardInstance): void {
    this.emit({ type: "CardToAshHeap", seat: seatId, cardId: card.id, name: card.name });
  }

  /**
   * "Move a wraith or zombie ally from your ash heap to your ready region
   * with life equal to its starting life" (Split the Veil) — the first
   * effect in the pool that puts a MINION back into play. Every other
   * ash-heap card moves a library card.
   *
   * No new zone is needed: the ash heap holds `CardInstance`s and the
   * registry answers `allyEntry`, which is exactly what `AllyEnteredPlay`
   * wants. **`recruited: false`** — the ally is MOVED to the ready region,
   * not played as an action, so p. 22's "cannot act the turn it is
   * recruited" does not apply. docs/wraith-zombie-design.md §5
   */
  /**
   * A minion card moved from `heapSeat`'s ash heap into `seatId`'s
   * uncontrolled or ready region (hand play §12.10.4 build 2: Possession,
   * Daemonic Possession, Blessed Resilience). It comes in fresh [LSJ
   * 20040726], keeps its owner (p. 16), and moved into the ready region it
   * can act this turn [LSJ 20100204]; with no blood it must hunt (p. 21).
   * `blood` is an ally's life. Nothing happens if the card has left the
   * ash heap since it was chosen.
   */
  moveMinionFromAshHeap(
    seatId: SeatId,
    heapSeat: SeatId,
    cardId: CardInstanceId,
    to: { region: "uncontrolled" | "ready"; blood: number; locked: boolean },
  ): void {
    const card = (getSeat(this.state, heapSeat).ashHeap ?? []).find((c) => c.id === cardId);
    if (!card) return;
    if (card.crypt) {
      this.emit({
        type: "MinionMovedFromAshHeap",
        seat: seatId,
        heapSeat,
        cardId,
        name: card.name,
        region: to.region,
        blood: to.blood,
        locked: to.region === "ready" && to.locked,
      });
      return;
    }
    // An ally, into the ready region only: no card puts one in an
    // uncontrolled region.
    const handler = this.registry[card.name];
    const ally = handler?.allyEntry?.("basic");
    if (!ally || to.region !== "ready") return;
    this.emit({ type: "CardLeftZone", seat: heapSeat, cardId: card.id, name: card.name, zone: "ashHeap" });
    this.emit({
      type: "AllyEnteredPlay",
      seat: seatId,
      owner: heapSeat,
      minion: card.id,
      cardId: card.id,
      name: card.name,
      life: to.blood,
      strength: ally.strength,
      bleed: ally.bleed,
      recruited: false,
      cost: handler?.poolCost ?? 0,
      ...(ally.disciplines ? { disciplines: ally.disciplines } : {}),
    });
    this.emit({
      type: "PermanentEnteredPlay",
      seat: seatId,
      cardId: card.id,
      name: card.name,
      attachedTo: card.id,
      statics: ally.statics,
      tags: ally.tags,
      owner: heapSeat,
    });
    if (to.locked) this.emit({ type: "MinionLocked", minion: card.id });
  }

  returnAllyFromAshHeap(seatId: SeatId, cardId: CardInstanceId): void {
    const seat = getSeat(this.state, seatId);
    const card = (seat.ashHeap ?? []).find((c) => c.id === cardId);
    if (!card) return;
    const handler = this.registry[card.name];
    const ally = handler?.allyEntry?.("basic");
    if (!ally) return;
    this.emit({
      type: "CardLeftZone",
      seat: seatId,
      cardId: card.id,
      name: card.name,
      zone: "ashHeap",
    });
    this.emit({
      type: "AllyEnteredPlay",
      seat: seatId,
      minion: card.id,
      cardId: card.id,
      name: card.name,
      life: ally.life,
      strength: ally.strength,
      bleed: ally.bleed,
      recruited: false,
      cost: handler?.poolCost ?? 0,
      ...(ally.disciplines ? { disciplines: ally.disciplines } : {}),
    });
    this.emit({
      type: "PermanentEnteredPlay",
      seat: seatId,
      cardId: card.id,
      name: card.name,
      attachedTo: card.id,
      statics: ally.statics,
      tags: ally.tags,
    });
  }

  /**
   * "Search your library (shuffle afterward), hand, and/or ash heap for a
   * Discipline master card and PUT IT ON this new vampire" (Waters of
   * Duat, Childe of the Revolution). The card is not PLAYED — no cost, no
   * `CardPlayed` — it is moved from an out-of-play zone straight onto a
   * minion, which is the same wording the rulebook uses for diablerie's
   * Discipline gain (p. 34). docs/token-vampire-design.md §6
   */
  attachFromZone(args: {
    seat: SeatId;
    cardId: CardInstanceId;
    zone: "library" | "hand" | "ashHeap";
    attachTo: MinionId;
  }): void {
    const seat = getSeat(this.state, args.seat);
    const pile =
      args.zone === "hand" ? seat.hand : args.zone === "library" ? seat.library : (seat.ashHeap ?? []);
    const card = pile.find((c) => c.id === args.cardId);
    if (!card) return;
    const handler = this.registry[card.name];
    this.emit({
      type: "CardLeftZone",
      seat: args.seat,
      cardId: card.id,
      name: card.name,
      zone: args.zone,
    });
    this.putPermanentInPlay({
      card,
      seat: args.seat,
      attachTo: args.attachTo,
      statics: handler?.permanentStatics ?? {},
      tags: handler?.permanentTags ?? [],
    });
  }

  removeFromAshHeap(seatId: SeatId, cardId: CardInstanceId): void {
    const card = (getSeat(this.state, seatId).ashHeap ?? []).find((c) => c.id === cardId);
    if (!card) return;
    this.emit({
      type: "CardRemovedFromGame",
      seat: seatId,
      cardId: card.id,
      name: card.name,
    });
  }

  /** "Exchange one card from your hand for one card in your ash heap"
   *  (Garibaldi-Meucci Museum) — the retrieval half. */
  takeFromAshHeap(seatId: SeatId, cardId: CardInstanceId): void {
    const seat = getSeat(this.state, seatId);
    const idx = (seat.ashHeap ?? []).findIndex((c) => c.id === cardId);
    if (idx < 0) return;
    this.emit({ type: "CardTakenFromAshHeap", seat: seatId, cardId });
  }

  private discardCard(seatId: SeatId, cardId: string, replace = true): void {
    const seat = getSeat(this.state, seatId);
    const idx = seat.hand.findIndex((c) => c.id === cardId);
    if (idx < 0) throw new Error(`card not in hand: ${cardId}`);
    const [card] = seat.hand.splice(idx, 1);
    if (!card) throw new Error("unreachable");
    this.emit({ type: "CardDiscarded", seat: seatId, cardId: card.id });
    this.toAshHeap(seatId, card);
    if (replace) {
      // "When a Methuselah uses a discard phase action to discard a card,
      // they don't draw to replace that card until their next unlock
      // phase" (Port Authority). `replace` is exactly "this was a discard
      // phase ACTION" — a discard-down to hand size passes false, and is
      // not a play at all (p. 7).
      const barred = this.state.seats.some((s) =>
        s.permanents.some((p) => p.statics.barsDiscardReplacement),
      );
      if (barred) seat.delayedDraws += 1;
      else this.drawToReplace(seatId);
    }
    // "If you use that discard phase action to discard a card requiring an
    // Anarch…" (Powerbase: Los Angeles) — cards in play see the discard.
    for (const s of this.state.seats) {
      for (const p of [...s.permanents]) {
        this.registry[p.card.name]?.onDiscard?.(
          p,
          { seat: p.controller ?? s.id, minion: null },
          { seat: seatId, cardName: card.name },
          this,
        );
      }
    }
  }

  /**
   * WHEN the replacement for a played card is drawn. Every branch here is
   * a question about timing, which is why the "was there a hand to refill
   * at all" guard sits around all of them rather than inside each.
   *
   * One helper because there are TWO ways a card leaves a hand and enters
   * play: the ordinary play path, and `playCardFromHand` for the cards
   * that put one there with no action wrapped around it (Pack Alpha,
   * Piper, Angel's Gift, Contraband, Concealed Weapon, Biothaumaturgic
   * Experiment). The second was written beside this chain without copying
   * it and so replaced nothing at all — a hand silently one card light for
   * the rest of the game (docs/play-from-hand-design.md §13).
   */
  private scheduleReplacement(args: {
    seat: SeatId;
    cardId: CardInstanceId;
    handler: CardHandler;
    /** False when the card never left a HAND: replacement refills a hand
     *  ("draw a replacement card", p. 8), and a store or library play has
     *  nothing to refill. */
    fromHand: boolean;
    /** "Those cards are not replaced until the end of the action" (Consign
     *  to Oblivion superior) — read off the ACTION rather than the card,
     *  so the caller that knows the cost types decides it. */
    delayedByAction?: boolean;
    /** The card was put into play with no action of its own (§3 of
     *  docs/equip-unlocks-design.md), so `afterAction` does not apply. */
    noOwnAction?: boolean;
    /** The card ANNOUNCES an action once it resolves (an action card), so
     *  "after this action" means an action that does not exist yet. */
    ownAction?: boolean;
    /** The mode played replaces its card once it has resolved, because its
     *  own effect reaches that draw (Infernal Pursuit superior).
     *  docs/brujah-camarilla-design.md §14.4 */
    onResolve?: boolean;
    /** The card opens an as-played window, so a draw that nothing else
     *  holds waits for that window to close (p. 7): "asPlayed" is returned
     *  instead of drawing. docs/replacement-timing-design.md §3 */
    asPlayed?: boolean;
    /** The minion play this replaces, if a minion played the card: carried
     *  with the hold to the moment the replacement is drawn, where
     *  `replaceBonusDraw` is asked [PIB 20110718].
     *  docs/malkavian-design.md §7.2 */
    by?: PlayedBy;
  }): HeldReplacement | "asPlayed" | undefined {
    const seat = getSeat(this.state, args.seat);
    const handler = args.handler;
    const afForDraw = this.action();
    const cfForDraw = this.combatFrame();
    const by = args.by;
    // Spread into every hold this returns, so the card play's frame keeps
    // the minion for the draws `resolveCardPlay` makes itself.
    const tag = by !== undefined ? { by } : {};
    const record = by !== undefined ? [{ seat: seat.id, by }] : [];
    // "When Skidmark is ACTING, you do not replace any cards you play until
    // the end of the action." His own action card waits too: he's acting
    // from its announcement, which comes when it resolves. A card whose own
    // wait ends later, or on a condition, keeps it.
    // docs/red-list-design.md §5 question 7, §8
    const holds = (id: MinionId | undefined): boolean => {
      const m = id === undefined ? null : findMinion(this.state, id);
      return m?.controller === seat.id && m.attached.some((p) => p.statics.holdsReplacementsWhileActing === true);
    };
    const waitsLonger =
      handler.delayedReplaceUntil !== undefined ||
      (handler.delayedReplace !== undefined &&
        ["turn", "unlock", "discard", "influence", "whileInPlay"].includes(handler.delayedReplace));
    if (!args.fromHand) {
      // nothing to replace
    } else if (!waitsLonger && args.ownAction && holds(by?.minion)) {
      return { kind: "ownAction", ...tag };
    } else if (!waitsLonger && !args.ownAction && holds(afForDraw?.acting)) {
      // Not returned, as for `delayedByAction`: it's the action's rule and
      // not the card's own clause, so a canceled card waits too.
      afForDraw!.drawAfter.push(seat.id);
      (afForDraw!.drawAfterBy ??= []).push(...record);
    } else if (handler.delayedReplace === "afterResolve") {
      // Drawn in `resolveCardPlay` instead, once this card's own effect is
      // done (docs/hand-churn-design.md §2).
      return { kind: "afterResolve", ...tag };
    } else if (handler.delayedReplace === "afterCombat" && cfForDraw) {
      // "Do not replace until AFTER COMBAT" (Dodge, Fake Out, Boxed In).
      // Held on the combat frame, not the action's, because combat ends
      // first — and if there is no combat at all the card replaces
      // normally, since the clause has nothing to wait for.
      (cfForDraw.drawAfterCombat ??= []).push(seat.id);
      (cfForDraw.drawAfterCombatBy ??= []).push(...record);
      return { kind: "afterCombat", ...tag };
    } else if (handler.delayedReplace === "turn") {
      // "Do not replace until after the CURRENT turn" (Sonar) — held on the
      // turn frame that is running, which is whose turn it is now, not the
      // player's own. §3
      const tfNow = [...this.state.frames].reverse().find((f) => f.kind === "turn");
      if (tfNow?.kind === "turn") {
        (tfNow.drawAfterTurn ??= []).push(seat.id);
        (tfNow.drawAfterTurnBy ??= []).push(...record);
      }
      return { kind: "turn", ...tag };
    } else if (handler.delayedReplace === "unlock") {
      seat.delayedDraws += 1;
      if (by !== undefined) (seat.delayedDrawsBy ??= []).push(by);
      return { kind: "unlock", ...tag };
    } else if (handler.delayedReplaceUntil) {
      // "Do not replace until a vampire commits diablerie" and its
      // siblings. Held on the GAME, because "it is not replaced until the
      // condition is met, EVEN IF IT IS BURNED" [LSJ 20080805].
      (this.state.drawWhenCondition ??= []).push({
        seat: seat.id,
        until: handler.delayedReplaceUntil,
        ...tag,
      });
      return { kind: "condition", until: handler.delayedReplaceUntil, ...tag };
    } else if (handler.delayedReplace === "whileInPlay") {
      // "Do not replace AS LONG AS THIS CARD IS IN PLAY" (Dragonbound).
      // The wait has no phase and no action to hang off, so it is keyed
      // by the card and released wherever a permanent leaves play.
      (this.state.drawWhenLeavesPlay ??= []).push({ seat: seat.id, cardId: args.cardId, ...tag });
      return { kind: "whileInPlay", ...tag };
    } else if (handler.delayedReplace === "discard") {
      // "Do not replace until your next DISCARD phase" (Mirror Walk).
      seat.delayedDrawsDiscard = (seat.delayedDrawsDiscard ?? 0) + 1;
      if (by !== undefined) (seat.delayedDrawsDiscardBy ??= []).push(by);
      return { kind: "discard", ...tag };
    } else if (handler.delayedReplace === "influence") {
      // "Do not replace until your INFLUENCE phase" (Lupine Assault).
      seat.delayedDrawsInfluence = (seat.delayedDrawsInfluence ?? 0) + 1;
      return { kind: "influence", ...tag };
    } else if (handler.delayedReplace === "afterAction" && args.ownAction) {
      // "Do not replace until after THIS action" on an action card (Arson,
      // Bum's Rush, Baseball Bat). Its action is announced only when the
      // card resolves, so there is no frame to wait on yet — and this used
      // to fall through to the immediate draw below, replacing every such
      // card at once. Moved onto the action in `resolveCardPlay`.
      // docs/equip-unlocks-design.md §3
      return { kind: "ownAction", ...tag };
    } else if (args.delayedByAction && afForDraw) {
      // NOT returned: "those cards are not replaced until the end of the
      // action" is the ACTION's rule (Consign to Oblivion), not the card's
      // own clause, and a cancelled card was still played into the action.
      afForDraw.drawAfter.push(seat.id);
      (afForDraw.drawAfterBy ??= []).push(...record);
    } else if (handler.delayedReplace === "afterAction" && afForDraw && !args.noOwnAction) {
      afForDraw.drawAfter.push(seat.id);
      (afForDraw.drawAfterBy ??= []).push(...record);
      return { kind: "afterAction", actionId: afForDraw.actionId, ...tag };
    } else if (args.onResolve) {
      return { kind: "resolve", ...tag };
    } else if (args.asPlayed) {
      return "asPlayed";
    } else {
      this.drawToReplace(seat.id, "replace", by);
    }
    return undefined;
  }

  /** One step of what `cp`'s closed as-played window owes: a replacement,
   *  or Ira Rivers's question. True when it did something, so `settle` goes
   *  round again and any question the draw raised is answered first.
   *
   *  A cancel or a wake closes its own window while the window it was played
   *  in is still open, so `playCard` records what it's owed on the outermost
   *  play instead: cards aren't replaced during the as-played window
   *  [LSJ 20061207]. docs/replacement-timing-design.md §3 */
  private settleOwedDraw(cp: CardPlayFrame): boolean {
    const owed = cp.owedDraws;
    const next = owed?.[0];
    if (!owed || !next) return false;
    if (next.draw && !getSeat(this.state, next.seat).ousted) {
      delete next.draw;
      this.drawToReplace(next.seat, "replace", next.by);
      return true;
    }
    owed.shift();
    if (next.askPlayed && next.by) this.offerReplaceBonus(next.seat, next.by, true);
    return true;
  }

  /** The play whose as-played window encloses every other one open now. A
   *  resolving card's frame is already popped, so each of these is open. */
  private outermostPlay(): CardPlayFrame | undefined {
    return this.state.frames.find((f): f is CardPlayFrame => f.kind === "cardPlay");
  }

  /** Draw a replacement now, or once the as-played window that is still
   *  open around this card closes. docs/replacement-timing-design.md §3 */
  private replaceOnceOpen(seat: SeatId, by?: PlayedBy): void {
    const outer = this.outermostPlay();
    if (!outer) {
      this.drawToReplace(seat, "replace", by);
      return;
    }
    (outer.owedDraws ??= []).push({ seat, draw: true, ...(by !== undefined ? { by } : {}) });
  }

  // -- held replacements coming due (docs/held-hand-size-design.md §3) ------

  /** A "do not replace until …" is over: draw one card for each hold. The
   *  caller has taken them off the record they waited on. */
  private releaseReplacements(holds: readonly DrawDue[]): void {
    const due = holds.map(
      (h): DrawDue => ({ seat: h.seat, ...(h.by !== undefined ? { by: h.by } : {}) }),
    );
    (this.state.drawsDue ??= []).push(...due);
    // Only these: a combat or a turn that is being closed may hold others,
    // which wait for the discard that its end brings.
    this.drawDueReplacements((d) => due.includes(d));
  }

  /** Move the holds of a frame that is ending onto the game, where the hand
   *  size still counts them. `drawDueReplacements` draws them. */
  private holdAsDue(seats: SeatId[] | undefined, by: ReplaceBy[] | undefined): void {
    for (const seat of seats?.splice(0) ?? []) {
      const play = this.takeReplaceBy(by, seat);
      (this.state.drawsDue ??= []).push({ seat, ...(play !== undefined ? { by: play } : {}) });
    }
  }

  /** Draw the replacements that are due, one card for each, except for a
   *  Methuselah who still has to discard down: the draw comes after that,
   *  and `settle` makes it. Each hold ends as its card is drawn, so the hand
   *  and the hand size rise together. True when it did something. */
  private drawDueReplacements(which: (d: DrawDue) => boolean = () => true): boolean {
    let drew = false;
    for (;;) {
      const due = this.state.drawsDue ?? [];
      const i = due.findIndex((d) => which(d) && !this.owesHandSizeDiscard(d.seat));
      if (i < 0) break;
      const next = due.splice(i, 1)[0]!;
      drew = true;
      if (!getSeat(this.state, next.seat).ousted) {
        this.drawToReplace(next.seat, "replace", next.by);
      }
    }
    if (this.state.drawsDue?.length === 0) delete this.state.drawsDue;
    return drew;
  }

  /** Is this Methuselah being asked to discard down to their hand size? */
  private owesHandSizeDiscard(seatId: SeatId): boolean {
    const asks = (f: { seat: SeatId; key: string }): boolean =>
      f.seat === seatId && f.key === HAND_SIZE_DOWN;
    return (
      this.state.frames.some((f) => f.kind === "choice" && asks(f)) ||
      this.deferredChoices.some(asks)
    );
  }

  /** Put the open questions about discarding down or replacing a card on top
   *  of a frame that was pushed after them (Psyche!'s new combat): a store
   *  that can supply the draw, and Learjet's additional card, which "is drawn
   *  when the replacement is drawn" [PIB 20110718]. */
  private askReplacementsFirst(): void {
    const keys = [HAND_SIZE_DOWN, "drawFrom", "replaceBonus"];
    const isAsk = (f: Frame): boolean => f.kind === "choice" && keys.includes(f.key);
    const asks = this.state.frames.filter(isAsk);
    if (asks.length === 0) return;
    this.state.frames = [...this.state.frames.filter((f) => !isAsk(f)), ...asks];
  }

  /** "Whenever you play a card from your hand, you draw another from your
   *  library to replace it" (p. 7); an empty library just stops drawing.
   *  `kind` separates a real replacement from a plain draw-up (a hand-size
   *  increase, "draw N extra cards"), because a counter sink intercepts
   *  only the former (docs/counter-sinks-design.md §2). */
  /** Returns true only when a card actually moved from library to hand —
   *  a counter sink or a store redirect means it did not, and a caller
   *  looping until the hand is full must stop rather than ask again. */
  /** `by`: the minion that played the replaced card as an acting minion,
   *  if one did — asked about Learjet HERE, at the draw, because "the
   *  additional card is drawn when the replacement is drawn"
   *  [PIB 20110718]. docs/malkavian-design.md §7.2 */
  private drawToReplace(
    seatId: SeatId,
    kind: "replace" | "extra" = "replace",
    by?: PlayedBy,
  ): boolean {
    // "Each time you would replace a card, instead burn 1 counter from
    // this card" (Visit from the Capuchin). This goes FIRST and keeps
    // precedence over the redirect below: a draw that does not happen
    // cannot be redirected (docs/library-search-design.md §6). Nor is it
    // a draw to replace, so Learjet is not asked.
    //
    // "Each time you replace a card … draw an additional card and discard"
    // (Infernal Pursuit): the replacement joins a queue that `settle`
    // works through, and one that arrives while another is unfinished
    // waits its turn [ANK 20180925-1].
    // docs/brujah-camarilla-design.md §14.4
    const cf = kind === "replace" ? this.combatFrame() : null;
    if (cf && (cf.replaceExtra ?? []).some((g) => g.seat === seatId)) {
      const owed = (cf.replaceExtraOwed ??= []);
      const busy = owed.some((r) => r.seat === seatId);
      const mine: ReplaceExtraOwed = {
        seat: seatId,
        waiting: true,
        left: 0,
        drawn: 0,
        ...(by !== undefined ? { by } : {}),
      };
      owed.push(mine);
      return busy ? false : this.startReplaceExtra(cf, mine);
    }
    if (kind === "replace" && this.spendCounterSink(seatId)) return false;
    return this.drawOne(seatId, kind, by);
  }

  /** Make the replacement a queued record waits for, and count the
   *  additional cards it brings: one for each copy in effect. A counter
   *  sink that takes the replacement takes those with it, because no card
   *  was replaced. docs/brujah-camarilla-design.md §14.4 */
  private startReplaceExtra(cf: CombatFrame, r: ReplaceExtraOwed): boolean {
    if (this.spendCounterSink(r.seat)) {
      cf.replaceExtraOwed = (cf.replaceExtraOwed ?? []).filter((x) => x !== r);
      return false;
    }
    r.waiting = false;
    r.left = (cf.replaceExtra ?? []).filter((g) => g.seat === r.seat).length;
    return this.drawOne(r.seat, "replace", r.by);
  }

  /**
   * One step of the oldest replacement that Infernal Pursuit adds to: the
   * replacement itself if it waited, then each additional card, then "X
   * cards (where X is the number of extra cards you drew)" discarded
   * [ANK 20180925-1]. All the additional cards come before the first
   * discard [TOM 19950921-2]. Counting the cards that arrived, rather than
   * comparing with the hand size, keeps a hand that is short a held
   * replacement short. True when it did something.
   * docs/brujah-camarilla-design.md §14.4
   */
  private settleReplaceExtra(): boolean {
    const cf = this.combatFrame();
    const r = cf?.replaceExtraOwed?.[0];
    if (!cf || !r) return false;
    const seat = getSeat(this.state, r.seat);
    if (seat.ousted) {
      cf.replaceExtraOwed!.shift();
      return true;
    }
    if (r.waiting) {
      this.startReplaceExtra(cf, r);
      return true;
    }
    // The last additional card may have come from a store, through a
    // question: whether it arrived is known only now.
    if (r.handWas !== undefined) {
      if (seat.hand.length > r.handWas) r.drawn += 1;
      delete r.handWas;
    }
    if (r.left > 0) {
      r.left -= 1;
      r.handWas = seat.hand.length;
      this.drawOne(r.seat, "extra");
      return true;
    }
    const source = (cf.replaceExtra ?? []).find((g) => g.seat === r.seat);
    if (r.drawn > 0 && source && seat.hand.length > 0) {
      r.drawn -= 1;
      this.raiseChoice({
        seat: r.seat,
        cardName: source.cardName,
        cardId: source.cardId,
        key: REPLACE_EXTRA_DISCARD,
      });
      return true;
    }
    cf.replaceExtraOwed!.shift();
    return true;
  }

  /** "For the remainder of the combat, each time you replace a card, draw
   *  an additional card and discard" (Infernal Pursuit): one more copy in
   *  effect for the card's player. docs/brujah-camarilla-design.md §14.4 */
  grantReplaceExtra(play: CardPlayFrame): void {
    const cf = this.combatFrame();
    if (!cf) return;
    (cf.replaceExtra ??= []).push({
      seat: play.seat,
      cardName: play.card.name,
      cardId: play.card.id,
    });
  }

  /** The draw itself, once nothing has replaced or queued it. */
  private drawOne(seatId: SeatId, kind: "replace" | "extra", by?: PlayedBy): boolean {
    // "If you would draw a card from your library, you can draw one of
    // those cards instead" (Black Market Cache, Shilmulo Tarot). Only
    // asked when a live store can actually supply the draw, so an empty
    // or absent store costs no decision.
    const source = this.drawRedirectSource(seatId);
    if (source) {
      // Raised UNDER the redirect, so the replacement is drawn and seen
      // before Learjet is answered [LSJ 20050224-4]: frames are a stack.
      if (kind === "replace" && by !== undefined) {
        this.offerReplaceBonus(seatId, by);
      }
      this.raiseChoice({
        seat: seatId,
        cardName: source.card.name,
        cardId: source.card.id,
        key: "drawFrom",
      });
      return false;
    }
    this.drawFromLibrary(seatId);
    if (kind === "replace" && by !== undefined) this.offerReplaceBonus(seatId, by);
    return true;
  }

  /** "Each time you draw to replace a card this minion played as an acting
   *  minion, you may draw an additional card (discard afterward)"
   *  (Learjet). Asked AFTER the replacement is drawn — "you get to see the
   *  normal replacement before you decide" [LSJ 20050224-4] — and only if
   *  the minion still carries the card and is still `seatId`'s ("you") at
   *  that moment [PIB 20110718]. The card's own handler answers the choice.
   *  docs/malkavian-design.md §7.2
   *
   *  Every card on the minion that counts this play is asked, each with its
   *  own filter: Learjet, and a vampire's own ability (Count Vladimir
   *  Rustovitch, Duality). docs/tzimisce-design.md §8.9
   *
   *  `atPlay` asks the cards that print "when <this vampire> PLAYS a card"
   *  (Ira Rivers) instead of the ones that print "replace".
   *  `settleOwedDraw` asks those once, when the as-played window has closed
   *  and any replacement due then is drawn. Their draw needs no replacement,
   *  so a held one doesn't delay it, and a card played from a store or
   *  canceled counts. docs/anarchs-design.md §8.4 */
  private offerReplaceBonus(seatId: SeatId, by: PlayedBy, atPlay = false): void {
    const seat = getSeat(this.state, seatId);
    const m = seat.minions.find((x) => x.id === by.minion);
    if (!m) return;
    // Nothing to draw, nothing to offer: "draw an additional card" from an
    // empty library with no store to draw from instead is no choice at all.
    if (seat.library.length === 0 && !this.drawRedirectSource(seatId)) return;
    for (const p of m.attached) {
      const f = p.statics.replaceBonusDraw;
      if (!f || (f.onPlay === true) !== atPlay) continue;
      if (f.acting && !by.acting) continue;
      if (f.type !== undefined && !by.types.includes(f.type)) continue;
      if (f.requires !== undefined && !by.requires.includes(f.requires)) continue;
      this.raiseChoice({
        seat: seatId,
        cardName: p.card.name,
        cardId: p.card.id,
        key: "replaceBonus",
        optional: true,
      });
    }
  }

  /** Take one held play record for `seat` out of `list`, if any. */
  private takeReplaceBy(list: ReplaceBy[] | undefined, seat: SeatId): PlayedBy | undefined {
    const i = list?.findIndex((r) => r.seat === seat) ?? -1;
    if (!list || i < 0) return undefined;
    return list.splice(i, 1)[0]!.by;
  }

  /** The actual library draw, with no redirect check — called by
   *  `drawToReplace` and by the redirect choice's own answer, which must
   *  NOT go back through `drawToReplace` or it would re-raise forever. */
  drawFromLibrary(seatId: SeatId): void {
    const seat = getSeat(this.state, seatId);
    const card = seat.library.shift();
    if (card) {
      seat.hand.push(card);
      this.emit({ type: "CardDrawn", seat: seatId, cardId: card.id });
    }
  }

  /** A card in play of `seat`'s that may supply a draw in place of the
   *  library right now — it must hold cards, and its own condition must
   *  hold (Shilmulo Tarot: "while this Ravnos is ready"). */
  private drawRedirectSource(seatId: SeatId): PermanentInPlay | null {
    for (const { entry, owner } of this.activeEntries()) {
      if ((entry.controller ?? owner.seat) !== seatId) continue;
      if (!entry.stored || entry.stored.length === 0) continue;
      if (!this.registry[entry.card.name]?.canRedirectDraw?.(entry, owner, this.state)) {
        continue;
      }
      return entry;
    }
    return null;
  }

  /** Burn a counter off a card attached to this minion that pays to keep
   *  it locked (Touch of Oblivion). Returns true when a counter was spent
   *  in place of the unlock. */
  private spendUnlockSink(m: MinionState): boolean {
    for (const p of [...m.attached]) {
      if (p.counterSink?.instead !== "unlock") continue;
      if ((p.counters ?? 0) <= 0) continue;
      this.addCounters(p.card.id, -1);
      if (p.counterSink.burnWhenEmpty && (p.counters ?? 0) <= 0) {
        this.burnPermanent(p.card.id);
      }
      return true;
    }
    return false;
  }

  /** Burn a counter off this seat's replacement sink, if it has one with
   *  counters left. Returns true when the counter was spent in place of
   *  the draw. */
  private spendCounterSink(seatId: SeatId): boolean {
    for (const p of [...getSeat(this.state, seatId).permanents]) {
      if (p.counterSink?.instead !== "replacement") continue;
      if ((p.counters ?? 0) <= 0) continue;
      this.addCounters(p.card.id, -1);
      if (p.counterSink.burnWhenEmpty && (p.counters ?? 0) <= 0) {
        this.burnPermanent(p.card.id);
      }
      return true;
    }
    return false;
  }

  /**
   * Raise the next pre-announcement pick a play still owes, if any, and say
   * so. Nobody else is asked anything between the picks — a choice frame
   * has no impulse cycle — so asking them one at a time before the play is
   * rules-neutral, the Garibaldi-Meucci argument (docs/cheap-tail-design.md
   * §1), and p. 25 still finds every detail fixed at announcement.
   * docs/bearer-rush-grants-design.md §5
   */
  private raisePrePlayPick(option: Extract<LegalOption, { kind: "playCard" }>): boolean {
    const handler = this.registry[option.name];
    const picks = handler?.prePlayPicks?.(option, this.state);
    const plan = handler?.prePlayPlan?.(option, this.state, this.registry);
    // No candidates left cannot happen (the enumerator caps X by the minions
    // there are), and a picker with no options would wedge the game.
    // "One or more" (Inquisition), and the player has said that's all.
    const stopped = picks?.mayStop === true && option.params["picked"] === "1";
    const owed = picks
      ? !stopped && picks.remaining > 0 && picks.candidates.length > 0
      : (plan?.length ?? 0) > 0;
    if (!owed) return false;
    this.raiseChoice({
      seat: this.currentSeatOfTop(),
      cardName: option.name,
      cardId: option.card,
      key: PRE_PLAY_PICK,
      params: { option: JSON.stringify(option) },
    });
    return true;
  }

  private playCard(option: Extract<LegalOption, { kind: "playCard" }>): void {
    const dpSeat = this.currentSeatOfTop();
    const seat = getSeat(this.state, dpSeat);
    const idx = seat.hand.findIndex((c) => c.id === option.card);
    // "…as if from your hand": the card may be sitting in a STORE instead
    // (docs/store-plays-design.md §3). Everything below is identical —
    // cost, the once-per-turn records, the as-played window, cancels — and
    // the only thing the pile changes is the REPLACEMENT DRAW, because a
    // card that was never in hand leaves no gap in it.
    const store = idx < 0 ? this.storeHolding(option.card, dpSeat) : null;
    if (idx < 0 && !store) throw new Error(`card not in hand: ${option.card}`);
    const [card] =
      store === null
        ? seat.hand.splice(idx, 1)
        : store.stored!.splice(
            store.stored!.findIndex((c) => c.id === option.card),
            1,
          );
    if (!card) throw new Error("unreachable");
    const handler = this.handler(card.name);

    const asAction = handler.isActionCard === true;
    const isMaster = handler.isMasterCard === true;
    // "A vampire can play only one X each round/combat" (p. 32): record
    // the play against the current combat now.
    if (handler.isCombatCard && option.minion) {
      // WHO played WHAT, in WHICH MODE, in WHICH ROUND. `playedThisRound`
      // is cleared at the round boundary and holds names only, so it cannot
      // answer "not usable if THIS MINION played one LAST round" (Haymaker)
      // nor "only one at superior each combat" PER VAMPIRE (Aura Reading,
      // Terror Frenzy, Sideslip — wave 130).
      const cf = this.combatFrame();
      if (cf) {
        (cf.playedHistory ??= []).push({
          name: card.name,
          minion: option.minion,
          round: cf.round,
          mode: option.mode,
        });
      }
    }
    if (handler.isCombatCard && handler.combatLimit) {
      const cf = this.combatFrame();
      if (cf) {
        if (handler.combatLimit === "round") cf.playedThisRound.push(card.name);
        else cf.playedThisCombat.push(card.name);
      }
    }
    const variant = option.params["variant"];
    // A play that brings in another card of the hand (`playFromHandChoices`,
    // whose params name the card and its version) announces it by name now
    // [LSJ 20100130]. One from an ash heap isn't in the hand, and is public.
    const playsCard =
      option.params["fmode"] === undefined
        ? undefined
        : seat.hand.find((c) => c.id === option.params["from"])?.name;
    this.emit({
      type: "CardPlayed",
      cardId: card.id,
      name: card.name,
      seat: seat.id,
      minion: option.minion,
      mode: option.mode,
      // Which line, when two share a level: a hand card's "only one at
      // [val] each action" reads it (docs/hand-play-design.md §9.5 answer 7).
      ...(variant !== undefined ? { variant } : {}),
      ...(playedByHand(option.params) ? { byHand: true as const } : {}),
      ...(playsCard !== undefined ? { playsCard } : {}),
    });
    // "That card must be announced and in hand when Charming Lobby is played,
    // BEFORE IT IS REPLACED … it can be kept apart face down" [ANK 20220704]:
    // now, so the card that replaces this one can't be the one chosen.
    const calls = option.params[CALLS];
    if (calls?.startsWith(CALLS_ASIDE)) this.setCardAside(seat, calls.slice(CALLS_ASIDE.length));
    this.noteCardPlayedInCombat(seat.id);
    this.notifyCardPlayed(card, seat.id, {
      mode: option.mode,
      ...(variant !== undefined ? { variant } : {}),
      minion: option.minion,
    });
    // "Burn this card if it has no cards on it" — after the play is on
    // record, and whatever becomes of the card: it was played, so the
    // store lost it even if the play is cancelled.
    if (store && this.registry[store.card.name]?.storePlay?.burnWhenEmpty) {
      if ((store.stored ?? []).length === 0) this.burnPermanent(store.card.id);
    }
    // Non-action cards pay their cost when played, win or lose; action
    // cards defer cost to resolution (p. 27) and the once-per-turn record
    // to announcement (a canceled action card is replayable, p. 16).
    const payer = option.minion ? findMinion(this.state, option.minion) : null;
    // The chosen attach target rides in `params.target` — but that key is
    // OVERLOADED: Deflection's target is a SEAT. Resolving it through
    // findMinion is total and answers null for a seat id, so a card that
    // targets a seat prices exactly as it always did (design §2).
    // Minions picked before the play (`prePlayPicks`) are targets too, so
    // "master cards targeting this minion cost 1 additional pool" (Secure
    // Haven) reaches Blind Spot's second minion.
    const targetMinions = [option.params["target"], ...(option.params["chosen"] ?? "").split(",")].filter(
      (id): id is MinionId => !!id && findMinion(this.state, id) !== null,
    );
    const creditName = option.params[COST_CREDIT];
    const price = asAction
      ? { blood: 0, pool: 0 }
      : this.priceOf(
          handler,
          option.mode,
          option.params["variant"],
          payer,
          targetMinions,
          seat.id,
          handler.printedXBlood?.(option.mode, option.params) ?? 0,
          creditName !== undefined,
        );
    const costCredit =
      creditName === undefined ? undefined : this.takeCostCredit(creditName, option.minion);
    if (!asAction) {
      this.consumeOncePlayCostMods(handler, option.mode, option.params["variant"], option.minion, seat.id);
    }
    // "Cost: X blood" (Kindred Coercion) — X rides in the option. A
    // canceled non-action card still pays its cost (p. 16), so X is paid
    // here with the printed cost, not at resolution.
    // docs/vote-changing-design.md §2
    const xBlood = asAction ? 0 : Number(option.params["xBlood"] ?? "0");
    if (price.blood + xBlood > 0 && option.minion) {
      this.emit({
        type: "BloodBurned",
        minion: option.minion,
        amount: price.blood + xBlood,
      });
    }
    // Masters pay pool when played; equipment (an action card) pays at
    // resolution, only on success (p. 27). "Cost: X pool" (Secret Horde)
    // rides in the option beside the printed cost, like `xBlood`, and is
    // paid here for the same reason. docs/x-cost-investments-design.md §2
    const xPool = asAction ? 0 : Number(option.params["xPool"] ?? "0");
    if (price.pool + xPool > 0) {
      this.emit({ type: "PoolBurned", seat: seat.id, amount: price.pool + xPool });
    }
    if (handler.isEventCard) {
      // "You may use a DISCARD PHASE ACTION to put an event card into
      // play, but no more than one per phase" (p. 37) — the same action
      // a discard spends, so the two compete.
      const top = this.top();
      if (top && top.kind === "turn" && top.phase === "discard") {
        top.discardActionsLeft = Math.max(0, (top.discardActionsLeft ?? 1) - 1);
      }
      // "Each event card may only be played ONCE EACH GAME" — recorded
      // when it is played, not when it enters play, so a cancelled event
      // is still spent.
      (this.state.eventsPlayed ??= []).push(card.name);
      // "…until a GEHENNA EVENT is played" (The Slow Withering) ends every
      // diablerist's exemption, whoever played the event and whatever it
      // does.
      if (isGehennaCard(handler)) {
        for (const s of this.state.seats) {
          for (const m of s.minions) m.ignoresGehennaTax = false;
        }
        // "After ANY METHUSELAH plays a Gehenna card, you may draw two
        // additional cards" (Servitor of Irad) — every card in play is told,
        // whoever played the Gehenna card, and the offer belongs to the
        // bearer's controller (docs/hand-churn-design.md §5).
        for (const { entry, owner } of this.activeEntries()) {
          this.registry[entry.card.name]?.onGehennaPlayed?.(entry, owner, this);
        }
        // "After ANOTHER Gehenna event is played, burn 1 counter from this
        // card" (Fueled by Heart's Blood, Wormwood) — "another" is free
        // here: the card being played is not in play yet.
        for (const s of this.state.seats) {
          for (const p of [...s.permanents]) {
            if (p.statics.burnCounterOnGehennaEvent && (p.counters ?? 0) > 0) {
              this.addCounters(p.card.id, -1);
            }
          }
        }
      }
    }
    // Per PLAY, not per card: Vox Senis is an out-of-turn master only from
    // hand (docs/malkavian-design.md §12.3). Every reader below and the
    // frame's flag use this one answer.
    const outOfTurnPlay =
      handler.isOutOfTurnMaster === true ||
      handler.outOfTurnMasterIn?.(option.mode, option.params["variant"]) === true;
    if (isMaster) {
      if (outOfTurnPlay) {
        // Counts against the next master phase, even if cancelled (p. 8).
        seat.outOfTurnMasterUsed = true;
      } else {
        const top = this.top();
        if (top && top.kind === "turn" && top.phase === "master") {
          top.masterActionsLeft -= 1;
        }
      }
    }
    const af = this.action();
    if (af && option.minion) {
      af.played.push({ minion: option.minion, card: card.name, mode: option.mode });
    }
    // During polling the action frame has popped — or, for a blood hunt
    // pushed mid-action, sits BELOW the referendum — so the referendum keeps
    // its own record of who played what (p. 24).
    // docs/vote-changing-design.md §3.2
    const scope = [...this.state.frames]
      .reverse()
      .find((f) => f.kind === "action" || f.kind === "referendum");
    if (scope?.kind === "referendum" && option.minion) {
      (scope.played ??= []).push({ minion: option.minion, card: card.name });
    }
    if (!asAction && option.minion) {
      getMinion(this.state, option.minion).playedSinceUnlock.push(card.name);
    }
    const afForDraw = this.action();
    // "Those cards are not replaced until the end of the action" (Consign
    // to Oblivion superior) — the same deferral as the static handler
    // flag, decided at play time from the action rather than the card.
    const playedTypes = typesAsPlayed(
      this.state,
      handler.costTypes?.(option.mode, option.params["variant"]) ?? [],
      option.minion,
    );
    const delayedByAction =
      !!afForDraw && playedTypes.some((t) => afForDraw.delayReplaceTypes.includes(t));
    // A card played out of a store is NOT replaced: replacement refills a
    // HAND ("draw a replacement card", p. 8), and this card never left one.
    // "A card this minion played AS AN ACTING MINION" (Learjet): an action
    // card announces the playing minion's action, and any other card counts
    // while the action that minion is performing is open — its combat
    // included (owner, 2026-12-15). docs/malkavian-design.md §7.2
    // Every minion's play is recorded, with what the filters ask about it
    // (`replaceBonusDraw`). A master or an event is played by a Methuselah:
    // a minion on its option is a target.
    const playedBy: PlayedBy | undefined =
      option.minion != null && !isMaster && !handler.isEventCard
        ? {
            minion: option.minion,
            ...(asAction || afForDraw?.acting === option.minion ? { acting: true as const } : {}),
            types: [...playedTypes],
            requires: [...(handler.requiresDisciplines?.(option.mode, option.params["variant"]) ?? [])],
          }
        : undefined;
    const replacement = this.scheduleReplacement({
      seat: seat.id,
      cardId: card.id,
      handler,
      fromHand: store === null,
      delayedByAction,
      ownAction: asAction,
      onResolve: handler.replacesOnResolve?.(option.mode, option.params["variant"]) ?? false,
      asPlayed: true,
      ...(playedBy !== undefined ? { by: playedBy } : {}),
    });
    const heldReplacement = replacement === "asPlayed" ? undefined : replacement;
    // Paid out by `settleOwedDraw` when the outermost open window closes:
    // this card's own, unless it's played inside another's.
    const owedDraw: OwedDraw | null =
      replacement === "asPlayed" || playedBy !== undefined
        ? {
            seat: seat.id,
            ...(replacement === "asPlayed" ? { draw: true as const } : {}),
            ...(playedBy !== undefined ? { by: playedBy, askPlayed: true as const } : {}),
          }
        : null;
    // The as-played window: only cancel-as-played and wake effects may be
    // used inside it (p. 7); normal sequencing order applies — outside an
    // action, the impulse still starts with the turn's Methuselah (p. 8),
    // not necessarily the card's player (out-of-turn masters).
    const turnFrame = this.state.frames[0];
    const baseSeat =
      turnFrame && turnFrame.kind === "turn" ? turnFrame.seat : seat.id;
    const order = af
      ? sequencingOrder(this.state, af.actingSeat, defendersFor(this.state, af))
      : sequencingOrder(this.state, baseSeat, []);
    // The play this card is played INTO, if it is being played in another
    // card's as-played window — what a cancel cancels.
    const beneath = this.top();
    const frame: CardPlayFrame = {
      kind: "cardPlay",
      card,
      seat: seat.id,
      minion: option.minion,
      mode: option.mode,
      params: option.params,
      ...(playsCard !== undefined ? { playsCard } : {}),
      asAction,
      isMaster,
      // docs/out-of-turn-cancels-design.md §2
      ...(handler.isEventCard ? { isEvent: true } : {}),
      ...(isGehennaCard(handler) ? { isGehenna: true } : {}),
      ...(outOfTurnPlay ? { isOutOfTurnMaster: true } : {}),
      ...(beneath?.kind === "cardPlay" &&
      handler.cancelsAsPlayed?.(option.mode, option.params["variant"])
        ? { cancels: true }
        : {}),
      // docs/bleed-redirects-design.md §1
      ...(handler.redirectsBleed?.(option.mode, option.params["variant"])
        ? { redirectsBleed: true }
        : {}),
      ...(heldReplacement ? { heldReplacement } : {}),
      // The type it is played as, not both of a dual card's [PIB 20150924-2].
      isCombat: playedTypes.includes("combat"),
      isReaction: playedTypes.includes("reaction"),
      isFrenzy: this.handler(card.name).isFrenzy?.(option.mode, option.params["variant"]) === true,
      // "Cancel a STRIKE card as it is played" (The Vozhd of Gravesend) —
      // per-MODE, since a dual-mode combat card can have a strike mode and
      // a non-strike one. docs/vozhd-allies-design.md §5
      // Per VARIANT too: Diversion prints a strike beside two modes that
      // aren't one.
      isStrike: !!this.handler(card.name).isStrikeCard?.(option.mode, option.params["variant"]),
      // "…cancel a combat card that would RESTRICT THIS ANARCH'S CHOICE
      // OF STRIKES" (Groundfighting) — per-MODE for the same reason
      // `isStrike` is. docs/cancel-in-combat-design.md §3
      ...(() => {
        const bar = this.handler(card.name).restrictsStrikeChoice?.(
          option.mode,
          option.params["variant"],
        );
        return bar ? { restrictsStrikeChoice: bar } : {};
      })(),
      // Printed keywords ("Grapple.", "Aim.") — Sword of the Archangel
      // cancels by them. docs/weapon-riders-design.md §5
      ...(() => {
        const k = this.handler(card.name).cardKeywords?.() ?? [];
        return k.length > 0 ? { keywords: k } : {};
      })(),
      ...(this.handler(card.name).frenzyTargetsOpponent?.(
        option.mode,
        option.params["variant"],
      )
        ? { frenzyOnOpponent: true }
        : {}),
      // "Their controller can burn N pool to cancel this card as it is
      // played" (Golconda) — who may pay depends on what this play
      // TARGETS, so it is computed here, from the option, and stamped on
      // the frame like every other as-played question.
      // docs/cross-table-masters-design.md §2
      ...(() => {
        const p = this.handler(card.name).payToCancelFor?.(
          this.state,
          seat.id,
          option.params,
          option.mode,
        );
        return p ? { payToCancel: p } : {};
      })(),
      // X pool was paid too, so a refunding cancel (Sudden Reversal) gives
      // it back with the printed cost. docs/x-cost-investments-design.md §2
      // X included: "its cost is not paid" gives back all of it.
      paid:
        xPool + xBlood > 0
          ? { ...price, blood: price.blood + xBlood, pool: price.pool + xPool }
          : price,
      ...(costCredit ? { costCredit } : {}),
      // Denormalized once, here, so a cancel-as-played effect reading
      // "a card requiring Auspex" is a plain array read on the frame —
      // the same treatment `isMaster` gets.
      requires:
        this.handler(card.name).requiresDisciplines?.(
          option.mode,
          option.params["variant"],
        ) ?? [],
      canceled: false,
      cycle: newCycle(order),
    };
    this.state.frames.push(frame);
    if (owedDraw) ((this.outermostPlay() ?? frame).owedDraws ??= []).push(owedDraw);
    if (beneath?.kind === "cardPlay") this.applyCancelShields(frame, beneath);
    this.applyRedirectShield(frame);
  }

  /** "The next card that would change the target of this bleed is canceled
   *  as it is played" (Two Wrongs) — any card, master or minion, answered as
   *  it is PUSHED for the reason `applyCancelShields` is. No "its cost is not
   *  paid", so the cost stays paid [RBK cancel-a-card].
   *  docs/bleed-redirects-design.md §2 */
  private applyRedirectShield(frame: CardPlayFrame): void {
    if (!frame.redirectsBleed) return;
    const af = this.action();
    if (!af?.redirectShield) return;
    af.redirectShield = false;
    this.markCanceled(frame, false);
  }

  /** "The next card played that would cancel ANOTHER METHUSELAH'S MINION
   *  CARD as it is played is canceled, its cost is not paid, and this card
   *  is burned instead" (Dark Influences). Answered as the cancelling card
   *  is PUSHED — before anyone can answer it — because a Sudden Reversal on
   *  the cancel would otherwise pre-empt the shield and leave it in play.
   *  ONE shield answers it — the first in play order — and the rest stay
   *  for the next cancel (§4, reading 2, owner ruling 2026-10-06).
   *  docs/out-of-turn-cancels-design.md §4 */
  private applyCancelShields(cancel: CardPlayFrame, target: CardPlayFrame): void {
    if (!cancel.cancels || !isMinionCardPlay(target) || target.seat === cancel.seat) return;
    const shield = this.allEntries().find(
      ({ entry }) => this.registry[entry.card.name]?.cancelShield === true,
    );
    if (!shield) return;
    this.markCanceled(cancel, true);
    this.burnPermanent(shield.entry.card.id);
  }

  private currentSeatOfTop(): SeatId {
    if (this.chooser !== null) return this.chooser;
    const top = this.top();
    if (!top) throw new Error("no frame");
    switch (top.kind) {
      case "turn":
        return top.seat;
      case "combat":
        return this.combatDecision(top).seat;
      case "diablerieOffer":
        return top.offerSeat;
      case "choice":
        return top.seat;
      case "secret":
        return secretSeat(top) ?? top.order[0]!;
      default:
        return cycleSeat(top.cycle);
    }
  }

  private handler(name: string): CardHandler {
    const h = this.registry[name];
    if (!h) throw new Error(`no handler registered for card: ${name}`);
    return h;
  }

  // -- temporary hand size (docs/temporary-hand-size-design.md) --------------

  /** "The opposing minion's controller plays with an open hand for the
   *  remainder of combat" (Aura Reading): the seat goes on the combat
   *  frame, read by `openHandsFor`; the pop is the expiry.
   *  docs/tremere-antitribu-design.md §8 */
  openOpposingHand(play: CardPlayFrame): void {
    const cf = this.combatFrame();
    if (!cf || !play.minion) return;
    const seat = this.sideOf(cf, play.minion) === "acting" ? cf.opposingSeat : cf.actingSeat;
    if (seat === play.seat) return; // both sides one seat: nothing to reveal
    if (!(cf.openHands ?? []).includes(seat)) cf.openHands = [...(cf.openHands ?? []), seat];
  }

  /** "For the remainder of this turn, you may look at all Methuselahs' hands"
   *  (Pulse of the Canaille): on the turn frame, read by `openHandsFor`. What
   *  the seat sees is recorded now and again as the turn ends, so it keeps
   *  the cards it saw. docs/tzimisce-design.md §8.9 */
  openAllHandsTo(seat: SeatId): void {
    const tf = this.state.frames.find((f) => f.kind === "turn");
    if (tf?.kind !== "turn") return;
    tf.handsOpenTo = seat;
    this.recordOpenHands(seat);
  }

  /** Record that `seat` has seen every card now in another seat's hand. */
  private recordOpenHands(seat: SeatId): void {
    const known = new Set(this.state.knowledge?.[seat] ?? []);
    const cards = this.state.seats
      .filter((s) => s.id !== seat && !s.ousted)
      .flatMap((s) => handCards(s).map((c) => c.id))
      .filter((id) => !known.has(id));
    if (cards.length > 0) this.emit({ type: "CardsRevealed", to: seat, cards });
  }

  /**
   * "+2 hand size until the end of the turn" / "this combat, +1 hand
   * size": record the grant on the frame whose lifetime it shares, then
   * draw up immediately (p. 7).
   *
   * The frame going away is the expiry, so there is nothing to schedule
   * and nothing to clear.
   */
  addHandSizeBonus(args: {
    seat: SeatId;
    amount: number;
    scope: "turn" | "combat" | "game";
    cardName: string;
    cardId: CardInstanceId;
    /** "…until your next DISCARD PHASE" (Fotini) — lifts earlier than the
     *  frame that holds it. */
    until?: "discardPhase";
  }): void {
    if (args.scope === "game") {
      // "…until the end of the game": no frame lives that long, so the
      // grant sits on the seat (docs/first-blood-nosferatu-design.md §3).
      const seat = getSeat(this.state, args.seat);
      seat.handSizeBonus = [
        ...(seat.handSizeBonus ?? []),
        { seat: args.seat, amount: args.amount, cardName: args.cardName, cardId: args.cardId },
      ];
      this.reconcileHandSize(args.seat);
      return;
    }
    const frame =
      args.scope === "combat"
        ? this.combatFrame()
        : ([...this.state.frames].reverse().find((f) => f.kind === "turn") as
            | TurnFrame
            | undefined);
    if (!frame) return;
    const grant: HandSizeGrant = {
      seat: args.seat,
      amount: args.amount,
      cardName: args.cardName,
      cardId: args.cardId,
      ...(args.until ? { until: args.until } : {}),
    };
    frame.handSizeBonus = [...(frame.handSizeBonus ?? []), grant];
    // "Whenever an effect changes your hand size … immediately draw up to
    // match your hand size" (p. 7).
    this.reconcileHandSize(args.seat);
  }

  /**
   * The other half of p. 7, which the engine had never had: a hand size
   * that FALLS sheds cards. Called where a grant's frame has already gone
   * — after the turn frame is replaced, after the combat frame is popped
   * — so `handSizeOf` no longer counts the bonus when the test runs.
   */
  private expireHandSizeBonus(grants: HandSizeGrant[] | undefined): void {
    for (const seat of new Set((grants ?? []).map((g) => g.seat))) {
      const g = grants!.find((x) => x.seat === seat)!;
      this.reconcileHandSizeDown(seat, g.cardName, g.cardId);
    }
  }

  /**
   * "Immediately discard down to … match your hand size" (p. 7), one card
   * at a time and re-raised until the hand matches — the `unlockToll`
   * shape, because each answer changes the board the next option list is
   * computed against.
   */
  private reconcileHandSizeDown(
    seatId: SeatId,
    cardName: string,
    cardId: CardInstanceId,
  ): void {
    const seat = getSeat(this.state, seatId);
    if (seat.ousted) return;
    if (handCount(this.state, seatId) <= handSizeOf(this.state, seatId)) return;
    // One question per seat at a time: answering it re-asks while the hand
    // is still over, so a second frame raised before the first is answered
    // would ask for a discard the hand no longer owes.
    if (this.owesHandSizeDiscard(seatId)) return;
    this.raiseChoice({ seat: seatId, cardName, cardId, key: HAND_SIZE_DOWN });
  }

  /**
   * The discard-down question is answered by the ENGINE, not by a card
   * handler: p. 7 is a rule of the game, and the two cards that reach it
   * are a bespoke handler and a pure `compileSpec` card, so a card-owned
   * version would be written twice — one question answered in two places,
   * which is how `modifyVotes`/`restrictVotes` and the two
   * after-resolution probes each drifted. §4
   */
  private choiceOptionsFor(frame: ChoiceFrame): LegalOption[] {
    if (frame.key === PRE_PLAY_PICK) {
      const option = JSON.parse(frame.params["option"] ?? "{}") as Extract<LegalOption, { kind: "playCard" }>;
      const plan = this.registry[option.name]?.prePlayPlan?.(option, this.state, this.registry);
      if (plan) {
        return plan.map((a) => ({
          id: `choice:${frame.cardName}:${frame.cardId}:${PRE_PLAY_PICK}:${a.key}`,
          kind: "answerChoice" as const,
          label: `${frame.cardName}: ${a.label}`,
          params: a.params,
        }));
      }
      const picks = this.registry[option.name]?.prePlayPicks?.(option, this.state);
      const done = (option.params["chosen"] ?? "").split(",").filter(Boolean).length;
      const out: LegalOption[] = (picks?.candidates ?? []).map((id) => ({
        id: `choice:${frame.cardName}:${frame.cardId}:${PRE_PLAY_PICK}:${id}`,
        kind: "answerChoice" as const,
        label:
          `${frame.cardName}: choose ${findMinion(this.state, id)?.name ?? id}` +
          (picks!.mayStop ? "" : ` (${done + 1} of ${done + picks!.remaining})`),
        params: {
          minion: id,
          ...(picks?.silences ? { silences: "1" } : {}),
          ...(picks?.bars ? { bars: "1" } : {}),
          ...(picks?.helps ? { helps: "1" } : {}),
          ...(picks?.strips !== undefined ? { strips: String(picks.strips) } : {}),
        },
      }));
      if (picks?.mayStop && done > 0) {
        out.push({
          id: `choice:${frame.cardName}:${frame.cardId}:${PRE_PLAY_PICK}:done`,
          kind: "answerChoice",
          label: `${frame.cardName}: choose no more`,
          params: { picked: "1" },
        });
      }
      return out;
    }
    if (frame.key === BLOCK_COST) {
      const ba = this.blockAttempt();
      const m = findMinion(this.state, frame.cardId);
      if (!ba || !m) return [];
      const cost = Number(frame.params["amount"]);
      const intercept = currentIntercept(this.state, ba.actionId, m.id);
      const stealth = currentStealth(this.state, ba.actionId);
      const id = `choice:${frame.cardName}:${frame.cardId}:${BLOCK_COST}`;
      return [
        {
          id: `${id}:pay`,
          kind: "answerChoice" as const,
          label:
            `${m.name}: burn ${cost} ${m.kind === "ally" ? "life" : "blood"} to keep trying to block ` +
            `(${intercept} vs ${stealth}${intercept >= stealth ? "" : ", would fail"})`,
          // The numbers a declared block gives, for the same decision.
          params: {
            answer: "pay",
            minion: m.id,
            blockCost: String(cost),
            intercept: String(intercept),
            stealth: String(stealth),
          },
        },
        {
          id: `${id}:resign`,
          kind: "answerChoice" as const,
          label: `${m.name}: stop trying to block, and pay nothing`,
          params: { answer: "resign", minion: m.id, blockCost: "0" },
        },
      ];
    }
    if (frame.key === BLOCK_LOCK_DISCARD) {
      const d = frame.params["discipline"] ?? "";
      const who = findMinion(this.state, frame.params["minion"] ?? "");
      const name = who?.name ?? frame.cardName;
      const blood = frame.params["blood"];
      // The price first: keeping the blocker unlocked is what the card is
      // for. "Lock" is always there, so the frame can never strand.
      return [
        ...(blood !== undefined && who && who.blood >= Number(blood)
          ? [
              {
                id: `choice:${frame.cardName}:${frame.cardId}:${BLOCK_LOCK_DISCARD}:blood`,
                kind: "answerChoice" as const,
                label: `${name}: burn ${blood} blood instead of locking for the block`,
                params: { staysUnlocked: who.id, blood },
              },
            ]
          : []),
        ...(blood !== undefined ? [] : getSeat(this.state, frame.seat).hand)
          .filter((c) => cardRequiresDiscipline(this.registry, c.name, [d]))
          .map((c) => ({
            id: `choice:${frame.cardName}:${frame.cardId}:${BLOCK_LOCK_DISCARD}:${c.id}`,
            kind: "answerChoice" as const,
            label: `${name}: discard ${c.name} instead of locking for the block`,
            params: { card: c.id },
          })),
        {
          id: `choice:${frame.cardName}:${frame.cardId}:${BLOCK_LOCK_DISCARD}:lock`,
          kind: "answerChoice" as const,
          label: `${name}: lock for the block`,
          params: { card: "lock" },
        },
      ];
    }
    if (frame.key === TROPHY_AWARD) {
      const b = findMinion(this.state, frame.cardId);
      const zoneName = { library: "library", ashHeap: "ash heap", hand: "hand" } as const;
      return [
        ...(b ? this.trophyFinds(b) : []).map(({ card, zone }) => ({
          id: `choice:${frame.cardName}:${frame.cardId}:${TROPHY_AWARD}:${card.id}`,
          kind: "answerChoice" as const,
          label: `Put ${card.name} (from your ${zoneName[zone]}) on ${b!.name}`,
          params: { card: card.id, zone },
        })),
        {
          id: `choice:${frame.cardName}:${frame.cardId}:${TROPHY_AWARD}:none`,
          kind: "answerChoice" as const,
          label: "Take no trophy",
          params: { card: "" },
        },
      ];
    }
    if (frame.key === TROPHY_MOVE) {
      const b = findMinion(this.state, frame.cardId);
      const t = this.allEntries().find((e) => e.entry.card.id === frame.params["trophy"]);
      return [
        ...(b && t
          ? [
              {
                id: `choice:${frame.cardName}:${frame.cardId}:${TROPHY_MOVE}:move`,
                kind: "answerChoice" as const,
                label: `Move ${t.entry.card.name} to ${b.name}`,
                params: { move: "1" },
              },
            ]
          : []),
        {
          id: `choice:${frame.cardName}:${frame.cardId}:${TROPHY_MOVE}:keep`,
          kind: "answerChoice" as const,
          label: "Keep it unawarded",
          params: { move: "" },
        },
      ];
    }
    if (frame.key === SLAVE_SWAP) {
      const actor = findMinion(this.state, frame.cardId);
      const blocker = findMinion(this.state, frame.params["blocker"] ?? "");
      const slaves = actor && blocker ? this.slavesFor(actor) : [];
      return [
        ...slaves.map((s) => ({
          id: `choice:${frame.cardName}:${frame.cardId}:${SLAVE_SWAP}:${s.id}`,
          kind: "answerChoice" as const,
          label: `${s.name}: lock to fight ${blocker!.name} in ${actor!.name}'s place`,
          params: { slave: s.id },
        })),
        {
          id: `choice:${frame.cardName}:${frame.cardId}:${SLAVE_SWAP}:fight`,
          kind: "answerChoice" as const,
          label: `${actor?.name ?? "The acting minion"} fights the blocker`,
          params: { slave: "" },
        },
      ];
    }
    if (frame.key === CALL_VERSION) {
      const af = this.action();
      return ((af && this.chosenPlays(af)) ?? []).map((o) => ({
        id: `choice:${frame.cardName}:${frame.cardId}:${CALL_VERSION}:${o.id}`,
        kind: "answerChoice" as const,
        label: `${frame.cardName}: ${o.label}`,
        params: { play: o.id, ...(o.kind === "playCard" ? o.params : {}) },
      }));
    }
    if (frame.key === HAND_SIZE_DOWN || frame.key === REPLACE_EXTRA_DISCARD) {
      const what =
        frame.key === HAND_SIZE_DOWN ? "Discard down to hand size" : `${frame.cardName}: discard`;
      return getSeat(this.state, frame.seat).hand.map((c) => ({
        id: `choice:${frame.cardName}:${frame.cardId}:${frame.key}:${c.id}`,
        kind: "answerChoice" as const,
        label: frame.key === HAND_SIZE_DOWN ? `${what}: ${c.name}` : `${what} ${c.name}`,
        // Display only: the card picker draws it.
        card: c.name,
        params: { card: c.id },
      }));
    }
    if (frame.key === AIM_SET_RANGE) {
      // [PIB 20120214]: another effect set this round's range first.
      const cf = this.combatFrame();
      if (!cf || rangeAlreadySet(cf)) return [];
      return (["close", "long"] as const).map((r) => ({
        id: `choice:${frame.cardName}:${frame.cardId}:${AIM_SET_RANGE}:${r}`,
        kind: "answerChoice" as const,
        label: `Set the range for this round: ${r}`,
        params: { range: r },
      }));
    }
    if (frame.key === AIM_BURN_WEAPON) {
      const victim = findMinion(this.state, frame.params["victim"] ?? "");
      return (victim?.attached ?? [])
        .filter((p) => p.tags.includes("weapon"))
        .map((p) => ({
          id: `choice:${frame.cardName}:${frame.cardId}:${AIM_BURN_WEAPON}:${p.card.id}`,
          kind: "answerChoice" as const,
          label: `Destroy ${p.card.name}`,
          params: { card: p.card.id },
          cardName: p.card.name,
        }));
    }
    if (frame.key === CONTEST) {
      const what = frame.params["what"];
      const id = frame.params["id"] ?? "";
      const out: LegalOption[] = [];
      if (what === "card") {
        const held = (getSeat(this.state, frame.seat).contested ?? []).find(
          (c) => c.card.id === id,
        );
        if (!held) return [];
        // "The cost to contest a card is 1 pool." A Methuselah who cannot
        // find it is not offered it — and is not forced to yield either;
        // p. 17 names no such rule, so the yield below is their only move.
        if (getSeat(this.state, frame.seat).pool >= 1) {
          out.push({
            id: `choice:${CONTEST}:${id}:${CONTEST}:pay`,
            kind: "answerChoice" as const,
            label: `Pay 1 pool to keep contesting ${held.card.name}`,
            params: { answer: "pay" },
          });
        }
        // Political Seizure: what's yielded isn't burned, and the seat that
        // it goes to is as public as the contest is.
        const seizer = this.seizerOf(frame.seat, held);
        if (seizer) for (const o of out) if ("params" in o && o.params) o.params["seizedBy"] = seizer.seat;
        out.push({
          id: `choice:${CONTEST}:${id}:${CONTEST}:yield`,
          kind: "answerChoice" as const,
          label: seizer
            ? `Yield ${held.card.name} (${seizer.seat} takes control of it)`
            : `Yield ${held.card.name} (it is burned)`,
          params: { answer: "yield", ...(seizer ? { seizedBy: seizer.seat } : {}) },
        });
        return out;
      }
      const m = findMinion(this.state, id);
      if (!m?.titleContest) return [];
      // "The cost to contest a title is 1 blood, which is PAID BY THE
      // VAMPIRE" — not by their Methuselah, which is why an empty vampire
      // is forced to yield (handled before this frame is ever raised).
      // Vasily pays more (`titleContestBloodCost`).
      const price = titleContestBloodCost(this.state, m);
      if (m.blood >= price) {
        out.push({
          id: `choice:${CONTEST}:${id}:${CONTEST}:pay`,
          kind: "answerChoice" as const,
          label: `${m.name} burns ${price} blood to keep contesting ${m.titleContest.title}`,
          params: { answer: "pay" },
        });
      }
      out.push({
        id: `choice:${CONTEST}:${id}:${CONTEST}:yield`,
        kind: "answerChoice" as const,
        label: `${m.name} yields the title of ${m.titleContest.title}`,
        params: { answer: "yield" },
      });
      return out;
    }
    // Which of the oldest vampires a kholo moves to. Asked of the board as it
    // is now, so with nobody left the question goes away and the sweep looks
    // again.
    if (frame.key === TITLE_MOVE) {
      const card = this.findEntry(frame.cardId);
      const goes = card ? this.titleCardGoesTo(card, this.bearerOf(frame.cardId)) : null;
      return (goes?.to ?? []).map((m) => ({
        id: `choice:${frame.cardName}:${frame.cardId}:${TITLE_MOVE}:${m.id}`,
        kind: "answerChoice" as const,
        label: `${frame.cardName}: move it to ${m.name} (${m.controller})`,
        // "Helps": a bot prefers its own vampire.
        params: { minion: m.id, helps: "1" },
      }));
    }
    // Diablerie's older-victim Discipline gain (p. 34) — engine-owned for
    // the same reason as the discard-down: it is a RULE, not a card, and
    // no card is involved in it at all.
    if (frame.key === DIABLERIE_DISCIPLINE) {
      const minion = frame.params["minion"] ?? "";
      // The diablerist can be gone by now — the blood hunt may have burned
      // them. An empty MANDATORY frame is popped by settle, which is
      // exactly right: there is nobody left to put a card on.
      if (!findMinion(this.state, minion)) return [];
      const seat = getSeat(this.state, frame.seat);
      const zones: Array<["library" | "hand" | "ashHeap", CardInstance[]]> = [
        ["library", seat.library],
        ["hand", seat.hand],
        ["ashHeap", seat.ashHeap ?? []],
      ];
      const out: LegalOption[] = [];
      for (const [zone, pile] of zones) {
        for (const c of pile) {
          if (!(this.registry[c.name]?.permanentTags ?? []).includes("discipline")) continue;
          out.push({
            id: `choice:${DIABLERIE_DISCIPLINE}:${frame.cardId}:${DIABLERIE_DISCIPLINE}:${zone}:${c.id}`,
            kind: "answerChoice" as const,
            label: `Gain ${c.name} (${zone})`,
            params: { card: c.id, zone },
          });
        }
      }
      // "You are free not to find any" (p. 48), and the shuffle happens
      // either way (p. 14) — so this is an answer, not a decline.
      out.push({
        id: `choice:${DIABLERIE_DISCIPLINE}:${frame.cardId}:${DIABLERIE_DISCIPLINE}:none`,
        kind: "answerChoice" as const,
        label: "Gain no Discipline",
        params: { card: "none" },
      });
      return out.map((o) => this.withPickedCardName(o));
    }
    const options =
      this.handler(frame.cardName).choiceOptions?.(frame, this.state, this.registry) ?? [];
    return options.map((o) => this.withPickedCardName(o));
  }

  /**
   * Name the card an answer picks, if it picks one.
   *
   * A choice that searches a library, an ash heap or a store puts the card
   * ID in its params — and every library is face down in the masked view,
   * including its owner's, so a client cannot resolve that id to anything.
   * The name is only ever inside the label, as prose.
   *
   * Done HERE, once, rather than in each handler that builds a card
   * choice: there are a dozen of those and a thirteenth would forget. The
   * engine has the unredacted state, so it can look in every zone the card
   * could be in. Nothing is revealed that the answer itself does not
   * already reveal — this is the option the asking seat is being offered.
   */
  private withPickedCardName(o: LegalOption): LegalOption {
    if (o.kind !== "answerChoice" || o.card !== undefined) return o;
    for (const value of Object.values(o.params)) {
      const name = this.cardNameAnywhere(value);
      if (name) return { ...o, card: name };
    }
    return o;
  }

  private cardNameAnywhere(cardId: string): string | null {
    for (const s of this.state.seats) {
      for (const zone of [s.hand, s.library, s.ashHeap ?? []]) {
        const hit = zone.find((c) => c.id === cardId);
        if (hit) return hit.name;
      }
      for (const p of [...s.permanents, ...s.minions.flatMap((m) => m.attached)]) {
        const hit = p.stored?.find((c) => c.id === cardId);
        if (hit) return hit.name;
        if (p.card.id === cardId) return p.card.name;
      }
    }
    return null;
  }

  /** The answer to the above. `replace: false`: a discard-DOWN is not a
   *  cost and not a play — the hand is above its size, so nothing is drawn
   *  back. (A discard paid as a COST is replaced; the two look identical
   *  in code, which is the trap the unlock-tolls wave found.) */
  private applyChoiceFor(
    frame: ChoiceFrame,
    option: Extract<LegalOption, { kind: "answerChoice" }>,
  ): void {
    if (frame.key === PRE_PLAY_PICK) {
      const play = JSON.parse(frame.params["option"] ?? "{}") as Extract<LegalOption, { kind: "playCard" }>;
      const chosen = [...(play.params["chosen"] ?? "").split(",").filter(Boolean), option.params["minion"] ?? ""];
      const added = this.registry[play.name]?.prePlayPlan
        ? option.params
        : {
            chosen: chosen.filter(Boolean).join(","),
            ...(option.params["picked"] !== undefined ? { picked: option.params["picked"] } : {}),
          };
      const next = { ...play, params: { ...play.params, ...added } };
      // Another pick owed? Ask it. Otherwise the play goes ahead with every
      // detail fixed, and the as-played window opens on it as usual.
      if (!this.raisePrePlayPick(next)) this.playCard(next);
      return;
    }
    if (frame.key === BLOCK_LOCK_DISCARD) {
      const minion = frame.params["minion"] ?? "";
      const card = option.params["card"];
      const blocker = findMinion(this.state, minion);
      if (!blocker) return;
      if (option.params["staysUnlocked"] !== undefined) {
        const entry = blocker.attached.find((p) => p.card.id === frame.cardId);
        if (entry) entry.usedThisTurn = true;
        this.emit({ type: "BloodBurned", minion, amount: Number(option.params["blood"]) });
        return;
      }
      if (card && card !== "lock" && getSeat(this.state, frame.seat).hand.some((c) => c.id === card)) {
        // "Once each turn" — spent only when he takes it.
        const entry = blocker.attached.find((p) => p.card.id === frame.cardId);
        if (entry) entry.usedThisTurn = true;
        this.discardFromHand(frame.seat, card);
        return;
      }
      if (!blocker.locked) this.emit({ type: "MinionLocked", minion });
      return;
    }
    if (frame.key === TROPHY_AWARD || frame.key === TROPHY_MOVE) {
      const hunt = frame.params["hunt"] || null;
      const b = findMinion(this.state, frame.cardId);
      if (frame.key === TROPHY_AWARD) {
        const seat = b ? getSeat(this.state, b.controller) : null;
        const zone = option.params["zone"] as "library" | "ashHeap" | "hand" | undefined;
        const pile = !seat || !zone ? [] : zone === "hand" ? seat.hand : zone === "library" ? seat.library : (seat.ashHeap ?? []);
        const card = pile.find((c) => c.id === option.params["card"]);
        const search = b && card && zone ? this.awardTrophyFromZone(b, card, zone) : null;
        this.nextTrophyMove(frame.cardId, hunt, [], frame.params["diablerie"] === "1");
        if (search) this.raiseChoice(search);
        return;
      }
      const trophy = frame.params["trophy"] ?? "";
      // The entry goes in: a trophy that chose a clan or a Discipline as it
      // entered play (Clan Respect) takes effect with that choice.
      const held = this.allEntries().find((e) => e.entry.card.id === trophy)?.entry;
      const t = held ? this.registry[held.card.name]?.trophy?.(held) : undefined;
      const search =
        b && held && t && option.params["move"]
          ? this.trophyBecomesVampire(held.card, b, held.owner ?? held.controller ?? b.controller, true)
          : null;
      if (b && t && option.params["move"] && !search) {
        this.emit({
          type: "TrophyAwarded",
          cardId: trophy,
          to: b.id,
          controller: b.controller,
          statics: t.statics,
          tags: t.tags,
          ...(t.costSource !== undefined ? { costSource: t.costSource } : {}),
        });
        if (t.counters !== undefined) this.addCounters(trophy, t.counters);
        this.notifyTrophyAwarded(trophy, b.id);
      }
      this.nextTrophyMove(frame.cardId, hunt, (frame.params["asked"] ?? "").split(",").filter(Boolean), frame.params["diablerie"] === "1");
      if (search) this.raiseChoice(search);
      return;
    }
    if (frame.key === SLAVE_SWAP) {
      const af = this.action();
      const blocker = frame.params["blocker"] ?? "";
      const blockerSeat = frame.params["blockerSeat"] ?? "";
      // Nothing between the question and here moves either side, but a
      // gone blocker leaves nobody to fight: the action is blocked and over.
      if (!af || af.actionId !== frame.params["action"] || !findMinion(this.state, blocker)) return;
      const slave = option.params["slave"] ? findMinion(this.state, option.params["slave"]) : null;
      if (slave && !slave.locked && isReady(slave)) {
        // Lock the slave, cancel the combat (it never began), unlock the
        // acting vampire, and the slave enters combat with the blocker.
        // The cancelled combat's riders were "the resulting combat"'s, so
        // the new one begins bare (§9.7 reading, for the owner).
        this.emit({ type: "MinionLocked", minion: slave.id });
        if (findMinion(this.state, af.acting)?.locked) {
          this.emit({ type: "MinionUnlocked", minion: af.acting });
        }
        this.pushCombat(slave.id, slave.controller, blocker, blockerSeat, null, true);
        this.liftBlockLockChoice();
        return;
      }
      if (!findMinion(this.state, af.acting)) return;
      this.startBlockCombat(af, blocker, blockerSeat);
      return;
    }
    if (frame.key === REPLACE_EXTRA_DISCARD) {
      // Not a play, so not replaced (p. 7). `settle` asks for the next one.
      const card = option.params["card"];
      if (card) this.discardFromHand(frame.seat, card, false);
      return;
    }
    if (frame.key === CALL_VERSION) {
      const af = this.action();
      const play = af ? this.chosenPlays(af)?.find((o) => o.id === option.params["play"]) : undefined;
      if (af && play) this.playChosen(af, play);
      return;
    }
    if (frame.key === HAND_SIZE_DOWN) {
      const card = option.params["card"];
      if (card) this.discardFromHand(frame.seat, card, false);
      // Still over? Ask again. The stack is clean: `choose()` pops before
      // calling this, for exactly this loop.
      this.reconcileHandSizeDown(frame.seat, frame.cardName, frame.cardId);
      return;
    }
    if (frame.key === AIM_SET_RANGE) {
      const cf = this.combatFrame();
      const range = option.params["range"];
      // Re-derived at resolution: a range set since the question was asked
      // has priority [PIB 20120214].
      // The range and the round's mark: Before Range still runs, so "other
      // pre-range effects can be played afterwards", and then Determine
      // Range is skipped [RTR 19970630] [ANK 20180720].
      if (cf && (range === "close" || range === "long") && this.setCombatRange(range)) {
        // The other combatant's Target Head, asked in the same breath: the
        // first answered has priority, so its question goes [PIB 20120214].
        for (let i = this.state.frames.length - 1; i >= 0; i--) {
          const f = this.state.frames[i]!;
          if (f.kind === "combat") break;
          if (f.kind === "choice" && f.key === AIM_SET_RANGE) this.state.frames.splice(i, 1);
        }
      }
      return;
    }
    if (frame.key === AIM_BURN_WEAPON) {
      const card = option.params["card"];
      // The weapon can have gone in the meantime (the same strike burned
      // it, its bearer left play) — a derived read must be total.
      if (card && this.findEntry(card)) this.burnPermanent(card);
      return;
    }
    if (frame.key === BLOCK_COST) {
      const ba = this.blockAttempt();
      if (!ba || ba.blocker !== frame.cardId) return;
      if (option.params["answer"] === "resign") this.resignBlock(ba);
      else this.emit({ type: "BloodBurned", minion: ba.blocker, amount: Number(frame.params["amount"]) });
      return;
    }
    if (frame.key === CONTEST) {
      const yielding = option.params["answer"] === "yield";
      const id = frame.params["id"] ?? "";
      if (frame.params["what"] === "card") {
        const seat = getSeat(this.state, frame.seat);
        const held = (seat.contested ?? []).find((c) => c.card.id === id);
        if (!held) return;
        if (!yielding) {
          this.emit({ type: "PoolBurned", seat: frame.seat, amount: 1 });
          this.emit({
            type: "ContestPaid",
            seat: frame.seat,
            cardId: held.card.id,
            name: held.card.name,
          });
          return;
        }
        if (this.seizeContested(frame.seat, held)) return;
        // "A yielded card is burned. ANY CARDS OR COUNTERS STACKED ON THE
        // YIELDED CARD ARE ALSO BURNED" — which is what keeping the whole
        // object in the pile makes possible.
        this.emit({
          type: "ContestYielded",
          seat: frame.seat,
          cardId: held.card.id,
          name: held.card.name,
        });
        const stacked = held.minion ? [...held.minion.attached, ...(held.minion.turnedDown ?? [])] : [];
        for (const p of stacked) {
          if (p.card.id === held.card.id || (held.minion && isOwnCard(held.minion, p.card.id))) continue;
          this.toAshHeap(p.owner ?? frame.seat, p.card);
        }
        // A merged vampire is two cards again, each its owner's (p. 37).
        const pair = held.minion?.merged;
        if (pair) {
          for (const card of [pair.base, pair.advanced]) {
            this.emit({ type: "CardBurned", cardId: card.id, name: card.name, seat: card.owner ?? frame.seat });
          }
          return;
        }
        this.emit({
          type: "CardBurned",
          cardId: held.card.id,
          name: held.card.name,
          seat: held.permanent?.owner ?? frame.seat,
        });
        return;
      }
      const m = findMinion(this.state, id);
      if (!m?.titleContest) return;
      if (!yielding) {
        this.emit({ type: "BloodBurned", minion: m.id, amount: titleContestBloodCost(this.state, m) });
        return;
      }
      this.yieldTitle(m);
      return;
    }
    if (frame.key === TITLE_MOVE) {
      const card = this.findEntry(frame.cardId);
      const bearer = this.bearerOf(frame.cardId);
      const goes = card ? this.titleCardGoesTo(card, bearer) : null;
      const to = goes?.to.find((m) => m.id === option.params["minion"]);
      if (card && goes && to) this.giveTitleCard(card, bearer, to, goes.because);
      return;
    }
    if (frame.key === DIABLERIE_DISCIPLINE) {
      const card = option.params["card"];
      const zone = option.params["zone"] as "library" | "hand" | "ashHeap" | undefined;
      const minion = frame.params["minion"];
      if (card && card !== "none" && zone && minion && findMinion(this.state, minion)) {
        this.attachFromZone({ seat: frame.seat, cardId: card, zone, attachTo: minion });
      }
      // "If you search your library … you must shuffle it afterwards"
      // (p. 14) — either way, because the searcher looked at it.
      this.shuffleLibrary(frame.seat);
      // "…or draw back up to their hand size as necessary" (p. 35), from the
      // shuffled library. A hand that lost no card already matches.
      if (zone === "hand") this.drawUpToHandSize(frame.seat);
      return;
    }
    this.handler(frame.cardName).applyChoice?.(frame, option, this);
  }
}

export function readyUnlockedMinions(state: GameState, seat: SeatId): MinionState[] {
  return getSeat(state, seat).minions.filter((m) => isReady(m) && !m.locked);
}
