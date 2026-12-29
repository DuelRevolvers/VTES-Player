/**
 * Card handlers — how cards plug into windows (design §6). The engine
 * never special-cases a card: it asks every registered handler for legal
 * options at the current window, and runs the handler's resolve() when
 * the card's as-played window closes uncanceled.
 */

import type { WindowId, LegalOption, PlayEffect } from "./options.ts";
import type { PricedCard } from "./derived.ts";
import type { Refusal } from "./refusals.ts";
import type {
  ActionFrame,
  ActionId,
  ActionKind,
  AfterCombatRider,
  AimRider,
  AlternateStrike,
  AmmoLoad,
  BlockAttemptFrame,
  CardInstance,
  CardInstanceId,
  CardPlayFrame,
  ChoiceFrame,
  CombatFrame,
  CombatRoundDamageRider,
  DisciplineLevel,
  GameEvent,
  GameState,
  MergedLevel,
  MinionId,
  MinionState,
  PermanentAura,
  VampireTitle,
  PermanentCostSource,
  PermanentCounterSink,
  PermanentInPlay,
  PermanentStatics,
  PlayCostCardType,
  DelayedDrawCondition,
  PlayCostMod,
  ReferendumAfterEffect,
  ReferendumFrame,
  RushTargetFilter,
  SecretFrame,
  Sect,
  SeatId,
  StrikeKind,
  GrantedStrike,
  OwnStrike,
  Strike,
  VoteGrants,
} from "./state.ts";

/** Whose granted votes these are: a vampire's (cast with its group), or a
 *  Methuselah's from one card (a source of its own). docs/vampire-votes-design.md §4.1 */
export type VoteGrantTo = { minion: MinionId } | { seat: SeatId; card: CardInstanceId; name: string };

/** What a handler may see when enumerating options. Pure — no mutation. */
export interface PlayContext {
  state: GameState;
  seat: SeatId;
  window: WindowId;
  /** Whose game turn it is. `turn.unlock` is offered to other seats too
   *  ("during ANY Methuselah's unlock phase", Homunculus), so a card that
   *  says "during YOUR unlock phase" must compare this to its controller,
   *  not just `seat`. */
  turnSeat: SeatId;
  /** Innermost action frame, if an action is underway. */
  action: ActionFrame | null;
  /** The unresolved block attempt (action state B), if any — while it
   *  exists the target cannot be changed and the stealth/intercept
   *  "only when needed" rules apply (§3.3). */
  blockAttempt: BlockAttemptFrame | null;
  /** Convenience: blockAttempt !== null. */
  inBlockAttempt: boolean;
  /** The current combat, if any — combat cards check their combatant and
   *  the current step through this. */
  combat: CombatFrame | null;
  /** The card currently in its as-played window, if that is where we are —
   *  cancel-as-played effects target this. */
  pendingCard: CardPlayFrame | null;
  /** The referendum underway, if the current window is a referendum step
   *  (polling-step vote cards read the caller/calling minion here). */
  referendum: ReferendumFrame | null;
  /** Every registered handler, for a card that must reason about a
   *  DIFFERENT card — "equip this vampire with a melee weapon from your
   *  hand" has to know each hand card's type, tags, modes and cost, and
   *  the hand holds only `{ id, name }`. Denormalization answers what a
   *  card knows about itself; this is the one question it cannot.
   *  docs/play-from-hand-design.md §7 */
  registry: HandlerRegistry;
  /** How much aggravated damage the declared strike of the `from` side
   *  attempts to inflict on the other combatant; 0 when none (Rötschreck).
   *  Asked through the engine's one strike-damage computation, so a card's
   *  gate and the resolution cannot disagree. Present while a combat is
   *  underway. docs/commons-design.md §4.1 */
  aggravatedStrikeDamage?: (from: "acting" | "opposing") => number;
  /** Why a gate dropped a minion, mode or target of THIS hand card. Set by
   *  the engine only while it builds a decision for the card's own seat;
   *  absent everywhere else, so a gate calls it and then drops exactly as
   *  it did before. docs/meialua-ideas-design.md §4.6.1 */
  refuse?: (r: Refusal) => void;
  /** Set when another card's action would call this card's referendum
   *  (Charming Lobby): the minion that performs it. A political action card's
   *  `options` and a `referendumOptions` then answer for that minion alone,
   *  and leave out every gate that belongs to an ACTION (the window, unlocked,
   *  one political action a turn, not the same action again), which the other
   *  card asks for itself. What the card or effect asks of its caller stays:
   *  "requirements and cost … apply" [ANK 20220704]. */
  callingFor?: MinionId;
  /** The referendums that `minion` could call through the card being played,
   *  from the hand and from effects in play. The engine answers, because only
   *  it holds the limits on a play ("cannot be played again this turn").
   *  Present in `turn.minion`. */
  referendumsFor?: (minion: MinionId) => ReferendumCall[];
}

/** One referendum that an action could call through another card. */
export interface ReferendumCall {
  /** The value of the play's `CALLS` parameter. */
  calls: string;
  /** The card that the referendum belongs to. */
  name: string;
  /** The Methuselah who controls the effect in play, if it's one. */
  inPlayOf?: SeatId;
  /** The ways to call it now: a card's versions, or the choices of X that its
   *  caller can pay for. At least one. */
  plays: LegalOption[];
  /** What the cheapest of them costs, on top of the calling card's own. */
  cost: { blood: number; pool: number };
}

/** What a handler may do when resolving. emit() is the only mutation
 *  channel — the engine applies each event to entities and frames. */
