/**
 * Random-playout fuzzing with seeded RNG (CLAUDE.md testing rules).
 * Four seats play random legal moves to game end. Checked throughout:
 *
 *  - the engine always offers at least one option, with unique ids;
 *  - during any action the acting minion is locked (lock-state legality);
 *  - blood stays within [0, capacity] for every minion;
 *  - games terminate (decision cap + engine turn-limit safeguard);
 *  - counter conservation: replaying the event log over the initial
 *    pools/blood reproduces the final state exactly (event-sourcing
 *    integrity);
 *  - every crypt card is in exactly one place, or was removed from the game.
 *
 * Failures report the seed that produced them.
 *
 * This file holds the decks and the checks. Each seed is its own test file,
 * `fuzz/seed-<n>.test.ts`, because Vitest runs files side by side but the
 * tests inside one file in turn. To add a seed, add a file there. Games with
 * real preconstructed decks are in `fuzz-decks.ts`.
 */

import { describe, expect, it } from "vitest";
import type {
  CardInstance,
  DecisionPoint,
  GameState,
  LegalOption,
  MinionState,
} from "../../src/engine/index.ts";
import {
  capacityOf,
  deckGatedIndex,
  effectiveTitle,
  findMinion,
  isDeckGatedWindow,
  rngInt,
  VtesEngine,
} from "../../src/engine/index.ts";
import { versionKey } from "../../src/engine/refusals.ts";
import { makeMinion, testRegistry } from "./fixtures.ts";

/** The built action cards that are "only usable by a locked vampire". */
const BY_LOCKED_VAMPIRE: ReadonlySet<string> = new Set(["Force of Will"]);
const DECISION_CAP = 100_000;
/** Why 15: see `fourSeatGame`. */
export const FUZZ_MAX_TURNS = 15;

/** Wave 134's vampires, dealt with their printed clan, Brujah antitribu. */
const WAVE_134_CRYPT: ReadonlySet<string> = new Set([
  "Amelia (G2)",
  "Salinger (G2)",
  "Alessandro Garcia (G4)",
  "Hugo (G2)",
]);

/** Bundle J's advanced vampires, and the Disciplines that they print. */
const GERMAINE_ADV = "Count Germaine (G4 ADV)";
const MARCUS_ADV = "Marcus Vitel (G3 ADV)";
const GERMAINE_LEVELS = { obf: "basic", cel: "superior", for: "superior", pot: "superior", pre: "superior" } as const;
const MARCUS_LEVELS = { dom: "superior", for: "superior", obf: "superior", obt: "superior", pre: "superior" } as const;

/** Bundle K's Laibon, with their printed clan, title, and capacity. Khalu
 *  starts with the blood that his ability costs. */
const LAIBON: Record<string, Partial<MinionState>> = {
  "Tatu Sawosa (G4)": { clan: "Osebo", capacity: 8 },
  "Amavi (G4)": { clan: "Akunanse", capacity: 8 },
  "Batsheva (G4)": { clan: "Guruhi", capacity: 6 },
  "Cesewayo (G4)": { clan: "Osebo", capacity: 10, title: "magaji" },
  "Aren, Priest of Eshu (G4)": { clan: "Guruhi", capacity: 7 },
  "Nangila Were (G4)": { clan: "Guruhi", capacity: 9 },
  "Khalu (G3)": { clan: "Osebo", capacity: 7, blood: 7 },
  "Shasa Abu Badr (G4)": { clan: "Ishtarri", capacity: 5 },
  "Jibade el-Bahrawi (G4)": { clan: "Ishtarri", capacity: 9 },
  "Ganhuru (G4)": { clan: "Ishtarri", capacity: 7 },
  "Ugadja (G4)": { clan: "Guruhi", capacity: 10, title: "magaji" },
  "Uchenna (G4)": { clan: "Akunanse", capacity: 7, title: "magaji" },
  "Kamiri wa Itherero (G4)": { clan: "Akunanse", capacity: 10 },
};

/** An advanced vampire that can merge, and the Disciplines that both of
 *  his cards print. */
const JEREMY_ADV = "Jeremy MacNeil (G3 ADV)";
const JEREMY_LEVELS = {
  cel: "basic",
  chi: "basic",
  aus: "superior",
  pot: "superior",
  pre: "superior",
} as const;

/** A minion's card, or the two cards of a merged vampire. */
function cardIdsOf(m: MinionState): string[] {
  return m.merged ? [m.merged.base.id, m.merged.advanced.id] : [m.id];
}

/** Every place where a crypt card can be, by ID: in play, uncontrolled, in
 *  the crypt, in an ash heap, or in a contest. */
export function cryptCardsOf(state: GameState): string[] {
  return state.seats.flatMap((s) => [
    ...s.minions.flatMap(cardIdsOf),
    ...s.uncontrolled.flatMap((u) => cardIdsOf(u.card)),
    ...s.crypt.flatMap(cardIdsOf),
    ...(s.ashHeap ?? []).map((c) => c.id),
    ...(s.contested ?? []).flatMap((c) => (c.minion ? cardIdsOf(c.minion) : [c.card.id])),
  ]);
}

class RandomAgent {
  private readonly rng: { rngState: number };
  constructor(seed: number) {
    this.rng = { rngState: seed >>> 0 || 1 };
  }
  pick(n: number): number {
    return rngInt(this.rng, n);
  }
}

