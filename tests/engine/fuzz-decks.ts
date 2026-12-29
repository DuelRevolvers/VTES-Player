/**
 * Fuzz games in which the seats play real preconstructed decks.
 *
 * The seeds in `fuzz-game.ts` deal from every card in the pool, so they
 * almost never offer the cards of one bundle. Here each seat holds one of
 * the bundle's decks, with the same random player, the same invariants, and
 * the same limits. Each game prints how often each of the bundle's cards was
 * offered and played, and fails when it no longer offers the cards that the
 * seed was chosen for.
 *
 * 15 turns are too few to influence a crypt out one vampire at a time, so
 * every vampire starts ready at full blood. A vampire that two seats hold is
 * ready for one of them and mid-influence for the other, so that it can
 * still be contested.
 */

import { describe, expect, it } from "vitest";
import registryJson from "../../src/cards/registry.json";
import type { GameState } from "../../src/engine/index.ts";
import { handCount, handSizeOf, vampireNameOf } from "../../src/engine/index.ts";
import type { DeckVampire, SnapshotDeck } from "../../src/ui/decks.ts";
import { buildGame, STARTING_POOL } from "../../src/ui/decks.ts";
import { preconDeck } from "../../src/ui/deckimport.ts";
import { testRegistry } from "./fixtures.ts";
import { FUZZ_MAX_TURNS, playFuzzGame } from "./fuzz-game.ts";

const entries = (registryJson as unknown as { entries: Record<string, { card: { name: string } }> }).entries;

export interface FuzzTable {
  /** `[set, name]` for each seat. */
  decks: readonly (readonly [string, string])[];
  /** The cards to tally, by name. A vampire whose ability is only a number
   *  or a permission is in play and never offered. */
  cards: readonly string[];
}

/** Bundle E's four decks (docs/tzimisce-design.md), and what it built. */
export const TZIMISCE: FuzzTable = {
  decks: [
    ["Sabbat Preconstructed", "Den of Fiends"],
    ["Sabbat War", "Tzimisce"],
    ["Third Edition", "Tzimisce"],
    ["Third Edition", "Starter Kit Tzimisce"],
  ],
  cards: [
    "Anton (G2)", "Corine Marcón (G2)", "Ludmijla Rakoczy (G5)", "Meshenka (G2)", "Lady Zara Slatikov (G4)",
    "Rurik Rakoczy (G5)", "Stravinsky (G2)", "Jane Sims (G4)", "Dragos (G2)", "Radu Bistri (G4)", "Purchase Pact",
    "Horrid Form", "Starvation of Marena", "Plasmic Form", "Breath of the Dragon", "Meld with the Land", "Inner Essence",
    "Body Arsenal", "Chiropteran Marauder", "Lambach (G2)", "Lady Vadislava (G5)", "Laika (G4)",
    "Bonecraft", "Fleshcraft", "Dr. Morrow, The Skindoctor (G5)", "Violet Tremain (G2)",
    "Sascha Vykos, The Angel of Caine (G2)",
    "Pentex™ Loves You!", "Local 1111", "Root of Vitality", "Jack of Both Sides",
    "Read the Winds", "Cardinal Sin: Failure of Mission", "Neighborhood Watch Commander",
    "Count Vladimir Rustovitch (G4)", "Duality (G4)", "Pulse of the Canaille", "Scrying of Secrets",
    "Primal Instincts", "Kraken's Kiss", "Reform Body", "Blood of Acid",
  ],
};

/** Bundle G's three decks (docs/lasombra-design.md), a Tzimisce deck for the
 *  cards that need one, and what the bundle built. */
export const LASOMBRA: FuzzTable = {
  decks: [
    ["Sabbat Preconstructed", "Parliament of Shadows"],
    ["Sabbat War", "Lasombra"],
    ["Heirs to the Blood", "Kiasyd"],
    ["Sabbat War", "Tzimisce"],
  ],
  // Antonio Delgado's unlock is offered as `unlock:discard:<minion>`, which
  // doesn't name him, so he isn't listed.
  cards: [
    "Isanwayen (G4)", "Pherydima (G4)", "Francisco Domingo de Polonia (G2)", "Virginie, Prodigy (G4)",
    "Angelica, The Canonicus (G2)", "Shroud of Night", "Shroud of Absence", "Blanket of Night", "Tenebrous Form",
    "Stone Travel", "Vaulderie", "Aura Absorption", "Folderol", "Fae Contortion", "Eyes of the Night", "Darksight",
    "Arms of the Abyss", "Shadow Strike", "Entombment", "Shadow Body", "Oubliette",
    "Aurora Van Brande, Paladin (G2)", "Luca Italicus (G4)", "Lord Leopold Valdemar (G5)", "Tinglestripe",
    "Absorb the Mind", "Autonomic Mastery", "Darkness Within", "Zillah's Valley", "Shade", "Mylan Horseed",
    "Jake Washington", "Nocturn", "Alvaro, The Scion of Angelica (G2)", "Covincraft", "Political Struggle",
    "Blind Spot", "Song of Pan", "Shadow Twin", "Goblinism", "Zaire River Ferry", "Legacy of Caine",
    "Vicissitude Poisoning", "Political Seizure",
  ],
};

