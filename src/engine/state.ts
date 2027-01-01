/**
 * Core state for the headless VTES engine (phase 2 kernel).
 *
 * Everything in this file is plain JSON-serializable data — no classes, no
 * closures. The frame stack in GameState.frames IS the sequencing machine's
 * "program counter" (docs/impulse-design.md §2, §9.2). Events are the only
 * record of change; derived values (stealth, bleed, intercept) are never
 * stored — they are folds over the event log (§7).
 *
 * Phase 2 scope: full turn rotation (unlock/master/minion/influence/
 * discard), bleed and hunt, blocking A/B/C, hand-strike combat, library
 * drawing, ousting and victory points. Master cards, politics, influence
 * transfers/crypt, and the wider card pool arrive in later phases behind
 * the same shapes.
 */

export type SeatId = string;
export type MinionId = string;
export type CardInstanceId = string;
export type ActionId = string;

export type DisciplineLevel = "basic" | "superior";
export type Range = "close" | "long";
/** Strikes the engine offers as BUILT-IN options. "combatEnds" is
 *  granted by a rider rather than printed on a card (Night Terrors) —
 *  docs/blocker-riders-design.md §3. */
/** The built-in strike declarations. `hand` is always available;
 *  `combatEnds` and `burnEquipment` are GRANTED by a rider or a card and
 *  offered only while the frame says so. */
export type StrikeKind = "hand" | "combatEnds" | "burnEquipment" | "dodge" | "stealBlood" | "ranged";

/** A specified strike a card has granted, with whatever number it
 *  carries ("strike, ranged: steal 2 blood", Hunger of Marduk superior).
 *  docs/last-combat-design.md §3 */
/** One "burn for +1 intercept" grant on an action (`interceptBurnGrants`). */
export interface InterceptBurnGrant {
  minion: MinionId;
  /** Blood from the blocker, or pool from `payer`. */
  currency: "blood" | "pool";
  /** The Methuselah who pays a pool grant. */
  payer?: SeatId;
  /** "Once this action" — removed when used. */
  once: boolean;
  /** The card that granted it, for the event log. */
  source: string;
}

export interface GrantedStrike {
  kind: StrikeKind;
  amount?: number;
  /** "THIS ROUND, this vampire can strike…" — cleared at the round
   *  boundary, unlike a once-per-combat grant. */
  roundOnly?: boolean;
  /** "ONCE EACH ROUND this combat, this vampire can strike…" (Kraken's Kiss
   *  superior): taking it spends the round, not the grant.
   *  docs/tzimisce-design.md §8.10 */
  eachRound?: true;
  /** The round an `eachRound` grant was last taken in. */
  takenInRound?: number;
  /** "At long range, each round, this minion may strike for 2R damage EACH
   *  STRIKE" (Improvised Tactics): a `ranged` strike of `amount` damage that
   *  taking doesn't spend. `name` is the card's, and `disciplines` what it
   *  required, so Increased Strength adds to it [LSJ 20030611].
   *  docs/anarchs-design.md §8.6 */
  longRange?: { name: string; disciplines: string[] };
}
export type ActionKind =
  | "bleed"
  | "hunt"
  | "leaveTorpor"
  | "diablerize"
  | "rescue"
  /** The basic equip action, equipping from another minion you control
   *  (p. 20). Equipping from the hand is the card's own action. */
  | "equip"
  /** The basic Become Anarch action (p. 24). */
  | "becomeAnarch"
  | "cardEffect";
export type TurnPhase = "unlock" | "master" | "minion" | "influence" | "discard";

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

/** Allies are minions other than vampires (p. 11); the few vampire-only
 *  rules (hunt, torpor, disciplines, influence) gate on this. */
export type MinionKind = "vampire" | "ally";
/** The kinds of source an immunity to damage can name
 *  (`PermanentStatics.immuneToDamageFrom`): "allies and retainers"
 *  (Carolina Vález, §14.17.4), "weapons" (Mictlantecuhtli, §14.17.16). */
export type DamageSourceKind = "ally" | "retainer" | "weapon";

/** Vote-bearing titles (p. 28): primogen 1, prince/baron 2, justicar 3,
 *  Inner Circle 4. Which of these are UNIQUE, and so contestable, is
 *  `titleContestKey` in derived.ts (docs/contested-design.md §1). */
export type VampireTitle =
  | "primogen"
  | "prince"
  | "baron"
  | "justicar"
  | "innerCircle"
  // Sabbat titles (p. 40): bishop 1, archbishop 2, cardinal 3, regent 4.
  // A priscus has no votes, but 1 ballot (`TITLE_BALLOTS`).
  | "bishop"
  | "archbishop"
  | "priscus"
  | "cardinal"
  | "regent"
  // Independent votes (p. 40): "Treat these vampires as if they had
  // titles of their own. These titles are not tied to a sect." Printed
  // "1 vote (titled)" / "2 votes (titled)"; not unique, never contested.
  | "votes1"
  | "votes2"
  // Laibon titles (p. 40): magaji is not unique and cannot be contested;
  // a kholo is unique to its clan. Each gives 2 votes.
  | "magaji"
  | "kholo";

/** Why a title card moved by itself (`PermanentStatics.titleSeeks`): there is
 *  an older vampire who can have the title, or its bearer can't have it any
 *  longer. docs/laibon-design.md §2, K7 */
export type TitleMoveReason = "older" | "unfit";

/**
 * Titles "associated with a particular city" (p. 39–40) — the three the
 * rulebook says can be contested by another claim to the same city, and
 * the only three the V5 crypt prints as "\<title\> of \<city\>". Papillon
 * ("requires a ready vampire with a city title") is the card that needs
 * them; a test re-derives the list from the registry so it cannot rot.
 * docs/blood-locations-design.md §2
 */
export const CITY_TITLES: VampireTitle[] = ["prince", "baron", "archbishop"];

/**
 * The sect each title can only be held by (pp. 39–40): "Baron is a title
 * that can only be held by an Anarch", only Camarilla vampires hold
 * primogen, prince, justicar and Inner Circle, only Sabbat vampires the
 * five Sabbat titles. So a card that requires a title requires that sect
 * too [LSJ 20080603: Open War "requires an Anarch, for eg. Powerbase: Los
 * Angeles"]. A `Record`, so a new title is a compile error until it says.
 * Independent votes "are not tied to a sect" (p. 40), so they map to null.
 * docs/granted-action-requirements-design.md §5
 */
export const TITLE_SECT: Record<VampireTitle, Sect | null> = {
  primogen: "camarilla",
  prince: "camarilla",
  justicar: "camarilla",
  innerCircle: "camarilla",
  baron: "anarch",
  bishop: "sabbat",
  archbishop: "sabbat",
  priscus: "sabbat",
  cardinal: "sabbat",
  regent: "sabbat",
  votes1: null,
  votes2: null,
  magaji: "laibon",
  kholo: "laibon",
};

/**
 * The clans the V5 crypt contains — DERIVED from the registry, not
 * guessed, the same treatment `CITY_TITLES` gets and for the same reason
 * (the "Assamite" filter that matched nothing).
 *
 * Consanguineous Boon is what needs the list, and the rulebook is
 * explicit about which list it is (p. 49): "You must choose an EXISTING
 * clan, **even if no vampires of the chosen clan are in play**." So this
 * is every clan in the pool, not every clan on the table.
 *
 * IT GROWS WITH THE POOL. Widening the crypt beyond the V5 sets took this
 * from the fourteen V5 clans to thirty-five, because the bloodlines and
 * the antitribu arrived with it — and "every clan in the pool" is a
 * rulebook phrase, so a card that offers fourteen of thirty-five is
 * simply wrong. Hand-listed rather than read from the registry so the
 * kernel stays free of the card data; `tests/cards/clan-vocabulary.test.ts`
 * cross-checks it against the registry so it cannot drift.
 * docs/referendum-terms-design.md §1, docs/pool-widening-design.md §3
 */
export const CLANS: string[] = [
  // Bundle K opened the four Laibon legacies: groups 3–4 of Akunanse, Guruhi,
  // and Osebo, and group 4 of Ishtarri (wave K1, config/crypt-groups.json).
  "Akunanse",
  "Banu Haqim",
  "Brujah",
  // Bundle C opened its groups 2–4 (0.11.99, config/crypt-groups.json).
  "Brujah antitribu",
  // Bundle H opened its group 3 (wave H3, config/crypt-groups.json).
  "Caitiff",
  "Gangrel",
  // Bundle I opened groups 3–4 of this one, groups 2–3 of Nosferatu
  // antitribu and group 2 of Ventrue antitribu (wave I1,
  // config/crypt-groups.json).
  "Gangrel antitribu",
  // Bundle J opened its group 4 (wave J1, config/crypt-groups.json). KRCG
  // keeps it apart from Hecata, so it's a clan of its own.
  "Giovanni",
  "Guruhi",
  "Hecata",
  "Ishtarri",
  // Bundle G opened its group 4 (wave G1, config/crypt-groups.json).
  "Kiasyd",
  "Lasombra",
  "Malkavian",
  // Bundle F opened its groups 2–4 (0.13.15, config/crypt-groups.json).
  "Malkavian antitribu",
  "Ministry",
  "Nosferatu",
  "Nosferatu antitribu",
  "Osebo",
  // Bundle G opened its group 2 (wave G2, config/crypt-groups.json).
  "Pander",
  "Ravnos",
  "Salubri",
  "Toreador",
  // Wave 115 opened its groups 4–5 (config/crypt-groups.json).
  "Toreador antitribu",
  "Tremere",
  // Bundle B opened its groups 2–4 (0.11.88, config/crypt-groups.json).
  "Tremere antitribu",
  "Tzimisce",
  "Ventrue",
  "Ventrue antitribu",
];

/**
 * Every Discipline IN THE POOL, as the 3-letter codes a minion's
 * `disciplines` record is keyed by — what "any one Discipline" offers
 * (Vial of Elder Vitae), the p. 49 reading `CLANS` already takes.
 *
 * The same growth rule as `CLANS`, and the same trap in a new place: a
 * Discipline is a property of a VAMPIRE, but a library card carries a
 * discipline REQUIREMENT, and while the two sets agree by accident
 * nothing notices. They stopped agreeing in wave 118: Aidan Lyle brought
 * Chimerstry and Rutor Vicissitude, which vampires HAVE and no library
 * card in the pool yet REQUIRES. So the vampires' set is this list and the
 * library's is a subset of it, asserted in
 * `tests/cards/burn-the-equipment.test.ts` so a widening cannot drift it.
 * Wave 121's Johannes Castelein brought Dementation the same way, and
 * opening Tremere antitribu (0.11.88) brought Obtenebration with Elena
 * Mendoza Vasquez and Kij Dansky. Opening Brujah antitribu (0.11.99)
 * brought Quietus with Rodrigo, and Lady Vadislava brought Necromancy.
 * Opening Kiasyd (wave G1) brought Mytherceria with Dame Hollerton.
 * Opening the Laibon (wave K1) brought Abombwe and Spiritus with the Akunanse.
 * docs/burn-the-equipment-design.md §3, docs/first-blood-tremere-design.md §4,
 * docs/keepers-of-tradition-design.md §0 item 2
 */
export const DISCIPLINES: string[] = [
  "abo",
  "ani",
  "aus",
  "cel",
  "chi",
  "dem",
  "dom",
  "for",
  "myt",
  "nec",
  "obf",
  "obl",
  "obt",
  "pot",
  "pre",
  "pro",
  "qui",
  "ser",
  "spi",
  "tha",
  "vic",
];

/**
 * EVERY Discipline in the game, pool or not: the 32 KRCG codes that are
 * not imbued virtues (`DISCIPLINE_NAMES` minus `VIRTUE_CODES` in
 * `src/cards/catalog.ts`, asserted equal in `tests/cards/as-though.test.ts`).
 * Infernal Pact's "choose a Discipline" offers all of them (owner ruling
 * 2026-12-02, docs/tremere-antitribu-design.md §6.5).
 */
export const ALL_DISCIPLINES: string[] = [
  "abo", "ani", "aus", "cel", "chi", "dai", "dem", "dom", "flight", "for",
  "mal", "mel", "myt", "nec", "obe", "obf", "obl", "obt", "pot", "pre",
  "pro", "qui", "san", "ser", "spi", "str", "tem", "tha", "thn", "val",
  "vic", "vis",
];

/** Every vampire clan the KRCG data prints (imbued creeds left out), for
 *  "choose a clan" (Trophy: Clan Respect). Every one is offered, in the
 *  pool or not, as Infernal Pact offers every Discipline (owner ruling
 *  2026-12-02). */
export const ALL_CLANS: string[] = [
  "Abomination", "Ahrimane", "Akunanse", "Baali", "Banu Haqim", "Blood Brother",
  "Brujah", "Brujah antitribu", "Caitiff", "Daughter of Cacophony", "Gangrel",
  "Gangrel antitribu", "Gargoyle", "Giovanni", "Guruhi", "Harbinger of Skulls",
  "Hecata", "Ishtarri", "Kiasyd", "Lasombra", "Malkavian", "Malkavian antitribu",
  "Ministry", "Nagaraja", "Nosferatu", "Nosferatu antitribu", "Osebo", "Pander",
  "Ravnos", "Salubri", "Salubri antitribu", "Samedi", "Toreador",
  "Toreador antitribu", "Tremere", "Tremere antitribu", "True Brujah", "Tzimisce",
  "Ventrue", "Ventrue antitribu",
];

/** The pool that a predator gains for ousting their prey (p. 37). */
export const OUST_POOL = 6;

export const TITLE_VOTES: Record<VampireTitle, number> = {
  primogen: 1,
  prince: 2,
  baron: 2,
  justicar: 3,
  innerCircle: 4,
  bishop: 1,
  archbishop: 2,
  // The prisci's votes are the block's (`PRISCI_BLOCK_VOTES`), not theirs.
  priscus: 0,
  cardinal: 3,
  regent: 4,
  votes1: 1,
  votes2: 2,
  magaji: 2,
  kholo: 2,
};

/** Ballots a title gives in the prisci sub-referendum: "Each ready priscus
 *  provides 1 ballot" (p. 40). docs/ballots-design.md §2 */
export const TITLE_BALLOTS: Partial<Record<VampireTitle, number>> = { priscus: 1 };

/** "The prisci as a group have 3 votes" (p. 40). docs/ballots-design.md §2 */
export const PRISCI_BLOCK_VOTES = 3;

/** Which way the prisci block's votes go now (p. 40): a tie abstains. */
export type BlockSide = "for" | "against" | "abstain";

/** V5 sects (p. 39). A minion's sect and clan are static facts, set by
 *  fixtures now and parsed from crypt card text at deck import (phase 7).
 *  `laibon` is a printed sect (owner ruling 2026-12-03, Abombwe's "a
 *  Laibon"), and the four legacies opened to the pool in Bundle K
 *  (docs/laibon-design.md §0.1). */
export type Sect = "camarilla" | "anarch" | "sabbat" | "independent" | "laibon";

export interface MinionState {
  id: MinionId;
  name: string;
  kind: MinionKind;
  controller: SeatId;
  /** Whose card this is (p. 16 Rules of Card Ownership): "your cards can
   *  become controlled by other Methuselahs but are never owned by them".
   *  Fixed for the game; `controller` may move (Cave of Apples). Optional
   *  so fixtures need not set it — it defaults to `controller` at entry.
   *  Read it, not `controller`, for "their owner's …" effects. */
  owner?: SeatId;
  /** Blood counters for vampires; life for allies (the rulebook says ally
   *  life IS blood counters from the bank, p. 22). An ally at 0 is burned;
   *  ally life may exceed `capacity` and does not drain off (p. 11). */
  blood: number;
  /** Vampire capacity; for allies, the printed starting life (reference —
   *  not a cap). */
  capacity: number;
  /** "…that vampire gets -1 capacity" (Violet Tremain): how much capacity
   *  this vampire has lost, for good, kept if it goes back to the
   *  uncontrolled region [LSJ 20051103]. Read only by `capacityOf`, which
   *  never goes below 1. docs/tzimisce-design.md §8.6 */
  capacityLoss?: number;
  /** Pool cost as printed — recorded for allies, whose "cost" is what
   *  effects compare against (Cave of Apples: "…equals or exceeds their
   *  capacity or cost"). Undefined for vampires, who use `capacity`. */
  cost?: number;
  strength: number;
  bleedAmount: number;
  locked: boolean;
  /** Wake effect active for the current action — does NOT unlock (p. 44). */
  awake: boolean;
  inTorpor: boolean;
  /** GOING to torpor, not there yet: "only usable when a vampire … is going
   *  into torpor … to prevent that vampire from going to torpor" (Minor
   *  Boon). Set only when some Methuselah could play into the `torpor`
   *  window, which opens once no combat is underway [RTR 19950509-2]; until
   *  then the vampire is neither ready nor in torpor. `other` is the
   *  opposing combatant, kept for the combat-leave hooks (Dead Pool) that
   *  fire when the vampire actually arrives. `rushBy` is the combat's
   *  `CombatFrame.rushBy`, kept for the hooks that fire if it is KEPT OUT
   *  (Bravo: "if he or she is still ready"). docs/boons-design.md §4 */
  /** Anathema's trigger has fired: this vampire's blood was reduced to 0
   *  in combat while it carried `burnWhenEmptiedInCombat`. The seat that
   *  controlled the opposing minion then, who gains the pool. Set in
   *  `emit`, consumed by the `settle` sweep once the effect that emptied it
   *  has finished. docs/brujah-camarilla-design.md §9 */
  emptiedInCombatFor?: SeatId;
  torporPending?: {
    other: MinionId | null;
    /** The seat that controlled `other` when the vampire went — Bounty
     *  pays that Methuselah even if `other` has left play since. */
    otherSeat?: SeatId | null;
    by?: MinionId | null;
    rushBy?: MinionId | null;
  };
  /** "…will not go to torpor until combat ends but is still considered
   *  wounded" (Undead Persistence). Ready, so the vampire fights on, but
   *  damage treats it as wounded and it cannot be sent to torpor again
   *  until its combat ends. docs/commons-design.md §4.1 */
  torporDeferred?: boolean;
  /** ABOUT TO BE BURNED: "only usable if this vampire would be burned"
   *  (Reform Body). Set only when this vampire's controller could answer
   *  (`BurningFrame`); the burn, with everything that follows from it, waits
   *  for that window to close. docs/tzimisce-design.md §8.10 */
  burnPending?: BurnPending;
  /** Discipline name -> level, e.g. { dom: "superior" }. What the minion
   *  really HAS: an ally's "as a vampire" levels are `playsAsVampire`. */
  disciplines: Record<string, DisciplineLevel>;
  /** "This ally may play cards that require basic Animalism AS A VAMPIRE"
   *  (p. 11). A play permission, not a Discipline: "they do not actually
   *  have those Disciplines" [LSJ 19980303]. Read only by
   *  `asThoughGrants`. docs/tremere-antitribu-design.md §6.3 */
  playsAsVampire?: Record<string, DisciplineLevel>;
  /** One bleed action per minion per turn (p. 20). */
  bledThisTurn: boolean;
  /** This minion's bleed action of 1 or more succeeded this turn (p. 20):
   *  what "who did not successfully bleed this turn" asks (Song of Pan). Set
   *  where the bleed succeeds, and cleared on TurnBegan.
   *  docs/lasombra-design.md §8.10 */
  bledSuccessfullyThisTurn?: boolean;
  /** One political action per vampire per turn (p. 24). */
  calledPoliticalThisTurn: boolean;
  /** "…who did not hunt during that minion phase" (Thirst). Set when a
   *  HUNT is announced, not when it succeeds — *"the hunt need not be
   *  successful for a vampire to avoid the effect"* [LSJ 20050727] —
   *  and reset with the rest of the per-turn latches at the controller's
   *  unlock phase. docs/gehenna-events-design.md §2 */
  huntedThisPhase?: boolean;
  /** "Vampires who commit diablerie ignore this effect until a Gehenna
   *  event is played" (The Slow Withering). Set when this vampire
   *  diablerises, cleared for EVERY minion the next time any Gehenna
   *  event is played. docs/gehenna-taxes-design.md §2 */
  ignoresGehennaTax?: boolean;
  /** The `turnNumber` of this vampire's latest diablerie, for "has
   *  committed diablerie since your last turn" (Rogue). Written as the
   *  diablerie happens, because nothing else remembers who diablerized
   *  whom. docs/marked-vampires-design.md §3 */
  lastDiablerieTurn?: number;
  /** The `turnNumber` this vampire was PUT INTO PLAY, for "put into play
   *  since your last turn" (Toy Chest Test). Stamped where a vampire
   *  enters play — from the uncontrolled region or as a token — and kept
   *  through a change of control, which is not entering play.
   *  docs/brujah-antitribu-design.md §5.2 */
  enteredPlayTurn?: number;
  /** The INFLUENCE PHASE in which this vampire last went from an uncontrolled
   *  region to a ready one, for "was moved to the ready region in any
   *  Methuselah's influence phase" (New in Town) and "entered your ready
   *  region during your last influence phase" (Legendary Vampire): the turn,
   *  whose phase it was, and whose region. Written by `VampireEnteredPlay`,
   *  and cleared by an entry at any other time. A token doesn't come from the
   *  uncontrolled region, and a merge isn't an entry [LSJ 20030519-2]. Absent
   *  in a game saved without it, which reads as no such entry.
   *  docs/laibon-design.md §2, K2 */
  enteredInInfluence?: { turn: number; phaseOf: SeatId; region: SeatId };
  /** "…not usable on a vampire that HAS BEEN contested" (Toy Chest Test):
   *  set when a contest for this vampire begins, and never cleared, so a
   *  vampire that won its contest still reads as contested. §5.2 */
  contested?: true;
  /** "…unlocks at the end of the turn" (NRA PAC) — recorded on the minion
   *  when the equip succeeds, because the promise outlives the card that
   *  made it [LSJ 20080619]. docs/table-rule-events-design.md §2 */
  unlocksAtEndOfTurn?: boolean;
  /** "If the action to equip with the Powder is successful, unlock the
   *  acting minion during the NEXT DISCARD PHASE" — the same promise as
   *  `unlocksAtEndOfTurn`, kept on the minion for the same reason, and
   *  spent as the next discard phase opens.
   *  docs/equip-unlocks-design.md §2 */
  unlocksInDiscardPhase?: boolean;
  /** "A vampire can gain blood from only one hunting ground each turn" —
   *  reset at the controller's unlock phase. Optional (undefined = false). */
  usedHuntingGroundThisTurn?: boolean;
  /** Corruption counters on this minion, keyed by the seat that placed them
   *  ("your corruption counters" — The Platinum Protocol, Cave of Apples). */
  corruption?: Record<SeatId, number>;
  /** Named counters sitting on this minion that belong to no particular
   *  Methuselah: "hostage" (Carver's Meat Packing), "nightmare" (Week of
   *  Nightmares). Distinct from `corruption`, which is keyed by the seat
   *  that placed it. */
  counters?: Record<string, number>;
  /** The title this vampire HOLDS, which it may not benefit from: a title
   *  that doesn't fit the sect is dormant (p. 39). A rule or a card that
   *  asks what title a vampire has reads `effectiveTitle` (derived.ts), and
   *  only bookkeeping reads this. Null for untitled vampires and all
   *  allies. docs/anarchs-design.md §8.2 */
  title: VampireTitle | null;
  /** "Sterile vampires cannot perform actions to put new vampires in
   *  play" (glossary, p. 42). A real rulebook trait that **no V5 card
   *  grants** — only the two cards that require a non-sterile actor even
   *  mention it — so nothing sets this today and the filter correctly
   *  passes every vampire. It belongs here rather than nowhere because
   *  phase 7's crypt importer is where it would come from, exactly as
   *  `clan`/`sect`/`title` are set by fixtures now.
   *  docs/token-vampire-design.md §4 */
  sterile?: boolean;
  /** "The chosen minion becomes Red List" (Red List): a trait
   *  [LSJ 20081120-1] that no card in play carries, so it stays with the
   *  minion through torpor, a change of control and a merge, and goes when
   *  the minion leaves play. `isRedList` is the one question.
   *  docs/red-list-design.md §8 */
  redList?: true;
  /** The Path of Enlightenment this vampire follows ("Cathari", "Power and
   *  the Inner Voice", "Death and the Soul").
   *
   *  **Nothing in the V5 pool can set this.** Six cards FILTER on a Path
   *  and none grants one — the master cards that do are legacy, which the
   *  scope lock excludes. So the set of Path-following vampires is
   *  permanently empty here, which makes a POSITIVE filter match nothing
   *  and a NEGATIVE one match everything (docs/path-cards-design.md §2).
   *  Modelled anyway because the filters must read something, and because
   *  the day the pool widens the three cut Path cards become ordinary
   *  work rather than a redesign. */
  path?: string;
  /** The city a city title belongs to — "Camarilla Prince of MELBOURNE"
   *  (p. 39–40). A printed crypt trait, read straight off the card text
   *  like clan, sect and path, and set by the importer. It is the whole
   *  key of a title contest: prince, baron and archbishop of the same
   *  city contest each other. docs/contested-design.md §6 */
  titleCity?: string;
  /**
   * The title claim this vampire is currently CONTESTING (p. 18).
   *
   * "While the title is being contested, the vampires involved in the
   * contest are treated as if they have no title" — so `title` is set to
   * null and the claim parks here, and `effectiveTitle` answers null.
   * Winning restores it from here; yielding drops it for good.
   */
  titleContest?: { title: VampireTitle; city?: string };
  /** A minion that is NOT a unique card, so it never contests: the two
   *  token vampires, which print "non-unique" in as many words. Every
   *  other vampire is a crypt card, and "all crypt cards represent unique
   *  minions" (p. 17). docs/token-vampire-design.md, contested-design §3 */
  nonUnique?: boolean;
  /** Clan (e.g. "Gangrel") and sect — static crypt facts for "Requires a
   *  …" gating and clan-locked cards. Null for allies and untagged. */
  clan: string | null;
  sect: Sect | null;
  /** A recruited ally "cannot act this turn" (p. 22) — blocking is fine.
   *  Cleared at end of turn; NOT set when entering play by other means. */
  cannotActThisTurn: boolean;
  /** "Take control of them UNTIL THE END OF YOUR TURN" (Puppet Master
   *  superior) — the seat control goes back to. Every other control
   *  change in the engine is permanent; this one reverts in `endTurn`,
   *  beside `cannotActThisTurn`, and takes everything on the minion back
   *  with it (p. 16). docs/taking-actions-design.md §3 */
  controlRevertsTo?: SeatId;
  /** WHEN the loan above ends. Absent means "the end of your turn", which is
   *  what every borrow meant before Malkavian Dementia arrived with "until your
   *  NEXT UNLOCK PHASE" — a whole turn longer, because the borrower acts with
   *  the minion first and gives it back on the way into their following turn.
   *  A second field rather than a second mechanism: one return address, one
   *  sweep per moment. docs/borrowed-minions-design.md §2 */
  controlRevertsAt?: "endOfTurn" | "borrowerUnlock" | "borrowerNextTurnEnd";
  /** "The chosen minions cannot play reaction cards, block or cast votes
   *  or ballots this turn" (Expulsion). It does NOT stop them acting —
   *  `canAct` is a separate predicate and the card does not say so.
   *  Cleared on TurnBegan. docs/abstain-gate-design.md */
  expelledThisTurn?: boolean;
  /** "Does not unlock as normal during their next unlock phase" in its
   *  one-shot form (Stolen Police Cruiser, On the Qui Vive's ally rider):
   *  consumed by the next unlock sweep. The persistent form lives on the
   *  card in play as PermanentInPlay.preventsUnlock. */
  skipNextUnlock?: boolean;
  /** "…doesn't unlock as normal during the unlock phase as long as he or
   *  she remains in torpor" (Wooden Stake). On the vampire, not on the
   *  card, because it goes on if the Stake is burned or moved
   *  [LSJ 19980831]. Cleared by `LeftTorpor`.
   *  docs/brujah-antitribu-design.md §10.4 */
  noUnlockWhileInTorpor?: boolean;
  /** The Wooden Stake that sent this vampire to torpor, while they're on
   *  their way. It moves onto them when they ARRIVE (owner, 2026-12-22),
   *  so a trip that is stopped (`TorporPrevented`) clears it. */
  stakedBy?: CardInstanceId;
  /** "In the resulting blood hunt referendum, this vampire gets an additional
   *  2 votes" / "…each anarch gets an additional vote" (Cloak of Blood,
   *  Stealing Years) — seeded on the DIABLERIST by the card that performed
   *  the diablerie and consumed by the hunt it calls, which is the only
   *  referendum the clause can mean. docs/torpor-prey-design.md §4 */
  bloodHuntVoteRiders?: Array<{ minion?: MinionId; sect?: Sect; alsoCounts?: MinionId[]; amount: number }>;
  /** "…gain 1 level of any one Discipline UNTIL YOUR NEXT UNLOCK PHASE"
   *  (Vial of Elder Vitae). The card is burnt to pay for it, so there is
   *  no permanent left to hang a static on and the boost lives on the
   *  minion — the `skipNextUnlock` shape, and cleared at the same one
   *  place: the controller's unlock sweep. Read through `disciplinesOf`,
   *  where it behaves exactly like `PermanentStatics.disciplineBoost`.
   *  docs/burn-the-equipment-design.md §3 */
  disciplineBoostUntilUnlock?: string;
  /** "…this Tzimisce can burn 1 blood during your NEXT DISCARD PHASE to
   *  unlock" (Fiendish Tongue). The action card that granted it is burnt
   *  at resolution (p. 27), so there is no card in play to hang an
   *  ability on and the permission lives on the minion; the option is a
   *  built-in, the way a granted press or maneuver credit is. Cleared on
   *  TurnBegan — "your NEXT discard phase" is one chance, and the bleed
   *  necessarily happened earlier in the same turn.
   *  docs/last-buildable-design.md §1 */
  discardPhaseUnlock?: boolean;
  /** The same permission with no blood to burn: "if Antonio performs a
   *  political action whose referendum passes, he can unlock during the
   *  discard phase" (Antonio Delgado). Cleared on TurnBegan too.
   *  docs/lasombra-design.md §8.9 */
  discardPhaseUnlockFree?: boolean;
  /** "…this vampire can perform this action again this turn, with the cost
   *  increased by 1 blood (cumulative)" (Nocturn superior): the blood that
   *  each named card costs this minion on top of its price. Cleared on
   *  TurnBegan. docs/lasombra-design.md §8.8 */
  actionSurcharge?: Record<string, number>;
  /** "…the acting vampire gets +X votes" (Political Struggle): votes that
   *  stay with this vampire after the card that gave them has burned
   *  (§5, question 14). docs/lasombra-design.md §8.9 */
  votesGained?: number;
  /** Card names this minion has played since its controller's last unlock
   *  phase — for "between their unlock phases" limits (On the Qui Vive). */
  playedSinceUnlock: string[];
  /** "…cannot perform the same action again this turn" (Change of Target,
   *  Obedience). Action KEYS: the card's name for an action announced by
   *  a card, the `ActionKind` otherwise. Cleared on TurnBegan.
   *  docs/end-action-design.md §4 */
  cannotRepeat?: string[];
  /** The printed title and city, kept the first time either changes in
   *  play, so a vampire moved back from an ash heap comes back as printed
   *  [LSJ 20040726] (hand play §12.10.4). */
  printedTitle?: { title: VampireTitle | null; titleCity?: string };
  /** The printed sect, kept the first time it changes in play, for the same
   *  return as printed. docs/anarchs-design.md §8.2 */
  printedSect?: Sect | null;
  /** The printed Disciplines, kept the first time a level is gained for
   *  good (`DisciplineGained`), so a merge can give the levels gained in
   *  play to the advanced card's. docs/anarchs-design.md §8.8 */
  printedDisciplines?: Record<string, DisciplineLevel>;
  /** MERGED (p. 37): "treated as a single vampire card … until the vampire
   *  is burned", and here are its two cards, for that moment and for the
   *  screen. Present exactly while the vampire is merged. The vampire is
   *  this record, under the ID of the card that was in play first, with the
   *  advanced card's name and traits; both cards' own text rides in
   *  `attached` (`isOwnCard`). docs/anarchs-design.md §8.8 */
  merged?: MergedCards;
  /** Equipment, retainers, and on-vampire masters (Blood Doll). */
  attached: PermanentInPlay[];
  /** "…turn this weapon face down (OUT OF PLAY) until the end of the action"
   *  (Kerrie): cards that come back to `attached` then. Kept apart, as a
   *  contested card is, so nothing that reads what a minion has can find
   *  one. They stay with the minion wherever it goes, and burn with it
   *  (owner, docs/laibon-design.md §5 question 17).
   *
   *  A title card whose title is contested is here too (Guruhi Kholo), until
   *  the contest ends [LSJ 20070808-2]. It has the "title" tag, and only the
   *  end of the contest turns it up. */
  turnedDown?: PermanentInPlay[];
}

/** The two cards of a merged vampire, each as printed: a card with its own
 *  ID, its own owner, and nothing on it but its own text. */
export interface MergedCards {
  base: MinionState;
  advanced: MinionState;
}

export interface CardInstance {
  id: CardInstanceId;
  /** Key into the handler registry. */
  name: string;
  /** A burnt VAMPIRE's card sitting in its owner's ash heap (p. 34).
   *
   *  Crypt cards have no handler, so every filter that asks the registry
   *  about a card ("is it an ally?", "what does it cost?") already skips
   *  them. This flag exists for the filters that do NOT ask — "a LIBRARY
   *  card at random in their ash heap" (The Gate of Acheron) and plain
   *  count removals — which would otherwise silently start counting
   *  vampires (docs/ledger-closeout.md §9). */
  crypt?: true;
  /** A burnt vampire's CAPACITY, recorded as it goes to the ash heap.
   *
   *  The ash heap kept a name and nothing else, which is fine while every
   *  reader only counts cards — and wrong the moment one asks a burnt
   *  vampire a question about itself ("gain pool equal to half its
   *  capacity", Redeem the Lost Soul). Going back to the registry by NAME
   *  would work for printed vampires and answer nothing for a TOKEN
   *  vampire, which has no registry entry at all
   *  (docs/token-vampire-design.md). docs/ash-heap-resource-design.md §2 */
  capacity?: number;
  /** Written as a burnt MINION is filed (hand play §12.10.4 question 19):
   *  only a controlled minion is burned FROM PLAY; an uncontrolled or
   *  contested one isn't [ANK 20210813] (Blessed Resilience). */
  burnedFromPlay?: true;
  /** The `turnNumber` it burned on, for "burned since your last turn"
   *  [LSJ 20020429] (Daemonic Possession). */
  burnedTurn?: number;
  /** The seat that controlled it as it burned ("a minion that was
   *  controlled by another Methuselah", Daemonic Possession). */
  burnedController?: SeatId;
  /** A burnt vampire's Disciplines, kept as `capacity` is ("superior
   *  Fortitude and superior Necromancy", Blessed Resilience). */
  disciplines?: Record<string, DisciplineLevel>;
  /** A burnt vampire as it would come back: fresh, with no blood,
   *  counters, cards or effects [LSJ 20040726], its printed title
   *  restored. A token vampire has no printed card, so this is how it
   *  comes back at all. Read by `MinionMovedFromAshHeap`. */
  printed?: MinionState;
}

/** A move of a minion card from an ash heap into play (hand play §12.10.4
 *  build 2), read by `ashReviveChoices` and `moveMinionFromAshHeap`.
 *  `blood` is blood for a vampire and life for an ally ("with 1 blood or
 *  life"); 0 is "with no blood". */
export interface AshRevive {
  from: "ownVampire" | "burnedFromOthersControl" | "ownBurnedFromPlay";
  region: "uncontrolled" | "ready";
  blood: number;
  lock?: true;
  /** Every Discipline here at superior on the burnt vampire. */
  superior?: string[];
}

/** Static modifiers a permanent contributes while in play. */
/** What a `PlayCostMod` can key on. A dual-typed card counts as the type it
 *  is played as, not both [PIB 20150924-2]: `costTypesOf` (compile.ts) and
 *  `typesAsPlayed` (derived.ts). "strike" is narrower than a type line: a
 *  combat card whose chosen mode sets a strike. */
export type PlayCostCardType =
  | "reaction"
  | "combat"
  | "strike"
  | "action"
  | "actionModifier"
  | "master"
  | "ally"
  | "retainer"
  | "equipment"
  | "politicalAction"
  /** An EVENT (p. 37). Nothing in the pool prices one today, but the type
   *  is printed and `central-queries` requires every library card to name
   *  one — the cost vocabulary is the printed type line, not the set of
   *  types somebody has written a modifier for. */
  | "event";

/**
 * "Cards requiring Dominate cost other minions +1 blood" / "reaction
 * cards cost +1 blood or life" / "recruit ally actions cost this vampire
 * −1 blood or pool" — one shape for every play-cost modifier, read by
 * `playCostFor` in derived.ts (docs/play-cost-design.md §2).
 *
 * Every filter that is PRESENT must match; an absent filter does not
 * constrain. Amounts are signed and the total is clamped at zero.
 */
/** What a "do not replace until …" clause can wait for, when it waits for
 *  an event rather than a phase. docs/gehenna-taxes-design.md §1 */
export type DelayedDrawCondition =
  | "vampireLeavesTorpor"
  | "diablerie"
  | "preyOusted"
  | "titledVampireTorpor"
  /** "…until a vampire SUCCESSFULLY HUNTS" (Restricted Vitae) — released by
   *  `payHunt`, the one place a hunt is known to have gained blood.
   *  docs/hunt-success-design.md §5 */
  | "vampireHunts";

/** What a played card is owed once the as-played window has closed: "even
 *  drawing to replace cards, comes after this time period" (p. 7).
 *  docs/replacement-timing-design.md §3 */
export interface OwedDraw {
  seat: SeatId;
  /** The replacement is still to be drawn. Absent once it is drawn, or if
   *  the card draws none now (a store play, a "do not replace until"). */
  draw?: true;
  /** The minion play, for `replaceBonusDraw`. */
  by?: PlayedBy;
  /** Ask the cards that print "when <this vampire> plays a card" (Ira
   *  Rivers), after the replacement. */
  askPlayed?: true;
}

/** Where a card's own "do not replace until …" clause held its draw — one
 *  case per branch of `scheduleReplacement`, so a cancel can take exactly
 *  that hold back. docs/out-of-turn-cancels-design.md §5 */
export type HeldReplacement = (
  | { kind: "afterResolve" }
  | { kind: "afterCombat" }
  | { kind: "turn" }
  | { kind: "unlock" }
  | { kind: "condition"; until: DelayedDrawCondition }
  | { kind: "whileInPlay" }
  | { kind: "discard" }
  | { kind: "influence" }
  | { kind: "afterAction"; actionId: string }
  /** An ACTION card's own "do not replace until after this action" (Arson,
   *  Baseball Bat): held on the card play until the card announces its
   *  action, then moved onto that action's `drawAfter`.
   *  docs/equip-unlocks-design.md §3 */
  | { kind: "ownAction" }
  /** One card, drawn as soon as the card has resolved, because its own
   *  effect reaches that draw (Infernal Pursuit superior).
   *  docs/brujah-camarilla-design.md §14.4 */
  | { kind: "resolve" }
) & {
  /** Who played the card and what it was, carried to the moment the
   *  replacement is drawn (`replaceBonusDraw`). */
  by?: PlayedBy;
};

/**
 * What `replaceBonusDraw` asks about a replaced card: the minion that played
 * it, whether as an acting minion (Learjet), its types as played ("a combat
 * card Vladimir played"), and the Disciplines that the mode requires ("a card
 * requiring Vicissitude Duality played"). Written down as the card is played,
 * because the draw can come turns later. All of it is public.
 * docs/tzimisce-design.md §8.9
 */
export interface PlayedBy {
  minion: MinionId;
  acting?: true;
  types: PlayCostCardType[];
  requires: string[];
}

/** One delayed replacement draw owed to `seat` for a card a minion played.
 *  docs/malkavian-design.md §7.2 */
export interface ReplaceBy {
  seat: SeatId;
  by: PlayedBy;
}

/** One replacement whose "do not replace until …" is over, but that isn't
 *  drawn yet. docs/held-hand-size-design.md §3 */
export interface DrawDue {
  seat: SeatId;
  by?: PlayedBy;
}

/** One replacement that brings additional cards (Infernal Pursuit).
 *  "Replace and draw the additional cards one replacement at a time,
 *  discarding each time X cards" [ANK 20180925-1].
 *  docs/brujah-camarilla-design.md §14.4 */
export interface ReplaceExtraOwed {
  seat: SeatId;
  /** The replacement itself isn't drawn yet: an earlier one is unfinished. */
  waiting: boolean;
  /** Additional cards still to draw. */
  left: number;
  /** Additional cards that arrived and aren't discarded for yet. */
  drawn: number;
  /** The hand before the last additional draw, which may be a question. */
  handWas?: number;
  /** The play it replaces, for `replaceBonusDraw`. */
  by?: PlayedBy;
}

export interface PlayCostMod {
  amount: number;
  /** Which resource the modifier moves. `bloodOrLife` is the
   *  ally-payable form (p. 22) and resolves identically to `blood`
   *  today — see the design doc §4. */
  pays: "blood" | "pool" | "bloodOrLife" | "bloodOrPool";
  cardTypes?: PlayCostCardType[];
  /** "NON-COMBAT cards" (Jane Sims): every card but these types. */
  exceptCardTypes?: PlayCostCardType[];
  /** "Does not burn blood to pay the cost" (Dragos): the blood cost becomes
   *  0 after every other modifier, so a surcharge is waived too. The pool
   *  cost stands, and so does a "burn blood" effect [LSJ 20090107].
   *  docs/tzimisce-design.md §1, wave E2 */
  waivesBlood?: true;
  /** Exact printed card name (Villein names *Minion Tap*). */
  cardName?: string;
  /** KRCG abbreviations: the card's chosen mode must require one of
   *  these (Libertas). Uses `CardHandler.requiresDisciplines`, built for
   *  docs/discipline-filtered-design.md. */
  requiresDiscipline?: string[];
  /** "…a ghoul ally REQUIRING A TZIMISCE" (Szlachta Assistant) — the
   *  clan half, off `CardHandler.requiresClans`. */
  requiresClan?: string[];
  /** "Cards requiring Obtenebration cost LASOMBRA 1 fewer blood" (the Path
   *  masters): the clan of the vampire that PAYS, under any controller.
   *  `requiresClan` asks for the clan icon on the card instead. */
  payerClan?: string[];
  /** "…a GHOUL ally" — a printed sub-type, off
   *  `CardHandler.permanentTags`. docs/retainer-wave-design.md §4 */
  tags?: string[];
  /** "Cards requiring Hecata AND/OR Oblivion" (Roger de Camden): treat
   *  `requiresClan` and `requiresDiscipline` as a UNION rather than the
   *  default intersection. One modifier rather than two, so a card
   *  matching both is charged once. docs/crypt-wave-4.md §2 */
  clanOrDiscipline?: boolean;
  /** "Minion cards that CHANGE THE TARGET OF A BLEED action cost +1"
   *  (Narrow Minds) — matched on what the card DOES, off
   *  `CardHandler.redirectsBleed`, because the printed clause names an
   *  effect and not a type or a name. docs/events-design.md §3 */
  redirectsBleed?: boolean;
  /** "Cards requiring 1 or more Disciplines AT THE SUPERIOR LEVEL cost +1
   *  blood" (The Slow Withering) — a property of the chosen MODE, not of
   *  the card, which is why it rides on `PricedCard.requiresSuperior`
   *  rather than on a printed field. docs/gehenna-taxes-design.md §2 */
  requiresSuperiorDiscipline?: boolean;
  /** "Vampires who commit diablerie ignore this effect until a Gehenna
   *  event is played" (The Slow Withering) — the exemption is on the
   *  MINION (`ignoresGehennaTax`), so the modifier only has to say that it
   *  honours one. */
  exemptDiablerists?: boolean;
  /** Whom the modifier charges, relative to the card in play that
   *  radiates it: the minion it sits on, or everyone else. */
  minions?: "bearer" | "others";
  /** Charges ONE named minion ("combat cards cost the OPPOSING vampire
   *  +1 blood", Terror Frenzy superior). Unlike `minions`, this needs no
   *  bearer, so it is what a frame-scoped modifier uses. */
  minionId?: MinionId;
  /** Consumed by the first card it applies to (Unleashing the Bestial
   *  Soul superior, "the NEXT reaction card"). Matched freely during
   *  enumeration and removed only at payment, so enumeration stays a
   *  pure read. */
  once?: boolean;
  /** "Once this combat, this vampire CAN reduce the cost of a combat card
   *  they play" (Inner Essence): the name of the card that gave it. It
   *  prices a play only when the player says so, because "optional cost
   *  reducers can be used when the card is played" (p. 8). Read through
   *  `withCostCredit`. docs/tzimisce-design.md §8.4 */
  optional?: string;
  /** "…while this Anarch is acting, attempting to block or in combat"
   *  (Libertas) — the bearer must currently be engaged for the modifier
   *  to bite. Only meaningful on a modifier radiated by a card in play,
   *  where there IS a bearer. */
  whileBearerEngaged?: boolean;
  /** "In combat, strike cards cost THE OPPOSING MINION +1 blood or life"
   *  (Djeneba), "…cost opposing YOUNGER vampires +1 blood" (Algirdas) —
   *  the payer is whoever is fighting the bearer right now.
   *
   *  A different question from `whileBearerEngaged`, which asks whether
   *  the BEARER is engaged and then charges by `minions`. Resolved off
   *  the live combat frame on every read, never stored: a combat ends
   *  four different ways (docs/retainer-wave-design.md §1).
   *  docs/crypt-wave-5.md §4 */
  opposingBearer?: { youngerOnly?: boolean };
  /** The modifier applies when the card being played TARGETS the minion
   *  this modifier's card sits on ("master cards targeting this minion
   *  cost 1 additional pool", Secure Haven; "Villein costs +1 pool to
   *  play ON THIS VAMPIRE"). A different question from `minions`, which
   *  asks who PAYS — both can hold at once.
   *  docs/granted-bleed-and-target-costs-design.md §2 */
  onTarget?: boolean;
  /** "Cards named Minion Tap cost YOU +1 pool" (Villein) — the
   *  controlling Methuselah alone, not the whole table. */
  controllerOnly?: boolean;
  /** This modifier was applied by a FRENZY card (Terror Frenzy superior)
   *  — the provenance a "cancel the effects of frenzy cards already used
   *  on this vampire" clause needs to remove exactly what a frenzy card
   *  put there. docs/round-recurring-combat-design.md §6 */
  fromFrenzy?: boolean;
}

/**
 * A static that applies only during certain actions
 * (docs/conditional-statics-design.md §2). Every condition PRESENT must
 * hold; an absent one does not constrain, so `{ stealth: 1 }` alone would
 * be the unconditional case.
 */
export interface ConditionalStatic {
  stealth?: number;
  intercept?: number;
  /** Crypt cards carry conditional bleed, strength and votes as freely as
   *  conditional stealth ("while your prey has 10 or fewer pool, Üresség
   *  gets +1 vote and +1 bleed"), so the four traits the engine already
   *  derives are all available here (docs/crypt-wave-1.md §2). */
  bleed?: number;
  strength?: number;
  votes?: number;
  /** "…you get +1 hand size" (Carmelita Neillson, Khin Aye). Read by
   *  `handSizeOf`, which asks with NO action — so a static combining this
   *  with an action condition would never apply. */
  handSize?: number;
  /** "If Ingrid is ready at the start of your influence phase, you get +2
   *  transfers": read once, as the influence phase grants transfers
   *  (§9.7 group 4). */
  transfers?: number;
  /** "WHILE <this vampire> IS READY" (Carmelita Neillson). A vampire's
   *  ability works in torpor [LSJ 20011022], so ready is a condition only
   *  where the card prints it — Khin Aye does not (tremere-antitribu §6.7). */
  whileReady?: true;
  /** "While /Ludmijla Rakoczy/ is ready" (Rurik Rakoczy): a vampire of this
   *  printed name, under any controller. docs/tzimisce-design.md §1, E2 */
  whileReadyNamed?: string;
  /** Built-in action kinds (bleed, hunt, diablerize, …). */
  actionKinds?: ActionKind[];
  /** "Recruit and employ actions" — an ally or retainer played as an
   *  action announces as `cardEffect` like any other action card, so what
   *  tells them apart is the printed type of the announcing card. */
  actionCardTypes?: PlayCostCardType[];
  /** "…during actions to PUT VAMPIRES IN PLAY" (João Bilé) — a property of
   *  the announcing card, read off `ActionAnnounced.cardTags` (the
   *  announcing handler's `permanentTags`). The tag is `putsVampireInPlay`.
   *  `actionTagsOf` (compile.ts) derives it for every action whose card becomes
   *  a vampire. docs/first-blood-ventrue-design.md §1,
   *  docs/hand-play-design.md §12.5 path 2 */
  actionCardTags?: string[];
  /** "…when bleeding with an action card that REQUIRES PRESENCE [pre]" (Shasa
   *  Abu Badr), "…when attempting an action that requires Presence" (Marijava
   *  Ghoul): KRCG codes, any one of them. The version of the card that was
   *  played decides [LSJ 20011204-3] [PIB 20130704]. An action granted by a
   *  card in play requires nothing by itself [LSJ 20080604]. Read off
   *  `ActionAnnounced.cardDisciplines`. docs/laibon-design.md §2 */
  actionCardDisciplines?: string[];
  /** "…during actions directed at their controller" (Abbot, Guardian
   *  Angel) — read against the minion this static sits on. */
  directedAtController?: boolean;
  /** "The BEARER WITH AUSPEX [aus] gets +1 intercept" (Bowl of
   *  Convergence) — the first condition that is about the bearer rather
   *  than about the action. Read through `disciplinesOf`, never the
   *  printed field: a granted Auspex switches the card on and losing the
   *  granting master switches it off again, so it cannot be settled when
   *  the card attaches. docs/last-equipment-modifiers-design.md §2 */
  bearerDiscipline?: { discipline: string; level?: DisciplineLevel };
  /** "This RAVNOS gets +1 bleed" (Treasured Samadji) — equipment that
   *  names its bearer is used only by that type of bearer (p. 41), and
   *  another clan's minion can take it once it's in play
   *  [ANK 20180719-3]. docs/brujah-antitribu-design.md §10.6 */
  bearerClan?: string;
  /** `bearerClan` for a sect: "This ANARCH gets +1 bleed" (Stolen Police
   *  Cruiser). docs/red-list-design.md §8 */
  bearerSect?: Sect;
  /** "…during DIRECTED actions" / "…during UNDIRECTED actions" (The
   *  Dowager, Castellan, Ariane). Narrower than `directedAtController`,
   *  which also asks *who* the action names. */
  actionDirected?: boolean;
  /** A condition on the ACTING minion rather than on the action — "−1
   *  intercept against TITLED vampires" (Bret Stryker), "+1 intercept
   *  against YOUNGER Lasombra" (Azucena). `currentIntercept` already
   *  looks the actor up (docs/opposing-statics-design.md), so this costs
   *  a comparison rather than new plumbing.
   *
   *  `younger`/`older` are relative to the BEARER's derived capacity, so
   *  a granted point of capacity counts on both sides. */
  actingMinion?: {
    titled?: boolean;
    /** A list is the UNION: "−1 intercept against Lasombra AND Tzimisce"
     *  (Hugo) is one condition met by either clan, never both at once. */
    clan?: string | string[];
    /** "+1 intercept against CAMARILLA vampires" (Teresita): the sect the
     *  acting vampire has now, so the bonus comes and goes when it changes
     *  during the action [ANK 20190416]. */
    sect?: Sect;
    kind?: MinionKind;
    younger?: boolean;
    older?: boolean;
    maxCapacity?: number;
  };
  /** A condition on the minion the action is DIRECTED AT — "…when
   *  attempting to block actions directed against SABBAT VAMPIRES YOU
   *  CONTROL" (Communal Haven: Temple). Read off `ActionAnnounced.
   *  targetMinion`, so an action aimed at a seat or a card never meets it.
   *  `ownedByBearerController`: the target's controller now is the
   *  bearer's. docs/malkavian-design.md §9 */
  targetMinion?: {
    kind?: MinionKind;
    sect?: Sect;
    ownedByBearerController?: boolean;
  };
  /** "…in combat WITH a Brujah" (Kevin Jackson), "with an ally or younger
   *  vampire" (Ragnar), "with titled vampires" (Roy) — a condition on the
   *  minion on the other side of the live combat.
   *
   *  DERIVED from the frame on every read, never stored: a combat ends by
   *  a strike, by a card, by a combatant leaving play, or by the frame
   *  being popped from three sites, and a flag that must be cleared at
   *  all of them is one that will survive one of them
   *  (docs/retainer-wave-design.md §1). `younger` compares DERIVED
   *  capacity against the bearer's. docs/crypt-wave-3.md §1 */
  inCombatWith?: {
    titled?: boolean;
    clan?: string;
    kind?: MinionKind;
    younger?: boolean;
    /** "…with a WEREWOLF" (Count Vladimir Rustovitch): a printed sub-type. */
    tag?: string;
    /** "…with a RED LIST minion" (Echo): `isRedList`, because a `tag` would
     *  miss the trait on a minion that gained it. */
    redList?: true;
  };
  /** A condition on the BEARER's controller and the board around them —
   *  "while you have 9 or fewer pool", "while you have the Edge", "while
   *  you control a ready cardinal", "while your prey has 10 or fewer
   *  pool". Every one of these is DERIVED on each read: an oust rewrites
   *  who your prey is, and a pool total moves constantly, so none of it
   *  can be settled when the vampire enters play (the rule
   *  docs/retainer-wave-design.md §1 states). */
  controller?: {
    poolAtMost?: number;
    hasEdge?: boolean;
    controlsReadyTitle?: VampireTitle[];
    /** "While you control NO locations" / "1 or more locations". */
    locations?: "none" | "some";
    preyPoolAtMost?: number;
    /** "While your predator controls more ready minions than you." */
    predatorHasMoreReadyMinions?: boolean;
    /** "…against a Methuselah controlling a Toreador or Ventrue"
     *  (Osvaldo Kühnemann) — a condition on the action's TARGET seat, so
     *  it needs an action to be meaningful. */
    targetControlsClan?: string[];
    /** "…against a Methuselah who controls a READY Toreador"
     *  (L'Épuisette) — the same target-seat read, minus the vampires in
     *  torpor. Osvaldo's wording has no "ready", so his stays the wider
     *  set; a minion in torpor is still controlled. */
    targetControlsReadyClan?: string[];
    /** "…who controls a YOUNGER ready Tzimisce" (Stravinsky): narrows the
     *  two clan reads above to vampires of lower derived capacity than the
     *  bearer (p. 5). docs/tzimisce-design.md §1, E2 */
    targetClanYounger?: true;
    /** "…during actions directed at a Methuselah who controls a READY
     *  bishop or archbishop" (Sarah Brando) — the same target-seat read,
     *  on the minion's TITLE. docs/brujah-antitribu-design.md §8.3 */
    targetControlsReadyTitle?: VampireTitle[];
    /** "…against a Methuselah who controls a READY CAMARILLA VAMPIRE"
     *  (Marcus Vitel): the same target-seat read, on the vampire's sect now.
     *  docs/red-list-design.md §8 */
    targetControlsReadySect?: Sect;
    /** "…against a Methuselah who controls a TITLED NON-INDEPENDENT,
     *  NON-ANARCH vampire" (Count Germaine ADV). The card prints no "ready",
     *  so one in torpor counts; a dormant or contested title doesn't.
     *  docs/red-list-design.md §5, question 12 */
    targetControlsTitled?: { notSects: Sect[] };
  };
}

export interface PermanentStatics {
  /** "This ally cannot have or use equipment (or retainers)" (Bone
   *  Shambler, Gravebound Drone) — a gate on OPTIONS: the minion is never
   *  offered as a bearer, which covers "have" and "use" at once.
   *  docs/wraith-zombie-design.md §4 */
  cannotBeEquipped?: { retainers?: boolean };
  /** "This ally cannot gain life" (Rotting Behemoth) — read in the
   *  `BloodGained` applier, so burning and paying are unaffected. */
  cannotGainLife?: boolean;
  /** "This ally cannot be the target of directed actions requiring
   *  Dominate [dom] or Presence [pre]" (Aggressive Corpse). Keyed on what
   *  the CARD being played requires, not on what the actor happens to
   *  have — the sibling of `untargetableExceptDiscipline`, which asks
   *  about the actor. Read through `untargetableBy`, so every one of its
   *  eight call sites honours it at once.
   *  docs/library-audit.md §2 */
  untargetableByDisciplines?: string[];
  /** "In combat, opposing vampires cannot play cards requiring [dem],
   *  [chi], [dom] or [pre]. If this vampire attempts to block, the acting
   *  vampire cannot play action modifier cards requiring any of those
   *  Disciplines until the end of the action" (Blessing of Chaos). Read in
   *  `modeRefusal`, the one per-minion play gate, through
   *  `bannedDisciplinesFor`. docs/malkavian-design.md §14.2 */
  bansDisciplineCards?: string[];
  /** "In combat, strikes made by this ally cannot be dodged" (Aggressive
   *  Corpse). Checked against the STRIKER at resolution rather than
   *  stamped onto each Strike as `Strike.undodgeable` is: the minion can
   *  strike by hand, by weapon or by a granted strike, and a flag that
   *  every construction site must remember is one a new site will forget.
   *  docs/library-audit.md §2 */
  strikesUndodgeable?: boolean;
  /** "BURN THIS CARD AT THE END OF COMBAT or if the combat is canceled"
   *  (Blood Brother Ambush) — an ally that exists only for one fight.
   *  Read at the single `CombatEnded` site, and at the cancel, so both
   *  halves of the sentence are one check.
   *  docs/no-combat-design.md §3 */
  burnAtCombatEnd?: boolean;
  /** "\<This minion\> strikes with FIRST STRIKE" (Muddled Vampire Hunter,
   *  Meat Hook's grant) — read off the STRIKER at resolution for the same
   *  reason `strikesUndodgeable` is: a minion strikes by hand, by weapon
   *  or by a granted strike, and a flag every construction site has to
   *  remember is one a new site will forget.
   *  docs/first-strike-design.md §1 */
  firstStrike?: boolean;
  /** "During the first round of each combat, this ally can burn 1 life to
   *  get 1 press" (Rotting Behemoth SUPERIOR). Identical in shape to
   *  `allyAbilities.burnLifeForPress` and read by the same code — the
   *  difference is only where it can be declared: `allyAbilities` is
   *  card-level, and this clause belongs to one MODE, which per-mode
   *  statics already express. docs/wraith-zombie-design.md §4 */
  pressForLife?: { life: number; firstRoundOnly?: boolean; selfOnly?: boolean };
  /** "During your unlock phase, BURN THIS ALLY" — and, at superior, "you
   *  can burn N pool instead" (Spectral Servitor). The upkeep of a ghost
   *  that will not stay. Per-mode, so it lives in statics. */
  unlockSelfBurn?: { payPoolInstead?: number };
  /** "During your unlock phase, \<this ally\> burns 1 LIFE" (Gregory
   *  Winter) — the softer sibling of `unlockSelfBurn`: an ally's life IS
   *  its blood (p. 11), so at 1 life this is the same thing, and the
   *  engine's ordinary "an ally at 0 life leaves play" handles it.
   *  docs/plain-allies-design.md §5 */
  unlockBurnLife?: number;
  /** "During your master phase, the vampire with this location gains N
   *  blood" (Palatial Estate) — mandatory, on the controller's own phase,
   *  and to the bearer whether ready or in torpor: the card names no state.
   *  docs/malkavian-design.md §7 */
  masterPhaseBearerBlood?: number;
  /** "Each time you draw to replace a card this minion played as an acting
   *  minion, you may draw an additional card (discard afterward)"
   *  (Learjet). Read by the engine at every draw to replace, at the moment
   *  of the draw [PIB 20110718]. docs/malkavian-design.md §7.2
   *
   *  Which of this minion's cards count, every field ANDed: played `acting`
   *  (Learjet), of a type ("a COMBAT card Vladimir played"), or requiring a
   *  Discipline ("a card requiring Vicissitude Duality played"). The card's
   *  own handler words the question. docs/tzimisce-design.md §8.9
   *
   *  `onPlay`: "WHEN Ira PLAYS a card that requires Auspex": asked when the
   *  card's as-played window closes, after its replacement if that is drawn
   *  then, and never at a later replacement. docs/anarchs-design.md §8.4 */
  replaceBonusDraw?: { acting?: true; type?: PlayCostCardType; requires?: string; onPlay?: true };
  /** "This ally can play NON-ACTION cards requiring basic \<D\> as a
   *  vampire" (Spectral Servitor) — p. 11's play-as-a-vampire rule with
   *  the action half withheld. `playsAsVampire` puts the Disciplines on
   *  the ally and every enumerator reads `disciplinesOf`, so the
   *  restriction is one gate where ACTION cards are offered. */
  playsAsVampireNonActionOnly?: boolean;
  /** "Nocturn can play NON-ALLY cards requiring basic Obtenebration as a
   *  vampire": the card types that the permission doesn't cover. It bars a
   *  card only when the permission is what would meet its Discipline, so an
   *  ally card that requires no Discipline is still playable (p. 22, "any
   *  ready minion"). Read by `modeRefusal`. docs/lasombra-design.md §8.8 */
  playsAsVampireExcept?: PlayCostCardType[];
  /** "…this vampire can perform this action again this turn, with the cost
   *  increased by N blood (cumulative)" (Nocturn superior): granted to the
   *  recruiting vampire as this ally enters play.
   *  docs/lasombra-design.md §8.8 */
  recruitAgain?: { blood: number };
  /** "During a bleed action, LOCK ANOTHER COPY of this ally you control
   *  (or burn 1 life from one) to give this ally +N bleed" (Bone Shambler,
   *  Gravebound Drone superior). "Another copy" is a QUERY over minions
   *  with the same name, not stored state (§3). */
  bleedFromCopy?: { cost: "lockCopy" | "burnCopyLife"; amount: number };
  /** "During a bleed action, a \<clan\> you control can burn N blood to
   *  give this ally +M bleed" (Bone Shambler superior). */
  bleedFromClanBlood?: { clan: string; blood: number; amount: number };
  /** "This ally can burn N life to prevent M damage to ANOTHER COPY of
   *  this ally you control in combat" (Gravebound Drone) — the preventer
   *  is not the victim, which is what `preventDamageFor` exists for. */
  preventForCopy?: { life: number; amount: number };
  /** "+N bleed FOR EACH \<tagged\> card attached to him" (Hesha Ruhadze,
   *  "each unique equipment"). A count over the bearer's own attachments,
   *  so `currentBleed` needs no registry: uniqueness rides in as a tag
   *  (docs/crypt-wave-4.md §3). Every tag listed must be present. */
  bleedPerAttached?: { tags: string[]; amount: number };
  handSize?: number;
  /** "This vampire can burn this card to prevent N (non-aggravated)
   *  damage in combat" (Wall of Filth).
   *
   *  DENORMALIZED onto the entry rather than read back off the spec,
   *  because Wall of Filth's two modes differ by exactly the
   *  `nonAggravated` half: a handler-level lookup finds the FIRST mode's
   *  clause and would give the superior the basic's filter. The same
   *  reason `isMaster` and `frenzyOnOpponent` are stamped onto their
   *  frames. docs/combat-attachments-design.md §3 */
  burnToPrevent?: { amount: number; nonAggravated?: boolean };
  /** "This vampire can burn this card to reduce the cost of a COMBAT CARD
   *  they play by N blood" (Focus the Blood) — a one-shot `playCostMod`
   *  the BEARER spends, offered as an ability of the attached entry. The
   *  blood is already on the card; burning it is how it is spent.
   *  docs/before-range-attachments-design.md §3 */
  burnToDiscountCombatCard?: number;
  /** "Recruit ally actions cost this vampire −1 blood or pool"
   *  (Charisma), "cards requiring Dominate cost OTHER minions +1 blood"
   *  (Libertas), "Minion Tap costs you +1 pool" (Villein) — a play-cost
   *  modifier radiated by a card in play. A list when one card prints two
   *  (Izhim abd Azrael: Quietus cards, and weapons; read by
   *  `playCostModsOf`). docs/play-cost-design.md §2 */
  playCostMod?: PlayCostMod | PlayCostMod[];
  /** "+1 hand size for each counter on this card" (Visit from the
   *  Capuchin) — a hand size that moves with the counters
   *  (docs/counter-sinks-design.md §3). */
  handSizePerCounter?: boolean;
  /** "EACH METHUSELAH gets +N hand size for each VICTORY POINT he or she
   *  has" (The Bitter and Sweet Story) — a cross-table static: it is read
   *  off whoever's card it is, but it pays out to every seat against
   *  their own victory points. docs/events-design.md §2 */
  handSizePerVictoryPointAll?: number;
  /** "While Aristotle is ready, EACH METHUSELAH gets +1 hand size"
   *  (Aristotle de Laurent) — a crypt card's own text, paid to every seat
   *  while the vampire it rides on is not in torpor. Carmelita's
   *  `conditional` hand size is the controller-only sibling.
   *  docs/malkavian-design.md §6.2 */
  handSizeEachSeatWhileReady?: number;
  /** "While Tomaine is ready and your prey controls a ready Sabbat
   *  vampire, YOUR PREY gets +1 hand size" (Tomaine) — Aristotle's
   *  while-ready bonus paid to one seat, the prey of the vampire's
   *  controller, and only while that seat controls a ready vampire of
   *  `sect`. Derived on each read: an oust changes who the prey is.
   *  docs/brujah-camarilla-design.md §7 */
  preyHandSizeWhileReady?: { amount: number; preyControlsReadySect: Sect };
  /** "Bela cannot perform political actions" — a bar on the minion the
   *  card rides on, read in `auraBlocksPolitical` beside the aura that
   *  bars primogen (Beyond Reproach). docs/malkavian-design.md §6.2 */
  cannotActPolitical?: boolean;
  /** "The chosen Methuselah has −1 hand size" (Hand Intervention), "each
   *  chosen Methuselah gets +1 hand size" (Year of Fortune) — paid to each
   *  seat in the entry's `chosenSeats`, whoever controls the card.
   *  docs/tremere-antitribu-design.md §10.3 */
  chosenSeatHandSize?: number;
  /** "Each chosen Methuselah receives two master phase actions during his or
   *  her master phase (INSTEAD OF ONE)" (Rumors of Gehenna) — the number
   *  that each seat in the entry's `chosenSeats` starts from, so two copies
   *  don't add up. Read by `baseMasterActions`.
   *  docs/laibon-design.md §5 question 12 */
  chosenSeatMasterActions?: number;
  /** "While this card is in play, that acting vampire may not block this
   *  Guruhi" (King's Favor): the entry's `favor.by` can't block `favor.to`.
   *  One way, and the vampires' alone. */
  favorBarsBlock?: boolean;
  /** "A Methuselah cannot gain pool during their own turn unless they have
   *  the Edge or at least 1 victory point (instead, any pool they would
   *  gain goes to the blood bank)" (The Rising). Applies to EVERY seat,
   *  wherever the card sits. docs/gehenna-taxes-design.md §3 */
  barsPoolGainOnOwnTurn?: boolean;
  /** "Actions performed by vampires in torpor cost +N blood" (Torpid
   *  Blood) — charged at announcement, and gated there too, so a torpor
   *  vampire is never offered an action it cannot pay for. */
  torporActionTax?: number;
  /** "Each Methuselah must pay an ADDITIONAL POOL to use a discard phase
   *  action to discard a card" (Camarilla Threat) — a table-wide tax,
   *  summed by `tableStatic` wherever the card sits.
   *  docs/table-referendums-design.md §3 */
  discardActionPoolTax?: number;
  /** "When any Methuselah moves a vampire from uncontrolled to
   *  controlled, he or she burns 1 ADDITIONAL POOL" (Masquerade
   *  Enforcement). docs/table-referendums-design.md §4 */
  influenceOutPoolTax?: number;
  /** "When a Methuselah uses a discard phase action to discard a card,
   *  they don't draw to replace that card until their next unlock phase"
   *  (Port Authority). Table-wide, from one seat's play area.
   *  docs/table-rule-events-design.md §1 */
  barsDiscardReplacement?: boolean;
  /** "Any minion who successfully performs an equip action unlocks at the
   *  end of the turn" (NRA PAC). The promise is made when the equip
   *  succeeds and is kept even if this card has since left play
   *  [LSJ 20080619]. docs/table-rule-events-design.md §2 */
  unlockAfterEquip?: boolean;
  /** "When a minion EQUIPS with the Helicopter, lock it" — the card comes
   *  into play locked, and "it" is the card, not the minion (who locked at
   *  announcement anyway). The distinction the rulings draw is the PATH:
   *  *"if directly put (and not equipped) on the vampire, it is not
   *  locked"* [LSJ 20090415] [LSJ 20100119] but *"it comes locked if it is
   *  equipped, even in a non-standard fashion"* [LSJ 20100119] — so this
   *  fires in `enterPermanent`, the shared equip pipeline, and never on
   *  the `putsInPlayOnSuccess` / `attachOnSuccess` paths.
   *  docs/vehicles-and-havens-design.md §2 */
  locksOnEquip?: boolean;
  /** "Blood hunt referendums get an additional N votes AGAINST the
   *  referendum" (Urban Jungle) — counted in the tally, not cast by
   *  anyone. docs/table-rule-events-design.md §3 */
  bloodHuntVotesAgainst?: number;
  /** "Blood hunt referendums called on Styles get +N votes in favor of the
   *  referendum" (Styles Margs) — the votes above in the other direction,
   *  and only while THIS vampire is the one hunted. Counted in the tally
   *  (`unownedVotesIn`), cast by nobody. docs/hand-play-design.md §14.17.20 */
  ownBloodHuntVotesFor?: number;
  /** "You get N additional votes in any referendum to call a blood hunt on
   *  Ilyana" (Ilyana Ravidovich) — votes of the hunted vampire's CONTROLLER,
   *  not of the vampire, so no bar on the vampire bars them. One source,
   *  `hunted:<vampire>`, derived in `pollingOptionsFor`.
   *  docs/hand-play-design.md §14.17.20 */
  ownBloodHuntControllerVotes?: number;
  /** "During a referendum, Sundown can burn N blood to gain M votes": the
   *  bearer's own votes, once each referendum and while locked too
   *  [ANK 20220705]. One source, `ownblood:<vampire>` (`ownBloodVoteOf`).
   *  docs/anarchs-design.md §8.5 */
  ownBloodVote?: { blood: number; votes: number };
  /** "This card comes into play with N counters" (Fueled by Heart's
   *  Blood) — applied as the permanent enters, so the clock is already
   *  running when the first "as played" window opens.
   *  docs/counter-clock-events-design.md §1 */
  startsWithCounters?: number;
  /** "After another Gehenna event is played, burn 1 counter from this
   *  card" — a clock that runs DOWN, driven by other cards being played.
   *  docs/counter-clock-events-design.md §1 */
  burnCounterOnGehennaEvent?: boolean;
  /** "Each Methuselah gets an additional vote during each referendum"
   *  (Vox Senis): while this card is face up, every Methuselah has this
   *  many votes of their own, one source per seat and card
   *  (`table:<cardId>:<seat>`), blood hunts included. Derived in
   *  `pollingOptionsFor`. docs/malkavian-design.md §12.3 */
  votePerSeat?: number;
  /** "You get N additional vote during each political action" (City Gangrel
   *  Connections): the controller's own, in any Methuselah's political
   *  action, and never in a blood hunt. docs/sabbat-clans-design.md §8 */
  controllerPoliticalVotes?: number;
  /** "When you burn the Edge for a vote, you gain an additional vote"
   *  (Vincent Day): added to the Edge's vote for this vampire's controller.
   *  `ReferendumFrame.edgeVoteBonus` is one referendum's, for everybody.
   *  docs/sabbat-clans-design.md §8 */
  edgeVoteBonus?: number;
  /** "Blood hunts cannot be called on vampires with capacity greater than
   *  the number of counters on this card who diablerize a YOUNGER
   *  vampire" (Fueled by Heart's Blood). Reads this entry's counters, so
   *  it is a static that names a clock rather than a fixed number. */
  barsBloodHuntAboveCounters?: boolean;
  /** "If March is diablerized, no blood hunt can be called" (March Halcyon):
   *  a bar that the VICTIM carries, whoever the diablerist is.
   *  docs/sabbat-clans-design.md §8 */
  noBloodHuntIfDiablerized?: boolean;
  /** "When a vampire with capacity less than X is blocked WHILE HUNTING,
   *  where X is the number of counters on this card, burn that vampire
   *  and all the counters on this card" (Dr. Marisa Fletcher, CDC).
   *  docs/counter-clock-events-design.md §2 */
  blockedHuntBurn?: boolean;
  /** "If an ALLY is burned in combat with an acting vampire, add 1 counter
   *  to this card and inflict N unpreventable environmental damage on the
   *  acting vampire AFTER THE COMBAT ENDS. If this card has M counters,
   *  burn it" (FBI Special Affairs Division).
   *  docs/counter-clock-events-design.md §3 */
  allyBurnedInCombat?: { damage: number; burnAt: number };
  /** "Rescuing an OLDER vampire from torpor costs +N blood" (Torpid
   *  Blood). Older = greater capacity; the rescuer pays the extra. */
  olderRescueTax?: number;
  transfers?: number;
  /** "You cannot use transfers to move counters to or from your
   *  uncontrolled minions" (King's Rising) — the transfer BAN, read by the
   *  influence-phase enumerator. It bars the two transfers that move
   *  counters and leaves the crypt draw and the free influence-out alone,
   *  which is what the card says. docs/transfer-currency-design.md §3 */
  barsUncontrolledTransfers?: boolean;
  /** "Every \<clan\> burns 1 ADDITIONAL blood to unlock during his or her
   *  controller's unlock phase" (Whispers of the Nictuku) — a price on
   *  every vampire of that clan AT THE TABLE, charged by a card that sits
   *  in one seat's play area. A vampire who cannot pay does not unlock.
   *  docs/transfer-currency-design.md §4 */
  clanUnlockSurcharge?: { clan: string; blood: number };
  /** Applies to the bearer (equipment/retainers). */
  intercept?: number;
  /** Stealth/intercept that applies only during CERTAIN actions
   *  ("+1 stealth during diablerie actions", "−2 stealth during bleed
   *  actions", "+1 intercept during actions directed at their
   *  controller") — a list, because one card can carry two, and signed,
   *  because Codex of the Edenic Groundskeepers is a penalty.
   *  docs/conditional-statics-design.md §2 */
  conditional?: ConditionalStatic[];
  /** "This vampire cannot recruit allies or employ retainers"
   *  (Depravity) — printed card types the bearer may not play as an
   *  action. The mirror of a conditional bonus, read off the same
   *  `CardHandler.costTypes` answer. */
  cannotPlayCardTypes?: PlayCostCardType[];
  /** "Beast cannot play action cards": every card played as an action, so
   *  political actions, allies, retainers, and equipment too (pp. 21–23;
   *  "equipping with a card from your hand" is playing an action card
   *  [LSJ 20050413-1]). Apart from `cannotPlayCardTypes`, which also refuses
   *  a card that something else puts on the bearer: Beast can still get a
   *  location that way [LSJ 20050315]. Read by `playBar`. */
  cannotPlayActionCards?: true;
  /** "They cannot play cards named /Torn Signpost/" (Preternatural
   *  Strength) — by NAME rather than by printed type, and unlike
   *  `cannotPlayCardTypes` it is not limited to cards played as an
   *  action: Torn Signpost is a COMBAT card. Read inside `canPlayMode`,
   *  the single per-minion gate every compiler already funnels through,
   *  so a new card type cannot miss it (docs/ledger-closeout.md §2). */
  cannotPlayCardNames?: string[];
  /** "Allies AND vampires with capacity 3 or less cannot block this
   *  vampire" (Rexton "Savage" Abernathy) — a persistent BAR on who may
   *  attempt, keyed on the blocker, where `blockToll` beside it is a
   *  price. The English "and" is a UNION of two groups, the reading
   *  recorded in docs/opposing-statics-design.md, and it is matched with
   *  the same `blockerMatchesFilter` helper.
   *
   *  Distinct from `alliesCannotBlock`, which names one group and no
   *  capacity (docs/crypt-wave-1.md §3). */
  cannotBeBlockedBy?: {
    kinds?: MinionKind[];
    maxCapacity?: number;
    /** "Vampires with capacity 8 OR MORE cannot attempt to block the
     *  bearer" (The Signet of King Saul) — the mirror of `maxCapacity`,
     *  and read through `capacityOf` for the same reason. */
    minCapacity?: number;
    /** "Toreador and Toreador antitribu cannot block this minion" (Cloak
     *  of the Abalone) — a clan bar. A list, because the printed clause
     *  names a clan and its antitribu, which are two registry names. */
    clans?: string[];
  };
  /** Applies to the bearer's actions (an ally's own +1 stealth). */
  stealth?: number;
  /** Persistent bonus to the bearer's bleed amount (Heart of the City). */
  bleed?: number;
  /** "The bearer gets +N hunt" (Aaron's Feeding Razor) — the BEARER's own
   *  static, as against the `PermanentAura` `hunt`, which radiates onto
   *  other minions ("Sabbat vampires you control get +1 hunt"). Both are
   *  folded by `huntAmountFor`. */
  hunt?: number;
  /** "+N bleed AGAINST YOUR PREY" (Tier of Souls) — read in
   *  `currentBleed` against `preyOf(bearer.controller)`, the simpler
   *  direction of the `bleedAuraAgainst` question.
   *  docs/action-attachments-design.md §3 */
  bleedAgainstPrey?: number;
  /** "+X bleed, where X is the number of vampires in the target
   *  Methuselah's ash heap" (Yong-Sun, Harmonist ADV): this much for each,
   *  read against whoever the target is now, so a redirected bleed counts
   *  the new target's. `vampiresInAshHeap` says what counts. */
  bleedPerTargetAshVampire?: number;
  /** "If the attached minion is BLOCKED, they burn N blood or life before
   *  block resolution" (Phantasmagoria superior). Not `blockCosts` (paid
   *  by the blocker to attempt) and not `notBlockPenalties` (paid for
   *  declining) — the bearer pays for having been blocked, at the moment
   *  p. 25 puts block resolution. docs/action-attachments-design.md §6 */
  blockedToll?: { amount: number; payWith: "blood" | "bloodOrLife" };
  /** "If this vampire is blocked, the BLOCKING MINION'S CONTROLLER burns N
   *  pool before block resolution" (Terrifying Visage; the same sentence is
   *  printed on the crypt card Aelswith, The Irresistible).
   *
   *  A sibling of `blockedToll` rather than a `payer` field on it: the
   *  timing is identical, but the payer is the OTHER side and the currency
   *  is pool, which `payWith: "blood" | "bloodOrLife"` — a union about a
   *  minion paying — cannot express.
   *
   *  Paid on a SUCCESSFUL block only ("if this vampire is blocked"), so it
   *  is not the block tax, which `blockCosts` charges to *attempt*. A
   *  Methuselah who cannot afford it pays what they have: the card names a
   *  penalty, not a price, so it never bars the block.
   *  docs/path-cards-design.md §3 */
  blockedPoolToll?: { amount: number };
  /** "Any vampire blocking Dónal burns 1 blood (before combat begins, if
   *  any)" (Dónal O'Connor) — the third sibling: the BLOCKER pays, in
   *  blood, at the moment of a successful block. A vampire with no blood
   *  may still block and burns nothing [TOM 19951215-1]; an ally isn't a
   *  vampire and burns nothing. docs/brujah-camarilla-design.md §8 */
  blockerBurnsBlood?: number;
  /** "…If that action is BLOCKED, burn this card" (Malajit Chandramouli)
   *  — burned at the same moment as the tolls above, and only if it was
   *  SPENT: the card is locked to use it, so a locked one is a used one.
   *  An untouched retainer is not paid for a block it did not answer.
   *  docs/retainer-prices-design.md §2 */
  burnIfEmployerBlocked?: boolean;
  /** Votes the bearer casts from an attached card rather than from a
   *  title — "a unique Independent title worth 2 votes" (Saulot's Guiding
   *  Wisdom). `TITLE_VOTES` is a fixed map over the eleven printed titles
   *  and this is none of them, so the votes come from the card. A vampire
   *  with these and NO title is still a vote source.
   *  docs/outside-combat-design.md §4 */
  votes?: number;
  /** "+1 ballot" (Gratiano): ballots in the prisci sub-referendum that
   *  come from a card and not from the title, so a bearer that is no longer
   *  a priscus keeps them [LSJ 20040519]. Read by `vampireBallots`.
   *  docs/lasombra-design.md §8.9 */
  ballots?: number;
  /** "While this Anarch is Toreador …, they get +1 vote during
   *  referendums THEY CALL" (Fee Stake: Boston, New York, Seattle) —
   *  scoped to the referendum's calling minion, which no
   *  `ConditionalStatic` can ask about because those are evaluated with
   *  no referendum in hand. docs/fee-stake-design.md §4
   *
   *  `perCounter`: "an additional vote for each counter on this card in
   *  referendums he or she calls" (Aura of Invincibility) — `amount` per
   *  counter on the entry, read at the count, so a counter added later
   *  counts at once. docs/referendum-outcomes-design.md §4.6 */
  votesWhenCalling?: { amount: number; bearerClan?: string[]; perCounter?: boolean };
  /** "Rescuing a non-Tremere vampire from torpor costs this Salubri -N
   *  blood, and if the action is successful the rescued vampire gains M
   *  blood" (Saulot's Healing Touch) — an action-cost modifier carried by
   *  a card in play. `notClan` is the exclusion the card names. */
  rescueDiscount?: { amount: number; notClan?: string; bonusBlood?: number };
  /** "Rescuing <this vampire> from torpor costs +N blood" (Mitchell,
   *  Isanwayen): on the RESCUED vampire, and part of the action's cost, so
   *  the two vampires split it. Read by `rescuePrice`. */
  rescueSurcharge?: number;
  /** Persistent bonus to the bearer's printed combat strength
   *  (Preternatural Strength). */
  strength?: number;
  /** Retainer combat output: "inflicts N (R) damage on the opposing minion
   *  each round during normal strike resolution" — environmental damage,
   *  cannot be dodged (p. 31). Non-ranged applies at close range only.
   *  `onlyVsActing`: "when this minion is in combat with an ACTING minion"
   *  (Elephant Guardian), so only while the opposing minion is the one
   *  performing the current action. docs/laibon-design.md §2, K5 */
  combatRoundDamage?: { amount: number; ranged: boolean; onlyVsActing?: true };
  /** "If the opposing minion inflicts any damage on this minion at long range
   *  (even if it is prevented), this weapon is burned and the bearer takes N
   *  aggravated (non-strike) damage" (Improvised Flamethrower). Read where
   *  damage is inflicted, `pushPendingDamage`. docs/laibon-design.md §2, K5 */
  backfiresAtLongRange?: { amount: number };
  /** "The employer gets N optional press(es) each combat" — credits that
   *  persist across rounds until spent (Dread Mastiff superior). */
  pressPerCombat?: number;
  /** "[MERGED] … Germaine gets 1 optional press each combat" (Count Germaine
   *  ADV): `pressPerCombat` from a `[MERGED]` line, so only while this card
   *  is the advanced one of a merged vampire (`isMergedCard`, p. 37).
   *  docs/red-list-design.md §8 */
  mergedPressPerCombat?: number;
  /** "Minions opposing Germaine in combat cannot use WEAPONS" (Count
   *  Germaine): the bearer's opponent, on either side of the combat. A
   *  maneuver, a press, or anything else that the weapon gives is a use of
   *  it [RTR 20010710], and other equipment still works. Read through
   *  `weaponUseBarred`. docs/red-list-design.md §8 */
  opposingCannotUseWeapons?: true;
  /** "1 optional press, ONLY USABLE TO CONTINUE COMBAT, each combat"
   *  (Righteous Blade) — the restricted sibling, spent before a general
   *  credit. docs/weapon-riders-design.md §4 */
  continuePressPerCombat?: number;
  /** "1 optional press each combat, ONLY USABLE TO END COMBAT" (Qetu the
   *  Evil Doer) — the other restricted sibling. p. 32 gives a press two
   *  uses, continue or cancel a press to continue, so "to end" is exactly
   *  the second. docs/mummies-design.md §1 */
  endPressPerCombat?: number;
  /** "In combat with a \<clan\>, any damage he inflicts is AGGRAVATED"
   *  (Akhenaten). Read at the single place a strike becomes damage, so it
   *  reaches weapon strikes too — unlike `handStrikesAggravated`, which
   *  the card's "any damage" deliberately outruns.
   *  docs/mummies-design.md §4 */
  allDamageAggravatedVsClan?: string;
  /** "Each strike or damaging effect made by the opposing minion against
   *  \<this ally\> in combat inflicts N LESS damage" (Nephandus). Read at
   *  `pushPendingDamage`, the one place combat damage is created, AFTER
   *  every bonus, so an Aim card's extra damage is not reduced separately
   *  [LSJ 20091123-2] and an unpreventable packet is reduced too
   *  [LSJ 20100519]. Environmental damage has no source and is not
   *  [PIB 20111017]. docs/tremere-antitribu-design.md §4 */
  opposingDamageReduction?: number;
  /** "Damage inflicted on \<this minion\> by a werewolf is aggravated"
   *  (Selena) — the SOURCE's sub-types that make damage on this minion
   *  aggravated. Read only through `damageAggravatedAgainst`, at every
   *  place damage with a source is made. docs/tremere-antitribu-design.md §8 */
  aggravatedFrom?: string[];
  /** "Damage from \<this minion\>'s HAND strikes is aggravated" (Succubus)
   *  — the standing form of the round-scoped `handStrikesAggravated` and
   *  the combat-scoped `handStrikesAggravatedCombat`, read beside them in
   *  `strikeDamageOf`. A weapon strike is not a hand strike.
   *  docs/tremere-antitribu-design.md §4 */
  aggravatedHandStrikes?: boolean;
  /** "Once each turn, she may burn N life to get +M bleed for the current
   *  action" (Succubus) — only during her own bleed, before Action
   *  Resolution [ANK 20231124], and once during EACH player's turn
   *  [ANK 20180719-4], so the latch is the entry's `usedThisTurn`.
   *  docs/tremere-antitribu-design.md §4 */
  burnLifeForBleed?: { life: number; amount: number };
  /** "A vampire burns 1 blood after using a press to continue combat with
   *  HER" (Petra) — read off the OTHER combatant by
   *  `pressToContinueToll`. docs/first-blood-nosferatu-design.md §5 */
  pressToContinueBloodToll?: number;
  /** "During your minion phase, \<this ally\> can unlock" (Tutu) — a
   *  free unlock offered once each of its controller's minion phases.
   *  docs/mummies-design.md §5 */
  unlockAtMinionPhase?: boolean;
  /** "While the employer is in combat, the opposing minion's controller
   *  plays with an OPEN HAND" (Owl Companion). Derived on read from the
   *  live combat frames — never stored, so it turns itself off whichever
   *  way the combat ended. docs/retainer-wave-design.md §1 */
  revealsOpposingHand?: boolean;
  /** "…the opposing minion's controller gets −N hand size" (Raptor
   *  superior). Same derivation, same reason. */
  opposingHandSizePenalty?: number;
  /** "If the action to employ this retainer is successful, unlock this
   *  vampire — during the next DISCARD PHASE (basic) or AFTER RESOLUTION
   *  of this action (superior)" (Feral Hound). A STATIC rather than a
   *  `retainerAbilities` field because it is the only per-MODE difference
   *  between the two, and mode statics already merge into the entry.
   *  docs/retainer-wave-design.md §3 */
  unlockEmployerAt?: "discardPhase" | "afterResolution";
  /** "The attached minion gets N optional maneuver(s) each combat"
   *  (Biothaumaturgic Experiment superior) — the maneuver sibling of
   *  `pressPerCombat`, granted at combat start. The aura already had this
   *  field (Brujah Debate radiates it); an attached card did not. */
  maneuverPerCombat?: number;
  /** "Antón gets N optional maneuver(s) during the first round of combat":
   *  a round credit, so it's gone in round 2. docs/lasombra-design.md §8.6 */
  maneuverFirstRound?: number;
  /** The superior version of a card in play that prints two (Tinglestripe):
   *  the level it was brought into play at fixes it (p. 22), so another
   *  bearer uses the same one. Absent on the basic version.
   *  docs/lasombra-design.md §8.6 */
  superiorVersion?: true;
  /** "Minions in combat with the employer cannot strike: combat ends"
   *  (Dog Pack) — gates the opposing minion's combat-ends strikes.
   *
   *  The object form adds a filter on the opposing minion: "minions with
   *  ANY OF YOUR CORRUPTION COUNTERS in combat with Faruq cannot strike:
   *  combat ends". One field rather than two, because two fields for one
   *  idea is how `modifyVotes`/`restrictVotes` drifted apart.
   *  docs/crypt-wave-5.md §3 */
  opposingCannotCombatEnds?: boolean | { yourCorruption: true };
  /** "+1 capacity" (the Discipline master cards) — read through
   *  capacityOf(), never off the printed MinionState.capacity. */
  capacityBonus?: number;
  /** "If the prince is \<clan\>, his or her capacity increases by 1" (the
   *  Praxis Seizure riders) — `capacityBonus` with a condition on the
   *  BEARER's clan, read in `capacityOf` rather than folded at entry, since
   *  the card goes on whichever vampire called it.
   *  `whileTitle`: only while the bearer has the benefit of that title ("if
   *  the PRINCE is…"), so the bonus goes with a lost [TOM 19960210] or a
   *  dormant title (p. 39).
   *  docs/title-riders-design.md §2 */
  capacityBonusIfClan?: { clan: string; amount: number; whileTitle?: VampireTitle };
  /** "If Violet successfully inflicts 2 OR MORE damage with a hand strike to
   *  an opposing vampire in combat, that vampire gets -1 capacity at the end
   *  of combat" (Violet Tremain). Asked where the damage lands, after
   *  prevention, and applied as the combat ends.
   *  docs/tzimisce-design.md §8.6 */
  handStrikeCapacityLoss?: { damage: number };
  /** "+1 level of Celerity [cel]" (the Discipline master cards) — the
   *  3-letter code; read through disciplinesOf(). */
  disciplineBoost?: string;
  /** "Until your next unlock phase, the Akunanse with this equipment has an
   *  additional level of the chosen Discipline" (Reliquary: Akunanse
   *  Remains): `disciplineBoost` for the entry's `chosenDiscipline`, while
   *  the bearer is of this clan. docs/laibon-design.md §5, question 19 */
  chosenDisciplineBoost?: { clan: string };
  /** "The vampire with this equipment HAS SUPERIOR Obfuscate [OBF]"
   *  (Changeling Skin Mask, Drum of Xipe Totec, Veneficorum Artum
   *  Sanguis) — a grant AT A LEVEL, which is not `disciplineBoost`: a
   *  boost is +1 step, so it leaves a vampire with no Obfuscate at BASIC,
   *  where these cards say superior outright. A floor, never a ceiling —
   *  a vampire who already prints superior keeps it, and the grant is not
   *  optional [RTR 19980707].
   *  docs/discipline-granting-equipment-design.md §1 */
  disciplineGrant?: { discipline: string; level: DisciplineLevel };
  /** "Ian MAY PLAY cards that require a Discipline AS THOUGH he has the
   *  basic level of that Discipline" — a play permission, not a
   *  Discipline [LSJ 19980303]; read only by `asThoughGrants`.
   *  docs/tremere-antitribu-design.md §6.3 */
  playsAnyDisciplineAsThough?: DisciplineLevel;
  /** "…can play cards that require THAT Discipline as though … the
   *  superior version" (Infernal Pact) — the Discipline is the entry's
   *  `chosenDiscipline`, answered when the card enters play. §6.3 */
  playsChosenDisciplineAsThough?: DisciplineLevel;
  /** "Each Master: Discipline card placed on him gives him the SUPERIOR
   *  level of that Discipline" (Ian Forestal) — a real level, so it is
   *  read in `disciplinesOf`. §6.1 */
  masterDisciplinesSuperior?: boolean;
  /** "Damaging strikes made by <him> that require Blood Sorcery inflict
   *  +1 damage" (Reverend Blackwood) — the standing form of Increased
   *  Strength's per-combat `CombatFrame.disciplineStrikeBonus`, read in
   *  the same loop. §6.1 */
  strikeBonusForDiscipline?: { discipline: string; amount: number };
  /** "Damage-dealing strikes Harry makes against non-mortal allies are at +1
   *  damage" (Harry Reese). An ally whose card says "mortal" has that tag.
   *  Read in the same place. docs/sabbat-clans-design.md §8 */
  strikeBonusVsNonMortalAllies?: number;
  /** "Jaroslav inflicts +2 damage with melee weapons": his damaging strikes
   *  with any melee weapon. Part of the strike's own damage, so of its type
   *  [RTR 19970630], and nothing on a strike that deals none [RTR 19960221].
   *  Read in the same place. docs/red-list-design.md §8 */
  meleeWeaponDamage?: number;
  /** "If there are any other justicars ready, Anastasz gets 1 fewer vote from
   *  his justicar title": `fewer` votes off what this title gives its bearer,
   *  while another ready vampire, anybody's, has the same title. Read by
   *  `votesFromTitle`. docs/red-list-design.md §8 */
  fewerTitleVotes?: { title: VampireTitle; fewer: number };
  /** "Once each combat, Juggler can burn N blood to get a maneuver": the
   *  bearer's own, beside what cards sell it (`CombatFrame.paidManeuvers`).
   *  docs/red-list-design.md §8 */
  maneuverForBloodPerCombat?: number;
  /** "Once each combat, \<this minion\> gets an additional strike (limited)"
   *  (Black Spiral Buddy). It isn't a choice [PIB 20121028], so the engine
   *  gives it in the first round that it can be used in
   *  (`giveOwnAdditionalStrike`). docs/sabbat-clans-design.md §8 */
  additionalStrikePerCombat?: true;
  /** "This vampire can strike: 2R damage" (Heroic Might superior): a strike
   *  the card grants, and the Disciplines that strike requires. On the
   *  entry because only one version of the card grants it. */
  rangedDamageStrike?: { damage: number; disciplines: string[] };
  /** "Each round of combat, this vampire gets +X strength, where X is the
   *  amount of damage successfully inflicted on this vampire in the previous
   *  round of this combat" (Ecstatic Agony), off
   *  `CombatFrame.damageTakenLastRound`. docs/anarchs-design.md §8.6 */
  strengthFromLastRound?: true;
  /** "Once per combat, this vampire may press to continue combat if any
   *  damage has been successfully inflicted on him or her in the current
   *  round" (Ecstatic Agony superior). docs/anarchs-design.md §8.6 */
  continuePressIfDamaged?: true;
  /** "This minion cannot block" (Pentex™ Subversion) — a persistent
   *  restriction on the bearer, unlike the action-scoped
   *  `ActionFrame.blockRestrictions`. */
  cannotBlock?: boolean;
  /** "Vagabond Mystic cannot block VAMPIRES" — the same restriction keyed
   *  on what is ACTING, where `cannotBlock` is unconditional. One
   *  direction only: the bearer may still be blocked by anything.
   *  docs/cheap-tail-design.md §2 */
  cannotBlockKind?: "vampire" | "ally";
  /** "While João has no title, he cannot block titled vampires" (João
   *  Bilé). Read at block time, so a title gained mid-game lifts it.
   *  docs/first-blood-ventrue-design.md §1 */
  cannotBlockTitledWhileUntitled?: boolean;
  /** "He cannot block Nosferatu" (Tyler McGill) — a bar on the BEARER
   *  keyed on the acting minion's clan, the mirror of
   *  `cannotBeBlockedBy.clans`. docs/first-blood-toreador-design.md §1 */
  cannotBlockClans?: string[];
  /** "Volker cannot attempt to block primogen" (Volker) — Tyler McGill's
   *  bar keyed on the acting vampire's TITLE. Read at block time, so a
   *  title gained or lost mid-game moves it. docs/brujah-camarilla-design.md §8 */
  cannotBlockTitles?: VampireTitle[];
  /** "He cannot … take actions to enter combat with them" (Reginald Moore,
   *  hand play §12.10.4): the same clan bar on the bearer's own actions to
   *  enter combat. Read only in `rushTargetOk`, which every such action
   *  asks at announcement and again at resolution. */
  cannotRushClans?: string[];
  /** "Contesting a title costs Vasily +1 blood unless you have the Edge"
   *  (Vasily). Read by `titleContestBloodCost`, the one place the contest
   *  price is asked. docs/first-blood-toreador-design.md §1 */
  contestSurchargeUnlessEdge?: number;
  /** "Any vampire contesting Rafael's title must yield during their unlock
   *  phase" (Rafael de Corazon, Hardestadt). Read in
   *  `settleUnlockContests` beside the torpor and no-blood yields, through
   *  `forcesTitleYield`. docs/keepers-of-tradition-design.md §3 */
  rivalsMustYieldTitle?: boolean;
  /** "Whenever this vampire is not a ready Laibon Guruhi or there is an older
   *  ready untitled Laibon Guruhi, move this card to (one of) the oldest ready
   *  untitled Laibon Guruhi (if any)" (Guruhi Kholo): the title that this card
   *  is, and whose it can be. Read by `settleTitleCards`, which moves the
   *  card, and by `oldestForTitle`, which says to whom.
   *  docs/laibon-design.md §2, K7 */
  titleSeeks?: { title: VampireTitle; clan: string; sect: Sect };
  /** "The bearer cannot have or be the target of cards requiring
   *  Malkavian, Malkavian antitribu, Dementation or Serpentis (any of
   *  these are burned)" (Martinelli's Ring). Registry clan names and
   *  lowercase Discipline codes. Read only through `bearerBarsCard`.
   *  docs/keepers-of-tradition-design.md §3 */
  barsCardsRequiring?: { clans: string[]; disciplines: string[] };
  /** "In a referendum, Tyler gets +1 vote after a Methuselah burns the
   *  Edge for a vote" (Tyler McGill). Derived in `vampireVotes` from the
   *  referendum's `usedSources`. docs/first-blood-toreador-design.md §1 */
  votesAfterEdgeBurned?: number;
  /** "He treats aggravated damage as normal damage in combat" (Gotsdam).
   *  The standing, whole-combat form of `aggravatedAsNormalRound`, asked
   *  at the same one place (`applyResolvedDamage`), so the item itself
   *  stays aggravated [LSJ 20040812-2]. docs/keepers-of-tradition-design.md §1 */
  aggravatedAsNormalInCombat?: boolean;
  /** "Frenzy cards cannot be played on him" (Gotsdam). The standing form
   *  of Tranquility Shield's `frenzyImmune`; read by `barsFrenzyCards`,
   *  the one helper every frenzy-card target list asks.
   *  docs/keepers-of-tradition-design.md §1 */
  noFrenzyCards?: boolean;
  /** "Contracts cannot be placed on Iliana": read by `barsContracts`, which
   *  every contract's target list asks. A contract already on her stays.
   *  docs/anarchs-design.md §8.3 */
  noContracts?: boolean;
  /** "Ruth gets first strike WHEN STRIKING WITH A GUN": `firstStrike`, for a
   *  strike made with a gun only. docs/anarchs-design.md §8.3 */
  firstStrikeWithGun?: boolean;
  /** "Retainers employed by minions opposing Stanislava in combat lose their
   *  abilities". `syncSilencedCards` applies it.
   *  docs/anarchs-design.md §8.3 */
  silencesOpposingRetainers?: boolean;
  /** Everything the card does in play, it does for "this Sabbat vampire",
   *  "this Malkavian": the card does nothing while its bearer isn't one.
   *  Mata Hari can play it as if she were, but she "is not treated as meeting
   *  the requirements for effects the card has from being in play"
   *  [LSJ 20101013] [RTR 20070707]. `syncSilencedCards` applies it. A card
   *  with other clauses uses `bearerSect` or `bearerClan` on each clause that
   *  names the bearer. docs/red-list-design.md §8 */
  onlyForBearer?: { clan?: string; sect?: Sect };
  /** "This vampire cannot block UNDIRECTED actions" (Kaymakli Barrier) —
   *  the same restriction keyed on the ACTION rather than on the actor, so
   *  it bars a bleed at the table's other end and leaves the bearer free to
   *  block what is aimed at their own Methuselah.
   *  docs/block-taxes-design.md §4 */
  cannotBlockUndirected?: boolean;
  /** "She cannot … block actions that aren't directed at her or at a card on
   *  her" (Rabbat): an action at her controller, or at another of their
   *  minions, isn't enough. docs/red-list-design.md §8 */
  blocksOnlyForSelf?: true;
  /** "She cannot take directed actions" (Rabbat): `directedActionsBarred`.
   *  docs/red-list-design.md §8 */
  cannotTakeDirectedActions?: true;
  /** "This minion cannot block YOUR minions" (Lesser Boon) — "your" is this
   *  card's controller, not the bearer's. docs/boons-design.md §2 */
  cannotBlockControllersMinions?: boolean;
  /** "Burn this card if you block this minion again" (Lesser Boon) — a
   *  successful block of the bearer by a minion this card's controller
   *  controls. §2 */
  burnIfBlockedByController?: boolean;
  /** "…or when this minion's controller has less than N pool" (Lesser
   *  Boon) — swept in `settle`, so it holds whichever way the pool moved. §2 */
  burnWhenBearerControllerPoolBelow?: number;
  /** "Burn this card if the minion is no longer Red List" (Trumped-Up
   *  Charges), swept in the same place. The card itself makes its bearer Red
   *  List and no built card takes the trait away, so nothing in the pool
   *  reaches this yet. docs/red-list-design.md §8 */
  burnWhenBearerNotRedList?: true;
  /** "This vampire cannot bleed you" (Minor Boon) — "you" is this card's
   *  controller, and a redirect to them is barred too [PIB 20130711]. §4 */
  cannotBleedController?: boolean;
  /** "Burn this card if this vampire rescues a vampire you control from
   *  torpor" (Minor Boon). §4 */
  burnOnRescueOfController?: boolean;
  /** "DIRECTED actions cost this vampire an additional blood" (Kaymakli
   *  Barrier) — a surcharge on the bearer's own actions, charged at
   *  announcement beside the torpor tax, which is the one existing tax of
   *  this shape. §4 */
  directedActionBloodTax?: number;
  /** "This vampire must burn 2 blood to attempt any action EXCEPT HUNTS AND
   *  ACTIONS TO ENTER COMBAT" (Enrage superior). Charged at announcement by
   *  the one helper all three announce paths call, and gated where the
   *  minion phase's options are built: a vampire who cannot pay is not
   *  offered the action [ANK 20180327].
   *  docs/bearer-rush-grants-design.md §3 */
  actionToll?: { blood: number; exempt: Array<"hunt" | "enterCombat"> };
  /** "Burn this card after resolving this vampire's action" (Enrage
   *  superior) — the BEARER's next action, whatever its outcome, and never
   *  the action that put the card in play. */
  burnAfterBearerAction?: boolean;
  /** "Burn this card at the end of this turn" (Enrage inferior, Bloodlust)
   *  — swept once as the turn ends. */
  burnAtEndOfTurn?: boolean;
  /** "Each CHOSEN minion gets an optional press each combat" (Bloodlust) —
   *  a seat-level card naming its minions in `chosenMinions`, summed when
   *  a combat begins beside `pressPerCombat`. */
  chosenPressPerCombat?: number;
  /** "The attached vampire must burn 1 additional blood to announce a bleed
   *  action (if it is not canceled as played) AGAINST YOU" (Tainted Vitae)
   *  — "you" is this card's CONTROLLER, not the bearer's. Read through
   *  `bleedAnnounceTax` at every bleed announcement and every bleed's
   *  affordability gate. docs/hunt-success-design.md §3 */
  bleedAgainstControllerBloodTax?: number;
  /** "During this vampire's minion phase, he or she MUST HUNT, even if at
   *  capacity" (XTC-Laced Blood) — read through `mustHunt`, beside p. 19's
   *  hungry vampire. §4 */
  mustHunt?: boolean;
  /** "Vampires cannot hunt unless they must hunt. Vampires who must hunt can
   *  steal 1 blood from a younger vampire as a Ⓓ hunt action" (Restricted
   *  Vitae) — both clauses, table-wide, from one play area. §5 */
  huntingRestricted?: boolean;
  /** "While it is not this minion's turn, using an effect to unlock this
   *  minion or to allow this minion to block as if unlocked costs an
   *  additional pool" (Burden the Mind) — paid by whoever USES the effect,
   *  which is not the bearer's controller. §5 */
  unlockEffectPoolTax?: number;
  /** "The vampire with this card DOES NOT UNLOCK AS NORMAL" (Detection) —
   *  the persistent, bearer-keyed form of `skipNextUnlock`, read through
   *  `unlockSuppressed` like every other version of this clause.
   *  docs/pay-to-unlock-design.md §2 */
  bearerDoesNotUnlock?: boolean;
  /** "\<Clan\> DO NOT UNLOCK AS NORMAL" (Children of Osiris) — the same
   *  clause aimed at a clan across the whole table, from one Methuselah's
   *  play area. §2 */
  clanDoesNotUnlock?: string;
  /** "This vampire cannot cast votes or ballots" (Detection) — the
   *  persistent form of `MinionState.expelledThisTurn`, which is one turn
   *  long. §4 */
  cannotCastVotes?: boolean;
  /** "This vampire may not cast votes or ballots during a referendum to call
   *  a blood hunt on THIS VAMPIRE" (The Hunt Club) — the same bar as
   *  `cannotCastVotes`, live in exactly one referendum. Read where the
   *  referendum frame is in hand, never folded into a vote count.
   *  docs/blood-hunt-answers-design.md §3 */
  cannotCastVotesInOwnBloodHunt?: boolean;
  /** "Troius cannot cast votes or ballots AGAINST blood hunt referendums"
   *  — one DIRECTION barred, in one kind of referendum, so it is read by
   *  `vampireMayVoteThatWay` where the direction is known, never by
   *  `vampireMayVote`. docs/first-blood-tremere-design.md §1 */
  cannotVoteAgainstBloodHunt?: boolean;
  /** "Charnas is immune to damage from the employer" — the damage is not
   *  inflicted at all [LSJ 20010627], read by `burnRetainerLife` against
   *  the damage's SOURCE minion. docs/first-blood-tremere-design.md §1 */
  immuneToEmployerDamage?: boolean;
  /** "Carolina is immune to damage from allies and retainers",
   *  "Mictlantecuhtli is immune to damage from weapons": damage from a
   *  source of these kinds is inflicted unsuccessfully (p. 32), so it is
   *  not inflicted at all, "even if non-preventable or outside combat"
   *  [LSJ 20010627] [LSJ 20010629] [LSJ 20090304-1]. Read through the one
   *  helper `immuneToDamage` wherever damage is made: no prevention window
   *  opens and no "successfully inflicts" rider fires.
   *  docs/hand-play-design.md §14.17.4, §14.17.16 */
  immuneToDamageFrom?: DamageSourceKind[];
  /** "This vampire DOES NOT LOCK for blocking a vampire the same age or
   *  younger" (Atonement) — an exemption from the lock a block costs (p. 25),
   *  carried by a card on the BLOCKER and conditional on who they blocked.
   *  docs/lock-as-price-design.md §3 */
  noLockForBlocking?: {
    sameAgeOrYounger?: boolean;
    /** "…for blocking an ally" (Durga Syn). */
    allies?: boolean;
    /** "…a vampire with capacity 4 or less" (Durga Syn) / "below 4"
     *  (Justine), inclusive. With `allies`, either one exempts. */
    vampireCapacityAtMost?: number;
  };
  /** "Once each turn, when \<this vampire\> blocks, he may DISCARD A CARD
   *  THAT REQUIRES \<discipline\> from your hand instead of locking for the
   *  block" (Lucubratio). A paid, optional replacement for the same lock
   *  `noLockForBlocking` waives, asked by `lockBlockerForBlocking` as a
   *  choice frame. Once each player's turn [ANK 20180719-4], latched on
   *  the entry's `usedThisTurn`. docs/tremere-antitribu-design.md §7
   *
   *  `burnsBlood`: "…he may burn a BLOOD instead of locking for the
   *  successful block (before combat occurs)" (Lucas Halton).
   *  docs/red-list-design.md §8 */
  blockLockPrice?: { discardRequiring: string } | { burnsBlood: number };
  /** "Vampires do not get the normal +1 stealth when hunting" (Strained
   *  Vitae Supply) — the DEFAULT hunt's inherent stealth only
   *  [PIB 20120204]; a hunt announced from a card keeps what it prints. */
  noDefaultHuntStealth?: boolean;
  /** "If the number of counters on this card equals or exceeds the number
   *  of Methuselahs in the game, burn this card" (Strained Vitae Supply) —
   *  a standing condition, checked whenever either number changes
   *  (owner ruling 2026-12-02): `burnCountedOutCards`. */
  burnAtCountersPerSeat?: boolean;
  /** "When a vampire you control blocks a \<sect\> vampire, you may lock
   *  THIS CARD instead of locking the blocking vampire" (Elysium: Sforzesco
   *  Castle) — the same price, paid by a card. §2 */
  lockInsteadOfBlocker?: { sect: Sect };
  /** "No more BOONS can be put in play" (Blood Trade) — read by the play
   *  gate against the card's own `boon` keyword, so the bar exists whether
   *  or not a boon is in the pool today.
   *  docs/blood-and-gear-design.md §5 */
  barsBoons?: boolean;
  /** "Allies and younger vampires get −1 intercept against this Anarch"
   *  (Stolen Police Cruiser) — a PERSISTENT penalty carried by a card on
   *  the ACTING minion, so it holds for every action they take. The
   *  action-scoped twin is `ActionInterceptModified.filter`, and both
   *  read one helper. docs/opposing-statics-design.md §1 */
  opposingInterceptPenalty?: {
    amount: number;
    kinds?: MinionKind[];
    younger?: boolean;
    /** "TZIMISCE get −1 intercept against Rutor" — a fourth arm of the
     *  same union. docs/first-blood-tremere-design.md §1 */
    clans?: string[];
    /** "Younger SABBAT vampires get −1 intercept against Lucita" — not an
     *  arm: a younger vampire has to be of one of these sects as well.
     *  docs/lasombra-design.md §8.4 */
    youngerSects?: Sect[];
    /** "…against THIS ANARCH" (Stolen Police Cruiser): only while the bearer
     *  is of this sect. */
    bearerSect?: Sect;
  };
  /** "The attached minion gets −1 stealth when bleeding THIS REACTING
   *  VAMPIRE'S CONTROLLER" (Darksight): the reacting vampire, whose
   *  controller is read as things stand, and the Methuselah who controlled
   *  it, for when it has left play. docs/lasombra-design.md §8.4 */
  stealthWhenBleeding?: { amount: number; vampire: MinionId; seat: SeatId };
  /** "Vampires attempting to block the attached vampire burn 1 blood"
   *  (Archon) — the persistent twin of `ActionFrame.blockCosts`, keyed on
   *  the bearer rather than on one action. docs/opposing-statics-design.md §2 */
  blockToll?: {
    amount: number;
    payWith: "blood" | "bloodOrLife";
    /** "Minions with 1 or more of YOUR corruption counters must burn 1
     *  blood or life to attempt to block Sergio" — the toll falls only on
     *  a blocker the card's controller has corrupted.
     *  docs/crypt-wave-5.md §3 */
    yourCorruption?: boolean;
    /** "VAMPIRES must burn 1 blood to attempt to block this Black Hand
     *  vampire" (Dominion) — the same kind filter as
     *  `ActionFrame.blockCosts`, which `blockTollFor` already reads off
     *  the spread entry: an ally blocks for free instead of being barred.
     *  docs/malkavian-design.md §8 */
    kinds?: MinionKind[];
    /** "YOUNGER vampires must burn 1 blood to attempt to block Kamiri": only
     *  a blocker of smaller capacity than the bearer, strictly. Any other
     *  vampire blocks free. docs/laibon-design.md §2, K4 */
    younger?: true;
  };
  /** "If an ally blocks Kamiri and combat occurs, burn the ally at the end of
   *  the action": noted as the combat begins, whoever then wins it, and paid
   *  in `finishAction`. A block without a combat burns nothing.
   *  docs/laibon-design.md §2, K4; §5, question 15 */
  burnsAllyBlocker?: true;
  /** "\<Clan\> get +N strength in combat with \<this vampire\>" (Kevin
   *  Jackson) — a bonus the BEARER hands to whoever is fighting them, the
   *  mirror of every other combat static here. Read by
   *  `opposingGrantedStrength` off the live frame
   *  (docs/crypt-wave-3.md §1). */
  opposingStrengthBonus?: { amount: number; clan?: string };
  /** "\<This vampire\> gets +2 votes when casting votes AGAINST BLOOD HUNT
   *  referendums" (Jason Newberry). Unlike every other vote static, this
   *  one depends on which WAY the vote is being cast — a direction chosen
   *  at cast time — so it is applied per option rather than folded into
   *  the vampire's single vote count. docs/crypt-wave-6.md §1 */
  voteBonus?: {
    amount: number;
    direction?: "for" | "against";
    variant?: "political" | "bloodHunt";
  };
  /** "Vampires must burn 1 blood to cast votes and ballots AGAINST
   *  referendums called by \<this vampire\>" (Alexander Silverson) — a
   *  toll carried by the CALLING minion, paid by each voter to cast. The
   *  block-tax shape one frame over: it gates the option as well as being
   *  charged, and a voter who cannot pay simply cannot vote that way.
   *  docs/crypt-wave-6.md §2 */
  voteTollAgainst?: { blood: number };
  /** "Any vampire casting votes or ballots AGAINST a referendum called by
   *  \<this vampire\> burns N blood ONCE RESULTS ARE TALLIED" (Hartmut
   *  Stover). Not a toll: it's never asked before a cast, and a vampire with
   *  no blood votes freely. Cheval de Bataille's charge, on the calling
   *  vampire. Read through `tallyTaxAgainst`. docs/sabbat-clans-design.md §8 */
  tallyTaxAgainst?: { blood: number };
  /** "When any older vampires are in torpor that \<this vampire\> may
   *  diablerize, he must attempt a diablerie action (unless he must hunt)"
   *  (Phillipe Rigaud). Read through `owesDiablerie`.
   *  docs/sabbat-clans-design.md §8 */
  mustDiablerizeOlder?: true;
  /** "If you control a LOCKED MINION, \<this vampire\> must bleed with +N
   *  bleed as a Ⓓ action unless she must hunt" (Elen Kamjian). Read in
   *  two places that must agree — the mandatory-action gate in
   *  `minionPhaseOptions` and the `+N` in `currentBleed` — because the
   *  compulsion and the bonus are one sentence, and a bonus that applied
   *  when she was free would be inventing text.
   *  docs/crypt-wave-7.md §2 */
  mustBleed?: { bonus: number; whileControlsLocked?: boolean };
  /** "Minions must burn the top card of their library to attempt to block
   *  \<tagged\> allies" (Parijat) — a block toll radiated at the whole
   *  table, in a third currency. docs/crypt-wave-7.md §6 */
  globalBlockToll?: { payWith: "libraryCard"; actorTags: string[] };
  /** "While \<this vampire\> is ready, ZOMBIES (allies and retainers) you
   *  recruit or employ get +1 starting life" (Ashur-uballit). Read at the
   *  entry path, where the life is computed — and it raises the minion's
   *  `capacity` too, because for an ally that field IS the printed
   *  starting life (p. 11, "a reference, not a cap"), so bumping one
   *  without the other would have `drainOverCapacity` burn the point
   *  back off immediately. docs/crypt-wave-6.md §4 */
  recruitLifeBonus?: { amount: number; tag: string };
  /** "Inflicts +N damage with RANGED strikes (even at close range)"
   *  (Noluthando). The parenthetical describes existing behaviour — a
   *  ranged strike already works at close range — so the only new thing
   *  is the bonus (docs/crypt-wave-3.md §4). */
  rangedDamageBonus?: number;
  /** "Blood hunts cannot be called on the attached vampire" (Archon). */
  noBloodHunt?: boolean;
  /** "If you control a ready prince or justicar, blood hunts cannot be
   *  called on Theo" (Theo Bell, G2) — Archon's bar while the bearer's
   *  controller controls a ready vampire with one of these titles, Theo
   *  himself included. Read when the hunt would be pushed.
   *  docs/brujah-camarilla-design.md §9 */
  noBloodHuntWhileControllerHasReadyTitle?: VampireTitle[];
  /** "If the attached vampire's blood is reduced to 0 in combat, the
   *  attached vampire is burned and the Methuselah controlling the
   *  opposing minion gains pool equal to the attached vampire's capacity"
   *  (Anathema). "Regardless of the source of the loss", but there must be
   *  an actual loss [RTR 19980623]; a vampire already burned by damage
   *  resolution pays nothing [LSJ 20021120]; several pay once
   *  [LSJ 20021117]. Marked in `emit`, paid by the `settle` sweep
   *  `burnEmptiedInCombat`. docs/brujah-camarilla-design.md §9 */
  burnWhenEmptiedInCombat?: boolean;
  /** "If this vampire changes sects, burn this card" (Go Anarch). Asked in
   *  `emit` after every `MinionSectChanged` on the bearer.
   *  docs/hand-play-design.md §13.12 */
  burnOnSectChange?: boolean;
  /** "If this vampire successfully diablerizes another vampire, burn this
   *  card at the end of the action" (Trophy: Diablerie). Read off the
   *  action's `diablerists` as the action ends. */
  burnAfterDiablerie?: boolean;
  /** "Your prey plays with an OPEN HAND" (Revelations superior) — a
   *  seat-level card in play, read by `openHandsFor` alongside Owl
   *  Companion's combat-scoped version. Structural and continuous, which
   *  is what masking is good at; it is the *momentary* reveal of
   *  Revelations' basic mode that the phase-6 "who has looked at this
   *  card" gap is about. docs/last-buildable-design.md §2 */
  opensPreyHand?: boolean;
  /** "This minion cannot be the target of other Methuselahs' actions"
   *  (Secure Haven). A bleed targets a SEAT, not a minion, so a haven
   *  does not stop bleeds — that falls out of the model.
   *  docs/granted-bleed-and-target-costs-design.md §3 */
  untargetableByOthers?: boolean;
  /** "WHILE THE VAMPIRE WITH THIS CARD IS READY, he or she cannot be the
   *  target of other Methuselahs' actions" (Trophy: Safe Passage). */
  untargetableByOthersWhileReady?: boolean;
  /** "Allies cannot block this Anarch" (Libertas) — the PERSISTENT form
   *  of `ActionFrame.blockRestrictions.noAllies`, keyed on the bearer
   *  rather than on one action, so it covers every action they take.
   *  docs/play-cost-design.md §5 */
  alliesCannotBlock?: boolean;
  /** "Minions WITHOUT Auspex [aus] cannot perform actions directed at
   *  this vampire" (Shadow Cloak) — `untargetableByOthers` with a
   *  discipline escape hatch, read through `disciplinesOf` so a granted
   *  level counts. `level` is the least that an actor needs: "minions
   *  without SUPERIOR Auspex [AUS]" (Sleep Unseen's superior).
   *  docs/after-resolution-design.md §5, docs/red-list-design.md §8 */
  untargetableExceptDiscipline?: { discipline: string; level: "basic" | "superior" };
  /** "When Skidmark is acting, you do not replace any cards you play until
   *  the end of the action": every card that his controller plays, his own
   *  action card included, whoever plays it. Asked in `scheduleReplacement`.
   *  docs/red-list-design.md §5 question 7, §8 */
  holdsReplacementsWhileActing?: true;
  /** "The bearer cannot hunt" (Talbot's Chainsaw), "the attached vampire
   *  cannot hunt" (Pulled Fangs) — EVERY hunt action: the basic hunt
   *  (`auraBlocksHunt`), a hunt action card and a granted hunt
   *  (`bearerCannotHunt`). Owner, 2026-12-13.
   *  docs/brujah-antitribu-design.md §9.3 */
  cannotHunt?: boolean;
  /** "This vampire cannot hunt AS NORMAL" (Legacy of Caine) — the basic hunt
   *  alone (`auraBlocksHunt`). "Other non-standard hunt actions are still
   *  permitted" [LSJ 20090606]. docs/lasombra-design.md §8.11 */
  cannotHuntAsNormal?: boolean;
  /** "…if they must hunt, they go to torpor instead" (Pulled Fangs) —
   *  settled when the turn frame surfaces in its controller's minion
   *  phase, for a vampire that can act and owes a hunt (`mustHunt`). */
  torporIfMustHunt?: boolean;
  /** "The attached vampire cannot commit diablerie" (Alastor), read
   *  through `cannotDiablerize`. */
  cannotDiablerize?: boolean;
  /** "You and Gem can play cards requiring a Ventrue as if she were a
   *  Ventrue": a clan requirement met by this minion, and by its
   *  controller's master cards when `controllerToo` ("You and …"). Read by
   *  `playsAsClan` (docs/hand-play-design.md §9.7 group 4). */
  playsAsClan?: { clans: string[]; controllerToo?: boolean };
  /** "You and Mata Hari can play cards requiring a sect and/or clan as if she
   *  were of that required sect and/or clan": `playsAsClan` for every clan,
   *  and the same for every sect. Read by `meetsClanAsThough` and
   *  `meetsSectAsThough`; the card's own effects ask `isOfSect` and
   *  `isOfClan`. docs/red-list-design.md §8 */
  playsAsAny?: { sect?: true; clan?: true; controllerToo?: boolean };
  /** "Karl can play cards requiring a justicar as if he were a justicar":
   *  a title requirement met by this minion. Gives no votes. */
  playsAsTitle?: VampireTitle[];
  /** "Matteus may burn 1 additional blood to play an action card that
   *  requires an archbishop or cardinal": the same for an action card alone
   *  (`playedAsAction`), at a price added to the card's cost. A card that
   *  his own title meets costs nothing extra. Read by `titleSurcharge`. */
  paysToMeetTitle?: { titles: VampireTitle[]; blood: number };
  /** "She can recruit a werewolf ally as if she met the requirements of
   *  playing that card" (Petaniqua, Winterlich): every requirement of an
   *  ALLY carrying one of these tags is met by this minion, read in
   *  `requirementRefusal`. No such ally prints a Discipline, so the mode
   *  check needs no waiver. docs/hand-play-design.md §12.5 path 3a */
  recruitsAsThoughRequired?: string[];
  /** "If Enkidu successfully performs an action to employ a retainer, he
   *  unlocks at the end of the turn": the bearer's own copy of NRA PAC's
   *  promise, kept on the minion when a card of one of these types enters
   *  play from its successful action. docs/hand-play-design.md §12.5 path 3a */
  unlockAfterSuccessfulPlay?: PlayCostCardType[];
  /** A standing hand-size effect of a vampire's own text that is not "you
   *  get +N" (that is `conditional`): "each Methuselah gets", "your prey
   *  gets", "+1 for each location you control", "while in combat". Read
   *  by `handSizeOf` over every seat's minions (§9.7 group 4). */
  handSizeAura?: {
    amount: number;
    who: "you" | "each" | "prey";
    whileReady?: boolean;
    whileInCombat?: boolean;
    perLocation?: boolean;
    /** From a `[MERGED]` line, so only while this card is the advanced one
     *  of a merged vampire (Dancin' Dana, p. 37). */
    whileMerged?: boolean;
  };
  /** "While the bearer is ready, this equipment cannot be moved or stolen"
   *  (Eye of Hazimel), read through `equipmentMovable` by every option
   *  that moves equipment. */
  immovableWhileReady?: boolean;
  /** "If this equipment is burned, it inflicts N unpreventable
   *  environmental damage on the bearer" (Eye of Hazimel), read by
   *  `burnPermanent`. */
  burnDamagesBearer?: { amount: number };
  /** "During your unlock phase, burn 1 pathos counter from that equipment.
   *  Remove the equipment from the game if it has no pathos counters"
   *  (Grasp the Ghostly, hand play §12.10.4): put on the card it moves,
   *  read in its controller's unlock sweep. Burned before then, it goes to
   *  its owner's ash heap as any card does [LSJ 20060209]. */
  counterUpkeep?: true;
  /** "If the bearer is ready during your unlock phase, this weapon
   *  inflicts N unpreventable damage on a ready minion you control"
   *  (Talbot's Chainsaw). Weapon damage: the bearer does not inflict it and
   *  it is not environmental [LSJ 20090304-1]. */
  unlockDamageOwnMinion?: { amount: number };
  /** "The bearer gets 1 press (mandatory), only usable to continue combat
   *  during the first round" (Talbot's Chainsaw). An opposing press to end
   *  still cancels it (p. 30; owner ruling 2026-11-02). */
  mandatoryFirstRoundPress?: boolean;
  /** Several grants on one card — "superior Potence and superior
   *  Chimerstry" (Eye of Hazimel). Additive with `disciplineGrant`. */
  disciplineGrants?: Array<{ discipline: string; level: DisciplineLevel }>;
}

/** "Instead of <X> as normal, burn 1 counter from this card"
 *  (docs/counter-sinks-design.md): the Capuchin pays for replacement
 *  draws, Touch of Oblivion pays to keep a minion locked. The counter is
 *  spent *in place of* the thing, and the card burns when it runs out. */
export interface PermanentCounterSink {
  instead: "replacement" | "unlock";
  /** "Burn this card if it has no counters." */
  burnWhenEmpty?: boolean;
}

/** Counters on a card in play that may pay another card's cost
 *  (docs/cost-sources-design.md): "Ravnos you control can use those
 *  counters to pay some or all of the blood cost of action cards they
 *  play". Denormalized at entry like `statics`, so neither the option
 *  enumeration nor the payment needs a registry lookup. */
export interface PermanentCostSource {
  pays: Array<"blood" | "pool">;
  /** Which card type it pays for — "action" is card type Action, not
   *  "anything played as an action" (equipment is its own type). */
  for: "action" | "equipment";
  /** "Ravnos you control can use those counters…" */
  clan?: string;
  /** "…can lock this location to use those counters": it must be
   *  unlocked to be used, and spending locks it. */
  locks?: boolean;
  /** "If this location has no counters, burn it." */
  burnWhenEmpty?: boolean;
  /** "You can lock this location to reduce the cost of an action card … by
   *  1 blood" (The Line) — a source that pays a FIXED amount from nowhere
   *  rather than from counters. Present means "this much, every use"; the
   *  counters are neither read nor spent, and `locks` is what limits it.
   *  docs/stealable-locations-design.md §2 */
  flat?: number;
}

/** Statics a card in play radiates onto *other* minions rather than its
 *  bearer: "Gangrel you control get +1 strength" (Gangrel Revel),
 *  "Assamites get +1 stealth when bleeding" (The Khabar: Community).
 *  Denormalized at entry like `statics`, so derived values never need the
 *  registry. */
export interface PermanentAura {
  /** Whose minions it reaches: only the card's controller's, or every
   *  Methuselah's ("Gangrel **you control**" vs a bare "Assamites"). */
  scope: "controller" | "global";
  /** "ALLIES get +1 intercept against vampires" (The Unmasking) — the
   *  first aura that reaches minions by KIND rather than by clan or sect.
   *  Read in `auraReaches` with the other minion filters. */
  kind?: MinionKind;
  /** "All … CHANGELING allies get +1 bleed" (Song of Pan): the printed
   *  sub-type, asked with `kind`. docs/lasombra-design.md §8.10 */
  tag?: string;
  /** Conditional statics the aura gives every minion it reaches — "+1
   *  intercept AGAINST VAMPIRES" (The Unmasking). Read by the same
   *  `conditionHolds` as a card's own `statics.conditional`, against the
   *  minion the aura reaches, so "against vampires" means the action's
   *  acting minion exactly as it does on Carlton Van Wyk.
   *  docs/tremere-antitribu-design.md §4 */
  conditional?: ConditionalStatic[];
  clan?: string;
  sect?: Sect;
  /** "**Titled** Brujah get +1 bleed and +1 vote" (New Carthage) — the
   *  aura must not turn an untitled vampire into a vote source.
   *  docs/politics-locations-design.md §2 */
  titledOnly?: boolean;
  /** "Each NON-TITLED Toreador antitribu you control gets +1 vote"
   *  (Foundation Exhibit) — the mirror of `titledOnly`. Read with the
   *  other minion filters in `auraReaches`. */
  untitledOnly?: boolean;
  /** "PRIMOGEN cannot attempt political actions and get one less vote"
   *  (Beyond Reproach) — ONE named title, where `titledOnly` is any of
   *  them. docs/table-referendums-design.md §2 */
  title?: VampireTitle;
  /** "…cannot attempt political actions" — the political sibling of
   *  `cannotHunt`: an aura that takes an ACTION KIND away rather than
   *  modifying it. docs/table-referendums-design.md §2 */
  cannotActPolitical?: boolean;
  /** "WHILE YOUR PREY CONTROLS A VAMPIRE IN TORPOR, vampires you control
   *  get +1 bleed" (Raising the Portcullis) — the first aura whose
   *  condition reads ANOTHER seat's board. Derived on every read, like
   *  the combat-scoped retainer statics, so nothing has to notice when it
   *  stops being true. docs/opposing-statics-design.md §3 */
  whilePreyHasTorporVampire?: boolean;
  /** "…get +1 vote" / "Ventrue get −1 vote" (New Carthage) — a global
   *  vote static, folded into the per-minion count in `pollingOptions`
   *  and CLAMPED AT ZERO there: a negative never becomes votes against. */
  votes?: number;
  /** Persistent bonus to printed combat strength. */
  strength?: number;
  /** "+N stealth when bleeding" — applies only to bleed actions. */
  bleedStealth?: number;
  /** Persistent bonus to bleed amount ("Ravnos get +1 bleed"). */
  bleed?: number;
  /** "…and do not hunt as normal" (Week of Nightmares) — the hunt action
   *  is simply not offered to them. */
  cannotHunt?: boolean;
  /** "Sabbat vampires you control get +1 hunt" (The Hungry Coyote) — the
   *  positive sibling of `cannotHunt`, read by `huntAmountFor`.
   *  docs/blood-locations-design.md §4 */
  hunt?: number;
  /** "Sabbat vampires get −1 stealth DURING HUNT ACTIONS" (Festivo dello
   *  Estinto) — the hunt sibling of `bleedStealth`, signed, and read in the
   *  same place. docs/hunt-payouts-design.md §3 */
  huntStealth?: number;
  /** "Minions get -1 stealth on DIRECTED actions" (National Guard Support):
   *  the directed sibling of `huntStealth`, signed, and read in the same
   *  place. docs/keepers-of-tradition-design.md §2 */
  directedStealth?: number;
  /** "Sabbat vampires successfully hunting gain enough blood from the blood
   *  bank to REACH FULL CAPACITY" (Festivo dello Estinto) — not a bigger
   *  `hunt` bonus but a different answer to the same question, so it is
   *  folded by `huntAmountFor` rather than added to it.
   *  docs/hunt-payouts-design.md §3 */
  huntFill?: boolean;
  /** "…and N optional maneuver(s) each combat" (Brujah Debate) — credits
   *  granted at combat start, persisting until spent. */
  maneuverPerCombat?: number;
  /** "Vampires with capacity N or less…" — an upper bound to go with the
   *  clan/sect filters (Aranthebes). */
  maxCapacity?: number;
  /** "…get -N bleed against you": applies only when the bleed's target is
   *  this card's controller (Aranthebes). */
  bleedAgainstController?: number;
  /** "…any Malkavian's bleed actions cost 1 ADDITIONAL BLOOD" (Tryphosa)
   *  — read at announcement (`bleedSurchargeFor`), stamped on the action
   *  as `bleedSurcharge` and paid only if the bleed succeeds
   *  [PIB 20121031] (p. 27). docs/malkavian-design.md §6.2 */
  bleedBloodCost?: number;
  /** "WHILE TRYPHOSA IS READY" — the aura rides on a vampire and holds
   *  only while that vampire is ready. This and the three conditions below
   *  are about the minion that bears the card, so without one (a seat-level
   *  card) they don't hold. docs/red-list-design.md §8 */
  whileHolderReady?: boolean;
  /** "While Marcus is ready and A PRINCE": the title he has the use of now
   *  (`effectiveTitle`), so not while it's contested or dormant (p. 39). */
  whileHolderTitle?: VampireTitle;
  /** "While he is ready and SABBAT" (Marcus Vitel ADV). */
  whileHolderSect?: Sect;
  /** From a `[MERGED]` line, so only while this card is the advanced one of a
   *  merged vampire (p. 37), as `handSizeAura.whileMerged` is. */
  whileMerged?: true;
  /** "While <this card> is unlocked, …" — the aura is live only while the
   *  card in play is unlocked (Aranthebes). */
  requiresUnlocked?: boolean;
}

/** A card in play: a seat-level permanent (location, most masters) or a
 *  card attached to a minion (equipment, retainers, Blood Doll). Statics
 *  and tags are denormalized from the handler at entry so derived values
 *  never need the registry. */
export interface PermanentInPlay {
  card: CardInstance;
  /** Who controls this card in play (p. 16): the Methuselah who played it
   *  — "even if it is played on a card controlled by another Methuselah",
   *  so an attached master is NOT controlled by the minion's controller.
   *  Optional: defaults to the seat/bearer holding it. */
  controller?: SeatId;
  /** Whose card it is (p. 16); burned cards go to the owner's ash heap. */
  owner?: SeatId;
  locked: boolean;
  /** The combat round this card entered play, when it entered play DURING
   *  a combat at all. "Not usable the round it is put in play" (Molotov
   *  Cocktail) is a question about the CARD's age, which no existing
   *  field could answer: `cf.round` alone gives the combat's age, and a
   *  card that arrives in round 3 has to know it.
   *  docs/armed-mid-combat-design.md §2 */
  attachedRound?: number;
  /** "During X, do Y" latch — one use per phase (p. 16); reset at unlock. */
  usedThisPhase: boolean;
  /** How many times this phase, for the rare card that allows more than
   *  one ("…and, if you control a ready baron, ANOTHER ready Anarch you
   *  control can gain 1 blood as well" — Carfax Abbey). Reset beside
   *  `usedThisPhase`, which is deliberately left a boolean: every other
   *  latch in the engine means exactly one.
   *  docs/blood-locations-design.md §3 */
  phaseUses?: number;
  /** "Once each turn …" latch (the archetypes) — cleared on TurnBegan,
   *  beside `grantedActionUses`. Set when the benefit is TAKEN, so
   *  declining an optional offer does not spend the turn's use. Optional:
   *  undefined reads as false, leaving existing fixtures untouched. */
  usedThisTurn?: boolean;
  statics: PermanentStatics;
  tags: string[];
  /** Statics this card radiates onto other minions (Gangrel Revel). */
  aura?: PermanentAura;
  /** The same, for a card printing MORE THAN ONE aura clause with
   *  different filters ("Titled Brujah get +1 bleed and +1 vote. Ventrue
   *  get −1 vote" — New Carthage). Additive with `aura` rather than
   *  replacing it: migrating the singular field would have rewritten an
   *  event, an applier and a dozen specs to serve one card.
   *  docs/politics-locations-design.md §2 */
  auras?: PermanentAura[];
  /** Counters here may pay another card's cost (Ravnos Carnival/Cache,
   *  docs/cost-sources-design.md). */
  costSource?: PermanentCostSource;
  /** "Instead of X as normal, burn 1 counter from this card" (Visit from
   *  the Capuchin, Touch of Oblivion). */
  counterSink?: PermanentCounterSink;
  /** "The <named> minion does not unlock as normal" for as long as this
   *  card is in play (Toreador Grand Ball). The one-shot form is
   *  MinionState.skipNextUnlock. */
  preventsUnlock?: MinionId;
  /** "That minion's non-bleed actions cannot be blocked" (Toreador Grand
   *  Ball) while this card is in play. */
  unblockable?: { minion: MinionId; exceptBleed?: boolean };
  /** "The chosen vampire" — an answer to a ChoiceFrame that a later
   *  clause on the same card reads back (The Rack). */
  chosen?: MinionId;
  /** "Choose a location" — the CARD answer of the same kind (Guard Duty).
   *  docs/master-intercept-design.md §4 */
  chosenCard?: CardInstanceId;
  /** "…and choose a Discipline" (Infernal Pact) — the DISCIPLINE answer
   *  of the same kind. docs/tremere-antitribu-design.md §6.3 */
  chosenDiscipline?: string;
  /** "When this card enters play, choose a clan" (Trophy: Clan Respect). */
  chosenClan?: string;
  /** The action in which a `payToUnlock.oncePerAction` was last used
   *  ("Once each action, this vampire can burn 1 blood to unlock and
   *  attempt to block", Trophy: Domain). */
  payUnlockAction?: string;
  /** Whether this card was unlocked when its controller's turn began —
   *  written by the unlock sweep before it unlocks anything ("if Club
   *  Zombie is unlocked at the start of your turn"). */
  unlockedAtTurnStart?: boolean;
  /** Retainers only: life counters from the blood bank (p. 22). A retainer
   *  whose life reaches 0 is burned (p. 31–32). */
  life?: number;
  /** Generic counters sitting on the card (Dreams of the Sphinx, Powerbase,
   *  the many bespoke counter cards). Distinct from `life`/blood — a plain
   *  tally the card's own rules accumulate and spend. */
  counters?: number;
  /** Counters that ANOTHER card put here, by their name (Dominique's vandal
   *  counters), as `MinionState.counters` is for a minion. Apart from
   *  `counters`, because the card's own rules never count or spend these.
   *  They stay when the card changes hands. docs/sabbat-clans-design.md §8 */
  namedCounters?: Record<string, number>;
  /** "A minion cannot perform *each action* via the same copy of a card in
   *  play more than once each turn, even if they unlock" (p. 20) — the
   *  limit is per minion, per granted action, per copy, so one seat-level
   *  card granting an action to several minions is spent once per minion
   *  (docs/granted-actions-design.md §4.3). Recorded at announcement;
   *  reset for every entry each turn. `grant` is the grant's index on a
   *  card with several (`cryptGrantedAction`), so each one is spent on
   *  its own (docs/brujah-camarilla-design.md §11.3). */
  grantedActionUses?: Array<{ minion: MinionId; key: string; grant?: string }>;
  /** Cards moved OUT OF PLAY onto this card — neither hand, nor library,
   *  nor in play (Black Market Cache, Shilmulo Tarot, Fleshforge
   *  Chamber). The rulebook's own precedent for such a zone is a
   *  contested unique, "turned face down and out of play" (p. 14).
   *  docs/library-search-design.md §5 */
  stored?: CardInstance[];
  /** "During an action directed at the SAME Methuselah" (Shadow Cast) —
   *  the seat the action that placed this card was directed at.
   *  docs/after-resolution-design.md §5 */
  againstSeat?: SeatId;
  /** "Give pool to a Methuselah with no pool to keep them in the game"
   *  (Life Boon) — the Methuselah who owes this card's controller: whose
   *  unlock phases it may steal from, and whose next victory point it
   *  takes. docs/victory-points-design.md §4 */
  boonTarget?: SeatId;
  /** The Methuselah this card's controller OWES — the reverse of
   *  `boonTarget`: "the high bidder may steal up to 2 pool from you"
   *  (Extremis Boon). docs/boons-design.md §5 */
  boonCreditor?: SeatId;
  /** The two vampires that a favor is between (King's Favor): `by` owes it
   *  and `to` is owed it. Neither has to be in play still, and the card
   *  stays without them. docs/laibon-design.md §5 question 10 */
  favor?: { to: MinionId; by: MinionId };
  /** The minion that this card was lifted off as they left play, while its
   *  question is still open (Guruhi Kholo). The move that answers it names
   *  them in the log. docs/laibon-design.md §2, K7 */
  cameOff?: MinionId;
  /** A minion this card is ABOUT but is not attached to (Slaughtering the
   *  Herd sits on the predator's vampire and feeds — and dies with — the
   *  vampire that played it). docs/taking-actions-design.md §6 */
  linkedMinion?: MinionId;
  /** The vampire in the UNCONTROLLED REGION this card names — "choose a
   *  younger Gangrel in your uncontrolled region" (Gather), "the controller
   *  chooses a vampire in his or her uncontrolled region" (Tomb of Rameses
   *  III). Its own field rather than `linkedMinion`, because that one names
   *  a minion IN PLAY and every reader of it assumes so.
   *  docs/uncontrolled-graduation-design.md §2 */
  linkedUncontrolled?: MinionId;
  /** The vampire a seat-level card was played ABOUT — "choose a vampire and
   *  put this card in play" (Distant Friend). Its own field rather than
   *  `linkedMinion`, which a card put in play by an action already spends on
   *  the ACTOR. docs/vote-changing-design.md §1 */
  chosenMinion?: MinionId;
  /** The minions a seat-level card CHOSE, plural — "choose X minions and put
   *  this card in play" (Bloodlust). Picked before the action is announced
   *  (p. 25) and written down as the card arrives.
   *  docs/bearer-rush-grants-design.md §3 */
  chosenMinions?: MinionId[];
  /** The Methuselahs a referendum's terms NAMED, for a card the referendum
   *  put in play — "the chosen Methuselah has −1 hand size" (Hand
   *  Intervention), "each chosen Methuselah gets +1 hand size" (Year of
   *  Fortune). Read by `handSizeOf` for `statics.chosenSeatHandSize`.
   *  docs/tremere-antitribu-design.md §10.3 */
  chosenSeats?: SeatId[];
  /** Face up (public) or face down — the owner may look at them at any
   *  time, nobody else may (Shilmulo Tarot). Masked in `redactFor`. */
  storedFaceUp?: boolean;
  /** "…that Methuselah ignores this effect until the end of the game"
   *  (Recalled to the Founder). A per-seat exemption from this card's own
   *  recurring effect, kept ON THE CARD rather than on the seat: it is
   *  this copy's clause, and a second copy must not inherit it.
   *  docs/gehenna-unlock-design.md §4 */
  exemptSeats?: SeatId[];
  /** This card does nothing for now: a retainer whose employer opposes
   *  Stanislava in combat, or a card that works only for a sect or clan its
   *  bearer isn't of (`onlyForBearer`). What it had is kept here, and `statics` and the
   *  auras are empty, so no derived read has to learn to skip it. Hooks and
   *  abilities skip an entry that has this. Written and cleared only by
   *  `syncSilencedCards`. Public. docs/anarchs-design.md §8.3 */
  silenced?: { statics: PermanentStatics; aura?: PermanentAura; auras?: PermanentAura[] };
  /** Equipment whose bearer can't use it in the combat going on (Frenzy,
   *  Form of the Bat): the `EQUIPMENT_USE_STATICS` it had, taken out of
   *  `statics` until the bar ends. The rest of `statics` still applies, and
   *  so do the card's hooks. Written and cleared only by
   *  `syncBarredEquipment`. Public. docs/anarchs-design.md §8.7 */
  withheld?: PermanentStatics;
}

/** A face-down-ish crypt card sitting in the uncontrolled region with the
 *  pool counters invested in it so far (p. 35). Counters may exceed
 *  capacity; the excess drains only when the vampire enters play. */
export interface UncontrolledEntry {
  card: MinionState;
  counters: number;
}

/**
 * One copy of a unique card, held face down and out of play while its
 * control is contested (p. 17).
 *
 * The whole object is kept, not just its name, because a contest ends by
 * the card coming BACK — "the card is unlocked and turned face up during
 * your next unlock phase" — with everything that was on it. Yielding
 * burns it, and "any cards or counters stacked on the yielded card are
 * also burned", which is what keeping the object whole makes possible.
 */
export interface ContestedCard {
  card: CardInstance;
  /** A card in play: a location, an equipment, a retainer, a master. */
  permanent?: PermanentInPlay;
  /** A minion: a crypt card, or a unique ally. Held whole — blood,
   *  counters and every attached card travel with it. */
  minion?: MinionState;
  /** The minion an attached permanent came off, so it goes back where it
   *  was. A bearer who is gone by then leaves the card nowhere to return
   *  to, and it is burned (§5). */
  bearer?: MinionId;
  /** The title this card was granting when it went face down (Praxis
   *  Seizure, Regent). Held so winning the contest restores it: the
   *  bearer loses the title while the card is out of play (p. 17,
   *  "out of play"), and a contest can be won turns later. */
  title?: VampireTitle;
  /** That title's city, which is what its next contest is about (p. 39). */
  city?: string;
  /** "This card contests the chosen location AS IF IT WERE THE SAME CARD"
   *  (Political Seizure): the location, by card and by name. It's never a
   *  copy of the location itself, so it can't come into play as one
   *  [LSJ 19980223]. Public, as every contested card is.
   *  docs/lasombra-design.md §8.11 */
  contests?: { id: CardInstanceId; name: string };
}

export interface SeatState {
  id: SeatId;
  pool: number;
  minions: MinionState[];
  /** Uncontrolled region (p. 15): vampires being influenced into play. */
  uncontrolled: UncontrolledEntry[];
  /** Remaining crypt draw pile (top = index 0). */
  crypt: MinionState[];
  hand: CardInstance[];
  /** A card of the hand that another card chose and set aside, "kept apart
   *  face down" (Charming Lobby) [ANK 20220704]. It's still in the hand for
   *  every COUNT (`handCount`) and for a look at the whole hand
   *  (`handCards`), but nothing can play, discard, or take it, so it isn't in
   *  `hand`. `at` is its place there. `redactFor` puts it back in its place
   *  for every other seat, so they can't tell which card it is. Optional, so
   *  old fixtures and saves are untouched. docs/laibon-design.md §8 */
  setAside?: { card: CardInstance; at: number };
  /** "+1 hand size UNTIL THE END OF THE GAME" (Benjamin Rose's
   *  referendum): a grant no frame outlives, so it sits on the seat. It is
   *  not a static on a card in play, because it stays when its source
   *  leaves play. Optional so old fixtures and saves are untouched.
   *  docs/first-blood-nosferatu-design.md §3 */
  handSizeBonus?: HandSizeGrant[];
  /** Counters on the Methuselah, by name ("target", "threat"): put there
   *  by a card played by hand (Deploy the Hand, Sabbat Threat), which may
   *  have left play since. `card` is that card's name and `by` the seat
   *  that applied it, who applies the effect for a bot. Optional so old
   *  fixtures and saves are untouched. docs/hand-play-design.md §13.2 */
  counters?: Record<string, SeatCounter>;
  /** Face-down draw pile; cards played from hand are replaced from here
   *  (p. 7). Empty library just means no more replacement. */
  library: CardInstance[];
  /** The discard pile (p. 16). Cards that are BURNED or DISCARDED go to
   *  their OWNER's ash heap — not their controller's — and it "can be
   *  examined by any Methuselah at any time", so it is the one fully
   *  public zone in the game. Optional so existing fixtures and saved
   *  command logs are untouched (the `idSeq` precedent).
   *  docs/ash-heap-design.md */
  ashHeap?: CardInstance[];
  /**
   * Cards this Methuselah holds in a CONTEST (p. 17).
   *
   * "For the duration of the contest, all of the contested cards are
   * turned face down and are OUT OF PLAY." Out of play is taken at its
   * word: the card is moved out of `permanents` / `minions` entirely, so
   * no derived read, enumerator or hook has to learn to skip it. A flag
   * left in place would have meant teaching several dozen sites a new
   * rule, and one of them being missed reads exactly like a card that
   * legitimately does nothing.
   *
   * Optional, the `ashHeap`/`idSeq` precedent: every existing fixture and
   * saved command log is untouched. docs/contested-design.md §2
   */
  contested?: ContestedCard[];
  /**
   * This Methuselah has announced a withdrawal and it is still on track
   * (p. 38, "Withdrawing from the Game").
   *
   * Announced in your unlock phase once your library is exhausted and you
   * begin a turn with less than a full hand. It succeeds at your NEXT
   * unlock phase provided that, in between, none of your minions entered
   * combat, none of your minions lost or spent blood, and you lost or
   * spent no pool. Any one of those clears the flag — "the withdrawal
   * fails if you lose a single blood or pool counter, EVEN IF you also
   * gain enough to make up for the loss", which is why this is a latch
   * tripped by the loss rather than a comparison of totals.
   */
  withdrawing?: boolean;
  ousted: boolean;
  victoryPoints: number;
  /** The turn number on which this seat last RECEIVED a victory point —
   *  "a Methuselah who has received a victory point since your last turn"
   *  (Lextalionis). A receipt, not a balance: a point later spent on
   *  Gambit Accepted was still received. docs/victory-points-design.md §2 */
  lastVictoryPointTurn?: number;
  /** The turn number of this seat's most recent turn that has ENDED —
   *  "since your last turn means between the end of your last turn and
   *  now" [LSJ 20020429]. Absent until the seat's first turn ends. */
  lastTurnEnded?: number;
  /** The turn number on which a minion of this seat last took a bleed action
   *  that didn't bleed successfully ("a Methuselah who has attempted an
   *  unsuccessful bleeding action since your last turn", Donatien): blocked,
   *  ended early, or resolved for 0 (p. 20, p. 46). Written as the action
   *  ends. */
  lastUnsuccessfulBleedTurn?: number;
  /** Cards awaiting "do not replace until your next unlock phase". */
  delayedDraws: number;
  /** The minion plays behind the `delayedDraws` cards — never longer than
   *  the count. Read only for `replaceBonusDraw`, which is asked when the
   *  card is DRAWN [PIB 20110718]. docs/malkavian-design.md §7.2 */
  delayedDrawsBy?: PlayedBy[];
  /** The same for `delayedDrawsDiscard`. */
  delayedDrawsDiscardBy?: PlayedBy[];
  /** "Do not replace until your next DISCARD phase" (Mirror Walk) —
   *  released as that phase opens. Until then the hand size is one lower
   *  (p. 50), which `heldReplacements` counts.
   *  docs/end-action-design.md §6 */
  delayedDrawsDiscard?: number;
  /** "Do not replace until your INFLUENCE phase" (Lupine Assault). It's a
   *  master, so no minion played it, and there's no `by` to keep.
   *  docs/held-hand-size-design.md §5 */
  delayedDrawsInfluence?: number;
  /** Pool still owed to the blood bank, 1 of it paid in each of this
   *  seat's discard phases — "Methuselahs may be credited up to 5 pool on
   *  the bid: winner pays 1 pool toward his or her debt during his or her
   *  discard phase until the debt is repaid" (Temptation of Greater Power).
   *  On the SEAT because the card that made it is in the ash heap.
   *  docs/auctions-design.md §4 */
  poolDebt?: number;
  /** Action keys no minion of this seat may perform again this turn
   *  ("minions controlled by the acting Methuselah cannot perform the
   *  same political action again this turn" — Delaying Tactics). Cleared
   *  on TurnBegan. docs/end-action-design.md §4 */
  cannotRepeat?: string[];
  /** An out-of-turn master card was played; it consumes a master phase
   *  action from this seat's next master phase (p. 8). */
  outOfTurnMasterUsed: boolean;
  /** Master phase actions booked for this seat's NEXT master phase ("at
   *  the start of their next master phase", Wash). Read and cleared as it
   *  opens. docs/out-of-turn-cancels-design.md §6 */
  masterActionsNext?: number;
  /** An out-of-turn TRIFLE resolved: "they gain a master phase action in
   *  their next master phase" (p. 9) — and that gain is the phase's one
   *  trifle gain. */
  trifleNextMaster?: boolean;
  /** "Each Methuselah CAN CHOOSE a ready vampire they control" (Ancient
   *  Influence, Reins of Power) — this seat's answer, held only between the
   *  choices and the payout that reads them ALL, then deleted. `null` is the
   *  real answer "nobody"; absent means "not asked yet", and the difference is
   *  what tells the payout it is the last one.
   *  docs/once-in-a-game-design.md §2 */
  referendumVampireChoice?: MinionId | null;
  /** Seat-level cards in play (locations and other masters). */
  permanents: PermanentInPlay[];
  // There is no auto-pass field here. The per-seat "pass when Pass is the
  // only option" switch lives in `LocalTransport` (`autoPass`), which
  // answers after a person-sized wait so the speed of a pass cannot tell
  // the table the seat had nothing (docs/meialua-ideas-design.md §2.2).
  // A second copy in the game state was read only by a test.
  /**
   * WHAT THIS METHUSELAH BROUGHT TO THE TABLE — the deck's composition,
   * one entry per copy, fixed at the deal and never changed afterwards.
   *
   * Owner ruling, 2026-09-06: "The AI should know what cards they have in
   * their deck, their hand, and whatever is out on the table and is
   * face-up." That is what a real player knows, because they built the
   * deck — and it is the missing half of the hidden-information model,
   * which until now could say what you may not SEE but had no way to say
   * what you already KNOW.
   *
   * IT IS COMPOSITION, NEVER ORDER. p. 14 keeps the library face down
   * even from its owner ("you may not read your own deck"), and that
   * stays true: `library` is still masked to everyone. Knowing what is in
   * the deck and what has already been drawn tells you what REMAINS, and
   * a player at a table can do exactly that arithmetic.
   *
   * Optional — a scenario snapshot has no decklist, and every existing
   * fixture and saved log is untouched (the `idSeq` precedent).
   * docs/ai-v2-design.md §6
   */
  deckList?: { crypt: string[]; library: string[] };
  /**
   * What is STILL IN this seat's own two piles, as sorted names.
   *
   * Added by `redactFor` for the seat itself and for nobody else; never
   * present in the real game state, and never written by the engine.
   *
   * SORTED IN THE REDACTION, deliberately. The piles themselves are face
   * down to everyone including their owner (p. 14), and what a player
   * legitimately knows is composition and never order — so the sort is
   * not presentation, it is the redaction: sorting here means the real
   * order never crosses the wire to a guest's client at all, where
   * sorting in the UI would ship it and merely decline to draw it.
   *
   * `deckList` is what they BROUGHT; this is what is left.
   */
  ownPiles?: { crypt: string[]; library: string[] };
  /** Play-cost modifiers this Methuselah is holding that belong to no
   *  frame and no card in play — "burn this retainer to reduce the cost
   *  of the next \<card\> you play" (Szlachta Assistant). Optional, so
   *  every existing fixture and saved log is untouched.
   *  docs/retainer-wave-design.md §4 */
  playCostMods?: PlayCostMod[];
  /** "Give the next X actions minions you control perform this turn +1
   *  stealth" (Veil the Legions superior) — a bank of charges, one spent
   *  per action this seat announces, cleared on TurnBegan ("this turn").
   *  A counter rather than a list of specific actions: spent one per
   *  action it is the same rule, and it serialises and replays.
   *  docs/other-vampire-modifiers-design.md */
  stealthCharges?: number;
  /**
   * "The next referendum a vampire you control calls passes
   * automatically" — armed by a card, consumed by the first qualifying
   * referendum push, so a second one polls normally.
   *
   * The RECORD carries the granting card's conditions, because they
   * differ per card and the engine must not hold any of them: Día de los
   * Muertos says "a SABBAT vampire … on this turn"
   * (`{ sect: "sabbat", thisTurnOnly: true }`), Cryptic Rider says "this
   * turn" with no sect, Malkavian Rider Clause says neither and therefore
   * waits. It was a plain boolean with the Sabbat test written into the
   * consumption site, which made the card's rule the mechanism's.
   * docs/referendum-riders-design.md §3
   */
  autoPassReferendum?: {
    /** The caller's sect must match, when the granting card names one. */
    sect?: Sect;
    /** "…on this turn" — cleared on `TurnBegan` beside `stealthCharges`.
     *  Absent means the grant waits however long it takes. */
    thisTurnOnly?: boolean;
  };
  /** Card names this seat has played at superior this turn, for "only one
   *  <card> can be played at superior each turn" (Veil the Legions). */
  superiorPlaysThisTurn?: string[];
}

// ---------------------------------------------------------------------------
// Events — past-tense facts, the only mutations (§7)
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: "TurnBegan"; seat: SeatId; turnNumber: number }
  /** `cardTypes` is the printed type line of the card that announced this
   *  action, when one did — the only thing that tells a "recruit"/"employ"
   *  action apart from any other `cardEffect` (conditional statics §2).
   *  Optional, so existing fixtures and saved logs are untouched. */
  /** `targetMinion` is optional (the `idSeq` precedent, so every existing
   *  fixture and saved log is untouched) and rides on the EVENT rather
   *  than being read off the frame, because the frame is not pushed until
   *  after this is emitted — which is exactly the trap Evan Klein's
   *  announce-time hook would have fallen into. docs/crypt-wave-7.md §1 */
  /** `cardName` is the CARD THE ACTION IS, when it is one. Without it a
   *  card-driven action read as "V1 takes an action" and the log never
   *  said which — the commonest line in the game, saying the least
   *  (owner report). */
  /** `cardDisciplines` is what the announcing card's played version requires.
   *  Optional, so a log saved without it reads as an action that requires
   *  none. docs/laibon-design.md §2 */
  /** `playsCard` is the NAME of the hand card this action equips or employs
   *  (Jack of Both Sides), which is public at announcement
   *  [LSJ 20100130]. Never its ID: the card itself isn't shown yet. */
  | { type: "ActionAnnounced"; actionId: ActionId; actionKind: ActionKind; acting: MinionId; seat: SeatId; target: SeatId | null; directed: boolean; targetSeats?: SeatId[]; targetMinion?: MinionId | null; targetMinions?: MinionId[]; cardName?: string; cardTypes?: PlayCostCardType[]; cardTags?: string[]; cardDisciplines?: string[]; playsCard?: string; callsReferendumOf?: string }
  /** `variant`: which of two lines at one level was played ("[aus]" or
   *  "[val]"), when the card has two; a limit "at [val]" reads it.
   *  `byHand`: a built card played by hand, for the log to say so. Absent
   *  on every other play, so a game without the switch is unchanged.
   *  docs/hand-play-built-cards-design.md §6
   *  `playsCard`: the NAME of the hand card that this one brings in
   *  (Concealed Weapon, Disguised Weapon), "announced by name … when the card
   *  or effect is declared" [LSJ 20100130] [ANK 20180925-2]. Never its ID:
   *  the card "need not … be shown until the effect resolves".
   *  `through`: the NAME of the action card that plays this one as its action
   *  succeeds (Charming Lobby). */
  | { type: "CardPlayed"; cardId: CardInstanceId; name: string; seat: SeatId; minion: MinionId | null; mode: DisciplineLevel | null; variant?: string; byHand?: true; playsCard?: string; through?: string }
  | { type: "CardResolved"; cardId: CardInstanceId; name: string; seat?: SeatId }
  | { type: "CardCanceled"; cardId: CardInstanceId; name: string }
  /** The minion playing the card left play before it resolved, so the card
   *  FAILS: no effect, and a cost already paid stays paid (owner ruling,
   *  December 7, 2026; docs/hand-play-design.md §9.5, answer 8). */
  | { type: "CardFailed"; cardId: CardInstanceId; name: string; minion: MinionId }
  | { type: "CardDrawn"; seat: SeatId; cardId: CardInstanceId }
  /** "You must shuffle it afterwards" (p. 14) — emitted after EVERY
   *  search, including one that found nothing. */
  | { type: "LibraryShuffled"; seat: SeatId }
  /** "Move a card from your hand to the BOTTOM of your library" (Heart of
   *  Nizchetus). Not a discard: it never reaches the ash heap and draws
   *  no replacement. docs/cheap-tail-design.md §5 */
  | { type: "CardBuried"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "Flip a coin" (Evan Klein) — the outcome, so a replay of the command
   *  log reproduces it without re-rolling. */
  | { type: "CoinFlipped"; minion: MinionId; tails: boolean }
  /** "REVEAL the top card of your library" (Gathii). Named, unlike
   *  `LibraryCardMoved`: revealing is exactly what makes it public. The
   *  card stays on top of the library. */
  | { type: "LibraryTopRevealed"; seat: SeatId; name: string }
  /** "Burn the top card of their library to attempt to block" (Parijat) —
   *  a block toll paid in cards rather than blood. The reducer finds the
   *  card by id, so it also carries a card found DEEPER in the library and
   *  burned (Repo Man's vehicle "burned without cost"). */
  | { type: "LibraryTopBurned"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "Move a library card from your ash heap to the BOTTOM of your
   *  library" (Mora). The card has already left the ash heap by its own
   *  `CardLeftZone`; this puts it back into the deck. */
  | { type: "CardToLibraryBottom"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "Look at and reorder the top N cards of your library" (Eulogio) —
   *  one card moved to a position WITHIN the library. Carries no name:
   *  the cards never leave the library and nothing is revealed to the
   *  table, so a log entry naming them would leak. */
  | { type: "LibraryCardMoved"; seat: SeatId; cardId: CardInstanceId; position: number }
  /** A card moved out of play onto a card in play (Black Market Cache,
   *  Shilmulo Tarot, Fleshforge Chamber). docs/library-search-design.md §5 */
  | {
      type: "CardStored";
      seat: SeatId;
      holder: CardInstanceId;
      cardId: CardInstanceId;
      name: string;
      /** `ashHeap` is the seat named by `from Seat` — a card taken from a
       *  PREY's ash heap leaves THEIR heap and lands on YOUR card
       *  (The Erciyes Fragments). */
      from: "library" | "hand" | "ashHeap";
      /** Whose pile the card came out of, when that is not `seat`. */
      fromSeat?: SeatId;
      faceUp: boolean;
    }
  /** "…you can draw one of those cards instead" — a stored card taken
   *  into hand in place of a library draw. */
  | { type: "StoredCardDrawn"; seat: SeatId; holder: CardInstanceId; cardId: CardInstanceId }
  /** `burned`: "burn … cards in your hand" (The Death of My Conscience). */
  | { type: "CardDiscarded"; seat: SeatId; cardId: CardInstanceId; burned?: true }
  | { type: "BleedAmountModified"; actionId: ActionId; delta: number; source: string; limited: boolean }
  | { type: "StealthModified"; actionId: ActionId; delta: number; source: string }
  | { type: "InterceptModified"; actionId: ActionId; minion: MinionId; delta: number; source: string }
  /** One use of a hand tool, in the hand window of a card played by hand
   *  on an Any card table (docs/hand-play-design.md §2): the log line the
   *  table checks the effect by. It changes nothing itself: the tool's own
   *  event, emitted beside it, is what a reducer or a derived total reads.
   *  `card` is the card's NAME, public like the card itself; `target` is a
   *  seat, a minion or a card in play, as the tool names it.
   *
   *  The move, look and show tools (§9.4 gap 4, 0.12.36) never name the
   *  card they move: `target` is the SEAT whose pile it is, `from` and
   *  `to` are the zones, and `name` is set only when the card was public
   *  where it came from (an ash heap). The move's own event, which
   *  declares its sight in `EVENT_SIGHT`, is what names the card to the
   *  seats that saw it, so this line stays public and leaks nothing.
   *  `pile` is the seat whose uncontrolled region the blood tool reached.
   *  `random`: the card was picked by the seeded RNG. */
  | {
      type: "HandToolUsed";
      seat: SeatId;
      card: string;
      tool: HandTool;
      target?: string;
      delta?: number;
      from?: HandZone;
      to?: HandZone;
      name?: string;
      pile?: SeatId;
      random?: true;
      /** The strength tool's span (step 4). */
      scope?: "round" | "combat";
      /** An additional strike "(limited)" (p. 32; step 4). */
      limited?: true;
      /** The window a hand vampire's `use` was taken in (step 5). */
      latch?: string;
      /** §13.2: the Methuselah the card's clause names, when `seat`
       *  applies it for them in their own unlock phase. */
      onBehalfOf?: SeatId;
      /** §14.13: the blood tool used in a window that opened after combat
       *  ended, for "the opposing minion burns 1 blood or life after
       *  combat ends" (Oubliette). */
      afterCombat?: true;
    }
  /** Blind Spot (hand play §12.10.4): `minion` can't block or play
   *  reaction cards while `acting` acts, for the rest of this turn. `name`
   *  is the card that set it, played face up. */
  | { type: "MinionBarredThisTurn"; acting: MinionId; minion: MinionId; card: CardInstanceId; name: string }
  /** A counter put on or burned from a Methuselah (hand play §13.2):
   *  `name` the counter, `card` the card that gives it, `by` the seat that
   *  applied it. Public, like the card. */
  | { type: "SeatCounterChanged"; seat: SeatId; name: string; delta: number; card: string; by: SeatId }
  | { type: "TargetChanged"; actionId: ActionId; from: SeatId; to: SeatId }
  | { type: "BlocksDeclined"; actionId: ActionId; seat: SeatId }
  | { type: "BlockDeclared"; actionId: ActionId; seat: SeatId; blocker: MinionId }
  | { type: "BlockSucceeded"; actionId: ActionId; blocker: MinionId }
  | { type: "BlockFailed"; actionId: ActionId; blocker: MinionId }
  /** The blocker WITHDREW rather than failed: a deliberate choice, and
   *  unlike a failure it neither locks them nor spends their chance to
   *  attempt again (Dawn Operation; p. 25 — only declining is final). */
  | { type: "BlockAttemptCancelled"; actionId: ActionId; blocker: MinionId }
  | { type: "MinionLocked"; minion: MinionId }
  | { type: "MinionUnlocked"; minion: MinionId }
  | { type: "MinionWoke"; minion: MinionId }
  /** `city` is the CITY THE TITLE IS TO ("Prince of Chicago"), and it is
   *  what makes the title contestable: `titleContestKey` keys prince,
   *  baron and archbishop on the city alone, so a granted title without
   *  one answers null and contests with nothing (p. 39, p. 41). */
  | {
      type: "TitleGranted";
      minion: MinionId;
      title: VampireTitle;
      city?: string;
      /** The title comes back with a card whose contest ended (p. 17) —
       *  not a new title, so "if Sela BECOMES an archbishop" does not fire
       *  a second time for one Crusade. docs/brujah-antitribu-design.md §8 */
      restored?: true;
      /** The title card on the vampire that stands for this title. Any other
       *  one there stands for a title that is now lost, and burns (p. 39,
       *  p. 43). Absent for a title that comes with no card (Zane, a merge).
       *  docs/laibon-design.md §7 item 1 */
      card?: CardInstanceId;
    }
  /** A title is gone, contested or not: the card that carried it left play
   *  (docs/granted-rush-design.md §7), which is then `card`, or an effect
   *  took it, and then "the card is burned" (p. 43, "Title"). */
  | { type: "TitleLost"; minion: MinionId; card?: CardInstanceId }
  /** An attached card moved from one minion to another (Regent's
   *  diablerie clause); `controller` is who controls it afterwards. A title
   *  card that moves by itself (Guruhi Kholo) says where it was and why it
   *  moved: an "older" vampire, or a bearer who can't have it now ("unfit"). */
  | { type: "PermanentMoved"; cardId: CardInstanceId; to: MinionId; controller: SeatId; from?: MinionId; because?: TitleMoveReason }
  /** An attached card lifted off a bearer that is about to be burned, held
   *  in `seat`'s play area until its card's question is answered — "their
   *  controller can put Charnas on another minion". The answer is a
   *  `PermanentMoved` or a `PermanentBurned`. `from`: the bearer, for a card
   *  whose move names them (`PermanentInPlay.cameOff`).
   *  docs/first-blood-tremere-design.md §1 */
  | { type: "PermanentSetAside"; cardId: CardInstanceId; seat: SeatId; from?: MinionId }
  /** "Use a master phase action to mark a Red List minion for the current
   *  turn" (p. 41). Reduced onto the turn frame's `redListMarked`. */
  | { type: "RedListMarked"; seat: SeatId; minion: MinionId }
  /** "The chosen minion becomes Red List" (Red List). */
  | { type: "RedListGained"; minion: MinionId }
  /** A trophy ALREADY IN PLAY, not yet awarded, moved to a vampire (p. 9,
   *  p. 41). It takes the effects it had none of while unawarded, is
   *  controlled by the vampire's controller and "cannot be awarded again".
   *  A trophy found in a library, ash heap or hand enters play awarded,
   *  through `PermanentEnteredPlay`. docs/hand-play-design.md §9.7 */
  | { type: "TrophyAwarded"; cardId: CardInstanceId; to: MinionId; controller: SeatId; statics: PermanentStatics; tags: string[]; costSource?: PermanentCostSource }
  /** "…becomes Sabbat" (Trophy: Chosen). A minion's sect is otherwise a
   *  printed fact; this is the one event that changes it. */
  | { type: "MinionSectChanged"; minion: MinionId; sect: Sect }
  | { type: "HuntingGroundUsed"; minion: MinionId }
  | { type: "CorruptionChanged"; minion: MinionId; seat: SeatId; delta: number }
  /** A named counter on a minion changed (hostage, nightmare). */
  | { type: "MinionCountersChanged"; minion: MinionId; kind: string; delta: number }
  | { type: "BloodBurned"; minion: MinionId; amount: number }
  | { type: "BloodGained"; minion: MinionId; amount: number }
  /** `bleedBy` is set on the ONE burn a successful bleed causes (p. 21):
   *  the acting minion's controller. Every other burn (costs, taxes,
   *  referendum terms) leaves it unset. Read by the end-of-game stats
   *  (docs/meialua-ideas-design.md §9.1). */
  | { type: "PoolBurned"; seat: SeatId; amount: number; bleedBy?: SeatId }
  | { type: "PoolGained"; seat: SeatId; amount: number }
  /** A seat answered a secret choice. It carries NO answer: the log says
   *  that a hand was held out, never what was in it. docs/malkavian-design.md §15.2 */
  | { type: "SecretPicked"; seat: SeatId; cardId: CardInstanceId }
  /** Every seat has answered: the answers are shown together. */
  | { type: "SecretRevealed"; cardId: CardInstanceId; key: string; picks: Record<SeatId, string> }
  /** "You switch places with that Methuselah" (Dramatic Upheaval): the two
   *  entries in `seats` change places, and nothing else moves. Prey,
   *  predator and the next turn are all derived from that order. §15.5 */
  | { type: "SeatsSwitched"; a: SeatId; b: SeatId }
  | { type: "EdgeTaken"; seat: SeatId }
  | { type: "ActionResolved"; actionId: ActionId; success: boolean }
  /** The action was canceled before it resolved (The Kiss of Ra), so there's
   *  no `ActionResolved` for it. docs/anarchs-design.md §8.7 */
  | { type: "ActionCanceled"; actionId: ActionId; acting: MinionId }
  /** "Continue the action as if unblocked" (Go-getter superior). A
   *  DISTINCT event rather than a second `ActionResolved` for the same
   *  actionId: the log is the record, one resolution really did happen and
   *  fail, and every fold that counts resolutions would double-count.
   *  docs/ledger-closeout.md §11 */
  | { type: "ActionContinued"; actionId: ActionId; acting: MinionId }
  /** "Minions get -1 intercept" (Unthinkable Humiliation superior) — an
   *  action-wide intercept change, as opposed to InterceptModified, which
   *  names one minion. Read by currentIntercept for every minion. */
  | {
      type: "ActionInterceptModified";
      actionId: ActionId;
      delta: number;
      source: string;
      /** "ALLIES get -1 intercept" (Obedient Flesh) — limits the change to
       *  one kind of minion. Absent = every minion. */
      appliesTo?: MinionKind;
      /** "Minions WITHOUT Necromancy or Obtenebration get -1 intercept"
       *  (Acheron Vortex) — a minion holding any of these is unaffected. */
      exemptDisciplines?: string[];
      /** "Allies AND YOUNGER VAMPIRES get −1 intercept" (Perfect Paragon
       *  superior) — two clauses, and the English "and" is a UNION of two
       *  sets, not an intersection: a minion qualifies by being one of
       *  `kinds` OR by being younger than `youngerThan`.
       *  docs/opposing-statics-design.md §1 */
      filter?: { kinds?: MinionKind[]; youngerThan?: MinionId; sects?: Sect[] };
    }
  /** "Minions must burn 1 blood to attempt to block this action" (Seeds of
   *  Terror, Where the Veil Thins, Unthinkable Humiliation). */
  | { type: "BlockCostImposed"; actionId: ActionId; amount: number; source: string }
  | { type: "CombatBegan"; acting: MinionId; opposing: MinionId }
  | { type: "RangeSet"; range: Range }
  | { type: "StrikeChosen"; minion: MinionId; strike: string }
  | { type: "StrengthSet"; minion: MinionId; value: number }
  | { type: "DamagePrevented"; minion: MinionId; amount: number }
  | { type: "PressUsed"; seat: SeatId; toContinue: boolean }
  | { type: "PressGranted"; minion: MinionId }
  | { type: "DamageInflicted"; minion: MinionId; amount: number; source: MinionId | null; aggravated?: boolean }
  | { type: "DamageMended"; minion: MinionId; amount: number }
  /** "…that vampire gets -N capacity" (Violet Tremain), for good. */
  | { type: "CapacityReduced"; minion: MinionId; amount: number }
  /** Damage from a source the minion is immune to, inflicted
   *  unsuccessfully (p. 32): a log line, as nothing happens to it. */
  | { type: "DamageImmune"; minion: MinionId; amount: number; source: MinionId | null }
  | { type: "WentToTorpor"; minion: MinionId }
  | { type: "CombatEnded"; rounds: number }
  /** A combat that NEVER HAPPENED — the block succeeded and a card
   *  replaced its second consequence (Clan Loyalty, Ghoul Escort, Blood
   *  Brother Ambush). Distinct from `CombatEnded` on purpose: End of
   *  Round does not run and no "after combat" rider fires, because there
   *  was no combat. docs/no-combat-design.md §1 */
  | { type: "CombatCancelled"; acting: MinionId; opposing: MinionId }
  | { type: "Ousted"; seat: SeatId }
  /** `half`: ½ VP under tournament scoring — a withdrawal, or a seat
   *  still in when time runs out or a draw is agreed (VEKN 3.7.2).
   *  docs/meialua-ideas-design.md §9.4.3 */
  | { type: "VictoryPointGained"; seat: SeatId; half?: true }
  /** "Lose 1 victory point" (Gambit Accepted) — the first card that spends
   *  one. docs/victory-points-design.md §3 */
  | { type: "VictoryPointLost"; seat: SeatId }
  /** A seat's pool debt is now `debt` (Temptation of Greater Power's credit,
   *  and each payment toward it). docs/auctions-design.md §4 */
  | { type: "PoolDebtChanged"; seat: SeatId; debt: number }
  /** "This is the amount of pool the next predator will earn for ousting his
   *  or her prey" (Political Flux). `null`: a predator has earned it.
   *  docs/laibon-design.md §5 question 11 */
  | { type: "NextOustPoolSet"; amount: number | null }
  /** "The next referendum called by any vampire thereafter passes
   *  automatically" (Charming Lobby): armed, or used up by that referendum.
   *  docs/laibon-design.md §2, K8 */
  | { type: "NextReferendumAutoPassSet"; on: boolean }
  /** A Methuselah sets a card of their hand aside, face down, and takes it
   *  back into the hand unplayed (Charming Lobby). Neither says which card:
   *  it "need not to be shown" [ANK 20220704]. */
  | { type: "CardSetAside"; seat: SeatId }
  | { type: "SetAsideReturned"; seat: SeatId }
  /** A successful action would call a referendum chosen as it was announced,
   *  and can't: the card can't be paid for or isn't allowed any more.
   *  docs/laibon-design.md §5 question 20
   *
   *  `notReady`: there was a referendum to call, but this acting minion wasn't
   *  ready after Yawp Court's combat, so the action ended without one
   *  [LSJ 20060902]. docs/engine-bugs-stage-1-design.md §2 */
  | { type: "ReferendumNotCalled"; actionId: ActionId; seat: SeatId; notReady?: MinionId }
  | { type: "GameEnded"; winner: SeatId | null }
  /** A Methuselah announced their intent to withdraw (p. 38). */
  | { type: "WithdrawalAnnounced"; seat: SeatId }
  /** …and it did not hold: they lost blood or pool, or a minion of theirs
   *  entered combat. `why` is for the log, which is read in English. */
  | { type: "WithdrawalFailed"; seat: SeatId; why: string }
  /** …or it did. Worth 1 victory point, and the predator gets NOTHING —
   *  neither a victory point nor pool, unlike an oust (p. 38). Their cards
   *  leave the game, as for an oust: the owner's house rule, 2026-12-31,
   *  because p. 38 doesn't say. docs/engine-bugs-stage-1-design.md §4 */
  | { type: "Withdrew"; seat: SeatId; half?: true }
  /** Time was called on a tournament table (VEKN 3.1.1): the game ends at
   *  the end of the current minion action, or of this phase outside the
   *  minion phase. The table command `table:timeUp`; the reducer records
   *  where, in `GameState.timeCalled`. docs/meialua-ideas-design.md §9.4.3 */
  | { type: "TimeCalled"; turnNumber: number; phase: TurnPhase }
  /** Every seat still in agreed to a draw (VEKN 3.6): `table:draw`. */
  | { type: "DrawAgreed" }
  /** Every seat still in but `winner` conceded to it (VEKN 3.5):
   *  `table:concede:<winner>`. `conceded` is in prey order from `winner`,
   *  the "sequence" they are recorded as ousted in. */
  | { type: "ConcessionAgreed"; winner: SeatId; conceded: SeatId[] }
  /** The host turned "Play cards by hand" on or off for the whole table:
   *  `table:handPlay:on` or `:off`. The reducer keeps it in
   *  `GameState.handPlayBuilt`. docs/hand-play-built-cards-design.md §7 */
  | { type: "HandPlaySwitched"; on: boolean }
  /**
   * One seat was SHOWN cards it does not own (Revelations' "look at your
   * prey's hand"). An event rather than a direct write, so the knowledge
   * replays with the command log like everything else — a loaded save
   * remembers exactly what the original game's player remembered.
   *
   * The log records that the look HAPPENED and which cards were seen; it
   * is not itself hidden information, because the only client that can
   * read a name out of it is the one that was shown the card.
   */
  | { type: "CardsRevealed"; to: SeatId; cards: CardInstanceId[] }
  // Influence phase (p. 35–36) and torpor transitions.
  | { type: "PermanentEnteredPlay"; seat: SeatId; cardId: CardInstanceId; name: string; attachedTo: MinionId | null; statics: PermanentStatics; tags: string[]; life?: number; counters?: number; aura?: PermanentAura; auras?: PermanentAura[]; costSource?: PermanentCostSource; counterSink?: PermanentCounterSink; controller?: SeatId; owner?: SeatId; preventsUnlock?: MinionId; unblockable?: { minion: MinionId; exceptBleed?: boolean }; againstSeat?: SeatId; linkedMinion?: MinionId; chosenMinion?: MinionId; chosenMinions?: MinionId[]; chosenSeats?: SeatId[]; favor?: { to: MinionId; by: MinionId } }
  | { type: "CountersChanged"; cardId: CardInstanceId; delta: number }
  /** A named counter on a card in play changed (vandal). */
  | { type: "PermanentCountersChanged"; cardId: CardInstanceId; kind: string; delta: number }
  /** `removed`: the card leaves play WITHOUT reaching the ash heap —
   *  "removed from the game … cannot be retrieved or affected in any way"
   *  (p. 16). Used for the self-attached card of a minion that is removed
   *  rather than burned; its equipment is still burned, which is what
   *  p. 16's own sentence says. docs/token-vampire-design.md §5 */
  | { type: "PermanentBurned"; cardId: CardInstanceId; name: string; removed?: boolean }
  /** A unique card goes face down and out of play, its control contested
   *  (p. 17). `minion` distinguishes a crypt card or unique ally, which
   *  leaves the ready region, from a card in play. */
  | {
      type: "ContestBegan";
      seat: SeatId;
      cardId: CardInstanceId;
      name: string;
      minion?: MinionId;
      bearer?: MinionId;
      /** The title the card was granting, and its city, carried so the event
       *  alone can rebuild the state on replay. */
      title?: VampireTitle;
      city?: string;
      /** The location that this card contests, for a card that was never in
       *  play (Political Seizure). */
      contests?: { id: CardInstanceId; name: string };
    }
  /** A card that contested another as if it were the same card (Political
   *  Seizure) leaves the contest without being yielded: the location is
   *  taken instead, or no copy of it is left. `CardBurned` files it. */
  | { type: "ContestLapsed"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "If the last copy of that location would be yielded, instead … take
   *  control of the other card, face up" (Political Seizure): `from` would
   *  have yielded it. docs/lasombra-design.md §8.11 */
  | { type: "ContestSeized"; seat: SeatId; from: SeatId; cardId: CardInstanceId; name: string }
  /** "The cost to contest a card is 1 pool, which you pay during each of
   *  your unlock phases" — the pool itself moves via PoolBurned. */
  | { type: "ContestPaid"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "A yielded card is burned. Any cards or counters stacked on the
   *  yielded card are also burned." */
  | { type: "ContestYielded"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "If all other cards contesting your unique card are yielded, then the
   *  card is unlocked and turned face up during your next unlock phase." */
  | { type: "ContestWon"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** A vampire's unique title claim is contested (p. 18): they are
   *  "treated as if they have no title" until it resolves. */
  | { type: "TitleContested"; minion: MinionId; title: VampireTitle; city?: string }
  /** "The vampire yielding the title will now have no title and loses the
   *  benefits of the title for the remainder of the game." */
  | { type: "TitleYielded"; minion: MinionId; title: VampireTitle }
  /** A card in play shuffled back into a library (Aranthebes) — it leaves
   *  play and returns to its owner's library, which is then shuffled. */
  | { type: "PermanentShuffledIntoLibrary"; cardId: CardInstanceId; name: string; seat: SeatId }
  | { type: "PermanentLocked"; cardId: CardInstanceId }
  | { type: "PermanentUnlocked"; cardId: CardInstanceId }
  | { type: "PoolMovedToUncontrolled"; seat: SeatId; minion: MinionId }
  | { type: "CounterMovedToPool"; seat: SeatId; minion: MinionId }
  | { type: "CryptCardDrawn"; seat: SeatId; minion: MinionId }
  /** "Search your crypt for a vampire. Show it to all players and place it
   *  face down in your uncontrolled region" (Recruitment, Soul Scan) — a
   *  NAMED card out of the crypt, not its top. `name` is public: the card
   *  says to show it. docs/tremere-antitribu-design.md §10.3 */
  | { type: "CryptCardSearched"; seat: SeatId; minion: MinionId; name: string }
  /** "If you search your library or crypt, you must shuffle it
   *  afterwards" (p. 14) — through the seeded RNG, like `LibraryShuffled`. */
  | { type: "CryptShuffled"; seat: SeatId }
  /** "…otherwise, move it to the BOTTOM of your crypt" (Family
   *  Gathering) — the crypt twin of `CardBuried`. The crypt is drawn from
   *  the FRONT (`shift`), so the bottom is `push`.
   *  docs/crypt-and-uncontrolled-design.md §1 */
  | { type: "CryptCardBuried"; seat: SeatId; minion: MinionId }
  /** "…remove a crypt card in your uncontrolled region from the game"
   *  (Wider View) — removal, not burning (p. 16), and the uncontrolled
   *  region's counterpart to `MinionRemovedFromGame`, which only knows
   *  about minions in PLAY. */
  | { type: "UncontrolledRemovedFromGame"; seat: SeatId; minion: MinionId }
  /** "Move an uncontrolled minion from your prey's uncontrolled region to
   *  the bottom of his or her crypt" (Memory's Fading Glimpse). The card
   *  leaves with its counters, which the card moved first; a crypt card
   *  is never put in the library [LSJ 20041201]. docs/malkavian-design.md §11 */
  | { type: "UncontrolledBuried"; seat: SeatId; minion: MinionId }
  | { type: "VampireEnteredPlay"; seat: SeatId; minion: MinionId; blood: number }
  /** The base and the advanced version of one vampire became one (p. 37):
   *  `cardId` left `seat`'s uncontrolled region for `minion`, which was in
   *  play. Not entering play [LSJ 20030519-2]. `capacity` is the advanced
   *  card's printed one, for a replay of the log; `newTitle` says that the
   *  [MERGED] line brings a title, so an older one is lost (p. 39).
   *  docs/anarchs-design.md §8.8 */
  | {
      type: "VampireMerged";
      seat: SeatId;
      minion: MinionId;
      cardId: CardInstanceId;
      base: string;
      advanced: string;
      capacity: number;
      newTitle?: true;
    }
  | { type: "LeftTorpor"; minion: MinionId }
  /** A vampire is going to torpor and a Minor Boon could still stop it
   *  (`MinionState.torporPending`). docs/boons-design.md §4 */
  | {
      type: "TorporPending";
      minion: MinionId;
      other: MinionId | null;
      otherSeat?: SeatId | null;
      by?: MinionId | null;
      rushBy?: MinionId | null;
    }
  /** "…to prevent that vampire from going to torpor" (Minor Boon). */
  | { type: "TorporPrevented"; minion: MinionId }
  /** A vampire would be burned, and its controller could still play a card
   *  that replaces it (`MinionState.burnPending`). */
  | ({ type: "BurnPending"; minion: MinionId } & BurnPending)
  /** "Instead, this vampire goes to torpor" (Reform Body). */
  | { type: "BurnReplaced"; minion: MinionId }
  // Action cards (phase 3).
  | { type: "CardBurned"; cardId: CardInstanceId; name: string; seat?: SeatId }
  /** A card moved into an ash heap (p. 16). Emitted alongside the event
   *  that caused it rather than folded into one, so the log still says
   *  WHY the card left where it was. docs/ash-heap-design.md §3 */
  | { type: "CardToAshHeap"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "Remove a card in an ash heap from the game" — it leaves the state
   *  entirely, because p. 16 says such a card cannot be retrieved or
   *  affected in any way. docs/ash-heap-design.md §4 */
  | { type: "CardRemovedFromGame"; seat: SeatId; cardId: CardInstanceId; name: string }
  /** A card goes straight from an ash heap back to its owner's library
   *  (Waste Management Operation). docs/ash-heap-resource-design.md §3 */
  | {
      type: "AshHeapCardToLibrary";
      seat: SeatId;
      cardId: CardInstanceId;
      name: string;
      to: "top" | "bottom";
    }
  /** A card stored on a card in play goes back to its owner's library
   *  (Maabara). The library is face down even
   *  to its owner (p. 14), so WHERE it lands is the whole effect.
   *  docs/ash-heap-resource-design.md §3 */
  | {
      type: "StoredCardToLibrary";
      seat: SeatId;
      holder: CardInstanceId;
      cardId: CardInstanceId;
      name: string;
      to: "top" | "bottom";
    }
  /** A card leaves one of a Methuselah's out-of-play zones for somewhere
   *  the ordinary draw/discard events do not cover: back into play as a
   *  minion (Split the Veil), or onto a minion as a searched-out master
   *  (Waters of Duat, Childe of the Revolution). One event for all three
   *  zones, because a search reads all three at once and two near-identical
   *  events is how vocabulary drifts.
   *  docs/wraith-zombie-design.md §5, docs/token-vampire-design.md §6 */
  | {
      type: "CardLeftZone";
      seat: SeatId;
      cardId: CardInstanceId;
      name: string;
      zone: "library" | "hand" | "ashHeap";
    }
  /** A card retrieved from an ash heap back into its owner's hand
   *  (Garibaldi-Meucci Museum). docs/ash-heap-design.md §6 */
  | { type: "CardTakenFromAshHeap"; seat: SeatId; cardId: CardInstanceId }
  /** "Search your library for a \<type\> card, REVEAL IT and move it to
   *  your hand" (Dominica, Sakhar). Distinct from a draw: the card is
   *  named, it is revealed to the table, and the library is shuffled
   *  afterwards (p. 14). docs/crypt-wave-2.md §3
   *
   *  `hidden`: a search that does NOT reveal what it found (Inconnu
   *  Tutelage, "search for any card … and put it in his or her hand"). The
   *  wire masks the name for everybody else (docs/stand-in-ids-design.md
   *  §3.4). Optional, the `idSeq` precedent. */
  | {
      type: "CardSearchedToHand";
      seat: SeatId;
      cardId: CardInstanceId;
      name: string;
      hidden?: true;
    }
  /** A card set aside for an action goes back to its OWNER's hand rather
   *  than to the ash heap (Telepathic Vote Counting cancelling a
   *  referendum). docs/abstain-gate-design.md */
  | { type: "CardReturnedToHand"; cardId: CardInstanceId; name: string; seat: SeatId }
  /** "Force a vampire to abstain (this cancels their votes and ballots)". */
  | {
      type: "VampireAbstained";
      actionId: ActionId;
      minion: MinionId;
      votesCancelled: number;
      /** Ballots taken back, with where the prisci block goes now. Both
       *  absent when there were none. */
      ballotsCancelled?: number;
      block?: BlockSide;
    }
  /** A card turned this vampire's votes (Distant Friend, Kindred Coercion
   *  superior); `votesChanged` is how many already cast changed side. */
  | {
      type: "VotesChanged";
      actionId: ActionId;
      minion: MinionId;
      inFavor: boolean;
      votesChanged: number;
      /** Ballots that changed side, with where the prisci block goes now.
       *  Both absent when there were none. */
      ballotsChanged?: number;
      block?: BlockSide;
    }
  /** The referendum stopped without resolving — no result, no effects, and
   *  the calling card is NOT burned. Distinct from failing. */
  | { type: "ReferendumCancelled"; actionId: ActionId; cardName: string }
  /** "Cannot play reaction cards, block or cast votes or ballots this
   *  turn" (Expulsion). */
  | { type: "MinionExpelled"; minion: MinionId }
  /** "This vampire can perform this action again this turn, with the cost
   *  increased by 1 blood (cumulative)" (Nocturn superior): the named card's
   *  once-a-turn bar (p. 20) lifts, and its price rises by `blood`. */
  | { type: "ActionRepeatGranted"; minion: MinionId; cardName: string; blood: number }
  /** "The acting vampire gets +X votes" (Political Struggle), for good. */
  | { type: "VotesGained"; minion: MinionId; amount: number; source: string }
  | { type: "UncontrolledBloodAdded"; seat: SeatId; minion: MinionId; amount: number }
  /** Blood burned from a card in `seat`'s uncontrolled region, to the bank
   *  (Cairo Int'l Airport). docs/brujah-camarilla-design.md §11 */
  | { type: "UncontrolledBloodBurned"; seat: SeatId; minion: MinionId; amount: number }
  /** "Choose a vampire in your uncontrolled region" — the card in play now
   *  names that vampire, and the choice is recorded rather than re-derived
   *  (docs/uncontrolled-graduation-design.md §2). */
  | { type: "UncontrolledChosen"; cardId: CardInstanceId; minion: MinionId }
  /** "Transfer equipment between any two ready Sabbat vampires you control"
   *  (Communal Haven: Cathedral) — the card in play MOVES, keeping its
   *  counters and lock state: it is the same card on a different minion.
   *  docs/blood-and-gear-design.md §3 */
  | { type: "EquipmentMoved"; cardId: CardInstanceId; from: MinionId; to: MinionId }
  /** "…turn this weapon face down (out of play) until the end of the action"
   *  (Kerrie), and its return, on the minion that has it
   *  (`MinionState.turnedDown`). A minion that is no longer in play by then
   *  isn't named: an uncontrolled one is face down (p. 14).
   *  docs/laibon-design.md §2, K5
   *
   *  `contest`: a title card, for as long as its title is contested instead
   *  (Guruhi Kholo) [LSJ 20070808-2]. docs/laibon-design.md §2, K7 */
  | { type: "CardTurnedDown"; cardId: CardInstanceId; name: string; minion: MinionId; contest?: true }
  | { type: "CardTurnedUp"; cardId: CardInstanceId; name: string; minion: MinionId | null }
  /** "…and this vampire may GAIN ONE LEVEL of a Discipline the victim had"
   *  (Cloak of Blood) — a permanent rise on the vampire itself, since the
   *  card that granted it is burned at action resolution. Absent → basic,
   *  basic → superior. docs/torpor-prey-design.md §3 */
  | { type: "DisciplineGained"; minion: MinionId; discipline: string }
  // Allies and retainers (phase 3, allies gate).
  /** `disciplines`: "plays cards requiring \<X\> as a vampire" (p. 11) —
   *  optional, so every existing fixture and saved log is untouched.
   *  docs/vozhd-allies-design.md §3 */
  | { type: "AllyEnteredPlay"; seat: SeatId; owner?: SeatId; minion: MinionId; cardId: CardInstanceId; name: string; life: number; strength: number; bleed: number; recruited: boolean; cost?: number; disciplines?: Record<string, DisciplineLevel> }
  /** "Put this card in play. It becomes a 1-capacity vampire" (Waters of
   *  Duat, Childe of the Revolution) — a LIBRARY card that becomes a
   *  vampire minion, which is the ally machinery with `kind: "vampire"`.
   *  It enters with 0 blood, so p. 21's mandatory hunt produces the
   *  printed "must hunt this turn" with no code.
   *  docs/token-vampire-design.md §§2–3 */
  | {
      type: "VampireTokenEnteredPlay";
      seat: SeatId;
      minion: MinionId;
      cardId: CardInstanceId;
      name: string;
      capacity: number;
      clan: string | null;
      sect: Sect | null;
      /** "…with basic Chimerstry" (Tumnimos). docs/new-vampires-design.md §2 */
      disciplines?: Record<string, "basic" | "superior">;
      /** "…and cannot perform actions this turn" (Creation Rites). §3 */
      cannotActThisTurn?: boolean;
      /** Who owns the card, where that is not `seat` (p. 16): an
       *  unawarded Trophy: Progeny moved to a rival's vampire changes
       *  control, never ownership. docs/hand-play-design.md §9.7 */
      owner?: SeatId;
      /** Trophy: Progeny: the card leaves the seat permanents it sat in,
       *  unawarded, to become this vampire. */
      fromPermanent?: true;
    }
  | { type: "MinionBurned"; minion: MinionId }
  /** A minion card moved from `heapSeat`'s ash heap into `seat`'s
   *  uncontrolled or ready region (Possession, Daemonic Possession,
   *  Blessed Resilience; hand play §12.10.4 build 2). Its owner stays. */
  | {
      type: "MinionMovedFromAshHeap";
      seat: SeatId;
      heapSeat: SeatId;
      cardId: CardInstanceId;
      name: string;
      region: "uncontrolled" | "ready";
      blood: number;
      locked: boolean;
    }
  /** "Remove a vampire from the game" (Golconda: Inner Peace) — p. 16
   *  names this as a distinct fate from burning, and a card keyed on
   *  "burned" must not fire for it.
   *  docs/cross-table-masters-design.md §3 */
  | { type: "MinionRemovedFromGame"; minion: MinionId }
  | { type: "RetainerLifeBurned"; cardId: CardInstanceId; amount: number }
  | { type: "RetainerLifeGained"; cardId: CardInstanceId; amount: number }
  // Politics (docs/politics-design.md).
  | { type: "ReferendumCalled"; actionId: ActionId; seat: SeatId; cardName: string }
  | { type: "TermsChosen"; actionId: ActionId; terms: Record<string, string> }
  | {
      type: "VoteCast";
      actionId: ActionId;
      seat: SeatId;
      source: string;
      count: number;
      inFavor: boolean;
      minion?: MinionId;
      /** `count` is BALLOTS in the prisci sub-referendum (p. 40), not votes;
       *  `block` is where the prisci block goes once they're cast. */
      ballot?: true;
      block?: BlockSide;
      /** Cast, but the tally ignores them (Overseer). */
      ignored?: true;
    }
  | { type: "EdgeBurned"; seat: SeatId }
  | {
      type: "ReferendumResolved";
      actionId: ActionId;
      passed: boolean;
      votesFor: number;
      votesAgainst: number;
      /** Votes each vampire cast, for `GameState.lastReferendum`. */
      votesByMinion?: Record<MinionId, number>;
    }
  | { type: "MovedToUncontrolled"; seat: SeatId; minion: MinionId }
  /** "Control can change through game effects" (p. 16) — a minion or a
   *  card in play passes to another Methuselah. Ownership is untouched. */
  | {
      type: "ControlChanged";
      target: "minion" | "permanent";
      id: string;
      from: SeatId;
      to: SeatId;
    }
  // Diablerie, rescue, and the blood hunt (docs/diablerie-design.md).
  | { type: "DiablerieCommitted"; diablerist: MinionId; victim: MinionId }
  | { type: "BloodHuntCalled"; diablerist: MinionId };

// ---------------------------------------------------------------------------
// The impulse cycle — the universal sequencing rule (§2.1, rulebook p. 8)
// ---------------------------------------------------------------------------

export interface ImpulseCycle {
  /** Seats in sequencing order: acting first, defender(s), then clockwise. */
  order: SeatId[];
  /** Whose impulse it is (index into order). */
  cursor: number;
  /** Consecutive passes; reaching order.length means quiescence. */
  passes: number;
}

/**
 * Resolve declared referendum terms to signed per-seat pool deltas, using
 * the map the CARD declared: **positive means that seat GAINS pool.**
 *
 * Lives here rather than in either caller because it has two, and they
 * are asking the same question about different things:
 *
 *  - `viewFor` resolves the terms the caller HAS chosen, so a voter can
 *    price the referendum in front of it;
 *  - the terms decision resolves each CANDIDATE option's params, so the
 *    caller can aim it.
 *
 * One question asked in two places will drift, and the drift here would
 * be a sign error — which is the one mistake this whole mechanism exists
 * to prevent. A generic parse over the keys was built first and cut,
 * because `alloc` names the losers on Kine Resources Contested and the
 * GAINERS on Parity Shift (docs/ai-referendum-view-design.md §5.1).
 */
export function resolvePerSeat(
  terms: Record<string, string>,
  map: {
    losers?: { key: string; each?: number };
    alsoLose?: { key: string; each?: number };
    gainers?: { key: string; each?: number };
  },
): Record<SeatId, number> {
  const out: Record<SeatId, number> = {};
  /** The seats one key names, each with the amount that key carries. */
  const named = (key: string): Array<[SeatId, number]> => {
    const value = terms[key];
    if (!value) return [];
    // "Bob=2,Carol=1" is the only key that carries its own amounts.
    if (value.includes("=")) {
      return value
        .split(",")
        .map((pair) => pair.split("="))
        .filter(([seat, n]) => seat && Number.isFinite(Number(n)))
        .map(([seat, n]) => [seat as SeatId, Number(n)]);
    }
    return value
      .split(",")
      .filter(Boolean)
      .map((seat) => [seat as SeatId, 1]);
  };
  const apply = (side: { key: string; each?: number } | undefined, sign: 1 | -1): void => {
    if (!side) return;
    for (const [seat, amount] of named(side.key)) {
      out[seat] = (out[seat] ?? 0) + sign * amount * (side.each ?? 1);
    }
  };
  apply(map.losers, -1);
  apply(map.alsoLose, -1);
  apply(map.gainers, 1);
  return out;
}

export function newCycle(order: SeatId[]): ImpulseCycle {
  return { order: [...order], cursor: 0, passes: 0 };
}

export function cycleSeat(c: ImpulseCycle): SeatId {
  const seat = c.order[c.cursor];
  if (seat === undefined) throw new Error("impulse cycle has empty order");
  return seat;
}

export function cyclePass(c: ImpulseCycle): void {
  c.passes += 1;
  c.cursor = (c.cursor + 1) % c.order.length;
}

/** "If at any point any Methuselah uses a card or effect, the acting
 *  Methuselah again gets the impulse back" (p. 8). */
export function cycleRewind(c: ImpulseCycle): void {
  c.cursor = 0;
  c.passes = 0;
}

export function cycleQuiescent(c: ImpulseCycle): boolean {
  return c.passes >= c.order.length;
}

// ---------------------------------------------------------------------------
// Frames — the pushdown automaton (§2.2)
// ---------------------------------------------------------------------------

/**
 * "+2 hand size UNTIL THE END OF THE TURN" (Dreams of the Sphinx), "THIS
 * COMBAT, you get +1 hand size" (Rage of Apedemak) — a hand-size bonus
 * with a lifetime, held on the frame whose lifetime it shares and summed
 * by `handSizeOf` on every read.
 *
 * Nothing stores it on the seat and nothing clears it: a combat ends by a
 * strike, by a card, by a combatant leaving play or by the frame being
 * popped, and a flag that must be cleaned up at all of them is one that
 * will survive one of them (the Raptor rule, docs/retainer-wave-design.md
 * §1). The frame going away IS the expiry.
 *
 * `seat` rather than the frame's owner: Dreams prints no timing
 * restriction, so a Methuselah may lock it during somebody else's turn.
 * docs/temporary-hand-size-design.md §2
 */
export interface HandSizeGrant {
  seat: SeatId;
  amount: number;
  /** The granting card, carried only so the discard-down question reads
   *  as English — the question itself is answered by the engine (§4). */
  cardName: string;
  cardId: CardInstanceId;
  /** When the bonus lifts. Absent means with the frame that holds it —
   *  end of turn for a `TurnFrame` grant (Dreams of the Sphinx), end of
   *  combat for a `CombatFrame` one (Rage of Apedemak).
   *
   *  `"discardPhase"` lifts it EARLIER, as that seat's discard phase
   *  opens (Fotini Katsikaris, "until your next discard phase"). The
   *  difference is real and is the point of the card: a bonus that lasted
   *  through the discard phase would let its holder keep the extra card,
   *  where this one makes them shed it before discarding down.
   *  docs/crypt-wave-6.md §5 */
  until?: "discardPhase";
}

export interface TurnFrame {
  kind: "turn";
  seat: SeatId;
  phase: TurnPhase;
  turnNumber: number;
  /** "No vampires of that clan may block the acting vampire FOR THE
   *  REMAINDER OF THE TURN" (Clan Loyalty) — the only block bar that
   *  outlives its action, so it lives on the turn rather than on
   *  `ActionFrame.blockRestrictions`. docs/no-combat-design.md §2 */
  clanBlockBars?: Array<{ acting: MinionId; clan: string }>;
  /** "While the first chosen vampire is acting this turn, the other chosen
   *  minion cannot block or play reaction cards" (Blind Spot, hand play
   *  §12.10.4). Beside `clanBlockBars`, so it ends with the turn. Written
   *  only by the `MinionBarredThisTurn` reducer; read by `mayAttemptBlock`
   *  and `reactionsBarred`. `card` is the Blind Spot that set it. */
  minionBars?: Array<{ acting: MinionId; minion: MinionId; card: CardInstanceId }>;
  /** "For the remainder of this turn, you may look at all Methuselahs' hands"
   *  (Pulse of the Canaille): every hand is open to this seat, and to nobody
   *  else. Read by `openHandsFor`; the frame ends the look with the turn.
   *  docs/tzimisce-design.md §8.9 */
  handsOpenTo?: SeatId;
  /** Set as an action ends: the other seats that have passed in the window
   *  before the next one, `turn.betweenActions`. Gone once no seat has a card
   *  in play to use there. Optional so older saves load.
   *  docs/red-list-design.md §8 */
  betweenActions?: SeatId[];
  /** Unlock-phase bookkeeping: cards unlocked (automatic, once). */
  unlockDone: boolean;
  /** Edge pool-gain decision handled (only asked of the Edge holder). */
  edgeDone: boolean;
  /** Unlock-phase permanent abilities declined/finished (Vessel etc.). */
  unlockAbilitiesDone: boolean;
  /** Other seats that passed their "during any Methuselah's unlock phase"
   *  abilities (Homunculus) — asked after the turn's seat, clockwise. */
  unlockOthersDone: SeatId[];
  /** Counters on this turn's Methuselah whose mandatory unlock-phase question
   *  (Deploy the Hand's target counter) has been raised, by name. Optional so
   *  older saves load. docs/sabbat-clans-design.md §8 */
  seatCountersAsked?: string[];
  /** Cards whose mandatory upkeep for their bearer (Society of Leopold) this
   *  unlock phase has taken, by card. A card that moves to another vampire
   *  of the same Methuselah afterward owes nothing more this phase. Optional
   *  so older saves load. docs/red-list-design.md §8 */
  upkeepsTaken?: CardInstanceId[];
  /** Seats that have taken their one burn-option discard this unlock
   *  phase (p. 17: "limited to one such discard each unlock phase").
   *  Optional so older saves and fixtures load. docs/burn-option-design.md */
  burnOptionUsed?: SeatId[];
  /** Transfers remaining; granted at the start of the influence phase —
   *  1/2/3 on the game's first three turns, then 4 (p. 35). */
  transfersLeft: number;
  /** Master phase actions remaining (default 1, minus out-of-turn debt). */
  masterActionsLeft: number;
  /** Red List minions marked this turn (p. 41). Only the turn's Methuselah
   *  has a master phase, so every mark here is theirs. */
  redListMarked?: MinionId[];
  /** Vampires that performed the Red List action this turn (p. 41: "only
   *  once each turn"), spent at announcement. */
  redListActed?: MinionId[];
  /** Seats owed a replacement draw once THIS turn is over ("do not replace
   *  until after the current turn", Sonar). Drained at the turn's end beside
   *  the hand-size expiry. docs/conditional-reactions-design.md §3 */
  drawAfterTurn?: SeatId[];
  /** Which of `drawAfterTurn`'s draws were for a card an acting minion
   *  played (Learjet). docs/malkavian-design.md §7.2 */
  drawAfterTurnBy?: ReplaceBy[];
  /** Minions owed an unlock once THIS turn is over ("unlock this vampire at
   *  the end of the turn", Zephyr basic) — so they stay locked for the rest of
   *  the turn and cannot act or block again.
   *  docs/reading-the-outcome-design.md §4 */
  unlockAfterTurn?: MinionId[];
  /**
   * How many NON-MANDATORY minion actions have been announced this turn
   * ("Not usable if any non-mandatory actions have been performed this turn",
   * Uncontrolled Impulse).
   *
   * A hunt by a vampire with no blood is mandatory (p. 21), so it does not
   * count; every other action does. Counted at ANNOUNCEMENT, which is where
   * the blood is still the pre-hunt figure that makes it mandatory.
   * docs/avoiding-the-block-design.md §2
   */
  nonMandatoryActions?: number;
  /** Only one master phase action may be gained from trifles per master
   *  phase (p. 10). */
  trifleGained: boolean;
  /** Card names nobody may play for the rest of this turn ("That card
   *  cannot be played again this turn", Dark Influences). On the turn
   *  frame, so the next turn starts clean.
   *  docs/out-of-turn-cancels-design.md §4 */
  barredNames?: string[];
  /** Contests settled for this unlock phase (p. 17–18): wins collected,
   *  and every remaining contest paid for or yielded. Optional so old
   *  fixtures and saved logs are untouched. */
  contestsDone?: boolean;
  /** Which contests have already been answered this unlock phase — card
   *  instance ids and minion ids. The cost is paid "during EACH of your
   *  unlock phases", i.e. once per phase per contest, and the questions
   *  are asked one at a time (the `unlockToll` shape), so the loop needs
   *  to know where it got to. */
  contestsHandled?: string[];
  /** "In your discard phase you receive by default one discard phase
   *  action" (p. 37) — spent by a discard, and unused ones are lost.
   *  Effects may grant more (Powerbase: Los Angeles). Optional so old
   *  fixtures keep working: undefined means the default 1. */
  discardActionsLeft?: number;
  /** The last discard action is spent but its REPLACEMENT is still being
   *  asked (a draw redirect — Shilmulo Tarot, Black Market Cache — pushes
   *  a choice frame). The turn ends when this frame surfaces again, not
   *  under the choice: ending it then overwrote the choice frame, lost the
   *  draw, and left this frame on the stack reading as the current turn. */
  endTurnWhenSurfaced?: boolean;
  /** Actions announced so far in this minion phase, counted so a card can
   *  ask "is this the first action in a minion phase?" (Channel 10).
   *  Incremented at ANNOUNCEMENT, in `applyToFrames` rather than at the
   *  three announce sites, so it cannot drift out of step with them — a
   *  blocked or cancelled action still counts as an action taken.
   *  Optional: undefined reads as 0, so existing fixtures are untouched. */
  minionActionsThisPhase?: number;
  /** "+2 hand size until the end of the turn" (Dreams of the Sphinx).
   *  `endTurn` REPLACES this frame, so the bonus lifts itself — and it
   *  lifts after the discard phase, which is the ordering p. 50 requires.
   *  docs/temporary-hand-size-design.md §3 */
  handSizeBonus?: HandSizeGrant[];
}

/** Steps mirror "Detailed course of an action" (rulebook p. 27) — §3. */
/** Action states A/B/C (p. 27), plus "blocked" and the post-resolution
 *  impulse the after-resolution family plays into
 *  (docs/after-resolution-design.md §2). */
/** `rushCombat`: a successful rush is fighting its target, with this frame
 *  still on the stack — where a blocked action's combat already runs
 *  (p. 27). docs/hand-rush-design.md §5.1 */
/** `referendum`: a successful political action is polling, with this frame
 *  still on the stack — the referendum is "the part of a political action"
 *  (p. 43, glossary). `beforeReferendum`: the impulse between the action's
 *  success and the referendum being called (Yawp Court).
 *  docs/hand-rush-design.md §5.3 */
export type ActionStep =
  | "announce"
  | "A"
  | "B"
  | "C"
  | "blocked"
  /** The block combat is over and the action is still blocked: "only
   *  usable after a combat between a blocking minion … and the acting
   *  minion" (Fast Reaction). Opens only when some seat can use it. */
  | "afterBlockCombat"
  /** The action's success would burn a vampire whose controller is being
   *  asked for a card first (Reform Body); the resolution goes on from
   *  there. */
  | "burning"
  /** A diablerie action has succeeded and its blood hunt is not called yet:
   *  a card "can be played after a diablerie, before the blood hunt"
   *  [ANK 20201228] (Rebirth). Opens only when the acting Methuselah's deck
   *  could hold one. docs/red-list-design.md §8 */
  | "afterDiablerie"
  | "rushCombat"
  | "beforeReferendum"
  | "referendum"
  | "afterResolution";

/** The action card an action was announced with — set aside, out of play,
 *  until resolution (p. 25); burned at resolution or on block (p. 27). */
export interface ActionCardRef {
  instance: CardInstance;
  mode: DisciplineLevel | null;
  /** Choices fixed at announcement (e.g. the uncontrolled target). */
  params: Record<string, string>;
}

export interface ActionFrame {
  kind: "action";
  actionId: ActionId;
  actionKind: ActionKind;
  /** Non-null when the action was announced with an action card. */
  card: ActionCardRef | null;
  /**
   * This action is a POLITICAL ACTION, so success calls a referendum
   * (p. 24, p. 27): announced with a political action card, or granted as
   * one by a card in play. A political action is a type of action whatever
   * provided it (p. 24), and before 0.11.54 only the first set this, so
   * Aaradhya, Oluwafunmilayo and the bots all saw a granted referendum as
   * a plain action. docs/granted-action-requirements-design.md §4
   *
   * On the frame rather than looked up from the card's handler on each
   * read, because `viewFor` is the consumer and it is given a state
   * rather than a registry — and a projection that had to consult the
   * handler registry would be a second place that knows what a political
   * action is. docs/ai-block-action-value-design.md §3
   */
  political?: boolean;
  acting: MinionId;
  actingSeat: SeatId;
  /** Current target Methuselah for directed actions (bleed); null for
   *  undirected actions (hunt). Updated by TargetChanged, which reopens
   *  blocks (§3.4). */
  target: SeatId | null;
  directed: boolean;
  /** "Ⓓ Each other Methuselah…" (Border Skirmish): the action is directed at
   *  several Methuselahs, clockwise from the acting one, and each may block
   *  (p. 25). `target` is null then, so ask `actionTargets`, never `target`,
   *  who an action is directed at. docs/anarchs-design.md §8.2 */
  targetSeats?: SeatId[];
  /** Non-null for actions directed at a minion (rush; later diablerie,
   *  rescue — docs/rush-actions-design.md). Directedness derives from
   *  the target's controller: another Methuselah's minion → directed at
   *  that seat; your own → undirected (p. 25, p. 52). */
  targetMinion: MinionId | null;
  /** Several minions, named or swept up by one action (Esbat, Taunt the
   *  Caged Beast `[ANI]`, Patshiv). `targetMinion` is null then, so ask
   *  `minionsDirectedAt` whether an action is directed at a minion.
   *  docs/tzimisce-design.md §8.7 */
  targetMinions?: MinionId[];
  /** "During that combat" rider credits fixed at announcement (Umbrous
   *  Clutch superior's maneuver) — folded into the combat frame if the
   *  rush succeeds. */
  rushRiders: RushRiders | null;
  /** "At the end of that combat, if <who is still standing>, <payoff>"
   *  (Abuse of Power, Pillars Fall, Hunting the Beast) — carried from
   *  announcement to `finishAction`, which installs it on the rush's OWN
   *  combat. A blocked rush fights the blocker and gets neither this nor
   *  `rushRiders`: "that combat" is the one the card announced.
   *  docs/rush-outcome-design.md §2 */
  combatOutcome: AfterCombatRider | null;
  /** "Ⓓ Stun an unlocked vampire" (Mind Numb) — an action card from hand
   *  that NAMES a minion but does not fight it. A successful cardEffect
   *  action with a `targetMinion` otherwise enters combat with it, and
   *  the opt-out existed only for granted actions (Cave of Apples), never
   *  for a card played from hand. docs/stun-design.md §6 */
  noCombatOnSuccess?: boolean;
  /** "The target vampire is considered the acting minion during that
   *  combat" (Deep Song superior) — the rush combat is pushed with the
   *  sides swapped. docs/last-buildable-design.md §3 */
  invertCombatRoles?: boolean;
  /** "…AND LOCK a vampire" (Deep Song superior) — applied with the combat
   *  push, on success. */
  lockTargetOnSuccess?: boolean;
  /** "Ⓓ Enter combat with a LOCKED minion" (Ambush, Fleetness superior)
   *  — re-read at RESOLUTION, not just at announcement. *"If the action
   *  is unblocked when it resolves and the target is unlocked, the action
   *  fizzles (cost is paid, it is considered successful, but no combat
   *  occurs)"* [Ambush ruling]. The target can unlock between the two
   *  moments, and without this the rush would fight a minion the card
   *  could never have named. */
  rushTargetFilter?: RushTargetFilter;
  /** The sort a granted action prints ("as an undirected +1 stealth EQUIP
   *  action", Filchware's Pawn Shop, hand play §12.10.4), or that an action
   *  card takes from the hand card it plays (Jack of Both Sides
   *  [TOM 19960130]). Read by `actionCardTypes`. */
  grantedCardTypes?: PlayCostCardType[];
  /** "If this acting vampire is not ready at the END OF THE ACTION, you
   *  burn 1 pool" (Rumble) — read in `finishAction`, so a blocked Rumble
   *  pays too. docs/hand-rush-design.md §4.5 */
  poolBurnIfActorNotReady?: number;
  /** "If this action is blocked, there is no combat. If the blocking minion
   *  is a vampire who can commit diablerie, that vampire may diablerize the
   *  acting vampire" (Recure of the Homeland, Rapid Healing, Regeneration)
   *  — the default leave-torpor action's blocked branch, taken by a card.
   *  docs/tremere-antitribu-design.md §9.3 */
  blockedAsTorpor?: boolean;
  /** "Actions performed by vampires in torpor cost +N blood" (Torpid
   *  Blood): fixed at announcement, when the actor's torpor is read, and
   *  PAID on success with the rest of the cost (p. 27). */
  torporTax?: number;
  /** "…any Malkavian's bleed actions cost 1 additional blood" (Tryphosa):
   *  fixed at announcement like `torporTax`, and paid with it on success
   *  only [PIB 20121031]. docs/malkavian-design.md §6.2 */
  bleedSurcharge?: number;
  /** "Once this action, this vampire may burn 1 blood to give an ally or
   *  younger vampire −1 intercept" (Into Thin Air) — the acting minion's
   *  mirror of `interceptBurnGrants`, offered during a block attempt and
   *  spent on use. docs/malkavian-design.md §6.2 */
  interceptPenaltyGrants?: Array<{ minion: MinionId; source: string }>;
  /** "Once during the current action, the chosen vampire may burn 1 blood to
   *  get +1 bleed" (Pentex™ Loves You!) — the bleed's sibling of
   *  `interceptBurnGrants`: offered to that vampire's controller while the
   *  bleed is under way, and spent on use. OPTIONAL: an older frame has
   *  none. docs/tzimisce-design.md §8.7 */
  bleedBurnGrants?: Array<{ minion: MinionId; amount: number; source: string }>;
  /** The after-resolution window has been probed for this action. A rush
   *  continued as if unblocked (Go-getter) fights AFTER that window, and
   *  must not open it a second time. */
  afterResolutionOpened?: boolean;
  /** The vampires that cast a vote or a ballot in this political action's
   *  referendum, written as the referendum leaves the stack and dropped once
   *  `onPoliticalActionResolved` has been told (Alvaro asks who abstained).
   *  Absent when no referendum was held. docs/lasombra-design.md §8.9 */
  referendumCasters?: MinionId[];
  /** The announcing card's `beforeActionSuccess` has been asked. The latch
   *  that makes it once: the action waits at state C while the question it
   *  raised is answered, and resumes into its success the next time
   *  `settle` finds it there (docs/hand-play-design.md §9.2). */
  beforeSuccessAsked?: boolean;
  /** How the action turned out, recorded as it resolves so a card played
   *  in the after-resolution window can gate on "only usable if the
   *  action was successful" / "…was blocked" after the fact. */
  resolvedSuccess?: boolean;
  /** "You cannot gain the Edge this action. If you would get the Edge, it
   *  is BURNED INSTEAD" (Leverage). Not a suppression: p. 21's successful
   *  bleed still moves the token, it just moves it to the middle of the
   *  table rather than to the bleeder. Scoped to the action because that
   *  is what the card says, and the bleed that would hand the Edge back
   *  is this same action's.
   *  docs/the-edge-design.md §3 */
  edgeBurnedInsteadOfTaken?: boolean;
  /** "The next card that would change the target of this bleed is
   *  canceled as it is played" (Two Wrongs) — spent by the first play
   *  whose frame says `redirectsBleed`. Lives and dies with the action.
   *  docs/bleed-redirects-design.md §2 */
  redirectShield?: boolean;
  /** "If more than 1 pool is bled in this action, ignore the excess"
   *  (Contingency Planning) — a ceiling on the pool BURNED, not on the
   *  bleed amount, so a card reading the amount still sees it.
   *  docs/bleed-redirects-design.md §3 */
  bleedPoolCap?: number;
  /** What this bleed was FOR when it resolved, after every modifier and
   *  before `bleedPoolCap` (a ceiling on the pool burned, not on the
   *  amount). Stamped once, by the one bleed burn, so an after-resolution
   *  reader asks what happened rather than re-deriving it: a bleed that
   *  takes the Edge raises Urraca's bleed AFTER it lands, so `currentBleed`
   *  read in that window can be one more than the bleed was. Read by
   *  "if the bleed is successful (for 1 or more)" (Fever Pitch) and "when
   *  you are successfully bled for more than 2 pool" (Vendetta; owner
   *  ruling 2026-12-06). docs/brujah-antitribu-design.md §6 */
  resolvedBleed?: number;
  /** "You burn pool for this bleed instead of the target Methuselah (and the
   *  bleed is still successful)" (Major Boon) — the seat that pays. The
   *  target, the Edge and every success hook are unchanged.
   *  docs/boons-design.md §3 */
  bleedPayer?: SeatId;
  /** The Major Boon PLAYED on this bleed: "…or this card if you don't burn
   *  at least 1 pool" — burned by `finishAction` unless `bleedBoonPaid`. */
  bleedBoonCard?: CardInstanceId;
  bleedBoonPaid?: boolean;
  /** A Major Boon has been played or burned on this bleed. From then on only
   *  cards usable "when the action would be successful" may be played
   *  [LSJ 20090205], and no second boon [LSJ 19990218]. */
  bleedBoonApplied?: boolean;
  /** "This vampire burns 1 blood to continue the action AS IF UNBLOCKED"
   *  (Go-getter superior) — set in the `action.afterResolution` window and
   *  consumed the moment that window closes, which is the only point at
   *  which the action's success effects can still be run without
   *  repeating its tail (docs/ledger-closeout.md §11). */
  continueUnblocked?: boolean;
  /** "Minions who attempt to block this action and fail become locked
   *  before action resolution" (Faceless Night). Set when the card
   *  resolves; every `BlockFailed` from THAT MOMENT appends to
   *  `failedBlockersToLock`, because p. 48 says the card does not lock
   *  retroactively. docs/end-action-design.md §5 */
  lockFailedBlockers?: boolean;
  failedBlockersToLock?: MinionId[];
  /** A successful political action calls a referendum whose effects belong
   *  to this card (p. 27). Set from BOTH paths: a political action card
   *  played from hand, and a political action GRANTED by a card in play
   *  ("vampires can call a referendum to burn this card"), which has no
   *  `card` at all. docs/pool-drain-design.md §6 */
  referendumSource?: {
    cardName: string;
    cardInstanceId: CardInstanceId;
    /** True when a card ALREADY IN PLAY granted the political action, as
     *  opposed to a political action card played from hand. War of Ages is
     *  both — played from hand it puts itself in play, and once in play it
     *  can be voted out — so its handler needs to tell its own two
     *  referendums apart. */
    fromCardInPlay?: boolean;
    /** The action card that calls this referendum through another card or an
     *  effect in play (Charming Lobby), by name. The referendum belongs to
     *  the card above, and the action to this one. Written as the action
     *  succeeds, with the options the card was played with then. */
    through?: string;
    params?: Record<string, string>;
  };
  /** Non-null for an action that targets a card in play ("Minions can burn
   *  this card as a Ⓓ action") — the action is directed at that card's
   *  controller, who is therefore the only seat that may block (p. 25 via
   *  p. 19's Ⓓ reminder; docs/granted-actions-design.md §3). */
  targetPermanent: CardInstanceId | null;
  /** Non-null for an action granted by a card in play whose effect is
   *  something other than entering combat ("Hecata you control can add 1
   *  counter to this card as a +1 stealth action" — Pit of Contemplation).
   *  On success the granting card's `resolveGrantedAction` runs
   *  (docs/granted-actions-design.md §4.2). */
  grantedEffect: {
    cardId: CardInstanceId;
    cardName: string;
    key: string;
    params: Record<string, string>;
  } | null;
  /** A GRANTED action "is considered to be an action requiring the listed
   *  clan" [LSJ 20080604] — the clans in the grant's own sentence ("Hecata
   *  you control can add 1 counter"), never the granting card's icon: The
   *  Gate of Acheron's burn action requires nothing. On the frame rather
   *  than `grantedEffect` because a rush grant has no effect, and per
   *  action rather than per card because one card grants both kinds. Read
   *  only through `actionRequiresClans`. Clans only, by owner decision:
   *  nothing in the pool reads a granted sect, capacity or title.
   *  docs/granted-action-requirements-design.md §3 */
  grantRequires?: { clans: string[] };
  /** The card ON THE ACTING MINION that provides this action, recorded at
   *  announcement. "The action provided by the equipment to the attached
   *  minion fizzles if the equipment is not on the acting minion when the
   *  action resolves unblocked" [RTR 19960221] — read for every card on the
   *  minion, not only equipment (owner ruling 2026-11-02). Absent when the
   *  granting card sits anywhere else. docs/equipment-rush-design.md §3 */
  grantedBy?: CardInstanceId;
  /** "…as a Ⓓ action that costs 2 pool" — a granted action's own cost,
   *  paid at resolution and only on success (p. 27). The basic Become
   *  Anarch action's 1 or 2 blood too, defined at announcement (p. 24).
   *  `edge`: the acting Methuselah burns the Edge (Hrothulf). */
  grantedCost: { pool?: number; blood?: number; edge?: true } | null;
  /** Set as the action succeeds when its Edge cost couldn't be paid: "no
   *  effect because … cost can't be paid in full" [ANK 20220218]. Read by
   *  `startRushCombat`. docs/anarchs-design.md §8.3 */
  costUnpaid?: true;
  /** "…can use those counters to pay some or all of the cost" — the split
   *  chosen at announcement, spent at resolution like the rest of the cost
   *  (docs/cost-sources-design.md §2). Empty for a play paid in full by
   *  its own Methuselah. */
  costFromCards?: Array<{ cardId: CardInstanceId; blood: number; pool: number }>;
  /** Rescue-from-torpor's 2-blood cost split, fixed at announcement
   *  (p. 23 — the cost is a detail defined at announcement, p. 25);
   *  `fromActor` + `fromVictim` = 2. Null for non-rescue actions. */
  rescueSplit: { fromActor: number; fromVictim: number } | null;
  /** The basic equip action: the other minion, and the equipment "you
   *  wish to take", announced with the action (p. 20). */
  equipFrom?: { from: MinionId; cards: CardInstanceId[] };
  step: ActionStep;
  /** Sticky per-seat "declined to block" flags (p. 27 A.3), cleared only by
   *  a target change. Distinct from the freely-rewinding impulse cursor. */
  declinedBlocks: SeatId[];
  /** Same modifier/reaction card once per action per minion (p. 10). */
  /** `mode` lets a per-action limit be scoped to ONE mode ("only one
   *  Form of Mist at superior each action") the way
   *  `oncePerCombatAtSuperior` does for a combat. */
  played: Array<{ minion: MinionId; card: string; mode?: DisciplineLevel | null }>;
  /** Who successfully blocked (for "if they do not block" riders). */
  blockedBy: MinionId | null;
  /** Every minion that ATTEMPTED to block this action, in order, whether
   *  the attempt succeeded or not ("if this vampire attempts to block",
   *  Blessing of Chaos [LSJ 20080818]). Appended in `notifyBlockDeclared`,
   *  which both block paths pass through. OPTIONAL: a frame saved before
   *  0.13.29 has none. docs/malkavian-design.md §14.2 */
  blockAttempters?: MinionId[];
  /** Deferred "burn N if this minion did not block" (Forced Awakening).
   *  `seat` set: the penalty is N POOL from that Methuselah instead of N
   *  blood from the minion (WMRH Talk Radio), the minion still naming
   *  whose failure to block triggers it.
   *  docs/action-time-locations-design.md §3 */
  notBlockPenalties: Array<{ minion: MinionId; amount: number; seat?: SeatId }>;
  /** "After action resolution, if that action was successful, unlock the
   *  acting minion" (Warsaw Station) — conditional on SUCCESS, unlike
   *  `notBlockPenalties`, which runs either way. */
  unlockOnSuccess: MinionId[];
  /** "…lock that vampire AT THE END OF THE ACTION if the referendum passes"
   *  (Under the Skin superior). Filled when the referendum passes, locked in
   *  `finishAction`: the referendum is inside the action, so the action has
   *  not ended yet when it is tallied. Optional so saved logs are untouched.
   *  docs/hand-rush-design.md §5.3 */
  lockAtEndOfAction?: MinionId[];
  /** Allies to burn at the end of the action (`burnsAllyBlocker`): one entry
   *  for each combat that began, less the canceled ones. */
  burnAtEndOfAction?: MinionId[];
  /** "\<This vampire\> can burn N blood to unlock \<self | the acting
   *  ally\> after action resolution" (Paths in Two Worlds superior, Gifts
   *  From Hereafter superior) — unlike `unlockOnSuccess`, it is an OFFER
   *  with a cost, so it is raised as an optional ChoiceFrame during
   *  resolution rather than applied. Optional so existing fixtures and
   *  saved logs are untouched. docs/wraith-zombie-design.md §4 */
  afterResolutionUnlocks?: Array<{
    payer: MinionId;
    target: MinionId;
    blood: number;
    ifSuccessful?: boolean;
    cardName: string;
    cardId: CardInstanceId;
  }>;
  /** "Lock when an anarch announces a hunting action. If that action is
   *  successful, the anarch gains an additional blood" (Hospital Food) — the
   *  payout is bought at ANNOUNCEMENT and collected at resolution, so it
   *  rides on the action frame: a blocked hunt spends the lock and pays
   *  nothing, which is the price the card prints.
   *  docs/hunt-payouts-design.md §2 */
  huntBonusBlood?: Array<{ minion: MinionId; amount: number }>;
  /** "The hunting vampire gets +2 HUNT this action" (Tainted Vitae) — a
   *  hunt VALUE, so it rides into `payHunt` with the minion's own "+N hunt"
   *  and, on a steal hunt, is taken from the target [RTR 20030519].
   *  docs/hunt-success-design.md §3 */
  huntBonus?: number;
  /** 1 of the blood that this hunt gains goes to its Methuselah's pool instead
   *  (Rabbat), as they chose before it was paid. docs/red-list-design.md §8 */
  huntBloodToPool?: true;
  /** "This vampire does not gain any blood from the hunt" (Masquerade
   *  Endangered) — and a hunt that gains no blood is not successful
   *  [LSJ 20050720-2], so nothing keyed to success fires either. §2 */
  huntGainsNoBlood?: boolean;
  /** Written by `payHunt`: the hunt GAINED blood, which is what "successfully
   *  hunts" means [LSJ 20050720-2] — a different question from
   *  `resolvedSuccess`, which a hunt that steals nothing still answers yes
   *  to. Read by "only usable when a vampire successfully hunts" (XTC-Laced
   *  Blood) after resolution. §1 */
  huntSucceeded?: boolean;
  /** Seats whose card replacement waits "until after this action". */
  drawAfter: SeatId[];
  /** Which of `drawAfter`'s draws were for a card an acting minion played
   *  (Learjet). docs/malkavian-design.md §7.2 */
  drawAfterBy?: ReplaceBy[];
  /** "Reaction cards cost +1 blood or life" (Consign to Oblivion), "the
   *  next reaction card costs +1" (Unleashing the Bestial Soul superior)
   *  — play-cost modifiers scoped to this action.
   *  docs/play-cost-design.md §2 */
  playCostMods: PlayCostMod[];
  /** "Those cards are not replaced until the end of the action" (Consign
   *  to Oblivion superior) — the dynamic form of the handler's static
   *  `delayedReplace: "afterAction"`, matched against the same card
   *  types a `PlayCostMod` names. */
  delayReplaceTypes: PlayCostCardType[];
  /** "No more action modifiers can be played on this action"
   *  (Approximation of Loyalty superior). Read in `handlerOptions`, the
   *  one place every hand and store play is offered.
   *  docs/keepers-of-tradition-design.md §3 */
  modifiersClosed?: boolean;
  /** "The chosen minion cannot play reaction cards this action"
   *  (Unleashing the Bestial Soul). Read where `canReact` gates reaction
   *  enumeration; it does NOT stop them blocking — the card says
   *  reaction CARDS. */
  noReactionsFrom: MinionId[];
  /** "If this vampire blocks, it gets N optional maneuvers/presses (and/or
   *  neither combatant strikes the first round) in the resulting combat"
   *  (Spirit's Touch, Rat's Warning, One With the Land) — keyed by the
   *  reacting minion, applied when its block starts combat. */
  blockerCombatRiders: Record<
    MinionId,
    {
      maneuver: number;
      press: number;
      noStrikeFirstRound?: boolean;
      /** "Strike cards cost the acting minion +1 blood or life during
       *  the resulting combat" (Ensnare a Beast superior) — conditional
       *  on the block actually happening, so it rides here rather than
       *  applying when the card is played. */
      playCostMod?: PlayCostMod;
      /** "…can prevent 1 damage during the FIRST ROUND of the resulting
       *  combat" (Precognition). Its own credit pool, because
       *  `preventCredits` is combat-long.
       *  docs/blocker-riders-design.md §3 */
      prevent?: number;
      /** "…and cannot use equipment during the resulting combat"
       *  (Form of the Bat). */
      noEquipment?: boolean;
      /** "…they can burn N blood to unlock after block resolution"
       *  (Truth in Darkness) — an OPTION offered once combat begins. */
      unlockForBlood?: number;
      /** "…they can strike: combat ends during the first round"
       *  (Night Terrors). */
      combatEndsStrike?: boolean;
      /** "…with 1 optional maneuver or press during the resulting combat"
       *  (Eyes of the Night superior): one credit, either kind. */
      maneuverOrPress?: number;
    }
  >;
  /** The mirror of `blockerCombatRiders`, for the ACTING minion: "if this
   *  vampire is blocked, they can prevent 1 damage during the resulting
   *  combat" (Beast Meld), "this Anarch gets +1 strength this action"
   *  (Invigorate) — applied when a block turns into combat
   *  (docs/actor-riders-design.md). Cumulative across cards. */
  actorCombatRider: {
    prevent: number;
    strength: number;
    maneuver: number;
    /** "…gets an optional maneuver during the FIRST ROUND of the resulting
     *  combat" (Alacrity superior) — into `roundManeuvers`, not the
     *  combat-long `maneuverCredits`. */
    maneuverFirstRound?: number;
    /** "…1 optional maneuver or press during the resulting combat" (Mind
     *  Tricks superior) — into the combat frame's `maneuverOrPress`. */
    maneuverOrPress?: number;
    press: number;
    handStrikesAggravated: boolean;
    /** "All damage inflicted on vampires during the resulting combat is
     *  aggravated" (Dawn Operation). Symmetric — it applies to BOTH
     *  combatants, unlike everything else on this record — but it is
     *  carried into combat the same way, so it rides here.
     *  docs/dawn-operation-design.md */
    combatAggravated: boolean;
    /** "…and cannot use equipment during the resulting combat" (Form of
     *  the Bat's modifier mode) — the mirror of the blocker's own.
     *  docs/blocker-riders-design.md §2 */
    noEquipment?: boolean;
    /** "…this vampire can strike: combat ends during the first round of the
     *  resulting combat if they are blocked" (Shroud of Absence): the
     *  blocker rider's twin. docs/lasombra-design.md §8.3 */
    combatEndsStrike?: boolean;
    /** "…this vampire can choose to cancel the resulting combat if this
     *  action is blocked" (Stone Travel): the name of the card that said
     *  so, copied to `CombatFrame.actorMayCancel`. */
    mayCancelCombat?: string;
  };
  /** "This vampire unlocks and attempts to block" (Sense the Savage Way) —
   *  a reaction records the forced block here; the settle loop converts it
   *  into a normal block attempt when control returns to the action. */
  pendingAutoBlock?: { minion: MinionId; interceptBonus: number };
  /** "This vampire does not lock for the block" (Read the Winds): the
   *  minions that don't lock if they block this action. Read only by
   *  `lockBlockerForBlocking`. OPTIONAL: an older frame has none.
   *  docs/tzimisce-design.md §8.8 */
  noBlockLock?: MinionId[];
  /** "If this vampire does not block this action, lock / attach after
   *  action resolution" (Dogged Pursuit) — settled at action resolution
   *  for any minion that is not the successful blocker. */
  blockPenalties: Array<
    | { minion: MinionId; kind: "lock" }
    | { minion: MinionId; kind: "attach"; cardId: CardInstanceId; cardName: string }
  >;
  /** Minions that may burn for +1 intercept during this action — a built-in
   *  offered in their block attempts; action-scoped, so it clears when the
   *  action frame pops. "During this action, this vampire can burn 1 blood
   *  to get +1 intercept" (Eyes of the Wild) is repeatable and paid in the
   *  blocker's blood; "once this action you may burn 1 pool to give that
   *  vampire +1 intercept" (Special Report) is spent after one use and paid
   *  from the granting Methuselah's pool. docs/master-intercept-design.md §2 */
  interceptBurnGrants: InterceptBurnGrant[];
  /** "If this vampire blocks, put this card on the acting minion; you still
   *  control it" (Melange) — attached (as a seat-level permanent of the
   *  blocker, tagged with the actor) when this blocker's block succeeds.
   *  With `stealthWhenBleeding` (Darksight) it's attached to the actor. */
  attachOnBlock: Array<{
    blocker: MinionId;
    cardId: CardInstanceId;
    cardName: string;
    seat: SeatId;
    stealthWhenBleeding?: number;
  }>;
  /** Card-in-play instance ids whose "once each action" ability was used
   *  this action (Under Siege) — action-scoped, clears when the frame pops.
   *  A card whose limit covers every copy records its NAME here instead
   *  ("only one Neighborhood Watch Commander … each action"). */
  usedInPlayAbilities: CardInstanceId[];
  /** "If the bleed is successful, this vampire can burn 2 of your corruption
   *  counters from a minion of the target to unlock" (Revelation of the
   *  Serpent) — settled at action resolution. */
  corruptionUnlocks: Array<{ minion: MinionId; seat: SeatId }>;
  /** "Minions [without Oblivion] must burn 1 blood [or life] to attempt to
   *  block this action" (docs/block-tax-design.md) — a toll paid when a
   *  block is declared. Several are cumulative; each entry names who is
   *  exempt and what may pay it. */
  blockCosts: Array<{
    amount: number;
    /** "1 blood" excludes allies, who have no blood; "1 blood or life"
     *  lets them pay out of their life counters. */
    payWith: "blood" | "bloodOrLife";
    /** "Minions without Oblivion" — a minion with this discipline owes
     *  nothing towards this entry. */
    exemptDiscipline?: string;
    /** "VAMPIRES must burn 1 blood to attempt to block" (Stiff Contempt)
     *  — a kind filter. Absent = every minion. Read BEFORE the
     *  "allies cannot pay blood" rule, so a vampires-only toll leaves
     *  allies able to block rather than barring them outright. */
    kinds?: MinionKind[];
    source: string;
  }>;
  /** "During this action, minions cannot unlock" (The Sleeping Mind
   *  superior) — shuts off the unlock-and-block cluster for this action. */
  noUnlock: boolean;
  /** "This vampire takes N unpreventable environmental aggravated damage
   *  after action resolution" (Daring the Dawn) — settled once the action
   *  has resolved, outside any combat. */
  afterResolutionDamage: Array<{
    minion: MinionId;
    amount: number;
    aggravated: boolean;
    /** "This vampire can burn N blood to be IMMUNE to this aggravated
     *  damage" (Rutor's Hand superior) — a pay-to-opt-out on damage the
     *  card itself deals. The question has to be asked BEFORE the damage
     *  lands, so the item carries the offer and the damage loop raises a
     *  ChoiceFrame instead of inflicting (docs/ledger-closeout.md §10).
     *  `cardName`/`cardId` route that frame back to the card's handler. */
    optOut?: { blood: number; cardName: string; cardId: string };
  }>;
  /** The after-resolution window is open ahead of that damage, which lands
   *  as the window closes: a card played there "can be played before or
   *  after the damage is taken" [LSJ 20010715]. The window opens again
   *  afterward. docs/anarchs-design.md §8.7 */
  damageAfterWindow?: true;
  /** "The current action is ended (without combat)" by a card whose ruling
   *  says that it never reached resolution (The Kiss of Ra), so nothing
   *  that waits for a resolution happens. `cancelAction` sets it, and
   *  `endAction` doesn't. docs/anarchs-design.md §8.7 */
  canceled?: true;
  /** `endAction` ended it: the action reached resolution, and no modifier or
   *  reaction can be played ahead of its damage [RTR 20180719]. */
  endedEarly?: true;
  /** The acting minion went to torpor or left play in the window before the
   *  referendum (Yawp Court's combat), so none is called [LSJ 20060902]. A
   *  mark, because they can be out of torpor again by the end of the combat
   *  (Warsaw Station [LSJ 20090325-1]). docs/engine-bugs-stage-1-design.md §2 */
  lostBeforeReferendum?: true;
  /** A block of this action succeeded, whatever happened since. Unlike
   *  `blockedBy`, continuing the action doesn't clear it: a canceled action
   *  can be taken again "but not if it was blocked then continued before"
   *  [LSJ 20090220]. */
  wasBlocked?: true;
  /** The use that `announceEntryAction` recorded for this action, so that
   *  `cancelAction` can take it back. */
  entryUse?: { cardId: CardInstanceId; key: string; grant?: string };
  /** The rulebook's rush into a marked Red List minion (p. 41), whose use is
   *  on the turn frame (`redListActed`): `cancelAction` takes it back. */
  redListRush?: true;
  /** "This vampire's hand strikes inflict +N damage, aggravated, until the
   *  end of the action" (Uncontrollable Rage). `strikeDamageOf` reads it off
   *  the live action, so it reaches every round of every combat inside the
   *  action, and nothing after it. docs/anarchs-design.md §8.7 */
  handStrikesThisAction?: Array<{ minion: MinionId; bonus: number }>;
  /** "Queue a combat between them" (Hedonism) — a combat between two
   *  minions NEITHER of which is the acting minion, entered only once this
   *  action is off the stack. Same shape as `afterResolutionDamage`.
   *  docs/other-vampire-modifiers-design.md */
  queuedCombats: Array<{ a: MinionId; b: MinionId; outcome?: AfterCombatRider }>;
  /** The block combat has just ended and the "after a combat between a
   *  blocking minion and the acting minion" window is open (Fast
   *  Reaction, and Hidden Lurker for the acting side). Cleared when a card
   *  there starts a new combat, so the window answers once.
   *  docs/tremere-antitribu-design.md §7 */
  blockCombatEnded?: { blocker: MinionId; blockerSeat: SeatId };
  /** A successful rush pushed its combat with this minion, its target:
   *  "only usable after a combat involving this vampire" (Cardinal Sin:
   *  Insubordination) asks it in the after-resolution window. Set where
   *  the combat is pushed, so a rush whose target stopped qualifying
   *  (and so never fought) leaves it unset. docs/malkavian-design.md §10 */
  rushFought?: MinionId;
  /** The block combat's after-combat riders, held while that window is
   *  open: a card played there loses the ones that "do something else
   *  after combat" [LSJ 19980109]. The frame is kept whole because a rider
   *  reads its range. */
  deferredAfterCombat?: CombatFrame;
  /** "This vampire cannot play cards requiring Disciplines until the
   *  action is complete" (Concoction of Vitality) — on the frame, so it
   *  ends with the action and is never cleared by hand. Read by
   *  `canPlayMode`. */
  disciplineCardsBarred?: MinionId[];
  /** Vampires that committed diablerie during this action, for
   *  `burnAfterDiablerie` at its end. */
  diablerists?: MinionId[];
  /** "Ⓓ Diablerize a vampire in torpor" (Cloak of Blood, Stealing Years) —
   *  queued like the combats above, because the diablerie's fifth step pushes
   *  the blood hunt REFERENDUM (p. 35), and a frame pushed while this action
   *  frame is still on the stack is discarded with it.
   *  docs/torpor-prey-design.md §2 */
  pendingDiablerie?: {
    diablerist: MinionId;
    victim: MinionId;
    /** What the card adds to a diablerie that is COMMITTED: votes in the
     *  blood hunt, and a question to ask. A victim who saves himself gives
     *  the diablerist neither [LSJ 19970224]. */
    huntVotes?: { minion?: MinionId; sect?: Sect; alsoCounts?: MinionId[]; amount: number };
    question?: {
      seat: SeatId;
      cardName: string;
      cardId: CardInstanceId;
      key: string;
      params: Record<string, string>;
      optional: boolean;
    };
  };
  /** A vampire this action would burn had a controller to ask, at step
   *  `burning`. `entered` is where the resolution left off
   *  (`resolveActionInner`); `noDiablerie` means that the vampire this
   *  action was to diablerize saved himself.
   *  docs/tzimisce-design.md §8.10 */
  burnAsked?: { entered: boolean; noDiablerie?: true };
  /** The diablerist owed the blood hunt that waits for step
   *  `afterDiablerie`, or null when none can be called on it. "No blood hunt
   *  may be called" (Rebirth) sets it to null. */
  huntDue?: MinionId | null;
  /** "…and unlocks at the end of the action if he or she is still ready"
   *  (Big Game): the acting minion, set as its combat with a Red List target
   *  begins and read in `finishAction`. */
  unlockActorAtEnd?: true;
  /** "X cannot block this action" restrictions (Seduction, Visions of
   *  Gehenna) — consulted by the block-eligibility generator. */
  blockRestrictions: {
    noAllies: boolean;
    noVampires: boolean;
    noTitled: boolean;
    cannotBlock: MinionId[];
    /** "NON-MORTAL allies … cannot block this action" (Predator's Mastery):
     *  the sub-type that each such effect spares. An ally that isn't of every
     *  one is barred. docs/laibon-design.md §8, K3 */
    noAlliesExcept?: string[];
    /** "…vampires with capacity LESS THAN 5 cannot block this action"
     *  (Predator's Mastery): the largest capacity barred. */
    noVampiresUpTo?: number;
    /** "…the blocking minion's CONTROLLER cannot attempt to block this
     *  action again" (Crocodile's Tongue) — every minion of that seat,
     *  where `cannotBlock` bars one minion.
     *  docs/first-blood-toreador-design.md §1 */
    cannotBlockSeats?: SeatId[];
    /** "Minions without Celerity [cel] cannot block this action"; at
     *  superior, "without SUPERIOR Celerity" (Speed of Thought). A minion
     *  with no Disciplines (an ally, a retainer) is barred (owner,
     *  2026-12-18). docs/brujah-camarilla-design.md §8 */
    requiredDiscipline?: { discipline: string; level: DisciplineLevel };
  };
  cycle: ImpulseCycle;
}

export interface BlockAttemptFrame {
  kind: "blockAttempt";
  actionId: ActionId;
  blockerSeat: SeatId;
  blocker: MinionId;
  cycle: ImpulseCycle;
  /** "Their block attempt fails, and they cannot attempt to block this
   *  action again" (Enchanting Gaze) — set by burning a corruption counter;
   *  resolveBlockAttempt fails it and adds the blocker to `cannotBlock`. */
  forceFail?: boolean;
  /** With `forceFail`: the bar lands on the blocker's CONTROLLER, not
   *  only the blocker (Crocodile's Tongue). */
  barSeatOnFail?: boolean;
  /** "If a vampire is currently attempting to block, they can cancel their
   *  block attempt" (Dawn Operation) — the offer, set on the attempt that
   *  is underway. A re-attempt is a NEW frame with this unset, which is
   *  what stops the offer repeating. */
  mayCancel?: boolean;
  /** The blocker took that offer. Distinct from `forceFail`: a withdrawal
   *  does not lock them and does not spend their right to attempt again
   *  (p. 25). docs/dawn-operation-design.md */
  cancelled?: boolean;
  /** Canceled by not paying a block cost that arrived mid-attempt, so the
   *  attempt ends at once and nobody plays into it.
   *  docs/block-tax-design.md §3 */
  resigned?: boolean;
  /** "The action resolves as if unblocked instead" (Lesser Boon) — the
   *  attempt neither succeeds nor fails: no `BlockSucceeded`, so nothing
   *  that reads a successful block sees one [RTR 20080808], and the
   *  blocker is not locked. docs/boons-design.md §2 */
  asIfUnblocked?: boolean;
}

/**
 * The seven combat round steps (rulebook p. 29) — §5 — plus one window
 * that lives INSIDE the strike step.
 *
 * `beforeResolution` is not an eighth rulebook step. p. 30 makes strike
 * declaration ordered and public (acting minion first, then the opponent)
 * and resolution simultaneous and separate — the rulebook itself talks
 * about "another choose strike step and resolve strike step" for
 * additional strikes. The moment between the two is where a whole family
 * of cards lives: "only usable before resolution of a gun's strike",
 * which [RTR 19990105] defines as "after strikes have been declared but
 * before they resolve".
 *
 * It opens ONLY when some seat can actually use it — see
 * `openBeforeResolution`. docs/ammo-design.md §2
 */
export type CombatStep =
  | "beforeRange"
  | "range"
  | "beforeStrikes"
  | "chooseStrike"
  | "beforeResolution"
  | "damageResolution"
  /** A combatant should go to torpor and some seat holds a card that
   *  answers it (Amaranth, Undead Persistence). Opens after all the damage
   *  is handled (p. 32), only when somebody can play. */
  | "goingToTorpor"
  | "press"
  | "endOfRound";

/** A rider that fires once a combat frame has popped
 *  (docs/after-combat-ends-design.md §2). */
export type AfterCombatRider =
  /** "…if the range is close, this vampire inflicts N unpreventable
   *  damage on the opposing minion" (Catatonic Fear). `ofStrike`: the damage
   *  is the strike's own, a "damage dealing strike" that Target Vitals
   *  modifies "even if [it is] done after combat" (Riposte) [ANK 20170111]
   *  [PIB 20130319]. `aims` are the aims on that strike, kept as it resolves,
   *  since the combat they were on is over when the damage is done.
   *  docs/laibon-design.md §2, K5 */
  | { kind: "damage"; source: MinionId; amount: number; closeRangeOnly: boolean; ofStrike?: true; aims?: AimRider[] }
  /** "…put this card on this vampire" (Pass Through Shadow). */
  | { kind: "attachSelf"; minion: MinionId; seat: SeatId; cardId: CardInstanceId; name: string }
  /** "…if this vampire was blocked, they can burn N blood to continue the
   *  action as if unblocked, with +M stealth" (Form of Mist). */
  | { kind: "continueAction"; minion: MinionId; bloodCost: number; stealth: number }
  /**
   * "Opposing vampire gains N blood" after the combat ends (Mercy for the
   * Weak) — "the blood gain takes place AFTER the end of combat"
   * [RTR 19970630].
   *
   * The companion ruling, "the blood is not gained if an effect CONTINUES the
   * combat" [RTR 20020501], is **not modelled and cannot currently arise**:
   * see `docs/after-combat-payoffs-design.md` §3 for why, and for what would
   * make it reachable.
   */
  | { kind: "gainBlood"; minion: MinionId; amount: number }
  /** "…the opposing minion burns N blood or life after combat ends (even at
   *  long range)" (Oubliette). Not damage [LSJ 20080226]. The hand-played
   *  card asks its player instead (`burnWindow`). */
  | { kind: "burnBlood"; minion: MinionId; amount: number }
  /** "…if the range is close, stun the opposing minion" (Kiss of
   *  Cathari). docs/stun-design.md §5 */
  | { kind: "stun"; source: MinionId; closeRangeOnly: boolean }
  /** "After combat ends, move all the blood from this card to the
   *  opposing vampire and burn this card" (Morbidity). The recipient can
   *  have been burned during the combat — that is the case the card
   *  exists for — so the blood is simply gone and the card still burns.
   *  docs/combat-attachments-design.md §6 */
  | { kind: "returnStoredBlood"; cardId: CardInstanceId; to: MinionId }
  /** "After combat ends, move HALF the blood rounded up from this card to
   *  this vampire and burn this card" (Darkness Within): the rest goes to
   *  the bank, and all of it does if the vampire has left play.
   *  docs/lasombra-design.md §8.7 */
  | { kind: "halfStoredBlood"; cardId: CardInstanceId; to: MinionId }
  /** "Burn this card at the end of combat" (Trap) — a card put in play by
   *  a combat card, with nothing to hand back. docs/commons-design.md §2 */
  | { kind: "burnCard"; cardId: CardInstanceId }
  /**
   * "…the opposing minion burns 1 blood or life after combat ends (even at
   * long range)" (Oubliette, played by hand: docs/hand-play-design.md
   * §14.4, §14.13). Raises the card's own choice frame (`key`, `params`)
   * for its player, `seat`, once the combat has ended, while `minion` is
   * still in play with blood or life to burn. No range condition. Queued
   * only as the card's strike RESOLVES undodged (`Strike.ridersOnResolve`):
   * "if the strike is dodged, no blood is burned" [LSJ 19980526]. Lost to a
   * rematch or a new combat, as the other riders are [RTR 20020501].
   */
  | {
      kind: "burnWindow";
      minion: MinionId;
      seat: SeatId;
      cardId: CardInstanceId;
      name: string;
      key: string;
      params: Record<string, string>;
    }
  /** "At the end of that combat, if <who is still standing>, <payoff>" —
   *  a rider a RUSH ACTION installs on the combat it starts (Abuse of
   *  Power, Pillars Fall, Hunting the Beast). Condition and payoff travel
   *  together in one variant because the three cards are one shape.
   *  docs/rush-outcome-design.md §2 */
  | {
      kind: "outcome";
      /** The acting minion — "the opposing minion" is relative to them. */
      actor: MinionId;
      seat: SeatId;
      /** The action card that installed this. Both payoffs that ask a
       *  question raise a ChoiceFrame, which dispatches by CARD NAME, so
       *  it lives on the rider rather than on one of the effects. */
      cardId: CardInstanceId;
      name: string;
      when: OutcomeCondition;
      effect: OutcomeEffect;
    };

/** Which survivors the payoff is conditioned on. Every one is asked with
 *  `findMinion`, never `getMinion`: a combatant burned during the combat
 *  is exactly the case these cards are written for. */
/** "During that combat, this vampire gets …" — the credits a rush action
 *  fixes at announcement and hands to `pushCombat`. Each field lands in
 *  the frame slot that already owns it, so nothing new is spent or reset.
 *  docs/rush-outcome-design.md §5 */
export interface RushRiders {
  maneuver: number;
  press: number;
  /** "+1 strength during that combat" (Make the Misere `[pot]`). */
  strength?: number;
  /** "The opposing minion cannot strike: combat ends during the first
   *  round" (Hunter's Mark superior) — the combat-scoped sibling of
   *  `PermanentStatics.opposingCannotCombatEnds`. */
  noCombatEndsFirstRound?: boolean;
  /** "1 optional press, only usable to CONTINUE combat, during that
   *  combat" (Harass) — lands in `cf.pressesContinueOnly`. */
  pressContinueOnly?: number;
  /** "In that combat, your hand size is increased by one" (Rumble) — a
   *  combat-scoped grant for the card's player. */
  handSize?: number;
  /** "That vampire may end combat before range is chosen during the first
   *  round" (Monomancy) — offered to the TARGET, from a card not in play.
   *  docs/hand-rush-design.md §4.4 */
  opposingMayEnd?: boolean;
  /** "If that minion is a Red List minion, this minion gets an optional
   *  maneuver or press in that combat and unlocks at the end of the action
   *  if he or she is still ready" (Big Game): "that minion" is the target
   *  and "this minion" the actor [ANK 20180518]. Asked as the combat begins.
   *  docs/red-list-design.md §8 */
  againstRedList?: { maneuverOrPress: number; unlockAtEnd: true };
}

/** "Ⓓ Enter combat with <which minion>" — every term a rush card prints
 *  about its target. Read by ONE predicate, `rushTargetOk`, at
 *  announcement and again at resolution, so a target that stopped
 *  qualifying in between fizzles the action [Ambush, Harass rulings].
 *  docs/hand-rush-design.md §4.1 */
export interface RushTargetFilter {
  targets: "minion" | "vampire" | "ally";
  /** "…a LOCKED minion" (Ambush, Fleetness superior). */
  lockedOnly?: boolean;
  /** "…controlled by ANOTHER Methuselah". */
  othersOnly?: boolean;
  /** "…an ally controlled by your PREY" (Purity of the Beast);
   *  `predatorOrPrey`: "…a minion controlled by your predator or prey"
   *  (Gustaphe Brunnelle). */
  controlledBy?: "prey" | "predatorOrPrey";
  /** "…your prey" said by a card IN PLAY: the prey of the card's
   *  CONTROLLER, who need not be the actor's. Asked again at resolution,
   *  so a prey changed by an oust mid-action fizzles the rush. */
  preyOfSeat?: SeatId;
  /** "…a Sabbat vampire" (Monomancy) — lowercase, as `MinionState.sect`. */
  sect?: string;
  /** "…any ready LASOMBRA OR TZIMISCE" (Salinger) — a UNION. An ally has
   *  no clan, so it never passes. */
  clans?: string[];
  /** "…a NON-Salubri vampire" (Saulot's Avenging Fist): an untagged minion
   *  is not of that clan, so it passes. */
  notClan?: string;
  /** "…any ready NON-CAMARILLA vampire" (Lucinde): the sect the target has
   *  now, asked again at resolution. */
  notSect?: Sect;
  /** "…any younger NON-BLACK HAND vampire" (Shakar, played by hand,
   *  docs/hand-play-design.md §14.14): `isBlackHand`, the trait's one
   *  question. */
  notBlackHand?: boolean;
  /** "…with a marked RED LIST minion" (p. 41): `isRedList`. */
  redList?: true;
  /** "…a VAMPIRE OF CAPACITY BELOW 4" (Amelia, as 3), "…a vampire with
   *  capacity 4 or less or with an ally" (Scourge, as 4) — bounds vampires
   *  only, so an ally passes unless `targets` says "vampire". Derived
   *  capacity, read at announcement and again at resolution. */
  vampireMaxCapacity?: number;
  /** "…an OLDER vampire" (Games of Instinct): a higher capacity (p. 5). */
  olderOnly?: boolean;
  /** "…a YOUNGER vampire" (Sense Death `[ani]`, played by hand, 0.12.37):
   *  a lower capacity (p. 5). */
  youngerOnly?: boolean;
  /** "…a vampire who has 3 or fewer blood" (Harass), and with
   *  `orAnyLocked`, "…or a locked minion". */
  maxBlood?: number;
  orAnyLocked?: boolean;
  /** What the CARD granting or being the rush requires, so a target that
   *  cannot be the target of such cards is refused (Martinelli's Ring,
   *  through `bearerBarsCard`). */
  sourceRequires?: CardRequirement;
}

/** The clans and Disciplines a card requires — the question "cards
 *  requiring X" asks. Registry clan names, lowercase Discipline codes. */
export interface CardRequirement {
  clans: string[];
  disciplines: string[];
}

export type OutcomeCondition =
  /** "if only one combatant is ready" (Abuse of Power) — EITHER one; the
   *  card names no exception (docs/rush-outcome-design.md §3). */
  | "oneCombatantReady"
  /** "if the opposing vampire is not ready" (Pillars Fall). */
  | "opposingNotReady"
  /** "if this vampire is ready and the opposing vampire is not"
   *  (Hunting the Beast superior). */
  | "actorReadyOpposingNot"
  /** "If the acting vampire is STILL READY at the end of combat" (Yawp
   *  Court) — the mirror of opposingNotReady: the ambush did not work,
   *  and the price is paid for trying.
   *  docs/crypt-and-uncontrolled-design.md §5 */
  | "opposingStillReady"
  /** "If he or she does so" (Monomancy): the target ended the combat
   *  through the card's own offer — and through nothing else
   *  [RTR 20020501]. Read off `CombatFrame.opposingMayEnd`. */
  | "opposingTookEnd";

export type OutcomeEffect =
  /** "…the controller of the opposing minion burns N pool". */
  | { kind: "burnOpposingControllerPool"; amount: number }
  /** "…you can put this card on this acting vampire" — optional, so it is
   *  raised as a ChoiceFrame (§4). */
  | { kind: "attachToActor"; statics: PermanentStatics; tags: string[] }
  /** "…add N blood to a <clan> in your uncontrolled region" — automatic
   *  when there is exactly one recipient, a ChoiceFrame when several
   *  (the Brujah Debate precedent). */
  | { kind: "bloodToUncontrolled"; amount: number; clan?: string }
  /** "…the \<sect\> vampire takes N ENVIRONMENTAL damage" (Yawp Court) —
   *  the actor takes it, and a null source is what "environmental" has
   *  meant since Daring the Dawn.
   *  docs/crypt-and-uncontrolled-design.md §5 */
  | { kind: "selfDamage"; amount: number }
  /** "…that ready vampire gains N blood" (Taunt the Caged Beast `[ANI]`)
   *  or "…blood equal to the opposing vampire's capacity" (Games of
   *  Instinct) — either combatant, but only a vampire.
   *  docs/hand-rush-design.md §4.3 */
  | { kind: "readyGainsBlood"; amount?: number; opposingCapacity?: boolean }
  /** "…put this card on him or her" (Monomancy) — the TARGET, which stays
   *  the card's player's card on another Methuselah's vampire (p. 16). */
  | { kind: "attachToOpposing"; statics: PermanentStatics; tags: string[] };

export interface PendingDamage {
  minion: MinionId;
  amount: number;
  source: MinionId | null;
  /** Aggravated damage can't be mended and burns a wounded vampire
   *  (p. 34). */
  aggravated: boolean;
  /** "This damage cannot be prevented by cards requiring Fortitude
   *  [for]" (Blood Fury, Soul Burn) — KRCG discipline abbreviations. A
   *  prevention card whose chosen mode requires any of these is not
   *  OFFERED; this is a gate on options, not on the op.
   *  docs/discipline-filtered-design.md §3 */
  noPreventBy?: string[];
  /** "N unpreventable environmental damage" (Weather Control). The
   *  damage-resolution window contains nothing but prevention, so such an
   *  item has no decision in it and is applied in `drainAutoPrevented`
   *  rather than opening a window whose only option is Pass.
   *  docs/round-recurring-combat-design.md §4 */
  unpreventable?: boolean;
  /** This damage came from a GUN strike (Kevlar Vest prevents 2 of it,
   *  and 1 of anything else). Set at the push chokepoint rather than
   *  recomputed in the prevention window, because the strike may have
   *  been replaced by then — a fact about an item belongs on the item.
   *  docs/last-combat-design.md §5 */
  fromGun?: boolean;
  /** This damage came from a HAND strike — the question Forearm Block
   *  asks ("prevent 2 damage from the opposing minion's next hand
   *  strike"). Asked of `isHandStrike`, so a melee weapon's strike is not
   *  one, except Bundi's. docs/first-strike-cards-design.md §2 */
  fromHandStrike?: boolean;
  /** The MELEE WEAPON whose strike made this damage — "if any of the damage
   *  was from the opposing minion's melee weapon, that weapon is destroyed"
   *  (Armor of Vitality superior). Set at the push chokepoint, beside
   *  `fromGun`, for the same reason. docs/keepers-of-tradition-design.md §1 */
  fromMeleeWeapon?: CardInstanceId;
  /** Cards in play that already prevented part of THIS strike's damage:
   *  "Bearer may prevent 1 damage from EACH melee weapon strike" (Bundi).
   *  On the item, because the limit is one strike, which a round or combat
   *  latch can't say. docs/brujah-camarilla-design.md §13.4 */
  preventedBy?: CardInstanceId[];
  /** "If MORE THAN N damage is inflicted on an opposing vampire by this
   *  weapon in a given combat, that vampire is sent to torpor" (Wooden
   *  Stake): the weapon and N, on the item because the weapon can have
   *  left play by the time it lands. docs/brujah-antitribu-design.md §10.4 */
  torporOver?: { card: CardInstanceId; damage: number };
  /** "If all of the damage done by this strike is prevented by a card or
   *  cards that require Fortitude [for], burn this weapon after strike
   *  resolution" (Poker): the weapon and the Discipline. The first point
   *  that anything else prevents, or that lands, ends it (`lowerDamage`).
   *  docs/sabbat-clans-design.md §8 */
  burnsIfPreventedBy?: { card: CardInstanceId; discipline: string };
  /** This damage came from a strike in the round's NORMAL strike
   *  sub-round, i.e. the striker's INITIAL strike, not an additional one —
   *  the question Superior Mettle asks. Set at the push chokepoint for
   *  strike damage only, beside `fromGun`. docs/commons-design.md §3.1 */
  fromInitialStrike?: boolean;
  /** "…and prevent 1 damage from the opposing minion's strike during this
   *  strike resolution" (Stunt Cycle) — stamped at the push chokepoint
   *  from the VICTIM's chosen strike, and spent automatically in
   *  `drainAutoPrevented` before the damage window opens. Fewer points
   *  are all prevented [RTR 20041202]; the rest is lost [ANK 20200318].
   *  Applies to a first strike too (owner, 2026-12-06).
   *  docs/brujah-antitribu-design.md §7.3 */
  preventAuto?: number;
  /** "If the opposing minion has Celerity, he or she can burn 1 blood to
   *  prevent all damage from this strike" (Stunt Cycle) — the blood the
   *  struck minion may burn. Offered as `prevent:escape` (§7.3). */
  escapeBlood?: number;
  /**
   * "This vampire treats all aggravated damage from the opposing minion's
   * STRIKE as normal damage" (Adaptability basic) — recorded on the ITEM,
   * because the card's scope is one strike where Skin of Night's is the
   * whole round.
   *
   * Like the round-scoped version this does NOT clear `aggravated`: a card
   * that prevents only non-aggravated damage still cannot touch this
   * [LSJ 20040812-2]. Only `applyResolvedDamage` asks.
   * docs/aggravated-damage-design.md §3
   */
  treatAsNormal?: boolean;
  /** This damage is a RETAINER's combat output (`combatRoundDamage`),
   *  pushed with `source: null` because a retainer is no minion. Set at
   *  that push, so "immune to damage from … retainers" (Carolina Vález) can
   *  ask it at the chokepoint. docs/hand-play-design.md §14.17.4 */
  fromRetainer?: boolean;
  /** This damage came from a WEAPON (Mictlantecuhtli: "immune to damage
   *  from weapons"): a strike made with a weapon card, whatever bonus a
   *  strike card adds to it, since "additional damage inherits all of the
   *  properties of the base damage" [TOM 19960225]. Set at the push in
   *  strike resolution from `isWeaponStrike`, beside `fromGun`; a weapon's
   *  non-strike damage outside combat carries the same mark through
   *  `applyDamageOutsideCombat` (Talbot's Chainsaw, [LSJ 20090304-1]).
   *  docs/hand-play-design.md §14.17.16 */
  fromWeapon?: boolean;
}

/**
 * "This combat, <the opposing minion | both combatants> take N damage
 * each round" (Carrion Crows, Weather Control) — the combat-card form of
 * the retainer static `combatRoundDamage`, which says the same sentence
 * from a card in play. docs/round-recurring-combat-design.md §3
 */
export interface CombatRoundDamageRider {
  /** Whose card granted it — "the opposing minion" is relative to them. */
  from: "acting" | "opposing";
  /** "the opposing minion" (Carrion Crows) vs "both combatants and each
   *  retainer on them" (Weather Control). */
  targets: "opposing" | "both";
  amount: number;
  /** "1R": a ranged environmental damage applies at any range; a
   *  non-ranged one only at close range, like retainer output (p. 31). */
  ranged: boolean;
  /** "during normal strike resolution" (Carrion Crows) vs "before range
   *  is determined each round" (Weather Control). */
  when: "beforeRange" | "strikeResolution" | "pressStep";
  /** Installed by a FRENZY card (Drawing Out the Beast superior), so
   *  Tranquility Shield's "cancel the effects of frenzy cards already used
   *  on this vampire" removes it. docs/commons-design.md §2 */
  fromFrenzy?: boolean;
  /** "…and each retainer on them" — retainer life is burned directly,
   *  since `PendingDamage.minion` is a MinionId and a retainer is not a
   *  minion. Honest only because such damage is unpreventable. */
  retainers?: boolean;
  unpreventable?: boolean;
  /** "…but the amount is increased by 1 in each subsequent round"
   *  (Weather Control superior) — `amount + (round - startRound)`. */
  escalate?: boolean;
  /** "…in the first round of combat" (Thoughts Betrayed, playable in that
   *  round alone): the round it was installed in, and no other. */
  thisRoundOnly?: boolean;
  /** The round the rider was installed in; the baseline `escalate`
   *  counts from, so the amount stays a pure function of the frame. */
  startRound: number;
}

/** A chosen strike — the default hand strike, one set by a strike card,
 *  or a weapon's strike. */
export interface Strike {
  source: "hand" | "card" | "weapon";
  /** Card name when not a plain hand strike. */
  name: string | null;
  /** Added to effective strength for hand-based damage (Roundhouse). */
  handBonus: number;
  /** Also a HAND STRIKE, whatever `source` says: a card's "Strike: hand
   *  strike at +N damage", and Bundi's strike, "both a hand strike and a
   *  melee weapon strike". Read only through `isHandStrike`.
   *  docs/brujah-camarilla-design.md §13.3 */
  handStrike?: true;
  /** The disciplines the CARD that made this strike required ("strikes
   *  that require Potence", Increased Strength). Absent on a plain hand
   *  or weapon strike. docs/commons-design.md §3.1 */
  disciplines?: string[];
  /** Fixed damage (weapons) — replaces strength-based damage. */
  damage: number | null;
  /** Ranged strikes work at any range (p. 30); hand-based only at close. */
  ranged: boolean;
  /** "Strike: combat ends" — resolves before all other strikes (p. 33). */
  combatEnds: boolean;
  /** Rider: unlock the striking vampire before combat ends (Majesty sup.). */
  unlockSelf: boolean;
  /** Rider: "and unlock the opposing minion (at any range) before combat
   *  ends" (Meld with the Land). docs/tzimisce-design.md §8.4 */
  unlockOpponent?: true;
  /** "Strike: dodge" — deals no damage, cancels the effects of the
   *  opposing strike on this minion (not retainer/environmental damage,
   *  not combat-ends); effective at any range (p. 33). */
  dodge: boolean;
  /** Damage this strike inflicts is aggravated (p. 34). */
  aggravated: boolean;
  /** "…prevent N damage from the opposing minion's strike during this
   *  strike resolution" (Stunt Cycle). Read when the OPPOSING strike's
   *  damage is pushed (`PendingDamage.preventAuto`). */
  preventOpposing?: number;
  /** "If the opposing minion has Celerity, he or she can burn N blood to
   *  prevent all damage from this strike" (Stunt Cycle). Stamped on this
   *  strike's damage as `PendingDamage.escapeBlood`. */
  escapeBlood?: number;
  /** "This strike CANNOT BE DODGED" (Dust Up) — a property of the blow,
   *  not of the round. It defeats only the dodge's cancellation of THIS
   *  strike; everything else about the dodge is unchanged.
   *  docs/last-combat-design.md §1 */
  undodgeable?: boolean;
  /** "Strike: steal N blood" — moves N blood/life from the victim to the
   *  striker instead of dealing damage (p. 33); ranged. 0 = not a steal. */
  stealBlood: number;
  /** "…and steal 1 master: Discipline card from the opposing vampire"
   *  (Absorb the Mind). `chosen` is the striker's answer when there's more
   *  than one to take, asked as the strike resolves.
   *  docs/lasombra-design.md §8.7 */
  stealMaster?: { cardId: CardInstanceId; name: string; chosen?: CardInstanceId };
  /** "Strike: burn … a non-wraith retainer on the opposing minion"
   *  (Autonomic Mastery). No damage, and a dodge doesn't protect a retainer
   *  (p. 33). docs/lasombra-design.md §8.7 */
  burnRetainer?: CardInstanceId;
  /** "Combat ends immediately after this strike resolves, unless it is
   *  dodged" (Autonomic Mastery). Not a `combatEnds` strike: it resolves in
   *  the normal order, beside the opposing one [LSJ 20071112].
   *  docs/lasombra-design.md §8.7 */
  endsCombatAfter?: true;
  /** "Strike: put this card on the opposing minion with N counters"
   *  (Touch of Oblivion) — the played card becomes an entry on the
   *  victim when the strike resolves (docs/counter-sinks-design.md). */
  attachToVictim?: {
    cardId: CardInstanceId;
    name: string;
    counters?: number;
    counterSink?: PermanentCounterSink;
    controller: SeatId;
    /** Statics the attached card grants its (unwilling) bearer. */
    statics?: PermanentStatics;
    /** "During their unlock phase, the attached minion burns 1 blood or
     *  life" (Sculpt the Flesh superior) — blood for a vampire, life for
     *  an ally (p. 22). docs/combat-attachments-design.md §1 */
    bearerUnlockBurn?: number;
    /** "…gets -1 strength (AFTER THE CURRENT STRIKE RESOLUTION STEP)"
     *  (Bonecraft): goes on `CombatFrame.strengthAfterStep`. */
    strengthAfterStep?: boolean;
    /** Extra tags the entry carries, so a counter-play clause
     *  (`vulnerableTo`) can find it. */
    tags?: string[];
  };
  /** "For each damage inflicted by this strike (even if prevented), burn
   *  1 counter from this card" (Weighted Walking Stick) — the card whose
   *  counters this strike spends. */
  depletesCard?: CardInstanceId;
  /** "…burn him at the end of combat if this strike has resolved"
   *  (Escaped Mental Patient): when this strike RESOLVES, its striker goes
   *  on the combat frame's `burnAtCombatEnd`. A strike that never resolves
   *  (the other side's strike: combat ends) burns nobody [LSJ 20001127-2].
   *  docs/malkavian-design.md §14.3 */
  burnStrikerAtCombatEnd?: boolean;
  /** After-combat riders this strike queues on its combat frame as it
   *  RESOLVES: a strike that never resolves queues nothing. A dodge drops
   *  only the riders on the dodging minion (`ON_OPPOSING_MINION`, p. 33):
   *  "if the strike is dodged, no blood is burned" (Oubliette by hand
   *  [LSJ 19980526]), while the action still continues (Torrent).
   *  docs/hand-play-design.md §14.13, §14.17.2 */
  ridersOnResolve?: AfterCombatRider[];
  /** "Strike: … WITH FIRST STRIKE" (Quick Jab) — this strike resolves
   *  before a normal one (p. 33). One of three sources, all folded by
   *  `hasFirstStrike`. docs/first-strike-design.md §1 */
  firstStrike?: boolean;
  /** "If more than N damage is inflicted with this strike, IGNORE THE
   *  EXCESS" (Quick Jab) — a ceiling on what the strike inflicts, applied
   *  before the damage packet exists. docs/first-strike-cards-design.md §1 */
  capDamage?: number;
  /** "If THIS STRIKING MINION takes `limit` or more damage this combat, they
   *  go to torpor" (Kraken's Kiss). `taken` counts from the play
   *  [LSJ 20010610], so a first strike that lands before this strike
   *  resolves is in it. The clause is the strike's, so it starts only when
   *  the strike resolves, and moves to `CombatFrame.damageWatch`.
   *  docs/tzimisce-design.md §8.10 */
  torporAfterDamage?: { limit: number; taken: number };
  /** "BURN AFTER USE" (Grenade and friends) — burn `weaponCard` when this
   *  strike RESOLVES. Not when it is chosen: *"does not burn if combat
   *  ends before it resolves"* [LSJ 19981006].
   *  docs/one-shot-weapons-design.md §1 */
  burnWeaponAfterStrike?: boolean;
  /** "…and, AFTER STRIKE RESOLUTION, turn this weapon face down" (Kerrie's
   *  ranged strike): `weaponCard`, once this strike has resolved and all its
   *  damage is handled (`CombatFrame.weaponsToTurnDown`).
   *  docs/laibon-design.md §2, K5 */
  turnsWeaponDown?: true;
  /** "Once each combat, if this weapon is used to strike at close range
   *  and the opponent doesn't dodge the strike, the bearer gets an optional
   *  press this round, only usable to continue combat" (Meat Hook). Latched
   *  per `weaponCard` in `usedThisCombat`. docs/tremere-antitribu-design.md §8 */
  pressOnCloseStrike?: boolean;
  /** "If this weapon is used at close range, the minion with this weapon
   *  takes N damage" (Grenade) — environmental damage on the STRIKER
   *  [LSJ 19970801]. docs/one-shot-weapons-design.md §2 */
  bearerSelfDamage?: {
    amount: number;
    aggravated: boolean;
    /** "…during strike resolution when striking with this gun" (Zip Gun)
     *  — no range condition at all, where Grenade's is close-range only. */
    anyRange?: boolean;
    /** "…but only once each combat" (Zip Gun). Recorded on the frame
     *  rather than counted off `gunUses`, which is incremented at
     *  DECLARATION: a first strike that never resolves would otherwise
     *  spend the one use. docs/armed-mid-combat-design.md §3 */
    oncePerCombat?: boolean;
  };
  /** "RANGED STRIKE: put this card on THIS minion" (Molotov Cocktail) —
   *  `attachToVictim` pointing the other way. It lands where the one-shot
   *  weapon riders do, on the striker's own side of the table, so a dodge
   *  does not cancel it (p. 33) but a combat that ends first does
   *  [ANK 20200203-1]. docs/armed-mid-combat-design.md §2 */
  attachToSelf?: {
    cardId: CardInstanceId;
    name: string;
    controller: SeatId;
    statics?: PermanentStatics;
    tags?: string[];
  };
  /** "Strike: send the opposing vampire to torpor or burn the opposing
   *  ally" (Touch of Oblivion superior) — not damage, so not prevented,
   *  but a dodge cancels it (p. 33). */
  incapacitate?: boolean;
  /** "Strike: send the opposing VAMPIRE to torpor" (Coma): an ally is not
   *  burned. "…and does not unlock as normal during their next unlock
   *  phase" (Coma superior) sets `MinionState.skipNextUnlock`.
   *  docs/malkavian-design.md §10 */
  incapacitateVampireOnly?: boolean;
  /** "Strike: burn the opposing ALLY" (Entombment): a vampire is not sent
   *  to torpor. */
  incapacitateAllyOnly?: boolean;
  incapacitateSkipUnlock?: boolean;
  /** "Send the opposing vampire to torpor. This card is transferred to that
   *  vampire, and he or she doesn't unlock as normal … as long as he or she
   *  remains in torpor" (Rowan Ring): `weaponCard` goes with the vampire
   *  that this strike sends, as a Wooden Stake does (`stakedBy`).
   *  docs/laibon-design.md §2, K5 */
  weaponFollowsVictim?: true;
  /** "Strike: burn equipment" (Heroic Might) — a strike that destroys
   *  rather than damages: it inflicts nothing and burns the named
   *  equipment card on the opposing minion, chosen at strike time so it
   *  rides in the option id. docs/action-attachments-design.md §4 */
  burnEquipment?: CardInstanceId;
  /** "Strike: STEAL weapon" (Fast Hands) — the equipment moves to the
   *  striker instead of leaving play, so it keeps its counters and its lock
   *  state. docs/equipment-stripping-design.md §3 */
  stealEquipment?: CardInstanceId;
  /** "Damage from this strike cannot be prevented by cards requiring
   *  Fortitude [for]" — carried onto the PendingDamage this strike
   *  inflicts. docs/discipline-filtered-design.md §3 */
  noPreventBy?: string[];
  /** "The opposing vampire's strikes with weapons inflict no damage this
   *  round" (Blood Fury, Blood Rage, Soul Burn) — sets
   *  `CombatFrame.weaponDamageNullified` as this strike resolves.
   *  docs/discipline-filtered-design.md §4 */
  nullifiesWeapons?: boolean;
  /**
   * The weapon card this strike came from, when it came from one.
   *
   * `name` was enough while nothing needed to tell two copies apart.
   * Ammo does: it goes on ONE gun ("no more than one ammo card can be
   * used on a gun each combat"), and two minions in the same combat can
   * each carry a .44 Magnum. `isGunStrike` searched by name and took the
   * first match, which is the same bug waiting for a second copy.
   * docs/ammo-design.md §3
   */
  weaponCard?: CardInstanceId;
  /** NO strike: the minion cannot strike this round (One With the Land,
   *  Fast Reaction, a commitment Immortal Grapple defeats). It fills the
   *  slot, and nobody chose it. docs/tzimisce-design.md §8.10 */
  none?: true;
  /** What the card that made this strike gave its player besides the strike
   *  (a press, a maneuver, an additional strike): "if the strike is
   *  canceled, the rest of the effect is also canceled" [RTR 20040501].
   *  docs/tzimisce-design.md §8.10 */
  gifts?: StrikeGifts;
}

/**
 * The frame's per-side credits and bars that a STRIKE CARD can hand out as it
 * is played, read as one record, so that what one card gave is the record
 * after it less the record before (`noteStrikeGifts`). Everything else a
 * strike does rides on the `Strike`, and goes when the strike does.
 */
export interface StrikeGifts {
  presses: number;
  pressesCombat: number;
  pressesContinueOnly: number;
  pressesContinueOnlyRound: number;
  maneuverCredits: number;
  roundManeuvers: number;
  closeManeuvers: number;
  preventHandStrike: number;
  additionalStrikes: number;
  usedLimitedAddl: boolean;
  noAdditionalStrikes: boolean;
  firstStrikeNextRound: boolean;
  forcedAdditionalStrike: StrikeKind | null;
  grantedStrikes: GrantedStrike[];
}

export function strikeGiftsOf(cf: CombatFrame, side: "acting" | "opposing"): StrikeGifts {
  return {
    presses: cf.presses[side],
    pressesCombat: cf.pressesCombat[side],
    pressesContinueOnly: cf.pressesContinueOnly?.[side] ?? 0,
    pressesContinueOnlyRound: cf.pressesContinueOnlyRound?.[side] ?? 0,
    maneuverCredits: cf.maneuverCredits[side],
    roundManeuvers: cf.roundManeuvers?.[side] ?? 0,
    closeManeuvers: cf.closeManeuvers[side],
    preventHandStrike: cf.preventHandStrike?.[side] ?? 0,
    additionalStrikes: cf.additionalStrikes[side],
    usedLimitedAddl: cf.usedLimitedAddl[side],
    noAdditionalStrikes: cf.noAdditionalStrikes?.[side] ?? false,
    firstStrikeNextRound: cf.firstStrikeNextRound?.[side] ?? false,
    forcedAdditionalStrike: cf.forcedAdditionalStrike[side],
    grantedStrikes: [...(cf.grantedStrikes?.[side] ?? [])],
  };
}

/** The strike that `side` just chose is made by the card whose play took the
 *  record: write what the card gave onto the strike, when it gave anything. */
export function noteStrikeGifts(cf: CombatFrame): void {
  const from = cf.strikeGiftsFrom;
  if (!from) return;
  const strike = cf.strikes[from.side];
  if (!strike) return;
  delete cf.strikeGiftsFrom;
  const { before } = from;
  const now = strikeGiftsOf(cf, from.side);
  const gifts: StrikeGifts = {
    presses: now.presses - before.presses,
    pressesCombat: now.pressesCombat - before.pressesCombat,
    pressesContinueOnly: now.pressesContinueOnly - before.pressesContinueOnly,
    pressesContinueOnlyRound: now.pressesContinueOnlyRound - before.pressesContinueOnlyRound,
    maneuverCredits: now.maneuverCredits - before.maneuverCredits,
    roundManeuvers: now.roundManeuvers - before.roundManeuvers,
    closeManeuvers: now.closeManeuvers - before.closeManeuvers,
    preventHandStrike: now.preventHandStrike - before.preventHandStrike,
    additionalStrikes: now.additionalStrikes - before.additionalStrikes,
    usedLimitedAddl: now.usedLimitedAddl && !before.usedLimitedAddl,
    noAdditionalStrikes: now.noAdditionalStrikes && !before.noAdditionalStrikes,
    firstStrikeNextRound: now.firstStrikeNextRound && !before.firstStrikeNextRound,
    forcedAdditionalStrike:
      now.forcedAdditionalStrike === before.forcedAdditionalStrike ? null : now.forcedAdditionalStrike,
    // Only ever added to while a strike is chosen, and at the end.
    grantedStrikes: now.grantedStrikes.slice(before.grantedStrikes.length),
  };
  const gave = Object.values(gifts).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)));
  if (gave) strike.gifts = gifts;
}

/**
 * Cancel `side`'s chosen strike before it resolves, with everything its card
 * gave [RTR 20040501], and leave the slot empty for a new choice. What was
 * paid stays paid (p. 16). A "(limited)" additional strike canceled this way
 * no longer counts against the limit [LSJ 20030224]. An aim card rides "this
 * strike", so it goes too. A commitment to a weapon stays: its bearer's
 * initial strike "cannot be any other" (p. 30).
 * docs/tzimisce-design.md §8.10
 */
export function takeBackStrike(cf: CombatFrame, side: "acting" | "opposing"): void {
  const g = cf.strikes[side]?.gifts;
  cf.strikes[side] = null;
  if (g) {
    const less = (rec: { acting: number; opposing: number } | undefined, n: number): void => {
      if (rec && n !== 0) rec[side] = Math.max(0, rec[side] - n);
    };
    less(cf.presses, g.presses);
    less(cf.pressesCombat, g.pressesCombat);
    less(cf.pressesContinueOnly, g.pressesContinueOnly);
    less(cf.pressesContinueOnlyRound, g.pressesContinueOnlyRound);
    less(cf.maneuverCredits, g.maneuverCredits);
    less(cf.roundManeuvers, g.roundManeuvers);
    less(cf.closeManeuvers, g.closeManeuvers);
    less(cf.preventHandStrike, g.preventHandStrike);
    less(cf.additionalStrikes, g.additionalStrikes);
    if (g.usedLimitedAddl) cf.usedLimitedAddl[side] = false;
    if (g.noAdditionalStrikes && cf.noAdditionalStrikes) cf.noAdditionalStrikes[side] = false;
    if (g.firstStrikeNextRound && cf.firstStrikeNextRound) cf.firstStrikeNextRound[side] = false;
    if (g.forcedAdditionalStrike !== null) cf.forcedAdditionalStrike[side] = null;
    for (const given of g.grantedStrikes) {
      const list = cf.grantedStrikes?.[side] ?? [];
      const at = list.findIndex((x) => JSON.stringify(x) === JSON.stringify(given));
      if (at >= 0) list.splice(at, 1);
    }
  }
  if (cf.aimRiders) cf.aimRiders[side] = [];
  if (cf.aimStrikeBonus) cf.aimStrikeBonus[side] = 0;
  const minion = side === "acting" ? cf.acting : cf.opposing;
  if (cf.aimsThisStrike) cf.aimsThisStrike = cf.aimsThisStrike.filter((id) => id !== minion);
}

export const HAND_STRIKE: Strike = {
  source: "hand",
  name: null,
  handBonus: 0,
  damage: null,
  ranged: false,
  combatEnds: false,
  unlockSelf: false,
  dodge: false,
  aggravated: false,
  stealBlood: 0,
};

/** A minion that cannot strike: a slot filled so that nobody is asked. */
export const NO_STRIKE: Strike = { ...HAND_STRIKE, damage: 0, none: true };

/** The strikes granted to `side` that it may take now: "once each round"
 *  (`eachRound`) is open again when the round isn't the one it was taken in.
 *  docs/tzimisce-design.md §8.10 */
export function openGrants(cf: CombatFrame, side: "acting" | "opposing"): GrantedStrike[] {
  return (cf.grantedStrikes?.[side] ?? []).filter((g) => g.takenInRound !== cf.round);
}

/** A card in play that takes blood or life from one combatant each round
 *  (`CombatFrame.bloodDrains`). */
export interface BloodDrain {
  cardId: CardInstanceId;
  name: string;
  /** The side of the vampire that played it; the other side loses blood. */
  from: "acting" | "opposing";
  amount: number;
  /** Before or after the strikes that steal blood in this resolution, by the
   *  acting minion's controller [LSJ 20020301]. Asked only when the order
   *  changes something, and forgotten once the blood has moved. */
  order?: "before" | "after";
}

/** A strike a minion's own card gives it: fixed ranged damage, or "strike,
 *  ranged: steal N blood or life (becoming blood)", or one that sends to
 *  torpor. docs/lasombra-design.md §8.6 */
export interface OwnStrike {
  damage?: number;
  steal?: number;
  /** "Rabbat may send a vampire to torpor or burn an ally as a strike". It
   *  doesn't say "ranged", so it works only at close range (p. 30).
   *  docs/red-list-design.md §8 */
  torporOrBurn?: true;
  /** "… can burn 1 blood to strike" (Laika), paid as it's chosen. */
  blood?: number;
  /** "Once each round of combat AFTER THE FIRST" (Luca Italicus): 2. */
  fromRound?: number;
  oncePerRound?: true;
}

/** Does this strike reach at long range? The one question for the offer, the
 *  strike as it's made, and what the AI is told. */
export function ownStrikeRanged(s: OwnStrike): boolean {
  return !s.torporOrBurn;
}

/** May `bearer` still take its card's own strike this round? The one
 *  question for the offer and for what reaches at long range. */
export function ownStrikeOpen(
  cf: CombatFrame,
  entry: PermanentInPlay,
  bearer: MinionState,
  s: OwnStrike,
): boolean {
  return (
    bearer.blood >= (s.blood ?? 0) &&
    (cf.range !== "long" || ownStrikeRanged(s)) &&
    cf.round >= (s.fromRound ?? 1) &&
    !(s.oncePerRound && cf.usedThisRound.includes(entry.card.id))
  );
}

/** Has a weapon "usable only once each round" (or combat) been used? By
 *  card instance [ANK 20230316], and whether its strike was its own or a
 *  card's "use a weapon strike" (Projectile, Anticipation). */
export function weaponSpent(
  cf: CombatFrame,
  weapon: CardInstanceId,
  usableOnce: "combat" | "round" | undefined,
): boolean {
  if (usableOnce === undefined) return false;
  return (usableOnce === "combat" ? cf.usedThisCombat : cf.usedThisRound).includes(weapon);
}

/** A second strike that a weapon always has (Kerrie): "Alternatively, inflict
 *  strength ranged damage as a strike and, after strike resolution, turn this
 *  weapon face down". Its damage is the bearer's strength plus `handBonus`,
 *  so the first strike's "+1 damage" isn't in it.
 *  docs/laibon-design.md §2, K5 */
export interface AlternateStrike {
  ranged: boolean;
  handBonus: number;
  turnsDown?: true;
}

/** Can a weapon whose strike sends the opposing vampire to torpor (Rowan
 *  Ring) be used to strike now? "Only usable at close range" [LSJ 19980219],
 *  and an ally is no vampire. The one question for its own strike and for a
 *  card's "use a melee weapon strike". Any other weapon can. */
export function torporWeaponUsable(
  state: GameState,
  cf: CombatFrame,
  side: "acting" | "opposing",
  sendsToTorpor: true | undefined,
): boolean {
  if (!sendsToTorpor) return true;
  const foe = findMinion(state, side === "acting" ? cf.opposing : cf.acting);
  return cf.range === "close" && foe?.kind === "vampire";
}

/** Has `side` a strike that somebody chose and that hasn't resolved? */
export function strikeChosen(cf: CombatFrame, side: "acting" | "opposing"): boolean {
  const strike = cf.strikes[side];
  return strike !== null && strike.none !== true;
}

/**
 * Is this strike a hand strike? The one question for every card that says
 * "hand strike" (Wolf Claws, Hektor, Forearm Block).
 *
 * `source` can't answer it. It says where the damage formula comes from: a
 * card's hand strike has `source: "card"`, Bundi's has `"weapon"`, and the
 * granted dodge, combat-ends, and suppressed strikes are built from
 * `HAND_STRIKE`. docs/brujah-camarilla-design.md §13.3
 */
export function isHandStrike(s: Strike): boolean {
  return (
    s.handStrike === true ||
    (s.source === "hand" && s.damage === null && !s.dodge && !s.combatEnds)
  );
}

/** A dodge that is nothing else, so it inflicts no damage of its own.
 *  Stutter-Step's strike "is both a hand strike and a dodge"
 *  [LSJ 20010919]: `dodge` still protects its minion, and the hand strike
 *  still inflicts. docs/brujah-camarilla-design.md §14.5 */
export function dodgesOnly(s: Strike): boolean {
  return s.dodge && !isHandStrike(s);
}

/**
 * What one ammo card does to the gun it was loaded into
 * (docs/ammo-design.md §4).
 *
 * Every field is "for the remainder of this combat", because that is what
 * all five ammo cards say. Read at INFLICTION — the one chokepoint where
 * a strike becomes pending damage — rather than stamped onto the Strike
 * when the ammo is played: the strike for round 3 does not exist yet when
 * the ammo is loaded in round 1, so stamping would mean writing the same
 * rule at two sites and one of them would learn a case the other did not.
 */
/**
 * The consequence half of an aim card, held until the strike it was
 * played on actually inflicts damage. docs/aim-design.md §2
 *
 * Every field is one printed clause. They live on one record rather than
 * one flag each because all five aim cards share the same trigger, and a
 * trigger written five times is a trigger that will one day be written
 * four times.
 */
export interface AimRider {
  cardName: string;
  cardId: CardInstanceId;
  /** Who played it — the seat that answers any choice the rider raises. */
  seat: SeatId;
  /** "They take +N damage from this strike" (Target Vitals). */
  damage?: number;
  /** "…they cannot press this round" (Target Vitals, Target Head). */
  barPress?: boolean;
  /** "…cannot use any additional strikes … this round" (Target Head). */
  barAdditionalStrikes?: boolean;
  /** "…and you may set the range for the next round" (Target Head). */
  setRangeNextRound?: boolean;
  /** "…he or she gets -N strength this action" (Target Hand). */
  strengthPenalty?: number;
  /** "…and you may destroy a weapon he or she has" (Target Hand). */
  destroyWeapon?: boolean;
  /** "…may use maneuvers or presses only if they require …" (Target Leg). */
  moveDisciplines?: string[];
}

export interface AmmoLoad {
  /** The ammo card itself, for the log and for the one-per-gun rule. */
  cardId: CardInstanceId;
  name: string;
  /** Glaser's "not usable the first time the gun is used in a given
   *  combat" — a LOAD-TIME gate rather than an effect, carried on the
   *  load so the hand path and Magazine read it off one object rather
   *  than each keeping their own copy.
   *  docs/before-range-attachments-design.md §4 */
  minGunUses?: number;
  /**
   * Added to the gun's damage, in the SAME properties as the base damage
   * ("additional damage inherits all of the properties of the base
   * damage", [TOM 19960225]). Manstopper +1, Glaser +2.
   */
  damage?: number;
  /** Scattershot: "+2 damage at close range and -2 damage at long range".
   *  Replaces `damage` when the range matches. */
  damageByRange?: { close: number; long: number };
  /**
   * A SEPARATE aggravated component (Dragon's Breath Rounds).
   *
   * Not `damage` plus an aggravated flag: [LSJ 20030419-2] says it "does
   * not make the gun base damage aggravated", so a 2R gun with Dragon's
   * Breath inflicts 2 normal AND 2 aggravated — two pending damages,
   * which `resolveStrikes` already sorts normal-before-aggravated (p. 34).
   */
  aggravatedDamage?: number;
  /** Dragon's Breath: "burn the gun after strike resolution". Not burned
   *  if combat ends before the strike resolves ([LSJ 19981006]), which
   *  falls out of doing it at infliction. */
  burnGunAfterStrike?: boolean;
  /** Caseless Rounds: "once each round when the bearer strikes with this
   *  gun, the bearer gets an optional additional strike (limited), only
   *  usable to strike with this gun" — the AK-47 rider, from a card. */
  additionalStrikeSelf?: boolean;
  /** Caseless is "once each round"; this is the round it last fired in,
   *  so a gun struck twice in one round grants one extra strike. */
  additionalStrikeRound?: number;
}

/** The combat-long credit pools that equipment adds to as combat begins. */
export type EquipmentCreditPool = "maneuverCredits" | "pressesCombat" | "pressesContinueOnly";

/** A maneuver that a combatant may buy with blood, once a round. */
export interface PaidManeuver {
  blood: number;
  name: string;
  /** The round it was last used in. */
  usedIn?: number;
  /** "Once THIS round" (Quick Meld): the one round it can be used in. */
  onlyRound?: number;
  /** "Once each COMBAT" (Juggler): what using it adds to `usedThisCombat`.
   *  Read off the minion each time, so never stored on the frame. */
  perCombat?: string;
}

export interface CombatFrame {
  kind: "combat";
  acting: MinionId;
  actingSeat: SeatId;
  opposing: MinionId;
  opposingSeat: SeatId;
  /** True when this combat arose from a successful block (the `opposing`
   *  minion is the blocker) — Cats' Guidance / Forced Vigilance's "a vampire
   *  who has blocked" post-block-resolution window keys off this. */
  fromBlock: boolean;
  /** The minion whose successful ACTION entered this combat — the actor of
   *  a rush, even when the roles are inverted (Deep Song superior makes the
   *  target the acting minion). Absent for a block and for a combat a card
   *  queued. Bravo reads it. docs/archetypes-design.md §7 */
  rushBy?: MinionId;
  /** Combatants that left the ready region DURING this combat, burned or
   *  sent straight to torpor, in order. Written at the one combat-leave
   *  site, so a frame-scoped answer dies with the frame. `by` is the
   *  combatant whose strike did it, or null for anything else (a
   *  retainer, environmental damage, a card) — Sociopath pays only for
   *  its own vampire's (owner ruling 2026-10-23). docs/archetypes-design.md §7 */
  leftReady?: { minion: MinionId; by: MinionId | null }[];
  /** What each combatant was when combat began, so "the opposing vampire"
   *  can still be asked of one burned since (Taste of Vitae, playable
   *  against a burned vampire [LSJ 20031201-2] but never an ally
   *  [PIB 20121028]). Optional: older saves and fixtures lack it. */
  kinds?: { acting: MinionState["kind"]; opposing: MinionState["kind"] };
  round: number;
  step: CombatStep;
  range: Range;
  /** Alternation protocol for maneuvers/presses: "cannot play two in a
   *  row"; two consecutive declines settle the step (p. 29, p. 32). */
  awaiting: "acting" | "opposing";
  declines: number;
  strikes: { acting: Strike | null; opposing: Strike | null };
  /** `side`'s credits and bars before the strike card it's playing, until
   *  the strike is chosen (`noteStrikeGifts`). OPTIONAL: an older frame has
   *  none. docs/tzimisce-design.md §8.10 */
  strikeGiftsFrom?: { side: "acting" | "opposing"; before: StrikeGifts };
  /** The strike of a strike card played for its maneuver in the determine
   *  range step: "effectively choosing their strike as well" (p. 29). It
   *  waits here, with `committedStrike` naming its card, until the minion's
   *  turn to choose. OPTIONAL: most rounds have none.
   *  docs/lasombra-design.md §8.5 */
  heldStrike?: { acting?: Strike; opposing?: Strike };
  /** "If the opposing minion's strike successfully inflicts any damage on
   *  THIS minion this round, the opposing minion gets an optional press"
   *  (Backstep). One entry per card played, spent when the damage lands.
   *  `round` is carried so a rider installed in round 2 cannot pay out in
   *  round 3 — press credits reset each round, but the RIDER would not.
   *  docs/cancel-in-combat-design.md §4 */
  pressIfDamaged?: Array<{ minion: MinionId; round: number }>;
  /** Weapons whose "the bearer takes N damage, ONLY ONCE EACH COMBAT"
   *  rider has already fired (Zip Gun). Keyed on the card instance, like
   *  `weapon.usableOnce`: two Zip Guns are two separate riders.
   *  docs/armed-mid-combat-design.md §3 */
  bearerSelfDamageDone?: CardInstanceId[];
  /** "normal" = the round's first strike pair; "additional" = an extra
   *  strike sub-round where only minions with additional strikes strike
   *  (p. 32). */
  strikeRound: "normal" | "additional";
  /** Pending additional strikes granted this round (Blur etc.) — each is
   *  performed in an "additional" sub-round, then decremented. */
  additionalStrikes: { acting: number; opposing: number };
  /** "1 ADDITIONAL STRIKE: DODGE" (Wind Dance superior) — the extra
   *  sub-round's strike is not a free choice, it is the strike the card
   *  names. Held per side and consumed with the additional strike it
   *  belongs to; while set, the `chooseStrike` step offers that strike
   *  and nothing else, so nothing has to enforce it again at resolution.
   *
   *  Distinct from `grantedStrikes`, which ADDS an option to an ordinary
   *  choice (Treasured Samadji's "can strike: dodge"). This one REPLACES
   *  the choice (docs/ledger-closeout.md §3). */
  forcedAdditionalStrike: { acting: StrikeKind | null; opposing: StrikeKind | null };
  /** "A minion cannot use more than one card or effect to gain additional
   *  strikes per round" (p. 32) — the "(limited)" source is spent. */
  usedLimitedAddl: { acting: boolean; opposing: boolean };
  /** "Gets a strength of N this combat" (Torn Signpost) — frame-local so
   *  it reverts automatically when combat ends. */
  strengthOverride: { acting: number | null; opposing: number | null };
  /** "This combat, you get +1 hand size" (Rage of Apedemak). Frame-local
   *  for the same reason as `strengthOverride`, and the expiry runs where
   *  `notifyCombatEnded` does — after the pop, at the engine's single
   *  `CombatEnded` site. docs/temporary-hand-size-design.md §3 */
  handSizeBonus?: HandSizeGrant[];
  /** "The opposing minion's controller plays with an open hand for the
   *  remainder of combat" (Aura Reading) — seats whose hands are open to
   *  the whole table while this frame lives. Read by `openHandsFor`.
   *  docs/tremere-antitribu-design.md §8 */
  openHands?: SeatId[];
  /** Additive "gets +N strength this combat" (Form of the Wolf) — stacks
   *  on top of the printed strength or the override, whole-combat scope. */
  strengthBonus: { acting: number; opposing: number };
  /** "THIS ROUND, this vampire gets +1 strength" (Obedient Flesh) — reset
   *  when a new round begins, unlike strengthBonus. */
  strengthBonusRound: { acting: number; opposing: number };
  /** "Damage from this vampire's hand strikes is aggravated this round"
   *  (Claws of the Dead, Wolf Claws) — per-round, reset each round. */
  handStrikesAggravated: { acting: boolean; opposing: boolean };
  /**
   * "This vampire treats aggravated damage as normal damage for the
   * remainder of this round" (Skin of Night) — the MINIONS doing the
   * treating, reset each round beside `handStrikesAggravated`.
   *
   * Keyed by minion rather than by side, unlike its neighbours: a
   * retainer takes damage in the same window as the vampire it is on, and
   * a side-keyed flag would convert the retainer's damage too.
   * docs/armour-design.md §3
   */
  aggravatedAsNormalRound?: MinionId[];
  /**
   * "This vampire's strikes may not be dodged THIS ROUND" (Sanguinary Wind) —
   * per side, reset each round. The round-scoped sibling of
   * `PermanentStatics.strikesUndodgeable` and of `Strike.undodgeable`, and the
   * third source the one read in `resolveStrikes` now folds together.
   *
   * It does NOT stop the opponent choosing a dodge — "the dodge just has no
   * effect" [LSJ 20030902-2] — which is exactly what the existing read does.
   * docs/round-sequencing-design.md §3
   */
  strikesUndodgeableRound?: { acting: boolean; opposing: boolean };
  /**
   * "Instead, the OPPOSING minion chooses his or her strike first" (Rapid
   * Thought superior) — the acting minion chooses first by default (p. 30),
   * and this flips it for the round.
   * docs/round-sequencing-design.md §2
   */
  opposingChoosesFirst?: boolean;
  /**
   * "…and IF ANOTHER ROUND of combat starts, you get +2 hand size for the
   * remainder of combat" (Relentless Pursuit superior) — owed to a seat, paid
   * at the round boundary. The grant itself is the ordinary combat-frame
   * `handSizeBonus`; what is deferred is only whether it happens.
   * docs/round-sequencing-design.md §4
   */
  handSizeOnNextRound?: { seat: SeatId; amount: number }[];
  /**
   * "For the remainder of this COMBAT, this vampire's hand damage is
   * aggravated" (Bone Spur superior) — the combat-long sibling of
   * `handStrikesAggravated`, which is reset every round. Two fields rather
   * than one with a scope, the `firstStrikeRound` / `firstStrikeNextRound`
   * precedent: the round boundary clears one and not the other.
   * docs/aggravated-damage-design.md §2
   */
  handStrikesAggravatedCombat?: { acting: boolean; opposing: boolean };
  /** "…that minion's initial strike this round gets FIRST STRIKE"
   *  (Haymaker, Forearm Block's next-round clause) — a round-scoped
   *  grant, reset with the rest of the round's riders. The other two
   *  sources are the strike itself and a static on the minion.
   *  docs/first-strike-design.md §1 */
  firstStrikeRound?: { acting: boolean; opposing: boolean };
  /** "If ANOTHER ROUND of combat occurs, this minion gets first strike on
   *  their initial strike THAT round" (Forearm Block) — promoted into
   *  `firstStrikeRound` at the round boundary, after that field is
   *  cleared. docs/first-strike-cards-design.md §2 */
  firstStrikeNextRound?: { acting: boolean; opposing: boolean };
  /** "Prevent N damage from the opposing minion's NEXT HAND STRIKE this
   *  round" (Forearm Block) — points held against hand-strike damage
   *  aimed at this side. Spent by the first hand strike they meet, and
   *  whatever is left is LOST rather than carried on: the card does not
   *  say "can prevent" [ANK 20200318].
   *  docs/first-strike-cards-design.md §2 */
  preventHandStrike?: { acting: number; opposing: number };
  /** "This minion's INITIAL STRIKE this round will be strike: hand strike
   *  at +N damage" (Haymaker) — the strike is not a choice this round,
   *  and the number is the bonus. The normal-round twin of
   *  `forcedAdditionalStrike`. docs/first-strike-cards-design.md §3 */
  forcedHandStrike?: { acting: number | null; opposing: number | null };
  /** "If either minion inflicts MORE DAMAGE than the other this round,
   *  that minion gets an optional press this round" (Haymaker) — settled
   *  as the round leaves damage resolution, which is the first moment
   *  both totals are final. docs/first-strike-cards-design.md §3 */
  pressToBiggerHitter?: boolean;
  /** Set while ONE side's first strike is resolving, naming the side
   *  whose ordinary strike has not been resolved yet. The round's second
   *  half is picked up when that damage has finished, which is the only
   *  moment the engine knows whether the second striker is still there.
   *  docs/first-strike-design.md §2 */
  pendingSecondStrike?: "acting" | "opposing" | null;
  /** Combatants already offered to the `combat.goingToTorpor` step in this
   *  combat, so the step opens once per vampire going down and not again
   *  after everyone passed. docs/commons-design.md §4.1 */
  torporAsked?: MinionId[];
  /** Where the combat was when the going-to-torpor step opened: the step
   *  and the order of its cycle, restored when the step closes. */
  torporReturn?: { step: CombatStep; order: SeatId[] };
  /** Vampires whose torpor waits for the end of THIS combat (Undead
   *  Persistence: "will not go to torpor until combat ends"). */
  persisting?: MinionId[];
  /** Rounds of this combat in a row that ended with no card played by a
   *  combatant's controller (Undead Persistence: "if three rounds of combat
   *  pass with no cards played, combat ends"). */
  quietRounds?: number;
  /** A combatant's controller played a card this round. */
  cardPlayedThisRound?: boolean;
  /** Rötschreck ended this combat on this vampire: at the combat's end it
   *  is locked and sent to torpor. */
  rotschreck?: MinionId | null;
  /** "All damage inflicted on vampires during the resulting combat is
   *  aggravated" (Dawn Operation). Unlike `handStrikesAggravated` this is
   *  combat-scoped (never reset per round), covers BOTH sides, and applies
   *  to every source of damage rather than only hand strikes. Read in
   *  exactly one place: `pushPendingDamage`. */
  allDamageAggravated?: boolean;
  /** The impulse cycle for the CURRENT pending-damage item's prevention
   *  window. Damage resolution used to ask only the victim's controller,
   *  which made "prevent damage to a minion in combat" unplayable by a
   *  minion not in the combat — and p. 28 says ANY Methuselah's minions
   *  may play those cards. Rebuilt per damage item, victim's controller
   *  first (p. 31). docs/outside-combat-design.md */
  damageCycle?: ImpulseCycle;
  /** `pendingDamage.length` when `damageCycle` was built. Prevention can
   *  REMOVE the item at the head, which silently promotes the next one —
   *  and reusing the old cycle for it would skip that victim's prevention
   *  window entirely. Comparing lengths rebuilds the cycle whenever the
   *  head changes, without needing object identity to survive a reload. */
  damageCycleLen?: number;
  /** "Neither combatant can strike during this round" (One With the Land) —
   *  the round number in which strikes are suppressed, else null. */
  suppressStrikesRound: number | null;
  /** "The first round of this new combat, the acting minion cannot strike"
   *  (Fast Reaction) — ONE combatant, by minion, so the side it sits on
   *  never has to be remembered. Its strike is fixed to a no-op, as
   *  `suppressStrikesRound` does for both. */
  strikeBarred?: { minion: MinionId; round: number };
  /** Press credits granted by cards this round, spendable in the press
   *  step to continue — or to cancel a press to continue (p. 32). */
  presses: { acting: number; opposing: number };
  /** "1 optional press each combat" credits (retainer statics): granted at
   *  combat start, persist across rounds until spent. */
  pressesCombat: { acting: number; opposing: number };
  /** "1 optional maneuver during that combat" credits (rush riders):
   *  persist across rounds until spent, usable in the range step. */
  maneuverCredits: { acting: number; opposing: number };
  /** How many of the unspent credits in each pool came from equipment. The
   *  pools count them too, so read a pool through `usableCredits` and spend
   *  from it through `spendCredit`. OPTIONAL: absent when no equipment gave
   *  any, and in a frame saved before this field.
   *  docs/anarchs-design.md §8.7 */
  equipmentCredits?: {
    acting: Partial<Record<EquipmentCreditPool, number>>;
    opposing: Partial<Record<EquipmentCreditPool, number>>;
  };
  /** How many of the `equipmentCredits` came from WEAPONS, which a minion
   *  opposing Count Germaine can't use. Absent when no weapon gave any.
   *  docs/red-list-design.md §8 */
  weaponCredits?: {
    acting: Partial<Record<EquipmentCreditPool, number>>;
    opposing: Partial<Record<EquipmentCreditPool, number>>;
  };
  /** "This round, this vampire gets 1 optional maneuver, ONLY usable to
   *  get to close range" (Angel's Gift). Its own counter because
   *  `maneuverCredits` is combat-long and unrestricted: this one is reset
   *  each round beside `handStrikesAggravated` and offered only at long
   *  range. It carries both restrictions because the one card that grants
   *  it carries both (docs/play-from-hand-design.md §8). */
  closeManeuvers: { acting: number; opposing: number };
  /** A maneuver good for THIS ROUND only, with no direction restriction:
   *  "an optional maneuver during the first round of the resulting combat"
   *  (Alacrity superior), and "lock to give a Brujah antitribu you control
   *  a maneuver" (Survivalist) — p. 29: a maneuver a card gives is used in
   *  the round it is given. Cleared at the round boundary beside
   *  `closeManeuvers`, and spent after a legal close-only credit and
   *  before a combat-long one. docs/brujah-antitribu-design.md §9.3
   *  OPTIONAL: a combat frame saved before 0.13.14 has none, so every
   *  reader treats a missing record as zero. */
  roundManeuvers?: { acting: number; opposing: number };
  /** "1 optional maneuver OR press during the resulting combat" (Mind
   *  Tricks superior): ONE combat-long credit, offered in both the range
   *  step and the press step, and spent LAST of every maneuver or press
   *  credit, so a narrower credit pays first. OPTIONAL: a frame saved
   *  before 0.13.29 has none. docs/malkavian-design.md §14.1 */
  maneuverOrPress?: { acting: number; opposing: number };
  /** Minions to burn at the end of this combat because a strike of theirs
   *  carrying `burnStrikerAtCombatEnd` resolved (Escaped Mental Patient).
   *  Burned beside Blood Brother Ambush's one-fight allies. OPTIONAL: a
   *  frame saved before 0.13.29 has none. docs/malkavian-design.md §14.3 */
  burnAtCombatEnd?: MinionId[];
  /** Vampires that get -1 capacity as this combat ends (Violet Tremain),
   *  each at most once. OPTIONAL: an older frame has none.
   *  docs/tzimisce-design.md §8.6 */
  capacityLossAtEnd?: MinionId[];
  /** Cards that a strike put on a combatant during THIS strike resolution
   *  step, and whose strength change waits for the step to end: "The
   *  attached minion gets -1 strength (after the current strike resolution
   *  step)" (Bonecraft). `combatStrength` ignores them; the step's end
   *  clears the list. OPTIONAL: an older frame has none.
   *  docs/tzimisce-design.md §8.6 */
  strengthAfterStep?: CardInstanceId[];
  /** "…can prevent 1 damage during the FIRST ROUND of the resulting
   *  combat" (Precognition). Spent before `preventCredits`, being the
   *  use-it-or-lose-it pool — the rule `closeManeuvers` follows.
   *  docs/blocker-riders-design.md §3 */
  preventCreditsFirstRound: { acting: number; opposing: number };
  /** "They can burn N blood to unlock after block resolution" (Truth in
   *  Darkness) — an offer to that side while combat runs; 0 means none. */
  unlockForBlood: { acting: number; opposing: number };
  /** "…they can strike: combat ends during the first round" (Night
   *  Terrors) — a strike granted by a rider rather than by a card. */
  grantedCombatEnds: { acting: boolean; opposing: boolean };
  /** "…can choose to cancel the resulting combat" (Stone Travel): the card
   *  that said so. Asked of the acting side in the combat's first window.
   *  OPTIONAL: only a combat that a block began can have one. */
  actorMayCancel?: string;
  /** SPECIFIED strikes a card has granted, offered in the `chooseStrike`
   *  step and SPENT when taken: "1 additional ranged strike: burn weapon"
   *  (Voracious Vermin), "once each combat, this Ravnos can strike:
   *  dodge" (Treasured Samadji). A free additional strike would be a hand
   *  strike, because nothing else would ever offer these.
   *
   *  `grantedCombatEnds` is deliberately NOT folded in here: it is read
   *  at four sites with two conditions attached, so it stays a boolean
   *  meaning one specific thing (docs/weapon-riders-design.md §1).
   *  Optional, so existing fixtures are untouched. */
  grantedStrikes?: { acting: GrantedStrike[]; opposing: GrantedStrike[] };
  /** Blood a combatant actually BURNED to mend damage this round — not
   *  the damage INFLICTED, which `damageTakenThisRound` holds. The two
   *  come apart for a vampire who goes to torpor with too little blood,
   *  and for an ally (which burns life, not blood), which is why Taste
   *  of Vitae needs its own tally. docs/last-combat-design.md §2 */
  bloodLostThisRound?: { acting: number; opposing: number };
  /** "1 optional press, ONLY USABLE TO CONTINUE COMBAT, each combat"
   *  (Righteous Blade) — a third credit pool beside `presses` and
   *  `pressesCombat`, offered only for `press:continue` and SPENT FIRST,
   *  the `closeManeuvers` rule. docs/weapon-riders-design.md §4 */
  pressesContinueOnly?: { acting: number; opposing: number };
  /** "That vampire may end combat before range is chosen during the first
   *  round" (Monomancy) — the rush's TARGET is offered it, from a card that
   *  is not in play. `taken` is what the card's outcome reads: only this
   *  offer attaches the card [RTR 20020501]. docs/hand-rush-design.md §4.4 */
  opposingMayEnd?: { minion: MinionId; cardName: string; cardId: CardInstanceId; taken: boolean };
  /** The sides that have spent "1 press (MANDATORY), only usable to
   *  continue combat during the first round" (Talbot's Chainsaw). Whether
   *  the press is still OWED is derived on every read
   *  (`mandatoryPressOwed`); only the spending is recorded, because a press
   *  to end can cancel it (p. 30) and the bearer is then asked again.
   *  docs/equipment-rush-design.md §3 */
  mandatoryPressSpent?: Array<"acting" | "opposing">;
  /** The mirror: "1 optional press each combat, ONLY USABLE TO END
   *  COMBAT" (Qetu) — offered only for `press:end` and spent first there,
   *  by the same "most restricted credit first" rule.
   *  docs/mummies-design.md §1 */
  pressesEndOnly?: { acting: number; opposing: number };
  /** "…with an optional press ONLY USABLE TO CONTINUE combat" from a STRIKE
   *  (Mighty Grapple superior): continue-only like `pressesContinueOnly`,
   *  round-scoped like `presses` — "the optional press can only be used
   *  during the current round" [TOM 19960521]. Spent before any other
   *  continue credit. docs/commons-design.md §2 */
  pressesContinueOnlyRound?: { acting: number; opposing: number };
  /** "Strikes that are not hand strikes cannot be used this round (BY
   *  EITHER COMBATANT)" (Immortal Grapple) — a single boolean rather
   *  than the usual per-side pair, because reaching both combatants is
   *  what the card is. Round-scoped; gates OPTIONS.
   *  docs/round-end-design.md §2 */
  handStrikesOnly?: boolean;
  /** "If another round of combat occurs, that round is at close range
   *  (skip the determine range step for that round)" (Immortal Grapple
   *  superior). The boundary already forces close range; at the new round
   *  this becomes `rangeSetThisRound`, so the round still opens at Before
   *  Range [ANK 20180720] and skips only Determine Range. */
  skipRangeNextRound?: boolean;
  /** An effect has SET this round's range (High Ground's flight mode,
   *  Sniper Rifle, Omael Kuman, Target Head's choice, Immortal Grapple
   *  superior, the hand `range` tool). "Once the range is set, no other
   *  effect can be used to reset the range that round, but other pre-range
   *  effects can be played afterwards. Skip the Determine Range step for
   *  that round" [RTR 19970630] [ANK 20180720]: Before Range goes on, then
   *  `settleCombat` goes straight to Before Strikes; and "that effect has
   *  priority" [PIB 20120214], so every set-the-range option asks
   *  `rangeAlreadySet`. Written by `setCombatRange`, cleared by the
   *  new-round reset. Hand play §14.17.5. */
  rangeSetThisRound?: boolean;
  /**
   * "THE STRIKE DOES +N DAMAGE" (Target Head) — added to the strike's own
   * damage, which is NOT the same question as `aimBonus`.
   *
   * `aimBonus` is "if any damage is successfully inflicted, they take +N
   * FROM THIS STRIKE": it rides an item that already survived prevention.
   * This one is part of what the strike deals, so it is added where the
   * ammo bonus is and prevention eats it like any other damage. Two
   * fields because the cards ask two different questions; conflating them
   * would make Target Head's bonus unpreventable.
   * docs/aim-design.md §3
   */
  aimStrikeBonus?: { acting: number; opposing: number };
  /**
   * The deferred half of an aim card: "IF ANY DAMAGE FROM THIS STRIKE IS
   * SUCCESSFULLY INFLICTED on the opposing minion, …".
   *
   * Keyed by the side that PLAYED the aim; fired at the damage chokepoint
   * the first time that side's strike actually puts damage on the other
   * combatant, and spent when it fires. [RTR 19960221]: an aim "can be
   * played on a strike that does no damage, even a dodge or a combat
   * ends, but has no effect in that case" — which is only true if the
   * payload waits for the damage rather than applying at play time.
   * docs/aim-design.md §2
   */
  aimRiders?: { acting: AimRider[]; opposing: AimRider[] };
  /** "…cannot use any ADDITIONAL STRIKES or presses this round" (Target
   *  Head), and Stutter-Step superior's own vampire. Keyed by the BARRED
   *  side, round-scoped. [LSJ 20011214-5]: the minion cannot even play a card that provides an additional strike,
   *  so this gates options as well as grants. */
  noAdditionalStrikes?: { acting: boolean; opposing: boolean };
  /**
   * "…may use maneuvers or presses only if they REQUIRE Obfuscate, Blood
   * Sorcery or Flight this action" (Target Leg). The allowed discipline
   * abbreviations, keyed by the restricted side.
   *
   * ACTION-scoped, so unlike almost everything else on the frame it is
   * NOT cleared at the round boundary — and the frame dies with the
   * action, which is what makes that safe.
   */
  moveDisciplines?: { acting: string[] | null; opposing: string[] | null };
  /**
   * "…and you may SET THE RANGE for the next round" (Target Head), earned
   * but not yet asked.
   *
   * The question cannot be asked when the rider fires: damage resolution
   * comes BEFORE the press step, so at that moment nobody knows whether
   * there is a next round to set the range for. It is asked at the round
   * boundary instead, where `willContinue` is settled — and answering it
   * skips that round's determine-range step [RTR 19970630].
   */
  pendingSetRange?: Array<{ seat: SeatId; cardName: string; cardId: CardInstanceId }>;
  /** "A minion can play only one AIM each strike" — a per-KEYWORD limit,
   *  where `combatLimit` counts by card name. Cleared whenever a strike
   *  slot is filled or a new sub-round begins. */
  aimsThisStrike?: MinionId[];
  /** Strike NAMES whose resolution burned a combatant this combat
   *  (Sword of the Archangel's "if the opposing vampire is burned during
   *  this weapon's strike resolution"). Written at the one chokepoint for
   *  damage actually inflicted; the name is enough, since a weapon's
   *  strike carries its card's name. docs/weapon-riders-design.md §6 */
  burnedByStrike?: string[];
  /** Damage each Wooden Stake has inflicted on each vampire this combat,
   *  after prevention, keyed `<card>:<vampire>` ("more than 1 damage … by
   *  this weapon in a given combat"). Added up at the chokepoint for
   *  damage that lands. docs/brujah-antitribu-design.md §10.4 */
  stakeDamage?: Record<string, number>;
  /** Minions that a total of damage is about to send to torpor, once all the
   *  damage of this strike resolution is handled (p. 31). `card` is a Wooden
   *  Stake, which goes with its victim; Kraken's Kiss leaves nothing. */
  stakeVictims?: Array<{ card?: CardInstanceId; minion: MinionId; by: MinionId | null }>;
  /** Weapons to burn once all the damage of this strike resolution is handled
   *  (`PendingDamage.burnsIfPreventedBy`). */
  weaponsToBurn?: CardInstanceId[];
  /** Weapons to turn face down at that same moment
   *  (`Strike.turnsWeaponDown`). */
  weaponsToTurnDown?: CardInstanceId[];
  /** "If this striking minion takes 4 or more damage this combat, they go to
   *  torpor" (Kraken's Kiss): one entry for each such strike that resolved.
   *  OPTIONAL: an older frame has none. docs/tzimisce-design.md §8.10 */
  damageWatch?: Array<{ minion: MinionId; limit: number; taken: number }>;
  /** The mirror: "the opposing minion CANNOT strike: combat ends during
   *  the first round of that combat" (Hunter's Mark superior). Keyed by
   *  the side that is BARRED; a gate on options, checked beside
   *  `PermanentStatics.opposingCannotCombatEnds`, which says the same
   *  thing from a card in play. docs/rush-outcome-design.md §5 */
  noCombatEndsFirstRound: { acting: boolean; opposing: boolean };
  /** "Can prevent N damage during the resulting combat" (Beast Meld) — a
   *  credit spent in the damage-resolution step, unlike a prevention card,
   *  which resolves on the spot. Persists across rounds until spent. */
  preventCredits: { acting: number; opposing: number };
  /**
   * The ROUND-scoped prevention pool — `combatCredits.prevent` (Obedient
   * Flesh, Bear's Skin basic, Unflinching Persistence superior), which its
   * own spec has always been documented as "this round only" while the code
   * put it in the combat-long pool above.
   *
   * One entry per prevention POINT, and each entry carries the disciplines
   * its granting mode required, because "this damage cannot be prevented by
   * cards requiring Fortitude" (Blood Fury, Soul Burn) has to be answerable
   * about a credit. A bare count cannot answer it — which is the deviation
   * `tests/cards/discipline-filtered.test.ts` recorded, and which
   * Unflinching Persistence ([for], grants a credit) is the first card to
   * break. docs/armour-design.md §4
   */
  preventCreditsRound?: { acting: string[][]; opposing: string[][] };
  /** "This combat, this vampire can prevent N damage EACH ROUND" (Bear's
   *  Skin superior, Tranquility Shield) — a RATE, not a pool: granted
   *  once, never reset, and refreshed every round by zeroing
   *  `preventPerRoundUsed`. Neither `preventCredits` (a combat-long pool)
   *  nor `preventCreditsFirstRound` (a round-1 pool) can express it.
   *  docs/round-recurring-combat-design.md §2 */
  preventPerRound: { acting: number; opposing: number };
  /** How much of that rate has been spent this round — reset at the round
   *  boundary beside `handStrikesAggravated`. */
  preventPerRoundUsed: { acting: number; opposing: number };
  /** What the card behind each point of that rate required, one entry a
   *  point, spent in order: Poker asks whether a Fortitude card prevented its
   *  damage. OPTIONAL: an older frame has none. */
  preventPerRoundBy?: { acting: string[][]; opposing: string[][] };
  /** "This combat, <X> takes N damage each round" (Carrion Crows, Weather
   *  Control). docs/round-recurring-combat-design.md §3 */
  roundDamage: CombatRoundDamageRider[];
  /** "Move 1 blood or life from the opposing minion to this card … each
   *  round this combat during normal strike resolution" (Darkness Within).
   *  docs/lasombra-design.md §8.7 */
  bloodDrains?: BloodDrain[];
  /** A strike that ends combat after it resolves has resolved undodged
   *  (`Strike.endsCombatAfter`): the combat ends once the damage of this
   *  resolution is dealt. */
  endsAfterStrikes?: true;
  /** "If a damage is successfully inflicted on this vampire in a given
   *  round, any ADDITIONAL damage inflicted on them in the same round is
   *  automatically prevented" (Flesh of Marble) — "nonAgg" at [pro],
   *  where aggravated damage is exempt, "all" at [PRO], which prints the
   *  exception away. docs/round-recurring-combat-design.md §5 */
  autoPreventAfterFirst: {
    acting: "nonAgg" | "all" | null;
    opposing: "nonAgg" | "all" | null;
  };
  /** Damage points actually APPLIED to each combatant this round — the
   *  input `autoPreventAfterFirst` reads ("successfully inflicted", not
   *  merely queued). Reset at the round boundary. */
  damageTakenThisRound: { acting: number; opposing: number };
  /** The same count for the round before this one (Ecstatic Agony). None in
   *  the first round. docs/anarchs-design.md §8.6 */
  damageTakenLastRound?: { acting: number; opposing: number };
  /** "This combat, frenzy cards cannot be used on this vampire"
   *  (Tranquility Shield) — a gate on OPTIONS: a frenzy mode is not
   *  offered when the combatant it would be used on is immune.
   *  docs/round-recurring-combat-design.md §6 */
  frenzyImmune: { acting: boolean; opposing: boolean };
  /** The flags in `restrict[side]` were set by a FRENZY card. Provenance,
   *  not an undo log: "cancel the effects of frenzy cards already used on
   *  this vampire" removes exactly what a frenzy card put there, and this
   *  plus `PlayCostMod.fromFrenzy` is everything a frenzy card in the V5
   *  pool can aim at the other combatant. */
  frenzyRestrict: { acting: boolean; opposing: boolean };
  /** Combat-long strength a FRENZY card gave this side (Drawing Out the
   *  Beast's "+1 strength" on the opposing vampire) — the third kind of
   *  provenance beside `frenzyRestrict` and `PlayCostMod.fromFrenzy`, so
   *  Tranquility Shield takes back exactly that much.
   *  docs/commons-design.md §2 */
  frenzyStrength?: { acting: number; opposing: number };
  /** `handStrikesAggravatedCombat` from a FRENZY card (Devil-Channel:
   *  Hands): a field of its own, so Tranquility Shield takes this away and
   *  leaves what Bone Spur gave. docs/laibon-design.md §8, K3 */
  frenzyHandsAggravated?: { acting: boolean; opposing: boolean };
  /** How many of this round's `presses` came from a FRENZY card
   *  (Devil-Channel: Hands superior). Reset with them at the round
   *  boundary. */
  frenzyPresses?: { acting: number; opposing: number };
  /** The Traps in play for THIS combat. Each burns 1 counter in every
   *  press step to provide a press to continue, goes back to 3 whenever a
   *  combatant's controller plays a card, and burns when combat ends.
   *  docs/commons-design.md §2 */
  traps?: CardInstanceId[];
  /** "In this round, that vampire cannot use equipment and cannot use
   *  presses to end combat. This round has a press, only usable to continue
   *  combat" (Frenzy): one for each copy played, on the side of the chosen
   *  vampire, gone at the round boundary. The press is the round's own, so
   *  it stands as a Trap's does; `seat` played the card. Read the bars
   *  through `pressBarred` and `equipmentUseBarred`.
   *  docs/anarchs-design.md §8.6 */
  roundFrenzies?: Array<{ on: "acting" | "opposing"; seat: SeatId }>;
  /** Presses that the round's own providers (`traps`, `roundFrenzies`) gave
   *  this press step but that don't stand yet: "another press to continue
   *  cannot be used while one stands" [ANK 20200525-1], so a second one
   *  waits until the first is cancelled. */
  trapPressesQueued?: number;
  /** "During the press step each round, draw one card. Discard down to your
   *  hand size afterward" (Improvised Tactics), for the rest of the combat.
   *  docs/anarchs-design.md §8.6 */
  pressStepDraws?: Array<{ seat: SeatId; name: string; cardId: CardInstanceId }>;
  /** "Once each round, this vampire may burn 1 blood to get one maneuver"
   *  (Improvised Tactics), one for each card played.
   *  docs/anarchs-design.md §8.6 */
  paidManeuvers?: Partial<Record<"acting" | "opposing", PaidManeuver[]>>;
  /** Card instances whose "each round of combat" ability was used this
   *  round (War Ghoul's prevention) — cleared when a new round begins. */
  usedThisRound: CardInstanceId[];
  /** The same, scoped to the whole COMBAT rather than the round
   *  ("can prevent 1 damage each combat", Guardian Angel) — never reset
   *  while the frame lives. docs/conditional-statics-design.md §4 */
  usedThisCombat: CardInstanceId[];
  /** Combat-card names played this round / this combat, for the
   *  "only one X each round/combat" limits (p. 32). */
  playedThisRound: string[];
  playedThisCombat: string[];
  /** Every combat card played in this combat, with WHO played it and in
   *  WHICH ROUND — the only record that survives the round reset, and so
   *  the only one able to answer "not usable if this minion played a
   *  Haymaker LAST round". docs/first-strike-cards-design.md §3 */
  playedHistory?: Array<{
    name: string;
    minion: MinionId;
    round: number;
    /** The mode played, for the per-vampire per-MODE limits ("only one at
     *  superior each combat", wave 130). Optional for old saves. */
    mode?: DisciplineLevel | null;
  }>;
  /** Using a weapon's maneuver commits that weapon's strike for the
   *  round (.44 ruling, p. 47); one weapon maneuver per combat. */
  committedStrike: { acting: CardInstanceId | null; opposing: CardInstanceId | null };
  /** That commitment covers the next additional strike too, because the
   *  additional strike is the gun's own (AK-47, Caseless Rounds). Any other
   *  is for the initial strike only (p. 30). */
  committedAdditional?: { acting?: true; opposing?: true };
  usedWeaponManeuver: { acting: CardInstanceId | null; opposing: CardInstanceId | null };
  /** How many maneuvers each WEAPON has spent this combat. The side slot
   *  above still holds "one weapon per side", but a weapon printed with
   *  two maneuvers needs its own count, keyed by card instance for the
   *  Chainsaw reason: two copies are two weapons.
   *  docs/conditional-weapons-design.md §1 */
  weaponManeuversUsed?: Record<CardInstanceId, number>;
  /** "This combat, the opposing minion cannot maneuver / press / use
   *  equipment" (Terror Frenzy) — per-side combat restrictions. */
  restrict: {
    acting: CombatRestrict;
    opposing: CombatRestrict;
  };
  /** "The opposing vampire's strikes with weapons inflict no damage this
   *  round" (Blood Fury, Blood Rage, Soul Burn) — keyed by the STRIKING
   *  side, set as the card's strike resolves, reset each round beside `handStrikesAggravated`. Only true
   *  weapon strikes (`isWeaponStrike`) are affected; a strike granted by a
   *  card that is no weapon (Heroic Might) is not one.
   *  docs/discipline-filtered-design.md §4 */
  weaponDamageNullified: { acting: boolean; opposing: boolean };
  /**
   * Ammo loaded into a gun, by the gun's card id.
   *
   * THE COMBAT FRAME IS THE RIGHT SCOPE, and it is the whole reason this
   * needs no cleanup: every ammo card says "for the remainder of this
   * combat" and "no more than one ammo card can be used on a gun each
   * combat", so the record and both rules die with the frame. A flag that
   * must be cleared when combat ends is one that will one day survive a
   * combat ending — and combat ends four different ways.
   *
   * Keyed by CARD, not by minion or by side: the gun keeps its ammo if it
   * changes hands mid-combat, and one minion carrying two guns loads them
   * separately. docs/ammo-design.md §3
   */
  ammo: Record<CardInstanceId, AmmoLoad>;
  /**
   * How many times each gun has been STRUCK WITH this combat, by card id.
   *
   * Counted at declaration, which is what Glaser Rounds needs: "not
   * usable the first time the gun is used in a given combat", and
   * [RTR 19941109] — "must wait until the second time a given gun is used
   * in a given combat to play it". The ammo window opens after the strike
   * is declared, so at that moment this already counts the strike being
   * asked about: the first use reads 1, and Glaser wants 2 or more.
   */
  gunUses: Record<CardInstanceId, number>;
  /** "Strike cards cost the acting minion +1 blood or life during the
   *  resulting combat" (Ensnare a Beast superior) — play-cost modifiers
   *  scoped to this combat. docs/play-cost-design.md §2 */
  playCostMods: PlayCostMod[];
  /** "After combat ends, <do X>" (Catatonic Fear, Pass Through Shadow,
   *  Form of Mist) — riders applied once the frame has POPPED, where
   *  `notifyCombatEnded` runs. docs/after-combat-ends-design.md §2 */
  afterCombatEnds: AfterCombatRider[];
  /**
   * Seats whose card replacement waits **"until after combat"** (Dodge,
   * Fake Out, Boxed In).
   *
   * NOT the same as the action's `drawAfter`, and the difference is real:
   * combat ends before the action it happened inside resolves — a blocked
   * action still has its resolution ahead of it — so a combat card
   * deferred to "after the action" would come back one step too late, and
   * a reaction played in that window would see a hand short of a card.
   * docs/basic-combat-design.md §2
   */
  drawAfterCombat?: SeatId[];
  /** Which of `drawAfterCombat`'s draws were for a card an acting minion
   *  played (Learjet). docs/malkavian-design.md §7.2 */
  drawAfterCombatBy?: ReplaceBy[];
  /** "For the remainder of the combat, each time you replace a card, draw
   *  an additional card and discard down to your hand size" (Infernal
   *  Pursuit): one entry for each copy in effect.
   *  docs/brujah-camarilla-design.md §14.4 */
  replaceExtra?: Array<{ seat: SeatId; cardName: string; cardId: CardInstanceId }>;
  /** The replacements those copies add to, oldest first, until each one's
   *  discards are done. */
  replaceExtraOwed?: ReplaceExtraOwed[];
  /** "…inflict N unpreventable environmental damage on the acting vampire
   *  AFTER THE COMBAT ENDS" (FBI Special Affairs Division). Queued on the
   *  frame and drained at the engine's one `CombatEnded` site — the
   *  `drawAfterCombat` treatment, for the same reason: a combat ends four
   *  different ways. docs/counter-clock-events-design.md §3 */
  damageAfterCombat?: Array<{ minion: MinionId; amount: number }>;
  /** "Prevent all damage from the opposing minion's strikes THIS ROUND"
   *  (Rolling with the Punches superior) — per side, reset each round,
   *  checked at the `pushPendingDamage` chokepoint (§4). */
  preventAllFrom: { acting: boolean; opposing: boolean };
  /** What the card that set `preventAllFrom` required, for Poker's question.
   *  Reset with it. OPTIONAL: an older frame has none. */
  preventAllFromBy?: Partial<Record<"acting" | "opposing", string[]>>;
  /** "For the remainder of combat, all damaging strikes that require
   *  Potence made by this vampire inflict +1 damage" (Increased Strength)
   *  — per side, combat-long, one entry per play so two plays stack. Read
   *  against `Strike.disciplines` where a strike becomes damage.
   *  Optional, so existing fixtures and saved logs are untouched.
   *  docs/commons-design.md §3.1 */
  disciplineStrikeBonus?: {
    acting: Array<{ discipline: string; amount: number }>;
    opposing: Array<{ discipline: string; amount: number }>;
  };
  /** "Each round of this combat, this vampire may burn N blood to prevent
   *  all damage from the opposing minion's INITIAL strike for that round"
   *  (Superior Mettle superior) — the price per side (0 = not granted),
   *  and the ROUND it was last bought in, so the once-a-round latch is
   *  derived from `round` rather than cleared at four combat endings.
   *  docs/commons-design.md §3.1 */
  initialStrikeBuy?: {
    cost: { acting: number; opposing: number };
    usedRound: { acting: number; opposing: number };
    /** What the card required, for Poker's question. */
    by?: Partial<Record<"acting" | "opposing", string[]>>;
  };
  /** "…the opposing minion CANNOT USE CARDS REQUIRING Protean [pro] or
   *  Vicissitude [vic] until the end of combat" (Powder of Rigidity). On
   *  the frame because it dies with the combat; read by the two option
   *  gatherers, which is every way a card is used.
   *  docs/equip-unlocks-design.md §4 */
  disciplineBans?: Array<{ minion: MinionId; disciplines: string[] }>;
  /** Damage awaiting prevention + mend, acting minion's first (p. 29). */
  pendingDamage: PendingDamage[];
  /** "During each strike resolution this round, the opposing minion takes
   *  environmental damage equal to the amount of damage they successfully
   *  inflict on this vampire" (Blood of Acid), on the wielder's side.
   *  Reset each round. OPTIONAL: an older frame has none.
   *  docs/tzimisce-design.md §8.10 */
  damageReturned?: Partial<Record<"acting" | "opposing", { aggravated: boolean }>>;
  /** One strike resolution under that effect: "all damage is applied at once
   *  after all preventions" [ANK 20170427]. `held` is damage that is done
   *  being prevented and hasn't been applied; `returned` is set once the
   *  damage dealt back has been worked out, and `applying` once that has been
   *  through prevention too. Absent in every other strike resolution, where
   *  each item is applied as its prevention ends. */
  strikeBatch?: { held: PendingDamage[]; returned: boolean; applying?: true };
  willContinue: boolean;
  endedPrematurely: boolean;
  /** "Queue a combat with the opposing minion" (Psyche! superior), set in
   *  End of Round when combat would end. Honoured at the ONE CombatEnded
   *  site: the same two minions fight again, still inside the current
   *  action [LSJ 20021213], and what the ending effect would have done
   *  after combat is lost [LSJ 19980109] [RTR 20020501].
   *  docs/keepers-of-tradition-design.md §1 */
  rematch?: boolean;
  /** The cards in play have been asked about this combat's end
   *  (`onCombatEnding`: Akram's "after completing combat"), so a question
   *  one of them raised is asked once.
   *  docs/brujah-camarilla-design.md §14.2 */
  endingAsked?: boolean;
  /** An "only usable if combat is about to end" card resolved (Hunting the
   *  Quarry basic). A card that starts a new round when combat "would end"
   *  can't be played after it [ANK 20191219]. Never reset: once it is set, no
   *  new round can start, so it ends with the frame.
   *  docs/hand-play-design.md §14.17.17 */
  aboutToEndPlayed?: boolean;
  cycle: ImpulseCycle;
}

/** Votes a card handed a seat during polling, split by the direction the
 *  card printed. `any` is the ordinary case — "this vampire gets +2 votes"
 *  says nothing about which way, so the seat aims them. */
export interface VoteGrants {
  any: number;
  for: number;
  against: number;
}

/** A successful political action's referendum (p. 27–28, politics
 *  design): terms chosen by the caller only now (the one exception to
 *  details-at-announcement, p. 25), then polling on an impulse cycle
 *  (casting is an effect and rewinds; quiescence closes polling), then
 *  tally — more for than against passes, ties fail. */
/** What a passed referendum does once its effect has been applied in full.
 *  docs/referendum-outcomes-design.md §4.1 */
export type ReferendumAfterEffect =
  /** "If the referendum passes, the controller of the vampire calling the
   *  referendum burns N pool" (Treachery) — "after the referendum effects
   *  are applied, including any oust and pool gained from it"
   *  [LSJ 20090115-2]. */
  | { kind: "burnCallerPool"; amount: number }
  /** "If … the effect of the referendum causes you to lose pool, the
   *  controller of the acting vampire loses the same amount" (Poison Pill).
   *  `seat` is the "you". */
  | { kind: "mirrorPoolLoss"; seat: SeatId }
  /** "If this referendum passes, put this card on the acting vampire and
   *  put a counter on this card" (Aura of Invincibility) — out of `seat`'s
   *  ash heap, and only if it is still there and the vampire still in play
   *  [ANK 20220805]. */
  | {
      kind: "attachFromAshHeap";
      seat: SeatId;
      cardId: CardInstanceId;
      name: string;
      minion: MinionId;
      statics: PermanentStatics;
      counters: number;
    };

/** One cast of votes or of ballots: `minion` is the vampire they belong to,
 *  absent for a Methuselah's own. */
export interface CastRecord {
  seat: SeatId;
  source: string;
  count: number;
  inFavor: boolean;
  minion?: MinionId;
  /** The vampire had the title that `ReferendumFrame.ignoresVotesForBy`
   *  names as it cast these: the tally ignores them while they are in favor.
   *  Kept as cast, so whatever asks who CAST votes still finds them, and a
   *  card that turns them (Kindred Coercion) makes them count or not. Read
   *  through `castCounts`. docs/laibon-design.md §5 question 8 */
  ignoredFor?: true;
}

export interface ReferendumFrame {
  kind: "referendum";
  actionId: ActionId;
  caller: SeatId;
  /** Handler key of the political action card that called this; empty
   *  for a blood-hunt referendum (not a card, p. 35). */
  cardName: string;
  /** Instance id of the calling card, kept so a title-granting referendum
   *  can attach it on a pass (or burn it on a fail). Null for blood hunts. */
  cardInstanceId?: CardInstanceId | null;
  /** "political": a political action's referendum (terms, calling-card
   *  vote). "bloodHunt": automatic after diablerie — no terms, no
   *  calling card, and on a pass the diablerist is burned. */
  variant: "political" | "bloodHunt";
  /** The diablerist, burned if a blood-hunt referendum passes. */
  bloodHuntTarget: MinionId | null;
  /** "Cancel that blood hunt" (Absolution of the Diabolist) — set in the
   *  after-resolution impulse of a PASSED blood hunt, which is the one moment
   *  the vampire is "about to be burned". The referendum still passed; only
   *  the burn is called off. docs/blood-hunt-answers-design.md §2 */
  bloodHuntCanceled?: boolean;
  /** Extra votes this ONE referendum grants, by minion or by sect (Cloak of
   *  Blood, Stealing Years) — copied off the diablerist as the hunt is
   *  pushed, so the clause cannot leak into a later referendum.
   *  docs/torpor-prey-design.md §4 */
  extraVotes?: Array<{
    minion?: MinionId;
    sect?: Sect;
    /** Vampires who count as `sect` for the card that gives the votes
     *  (Mata Hari, `countedAsSect`). */
    alsoCounts?: MinionId[];
    /** "In this referendum, each <clan> / each cardinal gets +1 vote"
     *  (the Justicars, Praxis Seizure, Investiture) — read as votes are
     *  counted, so a vampire leaving the ready region loses it.
     *  docs/vampire-votes-design.md §4.2 */
    clan?: string;
    title?: VampireTitle;
    amount: number;
  }>;
  /** This referendum was called by a card ALREADY IN PLAY granting a
   *  political action ("vampires can call a referendum to burn this
   *  card"), not by a political action card from hand. Carried so one
   *  handler can tell its own two referendums apart (War of Ages).
   *  docs/pool-drain-design.md §6 */
  fromCardInPlay?: boolean;
  /** The action that called it, when that's another card than `cardName`
   *  (Charming Lobby): the "same political action" that Delaying Tactics
   *  forbids is this one [ANK 20201029-2] [LSJ 20030426]. */
  calledThrough?: string;
  /** The political action card was played by hand, so its referendum hooks
   *  are the by-hand version's: no terms, and a pass opens the caller's hand
   *  window. docs/hand-play-built-cards-design.md §4 */
  byHand?: true;
  /** The vampire that called this political action — the "acting minion"
   *  for the polling-step action-modifier/reaction split (p. 28). Null
   *  for blood-hunt referendums (no calling minion). */
  callingMinion: MinionId | null;
  /** Votes a card gives a METHUSELAH ("you get +3 votes", Ventrue
   *  Headquarters), keyed by the granting card's instance id: each card is
   *  its own source (p. 28, "or other source"). Bucketed by the DIRECTION
   *  the card printed, each bucket spent on its own.
   *  docs/vampire-votes-design.md §4.1 */
  voteGrants: Record<CardInstanceId, VoteGrants & { seat: SeatId; name: string }>;
  /** Votes a card gives a VAMPIRE ("this vampire gets +2 votes", Bewitching
   *  Oration; "+3 votes against", Protected District). They are that
   *  vampire's votes [p. 47], counted into its group, so every bar on the
   *  vampire bars them too. docs/vampire-votes-design.md §4.3 */
  minionVoteGrants?: Record<MinionId, VoteGrants>;
  /** "When a vampire votes in this referendum, lock him or her" (Disarming
   *  Presence); `exceptSeat`'s vampires are spared ("do not lock your
   *  vampires"). Locking is a side effect, never a bar [RTR 19941109]. */
  lockOnVote?: { exceptSeat?: SeatId };
  /** "Any Camarilla vampire older than that anarch can lock to cancel that
   *  anarch's votes and ballots" (Emissary): an open offer to every seat. */
  cancelVoteOffers?: Array<{ target: MinionId; sect: Sect; olderOnly: boolean }>;
  /** "Non-<sect> vampires cannot cast votes or ballots this referendum"
   *  (Closed Session, Private Audience, Cardinal Benediction) — restricts
   *  the per-vampire title vote sources to this sect. `alsoCounts` as in
   *  `extraVotes`. */
  voteRestriction?: { sect: Sect; alsoCounts?: MinionId[] };
  /** "CAMARILLA vampires cannot cast votes or ballots during this referendum"
   *  (Investiture) — the inverse of `voteRestriction`: one sect is barred and
   *  everyone else votes. Two fields rather than a sign on one, because
   *  "only X may vote" and "X may not" are different tables.
   *  docs/in-this-referendum-design.md §2 */
  voteBan?: { sect: Sect };
  /** "Any votes or ballots any MAGAJI cast in favor of this referendum are
   *  ignored" (Overseer). They may be cast, and were cast; the tally leaves
   *  them out. docs/laibon-design.md §5 question 8 */
  ignoresVotesForBy?: VampireTitle;
  /** "…and burning the Edge is worth 1 ADDITIONAL vote" (Eat the Rich) —
   *  added to the Edge's own 1 where the Edge's vote is offered.
   *  docs/in-this-referendum-design.md §2 */
  edgeVoteBonus?: number;
  /** "Force a vampire to abstain (this cancels their votes and ballots)"
   *  (Scalpel Tongue, Telepathic Vote Counting). Distinct from
   *  `usedSources`, which means "already spent" — a vampire who never
   *  voted has nothing spent but may still be made to abstain.
   *  docs/abstain-gate-design.md */
  abstaining?: MinionId[];
  /** "Change the votes and ballots of the chosen vampire to votes and
   *  ballots of your choice" (Distant Friend, Kindred Coercion superior):
   *  the direction a card FIXED for this vampire's whole group, read by the
   *  group before its first cast [RTR 19991001].
   *  docs/vote-changing-design.md §2 */
  votesChangedTo?: Record<MinionId, boolean>;
  /** In-play abilities limited to once per user per referendum, as
   *  `<cardId>:<user>` (Mustafa, The Heir: once per Toreador, owner ruling
   *  2026-11-10). On the frame, so it dies with the referendum.
   *  docs/first-blood-ventrue-design.md §1 */
  usesThisReferendum?: string[];
  /** The same modifier or reaction once per action per minion (p. 13,
   *  p. 24). The ACTION frame's `played` has popped by the time its
   *  referendum polls, so it is copied here at push and this one is
   *  written during polling. docs/vote-changing-design.md §3.2 */
  played?: Array<{ minion: MinionId; card: string }>;
  /** "Vampires who do not follow the Path of \<x\> get −1 vote" (Absolute
   *  Tyranny superior) — a per-vampire vote modifier scoped to THIS
   *  referendum, where every other vote modifier is either a bonus to the
   *  player (`modifyVotes`) or a permanent aura from a card in play (New
   *  Carthage). Applied where votes are counted and clamped at zero the
   *  same way. Reaches only votes NOT YET CAST: a source spends its votes
   *  once, at a count read when it casts.
   *  docs/path-cards-design.md §§4–5 */
  voteModifiers?: Array<{
    amount: number;
    exceptPath?: string;
    /** "During that referendum, NON-ANARCH TITLES are worth -1 vote"
     *  (Fee Stake) — two conditions on the vampire, not on the path:
     *  they must hold a title at all, and their sect must not be this
     *  one. docs/fee-stake-design.md §3 */
    titledOnly?: boolean;
    notSect?: Sect;
    /** "Each NON-PRISCUS titled vampire gets -1 vote" (Eat the Rich). */
    notTitle?: VampireTitle;
  }>;
  /** "Each priscus gets -1 ballot" (Eat the Rich), added to a priscus's
   *  ballots where they are counted (`vampireBallots`).
   *  docs/ballots-design.md §2 */
  priscusBallotDelta?: number;
  /** "…once results are tallied" (Scorn of Adonis) — effects that outlive
   *  the tally, applied after ReferendumResolved whatever the outcome. */
  postTally?: Array<
    | { kind: "burnPoolVotedAgainst"; amount: number }
    /** "If the referendum FAILS, the Methuselah calling the referendum
     *  burns 1 pool plus 1 additional pool for each vote difference"
     *  (Elder Kindred Network) — the first rider that cares which way the
     *  result went, and the first that reads `margin`. */
    | { kind: "burnCallerOnFail"; base: number; perMargin: number }
    /** "Any OTHER Methuselah who casts one or more votes or ballots in
     *  favor of and does not cast votes or ballots against the
     *  referendum gains 1 pool" (Bribes). `seat` is the player, who is
     *  the "other" this is measured against. */
    | { kind: "payVotedForOnly"; amount: number; seat: SeatId }
    /** "If the referendum PASSES, the next referendum a vampire you
     *  control calls passes automatically" (Malkavian Rider Clause). */
    | { kind: "autoPassNextOnPass"; seat: SeatId; thisTurnOnly?: boolean }
    /** "If the referendum passes, then the next referendum called by ANY
     *  VAMPIRE thereafter passes automatically" (Charming Lobby): the
     *  table's, not one Methuselah's [PIB 20110719]. */
    | { kind: "nextReferendumAutoPasses" }
    /** "…lock that vampire at the end of the action if the referendum
     *  passes" (Under the Skin superior). */
    | { kind: "lockOnPass"; minion: MinionId }
    /** "…any other Methuselahs who cast votes or ballots in favor of the
     *  referendum burn N pool when the votes are tallied" (Treachery
     *  superior) — only on a pass (owner ruling 2026-10-24), once per SEAT,
     *  and "other" than the caller's. docs/referendum-outcomes-design.md */
    | { kind: "burnVotedForOnPass"; amount: number }
    /** "If this Guruhi casts votes in favor, and the referendum passes by
     *  the number of votes this Guruhi cast or fewer, put this card in
     *  play" (King's Favor). `voter` is the Guruhi. The card comes out of
     *  `seat`'s ash heap, if it's still there.
     *  docs/laibon-design.md §5 question 9 */
    | {
        kind: "putInPlayOnNarrowPass";
        seat: SeatId;
        cardId: CardInstanceId;
        name: string;
        voter: MinionId;
        statics: PermanentStatics;
        tags: string[];
      }
  >;
  /** "…AFTER the referendum effects are applied" — riders that wait for the
   *  WHOLE effect, every choice it raises included, not merely the tally
   *  (Treachery, Poison Pill, Aura of Invincibility). Copied into
   *  `GameState.referendumAftermath` when a pass opens it, and run when it
   *  closes. docs/referendum-outcomes-design.md §4 */
  afterEffects?: ReferendumAfterEffect[];
  /** Vox Domini: polling is over NOW. The votes already cast stay in the
   *  record, no more are asked for, and settle tallies at once — unlike
   *  Yoruba Shrine's `forcedFail` alone, which lets polling finish
   *  (owner ruling 2026-10-24). */
  pollingEnded?: boolean;
  /** Only a titled vampire can call this referendum
   *  (`CardHandler.referendumRequiresTitle`, read as it opens): "if the
   *  referendum requires a titled vampire, the referendum fails" (Confusion
   *  of the Eye). docs/sabbat-clans-design.md §8 */
  requiresTitledCaller?: true;
  /** Yoruba Shrine: the referendum resolves normally but as a FAILURE.
   *  Not the same as cancelling it (§3 of the design doc). */
  forcedFail?: boolean;
  /** Día de los Muertos: this referendum "passes automatically (skip the
   *  polling step)". Terms are still chosen — the card names only the
   *  polling step, and terms are what the referendum DOES — and the tally
   *  is then written directly with a margin of 0: no votes were cast.
   *  docs/politics-locations-design.md §4 */
  autoPass?: boolean;
  /** Telepathic Vote Counting: the referendum never resolves at all — no
   *  result, no effects, and the calling card is returned rather than
   *  burned. Dropped by settle instead of being tallied. */
  cancelled?: boolean;
  /** The Methuselah whose card cancelled it: "the Methuselah canceling it
   *  burns 2 pool" (Johannes Castelein). Undefined when no card did it.
   *  docs/keepers-of-tradition-design.md §2 */
  cancelledBy?: SeatId;
  /** Votes FOR that belong to no Methuselah: "each counter represents a
   *  vote in favor of burning the card" (National Guard Support). Read by
   *  the tally and by `referendumDecided` through one helper, and out of
   *  reach of anything that cancels a Methuselah's votes, because they are
   *  nobody's. docs/keepers-of-tradition-design.md §0 item 4 */
  unownedVotesFor?: number;
  /** "terms" and "polling" are the two steps of p. 27–28;
   *  "afterResolution" is the impulse a tallied referendum offers before
   *  its frame leaves the stack (docs/referendum-margin-design.md §2) — on
   *  a pass AND on a fail since wave 110, so every card played there checks
   *  `passed` itself (docs/referendum-outcomes-design.md §4.4). */
  step: "terms" | "polling" | "afterResolution";
  /** The tally, recorded when it is taken so the after-resolution window
   *  can read it and the second pass does not recompute it. `margin` is
   *  votesFor − votesAgainst — "each vote by which the referendum
   *  passed", which nothing had ever needed. */
  votesFor?: number;
  votesAgainst?: number;
  margin?: number;
  passed?: boolean;
  /**
   * Which way this referendum moves POOL, copied from the calling card's
   * handler when the frame is pushed.
   *
   * It is on the FRAME rather than looked up from `cardName` on each read
   * because the frame is what `viewFor` projects, and a projection that
   * had to consult the handler registry would be a second place that
   * knows how a referendum is priced. Absent for a blood hunt (no card)
   * and for a bespoke handler that declares nothing — both of which mean
   * "unknown", never "other". docs/ai-referendum-view-design.md §5
   */
  effectKind?: "burn" | "gain" | "other";
  /** Which terms key names the seats that lose pool and which those that
   *  gain it, copied from the calling card's handler with `effectKind`.
   *  Absent where the terms name no seats. */
  seatMap?: {
    losers?: { key: string; each?: number };
    alsoLose?: { key: string; each?: number };
    gainers?: { key: string; each?: number };
  };
  /** The caller's choices (allocations, chosen seats/minions). */
  terms: Record<string, string>;
  /**
   * THE TERMS IN WORDS — the label of the option the caller actually
   * chose, kept so the table can say what was called for.
   *
   * Terms are announced publicly (p. 27) and everyone votes on them, but
   * `terms` is a params bag: "alloc" → "Bob=3,Carol=1" tells a player
   * nothing about which way the pool moves, and a generic parse of it
   * gets the SIGN backwards between cards — the same key names the seats
   * that lose on Kine Resources Contested and the ones that gain on
   * Parity Shift (docs/ai-referendum-view-design.md §5.1). The engine
   * already wrote a sentence for this choice when it offered it, so the
   * sentence is kept rather than reconstructed: one question, one place.
   *
   * Absent until the terms step is answered, and for a blood hunt, which
   * has no terms at all (p. 35).
   */
  termsLabel?: string;
  /** Every cast, in order. `minion` is the vampire whose votes they were
   *  (the option's `minion`): a vampire's first entry fixes which way the
   *  rest of its votes may go (p. 28). docs/vampire-votes-design.md §4.5 */
  votes: CastRecord[];
  /** Every ballot cast in the prisci sub-referendum (p. 40), in order. Kept
   *  apart from `votes` so that a sum of votes can never count one; whatever
   *  reads "votes and ballots" asks `castsIn`. Absent until a ballot is cast,
   *  and in states saved before ballots existed.
   *  docs/ballots-design.md §2 */
  ballots?: CastRecord[];
  /** Spent vote sources: minion ids, `ballot:<minion>`, "edge", "caller",
   *  "cardvote:<seat>". */
  usedSources: string[];
  /** "Each vampire with a capacity above N can BURN BLOOD TO GAIN VOTES"
   *  (Mob Rule, Rant!) — an open offer to every Methuselah's qualifying
   *  vampires, repeatable unless `maxBloodPerMinion` caps it. Each
   *  purchase casts immediately, because the engine has no "held" votes:
   *  a source spends its votes once, at a count read when it casts.
   *  docs/referendum-blood-design.md §1 */
  bloodVoteOffers?: Array<{
    minCapacity?: number;
    sect?: Sect;
    /** As in `extraVotes`. */
    alsoCounts?: MinionId[];
    votesPerBlood: number;
    /** "A vampire with a capacity above M gains an ADDITIONAL vote for
     *  each blood" (Mob Rule) — the second tier. */
    bigCapacity?: number;
    bigVotesPerBlood?: number;
    maxBloodPerMinion?: number;
  }>;
  /** Blood already spent on `bloodVoteOffers` by each vampire, for the
   *  capped form. */
  bloodVotesBought?: Record<MinionId, number>;
  /** "Any vampire casting votes or ballots AGAINST this referendum burns
   *  N blood WHEN THE RESULTS ARE TALLIED" (Cheval de Bataille). NOT the
   *  same as Alexander Silverson's per-cast toll: it reaches votes cast
   *  BEFORE the card was played [RTR 19951110], so it can only be a sweep
   *  at the tally. docs/referendum-blood-design.md §2 */
  againstBloodTaxAtTally?: number;
  cycle: ImpulseCycle;
}

/**
 * One or more Methuselahs have no pool and are about to be ousted (p. 37) —
 * "only usable when you are BEING ousted" / "give pool to a Methuselah with
 * no pool to keep them in the game" (Life Boon). The window between running
 * out of pool and leaving the game.
 *
 * RECORDED DEVIATION, the `combat.damageResolution` one: the frame is
 * pushed only when some seat can play into it, and its cycle carries only
 * those seats, so an ordinary oust asks nobody anything.
 * docs/victory-points-design.md §1
 */
export interface OustFrame {
  kind: "oust";
  cycle: ImpulseCycle;
}

/**
 * One or more vampires are going to torpor and a Minor Boon could stop it —
 * "Is played after the combat ends, keeping the vampire out of torpor"
 * [RTR 19950509-2]. Which vampires is DERIVED from
 * `MinionState.torporPending`; closing the window sends the ones nobody
 * saved. Pushed by `settle` once no combat is underway, and only when some
 * seat can play into it — the OustFrame deviation.
 * docs/boons-design.md §4
 */
export interface TorporFrame {
  kind: "torpor";
  cycle: ImpulseCycle;
}

/**
 * A vampire would be burned, and its controller may play a card that says
 * otherwise (Reform Body). The one seat asked is that controller, and only
 * when their deck and the vampire's Disciplines could answer, so the pause
 * says nothing about a hand (`VtesEngine.wouldBurn`). Pushed by `settle`,
 * above whatever the burn interrupted; when it closes, a vampire still
 * marked `burnPending` is burned. docs/tzimisce-design.md §8.10
 */
export interface BurningFrame {
  kind: "burning";
  minion: MinionId;
  cycle: ImpulseCycle;
}

/** What waits on a burn that a card may still replace. */
export interface BurnPending {
  /** What a card that replaces it is played as, read as the vampire would
   *  burn (`burnAnsweredAs`): a combat or an action can end meanwhile. */
  as: "combat" | "reaction";
  /** Burned by damage in or after a combat: whose it was, for the
   *  combat-leave hooks that follow the burn. */
  damage?: { by: MinionId | null };
  /** The strike whose damage it was (`CombatFrame.burnedByStrike`). */
  strike?: string;
  /** The vampire diablerizing this one: the whole diablerie waits. */
  diablerist?: MinionId;
  /** The diablerie is the live action's own effect, so the action commits
   *  it as it goes on resolving (`ActionFrame.burnAsked`). */
  byAction?: true;
  /** Who earns the trophy, read while the frames still say so (p. 41). */
  redListBurner?: MinionId;
  /** "Burn a vampire in torpor TO GAIN 1 life" (Nephandus): no burn, no
   *  life. */
  gain?: { minion: MinionId; amount: number };
}

/** After a leave-torpor action is blocked by a vampire (p. 24), that
 *  blocker's controller may diablerise the acting torpor vampire or
 *  decline; either way the leave-torpor action then fails. */
export interface DiablerieOfferFrame {
  kind: "diablerieOffer";
  /** The blocking vampire, who may commit the diablerie. */
  diablerist: MinionId;
  /** The acting (torpor) vampire being offered up. */
  victim: MinionId;
  /** The blocker's controller — the seat that decides. */
  offerSeat: SeatId;
}

/**
 * "The card asks one Methuselah a question" (docs/choice-frames-design.md)
 * — a choice that is part of a card's own resolution: not an action, not a
 * card play, not a referendum. Only `seat` decides, immediately, with no
 * impulse cycle: nobody responds to which vampire you picked.
 */
export interface ChoiceFrame {
  kind: "choice";
  seat: SeatId;
  /** The card that raised it — the dispatch target for options/apply. */
  cardName: string;
  cardId: CardInstanceId;
  /** Which question, for cards that raise more than one. */
  key: string;
  /** Context fixed when the question was raised. */
  params: Record<string, string>;
  /** "You can …" offers a decline; "choose a …" does not (and the frame
   *  pops harmlessly when there is nothing to choose). */
  optional: boolean;
}

/**
 * A choice several Methuselahs make SECRETLY and reveal together (Malkavian
 * Game, Game of Malkav; docs/malkavian-design.md §15.2). The engine still
 * asks one seat at a time — the first in `order` with no pick — and
 * `redactFor` shows every other seat's pick as `"?"`, so a viewer sees who
 * has answered but not what. Nobody may decline. When the last seat has
 * answered, the frame pops, `SecretRevealed` shows every answer, and the
 * card's `resolveSecret` runs.
 */
export interface SecretFrame {
  kind: "secret";
  cardName: string;
  cardId: CardInstanceId;
  /** Which question, so an option id can name it (`secret.rps`). */
  key: string;
  /** Rounds played so far: Malkavian Game counts its ties here. */
  round: number;
  /** Who answers, in sequencing order (p. 8). */
  order: SeatId[];
  /** Each seat's legal answers. */
  answers: Record<SeatId, string[]>;
  /** Filled in as they answer. */
  picks: Record<SeatId, string>;
  /** Context fixed when the question was raised. */
  params: Record<string, string>;
}

/** The answer `redactFor` shows for somebody else's secret pick. */
export const HIDDEN_PICK = "?";

/** The parameter of a play that names the referendum its action will call
 *  (Charming Lobby): `CALLS_ASIDE` and a card ID for a card of the hand,
 *  which is set aside face down, or `CALLS_IN_PLAY` and the ID of a card in
 *  play, which is public. `redactFor` hides the first from other seats by its
 *  prefix, wherever it stands. */
export const CALLS = "calls";
export const CALLS_ASIDE = "aside=";
export const CALLS_IN_PLAY = "inplay=";

/** The seat a secret frame asks next, or null once every seat has picked. */
export function secretSeat(frame: SecretFrame): SeatId | null {
  return frame.order.find((s) => frame.picks[s] === undefined) ?? null;
}

export interface CardPlayFrame {
  kind: "cardPlay";
  card: CardInstance;
  seat: SeatId;
  minion: MinionId | null;
  mode: DisciplineLevel | null;
  /** Handler-specific choices made at play time (e.g. Deflection target). */
  params: Record<string, string>;
  /** The name of the hand card that this one brings in, as `CardPlayed`
   *  announces it, for whoever answers the play. */
  playsCard?: string;
  /** True when this play announces an action (action cards): cost and the
   *  once-per-turn record are deferred to the action, and a cancel means
   *  the minion never locks and may replay the card (p. 16). */
  asAction: boolean;
  /** True for master cards — cancel-as-played effects check this. */
  isMaster: boolean;
  /** Printed card type, denormalized beside `isMaster` for the same
   *  reason: a cancel-as-played effect names the type it may cancel
   *  ("cancel a COMBAT card requiring Auspex", "cancel a REACTION card…",
   *  Hide the Mind). A dual-typed card is the one it was played as
   *  [PIB 20150924-2]. docs/discipline-filtered-design.md §5 */
  isCombat: boolean;
  isReaction: boolean;
  /** This play declares a STRIKE (its mode's window is
   *  `combat.chooseStrike`), denormalized for the same reason as the
   *  flags above: "cancel a strike card as it is played" (The Vozhd of
   *  Gravesend) must not read another card's spec. Optional, so every
   *  existing fixture and saved log is untouched.
   *  docs/vozhd-allies-design.md §5 */
  isStrike?: boolean;
  /** Printed keywords ("Grapple.", "Aim."), denormalized at push for the
   *  same reason as the flags above — Sword of the Archangel cancels "a
   *  grapple or aim card". docs/weapon-riders-design.md §5 */
  keywords?: string[];
  /** This play would RESTRICT THE OPPOSING MINION'S CHOICE OF STRIKES
   *  this round — "cannot use equipment", "hand strikes only". The same
   *  denormalization as `isStrike` and for the same reason: Groundfighting
   *  cancels by this property and must not read another card's spec.
   *  The rulings scope it tightly (it is NOT range, maneuvers, dodges,
   *  additional strikes, equipment destruction or Discipline
   *  restrictions) [LSJ 20050221]. docs/cancel-in-combat-design.md §3 */
  restrictsStrikeChoice?: "strikes" | "equipment";
  /** Frenzy keyword (p. 32), denormalized for the same reason: a frenzy
   *  card's effects have to be identifiable once applied, so the ops that
   *  aim one at the opposing combatant can tag what they set.
   *  docs/round-recurring-combat-design.md §6 */
  isFrenzy: boolean;
  /** For a frenzy card, whether this play is used ON the other combatant
   *  (Terror Frenzy) rather than on its own player (Rage of Apedemak) —
   *  the question "cancel a frenzy card as it is played ON a Salubri you
   *  control" (Meditative Grove) asks, denormalized so no card has to
   *  read another card's spec. docs/blood-locations-design.md §6 */
  frenzyOnOpponent?: boolean;
  /** "Their controller can burn N pool to CANCEL this card as it is
   *  played" (Golconda: Inner Peace; True Love's Face superior wants the
   *  same with a different payer).
   *
   *  A cancel paid in POOL by a Methuselah, with no card involved — every
   *  other cancel in the engine is a card cancelling a card. It is a
   *  built-in option (`cancelpay:<cardId>`) rather than a ChoiceFrame,
   *  because the as-played window already cycles every seat and the payer
   *  is therefore already being asked — the Dawn Operation ruling.
   *  docs/cross-table-masters-design.md §2 */
  payToCancel?: {
    /** `"any"` — "ANY Methuselah can cancel this card as it is played by
     *  burning 2 pool" (Personal Involvement); the payer is then whoever
     *  takes the option. docs/out-of-turn-cancels-design.md §6 */
    seat: SeatId | "any";
    pool: number;
    /** "The blocking minion can burn N blood or life to cancel this card"
     *  (Crocodile's Tongue) — the MINION pays; `pool` is then 0.
     *  docs/first-blood-toreador-design.md §1 */
    minionBlood?: { minion: MinionId; amount: number };
    /** "They can DISCARD TWO COMBAT CARDS to cancel this card as it is
     *  played" (Target Vitals) — the same gate, a different currency.
     *  docs/round-end-design.md §3 */
    discardCombatCards?: number;
    /** "(the cost of this card is not paid in that case)" — Personal
     *  Involvement. Golconda prints nothing of the kind, so the default
     *  stays the general rule: a cancelled non-action card's cost is paid. */
    refundsCost?: boolean;
    /** The seat this card would hurt, if it would hurt one — open
     *  information read off the board, so a bot can tell whether paying is
     *  for itself or for somebody else. */
    harms?: SeatId;
  };
  /** An EVENT card (p. 37) — denormalized like `isMaster`, because "a
   *  minion card" is "any library card that is not a master, or event
   *  card" (p. 43) and Not to Be cancels events.
   *  docs/out-of-turn-cancels-design.md §2 */
  isEvent?: boolean;
  /** A Gehenna card (Emergency Preparations cancels one). */
  isGehenna?: boolean;
  /** An out-of-turn master (Wash refunds the master phase action NEXT
   *  master phase for one of these, now for any other). */
  isOutOfTurnMaster?: boolean;
  /** This play is itself a card CANCELLING the play beneath it — what
   *  Dark Influences' shield answers, and what `cancelPendingCard` checks a
   *  resolving card declared. docs/out-of-turn-cancels-design.md §4 */
  cancels?: boolean;
  /** This play CHANGES THE TARGET OF A BLEED, in the mode chosen — what Two
   *  Wrongs' shield and Contingency Planning answer. Per mode: Murmur of the
   *  False Will's modifier half does not. docs/bleed-redirects-design.md §1 */
  redirectsBleed?: boolean;
  /** Where this card's replacement draw was HELD by its own "do not
   *  replace until …" clause, so a cancel can release it: the clause is
   *  cancelled with the card and the card is replaced normally
   *  [LSJ 20080630]. docs/out-of-turn-cancels-design.md §5 */
  heldReplacement?: HeldReplacement;
  /** The draws that wait for this card's as-played window to close, in the
   *  order the cards were played: its own replacement, and those of the
   *  cancels and wakes played inside the window.
   *  docs/replacement-timing-design.md §3 */
  owedDraws?: OwedDraw[];
  /** KRCG abbreviations of the Disciplines this card's chosen mode
   *  requires, denormalized when the frame is pushed so a
   *  cancel-as-played effect can filter by them ("cancel a combat card
   *  requiring Auspex", Hide the Mind) with a plain array read.
   *  docs/discipline-filtered-design.md §2 */
  requires: string[];
  /** What this play ACTUALLY cost, after every play-cost modifier
   *  (docs/play-cost-design.md §3). Recorded rather than recomputed so a
   *  refund returns what was paid — a `once` modifier is consumed at
   *  payment, so recomputing at cancel time would give a different
   *  answer. Zero for an action card, which pays at resolution. */
  paid: { blood: number; pool: number };
  /** The optional reducer this play used (Inner Essence), kept so that a
   *  cancel can give it back: "if the card is cancelled, then the effect
   *  is not used" (p. 8). docs/tzimisce-design.md §8.4 */
  costCredit?: PlayCostMod;
  canceled: boolean;
  /** Who cancelled it: the seat of the cancelling card, or the payer of a
   *  pay-to-cancel. Undefined for the engine's own shields.
   *  docs/keepers-of-tradition-design.md §2 */
  canceledBy?: SeatId;
  cycle: ImpulseCycle;
}

export type Frame =
  | TurnFrame
  | ActionFrame
  | BlockAttemptFrame
  | CombatFrame
  | CardPlayFrame
  | ReferendumFrame
  | DiablerieOfferFrame
  | ChoiceFrame
  | SecretFrame
  | OustFrame
  | TorporFrame
  | BurningFrame;

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

export interface CommandLogEntry {
  seq: number;
  seat: SeatId;
  option: string;
}

/** The tools of a hand window (docs/hand-play-design.md §2). `votes` is
 *  the polling step's: +1 vote for the card's own vampire (§9.4 gap 1).
 *  The rest are gap 4's (0.12.36), each through the op a built card uses:
 *  `endAction` (`ops.endAction`, p. 27), `failAction`, `unblocked`
 *  (`ops.continueActionAsUnblocked`), `blockFails`, `cancel` (a card as it
 *  is played, `ops.cancelPendingCard`), `takeEdge` and `burnEdge`,
 *  `torpor`, `burnMinion`, `burnCard` (a card in play), `move` (a card
 *  between zones, `HandZone`), `look` (at a seat's hand) and `show` (a card
 *  in your hand, to every other seat). */
export type HandTool =
  | "pool"
  | "blood"
  | "lock"
  | "unlock"
  | "counter"
  | "draw"
  | "stealth"
  | "intercept"
  | "bleed"
  | "votes"
  | "endAction"
  | "failAction"
  | "unblocked"
  | "blockFails"
  | "cancel"
  | "takeEdge"
  | "burnEdge"
  | "torpor"
  | "burnMinion"
  | "burnCard"
  // Step 6 (0.12.55): one life from a retainer in play, through
  // `burnRetainerLife`, which burns it at 0 (p. 22).
  | "life"
  | "move"
  | "look"
  | "show"
  // Step 4 (0.12.37): the combat tools, offered only in a combat card's
  // window, for its combatant, each through the op a built card uses.
  // `strike` shapes the card's own strike (its `target` names the aspect:
  // `kind:<hand|damage|dodge|ends|steal>`, `amount`, `ranged`,
  // `aggravated`, `first`), which Done hands to `ops.chooseCardStrike`.
  | "strike"
  | "maneuver"
  | "press"
  | "pressCombat"
  | "additionalStrike"
  | "strength"
  | "prevent"
  | "firstStrike"
  | "range"
  | "endCombat"
  // Step 5 (0.12.46): a hand vampire's ability, used where a built crypt
  // ability is offered. Its line opens the vampire's window; `target` is
  // the vampire and `latch` the window it was used in, so it is offered
  // at most once there (docs/hand-play-design.md §2, the Shilmulo Tarot
  // bug).
  | "use"
  // §12.2 (0.12.93): one point of the damage its card prints, outside
  // combat, through `ops.applyDamageOutsideCombat` (`HandDamage`).
  | "damage"
  // §12.6 (0.12.94): "does not unlock as normal during their next unlock
  // phase", the one-shot `MinionState.skipNextUnlock`, on one minion.
  | "skipUnlock"
  // §12.10.4: Blind Spot's pair, through `MinionBarredThisTurn`. `target`
  // is the barred minion; the option's `acting` param the chosen vampire.
  | "spotBar"
  // §13.3 (0.13.43): the top `delta` cards of `target`'s library, shown to
  // the window's player only (`CardsRevealed`), then named in a `handLook`
  // choice only that player is asked.
  | "lookLibrary"
  // §13.2 (0.13.44): one counter named on the card put on or burned from
  // `target`, a seat (`SeatCounterChanged`). `name` is the counter's name.
  | "seatCounter"
  // §14.3 Tool B (0.13.48): "if this vampire was blocked while performing a
  // non-bleed non-political action, the action continues as if unblocked"
  // (Shadow Body). Marks the strike window; Done queues the built
  // `continueAction` after-combat rider beside the combat-ends strike, as
  // Torrent's does. `target` is the blocked actor. Not `unblocked`, which
  // is the after-resolution tool.
  | "asIfUnblocked";

/** The action a hand combat card's "the action continues as if unblocked"
 *  is printed for (§14.3): any action, a non-bleed one ("a non-bleed
 *  action", "an action other than bleeding"), or one neither a bleed nor
 *  political. */
export type HandUnblockedIf = "any" | "nonBleed" | "nonBleedNonPolitical";

/** Counters on a Methuselah from a hand-played card (§13.2). */
export interface SeatCounter {
  count: number;
  card: string;
  by: SeatId;
}

/**
 * A clause in the named Methuselah's own unlock phase (§13.2): the seat
 * with this card's counter (`counter`), or every seat while the card is in
 * play (`each`). `clause` is the sentence, quoted in the log and the
 * option; `damage` the damage it prints, which only that window deals.
 */
export interface HandSeatPhase {
  whose: "counter" | "each";
  clause: string;
  damage?: HandDamage;
}

/**
 * A look at the top of a library a hand card or vampire prints
 * (docs/hand-play-design.md §13.3): how many cards, and whose library.
 * "That Methuselah's" (Scrying of Secrets) is read as `any`: the window
 * offers every standing library, and the log names the one looked at.
 * `bled` is "the library of the Methuselah being bled" (Courier, §14.15):
 * offered only in the window a successful bleed opens (`HandCardDef.bledLook`),
 * at the seat that bleed's window names.
 */
export interface HandLook {
  count: number;
  whose: "own" | "prey" | "any" | "bled";
}

/**
 * The damage a hand card or vampire prints outside a strike
 * (docs/hand-play-design.md §12.2): the most the `damage` tool deals to any
 * one minion in its window, whether it is aggravated, and whether "this
 * minion inflicts" it (then its source is the card's minion; otherwise it
 * is environmental, p. 31).
 */
export interface HandDamage {
  amount: number;
  aggravated?: true;
  byMinion?: true;
}

/**
 * The printed data of a vampire dealt on an Any card table though the
 * registry lacks it (docs/hand-play-design.md §7, §9.5 step 5). It rides
 * with the deck and then on `GameState.handPlay.vampires`, so a replay
 * needs no catalogue. Its stats are the engine's to enforce, as any
 * vampire's are; its ability is the player's, through `hand:use` and, when
 * it prints an action, `act:…:hand`.
 */
export interface HandVampireDef {
  /** KRCG id, the key a deck's crypt names it by. */
  id: number;
  name: string;
  clan: string;
  capacity: number;
  group: number | "ANY";
  /** Lowercase codes, as `importCryptCard` returns them. */
  disciplines: Record<string, DisciplineLevel>;
  sect: Sect | null;
  title: VampireTitle | null;
  titleCity?: string;
  path?: string;
  /** "Non-unique." */
  nonUnique?: true;
  /** "Sterile." (p. 42), read by `requiresNonSterile`. */
  sterile?: true;
  /** "Black Hand.": a trait, carried as the `blackHand` tag a built Black
   *  Hand vampire's crypt entry carries [LSJ 20070322]. */
  blackHand?: true;
  /** "Seraph.": a Black Hand rank the rulebook doesn't define; carried as
   *  a `seraph` tag, which "Requires a Seraph" reads (§9.7 group 3). */
  seraph?: true;
  /** "Blood cursed." (p. 41): "cannot commit diablerie", through the
   *  `cannotDiablerize` static every diablerie option already asks. */
  bloodCursed?: true;
  /** "Infernal." (p. 40): does not unlock as normal; during its
   *  controller's unlock phase they may burn 1 pool to unlock it. Also an
   *  `infernal` tag, which "Requires an infernal vampire" reads. */
  infernal?: true;
  /** "Red List." (p. 41): a `redList` tag, which the mark, the Red List
   *  action and the trophy award read (`isRedList`). */
  redList?: true;
  /** "Flight [FLIGHT]." (a Gargoyle's): carried as the `flight` tag every
   *  built flight check reads off a minion's attached entries (Earthshock,
   *  High Ground, Nest of Eagles), as for a card that gives flight. The
   *  library cards that require [FLIGHT] (As the Crow, Dive Bomb, Circle)
   *  are neither built nor dealt, so it is no Discipline level yet
   *  (docs/hand-play-design.md §14.16). */
  flight?: true;
  /** "<Name> is immune to damage from allies and retainers." (Carolina
   *  Vález, §14.17.4) or "<Name> is immune to damage from weapons."
   *  (Mictlantecuhtli, §14.17.16): the built `immuneToDamageFrom` static on
   *  its crypt entry, so the engine never inflicts that damage. Those exact
   *  sentences only; any other immunity is refused. */
  immuneToDamageFrom?: DamageSourceKind[];
  /** "Royce gets -1 stealth when bleeding", "Delilah gets -1 intercept
   *  against older vampires" (docs/hand-play-design.md §14.17.14): a
   *  vampire's own lasting penalty, read into the built conditional static
   *  it fits and put on its crypt entry, so the engine applies it by
   *  itself. Exact sentences only (`readOwnPenalty`); a self-penalty no
   *  built static checks refuses the vampire. */
  ownPenalties?: ConditionalStatic[];
  /** The votes a vampire's text gives in a blood hunt referendum
   *  (docs/hand-play-design.md §14.17.20), each put on its crypt entry as a
   *  static, so the engine counts them by itself:
   *  - `inFavor`: "Blood hunt referendums called on Styles get +2 votes in
   *    favor of the referendum" (`ownBloodHuntVotesFor`).
   *  - `controller`: "You get 2 additional votes in any referendum to call a
   *    blood hunt on Ilyana" (`ownBloodHuntControllerVotes`).
   *  - `own`: "He gets +3 votes in blood hunt referendums" (Karsh), its own
   *    votes in any blood hunt (`voteBonus`). */
  bloodHuntVotes?: { inFavor?: number; controller?: number; own?: number };
  /** "Budapest circle." (p. 41): the Blood Brother's circle. A vampire
   *  without one is its own circle. Read by no card yet. */
  circle?: string;
  /** "Tremere slave." (p. 41): the clan it is a slave to, carried as a
   *  `slave:<clan>` tag that `slaveBarred` and the block swap read. */
  slaveOf?: string;
  /** §9.7 group 4, 0.12.50: loosenings a hand vampire prints, each
   *  ENFORCED through the static a built card would use (answer 5). */
  /** "If … is ready at the start of your influence phase, you get +N
   *  transfers." */
  transfers?: number;
  /** "Does not lock for blocking an ally or a vampire with capacity 4 or
   *  less" / "…when she successfully blocks a vampire with a capacity
   *  below 4". */
  noLockForBlocking?: { allies?: true; vampireCapacityAtMost: number };
  /** "(You and) X can play cards requiring a Y as if …". */
  playsAs?: { clans?: string[]; titles?: VampireTitle[]; controllerToo?: true };
  /** "Each Methuselah gets", "your prey gets", "for each location you
   *  control", "while … is in combat". */
  handSizeAura?: { amount: number; who: "you" | "each" | "prey"; whileReady?: true; whileInCombat?: true; perLocation?: true };
  /** The ability text past the sect and title clause; absent when it
   *  prints none, and then no `hand:use` is offered. */
  ability?: string;
  /** The action its ability prints ("as a +1 stealth Ⓓ action"). */
  action?: {
    stealth?: number;
    directed: boolean;
    /** As on a hand card's mode: its player says which (§9.9). */
    aim?: "either";
    /** "…an action that costs 1 pool": paid on success (p. 27). */
    cost?: { pool?: number; blood?: number };
  };
  /** "While she is ready, you get +1 hand size": ENFORCED through the
   *  conditional static a built crypt card uses (owner answer 5). */
  handSize?: { amount: number; whileReady: boolean };
  /** The damage its ability prints outside a strike (§12.2). */
  damage?: HandDamage;
  /** "He does not unlock as normal during his next unlock phase" (§12.6):
   *  the window offers the `skipUnlock` tool. */
  skipUnlock?: true;
  /** "You may look at the top card of your library" (Kurt Densch, §13.3):
   *  the window offers the `lookLibrary` tool. */
  look?: HandLook;
  /** "Theo can enter combat with a minion as a Ⓓ action" (§12.4): the
   *  built crypt rush (`CardSpec.rush`), its target chosen at announcement
   *  (p. 25) and re-asked at resolution. */
  rush?: {
    targets: "minion" | "vampire";
    lockedOnly?: true;
    othersOnly?: true;
    controlledBy?: "predatorOrPrey";
    vampireMaxCapacity?: number;
    youngerOnly?: true;
    olderOnly?: true;
    stealth?: number;
    cost?: { blood?: number; pool?: number };
  };
  /** "When Michael enters combat, you may draw 1 card" (§12.4): its window
   *  opens for its player as each combat it is in begins. */
  entersCombat?: true;
  /** "Allies cannot block her" (Stanislava, §12.3): the static Libertas
   *  uses, so `mayAttemptBlock` bars a bot's ally as it bars a person's. */
  alliesCannotBlock?: true;
  /** "Toreador and Toreador antitribu cannot block Antoinette", "Vampires
   *  with capacity 3 or less cannot block Sha-Ennu" (§12.3): the static
   *  Rexton and Cloak of the Abalone use. */
  cannotBeBlockedBy?: { kinds?: Array<"ally" | "vampire">; clans?: string[]; maxCapacity?: number; minCapacity?: number };
  /** "Reginald gets +1 strength in combat with a Tremere or Tremere
   *  antitribu. He cannot block vampires of those clans or take actions to
   *  enter combat with them" (§12.10.4, question 14): the clan list, read
   *  into Tyler McGill's `cannotBlockClans`, the `cannotRushClans` static
   *  and one `inCombatWith` strength static per clan. */
  clanFoes?: { clans: string[]; strength: number };
  /** "If Venere is in torpor during your unlock phase, he may burn 1 blood
   *  to move to your ready region" (§12.5 path 1): an ability, not the
   *  leave-torpor action (p. 34), so it can't be blocked. */
  torporToReady?: true;
  /** "Jibade gets +1 stealth when recruiting, employing, or taking an
   *  action to put a vampire in play" (§12.5 path 2): two conditional
   *  stealth statics, on ally/retainer actions and on `putsVampireInPlay`
   *  actions. One action card can't match both. */
  recruitOrPutStealth?: number;
  /** "Allies and retainers cost him 1 less blood or pool" (Jibade) or
   *  "Actions to put vampires in play cost Azaneal -1 blood or pool"
   *  (Azaneal): a built `playCostMod` on the bearer, so the engine charges
   *  it and its gate (§12.5 path 2). `amount` is the cut, positive. */
  costCut?: { amount: number; on: "allyRetainer" | "putsVampireInPlay" };
  /** "He gets +1 stealth during recruit and employ actions" (Guillaume
   *  Giovanni, Sébastien Goulet; §12.5 path 3a): Jibade's ally/retainer
   *  stealth static alone. */
  recruitEmployStealth?: number;
  /** "She can recruit a werewolf ally as if she met the requirements of
   *  playing that card" (§12.5 path 3a): the ally tags waived. */
  recruitsAsThoughRequired?: string[];
  /** "If Enkidu successfully performs an action to employ a retainer, he
   *  unlocks at the end of the turn" (§12.5 path 3a). */
  unlockAfterSuccessfulPlay?: PlayCostCardType[];
  /** §12.5 path 3b: "Once each combat, before range is determined, Fatima
   *  can equip with a weapon from your hand (requirements and cost apply
   *  as normal)" (`once`, White Lily too), and Castiel's "If Castiel is in
   *  combat and does not have a melee weapon before range is determined,
   *  he can equip with a melee weapon from your hand" (`unlessHolding`:
   *  not while he holds equipment with these tags). The built
   *  `playFromHand`, offered as its ability in `combat.beforeRange`. */
  combatEquip?: { tags: string[]; once?: true; unlessHolding?: string[] };
  /** "Bindusara can take an action to allow you to search your library
   *  for an Arcane Library, Elder Library or Fragment of the Book of Nod
   *  and put that card in play. (Pay cost as normal.) Shuffle your library
   *  afterward." (§12.10.2 question 11): its action's success raises the
   *  built search, for these cards by name, in place of the hand window. */
  actionSearch?: { names: string[] };
  /** "Cards requiring Quietus [qui] cost Izhim 1 fewer blood", "Master
   *  cards targeting Walker cost you 1 additional pool" (§12.10.1, question
   *  7): each cost sentence read into the built `playCostMod` shape it
   *  fits, so the engine charges it and its gate. */
  playCostMods?: PlayCostMod[];
  /** "Rescuing a vampire from torpor costs Miriam -1 blood": Doc Martina's
   *  built `rescueDiscount` (§12.10.1). */
  rescueDiscount?: { amount: number };
  /** An ADVANCED vampire's `[MERGED]` line, when the merge can be played;
   *  empty for one that prints none. A def saved before December 24, 2026
   *  has neither field, so its vampire never merges.
   *  docs/hand-play-merge-design.md §2 */
  merged?: HandMergedLine;
  /** Why an advanced vampire can't merge, when its line can't be played. */
  mergeRefused?: string;
  text: string;
  image?: string;
}

/** What a `[MERGED]` line gives (p. 37). It applies only while the vampire
 *  is merged. docs/hand-play-merge-design.md §2 */
export interface HandMergedLine {
  /** The engine's, as for a built merge (`CardHandler.merged`). */
  sect?: Sect;
  title?: VampireTitle;
  city?: string;
  /** The text that the player applies, in the advanced card's window. */
  ability?: string;
  /** "Appolonius can enter combat with a minion as a Ⓓ action". */
  rush?: HandVampireDef["rush"];
  /** "While Dancin' Dana is in combat, you get +1 hand size". */
  handSizeAura?: HandVampireDef["handSizeAura"];
  /** "Gengis gets +1 level of Auspex [aus]" is 1, and "she has superior
   *  Spiritus [SPI]" is "superior". */
  disciplines?: Record<string, MergedLevel>;
}

/** A Discipline that a merge gives: one more level, or superior. */
export type MergedLevel = 1 | "superior";

/** The combat step a hand combat card is played in (docs/hand-play-design.md
 *  §9.5 step 4, owner answer 4): read from its printed shape, as
 *  `combatWindowFor` reads a built card's effects. */
export type HandCombatWindow =
  | "beforeRange"
  | "range"
  | "beforeStrikes"
  | "chooseStrike"
  | "press"
  | "damageResolution";

/** "Ⓓ Enter combat with …" played by hand as the built rush
 *  (`actionEnterCombat`; owner answer 4): the target terms `rushTargetOk`
 *  reads, and the "optional maneuver / press during that combat" riders. */
export interface HandRush {
  targets: "minion" | "vampire" | "ally";
  lockedOnly?: boolean;
  othersOnly?: boolean;
  olderOnly?: boolean;
  youngerOnly?: boolean;
  riders?: { maneuver?: number; press?: number };
}

/** The zones the move tool reaches (docs/hand-play-design.md §9.4 gap 4).
 *  `library` as a destination is "shuffled into the library"; as a source
 *  it is a search. `removed` is out of the game (p. 16). */
export type HandZone =
  | "hand"
  | "library"
  | "libraryTop"
  | "libraryBottom"
  | "ashHeap"
  | "removed"
  | "crypt"
  | "uncontrolled";

/**
 * A hand card's printed timing (docs/hand-play-design.md §9.4 gaps 1 and
 * 2): one value per printed sentence that a rule the engine already
 * enforces for built cards says the same way, plus the two block-attempt
 * rules built for it. `handSpecFor` maps each through one `Record`, so a
 * new value is a compile error until it is mapped. A sentence that matches
 * none is not read as a tag: the card is refused.
 */
export type HandTiming =
  /** "Only usable during a bleed action." */
  | "duringBleed"
  /** "Only usable as (when) the action is announced." [ANK 20190425] */
  | "asAnnounced"
  /** "Only usable during the polling step of a political action." /
   *  "Only usable during a referendum." */
  | "polling"
  /** "…before (any) votes and ballots are cast"; always with `polling`. */
  | "beforeVotesCast"
  /** "Usable by a locked vampire." (as well as an unlocked one). */
  | "alsoByLocked"
  /** "Only usable by a locked vampire." */
  | "byLocked"
  /** "Only usable after resolution of a successful action." */
  | "afterSuccessfulAction"
  /** "Only usable after resolution of a successful bleed." */
  | "afterSuccessfulBleed"
  /** "Only usable after action resolution (successful or not)." */
  | "afterAction"
  /** "Only usable after a vampire successfully bleeds you." */
  | "afterBledYou"
  /** "Only usable during an action directed at you (or a card you control)." */
  | "directedAtYou"
  /** "Only usable if a minion is bleeding you." */
  | "bleedingYou"
  /** "Only usable if a minion attempts to block." / "…if this vampire is
   *  blocked, before block resolution." */
  | "duringBlockAttempt"
  /** "Only usable if this vampire blocks, before block resolution." /
   *  "Only usable by a blocking vampire." */
  | "byBlockingMinion"
  /** "Only usable by a ready vampire other than the acting minion." */
  | "byOther"
  /** "(Only) usable by a ready unlocked vampire other than the acting
   *  minion." */
  | "byOtherUnlocked"
  /** "Cancel an action modifier (a reaction card) … as it is played": the
   *  line is played only in another card's as-played window (p. 7), where
   *  the window's cancel tool reaches the card being played (§9.4 gap 4,
   *  0.12.36). */
  | "asPlayed"
  // Combat timing (step 4, 0.12.37), each a rule `compileCombatCard`
  // already enforces for built cards.
  /** "Only usable at long range." */
  | "longRange"
  /** "Only usable at close range." */
  | "closeRange"
  /** "Only usable during (on) the first round of combat." */
  | "firstRound"
  /** "Not usable during (on) the first round of combat." */
  | "notFirstRound"
  /** "A vampire can play only one X at superior each combat." */
  | "oncePerCombatAtSuperior"
  /** "A vampire can play only one X at superior each round." */
  | "oncePerRoundAtSuperior"
  // §9.6 pattern A (0.12.39): who is acting or blocking, read through
  // `CardMode.actingIf` / `blockerIf`. "Younger" is younger than the
  // minion playing the card.
  /** "…if a younger vampire is acting." */
  | "actingYounger"
  /** "…if an ally or younger vampire is taking an action …" / "…if this
   *  vampire blocks an ally or younger vampire …" */
  | "actingAllyOrYounger"
  /** "…when a non-anarch minion is acting." */
  | "actingNotAnarch"
  /** "…when a vampire who is not Black Hand is bleeding you." */
  | "actingNotBlackHandVampire"
  /** "Not usable if the acting minion has Celerity [cel]." */
  | "actingNoCelerity"
  /** "Not usable if the acting minion has superior Celerity [CEL]." */
  | "actingNoSuperiorCelerity"
  /** "…other than the acting wraith." */
  | "actingWraith"
  /** "…if a younger vampire attempts to block …" */
  | "blockerYounger"
  /** "…if an ally or younger vampire attempts to block / blocks …" */
  | "blockerAllyOrYounger"
  /** "…when a Sabbat vampire attempts to block." */
  | "blockerSabbat"
  /** "Not usable if the blocking minion is an older vampire." */
  | "blockerNotOlder"
  /** "…when a vampire who does not have Fortitude [for] attempts to block …" */
  | "blockerNoFortitude"
  // §9.6 pattern B (0.12.40): what kind of action, through
  // `CardMode.actionIf`.
  /** "Only usable on an undirected action." */
  | "actionUndirected"
  /** "…as a directed action is announced." */
  | "actionDirected"
  /** "Not usable during a bleed or political action." */
  | "actionNotBleedOrPolitical"
  /** "Only usable during a bleed, hunt, or equip action." */
  | "actionBleedHuntEquip"
  /** "Only usable during an equip action." */
  | "actionEquip"
  /** "Only usable during a political action …" */
  | "actionPolitical"
  /** "…after blocks are declined." */
  | "afterBlocksDeclined"
  /** "…an action directed at a minion you control." */
  | "actionAtYourMinion"
  /** "…an action directed at a minion or location you control." */
  | "actionAtYourMinionOrLocation"
  /** "…an action to recruit or employ a wraith …" */
  | "recruitEmployWraith"
  /** "…an action to recruit or employ an animal …" */
  | "recruitEmployAnimal"
  /** "…an action requiring Necromancy [nec] or Giovanni …" */
  | "actionRequiresNecOrGiovanni"
  /** "Only usable if a Ventrue antitribu is hunting." */
  | "ventrueAntitribuHunting"
  // §9.6 pattern C (0.12.41): your minion's block.
  /** "…blocks an employ retainer action …" */
  | "actionEmploy"
  /** "…blocks a recruit ally action …" */
  | "actionRecruit"
  /** "Not usable by a blocking minion." */
  | "notByBlocker"
  /** "As above, but usable if a minion is attempting to block." on a line
   *  repeating an as-announced one. */
  | "asAnnouncedOrBlockAttempt"
  /** "Only usable by a vampire who successfully blocks …" / "…when this
   *  vampire successfully blocks …": the first window of the block's
   *  combat, by the blocking vampire. */
  | "successfulBlockByVampire"
  | "aboutToEnterCombatWithAlly"
  | "whenYourVampireEntersCombat"
  | "afterSuccessfulHunt"
  | "notDuringBleed";

/** A restriction on an OPPONENT a hand card prints that one of the
 *  engine's block bars enforces (docs/hand-play-design.md §9.5, answer 5).
 *  `chosenYoungerCannotBlock`: "Choose a younger vampire. The chosen
 *  vampire cannot block this action." `chosenNoReactions`: "…and the
 *  chosen vampire cannot play reaction cards during this action." */
export type HandRestriction = "chosenYoungerCannotBlock" | "chosenNoReactions";

/**
 * A limit a hand card prints on its own plays (owner answer 7, December 7,
 * 2026; docs/hand-play-design.md §9.5): ENFORCED, not refused. `scope` is
 * "each action", "each turn" or "in a game". `per` is whose plays count:
 * anyone's ("Only one Siphon can be played each turn"), the Methuselah's
 * ("A Methuselah can play only 1 Retribution in a game", "You may play
 * only one Patronage per turn") or the vampire's ("A vampire can play only
 * one Forced March each turn"). `level` and `disciplines` are "at
 * superior" and "at [val]": only plays of that line count, and only that
 * line is limited.
 */
export interface HandLimit {
  scope: "action" | "turn" | "game";
  per: "table" | "seat" | "vampire";
  level?: "basic" | "superior";
  disciplines?: string[];
}

/**
 * The printed data of a card played by hand on an Any card table
 * (docs/hand-play-design.md §5, §9.1). It travels in the game's setup and
 * then here, so the engine never reads the catalogue and a replay needs
 * none. Plain data, public to every seat: it is the card's printed face.
 */
export interface HandCardDef {
  name: string;
  /** Printed card types, such as "Action" or "Action Modifier". */
  types: string[];
  /** Printed costs; 0 when the card prints none. */
  poolCost: number;
  bloodCost: number;
  /** Each way to play it, one per Discipline line of the text: the codes
   *  it needs, all of them ("[ani][obf]" needs both), at one level. A
   *  card that needs no Discipline has one mode with none. `directed` is
   *  the line's "Ⓓ": Govern the Unaligned's basic mode is directed and
   *  its superior mode isn't. `bleed` is the line's "Ⓓ Bleed": an Action
   *  mode played as a bleed at the prey, whose hand window opens before
   *  the bleed's pool is burned (docs/hand-play-design.md §9.2). */
  modes: Array<{
    level: "basic" | "superior";
    disciplines: string[];
    directed: boolean;
    bleed: boolean;
    /** An action whose text can target its player's own side and another
     *  Methuselah's: the target decides whether it's directed (p. 25), so
     *  its player says which as they announce it, whatever `directed` says.
     *  Absent on a def saved before December 24, 2026, which keeps the
     *  printed Ⓓ's way (docs/hand-play-design.md §9.9). */
    aim?: "either";
    /** An action's starting stealth, from its printed "+N stealth action"
     *  (p. 24: "Unless otherwise noted on the card, these actions are at 0
     *  stealth"). Absent is 0. Since 0.12.35 (§9.4, owner answer 2). */
    stealth?: number;
    /** The timing printed on this mode's own line, beside the card's. */
    timing?: HandTiming[];
    /** A line of an action card that stays in play which doesn't put it
     *  there ("[obf] Draw 1 card from your crypt" on Clotho's Gift): it
     *  resolves as a one-shot action, and the card burns (0.12.58). The
     *  same for an action modifier's line ("[obf] +1 stealth" on Under My
     *  Skin, 0.12.64). */
    oneShot?: true;
    /** "Ⓓ Bleed any Methuselah" / "Ⓓ Bleed your predator or prey": the
     *  seats the bleed may aim at instead of the prey (§9.4 gap 3). */
    bleedAt?: "any" | "predatorOrPrey";
    /** An Action Modifier/Reaction line marked "[ACTION MODIFIER]" or
     *  "[REACTION]": the one way that line is played. Absent is both. */
    role?: "modifier" | "reaction";
    /** Restrictions on an opponent the mode prints and a block bar
     *  enforces (§9.5, answer 5). */
    restrictions?: HandRestriction[];
    /** A Combat card's line: the step it is played in, and whether it is
     *  the minion's strike for the round (step 4, 0.12.37). `unblocked`:
     *  the line's strike is "combat ends" and it prints "if this vampire
     *  was blocked while performing <the action>, the action continues as
     *  if unblocked" (§14.3, 0.13.48). `afterCombatBurn`: the line's
     *  strike is "combat ends" and it prints "the opposing minion burns N
     *  blood or life after combat ends (even at long range)" (§14.4,
     *  0.13.49). */
    combat?: { window: HandCombatWindow; strike?: true; unblocked?: HandUnblockedIf; afterCombatBurn?: number };
    /** An Action line that is "Ⓓ Enter combat with …": a rush (step 4). */
    rush?: HandRush;
    /** The damage the line prints outside a strike (§12.2). */
    damage?: HandDamage;
    /** The line's one-shot "does not unlock as normal" (§12.6). */
    skipUnlock?: true;
    /** §12.5 path 3b: an action whose whole effect plays a card from the
     *  hand onto the acting vampire, through the built `playFromHand`
     *  ("This vampire equips or employs an equipment or retainer from your
     *  hand. The cost of that card is reduced by 1 pool or by up to 2
     *  blood.", Jack of Both Sides). Like a rush, no window opens. */
    fetch?: {
      types: PlayCostCardType[];
      tags?: string[];
      costCut?: { pool: number; blood: number };
      /** §12.10.4: moved from an ash heap, not played from the hand (Kiss
       *  of Lachesis, Grasp the Ghostly): `PlayFromHandFilter.ashHeap`.
       *  `upkeep`: Grasp's "during your unlock phase, burn 1 pathos counter
       *  … remove the equipment from the game if it has no pathos counters",
       *  the `counterUpkeep` static on the moved card. */
      ashHeap?: { seats: "any" | "others"; cost: "halfOwnFreeOthers" | "free"; counters?: number; upkeep?: true };
      nonUniqueOnly?: true;
      nonLocationOnly?: true;
    };
    /** §12.10.4 build 2: a line whose whole effect moves a minion card
     *  from an ash heap into play (Possession, Daemonic Possession), the
     *  card chosen at announcement. No window opens. */
    revive?: AshRevive;
    /** §12.5 path 3c: a line whose whole effect searches the library (and,
     *  where printed, the hand) for a card the acting vampire plays, through
     *  the built `searchEquip`, asked at resolution (p. 48). "Search your
     *  library for an ally. This vampire recruits that ally" (The Summoning
     *  superior). No window opens. */
    search?: {
      types: PlayCostCardType[];
      tags?: string[];
      alsoHand?: true;
      costCut?: { pool: number; blood: number };
      /** Goblinism superior: any find to the hand, shown, or one carrying
       *  these tags (a haven) on the acting vampire instead. */
      toHand?: { intoPlayTags: string[] };
    };
  }>;
  /** "A vampire can play only one X each round / combat" (p. 32), per
   *  vampire, by the built `combatLimit` (step 4). */
  combatLimit?: "round" | "combat";
  /** "Grapple." — what a grapple cancel reads off the play (step 4). */
  keywords?: string[];
  /** Timing printed for the whole card, before its first Discipline line. */
  timing?: HandTiming[];
  /** A clan icon on a minion card is a requirement (p. 10). */
  requiresClans: string[];
  requiresSects: string[];
  /** Named titles from a "Requires" sentence; `requiresTitled` is "a
   *  titled vampire", any title. */
  requiresTitles: string[];
  requiresTitled: boolean;
  /** "Requires a non-titled vampire": no title at all (§13.12). */
  requiresUntitled?: true;
  /** "Requires a non-Anarch vampire": sects it must NOT be, as the
   *  catalogue spells them, like `requiresSects` (§13.12). */
  requiresNotSects?: string[];
  /** "Requires a (ready) vampire": an ally may not play it. Optional, as
   *  are the three below, so a def saved before step 3 still loads
   *  (docs/hand-play-design.md §9, step 3). */
  requiresVampire?: boolean;
  /** "Requires a non-sterile vampire" (p. 42). */
  requiresNonSterile?: boolean;
  /** "…with capacity 7 or more" / "…above 7": the least capacity, inclusive. */
  requiresCapacity?: number;
  /** "…of capacity less than 3" / "…5 or less": the most, inclusive. */
  requiresMaxCapacity?: number;
  /** "Requires a Black Hand vampire": a trait, not a title [LSJ 20070322],
   *  carried as a `blackHand` tag on the vampire's own crypt entry. */
  requiresBlackHand?: boolean;
  /** "Requires a Seraph" / "Requires an infernal vampire": the trait tag
   *  on the vampire's own crypt entry (§9.7 group 3, 0.12.48). */
  requiresTag?: "seraph" | "infernal";
  /** The limits it prints on its own plays (`HandLimit`). Since 0.12.36. */
  limits?: HandLimit[];
  /** Step 6 (0.12.55), an Equipment or Retainer card: put on the acting
   *  minion by an equip or employ action (pp. 20–22). `life` is a
   *  retainer's printed "with N life" (p. 22), its blood counters in play;
   *  `unique` its printed "Unique" (p. 17); `weapon` its printed weapon
   *  line, whose `melee` and `gun` become the entry's tags, as a built
   *  weapon's are. */
  life?: number;
  unique?: true;
  weapon?: { melee?: true; gun?: true };
  /** §14.2, an Ally card: its printed strength and bleed (its life is
   *  `life`), recruited through the built recruit-ally action. And the
   *  Disciplines of "can play cards requiring basic X as a vampire": the
   *  built `playsAsVampire`, at basic. */
  ally?: { strength: number; bleed: number; playsAsVampire?: string[] };
  /** A retainer's printed kind, from its header ("Gargoyle creature with 2
   *  life." is `["gargoyle", "creature"]`), carried as its tags in play, so
   *  "a gargoyle creature retainer" (Children of Stone) and "an animal
   *  retainer" find it as they find a built one (§12.5 path 3c). */
  kinds?: string[];
  /** Step 6: the text a permanent prints past its header. While it is in
   *  play its controller may open the hand window from it (`hand:use`),
   *  as a hand vampire's ability does. Absent when it prints nothing. */
  ability?: string;
  /** "Cannot be used during an action" (Heidelberg Castle, Germany): a
   *  timing limit on the card's own ability, so `hand:use` isn't offered
   *  while an action is under way (docs/hand-play-design.md §12.7). */
  useNotDuringAction?: true;
  /** The damage it prints outside a strike, which the `damage` tool deals
   *  (docs/hand-play-design.md §12.2). */
  damage?: HandDamage;
  /** Its one-shot "does not unlock as normal during their next unlock
   *  phase", which the `skipUnlock` tool applies (§12.6). */
  skipUnlock?: true;
  /** "Choose a vampire you control and an ally or younger vampire
   *  controlled by your prey. While the first chosen vampire is acting this
   *  turn, the other chosen minion cannot block or play reaction cards"
   *  (Blind Spot, §12.10.4): its window offers the `spotBar` tool, once. */
  spotBar?: true;
  /** "Look at the top three cards in your prey's library" (Steam Tunnels,
   *  §13.3): the window offers the `lookLibrary` tool. */
  look?: HandLook;
  /** "When a minion you control successfully bleeds, you may look at the
   *  top card of the library of the Methuselah being bled, and you may lock
   *  the Courier to discard that card" (Courier, §14.15): an ally's window
   *  that opens for its controller after each successful bleed by a minion
   *  they control, naming the bled Methuselah. Its `look` (whose `bled`) is
   *  offered there once; `lockToDiscard` offers, after the look, the lock of
   *  this ally and the discard of the card it saw, as one move. */
  bledLook?: { lockToDiscard?: true };
  /** "Courier gets -1 intercept when attempting to block a vampire" (an
   *  ally's own, §14.16): the signed amount, compiled to the built
   *  conditional static Carlton Van Wyk carries (`intercept` with
   *  `actingMinion: { kind: "vampire" }`), so `currentIntercept` applies it
   *  to this minion's block of a vampire's action and never of an ally's. */
  interceptVsVampires?: number;
  /** "Each chosen Methuselah gets a target counter" (Deploy the Hand,
   *  §13.2): the window offers the `seatCounter` tool for `name`, up to
   *  `cap` on a Methuselah ("may never have more than two"). */
  seatCounter?: { name: string; cap?: number };
  /** Its clause in the named Methuselah's own unlock phase (§13.2). */
  seatPhase?: HandSeatPhase;
  /** "Any minion may equip with any non-location equipment card in any
   *  Methuselah's ash heap as an undirected +1 stealth equip action …"
   *  (Filchware's Pawn Shop, §12.10.4 question 18): an action the location
   *  gives every seat's minions, offered by the engine. */
  ashHeapEquipAction?: { stealth: number };
  /** "The vampire with this card does not unlock as normal", on a card
   *  that goes on a minion: the built `bearerDoesNotUnlock` static
   *  (§12.6). */
  bearerDoesNotUnlock?: true;
  /** "When the … with this retainer is in combat, the opposing minion
   *  takes 1R damage during the initial strike resolution phase of each
   *  round, at long or close range" (Razor Bat): the built retainers'
   *  `combatRoundDamage` static (§12.2 shape 2). */
  combatRoundDamage?: { amount: number; ranged: boolean };
  /** Step 6: the action it grants the minion carrying it ("may … as a +1
   *  stealth Ⓓ action"), played as a hand vampire's printed action is. */
  action?: HandVampireDef["action"];
  /** Step 6: "A minion can have only one vehicle", "A vampire can have
   *  only one archetype": the built `exclusiveKey` (0.12.56). */
  exclusive?: string;
  /** §14.5, a master on a vampire (0.13.50): "This Black Hand vampire can
   *  enter combat with any younger non-Black Hand vampire as a Ⓓ action"
   *  (Shakar). The built `rushGrant` from its bearer, whose target terms
   *  `rushTargetOk` asks as the action is offered and again at resolution.
   *  Nothing of it is applied by hand. `blackHand`: "This BLACK HAND
   *  vampire", so the bearer must still be Black Hand when the action is
   *  offered (§14.16, `rushGrant.who.blackHand`). */
  bearerRush?: { blackHand?: true; targets: "vampire" | "minion"; youngerOnly?: true; notBlackHand?: true };
  /** Step 6 (0.12.56), a Master card that stays in play: its kind's tags
   *  ("location", "huntingGround", "archetype", "investment"), and where
   *  it goes. With no `attach` it goes into its controller's region; with
   *  one, on a vampire or minion chosen as it is played, the built master
   *  `attach` (p. 17). */
  staysInPlay?: {
    tags: string[];
    attach?: {
      scope: "own" | "any";
      kind?: "vampire";
      readyOnly?: true;
      /** §14.5, a qualified placement (0.13.50): "Put this card on a
       *  Black Hand vampire", "…on a Toreador", "…on a Sabbat vampire",
       *  "…on a vampire with capacity 8 or more", "…on a Gangrel or Gangrel
       *  antitribu". Each is the built master `attach` filter of the same
       *  name (`attachTargets`); `clans` is its `anyOf` union. */
      blackHand?: true;
      clan?: string;
      clans?: string[];
      sect?: Sect;
      minCapacity?: number;
    };
    /** An action card that puts itself in play on success (0.12.58):
     *  "Put this card on this acting vampire" is the built `attachSelf`;
     *  without it, "Put this card in play" is the built
     *  `putInPlayOnSuccess`, into its player's region. On an action
     *  modifier (0.12.64) or a reaction (0.12.65), "…and put this card on
     *  this vampire" is the built `afterResolutionAttach`, on the minion
     *  that played it: the acting one, or the reacting one. On a combat
     *  card (0.12.66), the built `attachInCombat` self, on the combatant. */
    onActor?: true;
    /** "…in play with N counters". */
    counters?: number;
    /** "…, locked." */
    locked?: true;
    /** A political action that puts itself in play when its referendum
     *  passes (0.12.61), through the built `refPutInPlay` (on the calling
     *  vampire with `onActor`, else into the caller's region) or, with
     *  `chosen`, the built `refAttachToChosen` on the vampire the terms
     *  name. */
    chosen?: { sect?: Sect; clan?: string; ready?: true };
    /** "…to represent the unique Sabbat title of Archbishop of <city>"
     *  (Crusade), "…Camarilla title of Prince of <city>" (Praxis Seizure):
     *  the built `grantsTitle` and `grantsTitleCity`. */
    title?: { title: "prince" | "archbishop"; city: string };
    /** "If this vampire is <clan>, they unlock during your next discard
     *  phase": the built `unlockBearerAtNextDiscardIfClan`. */
    unlockIfClan?: string;
    /** "…and if this vampire is not <clan>, lock all <clan>. In this
     *  referendum, each ready <clan> gets +1 vote" (Praxis Seizure: Venice):
     *  the built `lockAllOfClanUnlessBearer` and `voteBonusClan`. */
    clanRider?: string;
    /** "<Who> may call a referendum to burn this card as a +1 stealth
     *  political action": the built `vulnerableTo`. */
    burnable?: { sect?: Sect; titled?: true };
    /** "Put this card on the acting vampire; they become Anarch and unlock.
     *  If this vampire changes sects, burn this card" (Go Anarch, §13.12):
     *  the built `attachSelf` with `becomesSect`, `unlockActor` and the
     *  `burnOnSectChange` static. The three are printed together. */
    becomesSect?: Sect;
  };
  text: string;
  /** The card's KRCG scan, for the screen only: a hand card has no
   *  registry entry to take it from. Absent on a def saved before step 3. */
  image?: string;
}

export interface GameState {
  /** Clockwise table order; the prey of seats[i] is the next standing seat
   *  clockwise (p. 15). */
  seats: SeatState[];
  /** An Any card table, where cards not built yet are played by hand, and
   *  the printed data of each such card in the game. Absent on a Whole
   *  cards only table. docs/hand-play-design.md §3, §9.1 */
  handPlay?: {
    cards: Record<string, HandCardDef>;
    /** Vampires dealt though not built, by KRCG id (step 5). Optional, so
     *  a game saved before 0.12.46 still loads. */
    vampires?: Record<string, HandVampireDef>;
  };
  /** The host's "Play cards by hand" switch, for BUILT cards. Absent until
   *  it is first used, which means off. Apart from `handPlay`, which means an
   *  Any card table in many places. Set only by `HandPlaySwitched`.
   *  docs/hand-play-built-cards-design.md §7 */
  handPlayBuilt?: { on: boolean };
  edge: SeatId | null;
  /** What the next predator to be paid for an oust earns instead of
   *  `OUST_POOL` (Political Flux). Absent most of the time. Public.
   *  docs/laibon-design.md §5 question 11 */
  nextOustPool?: number;
  /** "The next referendum called by any vampire thereafter passes
   *  automatically" (Charming Lobby): waiting, however long it takes, for a
   *  vampire of any Methuselah [PIB 20110719]. A blood hunt isn't called by a
   *  vampire, so it doesn't use this up [TOM 19950921]. One flag is enough:
   *  a second Lobby's referendum uses the waiting one up before it can arm
   *  another. Public. docs/laibon-design.md §2, K8 */
  nextReferendumAutoPasses?: true;
  frames: Frame[];
  eventLog: GameEvent[];
  /** The most recent referendum that reached its tally, and the votes each
   *  vampire cast in it: "a vampire who cast any votes in the most recent
   *  referendum (must be since your last turn)" (Tribunal Judgment). A
   *  cancelled referendum is never tallied and leaves none (owner ruling
   *  2026-10-24). docs/vampire-votes-design.md §4.6 */
  lastReferendum?: { turnNumber: number; votesByMinion: Record<MinionId, number> };
  /** A PASSED referendum whose effect is still being applied. Opened just
   *  before `applyReferendum`, closed by settle once the frame stack is back
   *  to `depth` — so it spans every choice the effect raises: Ancient
   *  Influence pays out only when the LAST seat answers. `lost` is each
   *  seat's ACTUAL pool decrease while it is open (Poison Pill measures it).
   *  Plain data, so a save taken mid-effect resumes it.
   *  docs/referendum-outcomes-design.md §4.1 */
  referendumAftermath?: {
    actionId: ActionId;
    caller: SeatId;
    callingMinion: MinionId | null;
    depth: number;
    lost: Record<SeatId, number>;
    riders: ReferendumAfterEffect[];
  };
  /** Event card NAMES put into play this game. *"Each event card may only
   *  be played once each game"* (p. 37) — a bar that outlives the card
   *  itself (it still bars a second copy after the first is burnt), so it
   *  lives on the game rather than on a seat or a card.
   *  docs/events-design.md §1 */
  eventsPlayed?: string[];
  /** *"Do not replace as long as this card is in play"* (Dragonbound) —
   *  the replacement draw waits on the card LEAVING PLAY, which is not a
   *  phase and not an action, so it cannot be counted on a seat the way
   *  `delayedDraws` is. Keyed by the card that is holding it up.
   *  docs/gehenna-events-design.md §3 */
  drawWhenLeavesPlay?: Array<{ seat: SeatId; cardId: CardInstanceId; by?: PlayedBy }>;
  /** *"Do not replace until a vampire commits diablerie / moves from torpor
   *  to the ready region / until your prey is ousted"* — a replacement draw
   *  waiting on a CONDITION rather than a phase. Released at the one event
   *  that answers it, and *"is not replaced until the condition is met,
   *  even if [the card] is burned"* [LSJ 20080805] — so it is held on the
   *  game, not on the card. docs/gehenna-taxes-design.md §1 */
  drawWhenCondition?: Array<{ seat: SeatId; until: DelayedDrawCondition; by?: PlayedBy }>;
  /** Replacements that have come due. One waits here while its owner still
   *  has a discard to make for a hand size that fell at the same moment, and
   *  while a combat or a turn that has ended is being closed.
   *  docs/held-hand-size-design.md §3 */
  drawsDue?: DrawDue[];
  /** Replaying (seq, option) pairs through the same engine version and RNG
   *  seed reproduces the game exactly (§7). */
  commandLog: CommandLogEntry[];
  decisionSeq: number;
  rngState: number;
  /** Counter behind generated action ids. Part of the state, like
   *  `rngState`, so that replaying a command log in a fresh engine — undo,
   *  a loaded save, a batch of AI games in one process — reproduces the
   *  SAME ids, not just the same game. Optional: undefined means 0, so
   *  existing fixtures need no change. */
  idSeq?: number;
  /**
   * WHO HAS LOOKED AT WHICH CARD — seat → the card instances that seat has
   * been shown and therefore still knows.
   *
   * This is the one thing structural masking cannot express, and it was
   * recorded as a gap from the day `PlayerView` was finished: an effect
   * that reveals a hand means the viewer keeps knowing those cards
   * afterwards, and `redactFor` is a pure function of the ZONE a card is
   * in, which has not changed.
   *
   * It became real with Revelations (101627): "look at your prey's hand
   * and discard one card of your choice from it". A hotseat human simply
   * remembers the cards they saw and did not take; an AI seat had nothing
   * to remember them with.
   *
   * Keyed by CARD INSTANCE, and deliberately never expired. You saw that
   * physical card; while it stays where it was, you still know it, and if
   * it is played or discarded it becomes public anyway. Optional — the
   * `idSeq` precedent — so every fixture and saved command log is
   * untouched. docs/knowledge-design.md
   */
  knowledge?: Record<SeatId, CardInstanceId[]>;
  /** Engine safeguard (not a game rule): a turn limit after which the game
   *  ends with no winner. Used by the fuzz harness; null = unlimited. */
  maxTurns: number | null;
  /**
   * Tournament scoring (VEKN 3.7), and the time limit the table was set
   * up with (null: none). Absent on every other game. In the state, as
   * `handPlay` is, because it changes the rules a replay plays by.
   * docs/meialua-ideas-design.md §9.4.2
   */
  tournament?: { timeLimitMs: number | null };
  /** Where time was called (`TimeCalled`), so the engine can tell when
   *  that action or phase is over. Absent until then. */
  timeCalled?: { turnNumber: number; phase: TurnPhase };
}

/** The table commands (docs/meialua-ideas-design.md §9.4.3): not any
 *  seat's decision, so never among the options, but sent through `choose`
 *  and kept in the command log, so a replay ends the same way. */
export const TIME_UP = "table:timeUp";
export const AGREED_DRAW = "table:draw";
/** `table:concede:<seat>` (VEKN 3.5, §9.4.9): every seat still in but
 *  `<seat>` concedes to it. */
export const CONCEDE = "table:concede:";
export function concedeTo(winner: SeatId): string {
  return `${CONCEDE}${winner}`;
}
/** The host's "Play cards by hand" switch, on any table, with or without
 *  tournament rules. docs/hand-play-built-cards-design.md §7 */
export const HAND_PLAY_ON = "table:handPlay:on";
export const HAND_PLAY_OFF = "table:handPlay:off";
/** Is this command the switch? A rewind steps over it: it is not a move. */
export function isHandPlaySwitch(id: string): boolean {
  return id === HAND_PLAY_ON || id === HAND_PLAY_OFF;
}
export function isTableCommand(id: string): boolean {
  return id === TIME_UP || id === AGREED_DRAW || id.startsWith(CONCEDE) || isHandPlaySwitch(id);
}
/** Is the switch on? Absent means it was never used, which is off. */
export function handPlayBuiltOn(state: GameState): boolean {
  return state.handPlayBuilt?.on ?? false;
}

/**
 * The game win (VEKN 3.7.1): "at least 2 VP and more VP than any other
 * player". A tie at the top is no game win. Under tournament scoring this
 * is the winner, whatever ended the game.
 */
export function gameWinner(seats: readonly SeatState[]): SeatId | null {
  return Math.max(...seats.map((s) => s.victoryPoints)) < 2 ? null : mostVictoryPoints(seats);
}

/**
 * The winner of an ordinary game: "the Methuselah with the most victory
 * points, even if they have been ousted. In the case of a tie there is no
 * winner of the game" (p. 37).
 */
export function mostVictoryPoints(seats: readonly SeatState[]): SeatId | null {
  const best = Math.max(...seats.map((s) => s.victoryPoints));
  const top = seats.filter((s) => s.victoryPoints === best);
  return top.length === 1 ? top[0]!.id : null;
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

export function getSeat(state: GameState, id: SeatId): SeatState {
  const seat = state.seats.find((s) => s.id === id);
  if (!seat) throw new Error(`unknown seat: ${id}`);
  return seat;
}

export function getMinion(state: GameState, id: MinionId): MinionState {
  const m = findMinion(state, id);
  if (!m) throw new Error(`unknown minion: ${id}`);
  return m;
}

/** Null-safe lookup — a burned minion (ally) simply no longer exists. */
export function findMinion(state: GameState, id: MinionId): MinionState | null {
  for (const seat of state.seats) {
    // A plain loop: this is the most-asked question in the engine.
    for (const m of seat.minions) if (m.id === id) return m;
  }
  return null;
}

export function standingSeats(state: GameState): SeatState[] {
  return state.seats.filter((s) => !s.ousted);
}

/**
 * Whose game TURN it is — the turn frame sits at the bottom of the stack.
 *
 * Not the same question as "whose decision is it": most phase windows are
 * offered to every seat in impulse order, so a seat can be answering
 * something in the middle of somebody else's turn. Cards that say "during
 * your X phase" compare their controller to this.
 *
 * Here rather than only inside the engine because a second caller
 * appeared — the pass timer has to know whether a decision is off-turn
 * (docs/pass-timeout-design.md §2) — and one question asked in two places
 * drifts. `VtesEngine.turnSeat` delegates to it.
 */
export function turnSeatOf(state: GameState): SeatId {
  const tf = state.frames[0];
  return tf && tf.kind === "turn" ? tf.seat : state.seats[0]!.id;
}

export function findUncontrolled(
  state: GameState,
  seatId: SeatId,
  minionId: MinionId,
): UncontrolledEntry {
  const entry = getSeat(state, seatId).uncontrolled.find(
    (u) => u.card.id === minionId,
  );
  if (!entry) throw new Error(`no uncontrolled vampire ${minionId} for ${seatId}`);
  return entry;
}

/** One side's combat-long bars. The three booleans bar a move outright;
 *  the optional four bar ONE DIRECTION, which is what a card that prints a
 *  direction means: "cannot maneuver to close range, press to continue
 *  combat" (Terror Frenzy), "cannot use maneuvers to maneuver to long
 *  range, cannot use presses to end combat" (Drawing Out the Beast). Read
 *  only through `maneuverBarred` and `pressBarred`.
 *  docs/commons-design.md §2 */
export interface CombatRestrict {
  maneuver: boolean;
  press: boolean;
  equipment: boolean;
  noManeuverToClose?: boolean;
  noManeuverToLong?: boolean;
  noPressToContinue?: boolean;
  noPressToEnd?: boolean;
  /** "Opposing minion cannot play any strike cards for the duration of this
   *  combat" (Thoughts Betrayed superior). Asked of every play in
   *  `strikeCardBarred`. docs/sabbat-clans-design.md §8 */
  strikeCards?: boolean;
}

/** Is `side` barred from maneuvering NOW? A maneuver always flips the
 *  range (p. 29), so its direction is the current range's opposite. The
 *  one question every maneuver source asks: a credit, a card, a weapon. */
export function maneuverBarred(cf: CombatFrame, side: "acting" | "opposing"): boolean {
  const r = cf.restrict[side];
  if (r.maneuver) return true;
  return cf.range === "close" ? !!r.noManeuverToLong : !!r.noManeuverToClose;
}

/** Does `side` strike this sub-round? Both minions in the normal pair; in
 *  an additional sub-round, only those with additional strikes (p. 32). */
export function strikeParticipant(cf: CombatFrame, side: "acting" | "opposing"): boolean {
  return cf.strikeRound === "normal" || cf.additionalStrikes[side] > 0;
}

/**
 * The next side to choose a strike this sub-round, or null when every
 * participant has chosen. The one question the engine and every in-play
 * strike source (a weapon, an ally's own strike, a granted one) ask.
 *
 * NOT "`strikes.acting === null` means the acting side": in an additional
 * sub-round a non-participant's strike stays null throughout, which hid the
 * weapon of the one side that was striking. The acting minion chooses first
 * (p. 30) unless a card has swapped the order this round (Rapid Thought
 * superior, docs/round-sequencing-design.md §2).
 */
export function nextStriker(cf: CombatFrame): "acting" | "opposing" | null {
  const order: ("acting" | "opposing")[] = cf.opposingChoosesFirst
    ? ["opposing", "acting"]
    : ["acting", "opposing"];
  for (const side of order) {
    if (strikeParticipant(cf, side) && cf.strikes[side] === null) return side;
  }
  return null;
}

/**
 * Is the strike `side` chooses now fixed by a card: "this minion's initial
 * strike this round WILL BE strike: hand strike" (Haymaker), or "1 additional
 * strike: DODGE" (Wind Dance superior)? The engine offers that strike alone,
 * and every strike source in play asks here and offers nothing.
 * docs/brujah-camarilla-design.md §13.8
 */
export function strikeForced(cf: CombatFrame, side: "acting" | "opposing"): boolean {
  return cf.strikeRound === "normal"
    ? (cf.forcedHandStrike?.[side] ?? null) !== null
    : cf.forcedAdditionalStrike[side] !== null;
}

/**
 * May `side` NOT use the maneuver of this strike card or weapon? Using it
 * chooses the strike (p. 29), so it needs a strike to choose: "minions that
 * cannot strike, cannot play or use the maneuver from a strike"
 * [LSJ 20001126], and a minion that has used one "cannot use a second strike
 * card or weapon to maneuver again in the same round" (p. 29). The one
 * question for both sources, beside `maneuverBarred`.
 * docs/lasombra-design.md §8.5
 */
export function strikeManeuverBarred(
  cf: CombatFrame,
  side: "acting" | "opposing",
  cardId: CardInstanceId,
): boolean {
  const committed = cf.committedStrike[side];
  if (committed !== null && committed !== cardId) return true;
  if (cf.suppressStrikesRound === cf.round) return true;
  const minion = side === "acting" ? cf.acting : cf.opposing;
  return cf.strikeBarred?.round === cf.round && cf.strikeBarred.minion === minion;
}

/** Let go of a strike card's held strike and its commitment, both of which
 *  are for the initial strike of the round only (p. 30). Returns it. */
export function releaseHeldStrike(cf: CombatFrame, side: "acting" | "opposing"): Strike | null {
  const held = cf.heldStrike?.[side];
  if (!cf.heldStrike || !held) return null;
  delete cf.heldStrike[side];
  if (!cf.heldStrike.acting && !cf.heldStrike.opposing) delete cf.heldStrike;
  cf.committedStrike[side] = null;
  return held;
}

/** Is there "already a combat queued" [RTR 20020501]? Psyche!'s rematch
 *  after this one, or a combat queued on the action (Hedonism). The one
 *  question for every card that queues another: Psyche! and Akram.
 *  docs/brujah-camarilla-design.md §14.2 */
export function combatQueued(state: GameState, cf: CombatFrame): boolean {
  if (cf.rematch) return true;
  return state.frames.some((f) => f.kind === "action" && f.queuedCombats.length > 0);
}

/** The combatants that burn as this combat ends: an ally that exists only
 *  for one fight (Blood Brother Ambush), and a striker whose own strike
 *  burns him then (Escaped Mental Patient). Total, because either may be
 *  gone already. */
export function burnedAtCombatEnd(state: GameState, cf: CombatFrame): MinionId[] {
  const oneFight = [cf.acting, cf.opposing].filter((id) =>
    findMinion(state, id)?.attached.some((p) => p.statics.burnAtCombatEnd),
  );
  const struck = (cf.burnAtCombatEnd ?? []).filter((id) => findMinion(state, id));
  return [...new Set([...oneFight, ...struck])];
}

/** Has an effect already SET this round's range? The one question every
 *  set-the-range option asks before it is offered, and again as it
 *  resolves: "if another effect was already setting that round's range,
 *  that effect has priority" [PIB 20120214]. Hand play §14.17.5. */
export function rangeAlreadySet(cf: CombatFrame): boolean {
  return cf.rangeSetThisRound === true;
}

/**
 * "If this vampire was blocked [while performing an action], the action
 * continues as if unblocked" (Torrent, Form of Mist, a hand line by hand,
 * §14.3): the action whose block made `cf`, when `minion` is that action's
 * actor and it is still blocked by `cf`'s opponent; null otherwise. Never
 * the blocker, who wasn't blocked. The combat came from a block
 * [RTR 19970630], of the nearest action below it. The one question every
 * `continueAction` rider asks before it is queued. Hand play §14.17.12.
 *
 * `cond` is the action the card names: "a non-bleed non-political action"
 * (Shadow Body, built and by hand). A political action is known by the
 * frame's flag, as `viewFor` knows it.
 */
export function blockedActionOf(
  state: GameState,
  cf: CombatFrame,
  minion: MinionId,
  cond: HandUnblockedIf = "any",
): ActionFrame | null {
  if (!cf.fromBlock || cf.acting !== minion) return null;
  const at = state.frames.indexOf(cf);
  for (let i = at - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind !== "action") continue;
    if (f.acting !== minion || f.step !== "blocked" || f.blockedBy !== cf.opposing) return null;
    if (cond !== "any" && f.actionKind === "bleed") return null;
    if (cond === "nonBleedNonPolitical" && f.political === true) return null;
    return f;
  }
  return null;
}

/** The reason a set-the-range option gives when `rangeAlreadySet` refuses
 *  it, so every gate shows the same words. */
export const RANGE_ALREADY_SET = "the range is already set this round";

/** Is `side` barred from pressing in this direction? `toContinue` false is
 *  a press to END, which only ever cancels a standing press (p. 32). */
export function pressBarred(
  cf: CombatFrame,
  side: "acting" | "opposing",
  toContinue: boolean,
): boolean {
  const r = cf.restrict[side];
  if (r.press) return true;
  if (toContinue) return !!r.noPressToContinue;
  return !!r.noPressToEnd || (cf.roundFrenzies ?? []).some((f) => f.on === side);
}

/** "Cannot use equipment", for the combat (Terror Frenzy) or for this round
 *  (Frenzy). Equipment already used stays used [TOM 19960326]. */
export function equipmentUseBarred(cf: CombatFrame, side: "acting" | "opposing"): boolean {
  return cf.restrict[side].equipment || (cf.roundFrenzies ?? []).some((f) => f.on === side);
}

/**
 * Can this side not use its WEAPONS? The one question for a weapon: every bar
 * on equipment, and "minions opposing Germaine in combat cannot use weapons"
 * (Count Germaine). His is read from his own cards each time, so it holds
 * exactly while he's the opponent, on either side of the combat, and nothing
 * has to be undone when the combat ends. docs/red-list-design.md §8
 */
export function weaponUseBarred(state: GameState, cf: CombatFrame, side: "acting" | "opposing"): boolean {
  if (equipmentUseBarred(cf, side)) return true;
  const foe = findMinion(state, side === "acting" ? cf.opposing : cf.acting);
  return foe?.attached.some((p) => p.statics.opposingCannotUseWeapons === true) ?? false;
}

/** Can this side not use this card in play? A weapon asks both bars, and any
 *  other equipment only its own. A card that became a weapon without being
 *  equipment (Zip Gun) is a weapon all the same. */
export function cardUseBarred(
  state: GameState,
  cf: CombatFrame,
  side: "acting" | "opposing",
  tags: readonly string[],
): boolean {
  return tags.includes("weapon") ? weaponUseBarred(state, cf, side) : equipmentUseBarred(cf, side);
}

/**
 * The statics through which equipment gives its bearer something in combat.
 * "The minion cannot use the discipline nor the maneuver provided if some
 * effect prevents him to use the equipment" [RTR 20010710], so
 * `syncBarredEquipment` withholds these while the bearer is barred.
 *
 * Not here: a maneuver or a press, which is counted as combat begins
 * (`equipmentCredits`), and what isn't the bearer using the card: a
 * drawback, a rule about the card itself (Eye of Hazimel can't be stolen),
 * the capacity from Reliquary: Akunanse Remains (the vampire is "one
 * generation older", and the ruling names only a Discipline and a maneuver),
 * and a draw that the card gives its controller (Learjet).
 * `tests/cards/equipment-bar.test.ts` sorts every static that built
 * equipment has into one group or the other. docs/anarchs-design.md §8.7
 */
export const EQUIPMENT_USE_STATICS = [
  "disciplineGrant",
  "disciplineGrants",
  "chosenDisciplineBoost",
  "strength",
  "playCostMod",
  "mandatoryFirstRoundPress",
] as const satisfies ReadonlyArray<keyof PermanentStatics>;

/** The unspent credits of one pool that `side` can use now: all of them,
 *  less the ones its equipment gave while it can't use equipment, or its
 *  weapons while it can't use those. docs/anarchs-design.md §8.7 */
export function usableCredits(
  state: GameState,
  cf: CombatFrame,
  side: "acting" | "opposing",
  pool: EquipmentCreditPool,
): number {
  const all = cf[pool]?.[side] ?? 0;
  const barred = equipmentUseBarred(cf, side)
    ? cf.equipmentCredits
    : weaponUseBarred(state, cf, side)
      ? cf.weaponCredits
      : undefined;
  return Math.max(0, all - (barred?.[side][pool] ?? 0));
}

/** Spend one of them. The equipment's goes first when it can be used: it's
 *  the one that a later bar would take away. A weapon's goes before other
 *  equipment's for the same reason. */
export function spendCredit(
  state: GameState,
  cf: CombatFrame,
  side: "acting" | "opposing",
  pool: EquipmentCreditPool,
): void {
  const all = cf[pool];
  if (!all || usableCredits(state, cf, side, pool) <= 0) throw new Error(`no ${pool} to spend`);
  all[side] -= 1;
  const own = cf.equipmentCredits?.[side];
  if (!own?.[pool] || equipmentUseBarred(cf, side)) return;
  const weapons = cf.weaponCredits?.[side];
  const fromWeapons = weapons?.[pool] ?? 0;
  if (weapons && fromWeapons > 0 && !weaponUseBarred(state, cf, side)) weapons[pool] = fromWeapons - 1;
  else if (own[pool] <= fromWeapons) return; // only a weapon's are left, and they can't be used
  own[pool] -= 1;
}

/** Ecstatic Agony's press: the cards of this side's minion that can still
 *  give one now. Damage has to have landed on it this round, and each card
 *  gives one press a combat. docs/anarchs-design.md §8.6 */
export function damagedPresses(
  state: GameState,
  cf: CombatFrame,
  side: "acting" | "opposing",
): PermanentInPlay[] {
  if (cf.damageTakenThisRound[side] <= 0) return [];
  return (findMinion(state, cf[side])?.attached ?? []).filter(
    (p) => p.statics.continuePressIfDamaged && !cf.usedThisCombat.includes(p.card.id),
  );
}

export function isReady(m: MinionState): boolean {
  // A vampire GOING to torpor has left the ready region already — the
  // combat it was in ends — even though it has not arrived (Minor Boon's
  // window). docs/boons-design.md §4
  // One about to be BURNED has left it too (Reform Body's window).
  return !m.inTorpor && !m.torporPending && !m.burnPending;
}

/** May act/block/react without a wake: ready and unlocked. With a wake, a
 *  locked minion may block and react (but is still locked, p. 44). */
export function canReact(m: MinionState): boolean {
  // Expulsion's "cannot play reaction cards, block …" is read here because
  // this predicate gates BOTH reaction enumeration and blockOptions — one
  // chokepoint for two of the card's three verbs (the third, casting
  // votes, is read in the vote enumeration).
  if (m.expelledThisTurn) return false;
  return isReady(m) && (!m.locked || m.awake);
}

/** May take an action: ready, unlocked, and not a just-recruited ally
 *  (p. 22 — the flag never gates blocking or reacting). */
export function canAct(m: MinionState): boolean {
  return !m.locked && nothingElseBarsActing(m);
}

/** May take an action that is "only usable by a locked vampire" (Force of
 *  Will): `canAct`'s twin, with the lock required instead of barred.
 *  docs/anarchs-design.md §8.7 */
export function canActLocked(m: MinionState): boolean {
  return m.locked && nothingElseBarsActing(m);
}

/** Everything but the lock that `canAct` asks. */
function nothingElseBarsActing(m: MinionState): boolean {
  if (!isReady(m) || m.cannotActThisTurn) return false;
  // The rulebook's "stuck" vampire (p. 47): a vampire with no blood MUST
  // hunt (p. 21), and all mandatory actions come before any others
  // (p. 19) — so one barred from hunting again this turn (Change of
  // Target) has an outstanding mandatory action it can never take, and
  // can perform NO action at all. Gated here rather than at each
  // enumerator so a card action cannot slip past it.
  // docs/end-action-design.md §4
  if (mustHunt(m) && (m.cannotRepeat ?? []).includes("hunt")) {
    return false;
  }
  return true;
}

/**
 * Does this vampire owe a MANDATORY hunt: "a ready vampire with no blood
 * must hunt" (p. 19), or "during this vampire's minion phase, he or she
 * must hunt, even if at capacity" (XTC-Laced Blood).
 *
 * The card's obligation is one hunt per minion phase, so announcing one
 * discharges it — `huntedThisPhase` is set at announcement, the Thirst
 * reading [LSJ 20050727]. The hungry vampire's is not: still at 0 blood,
 * they still must hunt. One question for the option list, the stuck-vampire
 * gate above, Uncontrolled Impulse's count and Restricted Vitae, which
 * would otherwise each spell it. docs/hunt-success-design.md §4
 */
export function mustHunt(m: MinionState): boolean {
  if (m.kind !== "vampire") return false;
  if (m.blood === 0) return true;
  return m.huntedThisPhase !== true && m.attached.some((p) => p.statics.mustHunt === true);
}