export interface EngineOps {
  readonly state: GameState;
  /** Every registered handler — for a card that must reason about a
   *  DIFFERENT card while RESOLVING (the enumeration-time counterpart is
   *  `PlayContext.registry`). A search reads the type and cost of cards
   *  it finds in the library. docs/library-search-design.md §4 */
  readonly registry: HandlerRegistry;
  /** Innermost action frame, if any. */
  action(): ActionFrame | null;
  emit(ev: GameEvent): void;
  /** Action cards call this from resolve(): lock the minion, announce the
   *  action, push the ActionFrame. The engine owns the mechanics; the
   *  handler owns the card-specific parameters. */
  announceCardAction(play: CardPlayFrame, params: CardActionParams): void;
  // Combat-card operations (all called from resolve(); the engine owns
  // the frame mechanics):
  /** Set the playing minion's strike for this round. */
  chooseCardStrike(play: CardPlayFrame, strike: CardStrikeParams): void;
  /** Toggle range; the opponent gets the next maneuver opportunity. */
  applyManeuver(play: CardPlayFrame): void;
  /** "To use a maneuver from a strike card, the minion plays the strike card
   *  during this step" (p. 29), for a card whose strike is chosen after it
   *  has resolved, at Done in a hand window. Call it right after
   *  `chooseCardStrike`. The engine does it itself for any other strike card.
   *  docs/hand-play-built-cards-design.md §4, "As built (step 5)" */
  maneuverWithChosenStrike(play: CardPlayFrame): void;
  /** Use a press: continue combat, or cancel a standing press to
   *  continue (playing a press card IS the press). */
  applyPressCard(play: CardPlayFrame, toContinue: boolean): void;
  /** Register "this minion burns N before action resolution unless they
   *  block" (Forced Awakening). */
  registerNotBlockPenalty(play: CardPlayFrame, amount: number): void;
  /** The seat-charged variant: "if that minion does not block, burn N
   *  POOL after action resolution" (WMRH Talk Radio).
   *  docs/action-time-locations-design.md §3 */
  registerNotBlockPoolPenalty(minion: MinionId, amount: number, seat: SeatId): void;
  /** "After action resolution, if that action was successful, unlock the
   *  acting minion" (Warsaw Station). */
  registerUnlockOnSuccess(minion: MinionId): void;
  /** Announce an action granted by a card in play (rush design §2.5,
   *  generalized in docs/granted-actions-design.md §4.1): the engine locks
   *  the minion, records the per-minion per-copy use (p. 20), applies the
   *  action's inherent stealth, and pushes the ActionFrame. Directedness
   *  derives from the target minion's controller; an action with no target
   *  minion is undirected (p. 25). */
  announceEntryAction(
    entry: PermanentInPlay,
    minion: MinionId,
    args: {
      /** The sort a granted action prints ("an equip action", Filchware's
       *  Pawn Shop), read by `actionCardTypes`. */
      cardTypes?: PlayCostCardType[];
      /** Omit for a rush (combat is the effect); set for anything else,
       *  dispatched back to the card's `resolveGrantedAction` on success. */
      effect?: { key: string; params?: Record<string, string> };
      /** "This vampire can BLEED as a Ⓓ action" (Codex of the Edenic
       *  Groundskeepers). Defaults to `cardEffect`, which every granted
       *  action was before; a granted bleed follows all bleed rules
       *  (p. 23). docs/granted-bleed-design.md */
      actionKind?: ActionKind;
      targetMinion?: MinionId | null;
      /** Several minions at once ("each of your prey's Sabbat vampires",
       *  Jaroslav), as an action card's `targetMinions`. */
      targetMinions?: MinionId[];
      /** A card in play this action targets ("burn this card as a Ⓓ
       *  action") — directed at that card's controller. */
      targetPermanent?: CardInstanceId | null;
      /** The action's own stealth bonus ("as a +1 stealth action"). */
      stealth?: number;
      /** "…as a Ⓓ action that costs 2 pool / 1 blood" — paid at
       *  resolution, only on success (p. 27). `edge`: the acting
       *  Methuselah's Edge (Hrothulf). */
      cost?: { pool?: number; blood?: number; edge?: true };
      riders?: { maneuver?: number; press?: number; strength?: number };
      /** "…as a +1 stealth POLITICAL action" (Anarch Revolt, War of Ages):
       *  one per vampire per turn (p. 24), and undirected — such a grant
       *  passes no `targetPermanent` even though it aims at a card in
       *  play. docs/pool-drain-design.md §6 */
      political?: boolean;
      /** The card whose referendum a successful political action calls. */
      referendumSource?: {
        cardName: string;
        cardInstanceId: CardInstanceId;
        fromCardInPlay?: boolean;
      };
      /** The clans the grant's sentence lists as who may act: the action
       *  counts as requiring them [LSJ 20080604]. Spec grants derive it
       *  with `grantRequirement`; bespoke grants pass it by hand.
       *  docs/granted-action-requirements-design.md §3 */
      requires?: { clans: string[] };
      /** A granted rush's printed target terms, so resolution asks
       *  `rushTargetOk` again (the [LSJ 20070411] fizzle).
       *  docs/first-blood-nosferatu-design.md §4 */
      rushTargetFilter?: RushTargetFilter;
      /** A Ⓓ action aimed at a Methuselah rather than at a minion or a
       *  card: a hand vampire's printed action (docs/hand-play-design.md
       *  §9.5 step 5). Directed at that seat when it is another's. */
      targetSeat?: SeatId | null;
      /** "Gengis cannot block that action": minions that can't block this
       *  one action. docs/anarchs-design.md §8.8 */
      cannotBlock?: MinionId[];
    },
  ): void;
  /** Ability-based prevention (War Ghoul's "prevent 1 each round"):
   *  prevents on the current pending damage and marks the card's
   *  per-round use in the combat frame. */
  preventDamageAbility(
    minion: MinionId,
    cardId: CardInstanceId,
    amount: number,
    /** How often: once each round (the default), each combat, or, for
     *  Bundi's "1 damage from each melee weapon strike", each strike. */
    scope?: "round" | "combat" | "strike",
  ): void;
  /** "Gets a strength of N this combat" (frame-scoped). */
  setCombatStrength(play: CardPlayFrame, value: number): void;
  /** "Gets +N strength this combat" — additive, whole-combat. */
  addCombatStrength(play: CardPlayFrame, amount: number): void;
  /** "Damage from this vampire's hand strikes is aggravated this round"
   *  (Claws of the Dead, Wolf Claws). */
  setHandStrikesAggravated(play: CardPlayFrame): void;
  /** The same, keyed on the MINION — an ability of a card in play has no
   *  CardPlayFrame (Crossbreaker). */
  setHandStrikesAggravatedFor(minion: MinionId | null): void;
  /** "Reaction cards cost +1 blood or life" (Consign to Oblivion) — a
   *  play-cost modifier for the rest of this action.
   *  docs/play-cost-design.md §2 */
  /** "This vampire can strike: burn equipment" (Heroic Might) — a strike
   *  that destroys instead of damaging; the victim's equipment card was
   *  chosen at strike time. docs/action-attachments-design.md §4 */
  chooseBurnEquipmentStrike(
    minion: MinionId,
    name: string,
    equipment: CardInstanceId,
    opts?: { firstStrike?: boolean },
  ): void;
  addPlayCostMod(mod: PlayCostMod): void;
  /** A play-cost modifier held by a METHUSELAH rather than by a frame or
   *  a card in play — the granting card burned itself to give it
   *  (Szlachta Assistant). docs/retainer-wave-design.md §4 */
  addSeatPlayCostMod(seat: SeatId, mod: PlayCostMod): void;
  /** "This combat, combat cards cost the OPPOSING vampire +1 blood"
   *  (Terror Frenzy superior). */
  addCombatCostModOnOpponent(play: CardPlayFrame, mod: PlayCostMod): void;
  /** "Those cards are not replaced until the end of the action"
   *  (Consign to Oblivion superior). */
  delayReplaceFor(types: PlayCostCardType[]): void;
  /** "The chosen minion cannot play reaction cards this action"
   *  (Unleashing the Bestial Soul). */
  barReactionsFrom(minion: MinionId): void;
  /** "The opposing vampire's strikes with weapons inflict no damage this
   *  round" (Blood Fury, Blood Rage, Soul Burn) — set on the side
   *  opposite the player. docs/discipline-filtered-design.md §4 */
  nullifyOpposingWeaponDamage(play: CardPlayFrame): void;
  /** "After combat ends, <do X>" — queue a rider on the current combat.
   *  docs/after-combat-ends-design.md §2 */
  addAfterCombatRider(rider: AfterCombatRider): void;
  /** "Put this card on this vampire / on the opposing vampire" from a
   *  combat card that is not a strike (Wall of Filth, Disarm). Returns
   *  the bearer, or null when there is none left to attach to — a
   *  combatant can be burned before End of Round runs (p. 32).
   *  docs/combat-attachments-design.md §2 */
  attachInCombat(
    play: CardPlayFrame,
    to: "self" | "opposing" | "anyInCombat" | "gunOnSelf",
    statics: PermanentStatics,
    tags: string[],
    extra?: { counters?: number; bearerId?: MinionId },
  ): MinionId | null;
  /** "Put this card in play and move up to N blood from the opposing
   *  vampire to this card" (Morbidity) — the store is the entry's
   *  counters. docs/combat-attachments-design.md §6 */
  storeCombatBlood(play: CardPlayFrame, amount: number): void;
  /** "Put this card in play. Move N blood or life from the opposing minion to
   *  this card … each round this combat during normal strike resolution",
   *  and half of it to the player's vampire after combat (Darkness Within).
   *  docs/lasombra-design.md §8.7 */
  startBloodDrain(play: CardPlayFrame, amount: number): void;
  /** The acting minion's controller's answer: this drain before or after the
   *  strikes that steal blood [LSJ 20020301]. */
  orderBloodDrain(cardId: CardInstanceId, order: "before" | "after"): void;
  /** The striker's answer: which master: Discipline card this strike card
   *  takes (Absorb the Mind). */
  chooseStolenMaster(strikeCard: CardInstanceId, master: CardInstanceId): void;
  /** "…and send them to torpor" (Disarm) — a vampire sent to torpor
   *  outside the damage pipeline; an ally is burned instead, as
   *  `strikeIncapacitate` already reads it (p. 22). */
  sendToTorpor(minion: MinionId): void;
  /** "…they become Anarch": THE way a minion's sect changes, whatever says
   *  so (Go Anarch, Galaric's Legacy, the Become Anarch action, Trophy:
   *  Chosen). Nothing happens to a minion already of that sect, or gone.
   *  What follows from it is the engine's: a title that doesn't fit goes
   *  dormant (`effectiveTitle`), and a card that says "if this vampire
   *  changes sects, burn this card" burns.
   *  docs/anarchs-design.md §8.2 */
  changeSect(minion: MinionId, sect: Sect): void;
  /** "…to prevent that vampire from going to torpor" (Minor Boon): clears
   *  `torporPending` and fires `onTorporPrevented`. */
  preventTorpor(minion: MinionId): void;
  /** "Prevent all damage from the opposing minion's strikes this round"
   *  (Rolling with the Punches superior). */
  preventAllFromOpponentThisRound(play: CardPlayFrame): void;
  /** "All damaging strikes that require <discipline> made by this vampire
   *  inflict +N damage" for the combat (Increased Strength). */
  addDisciplineStrikeBonus(play: CardPlayFrame, discipline: string, amount: number): void;
  /** "Each round of this combat, may burn N blood to prevent all damage
   *  from the opposing minion's initial strike" (Superior Mettle). */
  grantInitialStrikeBuy(play: CardPlayFrame, cost: number): void;
  /** "This combat, the opposing minion cannot maneuver to close range /
   *  press to continue / use equipment" (Terror Frenzy). A direction bars
   *  only that direction (Drawing Out the Beast). */
  restrictCombatOpponent(
    play: CardPlayFrame,
    r: {
      maneuver: boolean | "toClose" | "toLong";
      press: boolean | "toContinue" | "toEnd";
      equipment: boolean;
      strikeCards?: boolean;
    },
  ): void;
  /** "Put this card in play with 3 counters … burn this card at the end
   *  of combat" (Trap). docs/commons-design.md §2 */
  putTrapInPlay(play: CardPlayFrame): void;
  /** Combat-long strength from a FRENZY card, with provenance for
   *  Tranquility Shield (Drawing Out the Beast). */
  addFrenzyStrengthTo(minion: MinionId, amount: number): void;
  /** "…with an optional press only usable to continue combat" on a
   *  strike, this round only (Mighty Grapple superior). */
  grantRoundContinueOnlyPress(play: CardPlayFrame): void;
  /** Grant N additional strikes this round (Blur etc.); a "(limited)"
   *  source consumes the one-per-round allowance (p. 32). */
  grantAdditionalStrike(play: CardPlayFrame, count: number, limited: boolean): void;
  /** "1 additional ranged strike: BURN WEAPON" (Voracious Vermin
   *  superior) — grants the SPECIFIED strike that the extra sub-round
   *  will offer, alongside the extra strike itself.
   *  docs/cheap-tail-design.md §4 */
  grantBurnEquipmentStrike(play: CardPlayFrame): void;
  /** "1 additional strike: DODGE" (Wind Dance superior) — the additional
   *  sub-round's strike is forced to this kind, not merely offered.
   *  docs/ledger-closeout.md §3 */
  forceAdditionalStrike(play: CardPlayFrame, kind: StrikeKind): void;
  /** A specified strike granted to a combatant by a card IN PLAY — "once
   *  each combat, this Ravnos can strike: dodge" (Treasured Samadji).
   *  Spent when taken. docs/weapon-riders-design.md §1 */
  grantStrikeToMinion(minion: MinionId, grant: GrantedStrike): void;
  /** "Strike: dodge", chosen outright by a card in play that gives more with
   *  it (Juggler). docs/red-list-design.md §8 */
  chooseDodge(minion: MinionId, name: string): void;
  /** "Gains blood equal to the amount of blood LOST by the opposing
   *  vampire to damage this round" (Taste of Vitae).
   *  docs/last-combat-design.md §2 */
  gainOpposingBloodLost(play: CardPlayFrame): void;
  /** "…and their initial strike that round must be with this weapon"
   *  (Sniper Rifle) — the .44 ruling's commitment, set from a card in
   *  play rather than by a maneuver. docs/weapon-riders-design.md §3 */
  commitStrikeTo(minion: MinionId, cardId: CardInstanceId, additional?: boolean): void;
  /** "Set the range for the round" (High Ground, Sniper Rifle, Omael Kuman,
   *  the hand `range` tool): the range and the round's mark, which skips
   *  Determine Range [RTR 19970630] [ANK 20180720]. False, and nothing
   *  changes, when another effect already set it [PIB 20120214]. */
  setCombatRange(range: "close" | "long"): boolean;
  /** "1 optional press, only usable to CONTINUE combat, each combat"
   *  (Righteous Blade) — a restricted credit, spent before a general one.
   *  docs/weapon-riders-design.md §4 */
  grantContinueOnlyPress(minion: MinionId, count: number): void;
  /** "Only usable if combat would end. Instead, start a new round"
   *  (Hunting the Quarry, Telepathic Tracking). Also undoes an early end.
   *  docs/round-end-design.md §1 */
  startNewRound(): void;
  /** A mode "only usable if combat is about to end" resolved (Hunting the
   *  Quarry basic), so no "would end" card can start a new round after it
   *  [ANK 20191219]. docs/hand-play-design.md §14.17.17 */
  markAboutToEndPlayed(): void;
  /** "Queue a combat with the opposing minion" when combat is about to
   *  end (Psyche! superior), or "begin another combat" after it (Akram).
   *  docs/keepers-of-tradition-design.md §1 */
  queueRematch(): void;
  /** "For the remainder of the combat, each time you replace a card, draw
   *  an additional card and discard" (Infernal Pursuit superior), for the
   *  card's player. docs/brujah-camarilla-design.md §14.4 */
  grantReplaceExtra(play: CardPlayFrame): void;
  /** "Cancel this acting vampire's strike and choose a new one" (Primal
   *  Instincts superior). docs/tzimisce-design.md §8.10 */
  cancelOwnStrike(play: CardPlayFrame): void;
  /** "During each strike resolution this round, the opposing minion takes
   *  environmental damage equal to the amount of damage they successfully
   *  inflict on this vampire" (Blood of Acid). docs/tzimisce-design.md §8.10 */
  returnStrikeDamage(play: CardPlayFrame, aggravated: boolean): void;
  /** "Strikes that are not hand strikes cannot be used this round (by
   *  either combatant)" (Immortal Grapple). */
  restrictToHandStrikes(): void;
  /** "If another round of combat occurs, that round is at close range
   *  (skip the determine range step)" (Immortal Grapple superior). */
  skipNextRangeStep(): void;
  /** "If any damage from this strike is successfully inflicted, they take
   *  +N damage from this strike, and they cannot press this round"
   *  (Target Vitals). docs/round-end-design.md §3 */
  /** Play an aim card: `strikeDamage` applies to the strike now, the
   *  rider waits for the strike to actually inflict damage. */
  addAimRider(play: CardPlayFrame, rider: Omit<AimRider, "seat">, strikeDamage?: number): void;
  /** "Once each combat" for an ability that is not a prevention — the
   *  same latch `preventDamageAbility` writes with `scope: "combat"`. */
  markUsedThisCombat(cardId: CardInstanceId): void;
  /** "Once each round" — the sibling latch, emptied at the start of every
   *  round by the engine. */
  markUsedThisRound(cardId: CardInstanceId): void;
  /** The minion-addressed form of `grantAdditionalStrike`, for a card in
   *  play (which has no `CardPlayFrame`). */
  grantAdditionalStrikeTo(minion: MinionId, count: number, limited: boolean): void;
  /** "This vampire cannot use any additional strikes this round"
   *  (Stutter-Step superior). docs/brujah-camarilla-design.md §14.3 */
  barOwnAdditionalStrikes(play: CardPlayFrame): void;
  /** "Ammo. … for the remainder of this combat" — load one ammo card into
   *  one gun, by the gun's card id (docs/ammo-design.md §4). */
  loadAmmo(gun: CardInstanceId, load: AmmoLoad): void;
  /** A one-shot play-cost modifier on the COMBAT frame rather than the
   *  action's (Focus the Blood). docs/before-range-attachments-design.md §3 */
  addCombatPlayCostMod(mod: PlayCostMod): void;
  /** Move a card stored on a card in play to its owner's ash heap — a
   *  magazine's round, once fired. */
  burnStoredCard(holder: CardInstanceId, cardId: CardInstanceId): void;
  /** Move a card stored on a card in play to the top or bottom of its
   *  owner's library (Maabara). docs/ash-heap-resource-design.md §3 */
  storedToLibrary(holder: CardInstanceId, cardId: CardInstanceId, to: "top" | "bottom"): void;
  /** Move a card straight from a seat's ash heap to its library
   *  (Waste Management Operation). docs/ash-heap-resource-design.md §3 */
  ashToLibrary(seat: SeatId, cardId: CardInstanceId, to: "top" | "bottom"): void;
  /** "Gains 1 optional press this combat" — a combat-persistent credit. */
  grantCombatPress(play: CardPlayFrame): void;
  /** The same per-combat press credit, from a card in play (Mob
   *  Connections) rather than a card being played. */
  grantCombatPressTo(side: "acting" | "opposing"): void;
  /** The mid-combat grants a card IN PLAY hands its bearer (Monstrous
   *  Form superior). Keyed on the minion, because an in-play ability has
   *  no `CardPlayFrame`. docs/combat-attachments-design.md §7 */
  addRoundStrengthTo(minion: MinionId, amount: number): void;
  /** "+N strength THAT COMBAT" (Kasim Bayar) — combat-long, unlike
   *  `addRoundStrengthTo`. docs/crypt-wave-4.md §1 */
  addCombatStrengthTo(minion: MinionId | null, amount: number): void;
  /** "…the opposing minion cannot use cards requiring \<disciplines\>
   *  until the end of combat" (Powder of Rigidity).
   *  docs/equip-unlocks-design.md §4 */
  banDisciplineCardsThisCombat(minion: MinionId, disciplines: string[]): void;
  /** "You get +N discard phase actions" (Sreelekha). */
  addDiscardPhaseActions(n: number): void;
  /** "+1 master phase action" — `now` adds to the running master phase if
   *  it is `seat`'s turn (a master cancelled during it, Wash; Not to Be from
   *  `onMasterPhase`); `next` books it for that seat's next master phase.
   *  docs/out-of-turn-cancels-design.md §6 */
  gainMasterActions(seat: SeatId, n: number, when: "now" | "next"): void;
  /** "Look at and reorder the top N cards of your library" (Eulogio) —
   *  move one card to a position within the library. */
  moveLibraryCardTo(seatId: SeatId, cardId: CardInstanceId, position: number): void;
  /** "Move a library card from your ash heap to the BOTTOM of your
   *  library" (Mora). */
  ashHeapToLibraryBottom(seatId: SeatId, cardId: CardInstanceId): void;
  grantManeuverCreditTo(minion: MinionId): void;
  /** A maneuver for THIS ROUND only, unrestricted (Survivalist's lock). */
  grantRoundManeuverTo(minion: MinionId): void;
  grantCombatPressToMinion(minion: MinionId): void;
  /** "…with 1 optional maneuver" — a combat maneuver credit. */
  grantManeuverCredit(play: CardPlayFrame): void;
  /** "This round, this vampire gets +N strength" (Obedient Flesh) — reset
   *  each round, unlike addCombatStrength. */
  addRoundStrength(play: CardPlayFrame, amount: number): void;
  /** "…and can prevent N damage" — a credit spent in the damage-resolution
   *  step, not prevention applied now. */
  /** "…can prevent N damage later this round" — `disciplines` is what the
   *  granting mode required, so `noPreventBy` can filter the credit. */
  grantPreventCredit(play: CardPlayFrame, amount: number, disciplines?: string[]): void;
  /** "This vampire treats aggravated damage as normal damage for the
   *  remainder of this round" (Skin of Night). */
  /** "Unlock this vampire at the end of the turn" (Zephyr basic). */
  oweUnlockAtEndOfTurn(minion: MinionId): void;
  /** "Remove the top card of that Methuselah's crypt from the game"
   *  (Innocent Bystander). */
  removeTopOfCryptFromGame(seat: SeatId): void;
  /** "This vampire's strikes may not be dodged this round" (Sanguinary Wind). */
  setStrikesUndodgeableRound(play: CardPlayFrame): void;
  /** "Instead, the opposing minion chooses his or her strike first." */
  swapStrikeOrder(): void;
  /** "…if another round of combat starts, you get +N hand size." */
  oweHandSizeNextRound(seat: SeatId, amount: number): void;
  treatAggravatedAsNormal(play: CardPlayFrame): void;
  /** The same at ONE STRIKE's scope, marked on the damage items
   *  (Adaptability basic). docs/aggravated-damage-design.md §3 */
  treatOpposingStrikeAggravatedAsNormal(play: CardPlayFrame): void;
  /** "Prevent all AGGRAVATED damage from the opposing minion's strike"
   *  (Adaptability superior) — normal damage from it still lands. */
  preventAllAggravatedFrom(play: CardPlayFrame): void;
  /** "…for the remainder of this COMBAT, this vampire's hand damage is
   *  aggravated" (Bone Spur superior). §2 */
  setHandStrikesAggravatedForCombat(play: CardPlayFrame): void;
  /** "This combat, this vampire can prevent N damage EACH ROUND" (Bear's
   *  Skin superior, Tranquility Shield) — a rate that refreshes, unlike
   *  the credit above. docs/round-recurring-combat-design.md §2 */
  grantPreventEachRound(play: CardPlayFrame, amount: number): void;
  /** "This combat, <X> takes N damage each round" (Carrion Crows, Weather
   *  Control) — installed and fired once immediately. §3 */
  addRoundDamage(
    play: CardPlayFrame,
    r: Omit<CombatRoundDamageRider, "from" | "startRound">,
  ): void;
  /** "…if a damage is inflicted on this vampire in a round, any
   *  additional damage that round is automatically prevented" (Flesh of
   *  Marble). §5 */
  setAutoPreventAfterFirst(play: CardPlayFrame, aggravated: boolean): void;
  /** "Frenzy cards cannot be used on this vampire this combat; cancel the
   *  effects of those already used on them" (Tranquility Shield). §6 */
  shieldFromFrenzy(play: CardPlayFrame): void;
  /** Frenzy: this round, the vampire can't use equipment or press to end
   *  combat, and the round has a press to continue. */
  frenzyThisRound(minion: MinionId, seat: SeatId): void;
  /** "During the press step each round, draw one card" (Improvised
   *  Tactics), for the rest of the combat. */
  drawEachPressStep(play: CardPlayFrame): void;
  /** "Once each round, this vampire may burn N blood to get one maneuver"
   *  (Improvised Tactics), for the rest of the combat, or "once this round"
   *  (Quick Meld). */
  sellManeuver(play: CardPlayFrame, blood: number, lasts: "round" | "combat"): void;
  /** Prevent damage on the currently-resolving pending damage.
   *  `destroyMeleeWeapon`: "…and if any of the damage was from the opposing
   *  minion's melee weapon, that weapon is destroyed" (Armor of Vitality
   *  superior). docs/keepers-of-tradition-design.md §1 */
  preventDamage(play: CardPlayFrame, amount: number, opts?: { destroyMeleeWeapon?: boolean }): void;
  /** Grant a press credit spendable in this round's press step. */
  /** "You gain the Edge" (Esteem) / "the chosen Methuselah gets the Edge"
   *  (Regaining the Upper Hand). docs/the-edge-design.md §2 */
  takeEdge(seat: SeatId): void;
  /** "Burn the Edge to …" (Leverage) — a no-op if this seat does not hold
   *  it, which the option gate has already made impossible. */
  burnEdge(seat: SeatId): void;
  /** "You cannot gain the Edge this action; if you would get the Edge, it
   *  is burned instead" (Leverage). docs/the-edge-design.md §3 */
  suppressEdgeGainThisAction(): void;
  grantPress(play: CardPlayFrame): void;
  /** "If the opposing minion's strike successfully inflicts any damage on
   *  this minion this round, the opposing minion gets an optional press"
   *  (Backstep). docs/cancel-in-combat-design.md §4 */
  grantPressToStrikerIfDamaged(play: CardPlayFrame): void;
  /** Cancel the card whose as-played window we are in (p. 7). With
   *  refund, its already-paid cost is returned (Sudden Reversal).
   *  `frame` names that card's play when it is no longer the top frame,
   *  and `payer` is the Methuselah cancelling it when no card is
   *  resolving (a card played by hand cancels from its window, after its
   *  own play has resolved; docs/hand-play-design.md §9.4 gap 4). */
  cancelPendingCard(refundCost: boolean, frame?: CardPlayFrame, payer?: SeatId): void;
  /** "(Cost is still paid)" (Meditative Grove) when the pending card is an
   *  ACTION card, whose cost is otherwise deferred to resolution (p. 27)
   *  and never paid once it is cancelled (p. 16). Card text wins (p. 16).
   *  A no-op for any other card, which paid as it was played. */
  payPendingActionCost(): void;
  /** Grant bonus votes in the current referendum. `to` says WHOSE they
   *  are, and every caller must say: "this vampire gets +2 votes" is the
   *  vampire's, cast with its group (p. 28, p. 47), where "you get +3
   *  votes" is the Methuselah's, a source of its own keyed by the granting
   *  card. `direction` is what the granting CARD printed: "+3 votes against
   *  the referendum" (Protected District) cannot be cast for it. Omitted
   *  means "any". docs/vampire-votes-design.md §4.1 */
  grantVotes(to: VoteGrantTo, amount: number, direction?: keyof VoteGrants): void;
  /** "When a vampire votes in this referendum, lock him or her" (Disarming
   *  Presence); `exceptSeat`'s vampires are spared. */
  lockVampiresOnVote(exceptSeat?: SeatId): void;
  /** "Any <sect> vampire older than <target> can lock to cancel <target>'s
   *  votes and ballots" (Emissary). */
  offerVoteCancel(target: MinionId, sect: Sect, olderOnly: boolean): void;
  /** "If this vampire blocks, it gets N maneuvers/presses in the resulting
   *  combat" (Spirit's Touch). */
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
  ): void;
  /** "This vampire unlocks and attempts to block" (Sense the Savage Way) —
   *  unlock + queue a forced block with an optional intercept bonus and an
   *  optional "if it did not block" penalty (Dogged Pursuit). */
  unlockAndAttemptBlock(
    minion: MinionId,
    opts: {
      interceptBonus?: number;
      bloodCost?: number;
      noBlockPenalty?: { kind: "lock" } | { kind: "attach"; cardId: CardInstanceId; cardName: string };
    },
  ): void;
  /** "This vampire does not lock for the block" (Read the Winds) — promised
   *  for the action under way, for this blocker only. */
  waiveBlockLock(minion: MinionId): void;
  /** "Unlock this vampire" (Guard Dogs) — unlock so the controller can then
   *  block through the normal flow. */
  unlockReactingMinion(minion: MinionId): void;
  /** "During this action, this vampire can burn 1 blood for +1 intercept"
   *  (Eyes of the Wild) — a repeatable, action-scoped grant. With `once`, a
   *  single use: "once this action you may burn 1 pool to give that vampire
   *  +1 intercept" (Special Report), paid by `once.payer`, or "the chosen
   *  vampire can burn 1 blood" (The Rumor Mill), with no `payer`: that
   *  vampire's own blood, as its controller decides. */
  grantBurnForIntercept(
    minion: MinionId,
    once?: { payer?: SeatId; source: string },
  ): void;
  /** "Once during the current action, the chosen vampire may burn 1 blood
   *  to get +N bleed" (Pentex™ Loves You!): its controller decides. */
  grantBurnForBleed(minion: MinionId, amount: number, source: string): void;
  /** Pay out a successful HUNT action: `printed` blood (1 for the basic
   *  hunt, the card's number for a hunt action card) plus every "+N hunt",
   *  stolen from the target on a Ⓓ hunt, and — only if blood was gained —
   *  mark the hunt successful and fire what keys to that
   *  [LSJ 20050720-2]. docs/hunt-success-design.md §1 */
  payHunt(af: ActionFrame, printed: number): void;
  /** Mark a card-in-play's "once each action" ability as used (Under
   *  Siege) — action-scoped. */
  markInPlayAbilityUsed(cardId: CardInstanceId): void;
  /** "If this vampire blocks, put this card on the acting minion; you still
   *  control it" (Melange). With `stealthWhenBleeding`, attached to that
   *  minion itself, which gets that stealth when bleeding the reacting
   *  vampire's controller (Darksight). */
  attachToActorOnBlock(
    minion: MinionId,
    cardId: CardInstanceId,
    cardName: string,
    seat: SeatId,
    stealthWhenBleeding?: number,
  ): void;
  /** Add/remove generic counters on a card in play (counter cards). */
  addCounters(cardId: CardInstanceId, amount: number): void;
  removeCounters(cardId: CardInstanceId, amount: number): void;
  /** "Control can change through game effects" (p. 16 —
   *  docs/control-change-design.md): move a minion, or a card in play, to
   *  another Methuselah. Ownership is untouched. */
  changeMinionControl(minion: MinionId, to: SeatId): void;
  /** "Take control of them UNTIL THE END OF YOUR TURN" (Puppet Master
   *  superior) — `changeMinionControl` plus the return address, honoured
   *  in `endTurn`. docs/taking-actions-design.md §3 */
  /** `until` defaults to `"endOfTurn"`, which is what every borrow in the pool
   *  meant before "…until your next unlock phase" arrived (Malkavian Dementia).
   *  docs/borrowed-minions-design.md §2. `borrowerNextTurnEnd` is "until the
   *  end of your NEXT turn" (Ayelea, docs/tremere-antitribu-design.md §9.3). */
  borrowMinion(
    minion: MinionId,
    to: SeatId,
    until?: "endOfTurn" | "borrowerUnlock" | "borrowerNextTurnEnd",
  ): void;
  changePermanentControl(cardId: CardInstanceId, to: SeatId): void;
  /** "This card contests the chosen location as if it were the same card"
   *  (Political Seizure), for `card` as `seat` plays it.
   *  docs/lasombra-design.md §8.11 */
  contestLocation(card: CardInstance, seat: SeatId, locationId: CardInstanceId): void;
  /** The Methuselah controlling a card in play, or null if it has left. */
  controllerOfEntry(cardId: CardInstanceId): SeatId | null;
  /** Add/remove a seat's corruption counters on a minion. */
  addCorruption(minion: MinionId, seat: SeatId, amount: number): void;
  removeCorruption(minion: MinionId, seat: SeatId, amount: number): void;
  /** Named counters on a minion that belong to no Methuselah (hostage
   *  counters, nightmare counters). Removal clamps at 0. */
  addMinionCounters(minion: MinionId, kind: string, amount: number): void;
  /** The same on a card in play (vandal counters), apart from its own
   *  `counters`. docs/sabbat-clans-design.md §8 */
  addNamedCounters(cardId: CardInstanceId, kind: string, amount: number): void;
  /** "Stun a minion": lock them and put a stun counter on them. A minion
   *  with one or more stun counters does not unlock as normal at the
   *  beginning of their controller's unlock phase, and the counters they
   *  held at the beginning of that turn are burned during it.
   *  Owner ruling 2026-08-31 — docs/stun-design.md */
  stun(minion: MinionId): void;
  /** "Non-<sect> vampires cannot cast votes or ballots this referendum"
   *  (Closed Session, Private Audience; p. 28). */
  restrictReferendumVotes(sect: Sect): void;
  /** "Vampires who do not follow the Path of \<x\> get −1 vote" (Absolute
   *  Tyranny superior) — a per-vampire modifier on this referendum's vote
   *  counts, clamped at zero where votes are counted.
   *  docs/path-cards-design.md §4 */
  modifyAllReferendumVotes(amount: number, exceptPath?: string): void;
  /** "Burn 1 of your corruption counters from a blocking minion to have
   *  their block attempt fail" (Enchanting Gaze). */
  /** "That block attempt fails and the blocking minion cannot attempt to
   *  block this action again" (Elder Impersonation, Relentlessness). */
  /** `barSeat`: the bar lands on the blocker's controller (Crocodile's
   *  Tongue), not only on the blocker. */
  failBlockAttempt(barSeat?: boolean): void;
  /** "The blocking minion gets -N intercept", played by the acting
   *  minion against the current blocker. */
  modifyBlockerIntercept(delta: number, source: string): void;
  corruptFailBlock(seat: SeatId): void;
  /** "Once this action, this vampire may burn 1 blood to give an ally or
   *  younger vampire −1 intercept" (Into Thin Air). */
  grantInterceptPenaltyBurn(minion: MinionId, source: string): void;
  /** "If the bleed is successful, burn 2 of your corruption from a minion of
   *  the target to unlock" (Revelation of the Serpent). */
  registerCorruptionUnlock(minion: MinionId, seat: SeatId): void;
  /** "X cannot block this action" — allies/vampires/titled outright, or a
   *  chosen vampire by id (Seduction, Visions of Gehenna; p. 26). `only`
   *  narrows the allies to those without a sub-type, or the vampires to those
   *  up to a capacity (Predator's Mastery). */
  restrictBlocking(
    who: "allies" | "vampires" | "titled" | "chosen" | "all",
    chosen?: MinionId,
    only?: { exceptTag?: string; maxCapacity?: number },
  ): void;
  /** "Minions without [superior] Celerity cannot block this action"
   *  (Speed of Thought). */
  requireBlockDiscipline(discipline: string, level: DisciplineLevel): void;
  /** "No more action modifiers can be played on this action"
   *  (Approximation of Loyalty superior). */
  closeActionModifiers(): void;
  /** "Minions [without X] must burn 1 blood [or life] to attempt to block
   *  this action" (docs/block-tax-design.md). Cumulative. */
  imposeBlockCost(
    cost: { amount: number; payWith: "blood" | "bloodOrLife"; exemptDiscipline?: string },
    source: string,
  ): void;
  /** "Minions get -1 intercept" — action-wide, unlike modifyBlockerIntercept,
   *  which pushes down the minion currently attempting the block. */
  modifyAllIntercept(
    delta: number,
    source: string,
    appliesTo?: "vampire" | "ally",
    exemptDisciplines?: string[],
  ): void;
  /** "Allies and younger vampires get −1 intercept" (Perfect Paragon
   *  superior) — the same event with a two-clause filter; the English
   *  "and" is a UNION. docs/opposing-statics-design.md §1 */
  modifyFilteredIntercept(
    delta: number,
    source: string,
    filter: { kinds?: Array<"vampire" | "ally">; younger?: boolean; sects?: Sect[] },
  ): void;
  /** "If this vampire is blocked, they get X in the resulting combat"
   *  (Beast Meld, Invigorate) — the acting-minion mirror of
   *  grantBlockerCombatRider. */
  grantActorCombatRider(riders: {
    /** "…can strike: combat ends during the first round" (Shroud of
     *  Absence). */
    combatEndsStrike?: boolean;
    /** "…can choose to cancel the resulting combat" (Stone Travel): the
     *  card's name. */
    mayCancelCombat?: string;
    prevent?: number;
    strength?: number;
    maneuver?: number;
    /** "…an optional maneuver during the FIRST ROUND of the resulting
     *  combat" (Alacrity superior). */
    maneuverFirstRound?: number;
    /** "…1 optional maneuver or press during the resulting combat" (Mind
     *  Tricks superior) — one credit, either kind. */
    maneuverOrPress?: number;
    press?: number;
    handStrikesAggravated?: boolean;
    /** "All damage inflicted on vampires during the resulting combat is
     *  aggravated" (Dawn Operation) — symmetric, and combat-long. */
    combatAggravated?: boolean;
    /** "…and cannot use equipment during the resulting combat" (Form of
     *  the Bat) — the actor restricting itself. */
    noEquipment?: boolean;
  }): void;
  /** "If a vampire is currently attempting to block, they can cancel their
   *  block attempt" (Dawn Operation) — offers the blocking seat a way out
   *  in its own impulse. A no-op with no attempt underway. */
  offerBlockerCancel(): void;
  /** "Lock this vampire and the blocking minion, and queue a combat
   *  between them" (Hedonism) — neither is the acting minion, and the
   *  combat waits until this action is off the stack. */
  /** A combat between two minions, entered after the action pops —
   *  optionally carrying an after-combat rider.
   *  docs/crypt-and-uncontrolled-design.md §5 */
  queueCombat(a: MinionId, b: MinionId, outcome?: AfterCombatRider): void;
  /** Fast Reaction: lock the reactor, lose the held "after combat" riders
   *  [LSJ 19980109], and enter combat with `foe`, which cannot strike in the
   *  first round: the acting minion, or the blocking one for Hidden Lurker.
   *  `press` optional presses for the reactor. */
  reactAfterBlockCombat(reactor: MinionId, foe: MinionId, press: number): void;
  /** Burn every `burnAtCountersPerSeat` card whose counters have reached
   *  the number of Methuselahs in the game (Strained Vitae Supply). */
  burnCountedOutCards(): void;
  /** The same combat entered NOW, on top of the asking action, which
   *  resumes when it pops — Yawp Court's ambush "before the referendum",
   *  with the rider that charges its own vampire for a failed ambush.
   *  docs/hand-rush-design.md §5.3 */
  enterCombatNow(a: MinionId, b: MinionId, outcome?: AfterCombatRider): void;
  /** Hedonism's whole effect: fail the current block attempt, lock the
   *  interposing vampire and the blocker, and (inferior only) queue the
   *  combat between them. */
  interposeOnBlocker(interposer: MinionId, combat: boolean): void;
  /** "Give the next X actions minions you control perform this turn +1
   *  stealth" (Veil the Legions superior). */
  grantStealthCharges(seat: SeatId, count: number): void;
  /** "The first referendum a \<sect\> vampire you control calls on this
   *  turn passes automatically" (Día de los Muertos).
   *  docs/politics-locations-design.md §4 */
  armAutoPassReferendum(seat: SeatId, cond?: { sect?: Sect; thisTurnOnly?: boolean }): void;
  /** "Only one <card> can be played at superior each turn". */
  recordSuperiorPlay(seat: SeatId, card: string): void;
  // Referendum interference (docs/abstain-gate-design.md):
  /** "Force a vampire to abstain (this cancels their votes and ballots)" —
   *  removes votes already cast AND bars them from casting again. */
  forceAbstain(minion: MinionId): void;
  /** "Change the votes and ballots of a vampire to votes and ballots of
   *  your choice" — turns its cast votes and fixes its direction;
   *  `forceCast` also casts its group now (Distant Friend superior).
   *  docs/vote-changing-design.md §2 */
  changeVotes(minion: MinionId, inFavor: boolean, forceCast?: boolean): void;
  /** "Cancel the referendum" — it never resolves, and the calling card
   *  goes back to its owner's hand rather than burning. */
  cancelReferendum(): void;
  /** "…have the referendum fail" — it DOES resolve, as a failure. */
  failReferendum(): void;
  /** "…have the action fail" (Yoruba Shrine) — no cost paid, no effect. */
  failAction(): void;
  /** "The action ends (unsuccessfully)" before block resolution: the
   *  pending block attempt is CANCELLED, not failed, so the blocker is
   *  not locked for blocking (p. 47). docs/end-action-design.md §3 */
  endAction(args?: { unlockActor?: boolean; lockBlocker?: boolean }): void;
  /** "The current action is ended (without combat)" by a card that cancels
   *  it before resolution (The Kiss of Ra): nothing that waits for a
   *  resolution happens, and the same action can be taken again.
   *  docs/anarchs-design.md §8.7 */
  cancelAction(): void;
  /** "This vampire's hand strikes inflict +N damage, aggravated, until the
   *  end of the action" (Uncontrollable Rage). docs/anarchs-design.md §8.7 */
  boostHandStrikesThisAction(minion: MinionId, bonus: number): void;
  /** "…cannot perform the same action again this turn" — for the acting
   *  minion, or for every minion of the acting Methuselah. */
  barRepeatAction(scope: "minion" | "seat"): void;
  /** "Minions who attempt to block this action and fail become locked
   *  before action resolution" (Faceless Night) — from now on, never
   *  retroactively (p. 48). */
  lockFailedBlockers(): void;
  /** "Prevent N damage to a minion or retainer in combat" played by a
   *  vampire NOT in that combat — the victim is named, not assumed.
   *  docs/outside-combat-design.md
   *  `requires`: the Disciplines that the preventing card requires, which
   *  Poker asks about. Left out for an ability of a card in play: no built one
   *  requires a Discipline. */
  preventDamageFor(minion: MinionId, amount: number, requires?: readonly string[]): void;
  /** "End a combat involving another minion you control", from outside it
   *  (Saulot's Guiding Wisdom). End of Round still runs (p. 32). */
  endCombatFromOutside(): void;
  /** "…to inflict N unpreventable damage on each combatant" (Alejandro
   *  Aguirre), from a minion OUTSIDE the combat. The damage is his, so it
   *  carries him as `source`. docs/tremere-antitribu-design.md §8 */
  damageCombatantsFromOutside(source: MinionId, amount: number): void;
  /** "…once results are tallied" — an effect that outlives the tally. */
  addPostTally(effect: NonNullable<ReferendumFrame["postTally"]>[number]): void;
  /** "…after the referendum effects are applied" — an effect that waits for
   *  the WHOLE effect of a passed referendum, every choice it raises
   *  included. docs/referendum-outcomes-design.md §4.1 */
  addAfterEffect(effect: ReferendumAfterEffect): void;
  /** "The referendum fails" (Vox Domini) — at ONCE: polling ends, the votes
   *  already cast stay, and the referendum is tallied as a failure.
   *  `failReferendum` alone lets polling finish (Yoruba Shrine). */
  endPollingAndFail(): void;
  /** "Cannot play reaction cards, block or cast votes or ballots this
   *  turn" (Expulsion). */
  expelMinion(minion: MinionId): void;
  /** "During this action, minions cannot unlock" (The Sleeping Mind). */
  preventUnlockDuringAction(): void;
  /** "This vampire takes N unpreventable environmental aggravated damage
   *  after action resolution" (Daring the Dawn). */
  damageAfterAction(
    minion: MinionId,
    amount: number,
    aggravated: boolean,
    /** "…can burn N blood to be immune to this damage" (Rutor's Hand
     *  superior): the offer travels with the damage, because the question
     *  must be asked before it lands. */
    optOut?: { blood: number; cardName: string; cardId: string },
  ): void;
  /** Environmental damage outside combat — `source: null`, no prevention
   *  window (p. 31). The one place after-resolution damage is applied, so
   *  a card answering a pay-to-opt-out question lands it the same way the
   *  engine would have (docs/ledger-closeout.md §10). */
  applyEnvironmentalDamage(minion: MinionId, amount: number, aggravated: boolean): void;
  /** Damage outside combat that is not a strike (p. 31), from `source`
   *  ("this minion inflicts …") or none (environmental). No built card
   *  prevents damage outside combat, so preventable and unpreventable
   *  damage land alike (owner, docs/hand-play-design.md §12.10 answer 2;
   *  guarded by tests/cards/hand-play-damage.test.ts).
   *  `applyEnvironmentalDamage` is its `source: null` case.
   *  `fromRetainer`: a retainer inflicts it (Charnas the Imp), which a
   *  victim "immune to damage from … retainers" never takes (§14.17.4).
   *  `fromWeapon`: a weapon inflicts it (Talbot's Chainsaw's unlock
   *  damage, [LSJ 20090304-1]), which Mictlantecuhtli, "immune to damage
   *  from weapons", never takes (§14.17.16). */
  applyDamageOutsideCombat(
    minion: MinionId,
    amount: number,
    aggravated: boolean,
    source: MinionId | null,
    opts?: { fromRetainer?: boolean; fromWeapon?: boolean },
  ): void;
  /** "Continue the action as if unblocked" (Go-getter superior) — flags
   *  the action frame; the engine runs its success effects (and not its
   *  tail) when the after-resolution window closes.
   *  docs/ledger-closeout.md §11 */
  continueActionAsUnblocked(): void;
  /** "Only usable when a minion you control would successfully block. The
   *  action resolves as if unblocked instead" (Lesser Boon) — flags the
   *  attempt underway; `resolveBlockAttempt` then neither succeeds nor
   *  fails it and sends the action to state C. docs/boons-design.md §2 */
  resolveBlockAsUnblocked(): void;
  // Permanents:
  /** Put a card into play as a permanent (seat-level, or attached). */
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
    /** Shadow Cast: the Methuselah the placing action was directed at. */
    againstSeat?: SeatId;
    /** A minion this card is ABOUT but not attached to (Slaughtering the
     *  Herd). docs/taking-actions-design.md §6 */
    linkedMinion?: MinionId;
    /** The Methuselahs a referendum's terms named (Hand Intervention,
     *  Year of Fortune). docs/tremere-antitribu-design.md §10.3 */
    chosenSeats?: SeatId[];
    /** The two vampires that the card names (King's Favor). */
    favor?: { to: MinionId; by: MinionId };
  }): void;
  /** Ask one Methuselah a question as part of this card's resolution
   *  (docs/choice-frames-design.md). Optional questions get a decline. */
  /** Award one victory point — THE one place a point is given (p. 37:
   *  an oust, the last Methuselah standing; p. 38: a withdrawal; and any
   *  card). A card in play may take it instead (Life Boon), and the
   *  receipt is stamped for "has received a victory point since your last
   *  turn" (Lextalionis). docs/victory-points-design.md §2 */
  gainVictoryPoint(seat: SeatId): void;
  raiseChoice(args: {
    seat: SeatId;
    cardName: string;
    cardId: CardInstanceId;
    key: string;
    params?: Record<string, string>;
    optional?: boolean;
  }): void;
  /** Ask several Methuselahs one question SECRETLY, answers revealed
   *  together (docs/malkavian-design.md §15.2). `answers` lists each
   *  seat's legal answers, in the order they are asked; the card's
   *  `resolveSecret` runs once every seat has answered. */
  raiseSecret(args: {
    cardName: string;
    cardId: CardInstanceId;
    key: string;
    round?: number;
    answers: Array<[SeatId, string[]]>;
    params?: Record<string, string>;
  }): void;
  /** Draw N cards from the library (extra cards, not replacements). */
  drawCards(seat: SeatId, count: number): void;
  /** Replace N cards that left the hand together (Angelica), each a real
   *  replacement (p. 7). For a set, because `discardFromHand` with
   *  `replace` draws before the next one goes. */
  replaceCards(seat: SeatId, count: number): void;
  /** "…and draw a new one" / "…draws back up to his or her hand size"
   *  (Deal with the Devil, Lupine Assault). docs/hand-churn-design.md §2 */
  drawUpToHandSize(seat: SeatId): void;
  /** Discard a card; No files replaced false skips the replacement draw (a
   *  "discard down" is not a play, p. 7). */
  discardFromHand(seat: SeatId, cardId: CardInstanceId, replace: boolean): void;
  /** "Shuffle this card into your library" (Aranthebes) — leaves play,
   *  back to its owner's library, which is shuffled. */
  shuffleIntoLibrary(cardId: CardInstanceId): void;
  /** Burn a permanent in play (Vessel eating a Blood Doll). */
  burnPermanent(cardId: CardInstanceId): void;
  /** "…can burn 1 blood during your next discard phase to unlock"
   *  (Fiendish Tongue) — recorded on the minion, since the card granting
   *  it is burnt at resolution. docs/last-buildable-design.md §1 */
  grantDiscardPhaseUnlock(minion: MinionId): void;
  /** "…he can unlock during the discard phase" (Antonio Delgado): the same,
   *  with nothing to burn. docs/lasombra-design.md §8.9 */
  grantFreeDiscardPhaseUnlock(minion: MinionId): void;
  /** "Equip this vampire with a melee weapon from your hand" / "employ an
   *  animal retainer from your hand" / "recruit or employ an ally or
   *  retainer from your hand" — bring a permanent card into play from
   *  hand with no action wrapped around it. The card leaves hand, a
   *  `CardPlayed` is emitted, the cost is paid NOW (there is no action to
   *  fail, §4), and it enters play on `minion` exactly as a successful
   *  equip/employ/recruit would have put it there.
   *  docs/play-from-hand-design.md */
  playCardFromHand(args: {
    cardId: CardInstanceId;
    seat: SeatId;
    minion: MinionId;
    /** The incoming card's chosen printed version, fixed here (p. 22). */
    mode: DisciplineLevel | null;
    /** Blood the bearer pays in place of pool (Contraband superior). */
    blood?: number;
    /** Which pile the card comes from — hand by default; the LIBRARY for
     *  a search (Magic of the Smith) and a card's out-of-play STORE for
     *  Fleshforge Chamber. docs/library-search-design.md §7 */
    from?:
      | { zone: "hand" | "library" }
      | { zone: "store"; holder: CardInstanceId }
      /** A seat's ash heap (hand play §12.10.4, Kiss of Lachesis): the card
       *  is MOVED there, not played, so no `CardPlayed` and no replacement,
       *  and that seat stays its owner (p. 16). */
      | { zone: "ashHeap"; seat: SeatId };
    /** "…pay half the cost rounded down of the equipment" (Alastor). */
    halfCost?: boolean;
    /** "…otherwise, pay no cost" (Kiss of Lachesis), "Move … to this
     *  minion" (Grasp the Ghostly): the card comes in at no cost. */
    free?: boolean;
    /** "That action costs 1 additional pool" (Filchware's Pawn Shop, from
     *  the minion's controller's own ash heap): added to the pool price. */
    surcharge?: number;
    /** "The cost of that card is reduced by 1 pool or by up to 2 blood"
     *  (Jack of Both Sides): taken off the price, never below 0. */
    cut?: { pool: number; blood: number };
    /** "Minions you control can lock this location to use those counters to
     *  pay some or all of the … cost of equipment they equip" (Ravnos
     *  Cache): the `payFrom` split the option carried, as an action card's
     *  is. docs/brujah-antitribu-design.md §10.5 */
    payFrom?: string;
    /** Counters the card enters play with ("put 3 pathos counters on that
     *  equipment", Grasp the Ghostly). */
    counters?: number;
    /** Statics the moving card adds to the entry (Grasp the Ghostly's
     *  pathos upkeep). */
    statics?: PermanentStatics;
    /** The action that is resolving equips or employs this card (Jack of
     *  Both Sides), so it is a successful equip or employ action
     *  [TOM 19960130] to a card that rewards one (NRA PAC, Leather
     *  Jacket). */
    asAction?: boolean;
  }): void;
  /** "You must shuffle it afterwards" (p. 14) — after every search,
   *  including one that found nothing. */
  shuffleLibrary(seat: SeatId): void;
  /** "Move a card from your hand to the BOTTOM of your library" (Heart of
   *  Nizchetus) — not a discard: it never reaches the ash heap and draws
   *  no replacement. docs/cheap-tail-design.md §5 */
  buryInLibrary(seat: SeatId, cardId: CardInstanceId): void;
  /** "Draw 1 card from your crypt" — it goes to the UNCONTROLLED region
   *  (p. 3). docs/crypt-and-uncontrolled-design.md §1 */
  drawFromCrypt(seat: SeatId): void;
  /** "…otherwise, move it to the bottom of your crypt" (Family
   *  Gathering). */
  buryInCrypt(seat: SeatId, minion: MinionId): void;
  /** "Remove a crypt card in your uncontrolled region from the game"
   *  (Wider View) — the uncontrolled counterpart to
   *  removeMinionFromGame, which only knows about minions in PLAY. */
  removeUncontrolledFromGame(seat: SeatId, minion: MinionId): void;
  /** "Move an uncontrolled minion from your prey's uncontrolled region to
   *  the bottom of his or her crypt" (Memory's Fading Glimpse). The caller
   *  moves the counters first. docs/malkavian-design.md §11 */
  buryUncontrolled(seat: SeatId, minion: MinionId): void;
  /** "You can use N transfers to …" (Wider View) — the influence phase's
   *  currency, spent by a card in play. §2 */
  spendTransfers(n: number): void;
  /** "…(discarding and shuffling afterward)" (Inconnu Tutelage) — p. 7's
   *  discard-down, asked of the engine, which owns the question. */
  discardDownToHandSize(seat: SeatId, cardName: string, cardId: CardInstanceId): void;
  /** "Move that vampire from your uncontrolled region to your ready region,
   *  with any counters he or she has" (Gather, Tomb of Rameses III) — the
   *  same move `inf:out` makes, pool tax and all.
   *  docs/uncontrolled-graduation-design.md §2 */
  moveUncontrolledToReady(seat: SeatId, minion: MinionId): void;
  /** "Choose a vampire in your uncontrolled region" (Gather, Tomb of
   *  Rameses III) — the card in play remembers which one. §2 */
  linkUncontrolled(cardId: CardInstanceId, minion: MinionId): void;
  /** An integer in [0, n) from the seeded RNG — "a card at random"
   *  (Constant Revolution, The Gate of Acheron). Principle 2 says all
   *  randomness flows through the one generator, and this is the
   *  card→engine boundary, so no card reads `state.rngState` itself.
   *  docs/unlock-tolls-design.md §2 */
  randomIndex(n: number): number;
  /** Move a card out of play onto a card in play: the top of the library
   *  when `cardId` is omitted, else that named card from the library or
   *  hand. docs/library-search-design.md §5 */
  storeCard(args: {
    holder: CardInstanceId;
    from: "library" | "hand" | "ashHeap";
    cardId?: CardInstanceId;
    faceUp: boolean;
    /** Whose pile, when that is not the holder's controller. */
    fromSeat?: SeatId;
  }): void;
  /** Draw the top library card with NO redirect check — for the redirect
   *  choice's own answer, which must not go back through the ordinary
   *  draw or it would re-raise itself forever.
   *  docs/library-search-design.md §6 */
  drawFromLibrary(seat: SeatId): void;
  /** "This round, this vampire gets 1 optional maneuver, only usable to
   *  get to close range" (Angel's Gift). */
  grantCloseManeuver(play: CardPlayFrame): void;
  /** Burn a minion from play: attached cards burn with it (p. 11); if it
   *  was a combatant, the combat ends (p. 30). A vampire whose controller
   *  could answer waits for the `burning` window first, so don't read the
   *  minion as gone on the next line. `gain` is what the burn buys ("to
   *  gain 1 life"), and comes only with it. */
  burnMinion(minion: MinionId, gain?: { minion: MinionId; amount: number }): void;
  /** "Instead, this vampire goes to torpor", and "gains 2 blood" (Reform
   *  Body), for a vampire about to be burned. docs/tzimisce-design.md §8.10 */
  replaceBurn(minion: MinionId, gainBlood: number): void;
  /** The diablerie resolution as one indivisible unit (p. 34): all the
   *  victim's blood moves to the diablerist, the victim is burned, then a
   *  blood-hunt referendum is conducted (p. 35). */
  commitDiablerie(diablerist: MinionId, victim: MinionId): void;
  /** Undead Persistence: the going vampire is ready again, its torpor
   *  waits for the combat's end, and it gets an optional press this round.
   *  docs/commons-design.md §4.1 */
  deferTorpor(minion: MinionId): void;
  /** Rötschreck: combat ends at once with no strike resolved; the vampire
   *  is locked and sent to torpor when the combat ends. §4.1 */
  endCombatByRotschreck(victim: MinionId): void;
  /** Burn life from a retainer; at 0 life the retainer is burned (p. 22). */
  /** `source`: the minion inflicting the damage, when there is one —
   *  "immune to damage from the employer" (Charnas the Imp) reads it. */
  burnRetainerLife(cardId: CardInstanceId, amount: number, source?: MinionId): void;
  /** "Remove a vampire from the game" (Golconda: Inner Peace) — p. 16
   *  names it as a fate distinct from burning, so a card keyed on
   *  `how: "burned"` does not fire. docs/cross-table-masters-design.md §3 */
  removeMinionFromGame(minion: MinionId): void;
  /** "Remove a card in <somebody's> ash heap from the game" — it leaves
   *  the state entirely (p. 16: it "cannot be retrieved or affected in
   *  any way"). docs/ash-heap-design.md §4 */
  removeFromAshHeap(seat: SeatId, cardId: CardInstanceId): void;
  /** "Search your library, hand, and/or ash heap for a \<card\> and PUT IT
   *  ON this vampire" — moved out of an out-of-play zone straight onto a
   *  minion. Not a play: no cost and no `CardPlayed`.
   *  docs/token-vampire-design.md §6 */
  attachFromZone(args: {
    seat: SeatId;
    cardId: CardInstanceId;
    zone: "library" | "hand" | "ashHeap";
    attachTo: MinionId;
  }): void;
  /** "Move a wraith or zombie ally from your ash heap to your ready region
   *  with life equal to its starting life" (Split the Veil) — the first
   *  effect that puts a MINION back into play. It is a MOVE, not a
   *  recruit, so the ally can act at once.
   *  docs/wraith-zombie-design.md §5 */
  returnAllyFromAshHeap(seat: SeatId, cardId: CardInstanceId): void;
  /** A minion card from `heapSeat`'s ash heap into `seat`'s uncontrolled or
   *  ready region, fresh, its owner kept (hand play §12.10.4 build 2). */
  moveMinionFromAshHeap(
    seat: SeatId,
    heapSeat: SeatId,
    cardId: CardInstanceId,
    to: { region: "uncontrolled" | "ready"; blood: number; locked: boolean },
  ): void;
  /** Move a card OUT of an ash heap and into a hand (Garibaldi-Meucci
   *  Museum's exchange). */
  takeFromAshHeap(seat: SeatId, cardId: CardInstanceId): void;
  /** Lock a permanent (lock-to-use abilities). */
  lockPermanent(cardId: CardInstanceId): void;
  /** "Methuselahs can use a master phase action and … to burn this card"
   *  (Tension in the Ranks) — an ability that costs the master phase
   *  action a master card would otherwise have used (p. 10). */
  spendMasterAction(): void;
  /** Move an attached card onto another minion (Regent's diablerie
   *  clause), keeping its counters and state. */
  moveAttachment(cardId: CardInstanceId, to: MinionId, controller?: SeatId): void;
  /** Discard a card from a seat's hand and draw up (The Barrens).
   *  `replace` (default true) draws a replacement — a forced "discard
   *  down" is not a play, so it passes false (p. 7). */
  discardFromHand(seat: SeatId, cardId: CardInstanceId, replace?: boolean): void;
  /** "Burn up to four cards in your hand … Do not replace these cards until
   *  AFTER COMBAT" (The Death of My Conscience): one of them, in a combat.
   *  docs/laibon-design.md §2, K5 */
  burnFromHandInCombat(seat: SeatId, cardId: CardInstanceId): void;
  /** "\<This vampire\> can burn N blood to unlock \<self | the acting
   *  ally\> after action resolution" (Paths in Two Worlds superior, Gifts
   *  From Hereafter superior). Registered on the action frame now, offered
   *  as an optional question the moment the action resolves.
   *  docs/wraith-zombie-design.md §4 */
  addAfterResolutionUnlock(entry: {
    payer: MinionId;
    target: MinionId;
    blood: number;
    ifSuccessful?: boolean;
    cardName: string;
    cardId: CardInstanceId;
  }): void;
  /** "Lock when an anarch announces a hunting action. If that action is
   *  successful, the anarch gains an additional blood" (Hospital Food) — the
   *  announcement-time sibling of the after-resolution payout, and the reason
   *  the two hunt locations are one wave: same blood, different moment of
   *  commitment. docs/hunt-payouts-design.md §2 */
  addHuntBonusBlood(minion: MinionId, amount: number): void;
  /** "Cancel that blood hunt" (Absolution of the Diabolist) — called from the
   *  after-resolution impulse of a passed blood hunt, the one moment a vampire
   *  is "about to be burned" by one. docs/blood-hunt-answers-design.md §2 */
  cancelBloodHunt(): void;
  /** "The opposing minion's controller plays with an open hand for the
   *  remainder of combat" (Aura Reading). */
  openOpposingHand(play: CardPlayFrame): void;
  /** "For the remainder of this turn, you may look at all Methuselahs'
   *  hands" (Pulse of the Canaille): open to `seat` alone. */
  openAllHandsTo(seat: SeatId): void;
  /** "+2 hand size until the end of the turn" (Dreams of the Sphinx),
   *  "this combat, you get +1 hand size" (Rage of Apedemak). The grant is
   *  recorded on the turn or combat frame whose lifetime it shares, so the
   *  frame going away IS the expiry; the seat draws up now (p. 7) and
   *  discards down when it lapses.
   *  docs/temporary-hand-size-design.md */
  addHandSizeBonus(args: {
    seat: SeatId;
    amount: number;
    /** `"game"`: "…until the end of the game" (Benjamin Rose), held on
     *  the seat. */
    scope: "turn" | "combat" | "game";
    cardName: string;
    cardId: CardInstanceId;
    /** "…until your next DISCARD PHASE" (Fotini) — lifts as that phase
     *  opens, earlier than the frame that holds it. */
    until?: "discardPhase";
  }): void;
  /** "That minion's initial strike this round gets FIRST STRIKE"
   *  (Haymaker) — a round-scoped grant, cleared with the round's other
   *  riders. docs/first-strike-design.md §1 */
  /** "Cancel the block and combat" — a combat that never happened.
   *  docs/no-combat-design.md §1 */
  cancelCombat(outcome: "continueAction" | "actionBlocked"): void;
  /** "No vampires of that clan may block the acting vampire for the
   *  remainder of the turn" (Clan Loyalty). docs/no-combat-design.md §2 */
  barClanFromBlocking(acting: MinionId, clan: string): void;
  /** "Put this card into play; it represents an ally" (Blood Brother
   *  Ambush) — returns the new minion's id. docs/no-combat-design.md §3 */
  putAllyFromCardInPlay(play: CardPlayFrame, mode: DisciplineLevel | null): MinionId | null;
  grantFirstStrike(side: "acting" | "opposing"): void;
  /** The same, for the minion that plays this card (Shadow Feint). */
  grantFirstStrikeThisRound(play: CardPlayFrame): void;
  /** "If another round occurs, this minion gets first strike that round"
   *  (Forearm Block). docs/first-strike-cards-design.md §2 */
  grantFirstStrikeNextRound(play: CardPlayFrame): void;
  /** "Prevent N damage from the opposing minion's next HAND strike this
   *  round" (Forearm Block). docs/first-strike-cards-design.md §2 */
  armHandStrikePrevention(play: CardPlayFrame, amount: number): void;
  /** "This minion's initial strike this round will be strike: hand strike
   *  at +N damage" (Haymaker). docs/first-strike-cards-design.md §3 */
  forceHandStrike(play: CardPlayFrame, bonus: number): void;
  /** "If either minion inflicts more damage than the other this round,
   *  that minion gets an optional press" (Haymaker).
   *  docs/first-strike-cards-design.md §3 */
  armBiggerHitterPress(): void;
  /** Weapon maneuver: maneuvers AND commits the weapon's strike for the
   *  round; one weapon maneuver per combat (.44 ruling p. 47). */
  /** `pairedName`: a Beretta 9mm used as one of a pair, which may follow a
   *  sibling copy's maneuver from an earlier round and latches the name
   *  for this round. docs/keepers-of-tradition-design.md §1 */
  useWeaponManeuver(minion: MinionId, cardId: CardInstanceId, pairedName?: string): void;
  /** Choose a weapon's strike for the round. `damage: null` = strength +
   *  `handBonus` (melee); a number = fixed (gun). */
  chooseWeaponStrike(
    minion: MinionId,
    cardId: CardInstanceId,
    strike: {
      name: string;
      damage: number | null;
      ranged: boolean;
      handBonus?: number;
      aggravated?: boolean;
      /** "For each damage inflicted by this strike (even if prevented),
       *  burn 1 counter from this card" (Weighted Walking Stick). */
      depletes?: boolean;
      /** "Burn after use" (Grenade) — at strike RESOLUTION, not choice. */
      burnAfterUse?: boolean;
      /** "End combat as a strike" (Smoke Grenade). */
      combatEnds?: boolean;
      /** "…the bearer takes N damage" when used at close range (Grenade). */
      selfDamageAtCloseRange?: { amount: number; aggravated?: boolean };
      /** "…the bearer takes N damage during strike resolution when
       *  striking with this gun, but only once each combat" (Zip Gun) —
       *  the same damage, at any range, latched per combat. */
      selfDamageOnStrike?: { amount: number; aggravated?: boolean; oncePerCombat?: boolean };
      /** Meat Hook's continue-only press after an undodged close strike. */
      pressOnCloseStrike?: boolean;
      /** A strike printed on an ally's BODY that is a hand strike
       *  (Escaped Mental Patient): `source: "hand"`, no weapon card. */
      hand?: boolean;
      /** A weapon strike that is a hand strike too (Bundi). */
      handStrike?: boolean;
      /** "…burn him at the end of combat if this strike has resolved". */
      burnSelfIfResolved?: boolean;
      /** The Disciplines the strike requires, for "strikes that require
       *  Potence" (Increased Strength): Heroic Might's 2R. */
      disciplines?: string[];
      /** "Strike, ranged: steal N blood or life" (Leopold), no damage. */
      stealBlood?: number;
      /** "Send a vampire to torpor or burn an ally as a strike" (Rabbat). */
      incapacitate?: boolean;
      /** "Send the opposing vampire to torpor. This card is transferred to
       *  that vampire" (Rowan Ring). */
      sendsToTorpor?: true;
      /** "…after strike resolution, turn this weapon face down" (Kerrie). */
      turnsDown?: true;
    },
  ): void;
}