/** Bundle H's three decks (docs/anarchs-design.md), a Brujah deck for the
 *  cards that need another Methuselah's Brujah, and what the bundle built. */
export const ANARCHS: FuzzTable = {
  decks: [
    ["Anarchs", "Anarch Barons"],
    ["Anarchs", "Anarch Gang"],
    ["Anarchs", "Gangrel"],
    ["Camarilla Edition", "Brujah"],
  ],
  cards: [
    "Border Skirmish", "Ecstatic Agony", "Force of Will", "Free States Rant", "Frenzy", "Galaric's Legacy", "Go Anarch",
    "Improvised Tactics", "The Kiss of Ra", "The Mole", "Skullduggery", "Smash and Grab", "Uncontrollable Rage",
    "Beckett (G3)", "Faruq (G2)", "Gengis (G3)", "Gerard Rafin (G3)", "Hrothulf (G3)", "Iliana (G2)",
    "Ilyana Ravidovich (G3)", "Ingrid Rossler (G2)", "Ira Rivers (G3)", "Jeremy MacNeil (G3 ADV)", "Katarina (G2)",
    "Kurt Densch (G3)", "Lord Ashton (G3)", "Michael Luther (G3)", "Ramona (G2)", "Ruth McGinley (G3)",
    "Stanislava (G2)", "Sundown (G3)", "Xaviar (G3)",
  ],
};

/** Bundle I's four decks (docs/sabbat-clans-design.md), and what it built. */
export const SABBAT_CLANS: FuzzTable = {
  decks: [
    ["Sabbat War", "Ventrue antitribu"],
    ["Black Hand", "Nosferatu antitribu"],
    ["Black Hand", "Toreador antitribu"],
    ["Kindred Most Wanted", "Gangrel antitribu"],
  ],
  // The vampires with only a static aren't listed. Donatien, Cailean, and
  // Michael diCarlo are: their options name them.
  cards: [
    "Shakar", "Nosferatu Kingdom", "Shadow of the Beast", "Quicken Sight", "The Path of the Feral Heart",
    "Beast, The Leatherface of Detroit (G2)", "Enkidu, The Noah (G4)", "Cailean (G2)", "Michael diCarlo (G4)",
    "Donatien (G2)", "Greta Kircher (G2)", "Matteus, Flesh Sculptor (G2)", "Quentin (G2)", "Kindred Manipulation",
    "Demonstration", "City Gangrel Connections", "Confusion of the Eye", "Kyle Strathcona, Cardinal of Canada (G2)",
    "Venere Carboni (G3)", "Ventrue Investment", "Bay and Howl", "Patronage", "Zillah's Tears", "Kendrick (G2)",
    "Courier", "Steam Tunnels", "Marijava Thuggee", "Out of Control", "Antediluvian Awakening", "Thoughts Betrayed",
    "Dominique (G2)", "Poker", "Brick Laying", "Deploy the Hand", "Shadow Feint", "Quick Meld", "Black Spiral Buddy",
    "Talons of the Dead", "Hartmut Stover (G3)", "Inquisition",
  ],
};

/** Bundle J's two decks (docs/red-list-design.md), two decks that share no
 *  vampire with them, and what the bundle built. (A deck dealt twice leaves
 *  the second seat with no ready vampire.)
 *
 *  Madame Guil, Echo, Antara, Count Germaine ADV, Marcus Vitel's base card,
 *  Skidmark, Benedict, and Mata Hari aren't listed, because no option names
 *  them. No card in these decks requires a sect or clan that Mata Hari
 *  lacks, so only `fuzz-game.ts` can use her ability. */
