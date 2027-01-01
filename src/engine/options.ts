/**
 * Decision points and legal options — the contract between the sequencing
 * machine and every Agent (human UI, AI, multiplayer host validation).
 * The engine only ever offers options from this vocabulary; agents only
 * ever answer with one of the offered option ids (design §1, §6).
 */

import type {
  ActionKind,
  CardInstanceId,
  DisciplineLevel,
  MinionId,
  SeatId,
  Sect,
  StrikeKind,
  VampireTitle,
} from "./state.ts";
import type { Refusal } from "./refusals.ts";

/** Stable public window names — the vocabulary card handlers register
 *  against (design §2.3). */
export type WindowId =
  | "turn.unlock"
  | "turn.master"
  | "turn.minion"
  /** Between two actions of another Methuselah's minion phase, once the one
   *  before is entirely over (Heidelberg Castle, Germany [ANK 20210608]). It
   *  opens only for a seat with a card in play to use there
   *  (`CardHandler.abilityBetweenActions`). docs/red-list-design.md §8 */
  | "turn.betweenActions"
  | "turn.influence"
  | "turn.discard"
  | "action.announce"
  | "action.effects"
  /** After the action has resolved, before its frame leaves the stack
   *  (Freak Drive) — docs/after-resolution-design.md. */
  | "action.afterResolution"
  /** A diablerie action has succeeded and its blood hunt is not called yet
   *  (Rebirth) [ANK 20201228]. Opens only when the acting Methuselah's deck
   *  could hold a card for it. docs/red-list-design.md §8 */
  | "action.afterDiablerie"
  /** A block combat has ended and the action is still blocked (Fast
   *  Reaction). Opens only when some seat can use it.
   *  docs/tremere-antitribu-design.md §7 */
  | "action.afterBlockCombat"
  /** A political action has succeeded and its referendum is not yet
   *  called — "if a political action is successful, BEFORE THE REFERENDUM"
   *  (Yawp Court). Opens only when some seat can use it.
   *  docs/hand-rush-design.md §5.3 */
  | "action.beforeReferendum"
  | "card.asPlayed"
  | "combat.beforeRange"
  | "combat.range"
  | "combat.beforeStrikes"
  | "combat.chooseStrike"
  /** Strikes declared, not yet resolved — "only usable before resolution
   *  of a gun's strike" ([RTR 19990105]). Opens only when some seat can
   *  use it, so an ordinary round still has no window here.
   *  docs/ammo-design.md §2 */
  | "combat.beforeResolution"
  | "combat.damageResolution"
  /** A combatant should go to torpor (Amaranth, Undead Persistence).
   *  Opens only when some seat can use it. docs/commons-design.md §4.1 */
  | "combat.goingToTorpor"
  | "combat.press"
  | "combat.endOfRound"
  | "referendum.terms"
  | "referendum.polling"
  /** After a PASSED referendum has been tallied, before its frame leaves
   *  the stack (docs/referendum-margin-design.md §2). */
  | "referendum.afterResolution"
  | "diablerie.offer"
  /** A Methuselah has no pool and is about to be ousted (Life Boon) —
   *  docs/victory-points-design.md §1. */
  | "oust"
  /** A vampire is going to torpor and a Minor Boon could stop it —
   *  docs/boons-design.md §4. */
  | "torpor"
  /** A vampire would be burned and a card of its controller's could replace
   *  that (Reform Body) — docs/tzimisce-design.md §8.10. */
  | "burning"
  /** A card asking one Methuselah a question (docs/choice-frames-design.md). */
  | "choice";

/**
 * The family of thing a play does — a coarse summary, not a description
 * (docs/richer-options-design.md §5).
 *
 * The vocabulary is deliberately small: it is what a player reads off a
 * card at a glance, and what a scoring policy can actually weigh. The
 * mapping from the card vocabulary onto these lives in the cards layer
 * (`src/cards/effects/summary.ts`), because that is where the primitives
 * are defined; the type lives here because an option is the engine's.
 */