export interface CardStrikeParams {
  handBonus?: number;
  /** The card prints "Strike: hand strike" (`Strike.handStrike`). A strike
   *  for strength damage that isn't one (Earthshock) leaves it off. */
  handStrike?: boolean;
  /** "Strike: put this card on the opposing minion with N counters". */
  attachToVictim?: {
    counters?: number;
    counterSink?: PermanentCounterSink;
    /** Statics the attached card grants its unwilling bearer. */
    statics?: PermanentStatics;
    /** "During their unlock phase, the attached minion burns 1 blood or
     *  life" (Sculpt the Flesh superior). */
    bearerUnlockBurn?: number;
    /** The statics' strength waits for the strike resolution step to end
     *  (Bonecraft). */
    strengthAfterStep?: boolean;
    tags?: string[];
  };
  /** "Ranged strike: put this card on THIS minion; it becomes a weapon
   *  equipment" (Molotov Cocktail) — `attachToVictim` pointing the other
   *  way. docs/armed-mid-combat-design.md §2 */
  attachToSelf?: { statics?: PermanentStatics; tags?: string[] };
  /** "Strike: destroy equipment" / "Strike: steal weapon" — the card was
   *  chosen in the option id, so these carry its instance.
   *  docs/equipment-stripping-design.md §2 */
  burnEquipment?: CardInstanceId;
  stealEquipment?: CardInstanceId;
  /** "…This striking vampire ALSO takes N aggravated damage" (Burst of
   *  Sunlight) — what a weapon spells `selfDamageOnStrike`. Environmental
   *  (`source: null`), so no "damage from the opposing minion" prevention or
   *  reaction reads it. docs/aggravated-damage-design.md §4 */
  selfDamage?: {
    amount: number;
    aggravated?: boolean;
    /** "If this strike is used at close range" (Breath of the Dragon). */
    closeRangeOnly?: true;
  };
  /** "Strike: send the opposing vampire to torpor or burn the ally". */
  incapacitate?: boolean;
  /** Coma: vampires only, and its superior's skipped unlock. */
  incapacitateVampireOnly?: boolean;
  /** Entombment's basic: allies only. */
  incapacitateAllyOnly?: boolean;
  incapacitateSkipUnlock?: boolean;
  combatEnds?: boolean;
  unlockSelf?: boolean;
  /** Meld with the Land: see `Strike.unlockOpponent`. */
  unlockOpponent?: true;
  dodge?: boolean;
  /** Fixed damage (a card weapon-like strike, Body Flare). */
  damage?: number;
  ranged?: boolean;
  aggravated?: boolean;
  /** "Strike: steal N blood" (Theft of Vitae). */
  stealBlood?: number;
  /** See `Strike.stealMaster`, `burnRetainer` and `endsCombatAfter`
   *  (docs/lasombra-design.md §8.7). */
  stealMaster?: true;
  burnRetainer?: CardInstanceId;
  endsCombatAfter?: true;
  /** "Damage from this strike cannot be prevented by cards requiring
   *  Fortitude [for]" (Blood Fury, Soul Burn, Soulgrinder superior).
   *  docs/discipline-filtered-design.md §3 */
  noPreventBy?: string[];
  /** "This strike cannot be dodged" (Dust Up).
   *  docs/last-combat-design.md §1 */
  undodgeable?: boolean;
  /** Use this WEAPON instead of a hand strike, keeping the card's bonus
   *  (Anticipation: "hand strike OR use a melee weapon strike"). */
  useWeapon?: CardInstanceId;
  /** …and of that weapon's strikes, the one its superior version adds
   *  (Tinglestripe). docs/lasombra-design.md §8.6 */
  useSuperiorStrike?: true;
  /** …or the second strike that it always has (Kerrie's ranged one).
   *  docs/laibon-design.md §2, K5 */
  useAlternateStrike?: true;
  /** A strike shaped by hand for a WEAPON played by hand (step 6,
   *  docs/hand-play-design.md §9.8): the params are the strike as its
   *  player shaped it, and it is a weapon strike made with this card for
   *  every later question (`isGunStrike`, `meleeWeaponOf`, Kevlar Vest). */
  weaponCard?: CardInstanceId;
  /** "Strike: … WITH FIRST STRIKE" (Quick Jab) — this strike resolves
   *  before a normal one (p. 33). docs/first-strike-design.md §1 */
  firstStrike?: boolean;
  /** "If more than N damage is inflicted with this strike, ignore the
   *  excess" (Quick Jab). */
  capDamage?: number;
  /** "If this striking minion takes N or more damage this combat, they go to
   *  torpor" (Kraken's Kiss). docs/tzimisce-design.md §8.10 */
  torporAfterDamage?: number;
  /** "…and prevent N damage from the opposing minion's strike during this
   *  strike resolution" (Stunt Cycle). */
  preventOpposing?: number;
  /** "If the opposing minion has Celerity, he or she can burn N blood to
   *  prevent all damage from this strike" (Stunt Cycle). */
  escapeBlood?: number;
  /** After-combat riders queued as this strike RESOLVES, never when it is
   *  chosen; a dodge drops the ones on the dodging minion
   *  (`Strike.ridersOnResolve`, hand play §14.13, §14.17.2). */
  ridersOnResolve?: AfterCombatRider[];
}