export const RED_LIST: FuzzTable = {
  decks: [
    ["Kindred Most Wanted", "Alastors"],
    ["Kindred Most Wanted", "Anathema"],
    ["Kindred Most Wanted", "Gangrel antitribu"],
    ["Black Hand", "Nosferatu antitribu"],
  ],
  cards: [
    "Forced March", "Red List", "Trumped-Up Charges", "Big Game", "Rebirth", "Hidden Lurker", "Sleep Unseen",
    "Society of Leopold", "Sabbat Threat", "Heidelberg Castle, Germany", "Alexis Sorokin (G4)", "Count Germaine (G4)",
    "Lucinde, Alastor (G3)", "Marcus Vitel (G3 ADV)", "Lucas Halton (G3)", "Anastasz di Zagreb (G3)", "Juggler (G3)",
    "Jaroslav Pascek (G3)", "Jayne Jonestown (G4)", "Rabbat, The Sewer Goddess (G4)",
  ],
};

/** Bundle K's four decks (docs/laibon-design.md), whose crypts share no
 *  vampire, and what the bundle built. Tatu Sawosa, Amavi, Batsheva, Aren,
 *  Shasa Abu Badr, Jibade el-Bahrawi, and Kamiri wa Itherero aren't listed,
 *  because no option names them.
 *
 *  Legendary Vampire isn't listed either, because no seed from 1 to 400 plays
 *  it. It needs a vampire of capacity 7 or more that entered play in its
 *  holder's last influence phase. Almost every vampire here starts ready, so
 *  very few enter that way. `tests/cards/laibon-conditions-wave.test.ts`
 *  covers the card. */
export const LAIBON: FuzzTable = {
  decks: [
    ["Legacies of Blood", "Guruhi"],
    ["Legacies of Blood", "Ishtarri"],
    ["Legacies of Blood", "Osebo"],
    ["Legacies of Blood", "Akunanse"],
  ],
  cards: [
    "The Parthenon", "Enforcer", "Ancestor's Insight", "Cesewayo (G4)", "Nangila Were (G4)", "Khalu (G3)",
    "Marijava Ghoul", "The Guruhi Are the Land", "Psychic Projection", "New in Town", "Ganhuru (G4)",
    "Devil-Channel: Hands", "Devil-Channel: Throat", "Invoking the Beast", "Predator's Mastery", "Unseen Hibernation",
    "Secret Passage", "Palace Hunting Ground", "Jungle Hunting Ground", "Ugadja (G4)", "Uchenna (G4)",
    "Reliquary: Biague", "Reliquary: Akunanse Remains", "Elephant Guardian", "Kerrie", "Disguised Weapon",
    "Improvised Flamethrower", "Riposte", "The Death of My Conscience", "Rowan Ring",
    "Awe", "Overseer", "King's Favor", "Political Flux", "Rumors of Gehenna",
    "Akunanse Kholo", "Guruhi Kholo", "Ishtarri Kholo", "Osebo Kholo", "Charming Lobby",
  ],
};

/** The tally's name for the merge (p. 37), which is a transfer and names no
 *  card. It's counted for every table. */
export const MERGE = "Merge";

export type Tally = Map<string, { offered: number; played: number }>;

/** The table's starting position. */
export function seatsOf(table: FuzzTable, seed: number): SnapshotDeck[] {
  const inPlay = new Set<string>();
  const seats: SnapshotDeck[] = [];
  // The first seat dealt keeps the shared vampires, so that turns too.
  for (let k = 0; k < table.decks.length; k++) {
    const i = (k + seed) % table.decks.length;
    const [set, name] = table.decks[i]!;
    const deck = preconDeck(set, name, "ABCD"[i]!);
    if (!deck) throw new Error(`no precon ${set} ${name}`);
    const ready: DeckVampire[] = [];
    const spare: DeckVampire[] = [];
    for (const v of deck.crypt) {
      // By name, because the base and the advanced version of a vampire are
      // one vampire (p. 37). The seat with both can merge them.
      const name = vampireNameOf(entries[v.id]!.card.name);
      if (inPlay.has(name)) spare.push(v);
      else {
        inPlay.add(name);
        ready.push(v);
      }
    }
    seats[i] = {
      seat: deck.seat,
      pool: STARTING_POOL,
      ready,
      uncontrolled: spare.slice(0, 2).map((vampire) => ({ vampire, counters: 1 })),
      crypt: spare.slice(2),
      library: deck.library,
    };
  }
  return seats;
}