export type PlayEffectTag =
  | "bleed"
  | "stealth"
  | "intercept"
  | "poolGain"
  | "poolDrain"
  | "bloodGain"
  | "damage"
  | "prevent"
  | "combat"
  | "votes"
  | "unlock"
  | "wake"
  | "deny"
  | "steal"
  | "board"
  | "search"
  /** Two Methuselahs change seats (Dramatic Upheaval). Priced by where it
   *  leaves this seat's prey, not by a flat weight. */
  | "seatSwap"
  /** The combat about to end goes on instead, or the same two minions fight
   *  again (Telepathic Tracking, Hunting the Quarry, Psyche!). Apart from
   *  `combat`, because it undoes the ending. Hand play §14.17.19. */
  | "restartCombat"
  /** One strike that lands as a hand strike and dodges as well
   *  (Stutter-Step superior). Priced as both, in the fight at hand.
   *  docs/brujah-camarilla-design.md §14.3 */
  | "strikeAndDodge"
  /** This round's hand strikes become aggravated (Claws of the Dead). Its
   *  amount is the blood the EFFECT burns, which no cost carries
   *  (Chiropteran Marauder). Refused when no hand strike would land.
   *  docs/tzimisce-design.md §8.5 */
  | "aggravatedHands"
  /** This round, the opposing minion takes what its strikes inflict (Blood
   *  of Acid). Worth what those strikes do. docs/tzimisce-design.md §8.10 */
  | "returnedDamage"
  /** This minion's chosen strike is canceled for another (Primal Instincts
   *  superior). docs/tzimisce-design.md §8.10 */
  | "strikeAgain"
  /** A strike that does no damage, takes the opposing one, and then ends the
   *  combat (Autonomic Mastery superior). docs/lasombra-design.md §8.7 */
  | "endsCombatAfter"
  /** Strength this combat for cards burned from this hand (The Death of My
   *  Conscience). Its amount is what one card adds; the price is the hand.
   *  docs/laibon-design.md §2, K5 */
  | "strengthForCards"
  /** One rival minion can't block or react while the chosen vampire acts this
   *  turn (Blind Spot): stealth for a vampire that is going to act, and
   *  nothing for one that isn't. docs/lasombra-design.md §8.10 */
  | "barsMinion"
  /** An action that does its damage to the minion or retainer it names, so
   *  never one of this seat's own (Shadow Twin, Horseshoes). Apart from
   *  `damage`, which a weapon for your own minion carries too.
   *  docs/lasombra-design.md §8.10 */
  | "hurtsTarget"
  /** An action that locks the minion it names, or burns the haven it names
   *  (Brick Laying). Worth most on a neighbor's unlocked minion.
   *  docs/sabbat-clans-design.md §8 */
  | "locksTarget"
  /** The vampire it names is burned, whoever controls it (Out of Control,
   *  Toy Chest Test, Vulnerability). docs/sabbat-clans-design.md §8 */
  | "burnsVampire"
  /** After the action, however it goes, its own actor takes this much
   *  aggravated damage that nothing can prevent: torpor at the least (Force
   *  of Will). docs/anarchs-design.md §8.7 */
  | "hurtsActor"
  /** This action's hand strikes hit harder and are aggravated (Uncontrollable
   *  Rage): worth something only in an action that fights.
   *  docs/anarchs-design.md §8.7 */
  | "handsThisAction"
  /** This seat's own action ends so that the block doesn't happen (The Kiss
   *  of Ra). docs/anarchs-design.md §8.7 */
  | "cancelsAction"
  /** This action unlocks its own actor when it succeeds (Patronage), so that
   *  minion keeps the action it would have taken.
   *  docs/sabbat-clans-design.md §8 */
  | "unlocksActor"
  /** Looking at other Methuselahs' hands, and nothing else (Pulse of the
   *  Canaille basic). docs/tzimisce-design.md §8.9 */
  | "look"
  /** The vampire it names abstains, or its votes go another way (Pulling
   *  Strings, Kindred Manipulation). Worth what those votes are worth to this
   *  seat, whoever controls it. docs/sabbat-clans-design.md §8 */
  | "silence"
  /** An action that enters combat with the minion it names (Bum's Rush).
   *  Apart from `combat`, which equipment and combat cards carry too: this
   *  one is hostile to its target. docs/ai-action-prices-design.md §5 */
  | "rush"
  /** A rush that is better against a Red List minion (Big Game).
   *  docs/red-list-design.md §8 */
  | "huntsRedList"
  /** The minion it names becomes Red List, so any Methuselah's vampires can
   *  come for it (Red List). Never one of this seat's own.
   *  docs/red-list-design.md §8 */
  | "makesRedList"
  /** The vampire it names burns blood in each of its controller's unlock
   *  phases, or is burned (Society of Leopold). Never one of this seat's own.
   *  docs/red-list-design.md §8 */
  | "drainsBearer"
  /** The vampire it names loses stealth for as long as the card stays (New in
   *  Town). Never one of this seat's own. docs/laibon-design.md §4 */
  | "exposesBearer"
  /** This hunt gains more blood if it succeeds (The Guruhi Are the Land),
   *  which is worth nothing over the hunter's capacity.
   *  docs/laibon-design.md §4 */
  | "huntBonus";