/** Parameters an action-card handler passes back to the engine to
 *  announce the action its card describes. */
export interface CardActionParams {
  /** `hunt` is a HUNT ACTION CARD ("+1 stealth hunt action", Psychophagia):
   *  a hunt to every rule that asks, paying its own printed blood through
   *  `payHunt` rather than the basic hunt's 1. docs/hunt-success-design.md §1
   *  `rescue` is "Rescue a vampire from torpor" printed on a card (Root of
   *  Vitality): a rescue to every rule that asks, without the default
   *  action's 2 blood [ANK 20181017]. docs/tzimisce-design.md §8.7 */
  actionKind: "bleed" | "cardEffect" | "hunt" | "rescue";
  /** The hand card that this action equips or employs (Jack of Both Sides,
   *  Biothaumaturgic Experiment), "announced by name" [LSJ 20100130] and
   *  not shown. The action is "of the appropriate type for the chosen card"
   *  [TOM 19960130], so its types and sub-types ride on the announcement. */
  playsCard?: { name: string; types: PlayCostCardType[]; tags: string[] };
  /** The card in play whose referendum this action will call (Charming
   *  Lobby), by name: the choice is announced with the action [RTR 19991001].
   *  A card of the hand isn't named here, because it's kept face down
   *  [ANK 20220704]. */
  callsReferendumOf?: string;
  /** The sort of action this is when its text says so without naming a card
   *  (Magic of the Smith searches for "an equipment card"), the twin of
   *  `announceEntryAction`'s `cardTypes`. docs/lasombra-design.md §8.2 */
  cardTypes?: PlayCostCardType[];
  /** "Bleed with +N bleed" — folded into the bleed amount, not counted
   *  against the "(limited)" modifier rule (p. 20). */
  bleedBonus?: number;
  /** "+1 stealth action" — inherent stealth of the card's action. */
  inherentStealth?: number;
  /** Rush: the minion this action enters combat with. Directedness
   *  derives from its controller (rush design §2.1). */
  targetMinion?: MinionId;
  /** "During that combat" rider credits (rush design §2.4), widened for
   *  strength and the first-round combat-ends bar
   *  (docs/rush-outcome-design.md §5). */
  rushRiders?: {
    maneuver?: number;
    press?: number;
    strength?: number;
    noCombatEndsFirstRound?: boolean;
    pressContinueOnly?: number;
    handSize?: number;
    opposingMayEnd?: boolean;
    /** What the actor gets if the target is Red List (Big Game). */
    againstRedList?: { maneuverOrPress: number; unlockAtEnd: true };
  };
  /** "At the end of that combat, if <who is standing>, <payoff>" — a
   *  rider installed on the rush's own combat (docs/rush-outcome-design.md
   *  §2). Fixed at announcement like every other action detail (p. 25). */
  combatOutcome?: AfterCombatRider;
  /** Political action: marks the one-per-vampire-per-turn use (p. 24). */
  political?: boolean;
  /** "Ⓓ Steal 1 pool from another Methuselah" (Line Brawl) — an action
   *  card that targets a SEAT rather than a minion, chosen at
   *  announcement. Directed, so only that Methuselah may block (p. 25). */
  targetSeat?: SeatId;
  /** "Ⓓ Each other Methuselah…" (Border Skirmish): directed at every other
   *  Methuselah in the game, and each of them may block, clockwise (p. 25). */
  targetEachOther?: true;
  /** "Ⓓ Burn a location" / "Ⓓ Steal a location" played from hand — an
   *  action card that targets a CARD IN PLAY, directed at its controller.
   *  docs/permanent-target-actions-design.md */
  targetPermanent?: CardInstanceId;
  /** "Ⓓ Stun an unlocked vampire" (Mind Numb): this action names a minion
   *  for directedness but does NOT enter combat with it on success.
   *  docs/stun-design.md §6 */
  noCombat?: boolean;
  /** "The target vampire is considered the ACTING MINION during that
   *  combat" (Deep Song superior) — the rush's combat is pushed with the
   *  two sides swapped. Everything that asks "who is the acting minion of
   *  this combat" reads `cf.acting`, so a frame built the other way round
   *  IS the inverted combat. docs/last-buildable-design.md §3 */
  invertCombatRoles?: boolean;
  /** "Ⓓ Enter combat with AND LOCK a vampire" (Deep Song superior) — the
   *  lock happens on success, with the combat. */
  lockTarget?: boolean;
  /** Every term the card prints about its rush target — re-checked at
   *  resolution by `rushTargetOk` (Ambush, Harass).
   *  docs/hand-rush-design.md §4.1 */
  rushTargetFilter?: RushTargetFilter;
  /** "If this acting vampire is not ready at the end of the action, you
   *  burn N pool" (Rumble). */
  poolBurnIfActorNotReady?: number;
  /** "If this action is blocked, there is no combat; a blocking vampire who
   *  can commit diablerie may diablerize the actor" (Recure of the
   *  Homeland) — the default leave-torpor action's blocked branch. */
  blockedAsTorpor?: boolean;
  /** Several minions, named or swept up ("1 blood to each of two unlocked
   *  Sabbat vampires", Esbat; "each ready unlocked Ravnos", Patshiv): the
   *  action is directed at every other Methuselah who controls one (p. 25;
   *  Wave of Insanity's "lock all allies" [RTR 20081119]). Never a rush.
   *  One minion alone rides as `targetMinion`, so pass the list as it is. */
  targetMinions?: MinionId[];
}