/** A KNOWN GAP, allowed for here and nowhere else: a hand isn't drawn up or
 *  discarded down when a vampire with "while ready, +1 hand size"
 *  (Christanius Lionel) goes to torpor or comes back. The hand can be that
 *  many cards off while he's in play. Delete this when the gap in
 *  docs/held-hand-size-design.md §9 is fixed. */
function whileReadyBonus(s: GameState["seats"][number]): number {
  return s.minions
    .flatMap((m) => m.attached)
    .flatMap((p) => p.statics.conditional ?? [])
    .reduce((n, c) => n + (c.whileReady ? Math.abs(c.handSize ?? 0) : 0), 0);
}

/** "The number of cards in your hand should always match your hand size"
 *  (p. 7): says which hand doesn't, or null. A hand is smaller with an empty
 *  library, and any hand can differ while a question is open, because a draw
 *  or a discard can be what it asks.
 *
 *  `fuzz-game.ts` can't ask this. Its vampires that raise a hand size are
 *  dealt into play beside hands of 7. docs/held-hand-size-design.md §8 */
function handMismatch(state: GameState): string | null {
  if (state.frames.some((f) => f.kind === "choice" || f.kind === "secret")) return null;
  for (const s of state.seats) {
    if (s.ousted) continue;
    const size = handSizeOf(state, s.id);
    // A card that's set aside is still in the hand (Charming Lobby).
    const n = handCount(state, s.id);
    const missed = whileReadyBonus(s);
    if (n > size + missed || (n < size - missed && s.library.length > 0)) {
      return `${s.id} holds ${n} cards with a hand size of ${size}`;
    }
  }
  return null;
}

/** Plays one game with the table's decks, and counts the decisions that
 *  offered each card and the ones that took it. */
export function playDecks(table: FuzzTable, seed: number): Tally {
  const unknown = table.cards.filter((c) => !testRegistry[c]);
  if (unknown.length > 0) throw new Error(`not cards: ${unknown.join(", ")}`);
  const state = buildGame({ decks: seatsOf(table, seed), seed, maxTurns: FUZZ_MAX_TURNS });
  // The deal is 7 cards. A vampire that starts ready and raises the hand size
  // (Christanius Lionel) never entered play, which is when its controller
  // would have drawn (p. 7), so the cards are dealt here.
  for (const s of state.seats) {
    s.hand.push(...s.library.splice(0, Math.max(0, handSizeOf(state, s.id) - s.hand.length)));
  }
  const tally: Tally = new Map([...table.cards, MERGE].map((c) => [c, { offered: 0, played: 0 }]));
  // `play:<Name>:…`, `ability:<Name>:…`, `act:<Name>:…`, `choice:<Name>:…`
  const cardOf = (id: string): string | undefined => {
    if (id.startsWith("inf:merge:")) return MERGE;
    const rest = id.slice(id.indexOf(":") + 1);
    return table.cards.find((c) => rest === c || rest.startsWith(`${c}:`));
  };
  playFuzzGame(seed, state, (dp, chosen) => {
    const wrong = handMismatch(state);
    if (wrong) throw new Error(`[seed ${seed}] ${wrong} (${dp.window})`);
    for (const c of new Set(dp.options.map((o) => cardOf(o.id)))) if (c) tally.get(c)!.offered += 1;
    const c = cardOf(chosen.id);
    if (c) tally.get(c)!.played += 1;
  });
  return tally;
}

/** Registers one seed's game as a test; called once by each seed's file.
 *  `reaches` names the cards that the seed was chosen to play. */
export function fuzzDecks(table: FuzzTable, seed: number, reaches: readonly string[]): void {
  describe("random-playout fuzzing (real decks)", () => {
    it(`seed ${seed}: ${table.decks.map(([set, name]) => `${set} ${name}`).join(", ")}`, () => {
      const tally = playDecks(table, seed);
      const seen = [...tally].filter(([, t]) => t.offered > 0);
      const never = [...tally].filter(([, t]) => t.offered === 0).map(([c]) => c);
      console.log(
        `[seed ${seed}] offered/played: ${seen.map(([c, t]) => `${c} ${t.offered}/${t.played}`).join(", ")}\n` +
          `[seed ${seed}] never offered: ${never.join(", ") || "none"}`,
      );
      // Only a guard for the tally. When a change to the pool or the engine
      // moves the game, choose another seed.
      for (const c of reaches) expect(tally.get(c)?.played, `${c} played in seed ${seed}`).toBeGreaterThan(0);
    });
  });
}