export function fourSeatGame(seed: number): GameState {
  const rng = { rngState: seed >>> 0 || 1 };
  const deckNames = [
    "Conditioning",
    "Deflection",
    "On the Qui Vive",
    "Enhanced Senses",
    "Lost in Crowds",
    "Govern the Unaligned",
    "Intimidation",
    "Enchant Kindred",
    "Roundhouse",
    "Majesty",
    "Torn Signpost",
    "Hidden Strength",
    "Apportation",
    "Bonding",
    "Threats",
    "Earth Control",
    "Subversion",
    "Wake with Evening's Freshness",
    "Forced Awakening",
    "Telepathic Misdirection",
    "Elder Intervention",
    "Scouting Mission",
    "Social Charm",
    "Public Trust",
    "Feast of the Soul's Secrets",
    "Earth Meld",
    "Indomitability",
    "Flash",
    "Forgotten Labyrinth",
    "Misdirection",
    "Life in the City",
    "Minion Tap",
    "Sudden Reversal",
    "Elder Library",
    "Information Highway",
    "The Barrens",
    "Blood Doll",
    "Vessel",
    "Sport Bike",
    ".44 Magnum",
    // Allies/retainers gate.
    "Political Ally",
    "Double Deuce",
    "47th Street Royals",
    "Revenant",
    "Mr. Winthrop",
    "Raven Spy",
    "Murder of Crows",
    "Dread Mastiff",
    "Vengeful Spirit",
    "Zombie",
    "Resplendent Protector",
    "Dog Pack",
    "Homunculus",
    // Rush gate.
    "Umbrous Clutch",
    "Fleetness",
    "Twisted Bloodhound",
    "Aggressive Corpse",
    "Freakish Conglomeration",
    "War Ghoul",
    // Ally's own wave (docs/vozhd-allies-design.md).
    "The Vozhd of Sofia",
    "The Vozhd of Gravesend",
    "The Vozhd of Juiz de Fora",
    "The Vozhd of Szczecin",
    "City Star Taxi",
    // The cheap tail (docs/cheap-tail-design.md).
    "Garibaldi-Meucci Museum",
    "Vagabond Mystic",
    "Underbridge Stray",
    "Voracious Vermin",
    "Heart of Nizchetus",
    "True Love's Face",
    // Weapon riders (docs/weapon-riders-design.md).
    "AK-47",
    "Sniper Rifle",
    "Righteous Blade",
    "Sword of the Archangel",
    "Treasured Samadji",
    // Ammo (docs/ammo-design.md) — the before-resolution window. Dealt in
    // beside the guns above, which are what they need to do anything.
    "Manstopper Rounds",
    "Glaser Rounds",
    "Scattershot",
    "Dragon's Breath Rounds",
    "Caseless Rounds",
    // Retainers (docs/retainer-wave-design.md).
    "Crypt's Sons",
    "Owl Companion",
    // Commons wave 125 (docs/commons-design.md §3).
    "Wolf Companion",
    "Increased Strength",
    "Superior Mettle",
    // Commons wave 126 (docs/commons-design.md §4): the going-to-torpor
    // step and Rötschreck's end of combat.
    "Amaranth",
    "Undead Persistence",
    "Rötschreck",
    // Wave 127 (docs/tremere-antitribu-design.md §4): opposing damage
    // reduction, a standing aggravated hand strike, the life-for-bleed
    // latch, the discard-phase burn and a kind-filtered aura. Nephandus and
    // Succubus need the Tremere antitribu below; Talaq is the mage Antonio
    // fetches out of the library.
    "Nephandus",
    "Succubus",
    "Talaq, The Immortal",
    "Carlton Van Wyk",
    "The Unmasking",
    "Raptor",
    "Feral Hound",
    "Szlachta Assistant",
    "Szlachta Bodyguard",
    // Wave 128 (docs/tremere-antitribu-design.md §6): one chosen
    // Discipline played as though superior, and the steal-or-damage
    // action that reaches allies, retainers and vampires in torpor.
    "Infernal Pact",
    "Cryptic Mission",
    // 0.12.52 (docs/hand-play-design.md §9.7): trophies. With no Red List
    // minion in these decks they are only ever played unawarded, which is
    // the path that must give them no effect; Clan Respect and Discipline
    // still ask their question on entering play.
    "Trophy: Revered",
    "Trophy: Library",
    "Trophy: Safe Passage",
    "Trophy: Domain",
    "Trophy: Hunting Ground",
    "Trophy: Clan Respect",
    "Trophy: Discipline",
    "Trophy: Diablerie",
    "Trophy: No Questions",
    "Trophy: Wealth",
    "Trophy: Chosen",
    "Trophy: Progeny",
    "Trophy: Retainers",
    // Wave 129 (docs/tremere-antitribu-design.md §7): a reaction after
    // the block combat, an equipment that bars vampire blocks, and a
    // master that takes the default hunt's stealth.
    "Fast Reaction",
    "Concoction of Vitality",
    "Strained Vitae Supply",
    // Wave 130 (docs/tremere-antitribu-design.md §8): an open hand and
    // +2 hand size held on the combat frame, and a melee weapon that
    // grants a press and can be destroyed by either combatant.
    "Aura Reading",
    "Meat Hook",
    // Wave 131 (§9): actions by a vampire in torpor — a block with no
    // combat and a diablerie offer, Torpid Blood's tax paid on success.
    "Recure of the Homeland",
    "Rapid Healing",
    "Regeneration",
    // Wave 132 (§10): a referendum card in play that changes a CHOSEN
    // seat's hand size, and a search of the crypt.
    "Hand Intervention",
    "Year of Fortune",
    "Recruitment",
    "Soul Scan",
    // Bundle C, wave 133 (docs/brujah-antitribu-design.md §5): burn a
    // small Sabbat vampire put into play since your last turn.
    "Toy Chest Test",
    // Bundle C, wave 134 (§6): a rush grant in play, a blood hunt cancel,
    // and a reaction that puts itself on the bleeder.
    "Dogs of War",
    "Vendetta",
    // Bundle C, wave 135 (§7): a long-range strike with prevention and an
    // escape, a torpor-to-burn replacement, and a weapon whose bearer locks
    // for -1 stealth.
    "Stunt Cycle",
    "Decapitate",
    "Starshell Grenade Launcher",
    // Bundle C, wave 136 (§8): a Crusade whose rider names the roster's
    // Brujah antitribu, and a referendum removed from the game on any
    // outcome whose answer is one card at a time from the ash heap.
    "Crusade: Rome",
    "Reinforcements",
    // Bundle C, wave 137 (§9): a first-round maneuver, an ally's lock for
    // a maneuver, an end-of-round attachment that turns a hunt into torpor
    // and is burned by two actions, and a reaction that fails a hunt.
    "Alacrity",
    "Survivalist",
    "Pulled Fangs",
    "Mistaken Identity",
    // Bundle C, wave 138 (§10): an additional strike each round, a weapon
    // that follows its victim to torpor, a location that equips from the
    // hand, and an action whose plan is made before it's announced.
    "Sword of Judgment",
    "Wooden Stake",
    "Pier 13, Port of Baltimore",
    "Rave",
    // Bundle D, wave D7 (docs/brujah-camarilla-design.md §13): a strike
    // that is a hand strike and a weapon's at once, and prevention for each
    // melee weapon strike.
    "Flak Jacket",
    "Bundi",
    // Bundle D, wave D8 (docs/brujah-camarilla-design.md §14): a hand strike
    // that dodges as well, and an additional card for each replacement.
    "Stutter-Step",
    "Infernal Pursuit",
    // Bundle E, wave E2 (docs/tzimisce-design.md §1): ends a combat between
    // Sabbat vampires, and any titled one can call a vote to burn it.
    "Purchase Pact",
    // Waves E3 and E4: strikes with a rider, a card with two types, a combat
    // discount that can wait, and aggravated hands in two windows.
    "Horrid Form",
    "Starvation of Marena",
    "Plasmic Form",
    "Breath of the Dragon",
    "Meld with the Land",
    "Inner Essence",
    "Body Arsenal",
    "Chiropteran Marauder",
    // Wave E5: cards a strike puts on the opposing minion.
    "Bonecraft",
    "Fleshcraft",
    // Wave E6: a lock whose chosen vampire may burn blood, a location that
    // feeds any Sabbat vampire, a rescue by card, and an equip or employ
    // from the hand at a discount.
    "Pentex™ Loves You!",
    "Local 1111",
    "Root of Vitality",
    "Jack of Both Sides",
    // Wave E7: an unlock with a promised "doesn't lock for the block", a card
    // the blocker puts on the actor, and damage after an unsuccessful action.
    "Read the Winds",
    "Cardinal Sin: Failure of Mission",
    "Neighborhood Watch Commander",
    // Wave E8: hands open to one seat, and a look at a library.
    "Pulse of the Canaille",
    "Scrying of Secrets",
    // Wave E9: a strike canceled for another, damage added up over a combat,
    // a burn replaced, and damage dealt back.
    "Primal Instincts",
    "Kraken's Kiss",
    "Reform Body",
    "Blood of Acid",
    // Bundle G, wave G3 (docs/lasombra-design.md §8.3): stealth for blood, a
    // granted combat-ends strike, a block failed for a lock or for a card in
    // play, a block toll, and a combat the actor may cancel.
    "Shroud of Night",
    "Shroud of Absence",
    "Blanket of Night",
    "Tenebrous Form",
    "Stone Travel",
    "Vaulderie",
    // Wave G4 (§8.4): cards with two Disciplines, a maneuver or press for a
    // blocker, and a reaction left on the acting minion.
    "Aura Absorption",
    "Folderol",
    "Fae Contortion",
    "Eyes of the Night",
    "Darksight",
    // Wave G5 (§8.5): a strike card played for its maneuver, a burned ally,
    // an action that goes on, and blood burned after combat.
    "Arms of the Abyss",
    "Shadow Strike",
    "Entombment",
    "Shadow Body",
    "Oubliette",
    // Wave G6 (§8.6): a weapon with two strikes, equipped at a level.
    "Tinglestripe",
    // Wave G7 (§8.7): a stolen master, a burned retainer and an ended combat,
    // and blood taken each round.
    "Absorb the Mind",
    "Autonomic Mastery",
    "Darkness Within",
    // Wave G8 (§8.8): blood for an old uncontrolled vampire, a demon
    // retainer, two allies, and an ally whose action can be repeated.
    "Zillah's Valley",
    "Shade",
    "Mylan Horseed",
    "Jake Washington",
    "Nocturn",
    // Wave G9 (§8.9): a bleed reduced or 4 votes, and votes won from a rival.
    "Covincraft",
    "Political Struggle",
    // Wave G10 (§8.10): cards that name another card or minion.
    "Blind Spot",
    "Song of Pan",
    "Shadow Twin",
    "Goblinism",
    "Zaire River Ferry",
    // Wave G11 (§8.11): another way to hunt, a burn as an action or a combat
    // ends, and a contest over a location that isn't a copy.
    "Legacy of Caine",
    "Vicissitude Poisoning",
    "Political Seizure",
    // Wave D3 (docs/data-cards-plan.md §7.2): the union-filter master and
    // the chosen-Discipline trifle.
    "Abombwe",
    "Agent of Power",
    // Wave D2 (docs/data-cards-plan.md §6.1): bleed, stealth, block and
    // strike in Dementation, Vicissitude, Obtenebration, Serpentis and
    // Quietus.
    "Eyes of Chaos",
    "Changeling",
    "Confusion",
    "Shadow Play",
    "Truth of a Thousand Lies",
    "Black Sunrise",
    "Taste of Death",
    // The end of the round (docs/round-end-design.md).
    "Hunting the Quarry",
    "Telepathic Tracking",
    "Immortal Grapple",
    "Target Vitals",
    "Target Hand",
    "Target Head",
    "Target Leg",
    "Dance with the Devil",
    // Referendum terms (docs/referendum-terms-design.md).
    "Anarch Salon",
    "Consanguineous Boon",
    "Cold War",
    "Disputed Territory",
    "Camarilla's Iron Fist",
    // Opposing statics (docs/opposing-statics-design.md).
    "Perfect Paragon",
    "Stolen Police Cruiser",
    "Archon",
    "Raising the Portcullis",
    "Haqim's Law: Retribution",
    // The crypt and the uncontrolled region.
    "Chantry",
    "Grooming the Protégé",
    "Wider View",
    "Family Gathering",
    "Yawp Court",
    // The last combat cards (docs/last-combat-design.md).
    "Dust Up",
    "Taste of Vitae",
    "Hunger of Marduk",
    "Anticipation",
    "Kevlar Vest",
    // The last equipment and the last modifiers
    // (docs/last-equipment-modifiers-design.md).
    "Bowl of Convergence",
    "Flaming Candle",
    "Living Manse",
    "Monkey Wrench",
    "Spying Mission",
    "Go-getter",
    // The last buildable four (docs/last-buildable-design.md).
    "Fiendish Tongue",
    "Revelations",
    "Deep Song",
    "Revolutionary Council",
    // Politics gate.
    "Kine Resources Contested",
    "Anarchist Uprising",
    "Elder Kindred Network",
    "Bribes",
    "Malkavian Rider Clause",
    "Cryptic Rider",
    "Ancilla Empowerment",
    "Domain Challenge",
    "Conservative Agitation",
    "Neonate Breach",
    "Parity Shift",
    "Banishment",
    // Second sweep.
    "Glancing Blow",
    "Soak",
    "Dodge",
    "Fake Out",
    "Boxed In",
    "Dead-End Alley",
    "Open Grate",
    "Rego Motum",
    "Telepathic Counter",
    "Restoration",
    "Fourth Tradition: The Accounting",
    // Third sweep.
    "Form of the Wolf",
    "Fifth Tradition: Hospitality",
    "Dummy Corporation",
    // Combat gate: dodge & additional strikes.
    "Blur",
    "Lightning Reflexes",
    "Pursuit",
    "Quickness",
    "Side Strike",
    "Wind Dance",
    "Shadow Shift",
    "Arms of Ahriman",
    // Clan/sect gate.
    "Backways",
    "Market Square",
    "Anarch Railroad",
    "Empires Fall",
    "Reckless Agitation",
    // Lock-to-grant locations.
    "Channel 10",
    "KRCG News Radio",
    "Kumpania",
    "The Anarch Free Press",
    "The Black Throne",
    // Archetypes.
    "Dabbler",
    "Monster",
    "Perfectionist",
    "Rebel",
    "Bravo",
    "Capitalist",
    "Creep Show",
    "Guru",
    "Sociopath",
    // Wave 108: a vampire's votes are one group.
    "Traditionalist",
    "Tribunal Judgment",
    "Emissary",
    "Disarming Presence",
    // Wave 109: changing a vampire's votes.
    "Pulling Strings",
    "Under the Skin",
    // Asks for its X vampires one at a time: listing every set of them never
    // finished at this table (seed 9). docs/tzimisce-design.md §8.3
    "Kindred Coercion",
    "Distant Friend",
    // Wave 110: referendum outcomes.
    "Treachery",
    "Poison Pill",
    "Political Backlash",
    "Aura of Invincibility",
    "Vox Domini",
    // Fourth sweep.
    "Arcane Library",
    "Sight Beyond Sight",
    "No Trace",
    // Votes-during-polling gate.
    "Bewitching Oration",
    "Old Friends",
    "Ominous Chorus",
    "Ventrue Headquarters",
    "Oxford University, England",
    // Strike-effects gate.
    "Body Flare",
    "Walk of Flame",
    "Theft of Vitae",
    "Aid from Bats",
    // Weapons gate.
    "Flamethrower",
    "Ivory Bow",
    "Femur of Toomler",
    // Block-restrictions gate.
    "Visions of Gehenna",
    "Seduction",
    // On-vampire statics gate.
    "Heart of the City",
    "Preternatural Strength",
    // Politics follow-ups gate.
    "Toreador Justicar",
    "Power Structure",
    // Ballots gate.
    "Closed Session",
    "Private Audience",
    // Frenzy gate.
    "Rage of Apedemak",
    "Terror Frenzy",
    // Wave 123 — the press step (docs/commons-design.md §2).
    "Drawing Out the Beast",
    "Trap",
    "Mighty Grapple",
    // Counter one-offs.
    "Dreams of the Sphinx",
    "Powerbase: Madrid",
    "Under Siege",
    "Alamut",
    "Dead Pool",
    "Constant Revolution",
    "Smiling Jack, The Anarch",
    "Wasserschloss Anif, Austria",
    "The Platinum Protocol",
    "Enchanting Gaze",
    "Revelation of the Serpent",
    "Pit of Contemplation",
    // Unlock-phase tolls (docs/unlock-tolls-design.md).
    "The Gate of Acheron",
    // Blood-bank actions (docs/blood-bank-actions-design.md). The fixture
    // seats carry Sabbat, Ravnos and Banu Haqim vampires, so all four are
    // reachable: the sweep, the split and the uncontrolled-region feed.
    "Blood Feast",
    "Patshiv",
    "Esbat",
    "Khabar: Loyalty",
    // The Powerbases that BANK BLOOD
    // (docs/blood-banking-locations-design.md). All five: the store, the
    // mandatory drip that burns the card, the pool-matched investment, the
    // master-phase purchase, and the raid that empties one.
    "Powerbase: Barranquilla",
    "Powerbase: Chicago",
    "Powerbase: Mexico City",
    "Powerbase: New York",
    "Powerbase: Washington, D.C.",
    // "Minions can burn this card as a Ⓓ action" family.
    "Creeping Sabotage",
    "Army of Rats",
    // Control change (docs/control-change-design.md).
    "Powerbase: Montreal",
    "Cave of Apples",
    // Auras + attach-to-any-minion masters.
    "Gangrel Revel",
    "The Khabar: Community",
    "Pentex™ Subversion",
    // Choice frames (docs/choice-frames-design.md).
    "The Rack",
    "Fragment of the Book of Nod",
    "Powerbase: Los Angeles",
    "Brujah Debate",
    "Mob Connections",
    "Powerbase: Munich",
    "Toreador Grand Ball",
    "Aranthebes, The Immortal",
    // Granted rush actions (docs/granted-rush-design.md).
    "Haven Uncovered",
    "Regent",
    "Saulot's Avenging Fist",
    "Frontal Assault",
    "Priority Contract",
    // Marked vampires (docs/marked-vampires-design.md, wave 111).
    "Warrant",
    "Blood Hunt",
    "War Party",
    "Rogue",
    "Contract",
    // Bearer rush grants (docs/bearer-rush-grants-design.md, wave 112).
    "Scourge",
    "Templar",
    "Enrage",
    "Bloodlust",
    // Equipment rush (docs/equipment-rush-design.md, wave 113).
    "Alastor",
    "Eye of Hazimel",
    "Talbot's Chainsaw",
    // Cost sources (docs/cost-sources-design.md).
    "Ravnos Carnival",
    "Ravnos Cache",
    // Counter sinks (docs/counter-sinks-design.md).
    "Visit from the Capuchin",
    "Touch of Oblivion",
    "Weighted Walking Stick",
    // Armed mid-combat (docs/armed-mid-combat-design.md) — two more cards
    // that BECOME weapons, and one that pulls one out of the hand. Dealt
    // in beside the guns and ammo above, which is what Zip Gun's "ammo
    // cards cannot be used with this gun" needs to be a live question.
    "Concealed Weapon",
    "Zip Gun",
    "Molotov Cocktail",
    // The delayed-replacement cards whose second clause is a CANCEL
    // (docs/cancel-in-combat-design.md). Dealt in beside Immortal
    // Grapple, which is the pool's only grapple card and the only thing
    // Disengage's cancel half can name.
    "Backstep",
    "Disengage",
    "Groundfighting",
    // The Edge as a currency (docs/the-edge-design.md) — one card that
    // gains the token, one that spends it, one gated on where it sits
    // and one that moves it by vote.
    "Esteem",
    "Leverage",
    "Instability",
    "Regaining the Upper Hand",
    // Bespoke economies + the last investment card.
    "Carver's Meat Packing and Storage",
    "Wall Street Night, Financial Newspaper",
    "Week of Nightmares",
    // Dual-purpose action modifier / combat cards.
    "Swallowed by the Night",
    "Rapid Change",
    "Swift Cover",
    "Resist Earth's Grasp",
    "Form of the Cobra",
    // "That block attempt fails" cluster.
    "Elder Impersonation",
    "Relentlessness",
    "Forced Confessional",
    "Stygian Shroud",
    "Dominant Personality",
    // The block tax (docs/block-tax-design.md).
    "Where the Veil Thins",
    "Seeds of Terror",
    "Unthinkable Humiliation",
    "The Sleeping Mind",
    "Daring the Dawn",
    // Actor-side combat riders (docs/actor-riders-design.md).
    "Beast Meld",
    "Invigorate",
    "Dawn Operation",
    "Cloak the Gathering",
    "Veil the Legions",
    "Hedonism",
    "Scalpel Tongue",
    "Telepathic Vote Counting",
    "Scorn of Adonis",
    "Expulsion",
    "Yoruba Shrine",
    "Martyr's Resilience",
    "Saulot's Guiding Wisdom",
    "Touch of Valeren",
    "Show of Force",
    "Propaganda",
    "Line Brawl",
    "Entrancement",
    "Enthrall",
    "Conceal",
    "Rewilding",
    "Dominate Kine",
    "Open War",
    "Saulot's Healing Touch",
    "Obedient Flesh",
    // Discipline master cards (docs/derived-traits-design.md).
    "Celerity",
    "Auspex",
    "Presence",
    "Dominate",
    "Obfuscate",
    "Potence",
    "Protean",
    "Oblivion",
    // Wave D1 (docs/data-cards-plan.md §6.2): the five masters wave D2's
    // cards made required.
    "Dementation",
    "Vicissitude",
    "Obtenebration",
    "Serpentis",
    "Quietus",
    // Owner ruling 2026-12-03: masters are never left out as inert.
    "Chimerstry",
    "Necromancy",
    // Hunting grounds (one-off sweep).
    "Academic Hunting Ground",
    "Park Hunting Ground",
    // Conditional-bonus modifiers (one-off sweep).
    "Aire of Elation",
    "Protection Racket",
    // Aggravated hand strikes (one-off sweep).
    "Claws of the Dead",
    "Wolf Claws",
    // Misc one-off sweep.
    "Thing",
    "Diversion",
    "Unholy Sacrament",
    "Slam",
    "Foreshadowing Destruction",
    // Intercept-reaction cluster (one-off sweep).
    "The Warrens",
    "Eyes of Argus",
    "Spirit's Touch",
    // Unlock-and-attempt-to-block cluster.
    "Sense the Savage Way",
    "Sentry Signal",
    "Second Tradition: Domain",
    "Eagle's Sight",
    "Guard Dogs",
    "Rat's Warning",
    // Wave 2.
    "One With the Land",
    "My Enemy's Enemy",
    "Dogged Pursuit",
    "Cats' Guidance",
    "Forced Vigilance",
    "Eyes of the Wild",
    "Organized Resistance",
    "Melange",
    // Discipline-filtered effects (docs/discipline-filtered-design.md).
    // These matter to the fuzz specifically because they interact with
    // the prevention cards already in this list (Soak, Rego Motum,
    // Glancing Blow) and with the .44 Magnum's weapon strike.
    "Blood Fury",
    "Blood Rage",
    "Soul Burn",
    "Soulgrinder",
    "Hide the Mind",
    // The play-cost gate (docs/play-cost-design.md). These are the first
    // cards that make another card's cost move, so they exercise the
    // enumeration/payment agreement against everything else in this list.
    "Charisma",
    "Libertas",
    "Consign to Oblivion",
    "Unleashing the Bestial Soul",
    "Ensnare a Beast",
    // Action-time locations (docs/action-time-locations-design.md).
    "Creepshow Casino",
    "WMRH Talk Radio",
    "The Rumor Mill, Tabloid Newspaper",
    "Club Illusion",
    "Warsaw Station",
    // Conditional statics (docs/conditional-statics-design.md).
    "Depravity",
    "Guardian Angel",
    "Abbot",
    "Unlicensed Taxicab",
    // Granted bleeds + target-priced costs.
    "Codex of the Edenic Groundskeepers",
    "Villein",
    "Secure Haven",
    // After combat ends (docs/after-combat-ends-design.md).
    "Catatonic Fear",
    "Pass Through Shadow",
    "Form of Mist",
    "Rolling with the Punches",
    // Playing a card from hand outside its own action
    // (docs/play-from-hand-design.md) — and the permanents they reach for.
    "Angel's Gift",
    "Contraband",
    "Pack Alpha",
    "Piper",
    "Biothaumaturgic Experiment",
    "Kali's Fang",
    "Raven Spy",
    // Stun (docs/stun-design.md) — the unlock sweep's new suppressor.
    "Kiss of Cathari",
    "Mind Numb",
    // Recurring pool drains (docs/pool-drain-design.md).
    "Anarch Revolt",
    "Judgment: Camarilla Segregation",
    "Augury of Doom",
    "War of Ages",
    "Fame",
    "Tension in the Ranks",
    // Searching the library, and out-of-play stores
    // (docs/library-search-design.md).
    "Magic of the Smith",
    "Vast Wealth",
    "Black Market Cache",
    "Shilmulo Tarot",
    "Fleshforge Chamber",
    // Ending an action early (docs/end-action-design.md).
    "Change of Target",
    "Mirror Walk",
    "Obedience",
    "Delaying Tactics",
    "Faceless Night",
    // The after-action-resolution window (docs/after-resolution-design.md).
    "Freak Drive",
    "Shadow Cast",
    "Shadow Cloak",
    "Fever Pitch",
    // The after-referendum window (docs/referendum-margin-design.md).
    "Voter Captivation",
    "Amici Noctis",
    "Magnetic Authority",
    // Intercept reactions and their combat riders
    // (docs/blocker-riders-design.md).
    "Instinctive Reaction",
    "Precognition",
    "Truth in Darkness",
    "Form of the Bat",
    "Night Terrors",
    // Answering a bleed (docs/bleed-answers-design.md).
    "Redirection",
    "Bait and Switch",
    "Deep Ecology",
    "Visions of Zapathasura",
    // Combat effects that recur every round
    // (docs/round-recurring-combat-design.md).
    "Bear's Skin",
    "Carrion Crows",
    "Flesh of Marble",
    "Weather Control",
    "Tranquility Shield",
    // Rush actions and what happens after the combat
    // (docs/rush-outcome-design.md).
    "Abuse of Power",
    "Pillars Fall",
    "Hunting the Beast",
    "Hunter's Mark",
    "Make the Misere",
    // Hand rush cards (docs/hand-rush-design.md).
    "Games of Instinct",
    "Harass",
    "Monomancy",
    "Purity of the Beast",
    "Rumble",
    "Taunt the Caged Beast",
    // Hunting grounds and the other blood locations
    // (docs/blood-locations-design.md).
    "Carfax Abbey",
    "Papillon",
    "Meditative Grove",
    "Cappadocian Crypt",
    "The Hungry Coyote",
    // Locations that buy votes (docs/politics-locations-design.md).
    "Elysium: The Palace of Versailles",
    "Ferraille",
    "New Carthage",
    // Wave 115 (docs/libertine-ball-design.md).
    "Foundation Exhibit",
    "Palla Grande",
    "Día de los Muertos",
    "Black Forest Base",
    // Actions that become permanents
    // (docs/action-attachments-design.md).
    "Heroic Might",
    "Khabar: Glory",
    "Rutor's Hand",
    "Tier of Souls",
    "Phantasmagoria",
    // Combat cards that become permanents
    // (docs/combat-attachments-design.md).
    "Wall of Filth",
    "Sculpt the Flesh",
    "Disarm",
    "Morbidity",
    "Monstrous Form",
    // Masters that reach across the table
    // (docs/cross-table-masters-design.md).
    "Giant's Blood",
    "Golconda: Inner Peace",
    "Archon Investigation",
    "Anarch Troublemaker",
    "The Coven",
    // Actions that take what belongs to another Methuselah
    // (docs/taking-actions-design.md).
    "Far Mastery",
    "Graverobbing",
    "Puppet Master",
    "Slaughtering the Herd",
    "Break the Bonds",
    // The ash heap (docs/ash-heap-design.md).
    "Shroud of Decay",
    "Psychophagia",
    "Putrescent Sustenance",
    // The wraith/zombie gate (docs/wraith-zombie-design.md) — all 14.
    "Screamer",
    "Bone Shambler",
    "Shadow Sentinel",
    "Spectral Servitor",
    "Split the Veil",
    "Paths in Two Worlds",
    "Rotting Behemoth",
    "Burial Site Hunting Ground",
    "Cursed Abattoir",
    "Dance of the Dead",
    "Fiorella, Empty One",
    "Gifts From Hereafter",
    "Gravebound Drone",
    "Heartrender",
    // The token-vampire gate (docs/token-vampire-design.md).
    "Waters of Duat",
    "Childe of the Revolution",
    // New vampires (docs/new-vampires-design.md).
    "The Embrace",
    "Third Tradition: Progeny",
    "Creation Rites",
    "Tumnimos",
    // Out-of-turn cancels (docs/out-of-turn-cancels-design.md) — a cancel
    // now files the cancelled card and releases its held draw, which the
    // conservation replay has to agree with; Dark Influences' shield
    // cancels a card as it is pushed.
    "Direct Intervention",
    "Dark Influences",
    "Not to Be",
    "Wash",
    "Emergency Preparations",
    "Personal Involvement",
    // Bleed redirects (docs/bleed-redirects-design.md) — a redirect shield
    // cancels a card as it is pushed, and a capped bleed burns less than
    // its amount, which the conservation replay has to agree with.
    "Two Wrongs",
    "Contingency Planning",
    "Murmur of the False Will",
    // Intercept from masters (docs/master-intercept-design.md) — a forced
    // block now passes every bar a declared one does, a pool-paid grant
    // spends pool mid-attempt, and a choice is raised from the unlock sweep.
    "Special Report",
    "Warning Sirens",
    "Club Zombie",
    "Guard Duty",
    // A successful hunt (docs/hunt-success-design.md) — a mandatory hunt
    // that is not about blood, a Ⓓ hunt that moves blood between seats, a
    // strip that leaves an action successful and its hunt not, and a bleed
    // whose price depends on who it is aimed at.
    "Masquerade Endangered",
    "XTC-Laced Blood",
    "Tainted Vitae",
    "Restricted Vitae",
    // Victory points (docs/victory-points-design.md) — an oust that opens a
    // window, a point that changes hands, a point spent, and a referendum
    // that reads when a point was received. Fuzz games rarely oust, so the
    // window is pinned by scenario tests; these exercise the rest.
    "Momentum's Edge",
    "Gambit Accepted",
    "Lextalionis",
    "Life Boon",
    // Wave 104: boons (docs/boons-design.md) — four new windows into the
    // loop: a block that would succeed, a bleed in state C, a vampire GOING
    // to torpor, and the oust window's auction.
    "Lesser Boon",
    "Major Boon",
    "Minor Boon",
    "Extremis Boon",
    // Wave 105: auctions for control (docs/auctions-design.md) — Extremis
    // Boon's auction, now shared, selling a card in play. Temptation needs
    // a ready justicar, which the Justicar title cards in these decks give.
    "Hostile Takeover",
    "Malkavian Time Auction",
    "Temptation of Greater Power",
    // Wave 106: the actor unlocks after the equip
    // (docs/equip-unlocks-design.md) — two unlock timings, an action card's
    // held replacement, a burn in damage resolution, a per-combat Discipline
    // bar, and Repo Man's library search with a chosen bearer. The vehicles
    // he looks for are already in these decks.
    "Baseball Bat",
    "Leather Jacket",
    "Powder of Rigidity",
    "Repo Man",
    // The Path cards (docs/path-cards-design.md) — all four, now that a
    // Path is known to be a printed CRYPT trait. The minions below carry
    // one each, or none of these would ever be dealt a legal player.
    "Absolute Tyranny",
    "Terrifying Visage",
    "Privileged Position",
    "Forward Momentum",
    // The library audit (docs/library-audit.md §3) found these reaching
    // "supported" on a SIBLING's scenario test — eleven hunting grounds
    // and six lockGrant locations that are pure data variants of one
    // mechanic, plus two cards with no sibling at all. Defensible, but
    // nothing was exercising the actual data, so a wrong clan or sect
    // filter on any of them would have been invisible. In the decks now,
    // and `tests/cards/library-audit.test.ts` keeps it that way.
    "Asylum Hunting Ground",
    "Library Hunting Ground",
    "Political Hunting Ground",
    "Slum Hunting Ground",
    "Society Hunting Ground",
    "Temple Hunting Ground",
    "Underworld Hunting Ground",
    "Uptown Hunting Ground",
    "Warzone Hunting Ground",
    "Zoo Hunting Ground",
    "Biotech Company Hunting Ground",
    "Art Museum",
    "Ecoterrorists",
    "Elysian Fields",
    "Fortune Teller Shop",
    "The Labyrinth",
    "Opium Den",
    "Iron Glare",
    "Malkavian Justicar",
    // The six clan Justicars added in wave 60
    // (docs/justicars-design.md). The fixture crypts carry all six clans,
    // and the pair of Nosferatu Justicars is the card contest the wave
    // turned on.
    // Table-wide pool swings (docs/table-pool-swings-design.md). All four
    // move every seat's pool at once, so the fuzz's pool-conservation
    // replay is the interesting guard here, not the option list.
    "Treaty of Tyre Enforced",
    "Political Stranglehold",
    "Can't Take it with You",
    "Mark of the Damned",
    // Stores you play out of (docs/store-plays-design.md, wave 62). These
    // two put cards into a pile the ORDINARY play enumerator reads, so the
    // fuzz is checking that a card in no zone is still offered exactly
    // once, and that nothing draws a replacement for it.
    "Gift of Proteus",
    "Storage Annex",
    // Transfers as a currency (docs/transfer-currency-design.md, wave 63).
    // Three of these four change the influence phase for EVERY seat — the
    // transfer ban, the unlock surcharge and the any-Methuselah burn — so
    // what the fuzz is guarding is that the phase still ends: a currency
    // that can go up as well as down is a loop if a gate is wrong.
    "Ennoia's Theater",
    "King's Rising",
    "Whispers of the Nictuku",
    "Inconnu Tutelage",
    // The uncontrolled region (docs/uncontrolled-graduation-design.md,
    // wave 64). These move vampires INTO PLAY outside the influence
    // phase's own door, and the Tomb burns itself on the way — so the
    // fuzz's blood/pool conservation replay is the guard, plus the fact
    // that a card naming a vampire in another zone cannot dangle.
    "Gather",
    "Heartblood of the Clan",
    "Social Ladder",
    "Tomb of Rameses III",
    // Taxing and barring a block (docs/block-taxes-design.md, wave 65).
    // Three of these four sit on a minion ANOTHER Methuselah controls, and
    // two of them shrink the block option list — which is what the fuzz's
    // "options are never empty" invariant is for.
    "Aching Beauty",
    "Artistically Inept",
    "Kaymakli Barrier",
    "Burden the Mind",
    // Paying blood to unlock (docs/pay-to-unlock-design.md, wave 66). Two of
    // these SUPPRESS an unlock, which is the change most likely to strand a
    // seat with nothing to do — so the fuzz's "options are never empty" and
    // "every game ends" invariants are the guards that matter here.
    "Detection",
    "Children of Osiris",
    "Firebrand",
    "Eternal Vigilance",
    // The lock as a price (docs/lock-as-price-design.md, wave 67). Two of
    // these END a combat from outside it and one takes a blocker's lock back,
    // so the guards that matter are the fuzz's "every game ends" and its
    // lock-at-announcement invariant.
    "Elysium: Sforzesco Castle",
    "Elysium: The Arboretum",
    "Powerbase: Savannah",
    "Atonement",
    // Moving blood and gear (docs/blood-and-gear-design.md, wave 68). Blood
    // moving SIDEWAYS is new to the conservation replay, and Blood Trade
    // moves it across seats — so the fuzz's blood/pool fold is the guard.
    "Communal Haven: Cathedral",
    "The Spawning Pool",
    "Blood Trade",
    // Preying on a vampire in torpor (docs/torpor-prey-design.md, wave 69).
    // Two of these DIABLERISE as an action, which calls a blood hunt in the
    // middle of a turn — the fuzz's job here is the sequencing, and its
    // blood/pool replay covers the five-step resolution.
    "Cloak of Blood",
    "Stealing Years",
    "Crematorium",
    "Corruption's Purge",
    // Churning the hand (docs/hand-churn-design.md, wave 70). Two of these
    // rewrite HANDS mid-turn, including everybody else's — so what the fuzz
    // guards is that a seat always has a legal option afterwards and that the
    // discard-down loops terminate.
    "Deal with the Devil",
    "Lupine Assault",
    "Specialization",
    "Servitor of Irad",
    // Positional combat (docs/positional-combat-design.md, wave 71). Presses,
    // maneuvers, dodges and additional strikes, at two levels each. What the
    // fuzz guards is TERMINATION: a press credit that is offered but never
    // spent, or an additional strike that re-enters its own sub-round, makes a
    // combat that never ends — and the maxTurns draw would hide it.
    "Fade from View",
    "Gleam of Red Eyes",
    "Form of the Ghost",
    "Nimble Feet",
    "Quick Exit",
    "Read Intentions",
    "Movement of the Mind",
    "Dissolution",
    // The armour cards (docs/armour-design.md, wave 72). Skin of Night
    // changes what APPLYING damage does, which the fuzz's blood/pool replay
    // is the guard for: a converted aggravated hit burns blood where the
    // unconverted one burns none, so a conversion that leaked past its round
    // would show up as a conservation failure rather than as a wrong table.
    "Skin of Rock",
    "Resilience",
    "Skin of Steel",
    "Unflinching Persistence",
    "Skin of Night",
    // Thrown objects (docs/thrown-objects-design.md, wave 73). Ranged
    // strikes gated on the RANGE and the ROUND, which is what the fuzz is
    // for here: a gate hoisted to every combat window could withhold an
    // option somewhere nobody thought about, and an option list that empties
    // is an invariant failure rather than a silent wrong table.
    "Sacrament of Carnage",
    "Thrown Gate",
    "Mercury's Arrow",
    "Thrown Sewer Lid",
    "Well-Aimed Car",
    // Aggravated damage (docs/aggravated-damage-design.md, wave 74). These
    // change what APPLYING damage does in both directions, so the fuzz's
    // blood/pool replay is the guard: a converted aggravated hit burns blood
    // where an unconverted one burns none, and Burst of Sunlight damages its
    // own striker — a minion removing itself mid-strike is exactly the
    // "combatant can leave between windows" case.
    "Burning Wrath",
    "Song in the Dark",
    "Bone Spur",
    "Burst of Sunlight",
    "Adaptability",
    // Stripping the gear (docs/equipment-stripping-design.md, wave 75).
    // These take a card OUT OF PLAY or move it to another minion mid-combat,
    // which is what the fuzz is for: a strike that destroys the weapon the
    // other side has already committed to, or moves a card whose bearer dies
    // in the same round, is the "combatant can leave between windows" case
    // pointed at equipment instead of at minions.
    "Fractured Armament",
    "Shattering Blow",
    "Canine Horde",
    "Fast Hands",
    // Undodgeable strikes (docs/undodgeable-strikes-design.md, wave 76).
    // Earthshock is the one to watch: a STRENGTH-based strike that reaches,
    // which the resolution had always treated as close-range-only. The fuzz
    // plays at both ranges, so it is the guard that the new branch does not
    // drop a strike or double one.
    "Scorpion Sting",
    "Earthshock",
    "Projectile",
    // Bigger strikes (docs/bigger-strikes-design.md, wave 77). These reach the
    // WEAPON-strike path from a card, which this wave rewrote so a weapon's own
    // damage is folded in. The fuzz deals real weapons, so it is the guard that
    // the rewrite did not change what a plain weapon strike does.
    "Undead Strength",
    "Pushing the Limit",
    "Brute Force",
    "Cauldron of Blood",
    // Dodges (docs/dodges-design.md, wave 78). Two of these END the combat and
    // two grant an additional strike, so what the fuzz guards is TERMINATION:
    // an additional strike that re-enters its own sub-round, or a combat-ends
    // strike that leaves the frame behind, both show up as a game that never
    // finishes rather than as a wrong table.
    "Vampiric Speed",
    "Staredown",
    "Preternatural Evasion",
    "Sideslip",
    "Acrobatics",
    "Behind You!",
    // Strength, before range (docs/strength-before-range-design.md, wave 79).
    // Song of Serenity can drive the OPPONENT's strength negative, which the
    // fuzz is the guard for: a hand strike computed from a negative strength
    // must floor at nothing rather than heal anybody, and the blood/pool
    // replay would catch it if it did.
    "Fists of Death",
    "Song of Serenity",
    "Shadow of the Wolf",
    // Thaumaturgy ranged strikes (docs/thaumaturgy-strikes-design.md, wave 80).
    // Drain Essence MOVES blood across the table and Eldritch Glimmer burns it
    // to buy damage, so the fuzz's blood/pool replay is the guard: a steal that
    // takes more than is there, or an X charged twice, both show up there.
    "Drain Essence",
    "Eldritch Glimmer",
    "Machine Blitz",
    // The shape of the round (docs/round-sequencing-design.md, wave 81). Rapid
    // Thought reorders who is asked for a strike, which is the riskiest thing
    // in this wave: `nextStriker` drives the choose-strike loop, so an order
    // that never terminates is a game that never finishes — exactly what the
    // fuzz's decision cap catches.
    "Vanish from the Mind's Eye",
    "Sanguinary Wind",
    "Rapid Thought",
    "Relentless Pursuit",
    // After-combat payoffs (docs/after-combat-payoffs-design.md, wave 82). The
    // payoffs land AFTER the frame has popped, which is the case the fuzz is
    // for: the recipient can have been burned during the combat, and a rider
    // that assumed otherwise would throw rather than misreport.
    "Flesh Bond",
    "Mercy for the Weak",
    "Torrent",
    // Avoiding the block (docs/avoiding-the-block-design.md, wave 83). Walk
    // through Arcadia is the pool's first CARD-DRIVEN coin flip, so it is also
    // the first card that consumes the RNG outside the fuzz's own dealing — and
    // the fuzz replays its event log to prove conservation, which is exactly the
    // guard that a card reaching for randomness any other way would break.
    "Uncontrolled Impulse",
    "Walk through Arcadia",
    "Horrific Countenance",
    // Conditional reactions (docs/conditional-reactions-design.md, wave 84).
    // Sonar defers its replacement to the END OF THE TURN, which is a new place
    // for a draw to be owed — and the fuzz plays whole turns, so a debt that is
    // never paid (or paid twice) shows up in its hand-size and draw invariants.
    "Steadfastness",
    "Sonar",
    "Dread Gaze",
    // Reading the outcome (docs/reading-the-outcome-design.md, wave 85).
    // Innocent Bystander removes a card from the CRYPT, which no card had done
    // before — the fuzz is the guard that a shrinking crypt does not break
    // influencing or the end-of-game check, and that removing from an empty one
    // is impossible rather than merely unlikely.
    "Innocent Bystander",
    "Burnt Offerings",
    "Zephyr",
    // Bleed payoffs (docs/bleed-payoffs-design.md, wave 86). All three are
    // DIRECTED bleed actions with an on-success rider, so the fuzz guards the
    // thing a scenario test cannot: that the rider fires on exactly the bleeds
    // that succeed across whole games, and that a draw rider against a thin
    // library does not throw.
    "Legal Manipulations",
    "Media Influence",
    "Flurry of Action",
    // The hunt payout (docs/hunt-payouts-design.md, wave 88). The first cards
    // in the decks that bend the built-in HUNT, and the fuzz is what exercises
    // the part a scenario test fixes in place: a hunt that is blocked after the
    // lock was already spent, a Sabbat vampire filled to capacity (so the
    // blood-conservation replay has to agree about excess draining to the
    // bank), and an aura that makes a hunt easier to block.
    "Hospital Food",
    "Inbase Discotek, Frankfurt",
    "Festivo dello Estinto",
    "Harvest Rites",
    // The blood hunt (docs/blood-hunt-answers-design.md, wave 89). The fuzz
    // DIABLERIZES, so the blood hunt is one of the few referendums it reaches
    // on its own — and these three fire inside its after-resolution impulse,
    // where a vampire can be saved from a burn the log has already announced.
    // Lay Low is the fuzz's first mid-referendum move to the uncontrolled
    // region, which the pool/blood conservation replay has to agree with.
    "The Hunt Club",
    "Absolution of the Diabolist",
    "Lay Low",
    // Once in a game (docs/once-in-a-game-design.md, wave 90). The two table
    // referendums are the fuzz's first per-seat CHOICE SWEEP during a
    // referendum's resolution: one question per seat, and a payout that must
    // fire exactly once after the last answer. They can also oust several seats
    // at once, which the pool-conservation replay has to agree with.
    "Ancient Influence",
    "Reins of Power",
    "Camarilla Exemplary",
    "Sabbat Priest",
    // Borrowed minions (docs/borrowed-minions-design.md, wave 91). Control
    // moving between seats is what the fuzz's conservation replay is least
    // prepared for — blood and counters travel with the minion (p. 16) — and
    // one of these loans spans a whole round of turns, so the borrowed minion
    // acts, fights and can be burned while it is somebody else's.
    "The Art of Love",
    "Malkavian Dementia",
    "From a Sinking Ship",
    // Stealable locations (docs/stealable-locations-design.md, wave 92). The
    // fuzz is the only place a FLAT cost source meets every action card in the
    // decks, locked and unlocked, stolen mid-game with its lock state — and
    // where The Louvre's untimed lock is offered in every impulse window.
    "New Management",
    "The Line",
    "The Louvre, Paris",
    // The title riders (docs/title-riders-design.md, wave 93). A capacity
    // bonus that CONTESTS away — a second Prince of Athens parks the first
    // card face down and the capacity drops mid-game, which the blood-within-
    // capacity invariant has to survive — and a discard-phase unlock.
    "Praxis Seizure: Athens",
    "Praxis Seizure: Paris",
    "Praxis Seizure: Washington, D.C.",
    "Crusade: Berlin",
    "Crusade: Istanbul",
    // In this referendum (docs/in-this-referendum-design.md, wave 94). Vote
    // riders the random agent casts through: votes CLAMPED at zero for titled
    // vampires, an Edge worth 2, a sect barred from voting, and a lock sweep
    // across every seat's Banu Haqim on a pass.
    "Eat the Rich",
    "Investiture",
    "Praxis Seizure: Istanbul",
    // Hunting-ground variants (docs/hunting-ground-variants-design.md, wave
    // 95). A rental moves pool BETWEEN seats in the renter's unlock phase —
    // the conservation replay's first hunting ground that does — and a use
    // that feeds two vampires at once.
    "Gurchon Hall",
    "Kingston Penitentiary, Ontario",
    "Poacher's Hunting Ground",
    // The investments (docs/investments-design.md, wave 96). The first real
    // targets Wall Street Night — already in these decks — has ever had, so
    // its raid action becomes reachable in a fuzz game for the first time.
    "Protracted Investment",
    "Short-Term Investment",
    "Slave Auction",
    // X costs and investments (docs/x-cost-investments-design.md, wave 124):
    // one play option per X, a store sized by X, a counter card paid out by
    // combat and diablerie, and a store that grows on every investment.
    "Secret Horde",
    "Bounty",
    "Swiss Cut",
    // Stores you fill yourself (docs/stores-you-fill-design.md, wave 97). A
    // theft paid for in counters (a control change in the influence phase),
    // a hunting ground by tag only, and a drain that rises with the table's
    // grounds — the conservation replay sees pool leave three ways here.
    "Threestar Cab Company",
    "Grand Temple of Set",
    "Arcanum Chapterhouse, Alexandria",
    // Choosing a minion (docs/choosing-a-minion-design.md, wave 87). Each picks
    // a minion at announcement, and the fuzz is what walks the gap between the
    // choice and the resolution: the named minion can be burned, torpored or
    // stolen in between, and one of the three is UNDIRECTED while the other two
    // are not, so the block window differs by card on the same option shape.
    "Precognizant Mobility",
    "Distraction",
    "Horseshoes",
    "Banu Haqim Justicar",
    "Brujah Justicar",
    "Lasombra Justicar",
    "Nosferatu Justicar",
    "Tremere Justicar",
    "Ventrue Justicar",
    "Protected District",
    "Party Out Of Bounds",
    // Legacy weapons (docs/pool-widening-design.md §6, tranche 3 wave 1).
    // The once-each-combat and once-each-round latches are the new thing
    // here, and a latch that never clears is exactly the kind of bug the
    // fuzz sees: it makes an option list shrink and never grow back.
    "Chainsaw",
    "Combat Shotgun",
    "Mark V",
    "Brass Knuckles",
    "Sengir Dagger",
    "Submachine Gun",
    // Legacy locations (tranche 3 wave 2). The Mausoleum's conditional
    // reads whether /Ventrue Headquarters/ is in play, and that card is
    // already in this list — so both branches get dealt.
    "The Mausoleum, Venice",
    "London Evening Star, Tabloid Newspaper",
    "Monastery of Shadows",
    "Morgue Hunting Ground",
    "Port Hunting Ground",
    // Legacy equipment statics (tranche 3 wave 3). The two block bars are
    // the interesting ones here: they SHRINK the blocker list, and an
    // over-broad bar shows up as a table where nothing can ever block.
    "The Signet of King Saul",
    "Cloak of the Abalone",
    "Aaron's Feeding Razor",
    "Laptop Computer",
    "IR Goggles",
    // Legacy retainers and allies (tranche 3 wave 4).
    "J. S. Simmons, Esq.",
    "Jackie Therman",
    "Loyal Street Gang",
    "The Knights",
    // Legacy referendums (tranche 3 wave 6). Four filters over one
    // primitive: a filter that is too broad pays for minions the card
    // never named, which shows up here as pool conservation drifting.
    "Autarkis Persecution",
    "Perpetual Care",
    "Exclusion Principle",
    "Rabble Razing",
    // Legacy political actions (tranche 1 wave 13). Two of these MOVE
    // pool between seats rather than creating or destroying it, which is
    // exactly what the conservation invariant is shaped to catch if a
    // steal's two halves ever disagree. The Final Nights is also the only
    // card here that does something when its referendum FAILS, and the
    // fuzz votes badly often enough to reach that path.
    "Transfer of Power",
    "Tithings",
    "Diversity",
    "The Final Nights",
    "Consanguineous Condemnation",
    // Legacy political removals (tranche 1 wave 14). These take minions
    // OFF the table mid-referendum, which is where a stale reference to a
    // minion that no longer exists surfaces — and Permanent Vacation
    // removes rather than burns, so the blood it was holding leaves the
    // game and the conservation invariant has to account for it.
    "Command of the Harpies",
    "Excommunication",
    "Sacrifice",
    "Permanent Vacation",
    "Screw the Masquerade!",
    // The pay-to-keep sweeps (tranche 1 wave 15). These raise one CHOICE
    // FRAME PER CARD across every seat, which is the largest fan-out of
    // frames any card in the pool produces — and the random walker will
    // answer them in every combination, including paying itself to 0.
    "Jericho Founding",
    "Kindred Segregation",
    "Peace Treaty",
    // Legacy one-shot masters (tranche 3 wave 7). Ascendance and Tribute
    // move pool, so pool conservation over the event log covers them; the
    // two burns take cards off the table, which is where a stale
    // reference to a burned card shows up.
    "Ascendance",
    "Tribute to the Master",
    "Vulnerability",
    "Unnatural Disaster",
    "Effective Management",
    "Letter from Vienna",
    // Legacy cost-modifier masters (tranche 3 wave 8). These change what
    // OTHER cards cost, so a mis-scoped modifier shows up as pool
    // conservation drifting rather than as an error.
    "Therbold Realty",
    "Centralized Background Check",
    "Bureaucratic Overload",
    "The Path of Night",
    "The Path of Typhon",
    // Legacy action modifiers (tranche 3 wave 9). Mantle of the Moon
    // empties the blocker list outright, which is the shape most likely
    // to strand the option enumerator.
    "Mantle of the Moon",
    "Stiff Contempt",
    "Spoils of War",
    "Acheron Vortex",
    // Legacy referendum reactions (tranche 3 wave 10).
    "Surprise Influence",
    "Conflict of Interests",
    "Irregular Protocol",
    // Legacy action cards (tranche 3 wave 11). Bleeds and pool payouts,
    // which pool conservation over the event log covers directly.
    "Computer Hacking",
    "Vermin Channel",
    "Art Scam",
    "Dark Mirror of the Mind",
    "Kindred Intelligence",
    "Forgery",
    // Legacy rush and burn actions (tranche 3 wave 12). Ambush's locked
    // target is re-read at resolution, so a fizzled rush is a path the
    // fuzz can now reach.
    "Arson",
    "Bum's Rush",
    "Ambush",
    "Entrenching",
    // Legacy one-shot weapons (tranche 3 wave 23). A weapon that BURNS
    // ITSELF at strike resolution is the first equipment to leave play
    // from inside the damage path, so every later read of the bearer's
    // attachments is now a read of a card that may have gone.
    "Grenade",
    "White Phosphorus Grenade",
    "Smoke Grenade",
    "Waxen Poetica",
    // Legacy reactions that read the ACTING minion (tranche 3 wave 24).
    // Each one makes an option list depend on who is acting, which is the
    // shape the fuzz is best at: a gate that is too tight shows up as a
    // card nobody can ever play, and one too loose as a bleed that goes
    // negative.
    "Banner of Neutrality",
    "Keep it Simple",
    "Nest of Eagles",
    "Venetian Conference",
    // Legacy destroyer allies (tranche 3 wave 25). A Ⓓ action whose
    // target is a CARD IN PLAY that can be gone by resolution — the shape
    // that has produced a throw in the past every time a read was not
    // total.
    "The Bruisers",
    "Arcanum Investigator",
    'Felix "Fix" Hessian',
    // Legacy priced retainers (tranche 3 wave 26). Corpse Minion is the
    // first REPEATABLE in-window price in the pool: no latch, so an
    // option that reappears every time it is taken is exactly the shape
    // that can loop if the cost is ever not charged.
    "Corpse Minion",
    "Malajit Chandramouli",
    "Omael Kuman",
    // Gehenna: the recurring event (tranche 3 wave 32). These fire in
    // EVERY seat's phase from one seat's play area, so they put a cost on
    // phases the fuzz used to walk through untouched — and Dragonbound
    // can oust a Methuselah outside their own turn, which is the shape
    // that breaks a loop that assumes seats only leave on their own.
    "Dragonbound",
    "Thirst",
    "Conquest of Humanity",
    // Gehenna taxes (tranche 3 wave 33). The Rising drops a PoolGained
    // event on the floor, so it is the first card that can make the
    // conservation invariant's two sides disagree if the drop is ever done
    // at apply time instead of at emit; Torpid Blood changes the price of
    // an action the fuzz takes freely.
    "Torpid Blood",
    "The Slow Withering",
    "The Rising",
    // Gehenna: the unlock-phase trio (tranche 1 wave 50). These three fire
    // a CHOICE frame in every seat's unlock phase, which no other event
    // does — Recalled to the Founder can burn a minion there, and
    // Becoming of Ennoia can kill one with damage, both at a moment the
    // turn frame is mid-sweep.
    "The New Inquisition",
    "Becoming of Ennoia",
    "Recalled to the Founder",
    // Fee Stake (tranche 1 wave 51). A TITLE taken by an action rather
    // than by a referendum — so a fuzz seat can become a baron without
    // ever calling a vote, and two seats taking the same city is the
    // contest path from a direction nothing else in the decks reaches.
    "Fee Stake: Boston",
    "Fee Stake: New York",
    "Fee Stake: Seattle",
    // Referendums that become a table rule (tranche 1 wave 52). Camarilla
    // Threat and Masquerade Enforcement put a PRICE on two phases the
    // fuzz walks every turn — the discard and the influence out — so a
    // gate and its payment drifting apart shows up as an unpayable
    // option rather than as nothing at all.
    "Beyond Reproach",
    "Camarilla Threat",
    "Masquerade Enforcement",
    // Before-range attachments (tranche 1 wave 53). The guns and the five
    // ammo cards are already in these decks, so Magazine is dealt beside
    // what it needs; Nosferatu Putrescence is played from OUTSIDE a
    // combat, which few cards in the decks do.
    "Focus the Blood",
    "Magazine",
    "Nosferatu Putrescence",
    // The ash heap as a resource (tranche 1 wave 54). These are the first
    // cards that MOVE things out of an ash heap, which every other card
    // treats as write-only — and Redeem reads a burnt vampire's recorded
    // capacity, so it exercises the ash entry's new field.
    "Redeem the Lost Soul",
    "Waste Management Operation",
    "Maabara",
    "The Erciyes Fragments",
    // Events that are one table-wide rule (tranche 3 wave 34). Port
    // Authority redirects a replacement draw that every seat takes every
    // turn, and NRA PAC unlocks a minion at a moment nothing else in the
    // pool acts on.
    "Port Authority",
    "NRA PAC",
    "Urban Jungle",
    // Events that keep a counter (tranche 3 wave 35). Dr. Marisa Fletcher
    // can remove the ACTING minion from inside a successful block, which
    // is the shape that threw before this wave; FBI queues damage that
    // lands after a combat has already been popped.
    "Dr. Marisa Fletcher, CDC",
    "FBI Special Affairs Division",
    "Fueled by Heart's Blood",
    // Buying a block (tranche 3 wave 36). Legwork's gate reads a DERIVED
    // value of the reacting minion, and Pack Tactics/Elder Intervention are
    // the pool's first pair of cards that bar each other per vampire per
    // action — both are option lists that must shrink and grow back.
    "Legwork",
    "Pack Tactics",
    "Eluding the Arms of Morpheus",
    // The lock as currency (tranche 3 wave 37). Minor Irritation UNDOES a
    // lock the engine has already applied, and Fillip hands a wake to a
    // minion other than the one playing the card.
    "Minor Irritation",
    "Lost in Translation",
    "Fillip",
    // Blood at the referendum (tranche 3 wave 38). These are the pool's
    // first REPEATABLE vote purchases: an option that reappears every time
    // it is taken is exactly the shape that can loop if the blood is not
    // charged, and the fuzz votes constantly.
    "Mob Rule",
    "Rant!",
    "Cheval de Bataille",
    // Conditional weapons (tranche 3 wave 39). The first weapon in the
    // pool with TWO maneuvers, and the first whose strike is barred in a
    // whole round — both are option lists that must shrink and grow back
    // as a combat runs.
    "Deer Rifle",
    "Blade of Bellona",
    "RPG Launcher",
    // Discipline-granting equipment (tranche 3 wave 40). These change a
    // vampire's DERIVED Disciplines while in play, so every card the fuzz
    // deals is re-priced and re-gated against a set that moves when the
    // equipment does — and the last of the three offers its action to
    // every seat at the table, not only the bearer's.
    "Changeling Skin Mask",
    "Drum of Xipe Totec",
    "Veneficorum Artum Sanguis",
    // Burn the equipment (tranche 3 wave 41). Two of the three offer their
    // ability in EVERY window their controller is asked in — the first
    // cards in the pool with no printed timing at all — so they are the
    // option lists most likely to expose a window the enumerator should
    // not have reached.
    "Blood Tears of Kephran",
    "Mummy's Tongue",
    "Vial of Elder Vitae",
    // Vehicles and havens (tranche 3 wave 42). The pool's first exclusivity
    // CLASS shared across card names, plus the first equipment that enters
    // play locked — both are option lists that must close and stay closed.
    "Helicopter",
    "Delivery Truck",
    "Body Bag",
    // Retainer upkeep (tranche 3 wave 43). The first cards to fire on the
    // minion phase OPENING, and the first recurring card that can burn
    // ITSELF on a phase boundary — which is the shape a per-phase latch
    // gets wrong.
    "Faithful Servant",
    "Fortune Teller",
    "Robert Carter",
    // Charnas the Imp (wave 118): a retainer employed onto ANY minion, as a
    // directed action when the target is a rival's, and the first card set
    // aside off a burning bearer.
    "Charnas the Imp",
    // Crocodile's Tongue (wave 119): a block fail that bars the blocker's
    // whole SEAT, cancelled by the blocking minion paying blood or life.
    "Crocodile's Tongue",
    // Wave 120: Psyche! queues a combat at End of Round (cel, superior on
    // the odd seats' b-vampire); Armor of Vitality destroys a melee weapon
    // that dealt the damage (for); two Berettas so a pair can be dealt.
    "Psyche!",
    "Armor of Vitality",
    "Beretta 9mm",
    "Beretta 9mm",
    // Wave 121: votes and elders. National Guard Support needs a titled
    // caller; Esgrima moves to the predator every discard phase.
    "Honor the Elders",
    "National Guard Support",
    "Esgrima",
    // Wave 122: Approximation of Loyalty bars a blocker as the action is
    // announced and cancels a reaction inside its as-played window, then
    // closes the action to modifiers; Martinelli's Ring burns what it bars
    // as it arrives.
    "Approximation of Loyalty",
    "Martinelli's Ring",
    // One each round (tranche 3 wave 44). Death Seeker acts inside ANOTHER
    // card's as-played window, which is the one window the fuzz could
    // previously only ever reach with a strike card.
    "Death Seeker",
    "Leathery Hide",
    "High Ground",
    // Waves 27-31, added late (2026-09-14). Step 5 of the wave ritual was
    // missed for five waves running, so these sixteen cards had never been
    // dealt into a random game. Each one is a shape the fuzz is built for:
    //
    //  - the second-minion modifiers (27) are paid for by a minion that is
    //    NOT the actor, so a mis-scoped payer shows up as blood drifting;
    //  - the strike sources (28) put a strike's damage on ANOTHER card, and
    //    Lucky Blow defers its own replacement to after combat;
    //  - the first-strike cards (29) split a round in two, and Haymaker
    //    bars itself for the NEXT round — a latch that must clear;
    //  - the no-combat cards (30) cancel a combat that has already been set
    //    up, which is where a stale frame reference surfaces;
    //  - the events (31) are the only cards played in the DISCARD phase,
    //    once each game, and The Bitter and Sweet Story changes every
    //    seat's hand size from one seat's play area.
    "Stealth Ritus",
    "Suppressing Fire",
    "Zapaderin",
    "Backflip",
    "Channeling the Beast",
    "Lucky Blow",
    "Up Yours!",
    "Quick Jab",
    "Haymaker",
    "Forearm Block",
    "Blood Brother Ambush",
    "Clan Loyalty",
    "Ghoul Escort",
    "Hunger Moon",
    "The Bitter and Sweet Story",
    "Narrow Minds",
    // Plain allies (tranche 1 wave 45). Procurer's action is the first
    // repeatable blood-from-the-bank grant an ALLY carries, and the Hunter
    // rushes with first strike on every hand strike. The Slashers, Outcast
    // Mage and the Hunter print Brujah / Tremere / Malkavian icons, which
    // no fixture vampire here carries — they are dealt, never recruited;
    // their gates are proven in tests/cards/plain-allies.test.ts.
    "The Slashers",
    "Outcast Mage",
    "Rafastio Ghoul",
    "Procurer",
    "Muddled Vampire Hunter",
    // Plain allies II (tranche 1 wave 46). Thadius Zho's Ⓓ action burns
    // blood from another seat's vampire and the ECTU Operative's burns a
    // vampire in TORPOR — both targets fixed at announcement and readable
    // as gone at resolution. Rom Gypsy is the first ALLY carrying a
    // location-style lockGrant. Tremere / Ravnos icons: dealt, not
    // recruited, by this fixture.
    "Thadius Zho",
    "ECTU Operative",
    "Rom Gypsy",
    // Allies with two Ⓓ actions (tranche 1 wave 47). Gregory Winter is the
    // pool's first card carrying TWO granted actions, so a resolver that
    // answers for the wrong grant shows up here as blood conservation
    // drifting; Amam LEAVES PLAY into the library rather than the ash
    // heap, and Young Bloods pays its killer — both are counters moving
    // on a path the replay invariant has to account for.
    "Young Bloods",
    "Gregory Winter",
    "Amam the Devourer",
    // The mummies (tranche 1 wave 48). Qetu adds a THIRD press credit pool
    // to the combat frame, which is the shape that strands a credit if the
    // spend order is wrong; Saatet-ta's one lock now offers three options.
    // All three leave play into the library, which the replay invariant
    // has to account for.
    "Qetu the Evil Doer",
    "Saatet-ta",
    "Nephren-Ka",
    // The mummies closed out (tranche 1 wave 49). `burnSelfAndBurnMinion`
    // takes TWO minions off the table in one resolution — the actor among
    // them — which is the shape that strands a frame reading its own
    // acting minion; Tutu unlocks himself on a phase boundary.
    "Akhenaten, The Sun Pharaoh",
    "Kherebutu",
    "Tutu the Doubly Evil One",
    // Bundle F, wave F2a: a bleed at any seat that pays pool, a press or
    // stealth by mode, and a Malkavian antitribu's bleed equipment. The
    // fuzz minions carry dem through the w28–w36 vampires.
    "Kindred Spirits",
    "Deny",
    "Enchanted Marionette",
    // Bundle F, wave F2b: a stealth modifier with a once-per-action burn
    // for −1 intercept, barred beside Lost in Crowds.
    "Into Thin Air",
    // Bundle F, wave F7a: cards that tick — an attached upkeep burn
    // burnable as an action, a blood store paid to its bearer, and two
    // locations that are equipment in hand.
    "The Haunting",
    "Cooler",
    "Palatial Estate",
    "Catacombs",
    // Bundle F, wave F7b: a vehicle that asks for an extra card at every
    // draw to replace a card its bearer played as an acting minion.
    "Learjet",
    // Bundle F, wave F3: the block attempt — two blocker reactions that
    // end the action, a modifier that fails a Sabbat block, and a master
    // block toll on a Black Hand vampire.
    "Voice of Madness",
    "Shattered Mirror",
    "Circumspect Revelation",
    "Dominion",
    // Bundle F, wave F4: intercept and unlocking to block — a reaction
    // that helps another blocker or unlocks another minion, a dual-typed
    // intercept card, and a Sabbat intercept location.
    "Babble",
    "Random Patterns",
    "Communal Haven: Temple",
    // Bundle F, wave F5: torpor — a strike, a directed action filtered by
    // blood and age, and a reaction after a combat with a Sabbat inferior.
    "Coma",
    "Sleep of Reason",
    "Cardinal Sin: Insubordination",
    // Bundle F, wave F6: moving blood and minions — blood onto an
    // uncontrolled Dementation vampire, a Black Hand attachment, and a
    // directed action that buries a card from the prey's uncontrolled
    // region.
    "The Call",
    "Blooding",
    "Memory's Fading Glimpse",
    // Bundle F, wave F8: a stealable location that pays and costs 4 pool
    // with every change of control, a master that cancels masters with a
    // lock-or-pool upkeep, and a master with an in-play vote for every
    // Methuselah or an out-of-turn 3 votes from hand.
    "High Museum of Art, Atlanta",
    "Bleeding the Vine",
    "Vox Senis",
    // Bundle F, wave F9: one maneuver-or-press credit, a card that bans
    // four Disciplines' cards around its bearer, and an ally whose own
    // aggravated hand strike burns him once it resolves.
    "Mind Tricks",
    "Blessing of Chaos",
    "Escaped Mental Patient",
    // Bundle F, wave F11: two secret choices revealed together, and a
    // referendum that switches two seats.
    "Malkavian Game",
    "Game of Malkav",
    "Dramatic Upheaval",
    // Bundle D, wave D3: a capped bleed only minions with Celerity may block.
    "Speed of Thought",
    // Bundle D, wave D4: a card that burns its bearer when combat empties
    // it, and a referendum on at least half of the table.
    "Anathema",
    "Finding the Path",
    // Bundle D, wave D5: moving and burning equipment, and intercept from
    // an Obfuscate modifier.
    "Nod",
    "Phased Motion Detector",
    "Illegal Search and Seizure",
    // Bundle D, wave D6: uncontrolled regions and locations.
    "Cairo Int'l Airport",
    "Rampage",
    // Bundle H, wave H2 (docs/anarchs-design.md §8.2): two cards that change
    // a vampire's sect, a bleed with a maneuver in the block's combat, an
    // action directed at every other Methuselah, life burned from an ally or
    // a retainer, and a reaction that locks its vampire to fail a bleed.
    "Go Anarch",
    "Galaric's Legacy",
    "Skullduggery",
    "Border Skirmish",
    "Smash and Grab",
    "The Mole",
    // Wave H5 (§8.5): blood burned by allocation, one vampire at a time.
    "Free States Rant",
    // Wave H6 (§8.6): last round's damage as strength, three combat-long
    // effects, and a round's own press.
    "Ecstatic Agony",
    "Improvised Tactics",
    "Frenzy",
    // Wave H7 (§8.7): hand strikes for a whole action, a bleed by a locked
    // vampire, and an action that's canceled before it resolves.
    "Uncontrollable Rage",
    "Force of Will",
    "The Kiss of Ra",
    // Bundle I, wave I2 (docs/sabbat-clans-design.md §1): a rush for a Black
    // Hand vampire, a location that feeds uncontrolled Nosferatu antitribu,
    // a maneuver and a press each combat, a two-Discipline intercept, and
    // cheaper Protean for Gangrel antitribu.
    "Shakar",
    "Nosferatu Kingdom",
    "Shadow of the Beast",
    "Quicken Sight",
    "The Path of the Feral Heart",
    // Bundle I, wave I5: a vampire's votes turned or canceled, a vote in each
    // political action, and a bar on the caller's votes.
    "Kindred Manipulation",
    "Demonstration",
    "City Gangrel Connections",
    "Confusion of the Eye",
    // Bundle I, wave I6: blood, pool, and unlocking.
    "Ventrue Investment",
    "Bay and Howl",
    "Patronage",
    "Zillah's Tears",
    // Bundle I, wave I7: private looks at a library, and an ally's damage as
    // an action.
    "Courier",
    "Steam Tunnels",
    "Marijava Thuggee",
    // Bundle I, wave I8: a vampire burned from hand, a question in each
    // unlock phase, and a bar on strike cards.
    "Out of Control",
    "Antediluvian Awakening",
    "Thoughts Betrayed",
    // Bundle I, wave I9: a weapon that Fortitude burns, a haven to burn, and a
    // question in the unlock phase of each seat with a counter.
    "Poker",
    "Brick Laying",
    "Deploy the Hand",
    // Bundle I, wave I10: first strike and a bought maneuver for one round, an
    // ally that must strike again, and a surcharge on every directed action.
    "Shadow Feint",
    "Quick Meld",
    "Black Spiral Buddy",
    "Talons of the Dead",
    // Bundle I, wave I11: one or more bishops, picked one at a time.
    "Inquisition",
    // Bundle J, wave J1: unlocks after a successful action.
    "Forced March",
    // Bundle J, wave J2: becoming Red List, and what comes of it.
    "Red List",
    "Trumped-Up Charges",
    "Big Game",
    "Rebirth",
    // Bundle J, wave J4: a second combat for the acting side, and a vampire
    // that few can target.
    "Hidden Lurker",
    "Sleep Unseen",
    // Bundle J, wave J6: what a card and a counter do in an unlock phase.
    "Society of Leopold",
    "Sabbat Threat",
    // Bundle J, wave J7: the one card used between two actions.
    "Heidelberg Castle, Germany",
    // Bundle K, wave K1: a location that locks for a master phase action, and
    // cards for the Laibon.
    "The Parthenon",
    "Enforcer",
    "Ancestor's Insight",
    // Bundle K, wave K2: stealth that asks what the action requires, a
    // modifier with a line for each kind of action, and two masters that ask
    // how a vampire came in.
    "Marijava Ghoul",
    "The Guruhi Are the Land",
    "Psychic Projection",
    "New in Town",
    "Legendary Vampire",
    // Bundle K, wave K3: cards with a line that cancels a frenzy, and two that
    // make an action fail.
    "Devil-Channel: Hands",
    "Devil-Channel: Throat",
    "Invoking the Beast",
    "Predator's Mastery",
    "Unseen Hibernation",
    "Secret Passage",
    // Bundle K, wave K4: two hunting grounds and two reliquaries.
    "Palace Hunting Ground",
    "Jungle Hunting Ground",
    "Reliquary: Biague",
    "Reliquary: Akunanse Remains",
    // Bundle K, wave K5: weapons, a retainer, and combat cards.
    "Elephant Guardian",
    "Kerrie",
    "Disguised Weapon",
    "Improvised Flamethrower",
    "Riposte",
    "The Death of My Conscience",
    "Rowan Ring",
    // Bundle K, wave K6: referendums.
    "Awe",
    "Overseer",
    "King's Favor",
    "Political Flux",
    "Rumors of Gehenna",
    // Bundle K, wave K7: the kholo titles.
    "Akunanse Kholo",
    "Guruhi Kholo",
    "Ishtarri Kholo",
    "Osebo Kholo",
    // Bundle K, wave K8: a card that calls another card's referendum.
    "Charming Lobby",
  ];
  const seats = ["A", "B", "C", "D"].map((id, i) => {
    const cards: CardInstance[] = [];
    for (let k = 0; k < deckNames.length; k++) {
      cards.push({ id: `${id}-card-${k}`, name: deckNames[k % deckNames.length]! });
    }
    // Seeded shuffle (Fisher–Yates).
    for (let k = cards.length - 1; k > 0; k--) {
      const j = rngInt(rng, k + 1);
      const a = cards[k]!;
      cards[k] = cards[j]!;
      cards[j] = a;
    }
    return {
      id,
      pool: 8,
      minions: [
        makeMinion(`${id}a`, id, {
          disciplines: {
            dom: i % 2 === 0 ? ("basic" as const) : ("superior" as const),
            obf: "basic" as const,
            pot: i % 2 === 0 ? ("superior" as const) : ("basic" as const),
            pro: i % 2 === 0 ? ("basic" as const) : ("superior" as const),
            ani: i % 2 === 0 ? ("basic" as const) : ("superior" as const),
          },
          blood: 3,
          capacity: 4,
          // Titles feed the referendum vote machinery (prince satisfies
          // Parity Shift's requirement, too).
          title: i % 2 === 0 ? ("prince" as const) : ("primogen" as const),
          // Clan/sect feed the "Requires a …" gating and clan-lock
          // locations (Gangrel → Backways; Sabbat/Anarch → politicals).
          clan: i % 2 === 0 ? ("Gangrel" as const) : ("Banu Haqim" as const),
          sect: i % 2 === 0 ? ("sabbat" as const) : ("anarch" as const),
          // Paths are a printed crypt trait (docs/path-cards-design.md).
          // This one plus `b` gives every seat the TWO ready Path of Power
          // vampires Privileged Position requires.
          path: "Power and the Inner Voice" as const,
        }),
        makeMinion(`${id}b`, id, {
          disciplines: {
            aus: i % 2 === 0 ? ("superior" as const) : ("basic" as const),
            pre: i % 2 === 0 ? ("basic" as const) : ("superior" as const),
            for: "basic" as const,
            tha: i % 2 === 0 ? ("basic" as const) : ("superior" as const),
            cel: i % 2 === 0 ? ("basic" as const) : ("superior" as const),
            obl: i % 2 === 0 ? ("superior" as const) : ("basic" as const),
          },
          blood: 2,
          capacity: 3,
          // Clan-gated granted actions: Hecata drives Pit of
          // Contemplation, Ministry drives Cave of Apples.
          clan: i % 2 === 0 ? ("Hecata" as const) : ("Ministry" as const),
          // Mirrors `a`'s sect, so an even seat controls TWO ready Sabbat
          // vampires. Stealth Ritus needs a ready Sabbat to play it and
          // ANOTHER ready Sabbat to burn the blood, so with one per seat it
          // would be dealt and never be playable — a card in the decks that
          // is never played teaches the fuzz nothing.
          sect: i % 2 === 0 ? ("sabbat" as const) : ("anarch" as const),
          path: "Power and the Inner Voice" as const,
        }),
        // The clans the play-from-hand family is gated on: Angel's Gift
        // requires a Salubri, Contraband a Ravnos, and neither would ever
        // be dealt a legal player otherwise.
        makeMinion(`${id}d`, id, {
          disciplines: {
            obf: i % 2 === 0 ? ("basic" as const) : ("superior" as const),
            ani: "basic" as const,
            tha: "basic" as const,
            // Tranquility Shield is [for] AND "Requires a Salubri", so it
            // is unplayable by anyone else in this fixture; Hunting the
            // Beast is [aus] with the same clan requirement.
            for: i % 2 === 0 ? ("superior" as const) : ("basic" as const),
            aus: i % 2 === 0 ? ("superior" as const) : ("basic" as const),
          },
          blood: 3,
          capacity: 4,
          clan: i % 2 === 0 ? ("Salubri" as const) : ("Ravnos" as const),
          // The justicar below must be Camarilla, or the title is dormant
          // (p. 39) and the cards that need one are never offered.
          sect: i % 2 === 0 ? ("camarilla" as const) : ("anarch" as const),
          // Temptation of Greater Power requires a ready justicar, and the
          // Justicar title cards in these decks are rarely played: in 150
          // seeds without this it was offered 0 times. No clan Justicar in
          // the decks names a Salubri, so this title contests nothing.
          title: i % 2 === 0 ? ("justicar" as const) : null,
          // Terrifying Visage attaches only to a Cathari, and Forward
          // Momentum only counts a Cathari's bleeds.
          path: "Cathari" as const,
        }),
        // The token-vampire gate: Waters of Duat requires a Ministry with
        // capacity 5 or more, Childe of the Revolution a baron. One
        // minion satisfies both, and neither card would ever be dealt a
        // legal player otherwise.
        makeMinion(`${id}e`, id, {
          blood: 3,
          capacity: 5,
          clan: "Ministry" as const,
          sect: "anarch" as const,
          title: "baron" as const,
          // Burial Site Hunting Ground's vampire branch, live since the
          // Path filter stopped being a dead `continue`.
          path: "Death and the Soul" as const,
        }),
        // A vampire already in torpor, so diablerise/rescue and the
        // blood-hunt referendum are exercised from the first turn.
        // Wave 115: a Toreador antitribu, so Palla Grande's bleed and
        // Foundation Exhibit's vote reach someone once this one is rescued.
        makeMinion(`${id}t`, id, {
          inTorpor: true,
          blood: 1,
          capacity: 2,
          clan: "Toreador antitribu" as const,
        }),
        // Charnas the Imp requires a Tremere, and no other minion here is
        // one — so without this it would be dealt and never played. Its
        // employ onto ANY minion, the unlock damage and the move off a
        // burning employer all need it in play (wave 118).
        makeMinion(`${id}r`, id, {
          blood: 3,
          capacity: 5,
          clan: "Tremere" as const,
          sect: "camarilla" as const,
          // `a`'s prince or primogen is of another sect, so that title is
          // dormant (p. 39) until a sect change; this one is in force.
          title: i % 2 === 0 ? ("prince" as const) : ("primogen" as const),
        }),
        // Crocodile's Tongue (wave 119) needs an Auspex vampire OLDER than
        // the capacity-4 blockers, or it is dealt and never played.
        makeMinion(`${id}o`, id, {
          blood: 3,
          capacity: 6,
          clan: "Toreador" as const,
          sect: "camarilla" as const,
          disciplines: { aus: "superior" as const, pre: "basic" as const },
        }),
        // Wave D2 (docs/data-cards-plan.md §6.1): no vampire here had
        // Dementation, Vicissitude, Obtenebration, Serpentis or Quietus, so
        // the wave's seven cards would be dealt and never played.
        // Bundle C, wave 134: a Lasombra on two seats and a Tzimisce on
        // the other two, so Salinger's rush, Hugo's intercept penalty and
        // Alessandro's strength each have a vampire to be about.
        makeMinion(`${id}q`, id, {
          blood: 4,
          capacity: 6,
          clan: i % 2 === 0 ? ("Lasombra" as const) : ("Tzimisce" as const),
          disciplines: {
            dem: "superior" as const,
            vic: "superior" as const,
            obt: "superior" as const,
            ser: "superior" as const,
            qui: "superior" as const,
          },
        }),
        // Wave 127: a Tremere antitribu, so Nephandus and Succubus have a
        // recruiter, carrying Antonio d'Erlette's own text, so his 4-transfer
        // search runs in the influence phase.
        (() => {
          const m = makeMinion(`${id}x`, id, {
            blood: 3,
            capacity: 5,
            clan: "Tremere antitribu" as const,
            sect: "sabbat" as const,
            disciplines: { dom: "basic" as const, tha: "superior" as const },
          });
          const entry = testRegistry["Antonio d'Erlette (G4)"]!.cryptEntry!();
          m.attached.push({
            card: { id: m.id, name: "Antonio d'Erlette (G4)" },
            controller: id,
            owner: id,
            locked: false,
            usedThisPhase: false,
            statics: entry.statics,
            tags: entry.tags,
            ...(entry.aura ? { aura: entry.aura } : {}),
          });
          return m;
        })(),
        // Wave 128: Ian Forestal (any Discipline as though basic, Master:
        // Discipline cards superior), Uta Kovacs (a rush, Thaumaturgy one
        // blood cheaper) and Reverend Blackwood (+1 on a damaging Blood
        // Sorcery strike), each carrying their own crypt text.
        ...(
          [
            ["w1", "Ian Forestal (G2)", { aus: "basic" as const }],
            ["w2", "Uta Kovacs (G4)", { tha: "basic" as const, aus: "basic" as const }],
            ["w3", "Reverend Blackwood (G2)", { tha: "superior" as const, pot: "basic" as const }],
            // Wave 129: Lucubratio (an Auspex card instead of the block's
            // lock) and Paul Cordwood (a crypt card for stealth/intercept).
            ["w4", "Lucubratio (G4)", { aus: "superior" as const, tha: "basic" as const }],
            ["w5", "Paul Cordwood (G4)", { aus: "superior" as const, obf: "basic" as const }],
            // Wave 130: Alejandro (locks to damage both combatants of a
            // combat he is not in), Selena (werewolf damage aggravated) and
            // Mosfair (Black Hand).
            ["w6", "Alejandro Aguirre (G3)", { aus: "basic" as const, tha: "basic" as const }],
            ["w7", "Selena (G3)", { aus: "superior" as const, tha: "superior" as const }],
            ["w8", "Mosfair (G4)", { cel: "basic" as const, tha: "basic" as const }],
            // Wave 131: Frondator (a rescue discount), Terrell (steals from
            // a younger vampire), Ayelea (borrows a Tremere antitribu until
            // the end of her controller's next turn) and Bryan (+1 bleed).
            // Fortitude on two, so Rapid Healing and Regeneration have a
            // torpid player.
            ["w9", "Frondator (G4)", { aus: "superior" as const, for: "basic" as const }],
            ["w10", "Terrell Harding (G3)", { aus: "superior" as const, cel: "basic" as const }],
            ["w11", "Ayelea, The Manipulator (G2)", { dom: "superior" as const, tha: "superior" as const }],
            ["w12", "Bryan Van Duesen (G2)", { dom: "superior" as const, for: "superior" as const }],
            // Wave 132: Keith (his controller's prey burns the Edge in her
            // unlock phase to burn 1 blood from him).
            ["w13", "Keith Moody (G4)", { dom: "superior" as const }],
            // Bundle C, wave 133: Father Juan (blood for stealth on his own
            // bleed), Urraca (+1 bleed with the Edge) and Marcel (pool on a
            // Gehenna card with the Edge). Their printed clan is Brujah
            // antitribu; the roster's shared clan stands in, since none of
            // the three reads its own clan.
            ["w14", "Father Juan Carlos (G4)", { cel: "basic" as const, pot: "basic" as const }],
            ["w15", "Urraca (G4)", { cel: "superior" as const, pot: "superior" as const }],
            ["w16", "Marcel de Breau (G3)", { cel: "superior" as const, pot: "superior" as const }],
            // Bundle C, wave 134: two rushes, a strength and an intercept
            // keyed to the opposing clan. These four keep their printed
            // clan, so Dogs of War and Vendetta (both require a Brujah
            // antitribu) have someone to play them.
            ["w17", "Amelia (G2)", { cel: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w18", "Salinger (G2)", { tha: "basic" as const, cel: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w19", "Alessandro Garcia (G4)", { pot: "basic" as const, pre: "basic" as const, pro: "basic" as const }],
            ["w20", "Hugo (G2)", { pot: "superior" as const, pre: "basic" as const }],
            // Bundle C, wave 135: a dodge once each combat, aggravated hand
            // strikes with a Baali bleed aura, and +1 strength. Printed clan.
            ["w21", "Bronwen (G2)", { cel: "superior" as const, pot: "superior" as const }],
            ["w22", "Hektor (G4)", { cel: "superior" as const, pot: "superior" as const }],
            ["w23", "Richter, The Templar of Du Mont (G2)", { cel: "superior" as const, pot: "superior" as const }],
            // Bundle C, wave 136: a pool payout after a referendum, a
            // title-gained burn, a stealth read off the target's bishops,
            // and a failed-block blood move. Printed clan and titles.
            ["w24", "Armin Brenner (G4)", { cel: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w25", "Sela (G2)", { cel: "basic" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w26", "Sarah Brando (G2)", { cel: "superior" as const }],
            ["w27", "Rigby, Crusade Vanguard (G2)", { cel: "superior" as const, pot: "basic" as const, pre: "superior" as const }],
            // Bundle F, wave F1: +1 intercept, +1 bleed, Black Hand and +1
            // strength. Printed clan, sect, title and Disciplines.
            ["w28", "Kite (G2)", { obf: "basic" as const, pre: "basic" as const, aus: "superior" as const, dem: "superior" as const }],
            ["w29", "Persephone Tar-Anis (G4)", { cel: "basic" as const, pot: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const }],
            ["w30", "Rodolfo (G3)", { pro: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const }],
            ["w31", "The Colonel (G3)", { cel: "basic" as const, dem: "basic" as const, obf: "basic" as const, aus: "superior" as const }],
            ["w32", "Roger Farnsworth (G3)", { aus: "basic" as const, obf: "superior" as const }],
            ["w33", "Muriel Foucade (G2)", { aus: "basic" as const, dem: "superior" as const }],
            ["w34", "Quira, The Bitch Queen (G2)", { obt: "basic" as const, tha: "basic" as const, aus: "superior" as const, obf: "superior" as const }],
            ["w35", "Bloody Mary (G5)", { pre: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const }],
            ["w36", "Lazarus James (G4)", { obf: "basic" as const, tha: "basic" as const, aus: "superior" as const, dem: "superior" as const, pre: "superior" as const }],
            // Bundle F, wave F2a: +1 stealth and a Giovanni bleed aura.
            ["w37", "Harold Zettler, Pentex Director (G4)", { vic: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const, pot: "superior" as const }],
            // Bundle F, wave F2b: a table-wide hand size, a political bar,
            // and a Malkavian bleed cost and stealth aura.
            ["w38", "Aristotle de Laurent (G3)", { pot: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const, pre: "superior" as const }],
            ["w39", "Bela (G5)", { ani: "basic" as const, obf: "basic" as const, pro: "basic" as const, dem: "superior" as const }],
            ["w40", "Tryphosa (G4)", { aus: "superior" as const, dem: "superior" as const, dom: "superior" as const, obf: "superior" as const, pot: "superior" as const }],
            // Bundle F, wave F4: burns blood to unlock and block an action
            // aimed at a location his Methuselah controls.
            ["w41", "General Perfidio Díos (G3)", { dem: "basic" as const, obf: "basic" as const, aus: "superior" as const }],
            // Bundle F, wave F6: a younger-vampire steal, an up-to-2 steal
            // from a Sabbat vampire, and a retainer stolen or drained.
            ["w42", "Apolonia Czarnecki (G5)", { pre: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const }],
            ["w43", "Hannibal (G2)", { cel: "basic" as const, dom: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const }],
            ["w44", "Virgil (G2)", { cel: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const }],
            // Bundle F, wave F8: burns a location for stealth, and a prey
            // burn after any political referendum passes. Printed clan,
            // sect and title.
            ["w45", "Osric Vladislav (G5)", { cel: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const }],
            ["w46", "Lutz von Hohenzollern (G4)", { pot: "basic" as const, aus: "superior" as const, dem: "superior" as const, obf: "superior" as const, pre: "superior" as const }],
            // Bundle F, wave F10: plays Ventrue cards as one, no frenzy
            // cards on him, and a random hand card swapped for an ash heap
            // card. Printed clan, sect and title.
            ["w47", "Gem Ghastly (G5)", { aus: "basic" as const, dem: "superior" as const, obf: "superior" as const }],
            ["w48", "Aleister Crowley (G5)", { aus: "basic" as const, obf: "basic" as const, dem: "superior" as const, pre: "superior" as const, tha: "superior" as const }],
            ["w49", "Imogen (G2)", { obf: "basic" as const, pro: "basic" as const, vic: "basic" as const, aus: "superior" as const, dem: "superior" as const }],
            // Bundle F, wave F9: equips a weapon from hand before range,
            // once each combat. Printed clan, so Escaped Mental Patient
            // (Malkavian antitribu) can be recruited.
            ["w50", "White Lily (G4)", { cel: "basic" as const, dom: "basic" as const, for: "basic" as const, dem: "superior" as const, obf: "superior" as const }],
            // Bundle D, wave D1: +2 bleed; Tremere bars and strength; a
            // combat-card cut; a Potence cut. Printed clan, sect and title.
            ["w51", "Gwendolyn (G2)", { aus: "basic" as const, tha: "basic" as const, cel: "superior" as const, for: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w52", "Reginald Moore (G4)", { pre: "superior" as const }],
            ["w53", "Adana de Sforza (G4)", { aus: "basic" as const, cel: "superior" as const, obf: "superior" as const, pot: "superior" as const, pre: "superior" as const, pro: "superior" as const }],
            ["w54", "Jann Berger (G4)", { dem: "basic" as const, for: "basic" as const, cel: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            // Bundle D, wave D2: bleed against a ready Ventrue; a Giovanni
            // aura against a ready Brujah; the prey's hand size.
            ["w55", "Constanza Vinti (G2)", { cel: "superior" as const, dom: "superior" as const, pot: "superior" as const }],
            ["w56", "Vasilis, The Traitor of Don Cruez (G2)", { pre: "basic" as const }],
            ["w57", "Tomaine (G4)", { cel: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            // Bundle D, wave D3: a block bar on primogen; blockers burn 1 blood.
            ["w58", "Volker, The Puppet Prince (G2)", { pot: "basic" as const, cel: "superior" as const }],
            ["w59", "Dónal O'Connor (G2)", { cel: "superior" as const, dom: "superior" as const, pot: "superior" as const }],
            // Bundle D, wave D4: a rush on other Methuselahs' minions, and no
            // blood hunt beside a ready prince or justicar.
            ["w60", "Theo Bell (G2)", { cel: "basic" as const, dom: "basic" as const, pre: "basic" as const, pot: "superior" as const }],
            // Bundle D, wave D5: a draw after a successful equip action.
            ["w61", "Herbert Westin (G4)", { pot: "basic" as const, obf: "superior" as const, pre: "superior" as const }],
            // Bundle D, wave D6: 2 blood to a younger uncontrolled vampire.
            ["w62", "Menele (G3)", { aus: "basic" as const, dom: "basic" as const, cel: "superior" as const, pot: "superior" as const, pre: "superior" as const, tha: "superior" as const }],
            // Bundle D, wave D8: another combat with the same minion.
            ["w63", "Akram (G2)", { pot: "basic" as const, pre: "basic" as const, cel: "superior" as const, qui: "superior" as const }],
            // Bundle E, wave E1: intercept, strength, two Discipline cuts,
            // and a press with a rush on Baali (none is dealt, so that rush
            // is never offered here).
            ["w64", "Anton (G2)", { cel: "basic" as const, obf: "basic" as const, vic: "basic" as const, ani: "superior" as const, aus: "superior" as const }],
            ["w65", "Corine Marcón (G2)", { ani: "basic" as const, aus: "superior" as const, vic: "superior" as const }],
            ["w66", "Ludmijla Rakoczy (G5)", { ani: "superior" as const, aus: "superior" as const, vic: "superior" as const }],
            ["w67", "Meshenka (G2)", { ani: "superior" as const, aus: "superior" as const, vic: "superior" as const }],
            ["w68", "Lady Zara Slatikov (G4)", { ani: "superior" as const, aus: "superior" as const, obf: "superior" as const, vic: "superior" as const }],
            // Bundle E, wave E2: bleed beside Ludmijla; bleed against a
            // younger ready Tzimisce; a surcharge; a waived cost; blood from
            // Purchase Pact.
            ["w69", "Rurik Rakoczy (G5)", { aus: "basic" as const, ani: "superior" as const, vic: "superior" as const }],
            ["w70", "Stravinsky (G2)", { pot: "basic" as const, ani: "superior" as const, aus: "superior" as const, vic: "superior" as const }],
            ["w71", "Jane Sims (G4)", { ani: "basic" as const, aus: "basic" as const, pro: "basic" as const, vic: "superior" as const }],
            ["w72", "Dragos (G2)", { vic: "basic" as const, ani: "superior" as const, aus: "superior" as const }],
            ["w73", "Radu Bistri (G4)", { ani: "basic" as const, pre: "basic" as const, vic: "basic" as const, aus: "superior" as const, dom: "superior" as const }],
            // Bundle E, wave E4: aggravated hands for blood, once each combat
            // and once each round, and a strike for blood.
            ["w74", "Lambach (G2)", { pre: "basic" as const, ani: "superior" as const, aus: "superior" as const, dom: "superior" as const, vic: "superior" as const }],
            ["w75", "Lady Vadislava (G5)", { nec: "basic" as const, ani: "superior" as const, aus: "superior" as const, dom: "superior" as const, vic: "superior" as const }],
            ["w76", "Laika (G4)", { chi: "basic" as const, obf: "basic" as const, vic: "basic" as const, ani: "superior" as const, aus: "superior" as const }],
            // Bundle E, wave E5: graft counters, a capacity loss after a
            // hand strike, and hand size after a vampire goes to torpor.
            ["w77", "Dr. Morrow, The Skindoctor (G5)", { for: "basic" as const, aus: "superior" as const, vic: "superior" as const }],
            ["w78", "Violet Tremain (G2)", { dom: "basic" as const, pre: "basic" as const, tha: "basic" as const, vic: "basic" as const }],
            ["w79", "Sascha Vykos, The Angel of Caine (G2)", { ani: "basic" as const, dom: "basic" as const, aus: "superior" as const, tha: "superior" as const, vic: "superior" as const }],
            // Bundle E, wave E8: an extra draw after a combat card, and after
            // a Vicissitude card.
            ["w80", "Count Vladimir Rustovitch (G4)", { dom: "basic" as const, pot: "basic" as const, pro: "basic" as const, ani: "superior" as const, aus: "superior" as const, vic: "superior" as const }],
            ["w81", "Duality (G4)", { ani: "basic" as const, aus: "superior" as const, vic: "superior" as const }],
            // Bundle G, wave G1: an immunity, a press, Black Hand, intercept
            // against diablerie, a Mytherceria cut, and an equip-stealth
            // aura. Printed clan, title, capacity and Disciplines.
            ["w82", "Carolina Vález (G5)", { aus: "basic" as const, dom: "superior" as const, obt: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w83", "Charles Delmare (G5)", { cel: "basic" as const, dom: "superior" as const, obt: "superior" as const, pot: "superior" as const }],
            ["w84", "Ermenegildo, The Rake (G4)", { pot: "basic" as const, dom: "superior" as const, obt: "superior" as const }],
            ["w85", "Lisette Vizquel (G2)", { pro: "basic" as const, dom: "superior" as const, pot: "superior" as const }],
            ["w86", "Omme Enberbenight (G4)", { cel: "basic" as const, dom: "basic" as const, myt: "superior" as const, obt: "superior" as const }],
            ["w87", "Roderick Phillips March (G4)", { cel: "basic" as const, obt: "basic" as const, tha: "basic" as const, dom: "superior" as const, myt: "superior" as const }],
            // Wave G2: a dearer rescue, a lock for a master phase action, a
            // pool to unlock, blood for bleed, and masters for intercept.
            ["w88", "Mitchell, The Headhunter (G2)", { obt: "basic" as const, pot: "basic" as const }],
            ["w89", "Isanwayen (G4)", { dom: "superior" as const, myt: "superior" as const, obt: "superior" as const }],
            ["w90", "Pherydima (G4)", { obt: "basic" as const, pot: "basic" as const, dom: "superior" as const, myt: "superior" as const, nec: "superior" as const }],
            ["w91", "Francisco Domingo de Polonia (G2)", { pro: "basic" as const, dom: "superior" as const, obt: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w92", "Virginie, Prodigy (G4)", { obt: "basic" as const, dom: "superior" as const, pot: "superior" as const }],
            ["w93", "Angelica, The Canonicus (G2)", { cel: "basic" as const, obf: "basic" as const, dom: "superior" as const, obt: "superior" as const, pot: "superior" as const }],
            // Wave G4: intercept lost to younger Sabbat vampires only.
            ["w94", "Lucita (G2)", { cel: "basic" as const, pot: "basic" as const, dom: "superior" as const, for: "superior" as const, obt: "superior" as const }],
            // Wave G6: a first-round maneuver, and three strikes of their own.
            ["w95", "Antón de Concepción (G4)", { aus: "basic" as const, ani: "superior" as const, dom: "superior" as const, obt: "superior" as const, pot: "superior" as const }],
            ["w96", "Aurora Van Brande, Paladin (G2)", { dom: "basic" as const, for: "basic" as const, pot: "basic" as const, obt: "superior" as const }],
            ["w97", "Luca Italicus (G4)", { tha: "basic" as const, dom: "superior" as const, for: "superior" as const, nec: "superior" as const, obt: "superior" as const, pot: "superior" as const }],
            ["w98", "Lord Leopold Valdemar (G5)", { cel: "basic" as const, dom: "basic" as const, obf: "basic" as const, obt: "superior" as const, pot: "superior" as const }],
            // Wave G9: a second ballot, blood for an abstention, and a free
            // unlock after a passed referendum.
            ["w99", "Gratiano (G2)", { obf: "basic" as const, pot: "basic" as const, dom: "superior" as const, obt: "superior" as const }],
            ["w100", "Alvaro, The Scion of Angelica (G2)", { dom: "basic" as const, pre: "basic" as const, obt: "superior" as const, pot: "superior" as const }],
            ["w101", "Antonio Delgado (G2)", { tha: "basic" as const, dom: "superior" as const, obt: "superior" as const, pot: "superior" as const }],
            // Bundle H, wave H1: +1 bleed, stealth on undirected actions,
            // two conditional intercepts, bleed against a ready Ravnos, and
            // +2 transfers. The free vampires bring nothing that this list
            // doesn't have. Printed clan, sect, title and capacity.
            ["w102", "Suzanne Kadim (G3)", { aus: "basic" as const, dom: "basic" as const, obf: "basic" as const, cel: "superior" as const, pre: "superior" as const }],
            ["w103", "Antonino (G3)", { ani: "basic" as const, pre: "basic" as const, pro: "basic" as const, for: "superior" as const }],
            ["w104", "Chandler Hungerford (G2)", { pro: "superior" as const }],
            ["w105", "David Morgan, The Scourge (G3)", { aus: "basic" as const, pot: "basic" as const }],
            ["w106", "Katarina (G2)", { pot: "basic" as const, pro: "basic" as const, ani: "superior" as const, for: "superior" as const }],
            ["w107", "Ingrid Rossler (G2)", { dom: "basic" as const, ani: "superior" as const, for: "superior" as const, pro: "superior" as const }],
            // Wave H3: two rushes, a bar on contracts, first strike with a
            // gun, retainers that lose their abilities, and a hunt that
            // costs an unlock.
            ["w108", "Faruq (G2)", { dom: "basic" as const, for: "basic" as const, pot: "basic" as const, ani: "superior" as const, pro: "superior" as const }],
            ["w109", "Hrothulf (G3)", { dom: "basic" as const, pot: "basic" as const, pro: "basic" as const, cel: "superior" as const, for: "superior" as const, pre: "superior" as const }],
            ["w110", "Iliana (G2)", { tha: "basic" as const, dom: "superior" as const, for: "superior" as const, pro: "superior" as const }],
            ["w111", "Ruth McGinley (G3)", { aus: "basic" as const, cel: "basic" as const, obf: "basic" as const, dem: "superior" as const }],
            ["w112", "Stanislava (G2)", { ani: "superior" as const, cel: "superior" as const, dom: "superior" as const, for: "superior" as const, pro: "superior" as const }],
            ["w113", "Eddie Gaines (G3)", { dem: "basic" as const, pot: "basic" as const }],
            // Wave H4: looks, draws, and the unlock phase.
            ["w114", "Ramona (G2)", { for: "basic" as const, pro: "basic" as const }],
            ["w115", "Beckett (G3)", { cel: "basic" as const, ani: "superior" as const, for: "superior" as const, pro: "superior" as const }],
            ["w116", "Gerard Rafin (G3)", { ani: "basic" as const, for: "basic" as const, obf: "superior" as const, pot: "superior" as const }],
            ["w117", "Kurt Densch (G3)", { ani: "basic" as const, aus: "basic" as const, cel: "basic" as const, obf: "superior" as const, pot: "superior" as const }],
            ["w118", "Ira Rivers (G3)", { ani: "basic" as const, pre: "basic" as const, aus: "superior" as const, cel: "superior" as const }],
            // Wave H5: a vote bought with blood, votes in her own blood hunt
            // and intercept for blood, and another vampire's votes changed.
            ["w119", "Sundown (G3)", { obf: "basic" as const, pre: "basic" as const, ani: "superior" as const, pot: "superior" as const }],
            ["w120", "Ilyana Ravidovich (G3)", { aus: "basic" as const, dom: "basic" as const, for: "basic" as const, pre: "basic" as const }],
            ["w121", "Michael Luther (G3)", { aus: "basic" as const, pre: "basic" as const }],
            // Wave H6: 2 votes as a title, one prevention a combat, and
            // strength for blood.
            ["w122", "Xaviar (G3)", { aus: "basic" as const, cel: "basic" as const, pot: "basic" as const, ani: "superior" as const, for: "superior" as const, pro: "superior" as const }],
            // Wave H8: any Brujah can borrow Gengis, any Gangrel can search
            // with Lord Ashton's text, and an advanced vampire can merge.
            ["w123", "Gengis (G3)", { aus: "basic" as const, cel: "basic" as const, pot: "basic" as const }],
            ["w124", "Lord Ashton (G3)", { for: "basic" as const, pro: "basic" as const, ani: "superior" as const }],
            ["w125", JEREMY_ADV, { ...JEREMY_LEVELS }],
            // Bundle I, wave I1: flat statics, Black Hand, two Celerity
            // cuts, a hand size, and stealth on political actions. The free
            // vampires print no ability. Printed clan, title and capacity.
            ["w126", "Dylan (G2)", { aus: "basic" as const, cel: "basic" as const, dom: "basic" as const, for: "basic" as const, pro: "basic" as const }],
            ["w127", "Lazverinus, Thrall of Lambach (G2)", { pro: "basic" as const, aus: "superior" as const, dom: "superior" as const, for: "superior" as const, pot: "superior" as const }],
            ["w128", "Calebos (G2)", { cel: "basic" as const, ani: "superior" as const, obf: "superior" as const, pot: "superior" as const }],
            ["w129", "Jost Werner (G2)", { ani: "basic" as const, aus: "superior" as const, pre: "superior" as const }],
            ["w130", "Ingram Frizer (G3)", { ani: "basic" as const, pot: "basic" as const, aus: "superior" as const, obf: "superior" as const }],
            ["w131", "Skryta Zyleta (G3)", { obf: "basic" as const, pot: "basic" as const, pro: "basic" as const, cel: "superior" as const }],
            ["w132", "Miller Delmardigan, Teacher of Bahari (G2)", { aus: "basic" as const, pro: "basic" as const, cel: "superior" as const, pre: "superior" as const }],
            ["w133", "Mitru the Hunter (G4)", { ani: "basic" as const, for: "basic" as const, cel: "superior" as const, obf: "superior" as const, pro: "superior" as const }],
            ["w134", "Christanius Lionel, The Mad Chronicler (G2)", { pot: "basic" as const, ani: "superior" as const, obf: "superior" as const }],
            ["w135", "Jessica (G2 ADV)", { aus: "superior" as const, cel: "superior" as const, obt: "superior" as const, pre: "superior" as const }],
            // Bundle I, wave I3 (docs/sabbat-clans-design.md §8): the vampire
            // that plays no action card and carries nothing, the Red List
            // vampire with a rush of his own, and the two that set the range.
            ["w136", "Beast, The Leatherface of Detroit (G2)", { ani: "basic" as const, cel: "basic" as const, obf: "superior" as const, pot: "superior" as const }],
            ["w137", "Enkidu, The Noah (G4)", { for: "basic" as const, ani: "superior" as const, cel: "superior" as const, obf: "superior" as const, pot: "superior" as const, pro: "superior" as const }],
            ["w138", "Cailean (G2)", { dom: "basic" as const, ani: "superior" as const, obf: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w139", "Michael diCarlo (G4)", { obf: "basic" as const, qui: "basic" as const, cel: "superior" as const }],
            // Bundle I, wave I4: a bleed at whoever failed one, blood to cut
            // a bleed, blood for a title and for intercept, intercept by
            // sect, and a bleed counted from an ash heap.
            ["w140", "Donatien (G2)", { cel: "basic" as const, pot: "basic" as const, aus: "superior" as const, pre: "superior" as const }],
            ["w141", "Greta Kircher (G2)", { obf: "basic" as const, aus: "superior" as const, cel: "superior" as const, pre: "superior" as const }],
            ["w142", "Matteus, Flesh Sculptor (G2)", { aus: "superior" as const, cel: "superior" as const, pre: "superior" as const, vic: "superior" as const }],
            ["w143", "Teresita, The Godmother (G3)", { for: "basic" as const, ani: "superior" as const, obf: "superior" as const, pot: "superior" as const }],
            ["w144", "Yong-Sun, Harmonist (G2 ADV)", { aus: "basic" as const, ani: "superior" as const, obf: "superior" as const, pot: "superior" as const, tha: "superior" as const }],
            // Bundle I, wave I5: blood to make a vampire abstain, and a
            // dearer Edge.
            ["w145", "Quentin (G2)", { cel: "basic" as const, obt: "basic" as const, aus: "superior" as const, dom: "superior" as const, for: "superior" as const }],
            ["w146", "Vincent Day, Paladin and Paragon (G2)", { aus: "basic" as const, dom: "basic" as const, for: "basic" as const, pot: "basic" as const, tha: "basic" as const }],
            // Bundle I, wave I6: 1 blood to another Sabbat vampire, and 1
            // blood to leave torpor.
            ["w147", "Kyle Strathcona, Cardinal of Canada (G2)", { for: "basic" as const, aus: "superior" as const, dom: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w148", "Venere Carboni (G3)", { ani: "basic" as const, aus: "superior" as const, cel: "superior" as const, pre: "superior" as const }],
            // Bundle I, wave I7: a look that discards a political action.
            ["w149", "Kendrick (G2)", { aus: "basic" as const, obf: "basic" as const, ani: "superior" as const, pot: "superior" as const }],
            // Bundle I, wave I8: a bar on the blood hunt, and counters on
            // locations.
            ["w150", "March Halcyon (G2)", { for: "basic" as const }],
            ["w151", "Dominique (G2)", { ani: "basic" as const, dom: "basic" as const, vic: "basic" as const, aus: "superior" as const, for: "superior" as const }],
            // Bundle I, wave I10.
            ["w152", "Harry Reese (G3)", { cel: "basic" as const, obf: "basic" as const, for: "superior" as const, pro: "superior" as const }],
            // Bundle I, wave I11: a charge at the tally, and a diablerie that
            // he must attempt.
            ["w153", "Hartmut Stover (G3)", { dom: "basic" as const, for: "basic" as const, cel: "superior" as const, obf: "superior" as const, pro: "superior" as const }],
            ["w154", "Phillipe Rigaud (G4)", { ani: "basic" as const, aus: "basic" as const, obt: "basic" as const, dom: "superior" as const, obf: "superior" as const, pro: "superior" as const }],
            // Bundle J, wave J1: a justicar, and a Red List thief.
            ["w155", "Madame Guil (G3)", { for: "basic" as const, pot: "basic" as const, ser: "basic" as const, aus: "superior" as const, cel: "superior" as const, pre: "superior" as const }],
            ["w156", "Alexis Sorokin (G4)", { for: "basic" as const, cel: "superior" as const, chi: "superior" as const, obf: "superior" as const, pro: "superior" as const }],
            // Bundle J, wave J2: stronger against a Red List minion.
            ["w157", "Echo (G4)", { aus: "basic" as const, dom: "basic" as const, cel: "superior" as const, obf: "superior" as const, pot: "superior" as const }],
            // Bundle J, wave J3: rushes, a bar on weapons, a bleed for every
            // Sabbat vampire, and two more vampires that can merge.
            ["w158", "Lucinde, Alastor (G3)", { obf: "basic" as const, pot: "basic" as const, tha: "basic" as const, dom: "superior" as const, for: "superior" as const, pre: "superior" as const }],
            ["w159", "Antara (G4)", { aus: "basic" as const, obf: "basic" as const, pre: "basic" as const, cel: "superior" as const, for: "superior" as const, qui: "superior" as const }],
            ["w160", "Count Germaine (G4)", { ...GERMAINE_LEVELS }],
            ["w161", GERMAINE_ADV, { ...GERMAINE_LEVELS }],
            ["w162", "Marcus Vitel (G3)", { ...MARCUS_LEVELS }],
            ["w163", MARCUS_ADV, { ...MARCUS_LEVELS, pot: "superior" as const }],
            // Bundle J, wave J4: cards held back during his actions, and blood
            // instead of a lock.
            ["w164", "Skidmark (G4)", { aus: "basic" as const, pot: "basic" as const, for: "superior" as const, obf: "superior" as const }],
            ["w165", "Lucas Halton (G3)", { qui: "basic" as const, aus: "superior" as const, cel: "superior" as const, dom: "superior" as const, tha: "superior" as const }],
            // Bundle J, wave J5: votes that another justicar takes away, a
            // dodge and a maneuver for blood, and damage to several vampires.
            ["w166", "Anastasz di Zagreb (G3)", { ani: "basic" as const, cel: "basic" as const, dom: "basic" as const, aus: "superior" as const, tha: "superior" as const }],
            ["w167", "Juggler (G3)", { obf: "basic" as const, pot: "basic" as const, cel: "superior" as const, dom: "superior" as const }],
            ["w168", "Jaroslav Pascek (G3)", { for: "basic" as const, obf: "basic" as const, cel: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            // Bundle J, wave J6: a card moved in the unlock phase, and a
            // vampire that an older Giovanni steals then.
            ["w169", "Jayne Jonestown (G4)", { pre: "superior" as const }],
            ["w170", "Benedict Giovanni, Agent (G4)", { cel: "basic" as const, dom: "basic" as const, nec: "basic" as const, for: "superior" as const, pot: "superior" as const }],
            // Bundle J, wave J7: no directed actions, a strike that sends to
            // torpor, and blood from a hunt for the pool.
            ["w171", "Rabbat, The Sewer Goddess (G4)", { pot: "basic" as const, ani: "superior" as const, for: "superior" as const, obf: "superior" as const }],
            // Bundle J, wave J8: plays the cards of every sect and clan.
            ["w172", "Mata Hari (G4)", { aus: "basic" as const, for: "basic" as const, qui: "basic" as const, chi: "superior" as const, obf: "superior" as const }],
            // Bundle K, wave K1: the Laibon. Statics, intercept for blood, a
            // tally tax, a rush, and a cancel in the as-played window.
            ["w173", "Tatu Sawosa (G4)", { ani: "basic" as const, cel: "basic" as const, aus: "superior" as const, obf: "superior" as const, pot: "superior" as const }],
            ["w174", "Amavi (G4)", { pre: "basic" as const, pro: "basic" as const, abo: "superior" as const, ani: "superior" as const, for: "superior" as const }],
            ["w175", "Batsheva (G4)", { obt: "basic" as const, pot: "basic" as const, ani: "superior" as const, pre: "superior" as const }],
            ["w176", "Cesewayo (G4)", { ani: "basic" as const, aus: "superior" as const, cel: "superior" as const, dom: "superior" as const, pot: "superior" as const, tha: "superior" as const }],
            ["w177", "Aren, Priest of Eshu (G4)", { ani: "basic" as const, obf: "basic" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w178", "Nangila Were (G4)", { obf: "basic" as const, ser: "basic" as const, ani: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w179", "Khalu (G3)", { ani: "basic" as const, pro: "basic" as const, aus: "superior" as const, cel: "superior" as const, pot: "superior" as const }],
            // Bundle K, wave K2: a bleed bonus for Presence, a cost cut with
            // stealth, and prevention with pool from a bleed.
            ["w180", "Shasa Abu Badr (G4)", { cel: "basic" as const, for: "basic" as const, pre: "superior" as const }],
            ["w181", "Jibade el-Bahrawi (G4)", { aus: "basic" as const, cel: "superior" as const, dem: "superior" as const, for: "superior" as const, pre: "superior" as const }],
            ["w182", "Ganhuru (G4)", { cel: "basic" as const, pro: "basic" as const, for: "superior" as const, pre: "superior" as const }],
            // Bundle K, wave K4: blood for an uncontrolled vampire, a card
            // burned from hand, and a toll and a burn on whoever blocks.
            ["w183", "Ugadja (G4)", { dom: "basic" as const, for: "basic" as const, abo: "superior" as const, ani: "superior" as const, pot: "superior" as const, pre: "superior" as const }],
            ["w184", "Uchenna (G4)", { abo: "superior" as const, ani: "superior" as const, for: "superior" as const }],
            ["w185", "Kamiri wa Itherero (G4)", { pot: "basic" as const, qui: "basic" as const, abo: "superior" as const, ani: "superior" as const, for: "superior" as const, obf: "superior" as const }],
          ] as const
        )
          // Each of these to one seat, a different one from seed to seed. A
          // copy for every seat put over 400 minions on the table, and seed
          // 88 reached DECISION_CAP without a loop (owner, December 23, 2026).
          .filter((_, n) => (n + i + seed) % 4 === 0)
          .map(([suffix, crypt, disciplines]) => {
          const brujahAntitribu = WAVE_134_CRYPT.has(crypt);
          const m = makeMinion(`${id}${suffix}`, id, {
            blood: 3,
            capacity: 5,
            clan: brujahAntitribu ? ("Brujah antitribu" as const) : ("Tremere antitribu" as const),
            sect: "sabbat" as const,
            disciplines: { ...disciplines },
            // Ayelea's printed title, so Hand Intervention (a titled Sabbat
            // vampire) has a caller; Amelia's and Salinger's, so Dogs of
            // War has a Brujah antitribu caller with a vote.
            ...(crypt === "Ayelea, The Manipulator (G2)" ? { title: "cardinal" as const } : {}),
            ...(crypt === "Amelia (G2)" ? { title: "bishop" as const } : {}),
            ...(crypt === "Salinger (G2)" ? { title: "archbishop" as const } : {}),
            ...(crypt === "Armin Brenner (G4)"
              ? { title: "archbishop" as const, titleCity: "Washington, D.C." }
              : {}),
            ...(crypt === "Sela (G2)" ? { title: "bishop" as const } : {}),
            ...((["w17", "w18", "w19", "w20", "w21", "w22", "w23", "w24", "w25", "w26", "w27"] as string[]).includes(suffix)
              ? { clan: "Brujah antitribu" as const }
              : {}),
            ...((["w28", "w29", "w30", "w31", "w32", "w33", "w34", "w37", "w38", "w41", "w43", "w44", "w49"] as string[]).includes(suffix)
              ? { clan: "Malkavian antitribu" as const }
              : {}),
            ...(crypt === "Kite (G2)" ||
            crypt === "Rodolfo (G3)" ||
            crypt === "General Perfidio Díos (G3)" ||
            crypt === "Virgil (G2)"
              ? { title: "bishop" as const }
              : {}),
            ...(crypt === "Hannibal (G2)" ? { title: "cardinal" as const } : {}),
            ...(crypt === "Apolonia Czarnecki (G5)" ? { clan: "Malkavian" as const, sect: "camarilla" as const } : {}),
            ...(crypt === "Bloody Mary (G5)"
              ? { clan: "Malkavian" as const, sect: "camarilla" as const, title: "primogen" as const }
              : {}),
            ...(crypt === "Lazarus James (G4)" ? { clan: "Malkavian" as const, sect: "camarilla" as const } : {}),
            ...(crypt === "Osric Vladislav (G5)" ? { clan: "Malkavian" as const, sect: "camarilla" as const } : {}),
            ...(crypt === "Lutz von Hohenzollern (G4)"
              ? { clan: "Malkavian" as const, sect: "camarilla" as const, title: "innerCircle" as const }
              : {}),
            ...(crypt === "Gem Ghastly (G5)"
              ? { clan: "Malkavian" as const, sect: "camarilla" as const, title: "primogen" as const }
              : {}),
            ...(crypt === "Mata Hari (G4)"
              ? { clan: "Ravnos" as const, sect: "independent" as const, capacity: 7, title: "votes2" as const }
              : {}),
            ...(crypt === "Aleister Crowley (G5)" ? { clan: "Malkavian" as const, sect: "camarilla" as const } : {}),
            ...(crypt === "Imogen (G2)" ? { title: "archbishop" as const } : {}),
            ...(crypt === "White Lily (G4)" ? { clan: "Malkavian antitribu" as const } : {}),
            ...(crypt === "Bela (G5)" ? { clan: "Malkavian" as const, sect: "independent" as const } : {}),
            ...(crypt === "Gwendolyn (G2)" || crypt === "Adana de Sforza (G4)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "innerCircle" as const }
              : {}),
            ...(crypt === "Reginald Moore (G4)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "primogen" as const }
              : {}),
            ...(crypt === "Jann Berger (G4)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Monaco" }
              : {}),
            ...(crypt === "Constanza Vinti (G2)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Rome" }
              : {}),
            ...(crypt === "Vasilis, The Traitor of Don Cruez (G2)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const }
              : {}),
            ...(crypt === "Tomaine (G4)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "primogen" as const }
              : {}),
            ...(crypt === "Volker, The Puppet Prince (G2)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Frankfurt" }
              : {}),
            ...(crypt === "Dónal O'Connor (G2)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Dublin" }
              : {}),
            ...(crypt === "Theo Bell (G2)" ? { clan: "Brujah" as const, sect: "camarilla" as const } : {}),
            ...(crypt === "Herbert Westin (G4)" ? { clan: "Brujah" as const, sect: "camarilla" as const } : {}),
            ...(crypt === "Menele (G3)" ? { clan: "Brujah" as const, sect: "camarilla" as const, capacity: 10 } : {}),
            ...(crypt === "Akram (G2)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "primogen" as const, capacity: 8 }
              : {}),
            // Bundle E: printed clan, title, and capacity. Ludmijla has her
            // printed name, which Rurik reads.
            ...((["w64", "w65", "w66", "w67", "w68", "w69", "w70", "w71", "w72", "w73", "w74", "w75", "w76", "w77", "w78", "w79", "w80", "w81"] as string[]).includes(suffix)
              ? { clan: "Tzimisce" as const }
              : {}),
            ...(crypt === "Ludmijla Rakoczy (G5)"
              ? { name: crypt, title: "bishop" as const, capacity: 7 }
              : {}),
            ...(crypt === "Meshenka (G2)" ? { title: "priscus" as const, capacity: 8 } : {}),
            ...(crypt === "Lady Zara Slatikov (G4)" ? { title: "bishop" as const, capacity: 8 } : {}),
            ...(crypt === "Stravinsky (G2)"
              ? { title: "archbishop" as const, titleCity: "Mexico City", capacity: 9 }
              : {}),
            ...(crypt === "Radu Bistri (G4)" ? { title: "cardinal" as const, capacity: 8 } : {}),
            ...(crypt === "Lambach (G2)" ? { title: "cardinal" as const, capacity: 10 } : {}),
            ...(crypt === "Lady Vadislava (G5)" ? { title: "priscus" as const, capacity: 9 } : {}),
            ...(crypt === "Violet Tremain (G2)" ? { title: "bishop" as const, capacity: 6 } : {}),
            ...(crypt === "Sascha Vykos, The Angel of Caine (G2)" ? { title: "priscus" as const, capacity: 8 } : {}),
            ...(crypt === "Count Vladimir Rustovitch (G4)" ? { capacity: 9 } : {}),
            ...(crypt === "Tryphosa (G4)"
              ? { clan: "Malkavian" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Rome" }
              : {}),
            // Bundle I.
            ...(crypt === "Dylan (G2)" ? { clan: "Ventrue antitribu" as const, capacity: 6 } : {}),
            ...(crypt === "Lazverinus, Thrall of Lambach (G2)"
              ? { clan: "Ventrue antitribu" as const, title: "archbishop" as const, titleCity: "Houston", capacity: 10 }
              : {}),
            ...(crypt === "Calebos (G2)"
              ? { clan: "Nosferatu antitribu" as const, title: "bishop" as const, capacity: 8 }
              : {}),
            ...(crypt === "Jost Werner (G2)" ? { capacity: 6, clan: "Toreador antitribu" as const } : {}),
            ...(crypt === "Ingram Frizer (G3)" || crypt === "Christanius Lionel, The Mad Chronicler (G2)"
              ? { clan: "Nosferatu antitribu" as const, capacity: 6 }
              : {}),
            ...(crypt === "Skryta Zyleta (G3)" ? { clan: "Gangrel antitribu" as const, capacity: 5 } : {}),
            ...(crypt === "Miller Delmardigan, Teacher of Bahari (G2)" || crypt === "Jessica (G2 ADV)"
              ? { clan: "Toreador antitribu" as const, title: "bishop" as const, capacity: 8 }
              : {}),
            ...(crypt === "Mitru the Hunter (G4)" ? { clan: "Gangrel antitribu" as const, capacity: 8 } : {}),
            ...(crypt === "Beast, The Leatherface of Detroit (G2)"
              ? { clan: "Nosferatu antitribu" as const, capacity: 7 }
              : {}),
            ...(crypt === "Enkidu, The Noah (G4)" ? { clan: "Gangrel antitribu" as const, capacity: 11 } : {}),
            ...(crypt === "Harry Reese (G3)" ? { clan: "Gangrel antitribu" as const, capacity: 6 } : {}),
            ...(crypt === "Hartmut Stover (G3)"
              ? { clan: "Gangrel antitribu" as const, title: "archbishop" as const, titleCity: "Berlin", capacity: 10 }
              : {}),
            ...(crypt === "Phillipe Rigaud (G4)" ? { clan: "Gangrel antitribu" as const, capacity: 7 } : {}),
            ...(crypt === "Cailean (G2)"
              ? { clan: "Nosferatu antitribu" as const, title: "archbishop" as const, titleCity: "Detroit", capacity: 10 }
              : {}),
            ...(crypt === "Michael diCarlo (G4)" ? { clan: "Banu Haqim" as const, capacity: 5 } : {}),
            ...(crypt === "Donatien (G2)"
              ? { clan: "Toreador antitribu" as const, title: "cardinal" as const, capacity: 9 }
              : {}),
            ...(crypt === "Greta Kircher (G2)" ? { clan: "Toreador antitribu" as const, capacity: 7 } : {}),
            ...(crypt === "Matteus, Flesh Sculptor (G2)"
              ? { clan: "Toreador antitribu" as const, title: "priscus" as const, capacity: 10 }
              : {}),
            ...(crypt === "Teresita, The Godmother (G3)" ? { clan: "Nosferatu antitribu" as const, capacity: 7 } : {}),
            ...(crypt === "Quentin (G2)"
              ? { clan: "Ventrue antitribu" as const, title: "bishop" as const, capacity: 9 }
              : {}),
            ...(crypt === "Vincent Day, Paladin and Paragon (G2)" ? { clan: "Ventrue antitribu" as const } : {}),
            ...(crypt === "Dominique (G2)" ? { clan: "Ventrue antitribu" as const, capacity: 7 } : {}),
            ...(crypt === "March Halcyon (G2)" ? { clan: "Pander" as const, capacity: 1, blood: 1 } : {}),
            ...(crypt === "Kendrick (G2)"
              ? { clan: "Nosferatu antitribu" as const, title: "priscus" as const, capacity: 7 }
              : {}),
            ...(crypt === "Kyle Strathcona, Cardinal of Canada (G2)"
              ? { clan: "Ventrue antitribu" as const, title: "cardinal" as const, capacity: 9 }
              : {}),
            ...(crypt === "Venere Carboni (G3)"
              ? { clan: "Toreador antitribu" as const, title: "priscus" as const, capacity: 8 }
              : {}),
            ...(crypt === "Yong-Sun, Harmonist (G2 ADV)"
              ? { clan: "Nosferatu antitribu" as const, title: "cardinal" as const, capacity: 10 }
              : {}),
            // Bundle G.
            ...(crypt === "Carolina Vález (G5)"
              ? { clan: "Lasombra" as const, title: "archbishop" as const, capacity: 9 }
              : {}),
            ...(crypt === "Charles Delmare (G5)"
              ? { clan: "Lasombra" as const, title: "cardinal" as const, capacity: 8 }
              : {}),
            ...(crypt === "Ermenegildo, The Rake (G4)" ? { clan: "Lasombra" as const } : {}),
            ...(crypt === "Lisette Vizquel (G2)"
              ? { clan: "Lasombra" as const, title: "bishop" as const, capacity: 6 }
              : {}),
            ...(crypt === "Omme Enberbenight (G4)"
              ? { clan: "Kiasyd" as const, title: "priscus" as const, capacity: 7 }
              : {}),
            ...(crypt === "Roderick Phillips March (G4)" ? { clan: "Kiasyd" as const, capacity: 7 } : {}),
            ...(crypt === "Mitchell, The Headhunter (G2)" ? { clan: "Pander" as const, blood: 2, capacity: 2 } : {}),
            ...(crypt === "Isanwayen (G4)" ? { clan: "Kiasyd" as const, capacity: 6 } : {}),
            ...(crypt === "Pherydima (G4)"
              ? { clan: "Kiasyd" as const, title: "bishop" as const, capacity: 8 }
              : {}),
            ...(crypt === "Francisco Domingo de Polonia (G2)"
              ? { clan: "Lasombra" as const, title: "archbishop" as const, titleCity: "New York", capacity: 9 }
              : {}),
            ...(crypt === "Virginie, Prodigy (G4)"
              ? { clan: "Lasombra" as const, title: "bishop" as const, capacity: 6 }
              : {}),
            ...(crypt === "Angelica, The Canonicus (G2)"
              ? { clan: "Lasombra" as const, title: "cardinal" as const, capacity: 10 }
              : {}),
            ...(crypt === "Lucita (G2)"
              ? { clan: "Lasombra" as const, sect: "independent" as const, capacity: 8 }
              : {}),
            ...(crypt === "Antón de Concepción (G4)"
              ? { clan: "Lasombra" as const, title: "archbishop" as const, titleCity: "Chicago", capacity: 9 }
              : {}),
            ...(crypt === "Aurora Van Brande, Paladin (G2)" ? { clan: "Lasombra" as const, capacity: 6 } : {}),
            ...(crypt === "Luca Italicus (G4)"
              ? { clan: "Lasombra" as const, title: "archbishop" as const, titleCity: "Philadelphia", capacity: 10 }
              : {}),
            ...(crypt === "Lord Leopold Valdemar (G5)"
              ? { clan: "Lasombra" as const, title: "priscus" as const, capacity: 8 }
              : {}),
            ...(crypt === "Gratiano (G2)"
              ? { clan: "Lasombra" as const, title: "priscus" as const, capacity: 8 }
              : {}),
            ...(crypt === "Alvaro, The Scion of Angelica (G2)"
              ? { clan: "Lasombra" as const, title: "archbishop" as const, titleCity: "Pittsburgh", capacity: 9 }
              : {}),
            ...(crypt === "Antonio Delgado (G2)"
              ? { clan: "Lasombra" as const, title: "archbishop" as const, titleCity: "Atlanta", capacity: 9 }
              : {}),
            // Bundle H.
            ...(crypt === "Suzanne Kadim (G3)"
              ? { clan: "Toreador" as const, sect: "camarilla" as const, capacity: 7 }
              : {}),
            ...(crypt === "Antonino (G3)"
              ? { clan: "Gangrel" as const, sect: "independent" as const, capacity: 6 }
              : {}),
            ...(crypt === "Chandler Hungerford (G2)"
              ? { clan: "Gangrel" as const, sect: "camarilla" as const, capacity: 3 }
              : {}),
            ...(crypt === "David Morgan, The Scourge (G3)"
              ? { clan: "Malkavian" as const, sect: "camarilla" as const, capacity: 3 }
              : {}),
            ...(crypt === "Katarina (G2)"
              ? { clan: "Gangrel" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Glasgow", capacity: 9 }
              : {}),
            ...(crypt === "Ingrid Rossler (G2)"
              ? { clan: "Gangrel" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Geneva", capacity: 9 }
              : {}),
            ...(crypt === "Faruq (G2)"
              ? { clan: "Gangrel" as const, sect: "camarilla" as const, capacity: 8 }
              : {}),
            ...(crypt === "Hrothulf (G3)"
              ? { clan: "Ventrue" as const, sect: "camarilla" as const, capacity: 8 }
              : {}),
            ...(crypt === "Iliana (G2)"
              ? { clan: "Gangrel" as const, sect: "camarilla" as const, capacity: 7 }
              : {}),
            ...(crypt === "Ruth McGinley (G3)"
              ? { clan: "Malkavian" as const, sect: "camarilla" as const, title: "primogen" as const, capacity: 6 }
              : {}),
            ...(crypt === "Stanislava (G2)"
              ? { clan: "Gangrel" as const, sect: "camarilla" as const, title: "innerCircle" as const, capacity: 11 }
              : {}),
            ...(crypt === "Eddie Gaines (G3)"
              ? { clan: "Caitiff" as const, sect: "camarilla" as const, blood: 1, capacity: 1 }
              : {}),
            ...(crypt === "Ramona (G2)"
              ? { clan: "Gangrel" as const, sect: "camarilla" as const, capacity: 4 }
              : {}),
            ...(crypt === "Beckett (G3)"
              ? { clan: "Gangrel" as const, sect: "independent" as const, capacity: 7 }
              : {}),
            ...(crypt === "Gerard Rafin (G3)"
              ? { clan: "Nosferatu" as const, sect: "camarilla" as const, capacity: 6 }
              : {}),
            ...(crypt === "Kurt Densch (G3)"
              ? { clan: "Nosferatu" as const, sect: "camarilla" as const, capacity: 8 }
              : {}),
            ...(crypt === "Ira Rivers (G3)"
              ? { clan: "Toreador" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Dallas", capacity: 7 }
              : {}),
            ...(crypt === "Sundown (G3)"
              ? { clan: "Nosferatu" as const, sect: "camarilla" as const, capacity: 6 }
              : {}),
            ...(crypt === "Ilyana Ravidovich (G3)"
              ? { clan: "Ventrue" as const, sect: "camarilla" as const, capacity: 5 }
              : {}),
            ...(crypt === "Michael Luther (G3)"
              ? { clan: "Toreador" as const, sect: "camarilla" as const, capacity: 4 }
              : {}),
            ...(crypt === "Xaviar (G3)"
              ? { clan: "Gangrel" as const, sect: "independent" as const, title: "votes2" as const, capacity: 10 }
              : {}),
            ...(crypt === "Gengis (G3)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, capacity: 3 }
              : {}),
            ...(crypt === "Lord Ashton (G3)" ? { clan: "Gangrel" as const, sect: "independent" as const } : {}),
            // His printed name, which the merge reads.
            ...(crypt === JEREMY_ADV
              ? { name: crypt, clan: "Brujah" as const, sect: "independent" as const, capacity: 8 }
              : {}),
            // Bundle J.
            ...(crypt === "Madame Guil (G3)"
              ? { clan: "Toreador" as const, sect: "camarilla" as const, title: "justicar" as const, capacity: 10 }
              : {}),
            ...(crypt === "Alexis Sorokin (G4)"
              ? { clan: "Ravnos" as const, sect: "independent" as const, capacity: 8 }
              : {}),
            ...(crypt === "Echo (G4)"
              ? { clan: "Nosferatu" as const, sect: "camarilla" as const, capacity: 7 }
              : {}),
            ...(crypt === "Lucinde, Alastor (G3)"
              ? { clan: "Ventrue" as const, sect: "camarilla" as const, title: "justicar" as const, capacity: 10 }
              : {}),
            ...(crypt === "Antara (G4)"
              ? { clan: "Banu Haqim" as const, sect: "independent" as const, capacity: 8 }
              : {}),
            ...(crypt === "Count Germaine (G4)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, capacity: 8 }
              : {}),
            ...(crypt === GERMAINE_ADV
              ? { name: crypt, clan: "Brujah" as const, sect: "independent" as const, capacity: 8 }
              : {}),
            ...(crypt === "Marcus Vitel (G3)"
              ? { clan: "Ventrue" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Washington, D.C.", capacity: 10 }
              : {}),
            ...(crypt === MARCUS_ADV ? { name: crypt, clan: "Lasombra" as const, capacity: 10 } : {}),
            ...(crypt === "Skidmark (G4)" ? { clan: "Nosferatu antitribu" as const } : {}),
            ...(crypt === "Lucas Halton (G3)"
              ? { clan: "Tremere" as const, sect: "camarilla" as const, title: "prince" as const, titleCity: "Houston", capacity: 10 }
              : {}),
            ...(crypt === "Anastasz di Zagreb (G3)"
              ? { clan: "Tremere" as const, sect: "camarilla" as const, title: "justicar" as const, capacity: 8 }
              : {}),
            ...(crypt === "Juggler (G3)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, capacity: 7 }
              : {}),
            ...(crypt === "Jaroslav Pascek (G3)"
              ? { clan: "Brujah" as const, sect: "camarilla" as const, title: "justicar" as const, capacity: 10 }
              : {}),
            ...(crypt === "Jayne Jonestown (G4)"
              ? { clan: "Brujah antitribu" as const, sect: "sabbat" as const, capacity: 2, blood: 2 }
              : {}),
            ...(crypt === "Benedict Giovanni, Agent (G4)"
              ? { clan: "Giovanni" as const, sect: "independent" as const, capacity: 6 }
              : {}),
            ...(LAIBON[crypt] ? { sect: "laibon" as const, ...LAIBON[crypt] } : {}),
            ...(crypt === "Rabbat, The Sewer Goddess (G4)"
              ? { clan: "Nosferatu" as const, sect: "independent" as const, capacity: 7 }
              : {}),
          });
          const entry = testRegistry[crypt]!.cryptEntry!();
          m.attached.push({
            card: { id: m.id, name: crypt },
            controller: id,
            owner: id,
            locked: false,
            usedThisPhase: false,
            statics: entry.statics,
            tags: entry.tags,
            ...(entry.aura ? { aura: entry.aura } : {}),
          });
          return m;
        }),
      ],
      // One vampire mid-influence and one still in the crypt, so random
      // play exercises transfers, crypt draws, and influencing out.
      uncontrolled: [
        { card: makeMinion(`${id}u`, id, { blood: 0, capacity: 2 }), counters: 1 },
      ],
      crypt: [makeMinion(`${id}k`, id, { blood: 0, capacity: 3 })],
      hand: cards.slice(0, 7),
      library: cards.slice(7),
      ousted: false,
      victoryPoints: 0,
      delayedDraws: 0,
      outOfTurnMasterUsed: false,
      permanents: [],
    };
  });
  // The base card of each advanced vampire waits with whoever holds him, so
  // that they can merge. The Anarchs decks in `fuzz-decks.ts` have it the
  // other way around.
  const waiting: Array<[adv: string, id: string, base: Partial<MinionState>]> = [
    [JEREMY_ADV, "u2", { name: "Jeremy MacNeil (G3)", capacity: 7, clan: "Brujah", disciplines: { ...JEREMY_LEVELS } }],
    [GERMAINE_ADV, "u3", { name: "Count Germaine (G4)", capacity: 8, clan: "Brujah", disciplines: { ...GERMAINE_LEVELS } }],
    [MARCUS_ADV, "u4", {
      name: "Marcus Vitel (G3)", capacity: 10, clan: "Ventrue", title: "prince", titleCity: "Washington, D.C.",
      disciplines: { ...MARCUS_LEVELS },
    }],
  ];
  for (const [adv, suffix, base] of waiting) {
    const held = seats.filter((s) => s.minions.some((m) => m.name === adv));
    if (held.length !== 1) throw new Error(`${held.length} seats hold ${adv}`);
    held[0]!.uncontrolled.push({
      card: makeMinion(`${held[0]!.id}${suffix}`, held[0]!.id, { blood: 0, sect: "camarilla", ...base }),
      counters: 2,
    });
  }
  return {
    seats,
    edge: null,
    frames: [
      {
        kind: "turn",
        seat: "A",
        phase: "unlock",
        turnNumber: 1,
        unlockDone: false,
        edgeDone: false,
        unlockAbilitiesDone: false,
        unlockOthersDone: [],
        transfersLeft: 0,
        masterActionsLeft: 0,
        trifleGained: false,
      },
    ],
    eventLog: [],
    commandLog: [],
    decisionSeq: 0,
    rngState: seed,
    // Games here usually end by turn 8. Autarkis Persecution ("1 pool for
    // each minion they control") can give each of these 70-minion seats 70
    // pool, and that game is long, not stuck: over 4,000 decisions a turn.
    // 15 turns keep it under DECISION_CAP, which still catches a real loop.
    maxTurns: FUZZ_MAX_TURNS,
  };
}

/** "If the prince is Tremere, his or her capacity increases by 1": the part of
 *  a capacity that depends on the bearer's clan and title, and so can't be
 *  added up from the cards' entry events. The harness reads it by itself, so
 *  that `capacityOf` is still checked against something else. */
function conditionalCapacity(m: MinionState): number {
  return m.attached.reduce((n, p) => {
    const rider = p.statics.capacityBonusIfClan;
    const holds =
      rider !== undefined &&
      m.clan === rider.clan &&
      (rider.whileTitle === undefined || effectiveTitle(m) === rider.whileTitle);
    return holds ? n + rider.amount : n;
  }, 0);
}

/** Notes the conditional part of the gainer's capacity at each `BloodGained`,
 *  by the event's place in the log. The engine logs an event and then applies
 *  it, so this is the ceiling that the gain meets. The property isn't
 *  enumerable, so a copy of the state doesn't carry it. */
function watchConditionalCapacity(state: GameState): Map<number, number> {
  const at = new Map<number, number>();
  const log = state.eventLog;
  Object.defineProperty(log, "push", {
    enumerable: false,
    configurable: true,
    value: (...events: GameState["eventLog"]): number => {
      for (const ev of events) {
        if (ev.type === "BloodGained") {
          const m = findMinion(state, ev.minion);
          const extra = m ? conditionalCapacity(m) : 0;
          if (extra !== 0) at.set(log.length, extra);
        }
        Array.prototype.push.call(log, ev);
      }
      return log.length;
    },
  });
  return at;
}

/** Plays random legal moves to the end of the game and checks every
 *  invariant. `watch` sees each decision and the option taken. */
export function playFuzzGame(
  seed: number,
  state: GameState,
  watch: (dp: DecisionPoint, chosen: LegalOption) => void = () => {},
): void {
  const initialPools = new Map(state.seats.map((s) => [s.id, s.pool]));
  const initialBlood = new Map(
    state.seats.flatMap((s) => s.minions.map((m) => [m.id, m.blood] as const)),
  );
  const capacities = new Map(
    state.seats.flatMap((s) => [
      ...s.minions.map((m) => [m.id, m.capacity] as const),
      ...s.uncontrolled.map((u) => [u.card.id, u.card.capacity] as const),
      ...s.crypt.map((m) => [m.id, m.capacity] as const),
    ]),
  );
  const cryptIds: ReadonlySet<string> = new Set(cryptCardsOf(state));
  /** The crypt cards removed from the game, and each merged vampire's other
   *  card, read from the event log up to `eventsRead`. */
  const removed = new Set<string>();
  const mergedWith = new Map<string, string>();
  /** Who controlled each crypt card in play at the decision before. */
  const controlledBy = new Map<string, string>();
  let eventsRead = 0;
  const conditionalAt = watchConditionalCapacity(state);
  const engine = new VtesEngine(state, testRegistry);
  const agent = new RandomAgent(seed * 7919 + 17);

  let steps = 0;
  for (; steps < DECISION_CAP; steps++) {
    const dp = engine.decision();
    if (!dp) break;

    if (dp.options.length === 0) {
      throw new Error(`[seed ${seed}] step ${steps}: no legal options offered (seat ${dp.seat}, window ${dp.window}, frames ${state.frames.map((f) => f.kind).join(">")})`);
    }
    const ids = new Set(dp.options.map((o) => o.id));
    if (ids.size !== dp.options.length) {
      // Print the ids that actually REPEAT. This used to print the deduped
      // set — every id exactly once — which is the one view of the list in
      // which a duplicate is invisible.
      const seen = new Set<string>();
      const dupes = new Set<string>();
      for (const o of dp.options) {
        if (seen.has(o.id)) dupes.add(o.id);
        seen.add(o.id);
      }
      throw new Error(
        `[seed ${seed}] step ${steps}: duplicate option ids in ${dp.window} ` +
          `(seat ${dp.seat}): ${[...dupes].join(", ")}`,
      );
    }
    // THE DECK-GATED INDEX IS COMPLETE (docs/meialua-ideas-design.md §2.2).
    // Those windows open for a seat only when its hand, library or store
    // holds a card the index names, so a card played there that the index
    // does not name is one whose window can fail to open for it.
    if (isDeckGatedWindow(dp.window)) {
      const indexed = deckGatedIndex(testRegistry)[dp.window];
      for (const o of dp.options) {
        if (o.kind === "playCard" && !indexed.has(o.name)) {
          throw new Error(
            `[seed ${seed}] step ${steps}: ${o.name} is played in ${dp.window} ` +
              `but is not in the deck-gated index (declare deckGatedWindows)`,
          );
        }
      }
    }
    // EVERY HAND CARD IS PLAYABLE OR SAYS WHY (docs/meialua-ideas-design.md
    // §4.6 point 6): each of the deciding seat's hand cards is named by an
    // option or has a reason in `unplayable` — never both, never neither —
    // and `unplayable` holds nothing but that hand.
    {
      const hand = state.seats.find((s) => s.id === dp.seat)!.hand.map((c) => c.id);
      const named = new Set(
        dp.options.flatMap((o) =>
          o.kind === "playCard" || o.kind === "discard" || o.kind === "burnOptionDiscard"
            ? [o.card]
            : [],
        ),
      );
      const reasons = dp.unplayable ?? {};
      for (const id of hand) {
        if (named.has(id) === (id in reasons)) {
          throw new Error(
            `[seed ${seed}] step ${steps}: hand card ${id} in ${dp.window} is ` +
              (named.has(id) ? "both offered and refused" : "neither offered nor refused"),
          );
        }
      }
      for (const id of Object.keys(reasons)) {
        if (!hand.includes(id)) {
          throw new Error(`[seed ${seed}] step ${steps}: unplayable names ${id}, not in ${dp.seat}'s hand`);
        }
      }
      // …and a version with a reason is never also on offer, and its card
      // has another version that is (§4.6.2).
      for (const [id, why] of Object.entries(dp.modeRefusals ?? {})) {
        const offered = dp.options.flatMap((o) =>
          o.kind === "playCard" && o.card === id && o.mode !== null ? [versionKey(o.mode, o.params["variant"])] : [],
        );
        const both = Object.keys(why).filter((k) => offered.includes(k));
        if (!hand.includes(id) || offered.length === 0 || both.length > 0) {
          throw new Error(
            `[seed ${seed}] step ${steps}: modeRefusals of ${id} in ${dp.window}: ` +
              `offered ${offered.join(", ") || "nothing"}, refused ${Object.keys(why).join(", ")}`,
          );
        }
      }
    }
    // NOTE: "the acting minion stays locked" is NOT an invariant — cards
    // like superior Majesty unlock a combatant mid-action. The real rule
    // (locked AT announcement) is checked over the event log after the
    // game (see below).
    for (const seat of state.seats) {
      for (const m of seat.minions) {
        // Ally life may exceed its printed starting life (p. 11) — only
        // vampires are capped at capacity, and capacity is DERIVED (the
        // Discipline master cards add +1), so the printed field is the
        // wrong ceiling.
        const cap = capacityOf(m);
        if (m.blood < 0 || (m.kind === "vampire" && m.blood > cap)) {
          throw new Error(
            `[seed ${seed}] step ${steps}: ${m.id} blood ${m.blood} outside [0, ${cap}]`,
          );
        }
      }
    }

    // NO CRYPT CARD IS IN TWO PLACES, and none is lost: a merge puts two
    // cards in one minion, and a burn makes them two again
    // (docs/anarchs-design.md §8.8).
    {
      const found = new Set<string>();
      for (const id of cryptCardsOf(state)) {
        if (!cryptIds.has(id)) continue;
        if (found.has(id)) throw new Error(`[seed ${seed}] step ${steps}: crypt card ${id} is in two places`);
        found.add(id);
      }
      for (; eventsRead < state.eventLog.length; eventsRead++) {
        const ev = state.eventLog[eventsRead]!;
        if (ev.type === "VampireMerged") {
          mergedWith.set(ev.minion, ev.cardId);
          // The merge can cost its controller the last pool, and the ousting
          // comes before the next decision (seed 5).
          controlledBy.set(ev.cardId, ev.seat);
        }
        if (ev.type === "MinionBurned") mergedWith.delete(ev.minion);
        if (ev.type === "CardRemovedFromGame") removed.add(ev.cardId);
        if (ev.type === "MinionRemovedFromGame" || ev.type === "UncontrolledRemovedFromGame") {
          removed.add(ev.minion);
          const other = mergedWith.get(ev.minion);
          if (other !== undefined) removed.add(other);
        }
        // "All the cards you control are removed from the game" (p. 43).
        if (ev.type === "ControlChanged" && ev.target === "minion") {
          controlledBy.set(ev.id, ev.to);
          const other = mergedWith.get(ev.id);
          if (other !== undefined) controlledBy.set(other, ev.to);
        }
        if (ev.type === "Ousted") {
          for (const [id, seat] of controlledBy) if (seat === ev.seat) removed.add(id);
        }
      }
      controlledBy.clear();
      for (const s of state.seats) {
        for (const m of s.minions) for (const id of cardIdsOf(m)) controlledBy.set(id, s.id);
      }
      const lost = [...cryptIds].filter((id) => !found.has(id) && !removed.has(id));
      if (lost.length > 0) {
        throw new Error(`[seed ${seed}] step ${steps}: crypt cards not in any zone: ${lost.join(", ")}`);
      }
    }

    const choice = dp.options[agent.pick(dp.options.length)]!;
    watch(dp, choice);
    try {
      engine.choose(choice.id);
    } catch (e) {
      // The STACK, not just the message: a bare "no permanent in play:
      // B-card-72" says nothing about which of ~460 cards asked for it.
      throw new Error(`[seed ${seed}] on option ${choice.id}: ${String(e)}\n${(e as Error).stack}`);
    }
  }
  if (steps >= DECISION_CAP) {
    throw new Error(`[seed ${seed}] game did not terminate within ${DECISION_CAP} decisions`);
  }

  // The game announced its own end.
  expect(
    state.eventLog.at(-1)?.type,
    `[seed ${seed}] last event should be GameEnded`,
  ).toBe("GameEnded");

  // Lock-state legality: every action announcement is immediately
  // preceded by the lock of its acting minion (p. 19, p. 25). The one
  // exception is a card "only usable by a locked vampire": there's nothing
  // to lock, and the last lock event of that vampire must be a lock.
  const lockedNow = new Set<string>();
  state.eventLog.forEach((ev, i) => {
    if (ev.type === "MinionLocked") lockedNow.add(ev.minion);
    if (ev.type === "MinionUnlocked") lockedNow.delete(ev.minion);
    if (ev.type === "ActionAnnounced") {
      const prev = state.eventLog[i - 1];
      if (ev.cardName !== undefined && BY_LOCKED_VAMPIRE.has(ev.cardName)) {
        if (!lockedNow.has(ev.acting) || (prev?.type === "MinionLocked" && prev.minion === ev.acting)) {
          throw new Error(`[seed ${seed}] ${ev.cardName} announced by ${ev.acting}, who wasn't locked already`);
        }
        return;
      }
      if (!prev || prev.type !== "MinionLocked" || prev.minion !== ev.acting) {
        throw new Error(
          `[seed ${seed}] ActionAnnounced for ${ev.acting} not preceded by its lock`,
        );
      }
    }
  });

  // Counter conservation: fold the event log over the initial values and
  // compare with the final state.
  for (const seat of state.seats) {
    let pool = initialPools.get(seat.id)!;
    for (const ev of state.eventLog) {
      if (ev.type === "PoolBurned" && ev.seat === seat.id) pool -= ev.amount;
      if (ev.type === "PoolGained" && ev.seat === seat.id) pool += ev.amount;
      if (ev.type === "PoolMovedToUncontrolled" && ev.seat === seat.id) pool -= 1;
      if (ev.type === "CounterMovedToPool" && ev.seat === seat.id) pool += 1;
    }
    expect(pool, `[seed ${seed}] pool conservation for seat ${seat.id}`).toBe(seat.pool);
  }
  for (const seat of state.seats) {
    for (const m of seat.minions) {
      // Minions that entered play mid-game get their baseline from the
      // VampireEnteredPlay/AllyEnteredPlay event; starting minions from
      // the setup snapshot. Ally life gains are uncapped (p. 11).
      let blood = initialBlood.get(m.id) ?? 0;
      let isAlly = false;
      // Capacity is DERIVED and it MOVES: a Discipline master card raises
      // its bearer's capacity while it is in play and lowers it again when
      // it leaves. The gain clamp has to use the capacity as of that
      // event, so the ceiling is folded alongside the blood rather than
      // taken once — a single ceiling for the whole game silently
      // mis-clamps every gain before or after the card was there.
      let cap = capacities.get(m.id) ?? Number.POSITIVE_INFINITY;
      let knownCap = capacities.has(m.id);
      let merged: number | null = null;
      const bonusOnMe = new Map<string, number>();
      // Every card's, because one can move here from another minion
      // (Absorb the Mind, diablerie).
      const bonusOf = new Map<string, number>();
      for (const [at, ev] of state.eventLog.entries()) {
        if (ev.type === "PermanentEnteredPlay") {
          const bonus = ev.statics.capacityBonus ?? 0;
          bonusOf.set(ev.cardId, bonus);
          if (bonus !== 0 && ev.attachedTo === m.id) {
            bonusOnMe.set(ev.cardId, bonus);
            cap += bonus;
          }
        }
        if (ev.type === "PermanentMoved") {
          const bonus = bonusOnMe.get(ev.cardId);
          if (bonus !== undefined && ev.to !== m.id) {
            bonusOnMe.delete(ev.cardId);
            cap -= bonus;
          }
          const arriving = bonusOf.get(ev.cardId) ?? 0;
          if (arriving !== 0 && bonus === undefined && ev.to === m.id) {
            bonusOnMe.set(ev.cardId, arriving);
            cap += arriving;
          }
        }
        if (ev.type === "PermanentBurned") {
          const bonus = bonusOnMe.get(ev.cardId);
          if (bonus !== undefined) {
            bonusOnMe.delete(ev.cardId);
            cap -= bonus;
          }
        }
        // Violet Tremain's permanent loss, which no card in play carries
        // [LSJ 20051103].
        if (ev.type === "CapacityReduced" && ev.minion === m.id) {
          cap -= ev.amount;
        }
        // A merged vampire has the advanced card's capacity (p. 37), and
        // the bonuses on it stay. Once burned, it's two cards again, and
        // this one is as printed.
        if (ev.type === "VampireMerged" && ev.minion === m.id) {
          cap += ev.capacity - capacities.get(m.id)!;
          merged = ev.capacity;
        }
        if (ev.type === "MinionBurned" && ev.minion === m.id && merged !== null) {
          cap -= merged - capacities.get(m.id)!;
          merged = null;
        }
        if (ev.type === "VampireEnteredPlay" && ev.minion === m.id) {
          blood = ev.blood;
        }
        // A TOKEN vampire (Waters of Duat, the Path cards) has its own
        // entry event and never appears in the setup snapshot, so the
        // fold had no ceiling for it at all — `cap` stayed Infinity and
        // every gain went in unclamped. It read as a conservation
        // failure against an engine that was clamping correctly. A token
        // starts at 0 blood and carries its printed capacity.
        if (ev.type === "VampireTokenEnteredPlay" && ev.minion === m.id) {
          blood = 0;
          cap = ev.capacity;
          knownCap = true;
        }
        if (ev.type === "AllyEnteredPlay" && ev.minion === m.id) {
          blood = ev.life;
          isAlly = true;
        }
        if (ev.type === "BloodBurned" && ev.minion === m.id) {
          blood = Math.max(0, blood - ev.amount);
        }
        if (ev.type === "BloodGained" && ev.minion === m.id) {
          const ceiling = cap + (conditionalAt.get(at) ?? 0);
          blood = isAlly ? blood + ev.amount : Math.min(ceiling, blood + ev.amount);
        }
      }
      // The fold and the live value must agree on the ceiling too.
      if (m.kind === "vampire" && knownCap) {
        expect(cap + conditionalCapacity(m), `[seed ${seed}] capacity fold for ${m.id}`).toBe(capacityOf(m));
      }
      expect(blood, `[seed ${seed}] blood conservation for ${m.id}`).toBe(m.blood);
    }
  }
}

/** Registers one seed's game as a test; called once by each seed's file. */
export function fuzzSeed(seed: number): void {
  describe("random-playout fuzzing (seeded)", () => {
    it(`seed ${seed}: random legal play reaches game end with invariants intact`, () => {
      playFuzzGame(seed, fourSeatGame(seed));
    });
  });
}