export interface CardHandler {
  name: string;
  /** The deck-gated windows (`DeckGatedWindow`) this card can EVER be
   *  played in from hand or a store, whatever its conditions. The engine
   *  reads only the index built from it (`deckGatedIndex`) to decide
   *  whether such a window opens for a seat. `compileSpec` fills it for a
   *  spec card; a bespoke handler that offers a play in one of these
   *  windows MUST declare it, or the window never opens for its deck.
   *  docs/meialua-ideas-design.md §2.2 */
  deckGatedWindows?: readonly DeckGatedWindow[];
  /** Could `minion` play this card in the `burning` window, going only by
   *  what the table can see (its Disciplines, what it has played)? The
   *  window opens on this and the deck, never on a hand. A handler that
   *  lists `burning` in `deckGatedWindows` must have it. */
  couldReplaceBurn?(minion: MinionState, state: GameState): boolean;
  /** Cost burned from the playing minion. Non-action cards pay when
   *  played, win or lose; action cards pay at resolution, only on
   *  success (p. 27). */
  bloodCost: number;
  /** True for action cards: playing the card announces an action. */
  isActionCard?: boolean;
  /** The card prints "HUNT action" (Psychophagia): it announces a hunt, so
   *  a vampire who must hunt may play it and Restricted Vitae's bar reaches
   *  it. docs/hunt-success-design.md §1 */
  huntAction?: boolean;
  /** The card's action diablerizes a vampire in torpor (Cloak of Blood,
   *  Stealing Years), so a vampire who must attempt a diablerie may play it.
   *  Its victim is `params.target`. docs/sabbat-clans-design.md §8 */
  diablerieAction?: boolean;
  /** Whether this mode is an ACTION TO ENTER COMBAT — what Enrage
   *  superior's toll exempts. Asked by the minion phase's toll gate, which
   *  has only the play option; the charge itself reads the announced
   *  action (docs/bearer-rush-grants-design.md §3). */
  entersCombat?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** "Choose X minions" (Bloodlust): choices the PLAY makes before it is
   *  announced, because p. 25 fixes every detail there. The engine raises
   *  one picker per remaining pick with the card still in hand, folding
   *  each answer into `params.chosen`, and plays the card once none
   *  remain. Null when this play needs no picks. Kindred Coercion's X
   *  vampires are picked the same way, and `silences` says that a pick
   *  takes that vampire's votes away, which the bots read. `bars` says the
   *  same of a minion that can't block or react (Blind Spot), and `helps`
   *  that a pick helps that minion, whoever controls it (Bloodlust).
   *  `strips` says that a pick takes a title and does this much damage
   *  (Inquisition).
   *
   *  `mayStop`: "choose ONE OR MORE" (Inquisition), so once something is
   *  chosen the player can also say that's all, which puts `picked: "1"` on
   *  the play. `remaining` is then every minion left to choose.
   *  docs/bearer-rush-grants-design.md §5 */
  prePlayPicks?(
    option: Extract<LegalOption, { kind: "playCard" }>,
    state: GameState,
  ): {
    remaining: number;
    candidates: MinionId[];
    silences?: true;
    bars?: true;
    helps?: true;
    strips?: number;
    mayStop?: true;
  } | null;
  /** "Move as much blood and/or equipment … to any ready vampires you
   *  control" (Rave): the general form of the picks, for a plan that isn't
   *  a list of minions. Returns the answers to the NEXT question the play
   *  owes, each with the params it adds to the play, or null when the plan
   *  is finished. Never an empty list, which would leave the seat with
   *  nothing to answer. docs/brujah-antitribu-design.md §10.4 */
  prePlayPlan?(
    option: Extract<LegalOption, { kind: "playCard" }>,
    state: GameState,
    registry: HandlerRegistry,
  ): Array<{ key: string; label: string; params: Record<string, string> }> | null;
  /** "If the action to equip with / recruit THIS CARD is successful, unlock
   *  the acting minion at the end of the turn" (Baseball Bat, Repo Man) /
   *  "…during the next discard phase" (Powder of Rigidity). Read where the
   *  equip or recruit succeeds. docs/equip-unlocks-design.md §2 */
  successUnlocksActor?: "endOfTurn" | "discardPhase";
  /** "The action to equip with this vehicle is with an additional +1
   *  stealth" (Unlicensed Taxicab), for an action that equips with it
   *  without playing it as the action card. */
  extraEquipStealth?: number;
  /** "Do not replace until …" — defer the replacement draw (p. 7 default
   *  is immediate replacement). */
  /** `"afterResolve"` is "do not replace this card until AFTER you discard
   *  your hand" (Deal with the Devil): the replacement is drawn once the
   *  card's own resolution is done, so it is not drawn into the hand the card
   *  is about to throw away. docs/hand-churn-design.md §2 */
  delayedReplace?:
    | "unlock"
    /** "…until after the CURRENT turn" (Sonar). */
    | "turn"
    | "afterAction"
    | "afterCombat"
    | "discard"
    | "influence"
    | "whileInPlay"
    | "afterResolve";
  /** "Do not replace until a vampire commits diablerie" and its siblings —
   *  the CONDITION form, which waits for an event rather than a phase.
   *  docs/gehenna-taxes-design.md §1 */
  delayedReplaceUntil?: DelayedDrawCondition;
  /** The burn option icon (p. 17): true when `seat` controls NO minion
   *  who meets this card's requirements or is a legal target for it, so
   *  the card may be discarded and replaced in any unlock phase.
   *  docs/burn-option-design.md */
  burnOptionDiscardable?(state: GameState, seat: SeatId): boolean;
  /** Does the chosen mode require a Discipline AT THE SUPERIOR LEVEL?
   *  ("Cards requiring 1 or more Disciplines at the superior level cost +1
   *  blood", The Slow Withering.) The sibling of `requiresDisciplines`,
   *  which answers WHICH but not at what level. */
  requiresSuperiorDiscipline?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** Master cards: played by the Methuselah for a master phase action. */
  isMasterCard?: boolean;
  /** "You still control this card" printed on a minion card that goes on
   *  another Methuselah's minion (Phantasmagoria). Without it, "a minion
   *  card in play is controlled by the controller of the minion it is on"
   *  (p. 16). Read when an action targets the card. */
  playerKeepsControl?: boolean;
  /** An EVENT card: put into play with a discard phase action, once each
   *  game (p. 37). docs/events-design.md §1 */
  isEventCard?: boolean;
  /** This card CHANGES THE TARGET OF A BLEED in this mode (Deflection and
   *  its family) — what Narrow Minds taxes (minion cards only), Two Wrongs
   *  shields against and Contingency Planning cancels. Per MODE, because
   *  Murmur of the False Will's modifier half does not.
   *  docs/events-design.md §3, docs/bleed-redirects-design.md §1 */
  redirectsBleed?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** An ACTION card with at least one mode that announces a bleed, at any
   *  level and whoever could play it: "action cards that can be used to
   *  bleed" (Scrying of Secrets). About the card, not a play of it, so it
   *  takes no mode. `compileSpec` answers it from `actionBleed`; a bespoke
   *  handler that announces a bleed itself sets it.
   *  docs/tzimisce-design.md §5 question 3 */
  canBleed?: boolean;
  /** This card is played "when the action/bleed WOULD BE SUCCESSFUL" in this
   *  mode (Spying Mission superior) — the one kind of card still playable
   *  on a bleed after a Major Boon is played or burned on it
   *  [LSJ 20090205]. Per MODE, for the reason `redirectsBleed` is.
   *  docs/boons-design.md §3 */
  playableWhenActionWouldSucceed?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** Trifles refund one master phase action per phase (p. 10). */
  isTrifle?: boolean;
  /** Out-of-turn masters: playable during another Methuselah's turn,
   *  consuming a master phase action from the next master phase (p. 8). */
  isOutOfTurnMaster?: boolean;
  /** An out-of-turn master in THIS mode only (Vox Senis: "alternatively …
   *  play this card from your hand to your ash heap as an out-of-turn
   *  master"). Per play, because one card can be both kinds; the play's
   *  frame carries the answer (`CardPlayFrame.isOutOfTurnMaster`), and every
   *  reader asks the frame. docs/malkavian-design.md §12.3 */
  outOfTurnMasterIn?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** Pool cost, burned by the Methuselah when the card is played (or at
   *  resolution for action/equipment cards). */
  poolCost?: number;
  /** Combat cards: recorded per round/combat for the "only one X each
   *  round/combat" limit; the limit itself is enforced in options(). */
  isCombatCard?: boolean;
  /** The load an AMMO card puts into a gun, or undefined for every other
   *  card. Exposed because Magazine reaches the same window holding an
   *  ammo card that was never in a hand: without this, "use the effect of
   *  the ammo card" would mean re-deriving five cards' effects in a
   *  second place. docs/before-range-attachments-design.md §4 */
  ammoLoad?(mode: DisciplineLevel | null): AmmoLoad | undefined;
  /** "A vampire can play only one X each round/combat" (p. 32). */
  combatLimit?: "round" | "combat";
  // The same limit scoped to ONE MODE ("only one at superior each combat",
  // Terror Frenzy; "…each round", Sideslip) is read by the card's own
  // enumerator from `CombatFrame.playedHistory`, per VAMPIRE (wave 130).
  /** Printed type includes Reaction — set from `spec.cardType`, the
   *  counterpart of `isCombatCard`. Which type one play is, for an effect
   *  that cancels by type, is `CardPlayFrame.isReaction`.
   *  docs/discipline-filtered-design.md §5 */
  isReactionCard?: boolean;
  /** What this weapon would inflict WITH A REGULAR STRIKE against a
   *  generic opponent [RTR 19980623] — the figure Concealed Weapon's
   *  "cannot inflict 4 or more damage / aggravated damage" is measured
   *  against, and the only question anyone asks a weapon card that is
   *  still in a HAND. Denormalized here rather than looked up in the
   *  spec, because the asker holds a `CardHandler` and nothing else, and
   *  a card can become a weapon without being an equipment card.
   *  docs/armed-mid-combat-design.md §4 */
  /**
   * The weapon's own STRIKE, for a card that says "or use a melee/ranged
   * weapon strike at +N damage". `damage: null` means strength-based, which is
   * what every melee weapon in the pool is; a gun carries a number.
   * docs/bigger-strikes-design.md §3
   */
  weaponStrike?: {
    damage: number | null;
    handBonus: number;
    ranged: boolean;
    aggravated: boolean;
    /** "If more than N damage is inflicted … that vampire is sent to
     *  torpor" (Wooden Stake). docs/brujah-antitribu-design.md §10.4 */
    torporOverDamage?: number;
    /** "Damage inflicted on a Kiasyd by this weapon is aggravated" (Poker).
     *  docs/sabbat-clans-design.md §8 */
    aggravatedVsClan?: string;
    /** "If all of the damage done by this strike is prevented by a card or
     *  cards that require Fortitude, burn this weapon after strike
     *  resolution" (Poker). */
    burnsIfPreventedBy?: string;
    /** "Only usable by Brujah antitribu" (Sword of Judgment): another
     *  clan's minion may carry it but not strike with it, by a card that
     *  says "use a melee weapon strike" either. */
    usableByClan?: string;
    /** "This strike is both a hand strike and a melee weapon strike"
     *  (Bundi). docs/brujah-camarilla-design.md §13.3 */
    handStrike?: boolean;
    /** "This weapon can be used to strike only once each round" (or each
     *  combat), whichever card uses its strike. Asked in `weaponSpent`. */
    usableOnce?: "combat" | "round";
    /** The strike that only the superior version adds: "or strike: 1R
     *  damage" (Tinglestripe). Asked in `weaponAlsoStrike`. */
    superiorDamage?: number;
    /** The second strike that the weapon always has (Kerrie). "All weapons
     *  that provide ranged strikes are considered 'ranged weapons'"
     *  [LSJ 20060825]. docs/laibon-design.md §2, K5 */
    alternate?: AlternateStrike;
    /** "Strike: Send the opposing vampire to torpor. This card is
     *  transferred to that vampire" (Rowan Ring). It inflicts no damage, so
     *  "adding damage to the Ring strike will not deal damage"
     *  [RTR 19960221]. When it can be used: `torporWeaponUsable`. */
    sendsToTorpor?: true;
  };
  /** This card's own ranged strike, one that's no weapon's (Laika, Aurora,
   *  Luca, Leopold). May it be taken: `ownStrikeOpen`.
   *  docs/lasombra-design.md §8.6 */
  ownStrike?: OwnStrike;
  weaponProfile?: {
    /** Strength and other bonuses are NOT counted [LSJ 20020821]
     *  [LSJ 20020904], so a strength-based weapon is measured off the
     *  base 1 strength every minion has. A strike that ends combat
     *  inflicts nothing. */
    damage: number;
    /** PRINTED and unconditional only: Poker's aggravated damage against
     *  Kiasyd is conditional and does not count [LSJ 20020729]. */
    aggravated: boolean;
    /**
     * Does this weapon's strike REACH at long range (p. 30)?
     *
     * The thing a minion standing at long range most needs to know about
     * what it is holding. Without it the policy could only tell that a
     * bare hand strike does NOT reach, and preferred a gun by process of
     * elimination rather than because the gun works
     * (docs/ai-combat-range-design.md §5.1).
     */
    ranged: boolean;
  };
  /** Does this MODE restrict the opposing minion's CHOICE OF STRIKES?
   *  Answered centrally in `compileSpec` and stamped onto
   *  `CardPlayFrame.restrictsStrikeChoice` at push, so Groundfighting
   *  never reads another card's spec.
   *  docs/cancel-in-combat-design.md §3 */
  restrictsStrikeChoice?(
    mode: DisciplineLevel | null,
    variant?: string,
  ): "strikes" | "equipment" | null;
  /** Does this MODE declare a strike? Answered centrally in `compileSpec`
   *  from the mode's combat window, the same test `costTypes` uses to
   *  label a mode "strike". Stamped onto `CardPlayFrame.isStrike` at push
   *  so no card reads another card's spec.
   *  docs/vozhd-allies-design.md §5 */
  isStrikeCard?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** Does this mode CHOOSE the minion's strike? Narrower than
   *  `isStrikeCard`, whose window an additional strike and an aim share: a
   *  minion whose strike is already chosen by a strike card's maneuver may
   *  still play those. docs/lasombra-design.md §8.5 */
  setsStrike?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** Is this mode's replacement drawn once the card has resolved, because
   *  its own effect reaches that draw (Infernal Pursuit superior)? Per
   *  MODE, so not a `delayedReplace` value.
   *  docs/brujah-camarilla-design.md §14.4 */
  replacesOnResolve?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** Printed keywords ("Grapple.", "Aim.") — neither a card type nor a
   *  Discipline. Answered centrally in `compileSpec` and stamped onto
   *  `CardPlayFrame.keywords` at push, so a card filtering on one never
   *  reads another card's spec. docs/weapon-riders-design.md §5 */
  cardKeywords?(): string[];
  /** A master trophy (p. 9): what it does once on a vampire. Read by the
   *  engine's Red List award (`awardTrophy`), which puts it there from a
   *  library, ash heap or hand, or moves an unawarded one already in play.
   *  docs/hand-play-design.md §9.7 */
  trophy?(entry?: PermanentInPlay): {
    statics: PermanentStatics;
    tags: string[];
    counters?: number;
    costSource?: PermanentCostSource;
    maxPerVampire?: number;
    /** Trophy: Progeny: it becomes a vampire instead (spec.ts `trophy`). */
    becomesVampire?: { capacity: number; blood: number };
  };
  /** "When this card is moved to a vampire …" (Trophy: Chosen): fired
   *  after a trophy is awarded, by either path. */
  onTrophyAwarded?(entry: PermanentInPlay, bearer: MinionId, ops: EngineOps): void;
  /** Equipment: played as an equip action; attaches on success. */
  isEquipment?: boolean;
  /** "A minion can have only one \<X\>": the built `exclusiveKey`, for a
   *  reader that moves a card already in play (Nod) and so cannot tell the
   *  key from the entry's other tags. docs/brujah-camarilla-design.md §10 */
  exclusiveKey?: string;
  /** Retainer: played as an employ retainer action (undirected, +1
   *  stealth, p. 22); attaches to the acting minion with life on success. */
  isRetainer?: boolean;
  /** "Put Charnas on a MINION": the bearer is `params.target`, chosen at
   *  announcement, rather than the actor. docs/first-blood-tremere-design.md */
  employOnTarget?: boolean;
  /** "If the employer is about to be burned, their controller can put
   *  Charnas on another minion" — `burnMinion` sets this card aside and
   *  raises the `moveOffBurned` choice instead of burning it. */
  movesOffBurningBearer?: boolean;
  /** Ally: played as a recruit ally action (undirected, +1 stealth,
   *  p. 22); becomes a minion with life on success, cannot act this turn. */
  isAlly?: boolean;
  /** Political action card: success calls a referendum (p. 24, p. 27). */
  isPoliticalAction?: boolean;
  /** An action card that calls the referendum of ANOTHER card, chosen as it's
   *  played (`CALLS`, Charming Lobby). Its action is a political action, but
   *  the card isn't a "political action card" [ANK 20220704] [LSJ 20050407],
   *  so `isPoliticalAction` stays off and nothing that asks for one finds it.
   *  This is what the card adds to that referendum, run as it opens. */
  callsReferendum?(frame: ReferendumFrame, mode: DisciplineLevel | null, ops: EngineOps): void;
  /** The referendums that this card IN PLAY lets `ctx.callingFor` call, for a
   *  card that calls one "allowed by an effect in play". The political half
   *  of `actionOptions`, without the gates of an action of its own. */
  referendumOptions?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ctx: PlayContext,
  ): LegalOption[];
  /** …and that referendum was called: "once each turn, a Sabbat vampire can
   *  call a referendum" (Black Forest Base) is spent. */
  noteReferendumCalled?(entry: PermanentInPlay): void;
  /**
   * Which way this card's referendum moves POOL — "burn", "gain", or
   * "other" for the many that move minions, cards or titles instead.
   *
   * Declared by the spec's referendum primitive and carried onto the
   * frame when the referendum is pushed, so an agent deciding how to vote
   * can tell a burn from a gift (docs/ai-referendum-view-design.md §5).
   * Absent for a bespoke handler with no referendum primitive, which
   * reads as "unknown" and must NOT be read as "other".
   */
  referendumEffect?: "burn" | "gain" | "other";
  /** Which terms key names the seats that lose pool and which names those
   *  that gain it. Absent where the terms name no seats — most
   *  pool-moving referendums charge the table from the BOARD instead.
   *  `alsoLose` is a second loss on top of `losers`: the share that every
   *  Methuselah pays (Screw the Masquerade!). */
  referendumSeats?: {
    losers?: { key: string; each?: number };
    alsoLose?: { key: string; each?: number };
    gainers?: { key: string; each?: number };
  };
  /** Which combatant this frenzy mode is used ON: true when its effects
   *  reach across at the other combatant (Terror Frenzy), false for a
   *  self-buff (Rage of Apedemak). Derived from the mode's own effects by
   *  `frenzyTargetSide`, so a new frenzy card classifies itself, and
   *  denormalized onto `CardPlayFrame.frenzyOnOpponent` at push time so a
   *  cancel effect never reads another card's spec.
   *  docs/round-recurring-combat-design.md §6 */
  frenzyTargetsOpponent?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** "Their controller can burn N pool to CANCEL this card as it is
   *  played" (Golconda: Inner Peace; True Love's Face superior).
   *
   *  Answered at PUSH time and stamped onto `CardPlayFrame.payToCancel`,
   *  because who may pay depends on what this particular play targets —
   *  the option's own params. Returning null means nobody may.
   *  docs/cross-table-masters-design.md §2 */
  payToCancelFor?(
    state: GameState,
    seat: SeatId,
    params: Record<string, string>,
    /** The mode played: a cancel price can vary by level (Crocodile's
     *  Tongue). */
    mode?: DisciplineLevel | null,
  ): NonNullable<CardPlayFrame["payToCancel"]> | null;
  /** This mode, played, is a card that CANCELS the card whose as-played
   *  window it is played in (p. 7 — the only other thing allowed there is a
   *  wake). Stamped on the frame as `cancels`; Dark Influences' shield reads
   *  it, and `cancelPendingCard` throws for a resolving card that cancels
   *  without declaring it. docs/out-of-turn-cancels-design.md §4 */
  cancelsAsPlayed?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** This mode is played "as the action is announced". Such a card does
   *  NOT close the as-announced window for the next one; a "regular"
   *  action modifier or reaction does [ANK 20190425]. Answered centrally
   *  by `compileSpec` from `onlyAsAnnounced`/`asUndeadRecruit`; a bespoke
   *  handler declares it. docs/as-announced-design.md */
  playedAsAnnounced?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** "The next card played that would cancel another Methuselah's minion
   *  card as it is played is canceled … and this card is burned instead"
   *  (Dark Influences) — answered by the engine as that card is pushed. */
  cancelShield?: boolean;
  /** Frenzy keyword (p. 32) — a hook for cancel/immunity effects. Per mode:
   *  the word can head one line of a card (superior Deep Song). */
  isFrenzy?(mode: DisciplineLevel | null, variant?: string): boolean;
  /** KRCG abbreviations of the Disciplines the given mode requires —
   *  the enabling query for every "cards requiring X" effect. Added
   *  centrally by `compileSpec`, so every spec-compiled card has it; the
   *  engine calls it once when it pushes the card's frame and caches the
   *  answer on `CardPlayFrame.requires`.
   *  docs/discipline-filtered-design.md §2 */
  requiresDisciplines?(mode: DisciplineLevel | null, variant?: string): string[];
  /** Every Discipline on the card. "In the hand, library, or ash heap, the
   *  card is considered to require any and/or all Disciplines listed on it"
   *  [LSJ 20011204-3] [PIB 20130704], so this is the question for a card that
   *  isn't being played (Reliquary: Biague). Added centrally by
   *  `compileSpec`; ask it through `disciplinesListedOn`. */
  disciplinesListed?: string[];
  /** The Disciplines that `actor` plays the given mode with. It differs from
   *  `requiresDisciplines` for a card that takes any of several: "a
   *  multi-Disciplines card counts as requiring the Discipline(s) being used"
   *  [LSJ 20011204-3] [PIB 20130704]. Added centrally by `compileSpec`; a
   *  handler without it answers with `requiresDisciplines`.
   *  docs/laibon-design.md §2, K2 */
  disciplinesUsed?(actor: MinionState, mode: DisciplineLevel | null, variant?: string): string[];
  /** Every printed type this card counts as for a `PlayCostMod`, plus
   *  "strike" when the chosen mode sets a strike. Added centrally by
   *  `compileSpec` from `spec.cardType`, so no card author maintains it.
   *  docs/play-cost-design.md §2 */
  costTypes?(mode: DisciplineLevel | null, variant?: string): PlayCostCardType[];
  /** The chosen X of a combat card whose printed blood cost is X (Hidden
   *  Strength): part of the price, so every play-cost modifier reaches it.
   *  Absent where X is only burned by the card's effect.
   *  docs/tzimisce-design.md §1, wave E2 */
  printedXBlood?(mode: DisciplineLevel | null, params: Record<string, string>): number;
  /** What playing this MODE would do, in families — the summary every
   *  `playCard` option carries (docs/richer-options-design.md §5). Added
   *  centrally by `compileSpec` from the mode's own effects, so no card
   *  author maintains it, and defaulted by `backfillCentralQueries` for a
   *  hand-rolled handler — which is the gap that left `costTypes`
   *  undefined on Blood Doll and .44 Magnum.
   *
   *  Per MODE, because the answer differs by mode: a handler-level lookup
   *  cannot answer a question whose answer differs by mode (the Wall of
   *  Filth bug, docs/combat-attachments-design.md §3). */
  playEffects?(mode: DisciplineLevel | null, variant?: string): PlayEffect[];
  /** Clans this card's "Requires a …" line names, if any — the clan
   *  sibling of `requiresDisciplines`, added centrally by `compileSpec`
   *  from `spec.requiresClan` for the same reason: a hand-rolled handler
   *  that answers `undefined` fails a filter silently (Secure Haven vs
   *  Blood Doll). Read by "after a successful action requiring Hecata or
   *  [obl]" (Cappadocian Crypt). docs/blood-locations-design.md §5 */
  requiresClans?(): string[];
  /** Sects this card requires ("Requires an Anarch"). The sibling of
   *  requiresClans; a hand-rolled handler answering undefined would fail
   *  a filter silently, so backfillCentralQueries supplies a default. */
  requiresSects?(): string[];
  /** The titles that this card names in its requirement ("requires a prince
   *  or justicar"). Central, like its siblings. Read by a vampire that pays
   *  to meet one (Matteus). docs/sabbat-clans-design.md §8 */
  requiresTitles?(): VampireTitle[];
  /** Can only a titled vampire call this card's referendum: the one that the
   *  card calls from hand, or the one that it grants once it's in play? Read
   *  once, as the referendum opens (`ReferendumFrame.requiresTitledCaller`).
   *  docs/sabbat-clans-design.md §8 */
  referendumRequiresTitle?(fromCardInPlay: boolean): boolean;
  /** Does this card do something for `m` that it does only for a minion of
   *  `sect`? In the HAND: "requires an Anarch", with every other printed
   *  requirement met by `m`. In PLAY: a clause that names the sect ("lock
   *  to give an Anarch you control +1 stealth"). Asked to say what a sect
   *  change is worth (`sectGain` on the Become Anarch option), never
   *  whether a play is legal. docs/anarchs-design.md §8.2 */
  worksForSect?(m: MinionState, sect: Sect, zone: "hand" | "play"): boolean;
  /** Would this card do nothing once it's on `m`? "This Sabbat vampire gets
   *  …" on Mata Hari, who can play the card but isn't one, or a title that
   *  doesn't fit the vampire's sect. It says what a play is worth (`idle` on
   *  the option), never whether it's legal. docs/red-list-design.md §8 */
  idleOn?(m: MinionState, state: GameState): boolean;
  /** Title-granting political action (Malkavian/Toreador Justicar, Cardinal
   *  Benediction): its card is held aside until the referendum resolves —
   *  attached to the chosen vampire on a pass, burned on a fail. */
  isTitleGrant?: boolean;
  /** "Do not burn this card at action resolution — the referendum decides
   *  what becomes of it." True for title grants (attached on a pass) and
   *  for a political action that puts itself in play on a pass (War of
   *  Ages). This is what the two engine sites were really asking when
   *  they read `isTitleGrant`. docs/pool-drain-design.md §6 */
  holdsCardForReferendum?: boolean;
  /** Seed per-seat bonus votes when the referendum is created, before
   *  polling ("each Malkavian gets +1 vote", p. 28). */
  referendumSetup?(frame: ReferendumFrame, state: GameState): void;
  /** Action card that, on success, attaches its own card to the acting
   *  vampire as a persistent static (Heart of the City, Preternatural
   *  Strength). Mode-aware (basic vs superior bonus), and **null for a
   *  mode that does not attach** — a card can carry the clause on one
   *  printed version only (Biothaumaturgic Experiment), and the other
   *  version must go to the ash heap like any other action card. */
  attachOnSuccess?(mode: DisciplineLevel | null): {
    statics: PermanentStatics;
    tags: string[];
    /** "…LOCKED" (Rutor's Hand). */
    locked?: boolean;
    /** "…they become Anarch" (Go Anarch): a change of the actual sect
     *  [LSJ 20100811], made before the card lands, so the card's own
     *  `burnOnSectChange` isn't set off by it. docs/hand-play-design.md §13.12 */
    becomesSect?: Sect;
    /** True when the card names its OWN bearer ("put this card on a
     *  minion you control"), so `params.target` is that bearer. False —
     *  the default — means "put this card on THIS vampire", and
     *  `params.target` belongs to some other clause of the same card
     *  (Tier of Souls' steal target).
     *  docs/action-attachments-design.md §9 */
    bearerFromTarget?: boolean;
    /** The chosen bearer's printed terms, asked again as the card lands: if
     *  they no longer hold, the card has nowhere to go and burns
     *  [LSJ 20070411]. docs/lasombra-design.md §8.9 */
    bearerStillOk?: (actor: MinionState, bearer: MinionState) => boolean;
    /** "…to represent the unique Anarch title of Baron of Boston"
     *  (Fee Stake) — the title the bearer holds while the card is on
     *  them, and the CITY it contests on. docs/fee-stake-design.md §2 */
    grantsTitle?: VampireTitle;
    grantsTitleCity?: string;
  } | null;
  /**
   * Action card that, on success, puts its own card into play as a
   * seat-level permanent with N counters (Under Siege and the counter
   * actions), instead of being burned.
   *
   * NULL when the mode that was actually played does NOT do this. A card
   * may put itself in play on one mode and not the other (Revelations),
   * and the handler is registered if ANY mode does — so the answer has to
   * be per mode or the other mode silently leaves a permanent behind.
   */
  putsInPlayOnSuccess?(
    mode: DisciplineLevel | null,
    params?: Record<string, string>,
  ): {
    counters?: number;
    /** "Choose a vampire and put this card in play" (Distant Friend) — the
     *  vampire chosen at announcement, read from `params`. */
    chosenMinion?: MinionId;
    /** "Choose X minions and put this card in play" (Bloodlust). */
    chosenMinions?: MinionId[];
    tags: string[];
    /** Statics the card grants while it sits there ("your prey plays with
     *  an open hand", Revelations superior). Hard-coded empty until
     *  2026-09-02, which was invisible while all ten users had none. */
    statics?: PermanentStatics;
    /** What it does for the minions it names while it sits there ("All
     *  Kiasyd and changeling allies get +1 bleed", Song of Pan). */
    auras?: PermanentAura[];
    /** "Put this card in play, LOCKED" (Gather) — so its own ability
     *  cannot be used until it unlocks, which is the turn's delay the card
     *  is paying for. docs/uncontrolled-graduation-design.md §3 */
    locked?: boolean;
  } | null;
  /** Referendum step 1: the caller's term choices (p. 27). Empty/absent
   *  means the referendum has no terms and goes straight to polling. */
  referendumTerms?(frame: ReferendumFrame, state: GameState): LegalOption[];
  /** The terms are whole and polling is about to begin: "the chosen minion's
   *  controller gets 2 additional votes…" (Trumped-Up Charges).
   *  `referendumSetup` runs before there are terms to read.
   *  docs/red-list-design.md §8 */
  onTermsChosen?(frame: ReferendumFrame, ops: EngineOps): void;
  /** Referendum step 3: apply the card's effects after the referendum
   *  passes. Failed referendums never call this. */
  applyReferendum?(frame: ReferendumFrame, ops: EngineOps): void;
  /**
   * The other half of step 3: apply the CALLING card's effects after its
   * referendum FAILED ("If this referendum fails, the acting vampire
   * burns 1 blood" — The Final Nights).
   *
   * `onReferendumLost` cannot serve: it iterates cards in play, and the
   * calling card has already gone to the ash heap. This is called on the
   * calling card's own handler, the mirror of `applyReferendum`, and only
   * for a referendum that RESOLVED — a cancelled one never reaches here,
   * which is what "if this referendum fails" means
   * (docs/abstain-gate-design.md).
   */
  applyReferendumFailed?(frame: ReferendumFrame, ops: EngineOps): void;
  /** Statics/tags this card carries while in play (denormalized onto the
   *  PermanentInPlay entry at entry time). */
  permanentStatics?: PermanentStatics;
  permanentTags?: string[];
  /**
   * "This Gangrel can play these cards AS IF FROM YOUR HAND" — this card
   * in play holds a store (`entry.stored`) whose cards are playable.
   *
   * Read by the engine's ONE hand-play enumerator and by `playCard`, so a
   * stored card is offered in every window its own handler would offer it
   * in and plays by exactly the ordinary rules. The pile is the only
   * difference, and the one consequence of it is that a card that was
   * never in hand is never REPLACED. docs/store-plays-design.md §2
   */
  /** "Only one \<name\> may be played in a game" (Lupine Assault, Reality
   *  Mirror and the wave-61 referendums) — the name to look for in the event
   *  log. Read by the engine's ONE hand-play enumerator, because the flag was
   *  honoured by the political-action compiler alone and a master carrying it
   *  could be played twice. docs/hand-churn-design.md §4 */
  oncePerGameName?: string;
  /** "Only one Instability may be played each turn" (`table`) and "YOU may
   *  play only one Patronage per turn" (`seat`): the name to look for among
   *  this turn's plays. Read beside `oncePerGameName`, so it holds for every
   *  card type. docs/sabbat-clans-design.md §8 */
  oncePerTurnName?: { name: string; per: "table" | "seat" };
  storePlay?: {
    /** "THIS Gangrel can play these cards": the bearer and nobody else. */
    bearerOnly?: boolean;
    /** "TZIMISCE you control can play cards from this location." */
    clan?: string;
    /** "Burn this card if it has no cards on it" — checked as the store
     *  shrinks, and playing out of it is a way for it to shrink. */
    burnWhenEmpty?: boolean;
  };
  /** Mode-aware entry payload for retainers/equipment whose printed
   *  versions differ (Raven Spy [ani]/[ANI] life) — the mode chosen at
   *  announcement fixes which version enters play (p. 22). Falls back to
   *  permanentStatics/permanentTags when absent. */
  /** "Unique." on the printed card — the game-wide keyword, as opposed to
   *  the own-copy check `seatControlsCopy` does. Read by "equip with a
   *  NON-UNIQUE equipment from your hand" (Contraband). */
  isUnique?: boolean;
  /** "…from your hand (requirements and cost apply as normal)": which
   *  printed versions of this card the given minion could bring into
   *  play, requirements included — empty when they could not. Answered
   *  centrally in `compileSpec`, for the same reason as `costTypes`: the
   *  card doing the asking has no reference to this card's spec.
   *  docs/play-from-hand-design.md §7
   *
   *  `playedNormally` is for a caller that means a play from hand and not
   *  another card's effect, where "as if she were" counts too (Mata Hari,
   *  Gem Ghastly) [LSJ 20050119]. */
  modesPlayableBy?(
    minion: MinionState,
    ignoreRequirements?: boolean,
    playedNormally?: boolean,
  ): Array<DisciplineLevel | null>;
  permanentEntry?(mode: DisciplineLevel | null): {
    statics: PermanentStatics;
    tags: string[];
    life?: number;
  };
  /** A master's printed kinds as it would sit in play ("location",
   *  "haven"): its tags and its exclusivity key. Asked by a search that
   *  names them (Goblinism), since a master carries no `permanentTags`.
   *  docs/hand-play-design.md §12.10.2 question 11 */
  masterTags?(): string[];
  /** Could `seat` put this master on `bearer`, by every term it prints about
   *  who may have it? Asked when it changes hands: "can't steal a Discipline
   *  that could not be played on the stealing vampire" [LSJ 20011205-2]
   *  (Absorb the Mind). docs/lasombra-design.md §8.7 */
  couldBePutOn?(state: GameState, seat: SeatId, bearer: MinionId): boolean;
  /** A plain master put in play from a pile (Bindusara, Goblinism): no
   *  counters, aura, title, payout, controller requirement or Discipline,
   *  and on a minion only where it goes on one of its controller's own.
   *  Null when it can't go on `bearer`. Absent on any other card, which
   *  `playCardFromHand` then can't place. docs/hand-play-design.md
   *  §12.10.2 question 11 */
  masterEntry?(state: GameState, seat: SeatId, bearer: MinionState): {
    statics: PermanentStatics;
    tags: string[];
    attaches: boolean;
  } | null;
  /** Ally stats entering play (mode-aware for the same reason), plus the
   *  self-attached entry carrying the ally's own card text (statics and
   *  abilities reuse the permanent machinery). */
  /** This card is a VAMPIRE (a crypt card), not a library card. */
  isCryptCard?: boolean;
  /** A played copy is removed from the game instead of filed in the ash
   *  heap, on every outcome (Reinforcements). Read in `emit` and in the
   *  cancel branch. docs/brujah-antitribu-design.md §8.3 */
  removedFromGameAfterPlay?: boolean;
  /** What a crypt card's own text puts on its vampire, as a self-attached
   *  entry — the ally treatment (`allyEntry` below), which is what lets
   *  the whole `permanent` vocabulary reach crypt abilities without a
   *  second set of rules. A vampire with a bare sect/title line has no
   *  spec at all and gets no entry (docs/crypt-plan.md §2). */
  /** The self-attached entry a crypt card puts on its vampire. `aura` is
   *  "Baali get +1 bleed when bleeding you" (Hektor): it used to be
   *  dropped here, so no crypt card could carry one (§7.3). */
  cryptEntry?(): { statics: PermanentStatics; tags: string[]; aura?: PermanentAura };
  /** An ADVANCED vampire that can merge (p. 37), with what its [MERGED]
   *  line gives as traits: a sect, a title with its city, and Discipline
   *  levels. Empty for a card with no such line. Absent on one whose merge
   *  can't be played, which then isn't offered one (`mergePartner`).
   *  docs/anarchs-design.md §8.8, docs/hand-play-merge-design.md §2 */
  merged?: { sect?: Sect; title?: VampireTitle; city?: string; disciplines?: Record<string, MergedLevel> };
  allyEntry?(mode: DisciplineLevel | null): {
    life: number;
    strength: number;
    bleed: number;
    statics: PermanentStatics;
    tags: string[];
    /** "This ally can play cards requiring basic Animalism as a vampire"
     *  (p. 11) — the enumerators read `disciplinesOf`, never `m.kind`, so
     *  the whole rule is these levels on the ally's MinionState.
     *  docs/vozhd-allies-design.md §3 */
    disciplines?: Record<string, DisciplineLevel>;
    /** "This ally can perform actions the turn it is recruited" (Spectral
     *  Servitor) — the one exemption from p. 22 in the pool. */
    actsWhenRecruited?: boolean;
  };
  /** "Put this card in play. It becomes a 1-capacity (non-unique) vampire"
   *  (Waters of Duat, Childe of the Revolution). Returns what the token
   *  should be; the ACTING minion is passed because one of the two reads
   *  its clan ("…of the same clan as the acting vampire").
   *  docs/token-vampire-design.md §2 */
  becomesVampireOnSuccess?(
    mode: DisciplineLevel | null,
    actor: MinionState | null,
  ): {
    capacity: number;
    clan: string | null;
    sect: Sect | null;
    disciplines?: Record<string, "basic" | "superior">;
    cannotActThisTurn?: boolean;
  } | null;
  /** Automatic (non-optional) card text that runs during the controller's
   *  unlock phase ("If Double Deuce has 2 or fewer life…, he gains 1
   *  life") — no decision, so it is a hook, not an ability. */
  onControllerUnlock?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ops: EngineOps,
  ): void;
  /** Automatic card text during *any* Methuselah's unlock phase, fired for
   *  every in-play card with the unlocking seat (Constant Revolution /
   *  Smiling Jack: "during each other Methuselah's unlock phase, that
   *  Methuselah burns … per counter"). */
  onAnyUnlock?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    unlockingSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** "After your prey is ousted, burn this card" (War of Ages, Augury of
   *  Doom). Fired for every card in play **before** the `Ousted` event:
   *  "your prey" is an adjacency relation and the oust rewrites it, so
   *  this is the only moment `preyOf(owner.seat)` still names the seat
   *  going out. docs/pool-drain-design.md §5 */
  onSeatOusted?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    oustedSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** A Methuselah successfully WITHDREW (p. 38) — not an oust, so
   *  `onSeatOusted` does not fire and "after your prey is ousted" stays
   *  silent. Gambit Accepted is the reader: "if the controller of a Gambit
   *  in play withdraws, his or her predator gets a VP from the Gambit"
   *  [RTR 20040501]. Fired before the `Withdrew` event, while "your
   *  predator" still names a neighbour. docs/victory-points-design.md §3 */
  onSeatWithdrew?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    withdrawingSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** A card was CANCELED as played, after it was filed in its player's ash
   *  heap (p. 16). "If a card named Golconda: Inner Peace you play is
   *  canceled, …" (Victor Donaldson). Fired over `allEntries()`, so a
   *  crypt ability hears it. docs/first-blood-ventrue-design.md §1 */
  onCardCanceled?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      seat: SeatId;
      cardId: CardInstanceId;
      cardName: string;
      /** The minion that played it, if any (Johannes Castelein). */
      minion: MinionId | null;
      /** It is a political action card. */
      political: boolean;
      /** The Methuselah who cancelled it; absent for the engine's own
       *  shields. docs/keepers-of-tradition-design.md §2 */
      by?: SeatId;
    },
    ops: EngineOps,
  ): void;
  /** "At the end of the game, if you have not been ousted, …" (Gambit
   *  Accepted) — fired once for every card in play before `GameEnded`,
   *  however the game ends. docs/victory-points-design.md §3 */
  onGameEnd?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ops: EngineOps,
  ): void;
  /** "You gain any victory point gained by that Methuselah instead of
   *  them" (Life Boon). Asked by `gainVictoryPoint`, the one place a point
   *  is awarded, for every card in play; a card answering true has taken
   *  the point, and the award is made to its controller instead.
   *  `beingOusted` is the set of seats leaving in the oust that earned the
   *  point — "until you are BEING ousted". docs/victory-points-design.md §4 */
  claimsVictoryPoint?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    gainer: SeatId,
    beingOusted: readonly SeatId[],
    state: GameState,
  ): boolean;
  /** Automatic card text triggered by a successful bleed (Alamut: "after an
   *  Assamite you control successfully bleeds a Methuselah, put the pool
   *  lost on this card"). Fired for every in-play card after a bleed of 1+. */
  onBleedSuccess?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { actingMinion: MinionId; actingSeat: SeatId; target: SeatId; amount: number },
    ops: EngineOps,
  ): void;
  /** A minion has performed an action, whatever its result: "after a vampire
   *  … performs an action" (Forward Momentum). Fired just before
   *  `onActionResolved`, and also for an action that `cancelAction` stopped,
   *  which "was still taken" [ANK 20210124] though it never resolved
   *  [ANK 20211015]. `canceled` says that no after-resolution window
   *  follows. docs/anarchs-design.md §8.7 */
  onActionPerformed?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      actionId: ActionId;
      success: boolean;
      canceled: boolean;
      acting: MinionId;
      actingSeat: SeatId;
      actionKind: ActionKind;
    },
    ops: EngineOps,
  ): void;
  /** An action has just resolved, successfully or not (the archetypes —
   *  docs/archetypes-design.md §2). Fired at the `ActionResolved` emit,
   *  with the action frame still on the stack, so `ops.action()` still
   *  reads its `played` list — which is how Dabbler and Perfectionist see
   *  what was played during it. */
  onActionResolved?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      actionId: ActionId;
      success: boolean;
      acting: MinionId;
      actingSeat: SeatId;
      /** What KIND of action just resolved — "bleed", "hunt", "cardEffect"…
       *  It was always on the frame and simply never passed on; Forward
       *  Momentum needs to tell a bleed from anything else without a second
       *  lookup (docs/path-cards-design.md §5). */
      actionKind: ActionKind;
    },
    ops: EngineOps,
  ): void;
  /** A combat has begun, its frame just pushed: "When Michael enters
   *  combat, you may draw 1 card" (docs/hand-play-design.md §12.4). Fired
   *  for every card in play, from a block's combat and a rush's alike. A
   *  hook may raise a choice, which sits above the combat frame and is
   *  asked first; it is not a combat step. */
  onCombatBegan?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { acting: MinionId; opposing: MinionId },
    ops: EngineOps,
  ): void;
  /** A combat is complete: its last End of Round step has closed, and no
   *  after-combat effect has happened yet. Its frame is still on the stack,
   *  so this may raise a choice (Akram's rematch). Called once a combat.
   *  docs/brujah-camarilla-design.md §14.2 */
  onCombatEnding?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    cf: CombatFrame,
    ops: EngineOps,
  ): void;
  /** An action has ended, successful or not: "burn this vampire at the end
   *  of the current action or combat" (Vicissitude Poisoning). Its frame is
   *  off the stack, and a combat that it queued hasn't started.
   *  docs/lasombra-design.md §8.11 */
  onActionEnded?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ops: EngineOps,
  ): void;
  /** A combat has ended (Monster). The `CombatEnded` event carries only
   *  the round count, so the combatants come from the frame, read before
   *  it pops. */
  onCombatEnded?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      acting: MinionId;
      opposing: MinionId;
      rounds: number;
      /** Strike NAMES whose resolution burned a combatant — "if the
       *  opposing vampire is burned during this weapon's strike
       *  resolution" (Sword of the Archangel).
       *  docs/weapon-riders-design.md §6 */
      burnedByStrike: string[];
      /** The minion whose successful ACTION started this combat — a rush
       *  (Bravo: "successfully performs an action to enter combat with
       *  another"). Null for a block's combat and for one a card queued.
       *  docs/archetypes-design.md §7 */
      rushBy: MinionId | null;
      /** Combatants that left the ready region DURING the combat, burned
       *  or sent straight to torpor (Sociopath). One still GOING to torpor
       *  is not here: it arrives after the combat, through `onCombatLeave`.
       *  `by` is the combatant whose strike did it, else null.
       *  docs/archetypes-design.md §7 */
      leftReady: { minion: MinionId; by: MinionId | null }[];
    },
    ops: EngineOps,
  ): void;
  /** A strike has RESOLVED — one per side whose strike resolved, fired
   *  before any damage (Creep Show: "when a minion opposing this vampire in
   *  combat dodges or ends combat as a strike"). A "combat ends" strike
   *  resolves before everything else, so on that branch only the combat-ends
   *  strikes are reported. Mid-resolution: automatic effects only, never a
   *  choice. docs/archetypes-design.md §7 */
  onStrikeResolved?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { striker: MinionId; opposing: MinionId; strike: Strike },
    ops: EngineOps,
  ): void;
  /** A block has been DECLARED — before the attempt resolves (Rebel's
   *  "before block resolution", so it fires whether the block succeeds or
   *  fails). */
  onBlockDeclared?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { actionId: ActionId; blocker: MinionId; acting: MinionId; actingSeat: SeatId },
    ops: EngineOps,
  ): void;
  /** A card on the hunting vampire that has a say in where the blood goes
   *  ("if she hunts, you may move 1 of the blood she gains to your pool",
   *  Rabbat). Asked once, as the hunt is about to succeed and with blood to
   *  gain. docs/red-list-design.md §8 */
  beforeHuntPays?(entry: PermanentInPlay, af: ActionFrame, ops: EngineOps): void;
  /** Automatic card text triggered by a successful hunt — the mirror of
   *  onBleedSuccess ("You can lock this card after an Anarch successfully
   *  hunts to add 1 blood to that Anarch", The Anarch Free Press). Fired
   *  from the hunt branch of action resolution, which a blocked hunt never
   *  reaches, so arriving here IS the success. */
  onHuntSuccess?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { actingMinion: MinionId; actingSeat: SeatId },
    ops: EngineOps,
  ): void;
  /** A combatant left the ready region (torpor/burned) during combat (Dead
   *  Pool: "after a vampire in combat with a Lasombra you control leaves
   *  the ready region…"). `other` is the surviving combatant; `by` is the
   *  combatant whose strike sent it, or null (Sociopath). */
  onCombatLeave?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { leaver: MinionId; other: MinionId; by: MinionId | null },
    ops: EngineOps,
  ): void;
  /** This card's in-play abilities are offered to EVERY Methuselah, not
   *  just its controller ("during any unlock phase, any ready vampire
   *  can…" — Carver's Meat Packing). Off by default: an ability belongs
   *  to the card's controller, and `owner.seat` is always the controller,
   *  so a card that means "you" compares ctx.seat to it. */
  abilityAnySeat?: boolean;
  /**
   * A counter this card put on a Methuselah (`SeatState.counters`), asked
   * in that Methuselah's own unlock phase: what `seat`, who holds `name`,
   * may do with it now. The card may have left play, so this is asked by
   * the counter's card name, not of a card in play. Each option is a
   * `useAbility` whose `source` is `seatCounter:<name>`, applied by
   * `useSeatCounter`. docs/hand-play-design.md §13.2
   */
  seatCounterOptions?(seat: SeatId, name: string, ctx: PlayContext): LegalOption[];
  useSeatCounter?(
    choice: Extract<LegalOption, { kind: "useAbility" }>,
    ops: EngineOps,
  ): void;
  /** What a counter on a Methuselah DOES in their own unlock phase, with no
   *  "may" ("a Methuselah with a target counter chooses …", Deploy the Hand).
   *  Called once a phase, by the counter's card name: when that Methuselah
   *  picks it out of the phase's effects, or as they finish the phase (p. 17).
   *  docs/sabbat-clans-design.md §8 */
  onSeatCounterUnlock?(seat: SeatId, name: string, ops: EngineOps): void;
  /** What this card on a minion DOES in that minion's controller's unlock
   *  phase, with no "may", whoever controls the card ("during his or her
   *  controller's unlock phase, the vampire with this card either burns 1
   *  blood or is burned", Society of Leopold). Called once a phase, at a
   *  moment that the Methuselah picks, as `onSeatCounterUnlock` is (p. 17),
   *  and of the minion that has the card at that moment.
   *  docs/red-list-design.md §8 */
  onBearerUpkeep?(entry: PermanentInPlay, bearer: MinionId, ops: EngineOps): void;
  /** This card's in-play abilities are also offered during the AS-PLAYED
   *  period of another card. p. 7 allows only cancels and wakes there, so
   *  the default is off and only a card that IS a cancel opts in
   *  (Meditative Grove). docs/blood-locations-design.md §6 */
  abilityInAsPlayed?: boolean;
  /** This card's in-play abilities are also offered between two actions of
   *  another Methuselah's minion phase (`turn.betweenActions`), which no
   *  printed phase or window names. Off by default, so a table without such a
   *  card never sees that window. docs/red-list-design.md §8 */
  abilityBetweenActions?: boolean;
  /** Actions granted by this card in play ("can enter combat with a
   *  minion as a Ⓓ action") — enumerated in the minion phase for the
   *  entry's controller; announcing goes through
   *  ops.announceEntryAction. */
  actionOptions?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ctx: PlayContext,
  ): LegalOption[];
  useActionOption?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    choice: Extract<LegalOption, { kind: "useEntryAction" }>,
    ops: EngineOps,
  ): void;
  /** A question this card raised (docs/choice-frames-design.md): the
   *  options for the deciding seat, and what the answer does. The engine
   *  adds the decline option for an optional choice and pops the frame
   *  before applying, so `applyChoice` may raise a follow-up question. */
  /** "If you would draw a card from your library, you can draw one of
   *  those cards instead" — may THIS card in play supply a draw right
   *  now? Asked only of cards that already hold stored cards, so a card
   *  answering true costs its controller a decision on each draw; answer
   *  false while the card's own condition fails (Shilmulo Tarot: "while
   *  this Ravnos is ready"). docs/library-search-design.md §6 */
  canRedirectDraw?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    state: GameState,
  ): boolean;
  /** `registry` is a third argument rather than a module global for the
   *  `freshId` reason: anything shared across engines in one process is a
   *  latent bug the moment two games run at once (phase 5's batch AI, and
   *  undo, which is literally two engines). */
  choiceOptions?(
    frame: ChoiceFrame,
    state: GameState,
    registry: HandlerRegistry,
  ): LegalOption[];
  applyChoice?(
    frame: ChoiceFrame,
    choice: Extract<LegalOption, { kind: "answerChoice" }>,
    ops: EngineOps,
  ): void;
  /** A secret choice this card raised has every answer in: the frame has
   *  popped and `SecretRevealed` is logged. docs/malkavian-design.md §15.2 */
  resolveSecret?(frame: SecretFrame, ops: EngineOps): void;
  /** A minion left the ready region — burned or sent to torpor
   *  (docs/granted-rush-design.md §6). Fired *before* the event, so the
   *  leaver is still in play and its controller readable; a card may act
   *  on the strength of "is about to leave" (Priority Contract) or after
   *  the fact (Frontal Assault). Narrower than `onCombatLeave`, which
   *  also needs the other combatant. */
  onLeaveReady?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      minion: MinionId;
      controller: SeatId;
      how: "burned" | "torpor" | "removed";
      /** The combat it is leaving, if it leaves IN combat (Bounty): from
       *  the live combat frame, or the one captured when it went to torpor
       *  through the Minor Boon window. The opponent's SEAT is captured,
       *  not looked up, because the opponent can leave in the same strike
       *  and its controller is still owed. docs/x-cost-investments-design.md §3.2 */
      combat: { opponent: MinionId; opponentSeat: SeatId } | null;
    },
    ops: EngineOps,
  ): void;
  /** A vampire GOING to torpor was kept out (Minor Boon), so it never
   *  left the ready region. `rushBy` is the `rushBy` of the combat it was
   *  going from, else null (Bravo). docs/archetypes-design.md §7.5 */
  onTorporPrevented?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { minion: MinionId; rushBy: MinionId | null },
    ops: EngineOps,
  ): void;
  /** "Each time the attached vampire announces an action, …"
   *  (Slaughtering the Herd) — fired for every card in play from the
   *  single `ActionAnnounced` chokepoint in `applyToFrames`, the same one
   *  `minionActionsThisPhase` and `stealthCharges` use.
   *  docs/taking-actions-design.md §6 */
  onActionAnnounced?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    /** `directedAt`: the minions the action is directed at, so none for an
     *  action on the actor's own side (p. 25). docs/crypt-wave-7.md §1 */
    info: {
      minion: MinionId;
      seat: SeatId;
      target: SeatId | null;
      directedAt: MinionId[];
    },
    ops: EngineOps,
  ): void;
  /** Every Methuselah has passed on blocking and the action has moved to
   *  state C (p. 27 A.4) — the one moment an action is known to be going
   *  through while the block window is already shut. "The next time this
   *  vampire is about to successfully bleed the same Methuselah" (Spying
   *  Mission). Fired from the single A→C transition in `settle`.
   *  docs/last-equipment-modifiers-design.md §6 */
  onBlocksDeclined?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      actionId: ActionId;
      acting: MinionId;
      actingSeat: SeatId;
      actionKind: ActionKind;
      target: SeatId | null;
    },
    ops: EngineOps,
  ): void;
  /** "During your discard phase, your predator takes control of this
   *  card" (The Coven) — the third sibling of `onMasterPhase` and
   *  `onInfluencePhase`, fired for every card in play as a discard phase
   *  begins. docs/cross-table-masters-design.md §4 */
  onDiscardPhase?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    turnSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** "…at the BEGINNING of his or her minion phase" (Faithful Servant) —
   *  the phase-hook family's missing opener. `onMinionPhaseEnd` existed
   *  and `onMasterPhase` / `onInfluencePhase` / `onDiscardPhase` all fire
   *  as their phase OPENS; the minion phase had only a closer.
   *  docs/retainer-upkeep-design.md §1 */
  onMinionPhase?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    turnSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** "After each Methuselah's MINION PHASE ENDS, …" (Thirst) — the fourth
   *  sibling of `onMasterPhase` / `onInfluencePhase` / `onDiscardPhase`,
   *  and the only one that fires as a phase CLOSES rather than opens, so
   *  it can ask what happened during it.
   *  docs/gehenna-events-design.md §2 */
  onMinionPhaseEnd?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    turnSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** "After any Methuselah plays a Gehenna card, …" (Servitor of Irad) —
   *  fired for every card in play as the Gehenna card is played, whoever
   *  played it. docs/hand-churn-design.md §5 */
  onGehennaPlayed?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ops: EngineOps,
  ): void;
  /** "After any Methuselah plays an investment card, …" (Swiss Cut) —
   *  fired for every card in play right after `CardPlayed`, from both play
   *  paths. A cancelled card "is still considered played" (Important
   *  terms, "Cancel a card"), so this fires whatever becomes of it. The
   *  card being played is not in play yet, so it never sees itself.
   *  docs/x-cost-investments-design.md §3.3 */
  onCardPlayed?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      cardId: CardInstanceId;
      name: string;
      seat: SeatId;
      tags: readonly string[];
      /** The chosen level and line, and the play's minion: the minion
       *  that played it, except that a master's or an event's minion names
       *  a target (`cardPlayerGone`). "A vampire plays an action modifier
       *  card requiring …" (Phased Motion Detector) asks all three.
       *  docs/brujah-camarilla-design.md §10 */
      mode: DisciplineLevel | null;
      variant?: string;
      minion: MinionId | null;
    },
    ops: EngineOps,
  ): void;
  /** "AT THE END OF your influence phase, …" (Tomb of Rameses III) — the
   *  fifth sibling, and the second that fires as a phase CLOSES.
   *  docs/uncontrolled-graduation-design.md §4 */
  onInfluencePhaseEnd?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    turnSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** "For each blood counter you TRANSFER to the chosen vampire during your
   *  influence phase, …" (Tomb of Rameses III) — one transfer of one
   *  counter onto `minion`, already applied. §4 */
  onTransferToUncontrolled?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    turnSeat: SeatId,
    minion: MinionId,
    ops: EngineOps,
  ): void;
  /** "Burn this card when this vampire leaves the uncontrolled region"
   *  (Tomb of Rameses III) — read by the engine wherever a vampire leaves
   *  that region, so the clause cannot be missed by one of the ways out. §5 */
  burnWhenLinkedUncontrolledLeaves?: boolean;
  /**
   * A referendum did NOT pass (Cedrick Calhoun). Fired from BOTH paths,
   * because "cancelled or fails" names two outcomes the engine
   * deliberately keeps apart (docs/abstain-gate-design.md): a cancelled
   * referendum never resolves and emits no `ReferendumResolved` at all,
   * while a failed one resolves normally with `passed: false`. `how` says
   * which happened; `callingMinion` is the vampire who called it, and is
   * null for a blood hunt.
   *
   * Fired AFTER the frame has left the stack, the `notifyCombatEnded`
   * rule: a hook fired before a frame's own `pop()` has any ChoiceFrame
   * it raises eaten by that pop. docs/crypt-wave-6.md §3
   */
  onReferendumLost?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: {
      callingMinion: MinionId | null;
      how: "cancelled" | "failed";
      /** Vampires that cast any votes against it (Traditionalist).
       *  docs/vampire-votes-design.md §4.7 */
      votedAgainst: MinionId[];
      /** The seat whose card cancelled it (Johannes Castelein); absent on
       *  a fail. docs/keepers-of-tradition-design.md §2 */
      cancelledBy?: SeatId;
    },
    ops: EngineOps,
  ): void;
  /** A POLITICAL referendum has passed and its effects have been applied
   *  (Guru: "the blood is gained after the referendum effects are applied"
   *  [LSJ 20090115-2]). Not fired for a blood hunt, which no vampire calls.
   *  docs/archetypes-design.md §7 */
  onReferendumPassed?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { actionId: ActionId; callingMinion: MinionId | null },
    ops: EngineOps,
  ): void;
  /** A political action has resolved, and its referendum is over: passed,
   *  failed, or cancelled ("after resolution of ANY POLITICAL ACTION, if
   *  Alvaro abstained"). `casters` are the minions that cast a vote or a
   *  ballot in it, so every other one abstained [LSJ 20010526]. Fired when
   *  the referendum's effects, riders, and questions are done.
   *  `onActionResolved` can't answer this: it fires as the action succeeds,
   *  before the referendum is called. Not fired for a blocked action or a
   *  blood hunt. docs/lasombra-design.md §8.9 */
  onPoliticalActionResolved?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { actionId: ActionId; casters: readonly MinionId[] },
    ops: EngineOps,
  ): void;
  /** A minion gained a title (Sela: "if Sela becomes an archbishop").
   *  `before` is the title it held just before; `restored` marks a title
   *  coming back as a card's contest ends (p. 17), which is not a new one.
   *  docs/brujah-antitribu-design.md §8.3 */
  onTitleGained?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { minion: MinionId; title: VampireTitle; before: VampireTitle | null; restored: boolean },
    ops: EngineOps,
  ): void;
  /** A block attempt failed (Rigby: "if Rigby attempts to block a Sabbat
   *  vampire and fails"). Fired at the one point every failure passes.
   *  docs/brujah-antitribu-design.md §8.3 */
  onBlockFailed?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { actionId: ActionId; blocker: MinionId; acting: MinionId },
    ops: EngineOps,
  ): void;
  /** "During your influence phase, …" (Frontal Assault) — the influence
   *  phase mirror of `onMasterPhase`. */
  onInfluencePhase?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    turnSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** A diablerie was committed, fired before the blood hunt referendum is
   *  pushed ("move this card to the diablerist (before the blood hunt is
   *  called)" — Regent). The victim is already burned, so `bearer` names
   *  the minion this card was on. */
  onDiablerie?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { diablerist: MinionId; victim: MinionId; bearer: MinionId | null },
    ops: EngineOps,
  ): void;
  /** "During each Methuselah's master phase, that Methuselah …" (Brujah
   *  Debate) — fired for every card in play as a master phase begins,
   *  with the seat whose phase it is. */
  onMasterPhase?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    turnSeat: SeatId,
    ops: EngineOps,
  ): void;
  /** A card was discarded from a hand (Powerbase: Los Angeles watches for
   *  an Anarch-requiring card going to the ash heap). */
  onDiscard?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    info: { seat: SeatId; cardName: string },
    ops: EngineOps,
  ): void;
  /** The card is leaving play by being burned — its last chance to clean
   *  up what it put elsewhere ("after this card leaves play, burn all the
   *  hostage counters" — Carver's Meat Packing). */
  /** Card text that runs the moment this permanent arrives in play
   *  ("…and move the top 2 cards of your library onto it"). Fired from
   *  both entry paths — `putPermanentInPlay` and the
   *  equip/employ/recruit pipeline. docs/library-search-design.md §5 */
  onEnterPlay?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ops: EngineOps,
  ): void;
  onLeavePlay?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ops: EngineOps,
  ): void;
  /** "…or its controller changes" (The Rack) — fired on the entry after
   *  control of it moves, with the seat that now controls it and the seat
   *  that just lost it ("burn 4 pool when you lose control", High Museum
   *  of Art). `from` is null for a location taken in a contest (Political
   *  Seizure): it was out of play, so nobody loses control of it now.
   *  docs/malkavian-design.md §12.6, docs/lasombra-design.md §8.11 */
  onControlChanged?(
    entry: PermanentInPlay,
    to: SeatId,
    ops: EngineOps,
    from: SeatId | null,
  ): void;
  /** This unique card has just been turned face down by a contest (p. 17):
   *  `seat` is the claimant, who no longer controls it ("including when it
   *  becomes contested", High Museum of Art). Fired after `ContestBegan`,
   *  so the entry is already out of play. docs/malkavian-design.md §12.6 */
  onContested?(
    entry: PermanentInPlay,
    seat: SeatId,
    ops: EngineOps,
  ): void;
  /** A contest over this unique card has ended in `seat`'s favour and the
   *  card is face up again (p. 17), which is gaining control of it (owner,
   *  2026-12-18). Not fired when a copy is yielded: that card is burned.
   *  docs/malkavian-design.md §12.8 */
  onContestWon?(
    entry: PermanentInPlay,
    seat: SeatId,
    ops: EngineOps,
  ): void;
  /** The effect of a successful granted action that is not a rush
   *  (docs/granted-actions-design.md §4.2). Called at action resolution,
   *  after costs, with the frame that carries `grantedEffect`. */
  resolveGrantedAction?(
    entry: PermanentInPlay,
    af: ActionFrame,
    ops: EngineOps,
  ): void;
  /** The blood for which `m`, with this entry, can make up `short` points of
   *  intercept once it attempts to block, or null if it can't ("may burn 1
   *  blood to get +1 intercept", Ilyana, Matteus). It fills in
   *  `declareBlock.interceptPrice`, so that a bot can count on an ability
   *  that is offered only during the attempt. */
  interceptPrice?(entry: PermanentInPlay, m: MinionState, af: ActionFrame, state: GameState, short: number): number | null;
  /** In-play activated/phase abilities: enumerate options for the entry's
   *  controller at this window; apply one. */
  abilityOptions?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    ctx: PlayContext,
  ): LegalOption[];
  useAbility?(
    entry: PermanentInPlay,
    owner: { seat: SeatId; minion: MinionId | null },
    choice: Extract<LegalOption, { kind: "useAbility" }>,
    ops: EngineOps,
  ): void;
  /** Enumerate legal plays for `seat` at this window. Pure. */
  options(card: CardInstance, ctx: PlayContext): LegalOption[];
  /** Apply the card's effect after its as-played window closes. For
   *  action cards this announces the action via ops.announceCardAction. */
  resolve(play: CardPlayFrame, ops: EngineOps): void;
  /** Action cards only: the card's own resolution effect, run when the
   *  action succeeds (after generic effects like the bleed itself). */
  resolveCardAction?(af: ActionFrame, ops: EngineOps): void;
  /**
   * Action cards only: asked ONCE, when the action announced with this card
   * is about to succeed — every Methuselah has passed at state C (p. 27) —
   * and BEFORE its cost is paid or its bleed's pool is burned. A choice
   * raised here is pushed at once, not deferred, and the success waits for
   * the stack to come back to the action; `ActionFrame.beforeSuccessAsked`
   * is the latch that makes it once. The hand window of a bleed played by
   * hand, where "+2 bleed" has to land before the burn
   * (docs/hand-play-design.md §9.2, the owner's option (a)).
   */
  beforeActionSuccess?(af: ActionFrame, ops: EngineOps): void;
  /** This card's by-hand version, on a table where the host has used the
   *  "Play cards by hand" switch: the handler that plays its text through
   *  the hand window. Most hooks find it for themselves, from the mark on
   *  the play; the engine asks `playedVersion` where a hook is a plain
   *  value, or where only its being there matters.
   *  docs/hand-play-built-cards-design.md §4 */
  byHand?: CardHandler;
}

