/**
 * Card effect primitives — the data vocabulary most cards are made of
 * (docs/card-primitives.md; architecture principle 6). A CardSpec is pure
 * data; compileSpec() turns it into the engine's CardHandler.
 */

import type { ActionKind, AlternateStrike, AshRevive, DelayedDrawCondition, HandDamage, HandUnblockedIf, ConditionalStatic, DisciplineLevel, MergedLevel, OutcomeCondition, OwnStrike, PermanentAura, PermanentCostSource, PermanentCounterSink, PermanentStatics, PlayCostCardType, PlayCostMod, Sect, VampireTitle } from "../../engine/index.ts";

/**
 * Which cards in hand a `playFromHand` effect may bring into play, and on
 * what terms (docs/play-from-hand-design.md §5). The chosen card, its
 * printed version and any payment split ride in the option id, so no
 * ChoiceFrame is needed: the seat playing the card is already being asked.
 */
export interface PlayFromHandFilter {
  /** Printed card types that qualify ("equipment", "retainer", "ally"). */
  types: PlayCostCardType[];
  /** Permanent tags the incoming card must carry ("melee", "animal"). */
  tags?: string[];
  /** "a NON-UNIQUE equipment" (Contraband). */
  nonUniqueOnly?: boolean;
  /** "…ignoring requirements (pay cost as normal)" (Biothaumaturgic
   *  Experiment) — drops the discipline and clan/sect/title gates, and
   *  nothing else. */
  ignoreRequirements?: boolean;
  /** "…can pay up to half the cost rounded down of that equipment with
   *  their blood" (Contraband superior): one option per legal split. */
  halfCostInBlood?: boolean;
  /** "The cost of that card is reduced by 1 pool or by up to 2 blood"
   *  (Jack of Both Sides, a hand card, docs/hand-play-design.md §12.5
   *  path 3b): one option per resource the card costs, each cut capped at
   *  what it costs, so the cost never goes below 0. A card that costs
   *  neither is played at no cost, with no cut to choose. */
  costCut?: { pool: number; blood: number };
  /** From an ASH HEAP, not the hand (hand play §12.10.4): the card is
   *  moved, not played, and keeps its owner. `seats`: whose ash heaps
   *  ("any", Kiss of Lachesis; "others", Grasp the Ghostly). `cost`:
   *  "halfOwnFreeOthers" ("If the equipment card is moved from your ash
   *  heap, pay half the cost rounded down; otherwise, pay no cost") or
   *  "free". Requirements don't apply to a moved card, so it comes in at
   *  its inferior version [LSJ 20100204] [RBK equip]. `counters` and
   *  `statics`: what the moving card puts on it (Grasp's pathos). */
  ashHeap?: {
    seats: "any" | "others";
    /** "normal": the card's own cost (Filchware's Pawn Shop). */
    cost: "halfOwnFreeOthers" | "free" | "normal";
    counters?: number;
    statics?: PermanentStatics;
    /** "(he or she must meet the requirements of the card, if any)"
     *  (Filchware's Pawn Shop): requirements apply, and every version the
     *  bearer can play is offered. */
    requirementsApply?: true;
    /** "That action costs 1 additional pool if the minion chooses a card
     *  from his or her controller's ash heap" (Filchware's Pawn Shop). */
    ownSurcharge?: number;
    /** "Otherwise, the action costs 1 less pool or blood (but never less
     *  than zero)": `costCut`'s rule, from another's ash heap only. */
    othersCut?: { pool: number; blood: number };
    /** "It can't replay a card playable once a game" [LSJ 20040518]. */
    noOncePerGame?: true;
  };
  /** "a non-unique NON-LOCATION equipment" (Grasp the Ghostly). */
  nonLocationOnly?: boolean;
  /** Piper: the bearer is a CHOSEN ready unlocked vampire of this sect,
   *  locked to do it, rather than the playing or acting minion. */
  actor?: { sect?: Sect; unlockedOnly?: boolean; lock?: boolean };
  /** "The weapon CANNOT COST 3 OR MORE POOL" (Concealed Weapon) — read
   *  against the cost this bearer would actually pay, because the ruling
   *  is explicit that cost modifications not limited to cards "played"
   *  count: Black Cat can conceal a Combat Shotgun, and Centralized
   *  Background Check makes a .44 Magnum too costly
   *  [LSJ 20040701] [ANK 20181216].
   *  docs/armed-mid-combat-design.md §4 */
  maxPoolCost?: number;
  /** "…or inflict (WITH A REGULAR STRIKE) 4 OR MORE DAMAGE" — the
   *  weapon's damage against a generic opponent [RTR 19980623], with no
   *  strength or other bonus counted [LSJ 20020821] [LSJ 20020904]. */
  maxDamage?: number;
  /** "…or inflict (WITH A REGULAR STRIKE) AGGRAVATED DAMAGE" — printed
   *  and unconditional only: Poker's aggravated damage against Kiasyd is
   *  a conditional effect and does not disqualify it [LSJ 20020729]. */
  noAggravated?: boolean;
}

/** A conditional extra on a bleed/stealth/intercept modifier: "+N more if
 *  <condition>" (Aire of Elation, Protection Racket, The Warrens). */
export type ModifierCondition =
  | { kind: "selfClan"; clan: string }
  | { kind: "selfTitled" }
  | { kind: "actingTitled" }
  | { kind: "targetPoolAtMost"; value: number }
  /** "…if the acting minion is an ALLY or a VAMPIRE WITH CAPACITY N OR
   *  LESS" (Nest of Eagles). An ally qualifies whatever its stats, which
   *  is why this is one condition and not a capacity test with a special
   *  case bolted on. docs/acting-minion-reactions-design.md §3 */
  | { kind: "actingSmall"; capacity: number };

export type EffectPrimitive =
  | {
      kind: "modifyBleed";
      amount: number;
      limited: boolean;
      bonus?: { extra: number; when: ModifierCondition };
      /** "Reduce a bleed against you by 1 FOR EACH POINT OF STEALTH the
       *  acting minion has WHEN THIS CARD IS PLAYED" (Keep it Simple) —
       *  the amount is read off the action at play time and `amount` is
       *  ignored. A snapshot, not a subscription: stealth played
       *  afterwards does not grow the reduction, and because the bleed
       *  amount is a fold the emitted delta stands on its own.
       *  docs/acting-minion-reactions-design.md §2 */
      perActingStealth?: boolean;
      /** "+X bleed (limited). X must be 1, 2 or 3" (Monkey Wrench) — the
       *  amount is chosen as the card is played, so one option per X with
       *  `x=N` in the option id (the `bankStealth` shape). `amount` is
       *  ignored when this is present.
       *  docs/last-equipment-modifiers-design.md §5 */
      xRange?: { min: number; max: number };
      bloodCost?: number;
    }
  /** `bloodCost`, on all three `modify…` effects here: "(this vampire)
   *  burn(s) 1 blood to get +1 stealth" (Stone Travel [obt], Aura
   *  Absorption, Folderol). An effect, not the card's cost: a cost reducer
   *  doesn't change it, and the card can't be played without the blood
   *  [ANK 20210226]. docs/lasombra-design.md §8.3 */
  | { kind: "modifyStealth"; amount: number; bloodCost?: number }
  /** "Choose another ready \<sect\> vampire you control. THE CHOSEN
   *  VAMPIRE BURNS N BLOOD, or this card has no effect" (Stealth Ritus) —
   *  a price paid by a minion that is neither the actor nor the card's
   *  target. The chooser rides in the option id, so an unaffordable
   *  helper is simply not offered rather than fizzling later.
   *  docs/second-minion-modifiers-design.md §3 */
  | {
      kind: "otherMinionPaysBlood";
      amount: number;
      sect?: Sect;
      clan?: string;
      /** What the payment buys. It lives INSIDE this primitive rather than
       *  beside it as a `modifyStealth`, because "or this card has no
       *  effect" has to be able to withhold it — two independent effects
       *  in one mode cannot, and the stealth would land unpaid for. */
      thenStealth?: number;
    }
  | {
      kind: "modifyIntercept";
      amount: number;
      bonus?: { extra: number; when: ModifierCondition };
      bloodCost?: number;
    }
  /** "This vampire gets +N votes" during the polling step (p. 28).
   *  `direction` for the card that prints one — "+3 votes AGAINST the
   *  referendum" (Protected District) is a defensive card and cannot be
   *  cast for. Omitted is the ordinary case: the seat aims the votes.
   *
   *  `perBlood`: a card whose printed cost is X blood gives `amount` + X ×
   *  `perBlood` votes ("+X+1" and "+2X+1", Awe). One option for each X, 0
   *  included [LSJ 20030502]. X is part of the price (`printedXBlood`). */
  | { kind: "modifyVotes"; amount: number; perBlood?: number; direction?: "for" | "against" }
  /** "Vampires who do not follow the Path of \<x\> get −1 vote" (Absolute
   *  Tyranny superior) — a modifier on EVERY vampire's vote count for this
   *  referendum, not a bonus to the player. `exceptPath` names the Path
   *  that is spared; with no card in the pool able to put a vampire on a
   *  Path, that exemption is currently empty and the modifier is therefore
   *  universal. docs/path-cards-design.md §§2, 4 */
  | { kind: "modifyAllVotes"; amount: number; exceptPath?: string }
  /** "Non-<sect> vampires cannot cast votes or ballots this referendum"
   *  (Closed Session, Private Audience) — a polling-step action modifier. */
  | { kind: "restrictVotes"; sect: Sect }
  | { kind: "wake" }
  /** "Choose a locked wraith or zombie ally you control. The CHOSEN ally
   *  wakes" (Shadow Sentinel superior). Unlike `wake`, the player need not
   *  be locked — the superior drops the "Only" from "Only usable by a
   *  locked vampire" — and the target rides in the option id.
   *  docs/wraith-zombie-design.md §4 */
  | { kind: "wakeOther"; who: "undeadAlly" | "youngerLockedVampire" }
  /** "If the action is successful, this vampire can burn 1 blood to unlock
   *  AFTER ACTION RESOLUTION" (Paths in Two Worlds superior), and "after
   *  action resolution, this vampire can burn 1 blood to unlock THE
   *  ACTING ALLY" (Gifts From Hereafter superior). One clause, two
   *  targets. The modifier is played at announcement and the offer comes
   *  much later, so it is registered on the action frame and raised as an
   *  OPTIONAL ChoiceFrame during resolution — `raiseChoice` queues while an
   *  action resolves and flushes the moment it is over, which is exactly
   *  "after action resolution". docs/wraith-zombie-design.md §4 */
  | {
      kind: "unlockAfterResolution";
      blood: number;
      /** Who unlocks: the vampire that played the card, or the acting
       *  minion it was played for. The PAYER is always the player. */
      target: "self" | "actingMinion";
      ifSuccessful?: boolean;
    }
  /** "This Guruhi unlocks if the action is successful" (The Guruhi Are the
   *  Land): the acting minion, automatic and free, unlike
   *  `unlockAfterResolution`, which is an offer with a price.
   *  docs/laibon-design.md §2, K2 */
  | { kind: "unlockIfSuccessful" }
  /** "This Guruhi gains an additional blood if successful" (The Guruhi Are
   *  the Land). A hunt VALUE, so on a hunt that steals it comes from the
   *  target [RTR 20030519] [RTR 20180511]. docs/laibon-design.md §2, K2 */
  | { kind: "huntBonus"; amount: number }
  /** "If this vampire blocks, it gets N optional maneuvers/presses (and/or
   *  neither combatant strikes the first round) in the resulting combat"
   *  (Spirit's Touch, One With the Land) — a reaction rider. */
  | {
      kind: "blockerCombatRider";
      maneuver?: number;
      press?: number;
      noStrikeFirstRound?: boolean;
      /** "…can prevent 1 damage during the FIRST ROUND" (Precognition). */
      prevent?: number;
      /** "…and cannot use equipment during the resulting combat". */
      noEquipment?: boolean;
      /** "…can burn N blood to unlock after block resolution". */
      unlockForBlood?: number;
      /** "…can strike: combat ends during the first round". */
      combatEndsStrike?: boolean;
      /** "…with 1 optional maneuver OR press during the resulting combat"
       *  (Eyes of the Night superior): one credit, either kind. */
      maneuverOrPress?: number;
    }
  /** The mirror, for the ACTING minion: "if this vampire is blocked, they
   *  can prevent 1 damage during the resulting combat" (Beast Meld);
   *  "+1 strength this action" / "hand strikes are aggravated this action"
   *  (Invigorate) — docs/actor-riders-design.md. */
  | {
      kind: "actorCombatRider";
      /** "…this vampire can strike: combat ends during the first round of
       *  the resulting combat if they are blocked" (Shroud of Absence). */
      combatEndsStrike?: boolean;
      /** "…this vampire can choose to cancel the resulting combat if this
       *  action is blocked" (Stone Travel). The action still fails. */
      mayCancelCombat?: boolean;
      prevent?: number;
      strength?: number;
      maneuver?: number;
      /** "…this acting vampire gets an optional maneuver during the FIRST
       *  ROUND of the resulting combat" (Alacrity superior) — a round
       *  credit, gone unspent at the end of round 1.
       *  docs/brujah-antitribu-design.md §9.3 */
      maneuverFirstRound?: number;
      /** "…1 optional maneuver OR press during the resulting combat"
       *  (Mind Tricks superior) — ONE credit spendable as either kind,
       *  combat-long. docs/malkavian-design.md §14.1 */
      maneuverOrPress?: number;
      press?: number;
      handStrikesAggravated?: boolean;
      /** "All damage inflicted on vampires during the resulting combat is
       *  aggravated" (Dawn Operation). Unlike every other field here it
       *  hits BOTH combatants — docs/dawn-operation-design.md. */
      combatAggravated?: boolean;
      /** "…and cannot use equipment during the resulting combat" (Form
       *  of the Bat) — the actor restricting itself. */
      noEquipment?: boolean;
    }
  /** "If a vampire is currently attempting to block, they can cancel their
   *  block attempt" (Dawn Operation inferior). Offers the blocking seat a
   *  built-in option in its own impulse; a no-op with no attempt open, so
   *  the card stays playable for its other clause. */
  | { kind: "offerBlockerCancel" }
  /** "This vampire unlocks and attempts to block" (Sense the Savage Way,
   *  Second Tradition: Domain). `ignoreRestrictions` skips the normal
   *  prey/predator/target eligibility (Eagle's Sight). `penaltyIfNoBlock`
   *  locks or self-attaches the vampire if it did not block (Dogged
   *  Pursuit). */
  | {
      kind: "unlockAndAttemptBlock";
      interceptBonus?: number;
      bloodCost?: number;
      ignoreRestrictions?: boolean;
      penaltyIfNoBlock?: "lock" | "attach";
    }
  /** "Unlock this vampire" so its controller can block normally (Guard
   *  Dogs, Rat's Warning). `bloodCost` is the price some cards put on it
   *  ("this vampire burns 1 blood to unlock", Deep Ecology) — it gates
   *  the option as well as charging it (p. 9). */
  | { kind: "unlockMinion"; bloodCost?: number }
  /** "Give ANOTHER ready minion +N intercept" (Babble basic). Intercept is
   *  played only when needed (p. 26), and only the minion attempting the
   *  block needs it, so the recipient is that blocker and the reactor is
   *  anyone else. docs/malkavian-design.md §9 */
  | { kind: "giveBlockerIntercept"; amount: number }
  /** "Not usable by a blocking minion. Lock this vampire to unlock another
   *  ready minion" (Babble superior) — state A, any Methuselah's locked
   *  ready minion, through the unlock-effect funnel (Burden the Mind).
   *  docs/malkavian-design.md §9 */
  | { kind: "lockSelfUnlockOther" }
  /** "During this action, this vampire can burn 1 blood to get +1
   *  intercept" (Eyes of the Wild) — a repeatable, action-scoped grant. */
  | { kind: "grantBurnForIntercept" }
  /** "If this vampire blocks, put this card on the acting minion; you still
   *  control it" (Melange) — attached at block success. With
   *  `stealthWhenBleeding`, the card is really on the minion, and the minion
   *  gets that much stealth when bleeding the reacting vampire's controller
   *  (Darksight). docs/lasombra-design.md §8.4 */
  | { kind: "attachToActorOnBlock"; stealthWhenBleeding?: number }
  /** "Change the target of the bleed" (Deflection: to a chosen other
   *  Methuselah; My Enemy's Enemy: to your predator's predator). */
  | {
      kind: "redirectBleed";
      lockSelf: boolean;
      toPredatorsPredator?: boolean;
      /** "Only usable if a YOUNGER vampire is bleeding you" (Redirection
       *  basic; its superior drops the clause). Age is `capacityOf` on
       *  both sides, so a granted capacity counts.
       *  docs/bleed-answers-design.md §2 */
      youngerOnly?: boolean;
      /** "Only usable when an ALLY OR YOUNGER vampire is bleeding you"
       *  (Lost in Translation) — the same comparison one step wider: an
       *  ally has no capacity to compare, and always qualifies.
       *  docs/lock-as-currency-design.md §2 */
      allyOrYoungerOnly?: boolean;
    }
  /** "This vampire doesn't lock for successfully blocking" (Minor
   *  Irritation) — played in the first window after the block succeeded,
   *  so the lock has already happened and this undoes it.
   *  docs/lock-as-currency-design.md §1 */
  | { kind: "noLockForBlocking" }
  /** "This vampire does not lock for the block" (Read the Winds) — a
   *  PROMISE made during the attempt, where `noLockForBlocking` is an undo
   *  played after the block. No limit on who is blocked.
   *  docs/tzimisce-design.md §8.8 */
  | { kind: "waiveBlockLock" }
  /** "Only usable when this vampire has BLOCKED <a vampire>, before combat
   *  begins. Put this card on that vampire. You still control this card"
   *  (Cardinal Sin: Failure of Mission) — in the `afterBlockResolution`
   *  window; whom it blocked is the mode's `actingIf`. Played by the blocker
   *  whether or not it locked. docs/tzimisce-design.md §8.8 */
  | { kind: "attachToBlockedActor" }
  /** "Each vampire with a capacity above N can burn blood to gain votes"
   *  (Mob Rule), "each ready anarch may burn 1 blood to gain 1 additional
   *  vote" (Rant!) — an open offer registered on the referendum frame.
   *  docs/referendum-blood-design.md §1 */
  | {
      kind: "bloodForVotes";
      minCapacity?: number;
      sect?: Sect;
      votesPerBlood: number;
      bigCapacity?: number;
      bigVotesPerBlood?: number;
      maxBloodPerMinion?: number;
    }
  /** "Any vampire casting votes or ballots against this referendum burns
   *  N blood when the results are tallied" (Cheval de Bataille).
   *  docs/referendum-blood-design.md §2 */
  | { kind: "taxVotesAgainst"; blood: number }
  /** "Reduce a bleed against you to 0. (The acting minion can still
   *  increase the bleed amount.)" (Visions of Zapathasura superior) — the
   *  `currentBleed` twin of `setStealthZero`, and it works for the same
   *  reason: the amount is a fold, so subtracting the current total is
   *  the reduction and later increases still land.
   *  docs/bleed-answers-design.md §3 */
  | { kind: "setBleedZero"; lockSelf?: boolean }
  /** "That block attempt fails and the blocking minion cannot attempt to
   *  block this action again" (Elder Impersonation, Relentlessness,
   *  Forced Confessional, Stygian Shroud) — played by the ACTING minion
   *  while a block attempt is underway. `bloodCost` is an extra cost the
   *  mode charges on top of the card (Stygian Shroud superior). */
  | {
      kind: "failBlockAttempt";
      bloodCost?: number;
      /** "Lock this modifying vampire to have that attempt fail" (Blanket of
       *  Night): the lock is the price, so a locked vampire can't play it. */
      lockSelf?: boolean;
      /** "Only usable if an ALLY or YOUNGER VAMPIRE attempts to block"
       *  (Crocodile's Tongue) — younger than the minion playing the card. */
      blockerAllyOrYounger?: boolean;
      /** "…the blocking minion's CONTROLLER cannot attempt to block this
       *  action again" (Crocodile's Tongue): the bar lands on the seat.
       *  docs/first-blood-toreador-design.md §1 */
      barBlockersSeat?: boolean;
      /** "As above, but LOCK THAT BLOCKING MINION" (Devil-Channel: Throat
       *  superior). The card locks it, so nothing that spares a minion the
       *  lock for blocking applies. docs/laibon-design.md §2, K3 */
      lockBlocker?: true;
    }
  /** "That attempt fails and the blocking minion cannot attempt to block
   *  this action again. Lock this vampire and the blocking minion, and
   *  queue a combat between them" (Hedonism) — one of your OTHER vampires
   *  stepping in front of a blocker. `combat: false` is the superior mode,
   *  which breaks the block without the fight.
   *  docs/other-vampire-modifiers-design.md */
  | { kind: "interposeOnBlocker"; combat: boolean }
  /** "This vampire can burn X blood to give the next X actions minions you
   *  control perform this turn +1 stealth" (Veil the Legions superior).
   *  X is chosen at play time, so the compiler emits one option per
   *  affordable X and the choice rides in the option id (`x=N`), the way
   *  `paymentSplits` already does for cost sources. `max` caps the offer
   *  so a big-blood vampire does not flood the option list. */
  | { kind: "bankStealth"; max: number }
  /** "Force a vampire to abstain (this cancels their votes and ballots)"
   *  (Scalpel Tongue, Telepathic Vote Counting superior). `onlyIfVoted`
   *  is Scalpel Tongue's "a vampire who HAS CAST votes or ballots in this
   *  referendum"; `lockTarget` and `burnTargetBlood` are its extras.
   *  docs/abstain-gate-design.md */
  | {
      kind: "forceAbstain";
      onlyIfVoted?: boolean;
      lockTarget?: boolean;
      burnTargetBlood?: number;
      /** "…a vampire who belongs to the SAME CLAN as this reacting minion"
       *  (Conflict of Interests) — the target set is filtered against the
       *  minion playing the card, not chosen freely. */
      sameClanAsReactor?: boolean;
      /** "…force THE ACTING VAMPIRE to abstain" (Irregular Protocol) —
       *  one target, named by the referendum rather than chosen. */
      callingMinionOnly?: boolean;
      /** "LOCK THIS REACTING VAMPIRE to force…" (Irregular Protocol) — a
       *  cost paid by the player, the mirror of `lockTarget`. */
      lockSelf?: boolean;
      /** *"Cannot be used during a referendum that is automatically
       *  passing"* [PIB 20150105] — an auto-passing referendum casts no
       *  votes at all, so there is nothing to cancel. Carried per card
       *  rather than applied to every abstain, because the two V5 cards
       *  using this effect do not print the ruling. */
      notWhenAutoPassing?: boolean;
      /** The target's age against the minion PLAYING the card — the
       *  reactor, or the acting vampire for a modifier. "younger": strictly
       *  smaller capacity (Pulling Strings, Under the Skin); "notOlder":
       *  smaller or equal, so the player qualifies ("cannot be older than
       *  this reacting vampire", Kindred Coercion). */
      age?: "younger" | "notOlder";
      /** "Only usable during a referendum BEFORE votes and ballots are
       *  cast" (Under the Skin). */
      beforeVotesCast?: boolean;
      /** "…and lock that vampire at the end of the action if the
       *  referendum passes" (Under the Skin superior) — a `postTally`
       *  rider. Its lock lands whether or not the vampire could vote, so
       *  a voiceless vampire is not a futile target for it. */
      lockOnPass?: boolean;
      /** "Force X vampires to abstain", Cost: X blood (Kindred Coercion) —
       *  one play option per X, which rides in the `xBlood` param the
       *  engine charges at the play. The vampires are picked one at a time
       *  before the card is announced (`prePlayPicks`). */
      xTargets?: boolean;
      /** "…you may change the votes and ballots that the affected vampires
       *  cast to votes and ballots of your choice instead" (Kindred
       *  Coercion superior) — asked per target at resolution, by the card's
       *  own choice frames. docs/vote-changing-design.md §2 */
      changeInstead?: boolean;
      /** "The acting vampire CANNOT cast any votes or ballots in this
       *  referendum" (Confusion of the Eye): a bar that also stops votes that
       *  a card gives it later, so a vampire with none is no futile target. */
      evenWithoutVotes?: true;
      /** "If the referendum requires a titled vampire, the referendum fails"
       *  (Confusion of the Eye). It still polls. Reads
       *  `ReferendumFrame.requiresTitledCaller`. */
      failsTitledCall?: true;
    }
  /** "Change the votes and ballots of a younger vampire to votes and ballots
   *  of your choice" (Kindred Manipulation): the vampire and the direction
   *  are chosen as it's played. It also limits a vampire that hasn't voted
   *  [RTR 19991001] [LSJ 20030828], and never works on a referendum that
   *  passes automatically [PIB 20150105]. docs/sabbat-clans-design.md §8 */
  | { kind: "changeVotes"; age: "younger" }
  /** "Cancel the referendum. If you played a political action card to call
   *  this referendum, return it to its owner's hand" (Telepathic Vote
   *  Counting inferior). NOT the same as failing it. */
  | {
      kind: "cancelReferendum";
      /** "Unlock the acting vampire" (Delaying Tactics). */
      unlockCaller?: boolean;
      /** "Minions controlled by the acting Methuselah cannot perform the
       *  same political action again this turn" (Delaying Tactics). */
      barRepeat?: "minion" | "seat";
    }
  /** "Methuselahs casting votes or ballots against the referendum burn N
   *  pool once results are tallied" (Scorn of Adonis). */
  | { kind: "burnPoolVotedAgainst"; amount: number }
  /**
   * The three REFERENDUM OUTCOME riders (wave 21): played in the polling
   * step, they register a payload that fires when the result is known.
   * docs/referendum-riders-design.md
   */
  /** "If the referendum fails, the Methuselah calling the referendum
   *  burns N pool plus M for each vote difference" (Elder Kindred
   *  Network). */
  | { kind: "burnCallerOnFail"; base: number; perMargin: number }
  /** "Any other Methuselah who casts one or more votes or ballots in
   *  favor of and does not cast votes or ballots against the referendum
   *  gains N pool when the results are tallied" (Bribes). */
  | { kind: "payVotedForOnly"; amount: number }
  /** "If the referendum passes, the next referendum a vampire you
   *  control calls passes automatically" (Malkavian Rider Clause) —
   *  played during POLLING, so it has to wait for the tally. */
  | { kind: "autoPassNextOnPass"; thisTurnOnly?: boolean }
  /** "This vampire calls a referendum listed on a political action card in
   *  your hand (play that card) or allowed by an effect in play" (Charming
   *  Lobby). On an action card: it makes the action a +1 stealth political
   *  action. `votes`: "this vampire gains N votes in that first referendum".
   *  `nextPasses`: "if the referendum passes, then the next referendum called
   *  by any vampire thereafter passes automatically".
   *  docs/laibon-design.md §2, K8 */
  | { kind: "callChosenReferendum"; votes?: number; nextPasses?: true }
  /** "The next referendum a vampire you control calls this turn passes
   *  automatically" (Cryptic Rider) — played in the after-resolution
   *  window of a referendum that has ALREADY passed, so the grant is
   *  immediate. Two kinds rather than one with a flag, because the two
   *  are legal in different windows and `POLLING_ONLY_EFFECTS` keys on
   *  the kind; they share one op. */
  | { kind: "autoPassNextNow"; thisTurnOnly?: boolean }
  /**
   * The wave-110 OUTCOME riders: played in the polling step, before any
   * votes, and acting once the referendum's effect has been applied in full
   * — every choice it raises included. docs/referendum-outcomes-design.md
   */
  /** "If the referendum passes, the controller of the vampire calling the
   *  referendum burns N pool" (Treachery) — after the effects
   *  [LSJ 20090115-2]. */
  | { kind: "burnCallerAfterEffects"; amount: number }
  /** "…any other Methuselahs who cast votes or ballots in favor of the
   *  referendum burn N pool when the votes are tallied" (Treachery
   *  superior) — at the TALLY, before the effects [RTR 20010710], and only
   *  on a pass (owner ruling 2026-10-24). */
  | { kind: "burnPoolVotedForOnPass"; amount: number }
  /** "If the referendum passes and the effect of the referendum causes you
   *  to lose pool, the controller of the acting vampire loses the same
   *  amount of pool" (Poison Pill). */
  | { kind: "mirrorPoolLossToCaller" }
  /** "If this referendum passes, put this card on the acting vampire and
   *  put a counter on this card" (Aura of Invincibility) — from the ash
   *  heap the card went to when played [ANK 20220805]. */
  | { kind: "attachFromAshHeapOnPass"; statics: PermanentStatics; counters: number }
  /** "If this Guruhi casts votes in favor, and the referendum passes by the
   *  number of votes this Guruhi cast or fewer, put this card in play"
   *  (King's Favor), naming that vampire and the acting one
   *  (`PermanentInPlay.favor`). docs/laibon-design.md §5 question 9 */
  | { kind: "putInPlayOnNarrowPass" }
  /** "Only usable during a referendum. Put this card on this Laibon Guruhi to
   *  represent the unique Laibon title of Guruhi Kholo. Not usable if there
   *  are any older ready untitled Laibon Guruhi" (the kholo cards): in the
   *  polling step, by an action modifier or a reaction. The title, and whose
   *  it can be, are the `titleSeeks` static of the card's `permanent`, which
   *  also moves the card later. docs/laibon-design.md §2, K7 */
  | { kind: "takeSoughtTitle" }
  /** "Prevent N damage to a minion or retainer in combat", played by a
   *  vampire NOT in that combat (Martyr's Resilience, Touch of Valeren
   *  superior). The victim is chosen at play time and rides in the option
   *  id. `perBlood` is the "burn X blood to prevent X+1" shape: one option
   *  per affordable X, like `bankStealth`. `ownOnly` restricts the choice
   *  to a minion the player controls ("that minion").
   *  docs/outside-combat-design.md */
  | {
      kind: "preventForOther";
      amount: number;
      all?: boolean;
      perBlood?: { max: number; plus: number };
      ownOnly?: boolean;
    }
  /** "The blocking minion gets -N intercept" — the acting minion pushing
   *  the blocker down, as opposed to `modifyIntercept`, which the blocker
   *  plays for itself. */
  | { kind: "modifyBlockerIntercept"; amount: number }
  /** "Once this action, burn 1 of your corruption counters from a blocking
   *  minion to fail their block (and they cannot block again)" (Enchanting
   *  Gaze). */
  | { kind: "corruptFailBlock" }
  /** "Once this action, this vampire may burn 1 blood to give an ally or
   *  younger vampire −1 intercept" (Into Thin Air) — a grant on the action
   *  frame, offered to the acting Methuselah during a block attempt where
   *  it is needed (p. 26). docs/malkavian-design.md §6.2 */
  | { kind: "grantInterceptPenaltyBurn" }
  /** "If the bleed is successful, burn 2 of your corruption from a minion of
   *  the target to unlock this vampire" (Revelation of the Serpent). */
  | { kind: "unlockViaCorruption" }
  /** "X cannot block this action" (p. 26): allies/vampires/titled outright,
   *  or a `chosen` vampire (Seduction — `chosenScope` limits the pick). */
  | {
      kind: "blockRestriction";
      /** "all" is "this action is UNBLOCKABLE" (Mantle of the Moon) — the
       *  union of the allies and vampires bars, not a new kind of state. */
      who: "allies" | "vampires" | "titled" | "chosen" | "all";
      chosenScope?: "younger" | "locked" | "any";
      /** "NON-MORTAL allies … cannot block this action" (Predator's Mastery):
       *  with `who: "allies"`, the sub-type that still can. */
      exceptTag?: string;
      /** "…vampires with capacity LESS THAN 5 cannot block this action"
       *  (Predator's Mastery): with `who: "vampires"`, the largest capacity
       *  that can't. Both are read as a block is attempted.
       *  docs/laibon-design.md §2, K3 */
      maxCapacity?: number;
    }
  /** "Minions [without Oblivion] must burn 1 blood [or life] to attempt to
   *  block this action" (docs/block-tax-design.md) — a toll on the attempt
   *  itself, so a minion that cannot pay cannot attempt. */
  | {
      kind: "blockCost";
      amount: number;
      payWith: "blood" | "bloodOrLife";
      exemptDiscipline?: string;
      /** "VAMPIRES must burn 1 blood to attempt to block" (Stiff Contempt)
       *  — the printed clause names a kind, and taxing allies as well
       *  would be a stricter card than the one printed. Absent = every
       *  minion, which is what every existing card says. */
      kinds?: Array<"vampire" | "ally">;
    }
  /** "Minions get -1 intercept" (Unthinkable Humiliation superior) — every
   *  minion, for this action, as opposed to `modifyBlockerIntercept`.
   *  `kind` narrows it: "ALLIES get -1 intercept" (Obedient Flesh). */
  | {
      kind: "modifyAllIntercept";
      amount: number;
      appliesTo?: "vampire" | "ally";
      /** "Minions WITHOUT Necromancy or Obtenebration get -1 intercept"
       *  (Acheron Vortex) — an exemption, so a minion holding any of these
       *  is unaffected. KRCG abbreviations. */
      exemptDisciplines?: string[];
    }
  /** "During this action, minions cannot unlock" (The Sleeping Mind sup.). */
  | { kind: "preventUnlockDuringAction" }
  /** "This vampire takes N unpreventable environmental aggravated damage
   *  after action resolution" (Daring the Dawn). */
  | {
      kind: "selfDamageAfterAction";
      amount: number;
      aggravated: boolean;
      /** "…and this vampire can burn N blood to be IMMUNE to this
       *  aggravated damage" (Rutor's Hand superior). The offer rides with
       *  the damage so the question can be asked before it lands
       *  (docs/ledger-closeout.md §10). */
      optOutBlood?: number;
      /** "…even if the action is blocked" (Force of Will): on an ACTION
       *  card, queued as the action is announced instead of on its success.
       *  An action modifier's is queued as it's played either way.
       *  docs/anarchs-design.md §8.7 */
      evenIfBlocked?: true;
    }
  // Action-card primitives: what the announced action IS.
  | {
      kind: "actionBleed";
      bonus: number;
      /** "If more than 1 pool is bled with this action, ignore the excess"
       *  (Speed of Thought) — Contingency Planning's `bleedPoolCap`, set at
       *  announcement. docs/brujah-camarilla-design.md §8 */
      poolCap?: number;
    }
  /** "Minions without Celerity [cel] cannot block this action" (Speed of
   *  Thought); `level: "superior"` is "without SUPERIOR Celerity". Set at
   *  announcement, before the block window. docs/brujah-camarilla-design.md §8 */
  | { kind: "blockersNeedDiscipline"; discipline: string; level: DisciplineLevel }
  | { kind: "actionStealth"; amount: number }
  | {
      kind: "addUncontrolledBlood";
      amount: number;
      youngerOnly: boolean;
      clan?: string;
      sect?: Sect;
      titledOnly?: boolean;
      /** "…to a younger vampire WITH DEMENTATION [dem] in your uncontrolled
       *  region" (The Call): the printed Discipline, at either level.
       *  docs/malkavian-design.md §11 */
      discipline?: string;
      /** "…a vampire in your uncontrolled region WITH CAPACITY 8 OR MORE"
       *  (Zillah's Valley): inclusive, on the derived capacity.
       *  docs/lasombra-design.md §8.8 */
      minCapacity?: number;
    }
  /** "Ⓓ Move an uncontrolled minion from your prey's uncontrolled region
   *  to the bottom of his or her crypt. Move all of the blood on that card
   *  to your prey's blood pool" (Memory's Fading Glimpse). Directed at the
   *  prey; `bloodToActor` is the superior "move one blood from the card to
   *  the acting vampire", taken before the rest goes to the pool.
   *  docs/malkavian-design.md §11 */
  | { kind: "actionBuryUncontrolled"; bloodToActor?: number }
  /** "This vampire gains N blood" on a successful action (Restoration).
   *  `ifActorBloodAtLeast` is "IF this vampire has 4 or more blood, he or
   *  she gains 4 blood" (Entrenching) — read at RESOLUTION on the actor,
   *  so blood spent getting there counts against the threshold. */
  | { kind: "actionGainBlood"; amount: number; ifActorBloodAtLeast?: number }
  /** "The acting vampire leaves torpor" (Recure of the Homeland, Rapid
   *  Healing) — to the ready region, lock state unchanged, and with no blood
   *  paid: it is not the default action [ANK 20181017]. */
  | { kind: "leaveTorpor" }
  /** "…and YOU gain N pool" (Spoils of War) — the acting minion's
   *  controller, the pool twin of `actionGainBlood`. */
  | { kind: "actionGainPool"; amount: number }
  /** "Add N blood to another vampire" — a chosen in-play vampire, fixed
   *  at announcement (Fifth Tradition: Hospitality). */
  /** "Add N blood to another vampire" (Fifth Tradition: Hospitality) and,
   *  with the flags, "add N blood or life to a MINION, not to exceed their
   *  starting life" (Touch of Valeren). `allies` widens the target set
   *  past vampires, `self` lets the actor heal itself, and `capped` clamps
   *  the gain to `capacityOf` — which for an ALLY is its printed starting
   *  life, already stored there. Defaults keep the original behaviour. */
  | {
      kind: "actionAddBloodToVampire";
      amount: number;
      allies?: boolean;
      self?: boolean;
      capped?: boolean;
      /** "…to an ALLY" (Root of Vitality): with `allies`, no vampire is a
       *  target. */
      alliesOnly?: boolean;
    }
  /** "Rescue a vampire from torpor" printed on an action card (Root of
   *  Vitality): any Methuselah's torpid vampire, chosen as the action is
   *  announced, directed at another Methuselah's (p. 23). It "is not the
   *  default action, no blood is paid for the rescue" [ANK 20181017], and
   *  it is a rescue to every card that asks (Catacombs, Minor Boon,
   *  Torpid Blood). docs/tzimisce-design.md §8.7 */
  | { kind: "actionRescue" }
  /** "+1 stealth action. Put this card in play with N counters" (Under
   *  Siege and many counter actions) — the card becomes a seat-level
   *  permanent on a successful action instead of being burned. */
  | {
      kind: "putInPlayOnSuccess";
      counters?: number;
      tags?: string[];
      locked?: boolean;
      /** "UNLOCK THIS ACTING KIASYD and put this card in play" (Song of
       *  Pan). docs/lasombra-design.md §8.10 */
      unlockActor?: true;
      /** "Ⓓ Choose a vampire and put this card in play" (Distant Friend) —
       *  the vampire is picked at announcement (p. 25), names the action's
       *  target for directedness, and is written on the entry as
       *  `chosenMinion`. docs/vote-changing-design.md §1 */
      chooseVampire?: boolean;
      /** "Cost: X blood. Choose X minions and put this card in play"
       *  (Bloodlust; X+1 at superior, so `extra: 1`). Anyone's minions: the
       *  card names no controller, and the action is directed at every other
       *  Methuselah who controls one (Glossary, "Directed Action"). One play
       *  option per X (`xBlood`, paid on success, p. 27); the minions are
       *  picked before announcement (`prePlayPicks`) and written on the
       *  entry as `chosenMinions`. docs/bearer-rush-grants-design.md §3 */
      chooseMinions?: { extra: number };
    }
  /**
   * "Ⓓ Diablerize a vampire in torpor" (Cloak of Blood, Stealing Years) —
   * the diablerie ACTION as a card, where the engine's own `diablerize:`
   * option is the built-in version of the same action (p. 24).
   *
   * The victim is chosen at announcement (p. 25) and the resolution is the
   * engine's indivisible five-step unit (p. 34), riders and all.
   * docs/torpor-prey-design.md §2
   */
  | {
      kind: "actionDiablerize";
      /** "an OLDER vampire in torpor" (Stealing Years) — greater capacity
       *  than the acting vampire. */
      olderOnly?: boolean;
      /** "…and this vampire MAY GAIN ONE LEVEL of a Discipline the victim
       *  had" (Cloak of Blood): asked before the victim burns, because
       *  afterwards there is nothing to read. §3 */
      gainVictimDiscipline?: boolean;
      /** "In the resulting blood hunt referendum, <who> gets N additional
       *  votes" — the acting vampire, or every vampire of a sect. §4 */
      bloodHuntVotes?: { amount: number; actor?: boolean; sect?: Sect };
    }
  /** "Put this card in play. It becomes a 1-capacity (non-unique)
   *  \<clan/sect\> vampire and must hunt this turn" (Waters of Duat,
   *  Childe of the Revolution). The token enters with 0 blood, so the
   *  "must hunt" clause is p. 21's mandatory hunt and needs no code.
   *  `clanFromActor` is "…of the same clan as the acting vampire".
   *  docs/token-vampire-design.md */
  | {
      kind: "becomesVampire";
      capacity: number;
      clan?: string;
      clanFromActor?: boolean;
      sect?: Sect;
      /** "…of the same clan AND SECT as the acting vampire" (The Embrace,
       *  Tumnimos) — read once, at creation, like `clanFromActor`.
       *  docs/new-vampires-design.md §2 */
      sectFromActor?: boolean;
      /** "…and CANNOT PERFORM ACTIONS this turn" (Creation Rites, Third
       *  Tradition: Progeny) — where the others "must hunt this turn", which
       *  is not a clause at all: a vampire arriving at 0 blood must hunt
       *  (p. 21). §3 */
      cannotActThisTurn?: boolean;
      /** "…with basic Chimerstry [chi]" (Tumnimos). */
      disciplines?: Record<string, "basic" | "superior">;
      /** "MOVE UP TO N BLOOD from the acting vampire to this new vampire"
       *  (Creation Rites 1, Third Tradition 2) — the player's choice of how
       *  much, after the action's own cost is paid. §4 */
      bloodFromActor?: number;
      /** "You can put a master Discipline card FROM YOUR HAND on this new
       *  vampire" (Tumnimos) — the search's hand-only sibling, and so NO
       *  library shuffle: nobody looked at the library (p. 14). §5 */
      disciplineMasterFromHand?: boolean;
      /** "You can search your library (shuffle afterward), hand, and/or
       *  ash heap for a Discipline master card and put it on this new
       *  vampire" — optional, and finding nothing is always legal
       *  (p. 14, p. 48). §6 */
      searchDisciplineMaster?: boolean;
    }
  /** "Put this card on this vampire; it gets +bleed/+strength" — a
   *  successful action attaches the played card to the acting vampire as a
   *  persistent static (Heart of the City, Preternatural Strength). At most
   *  one per vampire (own-duplicate prevention by card name). */
  | {
      kind: "attachSelf";
      bleed?: number;
      strength?: number;
      /** "…they become Anarch" (Go Anarch, docs/hand-play-design.md
       *  §13.12): the bearer's sect changes as the card lands. */
      becomesSect?: Sect;
      /** Conditional statics the attached card grants its bearer
       *  (docs/conditional-statics-design.md). */
      conditional?: ConditionalStatic[];
      /** "…and unlock them" (Abbot) — the acting minion locked at
       *  announcement (p. 25), so this is a real effect. */
      unlockActor?: boolean;
      /** "The attached minion gets 1 optional maneuver each combat"
       *  (Biothaumaturgic Experiment superior). */
      maneuverPerCombat?: number;
      /** "Put this card on A MINION YOU CONTROL" rather than on the
       *  acting vampire — the target is chosen at announcement (p. 25)
       *  and rides in the option id, like every other action target.
       *  `"anyMinion"` is "put this card on a minion" with no
       *  restriction (Phantasmagoria); the card stays controlled by the
       *  player who played it (p. 16).
       *  docs/action-attachments-design.md §2 */
      target?: "ownMinion" | "anyMinion";
      /** "…and put this card on THE TARGET MINION" (Shadow Twin superior):
       *  the minion that the card's other clause named, which makes the
       *  target list. When that is a retainer, or has left play, the card
       *  has nowhere to go and burns [LSJ 20010303].
       *  docs/lasombra-design.md §8.10 */
      onActionTarget?: true;
      /** "Ⓓ Put this card on a YOUNGER READY VAMPIRE" (Kaymakli Barrier) —
       *  filters on the chosen target, which `target` alone does not: a
       *  bare "anyMinion" would offer allies and elders too.
       *  docs/block-taxes-design.md §4 */
      targetFilter?: {
        kind?: "vampire" | "ally";
        youngerThanActor?: boolean;
        /** "…CONTROLLED BY ANOTHER METHUSELAH" (Political Struggle). With
         *  it, the whole filter is asked again as the card lands, and a
         *  target that stopped qualifying leaves the card to burn
         *  [LSJ 20070411]. docs/lasombra-design.md §8.9 */
        othersOnly?: true;
        /** "…on a vampire who is NOT a prince, a justicar or an Inner
         *  Circle member" (Blood Hunt) — the current title, printed or
         *  card-held. docs/marked-vampires-design.md §3 */
        notTitles?: VampireTitle[];
        /** "…on A VAMPIRE", not "a ready vampire": a vampire in torpor is
         *  an eligible target by default (p. 44, "Target"). Without it a
         *  filter means a READY target, which is Kaymakli Barrier's. */
        inTorporToo?: boolean;
      };
      /** The card prints no "a vampire can have only one" (Enrage), so a
       *  second copy may go on a vampire that already carries one — two
       *  players' Enrages on the same vampire is an ordinary board.
       *  docs/bearer-rush-grants-design.md §6 */
      stacks?: boolean;
      /** Extra tags for the entry beside the card name — the printed
       *  VERSION, when a clause on the card in play belongs to one version
       *  only (Enrage's rush, `rushGrant.requiresTag`). */
      tags?: string[];
      /** "Put this card on this vampire, LOCKED" (Rutor's Hand). */
      locked?: boolean;
      /** "…to represent the unique Anarch title of Baron OF BOSTON"
       *  (Fee Stake) — the Praxis Seizure clause on an ACTION rather than
       *  on a referendum. The city is what the title contests on (p. 39),
       *  exactly as it is for `refPutInPlay`.
       *  docs/fee-stake-design.md §2 */
      grantsTitle?: VampireTitle;
      grantsTitleCity?: string;
      /** Extra statics the attached card grants, beyond the shorthand
       *  fields above (Phantasmagoria's −1 stealth, Tier of Souls'
       *  bleed-against-prey). */
      statics?: PermanentStatics;
      /** "Burn this card if this vampire is in torpor" (Heroic Might). */
      burnWhenBearerLeavesReady?: boolean;
      /** "Burn this card during your unlock phase" (Khabar: Glory). */
      burnAtControllerUnlock?: boolean;
      /** "Once each turn, when this vampire successfully hunts, they gain N
       *  additional blood" (Harvest Rites) — an attached hunt trigger, which
       *  is the card that found the `onHuntSuccess` dispatch reading seat
       *  permanents only. `oncePerTurn` is the printed limit, latched on the
       *  entry. docs/hunt-payouts-design.md §4 */
      huntBonusBlood?: { amount: number; oncePerTurn?: boolean };
      /** "If your prey is ousted, you gain N additional pool"
       *  (Khabar: Glory) — read on the `onSeatOusted` hook, the only
       *  moment `preyOf(controller)` still names the seat going out. */
      poolWhenPreyOusted?: number;
      /** "This vampire can strike: burn equipment" (Heroic Might) — a
       *  strike granted by the card in play, offered in
       *  `combat.chooseStrike` like a weapon's. §4 */
      grantsBurnEquipmentStrike?: boolean;
      /** "…and this vampire can strike: 2R damage" (Heroic Might
       *  superior) — a SECOND granted strike on the same card, so the
       *  bearer chooses between burning equipment and firing. Offered
       *  through the same `chooseStrike` ability block, dispatched on the
       *  verb in the option id, which is the granted-action merge shape
       *  (docs/ledger-closeout.md §8). */
      grantsRangedDamageStrike?: number;
      /** "During combat, you can lock this card to give this vampire +1
       *  strength this round, or 1 maneuver or press" (Monstrous Form
       *  superior) — a lock-to-use ability offered in COMBAT windows
       *  rather than action windows, the shape the weapons already use.
       *  docs/combat-attachments-design.md §7 */
      combatLockGrant?: { strengthRound?: number; maneuver?: boolean; press?: boolean };
    }
  // Rush: "Ⓓ Enter combat with a minion/vampire" — target fixed at
  // announcement; directedness derives from the target's controller
  // (docs/rush-actions-design.md).
  | {
      kind: "actionEnterCombat";
      /** `ally`: "Ⓓ Enter combat with an ally controlled by your prey"
       *  (Purity of the Beast). */
      targets: "minion" | "vampire" | "ally";
      /** Fleetness superior: "a locked minion". */
      lockedOnly?: boolean;
      /** The rest of the target terms, every one read by `rushTargetOk` at
       *  announcement AND at resolution (docs/hand-rush-design.md §4.1):
       *  "…controlled by another Methuselah", "…controlled by your prey",
       *  "…a Sabbat vampire", "…an older vampire", and Harass's "…a vampire
       *  who has 3 or fewer blood or a locked minion". */
      othersOnly?: boolean;
      controlledBy?: "prey";
      sect?: string;
      olderOnly?: boolean;
      /** "…a younger vampire" (Sense Death `[ani]`, played by hand). */
      youngerOnly?: boolean;
      maxBlood?: number;
      orAnyLocked?: boolean;
      /** "If this acting vampire is not ready at the end of the action, you
       *  burn N pool" (Rumble) — blocked or not (§4.5). */
      burnPoolIfActorNotReady?: number;
      /** "That vampire may end combat before range is chosen during the
       *  first round of combat. If he or she does so, put this card on him
       *  or her" (Monomancy) — with the statics it carries there (§4.4). */
      opposingMayEnd?: { statics: PermanentStatics };
      /** "Ⓓ Enter combat with AND LOCK a vampire" (Deep Song superior). */
      lockTarget?: boolean;
      /** "The target vampire is considered the ACTING MINION during that
       *  combat" (Deep Song superior). docs/last-buildable-design.md §3 */
      invertRoles?: boolean;
      /** "During that combat" credits for the acting minion. */
      riders?: {
        maneuver?: number;
        press?: number;
        /** "+1 strength during that combat" (Make the Misere `[pot]`). */
        strength?: number;
        /** "The opposing minion cannot strike: combat ends during the
         *  first round of that combat" (Hunter's Mark superior). */
        noCombatEndsFirstRound?: boolean;
        /** "1 optional press, only usable to continue combat" (Harass). */
        pressContinueOnly?: number;
        /** "In that combat, your hand size is increased by one" (Rumble). */
        handSize?: number;
      };
      /** "If that minion is a Red List minion, this minion gets an optional
       *  maneuver or press in that combat and unlocks at the end of the
       *  action if he or she is still ready" (Big Game).
       *  docs/red-list-design.md §8 */
      againstRedList?: { maneuverOrPress: number; unlockAtEnd: true };
      /** "At the end of that combat, if <who is standing>, <payoff>"
       *  (Abuse of Power, Pillars Fall, Hunting the Beast).
       *  docs/rush-outcome-design.md §2 */
      outcome?: {
        when: OutcomeCondition;
        effect:
          | { kind: "burnOpposingControllerPool"; amount: number }
          /** "…put this card on this acting vampire" — the played card
           *  becomes a permanent on the actor, with these statics. */
          | { kind: "attachToActor"; statics: PermanentStatics; tags?: string[] }
          | { kind: "bloodToUncontrolled"; amount: number; clan?: string }
          /** "…that ready vampire gains blood equal to the opposing
           *  vampire's capacity" (Games of Instinct). */
          | { kind: "readyGainsBlood"; amount?: number; opposingCapacity?: boolean };
      };
    }
  /** "Choose a ready vampire controlled by your predator and another
   *  controlled by your prey (not usable when only one other Methuselah is
   *  in the game). The chosen vampires enter combat. If only one is ready
   *  at the end of that combat, he or she gains N blood" (Taunt the Caged
   *  Beast `[ANI]`). Directed at both (p. 25), and its actor does not fight: both
   *  vampires are chosen at announcement (p. 25), and on success they are
   *  queued into a combat with the PREY's vampire in the first slot, since
   *  it goes first [LSJ 20070319]. docs/hand-rush-design.md §4.6 */
  | { kind: "actionPairCombat"; readyGainsBlood: number }
  /** "This Anarch gets 1 optional maneuver / +1 strength during that
   *  combat" as a clause of its OWN, separate from the rush that starts
   *  it (Make the Misere, where the rush is unconditional and each rider
   *  hangs off a different Discipline). It merges into the same
   *  `rushRiders` accumulator `actionEnterCombat.riders` writes to, so the
   *  two spellings cannot drift. docs/rush-outcome-design.md §6 */
  | {
      kind: "rushRiders";
      maneuver?: number;
      press?: number;
      strength?: number;
      noCombatEndsFirstRound?: boolean;
    }
  // Combat-card primitives; each implies the combat window it lives in.
  | {
      kind: "strikeHandBonus";
      bonus: number;
      /** "Strike: hand strike, AGGRAVATED" (Sculpt the Flesh basic) — the
       *  strike declaration itself is aggravated, unlike
       *  `handStrikesAggravated`, which is a round-scoped rider on every
       *  hand strike the side makes. */
      aggravated?: boolean;
      /** "This strike CANNOT BE DODGED" (Dust Up `[ani]`) — a property of
       *  the blow. docs/last-combat-design.md §1 */
      undodgeable?: boolean;
      /** "…WITH FIRST STRIKE" (Quick Jab) — resolved before a normal
       *  strike (p. 33). docs/first-strike-design.md §1 */
      firstStrike?: boolean;
      /** "If more than N damage is inflicted with this strike, ignore the
       *  excess" (Quick Jab). docs/first-strike-cards-design.md §1 */
      capDamage?: number;
      /** "Combat ends immediately after this strike resolves, unless it is
       *  dodged" (Autonomic Mastery). docs/lasombra-design.md §8.7 */
      endsCombatAfter?: true;
      /** "Only usable in combat with a non-\<tag\> ally or a younger vampire"
       *  (Autonomic Mastery): a gate on the option. */
      onlyVsAllyOrYounger?: { notTag: string };
      /** "If this striking minion takes N or more damage this combat, they go
       *  to torpor" (Kraken's Kiss). docs/tzimisce-design.md §8.10 */
      torporAfterDamage?: number;
      /** "Strike: hand strike OR USE A MELEE WEAPON STRIKE, at +N damage"
       *  (Anticipation) — one option per legal weapon alongside the hand
       *  strike, the choice riding in the option id. §4 */
      orMeleeWeapon?: boolean;
      /**
       * "Strike: hand strike at +1 damage OR use a melee weapon strike AT +2
       * DAMAGE" (Brute Force) — the weapon variant's bonus, when it differs
       * from the hand one. Omitted means "the same as `bonus`", which is what
       * every other card in the family prints.
       *
       * A separate number rather than making `orMeleeWeapon` carry it: the
       * boolean says WHETHER the option exists and this says what it is worth,
       * and the two are independent questions.
       * docs/bigger-strikes-design.md §2
       */
      weaponBonus?: number;
      /** "Strike: 1R damage OR USE A RANGED WEAPON STRIKE" (Projectile) —
       *  `orMeleeWeapon`'s sibling. Two fields rather than one with a reach,
       *  because a card names one or the other and the option list has to
       *  filter on the same tag the card printed. §3 */
      orRangedWeapon?: boolean;
      /** "Strike: STRENGTH RANGED damage" (Earthshock) — the damage is the
       *  striker's strength, as `bonus: 0` already means, but the blow
       *  REACHES. Without this the strike is silently dropped at long range,
       *  because a strength-based strike is a hand strike to every other
       *  card that prints one. docs/undodgeable-strikes-design.md §2 */
      ranged?: boolean;
      /** "NOT USABLE against a minion with flight [FLIGHT]" (Earthshock) — a
       *  gate on the option. Flight only ever arrives from a card in this
       *  pool, since no V5 vampire prints it. §4 */
      notVsFlight?: boolean;
      riders?: {
        /** The strike's own maneuver, used by playing the card in the
         *  determine range step (p. 29). docs/lasombra-design.md §8.5 */
        maneuver?: number;
        /** "…with 1 optional maneuver only usable to get to close range"
         *  (Slam superior). */
        maneuverOnlyToClose?: true;
        press?: number;
        /** "…with an optional press ONLY USABLE TO CONTINUE combat" (Mighty
         *  Grapple superior) — this round only, like `press`.
         *  docs/commons-design.md §2 */
        pressContinueOnly?: number;
        /** "Damage from this strike cannot be prevented by cards
         *  requiring Fortitude [for]" — KRCG abbreviations.
         *  docs/discipline-filtered-design.md §3 */
        noPreventBy?: string[];
      };
    }
  /** "Put this card in play with 3 counters. Each time a card is played
   *  this combat, reset the number of counters on this card to 3. During
   *  the press step of each round this combat, this Trap automatically
   *  burns 1 counter from itself to provide 1 press to continue combat"
   *  (Trap). docs/commons-design.md §2 */
  | { kind: "trapPress" }
  /** "Choose a weapon possessed by the opposing minion. Strike: X damage,
   *  where X is THE POOL COST OF THE CHOSEN WEAPON" (Up Yours!) — the
   *  first strike whose size is printed on somebody else's card. The
   *  weapon is chosen as the card is played and rides in the option id,
   *  so a weapon burned before resolution cannot change the figure.
   *  docs/strike-sources-design.md §2 */
  | { kind: "strikeWeaponCost" }
  /** "Strike: PREVENT N DAMAGE from the opposing minion's next hand
   *  strike this round (including any currently-resolving hand strike).
   *  If another round of combat occurs, this minion gets first strike on
   *  their initial strike that round" (Forearm Block) — a strike that
   *  deals nothing and arms two riders instead.
   *  docs/first-strike-cards-design.md §2 */
  | {
      kind: "strikePreventHandStrike";
      amount: number;
      firstStrikeNextRound?: boolean;
    }
  /** "This minion's initial strike this round will be strike: hand strike
   *  at +N damage, and the OPPOSING minion's initial strike this round
   *  gets first strike. If either minion inflicts more damage than the
   *  other this round, that minion gets an optional press this round"
   *  (Haymaker) — three riders that only make sense together, so one
   *  primitive rather than three that must be kept in step.
   *  docs/first-strike-cards-design.md §3 */
  | {
      kind: "haymaker";
      bonus: number;
      /** "Not usable if this minion played a <this card> LAST round." */
      notAfterOwnLastRound?: boolean;
    }
  /**
   * "Cancel the block and combat" (Clan Loyalty), "Combat does not occur"
   * (Blood Brother Ambush) — played in the first window of a combat that
   * came from a block, and the combat never happened.
   * docs/no-combat-design.md §1
   */
  | {
      kind: "cancelBlockCombat";
      /** `continueAction`: "the action continues as normal" (Clan
       *  Loyalty). `ambush`: the card itself becomes an ally and fights
       *  the blocker instead (Blood Brother Ambush). */
      outcome: "continueAction" | "ambush";
      /** "Only usable when this vampire is successfully blocked BY A
       *  VAMPIRE OF THE SAME CLAN." */
      requiresSameClanBlocker?: boolean;
      /** "Unlock the blocking minion" (Horrific Countenance) — read before the
       *  cancel, while the blocker is still known, like `barBlockerClanThisTurn`
       *  below. docs/avoiding-the-block-design.md §4 */
      unlockBlocker?: boolean;
      /** "…and it is now UNBLOCKABLE" (Horrific Countenance) — the action is
       *  freed for the rest of its life, not just from this attempt, which is
       *  what stops a second minion simply blocking it instead. §4 */
      thenUnblockable?: boolean;
      /** "…and no vampires of that clan may block the acting vampire for
       *  the remainder of the turn." */
      barBlockerClanThisTurn?: boolean;
    }
  | {
      kind: "strikeCombatEnds";
      unlockSelf: boolean;
      /** "…and unlock the OPPOSING minion (at any range) before combat ends"
       *  (Meld with the Land). docs/tzimisce-design.md §8.4 */
      unlockOpponent?: true;
      /** "Strike: this vampire BURNS 1 BLOOD to end combat" (Preternatural
       *  Evasion superior) — a price on the strike, which gates the option
       *  and is burned on resolution. The `preventAllThisRound` shape.
       *  docs/dodges-design.md §2 */
      bloodCost?: number;
    }
  /** "Strike: dodge" — no damage, cancels the opposing strike's effects
   *  on this minion (p. 33). `riders` is "…WITH AN OPTIONAL PRESS"
   *  (Backflip): a rider ON the strike, not a second effect in the mode,
   *  because the mode resolves in ONE window and a standalone `press`
   *  belongs to the press step. The shape `strikeDamage` already uses.
   *  docs/strike-sources-design.md §3
   *
   *  `withHandStrike` is "Strike: HAND STRIKE AND DODGE" (Stutter-Step
   *  superior): one strike that is both, so it dodges and also inflicts
   *  strength damage. Not a hand strike for `makesHandStrike`, because "it
   *  cannot be used if only hand strikes … are allowed" [LSJ 20010919].
   *  docs/brujah-camarilla-design.md §14.3 */
  | {
      kind: "strikeDodge";
      withHandStrike?: true;
      riders?: { press?: number; maneuver?: number };
    }
  /** "…and this vampire cannot use any additional strikes this round"
   *  (Stutter-Step superior): the player's own side of Target Head's bar,
   *  strikes already granted this round included.
   *  docs/brujah-camarilla-design.md §14.3 */
  | { kind: "noAdditionalStrikesSelf" }
  /** "Strike: N (R) (aggravated) damage" — a card weapon-like strike
   *  (Body Flare); optional maneuver/press riders (Aid from Bats). */
  | {
      kind: "strikeDamage";
      amount: number;
      ranged: boolean;
      aggravated: boolean;
      /** "This strike CANNOT BE DODGED" (Projectile) — the same property
       *  `strikeHandBonus` already carries, on the fixed-damage sibling.
       *  docs/undodgeable-strikes-design.md §1 */
      undodgeable?: boolean;
      /** "…OR use a ranged weapon strike" (Projectile). §3 */
      orRangedWeapon?: boolean;
      /** "…and this vampire can BURN X BLOOD to get +X (ranged) damage"
       *  (Eldritch Glimmer) — one option per affordable X, the choice in the
       *  option id, the shape `prevent` and `additionalStrike` already use.
       *  docs/thaumaturgy-strikes-design.md §2 */
      perBloodX?: boolean;
      riders?: {
        maneuver?: number;
        press?: number;
        noPreventBy?: string[];
        /** "This striking vampire ALSO takes N aggravated damage" (Burst of
         *  Sunlight) — what a weapon spells `selfDamageOnStrike`. The rider
         *  used to be reachable only from a weapon.
         *  docs/aggravated-damage-design.md §4 */
        selfDamage?: {
          amount: number;
          aggravated?: boolean;
          /** "IF THIS STRIKE IS USED AT CLOSE RANGE, this striking vampire
           *  also takes …" (Breath of the Dragon).
           *  docs/tzimisce-design.md §8.4 */
          closeRangeOnly?: true;
        };
        /** "…and prevent N damage from the opposing minion's strike during
         *  this strike resolution" (Stunt Cycle).
         *  docs/brujah-antitribu-design.md §7.3 */
        preventOpposing?: number;
        /** "If the opposing minion has Celerity, he or she can burn N blood
         *  to prevent all damage from this strike" (Stunt Cycle). */
        celerityEscape?: number;
      };
    }
  /** "The opposing vampire's strikes with weapons inflict no damage this
   *  round" (Blood Fury, Blood Rage, Soul Burn) — the strike still
   *  happens, it just deals nothing. docs/discipline-filtered-design.md §4 */
  /**
   * "Strike: destroy equipment" (Fractured Armament, Shattering Blow,
   * Canine Horde superior) — one option per equipment the opposing minion
   * has, the choice in the option id, and with nothing to destroy the card
   * is not offered at all. docs/equipment-stripping-design.md §2
   */
  | {
      kind: "strikeDestroyEquipment";
      /** "As above, WITH 1 DAMAGE" (Fractured Armament superior). */
      damage?: number;
      /** "…with FIRST STRIKE" (Shattering Blow superior, Canine Horde
       *  superior) — the gear is gone before the answer lands. */
      firstStrike?: boolean;
      ranged?: boolean;
    }
  /** "Strike: STEAL weapon" (Fast Hands) — the same choice, except the card
   *  changes bearer rather than leaving play. Weapons only, where
   *  `strikeDestroyEquipment` takes any equipment. §3 */
  | { kind: "strikeStealEquipment"; firstStrike?: boolean }
  | { kind: "nullifyOpposingWeaponDamage" }
  /** "After combat ends, <do X>" — a rider on a "Strike: combat ends"
   *  card (Catatonic Fear, Pass Through Shadow, Form of Mist).
   *  docs/after-combat-ends-design.md §1 */
  | {
      kind: "afterCombatEnds";
      /** "…if the range is close, N unpreventable damage." `ofStrike`: the
       *  damage is the strike's own, so what adds to a strike's damage adds
       *  to it, and an aim works on it (Riposte) [ANK 20170111]. */
      damage?: { amount: number; closeRangeOnly: boolean; ofStrike?: true };
      /** "…put this card on this vampire", burnable for +1 stealth. */
      attachSelf?: boolean;
      /** "…if this vampire was blocked, they can burn N blood to continue
       *  the action as if unblocked, with +M stealth." `action`: which
       *  action it names, "a non-bleed non-political action" (Shadow
       *  Body); omitted, any. */
      continueAction?: { bloodCost: number; stealth: number; action?: HandUnblockedIf };
      /** "…the opposing minion burns N blood or life after combat ends (even
       *  at long range)" (Oubliette). docs/lasombra-design.md §8.5 */
      burnBloodOpposing?: number;
      /** "Opposing vampire gains N blood (even at long range)" (Mercy for the
       *  Weak). docs/after-combat-payoffs-design.md §2 */
      gainBloodOpposing?: number;
      /** "…if the range is close, stun the opposing minion" (Kiss of
       *  Cathari). docs/stun-design.md §5 */
      stun?: { closeRangeOnly: boolean };
    }
  /** "Burn 1 blood to prevent all damage from the opposing minion's
   *  strikes THIS ROUND" (Rolling with the Punches superior) — broader
   *  than `preventAll`, which is one pending item.
   *  docs/after-combat-ends-design.md §4 */
  | { kind: "preventAllThisRound"; bloodCost: number }
  /** "…and each round of this combat, this vampire may burn N blood to
   *  prevent all damage from the opposing minion's INITIAL strike for that
   *  round" (Superior Mettle superior). Played beside `preventAll`, in the
   *  damage-resolution window; the blood is checked at play
   *  [ANK 20210226]. docs/commons-design.md §3.1 */
  | { kind: "initialStrikeBuy"; bloodCost: number }
  /** "Only usable before range is determined. For the remainder of
   *  combat, all damaging strikes that require <discipline> made by this
   *  vampire inflict +N damage" (Increased Strength). Matches the
   *  `Strike.disciplines` a strike card stamps. docs/commons-design.md §3.1 */
  | { kind: "disciplineStrikeBonus"; discipline: string; amount: number }
  /** "Reaction cards cost +1 blood or life" (Consign to Oblivion), "the
   *  NEXT reaction card costs +1" (Unleashing the Bestial Soul superior)
   *  — a play-cost modifier scoped to this action.
   *  docs/play-cost-design.md §2 */
  | { kind: "playCostMod"; mod: PlayCostMod }
  /** "Those cards are not replaced until the end of the action" (Consign
   *  to Oblivion superior) — the dynamic form of the handler's static
   *  `delayedReplace: "afterAction"`. */
  | { kind: "delayReplaceFor"; cardTypes: PlayCostCardType[] }
  /** "Choose a minion. The chosen minion cannot play reaction cards this
   *  action" (Unleashing the Bestial Soul). Enumerates one option per
   *  minion, the shape `blockRestriction.chosen` established. */
  | { kind: "noReactionsFromChosen" }
  /** "Strike cards cost the acting minion +1 blood or life during the
   *  resulting combat if this vampire blocks" (Ensnare a Beast superior)
   *  — a play-cost modifier that rides the blocker-combat-rider path,
   *  since it is conditional on the block actually happening. */
  | { kind: "blockerCombatCostMod"; mod: PlayCostMod }
  /** "Once this combat, this vampire CAN reduce the cost of a combat card
   *  they play by N blood" (Inner Essence): an optional reducer, so each
   *  play that it would make cheaper is offered at both prices (p. 8).
   *  `gainBlood` is the superior's "and this vampire gains 1 blood".
   *  docs/tzimisce-design.md §8.4 */
  | { kind: "combatCostCredit"; amount: number; gainBlood?: number }
  /** "This combat, combat cards cost the OPPOSING vampire +1 blood"
   *  (Terror Frenzy superior) — a combat-scoped modifier whose payer is
   *  resolved at play time to the side opposite the player. */
  | { kind: "combatCostModOnOpponent"; mod: PlayCostMod }
  /** "Put this card with N counters on it on this minion; it becomes a
   *  weapon equipment" (Weighted Walking Stick) — a combat card that
   *  becomes equipment on its own player mid-combat. */
  | { kind: "attachSelfWeapon"; counters: number }
  /** "RANGED STRIKE: put this card on this minion; it becomes a weapon
   *  equipment" (Molotov Cocktail) — `attachSelfWeapon`'s sibling for the
   *  card whose attachment IS its strike. The distinction is not
   *  cosmetic: the attach happens when the strike RESOLVES, which is what
   *  makes *"if the opponent strikes: combat ends, this strike is not
   *  resolved and the Cocktail is not put on this minion"* fall out
   *  [ANK 20200203-1]. docs/armed-mid-combat-design.md §2 */
  | { kind: "strikeAttachSelfWeapon"; ranged: boolean }
  /** "Instead, the bleed … is unsuccessful" (Spying Mission). The action
   *  simply fails where it stands: no block attempt is underway, so there
   *  is no blocker to spare — which is what separates this from
   *  `endAction`. A failed bleed transfers no pool, so "burns no pool"
   *  needs no clause of its own.
   *  docs/last-equipment-modifiers-design.md §6
   *
   *  `lockSelf`: "LOCK THIS VAMPIRE to cause the action to fail" (The Mole).
   *  The lock is the price, so a locked vampire can't play it, and one that
   *  is locked by resolution doesn't make the action fail.
   *  docs/anarchs-design.md §8.2 */
  | { kind: "failAction"; lockSelf?: true }
  /** "…and the ACTING VAMPIRE GOES TO TORPOR" (Mistaken Identity) — after
   *  `failAction` on the same mode. docs/brujah-antitribu-design.md §9.3 */
  | { kind: "actorToTorpor" }
  /** "…and the acting minion burns 1 blood or life" (Voice of Madness
   *  superior). Before `endAction` on the same mode, while the action
   *  frame still names the actor. An ally burns life, which the engine
   *  keeps in the same counter (p. 22). docs/malkavian-design.md §8 */
  | { kind: "actorBurnsBloodOrLife"; amount: number }
  /** "This vampire burns N blood to CONTINUE THE ACTION AS IF UNBLOCKED"
   *  (Go-getter superior). Only meaningful in `action.afterResolution` on
   *  a blocked action; the engine runs the action's success effects — and
   *  only those — once that window closes.
   *  docs/ledger-closeout.md §11 */
  | { kind: "continueAsUnblocked"; bloodCost: number }
  /** "The action ends (unsuccessfully)", played before block resolution
   *  (Change of Target, Mirror Walk superior, Obedience). The pending
   *  block attempt is CANCELLED, not failed — p. 47: "the blocking minion
   *  is not locked for blocking". docs/end-action-design.md §3 */
  | {
      kind: "endAction";
      /** "Unlock this minion" / "unlock the acting vampire". */
      unlockActor?: boolean;
      /** "…lock the blocking minion" — the one thing p. 49 says Mirror
       *  Walk does and Change of Target does not. */
      lockBlocker?: boolean;
      /** "…cannot perform the same action again this turn": barred for
       *  that minion, or for every minion of that Methuselah (Delaying
       *  Tactics). */
      barRepeat?: "minion" | "seat";
    }
  /** "The block attempt is canceled … and the current action is ended
   *  (without combat)" (The Kiss of Ra). Not `endAction`: its ruling says
   *  that the action never reached resolution, so after-resolution damage
   *  and cards don't happen, and the same action can be taken again. List it
   *  after the effects that name the blocker. docs/anarchs-design.md §8.7 */
  | { kind: "cancelAction" }
  /** "The blocking vampire burns N blood" (The Kiss of Ra), or as much as it
   *  has, while its attempt is open. */
  | { kind: "blockerBurnsBlood"; amount: number }
  /** "…and send the blocking vampire to torpor" (The Kiss of Ra superior). */
  | { kind: "blockerToTorpor" }
  /** "This vampire's hand strikes inflict +N damage, aggravated, until the
   *  end of the action" (Uncontrollable Rage): every round of every combat
   *  in the action, and all of the damage [LSJ 20011204]. `actorCombatRider`
   *  reaches only the combat of a block. docs/anarchs-design.md §8.7 */
  | { kind: "handStrikesThisAction"; bonus: number }
  /** "Minions who attempt to block this action and fail become locked
   *  before action resolution" (Faceless Night). */
  | { kind: "lockFailedBlockers" }
  /** "Unlock this vampire" in the after-resolution window (Freak Drive). */
  | { kind: "unlockActor" }
  /** "No blood hunt may be called" (Rebirth), played between a successful
   *  diablerie action and its hunt. docs/red-list-design.md §8 */
  | { kind: "noBloodHunt" }
  /**
   * "Unlock this vampire AT THE END OF THE TURN" (Zephyr basic) — the same
   * payoff as `unlockActor` one clock later, so the vampire is still locked
   * for the rest of this turn and cannot act or block again.
   * docs/reading-the-outcome-design.md §4
   */
  | { kind: "unlockActorAtEndOfTurn" }
  /**
   * "Remove the top card of that Methuselah's CRYPT from the game"
   * (Innocent Bystander) — the target of the bleed that just succeeded, not
   * the card's own player.
   *
   * "Cannot be played when the target crypt is EMPTY" [RTR 20000501], which
   * is a gate on the option rather than a no-op at resolution. §3
   */
  | { kind: "removeTopOfTargetCrypt" }
  /** "For the remainder of this turn, YOU may look at all Methuselahs'
   *  hands" (Pulse of the Canaille): open to the acting player alone, unlike
   *  `openOpposingHand`. docs/tzimisce-design.md §8.9 */
  | { kind: "lookAtAllHandsThisTurn" }
  /** "Look at the next N cards in that Methuselah's library" (Scrying of
   *  Secrets), the target of the bleed that just succeeded. With
   *  `discardBleedAction`, "if any of those cards are action cards that can
   *  be used to bleed, that Methuselah discards your choice of one of those
   *  cards": mandatory when one qualifies. docs/tzimisce-design.md §8.9 */
  | { kind: "lookAtTargetLibrary"; count: number; discardBleedAction?: true }
  /**
   * "Your predator burns N pool" (Burnt Offerings superior) — the ACTING seat
   * of the bleed being answered, which the card's own `predatorBleedingYou`
   * gate has already established IS the predator. Read off the action frame
   * rather than re-deriving the ring, so the two cannot disagree.
   * docs/reading-the-outcome-design.md §2
   */
  | { kind: "burnActingSeatPool"; amount: number }
  /** "Reduce the acting minion's stealth to 0. (The acting minion can
   *  still increase their stealth.)" (Night Terrors) — an ordinary
   *  `StealthModified` of minus the current total, because
   *  `currentStealth` is a fold: anything played afterwards still adds on
   *  top, which is exactly what the parenthetical asks for.
   *  docs/blocker-riders-design.md §4 */
  | { kind: "setStealthZero" }
  /** "This vampire gains 1 blood for each vote by which the referendum
   *  passed" (Voter Captivation). `toPool` is the superior half: "move up
   *  to N of those blood to your pool instead", chosen at play time, so
   *  the compiler emits one option per amount. */
  | { kind: "bloodPerVoteMargin"; toPool?: number }
  /** "For each vote by which the referendum passed, distribute 1 blood
   *  among the ready <clan> you control and your pool" (Amici Noctis).
   *  Every recipient is capped at 1, so a distribution is a SUBSET plus a
   *  pool amount (docs/referendum-margin-design.md §4). */
  | {
      kind: "distributePerVoteMargin";
      clan: string;
      poolCap: number;
      /** "…or more than N pool this way if this acting <clan> is titled". */
      poolCapIfTitled: number;
    }
  /** "Add N blood to a <sect> vampire in your uncontrolled region"
   *  (Magnetic Authority); `each` is the superior half. */
  | { kind: "uncontrolledSectBlood"; amount: number; sect: Sect; each?: boolean }
  /**
   * "EACH ready \<filter\> vampire gains N blood from the blood bank"
   * (Blood Feast, Patshiv) — no choice at all, so no announced target
   * (docs/blood-bank-actions-design.md §2).
   *
   * `who.ownOnly` is the field to get right and the easy one to assume:
   * Blood Feast says "each ready Sabbat vampire YOU CONTROL", Patshiv
   * says "each ready unlocked Ravnos" and names no controller, so it
   * feeds the whole table's Ravnos — including a predator's.
   */
  | { kind: "bankBloodSweep"; amount: number; who: BankBloodFilter }
  /**
   * "Move N blood from the blood bank to an \<filter\> vampire, OR move M
   * blood to each of K such vampires" (Esbat) — the player picks the
   * split AND the vampires, both at announcement, the Fifth Tradition:
   * Hospitality precedent (docs/blood-bank-actions-design.md §3).
   *
   * Each split rides in the announced `target` param as its recipients
   * joined by `|`, so the existing one-target rider carries a two-target
   * card without new plumbing.
   */
  | {
      kind: "bankBloodSplit";
      who: BankBloodFilter;
      /** One entry per way the card lets the blood be divided. */
      splits: Array<{ amount: number; targets: number }>;
    }
  /** "Put this card on this vampire" from the after-resolution window —
   *  the action-MODIFIER form of `attachSelf`, cashed in later
   *  (docs/after-resolution-design.md §5). */
  | {
      kind: "afterResolutionAttach";
      /** Tags the attached card carries, for the ability that spends it. */
      tags: string[];
      /** Statics it grants while it sits there (Shadow Cloak). */
      statics?: PermanentStatics;
      /** Record the Methuselah the action was directed at, so a later
       *  clause can require "the same Methuselah" (Shadow Cast). */
      recordTarget?: boolean;
      /** "During your unlock phase, burn this card" (Shadow Cloak). */
      burnInUnlockPhase?: boolean;
      /** "Put this card on THE ACTING MINION" (Vendetta) rather than on
       *  the minion that played it. The player who played it still
       *  controls it (p. 16). docs/brujah-antitribu-design.md §6 */
      onActor?: boolean;
    }
  /** "Search your library for an equipment card and equip this vampire
   *  with it (shuffle afterward)" (Magic of the Smith). Resolved at
   *  ACTION RESOLUTION and never announced (p. 14, p. 48) — the one
   *  documented exception to targets-at-announcement.
   *  docs/library-search-design.md §2 */
  | {
      kind: "searchEquip";
      cardTypes: PlayCostCardType[];
      /** Printed sub-types the find must carry ("a GARGOYLE CREATURE
       *  retainer", Children of Stone; docs/hand-play-design.md §12.5
       *  path 3c). */
      tags?: string[];
      /** "Search your library (shuffle afterward) AND/OR HAND" (Children
       *  of Stone): a card in hand may be found too, and is replaced. */
      alsoHand?: true;
      /** "…but reduce its cost by 1 blood or pool" (Children of Stone
       *  superior): `PlayFromHandFilter.costCut`'s rule, one answer per
       *  resource the card costs. */
      costCut?: { pool: number; blood: number };
      /** "…for an Arcane Library, Elder Library or Fragment of the Book of
       *  Nod" (Bindusara): the find is one of these cards by name. */
      names?: string[];
      /** "Show it to the other players and put it in your hand … and if
       *  the location is a haven, you may put it on this vampire instead"
       *  (Goblinism superior): any find may go to the hand, shown, then
       *  discard down; only a find carrying one of `intoPlayTags` may go
       *  into play instead. */
      toHand?: { intoPlayTags: string[] };
      /** Vast Wealth: "the FIRST equipment you find, working down from
       *  the top" — named by position, so there is nothing to ask. */
      deterministic?: boolean;
    }
  /** "Ⓓ Stun an unlocked vampire" (Mind Numb) — a directed action card
   *  that NAMES a minion without fighting it. The target is chosen at
   *  announcement (p. 25) and rides in the option id.
   *  docs/stun-design.md §6 */
  | { kind: "actionStun" }
  /** "Ⓓ Choose a ready ally or a ready younger vampire. The chosen minion
   *  becomes Red List" (Red List): chosen at announcement, as `actionStun`
   *  is. A minion that is Red List already isn't offered: it can't become
   *  so again. docs/red-list-design.md §8 */
  | { kind: "actionMakeRedList" }
  /** "Equip this vampire with a melee weapon FROM YOUR HAND" and its
   *  siblings — bring a permanent card into play outside its own
   *  equip/employ/recruit action (docs/play-from-hand-design.md). */
  | ({
      kind: "playFromHand";
      /** "Only usable before range is chosen OR WHEN CHOOSING A STRIKE"
       *  (Disguised Weapon superior): no strike itself, so the vampire still
       *  chooses one. docs/laibon-design.md §2, K5 */
      alsoChoosingStrike?: true;
    } & PlayFromHandFilter)
  /** "Burn up to N cards in your hand to get +M strength for each card
   *  burned … Do not replace these cards until after combat" (The Death of My
   *  Conscience): chosen one at a time as the card resolves, before strikes
   *  are chosen, for the rest of the combat. docs/laibon-design.md §2, K5 */
  | { kind: "burnHandForStrength"; max: number; strengthEach: number }
  /** "Move a vampire from your ash heap to your ready region with 1 blood"
   *  (Possession) and its siblings (hand play §12.10.4 build 2): the card
   *  is chosen at announcement (an action) or as played (a master) and
   *  rides in the option id as `aheap` and `acard`; `ashReviveChoices`
   *  lists them and `moveMinionFromAshHeap` moves one. */
  | { kind: "moveFromAshHeap"; revive: AshRevive }
  /** "This round, this vampire gets 1 optional maneuver, only usable to
   *  get to close range" (Angel's Gift). */
  | { kind: "roundCloseManeuver" }
  /** "Burn an animal retainer employed by this vampire to put this card
   *  on this vampire" (Pack Alpha superior) — the first cost paid in a
   *  card already in play. The victim rides in the option id. */
  | { kind: "burnAttachedToAttach"; tags: string[]; strength?: number }
  /** "Strike: put this card on the opposing minion with N counters"
   *  (Touch of Oblivion) — the played card becomes an entry on the victim,
   *  paying its counters for whatever the sink intercepts. */
  | {
      kind: "strikeAttachToVictim";
      counters?: number;
      counterSink?: PermanentCounterSink;
      /** "Strike: hand strike at +N damage AND put this card on the
       *  opposing minion" (Sculpt the Flesh superior) — the attach is a
       *  rider on an ordinary hand strike, not a strike of its own. */
      handBonus?: number;
      /** "Strike: 1 DAMAGE and put this card on the opposing minion"
       *  (Bonecraft, Fleshcraft): close range, and no hand strike. The card
       *  goes on even if the damage is prevented, but not if the strike is
       *  dodged [LSJ 19990106-2]. docs/tzimisce-design.md §8.6 */
      damage?: number;
      /** "…gets -1 strength (after the current strike resolution step)"
       *  (Bonecraft): the statics' strength starts then. */
      strengthAfterStep?: true;
      statics?: PermanentStatics;
      /** "During their unlock phase, the attached minion burns 1 blood or
       *  life" — blood for a vampire, life for an ally (p. 22). */
      bearerUnlockBurn?: number;
    }
  /** "Put this card in play and move up to N blood from the opposing
   *  vampire to this card. After combat ends, move all the blood from
   *  this card to the opposing vampire and burn this card" (Morbidity).
   *  The store is `PermanentInPlay.counters` — the Wasserschloss Anif
   *  precedent, blood in and blood out. docs/combat-attachments-design.md §6 */
  | { kind: "combatBloodStore"; max: number }
  /** "Strike: send the opposing vampire to torpor or burn the opposing
   *  ally" (Touch of Oblivion superior). Close range only [LSJ 20000110].
   *  `vampireOnly`: "Strike: send the opposing VAMPIRE to torpor" with no
   *  ally clause (Coma) — not offered against an ally, which it could not
   *  touch. `skipNextUnlock`: "…and the opposing vampire does not unlock as
   *  normal during their next unlock phase" (Coma superior), the one-shot
   *  `MinionState.skipNextUnlock`. docs/malkavian-design.md §10 */
  | {
      kind: "strikeIncapacitate";
      vampireOnly?: boolean;
      /** "Strike: burn the opposing ALLY" (Entombment). Not offered against
       *  a vampire. docs/lasombra-design.md §8.5 */
      allyOnly?: boolean;
      skipNextUnlock?: boolean;
    }
  /** "Strike, ranged: steal N blood" (Theft of Vitae). */
  | {
      kind: "strikeStealBlood";
      amount: number;
      /** "…and steal 1 master: Discipline card from the opposing vampire (put
       *  it on this striking vampire)" (Absorb the Mind). Still a strike
       *  against a minion with no such card, or no blood [RTR 20010711].
       *  docs/lasombra-design.md §8.7 */
      stealMaster?: true;
      riders?: { maneuver?: number; press?: number };
    }
  /** "Strike: burn the opposing non-wraith ally or a non-wraith retainer on
   *  the opposing minion" (Autonomic Mastery): one option for each.
   *  docs/lasombra-design.md §8.7 */
  | { kind: "strikeBurnAllyOrRetainer"; notTag: string }
  /** "Put this card in play. Move N blood or life from the opposing minion to
   *  this card even at long range each round this combat during normal strike
   *  resolution. After combat ends, move half the blood rounded up from this
   *  card to this vampire and burn this card" (Darkness Within).
   *  docs/lasombra-design.md §8.7 */
  | { kind: "combatBloodDrain"; amount: number }
  /**
   * "Choose a weapon possessed by the opposing minion. Strike: ranged; X
   * damage, where X is the amount of damage the chosen weapon would inflict
   * AS A STRIKE" (Machine Blitz) — `weaponProfile.damage`, which is defined
   * as exactly that and cites the same ruling [RTR 19980623].
   *
   * Three things this is NOT, all from rulings:
   * - **Not read at resolution.** "The current damage amount is set when
   *   Machine Blitz is ANNOUNCED" [LSJ 19970224] — unlike
   *   `strikeWeaponCost`, whose X is a printed cost that cannot change.
   * - **Not a use of the weapon.** "No restriction nor side-effect applies:
   *   Bomb is not burned, Sawed-Off Shotgun can be used multiple times"
   *   [LSJ 20010806-1]. So it never goes through the weapon-strike path.
   * - **Not aggravated**, whatever the weapon is.
   * docs/thaumaturgy-strikes-design.md §3
   */
  | { kind: "strikeWeaponDamage"; plus?: number }
  /** "THIS ROUND, this vampire can strike, ranged: steal N blood or life"
   *  (Hunger of Marduk) — a GRANTED strike offered later in the round,
   *  not one taken now. docs/last-combat-design.md §3 */
  /** `eachRound` is "ONCE EACH ROUND this combat, this vampire can strike…"
   *  (Kraken's Kiss superior). docs/tzimisce-design.md §8.10 */
  | { kind: "grantStealBloodStrike"; amount: number; eachRound?: true }
  /** "During the press step each round, draw one card. Discard down to your
   *  hand size afterward" (Improvised Tactics [aus]), for the rest of the
   *  combat. Not when combat ends before the step [LSJ 20010312].
   *  docs/anarchs-design.md §8.6 */
  | { kind: "pressStepDraw" }
  /** "At long range, each round, this minion may strike for NR damage each
   *  strike" (Improvised Tactics [pot]), for the rest of the combat. The
   *  strike requires the Discipline the card was played with
   *  [LSJ 20030611]. docs/anarchs-design.md §8.6 */
  | { kind: "longRangeStrike"; damage: number }
  /** "Once each round, this vampire may burn N blood to get one maneuver"
   *  (Improvised Tactics [pro]), for the rest of the combat. The blood isn't
   *  a card cost [ANK 20210226]. docs/anarchs-design.md §8.6
   *  `thisRound`: "once THIS round" (Quick Meld [PRO]), so it ends with the
   *  round. It goes with the card's own `maneuver`, in that step. */
  | { kind: "maneuverForBlood"; blood: number; thisRound?: true }
  /** "Burn N blood to cancel the opposing minion's STRIKE CARD as it is
   *  played, and its cost is not paid (the minion chooses a strike
   *  again)" (Anticipation superior) — the Vozhd of Gravesend's clause
   *  from a card in hand. docs/last-combat-design.md §4 */
  | { kind: "cancelStrikeCard"; bloodCost: number }
  /** "This vampire gains blood equal to the amount of blood lost by the
   *  opposing vampire to damage this round" (Taste of Vitae) — blood
   *  LOST, which is not damage taken. §2 */
  | { kind: "gainOpposingBloodLost" }
  /** "Ⓓ Steal 1 blood or life from a minion controlled by your prey"
   *  (Tier of Souls) — an ACTION, not a strike: the target is named for
   *  directedness (p. 25) and no combat follows (the Mind Numb shape).
   *  docs/action-attachments-design.md §8.3 */
  | { kind: "actionStealBlood"; amount: number; from: "prey" | "any" }
  /**
   * "Ⓓ Steal <a thing> controlled by <somebody else>" — the whole
   * take-it-from-them family (docs/taking-actions-design.md §2).
   *
   * `what` picks the ZONE, and the two are not interchangeable: a
   * retainer is a `PermanentInPlay` attached to a minion and moves with
   * `moveAttachment`; an ally is a `MinionState` and moves with
   * `changeMinionControl`. A spec vocabulary that treated them as one
   * primitive would be wrong about where the card lives (§4).
   */
  | {
      kind: "actionSteal";
      what: "retainer" | "ally" | "torporVampire";
      /** "…controlled by another VAMPIRE" (Far Mastery inferior) is a
       *  weaker restriction than "…another METHUSELAH" (its superior):
       *  the first allows taking from your own other vampire. */
      from: "otherVampire" | "otherMethuselah";
      /** "…and this acting vampire can burn N blood to move the stolen
       *  vampire to your ready region" (Graverobbing superior) — optional
       *  and priced, so it is one option per choice at announcement. */
      thenReady?: { bloodCost: number };
      /** Borrowed rather than kept: "until the end of your turn". */
      untilEndOfTurn?: boolean;
    }
  /**
   * "Put this card on <an opponent's vampire>" from an ACTION, where the
   * card then works against its bearer rather than for them (Puppet
   * Master, Slaughtering the Herd). The action-side sibling of
   * `attachInCombat`'s `to: "opposing"`.
   */
  | {
      kind: "attachToOpponent";
      /** Whose vampire may be chosen. */
      whose: "younger" | "predator";
      /** "…and lock them"; "The attached vampire does not unlock as
       *  normal" (Puppet Master). */
      lockBearer?: boolean;
      preventsUnlock?: boolean;
      /** "Each time the attached vampire announces an action, they move N
       *  blood from themselves to this acting vampire" (Slaughtering the
       *  Herd) — the blood MOVES, so the actor gains what the bearer
       *  burns (§6). */
      siphonOnAnnounce?: number;
      /** "Burn this card after THIS ACTING VAMPIRE leaves the ready
       *  region" — keyed on the player's vampire, not the bearer, which
       *  is why the entry records `linkedMinion`. */
      burnWhenActorLeavesReady?: boolean;
      /** "During your next minion phase, burn this card to unlock the
       *  attached vampire and take control of them until the end of your
       *  turn" (Puppet Master). */
      cashIn?: { unlockBearer: boolean; borrowUntilEndOfTurn: boolean };
    }
  /** "If the bleed is successful, you can lock a minion controlled by the
   *  target Methuselah" (Break the Bonds `[obf]`). */
  | { kind: "lockTargetMinionOnBleed" }
  /** "If the bleed is successful (for 1 or more), the target Methuselah
   *  discards N cards OF THEIR CHOICE" (Shroud of Decay) — a repeated
   *  ChoiceFrame addressed to the TARGET, not the actor.
   *  docs/ash-heap-design.md §6 */
  | { kind: "targetDiscardsOnBleed"; count: number }
  /** "Ⓓ Look at your prey's hand and discard one card of your choice from
   *  it" (Revelations basic).
   *
   *  **The first card in the pool that reveals hidden information.** The
   *  option list IS the look (the library-search shape): the prey's hand
   *  appears only inside a ChoiceFrame addressed to the ACTOR, and the
   *  event log records only what was discarded, never what was seen — so
   *  nothing leaks to the table and a replay reproduces the game. What is
   *  not expressible is that the actor now KNOWS the cards they did not
   *  take, which is the phase-6 "who has looked at this card" gap, a
   *  property of PlayerView rather than of this card.
   *  docs/last-buildable-design.md §2 */
  | { kind: "peekAndDiscard"; whose: "prey"; count: number }
  /** "If this vampire is \<clan\> and the bleed is successful, they can
   *  burn N blood during your next discard phase to unlock" (Fiendish
   *  Tongue). The permission outlives its own card — the action card is
   *  burnt at resolution (p. 27) — so it is recorded on the MINION and the
   *  option is a built-in. docs/last-buildable-design.md §1 */
  | { kind: "discardPhaseUnlockOnBleed"; clan: string; bloodCost: number }
  /**
   * "Ⓓ Remove N cards in your prey's ash heap from the game to burn M of
   * their pool" (Shroud of Decay superior); "Remove an ally in any
   * Methuselah's ash heap from the game to <payoff>" (Psychophagia).
   *
   * **An action that targets an ash heap is UNDIRECTED** (rulebook
   * glossary) — which runs against every targeting instinct this engine
   * has built up, so it is stated here as well as in the doc (§5). With
   * `burnPool` it also targets the ash heap's Methuselah, and is directed
   * at them.
   */
  | {
      kind: "actionRemoveFromAshHeap";
      /** Whose ash heap, and how many cards. */
      whose: "prey" | "any";
      count: number;
      /** Only cards of these printed types count (Psychophagia: allies).
       *  Answered by `CardHandler.costTypes`. */
      cardTypes?: PlayCostCardType[];
      /** "…to burn M of their pool". */
      burnPool?: number;
      /** "…to gain N blood", optionally "or gain N-1 blood and unlock" —
       *  one option per payoff, chosen at announcement. */
      gainBlood?: number;
      unlockInstead?: { blood: number };
      /** "…to gain 2 blood OR to add 2 life to a zombie ally you control"
       *  (Putrescent Sustenance). A third payoff alongside `gainBlood`,
       *  enumerated once per eligible recipient so the choice of ally is
       *  made at announcement like every other target (p. 25). Capped at
       *  the ally's printed starting life, which is what `capacityOf`
       *  returns for an ally. docs/ledger-closeout.md §4 */
      addAllyLife?: { amount: number; tag: string };
    }
  /** "During your minion phase, this vampire can lock this card to
   *  unlock" (Rutor's Hand) — an ability of the attached card. */
  | { kind: "lockCardToUnlockBearer" }
  /** "Additional strike(s)" (p. 32). `limited` consumes the one granting
   *  source per round; `perBloodX` enumerates X (Lightning Reflexes sup:
   *  burn X for X strikes). */
  | {
      kind: "additionalStrike";
      count: number;
      limited: boolean;
      perBloodX?: boolean;
      /** "1 additional ranged strike: BURN WEAPON" (Voracious Vermin
       *  superior) — the extra strike is SPECIFIED, not free. Without
       *  this the sub-round would offer only a hand strike, because
       *  nothing else grants a burn-weapon strike, and the card's whole
       *  superior mode would be inert. docs/cheap-tail-design.md §4 */
      burnEquipment?: boolean;
      /** "1 additional strike: DODGE" (Wind Dance superior) — the extra
       *  sub-round's strike is FORCED, not merely offered. Unlike
       *  `burnEquipment`, which adds an option nothing else would grant,
       *  this one takes every other option away: the card does not say
       *  "can strike: dodge", it says the additional strike IS a dodge.
       *  docs/ledger-closeout.md §3 */
      forcedDodge?: boolean;
    }
  /** "This combat, the opposing minion cannot maneuver TO CLOSE RANGE,
   *  press TO CONTINUE combat or use equipment" (Terror Frenzy) — set on
   *  the opposing side, before range. A direction bars that direction
   *  only; `true` bars the move outright. Terror Frenzy was built with
   *  `true` for both until 0.11.84, which barred the moves the card leaves
   *  open (docs/commons-design.md §2). */
  | {
      kind: "restrictOpponent";
      maneuver?: boolean | "toClose" | "toLong";
      press?: boolean | "toContinue" | "toEnd";
      equipment?: boolean;
      /** "Opposing minion cannot play any STRIKE CARDS for the duration of
       *  this combat" (Thoughts Betrayed superior).
       *  docs/sabbat-clans-design.md §8 */
      strikeCards?: boolean;
    }
  /** "Damage from this vampire's hand strikes is aggravated this round"
   *  (Claws of the Dead, Wolf Claws) — before strikes. */
  /**
   * "FLIP A COIN. If it is heads, this action is unblockable. If it is tails,
   * this vampire takes 1 unpreventable environmental damage" (Walk through
   * Arcadia) — the pool's first coin flip, and it goes through the seeded RNG
   * like every other random choice (architecture principle 2), so a replay of
   * the same command log lands the same way.
   * docs/avoiding-the-block-design.md §3
   */
  | { kind: "coinFlipUnblockable"; tailsDamage: number }
  /** "Damage from this vampire's hand strikes is aggravated this round"
   *  (Claws of the Dead). Playable before strikes are chosen, and after, up
   *  to their resolution [RTR 19960112]. `bloodCost` is "BURN 1 BLOOD to …"
   *  (Chiropteran Marauder): an effect, never reduced [ANK 20210226].
   *  docs/tzimisce-design.md §8.5 */
  | { kind: "handStrikesAggravated"; bloodCost?: number }
  /** "Only usable by the acting vampire after the opposing minion has chosen
   *  his or her strike. Cancel this acting vampire's strike and choose a new
   *  one" (Primal Instincts superior). docs/tzimisce-design.md §8.10 */
  | { kind: "cancelOwnStrike" }
  /** "During each strike resolution this round, the opposing minion takes
   *  environmental damage equal to the amount of damage they successfully
   *  inflict on this vampire" (Blood of Acid). Played before strikes are
   *  chosen. docs/tzimisce-design.md §8.10 */
  | { kind: "returnStrikeDamage"; aggravated?: true }
  /**
   * "This vampire's strikes may not be dodged this round" (Sanguinary Wind).
   * `window` is DATA because the card's two modes differ ONLY in when it may
   * be played — before strikes are chosen, or after — which is a timing
   * question the effect cannot answer for itself.
   * docs/round-sequencing-design.md §3
   */
  | { kind: "strikesUndodgeableRound"; window: "beforeRange" | "beforeStrikes" | "chooseStrike" }
  /** "Only usable before range is determined. This vampire gets first strike
   *  this round" (Shadow Feint): every strike it makes this round, the
   *  additional ones too. docs/sabbat-clans-design.md §8 */
  | { kind: "firstStrikeThisRound" }
  /** "Instead, the opposing minion chooses his or her strike first" (Rapid
   *  Thought superior) — offered only to the side that WOULD choose first. §2 */
  | { kind: "swapStrikeOrder" }
  /** "…and if another round of combat starts, you get +N hand size for the
   *  remainder of combat" (Relentless Pursuit superior). §4 */
  | { kind: "handSizeOnNextRound"; amount: number }
  | { kind: "setStrength"; value: number }
  /** "Gets +N strength this combat" — additive, before range (Form of
   *  the Wolf). */
  | { kind: "addStrength"; amount: number }
  /**
   * "The OPPOSING minion gets -1 strength this round / for the remainder of
   * combat" (Song of Serenity) — the missing quadrant of a 2×2 the pool had
   * three corners of: `addStrength` is self/combat, `combatCredits.strength`
   * is self/round, and nothing moved the OPPONENT's strength.
   *
   * `scope` rather than two primitives, because this one card prints both and
   * the only difference is which field the round boundary clears.
   * docs/strength-before-range-design.md §2
   */
  | { kind: "opposingStrength"; amount: number; scope: "round" | "combat" }
  /** "This combat, YOU get +1 hand size" (Rage of Apedemak) — the card's
   *  player, not their vampire. Held on the combat frame, so the bonus
   *  lifts itself however the combat ended and p. 7's discard-down runs
   *  at the pop. docs/temporary-hand-size-design.md */
  | { kind: "handSizeBonus"; amount: number }
  /** "The opposing minion's controller plays with an open hand for the
   *  remainder of combat" (Aura Reading) — held on the combat frame.
   *  docs/tremere-antitribu-design.md §8 */
  | { kind: "openOpposingHand" }
  /** `onlyToLong` is the mirror of `onlyToClose` — "Maneuver, only usable
   *  to go to LONG range" (High Ground, Backstep). Same reasoning: worth
   *  nothing once the range is already long.
   *  docs/one-each-round-design.md §3 */
  | { kind: "maneuver"; onlyToClose?: boolean; onlyToLong?: boolean }
  /** "Cancel a COMBAT CARD played by the opposing minion as it is played,
   *  and its cost is not paid" (Death Seeker) — `cancelStrikeCard` with
   *  the strike condition dropped, so it reaches any combat card the foe
   *  plays. `CardPlayFrame.isCombat` is already denormalized for exactly
   *  this family, so no card reads another card's spec.
   *  docs/one-each-round-design.md §2 */
  | {
      kind: "cancelCombatCard";
      /** "BURN 1 BLOOD to cancel …" (Disengage, Groundfighting) — a
       *  play-time gate, not just a payment: *"the card cannot be played
       *  if the minion cannot afford to burn the blood"*, and the burn is
       *  NOT reduced by cost reducers, because it is an effect rather
       *  than the card's cost [ANK 20210226].
       *  docs/cancel-in-combat-design.md §2 */
      bloodCost?: number;
      /** "…cancel A GRAPPLE CARD as it is played" (Disengage) — matched
       *  against `CardPlayFrame.keywords`, which is denormalized at push
       *  precisely so no card reads another card's spec. */
      keywords?: string[];
      /** "…cancel a combat card that would RESTRICT THIS ANARCH'S CHOICE
       *  OF STRIKES this round" (Groundfighting) — matched against
       *  `CardPlayFrame.restrictsStrikeChoice`, which the compiler
       *  answers centrally. The rulings draw the line tightly: it reaches
       *  "cannot use equipment" and "hand strikes only", and NOT range,
       *  maneuvers, dodges, additional strikes, equipment destruction or
       *  Discipline restrictions [LSJ 20050221].
       *  docs/cancel-in-combat-design.md §3 */
      restrictsStrikeChoice?: boolean;
      /** Death Seeker and Disengage print "(no cost is paid for that
       *  card)"; Groundfighting does not, and the general rule is that a
       *  cancelled non-action card's cost IS still paid
       *  [RBK cancel-a-card] [ANK 20260216]. The refund is therefore the
       *  card's own clause, not the cancel's — but the existing callers
       *  all refund, so the flag names the exception.
       *  docs/cancel-in-combat-design.md §2 */
      costIsStillPaid?: boolean;
    }
  /** "[REFLEX] Cancel a frenzy card played on this vampire as it is played"
   *  (the Devil-Channels, Invoking the Beast, Predator's Mastery, Unseen
   *  Hibernation). A mode of its own, on a card of any type, in or out of
   *  combat: `addFrenzyReflex` compiles it, and `frenzyPlayedOn` says whom the
   *  frenzy was played on. The canceled card's cost is still paid
   *  [RBK cancel-a-card] [ANK 20260216]. docs/laibon-design.md §2, K3 */
  | { kind: "cancelFrenzyOnSelf" }
  /** "If the OPPOSING minion's strike successfully inflicts any damage on
   *  this minion this round, the opposing minion gets an optional press"
   *  (Backstep) — a rider installed on the round, paid out at infliction.
   *  Needs no round bookkeeping of its own: press credits are per-round
   *  already, so *"the optional press can only be used during the current
   *  round"* [TOM 19960521] falls out.
   *  docs/cancel-in-combat-design.md §4 */
  | { kind: "pressToStrikerIfDamaged" }
  /** "YOU GAIN THE EDGE" (Esteem) — the Edge is a single shared token
   *  (p. 28), so taking it is always taking it FROM whoever held it, and
   *  `EdgeTaken` already says so. docs/the-edge-design.md §2 */
  | { kind: "takeEdge" }
  /** "BURN THE EDGE to get +1 bleed that does not count against the
   *  limit. You cannot gain the Edge this action; if you would get the
   *  Edge, it is burned instead" (Leverage). One primitive, because the
   *  three clauses are one bargain: the bleed bonus is bought with the
   *  Edge, and the rider exists so the successful bleed cannot hand it
   *  straight back (p. 21 gives the Edge to a bleeder of 1+).
   *  docs/the-edge-design.md §3 */
  | { kind: "burnEdgeForBleed"; amount: number }
  /** "Only usable if your prey controls the Edge OR THE EDGE IS
   *  UNCONTROLLED. Your prey MAY TAKE THE EDGE if it is uncontrolled"
   *  (Instability) — a master whose gate is where the Edge sits and whose
   *  first effect is an offer to somebody else.
   *  docs/the-edge-design.md §4 */
  | { kind: "preyMayTakeEdge" }
  /** "Successful referendum means THE CHOSEN METHUSELAH GETS THE EDGE"
   *  (Regaining the Upper Hand) — the referendum outcome that moves the
   *  token. docs/the-edge-design.md §5 */
  | { kind: "refGiveEdge" }
  /** "Play before range is determined to SET THE RANGE for the round to
   *  long" (High Ground's flight clause). Setting is not maneuvering:
   *  *"once the range is set, no other effect can be used to reset the
   *  range that round"* and the Determine Range step is skipped
   *  [RTR 19970630] [ANK 20180720]: `setCombatRange` marks the round
   *  (`rangeSetThisRound`), and `settleCombat` skips the step after Before
   *  Range; the mode is refused once the mark is set [PIB 20120214]
   *  (hand play §14.17.5, 0.13.55). `requiresFlightAdvantage` is "if THIS minion has flight and the
   *  opposing minion does not". docs/one-each-round-design.md §3 */
  | { kind: "setRangeLong"; requiresFlightAdvantage?: boolean }
  /** `continueOnly` is "only usable to CONTINUE combat" (Dead-End Alley,
   *  Righteous Blade); `endOnly` is its mirror, "only usable to END
   *  combat" (Open Grate, Disengage) — which can only ever cancel a
   *  standing press (p. 32), so it is offered nowhere else. */
  | { kind: "press"; continueOnly: boolean; endOnly?: boolean }
  /** "Only usable if combat would end. Instead, start a new round"
   *  (Hunting the Quarry superior, Telepathic Tracking superior).
   *  docs/round-end-design.md §1 */
  | { kind: "startNewRound"; bloodCost?: number }
  /** "Only usable if both combatants are still ready and combat is about
   *  to end. Queue a combat with the opposing minion. (Not usable if there
   *  is already a combat queued.)" (Psyche! superior). The same End of
   *  Round window as `startNewRound`. docs/keepers-of-tradition-design.md §1 */
  | { kind: "queueRematch" }
  /** "For the remainder of the combat, each time you replace a card …,
   *  draw an additional card and discard down to your hand size" (Infernal
   *  Pursuit superior). Playable in the determine range, before strikes,
   *  and press steps. `ownReplacement`: "(including when you draw to
   *  replace this card)", so this mode's own replacement is drawn once the
   *  card has resolved. docs/brujah-camarilla-design.md §14.4 */
  | { kind: "extraOnReplace"; ownReplacement?: true }
  /** "Lock this vampire. This vampire enters combat with the acting minion.
   *  The first round of this new combat, the acting minion cannot strike"
   *  (Fast Reaction); `press` optional presses at superior. Played in the
   *  `afterBlockCombat` window. `against: "blocker"`: "…with the BLOCKING
   *  minion", played by the acting side (Hidden Lurker). */
  | { kind: "reactAfterBlockCombat"; press: number; against?: "blocker" }
  /** "Strikes that are not hand strikes cannot be used this round (by
   *  EITHER combatant)" (Immortal Grapple). §2 */
  | { kind: "handStrikesOnly"; skipNextRange?: boolean }
  /**
   * An AIM card (Target Vitals, Head, Hand, Leg): played as this minion
   * chooses a strike, with a payload that waits for that strike to
   * SUCCESSFULLY INFLICT DAMAGE on the opposing minion.
   *
   * `strikeDamage` is the exception and the only thing applied at once:
   * "the strike does +2 damage" (Target Head) is part of what the strike
   * deals and prevention eats it, where `damage` — "if any damage is
   * successfully inflicted, they take +N from this strike" — rides damage
   * that already got through. docs/aim-design.md
   */
  | {
      kind: "aimRider";
      /** Added to the strike's own damage, before prevention. */
      strikeDamage?: number;
      /** Added to damage that landed ("they take +N from this strike"). */
      damage?: number;
      barPress?: boolean;
      barAdditionalStrikes?: boolean;
      setRangeNextRound?: boolean;
      strengthPenalty?: number;
      destroyWeapon?: boolean;
      /** Discipline abbreviations that a maneuver or press must require. */
      moveDisciplines?: string[];
    }
  /** "Once this round, this vampire can burn N blood to get 1 additional
   *  maneuver, only usable to get to close range" (Dance with the Devil
   *  superior) — a credit, where `maneuver` performs one. §4 */
  | { kind: "grantCloseManeuver"; bloodCost?: number }
  /** "Prevent N damage". `nonAggravated` is the printed clause "prevent N
   *  NON-AGGRAVATED damage" (Soak, Wall of Filth basic) — a gate on the
   *  OPTION, like `PendingDamage.noPreventBy`: a card that provably
   *  cannot touch this damage is never offered against it.
   *  docs/combat-attachments-design.md §3 */
  | {
      kind: "prevent";
      base: number;
      perBloodX: boolean;
      nonAggravated?: boolean;
      /** "…and if any of the damage was from the opposing minion's melee
       *  weapon, that weapon is destroyed" (Armor of Vitality superior).
       *  docs/keepers-of-tradition-design.md §1 */
      destroyMeleeWeapon?: boolean;
    }
  /**
   * "This vampire treats aggravated damage as normal damage for the
   * remainder of this round" (Skin of Night, Jua Vema).
   *
   * NOT the same thing as prevention, and deliberately NOT a rewrite of
   * `PendingDamage.aggravated`: a ruling on Resilience says its
   * non-aggravated prevention still cannot touch damage the victim is
   * treating as normal [LSJ 20040812-2]. The item stays aggravated, and
   * only `applyResolvedDamage` — where "aggravated" means "cannot be
   * mended" (p. 34) — asks the question.
   * docs/armour-design.md §3
   */
  | { kind: "treatAggravatedAsNormal" }
  /** "This vampire treats all aggravated damage from the opposing minion's
   *  STRIKE as normal damage" (Adaptability basic) — the same idea as
   *  `treatAggravatedAsNormal` at one strike's scope instead of the round's,
   *  so it is marked on the damage ITEMS.
   *  docs/aggravated-damage-design.md §3 */
  | { kind: "treatOpposingStrikeAsNormal" }
  /** "Prevent all AGGRAVATED damage from the opposing minion's strike"
   *  (Adaptability superior) — `preventAll` narrowed to the aggravated
   *  items, so normal damage from the same strike still lands. */
  | { kind: "preventAllAggravated" }
  /** "For the remainder of this COMBAT, this vampire's hand damage is
   *  aggravated" (Bone Spur superior) — the combat-long sibling of
   *  `handStrikesAggravated`, which is a round. §2 */
  | {
      kind: "handStrikesAggravatedCombat";
      /** "Play BEFORE RANGE IS DETERMINED" (Devil-Channel: Hands), where Bone
       *  Spur is played before strikes. */
      when?: "beforeRange";
    }
  /** "Put this card on this vampire / on the opposing vampire" from a
   *  combat card that is NOT a strike (Wall of Filth, Disarm). The window
   *  is DATA rather than a fixed case in `combatWindowFor`, because one
   *  mechanic is printed with two different timings (§2). */
  | {
      kind: "attachInCombat";
      /** `anyInCombat` is "put this card on A NOSFERATU IN COMBAT" — either
       *  combatant, whoever controls them, which is what lets a seat not in
       *  the fight play it at all. `gunOnSelf` lands on a GUN this minion
       *  carries rather than on the minion (Magazine).
       *  docs/before-range-attachments-design.md §2, §4 */
      to: "self" | "opposing" | "anyInCombat" | "gunOnSelf";
      when: "beforeRange" | "endOfRound";
      statics?: PermanentStatics;
      tags?: string[];
      /** "…on a NOSFERATU in combat" — the target's clan, not the
       *  player's, so it is not `requiresClan`. */
      targetClan?: string;
      /** "…and send them to torpor" (Disarm). */
      torporTarget?: boolean;
      /** "Put this card on the opposing vampire; THIS MINION INFLICTS 1
       *  DAMAGE ON THEM" (Pulled Fangs) — after the card is on them. Not a
       *  strike, and the end of a round has no damage-resolution step, so
       *  no prevention window (owner, 2026-12-13).
       *  docs/brujah-antitribu-design.md §9.3 */
      damageTarget?: number;
      /** "This vampire can burn this card to prevent N damage"
       *  (Wall of Filth) — an ability of the attached card. */
      burnToPrevent?: { amount: number; nonAggravated?: boolean };
      /** "Put this card AND 1 BLOOD on this Assamite" (Focus the Blood) —
       *  the bearer's own blood moves onto the entry as counters, the
       *  Wasserschloss Anif precedent. docs/before-range-attachments-design.md §3 */
      bloodOnCard?: number;
      /** "…burn this card to reduce the cost of a combat card they play by
       *  N blood" — a one-shot `playCostMod` the BEARER spends, offered as
       *  an ability of the attached entry. */
      burnToDiscountCombatCard?: number;
      /** "…and put an AMMO CARD FROM YOUR HAND on this card" (Magazine).
       *  An ammo card is one whose handler answers `ammoLoad`, so the
       *  filter cannot drift from what the ammo cards actually are. */
      storeAmmoFromHand?: boolean;
    }
  /**
   * "Ammo. Only usable before resolution of a gun's strike … for the
   * remainder of this combat" — a card loaded into one gun
   * (docs/ammo-design.md).
   *
   * The gun is named in the option id, because the bearer may carry two
   * and the choice is the player's. Every field below matches a field on
   * `AmmoLoad`, which is what this compiles into; the rules that are the
   * SAME on all five cards — one ammo per gun per combat, your own gun
   * only ([LSJ 20020425]), only on a gun whose strike is declared — live
   * in the enumerator rather than here, so no card can forget one.
   */
  | {
      kind: "loadAmmo";
      /** Flat bonus in the base damage's own properties [TOM 19960225]. */
      damage?: number;
      /** Scattershot's "+2 at close range and -2 at long range". */
      damageByRange?: { close: number; long: number };
      /** Dragon's Breath's separate aggravated packet [LSJ 20030419-2]. */
      aggravatedDamage?: number;
      burnGunAfterStrike?: boolean;
      additionalStrikeSelf?: boolean;
      /**
       * Glaser Rounds: "not usable the first time the gun is used in a
       * given combat" — [RTR 19941109] reads that as "wait until the
       * second time", so this is 2 and the enumerator compares it against
       * `cf.gunUses`, which counts the strike being asked about.
       */
      minGunUses?: number;
    }
  /** "Prevent ALL damage from the opposing minion's strike", played by the
   *  minion taking it (Touch of Valeren's inferior combat mode). */
  | { kind: "preventAll" }
  /** Grant a press credit: per-round by default, or the whole combat
   *  (Form of the Wolf's "1 optional press this combat"). */
  | { kind: "grantPress"; combat?: boolean }
  /** "This round, this vampire gets +1 strength and 1 optional maneuver,
   *  and can prevent 1 damage" (Obedient Flesh) — one combat card handing
   *  its player several credits to spend later in the round. Lives in the
   *  before-range window, since that is where such cards are played, and
   *  grants CREDITS rather than performing the actions, so it does not
   *  need to span three windows. */
  | {
      kind: "combatCredits";
      /** Round-scoped, unlike `addStrength`, which lasts the combat. */
      strength?: number;
      maneuver?: number;
      press?: number;
      prevent?: number;
      /**
       * "This vampire gets an ADDITIONAL STRIKE (limited) with +1 strength
       * during this round" (Shadow of the Wolf) — the extra strike as a
       * round credit, granted BEFORE RANGE.
       *
       * The standalone `additionalStrike` primitive lives in the
       * choose-strike window, so a card that grants one before range cannot
       * use it: `windowFor` would put the whole mode in the wrong window.
       * docs/strength-before-range-design.md §3
       */
      additionalStrike?: { count: number; limited: boolean };
    }
  /** "This combat, this vampire can prevent N damage EACH ROUND" (Bear's
   *  Skin superior, Tranquility Shield) — a rate that refreshes, unlike
   *  `combatCredits.prevent` (this round only) and the `preventCredits`
   *  pool (combat-long, spend once).
   *  docs/round-recurring-combat-design.md §2 */
  | { kind: "preventEachRound"; amount: number }
  /** "This combat, <the opposing minion | both combatants> take N damage
   *  each round" (Carrion Crows, Weather Control) — the combat-card form
   *  of the retainer static `combatRoundDamage`. §3 */
  | {
      kind: "roundDamage";
      amount: number;
      targets: "opposing" | "both";
      /** "1R" — applies at any range, like a ranged strike (p. 30). */
      ranged: boolean;
      /** `pressStep`: "…takes 1 unpreventable damage DURING THE PRESS
       *  STEP each round" (Drawing Out the Beast superior). */
      when: "beforeRange" | "strikeResolution" | "pressStep";
      /** "…and each retainer on them" (Weather Control). */
      retainers?: boolean;
      unpreventable?: boolean;
      /** "…increased by 1 in each subsequent round" (Weather Control
       *  superior). */
      escalate?: boolean;
      /** "…in the FIRST ROUND of combat" (Thoughts Betrayed, playable in that
       *  round alone): the round it's played in, and no other. */
      thisRoundOnly?: true;
    }
  /** "This combat, if a damage is successfully inflicted on this vampire
   *  in a given round, any additional damage in the same round is
   *  automatically prevented" (Flesh of Marble). `aggravated` is the
   *  superior's "…aggravated damage is prevented this way as well". §5 */
  | { kind: "autoPreventAfterFirst"; aggravated: boolean }
  /** "This combat, frenzy cards cannot be used on this vampire; cancel
   *  the effects of frenzy cards already used on them this combat"
   *  (Tranquility Shield) — closes the deferral in docs/frenzy-design.md.
   *  docs/round-recurring-combat-design.md §6 */
  | { kind: "frenzyShield" }
  // Referendum effects (docs/politics-design.md §3): what a passed
  // referendum does; terms enumeration derives from the same primitive.
  | { kind: "refBurnPerMinion"; lockedOnly: boolean }
  | {
      kind: "refAllocateBurn";
      points: number | "numSeats";
      minTargets: number;
      excludeSelf?: boolean;
      /** "CHOOSE a Methuselah and allocate 5 points among two or more
       *  OTHER Methuselahs … the chosen Methuselah gains N pool"
       *  (Camarilla's Iron Fist). "Other" is measured from the CHOSEN
       *  seat, not the caller — the sentence names the chosen one as the
       *  beneficiary. docs/referendum-terms-design.md §2 */
      beneficiary?: { gainPool: number };
    }
  /** "Each ready \<sect\> gains N blood and each Methuselah controlling
   *  a \<sect\> gains M pool" (Anarch Salon) — a payout with NO terms.
   *  The two halves count different things: vampires, then Methuselahs.
   *  docs/referendum-terms-design.md §3 */
  | { kind: "refSectPayout"; sect: Sect; blood: number; poolPerController: number }
  /** "Choose a CLAN. Each Methuselah gains N pool for each vampire of the
   *  chosen clan they control" (Consanguineous Boon). The terms range
   *  over every clan in the POOL, not every clan in play (p. 49). §1 */
  | { kind: "refClanBoon"; poolPerVampire: number }
  /** "Each \<clan\> burns N blood. Each \<clan\> with zero blood THEN goes
   *  into torpor" (Corruption's Purge) — the table's whole clan, in two
   *  steps whose order is what the card turns on: the burn first, the torpor
   *  read from what the burn left. docs/torpor-prey-design.md §6 */
  | { kind: "refClanBloodBurn"; clan: string; blood: number; torporAtZero?: boolean }
  /** "Each Methuselah gains/burns N pool for each \<minion\> they control",
   *  or "all \<vampires\> burn N blood" — one filtered per-minion tally
   *  covering four legacy referendums that differ only in the filter and
   *  the resource (docs/pool-widening-design.md §6, tranche 3 wave 6).
   *
   *  `burnBlood` is charged to each MINION, the other two to the seat, so
   *  the effect decides who pays as well as what. */
  | {
      kind: "refPerMinion";
      /** `gainBlood`: "each ready vampire with capacity of 8 or more GAINS 1
       *  BLOOD from the blood bank" (Honor the Elders), charged to each
       *  MINION like `burnBlood`. */
      effect: "gainPool" | "burnPool" | "burnBlood" | "gainBlood";
      amount: number;
      /** Every filter present must match; absent does not constrain. */
      who?: {
        kind?: "vampire" | "ally";
        ready?: boolean;
        inTorpor?: boolean;
        /** "…with capacity BELOW 4" is `maxCapacity: 3`. */
        maxCapacity?: number;
        /** "…with capacity of 8 OR MORE" (Political Stranglehold). */
        minCapacity?: number;
        /** "…the number of Assamites he or she controls" (Treaty of Tyre
         *  Enforced) — THE REGISTRY CLAN, which is Banu Haqim. */
        clan?: string;
        /** "…Independent OR Anarch" — a union, one modifier per minion. */
        sects?: Sect[];
      };
      /** "Each Methuselah burns **X+1** pool, where X is …" (Treaty of
       *  Tyre Enforced) — a flat term on top of the tally, charged even
       *  to a Methuselah whose tally is ZERO, which is the whole point of
       *  the card and the one thing an `if (hits.length === 0) continue;`
       *  guard gets wrong (docs/table-pool-swings-design.md §3). */
      plus?: number;
      /** "…and each vampire with capacity of 8 or more IN ANY UNCONTROLLED
       *  REGION gains 1 blood" (Honor the Elders) — `gainBlood` only; the
       *  capacity filters read the printed capacity there.
       *  docs/keepers-of-tradition-design.md §2 */
      alsoUncontrolled?: boolean;
    }
  /**
   * "Each Methuselah gains/burns N pool for each \<card\> they control",
   * where the thing counted is NOT a minion
   * (docs/table-pool-swings-design.md §2).
   *
   * `refPerMinion`'s sibling. Two primitives rather than one with a
   * discriminated count, because the payment rule is shared in a helper
   * and the COUNT is the only part that differs — merging them would put
   * a union inside a filter that four existing cards read.
   */
  | {
      kind: "refPerSeatCards";
      effect: "gainPool" | "burnPool";
      amount: number;
      /** "Each Methuselah GAINS 1 POOL. Each Methuselah THEN burns 1 pool
       *  for each …" (Can't Take it with You) — the flat gain everybody
       *  receives before the tally is charged. Both halves resolve for
       *  every standing Methuselah, so a seat with nothing in play comes
       *  out 1 pool ahead. */
      everyoneGains?: number;
      count:
        /** "…for each equipment, location or retainer card he or she
         *  controls" — matched on the permanent TAGS that already answer
         *  "location / equipment / retainer" elsewhere, rather than by
         *  asking the registry: an equipment or retainer entry lives on a
         *  MINION, not in `seat.permanents`, and the tag travels with the
         *  entry wherever it sits. */
        | { of: "permanents"; tags: string[] }
        /** "…the number of vampires in his or her PREY's ash heap"
         *  (Mark of the Damned). Each Methuselah's own count is read off
         *  somebody else's zone, which is what makes it not a
         *  `refPerMinion`. */
        | { of: "preyAshHeapCrypt" };
    }
  /**
   * "Successful referendum means EACH METHUSELAH CAN CHOOSE a ready vampire
   * they control. Each Methuselah gains pool equal to their chosen vampire's
   * capacity, then burns 5 pool" (Ancient Influence) / "…gains 6 pool, then
   * burns pool equal to the capacity of THEIR PREDATOR's chosen vampire"
   * (Reins of Power).
   *
   * One primitive, two cards, and the only difference between them is WHICH
   * SEAT'S choice each number reads — which is exactly the thing a reader gets
   * backwards, so both halves name their source rather than relying on order.
   *
   * The choice is MANDATORY with an explicit "nobody" answer, not optional with
   * a decline: a declined optional choice is a plain `pass` the handler is never
   * told about, and this payout cannot be computed until every asked seat has
   * answered (the `refBurnAllKeepable` lesson, applied before it bit).
   * docs/once-in-a-game-design.md §2
   */
  | {
      kind: "refEachSeatChoosesVampire";
      /** "…gains 6 pool" vs "…gains pool equal to their chosen vampire's
       *  capacity". */
      gain: { flat: number } | { capacityOfChosen: "own" };
      /** "…then burns 5 pool" vs "…burns pool equal to the capacity of their
       *  PREDATOR's chosen vampire". */
      burn: { flat: number } | { capacityOfChosen: "predator" };
    }
  /**
   * "Take control of an ally controlled by another Methuselah UNTIL THE END OF
   * YOUR TURN" (The Art of Love) / "…a ready Malkavian that another Methuselah
   * controls UNTIL YOUR NEXT UNLOCK PHASE" (Malkavian Dementia) / "…a minion
   * controlled by a Methuselah with 3 or fewer pool" (From a Sinking Ship,
   * which never gives it back).
   *
   * A master's target rides in the option id like every other master target.
   * The DURATION is the axis this family differs along, so it is a named value
   * on every card rather than a default: a borrowing that forgets to end is a
   * permanent theft, and nothing on the table would show which was meant.
   * docs/borrowed-minions-design.md §2
   */
  | {
      kind: "takeControlOfMinion";
      /** Every filter present must match; absent does not constrain. */
      who: {
        kind?: "vampire" | "ally";
        clan?: string;
        ready?: boolean;
        /** "Not usable to take control of a vampire with capacity 7 or more". */
        maxCapacity?: number;
        /** "…controlled by a Methuselah with 3 or fewer pool". */
        controllerMaxPool?: number;
      };
      /** `"permanent"` is a theft; the other two are loans, and the moment
       *  they end is the borrower's, never the owner's. */
      until: "endOfTurn" | "borrowerUnlock" | "permanent";
    }
  /** "Choose a Methuselah OR a location — or BOTH if the acting vampire
   *  is one of \<titles\>" (Cold War). §2 */
  | {
      kind: "refBurnSeatOrLocation";
      poolBurn: number;
      /** Titles that let the caller choose both instead of either. */
      bothIfTitle: VampireTitle[];
    }
  /** "Choose a location and a Methuselah. The chosen Methuselah takes
   *  control of the chosen location" (Disputed Territory). §2 */
  | { kind: "refMoveLocation" }
  /** "Move up to N blood from a ready vampire you control to a YOUNGER
   *  vampire of the same clan in your uncontrolled region" (Grooming the
   *  Protégé) — a ONE-SHOT master, so it resolves and goes to the ash
   *  heap rather than sitting in play.
   *  docs/crypt-and-uncontrolled-design.md §3 */
  | { kind: "bloodToUncontrolledKin"; max: number }
  /** "Move N blood from EACH ready \<clan\> you control to a \<clan\> in your
   *  uncontrolled region" (Bay and Howl). Only the recipient is chosen, and
   *  it needn't be younger. docs/sabbat-clans-design.md §8 */
  | { kind: "eachKinBloodToUncontrolled"; clan: string; amount: number }
  /** "Choose a \<filter\> vampire. Successful referendum means this card
   *  is put ON the chosen vampire" (Archon) — `refPutInPlay` with a
   *  bearer chosen in the terms. docs/opposing-statics-design.md §2 */
  | {
      kind: "refAttachToChosen";
      /** `younger`: "Choose a YOUNGER ready vampire" (Warrant) — younger
       *  than the calling vampire. docs/marked-vampires-design.md §3
       *  `sameSectAsCaller`: "Choose a vampire OF THE SAME SECT" (Scourge)
       *  — the calling vampire's, and "a vampire" includes the caller.
       *  docs/bearer-rush-grants-design.md §4 */
      /** `notHoldingTag`: "A vampire can have only one Alastor" — a vampire
       *  already holding a card with this tag is not among the terms, so
       *  the [LSJ 20100129] gate refuses a call nobody can receive.
       *  docs/equipment-rush-design.md §4 */
      who: {
        sect?: Sect;
        clan?: string;
        younger?: boolean;
        sameSectAsCaller?: boolean;
        notHoldingTag?: string;
        /** "Choose a READY …" — printed (Sabbat Priest, Warrant,
         *  Alastor). Without it a vampire in torpor may be chosen
         *  (docs/tremere-antitribu-design.md §6.7). */
        ready?: boolean;
        /** "Choose a ready non-Red List MINION" (Trumped-Up Charges): an ally
         *  too. docs/red-list-design.md §8 */
        anyMinion?: boolean;
        /** "Choose a ready NON-RED LIST minion" (Trumped-Up Charges). */
        notRedList?: boolean;
      };
      /** "In this referendum, the chosen minion's controller gets N
       *  additional votes for every Red List minion in play" (Trumped-Up
       *  Charges): given as the terms are chosen, and in torpor counts
       *  too. docs/red-list-design.md §8 */
      votesPerRedList?: number;
      /** "…put this card on the chosen vampire AND UNLOCK THIS ACTING
       *  VAMPIRE" (Scourge) — on a pass only. */
      unlockCaller?: boolean;
      /** "…search your library for an equipment card and put this card and
       *  the equipment on the chosen vampire (ignore requirements; shuffle
       *  afterward); pay half the cost rounded down of the equipment"
       *  (Alastor). Finding nothing still attaches the card
       *  [LSJ 20050331-2]. docs/equipment-rush-design.md §3 */
      fetchEquipment?: boolean;
    }
  /** "Allies and younger vampires get −1 intercept" (Perfect Paragon
   *  superior) — the ACTION-scoped twin of
   *  `PermanentStatics.opposingInterceptPenalty`. The English "and" is a
   *  UNION of two sets. docs/opposing-statics-design.md §1 */
  | {
      kind: "modifyFilteredIntercept";
      amount: number;
      kinds?: Array<"vampire" | "ally">;
      younger?: boolean;
      /** "…younger than THIS MODIFYING RAVNOS" (Zapaderin) — the yardstick
       *  is the minion PLAYING the card, who is explicitly not the acting
       *  minion. Every earlier card measured against the actor, so the
       *  reference was hard-coded to them.
       *  docs/second-minion-modifiers-design.md §2 */
      youngerThanPlayer?: boolean;
      /** "ANARCHS get −1 intercept during this action" (Fiendish Tongue)
       *  — a third arm of the same union. */
      sects?: Sect[];
    }
  /** "Choose X ready unlocked \<sect\>s you control and allocate 2X points
   *  among one or more Methuselahs, locations, and equipment. Successful
   *  referendum means each chosen minion is locked, each Methuselah burns
   *  1 pool per point, and each location or equipment allocated a point is
   *  burned" (Revolutionary Council).
   *
   *  The first HETEROGENEOUS allocation: the recipients are seats and
   *  cards in play at once, and the cards are capped at 1 because a point
   *  burns them. docs/last-buildable-design.md §4 */
  | {
      kind: "refLockAndAllocate";
      /** Which of the caller's minions may be chosen. */
      sect: Sect;
      /** Points per chosen minion. */
      pointsEach: number;
    }
  /** "Allocate X points among one or more ready vampires, where X is half
   *  the capacity of the acting vampire (rounded up). No more than N points
   *  can be allocated to each vampire. … each vampire burns 1 blood for each
   *  point" (Free States Rant). One vampire at a time (`bloodPointTerms`).
   *  docs/anarchs-design.md §8.5 */
  | { kind: "refAllocateBloodBurn"; maxEach: number }
  | {
      kind: "refChooseSeatsBurn";
      base: number;
      /** Extra burn if the chosen seat controls a ready vampire whose
       *  capacity is `atMost` (Neonate Breach) or `atLeast` (Empires
       *  Fall) the bound. */
      capBonus?: { atMost?: number; atLeast?: number; extra: number };
      /** "…plus N additional pool if they control a ready TITLED vampire"
       *  (Eat the Rich) — `capBonus`'s sibling, asked of the same ready
       *  vampires. docs/in-this-referendum-design.md §3 */
      titledBonus?: { extra: number };
      /** "Choose A Methuselah" (Screw the Masquerade!) — exactly one,
       *  where the primitive's default is any non-empty subset. The terms
       *  are the legal-move generator's answer to "who may this name", so
       *  the card's own arity belongs there rather than in the tally. */
      chooseExactly?: number;
      /** "…means EACH Methuselah burns 1 pool and the chosen Methuselah
       *  burns an ADDITIONAL pool" (Screw the Masquerade!). Charged to
       *  every standing seat; `base` is then what the chosen seat pays on
       *  top, not instead. */
      everySeatBurns?: number;
      /** "Choose AT LEAST HALF of the Methuselahs in the game" (Finding
       *  the Path) — rounded up, and an ousted Methuselah isn't in the
       *  game (owner, 2026-12-18). docs/brujah-camarilla-design.md §9 */
      chooseAtLeastHalf?: true;
      /** "…and each of the OTHER Methuselahs gains N pool" (Finding the
       *  Path) — every standing seat not chosen, re-read at resolution. */
      othersGain?: number;
    }
  /** "Choose up to N minions. Successful referendum means the chosen
   *  minions cannot play reaction cards, block or cast votes or ballots
   *  this turn" (Expulsion). docs/abstain-gate-design.md §5 */
  | { kind: "refExpelMinions"; upTo: number }
  /** "Successful referendum means this card is put in play" (War of
   *  Ages) — the calling card becomes the permanent its own `permanent`
   *  clause describes, instead of being burned at resolution.
   *  docs/pool-drain-design.md §6 */
  /** "Successful referendum means this card is put in play" (War of
   *  Ages). With `onActor`, it goes ON THE CALLING VAMPIRE instead of at
   *  seat level, and `grantsTitle` is the title it then represents — the
   *  Praxis Seizure shape, which `ReferendumFrame.cardInstanceId` was
   *  always kept for ("so a title-granting referendum can attach it on a
   *  pass"). */
  /** `grantsTitleCity` is "…the unique Camarilla title of Prince OF
   *  CHICAGO" (Praxis Seizure) or "…Sabbat title of Archbishop OF
   *  CHICAGO" (Crusade). It is what the title contests ON. */
  | {
      kind: "refPutInPlay";
      onActor?: boolean;
      grantsTitle?: VampireTitle;
      grantsTitleCity?: string;
      /** "…and if this vampire is not an Assamite, lock all Assamites"
       *  (Praxis Seizure: Istanbul) — every seat's ready vampires of the clan,
       *  unless the new title-holder is one. The REGISTRY's clan name
       *  (Assamite is Banu Haqim). docs/in-this-referendum-design.md §4 */
      lockAllOfClanUnlessBearer?: string;
    }
  /** "Choose a Methuselah. If this referendum is successful, put this card
   *  in play. The chosen Methuselah has −1 hand size" (Hand Intervention);
   *  "Choose ONE OR MORE Methuselahs who are not chosen for any other Year
   *  of Fortune in play … each chosen Methuselah gets +1 hand size" (Year
   *  of Fortune).
   *
   *  The card enters play at the caller's seat level with the chosen seats
   *  written on the entry (`chosenSeats`); what it does to them is its own
   *  `permanent` clause (`statics.chosenSeatHandSize`). A seat already
   *  named by a card of the SAME NAME in play is not offered — both cards
   *  print that exclusion — and with no seat free the card cannot be
   *  played [LSJ 20100129]. docs/tremere-antitribu-design.md §10.3 */
  | {
      kind: "refPutInPlayOnSeats";
      choose: "one" | "oneOrMore";
      /** Rumors of Gehenna prints no such exclusion: a Methuselah whom one
       *  copy names may be named by another. */
      alsoIfChosen?: true;
      /** Being chosen is good for a Methuselah and leaves the others behind.
       *  It marks the terms for the bots; no rule reads it. */
      favorsChosen?: true;
    }
  /** "Choose a number from 1 to 12. Successful referendum means this is the
   *  amount of pool the next predator will earn for ousting his or her prey
   *  (instead of the usual 6 pool)" (Political Flux). A later one replaces
   *  the number. docs/laibon-design.md §5 question 11 */
  | { kind: "refNextOustPool"; from: number; to: number }
  /** "Choose one or more Methuselahs who do not have a target counter.
   *  Successful referendum means each chosen Methuselah gets a target
   *  counter. During his or her unlock phase, a Methuselah with a target
   *  counter chooses one of his or her ready minions, who takes 2
   *  unpreventable damage. A Methuselah may burn the Edge to burn his or her
   *  target counter" (Deploy the Hand).
   *
   *  The card itself goes to the ash heap, so the counter's clauses are found
   *  by the counter's card name (`seatCounterOptions`). With nobody left to
   *  choose, the card can't be played [LSJ 20100129].
   *  docs/sabbat-clans-design.md §8
   *
   *  "Choose one or more Methuselahs. … Each Methuselah burns 1 pool for each
   *  threat counter he or she has during his or her unlock phase. A
   *  Methuselah may never have more than two threat counters, and he or she
   *  may burn the Edge to burn ALL the threat counters he or she has"
   *  (Sabbat Threat): `unlockPool` for each counter, with nothing to choose,
   *  and `max` counters on a seat (1 if omitted). A seat that is full isn't
   *  one to choose. docs/red-list-design.md §8 */
  | { kind: "refSeatCounters"; counter: string; max?: number; unlockDamage: number }
  | { kind: "refSeatCounters"; counter: string; max?: number; unlockPool: number }
  /** "Choose one or more Methuselahs. Successful referendum means each
   *  chosen Methuselah chooses up to three library cards in their ash heap
   *  and shuffles them into their library" (Reinforcements). Each chosen
   *  seat picks one card at a time, from the caller to the left; the
   *  library is shuffled only if a card moved (owner, 2026-12-06).
   *  docs/brujah-antitribu-design.md §8.3 */
  | { kind: "refAshHeapToLibrary"; upTo: number }
  /** "Successful referendum means YOU steal 1 pool from each Methuselah
   *  who \<condition\>" (Transfer of Power, Tithings).
   *
   *  A steal is a TRANSFER, not a burn: the victim loses and the caller
   *  gains the same amount, and a victim with less than `amount` gives
   *  what they have — so the two halves are computed per victim rather
   *  than a burn-all-then-gain-the-total.
   *
   *  The condition is read ONCE, before any pool moves. Transfer of Power
   *  says "who has more pool than you do", and taking from the richest
   *  seat first would otherwise change who qualifies partway down the
   *  table — the same seat order dependence `refAllocateBurn` avoids.
   *  docs/pool-widening-design.md §6 (tranche 1 wave 13) */
  | {
      kind: "refStealPerSeat";
      amount: number;
      /** Exactly one arm is set; both are per-VICTIM questions. */
      from:
        | { morePoolThanCaller: true }
        /** "…who does not control a vampire with a capacity ABOVE 6"
         *  (Tithings) — `aboveCapacity: 6` means capacity 7 or more. */
        | { noVampireAboveCapacity: number };
    }
  /** "Successful referendum means each Methuselah gains X pool, where X is
   *  the number of CLANS to which his or her ready vampires belong"
   *  (Diversity).
   *
   *  A tally of DISTINCT clans, not of vampires — three ready Brujah are
   *  one clan and pay once. Allies have no clan and never count, and an
   *  unready vampire's clan does not count even when a ready stablemate
   *  shares it, because the sentence quantifies over ready vampires. */
  | { kind: "refClanDiversity"; poolPerClan: number }
  /** "Choose a clan. Successful referendum LOCKS all vampires of that
   *  clan" (Consanguineous Condemnation) — every Methuselah's, the
   *  caller's own included, and an already-locked vampire is simply
   *  already locked. Terms range over the clans in the POOL, the
   *  `refClanBoon` rule (p. 49). */
  | { kind: "refLockClan" }
  /** "Choose a Methuselah who has received a victory point since your last
   *  turn. Successful referendum means the Methuselah must immediately lock
   *  all of his or her minions; the minions do not unlock as normal during
   *  the Methuselah's next unlock phase" (Lextalionis). `chosen` names the
   *  condition on the seat, read through `receivedVictoryPointSinceLastTurn`
   *  both by the terms and by the play gate [LSJ 20100129].
   *  docs/victory-points-design.md §6 */
  | { kind: "refLockSeatMinions"; chosen: "receivedVictoryPointSinceYourLastTurn" }
  /** "Choose another Methuselah. Successful referendum means you switch
   *  places with that Methuselah" (Dramatic Upheaval): seating positions
   *  only, through `SeatsSwitched`. docs/malkavian-design.md §15.5 */
  | { kind: "refSwitchSeats" }
  /** "Choose a ready \<filter\>. Successful referendum means it \<outcome\>"
   *  — Command of the Harpies, Excommunication, Tradition Upheld,
   *  Permanent Vacation. One primitive, four filters, three outcomes
   *  (docs/pool-widening-design.md §6, tranche 1 wave 14).
   *
   *  The three outcomes are NOT interchangeable and the difference is
   *  visible at the table:
   *   - `loseTitle` leaves the minion in play with no title. A contested
   *     title is a different thing again — this is the plain loss.
   *   - `burn` sends it to the ash heap, where cards can still reach it.
   *   - `removeFromGame` does not: a card removed from the game "cannot
   *     be retrieved or affected in any way" (p. 16).
   *
   *  The chosen minion is re-read at RESOLUTION, never assumed: the whole
   *  polling step happens between the choice and the effect, and the
   *  minion can be burned, moved to torpor or removed in it. */
  | {
      kind: "refRemoveChosenMinion";
      /** Every filter present must match; absent does not constrain. */
      who: {
        kind?: "vampire" | "ally";
        ready?: boolean;
        /** "…a ready PRINCE" / "…a ready ARCHBISHOP". */
        title?: VampireTitle[];
        /** A literal clan name. Note the `clan-vocabulary.test.ts` guard:
         *  a clan no vampire in the POOL has makes the card inert. */
        clan?: string;
        /** "…who belongs to the same clan as THE ACTING VAMPIRE"
         *  (Sacrifice) — a filter relative to the caller rather than a
         *  fixed clan, so it stays correct as the crypt widens. Read from
         *  the calling minion at terms time; a caller with no clan
         *  matches nothing, which is the print-faithful answer. */
        sameClanAsCaller?: boolean;
        /** "…with a capacity BELOW 7" is `maxCapacity: 6`. */
        maxCapacity?: number;
      };
      outcome: "loseTitle" | "burn" | "removeFromGame";
    }
  /** "Successful referendum means all \<X\> are burned. Any Methuselah can
   *  keep \<theirs\> by repaying their pool cost" — Jericho Founding
   *  (locations), Kindred Segregation (allies), Peace Treaty (weapons).
   *  docs/pool-widening-design.md §6, tranche 1 wave 15.
   *
   *  A table-wide sweep with a PER-CARD ransom, so it raises one choice
   *  per card rather than burning first and refunding after. The question
   *  has to precede the burn — the Rutor's Hand rule, learned when a
   *  ChoiceFrame raised during resolution turned out only to QUEUE, and
   *  the obvious build asked after the damage had landed.
   *
   *  The choice is MANDATORY with two answers rather than optional with a
   *  decline: a declined optional choice is a plain `pass` the handler is
   *  never told about, and the burn lives on the decline. When the seat
   *  cannot afford the ransom only "let it burn" is offered, which is the
   *  card working rather than an option list that is empty. */
  | { kind: "refBurnAllKeepable"; what: "location" | "ally" | "weapon" }
  // One-shot master-card primitives.
  /** "Gain N pool" (Ascendance) — the whole card, and the simplest
   *  possible master (docs/pool-widening-design.md §6, tranche 3 wave 7). */
  | { kind: "gainPool"; amount: number }
  /** "Search your crypt for a vampire. Show it to all players and place it
   *  face down in your uncontrolled region. Shuffle afterward"
   *  (Recruitment); "[aus] Search your crypt for a YOUNGER vampire WITHOUT
   *  OBFUSCATE … [AUS] … with up to one level of Obfuscate" (Soul Scan).
   *
   *  The library search's rules (docs/library-search-design.md §2): the
   *  vampire is chosen at RESOLUTION in a non-optional ChoiceFrame, "find
   *  nothing" is always an answer, and the crypt is shuffled either way
   *  (p. 14). `youngerThanActor` reads the acting vampire's capacity then;
   *  `maxObfuscate: "none"` admits no Obfuscate, `"basic"` admits [obf]
   *  but not [OBF]. docs/tremere-antitribu-design.md §10.3 */
  | { kind: "searchCrypt"; youngerThanActor?: boolean; maxObfuscate?: "none" | "basic" }
  /** "Discard your hand and draw a new one" (Deal with the Devil) — the whole
   *  hand goes, and the replacement for THIS card is deferred so it is not
   *  drawn into the hand this card is about to throw away.
   *  docs/hand-churn-design.md §2 */
  | { kind: "discardHandRedraw" }
  /** "Each Methuselah (including you) discards N cards of his or her choice,
   *  then draws back up to his or her hand size" (Lupine Assault) — the
   *  table-wide version, and the choice is each Methuselah's own. §4 */
  | { kind: "tableDiscardRedraw"; count: number }
  /** "If you have N or fewer pool, gain X pool. Otherwise, gain Y"
   *  (King's Rising) — the pool is read BEFORE anything is gained, and the
   *  card is played, so the master-phase action is spent either way. */
  | { kind: "gainPoolThreshold"; atOrBelow: number; ifAtOrBelow: number; otherwise: number }
  /** "If your prey has more pool than you (AFTER PAYING THE COST of this
   *  card), your prey burns N pool" (Personal Involvement) — read at
   *  resolution, when the cost is long paid.
   *  docs/out-of-turn-cancels-design.md */
  | { kind: "preyBurnsPoolIfRicher"; amount: number }
  /** "Choose a vampire in your ash heap. Gain X pool, where X is HALF OF
   *  THE CAPACITY of that vampire (round down). Remove that vampire from
   *  the game" (Redeem the Lost Soul). The capacity is read off the ash
   *  entry, which records it as the vampire burns — see
   *  `CardInstance.capacity`. docs/ash-heap-resource-design.md §2 */
  | { kind: "redeemVampireFromAsh"; divisor: number }
  /** "Burn a vampire in torpor" (Vulnerability) — ANY Methuselah's, and
   *  torpor is the whole filter: a vampire in torpor is still in play. */
  | { kind: "burnTorpidVampire" }
  /** "Burn a Sabbat vampire with a capacity below 4 that has been put into
   *  play since your last turn (not usable on a vampire that has been
   *  contested)" (Toy Chest Test). ANY Methuselah's, ready or in torpor —
   *  the card says neither "another" nor "ready" (owner, 2026-12-03).
   *  The target is re-checked at resolution with the same predicate,
   *  `burnVampireOk`. docs/brujah-antitribu-design.md §5.2
   *
   *  Without `sinceLastTurn`, any vampire that fits: "Burn a Brujah antitribu
   *  with capacity below 6" (Out of Control). docs/sabbat-clans-design.md §8 */
  | { kind: "burnVampire"; sect?: Sect; clan?: string; capacityBelow: number; sinceLastTurn?: true }
  /** "Burn a location" (Unnatural Disaster) — any Methuselah's, keyed on
   *  the printed `location` tag rather than on the card type, because an
   *  equipment card can print "represents a location" (Living Manse,
   *  Sacré-Cœur). */
  | { kind: "burnLocation" }
  /** "Burn a weapon that costs more than 2 pool or inflicts (with a
   *  regular strike) aggravated damage or more than 3 damage. The bearer
   *  of the weapon takes 1 damage. This damage cannot be prevented"
   *  (Illegal Search and Seizure) — ANY Methuselah's weapon. The damage is
   *  `weaponProfile`'s, against a generic opponent [RTR 19980623]; the
   *  cost counts standing modifiers such as Centralized Background Check,
   *  but none limited to a card being played [ANK 20181216].
   *  docs/brujah-camarilla-design.md §10 */
  | { kind: "burnCostlyWeapon"; poolAbove: number; damageAbove: number; bearerDamage: number }
  /** "Beginning with you and going clockwise once around the table, each
   *  Methuselah can rearrange the equipment on his or her ready minions"
   *  (Nod). Each Methuselah chooses a destination for each equipment, then
   *  it all moves at once [ANK 20190717-1].
   *  docs/brujah-camarilla-design.md §10 */
  | { kind: "rearrangeEquipment" }
  /** "Move as much blood (or life) and/or equipment from the acting minion
   *  to any ready vampires you control" (Rave). The plan is made before
   *  the action is announced (p. 25), through `prePlayPlan`, and carried
   *  out all at once at resolution.
   *  docs/brujah-antitribu-design.md §10.4 */
  | { kind: "moveToVampires" }
  /** "Move the top card from your crypt to your uncontrolled region"
   *  (Effective Management). *"Cannot be played when the target crypt is
   *  empty"* [RTR 20000501], so the option is gated, not a no-op. */
  | { kind: "cryptToUncontrolled" }
  /** "Move N blood from EACH ready vampire you control to your pool"
   *  (Tribute to the Master). *"Can be played with no ready vampire"*
   *  [ANK 20210717] — deliberately NOT gated, the mirror of the ruling
   *  above. */
  | { kind: "eachOwnReadyVampireBloodToPool"; amount: number }
  /** "Lock all ready \<clan\>" (Letter from Vienna) — every Methuselah's,
   *  not just the player's. */
  | { kind: "lockAllMatching"; clan?: string; sect?: Sect }
  | { kind: "lockMinion" }
  /** "Choose a vampire you control and an ally or younger vampire controlled
   *  by your prey. While the first chosen vampire is acting this turn, the
   *  other chosen minion cannot block or play reaction cards" (Blind Spot).
   *  The first is the play's target; the second is picked before the card is
   *  played (`prePlayPicks`), so every master sees both.
   *  docs/lasombra-design.md §8.10 */
  | { kind: "barPreyMinionThisTurn" }
  /** "Choose a location controlled by another Methuselah. This card contests
   *  the chosen location as if it were the same card, even if the other
   *  location is not unique" (Political Seizure). Both go face down (p. 17);
   *  the kernel settles the rest. docs/lasombra-design.md §8.11 */
  | { kind: "contestLocation" }
  /** "The first referendum a \<sect\> vampire you control calls on this
   *  turn passes automatically (skip the polling step)" (Día de los
   *  Muertos) — a one-shot master that arms
   *  `SeatState.autoPassReferendum`, consumed by the first qualifying
   *  referendum push. docs/politics-locations-design.md §4 */
  | { kind: "autoPassReferendum"; sect?: Sect }
  | { kind: "addBloodToReadyVampire"; amount: number }
  | { kind: "moveOwnVampireBloodToPool" }
  // Riders.
  | { kind: "burnIfNotBlocking"; amount: number }
  | { kind: "poolGainOnBleedSuccess"; amount: number }
  /**
   * "If the bleed is successful, DRAW N CARDS (discard afterward)"
   * (Flurry of Action basic) — the sibling of `poolGainOnBleedSuccess` paid in
   * cards. "(Discard afterward)" is p. 7's discard-down, so the net gain is
   * nothing unless a hand-size grant is in force; the draw is what the card
   * buys, and the parenthetical DESCRIBES the existing rule rather than asking
   * for anything (the sixth instance of that shape).
   * docs/bleed-payoffs-design.md §3
   */
  | { kind: "drawOnBleedSuccess"; count: number }
  /**
   * "If the bleed is successful, THIS VAMPIRE UNLOCKS" (Flurry of Action
   * superior) — the third of the on-success riders, beside the pool one and the
   * card one.
   *
   * NOT `unlockAfterResolution`: that primitive is applied in the card-PLAY
   * resolve switch and reads a `CardPlayFrame`, which an action card's own
   * effects do not have — so it silently did nothing here. And it is not
   * optional: the card says "unlocks", not "may unlock".
   * docs/bleed-payoffs-design.md §3
   */
  | { kind: "unlockOnBleedSuccess" }
  /**
   * "Unlock a younger vampire or an ally" / "Unlock a vampire"
   * (Precognizant Mobility) — one option per legal target, the choice fixed at
   * announcement (p. 25) like every other action target.
   *
   * The two modes differ ONLY in the filter, which is what makes this family's
   * negative space the interesting part.
   *
   * The minion chosen directs the action, printed Ⓓ or not (p. 25).
   * docs/choosing-a-minion-design.md §2, §5
   */
  | {
      kind: "actionUnlockMinion";
      /** `youngerOfClan`: "Unlock a younger Toreador antitribu" (Patronage),
       *  any Methuselah's. docs/sabbat-clans-design.md §8 */
      scope: "youngerOrAlly" | "anyVampire" | { youngerOfClan: string };
      /** "…AND THIS ACTING VAMPIRE" (Patronage). */
      unlockActor?: true;
    }
  /** "Ⓓ Lock a minion controlled by your predator or prey" (Distraction
   *  superior) — the mirror, with a RELATION filter rather than an age one. §3 */
  | { kind: "actionLockMinion"; scope: "predatorOrPrey" }
  /** "Ⓓ Burn a haven on an ally or younger vampire, or lock an ally or
   *  younger vampire" (Brick Laying); with `damage`, "…and inflict N damage
   *  on that minion", which can be prevented. Other Methuselahs' only,
   *  because the card prints Ⓓ. A haven is named by its card. Without
   *  `damage` the haven is the only target, so Secure Haven can be burned;
   *  with it, its minion is one too, so it can't (owner).
   *  docs/sabbat-clans-design.md §8 */
  | { kind: "actionBurnHavenOrLock"; damage?: number }
  /** "Ⓓ Choose one or more \<title\>s. Each of the chosen \<title\>s loses his
   *  or her title and takes N unpreventable damage" (Inquisition). Anybody's,
   *  the player's own and one in torpor included, because the card names no
   *  controller and doesn't say "ready". They're picked one at a time before
   *  the action is announced (`prePlayPicks`), and each is read again as it
   *  resolves. Who may block is `inquisitionBlockers`' answer (compile.ts).
   *  docs/sabbat-clans-design.md §8 */
  | { kind: "actionStripTitle"; title: VampireTitle; damage: number }
  /** "Ⓓ Inflict N unpreventable damage on a READY minion" (Horseshoes) —
   *  environmental damage, so there is no prevention window to open and no
   *  combat. §4 With `any`, "…on ANY minion OR RETAINER" (Shadow Twin): one
   *  list of both, in torpor or not. A retainer rides as `targetPermanent`,
   *  as Cryptic Mission's does. docs/lasombra-design.md §8.10
   *  `namedOnly`: the target is only named, for a card played by hand, whose
   *  player deals the damage (docs/hand-play-built-cards-design.md §5). */
  | { kind: "actionDamageMinion"; amount: number; any?: true; namedOnly?: true }
  /** "Ⓓ Send a younger vampire with 0 or 1 blood to torpor" (Sleep of
   *  Reason); `youngerOnly: false` is its superior's "the same age or
   *  older". A READY vampire (one in torpor cannot be sent there), named at
   *  announcement and never fought — the Mind Numb shape. Both terms are
   *  read again at resolution: "if the target has 2 or more blood, the
   *  action fizzles" [LSJ 20090514]. docs/malkavian-design.md §10 */
  | { kind: "actionTorporVampire"; maxBlood: number; youngerOnly: boolean }
  /** "The opposing vampire goes into torpor" (Cardinal Sin:
   *  Insubordination) — a reaction played after a combat between THIS
   *  vampire and the acting vampire (`afterCombatWithThis`). `opposing` is
   *  what the card asks of that vampire: "a non-titled Sabbat vampire".
   *  docs/malkavian-design.md §10 */
  | { kind: "torporCombatOpponent"; opposing: { sect?: Sect; untitled?: boolean } }
  /** "Ⓓ Burn 1 blood on a vampire, or do 1 unpreventable damage to any
   *  ally or retainer" (Cryptic Mission) — ONE target list of minions and
   *  retainers. A retainer is a card in play, so it rides as
   *  `targetPermanent`; the rest as `targetMinion`. A vampire in torpor
   *  is a target (no "ready", §6.2); a vampire with no blood is not, as
   *  the burn would do nothing. docs/tremere-antitribu-design.md §6.1 */
  | { kind: "actionBurnBloodOrDamage"; blood: number; damage: number }
  /** "Ⓓ BURN N LIFE from an ally or retainer" (Smash and Grab) — a burn, not
   *  damage, so nothing prevents it. One list of other Methuselahs' allies
   *  and retainers, whatever their life; not your own, because the card
   *  prints Ⓓ (owner, docs/anarchs-design.md §5 question 10). An ally rides
   *  as `targetMinion`, a retainer as `targetPermanent`. §8.2 */
  | { kind: "actionBurnLife"; amount: number }
  /** "Ⓓ EACH OTHER METHUSELAH discards one card at random from his or her
   *  hand" (Border Skirmish) — one action directed at all of them, so each
   *  may block, clockwise (p. 25). An empty hand discards nothing, and a
   *  hand draws back up (p. 7). docs/anarchs-design.md §8.2 */
  | { kind: "actionOthersDiscardRandom" }
  /** "Draw N cards. Discard down to your hand size afterward" (Distraction
   *  basic) — a draw with no target, kept beside the family because it is the
   *  other half of one of its cards. §3 */
  | { kind: "actionDrawThenDiscard"; count: number }
  /**
   * "Each of your UNLOCKED vampires gains N blood from the blood bank"
   * (Media Influence superior) — every unlocked vampire the seat controls, not
   * the actor, and not an ally. §4
   */
  | { kind: "eachUnlockedVampireGainsBlood"; amount: number }
  /** "Ⓓ Steal N pool from another Methuselah" (Line Brawl) — the target
   *  burns it and the acting Methuselah gains it, on success.
   *  docs/bleed-riders-sweep.md */
  | { kind: "actionStealPool"; amount: number }
  /** "Ⓓ …" naming nothing the engine knows: an action aimed at a SEAT the
   *  player chooses, one option per other standing Methuselah, fixed at
   *  announcement (p. 25) and directed at them, so only they may block.
   *  The generic branch beside `actionStealPool`, in the options AND the
   *  resolution. Built for a card played by hand, whose effect the player
   *  applies (docs/hand-play-design.md §9.2). `seats: "predatorOrPrey"`
   *  narrows it to those two ("Ⓓ Bleed your predator or prey", §9.4 gap
   *  3); at a two-seat table they are one seat, offered once.
   *  `orUndirected` also offers it aimed at no other Methuselah, for a text
   *  that can target the player's own side (§9.9). */
  | { kind: "actionTargetSeat"; seats?: "predatorOrPrey"; orUndirected?: true }
  /**
   * The HAND WINDOW of a card played by hand on an Any card table
   * (docs/hand-play-design.md §2): its player applies the card's effect
   * with the hand tools, at the point the card says it happens — action
   * success, the card's resolution, a passed referendum. A choice frame,
   * key `HAND_WINDOW_KEY`, answered by the def's handler (`handplay.ts`).
   * `beforeBurn`: an action's window opens as it is about to succeed,
   * before its bleed's pool is burned, instead of at success — the owner's
   * option (a), §9.2. `polling`: a modifier or reaction played in the
   * polling step of a referendum, whose window has the votes tool and no
   * action to touch (§9.4 gap 1); `isPollingOnly` keeps it out of the
   * action windows. `asPlayed`: "Cancel … as it is played" — played only
   * in another card's as-played window (p. 7), and the window's cancel
   * tool reaches that card (§9.4 gap 4).
   */
  /** `damage`: the damage the line prints outside a strike, which the
   *  window's damage tool deals (docs/hand-play-design.md §12.2). */
  /** `builtCard`: the window of a BUILT card played by hand
   *  (docs/hand-play-built-cards-design.md §2), with the text of the card
   *  that the hand tools can't do ("" when they can do all of it), for the
   *  window to name (§12 question 1). Such a play is also free of the one
   *  "would it do something now" gate a hand line still meets, the locked
   *  blocker of `afterBlockResolution`. `gate`: a built effect whose own
   *  gate is printed timing ("only usable if a younger vampire is bleeding
   *  you"), asked in `effectsRefusal` and never applied. `leavesTorpor`: the
   *  action takes its actor out of torpor, which a hostage can't do. */
  | {
      kind: "handWindow";
      beforeBurn?: true;
      polling?: true;
      asPlayed?: true;
      damage?: HandDamage;
      skipUnlock?: true;
      builtCard?: { cantDo: string; gate?: EffectPrimitive; leavesTorpor?: true };
    }
  /** A COMBAT card played by hand (docs/hand-play-design.md §9.5 step 4):
   *  played in `window`, as `combatWindowFor` reads it, where its player's
   *  hand window opens with the combat tools. `strike`: the line is the
   *  combatant's strike for the round, handed to `ops.chooseCardStrike` at
   *  Done. `unblocked`: the line's "the action continues as if unblocked"
   *  and the action it is printed for, offered as the window's
   *  `asIfUnblocked` tool (§14.3). `afterCombatBurn`: the line's "the
   *  opposing minion burns N blood or life after combat ends", which rides
   *  the combat-ends strike Done hands over and opens a window after
   *  combat ends (§14.4, §14.13). */
  /** `builtCard`: a line of a BUILT card played by hand
   *  (docs/hand-play-built-cards-design.md §2, "As built (step 5)").
   *  `cantDo` is the text the tools can't do, for the window to name.
   *  `line` is what the built line does. Nothing applies it: it gives the
   *  line its windows, its printed timing and limits, and what its strike
   *  is, wherever the built line would be asked (`asBuiltLine`). `enters`:
   *  the line also puts its card in play, as built (§5). */
  | {
      kind: "handCombat";
      window:
        | "combat.beforeRange"
        | "combat.range"
        | "combat.beforeStrikes"
        | "combat.chooseStrike"
        | "combat.beforeResolution"
        | "combat.press"
        | "combat.damageResolution"
        | "combat.endOfRound"
        | "card.asPlayed";
      strike?: true;
      unblocked?: HandUnblockedIf;
      afterCombatBurn?: number;
      builtCard?: { cantDo: string; line: readonly EffectPrimitive[]; enters?: true };
    }
  /** "Ⓓ Burn a location" / "Ⓓ Burn an equipment" / "Ⓓ Steal a location" —
   *  an action card from hand that targets a CARD IN PLAY, chosen at
   *  announcement and directed at its controller (Conceal, Rewilding,
   *  Dominate Kine). `poolFromController` is Rewilding's extra burn.
   *  docs/permanent-target-actions-design.md */
  | {
      kind: "actionOnPermanent";
      what: "location" | "equipment";
      outcome: "burn" | "steal";
      poolFromController?: number;
      /** "…a location that is FREE OR COSTS 1 blood or pool" (New Management)
       *  — the printed cost, pool or blood alike, read off the registry.
       *  INCLUSIVE, like the referendum primitives' `maxCapacity`.
       *  docs/taking-by-force-design.md §3 */
      maxCost?: number;
      /** "Burn ANY location. IF YOU CONTROL the location, this is a +1
       *  stealth action" (Rampage): your own locations are targets too.
       *  Against your own card the action is undirected (p. 25), and
       *  `ownStealth` is its stealth. docs/brujah-camarilla-design.md §11 */
      includeOwn?: boolean;
      ownStealth?: number;
      /** "…a location controlled by YOUR PREDATOR OR PREY" (Smash and Grab). */
      seats?: "predatorOrPrey";
    }
  /** "Ⓓ Steal an ally controlled by another Methuselah" (Entrancement) —
   *  control moves on a successful action; the target is fixed at
   *  announcement like every other action target (p. 25). */
  | { kind: "stealMinionOnSuccess"; kindFilter: "ally" | "vampire" }
  /** "…this vampire can burn N blood to draw 1 card from your crypt"
   *  (Enthrall) — a crypt card drawn goes to the uncontrolled region
   *  (p. 3). Optional, so it is offered as a choice. */
  | { kind: "cryptDrawOnBleedSuccess"; bloodCost: number }
  /** "The target Methuselah locks a ready unlocked minion they control"
   *  (Propaganda superior) — the choice belongs to the TARGET, so it is a
   *  ChoiceFrame raised to that seat. */
  | { kind: "targetLocksOwnMinion" }
  | {
      kind: "bloodOnBleedSuccess";
      amount: number;
      /** Where the target vampire may be. */
      scope: "uncontrolled" | "anywhere";
      youngerOnly: boolean;
    };

/**
 * One thing a `permanent.bloodStore` location offers its controller
 * (docs/blood-banking-locations-design.md §2).
 *
 * The window is named rather than the option being built per card,
 * because the five Powerbases differ ONLY in which window their offer
 * sits in and how much moves — Chicago banks in the unlock phase, New
 * York buys in the master phase for a pool, and that is the whole
 * difference between them.
 */
export type BloodStoreOffer = {
  /** "During your unlock phase" / "as a master phase action" / "during
   *  your influence phase" (Heartblood of the Clan). */
  window: "unlock" | "master" | "influence";
  /** "As a MASTER PHASE ACTION" — spends one (p. 8), and so works once for
   *  each that you have [LSJ 20020814]. A card that merely says "during your
   *  master phase" spends none, and works once a phase (p. 16). */
  usesMasterAction?: boolean;
  /** "…burn 1 pool to…" — a price, paid on use, not a cost of the card. */
  poolCost?: number;
  /** "LOCK during your master phase to …" (Threestar Cab Company) — the lock
   *  is the price, so a locked card offers nothing, and the lock outlasts the
   *  phase: it is what stops a card that locks in the unlock phase being used
   *  again in the master phase of the same turn.
   *  docs/stores-you-fill-design.md §2 */
  locks?: boolean;
} & (
  /** "Move N blood from the blood bank to this card." The bank is
   *  unbounded (p. 5), so this is a gain, not a transfer. */
  | {
      kind: "bankToCard";
      amount: number;
      /** "…if it has FEWER THAN 3 blood" (Jungle Hunting Ground). */
      below?: number;
    }
  /** "Move N blood from this card to your pool", or ALL of it. */
  | { kind: "cardToPool"; amount: number | "all" }
  /** "Move up to N pool to this card and add 1 blood from the blood bank
   *  for each pool you move" (Powerbase: Washington, D.C.) — one option
   *  per amount, each leaving 2 counters per pool spent. */
  | { kind: "poolToCardMatched"; max: number }
  /** "Move ANY AMOUNT of blood from this card to an \<clan\> in your
   *  uncontrolled region" (Heartblood of the Clan) — one option per
   *  (vampire, amount), and never past the vampire's capacity, which those
   *  counters would drain off for nothing (p. 6).
   *  docs/uncontrolled-graduation-design.md §6 */
  | { kind: "cardToUncontrolled"; clan?: string }
  /** "…move 1 blood from this card … TO A READY VAMPIRE YOU CONTROL"
   *  (Threestar Cab Company). On a card that is also a HUNTING GROUND, the
   *  one-ground-per-vampire rule binds it: the recipient must not have fed
   *  from a ground this turn, and now has. §2 */
  | {
      kind: "cardToVampire";
      /** `"all"`: "move ALL THE BLOOD on this card" (Jungle Hunting Ground).
       *  What the vampire has no room for goes to the bank (p. 5). */
      amount: number | "all";
      /** "…to a ready GIOVANNI you control" (Swiss Cut) — the registry
       *  clan, matched exactly. docs/x-cost-investments-design.md §3.3 */
      clan?: string;
      /** "…to a ready LAIBON you control" (Jungle Hunting Ground). */
      sect?: Sect;
    }
  /** "…if THE VAMPIRE WITH THIS EQUIPMENT is ready, you may move 1 blood
   *  from this card TO THIS VAMPIRE" (Cooler) — the store on a card that
   *  sits on a vampire, paid to its bearer and nobody else. No lock: the
   *  once-per-phase latch is the whole limit (p. 16).
   *  docs/malkavian-design.md §7 */
  | { kind: "cardToBearer"; amount: number }
  /** "…move 1 counter FROM YOUR POOL to this card" (Grand Temple of Set) —
   *  pool in, one for one; no bank match (compare `poolToCardMatched`). §3 */
  | { kind: "poolToCard"; amount: number }
  /** "LOCK AND BURN X counters from this card … to STEAL a vampire controlled
   *  by your PREY with capacity LESS THAN X" (Grand Temple of Set). One option
   *  per stealable vampire, at the SMALLEST X that takes it: burning more buys
   *  nothing, so a larger X is a futile option (docs/futile-options-design.md).
   *  §3 */
  | { kind: "burnToSteal" }
);

/**
 * Which vampires a blood-bank action may feed
 * (docs/blood-bank-actions-design.md §2).
 *
 * ONE filter for both primitives, because "who qualifies" is the only
 * question the three cards answer differently and a second copy of it is
 * a second place to forget `ownOnly`.
 */
export interface BankBloodFilter {
  clan?: string;
  sect?: Sect;
  /** "each ready UNLOCKED Ravnos" (Patshiv). Ready is always required:
   *  a vampire in torpor is not ready (p. 6). */
  unlockedOnly?: boolean;
  /** "…you control". ABSENT MEANS EVERY METHUSELAH'S — Patshiv names no
   *  controller and so feeds a predator's Ravnos too. */
  ownOnly?: boolean;
}

/** Card-text timing clauses, as data (docs/card-primitives.md §3). */
export type UsabilityRule =
  | "onlyDuringBleed"
  | "notDuringBleed"
  | "bleedTargetsYou"
  /** "Only usable during an action directed at you (or a card you control)"
   *  (The Warrens, Eyes of Argus). */
  | "actionDirectedAtYou"
  /** "Only usable after a combat between a blocking minion you control
   *  OTHER THAN THIS VAMPIRE and the acting minion" (Fast Reaction) — its
   *  own window, `action.afterBlockCombat`, and no other. Not if a combat
   *  is already queued [RTR 20020501]. */
  | "afterBlockCombat"
  /** "Only usable after a combat between the acting minion YOU control and a
   *  blocking minion" (Hidden Lurker) — the same window, for the acting side.
   *  The blocker must be ready: one on its way to torpor isn't
   *  [LSJ 20100604-1]. The acting minion may have burned or gone to torpor.
   *  docs/red-list-design.md §5 question 6, §8 */
  | "afterBlockCombatByActor"
  /** "Only usable when a diablerie action is successful" (Rebirth): after the
   *  diablerie and before its blood hunt [ANK 20201228], in its own window,
   *  `action.afterDiablerie`, and no other. Amaranth isn't a diablerie
   *  action [ANK 20190701], so it never opens one.
   *  docs/red-list-design.md §8 */
  | "afterDiablerieAction"
  /** "Only usable after a combat involving THIS vampire and <the acting
   *  minion>; only usable if the opposing vampire is ready" (Cardinal Sin:
   *  Insubordination). A reactor is never the acting minion, so the combat
   *  is one of two: the one it BLOCKED (offered in `action.afterBlockCombat`)
   *  or the one a rush named it for (offered in `action.afterResolution`,
   *  once that combat is over). docs/malkavian-design.md §10 */
  | "afterCombatWithThis"
  /** "Only usable if a minion controlled by your predator is bleeding you"
   *  and 3+ Methuselahs remain (My Enemy's Enemy). */
  /** "Only usable if a minion controlled by your predator is ACTING"
   *  (Instinctive Reaction) — the plain form of the rule below. */
  | "predatorIsActing"
  | "predatorBleedingYou"
  /** "…and three or more Methuselahs remain" — SPLIT OUT of
   *  `predatorBleedingYou`, which had it welded in for My Enemy's Enemy's
   *  sake. Burnt Offerings prints the predator clause and not the count, so
   *  the two had to stop being one rule (the "a rule welded to a card is not
   *  shared, it is merely nearby" lesson).
   *  docs/reading-the-outcome-design.md §2 */
  | "threeMethuselahsRemain"
  /** "Only usable after resolution of an UNSUCCESSFUL action" (Zephyr) — the
   *  mirror of `ifBleedSucceeded`, read off `resolvedSuccess`. A "fizzle"
   *  resolves unblocked and so counts as successful, which is exactly what
   *  [ANK 20220218] requires. §4 */
  | "ifActionFailed"
  /** "Only usable by a locked vampire who has blocked, after block
   *  resolution" (Cats' Guidance, Forced Vigilance) — offered in the first
   *  window of the resulting combat, to the blocker (the `opposing`
   *  combatant). Checked structurally by the compiler, not in rulesHold. */
  | "afterBlockResolution"
  | "afterBlocksDeclined"
  /** "Only usable if a bleed would be successful" (Spying Mission) —
   *  p. 27 A.4's state C: every Methuselah has passed on blocking and the
   *  action has not resolved yet. Unlike `afterBlocksDeclined`, which asks
   *  whether the READER declined, this asks whether everyone did, so it is
   *  the rule the ACTING side needs.
   *  docs/last-equipment-modifiers-design.md §6 */
  | "ifActionWouldSucceed"
  /** "Only usable as an action to RECRUIT OR EMPLOY a wraith or zombie is
   *  announced" (Paths in Two Worlds). Read off `ActionAnnounced.cardTags`
   *  — the ally is not in play yet, so the question is about the
   *  announcing CARD. docs/wraith-zombie-design.md §4 */
  | "asUndeadRecruit"
  /** "Only usable by … other than the ACTING WRAITH OR ZOMBIE ALLY"
   *  (Gifts From Hereafter) — a condition on the acting minion, on top of
   *  whichever `byOther…` rule says who may play it. */
  | "actingIsUndeadAlly"
  | "byLockedMinion"
  /** "Only usable by a vampire in torpor" on an ACTION card (Recure of the
   *  Homeland, Rapid Healing, Regeneration): the actor is a torpid vampire,
   *  asked through `canActFromTorpor` instead of `canAct`. With
   *  `alsoByLockedMinion` a locked one may play it too. The card fizzles —
   *  cost paid, successful, nothing else — if the actor has left torpor by
   *  resolution [ANK 20220218]. docs/tremere-antitribu-design.md §9.3 */
  | "byTorporVampire"
  /** "USABLE by a locked vampire" (Fillip) — locked is ALLOWED, where
   *  `byLockedMinion` is "ONLY usable by a locked vampire" and excludes an
   *  unlocked one. docs/lock-as-currency-design.md §3 */
  | "alsoByLockedMinion"
  /** "Only usable by a ready vampire other than the acting minion" (Cloak
   *  the Gathering superior). Still the ACTING Methuselah's card, played
   *  by one of their other vampires — p. 12: "only minions controlled by
   *  the same Methuselah can play those cards". Locked is fine.
   *  docs/other-vampire-modifiers-design.md */
  | "byOtherVampire"
  /** As above, but "a ready UNLOCKED vampire" (Veil the Legions,
   *  Hedonism) — a vampire that has already acted this turn cannot. */
  | "byOtherUnlockedVampire"
  /** "Only one <card> can be played each action" — across every minion,
   *  which is stricter than the per-minion p. 10 limit (Veil the
   *  Legions). */
  | "oncePerAction"
  /** "Only one <card> can be played at superior each turn" — per seat,
   *  per turn, for the superior mode alone (Veil the Legions). */
  | "oncePerTurnAtSuperior"
  | "oncePerUnlockPhase"
  /** "Only usable by a … vampire" — allies cannot play it, even when no
   *  discipline requirement would stop them (Wake with Evening's
   *  Freshness, Forced Awakening). */
  | "byVampire"
  /** Combat card mode only usable at long range (No Trace basic). */
  | "onlyAtLongRange"
  /** "Only usable at close range" (Blood Fury, Blood Rage) — the mirror
   *  of the above. Worth stating even on a hand-strike card: such a card
   *  usually carries riders that would otherwise apply at long range. */
  | "onlyAtCloseRange"
  /** "Not usable as an additional strike" (Stutter-Step superior): only as
   *  the initial strike of the round, `CombatFrame.strikeRound`.
   *  docs/brujah-camarilla-design.md §14.3 */
  | "notAsAdditionalStrike"
  /** "Only usable if combat would end" — read at `combat.endOfRound`,
   *  where `willContinue` is already a finished fact. A combat that an
   *  effect ended early counts: "can be played if the round ends
   *  prematurely" [RTR 20030519]. One that ended because a combatant is no
   *  longer ready (p. 30) is refused by `onlyIfBothCombatantsReady`, which
   *  every card with this term also prints. Refused after Psyche! too
   *  [ANK 20191219]. docs/round-end-design.md §1 */
  | "onlyIfCombatWouldEnd"
  /** "Only usable if combat is ABOUT TO END" (Hunting the Quarry basic):
   *  the same moment, but the card replaces nothing, so it is still offered
   *  after Psyche!. Once it resolves, no "would end" card can start a new
   *  round [ANK 20191219]. docs/hand-play-design.md §14.17.17 */
  | "onlyIfCombatAboutToEnd"
  /** "Only usable if both combatants are still ready." */
  | "onlyIfBothCombatantsReady"
  /** "Not usable if any NON-MANDATORY actions have been performed this turn"
   *  (Uncontrolled Impulse) — counted on the turn frame. A hunt by a vampire
   *  with no blood is mandatory (p. 21) and does not count; everything else
   *  does. docs/avoiding-the-block-design.md §2 */
  | "onlyIfNoActionsYet"
  /** "Only usable if this vampire has MORE BLOOD than the opposing vampire"
   *  (Mercy for the Weak) — strictly more, and only against a vampire: an
   *  ally's life is not blood for this comparison.
   *  docs/after-combat-payoffs-design.md §4 */
  | "onlyIfMoreBloodThanFoe"
  /** "+1 stealth, EVEN IF stealth is not yet needed" (Form of the Cobra)
   *  — overrides the p. 26 "only when needed" gate for this mode. */
  | "evenIfNotNeeded"
  /** "Only usable as the action is announced" (Dominant Personality
   *  superior). Modifiers are only ever offered in the action's effect
   *  windows, so this is read as "before any block attempt has begun" —
   *  state A with no attempt underway. */
  /** "Only usable AFTER ACTION RESOLUTION" (Freak Drive and family) —
   *  played in the post-resolution impulse. The acting minion need only
   *  still exist and be able to pay: p. 48 says Freak Drive is playable
   *  "even if the vampire is in torpor".
   *  docs/after-resolution-design.md §4 */
  | "afterResolutionByActor"
  /** The same window for the seat the action was aimed AT, not the actor
   *  (Burnt Offerings superior: "if a minion controlled by your predator
   *  successfully bleeds you, your predator burns 1 pool"). The after-
   *  resolution window used to be reachable only by the acting seat, because
   *  `afterResolutionByActor` was the only rule that opened it.
   *  docs/reading-the-outcome-design.md §2 */
  | "afterResolutionByTarget"
  /** "Only usable after resolution of a political action whose
   *  referendum PASSED" (Voter Captivation, Amici Noctis, Magnetic
   *  Authority) — played in the after-referendum impulse.
   *  docs/referendum-margin-design.md */
  | "afterReferendumPassed"
  /** "Only usable when a referendum FAILS" (Political Backlash) — the same
   *  after-resolution impulse, which opens on a fail as well since wave
   *  110. A reaction: another Methuselah's ready unlocked vampire. Never a
   *  blood hunt, which has no acting vampire.
   *  docs/referendum-outcomes-design.md §4.4 */
  | "whenReferendumFails"
  /** "Only usable during a referendum BEFORE (any) votes and ballots are
   *  cast" — read by the polling branch through `referendumOpenToPlay`,
   *  which also refuses an automatic pass [PIB 20150105].
   *  docs/referendum-outcomes-design.md §3.3 */
  | "beforeVotesCast"
  /** "…if the action was successful" — with afterResolutionByActor. */
  | "ifActionSucceeded"
  /** "…if the action was blocked" (Freak Drive superior). */
  | "ifActionBlocked"
  /** "…of a successful DIRECTED action" (Shadow Cast). */
  | "ifActionDirected"
  /** "Only usable at the end of a successful action DIRECTED AT THE
   *  METHUSELAH WITH THE EDGE" (Esteem). The target Methuselah is the
   *  bleed's `target` or the controller of a targeted minion — the Edge
   *  belongs to a seat, and an action reaches a seat both ways.
   *  docs/the-edge-design.md §2 */
  | "targetHasTheEdge"
  /** "…if the bleed is successful (for 1 or more)" (Fever Pitch). */
  | "ifBleedSucceeded"
  | "onlyAsAnnounced"
  /** "As above, but usable if a minion is attempting to block" (Nightshades
   *  superior): as announced, or during a block attempt on this action.
   *  docs/hand-play-design.md §9.6 pattern C */
  | "asAnnouncedOrBlockAttempt"
  /** "Only usable if this vampire is about to enter combat with …"
   *  (Obedience, Gift of Sleep): a block attempt on this action is open,
   *  as for `endAction` (docs/end-action-design.md). Which minion may play
   *  it, the actor or the blocker, and what the other one must be, is the
   *  mode's `opposingIf`. docs/hand-play-design.md §9.6 pattern D */
  | "aboutToEnterCombat"
  /** "Only usable when another vampire you control enters combat" (Legacy
   *  of Power): the first window of round 1 of any combat, to a ready
   *  unlocked minion of yours not in it, while a vampire of yours is, and
   *  only as a reaction (not the acting Methuselah). Its own branch in
   *  `combat.beforeRange`. §9.6 pattern D */
  | "whenYourVampireEntersCombat"
  /** "Only usable by a ready vampire NOT INVOLVED in the combat" (Touch of
   *  Valeren superior). p. 28: minions controlled by ANY Methuselah can
   *  play such a card, so this is not restricted to a combatant's seat.
   *  docs/outside-combat-design.md */
  | "byOutsideVampire"
  /** As above, but "an UNLOCKED vampire not involved in the combat"
   *  (Martyr's Resilience). */
  | "byOutsideUnlockedVampire"
  /** "A vampire can play only one <card> at superior each combat"
   *  (Terror Frenzy) — a per-MODE limit, unlike `spec.combatLimit`, which
   *  is per card and would wrongly restrict the basic mode too. */
  | "oncePerCombatAtSuperior"
  /** "A vampire can play only one <card> at superior each ROUND" (Sideslip)
   *  — the same per-mode limit one scope shorter. Both read
   *  `CombatFrame.playedHistory` per VAMPIRE (wave 130).
   *  docs/dodges-design.md §3 */
  | "oncePerRoundAtSuperior"
  /** "A vampire can play only one <card> at superior each ACTION" (Form
   *  of Mist) — the per-action sibling, read off `ActionFrame.played`,
   *  which records the mode for exactly this. */
  | "oncePerActionAtSuperior"
  /** Combat card mode not usable during the first round (Walk of Flame). */
  | "onlyAfterFirstRound"
  /** Combat card mode only usable during the first round (Terror Frenzy). */
  | "onlyFirstRound"
  /** "…OPPOSING VAMPIRE gets +1 strength" (Drawing Out the Beast) — not
   *  usable when the opposing minion is an ally (owner ruling 2026-11-29).
   *  Also Terror Frenzy superior, Disarm, Pulled Fangs and Taste of Vitae
   *  ("cannot be played against an ally" [PIB 20121028]).
   *  docs/commons-design.md §2 */
  | "onlyVsVampire"
  /** "Only usable at the end of a round during which this vampire
   *  successfully INFLICTED MORE DAMAGE than the opposing vampire"
   *  (Disarm). Read off `CombatFrame.damageTakenThisRound`, which is
   *  incremented after prevention — so it already means "successfully
   *  inflicted". docs/combat-attachments-design.md §4 */
  | "onlyIfInflictedMoreThisRound"
  /** "Not usable by a vampire being burned or going to torpor" (Disarm).
   *  End of Round runs even when a combatant has just left the ready
   *  region (p. 32), so this case really arises. */
  | "byStillReadyCombatant"
  /** "Only usable if a minion attempts to block" / "…if this vampire is
   *  blocked, before block resolution": a block attempt on this action is
   *  underway. Reads `ctx.blockAttempt`, the field the `endAction` and
   *  `modifyStealth` effect gates read, so a hand card and a built card
   *  agree on when one is open (docs/hand-play-design.md §9.4 gap 1). */
  | "duringBlockAttempt"
  /** "Only usable if this vampire blocks, before block resolution" / "Only
   *  usable by a blocking vampire": a block attempt is underway and the
   *  minion playing the card is the one attempting it. The minion half is
   *  per candidate, beside the lock gate (§9.4 gap 1). */
  | "byBlockingMinion"
  /** "Cannot be used while a block is being attempted, or has already
   *  been successful" [ANK 20260316] (Mistaken Identity): no block attempt
   *  on this action is underway and none has succeeded. After failed or
   *  declined attempts it is fine. docs/brujah-antitribu-design.md §9.3 */
  | "notDuringOrAfterBlock";

/**
 * A condition on another party to the action (the acting minion or the
 * blocker), as `CardMode.actingIf` and `blockerIf` print it. Every field is
 * ANDed. "Younger" and "older" are capacity (p. 5), compared with the
 * minion PLAYING the card. docs/hand-play-design.md §9.6 pattern A
 */
export interface PartyCondition {
  /** "…a VAMPIRE": an ally fails. */
  vampire?: true;
  /** "…an ally or a younger vampire". */
  allyOrYounger?: true;
  /** "…a younger vampire": a vampire of lower capacity. */
  younger?: true;
  /** "…is an OLDER vampire", as a bar: an ally, or a vampire of capacity
   *  no higher, passes. */
  notOlder?: true;
  sects?: Sect[];
  notSects?: Sect[];
  /** "…a vampire WITHOUT A TITLE" (Cardinal Sin: Failure of Mission). An
   *  ally has no title, so pair it with `vampire`. */
  untitled?: true;
  /** Registry clan names. */
  clans?: string[];
  /** Has any of these Disciplines, at either level. */
  hasDiscipline?: string[];
  /** Has none of these Disciplines. */
  lacksDiscipline?: string[];
  /** Has none of these Disciplines at SUPERIOR ("…has superior Celerity
   *  [CEL]", Rooftop Shadow). */
  lacksSuperior?: string[];
  /** "…who is not Black Hand": the `blackHand` tag on an attached entry. */
  notBlackHand?: true;
  /** "…about to enter combat with an ALLY" (Gift of Sleep). */
  ally?: true;
  /** Prints one of these sub-types ("the acting wraith"). */
  tags?: string[];
  /** Prints none of these sub-types ("a NON-WEREWOLF ally or younger
   *  vampire", Devil-Channel: Throat). With `allyOrYounger`, asked only of
   *  an ally. */
  notTags?: string[];
  /** `blockerIf` only: holds when no block is being attempted. */
  ifAny?: true;
}

/** What an action IS, for `CardMode.actionIf`: a bleed or hunt by its
 *  kind, a political action by its flag, and equip / recruit / employ by
 *  the announcing card's type (p. 21–24). */
export type ActionSort = "bleed" | "hunt" | "equip" | "political" | "recruit" | "employ";

/** A condition on the current action (§9.6 pattern B). Every field is
 *  ANDed; a list inside one field is an OR. */
export interface ActionCondition {
  /** The action is one of these. */
  kinds?: ActionSort[];
  /** The action is none of these. */
  notKinds?: ActionSort[];
  /** true: directed (p. 25); false: undirected. */
  directed?: boolean;
  /** "…directed at a MINION you control" (`minion`), or "…at a minion or
   *  LOCATION you control" (`minionOrLocation`). */
  atYours?: "minion" | "minionOrLocation";
  /** "…directed at THIS VAMPIRE" (Unseen Hibernation): the one playing the
   *  card. A bleed is directed at a Methuselah, so it never is. */
  atPlayer?: true;
  /** "…an action to recruit or employ a WRAITH": the announcing card
   *  prints one of these sub-types. */
  announcedTags?: string[];
  /** "…an action requiring Necromancy [nec] or Giovanni": the announcing
   *  card requires one of these Disciplines or clans. */
  requiresAny?: { disciplines?: string[]; clans?: string[] };
}

export interface CardMode {
  level: DisciplineLevel;
  /** "Only usable if a YOUNGER vampire is acting" (Sense the Sin), "…when a
   *  non-anarch minion is acting" (The Mole): a condition on the acting
   *  minion, which may be relative to the minion playing this mode. Per
   *  mode, because a hand card's timing is per line.
   *  docs/hand-play-design.md §9.6 pattern A */
  actingIf?: PartyCondition;
  /** "…if an ally or younger vampire attempts to block" (Mole's
   *  Tunneling): the same, on the minion attempting the block. Fails with
   *  no block attempt unless `ifAny` says the clause is a bar ("NOT usable
   *  if the blocking minion is an older vampire", Phantom Speaker). */
  blockerIf?: PartyCondition;
  /** "Only usable on an UNDIRECTED action" (Soar), "…during a bleed,
   *  hunt, or equip action" (The Guruhi Are the Land): a condition on the
   *  action itself. docs/hand-play-design.md §9.6 pattern B */
  actionIf?: ActionCondition;
  /** "Not usable by a blocking minion" (Babble superior): not by the minion
   *  attempting to block this action. §9.6 pattern C */
  notByBlocker?: true;
  /** "…about to enter combat with an acting younger vampire" (Obedience):
   *  played only by the acting minion or the minion attempting to block
   *  this action, and the OTHER of the two must meet this. `{}` asks only
   *  the first half. docs/hand-play-design.md §9.6 pattern D */
  opposingIf?: PartyCondition;
  /** KRCG discipline abbreviation(s): a string or array = "any one of
   *  these" ("[cel] or [pre]"); `{ all: [...] }` = "requires all"
   *  ("[pot][pre]", Iron Glare); null = no requirement. */
  discipline: string | string[] | { all: string[] } | null;
  /** Distinguishes multiple printed variants at the same level ("Maneuver
   *  or press") — becomes part of the option id. */
  variant?: string;
  /** Additional timing clauses that apply to this mode only. */
  usable?: UsabilityRule[];
  /** "Frenzy." printed on this line alone (Devil-Channel: Hands, Deep Song
   *  superior), where `CardSpec.frenzy` is a card that is one at every mode.
   *  `isFrenzyMode` reads both. docs/laibon-design.md §2, K3 */
  frenzy?: true;
  /**
   * Which half of a dual-typed `modifierOrReaction` card this mode
   * belongs to. REQUIRED on such a card unless its modes are polling-only
   * (Scalpel Tongue, Ominous Chorus), because the compiler picks its
   * candidate minions before the per-mode loop and would otherwise treat
   * the whole card as a reaction — which is exactly how Form of the Bat's
   * modifier half turned out to be unreachable.
   * docs/blocker-riders-design.md §5
   */
  role?: "modifier" | "reaction";
  /** Retainers: this mode's starting life ("[ani] 1 life / [ANI] 2
   *  life") — the mode chosen at announcement fixes the version (p. 22). */
  retainerLife?: number;
  /** Extra statics this printed version adds on top of permanent.statics
   *  (Dread Mastiff superior's press). */
  statics?: PermanentStatics;
  /** Allies: this mode's stat overrides (Freakish Conglomeration's
   *  superior has 4 life). */
  ally?: { life?: number; strength?: number; bleed?: number };
  effects: EffectPrimitive[];
}

export interface CardSpec {
  /** Stable KRCG id — must match src/cards/registry.json. */
  krcgId: number;
  /** Handler key — must match the registry card name exactly. */
  name: string;
  cardType:
    | "actionModifier"
    | "reaction"
    /** Dual-use: playable as an action modifier (by the acting minion) or
     *  a reaction (by others) — Ominous Chorus. */
    | "modifierOrReaction"
    /** Dual-use: some modes are action modifiers, others are combat cards
     *  (Swallowed by the Night, Swift Cover) — each mode is dispatched to
     *  the compiler its effects belong to. */
    | "modifierOrCombat"
    /** Action/Combat (Touch of Valeren) — split by mode, each half handed
     *  to the compiler that owns its law. */
    | "actionOrCombat"
    | "action"
    | "combat"
    | "master"
    /** An EVENT: put into play with a DISCARD phase action, once each
     *  game (p. 37). Compiled as a master that lives in a different
     *  window. docs/events-design.md §1 */
    | "event"
    | "equipment"
    | "retainer"
    | "ally"
    | "politicalAction"
    /** A CRYPT card — a vampire. Never played from hand (it is influenced
     *  out of the uncontrolled region), so it has no cost, no modes and
     *  no play window. Its ability text rides into play as a
     *  SELF-ATTACHED ENTRY on the minion, exactly as an ally's does, which
     *  is what lets the whole `permanent` vocabulary apply to it
     *  unchanged (docs/crypt-plan.md §2). */
    | "crypt";
  bloodCost: number;
  /** Master cards burn pool when played; equipment at resolution. */
  poolCost?: number;
  /** "Cost: X pool" (Secret Horde, Bounty). X is chosen AS THE CARD IS
   *  PLAYED and rides on the option as `xPool`, one option per X from 0
   *  up — "X can be zero, but not less than zero" [LSJ 20030502]. It is
   *  part of the cost, so a cancelled card still pays it (Important terms,
   *  "Cancel a card"). docs/x-cost-investments-design.md §2 */
  poolCostX?: boolean;
  /** Trifles refund one master phase action per phase (p. 10). */
  trifle?: boolean;
  /**
   * "More than one Discipline can be used to play this card" (Make the
   * Misere, Break the Bonds, The Platinum Protocol). Modes are normally
   * EXCLUSIVE — pick one — and these are ADDITIVE: the acting minion
   * applies every mode whose Discipline they have, plus every mode with
   * `discipline: null` (the card's unconditional clause).
   *
   * So enumeration emits no mode segment to choose — the actor's
   * Disciplines already decide, and offering a choice would offer a lie —
   * and the affordability and requirement gates run once, on the card.
   * docs/rush-outcome-design.md §6
   */
  multiDiscipline?: boolean;
  /** Combat cards: "a vampire can play only one X each round/combat". */
  combatLimit?: "round" | "combat";
  /** Unique: a seat may not voluntarily play a second copy (p. 17).
   *  Cross-player contests are not modeled yet (see CLAUDE.md gaps). */
  unique?: boolean;
  /** "You still control this card" on a minion card that goes on another
   *  Methuselah's minion (Phantasmagoria): an action on the card is directed
   *  at you, not at the minion's controller (p. 16).
   *  docs/tzimisce-design.md §8.7 */
  playerKeepsControl?: true;
  /** "A Methuselah may have only one X in play" (Communal Haven: Temple):
   *  the per-seat gate `unique` has, WITHOUT the card being unique — two
   *  Methuselahs may each hold one, and nothing is contested (p. 17).
   *  docs/malkavian-design.md §9 */
  onePerMethuselah?: boolean;
  /** "Put Charnas on a minion (this is a +1 stealth Ⓓ action if the target
   *  minion is controlled by another Methuselah)" — a retainer employed
   *  onto ANY minion in play, not only the actor. Still an employ action
   *  whatever the target [ANK 20230408]; directed only when the target is
   *  another Methuselah's. docs/first-blood-tremere-design.md §1 */
  employOnAnyMinion?: boolean;
  /** "The blocking minion's controller can burn 1 pool to cancel this
   *  card as it is played" (True Love's Face) — pay-to-cancel, the gate
   *  built for Golconda: Inner Peace. The payer is computed from the
   *  STATE at push time, not from the option's params, because "the
   *  blocking minion" is a fact about the live block attempt.
   *  The cost is NOT refunded: only a card that prints "its cost is not
   *  paid" (Sudden Reversal) refunds. docs/cheap-tail-design.md §6 */
  payToCancel?: {
    pool: number;
    /** `blocker` — the blocking minion's controller (True Love's Face).
     *  `opposingMinion` — the other combatant's controller, which is who
     *  "they" is on a combat card (Target Vitals). `anyMethuselah` — "ANY
     *  Methuselah can cancel this card" (Personal Involvement). */
    who: "blocker" | "opposingMinion" | "anyMethuselah";
    /** "The blocking MINION can burn 1 blood or life to cancel this card
     *  as it is played. [AUS] … requires 1 additional blood or life"
     *  (Crocodile's Tongue) — paid by the minion, not in pool, by level.
     *  An ally's life is its blood, so one number covers both. Only with
     *  `who: "blocker"`. docs/first-blood-toreador-design.md §1 */
    blockerBlood?: Partial<Record<"basic" | "superior", number>>;
    /** "(the cost of this card is not paid in that case)". */
    refundsCost?: boolean;
    /** The card currency: "discard two COMBAT cards to cancel this card
     *  as it is played" (Target Vitals). docs/round-end-design.md §3 */
    discardCombatCards?: number;
  };
  /** A master TROPHY (p. 9, p. 41). `permanent` says what it does on a
   *  vampire; played by a master phase action it enters play unawarded,
   *  with none of it, and an award gives it the rest. "A vampire may have
   *  no more than two Trophy: Libraries" is `maxPerVampire`.
   *  docs/hand-play-design.md §9.7 */
  trophy?: {
    maxPerVampire?: number;
    /** "Put 2 counters on this card" (No Questions), "when this card is
     *  placed on a vampire, put five counters on it" (Wealth): put on at
     *  the award, since an unawarded trophy has no effect (p. 9). */
    counters?: number;
    /** "If this card would be moved to a non-sterile vampire, that
     *  vampire's controller takes control of it instead, and it becomes a
     *  non-unique vampire of the same clan and sect as that vampire with 2
     *  capacity … Move 2 blood from the blood bank to this new vampire"
     *  (Trophy: Progeny). The Discipline search is `searchDiscipline`,
     *  the token vampires' own. */
    becomesVampire?: { capacity: number; blood: number };
  };
  /** Masters/equipment/retainers that stay in play: their statics and
   *  tags. For allies this is the self-attached entry carrying the ally's
   *  own card text. */
  permanent?: {
    where: "seat" | "bearer";
    statics: PermanentStatics;
    tags?: string[];
    /** Clan/sect-locked location: "Lock to give a [clan/sect] minion you
     *  control +N stealth/intercept" (docs/clan-sect-design.md §4);
     *  "uncontrolledBlood" locks during the influence phase to add blood
     *  to an uncontrolled vampire of the clan (Arcane Library etc.). */
    lockGrant?: {
      grant:
        | "stealth"
        | "intercept"
        | "uncontrolledBlood"
        | "votes"
        /** "+1 bleed during that action" (Club Illusion). */
        | "bleed"
        /** "After action resolution, if that action was successful,
         *  unlock the acting minion" (Warsaw Station) — a rider, not a
         *  measurable bonus, so `amount` is ignored. */
        | "unlockOnSuccess";
      /** "…to give a Follower of Set you control +1 stealth, +1 intercept,
       *  OR +1 bleed" (Saatet-ta) — one lock, three answers, so the CHOICE
       *  is the option list rather than a frame. `grant` above stays the
       *  first of them, so no existing card moves.
       *  docs/mummies-design.md §2 */
      grants?: Array<"stealth" | "intercept" | "bleed">;
      amount: number;
      clan?: string;
      sect?: Sect;
      /** "…you control" vs any (Anarch Railroad). */
      ownOnly?: boolean;
      /** "…to give a VAMPIRE you control +1 intercept" (Club Zombie) — with
       *  no clan or sect named, nothing else keeps an ally blocker out.
       *  docs/master-intercept-design.md §3 */
      vampireOnly?: boolean;
      /** "During an undirected action, …" (Wall Street Night) — the
       *  intercept is only on offer against an undirected action (p. 25). */
      undirectedOnly?: boolean;
      /** "…to give 3 additional votes TO A VAMPIRE with a capacity above 6"
       *  (Esgrima) — any Methuselah's ready vampire, one option each; the
       *  votes are that vampire's, cast with its group (p. 28).
       *  docs/keepers-of-tradition-design.md §0 item 3 */
      toVampire?: boolean;
      /** "…during the referendum OF A POLITICAL ACTION" (Esgrima): never a
       *  blood hunt. */
      politicalOnly?: boolean;
      /** Oxford University: "lock and burn X pool → +2X votes" — the
       *  amount is `amount` × X, enumerated over affordable X. */
      perPoolX?: boolean;
      /** Power Structure: "give each [clan] you control +N votes" — the
       *  granted total is `amount` × (# of your ready vampires of the
       *  clan/sect), rather than a flat `amount`. */
      perClanMinion?: boolean;
      /** "…a Ravnos with capacity 5 or more you control" (Kumpania).
       *  Read through capacityOf(), so a granted +1 capacity counts. */
      minCapacity?: number;
      /** "…each TITLED Camarilla vampire you control" (Elysium: The
       *  Palace of Versailles). docs/politics-locations-design.md §3 */
      titled?: boolean;
      /** "…you can burn N pool to get +M votes" (Ferraille) — a FIXED
       *  price, unlike `perPoolX`, which enumerates X. */
      poolCost?: number;
      /** "…with an ADDITIONAL +1 vote if the card named /Ventrue
       *  Headquarters/ is not in play" (The Mausoleum, Venice). "In play"
       *  is ANY Methuselah's, not just this card's controller.
       *
       *  The amount is now asked in two places — the option's label and
       *  the grant itself — so both go through one `voteAmount` helper.
       *  A label that disagrees with the grant is the exact drift CLAUDE.md
       *  warns about, and it would show up as a player being told "+2" and
       *  being given 1. */
      extraUnlessInPlay?: { card: string; amount: number };
      /** "ONCE EACH TURN, …" (Ferraille) — reads
       *  `PermanentInPlay.usedThisTurn`, cleared on TurnBegan. */
      oncePerTurn?: boolean;
      /** "Not usable during the first action in a minion phase"
       *  (Channel 10) — see docs/lock-grant-locations-design.md §2. */
      notFirstMinionAction?: boolean;
      /** "You can lock this card AND burn N pool to give a minion
       *  controlled by another Methuselah +X intercept" (KRCG News
       *  Radio): a second option off the same lock, for a blocker this
       *  card's controller does not control. */
      otherMethuselah?: { poolCost: number };
      /** "…even if stealth is not yet needed" (Creepshow Casino) —
       *  overrides the p. 26 gate, the same rule `evenIfNotNeeded`
       *  carries for a card in hand.
       *  docs/action-time-locations-design.md §2 */
      evenIfNotNeeded?: boolean;
      /** Fires "as the action is ANNOUNCED" (Creepshow Casino, Warsaw
       *  Station) rather than while a block attempt is live. Read, like
       *  `onlyAsAnnounced`, as state A with no attempt underway. */
      atAnnouncement?: boolean;
      /** "The chosen vampire CAN BURN 1 BLOOD to get +1 intercept" (The
       *  Rumor Mill), "an Anarch can burn 1 blood" (Club Illusion) — a
       *  cost paid by the RECIPIENT, not by this card's controller, and
       *  the reason they may decline. */
      recipientCost?: { blood: number };
      /** "…the CHOSEN vampire can burn 1 blood" (The Rumor Mill, Pentex™
       *  Loves You!): the lock only chooses the vampire. Its controller may
       *  then burn `recipientCost`, once, in the same action
       *  (`grantBurnForIntercept`, `grantBurnForBleed`), so nobody spends
       *  another Methuselah's vampire's blood. Without it, the bearer's own
       *  use is the consent (Club Illusion). docs/tzimisce-design.md §8.7 */
      recipientDecides?: boolean;
      /** "Choose A VAMPIRE" (The Rumor Mill) — any Methuselah's, one
       *  option each, rather than the acting minion or the blocker. */
      anyVampire?: boolean;
      /** "Give A MINION +N intercept" (WMRH Talk Radio) — the blocker,
       *  but with no "you control", so any Methuselah's, and with no pool
       *  cost, unlike `otherMethuselah`. */
      anyController?: boolean;
      /** Club Illusion is a standing permission, not a lock: using it
       *  neither locks the card nor is limited by the card being locked. */
      noLock?: boolean;
      /** "Once as they announce a bleed action" (Club Illusion) — once
       *  per ACTION, tracked on the ActionFrame (§4). */
      oncePerAction?: boolean;
      /** "If that minion does not block the action, burn N pool after
       *  action resolution" (WMRH Talk Radio) — charged to this card's
       *  controller. */
      notBlockPoolPenalty?: number;
    };
    /**
     * "You can lock this location AFTER RESOLUTION OF A SUCCESSFUL ACTION
     * requiring Hecata or Oblivion [obl] to add 1 blood to a Hecata you
     * control" (Cappadocian Crypt).
     *
     * Its own clause rather than another `lockGrant` knob: `lockGrant`
     * grants a measurable bonus for an action in flight, and this fires
     * once the action is over and moves blood.
     * docs/blood-locations-design.md §5
     */
    afterActionBlood?: {
      amount: number;
      /** "add N blood to a \<clan\> you control" — the RECIPIENT. */
      clan?: string;
      /** "an action requiring \<clan\>" — read off the acting card's
       *  `CardHandler.requiresClans`. */
      requiresClan?: string[];
      /** "…or Oblivion [obl]" — `CardHandler.requiresDisciplines`. Either
       *  list matching is enough; the card says "or". */
      requiresDiscipline?: string[];
      /** "…of a SUCCESSFUL action". */
      successOnly?: boolean;
    };
    /**
     * "You can lock this card to CANCEL A FRENZY CARD as it is played on a
     * \<clan\> you control (cost is still paid)" (Meditative Grove) — an
     * in-play cancel, so the handler opts into the as-played window
     * (`abilityInAsPlayed`). docs/blood-locations-design.md §6
     */
    frenzyCancel?: { clan?: string };
    /**
     * "Once each turn, a Sabbat vampire can call a referendum to have
     * their controller gain 2 pool as a +1 stealth political action"
     * (Black Forest Base) — a granted POLITICAL action with an ordinary
     * payout, where `vulnerableTo.via: "politicalAction"` is specifically
     * a referendum to burn this card.
     * docs/politics-locations-design.md §5
     */
    politicalGrant?: {
      /** `self`: "BENJAMIN can call a referendum…" — only the vampire this
       *  crypt card IS (docs/first-blood-nosferatu-design.md §3). */
      who?: { clan?: string; sect?: Sect; minCapacity?: number; self?: boolean };
      stealth?: number;
      oncePerTurn?: boolean;
      /** What a passed referendum does. `handSizeForGame`: "+1 hand size
       *  until the end of the game" for the caller. */
      effect: { gainPool: number; handSizeForGame?: number };
    };
    /** Master that attaches to a chosen own vampire of this clan on play
     *  (Sight Beyond Sight), applying `statics` to the bearer. */
    attachClan?: string;
    /** Master put on ANY ready minion, including another Methuselah's
     *  (Pentex™ Subversion). The card stays controlled by the player who
     *  played it (p. 16), so its own clauses answer to them. */
    attachAnyMinion?: boolean;
    /** The general "put this card on <a minion>" targeting
     *  (docs/granted-rush-design.md §5) — `attachClan`/`attachAnyMinion`
     *  are the older sugar for two special cases of it. A card that lands
     *  on a minion its player does not control still answers to its
     *  player (p. 16). */
    attach?: {
      /** Whose minion: your own, your prey's, any Methuselah's, or one
       *  "controlled by another Methuselah" (Legacy of Caine). */
      scope: "own" | "prey" | "any" | "others";
      kind?: "vampire" | "ally";
      clan?: string;
      sect?: Sect;
      /** "…on a ready vampire WHO FOLLOWS THE PATH OF \<x\>" (Terrifying
       *  Visage). A printed crypt trait, filtered exactly like clan and
       *  sect beside it (docs/path-cards-design.md §3). */
      path?: string;
      /** "…with capacity 8 or more" (Regent). */
      minCapacity?: number;
      /** "…with capacity BELOW 8" (New in Town). */
      maxCapacity?: number;
      /** "…who was moved to the ready region in any Methuselah's influence
       *  phase since your last turn" (New in Town), or "who entered your ready
       *  region during your last influence phase" (Legendary Vampire). Asked
       *  of the seat playing the card, through `enteredInInfluencePhase`.
       *  docs/laibon-design.md §2, K2 */
      enteredInInfluence?: "anySinceYourLastTurn" | "yourLast";
      /** "Cannot be put on a vampire with superior Celerity [CEL]" — the
       *  Discipline master cards have nothing to give a vampire already at
       *  superior in that Discipline. */
      notSuperiorDiscipline?: string;
      /** "Put this card on a LAIBON OR on a VAMPIRE WITH PROTEAN [pro]"
       *  (Abombwe) — a UNION: the minion passes if any one entry matches.
       *  A Discipline is at any level, read through `disciplinesOf`.
       *  docs/data-cards-plan.md §7.2 */
      anyOf?: Array<{ sect?: Sect; clan?: string; discipline?: string }>;
      /** "Play on a vampire WHO HAS COMMITTED DIABLERIE SINCE YOUR LAST
       *  TURN" (Rogue) — "your current turn does" count [LSJ 20020429].
       *  docs/marked-vampires-design.md §3 */
      diablerizedSinceYourLastTurn?: boolean;
      /** "…on a vampire", not "a ready vampire" (p. 44, "Target"). Now
       *  the default for every attach (`readyOnly` is the exception);
       *  kept so the specs that said it still read. */
      inTorporToo?: boolean;
      /** "Put this card on a READY vampire" — the card prints it. Without
       *  it, a vampire in torpor is a legal target (owner ruling
       *  2026-12-02; docs/tremere-antitribu-design.md §6.7). */
      readyOnly?: boolean;
      /** "…on a ready NON-TITLED, NON-ANARCH vampire" (Galaric's Legacy). A
       *  dormant title counts as untitled [ANK 20190211], and a minion with
       *  no sect meets `notSect`. docs/anarchs-design.md §8.2 */
      untitled?: true;
      notSect?: Sect[];
      /** "…to MAKE THEM ANARCH" (Galaric's Legacy): the bearer joins this
       *  sect just before the card lands, so its own `burnOnSectChange`
       *  isn't set off by it. docs/anarchs-design.md §8.2 */
      becomesSect?: Sect;
      /** "Put this card on a BLACK HAND vampire" (Dominion) — the
       *  `blackHand` tag on an attached entry, the trait `notBlackHand`
       *  reads. docs/malkavian-design.md §8 */
      blackHand?: boolean;
    };
    /** "A vampire can have only one archetype" — at most one card
     *  carrying this key may sit on a given minion. */
    exclusiveKey?: string;
    /** "Once each combat, before range is determined, White Lily can
     *  equip with a weapon from your hand (requirements and cost apply as
     *  normal)" — compiled by `addCombatEquip`, the helper the hand
     *  vampires' `combatEquip` uses. docs/malkavian-design.md §14.4 */
    combatEquip?: { tags: string[]; once?: true; unlessHolding?: string[] };
    /** "During your influence phase, this minion may equip with a
     *  non-location, non-unique equipment card from your hand" (Pier 13) —
     *  once each influence phase (p. 16), not an action, and in torpor too
     *  (owner, 2026-12-22). docs/brujah-antitribu-design.md §10.4 */
    phaseEquip?: { nonUniqueOnly?: boolean; nonLocationOnly?: boolean };
    /** "…they can equip with the FIRST equipment you find in your library
     *  as a +N stealth equip action" (Vast Wealth) — a granted action
     *  whose effect is a deterministic search (§4). */
    searchEquipGrant?: { stealth?: number; cardTypes: PlayCostCardType[] };
    /** "Any other Gangrel can search his or her controller's library for an
     *  Animalism, Fortitude or Protean Master: Discipline card and move it to
     *  himself or herself as a +1 stealth action" (Lord Ashton): any
     *  Methuselah's vampire of `clan` but the bearer, on its own turn. The
     *  card is moved, not played: no cost, and no master phase action.
     *
     *  HIDDEN: the option can't say whether the library has a match, and the
     *  search is asked about, and the library shuffled, either way.
     *  `masters` is each card that the text names, with its Discipline.
     *  docs/anarchs-design.md §8.8 */
    masterSearchGrant?: { clan: string; masters: Record<string, string>; stealth: number };
    /** Cards held OUT OF PLAY on this card (docs/library-search-design.md
     *  §5): Black Market Cache, Shilmulo Tarot, Fleshforge Chamber. */
    store?: {
      /** Face up (public) or face down (owner may look — p. 14). */
      faceUp: boolean;
      /** How the store is filled the moment the card enters play. */
      fillOnEntry?: {
        /** "Search your library for up to N …" vs "move the top N cards"
         *  vs "with any number of cards requiring Protean from YOUR HAND"
         *  (Gift of Proteus, Storage Annex). The hand fill is asked ONE
         *  CARD AT A TIME rather than as a subset: a subset choice over a
         *  hand is a power set of it (docs/store-plays-design.md §4). */
        from: "search" | "libraryTop" | "hand";
        /** "Up to four"; `"all"` is "any number" (Gift of Proteus). */
        count: number | "all";
        cardTypes?: PlayCostCardType[];
        nonUniqueOnly?: boolean;
        /** "…cards REQUIRING Protean [pro]" — the discipline a candidate
         *  must require in SOME mode, which is the printed requirement
         *  (a card requiring it only at superior still requires it). */
        requires?: string;
        /** "PUT a card from your hand face down on this card when you play
         *  it" (Storage Annex) — no "find nothing" answer. */
        mandatory?: boolean;
      };
      /** "If you would draw a card from your library, you can draw one of
       *  those cards instead." */
      redirectsDraw?: boolean;
      /** "…while this Ravnos is ready" — gates `redirectsDraw` only. */
      requiresReadyBearer?: boolean;
      /** "…this RAVNOS" — gates `redirectsDraw` the same way. */
      redirectBearerClan?: string;
      /** "If this location has no cards on it, burn it." */
      burnWhenEmpty?: boolean;
      /** "During your unlock phase, you can move the top card of your
       *  library to this equipment." */
      addTopInUnlockPhase?: boolean;
      /** "During your master phase, you can put a <ghoul> from your hand
       *  on this location." */
      addFromHandInMasterPhase?: {
        cardTypes?: PlayCostCardType[];
        tags?: string[];
        /** "…IF IT DOESN'T ALREADY HAVE ONE" (Delivery Truck) — a store
         *  that holds at most this many. */
        max?: number;
        /** "…a NON-LOCATION equipment card" (Delivery Truck). The printed
         *  sub-types a candidate must NOT carry, the mirror of `tags`. */
        notTags?: string[];
      };
      /** "<Clan> you control can play cards from this location as if from
       *  your hand (requirements and cost apply as normal)."
       *
       *  "AS IF FROM YOUR HAND" is exactly that: the card is offered
       *  wherever the ordinary hand-play enumerator would offer it — in
       *  combat, in a reaction window, as an action — and not in one
       *  hand-picked window. `bearer` is "THIS Gangrel / THIS Follower of
       *  Set can play these cards", a store that only its own bearer may
       *  draw on. docs/store-plays-design.md §2 */
      playableFrom?: { clan?: string; bearer?: boolean };
      /** "During your master phase, you may EXCHANGE a card in your hand
       *  for the card on this Storage Annex" — a one-for-one swap, so the
       *  store never grows and never empties. */
      exchangeWithHandInMasterPhase?: boolean;
      /** "Lock this card to move a LIBRARY CARD FROM YOUR ASH HEAP (or
       *  your PREY's) to this card, face down" (Maabara, The Erciyes
       *  Fragments). The ash heap is public (p. 16), so the choice is a
       *  real one and the card names which heap.
       *  docs/ash-heap-resource-design.md §3 */
      addFromAshHeap?: {
        whose: "own" | "prey";
        /** "Only 1 card can be on this card at a time" (Erciyes). */
        max?: number;
      };
      /** "You may use a master phase action to move a card from this
       *  location to the TOP of your library" (Maabara) — the way back
       *  out, and the reason the store is worth filling. */
      toLibraryInMasterPhase?: "top" | "bottom";
      /** "When that card is burned, REMOVE IT FROM THE GAME instead"
       *  (Erciyes) — a card taken from a prey's ash heap never goes back
       *  into one. docs/ash-heap-resource-design.md §4 */
      removeFromGameWhenBurned?: boolean;
    };
    /** "Lock during your discard phase to move a card from your ash heap
     *  to the BOTTOM of your library" (Waste Management Operation) — the
     *  same family as `store.addFromAshHeap` with no store at all: the
     *  card goes straight back to the library. `window` is printed on the
     *  card and is not the master phase.
     *  docs/ash-heap-resource-design.md §3 */
    ashToLibrary?: { to: "top" | "bottom"; window: "discard" | "master" };
    /** "<Some Methuselah> burns N pool during their unlock phase" — the
     *  standing tax this whole family is built around
     *  (docs/pool-drain-design.md §3). */
    unlockDrain?: {
      /** Whose unlock phase fires it: anyone's, the controller's prey, or
       *  "each of your PREDATOR AND PREY" (Arcanum Chapterhouse). */
      whose: "any" | "prey" | "predatorOrPrey";
      amount: number;
      /** What must hold for the drain to apply. Absent = unconditional. */
      when?:
        | { kind: "noReadySect"; sect: Sect }
        | { kind: "controlsNonSect"; sect: Sect }
        | { kind: "bearerInTorpor" };
      /** "…for EACH vampire in torpor they control" (Augury of Doom):
       *  charged once per matching vampire rather than once. */
      perTorporVampire?: boolean;
      /** "…for EACH HUNTING GROUND he or she controls" (Arcanum
       *  Chapterhouse) — `perTorporVampire`'s sibling, counting cards in play
       *  by their `huntingGround` tag. docs/stores-you-fill-design.md §4 */
      perHuntingGround?: boolean;
    };
    /** "During each Methuselah's unlock phase, that Methuselah burns 1 pool
     *  UNLESS THEY BURN A VAMPIRE they control with capacity 4 or more to
     *  burn this card" (Antediluvian Awakening): `unlockDrain` with a way
     *  out, asked of the Methuselah whose phase it is and mandatory. With no
     *  such vampire there is nothing to ask. docs/sabbat-clans-design.md §8 */
    unlockDrainOrBurnVampire?: { pool: number; minCapacity: number };
    /** "For each counter on this card, that Methuselah burns 1 pool OR
     *  \<something else\>" — a toll of X units where the PAYER chooses how
     *  each unit is paid (docs/unlock-tolls-design.md §2).
     *
     *  The sibling of `unlockDrain`, which charges pool and asks nothing.
     *  Raised as a repeated, non-optional ChoiceFrame addressed to the
     *  Methuselah whose unlock phase it is. */
    unlockToll?: {
      /** Whose unlock phase pays it. */
      whose: "others" | "prey";
      /** The second way to pay one unit; pool is always the first.
       *  - `blood` — "burns 1 blood from a vampire they control"
       *  - `randomDiscard` — "cards at random from their hand"
       *  - `removeAshHeapCard` — "remove a library card at random in
       *    their ash heap from the game" */
      alternative: "blood" | "randomDiscard" | "removeAshHeapCard";
    };
    /** "During your unlock phase, add N counters to this card" — the
     *  unconditional accumulator (The Gate of Acheron, Constant
     *  Revolution). Powerbase: Madrid's capped, optional version is a
     *  different clause and stays bespoke (docs/unlock-tolls-design.md §3). */
    unlockCounter?: {
      amount: number;
      /** "MOVE 1 counter FROM YOUR POOL to this card" (Smiling Jack) — the
       *  counter is bought, not conjured. p. 50 rules it mandatory "even
       *  if it ousts you", so it is not gated on being able to afford it. */
      fromPool?: boolean;
    };
    /**
     * The Powerbases whose text is a BLOOD BANK on the table: blood sits
     * on the card, the controller draws it down a little each turn, and a
     * minion of another Methuselah can take the whole pile as a Ⓓ action
     * (docs/blood-banking-locations-design.md).
     *
     * The store is `PermanentInPlay.counters` — the Wasserschloss Anif
     * precedent. A blood on a card and a counter on a card are the same
     * physical counter (p. 5); nothing downstream needs to tell them
     * apart, and the raid clause (`vulnerableTo.outcome: "takeCounters"`)
     * reads the same field.
     */
    bloodStore?: {
      /** "Put 5 blood on this card when it is played" (Mexico City), or
       *  "put X blood on this card, where X is the capacity of a ready
       *  Sabbat vampire you control" (Barranquilla).
       *
       *  The second takes the LARGEST eligible vampire rather than raising
       *  a choice frame. That is not a shortcut: this card pays its
       *  controller 1 pool a turn and its counter-play BURNS it rather
       *  than stealing the blood, so more counters is strictly better in
       *  every line of play and the question has exactly one answer. A
       *  frame here would only ask it. */
      start?:
        | number
        | { capacityOfReady: { sect?: Sect; clan?: string } }
        /** "…with X blood where X is the number of Methuselahs in the game"
         *  (Slave Auction) — the standing ones, at play. */
        | { perMethuselah: true }
        /** "…with 1 blood on it for each Ventrue antitribu you control"
         *  (Ventrue Investment), ready or not. With none it burns at once,
         *  as a store sized by X does. docs/sabbat-clans-design.md §8 */
        | { perClan: string }
        /** "Move 2X blood … to this card" (Secret Horde), "put X+1
         *  counters on this card" (Bounty) — X being the `poolCostX`
         *  chosen at play. A store sized by X that starts EMPTY burns at
         *  once when it is `burnWhenEmpty` [LSJ 20070308]; no other store
         *  does (Powerbase: New York enters empty on purpose).
         *  docs/x-cost-investments-design.md §2.3 */
        | { perX: number; plus?: number };
      /** What the controller may do with the store, and in which window. */
      offers?: BloodStoreOffer[];
      /** "During each of your unlock phases, move N blood from this card
       *  to your pool" — no "may" (Powerbase: Mexico City). */
      unlockToPool?: number;
      /** "Burn this card if it has no blood" (Mexico City, Barranquilla)
       *  and "burn this card when the last blood counter on it is
       *  removed" (New York) are ONE rule here: the check runs after every
       *  CHANGE and never at put-in-play. That is what lets New York —
       *  which enters empty by design and is bought up later — survive its
       *  own first turn, without a second knob to get backwards. */
      burnWhenEmpty?: boolean;
    };
    /** "Lock this card and burn 1 pool OR 1 blood from a ready \<clan\>
     *  you control during your master phase to move a \<clan\> from
     *  torpor to THEIR CONTROLLER's ready region" (Chantry). Any
     *  Methuselah's, and they go home rather than to the location's
     *  controller. docs/crypt-and-uncontrolled-design.md §4 */
    torporRescue?: { clan: string };
    /** "You can use N transfers to \<draw from your crypt and remove an
     *  uncontrolled crypt card\>" and "…to burn this card and gain N
     *  pool" (Wider View). §2 */
    transferAbilities?: {
      cryptDraw?: { transfers: number };
      cashOut?: { transfers: number; gainPool: number };
      /** "Lock during your influence phase to get +1 transfer" (Ennoia's
       *  Theater) — the currency GAINED rather than spent, and the only
       *  thing in the pool that adds to it after the phase has opened.
       *  `burnEdge` is Mapatano Utando's price for four of them.
       *  docs/transfer-currency-design.md §2 */
      gain?: { transfers: number; lock?: boolean; burnEdge?: boolean };
      /** "ANY Methuselah can burn this card by burning N pool and spending
       *  M transfers during HIS OR HER influence phase" (Whispers of the
       *  Nictuku) — the counter-play to a card that taxes the table, paid
       *  in the payer's own currency on the payer's own turn. §4 */
      burnByAnySeat?: { transfers: number; poolCost: number };
      /** "A Methuselah may spend N transfers and remove a vampire in his or
       *  her uncontrolled region from the game to search for any card in
       *  his or her library and put it in his or her hand (discarding and
       *  shuffling afterward)" (Inconnu Tutelage). §5 */
      tutor?: { transfers: number };
      /** "While \<this vampire\> is ready, you can use 4 transfers to
       *  search your library (shuffle afterward) and/or hand for a MAGE
       *  ALLY HE COULD PLAY. Put that ally in play … and pay its cost as
       *  normal" (Antonio d'Erlette). `tag` is the printed sub-type the
       *  ally must carry; requirements are read on the bearer, and cost
       *  cuts apply [LSJ 20090920-2]. docs/tremere-antitribu-design.md §4 */
      fetchAlly?: { transfers: number; tag: string };
    };
    /** "Lock to get +1 hand size this turn" (Ennoia's Theater) — a grant
     *  on the TURN frame, which is what makes it lapse after the discard
     *  phase rather than before it (docs/temporary-hand-size-design.md). */
    handSizeLock?: { amount: number };
    /** "During your unlock phase, you may lock this card and discard TWO
     *  COPIES OF THE SAME CARD from your hand to gain 1 pool (draw
     *  afterward)" (Specialization) — the only card in the pool that reads a
     *  DUPLICATE in hand, which is a question about the hand's shape rather
     *  than about any one card. docs/hand-churn-design.md §3 */
    pairForPool?: { window: "unlock"; lock?: boolean; pool: number };
    /** "After any Methuselah plays a Gehenna card, you may draw N additional
     *  cards if this vampire is ready. Discard down to your hand size
     *  afterward" (Servitor of Irad). §5 */
    gehennaDraw?: { cards: number; requiresBearerReady?: boolean };
    /** "He burns N blood after any Methuselah plays a Gehenna event"
     *  (Antara): not a choice, for each copy played, in torpor too
     *  [LSJ 20011022], and nothing with no blood. A canceled event counts:
     *  "a cancelled card has no effect, but it is still considered played"
     *  (Important terms, "Cancel a card"). docs/red-list-design.md §8 */
    gehennaBurnsBlood?: number;
    /**
     * Moving what a minion CARRIES — their blood, or the equipment on them —
     * from one minion to another (docs/blood-and-gear-design.md).
     *
     * Three cards, one clause with different filters: between two ready
     * Sabbat you control (Cathedral), from a ready Nosferatu onto the card
     * itself (The Spawning Pool), and across the table (Blood Trade).
     */
    carryTransfer?: {
      window: "master" | "unlock";
      /** "LOCK this card during your master phase to …" (Cathedral). Absent
       *  means the clause is free and p. 16's once-per-phase is the limit. */
      lock?: boolean;
      /** Who may give and receive. */
      /** `ready`: "…between any two READY Sabbat" (Cathedral) — printed;
       *  Blood Trade's "a vampire they control" is not (§6.7). */
      who?: { sect?: Sect; clan?: string; ready?: boolean };
      /** "…move N blood between them." */
      blood?: number;
      /** "…to THIS CARD" (The Spawning Pool): the blood becomes a counter on
       *  the card, which another clause then counts. */
      toCard?: boolean;
      /** "…TRANSFER EQUIPMENT and/or…" (Cathedral) — one option per
       *  equipment on a candidate, per other candidate. §3 */
      equipment?: boolean;
      /** "…to a vampire controlled by ANOTHER Methuselah" (Blood Trade). */
      crossSeat?: boolean;
      /** Offered to EVERY Methuselah in their own phase: one card in one play
       *  area ruling the table (Blood Trade is a Gehenna event). */
      anySeat?: boolean;
    };
    /** "Lock to move blood, equipment and/or retainers between any two ready
     *  vampires you control. Cannot be used during an action" (Heidelberg
     *  Castle, Germany): one lock, as many moves as its controller likes, each
     *  way (`pairmoves.ts`). In their own master, minion, and discard phases,
     *  and between two actions of another Methuselah [ANK 20210608]. All that
     *  an action causes is still during it: a queued combat, damage after its
     *  resolution, a diablerie's blood hunt [ANK 20171124] [LSJ 20090722-2].
     *  docs/red-list-design.md §8 */
    moveBetweenVampires?: true;
    /** "If she hunts, you may move 1 of the blood she gains to your pool"
     *  (Rabbat): at full capacity too, because it goes there directly
     *  [LSJ 20050331]. Asked just before a hunt that gains blood pays.
     *  docs/red-list-design.md §8 */
    huntBloodToPool?: true;
    /** "If a minion you control blocks a bleed against you, you may lock this
     *  card during the SECOND ROUND of the resulting combat to inflict 1
     *  damage to the acting minion FOR EACH BLOOD on this card. This damage
     *  cannot be prevented" (The Spawning Pool). §4 */
    blockedBleedPunish?: { round: number; perCounter: number };
    /** "Lock during your unlock phase to burn a vampire in torpor with no
     *  blood" (Crematorium) — the simplest thing a card can do to a torpid
     *  vampire, and the only one that needs no diablerie.
     *  docs/torpor-prey-design.md §5 */
    burnTorpid?: { window: "unlock"; requireNoBlood?: boolean };
    /** "Burn all boons. No more boons can be put in play" (Blood Trade) —
     *  both halves read the `boon` KEYWORD, which one card in the pool
     *  already carries. §5 */
    barsBoons?: boolean;
    /**
     * "…may burn 1 blood to unlock" (docs/pay-to-unlock-design.md) — one
     * offer in four windows, and the reason the wave is one wave.
     *
     * The offer belongs to the BEARER'S CONTROLLER, not to the card's: three
     * of these four cards are played onto somebody else's vampire, and it is
     * their blood and their unlock. §3
     */
    payToUnlock?: {
      /** The price in the payer's blood (Detection's 1). */
      blood: number;
      /** The price in the CONTROLLER'S pool instead (Infernal, p. 40: "they
       *  may burn 1 pool to unlock that Infernal minion"). A cost, so a
       *  Methuselah may pay their last pool and be ousted (owner ruling
       *  2026-12-05; hand-play §9.7 answer 1). */
      pool?: number;
      /** The unlock may be bought for a minion in torpor. Infernal prints
       *  no "ready", so a torpid infernal minion stays locked until paid
       *  for; Detection's bearer must be ready. */
      evenInTorpor?: boolean;
      /** Which window it is offered in: the controller's unlock phase
       *  (Detection, Children of Osiris), their minion phase (Firebrand) or
       *  any action, to block into it (Eternal Vigilance). */
      window: "unlock" | "minion" | "action";
      /** Who unlocks — the bearer, every own vampire of a clan, or a ready
       *  younger vampire of a sect that the BEARER pays for. */
      who:
        | "bearer"
        | { clan: string }
        | { sect: Sect; youngerThanBearer?: boolean };
      /** "…to unlock AND ATTEMPT TO BLOCK" (Eternal Vigilance). */
      andBlock?: boolean;
      /** "ONCE EACH ACTION, this vampire can burn 1 blood to unlock and
       *  attempt to block" (Trophy: Domain): latched on the entry by the
       *  action's id (`payUnlockAction`). */
      oncePerAction?: boolean;
      /** "…to unlock and attempt to block an action DIRECTED AT A LOCATION
       *  YOU CONTROL" (General Perfidio Díos) — asked of the action's
       *  target card, and of who controls it now. docs/malkavian-design.md §9 */
      onlyAtOwnLocation?: boolean;
    };
    /**
     * The UNCONTROLLED REGION as something a card in play works on
     * (docs/uncontrolled-graduation-design.md). Four cards, one zone: two
     * of them name a vampire there when they arrive and work on that one
     * vampire for the rest of their life, one feeds whichever vampire is
     * there now, and one feeds it by killing a vampire in play.
     */
    uncontrolled?: {
      /** "…and choose a younger \<clan\> in your uncontrolled region"
       *  (Gather); "the controller chooses a vampire in his or her
       *  uncontrolled region" (Tomb) — asked as the card ARRIVES, and
       *  recorded on the entry (`linkedUncontrolled`). */
      chooseOnEntry?: { clan?: string; youngerOnly?: boolean };
      /** "During the influence phase, you may LOCK this card to move that
       *  vampire from your uncontrolled region to your ready region, with
       *  any counters he or she has, unless that vampire would contest a
       *  vampire in play" (Gather). */
      graduateChosen?: { lock?: boolean; notIfContest?: boolean };
      /** "For each blood counter you transfer to the chosen vampire during
       *  your influence phase, move one counter from the blood bank to this
       *  card" (Tomb) — the card matches the transfer, one for one. */
      matchTransfers?: boolean;
      /** "At the end of your influence phase, if the total number of
       *  counters on the chosen vampire AND ON THIS CARD equals or exceeds
       *  that vampire's capacity, you MAY move the vampire to the ready
       *  region" (Tomb) — an offer, so it is a ChoiceFrame and declining is
       *  legal. */
      graduateAtPhaseEnd?: boolean;
      /** "Burn this card (and the counters on it) when this vampire leaves
       *  the uncontrolled region" (Tomb). */
      burnWhenChosenLeaves?: boolean;
      /** "During your influence phase, REMOVE THIS VAMPIRE FROM THE GAME
       *  and move all the blood counters from that vampire to an older
       *  vampire in your uncontrolled region" (Social Ladder) — the bearer
       *  is what is spent, which is why the clause lives on an attached
       *  card. "Older" is greater capacity, as everywhere else. */
      spendBearer?: { olderOnly?: boolean };
    };
    /** "If you control the Edge during your unlock phase, burn this card"
     *  (King's Rising) — a card that pays out and then leaves the moment
     *  its controller is doing well. §3 */
    burnWhenControllerHasEdgeAtUnlock?: boolean;
    /** "Burn this card if this minion goes to torpor" (Vendetta) — the
     *  bearer going to torpor only, which is the clause Secure Haven and
     *  Guardian Angel hand-roll. Not when the bearer is burned (the card
     *  goes with it) or leaves for the uncontrolled region.
     *  docs/brujah-antitribu-design.md §6 */
    burnWhenBearerToTorpor?: boolean;
    /** "Reveal the top card of your crypt. If it is a \<clan\>, draw it
     *  and add N blood to it; otherwise, move it to the bottom of your
     *  crypt" (Family Gathering) — an instruction, not a choice. §1 */
    cryptPeek?: { clan: string; blood: number };
    /** "If a political action is successful, before the referendum, you
     *  can lock this location and a ready unlocked \<sect\> vampire you
     *  control to have that vampire enter combat with the acting
     *  vampire" (Yawp Court). §5 */
    preReferendumAmbush?: { sect: Sect; damageIfTargetReady: number };
    /** "During a bleed action, a \<clan\> you control can DISCARD A
     *  COMBAT CARD to get +N bleed" (Haqim's Law: Retribution) — a card
     *  in play selling a bleed bonus for a card from hand.
     *  docs/opposing-statics-design.md §4 */
    discardForBleed?: { amount: number; clan?: string; cardTypes: PlayCostCardType[] };
    /** "Lock this location and burn N pool during your unlock phase to
     *  exchange one card from your hand for one card in your ash heap
     *  requiring an Anarch" (Garibaldi-Meucci Museum). One option per
     *  (hand card, ash-heap card) pair: the card's own text makes it a
     *  single decision. docs/cheap-tail-design.md §1 */
    ashExchange?: { poolCost: number; requiresSect?: Sect[] };
    /** "Lock this location before range is determined to end a combat
     *  involving an \<X\> you control and another \<X\>" — the
     *  `endCombatFromOutside` path, from a card in play. */
    combatEndGrant?: {
      /** Garibaldi's form: BOTH combatants must be of this sect, and one
       *  of them must be yours. */
      sect?: Sect;
      /** Tommaso's form: one combatant is a minion you control carrying
       *  one of these printed sub-types. A LIST, because "a wraith OR
       *  zombie ally" is the union reading; the other side is
       *  unconstrained, the card naming only the ally.
       *  docs/crypt-wave-7.md §7 */
      ownMinionTags?: string[];
      /** Paid by the BEARER, in blood, instead of locking the card. */
      bloodCost?: number;
      /** "…involving an ACTING VAMPIRE YOU CONTROL" (Powerbase: Savannah) —
       *  the third form of "which combat": the acting side is yours and the
       *  other side is unconstrained. docs/lock-as-price-design.md §4 */
      ownActing?: boolean;
      /** "You may lock ANY OTHER UNIQUE LOCATION YOU CONTROL to …"
       *  (Powerbase: Savannah) — the price is another card's lock, so it is
       *  one option per candidate location and the chosen one rides in the
       *  option id. §4 */
      lockOtherLocation?: boolean;
      oncePerTurn?: boolean;
      /** "If HE is ready" — Tommaso need not be in the combat at all, but
       *  he must not be in torpor. */
      requiresBearerReady?: boolean;
    };
    /** "The next time this vampire is about to successfully bleed the same
     *  Methuselah, burn this card and this vampire gets +N bleed" (Spying
     *  Mission). Fires from `onBlocksDeclined` — state C, where the bleed
     *  is known to be going through and no block can still be declared.
     *  MANDATORY (no "you can"), so it is not offered as an option.
     *  `sameSeat` reads `entry.againstSeat`, recorded when the card was
     *  put in play. docs/last-equipment-modifiers-design.md §6 */
    declinedBleedBonus?: { amount: number; sameSeat?: boolean; burnSelf?: boolean };
    /** "While in play, this card does not count as equipment" (Living
     *  Manse). Carried as a TAG rather than a flag, so it sits in the same
     *  vocabulary that already answers "is this a location, a vehicle, a
     *  ghoul" — and so the central "every equipment card is tagged
     *  `equipment`" backfill has one thing to test.
     *  docs/last-equipment-modifiers-design.md §1 */
    notEquipment?: boolean;
    /** Abilities an EQUIPMENT card's own text gives its bearer, keyed on
     *  the equipment entry the way `allyAbilities` is keyed on an ally's
     *  self-attached one. `permanent.lockGrant` is compiled inside
     *  `compileMaster` and cannot reach another card type, which is the
     *  recorded structural limit these work around.
     *  docs/last-equipment-modifiers-design.md §§2–4 */
    equipmentAbilities?: {
      /** "The bearer with superior \<D\> can burn N blood during an action
       *  to get an additional +M intercept" (Bowl of Convergence). Offered
       *  only while the bearer is attempting a block whose intercept still
       *  falls short (p. 26), which is what makes the absence of a printed
       *  limit harmless. */
      interceptForBlood?: {
        blood: number;
        amount: number;
        requiresDiscipline: string;
        level: "basic" | "superior";
      };
      /** "This vampire can burn N blood AND THIS CARD as they announce an
       *  action to make that action unblockable by \<who\>" (Flaming
       *  Candle) — the literal `action.announce` window. */
      announceUnblockable?: {
        blood: number;
        /** "all" is "unblockable" (Trophy: No Questions). */
        who: "vampires" | "allies" | "titled" | "all";
        /** "If he or she does so, this vampire cannot play cards requiring
         *  Disciplines until the action is complete" (Concoction of
         *  Vitality). */
        barsDisciplineCards?: boolean;
        /** "…may burn a COUNTER from it to make the action unblockable.
         *  Burn this card when it has no counters" (Trophy: No Questions):
         *  the price is a counter, and the card burns only when empty. */
        counter?: boolean;
      };
      /** "They can burn this card before range is determined to end
       *  combat" (Living Manse). */
      burnToEndCombat?: boolean;
      /** "The vampire with this equipment MAY BURN IT to get +N intercept
       *  for the current action" (Changeling Skin Mask) —
       *  `interceptForBlood` with the CARD as the price instead of blood,
       *  and therefore no repeat: the card is gone. Offered on the same
       *  p. 26 terms, only while the bearer is the minion attempting the
       *  block and their intercept still falls short.
       *  docs/discipline-granting-equipment-design.md §2 */
      burnForIntercept?: number;
      /** "…may burn this card to PREVENT N POINTS OF DAMAGE in combat"
       *  (Blood Tears of Kephran). *"If fewer points of (preventable)
       *  damage are being resolved, then the effect prevents all of
       *  those points"* [RTR 20041202] and *"unused prevention points
       *  can't be carried over"* [ANK 20200318] — which is what
       *  `preventDamageFor` already does, so the ruling costs nothing.
       *  docs/burn-the-equipment-design.md §1 */
      burnToPrevent?: number;
      /** "Bearer may burn Leather Jacket to PREVENT ALL THE DAMAGE FROM THE
       *  OPPOSING MINION'S STRIKE" — `burnToPrevent` narrowed to the
       *  opponent's damage and widened to all of it. *"Cannot be used if
       *  there is no damage to prevent"* [LSJ 20001114].
       *  docs/equip-unlocks-design.md §3 */
      burnToPreventStrike?: true;
      /** "The bearer can burn this equipment before range is determined in
       *  a round of combat. If they do so, the opposing minion cannot use
       *  cards requiring \<disciplines\> until the end of combat and if the
       *  opposing minion is a werewolf, they get -N strength until the end
       *  of combat" (Powder of Rigidity). docs/equip-unlocks-design.md §4 */
      burnToBanDisciplines?: { disciplines: string[]; werewolfStrength: number };
      /** "…or to GAIN N BLOOD (ignore excess blood)" (Blood Tears of
       *  Kephran) — the second half of one "or", and the reason the price
       *  is a field of its own rather than part of either effect: one
       *  card, one card-shaped price, two unrelated windows.
       *  docs/burn-the-equipment-design.md §1 */
      burnForBlood?: number;
      /** "…can burn this card DURING YOUR MASTER PHASE to LOCK ANY
       *  VAMPIRE" (Mummy's Tongue). "Any" is the whole table, including
       *  your own; `skipNextUnlock` carries the second sentence.
       *  docs/burn-the-equipment-design.md §2 */
      burnToLockVampire?: { skipNextUnlock?: boolean };
      /** "…may burn this card to gain 1 level of ANY ONE DISCIPLINE until
       *  your next unlock phase. The vampire cannot choose a Discipline he
       *  or she already has AT THE SUPERIOR LEVEL" (Vial of Elder Vitae) —
       *  one option per Discipline in `DISCIPLINES`, minus the ones the
       *  bearer already maxes. docs/burn-the-equipment-design.md §3 */
      burnForDiscipline?: { levels: number; until: "nextUnlock" };
      /** "After resolving a successful action, this minion may LOCK THE
       *  HELICOPTER to UNLOCK" — the card is the price and the bearer is
       *  what it buys back. Offered in `action.afterResolution`, which is
       *  the only window that can say the action succeeded.
       *  docs/vehicles-and-havens-design.md §2 */
      lockToUnlockAfterSuccess?: boolean;
      /** "If the anarch with this card is ready, he or she can BURN 2
       *  BLOOD to cause an action DIRECTED AT HIM OR HER to fail" (Body
       *  Bag). `requiresSect` is on the ABILITY, not on the card: *"can be
       *  equipped by a non-Anarch and would still count as a haven,
       *  although the rest of his effect does not apply"* [LSJ 20030607] —
       *  "only usable by" is not "requires".
       *  docs/vehicles-and-havens-design.md §3 */
      burnBloodToFailAction?: { blood: number; requiresSect?: Sect };
      /** "LOCK AS an action directed at this Lasombra IS ANNOUNCED to have
       *  that action fail" (Zaire River Ferry). "Fail must be used before"
       *  any modifier or reaction not played as announced [ANK 20190425],
       *  so `asAnnouncedOpen` is the window. The clan is on the ability: a
       *  new controller may put the card on any minion [RTR 19960112].
       *  docs/lasombra-design.md §8.10 */
      lockToFailAction?: { bearerClan: string };
      /** "Lock to give THIS LASOMBRA +1 stealth" (Zaire River Ferry): in
       *  the bearer's own action, and only when needed (p. 26). */
      lockForStealth?: { amount: number; bearerClan: string };
    };
    /** Abilities a RETAINER's own card text gives its employer
     *  (docs/retainer-wave-design.md). Keyed on the retainer entry, the
     *  way `allyAbilities` is keyed on an ally's self-attached one. */
    /** "If a vampire SUCCESSFULLY HUNTS, move N blood from that vampire
     *  to this card after resolution. Burn this card if it has M blood"
     *  (Hunger Moon) — any vampire's hunt, not just the controller's.
     *  docs/events-design.md §2 */
    huntTax?: { blood: number; burnAt: number };
    /**
     * "If this vampire is \<clan\>, they unlock during your next discard
     * phase" (Crusade: Berlin, Crusade: Istanbul) — the bearer locked to call
     * the referendum that put this card on them. The Feral Hound shape:
     * remembered as the card enters play, spent in its controller's next
     * discard phase. docs/title-riders-design.md §3
     */
    unlockBearerAtNextDiscardIfClan?: string;
    /**
     * "You can lock this location to lock a TOREADOR. If you control the
     * PRINCE OF PARIS, you can lock this location to lock a MINION" (The
     * Louvre, Paris) — any seat's, and any time the controller has an impulse:
     * the card prints no timing, which this project reads the way Dreams of
     * the Sphinx does (docs/temporary-hand-size-design.md, citing The Barrens
     * ruling). docs/stealable-locations-design.md §3
     */
    lockToLockMinion?: {
      /** The base filter: "…to lock a \<clan\>". */
      clan: string;
      /** "If you control the \<title\> of \<city\>, …a MINION" — the filter
       *  lifts entirely while a ready vampire you control holds it. */
      anyMinionIfTitle?: { title: VampireTitle; city: string };
    };
    /**
     * "LOCK to give a vampire who successfully hunts an additional blood from
     * the blood bank" (Inbase Discotek, Frankfurt) / "LOCK WHEN an anarch
     * ANNOUNCES a hunting action. If that action is successful, the anarch
     * gains an additional blood" (Hospital Food).
     *
     * The same blood for the same lock, bought at two different MOMENTS —
     * which is the whole reason these two cards are one wave. `when` is a
     * named value rather than a boolean because the difference is not
     * "earlier or later" but what the lock BUYS: a certainty or a bet.
     * docs/hunt-payouts-design.md §2
     */
    huntBlood?: {
      amount: number;
      /** `"success"` is offered once the hunt has resolved successfully, so
       *  the lock is never wasted; `"announce"` is offered at announcement,
       *  before anyone has decided whether to block, and pays only if the
       *  hunt then succeeds. */
      when: "announce" | "success";
      /** "…when an ANARCH announces a hunting action" — the HUNTER's sect,
       *  not the controller's. Any seat's hunter qualifies: both cards say
       *  "a vampire" / "an anarch", never "you control". */
      sect?: Sect;
    };
    /** "During your unlock phase, burn this card" (Festivo dello Estinto) —
     *  the seat-permanent twin of `attachSelf.burnAtControllerUnlock`, and
     *  both go through the one `onControllerUnlock` burn so the rule cannot
     *  be honoured in one place and not the other. §5 */
    burnAtControllerUnlock?: boolean;
    /** "During your discard phase, burn 1 counter from this card. Burn
     *  this card if it has no counters" (Palla Grande) — a clock that runs
     *  down on its controller's own turn. The starting counters are the
     *  `startsWithCounters` static, as for the Gehenna clocks. Mandatory:
     *  the card says "burn", not "you can". */
    discardPhaseCountdown?: boolean;
    retainerAbilities?: {
      /** "If this \<sect\> is blocked, they can burn N life from this
       *  retainer BEFORE BLOCK RESOLUTION to lock the blocking minion and
       *  continue the action as if unblocked" (Crypt's Sons, §2). */
      breakBlock?: { life: number; bearerSect: Sect };
      /** "You can LOCK this retainer to give the employer +N intercept"
       *  (Feral Hound). `permanent.lockGrant` is compiled inside the
       *  master compiler and never reaches a retainer. */
      lockForIntercept?: number;
      /** Feral Hound's "unlock this vampire" lives on
       *  `PermanentStatics.unlockEmployerAt` instead, because the two
       *  modes differ only in its timing and mode statics already merge
       *  into the entry (§3). This flag just turns the hook on. */
      unlockEmployer?: boolean;
      /** "The employer can LOCK this retainer to prevent N damage in
       *  combat" (Szlachta Bodyguard). */
      lockToPrevent?: number;
      /** "You can BURN this retainer to have an action directed at a
       *  minion you control FAIL" (Szlachta Bodyguard, §5). Not a block:
       *  the action fails, so no combat follows. */
      burnToFailAction?: boolean;
      /** "The employer can BURN this retainer to reduce the cost of \<a
       *  card\> they play by N blood or pool" (Szlachta Assistant, §4). */
      burnForDiscount?: { amount: number; mod: PlayCostMod };
      /** "The minion with this retainer may prevent N damage EACH COMBAT"
       *  (Resplendent Protector) — `lockToPrevent` without the lock, and
       *  once a combat rather than once a round. A separate field because
       *  the retainer is not spent either way: only the latch differs.
       *  docs/combat-retainers-design.md §3 */
      preventPerCombat?: number;
      /** "…can prevent 1 NON-AGGRAVATED damage each combat" (Nephren-Ka).
       *  Gates the option, so an aggravated blow simply does not offer it.
       *  docs/mummies-design.md §3 */
      preventNonAggOnly?: boolean;
      /** "Vampire with this retainer may BURN X BLOOD to get +X intercept
       *  for the current action" (Corpse Minion). Offered one point at a
       *  time and repeatable, which is *"may be used any number of times
       *  during a single action"* [TOM 19960109] — and the retainer is
       *  never spent, so there is no latch.
       *  docs/retainer-prices-design.md §1 */
      burnBloodForIntercept?: boolean;
      /** "The employer may LOCK this retainer to get +N stealth for the
       *  current action. If that action is BLOCKED, burn it" (Malajit
       *  Chandramouli). docs/retainer-prices-design.md §2 */
      lockForStealth?: { amount: number; burnIfBlocked?: boolean };
      /** "The employer can BURN N BLOOD to set the range for the round,
       *  before range is determined, during the FIRST round of combat"
       *  (Omael Kuman). docs/retainer-prices-design.md §3 */
      burnBloodToSetRange?: { blood: number };
      /** "When this vampire is BLOCKED, they may burn this retainer and
       *  UNLOCK INSTEAD OF ENTERING COMBAT" (Ghoul Escort). The block
       *  still succeeded and the action still fails; only the fight is
       *  skipped. docs/no-combat-design.md §2 */
      burnToAvoidCombat?: boolean;
      /** "If the vampire with this retainer is IN TORPOR, he or she gains
       *  N blood at the beginning of his or her minion phase" (Faithful
       *  Servant). Automatic — the card says "gains", not "you can".
       *  docs/retainer-upkeep-design.md §2 */
      torporBloodAtMinionPhase?: number;
      /** "During your minion phase, you may LOOK AT ONE CARD PICKED AT
       *  RANDOM from your prey's hand" (Fortune Teller). The look is the
       *  event (`CardsRevealed`), and the pick goes through
       *  `ops.randomIndex` so a replay sees the same card.
       *  docs/retainer-upkeep-design.md §4 */
      peekPreyRandomCard?: boolean;
    };
    /** "During your unlock phase, \<this retainer\>'s employer burns N
     *  blood, OR \<the retainer\> is burned" (Robert Carter) and "burn 1
     *  pool or burn this equipment" (Eye of Hazimel) — an upkeep, and a real
     *  choice only while the price can be paid. On the card in play rather
     *  than the retainer statics: the rule is not about the card type.
     *  docs/retainer-upkeep-design.md §3, docs/equipment-rush-design.md §3 */
    unlockUpkeep?: { blood?: number; pool?: number };
    /** "Once each combat, the bearer can prevent N damage from GUN
     *  strikes or M damage from any other source" (Kevlar Vest) — the
     *  first prevention that reads what dealt the damage.
     *  docs/last-combat-design.md §5 */
    preventByStrikeSource?: {
      fromGun: number;
      otherwise: number;
      /** "…prevent 1 damage from an OPPOSING MINION'S STRIKE" (Lodin):
       *  only damage whose source is the other combatant. Environmental
       *  damage (source null) and a striker's damage to itself are not
       *  covered. docs/first-blood-ventrue-design.md §1 */
      opposingStrikesOnly?: boolean;
    };
    /** "Bearer may prevent N damage from EACH MELEE WEAPON STRIKE made
     *  against him or her" (Bundi): once for each strike, not each round,
     *  whatever the bearer strikes with [LSJ 19971215].
     *  docs/brujah-camarilla-design.md §13.4 */
    preventEachMeleeStrike?: number;
    /** "Once each turn after completing combat, if Akram and the opposing
     *  minion are still ready, Akram may burn N blood to begin another
     *  combat with the opposing minion." Psyche! superior's queued combat,
     *  asked by `onCombatEnding`. docs/brujah-camarilla-design.md §14.2 */
    rematchAfterCombat?: { bloodCost: number };
    /** "Once each combat, this Ravnos can strike: dodge" (Treasured
     *  Samadji) — equipment that grants a SPECIFIED strike without being
     *  a weapon. docs/weapon-riders-design.md §1, §7 */
    grantsStrikePerCombat?: {
      /** "Can strike: dodge" (Treasured Samadji, Flávio) or "can burn 1
       *  blood to strike: combat ends" (Agnieszka). */
      kind: "dodge" | "combatEnds";
      clan?: string;
      /** A price for the strike, paid by the striker when taken. */
      bloodCost?: number;
      /** "Once each combat, if the range is LONG, Juggler may burn 1 blood to
       *  strike: dodge AND GAIN AN ADDITIONAL STRIKE (LIMITED)": offered only
       *  at long range, and choosing it is the strike. "The additional strike
       *  is not optional", so it isn't offered to a minion that has used its
       *  limited one [ANK 20220204] or can't use one [LSJ 20011214-5].
       *  docs/red-list-design.md §8 */
      longRangeWithAdditional?: true;
    };
    /** "Once each round of combat, \<this vampire\> can burn N blood to
     *  make the damage from their hand strikes aggravated that round"
     *  (Crossbreaker, Lady Vadislava), or "once each combat" (Lambach).
     *  Round-scoped either way, so it reuses the flag the combat cards set
     *  (docs/crypt-wave-3.md §3); `per` is only how often. */
    aggravatedForBlood?: { blood: number; per: "round" | "combat" };
    /** A ranged strike the vampire's own card gives: "Aurora can strike:
     *  1R damage", "Leopold can strike, ranged: steal 2 blood or life", or
     *  one that costs blood, paid as it's chosen (Laika). With no printed
     *  limit it's there for every strike, additional ones too. No weapon
     *  strike: the card isn't one. docs/lasombra-design.md §8.6. Rabbat's,
     *  "send a vampire to torpor or burn an ally as a strike", isn't ranged. */
    ownStrike?: OwnStrike;
    /** "\<This vampire\> inflicts +N damage with RANGED strikes (even at
     *  close range)" (Noluthando). The parenthetical describes existing
     *  behaviour — a ranged strike already works at close range — so the
     *  only new thing is the bonus (docs/crypt-wave-3.md §4). */
    rangedDamageBonus?: number;
    /** "Once each combat involving \<a minion you control\>, \<this
     *  vampire\> can burn N blood to prevent up to M damage to that
     *  minion" (Opikun, Huldu). The bystander prevention built for
     *  Martyr's Resilience, as an ability of a card in play. */
    preventForOther?: {
      blood: number;
      amount: number;
      /** "…prevent up to 2 NON-AGGRAVATED damage" (Opikun). */
      nonAggravated?: boolean;
      /** Opikun says "a vampire you control"; Huldu "another minion you
       *  control". */
      kind?: "vampire" | "any";
    };
    /** "After a minion in combat with \<this vampire\> leaves the ready
     *  region, their controller burns N pool" (Egidia Arrú). */
    combatLeaveDrain?: number;
    /** "Once each turn, after a vampire in combat with \<this vampire\> goes
     *  to TORPOR, you can get +N hand size until the end of the turn" (Sascha
     *  Vykos). A vampire that burned, or an ally, doesn't ask. The use is
     *  spent by saying yes. docs/tzimisce-design.md §8.6 */
    combatTorporHandSize?: number;
    /** "If \<this vampire\> is unlocked during your discard phase, lock
     *  them" (Roy) — a real drawback, and the price of his strength. */
    lockAtDiscardPhase?: boolean;
    /** "If the bearer is ready during your unlock phase, you can draw up
     *  to N cards without discarding and then move the same number of
     *  cards from your hand to the bottom of your library" (Heart of
     *  Nizchetus). docs/cheap-tail-design.md §5 */
    unlockDrawBury?: { max: number };
    /** "During your unlock phase, you may move 2 blood from \<this vampire\>
     *  to a younger vampire in your uncontrolled region" (Menele). Once per
     *  phase (p. 16), in torpor too [LSJ 20011022], and only with `amount`
     *  blood to move, the `carryTransfer` convention.
     *  docs/brujah-camarilla-design.md §11 */
    unlockBloodToUncontrolled?: { amount: number; youngerOnly: boolean };
    /** "If the card named /Purchase Pact/ is in play during your unlock
     *  phase, Radu can gain 1 blood" (Radu Bistri). Once per phase, with the
     *  named card under any controller. docs/tzimisce-design.md §1, E2 */
    unlockGainIfInPlay?: { card: string; amount: number };
    /** "During your unlock phase, you may move 1 blood from any ready Gangrel
     *  you control to Ramona." `unlockBloodToUncontrolled` the other way, once
     *  per phase. Only the source has to be ready: the bearer can be in
     *  torpor [LSJ 20011022]. docs/anarchs-design.md §8.4 */
    unlockBloodFrom?: { clan: string; amount: number };
    /** "During your unlock phase, you may move 1 blood from Kyle to any other
     *  controlled Sabbat vampire" (Kyle Strathcona): ANY Methuselah's, ready
     *  or in torpor, but not an uncontrolled one. Once per phase, and in
     *  torpor too [LSJ 20011022]. docs/sabbat-clans-design.md §5, question 2 */
    unlockBloodTo?: { sect: Sect; amount: number };
    /** "If Venere is in torpor during your unlock phase, he may burn 1 blood
     *  to move to your ready region." Not an action, so nobody can block it
     *  and no action tax applies. docs/sabbat-clans-design.md §8 */
    unlockLeaveTorpor?: { blood: number };
    /** "This Sabbat vampire can burn this card any time after this turn ends
     *  to unlock" (Zillah's Tears): the turn it was put in play. The bearer
     *  does it, so the offer goes to the bearer's controller, and only while
     *  the bearer is of that sect. docs/sabbat-clans-design.md §8 */
    burnToUnlockBearer?: { sect: Sect };
    /** "During his or her controller's unlock phase, the vampire with this
     *  card either burns 1 blood or is burned (the controller's choice)"
     *  (Society of Leopold): how much blood. The vampire's controller picks
     *  when, within the phase (p. 17). A vampire that can't pay is burned, and
     *  nobody is asked. docs/red-list-design.md §8 */
    bearerBurnsBloodOrIsBurned?: number;
    /** "If Jayne is ready during your unlock phase and the Society of Leopold
     *  is in play, you may move the Society to any ready vampire" (Jayne
     *  Jonestown): a card in play by this name, whoever controls it or its
     *  bearer. Once each phase. It keeps its controller.
     *  docs/red-list-design.md §8 */
    unlockMoveNamedCard?: string;
    /** "During your unlock phase, any Giovanni older than the oldest ready
     *  Giovanni you control can burn 1 blood to steal Benedict" (Benedict
     *  Giovanni): offered to every other Methuselah with such a vampire, in
     *  torpor too [LSJ 20011022]. With no ready one of yours, any of theirs is
     *  older. docs/red-list-design.md §8 */
    stolenByOlder?: { clan: string; blood: number };
    /** "During your unlock phase, if Gerard is ready, you may look at 1 card
     *  at random from your prey's hand." Fortune Teller's
     *  `peekPreyRandomCard` in another phase, with "ready" printed.
     *  docs/anarchs-design.md §8.4
     *
     *  "If Kendrick is ready during your MASTER phase, you may look at a card
     *  at random from your prey's hand. If it is a political action card,
     *  your prey DISCARDS it": the look is optional and the discard isn't.
     *  docs/sabbat-clans-design.md §8 */
    peekPreyHand?: { phase: "unlock" | "master"; discards?: "politicalAction" };
    /** "Lock this card during your master phase to look at the top three
     *  cards in your prey's library" (Steam Tunnels). Only the question that
     *  follows names them, and only its controller gets the question.
     *  docs/sabbat-clans-design.md §8 */
    lockToLookAtPreyLibrary?: { count: number };
    /** "When a minion you control successfully bleeds, you may look at the
     *  top card of the library of the Methuselah being bled, and you may lock
     *  the Courier to discard that card." Locked or not, he lets you look
     *  once for each bleed [LSJ 20001102] [LSJ 20001102-2], but only an
     *  unlocked one can lock. docs/sabbat-clans-design.md §8 */
    bleedLibraryLook?: { lockToDiscard: true };
    /** "During your unlock phase, if the number of thuggees you control is
     *  greater than the number of Black Hand vampires you control, lock all
     *  the thuggees you control" (Marijava Thuggee): counted by this card's
     *  name. docs/sabbat-clans-design.md §8 */
    unlockLockIfOutnumber?: "blackHand";
    /** "During your unlock phase, you may look at the top card of your
     *  library, and Kurt may burn 1 blood to move that card to the bottom of
     *  your library." Only the question's `card` names it, and only its
     *  controller gets the question. docs/anarchs-design.md §8.4 */
    unlockTopToBottom?: { blood: number };
    /** Abilities an ALLY's own card text gives it, all keyed on the
     *  self-attached entry (docs/vozhd-allies-design.md §4). */
    allyAbilities?: {
      /** "This ally can prevent 1 damage each round of combat"
       *  (Gravesend) — War Ghoul's ability, as data. */
      preventPerRound?: number;
      /** "Once each combat, this ally can discard a card requiring
       *  Protean to prevent 2 damage" (Szczecin): the cost is a card in
       *  hand that requires one of these Disciplines. */
      preventByDiscard?: { amount: number; requiresDiscipline: string[] };
      /** "During your unlock phase, you can discard an \<ally or
       *  retainer\> card to add 2 life to this ally" (Sofia). */
      unlockDiscardForLife?: { life: number; cardTypes: PlayCostCardType[] };
      /** "During your unlock phase, this ally can steal any amount of
       *  blood (becoming life) from a \<clan\> you control, not to exceed
       *  its starting life" (Juiz de Fora). */
      unlockSiphon?: { clan: string; capped: boolean };
      /** "During any OTHER Methuselah's minion phase, a \<clan\> you
       *  control can burn 1 blood to unlock this ally" (Szczecin). */
      foreignPhaseUnlock?: { clan: string; blood: number };
      /** "During combat, this ally can burn 1 life to cancel a strike
       *  card as it is played by the OPPOSING minion, and its cost is not
       *  paid" (Gravesend, §5). */
      cancelOpposingStrikeCard?: { life: number };
      /** "Lock to add 1 life to an ally you control who has fewer life
       *  than its starting life" (Vagabond Mystic) — "starting life" is
       *  `capacityOf`, which an ally's `capacity` field holds. */
      lockToHealAlly?: { life: number };
      /** "Burn 1 life to give a minion you control 1 press"
       *  (Underbridge Stray). */
      burnLifeForPress?: {
        life: number;
        /** "During the FIRST ROUND of each combat" (Rotting Behemoth
         *  superior). Underbridge Stray's clause has no round limit. */
        firstRoundOnly?: boolean;
        /** "…THIS ALLY can burn 1 life to GET 1 press" — the press is for
         *  itself, where Underbridge Stray gives it to any minion you
         *  control. */
        selfOnly?: boolean;
      };
      /** "During an action directed at you (or a card you control), you
       *  can burn this ally IF IT IS NOT BLOCKING to unlock a ready
       *  minion you control" (Underbridge Stray) — the ally is spent
       *  instead of blocking, so the live block attempt's blocker is
       *  barred. docs/cheap-tail-design.md §3 */
      burnToUnlock?: boolean;
      /** "This ally can lock to give a Ravnos you control +1 stealth"
       *  (City Star Taxi) — `permanent.lockGrant`'s clause, but that one
       *  is compiled inside the MASTER compiler and never reaches an
       *  ally. Written here rather than moving 300 lines of working
       *  location code; the "only when needed" test (p. 26) is shared,
       *  so the two cannot drift on the rule that matters. */
      lockForStealth?: { amount: number; clan?: string; sect?: Sect };
      /** "Fiorella can lock to give ANOTHER wraith or zombie ally you
       *  control +1 stealth OR +1 intercept" — `lockForStealth` with two
       *  grants and a sub-type filter instead of a clan one. Generalizing
       *  it beats a third spelling of the same clause; `permanent.lockGrant`
       *  still cannot reach an ally, and ally is still only the SECOND card
       *  type to want it, so the 300-line lift is still not due.
       *  docs/wraith-zombie-design.md §4 */
      /** "You can BURN this ally to give a minion controlled by your
       *  predator or prey −N stealth" (Screamer). Stealth is
       *  action-scoped, so this is a negative `StealthModified` on the
       *  action that minion is taking — offered only while it can change
       *  whether a block succeeds, the mirror of p. 26. */
      burnForStealthPenalty?: { amount: number; whose: "predatorOrPrey" };
      /** "You can BURN this ally as an action directed at an ALLY you
       *  control is announced to have it FAIL" (Screamer). Not a block:
       *  the action fails, so no combat follows — the Szlachta Bodyguard
       *  clause, narrowed to allies. */
      burnToFailAction?: { targetKind: "ally" | "minion" };
      lockForGrant?: {
        amount: number;
        grants: Array<"stealth" | "intercept">;
        /** Who may receive it. `undeadAlly` = "another wraith or zombie
         *  ally you control"; the ally itself is never a legal target. */
        to: "undeadAlly";
      };
      /** "He may lock to give a Brujah antitribu you control a maneuver"
       *  (Survivalist) — offered before range in a combat with a vampire
       *  of the clan you control, and good for THAT ROUND (owner,
       *  2026-12-13). Usable the turn he is recruited [ANK 20180517].
       *  docs/brujah-antitribu-design.md §9.3 */
      lockForManeuver?: { clan: string };
      /** "During your unlock phase, you can burn Jake to add up to 4 blood
       *  to a ready vampire with no blood" (Jake Washington): any
       *  Methuselah's, since the card names no controller. The vampire is
       *  chosen first, Jake burns, and the amount is a second question.
       *  docs/lasombra-design.md §8.8 */
      unlockBurnForBlood?: { upTo: number };
    };
    /** "\<who\> can add N counters to this card as a [+M stealth] action"
     *  — a granted action whose whole effect is an accumulator
     *  (docs/unlock-tolls-design.md §4). Dispatches on the `:counter:`
     *  verb segment. */
    counterGrant?: {
      who: { kind?: "vampire" | "ally"; clan?: string; sect?: Sect; minCapacity?: number };
      amount: number;
      stealth?: number;
    };
    /** "After a ready minion is burned or sent to torpor, their controller
     *  burns N pool" (Tension in the Ranks), "after THIS vampire goes to
     *  torpor…" (Fame). docs/pool-drain-design.md §4 */
    leaveReadyDrain?: {
      amount: number;
      /** Absent = either way; Fame names torpor alone. */
      how?: "burned" | "torpor";
      /** Fame: only when the leaver is this card's own bearer. */
      bearerOnly?: boolean;
    };
    /** When this card takes itself out of play (docs/pool-drain-design.md §5). */
    selfBurn?: {
      /** "After your prey is ousted, burn this card (and gain N pool)." */
      onPreyOusted?: { gainPool?: number };
      /** "If your prey controls no vampires in torpor, burn this card." */
      whenPreyHasNoTorpor?: boolean;
    };
    /** "Any Methuselah may use a master phase action to put N blood counter
     *  on this card from his or her pool" (Strained Vitae Supply) — offered
     *  to EVERY Methuselah in their own master phase, as `masterPhaseBurn`
     *  is. Pair with `statics.burnAtCountersPerSeat`.
     *  docs/tremere-antitribu-design.md §7.3 */
    masterPhaseCounter?: { pool: number };
    /** "Methuselahs can … during their master phase to burn this card" —
     *  the printed removal price, offered to EVERY Methuselah and only
     *  when they can pay it. docs/pool-drain-design.md §7 */
    masterPhaseBurn?: {
      /** "THIS VAMPIRE'S CONTROLLER may use a master phase action to burn
       *  this card" (Talons of the Dead): not every Methuselah, and not the
       *  card's own controller, if they aren't the same.
       *  docs/sabbat-clans-design.md §8 */
      by?: "bearerController";
      /** "…use a master phase action and…" (Tension). Judgment does not. */
      usesMasterAction?: boolean;
      /** "…discard two master cards." */
      discardMasters?: number;
      /** "…burn a non-Camarilla vampire they control" — Camarilla is a
       *  SECT, not a clan. */
      burnOwnMinion?: { kind?: "vampire" | "ally"; notSect?: Sect };
    };
    /** "The action to equip with this vehicle is with an ADDITIONAL +1
     *  stealth" (Unlicensed Taxicab) — on top of the equip action's
     *  default +1 (p. 20). */
    extraEquipStealth?: number;
    /** "…to represent the unique Sabbat title of regent" — the bearer
     *  holds this title while the card is on them (§7). */
    grantsTitle?: VampireTitle;
    /** "<who> can enter combat with <target> as a [+N stealth] Ⓓ action"
     *  granted by this card in play (docs/granted-rush-design.md §3).
     *  The narrower `rush` field below is the ally/retainer shape. */
    rushGrant?: {
      /** The actor set, before the clan/sect filter. */
      who: {
        scope: "bearer" | "chosen" | "controller" | "any";
        kind?: "vampire" | "ally";
        /** A UNION when several clans are named: "any Tremere OR TREMERE
         *  ANTITRIBU" (Veneficorum Artum Sanguis). The second clan is not
         *  in the pool today, which is why writing the single string would
         *  have looked right — and been narrower than the card. */
        clan?: string | string[];
        sect?: Sect;
        /** "Any vampire CONTROLLED BY ANOTHER METHUSELAH may enter combat
         *  with this vampire" (Blood Hunt) — not the bearer's controller.
         *  Without it the bearer's own side may rush it too, as War Party's
         *  "any vampire" prints (owner ruling 2026-10-27,
         *  docs/marked-vampires-design.md §5). */
        othersOnly?: boolean;
        /** "THIS BLACK HAND VAMPIRE can enter combat …" (Shakar): the actor
         *  must still be Black Hand (`isBlackHand`) when the action is
         *  offered. "The action provided by this card is considered to be an
         *  action requiring the listed clan/sect/capacity/title" [LSJ 2008],
         *  so a bearer that stopped being Black Hand isn't offered it
         *  (docs/hand-play-design.md §14.16). */
        blackHand?: boolean;
      };
      /** "…as a Ⓓ action THAT COSTS 1 BLOOD" (Warrant) — paid at
       *  resolution, as `bleedGrant.cost` is (p. 27). */
      cost?: { blood?: number };
      /** "Vampires WITH AUSPEX [aus] get +1 stealth on that action"
       *  (Rogue) — the actor's discipline at any level, derived. */
      stealthByActor?: Array<{ discipline: string; delta: number }>;
      /** What they may enter combat with; "prey" is the *card
       *  controller's* prey, whoever is acting. */
      target: {
        scope: "bearer" | "prey" | "any";
        kind?: "vampire" | "ally";
        /** "…with any ready LASOMBRA OR TZIMISCE" (Salinger) — a list is
         *  the union reading, as on `who.clan`. */
        clan?: string | string[];
        notClan?: string;
        /** "…with a VAMPIRE WITH CAPACITY 4 OR LESS or with an ally"
         *  (Scourge) — bounds vampires only, so an ally passes. Current
         *  capacity, read at announcement (p. 25). */
        vampireMaxCapacity?: number;
        /** "…with a ready vampire CONTROLLED BY ANOTHER METHUSELAH"
         *  (Templar) — the target-side twin of `who.othersOnly`. */
        othersOnly?: boolean;
        /** "…with any YOUNGER NON-BLACK HAND vampire" (Shakar, played by
         *  hand, docs/hand-play-design.md §14.14): a lower capacity than the
         *  actor's (p. 5), and not Black Hand. Both are `rushTargetOk`'s,
         *  asked as offered and again at resolution. */
        youngerOnly?: boolean;
        notBlackHand?: boolean;
      };
      /** The grant belongs to ONE printed version: "[pre] … may enter combat
       *  with any minion" (Enrage). The version rides on the entry as a tag,
       *  which is how Distant Friend's card in play remembers its own.
       *  docs/bearer-rush-grants-design.md §3 */
      requiresTag?: string;
      stealth?: number;
      /** "…if that vampire is Tremere, this is a +1 stealth action" —
       *  extra stealth decided by the target at announcement. */
      stealthByTarget?: Array<{ clan?: string; sect?: Sect; delta: number }>;
      /** "Vampires you control can BURN THIS CARD to attempt to enter
       *  combat with the attached minion" (Hunting the Quarry) — the
       *  grant spends the card that offers it.
       *  docs/round-end-design.md §5 */
      burnsCard?: boolean;
    };
    /** "This vampire can BLEED as a Ⓓ action that costs 1 blood" (Codex
     *  of the Edenic Groundskeepers) — the granted-action sibling of
     *  `rushGrant`, announced with `actionKind: "bleed"` so it follows
     *  every bleed rule (p. 23).
     *  docs/granted-bleed-and-target-costs-design.md §1 */
    bleedGrant?: {
      who: { scope: "bearer" | "controller"; clan?: string; sect?: Sect };
      stealth?: number;
      cost?: { blood?: number; pool?: number };
      /** "…gets +N bleed if the target Methuselah controls no ready
       *  unlocked minions" — evaluated at ANNOUNCEMENT (§1). */
      bonusIfTargetHasNoUnlocked?: number;
      /** "…may bleed ANY METHUSELAH WHO HAS ATTEMPTED AN UNSUCCESSFUL
       *  BLEEDING ACTION SINCE YOUR LAST TURN" (Donatien): one option for
       *  each other Methuselah who has, instead of the prey (who can be one
       *  of them). `bledUnsuccessfullySinceLastTurn` is the question. */
      target?: "bledUnsuccessfully";
    };
    /** "Once each action, if Greta is ready and you are being bled by an ally
     *  or a younger vampire, Greta may burn N blood to reduce the bleed
     *  amount by M." Not a reaction, so she can be locked.
     *  docs/sabbat-clans-design.md §8 */
    reduceBleedForBlood?: { blood: number; amount: number };
    /** "He or she may hunt by stealing 1 blood from another vampire as a Ⓓ
     *  action" (Legacy of Caine): a hunt of the bearer's, aimed at any other
     *  vampire, and paid by `payHunt`. `stealth` is the hunt action's own +1
     *  (p. 21). docs/lasombra-design.md §8.11 */
    bearerStealHunt?: { stealth: number };
    /** "Put 1 poison counter on this card each time this vampire plays a card
     *  requiring Vicissitude. If the number of poison counters on this card is
     *  greater than this vampire's capacity, burn this vampire at the end of
     *  the current action or combat" (Vicissitude Poisoning). Asked as each
     *  combat and each action ends. docs/lasombra-design.md §8.11 */
    bearerPoison?: { discipline: string };
    /** "Move 2 to 5 blood from that vampire to your pool" (Villein) — a
     *  variable amount chosen as the card is played, so the compiler
     *  emits one option per legal amount (`x=N`). */
    bloodToPool?: { min: number; max: number };
    /** Statics radiated onto other minions rather than the bearer
     *  ("Gangrel you control get +1 strength"). */
    aura?: PermanentAura;
    /** A card printing MORE THAN ONE aura clause with different filters
     *  ("Titled Brujah get +1 bleed and +1 vote. Ventrue get −1 vote" —
     *  New Carthage). Additive with `aura`.
     *  docs/politics-locations-design.md §2 */
    auras?: PermanentAura[];
    /** Counters here can pay another card's cost (Ravnos Carnival/Cache,
     *  docs/cost-sources-design.md). */
    costSource?: PermanentCostSource;
    /** Hunting ground: "during your unlock phase, a ready vampire you
     *  control can gain N blood; a vampire uses only one hunting ground per
     *  turn." Once per turn per location. `clan` limits eligible vampires. */
    /** "During your unlock phase, a ready \<who\> you control can gain N
     *  blood. A vampire can gain blood from only one hunting ground each
     *  turn" (p. 21). docs/blood-locations-design.md §3 */
    huntingGround?: {
      amount: number;
      clan?: string;
      /** "Not usable to move a blood to a Guruhi WITH NO BLOOD" (Palace
       *  Hunting Ground). docs/laibon-design.md §2, K4 */
      notEmpty?: true;
      /** "a ready ANARCH you control" (Carfax Abbey). */
      sect?: Sect;
      /** "a ready TITLED vampire" (Papillon) — any title, or specifically
       *  a city title (prince/baron/archbishop, §2). */
      title?: "any" | "city";
      /** "…and, if you control a ready baron, ANOTHER ready \<who\> you
       *  control can gain N blood as well" (Carfax Abbey): a second use of
       *  the same location this phase. The per-vampire limit still binds,
       *  so it necessarily goes to a different vampire. */
      extraIfControlsTitle?: VampireTitle[];
      /** "…or a WRAITH OR ZOMBIE ally you control can gain 1 LIFE, not to
       *  exceed its starting life" (Burial Site Hunting Ground). An ally
       *  holds life in the same field a vampire holds blood, and its
       *  printed starting life is what `capacityOf` returns, so the cap is
       *  the one every other "not to exceed" clause uses.
       *  docs/wraith-zombie-design.md §6 */
      undeadAllyLife?: number;
      /** "a ready vampire you control WHO FOLLOWS THE PATH OF \<x\>"
       *  (Burial Site Hunting Ground) — filtered on `MinionState.path` like
       *  clan and sect. (This comment used to say paths were out of scope
       *  and `MinionState` had no path; both stopped being true when the
       *  Path cards were unblocked, and the enumerator was fixed then — only
       *  the comment was left behind. Corrected in wave 95.) */
      path?: string;
      /** "…move 1 blood from the blood bank to EACH OF THE TWO OLDEST ready
       *  vampires you control" (Gurchon Hall) — one use that feeds two FIXED
       *  vampires, where every other hunting ground feeds one of your choice.
       *  Ties for "oldest" are the controller's to break, so a tie is one
       *  option per legal pair. docs/hunting-ground-variants-design.md §2 */
      twoOldest?: boolean;
      /** "ANY OTHER Methuselah may give you a pool during his or her unlock
       *  phase to LOCK this card to move 1 blood from the blood bank to a
       *  ready vampire he or she controls" (Kingston Penitentiary) — a rival
       *  RENTS it. The owner's own use does not lock it; the rental does, so
       *  one rental per round. §3 */
      rentForPool?: number;
      /** "…choose up to X ready anarchs you control who each gain 1 blood,
       *  where X is the number of NON-DERIVATIVE hunting grounds controlled
       *  by OTHER Methuselahs" (Poacher's Hunting Ground) — the per-phase
       *  allowance read off the rest of the table. §4 */
      allowanceFromOthersGrounds?: boolean;
      /** "During your unlock phase, THE VAMPIRE WITH THIS CARD gains 2
       *  blood" (Trophy: Hunting Ground): only the bearer, and no "ready". */
      bearerOnly?: boolean;
    };
    /** "After a ZOMBIE (ally or retainer) you control is burned, you can
     *  add 1 counter to this location" (Cursed Abattoir). Both halves are
     *  needed: an ally is a minion (`onLeaveReady`), a retainer is a card
     *  in play (`onLeavePlay`). Taken automatically — a counter on your
     *  own location is costless and purely beneficial, and this card has
     *  no clause that punishes holding them.
     *  docs/wraith-zombie-design.md §7 */
    counterOnUndeadBurned?: { tag: string; amount: number };
    /** "After a vampire who follows the Path of \<x\> you control BLEEDS,
     *  if the bleed is successful (for 1 or more), add 1 counter to this
     *  card; OTHERWISE, burn 1 counter from this card" (Forward Momentum).
     *
     *  Both directions are ONE clause on purpose. Splitting them across
     *  `onBleedSuccess` (add) and `onActionPerformed` (burn) would put two
     *  separate definitions of "successful for 1 or more" in two files,
     *  and the day one drifted the card would add AND burn on the same
     *  bleed. A blocked bleed counts as unsuccessful (p. 27: it still
     *  resolves), and so do one reduced to 0 and one that was canceled.
     *  docs/path-cards-design.md §5 */
    pathBleedCounters?: { path: string; amount: number };
    /** "After a vampire who follows the Path of \<x\> you control PERFORMS
     *  AN ACTION, you can burn N counters from this card to unlock them"
     *  (Forward Momentum). Any action, successful or not — "performs" is
     *  not "successfully performs". Optional and costed, so it is offered
     *  rather than taken (the Cave of Apples direction). */
    pathUnlockForCounters?: { path: string; counters: number };
    /** "After a referendum called by a vampire you control PASSES, you can
     *  lock this card to burn N pool from your prey" (Privileged
     *  Position). Lives in the `referendum.afterResolution` window, which
     *  already opens only on a pass, so "passes" needs no test of its own.
     *  docs/path-cards-design.md §4 */
    afterReferendumBurn?: { amount: number; target: "prey" };
    /**
     * "\<This vampire\> can unlock after performing a successful action
     * …" and its family — the largest shape in the crypt
     * (docs/crypt-wave-2.md §2).
     *
     * Every field is one printed clause, and the defaults are the plain
     * reading: the bearer's own action, no cost, no limit, unlocking the
     * bearer. `whose: "other"` is the version where somebody else's
     * action wakes you (Aline) or where you wake THEM (Anja).
     */
    unlockAfterAction?: {
      /** Whose successful action triggers it. */
      whose: "self" | "other";
      /** For `whose: "other"` — the actor's sect or clan must match. */
      otherSect?: Sect;
      otherClan?: string;
      /** Who ends up unlocked: the bearer, or the minion who acted
       *  ("…to unlock that Hecata", Anja). */
      unlocks: "self" | "actor";
      /** "…can BURN 1 BLOOD to unlock" — paid by the bearer. */
      bloodCost?: number;
      /** "ONCE EACH TURN…" */
      oncePerTurn?: boolean;
      /** "DURING YOUR TURN…" (Sakura) — the bearer's controller's turn. */
      ownTurnOnly?: boolean;
      /** "…a successful POLITICAL action (even if the referendum
       *  failed)" (Aaradhya). A political action's own success is
       *  independent of how its referendum went. */
      actionKinds?: ActionKind[];
      actionCardTypes?: PlayCostCardType[];
      /** "…an action REQUIRING a Gangrel" / "requiring Hecata or
       *  Oblivion [obl]" — a property of the CARD played, answered by the
       *  `requiresClans`/`requiresDisciplines` central queries. */
      requiresClan?: string[];
      requiresDiscipline?: string[];
      /** "…requiring the Path of Death and the Soul" (Sakura). */
      requiresPath?: string;
    };
    /** "You can draw 1 card after \<this vampire\> performs a successful
     *  equip action (discard down afterward)" (Herbert Westin). Optional,
     *  so it is asked once the action is over. An equip action is told by
     *  the ACTION's card types, which a granted "as an equip action"
     *  carries too (`actionCardTypes`). docs/brujah-camarilla-design.md §10 */
    drawAfterAction?: { count: number; actionCardTypes: PlayCostCardType[] };
    /** "During an action, if a vampire plays an action modifier card
     *  requiring \<disciplines\>, the bearer gets +1 intercept, even if
     *  intercept is not yet needed" (Phased Motion Detector). Once each
     *  action [ANK 20230116]. docs/brujah-camarilla-design.md §10 */
    interceptOnModifier?: { amount: number; requiresDiscipline: string[] };
    /** "\<This vampire\> can search your library for a \<type\> card,
     *  reveal it and move it to your hand as a +N stealth action"
     *  (Dominica, Sakhar). The library-search gate's rules apply
     *  unchanged: you need not announce what you seek, FINDING NOTHING
     *  is always legal, and the library is shuffled either way (p. 14,
     *  p. 48). docs/crypt-wave-2.md §3 */
    searchToHand?: {
      cardTypes?: PlayCostCardType[];
      /** "a master ARCHETYPE card" — a printed sub-type, matched against
       *  the card's own tags. */
      tag?: string;
      stealth: number;
    };
    /** "\<This vampire\> can DISCARD a card requiring \<Discipline\> (or a
     *  \<type\> card, or a card AT RANDOM) to get \<bonus\>" — seven crypt
     *  cards, one clause. docs/crypt-wave-4.md §1
     *
     *  The cost and the payoff are independent: `requiresDiscipline` /
     *  `cardTypes` / `random` say which card leaves the hand, `grant` says
     *  what is bought, and `when` says in which window the trade is
     *  offered. The discarded card IS replaced (p. 7 does not care why a
     *  card left the hand — the unlock-tolls reading). */
    discardFor?: {
      /** Which card pays. `requiresDiscipline` reads the central
       *  `requiresDisciplines` query, `cardTypes` reads `costTypes`, and
       *  `random` takes the choice away from the player entirely. */
      requiresDiscipline?: string;
      cardTypes?: PlayCostCardType[];
      random?: boolean;
      /** "…can REMOVE SEVEN CARDS IN YOUR ASH HEAP FROM THE GAME to get
       *  an additional +1 bleed" (Marchesa Liliana) — the same trade with
       *  a different currency, which is what splitting cost from payoff
       *  bought. Removal, not a discard: p. 16 gives such a card no zone
       *  at all, so nothing can retrieve it. */
      fromAshHeap?: number;
      /** The window the trade is offered in.
       *  - `polling` — the polling step of ANY referendum (Alexa, Yewon).
       *  - `bleedAction` — during a bleed action (Larissa).
       *  - `anyAction` — during any action (Abraham).
       *  - `beforeRange` — before range in the bearer's own combat (Kasim).
       *  - `chooseStrike` — the bearer's strike choice (Phaibun).
       *  - `ownMinionCombat` — a combat involving a minion the bearer's
       *    controller controls, the bearer NOT needing to be in it
       *    (Roger). */
      when:
        | "polling"
        | "bleedAction"
        | "anyAction"
        | "beforeRange"
        | "chooseStrike"
        | "ownMinionCombat";
      /** What is bought. `interceptOrStealth` offers both, gated
       *  separately by p. 26's only-when-needed rule. */
      grant:
        | "votes"
        | "bleed"
        | "interceptOrStealth"
        | "combatStrength"
        | "dodge"
        | "maneuverToCombatant";
      amount: number;
      oncePerCombat?: boolean;
      oncePerTurn?: boolean;
    };
    /** "\<This vampire\> can \<do Y\> as a \[+N stealth\] \[Ⓓ\] action
     *  \[that costs 1 blood\]" — six crypt cards, one clause
     *  (docs/crypt-wave-5.md §1).
     *
     *  Every arm's effect is an op that already exists; what this clause
     *  supplies is the shared shape — enumerate one option per legal
     *  answer, fix it AT ANNOUNCEMENT (p. 25), pay at resolution (p. 27),
     *  and route back through `resolveGrantedAction` by effect key. The
     *  answer rides in the option id, so a blocked action costs nothing
     *  and changes nothing. */
    grantedAction?: {
      /** Which effect. Each is a different `resolveGrantedAction` arm.
       *  - `addBlood` — "add N blood or life to a minion you control"
       *    (Seraphina).
       *  - `stealEquipment` — "steal an equipment" (Saankaláxt).
       *  - `ashExchange` — "exchange a card from your hand for a library
       *    card in your ash heap" (Lenelle).
       *  - `reviveAlly` — "move an ally … from your ash heap to your
       *    ready region, LOCKED, with life equal to its starting life"
       *    (Hel-Blá).
       *  - `reorderTop` — "look at and reorder the top N cards of your
       *    library" (Eulogio).
       *  - `stripMinion` — "burn 1 corruption counter or a card requiring
       *    a Discipline from another ready minion" (Aniel). */
      do:
        | "addBlood"
        | "stealEquipment"
        | "ashExchange"
        /** `ashSwapRandom` — "exchange one RANDOM card from the hand of
         *  your prey or predator for one library card from THAT
         *  Methuselah's ash heap" (Imogen). The ash heap card is chosen at
         *  announcement, as `ashExchange`'s are (p. 25); the random hand
         *  card is drawn at resolution. `scope` says whose hand.
         *  docs/malkavian-design.md §13 */
        | "ashSwapRandom"
        | "reviveAlly"
        | "reorderTop"
        | "stripMinion"
        /** `burnSelfForBlood` — "this vampire can BURN THIS RETAINER to
         *  gain N blood" (Zombie). The cost is the card granting the
         *  action, which is why it is its own arm rather than `addBlood`
         *  with a price. */
        | "burnSelfForBlood"
        /** `burnPermanent` — "\<this ally\> may take a Ⓓ action to burn a
         *  LOCATION controlled by your prey" (The Bruisers), "…to burn an
         *  EQUIPMENT possessed by a minion controlled by your predator or
         *  prey" (Arcanum Investigator), "…burn a location as a +1
         *  stealth Ⓓ action that costs 1 pool" (Felix "Fix" Hessian).
         *  `what` and `scope` say which cards are legal targets.
         *  docs/destroyer-allies-design.md §1 */
        | "burnPermanent"
        /** `burnBlood` — "can burn 1 blood from a vampire as a +1 stealth
         *  Ⓓ action" (Thadius Zho). Another Methuselah's vampire, in
         *  torpor or not (§6.2), with blood to burn unless it is a
         *  `steal`; `amount` is how much, `steal` moves it to the actor.
         *  docs/plain-allies-design.md §4,
         *  docs/tremere-antitribu-design.md §6.2 */
        | "burnBlood"
        /** `burnTorporVampire` — "can burn a vampire in torpor as a Ⓓ
         *  action" (ECTU Operative); `gainLife` for the shapes that feed
         *  on it. docs/plain-allies-design.md §4 */
        | "burnTorporVampire"
        /** `burnSelfAndBurnMinion` — "can burn HIMSELF and a \<clan\>
         *  \[with capacity N or less\] controlled by your prey as a Ⓓ
         *  action" (Akhenaten, Kherebutu). The price is the actor, so it
         *  is its own arm rather than a priced `burnPermanent`: both die,
         *  and the actor dies whether or not the target is still there.
         *  `targetClan`, `maxCapacity` and `scope` say who is legal.
         *  docs/mummies-design.md §4 */
        | "burnSelfAndBurnMinion"
        /** `takeControl` — "may give you control of a Tremere antitribu
         *  until the end of your next turn as a Ⓓ action" (Ayelea). Another
         *  Methuselah's vampire of `targetClan`, in torpor or not (§5);
         *  borrowed with `borrowerNextTurnEnd`.
         *  docs/tremere-antitribu-design.md §9.3 */
        | "takeControl"
        /** `stealRetainer` — "can steal a retainer as a Ⓓ action" (Virgil):
         *  a retainer on another Methuselah's minion moves to the actor.
         *  Far Mastery's arm as a granted action. docs/malkavian-design.md §11 */
        | "stealRetainer"
        /** `drainRetainer` — "can steal all of the life from a retainer
         *  attached to him as a +1 stealth action" (Virgil): undirected,
         *  the retainer's life becomes the actor's blood, and a retainer at
         *  0 life is burned (p. 22). docs/malkavian-design.md §11 */
        | "drainRetainer"
        /** `addCounterToAlly` — "can put 1 graft counter on an ally as a Ⓓ
         *  action" (Dr. Morrow): any ally in play, his own Methuselah's
         *  too, since the card names no controller; `counter` is the name.
         *  What the counter does is read by its name (`COUNTER_STEALTH` in
         *  derived.ts), so it outlasts him. docs/tzimisce-design.md §8.6 */
        | "addCounterToAlly"
        /** `addCounterToLocation` — "As a Ⓓ action, Dominique may put a
         *  vandal counter on a location. If a location has a number of vandal
         *  counters equal to its cost (or 1 vandal counter if it has no
         *  cost), burn it": `counter` is the name, and a cost in blood counts
         *  as one in pool does [LSJ 20001118]. A Ⓓ action, so another
         *  Methuselah's location, as for `burnPermanent`.
         *  docs/sabbat-clans-design.md §8 */
        | "addCounterToLocation"
        /** `burnUncontrolledBlood` — "burn 1 blood on an uncontrolled minion
         *  in your prey's uncontrolled region as a Ⓓ action" (Cairo Int'l
         *  Airport). Directed at the prey's SEAT, as Memory's Fading
         *  Glimpse is: a card there is nobody's minion yet. Only a card
         *  with blood on it is a target. docs/brujah-camarilla-design.md §11 */
        | "burnUncontrolledBlood"
        /** `unlockVampire` — "can unlock a ready non-Camarilla vampire with
         *  capacity 8 or more as a +1 stealth action" (Mylan Horseed): any
         *  Methuselah's locked vampire. With `directed`, the action is
         *  directed at another Methuselah's vampire and undirected on your
         *  own [PIB 20121028]. `notSect` and `minCapacity` say who is legal,
         *  at announcement and again at resolution.
         *  docs/lasombra-design.md §8.8 */
        | "unlockVampire"
        /** `drawThenDiscard` — "Beckett can allow you to draw 3 cards from
         *  your library as a +1 stealth action. Discard down to your hand
         *  size afterward": `amount` cards, or what's left. Not offered with
         *  an empty library. docs/anarchs-design.md §8.4 */
        | "drawThenDiscard"
        /** `damageVampire` — "He can inflict 1 damage on a ready vampire as
         *  a Ⓓ action" (Marijava Thuggee): `amount` normal damage outside
         *  combat, with the actor as its source. A Ⓓ action, so another
         *  Methuselah's vampire, as for `burnBlood`. Ready when the action
         *  is announced and when it resolves.
         *  docs/sabbat-clans-design.md §8 */
        | "damageVampire"
        /** `damagePreysVampires` — "He can inflict 1 damage on each of your
         *  prey's Sabbat vampires as a Ⓓ action" (Jaroslav Pascek): `amount`
         *  normal damage to each vampire of `targetSect`, in torpor too. One
         *  that can't be targeted is skipped, and the others are hit
         *  [RTR 20080808]. Each is asked again at resolution.
         *  docs/red-list-design.md §8 */
        | "damagePreysVampires"
        /** `moveThisCard` — "The vampire with this card can move it to any
         *  other vampire as a +1 stealth Ⓓ action" (Society of Leopold):
         *  anybody's vampire, in torpor too, since the card says neither
         *  "ready" nor whose. Directed at another Methuselah's vampire, and
         *  undirected on your own (p. 25). The card keeps its controller
         *  (p. 16). docs/red-list-design.md §8 */
        | "moveThisCard"
        /** `bloodToUncontrolled` — "Ugadja may move up to 2 blood from himself
         *  to a younger Laibon in your uncontrolled region as a +1 stealth
         *  action": `amount` is the most, and how much is asked at
         *  resolution. `targetSect` and `youngerOnly` say who is legal, then
         *  and at announcement. Undirected. docs/laibon-design.md §2, K4 */
        | "bloodToUncontrolled";
      /** Who may take the action. Omitted: the card's own minion (the
       *  bearer, or the ally or retainer itself), while the same Methuselah
       *  controls both. `"controller"`: "ANY
       *  MINION YOU CONTROL may …" (Cairo Int'l Airport), a seat card
       *  offering it to each of its controller's minions, each once a turn
       *  (p. 20). docs/brujah-camarilla-design.md §11. `"bearer"`: "THE
       *  VAMPIRE WITH THIS CARD can …" (Society of Leopold), whoever controls
       *  the card. docs/red-list-design.md §8 */
      actors?: "controller" | "bearer";
      /** `addCounterToAlly`, `addCounterToLocation`: the counter's name. */
      counter?: string;
      /** `burnSelfAndBurnMinion`, `takeControl`: the clan the victim must be. */
      targetClan?: string;
      /** `burnBlood`: "…from a SABBAT vampire" (Hannibal). Re-read at
       *  resolution, like `youngerOnly`. `damagePreysVampires` too. */
      targetSect?: Sect;
      /** `unlockVampire`: "…a ready NON-CAMARILLA vampire" (Mylan Horseed). */
      notSect?: Sect;
      /** `unlockVampire`: "…with capacity 8 OR MORE": inclusive. */
      minCapacity?: number;
      /** `burnBlood`: "…steal UP TO 2 blood" (Hannibal) — `amount` is the
       *  most; how much is asked at RESOLUTION, when the blood is there to
       *  be counted. docs/malkavian-design.md §11 */
      upTo?: boolean;
      /** `burnBlood`: "…from a YOUNGER vampire" (Terrell Harding) — smaller
       *  `capacityOf` than the actor, strictly. Re-read at resolution: a
       *  target that is no longer younger fizzles. */
      youngerOnly?: boolean;
      /** `burnBlood`: the blood becomes the actor's life. */
      steal?: boolean;
      /** `burnBlood`: "…steal 1 blood OR LIFE … from a MINION" (Succubus)
       *  — allies are targets too, losing life, and a vampire with NO
       *  blood is still a legal target [RTR 20010711].
       *  docs/tremere-antitribu-design.md §4 */
      anyMinion?: boolean;
      /** `burnTorporVampire`: life the actor gains on success. */
      gainLife?: number;
      /** `stealEquipment`: "…from a vampire IN TORPOR" (Tutu). Gates the
       *  option. docs/mummies-design.md §5 */
      fromTorporOnly?: boolean;
      /** `burnPermanent`: which kind of card in play it destroys. */
      what?: "location" | "equipment" | "retainer";
      /** `burnPermanent`: whose cards are legal targets. Omitted = any
       *  other Methuselah's, the scope every `actionOnPermanent` action
       *  card already uses. Never your own: these are Ⓓ actions, and the
       *  convention is set by Arson, whose text is equally unqualified.
       *  docs/destroyer-allies-design.md §2 */
      scope?: "prey" | "predatorOrPrey";
      stealth?: number;
      bloodCost?: number;
      /** "…as a Ⓓ action THAT COSTS 1 POOL" (Felix). Pool, not blood: an
       *  ally's blood IS its life (p. 11), so charging this one in blood
       *  would make the card cost a third of the ally. */
      poolCost?: number;
      /** Ⓓ — directed at the target's controller, who alone may block
       *  (p. 25). Undirected otherwise, so anyone may. */
      directed?: boolean;
      /** Blood added (`addBlood`), cards looked at (`reorderTop`), or cards
       *  drawn (`drawThenDiscard`). */
      amount?: number;
      /** `addBlood`: "…to a ready VAMPIRE you control" (Procurer), where
       *  Seraphina's arm says "minion" and reaches allies too.
       *  docs/plain-allies-design.md §2 */
      vampiresOnly?: boolean;
      /** `addBlood`: "…to ANY OTHER ready Sabbat vampire" (Local 1111):
       *  every Methuselah's, never the actor, and of this sect when the
       *  action is announced and when it resolves. Without it, the arm
       *  reaches only your own minions. docs/tzimisce-design.md §8.7 */
      others?: { sect: Sect };
      /** "The SABBAT VAMPIRE with this location may …" (Local 1111): the
       *  bearer must be one, since a new controller may put the card on any
       *  minion [RTR 19960112]. */
      actorSect?: Sect;
      /** "…NOT TO EXCEED STARTING LIFE" — `capacityOf` is the ceiling for
       *  vampires and allies alike, since an ally's `capacity` already
       *  holds its printed starting life. */
      capped?: boolean;
      /** Which card the ash heap may yield (`reviveAlly`): a UNION, the
       *  "Hecata OR Oblivion" reading. */
      requiresClan?: string[];
      requiresDiscipline?: string[];
      /** "…and UNLOCK" (Eulogio) — a real effect, since the actor locked
       *  at announcement (p. 25). */
      unlockActor?: boolean;
      /** `burnBlood`: "…from a LOCKED vampire" (Young Bloods). */
      lockedOnly?: boolean;
      /** `burnBlood`: "…with a capacity LESS THAN N" (Young Bloods).
       *  Exclusive, which is what the card prints; read through
       *  `capacityOf` so a granted +1 capacity counts.
       *
       *  **EXCLUSIVE here, INCLUSIVE on the referendum primitives** ("below
       *  7" is `maxCapacity: 6` there, and `7` here). Same name, opposite
       *  boundary — read the field's own doc, never a sibling's
       *  (docs/stealable-locations-design.md §5). */
      maxCapacity?: number;
    };
    /** A SECOND (and third) granted action on the same card — "Gregory can
     *  steal 1 blood … as a +1 stealth Ⓓ action. He can burn a vampire in
     *  torpor to gain 2 life as a Ⓓ action." Each compiles independently
     *  and carries its index in the option params, so one grant's resolver
     *  never answers for another. `grantedAction` stays the first grant so
     *  no existing card moves. docs/plain-allies-design.md §5 */
    grantedActions?: Array<NonNullable<NonNullable<CardSpec["permanent"]>["grantedAction"]>>;
    /** "If \<this vampire\> is ready during your DISCARD phase, you can
     *  \<do Y\>" — a phase hook that asks its controller a question
     *  (Mora, Luciano). Optional, because both cards say "you can": an
     *  optional `ChoiceFrame`, whose decline is a plain pass.
     *  docs/crypt-wave-5.md §5 */
    discardPhaseChoice?: {
      /** `ashToLibraryBottom` — "move a library card from your ash heap
       *  to the BOTTOM of your library" (Mora). `moveAnimalRetainer` —
       *  "move an animal retainer from a vampire you control to another
       *  vampire you control" (Luciano). */
      do: "ashToLibraryBottom" | "moveAnimalRetainer" | "burnSelfBurnDiablerist";
      /** The printed sub-type the retainer must carry. */
      tag?: string;
    };
    /** "As a minion ANNOUNCES an action directed at \<this vampire\>,
     *  flip a coin; if it is tails, the action fails" (Evan Klein).
     *  Automatic — the card says "flip", not "you can flip".
     *  docs/crypt-wave-7.md §1 */
    coinFlipOnDirected?: { failOn: "tails" };
    /** "If \<this vampire\> is ready during your master phase, you can
     *  \<do Y\> AFTER PLAYING A MASTER CARD" (Nonu Dis). "After playing"
     *  needs no bookkeeping: the event log is the record of everything
     *  played (the Week of Nightmares lesson). docs/crypt-wave-7.md §3 */
    afterMasterPlayed?: { blood: number; clan: string };
    /** "During an action \<this vampire\> performs, you can REVEAL the top
     *  card of your library. If it is a \<type\> card, \<penalty\>;
     *  otherwise, \<bonus\>" (Gathii). docs/crypt-wave-7.md §4 */
    /** "Once each action, \<this vampire\> can remove the top card of your
     *  crypt from the game to get +N intercept or +N stealth" (Paul
     *  Cordwood). Each answer is offered only where p. 26 offers it.
     *  docs/tremere-antitribu-design.md §7.3 */
    cryptForStealthOrIntercept?: { amount: number };
    revealTopCard?: {
      ifTypes: PlayCostCardType[];
      thenBurnBlood: number;
      elseStealth: number;
    };
    /** "Once each turn, if \<this vampire\> is ready AFTER A SUCCESSFUL
     *  BLEED AGAINST YOU, she can look at the acting minion's
     *  controller's hand, then she can discard 1 card AT RANDOM from it"
     *  (Ilonka). docs/crypt-wave-7.md §5 */
    peekAndRandomDiscard?: boolean;
    /** "If the referendum of a political action called by \<this
     *  vampire\> is CANCELED OR FAILS, they go to torpor after
     *  resolution" (Cedrick Calhoun). Both outcomes, which the engine
     *  keeps apart on purpose — a cancelled referendum never resolves at
     *  all. docs/crypt-wave-6.md §3 */
    torporOnReferendumLoss?: boolean;
    /** "If \<this vampire\> is ready during YOUR unlock phase, your prey
     *  chooses a ready minion they control; the chosen minion takes N
     *  unpreventable damage" (Aemilius). The choice belongs to the PREY,
     *  which is what makes it a `ChoiceFrame` rather than an automatic
     *  effect — and it is MANDATORY, since the card says "chooses".
     *  docs/crypt-wave-5.md §5 */
    unlockPhaseDamage?: { amount: number; aggravated?: boolean };
    /** "If \<this vampire\> is ready at the start of your discard phase,
     *  you get +N discard phase actions" (Sreelekha). p. 37 grants one by
     *  default, and the hook fires after that default is set.
     *  docs/crypt-wave-4.md §4 */
    discardPhaseActions?: number;
    /** "During an action, \<this vampire\> can burn N blood to give an
     *  ally or younger vampire you control +M stealth" (Abderrahim). The
     *  bonus goes to the ACTING minion, so it is offered only when that
     *  minion is one of theirs and stealth is needed (p. 26). */
    stealthGrant?: {
      blood: number;
      amount: number;
      /** Who may receive it. `allies` and `younger` are a UNION — the
       *  English "an ally OR younger vampire" reading recorded in
       *  docs/opposing-statics-design.md. `self` is the bearer's own
       *  action ("During a bleed action, Father Juan may burn a blood to
       *  get −1 bleed and +1 stealth"). */
      who: { allies?: boolean; younger?: boolean; self?: boolean };
      /** Only during these action kinds ("during a BLEED action"). */
      actionKinds?: ActionKind[];
      /** A bleed change paid with the stealth (Father Juan's −1). A bleed
       *  at or below 0 burns nothing, so no floor is needed here. */
      bleed?: number;
    };
    /** "During an action, \<this vampire\> can burn N blood to get +M
     *  bleed" (Virginie), "Once each turn, …" (Francisco Domingo de
     *  Polonia). Only during a bleed action of their own, "before Action
     *  Resolution" [ANK 20231124] [LSJ 19970718]. Not "(limited)": p. 20's
     *  rule is about action modifier cards. docs/lasombra-design.md §8.2 */
    bleedForBlood?: { blood: number; amount: number; oncePerTurn?: true };
    /** "Once each action, Ilyana may burn N blood to get +M intercept":
     *  while they attempt to block and need it (p. 26). The equipment
     *  clause of the same name asks a Discipline and has no limit.
     *  docs/anarchs-design.md §8.5 */
    interceptForBlood?: {
      blood: number;
      amount: number;
      /** "He may burn 1 blood to get +1 intercept against an archbishop,
       *  cardinal or regent attempting a political action" (Matteus), with
       *  no "once each action": he "can use his ability to get intercept
       *  multiple times during the same action" [ANK 20180307-2]. */
      repeatable?: true;
      political?: true;
      actingTitles?: VampireTitle[];
    };
    /** "Once each combat, before range is determined, he may burn N blood to
     *  get +M strength for the remainder of combat" (Xaviar).
     *  docs/anarchs-design.md §8.6 */
    strengthForBlood?: { blood: number; amount: number };
    /** "You may lock Michael during a referendum to change the votes and
     *  ballots of a \<sect\> vampire to votes and ballots of your choice":
     *  once each referendum, even if he unlocks [LSJ 20041207], and in
     *  torpor [LSJ 20011022]. docs/anarchs-design.md §8.5 */
    lockToChangeVotes?: { sect: Sect };
    /** "During the polling step of a political action, Kateline can burn 1
     *  blood to force a non-acting vampire to abstain", Quentin's the same
     *  for any vampire, and "lock to cancel the votes and ballots of any
     *  vampire during the referendum of a political action" (Demonstration).
     *  The blood is the bearer's, once each referendum; `lock` locks this
     *  card. docs/sabbat-clans-design.md §8 */
    forcesAbstention?: { blood?: number; lock?: true; notActing?: true };
    /** "When Michael enters combat, you may draw N card. Discard down to
     *  your hand size afterward." Asked as each combat begins, never in a
     *  later round. docs/anarchs-design.md §8.5 */
    combatBeginsDraw?: number;
    /** "Each round of combat, before range is determined, Cailean can set the
     *  range for that round. If he does so, skip the Determine Range step"
     *  (`rounds: "each"`). "If Michael performs a successful action to enter
     *  combat with a minion, he can set the range for the first round of the
     *  resulting combat to long" (`afterOwnRush`, never a combat that a
     *  block started). Once set, nothing resets it [RTR 19970630]
     *  [ANK 20180720]. Omael Kuman's `burnBloodToSetRange` is the same offer
     *  at a price. docs/sabbat-clans-design.md §8 */
    setRange?: { rounds: "each" | "first"; to: Array<"close" | "long">; afterOwnRush?: true };
    /** "You may burn this card when a \<Sabbat vampire\> attempts to block
     *  the vampire with this card. That blocking attempt fails, and that
     *  minion can't attempt to block this action again" (Vaulderie). "You"
     *  is the card's controller, whoever controls the vampire (p. 16).
     *  docs/lasombra-design.md §8.3 */
    burnToFailBlock?: PartyCondition;
    /** "If this minion is the target of a directed action while he or she is
     *  ready, you may burn this card to make the action fail" (Secret
     *  Passage). Not while a block is being attempted, or once one has
     *  succeeded [ANK 20260316] [LSJ 20041022]. "You" is the card's
     *  controller. docs/laibon-design.md §2, K3 */
    burnToFailAction?: true;
    /** "During your master phase, Uchenna may burn a blood to burn a card from
     *  your hand. Draw up to your hand size afterward": once a phase (p. 16),
     *  and in torpor too, since the card doesn't say "ready" [LSJ 20011022].
     *  It isn't a master phase action. docs/laibon-design.md §2, K4 */
    masterBurnFromHand?: { blood: number };
    /** "During your unlock phase, if the bearer is a ready Laibon, you may
     *  look at the top card of any Methuselah's library. If the card does not
     *  require a Discipline, show it to all players, and this Laibon may burn
     *  a blood to allow you to look at that Methuselah's hand" (Reliquary:
     *  Biague). docs/laibon-design.md §2, K4 */
    unlockLibraryLook?: { bearerSect: Sect; handForBlood: number };
    /** "During your unlock phase, choose Abombwe, Animalism or Fortitude"
     *  (Reliquary: Akunanse Remains): asked as each of the controller's
     *  unlock phases begins, whoever the bearer is, because the choice stays
     *  with the card if another minion takes it. Kept as the entry's
     *  `chosenDiscipline`, which `chosenDisciplineBoost` reads.
     *  docs/laibon-design.md §5, question 19 */
    unlockChooseDiscipline?: string[];
    /** "During your discard phase, burn this card and inflict N unpreventable
     *  damage on each Kiasyd or changeling ally you control who did not
     *  successfully bleed this turn" (Song of Pan). As the phase begins, with
     *  nothing asked; `who` is a union. docs/lasombra-design.md §8.10 */
    discardPhaseToll?: { damage: number; who: { clan: string; allyTag: string } };
    /** "After resolution of any political action, if \<this vampire\>
     *  abstained (even in torpor), they can gain N blood" (Alvaro): they
     *  cast no vote and no ballot in its referendum, titled or not
     *  [LSJ 20010526]. docs/lasombra-design.md §8.9 */
    gainIfAbstained?: { blood: number };
    /** "If \<this vampire\> performs a political action whose referendum
     *  passes, they can unlock during the discard phase" (Antonio Delgado).
     *  Free, unlike Fiendish Tongue's `discardPhaseUnlockOnBleed`.
     *  docs/lasombra-design.md §8.9 */
    freeDiscardUnlockOnPass?: true;
    /** "If \<this vampire\> successfully hunts, he does not unlock as normal
     *  during his next unlock phase" (Eddie Gaines): the bearer's own hunt,
     *  and the one-shot `MinionState.skipNextUnlock`, so another card can
     *  still unlock him. docs/anarchs-design.md §8.3 */
    huntSkipsNextUnlock?: true;
    /** "If the attached vampire is burned or sent to torpor, this card is
     *  burned and the acting vampire gets +X votes, where X is the number of
     *  non-contested votes this vampire has" (Political Struggle). It also
     *  records the acting vampire as the card's `chosen` minion, which
     *  `rushGrant`'s `who: { scope: "chosen" }` reads.
     *  docs/lasombra-design.md §8.9 */
    votesFromLostBearer?: true;
    /** "During an action, \<this vampire\> can discard X \<type\> cards to
     *  get +X intercept" (Angelica): once each action, only if it needs
     *  intercept, "but she can get more than she needs" [LSJ 20010111].
     *  The cards go all at once and are replaced after that
     *  [LSJ 19981005], so they're picked in a choice window first. */
    discardForIntercept?: { cardTypes: PlayCostCardType[] };
    /** "If \<this vampire\> is ready during your master phase, you can lock
     *  him to get +N master phase action" (Isanwayen). On a card in play that
     *  sits on no minion, the card locks itself: "During your master phase,
     *  you can lock this card to get +1 master phase action" (The Parthenon).
     *  docs/laibon-design.md §8 */
    lockForMasterAction?: number;
    /** "\<This vampire\> may burn N blood to cancel a minion card played by
     *  your predator or prey as it is played (no cost is paid)" (Khalu). It
     *  prints no "ready", so it works in torpor [LSJ 20011022]. A minion card
     *  is any library card that isn't a master or an event (p. 43).
     *  docs/laibon-design.md §8 */
    cancelMinionCardForBlood?: { blood: number };
    /** "During your discard phase, you may burn a pool to unlock \<this
     *  vampire\>" (Pherydima) — `unlockForEdge` with another price. It
     *  prints no "ready", so it works in torpor [LSJ 20011022]. */
    unlockForPool?: { amount: number; when: "discardPhase" };
    /** "Once each turn, after resolution of an action performed by \<this
     *  vampire\> during which your prey burned 1 or more pool, you can
     *  gain N pool" (Věnceslava). "During which" is read off the event
     *  log for that action id — the record already exists, so there is
     *  nothing to bookkeep (the Week of Nightmares lesson). */
    actionPoolGain?: { amount: number; preyBurnedPool: boolean; oncePerTurn?: boolean };
    /** "After \<this vampire\> successfully bleeds (for 1 or more), you
     *  get +N hand size UNTIL YOUR NEXT DISCARD PHASE" (Fotini). A third
     *  duration beside the turn-frame and combat-frame grants: it lifts
     *  as the discard phase OPENS, before the hand is measured, which is
     *  what stops it being a free extra card at end of turn.
     *  docs/crypt-wave-6.md §5 */
    bleedSuccessHandSize?: { amount: number; preyOnly?: boolean };
    /** "After \<this vampire\> successfully bleeds your prey (for 1 or
     *  more), he can gain N blood" (Gostoso). Taken automatically:
     *  costless, purely beneficial and unpunished by anything on the card
     *  (the Cursed Abattoir reading), and `BloodGained` clamps at
     *  capacity so it can never hurt. docs/crypt-wave-4.md §3 */
    bleedSuccessBlood?: { amount: number; preyOnly?: boolean };
    /** "If Ubende is ready, you gain a pool whenever \<this vampire\>
     *  successfully bleeds your prey" (Ganhuru): the controller's pool, and
     *  automatic. `whileReadyNamed` names a vampire under any controller, as
     *  the text does (Rurik Rakoczy's reading), and is asked as the bleed
     *  succeeds. docs/laibon-design.md §2, K2 */
    bleedSuccessPool?: { amount: number; preyOnly?: boolean; whileReadyNamed?: string };
    /** "During your turn, you can BURN THE EDGE to unlock \<this
     *  vampire\>" (Kalinda). The Edge is a shared token, so this is a
     *  cost paid from the table rather than from a resource of yours. */
    unlockForEdge?: boolean | "discardPhase";
    /** "You can burn the Edge during your discard phase to gain N pool"
     *  (Hartmut Stover). docs/sabbat-clans-design.md §8 */
    poolForEdge?: number;
    /** "During your unlock phase, you can burn the Edge to give Lucinde N
     *  blood from the blood bank" (Lucinde): in torpor too [LSJ 20011022],
     *  but not at full capacity, where it would do nothing.
     *  docs/red-list-design.md §8 */
    unlockBloodForEdge?: number;
    /** "You can unlock \<this vampire\> after a referendum called by them
     *  passes" (Sybren van Oosten). The `referendum.afterResolution`
     *  window, which already opens only on a PASS. */
    unlockAfterOwnReferendum?: boolean;
    /** "During a bleed action, you can burn 1 counter from this card to
     *  give a \<tagged\> ally you control +1 bleed" (Cursed Abattoir). Not
     *  "(limited)": p. 20's one-limited-bonus rule is about action
     *  MODIFIER cards, and this is an ability of a card in play (the Club
     *  Illusion precedent). */
    bleedForCounter?: { amount: number; tag: string };
    /** "Once each combat, you can burn 1 counter from this card to give a
     *  wraith or zombie ally you control 1 maneuver or press" (Dance of
     *  the Dead) — and "if this card has no counters, burn it". */
    combatGrantForCounter?: {
      grants: Array<"maneuver" | "press">;
      burnWhenEmpty?: boolean;
    };
    /** "During your unlock phase, you can burn 1 counter from this card.
     *  You can burn counters from no more than N \<card\>s each unlock
     *  phase. If this card has no counters, burn it and \<payoff\>"
     *  (Split the Veil) — a timer that pays out when it runs down.
     *  docs/wraith-zombie-design.md §5 */
    unlockCountdown?: {
      /** How many copies may be ticked in one unlock phase. */
      maxCardsPerPhase: number;
      /** What happens when the last counter goes. */
      payoff: "returnUndeadAllyFromAshHeap";
    };
    /** "They can burn N blood to burn this card" (Disarm) — the BEARER
     *  buying the card off. Not `vulnerableTo`, which costs a Ⓓ action
     *  and can be blocked: this costs only blood, and the card prints no
     *  timing restriction, so it is offered in the bearer's controller's
     *  own turn windows whenever they can pay.
     *  docs/combat-attachments-design.md §5 */
    bearerCanBurn?: { blood: number };
    /** "That Methuselah may burn this card by burning the Edge" (Hand
     *  Intervention) — a seat in the entry's `chosenSeats` who holds the
     *  Edge, not the card's controller. No printed timing, so it is offered
     *  in `noTimingWindow`. docs/tremere-antitribu-design.md §10.3 */
    chosenSeatBurnsForEdge?: true;
    /** "Your PREY can burn the Edge during YOUR unlock phase to burn N
     *  blood from Keith" (Keith Moody) — offered to the bearer's
     *  controller's prey, in that controller's unlock phase, while the prey
     *  holds the Edge and the bearer has blood. No "ready": his ability
     *  works in torpor [LSJ 20011022]. docs/tremere-antitribu-design.md
     *  §10.3 */
    preyBurnsEdgeToBurnBlood?: number;
    /** "Minions can burn this card as a Ⓓ action" and its variants — the
     *  counter-play clause on ~25 cards (docs/granted-actions-design.md
     *  §4.5). Any Methuselah's minions may take it; it is directed at this
     *  card's controller, who alone may block. */
    vulnerableTo?: {
      /** Who may take it. Default: any minion, any Methuselah. */
      who?: {
        kind?: "vampire" | "ally";
        clan?: string;
        /** "Non-Ravnos minions", "Non-Ventrue minions". */
        notClan?: string;
        sect?: Sect;
        /** "Vampires with capacity 5 or more". */
        minCapacity?: number;
        /** "TITLED vampires can call a referendum to burn this card" (The
         *  New Inquisition) — any printed or card-granted title, which is
         *  the same `m.title` every other titled-vampire filter reads.
         *  docs/gehenna-unlock-design.md §5 */
        titled?: boolean;
        /** "Anarchs controlled by other Methuselahs" — excludes the
         *  card's own controller. */
        othersOnly?: boolean;
        /** "OTHER minions can burn this card" (Pentex™ Subversion) — the
         *  minion the card is attached to may not. */
        excludeBearer?: boolean;
        /** "THIS vampire can burn this card" (Haven Uncovered) — only the
         *  minion the card is attached to may. */
        bearerOnly?: boolean;
        /** A printed sub-type on the minion's own card ("CHANGELING
         *  allies", Black Forest Base) — matched against the tags of the
         *  entries attached to it, which for an ally is its own card text.
         *  The V5 pool has no changeling ally, so this correctly
         *  enumerates nothing today (docs/politics-locations-design.md §5). */
        tag?: string;
      };
      /** "as a +1 stealth Ⓓ action". */
      stealth?: number;
      /** "…that costs 1 blood / 2 pool" (paid at resolution, p. 27). */
      cost?: { pool?: number; blood?: number };
      /** Per-actor stealth riders: "Tremere get +1 stealth during that
       *  action"; "Nosferatu get −1 stealth during that action". */
      stealthFor?: Array<{ clan?: string; sect?: Sect; titled?: boolean; delta: number }>;
      /** What success does: burn the card (default), or move control of it
       *  to the acting minion's controller — "Vampires can steal this
       *  location as a Ⓓ action" (docs/control-change-design.md §6) — or
       *  strip its counters and leave it in play, "burn ALL THE COUNTERS
       *  from this card" (Powerbase: Madrid, docs/unlock-tolls-design.md
       *  §5) — or move every counter on it to the ACTING minion's
       *  controller's pool, "a vampire controlled by another Methuselah
       *  can move all the blood on this card to his or her controller's
       *  pool as a Ⓓ action" (the Powerbase raid,
       *  docs/blood-banking-locations-design.md §4). The raid is not
       *  `burnCounters`: the counters go somewhere. */
      outcome?:
        | "burn"
        | "steal"
        | "shuffleIntoLibrary"
        | "burnCounters"
        | "takeCounters"
        /** "Any Assamite can ADD 1 BLOOD TO THIS CARD as an action"
         *  (Heartblood of the Clan) — the one member of this family that
         *  HELPS the card. It is the same machinery all the way down (who
         *  may act, the cost at resolution, p. 27's success), and only the
         *  outcome differs, so it belongs here rather than in a parallel
         *  grant nobody would keep in step.
         *  docs/uncontrolled-graduation-design.md §6 */
        | "addCounter"
        /** "…can take a Ⓓ action to UNLOCK GENGIS AND TAKE CONTROL OF HIM
         *  until the end of the turn": the outcome is on the vampire whose
         *  card this is, not on the card. The action is directed at that
         *  vampire, so whatever keeps other Methuselahs' actions off them
         *  applies. docs/anarchs-design.md §8.8 */
        | "borrowBearer";
      /** "Gengis cannot block that action": the bearer can't. Their
       *  controller's other minions can. */
      bearerCannotBlock?: true;
      /** "Any vampire(s) can burn this card with TWO +1 stealth actions"
       *  (Pulled Fangs) — each successful action adds a counter to the
       *  card, and the Nth burns it. Two actions in total, by whomever
       *  [ANK 20170202-2]. docs/brujah-antitribu-design.md §9.3 */
      actionsToBurn?: number;
      /** "Vampires can call a REFERENDUM to burn this card as a +1 stealth
       *  political action" (Anarch Revolt, War of Ages) — the action is
       *  political and undirected, and the referendum decides, rather than
       *  success burning the card outright.
       *  docs/pool-drain-design.md §6 */
      via?: "politicalAction";
      /** "…; DURING THAT REFERENDUM, non-Anarch titles are worth -1 vote"
       *  (Fee Stake) — a rider on the referendum the card's own burn
       *  action calls, seeded in `referendumSetup`, which is the one hook
       *  that fires as a referendum opens. docs/fee-stake-design.md §3 */
      refVoteModifier?: { amount: number; titledOnly?: boolean; notSect?: Sect };
      /** "…if that action is successful, this Anarch is LOCKED and does
       *  not unlock as normal during their next unlock phase" (Stolen
       *  Police Cruiser) — a rider on the bearer, on top of the burn.
       *  `MinionState.skipNextUnlock` was built for Toreador Grand Ball
       *  and has been waiting for this. docs/opposing-statics-design.md §2 */
      bearerPenalty?: { lock?: boolean; skipNextUnlock?: boolean; bearerSect?: Sect };
      /** "This minion may burn this card AND UNLOCK as a Ⓓ action" (Burden
       *  the Mind) — the mirror of `bearerPenalty`: the bearer's own escape
       *  action leaves them unlocked, which is the point of taking it, since
       *  announcing the action locked them (p. 25).
       *  docs/block-taxes-design.md §5 */
      unlockBearerOnBurn?: boolean;
      /** "…in that referendum, EACH COUNTER represents a vote in favor of
       *  burning the card" (National Guard Support) — votes that belong to
       *  no Methuselah, seeded as the burn referendum opens.
       *  docs/keepers-of-tradition-design.md §0 item 4 */
      countersAsVotesFor?: boolean;
      /** "…as a Ⓓ action that INFLICTS 1 unpreventable environmental
       *  damage on acting vampires" (the four Path masters). A price on
       *  the ACTOR for taking the burn, not on the card's bearer — the
       *  mirror of `bearerPenalty`. Queued through `damageAfterAction`,
       *  the Daring the Dawn path, so it lands after the action resolves
       *  and cannot be prevented. */
      actorDamage?: { amount: number; aggravated?: boolean };
    };
  };
  /** Ally cards: printed stats — enters play with `life` from the blood
   *  bank (p. 22). docs/vozhd-allies-design.md for the rest. */
  ally?: {
    life: number;
    strength: number;
    bleed: number;
    /** "After this ally enters play, burn an ally or retainer you
     *  control" (the four Vozhd; War Ghoul prints it too and hand-rolls
     *  it). The victim is chosen at ANNOUNCEMENT and rides in the option
     *  id; `self` — the entering ally — is a legal choice, since the
     *  clause names a set the newcomer belongs to (§1). */
    enterPlayBurn?: { kinds: Array<"ally" | "retainer">; allowSelf?: boolean };
    /** "After this ally enters play, BURN IT UNLESS you remove an ally or
     *  vampire in your ash heap from the game" (Rotting Behemoth) — an
     *  entry cost paid out of the ash heap, asked the moment it arrives.
     *
     *  **Burnt vampires are deliberately not modelled in the ash heap**
     *  (docs/ash-heap-design.md), so the "vampire" half correctly matches
     *  nothing today and the ally half plays; when phase 7 puts crypt
     *  cards there, this card gains the other half for free.
     *  docs/wraith-zombie-design.md §6 */
    enterPlayAshCost?: {
      cardTypes: PlayCostCardType[];
      /** "…remove an ally OR VAMPIRE in your ash heap from the game"
       *  (Rotting Behemoth). A burnt vampire's card has no handler, so it
       *  answers no printed type and has to be admitted explicitly
       *  (docs/ledger-closeout.md §9). */
      includeCrypt?: boolean;
    };
    /** "Unlock this vampire if this is their FIRST successful recruit ally
     *  action this turn" (Spectral Servitor). "First this turn" is a
     *  question the event log already answers — no counter is stored.
     *  docs/wraith-zombie-design.md §7 */
    unlockRecruiterOnFirst?: boolean;
    /** "It can strike: 3R damage" — a strike printed on the MINION, not
     *  on a weapon. Compiled through the same `chooseWeaponStrike` path,
     *  minus the "cannot use equipment" restriction: an ally's own body
     *  is not equipment (§2). */
    strike?: {
      /** `null` with `hand`: strength plus `handBonus`, as a melee weapon. */
      damage: number | null;
      ranged: boolean;
      aggravated?: boolean;
      /** "Hand strike at +1 damage, aggravated" (Escaped Mental Patient): a
       *  HAND strike (`source: "hand"`), so close range only and still
       *  allowed under "hand strikes only". The plain hand strike is
       *  offered beside it [ANK 20190717-2]. docs/malkavian-design.md §14.3 */
      hand?: true;
      handBonus?: number;
      /** "…burn him at the end of combat if this strike has resolved". */
      burnSelfIfResolved?: true;
    };
    /** "This ally can play cards requiring basic Animalism as a vampire
     *  with capacity 5" (p. 11 defines the whole rule; §3). The listed
     *  Disciplines go onto the ally's `MinionState.disciplines`, which is
     *  all the enumerators read — they ask `disciplinesOf`, never
     *  `m.kind`. */
    playsAsVampire?: Record<string, DisciplineLevel>;
    /** The printed sub-type — "Wraith with 1 life", "Zombie with 2 life".
     *  Sugar that puts the word in `permanent.tags`, so a card cannot
     *  declare its sub-type in one place and be filtered in another. The
     *  word carries no rules of its own: it appears nowhere in the
     *  rulebook, exactly like "ghoul". docs/wraith-zombie-design.md §§1–2 */
    subtype?: "wraith" | "zombie" | "ghoul" | "mortal" | "mage" | "demon" | "changeling";
    /** "This ally cannot have or use equipment (or retainers)" (Bone
     *  Shambler, Gravebound Drone) — a gate on OPTIONS: the ally is not
     *  offered as a bearer. */
    cannotEquip?: { retainers?: boolean };
    /** "This ally cannot gain life" (Rotting Behemoth). Read where life is
     *  ADDED, so burning and paying still work normally. */
    cannotGainLife?: boolean;
    /** "This ally can perform actions the turn it is recruited" (Spectral
     *  Servitor) — the exemption from p. 22, which `cannotActThisTurn`
     *  otherwise sets from `recruited`. */
    actsWhenRecruited?: boolean;
    /** "If a vampire controlled by ANOTHER Methuselah burns \<this ally\>
     *  in combat or as an action, he or she gains N blood" (Young Bloods).
     *  The burner is DERIVED at the moment the ally leaves the ready
     *  region — the other combatant, or the acting minion of an action
     *  aimed at it — rather than plumbed through every burn path.
     *  docs/plain-allies-design.md §5 */
    burnBounty?: { blood: number };
    /** "If \<this ally\> is burned, shuffle him into his owner's library"
     *  (Amam and the other mummies). Fired before the burn, so the entry
     *  leaves play through `shuffleIntoLibrary` instead of the ash heap.
     *  docs/plain-allies-design.md §5 */
    shuffleIntoLibraryOnBurn?: boolean;
    /** "If a minion OPPOSING \<this ally\> in combat is burned, \<the
     *  ally\> can gain N life" (Amam). Optional — the card says "can" —
     *  and capped at starting life like every other life gain. */
    opposingBurnedGainLife?: number;
  };
  /** Weapon equipment (docs/weapons-design.md): a strike it provides —
   *  fixed `damage` (gun) or strength-based (`damage: null, handBonus`);
   *  optionally aggravated / with a per-combat maneuver. */
  weapon?: {
    damage: number | null;
    handBonus?: number;
    ranged: boolean;
    aggravated: boolean;
    maneuverPerCombat?: boolean;
    /** "…with TWO optional maneuvers each combat" (Deer Rifle). The
     *  counted form of the flag above; 1 and the flag mean the same.
     *  docs/conditional-weapons-design.md §1 */
    maneuversPerCombat?: number;
    /** "…only usable to get to CLOSE RANGE" (Blade of Bellona) — offered
     *  only while the range is long, which is the only state the maneuver
     *  could change to close. docs/conditional-weapons-design.md §1 */
    maneuverToCloseOnly?: boolean;
    /** "Only usable AFTER THE FIRST ROUND of combat" (RPG Launcher) — a
     *  gate on the strike option, beside the range gates.
     *  docs/conditional-weapons-design.md §2 */
    notFirstRound?: boolean;
    /** "Strike: 2R damage, ONLY USABLE AT LONG RANGE" (Sniper Rifle) — a
     *  gate on options, so a close round simply does not list it.
     *  docs/weapon-riders-design.md §3 */
    onlyAtLongRange?: boolean;
    /** "…only usable once each COMBAT" (Chainsaw, Sawed-Off Shotgun,
     *  Brass Knuckles, Gas-Powered Chainsaw) or "once each ROUND" (Combat
     *  Shotgun, Mark V).
     *
     *  Keyed on the CARD INSTANCE, which is what the ruling asks for:
     *  *"a second copy allows a second use in the same combat"*
     *  [ANK 20230316]. A bearer holding two Chainsaws gets two strikes;
     *  keying it to the bearer would silently take one away. Note this is
     *  not `spec.combatLimit`, which is per VAMPIRE (p. 32). */
    usableOnce?: "combat" | "round";
    /** "[SUP] As above, OR strike: 1R damage, with 1 optional maneuver each
     *  combat" (Tinglestripe): a second strike, and a maneuver that chooses
     *  that one, on the superior version only (`superiorVersion`).
     *  docs/lasombra-design.md §8.6 */
    superiorStrike?: { damage: number; maneuverPerCombat?: true };
    /** "ALTERNATIVELY, inflict strength ranged damage as a strike and, after
     *  strike resolution, turn this weapon face down" (Kerrie): a second
     *  strike that the weapon always has. docs/laibon-design.md §2, K5 */
    alternateStrike?: AlternateStrike;
    /** "Strike: Send the opposing vampire to torpor. This card is
     *  transferred to that vampire" (Rowan Ring): no damage, at close range
     *  only, and never against an ally. docs/laibon-design.md §2, K5 */
    sendsToTorpor?: true;
    /** "After the bearer strikes with this gun, they get 1 optional
     *  additional strike (limited), ONLY USABLE TO STRIKE WITH THIS GUN,
     *  this round" (AK-47). The restriction is the .44 ruling's
     *  `committedStrike`. docs/weapon-riders-design.md §2 */
    additionalStrikeSelf?: boolean;
    /** "1 optional press, ONLY USABLE TO CONTINUE COMBAT, each combat"
     *  (Righteous Blade). docs/weapon-riders-design.md §4 */
    continuePressPerCombat?: number;
    /** "If the bearer BLOCKS, they can, before range is determined, set
     *  the range for the first round of the resulting combat to long, and
     *  their initial strike that round must be with this weapon"
     *  (Sniper Rifle). docs/weapon-riders-design.md §3 */
    blockSetsLongRange?: boolean;
    /** "Once each combat, the bearer can burn N blood to cancel a
     *  \<keyword\> card as it is played by the opposing minion, and its
     *  cost is not paid" (Sword of the Archangel). The V5 pool's only two
     *  keyword cards are unsupported, so this correctly matches nothing
     *  today. docs/weapon-riders-design.md §5 */
    cancelKeywordCard?: {
      blood: number;
      keywords: string[];
      /** "…THIS SALUBRI can burn 1 blood": another clan's bearer can't
       *  (p. 41; docs/brujah-antitribu-design.md §10.6). */
      clan?: string;
    };
    /** "ONLY USABLE BY Brujah antitribu" (Sword of Judgment) — a minion of
     *  another clan can carry it, but gets no strike and no additional
     *  strike from it. docs/brujah-antitribu-design.md §10.4 */
    usableByClan?: string;
    /** "Strike: HAND STRIKE at +1 damage. (This strike is both a hand
     *  strike and a melee weapon strike)" (Bundi). It can be chosen under
     *  "hand strikes only", and what improves a hand strike improves it.
     *  docs/brujah-camarilla-design.md §13.3 */
    handStrike?: true;
    /** "The bearer gets an optional additional strike (limited) each
     *  round, even if they don't use this weapon's strike" (Sword of
     *  Judgment). docs/brujah-antitribu-design.md §10.4 */
    additionalStrikeEachRound?: boolean;
    /** "If MORE THAN N damage is inflicted on an opposing vampire by this
     *  weapon in a given combat, that vampire is sent to torpor", and the
     *  weapon follows them (Wooden Stake).
     *  docs/brujah-antitribu-design.md §10.4 */
    torporOverDamage?: number;
    /** "Damage inflicted on a Kiasyd by this weapon is aggravated" (Poker):
     *  this weapon's strikes only, and not in the weapon's printed profile
     *  [LSJ 20020729]. docs/sabbat-clans-design.md §8 */
    aggravatedVsClan?: string;
    /** "If all of the damage done by this strike is prevented by a card or
     *  cards that require Fortitude [for], burn this weapon after strike
     *  resolution" (Poker): the Discipline. A prevention that this never
     *  names, or one point that lands, keeps the weapon.
     *  docs/sabbat-clans-design.md §8 */
    burnsIfPreventedBy?: string;
    /** "Once each turn, if the opposing vampire is burned during this
     *  weapon's strike resolution and the bearer remains ready, the
     *  bearer can unlock at the end of combat" (Sword of the Archangel).
     *  docs/weapon-riders-design.md §6 */
    unlockOnKill?: boolean;
    /** "BURN AFTER USE" (Grenade, Smoke Grenade, White Phosphorus
     *  Grenade, Waxen Poetica) — the weapon is burned when its strike
     *  RESOLVES, not when it is chosen. The rulings are emphatic that
     *  these are different moments: *"does not burn if combat ends
     *  before it resolves"* [LSJ 19981006] [LSJ 20001127-2].
     *  docs/one-shot-weapons-design.md §1 */
    burnAfterUse?: boolean;
    /** "If \<this\> is used at CLOSE RANGE, the minion with this weapon
     *  takes N damage" (Grenade 1, White Phosphorus Grenade 1
     *  aggravated). Environmental damage [LSJ 19970801] — source null,
     *  so no one inflicted it. docs/one-shot-weapons-design.md §2 */
    selfDamageAtCloseRange?: { amount: number; aggravated?: boolean };
    /** "END COMBAT as a strike" (Smoke Grenade) — a strike that ends
     *  combat instead of dealing damage (p. 33). `damage` is ignored.
     *  docs/one-shot-weapons-design.md §3 */
    combatEndsStrike?: boolean;
    /** "NOT USABLE AGAINST a vampire with Celerity, an ally, or a
     *  retainer" (Waxen Poetica) — a gate on the option, read from the
     *  OPPOSING minion. docs/one-shot-weapons-design.md §4 */
    notUsableAgainst?: { disciplines?: string[]; allies?: boolean };
    /** "Bearer takes N damage during strike resolution when striking with
     *  this gun, but only ONCE EACH COMBAT" (Zip Gun). The close-range
     *  sibling above is `selfDamageAtCloseRange`; this one fires at any
     *  range, which is why it is a second field rather than a flag on the
     *  first — the two cards' gates have nothing in common.
     *  Environmental, like every other bearer self-damage
     *  [LSJ 19970801]. docs/armed-mid-combat-design.md §3 */
    selfDamageOnStrike?: { amount: number; aggravated?: boolean; oncePerCombat?: boolean };
    /** "Burn after use OR AT THE END OF COMBAT" (Molotov Cocktail) — the
     *  second half of a one-shot weapon that is a combat card, and so has
     *  no business surviving the fight it was played in.
     *  docs/armed-mid-combat-design.md §2 */
    burnAtEndOfCombat?: boolean;
    /** "…NOT USABLE THE ROUND IT IS PUT IN PLAY" (Molotov Cocktail). Read
     *  against `entry.attachedRound`, which the engine records when a
     *  card enters play during a combat — `notFirstRound` is a different
     *  question (the combat's first round, not the card's).
     *  docs/armed-mid-combat-design.md §2 */
    notUsableAttachRound?: boolean;
    /** "Or, if bearer has ANOTHER <this weapon>, strike: 2R damage, with an
     *  optional maneuver each combat (a minion may use only one Beretta
     *  9mm to maneuver each round)" (Beretta 9mm). Asked of the bearer on
     *  every read, so losing the second copy loses the profile. The
     *  parenthetical is the card's own word and beats the engine's "one
     *  weapon maneuver per side per combat" for two copies of this card:
     *  each copy may maneuver once a combat, one copy a round.
     *  docs/keepers-of-tradition-design.md §1 */
    pairedWithAnother?: { damage: number };
    /** "Once each combat, if this weapon is used to strike at close range
     *  and the opponent doesn't dodge the strike, the bearer gets an
     *  optional press this round, only usable to continue combat" (Meat
     *  Hook). Once each combat PER COPY. docs/tremere-antitribu-design.md §8 */
    pressOnCloseStrike?: boolean;
    /** "At close range, a vampire with \<discipline\> may destroy this weapon
     *  as a strike with first strike that costs N blood" (Meat Hook) —
     *  offered to EITHER combatant vampire, the bearer included (owner
     *  answer, tremere-antitribu-design §5 item 3). */
    destroyStrike?: { discipline: string; blood: number };
  };
  /** Printed KEYWORDS — a line above the card text, like "Grapple." or
   *  "Aim.", which are neither card types nor Disciplines. Answered
   *  centrally by `compileSpec` and denormalized onto `CardPlayFrame`, so
   *  a card that filters on one never reads another card's spec.
   *  docs/weapon-riders-design.md §5 */
  keywords?: string[];
  /** An ADVANCED crypt card, and what its [MERGED] line gives: "Anarch
   *  Baron of Los Angeles" (Jeremy MacNeil). The line "only applies if the
   *  card is merged" (p. 37), so it's never in `permanent`. Every advanced
   *  card that is built declares this, `{}` when it prints no such line:
   *  without it the vampire isn't offered a merge. `disciplines`: "Gengis
   *  gets +1 level of Auspex [aus]" is 1, "she has superior Spiritus" is
   *  "superior". docs/anarchs-design.md §8.8 */
  merged?: { sect?: Sect; title?: VampireTitle; city?: string; disciplines?: Record<string, MergedLevel> };
  /** "Can enter combat with a minion/vampire as a Ⓓ action" granted by
   *  this card in play — to the ally itself, or to the employer for
   *  retainers (Twisted Bloodhound). */
  /** An ally that can enter combat as a Ⓓ action of its own (the Vozhd,
   *  Rotting Behemoth). `cost` is "…as a Ⓓ action that COSTS 1 LIFE": an
   *  ally's life is its blood field (p. 11), so it is an ordinary blood
   *  cost, paid at resolution and only on success (p. 27).
   *  docs/wraith-zombie-design.md §4 */
  rush?: {
    targets: "minion" | "vampire";
    /** `edge`: "If you control the Edge, Hrothulf can BURN IT to enter combat
     *  …": offered only to the Methuselah who has the Edge, and burned only
     *  if the action succeeds [LSJ 20030519]. docs/anarchs-design.md §8.3 */
    cost?: { blood?: number; pool?: number; edge?: true };
    /** "In that combat, Faruq gets +1 strength": for the rush's own combat,
     *  never for the one that a block starts (p. 27).
     *  docs/anarchs-design.md §8.3 */
    riders?: { strength?: number };
    /** "…can enter combat with a LOCKED vampire" (Nathaniel Bordruff).
     *  `enumerateRushTargets` has always understood this; no crypt card
     *  had asked for it (docs/crypt-wave-2.md §1). */
    lockedOnly?: boolean;
    /** "…may enter combat with a ready vampire CONTROLLED BY ANOTHER
     *  METHUSELAH as a Ⓓ action" (Muddled Vampire Hunter). War Ghoul's
     *  rush is unqualified and reaches its own controller's vampires;
     *  this one may not. docs/plain-allies-design.md §2 */
    othersOnly?: boolean;
    /** "…a minion controlled by your PREDATOR OR PREY" (Gustaphe
     *  Brunnelle). docs/first-blood-nosferatu-design.md §4 */
    controlledBy?: "prey" | "predatorOrPrey";
    /** "…any vampire OF CAPACITY BELOW 4" (Amelia, as 3). Derived capacity,
     *  re-read at resolution by `rushTargetOk`.
     *  docs/brujah-antitribu-design.md §6 */
    vampireMaxCapacity?: number;
    /** "…any ready LASOMBRA OR TZIMISCE" (Salinger) — the union. */
    clans?: string[];
    /** "…any ready NON-CAMARILLA vampire" (Lucinde). */
    notSect?: Sect;
    /** "…a YOUNGER vampire" / "…an OLDER vampire": the capacity terms
     *  `rushTargetOk` already reads for a library rush; a hand vampire's
     *  printed rush prints them (docs/hand-play-design.md §12.4). */
    youngerOnly?: boolean;
    olderOnly?: boolean;
    /** "…as a +1 STEALTH Ⓓ action" (Amelia). */
    stealth?: number;
  };
  /** "Requires a prince or justicar" — the acting vampire's title must be
   *  one of these (p. 28 titles). */
  requiresTitle?: VampireTitle[];
  /**
   * Which way this political action's referendum moves POOL, for a card
   * whose terms are BESPOKE and so has no `ref*` primitive to read it
   * from (Parity Shift, Banishment, Cardinal Benediction, the Justicars).
   *
   * The primitive declares it where there is one; this is the same
   * declaration for the cards that hand-roll their terms, so that "every
   * political action says which way the pool moves" has no exceptions
   * (docs/ai-referendum-view-design.md §5).
   */
  referendumEffect?: "burn" | "gain" | "other";
  /**
   * Which declared terms key names the seats that lose pool, and which
   * names those that gain it — for a card whose terms are bespoke.
   *
   * Parity Shift is why this is per card and not a convention: "allocate
   * 3 of THEIR pool among 1 or more other Methuselahs" makes the CHOSEN
   * seat the loser and the allocated seats the gainers, the reverse of
   * every allocate-burn beside it.
   */
  referendumSeats?: {
    losers?: { key: string; each?: number };
    gainers?: { key: string; each?: number };
  };
  /** "Requires a TITLED Camarilla vampire" — any title at all, which is
   *  a different question from the named list above.
   *  docs/referendum-terms-design.md */
  requiresTitled?: boolean;
  /** "Remove this card from the game, even if the action or the referendum
   *  fails or is canceled" (Reinforcements): wherever a PLAYED copy would
   *  be filed in the ash heap, it leaves the game instead. A copy
   *  discarded from hand is not played and goes to the ash heap as usual.
   *  docs/brujah-antitribu-design.md §8.3 */
  removedFromGameAfterPlay?: true;
  /** "Requires a NON-STERILE \<x\>" (Waters of Duat, Childe of the
   *  Revolution). "Sterile vampires cannot perform actions to put new
   *  vampires in play" (glossary, p. 42) — a real rulebook trait that no
   *  V5 card grants, so this correctly passes every vampire today.
   *  docs/token-vampire-design.md §4 */
  requiresNonSterile?: boolean;
  /** "You may not play this card if ANOTHER <this card> IS IN PLAY"
   *  (National Guard Support) — any Methuselah's copy, which is not what
   *  `unique` asks (a copy you control). docs/keepers-of-tradition-design.md §2 */
  notIfCopyInPlay?: boolean;
  /** "Requires an Anarch" / "…a Sabbat vampire" — the playing vampire's
   *  sect must be one of these. */
  requiresSect?: Sect[];
  /** "Requires a NON-ANARCH vampire" (Go Anarch) — the playing vampire's
   *  sect must be none of these; a minion with no sect meets it.
   *  docs/hand-play-design.md §13.12 */
  requiresNotSect?: Sect[];
  /** "Requires a NON-TITLED vampire" (Go Anarch) — no title at all, the
   *  inverse of `requiresTitled`. docs/hand-play-design.md §13.12 */
  requiresUntitled?: boolean;
  /** "Requires a RED LIST minion" (Rebirth), or a "NON-RED LIST vampire"
   *  (Red List, Trumped-Up Charges), as `isRedList` answers it.
   *  docs/red-list-design.md §8 */
  requiresRedList?: boolean;
  requiresNotRedList?: boolean;
  /** "Requires a Ravnos" etc. — the playing vampire's clan. */
  requiresClan?: string[];
  /** "Only usable by a … minion WITH A GUN" (Suppressing Fire) — the
   *  playing minion must carry a card in play with one of these tags.
   *  Not a discipline, not a clan: a piece of equipment.
   *  docs/second-minion-modifiers-design.md §1 */
  requiresAttachedTag?: string[];
  /** A condition on the ACTING minion, which is a different question from
   *  every `requires*` above: those gate who may PLAY the card, this gates
   *  who the card may be played AGAINST. "Only usable if a Camarilla or
   *  Sabbat vampire is bleeding you" (Banner of Neutrality), "…if a
   *  Camarilla vampire is acting" (Venetian Conference), "NOT usable if
   *  the acting minion is an Assamite or wraith or has flight" (Nest of
   *  Eagles). Every field is ANDed; a list inside one field is an OR.
   *  docs/acting-minion-reactions-design.md §1 */
  requiresActing?: {
    /** The acting minion must be a vampire of one of these sects. */
    sects?: Sect[];
    /** "…a VAMPIRE is bleeding you" — an ally acting fails the clause. */
    vampire?: boolean;
    /** Clans the acting minion must NOT be. Use the name the REGISTRY
     *  uses: "Assamite" is printed, and the pool calls that clan Banu
     *  Haqim (the CLAUDE.md lesson about clan names, which has cost this
     *  project a filter that matched nothing before). */
    notClans?: string[];
    /** "…or a WRAITH" — read with `isUndeadAlly`, which is the engine's
     *  one answer to that question. */
    notUndeadAlly?: boolean;
    /** "…or has FLIGHT" — a printed advantage. No minion in the pool has
     *  it today, so this correctly excludes nobody; it is here because
     *  the card prints it and a clause that is not built is not built. */
    notTags?: string[];
  };
  /** "Only usable when you are successfully bled for MORE THAN 2 pool"
   *  (Vendetta) — the bleed's amount as it resolved, after every modifier
   *  (owner ruling 2026-12-06), read off `ActionFrame.resolvedBleed`. Pair
   *  with `afterResolutionByTarget` and `ifBleedSucceeded`. A number, so it
   *  sits beside `rulesHold` rather than in the `UsabilityRule` union.
   *  docs/brujah-antitribu-design.md §6 */
  ifBledForMoreThan?: number;
  /** "…with capacity N or more". */
  requiresCapacity?: number;
  /** "Requires a vampire with capacity 5 OR LESS" (Atonement) — the ceiling
   *  to `requiresCapacity`'s floor. docs/lock-as-price-design.md §3 */
  requiresMaxCapacity?: number;
  /** "Requires a (ready) VAMPIRE" (Surprise Influence, Sense the Savage
   *  Way, Ghoul Escort) — the playing or employing minion must be a
   *  vampire, not an ally. Read by `meetsRequirements`. */
  requiresVampire?: boolean;
  /** The printed BURN OPTION icon (p. 17): "a Methuselah who does not
   *  control a minion who meets the requirements of this card or who is a
   *  legal target for it, may discard it during ANY Methuselah's unlock
   *  phase and replace it. Each Methuselah is limited to one such discard
   *  each unlock phase." Compiled into `burnOptionDiscardable`, which
   *  reads the spec's own requirement and attach filters.
   *  docs/burn-option-design.md */
  burnOption?: boolean;
  /** "Requires a prince, justicar or Inner Circle member" on a polling-step
   *  modifier — the *controller* must have a ready vampire with one of these
   *  titles (Closed Session, Private Audience), not the calling vampire. */
  /** "Requires 2 OR MORE ready vampires who follow the Path of \<x\>"
   *  (Privileged Position). The only counting requirement in the pool: its
   *  three siblings ask whether SOME ready vampire matches, which one
   *  `.some()` answers, and a count cannot be expressed that way.
   *  docs/path-cards-design.md §4 */
  requiresControlledPath?: { path: string; count: number };
  requiresControlledTitle?: VampireTitle[];
  /** "Requires a ready Anarch" / "…a ready Sabbat vampire" on a MASTER
   *  card — a condition on the Methuselah, not on any acting minion: you
   *  must control a ready vampire of this sect to play it. The sibling of
   *  requiresControlledTitle (docs/lock-grant-locations-design.md §6). */
  requiresControlledSect?: Sect[];
  /** "Requires a ready [clan]" on a Master card — the clan sibling. */
  requiresControlledClan?: string[];
  /** The clan symbol of a master that chooses or counts vampires of its clan
   *  as it's played. The symbol doesn't restrict who plays it, but a vampire
   *  who counts as any required clan can be chosen: Mata Hari for Dirty
   *  Contract [LSJ 20070708]. Read by `cardRequires`.
   *  docs/red-list-design.md §8 */
  clanSymbol?: string[];
  /** "Requires a ready Sabbat vampire WITH A CAPACITY ABOVE 4" (Toy Chest
   *  Test) — read in the SAME `.some()` as the sect, clan and title, so
   *  ONE vampire must meet them all; two checks would pass a small Sabbat
   *  vampire and a big independent one together. Derived capacity.
   *  docs/brujah-antitribu-design.md §5.2 */
  requiresControlledCapacityAbove?: number;
  usable: UsabilityRule[];
  /** "If this action is blocked, there is no combat. If the blocking minion
   *  is a vampire who can commit diablerie, that vampire may diablerize the
   *  acting vampire" (Recure of the Homeland, Rapid Healing, Regeneration)
   *  — rides to `ActionFrame.blockedAsTorpor`, so the card takes the default
   *  leave-torpor action's blocked branch. docs/tremere-antitribu-design.md §9.3 */
  blockedAsTorpor?: true;
  /** Tags an ACTION card announces with (`ActionAnnounced.cardTags`), for a
   *  card that asks what kind of action it is in. `leaveTorpor` is "is a
   *  'leave torpor' action" [LSJ 19980126] (Rapid Healing); Recure has no
   *  such ruling and so no tag (owner ruling 2026-12-02, §9.5). */
  actionTags?: string[];
  /** "If this referendum FAILS, the acting vampire burns 1 blood" (The
   *  Final Nights) — the other half of a referendum, and the first card
   *  in the pool to have one.
   *
   *  It cannot ride on `applyReferendum`, which by contract is never
   *  called for a failure, and it cannot ride on `onReferendumLost`,
   *  which iterates cards IN PLAY — the calling card is in the ash heap
   *  by then. It needs its own hook, `applyReferendumFailed`.
   *
   *  A CANCELLED referendum is not a failed one (docs/abstain-gate-design.md):
   *  it never resolves, so this never fires for it, which is what "if this
   *  referendum fails" says. */
  referendumFail?: {
    callingVampireBurnsBlood?: number;
    /** "If the referendum fails, this acting vampire takes N UNPREVENTABLE
     *  damage" (Rant!) — the same hook, a different currency.
     *  docs/referendum-blood-design.md §3 */
    callingVampireDamage?: number;
  };
  /** Frenzy keyword (p. 32): marks the card so frenzy-referencing effects
   *  (cancel/immunity) can find it. Adds a "frenzy" tag to the handler. */
  frenzy?: boolean;
  /** "Do not replace until …" — defers the replacement draw.
   *  `whileInPlay` is "do not replace AS LONG AS THIS CARD IS IN PLAY"
   *  (Dragonbound): the draw comes when the card leaves play, however it
   *  leaves. docs/gehenna-events-design.md §3 */
  /** "ONLY ONE <card> MAY BE PLAYED EACH TURN" (Instability), by anybody
   *  (`table`), or "YOU may play only one Patronage per turn" (`seat`). By
   *  NAME, for every card type: `oncePerGameByName`'s query over the log,
   *  back to the start of the turn. docs/the-edge-design.md §4,
   *  docs/sabbat-clans-design.md §8 */
  oncePerTurnByName?: "table" | "seat";
  /** "Only one \<card\> can be played or called in a GAME" (Political
   *  Stranglehold) — `oncePerTurnByName` with no reset, so it is a QUERY
   *  over the event log rather than a latch anywhere: a `CardPlayed` with
   *  this name, ever, bars it. Nothing to clear at a phase boundary and
   *  nothing to forget to serialize.
   *  docs/table-pool-swings-design.md §4 */
  oncePerGameByName?: boolean;
  /**
   * "IN THIS REFERENDUM, …" — what a political action's own referendum does to
   * who votes and how much, applied as the referendum opens. One declaration
   * and ONE helper (`applyReferendumRiders`), which the Justicars' bespoke
   * `titleGrant` also calls, so a clan bonus cannot be spelled two ways.
   * docs/in-this-referendum-design.md §2
   */
  referendumRiders?: {
    /** "Each ready \<clan\> gets +1 vote" — one extra castable vote per
     *  matching ready vampire, credited to its controller (the Justicar
     *  mechanism, p. 28). */
    voteBonusClan?: string;
    /** "Each ready CARDINAL gets one additional vote" (Investiture) — the
     *  same grant, keyed on a title. */
    voteBonusTitle?: VampireTitle;
    /** "Each NON-PRISCUS titled vampire gets -1 vote" (Eat the Rich) — its
     *  vote count changes by this much, clamped at zero. */
    titledVoteDelta?: number;
    /** "Each priscus gets -1 BALLOT" (Eat the Rich) — in the prisci
     *  sub-referendum, clamped at zero. docs/ballots-design.md §2 */
    priscusBallotDelta?: number;
    /** "Any votes or ballots any magaji cast in favor of this referendum are
     *  ignored" (Overseer): cast, so whatever pays for casting still pays,
     *  but the tally skips them. docs/laibon-design.md §5 question 8 */
    ignoresVotesForBy?: VampireTitle;
    /** "…and burning the Edge is worth N additional vote(s)". */
    edgeVoteBonus?: number;
    /** "\<Sect\> vampires cannot cast votes or ballots during this
     *  referendum" (Investiture). */
    voteBanSect?: Sect;
  };
  /** "Only usable if your prey controls the Edge OR THE EDGE IS
   *  UNCONTROLLED" (Instability) — a gate on where the token sits, read
   *  at play time. docs/the-edge-design.md §4 */
  requiresEdge?: "preyOrUncontrolled" | "self";
  /** `"afterResolve"` is "do not replace this card until AFTER you discard
   *  your hand" (Deal with the Devil) — the replacement waits for the card's
   *  own resolution, and means "bring the hand back to size".
   *  docs/hand-churn-design.md §2 */
  delayedReplace?:
    | "unlock"
    /** "Do not replace until after the CURRENT turn" (Sonar) — a reaction is
     *  played on somebody else's turn, so it waits on THAT turn ending, not on
     *  its own player's discard phase, which is a whole round later.
     *  docs/conditional-reactions-design.md §3 */
    | "turn"
    | "afterAction"
    | "afterCombat"
    | "discard"
    /** "Do not replace until your influence phase" (Lupine Assault). */
    | "influence"
    | "whileInPlay"
    | "afterResolve";
  /** "Do not replace until a vampire commits diablerie" / "…moves from
   *  torpor to the ready region" / "…until your prey is ousted" — the
   *  CONDITION form of the clause above, which waits on an event rather
   *  than a phase. docs/gehenna-taxes-design.md §1 */
  delayedReplaceUntil?: DelayedDrawCondition;
  /** "If the action to equip with the Baseball Bat / recruit Repo Man is
   *  successful, unlock the acting minion at the end of the turn" —
   *  `discardPhase` for Powder of Rigidity's "during the next discard
   *  phase". docs/equip-unlocks-design.md §2 */
  successUnlocksActor?: "endOfTurn" | "discardPhase";
  /** "+1 stealth HUNT action" (Psychophagia) — the action card announces a
   *  hunt, and its blood is the hunt's, paid through `payHunt`.
   *  docs/hunt-success-design.md §1 */
  huntAction?: true;
  /** "Not usable by a vampire with more than 0 intercept" (Legwork) — a
   *  gate on the REACTING minion, which is why it cannot be a
   *  `UsabilityRule`: those are asked once per card play, and this has to
   *  be asked once per candidate minion.
   *  docs/buying-a-block-design.md §1 */
  onlyIfNoIntercept?: boolean;
  /** "A vampire may play only one \<this card\> each turn" (Fillip) — per
   *  VAMPIRE, read off `playedSinceUnlock`, which the unlock phase clears.
   *  Distinct from `oncePerTurnAtSuperior`, which is per SEAT.
   *  docs/lock-as-currency-design.md §3 */
  oncePerTurnPerVampire?: boolean;
  /** "A vampire cannot play both \<this\> and \<that\> during the same
   *  action" (Pack Tactics / Elder Intervention). Per VAMPIRE, per
   *  action — so it reads the action frame's `played` list, and BOTH
   *  cards have to name the other or the bar only works one way.
   *  docs/buying-a-block-design.md §2 */
  notWithThisAction?: string[];
  /** "Requires N or more OTHER Gehenna events in play" — a play-time gate
   *  only: *"the 'other Gehenna cards in play' requirement is only checked
   *  when playing the card"* [PIB 20121031], so the card stays in play and
   *  keeps working once the others are gone.
   *  docs/gehenna-events-design.md §1 */
  requiresOtherGehennaEvents?: number;
  /** "…other Gehenna cards CONTROLLED BY OTHER METHUSELAHS in play"
   *  (Becoming of Ennoia) — the same play-time gate, counting only the
   *  play areas that are not yours. docs/gehenna-unlock-design.md §2 */
  gehennaGateOthersOnly?: boolean;
  /** "During each Methuselah's PHASE, that Methuselah …" — the recurring
   *  event trigger. One card in one play area that fires in EVERY seat's
   *  phase, for that seat. docs/gehenna-events-design.md §2 */
  eachMethuselah?: {
    when: "unlock" | "discard" | "afterMinionPhase";
    effect:
      | {
          /** "…burns 1 pool for each vampire in torpor they control"
           *  (Dragonbound). */
          kind: "burnPoolPerTorpidVampire";
          amount: number;
        }
      | {
          /** "…each ready vampire they control with capacity less than the
           *  number of Gehenna events in play who did not hunt during that
           *  minion phase burns 1 blood" (Thirst). */
          kind: "burnBloodUnlessHunted";
          amount: number;
        }
      | {
          /** "…can choose a location controlled by their prey; it is burned
           *  unless its controller burns N pool" (Conquest of Humanity). */
          kind: "burnPreyLocation";
          ransom: number;
        }
      | {
          /** "…chooses a ready vampire, who takes N unpreventable
           *  damage." `whose` says which ready region is read — the
           *  phase's own Methuselah (Becoming of Ennoia) or their prey
           *  (The New Inquisition) — and `optional` is the difference
           *  between "can choose" and "chooses".
           *  docs/gehenna-unlock-design.md §3 */
          kind: "damageReadyVampire";
          whose: "self" | "prey";
          amount: number;
          optional?: boolean;
        }
      | {
          /** "…if that Methuselah controls N or more vampires of the same
           *  clan, they burn one of those vampires. If that vampire's
           *  capacity is M or more, that Methuselah ignores this effect
           *  until the end of the game" (Recalled to the Founder).
           *  docs/gehenna-unlock-design.md §4 */
          kind: "burnSameClanVampire";
          sameClan: number;
          exemptFromCapacity: number;
        };
  };
  modes: CardMode[];
}
