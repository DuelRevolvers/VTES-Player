/**
 * Implemented V5 cards, as data (docs/card-primitives.md §6). Each spec's
 * krcgId/name/cost/discipline are cross-checked against the generated
 * registry by tests/cards/supported.test.ts, and each card has a
 * deterministic scenario test — both are required before an id is flipped
 * in config/supported.json (CLAUDE.md registry rules).
 */

import type { ActionFrame, CardHandler, CardInstanceId, CardPlayFrame, ChoiceFrame, ConditionalStatic, MinionId, EngineOps, GameState, HandlerRegistry, LegalOption, MinionState, PermanentInPlay, PermanentStatics, PlayContext, PlayCostCardType, SeatId, VampireTitle } from "../../engine/index.ts";
import { blockEligibleSeats, blockWouldSucceed, bleedAnnounceTax, bleedBarred, canReact, mayAttemptBlock, canAct, isMinionCardPlay, playCostFor, canGainBlood, capacityOf, CITY_TITLES, disciplinesOf, handSizeOf, minionHasTag, currentBleed, currentIntercept, currentStealth, findMinion, getMinion, getSeat, hasVoice, isReady, playOptionId, predatorOf, preyOf, referendumOpenToPlay, untargetableBy, vampireMayVote, vampireVotes, equipmentMovable } from "../../engine/index.ts";
import {
  allocToParams,
  applyReferendumRiders,
  cannotBeEquipped,
  compileSpec,
  controllerMeetsRequirements,
  enumerateAllocations,
  parseAlloc,
  seatControlsCopy,
  vulnerableGrant,
  employTargets,
} from "./compile.ts";
import type { CardSpec } from "./spec.ts";

/**
 * The eleven Discipline master cards (docs/derived-traits-design.md). One
 * printed text, one spec shape:
 *
 *   "Discipline. Put this card on a vampire. This vampire gets +1 level of
 *    <D> and +1 capacity. Cannot be put on a vampire with superior <D>."
 *
 * The V5 printings word the middle clause differently — "gains 1 level of
 * <D>. Capacity increases by 1: THE VAMPIRE IS ONE GENERATION OLDER" —
 * which is the same effect said more carefully, since capacity and
 * generation are two readings of one number (p. 11). Both printings are
 * in this list and neither needs its own shape.
 *
 * Both bonuses are derived at read time (`disciplinesOf`, `capacityOf`),
 * never written onto the minion — so they vanish correctly if the card
 * leaves play, with no bookkeeping.
 *
 * Reading on record: the text says "a vampire", not "a vampire you
 * control". Scoped to `own`, since handing an opponent's vampire a
 * Discipline level and a point of capacity is never a play anyone makes,
 * and it keeps the AI from generating one.
 */
function disciplineCards(): CardSpec[] {
  const all: Array<[number, string, string]> = [
    [100312, "Celerity", "cel"],
    [100572, "Dominate", "dom"],
    [101310, "Obfuscate", "obf"],
    [101424, "Potence", "pot"],
    [101498, "Protean", "pro"],
    [102277, "Oblivion", "obl"],
    // WAVE 18. Which five is not a preference: the pool requires exactly
    // eleven Disciplines, the six above covered six of them, and these are
    // the other five. The nine remaining Discipline masters (Chimerstry,
    // Dementation, Necromancy, Obtenebration, Quietus, Serpentis,
    // Vicissitude, Abombwe, Agent of Power) grant a Discipline NO card in
    // the pool requires, which is the Tradition Upheld shape — whole and
    // inert — so §0 keeps them out until §7 opens the clans that use them.
    // docs/discipline-masters-design.md
    [100070, "Animalism", "ani"],
    [100114, "Auspex", "aus"],
    [100774, "Fortitude", "for"],
    [101480, "Presence", "pre"],
    [101965, "Thaumaturgy", "tha"],
  ];
  return all.map(([krcgId, name, code]) => ({
    krcgId,
    name,
    cardType: "master" as const,
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer" as const,
      statics: { disciplineBoost: code, capacityBonus: 1 },
      tags: ["discipline"],
      // NOT `exclusiveKey`: a vampire may legally hold two different
      // Discipline cards, and even two of the SAME one (none → basic →
      // superior). The superior gate below is what stops a third.
      attach: {
        scope: "own" as const,
        kind: "vampire" as const,
        notSuperiorDiscipline: code,
      },
    },
    usable: [],
    modes: [{ level: "basic" as const, discipline: null, effects: [] }],
  }));
}

/** The generic single-blood hunting ground (docs/one-off-sweep.md): a
 *  unique location letting one ready vampire gain 1 blood each unlock
 *  phase, once per vampire per turn. ~13 cards share this exact text. */
function huntingGround(krcgId: number, name: string): CardSpec {
  return {
    krcgId,
    name,
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround"],
      huntingGround: { amount: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  };
}

/**
 * "Requires a Camarilla vampire. Title. If this referendum is successful,
 * put this card on the acting vampire to represent the unique Camarilla
 * title of Prince of <city>. This could lead to a contested title."
 *
 * The hunting-ground treatment for the Praxis Seizures: thirteen cards
 * that differ only in the city name, so one helper builds them all
 * (docs/pool-widening-design.md §6, tranche 3 wave 5).
 *
 * "This could lead to a contested title" describes what the rules already
 * do (p. 39, "any title to the same city") — but the engine's contest
 * detector gates on `registry[name].isUnique`, so DESCRIBING it is not
 * the same as being reachable. `unique: true` is what makes two Princes
 * of Chicago contest at all; without it the clause is printed and inert.
 *
 * Uniqueness here is the CITY — the card names one — so two copies in
 * play is a contest rather than an illegal state, and the engine already
 * models exactly that (docs/contested-design.md).
 */
function praxisSeizure(
  krcgId: number,
  city: string,
  capacityIfClan?: string,
  /** "…and if this vampire is not a <clan>, lock all <clan>. In this
   *  referendum, each ready <clan> gets +1 vote" (Istanbul) — the REGISTRY's
   *  clan name (docs/in-this-referendum-design.md §4). */
  clanRider?: string,
): CardSpec {
  return {
    krcgId,
    name: `Praxis Seizure: ${city}`,
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresSect: ["camarilla"],
    ...(clanRider !== undefined ? { referendumRiders: { voteBonusClan: clanRider } } : {}),
    permanent: {
      where: "bearer",
      // "If the prince is <clan>, his or her capacity increases by 1" — the
      // rider eleven cities add (docs/title-riders-design.md §2).
      statics:
        capacityIfClan !== undefined
          ? { capacityBonusIfClan: { clan: capacityIfClan, amount: 1 } }
          : {},
      tags: [`Prince of ${city}`],
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPutInPlay",
            onActor: true,
            grantsTitle: "prince",
            // WAVE 19: the city was in the TAG and nowhere else, so
            // `titleContestKey` — which keys prince/baron/archbishop on
            // the city ALONE — answered null for every card-granted
            // title. See the Crusade factory below.
            grantsTitleCity: city,
            ...(clanRider !== undefined ? { lockAllOfClanUnlessBearer: clanRider } : {}),
          },
        ],
      },
    ],
  };
}

/**
 * "+1 stealth action. Requires an Anarch with capacity 5 or more. Title.
 * Put this card on this Anarch to represent the unique Anarch title of
 * Baron of <city>. [While this Anarch is <clan> …, they get +1 vote
 * during referendums they call.] Vampires can call a referendum to burn
 * this card as a +1 stealth political action; during that referendum,
 * non-Anarch titles are worth -1 vote."
 *
 * The Praxis Seizure in the third sect — but taken by an ACTION rather
 * than won by a referendum, which is the whole difference and the reason
 * `attachSelf` had to learn to grant a title (docs/fee-stake-design.md).
 *
 * `unique: true` for the Praxis Seizure reason: two Barons of Boston is a
 * CONTEST, and the engine's contest detector gates on the registry flag.
 * The city rides in `grantsTitleCity` because `titleContestKey` keys a
 * baron on the city ALONE — the wave 19 finding, in a third place.
 */
function feeStake(krcgId: number, city: string, voteClan?: string[]): CardSpec {
  return {
    krcgId,
    name: `Fee Stake: ${city}`,
    cardType: "action",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresSect: ["anarch"],
    requiresCapacity: 5,
    permanent: {
      where: "bearer",
      statics: {},
      tags: [`Baron of ${city}`],
      vulnerableTo: {
        stealth: 1,
        via: "politicalAction",
        // "…non-Anarch TITLES are worth -1 vote": both halves matter, and
        // an untitled vampire has no title to devalue.
        refVoteModifier: { amount: -1, titledOnly: true, notSect: "anarch" },
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            grantsTitle: "baron",
            grantsTitleCity: city,
            ...(voteClan
              ? { statics: { votesWhenCalling: { amount: 1, bearerClan: voteClan } } }
              : {}),
          },
        ],
      },
    ],
  };
}

/**
 * "Requires a Sabbat vampire. Title. If this referendum passes, put this
 * card on the acting vampire to represent the unique Sabbat title of
 * Archbishop of <city>. This could lead to a contested title."
 *
 * The Praxis Seizure, in the other sect — same shape, same factory
 * treatment, `archbishop` (2 votes, p. 28) instead of `prince`.
 *
 * These are the cards that made the missing city visible. p. 39 says a
 * prince "can be contested by another vampire who claims ANY title to the
 * same city" and p. 41 rules archbishop the same way, so a Prince of
 * Chicago and an Archbishop of Chicago MUST contest — two different
 * cards, which card-level `isUnique` cannot see. Only `titleContestKey`
 * can, and it needs the city.
 *
 * The five Crusades that omit "this could lead to a contested title" are
 * built identically: that sentence is reminder text for a rule on p. 39,
 * not a clause, and the rule applies whether or not a printing repeats it.
 */
function crusade(krcgId: number, city: string, unlockIfClan?: string): CardSpec {
  return {
    krcgId,
    name: `Crusade: ${city}`,
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresSect: ["sabbat"],
    permanent: {
      where: "bearer",
      statics: {},
      tags: [`Archbishop of ${city}`],
      // "If this vampire is <clan>, they unlock during your next discard
      // phase" (docs/title-riders-design.md §3).
      ...(unlockIfClan !== undefined ? { unlockBearerAtNextDiscardIfClan: unlockIfClan } : {}),
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPutInPlay",
            onActor: true,
            grantsTitle: "archbishop",
            grantsTitleCity: city,
          },
        ],
      },
    ],
  };
}

/**
 * The twelve Crusades whose whole text is the shape above. The other
 * eleven each add a clan rider ("if this vampire is Tzimisce, they unlock
 * during your next discard phase", "if Lucita is in play…") naming a clan
 * or a vampire the pool does not have — inert by §0, and they cost
 * nothing the day §7 opens those clans.
 */
const CRUSADES: CardSpec[] = (
  [
    [100453, "Atlanta"],
    [100457, "Chicago"],
    [100458, "Detroit"],
    [100460, "Frankfurt"],
    [100462, "Houston"],
    [100465, "Mexico City"],
    [100466, "Miami"],
    [100467, "New York"],
    [100468, "Paris"],
    [100469, "Philadelphia"],
    [100470, "Pittsburgh"],
    [100472, "Toronto"],
    // WAVE 93: two of the "other eleven" name a clan the V5 crypt NOW HAS —
    // the recorded reason for leaving them out was a claim about the pool as
    // it was (docs/title-riders-design.md §3). The remaining nine name an
    // ANTITRIBU clan or Lucita, which it still does not.
    [100455, "Berlin", "Lasombra"],
    [100463, "Istanbul", "Tzimisce"],
  ] as Array<[number, string, string?]>
).map(([id, city, clan]) => crusade(id, city, clan));

const PRAXIS_SEIZURES: CardSpec[] = (
  [
    [101447, "Amsterdam"],
    [101449, "Atlanta"],
    [101452, "Boston"],
    [101455, "Chicago"],
    [101456, "Cleveland"],
    [101457, "Dallas"],
    [101458, "Dublin"],
    [101459, "Frankfurt"],
    [101462, "Houston"],
    [101464, "London"],
    [101465, "Miami"],
    [101469, "Seattle"],
    [102307, "York"],
    // WAVE 93: the plain shape, and never implemented — "Washington, D.C."
    // puts a full stop inside the city name, so whatever split the printed
    // text into sentences read "C." as a rider (docs/title-riders-design.md §1).
    [101472, "Washington, D.C."],
    // WAVE 93: "If the prince is <clan>, his or her capacity increases by 1."
    // Excluded until now for the rider, not for any clan the pool lacks —
    // every clan named here is in the V5 crypt (§2).
    [101448, "Athens", "Tremere"],
    [101450, "Barcelona", "Tremere"],
    [101451, "Berlin", "Ventrue"],
    [101453, "Brussels", "Nosferatu"],
    [101454, "Cairo", "Ventrue"],
    [101460, "Geneva", "Ventrue"],
    [101461, "Glasgow", "Gangrel"],
    [101466, "Monaco", "Toreador"],
    [101467, "Paris", "Toreador"],
    [101468, "Rome", "Brujah"],
    [101470, "Stockholm", "Malkavian"],
  ] as Array<[number, string, string?]>
).map(([id, city, clan]) => praxisSeizure(id, city, clan)).concat([
  // WAVE 94: "…and if this vampire is not an Assamite, lock all Assamites.
  // In this referendum, each ready Assamite gets +1 vote." Assamite is BANU
  // HAQIM in the registry — the clan-name lesson — and V5 has them.
  // Venice prints the same rider for Giovanni and stays out: whether the V5
  // Hecata answer to "Giovanni" is the owner's call
  // (docs/in-this-referendum-design.md §4).
  praxisSeizure(101463, "Istanbul", undefined, "Banu Haqim"),
]);

// Three of the six print a clan clause; the other three are the plain
// title (docs/fee-stake-design.md §4).
const FEE_STAKES: CardSpec[] = (
  [
    [100712, "Boston", ["Toreador"]],
    [100713, "Corte"],
    [100714, "Los Angeles"],
    [100715, "New York", ["Brujah"]],
    [100716, "Perth"],
    [100717, "Seattle", ["Gangrel"]],
  ] as Array<[number, string, string[]?]>
).map(([id, city, clans]) => feeStake(id, city, clans));

/**
 * The clan Justicars (docs/justicars-design.md).
 *
 * "Title. Choose a ready \<clan\>. Successful referendum means this card
 * is put on the chosen \<clan\> to represent the unique Camarilla title of
 * \<Clan\> Justicar. In this referendum, each \<clan\> gets +1 vote."
 *
 * The Praxis Seizure treatment: one shape, eight names, so one table
 * builds the specs and the same table builds the handlers, and neither
 * can gain a card the other has not.
 *
 * `camarillaOnly` is the clause four of them print and four of them do
 * not — "choose a ready CAMARILLA Lasombra" against "choose a ready
 * Tremere" — and it is a real difference in this pool, not a flourish:
 * every V5 Gangrel is Anarch, which is why Gangrel Justicar is NOT in
 * this list (design §4).
 *
 * `unique: true` matters as much as anything else here. "The UNIQUE
 * Camarilla title" is a claim on the CARD as well as on the title, and
 * the card-control contest (p. 17) gates on `registry[name].isUnique` —
 * the Praxis Seizure lesson, which these two cards were shipped without
 * (design §3).
 */
const JUSTICAR_CLANS: Array<[krcgId: number, clan: string, camarillaOnly: boolean]> = [
  [102268, "Banu Haqim", true],
  [100262, "Brujah", false],
  [102272, "Lasombra", true],
  [101154, "Malkavian", true],
  [101299, "Nosferatu", false],
  [101990, "Toreador", false],
  [102021, "Tremere", false],
  [102111, "Ventrue", false],
];

const JUSTICARS: CardSpec[] = JUSTICAR_CLANS.map(([krcgId, clan]) => ({
  krcgId,
  name: `${clan} Justicar`,
  cardType: "politicalAction" as const,
  bloodCost: 0,
  // A title grant; no pool moves. On the FACTORY, so all eight declare —
  // the Justicars are the family this project has already had to fix once
  // for being edited one at a time (docs/justicars-design.md).
  referendumEffect: "other" as const,
  unique: true,
  usable: [],
  // The grant itself is bespoke (`titleGrant`): the card is held aside
  // until the referendum resolves, which no primitive expresses.
  modes: [{ level: "basic" as const, discipline: null, effects: [] }],
}));

const HUNTING_GROUNDS: CardSpec[] = (
  [
    [100015, "Academic Hunting Ground"],
    [100108, "Asylum Hunting Ground"],
    [101102, "Library Hunting Ground"],
    [101354, "Park Hunting Ground"],
    [101415, "Political Hunting Ground"],
    [101808, "Slum Hunting Ground"],
    [101821, "Society Hunting Ground"],
    [101953, "Temple Hunting Ground"],
    [102066, "Underworld Hunting Ground"],
    [102084, "Uptown Hunting Ground"],
    [102150, "Warzone Hunting Ground"],
    [102212, "Zoo Hunting Ground"],
    [102287, "Biotech Company Hunting Ground"],
    // The ten legacy hunting grounds the V5 sets left behind
    // (docs/pool-widening-design.md §6, tranche 3 wave 2). Each prints
    // the same clause as the V5 twelve above — "during your unlock phase,
    // a ready vampire you control can gain 1 blood" — so they are the
    // same card with another name, and they take the same helper.
    //
    // THE CLAN ICON IS DECORATIVE. Every hunting ground carries one (the
    // V5 Society is Toreador, Zoo is Gangrel), and none of them restricts
    // who plays it or who gains the blood; the text says "a ready vampire
    // you control". So Amusement Park being a Brujah antitribu card — a
    // clan with no vampires in this pool — costs nothing.
    [100049, "Amusement Park Hunting Ground"],
    [100136, "Base Hunting Ground"],
    [100288, "Campground Hunting Ground"],
    [100426, "Corporate Hunting Ground"],
    [100724, "Fetish Club Hunting Ground"],
    [100996, "Institution Hunting Ground"],
    [101243, "Morgue Hunting Ground"],
    [101421, "Port Hunting Ground"],
    [101753, "Shanty Town Hunting Ground"],
    [102075, "University Hunting Ground"],
  ] as Array<[number, string]>
).map(([id, name]) => huntingGround(id, name));

/**
 * The Powerbases that BANK BLOOD (docs/blood-banking-locations-design.md).
 *
 * Five unique locations whose text is one shape: blood sits on the card,
 * the controller draws it down a little at a time, and a minion of
 * another Methuselah can take the whole pile as a Ⓓ action. They differ
 * only in which window the offer sits in, how much moves, and who may
 * raid them — which is exactly what makes `permanent.bloodStore` pay for
 * all five at once.
 */
const POWERBASES: CardSpec[] = [
  {
    // "Master: unique location. Put X blood on this card when it is
    // played, where X is the capacity of a ready Sabbat vampire you
    // control. During your unlock phase, you may move 1 blood from this
    // card to your pool. Any vampire may burn this location as a Ⓓ
    // action. Titled vampires get +1 stealth on that action. Burn this
    // card if it has no counters."
    krcgId: 101431,
    name: "Powerbase: Barranquilla",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      bloodStore: {
        start: { capacityOfReady: { sect: "sabbat" } },
        offers: [{ window: "unlock", kind: "cardToPool", amount: 1 }],
        burnWhenEmpty: true,
      },
      // The odd one out: its counter-play BURNS the card rather than
      // taking the blood, which is why banking it up here is safe.
      vulnerableTo: {
        who: { kind: "vampire" },
        stealthFor: [{ titled: true, delta: 1 }],
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. During your unlock phase, you may move 1
    // blood from the blood bank to this card or move all the blood on this
    // card to your pool. A vampire controlled by another Methuselah can
    // move all the blood on this card to his or her controller's pool as a
    // Ⓓ action."
    krcgId: 101434,
    name: "Powerbase: Chicago",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      bloodStore: {
        offers: [
          { window: "unlock", kind: "bankToCard", amount: 1 },
          { window: "unlock", kind: "cardToPool", amount: "all" },
        ],
      },
      vulnerableTo: { who: { kind: "vampire", othersOnly: true }, outcome: "takeCounters" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. Put 5 blood on this card when it is
    // played. During each of your unlock phases, move 1 blood from this
    // card to your pool. Any Sabbat vampire controlled by another
    // Methuselah may move all the blood on the Powerbase to his or her
    // controller's pool as a Ⓓ action. Burn this card if it has no blood."
    krcgId: 101438,
    name: "Powerbase: Mexico City",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      // No "may" on the drip: this one pays out on a clock and burns
      // itself when it runs dry, which is the whole card.
      bloodStore: { start: 5, unlockToPool: 1, burnWhenEmpty: true },
      vulnerableTo: {
        who: { kind: "vampire", sect: "sabbat", othersOnly: true },
        outcome: "takeCounters",
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. As a master phase action, you may burn 1
    // pool to move 3 blood counters from the blood bank to this card or
    // move 1 blood counter from this card to your pool. Any Sabbat vampire
    // controlled by another Methuselah can take a Ⓓ action to move all the
    // blood on the 'base to his or her controller's blood pool. Burn this
    // card when the last blood counter on it is removed."
    krcgId: 101440,
    name: "Powerbase: New York",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      bloodStore: {
        // It enters EMPTY and is bought up later — the reason
        // `burnWhenEmpty` is checked on change and not at put-in-play.
        offers: [
          { window: "master", usesMasterAction: true, poolCost: 1, kind: "bankToCard", amount: 3 },
          { window: "master", usesMasterAction: true, kind: "cardToPool", amount: 1 },
        ],
        burnWhenEmpty: true,
      },
      vulnerableTo: {
        who: { kind: "vampire", sect: "sabbat", othersOnly: true },
        outcome: "takeCounters",
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. During your unlock phase, you may move up
    // to 3 pool to this card and add 1 blood from the blood bank for each
    // pool you move, or you may move 2 blood from this card to your pool.
    // A vampire controlled by another Methuselah may move all the blood on
    // this card to his or her controller's pool as a Ⓓ action."
    krcgId: 101444,
    name: "Powerbase: Washington, D.C.",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      bloodStore: {
        offers: [
          { window: "unlock", kind: "poolToCardMatched", max: 3 },
          { window: "unlock", kind: "cardToPool", amount: 2 },
        ],
      },
      vulnerableTo: { who: { kind: "vampire", othersOnly: true }, outcome: "takeCounters" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
];

export const cardSpecs: CardSpec[] = [
  ...JUSTICARS,
  ...POWERBASES,
  ...HUNTING_GROUNDS,
  ...PRAXIS_SEIZURES,
  ...FEE_STAKES,
  ...CRUSADES,
  // --- Weapons gate (docs/weapons-design.md) ---
  {
    krcgId: 100107,
    name: "Assault Rifle",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 5,
    weapon: { damage: 4, ranged: true, aggravated: false, maneuverPerCombat: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- The last four combat cards, and a vest
  //     (docs/last-combat-design.md). Combat finishes at 0.
  {
    // "Requires an Anarch. [ani] Strike: hand strike at +1 damage. This
    // strike cannot be dodged. [cel] Strike: dodge, with 1 additional
    // strike (limited). [pot] Strike: hand strike at +2 damage."
    krcgId: 100597,
    name: "Dust Up",
    cardType: "combat",
    bloodCost: 0,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        variant: "ani",
        effects: [{ kind: "strikeHandBonus", bonus: 1, undodgeable: true }],
      },
      {
        level: "basic",
        discipline: "cel",
        variant: "cel",
        effects: [
          { kind: "strikeDodge" },
          { kind: "additionalStrike", count: 1, limited: true },
        ],
      },
      {
        level: "basic",
        discipline: "pot",
        variant: "pot",
        effects: [{ kind: "strikeHandBonus", bonus: 2 }],
      },
    ],
  },
  {
    // "Only usable at the end of a round of combat. Not usable by a
    // vampire being burned or going to torpor. A vampire can play only
    // one Taste of Vitae each round. This vampire gains blood equal to
    // the amount of blood lost by the opposing vampire to damage this
    // round."
    krcgId: 101945,
    name: "Taste of Vitae",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // "Not usable by a vampire being burned or going to torpor" —
        // the rule Disarm already needed (§2).
        usable: ["byStillReadyCombatant"],
        effects: [{ kind: "gainOpposingBloodLost" }],
      },
    ],
  },
  {
    // "Only usable before range is determined. [tha] This round, this
    // vampire can strike, ranged: steal 1 blood or life (becoming
    // blood). [THA] As above, but for 2 blood or life."
    krcgId: 102227,
    name: "Hunger of Marduk",
    cardType: "combat",
    bloodCost: 0,
    requiresClan: ["Banu Haqim"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [{ kind: "grantStealBloodStrike", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "tha",
        effects: [{ kind: "grantStealBloodStrike", amount: 2 }],
      },
    ],
  },
  {
    // "[aus] Strike: hand strike or use a melee weapon strike. This
    // strike is at +2 damage. [AUS] Burn 1 blood to cancel the opposing
    // minion's strike card as it is played, and its cost is not paid
    // (the minion chooses a strike again)."
    krcgId: 102350,
    name: "Anticipation",
    cardType: "combat",
    bloodCost: 0,
    requiresClan: ["Salubri"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [{ kind: "strikeHandBonus", bonus: 2, orMeleeWeapon: true }],
      },
      {
        level: "superior",
        discipline: "aus",
        // The Vozhd of Gravesend's clause with a different payer: a card
        // played from hand needs no `abilityInAsPlayed`, which guards
        // abilities of cards IN PLAY (§4).
        effects: [{ kind: "cancelStrikeCard", bloodCost: 1 }],
      },
    ],
  },
  {
    // "A vampire can play only one Death Seeker each round. Cancel a
    //  combat card played by the opposing minion as it is played, and its
    //  cost is not paid."
    //
    // The rulings are all about what canceling DOES, and every one of them
    // is already the engine's behaviour: *"if used to cancel a strike,
    // another strike is chosen"* [LSJ 20100206] falls out of the slot
    // never being filled, and *"the canceled card has still been played"*
    // [ANK 20190104] is what `playedHistory` records regardless
    // (docs/one-each-round-design.md §2).
    krcgId: 100510,
    name: "Death Seeker",
    requiresClan: ["Salubri antitribu"],
    cardType: "combat",
    bloodCost: 1,
    poolCost: 0,
    combatLimit: "round",
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "cancelCombatCard" }] }],
  },
  {
    // "A vampire may play only one Leathery Hide each round. Prevent four
    //  non-aggravated damage from the opposing minion's strike."
    //
    // *"Cannot be used to prevent aggravated damage, EVEN IF the minion
    // treats them as normal damage"* [LSJ 20040812-2] — `nonAggravated`
    // reads the damage's own flag, not the victim's treatment of it.
    krcgId: 101082,
    name: "Leathery Hide",
    requiresClan: ["Gangrel antitribu"],
    cardType: "combat",
    bloodCost: 0,
    poolCost: 0,
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "prevent", base: 4, perBloodX: false, nonAggravated: true }],
      },
    ],
  },
  {
    // "Maneuver, only usable to go to long range. If this minion has
    //  flight [FLIGHT] and the opposing minion does not, play before range
    //  is determined to set the range for the round to long. A minion may
    //  play only one High Ground each round."
    //
    // Two modes at the same printed level: the maneuver anyone may use,
    // and the flight clause that SETS the range instead — different
    // windows, and setting is not maneuvering (§3).
    krcgId: 100925,
    name: "High Ground",
    cardType: "combat",
    bloodCost: 0,
    poolCost: 0,
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "maneuver", onlyToLong: true }],
      },
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "setRangeLong", requiresFlightAdvantage: true }],
      },
    ],
  },
  {
    // "Once each combat, the bearer can prevent 2 damage from gun strikes
    // or 1 damage from any other source. A minion can have only one
    // Kevlar Vest."
    krcgId: 101040,
    name: "Kevlar Vest",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Kevlar Vest"],
      preventByStrikeSource: { fromGun: 2, otherwise: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- The end of the round, and what reopens it
  //     (docs/round-end-design.md).
  {
    // "Only usable if both combatants are still ready. A vampire can play
    // only one Hunting the Quarry each combat. [cel] or [tha] Only usable
    // if combat is about to end. Put this card on the opposing minion.
    // You still control this card. Vampires you control can burn this
    // card to attempt to enter combat with the attached minion as a +1
    // stealth Ⓓ action. [CEL] or [THA] Only usable if combat would end.
    // Instead, this vampire burns 1 blood to start a new round."
    //
    // The queue called this a new combat SUB-STEP for three waves. It is
    // not: `combat.endOfRound` runs AFTER the press step, so
    // `willContinue` is already decided when the window opens (§0).
    krcgId: 102329,
    name: "Hunting the Quarry",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "combat",
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Hunting the Quarry"],
      rushGrant: {
        who: { scope: "controller", kind: "vampire" },
        target: { scope: "bearer" },
        stealth: 1,
        burnsCard: true,
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["cel", "tha"],
        usable: ["onlyIfCombatWouldEnd", "onlyIfBothCombatantsReady"],
        effects: [
          {
            kind: "attachInCombat",
            to: "opposing",
            when: "endOfRound",
            tags: ["Hunting the Quarry"],
          },
        ],
      },
      {
        level: "superior",
        discipline: ["cel", "tha"],
        usable: ["onlyIfCombatWouldEnd", "onlyIfBothCombatantsReady"],
        effects: [{ kind: "startNewRound", bloodCost: 1 }],
      },
    ],
  },
  {
    // "[aus] Press, only usable to continue combat. If another round of
    // combat occurs, this vampire gets 1 optional maneuver that round.
    // [AUS] Only usable if both combatants are still ready and combat
    // would end. Instead, start a new round."
    krcgId: 101950,
    name: "Telepathic Tracking",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [
          { kind: "press", continueOnly: true },
          { kind: "combatCredits", maneuver: 1 },
        ],
      },
      {
        level: "superior",
        discipline: "aus",
        usable: ["onlyIfCombatWouldEnd", "onlyIfBothCombatantsReady"],
        effects: [{ kind: "startNewRound" }],
      },
    ],
  },
  {
    // "Grapple. Only usable at close range before strikes are chosen. A
    // vampire can play only one Immortal Grapple each round. [pot]
    // Strikes that are not hand strikes cannot be used this round (by
    // either combatant). [POT] As above, with 1 optional press. If
    // another round of combat occurs, that round is at close range (skip
    // the determine range step for that round)."
    krcgId: 100959,
    name: "Immortal Grapple",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "round",
    // The keyword machinery was built for Sword of the Archangel, which
    // cancels "a grapple or aim card" and has been enumerating nothing.
    keywords: ["grapple"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        usable: ["onlyAtCloseRange"],
        effects: [{ kind: "handStrikesOnly" }],
      },
      {
        level: "superior",
        discipline: "pot",
        usable: ["onlyAtCloseRange"],
        effects: [
          { kind: "handStrikesOnly", skipNextRange: true },
          { kind: "grantPress" },
        ],
      },
    ],
  },
  {
    // "Aim. Only usable as this minion chooses a strike. A minion can
    // play only one aim each strike. If any damage from this strike is
    // successfully inflicted on the opposing minion, they take +2 damage
    // from this strike, and they cannot press this round. They can
    // discard two combat cards to cancel this card as it is played."
    krcgId: 101942,
    name: "Target Vitals",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["aim"],
    payToCancel: { pool: 0, who: "opposingMinion", discardCombatCards: 2 },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // BOTH clauses hang off "if any damage from this strike is
        // successfully inflicted" — including the press bar, which this
        // card applied at play time until wave 17. [RTR 19960221]: an aim
        // "can be played on a strike that does no damage, even a dodge or
        // a combat ends, but has no effect in that case".
        effects: [{ kind: "aimRider", damage: 2, barPress: true }],
      },
    ],
  },
  // --- AIM (wave 17, docs/aim-design.md) ----------------------------------
  //
  // Four cards that share one trigger — "if any damage from this strike
  // is successfully inflicted on the opposing minion" — and differ in
  // everything they do with it. The trigger lives on the frame; each spec
  // says only its own payload.
  {
    // "Aim. Play when choosing a strike. The opposing minion may discard
    // two combat cards to cancel this card. If any damage from this
    // strike is successfully inflicted on the opposing minion, he or she
    // gets -1 strength this action, and you may destroy a weapon he or
    // she has. A minion may play only one aim each strike."
    krcgId: 101938,
    name: "Target Hand",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["aim"],
    payToCancel: { pool: 0, who: "opposingMinion", discardCombatCards: 2 },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "aimRider", strengthPenalty: 1, destroyWeapon: true }],
      },
    ],
  },
  {
    // "Aim. Play when choosing a strike. The strike does +2 damage. The
    // opposing minion may discard A combat card to cancel this card. If
    // any damage from this strike is successfully inflicted on the
    // opposing minion, he or she cannot use any additional strikes or
    // presses this round, and you may set the range for the next round.
    // A minion may play only one aim each strike."
    //
    // ONE discard, not two — the only aim card that is cheap to cancel,
    // and the reason `discardCombatCards` is a number rather than a flag.
    krcgId: 101939,
    name: "Target Head",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["aim"],
    payToCancel: { pool: 0, who: "opposingMinion", discardCombatCards: 1 },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "aimRider",
            // "The strike does +2 damage" is NOT conditional and is part
            // of the strike's damage — unlike Target Vitals' +2. §3
            strikeDamage: 2,
            barPress: true,
            barAdditionalStrikes: true,
            setRangeNextRound: true,
          },
        ],
      },
    ],
  },
  {
    // "Aim. Play when choosing a strike. The opposing minion may discard
    // two combat cards to cancel this card. If any damage from this
    // strike is successfully inflicted on the opposing minion, he or she
    // may use maneuvers or presses only if they require Obfuscate, Blood
    // Sorcery or Flight this action. A minion may play only one aim each
    // strike."
    krcgId: 101940,
    name: "Target Leg",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["aim"],
    payToCancel: { pool: 0, who: "opposingMinion", discardCombatCards: 2 },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "aimRider", moveDisciplines: ["obf", "tha", "flight"] }],
      },
    ],
  },
  // --- AMMO (wave 16, docs/ammo-design.md) --------------------------------
  //
  // Five cards, one primitive. Everything they share — the window
  // ([RTR 19990105]: after strikes are declared, before they resolve),
  // one ammo per gun per combat, your own gun only ([LSJ 20020425]) —
  // lives in the enumerator, so each spec says only what its own card
  // does differently.
  {
    // "Ammo. Only usable before resolution of a gun's strike. The gun
    // inflicts +1 damage each strike for the remainder of this combat.
    // No more than one ammo card can be used on a gun each combat."
    krcgId: 101160,
    name: "Manstopper Rounds",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["ammo"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "loadAmmo", damage: 1 }] }],
  },
  {
    // "Ammo. Only usable before resolution of a gun's strike. This gun
    // inflicts +2 damage each strike for the remainder of this combat.
    // Not usable the first time the gun is used in a given combat. No
    // more than 1 ammo card can be used on a gun card each combat."
    //
    // [RTR 19941109]: "must wait until the SECOND time a given gun is
    // used in a given combat to play it" — hence minGunUses 2, counted at
    // declaration, so the window for the gun's first strike does not
    // offer it at all.
    krcgId: 100836,
    name: "Glaser Rounds",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["ammo"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "loadAmmo", damage: 2, minGunUses: 2 }],
      },
    ],
  },
  {
    // "Ammo. Only usable before resolution of a gun's strike. This gun
    // inflicts +2 damage at close range and -2 damage at long range each
    // strike for the remainder of this combat. No more than one ammo card
    // can be used on a gun each combat."
    //
    // The range is read at every strike, not at loading: a gun loaded in
    // a close round is still loaded when a later round is long, and then
    // the card is a penalty. That is the card working, not a bug.
    krcgId: 101689,
    name: "Scattershot",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["ammo"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "loadAmmo", damageByRange: { close: 2, long: -2 } }],
      },
    ],
  },
  {
    // "Ammo. Only usable before resolution of a gun's strike. This gun
    // inflicts +2 aggravated damage each strike for the remainder of this
    // combat. Burn the gun after strike resolution. No more than one ammo
    // card can be used on a gun each combat."
    //
    // [LSJ 20030419-2]: it "does not make the gun base damage
    // aggravated", so this is a SEPARATE aggravated packet beside the
    // gun's normal damage — not `damage: 2` with an aggravated flag.
    // [LSJ 19981006]: it does not burn the gun if combat ends before the
    // strike resolves.
    krcgId: 100580,
    name: "Dragon's Breath Rounds",
    cardType: "combat",
    bloodCost: 0,
    keywords: ["ammo"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "loadAmmo", aggravatedDamage: 2, burnGunAfterStrike: true }],
      },
    ],
  },
  {
    // "Ammo. Only usable before resolution of a gun's strike. For the
    // remainder of combat, once each round when the bearer strikes with
    // this gun, the bearer gets an optional additional strike (limited),
    // only usable to strike with this gun. No more than one ammo card can
    // be used on a gun each combat."
    //
    // Exactly the AK-47's printed rider (docs/weapon-riders-design.md
    // §2), bought from the hand for any gun — which is why this card
    // needed no new mechanism at all, only the window.
    krcgId: 100304,
    name: "Caseless Rounds",
    cardType: "combat",
    bloodCost: 0,
    // The only ammo card that costs anything — 1 pool, which
    // `supported.test.ts` caught me omitting.
    poolCost: 1,
    keywords: ["ammo"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "loadAmmo", additionalStrikeSelf: true }],
      },
    ],
  },
  {
    // "[obf] or [tha] Maneuver, only usable to get to close range. [OBF]
    // or [THA] As above, and once this round, this vampire can burn 1
    // blood to get 1 additional maneuver, only usable to get to close
    // range."
    krcgId: 102315,
    name: "Dance with the Devil",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["obf", "tha"],
        effects: [{ kind: "maneuver", onlyToClose: true }],
      },
      {
        level: "superior",
        discipline: ["obf", "tha"],
        // "Once this round" — the per-MODE limit, so the basic stays free.
        effects: [
          { kind: "maneuver", onlyToClose: true },
          { kind: "grantCloseManeuver", bloodCost: 1 },
        ],
      },
    ],
  },
  // --- Weapon riders (docs/weapon-riders-design.md): the five weapons the
  //     `spec.weapon` block stopped one field short of.
  {
    // "Weapon: gun. Strike: 2R damage, with 1 optional maneuver each
    // combat. After the bearer strikes with this gun, they get 1 optional
    // additional strike (limited), only usable to strike with this gun,
    // this round."
    krcgId: 100032,
    name: "AK-47",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 5,
    weapon: {
      damage: 2,
      ranged: true,
      aggravated: false,
      maneuverPerCombat: true,
      additionalStrikeSelf: true,
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon: gun. Strike: 2R damage, only usable at long range. If the
    // bearer blocks, they can, before range is determined, set the range
    // for the first round of the resulting combat to long, and their
    // initial strike that round must be with this weapon."
    krcgId: 101816,
    name: "Sniper Rifle",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: {
      damage: 2,
      ranged: true,
      aggravated: false,
      onlyAtLongRange: true,
      blockSetsLongRange: true,
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Melee weapon. Strike: strength+1 damage, with 1 optional press,
    // only usable to continue combat, each combat."
    krcgId: 102359,
    name: "Righteous Blade",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    requiresClan: ["Salubri"],
    weapon: { damage: null, handBonus: 1, ranged: false, aggravated: false },
    permanent: {
      where: "bearer",
      statics: { continuePressPerCombat: 1 },
      tags: ["weapon", "melee"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique melee weapon. Strike: strength+1 aggravated damage. Once
    // each combat, this Salubri can burn 1 blood to cancel a grapple or
    // aim card as it is played by the opposing minion, and its cost is
    // not paid. Once each turn, if the opposing vampire is burned during
    // this weapon's strike resolution and the bearer remains ready, the
    // bearer can unlock at the end of combat."
    krcgId: 102261,
    name: "Sword of the Archangel",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    requiresClan: ["Salubri"],
    weapon: {
      damage: null,
      handBonus: 1,
      ranged: false,
      aggravated: true,
      // The V5 pool's only two keyword cards (Immortal Grapple, Target
      // Vitals) are unsupported, so this correctly matches nothing today
      // — the Wall Street Night precedent (§5).
      cancelKeywordCard: { blood: 1, keywords: ["grapple", "aim"] },
      unlockOnKill: true,
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. The bearer with Auspex [aus] gets +1 intercept. The bearer
    // with superior Auspex [AUS] can burn 1 blood during an action to get
    // an additional +1 intercept."
    //
    // The static's condition is the BEARER, not the action — the fourth
    // ConditionalStatic condition and the first of its kind — and it reads
    // `disciplinesOf`, so a Discipline master switches the card on and off
    // (docs/last-equipment-modifiers-design.md §2).
    krcgId: 100243,
    name: "Bowl of Convergence",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {
        conditional: [{ intercept: 1, bearerDiscipline: { discipline: "aus" } }],
      },
      equipmentAbilities: {
        // No printed limit, so it is repeatable — and harmless, because
        // p. 26's only-when-needed gate makes the option vanish the moment
        // intercept catches up. It can close a gap, never build a lead.
        interceptForBlood: {
          blood: 1,
          amount: 1,
          requiresDiscipline: "aus",
          level: "superior",
        },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Only one Flaming Candle can be played or equipped in a game.
    //  This vampire can burn 1 blood and the Flaming Candle as they
    //  announce an action to make that action unblockable by vampires."
    //
    // Game-wide uniqueness needs no new state: the event log is the record
    // of everything ever played (the Week of Nightmares / Open War shape),
    // and is correctly stricter than "in play" for a card that burns
    // itself. The overlay is below.
    krcgId: 100743,
    name: "Flaming Candle",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      equipmentAbilities: { announceUnblockable: { blood: 1, who: "vampires" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Location. While in play, this card does not count as equipment.
    //  This vampire gets +1 bleed. They can burn this card before range is
    //  determined to end combat. A vampire can have only one Living Manse."
    //
    // `notEquipment` is the printed opt-out from the central "every
    // equipment card is tagged `equipment`" rule (§1), and this card is the
    // only thing in the pool that asks for it.
    krcgId: 101114,
    name: "Living Manse",
    cardType: "equipment",
    bloodCost: 1,
    poolCost: 0,
    // An Equipment card is played BY a vampire, so its clan tag is a
    // requirement — the Shilmulo Tarot precedent, not Ravnos Carnival's.
    requiresClan: ["Tzimisce"],
    permanent: {
      where: "bearer",
      statics: { bleed: 1 },
      tags: ["location", "notEquipment"],
      notEquipment: true,
      exclusiveKey: "Living Manse",
      equipmentAbilities: { burnToEndCombat: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Vehicle. When a minion equips with the Helicopter, lock it. After
    //  resolving a successful action, this minion may lock the Helicopter
    //  to unlock. A minion may have only one vehicle."
    //
    // `exclusiveKey: "vehicle"` is the first exclusivity CLASS shared by
    // cards of different names — Living Manse's key was its own name
    // (docs/vehicles-and-havens-design.md §1).
    krcgId: 100909,
    name: "Helicopter",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 3,
    permanent: {
      where: "bearer",
      statics: { locksOnEquip: true },
      tags: ["vehicle"],
      exclusiveKey: "vehicle",
      equipmentAbilities: { lockToUnlockAfterSuccess: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Vehicle. During your master phase, you may show a non-location
    //  equipment card from your hand to the other players and place it
    //  face down on the Delivery Truck if it doesn't already have one.
    //  You may look at the card at any time. Any minion you control may
    //  equip that card (face up) as a +1 stealth action (requirements and
    //  cost apply as normal). A minion may have only one vehicle."
    //
    // "As a +1 stealth action" DESCRIBES the equip action's own +1
    // (p. 20) rather than adding to it — the standing parenthetical
    // lesson. The store machinery already carries "requirements and cost
    // apply as normal" (§4).
    krcgId: 100520,
    name: "Delivery Truck",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["vehicle"],
      exclusiveKey: "vehicle",
      store: {
        faceUp: false,
        addFromHandInMasterPhase: {
          cardTypes: ["equipment"],
          notTags: ["location"],
          max: 1,
        },
        playableFrom: {},
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Equipment. Haven. Only usable by an anarch. If the anarch with
    //  this card is ready, he or she can burn 2 blood to cause an action
    //  directed at him or her to fail. A minion may have only one haven."
    //
    // *"Can be equipped by a NON-ANARCH and would still count as a haven,
    // although the rest of his effect does not apply"* [LSJ 20030607] —
    // so there is NO `requiresSect` on the card; the sect sits on the
    // ability (§3).
    krcgId: 100229,
    name: "Body Bag",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["haven"],
      exclusiveKey: "haven",
      equipmentAbilities: {
        burnBloodToFailAction: { blood: 2, requiresSect: "anarch" },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique equipment. The vampire with this equipment may burn this
    //  card to prevent 2 points of damage in combat or to gain 2 blood
    //  (ignore excess blood)."
    //
    // One card-shaped price, two unrelated windows — which is why the
    // price is a field of its own rather than a clause inside either
    // effect (docs/burn-the-equipment-design.md §1).
    krcgId: 100212,
    name: "Blood Tears of Kephran",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {},
      equipmentAbilities: { burnToPrevent: 2, burnForBlood: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. This vampire can burn this card during your master phase
    //  to lock any vampire. The locked vampire does not unlock as normal
    //  during their next unlock phase."
    //
    // *"The 'does not unlock as normal' effect is redundant with being
    // infernal"* [LSJ 20050114] — a note about another card's wording,
    // not a second behaviour: `skipNextUnlock` is exactly the one-shot
    // form (docs/burn-the-equipment-design.md §2).
    krcgId: 101252,
    name: "Mummy's Tongue",
    requiresClan: ["Ministry"],
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {},
      equipmentAbilities: { burnToLockVampire: { skipNextUnlock: true } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Equipment. The vampire with this equipment may burn this card to
    //  gain 1 level of any one Discipline until your next unlock phase.
    //  The vampire cannot choose a Discipline he or she already has at
    //  the superior level."
    //
    // The card is burnt to pay for a trait that outlives it, so the boost
    // sits on the MINION and the controller's unlock sweep clears it —
    // the `skipNextUnlock` shape (docs/burn-the-equipment-design.md §3).
    krcgId: 102114,
    name: "Vial of Elder Vitae",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "bearer",
      statics: {},
      equipmentAbilities: { burnForDiscipline: { levels: 1, until: "nextUnlock" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique equipment. The vampire with this equipment has superior
    //  Obfuscate [OBF]. The vampire with this equipment may burn it to
    //  get +2 intercept for the current action."
    //
    // *"The superior Obfuscate is not optional"* [RTR 19980707]
    // [LSJ 19980722] — a static grant, which is why it is a `statics`
    // entry and not an ability the bearer may decline
    // (docs/discipline-granting-equipment-design.md §1).
    krcgId: 100325,
    name: "Changeling Skin Mask",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { disciplineGrant: { discipline: "obf", level: "superior" } },
      // The card is the price, so there is no repeat and no latch needed:
      // p. 26's only-when-needed gate is the whole limit (§2).
      equipmentAbilities: { burnForIntercept: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique equipment. The vampire with this equipment has superior
    //  Celerity [CEL]. This vampire gets one optional maneuver each
    //  combat."
    //
    // The maneuver half is `maneuverPerCombat`, already built for
    // Biothaumaturgic Experiment — which is also why this card inherits
    // that field's recorded gap: credits are summed when the combat is
    // PUSHED, so a `noEquipment` rider arriving at block resolution
    // cannot take them back [RTR 20010710] (§3).
    krcgId: 100591,
    name: "Drum of Xipe Totec",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {
        disciplineGrant: { discipline: "cel", level: "superior" },
        maneuverPerCombat: 1,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique equipment. The vampire with this equipment has superior
    //  Blood Sorcery [THA]. Any Tremere or Tremere antitribu may enter
    //  combat with the minion with this equipment as a Ⓓ action."
    //
    // "Any" means any Methuselah's — the card in one play area offering an
    // action to the whole table, which `rushGrant`'s `scope: "any"`
    // already means. *"The action provided by this card is considered an
    // action requiring the listed clan"* [LSJ 20080604], which the actor
    // filter is (§4).
    krcgId: 102102,
    name: "Veneficorum Artum Sanguis",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { disciplineGrant: { discipline: "tha", level: "superior" } },
      rushGrant: {
        who: {
          scope: "any",
          kind: "vampire",
          clan: ["Tremere", "Tremere antitribu"],
        },
        target: { scope: "bearer" },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires an Anarch. Only usable during a bleed action.
    //  +X bleed (limited). X must be 1, 2 or 3."
    krcgId: 101239,
    name: "Monkey Wrench",
    cardType: "actionModifier",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["anarch"],
    usable: ["onlyDuringBleed"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "modifyBleed", amount: 0, limited: true, xRange: { min: 1, max: 3 } },
        ],
      },
    ],
  },
  {
    // "[obf] +1 stealth.
    //  [OBF] Only usable if a bleed would be successful. Instead, the
    //  bleed burns no pool, is unsuccessful, and this card is put on this
    //  vampire. The next time this vampire is about to successfully bleed
    //  the same Methuselah, burn this card and this vampire gets +2 bleed."
    //
    // "If a bleed would be successful" is p. 27 A.4's state C, and both
    // halves live there: the play, and the payout from the card in play
    // (docs/last-equipment-modifiers-design.md §6).
    krcgId: 101857,
    name: "Spying Mission",
    cardType: "actionModifier",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      declinedBleedBonus: { amount: 2, sameSeat: true, burnSelf: true },
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "obf",
        usable: ["onlyDuringBleed", "ifActionWouldSucceed"],
        // Order matters: the attach reads `af.target` to record "the same
        // Methuselah", and failing the action must not come first.
        effects: [
          { kind: "afterResolutionAttach", tags: ["spyingMission"], recordTarget: true },
          { kind: "failAction" },
        ],
      },
    ],
  },
  {
    // "Not usable during a bleed action. [obf] +1 stealth.
    //  [OBF] Only usable after resolution of a blocked action. This vampire
    //  burns 1 blood to continue the action as if unblocked."
    //
    // WHOLE as of 2026-09-03. p. 27 puts the block's combat INSIDE action
    // resolution, so "after resolution of a blocked action" really is the
    // `action.afterResolution` window — by which point the card is burned,
    // `ActionResolved` is emitted and the block penalties are paid.
    //
    // Continuing therefore runs the action's SUCCESS EFFECTS ONLY. That is
    // now a function with two callers (`applySuccessEffects`) rather than a
    // re-entry into resolution, which is what makes the "tail already run"
    // guard unnecessary: the tail is simply not in the function being
    // called twice. A distinct `ActionContinued` event keeps the log
    // honest — one resolution happened and failed
    // (docs/ledger-closeout.md §11).
    krcgId: 102355,
    name: "Go-getter",
    cardType: "actionModifier",
    bloodCost: 0,
    poolCost: 0,
    requiresClan: ["Ravnos"],
    usable: ["notDuringBleed"],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "obf",
        usable: ["afterResolutionByActor", "ifActionBlocked"],
        effects: [{ kind: "continueAsUnblocked", bloodCost: 1 }],
      },
    ],
  },
  {
    // "Unique. This Ravnos gets +1 bleed. Once each combat, this Ravnos
    // can strike: dodge." Equipment that is NOT a weapon (§7).
    krcgId: 102015,
    name: "Treasured Samadji",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    requiresClan: ["Ravnos"],
    permanent: {
      where: "bearer",
      statics: { bleed: 1 },
      tags: ["equipment"],
      grantsStrikePerCombat: { kind: "dodge", clan: "Ravnos" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100742,
    name: "Flamethrower",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 4,
    weapon: { damage: 2, ranged: true, aggravated: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101014,
    name: "Ivory Bow",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    weapon: { damage: 1, ranged: true, aggravated: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100720,
    name: "Femur of Toomler",
    requiresClan: ["Tzimisce"],
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    weapon: { damage: null, handBonus: 1, ranged: false, aggravated: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101032,
    name: "Kali's Fang",
    requiresClan: ["Banu Haqim"],
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    weapon: { damage: null, handBonus: 1, ranged: false, aggravated: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Legacy rush and burn actions, tranche 3 wave 12
  //     (docs/pool-widening-design.md §6).
  {
    // "Do not replace until after the action. Ⓓ Burn a location."
    krcgId: 100094,
    name: "Arson",
    cardType: "action",
    bloodCost: 0,
    delayedReplace: "afterAction",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "actionOnPermanent", what: "location", outcome: "burn" }],
      },
    ],
  },
  {
    // "Do not replace until after this action. Ⓓ Enter combat with a
    //  minion. This acting minion gets 1 optional maneuver during that
    //  combat."
    krcgId: 100266,
    name: "Bum's Rush",
    cardType: "action",
    bloodCost: 0,
    delayedReplace: "afterAction",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "actionEnterCombat", targets: "minion", riders: { maneuver: 1 } }],
      },
    ],
  },
  {
    // "Ⓓ Enter combat with a LOCKED minion. This acting minion gets 1
    //  optional maneuver during that combat."  No replace clause — the
    //  one difference from Bum's Rush besides the target filter.
    //
    // *"If the action is unblocked when it resolves and the target is
    // unlocked, the action fizzles"* — which is why `lockedOnly` is now
    // re-read at resolution rather than only at announcement.
    krcgId: 100046,
    name: "Ambush",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "actionEnterCombat",
            targets: "minion",
            lockedOnly: true,
            riders: { maneuver: 1 },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. If this vampire has 4 or more blood, he or she
    //  gains 4 blood."  The condition is read at RESOLUTION, on the
    //  actor — blood spent on the way there counts against it.
    krcgId: 100653,
    name: "Entrenching",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionGainBlood", amount: 4, ifActorBloodAtLeast: 4 },
        ],
      },
    ],
  },
  // --- Legacy action cards, tranche 3 wave 11
  //     (docs/pool-widening-design.md §6). Six actions whose whole text is
  //     the action-card vocabulary already speaks: a stealth number, a
  //     bleed, a payout, a requirement.
  {
    // "Ⓓ Bleed with +1 bleed."  No stealth clause at all — the bare
    //  enhanced bleed, and the smallest action card in the pool.
    krcgId: 100390,
    name: "Computer Hacking",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "actionBleed", bonus: 1 }] },
    ],
  },
  {
    // "+3 stealth action. Ⓓ Bleed."  The opposite trade: a lot of stealth
    //  and no bonus.
    krcgId: 102112,
    name: "Vermin Channel",
    requiresClan: ["Nosferatu antitribu"],
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 3 },
          { kind: "actionBleed", bonus: 0 },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Gain 2 pool."  UNDIRECTED — no Ⓓ — so anyone
    //  may block it (p. 24).
    krcgId: 100099,
    name: "Art Scam",
    requiresClan: ["Toreador antitribu"],
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionGainPool", amount: 2 },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a vampire with capacity 8 or more.
    //  Gain 2 pool."  Art Scam with a price of admission.
    krcgId: 100494,
    name: "Dark Mirror of the Mind",
    cardType: "action",
    bloodCost: 0,
    requiresCapacity: 8,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionGainPool", amount: 2 },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Move the top card from your crypt to your
    //  uncontrolled region."
    //
    // *"Cannot be played when the target crypt is empty"* [RTR 20000501]
    // — the same ruling Effective Management carries, on the same effect.
    krcgId: 101050,
    name: "Kindred Intelligence",
    requiresClan: ["Nosferatu"],
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "cryptToUncontrolled" },
        ],
      },
    ],
  },
  {
    // "Requires a ready vampire with capacity 5 or more. Ⓓ Bleed. If the
    //  bleed is successful, this acting vampire gains 1 blood."
    //
    // `actionGainBlood` already fires only on SUCCESS, which is what the
    // clause asks for — the effects switch is the success path.
    krcgId: 100768,
    name: "Forgery",
    cardType: "action",
    bloodCost: 0,
    requiresCapacity: 5,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionBleed", bonus: 0 },
          { kind: "actionGainBlood", amount: 1 },
        ],
      },
    ],
  },
  // --- Legacy referendum reactions, tranche 3 wave 10
  //     (docs/pool-widening-design.md §6). The polling step already offers
  //     REACTIONS to the non-calling seats (p. 28), so these three sit on
  //     machinery that was built for the V5 abstain cards.
  {
    // "Requires a ready vampire. Only usable during the referendum of a
    //  political action. This reacting vampire gains 2 votes."
    //
    // "Requires a ready vampire" is the reactor itself: the polling
    // enumerator already offers only ready, unlocked vampires.
    krcgId: 101909,
    name: "Surprise Influence",
    cardType: "reaction",
    requiresVampire: true,
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "modifyVotes", amount: 2 }] },
    ],
  },
  {
    // "Only usable during a referendum. Cancel the votes and ballots of a
    //  vampire who belongs to the same clan as this reacting minion."
    krcgId: 100404,
    name: "Conflict of Interests",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "forceAbstain", sameClanAsReactor: true, notWhenAutoPassing: true },
        ],
      },
    ],
  },
  {
    // "Only usable during a referendum. Lock this reacting vampire to
    //  force the acting vampire to abstain (this can cancel that
    //  vampire's votes and ballots)."
    krcgId: 101010,
    name: "Irregular Protocol",
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "forceAbstain",
            callingMinionOnly: true,
            lockSelf: true,
            notWhenAutoPassing: true,
          },
        ],
      },
    ],
  },
  // --- Wave 109: changing a vampire's votes
  //     (docs/vote-changing-design.md). Every one carries "cannot be used
  //     during a referendum that is automatically passing" [PIB 20150105].
  {
    // "Only usable during a referendum.
    //  [dom] Force a younger vampire to abstain. This can cancel that
    //  vampire's votes and ballots.
    //  [DOM] As above, but the affected vampire can be the same age or
    //  older."
    krcgId: 101516,
    name: "Pulling Strings",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "forceAbstain", age: "younger", notWhenAutoPassing: true }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [{ kind: "forceAbstain", notWhenAutoPassing: true }],
      },
    ],
  },
  {
    // "Only usable during a referendum before votes and ballots are cast.
    //  [aus][pre] Choose a younger vampire. That vampire abstains.
    //  [AUS][PRE] As above, and lock that vampire at the end of the action
    //  if the referendum passes."
    krcgId: 102064,
    name: "Under the Skin",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["aus", "pre"] },
        effects: [
          { kind: "forceAbstain", age: "younger", beforeVotesCast: true, notWhenAutoPassing: true },
        ],
      },
      {
        level: "superior",
        discipline: { all: ["aus", "pre"] },
        effects: [
          {
            kind: "forceAbstain",
            age: "younger",
            beforeVotesCast: true,
            lockOnPass: true,
            notWhenAutoPassing: true,
          },
        ],
      },
    ],
  },
  {
    // "Only usable during a referendum.
    //  [dom] Force X vampires to abstain. This can cancel those vampires'
    //  votes and ballots. The affected vampires cannot be older than this
    //  reacting vampire.
    //  [DOM] As above, but you may change the votes and ballots that the
    //  affected vampires cast to votes and ballots of your choice instead.
    //  (The affected vampires may choose to abstain if they have not
    //  already cast their votes and ballots.)"  Cost: X blood.
    // The superior's per-target choice is the `kindredCoercion` handler's.
    krcgId: 101049,
    name: "Kindred Coercion",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [
          { kind: "forceAbstain", age: "notOlder", xTargets: true, notWhenAutoPassing: true },
        ],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          {
            kind: "forceAbstain",
            age: "notOlder",
            xTargets: true,
            changeInstead: true,
            notWhenAutoPassing: true,
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action.
    //  [dom][pre] Ⓓ Choose a vampire and put this card in play. If this
    //  action is successful, unlock the acting vampire at the end of the
    //  turn. You may burn this card during a referendum to change the votes
    //  and ballots of the chosen vampire to votes and ballots of your
    //  choice.
    //  [DOM][PRE] As above, and you can force the chosen vampire to cast
    //  his or her votes and ballots when you burn this card."
    // The burn is the `distantFriend` handler's; the "superior" tag is how
    // the card in play remembers which version was played.
    krcgId: 100559,
    name: "Distant Friend",
    cardType: "action",
    bloodCost: 0,
    successUnlocksActor: "endOfTurn",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["dom", "pre"] },
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", chooseVampire: true, tags: ["Distant Friend"] },
        ],
      },
      {
        level: "superior",
        discipline: { all: ["dom", "pre"] },
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "putInPlayOnSuccess",
            chooseVampire: true,
            tags: ["Distant Friend", "superior"],
          },
        ],
      },
    ],
  },
  // --- Legacy action modifiers, tranche 3 wave 9
  //     (docs/pool-widening-design.md §6). Four modifiers that each asked
  //     the existing vocabulary for one more knob.
  {
    // "Only usable as the action is announced. This action is
    //  unblockable."  Unblockable is the UNION of the two kind bars, not
    //  a new kind of state.
    krcgId: 101162,
    name: "Mantle of the Moon",
    requiresClan: ["Ravnos"],
    cardType: "actionModifier",
    bloodCost: 4,
    usable: ["onlyAsAnnounced"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "blockRestriction", who: "all" }],
      },
    ],
  },
  {
    // "Only usable as the action is announced. VAMPIRES must burn 1 blood
    //  to attempt to block this action."
    //
    // The kind filter is load-bearing: without it an ally facing a
    // blood-only toll cannot pay and so cannot block at all (p. 22), so
    // the card would silently become "nobody can block" for allies.
    krcgId: 101870,
    name: "Stiff Contempt",
    requiresClan: ["Samedi"],
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["onlyAsAnnounced"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "blockCost", amount: 1, payWith: "blood", kinds: ["vampire"] }],
      },
    ],
  },
  {
    // "Only usable after resolution of a successful DIRECTED action. This
    //  vampire gains 1 blood and you gain 1 pool."
    krcgId: 101854,
    name: "Spoils of War",
    requiresClan: ["Brujah antitribu"],
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["afterResolutionByActor", "ifActionSucceeded", "ifActionDirected"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionGainBlood", amount: 1 },
          { kind: "actionGainPool", amount: 1 },
        ],
      },
    ],
  },
  {
    // "Minions without Necromancy [nec] or Obtenebration [obt] get -1
    //  intercept."
    //
    // *"Can be played any time during the action before resolution; a
    // block attempt is not required"* [LSJ 20020612] — which is the
    // p. 26 override, `evenIfNotNeeded`.
    //
    // Neither discipline is carried by any vampire in this pool, so the
    // exemption currently spares nobody. That is the card as printed, not
    // a shortcut: it is written as an exemption so it starts sparing
    // people the moment a legacy crypt wave lands.
    krcgId: 100016,
    name: "Acheron Vortex",
    requiresClan: ["Harbinger of Skulls"],
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["evenIfNotNeeded"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "modifyAllIntercept", amount: -1, exemptDisciplines: ["nec", "obt"] },
        ],
      },
    ],
  },
  // --- Legacy cost-modifier masters, tranche 3 wave 8
  //     (docs/pool-widening-design.md §6). Cards whose text is a standing
  //     price change, plus the four Path masters, which pair one with the
  //     already-built "any minion can burn this card" action.
  {
    // "Master: unique location. Locations cost you 1 less blood or pool."
    //  "YOU" — `controllerOnly`; a seat-level modifier reaches every
    //  Methuselah without it.
    krcgId: 101968,
    name: "Therbold Realty",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {
        playCostMod: {
          amount: -1,
          pays: "bloodOrPool",
          tags: ["location"],
          controllerOnly: true,
        },
      },
      tags: ["location"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. Weapons cost an additional pool."
    //  No "you": everyone pays, which is the seat-level default.
    krcgId: 100315,
    name: "Centralized Background Check",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: { playCostMod: { amount: 1, pays: "pool", tags: ["weapon"] } },
      tags: ["location"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique master. Put this card in play. Political actions cost 1
    //  additional blood. Any vampire can call a referendum to burn this
    //  card as a +1 stealth political action."
    krcgId: 100269,
    name: "Bureaucratic Overload",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {
        playCostMod: { amount: 1, pays: "blood", cardTypes: ["politicalAction"] },
      },
      tags: [],
      vulnerableTo: { who: { kind: "vampire" }, stealth: 1, via: "politicalAction" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  ...(
    [
      // "Cards requiring <Discipline> cost <clan> 1 fewer blood. Any
      //  minion can burn this card as a Ⓓ action that inflicts 1
      //  unpreventable environmental damage on acting vampires."
      //
      // The four Path masters differ only in the discipline and the clan.
      // NONE of those disciplines is required by anything in the pool
      // yet, so the price clause correctly matches nothing today — the
      // Wall Street Night precedent. The burn action is live regardless,
      // and it is the half that can be got wrong.
      [101364, "The Path of Metamorphosis", "vic", "Tzimisce"],
      [101365, "The Path of Night", "obt", "Lasombra"],
      [101366, "The Path of Paradox", "chi", "Ravnos"],
      // "Followers of Set" is the MINISTRY — the registry's V5 name, and
      // the reason tests/cards/clan-vocabulary.test.ts exists.
      [101373, "The Path of Typhon", "ser", "Ministry"],
    ] as Array<[number, string, string, string]>
  ).map(([krcgId, name, discipline, clan]): CardSpec => ({
    krcgId,
    name,
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {
        playCostMod: {
          amount: -1,
          pays: "blood",
          requiresDiscipline: [discipline],
          requiresClan: [clan],
        },
      },
      tags: [],
      vulnerableTo: { stealth: 0, actorDamage: { amount: 1 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  })),
  // --- Legacy one-shot masters, tranche 3 wave 7
  //     (docs/pool-widening-design.md §6). Six cards whose whole text is
  //     one thing happening once. The master compiler already had a
  //     one-shot path with its own effect switch; these are six small
  //     cases in it.
  {
    // "Master. Gain 1 pool."
    krcgId: 100104,
    name: "Ascendance",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "gainPool", amount: 1 }] }],
  },
  {
    // "Master. Burn a vampire in torpor."  ANY Methuselah's.
    krcgId: 102134,
    name: "Vulnerability",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "burnTorpidVampire" }] }],
  },
  {
    // "Master. Burn a location."  ANY Methuselah's.
    krcgId: 102080,
    name: "Unnatural Disaster",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "burnLocation" }] }],
  },
  {
    // "Master. Move the top card from your crypt to your uncontrolled
    //  region."  Unplayable on an empty crypt [RTR 20000501].
    krcgId: 100616,
    name: "Effective Management",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "cryptToUncontrolled" }] }],
  },
  {
    // "Move 1 blood from each ready vampire you control to your pool."
    //  Playable with NO ready vampire [ANK 20210717] — the mirror of
    //  Effective Management's ruling, and the reason neither gate is
    //  guessed at.
    krcgId: 102023,
    name: "Tribute to the Master",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "eachOwnReadyVampireBloodToPool", amount: 1 }],
      },
    ],
  },
  {
    // "Master. Lock all ready Tremere."  Every Methuselah's, including
    //  the player's own.
    krcgId: 101097,
    name: "Letter from Vienna",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "lockAllMatching", clan: "Tremere" }],
      },
    ],
  },
  // --- Legacy referendums, tranche 3 wave 6
  //     (docs/pool-widening-design.md §6). Four political actions that
  //     differ only in a filter and a resource, so they share one new
  //     primitive rather than four bespoke ones.
  {
    // "Successful referendum means each Methuselah gains 1 pool for each
    //  minion he or she controls."  MINION, not vampire — allies count.
    krcgId: 100115,
    name: "Autarkis Persecution",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refPerMinion", effect: "gainPool", amount: 1 }],
      },
    ],
  },
  {
    // "Successful referendum means each ready vampire with capacity of 8 or
    //  more gains 1 blood from the blood bank, and each vampire with
    //  capacity of 8 or more in any uncontrolled region gains 1 blood from
    //  the blood bank." Every seat's, the caller's included.
    //  docs/keepers-of-tradition-design.md §2 (wave 121)
    krcgId: 100933,
    name: "Honor the Elders",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPerMinion",
            effect: "gainBlood",
            amount: 1,
            who: { kind: "vampire", ready: true, minCapacity: 8 },
            alsoUncontrolled: true,
          },
        ],
      },
    ],
  },
  {
    // "Successful referendum means each Methuselah burns 2 pool for each
    //  vampire in torpor he or she controls."
    krcgId: 101391,
    name: "Perpetual Care",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPerMinion",
            effect: "burnPool",
            amount: 2,
            who: { kind: "vampire", inTorpor: true },
          },
        ],
      },
    ],
  },
  {
    // "Successful referendum means each Methuselah gains 1 pool for each
    //  ready Independent or Anarch vampire he or she controls."
    krcgId: 100671,
    name: "Exclusion Principle",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPerMinion",
            effect: "gainPool",
            amount: 1,
            who: { kind: "vampire", ready: true, sects: ["independent", "anarch"] },
          },
        ],
      },
    ],
  },
  {
    // "Successful referendum means all vampires with capacity below 4
    //  burn 1 blood."  ALL vampires, every Methuselah's, torpor included —
    //  a vampire in torpor is still a vampire in play. "Below 4" is
    //  capacity 3 or less.
    krcgId: 101535,
    name: "Rabble Razing",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPerMinion",
            effect: "burnBlood",
            amount: 1,
            who: { kind: "vampire", maxCapacity: 3 },
          },
        ],
      },
    ],
  },
  // --- Legacy political actions, tranche 1 wave 13
  //     (docs/pool-widening-design.md §6). Five referendums that tally a
  //     per-SEAT condition rather than a per-minion one: who is richer
  //     than the caller, who lacks an elder, how many clans a seat
  //     fields. The per-minion tally (`refPerMinion`, wave 6) counts
  //     inside one seat; these ask a question ABOUT the seat.
  {
    // "Successful referendum means you steal 1 pool from each Methuselah
    //  who has more pool than you do."
    krcgId: 102010,
    name: "Transfer of Power",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refStealPerSeat", amount: 1, from: { morePoolThanCaller: true } }],
      },
    ],
  },
  {
    // "Requires a ready Sabbat vampire with a capacity above 6.
    //  Successful referendum means you steal 1 pool from each Methuselah
    //  who does not control a vampire with a capacity above 6."
    //
    //  "Above 6" is capacity 7 or more on BOTH halves of the card — the
    //  requirement and the victim test are the same bound, and writing
    //  one of them as ">= 6" would make the caller its own victim's twin.
    krcgId: 101986,
    name: "Tithings",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    requiresCapacity: 7,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refStealPerSeat", amount: 1, from: { noVampireAboveCapacity: 6 } }],
      },
    ],
  },
  {
    // "Successful referendum means each Methuselah gains X pool, where X
    //  is the number of clans to which his or her ready vampires belong."
    krcgId: 100564,
    name: "Diversity",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "refClanDiversity", poolPerClan: 1 }] },
    ],
  },
  {
    // "Successful referendum means each vampire burns 1 blood. If this
    //  referendum fails, the acting vampire burns 1 blood."
    //
    //  EACH VAMPIRE — every Methuselah's, torpor included, the caller's
    //  own included. The failure clause is the first in the pool and is
    //  why `applyReferendumFailed` exists.
    krcgId: 100731,
    name: "The Final Nights",
    cardType: "politicalAction",
    bloodCost: 0,
    referendumFail: { callingVampireBurnsBlood: 1 },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "refPerMinion", effect: "burnBlood", amount: 1, who: { kind: "vampire" } },
        ],
      },
    ],
  },
  {
    // "Choose a clan. Successful referendum locks all vampires of that
    //  clan."
    krcgId: 100411,
    name: "Consanguineous Condemnation",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refLockClan" }] }],
  },
  // --- Legacy political actions, tranche 1 wave 14
  //     (docs/pool-widening-design.md §6). "Choose a ready <filter>" and
  //     then take something away from it: a title, the minion, or the
  //     card itself. One primitive, four filters, three outcomes.
  {
    // "Requires a Camarilla vampire. Choose a ready prince. Successful
    //  referendum means the prince loses his or her title."
    krcgId: 100382,
    name: "Command of the Harpies",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["camarilla"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refRemoveChosenMinion",
            who: { kind: "vampire", ready: true, title: ["prince"] },
            outcome: "loseTitle",
          },
        ],
      },
    ],
  },
  {
    // "Requires a Sabbat vampire. Choose a ready archbishop. Successful
    //  referendum means the chosen archbishop loses his or her title."
    krcgId: 100672,
    name: "Excommunication",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refRemoveChosenMinion",
            who: { kind: "vampire", ready: true, title: ["archbishop"] },
            outcome: "loseTitle",
          },
        ],
      },
    ],
  },
  {
    // "Requires a Sabbat vampire with capacity above 7. Choose a vampire
    //  with a capacity below 7 who belongs to the same clan as the acting
    //  vampire. Successful referendum means the chosen vampire is
    //  burned."
    //
    //  BURNED, so it reaches the ash heap — contrast Permanent Vacation
    //  below, which removes instead. Note what the card does NOT say: the
    //  target need not be READY, so a vampire in torpor is a legal
    //  choice, and it may be the caller's own clanmate in any seat.
    krcgId: 101671,
    name: "Sacrifice",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    requiresCapacity: 8,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refRemoveChosenMinion",
            who: { kind: "vampire", sameClanAsCaller: true, maxCapacity: 6 },
            outcome: "burn",
          },
        ],
      },
    ],
  },
  {
    // "Choose a ready ally. Successful referendum means the chosen ally
    //  is removed from the game."  REMOVED, not burned: it never reaches
    //  the ash heap and nothing can retrieve it (p. 16).
    krcgId: 101390,
    name: "Permanent Vacation",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refRemoveChosenMinion",
            who: { kind: "ally", ready: true },
            outcome: "removeFromGame",
          },
        ],
      },
    ],
  },
  {
    // "Choose a Methuselah. Successful referendum means each Methuselah
    //  burns 1 pool and the chosen Methuselah burns an additional pool."
    //  The chosen seat pays 2 in total: the table's 1 and its own 1.
    krcgId: 101699,
    name: "Screw the Masquerade!",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refChooseSeatsBurn", base: 1, chooseExactly: 1, everySeatBurns: 1 }],
      },
    ],
  },
  // --- Legacy political actions, tranche 1 wave 15
  //     (docs/pool-widening-design.md §6). The pay-to-keep sweeps: one
  //     referendum burns a whole category off the table, and every
  //     Methuselah is asked, card by card, whether to ransom theirs.
  {
    // "Requires a non-Camarilla vampire. Successful referendum means all
    //  locations are burned. Any Methuselah can keep any locations he or
    //  she controls by repaying their pool cost."
    //
    //  "Non-Camarilla" is spelled as the other three sects because `Sect`
    //  is a closed union and every vampire in the pool has one. A
    //  SECTLESS vampire is therefore excluded, which is the same
    //  print-faithful call the crypt widening made (§4a).
    krcgId: 101022,
    name: "Jericho Founding",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["anarch", "sabbat", "independent"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refBurnAllKeepable", what: "location" }],
      },
    ],
  },
  {
    // "Successful referendum means that all allies are burned. Any
    //  Methuselah can keep an ally or allies he or she controls by
    //  repaying their pool cost to recruit."
    krcgId: 101053,
    name: "Kindred Segregation",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "refBurnAllKeepable", what: "ally" }] },
    ],
  },
  {
    // "Successful referendum means all weapons are burned. A Methuselah
    //  may keep any of his or her minions' weapons by repaying their pool
    //  cost to equip."
    //
    //  MINIONS' weapons — attached, not at seat level, and an ally can
    //  carry one just as a vampire can.
    krcgId: 101380,
    name: "Peace Treaty",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refBurnAllKeepable", what: "weapon" }],
      },
    ],
  },
  // --- Legacy retainers and allies, tranche 3 wave 4
  //     (docs/pool-widening-design.md §6). A life total and one static
  //     apiece — the shape `spec.ally` and `mode.retainerLife` already
  //     cover exactly. NO new vocabulary in this wave.
  {
    // "Unique demon with 1 life. Put Charnas on a minion (this is a +1
    //  stealth Ⓓ action if the target minion is controlled by another
    //  Methuselah). Charnas inflicts 1 damage on the employer during their
    //  unlock phase. Charnas is immune to damage from the employer. If the
    //  employer is about to be burned, their controller can put Charnas on
    //  another minion." The unlock damage and the move are the bespoke
    //  overlay `charnas`. docs/first-blood-tremere-design.md §1
    krcgId: 100335,
    name: "Charnas the Imp",
    cardType: "retainer",
    bloodCost: 1,
    poolCost: 0,
    unique: true,
    requiresClan: ["Tremere"],
    employOnAnyMinion: true,
    permanent: {
      where: "bearer",
      statics: { immuneToEmployerDamage: true },
      tags: ["demon"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Mortal with 1 life. If the vampire with this retainer is in torpor,
    //  he or she gains 1 blood at the beginning of his or her minion
    //  phase." The phase-hook family's missing opener
    //  (docs/retainer-upkeep-design.md §1).
    krcgId: 100692,
    name: "Faithful Servant",
    cardType: "retainer",
    bloodCost: 2,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mortal"],
      retainerAbilities: { torporBloodAtMinionPhase: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Mortal with 1 life. During your minion phase, you may look at one
    //  card picked at random from your prey's hand."
    krcgId: 100776,
    name: "Fortune Teller",
    requiresClan: ["Ravnos"],
    cardType: "retainer",
    bloodCost: 1,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mortal"],
      retainerAbilities: { peekPreyRandomCard: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Unique GHOUL with 1 life. During your unlock phase, Carter's
    //  employer burns 1 blood, or Carter is burned. The vampire with this
    //  retainer gets +2 bleed."
    //
    // *"Ghouls are monsters, not mortal"* [ANK 20200203-2] [LSJ 20060515]
    // — the tag is `ghoul`, and that matters to every card that names one
    // kind or the other.
    krcgId: 101644,
    name: "Robert Carter",
    cardType: "retainer",
    bloodCost: 1,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { bleed: 2 },
      tags: ["ghoul"],
      unlockUpkeep: { blood: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Unique mortal with 1 life. The employer gets +1 bleed."
    krcgId: 101015,
    name: "J. S. Simmons, Esq.",
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: { where: "bearer", statics: { bleed: 1 }, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Unique mortal with 1 life. The employer gets +1 bleed."
    krcgId: 101943,
    name: "Tasha Morgan",
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: { where: "bearer", statics: { bleed: 1 }, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Unique mortal with 1 life. This minion gets an optional maneuver
    //  each combat."
    krcgId: 101018,
    name: "Jackie Therman",
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { maneuverPerCombat: 1 },
      tags: ["mortal"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Changeling with 1 life. This Malkavian gets +1 bleed."  The clan
    //  clause is a REQUIREMENT on who may employ it, not a filter on the
    //  static — a Changeling Muse only ever sits on a Malkavian.
    krcgId: 100338,
    name: "Childling Muse",
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 1,
    requiresClan: ["Malkavian"],
    permanent: { where: "bearer", statics: { bleed: 1 }, tags: ["changeling"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Mortal with 2 life. 1 strength, 0 bleed."  Not unique.
    krcgId: 101129,
    name: "Loyal Street Gang",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 1,
    requiresClan: ["Brujah"],
    ally: { life: 2, strength: 1, bleed: 0 },
    permanent: { where: "bearer", statics: {}, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mortal with 2 life. 2 strength, 0 bleed."
    krcgId: 101063,
    name: "The Knights",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    requiresClan: ["Brujah"],
    ally: { life: 2, strength: 2, bleed: 0 },
    permanent: { where: "bearer", statics: {}, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mortal with 1 life. 1 strength, 1 bleed. Gypsies get +1
    //  stealth on each of their actions."  The Double Deuce treatment:
    //  an ally's own stealth is a bearer static on its self-attached
    //  entry.
    krcgId: 100875,
    name: "Gypsies",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    requiresClan: ["Gangrel"],
    ally: { life: 1, strength: 1, bleed: 1 },
    permanent: { where: "bearer", statics: { stealth: 1 }, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Legacy equipment statics, tranche 3 wave 3
  //     (docs/pool-widening-design.md §6). Equipment whose whole text is a
  //     standing property of whoever carries it — no strike, no ability to
  //     use, nothing to decide. The bearer statics vocabulary says all of
  //     it, and the three cards that needed a new knob each needed exactly
  //     one.
  {
    // "Unique. The bearer gets +1 hunt."
    krcgId: 100003,
    name: "Aaron's Feeding Razor",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: { where: "bearer", statics: { hunt: 1 }, tags: [] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Electronic equipment. This minion gets an optional maneuver each
    //  combat."
    krcgId: 101007,
    name: "IR Goggles",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: { maneuverPerCombat: 1 },
      tags: ["electronic"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Vehicle. The minion with this vehicle gets an optional press each
    //  combat. A minion may have only 1 vehicle."  The vehicle limit is
    //  the `vehicle` tag, which `compileEquipment` already enforces.
    krcgId: 100898,
    name: "Hawg",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: { pressPerCombat: 1 },
      tags: ["vehicle"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Electronic. The bearer gets +1 bleed. A minion can have only one
    //  Laptop Computer."  Not `unique` — a Methuselah may control several,
    //  just not on one minion, which is what `exclusiveKey` says.
    krcgId: 101073,
    name: "Laptop Computer",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "bearer",
      statics: { bleed: 1 },
      tags: ["electronic"],
      exclusiveKey: "Laptop Computer",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "This equipment card represents a location and does not count as
    //  equipment while in play. Unique. Allies cannot block this vampire."
    //
    // The Living Manse treatment: `notEquipment` is the printed opt-out
    // from "every equipment card is tagged equipment", so cards that
    // punish equipment do not see it. Paid in BLOOD, not pool.
    krcgId: 101670,
    name: "Sacré-Cœur Cathedral, France",
    cardType: "equipment",
    bloodCost: 2,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { cannotBeBlockedBy: { kinds: ["ally"] } },
      tags: ["location", "notEquipment"],
      notEquipment: true,
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Vampires with capacity 8 or more cannot attempt to block
    //  the bearer."  The mirror of Rexton's `maxCapacity`, and read
    //  through `capacityOf` so a granted +1 capacity really does bar a 7.
    krcgId: 101781,
    name: "The Signet of King Saul",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { cannotBeBlockedBy: { minCapacity: 8 } },
      tags: [],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique equipment. Toreador and Toreador antitribu cannot block this
    //  minion."
    //
    // Both names are listed as printed. Toreador antitribu has no vampires
    // in this pool, so that half currently matches nobody — the Wall
    // Street Night precedent: the card is written as it reads, not as the
    // pool happens to be.
    krcgId: 100361,
    name: "Cloak of the Abalone",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { cannotBeBlockedBy: { clans: ["Toreador", "Toreador antitribu"] } },
      tags: [],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Legacy weapons, tranche 3 wave 1 (docs/pool-widening-design.md §6).
  //     The first library cards admitted from outside the V5 sets. They are
  //     here because they are the shape the weapon vocabulary already
  //     covers exactly: a strike, and nothing else. Every one of them is
  //     WHOLE — its entire printed text is expressed below, which is what
  //     admits it (CLAUDE.md, "No partial cards").
  {
    // "Weapon, gun. Strike: 2R damage."
    krcgId: 100529,
    name: "Desert Eagle",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    weapon: { damage: 2, ranged: true, aggravated: false },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Melee weapon. Strike: strength+2 damage."
    krcgId: 100130,
    name: "Bang Nakh — Tiger's Claws",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: { damage: null, handBonus: 2, ranged: false, aggravated: false },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Melee weapon. Strength+1 damage each strike."
    krcgId: 100139,
    name: "Bastard Sword",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    weapon: { damage: null, handBonus: 1, ranged: false, aggravated: false },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Melee weapon. Strength+1 damage each strike."
    krcgId: 101190,
    name: "Meat Cleaver",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    weapon: { damage: null, handBonus: 1, ranged: false, aggravated: false },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique melee weapon. Strike: strength aggravated damage."
    //  strength+0 — `handBonus` is omitted, which the compiler reads as 0.
    krcgId: 101715,
    name: "Sengir Dagger",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    weapon: { damage: null, ranged: false, aggravated: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon. 1 aggravated damage each strike."
    //  A weapon that is neither gun nor melee: fixed damage, but no "R",
    //  so it is a close-range strike.
    krcgId: 100226,
    name: "Blow Torch",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: { damage: 1, ranged: false, aggravated: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon, gun. 1R damage each strike, with an optional maneuver each
    //  combat."
    krcgId: 101682,
    name: "Saturday-Night Special",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    weapon: { damage: 1, ranged: true, aggravated: false, maneuverPerCombat: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon, gun. 3R damage each strike, with an optional maneuver each
    //  combat."
    krcgId: 101891,
    name: "Submachine Gun",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 4,
    weapon: { damage: 3, ranged: true, aggravated: false, maneuverPerCombat: true },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon. 3 damage as a strike, only usable once each combat."
    krcgId: 100317,
    name: "Chainsaw",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: { damage: 3, ranged: false, aggravated: false, usableOnce: "combat" },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Melee weapon. 3 damage each strike. This weapon is only usable once
    //  each combat."
    krcgId: 100811,
    name: "Gas-Powered Chainsaw",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    weapon: { damage: 3, ranged: false, aggravated: false, usableOnce: "combat" },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon, gun. 3R damage each strike, only usable once each combat."
    krcgId: 101685,
    name: "Sawed-Off Shotgun",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: { damage: 3, ranged: true, aggravated: false, usableOnce: "combat" },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Melee weapon. Strength+1 damage each strike, only usable once each
    //  combat."  Costs nothing (KRCG records no cost).
    krcgId: 100246,
    name: "Brass Knuckles",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    weapon: {
      damage: null,
      handBonus: 1,
      ranged: false,
      aggravated: false,
      usableOnce: "combat",
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon, Gun. 3R damage each strike, only usable once each round."
    krcgId: 100379,
    name: "Combat Shotgun",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 3,
    weapon: { damage: 3, ranged: true, aggravated: false, usableOnce: "round" },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon, gun. Strike: 4R damage, only usable once each round and
    //  only at long range."
    krcgId: 101168,
    name: "Mark V",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: {
      damage: 4,
      ranged: true,
      aggravated: false,
      onlyAtLongRange: true,
      usableOnce: "round",
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- EVENTS, the card type (docs/events-design.md) ---
  {
    // "Event. Each Methuselah gets +2 hand size for each victory point he
    //  or she has."
    krcgId: 100163,
    name: "The Bitter and Sweet Story",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "seat", statics: { handSizePerVictoryPointAll: 2 }, tags: ["event"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "If a vampire successfully hunts, move 1 blood from that vampire to
    //  this card after resolution. Burn this card if it has 5 blood."
    //
    //  "If the vampire gains no blood from their hunt, it is not
    //  successful" [LSJ 20050720-2] — which is what the engine's hunt
    //  success signal already means.
    krcgId: 100944,
    name: "Hunger Moon",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["event"],
      huntTax: { blood: 1, burnAt: 5 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Inconnu. Do not replace until your next unlock phase.
    //  Minion cards that change the target of a bleed action cost +1
    //  blood or life."
    krcgId: 101265,
    name: "Narrow Minds",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplace: "unlock",
    permanent: {
      where: "seat",
      // Every seat's seat-level permanents are scanned for a play-cost
      // modifier, so "minion cards" means everyone's without saying so.
      statics: { playCostMod: { amount: 1, pays: "bloodOrLife", redirectsBleed: true } },
      tags: ["event"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- GEHENNA: the recurring event (docs/gehenna-events-design.md) ---
  {
    // "Gehenna. Do not replace as long as this card is in play.
    //  During each Methuselah's discard phase, that Methuselah burns 1
    //  pool for each vampire in torpor they control."
    krcgId: 100581,
    name: "Dragonbound",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplace: "whileInPlay",
    permanent: { where: "seat", statics: {}, tags: ["event", "gehenna"] },
    eachMethuselah: {
      when: "discard",
      effect: { kind: "burnPoolPerTorpidVampire", amount: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. After each Methuselah's minion phase ends, each ready
    //  vampire controlled by that Methuselah with capacity less than the
    //  number of Gehenna events in play who did not hunt during that
    //  minion phase burns 1 blood."
    //
    //  "The hunt need not be successful for a vampire to avoid the
    //  effect" [LSJ 20050727] — so the latch is set at announcement.
    krcgId: 101974,
    name: "Thirst",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "seat", statics: {}, tags: ["event", "gehenna"] },
    eachMethuselah: {
      when: "afterMinionPhase",
      effect: { kind: "burnBloodUnlessHunted", amount: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. Requires 2 or more other Gehenna events in play. Do not
    //  replace until your next discard phase.
    //  During each Methuselah's unlock phase, that Methuselah can choose
    //  a location controlled by their prey. The chosen location is burned
    //  unless its controller burns 2 pool."
    krcgId: 100409,
    name: "Conquest of Humanity",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplace: "discard",
    requiresOtherGehennaEvents: 2,
    permanent: { where: "seat", statics: {}, tags: ["event", "gehenna"] },
    eachMethuselah: {
      when: "unlock",
      effect: { kind: "burnPreyLocation", ransom: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- GEHENNA: the unlock-phase trio (docs/gehenna-unlock-design.md) ---
  {
    // "Gehenna. Requires 1 or more other Gehenna events in play. Do not
    //  replace until a titled vampire goes to torpor. During each
    //  Methuselah's unlock phase, that Methuselah CAN choose a ready
    //  vampire controlled by their prey. The chosen vampire takes 1
    //  unpreventable environmental damage. Titled vampires can call a
    //  referendum to burn this card as a +1 stealth political action."
    //
    //  "Is not replaced until the condition is met, even if it is burned"
    //  [LSJ 20080805] — the wait is on the SEAT, not on the card, which
    //  is what `drawWhenCondition` already records.
    krcgId: 101279,
    name: "The New Inquisition",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplaceUntil: "titledVampireTorpor",
    requiresOtherGehennaEvents: 1,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["event", "gehenna"],
      vulnerableTo: { who: { titled: true }, stealth: 1, via: "politicalAction" },
    },
    eachMethuselah: {
      when: "unlock",
      effect: { kind: "damageReadyVampire", whose: "prey", amount: 1, optional: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. Do not replace until your next discard phase. Requires at
    //  least two other Gehenna cards controlled by OTHER METHUSELAHS in
    //  play. During each Methuselah's unlock phase, he or she CHOOSES a
    //  ready vampire he or she controls. The chosen vampire takes 1
    //  unpreventable damage. Earth Meld cards cost 2 additional blood."
    krcgId: 100148,
    name: "Becoming of Ennoia",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplace: "discard",
    requiresOtherGehennaEvents: 2,
    gehennaGateOthersOnly: true,
    permanent: {
      where: "seat",
      // A named-card tax, the Villein/Minion Tap shape: every seat's
      // seat-level permanents are scanned, so it reaches the table.
      statics: { playCostMod: { amount: 2, pays: "blood", cardName: "Earth Meld" } },
      tags: ["event", "gehenna"],
    },
    eachMethuselah: {
      when: "unlock",
      effect: { kind: "damageReadyVampire", whose: "self", amount: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. Requires 2 or more other Gehenna events in play. Do not
    //  replace as long as this card is in play. During each Methuselah's
    //  unlock phase, if that Methuselah controls 3 or more vampires of the
    //  same clan, they burn one of those vampires. If that vampire's
    //  capacity is 6 or more, that Methuselah ignores this effect until
    //  the end of the game."
    krcgId: 101566,
    name: "Recalled to the Founder",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplace: "whileInPlay",
    requiresOtherGehennaEvents: 2,
    permanent: { where: "seat", statics: {}, tags: ["event", "gehenna"] },
    eachMethuselah: {
      when: "unlock",
      effect: { kind: "burnSameClanVampire", sameClan: 3, exemptFromCapacity: 6 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- GEHENNA taxes (docs/gehenna-taxes-design.md) ---
  {
    // "Gehenna. Do not replace until a vampire moves from torpor to the
    //  ready region.
    //  Actions performed by vampires in torpor cost +1 blood. Rescuing an
    //  older vampire from torpor costs +1 blood."
    krcgId: 101994,
    name: "Torpid Blood",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplaceUntil: "vampireLeavesTorpor",
    permanent: {
      where: "seat",
      statics: { torporActionTax: 1, olderRescueTax: 1 },
      tags: ["event", "gehenna"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. Requires 1 or more other Gehenna events in play. Do not
    //  replace until a vampire commits diablerie.
    //  Cards requiring 1 or more Disciplines at the superior level cost +1
    //  blood. Vampires who commit diablerie ignore this effect until a
    //  Gehenna event is played."
    krcgId: 101807,
    name: "The Slow Withering",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplaceUntil: "diablerie",
    requiresOtherGehennaEvents: 1,
    permanent: {
      where: "seat",
      // Every seat's seat-level permanents are scanned for a play-cost
      // modifier, so "cards" means everyone's without saying so.
      statics: {
        playCostMod: {
          amount: 1,
          pays: "blood",
          requiresSuperiorDiscipline: true,
          exemptDiablerists: true,
        },
      },
      tags: ["event", "gehenna"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. Requires at least 2 other Gehenna events in play. Do not
    //  replace until your prey is ousted.
    //  A Methuselah cannot gain pool during their own turn unless they
    //  have the Edge or at least 1 victory point (instead, any pool they
    //  would gain goes to the blood bank)."
    krcgId: 101640,
    name: "The Rising",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplaceUntil: "preyOusted",
    requiresOtherGehennaEvents: 2,
    permanent: {
      where: "seat",
      statics: { barsPoolGainOnOwnTurn: true },
      tags: ["event", "gehenna"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Events that are one table-wide RULE
  //     (docs/table-rule-events-design.md) ---
  {
    // "Government. When a Methuselah uses a discard phase action to
    //  discard a card, he or she doesn't draw to replace that card until
    //  his or her next unlock phase."
    krcgId: 101420,
    name: "Port Authority",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "seat", statics: { barsDiscardReplacement: true }, tags: ["event"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Government. Any minion who successfully performs an equip action
    //  unlocks at the end of the turn."
    krcgId: 101305,
    name: "NRA PAC",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "seat", statics: { unlockAfterEquip: true }, tags: ["event"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Inconnu. Blood hunt referendums get an additional 2 votes against
    //  the referendum."
    krcgId: 102085,
    name: "Urban Jungle",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "seat", statics: { bloodHuntVotesAgainst: 2 }, tags: ["event"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Events that keep a COUNTER (docs/counter-clock-events-design.md) ---
  {
    // "Government. During your unlock phase, add two counters to this card
    //  from the blood bank. When a vampire with capacity less than X is
    //  blocked while hunting, where X is the number of counters on this
    //  card, burn that vampire and all the counters on this card."
    krcgId: 100577,
    name: "Dr. Marisa Fletcher, CDC",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: { blockedHuntBurn: true },
      tags: ["event"],
      // "From the blood bank" — conjured, not bought out of pool.
      unlockCounter: { amount: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Government. If an ally is burned in combat with an acting vampire,
    //  add 1 counter to this card and inflict 2 unpreventable
    //  environmental damage on the acting vampire after the combat ends.
    //  If this card has 4 counters, burn it."
    krcgId: 100709,
    name: "FBI Special Affairs Division",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: { allyBurnedInCombat: { damage: 2, burnAt: 4 } },
      tags: ["event"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. Do not replace until a vampire commits diablerie.
    //  This card comes into play with 10 counters. After another Gehenna
    //  event is played, burn 1 counter from this card. Blood hunts cannot
    //  be called on vampires with capacity greater than the number of
    //  counters on this card who diablerize a younger vampire."
    krcgId: 100796,
    name: "Fueled by Heart's Blood",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplaceUntil: "diablerie",
    permanent: {
      where: "seat",
      statics: {
        startsWithCounters: 10,
        burnCounterOnGehennaEvent: true,
        barsBloodHuntAboveCounters: true,
      },
      tags: ["event", "gehenna"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Conditional weapons (docs/conditional-weapons-design.md) ---
  {
    // "Weapon: gun. 1R damage each strike, with two optional maneuvers
    //  each combat."
    krcgId: 100516,
    name: "Deer Rifle",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: { damage: 1, ranged: true, aggravated: false, maneuversPerCombat: 2 },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Melee weapon. Strike: strength+1 damage, with 1 optional maneuver
    //  each combat, only usable to get to close range."
    krcgId: 100175,
    name: "Blade of Bellona",
    requiresClan: ["Salubri antitribu"],
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    weapon: {
      damage: null,
      handBonus: 1,
      ranged: false,
      aggravated: false,
      maneuverPerCombat: true,
      maneuverToCloseOnly: true,
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon. 6R damage each strike; only usable after the first round of
    //  combat; only usable at long range."
    krcgId: 101656,
    name: "RPG Launcher",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 2,
    weapon: {
      damage: 6,
      ranged: true,
      aggravated: false,
      onlyAtLongRange: true,
      notFirstRound: true,
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Blood at the referendum (docs/referendum-blood-design.md) ---
  {
    // "Only usable during a referendum.
    //  Each vampire with a capacity above 4 can burn blood to gain votes.
    //  A vampire gains 1 vote for each blood he or she burns. A vampire
    //  with a capacity above 7 gains an additional vote for each blood he
    //  or she burns."
    krcgId: 101230,
    name: "Mob Rule",
    cardType: "modifierOrReaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "bloodForVotes",
            minCapacity: 4,
            votesPerBlood: 1,
            bigCapacity: 7,
            bigVotesPerBlood: 1,
          },
        ],
      },
    ],
  },
  {
    // "Requires a ready anarch. Only usable during a referendum before any
    //  votes and ballots are cast.
    //  During this referendum, each ready anarch may burn 1 blood to gain
    //  1 additional vote. If the referendum fails, this acting vampire
    //  takes 2 unpreventable damage."
    krcgId: 101541,
    name: "Rant!",
    cardType: "actionModifier",
    bloodCost: 0,
    requiresSect: ["anarch"],
    referendumFail: { callingVampireDamage: 2 },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "bloodForVotes", sect: "anarch", votesPerBlood: 1, maxBloodPerMinion: 1 },
        ],
      },
    ],
  },
  {
    // "Requires a ready titled Sabbat vampire. Only usable during a
    //  referendum.
    //  Any vampire casting votes or ballots against this referendum burns
    //  1 blood when the results are tallied."
    krcgId: 100337,
    name: "Cheval de Bataille",
    cardType: "actionModifier",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    requiresTitled: true,
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "taxVotesAgainst", blood: 1 }] },
    ],
  },
  // --- The lock as currency (docs/lock-as-currency-design.md) ---
  {
    // "Only usable when this vampire successfully blocks an ally or a
    //  younger vampire (play before combat, if any).
    //  This vampire doesn't lock for successfully blocking."
    krcgId: 101221,
    name: "Minor Irritation",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // The window rule is read off the MODE, not the spec — the
        // enumerator looks for the mode carrying it.
        usable: ["afterBlockResolution"],
        effects: [{ kind: "noLockForBlocking" }],
      },
    ],
  },
  {
    // "Only usable when an ally or younger vampire is bleeding you, after
    //  blocks are declined. Lock this reacting vampire. Choose another
    //  Methuselah other than the acting minion's controller. The acting
    //  minion is now bleeding that Methuselah."
    krcgId: 101126,
    name: "Lost in Translation",
    cardType: "reaction",
    bloodCost: 2,
    usable: ["bleedTargetsYou", "afterBlocksDeclined"],
    modes: [
      {
        level: "basic",
        discipline: null,
        // The redirect enumerator already excludes both this seat and the
        // ACTING seat, which is exactly "another Methuselah other than the
        // acting minion's controller".
        effects: [{ kind: "redirectBleed", lockSelf: true, allyOrYoungerOnly: true }],
      },
    ],
  },
  {
    // "Requires a vampire. Usable by a locked vampire.
    //  Choose a younger locked vampire you control. The chosen vampire can
    //  play reaction cards and attempt to block as though unlocked until
    //  the current action is concluded. A vampire may play only one Fillip
    //  each turn."
    krcgId: 100729,
    name: "Fillip",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["byVampire", "alsoByLockedMinion"],
    oncePerTurnPerVampire: true,
    modes: [
      {
        level: "basic",
        discipline: null,
        // "As though unlocked, for this action" is exactly a wake (p. 44):
        // `awake` grants reactions and blocking without unlocking, and it
        // is scoped to the action already.
        effects: [{ kind: "wakeOther", who: "youngerLockedVampire" }],
      },
    ],
  },
  // --- Buying a block (docs/buying-a-block-design.md) ---
  {
    // "Do not replace until your next unlock phase.
    //  +1 intercept. Not usable by a vampire with more than 0 intercept."
    krcgId: 101093,
    name: "Legwork",
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    onlyIfNoIntercept: true,
    delayedReplace: "unlock",
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "modifyIntercept", amount: 1 }] },
    ],
  },
  {
    // "Do not replace until after this action. Only usable during a bleed
    //  against you. This reacting vampire gets +2 intercept. A vampire
    //  cannot play both Pack Tactics and Elder Intervention during the
    //  same action."
    krcgId: 101343,
    name: "Pack Tactics",
    cardType: "reaction",
    bloodCost: 1,
    usable: ["bleedTargetsYou"],
    notWithThisAction: ["Elder Intervention"],
    delayedReplace: "afterAction",
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "modifyIntercept", amount: 2 }] },
    ],
  },
  {
    // "Only usable by a locked vampire. This vampire unlocks and attempts
    //  to block."
    krcgId: 100628,
    name: "Eluding the Arms of Morpheus",
    cardType: "reaction",
    bloodCost: 1,
    usable: ["byLockedMinion"],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "unlockAndAttemptBlock" }] },
    ],
  },
  // --- Blocked, but no combat (docs/no-combat-design.md) ---
  {
    // "Only usable when this vampire is successfully blocked by a vampire
    //  of the same clan (play before combat). Cancel the block and
    //  combat. The action continues as normal, and no vampires of that
    //  clan may block the acting vampire for the remainder of the turn."
    krcgId: 100354,
    name: "Clan Loyalty",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "cancelBlockCombat",
            outcome: "continueAction",
            requiresSameClanBlocker: true,
            barBlockerClanThisTurn: true,
          },
        ],
      },
    ],
  },
  {
    // "Only usable when an action is blocked. Combat does not occur. Put
    //  this card into play. While in play, this card represents an ally
    //  with 3 life and 2 strength who can strike for 2R damage; this ally
    //  enters combat with the blocking minion. Blood Brother Ambush may
    //  play cards requiring basic Potence [pot] as a vampire with a
    //  capacity of 3. If a card would give them blood, give them life
    //  instead. Burn this card at the end of combat or if the combat is
    //  canceled."
    //
    //  "If a card would give them blood, give them life instead" needs no
    //  code: an ally's life IS its blood field in this engine (p. 11).
    krcgId: 100195,
    name: "Blood Brother Ambush",
    requiresClan: ["Brujah antitribu"],
    cardType: "actionModifier",
    bloodCost: 2,
    ally: {
      life: 3,
      strength: 2,
      bleed: 0,
      strike: { damage: 2, ranged: true },
      playsAsVampire: { pot: "basic" },
    },
    permanent: { where: "bearer", statics: { burnAtCombatEnd: true }, tags: [] },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "cancelBlockCombat", outcome: "ambush" }],
      },
    ],
  },
  {
    // "Ghoul with 4 life. Requires a ready vampire.
    //  When this vampire is blocked, he or she may burn this retainer and
    //  unlock instead of entering combat. (This does not unlock the
    //  blocker.)"
    krcgId: 100817,
    name: "Ghoul Escort",
    cardType: "retainer",
    requiresVampire: true,
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      retainerAbilities: { burnToAvoidCombat: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 4, effects: [] }],
  },
  // --- First strike (docs/first-strike-cards-design.md) ---
  {
    // "Do not replace until after combat.
    //  Strike: hand strike (at strength damage) with first strike. If
    //  more than 1 damage is inflicted with this strike, ignore the
    //  excess."
    krcgId: 101529,
    name: "Quick Jab",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "afterCombat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "strikeHandBonus", bonus: 0, firstStrike: true, capDamage: 1 },
        ],
      },
    ],
  },
  {
    // "Strike: prevent 2 damage from the opposing minion's next hand
    //  strike this round (including any currently-resolving hand strike).
    //  If another round of combat occurs, this minion gets first strike
    //  on his or her initial strike that round."
    krcgId: 100763,
    name: "Forearm Block",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "strikePreventHandStrike", amount: 2, firstStrikeNextRound: true },
        ],
      },
    ],
  },
  {
    // "Play after range is determined. Only usable at close range. Not
    //  usable if this minion played a Haymaker last round.
    //  This minion's initial strike this round will be strike: hand
    //  strike at +1 damage, and the opposing minion's initial strike this
    //  round gets first strike. If either minion inflicts more damage
    //  than the other this round, that minion gets an optional press this
    //  round."
    krcgId: 100900,
    name: "Haymaker",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["onlyAtCloseRange"],
        effects: [{ kind: "haymaker", bonus: 1, notAfterOwnLastRound: true }],
      },
    ],
  },
  // --- What a strike is made of (docs/strike-sources-design.md) ---
  {
    // "Strike: hand strike or use a melee weapon strike. This strike is
    //  at +1 damage."
    krcgId: 100328,
    name: "Channeling the Beast",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "strikeHandBonus", bonus: 1, orMeleeWeapon: true }],
      },
    ],
  },
  {
    // "Do not replace until after combat.
    //  Strike: hand strike or use a melee weapon strike. This strike is
    //  at +1 damage."
    //
    //  Channeling the Beast's twin, and the pair is why both are in this
    //  wave: the ONLY difference is the replacement clause, so they test
    //  each other.
    krcgId: 101131,
    name: "Lucky Blow",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "afterCombat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "strikeHandBonus", bonus: 1, orMeleeWeapon: true }],
      },
    ],
  },
  {
    // "Only usable at close range. Choose a weapon possessed by the
    //  opposing minion. Strike: X damage, where X is the pool cost of the
    //  chosen weapon."
    krcgId: 102083,
    name: "Up Yours!",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // The range gates are MODE rules (a card can have a close mode
        // and a long one); at spec level they are silently ignored.
        usable: ["onlyAtCloseRange"],
        effects: [{ kind: "strikeWeaponCost" }],
      },
    ],
  },
  {
    // "Only usable at long range. Strike: dodge, with an optional press."
    //  "The optional press can only be used during the current round"
    //  [TOM 19960521] — which is what a press credit already is.
    krcgId: 100123,
    name: "Backflip",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["onlyAtLongRange"],
        effects: [{ kind: "strikeDodge", riders: { press: 1 } }],
      },
    ],
  },
  // --- A second minion helps the action through
  //     (docs/second-minion-modifiers-design.md) ---
  {
    // "Only usable by a ready unlocked minion with a gun other than the
    //  acting minion. The blocking minion gets -1 intercept."
    //
    //  "Can only be played by the CONTROLLER OF THE ACTING MINION"
    //  [LSJ 19990425] — which is what an action modifier is (p. 12), so
    //  the rule needs no clause of its own.
    krcgId: 101907,
    name: "Suppressing Fire",
    cardType: "actionModifier",
    bloodCost: 0,
    requiresAttachedTag: ["gun"],
    usable: ["byOtherUnlockedVampire"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "modifyBlockerIntercept", amount: -1 }],
      },
    ],
  },
  {
    // "Only usable by a ready unlocked Ravnos other than the acting
    //  minion. Allies and vampires younger than this modifying Ravnos get
    //  -1 intercept."
    krcgId: 102204,
    name: "Zapaderin",
    cardType: "actionModifier",
    bloodCost: 1,
    requiresClan: ["Ravnos"],
    usable: ["byOtherUnlockedVampire"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "modifyFilteredIntercept",
            amount: -1,
            kinds: ["ally"],
            youngerThanPlayer: true,
          },
        ],
      },
    ],
  },
  {
    // "Requires a ready Sabbat vampire. Only usable when the action is
    //  announced. Choose another ready Sabbat vampire you control. The
    //  chosen vampire burns 1 blood, or this card has no effect. This
    //  action gets +1 stealth, even if stealth is not yet needed."
    krcgId: 101867,
    name: "Stealth Ritus",
    cardType: "actionModifier",
    bloodCost: 1,
    requiresSect: ["sabbat"],
    usable: ["onlyAsAnnounced", "evenIfNotNeeded"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "otherMinionPaysBlood", amount: 1, sect: "sabbat", thenStealth: 1 },
        ],
      },
    ],
  },
  // --- Retainers bought with a price (docs/retainer-prices-design.md) ---
  {
    // "Ghoul with 1 life.
    //  Vampire with this retainer may burn X blood to get +X intercept
    //  for the current action."
    krcgId: 100428,
    name: "Corpse Minion",
    requiresClan: ["Tremere"],
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      retainerAbilities: { burnBloodForIntercept: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Requires a non-Camarilla vampire. Unique mortal with 1 life.
    //  Malajit's employer may lock him to get +1 stealth for the current
    //  action. If that action is blocked, burn Malajit."
    krcgId: 101148,
    name: "Malajit Chandramouli",
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    requiresSect: ["sabbat", "anarch", "independent"],
    permanent: {
      where: "bearer",
      statics: { burnIfEmployerBlocked: true },
      tags: ["mortal"],
      retainerAbilities: { lockForStealth: { amount: 1, burnIfBlocked: true } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    // "Unique ghoul with 1 life.
    //  The employer can burn 1 blood to set the range for the round
    //  before range is determined during the first round of combat."
    krcgId: 101320,
    name: "Omael Kuman",
    requiresClan: ["Banu Haqim"],
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      retainerAbilities: { burnBloodToSetRange: { blood: 1 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  // --- Allies whose Ⓓ action destroys a card in play
  //     (docs/destroyer-allies-design.md) ---
  {
    // "Unique mortal with 2 life. 2 strength, 0 bleed.
    //  The Bruisers may take a Ⓓ action to burn a location controlled by
    //  your prey."
    krcgId: 100259,
    name: "The Bruisers",
    requiresClan: ["Brujah antitribu"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    ally: { life: 2, strength: 2, bleed: 0 },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mortal"],
      grantedAction: { do: "burnPermanent", what: "location", scope: "prey", directed: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Mortal with 2 life. 1 strength, 0 bleed.
    //  As a Ⓓ action, Arcanum Investigator can burn an equipment card
    //  possessed by a minion controlled by your predator or prey."
    //
    //  "His action is directed against the Methuselah CONTROLLING THE
    //  EQUIPMENT, not the minion it's on" [LSJ 20090324] — which is what
    //  `targetPermanent` already means, so the bearer being someone
    //  else's problem never arises.
    krcgId: 100083,
    name: "Arcanum Investigator",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    ally: { life: 2, strength: 1, bleed: 0 },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mortal"],
      grantedAction: {
        do: "burnPermanent",
        what: "equipment",
        scope: "predatorOrPrey",
        directed: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique wraith with 2 life. 1 strength, 1 bleed.
    //  Felix can burn a location as a +1 stealth Ⓓ action that costs 1
    //  pool."
    krcgId: 100719,
    name: 'Felix "Fix" Hessian',
    requiresClan: ["Giovanni"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    ally: { life: 2, strength: 1, bleed: 1, subtype: "wraith" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["wraith"],
      grantedAction: {
        do: "burnPermanent",
        what: "location",
        directed: true,
        stealth: 1,
        poolCost: 1,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Plain allies (docs/plain-allies-design.md, tranche 1 wave 45) ---
  {
    // "Unique mortal with 3 life. 0 strength, 0 bleed.
    //  The Slashers may strike for 1R damage."  Brujah icon (p. 10).
    krcgId: 101799,
    name: "The Slashers",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    requiresClan: ["Brujah"],
    ally: { life: 3, strength: 0, bleed: 0, subtype: "mortal", strike: { damage: 1, ranged: true } },
    permanent: { where: "bearer", statics: {}, tags: [] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Mage with 2 life. 0 strength, 1 bleed.
    //  Outcast Mage may strike for 2R damage. Outcast Mage gets one
    //  optional maneuver each combat."  Tremere icon (p. 10). The maneuver
    //  is the same `maneuverPerCombat` static a gun carries, on the ally's
    //  own self-attached entry.
    krcgId: 101337,
    name: "Outcast Mage",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    requiresClan: ["Tremere"],
    ally: { life: 2, strength: 0, bleed: 1, strike: { damage: 2, ranged: true } },
    permanent: { where: "bearer", statics: { maneuverPerCombat: 1 }, tags: ["mage"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Ghoul with 2 life. 1 bleed, 1 strength.
    //  Rafastio Ghoul can play cards requiring basic Blood Sorcery [tha]
    //  as a vampire with a capacity of 3."  No clan icon.
    krcgId: 101537,
    name: "Rafastio Ghoul",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    ally: { life: 2, strength: 1, bleed: 1, subtype: "ghoul", playsAsVampire: { tha: "basic" } },
    permanent: { where: "bearer", statics: {}, tags: [] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Ghoul with 1 life. 1 strength, 0 bleed.
    //  Procurer may move 1 blood from the blood bank to a ready vampire
    //  you control as a +2 stealth action."  No clan icon. Seraphina's
    //  `addBlood` arm, narrowed to vampires and undirected.
    krcgId: 101491,
    name: "Procurer",
    cardType: "ally",
    bloodCost: 2,
    poolCost: 0,
    ally: { life: 1, strength: 1, bleed: 0, subtype: "ghoul" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      grantedAction: { do: "addBlood", amount: 1, stealth: 2, vampiresOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mortal with 1 life. 4 strength, 0 bleed.
    //  The Muddled Vampire Hunter strikes with first strike. He may enter
    //  combat with a ready vampire controlled by another Methuselah as a
    //  Ⓓ action."  Malkavian icon (p. 10). First strike is the permanent
    //  static `firstStrike` (docs/first-strike-design.md); the rush is War
    //  Ghoul's, minus his own controller's vampires.
    krcgId: 101250,
    name: "Muddled Vampire Hunter",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    requiresClan: ["Malkavian"],
    ally: { life: 1, strength: 4, bleed: 0, subtype: "mortal" },
    rush: { targets: "vampire", othersOnly: true },
    permanent: { where: "bearer", statics: { firstStrike: true }, tags: [] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Plain allies II (docs/plain-allies-design.md §4, tranche 1 wave 46) ---
  {
    // "Unique mage with 2 life. 0 strength, 2 bleed.
    //  Thadius Zho can strike: 2R damage. He gets 1 optional maneuver each
    //  combat. He can burn 1 blood from a vampire as a +1 stealth Ⓓ
    //  action."  Tremere icon (p. 10).
    krcgId: 101963,
    name: "Thadius Zho",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    requiresClan: ["Tremere"],
    ally: { life: 2, strength: 0, bleed: 2, strike: { damage: 2, ranged: true } },
    permanent: {
      where: "bearer",
      statics: { maneuverPerCombat: 1 },
      tags: ["mage"],
      grantedAction: { do: "burnBlood", amount: 1, stealth: 1, directed: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Mortal with 3 life. 1 strength, 0 bleed. Operation Antigen.
    //  ECTU Operative can strike: 1R damage. He gets 1 optional maneuver
    //  each combat. He can burn a vampire in torpor as a Ⓓ action."
    //  "Operation Antigen" is a printed keyword with no rules of its own
    //  (no card in the pool reads it); it rides in the tags.
    krcgId: 102237,
    name: "ECTU Operative",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    ally: { life: 3, strength: 1, bleed: 0, subtype: "mortal", strike: { damage: 1, ranged: true } },
    permanent: {
      where: "bearer",
      statics: { maneuverPerCombat: 1 },
      tags: ["antigen"],
      grantedAction: { do: "burnTorporVampire", directed: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Mortal with 2 life. 0 strength, 0 bleed.
    //  Rom Gypsy may strike for 1R damage. Rom Gypsy gets one optional
    //  maneuver each combat. Lock to give a Ravnos you control +1
    //  stealth."  Ravnos icon (p. 10). The lock is the location
    //  `lockGrant`, on the ally's own entry.
    krcgId: 101650,
    name: "Rom Gypsy",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    requiresClan: ["Ravnos"],
    ally: { life: 2, strength: 0, bleed: 0, subtype: "mortal", strike: { damage: 1, ranged: true } },
    permanent: {
      where: "bearer",
      statics: { maneuverPerCombat: 1 },
      tags: [],
      lockGrant: { grant: "stealth", amount: 1, clan: "Ravnos", ownOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Allies with two Ⓓ actions (docs/plain-allies-design.md §5,
  //     tranche 1 wave 47) ---
  {
    // "Unique mortal with 3 life. 2 strength, 0 bleed.
    //  The Young Bloods can burn 2 blood from a locked vampire with a
    //  capacity less than 8 as a +1 stealth Ⓓ action. If a vampire
    //  controlled by another Methuselah burns the Young Bloods in combat
    //  or as an action, he or she gains 2 blood."  No clan icon.
    krcgId: 102202,
    name: "Young Bloods",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    ally: { life: 3, strength: 2, bleed: 0, subtype: "mortal", burnBounty: { blood: 2 } },
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      grantedAction: {
        do: "burnBlood",
        amount: 2,
        stealth: 1,
        directed: true,
        lockedOnly: true,
        maxCapacity: 8,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique ghoul with 4 life. 1 strength, 1 bleed.
    //  Gregory can steal 1 blood (becoming life) from a vampire controlled
    //  by another Methuselah as a +1 stealth Ⓓ action. He can burn a
    //  vampire in torpor to gain 2 life as a Ⓓ action. During your unlock
    //  phase, Gregory burns 1 life."  No clan icon. The pool's first card
    //  with TWO granted actions.
    krcgId: 100855,
    name: "Gregory Winter",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    ally: { life: 4, strength: 1, bleed: 1, subtype: "ghoul" },
    permanent: {
      where: "bearer",
      statics: { unlockBurnLife: 1 },
      tags: [],
      grantedAction: { do: "burnBlood", amount: 1, steal: true, stealth: 1, directed: true },
      grantedActions: [{ do: "burnTorporVampire", gainLife: 2, directed: true }],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mummy with 3 life. 2 strength, 0 bleed.
    //  Amam can enter combat with a minion as a Ⓓ action. Amam can burn a
    //  vampire in torpor to gain 1 life as a Ⓓ action. If a minion
    //  opposing Amam in combat is burned, Amam can gain 1 life. If Amam is
    //  burned, shuffle him into his owner's library."  Ministry icon.
    //  The rush is its own field, so this needs only one `grantedAction`.
    krcgId: 100042,
    name: "Amam the Devourer",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    requiresClan: ["Ministry"],
    ally: {
      life: 3,
      strength: 2,
      bleed: 0,
      subtype: "mortal",
      opposingBurnedGainLife: 1,
      shuffleIntoLibraryOnBurn: true,
    },
    rush: { targets: "minion" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mummy"],
      grantedAction: { do: "burnTorporVampire", gainLife: 1, directed: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- The mummies (docs/mummies-design.md, tranche 1 wave 48) ---
  {
    // "Unique mummy with 3 life. 1 strength, 2 bleed.
    //  Qetu gets 1 optional press each combat, only usable to end combat.
    //  If Qetu is burned, shuffle her into her owner's library."
    krcgId: 101527,
    name: "Qetu the Evil Doer",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    requiresClan: ["Ministry"],
    ally: { life: 3, strength: 1, bleed: 2, shuffleIntoLibraryOnBurn: true },
    permanent: { where: "bearer", statics: { endPressPerCombat: 1 }, tags: ["mummy"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mummy with 2 life. 2 strength, 1 bleed.
    //  During an action, Saatet-ta can lock to give a Follower of Set you
    //  control +1 stealth, +1 intercept, or +1 bleed. If she is burned,
    //  shuffle her into her owner's library."
    //  "Follower of Set" is the Ministry (the V5 renaming).
    krcgId: 101665,
    name: "Saatet-ta",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    requiresClan: ["Ministry"],
    ally: { life: 2, strength: 2, bleed: 1, shuffleIntoLibraryOnBurn: true },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mummy"],
      lockGrant: {
        grant: "stealth",
        grants: ["stealth", "intercept", "bleed"],
        amount: 1,
        clan: "Ministry",
        ownOnly: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mummy with 5 life. 2 strength, 0 bleed.
    //  Nephren-Ka can prevent 1 non-aggravated damage each combat. He can
    //  play cards requiring basic Necromancy [nec] as a vampire. He can
    //  enter combat with a minion as a Ⓓ action. If he is burned, shuffle
    //  him into his owner's library."
    //
    //  The Necromancy clause is implemented and correct, and matters to
    //  nothing today: no card in the pool requires [nec] (V5 replaced it
    //  with Oblivion). That is not §0 inertness — the CARD does plenty —
    //  and it costs nothing the day a [nec] card is admitted.
    krcgId: 101273,
    name: "Nephren-Ka",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    requiresClan: ["Ministry"],
    ally: {
      life: 5,
      strength: 2,
      bleed: 0,
      shuffleIntoLibraryOnBurn: true,
      playsAsVampire: { nec: "basic" },
    },
    rush: { targets: "minion" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mummy"],
      retainerAbilities: { preventPerCombat: 1, preventNonAggOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- The mummies, closed out (docs/mummies-design.md §§4-5, wave 49) ---
  {
    // "Unique mummy with 3 life. 3 strength, 1 bleed.
    //  Akhenaten can play cards requiring basic Necromancy [nec] as a
    //  3-capacity vampire. In combat with a Follower of Set, any damage he
    //  inflicts is aggravated. Akhenaten can burn himself to burn a
    //  Follower of Set controlled by your prey as a Ⓓ action. If he is
    //  burned, shuffle him into his owner's library."  No clan icon.
    krcgId: 100033,
    name: "Akhenaten, The Sun Pharaoh",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 4,
    unique: true,
    ally: {
      life: 3,
      strength: 3,
      bleed: 1,
      shuffleIntoLibraryOnBurn: true,
      playsAsVampire: { nec: "basic" },
    },
    permanent: {
      where: "bearer",
      statics: { allDamageAggravatedVsClan: "Ministry" },
      tags: ["mummy"],
      grantedAction: {
        do: "burnSelfAndBurnMinion",
        targetClan: "Ministry",
        scope: "prey",
        directed: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mummy with 3 life. 3 strength, 2 bleed.
    //  Kherebutu can play cards requiring basic Necromancy [nec] as a
    //  vampire with capacity 3. Kherebutu can burn himself and a Tremere
    //  with capacity 4 or less controlled by your prey as a Ⓓ action. If
    //  he is burned, shuffle him in his owner's library."
    krcgId: 101047,
    name: "Kherebutu",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 5,
    unique: true,
    requiresClan: ["Ministry"],
    ally: {
      life: 3,
      strength: 3,
      bleed: 2,
      shuffleIntoLibraryOnBurn: true,
      playsAsVampire: { nec: "basic" },
    },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mummy"],
      grantedAction: {
        do: "burnSelfAndBurnMinion",
        targetClan: "Tremere",
        maxCapacity: 4,
        scope: "prey",
        directed: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mummy with 3 life. 2 strength, 1 bleed.
    //  Once each combat, Tutu can strike: dodge. During your minion phase,
    //  Tutu can unlock. Tutu can steal an equipment from a vampire in
    //  torpor as a Ⓓ action. If Tutu is burned, shuffle him into his
    //  owner's library."
    krcgId: 102048,
    name: "Tutu the Doubly Evil One",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 4,
    unique: true,
    requiresClan: ["Ministry"],
    ally: { life: 3, strength: 2, bleed: 1, shuffleIntoLibraryOnBurn: true },
    permanent: {
      where: "bearer",
      statics: { unlockAtMinionPhase: true },
      tags: ["mummy"],
      grantsStrikePerCombat: { kind: "dodge" },
      grantedAction: { do: "stealEquipment", fromTorporOnly: true, directed: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Reactions that read the ACTING minion
  //     (docs/acting-minion-reactions-design.md) ---
  {
    // "Requires an Independent or Anarch vampire. Only usable if a
    //  Camarilla or Sabbat vampire is bleeding you.
    //  Reduce the bleed amount by 1."
    krcgId: 100132,
    name: "Banner of Neutrality",
    cardType: "reaction",
    bloodCost: 0,
    requiresSect: ["independent", "anarch"],
    requiresActing: { vampire: true, sects: ["camarilla", "sabbat"] },
    usable: ["bleedTargetsYou"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "modifyBleed", amount: -1, limited: false }],
      },
    ],
  },
  {
    // "Reduce a bleed against you by 1 for each point of stealth the
    //  acting minion has when this card is played."
    krcgId: 101038,
    name: "Keep it Simple",
    cardType: "reaction",
    bloodCost: 1,
    usable: ["bleedTargetsYou"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "modifyBleed", amount: 0, limited: false, perActingStealth: true }],
      },
    ],
  },
  {
    // "Not usable if the acting minion is an Assamite or wraith or has
    //  flight [FLIGHT]. Reduce a bleed against you by 1. If the acting
    //  minion is an ally or vampire with capacity 5 or less, reduce the
    //  bleed amount by 3 instead."
    //
    //  "Assamite" is the printed name of the clan the registry calls
    //  BANU HAQIM — the rename this project has already been bitten by
    //  once, in a filter that silently matched nothing.
    krcgId: 101274,
    name: "Nest of Eagles",
    requiresClan: ["Banu Haqim"],
    cardType: "reaction",
    bloodCost: 0,
    requiresActing: {
      notClans: ["Banu Haqim"],
      notUndeadAlly: true,
      notTags: ["flight"],
    },
    usable: ["bleedTargetsYou"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "modifyBleed",
            amount: -1,
            limited: false,
            // "…reduce by 3 INSTEAD" — so the extra is the difference,
            // not the whole of it.
            bonus: { extra: -2, when: { kind: "actingSmall", capacity: 5 } },
          },
        ],
      },
    ],
  },
  {
    // "Only usable if a Camarilla vampire is acting. +2 intercept."
    //  Costs 1 blood (KRCG), which the card face carries rather than the
    //  text.
    krcgId: 102105,
    name: "Venetian Conference",
    requiresClan: ["Giovanni"],
    cardType: "reaction",
    bloodCost: 1,
    requiresActing: { vampire: true, sects: ["camarilla"] },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "modifyIntercept", amount: 2 }],
      },
    ],
  },
  // --- One-shot weapons: "Burn after use" (docs/one-shot-weapons-design.md) ---
  {
    // "Weapon. 3R damage as a strike. If Grenade is used at close range,
    //  the minion with this weapon takes 1 damage. Burn after use."
    krcgId: 100857,
    name: "Grenade",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    weapon: {
      damage: 3,
      ranged: true,
      aggravated: false,
      burnAfterUse: true,
      selfDamageAtCloseRange: { amount: 1 },
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon. 2R aggravated damage each strike. If White Phosphorus
    //  Grenade is used at close range, the minion with this equipment
    //  takes 1 aggravated damage. Burn after use."
    krcgId: 102179,
    name: "White Phosphorus Grenade",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    weapon: {
      damage: 2,
      ranged: true,
      aggravated: true,
      burnAfterUse: true,
      selfDamageAtCloseRange: { amount: 1, aggravated: true },
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Weapon. End combat as a strike, only usable at long range. Burn
    //  after use."
    krcgId: 101814,
    name: "Smoke Grenade",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    weapon: {
      damage: 0,
      ranged: true,
      aggravated: false,
      combatEndsStrike: true,
      onlyAtLongRange: true,
      burnAfterUse: true,
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique weapon. Strike: 2R aggravated damage. Not usable against a
    //  vampire with Celerity [cel], an ally, or a retainer. Burn after
    //  use."
    krcgId: 102162,
    name: "Waxen Poetica",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    weapon: {
      damage: 2,
      ranged: true,
      aggravated: true,
      burnAfterUse: true,
      notUsableAgainst: { disciplines: ["cel"], allies: true },
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Strike-effects gate (docs/strike-effects-design.md) ---
  {
    krcgId: 100230,
    name: "Body Flare",
    cardType: "combat",
    bloodCost: 2,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "strikeDamage", amount: 2, ranged: false, aggravated: true }] },
      { level: "superior", discipline: "pro", effects: [{ kind: "strikeDamage", amount: 2, ranged: true, aggravated: true }] },
    ],
  },
  {
    krcgId: 102139,
    name: "Walk of Flame",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [{ kind: "strikeDamage", amount: 1, ranged: true, aggravated: true }],
      },
      {
        level: "superior",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [{ kind: "strikeDamage", amount: 2, ranged: true, aggravated: true }],
      },
    ],
  },
  {
    // "Unique location. During an undirected action, you can lock this
    // location to give a minion you control +1 intercept. A minion you
    // control can lock this location to attempt to move 1 counter from an
    // investment card to your pool as a +1 stealth Ⓓ action."
    krcgId: 102142,
    name: "Wall Street Night, Financial Newspaper",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "intercept", amount: 1, ownOnly: true, undirectedOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Only usable before range is determined. This minion equips with a
    // non-unique weapon card from your hand (requirements and cost apply
    // as normal). The weapon cannot cost 3 or more pool or inflict (with
    // a regular strike) aggravated damage or 4 or more damage."
    // (docs/armed-mid-combat-design.md §4)
    krcgId: 100392,
    name: "Concealed Weapon",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "playFromHand",
            types: ["equipment"],
            // A weapon, which is a printed sub-type the permanent already
            // carries — "equipment" alone would concede a Leather Jacket.
            tags: ["weapon"],
            nonUniqueOnly: true,
            // "cannot cost 3 OR MORE pool" / "4 OR MORE damage": both
            // limits are the printed number minus one, and writing 3 for
            // either would be the same quiet off-by-one The Erciyes
            // Fragments' "capacity above 4" was.
            maxPoolCost: 2,
            maxDamage: 3,
            noAggravated: true,
          },
        ],
      },
    ],
  },
  {
    // "Ranged strike: put this card on this minion; it becomes a weapon
    // equipment that can strike: 2R aggravated damage, not usable the
    // round it is put in play. Burn after use or at the end of combat."
    // (docs/armed-mid-combat-design.md §2)
    krcgId: 101235,
    name: "Molotov Cocktail",
    cardType: "combat",
    bloodCost: 0,
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "Molotov Cocktail"] },
    weapon: {
      damage: 2,
      ranged: true,
      aggravated: true,
      burnAfterUse: true,
      burnAtEndOfCombat: true,
      notUsableAttachRound: true,
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "strikeAttachSelfWeapon", ranged: true }],
      },
    ],
  },
  {
    // "Before range is determined, put this card on this minion. This
    // card represents an equipment card and doesn't count as a combat
    // card while in play. This equipment is a weapon, gun. Ammo cards
    // cannot be used with this gun. It does 1R damage each strike, with
    // an optional maneuver each combat. Bearer takes 1 damage during
    // strike resolution when striking with this gun, but only once each
    // combat. This card is kept as normal equipment and is not discarded
    // after combat." (docs/armed-mid-combat-design.md §3)
    krcgId: 102208,
    name: "Zip Gun",
    cardType: "combat",
    bloodCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      // "noAmmo" is read by `ammoTargetGun`, beside "gun" and for the
      // same reason: the ammo window has an entry in play and nothing
      // else to ask.
      tags: ["weapon", "gun", "noAmmo", "Zip Gun"],
    },
    weapon: {
      damage: 1,
      ranged: true,
      aggravated: false,
      maneuverPerCombat: true,
      selfDamageOnStrike: { amount: 1, oncePerCombat: true },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // "…is kept as normal equipment and is not discarded after
        // combat" needs nothing: an attached entry is how every card that
        // becomes equipment already persists. What WOULD have needed
        // building is the opposite (Molotov's end-of-combat burn).
        effects: [{ kind: "attachSelfWeapon", counters: 0 }],
      },
    ],
  },
  {
    // "Only usable before range is determined during the first round. Put
    // this card with 5 counters on it on this minion; it becomes a melee
    // weapon equipment that can strike: strength+1 damage. For each damage
    // inflicted by this strike (even if prevented), burn 1 counter from
    // this card. Burn this card if it has no counters. A minion can have
    // only one Weighted Walking Stick." (docs/counter-sinks-design.md)
    krcgId: 102169,
    name: "Weighted Walking Stick",
    cardType: "combat",
    bloodCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["weapon", "melee", "Weighted Walking Stick"],
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["onlyFirstRound"],
        effects: [{ kind: "attachSelfWeapon", counters: 5 }],
      },
    ],
  },
  {
    // "[obl] Strike: put this card on the opposing minion with 2 counters.
    // The attached minion burns 1 counter from this card instead of
    // unlocking as normal. If this card has no counters, burn it.
    // [OBL] Strike: send the opposing vampire to torpor or burn the
    // opposing ally." (docs/counter-sinks-design.md)
    krcgId: 102283,
    name: "Touch of Oblivion",
    cardType: "combat",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        effects: [
          {
            kind: "strikeAttachToVictim",
            counters: 2,
            counterSink: { instead: "unlock", burnWhenEmpty: true },
          },
        ],
      },
      { level: "superior", discipline: "obl", effects: [{ kind: "strikeIncapacitate" }] },
    ],
  },
  // ---------------------------------------------------------------------
  // "That block attempt fails" — the acting minion breaking a block that
  // is already underway (docs/fail-block-design.md).
  // ---------------------------------------------------------------------
  {
    // "[obf] +1 stealth. [OBF] Only usable if a minion attempts to block.
    // That attempt fails and the blocking minion cannot attempt to block
    // this action again."
    krcgId: 100617,
    name: "Elder Impersonation",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 1 }] },
      { level: "superior", discipline: "obf", effects: [{ kind: "failBlockAttempt" }] },
    ],
  },
  {
    // "[cel] or [for] +1 stealth. [CEL] or [FOR] Only usable if a minion
    // attempts to block. That attempt fails and the blocking minion
    // cannot attempt to block this action again."
    krcgId: 102337,
    name: "Relentlessness",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["cel", "for"],
        effects: [{ kind: "modifyStealth", amount: 1 }],
      },
      {
        level: "superior",
        discipline: ["cel", "for"],
        effects: [{ kind: "failBlockAttempt" }],
      },
    ],
  },
  {
    // "Only usable if a minion attempts to block. [dom] The blocking
    // minion gets -1 intercept. [DOM] That attempt fails and the blocking
    // minion cannot attempt to block this action again."
    krcgId: 102250,
    name: "Forced Confessional",
    requiresClan: ["Salubri"],
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "modifyBlockerIntercept", amount: -1 }],
      },
      { level: "superior", discipline: "dom", effects: [{ kind: "failBlockAttempt" }] },
    ],
  },
  {
    // "Only usable if a minion attempts to block. [obl] The blocking
    // minion gets -1 intercept. [OBL] Burn 1 blood to have that attempt
    // fail; the blocking minion cannot attempt to block this action
    // again."
    krcgId: 102282,
    name: "Stygian Shroud",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        effects: [{ kind: "modifyBlockerIntercept", amount: -1 }],
      },
      {
        level: "superior",
        discipline: "obl",
        effects: [{ kind: "failBlockAttempt", bloodCost: 1 }],
      },
    ],
  },
  {
    // "[pot] or [pre] Only usable if a minion attempts to block. The
    // blocking minion gets -1 intercept. [POT] or [PRE] Only usable as the
    // action is announced. Choose a vampire. The chosen vampire cannot
    // block this action."
    krcgId: 102316,
    name: "Dominant Personality",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["pot", "pre"],
        effects: [{ kind: "modifyBlockerIntercept", amount: -1 }],
      },
      {
        level: "superior",
        discipline: ["pot", "pre"],
        usable: ["onlyAsAnnounced"],
        effects: [{ kind: "blockRestriction", who: "chosen", chosenScope: "any" }],
      },
    ],
  },
  // ---------------------------------------------------------------------
  // The block tax — who may attempt to block at all, and what the attempt
  // costs them (docs/block-tax-design.md).
  // ---------------------------------------------------------------------
  {
    // "[obl] +1 stealth. [OBL] As above, and minions without Oblivion
    // [obl] must burn 1 blood to attempt to block (allies cannot burn
    // blood)."
    krcgId: 102285,
    name: "Where the Veil Thins",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "obl",
        // The stealth half is "when needed" (p. 26) but the toll is not,
        // so the mode carries the exemption that lets it be played on its
        // own merits.
        usable: ["evenIfNotNeeded"],
        effects: [
          { kind: "modifyStealth", amount: 1 },
          // "(allies cannot burn blood)" is the general rule spelled out:
          // payWith "blood" already keeps allies from paying, and so from
          // attempting at all.
          { kind: "blockCost", amount: 1, payWith: "blood", exemptDiscipline: "obl" },
        ],
      },
    ],
  },
  {
    // "Only usable as the action is announced. [obf] or [pre] Minions must
    // burn 1 blood to attempt to block this action. [OBF] or [PRE] As
    // above, and choose a vampire. The chosen vampire cannot block this
    // action."
    krcgId: 102338,
    name: "Seeds of Terror",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["onlyAsAnnounced"],
    modes: [
      {
        level: "basic",
        discipline: ["obf", "pre"],
        effects: [{ kind: "blockCost", amount: 1, payWith: "blood" }],
      },
      {
        level: "superior",
        discipline: ["obf", "pre"],
        effects: [
          { kind: "blockCost", amount: 1, payWith: "blood" },
          { kind: "blockRestriction", who: "chosen", chosenScope: "any" },
        ],
      },
    ],
  },
  {
    // "[pot] or [pre] Minions must burn 1 blood or life to attempt to
    // block this action. [POT] or [PRE] As above, and minions get -1
    // intercept."
    krcgId: 102346,
    name: "Unthinkable Humiliation",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["pot", "pre"],
        effects: [{ kind: "blockCost", amount: 1, payWith: "bloodOrLife" }],
      },
      {
        level: "superior",
        discipline: ["pot", "pre"],
        effects: [
          { kind: "blockCost", amount: 1, payWith: "bloodOrLife" },
          { kind: "modifyAllIntercept", amount: -1 },
        ],
      },
    ],
  },
  {
    // "Only usable as the action is announced. [dom] Choose a locked
    // vampire. The chosen vampire cannot block this action. [DOM] During
    // this action, minions cannot unlock."
    krcgId: 101805,
    name: "The Sleeping Mind",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["onlyAsAnnounced"],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "blockRestriction", who: "chosen", chosenScope: "locked" }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          { kind: "blockRestriction", who: "chosen", chosenScope: "locked" },
          { kind: "preventUnlockDuringAction" },
        ],
      },
    ],
  },
  {
    // "[for] Vampires cannot block this action. This vampire takes 2
    // unpreventable environmental aggravated damage after action
    // resolution. [FOR] As above, but this vampire takes 1."
    krcgId: 100492,
    name: "Daring the Dawn",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [
          { kind: "blockRestriction", who: "vampires" },
          { kind: "selfDamageAfterAction", amount: 2, aggravated: true },
        ],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [
          { kind: "blockRestriction", who: "vampires" },
          { kind: "selfDamageAfterAction", amount: 1, aggravated: true },
        ],
      },
    ],
  },
  // ---------------------------------------------------------------------
  // Discipline master cards (docs/derived-traits-design.md) — six cards,
  // one shape: "Put this card on a vampire. This vampire gets +1 level of
  // <D> and +1 capacity. Cannot be put on a vampire with superior <D>."
  // Both effects are DERIVED (capacityOf / disciplinesOf), never written
  // onto the minion.
  // ---------------------------------------------------------------------
  ...disciplineCards(),
  // ---------------------------------------------------------------------
  // Actor-side combat riders — "if this action is blocked, the ACTING
  // minion gets X in the resulting combat" (docs/actor-riders-design.md),
  // the mirror of the blockerCombatRider cluster.
  // ---------------------------------------------------------------------
  {
    // "[ani][pro] +1 stealth. If this vampire is blocked, they can prevent
    // 1 damage during the resulting combat. [ANI][PRO] Only usable as a
    // non-bleed action is announced. Vampires cannot block this action."
    krcgId: 100146,
    name: "Beast Meld",
    cardType: "actionModifier",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["ani", "pro"] },
        // The stealth half is "when needed" (p. 26) but the prevention
        // rider is worth buying on its own, so the mode opts out.
        usable: ["evenIfNotNeeded"],
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "actorCombatRider", prevent: 1 },
        ],
      },
      {
        level: "superior",
        discipline: { all: ["ani", "pro"] },
        usable: ["notDuringBleed", "onlyAsAnnounced"],
        effects: [{ kind: "blockRestriction", who: "vampires" }],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a baron. Only one Open War can be
    //  played in a game.
    //  Put this card in play. Anarchs can enter combat with a minion as a
    //  Ⓓ action. Anarchs can burn a location as a Ⓓ action that costs 2
    //  pool. Methuselahs can use a master phase action to move 1 counter
    //  from their pool to this card. If this card has 4 counters, burn it
    //  and gain 4 pool."
    //
    // Four clauses, three of them offered to EVERY Methuselah. The rush
    // grant and the "put in play" are spec; the location-burn action, the
    // Methuselah-level master-phase action and the payout are in the
    // bespoke handler. OWNER RULING (2026-08-30): the 4 pool goes to the
    // card's CONTROLLER, not to whoever places the fourth counter.
    // docs/permanent-target-actions-design.md
    krcgId: 101324,
    name: "Open War",
    cardType: "action",
    bloodCost: 0,
    requiresTitle: ["baron"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Open War"],
      rushGrant: {
        who: { scope: "any", sect: "anarch" },
        // "…with a minion": no `kind` filter means any minion.
        target: { scope: "any" },
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess" },
        ],
      },
    ],
  },
  {
    // "[obf] Ⓓ Burn an equipment.
    //  [OBF] Ⓓ Burn a location."
    // docs/permanent-target-actions-design.md
    krcgId: 100391,
    name: "Conceal",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        effects: [{ kind: "actionOnPermanent", what: "equipment", outcome: "burn" }],
      },
      {
        level: "superior",
        discipline: "obf",
        effects: [{ kind: "actionOnPermanent", what: "location", outcome: "burn" }],
      },
    ],
  },
  {
    // "Ⓓ Burn a location and burn 2 pool from its controller."
    //
    // The controller is read BEFORE the burn — once the card is gone
    // there is nobody to charge.
    krcgId: 101632,
    name: "Rewilding",
    requiresClan: ["Gangrel"],
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionOnPermanent", what: "location", outcome: "burn", poolFromController: 2 },
        ],
      },
    ],
  },
  {
    // "[dom] +1 stealth action. Ⓓ Bleed with +1 bleed.
    //  [DOM] Ⓓ Steal a location."
    krcgId: 100573,
    name: "Dominate Kine",
    cardType: "action",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionBleed", bonus: 1 },
        ],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [{ kind: "actionOnPermanent", what: "location", outcome: "steal" }],
      },
    ],
  },
  {
    // "[pot][pre] Ⓓ Bleed with +1 bleed. If this action is blocked, before
    //  range is determined during the first round of the resulting combat,
    //  this vampire can gain +1 strength that combat.
    //  [POT][PRE] As above, but at +2 bleed and +2 strength."
    //
    // Pure data — `actorCombatRider.strength` is combat-scoped, which is
    // what "that combat" means. RECORDED READING: the card says "can
    // gain" and the rider applies it unconditionally; a costless, purely
    // beneficial bonus is auto-taken. docs/bleed-riders-sweep.md §2
    krcgId: 101772,
    name: "Show of Force",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["pot", "pre"] },
        effects: [
          { kind: "actionBleed", bonus: 1 },
          { kind: "actorCombatRider", strength: 1 },
        ],
      },
      {
        level: "superior",
        discipline: { all: ["pot", "pre"] },
        effects: [
          { kind: "actionBleed", bonus: 2 },
          { kind: "actorCombatRider", strength: 2 },
        ],
      },
    ],
  },
  {
    // "[pre] Ⓓ Bleed with +1 bleed. Titled vampires cannot block this
    //  action.
    //  [PRE] As above, and the target Methuselah locks a ready unlocked
    //  minion they control."
    //
    // The lock is the TARGET's choice, not the actor's — a ChoiceFrame
    // raised to that seat. docs/bleed-riders-sweep.md §3
    krcgId: 101495,
    name: "Propaganda",
    cardType: "action",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [
          { kind: "actionBleed", bonus: 1 },
          { kind: "blockRestriction", who: "titled" },
        ],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionBleed", bonus: 1 },
          { kind: "blockRestriction", who: "titled" },
          { kind: "targetLocksOwnMinion" },
        ],
      },
    ],
  },
  {
    // "Requires an Anarch.
    //  [cel] Ⓓ Steal 1 pool from another Methuselah.
    //  [pot] Ⓓ Enter combat with a minion.
    //  [pre] Ⓓ Bleed with +1 bleed."
    //
    // Three inferior modes told apart by discipline, like Invigorate.
    krcgId: 102229,
    name: "Line Brawl",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        variant: "steal",
        effects: [{ kind: "actionStealPool", amount: 1 }],
      },
      {
        level: "basic",
        discipline: "pot",
        variant: "combat",
        effects: [{ kind: "actionEnterCombat", targets: "minion" }],
      },
      {
        level: "basic",
        discipline: "pre",
        variant: "bleed",
        effects: [{ kind: "actionBleed", bonus: 1 }],
      },
    ],
  },
  {
    // "[pre] Ⓓ Bleed with +1 bleed.
    //  [PRE] +1 stealth action. Ⓓ Steal an ally controlled by another
    //  Methuselah."
    //
    // The steal is a control change (docs/control-change-design.md); the
    // ally is chosen at announcement like any action target (p. 25).
    krcgId: 100652,
    name: "Entrancement",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "actionBleed", bonus: 1 }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "stealMinionOnSuccess", kindFilter: "ally" },
        ],
      },
    ],
  },
  {
    // "[obf] or [pre] Ⓓ Bleed with +1 bleed.
    //  [OBF] or [PRE] As above, and if the bleed is successful (for 1 or
    //  more), this vampire can burn 1 blood to draw 1 card from your
    //  crypt."
    //
    // A crypt card drawn goes to the uncontrolled region (p. 3). "Can
    // burn" is optional, so it is asked rather than taken.
    krcgId: 102320,
    name: "Enthrall",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["obf", "pre"],
        effects: [{ kind: "actionBleed", bonus: 1 }],
      },
      {
        level: "superior",
        discipline: ["obf", "pre"],
        effects: [
          { kind: "actionBleed", bonus: 1 },
          { kind: "cryptDrawOnBleedSuccess", bloodCost: 1 },
        ],
      },
    ],
  },
  {
    // "Unique archetype.
    //  Put this card on a Salubri you control. Rescuing a non-Tremere
    //  vampire from torpor costs this Salubri -2 blood, and if the action
    //  is successful, the rescued vampire gains 1 blood. This Salubri can
    //  add 1 blood or life to another ready minion, not to exceed
    //  starting life, as a +1 stealth action. A vampire can have only one
    //  archetype."
    //
    // The rescue discount is a static read at BOTH the option site and
    // the payment site (an actor who could not otherwise afford a split
    // must still be offered it); the granted heal is in the bespoke
    // handler. docs/minion-target-actions-design.md
    krcgId: 102259,
    name: "Saulot's Healing Touch",
    cardType: "master",
    bloodCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { rescueDiscount: { amount: 2, notClan: "Tremere", bonusBlood: 1 } },
      tags: ["Saulot's Healing Touch"],
      attach: { scope: "own", kind: "vampire", clan: "Salubri" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "[for] [ACTION] +1 stealth action. Add 3 blood or life to a minion,
    //  not to exceed their starting life.
    //  [for] [COMBAT] Prevent all damage from the opposing minion's strike.
    //  [FOR] [COMBAT] Only usable by a ready vampire not involved in the
    //  combat involving another minion you control. Prevent all damage to
    //  that minion from the opposing minion's strike."
    //
    // Action/Combat: the modes split by window, exactly as
    // `modifierOrCombat` already did. "Not to exceed their starting life"
    // is `capacityOf` for BOTH kinds of minion — an ally's capacity field
    // already stores its printed starting life.
    // docs/outside-combat-design.md
    krcgId: 102262,
    name: "Touch of Valeren",
    requiresClan: ["Salubri"],
    cardType: "actionOrCombat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        variant: "action",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionAddBloodToVampire", amount: 3, allies: true, self: true, capped: true },
        ],
      },
      {
        level: "basic",
        discipline: "for",
        variant: "combat",
        effects: [{ kind: "preventAll" }],
      },
      {
        level: "superior",
        discipline: "for",
        variant: "combat",
        usable: ["byOutsideVampire"],
        // "…to THAT minion": the one this vampire's controller owns.
        effects: [{ kind: "preventForOther", amount: 0, all: true, ownOnly: true }],
      },
    ],
  },
  {
    // "Unique archetype. Title.
    //  Put this card on an Independent Salubri you control to represent a
    //  unique Independent title worth 2 votes. This Salubri can lock
    //  during any referendum to force a vampire to abstain. Once each
    //  turn, this Salubri can lock before range is determined to end a
    //  combat involving another minion you control. A vampire can have
    //  only one archetype."
    //
    // The votes come from `statics.votes`, not from a VampireTitle: the
    // eleven printed titles are a fixed map and "a unique Independent
    // title" is none of them. The two lock abilities are in the bespoke
    // handler. docs/outside-combat-design.md §4
    krcgId: 102258,
    name: "Saulot's Guiding Wisdom",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { votes: 2 },
      tags: ["Saulot's Guiding Wisdom"],
      attach: { scope: "own", kind: "vampire", clan: "Salubri", sect: "independent" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Only usable by an unlocked vampire not involved in the combat.
    //  [aus][for] Prevent 1 damage to a minion or retainer in combat.
    //  [AUS][FOR] Burn X blood to prevent X+1 damage to a minion or
    //  retainer in combat."
    //
    // The purest case of the gate, and the one that pins the p. 28
    // reading: minions controlled by ANY Methuselah may play a card that
    // says "not involved in the current combat", so a third seat can save
    // either combatant. docs/outside-combat-design.md
    krcgId: 101175,
    name: "Martyr's Resilience",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["aus", "for"] },
        usable: ["byOutsideUnlockedVampire"],
        effects: [{ kind: "preventForOther", amount: 1 }],
      },
      {
        level: "superior",
        discipline: { all: ["aus", "for"] },
        usable: ["byOutsideUnlockedVampire"],
        // X chosen at play time; X=0 still prevents 1.
        effects: [
          { kind: "preventForOther", amount: 1, perBlood: { max: 3, plus: 1 } },
        ],
      },
    ],
  },
  {
    // "Unique location. If a ready Assamite you control is the target of a
    //  directed action or is chosen by the acting Methuselah in the terms
    //  of a referendum, you can lock this location to unlock the acting
    //  minion and have the action or referendum fail. Only usable as the
    //  directed action is announced or during the polling step of the
    //  referendum before votes and ballots are cast."
    //
    // "Assamite" is the LEGACY clan name — the engine and the importer use
    // the registry's "Banu Haqim". The behaviour is in the bespoke
    // handler; this spec supplies the cost and the location tag.
    krcgId: 102201,
    name: "Yoruba Shrine",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires a primogen or prince.
    //  Choose up to two minions. Successful referendum means the chosen
    //  minions cannot play reaction cards, block or cast votes or ballots
    //  this turn."
    //
    // The terms are chosen only on success (p. 25), which the existing
    // term machinery already handles. docs/abstain-gate-design.md §5
    krcgId: 102276,
    name: "Expulsion",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    requiresControlledTitle: ["primogen", "prince"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refExpelMinions", upTo: 2 }],
      },
    ],
  },
  {
    // "Only usable during the polling step of a political action.
    //  [cel][pre] Choose a vampire who has cast votes or ballots in this
    //  referendum. The chosen vampire is locked and abstains (this cancels
    //  the chosen vampire's votes and ballots).
    //  [CEL][PRE] As above, and the chosen vampire burns 1 blood."
    //
    // The card that names the gate: the first effect to UN-cast a vote.
    // docs/abstain-gate-design.md
    krcgId: 101686,
    name: "Scalpel Tongue",
    cardType: "modifierOrReaction",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["cel", "pre"] },
        effects: [{ kind: "forceAbstain", onlyIfVoted: true, lockTarget: true }],
      },
      {
        level: "superior",
        discipline: { all: ["cel", "pre"] },
        effects: [
          { kind: "forceAbstain", onlyIfVoted: true, lockTarget: true, burnTargetBlood: 1 },
        ],
      },
    ],
  },
  {
    // "Only usable during the polling step of a political action.
    //  [aus] Cancel the referendum. If you played a political action card
    //  to call this referendum, return it to its owner's hand (discard
    //  down afterward).
    //  [AUS] Force a vampire to abstain (this can cancel their votes and
    //  ballots)."
    //
    // Played by the CALLING vampire (p. 28: a modifier during polling is
    // the acting minion's), which reads oddly until you notice the
    // inferior is a rescue — pull your own doomed referendum and get the
    // card back. docs/abstain-gate-design.md §3.
    krcgId: 101951,
    name: "Telepathic Vote Counting",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [{ kind: "cancelReferendum" }],
      },
      {
        level: "superior",
        discipline: "aus",
        // No lock, and no "who has cast" restriction — unlike Scalpel
        // Tongue, this one can silence a vampire pre-emptively.
        effects: [{ kind: "forceAbstain" }],
      },
    ],
  },
  {
    // "Only usable during the polling step of a political action.
    //  Methuselahs casting (including controlling a minion casting) votes
    //  or ballots against the referendum burn 1 pool once results are
    //  tallied."
    //
    // The first effect that outlives the tally. No discipline, no mode
    // split. docs/abstain-gate-design.md §4.
    krcgId: 101692,
    name: "Scorn of Adonis",
    requiresClan: ["Toreador"],
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "burnPoolVotedAgainst", amount: 1 }],
      },
    ],
  },
  {
    // "Only usable by a ready unlocked vampire other than the acting
    //  minion. Only one Veil the Legions can be played each action.
    //  [obf] The acting minion gets +1 stealth.
    //  [OBF] As above, and this vampire can burn X blood to give the next
    //  X actions minions you control perform this turn +1 stealth. Only
    //  one Veil the Legions can be played at superior each turn."
    //
    // Three limits on one card, all different: per action across every
    // minion (`oncePerAction`), per minion per action (the p. 10 rule the
    // compiler already applies), and per seat per turn for the superior
    // mode alone. docs/other-vampire-modifiers-design.md
    krcgId: 102097,
    name: "Veil the Legions",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["byOtherUnlockedVampire", "oncePerAction", "oncePerTurnAtSuperior"],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        effects: [{ kind: "modifyStealth", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "obf",
        // X is optional ("CAN burn X blood"), so x = 0 is a legal choice
        // and the mode is still worth playing for its +1.
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "bankStealth", max: 3 },
        ],
      },
    ],
  },
  {
    // "Only usable by a ready unlocked vampire other than the acting
    //  minion if a minion attempts to block.
    //  [for] or [pre] That attempt fails and the blocking minion cannot
    //  attempt to block this action again. Lock this vampire and the
    //  blocking minion, and queue a combat between them.
    //  [FOR] or [PRE] As above, but queue no combat."
    //
    // One of YOUR other vampires shoulders the blocker aside. The combat
    // it queues is between two minions neither of which is acting — a
    // first — and it is queued, not entered: the action must finish.
    // docs/other-vampire-modifiers-design.md
    krcgId: 102328,
    name: "Hedonism",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["byOtherUnlockedVampire"],
    modes: [
      {
        level: "basic",
        discipline: ["for", "pre"],
        effects: [{ kind: "interposeOnBlocker", combat: true }],
      },
      {
        level: "superior",
        discipline: ["for", "pre"],
        effects: [{ kind: "interposeOnBlocker", combat: false }],
      },
    ],
  },
  {
    // "[obf] +1 stealth.
    //  [OBF] Only usable by a ready vampire other than the acting minion.
    //  The acting minion gets +1 stealth." (Cloak the Gathering)
    //
    // The card that names this gate: the INFERIOR mode is an ordinary
    // modifier from the acting minion, the SUPERIOR comes from one of your
    // other vampires. Both grant the same +1, because `modifyStealth` is
    // action-scoped — who played it never entered the effect.
    // "Ready", not "ready unlocked": a vampire who already acted may cloak.
    // docs/other-vampire-modifiers-design.md
    krcgId: 100362,
    name: "Cloak the Gathering",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        effects: [{ kind: "modifyStealth", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "obf",
        usable: ["byOtherVampire"],
        effects: [{ kind: "modifyStealth", amount: 1 }],
      },
    ],
  },
  {
    // "[for] If this action is blocked, all damage inflicted on vampires
    // during the resulting combat is aggravated. If a vampire is currently
    // attempting to block, they can cancel their block attempt.
    // [FOR] As above, but without the option to cancel their block attempt."
    //
    // Note which way round the modes run: the INFERIOR mode is weaker
    // because it hands the blocker a way out. Both modes threaten the
    // acting vampire too — "all damage on vampires" is symmetric, and
    // Fortitude is the discipline that can afford it.
    // docs/dawn-operation-design.md
    krcgId: 100501,
    name: "Dawn Operation",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [
          { kind: "actorCombatRider", combatAggravated: true },
          { kind: "offerBlockerCancel" },
        ],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "actorCombatRider", combatAggravated: true }],
      },
    ],
  },
  {
    // "Requires an Anarch. [ani] This Anarch gets +1 strength this action.
    // [dom] This Anarch cannot be blocked by allies this action. [pro]
    // This Anarch's hand strikes are aggravated this action."
    // Three inferior modes, told apart by discipline rather than level.
    krcgId: 102251,
    name: "Invigorate",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    requiresSect: ["anarch"],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        variant: "strength",
        usable: ["evenIfNotNeeded"],
        effects: [{ kind: "actorCombatRider", strength: 1 }],
      },
      {
        level: "basic",
        discipline: "dom",
        variant: "noallies",
        effects: [{ kind: "blockRestriction", who: "allies" }],
      },
      {
        level: "basic",
        discipline: "pro",
        variant: "aggravated",
        usable: ["evenIfNotNeeded"],
        effects: [{ kind: "actorCombatRider", handStrikesAggravated: true }],
      },
    ],
  },
  // ---------------------------------------------------------------------
  // Dual-purpose action modifier / combat cards (one mode of each). The
  // modes split by their effects; see compileModifierOrCombat.
  // ---------------------------------------------------------------------
  {
    // "[dom][pro] [ACTION MODIFIER] +1 stealth. Allies get -1 intercept.
    // [DOM][PRO] [COMBAT] Only usable before range is determined. This
    // round, this vampire gets +1 strength and 1 optional maneuver, and can
    // prevent 1 damage. A vampire can play only one Obedient Flesh each
    // round."
    krcgId: 102255,
    name: "Obedient Flesh",
    cardType: "modifierOrCombat",
    bloodCost: 1,
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["dom", "pro"] },
        usable: ["evenIfNotNeeded"],
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "modifyAllIntercept", amount: -1, appliesTo: "ally" },
        ],
      },
      {
        level: "superior",
        discipline: { all: ["dom", "pro"] },
        // All three are CREDITS granted before range, not actions taken —
        // otherwise one mode would have to span three combat windows.
        effects: [{ kind: "combatCredits", strength: 1, maneuver: 1, prevent: 1 }],
      },
    ],
  },
  {
    // "[obf] [ACTION MODIFIER] +1 stealth. [OBF] [COMBAT] Maneuver."
    krcgId: 101913,
    name: "Swallowed by the Night",
    cardType: "modifierOrCombat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 1 }] },
      { level: "superior", discipline: "obf", effects: [{ kind: "maneuver" }] },
    ],
  },
  {
    // "[pro] [ACTION MODIFIER] +1 stealth. [PRO] [COMBAT] Strike: combat
    // ends."
    krcgId: 101542,
    name: "Rapid Change",
    cardType: "modifierOrCombat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
    ],
  },
  // --- THE BASIC COMBAT CARDS (wave 20, docs/basic-combat-design.md) -------
  //
  // The five disciplineless cards that each ARE one of the three things
  // any minion may do in combat — dodge, maneuver, press — with no
  // Discipline, no cost, and no rider. Three of them carry the one clause
  // that makes them a family: "DO NOT REPLACE UNTIL AFTER COMBAT", which
  // is what a card with no requirement costs instead.
  {
    // "Do not replace until after combat. Strike: dodge."
    krcgId: 100567,
    name: "Dodge",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "afterCombat",
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "strikeDodge" }] }],
  },
  {
    // "Do not replace until after combat. Maneuver."
    krcgId: 100693,
    name: "Fake Out",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "afterCombat",
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "maneuver" }] }],
  },
  {
    // "Do not replace until after combat. Press."
    krcgId: 100244,
    name: "Boxed In",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "afterCombat",
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "press", continueOnly: false }] },
    ],
  },
  {
    // "Press, only usable to continue combat."
    //
    // No deferred replacement — the restriction IS its cost, which is the
    // comparison the family is worth making: an unrestricted press pays
    // by staying out of your hand, a restricted one does not.
    krcgId: 100504,
    name: "Dead-End Alley",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "press", continueOnly: true }] },
    ],
  },
  {
    // "Only usable at the end of a successful action directed at the
    // Methuselah with the edge. You gain the edge."
    // (docs/the-edge-design.md §2)
    krcgId: 100664,
    name: "Esteem",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["afterResolutionByActor", "ifActionSucceeded", "targetHasTheEdge"],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "takeEdge" }] }],
  },
  {
    // "Only usable during a bleed action. Burn the Edge to get +1 bleed
    // that does not count against the limit. You cannot gain the Edge
    // this action. If you would get the Edge, it is burned instead."
    // (docs/the-edge-design.md §3)
    krcgId: 101098,
    name: "Leverage",
    cardType: "actionModifier",
    bloodCost: 0,
    // You cannot burn what you do not hold.
    requiresEdge: "self",
    usable: ["onlyDuringBleed"],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "burnEdgeForBleed", amount: 1 }] },
    ],
  },
  {
    // "Master. Only usable if your prey controls the Edge or the Edge is
    // uncontrolled. Your prey may take the Edge if it is uncontrolled.
    // You gain 2 pool. Only one Instability may be played each turn."
    // (docs/the-edge-design.md §4)
    krcgId: 100993,
    name: "Instability",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    requiresEdge: "preyOrUncontrolled",
    oncePerTurnByName: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // Order matters and matches the print: the prey is asked first,
        // and the 2 pool is unconditional either way.
        effects: [{ kind: "preyMayTakeEdge" }, { kind: "gainPool", amount: 2 }],
      },
    ],
  },
  {
    // "Choose a Methuselah. Successful referendum means the chosen
    // Methuselah gets the Edge." (docs/the-edge-design.md §5)
    krcgId: 101583,
    name: "Regaining the Upper Hand",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refGiveEdge" }] }],
  },
  {
    // "Maneuver, only usable to go to long range. If the opposing
    // minion's strike successfully inflicts any damage on this minion
    // this round, the opposing minion gets an optional press."
    // (docs/cancel-in-combat-design.md §4)
    krcgId: 100125,
    name: "Backstep",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // Both halves in one mode: the rider is the PRICE of the
        // maneuver, not a second thing the player chooses.
        effects: [
          { kind: "maneuver", onlyToLong: true },
          { kind: "pressToStrikerIfDamaged" },
        ],
      },
    ],
  },
  {
    // "Do not replace until after combat. Press, only usable to end
    // combat. Alternatively, burn 1 blood to cancel a grapple card (such
    // as Immortal Grapple or Mighty Grapple) as it is played (no cost is
    // paid for that card)." (docs/cancel-in-combat-design.md §2)
    krcgId: 100554,
    name: "Disengage",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "afterCombat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "press", continueOnly: false, endOnly: true }],
      },
      {
        // "Alternatively" — a second MODE, not a second effect: the two
        // halves are offered in different windows and the player picks
        // one. The compiler keys modes by level, so the alternative rides
        // a variant.
        level: "basic",
        discipline: null,
        variant: "cancel",
        effects: [
          {
            kind: "cancelCombatCard",
            bloodCost: 1,
            keywords: ["grapple"],
            // "(no cost is paid for that card)" — printed, so the refund
            // is this card's clause rather than the general rule.
          },
        ],
      },
    ],
  },
  {
    // "Requires a ready anarch. Do not replace until after combat.
    // Maneuver or press or burn 1 blood to cancel a combat card played by
    // the opposing minion that would restrict this anarch's choice of
    // strikes this round as it is played."
    // (docs/cancel-in-combat-design.md §3)
    krcgId: 100861,
    name: "Groundfighting",
    cardType: "combat",
    bloodCost: 0,
    requiresSect: ["anarch"],
    delayedReplace: "afterCombat",
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "maneuver" }] },
      {
        level: "basic",
        discipline: null,
        variant: "press",
        effects: [{ kind: "press", continueOnly: false }],
      },
      {
        level: "basic",
        discipline: null,
        variant: "cancel",
        effects: [
          {
            kind: "cancelCombatCard",
            bloodCost: 1,
            restrictsStrikeChoice: true,
            // NOT printed here, where Disengage prints it — so the
            // general rule stands and the cancelled card's cost is still
            // paid [RBK cancel-a-card] [ANK 20260216].
            costIsStillPaid: true,
          },
        ],
      },
    ],
  },
  {
    // "Press, only usable to end combat." The mirror of Dead-End Alley,
    // and p. 32 makes it narrower than it looks: the only way a press
    // ENDS combat is by cancelling one that is already standing, so this
    // is offered in exactly the window where the other two are not.
    krcgId: 101323,
    name: "Open Grate",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "press", continueOnly: false, endOnly: true }],
      },
    ],
  },
  {
    // "[cel] or [obf] Strike: dodge. [CEL] or [OBF] +1 stealth."
    krcgId: 102342,
    name: "Swift Cover",
    cardType: "modifierOrCombat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: ["cel", "obf"], effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: ["cel", "obf"],
        effects: [{ kind: "modifyStealth", amount: 1 }],
      },
    ],
  },
  {
    // "[cel] [COMBAT] Press, or maneuver with 1 optional press.
    // [CEL] [ACTION MODIFIER] +1 stealth."
    krcgId: 101610,
    name: "Resist Earth's Grasp",
    cardType: "modifierOrCombat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        variant: "press",
        effects: [{ kind: "press", continueOnly: false }],
      },
      {
        level: "basic",
        discipline: "cel",
        variant: "maneuver",
        effects: [{ kind: "maneuver" }, { kind: "grantPress" }],
      },
      { level: "superior", discipline: "cel", effects: [{ kind: "modifyStealth", amount: 1 }] },
    ],
  },
  {
    // "[pro] [COMBAT] Strike: steal 1 blood or life (becoming blood).
    // [PRO] [ACTION MODIFIER] Only usable as the action is announced.
    // +1 stealth, even if stealth is not yet needed."
    krcgId: 102224,
    name: "Form of the Cobra",
    cardType: "modifierOrCombat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "strikeStealBlood", amount: 1 }] },
      {
        level: "superior",
        discipline: "pro",
        usable: ["evenIfNotNeeded"],
        effects: [{ kind: "modifyStealth", amount: 1 }],
      },
    ],
  },
  {
    krcgId: 101966,
    name: "Theft of Vitae",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "tha", effects: [{ kind: "strikeStealBlood", amount: 1 }] },
      { level: "superior", discipline: "tha", effects: [{ kind: "strikeStealBlood", amount: 2 }] },
    ],
  },
  {
    krcgId: 100029,
    name: "Aid from Bats",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "strikeDamage", amount: 1, ranged: true, aggravated: false, riders: { maneuver: 1 } }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "strikeDamage", amount: 1, ranged: true, aggravated: false, riders: { press: 1 } }],
      },
    ],
  },
  // --- Frenzy gate (docs/frenzy-design.md) ---
  {
    // "Frenzy. Only usable before range is determined. This combat, you
    // get +1 hand size and this vampire's hand strikes inflict +1 (sup:
    // +2) damage." The damage is +strength (the only thing that feeds
    // hand-strike damage); the hand size is a grant on the combat frame,
    // so the player draws 1 now and discards 1 when the combat ends —
    // p. 7, docs/temporary-hand-size-design.md.
    krcgId: 102336,
    name: "Rage of Apedemak",
    cardType: "combat",
    bloodCost: 0,
    frenzy: true,
    combatLimit: "combat", // "only one Rage of Apedemak each combat"
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["ani", "pot"],
        effects: [
          { kind: "addStrength", amount: 1 },
          { kind: "handSizeBonus", amount: 1 },
        ],
      },
      {
        level: "superior",
        discipline: ["ani", "pot"],
        effects: [
          { kind: "addStrength", amount: 2 },
          { kind: "handSizeBonus", amount: 1 },
        ],
      },
    ],
  },
  {
    // "Frenzy. First round only: this combat, the opposing minion cannot
    // maneuver to close, press to continue, or use equipment." The
    // superior (combat cards cost the opposing vampire +1 blood) was
    // deferred in docs/frenzy-design.md and is implemented below — the
    // play-cost gate supplied the opposing-cost modifier.
    krcgId: 101960,
    name: "Terror Frenzy",
    cardType: "combat",
    bloodCost: 1,
    frenzy: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        usable: ["onlyFirstRound"],
        effects: [{ kind: "restrictOpponent", maneuver: true, press: true, equipment: true }],
      },
      {
        // "[ANI] This combat, combat cards cost the opposing vampire +1
        // blood. A vampire can play only one Terror Frenzy at superior
        // each combat." Deferred in docs/frenzy-design.md for want of an
        // opposing-cost modifier; the play-cost gate supplies it.
        level: "superior",
        discipline: "ani",
        usable: ["oncePerCombatAtSuperior"],
        effects: [
          {
            kind: "combatCostModOnOpponent",
            mod: { amount: 1, pays: "blood", cardTypes: ["combat"] },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires an Anarch. Unique. Put this card in play
    // with 1 counter. During your unlock phase, add 1 counter to this card.
    // During each other Methuselah's unlock phase, that Methuselah burns X
    // pool and/or cards at random from their hand, where X is the number of
    // counters on this card. Vampires can burn this card as a Ⓓ action that
    // costs 1 pool." The alternative and the Ⓓ-burn were deviations until
    // 2026-09-02; both are data now (docs/unlock-tolls-design.md).
    krcgId: 100416,
    name: "Constant Revolution",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["anarch"],
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Constant Revolution"],
      unlockCounter: { amount: 1 },
      // "and/or": the mix is chosen a unit at a time, which is exactly
      // what p. 50's Smiling Jack ruling describes for the sibling card.
      unlockToll: { whose: "others", alternative: "randomDiscard" },
      vulnerableTo: { who: { kind: "vampire" }, cost: { pool: 1 } },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", counters: 1, tags: ["Constant Revolution"] },
        ],
      },
    ],
  },
  {
    // "Unique. Put this card in play. During your unlock phase, move 1
    // counter from your pool to this card. During each other Methuselah's
    // unlock phase, for each counter on this card, that Methuselah burns 1
    // pool or burns 1 blood from a vampire they control. Vampires can burn
    // this card as a Ⓓ action." p. 50 rules the accumulator mandatory
    // "even if it ousts you" and the toll mixable a unit at a time.
    krcgId: 101811,
    name: "Smiling Jack, The Anarch",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Smiling Jack, The Anarch"],
      unlockCounter: { amount: 1, fromPool: true },
      unlockToll: { whose: "others", alternative: "blood" },
      vulnerableTo: { who: { kind: "vampire" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. You can lock this location and burn 1 pool during
    // your unlock phase to exchange one card from your hand for one card
    // in your ash heap requiring an Anarch. You can lock this location
    // before range is determined to end a combat involving an Anarch you
    // control and another Anarch." Unblocked by the ash-heap wave; every
    // piece it needs was already built (docs/cheap-tail-design.md §1).
    krcgId: 100809,
    name: "Garibaldi-Meucci Museum",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      ashExchange: { poolCost: 1, requiresSect: ["anarch"] },
      combatEndGrant: { sect: "anarch" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "[ani] Strike: dodge. [ANI] As above, with 1 additional ranged
    // strike: burn weapon." The extra strike is SPECIFIED, not free —
    // see docs/cheap-tail-design.md §4 for why that matters.
    krcgId: 102266,
    name: "Voracious Vermin",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: "ani",
        effects: [
          { kind: "strikeDodge" },
          { kind: "additionalStrike", count: 1, limited: false, burnEquipment: true },
        ],
      },
    ],
  },
  {
    // "Unique. [1 pool] If the bearer is ready during your unlock phase,
    // you can draw up to 3 cards without discarding and then move the same
    // number of cards from your hand to the bottom of your library."
    krcgId: 100903,
    name: "Heart of Nizchetus",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["equipment"],
      unlockDrawBury: { max: 3 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "[obf][pre] Only usable during a bleed action. +1 bleed (limited).
    // [OBF][PRE] Only usable if a minion attempts to block. That attempt
    // fails and the blocking minion cannot attempt to block this action
    // again. The blocking minion's controller can burn 1 pool to cancel
    // this card as it is played." The pay-to-cancel gate was built for
    // Golconda: Inner Peace (docs/cheap-tail-design.md §6).
    krcgId: 102041,
    name: "True Love's Face",
    cardType: "actionModifier",
    bloodCost: 0,
    payToCancel: { pool: 1, who: "blocker" },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["obf", "pre"] },
        usable: ["onlyDuringBleed"],
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
      {
        level: "superior",
        discipline: { all: ["obf", "pre"] },
        effects: [{ kind: "failBlockAttempt" }],
      },
    ],
  },
  {
    // "Only usable if an ally or younger vampire attempts to block.
    //  [aus] That attempt fails and the blocking minion's controller cannot
    //  attempt to block this action again. The blocking minion can burn 1
    //  blood or life to cancel this card as it is played.
    //  [AUS] As above, but canceling this card requires 1 additional blood
    //  or life." True Love's Face's shape, with the bar on the SEAT and the
    //  cancel paid by the blocking minion. docs/first-blood-toreador-design.md §1
    krcgId: 100450,
    name: "Crocodile's Tongue",
    cardType: "actionModifier",
    bloodCost: 0,
    payToCancel: { pool: 0, who: "blocker", blockerBlood: { basic: 1, superior: 2 } },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [{ kind: "failBlockAttempt", blockerAllyOrYounger: true, barBlockersSeat: true }],
      },
      {
        level: "superior",
        discipline: "aus",
        effects: [{ kind: "failBlockAttempt", blockerAllyOrYounger: true, barBlockersSeat: true }],
      },
    ],
  },
  // ---- Wave 120: Keepers of Tradition combat (docs/keepers-of-tradition-design.md §1)
  {
    // "[cel] Press.
    //  [CEL] Only usable if both combatants are still ready and combat is
    //  about to end. Queue a combat with the opposing minion. (Not usable
    //  if there is already a combat queued. This can interrupt the
    //  resolution of an effect that ends a combat.)"
    //
    // The superior is Telepathic Tracking's window with a different
    // answer: the combat ENDS and a new one is queued, rather than a new
    // round starting. What the ending effect would have done after combat
    // is lost [LSJ 19980109]; the new combat is part of the same action
    // [LSJ 20021213].
    krcgId: 101507,
    name: "Psyche!",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "press", continueOnly: false }] },
      {
        level: "superior",
        discipline: "cel",
        usable: ["onlyIfCombatWouldEnd", "onlyIfBothCombatantsReady"],
        effects: [{ kind: "queueRematch" }],
      },
    ],
  },
  {
    // "[for] Prevent 3 damage.
    //  [FOR] As above, and if any of the damage was from the opposing
    //  minion's melee weapon, that weapon is destroyed."  Cost: 1 blood.
    //
    // Fewer than 3 pending is all of it prevented [RTR 20041202]; nothing
    // carries over, because the prevention is not optional
    // [ANK 20200318]; and it is not offered with nothing to prevent
    // [LSJ 20001114] — all three are what `prevent` already does.
    krcgId: 100089,
    name: "Armor of Vitality",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "for", effects: [{ kind: "prevent", base: 3, perBloodX: false }] },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "prevent", base: 3, perBloodX: false, destroyMeleeWeapon: true }],
      },
    ],
  },
  {
    // "Weapon, gun. Strike: 1R damage. Or, if bearer has another Beretta
    //  9mm, strike: 2R damage, with an optional maneuver each combat (a
    //  minion may use only one Beretta 9mm to maneuver each round)."
    //
    // The maneuver cannot be used when the strike cannot [LSJ 20021028] —
    // the weapon gate already sits above both options.
    krcgId: 100152,
    name: "Beretta 9mm",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    weapon: {
      damage: 1,
      ranged: true,
      aggravated: false,
      pairedWithAnother: { damage: 2 },
    },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "gun"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. As this location is played or its controller
    // changes, its controller chooses a ready vampire they control. During
    // this location's controller's unlock phase, the chosen vampire can
    // gain 2 blood. Vampires controlled by another Methuselah can steal
    // this location as a Ⓓ action."
    krcgId: 101536,
    name: "The Rack",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      vulnerableTo: {
        who: { kind: "vampire", othersOnly: true },
        outcome: "steal",
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action. Unique. Put this card in play. You can lock
    // Aranthebes to give a minion controlled by your predator -1 stealth.
    // While Aranthebes is unlocked, vampires with capacity 4 or less get
    // -1 bleed against you. Vampires with capacity 5 or more can shuffle
    // Aranthebes into your library as a Ⓓ action."
    krcgId: 100079,
    name: "Aranthebes, The Immortal",
    cardType: "action",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Aranthebes, The Immortal"],
      aura: {
        scope: "global",
        maxCapacity: 4,
        bleedAgainstController: -1,
        requiresUnlocked: true,
      },
      vulnerableTo: {
        who: { kind: "vampire", minCapacity: 5 },
        outcome: "shuffleIntoLibrary",
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "putInPlayOnSuccess",
            tags: ["Aranthebes, The Immortal"],
          },
        ],
      },
    ],
  },
  {
    // "Choose two ready Toreador you control, put this card in play, and
    // lock one of the two. The locked Toreador does not unlock as normal.
    // The other Toreador's non-bleed actions cannot be blocked. Minions can
    // burn this card as a Ⓓ action; Nosferatu get -1 stealth during that
    // action."
    krcgId: 101989,
    name: "Toreador Grand Ball",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      vulnerableTo: { stealthFor: [{ clan: "Nosferatu", delta: -1 }] },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Put this card on a ready vampire. Minions can enter combat with this
    // vampire as a +1 stealth Ⓓ action. This vampire can burn this card as
    // a +1 stealth Ⓓ action." (docs/granted-rush-design.md)
    krcgId: 100897,
    name: "Haven Uncovered",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Haven Uncovered"],
      // "A ready vampire" — anyone's; it stays controlled by its player
      // (p. 16), so the rush it grants is directed at that player.
      attach: { scope: "any", kind: "vampire" },
      rushGrant: { who: { scope: "any" }, target: { scope: "bearer" }, stealth: 1 },
      vulnerableTo: { who: { bearerOnly: true }, stealth: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: trifle. Play on a vampire who has committed diablerie since
    // your last turn. Any vampire can enter combat with this vampire as a
    // Ⓓ action. Vampires with Auspex [aus] get +1 stealth on that action."
    // "Your last turn does not qualify, your current turn does"
    // [LSJ 20020429]. docs/marked-vampires-design.md
    krcgId: 101647,
    name: "Rogue",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trifle: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Rogue"],
      // "A vampire", not "a ready vampire" (p. 44, "Target").
      attach: { scope: "any", kind: "vampire", diablerizedSinceYourLastTurn: true, inTorporToo: true },
      rushGrant: {
        who: { scope: "any", kind: "vampire" },
        target: { scope: "bearer" },
        stealthByActor: [{ discipline: "aus", delta: 1 }],
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Title. Put this card on a Sabbat vampire you control with capacity 8
    // or more to represent the unique Sabbat title of regent. Sabbat
    // vampires can enter combat with this vampire as a Ⓓ action. If a
    // Sabbat vampire diablerizes this vampire, move this card to the
    // diablerist (before the blood hunt is called)."
    krcgId: 101587,
    name: "Regent",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Regent"],
      attach: { scope: "own", kind: "vampire", sect: "sabbat", minCapacity: 8 },
      grantsTitle: "regent", // 4 votes (p. 28)
      rushGrant: {
        who: { scope: "any", kind: "vampire", sect: "sabbat" },
        target: { scope: "bearer" },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique archetype. Put this card on a Salubri you control. This
    // Salubri gets +1 strength. This Salubri can enter combat with a
    // non-Salubri vampire as a Ⓓ action; if that vampire is Tremere, this
    // is a +1 stealth action. A vampire can have only one archetype."
    krcgId: 102257,
    name: "Saulot's Avenging Fist",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { strength: 1 },
      tags: ["Saulot's Avenging Fist"],
      attach: { scope: "own", kind: "vampire", clan: "Salubri" },
      exclusiveKey: "archetype",
      rushGrant: {
        who: { scope: "bearer" },
        target: { scope: "any", kind: "vampire", notClan: "Salubri" },
        stealthByTarget: [{ clan: "Tremere", delta: 1 }],
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Put this card in play. Each ready minion you control can enter combat
    // with a minion controlled by your prey as a Ⓓ action. You gain 1 pool
    // after a ready minion controlled by your prey is burned or sent to
    // torpor. During your influence phase, burn this card and burn 1 pool
    // for each ready minion controlled by your prey."
    krcgId: 100794,
    name: "Frontal Assault",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Frontal Assault"],
      rushGrant: { who: { scope: "controller" }, target: { scope: "prey" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique contract. Trifle. Choose a ready Assamite you control and put
    // this card on a minion controlled by your prey. The chosen Assamite can
    // enter combat with the attached minion as a +1 stealth Ⓓ action. If the
    // attached minion is about to leave the ready region, you can burn this
    // card to gain 3 pool."
    krcgId: 101487,
    name: "Priority Contract",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    trifle: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Priority Contract", "contract"],
      attach: { scope: "prey" },
      rushGrant: {
        who: { scope: "chosen" },
        target: { scope: "bearer" },
        stealth: 1,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Contract. Choose an Assamite and put this card on a ready minion.
    // The chosen Assamite can enter combat with the attached minion as a
    // +1 stealth Ⓓ action." Unlike Priority Contract, ANY Assamite and
    // ANY ready minion; the Assamite is asked after the minion (the bespoke
    // `contract` handler). docs/marked-vampires-design.md §3
    krcgId: 100420,
    name: "Contract",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Contract", "contract"],
      attach: { scope: "any" },
      rushGrant: {
        who: { scope: "chosen" },
        target: { scope: "bearer" },
        stealth: 1,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Put this card in play. During each Methuselah's master phase, that
    // Methuselah locks one of the oldest Brujah they control (if any).
    // Brujah get +1 strength and 1 optional maneuver each combat.
    // Non-Ventrue minions can burn this card as a Ⓓ action."
    krcgId: 100260,
    name: "Brujah Debate",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      // Unqualified "Brujah" — every Methuselah's, not just the
      // controller's, and it cuts both ways.
      aura: { scope: "global", clan: "Brujah", strength: 1, maneuverPerCombat: 1 },
      vulnerableTo: { who: { notClan: "Ventrue" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card in play. You can lock this card to give a
    // minion you control 1 press, only usable to continue combat. Minions
    // can burn this card as a Ⓓ action."
    krcgId: 101229,
    name: "Mob Connections",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      vulnerableTo: {},
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. During your master phase, you can lock this
    // location to move 1 blood from a vampire with Oblivion [obl] you
    // control to your pool or from your pool to a ready vampire with
    // Oblivion [obl] you control. Independent vampires can burn this
    // location as a Ⓓ action that costs 1 blood."
    krcgId: 102301,
    name: "Powerbase: Munich",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      vulnerableTo: {
        who: { kind: "vampire", sect: "independent" },
        cost: { blood: 1 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. During your discard phase, you can lock this
    // location to get +1 discard phase action. If you use that discard
    // phase action to discard a card requiring an Anarch or making a
    // vampire Anarch, you can unlock a ready Anarch. Anarchs controlled by
    // other Methuselahs can steal this location as a Ⓓ action."
    krcgId: 101435,
    name: "Powerbase: Los Angeles",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      vulnerableTo: {
        who: { kind: "vampire", sect: "anarch", othersOnly: true },
        outcome: "steal",
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique Nod fragment. Put this card in play. You can lock this card
    // to draw 2 cards (discard down afterward). Vampires can steal this
    // card as a Ⓓ action."
    krcgId: 100785,
    name: "Fragment of the Book of Nod",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Nod fragment"],
      vulnerableTo: { who: { kind: "vampire" }, outcome: "steal" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card in play. Gangrel you control get +1 strength.
    // Non-Ravnos minions can burn this card as a Ⓓ action."
    krcgId: 100807,
    name: "Gangrel Revel",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      aura: { scope: "controller", clan: "Gangrel", strength: 1 },
      vulnerableTo: { who: { notClan: "Ravnos" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card in play. Assamites get +1 stealth when
    // bleeding. Minions can burn this card as a Ⓓ action; Tremere get +1
    // stealth during that action." The V5 clan name for Assamite is Banu
    // Haqim, which is what crypt import produces.
    krcgId: 101042,
    name: "The Khabar: Community",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      // Unqualified "Assamites" — every Methuselah's, not just yours.
      aura: { scope: "global", clan: "Banu Haqim", bleedStealth: 1 },
      vulnerableTo: { stealthFor: [{ clan: "Tremere", delta: 1 }] },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card on a ready minion. This minion cannot block.
    // Other minions can burn this card as a Ⓓ action."
    krcgId: 101384,
    name: "Pentex™ Subversion",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { cannotBlock: true },
      tags: ["Pentex™ Subversion"],
      attachAnyMinion: true,
      // "OTHER minions": the subverted minion cannot burn it itself.
      vulnerableTo: { who: { excludeBearer: true } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. During your influence phase, you can add 1 blood to
    // a vampire in your uncontrolled region. Vampires can steal this
    // location as a Ⓓ action."
    krcgId: 101439,
    name: "Powerbase: Montreal",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      vulnerableTo: { who: { kind: "vampire" }, outcome: "steal" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Followers of Set you control can put 1 corruption
    // counter on an ally or younger vampire controlled by your prey as a Ⓓ
    // action. If the action is successful and the number of your corruption
    // counters on the minion equals or exceeds their capacity or cost, you
    // can burn those counters to steal that minion."
    krcgId: 100311,
    name: "Cave of Apples",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    permanent: { where: "seat", statics: {}, tags: ["location"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action. X is the number of copies of this card you
    // control. Put this card in play. During your unlock phase, your prey
    // burns 1 pool. Minions can burn this card as a Ⓓ action." (The X
    // clause is vestigial — no other sentence on the card uses X.)
    krcgId: 102213,
    name: "Creeping Sabotage",
    requiresClan: ["Nosferatu"],
    cardType: "action",
    bloodCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Creeping Sabotage"],
      vulnerableTo: {}, // "Minions can burn this card as a Ⓓ action"
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", tags: ["Creeping Sabotage"] },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. [ani] Put this card in play. During your unlock
    // phase, your prey burns 1 pool. You can burn only 1 pool each turn
    // with Army of Rats cards. Minions can burn this card as a Ⓓ action."
    krcgId: 100093,
    name: "Army of Rats",
    cardType: "action",
    bloodCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Army of Rats"],
      vulnerableTo: {},
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", tags: ["Army of Rats"] },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Unique. Put this card in play with 1 counter."
    // The Hecata counter action, the unlock-phase burn, and the opponents'
    // "Vampires can burn this card as a Ⓓ action" clause are bespoke
    // (docs/granted-actions-design.md §5).
    krcgId: 102291,
    name: "Pit of Contemplation",
    cardType: "action",
    bloodCost: 0,
    unique: true,
    requiresClan: ["Hecata"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Pit of Contemplation", "location"],
      // "Vampires can burn this card as a Ⓓ action."
      vulnerableTo: { who: { kind: "vampire" } },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", counters: 1 },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Unique. Put this card in play with 1 counter.
    // During your unlock phase, add 1 counter to this card. During your
    // prey's unlock phase, for each counter on this card, they burn 1 pool
    // or remove a library card at random in their ash heap from the game.
    // Hecata you control with capacity 4 or more can add 1 counter to this
    // card as a +1 stealth action. Vampires can burn this card as a Ⓓ
    // action." Every clause is data (docs/unlock-tolls-design.md §6).
    krcgId: 102290,
    name: "The Gate of Acheron",
    cardType: "action",
    bloodCost: 0,
    unique: true,
    requiresClan: ["Hecata"],
    permanent: {
      where: "seat",
      statics: {},
      // NOT a location: the card prints "Unique.", not "Unique location.",
      // so a location-burner (Conceal, Rewilding) must not reach it.
      tags: ["The Gate of Acheron"],
      unlockCounter: { amount: 1 },
      unlockToll: { whose: "prey", alternative: "removeAshHeapCard" },
      counterGrant: {
        who: { kind: "vampire", clan: "Hecata", minCapacity: 4 },
        amount: 1,
        stealth: 1,
      },
      vulnerableTo: { who: { kind: "vampire" } },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", counters: 1, tags: ["The Gate of Acheron"] },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a titled Sabbat vampire. Put this card in
    // play with 3 counters." The burn-counter-to-unlock-and-block ability is
    // a bespoke overlay.
    krcgId: 102063,
    name: "Under Siege",
    cardType: "action",
    bloodCost: 0,
    // Printed 1 pool. Missing until 2026-08-31 — and even a correct spec
    // charged nothing, because compileActionCard dropped `poolCost`.
    poolCost: 1,
    unique: true,
    requiresTitle: ["bishop", "archbishop", "priscus", "cardinal", "regent"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", counters: 3 },
        ],
      },
    ],
  },
  // --- Blood-bank actions (docs/blood-bank-actions-design.md). Four
  //     actions whose whole effect is blood arriving from the BANK.
  {
    // "+1 stealth action. Requires a ready archbishop, priscus, cardinal
    // or regent. Each ready Sabbat vampire you control gains 1 blood from
    // the blood bank."
    krcgId: 100200,
    name: "Blood Feast",
    cardType: "action",
    bloodCost: 1,
    requiresTitle: ["archbishop", "priscus", "cardinal", "regent"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "bankBloodSweep", amount: 1, who: { sect: "sabbat", ownOnly: true } },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Each ready unlocked Ravnos gains 1 blood."
    //
    // NO CONTROLLER IS NAMED, so this feeds every Ravnos at the table,
    // not just the player's — the field `ownOnly` exists to be left off
    // here, and leaving it on would have been invisible in a one-seat
    // test.
    krcgId: 101376,
    name: "Patshiv",
    cardType: "action",
    bloodCost: 0,
    requiresClan: ["Ravnos"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "bankBloodSweep", amount: 1, who: { clan: "Ravnos", unlockedOnly: true } },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a Sabbat vampire. Move 2 blood from the
    // blood bank to an unlocked Sabbat vampire, or move 1 blood to each of
    // two unlocked Sabbat vampires."
    //
    // Neither half names a controller either — "an unlocked Sabbat
    // vampire" is any of them.
    krcgId: 100660,
    name: "Esbat",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "bankBloodSplit",
            who: { sect: "sabbat", unlockedOnly: true },
            splits: [
              { amount: 2, targets: 1 },
              { amount: 1, targets: 2 },
            ],
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Add 2 blood to a younger Assamite in your
    // uncontrolled region."
    //
    // THE CARD SAYS ASSAMITE; THE REGISTRY SAYS BANU HAQIM. A filter
    // spelled from the card text would match nothing and the card would
    // be offered to nobody, silently — the clan-vocabulary trap, and the
    // reason `clan-vocabulary.test.ts` exists.
    krcgId: 101045,
    name: "Khabar: Loyalty",
    cardType: "action",
    bloodCost: 0,
    requiresClan: ["Banu Haqim"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "addUncontrolledBlood", amount: 2, youngerOnly: true, clan: "Banu Haqim" },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Add 2 blood to a Gangrel in your uncontrolled
    // region."
    krcgId: 101972,
    name: "Thing",
    requiresClan: ["Gangrel"],
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "addUncontrolledBlood", amount: 2, youngerOnly: false, clan: "Gangrel" },
        ],
      },
    ],
  },
  {
    // "Requires an Anarch. [cel] Additional strike (limited). [for]
    // Prevent 2 damage. [tha] Strike, ranged: steal 1 blood, with 1
    // optional maneuver." Three per-discipline modes.
    krcgId: 100563,
    name: "Diversion",
    cardType: "combat",
    bloodCost: 0,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      { level: "basic", variant: "cel", discipline: "cel", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
      { level: "basic", variant: "for", discipline: "for", effects: [{ kind: "prevent", base: 2, perBloodX: false }] },
      { level: "basic", variant: "tha", discipline: "tha", effects: [{ kind: "strikeStealBlood", amount: 1, riders: { maneuver: 1 } }] },
    ],
  },
  {
    // "[pot] Strike: hand strike at +2 damage. [POT] As above, with 1
    // optional maneuver (modeled as a general maneuver credit; the printed
    // 'only to get to close range' restriction is not enforced)."
    krcgId: 101798,
    name: "Slam",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pot", effects: [{ kind: "strikeHandBonus", bonus: 2 }] },
      { level: "superior", discipline: "pot", effects: [{ kind: "strikeHandBonus", bonus: 2, riders: { maneuver: 1 } }] },
    ],
  },
  // --- After combat ends (docs/after-combat-ends-design.md) ---
  {
    // "[pre] Strike: combat ends. [PRE] As above, and after combat ends,
    // if the range is close, this vampire inflicts 1 unpreventable damage
    // on the opposing minion."
    krcgId: 100307,
    name: "Catatonic Fear",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "strikeCombatEnds", unlockSelf: false },
          { kind: "afterCombatEnds", damage: { amount: 1, closeRangeOnly: true } },
        ],
      },
    ],
  },
  {
    // "[obl] Strike: combat ends. [OBL] Strike: combat ends. After combat
    // ends, put this card on this vampire. This vampire can burn this
    // card to get +1 stealth."
    krcgId: 102279,
    name: "Pass Through Shadow",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
      {
        level: "superior",
        discipline: "obl",
        effects: [
          { kind: "strikeCombatEnds", unlockSelf: false },
          { kind: "afterCombatEnds", attachSelf: true },
        ],
      },
    ],
  },
  {
    // "[pro] Strike: dodge. [PRO] Strike: combat ends. After combat ends,
    // if this vampire was blocked, they can burn 1 blood to continue the
    // action with +1 stealth as if unblocked, even if stealth is not yet
    // needed. A vampire can play only one Form of Mist at superior each
    // action."
    krcgId: 100771,
    name: "Form of Mist",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: "pro",
        usable: ["oncePerActionAtSuperior"],
        effects: [
          { kind: "strikeCombatEnds", unlockSelf: false },
          {
            kind: "afterCombatEnds",
            continueAction: { bloodCost: 1, stealth: 1 },
          },
        ],
      },
    ],
  },
  {
    // "[for] Prevent 1 damage. [FOR] Burn 1 blood to prevent all damage
    // from the opposing minion's strikes this round."
    krcgId: 101649,
    name: "Rolling with the Punches",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [{ kind: "prevent", base: 1, perBloodX: false }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "preventAllThisRound", bloodCost: 1 }],
      },
    ],
  },
  // --- Granted bleeds + target-priced costs
  //     (docs/granted-bleed-and-target-costs-design.md) ---
  {
    // "Unique. The bearer gets -2 stealth during bleed actions. This
    // vampire can bleed as a Ⓓ action that costs 1 blood; this action
    // gets +3 bleed if the target Methuselah controls no ready unlocked
    // minions."
    //
    // The -2 applies to EVERY bleed the bearer makes, the granted one
    // included — the card taxes bleeding and nothing exempts its own.
    krcgId: 100374,
    name: "Codex of the Edenic Groundskeepers",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { conditional: [{ stealth: -2, actionKinds: ["bleed"] }] },
      tags: ["Codex of the Edenic Groundskeepers"],
      bleedGrant: {
        who: { scope: "bearer" },
        cost: { blood: 1 },
        bonusIfTargetHasNoUnlocked: 3,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Trifle. Put this card on a vampire you control who has any amount
    // of blood and move 2 to 5 blood from that vampire to your pool.
    // Cards named /Minion Tap/ cost you +1 pool to play. Villein costs +1
    // pool to play on this vampire."
    //
    // Two cost modifiers with different scopes: one keyed to a card NAME
    // and to this Methuselah alone, one keyed to the TARGET of the play.
    krcgId: 102121,
    name: "Villein",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trifle: true,
    permanent: {
      where: "bearer",
      statics: {
        playCostMod: {
          amount: 1,
          pays: "pool",
          cardName: "Minion Tap",
          controllerOnly: true,
        },
      },
      tags: ["Villein"],
      attach: { scope: "own", kind: "vampire" },
      bloodToPool: { min: 2, max: 5 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Haven. Put this card on a minion you control.
    // This minion cannot be the target of other Methuselahs' actions.
    // Master cards targeting this minion cost 1 additional pool. Burn
    // this card after this minion goes to torpor. A minion can have only
    // one haven." (The torpor burn is the bespoke overlay below.)
    krcgId: 101711,
    name: "Secure Haven",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {
        untargetableByOthers: true,
        playCostMod: {
          amount: 1,
          pays: "pool",
          cardTypes: ["master"],
          onTarget: true,
        },
      },
      tags: ["Secure Haven", "location"],
      attach: { scope: "own" },
      exclusiveKey: "haven",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Conditional statics (docs/conditional-statics-design.md) ---
  {
    // "Unique. Put this card on a ready vampire you control. This vampire
    // gets +1 strength. This vampire gets +1 stealth during diablerie
    // actions. This vampire cannot recruit allies or employ retainers."
    krcgId: 100526,
    name: "Depravity",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {
        strength: 1,
        conditional: [{ stealth: 1, actionKinds: ["diablerize"] }],
        cannotPlayCardTypes: ["ally", "retainer"],
      },
      tags: ["Depravity"],
      attach: { scope: "own", kind: "vampire" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Put this card on a ready vampire you control. This vampire gets +1
    // intercept during bleed actions directed at you. This vampire can
    // prevent 1 damage each combat. If this vampire is in torpor, burn
    // this card." (The prevention and the torpor burn are the bespoke
    // overlay in this file.)
    krcgId: 100866,
    name: "Guardian Angel",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    permanent: {
      where: "bearer",
      statics: {
        conditional: [
          { intercept: 1, actionKinds: ["bleed"], directedAtController: true },
        ],
      },
      tags: ["Guardian Angel"],
      attach: { scope: "own", kind: "vampire" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action. Requires a Sabbat vampire. Put this card on this
    // Sabbat vampire and unlock them. This Sabbat vampire gets +1
    // intercept during actions directed at their controller. A vampire
    // can have only one Abbot."
    krcgId: 100006,
    name: "Abbot",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            unlockActor: true,
            conditional: [{ intercept: 1, directedAtController: true }],
          },
        ],
      },
    ],
  },
  {
    // "Vehicle. The action to equip with this vehicle is with an
    // additional +1 stealth. This minion gets +1 stealth during hunt,
    // recruit and employ actions. If this minion is blocked by a prince
    // or an archbishop (during any action), burn this vehicle. A minion
    // can have only one vehicle."
    //
    // TWO conditional entries, which is why `conditional` is a list:
    // "hunt" is an ActionKind, but "recruit" and "employ" are ally and
    // retainer CARDS played as actions and are `cardEffect` like every
    // other action card (docs/conditional-statics-design.md §2).
    krcgId: 102078,
    name: "Unlicensed Taxicab",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {
        conditional: [
          { stealth: 1, actionKinds: ["hunt"] },
          { stealth: 1, actionCardTypes: ["ally", "retainer"] },
        ],
      },
      tags: ["vehicle"],
      extraEquipStealth: 1,
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Action-time locations (docs/action-time-locations-design.md) ---
  {
    // "Unique location. You can lock this card as a vampire you control
    // announces an undirected action to give that vampire +1 stealth,
    // even if stealth is not yet needed."
    krcgId: 100444,
    name: "Creepshow Casino",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "stealth",
        amount: 1,
        ownOnly: true,
        undirectedOnly: true,
        atAnnouncement: true,
        evenIfNotNeeded: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. You can lock this card to give a minion +1
    // intercept. If that minion does not block the action, burn 1 pool
    // after action resolution." No "you control": any Methuselah's minion.
    krcgId: 102189,
    name: "WMRH Talk Radio",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "intercept",
        amount: 1,
        anyController: true,
        notBlockPoolPenalty: 1,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. You can lock this card during an action to choose
    // a vampire; the chosen vampire can burn 1 blood to get +1 intercept
    // during that action."
    krcgId: 101662,
    name: "The Rumor Mill, Tabloid Newspaper",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "intercept",
        amount: 1,
        anyVampire: true,
        recipientCost: { blood: 1 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. An Anarch can burn 1 blood once as they announce
    // a bleed action to get +1 bleed during that action." Never locks —
    // a standing permission, limited once per action instead.
    krcgId: 100366,
    name: "Club Illusion",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "bleed",
        amount: 1,
        sect: "anarch",
        ownOnly: true,
        atAnnouncement: true,
        noLock: true,
        oncePerAction: true,
        recipientCost: { blood: 1 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. You can lock this card as a Nosferatu announces an
    // undirected action; after action resolution, if that action was
    // successful, unlock the acting Nosferatu." (The second clause — burn
    // this card even if locked to bring a Nosferatu out of torpor — is
    // handled by the bespoke overlay in this file.)
    krcgId: 102149,
    name: "Warsaw Station",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "unlockOnSuccess",
        amount: 0,
        clan: "Nosferatu",
        ownOnly: true,
        undirectedOnly: true,
        atAnnouncement: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Play-cost modifiers (docs/play-cost-design.md) ---
  {
    // "Unique. Put this card on a ready vampire. Recruit ally actions cost
    // this vampire -1 blood or pool."
    krcgId: 100332,
    name: "Charisma",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {
        playCostMod: {
          amount: -1,
          pays: "bloodOrPool",
          cardTypes: ["ally"],
          minions: "bearer",
        },
      },
      tags: ["Charisma"],
      attach: { scope: "own", kind: "vampire" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires an Anarch. Put this card on an Anarch. Allies cannot block
    // this Anarch. Cards requiring Dominate [dom] or Presence [pre] cost
    // other minions +1 blood while this Anarch is acting, attempting to
    // block or in combat."
    //
    // `requiresDiscipline` is the query built for
    // docs/discipline-filtered-design.md, reused verbatim — this card is
    // data because of that wave.
    krcgId: 101100,
    name: "Libertas",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    requiresControlledSect: ["anarch"],
    permanent: {
      where: "bearer",
      statics: {
        alliesCannotBlock: true,
        playCostMod: {
          amount: 1,
          pays: "blood",
          requiresDiscipline: ["dom", "pre"],
          minions: "others",
          whileBearerEngaged: true,
        },
      },
      tags: ["Libertas"],
      attach: { scope: "own", kind: "vampire", sect: "anarch" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Only usable as the action is announced.
    //  [obl] Reaction cards cost +1 blood or life.
    //  [OBL] As above, and those cards are not replaced until the end of
    //  the action."
    krcgId: 102288,
    name: "Consign to Oblivion",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["onlyAsAnnounced"],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        effects: [
          {
            kind: "playCostMod",
            mod: { amount: 1, pays: "bloodOrLife", cardTypes: ["reaction"] },
          },
        ],
      },
      {
        level: "superior",
        discipline: "obl",
        effects: [
          {
            kind: "playCostMod",
            mod: { amount: 1, pays: "bloodOrLife", cardTypes: ["reaction"] },
          },
          { kind: "delayReplaceFor", cardTypes: ["reaction"] },
        ],
      },
    ],
  },
  {
    // "Only usable as the action is announced.
    //  [dom] Choose a minion. The chosen minion cannot play reaction cards
    //  this action.
    //  [DOM] As above, and the next reaction card played this action costs
    //  +1 blood or life."
    krcgId: 102263,
    name: "Unleashing the Bestial Soul",
    requiresClan: ["Salubri"],
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["onlyAsAnnounced"],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "noReactionsFromChosen" }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          { kind: "noReactionsFromChosen" },
          // "The NEXT reaction card" — one charge, spent at payment.
          {
            kind: "playCostMod",
            mod: {
              amount: 1,
              pays: "bloodOrLife",
              cardTypes: ["reaction"],
              once: true,
            },
          },
        ],
      },
    ],
  },
  {
    // "[ani] or [cel] +1 intercept.
    //  [ANI] or [CEL] As above, and strike cards cost the acting minion +1
    //  blood or life during the resulting combat if this vampire blocks."
    krcgId: 102319,
    name: "Ensnare a Beast",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["ani", "cel"],
        effects: [{ kind: "modifyIntercept", amount: 1 }],
      },
      {
        level: "superior",
        discipline: ["ani", "cel"],
        effects: [
          { kind: "modifyIntercept", amount: 1 },
          {
            kind: "blockerCombatCostMod",
            mod: { amount: 1, pays: "bloodOrLife", cardTypes: ["strike"] },
          },
        ],
      },
    ],
  },
  // --- Discipline-filtered damage (docs/discipline-filtered-design.md) ---
  // The shared Thaumaturgy shape: a strike whose damage Fortitude cannot
  // prevent, plus "the opposing vampire's strikes with weapons inflict no
  // damage this round". The strike primitive comes FIRST in each mode, so
  // `combatWindowFor` reads the strike window and the nullify clause rides
  // along as part of the same play.
  {
    // "Only usable at close range. [tha] Strike: hand strike at +1 damage.
    // Damage from this strike cannot be prevented by cards requiring
    // Fortitude [for]. The opposing vampire's strikes with weapons inflict
    // no damage this round. [THA] As above, but at +2 damage."
    krcgId: 100201,
    name: "Blood Fury",
    cardType: "combat",
    bloodCost: 1,
    usable: ["onlyAtCloseRange"],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [
          { kind: "strikeHandBonus", bonus: 1, riders: { noPreventBy: ["for"] } },
          { kind: "nullifyOpposingWeaponDamage" },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        effects: [
          { kind: "strikeHandBonus", bonus: 2, riders: { noPreventBy: ["for"] } },
          { kind: "nullifyOpposingWeaponDamage" },
        ],
      },
    ],
  },
  {
    // "Only usable at close range. [tha] Strike: hand strike. Damage from
    // this strike cannot be prevented by cards requiring Fortitude [for].
    // The opposing vampire's strikes with weapons inflict no damage this
    // round. [THA] As above, and this hand strike is at +1 damage."
    krcgId: 100208,
    name: "Blood Rage",
    cardType: "combat",
    bloodCost: 0,
    usable: ["onlyAtCloseRange"],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [
          { kind: "strikeHandBonus", bonus: 0, riders: { noPreventBy: ["for"] } },
          { kind: "nullifyOpposingWeaponDamage" },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        effects: [
          { kind: "strikeHandBonus", bonus: 1, riders: { noPreventBy: ["for"] } },
          { kind: "nullifyOpposingWeaponDamage" },
        ],
      },
    ],
  },
  {
    // "[tha] Strike: 1R damage. This damage cannot be prevented by cards
    // requiring Fortitude [for]. The opposing vampire's strikes with
    // weapons inflict no damage this round. [THA] As above, but for 2R
    // damage." (Ranged, so no close-range clause — unlike Blood Fury.)
    krcgId: 101829,
    name: "Soul Burn",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [
          {
            kind: "strikeDamage",
            amount: 1,
            ranged: true,
            aggravated: false,
            riders: { noPreventBy: ["for"] },
          },
          { kind: "nullifyOpposingWeaponDamage" },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        effects: [
          {
            kind: "strikeDamage",
            amount: 2,
            ranged: true,
            aggravated: false,
            riders: { noPreventBy: ["for"] },
          },
          { kind: "nullifyOpposingWeaponDamage" },
        ],
      },
    ],
  },
  {
    // "[pot] or [tha] Strike: hand strike at +2 damage. [POT] or [THA] As
    // above, and damage from this strike cannot be prevented by cards
    // requiring Fortitude [for]." (No weapon clause on this one.)
    krcgId: 102340,
    name: "Soulgrinder",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["pot", "tha"],
        effects: [{ kind: "strikeHandBonus", bonus: 2 }],
      },
      {
        level: "superior",
        discipline: ["pot", "tha"],
        effects: [
          { kind: "strikeHandBonus", bonus: 2, riders: { noPreventBy: ["for"] } },
        ],
      },
    ],
  },
  // --- Aggravated hand strikes (one-off sweep) ---
  {
    // "[pro] Damage from this vampire's hand strikes is aggravated this
    // round. [PRO] Maneuver." (Separate modes — pick one.)
    krcgId: 100356,
    name: "Claws of the Dead",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "handStrikesAggravated" }] },
      { level: "superior", discipline: "pro", effects: [{ kind: "maneuver" }] },
    ],
  },
  {
    // "[pro] Damage from this vampire's hand strikes is aggravated this
    // round. [PRO] Press."
    krcgId: 102190,
    name: "Wolf Claws",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "handStrikesAggravated" }] },
      { level: "superior", discipline: "pro", effects: [{ kind: "press", continueOnly: true }] },
    ],
  },
  // --- Votes-during-polling gate (docs/polling-votes-design.md) ---
  {
    krcgId: 100157,
    name: "Bewitching Oration",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "modifyVotes", amount: 2 }] },
      { level: "superior", discipline: "pre", effects: [{ kind: "modifyVotes", amount: 4 }] },
    ],
  },
  {
    krcgId: 101008,
    name: "Iron Glare",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      // "[pot][pre]" requires both disciplines.
      { level: "basic", discipline: { all: ["pot", "pre"] }, effects: [{ kind: "modifyVotes", amount: 2 }] },
      {
        level: "superior",
        discipline: { all: ["pot", "pre"] },
        usable: ["onlyDuringBleed"],
        effects: [{ kind: "modifyBleed", amount: 2, limited: true }],
      },
    ],
  },
  {
    // "Allies cannot block this action" (p. 26). Superior adds +2 bleed
    // and restricts the card to bleed actions.
    krcgId: 102264,
    name: "Visions of Gehenna",
    requiresClan: ["Ravnos"],
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "blockRestriction", who: "allies" }],
      },
      {
        level: "superior",
        discipline: "pre",
        usable: ["onlyDuringBleed"],
        effects: [
          { kind: "blockRestriction", who: "allies" },
          { kind: "modifyBleed", amount: 2, limited: true },
        ],
      },
    ],
  },
  {
    // "Choose a younger vampire; it cannot block this action." Superior:
    // any vampire. ("Only usable as the action is announced" is naturally
    // satisfied — action modifiers resolve before the block window.)
    krcgId: 101712,
    name: "Seduction",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "blockRestriction", who: "chosen", chosenScope: "younger" }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [{ kind: "blockRestriction", who: "chosen", chosenScope: "any" }],
      },
    ],
  },
  {
    // "+1 stealth action. Put this card on this vampire; it gets +1 (sup:
    // +2) bleed." One per vampire (own-duplicate prevention).
    krcgId: 100904,
    name: "Heart of the City",
    cardType: "action",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "actionStealth", amount: 1 }, { kind: "attachSelf", bleed: 1 }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [{ kind: "actionStealth", amount: 1 }, { kind: "attachSelf", bleed: 2 }],
      },
    ],
  },
  {
    // "+2 stealth action. Put this card on this vampire; it gets +1 (sup:
    // +2) strength." (The "cannot play Torn Signpost" rider is unmodeled.)
    // "+2 stealth action. [pot] Put this card on this vampire. This
    //  vampire gets +1 strength. They cannot play cards named /Torn
    //  Signpost/. A vampire can have only one Preternatural Strength.
    //  [POT] As above, but this vampire gets +2 strength."
    //
    // The Torn Signpost clause CAN bite: that card (101993) is in the pool
    // and supported. It is barred by NAME rather than by type, and it is a
    // COMBAT card, so the check lives in `canPlayMode` — the per-minion
    // gate every compiler funnels through — and not beside
    // `cannotPlayCardTypes`, which only guards recruit/employ.
    krcgId: 101483,
    name: "Preternatural Strength",
    cardType: "action",
    bloodCost: 1,
    permanent: { where: "bearer", statics: {}, tags: [], exclusiveKey: "Preternatural Strength" },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [
          { kind: "actionStealth", amount: 2 },
          {
            kind: "attachSelf",
            strength: 1,
            statics: { cannotPlayCardNames: ["Torn Signpost"] },
          },
        ],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [
          { kind: "actionStealth", amount: 2 },
          {
            kind: "attachSelf",
            strength: 2,
            statics: { cannotPlayCardNames: ["Torn Signpost"] },
          },
        ],
      },
    ],
  },
  {
    // "Only during a bleed. [pre][pro] +1 bleed (limited), or +1 stealth
    // and +1 bleed (limited). [PRE][PRO] As above, and on a successful
    // bleed, burn 2 of your corruption from a minion of the target to
    // unlock."
    krcgId: 102233,
    name: "Revelation of the Serpent",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["onlyDuringBleed"],
    modes: [
      { level: "basic", variant: "bleed", discipline: { all: ["pre", "pro"] }, effects: [{ kind: "modifyBleed", amount: 1, limited: true }] },
      { level: "basic", variant: "sb", discipline: { all: ["pre", "pro"] }, effects: [{ kind: "modifyStealth", amount: 1 }, { kind: "modifyBleed", amount: 1, limited: true }] },
      { level: "superior", variant: "bleed", discipline: { all: ["pre", "pro"] }, effects: [{ kind: "modifyBleed", amount: 1, limited: true }, { kind: "unlockViaCorruption" }] },
      { level: "superior", variant: "sb", discipline: { all: ["pre", "pro"] }, effects: [{ kind: "modifyStealth", amount: 1 }, { kind: "modifyBleed", amount: 1, limited: true }, { kind: "unlockViaCorruption" }] },
    ],
  },
  {
    // "[pre][pro] +1 stealth. [PRE][PRO] As above, and once this action,
    // burn 1 of your corruption counters from a blocking minion to fail
    // their block (they cannot block this action again)."
    krcgId: 102221,
    name: "Enchanting Gaze",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: { all: ["pre", "pro"] }, effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: { all: ["pre", "pro"] },
        effects: [{ kind: "modifyStealth", amount: 1 }, { kind: "corruptFailBlock" }],
      },
    ],
  },
  {
    // "Non-Camarilla vampires cannot cast votes or ballots this referendum."
    // Requires the controller to hold a prince/justicar/Inner Circle member.
    krcgId: 100364,
    name: "Closed Session",
    cardType: "actionModifier",
    bloodCost: 0,
    requiresControlledTitle: ["prince", "justicar", "innerCircle"],
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "restrictVotes", sect: "camarilla" }] },
    ],
  },
  {
    // "Non-Sabbat vampires cannot cast votes or ballots this referendum."
    krcgId: 101490,
    name: "Private Audience",
    cardType: "actionModifier",
    bloodCost: 0,
    requiresControlledTitle: ["archbishop", "priscus", "cardinal", "regent"],
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "restrictVotes", sect: "sabbat" }] },
    ],
  },
  {
    // "+1/+2 bleed, with an additional +1 bleed if this vampire is
    // Toreador (limited)." Only during a bleed action.
    krcgId: 100031,
    name: "Aire of Elation",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["onlyDuringBleed"],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "modifyBleed", amount: 1, limited: true, bonus: { extra: 1, when: { kind: "selfClan", clan: "Toreador" } } }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [{ kind: "modifyBleed", amount: 2, limited: true, bonus: { extra: 1, when: { kind: "selfClan", clan: "Toreador" } } }],
      },
    ],
  },
  {
    // "Only usable during a bleed action. [dom] +1 bleed (limited). [DOM]
    // +3 bleed if the target Methuselah has 9 or fewer pool (limited)."
    krcgId: 100765,
    name: "Foreshadowing Destruction",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["onlyDuringBleed"],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [{ kind: "modifyBleed", amount: 0, limited: true, bonus: { extra: 3, when: { kind: "targetPoolAtMost", value: 9 } } }],
      },
    ],
  },
  {
    // "Requires an Anarch. +1 intercept, with an additional +1 intercept if
    // the acting minion is titled."
    krcgId: 101501,
    name: "Protection Racket",
    cardType: "reaction",
    bloodCost: 0,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "modifyIntercept", amount: 1, bonus: { extra: 1, when: { kind: "actingTitled" } } }],
      },
    ],
  },
  {
    // "Only usable during an action directed at you. +2 intercept, +1 more
    // if this Nosferatu is titled."
    krcgId: 102216,
    name: "The Warrens",
    cardType: "reaction",
    bloodCost: 1,
    requiresClan: ["Nosferatu"],
    usable: ["actionDirectedAtYou"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "modifyIntercept", amount: 2, bonus: { extra: 1, when: { kind: "selfTitled" } } }],
      },
    ],
  },
  {
    // "[aus] Directed at you: +2 intercept. [AUS] Locked vampire: wakes."
    krcgId: 100680,
    name: "Eyes of Argus",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        usable: ["actionDirectedAtYou"],
        effects: [{ kind: "modifyIntercept", amount: 2 }],
      },
      {
        level: "superior",
        discipline: "aus",
        usable: ["byLockedMinion"],
        effects: [{ kind: "wake" }],
      },
    ],
  },
  {
    // "[aus] +1 intercept. [AUS] As above, and if this vampire blocks, put
    // this card on the acting minion (you still control it); later, during
    // a bleed against that minion's controller, burn it for +1 bleed."
    krcgId: 101195,
    name: "Melange",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "aus",
        effects: [{ kind: "modifyIntercept", amount: 1 }, { kind: "attachToActorOnBlock" }],
      },
    ],
  },
  {
    // "[aus] +1 intercept. [AUS] As above, with 1 optional maneuver during
    // the resulting combat if this vampire blocks."
    krcgId: 101850,
    name: "Spirit's Touch",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "aus",
        effects: [{ kind: "modifyIntercept", amount: 1 }, { kind: "blockerCombatRider", maneuver: 1 }],
      },
    ],
  },
  {
    // "Directed at you: [pro] +2 intercept. [PRO] Locked vampire: unlocks
    // and attempts to block; if it blocks, neither combatant can strike the
    // first round of the resulting combat."
    krcgId: 102256,
    name: "One With the Land",
    requiresClan: ["Tzimisce"],
    cardType: "reaction",
    bloodCost: 0,
    usable: ["actionDirectedAtYou"],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "modifyIntercept", amount: 2 }] },
      {
        level: "superior",
        discipline: "pro",
        usable: ["byLockedMinion"],
        effects: [
          { kind: "unlockAndAttemptBlock" },
          { kind: "blockerCombatRider", noStrikeFirstRound: true },
        ],
      },
    ],
  },
  {
    // "[aus] +1 intercept. [AUS] If your predator's minion is bleeding you
    // (after blocks declined, 3+ Methuselahs): lock this vampire and
    // redirect the bleed to your predator's predator."
    krcgId: 101259,
    name: "My Enemy's Enemy",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "aus",
        // "…and three or more Methuselahs remain" is now its own rule; it used
        // to be folded inside `predatorBleedingYou`
        // (docs/reading-the-outcome-design.md §2).
        usable: ["predatorBleedingYou", "threeMethuselahsRemain", "afterBlocksDeclined"],
        effects: [{ kind: "redirectBleed", lockSelf: true, toPredatorsPredator: true }],
      },
    ],
  },
  {
    // "[ani] Locked vampire who has blocked, after block resolution: unlock
    // it. [ANI] +1 intercept."
    krcgId: 100308,
    name: "Cats' Guidance",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", usable: ["afterBlockResolution"], effects: [{ kind: "unlockMinion" }] },
      { level: "superior", discipline: "ani", effects: [{ kind: "modifyIntercept", amount: 1 }] },
    ],
  },
  {
    // "[for] Locked vampire who has blocked, after block resolution: unlock
    // it. [FOR] Locked vampire during an action directed at you: unlock it."
    krcgId: 100762,
    name: "Forced Vigilance",
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "for", usable: ["afterBlockResolution"], effects: [{ kind: "unlockMinion" }] },
      {
        level: "superior",
        discipline: "for",
        usable: ["byLockedMinion", "actionDirectedAtYou"],
        effects: [{ kind: "unlockMinion" }],
      },
    ],
  },
  // --- Unlock-and-attempt-to-block (docs/unlock-and-block-design.md) ---
  {
    // "[ani] +1 intercept. [ANI] Locked vampire: unlocks and attempts to
    // block." Requires capacity 7+.
    krcgId: 101717,
    name: "Sense the Savage Way",
    cardType: "reaction",
    requiresVampire: true,
    bloodCost: 0,
    requiresCapacity: 7,
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "ani",
        usable: ["byLockedMinion"],
        effects: [{ kind: "unlockAndAttemptBlock" }],
      },
    ],
  },
  {
    // "[ani]/[tha] Locked vampire: unlocks and attempts to block. [ANI]/[THA]
    // Reduce a bleed against you by 3."
    krcgId: 102339,
    name: "Sentry Signal",
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["ani", "tha"],
        usable: ["byLockedMinion"],
        effects: [{ kind: "unlockAndAttemptBlock" }],
      },
      {
        level: "superior",
        discipline: ["ani", "tha"],
        usable: ["bleedTargetsYou"],
        effects: [{ kind: "modifyBleed", amount: -3, limited: false }],
      },
    ],
  },
  {
    // "Requires a prince or justicar. +2 intercept. Or: locked prince/
    // justicar burns 1 blood to unlock and attempt to block with +2
    // intercept, even if not yet needed."
    krcgId: 101706,
    name: "Second Tradition: Domain",
    cardType: "reaction",
    bloodCost: 0,
    requiresTitle: ["prince", "justicar"],
    usable: [],
    modes: [
      { level: "basic", variant: "intercept", discipline: null, effects: [{ kind: "modifyIntercept", amount: 2 }] },
      {
        level: "basic",
        variant: "block",
        discipline: null,
        usable: ["byLockedMinion"],
        effects: [{ kind: "unlockAndAttemptBlock", interceptBonus: 2, bloodCost: 1 }],
      },
    ],
  },
  {
    // "[aus] +1 intercept. [AUS] Attempt to block, ignoring the normal
    // prey/predator/target restrictions."
    krcgId: 100598,
    name: "Eagle's Sight",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "aus",
        effects: [{ kind: "unlockAndAttemptBlock", ignoreRestrictions: true }],
      },
    ],
  },
  {
    // "Locked vampire during a bleed directed at you. [ani] Unlock this
    // vampire. [ANI] As above, +1 maneuver in the resulting combat if it
    // blocks."
    krcgId: 100863,
    name: "Guard Dogs",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["byLockedMinion", "onlyDuringBleed", "bleedTargetsYou"],
    modes: [
      { level: "basic", discipline: "ani", effects: [{ kind: "unlockMinion" }] },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "unlockMinion" }, { kind: "blockerCombatRider", maneuver: 1 }],
      },
    ],
  },
  {
    // "Locked Gangrel unlocks and attempts to block. During this action it
    // can burn 1 blood for +1 intercept (repeatable). Lock it after
    // resolution if it did not block."
    krcgId: 102222,
    name: "Eyes of the Wild",
    cardType: "reaction",
    bloodCost: 0,
    requiresClan: ["Gangrel"],
    usable: ["byLockedMinion"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "unlockAndAttemptBlock", penaltyIfNoBlock: "lock" },
          { kind: "grantBurnForIntercept" },
        ],
      },
    ],
  },
  {
    // "Locked vampire unlocks and attempts to block. If it does not block:
    // [ani] lock it after action resolution; [ANI] attach this card (burn
    // for +1 intercept)." Bespoke overlay adds the attached ability.
    krcgId: 102353,
    name: "Dogged Pursuit",
    requiresClan: ["Ravnos"],
    cardType: "reaction",
    bloodCost: 0,
    usable: ["byLockedMinion"],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "unlockAndAttemptBlock", penaltyIfNoBlock: "lock" }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "unlockAndAttemptBlock", penaltyIfNoBlock: "attach" }],
      },
    ],
  },
  {
    // "Locked vampire during a bleed against you. [ani] Unlock this vampire.
    // [ANI] As above, +1 press in the resulting combat if it blocks."
    krcgId: 101547,
    name: "Rat's Warning",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["byLockedMinion", "onlyDuringBleed", "bleedTargetsYou"],
    modes: [
      { level: "basic", discipline: "ani", effects: [{ kind: "unlockMinion" }] },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "unlockMinion" }, { kind: "blockerCombatRider", press: 1 }],
      },
    ],
  },
  {
    krcgId: 101318,
    name: "Old Friends",
    cardType: "actionModifier",
    bloodCost: 1,
    delayedReplace: "unlock",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        usable: ["onlyDuringBleed"],
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
      { level: "superior", discipline: "obf", effects: [{ kind: "modifyVotes", amount: 2 }] },
    ],
  },
  {
    krcgId: 102278,
    name: "Ominous Chorus",
    cardType: "modifierOrReaction",
    bloodCost: 0,
    requiresClan: ["Lasombra"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "modifyVotes", amount: 3 }] }],
  },
  {
    krcgId: 102231,
    name: "Party Out Of Bounds",
    cardType: "reaction",
    bloodCost: 0,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        variant: "reduce",
        usable: ["bleedTargetsYou"],
        effects: [{ kind: "modifyBleed", amount: -2, limited: false }],
      },
      { level: "basic", discipline: "pre", variant: "votes", effects: [{ kind: "modifyVotes", amount: 2 }] },
      { level: "basic", discipline: "pro", variant: "intercept", effects: [{ kind: "modifyIntercept", amount: 1 }] },
    ],
  },
  {
    krcgId: 102214,
    name: "Protected District",
    cardType: "reaction",
    bloodCost: 0,
    requiresTitle: ["primogen"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        variant: "reduce",
        usable: ["bleedTargetsYou"],
        effects: [{ kind: "modifyBleed", amount: -3, limited: false }],
      },
      // "+3 votes AGAINST the referendum" — the only one of the ten
      // modifyVotes cards whose text names a direction, and the direction is
      // the whole point: it is a reaction played to stop the referendum.
      {
        level: "basic",
        discipline: null,
        variant: "votes",
        effects: [{ kind: "modifyVotes", amount: 3, direction: "against" }],
      },
    ],
  },
  // --- Legacy locations (docs/pool-widening-design.md §6, tranche 3
  //     wave 2). Three lock-grant locations that the existing vocabulary
  //     already says in full.
  {
    // "Master: unique location. Lock to give any minion +1 intercept for
    // the current action."  WMRH Talk Radio without the pool penalty —
    // no "you control", so any Methuselah's minion.
    krcgId: 101120,
    name: "London Evening Star, Tabloid Newspaper",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "intercept", amount: 1, anyController: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. +1 hand size. Lock to give a vampire with
    // capacity 8 or more +1 stealth."  The hand size is a plain seat
    // static; the stealth reads the DERIVED capacity, so a granted +1
    // really does make a 7 into an 8.
    krcgId: 101238,
    name: "Monastery of Shadows",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    permanent: {
      where: "seat",
      statics: { handSize: 1 },
      tags: ["location"],
      lockGrant: { grant: "stealth", amount: 1, minCapacity: 8 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Lock during the polling step of a political
    // action to get +1 vote, with an additional +1 vote if the card named
    // /Ventrue Headquarters/ is not in play."
    //
    // The named card is in this pool (102109, just below), so the
    // conditional is live rather than decorative — this is not a Wall
    // Street Night case that matches nothing.
    krcgId: 101187,
    name: "The Mausoleum, Venice",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "votes",
        amount: 1,
        extraUnlessInPlay: { card: "Ventrue Headquarters", amount: 1 },
        politicalOnly: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 102109,
    name: "Ventrue Headquarters",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "votes", amount: 3 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101341,
    name: "Oxford University, England",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "votes", amount: 2, perPoolX: true, politicalOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "During polling, lock to give each Lasombra you control +1 vote."
    krcgId: 101430,
    name: "Power Structure",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      lockGrant: { grant: "votes", amount: 1, clan: "Lasombra", ownOnly: true, perClanMinion: true, politicalOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Sweep: clan uncontrolled-blood locations + misc ---
  {
    krcgId: 100081,
    name: "Arcane Library",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "uncontrolledBlood", amount: 1, clan: "Tremere" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100095,
    name: "Art Museum",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "uncontrolledBlood", amount: 1, clan: "Toreador" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100609,
    name: "Ecoterrorists",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "uncontrolledBlood", amount: 1, clan: "Gangrel" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101780,
    name: "Sight Beyond Sight",
    cardType: "master",
    // The printed burn option icon (p. 17) — the only card in the pool
    // that carries it. docs/burn-option-design.md
    burnOption: true,
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: { where: "bearer", statics: { intercept: 1 }, tags: [], attachClan: "Salubri" },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101292,
    name: "No Trace",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        usable: ["onlyAtLongRange"],
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
      {
        level: "superior",
        discipline: "obf",
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
    ],
  },
  // --- Clan/sect gate (docs/clan-sect-design.md) ---
  // Clan-locked stealth locations.
  {
    krcgId: 100126,
    name: "Backways",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "stealth", amount: 1, clan: "Gangrel", ownOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100629,
    name: "Elysian Fields",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "stealth", amount: 1, clan: "Lasombra", ownOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100777,
    name: "Fortune Teller Shop",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "stealth", amount: 1, clan: "Ravnos" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101070,
    name: "The Labyrinth",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "stealth", amount: 1, clan: "Nosferatu", ownOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101326,
    name: "Opium Den",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    // "Follower of Set" is the V5 Ministry clan.
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "stealth", amount: 1, clan: "Ministry", ownOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101171,
    name: "Market Square",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    // "Assamite" is the V5 Banu Haqim clan.
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "intercept", amount: 1, clan: "Banu Haqim", ownOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // Archetypes (docs/archetypes-design.md). All four share this skeleton —
  // put on a vampire you control, at most one archetype per vampire — and
  // differ only in the once-per-turn trigger, which is bespoke.
  {
    krcgId: 100485,
    name: "Dabbler",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trifle: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101242,
    name: "Monster",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101388,
    name: "Perfectionist",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101564,
    name: "Rebel",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trifle: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // Wave 107: five more archetypes on the same skeleton, each paying 1 blood
  // once per turn, automatically (docs/archetypes-design.md §7). Four print
  // "a Sabbat vampire you control".
  {
    krcgId: 100247,
    name: "Bravo",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100292,
    name: "Capitalist",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire", sect: "sabbat" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100442,
    name: "Creep Show",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trifle: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire", sect: "sabbat" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100872,
    name: "Guru",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire", sect: "sabbat" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101823,
    name: "Sociopath",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire", sect: "sabbat" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // Wave 108: the archetype wave 107 left out, which needed the engine to
  // know which vampire cast a vote (docs/vampire-votes-design.md §5).
  {
    krcgId: 102005,
    name: "Traditionalist",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trifle: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["archetype"],
      attach: { scope: "own", kind: "vampire" },
      exclusiveKey: "archetype",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // The rest of wave 108: three cards that act on a vampire's votes as a
  // group. Each is bespoke below (docs/vampire-votes-design.md §5).
  {
    // "Requires a Sabbat vampire. Choose a vampire who cast any votes in the
    //  most recent referendum … takes X damage". The terms and the play gate
    //  are the handler's.
    krcgId: 102022,
    name: "Tribunal Judgment",
    cardType: "politicalAction",
    bloodCost: 0,
    referendumEffect: "other",
    requiresSect: ["sabbat"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires a ready baron. Only usable during a referendum before votes
    //  and ballots are cast." The requirement is the controller's, the
    //  `requiresControlledTitle` reading (docs/ballots-design.md).
    krcgId: 100638,
    name: "Emissary",
    cardType: "actionModifier",
    bloodCost: 0,
    requiresControlledTitle: ["baron"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100550,
    name: "Disarming Presence",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [] },
      { level: "superior", discipline: "pre", effects: [] },
    ],
  },
  // Lock-to-grant locations (docs/lock-grant-locations-design.md).
  {
    krcgId: 100052,
    name: "The Anarch Free Press",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    // "Requires a ready Anarch" — a condition on the Methuselah playing
    // it, not on any acting minion. The hunt clause is bespoke.
    requiresControlledSect: ["anarch"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "intercept", amount: 1, sect: "anarch", ownOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100172,
    name: "The Black Throne",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    // "+2 votes during the polling step of ANY referendum" — not only
    // your own. The contract-payout clause is bespoke.
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "votes", amount: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100327,
    name: "Channel 10",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    // "Lock to give a minion you control +2 intercept. Not usable during
    // the first action in a minion phase." No clan or sect filter — any
    // minion, ally included.
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "intercept",
        amount: 2,
        ownOnly: true,
        notFirstMinionAction: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101067,
    name: "KRCG News Radio",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    // Two clauses over one lock: +1 intercept to your own blocker free,
    // or to another Methuselah's blocker for 1 pool.
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "intercept",
        amount: 1,
        ownOnly: true,
        otherMethuselah: { poolCost: 1 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101068,
    name: "Kumpania",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    // "…a Ravnos with capacity 5 or more you control": minCapacity reads
    // the DERIVED capacity, so a granted +1 counts.
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "intercept",
        amount: 1,
        clan: "Ravnos",
        ownOnly: true,
        minCapacity: 5,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100054,
    name: "Anarch Railroad",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    // "give an Anarch +1 stealth" — any Anarch actor (owner-approved).
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "stealth", amount: 1, sect: "anarch" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // Sect-gated political actions.
  {
    krcgId: 102318,
    name: "Empires Fall",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refChooseSeatsBurn", base: 1, capBonus: { atLeast: 8, extra: 3 } }],
      },
    ],
  },
  {
    krcgId: 101567,
    name: "Reckless Agitation",
    cardType: "politicalAction",
    bloodCost: 2,
    requiresSect: ["anarch", "independent"],
    requiresCapacity: 5,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refAllocateBurn", points: 6, minTargets: 2, excludeSelf: true }],
      },
    ],
  },
  // --- Combat gate: dodge & additional strikes
  //     (docs/dodge-additional-strikes-design.md) ---
  {
    krcgId: 100227,
    name: "Blur",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
      { level: "superior", discipline: "cel", effects: [{ kind: "additionalStrike", count: 2, limited: true }] },
    ],
  },
  {
    krcgId: 101107,
    name: "Lightning Reflexes",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "additionalStrike", count: 0, limited: true, perBloodX: true }],
      },
    ],
  },
  {
    krcgId: 101523,
    name: "Pursuit",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "maneuver" }] },
      { level: "superior", discipline: "cel", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
    ],
  },
  {
    krcgId: 101532,
    name: "Quickness",
    cardType: "combat",
    bloodCost: 0,
    // "A vampire can play only one Quickness each round."
    combatLimit: "round",
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
      {
        level: "superior",
        discipline: "cel",
        // "…that does not count against the limit" → not a limited source.
        effects: [{ kind: "additionalStrike", count: 1, limited: false }],
      },
    ],
  },
  {
    krcgId: 101778,
    name: "Side Strike",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "strikeDodge" }] },
      { level: "superior", discipline: "cel", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
    ],
  },
  {
    krcgId: 102185,
    name: "Wind Dance",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "tha", effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: "tha",
        // "As above, with 1 ADDITIONAL STRIKE: DODGE (limited)." The extra
        // sub-round's strike is the one the card names — `forcedDodge`
        // offers it alone rather than leaving a free choice, which is what
        // the old deviation did (docs/ledger-closeout.md §3).
        effects: [
          { kind: "strikeDodge" },
          { kind: "additionalStrike", count: 1, limited: true, forcedDodge: true },
        ],
      },
    ],
  },
  {
    krcgId: 102305,
    name: "Shadow Shift",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
      { level: "superior", discipline: "obl", effects: [{ kind: "maneuver" }] },
    ],
  },
  {
    krcgId: 102275,
    name: "Arms of Ahriman",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [{ kind: "additionalStrike", count: 1, limited: true }] },
      {
        level: "superior",
        discipline: "obl",
        effects: [{ kind: "strikeDodge" }, { kind: "additionalStrike", count: 1, limited: true }],
      },
    ],
  },
  // --- Sweep: vocabulary-fit defensive/utility cards ---
  {
    krcgId: 100834,
    name: "Glancing Blow",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "unlock",
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "prevent", base: 1, perBloodX: false }] },
    ],
  },
  {
    krcgId: 101817,
    name: "Soak",
    cardType: "combat",
    bloodCost: 0,
    // "A vampire can play only one Soak each round. [for] Prevent 2
    // NON-AGGRAVATED damage. [FOR] Prevent 4 non-aggravated damage."
    // That filter had no representation until the combat-attachments
    // wave, so Soak was preventing aggravated damage it cannot touch —
    // a live rules bug on a supported card, not a deferral.
    // docs/combat-attachments-design.md §3
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [{ kind: "prevent", base: 2, perBloodX: false, nonAggravated: true }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "prevent", base: 4, perBloodX: false, nonAggravated: true }],
      },
    ],
  },
  {
    krcgId: 101588,
    name: "Rego Motum",
    cardType: "combat",
    bloodCost: 1,
    combatLimit: "round",
    usable: [],
    modes: [
      { level: "basic", discipline: "tha", effects: [{ kind: "prevent", base: 2, perBloodX: false }] },
      { level: "superior", discipline: "tha", effects: [{ kind: "prevent", base: 4, perBloodX: false }] },
    ],
  },
  {
    krcgId: 101948,
    name: "Telepathic Counter",
    cardType: "reaction",
    bloodCost: 0,
    // "Reduce a bleed against you" — a negative bleed modifier played as
    // a reaction by the bleed target.
    usable: ["bleedTargetsYou"],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyBleed", amount: -1, limited: false }] },
      { level: "superior", discipline: "aus", effects: [{ kind: "modifyBleed", amount: -2, limited: false }] },
    ],
  },
  {
    krcgId: 101613,
    name: "Restoration",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [{ kind: "actionStealth", amount: 1 }, { kind: "actionGainBlood", amount: 2 }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "actionStealth", amount: 1 }, { kind: "actionGainBlood", amount: 3 }],
      },
    ],
  },
  {
    krcgId: 100782,
    name: "Fourth Tradition: The Accounting",
    cardType: "action",
    bloodCost: 1,
    requiresTitle: ["prince", "justicar"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "addUncontrolledBlood", amount: 3, youngerOnly: true },
        ],
      },
    ],
  },
  {
    krcgId: 100727,
    name: "Fifth Tradition: Hospitality",
    cardType: "action",
    bloodCost: 1,
    requiresTitle: ["prince", "justicar"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionAddBloodToVampire", amount: 4 },
        ],
      },
    ],
  },
  {
    krcgId: 102225,
    name: "Form of the Wolf",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "combat",
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "addStrength", amount: 1 }] },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "addStrength", amount: 1 }, { kind: "grantPress", combat: true }],
      },
    ],
  },
  {
    krcgId: 102215,
    name: "Roundhouse",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pot", effects: [{ kind: "strikeHandBonus", bonus: 2 }] },
      { level: "superior", discipline: "pot", effects: [{ kind: "strikeHandBonus", bonus: 3 }] },
    ],
  },
  {
    krcgId: 101144,
    name: "Majesty",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "strikeCombatEnds", unlockSelf: false }] },
      { level: "superior", discipline: "pre", effects: [{ kind: "strikeCombatEnds", unlockSelf: true }] },
    ],
  },
  {
    krcgId: 101993,
    name: "Torn Signpost",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pot", effects: [{ kind: "setStrength", value: 2 }] },
      { level: "superior", discipline: "pot", effects: [{ kind: "setStrength", value: 3 }] },
    ],
  },
  {
    krcgId: 100918,
    name: "Hidden Strength",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "for", effects: [{ kind: "prevent", base: 1, perBloodX: true }] },
      {
        level: "superior",
        discipline: "for",
        effects: [
          { kind: "prevent", base: 1, perBloodX: true },
          { kind: "grantPress" },
        ],
      },
    ],
  },
  {
    krcgId: 100077,
    name: "Apportation",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "tha", effects: [{ kind: "press", continueOnly: true }] },
      { level: "superior", discipline: "tha", effects: [{ kind: "maneuver" }] },
    ],
  },
  // --- Sweep: vocabulary-fit cards (docs/card-primitives.md §6) ---
  {
    krcgId: 100236,
    name: "Bonding",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["onlyDuringBleed"],
    modes: [
      { level: "basic", discipline: "dom", effects: [{ kind: "modifyBleed", amount: 1, limited: true }] },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "modifyBleed", amount: 1, limited: true },
        ],
      },
    ],
  },
  {
    krcgId: 100600,
    name: "Earth Control",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "modifyStealth", amount: 1 }] },
      { level: "superior", discipline: "pro", effects: [{ kind: "modifyStealth", amount: 2 }] },
    ],
  },
  {
    krcgId: 100769,
    name: "Forgotten Labyrinth",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["notDuringBleed"],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 2 }] },
      { level: "superior", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 3 }] },
    ],
  },
  {
    krcgId: 101978,
    name: "Threats",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["onlyDuringBleed"],
    modes: [
      { level: "basic", discipline: "dom", effects: [{ kind: "modifyBleed", amount: 1, limited: true }] },
      { level: "superior", discipline: "dom", effects: [{ kind: "modifyBleed", amount: 2, limited: true }] },
    ],
  },
  {
    krcgId: 102341,
    name: "Subversion",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: ["cel", "pre"], effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: ["cel", "pre"],
        variant: "bleed",
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
      {
        level: "superior",
        discipline: ["cel", "pre"],
        variant: "stealth-bleed",
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "modifyBleed", amount: 1, limited: true },
        ],
      },
    ],
  },
  {
    krcgId: 102137,
    name: "Wake with Evening's Freshness",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["byLockedMinion", "byVampire"],
    delayedReplace: "unlock",
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "wake" }] }],
  },
  {
    krcgId: 100760,
    name: "Forced Awakening",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["byLockedMinion", "byVampire"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "wake" }, { kind: "burnIfNotBlocking", amount: 1 }],
      },
    ],
  },
  {
    krcgId: 101949,
    name: "Telepathic Misdirection",
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "aus",
        usable: ["bleedTargetsYou", "afterBlocksDeclined"],
        effects: [{ kind: "redirectBleed", lockSelf: true }],
      },
    ],
  },
  {
    krcgId: 100618,
    name: "Elder Intervention",
    cardType: "reaction",
    bloodCost: 1,
    // "A vampire cannot play both Elder Intervention and Pack Tactics
    // during the same action." Moot until wave 36 brought Pack Tactics
    // into the pool; the bar has to be named on BOTH cards or it only
    // works in one direction (docs/buying-a-block-design.md §2).
    usable: ["bleedTargetsYou"],
    notWithThisAction: ["Pack Tactics"],
    delayedReplace: "afterAction",
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "modifyIntercept", amount: 2 }] },
    ],
  },
  {
    krcgId: 101698,
    name: "Scouting Mission",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "dom", effects: [{ kind: "actionBleed", bonus: 1 }] },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "addUncontrolledBlood", amount: 2, youngerOnly: true },
        ],
      },
    ],
  },
  {
    krcgId: 101819,
    name: "Social Charm",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "actionBleed", bonus: 1 }] },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionBleed", bonus: 1 },
          { kind: "poolGainOnBleedSuccess", amount: 1 },
        ],
      },
    ],
  },
  {
    krcgId: 101513,
    name: "Public Trust",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "actionBleed", bonus: 2 }] },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionBleed", bonus: 2 },
          { kind: "bloodOnBleedSuccess", amount: 1, scope: "uncontrolled", youngerOnly: false },
        ],
      },
    ],
  },
  {
    krcgId: 102248,
    name: "Feast of the Soul's Secrets",
    requiresClan: ["Salubri"],
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "dom", effects: [{ kind: "actionBleed", bonus: 2 }] },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          { kind: "actionBleed", bonus: 2 },
          { kind: "bloodOnBleedSuccess", amount: 2, scope: "anywhere", youngerOnly: true },
        ],
      },
    ],
  },
  {
    krcgId: 100601,
    name: "Earth Meld",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "strikeCombatEnds", unlockSelf: false }] },
      { level: "superior", discipline: "pro", effects: [{ kind: "strikeCombatEnds", unlockSelf: true }] },
    ],
  },
  {
    krcgId: 100973,
    name: "Indomitability",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "for", effects: [{ kind: "prevent", base: 1, perBloodX: false }] },
      {
        level: "superior",
        discipline: "for",
        variant: "press",
        effects: [{ kind: "press", continueOnly: false }],
      },
      {
        level: "superior",
        discipline: "for",
        variant: "prevent-press",
        effects: [
          { kind: "prevent", base: 1, perBloodX: false },
          { kind: "grantPress" },
        ],
      },
    ],
  },
  {
    krcgId: 100744,
    name: "Flash",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", variant: "maneuver", effects: [{ kind: "maneuver" }] },
      {
        level: "basic",
        discipline: "cel",
        variant: "press",
        effects: [{ kind: "press", continueOnly: false }],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "maneuver" }, { kind: "grantPress" }],
      },
    ],
  },
  {
    krcgId: 100845,
    name: "Govern the Unaligned",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "dom", effects: [{ kind: "actionBleed", bonus: 2 }] },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "addUncontrolledBlood", amount: 3, youngerOnly: true },
        ],
      },
    ],
  },
  {
    krcgId: 100999,
    name: "Intimidation",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "actionBleed", bonus: 1 }] },
      { level: "superior", discipline: "pre", effects: [{ kind: "actionBleed", bonus: 2 }] },
    ],
  },
  {
    krcgId: 100640,
    name: "Enchant Kindred",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "actionBleed", bonus: 1 }] },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "addUncontrolledBlood", amount: 2, youngerOnly: true },
        ],
      },
    ],
  },
  {
    krcgId: 100401,
    name: "Conditioning",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["onlyDuringBleed"],
    modes: [
      { level: "basic", discipline: "dom", effects: [{ kind: "modifyBleed", amount: 2, limited: true }] },
      { level: "superior", discipline: "dom", effects: [{ kind: "modifyBleed", amount: 3, limited: true }] },
    ],
  },
  {
    krcgId: 100518,
    name: "Deflection",
    cardType: "reaction",
    bloodCost: 1,
    usable: ["bleedTargetsYou", "afterBlocksDeclined"],
    modes: [
      { level: "basic", discipline: "dom", effects: [{ kind: "redirectBleed", lockSelf: true }] },
      { level: "superior", discipline: "dom", effects: [{ kind: "redirectBleed", lockSelf: false }] },
    ],
  },
  {
    krcgId: 101321,
    name: "On the Qui Vive",
    cardType: "reaction",
    bloodCost: 0,
    // "Only usable by a locked minion" — allies may play it, and pay for
    // it: "if this minion is an ally, they do not unlock as normal during
    // their next unlock phase" (the one-shot half of that mechanism —
    // MinionState.skipNextUnlock; the bespoke rider is below).
    usable: ["byLockedMinion", "oncePerUnlockPhase"],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "wake" }] }],
  },
  {
    krcgId: 100644,
    name: "Enhanced Senses",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      { level: "superior", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 2 }] },
    ],
  },
  {
    krcgId: 101125,
    name: "Lost in Crowds",
    cardType: "actionModifier",
    bloodCost: 0,
    // Into Thin Air clause is moot: that card is not in the V5 pool.
    usable: [],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 1 }] },
      { level: "superior", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 2 }] },
    ],
  },
  // --- One-shot masters (masters gate) ---
  {
    krcgId: 101225,
    name: "Misdirection",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "lockMinion" }] }],
  },
  {
    krcgId: 101104,
    name: "Life in the City",
    cardType: "master",
    bloodCost: 0,
    trifle: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // Any ready vampire, even another Methuselah's (ruling p. 48).
        effects: [{ kind: "addBloodToReadyVampire", amount: 1 }],
      },
    ],
  },
  {
    // "Add 3 blood to a titled Sabbat vampire in your uncontrolled region."
    krcgId: 102345,
    name: "Unholy Sacrament",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "addUncontrolledBlood", amount: 3, youngerOnly: false, sect: "sabbat", titledOnly: true }],
      },
    ],
  },
  {
    krcgId: 101217,
    name: "Minion Tap",
    cardType: "master",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "moveOwnVampireBloodToPool" }] },
    ],
  },
  // --- Permanents (spec-shaped: pure statics) ---
  {
    krcgId: 100620,
    name: "Elder Library",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: { where: "seat", statics: { handSize: 1 }, tags: ["location"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100984,
    name: "Information Highway",
    cardType: "master",
    bloodCost: 0,
    unique: true,
    permanent: { where: "seat", statics: { transfers: 2 }, tags: ["location"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 101856,
    name: "Sport Bike",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    permanent: { where: "bearer", statics: { intercept: 1 }, tags: ["vehicle"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Retainers (allies/retainers gate, docs/allies-retainers-design.md;
  //     the per-card tail is docs/retainer-wave-design.md) ---
  {
    // "Unique mortal with 3 life. Requires an Anarch. If this Anarch is
    // blocked, they can burn 1 life from this retainer before block
    // resolution to lock the blocking minion and continue the action as
    // if unblocked. This retainer inflicts 1R damage on the opposing
    // minion each round of combat during normal strike resolution."
    krcgId: 100476,
    name: "Crypt's Sons",
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    requiresSect: ["anarch"],
    permanent: {
      where: "bearer",
      statics: { combatRoundDamage: { amount: 1, ranged: true } },
      tags: ["mortal"],
      retainerAbilities: { breakBlock: { life: 1 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 3, effects: [] }],
  },
  {
    // "Animal with 1 life. [ani] While the employer is in combat, the
    // opposing minion's controller plays with an open hand. [ANI] As
    // above, but Owl Companion has 2 life."
    krcgId: 101340,
    name: "Owl Companion",
    cardType: "retainer",
    bloodCost: 0,
    permanent: {
      where: "bearer",
      statics: { revealsOpposingHand: true },
      tags: ["animal"],
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", retainerLife: 1, effects: [] },
      { level: "superior", discipline: "ani", retainerLife: 2, effects: [] },
    ],
  },
  {
    // "Animal with 1 life. [ani] The employer gets +1 intercept. [ANI] As
    // above, and while the employer is in combat, the opposing minion's
    // controller gets -1 hand size."
    krcgId: 101545,
    name: "Raptor",
    cardType: "retainer",
    bloodCost: 2,
    permanent: { where: "bearer", statics: { intercept: 1 }, tags: ["animal"] },
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", retainerLife: 1, effects: [] },
      {
        level: "superior",
        discipline: "ani",
        retainerLife: 1,
        statics: { intercept: 1, opposingHandSizePenalty: 1 },
        effects: [],
      },
    ],
  },
  {
    // "Animal with 1 life. [ani] If the action to employ this retainer is
    // successful, unlock this vampire during the next discard phase. You
    // can lock this retainer to give the employer +1 intercept. [ANI] As
    // above, but unlock this vampire after resolution of this action
    // instead."
    krcgId: 102249,
    name: "Feral Hound",
    cardType: "retainer",
    bloodCost: 0,
    requiresClan: ["Ravnos"],
    permanent: {
      where: "bearer",
      statics: { unlockEmployerAt: "discardPhase" },
      tags: ["animal"],
      retainerAbilities: { lockForIntercept: 1, unlockEmployer: true },
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", retainerLife: 1, effects: [] },
      {
        level: "superior",
        discipline: "ani",
        retainerLife: 1,
        // The superior's unlock is IMMEDIATE; the basic's delay to the
        // discard phase is a real drawback, not flavour (§3).
        statics: { unlockEmployerAt: "afterResolution" },
        effects: [],
      },
    ],
  },
  {
    // "Ghoul with 2 life. The employer can burn this retainer to reduce
    // the cost of a ghoul ally requiring a Tzimisce they recruit by 2
    // blood or pool."
    krcgId: 102360,
    name: "Szlachta Assistant",
    cardType: "retainer",
    bloodCost: 0,
    requiresClan: ["Tzimisce"],
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      retainerAbilities: {
        burnForDiscount: {
          amount: -2,
          mod: {
            amount: -2,
            pays: "bloodOrPool",
            cardTypes: ["ally"],
            requiresClan: ["Tzimisce"],
            tags: ["ghoul"],
            once: true,
            controllerOnly: true,
          },
        },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 2, effects: [] }],
  },
  {
    // "Ghoul with 2 life. The employer can lock this retainer to prevent
    // 1 damage in combat. You can burn this retainer to have an action
    // directed at a minion you control fail."
    krcgId: 102361,
    name: "Szlachta Bodyguard",
    cardType: "retainer",
    bloodCost: 1,
    requiresClan: ["Tzimisce"],
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      retainerAbilities: { lockToPrevent: 1, burnToFailAction: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 2, effects: [] }],
  },
  {
    krcgId: 101628,
    name: "Revenant",
    requiresClan: ["Tzimisce"],
    cardType: "retainer",
    bloodCost: 1,
    permanent: { where: "bearer", statics: { intercept: 1 }, tags: ["ghoul"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 2, effects: [] }],
  },
  {
    krcgId: 101249,
    name: "Mr. Winthrop",
    cardType: "retainer",
    bloodCost: 0,
    unique: true,
    permanent: { where: "bearer", statics: { intercept: 1 }, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    krcgId: 101550,
    name: "Raven Spy",
    cardType: "retainer",
    bloodCost: 1,
    permanent: { where: "bearer", statics: { intercept: 1 }, tags: ["animal"] },
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", retainerLife: 1, effects: [] },
      { level: "superior", discipline: "ani", retainerLife: 2, effects: [] },
    ],
  },
  {
    krcgId: 101254,
    name: "Murder of Crows",
    cardType: "retainer",
    bloodCost: 1,
    // "1R damage each round during normal strike resolution" —
    // environmental, works at any range (p. 31).
    permanent: {
      where: "bearer",
      statics: { combatRoundDamage: { amount: 1, ranged: true } },
      tags: ["animal"],
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", retainerLife: 1, effects: [] },
      { level: "superior", discipline: "ani", retainerLife: 2, effects: [] },
    ],
  },
  {
    // --- COMBAT RETAINERS (wave 22, docs/combat-retainers-design.md) ------
    //
    // Three retainers whose whole content is what they do once a fight
    // starts. `combatRoundDamage` has existed since the retainer wave;
    // what these needed was the other two shapes a retainer can take in
    // combat — preventing without being spent, and being spent for
    // something other than combat.
    krcgId: 102107,
    name: "Vengeful Spirit",
    requiresClan: ["Harbinger of Skulls"],
    cardType: "retainer",
    bloodCost: 1,
    permanent: {
      where: "bearer",
      // "…at close range" — no "R", so not ranged.
      statics: { bleed: 1, combatRoundDamage: { amount: 1, ranged: false } },
      tags: ["wraith"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 2, effects: [] }],
  },
  {
    // "Zombie with 2 life. Zombie inflicts 1 damage on the opposing
    // minion each round of combat during normal strike resolution at
    // close range. This vampire can burn this retainer to gain 2 blood
    // as a +1 stealth action."
    krcgId: 102210,
    name: "Zombie",
    requiresClan: ["Giovanni"],
    cardType: "retainer",
    bloodCost: 1,
    permanent: {
      where: "bearer",
      statics: { combatRoundDamage: { amount: 1, ranged: false } },
      tags: ["zombie"],
      grantedAction: { do: "burnSelfForBlood", amount: 2, stealth: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 2, effects: [] }],
  },
  {
    // "Mortal with 1 life. The minion with this retainer may prevent 1
    // damage each combat."
    krcgId: 101612,
    name: "Resplendent Protector",
    requiresClan: ["Toreador"],
    cardType: "retainer",
    bloodCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["mortal"],
      retainerAbilities: { preventPerCombat: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  {
    krcgId: 102317,
    name: "Dread Mastiff",
    cardType: "retainer",
    bloodCost: 1,
    // Close range only (no "R" in its damage text).
    permanent: {
      where: "bearer",
      statics: { combatRoundDamage: { amount: 1, ranged: false } },
      tags: ["animal"],
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", retainerLife: 2, effects: [] },
      {
        level: "superior",
        discipline: "ani",
        retainerLife: 2,
        statics: { pressPerCombat: 1 },
        effects: [],
      },
    ],
  },
  {
    krcgId: 100568,
    name: "Dog Pack",
    requiresClan: ["Gangrel"],
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 2,
    permanent: {
      where: "bearer",
      statics: { opposingCannotCombatEnds: true },
      tags: ["animal"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 1, effects: [] }],
  },
  // --- Allies ---
  {
    krcgId: 101411,
    name: "Political Ally",
    requiresClan: ["Ventrue"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    ally: { life: 1, strength: 0, bleed: 3 },
    permanent: { where: "bearer", statics: {}, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 102220,
    name: "Double Deuce",
    requiresClan: ["Gangrel"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    ally: { life: 3, strength: 1, bleed: 1 },
    // "+1 stealth" is a static on his own actions; the unlock-phase life
    // regen is a bespoke hook (see doubleDeuce below).
    permanent: { where: "bearer", statics: { stealth: 1 }, tags: ["werewolf"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 102217,
    name: "47th Street Royals",
    requiresClan: ["Brujah"],
    cardType: "ally",
    bloodCost: 0,
    unique: true,
    ally: { life: 2, strength: 1, bleed: 0 },
    permanent: { where: "bearer", statics: {}, tags: ["mortal"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 100932,
    name: "Homunculus",
    cardType: "retainer",
    bloodCost: 0,
    permanent: { where: "bearer", statics: {}, tags: [] },
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", retainerLife: 1, effects: [] },
      { level: "superior", discipline: "pro", retainerLife: 2, effects: [] },
    ],
  },
  // --- Rush actions (docs/rush-actions-design.md) ---
  {
    krcgId: 102306,
    name: "Umbrous Clutch",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionEnterCombat", targets: "minion" },
        ],
      },
      {
        level: "superior",
        discipline: "obl",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionEnterCombat", targets: "minion", riders: { maneuver: 1 } },
        ],
      },
    ],
  },
  {
    krcgId: 100747,
    name: "Fleetness",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionBleed", bonus: 0 },
        ],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionEnterCombat",
            targets: "minion",
            lockedOnly: true,
            riders: { maneuver: 1 },
          },
        ],
      },
    ],
  },
  {
    krcgId: 102344,
    name: "Twisted Bloodhound",
    cardType: "retainer",
    bloodCost: 0,
    poolCost: 1,
    rush: { targets: "minion" },
    permanent: { where: "bearer", statics: {}, tags: ["ghoul"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, retainerLife: 3, effects: [] }],
  },
  {
    krcgId: 102286,
    name: "Aggressive Corpse",
    requiresClan: ["Hecata"],
    cardType: "ally",
    bloodCost: 2,
    ally: { life: 3, strength: 2, bleed: 0 },
    rush: { targets: "minion" },
    // All four clauses are live as of 2026-09-03. The three below were
    // written off as "moot for now" when this card shipped — and the note
    // went stale without anyone re-reading it, which is precisely the rot
    // docs/partial-support.md exists to prevent. The audit found it:
    //   - "cannot be the target of directed actions requiring [dom]/[pre]"
    //     was REACHABLE — Entrancement superior ([PRE]) steals an ally,
    //     and this is an ally, so it could be stolen by a card that says
    //     it cannot be;
    //   - `undodgeable` has existed since the last-combat wave (Dust Up);
    //   - `cannotGainLife` has existed since the wraith/zombie wave and
    //     Rotting Behemoth already uses it.
    // docs/library-audit.md §2
    permanent: {
      where: "bearer",
      statics: {
        untargetableByDisciplines: ["dom", "pre"],
        strikesUndodgeable: true,
        cannotGainLife: true,
      },
      tags: ["zombie"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 102324,
    name: "Freakish Conglomeration",
    cardType: "ally",
    bloodCost: 2,
    ally: { life: 3, strength: 3, bleed: 1 },
    rush: { targets: "minion" },
    permanent: { where: "bearer", statics: {}, tags: ["zombie"] },
    usable: [],
    modes: [
      { level: "basic", discipline: ["obl", "tha"], effects: [] },
      { level: "superior", discipline: ["obl", "tha"], ally: { life: 4 }, effects: [] },
    ],
  },
  {
    krcgId: 102144,
    name: "War Ghoul",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    requiresClan: ["Tzimisce"],
    ally: { life: 5, strength: 4, bleed: 0 },
    rush: { targets: "vampire" },
    permanent: { where: "bearer", statics: {}, tags: ["ghoul"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- The Vozhd (docs/vozhd-allies-design.md). Four printings of one
  //     card: a unique 5-life Tzimisce ghoul that eats one of your own
  //     minions on arrival, rushes as a Ⓓ action, and has one clause of
  //     its own.
  {
    // "Unique ghoul with 5 life. 3 strength, 0 bleed. After this ally
    // enters play, burn an ally or retainer you control. It can strike: 3R
    // damage. It can enter combat with a minion as a Ⓓ action. During your
    // unlock phase, you can discard an ally or retainer card to add 2 life
    // to this ally."
    krcgId: 102267,
    name: "The Vozhd of Sofia",
    requiresClan: ["Tzimisce"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    ally: {
      life: 5,
      strength: 3,
      bleed: 0,
      enterPlayBurn: { kinds: ["ally", "retainer"] },
      strike: { damage: 3, ranged: true },
    },
    rush: { targets: "minion" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      allyAbilities: {
        unlockDiscardForLife: { life: 2, cardTypes: ["ally", "retainer"] },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique ghoul with 5 life. 4 strength, 0 bleed. After this ally
    // enters play, burn an ally or retainer you control. This ally can
    // enter combat with a vampire as a Ⓓ action. This ally can prevent 1
    // damage each round of combat. During combat, this ally can burn 1
    // life to cancel a strike card as it is played by the opposing minion,
    // and its cost is not paid (the minion chooses a strike again)."
    krcgId: 102363,
    name: "The Vozhd of Gravesend",
    requiresClan: ["Tzimisce"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 4,
    unique: true,
    ally: { life: 5, strength: 4, bleed: 0, enterPlayBurn: { kinds: ["ally", "retainer"] } },
    rush: { targets: "vampire" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      allyAbilities: {
        preventPerRound: 1,
        cancelOpposingStrikeCard: { life: 1 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "…This ally can play cards requiring basic Animalism [ani] as a
    // vampire with capacity 5. During your unlock phase, this ally can
    // steal any amount of blood (becoming life) from a Tzimisce you
    // control, not to exceed its starting life."
    //
    // The "as a vampire" half is p. 11's Advanced Rules, and closes the
    // deferral CLAUDE.md carried since the allies/retainers wave: the
    // enumerators pick their player with `disciplinesOf`, never `kind`.
    // Its "capacity 5" coincides with its starting life, which is the
    // number `capacityOf` already returns (docs/vozhd-allies-design.md §3).
    krcgId: 102364,
    name: "The Vozhd of Juiz de Fora",
    requiresClan: ["Tzimisce"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    ally: {
      life: 5,
      strength: 4,
      bleed: 0,
      enterPlayBurn: { kinds: ["ally", "retainer"] },
      playsAsVampire: { ani: "basic" },
    },
    rush: { targets: "vampire" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      allyAbilities: { unlockSiphon: { clan: "Tzimisce", capped: true } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "…Once each combat, this ally can discard a card requiring Protean
    // [pro] to prevent 2 damage. During any other Methuselah's minion
    // phase, a Tzimisce you control can burn 1 blood to unlock this ally."
    krcgId: 102365,
    name: "The Vozhd of Szczecin",
    requiresClan: ["Tzimisce"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 4,
    unique: true,
    ally: { life: 5, strength: 4, bleed: 0, enterPlayBurn: { kinds: ["ally", "retainer"] } },
    rush: { targets: "vampire" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["ghoul"],
      allyAbilities: {
        preventByDiscard: { amount: 2, requiresDiscipline: ["pro"] },
        foreignPhaseUnlock: { clan: "Tzimisce", blood: 1 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique mortal with 2 life. 0 strength, 0 bleed. Vagabond Mystic can
    // lock to add 1 life to an ally you control who has fewer life than
    // its starting life. Vagabond Mystic cannot block vampires."
    krcgId: 102087,
    name: "Vagabond Mystic",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    ally: { life: 2, strength: 0, bleed: 0 },
    permanent: {
      where: "bearer",
      // One direction only: it may still block an ALLY, and may still be
      // blocked by anything (docs/cheap-tail-design.md §2).
      statics: { cannotBlockKind: "vampire" },
      tags: ["mortal"],
      allyAbilities: { lockToHealAlly: { life: 1 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Animal with 1 life. 0 strength, 0 bleed. [ani] This ally can burn 1
    // life to give a minion you control 1 press. During an action directed
    // at you (or a card you control), you can burn this ally if it is not
    // blocking to unlock a ready minion you control. [ANI] As above, but
    // this ally has 2 life and 1 strength."
    krcgId: 102065,
    name: "Underbridge Stray",
    cardType: "ally",
    bloodCost: 1,
    poolCost: 0,
    ally: { life: 1, strength: 0, bleed: 0 },
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["animal"],
      allyAbilities: { burnLifeForPress: { life: 1 }, burnToUnlock: true },
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", effects: [] },
      { level: "superior", discipline: "ani", ally: { life: 2, strength: 1 }, effects: [] },
    ],
  },
  {
    // "Mortal with 2 life. 0 strength, 0 bleed. This ally can strike: 1R
    // damage. This ally gets 1 optional maneuver each combat. This ally can
    // lock to give a Ravnos you control +1 stealth."
    krcgId: 102234,
    name: "City Star Taxi",
    requiresClan: ["Ravnos"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 3,
    ally: { life: 2, strength: 0, bleed: 0, strike: { damage: 1, ranged: true } },
    permanent: {
      where: "bearer",
      statics: { maneuverPerCombat: 1 },
      tags: ["mortal"],
      // "Lock to give a Ravnos you control +1 stealth" — `lockGrant`'s
      // clause, but that one is compiled inside the MASTER compiler and
      // never reaches an ally (docs/vozhd-allies-design.md §4).
      allyAbilities: { lockForStealth: { amount: 1, clan: "Ravnos" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- The crypt and the uncontrolled region
  //     (docs/crypt-and-uncontrolled-design.md). The last five buildable
  //     Masters; the other five are Path- or zombie-BLOCKED.
  {
    // "Unique location. You can lock this card and burn 1 pool or 1 blood
    // from a ready Tremere you control during your master phase to move a
    // Tremere from torpor to their controller's ready region."
    krcgId: 100329,
    name: "Chantry",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      torporRescue: { clan: "Tremere" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Move up to 3 blood from a ready vampire you control to a younger
    // vampire of the same clan in your uncontrolled region."
    //
    // A ONE-SHOT master with no `permanent` block: it does its work as it
    // resolves and goes to the ash heap. Giving it a card in play to hang
    // an ability off would over-serve it — the effect would recur every
    // master phase (§3).
    krcgId: 100860,
    name: "Grooming the Protégé",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "bloodToUncontrolledKin", max: 3 }],
      },
    ],
  },
  {
    // "Trifle. Put this card in play. You can use 1 transfer to draw 1
    // card from your crypt and then remove a crypt card in your
    // uncontrolled region from the game. You can use 4 transfers to burn
    // this card and gain 2 pool."
    krcgId: 102180,
    name: "Wider View",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    trifle: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Wider View"],
      transferAbilities: {
        cryptDraw: { transfers: 1 },
        cashOut: { transfers: 4, gainPool: 2 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- The positional combat cards (docs/positional-combat-design.md) ---
  //
  // Eight cards whose whole printed text is a press, a maneuver, a dodge or
  // an additional strike, at two levels. NO new primitive: this wave drains
  // vocabulary that waves 1–70 built, which is what makes it eight cards
  // rather than four.
  {
    // "[obf] Press. [OBF] Strike: dodge."
    krcgId: 100688,
    name: "Fade from View",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "press", continueOnly: false }] },
      { level: "superior", discipline: "obf", effects: [{ kind: "strikeDodge" }] },
    ],
  },
  {
    // "[pro] Press. [PRO] Maneuver."
    krcgId: 100838,
    name: "Gleam of Red Eyes",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "press", continueOnly: false }] },
      { level: "superior", discipline: "pro", effects: [{ kind: "maneuver" }] },
    ],
  },
  {
    // "[pro] Maneuver. [PRO] Press." — Gleam of Red Eyes with the levels the
    // other way round, which is exactly why they are in one wave: the pair
    // asserts that the MODE decides, not the card.
    krcgId: 100772,
    name: "Form of the Ghost",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "maneuver" }] },
      { level: "superior", discipline: "pro", effects: [{ kind: "press", continueOnly: false }] },
    ],
  },
  {
    // "[cel] Press. [CEL] Additional strike (limited)."
    krcgId: 101288,
    name: "Nimble Feet",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "press", continueOnly: false }] },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "additionalStrike", count: 1, limited: true }],
      },
    ],
  },
  {
    // "[obf] Press, ONLY USABLE TO END COMBAT. [OBF] Strike: dodge."
    krcgId: 101528,
    name: "Quick Exit",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        effects: [{ kind: "press", continueOnly: false, endOnly: true }],
      },
      { level: "superior", discipline: "obf", effects: [{ kind: "strikeDodge" }] },
    ],
  },
  {
    // "[aus] Press, only usable to end combat. [AUS] Strike: dodge."
    krcgId: 101558,
    name: "Read Intentions",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [{ kind: "press", continueOnly: false, endOnly: true }],
      },
      { level: "superior", discipline: "aus", effects: [{ kind: "strikeDodge" }] },
    ],
  },
  {
    // "[tha] Press, only usable to end combat. [THA] Maneuver."
    krcgId: 101246,
    name: "Movement of the Mind",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [{ kind: "press", continueOnly: false, endOnly: true }],
      },
      { level: "superior", discipline: "tha", effects: [{ kind: "maneuver" }] },
    ],
  },
  {
    // "[pro] Maneuver OR press. [PRO] Maneuver, with an optional press."
    //
    // "Or" is two VARIANTS of the basic mode — the same shape Indomitability
    // uses — so the choice is in the option list rather than in a frame.
    krcgId: 100558,
    name: "Dissolution",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "maneuver" }] },
      {
        level: "basic",
        discipline: "pro",
        variant: "press",
        effects: [{ kind: "press", continueOnly: false }],
      },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "maneuver" }, { kind: "grantPress" }],
      },
    ],
  },

  // --- The armour cards (docs/armour-design.md) ---
  // Five [for] cards about TAKING damage. Four are existing prevention
  // vocabulary; the fifth (Skin of Night) converts aggravated to normal,
  // which is the wave's one new primitive — and a ruling on Resilience
  // makes the two interact in a way neither card states alone (§3).
  {
    // "[for] Prevent 1 damage. [FOR] Prevent 2 damage."
    krcgId: 101791,
    name: "Skin of Rock",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [{ kind: "prevent", base: 1, perBloodX: false }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "prevent", base: 2, perBloodX: false }],
      },
    ],
  },
  {
    // "[for] Prevent 1 damage. [FOR] Prevent 3 non-aggravated damage."
    //
    // The superior is WEAKER against aggravated damage than the basic is —
    // the reason the mode list is not ordered by strength, and the reason
    // the basic stays offered when the superior is gated out (§2).
    krcgId: 101608,
    name: "Resilience",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [{ kind: "prevent", base: 1, perBloodX: false }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "prevent", base: 3, perBloodX: false, nonAggravated: true }],
      },
    ],
  },
  {
    // "[for] Prevent all damage from the opponent's strike. [FOR] As
    //  above, and prevent all damage from the opponent's strikes for the
    //  remainder of this round."
    //
    // The superior is exactly Rolling with the Punches' superior, whose
    // round-scoped prevention already covers the strike being resolved —
    // so "as above, AND" needs no second effect. The 1 blood is the
    // card's own cost, not the extra some of these charge.
    krcgId: 101792,
    name: "Skin of Steel",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "for", effects: [{ kind: "preventAll" }] },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "preventAllThisRound", bloodCost: 0 }],
      },
    ],
  },
  {
    // "[for] Prevent 1 damage. [FOR] Maneuver, and this vampire can
    //  prevent 1 damage later this round."
    //
    // The two modes are played in DIFFERENT windows — the basic at damage
    // resolution, the superior at the range step, because a maneuver is a
    // range-step play and the prevention it grants is a credit for later
    // (the Obedient Flesh shape).
    krcgId: 102071,
    name: "Unflinching Persistence",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [{ kind: "prevent", base: 1, perBloodX: false }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "maneuver" }, { kind: "combatCredits", prevent: 1 }],
      },
    ],
  },
  {
    // "[for] This vampire treats aggravated damage as normal damage for
    //  the remainder of this round. [FOR] As above, and prevent 1 damage."
    krcgId: 101790,
    name: "Skin of Night",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        effects: [{ kind: "treatAggravatedAsNormal" }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [
          { kind: "treatAggravatedAsNormal" },
          { kind: "prevent", base: 1, perBloodX: false },
        ],
      },
    ],
  },

  // --- New vampires (docs/new-vampires-design.md) ---
  // Four actions whose card becomes a vampire — `becomesVampire`, which Waters
  // of Duat and Childe of the Revolution built. They differ in the knobs worth
  // asserting against each other: whose sect, whether it may act, how much
  // blood it is given, and where its Discipline master may come from.
  {
    // "+1 stealth action. Requires a non-sterile vampire. Put this card in
    //  play. It becomes a 1-capacity non-unique vampire of the same clan and
    //  sect as the acting vampire, and must hunt this turn."
    //
    // "Must hunt this turn" is not a clause: it arrives at 0 blood, and a
    // ready vampire with no blood must hunt (p. 21).
    krcgId: 100633,
    name: "The Embrace",
    cardType: "action",
    bloodCost: 2,
    requiresNonSterile: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "becomesVampire", capacity: 1, clanFromActor: true, sectFromActor: true },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a non-sterile prince or justicar. Put this
    //  card in play. It becomes a 1-capacity (non-unique) Camarilla vampire of
    //  the same clan as the acting vampire and cannot perform actions this
    //  turn. You can search your library (shuffle afterward), hand and/or ash
    //  heap for a Discipline master card and put it on this new vampire. Move
    //  up to 2 blood from the acting vampire to this new vampire."
    krcgId: 101973,
    name: "Third Tradition: Progeny",
    cardType: "action",
    bloodCost: 1,
    requiresTitle: ["prince", "justicar"],
    requiresNonSterile: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "becomesVampire",
            capacity: 1,
            clanFromActor: true,
            sect: "camarilla",
            cannotActThisTurn: true,
            searchDisciplineMaster: true,
            bloodFromActor: 2,
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a ready non-sterile archbishop, priscus,
    //  cardinal or regent. Put this card in play. It becomes a 1-capacity
    //  (non-unique) Sabbat vampire of the same clan as the acting vampire, and
    //  cannot perform actions this turn. You can search your library (shuffle
    //  afterward), hand, and/or ash heap for a master Discipline card and put
    //  it on this new vampire. Move up to 1 blood from the acting vampire to
    //  this new vampire."
    //
    // Third Tradition's Sabbat twin: the same sentences, "up to 1" blood
    // where Progeny gives "up to 2".
    krcgId: 100441,
    name: "Creation Rites",
    cardType: "action",
    bloodCost: 1,
    requiresTitle: ["archbishop", "priscus", "cardinal", "regent"],
    requiresNonSterile: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "becomesVampire",
            capacity: 1,
            clanFromActor: true,
            sect: "sabbat",
            cannotActThisTurn: true,
            searchDisciplineMaster: true,
            bloodFromActor: 1,
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a non-sterile Ravnos with capacity 5 or
    //  more. Put this card in play; it becomes a 2-capacity (non-unique) Ravnos
    //  of the same sect as the acting Ravnos with basic Chimerstry [chi], and
    //  must hunt this turn. You can put a master Discipline card from your hand
    //  on this new vampire."
    //
    // The Ravnos icon on an ACTION card is a requirement (p. 10). "From your
    // hand" only — so, unlike the searches, no library shuffle (§5).
    krcgId: 102046,
    name: "Tumnimos",
    cardType: "action",
    bloodCost: 2,
    requiresClan: ["Ravnos"],
    requiresCapacity: 5,
    requiresNonSterile: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "becomesVampire",
            capacity: 2,
            clan: "Ravnos",
            sectFromActor: true,
            disciplines: { chi: "basic" },
            disciplineMasterFromHand: true,
          },
        ],
      },
    ],
  },

  // --- Stores you fill yourself (docs/stores-you-fill-design.md) ---
  // Two locations you build up and then spend — on blood, or on buying a
  // vampire — and the tax on every hunting ground your neighbours hold, which
  // the first of them is.
  {
    // "Master: unique location. Hunting ground. Lock during your master phase
    //  to move a blood from the blood bank to this card. Lock during your
    //  unlock phase to move 1 blood from this card to your pool or to a ready
    //  vampire you control. A vampire can gain blood from only one hunting
    //  ground card each turn."
    //
    // A hunting ground by TAG only: it has no "a vampire gains 1 blood" grant
    // of its own, but it counts for Arcanum Chapterhouse and Poacher's, and its
    // blood to a vampire obeys the one-ground rule.
    krcgId: 101980,
    name: "Threestar Cab Company",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround"],
      bloodStore: {
        offers: [
          { window: "master", locks: true, kind: "bankToCard", amount: 1 },
          { window: "unlock", locks: true, kind: "cardToPool", amount: 1 },
          { window: "unlock", locks: true, kind: "cardToVampire", amount: 1 },
        ],
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. During your master phase, you can move 1 counter from
    //  your pool to this card. Lock and burn X counters from this card during
    //  your influence phase to steal a vampire controlled by your prey with
    //  capacity less than X. Any vampire can burn this card as a Ⓓ action."
    //
    // The Ministry icon is on a MASTER, so it is not a requirement (p. 10).
    krcgId: 100848,
    name: "Grand Temple of Set",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      bloodStore: {
        offers: [
          { window: "master", kind: "poolToCard", amount: 1 },
          { window: "influence", locks: true, kind: "burnToSteal" },
        ],
      },
      vulnerableTo: { who: { kind: "vampire" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. Each of your predator and prey burns 1 pool
    //  during his or her unlock phase for each Hunting Ground he or she
    //  controls. Any minion may burn this card as a Ⓓ action."
    krcgId: 100082,
    name: "Arcanum Chapterhouse, Alexandria",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      unlockDrain: { whose: "predatorOrPrey", amount: 1, perHuntingGround: true },
      vulnerableTo: { who: {} },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- The investments (docs/investments-design.md) ---
  // Pool paid in advance and drawn back one master action at a time. Every one
  // carries the `investment` tag, which is what Wall Street Night — in the pool
  // since before any investment was — has been waiting to read.
  {
    // "Master. Investment. Put this card in play and move 5 blood from the
    //  blood bank to this card. You may use a master phase action to move 1
    //  blood from this card to your pool. Burn this card when all blood has
    //  been removed."
    krcgId: 101502,
    name: "Protracted Investment",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["investment"],
      bloodStore: {
        start: 5,
        offers: [{ window: "master", usesMasterAction: true, kind: "cardToPool", amount: 1 }],
        burnWhenEmpty: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Investment. Put this card in play and move 3 blood from the
    //  blood bank to this card. You may use a master phase action to move 1
    //  blood from this card to your blood pool. Burn this card when the last
    //  blood counter on it is removed."
    //
    // Protracted Investment's twin: 3 for 1 against 5 for 2. "When the last
    // blood counter is removed" and "when all blood has been removed" are the
    // one `burnWhenEmpty` rule (the New York note on the field).
    krcgId: 101769,
    name: "Short-Term Investment",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["investment"],
      bloodStore: {
        start: 3,
        offers: [{ window: "master", usesMasterAction: true, kind: "cardToPool", amount: 1 }],
        burnWhenEmpty: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique master. Put this card in play with X blood where X is the number
    //  of Methuselahs in the game. You may use a master phase action to move 1
    //  blood from this card to your pool. Burn this card if it has no counters."
    //
    // Not printed "Investment": it pays out like one but carries no such type,
    // so Wall Street Night cannot raid it — the negative space of the tag.
    krcgId: 101802,
    name: "Slave Auction",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      bloodStore: {
        start: { perMethuselah: true },
        offers: [{ window: "master", usesMasterAction: true, kind: "cardToPool", amount: 1 }],
        burnWhenEmpty: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Hunting-ground variants (docs/hunting-ground-variants-design.md) ---
  // Three hunting grounds that each bend a different part of the p. 21 rule:
  // WHO it feeds (the two oldest), WHO may use it (a rival, for rent), and HOW
  // MANY times (as many as the other seats have grounds).
  {
    // "Master: unique location. Requires a ready cardinal or regent. Hunting
    //  ground. During your unlock phase, you may move 1 blood from the blood
    //  bank to each of the two oldest ready vampires you control. A vampire
    //  can gain blood from only one hunting ground card each turn."
    krcgId: 100871,
    name: "Gurchon Hall",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    requiresControlledTitle: ["cardinal", "regent"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround"],
      huntingGround: { amount: 1, twoOldest: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. Hunting ground. During your unlock phase, you
    //  may move 1 blood from the blood bank to a ready vampire you control.
    //  Any other Methuselah may give you a pool during his or her unlock phase
    //  to lock this card to move 1 blood from the blood bank to a ready
    //  vampire he or she controls. A vampire can gain blood from only one
    //  hunting ground card each turn."
    krcgId: 101060,
    name: "Kingston Penitentiary, Ontario",
    cardType: "master",
    bloodCost: 0,
    poolCost: 4,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround"],
      huntingGround: { amount: 1, rentForPool: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Location. Hunting ground. Derivative. During your unlock phase,
    //  choose up to X ready anarchs you control who each gain 1 blood, where X
    //  is the number of non-derivative hunting grounds controlled by other
    //  Methuselahs. A vampire can gain blood from only one hunting ground card
    //  each turn."
    //
    // "Derivative" is a TAG the count reads — a Poacher's never counts another
    // Poacher's, so two players cannot feed each other's poaching.
    krcgId: 101404,
    name: "Poacher's Hunting Ground",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround", "derivative"],
      huntingGround: { amount: 1, sect: "anarch", allowanceFromOthersGrounds: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- In this referendum (docs/in-this-referendum-design.md) ---
  // Political actions whose OWN referendum changes who votes and how much.
  // Praxis Seizure: Istanbul rides the Praxis factory; Investiture's title
  // grant is the bespoke `titleGrant` the Justicars use.
  {
    // "Requires an Anarch.
    //  Choose one or more Methuselahs. Successful referendum means each chosen
    //  Methuselah burns 1 pool, plus 3 additional pool if they control a ready
    //  titled vampire. In this referendum, each priscus gets -1 ballot, each
    //  non-priscus titled vampire gets -1 vote, and burning the Edge is worth
    //  1 additional vote."
    //
    // The two title clauses are ONE rule in this engine: a priscus's ballot is
    // counted through the vote machinery (docs/ballots-design.md), so every
    // titled vampire's count simply drops by one (§3).
    krcgId: 100605,
    name: "Eat the Rich",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["anarch"],
    referendumRiders: { titledVoteDelta: -1, edgeVoteBonus: 1 },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refChooseSeatsBurn", base: 1, titledBonus: { extra: 3 } }],
      },
    ],
  },
  {
    // "Requires a cardinal or regent. Title.
    //  In this referendum, each ready cardinal gets one additional vote.
    //  Choose a Sabbat vampire. If this referendum is successful, put this card
    //  on the chosen vampire to represent the Sabbat title of priscus. Camarilla
    //  vampires cannot cast votes or ballots during this referendum."
    //
    // NOT unique: "the Sabbat title of priscus" names no city and claims no
    // uniqueness, unlike the Justicars. The grant itself is `titleGrant`
    // (below, beside the Justicars' handlers).
    krcgId: 101003,
    name: "Investiture",
    cardType: "politicalAction",
    bloodCost: 0,
    referendumEffect: "other",
    requiresTitle: ["cardinal", "regent"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Stealable locations (docs/stealable-locations-design.md) ---
  // Two locations whose own text invites theft, and the action that steals any
  // cheap location. The cost filter on the thief is what separates them: both
  // locations are FREE, so New Management can take either — and the pool's
  // expensive locations are exactly what it cannot.
  {
    // "Do not replace until after this action.
    //  Ⓓ Take control of a location that is free or costs 1 blood or pool."
    //
    // Directed at the location's CONTROLLER, who alone may block (p. 25) —
    // the permanent-target shape. The cost is the PRINTED one, pool or blood.
    krcgId: 101280,
    name: "New Management",
    cardType: "action",
    bloodCost: 0,
    delayedReplace: "afterAction",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionOnPermanent", what: "location", outcome: "steal", maxCost: 1 },
        ],
      },
    ],
  },
  {
    // "Unique location.
    //  You can lock this location to reduce the cost of an action card a
    //  vampire you control plays by 1 blood (this location is not locked if
    //  that card is canceled as it is played). Vampires can steal this location
    //  as a Ⓓ action."
    //
    // A cost source that pays from NOWHERE (`flat`), where every other one pays
    // from counters. The parenthetical asks for nothing: an action card's cost
    // is paid at RESOLUTION (p. 27), so a card canceled as it is played never
    // reaches the spend, and the location is never locked (§2).
    krcgId: 101110,
    name: "The Line",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      costSource: { pays: ["blood"], for: "action", locks: true, flat: 1 },
      vulnerableTo: { who: { kind: "vampire" }, outcome: "steal" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location.
    //  You can lock this location to lock a Toreador. If you control the
    //  Prince of Paris, you can lock this location to lock a minion. Minions
    //  can steal this location as a Ⓓ action."
    //
    // "MINIONS can steal" where The Line says "VAMPIRES": an ally may take this
    // one and not the other, which is the pair's negative space. The Toreador
    // icon is on a MASTER, so it is not a requirement (p. 10's rule is about
    // minion cards).
    krcgId: 101127,
    name: "The Louvre, Paris",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockToLockMinion: {
        clan: "Toreador",
        anyMinionIfTitle: { title: "prince", city: "Paris" },
      },
      vulnerableTo: { who: {}, outcome: "steal" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Borrowed minions (docs/borrowed-minions-design.md) ---
  // Three masters that take a minion off another Methuselah. One mechanism, and
  // the family differs along two axes worth asserting against each other: HOW
  // LONG the loan runs, and WHO can be taken.
  {
    // "Master.
    //  Take control of an ally controlled by another Methuselah until the end of
    //  your turn."
    //
    // The shortest loan in the family: one turn's use of somebody else's ally,
    // which goes home with everything on it (p. 16).
    krcgId: 100096,
    name: "The Art of Love",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "takeControlOfMinion", who: { kind: "ally" }, until: "endOfTurn" }],
      },
    ],
  },
  {
    // "Master.
    //  Take control of a ready Malkavian that another Methuselah controls until
    //  your next unlock phase."
    //
    // A WHOLE TURN LONGER than The Art of Love: you act with the Malkavian this
    // turn and hand it back on the way into your next one, so its own controller
    // loses a whole turn of it rather than the tail of one.
    krcgId: 101150,
    name: "Malkavian Dementia",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "takeControlOfMinion",
            who: { kind: "vampire", clan: "Malkavian", ready: true },
            until: "borrowerUnlock",
          },
        ],
      },
    ],
  },
  {
    // "Master.
    //  Take control of a minion controlled by a Methuselah with 3 or fewer pool.
    //  Not usable to take control of a vampire with capacity 7 or more. Only one
    //  From a Sinking Ship can be played in a game."
    //
    // Not a loan at all — the theft in the family, and the reason the duration
    // is a named value on every card rather than a default. Its price is the
    // condition: the victim must already be nearly dead.
    krcgId: 100793,
    name: "From a Sinking Ship",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    oncePerGameByName: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "takeControlOfMinion",
            who: { controllerMaxPool: 3, maxCapacity: 6 },
            until: "permanent",
          },
        ],
      },
    ],
  },

  // --- Once in a game (docs/once-in-a-game-design.md) ---
  // Four political actions that name a VAMPIRE and pay out from what that
  // vampire IS, in two pairs of twins. Each pair differs in exactly one thing,
  // which is the thing a reader gets backwards: whose capacity is read, and
  // which sect is named.
  {
    // "Only one Ancient Influence can be played or called in a game.
    //  Successful referendum means each Methuselah can choose a ready vampire
    //  they control. Each Methuselah gains pool equal to their chosen vampire's
    //  capacity, then burns 5 pool."
    //
    // Gains from your OWN vampire and pays a flat toll: a table of elders all
    // profit, and a table of neonates all bleed.
    krcgId: 100064,
    name: "Ancient Influence",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    oncePerGameByName: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refEachSeatChoosesVampire",
            gain: { capacityOfChosen: "own" },
            burn: { flat: 5 },
          },
        ],
      },
    ],
  },
  {
    // "Only one Reins of Power can be played or called in a game.
    //  Successful referendum means each Methuselah can choose a ready vampire
    //  they control. Each Methuselah gains 6 pool, then burns pool equal to the
    //  capacity of their predator's chosen vampire."
    //
    // The mirror: the flat amount is the GAIN, and the charge is read off
    // somebody else's board — your predator's, so the vampire you choose prices
    // your PREY, never you.
    krcgId: 101591,
    name: "Reins of Power",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    oncePerGameByName: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refEachSeatChoosesVampire",
            gain: { flat: 6 },
            burn: { capacityOfChosen: "predator" },
          },
        ],
      },
    ],
  },
  {
    // "Requires a Camarilla vampire.
    //  Choose a Camarilla vampire. Successful referendum means that for the
    //  remainder of the game, any vampire attempting to block that vampire
    //  burns 1 blood."
    //
    // Archon's block toll without Archon's rush grant or its blood-hunt
    // immunity — the same `blockToll` static, put on the chosen vampire by the
    // same `refAttachToChosen`.
    krcgId: 100284,
    name: "Camarilla Exemplary",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["camarilla"],
    permanent: {
      where: "bearer",
      statics: { blockToll: { amount: 1, payWith: "blood" } },
      tags: ["Camarilla Exemplary"],
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refAttachToChosen", who: { sect: "camarilla" } }],
      },
    ],
  },
  {
    // "Requires a ready Sabbat vampire.
    //  Choose a ready Sabbat vampire. Successful referendum means that for the
    //  remainder of the game, any vampire attempting to block the chosen
    //  vampire burns 1 blood."
    //
    // The twin, one sect over. Printed as two cards because a Camarilla
    // referendum and a Sabbat one are different tables; to the engine the only
    // difference is the filter, which is why they are asserted against each
    // other rather than one at a time.
    krcgId: 101667,
    name: "Sabbat Priest",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["sabbat"],
    permanent: {
      where: "bearer",
      statics: { blockToll: { amount: 1, payWith: "blood" } },
      tags: ["Sabbat Priest"],
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refAttachToChosen", who: { sect: "sabbat" } }],
      },
    ],
  },

  // --- The blood hunt (docs/blood-hunt-answers-design.md) ---
  // Three cards on one referendum: this one tilts the VOTE, and the two
  // bespoke handlers beside Sudden Reversal answer the VERDICT.
  {
    // "Unique Master.
    //  Put this card on any ready vampire. This vampire gets +1 stealth when
    //  attempting to commit diablerie. This vampire may not cast votes or
    //  ballots during a referendum to call a blood hunt on this vampire."
    //
    // Both clauses help the bearer's OWNER at one moment and hurt them at
    // another, which is why it goes on "any ready vampire": it is as much a
    // weapon to hand an opponent's diablerist as a gift to your own.
    krcgId: 100946,
    name: "The Hunt Club",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {
        cannotCastVotesInOwnBloodHunt: true,
        // "+1 stealth when attempting to commit diablerie" — the existing
        // conditional, the same one Depravity uses. Conditionals live INSIDE
        // `statics`, not beside it.
        conditional: [{ stealth: 1, actionKinds: ["diablerize"] }],
      },
      tags: ["The Hunt Club"],
      // "Put this card on ANY ready vampire" — including another
      // Methuselah's, and the card still answers to whoever played it (p. 16).
      attach: { scope: "any", kind: "vampire" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- The hunt payout (docs/hunt-payouts-design.md) ---
  // Four cards that all put one more blood on a successful hunt, and differ in
  // everything else: WHO pays (a lock, a card slot, a card in play), WHEN the
  // payer commits (announcement or resolution), WHOSE hunt it is, and how much.
  // The hunt is the one built-in action nothing in the pool bent until now.
  {
    // "Master: unique location. Requires a ready anarch.
    //  Lock when an anarch announces a hunting action. If that action is
    //  successful, the anarch gains an additional blood."
    //
    // "LOCK WHEN … ANNOUNCES": the lock is spent before anyone decides whether
    // to block, so a blocked hunt costs the location for nothing. That is the
    // card's price and the reason it is free (§2).
    krcgId: 100938,
    name: "Hospital Food",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresControlledSect: ["anarch"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      huntBlood: { amount: 1, when: "announce", sect: "anarch" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location.
    //  Lock to give a vampire who successfully hunts an additional blood from
    //  the blood bank. (Ignore excess blood.)"
    //
    // The control for Hospital Food: same blood, same lock, but bought AFTER
    // the hunt has succeeded, so it is never wasted — which is what the 2 pool
    // buys. "(Ignore excess blood.)" is a parenthetical DESCRIBING p. 6 rather
    // than asking for anything: excess always drains to the bank (§2).
    krcgId: 100968,
    name: "Inbase Discotek, Frankfurt",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      huntBlood: { amount: 1, when: "success" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Only one Festivo dello Estinto can be played in a game.
    //  Put this card in play. Sabbat vampires get -1 stealth during hunt
    //  actions. Sabbat vampires successfully hunting gain enough blood from the
    //  blood bank to reach full capacity. During your unlock phase, burn this
    //  card."
    //
    // A GLOBAL aura, not "you control": it feeds every Sabbat vampire at the
    // table and makes every one of them easier to block, including the player's
    // own. One turn of it, then it burns itself (§3).
    krcgId: 100723,
    name: "Festivo dello Estinto",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    oncePerGameByName: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Festivo dello Estinto"],
      aura: { scope: "global", sect: "sabbat", huntStealth: -1, huntFill: true },
      burnAtControllerUnlock: true,
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action. Requires a Sabbat vampire.
    //  Put this card on this vampire. Once each turn, when this vampire
    //  successfully hunts, they gain 1 additional blood. A vampire can have
    //  only one Harvest Rites."
    //
    // The only one of the four that is ATTACHED, and so the only one that could
    // not work at all: `onHuntSuccess` was dispatched over seat permanents
    // alone (§5).
    krcgId: 100889,
    name: "Harvest Rites",
    cardType: "action",
    bloodCost: 1,
    requiresSect: ["sabbat"],
    permanent: { where: "bearer", statics: {}, tags: ["Harvest Rites"], exclusiveKey: "Harvest Rites" },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "attachSelf", huntBonusBlood: { amount: 1, oncePerTurn: true } },
        ],
      },
    ],
  },

  // --- Choosing a minion (docs/choosing-a-minion-design.md) ---
  // Three directed actions that each pick a minion at announcement. The payoffs
  // differ (unlock, lock, damage) but so do the FILTERS, and the filter is the
  // part worth asserting: younger-or-ally, predator-or-prey, and ready.
  {
    // "+1 stealth action. [aus] Unlock a younger vampire or an ally. [AUS]
    //  Unlock a vampire."
    krcgId: 101476,
    name: "Precognizant Mobility",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [
          { kind: "actionStealth", amount: 1 },
          // No Ⓓ on this card: unlocking someone else's vampire does not aim
          // the action at them (§5).
          { kind: "actionUnlockMinion", scope: "youngerOrAlly", directed: false },
        ],
      },
      {
        level: "superior",
        discipline: "aus",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionUnlockMinion", scope: "anyVampire", directed: false },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. [cel] Draw 5 cards. Discard down to your hand size
    //  afterward. [CEL] Ⓓ Lock a minion controlled by your predator or prey."
    //
    // The two modes have nothing in common but the card: one refills a hand,
    // the other is the family's mirror image — a LOCK rather than an unlock (§3).
    krcgId: 100560,
    name: "Distraction",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionDrawThenDiscard", count: 5 },
        ],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [
          { kind: "actionStealth", amount: 1 },
          // Ⓓ — directed at the named minion's controller, who alone may block.
          { kind: "actionLockMinion", scope: "predatorOrPrey", directed: true },
        ],
      },
    ],
  },
  {
    // "[pot] Ⓓ Inflict 1 unpreventable damage on a ready minion. [POT] Ⓓ
    //  Inflict 2 unpreventable damage on a ready minion."
    //
    // No stealth bonus, and the only difference between the modes is the
    // number — so this is the family's control for the TARGETING itself (§4).
    krcgId: 100937,
    name: "Horseshoes",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "actionDamageMinion", amount: 1, directed: true }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [{ kind: "actionDamageMinion", amount: 2, directed: true }],
      },
    ],
  },

  // --- Bleed payoffs (docs/bleed-payoffs-design.md) ---
  // Three directed BLEED actions whose superior changes what the bleed buys:
  // pool, cards, or an unlock. Two of them have the identical basic, which is
  // the control that makes a wrong bonus visible.
  {
    // "[pre] Ⓓ Bleed with +2 bleed. [PRE] As above, and gain 1 pool if the
    //  bleed is successful (for 1 or more)."
    krcgId: 101089,
    name: "Legal Manipulations",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "actionBleed", bonus: 2 }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionBleed", bonus: 2 },
          { kind: "poolGainOnBleedSuccess", amount: 1 },
        ],
      },
    ],
  },
  {
    // "[pre] Ⓓ Bleed with +2 bleed. [PRE] Each of your unlocked vampires gains
    //  1 blood from the blood bank."
    //
    // The pair with Legal Manipulations: the SAME basic, and a superior that is
    // not a bleed at all — so the two superiors are worth asserting against
    // each other as well as against their own basics (§4).
    krcgId: 101193,
    name: "Media Influence",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "actionBleed", bonus: 2 }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [{ kind: "eachUnlockedVampireGainsBlood", amount: 1 }],
      },
    ],
  },
  {
    // "[cel] Ⓓ Bleed. If the bleed is successful, draw two cards (discard
    //  afterward). [CEL] Ⓓ Bleed. If the bleed is successful, this vampire
    //  unlocks."
    //
    // A plain bleed both ways — no bonus — so what the modes differ in is only
    // the payoff. The superior reuses the existing `ifSuccessful` unlock (§3).
    krcgId: 100752,
    name: "Flurry of Action",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [
          { kind: "actionBleed", bonus: 0 },
          { kind: "drawOnBleedSuccess", count: 2 },
        ],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [
          { kind: "actionBleed", bonus: 0 },
          { kind: "unlockOnBleedSuccess" },
        ],
      },
    ],
  },

  // --- Reading the outcome (docs/reading-the-outcome-design.md) ---
  // Three cards played AFTER an action resolves, each gating on how it went:
  // a bleed that succeeded (from both sides of the table) and an action that
  // failed. The window exists; what each card adds is the condition.
  {
    // "Only usable when this acting vampire successfully bleeds a Methuselah.
    //  Remove the top card of that Methuselah's crypt from the game."
    krcgId: 100987,
    name: "Innocent Bystander",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["afterResolutionByActor", "ifBleedSucceeded"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "removeTopOfTargetCrypt" }],
      },
    ],
  },
  {
    // "[aus] This reacting vampire gets +1 intercept. [AUS] Only usable if a
    //  minion controlled by your predator successfully bleeds you. Your
    //  predator burns 1 pool."
    //
    // The mirror of Innocent Bystander: the same successful bleed, read from
    // the VICTIM's side. Its superior does NOT print "three or more
    // Methuselahs remain", which is what forced that clause out of
    // `predatorBleedingYou` into its own rule (§2).
    krcgId: 100272,
    name: "Burnt Offerings",
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [{ kind: "modifyIntercept", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "aus",
        usable: ["afterResolutionByTarget", "predatorBleedingYou", "ifBleedSucceeded"],
        effects: [{ kind: "burnActingSeatPool", amount: 1 }],
      },
    ],
  },
  {
    // "Only usable after resolution of an unsuccessful action. [cel] Unlock
    //  this vampire at the end of the turn. [CEL] Unlock this vampire."
    //
    // The two modes are the same payoff on two clocks. "Unsuccessful" excludes
    // a FIZZLE, which resolves unblocked [ANK 20220218] — and that falls out of
    // the engine's own `resolvedSuccess` rather than needing a second flag (§4).
    krcgId: 102205,
    name: "Zephyr",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["afterResolutionByActor", "ifActionFailed"],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [{ kind: "unlockActorAtEndOfTurn" }],
      },
      { level: "superior", discipline: "cel", effects: [{ kind: "unlockActor" }] },
    ],
  },

  // --- Conditional reactions (docs/conditional-reactions-design.md) ---
  {
    // "[for] Only usable during an action directed at you (or a card you
    //  control). +1 intercept. [FOR] Reduce a bleed against you by 1."
    krcgId: 101864,
    name: "Steadfastness",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        usable: ["actionDirectedAtYou"],
        effects: [{ kind: "modifyIntercept", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "for",
        effects: [{ kind: "modifyBleed", amount: -1, limited: false }],
      },
    ],
  },
  {
    // "Do not replace until after the current turn. [pro] +1 intercept, only
    //  usable during a directed action. [PRO] +1 intercept."
    krcgId: 101824,
    name: "Sonar",
    cardType: "reaction",
    bloodCost: 0,
    delayedReplace: "turn",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pro",
        usable: ["actionDirectedAtYou"],
        effects: [{ kind: "modifyIntercept", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "modifyIntercept", amount: 1 }],
      },
    ],
  },
  {
    // "Only usable during a referendum. [pre] This reacting vampire gains 2
    //  votes. [PRE] This reacting vampire gains 4 votes."
    krcgId: 100586,
    name: "Dread Gaze",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "modifyVotes", amount: 2 }] },
      { level: "superior", discipline: "pre", effects: [{ kind: "modifyVotes", amount: 4 }] },
    ],
  },

  // --- Avoiding the block (docs/avoiding-the-block-design.md) ---
  {
    // "+2 stealth. Not usable if any non-mandatory actions have been performed
    //  this turn."
    krcgId: 102059,
    name: "Uncontrolled Impulse",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["onlyIfNoActionsYet"],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "modifyStealth", amount: 2 }] },
    ],
  },
  {
    // "Flip a coin. If it is heads, this action is unblockable. If it is tails,
    //  this vampire takes 1 unpreventable environmental damage."
    krcgId: 102140,
    name: "Walk through Arcadia",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "coinFlipUnblockable", tailsDamage: 1 }],
      },
    ],
  },
  {
    // "Only usable when this vampire is blocked. [pro] Unlock the blocking
    //  minion. This action is not blocked, and it is now unblockable."
    krcgId: 100936,
    name: "Horrific Countenance",
    cardType: "actionModifier",
    bloodCost: 4,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pro",
        effects: [
          {
            kind: "cancelBlockCombat",
            outcome: "continueAction",
            unlockBlocker: true,
            thenUnblockable: true,
          },
        ],
      },
    ],
  },

  // --- After-combat payoffs (docs/after-combat-payoffs-design.md) ---
  {
    // "[ani] Strike: 2R damage. [ANI] Strike: combat ends."
    krcgId: 100748,
    name: "Flesh Bond",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "strikeDamage", amount: 2, ranged: true, aggravated: false }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
    ],
  },
  {
    // "Strike: combat ends. Only usable if this vampire has more blood than the
    //  opposing vampire. Opposing vampire gains 1 blood (even at long range)."
    krcgId: 101204,
    name: "Mercy for the Weak",
    cardType: "combat",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["onlyIfMoreBloodThanFoe"],
        effects: [
          { kind: "strikeCombatEnds", unlockSelf: false },
          { kind: "afterCombatEnds", gainBloodOpposing: 1 },
        ],
      },
    ],
  },
  {
    // "[cel] Additional strike (limited). [CEL] Strike: combat ends. If this
    //  vampire was blocked while performing an action, the action continues as
    //  if unblocked."
    krcgId: 101995,
    name: "Torrent",
    cardType: "combat",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [{ kind: "additionalStrike", count: 1, limited: true }],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [
          { kind: "strikeCombatEnds", unlockSelf: false },
          { kind: "afterCombatEnds", continueAction: { bloodCost: 0, stealth: 0 } },
        ],
      },
    ],
  },

  // --- The shape of the round (docs/round-sequencing-design.md) ---
  {
    // "[obf] Press, only usable to end combat. [OBF] Press."
    krcgId: 102090,
    name: "Vanish from the Mind's Eye",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        effects: [{ kind: "press", continueOnly: false, endOnly: true }],
      },
      {
        level: "superior",
        discipline: "obf",
        effects: [{ kind: "press", continueOnly: false }],
      },
    ],
  },
  {
    // "[cel] Only usable before strikes are chosen. This vampire's strikes may
    //  not be dodged this round. [CEL] As above, but usable after strikes have
    //  been chosen."
    krcgId: 101678,
    name: "Sanguinary Wind",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [{ kind: "strikesUndodgeableRound", window: "beforeStrikes" }],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "strikesUndodgeableRound", window: "chooseStrike" }],
      },
    ],
  },
  {
    // "[cel] Maneuver or press. [CEL] Only usable during the choose-strike
    //  step, and only if this vampire would choose his or her strike first.
    //  Instead, the opposing minion chooses his or her strike first."
    krcgId: 101544,
    name: "Rapid Thought",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "maneuver" }] },
      {
        level: "basic",
        discipline: "cel",
        variant: "press",
        effects: [{ kind: "press", continueOnly: false }],
      },
      { level: "superior", discipline: "cel", effects: [{ kind: "swapStrikeOrder" }] },
    ],
  },
  {
    // "[pot] Press. [POT] Press, and if another round of combat starts, you get
    //  +2 hand size for the remainder of combat."
    krcgId: 101594,
    name: "Relentless Pursuit",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "press", continueOnly: false }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [
          { kind: "press", continueOnly: false },
          { kind: "handSizeOnNextRound", amount: 2 },
        ],
      },
    ],
  },

  // --- Thaumaturgy ranged strikes (docs/thaumaturgy-strikes-design.md) ---
  {
    // "Not usable on the first round of combat. [tha] Strike: ranged; steal 2
    //  blood. [THA] Strike: ranged; steal 4 blood."
    krcgId: 100582,
    name: "Drain Essence",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [{ kind: "strikeStealBlood", amount: 2 }],
      },
      {
        level: "superior",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [{ kind: "strikeStealBlood", amount: 4 }],
      },
    ],
  },
  {
    // "[tha] Strike: 2R damage, and this vampire can burn X blood to get +X
    //  (ranged) damage. Not usable on the first round of combat. [THA] As
    //  above, but for 4R + X ranged damage."
    krcgId: 100624,
    name: "Eldritch Glimmer",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [
          { kind: "strikeDamage", amount: 2, ranged: true, aggravated: false, perBloodX: true },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [
          { kind: "strikeDamage", amount: 4, ranged: true, aggravated: false, perBloodX: true },
        ],
      },
    ],
  },
  {
    // "[tha] Choose a weapon possessed by the opposing minion. Strike: ranged;
    //  X damage, where X is the amount of damage the chosen weapon would
    //  inflict as a strike. [THA] As above, with +1R damage."
    krcgId: 101137,
    name: "Machine Blitz",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "tha", effects: [{ kind: "strikeWeaponDamage" }] },
      {
        level: "superior",
        discipline: "tha",
        effects: [{ kind: "strikeWeaponDamage", plus: 1 }],
      },
    ],
  },

  // --- Strength, before range (docs/strength-before-range-design.md) ---
  {
    // "Only usable before range is chosen. [pot] This vampire gets +1 strength
    //  for the remainder of the combat. [POT] As above, but with +2 strength."
    krcgId: 100738,
    name: "Fists of Death",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pot", effects: [{ kind: "addStrength", amount: 1 }] },
      { level: "superior", discipline: "pot", effects: [{ kind: "addStrength", amount: 2 }] },
    ],
  },
  {
    // "Only usable before range is chosen. [ani] The opposing minion gets -1
    //  strength this round. A vampire may play only one Song of Serenity each
    //  combat. [ANI] As above, but for the remainder of combat."
    krcgId: 101827,
    name: "Song of Serenity",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "combat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "opposingStrength", amount: -1, scope: "round" }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "opposingStrength", amount: -1, scope: "combat" }],
      },
    ],
  },
  {
    // "Only usable before range is chosen. [pro] This vampire gets an
    //  additional strike (limited) with +1 strength during this round of
    //  combat. [PRO] As above, with an optional press."
    krcgId: 101741,
    name: "Shadow of the Wolf",
    cardType: "combat",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pro",
        effects: [
          {
            kind: "combatCredits",
            strength: 1,
            additionalStrike: { count: 1, limited: true },
          },
        ],
      },
      {
        level: "superior",
        discipline: "pro",
        effects: [
          {
            kind: "combatCredits",
            strength: 1,
            press: 1,
            additionalStrike: { count: 1, limited: true },
          },
        ],
      },
    ],
  },

  // --- Dodges (docs/dodges-design.md) ---
  {
    // "[cel] Strike: dodge. [CEL] Strike: dodge, with an optional press."
    krcgId: 102089,
    name: "Vampiric Speed",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "strikeDodge", riders: { press: 1 } }],
      },
    ],
  },
  {
    // "[pre] Strike: dodge. [PRE] Strike: combat ends."
    krcgId: 101859,
    name: "Staredown",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: "pre",
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
    ],
  },
  {
    // "[cel] Strike: dodge. [CEL] Strike: this vampire burns 1 blood to end
    //  combat."
    krcgId: 101482,
    name: "Preternatural Evasion",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false, bloodCost: 1 }],
      },
    ],
  },
  {
    // "[cel] Strike: dodge. [CEL] Prevent 1 damage. A vampire can play only one
    //  Sideslip at superior each round."
    krcgId: 101779,
    name: "Sideslip",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "strikeDodge" }] },
      {
        level: "superior",
        discipline: "cel",
        usable: ["oncePerRoundAtSuperior"],
        effects: [{ kind: "prevent", base: 1, perBloodX: false }],
      },
    ],
  },
  {
    // "[cel] Additional strike (limited). [CEL] Strike: dodge, with an
    //  additional strike (limited)."
    krcgId: 100020,
    name: "Acrobatics",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [{ kind: "additionalStrike", count: 1, limited: true }],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [
          { kind: "strikeDodge" },
          { kind: "additionalStrike", count: 1, limited: true },
        ],
      },
    ],
  },
  {
    // "Only usable on the first round of combat. [obf] Maneuver. [OBF] Strike:
    //  dodge."
    krcgId: 100149,
    name: "Behind You!",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        usable: ["onlyFirstRound"],
        effects: [{ kind: "maneuver" }],
      },
      {
        level: "superior",
        discipline: "obf",
        usable: ["onlyFirstRound"],
        effects: [{ kind: "strikeDodge" }],
      },
    ],
  },

  // --- Bigger strikes (docs/bigger-strikes-design.md) ---
  {
    // "[pot] Strike: hand strike or use a melee weapon strike. This strike is
    //  at +1 damage. [POT] …at +2 damage."
    krcgId: 102061,
    name: "Undead Strength",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "strikeHandBonus", bonus: 1, orMeleeWeapon: true }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [{ kind: "strikeHandBonus", bonus: 2, orMeleeWeapon: true }],
      },
    ],
  },
  {
    // "[pot] Strike: hand strike or use a melee weapon strike. This strike is
    //  at +2 damage. [POT] …at +3 damage."
    krcgId: 101524,
    name: "Pushing the Limit",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "strikeHandBonus", bonus: 2, orMeleeWeapon: true }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [{ kind: "strikeHandBonus", bonus: 3, orMeleeWeapon: true }],
      },
    ],
  },
  {
    // "Do not replace until after combat. [pot] Strike: hand strike at +1
    //  damage OR use a melee weapon strike at +2 damage. [POT] …+2 / +3."
    krcgId: 100264,
    name: "Brute Force",
    cardType: "combat",
    bloodCost: 0,
    delayedReplace: "afterCombat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [
          { kind: "strikeHandBonus", bonus: 1, orMeleeWeapon: true, weaponBonus: 2 },
        ],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [
          { kind: "strikeHandBonus", bonus: 2, orMeleeWeapon: true, weaponBonus: 3 },
        ],
      },
    ],
  },
  {
    // "Not usable on the first round of combat. [tha] Strike: hand strike at +2
    //  damage. [THA] Strike: hand strike at +4 damage."
    krcgId: 100309,
    name: "Cauldron of Blood",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [{ kind: "strikeHandBonus", bonus: 2 }],
      },
      {
        level: "superior",
        discipline: "tha",
        usable: ["onlyAfterFirstRound"],
        effects: [{ kind: "strikeHandBonus", bonus: 4 }],
      },
    ],
  },

  // --- Undodgeable strikes (docs/undodgeable-strikes-design.md) ---
  {
    // "[ani] Strike: hand strike at +1 damage. [ANI] As above, and this strike
    //  cannot be dodged."
    krcgId: 101693,
    name: "Scorpion Sting",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "strikeHandBonus", bonus: 1 }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "strikeHandBonus", bonus: 1, undodgeable: true }],
      },
    ],
  },
  {
    // "[pot] Strike: strength ranged damage. This strike cannot be dodged. Not
    //  usable against a minion with flight [FLIGHT]. [POT] As above, but for
    //  strength+1 ranged damage."
    krcgId: 100604,
    name: "Earthshock",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [
          {
            kind: "strikeHandBonus",
            bonus: 0,
            ranged: true,
            undodgeable: true,
            notVsFlight: true,
          },
        ],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [
          {
            kind: "strikeHandBonus",
            bonus: 1,
            ranged: true,
            undodgeable: true,
            notVsFlight: true,
          },
        ],
      },
    ],
  },
  {
    // "[cel] Strike: 1R damage or use a ranged weapon strike. This strike
    //  cannot be dodged. [CEL] As above, with an additional strike (limited)."
    krcgId: 101493,
    name: "Projectile",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [
          {
            kind: "strikeDamage",
            amount: 1,
            ranged: true,
            aggravated: false,
            undodgeable: true,
            orRangedWeapon: true,
          },
        ],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [
          {
            kind: "strikeDamage",
            amount: 1,
            ranged: true,
            aggravated: false,
            undodgeable: true,
            orRangedWeapon: true,
          },
          { kind: "additionalStrike", count: 1, limited: true },
        ],
      },
    ],
  },

  // --- Stripping the gear (docs/equipment-stripping-design.md) ---
  {
    // "[pot] Strike: destroy equipment. [POT] As above, with 1 damage."
    krcgId: 100784,
    name: "Fractured Armament",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "strikeDestroyEquipment" }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [{ kind: "strikeDestroyEquipment", damage: 1 }],
      },
    ],
  },
  {
    // "[pot] Strike: destroy equipment. [POT] Strike: destroy equipment with
    //  first strike."
    krcgId: 101760,
    name: "Shattering Blow",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "strikeDestroyEquipment" }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [{ kind: "strikeDestroyEquipment", firstStrike: true }],
      },
    ],
  },
  {
    // "[ani] Strike: 1R damage. [ANI] Strike: ranged; destroy equipment with
    //  first strike."
    krcgId: 100290,
    name: "Canine Horde",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "strikeDamage", amount: 1, ranged: true, aggravated: false }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "strikeDestroyEquipment", ranged: true, firstStrike: true }],
      },
    ],
  },
  {
    // "[cel] Strike: steal weapon. [CEL] Strike: steal weapon with first
    //  strike."
    krcgId: 100704,
    name: "Fast Hands",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "cel", effects: [{ kind: "strikeStealEquipment" }] },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "strikeStealEquipment", firstStrike: true }],
      },
    ],
  },

  // --- Aggravated damage (docs/aggravated-damage-design.md) ---
  {
    // "[pot] Strike: hand strike at +1 damage, aggravated. [POT] Strike: hand
    //  strike at +2 damage, aggravated."
    krcgId: 100271,
    name: "Burning Wrath",
    cardType: "combat",
    bloodCost: 3,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "strikeHandBonus", bonus: 1, aggravated: true }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [{ kind: "strikeHandBonus", bonus: 2, aggravated: true }],
      },
    ],
  },
  {
    // "[ani] Strike: 2 damage. [ANI] Strike: 2 aggravated damage."
    krcgId: 101825,
    name: "Song in the Dark",
    cardType: "combat",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "strikeDamage", amount: 2, ranged: false, aggravated: false }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "strikeDamage", amount: 2, ranged: false, aggravated: true }],
      },
    ],
  },
  {
    // "[pro] For the remainder of this round, this vampire's hand damage is
    //  aggravated. [PRO] As above, but for the remainder of this combat."
    krcgId: 100237,
    name: "Bone Spur",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pro", effects: [{ kind: "handStrikesAggravated" }] },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "handStrikesAggravatedCombat" }],
      },
    ],
  },
  {
    // "[tha] Strike: 1R aggravated damage. This striking vampire also takes 1
    //  aggravated damage. [THA] Strike: 2R aggravated damage. This striking
    //  vampire also takes 2 aggravated damage."
    krcgId: 100273,
    name: "Burst of Sunlight",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [
          {
            kind: "strikeDamage",
            amount: 1,
            ranged: true,
            aggravated: true,
            riders: { selfDamage: { amount: 1, aggravated: true } },
          },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        effects: [
          {
            kind: "strikeDamage",
            amount: 2,
            ranged: true,
            aggravated: true,
            riders: { selfDamage: { amount: 2, aggravated: true } },
          },
        ],
      },
    ],
  },
  {
    // "[pro] This vampire treats all aggravated damage from the opposing
    //  minion's strike as normal damage. [PRO] Prevent all aggravated damage
    //  from the opposing minion's strike."
    krcgId: 100021,
    name: "Adaptability",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pro",
        effects: [{ kind: "treatOpposingStrikeAsNormal" }],
      },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "preventAllAggravated" }],
      },
    ],
  },

  // --- Thrown objects (docs/thrown-objects-design.md) ---
  // Five ranged strikes with riders, two of them gated on the range and one
  // also on the round. No new primitive and no new gate: the mode-level
  // `onlyAtLongRange` and `onlyAfterFirstRound` both already existed — the
  // second one only worked in ONE window, which is what this wave found.
  {
    // "[pot] Strike: 2R damage. [POT] Strike: 3R damage."
    // The control card: a ranged strike with no rider and no gate, so the
    // four below have something to be compared against.
    krcgId: 101669,
    name: "Sacrament of Carnage",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [{ kind: "strikeDamage", amount: 2, ranged: true, aggravated: false }],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [{ kind: "strikeDamage", amount: 3, ranged: true, aggravated: false }],
      },
    ],
  },
  {
    // "[pot] Strike: 1R damage, with an optional maneuver. [POT] Strike: 2R
    //  damage, with an optional maneuver."
    krcgId: 101982,
    name: "Thrown Gate",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [
          { kind: "strikeDamage", amount: 1, ranged: true, aggravated: false, riders: { maneuver: 1 } },
        ],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [
          { kind: "strikeDamage", amount: 2, ranged: true, aggravated: false, riders: { maneuver: 1 } },
        ],
      },
    ],
  },
  {
    // "[cel] Strike: 1R damage, with an optional maneuver. [CEL] Strike: 3R
    //  damage."
    //
    // The rider is on the INFERIOR only — the pair with Thrown Gate, whose
    // rider is on both. A mode list is not a ladder, and a rider silently
    // copied to the superior is invisible in a single-mode test.
    krcgId: 101202,
    name: "Mercury's Arrow",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "cel",
        effects: [
          { kind: "strikeDamage", amount: 1, ranged: true, aggravated: false, riders: { maneuver: 1 } },
        ],
      },
      {
        level: "superior",
        discipline: "cel",
        effects: [{ kind: "strikeDamage", amount: 3, ranged: true, aggravated: false }],
      },
    ],
  },
  {
    // "Only usable at long range. [pot] Strike: 3R damage. [POT] As above,
    //  with an optional press."
    //
    // The gate is printed ABOVE the modes, so it belongs to both.
    krcgId: 101983,
    name: "Thrown Sewer Lid",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        usable: ["onlyAtLongRange"],
        effects: [{ kind: "strikeDamage", amount: 3, ranged: true, aggravated: false }],
      },
      {
        level: "superior",
        discipline: "pot",
        usable: ["onlyAtLongRange"],
        effects: [
          { kind: "strikeDamage", amount: 3, ranged: true, aggravated: false, riders: { press: 1 } },
        ],
      },
    ],
  },
  {
    // "[pot] Strike: 4R damage; only usable at long range. Not usable first
    //  round of combat. [POT] As above, with an optional press."
    //
    // BOTH gates, which is why it is in this wave: it is the card that made
    // the round gate's one-window life visible.
    krcgId: 102171,
    name: "Well-Aimed Car",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        usable: ["onlyAtLongRange", "onlyAfterFirstRound"],
        effects: [{ kind: "strikeDamage", amount: 4, ranged: true, aggravated: false }],
      },
      {
        level: "superior",
        discipline: "pot",
        usable: ["onlyAtLongRange", "onlyAfterFirstRound"],
        effects: [
          { kind: "strikeDamage", amount: 4, ranged: true, aggravated: false, riders: { press: 1 } },
        ],
      },
    ],
  },

  // --- Churning the hand (docs/hand-churn-design.md) ---
  {
    // "Master. Discard your hand and draw a new one. Do not replace this card
    //  until after you discard your hand."
    //
    // The replacement clause is what stops the new card being drawn into the
    // hand this card throws away, so it is deferred and the redraw is the
    // refill (§2).
    krcgId: 100506,
    name: "Deal with the Devil",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    // Not `afterAction`: a master has no action frame, so that branch falls
    // through to an immediate draw and the replacement lands in the very hand
    // this card discards. `afterResolve` is the clause the card prints.
    delayedReplace: "afterResolve",
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "discardHandRedraw" }] }],
  },
  {
    // "Master. Do not replace until your influence phase. Each Methuselah
    //  (including you) discards 5 cards of his or her choice, then draws back
    //  up to his or her hand size. Only one Lupine Assault may be played in a
    //  game."
    krcgId: 101133,
    name: "Lupine Assault",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    oncePerGameByName: true,
    delayedReplace: "unlock",
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "tableDiscardRedraw", count: 5 }] },
    ],
  },
  {
    // "Unique master. Put this card in play. During your unlock phase, you
    //  may lock this card and discard two copies of the same card from your
    //  hand to gain 1 pool (draw afterward)."
    krcgId: 101842,
    name: "Specialization",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Specialization"],
      pairForPool: { window: "unlock", lock: true, pool: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Put this card on a ready vampire you control. After any
    //  Methuselah plays a Gehenna card, you may draw two additional cards
    //  from your library if this vampire is ready. Discard down to your hand
    //  size afterward. A vampire can have only one Servitor of Irad."
    krcgId: 101729,
    name: "Servitor of Irad",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Servitor of Irad"],
      exclusiveKey: "Servitor of Irad",
      attach: { scope: "own", kind: "vampire" },
      gehennaDraw: { cards: 2, requiresBearerReady: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Preying on a vampire in torpor (docs/torpor-prey-design.md) ---
  {
    // "Requires a vampire with capacity above 5 who can commit diablerie.
    //  Ⓓ Diablerize a vampire in torpor, and this vampire may gain one level
    //  of a Discipline the victim had. In the resulting blood hunt
    //  referendum, this vampire gets an additional 2 votes."
    //
    // "Capacity ABOVE 5" is capacity 6 or more. "Who can commit diablerie"
    // is what the action itself requires (p. 24) — a vampire, not an ally —
    // and the engine's own diablerie option answers it the same way.
    krcgId: 100360,
    name: "Cloak of Blood",
    cardType: "action",
    bloodCost: 0,
    poolCost: 0,
    requiresCapacity: 6,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "actionDiablerize",
            gainVictimDiscipline: true,
            bloodHuntVotes: { amount: 2, actor: true },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires an anarch. Ⓓ Diablerize an older vampire
    //  in torpor and put this card on the acting anarch. Capacity increases
    //  by 1. In the resulting blood hunt referendum, each anarch gets an
    //  additional vote."
    //
    // The capacity rise rides on the card, which is what makes it permanent
    // and what makes it go away with the card (`capacityBonus`).
    krcgId: 101866,
    name: "Stealing Years",
    cardType: "action",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["anarch"],
    permanent: {
      // The entry's real statics come from `attachSelf` below — this block
      // exists so the card HAS a permanent shape at all (the Tier of Souls
      // treatment). Putting `capacityBonus` here instead was silent: the
      // card attached and the capacity never moved.
      where: "bearer",
      statics: {},
      tags: ["Stealing Years"],
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionDiablerize",
            olderOnly: true,
            bloodHuntVotes: { amount: 1, sect: "anarch" },
          },
          // "Capacity increases by 1": the rise rides on the card, so it is
          // permanent while the card is and goes when the card goes.
          { kind: "attachSelf", statics: { capacityBonus: 1 } },
        ],
      },
    ],
  },
  {
    // "Master: unique location. Lock during your unlock phase to burn a
    //  vampire in torpor with no blood."
    krcgId: 100445,
    name: "Crematorium",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Crematorium", "location"],
      burnTorpid: { window: "unlock", requireNoBlood: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires a prince, justicar, or Inner Circle member. If this
    //  referendum is successful, each Follower of Set burns 2 blood. Each
    //  Follower of Set with zero blood then goes into torpor."
    //
    // "Follower of Set" is the card's word; the registry's is Ministry. The
    // two steps are in the card's own order, and the torpor reads what the
    // burn left.
    krcgId: 100431,
    name: "Corruption's Purge",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresControlledTitle: ["prince", "justicar", "innerCircle"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "refClanBloodBurn", clan: "Ministry", blood: 2, torporAtZero: true },
        ],
      },
    ],
  },

  // --- Moving blood and gear between minions
  //     (docs/blood-and-gear-design.md) ---
  {
    // "Master: location. You may lock this card during your master phase to
    //  transfer equipment and/or move blood between any two ready Sabbat
    //  vampires you control."
    //
    // "AND/OR" with ONE lock: the option list offers both kinds and the lock
    // is spent on whichever is taken, which is the honest reading of a
    // single-lock card (docs/blood-and-gear-design.md §3).
    krcgId: 100385,
    name: "Communal Haven: Cathedral",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Communal Haven: Cathedral", "location"],
      carryTransfer: {
        window: "master",
        lock: true,
        who: { sect: "sabbat" },
        blood: 1,
        equipment: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. During your unlock phase, you may move 1
    //  blood from a ready Nosferatu you control to this card. If a minion you
    //  control blocks a bleed against you, you may lock this card during the
    //  second round of the resulting combat to inflict 1 damage to the acting
    //  minion for each blood on the Spawning Pool. This damage cannot be
    //  prevented."
    krcgId: 101839,
    name: "The Spawning Pool",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["The Spawning Pool", "location"],
      carryTransfer: {
        window: "unlock",
        who: { clan: "Nosferatu" },
        blood: 1,
        toCard: true,
      },
      blockedBleedPunish: { round: 2, perCounter: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Gehenna. Burn all boons. No more boons can be put in play. During each
    //  Methuselah's unlock phase, that Methuselah can move 1 blood from a
    //  vampire they control to a vampire controlled by another Methuselah."
    //
    // The blood clause is the odd one in this family: it moves blood ACROSS
    // the table, and every Methuselah gets it in their own phase. The two
    // boon clauses read the printed `boon` keyword (§5).
    krcgId: 100215,
    name: "Blood Trade",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: { barsBoons: true },
      tags: ["event", "gehenna", "Blood Trade"],
      carryTransfer: {
        window: "unlock",
        blood: 1,
        crossSeat: true,
        anySeat: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- The lock as a price (docs/lock-as-price-design.md) ---
  {
    // "Master: unique location. When a vampire you control blocks a Camarilla
    //  vampire, you may lock this card instead of locking the blocking
    //  vampire."
    krcgId: 100630,
    name: "Elysium: Sforzesco Castle",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: { lockInsteadOfBlocker: { sect: "camarilla" } },
      tags: ["Elysium: Sforzesco Castle", "location", "elysium"],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. Only usable when a Camarilla vampire you
    //  control is in combat with another Camarilla vampire. You may lock this
    //  card before range is determined to end combat. Any Camarilla vampire
    //  can call a referendum to burn this card as a +1 stealth political
    //  action."
    //
    // `combatEndGrant.sect` is Garibaldi's field verbatim: both combatants of
    // the sect, one of them yours.
    krcgId: 100631,
    name: "Elysium: The Arboretum",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Elysium: The Arboretum", "location", "elysium"],
      combatEndGrant: { sect: "camarilla" },
      vulnerableTo: {
        who: { kind: "vampire", sect: "camarilla" },
        stealth: 1,
        via: "politicalAction",
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. Elysium. You may lock any other unique
    //  location you control to end combat involving an acting vampire you
    //  control before range is chosen. Any vampire may steal this location
    //  for his or her controller as a Ⓓ action."
    //
    // The price is ANOTHER card's lock, so this location stays unlocked and
    // can do it again — as long as you have locations to spend.
    krcgId: 101442,
    name: "Powerbase: Savannah",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Powerbase: Savannah", "location", "elysium"],
      combatEndGrant: { ownActing: true, lockOtherLocation: true },
      vulnerableTo: { who: { kind: "vampire" }, outcome: "steal" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action. Requires a vampire with capacity 5 or less. Put
    //  this card on this vampire. This vampire gets +1 intercept and does not
    //  lock for blocking a vampire the same age or younger. Any vampire can
    //  burn this card as a Ⓓ action; Followers of Set get -1 stealth during
    //  that action."
    krcgId: 100109,
    name: "Atonement",
    cardType: "action",
    // 2 blood, paid by the acting vampire — the same slip wave 66 made with
    // Eternal Vigilance, caught by the same metadata cross-check.
    bloodCost: 2,
    poolCost: 0,
    requiresMaxCapacity: 5,
    permanent: {
      where: "bearer",
      statics: { intercept: 1, noLockForBlocking: { sameAgeOrYounger: true } },
      tags: ["Atonement"],
      vulnerableTo: {
        who: { kind: "vampire" },
        stealthFor: [{ clan: "Ministry", delta: -1 }],
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "actionStealth", amount: 1 }, { kind: "attachSelf" }],
      },
    ],
  },

  // --- Paying blood to unlock (docs/pay-to-unlock-design.md) ---
  {
    // "Master. Put this card on a Lasombra. The vampire with this card does
    //  not unlock as normal. During his or her controller's unlock phase,
    //  this vampire may burn 1 blood to unlock. This vampire cannot cast
    //  votes or ballots. He or she may burn this card as a Ⓓ action."
    //
    // A hate card: "a Lasombra" names no controller, so it goes on somebody
    // else's vampire, and the offer to buy the unlock back belongs to THEM.
    krcgId: 100533,
    name: "Detection",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: { bearerDoesNotUnlock: true, cannotCastVotes: true },
      tags: ["Detection"],
      attach: { scope: "any", kind: "vampire", clan: "Lasombra" },
      payToUnlock: { blood: 1, window: "unlock", who: "bearer" },
      // "HE OR SHE may burn this card as a Ⓓ action" — the bearer alone.
      vulnerableTo: { who: { bearerOnly: true } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Put this card in play. Followers of Set do not unlock as
    //  normal. Each Follower of Set may burn 1 blood to unlock during each
    //  of his or her controller's unlock phases. This card may be burned by
    //  any vampire as a Ⓓ action; Followers of Set get -1 stealth when
    //  attempting that action."
    //
    // The table-wide twin of Detection, from one play area. "Follower of
    // Set" is the card's word; the registry's is Ministry.
    krcgId: 100339,
    name: "Children of Osiris",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    permanent: {
      where: "seat",
      statics: { clanDoesNotUnlock: "Ministry" },
      tags: ["Children of Osiris"],
      payToUnlock: { blood: 1, window: "unlock", who: { clan: "Ministry" } },
      vulnerableTo: {
        who: { kind: "vampire" },
        // The clan it taxes is the clan that finds it hardest to remove.
        stealthFor: [{ clan: "Ministry", delta: -1 }],
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires an anarch. If this referendum is successful, put this card
    //  on the acting anarch. This anarch gets 1 additional vote during a
    //  political action. During your minion phase, this anarch can burn 1
    //  blood to unlock a ready younger anarch. Burn this card if this anarch
    //  goes to torpor. An anarch may have only 1 Firebrand."
    krcgId: 100736,
    name: "Firebrand",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["anarch"],
    permanent: {
      where: "bearer",
      statics: { votes: 1 },
      tags: ["Firebrand"],
      exclusiveKey: "Firebrand",
      // The bearer pays, and the vampire who unlocks is somebody else.
      payToUnlock: {
        blood: 1,
        window: "minion",
        who: { sect: "anarch", youngerThanBearer: true },
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "refPutInPlay", onActor: true },
          { kind: "attachSelf", burnWhenBearerLeavesReady: true },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a ready archbishop, priscus, cardinal or
    //  regent. Put this card on the acting vampire. During an action, this
    //  Sabbat vampire can burn 1 blood to unlock and attempt to block. Burn
    //  this card if this vampire goes to torpor."
    krcgId: 100666,
    name: "Eternal Vigilance",
    cardType: "action",
    // The action costs the acting vampire 1 blood (KRCG's printed cost);
    // the 1 blood the card's own ability asks for later is a separate price.
    bloodCost: 1,
    poolCost: 0,
    requiresControlledTitle: ["archbishop", "priscus", "cardinal", "regent"],
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Eternal Vigilance"],
      payToUnlock: { blood: 1, window: "action", who: "bearer", andBlock: true },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "attachSelf", burnWhenBearerLeavesReady: true },
        ],
      },
    ],
  },
  {
    // "+2 stealth action. Put this card on the acting minion and choose a
    //  location. If the chosen location is the target of a directed action
    //  (and you control the location), this minion can burn 1 blood or burn
    //  this card to unlock and attempt to block with +1 intercept."
    // The choice and the block are the bespoke `guardDuty` handler
    // (docs/master-intercept-design.md §4).
    krcgId: 100864,
    name: "Guard Duty",
    cardType: "action",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "bearer", statics: {}, tags: ["Guard Duty"] },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 2 },
          { kind: "attachSelf" },
        ],
      },
    ],
  },
  {
    // "Master: unique location. Lock to give a vampire you control +1
    //  intercept for the current action. If Club Zombie is unlocked at the
    //  start of your turn, a ready vampire you control gains 1 blood during
    //  your unlock phase." The blood is the bespoke `clubZombie` handler
    //  (docs/master-intercept-design.md §3).
    krcgId: 100367,
    name: "Club Zombie",
    cardType: "master",
    bloodCost: 0,
    poolCost: 4,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: { grant: "intercept", amount: 1, ownOnly: true, vampireOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Taxing and barring a block from a card in play
  //     (docs/block-taxes-design.md) ---
  {
    // "Put this card on a Toreador. If this Toreador is blocked, the
    //  blocking minion's controller burns 1 pool before block resolution."
    //
    // `blockedPoolToll` is Terrifying Visage's static, printed here on a
    // master with no other clause: the whole card is one existing field.
    krcgId: 100018,
    name: "Aching Beauty",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    permanent: {
      where: "bearer",
      statics: { blockedPoolToll: { amount: 1 } },
      tags: ["Aching Beauty"],
      // "a Toreador" with no "you control": any Methuselah's, and the card
      // answers to whoever played it (p. 16).
      attach: { scope: "any", kind: "vampire", clan: "Toreador" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Put this card on any ready Brujah. Toreador cannot attempt
    //  to block the actions of that vampire. This card may be burned by
    //  any Toreador as a Ⓓ action."
    krcgId: 100101,
    name: "Artistically Inept",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "bearer",
      statics: { cannotBeBlockedBy: { clans: ["Toreador"] } },
      tags: ["Artistically Inept"],
      attach: { scope: "any", kind: "vampire", clan: "Brujah" },
      // The counter-play is the clan the card shuts out, which is the
      // card's own joke and a real gate: a table with no Toreador cannot
      // remove it.
      vulnerableTo: { who: { kind: "vampire", clan: "Toreador" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires a ready vampire. Unique.
    //  Ⓓ Put this card on a younger ready vampire. You still control this
    //  card. This vampire cannot block undirected actions. Directed actions
    //  cost this vampire an additional blood."
    krcgId: 101034,
    name: "Kaymakli Barrier",
    cardType: "action",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "bearer",
      statics: { cannotBlockUndirected: true, directedActionBloodTax: 1 },
      tags: ["Kaymakli Barrier"],
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "attachSelf",
            // "Ⓓ put this card on a younger ready VAMPIRE" — any
            // Methuselah's, and "you still control this card" (p. 16) is
            // what `attachSelf` already records.
            target: "anyMinion",
            targetFilter: { kind: "vampire", youngerThanActor: true },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a ready prince or justicar.
    //  Ⓓ Put this card on a vampire who is not a prince, a justicar or an
    //  Inner Circle member. Any vampire controlled by another Methuselah
    //  may enter combat with this vampire as a +1 stealth Ⓓ action."
    // The CARD, not the blood hunt referendum (p. 35): it calls no
    // referendum. docs/marked-vampires-design.md §4
    krcgId: 100202,
    name: "Blood Hunt",
    cardType: "action",
    bloodCost: 0,
    requiresTitle: ["prince", "justicar"],
    permanent: {
      where: "bearer",
      statics: {},
      // No own-name tag: on a target-attach action that tag is what bars
      // a second copy on the same vampire, and this card prints no such
      // limit (the Phantasmagoria precedent).
      tags: [],
      rushGrant: {
        who: { scope: "any", kind: "vampire", othersOnly: true },
        target: { scope: "bearer" },
        stealth: 1,
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            // "A vampire", not "a ready vampire": one in torpor is an
            // eligible target (p. 44, "Target").
            target: "anyMinion",
            targetFilter: {
              kind: "vampire",
              notTitles: ["prince", "justicar", "innerCircle"],
              inTorporToo: true,
            },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires an archbishop, priscus, cardinal or
    //  regent. Ⓓ Put this card on a vampire who is not an archbishop,
    //  priscus, cardinal or regent. Any vampire may enter combat with that
    //  vampire as a +1 stealth Ⓓ action."
    krcgId: 102145,
    name: "War Party",
    cardType: "action",
    bloodCost: 0,
    requiresTitle: ["archbishop", "priscus", "cardinal", "regent"],
    permanent: {
      where: "bearer",
      statics: {},
      tags: [], // no "only one" printed — see Blood Hunt
      // "Any vampire" — the bearer's own side too, where Blood Hunt prints
      // "controlled by another Methuselah" (owner ruling 2026-10-27).
      rushGrant: {
        who: { scope: "any", kind: "vampire" },
        target: { scope: "bearer" },
        stealth: 1,
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            target: "anyMinion",
            targetFilter: {
              kind: "vampire",
              notTitles: ["archbishop", "priscus", "cardinal", "regent"],
              inTorporToo: true,
            },
          },
        ],
      },
    ],
  },
  {
    // "Master. Put this card on any minion. While it is not this minion's
    //  turn, using an effect to unlock this minion or to allow this minion
    //  to block as if unlocked costs an additional pool. This minion may
    //  burn this card and unlock as a Ⓓ action."
    krcgId: 100268,
    name: "Burden the Mind",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "bearer",
      statics: { unlockEffectPoolTax: 1 },
      tags: ["Burden the Mind"],
      attach: { scope: "any" },
      // "THIS MINION may burn this card and unlock as a Ⓓ action" — the
      // bearer and nobody else, and the burn leaves them unlocked.
      vulnerableTo: { who: { bearerOnly: true }, unlockBearerOnBurn: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- The uncontrolled region
  //     (docs/uncontrolled-graduation-design.md) ---
  {
    // "+1 stealth action. Unique.
    //  Put this card in play, locked, and choose a younger Gangrel in your
    //  uncontrolled region. During the influence phase, you may lock this
    //  card to move that Gangrel from your uncontrolled region to your
    //  ready region, with any counters he or she has, unless that Gangrel
    //  would contest a vampire in play. Any vampire can burn this card as
    //  a Ⓓ action that costs 1 pool."
    //
    // It enters LOCKED, so the graduation is never the same turn: the card
    // unlocks in its controller's next unlock phase and pays out then.
    krcgId: 100812,
    name: "Gather",
    cardType: "action",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    requiresClan: ["Gangrel"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Gather", "location"],
      uncontrolled: {
        chooseOnEntry: { clan: "Gangrel", youngerOnly: true },
        graduateChosen: { lock: true, notIfContest: true },
      },
      vulnerableTo: { cost: { pool: 1 } },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", tags: ["Gather", "location"], locked: true },
        ],
      },
    ],
  },
  {
    // "Unique location.
    //  Any Assamite can add 1 blood to this card as an action. During your
    //  influence phase, you can move any amount of blood from this card to
    //  an Assamite in your uncontrolled region."
    //
    // "Assamite" is the card's word and "Banu Haqim" is the registry's.
    // The feeding action prints no Ⓓ, so it is undirected — and it is open
    // to ANY Assamite, including another Methuselah's.
    krcgId: 100906,
    name: "Heartblood of the Clan",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Heartblood of the Clan", "location"],
      bloodStore: {
        offers: [{ window: "influence", kind: "cardToUncontrolled", clan: "Banu Haqim" }],
      },
      vulnerableTo: {
        who: { kind: "vampire", clan: "Banu Haqim" },
        cost: { blood: 1 },
        outcome: "addCounter",
        undirected: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Put this card on a ready vampire you control. During your
    //  influence phase, remove this vampire from the game and move all the
    //  blood counters from that vampire to an older vampire in your
    //  uncontrolled region."
    krcgId: 101820,
    name: "Social Ladder",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Social Ladder"],
      attach: { scope: "own", kind: "vampire" },
      uncontrolled: { spendBearer: { olderOnly: true } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location.
    //  When this card is played or the controller of this card changes, the
    //  controller chooses a vampire in his or her uncontrolled region. For
    //  each blood counter you transfer to the chosen vampire during your
    //  influence phase, move one counter from the blood bank to the Tomb.
    //  At the end of your influence phase, if the total number of counters
    //  on the chosen vampire and on the Tomb equals or exceeds that
    //  vampire's capacity, you may move the vampire to the ready region.
    //  Burn this card (and the counters on it) when this vampire leaves the
    //  uncontrolled region."
    //
    // The Tomb's counters COUNT toward the threshold and never move onto
    // the vampire, so a 7-capacity vampire can come out on 4 transfers.
    // "When the controller of this card changes" needs no code of its own
    // while nothing in the pool can steal it: the card is not
    // `vulnerableTo` anything.
    krcgId: 101987,
    name: "Tomb of Rameses III",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Tomb of Rameses III", "location"],
      uncontrolled: {
        chooseOnEntry: {},
        matchTransfers: true,
        graduateAtPhaseEnd: true,
        burnWhenChosenLeaves: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Transfers as a currency (docs/transfer-currency-design.md) ---
  {
    // "Master: unique location. [Gangrel / Gangrel antitribu]
    //  Lock to get +1 hand size this turn.
    //  Lock during your influence phase to get +1 transfer."
    //
    // "Only requires ONE clan or the other to be played" [ANK 20190203];
    // the antitribu half names no vampire in the V5 pool, and listing both
    // is what the ruling says rather than a guess about which is meant.
    // "Can be used AT ANY MOMENT during the influence phase to get the
    // additional transfer" [RTR 20180303] — so the transfer clause has no
    // window narrower than the phase, and the hand-size clause has none at
    // all. ONE card, ONE lock: using either spends the other.
    krcgId: 100646,
    name: "Ennoia's Theater",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresControlledClan: ["Gangrel", "Gangrel antitribu"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Ennoia's Theater", "location"],
      handSizeLock: { amount: 1 },
      transferAbilities: { gain: { transfers: 1, lock: true } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. If you have 5 or fewer pool, gain 3 pool. Otherwise, gain 1
    //  pool. In either case, put this card in play. You cannot use
    //  transfers to move counters to or from your uncontrolled minions. If
    //  you control the Edge during your unlock phase, burn this card."
    //
    // The ban is on the COUNTER transfers only: the crypt draw spends
    // transfers without moving a counter onto a minion, and influencing a
    // full vampire out is free (p. 36) and moves no counters either.
    krcgId: 101059,
    name: "King's Rising",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: { barsUncontrolledTransfers: true },
      tags: ["King's Rising"],
      burnWhenControllerHasEdgeAtUnlock: true,
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "gainPoolThreshold", atOrBelow: 5, ifAtOrBelow: 3, otherwise: 1 }],
      },
    ],
  },
  {
    // "Master. If your prey has more pool than you (after paying the cost of
    //  this card), your prey burns 3 pool. Any Methuselah can cancel this
    //  card as it is played by burning 2 pool (the cost of this card is not
    //  paid in that case)."
    //
    // The pay-to-cancel gate, opened to the whole table: "any" Methuselah,
    // including the player, each asked as the as-played window cycles.
    // docs/out-of-turn-cancels-design.md
    krcgId: 101394,
    name: "Personal Involvement",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    payToCancel: { pool: 2, who: "anyMethuselah", refundsCost: true },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "preyBurnsPoolIfRicher", amount: 3 }],
      },
    ],
  },
  {
    // "Unique Master. Put this card in play. Every Nosferatu burns 1
    //  additional blood to unlock during his or her controller's unlock
    //  phase. Any Methuselah can burn this card by burning 1 pool and
    //  spending four transfers during his or her influence phase."
    //
    // Both halves reach past the controller: the tax is on every Nosferatu
    // AT THE TABLE, and the counter-play is any Methuselah's, paid on
    // their own turn out of their own transfers.
    krcgId: 102176,
    name: "Whispers of the Nictuku",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: { clanUnlockSurcharge: { clan: "Nosferatu", blood: 1 } },
      tags: ["Whispers of the Nictuku"],
      transferAbilities: { burnByAnySeat: { transfers: 4, poolCost: 1 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Inconnu. A Methuselah may spend four transfers and remove a vampire
    //  in his or her uncontrolled region from the game to search for any
    //  card in his or her library and put it in his or her hand
    //  (discarding and shuffling afterward)."
    //
    // An EVENT: it sits in one play area and rules the table, so its one
    // ability belongs to every Methuselah in their own influence phase.
    krcgId: 100970,
    name: "Inconnu Tutelage",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["event", "Inconnu Tutelage", "inconnu"],
      transferAbilities: { tutor: { transfers: 4 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Trifle. Reveal the top card of your crypt. If it is a Hecata, draw
    // it and add 1 blood to it; otherwise, move it to the bottom of your
    // crypt." An instruction, not a choice (§1).
    krcgId: 102289,
    name: "Family Gathering",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trifle: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Family Gathering"],
      cryptPeek: { clan: "Hecata", blood: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Requires a ready Sabbat vampire. If a political
    // action is successful, before the referendum, you can lock this
    // location and a ready unlocked Sabbat vampire you control to have
    // that vampire enter combat with the acting vampire. If the acting
    // vampire is still ready at the end of combat, the Sabbat vampire
    // takes 2 environmental damage and the referendum is conducted as
    // normal."
    krcgId: 102199,
    name: "Yawp Court",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresControlledSect: ["sabbat"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      preReferendumAmbush: { sect: "sabbat", damageIfTargetReady: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Cards in play that change what OTHERS may do to you
  //     (docs/opposing-statics-design.md).
  {
    // "Vehicle. This Anarch gets +1 bleed. Allies and younger vampires
    // get -1 intercept against this Anarch. Vampires can burn this card
    // as a Ⓓ action that costs 1 pool; if that action is successful, this
    // Anarch is locked and does not unlock as normal during their next
    // unlock phase. A minion can have only one vehicle."
    //
    // Its middle clause was the ledger's named blocker for two waves;
    // Perfect Paragon prints the same sentence action-scoped, and both
    // now read one filter (§1).
    krcgId: 101872,
    name: "Stolen Police Cruiser",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["anarch"],
    permanent: {
      where: "bearer",
      statics: {
        bleed: 1,
        opposingInterceptPenalty: { amount: 1, kinds: ["ally"], younger: true },
      },
      tags: ["vehicle"],
      vulnerableTo: {
        who: { kind: "vampire" },
        cost: { pool: 1 },
        bearerPenalty: { lock: true, skipNextUnlock: true },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "[pre] Only usable during the polling step of a political action.
    // This vampire gets +3 votes. [PRE] Allies and younger vampires get
    // -1 intercept."
    //
    // The superior does NOT say "as above": it is a different effect in a
    // different window, which is exactly the POLLING_ONLY_EFFECTS split.
    krcgId: 101387,
    name: "Perfect Paragon",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "modifyVotes", amount: 3 }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "modifyFilteredIntercept", amount: -1, kinds: ["ally"], younger: true },
        ],
      },
    ],
  },
  {
    // "Put this card in play. During a bleed action, an Assamite you
    // control can discard a combat card to get +1 bleed."
    //
    // "Assamite" is the LEGACY name: the registry and the phase-7 crypt
    // importer both say Banu Haqim, and filtering on the printed word
    // would match nothing (the Priority Contract trap).
    krcgId: 102226,
    name: "Haqim's Law: Retribution",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Haqim's Law: Retribution"],
      discardForBleed: { amount: 1, clan: "Banu Haqim", cardTypes: ["combat"] },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Requires a prince or justicar. Choose a Camarilla vampire.
    // Successful referendum means this card is put on the chosen vampire.
    // The attached vampire can enter combat with a vampire as a +1
    // stealth Ⓓ action. Vampires attempting to block the attached vampire
    // burn 1 blood. Blood hunts cannot be called on the attached vampire.
    // Camarilla vampires can call a referendum to burn this card as a +1
    // stealth political action."
    krcgId: 100084,
    name: "Archon",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresTitle: ["prince", "justicar"],
    permanent: {
      where: "bearer",
      statics: {
        blockToll: { amount: 1, payWith: "blood" },
        noBloodHunt: true,
      },
      tags: ["Archon"],
      rushGrant: {
        who: { scope: "bearer" },
        target: { scope: "any", kind: "vampire" },
        stealth: 1,
      },
      vulnerableTo: {
        who: { kind: "vampire", sect: "camarilla" },
        stealth: 1,
        via: "politicalAction",
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refAttachToChosen", who: { sect: "camarilla" } }],
      },
    ],
  },
  // --- Marked vampires: cards that let OTHERS enter combat with the
  //     bearer (docs/marked-vampires-design.md) ---
  {
    // "Choose a younger ready vampire. If this referendum succeeds, put
    // this card on that vampire. Any ready vampire may enter combat with
    // this vampire as a Ⓓ action that costs 1 blood."
    krcgId: 102148,
    name: "Warrant",
    cardType: "politicalAction",
    bloodCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Warrant"],
      // "Any ready vampire" — the bearer's own side too, by the text
      // (owner ruling 2026-10-27, design §5).
      rushGrant: {
        who: { scope: "any", kind: "vampire" },
        target: { scope: "bearer" },
        cost: { blood: 1 },
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // Younger than the CALLING vampire; with none at the table the
        // card cannot be called [LSJ 20100129].
        effects: [{ kind: "refAttachToChosen", who: { younger: true } }],
      },
    ],
  },
  // --- Bearer rush grants: cards that let their BEARER, or the minions
  //     they choose, enter combat (docs/bearer-rush-grants-design.md) ---
  {
    // "Requires a titled vampire. Choose a vampire of the same sect. If
    // this referendum is successful, put this card on the chosen vampire
    // and unlock this acting vampire. The vampire with this card may enter
    // combat with a vampire with capacity 4 or less or with an ally as a +1
    // stealth Ⓓ action."
    krcgId: 101695,
    name: "Scourge",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresTitled: true,
    permanent: {
      where: "bearer",
      statics: {},
      // No own-name tag: the card prints no "only one".
      tags: [],
      // No controller named, so the bearer may rush its own side too (the
      // wave 111 ruling: follow each card's text, design §4).
      rushGrant: {
        who: { scope: "bearer" },
        target: { scope: "any", vampireMaxCapacity: 4 },
        stealth: 1,
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // "A vampire" — the caller included.
        effects: [
          { kind: "refAttachToChosen", who: { sameSectAsCaller: true }, unlockCaller: true },
        ],
      },
    ],
  },
  {
    // "Requires a ready titled Sabbat vampire. Choose a Sabbat vampire. If
    // this referendum is successful, put this card on the chosen vampire.
    // This vampire is a Templar. He or she may enter combat with a ready
    // vampire controlled by another Methuselah as a +1 stealth Ⓓ action.
    // Any Sabbat vampire may call a referendum to burn this card as a +1
    // stealth political action."
    //
    // Each copy grants its own rush [RTR 20030519] — the per-copy latch —
    // and the rush and the burn referendum are separate actions the same
    // vampire may each take in one turn [LSJ 20100909]. "This vampire is a
    // Templar" has no reader in the pool, and an own-name tag would bar the
    // second copy the ruling allows.
    krcgId: 101952,
    name: "Templar",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    requiresTitled: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      rushGrant: {
        who: { scope: "bearer" },
        target: { scope: "any", kind: "vampire", othersOnly: true },
        stealth: 1,
      },
      vulnerableTo: {
        who: { kind: "vampire", sect: "sabbat" },
        stealth: 1,
        via: "politicalAction",
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refAttachToChosen", who: { sect: "sabbat" } }],
      },
    ],
  },
  {
    // "+1 stealth action. Frenzy.
    //  [pre] Put this card on a vampire you control. This vampire has +1
    //  strength and may enter combat with any minion as a Ⓓ action. Burn
    //  this card at the end of this turn.
    //  [PRE] Ⓓ Put this card on any vampire. This vampire must burn 2 blood
    //  to attempt any action except hunts and actions to enter combat. Burn
    //  this card after resolving this vampire's action."
    //
    // Superior: a vampire who cannot burn 2 cannot attempt the action
    // [ANK 20180327]; a card cancelled as played costs nothing
    // [LSJ 20090208], because the toll is charged at announcement.
    krcgId: 100647,
    name: "Enrage",
    cardType: "action",
    bloodCost: 0,
    frenzy: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      // The inferior's clause only — the "inferior" tag is how the card in
      // play remembers which version it is.
      rushGrant: {
        who: { scope: "bearer" },
        target: { scope: "any" },
        requiresTag: "inferior",
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            // "A vampire you control" — the actor, or one in torpor.
            target: "ownMinion",
            targetFilter: { kind: "vampire", inTorporToo: true },
            strength: 1,
            stacks: true,
            tags: ["inferior"],
            statics: { burnAtEndOfTurn: true },
          },
        ],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            // "Any vampire": directed only when it is somebody else's.
            target: "anyMinion",
            targetFilter: { kind: "vampire", inTorporToo: true },
            stacks: true,
            statics: {
              actionToll: { blood: 2, exempt: ["hunt", "enterCombat"] },
              burnAfterBearerAction: true,
            },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Frenzy.
    //  [pre] Choose X minions and put this card in play. Each chosen minion
    //  gets an optional press each combat and may enter combat with any
    //  minion as a Ⓓ action. Burn this card at the end of the turn.
    //  [PRE] As above, but choose X+1 minions."  Cost: X blood.
    //
    // No Ⓓ, so the chosen minions are your own (design §4). X can be 0.
    krcgId: 100222,
    name: "Bloodlust",
    cardType: "action",
    bloodCost: 0,
    frenzy: true,
    permanent: {
      where: "seat",
      statics: { burnAtEndOfTurn: true, chosenPressPerCombat: 1 },
      tags: ["Bloodlust"],
      rushGrant: { who: { scope: "chosen" }, target: { scope: "any" } },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", chooseOwnMinions: { extra: 0 }, tags: ["Bloodlust"] },
        ],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", chooseOwnMinions: { extra: 1 }, tags: ["Bloodlust"] },
        ],
      },
    ],
  },
  {
    // "Successful referendum means this card is put in play. While your
    // prey controls a vampire in torpor, vampires you control get +1
    // bleed. Vampires can call a referendum to burn this card as a +1
    // stealth political action. A Methuselah can have only one Raising
    // the Portcullis."
    krcgId: 102303,
    name: "Raising the Portcullis",
    requiresClan: ["Lasombra"],
    cardType: "politicalAction",
    bloodCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Raising the Portcullis"],
      aura: { scope: "controller", bleed: 1, whilePreyHasTorporVampire: true },
      vulnerableTo: { who: { kind: "vampire" }, stealth: 1, via: "politicalAction" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refPutInPlay" }] }],
  },
  // --- Equipment rush: cards on a vampire that let the bearer enter
  //     combat (docs/equipment-rush-design.md). Each rush fizzles if the
  //     card has left the actor by resolution [RTR 19960221]. ---
  {
    // "Requires a justicar or Inner Circle member. Choose a ready Camarilla
    // vampire. Successful referendum means you search your library for an
    // equipment card and put this card and the equipment on the chosen
    // vampire (ignore requirements; shuffle afterward); pay half the cost
    // rounded down of the equipment. The attached vampire can enter combat
    // with a vampire as a +1 stealth Ⓓ action. The attached vampire cannot
    // commit diablerie. A vampire can have only one Alastor."
    //
    // The chosen vampire pays a blood cost [LSJ 20040518]; finding nothing
    // still attaches Alastor [LSJ 20050331-2]; a discipline card comes in
    // as its inferior version [RBK equip]; "a vampire" means no allies
    // (§4).
    krcgId: 100038,
    name: "Alastor",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresTitle: ["justicar", "innerCircle"],
    permanent: {
      where: "bearer",
      statics: { cannotDiablerize: true },
      tags: ["Alastor"],
      rushGrant: {
        who: { scope: "bearer" },
        target: { scope: "any", kind: "vampire" },
        stealth: 1,
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refAttachToChosen",
            who: { sect: "camarilla", notHoldingTag: "Alastor" },
            fetchEquipment: true,
          },
        ],
      },
    ],
  },
  {
    // "Unique. The bearer gets +1 bleed and +1 strength. The bearer can
    // enter combat with a minion as a Ⓓ action. This vampire gets superior
    // Potence and superior Chimerstry, and combat cards cost this vampire 1
    // fewer blood. While the bearer is ready, this equipment cannot be
    // moved or stolen. If this equipment is burned, it inflicts 5
    // unpreventable environmental damage on the bearer. During your unlock
    // phase, burn 1 pool or burn this equipment."
    //
    // Chimerstry is admitted and live only when a Chimerstry card joins the
    // pool (§4); the 5 damage follows every burn, its own upkeep included.
    krcgId: 100678,
    name: "Eye of Hazimel",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {
        bleed: 1,
        strength: 1,
        disciplineGrants: [
          { discipline: "pot", level: "superior" },
          { discipline: "chi", level: "superior" },
        ],
        playCostMod: { amount: -1, pays: "blood", cardTypes: ["combat"], minions: "bearer" },
        immovableWhileReady: true,
        burnDamagesBearer: { amount: 5 },
      },
      // "equipment" and "unique" are added centrally (buildHandlerRegistry).
      tags: [],
      rushGrant: { who: { scope: "bearer" }, target: { scope: "any" } },
      unlockUpkeep: { pool: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique weapon. Strike: 3 damage. If the bearer is ready during your
    // unlock phase, this weapon inflicts 3 unpreventable damage on a ready
    // minion you control. The bearer cannot hunt. The bearer can enter
    // combat with a minion as a +1 stealth Ⓓ action. The bearer gets 1
    // press (mandatory), only usable to continue combat during the first
    // round, and can prevent 1 damage each combat."
    //
    // The rush and the prevention do not force a strike with it
    // [LSJ 19971215]; the unlock damage is weapon damage, neither the
    // bearer's nor environmental [LSJ 20090304-1].
    krcgId: 101931,
    name: "Talbot's Chainsaw",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    weapon: { damage: 3, ranged: false, aggravated: false },
    permanent: {
      where: "bearer",
      statics: {
        cannotHunt: true,
        mandatoryFirstRoundPress: true,
        unlockDamageOwnMinion: { amount: 3 },
      },
      tags: ["weapon"],
      rushGrant: { who: { scope: "bearer" }, target: { scope: "any" }, stealth: 1 },
      preventByStrikeSource: { fromGun: 1, otherwise: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Political actions (docs/politics-design.md); the per-card tail is
  //     docs/referendum-terms-design.md ---
  {
    // "Requires an Anarch. Successful referendum means each ready Anarch
    // gains 1 blood and each Methuselah controlling an Anarch gains 1
    // pool." No terms — and the two halves count different things.
    krcgId: 100056,
    name: "Anarch Salon",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "refSectPayout", sect: "anarch", blood: 1, poolPerController: 1 },
        ],
      },
    ],
  },
  {
    // "Boon. Choose a clan. Successful referendum means each Methuselah
    // gains 1 pool for each vampire of the chosen clan they control."
    // p. 49: "You must choose an EXISTING clan, even if no vampires of
    // the chosen clan are in play" — so the terms are the pool's clans.
    krcgId: 100410,
    name: "Consanguineous Boon",
    cardType: "politicalAction",
    bloodCost: 0,
    keywords: ["boon"],
    usable: [],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "refClanBoon", poolPerVampire: 1 }] },
    ],
  },
  {
    // "Requires a titled Sabbat vampire. Choose a Methuselah or a
    // location. If this acting vampire is a cardinal or regent, you can
    // choose both instead. Successful referendum means the chosen
    // Methuselah burns 3 pool and the chosen location is burned."
    krcgId: 102312,
    name: "Cold War",
    cardType: "politicalAction",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    requiresTitled: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refBurnSeatOrLocation",
            poolBurn: 3,
            bothIfTitle: ["cardinal", "regent"],
          },
        ],
      },
    ],
  },
  {
    // "Choose a location and a Methuselah. Successful referendum means
    // the chosen Methuselah takes control of the chosen location."
    krcgId: 100557,
    name: "Disputed Territory",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refMoveLocation" }] }],
  },
  {
    // "Requires a titled Camarilla vampire. Choose a Methuselah and
    // allocate 5 points among two or more other Methuselahs. Successful
    // referendum means each Methuselah burns 1 pool for each point
    // allocated and the chosen Methuselah gains 1 pool."
    krcgId: 102270,
    name: "Camarilla's Iron Fist",
    cardType: "politicalAction",
    bloodCost: 1,
    requiresSect: ["camarilla"],
    requiresTitled: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refAllocateBurn",
            points: 5,
            minTargets: 2,
            beneficiary: { gainPool: 1 },
          },
        ],
      },
    ],
  },
  {
    krcgId: 101056,
    name: "Kine Resources Contested",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refAllocateBurn", points: 4, minTargets: 2 }],
      },
    ],
  },
  {
    krcgId: 100414,
    name: "Conservative Agitation",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refAllocateBurn", points: "numSeats", minTargets: 2 }],
      },
    ],
  },
  {
    krcgId: 100059,
    name: "Anarchist Uprising",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refBurnPerMinion", lockedOnly: false }],
      },
    ],
  },
  {
    krcgId: 100065,
    name: "Ancilla Empowerment",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refBurnPerMinion", lockedOnly: false }],
      },
    ],
  },
  {
    krcgId: 100570,
    name: "Domain Challenge",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refBurnPerMinion", lockedOnly: true }],
      },
    ],
  },
  {
    krcgId: 101271,
    name: "Neonate Breach",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "refChooseSeatsBurn", base: 1, capBonus: { atMost: 4, extra: 3 } },
        ],
      },
    ],
  },
  {
    krcgId: 101353,
    name: "Parity Shift",
    cardType: "politicalAction",
    bloodCost: 0,
    // "Allocate 3 of THEIR pool among 1 or more other Methuselahs" — the
    // CHOSEN seat loses it and the allocated seats gain it, which is the
    // opposite way round from a plain allocate-burn. Declared here rather
    // than inferred from the terms for exactly that reason.
    referendumEffect: "burn",
    referendumSeats: { losers: { key: "chosen", each: 3 }, gainers: { key: "alloc" } },
    requiresTitle: ["prince", "justicar"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }], // bespoke terms
  },
  {
    krcgId: 100131,
    name: "Banishment",
    cardType: "politicalAction",
    bloodCost: 0,
    // Moves a vampire to the uncontrolled region; no pool changes hands.
    referendumEffect: "other",
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }], // bespoke terms
  },
  // --- Table-wide pool swings (docs/table-pool-swings-design.md). Four
  //     referendums that hand every Methuselah a bill or a windfall,
  //     counted from something they control.
  {
    // "If this referendum is successful, each Methuselah burns X+1 pool,
    // where X is the number of Assamites he or she controls."
    //
    // ASSAMITE IS BANU HAQIM in the registry, and the +1 is charged to a
    // Methuselah with none — which is the whole card.
    krcgId: 102019,
    name: "Treaty of Tyre Enforced",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPerMinion",
            effect: "burnPool",
            amount: 1,
            plus: 1,
            who: { kind: "vampire", clan: "Banu Haqim" },
          },
        ],
      },
    ],
  },
  {
    // "Only one Political Stranglehold can be played or called in a game.
    // Successful referendum means each Methuselah gains 3 pool for each
    // vampire they control with capacity 8 or more."
    krcgId: 101417,
    name: "Political Stranglehold",
    cardType: "politicalAction",
    bloodCost: 0,
    oncePerGameByName: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPerMinion",
            effect: "gainPool",
            amount: 3,
            who: { kind: "vampire", minCapacity: 8 },
          },
        ],
      },
    ],
  },
  {
    // "Successful referendum means each Methuselah gains 1 pool. Each
    // Methuselah then burns 1 pool for each equipment, location or
    // retainer card he or she controls."
    krcgId: 100289,
    name: "Can't Take it with You",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "refPerSeatCards",
            effect: "burnPool",
            amount: 1,
            everyoneGains: 1,
            // Equipment and retainers sit on MINIONS; only locations sit
            // in the seat's own play area. The tally has to read both.
            count: { of: "permanents", tags: ["equipment", "location", "retainer"] },
          },
        ],
      },
    ],
  },
  {
    // "If this referendum is successful, each Methuselah burns X pool,
    // where X is the number of vampires in his or her prey's ash heap."
    krcgId: 101167,
    name: "Mark of the Damned",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "refPerSeatCards", effect: "burnPool", amount: 1, count: { of: "preyAshHeapCrypt" } },
        ],
      },
    ],
  },
  {
    krcgId: 100294,
    name: "Cardinal Benediction",
    cardType: "politicalAction",
    bloodCost: 0,
    // A title grant; no pool moves.
    referendumEffect: "other",
    requiresSect: ["sabbat"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }], // bespoke title grant
  },

  // --- Answering a bleed: redirect it, or shrink it ---
  // docs/bleed-answers-design.md
  {
    // "[dom] Only usable if a younger vampire is bleeding you, after
    //  blocks are declined. Lock this reacting vampire. Change the target
    //  of the bleed to another Methuselah other than the acting vampire's
    //  controller (that Methuselah can attempt to block).
    //  [DOM] As above, but the acting vampire can be the same age or
    //  older."
    krcgId: 101578,
    name: "Redirection",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["bleedTargetsYou", "afterBlocksDeclined"],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "redirectBleed", lockSelf: true, youngerOnly: true }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [{ kind: "redirectBleed", lockSelf: true }],
      },
    ],
  },
  {
    // "[dom] [ACTION MODIFIER] Only usable during a bleed action. +1 bleed
    //  (limited).
    //  [DOM] [REACTION] Only usable if a younger vampire is bleeding you,
    //  after blocks are declined. Lock this reacting vampire. Change the
    //  target of the bleed to another Methuselah other than the acting
    //  vampire's controller (that Methuselah can attempt to block)."
    // The two halves go to different minions (`role`), and only the
    // reaction half is a card that changes the target of a bleed — what
    // Narrow Minds, Two Wrongs and Contingency Planning read per mode.
    // docs/bleed-redirects-design.md §4
    krcgId: 101256,
    name: "Murmur of the False Will",
    cardType: "modifierOrReaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        role: "modifier",
        usable: ["onlyDuringBleed"],
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
      {
        level: "superior",
        discipline: "dom",
        role: "reaction",
        usable: ["bleedTargetsYou", "afterBlocksDeclined"],
        effects: [{ kind: "redirectBleed", lockSelf: true, youngerOnly: true }],
      },
    ],
  },
  {
    // "Requires a baron. Only usable if a minion is bleeding you, after
    //  blocks are declined. Lock this reacting vampire. Change the target
    //  of the bleed to another Methuselah other than the acting minion's
    //  controller (that Methuselah can attempt to block)."
    krcgId: 102218,
    name: "Bait and Switch",
    cardType: "reaction",
    bloodCost: 0,
    requiresTitle: ["baron"],
    usable: ["bleedTargetsYou", "afterBlocksDeclined"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "redirectBleed", lockSelf: true }],
      },
    ],
  },
  {
    // "Requires an Anarch.
    //  [ani] Only usable during an action directed at you (or a card you
    //  control). +2 intercept.
    //  [for] Reduce a bleed against you by 2.
    //  [pro] Only usable by a locked vampire. This vampire burns 1 blood
    //  to unlock."
    krcgId: 102219,
    name: "Deep Ecology",
    cardType: "reaction",
    bloodCost: 0,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        variant: "intercept",
        usable: ["actionDirectedAtYou"],
        effects: [{ kind: "modifyIntercept", amount: 2 }],
      },
      {
        level: "basic",
        discipline: "for",
        variant: "reduce",
        usable: ["bleedTargetsYou"],
        // A reduction, not a bonus: not "(limited)" (design §3).
        effects: [{ kind: "modifyBleed", amount: -2, limited: false }],
      },
      {
        level: "basic",
        discipline: "pro",
        variant: "unlock",
        usable: ["byLockedMinion"],
        effects: [{ kind: "unlockMinion", bloodCost: 1 }],
      },
    ],
  },
  {
    // "[obf][pre] Reduce a bleed against you by 3.
    //  [OBF][PRE] Lock this vampire to reduce a bleed against you to 0.
    //  (The acting minion can still increase the bleed amount.)"
    krcgId: 102265,
    name: "Visions of Zapathasura",
    cardType: "reaction",
    bloodCost: 1,
    usable: ["bleedTargetsYou"],
    modes: [
      {
        level: "basic",
        discipline: { all: ["obf", "pre"] },
        effects: [{ kind: "modifyBleed", amount: -3, limited: false }],
      },
      {
        level: "superior",
        discipline: { all: ["obf", "pre"] },
        effects: [{ kind: "setBleedZero", lockSelf: true }],
      },
    ],
  },

  // --- "Ⓓ Put this card on a minion": actions that become permanents ---
  // docs/action-attachments-design.md
  {
    // "+3 stealth action.
    //  [pot] Put this card on this vampire. This vampire gets +1 strength.
    //  This vampire can strike: burn equipment. Burn this card if this
    //  vampire is in torpor. A vampire can have only one Heroic Might.
    //  [POT] As above, with an additional +1 strength, and this vampire
    //  can strike: 2R damage."
    // WHOLE as of 2026-09-03. The [POT] "strike: 2R damage" is a SECOND
    // granted strike on one card, which is why it waited: the grant was a
    // boolean. Both now live in the same `combat.chooseStrike` ability
    // block and are told apart by the verb in the option id — the
    // granted-action merge shape (docs/ledger-closeout.md §8).
    krcgId: 100913,
    name: "Heroic Might",
    cardType: "action",
    bloodCost: 3,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        effects: [
          { kind: "actionStealth", amount: 3 },
          {
            kind: "attachSelf",
            strength: 1,
            burnWhenBearerLeavesReady: true,
            grantsBurnEquipmentStrike: true,
          },
        ],
      },
      {
        level: "superior",
        discipline: "pot",
        effects: [
          { kind: "actionStealth", amount: 3 },
          {
            kind: "attachSelf",
            strength: 2,
            burnWhenBearerLeavesReady: true,
            grantsBurnEquipmentStrike: true,
            grantsRangedDamageStrike: 2,
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Unique. Not usable if any non-mandatory actions
    //  have been performed this turn. Put this card on this Assamite and
    //  unlock them. This Assamite gets +1 bleed. If your prey is ousted,
    //  you gain 4 additional pool. Burn this card during your unlock
    //  phase."
    krcgId: 101043,
    name: "Khabar: Glory",
    cardType: "action",
    bloodCost: 0,
    unique: true,
    // The card PRINTS "Assamite"; the registry clan is Banu Haqim, which
    // is what an imported vampire carries (the Priority Contract trap).
    requiresClan: ["Banu Haqim"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            bleed: 1,
            unlockActor: true,
            burnAtControllerUnlock: true,
            poolWhenPreyOusted: 4,
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action.
    //  [tha] Put this card on this vampire, locked; this vampire takes 1
    //  unpreventable environmental aggravated damage. During your minion
    //  phase, this vampire can lock this card to unlock. A vampire can
    //  have only one Rutor's Hand.
    //  [THA] As above, and this vampire can burn 3 blood to be immune to
    //  this aggravated damage."
    // WHOLE as of 2026-09-03. The superior's opt-out waited because the
    // damage is queued on the action frame and applied after resolution,
    // while a ChoiceFrame raised during resolution only QUEUES — so the
    // obvious build asked the question after the damage had already
    // landed. The offer now rides ON the damage item, and the engine's
    // damage loop raises the frame INSTEAD of inflicting
    // (docs/ledger-closeout.md §10).
    krcgId: 101664,
    name: "Rutor's Hand",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "attachSelf", locked: true },
          { kind: "lockCardToUnlockBearer" },
          { kind: "selfDamageAfterAction", amount: 1, aggravated: true },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "attachSelf", locked: true },
          { kind: "lockCardToUnlockBearer" },
          { kind: "selfDamageAfterAction", amount: 1, aggravated: true, optOutBlood: 3 },
        ],
      },
    ],
  },
  {
    // "[ani] Ⓓ Steal 1 blood or life from a minion controlled by your
    //  prey.
    //  [ANI] As above, and put this card on this vampire. This vampire
    //  gets +1 bleed against your prey. Minions can burn this card as a Ⓓ
    //  action. A vampire can have only one Tier of Souls."
    krcgId: 101984,
    name: "Tier of Souls",
    cardType: "action",
    bloodCost: 0,
    permanent: {
      // The entry's real statics come from `attachSelf`; this block exists
      // for the counter-play clause alone (design §5).
      where: "bearer",
      statics: {},
      tags: [],
      vulnerableTo: { stealth: 0 },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "actionStealBlood", amount: 1, from: "prey" }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [
          { kind: "actionStealBlood", amount: 1, from: "prey" },
          { kind: "attachSelf", statics: { bleedAgainstPrey: 1 } },
        ],
      },
    ],
  },
  {
    // "+1 stealth action.
    //  [pre] Ⓓ Put this card on a minion; you still control this card. The
    //  attached minion gets -1 stealth. Minions can burn this card as a Ⓓ
    //  action.
    //  [PRE] As above, and if the attached minion is blocked, they burn 1
    //  blood or life before block resolution."
    krcgId: 102358,
    name: "Phantasmagoria",
    cardType: "action",
    bloodCost: 1,
    requiresClan: ["Ravnos"],
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      vulnerableTo: { stealth: 0 },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "attachSelf", target: "anyMinion", statics: { stealth: -1 } },
        ],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            target: "anyMinion",
            statics: {
              stealth: -1,
              blockedToll: { amount: 1, payWith: "bloodOrLife" },
            },
          },
        ],
      },
    ],
  },

  // --- Locations that buy votes ---
  // docs/politics-locations-design.md
  {
    // "Unique location. You can lock this location during the polling step
    //  of a political action to give each titled Camarilla vampire you
    //  control +1 vote."
    krcgId: 100632,
    name: "Elysium: The Palace of Versailles",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      lockGrant: {
        grant: "votes",
        amount: 1,
        sect: "camarilla",
        titled: true,
        ownOnly: true,
        perClanMinion: true,
        politicalOnly: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card in play. Once each turn, you can burn 1 pool
    //  to get +3 votes during the polling step of any referendum."
    // The Ministry clan tag is thematic, not a requirement — the Ravnos
    // Carnival precedent: a Master has no acting minion to gate.
    krcgId: 100722,
    name: "Ferraille",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      lockGrant: {
        grant: "votes",
        amount: 3,
        poolCost: 1,
        oncePerTurn: true,
        noLock: true, // it burns pool, it does not lock
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Each non-titled Toreador antitribu you control gets
    //  +1 vote. Any vampire can burn this card as a Ⓓ action that costs 1
    //  blood." Wave 115 (Libertine Ball). "You control" scopes the vote to
    //  the controller; "any vampire" includes the controller's own, and the
    //  KRCG clan icon on a master is not a requirement (p. 10).
    krcgId: 100779,
    name: "Foundation Exhibit",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      aura: { scope: "controller", clan: "Toreador antitribu", untitledOnly: true, votes: 1 },
      vulnerableTo: { who: { kind: "vampire" }, cost: { blood: 1 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card in play with 3 counters. Toreador antitribu
    //  get +1 bleed. During your discard phase, burn 1 counter from this
    //  card. Burn this card if it has no counters." Wave 115. No "you
    //  control", so the bleed is GLOBAL (The Khabar: Community's reading).
    krcgId: 101346,
    name: "Palla Grande",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: { startsWithCounters: 3 },
      tags: [],
      aura: { scope: "global", clan: "Toreador antitribu", bleed: 1 },
      discardPhaseCountdown: true,
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Titled Brujah get +1 bleed and +1 vote. Ventrue
    //  get -1 vote."
    // Neither clause says "you control", so both are GLOBAL. Two aura
    // clauses with different filters, which is why `auras` exists.
    krcgId: 101277,
    name: "New Carthage",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      auras: [
        { scope: "global", clan: "Brujah", titledOnly: true, bleed: 1, votes: 1 },
        { scope: "global", clan: "Ventrue", votes: -1 },
      ],
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Only one Día de los Muertos can be played in a game. The first
    //  referendum a Sabbat vampire you control calls on this turn passes
    //  automatically (skip the polling step)."
    // The uniqueness clause is a bespoke overlay (the Open War shape);
    // the effect is the primitive below.
    krcgId: 100541,
    name: "Día de los Muertos",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    usable: [],
    // WAVE 21: the sect it names is the CARD's clause, not the engine's —
    // it used to be written into the consumption site, which made two
    // later cards with no sect condition unbuildable.
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "autoPassReferendum", sect: "sabbat" }] },
    ],
  },
  // --- REFERENDUM OUTCOME RIDERS (wave 21, docs/referendum-riders-design.md)
  //
  // Four cards played while a referendum is live whose effect waits for
  // the RESULT. The engine could already carry a payload past the tally
  // (Scorn of Adonis) but not one that asked which way it went.
  {
    // "Only usable during a referendum before any votes or ballots are
    // cast. If the referendum fails, the Methuselah calling the
    // referendum burns 1 pool plus 1 additional pool for each vote
    // difference."
    krcgId: 100619,
    name: "Elder Kindred Network",
    requiresClan: ["Ventrue"],
    cardType: "reaction",
    bloodCost: 0,
    usable: ["beforeVotesCast"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "burnCallerOnFail", base: 1, perMargin: 1 }],
      },
    ],
  },
  {
    // "Only usable during a referendum before votes and ballots are cast.
    // Gain 1 pool. Any other Methuselah who casts one or more votes or
    // ballots in favor of and does not cast votes or ballots against the
    // referendum gains 1 pool when the results of the referendum are
    // tallied."
    //
    // Two halves at two moments: the player's own pool NOW, everyone
    // else's at the tally, once the votes are known.
    krcgId: 100251,
    name: "Bribes",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["beforeVotesCast"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "gainPool", amount: 1 },
          { kind: "payVotedForOnly", amount: 1 },
        ],
      },
    ],
  },
  {
    // "Only usable during the polling step of a political action before
    // votes and ballots are cast. If the referendum passes, the next
    // referendum a vampire you control calls passes automatically (skip
    // the polling step)."
    //
    // NO turn limit — the card does not say "this turn", so the grant
    // waits however long it takes.
    krcgId: 101156,
    name: "Malkavian Rider Clause",
    requiresClan: ["Malkavian"],
    cardType: "reaction",
    bloodCost: 1,
    usable: ["beforeVotesCast"],
    modes: [
      { level: "basic", discipline: null, effects: [{ kind: "autoPassNextOnPass" }] },
    ],
  },
  // --- Referendum outcomes (wave 110, docs/referendum-outcomes-design.md) ---
  {
    // "Only usable during a referendum before any votes and ballots are cast.
    //  [pre] If the referendum passes, the controller of the vampire calling
    //  the referendum burns 1 pool.
    //  [PRE] As above, and any other Methuselahs who cast votes or ballots in
    //  favor of the referendum burn 1 pool when the votes are tallied."
    //
    // Two halves at two moments: the superior burn is at the TALLY, before
    // the effects [RTR 20010710]; the caller's is AFTER them, oust included
    // [LSJ 20090115-2]. Both only on a pass (owner ruling 2026-10-24).
    krcgId: 102014,
    name: "Treachery",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["beforeVotesCast"],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        effects: [{ kind: "burnCallerAfterEffects", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "pre",
        effects: [
          { kind: "burnCallerAfterEffects", amount: 1 },
          { kind: "burnPoolVotedForOnPass", amount: 1 },
        ],
      },
    ],
  },
  {
    // "Only usable during a referendum, before votes and ballots are cast.
    //  If the referendum passes and the effect of the referendum causes you
    //  to lose pool, the controller of the acting vampire loses the same
    //  amount of pool (in addition to the effects of the referendum)."
    //
    // Measured over the referendum's OWN effect — not a post-tally rider
    // (owner ruling 2026-10-24) — as the pool actually lost, gains never
    // netted against it [ANK 20180813].
    krcgId: 101406,
    name: "Poison Pill",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["beforeVotesCast"],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "mirrorPoolLossToCaller" }] }],
  },
  {
    // "Only usable when a referendum fails. The controller of the acting
    //  vampire burns 2 pool."
    //
    // A failure, not a cancellation: Telepathic Vote Counting's never
    // resolves, so nothing is offered after it.
    krcgId: 101413,
    name: "Political Backlash",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["whenReferendumFails"],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["whenReferendumFails"],
        effects: [{ kind: "burnActingSeatPool", amount: 2 }],
      },
    ],
  },
  {
    // "Only usable during a referendum, before any votes and ballots are
    //  cast. If this referendum passes, put this card on the acting vampire
    //  and put a counter on this card. This vampire gets an additional vote
    //  for each counter on this card in referendums he or she calls. Add a
    //  counter to this card when a referendum called by this vampire passes.
    //  If a referendum called by this vampire fails, burn this card and send
    //  this vampire to torpor. A vampire can have only one Aura of
    //  Invincibility."
    //
    // The play and the attach are here; the life cycle once attached, and
    // the one-per-vampire gate, are in the bespoke handler.
    krcgId: 100112,
    name: "Aura of Invincibility",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["beforeVotesCast"],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "attachFromAshHeapOnPass",
            statics: { votesWhenCalling: { amount: 1, perCounter: true } },
            counters: 1,
          },
        ],
      },
    ],
  },
  {
    // "Only usable on a successful referendum. The next referendum a
    // vampire you control calls THIS TURN passes automatically."
    //
    // The same grant as Malkavian Rider Clause, earned at a different
    // moment: this one is played in the after-resolution window, which
    // only opens on a pass — so "on a successful referendum" is the
    // window rather than a condition to test.
    krcgId: 100478,
    name: "Cryptic Rider",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["afterReferendumPassed"],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["afterReferendumPassed"],
        effects: [{ kind: "autoPassNextNow", thisTurnOnly: true }],
      },
    ],
  },
  {
    // "Unique location. Requires a ready Sabbat vampire. Once each turn, a
    //  Sabbat vampire can call a referendum to have their controller gain
    //  2 pool as a +1 stealth political action. Changeling allies can burn
    //  this location as a +1 stealth Ⓓ action."
    // The changeling clause is written and correctly enumerates nothing:
    // no V5 ally carries that tag (the Wall Street Night precedent).
    krcgId: 100165,
    name: "Black Forest Base",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresControlledSect: ["sabbat"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      politicalGrant: {
        who: { sect: "sabbat" },
        stealth: 1,
        oncePerTurn: true,
        effect: { gainPool: 2 },
      },
      vulnerableTo: { who: { kind: "ally", tag: "changeling" }, stealth: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Hunting grounds and the other locations that feed blood ---
  // docs/blood-locations-design.md
  {
    // "Requires a ready Anarch. Unique location. Hunting ground. During
    //  your unlock phase, a ready Anarch you control can gain 1 blood,
    //  and, if you control a ready baron, another ready Anarch you control
    //  can gain 1 blood as well. A vampire can gain blood from only one
    //  hunting ground each turn."
    krcgId: 100297,
    name: "Carfax Abbey",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    requiresControlledSect: ["anarch"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround"],
      huntingGround: {
        amount: 1,
        sect: "anarch",
        // The second grant necessarily goes to a different vampire: the
        // per-vampire hunting-ground limit is what enforces "another".
        extraIfControlsTitle: ["baron"],
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Hunting ground. Requires a ready vampire with a
    //  city title. During your unlock phase, a ready titled vampire you
    //  control can gain 2 blood."
    // Two different tests: the requirement wants a CITY title, the grant
    // takes ANY title (design §8.2).
    krcgId: 101350,
    name: "Papillon",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    unique: true,
    requiresControlledTitle: CITY_TITLES,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround"],
      huntingGround: { amount: 2, title: "any" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Hunting ground. During your unlock phase, a ready
    //  Salubri you control can gain 1 blood. You can lock this card to
    //  cancel a frenzy card as it is played on a Salubri you control (cost
    //  is still paid)."
    // Closes the last half of the frenzy gate's deferral.
    krcgId: 102252,
    name: "Meditative Grove",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "huntingGround"],
      huntingGround: { amount: 1, clan: "Salubri" },
      frenzyCancel: { clan: "Salubri" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. You can lock this location after resolution of a
    //  successful action requiring Hecata or Oblivion [obl] to add 1 blood
    //  to a Hecata you control."
    krcgId: 102298,
    name: "Cappadocian Crypt",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      afterActionBlood: {
        amount: 1,
        clan: "Hecata",
        requiresClan: ["Hecata"],
        requiresDiscipline: ["obl"],
        successOnly: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Sabbat vampires you control get +1 hunt."
    // An aura: a trait of the minion, so it applies to every hunt they
    // make (design §8.3).
    krcgId: 100945,
    name: "The Hungry Coyote",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      aura: { scope: "controller", sect: "sabbat", hunt: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Rush actions and what happens after the combat ---
  // docs/rush-outcome-design.md
  {
    // "+1 stealth action. Ⓓ Enter combat with a minion. At the end of that
    //  combat, if only one combatant is ready, the controller of the
    //  opposing minion burns 1 pool."
    // Read literally: EITHER combatant being the last one standing
    // satisfies it (design §3).
    krcgId: 102309,
    name: "Abuse of Power",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionEnterCombat",
            targets: "minion",
            outcome: {
              when: "oneCombatantReady",
              effect: { kind: "burnOpposingControllerPool", amount: 1 },
            },
          },
        ],
      },
    ],
  },
  {
    // "Ⓓ Enter combat with a vampire; at the end of that combat, if the
    //  opposing vampire is not ready, you can put this card on this acting
    //  vampire. This vampire gets +1 bleed. A vampire can have only one
    //  Pillars Fall."
    krcgId: 102333,
    name: "Pillars Fall",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "actionEnterCombat",
            targets: "vampire",
            outcome: {
              when: "opposingNotReady",
              effect: { kind: "attachToActor", statics: { bleed: 1 } },
            },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action.
    //  [aus] Ⓓ Enter combat with a vampire.
    //  [AUS] As above, and at the end of that combat, if this vampire is
    //  ready and the opposing vampire is not, add 2 blood to a Salubri in
    //  your uncontrolled region."
    krcgId: 102356,
    name: "Hunting the Beast",
    cardType: "action",
    bloodCost: 0,
    requiresClan: ["Salubri"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionEnterCombat", targets: "vampire" },
        ],
      },
      {
        level: "superior",
        discipline: "aus",
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionEnterCombat",
            targets: "vampire",
            outcome: {
              when: "actorReadyOpposingNot",
              effect: { kind: "bloodToUncontrolled", amount: 2, clan: "Salubri" },
            },
          },
        ],
      },
    ],
  },
  // --- Wave 114: hand rush cards ---
  // Every target term goes through `rushTargetOk`, at announcement and
  // again at resolution; the rush combat runs inside resolution.
  // docs/hand-rush-design.md
  {
    // "Requires a ready Sabbat vampire. Ⓓ Enter combat with an older
    //  vampire controlled by another Methuselah. At the end of that combat,
    //  if only one combatant is ready, that ready vampire gains blood equal
    //  to the opposing vampire's capacity from the blood bank."
    // "That ready vampire" is EITHER combatant (§4.3), and the gain comes
    // after combat ends, so no combat card follows it [LSJ 20100324].
    krcgId: 100801,
    name: "Games of Instinct",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "actionEnterCombat",
            targets: "vampire",
            othersOnly: true,
            olderOnly: true,
            outcome: {
              when: "oneCombatantReady",
              effect: { kind: "readyGainsBlood", opposingCapacity: true },
            },
          },
        ],
      },
    ],
  },
  {
    // "Ⓓ Enter combat with a vampire who has 3 or fewer blood or with a
    //  locked minion. This acting minion gets 1 optional press, only usable
    //  to continue combat, during that combat."
    // Unblocked, a target that now has more than 3 blood AND is unlocked
    // makes the action fizzle [LSJ 20070411] [LSJ 20090514].
    krcgId: 100886,
    name: "Harass",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "actionEnterCombat",
            targets: "minion",
            maxBlood: 3,
            orAnyLocked: true,
            riders: { pressContinueOnly: 1 },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a ready Sabbat vampire. Ⓓ Enter combat
    //  with a ready Sabbat vampire controlled by another Methuselah. That
    //  vampire may end combat before range is chosen during the first
    //  round of combat. If he or she does so, put this card on him or her;
    //  that vampire gets -1 bleed."
    // Only the card's own offer attaches it [RTR 20020501] (§4.4).
    krcgId: 101241,
    name: "Monomancy",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionEnterCombat",
            targets: "vampire",
            othersOnly: true,
            sect: "sabbat",
            opposingMayEnd: { statics: { bleed: -1 } },
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a ready vampire. Ⓓ Enter combat with an
    //  ally controlled by your prey. The acting vampire gets +2 strength in
    //  that combat."
    krcgId: 101522,
    name: "Purity of the Beast",
    cardType: "action",
    bloodCost: 0,
    requiresVampire: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionEnterCombat",
            targets: "ally",
            controlledBy: "prey",
            riders: { strength: 2 },
          },
        ],
      },
    ],
  },
  {
    // "Requires a Sabbat vampire. Ⓓ Enter combat with a ready minion
    //  controlled by another Methuselah. In that combat, your hand size is
    //  increased by one. If this acting vampire is not ready at the end of
    //  the action, you burn 1 pool."
    // The hand size is a rider on the rush's own combat; the pool burn is
    // read at the end of the ACTION, so a blocked Rumble pays it too (§4.5).
    krcgId: 101661,
    name: "Rumble",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "actionEnterCombat",
            targets: "minion",
            othersOnly: true,
            riders: { handSize: 1 },
            burnPoolIfActorNotReady: 1,
          },
        ],
      },
    ],
  },
  {
    // "[ani] Ⓓ Enter combat with any vampire, with an optional maneuver in
    //  that combat.
    //  [ANI] Choose a ready vampire controlled by your predator and another
    //  controlled by your prey (not usable when only one other Methuselah
    //  is in the game). The chosen vampires enter combat. If only one is
    //  ready at the end of that combat, he or she gains 4 blood."
    // The superior prints no Ⓓ: undirected, and its actor does not fight.
    // The prey's vampire goes first [LSJ 20070319] (§4.6).
    krcgId: 101947,
    name: "Taunt the Caged Beast",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "actionEnterCombat", targets: "vampire", riders: { maneuver: 1 } }],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [{ kind: "actionPairCombat", readyGainsBlood: 4 }],
      },
    ],
  },
  {
    // "Requires a Sabbat vampire. Ⓓ Bleed with +1 bleed. Anarchs get -1
    //  intercept during this action. If this vampire is Tzimisce and the
    //  bleed is successful, this Tzimisce can burn 1 blood during your
    //  next discard phase to unlock."
    //
    // The intercept clause is registered at ANNOUNCEMENT, with the block
    // restrictions — an effect that shapes the block window and is
    // registered at resolution never applies in the case it is written
    // for. docs/last-buildable-design.md §1
    krcgId: 100726,
    name: "Fiendish Tongue",
    cardType: "action",
    bloodCost: 0,
    poolCost: 0,
    requiresSect: ["sabbat"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionBleed", bonus: 1 },
          { kind: "modifyFilteredIntercept", amount: -1, sects: ["anarch"] },
          { kind: "discardPhaseUnlockOnBleed", clan: "Tzimisce", bloodCost: 1 },
        ],
      },
    ],
  },
  {
    // "+1 stealth action.
    //  [aus] Ⓓ Look at your prey's hand and discard one card of your
    //  choice from it.
    //  [AUS] Put this card in play. Your prey plays with an open hand.
    //  Any minion can burn this card as a Ⓓ action."
    //
    // THE FIRST CARD IN THE POOL THAT REVEALS HIDDEN INFORMATION. The
    // basic's look is a ChoiceFrame addressed to the actor and the log
    // records only the discard; the superior is structural and continuous,
    // which is what masking is good at. docs/last-buildable-design.md §2
    krcgId: 101627,
    name: "Revelations",
    cardType: "action",
    bloodCost: 1,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: { opensPreyHand: true },
      tags: ["Revelations"],
      // "ANY minion can burn this card as a Ⓓ action" — the default scope
      // (any minion, any Methuselah), so `who` is deliberately absent.
      vulnerableTo: {},
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "aus",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "peekAndDiscard", whose: "prey", count: 1 },
        ],
      },
      {
        level: "superior",
        discipline: "aus",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", tags: ["Revelations"] },
        ],
      },
    ],
  },
  {
    // "[ani] Ⓓ Bleed with +1 bleed.
    //  [ANI] Frenzy. Ⓓ Enter combat with and lock a vampire. The target
    //  vampire is considered the acting minion during that combat."
    //
    // The inversion is the two arguments to `pushCombat` in the other
    // order — the ledger carried it as a blocker for five waves.
    // docs/last-buildable-design.md §3
    krcgId: 100515,
    name: "Deep Song",
    cardType: "action",
    bloodCost: 0,
    poolCost: 0,
    frenzy: true,
    usable: [],
    modes: [
      { level: "basic", discipline: "ani", effects: [{ kind: "actionBleed", bonus: 1 }] },
      {
        level: "superior",
        discipline: "ani",
        effects: [
          {
            kind: "actionEnterCombat",
            targets: "vampire",
            lockTarget: true,
            invertRoles: true,
          },
        ],
      },
    ],
  },
  {
    // "Requires a baron. Choose X ready unlocked Anarchs you control and
    //  allocate 2X points among one or more Methuselahs, locations, and
    //  equipment. Successful referendum means each chosen Anarch is
    //  locked, each Methuselah burns 1 pool for each point allocated, and
    //  each location or equipment allocated a point is burned."
    krcgId: 101631,
    name: "Revolutionary Council",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresTitle: ["baron"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refLockAndAllocate", sect: "anarch", pointsEach: 2 }],
      },
    ],
  },
  {
    // "[cel][tha] Ⓓ Enter combat with a minion. This acting vampire gets 1
    //  optional press during that combat.
    //  [CEL][THA] As above, and the opposing minion cannot strike: combat
    //  ends during the first round of that combat."
    krcgId: 102228,
    name: "Hunter's Mark",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["cel", "tha"] },
        effects: [
          { kind: "actionEnterCombat", targets: "minion", riders: { press: 1 } },
        ],
      },
      {
        level: "superior",
        discipline: { all: ["cel", "tha"] },
        effects: [
          {
            kind: "actionEnterCombat",
            targets: "minion",
            riders: { press: 1, noCombatEndsFirstRound: true },
          },
        ],
      },
    ],
  },
  {
    // "Requires an Anarch. More than one Discipline can be used to play
    //  this card. Ⓓ Enter combat with a locked minion.
    //  [cel] This Anarch gets 1 optional maneuver during that combat.
    //  [obf] This is a +1 stealth action.
    //  [pot] This Anarch gets +1 strength during that combat."
    // The ADDITIVE mode shape (design §6): every rider the actor's
    // Disciplines allow applies, and there is nothing for the player to
    // choose between — so no mode segment is offered.
    krcgId: 101147,
    name: "Make the Misere",
    cardType: "action",
    bloodCost: 0,
    multiDiscipline: true,
    requiresSect: ["anarch"],
    usable: [],
    modes: [
      {
        // The unconditional clause: the rush itself.
        level: "basic",
        discipline: null,
        effects: [{ kind: "actionEnterCombat", targets: "minion", lockedOnly: true }],
      },
      // The three conditional clauses. Each is a RIDER on the rush above,
      // never a second `actionEnterCombat`: the combined mode holds every
      // applicable clause at once, and two rushes would mean two targets.
      {
        level: "basic",
        discipline: "cel",
        variant: "cel",
        effects: [{ kind: "rushRiders", maneuver: 1 }],
      },
      {
        level: "basic",
        discipline: "obf",
        variant: "obf",
        effects: [{ kind: "actionStealth", amount: 1 }],
      },
      {
        level: "basic",
        discipline: "pot",
        variant: "pot",
        effects: [{ kind: "rushRiders", strength: 1 }],
      },
    ],
  },

  // --- Combat effects that recur every round ---
  // docs/round-recurring-combat-design.md
  {
    // "Only usable before range is determined. A vampire can play only one
    //  Bear's Skin each combat.
    //  [ani][pro] This round, this vampire gets +1 strength and can
    //  prevent 1 damage.
    //  [ANI][PRO] This combat, this vampire gets +1 strength and can
    //  prevent 1 damage each round."
    // The inferior is the existing round-scoped `combatCredits`; only the
    // superior's recurring rate is new.
    krcgId: 100145,
    name: "Bear's Skin",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "combat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["ani", "pro"] },
        effects: [{ kind: "combatCredits", strength: 1, prevent: 1 }],
      },
      {
        level: "superior",
        discipline: { all: ["ani", "pro"] },
        effects: [
          { kind: "addStrength", amount: 1 },
          { kind: "preventEachRound", amount: 1 },
        ],
      },
    ],
  },
  {
    // "Only usable before range is determined. A vampire can play only one
    //  Carrion Crows each combat.
    //  [ani] This combat, the opposing minion takes 1R environmental
    //  damage each round during normal strike resolution.
    //  [ANI] As above, but for 2R environmental damage."
    // The combat-card form of the retainer static `combatRoundDamage`, and
    // it lands at the same moment.
    krcgId: 100301,
    name: "Carrion Crows",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "combat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [
          {
            kind: "roundDamage",
            amount: 1,
            targets: "opposing",
            ranged: true,
            when: "strikeResolution",
          },
        ],
      },
      {
        level: "superior",
        discipline: "ani",
        effects: [
          {
            kind: "roundDamage",
            amount: 2,
            targets: "opposing",
            ranged: true,
            when: "strikeResolution",
          },
        ],
      },
    ],
  },
  {
    // "Only usable before range is determined.
    //  [pro] This combat, if a damage is successfully inflicted on this
    //  vampire in a given round, any additional damage inflicted on this
    //  vampire in the same round is automatically prevented. Aggravated
    //  damage cannot be prevented this way.
    //  [PRO] As above, but aggravated damage is prevented this way as
    //  well."
    krcgId: 100749,
    name: "Flesh of Marble",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pro",
        effects: [{ kind: "autoPreventAfterFirst", aggravated: false }],
      },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "autoPreventAfterFirst", aggravated: true }],
      },
    ],
  },
  {
    // "Only usable before range is determined during the first round. A
    //  vampire can play only one Weather Control each combat.
    //  [tha] Both combatants and each retainer on them take 1
    //  unpreventable environmental damage before range is determined each
    //  round this combat.
    //  [THA] As above, but the amount of damage inflicted is increased by
    //  1 in each subsequent round."
    // It hits its own player too: "both combatants" names no exemption.
    krcgId: 102164,
    name: "Weather Control",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "combat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        usable: ["onlyFirstRound"],
        effects: [
          {
            kind: "roundDamage",
            amount: 1,
            targets: "both",
            ranged: true,
            when: "beforeRange",
            retainers: true,
            unpreventable: true,
          },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        usable: ["onlyFirstRound"],
        effects: [
          {
            kind: "roundDamage",
            amount: 1,
            targets: "both",
            ranged: true,
            when: "beforeRange",
            retainers: true,
            unpreventable: true,
            escalate: true,
          },
        ],
      },
    ],
  },
  {
    // "Only usable before range is determined during the first round.
    //  [for] This combat, this vampire can prevent 1 damage each round.
    //  This combat, frenzy cards cannot be used on this vampire; cancel
    //  the effects of frenzy cards that have already been used on this
    //  vampire this combat.
    //  [FOR] As above, but this vampire can prevent 2 damage each round."
    // Closes the Tranquility Shield deferral in docs/frenzy-design.md.
    krcgId: 102362,
    name: "Tranquility Shield",
    cardType: "combat",
    bloodCost: 1,
    requiresClan: ["Salubri"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "for",
        usable: ["onlyFirstRound"],
        effects: [{ kind: "preventEachRound", amount: 1 }, { kind: "frenzyShield" }],
      },
      {
        level: "superior",
        discipline: "for",
        usable: ["onlyFirstRound"],
        effects: [{ kind: "preventEachRound", amount: 2 }, { kind: "frenzyShield" }],
      },
    ],
  },

  // --- Intercept reactions and what they carry into the combat ---
  // docs/blocker-riders-design.md
  {
    // "Only usable if a minion controlled by your predator is acting.
    //  [ani] +1 intercept.
    //  [ANI] As above, with 1 optional maneuver during the resulting
    //  combat if this vampire blocks."
    krcgId: 100995,
    name: "Instinctive Reaction",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["predatorIsActing"],
    modes: [
      { level: "basic", discipline: "ani", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "ani",
        effects: [
          { kind: "modifyIntercept", amount: 1 },
          { kind: "blockerCombatRider", maneuver: 1 },
        ],
      },
    ],
  },
  {
    // "[aus] +1 intercept.
    //  [AUS] As above, and this vampire can prevent 1 damage during the
    //  first round of the resulting combat if they block."
    krcgId: 101475,
    name: "Precognition",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "aus", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "aus",
        effects: [
          { kind: "modifyIntercept", amount: 1 },
          { kind: "blockerCombatRider", prevent: 1 },
        ],
      },
    ],
  },
  {
    // "[obl] +1 intercept.
    //  [OBL] As above, and if this vampire blocks, they can burn 1 blood
    //  to unlock after block resolution."
    krcgId: 102284,
    name: "Truth in Darkness",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [{ kind: "modifyIntercept", amount: 1 }] },
      {
        level: "superior",
        discipline: "obl",
        effects: [
          { kind: "modifyIntercept", amount: 1 },
          { kind: "blockerCombatRider", unlockForBlood: 1 },
        ],
      },
    ],
  },
  {
    // "[pro] [ACTION MODIFIER] Only usable if a minion attempts to block.
    //  The blocking minion gets -1 intercept. If this action is blocked,
    //  this vampire gets 1 optional maneuver and cannot use equipment
    //  during the resulting combat.
    //  [PRO] [REACTION] +1 intercept. If this vampire blocks, they get 1
    //  optional maneuver and cannot use equipment during the resulting
    //  combat."
    //
    // The first card whose modifier half is played by the ACTING minion
    // on a dual-typed card — see the design doc §5.
    krcgId: 102223,
    name: "Form of the Bat",
    cardType: "modifierOrReaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pro",
        role: "modifier",
        effects: [
          { kind: "modifyBlockerIntercept", amount: -1 },
          { kind: "actorCombatRider", maneuver: 1, noEquipment: true },
        ],
      },
      {
        level: "superior",
        discipline: "pro",
        role: "reaction",
        effects: [
          { kind: "modifyIntercept", amount: 1 },
          { kind: "blockerCombatRider", maneuver: 1, noEquipment: true },
        ],
      },
    ],
  },
  {
    // "[obf][pre] Reduce the acting minion's stealth to 0. (The acting
    //  minion can still increase their stealth.)
    //  [OBF][PRE] As above, and if this vampire blocks, they can strike:
    //  combat ends during the first round of the resulting combat."
    krcgId: 102254,
    name: "Night Terrors",
    requiresClan: ["Ravnos"],
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["obf", "pre"] },
        effects: [{ kind: "setStealthZero" }],
      },
      {
        level: "superior",
        discipline: { all: ["obf", "pre"] },
        effects: [
          { kind: "setStealthZero" },
          { kind: "blockerCombatRider", combatEndsStrike: true },
        ],
      },
    ],
  },

  // --- The after-referendum window and the margin ---
  // docs/referendum-margin-design.md
  {
    // "Only usable after resolution of a political action whose referendum
    //  passed.
    //  [pre] This vampire gains 1 blood for each vote by which the
    //  referendum passed.
    //  [PRE] As above, but move up to 2 of those blood to your pool
    //  instead of this vampire."
    krcgId: 102131,
    name: "Voter Captivation",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pre",
        usable: ["afterReferendumPassed"],
        effects: [{ kind: "bloodPerVoteMargin" }],
      },
      {
        level: "superior",
        discipline: "pre",
        usable: ["afterReferendumPassed"],
        effects: [{ kind: "bloodPerVoteMargin", toPool: 2 }],
      },
    ],
  },
  {
    // "Only usable after resolution of a political action whose referendum
    //  passed. For each vote by which the referendum passed, distribute 1
    //  blood from the blood bank among the ready Lasombra you control and
    //  your pool. A vampire cannot gain more than 1 blood this way. You
    //  cannot gain more than 1 pool this way or more than 2 pool this way
    //  if this acting Lasombra is titled."
    krcgId: 102274,
    name: "Amici Noctis",
    cardType: "actionModifier",
    bloodCost: 0,
    requiresClan: ["Lasombra"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["afterReferendumPassed"],
        effects: [
          {
            kind: "distributePerVoteMargin",
            clan: "Lasombra",
            poolCap: 1,
            poolCapIfTitled: 2,
          },
        ],
      },
    ],
  },
  {
    // "Only usable after resolution of a political action whose referendum
    //  passed.
    //  [dom] or [pot] Add 2 blood to a Sabbat vampire in your uncontrolled
    //  region.
    //  [DOM] or [POT] Add 1 blood to each Sabbat vampire in your
    //  uncontrolled region."
    krcgId: 102331,
    name: "Magnetic Authority",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["dom", "pot"],
        usable: ["afterReferendumPassed"],
        effects: [{ kind: "uncontrolledSectBlood", amount: 2, sect: "sabbat" }],
      },
      {
        level: "superior",
        discipline: ["dom", "pot"],
        usable: ["afterReferendumPassed"],
        effects: [{ kind: "uncontrolledSectBlood", amount: 1, sect: "sabbat", each: true }],
      },
    ],
  },

  // --- The after-action-resolution window ---
  // docs/after-resolution-design.md
  {
    // "Only usable after action resolution.
    //  [for] Only usable if the action was successful. Unlock this vampire.
    //  [FOR] Only usable if the action was blocked. Unlock this vampire."
    krcgId: 100788,
    name: "Freak Drive",
    cardType: "actionModifier",
    bloodCost: 1,
    usable: ["afterResolutionByActor"],
    modes: [
      {
        level: "basic",
        discipline: "for",
        usable: ["ifActionSucceeded"],
        effects: [{ kind: "unlockActor" }],
      },
      {
        level: "superior",
        discipline: "for",
        usable: ["ifActionBlocked"],
        effects: [{ kind: "unlockActor" }],
      },
    ],
  },
  {
    // "[obl] +1 stealth.
    //  [OBL] Only usable after resolution of a successful directed action.
    //  Put this card on this vampire. During an action directed at the
    //  same Methuselah or same set of Methuselahs, this vampire can burn
    //  this card to get +1 stealth."
    krcgId: 102280,
    name: "Shadow Cast",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "obl",
        usable: ["afterResolutionByActor", "ifActionSucceeded", "ifActionDirected"],
        effects: [
          {
            kind: "afterResolutionAttach",
            tags: ["shadowCast"],
            recordTarget: true,
          },
        ],
      },
    ],
  },
  {
    // "[obl] +1 stealth.
    //  [OBL] Only usable after resolution of a successful action. Put this
    //  card on this vampire. Minions without Auspex [aus] cannot perform
    //  actions directed at this vampire. During your unlock phase, burn
    //  this card."
    krcgId: 102281,
    name: "Shadow Cloak",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "obl",
        usable: ["afterResolutionByActor", "ifActionSucceeded"],
        effects: [
          {
            kind: "afterResolutionAttach",
            tags: ["shadowCloak"],
            statics: { untargetableExceptDiscipline: "aus" },
            burnInUnlockPhase: true,
          },
        ],
      },
    ],
  },
  {
    // "[for] or [pre] +1 bleed (limited).
    //  [FOR] or [PRE] As above, and if the bleed is successful (for 1 or
    //  more), you can put this card on this vampire after action
    //  resolution. This vampire can burn this card during a bleed action
    //  they perform to have a block attempt fail; the blocking minion
    //  cannot attempt to block this action again. A vampire can have only
    //  one Fever Pitch."
    krcgId: 102321,
    name: "Fever Pitch",
    cardType: "actionModifier",
    bloodCost: 1,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Fever Pitch"],
      exclusiveKey: "Fever Pitch",
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["for", "pre"],
        usable: ["onlyDuringBleed"],
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
      {
        // The bleed bonus is applied when the card is played, in the
        // ordinary window; the attach half is a SEPARATE mode played
        // after resolution, because the two happen at different times.
        level: "superior",
        discipline: ["for", "pre"],
        variant: "attach",
        usable: ["afterResolutionByActor", "ifBleedSucceeded"],
        effects: [{ kind: "afterResolutionAttach", tags: ["feverPitch"] }],
      },
      {
        level: "superior",
        discipline: ["for", "pre"],
        variant: "bleed",
        usable: ["onlyDuringBleed"],
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
    ],
  },

  // --- Ending an action early (docs/end-action-design.md) ---
  {
    // "Only usable if this minion is blocked, before block resolution.
    //  Unlock this minion. The action ends (unsuccessfully). This minion
    //  cannot perform the same action again this turn."
    krcgId: 100323,
    name: "Change of Target",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "endAction", unlockActor: true, barRepeat: "minion" }],
      },
    ],
  },
  {
    // "Do not replace until your next discard phase.
    //  [tha] +1 stealth.
    //  [THA] As above, and if this action is blocked, lock the blocking
    //  minion and end the action before block resolution."
    krcgId: 101223,
    name: "Mirror Walk",
    cardType: "actionModifier",
    bloodCost: 0,
    delayedReplace: "discard",
    usable: [],
    modes: [
      { level: "basic", discipline: "tha", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "tha",
        // p. 49: "Contrary to Change of Target, Mirror Walk explicitly
        // locks the blocking minion" — and does NOT unlock the actor.
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "endAction", lockBlocker: true },
        ],
      },
    ],
  },
  {
    // "Only usable if this vampire is about to enter combat with an
    //  acting younger vampire.
    //  [dom] Unlock the acting vampire and end the action. (Do not lock
    //  this vampire if they are blocking.) The acting vampire cannot
    //  perform the same action this turn.
    //  [DOM] As above, but do not unlock the acting vampire."
    krcgId: 101309,
    name: "Obedience",
    cardType: "reaction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "endAction", unlockActor: true, barRepeat: "minion" }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [{ kind: "endAction", barRepeat: "minion" }],
      },
    ],
  },
  {
    // "Only usable during the polling step of a political action. Cancel
    //  the referendum. Unlock the acting vampire. If a political action
    //  card was played to call this referendum, return it to its owner's
    //  hand (discard down afterward). Minions controlled by the acting
    //  Methuselah cannot perform the same political action again this
    //  turn."
    krcgId: 100519,
    name: "Delaying Tactics",
    cardType: "reaction",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "cancelReferendum", unlockCaller: true, barRepeat: "seat" }],
      },
    ],
  },
  {
    // "[obf] +1 stealth.
    //  [OBF] As above, and minions who attempt to block this action and
    //  fail become locked before action resolution."
    krcgId: 100687,
    name: "Faceless Night",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: [],
    modes: [
      { level: "basic", discipline: "obf", effects: [{ kind: "modifyStealth", amount: 1 }] },
      {
        level: "superior",
        discipline: "obf",
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "lockFailedBlockers" },
        ],
      },
    ],
  },

  // --- Searching the library, and out-of-play stores ---
  // docs/library-search-design.md
  {
    // "+1 stealth action. [tha] Search your library for an equipment card
    //  and equip this vampire with it (requirements and cost apply as
    //  normal; shuffle afterward). [THA] As above, but this is a +3
    //  stealth action."
    krcgId: 101143,
    name: "Magic of the Smith",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "searchEquip", cardTypes: ["equipment"] },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        effects: [
          { kind: "actionStealth", amount: 3 },
          { kind: "searchEquip", cardTypes: ["equipment"] },
        ],
      },
    ],
  },
  {
    // "Put this card on a ready minion you control. If you control this
    //  minion, they can equip with the first equipment you find in your
    //  library as a +1 stealth equip action (working down from the top;
    //  requirements and cost apply as normal; shuffle afterward)."
    krcgId: 102092,
    name: "Vast Wealth",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Vast Wealth"],
      attach: { scope: "own" },
      searchEquipGrant: { stealth: 1, cardTypes: ["equipment"] },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. Search your library (shuffle afterward) for up to
    //  three non-unique equipment cards and put them on this location,
    //  face up and out of play. If you would draw a card from your
    //  library, you can draw one of those cards instead. If this location
    //  has no cards on it, burn it."
    // --- The ash heap as a resource
    //     (docs/ash-heap-resource-design.md) ---
    // "Master. Choose a vampire in your ash heap. Gain X pool, where X is
    //  half of the capacity of that vampire (round down). Remove that
    //  vampire from the game."
    krcgId: 101577,
    name: "Redeem the Lost Soul",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "redeemVampireFromAsh", divisor: 2 }],
      },
    ],
  },
  {
    // "Master: unique location. Lock during your discard phase to move a
    //  card from your ash heap to the bottom of your library."
    //
    //  The Brujah antitribu icon on a MASTER is decorative — a master's
    //  clan requirement is printed in its text, and this one prints none.
    krcgId: 102153,
    name: "Waste Management Operation",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Waste Management Operation", "location"],
      ashToLibrary: { to: "bottom", window: "discard" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique location. You may lock this location to move a
    //  library card from your ash heap to this location, face down. You
    //  may use a master phase action to move a card from this location to
    //  the top of your library. Any vampire may burn this location as a
    //  Ⓓ action."
    //
    //  The Harbinger of Skulls icon is decorative for the same reason.
    krcgId: 101136,
    name: "Maabara",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Maabara", "location"],
      store: {
        faceUp: false,
        addFromAshHeap: { whose: "own" },
        toLibraryInMasterPhase: "top",
      },
      vulnerableTo: { who: { kind: "vampire" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique master. Put this card in play. Lock this card to move a
    //  library card from your PREY's ash heap to this card, face down. You
    //  may look at that card at any time. You may play the card from the
    //  Fragments as if playing it from your hand (requirements and cost,
    //  if any, apply as normal). When that card is burned, remove it from
    //  the game instead. Only 1 card can be on this card at a time. Any
    //  vampire with a capacity above 4 can steal the Fragments (and any
    //  card on it) for his or her controller as a Ⓓ action."
    //
    //  "Capacity ABOVE 4" is `minCapacity: 5`, and `outcome: "steal"`
    //  already moves the whole entry — "and any card on it" is what
    //  keeping the entry whole means.
    krcgId: 100656,
    name: "The Erciyes Fragments",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["The Erciyes Fragments"],
      store: {
        faceUp: false,
        addFromAshHeap: { whose: "prey", max: 1 },
        playableFrom: {},
        removeFromGameWhenBurned: true,
      },
      vulnerableTo: { who: { kind: "vampire", minCapacity: 5 }, outcome: "steal" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    krcgId: 102351,
    name: "Black Market Cache",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Black Market Cache", "location"],
      store: {
        faceUp: true,
        fillOnEntry: {
          from: "search",
          count: 3,
          cardTypes: ["equipment"],
          nonUniqueOnly: true,
        },
        redirectsDraw: true,
        burnWhenEmpty: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Move the top 2 cards of your library to this equipment,
    //  face down and out of play (you can look at the cards at any time).
    //  While this Ravnos is ready, if you would draw a card from your
    //  library, you can draw one of these cards instead. During your
    //  unlock phase, you can move the top card of your library to this
    //  equipment."
    krcgId: 101767,
    name: "Shilmulo Tarot",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    // An equipment is played BY a vampire, so its clan tag gates who may
    // equip it — unlike a Master's, which has no acting minion to gate
    // (the Ravnos Carnival precedent).
    requiresClan: ["Ravnos"],
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Shilmulo Tarot"],
      store: {
        faceUp: false,
        fillOnEntry: { from: "libraryTop", count: 2 },
        redirectsDraw: true,
        requiresReadyBearer: true,
        addTopInUnlockPhase: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique location. During your master phase, you can put a ghoul
    //  (ally or retainer) from your hand on this location, face up and
    //  out of play. Tzimisce you control can play cards from this
    //  location as if from your hand (requirements and cost apply as
    //  normal)."
    krcgId: 102354,
    name: "Fleshforge Chamber",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Fleshforge Chamber", "location"],
      store: {
        faceUp: true,
        addFromHandInMasterPhase: { cardTypes: ["ally", "retainer"], tags: ["ghoul"] },
        playableFrom: { clan: "Tzimisce" },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- The stores you play out of (docs/store-plays-design.md) ---
  {
    // "+1 stealth action.
    //  Put this card on this Gangrel with any number of cards requiring
    //  Protean [pro] from your hand face down and out of play (you can
    //  look at the cards at any time). This Gangrel can play these cards
    //  as if from your hand. Burn this card if it has no cards on it. A
    //  vampire can have only one Gift of Proteus."
    //
    // The clan icon is a REQUIREMENT (p. 10) and KRCG's text does not
    // repeat it, so `requiresClan` is read off the icon rather than the
    // sentence — which here happens to say it twice.
    krcgId: 100827,
    name: "Gift of Proteus",
    cardType: "action",
    bloodCost: 0,
    poolCost: 0,
    requiresClan: ["Gangrel"],
    permanent: {
      where: "bearer",
      statics: {},
      // The name is in `tags` as well as `exclusiveKey`: the action
      // enumerator's own-duplicate check reads the BEARER'S TAGS, and the
      // gate on a second copy has to hold at both.
      tags: ["Gift of Proteus"],
      exclusiveKey: "Gift of Proteus",
      store: {
        faceUp: false,
        fillOnEntry: { from: "hand", count: "all", requires: "pro" },
        playableFrom: { bearer: true },
        burnWhenEmpty: true,
      },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "actionStealth", amount: 1 }, { kind: "attachSelf" }],
      },
    ],
  },
  // Mokolé Blood (101232) was BUILT for this wave and then pulled: its
  // store takes "cards requiring Serpentis [ser]", and the V5 pool has no
  // Serpentis card and no vampire with the Discipline, so the store can
  // never be filled and the card burns the instant it enters play. Whole
  // and inert, which §0 keeps out of the pool. The `searchOrAshHeap` fill
  // it needed is built and is what Storage Annex's sibling zone list uses.
  // docs/store-plays-design.md §7
  {
    // "Master: location.
    //  Put a card from your hand face down (out of play) on this card when
    //  you play it. You may look at the card at any time. During your
    //  master phase, you may exchange a card in your hand for the card on
    //  this Storage Annex."
    //
    // A store NOBODY plays out of: the card on it is a card in reserve, and
    // the only way back is the exchange. `playableFrom` is absent, which is
    // what makes it absent from the play enumerator (§6).
    krcgId: 101877,
    name: "Storage Annex",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Storage Annex", "location"],
      store: {
        faceUp: false,
        fillOnEntry: { from: "hand", count: 1, mandatory: true },
        exchangeWithHandInMasterPhase: true,
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Recurring pool drains (docs/pool-drain-design.md) ---
  {
    // "Put this card in play. A Methuselah not controlling a ready Anarch
    //  burns 1 pool during their unlock phase. Vampires can call a
    //  referendum to burn this card as a +1 stealth political action."
    krcgId: 100055,
    name: "Anarch Revolt",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Anarch Revolt"],
      unlockDrain: { whose: "any", amount: 1, when: { kind: "noReadySect", sect: "anarch" } },
      vulnerableTo: { via: "politicalAction", stealth: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action. Requires a prince or justicar. | Put this card
    //  in play. Each Methuselah controlling a non-Camarilla vampire burns
    //  1 pool during their unlock phase. Methuselahs can burn a
    //  non-Camarilla vampire they control during their master phase to
    //  burn this card."
    krcgId: 101028,
    name: "Judgment: Camarilla Segregation",
    cardType: "action",
    bloodCost: 1,
    requiresTitle: ["prince", "justicar"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Judgment: Camarilla Segregation"],
      unlockDrain: {
        whose: "any",
        amount: 1,
        when: { kind: "controlsNonSect", sect: "camarilla" },
      },
      // No "master phase ACTION" in the text — only the sacrifice.
      masterPhaseBurn: { burnOwnMinion: { kind: "vampire", notSect: "camarilla" } },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", tags: ["Judgment: Camarilla Segregation"] },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Put this card in play. During your prey's unlock
    //  phase, for each vampire in torpor they control, they burn 1 pool.
    //  If your prey controls no vampires in torpor or after they are
    //  ousted, burn this card. A Methuselah can have only one Augury of
    //  Doom."
    krcgId: 102310,
    name: "Augury of Doom",
    cardType: "action",
    bloodCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Augury of Doom"],
      unlockDrain: { whose: "prey", amount: 1, perTorporVampire: true },
      selfBurn: { whenPreyHasNoTorpor: true, onPreyOusted: {} },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", tags: ["Augury of Doom"] },
        ],
      },
    ],
  },
  {
    // "Unique. Requires a titled Sabbat vampire. | Successful referendum
    //  means this card is put in play. During your prey's unlock phase,
    //  they burn 1 pool. After your prey is ousted, burn this card and
    //  gain 3 additional pool. Vampires can call a referendum to burn this
    //  card as a +1 stealth political action that costs 1 pool."
    krcgId: 102348,
    name: "War of Ages",
    cardType: "politicalAction",
    bloodCost: 0,
    unique: true,
    // "A titled Sabbat vampire" is any Sabbat title, printed or held — a
    // spelled list left out regent, which the Regent master grants. The
    // Cold War shape. docs/bearer-rush-grants-design.md §6
    requiresSect: ["sabbat"],
    requiresTitled: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["War of Ages"],
      unlockDrain: { whose: "prey", amount: 1 },
      selfBurn: { onPreyOusted: { gainPool: 3 } },
      vulnerableTo: { via: "politicalAction", stealth: 1, cost: { pool: 1 } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refPutInPlay" }] }],
  },
  // --- Referendums that become a TABLE RULE
  //     (docs/table-referendums-design.md) ---
  {
    // "Requires a prince. If this referendum is successful, put this card
    //  in play. Primogen cannot attempt political actions and get one
    //  less vote during political actions. This card may be burned by a
    //  referendum called by ANY vampire as a +1 stealth political action."
    krcgId: 100158,
    name: "Beyond Reproach",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresTitle: ["prince"],
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Beyond Reproach"],
      // The bar and the vote penalty are one sentence about one title, so
      // they are one aura with two fields rather than two clauses that
      // could disagree about who a primogen is.
      aura: { scope: "global", title: "primogen", cannotActPolitical: true, votes: -1 },
      vulnerableTo: { via: "politicalAction", stealth: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refPutInPlay" }] }],
  },
  {
    // "If this referendum is successful, put this card in play. Each
    //  Methuselah must pay an additional pool to use a discard phase
    //  action to discard a card. Any vampire may call a referendum to burn
    //  this card as a +1 stealth political action."
    krcgId: 100285,
    name: "Camarilla Threat",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "seat",
      statics: { discardActionPoolTax: 1 },
      tags: ["Camarilla Threat"],
      vulnerableTo: { via: "politicalAction", stealth: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refPutInPlay" }] }],
  },
  {
    // "Requires a titled vampire. You may not play this card if another
    //  National Guard Support is in play. If this referendum is successful,
    //  put this card in play. Minions get -1 stealth on directed actions.
    //  During your unlock phase, put a counter on this card. Any vampire
    //  can call a referendum to burn this card as a +1 stealth political
    //  action; in that referendum, each counter represents a vote in favor
    //  of burning the card." docs/keepers-of-tradition-design.md §2 (wave 121)
    krcgId: 101266,
    name: "National Guard Support",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresTitled: true,
    notIfCopyInPlay: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["National Guard Support"],
      // "Minions": every minion at the table, allies included, and the
      // controller's own.
      aura: { scope: "global", directedStealth: -1 },
      unlockCounter: { amount: 1 },
      vulnerableTo: { via: "politicalAction", stealth: 1, who: { kind: "vampire" }, countersAsVotesFor: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refPutInPlay" }] }],
  },
  {
    // "Requires a prince or justicar. If this referendum is successful,
    //  put this card in play. While in play, when any Methuselah moves a
    //  vampire from uncontrolled to controlled, he or she burns 1
    //  additional pool. Any CAMARILLA vampire can call a referendum to
    //  burn this card as a +1 stealth political action."
    krcgId: 101184,
    name: "Masquerade Enforcement",
    cardType: "politicalAction",
    bloodCost: 0,
    poolCost: 0,
    requiresTitle: ["prince", "justicar"],
    permanent: {
      where: "seat",
      statics: { influenceOutPoolTax: 1 },
      tags: ["Masquerade Enforcement"],
      // The only one of the three whose burn referendum is not open to
      // everybody — `who.sect` already existed for exactly this.
      vulnerableTo: { via: "politicalAction", stealth: 1, who: { sect: "camarilla" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [{ kind: "refPutInPlay" }] }],
  },
  {
    // "Unique. | Put this card on a ready vampire. After this vampire goes
    //  to torpor, their controller burns 3 pool. During each Methuselah's
    //  unlock phase, if this vampire is in torpor, that Methuselah burns 1
    //  pool."
    krcgId: 100698,
    name: "Fame",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "bearer",
      statics: {},
      tags: ["Fame"],
      // "a ready vampire" — anyone's; the card stays controlled by the
      // Methuselah who played it (p. 16).
      attach: { scope: "any", kind: "vampire" },
      leaveReadyDrain: { amount: 3, how: "torpor", bearerOnly: true },
      // "…that Methuselah burns 1 pool": EVERY Methuselah, the card's own
      // controller included (design §3).
      unlockDrain: { whose: "any", amount: 1, when: { kind: "bearerInTorpor" } },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. | Put this card in play. After a ready minion is burned or
    //  sent to torpor, their controller burns 1 pool. Methuselahs can use
    //  a master phase action and discard two master cards to burn this
    //  card."
    krcgId: 101958,
    name: "Tension in the Ranks",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["Tension in the Ranks"],
      leaveReadyDrain: { amount: 1 },
      masterPhaseBurn: { usesMasterAction: true, discardMasters: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },

  // --- Stun (owner ruling 2026-08-31, docs/stun-design.md) ---
  {
    // "[obf] or [pre] Strike: combat ends.
    //  [OBF] or [PRE] As above, and after combat ends, if the range is
    //  close, stun the opposing minion."
    krcgId: 102330,
    name: "Kiss of Cathari",
    cardType: "combat",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["obf", "pre"],
        effects: [{ kind: "strikeCombatEnds", unlockSelf: false }],
      },
      {
        level: "superior",
        discipline: ["obf", "pre"],
        effects: [
          { kind: "strikeCombatEnds", unlockSelf: false },
          { kind: "afterCombatEnds", stun: { closeRangeOnly: true } },
        ],
      },
    ],
  },
  {
    // "[pre] Ⓓ Stun an unlocked vampire.
    //  [PRE] As above, and this is a +1 stealth action."
    krcgId: 101211,
    name: "Mind Numb",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      { level: "basic", discipline: "pre", effects: [{ kind: "actionStun" }] },
      {
        level: "superior",
        discipline: "pre",
        effects: [{ kind: "actionStun" }, { kind: "actionStealth", amount: 1 }],
      },
    ],
  },

  // --- Playing a card from hand outside its own action ---
  // docs/play-from-hand-design.md
  {
    krcgId: 102349,
    name: "Angel's Gift",
    cardType: "combat",
    bloodCost: 0,
    requiresClan: ["Salubri"],
    // "A vampire can play only one Angel's Gift each round."
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        variant: "equip",
        // "Equip this vampire with a melee weapon from your hand
        // (requirements and cost apply as normal)."
        effects: [{ kind: "playFromHand", types: ["equipment"], tags: ["melee"] }],
      },
      {
        level: "basic",
        discipline: null,
        variant: "close",
        // "This round, this vampire gets 1 optional maneuver, only
        // usable to get to close range."
        effects: [{ kind: "roundCloseManeuver" }],
      },
    ],
  },
  {
    krcgId: 102352,
    name: "Contraband",
    cardType: "combat",
    bloodCost: 0,
    requiresClan: ["Ravnos"],
    // "A vampire can play only one Contraband each combat."
    combatLimit: "combat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obf",
        effects: [{ kind: "playFromHand", types: ["equipment"], nonUniqueOnly: true }],
      },
      {
        level: "superior",
        discipline: "obf",
        // "…and this vampire can pay up to half the cost rounded down of
        // that equipment with their blood."
        effects: [
          {
            kind: "playFromHand",
            types: ["equipment"],
            nonUniqueOnly: true,
            halfCostInBlood: true,
          },
        ],
      },
    ],
  },
  {
    krcgId: 101342,
    name: "Pack Alpha",
    cardType: "combat",
    bloodCost: 0,
    // "A vampire can play only one Pack Alpha each round."
    combatLimit: "round",
    // "A minion can have only one Pack Alpha."
    permanent: { where: "bearer", statics: {}, tags: [], exclusiveKey: "Pack Alpha" },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "playFromHand", types: ["retainer"], tags: ["animal"] }],
      },
      {
        level: "superior",
        discipline: "ani",
        // "Burn an animal retainer employed by this vampire to put this
        // card on this vampire. This minion gets +1 strength."
        effects: [{ kind: "burnAttachedToAttach", tags: ["animal"], strength: 1 }],
      },
    ],
  },
  {
    krcgId: 101401,
    name: "Piper",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    // "Requires a ready Anarch."
    requiresControlledSect: ["anarch"],
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        // "Lock a ready unlocked Anarch you control. That Anarch recruits
        // or employs an ally or retainer from your hand (requirements and
        // cost apply as normal). This is not an action and cannot be
        // blocked."
        effects: [
          {
            kind: "playFromHand",
            types: ["ally", "retainer"],
            actor: { sect: "anarch", unlockedOnly: true, lock: true },
          },
        ],
      },
    ],
  },
  {
    krcgId: 100162,
    name: "Biothaumaturgic Experiment",
    cardType: "action",
    bloodCost: 0,
    poolCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "tha",
        // "Employ an animal retainer from your hand ignoring requirements
        // (pay cost as normal)."
        effects: [
          {
            kind: "playFromHand",
            types: ["retainer"],
            tags: ["animal"],
            ignoreRequirements: true,
          },
        ],
      },
      {
        level: "superior",
        discipline: "tha",
        // "Put this card on a minion you control. The attached minion
        // gets 1 optional maneuver each combat and +1 strength."
        effects: [
          { kind: "attachSelf", strength: 1, maneuverPerCombat: 1, target: "ownMinion" },
        ],
      },
    ],
  },
  // --- Combat cards that become permanents ---
  // docs/combat-attachments-design.md
  {
    // "Only usable before range is determined.
    //  [pro] or [tha] Put this card on this vampire. This vampire can burn
    //  this card to prevent 2 non-aggravated damage in combat. A vampire
    //  can have only one Wall of Filth.
    //  [PRO] or [THA] As above, but to prevent 2 damage in combat."
    // The two modes differ by EXACTLY the aggravated filter, which makes
    // this the sharpest test of the `prevent.nonAggravated` gate (§3).
    // --- Before-range attachments (docs/before-range-attachments-design.md)
    // "Only usable before range is determined. A vampire can play only one
    //  Focus the Blood each combat. Put this card and 1 blood on this
    //  Assamite. This vampire can burn this card to reduce the cost of a
    //  combat card they play by 1 blood."
    //
    //  "Assamite" is the registry's Banu Haqim — the clan-vocabulary trap
    //  the project memory records, checked against the registry, not the
    //  printed name.
    krcgId: 100753,
    name: "Focus the Blood",
    cardType: "combat",
    bloodCost: 0,
    poolCost: 0,
    requiresClan: ["Banu Haqim"],
    combatLimit: "combat",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "attachInCombat",
            to: "self",
            when: "beforeRange",
            bloodOnCard: 1,
            burnToDiscountCombatCard: 1,
          },
        ],
      },
    ],
  },
  {
    // "Put this card on a Nosferatu in combat. The Nosferatu with this card
    //  has -1 strength each combat. You may play this card even if you are
    //  not involved in the current combat."
    //
    //  "-1 strength EACH COMBAT", not this one: the card stays in play on
    //  the vampire, so it is an ordinary attached static and nothing burns
    //  it when the combat ends.
    krcgId: 101302,
    name: "Nosferatu Putrescence",
    cardType: "combat",
    bloodCost: 0,
    poolCost: 0,
    // NOTE: `usable` is read off the MODE by the outside-combat gate, not
    // off the spec — the spec-level one gates something else entirely, and
    // putting it there compiles, typechecks and offers the card to nobody.
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        usable: ["byOutsideVampire"],
        effects: [
          {
            kind: "attachInCombat",
            to: "anyInCombat",
            when: "beforeRange",
            targetClan: "Nosferatu",
            statics: { strength: -1 },
          },
        ],
      },
    ],
  },
  {
    // "Only usable before range is determined. Put this card on a gun on
    //  this minion and put an ammo card from your hand on this card. When
    //  using this gun, you may use the effect of the ammo card as if it
    //  were played from your hand (requirements and cost apply as normal)."
    krcgId: 101142,
    name: "Magazine",
    cardType: "combat",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          {
            kind: "attachInCombat",
            to: "gunOnSelf",
            when: "beforeRange",
            storeAmmoFromHand: true,
          },
        ],
      },
    ],
  },
  {
    krcgId: 102347,
    name: "Wall of Filth",
    cardType: "combat",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["pro", "tha"],
        effects: [
          {
            kind: "attachInCombat",
            to: "self",
            when: "beforeRange",
            burnToPrevent: { amount: 2, nonAggravated: true },
          },
        ],
      },
      {
        level: "superior",
        discipline: ["pro", "tha"],
        effects: [
          {
            kind: "attachInCombat",
            to: "self",
            when: "beforeRange",
            burnToPrevent: { amount: 2 },
          },
        ],
      },
    ],
  },
  {
    // "[pro] Strike: hand strike, aggravated.
    //  [PRO] Strike: hand strike at +1 damage and put this card on the
    //  opposing minion. During their unlock phase, the attached minion
    //  burns 1 blood or life. Minions can burn this card as a +1 stealth
    //  action."
    krcgId: 102260,
    name: "Sculpt the Flesh",
    requiresClan: ["Tzimisce"],
    cardType: "combat",
    bloodCost: 0,
    permanent: {
      // The entry's real behaviour comes from `strikeAttachToVictim`;
      // this block exists for the counter-play clause alone, the same
      // wart Tier of Souls records.
      where: "bearer",
      statics: {},
      tags: [],
      vulnerableTo: { stealth: 1 },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pro",
        effects: [{ kind: "strikeHandBonus", bonus: 0, aggravated: true }],
      },
      {
        level: "superior",
        discipline: "pro",
        effects: [{ kind: "strikeAttachToVictim", handBonus: 1, bearerUnlockBurn: 1 }],
      },
    ],
  },
  {
    // "Only usable at close range at the end of a round during which this
    //  vampire successfully inflicted more damage than the opposing
    //  vampire. Not usable by a vampire being burned or going to torpor.
    //  [pot] Put this card on the opposing vampire and send them to
    //  torpor. The attached vampire gets -1 strength. They can burn 3
    //  blood to burn this card. A vampire can have only one Disarm.
    //  [POT] As above, but the attached vampire gets -2 strength."
    krcgId: 100549,
    name: "Disarm",
    cardType: "combat",
    bloodCost: 0,
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      // "They can burn 3 blood to burn this card" — the BEARER buying it
      // off, which is not the `vulnerableTo` Ⓓ action (§5).
      bearerCanBurn: { blood: 3 },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "pot",
        usable: ["onlyAtCloseRange", "onlyIfInflictedMoreThisRound", "byStillReadyCombatant"],
        effects: [
          {
            kind: "attachInCombat",
            to: "opposing",
            when: "endOfRound",
            torporTarget: true,
            statics: { strength: -1 },
          },
        ],
      },
      {
        level: "superior",
        discipline: "pot",
        usable: ["onlyAtCloseRange", "onlyIfInflictedMoreThisRound", "byStillReadyCombatant"],
        effects: [
          {
            kind: "attachInCombat",
            to: "opposing",
            when: "endOfRound",
            torporTarget: true,
            statics: { strength: -2 },
          },
        ],
      },
    ],
  },
  {
    // "Only usable before range is determined in combat with a vampire. A
    //  vampire can play only one Morbidity each round.
    //  [obl] or [tha] Put this card in play and move up to 2 blood from
    //  the opposing vampire to this card. After combat ends, move all the
    //  blood from this card to the opposing vampire and burn this card.
    //  [OBL] or [THA] As above, and combat cards cost the opposing
    //  vampire +1 blood."
    krcgId: 102332,
    name: "Morbidity",
    cardType: "combat",
    bloodCost: 0,
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["obl", "tha"],
        effects: [{ kind: "combatBloodStore", max: 2 }],
      },
      {
        level: "superior",
        discipline: ["obl", "tha"],
        effects: [
          { kind: "combatBloodStore", max: 2 },
          // Built for Terror Frenzy superior in the play-cost wave and
          // reused verbatim (§6).
          {
            kind: "combatCostModOnOpponent",
            mod: { amount: 1, pays: "blood", cardTypes: ["combat"] },
          },
        ],
      },
    ],
  },
  {
    // "[dom][pro] Only usable before range is determined. This vampire
    //  gets +1 strength this combat. A vampire can play only one
    //  Monstrous Form each round.
    //  [DOM][PRO] +1 stealth action. Put this card on this vampire.
    //  During combat, you can lock this card to give this vampire +1
    //  strength this round, or 1 maneuver or press."
    krcgId: 102253,
    name: "Monstrous Form",
    cardType: "actionOrCombat",
    bloodCost: 0,
    combatLimit: "round",
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["dom", "pro"] },
        effects: [{ kind: "addStrength", amount: 1 }],
      },
      {
        level: "superior",
        discipline: { all: ["dom", "pro"] },
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "attachSelf",
            combatLockGrant: { strengthRound: 1, maneuver: true, press: true },
          },
        ],
      },
    ],
  },
  // --- Masters that reach across the table ---
  // docs/cross-table-masters-design.md. Each of these five carries a
  // bespoke overlay below; the spec is here so `supported.test.ts` still
  // cross-checks name, cost and disciplines against the registry — the
  // check that caught Aranthebes and Under Siege.
  {
    // "Only one Giant's Blood can be played in a game. Choose a vampire.
    //  The chosen vampire gains enough blood to reach full capacity."
    krcgId: 100824,
    name: "Giant's Blood",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Remove a vampire with capacity 8 or more from the game. Their
    //  controller gains pool equal to the vampire's capacity. Their
    //  controller can burn 2 pool to cancel this card as it is played."
    krcgId: 100842,
    name: "Golconda: Inner Peace",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Out-of-turn. Only usable if a minion is bleeding you and the bleed
    //  amount is 4 or more, after blocks are declined. Burn the acting
    //  minion. (The action is not successful.)"
    krcgId: 100085,
    name: "Archon Investigation",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: out-of-turn. Only usable during the referendum of a political
    //  action. Not usable on a referendum that is automatically passing. The
    //  referendum fails. Each Methuselah may play only one Vox Domini each
    //  game." The behaviour is in the bespoke handler.
    krcgId: 102132,
    name: "Vox Domini",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card in play. During your unlock phase, you can
    //  give your prey control of the Anarch Troublemaker and either lock
    //  up to two vampires they control or burn an equipment on one of
    //  their minions."
    krcgId: 100058,
    name: "Anarch Troublemaker",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: unique trifle. Put this card in play. Lock during the
    //  referendum of a political action to give 3 additional votes to a
    //  vampire with a capacity above 6. During your discard phase, your
    //  predator takes control of Esgrima." The handover is the `esgrima`
    //  overlay. docs/keepers-of-tradition-design.md §2 (wave 121)
    krcgId: 100662,
    name: "Esgrima",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    trifle: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      lockGrant: { grant: "votes", amount: 3, minCapacity: 7, toVampire: true, politicalOnly: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Trifle. Put this card in play. You can lock this card to
    //  add 2 blood to a ready vampire you control. During your discard
    //  phase, your predator takes control of The Coven."
    krcgId: 100435,
    name: "The Coven",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    trifle: true,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Actions that take what belongs to another Methuselah ---
  // docs/taking-actions-design.md
  {
    // "+1 stealth action.
    //  [dom] Ⓓ Steal a retainer controlled by another vampire.
    //  [DOM] Ⓓ Steal an ally controlled by another Methuselah."
    // The two modes differ in ZONE as well as scope: a retainer is a card
    // in play, an ally is a minion (§4).
    krcgId: 100703,
    name: "Far Mastery",
    cardType: "action",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionSteal", what: "retainer", from: "otherVampire" },
        ],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "actionSteal", what: "ally", from: "otherMethuselah" },
        ],
      },
    ],
  },
  {
    // "[dom] Ⓓ Steal a vampire in torpor controlled by another
    //  Methuselah.
    //  [DOM] As above, and this acting vampire can burn 2 blood to move
    //  the stolen vampire to your ready region."
    krcgId: 100852,
    name: "Graverobbing",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "actionSteal", what: "torporVampire", from: "otherMethuselah" }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          {
            kind: "actionSteal",
            what: "torporVampire",
            from: "otherMethuselah",
            thenReady: { bloodCost: 2 },
          },
        ],
      },
    ],
  },
  {
    // "[dom] Ⓓ Bleed with +2 bleed.
    //  [DOM] Ⓓ Put this card on a younger vampire and lock them; you
    //  still control this card. The attached vampire does not unlock as
    //  normal. During your next minion phase, burn this card to unlock
    //  the attached vampire and take control of them until the end of
    //  your turn."
    krcgId: 101215,
    name: "Puppet Master",
    cardType: "action",
    bloodCost: 2,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [{ kind: "actionBleed", bonus: 2 }],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          {
            kind: "attachToOpponent",
            whose: "younger",
            lockBearer: true,
            preventsUnlock: true,
            cashIn: { unlockBearer: true, borrowUntilEndOfTurn: true },
          },
        ],
      },
    ],
  },
  {
    // "[dom] Ⓓ Bleed with +2 bleed. Allies cannot block this action.
    //  [DOM] Ⓓ Put this card on a vampire controlled by your predator.
    //  Each time the attached vampire announces an action, they move 1
    //  blood from themselves to this acting vampire. The attached vampire
    //  can burn 4 blood during their minion phase to burn this card. Burn
    //  this card after this acting vampire leaves the ready region."
    krcgId: 101801,
    name: "Slaughtering the Herd",
    cardType: "action",
    bloodCost: 2,
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      // Built last wave for Disarm; this is its second user, which is
      // what a primitive wants (§6).
      bearerCanBurn: { blood: 4 },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "dom",
        effects: [
          { kind: "actionBleed", bonus: 2 },
          { kind: "blockRestriction", who: "allies" },
        ],
      },
      {
        level: "superior",
        discipline: "dom",
        effects: [
          {
            kind: "attachToOpponent",
            whose: "predator",
            siphonOnAnnounce: 1,
            burnWhenActorLeavesReady: true,
          },
        ],
      },
    ],
  },
  {
    // "Requires an Anarch. More than one Discipline can be used to play
    //  this card. Ⓓ Bleed.
    //  [ani] The bleed is with +1 bleed.
    //  [obf] If the bleed is successful, you can lock a minion controlled
    //  by the target Methuselah.
    //  [pre] If the bleed is successful, add 1 blood to a vampire in your
    //  uncontrolled region."
    // The third and last `multiDiscipline` card: the clauses are ADDITIVE,
    // so they collapse into one synthetic combined mode (§7).
    krcgId: 102247,
    name: "Break the Bonds",
    cardType: "action",
    bloodCost: 0,
    requiresSect: ["anarch"],
    multiDiscipline: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "ani",
        effects: [{ kind: "actionBleed", bonus: 1 }],
      },
      {
        level: "basic",
        discipline: "obf",
        variant: "obf",
        effects: [{ kind: "actionBleed", bonus: 0 }, { kind: "lockTargetMinionOnBleed" }],
      },
      {
        level: "basic",
        discipline: "pre",
        variant: "pre",
        effects: [
          { kind: "actionBleed", bonus: 0 },
          { kind: "bloodOnBleedSuccess", amount: 1, scope: "uncontrolled", youngerOnly: false },
        ],
      },
    ],
  },
  // --- The ash heap (docs/ash-heap-design.md) ---
  {
    // "[obl] Ⓓ Bleed with +1 bleed. If the bleed is successful (for 1 or
    //  more), the target Methuselah discards 2 cards of their choice.
    //  [OBL] Ⓓ Remove 7 cards in your prey's ash heap from the game to
    //  burn 3 of their pool."
    // The superior is UNDIRECTED even though it reaches into the prey's
    // ash heap — "an action that targets an ash heap is always considered
    // to be undirected" (glossary), which is why it carries no target.
    krcgId: 102295,
    name: "Shroud of Decay",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        effects: [
          { kind: "actionBleed", bonus: 1 },
          { kind: "targetDiscardsOnBleed", count: 2 },
        ],
      },
      {
        level: "superior",
        discipline: "obl",
        effects: [
          { kind: "actionRemoveFromAshHeap", whose: "prey", count: 7, burnPool: 3 },
        ],
      },
    ],
  },
  {
    // "+1 stealth HUNT action. Remove an ally in any Methuselah's ash heap
    //  from the game to gain 3 blood or to gain 2 blood and unlock."
    // A hunt, not a cardEffect — the action kind is printed and matters.
    // It was not, until `huntAction`: the card announced a cardEffect, so no
    // rule about hunting ever saw it (docs/hunt-success-design.md §1).
    krcgId: 102302,
    name: "Psychophagia",
    requiresClan: ["Hecata"],
    cardType: "action",
    bloodCost: 0,
    huntAction: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionRemoveFromAshHeap",
            whose: "any",
            count: 1,
            cardTypes: ["ally"],
            gainBlood: 3,
            unlockInstead: { blood: 2 },
          },
        ],
      },
    ],
  },
  // --- A successful hunt (docs/hunt-success-design.md) ---
  {
    // "Gehenna. Do not replace until a vampire successfully hunts.
    //  Vampires cannot hunt unless they must hunt. Vampires who must hunt
    //  can steal 1 blood from a younger vampire as a Ⓓ hunt action."
    //
    // "Is not replaced until the condition is met, even if it is burned"
    // [LSJ 20080805] — the wait is on the SEAT. The bar and the steal hunt
    // are the engine's, read off `huntingRestricted`. §5
    krcgId: 101614,
    name: "Restricted Vitae",
    cardType: "event",
    bloodCost: 0,
    poolCost: 0,
    delayedReplaceUntil: "vampireHunts",
    permanent: { where: "seat", statics: { huntingRestricted: true }, tags: ["event", "gehenna"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: out-of-turn. Only usable when a vampire successfully hunts.
    //  Put this card on that vampire. During this vampire's minion phase,
    //  he or she must hunt, even if at capacity. Any vampire may burn this
    //  card as a +1 stealth Ⓓ action."
    // The play is the bespoke `xtcLacedBlood` handler; the spec carries the
    // card in play. §4
    krcgId: 102198,
    name: "XTC-Laced Blood",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    permanent: {
      where: "bearer",
      statics: { mustHunt: true },
      tags: ["XTC-Laced Blood"],
      vulnerableTo: { who: { kind: "vampire" }, stealth: 1 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action.
    //  [obl] or [tha] Remove an ally in an ash heap from the game to gain
    //  2 blood or to add 2 life to a zombie ally you control.
    //  [OBL] or [THA] As above, but for 3 blood or life."
    // WHOLE as of 2026-09-03. The zombie half was blocked when this
    // shipped and stopped being blocked when the wraith/zombie gate
    // landed. `addAllyLife` enumerates one option per eligible recipient,
    // so the ally is chosen at announcement like any other target (p. 25),
    // and an ally already at its printed starting life is not offered —
    // the cap is `capacityOf` (docs/ledger-closeout.md §4).
    krcgId: 102335,
    name: "Putrescent Sustenance",
    cardType: "action",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: ["obl", "tha"],
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionRemoveFromAshHeap",
            whose: "any",
            count: 1,
            cardTypes: ["ally"],
            gainBlood: 2,
            addAllyLife: { amount: 2, tag: "zombie" },
          },
        ],
      },
      {
        level: "superior",
        discipline: ["obl", "tha"],
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "actionRemoveFromAshHeap",
            whose: "any",
            count: 1,
            cardTypes: ["ally"],
            gainBlood: 3,
            addAllyLife: { amount: 3, tag: "zombie" },
          },
        ],
      },
    ],
  },
  {
    // "Only usable during the polling step of a political action.
    //  [pot][pre] This vampire gets +3 votes.
    //  [POT][PRE] Vampires who do not follow the Path of Power and the
    //  Inner Voice get -1 vote."
    //
    // The superior's filter is NEGATIVE, which is what made this the one
    // Path card that worked even while `MinionState.path` was empty: a
    // positive Path filter matched nothing, this matched everything
    // (docs/path-cards-design.md §2). With the crypt importer supplying
    // real Paths it now does what it prints — the 12 Path of Power
    // vampires are exempt and everyone else, the caster's own included,
    // loses a vote.
    //
    // The superior REPLACES the basic: it does not print "As above,
    // and…", so +3 and the −1 are alternatives.
    krcgId: 102308,
    name: "Absolute Tyranny",
    cardType: "modifierOrReaction",
    bloodCost: 1,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: { all: ["pot", "pre"] },
        effects: [{ kind: "modifyVotes", amount: 3 }],
      },
      {
        level: "superior",
        discipline: { all: ["pot", "pre"] },
        effects: [
          { kind: "modifyAllVotes", amount: -1, exceptPath: "Power and the Inner Voice" },
        ],
      },
    ],
  },
  {
    // "Put this card on a ready vampire who follows the Path of Cathari.
    //  If this vampire is blocked, the blocking minion's controller burns
    //  1 pool before block resolution. A vampire can have only one
    //  Terrifying Visage."
    //
    // Three clauses, three existing pieces plus one new static. The attach
    // filter is `attach.path` (a printed crypt trait, filtered like clan
    // and sect); "only one" is `exclusiveKey`, already enforced inside
    // `attachTargets`; and the toll is `blockedPoolToll` — NOT the
    // `blockedToll` Phantasmagoria uses, which charges the BEARER blood.
    // Same moment, other payer, other currency (docs/path-cards-design.md
    // §3). Paid on a successful block only: a failed attempt does not
    // block them.
    krcgId: 102343,
    name: "Terrifying Visage",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    permanent: {
      where: "bearer",
      statics: { blockedPoolToll: { amount: 1 } },
      tags: [],
      attach: { scope: "own", kind: "vampire", path: "Cathari" },
      exclusiveKey: "Terrifying Visage",
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Requires 2 or more ready vampires who follow the Path of
    //  Power and the Inner Voice. Put this card in play. After a
    //  referendum called by a vampire you control passes, you can lock
    //  this card to burn 1 pool from your prey."
    //
    // The requirement COUNTS, which is new: its three siblings ask whether
    // some ready vampire matches. The payout lives in
    // `referendum.afterResolution`, a window built for Voter Captivation
    // and friends that already offers abilities of cards in play
    // (docs/path-cards-design.md §4). It opens on a FAIL too since wave
    // 110, so `afterReferendumBurn` tests "passes" itself
    // (docs/referendum-outcomes-design.md §4.4).
    krcgId: 102334,
    name: "Privileged Position",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    requiresControlledPath: { path: "Power and the Inner Voice", count: 2 },
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      afterReferendumBurn: { amount: 1, target: "prey" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique. Put this card in play. After a vampire who follows the Path
    //  of Cathari you control bleeds, if the bleed is successful (for 1 or
    //  more), add 1 counter to this card; otherwise, burn 1 counter from
    //  this card. After a vampire who follows the Path of Cathari you
    //  control performs an action, you can burn 2 counters from this card
    //  to unlock them."
    //
    // Both clauses hang off `onActionResolved`. Clause 1 is ONE hook
    // covering both directions on purpose: split across `onBleedSuccess`
    // and `onActionResolved` it would carry two definitions of "successful
    // (for 1 or more)" in two files, and a drift between them would make
    // the card add AND burn on the same bleed (docs/path-cards-design.md
    // §5). Clause 2 says "performs", not "successfully performs".
    krcgId: 102323,
    name: "Forward Momentum",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      pathBleedCounters: { path: "Cathari", amount: 1 },
      pathUnlockForCounters: { path: "Cathari", counters: 2 },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Victory points (docs/victory-points-design.md) ---
  {
    // "Unique master. Only usable if you have one or more victory points.
    //  Put this card in play. You may lock this card during your unlock
    //  phase to gain 1 pool."
    // The play gate and the lock are the bespoke `momentumsEdge`. §3
    krcgId: 101237,
    name: "Momentum's Edge",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Only usable if you have at least 1 victory point. Lose 1
    //  victory point and put this card in play. During your unlock phase,
    //  move 1 pool from your prey's pool to your pool. If you are ousted,
    //  your predator gains an additional victory point. At the end of the
    //  game, if you have not been ousted, you gain an additional victory
    //  point."
    // Not unique, so every copy in play answers. The bespoke `gambitAccepted`.
    // §3
    krcgId: 100799,
    name: "Gambit Accepted",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Choose a Methuselah who has received a victory point since your last
    //  turn. Successful referendum means the Methuselah must immediately
    //  lock all of his or her minions; the minions do not unlock as normal
    //  during the Methuselah's next unlock phase." §6
    krcgId: 101099,
    name: "Lextalionis",
    cardType: "politicalAction",
    bloodCost: 0,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [{ kind: "refLockSeatMinions", chosen: "receivedVictoryPointSinceYourLastTurn" }],
      },
    ],
  },
  {
    // "Out-of-turn. Boon. Give pool to a Methuselah with no pool to keep
    //  them in the game, and put this card in play. During each of their
    //  unlock phases, you can steal 1 pool from that Methuselah. You gain
    //  any victory point gained by that Methuselah instead of them, until
    //  you are being ousted or until you have gained 1 victory point from
    //  this card. Burn this card after you have gained 1 victory point from
    //  this card."
    // A Boon, so Blood Trade's "no more boons" bars it. The play, the steal
    // and the claim are the bespoke `lifeBoon`. §4
    krcgId: 101103,
    name: "Life Boon",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    keywords: ["boon"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Boons (docs/boons-design.md) ---
  {
    // "Master: out-of-turn. Boon. Only usable when a minion you control
    //  would successfully block. The action resolves as if unblocked
    //  instead. Put this card on the acting minion. This minion cannot block
    //  your minions. Burn this card if you block this minion again, or when
    //  this minion's controller has less than 6 pool."
    // The bespoke `lesserBoon`; the three standing clauses are statics. §2
    krcgId: 101095,
    name: "Lesser Boon",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    keywords: ["boon"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: out-of-turn. Boon. Only usable if another Methuselah is being
    //  bled by a minion you do not control and the bleed amount is 1 or
    //  more, after blocks are declined. Put this card in play. You burn pool
    //  for this bleed instead of the target Methuselah (and the bleed is
    //  still successful), or this card if you don't burn at least 1 pool. If
    //  you are about to be successfully bled, you can burn this card to have
    //  that Methuselah burn pool instead of you (and the bleed is still
    //  successful)."
    // The bespoke `majorBoon`; the engine's one bleed burn reads the payer. §3
    krcgId: 101145,
    name: "Major Boon",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    keywords: ["boon"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: out-of-turn. Boon. Only usable when a vampire controlled by
    //  another Methuselah is going into torpor. Put this card on that
    //  vampire to prevent that vampire from going to torpor (combat still
    //  ends, if any). This vampire cannot bleed you. Burn this card if this
    //  vampire rescues a vampire you control from torpor."
    // Played into the `torpor` window. The bespoke `minorBoon`. §4
    krcgId: 101219,
    name: "Minor Boon",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    keywords: ["boon"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master: out-of-turn. Boon. Only usable when you are being ousted.
    //  Other Methuselahs may bid pool to keep you in the game. If one does,
    //  put this card in play. As a master phase action, the high bidder may
    //  steal up to 2 pool from you. You may burn this card by giving that
    //  Methuselah 6 pool during your master phase."
    // Played into the `oust` window; the auction is a chain of choice
    // frames. The bespoke `extremisBoon`. §5
    krcgId: 100676,
    name: "Extremis Boon",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    keywords: ["boon"],
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Auctions for control (docs/auctions-design.md). Three masters that
  //     sell a card in play to the highest bidder. They share Extremis
  //     Boon's auction, which is one chain of choice frames for all four.
  {
    // "Master. Choose a vampire with capacity of 6 or less. Each Methuselah
    //  bids pool for control of that vampire. The highest bid goes to the
    //  vampire's controller; that bidder then takes control of the vampire.
    //  If the controller wins, half the winning bid (rounded up) goes to the
    //  blood bank." The bespoke `hostileTakeover`. §3
    krcgId: 100939,
    name: "Hostile Takeover",
    cardType: "master",
    bloodCost: 0,
    poolCost: 1,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Choose a card you control. Starting to your left and
    //  proceeding clockwise, other Methuselahs may bid pool for control of
    //  that card. Highest bidder takes control of the card. You collect pool
    //  from the two highest bidders." The bespoke `malkavianTimeAuction`. §3
    krcgId: 101158,
    name: "Malkavian Time Auction",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Master. Requires a ready justicar. Choose a vampire. Methuselahs may
    //  bid pool for control of that vampire. The winner pays the bid to the
    //  blood bank and takes control. Methuselahs may be credited up to 5 pool
    //  on the bid: winner pays 1 pool toward his or her debt during his or
    //  her discard phase until the debt is repaid. Only 1 Temptation of
    //  Greater Power can be played in a game." The bespoke
    //  `temptationOfGreaterPower`. §4
    krcgId: 101955,
    name: "Temptation of Greater Power",
    cardType: "master",
    bloodCost: 0,
    poolCost: 3,
    requiresControlledTitle: ["justicar"],
    oncePerGameByName: true,
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- Wave 106: the actor unlocks after the equip
  //     (docs/equip-unlocks-design.md).
  {
    // "Melee weapon. Do not replace until after this action. Strength+1
    //  damage each strike. If the action to equip with the Baseball Bat is
    //  successful, unlock the acting minion at the end of the turn." §2–§3
    krcgId: 100137,
    name: "Baseball Bat",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 1,
    delayedReplace: "afterAction",
    successUnlocksActor: "endOfTurn",
    weapon: { damage: null, handBonus: 1, ranged: false, aggravated: false },
    permanent: { where: "bearer", statics: {}, tags: ["weapon", "melee"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "If the action to equip with the Leather Jacket is successful, unlock
    //  the acting minion at the end of the turn. Bearer may burn Leather
    //  Jacket to prevent all the damage from the opposing minion's strike.
    //  A minion may have only one Leather Jacket." §2–§3
    krcgId: 101081,
    name: "Leather Jacket",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    successUnlocksActor: "endOfTurn",
    permanent: {
      where: "bearer",
      statics: {},
      exclusiveKey: "Leather Jacket",
      equipmentAbilities: { burnToPreventStrike: true },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "If the action to equip with the Powder is successful, unlock the
    //  acting minion during the next discard phase. The bearer can burn
    //  this equipment before range is determined in a round of combat. If
    //  they do so, the opposing minion cannot use cards requiring Protean
    //  [pro] or Vicissitude [vic] until the end of combat and if the
    //  opposing minion is a werewolf, they get -2 strength until the end
    //  of combat." §2, §4
    krcgId: 101427,
    name: "Powder of Rigidity",
    cardType: "equipment",
    bloodCost: 0,
    poolCost: 0,
    successUnlocksActor: "discardPhase",
    permanent: {
      where: "bearer",
      statics: {},
      equipmentAbilities: {
        burnToBanDisciplines: { disciplines: ["pro", "vic"], werewolfStrength: -2 },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Unique ghoul with 1 life. 0 strength, 0 bleed. If the action to
    //  recruit Repo Man is successful, unlock the acting minion at the end
    //  of the turn. Repo Man can retrieve the first vehicle you find in your
    //  library as a +2 stealth action. …" The action is the bespoke
    //  `repoMan`. *"Ghouls are monsters, not mortal"* [ANK 20200203-2]. §5
    krcgId: 101605,
    name: "Repo Man",
    cardType: "ally",
    bloodCost: 1,
    poolCost: 0,
    unique: true,
    successUnlocksActor: "endOfTurn",
    ally: { life: 1, strength: 0, bleed: 0 },
    permanent: { where: "bearer", statics: {}, tags: ["ghoul"] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  // --- The token-vampire gate (docs/token-vampire-design.md). Unblocked
  //     by the owner 2026-09-03. Two cards, and they are the same card
  //     twice: a LIBRARY card that becomes a 1-capacity vampire, which is
  //     the ally machinery with `kind: "vampire"`. The token enters with 0
  //     blood, so "must hunt this turn" is p. 21's mandatory hunt and
  //     needs no code at all.
  {
    // "+1 stealth action. Requires a non-sterile Follower of Set with
    // capacity 5 or more. Put this card in play. It becomes a 1-capacity
    // (non-unique) Follower of Set and must hunt this turn. You can search
    // your library (shuffle afterward), hand, and/or ash heap for a
    // Discipline master card and put it on this new vampire."
    //
    // "Follower of Set" is the MINISTRY — the fifth card in the pool to
    // print a legacy clan name, and the reason
    // tests/cards/clan-vocabulary.test.ts exists. Both the requirement and
    // the created vampire read Ministry.
    krcgId: 102159,
    name: "Waters of Duat",
    cardType: "action",
    bloodCost: 1,
    requiresClan: ["Ministry"],
    requiresCapacity: 5,
    requiresNonSterile: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "becomesVampire",
            capacity: 1,
            clan: "Ministry",
            searchDisciplineMaster: true,
          },
        ],
      },
    ],
  },
  {
    // "+1 stealth action. Requires a non-sterile baron. Put this card in
    // play. It becomes a 1-capacity (non-unique) Anarch vampire of the
    // same clan as the acting vampire and must hunt this turn. You can
    // search your library (shuffle afterward), hand and/or ash heap for a
    // Discipline master card and put it on this new vampire."
    krcgId: 102246,
    name: "Childe of the Revolution",
    cardType: "action",
    bloodCost: 1,
    requiresTitle: ["baron"],
    requiresNonSterile: true,
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          {
            kind: "becomesVampire",
            capacity: 1,
            clanFromActor: true,
            sect: "anarch",
            searchDisciplineMaster: true,
          },
        ],
      },
    ],
  },
  // --- The wraith/zombie gate (docs/wraith-zombie-design.md). Unblocked
  //     by the owner 2026-09-02; 14 cards, every remaining ally and the
  //     last reaction in the pool. "Wraith" and "zombie" appear NOWHERE in
  //     the rulebook — like "ghoul" they are printed words other cards
  //     filter on, so the sub-type is `ally.subtype` and carries no rules.
  {
    // "Unique wraith with 1 life. 1 strength, 1 bleed. Fiorella can lock
    // to give another wraith or zombie ally you control +1 stealth or +1
    // intercept."
    krcgId: 102322,
    name: "Fiorella, Empty One",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    ally: { life: 1, strength: 1, bleed: 1, subtype: "wraith" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      // `permanent.lockGrant` is compiled inside the MASTER compiler and
      // never reaches an ally (the recorded structural limit), so this is
      // City Star Taxi's `lockForStealth` generalized to two grants and a
      // sub-type filter rather than a third spelling of the clause.
      allyAbilities: {
        lockForGrant: { amount: 1, grants: ["stealth", "intercept"], to: "undeadAlly" },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "A vampire can play only one Shadow Sentinel between their unlock
    // phases.
    //  [obl] Only usable by a locked vampire. This vampire wakes.
    //  [OBL] Usable by a locked vampire. Choose a locked wraith or zombie
    //  ally you control. The chosen ally wakes."
    //
    // The superior drops the word "ONLY", which is the whole difference:
    // it may be played by an unlocked vampire, because the vampire is not
    // the one waking. So `byLockedMinion` sits on the basic mode alone —
    // the "widen the candidates if any mode wants it, then gate per mode"
    // shape the reaction compiler already uses.
    krcgId: 102294,
    name: "Shadow Sentinel",
    cardType: "reaction",
    bloodCost: 0,
    usable: ["oncePerUnlockPhase", "byVampire"],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        usable: ["byLockedMinion"],
        effects: [{ kind: "wake" }],
      },
      {
        level: "superior",
        discipline: "obl",
        effects: [{ kind: "wakeOther", who: "undeadAlly" }],
      },
    ],
  },
  {
    // "Wraith with 1 life. 1 strength, 1 bleed.
    //  [obl] This ally can perform actions the turn it is recruited.
    //  Unlock this vampire if this is their first successful recruit ally
    //  action this turn. This ally can play non-action cards requiring
    //  basic Oblivion [obl] as a vampire. During your unlock phase, burn
    //  this ally.
    //  [OBL] As above, but during your unlock phase, you can burn 1 pool
    //  instead of burning this ally."
    //
    // A ghost that will not stay: it acts at once and is gone by your next
    // unlock phase unless the superior's pool is paid. "Non-action cards"
    // narrows p. 11's play-as-a-vampire rule, and is one gate where action
    // cards are enumerated rather than a second mechanism.
    krcgId: 102296,
    name: "Spectral Servitor",
    cardType: "ally",
    bloodCost: 1,
    poolCost: 0,
    ally: {
      life: 1,
      strength: 1,
      bleed: 1,
      subtype: "wraith",
      actsWhenRecruited: true,
      unlockRecruiterOnFirst: true,
      playsAsVampire: { obl: "basic" },
    },
    permanent: {
      where: "bearer",
      statics: { playsAsVampireNonActionOnly: true, unlockSelfBurn: {} },
      tags: [],
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [] },
      {
        level: "superior",
        discipline: "obl",
        statics: {
          playsAsVampireNonActionOnly: true,
          unlockSelfBurn: { payPoolInstead: 1 },
        },
        effects: [],
      },
    ],
  },
  {
    // "Zombie with 6 life. 3 strength, 0 bleed.
    //  [obl] After this ally enters play, burn it unless you remove an
    //  ally or vampire in your ash heap from the game. This ally cannot
    //  gain life. This ally can enter combat with a minion as a Ⓓ action
    //  that costs 1 life.
    //  [OBL] As above, and during the first round of each combat, this
    //  ally can burn 1 life to get 1 press."
    //
    // WHOLE as of 2026-09-03: burnt VAMPIRES now go to their owner's ash
    // heap (p. 34), so "an ally OR VAMPIRE in your ash heap" matches both
    // halves. A vampire's card carries no handler, so it answers no
    // printed type and is admitted by `includeCrypt` rather than by the
    // type filter (docs/ledger-closeout.md §9). An ally's life IS its
    // blood field (p. 11), so the rush's "costs 1 life" is an ordinary
    // blood cost.
    krcgId: 102304,
    name: "Rotting Behemoth",
    requiresClan: ["Hecata"],
    cardType: "ally",
    bloodCost: 3,
    poolCost: 0,
    ally: {
      life: 6,
      strength: 3,
      bleed: 0,
      subtype: "zombie",
      enterPlayAshCost: { cardTypes: ["ally"], includeCrypt: true },
    },
    rush: { targets: "minion", cost: { blood: 1 } },
    permanent: {
      where: "bearer",
      statics: { cannotGainLife: true },
      tags: [],
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [] },
      {
        // The press belongs to the SUPERIOR alone, so it rides in mode
        // statics rather than the card-level `allyAbilities` block.
        level: "superior",
        discipline: "obl",
        statics: {
          cannotGainLife: true,
          pressForLife: { life: 1, firstRoundOnly: true, selfOnly: true },
        },
        effects: [],
      },
    ],
  },
  {
    // "+1 stealth action. Put this card in play with 2 counters. During
    // your unlock phase, you can burn 1 counter from this card. You can
    // burn counters from no more than two Split the Veil cards each unlock
    // phase. If this card has no counters, burn it and move a wraith or
    // zombie ally from your ash heap to your ready region with life equal
    // to its starting life."
    //
    // The payoff is the first effect in the pool that puts a MINION back
    // into play (§5). It is a MOVE, not a recruit, so the ally can act at
    // once — p. 22's "cannot act the turn it is recruited" names an action
    // that did not happen here.
    krcgId: 102297,
    name: "Split the Veil",
    requiresClan: ["Hecata"],
    cardType: "action",
    bloodCost: 0,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      unlockCountdown: { maxCardsPerPhase: 2, payoff: "returnUndeadAllyFromAshHeap" },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", counters: 2 },
        ],
      },
    ],
  },
  {
    // "Unique wraith with 1 life. 1 strength, 1 bleed. The Heartrender can
    // remove itself from the game to burn a non-wraith non-zombie ally or
    // retainer as a +1 stealth Ⓓ action."
    //
    // The action itself is a bespoke overlay below (the Warsaw Station
    // shape): it targets either a MINION (an ally) or a CARD IN PLAY (a
    // retainer), which no single existing grant clause covers.
    krcgId: 102327,
    name: "Heartrender",
    cardType: "ally",
    bloodCost: 0,
    poolCost: 1,
    unique: true,
    ally: { life: 1, strength: 1, bleed: 1, subtype: "wraith" },
    permanent: { where: "bearer", statics: {}, tags: [] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Zombie with 1 life. 1 strength, 1 bleed.
    //  [obl] This ally cannot have or use equipment or retainers. During a
    //  bleed action, you can lock another copy of this ally you control to
    //  give this ally +1 bleed.
    //  [OBL] As above, and during a bleed action, a Hecata you control can
    //  burn 1 blood to give this ally +1 bleed."
    //
    // "Another copy" is a query over minions with the same name, not
    // stored state. The superior's extra clause rides in MODE statics,
    // which already merge into the ally's entry (the Feral Hound shape).
    krcgId: 102293,
    name: "Bone Shambler",
    requiresClan: ["Hecata"],
    cardType: "ally",
    bloodCost: 1,
    poolCost: 0,
    ally: { life: 1, strength: 1, bleed: 1, subtype: "zombie" },
    permanent: {
      where: "bearer",
      statics: {
        cannotBeEquipped: { retainers: true },
        bleedFromCopy: { cost: "lockCopy", amount: 1 },
      },
      tags: [],
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [] },
      {
        level: "superior",
        discipline: "obl",
        statics: {
          cannotBeEquipped: { retainers: true },
          bleedFromCopy: { cost: "lockCopy", amount: 1 },
          bleedFromClanBlood: { clan: "Hecata", blood: 1, amount: 1 },
        },
        effects: [],
      },
    ],
  },
  {
    // "Zombie with 2 life. 1 strength, 1 bleed.
    //  [obl] This ally can burn 1 life to prevent 1 damage to another copy
    //  of this ally you control in combat. This ally cannot have or use
    //  equipment.
    //  [OBL] As above, and during a bleed action, this ally can burn 1
    //  life from another copy of this ally you control to get +1 bleed."
    //
    // The prevention is for a minion that is NOT the preventer, which is
    // exactly what `preventDamageFor` was built for (Martyr's Resilience).
    krcgId: 102326,
    name: "Gravebound Drone",
    cardType: "ally",
    bloodCost: 2,
    poolCost: 0,
    ally: { life: 2, strength: 1, bleed: 1, subtype: "zombie" },
    permanent: {
      where: "bearer",
      statics: {
        cannotBeEquipped: {},
        preventForCopy: { life: 1, amount: 1 },
      },
      tags: [],
    },
    usable: [],
    modes: [
      { level: "basic", discipline: "obl", effects: [] },
      {
        level: "superior",
        discipline: "obl",
        statics: {
          cannotBeEquipped: {},
          preventForCopy: { life: 1, amount: 1 },
          bleedFromCopy: { cost: "burnCopyLife", amount: 1 },
        },
        effects: [],
      },
    ],
  },
  {
    // "Unique location. After a zombie (ally or retainer) you control is
    // burned, you can add 1 counter to this location. During a bleed
    // action, you can burn 1 counter from this location to give a zombie
    // ally you control +1 bleed."
    //
    // The counter is taken automatically: it is costless, purely
    // beneficial, and this card has no clause that punishes holding them
    // (the Show of Force reading). The retainer half of "(ally or
    // retainer)" enumerates nothing — the pool has no undead retainers.
    krcgId: 102313,
    name: "Cursed Abattoir",
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location"],
      counterOnUndeadBurned: { tag: "zombie", amount: 1 },
      bleedForCounter: { amount: 1, tag: "zombie" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "+1 stealth action. Unique. Put this card in play with 4 counters.
    // Once each combat, you can burn 1 counter from this card to give a
    // wraith or zombie ally you control 1 maneuver or press. If this card
    // has no counters, burn it."
    krcgId: 102314,
    name: "Dance of the Dead",
    cardType: "action",
    bloodCost: 0,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: [],
      combatGrantForCounter: { grants: ["maneuver", "press"], burnWhenEmpty: true },
    },
    usable: [],
    modes: [
      {
        level: "basic",
        discipline: null,
        effects: [
          { kind: "actionStealth", amount: 1 },
          { kind: "putInPlayOnSuccess", counters: 4 },
        ],
      },
    ],
  },
  {
    // "Unique location. Hunting ground. During your unlock phase, a ready
    // vampire you control who follows the Path of Death and the Soul can
    // gain 1 blood, OR a wraith or zombie ally you control can gain 1
    // life, not to exceed its starting life. A vampire can gain blood from
    // only one hunting ground each turn."
    //
    // WHOLE as of 2026-09-03. This card sat on BOTH blocked lists; the
    // wraith/zombie gate closed its ally branch, and the Path branch
    // closed when a Path turned out to be a printed CRYPT trait rather
    // than something a card grants (docs/path-cards-design.md §0). The
    // vampire branch filters on `huntingGround.path`, the ally branch on
    // `undeadAllyLife`. docs/wraith-zombie-design.md §6
    krcgId: 102311,
    name: "Burial Site Hunting Ground",
    cardType: "master",
    bloodCost: 0,
    poolCost: 2,
    unique: true,
    permanent: {
      where: "seat",
      statics: {},
      tags: ["location", "hunting ground"],
      // `clan`/`sect`/`title` would be the vampire filter; the Path one has
      // no field because the engine models no Paths. Setting `amount: 0`
      // would be a lie, so the vampire branch simply has no filter it can
      // pass: `path` is unmodelled, and the ally branch is what plays.
      huntingGround: { amount: 1, undeadAllyLife: 1, path: "Death and the Soul" },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Wraith with 1 life. 1 strength, 1 bleed. You can burn this ally to
    // give a minion controlled by your predator or prey -1 stealth. You
    // can burn this ally as an action directed at an ally you control is
    // announced to have it fail."
    //
    // Two burn-self abilities with different windows: the first is a
    // stealth effect and lives where stealth is read; the second is the
    // Szlachta Bodyguard clause — the action FAILS rather than being
    // blocked, so no combat follows.
    krcgId: 102292,
    name: "Screamer",
    requiresClan: ["Hecata"],
    cardType: "ally",
    bloodCost: 0,
    poolCost: 1,
    ally: { life: 1, strength: 1, bleed: 1, subtype: "wraith" },
    permanent: {
      where: "bearer",
      statics: {},
      tags: [],
      allyAbilities: {
        burnForStealthPenalty: { amount: 1, whose: "predatorOrPrey" },
        burnToFailAction: { targetKind: "ally" },
      },
    },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
  },
  {
    // "Only usable as an action to recruit or employ a wraith or zombie is
    //  announced.
    //  [obl] +1 stealth, even if stealth is not yet needed.
    //  [OBL] As above, and if the action is successful, this vampire can
    //  burn 1 blood to unlock after action resolution."
    krcgId: 102300,
    name: "Paths in Two Worlds",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["asUndeadRecruit"],
    modes: [
      {
        level: "basic",
        discipline: "obl",
        usable: ["evenIfNotNeeded"],
        effects: [{ kind: "modifyStealth", amount: 1 }],
      },
      {
        level: "superior",
        discipline: "obl",
        usable: ["evenIfNotNeeded"],
        effects: [
          { kind: "modifyStealth", amount: 1 },
          { kind: "unlockAfterResolution", blood: 1, target: "self", ifSuccessful: true },
        ],
      },
    ],
  },
  {
    // "Only usable by a ready unlocked vampire other than the acting
    //  wraith or zombie ally.
    //  [dom] or [obl] The acting ally gets +1 bleed (limited).
    //  [DOM] or [OBL] As above, and after action resolution, this vampire
    //  can burn 1 blood to unlock the acting ally."
    //
    // p. 12: an action modifier played by a minion OTHER than the acting
    // one is still the acting Methuselah's card. Deferred when the
    // other-vampire gate was built, for want of the wraith/zombie half.
    krcgId: 102325,
    name: "Gifts From Hereafter",
    cardType: "actionModifier",
    bloodCost: 0,
    usable: ["byOtherUnlockedVampire", "actingIsUndeadAlly"],
    modes: [
      {
        level: "basic",
        discipline: ["dom", "obl"],
        effects: [{ kind: "modifyBleed", amount: 1, limited: true }],
      },
      {
        level: "superior",
        discipline: ["dom", "obl"],
        effects: [
          { kind: "modifyBleed", amount: 1, limited: true },
          { kind: "unlockAfterResolution", blood: 1, target: "actingMinion" },
        ],
      },
    ],
  },
];

/**
 * THE CRYPT (docs/crypt-plan.md, docs/crypt-wave-1.md).
 *
 * A crypt card is never played — a vampire is influenced out — so these
 * specs carry no cost, no modes and no play window. Their whole content
 * is a `permanent` block, which rides onto the vampire as a
 * SELF-ATTACHED ENTRY exactly as an ally's card text does. That is what
 * lets the entire `permanent` vocabulary reach crypt abilities without a
 * second set of rules.
 *
 * **118 of the 217 crypt cards need no spec at all** — their text is a
 * bare sect/title line, which the importer already reads. Only a card
 * with real ability text appears here.
 *
 * Wave 1 is the STATICS: flat traits, and traits conditioned on the
 * action, the acting minion, or the board. Nothing here needs a hook.
 */
export const cryptSpecs: CardSpec[] = [
  // --- Flat traits. The whole ability is one printed line. ---
  flatCrypt(201540, "Catalina Vega (G6)", { bleed: 1 }),
  flatCrypt(201555, "Lenny Burkhead (G6)", { bleed: 1 }),
  flatCrypt(201597, "Kamile Paukstys (G6)", { bleed: 1 }),
  flatCrypt(201602, "Massimiliano (G6)", { strength: 1 }),
  flatCrypt(201614, "Valeriya Zinovieva (G6)", { strength: 1 }),
  flatCrypt(201715, "Rinaldo Albizzi (G6)", { intercept: 1 }),
  flatCrypt(201739, "Anousha, The Maniac (G6)", { strength: 1 }),
  flatCrypt(201783, "Hafthor Thorsteinsson (G7)", { intercept: 1 }),

  // --- Conditioned on the ACTION being performed. ---
  condCrypt(200132, "Ariane (G5)", [{ stealth: -1, actionDirected: false }]),
  condCrypt(201545, "The Dowager (G6)", [{ intercept: 1, actionDirected: true }]),
  condCrypt(201601, "Martina Srnankova (G6)", [{ intercept: 1, actionKinds: ["bleed"] }]),
  condCrypt(201656, "Oluwafunmilayo (G6)", [
    // A political action announces as `cardEffect`; what tells it apart is
    // the announcement's `cardTypes` — the announcing card's printed type
    // (the Depravity precedent), or `politicalAction` stamped by a card in
    // play that GRANTS one (docs/granted-action-requirements-design.md §4).
    { intercept: 1, actionCardTypes: ["politicalAction"] },
  ]),
  condCrypt(201668, "Castellan (G7)", [
    { intercept: 1, actionDirected: true },
    { intercept: -1, actionDirected: false },
  ]),
  condCrypt(201777, "Verrix, Naughty Boy (G6)", [{ stealth: 1, actionKinds: ["bleed"] }]),
  condCrypt(201752, "Frau Schädel (G6)", [
    { stealth: 1, actionCardTypes: ["ally", "retainer"] },
  ]),
  condCrypt(201759, "Kalyani, Agent of Doom (G6)", [
    { stealth: -1, actionKinds: ["hunt"] },
  ], { strength: 1 }),

  // --- Conditioned on the ACTING MINION (who is coming at you). ---
  condCrypt(201538, "Bret Stryker (G6)", [
    { intercept: -1, actingMinion: { titled: true } },
  ]),
  condCrypt(201710, "Azucena (G6)", [
    // "Younger"/"older" are relative to Azucena's own derived capacity.
    { intercept: 1, actingMinion: { clan: "Lasombra", younger: true } },
    { intercept: -1, actingMinion: { clan: "Lasombra", older: true } },
  ]),
  // "Sabbat: L'Épuisette gets +1 bleed against a Methuselah who controls a
  // READY Toreador." Wave 115: Osvaldo's shape, with "ready" — Toreador,
  // not Toreador antitribu, which is a different clan (p. 4).
  condCrypt(200800, "L'Épuisette (G4)", [
    {
      bleed: 1,
      actionKinds: ["bleed"],
      controller: { targetControlsReadyClan: ["Toreador"] },
    },
  ]),
  // ---- Wave 116: First Blood Nosferatu (docs/first-blood-nosferatu-design.md)

  // "Camarilla: Jeremy can bleed with +1 bleed as a Ⓓ action." His bleed
  // IS the Ⓓ action, so this is +1 bleed on his BLEED actions — and only
  // those, which is why it is conditional and not a flat trait (§1).
  condCrypt(200696, 'Jeremy "Wix" Wyzchovsky (G4)', [
    { bleed: 1, actionKinds: ["bleed"] },
  ]),
  // "Camarilla primogen: Gustaphe can enter combat with a minion controlled
  // by your predator or prey as a Ⓓ action." (§4)
  rushCrypt(200549, "Gustaphe Brunnelle (G4)", {
    targets: "minion",
    controlledBy: "predatorOrPrey",
  }),
  // "Camarilla: The controller of the minion in combat with Harold plays
  // with an open hand." Open to the WHOLE TABLE (owner ruling 2026-11-10,
  // §2) — Owl Companion's static, read off Harold himself.
  flatCrypt(200571, "Harold Tanner (G4)", { revealsOpposingHand: true }),
  // "Camarilla: Damage Petra inflicts on Baali is aggravated. A vampire
  // burns 1 blood after using a press to continue combat with her." No
  // Baali is in the pool yet; the clause is built anyway (owner ruling
  // 2026-11-10) and tested on a constructed Baali (§5).
  flatCrypt(201116, "Petra (G4)", {
    allDamageAggravatedVsClan: "Baali",
    pressToContinueBloodToll: 1,
  }),
  // "Camarilla Prince of Washington, D.C.: Benjamin can call a referendum
  // to give you +1 hand size until the end of the game as a +1 stealth
  // political action." Black Forest Base's grant, limited to Benjamin
  // himself, with a payout no frame outlives (§3).
  {
    ...cryptPerm(200190, "Benjamin Rose (G5)", {
      politicalGrant: {
        who: { self: true },
        stealth: 1,
        effect: { gainPool: 0, handSizeForGame: 1 },
      },
    }),
    referendumEffect: "other",
  },
  condCrypt(201767, "Osvaldo Kühnemann (G6)", [
    {
      bleed: 1,
      actionKinds: ["bleed"],
      controller: { targetControlsClan: ["Toreador", "Ventrue"] },
    },
  ]),
  // ---- Wave 117: First Blood Ventrue (docs/first-blood-ventrue-design.md)

  // "Camarilla primogen: During your discard phase, Emily can burn the
  // Edge to unlock." Kalinda's clause, narrowed to one window.
  cryptPerm(200421, "Emily Carson (G5)", { unlockForEdge: "discardPhase" }),
  // "While João has no title, he cannot block titled vampires. He gets +1
  // stealth during actions to put vampires in play." The second clause is
  // whole but inert: no action in the pool carries the tag (owner ruling
  // 2026-11-10, §1).
  condCrypt(
    200707,
    "João Bilé (G4)",
    [{ stealth: 1, actionCardTags: ["putsVampireInPlay"] }],
    { cannotBlockTitledWhileUntitled: true },
  ),
  // "Camarilla Prince of Chicago: Once each combat, Lodin can prevent 1
  // damage from an opposing minion's strike." Kevlar Vest's prevention,
  // limited to the other combatant's strikes.
  cryptPerm(200848, "Lodin (Olaf Holte) (G5)", {
    preventByStrikeSource: { fromGun: 1, otherwise: 1, opposingStrikesOnly: true },
  }),
  // Bespoke overlays: `mustafa` and `victorDonaldson`.
  cryptPerm(201026, "Mustafa, The Heir (G4)", {}),
  cryptPerm(201438, "Victor Donaldson (G5)", {}),

  // ---- Wave 118: First Blood Tremere (docs/first-blood-tremere-design.md)

  // "Camarilla: Aidan gets 1 optional press each combat." Abaddon's shape.
  flatCrypt(200025, "Aidan Lyle (G5)", { pressPerCombat: 1 }),
  // "Camarilla: Tzimisce get -1 intercept against Rutor." Stolen Police
  // Cruiser's penalty with a clan arm. Whole but inert: the pool has no
  // Tzimisce yet, so the test builds one (§1).
  flatCrypt(201213, "Rutor (G5)", {
    opposingInterceptPenalty: { amount: 1, clans: ["Tzimisce"] },
  }),
  // "Camarilla Prince of Geneva: Troius cannot cast votes or ballots
  // against blood hunt referendums. +1 strength."
  flatCrypt(201388, "Troius (G4)", { cannotVoteAgainstBloodHunt: true, strength: 1 }),
  // "Camarilla primogen: If Zane is not a prince, he can call a referendum
  // to receive (and contest) the title held by a prince as a +1 stealth
  // political action." Benjamin Rose's grant; the gate, the terms and the
  // payout are the bespoke overlay `zane`.
  {
    ...cryptPerm(201501, "Zane (G5)", {
      politicalGrant: { who: { self: true }, stealth: 1, effect: { gainPool: 0 } },
    }),
    referendumEffect: "other",
  },

  // ---- Wave 119: First Blood Toreador (docs/first-blood-toreador-design.md)

  // "Camarilla primogen: Burn 1 pool after Thomas goes to torpor." Fame's
  // drain at 1 pool, on his own entry.
  cryptPerm(201366, "Thomas De Lutrius (G4)", {
    leaveReadyDrain: { amount: 1, how: "torpor", bearerOnly: true },
  }),
  // "Camarilla: In a referendum, Tyler gets +1 vote after a Methuselah
  // burns the Edge for a vote. He cannot block Nosferatu."
  flatCrypt(201398, "Tyler McGill (G5)", {
    votesAfterEdgeBurned: 1,
    cannotBlockClans: ["Nosferatu"],
  }),
  // "Camarilla Prince of Prague: Contesting a title costs Vasily +1 blood
  // unless you have the Edge." Read by `titleContestBloodCost`. Whole but
  // inert: nothing else in the pool is Prince of Prague (§1).
  flatCrypt(201430, "Vasily (G5)", { contestSurchargeUnlessEdge: 1 }),
  // Bespoke overlays: `kateline` and `epikasta`.
  cryptPerm(200763, "Kateline Nadasdy (G4)", {}),
  cryptPerm(200427, "Epikasta Rigatos (G4)", {}),

  // ---- Wave 120: Keepers of Tradition combat (docs/keepers-of-tradition-design.md §1)

  // "Camarilla primogen: Once each combat, Eugene can strike: dodge." —
  // Flávio's clause word for word.
  cryptPerm(200441, "Eugene (G4)", { grantsStrikePerCombat: { kind: "dodge" } }),
  // "Camarilla: Gotsdam can burn 1 blood to strike: combat ends. He treats
  // aggravated damage as normal damage in combat. Frenzy cards cannot be
  // played on him." The strike is Agnieszka's clause word for word; the
  // other two are the standing forms of Skin of Night and Tranquility
  // Shield.
  cryptPerm(200530, "Gotsdam, The Tired Warrior (G4)", {
    statics: { aggravatedAsNormalInCombat: true, noFrenzyCards: true },
    grantsStrikePerCombat: { kind: "combatEnds", bloodCost: 1 },
  }),

  // ---- Wave 121: Keepers of Tradition votes (docs/keepers-of-tradition-design.md §2)

  // "Gustav can lock during the polling step of any referendum to get +5
  // votes. +1 bleed." The lock is the `gustav` overlay.
  cryptPerm(200550, "Gustav Breidenstein (G4)", { statics: { bleed: 1 } }),
  // "If a political action card Johannes plays or a referendum he calls is
  // canceled, the Methuselah canceling it burns 2 pool." The `johannes`
  // overlay. He brings Dementation into the crypt; his own text uses none.
  cryptPerm(200713, "Johannes Castelein (G4)", {}),

  // --- Conditioned on the BOARD. Every one derived on each read. ---
  condCrypt(201667, "Branimira (G6)", [{ intercept: 1, controller: { poolAtMost: 9 } }]),
  condCrypt(201748, "Devorah (G6)", [{ stealth: 1, controller: { poolAtMost: 5 } }]),
  condCrypt(201740, "Anxo Vilela (G6)", [{ strength: 1, controller: { hasEdge: true } }]),
  condCrypt(201747, "Damian (G6)", [
    { bleed: 1, controller: { controlsReadyTitle: ["cardinal"] } },
  ]),
  condCrypt(201625, "Carmelita Neillson (G7)", [{ handSize: 1 }]),
  condCrypt(201760, "Khin Aye (G6)", [
    { handSize: 1, controller: { predatorHasMoreReadyMinions: true } },
  ]),
  condCrypt(201678, "Neserian (G6)", [
    { bleed: -1, controller: { locations: "none" } },
    { votes: 1, controller: { locations: "some" } },
  ]),
  condCrypt(201775, "Üresség (G6)", [
    { votes: 1, controller: { preyPoolAtMost: 10 } },
    { bleed: 1, controller: { preyPoolAtMost: 10 } },
  ]),

  // --- Combat statics the engine already grants from a card in play. ---
  flatCrypt(201658, "Saku Pihlajamäki (G6)", { maneuverPerCombat: 1 }),
  flatCrypt(201772, "Serhat Gunde, Combat Junkie (G6)", { pressPerCombat: 1 }),
  flatCrypt(201663, "Abaddon (G7)", { maneuverPerCombat: 1, pressPerCombat: 1 }),

  // --- Blocking. All three statics already exist; one was built the day
  //     before this wave for a library card that prints Aelswith's line. ---
  flatCrypt(201758, "Jürgen, The Libertine (G6)", {
    // "Minions must burn 1 blood OR LIFE to attempt to block" — the
    // or-life half is what lets an ALLY pay at all (p. 22).
    blockToll: { amount: 1, payWith: "bloodOrLife" },
  }),
  flatCrypt(201735, "Aelswith, The Irresistible (G6)", {
    // Word for word Terrifying Visage's clause (docs/path-cards-design.md
    // §3), which is why this card cost nothing to add.
    blockedPoolToll: { amount: 1 },
  }),
  // --- WAVE 2: granted actions and unlock riders
  //     (docs/crypt-wave-2.md). Every one of these runs on machinery the
  //     library waves already built; the crypt card is data.

  // "Can enter combat with a minion as a Ⓓ action" — the ally rush
  // clause, word for word, on a vampire.
  rushCrypt(201613, "Theo Bell (G6)", { targets: "minion" }, { strength: 1 }),
  rushCrypt(201781, "Barachiel (G7)", { targets: "minion" }),
  rushCrypt(201729, "Dafina Hanganu (G6)", { targets: "minion" }),
  // "…with a LOCKED vampire": `enumerateRushTargets` has always
  // understood this filter; nothing had asked for it.
  rushCrypt(201632, "Nathaniel Bordruff (G6)", { targets: "vampire", lockedOnly: true }),

  // Unlock riders. "Can unlock after performing a successful action" is
  // the largest single shape in the crypt.
  cryptPerm(201733, "Aaradhya, The Callous Tyrant (G6)", {
    // "…after performing a successful POLITICAL action (even if the
    // referendum failed)". The parenthetical is not a special case here:
    // a political action's own success is whether it was blocked, which
    // is independent of the referendum's outcome (p. 27).
    statics: { bleed: 1 },
    unlockAfterAction: {
      whose: "self",
      unlocks: "self",
      actionCardTypes: ["politicalAction"],
    },
  }),
  cryptPerm(201659, "Keegan (G6)", {
    // "Once each turn … a successful action REQUIRING A GANGREL" — a
    // property of the card played, read through `requiresClans`.
    unlockAfterAction: {
      whose: "self",
      unlocks: "self",
      oncePerTurn: true,
      requiresClan: ["Gangrel"],
    },
  }),
  cryptPerm(201576, "Aline Gädeke (G6)", {
    // "…after ANOTHER ANARCH YOU CONTROL performs a successful action."
    unlockAfterAction: {
      whose: "other",
      otherSect: "anarch",
      unlocks: "self",
      bloodCost: 1,
      oncePerTurn: true,
    },
  }),
  cryptPerm(201725, '"Mother" Anja Giovanni (G6)', {
    // The one that unlocks somebody ELSE: "…after another Hecata you
    // control performs a successful action requiring Hecata or Oblivion
    // [obl] to unlock THAT HECATA."
    unlockAfterAction: {
      whose: "other",
      otherClan: "Hecata",
      unlocks: "actor",
      bloodCost: 1,
      oncePerTurn: true,
      requiresClan: ["Hecata"],
      requiresDiscipline: ["obl"],
    },
  }),
  cryptPerm(201771, "Sakura, The Merciless (G6)", {
    // "During your turn … a successful action requiring the Path of Death
    // and the Soul." A Path is printed on the CRYPT card, so the
    // requirement is a property of the acting vampire
    // (docs/path-cards-design.md §0).
    unlockAfterAction: {
      whose: "self",
      unlocks: "self",
      bloodCost: 1,
      ownTurnOnly: true,
      requiresPath: "Death and the Soul",
    },
  }),
  cryptPerm(201570, "Sybren van Oosten (G6)", {
    // "After a referendum called by him passes" — the
    // `referendum.afterResolution` window, which opens only on a pass.
    unlockAfterOwnReferendum: true,
  }),
  cryptPerm(201596, "Kalinda (G6)", {
    // "During your turn, you can burn the Edge to unlock Kalinda."
    unlockForEdge: true,
  }),

  // Library searches. The gate's rules carry over unchanged: you need not
  // announce what you seek, finding nothing is always legal, and the
  // library is shuffled either way (p. 14, p. 48).
  cryptPerm(201671, "Dominica (G7)", {
    // "…a master ARCHETYPE card" — a printed sub-type, matched on the
    // card's own tag rather than on a list of names that could rot.
    searchToHand: { cardTypes: ["master"], tag: "archetype", stealth: 1 },
  }),
  cryptPerm(201685, "Sakhar (G7)", {
    searchToHand: { cardTypes: ["equipment"], stealth: 1 },
  }),

  // "Rescuing a vampire from torpor costs Doc Martina −1 blood" — the
  // static built for Saulot's Healing Touch, read at BOTH the enumeration
  // and the payment site (docs/minion-target-actions-design.md).
  flatCrypt(201670, "Doc Martina (G7)", { rescueDiscount: { amount: 1 } }),

  // --- WAVE 3: combat and blocking (docs/crypt-wave-3.md).

  // "If <this vampire> is blocked, they burn 1 blood before block
  // resolution" — Phantasmagoria's `blockedToll`, word for word.
  flatCrypt(201677, "Marialena (G6)", {
    blockedToll: { amount: 1, payWith: "blood" },
  }),

  // Granted strikes. Flávio prints Treasured Samadji's clause exactly;
  // Agnieszka is the same shape with a price and a different strike.
  cryptPerm(201547, "Flávio Gonçalves (G6)", {
    grantsStrikePerCombat: { kind: "dodge" },
  }),
  cryptPerm(201736, "Agnieszka, Tempter of Legions (G6)", {
    statics: { bleed: 1 },
    grantsStrikePerCombat: { kind: "combatEnds", bloodCost: 1 },
  }),

  // Strength conditioned on WHO you are fighting — read off the live
  // combat frame, so it needs no cleanup when the fight ends.
  condCrypt(201629, "Kevin Jackson (G7)", [
    { strength: 1, inCombatWith: { clan: "Brujah" } },
  ], {
    // "Brujah get +1 strength in combat with him" — the mirror half, a
    // bonus he hands to whoever is fighting him.
    opposingStrengthBonus: { amount: 1, clan: "Brujah" },
  }),
  condCrypt(201660, "Ragnar Nordstrom (G6)", [
    // "…an ally OR younger vampire": the English "and/or" of two groups,
    // so two entries rather than one intersection (the union reading,
    // docs/opposing-statics-design.md).
    { strength: 1, inCombatWith: { kind: "ally" } },
    { strength: 1, inCombatWith: { kind: "vampire", younger: true } },
  ], {
    // "Cards requiring Protean [pro] cost Ragnar −1 blood."
    playCostMod: {
      amount: -1,
      pays: "blood",
      requiresDiscipline: ["pro"],
      minions: "bearer",
    },
  }),
  cryptPerm(201684, "Roy (G7)", {
    statics: { conditional: [{ strength: 1, inCombatWith: { titled: true } }] },
    // "If Roy is unlocked during your discard phase, lock him" — the
    // price of the strength, and automatic: the card says "lock him",
    // not "you can" (the Rebel precedent).
    lockAtDiscardPhase: true,
  }),

  // "After a minion in combat with Egidia leaves the ready region, their
  // controller burns 1 pool" — the `onCombatLeave` hook, built for Dead
  // Pool.
  cryptPerm(201730, "Egidia Arrú (G6)", {
    statics: { strength: 1 },
    combatLeaveDrain: 1,
  }),

  // "Once each round of combat, can burn 1 blood to make the damage from
  // his hand strikes aggravated that round."
  cryptPerm(201745, "Crossbreaker (G6)", {
    aggravatedForBlood: { blood: 1 },
  }),

  // Prevention for somebody ELSE — the bystander prevention Martyr's
  // Resilience built, as an ability of a card in play.
  cryptPerm(201680, "Opikun (G7)", {
    preventForOther: { blood: 1, amount: 2, nonAggravated: true, kind: "vampire" },
  }),
  cryptPerm(201757, "Huldu, The Desecrator (G6)", {
    statics: { bleed: 1 },
    preventForOther: { blood: 1, amount: 1 },
  }),

  // "1 press (mandatory) each combat, only usable to continue combat" —
  // `continuePressPerCombat`, built for Righteous Blade.
  flatCrypt(201664, "Adrino Manauara (G6)", { continuePressPerCombat: 1 }),

  // "Inflicts +1 damage with ranged strikes (even at close range)."
  flatCrypt(201785, "Noluthando (G7)", { rangedDamageBonus: 1 }),

  flatCrypt(201770, 'Rexton "Savage" Abernathy (G6)', {
    // "Allies AND vampires with capacity 3 or less cannot block" — the
    // English "and" is a UNION of two groups, the reading recorded in
    // docs/opposing-statics-design.md.
    cannotBeBlockedBy: { kinds: ["ally"], maxCapacity: 3 },
  }),

  // ---- Wave 4: the discard-for-a-bonus family (docs/crypt-wave-4.md §1)
  // Seven cards, one clause. Cost and payoff are independent, so each
  // card is data: which card leaves the hand, what is bought, and in
  // which window the trade is offered.

  // "During the polling step of ANY referendum, <they> can discard a card
  // requiring <Discipline> to get +1 vote." Any referendum, not only
  // their own — the window is `referendum.polling`, which already cycles
  // every seat.
  cryptPerm(201529, "Alexa Draper (G6)", {
    discardFor: { requiresDiscipline: "dom", when: "polling", grant: "votes", amount: 1 },
  }),
  cryptPerm(201716, "Yewon Ong (G6)", {
    discardFor: { requiresDiscipline: "obl", when: "polling", grant: "votes", amount: 1 },
  }),

  // "During a bleed action, Larissa can discard a card requiring
  // Animalism to get +1 bleed." Not "(limited)": an ability of a card in
  // play, not an action MODIFIER card (the Club Illusion reading).
  cryptPerm(201553, "Larissa Moreira (G6)", {
    discardFor: { requiresDiscipline: "ani", when: "bleedAction", grant: "bleed", amount: 1 },
  }),

  // "During an action, Abraham can discard a card requiring Blood
  // Sorcery to get +1 intercept OR +1 stealth" — the two ends of a
  // block, each gated by p. 26's only-when-needed rule separately.
  cryptPerm(201623, "Abraham DuSable (G6)", {
    discardFor: {
      requiresDiscipline: "tha",
      when: "anyAction",
      grant: "interceptOrStealth",
      amount: 1,
    },
  }),

  // "Once each combat, Kasim can discard a POLITICAL ACTION card before
  // range is determined to get +2 strength THAT COMBAT. +1 bleed."
  // Combat-long, so `addCombatStrengthTo`, not the round-scoped sibling.
  cryptPerm(201598, "Kasim Bayar (G6)", {
    statics: { bleed: 1 },
    discardFor: {
      cardTypes: ["politicalAction"],
      when: "beforeRange",
      grant: "combatStrength",
      amount: 2,
      oncePerCombat: true,
    },
  }),

  // "Once each combat, Phaibun can discard a card AT RANDOM to strike:
  // dodge." The randomness is the whole cost — one option with no card
  // named, rolled at use rather than at enumeration.
  cryptPerm(201681, "Phaibun (G7)", {
    discardFor: {
      random: true,
      when: "chooseStrike",
      grant: "dodge",
      amount: 1,
      oncePerCombat: true,
    },
  }),

  // "Cards requiring Hecata AND/OR Oblivion cost Roger −1 blood. Once
  // each turn, if Roger is READY during a combat involving a minion you
  // control, he can discard a card requiring Oblivion to give that minion
  // 1 maneuver." Two clauses: the cost union (§2) and the family above,
  // with the recipient enumerated because Roger need not be in the fight.
  cryptPerm(201732, "Roger de Camden (G6)", {
    statics: {
      playCostMod: {
        amount: -1,
        pays: "blood",
        requiresClan: ["Hecata"],
        requiresDiscipline: ["obl"],
        clanOrDiscipline: true,
        minions: "bearer",
      },
    },
    discardFor: {
      requiresDiscipline: "obl",
      when: "ownMinionCombat",
      grant: "maneuverToCombatant",
      amount: 1,
      oncePerTurn: true,
    },
  }),

  // ---- Wave 4: play-cost modifiers that were already data (§2)

  // "Animals (allies and retainers) cost Kuyén −1 blood or pool."
  // "Animal" is a printed sub-type, already in the tag vocabulary.
  flatCrypt(201574, "Kuyén (G6)", {
    playCostMod: { amount: -1, pays: "bloodOrPool", tags: ["animal"], minions: "bearer" },
  }),

  // "Allies and retainers requiring a Tzimisce cost Máddji −1 blood or
  // pool" — the clan half off the `requiresClans` central query.
  flatCrypt(201784, "Máddji, Mistress of Szlachtas (G6)", {
    playCostMod: {
      amount: -1,
      pays: "bloodOrPool",
      cardTypes: ["ally", "retainer"],
      requiresClan: ["Tzimisce"],
      minions: "bearer",
    },
  }),

  // "Hesha gets +1 bleed for each UNIQUE equipment attached to him" — a
  // count over his own attachments, uniqueness carried as a tag (§3).
  flatCrypt(201591, "Hesha Ruhadze (G6)", {
    bleedPerAttached: { tags: ["equipment", "unique"], amount: 1 },
  }),

  // "After Gostoso successfully bleeds YOUR PREY (for 1 or more), he can
  // gain 1 blood." Costless, purely beneficial and unpunished by anything
  // on the card, so it is taken automatically (the Cursed Abattoir
  // reading); `BloodGained` clamps at capacity, so it can never hurt.
  cryptPerm(201754, "Gostoso (G6)", {
    bleedSuccessBlood: { amount: 1, preyOnly: true },
  }),

  // "During a bleed action, Liliana can REMOVE SEVEN CARDS IN YOUR ASH
  // HEAP FROM THE GAME to get an additional +1 bleed. +1 bleed." The
  // discard-for-a-bonus clause with a different currency, which is what
  // splitting cost from payoff was for (§1).
  cryptPerm(201722, "Marchesa Liliana (G6)", {
    statics: { bleed: 1 },
    discardFor: { fromAshHeap: 7, when: "bleedAction", grant: "bleed", amount: 1 },
  }),

  // "If Sreelekha is ready at the start of your discard phase, you get +1
  // discard phase action. +1 bleed."
  cryptPerm(201687, "Sreelekha (G7)", {
    statics: { bleed: 1 },
    discardPhaseActions: 1,
  }),

  // "During an action, Abderrahim can burn 1 blood to give an ally or
  // younger vampire you control +1 stealth. +1 strength."
  cryptPerm(201734, "Abderrahim, Death's Hand (G6)", {
    statics: { strength: 1 },
    stealthGrant: { blood: 1, amount: 1, who: { allies: true, younger: true } },
  }),

  // "Once each turn, after resolution of an action performed by
  // Věnceslava during which your prey burned 1 or more pool, you can gain
  // 1 pool."
  cryptPerm(201776, "Věnceslava, The Implacable (G6)", {
    actionPoolGain: { amount: 1, preyBurnedPool: true, oncePerTurn: true },
  }),

  // ---- Wave 5: granted actions with a cost (docs/crypt-wave-5.md §1)
  // Six cards, one clause. Every effect was an op that already existed;
  // what the clause supplies is the shared shape — one option per legal
  // answer, fixed at announcement, paid at resolution.

  // "Seraphina can add 2 blood or life to a minion you control as a +1
  // stealth action, NOT TO EXCEED STARTING LIFE." Undirected: the target
  // is her own controller's minion, so nobody else is being acted upon.
  cryptPerm(201686, "Seraphina (G7)", {
    grantedAction: { do: "addBlood", stealth: 1, amount: 2, capped: true },
  }),

  // "Saankaláxt can steal an equipment as a Ⓓ action that costs 1 blood."
  cryptPerm(201786, "Saankaláxt (G6)", {
    grantedAction: { do: "stealEquipment", bloodCost: 1, directed: true },
  }),

  // "Lenelle can exchange a card from your hand for a LIBRARY card in
  // your ash heap as a +1 stealth action that costs 1 blood."
  cryptPerm(201721, "Lenelle, Mambo of Birmingham (G6)", {
    grantedAction: { do: "ashExchange", stealth: 1, bloodCost: 1 },
  }),

  // "Hel-Blá can move an ally requiring Hecata OR Oblivion from your ash
  // heap to your ready region, LOCKED, with life equal to its starting
  // life, as a +1 stealth action that costs 1 blood."
  cryptPerm(201731, "Hel-Blá (G6)", {
    grantedAction: {
      do: "reviveAlly",
      stealth: 1,
      bloodCost: 1,
      requiresClan: ["Hecata"],
      requiresDiscipline: ["obl"],
    },
  }),

  // "Eulogio can look at and reorder the top 5 cards of your library, AND
  // UNLOCK, as a +1 stealth action that costs 1 blood." The unlock is a
  // real effect: he locked at announcement (p. 25).
  cryptPerm(201750, "Eulogio Sánchez de los Reyes (G6)", {
    grantedAction: { do: "reorderTop", stealth: 1, bloodCost: 1, amount: 5, unlockActor: true },
  }),

  // "Aniel can burn 1 corruption counter OR a card requiring a Discipline
  // from ANOTHER ready minion as a +1 stealth Ⓓ action that costs 1
  // blood."
  cryptPerm(201666, "Aniel (G7)", {
    grantedAction: { do: "stripMinion", stealth: 1, bloodCost: 1, directed: true },
  }),

  // ---- Wave 5: filters on the minion opposite you (§3–§4)

  // "In combat, strike cards cost the opposing minion +1 blood or life.
  // +1 stealth." `bloodOrLife` is load-bearing: p. 22 gives allies life,
  // so a cost printed in blood alone would exempt them entirely.
  flatCrypt(201782, "Djeneba (G7)", {
    stealth: 1,
    playCostMod: {
      amount: 1,
      pays: "bloodOrLife",
      cardTypes: ["strike"],
      opposingBearer: {},
    },
  }),

  // "Strike cards cost opposing YOUNGER vampires +1 blood." Blood, not
  // blood-or-life — and "younger vampires" excludes allies twice over.
  flatCrypt(201738, "Algirdas, The Solar Prophet (G6)", {
    playCostMod: {
      amount: 1,
      pays: "blood",
      cardTypes: ["strike"],
      opposingBearer: { youngerOnly: true },
    },
  }),

  // "Minions with any of your corruption counters in combat with Faruq
  // cannot strike: combat ends. +1 strength."
  flatCrypt(201588, "Faruq Abd al-Qadir (G6)", {
    strength: 1,
    opposingCannotCombatEnds: { yourCorruption: true },
  }),

  // "Minions with 1 or more of your corruption counters must burn 1 blood
  // or life to attempt to block Sergio."
  flatCrypt(201662, "Sergio Bueno (G6)", {
    blockToll: { amount: 1, payWith: "bloodOrLife", yourCorruption: true },
  }),

  // ---- Wave 5: phase hooks that ask a question (§5)

  // "If Mora is ready during your discard phase, you can move a LIBRARY
  // card from your ash heap to the BOTTOM of your library. +1 bleed."
  cryptPerm(201724, "Mora, the Death Seer (G6)", {
    statics: { bleed: 1 },
    discardPhaseChoice: { do: "ashToLibraryBottom" },
  }),

  // "During your discard phase, you can move an ANIMAL retainer from a
  // vampire you control to another vampire you control."
  cryptPerm(201675, "Luciano Carvalho (G7)", {
    discardPhaseChoice: { do: "moveAnimalRetainer", tag: "animal" },
  }),

  // "If Aemilius is ready during your unlock phase, YOUR PREY chooses a
  // ready minion they control; the chosen minion takes 1 unpreventable
  // damage." The choice belongs to the prey, and it is mandatory.
  cryptPerm(201712, "Gnaeus Aemilius Augustinus (G6)", {
    unlockPhaseDamage: { amount: 1 },
  }),

  // ---- Wave 6: the referendum tail (docs/crypt-wave-6.md)

  // "Jason gets +2 votes when casting votes AGAINST BLOOD HUNT
  // referendums. +1 bleed." The only vote static that depends on which
  // way the vote is being cast.
  flatCrypt(201628, 'Jason "Son" Newberry (G6)', {
    bleed: 1,
    voteBonus: { amount: 2, direction: "against", variant: "bloodHunt" },
  }),

  // "Vampires must burn 1 blood to cast votes and ballots against
  // referendums called by Alexander." Carried by the CALLING minion and
  // paid by each voter — the block-tax shape one frame over.
  flatCrypt(201530, "Alexander Silverson (G6)", {
    voteTollAgainst: { blood: 1 },
  }),

  // "If the referendum of a political action called by Cedrick is
  // CANCELED OR FAILS, he goes to torpor after resolution."
  cryptPerm(201626, "Cedrick Calhoun (G6)", {
    torporOnReferendumLoss: true,
  }),

  // "While Ashur-uballit is ready, ZOMBIES (allies and retainers) you
  // recruit or employ get +1 starting life. +1 bleed." Read at the entry
  // path, and it raises `capacity` too — for an ally that field IS the
  // printed starting life (p. 11).
  flatCrypt(201741, "Ashur-uballit, Son of the Abyss (G6)", {
    bleed: 1,
    recruitLifeBonus: { amount: 1, tag: "zombie" },
  }),

  // "After Fotini successfully bleeds (for 1 or more), you get +1 hand
  // size UNTIL YOUR NEXT DISCARD PHASE." Note: any bleed, not only one
  // against the prey — the card names no target.
  cryptPerm(201751, "Fotini Katsikaris (G6)", {
    bleedSuccessHandSize: { amount: 1 },
  }),

  // ---- Wave 7: the last seven (docs/crypt-wave-7.md)

  // "As a minion announces an action DIRECTED AT EVAN, flip a coin; if it
  // is tails, the action fails." Automatic — "flip", not "you can flip".
  cryptPerm(201627, "Evan Klein (G6)", {
    coinFlipOnDirected: { failOn: "tails" },
  }),

  // "If you control a LOCKED MINION, Elen must bleed with +1 bleed as a Ⓓ
  // action unless she must hunt." A STATIC, not a `permanent` clause: it
  // is read straight off the entry by `minionPhaseOptions` and
  // `currentBleed`, neither of which consults a card's spec.
  flatCrypt(201585, "Elen Kamjian (G6)", {
    mustBleed: { bonus: 1, whileControlsLocked: true },
  }),

  // "If Nonu Dis is ready during your master phase, you can add 1 blood
  // to a ready Follower of Set you control AFTER PLAYING A MASTER CARD.
  // +1 bleed." "Follower of Set" is the MINISTRY — the sixth card in the
  // pool to print a legacy clan name.
  cryptPerm(201608, "Nonu Dis (G6)", {
    statics: { bleed: 1 },
    afterMasterPlayed: { blood: 1, clan: "Ministry" },
  }),

  // "During an action Gathii performs, you can reveal the top card of
  // your library. If it is a master card, he burns 1 blood; otherwise, he
  // gets +1 stealth." A gamble: the option deliberately does not say what
  // the card is.
  cryptPerm(201672, "Gathii (G7)", {
    revealTopCard: { ifTypes: ["master"], thenBurnBlood: 1, elseStealth: 1 },
  }),

  // "Once each turn, if Ilonka is ready AFTER A SUCCESSFUL BLEED AGAINST
  // YOU, she can look at the acting minion's controller's hand, then she
  // can discard 1 card at random from it."
  cryptPerm(201673, "Ilonka (G7)", {
    peekAndRandomDiscard: true,
  }),

  // "While Parijat is ready, minions must BURN THE TOP CARD OF THEIR
  // LIBRARY to attempt to block wraith or zombie allies."
  flatCrypt(201726, "Parijat, the Dark Oracle (G6)", {
    globalBlockToll: { payWith: "libraryCard", actorTags: ["wraith", "zombie"] },
  }),

  // "Once each turn, if he is ready, Tommaso can burn 1 blood before
  // range is determined in a combat involving a wraith or zombie ally you
  // control to end that combat." He need not be in the combat himself.
  cryptPerm(201728, "Tommaso Sforza (G6)", {
    combatEndGrant: {
      ownMinionTags: ["wraith", "zombie"],
      bloodCost: 1,
      oncePerTurn: true,
      requiresBearerReady: true,
    },
  }),
];

/** A crypt card whose whole ability is unconditional statics. */
function flatCrypt(krcgId: number, name: string, statics: PermanentStatics): CardSpec {
  return {
    krcgId,
    name,
    cardType: "crypt",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "bearer", statics, tags: [] },
    usable: [],
    modes: [],
  };
}

/** A crypt card whose ability is a Ⓓ rush, plus any flat statics. */
function rushCrypt(
  krcgId: number,
  name: string,
  rush: NonNullable<CardSpec["rush"]>,
  statics: PermanentStatics = {},
): CardSpec {
  return {
    krcgId,
    name,
    cardType: "crypt",
    bloodCost: 0,
    poolCost: 0,
    rush,
    permanent: { where: "bearer", statics, tags: [] },
    usable: [],
    modes: [],
  };
}

/** A crypt card carrying one of the richer `permanent` clauses — an
 *  unlock rider, a search, an Edge cost. `statics` rides along for the
 *  cards that print a flat trait as well ("+1 bleed"). */
function cryptPerm(
  krcgId: number,
  name: string,
  perm: Partial<NonNullable<CardSpec["permanent"]>>,
): CardSpec {
  return {
    krcgId,
    name,
    cardType: "crypt",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "bearer", statics: {}, tags: [], ...perm },
    usable: [],
    modes: [],
  };
}

/** A crypt card with conditional statics, and optionally flat ones too
 *  ("Kalyani gets −1 stealth when hunting. +1 strength."). */
function condCrypt(
  krcgId: number,
  name: string,
  conditional: ConditionalStatic[],
  flat: PermanentStatics = {},
): CardSpec {
  return {
    krcgId,
    name,
    cardType: "crypt",
    bloodCost: 0,
    poolCost: 0,
    permanent: { where: "bearer", statics: { ...flat, conditional }, tags: [] },
    usable: [],
    modes: [],
  };
}

/**
 * Sudden Reversal (101896) — the bespoke tail (docs/card-primitives.md
 * §4): an out-of-turn master that cancels another Methuselah's master
 * card as it is played, refunding its cost. Hand-rolled because its
 * window (inside another card's as-played period) fits no spec shape.
 */
// ---------------------------------------------------------------------------
// Masters that reach across the table (docs/cross-table-masters-design.md)
// ---------------------------------------------------------------------------

/**
 * Flaming Candle (100743) — "Only one Flaming Candle can be played or
 * equipped in a game."
 *
 * The compiled equipment card, with the equip action withdrawn once any
 * copy has been played. Game-wide uniqueness off the event log: no new
 * state, and correctly stricter than "in play" for a card whose whole use
 * burns it (the Giant's Blood / Open War precedent).
 */
const flamingCandleBase = compileSpec(specByName("Flaming Candle"));
const flamingCandle: CardHandler = {
  ...flamingCandleBase,
  options(card, ctx) {
    if (
      ctx.state.eventLog.some(
        (ev) => ev.type === "CardPlayed" && ev.name === "Flaming Candle",
      )
    ) {
      return [];
    }
    return flamingCandleBase.options?.(card, ctx) ?? [];
  },
};

/**
 * Giant's Blood (100824) — "Only one Giant's Blood can be played in a
 * game. Choose a vampire. The chosen vampire gains enough blood to reach
 * full capacity."
 *
 * Game-wide uniqueness needs no new state: the event log is the record of
 * everything ever played (the Week of Nightmares / Open War precedent),
 * and it is correctly STRICTER than "in play" — a second copy stays
 * unplayable after the first is burnt.
 *
 * "A vampire" is any Methuselah's, and one already at capacity is not
 * offered: the option would do nothing.
 */
const giantsBlood: CardHandler = {
  ...compileSpec(specByName("Giant's Blood")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (
      ctx.state.eventLog.some(
        (ev) => ev.type === "CardPlayed" && ev.name === "Giant's Blood",
      )
    ) {
      return [];
    }
    const out: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire") continue;
        if (m.blood >= capacityOf(m)) continue;
        out.push({
          id: playOptionId(this.name, null, m.id, card.id),
          kind: "playCard",
          label: `Giant's Blood — fill ${m.name} to capacity`,
          card: card.id,
          name: this.name,
          minion: null,
          mode: null,
          params: { target: m.id },
        });
      }
    }
    return out;
  },
  resolve(play, ops) {
    const id = play.params["target"];
    if (!id) throw new Error("Giant's Blood: no target");
    const m = findMinion(ops.state, id);
    if (!m) return; // burnt during the as-played window
    const gain = capacityOf(m) - m.blood;
    if (gain > 0) ops.emit({ type: "BloodGained", minion: m.id, amount: gain });
  },
};

/**
 * Golconda: Inner Peace (100842) — "Remove a vampire with capacity 8 or
 * more from the game. Their controller gains pool equal to the vampire's
 * capacity. Their controller can burn 2 pool to cancel this card as it is
 * played."
 *
 * The pay-to-cancel gate (design §2): `payToCancelFor` is answered at push
 * time and stamped on the frame, because WHO may pay depends on which
 * vampire this play targets. True Love's Face superior wants the same
 * mechanic with a different payer.
 */
const golcondaInnerPeace: CardHandler = {
  ...compileSpec(specByName("Golconda: Inner Peace")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    const out: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        // "…with capacity 8 or more" — `capacityOf`, so a granted point
        // counts, consistent with every capacity read since the
        // derived-traits wave.
        if (m.kind !== "vampire" || capacityOf(m) < 8) continue;
        out.push({
          id: playOptionId(this.name, null, m.id, card.id),
          kind: "playCard",
          label: `Golconda: Inner Peace — remove ${m.name} from the game`,
          card: card.id,
          name: this.name,
          minion: null,
          mode: null,
          params: { target: m.id },
        });
      }
    }
    return out;
  },
  payToCancelFor(state, _seat, params) {
    const id = params["target"];
    const m = id ? findMinion(state, id) : null;
    return m ? { seat: m.controller, pool: 2 } : null;
  },
  resolve(play, ops) {
    const id = play.params["target"];
    if (!id) throw new Error("Golconda: no target");
    const m = findMinion(ops.state, id);
    if (!m) return;
    const gain = capacityOf(m);
    const controller = m.controller;
    // The controller is read BEFORE the removal — the Rewilding ordering
    // trap: once the minion is gone there is nobody to credit.
    ops.removeMinionFromGame(m.id);
    ops.emit({ type: "PoolGained", seat: controller, amount: gain });
  },
};

/**
 * Archon Investigation (100085) — "Out-of-turn. Only usable if a minion is
 * bleeding you and the bleed amount is 4 or more, after blocks are
 * declined. Burn the acting minion. (The action is not successful.)"
 *
 * Every piece already existed: `isOutOfTurnMaster` and the
 * `outOfTurnMasterUsed` debt (Sudden Reversal), `currentBleed` for the
 * amount, and `failAction()` — built for Expulsion, which is exactly
 * "(the action is not successful)".
 *
 * The amount is read WHEN THE CARD IS PLAYED, not at announcement:
 * `currentBleed` is a fold over the event log, so it already includes
 * every modifier played since, which is what makes "after blocks are
 * declined" the right window for a card that cares about the final
 * number.
 */
const archonInvestigation: CardHandler = {
  ...compileSpec(specByName("Archon Investigation")),
  isOutOfTurnMaster: true,
  options(card, ctx) {
    if (ctx.window !== "action.effects") return [];
    const af = ctx.action;
    if (!af || af.actionKind !== "bleed") return [];
    // "…bleeding YOU".
    if (af.target !== ctx.seat) return [];
    // "…after blocks are declined": state C, no attempt underway.
    if (af.step !== "C") return [];
    if (currentBleed(ctx.state, af) < 4) return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seat.outOfTurnMasterUsed) return [];
    if (seat.pool <= 3) return []; // never oust yourself
    // Out-of-turn: only during another Methuselah's turn (p. 8).
    const turn = ctx.state.frames[0];
    if (turn && turn.kind === "turn" && turn.seat === ctx.seat) return [];
    const actor = findMinion(ctx.state, af.acting);
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: `Archon Investigation — burn ${actor?.name ?? af.acting}`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(_play, ops) {
    const af = ops.action();
    if (!af) return;
    // The actor can already be gone; the action still fails.
    if (findMinion(ops.state, af.acting)) ops.burnMinion(af.acting);
    ops.failAction();
  },
};

/**
 * Vox Domini (102132) — "Master: out-of-turn. Only usable during the
 * referendum of a political action. Not usable on a referendum that is
 * automatically passing. The referendum fails. Each Methuselah may play only
 * one Vox Domini each game."
 *
 * The Archon Investigation shape in the polling window. "The referendum
 * fails" is at ONCE (owner ruling 2026-10-24): polling ends, the votes
 * already cast stay in the record, and the tally comes out failed — so a
 * title-granting card still burns, and Political Backlash and Aura of
 * Invincibility see a failure. "Only one each game" is per METHUSELAH: a
 * query over the log for this seat's own `CardPlayed`, the
 * `oncePerGameByName` pattern with a seat filter, so there is nothing to
 * latch or serialize. Out-of-turn, so never on your own turn (p. 9).
 * docs/referendum-outcomes-design.md §4.8
 */
const voxDomini: CardHandler = {
  ...compileSpec(specByName("Vox Domini")),
  isOutOfTurnMaster: true,
  options(card, ctx) {
    if (ctx.window !== "referendum.polling") return [];
    const ref = ctx.referendum;
    // "…the referendum of a POLITICAL ACTION": never a blood hunt.
    if (!ref || ref.variant === "bloodHunt" || !referendumOpenToPlay(ref)) return [];
    if (!outOfTurnOpen(ctx)) return [];
    if (getSeat(ctx.state, ctx.seat).pool <= 1) return []; // never oust yourself
    const name = this.name;
    if (ctx.state.eventLog.some((ev) => ev.type === "CardPlayed" && ev.name === name && ev.seat === ctx.seat)) {
      return [];
    }
    return [
      {
        id: playOptionId(name, null, card.id),
        kind: "playCard",
        label: "Vox Domini — the referendum fails",
        card: card.id,
        name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(_play, ops) {
    ops.endPollingAndFail();
  },
};

const auraOfInvincibilityBase = compileSpec(specByName("Aura of Invincibility"));

/**
 * Aura of Invincibility (100112) — the play and the attach compile from the
 * spec; this is the card's life once it is on its vampire.
 *
 * - +1 vote per counter on referendums its bearer calls: the `perCounter`
 *   static, read where `vampireVotes` adds caller-only votes.
 * - "Add a counter when a referendum called by this vampire passes":
 *   `onReferendumPassed`, which runs BEFORE the rider that attaches the card,
 *   so the pass that puts it there adds nothing (owner ruling 2026-10-24).
 * - "If a referendum called by this vampire fails, burn this card and send
 *   this vampire to torpor": `onReferendumLost` with `how === "failed"` — a
 *   cancellation is not a failure, and a forced one (Vox Domini, Yoruba
 *   Shrine) is.
 * - "A vampire can have only one" — so one that has it cannot play another,
 *   not even to cycle it [LSJ 20040730-2].
 * docs/referendum-outcomes-design.md §4.7
 */
const auraOfInvincibility: CardHandler = {
  ...auraOfInvincibilityBase,
  options(card, ctx) {
    const caller = beforeVotesCaller(ctx);
    if (!caller || caller.attached.some((p) => p.card.name === this.name)) return [];
    return auraOfInvincibilityBase.options?.(card, ctx) ?? [];
  },
  onReferendumPassed(entry, owner, info, ops) {
    if (owner.minion === null || info.callingMinion !== owner.minion) return;
    ops.addCounters(entry.card.id, 1);
  },
  onReferendumLost(entry, owner, info, ops) {
    if (owner.minion === null || info.how !== "failed" || info.callingMinion !== owner.minion) return;
    const bearer = owner.minion;
    ops.burnPermanent(entry.card.id);
    if (findMinion(ops.state, bearer)) ops.sendToTorpor(bearer);
  },
};

/**
 * Anarch Troublemaker (100058) — "Unique. Put this card in play. During
 * your unlock phase, you can give your prey control of the Anarch
 * Troublemaker and either lock up to two vampires they control or burn an
 * equipment on one of their minions."
 *
 * The handover is the PRICE of the parting shot, not a separate choice —
 * "give … and either …" — so one option per legal payoff, with the choice
 * in the option id. `changePermanentControl` was built for the
 * control-change gate and does the rest.
 */
const anarchTroublemaker: CardHandler = {
  ...compileSpec(specByName("Anarch Troublemaker")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: this.name,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: [play.card.name],
    });
  },
  abilityOptions(entry, owner, ctx) {
    const controller = entry.controller ?? owner.seat;
    // "During YOUR unlock phase" — `turnSeat`, not just `seat`: the
    // unlock window is offered to every Methuselah (the 2026-08-02 bug).
    if (ctx.window !== "turn.unlock") return [];
    if (ctx.seat !== controller || ctx.turnSeat !== controller) return [];
    if (entry.usedThisPhase) return [];
    const prey = getSeat(ctx.state, preyOf(ctx.state, controller));
    const out: LegalOption[] = [];
    // "…lock up to two vampires they control": one option per unordered
    // choice of 1 or 2, the `combinations` shape.
    const lockable = prey.minions.filter((m) => m.kind === "vampire" && !m.locked && isReady(m));
    for (const m of lockable) {
      out.push({
        id: `ability:${this.name}:${entry.card.id}:lock:${m.id}`,
        kind: "useAbility",
        label: `${this.name}: give it to ${prey.id} and lock ${m.name}`,
        source: entry.card.id,
        params: { act: "lock", targets: m.id },
      });
    }
    for (let i = 0; i < lockable.length; i++) {
      for (let j = i + 1; j < lockable.length; j++) {
        const a = lockable[i]!;
        const b = lockable[j]!;
        out.push({
          id: `ability:${this.name}:${entry.card.id}:lock:${a.id}:${b.id}`,
          kind: "useAbility",
          label: `${this.name}: give it to ${prey.id} and lock ${a.name} + ${b.name}`,
          source: entry.card.id,
          params: { act: "lock", targets: `${a.id},${b.id}` },
        });
      }
    }
    // "…or burn an equipment on one of their minions."
    for (const m of prey.minions) {
      for (const p of m.attached) {
        if (!p.tags.includes("equipment")) continue;
        out.push({
          id: `ability:${this.name}:${entry.card.id}:burn:${p.card.id}`,
          kind: "useAbility",
          label: `${this.name}: give it to ${prey.id} and burn ${p.card.name}`,
          source: entry.card.id,
          params: { act: "burn", equipment: p.card.id },
        });
      }
    }
    return out;
  },
  useAbility(entry, owner, choice, ops) {
    const controller = entry.controller ?? owner.seat;
    if (choice.params["act"] === "lock") {
      for (const id of (choice.params["targets"] ?? "").split(",")) {
        if (id && findMinion(ops.state, id)) {
          ops.emit({ type: "MinionLocked", minion: id });
        }
      }
    } else {
      const eq = choice.params["equipment"];
      if (eq) {
        const found = ops.state.seats
          .flatMap((s) => s.minions)
          .flatMap((m) => m.attached)
          .find((p) => p.card.id === eq);
        if (found) ops.burnPermanent(eq);
      }
    }
    entry.usedThisPhase = true;
    // The handover is the price, paid whichever payoff was taken.
    ops.changePermanentControl(entry.card.id, preyOf(ops.state, controller));
  },
};

/**
 * The Coven (100435) — "Unique. Trifle. Put this card in play. You can
 * lock this card to add 2 blood to a ready vampire you control. During
 * your discard phase, your predator takes control of The Coven."
 *
 * The handover is NOT optional — "your predator takes control", with no
 * "you can" — so it fires from `onDiscardPhase` with nothing asked. That
 * is the Rebel precedent ("gains", not "can gain").
 */
const theCoven: CardHandler = {
  ...compileSpec(specByName("The Coven")),
  isTrifle: true,
  // The spec is a stub whose modes carry no effects, so the compiled
  // summary is correctly empty and the overlay states the real one.
  playEffects: () => [{ tag: "board" }, { tag: "bloodGain", amount: 2 }],
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: this.name,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: [play.card.name],
    });
  },
  abilityOptions(entry, owner, ctx) {
    const controller = entry.controller ?? owner.seat;
    if (ctx.seat !== controller || entry.locked) return [];
    if (!ctx.window.startsWith("turn.")) return [];
    const out: LegalOption[] = [];
    for (const m of getSeat(ctx.state, controller).minions) {
      if (m.kind !== "vampire" || !isReady(m)) continue;
      // p. 11: a vampire cannot be given more blood than its capacity, so
      // one already full is not offered.
      if (m.blood >= capacityOf(m)) continue;
      out.push({
        id: `ability:${this.name}:${entry.card.id}:blood:${m.id}`,
        kind: "useAbility",
        label: `${this.name}: lock it to add 2 blood to ${m.name}`,
        source: entry.card.id,
        params: { target: m.id },
      });
    }
    return out;
  },
  useAbility(entry, _owner, choice, ops) {
    const id = choice.params["target"];
    if (!id) throw new Error("The Coven: no target");
    const m = findMinion(ops.state, id);
    ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
    if (!m) return;
    // The BloodGained applier clamps at capacity (p. 11).
    ops.emit({ type: "BloodGained", minion: m.id, amount: 2 });
  },
  onDiscardPhase(entry, owner, turnSeat, ops) {
    const controller = entry.controller ?? owner.seat;
    // "During YOUR discard phase" — every card in play sees every discard
    // phase, so this must be the controller's own.
    if (turnSeat !== controller) return;
    ops.changePermanentControl(entry.card.id, predatorOf(ops.state, controller));
  },
};

/**
 * The two answers to a blood hunt that has already passed
 * (docs/blood-hunt-answers-design.md).
 *
 * Both are bespoke for the same reason Sudden Reversal is: their window is the
 * after-resolution impulse of a REFERENDUM, which no spec shape covers — the
 * one `afterReferendumPassed` rule that reaches that window is written for the
 * caller's own payout (Voter Captivation) and asks for a `callingMinion`, and a
 * blood hunt has neither a caller who wants it nor a calling card at all.
 *
 *   Absolution of the Diabolist  "Master: out-of-turn. Requires a ready
 *                                justicar or Inner Circle member. This card is
 *                                playable during your minion phase. Only usable
 *                                when a vampire is about to be burned by a blood
 *                                hunt. Cancel that blood hunt."
 *   Lay Low                      "Requires an anarch. Only usable when a blood
 *                                hunt referendum passes and would burn this
 *                                anarch. Move this anarch to the uncontrolled
 *                                region (breaking any temporary control
 *                                effects). Any cards and counters on this
 *                                vampire remain with him or her (but are out of
 *                                play as long as the vampire remains
 *                                uncontrolled)."
 *
 * "About to be burned" is one moment, and the engine already had it: the
 * after-resolution step of a passed referendum runs BEFORE the effect is
 * applied (§2).
 */
function bloodHuntVictim(ctx: PlayContext): MinionState | null {
  const rf = ctx.referendum;
  if (!rf || rf.variant !== "bloodHunt" || rf.passed !== true) return null;
  if (rf.step !== "afterResolution" || rf.bloodHuntCanceled === true) return null;
  // TOTAL read: an effect earlier in this same impulse can have removed them,
  // and then there is nothing to save.
  return rf.bloodHuntTarget ? findMinion(ctx.state, rf.bloodHuntTarget) : null;
}

const absolutionOfTheDiabolist: CardHandler = {
  name: "Absolution of the Diabolist",
  bloodCost: 0,
  poolCost: 1,
  isMasterCard: true,
  isOutOfTurnMaster: true,
  playEffects: () => [{ tag: "deny" }],
  options(card, ctx) {
    if (ctx.window !== "referendum.afterResolution") return [];
    const victim = bloodHuntVictim(ctx);
    if (!victim) return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seat.pool < 1) return [];
    // The out-of-turn master budget (p. 8), the same gate Sudden Reversal
    // uses — but NOT Sudden Reversal's "another Methuselah's turn only":
    // "this card is playable during your minion phase" is the card buying
    // itself out of exactly that restriction.
    if (!outOfTurnOpen(ctx, { ownTurn: true })) return [];
    // "Requires a ready justicar or Inner Circle member" — one you control,
    // and READY: the requirement is about who can grant absolution, not about
    // who is being burned, so it is never the victim.
    const ok = seat.minions.some(
      (m) =>
        m.kind === "vampire" &&
        isReady(m) &&
        (m.title === "justicar" || m.title === "innerCircle"),
    );
    if (!ok) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: `Absolution of the Diabolist — cancel the blood hunt on ${victim.name}`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(_play, ops) {
    ops.cancelBloodHunt();
  },
};

const layLow: CardHandler = {
  name: "Lay Low",
  bloodCost: 1,
  // Printed "Action Modifier / Combat" though it acts in a REFERENDUM window,
  // and the printed types still matter: a card that answers no type is
  // invisible to every play-cost modifier and every card that filters by type
  // (the Hide the Mind note, and `central-queries.test.ts` enforces it).
  costTypes: () => ["actionModifier", "combat"],
  playEffects: () => [{ tag: "board" }],
  options(card, ctx) {
    if (ctx.window !== "referendum.afterResolution") return [];
    const victim = bloodHuntVictim(ctx);
    // "…would burn THIS anarch": the card is played BY the victim, so the
    // option belongs to its controller and to nobody else.
    if (!victim || victim.controller !== ctx.seat) return [];
    if (victim.kind !== "vampire" || victim.sect !== "anarch") return [];
    if (victim.blood < 1) return []; // the card costs the anarch 1 blood
    return [
      {
        id: playOptionId(this.name, victim.id, card.id),
        kind: "playCard",
        label: `Lay Low — ${victim.name} goes uncontrolled instead of burning`,
        card: card.id,
        name: this.name,
        minion: victim.id,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    const m = play.minion ? findMinion(ops.state, play.minion) : null;
    if (!m) return;
    // Banishment's event, and everything the card's parentheses promise is
    // already what it does: blood becomes counters, attached cards travel with
    // the vampire and are out of play, and the vampire lands in its OWNER's
    // uncontrolled region — which IS "breaking any temporary control effects".
    ops.emit({ type: "MovedToUncontrolled", seat: m.controller, minion: m.id });
  },
};

// ---------------------------------------------------------------------------
// Out-of-turn cancels (docs/out-of-turn-cancels-design.md)
// ---------------------------------------------------------------------------

/**
 * The out-of-turn master budget (p. 9): one between master phases, and
 * never on your own turn unless the card buys itself out of that ("you may
 * play this card during your minion phase", Emergency Preparations;
 * Absolution of the Diabolist). One gate, so the cards cannot disagree.
 */
function outOfTurnOpen(ctx: PlayContext, opts: { ownTurn?: boolean } = {}): boolean {
  if (getSeat(ctx.state, ctx.seat).outOfTurnMasterUsed) return false;
  if (opts.ownTurn) return true;
  const turn = ctx.state.frames[0];
  return !(turn && turn.kind === "turn" && turn.seat === ctx.seat);
}

interface OutOfTurnCancel {
  name: string;
  poolCost: number;
  trifle?: boolean;
  /** "You may play this card during your turn" (Contingency Planning) —
   *  still an out-of-turn master, so it still spends the p. 9 budget. */
  ownTurn?: boolean;
  delayedReplace?: CardHandler["delayedReplace"];
  /** Which play this card may cancel — a cancelled play is already out. */
  cancels(pending: CardPlayFrame, ctx: PlayContext): boolean;
  /** "BURN 1 POOL to cancel …" — part of the effect, not the card's cost. */
  burnPool?: number;
  /** "…and its cost is not paid". */
  refund: boolean;
  /** What the card does once the cancel has landed, given the play it hit. */
  after?(play: CardPlayFrame, canceled: CardPlayFrame, ops: EngineOps): void;
}

/**
 * The out-of-turn masters that cancel a card as it is played — Sudden
 * Reversal and the five of wave 99. Hand-rolled because the window, inside
 * another card's as-played period, fits no spec shape; built by one factory
 * so the p. 9 budget, the never-oust-yourself price and the `canceled` check
 * are spelled once for all of them.
 */
function outOfTurnCancel(d: OutOfTurnCancel): CardHandler {
  return {
    name: d.name,
    bloodCost: 0,
    poolCost: d.poolCost,
    isMasterCard: true,
    isOutOfTurnMaster: true,
    ...(d.trifle ? { isTrifle: true } : {}),
    ...(d.delayedReplace ? { delayedReplace: d.delayedReplace } : {}),
    playEffects: () => [{ tag: "deny" }],
    cancelsAsPlayed: () => true,
    options(card, ctx) {
      if (ctx.window !== "card.asPlayed") return [];
      const pending = ctx.pendingCard;
      if (!pending || pending.canceled || !d.cancels(pending, ctx)) return [];
      if (!outOfTurnOpen(ctx, { ownTurn: d.ownTurn === true })) return [];
      // Never oust yourself: the pool must survive the card AND the burn.
      if (getSeat(ctx.state, ctx.seat).pool <= d.poolCost + (d.burnPool ?? 0)) return [];
      return [
        {
          id: playOptionId(d.name, null, card.id),
          kind: "playCard",
          label: `${d.name} — cancel ${pending.card.name}`,
          card: card.id,
          name: d.name,
          minion: null,
          mode: null,
          params: {},
        },
      ];
    },
    resolve(play, ops) {
      // This card's own frame is popped: the play it cancels is on top.
      const top = ops.state.frames[ops.state.frames.length - 1];
      if (top?.kind !== "cardPlay") throw new Error(`${d.name}: nothing to cancel`);
      ops.cancelPendingCard(d.refund);
      if (d.burnPool) ops.emit({ type: "PoolBurned", seat: play.seat, amount: d.burnPool });
      d.after?.(play, top, ops);
    },
  };
}

/** Sudden Reversal (101896): "Cancel a master card as it is played by
 *  another Methuselah", refunding its cost. */
const suddenReversal = outOfTurnCancel({
  name: "Sudden Reversal",
  poolCost: 0,
  cancels: (p, ctx) => p.isMaster && p.seat !== ctx.seat,
  refund: true,
});

/** Direct Intervention (100545): "Out-of-turn. Cancel a minion card as it is
 *  played, and its cost is not paid. (If it was an action card, the acting
 *  minion does not lock. If it was a strike card, the minion chooses another
 *  strike.)" — the parenthesis DESCRIBES p. 16, which the engine already
 *  does: an action card's lock and cost are deferred to announcement, and a
 *  cancelled strike never fills its slot, so the settle loop asks again. */
const directIntervention = outOfTurnCancel({
  name: "Direct Intervention",
  poolCost: 1,
  cancels: (p) => isMinionCardPlay(p),
  refund: true,
});

/** Dark Influences (100493): "Out-of-turn. Cancel a minion card as it is
 *  played, its cost is not paid, and put this card in play. That card cannot
 *  be played again this turn. The next card played that would cancel another
 *  Methuselah's minion card as it is played is canceled, its cost is not
 *  paid, and this card is burned instead." The shield is the engine's
 *  (`applyCancelShields`, §4), answered as the cancelling card is pushed. */
const darkInfluences: CardHandler = {
  ...outOfTurnCancel({
    name: "Dark Influences",
    poolCost: 2,
    cancels: (p) => isMinionCardPlay(p),
    refund: true,
    after(play, canceled, ops) {
      ops.putPermanentInPlay({
        card: play.card,
        seat: play.seat,
        attachTo: null,
        statics: {},
        tags: [],
      });
      // By NAME, for everyone, for the rest of the turn (§4, reading 1).
      const tf = ops.state.frames[0];
      if (tf?.kind === "turn") (tf.barredNames ??= []).push(canceled.card.name);
    },
  }),
  cancelShield: true,
};

/** Not to Be (101303): "Master: out-of-turn. Cancel an event card as it is
 *  played (no cost is paid). Put this card in play. During your master
 *  phase, you get one additional master phase action. During your discard
 *  phase, you get one fewer discard phase action, and this card is burned."
 *  Events are played in the discard phase (p. 37), always on somebody
 *  else's turn here, so both of "your" phases are still to come. */
const notToBe: CardHandler = {
  ...outOfTurnCancel({
    name: "Not to Be",
    poolCost: 1,
    cancels: (p) => p.isEvent === true,
    refund: true,
    after(play, _canceled, ops) {
      ops.putPermanentInPlay({
        card: play.card,
        seat: play.seat,
        attachTo: null,
        statics: {},
        tags: [],
      });
    },
  }),
  onMasterPhase(entry, owner, turnSeat, ops) {
    const mine = entry.controller ?? owner.seat;
    if (turnSeat === mine) ops.gainMasterActions(mine, 1, "now");
  },
  onDiscardPhase(entry, owner, turnSeat, ops) {
    const mine = entry.controller ?? owner.seat;
    if (turnSeat !== mine) return;
    ops.addDiscardPhaseActions(-1);
    ops.burnPermanent(entry.card.id);
  },
};

/** Wash (102151): "Out-of-turn. Trifle. Do not replace until your unlock
 *  phase. Cancel a master card played by your predator or prey as it is
 *  played, and its cost is not paid. That Methuselah gets +1 master phase
 *  action immediately, or at the start of their next master phase if the
 *  canceled card is an out-of-turn master." The +1 is not a trifle bonus
 *  [ANK 20170124], and an out-of-turn master cancelled still spent that
 *  seat's out-of-turn budget [LSJ 20070309-2] — neither is touched here. */
const wash = outOfTurnCancel({
  name: "Wash",
  poolCost: 0,
  trifle: true,
  delayedReplace: "unlock",
  cancels: (p, ctx) =>
    p.isMaster &&
    p.seat !== ctx.seat &&
    (p.seat === preyOf(ctx.state, ctx.seat) || p.seat === predatorOf(ctx.state, ctx.seat)),
  refund: true,
  after(_play, canceled, ops) {
    ops.gainMasterActions(canceled.seat, 1, canceled.isOutOfTurnMaster ? "next" : "now");
  },
});

/** Gehenna cards in play, anywhere at the table. */
function gehennaCardsInPlay(state: GameState): number {
  let n = 0;
  for (const s of state.seats) {
    for (const p of s.permanents) if (p.tags.includes("gehenna")) n++;
    for (const m of s.minions) for (const p of m.attached) if (p.tags.includes("gehenna")) n++;
  }
  return n;
}

/** Emergency Preparations (100636): "Master: out-of-turn. Burn 1 pool to
 *  cancel a Gehenna card as it is played. Alternatively, if there are at
 *  least two Gehenna cards in play, you may play this card during your
 *  minion phase to unlock a vampire with a capacity above 7." The second
 *  mode is the card buying itself out of p. 9's own-turn bar; it is still an
 *  out-of-turn master, so it still spends the budget (§1). */
const emergencyPreparationsCancel = outOfTurnCancel({
  name: "Emergency Preparations",
  poolCost: 0,
  burnPool: 1,
  cancels: (p) => p.isGehenna === true,
  // No "its cost is not paid": the general rule, a cancelled non-action
  // card's cost is still paid (p. 16).
  refund: false,
});
const emergencyPreparations: CardHandler = {
  ...emergencyPreparationsCancel,
  // The unlock is a GIFT when the vampire is somebody else's — "unlock", not
  // "deny", so a bot's give-nothing-away guard sees it as one.
  playEffects: (_mode, variant) => [{ tag: variant === "unlock" ? "unlock" : "deny" }],
  options(card, ctx) {
    const out = emergencyPreparationsCancel.options(card, ctx);
    if (ctx.window !== "turn.minion" || ctx.turnSeat !== ctx.seat) return out;
    if (!outOfTurnOpen(ctx, { ownTurn: true })) return out;
    if (gehennaCardsInPlay(ctx.state) < 2) return out;
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        // "A vampire" — anyone's, ready or in torpor; an unlocked one would
        // be a futile option.
        if (m.kind !== "vampire" || !m.locked || capacityOf(m) <= 7) continue;
        out.push({
          id: playOptionId("Emergency Preparations", null, "unlock", m.id, card.id),
          kind: "playCard",
          label: `Emergency Preparations — unlock ${m.name}`,
          card: card.id,
          name: "Emergency Preparations",
          minion: null,
          mode: null,
          params: { variant: "unlock", target: m.id },
        });
      }
    }
    return out;
  },
  resolve(play, ops) {
    if (play.params["variant"] !== "unlock") {
      emergencyPreparationsCancel.resolve(play, ops);
      return;
    }
    const m = findMinion(ops.state, play.params["target"] ?? "");
    if (m?.locked) ops.emit({ type: "MinionUnlocked", minion: m.id });
  },
};

// ---------------------------------------------------------------------------
// Bleed redirects (docs/bleed-redirects-design.md)
// ---------------------------------------------------------------------------

/** Contingency Planning (100419): "Master: out-of-turn. Only usable when a
 *  minion you control is bleeding. You may play this card during your turn.
 *  Cancel a minion card that would change the target of the bleed as it is
 *  played (no cost is paid). If more than 1 pool is bled in this action,
 *  ignore the excess." The cap is the price of the cancel, so it lands only
 *  with it (§3). */
const contingencyPlanning = outOfTurnCancel({
  name: "Contingency Planning",
  poolCost: 1,
  ownTurn: true,
  cancels: (p, ctx) =>
    isMinionCardPlay(p) &&
    p.redirectsBleed === true &&
    ctx.action?.actionKind === "bleed" &&
    ctx.action.actingSeat === ctx.seat,
  refund: true,
  after(_play, _canceled, ops) {
    const af = ops.action();
    if (af) af.bleedPoolCap = Math.min(af.bleedPoolCap ?? Infinity, 1);
  },
});

/**
 * Two Wrongs (102052): "Master: out-of-turn. Trifle. Play when a minion
 * controlled by a Methuselah other than your predator is bleeding you after
 * blocks are declined. That minion is now bleeding his or her prey. The next
 * card that would change the target of this bleed is canceled as it is
 * played."
 *
 * The shield is the engine's (`applyRedirectShield`), answered as the next
 * redirect is pushed; with no "no cost is paid", that card's cost stays paid
 * [RBK cancel-a-card]. A change of target reopens blocks (p. 26), which the
 * `TargetChanged` reducer already does. docs/bleed-redirects-design.md §2
 */
const twoWrongs: CardHandler = {
  name: "Two Wrongs",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  isOutOfTurnMaster: true,
  isTrifle: true,
  playEffects: () => [{ tag: "deny" }],
  redirectsBleed: () => true,
  options(card, ctx) {
    if (ctx.window !== "action.effects") return [];
    const af = ctx.action;
    if (!af || af.actionKind !== "bleed" || af.target !== ctx.seat) return [];
    // "…after blocks are declined": state C, no attempt underway.
    if (af.step !== "C") return [];
    if (af.actingSeat === predatorOf(ctx.state, ctx.seat)) return [];
    if (!outOfTurnOpen(ctx)) return [];
    const to = preyOf(ctx.state, af.actingSeat);
    if (to === ctx.seat || to === af.actingSeat) return [];
    // "…cannot be redirected to you either" (Minor Boon) [PIB 20130711].
    const bleeder = findMinion(ctx.state, af.acting);
    if (bleeder && bleedBarred(bleeder, to)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: `Two Wrongs — the bleed goes to ${to}`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    const af = ops.action();
    if (!af || af.target !== play.seat) return;
    // Re-derived at resolution: the ring can have moved since enumeration.
    const to = preyOf(ops.state, af.actingSeat);
    if (to === play.seat || to === af.actingSeat) return;
    const bleeder = findMinion(ops.state, af.acting);
    if (bleeder && bleedBarred(bleeder, to)) return;
    ops.emit({ type: "TargetChanged", actionId: af.actionId, from: play.seat, to });
    af.redirectShield = true;
  },
};

// ---------------------------------------------------------------------------
// Intercept from masters and locations (docs/master-intercept-design.md)
// ---------------------------------------------------------------------------

/** Can this seat put `m` into a block attempt against this action: the
 *  seat may block it at all (prey, predator, target — [ANK 20180623]),
 *  has not given up blocking it (p. 25, "that decision is final"), and
 *  the minion is ready and clear of every per-minion bar
 *  [LSJ 20010714-2]. Lock state aside — unlocking is the card's job. */
function canForceBlock(ctx: PlayContext, af: ActionFrame, seat: SeatId, m: MinionState): boolean {
  return (
    isReady(m) &&
    blockEligibleSeats(ctx.state, af).includes(seat) &&
    !af.declinedBlocks.includes(seat) &&
    mayAttemptBlock(ctx.state, af, m)
  );
}

/**
 * Special Report (101841): "Master: out-of-turn. Choose a ready vampire you
 * control. That vampire unlocks and attempts to block. Once this action you
 * may burn 1 pool to give that vampire +1 intercept."
 *
 * Two moments: in state A it starts an attempt (an unlocked vampire simply
 * attempts); during an attempt it names the vampire ALREADY attempting
 * [ANK 20181122-2], so its only effect there is the pool. The pool is the
 * engine's once-per-action grant, offered when intercept is needed (p. 26).
 * docs/master-intercept-design.md §2
 */
const specialReport: CardHandler = {
  name: "Special Report",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  isOutOfTurnMaster: true,
  playEffects: () => [{ tag: "intercept", amount: 1 }],
  options(card, ctx) {
    if (ctx.window !== "action.effects") return [];
    const af = ctx.action;
    if (!af || !outOfTurnOpen(ctx)) return [];
    const mk = (m: MinionState): LegalOption => ({
      id: playOptionId(this.name, null, m.id, card.id),
      kind: "playCard",
      label: `Special Report — ${m.name} attempts to block`,
      card: card.id,
      name: this.name,
      minion: null,
      mode: null,
      params: { target: m.id },
    });
    const ba = ctx.blockAttempt;
    if (ba) {
      const m = findMinion(ctx.state, ba.blocker);
      if (!m || m.kind !== "vampire" || m.controller !== ctx.seat) return [];
      return [mk(m)];
    }
    if (af.step !== "A" || af.pendingAutoBlock) return [];
    return getSeat(ctx.state, ctx.seat)
      .minions.filter((m) => m.kind === "vampire" && canForceBlock(ctx, af, ctx.seat, m))
      .map(mk);
  },
  resolve(play, ops) {
    const af = ops.action();
    const m = findMinion(ops.state, play.params["target"] ?? "");
    if (!af || !m || m.controller !== play.seat || !isReady(m)) return;
    // This card's own frame is popped: an attempt in progress is on top.
    const top = ops.state.frames[ops.state.frames.length - 1];
    const attempting = top?.kind === "blockAttempt" && top.blocker === m.id;
    if (!attempting) {
      // Re-derived at resolution: the action can have moved on.
      if (af.step !== "A" || top?.kind !== "action" || af.pendingAutoBlock) return;
      if (!mayAttemptBlock(ops.state, af, m)) return;
      ops.unlockAndAttemptBlock(m.id, {});
    }
    ops.grantBurnForIntercept(m.id, { payer: play.seat, source: this.name });
  },
};

/**
 * Warning Sirens (102147): "Master: out-of-turn. Play on a minion targeted
 * by a directed action to give that minion +1 intercept. Alternatively,
 * play on a minion in combat. That minion gets an optional strike: dodge
 * this round."
 *
 * Intercept only when needed (p. 26), so the first mode waits for the
 * targeted minion's own block attempt. The second is a round-only granted
 * strike, offered before strikes are chosen.
 * docs/master-intercept-design.md §5
 */
const warningSirens: CardHandler = {
  name: "Warning Sirens",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  isOutOfTurnMaster: true,
  playEffects: (_mode, variant) =>
    variant === "dodge" ? [{ tag: "combat" }] : [{ tag: "intercept", amount: 1 }],
  options(card, ctx) {
    if (!outOfTurnOpen(ctx)) return [];
    const mk = (m: MinionState, variant: "intercept" | "dodge"): LegalOption => ({
      id: playOptionId(this.name, null, variant, m.id, card.id),
      kind: "playCard",
      label:
        variant === "intercept"
          ? `Warning Sirens — +1 intercept to ${m.name}`
          : `Warning Sirens — ${m.name} may strike: dodge this round`,
      card: card.id,
      name: this.name,
      minion: null,
      mode: null,
      params: { variant, target: m.id },
    });
    if (ctx.window === "action.effects") {
      const af = ctx.action;
      const ba = ctx.blockAttempt;
      if (!af || !ba || !af.directed || af.targetMinion !== ba.blocker) return [];
      const m = findMinion(ctx.state, ba.blocker);
      if (!m) return [];
      if (currentIntercept(ctx.state, af.actionId, m.id) >= currentStealth(ctx.state, af.actionId)) {
        return [];
      }
      return [mk(m, "intercept")];
    }
    if (ctx.window !== "combat.beforeRange" && ctx.window !== "combat.beforeStrikes") return [];
    const cf = ctx.combat;
    if (!cf) return [];
    const out: LegalOption[] = [];
    for (const side of ["acting", "opposing"] as const) {
      const m = findMinion(ctx.state, cf[side]);
      // A second copy on the same minion this round adds nothing.
      if (!m || (cf.grantedStrikes?.[side] ?? []).some((g) => g.kind === "dodge" && g.roundOnly)) {
        continue;
      }
      out.push(mk(m, "dodge"));
    }
    return out;
  },
  resolve(play, ops) {
    const target = play.params["target"] ?? "";
    if (play.params["variant"] === "dodge") {
      const cf = ops.state.frames.filter((f) => f.kind === "combat").pop();
      if (!cf || cf.kind !== "combat" || (cf.acting !== target && cf.opposing !== target)) return;
      ops.grantStrikeToMinion(target, { kind: "dodge", roundOnly: true });
      return;
    }
    const af = ops.action();
    if (!af || !findMinion(ops.state, target)) return;
    ops.emit({
      type: "InterceptModified",
      actionId: af.actionId,
      minion: target,
      delta: 1,
      source: this.name,
    });
  },
};

// ---------------------------------------------------------------------------
// A successful hunt (docs/hunt-success-design.md)
// ---------------------------------------------------------------------------

/**
 * Will this hunt GAIN blood if it resolves now? "A hunt is not successful if
 * no blood is gained, even if the hunt action is still successful"
 * [LSJ 20050720-2]. A steal hunt from a vampire with none gains nothing;
 * every other hunt gains at least what it prints (a full vampire's drains,
 * and that hunt still succeeded — docs/futile-options-design.md).
 *
 * Masquerade Endangered's own strip is NOT asked here: "multiple copies may
 * be played by different Methuselahs after a single action" [TOM 19950921].
 * Tainted Vitae asks it separately. §1
 */
function huntWouldSucceed(state: GameState, af: ActionFrame): boolean {
  if (af.actionKind !== "hunt") return false;
  const hunter = findMinion(state, af.acting);
  if (!hunter || hunter.kind !== "vampire") return false;
  if (af.targetMinion) return (findMinion(state, af.targetMinion)?.blood ?? 0) > 0;
  return true;
}

/**
 * Masquerade Endangered (101183): "Master: out-of-turn. Put this card on a
 * vampire who successfully hunts. This vampire does not gain any blood from
 * the hunt. This vampire doesn't unlock as normal during his or her unlock
 * phase. During this vampire's next unlock phase, burn this card."
 *
 * Played in state C, where the hunt is known to be going through and has not
 * yet paid — the only moment "does not gain any blood from the hunt" can be
 * true. The strip also unmakes the success, so nothing keyed to a successful
 * hunt fires. The unlock sweep runs before the unlock hooks, so the card
 * holds the vampire for one sweep and then burns. §2
 */
const masqueradeEndangered: CardHandler = {
  name: "Masquerade Endangered",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  isOutOfTurnMaster: true,
  playEffects: () => [{ tag: "deny" }],
  options(card, ctx) {
    if (ctx.window !== "action.effects" || ctx.blockAttempt) return [];
    const af = ctx.action;
    if (!af || af.step !== "C" || !huntWouldSucceed(ctx.state, af)) return [];
    if (!outOfTurnOpen(ctx)) return [];
    const hunter = findMinion(ctx.state, af.acting);
    if (!hunter) return [];
    return [
      {
        id: playOptionId(this.name, null, hunter.id, card.id),
        kind: "playCard",
        label: `Masquerade Endangered — ${hunter.name} gains no blood and stays locked`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: { target: hunter.id },
      },
    ];
  },
  resolve(play, ops) {
    const af = ops.action();
    const hunter = findMinion(ops.state, play.params["target"] ?? "");
    if (!af || !hunter || af.acting !== hunter.id || !huntWouldSucceed(ops.state, af)) return;
    af.huntGainsNoBlood = true;
    ops.putPermanentInPlay({
      card: play.card,
      seat: hunter.controller,
      attachTo: hunter.id,
      statics: { bearerDoesNotUnlock: true },
      tags: [this.name],
      controller: play.seat,
    });
  },
  onControllerUnlock(entry, _owner, ops) {
    ops.burnPermanent(entry.card.id);
  },
};

/**
 * XTC-Laced Blood (102198): "Master: out-of-turn. Only usable when a vampire
 * successfully hunts. Put this card on that vampire. …he or she must hunt…
 * Any vampire may burn this card as a +1 stealth Ⓓ action."
 *
 * Played after resolution, when the hunt is known to have GAINED blood
 * (`huntSucceeded`) — so not after a hunt Masquerade Endangered stripped, nor
 * a steal that took nothing. The obligation is `mustHunt`; the burn action is
 * the compiled `vulnerableTo`, directed at the card's controller (p. 16). §4
 */
const xtcLacedBlood: CardHandler = {
  ...compileSpec(specByName("XTC-Laced Blood")),
  isMasterCard: true,
  isOutOfTurnMaster: true,
  playEffects: () => [{ tag: "deny" }],
  options(card, ctx) {
    if (ctx.window !== "action.afterResolution") return [];
    const af = ctx.action;
    if (!af || af.actionKind !== "hunt" || af.huntSucceeded !== true) return [];
    if (!outOfTurnOpen(ctx)) return [];
    const hunter = findMinion(ctx.state, af.acting);
    if (!hunter || hunter.kind !== "vampire") return [];
    return [
      {
        id: playOptionId("XTC-Laced Blood", null, hunter.id, card.id),
        kind: "playCard",
        label: `XTC-Laced Blood — ${hunter.name} must hunt each minion phase`,
        card: card.id,
        name: "XTC-Laced Blood",
        minion: null,
        mode: null,
        params: { target: hunter.id },
      },
    ];
  },
  resolve(play, ops) {
    const hunter = findMinion(ops.state, play.params["target"] ?? "");
    if (!hunter) return;
    ops.putPermanentInPlay({
      card: play.card,
      seat: hunter.controller,
      attachTo: hunter.id,
      statics: { mustHunt: true },
      tags: ["XTC-Laced Blood"],
      controller: play.seat,
    });
  },
};

/**
 * Tainted Vitae (101926): "Only usable if a vampire controlled by your
 * predator is about to successfully hunt. The hunting vampire gets +2 hunt
 * this action and put this card on them; you still control this card. The
 * attached vampire must burn 1 additional blood to announce a bleed action
 * (if it is not canceled as played) against you." Ministry, 2 blood.
 *
 * "About to": state C, before the hunt pays. +2 hunt is a hunt VALUE — on a
 * steal hunt it comes from the target [RTR 20030519]. The tax is
 * `bleedAgainstControllerBloodTax`, keyed to this card's controller. §3
 */
const taintedVitae: CardHandler = {
  name: "Tainted Vitae",
  bloodCost: 2,
  // Printed Reaction; hand-rolled, so it says so itself.
  isReactionCard: true,
  costTypes: () => ["reaction"],
  requiresClans: () => ["Ministry"],
  playEffects: () => [{ tag: "deny" }],
  options(card, ctx) {
    if (ctx.window !== "action.effects" || ctx.blockAttempt) return [];
    const af = ctx.action;
    if (!af || af.step !== "C" || af.huntGainsNoBlood || !huntWouldSucceed(ctx.state, af)) {
      return [];
    }
    // "…a vampire controlled by YOUR PREDATOR".
    if (predatorOf(ctx.state, ctx.seat) !== af.actingSeat || ctx.seat === af.actingSeat) return [];
    const out: LegalOption[] = [];
    for (const m of getSeat(ctx.state, ctx.seat).minions) {
      if (m.kind !== "vampire" || m.clan !== "Ministry" || !canReact(m)) continue;
      if (af.noReactionsFrom.includes(m.id)) continue;
      const price = playCostFor(
        ctx.state,
        {
          name: this.name,
          bloodCost: this.bloodCost,
          poolCost: 0,
          types: ["reaction"],
          requires: [],
          requiresClans: ["Ministry"],
        },
        m,
        af,
        ctx.combat,
        null,
        ctx.seat,
      );
      if (m.blood < price.blood) continue;
      out.push({
        id: playOptionId(this.name, null, m.id, card.id),
        kind: "playCard",
        label: `Tainted Vitae — +2 hunt, and bleeding you costs them 1 blood`,
        card: card.id,
        name: this.name,
        minion: m.id,
        mode: null,
        params: {},
      });
    }
    return out;
  },
  resolve(play, ops) {
    const af = ops.action();
    if (!af || af.actionKind !== "hunt") return;
    const hunter = findMinion(ops.state, af.acting);
    if (!hunter) return;
    af.huntBonus = (af.huntBonus ?? 0) + 2;
    ops.putPermanentInPlay({
      card: play.card,
      seat: hunter.controller,
      attachTo: hunter.id,
      statics: { bleedAgainstControllerBloodTax: 1 },
      tags: [this.name],
      controller: play.seat,
    });
  },
};

// --- Victory points (docs/victory-points-design.md) ---

/** A master put in play with nothing else to do as it lands. */
function putMasterInPlay(play: CardPlayFrame, ops: EngineOps): void {
  ops.putPermanentInPlay({
    card: play.card,
    seat: play.seat,
    attachTo: null,
    statics: {},
    tags: [play.card.name],
  });
}

/** The one master-phase play option a VP-gated master offers. */
function vpMasterOption(name: string, card: { id: string }, label: string): LegalOption {
  return {
    id: playOptionId(name, null, card.id),
    kind: "playCard",
    label,
    card: card.id,
    name,
    minion: null,
    mode: null,
    params: {},
  };
}

/**
 * Momentum's Edge (101237) — "Unique master. Only usable if you have one or
 * more victory points. Put this card in play. You may lock this card during
 * your unlock phase to gain 1 pool."
 *
 * The gate is read at PLAY only: a Methuselah who later spends the point
 * (Gambit Accepted) keeps the card. The lock is its own once-a-turn latch —
 * the card unlocks in the sweep at the start of the phase and the ability
 * is offered after it. §3
 */
const momentumsEdge: CardHandler = {
  ...compileSpec(specByName("Momentum's Edge")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (getSeat(ctx.state, ctx.seat).victoryPoints < 1) return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [vpMasterOption(this.name, card, this.name)];
  },
  resolve(play, ops) {
    putMasterInPlay(play, ops);
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.unlock") return [];
    const controller = entry.controller ?? owner.seat;
    // "During YOUR unlock phase" — the window is offered to every seat.
    if (ctx.seat !== controller || ctx.turnSeat !== controller) return [];
    if (entry.locked) return [];
    return [
      {
        id: `ability:${this.name}:${entry.card.id}:lock`,
        kind: "useAbility",
        label: `${this.name}: lock to gain 1 pool`,
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    const controller = entry.controller ?? owner.seat;
    ops.emit({ type: "PermanentLocked", cardId: entry.card.id });
    ops.emit({ type: "PoolGained", seat: controller, amount: 1 });
  },
};

/**
 * Gambit Accepted (100799) — "Only usable if you have at least 1 victory
 * point. Lose 1 victory point and put this card in play. During your unlock
 * phase, move 1 pool from your prey's pool to your pool. If you are ousted,
 * your predator gains an additional victory point. At the end of the game,
 * if you have not been ousted, you gain an additional victory point."
 *
 * The point is lost on RESOLUTION, not paid as a cost: a Gambit cancelled
 * as played (p. 16) never resolves and keeps it. Withdrawing counts as the
 * oust for the predator's point — "the Methuselah who withdraws still gets
 * a VP for withdrawing, of course" [RTR 20040501] — and a withdrawn seat is
 * never one that "has not been ousted" at the end, because it is gone. §3
 */
const gambitAccepted: CardHandler = {
  ...compileSpec(specByName("Gambit Accepted")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (getSeat(ctx.state, ctx.seat).victoryPoints < 1) return [];
    return [vpMasterOption(this.name, card, `${this.name} — lose 1 victory point`)];
  },
  resolve(play, ops) {
    if (getSeat(ops.state, play.seat).victoryPoints < 1) return;
    ops.emit({ type: "VictoryPointLost", seat: play.seat });
    putMasterInPlay(play, ops);
  },
  onControllerUnlock(entry, owner, ops) {
    // Not optional — "move", with no "you may".
    const controller = entry.controller ?? owner.seat;
    if (controller !== owner.seat) return;
    const prey = preyOf(ops.state, controller);
    if (prey === controller || getSeat(ops.state, prey).pool < 1) return;
    ops.emit({ type: "PoolBurned", seat: prey, amount: 1 });
    ops.emit({ type: "PoolGained", seat: controller, amount: 1 });
  },
  onSeatOusted(entry, owner, oustedSeat, ops) {
    // Before the `Ousted` event, so "your predator" is still the seat
    // that takes the ordinary point — even one going out in the same oust
    // (p. 46).
    const controller = entry.controller ?? owner.seat;
    if (oustedSeat !== controller) return;
    const predator = predatorOf(ops.state, controller);
    if (predator !== controller) ops.gainVictoryPoint(predator);
  },
  onSeatWithdrew(entry, owner, withdrawingSeat, ops) {
    const controller = entry.controller ?? owner.seat;
    if (withdrawingSeat !== controller) return;
    const predator = predatorOf(ops.state, controller);
    if (predator !== controller) ops.gainVictoryPoint(predator);
  },
  onGameEnd(entry, owner, ops) {
    const controller = entry.controller ?? owner.seat;
    if (getSeat(ops.state, controller).ousted) return;
    ops.gainVictoryPoint(controller);
  },
};

/** "Give pool to a Methuselah with no pool to keep them in the game" — the
 *  least that does it. "If a player has gone to negative pool … the Life
 *  Boon player must give her enough pool to compensate for that"
 *  [RTR 19970630], so it is 1 − pool, not 1. */
function lifeBoonLeast(pool: number): number {
  return 1 - pool;
}

/** The most a Life Boon may give: all but one of the giver's pool. Giving
 *  the last would oust the giver, the line Archon Investigation draws. */
function lifeBoonMost(state: GameState, giver: SeatId): number {
  return getSeat(state, giver).pool - 1;
}

/** "Give pool": it moves, so the giver loses what the debtor gains — and a
 *  WITHDRAWING giver has lost pool (p. 38). */
function giveLifeBoonPool(ops: EngineOps, from: SeatId, to: SeatId, amount: number): void {
  ops.emit({ type: "PoolBurned", seat: from, amount });
  ops.emit({ type: "PoolGained", seat: to, amount });
}

/**
 * Life Boon (101103) — "Out-of-turn. Boon. Give pool to a Methuselah with no
 * pool to keep them in the game, and put this card in play. During each of
 * their unlock phases, you can steal 1 pool from that Methuselah. You gain
 * any victory point gained by that Methuselah instead of them, until you
 * are being ousted or until you have gained 1 victory point from this card.
 * Burn this card after you have gained 1 victory point from this card."
 *
 * Played into the `oust` window, which exists for it. The amount is a
 * follow-up choice when more than one amount is legal; the point is taken
 * by `claimsVictoryPoint`, asked by the engine's one award, which burns the
 * card. Several boons on one Methuselah take a series of points, oldest
 * first [RTR 19951017]. §4
 */
const lifeBoon: CardHandler = {
  ...compileSpec(specByName("Life Boon")),
  isOutOfTurnMaster: true,
  options(card, ctx) {
    if (ctx.window !== "oust") return [];
    // Out-of-turn: only during another Methuselah's turn (p. 8).
    if (ctx.turnSeat === ctx.seat) return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seat.outOfTurnMasterUsed) return [];
    const out: LegalOption[] = [];
    for (const v of ctx.state.seats) {
      if (v.ousted || v.pool > 0 || v.id === ctx.seat) continue;
      if (lifeBoonMost(ctx.state, ctx.seat) < lifeBoonLeast(v.pool)) continue;
      out.push({
        id: playOptionId(this.name, null, v.id, card.id),
        kind: "playCard",
        label: `${this.name} — keep ${v.id} in the game`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: { seat: v.id },
      });
    }
    return out;
  },
  resolve(play, ops) {
    const target = play.params["seat"];
    if (!target) return;
    const debtor = getSeat(ops.state, target);
    // Only "a Methuselah with no pool": one already kept in has pool.
    if (debtor.ousted || debtor.pool > 0) return;
    const least = lifeBoonLeast(debtor.pool);
    const most = lifeBoonMost(ops.state, play.seat);
    if (most < least) return;
    putMasterInPlay(play, ops);
    const entry = getSeat(ops.state, play.seat).permanents.find((p) => p.card.id === play.card.id);
    if (entry) entry.boonTarget = target;
    if (most === least) {
      giveLifeBoonPool(ops, play.seat, target, least);
      return;
    }
    ops.raiseChoice({
      seat: play.seat,
      cardName: this.name,
      cardId: play.card.id,
      key: "amount",
      params: { seat: target },
    });
  },
  choiceOptions(frame, state) {
    const target = frame.params["seat"];
    if (!target) return [];
    const least = lifeBoonLeast(getSeat(state, target).pool);
    const most = lifeBoonMost(state, frame.seat);
    const out: LegalOption[] = [];
    for (let n = least; n <= most; n++) {
      out.push({
        id: `choice:Life Boon:${frame.cardId}:amount:${n}`,
        kind: "answerChoice",
        label: `Life Boon: give ${target} ${n} pool`,
        params: { amount: String(n) },
      });
    }
    return out;
  },
  applyChoice(frame, choice, ops) {
    const target = frame.params["seat"];
    const amount = Number(choice.params["amount"]);
    if (target && amount > 0) giveLifeBoonPool(ops, frame.seat, target, amount);
  },
  abilityOptions(entry, owner, ctx) {
    // "During each of THEIR unlock phases, you can steal 1 pool from that
    // Methuselah" — the holder's offer in the debtor's unlock phase, once.
    if (ctx.window !== "turn.unlock") return [];
    const controller = entry.controller ?? owner.seat;
    const debtor = entry.boonTarget;
    if (!debtor || ctx.seat !== controller || ctx.turnSeat !== debtor) return [];
    if (entry.usedThisPhase) return [];
    if (getSeat(ctx.state, debtor).pool < 1) return [];
    return [
      {
        id: `ability:${this.name}:${entry.card.id}:steal`,
        kind: "useAbility",
        label: `${this.name}: steal 1 pool from ${debtor}`,
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    const controller = entry.controller ?? owner.seat;
    const debtor = entry.boonTarget;
    entry.usedThisPhase = true;
    if (!debtor || getSeat(ops.state, debtor).pool < 1) return;
    ops.emit({ type: "PoolBurned", seat: debtor, amount: 1 });
    ops.emit({ type: "PoolGained", seat: controller, amount: 1 });
  },
  claimsVictoryPoint(entry, owner, gainer, beingOusted, state) {
    if (entry.boonTarget !== gainer) return false;
    // "…until you are being ousted": a holder leaving in the oust that
    // earned the point takes nothing, and neither does one already gone —
    // a withdrawn seat's cards stay on the table (p. 38).
    if (beingOusted.includes(owner.seat)) return false;
    return !getSeat(state, owner.seat).ousted;
  },
};

// ---------------------------------------------------------------------------
// Boons (docs/boons-design.md)
// ---------------------------------------------------------------------------

/**
 * Lesser Boon (101095) — "Master: out-of-turn. Boon. Only usable when a
 * minion you control would successfully block. The action resolves as if
 * unblocked instead. Put this card on the acting minion. This minion cannot
 * block your minions. Burn this card if you block this minion again, or when
 * this minion's controller has less than 6 pool."
 *
 * Played into the block attempt while it is still open, which is where
 * "would successfully block" can be asked: `blockWouldSucceed` on the
 * attempt underway. The engine then resolves the attempt as neither a
 * success nor a failure (`asIfUnblocked`) and the action goes to state C.
 * The three standing clauses are statics, read by `mayAttemptBlock`, the
 * successful-block path and a `settle` sweep. §2
 */
const lesserBoon: CardHandler = {
  ...compileSpec(specByName("Lesser Boon")),
  isOutOfTurnMaster: true,
  options(card, ctx) {
    if (ctx.window !== "action.effects") return [];
    const ba = ctx.blockAttempt;
    const af = ctx.action;
    if (!ba || !af || ba.asIfUnblocked || ba.cancelled || ba.forceFail) return [];
    // "…a minion YOU CONTROL would successfully block."
    const blocker = findMinion(ctx.state, ba.blocker);
    if (!blocker || blocker.controller !== ctx.seat) return [];
    if (!blockWouldSucceed(ctx.state, ba.actionId, ba.blocker)) return [];
    if (!outOfTurnOpen(ctx)) return [];
    const actor = findMinion(ctx.state, af.acting);
    if (!actor) return [];
    return [
      {
        id: playOptionId(this.name, null, actor.id, card.id),
        kind: "playCard",
        label: `${this.name} — ${actor.name}'s action resolves as if unblocked`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: { target: actor.id, unblock: ba.blocker },
      },
    ];
  },
  resolve(play, ops) {
    const actorId = play.params["target"];
    if (!ops.action() || !actorId) return;
    ops.resolveBlockAsUnblocked();
    // "Put this card on the acting minion" — total: it can have left play.
    const actor = findMinion(ops.state, actorId);
    if (!actor) return;
    ops.putPermanentInPlay({
      card: play.card,
      seat: actor.controller,
      attachTo: actor.id,
      statics: {
        cannotBlockControllersMinions: true,
        burnIfBlockedByController: true,
        burnWhenBearerControllerPoolBelow: 6,
      },
      tags: [this.name],
      // p. 16: a card put on another Methuselah's minion still answers to
      // the player who played it — and "your minions" are that player's.
      controller: play.seat,
    });
  },
};

/** What a Major Boon makes its payer burn: the bleed as it stands, under
 *  any ceiling on what is bled (Contingency Planning). */
function boonedBleed(state: GameState, af: ActionFrame): number {
  return Math.min(currentBleed(state, af), af.bleedPoolCap ?? Infinity);
}

/**
 * Major Boon (101145) — "Master: out-of-turn. Boon. Only usable if another
 * Methuselah is being bled by a minion you do not control and the bleed
 * amount is 1 or more, after blocks are declined. Put this card in play. You
 * burn pool for this bleed instead of the target Methuselah (and the bleed is
 * still successful), or this card if you don't burn at least 1 pool. If you
 * are about to be successfully bled, you can burn this card to have that
 * Methuselah burn pool instead of you (and the bleed is still successful)."
 *
 * Both halves set `ActionFrame.bleedPayer`, which the engine's one bleed
 * burn reads. The target stays the target, so the Edge and every
 * successful-bleed hook are unchanged. Either half sets `bleedBoonApplied`:
 * after it only "would be successful" cards may be played [LSJ 20090205],
 * so no second boon in succession [RTR 19970630] and no second burn on the
 * same bleed [LSJ 19990218]. §3
 */
const majorBoon: CardHandler = {
  ...compileSpec(specByName("Major Boon")),
  isOutOfTurnMaster: true,
  options(card, ctx) {
    if (ctx.window !== "action.effects" || ctx.blockAttempt) return [];
    const af = ctx.action;
    if (!af || af.actionKind !== "bleed" || af.target === null) return [];
    // "…after blocks are declined": state C.
    if (af.step !== "C" || af.bleedBoonApplied) return [];
    // "ANOTHER Methuselah is being bled by a minion YOU DO NOT CONTROL."
    if (af.target === ctx.seat) return [];
    const actor = findMinion(ctx.state, af.acting);
    if (!actor || actor.controller === ctx.seat) return [];
    // "…and the bleed amount is 1 or more."
    if (currentBleed(ctx.state, af) < 1) return [];
    if (!outOfTurnOpen(ctx)) return [];
    const pays = boonedBleed(ctx.state, af);
    return [
      {
        id: playOptionId(this.name, null, af.target, card.id),
        kind: "playCard",
        label: `${this.name} — burn ${pays} pool for ${af.target}'s bleed`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: { seat: af.target, pays: String(pays) },
      },
    ];
  },
  resolve(play, ops) {
    const af = ops.action();
    const target = play.params["seat"];
    // Re-derived: the bleed can have been answered in between.
    if (!af || af.actionKind !== "bleed" || !target || af.target !== target) return;
    if (af.bleedBoonApplied) return;
    putMasterInPlay(play, ops);
    const entry = getSeat(ops.state, play.seat).permanents.find((p) => p.card.id === play.card.id);
    if (entry) entry.boonTarget = target;
    af.bleedPayer = play.seat;
    af.bleedBoonCard = play.card.id;
    af.bleedBoonApplied = true;
  },
  abilityOptions(entry, owner, ctx) {
    // "If you are ABOUT TO BE SUCCESSFULLY BLED, you can burn this card to
    // have that Methuselah burn pool instead of you" — state C of a bleed
    // aimed at you, and only while you are still the one paying.
    if (ctx.window !== "action.effects" || ctx.blockAttempt) return [];
    const controller = entry.controller ?? owner.seat;
    const debtor = entry.boonTarget;
    const af = ctx.action;
    if (!debtor || !af || ctx.seat !== controller) return [];
    if (af.actionKind !== "bleed" || af.step !== "C" || af.target !== controller) return [];
    if (af.bleedBoonApplied || getSeat(ctx.state, debtor).ousted) return [];
    if (boonedBleed(ctx.state, af) < 1) return [];
    return [
      {
        id: `ability:${this.name}:${entry.card.id}:burn`,
        kind: "useAbility",
        label: `${this.name}: burn it — ${debtor} burns the pool for this bleed`,
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    const af = ops.action();
    const debtor = entry.boonTarget;
    ops.burnPermanent(entry.card.id);
    if (!af || !debtor || af.bleedBoonApplied) return;
    af.bleedPayer = debtor;
    af.bleedBoonApplied = true;
  },
};

/**
 * Minor Boon (101219) — "Master: out-of-turn. Boon. Only usable when a
 * vampire controlled by another Methuselah is going into torpor. Put this
 * card on that vampire to prevent that vampire from going to torpor (combat
 * still ends, if any). This vampire cannot bleed you. Burn this card if this
 * vampire rescues a vampire you control from torpor."
 *
 * Played into the `torpor` window, which the engine opens after the combat
 * ends [RTR 19950509-2] for every vampire still GOING to torpor. The bleed
 * bar is a static that `bleedAnnounceTax` and every redirect read; the burn
 * is read by the rescue. §4
 */
const minorBoon: CardHandler = {
  ...compileSpec(specByName("Minor Boon")),
  isOutOfTurnMaster: true,
  playEffects: () => [{ tag: "deny" }],
  options(card, ctx) {
    if (ctx.window !== "torpor" || !outOfTurnOpen(ctx)) return [];
    const out: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        // "…a vampire controlled by ANOTHER Methuselah."
        if (!m.torporPending || m.kind !== "vampire" || m.controller === ctx.seat) continue;
        out.push({
          id: playOptionId(this.name, null, m.id, card.id),
          kind: "playCard",
          label: `${this.name} — keep ${m.name} out of torpor`,
          card: card.id,
          name: this.name,
          minion: null,
          mode: null,
          params: { target: m.id },
        });
      }
    }
    return out;
  },
  resolve(play, ops) {
    const id = play.params["target"];
    const m = id ? findMinion(ops.state, id) : null;
    // Re-derived: another boon can have kept it out first.
    if (!m || !m.torporPending || m.controller === play.seat) return;
    ops.preventTorpor(m.id);
    ops.putPermanentInPlay({
      card: play.card,
      seat: m.controller,
      attachTo: m.id,
      statics: { cannotBleedController: true, burnOnRescueOfController: true },
      tags: [this.name],
      controller: play.seat,
    });
  },
};

/** The Methuselahs who may bid to keep `victim` in the game, in turn order
 *  from the victim's prey: standing, not going out themselves, and able to
 *  meet the opening bid [ANK 20190827] without bidding their last pool. */
function extremisBidders(state: GameState, victim: SeatId): SeatId[] {
  const least = lifeBoonLeast(getSeat(state, victim).pool);
  const out: SeatId[] = [];
  let s = preyOf(state, victim);
  for (let i = 0; i < state.seats.length && s !== victim; i++) {
    if (lifeBoonMost(state, s) >= least) out.push(s);
    s = preyOf(state, s);
  }
  return out;
}

// --- Auctions (docs/auctions-design.md) ------------------------------------
// Four cards run an auction: Extremis Boon (to keep a Methuselah in the
// game) and Hostile Takeover, Malkavian Time Auction and Temptation of
// Greater Power (for control of a card). ONE chain of choice frames runs all
// four, so the bidding rule cannot drift between them: the bidders are asked
// in a fixed order, each raises or passes, a pass is final, and the auction
// ends when nobody left can top the high bid. The card supplies who bids, how
// much each may bid, and what the result does. §2

/** What one card's auction leaves to the card. */
interface AuctionRules {
  /** The least the opening bid may be. */
  opening(state: GameState, params: Record<string, string>): number;
  /** The most `seat` may bid. */
  most(state: GameState, params: Record<string, string>, seat: SeatId): number;
  /** One bid's label, and the params a bot reads to price it. */
  bid(
    state: GameState,
    params: Record<string, string>,
    seat: SeatId,
    n: number,
  ): { label: string; params: Record<string, string> };
  /** The bidding is over. `bids` is each bidder's highest bid. */
  settle(
    ops: EngineOps,
    cardId: CardInstanceId,
    params: Record<string, string>,
    leader: SeatId | null,
    high: number,
    bids: Map<SeatId, number>,
  ): void;
}

const listParam = (v: string | undefined): string[] => (v ?? "").split(",").filter(Boolean);

/** Each bidder's highest bid, as the frame carries it: `seat:n,…`. */
function auctionBids(params: Record<string, string>): Map<SeatId, number> {
  const out = new Map<SeatId, number>();
  for (const pair of listParam(params["bids"])) {
    const at = pair.lastIndexOf(":");
    out.set(pair.slice(0, at), Number(pair.slice(at + 1)));
  }
  return out;
}

/** The next bidder after `current` (the first, from null), round the
 *  bidding order: not the high bidder, not out, and able to top the high
 *  bid. Null ends the auction. */
function nextAuctionBidder(
  state: GameState,
  params: Record<string, string>,
  current: SeatId | null,
  rules: AuctionRules,
): SeatId | null {
  const order = listParam(params["order"]);
  const out = listParam(params["out"]);
  const leader = params["leader"] ?? "";
  const need = Math.max(rules.opening(state, params), Number(params["high"] ?? "0") + 1);
  const at = current === null ? -1 : order.indexOf(current);
  for (let k = 1; k <= order.length; k++) {
    const s = order[(at + k) % order.length]!;
    if (s === leader || out.includes(s)) continue;
    if (getSeat(state, s).ousted) continue;
    if (rules.most(state, params, s) < need) continue;
    return s;
  }
  return null;
}

/** Ask the next bidder, or settle when there is none. */
function runAuction(
  ops: EngineOps,
  rules: AuctionRules,
  cardName: string,
  cardId: CardInstanceId,
  params: Record<string, string>,
  current: SeatId | null,
): void {
  const next = nextAuctionBidder(ops.state, params, current, rules);
  if (next !== null) {
    ops.raiseChoice({ seat: next, cardName, cardId, key: "bid", params });
    return;
  }
  const leader = params["leader"] ? params["leader"] : null;
  rules.settle(ops, cardId, params, leader, Number(params["high"] ?? "0"), auctionBids(params));
}

/** Open an auction among `order`, asked in that order. */
function startAuction(
  ops: EngineOps,
  rules: AuctionRules,
  cardName: string,
  cardId: CardInstanceId,
  order: SeatId[],
  params: Record<string, string>,
): void {
  const fresh = { ...params, order: order.join(","), out: "", high: "0", leader: "", bids: "" };
  runAuction(ops, rules, cardName, cardId, fresh, null);
}

/** One bidder's answers: pass, or any bid from the least that tops the high
 *  bid to the most this bidder may bid. */
function auctionOptions(
  cardName: string,
  frame: ChoiceFrame,
  state: GameState,
  rules: AuctionRules,
): LegalOption[] {
  const high = Number(frame.params["high"] ?? "0");
  const least = Math.max(rules.opening(state, frame.params), high + 1);
  const most = rules.most(state, frame.params, frame.seat);
  // The pass is an ANSWER, not a decline: a declined frame just goes
  // away, and the auction has to move on to the next bidder.
  const out: LegalOption[] = [
    {
      id: `choice:${cardName}:${frame.cardId}:bid:pass`,
      kind: "answerChoice",
      label: `${cardName}: no bid`,
      params: { bid: "pass" },
    },
  ];
  for (let n = least; n <= most; n++) {
    const b = rules.bid(state, frame.params, frame.seat, n);
    out.push({
      id: `choice:${cardName}:${frame.cardId}:bid:${n}`,
      kind: "answerChoice",
      label: b.label,
      params: { bid: String(n), ...b.params, ...(n === least ? { minimum: "1" } : {}) },
    });
  }
  return out;
}

/** Record one bidder's answer and move the auction on. */
function auctionAnswer(
  cardName: string,
  frame: ChoiceFrame,
  choice: Extract<LegalOption, { kind: "answerChoice" }>,
  ops: EngineOps,
  rules: AuctionRules,
): void {
  const params = { ...frame.params };
  const bid = choice.params["bid"];
  if (bid === undefined || bid === "pass") {
    params["out"] = [...listParam(params["out"]), frame.seat].join(",");
  } else {
    params["high"] = bid;
    params["leader"] = frame.seat;
    const bids = auctionBids(params);
    bids.set(frame.seat, Number(bid));
    params["bids"] = [...bids].map(([s, n]) => `${s}:${n}`).join(",");
  }
  runAuction(ops, rules, cardName, frame.cardId, params, frame.seat);
}

/** "Bids pool": it moves from the bidder to whoever the card names. */
function payBid(ops: EngineOps, from: SeatId, to: SeatId | null, amount: number): void {
  if (amount <= 0) return;
  ops.emit({ type: "PoolBurned", seat: from, amount });
  if (to !== null) ops.emit({ type: "PoolGained", seat: to, amount });
}

/** "…takes control of the vampire" — for good, so a loan the vampire was on
 *  ends with it (docs/borrowed-minions-design.md). */
function takeMinionControl(ops: EngineOps, id: MinionId, to: SeatId): void {
  const m = findMinion(ops.state, id);
  if (!m || m.controller === to) return;
  delete m.controlRevertsTo;
  delete m.controlRevertsAt;
  ops.changeMinionControl(id, to);
}

/** Every standing seat, starting with `from` and going clockwise — "to your
 *  left" is your prey (p. 15). */
function seatsFrom(state: GameState, from: SeatId): SeatId[] {
  const out: SeatId[] = [];
  let s = from;
  for (let i = 0; i < state.seats.length; i++) {
    if (!getSeat(state, s).ousted && !out.includes(s)) out.push(s);
    s = preyOf(state, s);
  }
  return out;
}

const extremisAuction: AuctionRules = {
  opening: (state, p) => lifeBoonLeast(getSeat(state, p["victim"]!).pool),
  most: (state, _p, seat) => lifeBoonMost(state, seat),
  bid: (_state, p, _seat, n) => ({
    label: `Extremis Boon: bid ${n} pool to keep ${p["victim"]} in the game`,
    params: { bidFor: p["victim"]! },
  }),
  settle(ops, cardId, p, leader, high) {
    const victim = p["victim"];
    if (!victim) return;
    const entry = getSeat(ops.state, victim).permanents.find((x) => x.card.id === cardId);
    if (!entry) return;
    // "If one does, put this card in play" — and if nobody did, it goes.
    if (!leader) {
      ops.burnPermanent(cardId);
      return;
    }
    // "The pool of the highest bidder goes to the target Methuselah. The
    // losers do not lose pool" [LSJ 20031121-1].
    payBid(ops, leader, victim, high);
    entry.boonCreditor = leader;
  },
};

/**
 * Extremis Boon (100676) — "Master: out-of-turn. Boon. Only usable when you
 * are being ousted. Other Methuselahs may bid pool to keep you in the game.
 * If one does, put this card in play. As a master phase action, the high
 * bidder may steal up to 2 pool from you. You may burn this card by giving
 * that Methuselah 6 pool during your master phase."
 *
 * Played into the `oust` window by the Methuselah going out. The auction is
 * a chain of choice frames in turn order from the victim's prey: each bidder
 * raises or passes, and a pass is final. "The starting bid must be enough to
 * keep the target into play" [ANK 20190827]; only the high bidder pays, and
 * pays the victim [LSJ 20031121-1]. The card is put in play while the bids
 * run and burned if nobody bids; nothing reads an Extremis Boon until it has
 * a `boonCreditor`. §5
 */
const extremisBoon: CardHandler = {
  ...compileSpec(specByName("Extremis Boon")),
  isOutOfTurnMaster: true,
  // The steal is the HIGH BIDDER's, on a card the victim controls.
  abilityAnySeat: true,
  options(card, ctx) {
    if (ctx.window !== "oust") return [];
    // "Only usable when YOU are being ousted."
    const me = getSeat(ctx.state, ctx.seat);
    if (me.ousted || me.pool > 0 || !outOfTurnOpen(ctx)) return [];
    // A table that cannot bid would leave the card doing nothing.
    if (extremisBidders(ctx.state, ctx.seat).length === 0) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: `${this.name} — the table may bid to keep you in the game`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: { seat: ctx.seat },
      },
    ];
  },
  resolve(play, ops) {
    const victim = play.seat;
    if (getSeat(ops.state, victim).ousted || getSeat(ops.state, victim).pool > 0) return;
    const order = extremisBidders(ops.state, victim);
    if (order.length === 0) return;
    putMasterInPlay(play, ops);
    startAuction(ops, extremisAuction, this.name, play.card.id, order, { victim });
  },
  choiceOptions(frame, state) {
    if (!frame.params["victim"]) return [];
    return auctionOptions(this.name, frame, state, extremisAuction);
  },
  applyChoice(frame, choice, ops) {
    if (!frame.params["victim"]) return;
    auctionAnswer(this.name, frame, choice, ops, extremisAuction);
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.master" || ctx.seat !== ctx.turnSeat) return [];
    const holder = entry.controller ?? owner.seat;
    const creditor = entry.boonCreditor;
    if (!creditor) return [];
    const holderPool = getSeat(ctx.state, holder).pool;
    if (ctx.seat === creditor) {
      // "As a MASTER PHASE ACTION, the high bidder may steal up to 2 pool
      // from you" — so it needs one left, and spending it is the latch.
      const tf = ctx.state.frames[0];
      if (tf?.kind !== "turn" || tf.masterActionsLeft <= 0) return [];
      const out: LegalOption[] = [];
      for (let n = 1; n <= Math.min(2, holderPool); n++) {
        out.push({
          id: `ability:${this.name}:${entry.card.id}:steal:${n}`,
          kind: "useAbility",
          label: `${this.name}: steal ${n} pool from ${holder} (master phase action)`,
          source: entry.card.id,
          params: { steal: String(n) },
        });
      }
      return out;
    }
    if (ctx.seat === holder) {
      // "You may burn this card by giving that Methuselah 6 pool during your
      // master phase" — not a master phase action, and never your last pool
      // (the Life Boon line).
      if (getSeat(ctx.state, creditor).ousted || holderPool <= 6) return [];
      return [
        {
          id: `ability:${this.name}:${entry.card.id}:payoff`,
          kind: "useAbility",
          label: `${this.name}: give ${creditor} 6 pool to burn it`,
          source: entry.card.id,
          params: { give: "6" },
        },
      ];
    }
    return [];
  },
  useAbility(entry, _owner, choice, ops) {
    // A SEAT card's `owner` here is the deciding seat (the high bidder, on
    // a steal), so the holder is read off the table instead.
    const holder = ops.state.seats.find((s) =>
      s.permanents.some((p) => p.card.id === entry.card.id),
    )?.id;
    const creditor = entry.boonCreditor;
    if (!holder || !creditor) return;
    if (choice.params["give"] !== undefined) {
      if (getSeat(ops.state, holder).pool <= 6) return;
      ops.emit({ type: "PoolBurned", seat: holder, amount: 6 });
      ops.emit({ type: "PoolGained", seat: creditor, amount: 6 });
      ops.burnPermanent(entry.card.id);
      return;
    }
    ops.spendMasterAction();
    const n = Math.min(Number(choice.params["steal"] ?? "0"), getSeat(ops.state, holder).pool);
    if (n > 0) {
      ops.emit({ type: "PoolBurned", seat: holder, amount: n });
      ops.emit({ type: "PoolGained", seat: creditor, amount: n });
    }
  },
};

/**
 * Hostile Takeover (100939) — "Master. Choose a vampire with capacity of 6
 * or less. Each Methuselah bids pool for control of that vampire. The
 * highest bid goes to the vampire's controller; that bidder then takes
 * control of the vampire. If the controller wins, half the winning bid
 * (rounded up) goes to the blood bank."
 *
 * "Each Methuselah" is every standing seat, the controller included, asked
 * from the one who played it: "the player who played the card conducts the
 * auction" [LSJ 19990104]. "Since the controller pays a reduce cost, they
 * can bid up to twice their current pool total, while other Methuselahs can
 * bid up to their pool total" [LSJ 19990825]. A vampire in torpor is still
 * a vampire in play. §3
 */
const hostileTakeoverAuction: AuctionRules = {
  opening: () => 1,
  most: (state, p, seat) => getSeat(state, seat).pool * (seat === p["holder"] ? 2 : 1),
  bid(state, p, seat, n) {
    const name = findMinion(state, p["target"] ?? "")?.name ?? p["target"];
    const pays = seat === p["holder"] ? Math.ceil(n / 2) : n;
    return {
      label: `Hostile Takeover: bid ${n} pool for ${name}${pays !== n ? ` (you pay ${pays})` : ""}`,
      params: { bidOn: p["target"] ?? "", pays: String(pays) },
    };
  },
  settle(ops, _cardId, p, leader, high) {
    const holder = p["holder"];
    const m = findMinion(ops.state, p["target"] ?? "");
    if (!leader || !holder || !m) return;
    // "If the controller wins, half the winning bid (rounded up) goes to
    // the blood bank" — and the vampire stays where it is.
    if (leader === holder) {
      payBid(ops, holder, null, Math.ceil(high / 2));
      return;
    }
    payBid(ops, leader, holder, high);
    takeMinionControl(ops, m.id, leader);
  },
};

const hostileTakeover: CardHandler = {
  ...compileSpec(specByName("Hostile Takeover")),
  // Aimed at a rival's vampire, it is a bid to take it.
  playEffects: () => [{ tag: "steal" }],
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    const out: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire" || capacityOf(m) > 6) continue;
        out.push({
          id: playOptionId(this.name, null, m.id, card.id),
          kind: "playCard",
          label: `${this.name} — the table bids for ${m.name}`,
          card: card.id,
          name: this.name,
          minion: null,
          mode: null,
          params: { target: m.id, auction: "control" },
        });
      }
    }
    return out;
  },
  resolve(play, ops) {
    const m = findMinion(ops.state, play.params["target"] ?? "");
    if (!m) return; // burned during the as-played window
    const order = seatsFrom(ops.state, play.seat);
    startAuction(ops, hostileTakeoverAuction, this.name, play.card.id, order, {
      target: m.id,
      holder: m.controller,
    });
  },
  choiceOptions(frame, state) {
    return auctionOptions(this.name, frame, state, hostileTakeoverAuction);
  },
  applyChoice(frame, choice, ops) {
    auctionAnswer(this.name, frame, choice, ops, hostileTakeoverAuction);
  },
};

/** "Choose a card you control": the cards in play `seat` controls — its
 *  minions, the cards on them, its own permanents, and anything it
 *  controls on another seat's minion (a master played there, p. 16). A
 *  vampire's own ability entry is the vampire, not a second card. */
function cardsControlledBy(state: GameState, seat: SeatId): Array<{ id: string; name: string }> {
  const out: Array<{ id: string; name: string }> = [];
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const p of s.permanents) {
      if ((p.controller ?? s.id) === seat) out.push({ id: p.card.id, name: p.card.name });
    }
    for (const m of s.minions) {
      if (m.controller === seat) out.push({ id: m.id, name: m.name });
      for (const a of m.attached) {
        if (a.card.id === m.id) continue;
        // A sale moves the card to the buyer's minion, so an Eye of
        // Hazimel on a ready bearer is not for sale (equipmentMovable).
        if (!equipmentMovable(m, a)) continue;
        if ((a.controller ?? m.controller) === seat) out.push({ id: a.card.id, name: a.card.name });
      }
    }
  }
  return out;
}

/** The minion a card in play is on, if it is on one. */
function bearerOf(state: GameState, cardId: CardInstanceId): MinionState | null {
  for (const s of state.seats) {
    for (const m of s.minions) {
      if (m.id !== cardId && m.attached.some((a) => a.card.id === cardId)) return m;
    }
  }
  return null;
}

/**
 * Malkavian Time Auction (101158) — "Master. Choose a card you control.
 * Starting to your left and proceeding clockwise, other Methuselahs may bid
 * pool for control of that card. Highest bidder takes control of the card.
 * You collect pool from the two highest bidders."
 *
 * "Bidding continues until noone wants to bid. You do not participate in
 * the bid" [LSJ 20030604]. The runner-up pays too, for nothing — that is
 * the card. "Requirements do not apply when taking control of a card
 * already in play" [TOM 19960226-1], and "if an equipment, retainer or
 * location on a minion changes controller, the new controller chooses a new
 * target they control for them" [LSJ 20030606]. Any other card on a minion
 * (a master) changes controller and stays where it is. A bidder may bid up
 * to their pool, the Hostile Takeover line [LSJ 19990825]. §3
 */
const timeAuctionRules: AuctionRules = {
  opening: () => 1,
  most: (state, _p, seat) => getSeat(state, seat).pool,
  bid: (_state, p, _seat, n) => ({
    label: `Malkavian Time Auction: bid ${n} pool for ${p["targetName"] ?? p["target"]}`,
    params: { bidOn: p["target"] ?? "", pays: String(n), runnerUpPays: "1" },
  }),
  settle(ops, cardId, p, leader, high, bids) {
    const seller = p["seller"];
    const target = p["target"];
    if (!leader || !seller || !target) return;
    // "You collect pool from the TWO highest bidders." Every raise tops the
    // last, so the runner-up's best bid is the highest that is not the
    // winner's.
    let runnerUp: SeatId | null = null;
    let second = 0;
    for (const [s, n] of bids) {
      if (s !== leader && n > second) {
        runnerUp = s;
        second = n;
      }
    }
    payBid(ops, leader, seller, high);
    if (runnerUp !== null) payBid(ops, runnerUp, seller, second);
    if (findMinion(ops.state, target)) {
      takeMinionControl(ops, target, leader);
      return;
    }
    const bearer = bearerOf(ops.state, target);
    ops.changePermanentControl(target, leader);
    if (!bearer) return;
    const entry = bearer.attached.find((a) => a.card.id === target);
    if (!entry) return; // the incoming copy of a unique, burned (p. 17)
    const h = ops.registry[entry.card.name];
    const possession = h?.isEquipment === true || h?.isRetainer === true || entry.tags.includes("location");
    if (!possession || bearer.controller === leader) return;
    // A possession needs a minion of its new controller to sit on. With
    // none, there is nothing to put it on, and it is burned.
    if (getSeat(ops.state, leader).minions.length === 0) {
      ops.burnPermanent(target);
      return;
    }
    ops.raiseChoice({
      seat: leader,
      cardName: "Malkavian Time Auction",
      cardId,
      key: "bearer",
      params: { target, targetName: entry.card.name },
    });
  },
};

const malkavianTimeAuction: CardHandler = {
  ...compileSpec(specByName("Malkavian Time Auction")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    // "OTHER Methuselahs may bid": a table of one has nobody to sell to.
    if (seatsFrom(ctx.state, ctx.seat).length < 2) return [];
    return cardsControlledBy(ctx.state, ctx.seat).map((c) => ({
      id: playOptionId(this.name, null, c.id, card.id),
      kind: "playCard" as const,
      label: `${this.name} — the table bids for ${c.name}`,
      card: card.id,
      name: this.name,
      minion: null,
      mode: null,
      params: { target: c.id, auction: "sale" },
    }));
  },
  resolve(play, ops) {
    const target = play.params["target"] ?? "";
    const still = cardsControlledBy(ops.state, play.seat).find((c) => c.id === target);
    if (!still) return; // gone, or no longer the player's, as it resolves
    const order = seatsFrom(ops.state, preyOf(ops.state, play.seat)).filter((s) => s !== play.seat);
    startAuction(ops, timeAuctionRules, this.name, play.card.id, order, {
      target,
      targetName: still.name,
      seller: play.seat,
    });
  },
  choiceOptions(frame, state) {
    if (frame.key === "bid") return auctionOptions(this.name, frame, state, timeAuctionRules);
    // "…the new controller chooses a new target they control for them."
    const what = frame.params["targetName"] ?? frame.params["target"];
    return getSeat(state, frame.seat).minions.map((m) => ({
      id: `choice:${this.name}:${frame.cardId}:bearer:${m.id}`,
      kind: "answerChoice" as const,
      label: `${this.name}: put ${what} on ${m.name}`,
      params: { bearer: m.id },
    }));
  },
  applyChoice(frame, choice, ops) {
    if (frame.key === "bid") {
      auctionAnswer(this.name, frame, choice, ops, timeAuctionRules);
      return;
    }
    const target = frame.params["target"] ?? "";
    const from = bearerOf(ops.state, target);
    const to = choice.params["bearer"];
    if (!from || !to || !findMinion(ops.state, to)) return;
    ops.emit({ type: "EquipmentMoved", cardId: target, from: from.id, to });
  },
};

/** "Methuselahs may be credited up to 5 pool on the bid." */
const TEMPTATION_CREDIT = 5;

/** Pay `high` with `credit` of it owed, and take the vampire. */
function settleTemptation(
  ops: EngineOps,
  target: MinionId,
  winner: SeatId,
  high: number,
  credit: number,
): void {
  payBid(ops, winner, null, high - credit);
  if (credit > 0) {
    const owed = getSeat(ops.state, winner).poolDebt ?? 0;
    ops.emit({ type: "PoolDebtChanged", seat: winner, debt: owed + credit });
  }
  takeMinionControl(ops, target, winner);
}

/**
 * Temptation of Greater Power (101955) — "Master. Requires a ready justicar.
 * Choose a vampire. Methuselahs may bid pool for control of that vampire.
 * The winner pays the bid to the blood bank and takes control. Methuselahs
 * may be credited up to 5 pool on the bid: winner pays 1 pool toward his or
 * her debt during his or her discard phase until the debt is repaid. Only 1
 * Temptation of Greater Power can be played in a game."
 *
 * Every standing seat bids, from the one who played it, the Hostile
 * Takeover order. "Credited up to 5" lets a bid run 5 past the bidder's
 * pool, and the WINNER chooses how much of it to owe: at least what their
 * pool cannot cover, at most 5. The debt is the seat's (`poolDebt`), paid in
 * the engine's discard phase, because this card is in the ash heap by then.
 * §4
 */
const temptationAuction: AuctionRules = {
  opening: () => 1,
  most: (state, _p, seat) => getSeat(state, seat).pool + TEMPTATION_CREDIT,
  bid(state, p, _seat, n) {
    const name = findMinion(state, p["target"] ?? "")?.name ?? p["target"];
    return {
      label: `Temptation of Greater Power: bid ${n} pool for ${name}`,
      params: { bidOn: p["target"] ?? "", pays: String(n) },
    };
  },
  settle(ops, cardId, p, leader, high) {
    const target = p["target"];
    if (!leader || !target || !findMinion(ops.state, target)) return;
    const pool = getSeat(ops.state, leader).pool;
    const least = Math.max(0, high - pool);
    const most = Math.min(TEMPTATION_CREDIT, high);
    if (least === most) {
      settleTemptation(ops, target, leader, high, least);
      return;
    }
    ops.raiseChoice({
      seat: leader,
      cardName: "Temptation of Greater Power",
      cardId,
      key: "credit",
      params: { target, high: String(high), least: String(least), most: String(most) },
    });
  },
};

const temptationOfGreaterPower: CardHandler = {
  ...compileSpec(specByName("Temptation of Greater Power")),
  playEffects: () => [{ tag: "steal" }],
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (!controllerMeetsRequirements(ctx.state, ctx.seat, specByName(this.name))) return [];
    const out: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire") continue;
        out.push({
          id: playOptionId(this.name, null, m.id, card.id),
          kind: "playCard",
          label: `${this.name} — the table bids for ${m.name}`,
          card: card.id,
          name: this.name,
          minion: null,
          mode: null,
          params: { target: m.id, auction: "control" },
        });
      }
    }
    return out;
  },
  resolve(play, ops) {
    const m = findMinion(ops.state, play.params["target"] ?? "");
    if (!m) return;
    const order = seatsFrom(ops.state, play.seat);
    startAuction(ops, temptationAuction, this.name, play.card.id, order, { target: m.id });
  },
  choiceOptions(frame, state) {
    if (frame.key === "bid") return auctionOptions(this.name, frame, state, temptationAuction);
    const high = Number(frame.params["high"] ?? "0");
    const least = Number(frame.params["least"] ?? "0");
    const most = Number(frame.params["most"] ?? "0");
    // Most credit first: owing later is pool kept now.
    const out: LegalOption[] = [];
    for (let c = most; c >= least; c--) {
      out.push({
        id: `choice:${this.name}:${frame.cardId}:credit:${c}`,
        kind: "answerChoice",
        label: `${this.name}: pay ${high - c} pool now and owe ${c}`,
        params: { credit: String(c) },
      });
    }
    return out;
  },
  applyChoice(frame, choice, ops) {
    if (frame.key === "bid") {
      auctionAnswer(this.name, frame, choice, ops, temptationAuction);
      return;
    }
    const target = frame.params["target"] ?? "";
    if (!findMinion(ops.state, target)) return;
    const credit = Number(choice.params["credit"] ?? frame.params["least"] ?? "0");
    settleTemptation(ops, target, frame.seat, Number(frame.params["high"] ?? "0"), credit);
  },
};

/**
 * "…any ready minion you control who meets the requirements of the card" —
 * the minions Repo Man's vehicle may go on. The equip gates the vehicle
 * would face from the hand (`playFromHandChoices`): requirements, own-copy
 * uniqueness, one vehicle per minion, and a minion that cannot have
 * equipment. docs/equip-unlocks-design.md §5
 */
function repoManBearers(
  state: GameState,
  registry: HandlerRegistry,
  seatId: SeatId,
  cardName: string,
): MinionState[] {
  const h = registry[cardName];
  if (!h) return [];
  if (h.isUnique && seatControlsCopy(state, seatId, cardName)) return [];
  return getSeat(state, seatId).minions.filter(
    (m) =>
      isReady(m) &&
      !cannotBeEquipped(m, "equipment") &&
      !m.attached.some((p) => p.tags.includes("vehicle")) &&
      (h.modesPlayableBy?.(m) ?? []).length > 0,
  );
}

/**
 * Repo Man (101605): "Repo Man can retrieve the first vehicle you find in
 * your library as a +2 stealth action. You then place the vehicle on any
 * ready minion you control who meets the requirements of the card (pay cost
 * to equip as normal). If none of your ready minions meet the requirements
 * of the card, the card is burned without cost. Shuffle afterward."
 *
 * Vast Wealth's search with the bearer CHOSEN instead of fixed. "The first
 * vehicle you find" is the first one, whoever can use it — the card's own
 * fallback ("burned without cost") is the case where nobody can. Paying is
 * not optional, even when it ousts [RTR 19941109] [RTR 20010710].
 * docs/equip-unlocks-design.md §5
 */
const repoManBase = compileSpec(specByName("Repo Man"));
const repoMan: CardHandler = {
  ...repoManBase,
  actionOptions(entry, owner, ctx) {
    const base = repoManBase.actionOptions?.(entry, owner, ctx) ?? [];
    if (ctx.window !== "turn.minion") return base;
    // The ally himself, for the Methuselah who controls him (p. 16).
    if (owner.minion === null || ctx.seat !== owner.seat) return base;
    const m = findMinion(ctx.state, owner.minion);
    if (!m || !canAct(m)) return base;
    if (entry.grantedActionUses?.some((u) => u.minion === m.id && u.key === "repo")) {
      return base;
    }
    return [
      ...base,
      {
        id: `act:${this.name}:${entry.card.id}:repo:${m.id}`,
        kind: "useEntryAction",
        label: `${m.name}: retrieve the first vehicle in your library`,
        source: entry.card.id,
        minion: m.id,
        params: {},
      },
    ];
  },
  useActionOption(entry, owner, choice, ops) {
    if (!choice.id.includes(":repo:")) {
      repoManBase.useActionOption?.(entry, owner, choice, ops);
      return;
    }
    ops.announceEntryAction(entry, choice.minion, { effect: { key: "repo" }, stealth: 2 });
  },
  resolveGrantedAction(entry, af, ops) {
    if (af.grantedEffect?.key !== "repo") {
      repoManBase.resolveGrantedAction?.(entry, af, ops);
      return;
    }
    const seat = getSeat(ops.state, af.actingSeat);
    const vehicle = seat.library.find((c) =>
      (ops.registry[c.name]?.permanentTags ?? []).includes("vehicle"),
    );
    if (vehicle && repoManBearers(ops.state, ops.registry, seat.id, vehicle.name).length > 0) {
      // Shuffled once the vehicle is placed, in `applyChoice`.
      ops.raiseChoice({
        seat: seat.id,
        cardName: this.name,
        cardId: entry.card.id,
        key: "bearer",
        params: { vehicle: vehicle.id, vehicleName: vehicle.name },
      });
      return;
    }
    // "…the card is burned without cost." Burning is what sends it to the
    // ash heap (p. 16), so the library-burn event carries it there.
    if (vehicle) {
      ops.emit({ type: "LibraryTopBurned", seat: seat.id, cardId: vehicle.id, name: vehicle.name });
    }
    ops.shuffleLibrary(seat.id);
  },
  choiceOptions(frame, state, registry) {
    if (frame.key !== "bearer") return repoManBase.choiceOptions?.(frame, state, registry) ?? [];
    const name = frame.params["vehicleName"] ?? "";
    const bearers = repoManBearers(state, registry, frame.seat, name);
    // Total: should every bearer have gone in the meantime, the card's own
    // fallback is the one answer left.
    if (bearers.length === 0) {
      return [
        {
          id: `choice:${this.name}:${frame.cardId}:bearer:none`,
          kind: "answerChoice" as const,
          label: `${this.name}: burn ${name} (no minion can take it)`,
          params: { bearer: "" },
        },
      ];
    }
    return bearers.map((m) => ({
      id: `choice:${this.name}:${frame.cardId}:bearer:${m.id}`,
      kind: "answerChoice" as const,
      label: `${this.name}: put ${name} on ${m.name}`,
      params: { bearer: m.id },
    }));
  },
  applyChoice(frame, choice, ops) {
    if (frame.key !== "bearer") {
      repoManBase.applyChoice?.(frame, choice, ops);
      return;
    }
    const seat = getSeat(ops.state, frame.seat);
    const vehicle = seat.library.find((c) => c.id === frame.params["vehicle"]);
    const bearer = findMinion(ops.state, choice.params["bearer"] ?? "");
    if (vehicle && bearer) {
      // "…pay cost to equip as normal" — priced and paid by the one
      // put-in-play path, which is also what makes a pool cost oust.
      const h = ops.registry[vehicle.name];
      const mode = (h?.modesPlayableBy?.(bearer) ?? [null])[0] ?? null;
      ops.playCardFromHand({
        cardId: vehicle.id,
        seat: seat.id,
        minion: bearer.id,
        mode,
        from: { zone: "library" },
      });
    } else if (vehicle) {
      ops.emit({ type: "LibraryTopBurned", seat: seat.id, cardId: vehicle.id, name: vehicle.name });
    }
    ops.shuffleLibrary(seat.id);
  },
};

/** Club Zombie (100367) — the compiled location (its lock is a
 *  `lockGrant`) plus "if Club Zombie is unlocked at the start of your turn,
 *  a ready vampire you control gains 1 blood during your unlock phase".
 *  The sweep records `unlockedAtTurnStart` before it unlocks anything; the
 *  gain is mandatory, so it is a choice frame, not an ability.
 *  docs/master-intercept-design.md §3 */
const clubZombie: CardHandler = {
  ...compileSpec(specByName("Club Zombie")),
  onControllerUnlock(entry, owner, ops) {
    if (!entry.unlockedAtTurnStart) return;
    const any = getSeat(ops.state, owner.seat).minions.some(
      (m) => m.kind === "vampire" && isReady(m),
    );
    if (!any) return;
    ops.raiseChoice({
      seat: owner.seat,
      cardName: "Club Zombie",
      cardId: entry.card.id,
      key: "gainBlood",
    });
  },
  choiceOptions(frame, state) {
    return getSeat(state, frame.seat)
      .minions.filter((m) => m.kind === "vampire" && isReady(m))
      .map((m) => ({
        id: `choice:Club Zombie:${frame.cardId}:gainBlood:${m.id}`,
        kind: "answerChoice" as const,
        label: `Club Zombie: ${m.name} gains 1 blood`,
        params: { minion: m.id },
      }));
  },
  applyChoice(_frame, choice, ops) {
    const m = findMinion(ops.state, choice.params["minion"] ?? "");
    if (m && isReady(m)) ops.emit({ type: "BloodGained", minion: m.id, amount: 1 });
  },
};

/**
 * Guard Duty (100864) — the compiled action (+2 stealth, attaches to the
 * acting minion) plus "choose a location" on success, recorded as
 * `entry.chosenCard`, and the block: "if the chosen location is the target
 * of a directed action (and you control the location), this minion can
 * burn 1 blood or burn this card to unlock and attempt to block with +1
 * intercept". Any location may be chosen; control is asked when the block
 * is offered, so a location stolen later still answers to it once won back.
 * docs/master-intercept-design.md §4
 */
const guardDutyCompiled = compileSpec(specByName("Guard Duty"));
const guardDuty: CardHandler = {
  ...guardDutyCompiled,
  resolveCardAction(af, ops) {
    guardDutyCompiled.resolveCardAction?.(af, ops);
    const cardId = af.card?.instance.id;
    if (!cardId || locationsInPlay(ops.state).length === 0) return;
    ops.raiseChoice({ seat: af.actingSeat, cardName: "Guard Duty", cardId, key: "chooseLocation" });
  },
  choiceOptions(frame, state) {
    return locationsInPlay(state).map(({ entry, controller }) => ({
      id: `choice:Guard Duty:${frame.cardId}:chooseLocation:${entry.card.id}`,
      kind: "answerChoice" as const,
      label: `Guard Duty: guard ${entry.card.name} (${controller})`,
      params: { location: entry.card.id },
    }));
  },
  applyChoice(frame, choice, ops) {
    const location = choice.params["location"];
    const entry = ops.state.seats
      .flatMap((s) => s.minions.flatMap((m) => m.attached))
      .find((p) => p.card.id === frame.cardId);
    if (entry && location) entry.chosenCard = location;
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.effects" || !owner.minion) return [];
    const af = ctx.action;
    if (!af || af.step !== "A" || ctx.blockAttempt || af.pendingAutoBlock) return [];
    if (!af.directed || !entry.chosenCard || af.targetPermanent !== entry.chosenCard) return [];
    const m = findMinion(ctx.state, owner.minion);
    if (!m || ctx.seat !== m.controller) return [];
    const loc = locationsInPlay(ctx.state).find((l) => l.entry.card.id === entry.chosenCard);
    if (!loc || loc.controller !== m.controller) return [];
    if (!canForceBlock(ctx, af, m.controller, m)) return [];
    const out: LegalOption[] = [];
    if (m.blood >= 1) {
      out.push({
        id: `ability:Guard Duty:${entry.card.id}:blood`,
        kind: "useAbility",
        label: `Guard Duty: ${m.name} burns 1 blood to block (+1 intercept)`,
        source: entry.card.id,
        params: { pay: "blood" },
      });
    }
    out.push({
      id: `ability:Guard Duty:${entry.card.id}:burn`,
      kind: "useAbility",
      label: `Guard Duty: burn it so ${m.name} blocks (+1 intercept)`,
      source: entry.card.id,
      params: { pay: "card" },
    });
    return out;
  },
  useAbility(entry, owner, choice, ops) {
    if (!owner.minion) return;
    if (choice.params["pay"] === "card") {
      ops.burnPermanent(entry.card.id);
      ops.unlockAndAttemptBlock(owner.minion, { interceptBonus: 1 });
    } else {
      ops.unlockAndAttemptBlock(owner.minion, { interceptBonus: 1, bloodCost: 1 });
    }
  },
};

/** Every location in play with the Methuselah who controls it — a seat
 *  permanent's `controller` when it was stolen, its holder otherwise. */
function locationsInPlay(
  state: GameState,
): Array<{ entry: PermanentInPlay; controller: SeatId }> {
  return state.seats.flatMap((s) =>
    s.permanents
      .filter((p) => p.tags.includes("location"))
      .map((entry) => ({ entry, controller: entry.controller ?? s.id })),
  );
}

/**
 * Hide the Mind (100921) — bespoke, for the same reason Sudden Reversal
 * is: its window is inside another card's as-played period, which fits no
 * spec shape (docs/discipline-filtered-design.md §5).
 *
 *   [obf]  [COMBAT]          Cancel a combat card requiring Auspex [aus]
 *                            as it is played, and its cost is not paid.
 *   [OBF]  [ACTION MODIFIER] Cancel a reaction card requiring Auspex as
 *                            it is played, and its cost is not paid.
 *
 * Note this is NOT `modifierOrCombat`: that split asks which WINDOW a mode
 * acts in, and both of these act in `card.asPlayed`. What differs is the
 * printed type of the card each mode may cancel — hence the bracketed
 * tags, which also fix who may play each mode (a combatant for the basic,
 * the acting minion for the superior).
 */
const hideTheMind: CardHandler = {
  name: "Hide the Mind",
  bloodCost: 0,
  // Printed "Action Modifier / Combat" — stated here because this handler
  // is hand-rolled, and a card that answers no type is invisible to every
  // play-cost modifier and every card that filters by type.
  costTypes: () => ["actionModifier", "combat"],
  // Both modes cancel (docs/out-of-turn-cancels-design.md §4).
  cancelsAsPlayed: () => true,
  options(card, ctx) {
    if (ctx.window !== "card.asPlayed") return [];
    const pending = ctx.pendingCard;
    if (!pending || pending.canceled) return [];
    // "…requiring Auspex" — the enabling query, cached on the frame.
    if (!pending.requires.includes("aus")) return [];
    // Never cancel your own card, and never cancel a Hide the Mind that
    // is itself mid-play.
    if (pending.card.id === card.id) return [];

    const out: LegalOption[] = [];
    const seat = getSeat(ctx.state, ctx.seat);
    for (const m of seat.minions) {
      if (m.kind !== "vampire" || !isReady(m)) continue;
      const obf = disciplinesOf(m)["obf"];
      if (!obf) continue;
      // Basic [obf]: a combat card, cancelled by a vampire in the combat.
      const cf = ctx.combat;
      if (
        pending.isCombat &&
        cf &&
        (cf.acting === m.id || cf.opposing === m.id)
      ) {
        out.push({
          id: playOptionId(this.name, "basic", m.id, card.id),
          kind: "playCard",
          label: `Hide the Mind — cancel ${pending.card.name}`,
          card: card.id,
          name: this.name,
          minion: m.id,
          mode: "basic",
          params: {},
        });
      }
      // Superior [OBF]: a reaction card, cancelled by the acting minion —
      // the card is printed as an ACTION MODIFIER, and p. 12 makes those
      // the acting minion's to play.
      if (
        obf === "superior" &&
        pending.isReaction &&
        ctx.action &&
        ctx.action.acting === m.id
      ) {
        out.push({
          id: playOptionId(this.name, "superior", m.id, card.id),
          kind: "playCard",
          label: `Hide the Mind — cancel ${pending.card.name}`,
          card: card.id,
          name: this.name,
          minion: m.id,
          mode: "superior",
          params: {},
        });
      }
    }
    return out;
  },
  resolve(_play, ops) {
    ops.cancelPendingCard(true); // "and its cost is not paid"
  },
};

/**
 * The Barrens (100135) — bespoke: a unique location with a lock-to-use
 * ability usable at any time the controller holds the impulse
 * (ruling p. 47: "any time, including in combat").
 */
const theBarrens: CardHandler = {
  name: "The Barrens",
  // "Lock to discard a card (draw up afterward)" — a cycling engine. It
  // reaches the library, which is what `search` names here.
  playEffects: () => [{ tag: "board" }, { tag: "search" }],
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "The Barrens — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location"],
    });
  },
  abilityOptions(entry, owner, ctx) {
    if (entry.locked) return [];
    const windows = [
      "turn.master",
      "turn.minion",
      "turn.influence",
      "turn.discard",
      "action.effects",
      "combat.beforeRange",
      "combat.beforeStrikes",
      "combat.endOfRound",
    ];
    if (!windows.includes(ctx.window)) return [];
    return getSeat(ctx.state, owner.seat).hand.map(
      (c): LegalOption => ({
        id: `ability:The Barrens:${entry.card.id}:${c.id}`,
        kind: "useAbility",
        label: `The Barrens: discard ${c.name} and draw`,
        source: entry.card.id,
        params: { discard: c.id },
      }),
    );
  },
  useAbility(entry, owner, choice, ops) {
    ops.lockPermanent(entry.card.id);
    const target = choice.params["discard"];
    if (!target) throw new Error("The Barrens: no discard chosen");
    ops.discardFromHand(owner.seat, target);
  },
};

/** Shared move-blood ability for Blood Doll (master phase) and Vessel
 *  (unlock phase): "During their X phase, this vampire's controller can
 *  move 1 blood from this vampire to their pool or from their pool to
 *  this vampire" — once per phase (p. 16 "During X, do Y"). */
function bloodMoverAbility(
  cardName: string,
  window: "turn.master" | "turn.unlock",
): Pick<CardHandler, "abilityOptions" | "useAbility"> {
  return {
    abilityOptions(entry, owner, ctx) {
      if (ctx.window !== window || entry.usedThisPhase) return [];
      if (owner.minion === null) return [];
      // "Their" phase: the bearer's controller's own phase — `turn.unlock`
      // is also offered to seats other than the turn's (Homunculus), so
      // both the deciding seat and the turn must be the controller's.
      if (ctx.seat !== owner.seat || ctx.turnSeat !== owner.seat) return [];
      const seat = getSeat(ctx.state, owner.seat);
      const bearer = seat.minions.find((m) => m.id === owner.minion);
      if (!bearer) return [];
      const options: LegalOption[] = [];
      if (bearer.blood >= 1) {
        options.push({
          id: `ability:${cardName}:${entry.card.id}:toPool`,
          kind: "useAbility",
          label: `${cardName}: move 1 blood from ${bearer.name} to pool`,
          source: entry.card.id,
          params: { dir: "toPool" },
        });
      }
      // Not onto a FULL vampire: the blood would drain straight back to
      // the blood bank (p. 6), so the option would spend a pool counter
      // and the card's once-per-phase use for nothing. Found in an owner
      // playtest (docs/futile-options-design.md).
      if (seat.pool >= 1 && canGainBlood(bearer)) {
        options.push({
          id: `ability:${cardName}:${entry.card.id}:toVampire`,
          kind: "useAbility",
          label: `${cardName}: move 1 pool to ${bearer.name}`,
          source: entry.card.id,
          params: { dir: "toVampire" },
        });
      }
      return options;
    },
    useAbility(entry, owner, choice, ops) {
      if (!owner.minion) throw new Error(`${cardName}: no bearer`);
      entry.usedThisPhase = true;
      if (choice.params["dir"] === "toPool") {
        ops.emit({ type: "BloodBurned", minion: owner.minion, amount: 1 });
        ops.emit({ type: "PoolGained", seat: owner.seat, amount: 1 });
      } else {
        ops.emit({ type: "PoolBurned", seat: owner.seat, amount: 1 });
        ops.emit({ type: "BloodGained", minion: owner.minion, amount: 1 });
      }
    },
  };
}

/** Blood Doll (100199) — bespoke: attach to an own vampire; master-phase
 *  blood mover (usable the turn it is played, ruling p. 47). */
const bloodDoll: CardHandler = {
  name: "Blood Doll",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  // A hand-rolled handler has no spec to derive a summary from, so it
  // states one — the same reason these cards state their `costTypes`
  // (docs/richer-options-design.md §5). "Move 1 blood from this vampire to
  // their pool or from their pool to this vampire" is an engine in both
  // directions, which is exactly what the AI is choosing between.
  playEffects: () => [{ tag: "board" }, { tag: "poolGain", amount: 1 }, { tag: "bloodGain", amount: 1 }],
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    return getSeat(ctx.state, ctx.seat).minions.map(
      (m): LegalOption => ({
        id: playOptionId(this.name, null, m.id, card.id),
        kind: "playCard",
        label: `Blood Doll on ${m.name}`,
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: { target: m.id },
      }),
    );
  },
  resolve(play, ops) {
    const target = play.params["target"];
    if (!target) throw new Error("Blood Doll: no target");
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: target,
      statics: {},
      tags: [],
    });
  },
  ...bloodMoverAbility("Blood Doll", "turn.master"),
};

/** Vessel (102113) — bespoke: trifle; attach to any controlled vampire,
 *  optionally burning a Blood Doll in play; unlock-phase blood mover
 *  (NOT usable the turn it is played — its phase has passed). */
const vessel: CardHandler = {
  name: "Vessel",
  bloodCost: 0,
  poolCost: 1,
  isMasterCard: true,
  isTrifle: true,
  playEffects: () => [{ tag: "board" }, { tag: "poolGain", amount: 1 }, { tag: "bloodGain", amount: 1 }],
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (getSeat(ctx.state, ctx.seat).pool <= 1) return [];
    const bloodDolls: string[] = [];
    for (const s of ctx.state.seats) {
      for (const m of s.minions) {
        for (const p of m.attached) {
          if (p.card.name === "Blood Doll") bloodDolls.push(p.card.id);
        }
      }
    }
    const options: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        for (const bd of ["none", ...bloodDolls]) {
          options.push({
            id: playOptionId(this.name, null, m.id, bd, card.id),
            kind: "playCard",
            label: `Vessel on ${m.name}${bd === "none" ? "" : " (burn Blood Doll)"}`,
            card: card.id,
            name: this.name,
            minion: null,
            mode: null,
            params: { target: m.id, bd },
          });
        }
      }
    }
    return options;
  },
  resolve(play, ops) {
    const target = play.params["target"];
    if (!target) throw new Error("Vessel: no target");
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: target,
      statics: {},
      tags: [],
    });
    const bd = play.params["bd"];
    if (bd && bd !== "none") ops.burnPermanent(bd);
  },
  ...bloodMoverAbility("Vessel", "turn.unlock"),
};

/** .44 Magnum (100001) — bespoke equipment: "Strike: 2R damage, with 1
 *  optional maneuver each combat." Using the gun's maneuver commits its
 *  strike for the round (ruling p. 47). */
const magnum44: CardHandler = {
  name: ".44 Magnum",
  bloodCost: 0,
  poolCost: 2,
  isActionCard: true,
  isEquipment: true,
  permanentStatics: {},
  permanentTags: ["weapon", "gun"],
  // Declared the way every spec-compiled weapon declares it. This one is
  // hand-rolled, so it has to say so itself — and without it the flagship
  // gun was the single weapon that could not tell an agent it reaches
  // (docs/ai-combat-range-design.md §5.1). 2R: two damage, at any range.
  weaponProfile: { damage: 2, aggravated: false, ranged: true },
  options(card, ctx) {
    if (ctx.window !== "turn.minion") return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seat.pool < 2) return [];
    const options: LegalOption[] = [];
    for (const m of seat.minions) {
      if (m.inTorpor || m.locked) continue;
      if (m.playedSinceUnlock.includes(this.name)) continue;
      options.push({
        id: playOptionId(this.name, null, m.id, card.id),
        kind: "playCard",
        label: `${m.name}: equip .44 Magnum`,
        card: card.id,
        name: this.name,
        minion: m.id,
        mode: null,
        params: {},
      });
    }
    return options;
  },
  resolve(play, ops) {
    ops.announceCardAction(play, { actionKind: "cardEffect", inherentStealth: 1 });
  },
  abilityOptions(entry, owner, ctx) {
    const cf = ctx.combat;
    if (!cf || owner.minion === null) return [];
    const side =
      cf.acting === owner.minion
        ? ("acting" as const)
        : cf.opposing === owner.minion
          ? ("opposing" as const)
          : null;
    if (!side) return [];
    // "The opposing minion cannot USE EQUIPMENT" (Terror Frenzy). The
    // spec-compiled weapons get this from the compiler, which checks it
    // once before splitting on the window; this hand-rolled one had it
    // nowhere, so a disarmed bearer could still fire the gun AND take its
    // maneuver. Placed at the same point for the same reason: both the
    // maneuver and the strike are uses of the equipment
    // (docs/ledger-closeout.md §6).
    if (cf.restrict[side].equipment) return [];
    if (ctx.window === "combat.range") {
      if (cf.awaiting !== side) return [];
      if (cf.usedWeaponManeuver[side] !== null) return [];
      return [
        {
          id: `ability:.44 Magnum:${entry.card.id}:maneuver`,
          kind: "useAbility",
          label: ".44 Magnum: maneuver (commits the gun's strike)",
          source: entry.card.id,
          params: { action: "maneuver" },
        },
      ];
    }
    if (ctx.window === "combat.chooseStrike") {
      const chooser = cf.strikes.acting === null ? "acting" : "opposing";
      if (chooser !== side || cf.strikes[side] !== null) return [];
      const committed = cf.committedStrike[side];
      if (committed !== null && committed !== entry.card.id) return [];
      // "Strikes that are not hand strikes cannot be used this round"
      // (Immortal Grapple). The spec-compiled weapons get this from the
      // compiler; this hand-rolled one has to say it.
      if (cf.handStrikesOnly) return [];
      return [
        {
          id: `ability:.44 Magnum:${entry.card.id}:strike`,
          kind: "useAbility",
          label: ".44 Magnum: strike (2R damage)",
          source: entry.card.id,
          params: { action: "strike" },
        },
      ];
    }
    return [];
  },
  useAbility(entry, owner, choice, ops) {
    if (!owner.minion) throw new Error(".44 Magnum: no bearer");
    if (choice.params["action"] === "maneuver") {
      ops.useWeaponManeuver(owner.minion, entry.card.id);
    } else {
      ops.chooseWeaponStrike(owner.minion, entry.card.id, {
        name: ".44 Magnum",
        damage: 2,
        ranged: true,
      });
    }
  },
};

function specByName(name: string): CardSpec {
  const spec = cardSpecs.find((s) => s.name === name);
  if (!spec) throw new Error(`no spec named ${name}`);
  return spec;
}

/**
 * Pass Through Shadow (102279) — the compiled combat card plus what the
 * copy it leaves behind can do:
 *
 *   "After combat ends, put this card on this vampire. This vampire can
 *    BURN THIS CARD to get +1 stealth."
 *
 * The attach half is the generic `afterCombatEnds` rider; this overlay is
 * the ability the attached card then carries. Offered under the ordinary
 * p. 26 gate — stealth only when it is needed.
 */
/**
 * Shadow Cast (102280) — the compiled modifier plus what the copy it
 * leaves on the vampire can do:
 *
 *   "During an action directed at the SAME Methuselah or same set of
 *    Methuselahs, this vampire can burn this card to get +1 stealth."
 *
 * `entry.againstSeat` is the seat the placing action was directed at,
 * recorded when the card attached (docs/after-resolution-design.md §5) —
 * without it this would be a free +1 stealth on any action at all.
 */
const shadowCast: CardHandler = {
  ...compileSpec(specByName("Shadow Cast")),
  abilityOptions(entry, owner, ctx) {
    if (!entry.tags.includes("shadowCast")) return [];
    if (owner.minion === null || ctx.seat !== owner.seat) return [];
    const af = ctx.action;
    const ba = ctx.blockAttempt;
    if (!af || !ba || af.acting !== owner.minion) return [];
    // "…directed at the same Methuselah".
    if (!af.directed || af.target === null || af.target !== entry.againstSeat) return [];
    // p. 26: stealth only when it is needed.
    if (
      currentIntercept(ctx.state, af.actionId, ba.blocker) <
      currentStealth(ctx.state, af.actionId)
    ) {
      return [];
    }
    return [
      {
        id: `ability:Shadow Cast:${entry.card.id}:stealth`,
        kind: "useAbility",
        label: "Shadow Cast: burn it for +1 stealth",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    const af = ops.action();
    if (!af) return;
    ops.emit({
      type: "StealthModified",
      actionId: af.actionId,
      delta: 1,
      source: "Shadow Cast",
    });
    ops.burnPermanent(entry.card.id);
  },
};

/**
 * Shadow Cloak (102281) — the protection is a static on the attached
 * card (`untargetableExceptDiscipline`); this overlay is only the other
 * half: "during your unlock phase, burn this card."
 */
const shadowCloak: CardHandler = {
  ...compileSpec(specByName("Shadow Cloak")),
  onControllerUnlock(entry, _owner, ops) {
    if (entry.tags.includes("shadowCloak")) ops.burnPermanent(entry.card.id);
  },
};

/**
 * Fever Pitch (102321) — the copy it leaves on the vampire:
 *
 *   "This vampire can burn this card during a bleed action they perform
 *    to have a block attempt fail; the blocking minion cannot attempt to
 *    block this action again."
 *
 * The same mechanic the fail-block cluster is built on
 * (docs/fail-block-design.md), bought with the card instead of a
 * discipline.
 */
const feverPitch: CardHandler = {
  ...compileSpec(specByName("Fever Pitch")),
  abilityOptions(entry, owner, ctx) {
    if (!entry.tags.includes("feverPitch")) return [];
    if (owner.minion === null || ctx.seat !== owner.seat) return [];
    const af = ctx.action;
    const ba = ctx.blockAttempt;
    if (!af || !ba || af.acting !== owner.minion) return [];
    // "…during a bleed action THEY perform".
    if (af.actionKind !== "bleed") return [];
    return [
      {
        id: `ability:Fever Pitch:${entry.card.id}:failblock`,
        kind: "useAbility",
        label: "Fever Pitch: burn it to make that block attempt fail",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    ops.failBlockAttempt();
    ops.burnPermanent(entry.card.id);
  },
};

const passThroughShadow: CardHandler = {
  ...compileSpec(specByName("Pass Through Shadow")),
  abilityOptions(entry, owner, ctx) {
    if (!entry.tags.includes("burnForStealth")) return [];
    if (owner.minion === null || ctx.seat !== owner.seat) return [];
    const af = ctx.action;
    const ba = ctx.blockAttempt;
    if (!af || !ba || af.acting !== owner.minion) return [];
    // p. 26: only when needed — the blocker would otherwise get through.
    if (
      currentIntercept(ctx.state, af.actionId, ba.blocker) <
      currentStealth(ctx.state, af.actionId)
    ) {
      return [];
    }
    return [
      {
        id: `ability:Pass Through Shadow:${entry.card.id}:stealth`,
        kind: "useAbility",
        label: "Pass Through Shadow: burn it for +1 stealth",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    const af = ops.action();
    if (!af) return;
    ops.emit({
      type: "StealthModified",
      actionId: af.actionId,
      delta: 1,
      source: "Pass Through Shadow",
    });
    ops.burnPermanent(entry.card.id);
  },
};

/** Secure Haven (101711) — the compiled statics plus "burn this card
 *  after this minion goes to torpor", the same `onLeaveReady` clause
 *  Guardian Angel carries. */
const secureHaven: CardHandler = {
  ...compileSpec(specByName("Secure Haven")),
  onLeaveReady(entry, owner, info, ops) {
    if (info.minion === owner.minion && info.how === "torpor") {
      ops.burnPermanent(entry.card.id);
    }
  },
};

/**
 * Unlicensed Taxicab (102078) — the compiled vehicle (its conditional
 * stealth and the extra equip stealth) plus the clause that ends it:
 *
 *   "If this minion is blocked by a prince or an archbishop (DURING ANY
 *    ACTION), burn this vehicle."
 *
 * The parenthetical matters: the burn is not limited to the hunt/recruit/
 * employ actions its stealth bonus covers.
 */
const unlicensedTaxicab: CardHandler = {
  ...compileSpec(specByName("Unlicensed Taxicab")),
  onBlockDeclared(entry, owner, info, ops) {
    if (owner.minion === null || info.acting !== owner.minion) return;
    const blocker = findMinion(ops.state, info.blocker);
    if (!blocker || blocker.kind !== "vampire") return;
    if (blocker.title !== "prince" && blocker.title !== "archbishop") return;
    ops.burnPermanent(entry.card.id);
  },
};

/**
 * Guardian Angel (100866) — the compiled conditional static ("+1 intercept
 * during bleed actions directed at you") plus its two other clauses:
 *
 *   "This vampire can prevent 1 damage EACH COMBAT."
 *   "If this vampire is in torpor, burn this card."
 *
 * The prevention is War Ghoul's ability with a wider scope: War Ghoul's
 * recharges every round, this one once per combat, which is what
 * `CombatFrame.usedThisCombat` is for.
 */
const guardianAngel: CardHandler = {
  ...compileSpec(specByName("Guardian Angel")),
  abilityOptions(entry, owner, ctx) {
    if (owner.minion === null || ctx.seat !== owner.seat) return [];
    if (ctx.window !== "combat.damageResolution") return [];
    const cf = ctx.combat;
    if (!cf) return [];
    if (cf.usedThisCombat.includes(entry.card.id)) return [];
    const pd = cf.pendingDamage[0];
    if (!pd || pd.minion !== owner.minion) return [];
    return [
      {
        id: `ability:Guardian Angel:${entry.card.id}:prevent`,
        kind: "useAbility",
        label: "Guardian Angel: prevent 1 damage (once per combat)",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    if (!owner.minion) throw new Error("Guardian Angel: no bearer");
    ops.preventDamageAbility(owner.minion, entry.card.id, 1, "combat");
  },
  onLeaveReady(entry, owner, info, ops) {
    // "If this vampire is in torpor, burn this card." Fired before the
    // event, so the bearer is still where the hook can see them.
    if (info.minion === owner.minion && info.how === "torpor") {
      ops.burnPermanent(entry.card.id);
    }
  },
};

/**
 * Warsaw Station (102149) — the compiled `lockGrant` (its first clause,
 * docs/action-time-locations-design.md) plus the second:
 *
 *   "You can burn this card (EVEN IF IT IS LOCKED) to move a Nosferatu in
 *    torpor to the ready region."
 *
 * The parenthetical is the whole point of the overlay: every other
 * burn-self ability in the pool is gated on the card being unlocked, and
 * this clause exists precisely to let you cash in a location you already
 * spent this turn. It is offered in the master phase, the window a
 * Methuselah-level ability normally takes.
 */
const warsawStation: CardHandler = {
  ...compileSpec(specByName("Warsaw Station")),
  abilityOptions(entry, owner, ctx) {
    const base = compileSpec(specByName("Warsaw Station")).abilityOptions?.(entry, owner, ctx) ?? [];
    if (ctx.window !== "turn.master" || ctx.seat !== owner.seat) return base;
    const rescuable = getSeat(ctx.state, ctx.seat).minions.filter(
      (m) => m.kind === "vampire" && m.inTorpor && m.clan === "Nosferatu",
    );
    return [
      ...base,
      ...rescuable.map((m) => ({
        id: `ability:Warsaw Station:${entry.card.id}:rescue:${m.id}`,
        kind: "useAbility" as const,
        label: `Warsaw Station: burn it to bring ${m.name} out of torpor`,
        source: entry.card.id,
        params: { rescue: m.id },
      })),
    ];
  },
  useAbility(entry, owner, choice, ops) {
    const target = choice.params["rescue"];
    if (!target) {
      compileSpec(specByName("Warsaw Station")).useAbility?.(entry, owner, choice, ops);
      return;
    }
    // Burned "even if it is locked" — no unlocked check anywhere here.
    ops.emit({ type: "LeftTorpor", minion: target });
    ops.burnPermanent(entry.card.id);
  },
};

/** Double Deuce (102220) — compiled ally spec plus automatic card text:
 *  "If Double Deuce has 2 or fewer life during your unlock phase, he
 *  gains 1 life" (mandatory, no decision). */
const doubleDeuce: CardHandler = {
  ...compileSpec(specByName("Double Deuce")),
  onControllerUnlock(entry, owner, ops) {
    if (!owner.minion) return;
    const m = getMinion(ops.state, owner.minion);
    if (m.blood <= 2) {
      ops.emit({ type: "BloodGained", minion: m.id, amount: 1 });
    }
  },
};

/** 47th Street Royals (102217) — compiled ally spec plus the Methuselah
 *  ability: "You can burn 47th Street Royals to reduce a bleed against
 *  you by 3" (any time during a bleed action targeting you). */
const streetRoyals47: CardHandler = {
  ...compileSpec(specByName("47th Street Royals")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.effects") return [];
    const af = ctx.action;
    if (!af || af.actionKind !== "bleed") return [];
    if (af.target !== owner.seat || ctx.seat !== owner.seat) return [];
    if (owner.minion === null) return [];
    return [
      {
        id: `ability:47th Street Royals:${entry.card.id}:reduce`,
        kind: "useAbility",
        label: "47th Street Royals: burn to reduce the bleed by 3",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    const af = ops.action();
    if (!af) throw new Error("47th Street Royals used outside an action");
    if (!owner.minion) throw new Error("47th Street Royals: no ally");
    ops.emit({
      type: "BleedAmountModified",
      actionId: af.actionId,
      delta: -3,
      source: "47th Street Royals",
      limited: false,
    });
    // "Burn 47th Street Royals": the ally itself leaves play.
    ops.burnMinion(owner.minion);
  },
};

/** Homunculus (100932) — compiled retainer spec plus the ability:
 *  "During any Methuselah's unlock phase, the employer can burn 1 blood
 *  to unlock" — once per unlock phase (p. 16). */
const homunculus: CardHandler = {
  ...compileSpec(specByName("Homunculus")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.unlock" || entry.usedThisPhase) return [];
    if (ctx.seat !== owner.seat || owner.minion === null) return [];
    const employer = getMinion(ctx.state, owner.minion);
    if (!employer.locked || employer.inTorpor || employer.blood < 1) return [];
    return [
      {
        id: `ability:Homunculus:${entry.card.id}:unlock`,
        kind: "useAbility",
        label: `Homunculus: ${employer.name} burns 1 blood to unlock`,
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    if (!owner.minion) throw new Error("Homunculus: no employer");
    entry.usedThisPhase = true;
    ops.emit({ type: "BloodBurned", minion: owner.minion, amount: 1 });
    ops.emit({ type: "MinionUnlocked", minion: owner.minion });
  },
};

/** Freakish Conglomeration (102324) — compiled ally spec plus mandatory
 *  card text: "During your unlock phase, this ally burns 1 life." At 0
 *  the settle sweep burns it. */
const freakishConglomeration: CardHandler = {
  ...compileSpec(specByName("Freakish Conglomeration")),
  onControllerUnlock(entry, owner, ops) {
    if (!owner.minion) return;
    ops.emit({ type: "BloodBurned", minion: owner.minion, amount: 1 });
  },
};

/** War Ghoul (102144) — compiled ally spec (rush on vampires) plus:
 *  - "After this ally enters play, burn an ally or retainer you
 *    control." The victim is chosen at announcement (p. 25: all details
 *    fixed then); the entering War Ghoul itself is offered as "self" —
 *    it is an ally you control once in play. ASSUMPTION flagged to the
 *    owner: whether the Ghoul may eat itself when alternatives exist.
 *  - "It can prevent 1 damage each round of combat" (ability).
 *  - "It can lock and burn itself to burn a location, except during
 *    combat" (ability). */
const warGhoul: CardHandler = {
  ...compileSpec(specByName("War Ghoul")),

  options(card, ctx) {
    if (ctx.window !== "turn.minion") return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seat.pool < 3) return [];
    const options: LegalOption[] = [];
    // Burn candidates: own allies and retainers in play, plus the
    // entering Ghoul itself ("self").
    const burnTargets: string[] = ["self"];
    for (const m of seat.minions) {
      if (m.kind === "ally") burnTargets.push(m.id);
      for (const p of m.attached) {
        if (p.life !== undefined) burnTargets.push(p.card.id);
      }
    }
    for (const m of seat.minions) {
      if (!canAct(m)) continue;
      if (m.playedSinceUnlock.includes("War Ghoul")) continue;
      for (const burn of burnTargets) {
        options.push({
          id: playOptionId("War Ghoul", "basic", m.id, burn, card.id),
          kind: "playCard",
          label: `War Ghoul (basic) — ${m.name} → burn ${burn}`,
          card: card.id,
          name: "War Ghoul",
          minion: m.id,
          mode: "basic",
          params: { burn },
        });
      }
    }
    return options;
  },

  resolveCardAction(af, ops) {
    // Runs after the ally entered play (engine order guarantees it).
    const burn = af.card?.params["burn"];
    if (!burn) throw new Error("War Ghoul: no burn target");
    const target = burn === "self" ? af.card!.instance.id : burn;
    if (findMinion(ops.state, target)) {
      ops.burnMinion(target); // an ally
    } else {
      ops.burnPermanent(target); // a retainer entry
    }
  },

  abilityOptions(entry, owner, ctx) {
    if (owner.minion === null || ctx.seat !== owner.seat) return [];
    if (ctx.window === "combat.damageResolution") {
      const cf = ctx.combat;
      if (!cf) return [];
      if (cf.usedThisRound.includes(entry.card.id)) return [];
      const pd = cf.pendingDamage[0];
      if (!pd || pd.minion !== owner.minion) return [];
      return [
        {
          id: `ability:War Ghoul:${entry.card.id}:prevent`,
          kind: "useAbility",
          label: "War Ghoul: prevent 1 damage (once per round)",
          source: entry.card.id,
          params: { action: "prevent" },
        },
      ];
    }
    const outsideCombat = ["turn.master", "turn.minion", "turn.influence", "turn.discard", "action.effects"];
    if (!outsideCombat.includes(ctx.window) || ctx.combat) return [];
    const ghoul = getMinion(ctx.state, owner.minion);
    if (ghoul.locked || ghoul.inTorpor) return [];
    const options: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      for (const p of s.permanents) {
        if (!p.tags.includes("location")) continue;
        options.push({
          id: `ability:War Ghoul:${entry.card.id}:burnloc:${p.card.id}`,
          kind: "useAbility",
          label: `War Ghoul: lock and burn itself to burn ${p.card.name}`,
          source: entry.card.id,
          params: { action: "burnloc", location: p.card.id },
        });
      }
    }
    return options;
  },

  useAbility(entry, owner, choice, ops) {
    if (!owner.minion) throw new Error("War Ghoul: no ally");
    if (choice.params["action"] === "prevent") {
      ops.preventDamageAbility(owner.minion, entry.card.id, 1);
      return;
    }
    const loc = choice.params["location"];
    if (!loc) throw new Error("War Ghoul: no location");
    // Costs first (lock and burn itself), then the location burns.
    ops.emit({ type: "MinionLocked", minion: owner.minion });
    ops.burnMinion(owner.minion);
    ops.burnPermanent(loc);
  },
};

/** Parity Shift (101353) — compiled political action (prince/justicar
 *  required) plus bespoke terms: choose a Methuselah with more pool than
 *  you and allocate 3 of their pool among one or more OTHER Methuselahs
 *  (including you). */
const parityShiftBase = compileSpec(specByName("Parity Shift"));
const parityShift: CardHandler = {
  ...parityShiftBase,
  // "Allocate 3 of their pool among 1 or more other Methuselahs
  // (including you)" — it takes from one seat and can give to yours, so
  // it is both, and the spec's terms are bespoke.
  playEffects: () => [{ tag: "poolDrain", amount: 3 }, { tag: "poolGain" }],
  /**
   * Not offered when NO Methuselah has more pool than you.
   *
   * Owner-reported 2026-09-06: "it didn't give me a choice to allocate the
   * pool". The engine was right and silent — the card's whole content is
   * "choose a Methuselah who has MORE POOL THAN YOU DO and allocate 3 of
   * their pool", so with nobody richer there is no legal term, the terms
   * step is skipped, and the referendum passes doing nothing. Playing it
   * still costs a card, an action and the caller's lock.
   *
   * That is exactly the futile-options reading (docs/futile-options-design
   * .md): an option whose whole content cannot happen is not offered, and
   * `canGainBlood` set the precedent. It is card-specific on purpose —
   * a general "no legal terms" gate would change every terms card at once
   * and wants its own pass.
   */
  options(card, ctx) {
    const me = getSeat(ctx.state, ctx.seat);
    const richer = ctx.state.seats.some((s) => !s.ousted && s.id !== ctx.seat && s.pool > me.pool);
    if (!richer) return [];
    return parityShiftBase.options?.(card, ctx) ?? [];
  },
  referendumTerms(frame, state) {
    const standing = state.seats.filter((s) => !s.ousted);
    const caller = standing.find((s) => s.id === frame.caller);
    if (!caller) return [];
    const options: LegalOption[] = [];
    for (const victim of standing) {
      if (victim.id === frame.caller) continue;
      if (victim.pool <= caller.pool) continue;
      const recipients = standing.filter((s) => s.id !== victim.id).map((s) => s.id);
      for (const alloc of enumerateAllocations(recipients, 3, 1)) {
        const s = allocToParams(alloc);
        options.push({
          id: `terms:${victim.id}:${s}`,
          kind: "chooseTerms",
          label: `Take 3 pool from ${victim.id}: ${s}`,
          params: { victim: victim.id, alloc: s },
        });
      }
    }
    return options;
  },
  applyReferendum(frame, ops) {
    // Terms may be absent when nobody had more pool than the caller.
    const victim = frame.terms["victim"];
    const alloc = frame.terms["alloc"];
    if (!victim || !alloc) return;
    ops.emit({ type: "PoolBurned", seat: victim, amount: 3 });
    for (const [seat, x] of parseAlloc(alloc)) {
      ops.emit({ type: "PoolGained", seat, amount: x });
    }
  },
};

/** Banishment (100131) — compiled political action plus bespoke terms:
 *  choose a ready vampire younger than the acting vampire; on a pass it
 *  moves to its controller's uncontrolled region, cards and counters
 *  staying with it (blood becomes counters). */
const banishment: CardHandler = {
  ...compileSpec(specByName("Banishment")),
  referendumTerms(frame, state) {
    const announced = state.eventLog.find(
      (ev) => ev.type === "ActionAnnounced" && ev.actionId === frame.actionId,
    );
    if (!announced || announced.type !== "ActionAnnounced") return [];
    const actor = findMinion(state, announced.acting);
    if (!actor) return [];
    const options: LegalOption[] = [];
    for (const s of state.seats) {
      if (s.ousted) continue;
      for (const m of s.minions) {
        if (m.kind !== "vampire" || !isReady(m)) continue;
        if (m.capacity >= actor.capacity) continue; // "younger"
        options.push({
          id: `terms:${m.id}`,
          kind: "chooseTerms",
          label: `Banish ${m.name} (${s.id})`,
          params: { target: m.id },
        });
      }
    }
    return options;
  },
  applyReferendum(frame, ops) {
    // Terms may be absent when no younger vampire was in play.
    const target = frame.terms["target"];
    if (!target) return;
    const m = findMinion(ops.state, target);
    if (!m || !isReady(m)) return; // left play or torpored mid-referendum
    ops.emit({ type: "MovedToUncontrolled", seat: m.controller, minion: m.id });
  },
};

/**
 * Title-granting political actions (docs/politics-followups-design.md):
 * "Choose a <eligible> vampire. Successful referendum means this card is
 * put on the chosen vampire to represent the title of <title>." The card
 * is held aside until the referendum resolves (isTitleGrant) — attached +
 * title set on a pass, burned on a fail. `voteBonusClan` implements the
 * in-referendum "each <clan> gets +1 vote" rider by seeding voteGrants.
 */
function titleGrant(opts: {
  name: string;
  title: VampireTitle;
  eligible: (m: MinionState) => boolean;
  voteBonusClan?: string;
  /** "In this referendum, each ready CARDINAL gets one additional vote"
   *  (Investiture). */
  voteBonusTitle?: VampireTitle;
  restrictSect?: "camarilla" | "anarch" | "sabbat" | "independent";
  /** "CAMARILLA vampires cannot cast votes or ballots during this
   *  referendum" (Investiture) — the inverse of `restrictSect`. */
  banSect?: "camarilla" | "anarch" | "sabbat" | "independent";
}): CardHandler {
  return {
    ...compileSpec(specByName(opts.name)),
    isTitleGrant: true,
    referendumTerms(frame, state) {
      const options: LegalOption[] = [];
      for (const s of state.seats) {
        if (s.ousted) continue;
        for (const m of s.minions) {
          if (m.kind !== "vampire" || !opts.eligible(m)) continue;
          options.push({
            id: `terms:${m.id}`,
            kind: "chooseTerms",
            label: `Grant ${opts.title} to ${m.name} (${s.id})`,
            params: { target: m.id },
          });
        }
      }
      return options;
    },
    referendumSetup(frame, state) {
      // "During this referendum, non-<sect> vampires cannot cast votes."
      if (opts.restrictSect) frame.voteRestriction = { sect: opts.restrictSect };
      // Every "in this referendum" vote rider goes through the ONE helper the
      // spec-compiled cards use, so the Justicars' clan bonus and a Praxis
      // Seizure's are the same code (docs/in-this-referendum-design.md §2).
      applyReferendumRiders(frame, state, {
        ...(opts.voteBonusClan !== undefined ? { voteBonusClan: opts.voteBonusClan } : {}),
        ...(opts.voteBonusTitle !== undefined ? { voteBonusTitle: opts.voteBonusTitle } : {}),
        ...(opts.banSect !== undefined ? { voteBanSect: opts.banSect } : {}),
      });
    },
    applyReferendum(frame, ops) {
      const target = frame.terms["target"];
      const cardId = frame.cardInstanceId;
      const m = target ? findMinion(ops.state, target) : null;
      if (!m || !isReady(m) || !cardId) {
        // No valid target (none chosen, or it left play): burn the held card.
        if (cardId) ops.emit({ type: "CardBurned", cardId, name: opts.name });
        return;
      }
      ops.emit({
        type: "PermanentEnteredPlay",
        seat: m.controller,
        cardId,
        name: opts.name,
        attachedTo: m.id,
        statics: {},
        tags: [opts.name, "title"],
      });
      ops.emit({ type: "TitleGranted", minion: m.id, title: opts.title });
    },
  };
}

/**
 * One handler per clan Justicar, built from the same table as the specs
 * (docs/justicars-design.md §2). Eight cards, one shape: choose a ready
 * vampire of the clan, the title lands on a pass, and every vampire of
 * that clan votes one louder while the referendum runs.
 */
/**
 * Investiture (101003) — the Justicars' `titleGrant` shape for a Sabbat title,
 * with the two riders `titleGrant` gained for it: every ready CARDINAL votes
 * one louder, and CAMARILLA vampires may not vote at all. Both go through
 * `applyReferendumRiders`, the helper the spec-compiled cards use.
 * docs/in-this-referendum-design.md §2
 */
const investiture: CardHandler = titleGrant({
  name: "Investiture",
  title: "priscus",
  // "Choose a Sabbat vampire" — ready is re-checked when the title lands.
  eligible: (m) => m.sect === "sabbat",
  voteBonusTitle: "cardinal",
  banSect: "camarilla",
});

const JUSTICAR_HANDLERS: CardHandler[] = JUSTICAR_CLANS.map(([, clan, camarillaOnly]) =>
  titleGrant({
    name: `${clan} Justicar`,
    title: "justicar",
    // "Choose a ready CAMARILLA Lasombra" against "choose a ready
    // Tremere" — four print the sect clause and four do not.
    eligible: (m) =>
      isReady(m) && m.clan === clan && (!camarillaOnly || m.sect === "camarilla"),
    // "each ready Brujah" / "each Tremere" / "each Banu Haqim" — three
    // phrasings of one rule, since only a ready vampire casts votes.
    voteBonusClan: clan,
  }),
);

const cardinalBenediction = titleGrant({
  name: "Cardinal Benediction",
  title: "cardinal",
  eligible: (m) => isReady(m) && m.sect === "sabbat" && m.capacity >= 7,
  restrictSect: "sabbat", // "non-Sabbat vampires cannot cast votes or ballots"
});

/**
 * Dreams of the Sphinx (100588) — the first counter one-off on the Gate 8
 * substrate (docs/counters-design.md). A unique seat card: each lock adds
 * 1 counter and the card burns at 3 counters. All three lock abilities
 * are modeled — "gain 1 pool if you have the Edge" (unlock phase), "add 1
 * blood to a vampire in your uncontrolled region" (master phase), and
 * "+2 hand size until the end of the turn".
 *
 * The hand size is a grant on the TURN frame, so it lapses when the frame
 * is replaced and p. 7's discard-down runs then — which puts it after the
 * discard phase, exactly as the card's own ruling requires: "you first
 * have the option of using a discard phase action to discard a card (and
 * replace it) before decreasing your hand size back to normal by
 * discarding 2 cards" (p. 50). The card prints no timing restriction, so
 * the ability is offered wherever its controller has an impulse — their
 * own turn phases, and the action windows on anyone else's turn (the only
 * windows a non-turn seat is asked in).
 * docs/temporary-hand-size-design.md
 */
const dreamsOfTheSphinx: CardHandler = {
  name: "Dreams of the Sphinx",
  bloodCost: 0,
  poolCost: 1,
  isMasterCard: true,
  // Hand size is not in the summary vocabulary, so the two clauses that
  // are in it are what this reports.
  playEffects: () => [{ tag: "board" }, { tag: "poolGain", amount: 1 }, { tag: "bloodGain", amount: 1 }],
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Dreams of the Sphinx — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location"],
      counters: 0,
    });
  },
  abilityOptions(entry, owner, ctx) {
    if (entry.locked || ctx.seat !== owner.seat) return [];
    const opts: LegalOption[] = [];
    // "Lock during your unlock phase to gain 1 pool if you have the Edge."
    if (
      ctx.window === "turn.unlock" &&
      ctx.turnSeat === owner.seat &&
      ctx.state.edge === owner.seat
    ) {
      opts.push({
        id: `ability:Dreams of the Sphinx:${entry.card.id}:pool`,
        kind: "useAbility",
        label: "Dreams of the Sphinx: lock to gain 1 pool (Edge)",
        source: entry.card.id,
        params: { do: "pool" },
      });
    }
    // "Lock to add 1 blood to a vampire in your uncontrolled region."
    if (ctx.window === "turn.master") {
      for (const u of getSeat(ctx.state, owner.seat).uncontrolled) {
        opts.push({
          id: `ability:Dreams of the Sphinx:${entry.card.id}:blood:${u.card.id}`,
          kind: "useAbility",
          label: `Dreams of the Sphinx: lock to add 1 blood to ${u.card.name}`,
          source: entry.card.id,
          params: { do: "blood", target: u.card.id },
        });
      }
    }
    // "Lock to get +2 hand size until the end of the turn." No printed
    // timing restriction, so it is offered in every window this seat has
    // an impulse in: their own turn phases, plus the action windows,
    // which are the only ones a NON-turn seat is asked in (the Szczecin
    // lesson) — locking it during a predator's turn to dig for a reaction
    // is a real play.
    if (
      ctx.window === "turn.master" ||
      ctx.window === "turn.minion" ||
      ctx.window === "turn.discard" ||
      ctx.window === "action.announce" ||
      ctx.window === "action.effects"
    ) {
      opts.push({
        id: `ability:Dreams of the Sphinx:${entry.card.id}:hand`,
        kind: "useAbility",
        label: "Dreams of the Sphinx: lock for +2 hand size until end of turn",
        source: entry.card.id,
        params: { do: "hand" },
      });
    }
    return opts;
  },
  useAbility(entry, owner, choice, ops) {
    ops.lockPermanent(entry.card.id);
    if (choice.params["do"] === "pool") {
      ops.emit({ type: "PoolGained", seat: owner.seat, amount: 1 });
    } else if (choice.params["do"] === "hand") {
      ops.addHandSizeBonus({
        seat: owner.seat,
        amount: 2,
        scope: "turn",
        cardName: "Dreams of the Sphinx",
        cardId: entry.card.id,
      });
    } else {
      const target = choice.params["target"];
      if (!target) throw new Error("Dreams of the Sphinx: no uncontrolled target");
      ops.emit({ type: "UncontrolledBloodAdded", seat: owner.seat, minion: target, amount: 1 });
    }
    // "Add 1 counter each time you lock it. Burn this card if it has 3."
    ops.addCounters(entry.card.id, 1);
    if ((entry.counters ?? 0) >= 3) ops.burnPermanent(entry.card.id);
  },
};

/** Dogged Pursuit (102353) — compiled reaction plus the attached-card
 *  ability from its superior: once attached (the vampire did not block),
 *  "this vampire can burn this card to get +1 intercept" during a later
 *  block attempt where it is the blocker and intercept is needed. */
const doggedPursuit: CardHandler = {
  ...compileSpec(specByName("Dogged Pursuit")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.effects" || owner.minion === null) return [];
    const ba = ctx.blockAttempt;
    const af = ctx.action;
    if (!ba || !af || ba.blocker !== owner.minion || ctx.seat !== owner.seat) return [];
    // "when needed": the block would otherwise fall short of the stealth.
    if (
      currentIntercept(ctx.state, af.actionId, ba.blocker) >=
      currentStealth(ctx.state, af.actionId)
    ) {
      return [];
    }
    return [
      {
        id: `ability:Dogged Pursuit:${entry.card.id}:intercept`,
        kind: "useAbility",
        label: "Dogged Pursuit: burn for +1 intercept",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    const af = ops.action();
    if (!af || owner.minion === null) return;
    ops.emit({
      type: "InterceptModified",
      actionId: af.actionId,
      minion: owner.minion,
      delta: 1,
      source: "Dogged Pursuit",
    });
    ops.burnPermanent(entry.card.id);
  },
};

/**
 * Organized Resistance (102230) — bespoke: a locked baron's reaction whose
 * effect targets a *different* Anarch you control. Two uses: give the
 * currently-blocking Anarch +1 intercept (when needed), or unlock a locked
 * Anarch you control so it force-blocks with +1 intercept.
 */
const organizedResistance: CardHandler = {
  name: "Organized Resistance",
  bloodCost: 0,
  // Printed Reaction; hand-rolled, so it must say so itself. This also
  // makes "reaction cards cost +1" (Unleashing the Bestial Soul) reach it.
  isReactionCard: true,
  options(card, ctx) {
    const af = ctx.action;
    if (ctx.window !== "action.effects" || !af || ctx.seat === af.actingSeat) return [];
    const seat = getSeat(ctx.state, ctx.seat);
    // "Usable by a locked baron" — the baron reacts while locked.
    const baron = seat.minions.find(
      (m) => m.kind === "vampire" && m.title === "baron" && isReady(m) && m.locked,
    );
    if (!baron) return [];
    if (af.played.some((p) => p.minion === baron.id && p.card === "Organized Resistance")) {
      return [];
    }
    const mk = (params: Record<string, string>, label: string): LegalOption => ({
      id: playOptionId("Organized Resistance", "basic", baron.id, ...Object.values(params), card.id),
      kind: "playCard",
      label: `Organized Resistance — ${label}`,
      card: card.id,
      name: "Organized Resistance",
      minion: baron.id,
      mode: "basic",
      params,
    });
    const opts: LegalOption[] = [];
    // Use 1: +1 intercept to the currently-blocking Anarch you control.
    const ba = ctx.blockAttempt;
    if (ba && ba.blockerSeat === ctx.seat) {
      // A minion can leave play at any point, so the blocker is read with
      // `findMinion` — an ALLY that paid its last life is gone while its
      // block attempt is still on the stack, and an option enumerator that
      // throws surfaces as a game nobody can answer.
      const blocker = findMinion(ctx.state, ba.blocker);
      if (
        blocker &&
        blocker.sect === "anarch" &&
        currentIntercept(ctx.state, af.actionId, ba.blocker) <
          currentStealth(ctx.state, af.actionId)
      ) {
        opts.push(mk({ use: "intercept", target: ba.blocker }, `+1 intercept to ${blocker.name}`));
      }
    }
    // Use 2: unlock a locked Anarch you control → force-block with +1.
    if (af.step === "A" && !ba && blockEligibleSeats(ctx.state, af).includes(ctx.seat)) {
      for (const m of seat.minions) {
        if (m.kind === "vampire" && m.sect === "anarch" && isReady(m) && m.locked) {
          opts.push(mk({ use: "unlock", target: m.id }, `unlock ${m.name} to block (+1 intercept)`));
        }
      }
    }
    return opts;
  },
  resolve(play, ops) {
    const af = ops.action();
    if (!af) return;
    const target = play.params["target"];
    if (!target) return;
    if (play.params["use"] === "intercept") {
      ops.emit({
        type: "InterceptModified",
        actionId: af.actionId,
        minion: target,
        delta: 1,
        source: "Organized Resistance",
      });
    } else {
      ops.unlockAndAttemptBlock(target, { interceptBonus: 1 });
    }
  },
};

/** Melange (101195) — compiled reaction plus the attached-card ability:
 *  once attached (on a successful block) as a seat-level permanent of the
 *  Melange controller tagged with the acting minion, "during a bleed
 *  against the controller of the attached minion, burn this card for +1
 *  bleed".
 *
 *  Modelled seat-level rather than on the opponent's minion so that "you
 *  still control this card" holds (p. 16). The cost of that trick was
 *  that the card outlived its bearer — p. 16 is explicit that when a
 *  minion leaves play "any counters or other cards on it are burned", and
 *  a seat-level permanent is in nobody's `attached` array to be swept.
 *  `onLeaveReady` closes it: the hook is broadcast to EVERY seat's cards,
 *  which is what lets a card held by one Methuselah watch another's
 *  minion (docs/ledger-closeout.md §7).
 *
 *  TORPOR is deliberately not a trigger. A vampire in torpor has not left
 *  play — equipment and attachments stay with them (p. 34) — so only
 *  "burned" and "removed" take the card. */
const melange: CardHandler = {
  ...compileSpec(specByName("Melange")),
  onLeaveReady(entry, _owner, info, ops) {
    if (info.how === "torpor") return;
    const tag = entry.tags.find((t) => t.startsWith("melangeOn:"));
    if (!tag || tag.slice("melangeOn:".length) !== info.minion) return;
    ops.burnPermanent(entry.card.id);
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.effects" || ctx.seat !== owner.seat) return [];
    const af = ctx.action;
    if (!af || af.actionKind !== "bleed") return [];
    const tag = entry.tags.find((t) => t.startsWith("melangeOn:"));
    if (!tag) return [];
    const on = findMinion(ctx.state, tag.slice("melangeOn:".length));
    if (!on || af.target !== on.controller) return [];
    return [
      {
        id: `ability:Melange:${entry.card.id}:bleed`,
        kind: "useAbility",
        label: "Melange: burn for +1 bleed",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    const af = ops.action();
    if (!af) return;
    ops.emit({
      type: "BleedAmountModified",
      actionId: af.actionId,
      delta: 1,
      source: "Melange",
      limited: false,
    });
    ops.burnPermanent(entry.card.id);
  },
};

/**
 * Powerbase: Madrid (101437) — bespoke counter location. Accumulate: once
 * per unlock phase, if it has 3 or fewer counters, add 1. Spend: lock it
 * during any referendum's polling step to grant your seat +1 vote per
 * counter (needs a titled Sabbat vampire you control as the recipient).
 *
 * "Vampires controlled by other Methuselahs can burn all the counters from
 * this card as a Ⓓ action" was a recorded deviation until 2026-09-02. It is
 * `vulnerableTo` with the new `burnCounters` outcome — the card survives,
 * its counters do not — grafted from a LOCAL spec clause rather than by
 * rewriting a working card onto a full spec (docs/unlock-tolls-design.md §5).
 */
const madridVulnerable = vulnerableGrant({
  krcgId: 101437,
  name: "Powerbase: Madrid",
  cardType: "master",
  bloodCost: 0,
  poolCost: 1,
  usable: [],
  modes: [],
  permanent: {
    where: "seat",
    statics: {},
    vulnerableTo: {
      who: { kind: "vampire", othersOnly: true },
      outcome: "burnCounters",
    },
  },
});

const powerbaseMadrid: CardHandler = {
  ...madridVulnerable,
  name: "Powerbase: Madrid",
  bloodCost: 0,
  poolCost: 1,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    if (getSeat(ctx.state, ctx.seat).pool <= 1) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Powerbase: Madrid — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location"],
      counters: 0,
    });
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.seat !== owner.seat) return [];
    const counters = entry.counters ?? 0;
    const opts: LegalOption[] = [];
    // "If 3 or fewer counters during your unlock phase, you can add 1."
    if (
      ctx.window === "turn.unlock" &&
      ctx.turnSeat === owner.seat &&
      !entry.usedThisPhase &&
      counters <= 3
    ) {
      opts.push({
        id: `ability:Powerbase: Madrid:${entry.card.id}:add`,
        kind: "useAbility",
        label: "Powerbase: Madrid: add 1 counter",
        source: entry.card.id,
        params: { do: "add" },
      });
    }
    // "Lock … to give A TITLED SABBAT VAMPIRE +1 vote for each counter" —
    // no "you control", so any controller's (card text wins, p. 16), and
    // the votes are that vampire's, cast by its controller with its group.
    // This handler used to require your own and credit your seat.
    // docs/vampire-votes-design.md §3
    if (ctx.window === "referendum.polling" && !entry.locked && counters > 0) {
      for (const s of ctx.state.seats) {
        if (s.ousted) continue;
        for (const m of s.minions) {
          if (m.kind !== "vampire" || m.sect !== "sabbat" || m.title === null || !isReady(m)) {
            continue;
          }
          opts.push({
            id: `ability:Powerbase: Madrid:${entry.card.id}:votes:${m.id}`,
            kind: "useAbility",
            label: `Powerbase: Madrid: lock to give ${m.name} +${counters} votes`,
            source: entry.card.id,
            params: { do: "votes", minion: m.id },
          });
        }
      }
    }
    return opts;
  },
  useAbility(entry, owner, choice, ops) {
    if (choice.params["do"] === "add") {
      entry.usedThisPhase = true;
      ops.addCounters(entry.card.id, 1);
    } else {
      ops.lockPermanent(entry.card.id);
      const m = findMinion(ops.state, choice.params["minion"] ?? "");
      if (m) ops.grantVotes({ minion: m.id }, entry.counters ?? 0);
    }
  },
};

/**
 * On the Qui Vive (101321) — the compiled wake, plus the ally rider that
 * was a standing deviation until "does not unlock as normal" existed: "if
 * this minion is an ally, they do not unlock as normal during their next
 * unlock phase" (the one-shot form, MinionState.skipNextUnlock).
 */
const onTheQuiVive: CardHandler = {
  ...compileSpec(specByName("On the Qui Vive")),
  resolve(play, ops) {
    compileSpec(specByName("On the Qui Vive")).resolve(play, ops);
    if (!play.minion) return;
    const m = findMinion(ops.state, play.minion);
    if (m?.kind === "ally") m.skipNextUnlock = true;
  },
};

/**
 * Aranthebes, The Immortal (100079) — three clauses over pieces built for
 * it: "you can lock Aranthebes to give a minion controlled by your
 * predator -1 stealth" (a lock ability inside the action, only when
 * stealth is what matters — p. 26's "only when needed"); "while Aranthebes
 * is unlocked, vampires with capacity 4 or less get -1 bleed against you"
 * (an aura with `requiresUnlocked` + `maxCapacity` +
 * `bleedAgainstController`); and the shuffle-into-library outcome on its
 * burn clause.
 */
const aranthebes: CardHandler = {
  ...compileSpec(specByName("Aranthebes, The Immortal")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.effects" || ctx.seat !== owner.seat) return [];
    if (entry.locked) return [];
    const af = ctx.action;
    if (!af || af.step !== "A") return [];
    // "A minion controlled by your predator" — the acting minion has to be
    // one of them.
    const actor = findMinion(ctx.state, af.acting);
    if (!actor || actor.controller !== predatorOf(ctx.state, owner.seat)) return [];
    return [
      {
        id: `ability:Aranthebes, The Immortal:${entry.card.id}:stealth`,
        kind: "useAbility",
        label: `Aranthebes: lock to give ${actor.name} -1 stealth`,
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    const af = ops.action();
    if (!af) return;
    ops.lockPermanent(entry.card.id);
    ops.emit({
      type: "StealthModified",
      actionId: af.actionId,
      delta: -1,
      source: "Aranthebes, The Immortal",
    });
  },
};

/**
 * Toreador Grand Ball (101989) — "choose two ready Toreador you control,
 * put this card in play, and lock one of the two. The locked Toreador does
 * not unlock as normal. The other Toreador's non-bleed actions cannot be
 * blocked." Both clauses ride mechanisms built for the pair:
 * `entry.preventsUnlock` (the persistent half of "does not unlock as
 * normal" — the one-shot half is `MinionState.skipNextUnlock`, for Stolen
 * Police Cruiser and On the Qui Vive) and `entry.unblockable`. The two
 * Toreador are picked at play, as ordered pairs (which one gets locked is
 * part of the choice).
 */
const toreadorGrandBall: CardHandler = {
  ...compileSpec(specByName("Toreador Grand Ball")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seat.pool <= 1) return [];
    const toreador = seat.minions.filter(
      (m) => m.kind === "vampire" && m.clan === "Toreador" && isReady(m),
    );
    const opts: LegalOption[] = [];
    for (const locked of toreador) {
      for (const other of toreador) {
        if (locked.id === other.id) continue;
        opts.push({
          id: playOptionId("Toreador Grand Ball", null, locked.id, other.id, card.id),
          kind: "playCard",
          label: `Toreador Grand Ball — lock ${locked.name}, free ${other.name}`,
          card: card.id,
          name: "Toreador Grand Ball",
          minion: null,
          mode: null,
          params: { locked: locked.id, other: other.id },
        });
      }
    }
    return opts;
  },
  resolve(play, ops) {
    const locked = play.params["locked"];
    const other = play.params["other"];
    if (!locked || !other) throw new Error("Toreador Grand Ball: no pair chosen");
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: [],
      preventsUnlock: locked,
      unblockable: { minion: other, exceptBleed: true },
    });
    ops.emit({ type: "MinionLocked", minion: locked });
  },
};

/**
 * Brujah Debate (100260) — a global aura ("Brujah get +1 strength and 1
 * optional maneuver each combat", any Methuselah's Brujah, so it cuts both
 * ways) plus the automatic clause "during each Methuselah's master phase,
 * that Methuselah locks one of the oldest Brujah they control (if any)".
 * The lock is automatic when the oldest is unique and a ChoiceFrame when
 * several tie, since the card lets that Methuselah pick which.
 */
/**
 * Telepathic Vote Counting's inferior returns the calling card to its
 * owner's hand, which puts that hand one over its size. "(Discard down
 * afterward)" is p. 7's standing rule spelled out on the card, and the
 * choice belongs to the OWNER — who is the referendum's caller, not
 * necessarily the Methuselah who played the cancel.
 *
 * `replace: false`: a forced discard-down is not a play, so nothing is
 * drawn back (p. 7).
 */
const telepathicVoteCounting: CardHandler = {
  ...compileSpec(specByName("Telepathic Vote Counting")),
  choiceOptions(frame, state) {
    if (frame.key !== "discardDown") return [];
    return getSeat(state, frame.seat).hand.map((c) => ({
      id: `choice:Telepathic Vote Counting:${frame.cardId}:discardDown:${c.id}`,
      kind: "answerChoice" as const,
      label: `Discard down: ${c.name}`,
      params: { card: c.id },
    }));
  },
  applyChoice(frame, choice, ops) {
    const card = choice.params["card"];
    if (card) ops.discardFromHand(frame.seat, card, false);
  },
};

/**
 * Yoruba Shrine (102201) — "Unique location. If a ready Assamite you
 * control is the target of a directed action or is chosen by the acting
 * Methuselah in the terms of a referendum, you can lock this location to
 * unlock the acting minion and have the action or referendum fail. Only
 * usable as the directed action is announced or during the polling step of
 * the referendum before votes and ballots are cast."
 *
 * **"Assamite" is not a clan the engine knows.** `MinionState.clan` holds
 * REGISTRY names, so this is **Banu Haqim** — the exact bug that hit
 * Priority Contract, which filtered the legacy name and so matched no
 * imported vampire. `tests/cards/clan-vocabulary.test.ts` guards it.
 *
 * Note the card unlocks the ACTING minion: it undoes the lock the
 * announcement imposed, so the thwarted actor is free to act again.
 * docs/abstain-gate-design.md §6
 */
const yorubaShrine: CardHandler = {
  ...compileSpec(specByName("Yoruba Shrine")),
  abilityOptions(entry, owner, ctx) {
    if (entry.locked) return [];
    const mine = getSeat(ctx.state, owner.seat).minions.filter(
      (m) => m.kind === "vampire" && m.clan === "Banu Haqim" && isReady(m),
    );
    if (mine.length === 0) return [];
    const opt = (label: string): LegalOption[] => [
      {
        id: `ability:Yoruba Shrine:${entry.card.id}:cancel`,
        kind: "useAbility",
        label: `Yoruba Shrine: ${label}`,
        source: entry.card.id,
        params: {},
      },
    ];

    // "…during the polling step of the referendum before votes and
    // ballots are cast."
    if (ctx.window === "referendum.polling") {
      const ref = ctx.referendum;
      if (!ref || !referendumOpenToPlay(ref, { beforeVotes: true })) return [];
      // "…chosen by the acting Methuselah in the terms". Terms are stored
      // as strings; a minion-choosing referendum (Expulsion) lists ids.
      const chosen = Object.values(ref.terms).flatMap((v) => v.split(","));
      if (!mine.some((m) => chosen.includes(m.id))) return [];
      return opt("fail the referendum");
    }

    // "Only usable as the directed action is announced" — read the way
    // `onlyAsAnnounced` is: state A, with no block attempt underway.
    if (ctx.window !== "action.effects") return [];
    const af = ctx.action;
    if (!af || af.step !== "A" || ctx.inBlockAttempt) return [];
    if (!af.directed || !af.targetMinion) return [];
    if (!mine.some((m) => m.id === af.targetMinion)) return [];
    return opt("fail the action");
  },
  useAbility(entry, _owner, _choice, ops) {
    ops.lockPermanent(entry.card.id);
    // "…unlock the acting minion" in the polling step: the political action
    // resolved and left the stack before the referendum was called, so no
    // action frame is there to find — the acting minion is the vampire
    // calling the referendum. Read off the action frame alone, a referendum
    // failed and its caller stayed locked.
    const top = ops.state.frames[ops.state.frames.length - 1];
    if (top && top.kind === "referendum") {
      if (top.callingMinion && findMinion(ops.state, top.callingMinion)) {
        ops.emit({ type: "MinionUnlocked", minion: top.callingMinion });
      }
      ops.failReferendum();
      return;
    }
    const af = ops.state.frames.find((f) => f.kind === "action");
    if (af && af.kind === "action") {
      // "…unlock the acting minion": the announcement's lock is undone.
      if (findMinion(ops.state, af.acting)) {
        ops.emit({ type: "MinionUnlocked", minion: af.acting });
      }
      ops.failAction();
    }
  },
};

/**
 * Saulot's Guiding Wisdom's two lock abilities. The 2 votes come from
 * `statics.votes` on the spec; these are the parts that need code.
 *
 * Both lock the SALUBRI, not the card — "this Salubri can lock" — so
 * using one spends the vampire, and it cannot then do the other.
 * docs/outside-combat-design.md §4
 */
/**
 * Saulot's Healing Touch's granted action: "this Salubri can add 1 blood
 * or life to another ready minion, not to exceed starting life, as a +1
 * stealth action."
 *
 * The rescue discount is data (`statics.rescueDiscount`); only this action
 * needs code. It is undirected — it helps rather than attacks — and takes
 * no `targetMinion`, so nothing enters combat.
 * docs/minion-target-actions-design.md
 */
/**
 * Open War (101324) — the three clauses the spec cannot carry.
 *
 * 1. "Only one Open War can be played in a game": the event log IS the
 *    record of everything ever played, so this needs no new state — the
 *    Week of Nightmares precedent. Stricter than "in play": a second copy
 *    stays unplayable after the first burns.
 * 2. "Anarchs can burn a location as a Ⓓ action that costs 2 pool" — a
 *    granted action, from ANY Methuselah's Anarchs, targeting a card in
 *    play that is not this one.
 * 3. "Methuselahs can use a master phase action to move 1 counter from
 *    their pool to this card. If this card has 4 counters, burn it and
 *    gain 4 pool." — a Methuselah-level ability offered to every seat
 *    (`abilityAnySeat`), and the payout.
 *
 * OWNER RULING (2026-08-30): the 4 pool goes to the card's CONTROLLER.
 * The card does not name a beneficiary and the other reading — whoever
 * places the fourth counter — was put to the owner and rejected.
 * docs/permanent-target-actions-design.md
 */
/**
 * Día de los Muertos (100541) — "Only one Día de los Muertos can be played
 * in a game." Game-wide uniqueness needs no new state: the event log is
 * the record of everything ever played, and it is STRICTER than "in play"
 * — which is the right reading here, since this card never enters play at
 * all. The Open War / Week of Nightmares shape.
 * docs/politics-locations-design.md §4
 */
const diaDeLosMuertos: CardHandler = {
  ...compileSpec(specByName("Día de los Muertos")),
  options(card, ctx) {
    const everPlayed = ctx.state.eventLog.some(
      (ev) => ev.type === "CardPlayed" && ev.name === "Día de los Muertos",
    );
    if (everPlayed) return [];
    return compileSpec(specByName("Día de los Muertos")).options?.(card, ctx) ?? [];
  },
};

const openWar: CardHandler = {
  ...compileSpec(specByName("Open War")),
  options(card, ctx) {
    // "Only one Open War can be played in a game" (clause 1).
    const everPlayed = ctx.state.eventLog.some(
      (ev) => ev.type === "CardPlayed" && ev.name === "Open War",
    );
    if (everPlayed) return [];
    return compileSpec(specByName("Open War")).options?.(card, ctx) ?? [];
  },

  // Clause 3 is offered to EVERY Methuselah, not just the controller.
  abilityAnySeat: true,
  abilityOptions(entry, _owner, ctx) {
    if (ctx.window !== "turn.master" || ctx.seat !== ctx.turnSeat) return [];
    if (getSeat(ctx.state, ctx.seat).pool < 1) return [];
    return [
      {
        id: `ability:Open War:${entry.card.id}:fund:${ctx.seat}`,
        kind: "useAbility",
        label: "Open War: move 1 pool onto this card",
        source: entry.card.id,
        params: { seat: ctx.seat },
      },
    ];
  },
  useAbility(entry, owner, choice, ops) {
    const seat = choice.params["seat"];
    if (!seat) return;
    ops.emit({ type: "PoolBurned", seat, amount: 1 });
    ops.addCounters(entry.card.id, 1);
    // "If this card has 4 counters, burn it and gain 4 pool" — the
    // CONTROLLER gains, whoever paid the counters in (owner ruling).
    const self = findEntryById(ops.state, entry.card.id);
    if ((self?.counters ?? 0) >= 4) {
      ops.emit({ type: "PoolGained", seat: entry.controller ?? owner.seat, amount: 4 });
      ops.burnPermanent(entry.card.id);
    }
  },

  // Clause 2: the granted location-burn. The spec's rushGrant supplies
  // the other granted action; both are merged by the compiler, which
  // dispatches on the verb segment of the option id.
  actionOptions(entry, _owner, ctx) {
    if (ctx.window !== "turn.minion") return [];
    const opts: LegalOption[] = [];
    if (getSeat(ctx.state, ctx.seat).pool < 2) return opts; // "costs 2 pool"
    for (const actor of getSeat(ctx.state, ctx.seat).minions) {
      if (actor.kind !== "vampire" || actor.sect !== "anarch" || !canAct(actor)) continue;
      if (
        entry.grantedActionUses?.some((u) => u.minion === actor.id && u.key === "raze")
      ) {
        continue;
      }
      for (const s of ctx.state.seats) {
        if (s.ousted) continue;
        for (const p of s.permanents) {
          if (!p.tags.includes("location")) continue;
          opts.push({
            id: `act:Open War:${entry.card.id}:raze:${actor.id}:${p.card.id}`,
            kind: "useEntryAction",
            label: `${actor.name}: burn ${p.card.name} (Ⓓ, 2 pool)`,
            source: entry.card.id,
            minion: actor.id,
            params: { permanent: p.card.id },
          });
        }
      }
    }
    return opts;
  },
  useActionOption(entry, _owner, choice, ops) {
    const permanent = choice.params["permanent"];
    if (!permanent) throw new Error("Open War: no location chosen");
    ops.announceEntryAction(entry, choice.minion, {
      effect: { key: "raze", params: { permanent } },
      targetPermanent: permanent,
      cost: { pool: 2 },
    });
  },
  resolveGrantedAction(_entry, af, ops) {
    if (af.grantedEffect?.key !== "raze") return;
    const id = af.grantedEffect.params["permanent"];
    // It can leave play between announcement and resolution.
    if (id && ops.controllerOfEntry(id) !== null) ops.burnPermanent(id);
  },
};

const saulotsHealingTouch: CardHandler = {
  ...compileSpec(specByName("Saulot's Healing Touch")),
  actionOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.minion" || ctx.seat !== owner.seat) return [];
    const bearer = owner.minion ? findMinion(ctx.state, owner.minion) : null;
    if (!bearer || !canAct(bearer)) return [];
    const opts: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const t of s.minions) {
        // "another READY minion" — not the Salubri itself, and one that
        // is already at its starting life has nothing to gain.
        if (t.id === bearer.id || !isReady(t)) continue;
        if (t.blood >= capacityOf(t)) continue;
        opts.push({
          id: `act:Saulot's Healing Touch:${entry.card.id}:heal:${bearer.id}:${t.id}`,
          kind: "useEntryAction",
          label: `${bearer.name}: add 1 blood/life to ${t.name} (+1 stealth)`,
          source: entry.card.id,
          minion: bearer.id,
          params: { target: t.id },
        });
      }
    }
    return opts;
  },
  useActionOption(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) throw new Error("Saulot's Healing Touch: no target");
    ops.announceEntryAction(entry, choice.minion, {
      effect: { key: "heal", params: { target } },
      stealth: 1,
      // "This Salubri can add 1 blood or life …" [LSJ 20080604].
      requires: { clans: ["Salubri"] },
    });
  },
  resolveGrantedAction(_entry, af, ops) {
    if (af.grantedEffect?.key !== "heal") return;
    const target = af.grantedEffect.params["target"];
    if (!target) return;
    const t = findMinion(ops.state, target);
    if (!t) return; // it can leave play between announce and resolve
    // "…not to exceed starting life" — capacityOf covers vampires and
    // allies alike (an ally's capacity IS its printed starting life).
    const amount = Math.min(1, capacityOf(t) - t.blood);
    if (amount > 0) ops.emit({ type: "BloodGained", minion: target, amount });
  },
};

const saulotsGuidingWisdom: CardHandler = {
  ...compileSpec(specByName("Saulot's Guiding Wisdom")),
  abilityOptions(entry, owner, ctx) {
    const bearer = owner.minion ? findMinion(ctx.state, owner.minion) : null;
    if (!bearer || !isReady(bearer) || bearer.locked) return [];

    // "…can lock during ANY referendum to force a vampire to abstain."
    if (ctx.window === "referendum.polling") {
      const ref = ctx.referendum;
      if (!ref) return [];
      const out: LegalOption[] = [];
      for (const s of ctx.state.seats) {
        for (const t of s.minions) {
          if (t.kind !== "vampire" || !isReady(t)) continue;
          if (ref.abstaining?.includes(t.id)) continue;
          // Nothing to take away from a vampire with nothing to cast, buy
          // or take back — the one count, which this used to approximate
          // from the title alone (docs/vote-changing-design.md §3.1).
          if (!hasVoice(ctx.state, ref, t)) continue;
          out.push({
            id: `ability:Saulot's Guiding Wisdom:${entry.card.id}:abstain:${t.id}`,
            kind: "useAbility",
            label: `Saulot's Guiding Wisdom: ${t.name} abstains`,
            source: entry.card.id,
            params: { target: t.id },
          });
        }
      }
      return out;
    }

    // "Once each turn, … can lock before range is determined to end a
    // combat involving ANOTHER minion you control."
    if (ctx.window !== "combat.beforeRange" || entry.usedThisTurn) return [];
    const cf = ctx.combat;
    if (!cf) return [];
    const involved = [cf.acting, cf.opposing]
      .map((id) => findMinion(ctx.state, id))
      .filter((m) => m && m.controller === owner.seat && m.id !== bearer.id);
    if (involved.length === 0) return [];
    return [
      {
        id: `ability:Saulot's Guiding Wisdom:${entry.card.id}:endcombat`,
        kind: "useAbility",
        label: "Saulot's Guiding Wisdom: end this combat",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, choice, ops) {
    if (owner.minion) ops.emit({ type: "MinionLocked", minion: owner.minion });
    const target = choice.params["target"];
    if (target) {
      ops.forceAbstain(target);
      return;
    }
    const self = findEntryById(ops.state, entry.card.id);
    if (self) self.usedThisTurn = true; // "once each turn"
    ops.endCombatFromOutside();
  },
};

const brujahDebate: CardHandler = {
  ...compileSpec(specByName("Brujah Debate")),
  onMasterPhase(entry, _owner, turnSeat, ops) {
    const candidates = oldestBrujah(ops.state, turnSeat);
    if (candidates.length === 0) return;
    if (candidates.length === 1) {
      ops.emit({ type: "MinionLocked", minion: candidates[0]!.id });
      return;
    }
    ops.raiseChoice({
      seat: turnSeat,
      cardName: "Brujah Debate",
      cardId: entry.card.id,
      key: "lockBrujah",
    });
  },
  choiceOptions(frame, state) {
    return oldestBrujah(state, frame.seat).map((m) => ({
      id: `choice:Brujah Debate:${frame.cardId}:lockBrujah:${m.id}`,
      kind: "answerChoice" as const,
      label: `Brujah Debate: lock ${m.name}`,
      params: { minion: m.id },
    }));
  },
  applyChoice(_frame, choice, ops) {
    const minion = choice.params["minion"];
    if (minion) ops.emit({ type: "MinionLocked", minion });
  },
};

/** The unlocked ready Brujah of highest capacity a seat controls — the
 *  candidates for Brujah Debate's forced lock ("one of the oldest"). */
function oldestBrujah(state: GameState, seat: SeatId): MinionState[] {
  const brujah = getSeat(state, seat).minions.filter(
    (m) => m.kind === "vampire" && m.clan === "Brujah" && isReady(m) && !m.locked,
  );
  if (brujah.length === 0) return [];
  const oldest = Math.max(...brujah.map((m) => m.capacity));
  return brujah.filter((m) => m.capacity === oldest);
}

/**
 * Mob Connections (101229) — "you can lock this card to give a minion you
 * control 1 press, only usable to continue combat". Offered in the press
 * step of a combat involving one of the controller's minions; the credit
 * lands in the combat's per-combat press pool, which is already
 * continue-only (p. 32).
 */
const mobConnections: CardHandler = {
  ...compileSpec(specByName("Mob Connections")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.seat !== owner.seat || entry.locked) return [];
    const cf = ctx.combat;
    if (!cf || ctx.window !== "combat.press") return [];
    const side =
      cf.actingSeat === owner.seat
        ? ("acting" as const)
        : cf.opposingSeat === owner.seat
          ? ("opposing" as const)
          : null;
    if (!side) return [];
    return [
      {
        id: `ability:Mob Connections:${entry.card.id}:press`,
        kind: "useAbility",
        label: "Mob Connections: lock for 1 press (to continue combat)",
        source: entry.card.id,
        params: { side },
      },
    ];
  },
  useAbility(entry, _owner, choice, ops) {
    const side = choice.params["side"];
    if (side !== "acting" && side !== "opposing") return;
    ops.lockPermanent(entry.card.id);
    ops.grantCombatPressTo(side);
  },
};

/**
 * Powerbase: Munich (102301) — "during your master phase, you can lock
 * this location to move 1 blood from a vampire with Oblivion you control
 * to your pool, or from your pool to a ready vampire with Oblivion you
 * control". Its burn clause is the first granted action with a *cost*
 * ("as a Ⓓ action that costs 1 blood", paid at resolution, p. 27).
 */
const powerbaseMunich: CardHandler = {
  ...compileSpec(specByName("Powerbase: Munich")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.master" || ctx.seat !== owner.seat) return [];
    if (ctx.turnSeat !== owner.seat || entry.locked) return [];
    const seat = getSeat(ctx.state, owner.seat);
    const oblivion = seat.minions.filter(
      (m) => m.kind === "vampire" && m.disciplines["obl"] !== undefined,
    );
    const opts: LegalOption[] = [];
    for (const m of oblivion) {
      if (m.blood >= 1) {
        opts.push({
          id: `ability:Powerbase: Munich:${entry.card.id}:toPool:${m.id}`,
          kind: "useAbility",
          label: `Powerbase: Munich: move 1 blood from ${m.name} to your pool`,
          source: entry.card.id,
          params: { dir: "toPool", target: m.id },
        });
      }
      // "…to a READY vampire with Oblivion you control".
      if (seat.pool >= 1 && isReady(m)) {
        opts.push({
          id: `ability:Powerbase: Munich:${entry.card.id}:toVampire:${m.id}`,
          kind: "useAbility",
          label: `Powerbase: Munich: move 1 pool to ${m.name}`,
          source: entry.card.id,
          params: { dir: "toVampire", target: m.id },
        });
      }
    }
    return opts;
  },
  useAbility(entry, owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) return;
    ops.lockPermanent(entry.card.id);
    if (choice.params["dir"] === "toPool") {
      ops.emit({ type: "BloodBurned", minion: target, amount: 1 });
      ops.emit({ type: "PoolGained", seat: owner.seat, amount: 1 });
    } else {
      ops.emit({ type: "PoolBurned", seat: owner.seat, amount: 1 });
      ops.emit({ type: "BloodGained", minion: target, amount: 1 });
    }
  },
};

/**
 * Powerbase: Los Angeles (101435) — "during your discard phase, you can
 * lock this location to get +1 discard phase action" (the p. 37 discard
 * phase action is a real counter now — `TurnFrame.discardActionsLeft`).
 * "If you use that discard phase action to discard a card requiring an
 * Anarch or making a vampire Anarch, you can unlock a ready Anarch" — an
 * optional choice (docs/choice-frames-design.md) raised by the `onDiscard`
 * hook. Two readings noted: "that discard phase action" is taken to mean
 * any discard made this phase after the location was locked (the card does
 * not say which of your two actions is "that" one), and "making a vampire
 * Anarch" needs a sect-change vocabulary the pool does not have yet, so
 * only "requiring an Anarch" is detected.
 */
const powerbaseLosAngeles: CardHandler = {
  ...compileSpec(specByName("Powerbase: Los Angeles")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.discard" || ctx.seat !== owner.seat) return [];
    if (ctx.turnSeat !== owner.seat || entry.locked) return [];
    return [
      {
        id: `ability:Powerbase: Los Angeles:${entry.card.id}:action`,
        kind: "useAbility",
        label: "Powerbase: Los Angeles: lock for +1 discard phase action",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    ops.lockPermanent(entry.card.id);
    const tf = ops.state.frames[0];
    if (tf && tf.kind === "turn") {
      tf.discardActionsLeft = (tf.discardActionsLeft ?? 1) + 1;
    }
  },
  onDiscard(entry, owner, info, ops) {
    // Only while this location is locked for its grant, and only for its
    // controller's own discards.
    if (!entry.locked || info.seat !== owner.seat) return;
    // The central query, never the spec field: Open War "requires a baron"
    // and so requires an Anarch [LSJ 20080603], which `requiresSect` alone
    // never said. docs/granted-action-requirements-design.md §5
    if (!(ops.registry[info.cardName]?.requiresSects?.() ?? []).includes("anarch")) return;
    const hasAnarch = getSeat(ops.state, owner.seat).minions.some(
      (m) => m.kind === "vampire" && m.sect === "anarch" && isReady(m) && m.locked,
    );
    if (!hasAnarch) return;
    ops.raiseChoice({
      seat: owner.seat,
      cardName: "Powerbase: Los Angeles",
      cardId: entry.card.id,
      key: "unlockAnarch",
      optional: true,
    });
  },
  choiceOptions(frame, state) {
    return getSeat(state, frame.seat)
      .minions.filter(
        (m) => m.kind === "vampire" && m.sect === "anarch" && isReady(m) && m.locked,
      )
      .map((m) => ({
        id: `choice:Powerbase: Los Angeles:${frame.cardId}:unlockAnarch:${m.id}`,
        kind: "answerChoice" as const,
        label: `Powerbase: Los Angeles: unlock ${m.name}`,
        params: { minion: m.id },
      }));
  },
  applyChoice(_frame, choice, ops) {
    const minion = choice.params["minion"];
    if (minion) ops.emit({ type: "MinionUnlocked", minion });
  },
};

/**
 * The Rack (101536) — the first card whose text asks a question twice:
 * "as this location is played **or its controller changes**, its
 * controller chooses a ready vampire they control" (both raise a
 * ChoiceFrame, docs/choice-frames-design.md), and the answer, stored in
 * `entry.chosen`, is read back by a later clause: "during this location's
 * controller's unlock phase, the chosen vampire can gain 2 blood".
 * Stealable by another Methuselah's vampire, which is what makes the
 * control-change branch reachable.
 */
const theRack: CardHandler = {
  ...compileSpec(specByName("The Rack")),
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location"],
    });
    ops.raiseChoice({
      seat: play.seat,
      cardName: "The Rack",
      cardId: play.card.id,
      key: "chooseVampire",
    });
  },
  onControlChanged(entry, to, ops) {
    ops.raiseChoice({
      seat: to,
      cardName: "The Rack",
      cardId: entry.card.id,
      key: "chooseVampire",
    });
  },
  choiceOptions(frame, state) {
    return getSeat(state, frame.seat)
      .minions.filter((m) => m.kind === "vampire" && isReady(m))
      .map((m) => ({
        id: `choice:The Rack:${frame.cardId}:chooseVampire:${m.id}`,
        kind: "answerChoice" as const,
        label: `The Rack: choose ${m.name}`,
        params: { minion: m.id },
      }));
  },
  applyChoice(frame, choice, ops) {
    const picked = choice.params["minion"];
    if (!picked) return;
    const entry = ops.state.seats
      .flatMap((s) => s.permanents)
      .find((p) => p.card.id === frame.cardId);
    if (entry) entry.chosen = picked;
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.unlock" || ctx.seat !== owner.seat) return [];
    if (ctx.turnSeat !== owner.seat || entry.usedThisPhase) return [];
    const chosen = entry.chosen ? findMinion(ctx.state, entry.chosen) : null;
    // Only the chosen vampire, and only while it is still this seat's and
    // in the ready region.
    if (!chosen || chosen.controller !== owner.seat || !isReady(chosen)) return [];
    return [
      {
        id: `ability:The Rack:${entry.card.id}:${chosen.id}`,
        kind: "useAbility",
        label: `The Rack: ${chosen.name} gains 2 blood`,
        source: entry.card.id,
        params: { target: chosen.id },
      },
    ];
  },
  useAbility(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) return;
    entry.usedThisPhase = true;
    ops.emit({ type: "BloodGained", minion: target, amount: 2 });
  },
};

/**
 * Fragment of the Book of Nod (100785) — "you can lock this card to draw 2
 * cards (discard down afterward)". The discard-down is a *repeated*
 * non-optional ChoiceFrame: the seat picks which cards go, but cannot stop
 * above hand size. Discards here draw no replacement (they are not plays,
 * p. 7). Deviation: the lock ability is offered only during its
 * controller's own turn phases; the card prints no timing restriction, so
 * "any time" would be more faithful.
 */
const nodFragment: CardHandler = {
  ...compileSpec(specByName("Fragment of the Book of Nod")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.seat !== owner.seat || ctx.turnSeat !== owner.seat) return [];
    if (entry.locked || !ctx.window.startsWith("turn.")) return [];
    return [
      {
        id: `ability:Fragment of the Book of Nod:${entry.card.id}:draw`,
        kind: "useAbility",
        label: "Fragment of the Book of Nod: lock to draw 2 cards",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    ops.lockPermanent(entry.card.id);
    ops.drawCards(owner.seat, 2);
    raiseDiscardDown(ops, owner.seat, entry.card.id);
  },
  choiceOptions(frame, state) {
    return getSeat(state, frame.seat).hand.map((c) => ({
      id: `choice:Fragment of the Book of Nod:${frame.cardId}:discardDown:${c.id}`,
      kind: "answerChoice" as const,
      label: `Discard ${c.name}`,
      params: { card: c.id },
    }));
  },
  applyChoice(frame, choice, ops) {
    const cardId = choice.params["card"];
    if (!cardId) return;
    // A forced discard-down is not a play: no replacement draw (p. 7).
    ops.discardFromHand(frame.seat, cardId, false);
    raiseDiscardDown(ops, frame.seat, frame.cardId);
  },
};

/** Re-raise the discard-down question while the hand is over its size. */
function raiseDiscardDown(ops: EngineOps, seat: SeatId, cardId: string): void {
  if (getSeat(ops.state, seat).hand.length <= handSizeOf(ops.state, seat)) return;
  ops.raiseChoice({
    seat,
    cardName: "Fragment of the Book of Nod",
    cardId,
    key: "discardDown",
  });
}

/**
 * Powerbase: Montreal (101439) — unique location, the first *stealable*
 * card in play (docs/control-change-design.md). "During your influence
 * phase, you can add 1 blood to a vampire in your uncontrolled region"
 * (once per phase, p. 16 "During X, do Y"); "Vampires can steal this
 * location as a Ⓓ action" rides the shared `vulnerableTo` clause with
 * `outcome: "steal"`, so control — and with it the influence-phase
 * ability — passes to the thief.
 */
const powerbaseMontreal: CardHandler = {
  ...compileSpec(specByName("Powerbase: Montreal")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.influence" || ctx.seat !== owner.seat) return [];
    if (ctx.turnSeat !== owner.seat || entry.usedThisPhase) return [];
    return getSeat(ctx.state, owner.seat).uncontrolled.map((u) => ({
      id: `ability:Powerbase: Montreal:${entry.card.id}:${u.card.id}`,
      kind: "useAbility" as const,
      label: `Powerbase: Montreal: add 1 blood to ${u.card.name}`,
      source: entry.card.id,
      params: { target: u.card.id },
    }));
  },
  useAbility(entry, owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) throw new Error("Powerbase: Montreal: no target");
    entry.usedThisPhase = true;
    ops.emit({
      type: "UncontrolledBloodAdded",
      seat: owner.seat,
      minion: target,
      amount: 1,
    });
  },
};

/**
 * Cave of Apples (100311) — unique Ministry location, the first effect
 * that steals a *minion* (docs/control-change-design.md §5). "Followers of
 * Set you control can put 1 corruption counter on an ally or younger
 * vampire controlled by your prey as a Ⓓ action" — a granted action that
 * targets a minion without entering combat. "If the action is successful
 * and the number of your corruption counters on the minion equals or
 * exceeds their capacity or cost, you can burn those counters to steal
 * that minion": a real optional choice since choice frames landed
 * (docs/choice-frames-design.md) — the controller may decline.
 */
/**
 * Heartrender (102327) — "The Heartrender can remove itself from the game
 * to burn a non-wraith non-zombie ally or retainer as a +1 stealth Ⓓ
 * action" (docs/wraith-zombie-design.md §7).
 *
 * A bespoke overlay on the ordinary ally spec, because the action targets
 * either a MINION (an ally) or a CARD IN PLAY (a retainer) and no single
 * grant clause covers both. Two readings on record:
 *
 * - **The removal is a cost, so it happens at RESOLUTION**, not at
 *   announcement — a blocked action removes nothing. That is how every
 *   other `grantedCost` behaves (p. 27), and announcing an action with an
 *   actor that has already left play is not expressible anyway.
 * - **"Non-wraith non-zombie" excludes its own kind**, so the Heartrender
 *   cannot burn another wraith. The filter reads the victim's printed
 *   sub-type, which for a retainer sits directly on the card in play and
 *   for an ally sits on its self-attached entry.
 */
const heartrender: CardHandler = {
  ...compileSpec(specByName("Heartrender")),
  actionOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.minion" || ctx.seat !== owner.seat) return [];
    // The actor IS the Heartrender: `owner.minion` is the ally its card
    // text is attached to.
    const me = owner.minion === null ? null : findMinion(ctx.state, owner.minion);
    if (!me || !canAct(me)) return [];
    const opts: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      if (s.ousted) continue;
      for (const victim of s.minions) {
        if (victim.kind !== "ally" || victim.id === me.id) continue;
        if (minionHasTag(victim, "wraith", "zombie")) continue;
        opts.push({
          id: `act:Heartrender:${entry.card.id}:rend:${me.id}:${victim.id}`,
          kind: "useEntryAction",
          label: `${me.name}: burn ${victim.name} (+1 stealth Ⓓ)`,
          source: entry.card.id,
          minion: me.id,
          params: { victim: victim.id, kind: "minion" },
        });
      }
      for (const bearer of s.minions) {
        for (const p of bearer.attached) {
          // Retainers only, and never the bearer's own card text.
          if (p.card.id === bearer.id) continue;
          if (!p.tags.includes("retainer")) continue;
          if (p.tags.includes("wraith") || p.tags.includes("zombie")) continue;
          opts.push({
            id: `act:Heartrender:${entry.card.id}:rend:${me.id}:${p.card.id}`,
            kind: "useEntryAction",
            label: `${me.name}: burn ${p.card.name} (+1 stealth Ⓓ)`,
            source: entry.card.id,
            minion: me.id,
            params: { victim: p.card.id, kind: "permanent" },
          });
        }
      }
    }
    return opts;
  },
  useActionOption(entry, _owner, choice, ops) {
    const victim = choice.params["victim"];
    if (!victim) throw new Error("Heartrender: no victim");
    const isMinion = choice.params["kind"] === "minion";
    ops.announceEntryAction(entry, choice.minion, {
      effect: { key: "rend", params: { victim, kind: choice.params["kind"] ?? "minion" } },
      stealth: 1,
      ...(isMinion ? { targetMinion: victim } : { targetPermanent: victim }),
    });
  },
  resolveGrantedAction(entry, af, ops) {
    const victim = af.grantedEffect?.params["victim"];
    if (!victim) return;
    if (af.grantedEffect?.params["kind"] === "minion") {
      // It can have left play during the action.
      if (findMinion(ops.state, victim)) ops.burnMinion(victim);
    } else {
      ops.burnPermanent(victim);
    }
    // "…can REMOVE ITSELF FROM THE GAME to…": the cost, paid at
    // resolution like every other granted cost (p. 27).
    if (findMinion(ops.state, af.acting)) ops.removeMinionFromGame(af.acting);
  },
};

const caveOfApples: CardHandler = {
  ...compileSpec(specByName("Cave of Apples")),
  actionOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.minion" || ctx.seat !== owner.seat) return [];
    const prey = preyOf(ctx.state, owner.seat);
    if (prey === owner.seat) return [];
    const opts: LegalOption[] = [];
    for (const actor of getSeat(ctx.state, owner.seat).minions) {
      if (actor.kind !== "vampire" || actor.clan !== "Ministry" || !canAct(actor)) continue;
      if (
        entry.grantedActionUses?.some(
          (u) => u.minion === actor.id && u.key === "corrupt",
        )
      ) {
        continue;
      }
      for (const victim of getSeat(ctx.state, prey).minions) {
        // "an ally or younger vampire": younger = lower capacity.
        if (victim.kind === "vampire" && victim.capacity >= actor.capacity) continue;
        opts.push({
          id: `act:Cave of Apples:${entry.card.id}:corrupt:${actor.id}:${victim.id}`,
          kind: "useEntryAction",
          label: `${actor.name}: put a corruption counter on ${victim.name} (Ⓓ)`,
          source: entry.card.id,
          minion: actor.id,
          params: { victim: victim.id },
        });
      }
    }
    return opts;
  },
  useActionOption(entry, _owner, choice, ops) {
    const victim = choice.params["victim"];
    if (!victim) throw new Error("Cave of Apples: no victim");
    ops.announceEntryAction(entry, choice.minion, {
      effect: { key: "corrupt", params: { victim } },
      targetMinion: victim,
      // "Followers of Set you control can …" [LSJ 20080604].
      requires: { clans: ["Ministry"] },
    });
  },
  resolveGrantedAction(entry, af, ops) {
    const victimId = af.grantedEffect?.params["victim"];
    if (!victimId) return;
    const victim = findMinion(ops.state, victimId);
    if (!victim) return; // left play during the action
    const seat = entry.controller ?? af.actingSeat;
    ops.addCorruption(victim.id, seat, 1);
    // "…equals or exceeds their capacity or cost": vampires are measured
    // by capacity, allies by their printed pool cost.
    const threshold = victim.kind === "ally" ? (victim.cost ?? 0) : victim.capacity;
    const counters = victim.corruption?.[seat] ?? 0;
    if (counters >= threshold) {
      // "You CAN burn those counters to steal that minion" — the
      // controller's call.
      ops.raiseChoice({
        seat,
        cardName: "Cave of Apples",
        cardId: entry.card.id,
        key: "steal",
        params: { victim: victim.id },
        optional: true,
      });
    }
  },
  choiceOptions(frame, state) {
    const victim = frame.params["victim"];
    if (!victim) return [];
    const m = findMinion(state, victim);
    if (!m) return [];
    return [
      {
        id: `choice:Cave of Apples:${frame.cardId}:steal:${victim}`,
        kind: "answerChoice" as const,
        label: `Cave of Apples: burn your corruption counters to steal ${m.name}`,
        params: { victim },
      },
    ];
  },
  applyChoice(frame, choice, ops) {
    const victimId = choice.params["victim"];
    if (!victimId) return;
    const victim = findMinion(ops.state, victimId);
    if (!victim) return;
    const counters = victim.corruption?.[frame.seat] ?? 0;
    ops.removeCorruption(victim.id, frame.seat, counters);
    ops.changeMinionControl(victim.id, frame.seat);
  },
};

/**
 * Creeping Sabotage (102213) and Army of Rats (100093) — the first two
 * cards of the "Minions can burn this card as a Ⓓ action" family
 * (docs/granted-actions-design.md §4.5; the burn clause itself compiles
 * from `permanent.vulnerableTo`). Both put themselves in play with a +1
 * stealth action and drip 1 pool off the prey each unlock phase.
 */
const creepingSabotage: CardHandler = {
  ...compileSpec(specByName("Creeping Sabotage")),
  onControllerUnlock(_entry, owner, ops) {
    ops.emit({ type: "PoolBurned", seat: preyOf(ops.state, owner.seat), amount: 1 });
  },
};

const armyOfRats: CardHandler = {
  ...compileSpec(specByName("Army of Rats")),
  onControllerUnlock(entry, owner, ops) {
    // "You can burn only 1 pool each turn with Army of Rats cards" — the
    // cap is across copies, so the first copy to fire spends the latch on
    // all of them (latches reset at the start of every unlock phase).
    if (entry.usedThisPhase) return;
    for (const p of getSeat(ops.state, owner.seat).permanents) {
      if (p.card.name === "Army of Rats") p.usedThisPhase = true;
    }
    ops.emit({ type: "PoolBurned", seat: preyOf(ops.state, owner.seat), amount: 1 });
  },
};

/**
 * Pit of Contemplation (102291) — compiled action (puts itself in play
 * with 1 counter) plus two bespoke clauses
 * (docs/granted-actions-design.md §5):
 *   - "Hecata you control can add 1 counter to this card as a +1 stealth
 *     action" — the first *granted* action whose effect is not entering
 *     combat: undirected, no target, resolved by `resolveGrantedAction`.
 *     One use per Hecata per turn (p. 20).
 *   - "During your unlock phase, you can burn this card to move a vampire
 *     controlled by your predator or prey with capacity less than X to
 *     their owner's uncontrolled region, where X is the number of counters
 *     on this card" — reuses Banishment's `MovedToUncontrolled`.
 * Its third clause, "Vampires can burn this card as a Ⓓ action", is the
 * shared `vulnerableTo` grant — so this card carries *two* granted
 * actions, distinguished by the option id's segment and by the effect key.
 */
const pitVulnerable = vulnerableGrant(specByName("Pit of Contemplation"));

const pitOfContemplation: CardHandler = {
  ...compileSpec(specByName("Pit of Contemplation")),
  actionOptions(entry, owner, ctx) {
    // Clause 3 ("Vampires can burn this card"), open to every Methuselah.
    const opts: LegalOption[] = [...(pitVulnerable.actionOptions?.(entry, owner, ctx) ?? [])];
    // Clause 2 ("Hecata you control can add 1 counter"), controller only.
    if (ctx.window !== "turn.minion" || ctx.seat !== owner.seat) return opts;
    for (const m of getSeat(ctx.state, owner.seat).minions) {
      if (m.kind !== "vampire" || m.clan !== "Hecata" || !canAct(m)) continue;
      // One use of this action per minion per copy per turn (p. 20).
      if (
        entry.grantedActionUses?.some(
          (u) => u.minion === m.id && u.key === "addCounter",
        )
      ) {
        continue;
      }
      opts.push({
        id: `act:Pit of Contemplation:${entry.card.id}:counter:${m.id}`,
        kind: "useEntryAction",
        label: `${m.name}: add a counter to Pit of Contemplation (+1 stealth action)`,
        source: entry.card.id,
        minion: m.id,
        params: {},
      });
    }
    return opts;
  },
  useActionOption(entry, owner, choice, ops) {
    if (choice.id.includes(`:${entry.card.id}:burn:`)) {
      pitVulnerable.useActionOption?.(entry, owner, choice, ops);
      return;
    }
    ops.announceEntryAction(entry, choice.minion, {
      effect: { key: "addCounter" },
      stealth: 1,
      // "Hecata you control can add 1 counter": an action requiring Hecata
      // [LSJ 20080604]. The burn action lists nobody and requires nothing.
      requires: { clans: ["Hecata"] },
    });
  },
  resolveGrantedAction(entry, af, ops) {
    if (af.grantedEffect?.key === "burnCard") {
      ops.burnPermanent(entry.card.id);
      return;
    }
    ops.addCounters(entry.card.id, 1);
  },
  abilityOptions(entry, owner, ctx) {
    // "During your unlock phase" — the controller's own (§4 of the design;
    // the window is offered to other seats too).
    if (ctx.window !== "turn.unlock" || ctx.seat !== owner.seat) return [];
    if (ctx.turnSeat !== owner.seat) return [];
    const x = entry.counters ?? 0;
    const neighbours = [preyOf(ctx.state, owner.seat), predatorOf(ctx.state, owner.seat)];
    const opts: LegalOption[] = [];
    for (const seatId of new Set(neighbours)) {
      if (seatId === owner.seat) continue;
      for (const m of getSeat(ctx.state, seatId).minions) {
        if (m.kind !== "vampire" || m.capacity >= x) continue;
        opts.push({
          id: `ability:Pit of Contemplation:${entry.card.id}:${m.id}`,
          kind: "useAbility",
          label: `Pit of Contemplation: burn it to move ${m.name} (${seatId}) to the uncontrolled region`,
          source: entry.card.id,
          params: { target: m.id },
        });
      }
    }
    return opts;
  },
  useAbility(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) throw new Error("Pit of Contemplation: no target");
    const m = findMinion(ops.state, target);
    if (!m) return;
    // "Their owner's uncontrolled region" — owner and controller coincide
    // until control-change lands (design §6.2).
    ops.emit({ type: "MovedToUncontrolled", seat: m.controller, minion: m.id });
    ops.burnPermanent(entry.card.id);
  },
};

/** Under Siege (102063) — compiled action (puts itself in play with 3
 *  counters) plus the in-play ability: once each action, a Sabbat vampire
 *  you control burns 1 counter to unlock and attempt to block with +1
 *  intercept (reusing the unlock-and-block machinery). Burn at 0 counters. */
const underSiege: CardHandler = {
  ...compileSpec(specByName("Under Siege")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.effects" || ctx.seat !== owner.seat) return [];
    const af = ctx.action;
    if (!af || af.step !== "A" || ctx.blockAttempt) return [];
    if ((entry.counters ?? 0) <= 0 || af.usedInPlayAbilities.includes(entry.card.id)) return [];
    if (!blockEligibleSeats(ctx.state, af).includes(ctx.seat)) return [];
    const opts: LegalOption[] = [];
    for (const m of getSeat(ctx.state, owner.seat).minions) {
      if (m.kind === "vampire" && m.sect === "sabbat" && isReady(m)) {
        opts.push({
          id: `ability:Under Siege:${entry.card.id}:${m.id}`,
          kind: "useAbility",
          label: `Under Siege: ${m.name} burns a counter to unlock and block (+1 intercept)`,
          source: entry.card.id,
          params: { target: m.id },
        });
      }
    }
    return opts;
  },
  useAbility(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) return;
    ops.removeCounters(entry.card.id, 1);
    ops.markInPlayAbilityUsed(entry.card.id);
    ops.unlockAndAttemptBlock(target, { interceptBonus: 1 });
    if ((entry.counters ?? 0) <= 0) ops.burnPermanent(entry.card.id);
  },
};

/** Alamut (100037) — bespoke counter location. Accumulate: after a Banu
 *  Haqim (Assamite) you control successfully bleeds a Methuselah, add the
 *  pool lost as counters. Spend: during polling, burn X counters to give a
 *  vampire you control +X votes. */
const alamut: CardHandler = {
  name: "Alamut",
  bloodCost: 0,
  poolCost: 1,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    if (getSeat(ctx.state, ctx.seat).pool <= 1) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Alamut — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location"],
      counters: 0,
    });
  },
  onBleedSuccess(entry, owner, info, ops) {
    const m = findMinion(ops.state, info.actingMinion);
    if (m && m.controller === owner.seat && m.clan === "Banu Haqim") {
      ops.addCounters(entry.card.id, info.amount);
    }
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "referendum.polling" || ctx.seat !== owner.seat) return [];
    const counters = entry.counters ?? 0;
    if (counters <= 0) return [];
    // "…to give A VAMPIRE YOU CONTROL +X votes" — that vampire's own,
    // cast with its group, so which vampire is part of the choice.
    // docs/vampire-votes-design.md §3
    const vampires = getSeat(ctx.state, owner.seat).minions.filter(
      (m) => m.kind === "vampire" && isReady(m),
    );
    const opts: LegalOption[] = [];
    for (const m of vampires) {
      for (let x = 1; x <= counters; x++) {
        opts.push({
          id: `ability:Alamut:${entry.card.id}:votes:${m.id}:${x}`,
          kind: "useAbility",
          label: `Alamut: burn ${x} counter(s) to give ${m.name} +${x} votes`,
          source: entry.card.id,
          params: { x: String(x), minion: m.id },
        });
      }
    }
    return opts;
  },
  useAbility(entry, owner, choice, ops) {
    const x = Number(choice.params["x"] ?? "0");
    const m = findMinion(ops.state, choice.params["minion"] ?? "");
    if (x <= 0 || !m) return;
    ops.removeCounters(entry.card.id, x);
    ops.grantVotes({ minion: m.id }, x);
  },
};

/** Dead Pool (102299) — bespoke counter card. Accumulate: after a vampire
 *  in combat with a Lasombra you control leaves the ready region, you can
 *  add 1 counter. Spend: a Lasombra you control burns 1 counter during
 *  its bleed for +2 bleed, or during polling for +2 votes.
 *
 *  The "you can" is a real ChoiceFrame and has been since choice frames
 *  landed (docs/choice-frames-design.md). This comment claimed it was
 *  auto-taken for several waves after that stopped being true, and the
 *  ledger row copied the claim — the same stale-comment rot the audit
 *  found on Aggressive Corpse (docs/ledger-closeout.md §5). */
const deadPool: CardHandler = {
  name: "Dead Pool",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Dead Pool — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({ card: play.card, seat: play.seat, attachTo: null, statics: {}, tags: [], counters: 0 });
  },
  onCombatLeave(entry, owner, info, ops) {
    const other = findMinion(ops.state, info.other);
    const leaver = findMinion(ops.state, info.leaver);
    if (other && other.controller === owner.seat && other.clan === "Lasombra" && leaver && leaver.kind === "vampire") {
      // "You CAN add a counter" — an optional choice since choice frames
      // landed (docs/choice-frames-design.md); previously auto-taken.
      ops.raiseChoice({
        seat: owner.seat,
        cardName: "Dead Pool",
        cardId: entry.card.id,
        key: "addCounter",
        optional: true,
      });
    }
  },
  choiceOptions(frame) {
    return [
      {
        id: `choice:Dead Pool:${frame.cardId}:addCounter:yes`,
        kind: "answerChoice" as const,
        label: "Dead Pool: add a counter",
        params: {},
      },
    ];
  },
  applyChoice(frame, _choice, ops) {
    ops.addCounters(frame.cardId, 1);
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.seat !== owner.seat || (entry.counters ?? 0) <= 0) return [];
    // During your Lasombra's bleed: +2 bleed.
    if (ctx.window === "action.effects" && ctx.action?.actionKind === "bleed") {
      const actor = findMinion(ctx.state, ctx.action.acting);
      if (actor && actor.controller === owner.seat && actor.clan === "Lasombra") {
        return [{ id: `ability:Dead Pool:${entry.card.id}:bleed`, kind: "useAbility", label: "Dead Pool: burn a counter for +2 bleed", source: entry.card.id, params: { do: "bleed" } }];
      }
    }
    // During polling: "a Lasombra you control can burn 1 counter … to get
    // +2 votes" — that Lasombra's own, cast with its group, so each one is
    // its own option. docs/vampire-votes-design.md §3
    if (ctx.window === "referendum.polling") {
      return getSeat(ctx.state, owner.seat)
        .minions.filter((m) => m.kind === "vampire" && m.clan === "Lasombra" && isReady(m))
        .map((m) => ({
          id: `ability:Dead Pool:${entry.card.id}:votes:${m.id}`,
          kind: "useAbility" as const,
          label: `Dead Pool: burn a counter to give ${m.name} +2 votes`,
          source: entry.card.id,
          params: { do: "votes", minion: m.id },
        }));
    }
    return [];
  },
  useAbility(entry, owner, choice, ops) {
    const af = ops.action();
    if (choice.params["do"] === "bleed" && af) {
      ops.removeCounters(entry.card.id, 1);
      ops.emit({ type: "BleedAmountModified", actionId: af.actionId, delta: 2, source: "Dead Pool", limited: false });
    } else {
      const m = findMinion(ops.state, choice.params["minion"] ?? "");
      if (!m) return;
      ops.removeCounters(entry.card.id, 1);
      ops.grantVotes({ minion: m.id }, 2);
    }
  },
};

/** Constant Revolution (100416) — fully compiled since 2026-09-02: the
 *  accumulator is `permanent.unlockCounter`, the punish is
 *  `permanent.unlockToll` (which asks the payer how to split it, retiring
 *  the "and/or cards at random" deviation) and the counter-play is
 *  `permanent.vulnerableTo`. docs/unlock-tolls-design.md */
const constantRevolution: CardHandler = compileSpec(specByName("Constant Revolution"));

/** Smiling Jack, The Anarch (101811) — hand-rolled until 2026-09-02, now
 *  fully compiled: the pool-bought accumulator is
 *  `permanent.unlockCounter.fromPool`, the "1 pool or a vampire blood"
 *  toll is `permanent.unlockToll` and the counter-play is
 *  `permanent.vulnerableTo`. p. 50 rules all three
 *  (docs/unlock-tolls-design.md §1). */
const smilingJack: CardHandler = compileSpec(specByName("Smiling Jack, The Anarch"));

/**
 * Wasserschloss Anif, Austria (102152) — bespoke counter location. Master
 * phase: a Tremere you control moves 1 blood to a counter. Influence
 * phase: lock to move all counters to a Tremere in your uncontrolled
 * region (as blood).
 *
 * "Any minion can burn this card as a Ⓓ action; Malkavians get +1 stealth
 * during that action" was a recorded deviation until 2026-09-02 — it is
 * `vulnerableTo` with `stealthFor`, grafted from a local spec clause.
 *
 * p. 51 also rules: "Wasserschloss Anif can only receive blood from ONE
 * Tremere on any given turn." The master-phase offer was unlatched, so
 * every Tremere could feed it in the same phase; it now spends
 * `usedThisPhase`.
 */
const wasserschlossVulnerable = vulnerableGrant({
  krcgId: 102152,
  name: "Wasserschloss Anif, Austria",
  cardType: "master",
  bloodCost: 0,
  poolCost: 0,
  usable: [],
  modes: [],
  permanent: {
    where: "seat",
    statics: {},
    // "ANY minion" — no `who` filter at all, unlike its three siblings.
    vulnerableTo: { stealthFor: [{ clan: "Malkavian", delta: 1 }] },
  },
});

const wasserschloss: CardHandler = {
  ...wasserschlossVulnerable,
  name: "Wasserschloss Anif, Austria",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Wasserschloss Anif — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({ card: play.card, seat: play.seat, attachTo: null, statics: {}, tags: ["location"], counters: 0 });
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.seat !== owner.seat) return [];
    const opts: LegalOption[] = [];
    // "Wasserschloss Anif can only receive blood from ONE Tremere on any
    // given turn" (p. 51). The offer was unlatched until 2026-09-02.
    if (ctx.window === "turn.master" && !entry.usedThisPhase) {
      for (const m of getSeat(ctx.state, owner.seat).minions) {
        if (m.kind === "vampire" && m.clan === "Tremere" && isReady(m) && m.blood >= 1) {
          opts.push({
            id: `ability:Wasserschloss Anif, Austria:${entry.card.id}:feed:${m.id}`,
            kind: "useAbility",
            label: `Wasserschloss: ${m.name} moves 1 blood to a counter`,
            source: entry.card.id,
            params: { do: "feed", target: m.id },
          });
        }
      }
    }
    if (ctx.window === "turn.influence" && !entry.locked && (entry.counters ?? 0) > 0) {
      for (const u of getSeat(ctx.state, owner.seat).uncontrolled) {
        if (u.card.clan === "Tremere") {
          opts.push({
            id: `ability:Wasserschloss Anif, Austria:${entry.card.id}:move:${u.card.id}`,
            kind: "useAbility",
            label: `Wasserschloss: move counters to ${u.card.name}`,
            source: entry.card.id,
            params: { do: "move", target: u.card.id },
          });
        }
      }
    }
    return opts;
  },
  useAbility(entry, owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) return;
    if (choice.params["do"] === "feed") {
      entry.usedThisPhase = true; // one Tremere per turn (p. 51)
      ops.emit({ type: "BloodBurned", minion: target, amount: 1 });
      ops.addCounters(entry.card.id, 1);
    } else {
      const c = entry.counters ?? 0;
      ops.lockPermanent(entry.card.id);
      ops.emit({ type: "UncontrolledBloodAdded", seat: owner.seat, minion: target, amount: c });
      ops.removeCounters(entry.card.id, c);
    }
  },
};

/** The Platinum Protocol (102232) — bespoke Anarch bleed action; "more than
 *  one Discipline can be used", so the acting vampire applies each rider it
 *  has: [obf] +1 stealth, [pre] +1 bleed, [pro] on a successful bleed put a
 *  corruption counter on a chosen minion of the target. */
const platinumProtocol: CardHandler = {
  name: "The Platinum Protocol",
  bloodCost: 0,
  isActionCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.minion") return [];
    const seat = getSeat(ctx.state, ctx.seat);
    const prey = getSeat(ctx.state, preyOf(ctx.state, ctx.seat));
    const opts: LegalOption[] = [];
    for (const m of seat.minions) {
      if (m.kind !== "vampire" || !canAct(m) || m.bledThisTurn || m.sect !== "anarch") continue;
      // Tainted Vitae's announcement tax (docs/hunt-success-design.md §3).
      if (m.blood < bleedAnnounceTax(m, prey.id)) continue;
      const mk = (params: Record<string, string>): LegalOption => ({
        id: playOptionId("The Platinum Protocol", "basic", m.id, ...Object.values(params), card.id),
        kind: "playCard",
        label: `The Platinum Protocol — ${m.name}${params["target"] ? ` (corrupt ${params["target"]})` : ""}`,
        card: card.id,
        name: "The Platinum Protocol",
        minion: m.id,
        mode: "basic",
        params,
      });
      if (m.disciplines["pro"] && prey.minions.length > 0) {
        for (const pm of prey.minions) opts.push(mk({ target: pm.id }));
      } else {
        opts.push(mk({}));
      }
    }
    return opts;
  },
  resolve(play, ops) {
    if (!play.minion) return;
    const m = getMinion(ops.state, play.minion);
    const params: { actionKind: "bleed"; bleedBonus?: number; inherentStealth?: number } = { actionKind: "bleed" };
    if (m.disciplines["obf"]) params.inherentStealth = 1;
    if (m.disciplines["pre"]) params.bleedBonus = 1;
    ops.announceCardAction(play, params);
  },
  resolveCardAction(af, ops) {
    const m = findMinion(ops.state, af.acting);
    const target = af.card?.params["target"];
    if (m && m.disciplines["pro"] && target && currentBleed(ops.state, af) >= 1) {
      ops.addCorruption(target, m.controller, 1);
    }
  },
};

/** Dummy Corporation (100594) — bespoke: a unique seat location that
 *  burns itself to reduce a bleed against its controller by 2 (any time
 *  the controller holds the impulse during such a bleed). */
const dummyCorporation: CardHandler = {
  name: "Dummy Corporation",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Dummy Corporation — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location"],
    });
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.effects") return [];
    const af = ctx.action;
    // "If a minion is bleeding you" — a bleed action targeting this seat.
    if (!af || af.actionKind !== "bleed" || af.target !== owner.seat) return [];
    if (ctx.seat !== owner.seat) return [];
    return [
      {
        id: `ability:Dummy Corporation:${entry.card.id}:reduce`,
        kind: "useAbility",
        label: "Dummy Corporation: burn to reduce the bleed by 2",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, _owner, _choice, ops) {
    const af = ops.action();
    if (!af) throw new Error("Dummy Corporation used outside an action");
    ops.emit({
      type: "BleedAmountModified",
      actionId: af.actionId,
      delta: -2,
      source: "Dummy Corporation",
      limited: false,
    });
    ops.burnPermanent(entry.card.id); // "burn this card"
  },
};

/**
 * Frontal Assault (100794) — the rush grant compiles from the spec
 * (docs/granted-rush-design.md); the two clauses around it ride the new
 * hooks. "You gain 1 pool after a ready minion controlled by your prey is
 * burned or sent to torpor" fires on every such departure, however it was
 * caused. "During your influence phase, burn this card and burn 1 pool
 * for each ready minion controlled by your prey" is mandatory, so the
 * card lasts exactly one turn cycle and its cost is decided by how well
 * the prey's minions survived.
 */
const frontalAssault: CardHandler = {
  ...compileSpec(specByName("Frontal Assault")),
  onLeaveReady(entry, owner, info, ops) {
    const controller = entry.controller ?? owner.seat;
    if (info.controller !== preyOf(ops.state, controller)) return;
    ops.emit({ type: "PoolGained", seat: controller, amount: 1 });
  },
  onInfluencePhase(entry, owner, turnSeat, ops) {
    const controller = entry.controller ?? owner.seat;
    if (turnSeat !== controller) return; // "during YOUR influence phase"
    const prey = getSeat(ops.state, preyOf(ops.state, controller));
    const amount = prey.minions.filter((m) => isReady(m)).length;
    ops.burnPermanent(entry.card.id);
    if (amount > 0) ops.emit({ type: "PoolBurned", seat: controller, amount });
  },
};

/**
 * Contract (100420) — "Choose an Assamite and put this card on a ready
 * minion." Priority Contract's two picks, widened: ANY Assamite (the card
 * does not say "you control") and ANY ready minion. The compiled attach
 * play picks the minion and a choice frame then asks for the Assamite,
 * because the pair list reaches ~60 rows at a full table and a master card
 * fixes nothing at announcement (docs/marked-vampires-design.md §3). The
 * chosen Assamite's controller is the one who can take the rush.
 */
const assamitesInPlay = (state: GameState): MinionState[] =>
  state.seats
    .flatMap((s) => (s.ousted ? [] : s.minions))
    // "Assamite" is the V5 Banu Haqim clan (the Priority Contract trap).
    .filter((m) => m.kind === "vampire" && m.clan === "Banu Haqim");
const contractBase = compileSpec(specByName("Contract"));
const contract: CardHandler = {
  ...contractBase,
  options(card, ctx) {
    // "Choose an Assamite" — with none in play there is nothing to choose,
    // so the card cannot be played.
    if (assamitesInPlay(ctx.state).length === 0) return [];
    return contractBase.options?.(card, ctx) ?? [];
  },
  resolve(play, ops) {
    contractBase.resolve?.(play, ops);
    ops.raiseChoice({ seat: play.seat, cardName: "Contract", cardId: play.card.id, key: "assamite" });
  },
  choiceOptions(frame, state) {
    return assamitesInPlay(state).map((m) => ({
      id: `choice:Contract:${frame.cardId}:assamite:${m.id}`,
      kind: "answerChoice" as const,
      label: `Contract: choose ${m.name}`,
      params: { minion: m.id },
    }));
  },
  applyChoice(frame, choice, ops) {
    const chosen = choice.params["minion"];
    const entry = findEntryById(ops.state, frame.cardId);
    if (entry && chosen) entry.chosen = chosen;
  },
};

/**
 * Priority Contract (101487) — two picks at play time, so its options
 * enumerate (chosen Assamite × prey minion) pairs rather than the single
 * target `attach` produces; the Assamite lands in `entry.chosen`, which
 * the compiled rush grant reads back. "If the attached minion is about to
 * leave the ready region, you can burn this card to gain 3 pool" is a
 * ChoiceFrame on the new onLeaveReady hook — asked before the departure,
 * which is what "about to" buys you: the pool arrives even though the
 * card would be lost with a burned bearer.
 */
const priorityContract: CardHandler = {
  ...compileSpec(specByName("Priority Contract")),
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seatControlsCopy(ctx.state, ctx.seat, "Priority Contract")) return [];
    const assamites = seat.minions.filter(
      // "Assamite" is the V5 Banu Haqim clan — the name the registry and
      // the phase-7 crypt importer use. Filtering on the legacy name
      // matched no imported vampire (docs/lock-grant-locations-design.md §7).
      (m) => m.kind === "vampire" && m.clan === "Banu Haqim" && isReady(m),
    );
    if (assamites.length === 0) return [];
    const prey = getSeat(ctx.state, preyOf(ctx.state, ctx.seat));
    const options: LegalOption[] = [];
    for (const a of assamites) {
      for (const t of prey.minions) {
        if (!isReady(t)) continue;
        options.push({
          id: `play:Priority Contract:-:-:${a.id}:${t.id}:${card.id}`,
          kind: "playCard",
          label: `Priority Contract: ${a.name} contracted to hunt ${t.name}`,
          card: card.id,
          name: "Priority Contract",
          minion: null,
          mode: null,
          params: { chosen: a.id, target: t.id },
        });
      }
    }
    return options;
  },
  resolve(play, ops) {
    const target = play.params["target"];
    const chosen = play.params["chosen"];
    if (!target || !chosen) throw new Error("Priority Contract: no pair chosen");
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: target,
      statics: {},
      tags: ["Priority Contract", "contract"],
      // On a prey minion, but it answers to the Methuselah who played it
      // (p. 16) — including the rush it grants.
      controller: play.seat,
    });
    const entry = findEntryById(ops.state, play.card.id);
    if (entry) entry.chosen = chosen;
  },
  onLeaveReady(entry, owner, info, ops) {
    if (info.minion !== owner.minion) return; // only its own bearer
    ops.raiseChoice({
      seat: entry.controller ?? owner.seat,
      cardName: "Priority Contract",
      cardId: entry.card.id,
      key: "cashOut",
      optional: true,
    });
  },
  choiceOptions(frame) {
    return [
      {
        id: `choice:Priority Contract:${frame.cardId}:cashOut:yes`,
        kind: "answerChoice" as const,
        label: "Priority Contract: burn it to gain 3 pool",
        params: {},
      },
    ];
  },
  applyChoice(frame, _choice, ops) {
    // A burned bearer takes its attached cards with it (p. 11) while the
    // question is still open, so the card may already be gone — the 3
    // pool is the point of asking before the departure either way.
    if (findEntryById(ops.state, frame.cardId)) ops.burnPermanent(frame.cardId);
    ops.emit({ type: "PoolGained", seat: frame.seat, amount: 3 });
  },
};

// --- Archetypes (docs/archetypes-design.md) -------------------------------

/**
 * The Disciplines a card required to play it, resolved against the vampire
 * that played it (docs/archetypes-design.md §3).
 *
 * A mode's requirement is one code, `{ all: [...] }` ("requires both"), or
 * a plain array meaning "any one of these". Only the third is ambiguous —
 * the engine never records which one was used, because nothing until
 * Dabbler needed to know. `already` is the set counted so far, so an
 * "any one of" contributes an uncounted Discipline where it can.
 */
function disciplinesUsedBy(
  cardName: string,
  actor: MinionState,
  already: Set<string>,
): string[] {
  const spec = cardSpecs.find((s) => s.name === cardName);
  if (!spec) return [];
  const has = (d: string): boolean => disciplinesOf(actor)[d] !== undefined;
  const out: string[] = [];
  for (const mode of spec.modes) {
    const req = mode.discipline;
    if (req === null) continue;
    if (typeof req === "string") {
      out.push(req);
    } else if (Array.isArray(req)) {
      // "Any one of these": exactly one was used. Prefer one not counted
      // yet, and never one the vampire does not actually have.
      const owned = req.filter(has);
      const fresh = owned.find((d) => !already.has(d));
      const chosen = fresh ?? owned[0];
      if (chosen !== undefined) out.push(chosen);
    } else {
      out.push(...req.all); // "requires all" — all of them were used
    }
  }
  return out;
}

/**
 * Dabbler (100485) — "Once each turn, after an action (successful or not)
 * is resolved during which this vampire used 3 or more Disciplines to play
 * cards, this vampire can either burn 1 blood to unlock or gain 1 blood."
 *
 * No new engine state: `ActionFrame.played` already records every card a
 * minion played during the action, and the specs are in this module, so
 * the Disciplines are a lookup rather than something the kernel has to
 * carry.
 */
const dabbler: CardHandler = {
  ...compileSpec(specByName("Dabbler")),
  onActionResolved(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer) return;
    const af = ops.action();
    if (!af || af.actionId !== info.actionId) return;
    const used = new Set<string>();
    for (const p of af.played) {
      if (p.minion !== bearer.id) continue;
      for (const d of disciplinesUsedBy(p.card, bearer, used)) used.add(d);
    }
    if (used.size < 3) return;
    ops.raiseChoice({
      seat: entry.controller ?? owner.seat,
      cardName: "Dabbler",
      cardId: entry.card.id,
      key: "dabble",
      params: { minion: bearer.id },
      optional: true,
    });
  },
  choiceOptions(frame, state) {
    const bearer = findMinion(state, frame.params["minion"] ?? "");
    if (!bearer) return [];
    const options: LegalOption[] = [];
    // "Burn 1 blood to unlock" is only a thing for a locked vampire that
    // has the blood; an unlocked Dabbler simply takes the gain.
    if (bearer.locked && bearer.blood >= 1) {
      options.push({
        id: `choice:Dabbler:${frame.cardId}:dabble:unlock`,
        kind: "answerChoice" as const,
        label: `Dabbler: ${bearer.name} burns 1 blood to unlock`,
        params: { how: "unlock" },
      });
    }
    options.push({
      id: `choice:Dabbler:${frame.cardId}:dabble:gain`,
      kind: "answerChoice" as const,
      label: `Dabbler: ${bearer.name} gains 1 blood`,
      params: { how: "gain" },
    });
    return options;
  },
  applyChoice(frame, choice, ops) {
    const minion = frame.params["minion"];
    if (!minion) throw new Error("Dabbler: no bearer");
    const entry = findEntryById(ops.state, frame.cardId);
    if (entry) entry.usedThisTurn = true;
    if (choice.params["how"] === "unlock") {
      ops.emit({ type: "BloodBurned", minion, amount: 1 });
      ops.emit({ type: "MinionUnlocked", minion });
      return;
    }
    ops.emit({ type: "BloodGained", minion, amount: 1 });
  },
};

/**
 * Monster (101242) — "Once each turn after a combat involving this vampire
 * ends, this vampire can burn 1 blood to unlock if the opposing minion is
 * not ready."
 *
 * "The opposing minion" is whichever combatant is not the bearer, and "not
 * ready" covers both torpor and having been burned outright — a minion
 * that has left play is certainly not ready, so `findMinion` returning
 * nothing satisfies the condition rather than aborting it.
 */
const monster: CardHandler = {
  ...compileSpec(specByName("Monster")),
  onCombatEnded(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer || !bearer.locked || bearer.blood < 1) return;
    const otherId =
      info.acting === bearer.id ? info.opposing : info.opposing === bearer.id ? info.acting : null;
    if (otherId === null) return; // this combat did not involve the bearer
    const other = findMinion(ops.state, otherId);
    // Burned, in torpor or GOING to torpor — none of them is ready. This
    // read `!other.inTorpor`, which missed an opponent held in Minor Boon's
    // window (docs/archetypes-design.md §7).
    if (other && isReady(other)) return;
    ops.raiseChoice({
      seat: entry.controller ?? owner.seat,
      cardName: "Monster",
      cardId: entry.card.id,
      key: "prowl",
      params: { minion: bearer.id },
      optional: true,
    });
  },
  choiceOptions(frame, state) {
    const bearer = findMinion(state, frame.params["minion"] ?? "");
    if (!bearer || !bearer.locked || bearer.blood < 1) return [];
    return [
      {
        id: `choice:Monster:${frame.cardId}:prowl:yes`,
        kind: "answerChoice" as const,
        label: `Monster: ${bearer.name} burns 1 blood to unlock`,
        params: {},
      },
    ];
  },
  applyChoice(frame, _choice, ops) {
    const minion = frame.params["minion"];
    if (!minion) throw new Error("Monster: no bearer");
    const entry = findEntryById(ops.state, frame.cardId);
    if (entry) entry.usedThisTurn = true;
    ops.emit({ type: "BloodBurned", minion, amount: 1 });
    ops.emit({ type: "MinionUnlocked", minion });
  },
};

/**
 * Perfectionist (101388) — "Once each turn, this vampire can gain 1 blood
 * after performing a successful action during which no reaction cards were
 * played."
 *
 * "No reaction cards were played" is unqualified — by ANYONE, not just by
 * the acting Methuselah — so it reads the whole of `ActionFrame.played`
 * rather than filtering to the bearer. A reaction is always played by a
 * minion, so it is always recorded there.
 */
const perfectionist: CardHandler = {
  ...compileSpec(specByName("Perfectionist")),
  onActionResolved(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (!info.success || info.acting !== owner.minion) return;
    const af = ops.action();
    if (!af || af.actionId !== info.actionId) return;
    const anyReaction = af.played.some((p) => {
      const spec = cardSpecs.find((s) => s.name === p.card);
      return spec?.cardType === "reaction" || spec?.cardType === "modifierOrReaction";
    });
    if (anyReaction) return;
    ops.raiseChoice({
      seat: entry.controller ?? owner.seat,
      cardName: "Perfectionist",
      cardId: entry.card.id,
      key: "flawless",
      params: { minion: owner.minion },
      optional: true,
    });
  },
  choiceOptions(frame, state) {
    const bearer = findMinion(state, frame.params["minion"] ?? "");
    if (!bearer) return [];
    return [
      {
        id: `choice:Perfectionist:${frame.cardId}:flawless:yes`,
        kind: "answerChoice" as const,
        label: `Perfectionist: ${bearer.name} gains 1 blood`,
        params: {},
      },
    ];
  },
  applyChoice(frame, _choice, ops) {
    const minion = frame.params["minion"];
    if (!minion) throw new Error("Perfectionist: no bearer");
    const entry = findEntryById(ops.state, frame.cardId);
    if (entry) entry.usedThisTurn = true;
    ops.emit({ type: "BloodGained", minion, amount: 1 });
  },
};

/**
 * Rebel (101564) — "Once each turn, if they block a titled vampire or a
 * political action, this vampire gains 1 blood before block resolution."
 *
 * The only one of the four that is NOT a choice: it says "gains", not "can
 * gain", so it fires from the hook with nothing asked. Raising a choice
 * frame for a mandatory effect would be a decision point with one answer.
 *
 * "Before block resolution" is why it hangs off `onBlockDeclared` — the
 * blood arrives whether the block goes on to succeed or fail.
 */
const rebel: CardHandler = {
  ...compileSpec(specByName("Rebel")),
  onBlockDeclared(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (info.blocker !== owner.minion) return;
    const acting = findMinion(ops.state, info.acting);
    const af = ops.action();
    // The frame's flag, not the card's printed type: a political action is
    // a type of action whatever provided it (p. 24), and a granted one has
    // no card. docs/granted-action-requirements-design.md §4
    const isPolitical = af?.political === true;
    const isTitled = acting !== null && acting.kind === "vampire" && acting.title !== null;
    if (!isPolitical && !isTitled) return;
    entry.usedThisTurn = true;
    ops.emit({ type: "BloodGained", minion: owner.minion, amount: 1 });
  },
};

/**
 * The wave 107 archetypes all end the same way: "once per turn … this
 * vampire gains 1 blood from the blood bank". Automatic — none says "can"
 * or "may" — so, like Rebel, no question is asked (§4). The use is spent
 * when the blood is taken, as §1 has it.
 */
function archetypeGain(entry: PermanentInPlay, minion: MinionId, ops: EngineOps): void {
  entry.usedThisTurn = true;
  ops.emit({ type: "BloodGained", minion, amount: 1 });
}

/**
 * Bravo (100247) — "Once per turn, when this vampire successfully performs
 * an action to enter combat with another, he or she gains 1 blood from the
 * blood bank when the combat ends, if he or she is still ready."
 *
 * The rush's own combat carries its actor (`CombatFrame.rushBy`), so a
 * block's combat — where the rush did NOT succeed — and a combat a card
 * queued are not this one. "Still ready" is `isReady`. A vampire GOING to
 * torpor is not ready yet, but one a Minor Boon keeps out never stopped
 * being ready, so it is paid then (owner ruling 2026-10-23,
 * docs/archetypes-design.md §7.5).
 */
const bravo: CardHandler = {
  ...compileSpec(specByName("Bravo")),
  onCombatEnded(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (info.rushBy !== owner.minion) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer || !isReady(bearer)) return;
    archetypeGain(entry, bearer.id, ops);
  },
  onTorporPrevented(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (info.minion !== owner.minion || info.rushBy !== owner.minion) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer || !isReady(bearer)) return;
    archetypeGain(entry, bearer.id, ops);
  },
};

/**
 * Capitalist (100292) — "Once per turn, when this vampire successfully
 * bleeds his or her prey, he or she gains 1 blood from the bank."
 *
 * "Successfully bleeds" is the rulebook's own term: the action succeeds AND
 * the bleed amount is 1 or more (p. 21), which is exactly when
 * `onBleedSuccess` fires. A bleed redirected away from the prey is not a
 * bleed of the prey. The gain comes before the after-resolution window
 * [ANK 20190113].
 */
const capitalist: CardHandler = {
  ...compileSpec(specByName("Capitalist")),
  onBleedSuccess(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (info.actingMinion !== owner.minion) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer || info.target !== preyOf(ops.state, bearer.controller)) return;
    archetypeGain(entry, bearer.id, ops);
  },
};

/**
 * Creep Show (100442) — "Once per turn, when a minion opposing this vampire
 * in combat dodges or ends combat as a strike, this vampire gains 1 blood
 * from the blood bank."
 *
 * Read off the strike as it RESOLVES (`onStrikeResolved`): a dodge chosen
 * opposite a "combat ends" strike never resolves, because combat ends
 * first (p. 33), so it pays nothing.
 */
const creepShow: CardHandler = {
  ...compileSpec(specByName("Creep Show")),
  onStrikeResolved(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (info.opposing !== owner.minion) return;
    if (!info.strike.dodge && !info.strike.combatEnds) return;
    if (!findMinion(ops.state, owner.minion)) return;
    archetypeGain(entry, owner.minion, ops);
  },
};

/**
 * Guru (100872) — "Once per turn, when this vampire calls a referendum and
 * it passes, he or she gains 1 blood from the blood bank."
 *
 * "The blood is gained after the referendum effects are applied" [LSJ
 * 20090115-2] — which is where `onReferendumPassed` fires.
 */
const guru: CardHandler = {
  ...compileSpec(specByName("Guru")),
  onReferendumPassed(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (info.callingMinion !== owner.minion) return;
    if (!findMinion(ops.state, owner.minion)) return;
    archetypeGain(entry, owner.minion, ops);
  },
};

/**
 * Sociopath (101823) — "Once per turn, when this vampire remains ready and
 * burns a minion in combat or sends a vampire to torpor in combat, he or
 * she gains 1 blood from the blood bank."
 *
 * "Remains ready" can only be answered once the damage is all in: strikes
 * resolve simultaneously but damage is applied acting-minion-first (p. 29),
 * so when the first combatant leaves, the second has not taken its damage
 * yet. Two paths, so the question is asked at the right moment on each:
 *
 * - the opponent left DURING the combat (`leftReady`) → at combat end;
 * - the opponent was GOING to torpor (Minor Boon's window) → when it
 *   arrives, which is after the combat, and only if nobody kept it out.
 *
 * "This vampire burns … or sends" means THIS VAMPIRE's strike did it (owner
 * ruling 2026-10-23): `by` on both paths. A retainer's damage, an
 * environmental one, or the opponent emptying itself pays nothing.
 */
const sociopath: CardHandler = {
  ...compileSpec(specByName("Sociopath")),
  onCombatEnded(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    const other =
      info.acting === owner.minion ? info.opposing : info.opposing === owner.minion ? info.acting : null;
    if (other === null) return;
    if (!info.leftReady.some((l) => l.minion === other && l.by === owner.minion)) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer || !isReady(bearer)) return;
    archetypeGain(entry, bearer.id, ops);
  },
  onCombatLeave(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null) return;
    if (info.other !== owner.minion || info.by !== owner.minion) return;
    // Still mid-combat: `onCombatEnded` decides, once the damage is in.
    const live = ops.state.frames.some(
      (f) => f.kind === "combat" && (f.acting === info.leaver || f.opposing === info.leaver),
    );
    if (live) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer || !isReady(bearer)) return;
    archetypeGain(entry, bearer.id, ops);
  },
};

/**
 * Traditionalist (102005) — "Once per turn, when this vampire casts his or
 * her votes or ballots against a referendum and the referendum fails, he or
 * she gains 1 blood from the blood bank."
 *
 * Read off the cast record: every vote a vampire casts carries it as
 * `minion`, title, granted and bought votes alike, so `votedAgainst` is
 * exactly "this vampire cast against". A forced fail (Yoruba Shrine) is a
 * fail. A cancelled referendum is not: it never resolves (crypt-wave-6 §3).
 * A vote un-cast by an abstention was never cast. No "if ready" is printed.
 * docs/vampire-votes-design.md §5
 */
const traditionalist: CardHandler = {
  ...compileSpec(specByName("Traditionalist")),
  onReferendumLost(entry, owner, info, ops) {
    if (entry.usedThisTurn || owner.minion === null || info.how !== "failed") return;
    if (!info.votedAgainst.includes(owner.minion)) return;
    const bearer = findMinion(ops.state, owner.minion);
    if (!bearer) return;
    archetypeGain(entry, bearer.id, ops);
  },
};

/** Vampires Tribunal Judgment may choose for `seat`, with the votes each
 *  cast: those in the most recent tallied referendum, when that was since
 *  `seat`'s last turn ("your last turn does not qualify, your current turn
 *  does" [LSJ 20020429]). The play gate and the terms both ask this, so
 *  they cannot disagree [LSJ 20100129]. */
function tribunalTargets(state: GameState, seat: SeatId): Array<{ minion: MinionState; votes: number }> {
  const last = state.lastReferendum;
  if (!last) return [];
  const ended = getSeat(state, seat).lastTurnEnded;
  if (ended !== undefined && last.turnNumber <= ended) return [];
  const out: Array<{ minion: MinionState; votes: number }> = [];
  for (const [id, votes] of Object.entries(last.votesByMinion)) {
    const m = findMinion(state, id);
    if (m && m.kind === "vampire" && votes > 0) out.push({ minion: m, votes });
  }
  return out;
}

/**
 * Tribunal Judgment (102022) — "Choose a vampire who cast any votes in the
 * most recent referendum (must be since your last turn). Successful
 * referendum means that vampire takes X damage, where X is the number of
 * votes he or she cast in that previous referendum."
 *
 * X is fixed in the TERMS: this card's own referendum is tallied before it
 * is applied, and the tally replaces `lastReferendum`. Damage outside
 * combat is the environmental path, as for every other referendum that
 * damages (docs/outside-combat-design.md). docs/vampire-votes-design.md §5
 */
const tribunalBase = compileSpec(specByName("Tribunal Judgment"));
const tribunalJudgment: CardHandler = {
  ...tribunalBase,
  options(card, ctx) {
    // "Cannot be used or played if the conditions for the terms … cannot be
    // met (e.g. no legal selection)" [LSJ 20100129].
    if (tribunalTargets(ctx.state, ctx.seat).length === 0) return [];
    return tribunalBase.options?.call(this, card, ctx) ?? [];
  },
  referendumTerms(frame, state) {
    return tribunalTargets(state, frame.caller).map(({ minion, votes }) => ({
      id: `terms:${minion.id}`,
      kind: "chooseTerms" as const,
      label: `${minion.name} (${minion.controller}) takes ${votes} damage`,
      params: { target: minion.id, x: String(votes) },
    }));
  },
  applyReferendum(frame, ops) {
    const m = findMinion(ops.state, frame.terms["target"] ?? "");
    const x = Number(frame.terms["x"] ?? "0");
    if (m && x > 0) ops.applyEnvironmentalDamage(m.id, x, false);
  },
};

/** The calling vampire, when an action modifier "only usable during a
 *  referendum before votes and ballots are cast" can be played: only the
 *  acting minion plays action modifiers (p. 28), nothing is cast yet, and
 *  the referendum is not passing automatically, where nothing is ever cast
 *  [PIB 20150105] [LSJ 19980107]. */
function beforeVotesCaller(ctx: PlayContext): MinionState | null {
  if (ctx.window !== "referendum.polling") return null;
  const ref = ctx.referendum;
  if (!ref || !referendumOpenToPlay(ref, { beforeVotes: true }) || ctx.seat !== ref.caller) return null;
  return ref.callingMinion ? findMinion(ctx.state, ref.callingMinion) : null;
}

/**
 * Emissary (100638) — "Requires a ready baron. Only usable during a
 * referendum before votes and ballots are cast. Choose a ready unlocked
 * anarch you control. Lock the chosen anarch. That anarch gains 3 votes.
 * Any Camarilla vampire older than that anarch can lock to cancel that
 * anarch's votes and ballots."
 *
 * The 3 votes are the anarch's own, so they join its group. The cancel is
 * an open offer on the referendum frame, taken with `cancelVotes`, and it
 * cancels the anarch's votes the way the abstain cards do. "Counts as
 * requiring an Anarch" [LSJ 20080603] has no reader in the pool.
 * docs/vampire-votes-design.md §5
 */
const emissary: CardHandler = {
  ...compileSpec(specByName("Emissary")),
  options(card, ctx) {
    const caller = beforeVotesCaller(ctx);
    if (!caller) return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (!seat.minions.some((m) => m.kind === "vampire" && isReady(m) && m.title === "baron")) {
      return [];
    }
    return seat.minions
      .filter((m) => m.kind === "vampire" && m.sect === "anarch" && isReady(m) && !m.locked)
      .map((m) => ({
        id: playOptionId(this.name, null, caller.id, m.id, card.id),
        kind: "playCard" as const,
        label: `${this.name} — lock ${m.name} for 3 votes`,
        card: card.id,
        name: this.name,
        minion: caller.id,
        mode: null,
        params: { target: m.id },
      }));
  },
  resolve(play, ops) {
    // Re-derived: the anarch can have locked or left the ready region while
    // the card was in its as-played window.
    const m = findMinion(ops.state, play.params["target"] ?? "");
    if (!m || m.controller !== play.seat || m.sect !== "anarch" || !isReady(m) || m.locked) return;
    ops.emit({ type: "MinionLocked", minion: m.id });
    ops.grantVotes({ minion: m.id }, 3);
    ops.offerVoteCancel(m.id, "camarilla", true);
  },
};

/**
 * Disarming Presence (100550) — "Only usable during a referendum before any
 * votes or ballots are cast. [pre] When a vampire votes in this referendum,
 * lock him or her. [PRE] As above, but do not lock your vampires when they
 * cast their votes."
 *
 * The engine locks at the cast, because only a cast says which vampire
 * voted [RTR 19970425]. Locking is a side effect, so a locked vampire still
 * votes [RTR 19941109]. docs/vampire-votes-design.md §5
 */
const disarmingPresence: CardHandler = {
  ...compileSpec(specByName("Disarming Presence")),
  options(card, ctx) {
    const caller = beforeVotesCaller(ctx);
    const pre = caller ? disciplinesOf(caller)["pre"] : undefined;
    if (!caller || !pre) return [];
    const levels: Array<NonNullable<CardPlayFrame["mode"]>> =
      pre === "superior" ? ["basic", "superior"] : ["basic"];
    return levels.map((level) => ({
      id: playOptionId(this.name, level, caller.id, card.id),
      kind: "playCard" as const,
      label:
        level === "superior"
          ? `${this.name} (PRE) — lock every other Methuselah's vampire as it votes`
          : `${this.name} (pre) — lock every vampire as it votes`,
      card: card.id,
      name: this.name,
      minion: caller.id,
      mode: level,
      params: {},
    }));
  },
  resolve(play, ops) {
    ops.lockVampiresOnVote(play.mode === "superior" ? play.seat : undefined);
  },
};

/** The referendum a choice frame was raised inside, if any. */
function referendumOf(state: GameState): Extract<GameState["frames"][number], { kind: "referendum" }> | null {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i];
    if (f && f.kind === "referendum") return f;
  }
  return null;
}

/** Which way a vampire's group goes now: a direction a card fixed, else its
 *  first cast, else null (`voteGroup`'s reading, docs/vote-changing-design.md
 *  §2). Turning a group the way it already goes changes nothing, so the
 *  vote-changing cards do not offer it. */
function groupDirection(
  rf: NonNullable<ReturnType<typeof referendumOf>>,
  minion: MinionId,
): boolean | null {
  return rf.votesChangedTo?.[minion] ?? rf.votes.find((v) => v.minion === minion)?.inFavor ?? null;
}

/**
 * Kindred Coercion (101049) superior — "you may change the votes and ballots
 * that the affected vampires cast to votes and ballots of your choice
 * instead." The play, its X targets and its basic abstain compile from the
 * spec; what happens to each target is the card's effect, asked at
 * resolution, one choice frame per target (docs/vote-changing-design.md §2).
 * "Abstain" is the basic effect and always available; a direction is offered
 * only if it changes something.
 */
const kindredCoercion: CardHandler = {
  ...compileSpec(specByName("Kindred Coercion")),
  choiceOptions(frame, state) {
    if (frame.key !== "coerce") return [];
    const rf = referendumOf(state);
    const t = findMinion(state, frame.params["target"] ?? "");
    if (!rf || !t) return [];
    const out: LegalOption[] = [
      {
        id: `choice:Kindred Coercion:${frame.cardId}:coerce:abstain`,
        kind: "answerChoice",
        label: `Kindred Coercion: ${t.name} abstains`,
        params: { answer: "abstain" },
      },
    ];
    const now = groupDirection(rf, t.id);
    for (const inFavor of [true, false]) {
      if (now === inFavor) continue;
      const dir = inFavor ? "for" : "against";
      out.push({
        id: `choice:Kindred Coercion:${frame.cardId}:coerce:${dir}`,
        kind: "answerChoice",
        label: `Kindred Coercion: ${t.name}'s votes go ${dir}`,
        params: { answer: dir },
      });
    }
    return out;
  },
  applyChoice(frame, choice, ops) {
    const target = frame.params["target"];
    if (!target || !findMinion(ops.state, target)) return;
    const answer = choice.params["answer"];
    if (answer === "abstain") ops.forceAbstain(target);
    else ops.changeVotes(target, answer === "for");
  },
};

/**
 * Distant Friend (100559) — the action and its trip into play compile from
 * the spec (`putInPlayOnSuccess.chooseVampire`, which writes the chosen
 * vampire on the entry). This is the other half: "You may burn this card
 * during a referendum to change the votes and ballots of the chosen vampire
 * to votes and ballots of your choice"; superior adds "you can force the
 * chosen vampire to cast his or her votes and ballots when you burn this
 * card".
 *
 * Any referendum, its controller's to use, never one passing automatically
 * [PIB 20150105]. If the chosen vampire has left play the card stays and the
 * burn is not offered (owner ruling 2026-10-24). A direction is offered only
 * if it changes something, and the forced cast only if the vampire has votes
 * it may still cast that way. docs/vote-changing-design.md
 */
const distantFriend: CardHandler = {
  ...compileSpec(specByName("Distant Friend")),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "referendum.polling") return [];
    const ref = ctx.referendum;
    if (!ref || !referendumOpenToPlay(ref) || ctx.seat !== (entry.controller ?? owner.seat)) return [];
    const t = entry.chosenMinion ? findMinion(ctx.state, entry.chosenMinion) : null;
    if (!t || !isReady(t) || ref.abstaining?.includes(t.id)) return [];
    if (!hasVoice(ctx.state, ref, t)) return [];
    const now = groupDirection(ref, t.id);
    const superior = entry.tags.includes("superior");
    // What the vampire could still cast from its own source, each way.
    const own = vampireVotes(ctx.state, ref, t);
    const cast = ref.votes
      .filter((v) => v.minion === t.id && v.source === t.id)
      .reduce((n, v) => n + v.count, 0);
    const out: LegalOption[] = [];
    for (const inFavor of [true, false]) {
      const dir = inFavor ? "for" : "against";
      if (now !== inFavor) {
        out.push({
          id: `ability:Distant Friend:${entry.card.id}:${dir}`,
          kind: "useAbility",
          label: `Distant Friend: burn it — ${t.name}'s votes go ${dir}`,
          source: entry.card.id,
          params: { dir },
        });
      }
      const left = own.votes + (inFavor ? own.for : own.against) - cast;
      if (superior && left > 0 && vampireMayVote(ref, t)) {
        out.push({
          id: `ability:Distant Friend:${entry.card.id}:${dir}:cast`,
          kind: "useAbility",
          label: `Distant Friend: burn it — ${t.name} casts ${left} ${dir}`,
          source: entry.card.id,
          params: { dir, cast: "1" },
        });
      }
    }
    return out;
  },
  useAbility(entry, _owner, choice, ops) {
    const target = entry.chosenMinion;
    ops.burnPermanent(entry.card.id);
    if (target && findMinion(ops.state, target)) {
      ops.changeVotes(target, choice.params["dir"] === "for", choice.params["cast"] === "1");
    }
  },
};

function cryptSpecByName(name: string): CardSpec {
  const spec = cryptSpecs.find((s) => s.name === name);
  if (!spec) throw new Error(`no crypt spec named ${name}`);
  return spec;
}

/**
 * Mustafa, The Heir (201026) — "During the polling step of a political
 * action, each older Toreador controlled by another Methuselah can move 1
 * blood from themselves to Mustafa to force him to cast his votes and
 * ballots as that Toreador's controller chooses."
 *
 * The ability is the TOREADOR's, so the deciding seat is the Toreador's
 * controller (`abilityAnySeat`), never Mustafa's. "Older" is strictly
 * higher capacity (p. 6). The effect is Distant Friend superior's
 * primitive, `changeVotes(…, forceCast)`, so votes already cast are turned
 * as well and the last user has the final say [LSJ 20090304-2]. Once per
 * Toreador per referendum (owner ruling 2026-11-10). Not during an
 * automatically passing referendum [PIB 20150105] [LSJ 19980107].
 * docs/first-blood-ventrue-design.md §1
 */
const MUSTAFA = "Mustafa, The Heir (G4)";
const mustafa: CardHandler = {
  ...compileSpec(cryptSpecByName(MUSTAFA)),
  abilityAnySeat: true,
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "referendum.polling" || !owner.minion) return [];
    const rf = ctx.referendum;
    if (!rf || !referendumOpenToPlay(rf)) return [];
    const him = findMinion(ctx.state, owner.minion);
    if (!him || !vampireMayVote(rf, him) || !hasVoice(ctx.state, rf, him)) return [];
    // "…controlled by ANOTHER Methuselah" — another than Mustafa's.
    if (ctx.seat === him.controller) return [];
    const now = groupDirection(rf, him.id);
    const own = vampireVotes(ctx.state, rf, him);
    const cast = rf.votes
      .filter((v) => v.minion === him.id && v.source === him.id)
      .reduce((n, v) => n + v.count, 0);
    const out: LegalOption[] = [];
    for (const t of getSeat(ctx.state, ctx.seat).minions) {
      if (t.kind !== "vampire" || t.clan !== "Toreador" || !isReady(t) || t.blood < 1) continue;
      if (capacityOf(t) <= capacityOf(him)) continue;
      if ((rf.usesThisReferendum ?? []).includes(`${entry.card.id}:${t.id}`)) continue;
      for (const inFavor of [true, false]) {
        const dir = inFavor ? "for" : "against";
        const left = own.votes + (inFavor ? own.for : own.against) - cast;
        // Futile when his whole group already goes this way and nothing is
        // left to cast.
        if (now === inFavor && left <= 0) continue;
        out.push({
          id: `ability:${MUSTAFA}:${entry.card.id}:${t.id}:${dir}`,
          kind: "useAbility",
          label: `${t.name}: move 1 blood to ${him.name} — his votes go ${dir}`,
          source: entry.card.id,
          params: { toreador: t.id, dir },
        });
      }
    }
    return out;
  },
  useAbility(entry, owner, choice, ops) {
    const rf = referendumOf(ops.state);
    const t = findMinion(ops.state, choice.params["toreador"] ?? "");
    if (!rf || !t || !owner.minion || !findMinion(ops.state, owner.minion)) return;
    rf.usesThisReferendum = [...(rf.usesThisReferendum ?? []), `${entry.card.id}:${t.id}`];
    // "Move 1 blood": burned from the Toreador, gained by Mustafa.
    // `BloodGained` clamps at his capacity, so any excess drains to the
    // blood bank (p. 8).
    ops.emit({ type: "BloodBurned", minion: t.id, amount: 1 });
    ops.emit({ type: "BloodGained", minion: owner.minion, amount: 1 });
    ops.changeVotes(owner.minion, choice.params["dir"] === "for", true);
  },
};

/**
 * Kateline Nadasdy (200763) — "During the polling step of a political
 * action, Kateline can burn 1 blood to force a non-acting vampire to
 * abstain." Mustafa's shape with the abstain cards' effect. Her rulings,
 * which win over the ready-only house rule (owner ruling 2026-11-25):
 * usable while locked or in torpor, once per referendum [ANK 20220705]
 * [LSJ 20100705]; it cancels votes and ballots [LSJ 20100311]. Not during
 * an automatically passing referendum, the family's gate [PIB 20150105].
 * docs/first-blood-toreador-design.md §1
 */
const KATELINE = "Kateline Nadasdy (G4)";
const kateline: CardHandler = {
  ...compileSpec(cryptSpecByName(KATELINE)),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "referendum.polling" || !owner.minion || ctx.seat !== owner.seat) return [];
    const rf = ctx.referendum;
    // "…of a POLITICAL ACTION": never a blood hunt.
    if (!rf || rf.variant !== "political" || !referendumOpenToPlay(rf)) return [];
    if ((rf.usesThisReferendum ?? []).includes(entry.card.id)) return [];
    const her = findMinion(ctx.state, owner.minion);
    if (!her || her.blood < 1) return [];
    const out: LegalOption[] = [];
    for (const s of ctx.state.seats) {
      for (const t of s.minions) {
        if (t.kind !== "vampire" || !isReady(t)) continue;
        // "…a NON-ACTING vampire".
        if (t.id === rf.callingMinion || rf.abstaining?.includes(t.id)) continue;
        // Nothing to cast, buy or take back is nothing to abstain from.
        if (!hasVoice(ctx.state, rf, t)) continue;
        out.push({
          id: `ability:${KATELINE}:${entry.card.id}:${t.id}`,
          kind: "useAbility",
          label: `${her.name}: burn 1 blood — ${t.name} abstains`,
          source: entry.card.id,
          params: { target: t.id },
        });
      }
    }
    return out;
  },
  useAbility(entry, owner, choice, ops) {
    const rf = referendumOf(ops.state);
    const target = choice.params["target"] ?? "";
    if (!rf || !owner.minion || !findMinion(ops.state, owner.minion) || !findMinion(ops.state, target)) {
      return;
    }
    rf.usesThisReferendum = [...(rf.usesThisReferendum ?? []), entry.card.id];
    ops.emit({ type: "BloodBurned", minion: owner.minion, amount: 1 });
    ops.forceAbstain(target);
  },
};

/**
 * Epikasta Rigatos (200427) — "You can move an action card Epikasta played
 * from your ash heap to your library after resolution (shuffle
 * afterward)." Only the card of THAT action [ANK 20180628], played the
 * normal way [LSJ 20090430], and an Action card only — a political action
 * card is a different type (owner ruling 2026-11-25). Her card says nothing
 * about torpor, so the ready-only rule applies (owner ruling 2026-11-13).
 * The move empties the ash heap of that card, so it cannot be re-offered.
 * docs/first-blood-toreador-design.md §1
 */
const EPIKASTA = "Epikasta Rigatos (G4)";
const epikasta: CardHandler = {
  ...compileSpec(cryptSpecByName(EPIKASTA)),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "action.afterResolution" || !owner.minion || ctx.seat !== owner.seat) return [];
    const af = ctx.action;
    if (!af || af.acting !== owner.minion || !af.card || af.political) return [];
    const her = findMinion(ctx.state, owner.minion);
    if (!her || !isReady(her)) return [];
    const card = af.card.instance;
    if (!(ctx.registry[card.name]?.costTypes?.(af.card.mode) ?? []).includes("action")) return [];
    if (!(getSeat(ctx.state, owner.seat).ashHeap ?? []).some((c) => c.id === card.id)) return [];
    return [
      {
        id: `ability:${EPIKASTA}:${entry.card.id}:${card.id}`,
        kind: "useAbility",
        label: `${her.name}: move ${card.name} from your ash heap to your library`,
        source: entry.card.id,
        params: { card: card.id },
      },
    ];
  },
  useAbility(_entry, owner, choice, ops) {
    const card = choice.params["card"] ?? "";
    if (!(getSeat(ops.state, owner.seat).ashHeap ?? []).some((c) => c.id === card)) return;
    ops.ashHeapToLibraryBottom(owner.seat, card);
    ops.shuffleLibrary(owner.seat);
  },
};

/**
 * Gustav Breidenstein (200550) — "Gustav can lock during the polling step
 * of ANY referendum to get +5 votes." Any referendum, so a blood hunt too.
 * The votes are Gustav's own, cast with his group (p. 28), so a bar on his
 * votes bars these. His card says nothing about torpor, so the ready-only
 * rule applies (owner ruling 2026-11-13). docs/keepers-of-tradition-design.md §2
 */
const GUSTAV = "Gustav Breidenstein (G4)";
const gustav: CardHandler = {
  ...compileSpec(cryptSpecByName(GUSTAV)),
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "referendum.polling" || !owner.minion || ctx.seat !== owner.seat) return [];
    if (!ctx.referendum) return [];
    const him = findMinion(ctx.state, owner.minion);
    if (!him || !isReady(him) || him.locked) return [];
    return [
      {
        id: `ability:${GUSTAV}:${entry.card.id}:votes`,
        kind: "useAbility",
        label: `${him.name}: lock for +5 votes`,
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(_entry, owner, _choice, ops) {
    if (!owner.minion || !findMinion(ops.state, owner.minion)) return;
    ops.emit({ type: "MinionLocked", minion: owner.minion });
    ops.grantVotes({ minion: owner.minion }, 5);
  },
};

/**
 * Johannes Castelein (200713) — "If a political action card Johannes plays
 * or a referendum he calls is canceled, the Methuselah canceling it burns 2
 * pool." Two engine moments: the card cancelled as played
 * (`onCardCanceled`), and the referendum cancelled (`onReferendumLost` with
 * `how: "cancelled"`). The canceller is recorded by the engine as the
 * cancel happens. A cancel by no Methuselah (an engine shield) charges
 * nobody. A Methuselah cancelling their own Johannes's card pays too: the
 * card names "the Methuselah", not "another". He is the acting minion at
 * both moments, so he is ready. docs/keepers-of-tradition-design.md §2
 */
const JOHANNES = "Johannes Castelein (G4)";
const johannes: CardHandler = {
  ...compileSpec(cryptSpecByName(JOHANNES)),
  onCardCanceled(_entry, owner, info, ops) {
    if (!owner.minion || info.minion !== owner.minion || !info.political) return;
    if (info.by === undefined || getSeat(ops.state, info.by).ousted) return;
    ops.emit({ type: "PoolBurned", seat: info.by, amount: 2 });
  },
  onReferendumLost(_entry, owner, info, ops) {
    if (info.how !== "cancelled" || !owner.minion || info.callingMinion !== owner.minion) return;
    if (info.cancelledBy === undefined || getSeat(ops.state, info.cancelledBy).ousted) return;
    ops.emit({ type: "PoolBurned", seat: info.cancelledBy, amount: 2 });
  },
};

/**
 * Esgrima (100662) — the spec carries the vote lock; this overlay adds
 * "During your discard phase, your predator takes control of Esgrima",
 * The Coven's handover word for word: not optional, nothing asked.
 * docs/keepers-of-tradition-design.md §2
 */
const esgrima: CardHandler = {
  ...compileSpec(specByName("Esgrima")),
  onDiscardPhase(entry, owner, turnSeat, ops) {
    const controller = entry.controller ?? owner.seat;
    if (turnSeat !== controller) return;
    ops.changePermanentControl(entry.card.id, predatorOf(ops.state, controller));
  },
};

/**
 * Victor Donaldson (201438) — "If a card named Golconda: Inner Peace you
 * play is canceled, you can move that card from your ash heap to your
 * library (shuffle afterward)." The cancel filed the card in the ash heap
 * first (docs/out-of-turn-cancels-design.md §5); this offers the move as
 * an optional choice. Victor must be ready: a vampire in torpor uses no
 * abilities. docs/first-blood-ventrue-design.md §1
 */
const VICTOR = "Victor Donaldson (G5)";
const victorDonaldson: CardHandler = {
  ...compileSpec(cryptSpecByName(VICTOR)),
  onCardCanceled(entry, owner, info, ops) {
    if (info.cardName !== "Golconda: Inner Peace" || !owner.minion) return;
    const victor = findMinion(ops.state, owner.minion);
    if (!victor || !isReady(victor) || info.seat !== victor.controller) return;
    const inAsh = (getSeat(ops.state, info.seat).ashHeap ?? []).some((c) => c.id === info.cardId);
    if (!inAsh) return;
    ops.raiseChoice({
      seat: info.seat,
      cardName: VICTOR,
      cardId: entry.card.id,
      key: "recover",
      optional: true,
      params: { card: info.cardId },
    });
  },
  choiceOptions(frame, state) {
    const id = frame.params["card"] ?? "";
    if (!(getSeat(state, frame.seat).ashHeap ?? []).some((c) => c.id === id)) return [];
    return [
      {
        id: `choice:${VICTOR}:${frame.cardId}:recover:${id}`,
        kind: "answerChoice" as const,
        label: `${VICTOR}: move Golconda: Inner Peace to your library and shuffle`,
        params: { card: id },
      },
    ];
  },
  applyChoice(frame, choice, ops) {
    const id = choice.params["card"];
    if (!id) return;
    ops.ashToLibrary(frame.seat, id, "top");
    ops.shuffleLibrary(frame.seat);
  },
};

/**
 * Zane (201501) — "If Zane is not a prince, he can call a referendum to
 * receive (and contest) the title held by a prince as a +1 stealth
 * political action." Benjamin Rose's granted political action, plus:
 *
 * - the gate: not offered while Zane is a prince, nor with no prince to
 *   name [LSJ 20100129]. A contested prince has no title (p. 18), so is
 *   not one;
 * - the terms: which prince, any Methuselah's, re-read at resolution;
 * - the payout: `TitleGranted` with that prince's CITY. Zane loses
 *   primogen (p. 39: one title only), and two claims to one city start the
 *   engine's own title contest (p. 18). docs/first-blood-tremere-design.md §1
 */
const ZANE = "Zane (G5)";
const zaneBase = compileSpec(cryptSpecByName(ZANE));
function princesFor(state: GameState, zaneId: MinionId): MinionState[] {
  const out: MinionState[] = [];
  for (const s of state.seats) {
    if (s.ousted) continue;
    for (const m of s.minions) {
      if (m.id === zaneId || m.kind !== "vampire") continue;
      if (m.title === "prince" && m.titleCity !== undefined) out.push(m);
    }
  }
  return out;
}
const zane: CardHandler = {
  ...zaneBase,
  actionOptions(entry, owner, ctx) {
    const z = owner.minion ? findMinion(ctx.state, owner.minion) : null;
    if (!z || z.title === "prince" || princesFor(ctx.state, z.id).length === 0) return [];
    return zaneBase.actionOptions?.(entry, owner, ctx) ?? [];
  },
  referendumTerms(frame, state) {
    if (!frame.callingMinion) return [];
    return princesFor(state, frame.callingMinion).map((m) => ({
      id: `terms:${m.id}`,
      kind: "chooseTerms" as const,
      label: `${ZANE}: receive and contest the title of ${m.name} (Prince of ${m.titleCity})`,
      params: { target: m.id },
    }));
  },
  applyReferendum(frame, ops) {
    const z = frame.callingMinion ? findMinion(ops.state, frame.callingMinion) : null;
    const prince = findMinion(ops.state, frame.terms["target"] ?? "");
    // Gone, or no longer a prince: the referendum passed with nothing to do.
    if (!z || !prince || prince.title !== "prince" || prince.titleCity === undefined) return;
    ops.emit({ type: "TitleGranted", minion: z.id, title: "prince", city: prince.titleCity });
  },
};

/**
 * Charnas the Imp (100335) — the employ onto any minion and the immunity
 * compile from the spec; this is the rest:
 *
 * - "Charnas inflicts 1 damage on the employer during THEIR unlock phase"
 *   — the employer's controller's, whoever played Charnas. Mandatory.
 *   Outside combat the engine has one damage applier and no prevention
 *   window (§4).
 * - "If the employer is about to be burned, their controller can put
 *   Charnas on another minion" — `burnMinion` sets Charnas aside and asks;
 *   any minion in play at any seat (owner ruling 2026-11-13), or burn.
 *   docs/first-blood-tremere-design.md §1
 */
const CHARNAS = "Charnas the Imp";
const charnas: CardHandler = {
  ...compileSpec(specByName(CHARNAS)),
  movesOffBurningBearer: true,
  onAnyUnlock(_entry, owner, unlockingSeat, ops) {
    const employer = owner.minion ? findMinion(ops.state, owner.minion) : null;
    if (!employer || employer.controller !== unlockingSeat) return;
    ops.applyEnvironmentalDamage(employer.id, 1, false);
  },
  choiceOptions(frame, state) {
    if (frame.key !== "moveOffBurned") return [];
    const from = frame.params["from"];
    const out: LegalOption[] = employTargets(state)
      .filter((t) => t.id !== from)
      .map((t) => ({
        id: `choice:${CHARNAS}:${frame.cardId}:moveOffBurned:${t.id}`,
        kind: "answerChoice" as const,
        label: `${CHARNAS}: put it on ${t.name} (${t.controller})`,
        params: { minion: t.id },
      }));
    out.push({
      id: `choice:${CHARNAS}:${frame.cardId}:moveOffBurned:burn`,
      kind: "answerChoice" as const,
      label: `${CHARNAS}: let it burn`,
      params: {},
    });
    return out;
  },
  applyChoice(frame, choice, ops) {
    if (frame.key !== "moveOffBurned" || !frame.cardId) return;
    const to = choice.params["minion"];
    const holder = ops.state.seats.find((s) => s.permanents.some((p) => p.card.id === frame.cardId));
    if (to && holder && findMinion(ops.state, to)) {
      ops.emit({ type: "PermanentMoved", cardId: frame.cardId, to, controller: holder.id });
      return;
    }
    ops.burnPermanent(frame.cardId);
  },
};

/**
 * The Anarch Free Press (100052) — the intercept clause compiles from the
 * spec; the hunt clause is the bespoke half.
 *
 * "You can lock this card after an Anarch successfully hunts to add 1
 * blood to that Anarch." `onHuntSuccess` is the mirror of onBleedSuccess
 * and fires from the hunt branch of action resolution, which a blocked
 * hunt never reaches — so arriving there IS the success, with no condition
 * to test. "You *can*" makes it an optional ChoiceFrame rather than an
 * automatic trigger, and `raiseChoice` queues it until the action frame
 * has popped (docs/choice-frames-design.md §3).
 *
 * "An Anarch" is unqualified — any Methuselah's, not only this one's,
 * following the Anarch Railroad precedent.
 */
const anarchFreePress: CardHandler = {
  ...compileSpec(specByName("The Anarch Free Press")),
  onHuntSuccess(entry, owner, info, ops) {
    if (entry.locked) return; // it has to be lockable to be locked
    const hunter = findMinion(ops.state, info.actingMinion);
    if (!hunter || hunter.kind !== "vampire" || hunter.sect !== "anarch") return;
    ops.raiseChoice({
      seat: entry.controller ?? owner.seat,
      cardName: "The Anarch Free Press",
      cardId: entry.card.id,
      key: "huntBlood",
      params: { minion: info.actingMinion },
      optional: true,
    });
  },
  choiceOptions(frame, state) {
    const hunter = findMinion(state, frame.params["minion"] ?? "");
    if (!hunter) return []; // burned between the hunt and the question
    return [
      {
        id: `choice:The Anarch Free Press:${frame.cardId}:huntBlood:yes`,
        kind: "answerChoice" as const,
        label: `The Anarch Free Press: lock to add 1 blood to ${hunter.name}`,
        params: {},
      },
    ];
  },
  applyChoice(frame, _choice, ops) {
    const minion = frame.params["minion"];
    if (!minion) throw new Error("The Anarch Free Press: no hunter");
    ops.lockPermanent(frame.cardId);
    ops.emit({ type: "BloodGained", minion, amount: 1 });
  },
};

/**
 * The Black Throne (100172) — the +2 votes clause compiles from the spec;
 * the contract payout is bespoke.
 *
 * "You can lock this card after a minion with a contract for which an
 * Assamite you control is chosen leaves the ready region to gain 1 pool."
 * Every piece already existed: the `contract` tag (Priority Contract
 * carries it), `PermanentInPlay.chosen` (the vampire the contract names),
 * and `onLeaveReady`, which fires BEFORE the departure so the card and its
 * bearer are both still readable.
 *
 * Written against the tag, not against Priority Contract by name — it is
 * the pool's only contract today, but the clause is about contracts.
 * "Assamite" is the V5 Banu Haqim clan.
 */
const blackThrone: CardHandler = {
  ...compileSpec(specByName("The Black Throne")),
  onLeaveReady(entry, owner, info, ops) {
    if (entry.locked) return;
    const seat = entry.controller ?? owner.seat;
    const leaver = findMinion(ops.state, info.minion);
    if (!leaver) return;
    const contracted = leaver.attached.some((p) => {
      if (!p.tags.includes("contract") || !p.chosen) return false;
      const chosen = findMinion(ops.state, p.chosen);
      if (!chosen) return false;
      return (
        chosen.kind === "vampire" && chosen.clan === "Banu Haqim" && chosen.controller === seat
      );
    });
    if (!contracted) return;
    ops.raiseChoice({
      seat,
      cardName: "The Black Throne",
      cardId: entry.card.id,
      key: "contractPayout",
      optional: true,
    });
  },
  choiceOptions(frame) {
    return [
      {
        id: `choice:The Black Throne:${frame.cardId}:contractPayout:yes`,
        kind: "answerChoice" as const,
        label: "The Black Throne: lock to gain 1 pool",
        params: {},
      },
    ];
  },
  applyChoice(frame, _choice, ops) {
    ops.lockPermanent(frame.cardId);
    ops.emit({ type: "PoolGained", seat: frame.seat, amount: 1 });
  },
};

/**
 * Regent (101587) — the attach, the title and the rush all compile from
 * the spec; the diablerie clause is the bespoke part. "If a Sabbat
 * vampire diablerizes this vampire, move this card to the diablerist
 * (before the blood hunt is called)": the onDiablerie hook fires inside
 * commitDiablerie with the victim still in play, so the card moves off
 * before it would burn with its bearer. A non-Sabbat diablerist gets
 * nothing and the title burns with the victim.
 */
const regent: CardHandler = {
  ...compileSpec(specByName("Regent")),
  onDiablerie(entry, owner, info, ops) {
    if (info.bearer === null || info.victim !== info.bearer) return;
    const diablerist = findMinion(ops.state, info.diablerist);
    if (!diablerist || diablerist.sect !== "sabbat") return;
    ops.moveAttachment(entry.card.id, diablerist.id, diablerist.controller);
    // The title is the card; it goes where the card goes (p. 28).
    ops.emit({ type: "TitleLost", minion: owner.minion ?? info.victim });
    ops.emit({ type: "TitleGranted", minion: diablerist.id, title: "regent" });
  },
};

/** Find any card in play by instance id — seat-level or attached. */
function findEntryById(state: GameState, cardId: string): PermanentInPlay | null {
  for (const s of state.seats) {
    const own = s.permanents.find((p) => p.card.id === cardId);
    if (own) return own;
    for (const m of s.minions) {
      const att = m.attached.find((p) => p.card.id === cardId);
      if (att) return att;
    }
  }
  return null;
}

/**
 * Ravnos Carnival (101553) — the first cost source
 * (docs/cost-sources-design.md). "This location comes into play with 1
 * counter for each Ravnos you control. Ravnos you control can use those
 * counters to pay some or all of the blood cost of action cards they
 * play. If this location has no counters, burn it." The paying half is
 * declarative (`costSource` on the card in play, read by the option
 * enumeration and by the payment at resolution); what is bespoke is the
 * headcount at entry — and the fact that a player controlling no Ravnos
 * puts it into play with nothing on it and burns it on arrival, which is
 * what the card says.
 */
const ravnosCarnival: CardHandler = {
  name: "Ravnos Carnival",
  bloodCost: 0,
  poolCost: 1,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    const seat = getSeat(ctx.state, ctx.seat);
    if (seat.pool <= 1) return []; // never oust yourself on a master (p. 9)
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Ravnos Carnival — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    const ravnos = getSeat(ops.state, play.seat).minions.filter(
      (m) => m.kind === "vampire" && m.clan === "Ravnos",
    ).length;
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location", "Ravnos Carnival"],
      counters: ravnos,
      costSource: {
        pays: ["blood"],
        for: "action",
        clan: "Ravnos",
        burnWhenEmpty: true,
      },
    });
    // "If this location has no counters, burn it" — true the instant it
    // arrives when its player controls no Ravnos.
    if (ravnos === 0) ops.burnPermanent(play.card.id);
  },
};

/**
 * Ravnos Cache (101552) — the other half of the cost-source mechanic:
 * pays blood *or* pool, for equipment, and locking it is the price of
 * using the counters. "During your master phase, you can move 1 counter
 * from your pool to this location and add 1 counter (from the blood
 * bank) to it" — 1 pool for 2 counters, once per phase via the p. 16
 * `usedThisPhase` latch, gated on `turnSeat` so an out-of-turn master
 * window during someone else's turn does not trigger it.
 */
const ravnosCache: CardHandler = {
  name: "Ravnos Cache",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Ravnos Cache — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location", "Ravnos Cache"],
      counters: 0,
      costSource: { pays: ["blood", "pool"], for: "equipment", locks: true },
    });
  },
  abilityOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (ctx.seat !== owner.seat || ctx.turnSeat !== owner.seat) return [];
    if (entry.usedThisPhase) return [];
    // The pool counter has to come from somewhere (p. 9).
    if (getSeat(ctx.state, owner.seat).pool <= 1) return [];
    return [
      {
        id: `ability:Ravnos Cache:${entry.card.id}:stock`,
        kind: "useAbility",
        label: "Ravnos Cache: move 1 pool here, and add 1 from the blood bank",
        source: entry.card.id,
        params: {},
      },
    ];
  },
  useAbility(entry, owner, _choice, ops) {
    entry.usedThisPhase = true; // "During your master phase, you can…" (p. 16)
    ops.emit({ type: "PoolBurned", seat: owner.seat, amount: 1 });
    // One counter moved from the pool, one from the blood bank.
    ops.addCounters(entry.card.id, 2);
  },
};

/**
 * Visit from the Capuchin (102126) — the first counter sink
 * (docs/counter-sinks-design.md). "Put this card in play with 4 counters.
 * You get +1 hand size for each counter on this card. Each time you would
 * replace a card other than this card, instead burn 1 counter from this
 * card. Burn this card if it has no counters." Four cards now, four
 * replacements later: the hand size and the hand fall together by one on
 * every intercepted replacement, so nothing ever has to be discarded down.
 */
const visitFromTheCapuchin: CardHandler = {
  name: "Visit from the Capuchin",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Visit from the Capuchin — put in play with 4 counters",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: { handSizePerCounter: true },
      tags: ["Visit from the Capuchin"],
      counters: 4,
      counterSink: { instead: "replacement", burnWhenEmpty: true },
    });
  },
};

/**
 * Weighted Walking Stick (102169) — a combat card that *becomes* a weapon
 * mid-combat (docs/counter-sinks-design.md). The play and the attachment
 * compile from `attachSelfWeapon`; what is bespoke is the weapon strike it
 * offers once in play, which no other card shape provides (the weapon
 * ability normally comes from an equipment card), and its counter
 * depletion: "for each damage inflicted by this strike (even if
 * prevented), burn 1 counter", spent at infliction so prevention never
 * hands them back.
 */
const weightedWalkingStick: CardHandler = (() => {
  const base = compileSpec(specByName("Weighted Walking Stick"));
  return {
    ...base,
    options(card, ctx) {
      // "A minion can have only one Weighted Walking Stick."
      return (base.options?.(card, ctx) ?? []).filter((o) => {
        if (o.kind !== "playCard" || !o.minion) return true;
        const m = findMinion(ctx.state, o.minion);
        return !m?.attached.some((p) => p.tags.includes("Weighted Walking Stick"));
      });
    },
    abilityOptions(entry, owner, ctx) {
      const cf = ctx.combat;
      if (!cf || owner.minion === null) return [];
      if (ctx.window !== "combat.chooseStrike") return [];
      const side =
        cf.acting === owner.minion
          ? ("acting" as const)
          : cf.opposing === owner.minion
            ? ("opposing" as const)
            : null;
      if (!side) return [];
      // "The opposing minion cannot use equipment" (Terror Frenzy).
      if (cf.restrict[side].equipment) return [];
      const chooser = cf.strikes.acting === null ? "acting" : "opposing";
      if (chooser !== side || cf.strikes[side] !== null) return [];
      const committed = cf.committedStrike[side];
      if (committed !== null && committed !== entry.card.id) return [];
      return [
        {
          id: `ability:Weighted Walking Stick:${entry.card.id}:strike`,
          kind: "useAbility",
          label: `Weighted Walking Stick: strike (strength+1, ${entry.counters ?? 0} left)`,
          source: entry.card.id,
          params: {},
        },
      ];
    },
    useAbility(entry, owner, _choice, ops) {
      if (!owner.minion) throw new Error("Weighted Walking Stick: no bearer");
      ops.chooseWeaponStrike(owner.minion, entry.card.id, {
        name: "Weighted Walking Stick",
        damage: null,
        ranged: false,
        handBonus: 1,
        depletes: true,
      });
    },
  } satisfies CardHandler;
})();

/**
 * Wall Street Night, Financial Newspaper (102142) — "During an undirected
 * action, you can lock this location to give a minion you control +1
 * intercept. A minion you control can lock this location to attempt to
 * move 1 counter from an investment card to your pool as a +1 stealth Ⓓ
 * action."
 *
 * The first clause is the ordinary `lockGrant` intercept location with a
 * new `undirectedOnly` gate. The second is a granted action directed at
 * the investment card's controller — and **the V5 pool contains no
 * investment cards at all** (this card is the only one that mentions
 * them), so it correctly enumerates nothing today. The enumeration keys
 * off an "investment" tag, so it starts working the day one exists.
 */
const wallStreetNight: CardHandler = {
  ...compileSpec(specByName("Wall Street Night, Financial Newspaper")),
  actionOptions(entry, owner, ctx) {
    if (ctx.window !== "turn.minion" || ctx.seat !== owner.seat) return [];
    if (entry.locked) return [];
    const options: LegalOption[] = [];
    for (const m of getSeat(ctx.state, owner.seat).minions) {
      if (!canAct(m)) continue;
      if (
        entry.grantedActionUses?.some(
          (u) => u.minion === m.id && u.key === "takeInvestment",
        )
      ) {
        continue;
      }
      for (const s of ctx.state.seats) {
        if (s.ousted) continue;
        for (const p of s.permanents) {
          if (!p.tags.includes("investment") || (p.counters ?? 0) <= 0) continue;
          options.push({
            id: `act:Wall Street Night:${entry.card.id}:invest:${m.id}:${p.card.id}`,
            kind: "useEntryAction",
            label: `${m.name}: take 1 counter from ${p.card.name}`,
            source: entry.card.id,
            minion: m.id,
            params: { target: p.card.id },
          });
        }
      }
    }
    return options;
  },
  useActionOption(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) throw new Error("Wall Street Night: no investment card");
    ops.lockPermanent(entry.card.id); // "lock this location to attempt"
    ops.announceEntryAction(entry, choice.minion, {
      effect: { key: "takeInvestment", params: { target } },
      targetPermanent: target,
      stealth: 1,
    });
  },
  resolveGrantedAction(_entry, af, ops) {
    if (af.grantedEffect?.key !== "takeInvestment") return;
    const target = af.grantedEffect.params["target"];
    if (!target) return;
    ops.removeCounters(target, 1);
    ops.emit({ type: "PoolGained", seat: af.actingSeat, amount: 1 });
  },
};

/** Every vampire in the game carrying at least one hostage counter. */
function hostages(state: GameState): MinionState[] {
  return state.seats
    .flatMap((s) => s.minions)
    .filter((m) => (m.counters?.["hostage"] ?? 0) > 0);
}

/**
 * Carver's Meat Packing and Storage (100303) — the hostage-counter card.
 * "After a vampire with capacity 3 or less goes to torpor, put 1 hostage
 * counter on them. Vampires with any hostage counters cannot be moved to
 * the ready region or be diablerized. Lock during your master phase to
 * add X blood to a ready vampire you control, where X is the number of
 * vampires with any hostage counters. During any unlock phase, any ready
 * vampire can burn 2 blood to burn any vampire's hostage counters. After
 * this card leaves play, burn all the hostage counters."
 *
 * The counters live on `MinionState.counters["hostage"]`; the restriction
 * they impose is asked at the kernel's leave-torpor, rescue and diablerie
 * option sites via `heldHostage`. The placement rides the `onLeaveReady`
 * hook built for the granted-rush family, and the cleanup rides the new
 * `onLeavePlay`.
 */
const carversMeatPacking: CardHandler = {
  name: "Carver's Meat Packing and Storage",
  bloodCost: 0,
  poolCost: 1,
  isMasterCard: true,
  // "…ANY ready vampire can burn 2 blood to burn any vampire's hostage
  // counters": this card answers to every Methuselah, not just its owner.
  abilityAnySeat: true,
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    if (getSeat(ctx.state, ctx.seat).pool <= 1) return [];
    if (seatControlsCopy(ctx.state, ctx.seat, this.name)) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Carver's Meat Packing and Storage — put in play",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["location", "Carver's Meat Packing and Storage"],
    });
  },
  onLeaveReady(_entry, _owner, info, ops) {
    // "After a vampire with capacity 3 or less goes to torpor, put 1
    // hostage counter on them" — torpor only; a burned vampire is gone.
    if (info.how !== "torpor") return;
    const m = findMinion(ops.state, info.minion);
    if (!m || m.kind !== "vampire" || m.capacity > 3) return;
    ops.addMinionCounters(info.minion, "hostage", 1);
  },
  abilityOptions(entry, owner, ctx) {
    const options: LegalOption[] = [];
    if (ctx.window === "turn.master") {
      // "Lock during your master phase to add X blood to a ready vampire
      // you control" — X counted across the whole game.
      if (ctx.seat !== owner.seat || ctx.turnSeat !== owner.seat) return [];
      if (entry.locked) return [];
      const x = hostages(ctx.state).length;
      if (x === 0) return [];
      for (const m of getSeat(ctx.state, owner.seat).minions) {
        if (m.kind !== "vampire" || !isReady(m)) continue;
        options.push({
          id: `ability:Carver's Meat Packing and Storage:${entry.card.id}:feed:${m.id}`,
          kind: "useAbility",
          label: `Carver's: lock to add ${x} blood to ${m.name}`,
          source: entry.card.id,
          params: { do: "feed", target: m.id, x: String(x) },
        });
      }
      return options;
    }
    if (ctx.window === "turn.unlock") {
      // "During ANY unlock phase, ANY ready vampire can burn 2 blood to
      // burn any vampire's hostage counters" — every seat, every phase,
      // and it does not lock the card.
      for (const actor of getSeat(ctx.state, ctx.seat).minions) {
        if (actor.kind !== "vampire" || !isReady(actor) || actor.blood < 2) continue;
        for (const victim of hostages(ctx.state)) {
          options.push({
            id: `ability:Carver's Meat Packing and Storage:${entry.card.id}:free:${actor.id}:${victim.id}`,
            kind: "useAbility",
            label: `Carver's: ${actor.name} burns 2 blood to free ${victim.name}`,
            source: entry.card.id,
            params: { do: "free", actor: actor.id, target: victim.id },
          });
        }
      }
      return options;
    }
    return [];
  },
  useAbility(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) return;
    if (choice.params["do"] === "feed") {
      ops.lockPermanent(entry.card.id);
      ops.emit({
        type: "BloodGained",
        minion: target,
        amount: Number(choice.params["x"] ?? "0"),
      });
      return;
    }
    const actor = choice.params["actor"];
    if (!actor) return;
    ops.emit({ type: "BloodBurned", minion: actor, amount: 2 });
    const victim = findMinion(ops.state, target);
    ops.addMinionCounters(target, "hostage", -(victim?.counters?.["hostage"] ?? 0));
  },
  onLeavePlay(_entry, _owner, ops) {
    // "After this card leaves play, burn all the hostage counters."
    for (const m of hostages(ops.state)) {
      ops.addMinionCounters(m.id, "hostage", -(m.counters?.["hostage"] ?? 0));
    }
  },
};

/** Every Ravnos vampire in the game. */
function allRavnos(state: GameState): MinionState[] {
  return state.seats
    .flatMap((s) => s.minions)
    .filter((m) => m.kind === "vampire" && m.clan === "Ravnos");
}

/**
 * Week of Nightmares (102166) — the last of the bespoke economies.
 * "Only one Week of Nightmares can be played in a game. Put this card in
 * play with 10 nightmare counters. Ravnos get +1 bleed and +1 strength and
 * do not hunt as normal. Any Ravnos can steal 1 blood from another Ravnos
 * as a +1 stealth hunt action. During each Methuselah's unlock phase, that
 * Methuselah can move 1 nightmare counter from this card to a Ravnos. If
 * this card has no counters, each Ravnos burns 1 blood for each nightmare
 * counter on them or is burned, then burn this card and the nightmare
 * counters."
 *
 * **Game-wide uniqueness** is the new piece, and the first of its kind:
 * the event log is the record of what has been played, so the play option
 * asks it whether this card has ever been played by anyone. (Open War
 * wants the same test.) The clan buffs are one global `aura`; "do not hunt
 * as normal" is a new `aura.cannotHunt` read at the hunt option site.
 */
const weekOfNightmares: CardHandler = {
  name: "Week of Nightmares",
  bloodCost: 0,
  poolCost: 0,
  isMasterCard: true,
  abilityAnySeat: true, // "during EACH Methuselah's unlock phase"
  options(card, ctx) {
    if (ctx.window !== "turn.master") return [];
    // "Only one Week of Nightmares can be played in a game" — game-wide,
    // not per-Methuselah, so the event log is the authority.
    const everPlayed = ctx.state.eventLog.some(
      (ev) => ev.type === "CardPlayed" && ev.name === "Week of Nightmares",
    );
    if (everPlayed) return [];
    return [
      {
        id: playOptionId(this.name, null, card.id),
        kind: "playCard",
        label: "Week of Nightmares — put in play with 10 nightmare counters",
        card: card.id,
        name: this.name,
        minion: null,
        mode: null,
        params: {},
      },
    ];
  },
  resolve(play, ops) {
    ops.putPermanentInPlay({
      card: play.card,
      seat: play.seat,
      attachTo: null,
      statics: {},
      tags: ["Week of Nightmares"],
      counters: 10,
      // Unqualified "Ravnos": every Methuselah's, and it cuts both ways.
      aura: {
        scope: "global",
        clan: "Ravnos",
        bleed: 1,
        strength: 1,
        cannotHunt: true,
      },
    });
  },
  abilityOptions(entry, owner, ctx) {
    // "During each Methuselah's unlock phase, THAT Methuselah can move 1
    // nightmare counter from this card to a Ravnos."
    if (ctx.window !== "turn.unlock") return [];
    if (ctx.seat !== ctx.turnSeat) return [];
    if ((entry.counters ?? 0) <= 0) return [];
    if (entry.usedThisPhase) return [];
    void owner;
    return allRavnos(ctx.state).map((m) => ({
      id: `ability:Week of Nightmares:${entry.card.id}:nightmare:${m.id}`,
      kind: "useAbility" as const,
      label: `Week of Nightmares: put a nightmare counter on ${m.name}`,
      source: entry.card.id,
      params: { target: m.id },
    }));
  },
  useAbility(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) return;
    entry.usedThisPhase = true;
    ops.addCounters(entry.card.id, -1);
    ops.addMinionCounters(target, "nightmare", 1);
    if ((entry.counters ?? 0) > 0) return;
    // "If this card has no counters, each Ravnos burns 1 blood for each
    // nightmare counter on them or is burned" — the blood is not optional;
    // a Ravnos who cannot pay is burned.
    for (const m of allRavnos(ops.state)) {
      const n = m.counters?.["nightmare"] ?? 0;
      if (n === 0) continue;
      if (m.blood >= n) {
        ops.emit({ type: "BloodBurned", minion: m.id, amount: n });
      } else {
        ops.burnMinion(m.id);
        continue;
      }
      ops.addMinionCounters(m.id, "nightmare", -n);
    }
    // "…then burn this card and the nightmare counters."
    ops.burnPermanent(entry.card.id);
  },
  actionOptions(entry, _owner, ctx) {
    // "Any Ravnos can steal 1 blood from another Ravnos as a +1 stealth
    // hunt action" — offered to whichever seat is acting.
    if (ctx.window !== "turn.minion") return [];
    const options: LegalOption[] = [];
    for (const actor of getSeat(ctx.state, ctx.seat).minions) {
      if (actor.clan !== "Ravnos" || !canAct(actor)) continue;
      if (
        entry.grantedActionUses?.some(
          (u) => u.minion === actor.id && u.key === "stealRavnosBlood",
        )
      ) {
        continue;
      }
      // "It can target a vampire with no blood. If no blood is stolen, the
      // hunt is unsuccessful, even if the action stays successful"
      // [LSJ 20050720-2] — which is how a Ravnos with no blood can make its
      // mandatory hunt off an empty one. docs/granted-hunts-design.md §3
      for (const victim of allRavnos(ctx.state)) {
        if (victim.id === actor.id) continue;
        // The steal names its victim, so "cannot be the target of other
        // Methuselahs' actions" (Secure Haven) reaches it.
        if (untargetableBy(victim, actor.controller, actor)) continue;
        options.push({
          id: `act:Week of Nightmares:${entry.card.id}:steal:${actor.id}:${victim.id}`,
          kind: "useEntryAction",
          label: `${actor.name}: hunt — steal blood from ${victim.name}`,
          source: entry.card.id,
          minion: actor.id,
          params: { target: victim.id },
          huntAction: true,
        });
      }
    }
    return options;
  },
  useActionOption(entry, _owner, choice, ops) {
    const target = choice.params["target"];
    if (!target) throw new Error("Week of Nightmares: no victim");
    // A HUNT, aimed at the victim: directed at its controller when that is
    // another Methuselah (p. 25), and paid by the engine's `payHunt` —
    // "steal 1" plus hunt value, capped at what the victim has, with every
    // successful-hunt trigger [RTR 20030519] [LSJ 20100915]. The effect key
    // is kept only as the once-per-turn record; there is no
    // `resolveGrantedAction`, or the victim would pay twice.
    // docs/granted-hunts-design.md §3
    ops.announceEntryAction(entry, choice.minion, {
      effect: { key: "stealRavnosBlood", params: { target } },
      actionKind: "hunt",
      targetMinion: target,
      stealth: 1,
      // "Any Ravnos can steal 1 blood …" [LSJ 20080604].
      requires: { clans: ["Ravnos"] },
    });
  },
};

/** name → handler, for the engine constructor. */
/**
 * The queries `compileSpec` answers centrally for every spec-compiled
 * card — "what printed types is this?", "what does it require?", "which
 * printed versions could this minion play?" — filled in for the handful
 * of handlers written entirely by hand, off the flags they already set.
 *
 * Without this a hand-rolled card is INVISIBLE to every card that reasons
 * about OTHER cards, and silently so: a play-cost modifier keyed on
 * "master cards" (Secure Haven) skipped Blood Doll and Vessel, and "equip
 * with an equipment from your hand" skipped .44 Magnum. Nothing asserted
 * any of it, because an option list that is empty for the wrong reason
 * looks exactly like one empty for the right reason.
 *
 * A hand-rolled card with a real requirement or a "Unique." line still
 * has to say so itself; `tests/cards/central-queries.test.ts` pins that
 * every registered handler at least answers with a type.
 */
function backfillCentralQueries(h: CardHandler): void {
  if (!h.costTypes) {
    const types: PlayCostCardType[] = [];
    if (h.isEquipment) types.push("equipment");
    else if (h.isRetainer) types.push("retainer");
    else if (h.isAlly) types.push("ally");
    else if (h.isMasterCard) types.push("master");
    else if (h.isCombatCard) types.push("combat");
    else if (h.isReactionCard) types.push("reaction");
    else if (h.isActionCard) types.push("action");
    h.costTypes = () => types;
  }
  // EVERY equipment card in play must carry the "equipment" tag, because
  // that tag is what "burn an equipment" enumerates on — `actionOnPermanent`
  // (Conceal, Rewilding), `Strike.burnEquipment`, the granted
  // burn-equipment strike, and Anarch Troublemaker's parting shot all test
  // it. Only 2 of the 17 equipment cards tagged themselves, so those four
  // enumerators had been looking at a nearly empty table — a filter empty
  // for the wrong reason, which the fuzz cannot see. Central, so a
  // hand-rolled handler (.44 Magnum) cannot forget it either.
  // "notEquipment" is the printed opt-out ("While in play, this card does
  // not count as equipment" — Living Manse).
  // docs/last-equipment-modifiers-design.md §1
  if (h.isEquipment) {
    const tags = h.permanentTags ?? [];
    if (!tags.includes("equipment") && !tags.includes("notEquipment")) {
      h.permanentTags = [...tags, "equipment"];
    }
    // "+1 bleed for each UNIQUE equipment attached to him" (Hesha
    // Ruhadze) — uniqueness is a printed property of the card, and
    // `currentBleed` reads entries, not the registry. So it is
    // denormalized into the same tag vocabulary that already answers
    // "location / vehicle / ghoul / animal", and centrally, for the
    // reason the "equipment" tag above is: a hand-rolled handler would
    // otherwise be silently missing from the count.
    // docs/crypt-wave-4.md §3
    const tagged = h.permanentTags ?? [];
    if (h.isUnique && !tagged.includes("unique")) {
      h.permanentTags = [...tagged, "unique"];
    }
  }
  if (!h.requiresDisciplines) h.requiresDisciplines = () => [];
  if (!h.requiresClans) h.requiresClans = () => [];
  // EVERY `playCard` option must report what it costs
  // (docs/richer-options-design.md §2). `compileSpec` fills in the LIVE
  // cost for a spec-compiled card; a hand-rolled handler builds its own
  // options and would report none — which is the same silent gap that
  // made `costTypes` skip Blood Doll and .44 Magnum above, and it showed
  // up immediately as an AI happily spending its last pool.
  //
  // The fallback is the handler's own declared cost: the printed price,
  // which for a bespoke card is right in the absence of a modifier. A
  // cost that appears on some cards and not others is worse than none, so
  // this exists to make sure the field is ALWAYS there.
  // And what it would DO (docs/richer-options-design.md §5), attached in
  // the same one place and for the same reason: forty `makeOption` call
  // sites are forty chances to forget, and a summary that appears on some
  // cards and not others is worse than none — an agent would read the
  // unsummarised half as doing nothing at all.
  //
  // A hand-rolled handler answers `undefined` here, and gets an empty
  // list. That is honest rather than wrong: the summary is derived from
  // the SPEC vocabulary, and a bespoke card has no spec to derive it from.
  // Such a card scores as it did before this existed.
  const inner = h.options?.bind(h);
  if (inner) {
    h.options = (card, ctx) =>
      inner(card, ctx).map((o) => {
        if (o.kind !== "playCard") return o;
        const cost = o.cost ?? { blood: h.bloodCost ?? 0, pool: h.poolCost ?? 0 };
        const effects = o.effects ?? h.playEffects?.(o.mode, o.params["variant"]) ?? [];
        return { ...o, cost, effects };
      });
  }
  if (!h.requiresSects) h.requiresSects = () => [];
  // A title-granting political action holds its card until the referendum
  // resolves; that is all `isTitleGrant` ever meant at the two engine
  // sites that read it (docs/pool-drain-design.md §6).
  if (h.isTitleGrant) h.holdsCardForReferendum = true;
  // One printed version, no discipline gate — which is what a hand-rolled
  // handler with no modes means.
  if (!h.modesPlayableBy) h.modesPlayableBy = () => [null];
}

export function buildHandlerRegistry(): HandlerRegistry {
  const registry: HandlerRegistry = {};
  for (const spec of cardSpecs) {
    registry[spec.name] = compileSpec(spec);
  }
  // The crypt. Keyed by name like every other handler — verified to have
  // no duplicate crypt names and no collisions with library card names
  // (docs/crypt-plan.md §3), so this needs no namespacing.
  for (const spec of cryptSpecs) {
    registry[spec.name] = compileSpec(spec);
  }
  // Bespoke handlers and spec-plus-bespoke overlays override compiled specs.
  for (const bespoke of [
    flamingCandle,
    giantsBlood,
    golcondaInnerPeace,
    archonInvestigation,
    anarchTroublemaker,
    theCoven,
    suddenReversal,
    directIntervention,
    darkInfluences,
    notToBe,
    wash,
    emergencyPreparations,
    contingencyPlanning,
    twoWrongs,
    specialReport,
    warningSirens,
    clubZombie,
    guardDuty,
    masqueradeEndangered,
    xtcLacedBlood,
    taintedVitae,
    momentumsEdge,
    gambitAccepted,
    lifeBoon,
    lesserBoon,
    majorBoon,
    minorBoon,
    extremisBoon,
    hostileTakeover,
    malkavianTimeAuction,
    temptationOfGreaterPower,
    repoMan,
    absolutionOfTheDiabolist,
    layLow,
    hideTheMind,
    warsawStation,
    guardianAngel,
    unlicensedTaxicab,
    secureHaven,
    passThroughShadow,
    shadowCast,
    shadowCloak,
    feverPitch,
    theBarrens,
    bloodDoll,
    vessel,
    magnum44,
    doubleDeuce,
    streetRoyals47,
    homunculus,
    freakishConglomeration,
    warGhoul,
    parityShift,
    banishment,
    telepathicVoteCounting,
    yorubaShrine,
    saulotsGuidingWisdom,
    saulotsHealingTouch,
    openWar,
    diaDeLosMuertos,
    ...JUSTICAR_HANDLERS,
    investiture,
    cardinalBenediction,
    dreamsOfTheSphinx,
    doggedPursuit,
    organizedResistance,
    melange,
    powerbaseMadrid,
    underSiege,
    pitOfContemplation,
    theRack,
    nodFragment,
    powerbaseLosAngeles,
    onTheQuiVive,
    aranthebes,
    toreadorGrandBall,
    brujahDebate,
    mobConnections,
    powerbaseMunich,
    creepingSabotage,
    armyOfRats,
    powerbaseMontreal,
    caveOfApples,
    heartrender,
    alamut,
    deadPool,
    constantRevolution,
    smilingJack,
    wasserschloss,
    platinumProtocol,
    dummyCorporation,
    frontalAssault,
    priorityContract,
    contract,
    regent,
    ravnosCarnival,
    ravnosCache,
    visitFromTheCapuchin,
    weightedWalkingStick,
    wallStreetNight,
    carversMeatPacking,
    weekOfNightmares,
    anarchFreePress,
    blackThrone,
    dabbler,
    monster,
    perfectionist,
    rebel,
    bravo,
    capitalist,
    creepShow,
    guru,
    sociopath,
    traditionalist,
    tribunalJudgment,
    emissary,
    disarmingPresence,
    kindredCoercion,
    distantFriend,
    mustafa,
    victorDonaldson,
    gustav,
    johannes,
    esgrima,
    zane,
    charnas,
    kateline,
    epikasta,
    voxDomini,
    auraOfInvincibility,
  ]) {
    registry[bespoke.name] = bespoke;
  }
  for (const h of Object.values(registry)) backfillCentralQueries(h);
  return registry;
}

/** All implemented ids (specs + bespoke handlers) for the support test. */
export const implementedIds: number[] = [
  ...cardSpecs.map((s) => s.krcgId),
  ...cryptSpecs.map((s) => s.krcgId),
  101896, // Sudden Reversal (bespoke)
  100135, // The Barrens (bespoke)
  100199, // Blood Doll (bespoke)
  102113, // Vessel (bespoke)
  100001, // .44 Magnum (bespoke)
  100594, // Dummy Corporation (bespoke)
  100588, // Dreams of the Sphinx (bespoke — counters one-off)
  102230, // Organized Resistance (bespoke — target-another-Anarch)
  101437, // Powerbase: Madrid (bespoke — counter location)
  100037, // Alamut (bespoke — counter location, bleed-success accumulate)
  102299, // Dead Pool (bespoke — counter card, combat-leave accumulate)
  102152, // Wasserschloss Anif, Austria (bespoke — counter location)
  102232, // The Platinum Protocol (bespoke — corruption placer)
  101553, // Ravnos Carnival (bespoke — cost source)
  101552, // Ravnos Cache (bespoke — cost source)
  102126, // Visit from the Capuchin (bespoke — replacement counter sink)
  100303, // Carver's Meat Packing and Storage (bespoke — hostage counters)
  102166, // Week of Nightmares (bespoke — game-wide unique, nightmare counters)
  100921, // Hide the Mind (bespoke — cancel by required discipline)
  100012, // Absolution of the Diabolist (bespoke — referendum after-resolution)
  101075, // Lay Low (bespoke — referendum after-resolution)
  // Wave 99 — out-of-turn cancels (docs/out-of-turn-cancels-design.md)
  100545, // Direct Intervention (bespoke — out-of-turn cancel)
  100493, // Dark Influences (bespoke — out-of-turn cancel + shield)
  101303, // Not to Be (bespoke — out-of-turn cancel of an event)
  102151, // Wash (bespoke — out-of-turn trifle cancel)
  100636, // Emergency Preparations (bespoke — Gehenna cancel / unlock)
  // Wave 100 — bleed redirects (docs/bleed-redirects-design.md)
  100419, // Contingency Planning (bespoke — cancel a redirect, cap the bleed)
  102052, // Two Wrongs (bespoke — out-of-turn trifle redirect + shield)
  // Wave 101 — intercept from masters (docs/master-intercept-design.md)
  101841, // Special Report (bespoke — out-of-turn unlock-and-block + pool grant)
  102147, // Warning Sirens (bespoke — out-of-turn intercept / round dodge)
  101183, // Masquerade Endangered (bespoke — out-of-turn hunt strip)
  101926, // Tainted Vitae (bespoke — reaction to a predator's hunt)
];