/** The mark a by-hand play carries in its params, from the option to the
 *  end of its action. docs/hand-play-built-cards-design.md §4 */
export const BY_HAND_PARAM = "byHand";

/** Was this play made by hand? Asked of an option's params, or a frame's. */
export function playedByHand(params: Readonly<Record<string, string>> | undefined): boolean {
  return params?.[BY_HAND_PARAM] === "1";
}

/** The version of the card that this play was made with: the by-hand one if
 *  the play carries the mark, else the built one. */
export function playedVersion(handler: CardHandler, params: Readonly<Record<string, string>> | undefined): CardHandler {
  return playedByHand(params) ? (handler.byHand ?? handler) : handler;
}

export type HandlerRegistry = Record<string, CardHandler>;

/**
 * Builds the registry a game runs on, from its state: the seam that lets the
 * registry change in the middle of a game. The engine can't import card
 * code, so whoever builds the engine passes this in, and `tableCommand`
 * calls it after each `HandPlaySwitched`, once `handPlayBuilt` holds the new
 * setting. It must depend on nothing but the state, or a replay would run on
 * other handlers. An engine built without one keeps its registry.
 * docs/hand-play-built-cards-design.md §7
 */
export type RegistryBuilder = (state: GameState) => HandlerRegistry;

/**
 * The windows that open for a seat only when its DECK could hold an answer
 * (shape B, docs/meialua-ideas-design.md §2.2). Asking "is a card in this
 * hand playable now?" before opening one told the whole table that somebody
 * held one; asking "could a card in this hand or library ever be played
 * here?" says something about a deck, never about a hand. The other two
 * windows that used to be gated now always open (shape A).
 */