/** One family of effect, with its size when it has one. An ABSENT amount
 *  means the effect is not counted in units (a cancel, a wake) — it does
 *  NOT mean zero, and a reader that defaults it to zero will price every
 *  such card as doing nothing. */
export interface PlayEffect {
  tag: PlayEffectTag;
  amount?: number;
}

export type LegalOption =
  | { id: string; kind: "pass"; label: string }
  | {
      id: string;
      kind: "takeAction";
      label: string;
      minion: MinionId;
      action: ActionKind;
      /**
       * A BLEED's live value, if this is one — the number the action would
       * announce at, with every static, aura and conditional already in
       * it, not the minion's printed `bleedAmount`.
       *
       * The engine computed it to build this option; leaving it out meant
       * every reader guessed. The AI guessed with the printed field and so
       * could not see that a card in play had made a bleed worth three,
       * and the screen could not say so either
       * (docs/richer-options-design.md).
       */
      bleed?: number;
      /**
       * A HUNT's live gain — what this vampire would actually put on
       * itself, which is the hunt amount capped by what it can still hold
       * (p. 6: excess goes to the blood bank, not to the Methuselah).
       *
       * ZERO IS A REAL ANSWER and the useful one: a vampire at capacity
       * gains nothing by hunting, and the option is still legal because
       * hunting triggers cards that care (docs/futile-options-design.md
       * keeps the hunt deliberately ungated for exactly that reason). The
       * enumerator knows the number; without it a reader has to re-derive
       * capacity, auras and all.
       */
      gain?: number;
      /** Torpor target for diablerize/rescue (rush-style targeting). */
      targetMinion?: MinionId;
      /** Rescue only: blood paid by the acting vampire (0/1/2), the rest
       *  by the rescued vampire (p. 23 split cost). */
      rescueActorPortion?: number;
      /** Equip only: the other minion you control, and the equipment to
       *  take from it, both fixed at announcement (p. 20). */
      equipFrom?: MinionId;
      equipCards?: CardInstanceId[];
      /** Become Anarch only: the blood it costs (p. 24), defined now and
       *  paid on success. */
      cost?: { blood: number };
      /** A DIRECTED action by a vampire whose directed actions cost
       *  additional blood (Kaymakli Barrier, Talons of the Dead): how much.
       *  Burned at announcement, on top of any `cost`. The same field on
       *  `playCard` and `useEntryAction`. Absent when there is none.
       *  docs/sabbat-clans-design.md §8 */
      surcharge?: number;
      /**
       * Become Anarch only: how many cards in this Methuselah's hand, or
       * under their control, the change turns on, less those it turns off.
       * A person sees both; a bot would have to know every card's sect
       * clause to ask, and the engine does. It counts HAND cards, so it is
       * for the seat that decides, and `publicOptions` strips it.
       * docs/anarchs-design.md §8.2
       */
      sectGain?: number;
    }
  | { id: string; kind: "endMinionPhase"; label: string }
  /** "Announce your intent to withdraw during your unlock phase" (p. 38) —
   *  offered only when the library is exhausted and the hand is short. */
  | { id: string; kind: "announceWithdrawal"; label: string }
  | { id: string; kind: "gainEdgePool"; label: string }
  | { id: string; kind: "discard"; label: string; card: CardInstanceId }
  /** The burn option icon (p. 17): discard a hand card whose requirements
   *  no minion you control meets, during ANY Methuselah's unlock phase,
   *  and replace it — once per Methuselah per unlock phase.
   *  docs/burn-option-design.md */
  | { id: string; kind: "burnOptionDiscard"; label: string; card: CardInstanceId; seat: SeatId }
  | {
      id: string;
      kind: "playCard";
      label: string;
      card: CardInstanceId;
      name: string;
      minion: MinionId | null;
      mode: DisciplineLevel | null;
      params: Record<string, string>;
      /** What this play costs, LIVE — the printed cost plus every
       *  modifier in force (docs/play-cost-design.md). The enumerator
       *  computed it to decide the card was affordable; reporting it lets
       *  the UI price the button and an agent weigh one play against
       *  another, instead of each re-deriving it
       *  (docs/richer-options-design.md §2).
       *
       *  Optional because a hand-rolled handler may not supply one; every
       *  spec-compiled card does. */
      cost?: { blood: number; pool: number };
      /** What this action pays at resolution on top of `cost`: a rescue's
       *  tax (Torpid Blood), or the card it equips or employs (Jack of Both
       *  Sides). Whoever asks what the action costs must add it: the toll
       *  gate, the button, and the bots. Absent when there is none. */
      more?: { blood: number; pool: number };
      /** What a directed action costs its vampire on top of all that, as
       *  `takeAction.surcharge` says. */
      surcharge?: number;
      /** An action card: the play announces an action, so its minion locks
       *  (p. 25). Absent on every other play in the minion phase.
       *  docs/ai-keep-blocker-design.md §6 */
      announces?: true;
      /** An ACTION CARD THAT BLEEDS: the whole bleed it announces, as the
       *  built-in bleed's `bleed` is, up to the card's own cap on the pool
       *  burned. The `bleed` tag in `effects` is only what the card adds,
       *  and an ally or equipment has that tag too. Absent for every other
       *  play, and for the same card's modes that don't bleed.
       *  docs/ai-action-prices-design.md §3 */
      bleed?: number;
      /** A POLITICAL ACTION whose terms name the seats that gain or lose
       *  pool: what each choice of terms would move if the referendum were
       *  called now, as `perSeat` on `chooseTerms` says it (negative means
       *  that seat burns pool), and the votes that each seat's ready
       *  vampires have for good (`standingVotes`). All of it is face up.
       *  Absent for a card whose terms move no pool that the engine can
       *  read, which is most of them.
       *  docs/ai-action-prices-design.md §4 */
      referendum?: { choices: Array<Record<SeatId, number>>; votes: Record<SeatId, number> };
      /** What this play would DO, in families
       *  (docs/richer-options-design.md §5). Empty for a card whose whole
       *  content is outside the summary vocabulary — which is a real
       *  answer, not a missing one. */
      effects?: PlayEffect[];
      /** This play has to choose more minions than its player has, so it
       *  helps another Methuselah's (Bloodlust at a high X). The bots read
       *  it. docs/bearer-rush-grants-design.md §9.3 */
      helpsRival?: true;
      /** The votes that this play gives its vampire at the X it chose (Awe).
       *  The bots buy no more than change the result. */
      votesGained?: number;
      /** The card would do nothing for the minion it's put on, though the
       *  play is legal (`CardHandler.idleOn`). The bots read it.
       *  docs/red-list-design.md §8 */
      idle?: true;
      /** An action that takes titles (Inquisition): the vampires it could
       *  choose, whoever controls them, and the damage each would take. The
       *  bots price it from this. docs/sabbat-clans-design.md §8 */
      mayStrip?: { minions: MinionId[]; damage: number };
      /** The minion that the playing vampire enters combat with at once, and
       *  that can't strike in its first round (Fast Reaction, Hidden
       *  Lurker). The option's ID doesn't name it, and the bots price it
       *  from this. docs/red-list-design.md §8 */
      fights?: MinionId;
      /** A strike card played for its maneuver, which chooses the strike too
       *  (p. 29): whether that strike reaches at long range. Set only in the
       *  determine range step, for the reason `rangedStrikeAvailable` is. */
      strikeManeuver?: { reaches: boolean };
      /** The referendum that this action will call for another card (Charming
       *  Lobby): that card's name, who controls it if it's in play, and the
       *  play or the use of it that calls the same referendum. The bots
       *  price the call from it, so none needs to know this card. Only the
       *  chooser gets an option, so a card of the hand stays secret. `votes`
       *  is what this card adds to the calling vampire's, and `nextPasses`
       *  says that the next referendum passes automatically if this one does.
       *  docs/laibon-design.md §4 */
      calls?: { name: string; inPlayOf?: SeatId; play: LegalOption; votes?: number; nextPasses?: true };
    }
  /** An answer to a ChoiceFrame;  carries the picked value(s). */
  | {
      id: string;
      kind: "answerChoice";
      label: string;
      params: Record<string, string>;
      /**
       * The NAME of the card this answer picks, when it picks one.
       *
       * A search's candidates are card ids in a zone the viewer cannot
       * read — `redactFor` masks every library including your own — so
       * without this the only place the name exists is inside the label,
       * as prose. The engine is the only thing that knows which card an
       * option is about (docs/richer-options-design.md §1), so it says.
       *
       * Backfilled centrally in `choiceOptionsFor` rather than by each
       * handler, so a handler cannot forget it — the
       * `backfillCentralQueries` pattern.
       */
      card?: string;
    }
  /**
   * A block attempt, WITH the numbers that decide it.
   *
   * The enumerator already computes all three to decide the option is
   * legal at all, and used to throw them away — so the UI put the totals
   * elsewhere on screen for the player to compare themselves, and the AI
   * had to cross-reference `PlayerView`. The engine is the only thing
   * that actually knows; when it does not say, every consumer re-derives
   * it (docs/richer-options-design.md §1).
   */
  | {
      id: string;
      kind: "declareBlock";
      label: string;
      minion: MinionId;
      /** This minion's intercept against this action, as it stands. */
      intercept: number;
      /** The acting minion's stealth, as it stands. */
      stealth: number;
      /** Whether the attempt would succeed RIGHT NOW (p. 26: intercept ≥
       *  stealth). Not a promise — either side may still play a card. */
      wouldSucceed: boolean;
      /** Blood or life this minion pays to ATTEMPT (docs/block-tax-design.md).
       *  Paid to attempt, not to succeed. */
      toll: number;
      /** An attempt that would fail, by a minion that can buy the intercept
       *  it lacks once it attempts (Matteus): the blood that takes. */
      interceptPrice?: number;
    }
  | {
      id: string;
      kind: "chooseStrike";
      label: string;
      /** `card`: the strike of the strike card played for its maneuver this
       *  round (`CombatFrame.heldStrike`). */
      strike: StrikeKind | "card";
      /** Which equipment a `burnEquipment` strike destroys — chosen with
       *  the strike, so it rides in the option id. */
      params?: Record<string, string>;
    }
  | { id: string; kind: "usePress"; label: string; toContinue: boolean }
  /** Change the range (p. 29). `rangedStrikeAvailable` says whether the
   *  maneuvering minion has a strike that works at LONG range, which is
   *  what decides whether opening or closing helps them: a minion whose
   *  only strike is its hands wants close, and one holding a gun is
   *  happy at long where the other's hands cannot reach.
   *  docs/ai-combat-range-design.md §5.1 */
  | {
      id: string;
      kind: "useManeuver";
      label: string;
      rangedStrikeAvailable?: boolean;
      /** The same question about the OPPOSING minion: who else can strike at
       *  long range. docs/laibon-design.md §2, K5 */
      opposingRangedStrikeAvailable?: boolean;
      /** The blood it burns (Improvised Tactics); a credit costs none. */
      blood?: number;
    }
  | {
      id: string;
      kind: "useAbility";
      label: string;
      /** Card instance in play providing the ability. */
      source: CardInstanceId;
      params: Record<string, string>;
      /**
       * This ability is a WEAPON STRIKE, or a vampire's own ranged strike
       * (Laika), that reaches at long range (p. 30) — set only in the
       * choose-strike window.
       *
       * A weapon's strike arrives as an ability rather than as a
       * `chooseStrike`, so without this an agent could tell that a bare
       * hand strike does not reach and nothing at all about what it was
       * holding. It preferred a gun at long range by elimination, not
       * because the gun works (docs/ai-combat-range-design.md §5.1).
       */
      strikeReaches?: boolean;
      /**
       * This ability SETS THE RANGE for the round (Omael Kuman, Cailean,
       * Michael diCarlo), for this much of its minion's blood.
       * `rangedStrikeAvailable` and `opposingRangedStrikeAvailable` are
       * `useManeuver`'s, for the same reason: they decide which range helps.
       * The engine fills them in. docs/sabbat-clans-design.md §8
       */
      setsRange?: {
        to: "close" | "long";
        blood: number;
        rangedStrikeAvailable?: boolean;
        opposingRangedStrikeAvailable?: boolean;
      };
    }
  /** An action granted by a card in play ("can enter combat as a Ⓓ
   *  action" — rush design §2.5): announcing it locks the minion and
   *  marks the copy used for the turn (p. 20). */
  | {
      id: string;
      kind: "useEntryAction";
      label: string;
      source: CardInstanceId;
      minion: MinionId;
      params: Record<string, string>;
      /** The rulebook's own action, not a card's: the rush into a marked Red
       *  List minion (p. 41). `source` is that minion.
       *  docs/red-list-design.md §8 */
      rule?: "redListRush";
      /** An action TO ENTER COMBAT — what Enrage superior's toll exempts.
       *  Said by the enumerator, because the option is all the gate has to
       *  ask before the action exists (docs/bearer-rush-grants-design.md §3). */
      entersCombat?: true;
      /** A HUNT action (Week of Nightmares' steal). Said by the enumerator
       *  for the same reason: the toll gate, Restricted Vitae's bar and the
       *  mandatory-hunt branch all ask before the action exists.
       *  docs/granted-hunts-design.md §3 */
      huntAction?: true;
      /** The granted action's own cost, paid on success (p. 27). The gate
       *  adds it to a toll paid at announcement. `edge`: it burns the
       *  Edge (Hrothulf). */
      cost?: { blood?: number; pool?: number; edge?: true };
      /** What a directed action costs its vampire on top of `cost`, as
       *  `takeAction.surcharge` says. */
      surcharge?: number;
      /** What the action does to the minion it names, when the card can name
       *  any Methuselah's (Local 1111, Dr. Morrow), so that a bot doesn't
       *  feed a rival or hurt its own. docs/tzimisce-design.md §8.7 */
      onTarget?: "helps" | "hurts" | "nothing";
      /** A granted BLEED: whom it goes at, and what it's worth as announced
       *  now, as `takeAction.bleed` says for the basic one. A grant can aim
       *  past the prey (Donatien). docs/sabbat-clans-design.md §8 */
      bleedAt?: { seat: SeatId; amount: number };
    }
  /** Spend a "1 optional maneuver during that combat" credit. */
  /** Spend a "can prevent N damage during the resulting combat" credit
   *  (Beast Meld) — one point of prevention, repeatable while credit
   *  remains. */
  | { id: string; kind: "preventCredit"; label: string }
  /** "…may burn 1 blood to prevent all damage from the opposing minion's
   *  initial strike for that round" (Superior Mettle superior). */
  | { id: string; kind: "initialStrikeBuy"; label: string; cost: number }
  /** "If the opposing minion has Celerity, he or she can burn 1 blood to
   *  prevent all damage from this strike" (Stunt Cycle). */
  | { id: string; kind: "strikeEscape"; label: string; cost: number }
  /** "Burn 1 blood for +1 intercept during this action" (Eyes of the
   *  Wild) — a repeatable grant recorded on the action frame. */
  | {
      id: string;
      kind: "burnForIntercept";
      label: string;
      minion: MinionId;
      /** Pool from the deciding Methuselah (Special Report); blood from
       *  the blocker when absent (Eyes of the Wild). */
      currency?: "pool";
    }
  /** "Once this action, this vampire may burn 1 blood to give an ally or
   *  younger vampire −1 intercept" (Into Thin Air) — the acting
   *  Methuselah's answer to a block attempt; `minion` is the blocker. */
  | { id: string; kind: "burnForPenalty"; label: string; minion: MinionId }
  /** "Once during the current action, the chosen vampire may burn 1 blood to
   *  get +1 bleed" (Pentex™ Loves You!) — asked of the chosen vampire's
   *  controller, whoever locked the card. `burn:bleed:<minion>`. */
  | { id: string; kind: "burnForBleed"; label: string; minion: MinionId }
  /** "…can burn 1 blood during your next discard phase to unlock"
   *  (Fiendish Tongue) — a permission recorded on the MINION, because the
   *  action card that granted it was burnt at resolution.
   *  docs/last-buildable-design.md §1 */
  | { id: string; kind: "burnForUnlock"; label: string; minion: MinionId }
  /** "Any Methuselah may use a master phase action to mark a Red List
   *  minion for the current turn" (p. 41). `redlist:mark:<minion>`. */
  | { id: string; kind: "markRedList"; label: string; minion: MinionId }
  /** The blocking seat withdrawing an attempt already underway (Dawn
   *  Operation) — not a failure: they may attempt again. */
  | { id: string; kind: "cancelBlock"; label: string; minion: MinionId }
  /** "Any Camarilla vampire older than that anarch can lock to cancel that
   *  anarch's votes and ballots" (Emissary): `minion` locks, `target`
   *  abstains. docs/vampire-votes-design.md §5 */
  | {
      id: string;
      kind: "cancelVotes";
      label: string;
      minion: MinionId;
      target: MinionId;
      targetSeat: SeatId;
    }
  /** "Their controller can burn N pool to cancel this card as it is
   *  played" (Golconda: Inner Peace) — a cancel paid in POOL, with no
   *  card involved, offered as a built-in in the as-played window the
   *  paying seat is already cycled through.
   *  docs/cross-table-masters-design.md §2 */
  | {
      id: string;
      kind: "payToCancel";
      label: string;
      pool: number;
      /** Which cards the payment discards, when the currency is cards
       *  rather than pool (Target Vitals). */
      params?: Record<string, string>;
      /** The seat the card would hurt, when it names one — so an agent can
       *  tell paying for itself from paying for somebody else
       *  (docs/out-of-turn-cancels-design.md §7). */
      harms?: SeatId;
    }
  /** Referendum terms — the caller's choices, made only on success
   *  (p. 25 exception, p. 27). */
  | {
      id: string;
      kind: "chooseTerms";
      label: string;
      params: Record<string, string>;
      /** One answer of several (Revolutionary Council): the terms as they
       *  stand once it's given. Until `done`, the caller is asked again and
       *  nobody else is. `says` is the whole choice in words, for the vote
       *  bar, because the label says only this answer. Absent when the
       *  option is the whole choice. docs/last-buildable-design.md §4 */
      step?: { terms: Record<string, string>; done: boolean; says: string };
      /** The controller of the card in play that this answer would burn, so
       *  that a bot doesn't burn its own. */
      burnsCardOf?: SeatId;
      /** A title for a vampire whose sect it doesn't fit, so it gives nothing
       *  (p. 39): `playCard.idle` for the choice. */
      idle?: true;
      /**
       * WHAT THIS CHOICE WOULD DO, as signed pool deltas by seat:
       * positive means that seat GAINS pool.
       *
       * The `richer-options-design.md` §1 pattern — the engine resolved
       * the card's declared seat map to build the referendum in the first
       * place, so asking it is cheaper and safer than re-deriving. And
       * re-deriving is not merely wasteful here, it is unsafe: `alloc`
       * names the seats that LOSE on Kine Resources Contested and the
       * ones that GAIN on Parity Shift, so a generic parse of `params`
       * gets the sign backwards on one of them
       * (docs/ai-referendum-view-design.md §5.1).
       *
       * Backfilled CENTRALLY where the terms decision is raised, not by
       * each of the thirteen construction sites, so a handler cannot
       * forget it — the same treatment `answerChoice.card` gets.
       *
       * Absent where the card's terms name no seats, which is most of
       * them: a clan, a location, a minion or a title names no Methuselah
       * directly. Absent is "cannot say", never "nothing happens".
       */
      perSeat?: Record<SeatId, number>;
    }
  /** Cast all votes from one source, for or against (p. 28). */
  | {
      id: string;
      kind: "castVote";
      label: string;
      /** Minion id, "ballot:<minion>", "edge", "caller",
       *  "card:<cardInstanceId>", "hunted:<minion>" (the hunted vampire's
       *  controller's own votes), or "ownblood:<minion>" (votes that the
       *  vampire's own text sells it). */
      source: string;
      count: number;
      inFavor: boolean;
      /** The tally ignores this vampire's votes in favor (Overseer). They
       *  may be cast all the same, for a card that pays for casting. */
      ignored?: true;
      /** `count` is BALLOTS in the prisci sub-referendum (p. 40), not votes
       *  in the referendum. docs/ballots-design.md §2 */
      ballot?: true;
      /** On a ballot only: how many votes casting it moves toward its side
       *  now, which is 0, 3 or 6 as the block stays, starts or turns.
       *  Stamped for the reason `decided` is: the engine is the one model of
       *  the polling rules. */
      swing?: number;
      /** The vampire whose votes these are, whatever the source — its title
       *  votes and the votes cards gave it (`vote:<minion>`) and the votes it
       *  bought (`blood:<minion>`). All of one vampire's votes go one way
       *  (p. 28). Absent for a Methuselah's own: the Edge, a card, a seat
       *  grant. docs/vampire-votes-design.md §4.4 */
      minion?: MinionId;
      /** Blood the CASTING VAMPIRE burns to cast this way (Alexander
       *  Silverson), or to get the votes at all (Sundown). Already checked
       *  affordable — an option carrying a
       *  toll the voter cannot pay is not enumerated.
       *  docs/crypt-wave-6.md §2 */
      toll?: number;
      /** Who pays the toll, when it is not the vote's own source — a vote
       *  BOUGHT with blood has source `blood:<minion>`, and a ballot
       *  `ballot:<minion>`, which are not minion ids.
       *  docs/referendum-blood-design.md §1 */
      tollFrom?: MinionId;
      /** Blood that `minion` burns once the results are tallied, for this
       *  cast against (Hartmut Stover, Cheval de Bataille). It's no toll: a
       *  vampire with none still votes. Absent once an earlier cast owes it.
       *  docs/sabbat-clans-design.md §8 */
      tallyTax?: number;
      /**
       * Set when the outcome cannot change however this vote is cast —
       * "more for than against passes, ties fail" (p. 28) already decided
       * even if every remaining source opposes it.
       *
       * It is the same value on every option in the decision, like
       * `action.stealth` rather than like `declareBlock.wouldSucceed`, and
       * it is here because the engine is the only thing that knows what a
       * vote source IS. An agent re-deriving it would be a second model of
       * the polling rules.
       *
       * FOR PRICING COSTS ONLY. A referendum can stop being decided when
       * somebody plays a vote-granting card from a hand nobody can see, so
       * this must never gate which WAY a bot votes — only whether it pays
       * a toll or buys votes for an outcome that is already settled
       * (docs/ai-vote-economy-design.md §4).
       */
      decided?: "pass" | "fail";
    }
  /** A blocking vampire's chance to diablerise the acting torpor vampire
   *  after a blocked leave-torpor (p. 24). */
  | { id: string; kind: "diablerizeOffer"; label: string }
  // Influence phase (p. 35–36).
  | {
      id: string;
      kind: "transferToVampire";
      label: string;
      minion: MinionId;
      /**
       * How many cards in this Methuselah's HAND this vampire could
       * actually play — its Disciplines, clan, sect, title and capacity
       * against every card's requirements
       * (docs/richer-options-design.md §7).
       *
       * Influence is the single largest class of real choice in a game
       * (39.6%), and the policy could not ask this: a card's requirements
       * live in the handler registry, which an agent has no access to and
       * should not — re-deriving them would be a second model of the pool.
       * The engine already answers it centrally with `modesPlayableBy`.
       *
       * Measured: the candidates differ on this in 28.1% of the influence
       * choices that have more than one candidate.
       */
      playableCards?: number;
      /** This vampire is a second copy of one that this Methuselah already
       *  has, so it can't come out while the first stays (p. 17). Said to
       *  the deciding seat only, like every option.
       *  docs/anarchs-design.md §8.1 */
      secondCopy?: true;
      /** …and the vampire of theirs that it can merge with (p. 37), said
       *  whether or not the transfers for it are there.
       *  docs/anarchs-design.md §8.8 */
      mergesWith?: MinionId;
      /** The transfers this costs (p. 36). Stated by the engine so the
       *  screen's transfer plan never works it out for itself
       *  (docs/meialua-ideas-design.md §4.2). */
      transfers: number;
    }
  | { id: string; kind: "transferToPool"; label: string; minion: MinionId; transfers: number }
  | { id: string; kind: "cryptDraw"; label: string }
  | { id: string; kind: "influenceOut"; label: string; minion: MinionId }
  /** Merge `minion`, in the uncontrolled region, with the other version of
   *  the same vampire, `with` (p. 37). docs/anarchs-design.md §8.8 */
  | {
      id: string;
      kind: "mergeVampires";
      label: string;
      minion: MinionId;
      with: MinionId;
      transfers: number;
      /** What it makes of the vampire (`mergeResult`): the advanced card's
       *  printed capacity, and the sect and the title that it gives. Stated
       *  here because a card's [MERGED] line is in the registry, which
       *  neither a bot nor the screen may read. */
      capacity: number;
      sect?: Sect;
      title?: VampireTitle;
      city?: string;
    };