export type DeckGatedWindow =
  | "action.afterResolution"
  | "action.afterDiablerie"
  | "combat.beforeResolution"
  | "combat.damageResolution"
  | "burning";

export const DECK_GATED_WINDOWS: readonly DeckGatedWindow[] = [
  "action.afterResolution",
  "action.afterDiablerie",
  "combat.beforeResolution",
  "combat.damageResolution",
  "burning",
];

export function isDeckGatedWindow(w: WindowId): w is DeckGatedWindow {
  return (DECK_GATED_WINDOWS as readonly WindowId[]).includes(w);
}

/** Per window, the NAMES of the cards whose handler can ever offer a play
 *  there from hand or a store, whatever its conditions. Built once per
 *  registry from `CardHandler.deckGatedWindows`. A name, never an order:
 *  the library is face down even to its owner (p. 14). */
export type DeckGatedIndex = Readonly<Record<DeckGatedWindow, ReadonlySet<string>>>;

const deckIndexCache = new WeakMap<HandlerRegistry, DeckGatedIndex>();

export function deckGatedIndex(registry: HandlerRegistry): DeckGatedIndex {
  const cached = deckIndexCache.get(registry);
  if (cached) return cached;
  const index: Record<DeckGatedWindow, Set<string>> = {
    "action.afterResolution": new Set(),
    "action.afterDiablerie": new Set(),
    "combat.beforeResolution": new Set(),
    "combat.damageResolution": new Set(),
    burning: new Set(),
  };
  for (const [name, handler] of Object.entries(registry)) {
    for (const w of handler.deckGatedWindows ?? []) index[w].add(name);
  }
  deckIndexCache.set(registry, index);
  return index;
}

/** Helper for handlers: stable, self-describing option ids. */
/** "Minion Card: any library card that is not a master, or event card"
 *  (p. 43) — asked of a play on the stack, off the frame's denormalized
 *  flags. docs/out-of-turn-cancels-design.md §2 */
export function isMinionCardPlay(cp: CardPlayFrame): boolean {
  return !cp.isMaster && cp.isEvent !== true;
}

/** "MINION cards that change the target of a bleed action" (Narrow Minds) —
 *  what a play-cost modifier filtering on `redirectsBleed` may charge. Two
 *  Wrongs redirects too, and is a master. docs/bleed-redirects-design.md §1 */
export function minionCardRedirects(
  handler: CardHandler,
  mode: DisciplineLevel | null,
  variant: string | undefined,
): boolean {
  if (handler.isMasterCard || handler.isEventCard) return false;
  return handler.redirectsBleed?.(mode, variant) === true;
}

/**
 * The types that a card's price is asked about, when the ACTION is a sort of
 * its own. "Political ACTIONS cost 1 additional blood" (Bureaucratic
 * Overload) reaches Charming Lobby, whose action is one. It doesn't reach
 * the card that Lobby plays, because that card's cost "is not a cost of the
 * action" [LSJ 20091021]. The gate (`costOf`) and the payment both ask here.
 */
export function pricedAsAction(
  types: PlayCostCardType[],
  callsReferendum: boolean,
  through: boolean,
): PlayCostCardType[] {
  if (through) return types.filter((t) => t !== "politicalAction");
  return callsReferendum ? [...types, "politicalAction"] : types;
}

/** What `playCostFor` is asked about a handler's card: the one assembly for
 *  the engine's payment (`priceOf`), its one-shot spend, and a hand-written
 *  handler's own affordability gate, so the gate and the payment cannot
 *  price the same play differently. docs/meialua-ideas-design.md §4.6.1 */
export function pricedCardOf(
  handler: CardHandler,
  mode: DisciplineLevel | null,
  variant: string | undefined,
  /** The chosen X of a card whose printed blood cost is X. */
  xBlood = 0,
  /** Another card plays this one as its own action succeeds. */
  through = false,
): PricedCard {
  return {
    name: handler.name,
    bloodCost: handler.bloodCost + xBlood,
    poolCost: handler.poolCost ?? 0,
    types: pricedAsAction(handler.costTypes?.(mode, variant) ?? [], handler.callsReferendum !== undefined, through),
    requires: handler.requiresDisciplines?.(mode, variant) ?? [],
    requiresClans: handler.requiresClans?.() ?? [],
    requiresTitles: handler.requiresTitles?.() ?? [],
    tags: handler.permanentTags ?? [],
    ...(minionCardRedirects(handler, mode, variant) ? { redirectsBleed: true } : {}),
    ...(handler.requiresSuperiorDiscipline?.(mode, variant) ? { requiresSuperior: true } : {}),
  };
}

/** A Gehenna card: the one spelling of the question, read where a Gehenna
 *  card is played (The Slow Withering, Servitor of Irad) and where it is
 *  stamped for a cancel (Emergency Preparations). */
export function isGehennaCard(handler: CardHandler): boolean {
  return isGehennaTags(handler.permanentTags ?? []);
}

/** The same question asked of a card's tags, for a reader handed the tags
 *  rather than the handler — `onCardPlayed`'s `info.tags` (Marcel de
 *  Breau). One spelling for both. docs/brujah-antitribu-design.md §5.2 */
export function isGehennaTags(tags: readonly string[]): boolean {
  return tags.includes("gehenna");
}

export function playOptionId(
  name: string,
  mode: string | null,
  ...params: string[]
): string {
  return ["play", name, mode ?? "-", ...params].join(":");
}