export interface DecisionPoint {
  seq: number;
  seat: SeatId;
  window: WindowId;
  options: LegalOption[];
  /** Each of the deciding seat's hand cards that no option names, and
   *  why. Derived on every `decision()`, never stored. Only the deciding
   *  seat's own hand: a reason names card text and the public board.
   *  docs/meialua-ideas-design.md §4.6. A built card whose only options are
   *  plays by hand (`playedByHand`) is here too, with the reason why its
   *  built version can't be played (docs/hand-play-built-cards-design.md §8). */
  unplayable?: Record<CardInstanceId, Refusal>;
  /** For a hand card with some versions on offer, why each other version
   *  isn't, by `versionKey`. Derived, and only the deciding seat's hand, as
   *  above. A version with no recorded reason is left out.
   *  docs/meialua-ideas-design.md §4.6.2 */
  modeRefusals?: Record<CardInstanceId, Record<string, Refusal>>;
}

/** The param of a play that uses an optional cost reducer: the name of the
 *  card that gave it (Inner Essence). docs/tzimisce-design.md §8.4 */
export const COST_CREDIT = "costCredit";

/** The `seat` param of an action played by hand that its player aims at no
 *  other Methuselah (p. 25). docs/hand-play-design.md §9.9 */
export const UNDIRECTED = "undirected";

export function passOption(label = "Pass"): LegalOption {
  return { id: "pass", kind: "pass", label };
}
