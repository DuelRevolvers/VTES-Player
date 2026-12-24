/**
 * Random-playout fuzzing of an ANY CARD TABLE (docs/hand-play-design.md §9,
 * step 3). The same invariants as `fuzz-game.ts`, on a four-seat table
 * whose decks carry a card played by hand of every type step 2 plays: an
 * undirected action with a directed superior, a bleed, a directed action,
 * an action modifier, a reaction, an action modifier/reaction, a political
 * action with two modes, a master and a trifle.
 *
 * The walker answers a hand window the way a player would: sometimes a
 * tool or three, then Done. Checked throughout and after:
 *
 *  - options non-empty, with unique ids;
 *  - every hand card offered or refused with a reason, never both;
 *  - the deck-gated index of the PER-GAME registry covers every card
 *    played in a deck-gated window;
 *  - blood within [0, capacity] for every vampire;
 *  - each action announced right after its actor locks;
 *  - every `HandToolUsed` is followed by the one state event that does it;
 *  - pool and blood conservation, by folding the event log.
 *
 * `HAND_FUZZ_SEEDS=100 npx vitest run tests/engine/hand-play-fuzz.test.ts`
 * widens the run to seeds 1..100; the standing set is a regression guard.
 */

import { describe, expect, it } from "vitest";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { CardInstance, GameEvent, GameState, HandCardDef, HandVampireDef, LegalOption, MinionState } from "../../src/engine/index.ts";
import { capacityOf, deckGatedIndex, isDeckGatedWindow, rngInt, VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, testRegistry } from "./fixtures.ts";
import { cryptCardsOf } from "./fuzz-game.ts";

const WIDE = Number(process.env["HAND_FUZZ_SEEDS"] ?? "0");
// Ten standing seeds since 0.12.37: the gap 4 tools changed the walk in
// 0.12.36 (seeds 1–6 alone no longer played the polling card), and the
// combat defs changed the deal again, so seeds 1–8 no longer reached a
// limit (the coverage test below says so when that happens again).
const SEEDS = WIDE > 0 ? Array.from({ length: WIDE }, (_, i) => i + 1) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const DECISION_CAP = 100_000;

type HandMode = HandCardDef["modes"][number];

function def(
  name: string,
  types: string[],
  modes: Array<Partial<HandMode>>,
  extra: Partial<HandCardDef> = {},
): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: modes.map((m) => ({ level: "basic", disciplines: [], directed: false, bleed: false, ...m })),
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

/** One of every type step 2 plays, and the requirements the def carries. */
const HAND_DEFS: HandCardDef[] = [
  def("Fuzz Undirected", ["Action"], [
    { disciplines: ["dom"] },
    { level: "superior", disciplines: ["dom"], directed: true },
  ]),
  def("Fuzz Bleed", ["Action"], [{ directed: true, bleed: true }], { bloodCost: 1 }),
  def("Fuzz Directed", ["Action"], [{ disciplines: ["pre"], directed: true }], {
    requiresVampire: true,
    requiresCapacity: 6,
  }),
  def("Fuzz Modifier", ["Action Modifier"], [{ disciplines: ["obf"] }]),
  def("Fuzz Reaction", ["Reaction"], [{ disciplines: ["aus"] }]),
  def("Fuzz Clan Reaction", ["Reaction"], [{}], { bloodCost: 1, requiresClans: ["Nosferatu"] }),
  def("Fuzz Either", ["Action Modifier", "Reaction"], [{}], { requiresSects: ["Camarilla"] }),
  def("Fuzz Politics", ["Political Action"], [
    { disciplines: ["pre"] },
    { level: "superior", disciplines: ["pre"] },
  ]),
  def("Fuzz Master", ["Master"], [{}], { poolCost: 1, text: "Master.\nDo something." }),
  def("Fuzz Trifle", ["Master"], [{}], { text: "Master: trifle.\nDo something." }),
  // 0.12.35 (§9.4 gaps 1–3): printed stealth, bleeds at a chosen seat,
  // printed timing, other-than-the-actor, and a bar on an opponent.
  def("Fuzz Stealth Action", ["Action"], [{ stealth: 2 }]),
  def("Fuzz Any Bleed", ["Action"], [{ directed: true, bleed: true, bleedAt: "any", stealth: 1 }]),
  def("Fuzz Near Bleed", ["Action"], [{ directed: true, bleed: true, bleedAt: "predatorOrPrey" }]),
  def("Fuzz Polling Modifier", ["Action Modifier"], [{}], { timing: ["polling"] }),
  def("Fuzz Polling Reaction", ["Reaction"], [{}], { timing: ["polling", "beforeVotesCast"] }),
  def("Fuzz After Modifier", ["Action Modifier"], [{ timing: ["afterAction"] }]),
  def("Fuzz After Reaction", ["Reaction"], [{ timing: ["afterBledYou"] }]),
  def("Fuzz Block Modifier", ["Action Modifier"], [{ timing: ["duringBlockAttempt"] }]),
  def("Fuzz Blocker Reaction", ["Reaction"], [{ timing: ["byBlockingMinion"] }]),
  def("Fuzz Other Modifier", ["Action Modifier"], [{}], { timing: ["byOther", "duringBleed"] }),
  def("Fuzz Deed", ["Action Modifier"], [{ restrictions: ["chosenYoungerCannotBlock", "chosenNoReactions"] }], {
    timing: ["asAnnounced"],
  }),
  // 0.12.36 (§9.4 gap 4): "Cancel … as it is played", in another card's
  // as-played window, with the cancel tool; and one line of each kind.
  def("Fuzz Cancel", ["Reaction"], [{ timing: ["asPlayed"] }, { level: "superior", disciplines: ["aus"] }]),
  // 0.12.36 (owner answer 7): a limit on the card's own plays, one through
  // a built rule and two through `withHandLimits`.
  def("Fuzz Limited Modifier", ["Action Modifier"], [{}], { limits: [{ scope: "turn", per: "vampire" }] }),
  def("Fuzz Limited Action", ["Action"], [{ stealth: 1 }, { level: "superior", disciplines: ["dom"] }], {
    limits: [{ scope: "turn", per: "table", level: "superior" }],
  }),
  def("Fuzz Limited Reaction", ["Reaction"], [{}], { limits: [{ scope: "action", per: "table" }] }),
  // 0.12.37 (§9.5 step 4): a combat card in each step a shape names, one
  // under a printed timing and a limit, and a rush.
  // §14.13 (0.13.49): the superior line also burns 1 after combat ends when
  // its strike is "combat ends", so the walker can reach that window.
  def("Fuzz Strike", ["Combat"], [
    { combat: { window: "chooseStrike", strike: true } },
    { level: "superior", disciplines: ["aus"], combat: { window: "chooseStrike", strike: true, afterCombatBurn: 1 } },
  ]),
  // Prints a press that lasts the combat, so the walker can reach the
  // pressCombat tool (owner, §9.5 answer 11: only such a card offers it).
  def("Fuzz Before Range", ["Combat"], [{ disciplines: ["obf"], combat: { window: "beforeRange" } }], {
    text: "This minion gets 1 optional press this combat.",
  }),
  def("Fuzz Before Strikes", ["Combat"], [{ combat: { window: "beforeStrikes" } }], { timing: ["closeRange"] }),
  def("Fuzz Prevent", ["Combat"], [{ combat: { window: "damageResolution" } }]),
  def("Fuzz Maneuver", ["Combat"], [{ combat: { window: "range" } }]),
  def("Fuzz Press", ["Combat"], [{ combat: { window: "press" } }], { combatLimit: "combat" }),
  def("Fuzz Rush", ["Action"], [
    { directed: true, stealth: 1, rush: { targets: "minion", othersOnly: true, riders: { maneuver: 1 } } },
    { level: "superior", disciplines: ["pre"], directed: true, rush: { targets: "vampire", youngerOnly: true } },
  ]),
  // 0.12.55 (step 6): equipment with an action, a weapon, and a retainer
  // with two versions, each used from play by `hand:use`.
  def("Fuzz Gear", ["Equipment"], [{}], {
    poolCost: 1,
    ability: "The minion with this equipment gets +1 stealth.",
    action: { directed: true, stealth: 1 },
  }),
  def("Fuzz Gun", ["Equipment"], [{}], { unique: true, weapon: { gun: true }, ability: "Strike: 2R damage." }),
  def("Fuzz Ghoul", ["Retainer"], [{ disciplines: ["dom"] }, { level: "superior", disciplines: ["dom"] }], {
    life: 2,
    ability: "The employer gets +1 intercept.",
  }),
  // 0.12.56 (step 6): masters that stay in play, one in the region and one
  // on a vampire, each used from play by `hand:use`.
  def("Fuzz Location", ["Master"], [{}], {
    poolCost: 1,
    unique: true,
    ability: "Lock to add 1 blood from the blood bank to a vampire in your uncontrolled region.",
    staysInPlay: { tags: ["location"] },
  }),
  def("Fuzz Archetype", ["Master"], [{}], {
    ability: "During your influence phase, this vampire gains 1 blood.",
    exclusive: "archetype",
    staysInPlay: { tags: ["archetype"], attach: { scope: "own", kind: "vampire" } },
  }),
  // §14.14 (0.13.50): Shakar's shape, on any Methuselah's Black Hand
  // vampire (each seat's capacity 7 one), granting the built rush against
  // a younger non-Black Hand vampire (the capacity 4 ones).
  def("Fuzz Shakar", ["Master"], [{}], {
    poolCost: 1,
    exclusive: "Fuzz Shakar",
    bearerRush: { targets: "vampire", youngerOnly: true, notBlackHand: true },
    staysInPlay: { tags: [], attach: { scope: "any", kind: "vampire", blackHand: true } },
  }),
  // §14.15 (0.13.51): Courier's shape, an ally whose window opens after
  // each successful bleed by its controller's minions, with the look at the
  // bled Methuselah's library and the lock-to-discard after it.
  def("Fuzz Courier", ["Ally"], [{}], {
    bloodCost: 1,
    life: 1,
    ally: { strength: 0, bleed: 1 },
    kinds: ["mortal"],
    ability: "Fuzz Courier gets -1 intercept when attempting to block a vampire.",
    look: { count: 1, whose: "bled" },
    bledLook: { lockToDiscard: true },
  }),
  // 0.12.57: an event, played in the discard phase once a game.
  def("Fuzz Event", ["Event"], [{}], {
    ability: "During your next discard phase, you must burn this card.",
    staysInPlay: { tags: ["event", "transient"] },
  }),
  // 0.12.59: action cards that put themselves in play on success, one on
  // the actor and one in the region with counters beside a one-shot line.
  // §13.12 (0.13.45): Go Anarch's shape, the two bars and the sect change.
  def("Fuzz Go Anarch", ["Action"], [{ stealth: 1 }], {
    requiresVampire: true,
    requiresUntitled: true,
    requiresNotSects: ["Anarch"],
    staysInPlay: { tags: [], onActor: true, becomesSect: "anarch" },
  }),
  def("Fuzz Self Attach", ["Action"], [{ stealth: 1 }], {
    ability: "This vampire may burn this card to get +1 stealth.",
    staysInPlay: { tags: [], onActor: true },
  }),
  def("Fuzz Self Region", ["Action"], [{ oneShot: true }, { level: "superior", disciplines: ["dom"] }], {
    unique: true,
    ability: "Lock this card to move 1 counter from this card to your pool.",
    staysInPlay: { tags: [], counters: 2 },
  }),
  // 0.12.61: political actions put in play by their referendum, a title on
  // the caller (contested by city) and a card in the region that any
  // vampire may call a referendum to burn.
  def("Fuzz Crusade", ["Political Action"], [{}], {
    unique: true,
    staysInPlay: { tags: [], onActor: true, title: { title: "archbishop", city: "Fuzzton" } },
  }),
  def("Fuzz Edict", ["Political Action"], [{}], {
    ability: "Lock this card to move 1 blood from the blood bank to a vampire you control.",
    staysInPlay: { tags: [], burnable: {} },
  }),
  // 0.12.64: an action modifier that goes on the acting minion as it
  // resolves, beside a line that is a one-shot.
  def("Fuzz Placed Modifier", ["Action Modifier"], [{ oneShot: true }, { level: "superior", disciplines: ["dom"] }], {
    ability: "During any action after this one, this vampire can burn this card to get +1 stealth.",
    staysInPlay: { tags: [], onActor: true },
  }),
  // 0.12.65: a reaction that goes on the reacting vampire as it resolves.
  def("Fuzz Placed Reaction", ["Reaction"], [{}], {
    ability: "This vampire may burn this card to get +1 intercept.",
    staysInPlay: { tags: [], onActor: true },
  }),
  // 0.12.66: a combat card that goes on the combatant before range.
  def("Fuzz Placed Combat", ["Combat"], [{ combat: { window: "beforeRange" } }], {
    ability: "In combat, this vampire gets +1 strength.",
    exclusive: "Fuzz Placed Combat",
    staysInPlay: { tags: [], onActor: true },
  }),
];

/** The type each def stands for, for the coverage check. */
const KIND: Record<string, string> = {
  "Fuzz Undirected": "action",
  "Fuzz Bleed": "bleed",
  "Fuzz Directed": "directed",
  "Fuzz Modifier": "modifier",
  "Fuzz Reaction": "reaction",
  "Fuzz Clan Reaction": "reaction",
  "Fuzz Either": "modifierOrReaction",
  "Fuzz Politics": "political",
  "Fuzz Master": "master",
  "Fuzz Trifle": "trifle",
  "Fuzz Stealth Action": "action",
  "Fuzz Any Bleed": "bleed",
  "Fuzz Near Bleed": "bleed",
  "Fuzz Polling Modifier": "polling",
  "Fuzz Polling Reaction": "polling",
  "Fuzz After Modifier": "after",
  "Fuzz After Reaction": "after",
  "Fuzz Block Modifier": "timed",
  "Fuzz Blocker Reaction": "timed",
  "Fuzz Other Modifier": "timed",
  "Fuzz Deed": "timed",
  "Fuzz Cancel": "asPlayed",
  "Fuzz Limited Modifier": "limited",
  "Fuzz Limited Action": "limited",
  "Fuzz Limited Reaction": "limited",
  "Fuzz Strike": "combat",
  "Fuzz Before Range": "combat",
  "Fuzz Before Strikes": "combat",
  "Fuzz Prevent": "combat",
  "Fuzz Maneuver": "combat",
  "Fuzz Press": "combat",
  "Fuzz Rush": "rush",
  "Fuzz Gear": "permanent",
  "Fuzz Gun": "permanent",
  "Fuzz Ghoul": "permanent",
  "Fuzz Location": "permanent",
  "Fuzz Archetype": "permanent",
  "Fuzz Shakar": "permanent",
  "Fuzz Courier": "permanent",
  "Fuzz Event": "permanent",
  "Fuzz Go Anarch": "permanent",
  "Fuzz Self Attach": "permanent",
  "Fuzz Self Region": "permanent",
  "Fuzz Crusade": "permanent",
  "Fuzz Edict": "permanent",
  "Fuzz Placed Modifier": "permanent",
  "Fuzz Placed Reaction": "permanent",
  "Fuzz Placed Combat": "permanent",
};

const BUILT = [
  "Conditioning",
  "Deflection",
  "On the Qui Vive",
  "Enhanced Senses",
  "Lost in Crowds",
  "Govern the Unaligned",
  "Majesty",
  "Bonding",
  "Social Charm",
  "Minion Tap",
  "Vessel",
  "Blood Doll",
  "Threats",
  "Forced Awakening",
  "Telepathic Misdirection",
  "Public Trust",
  "Scouting Mission",
];

function anyCardTable(seed: number): GameState {
  const rng = { rngState: seed >>> 0 || 1 };
  const names = [...BUILT, ...BUILT, ...HAND_DEFS.map((d) => d.name), ...HAND_DEFS.map((d) => d.name)];
  const seats = ["A", "B", "C", "D"].map((id, i) => {
    const even = i % 2 === 0;
    const cards: CardInstance[] = names.map((name, k) => ({ id: `${id}-card-${k}`, name }));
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
            dom: even ? ("basic" as const) : ("superior" as const),
            obf: "basic" as const,
            pre: even ? ("superior" as const) : ("basic" as const),
            aus: "basic" as const,
          },
          blood: 3,
          capacity: 4,
          title: even ? ("prince" as const) : ("primogen" as const),
          clan: even ? ("Ventrue" as const) : ("Nosferatu" as const),
          sect: even ? ("camarilla" as const) : ("sabbat" as const),
        }),
        // Capacity 7, for the capacity requirement.
        makeMinion(`${id}b`, id, {
          disciplines: {
            pre: even ? ("basic" as const) : ("superior" as const),
            aus: even ? ("superior" as const) : ("basic" as const),
            obf: even ? ("superior" as const) : ("basic" as const),
          },
          blood: 4,
          capacity: 7,
          clan: even ? ("Nosferatu" as const) : ("Ventrue" as const),
          sect: "camarilla" as const,
          // Black Hand (§14.14), for Fuzz Shakar: the trait's tag on the
          // vampire's own entry, under the built Mosfair (G4)'s handler,
          // which carries the tag and nothing else ("Sabbat: Black Hand.").
          attached: [{ card: { id: `${id}b`, name: "Mosfair (G4)" }, locked: false, usedThisPhase: false, statics: {}, tags: ["blackHand"] }],
        }),
        // An ally: a minion that "Requires a vampire" refuses.
        makeAlly(`${id}c`, id, 2),
      ],
      uncontrolled: [{ card: makeMinion(`${id}u`, id, { blood: 0, capacity: 2 }), counters: 1 }],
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
  return {
    seats,
    handPlay: { cards: Object.fromEntries(HAND_DEFS.map((d) => [d.name, d])) },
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
    maxTurns: 40,
  };
}

/**
 * The state event a hand tool's `HandToolUsed` must be followed by: the very
 * next event for a tool that is one event, and somewhere before the next
 * tool use (`rest`) for one whose op may let a card have its say first
 * (`notifyLeaveReady` before a burn, a Minor Boon's window before torpor).
 */
function toolFollowedBy(used: Extract<GameEvent, { type: "HandToolUsed" }>, rest: GameEvent[]): boolean {
  const d = used.delta ?? 0;
  const next = rest[0];
  // Step 4's frame tools (0.12.37): each sets a credit, a bonus or a flag
  // on the combat frame through its op, and emits nothing itself; the
  // strike tool shapes the window's own strike until Done.
  const COMBAT_FRAME_TOOLS = [
    "strike",
    "maneuver",
    "pressCombat",
    "additionalStrike",
    "strength",
    "firstStrike",
    "range",
    "endCombat",
    // §14.3: marks the strike window; Done queues the rider.
    "asIfUnblocked",
  ];
  if (!next) {
    // Tools that change a frame, not the log.
    return ["endAction", "failAction", "blockFails", "unblocked", "cancel", "votes", "use", ...COMBAT_FRAME_TOOLS].includes(
      used.tool,
    );
  }
  const later = (ok: (e: GameEvent) => boolean): boolean => rest.some(ok);
  switch (used.tool) {
    case "pool":
      return d > 0
        ? next.type === "PoolGained" && next.seat === used.target && next.amount === d
        : next.type === "PoolBurned" && next.seat === used.target && next.amount === -d;
    case "blood":
      if (used.pile !== undefined) {
        return next.type === "UncontrolledBloodAdded" && next.minion === used.target && next.amount === d;
      }
      return d > 0
        ? next.type === "BloodGained" && next.minion === used.target && next.amount === d
        : next.type === "BloodBurned" && next.minion === used.target && next.amount === -d;
    case "lock":
      return (
        (next.type === "MinionLocked" && next.minion === used.target) ||
        (next.type === "PermanentLocked" && next.cardId === used.target)
      );
    case "unlock":
      return (
        (next.type === "MinionUnlocked" && next.minion === used.target) ||
        (next.type === "PermanentUnlocked" && next.cardId === used.target)
      );
    case "counter":
      return next.type === "CountersChanged" && next.cardId === used.target && next.delta === d;
    case "stealth":
      return next.type === "StealthModified" && next.delta === d;
    case "intercept":
      return next.type === "InterceptModified" && next.minion === used.target && next.delta === d;
    case "bleed":
      return next.type === "BleedAmountModified" && next.delta === d;
    case "draw":
      // The engine's own draw: a store may supply it instead of the library.
      return true;
    case "votes":
      // The grant sits on the referendum frame, as `modifyVotes`'s does: no
      // event of its own, so the next event is whatever comes next.
      return true;
    // §9.4 gap 4. These set a flag on a frame (`af.step`, `ba.forceFail`,
    // `af.continueUnblocked`, `cp.canceled`) and emit nothing themselves.
    case "endAction":
    case "failAction":
    case "blockFails":
    case "unblocked":
    case "cancel":
    // §12.6: a flag on the minion, spent by the unlock sweep; no event.
    case "skipUnlock":
      return true;
    // §12.10.4: Blind Spot's pair, through its reducer.
    case "spotBar":
      return next.type === "MinionBarredThisTurn" && next.minion === used.target;
    case "takeEdge":
      return next.type === "EdgeTaken" && next.seat === used.target;
    case "burnEdge":
      return next.type === "EdgeBurned" && next.seat === used.target;
    case "torpor":
      return later(
        (e) => (e.type === "WentToTorpor" || e.type === "TorporPending") && e.minion === used.target,
      );
    case "burnMinion":
      return later((e) => e.type === "MinionBurned" && e.minion === used.target);
    case "burnCard":
      return later((e) => e.type === "PermanentBurned" && e.cardId === used.target);
    case "life":
      return next.type === "RetainerLifeBurned" && next.cardId === used.target && next.amount === 1;
    case "damage":
      return next.type === "DamageInflicted" && next.minion === used.target && next.amount === 1;
    case "look":
    case "show":
    case "lookLibrary":
      return next.type === "CardsRevealed";
    // §13.2: the counter on the seat, by the window's player.
    case "seatCounter":
      return (
        next.type === "SeatCounterChanged" &&
        next.seat === used.target &&
        next.name === used.name &&
        next.delta === d &&
        next.by === used.seat
      );
    // Step 5: opening a hand vampire's window changes no state itself.
    case "use":
      return true;
    case "strike":
    case "maneuver":
    case "pressCombat":
    case "additionalStrike":
    case "strength":
    case "firstStrike":
    case "range":
    case "endCombat":
    case "asIfUnblocked":
      return true;
    case "press":
      return next.type === "PressGranted" && next.minion === used.target;
    case "prevent":
      return next.type === "DamagePrevented" && next.minion === used.target && next.amount === 1;
    case "move": {
      const pile = used.target;
      switch (`${used.from}>${used.to}`) {
        case "hand>ashHeap":
          return next.type === "CardDiscarded" && next.seat === pile;
        case "hand>libraryBottom":
        case "hand>libraryTop":
          return next.type === "CardBuried" && next.seat === pile;
        case "library>hand":
          return (next.type === "CardSearchedToHand" || next.type === "LibraryShuffled") && next.seat === pile;
        case "library>libraryTop":
          // A search shuffles first; the top card revealed where it is
          // (§13.3) is the one event.
          return (next.type === "LibraryShuffled" || next.type === "LibraryTopRevealed") && next.seat === pile;
        case "library>libraryBottom":
          return next.type === "LibraryCardMoved" && next.seat === pile;
        case "library>ashHeap": {
          // §14.15: Courier's lock-to-discard pays its lock first.
          const burned = next.type === "MinionLocked" ? rest[1] : next;
          return burned?.type === "LibraryTopBurned" && burned.seat === pile;
        }
        case "ashHeap>hand":
          return next.type === "CardTakenFromAshHeap" && next.seat === pile;
        case "ashHeap>libraryTop":
        case "ashHeap>libraryBottom":
        case "ashHeap>library":
          return next.type === "AshHeapCardToLibrary" && next.seat === pile;
        case "ashHeap>removed":
        case "crypt>removed":
          return next.type === "CardRemovedFromGame" && next.seat === pile;
        case "crypt>uncontrolled":
          return (next.type === "CryptCardDrawn" || next.type === "CryptCardSearched") && next.seat === pile;
        case "uncontrolled>removed":
          return next.type === "UncontrolledRemovedFromGame" && next.seat === pile;
        default:
          return false;
      }
    }
  }
}

interface Coverage {
  played: Set<string>;
  windows: Set<string>;
  tools: Map<string, number>;
  /** Limited defs some decision refused with code `limit`. */
  limited: Set<string>;
}

const LIMITED = new Set(HAND_DEFS.filter((d) => (d.limits ?? []).length > 0).map((d) => d.name));

/** Owner answer 7: no limited def was played past its limit. Counted
 *  from the log on its own, not through the engine's query. */
function checkLimits(state: GameState, seed: number): void {
  const canceled = new Set(state.eventLog.flatMap((e) => (e.type === "CardCanceled" ? [e.cardId] : [])));
  for (const d of HAND_DEFS) {
    for (const l of d.limits ?? []) {
      const seen = new Set<string>();
      let turn = 0;
      let action = "";
      for (const ev of state.eventLog) {
        if (ev.type === "TurnBegan") turn++;
        if (ev.type === "ActionAnnounced") action = ev.actionId;
        if (ev.type !== "CardPlayed" || ev.name !== d.name) continue;
        // p. 16: a cancelled action card may be played again.
        if (d.types.includes("Action") && canceled.has(ev.cardId)) continue;
        if (l.level !== undefined && ev.mode !== l.level) continue;
        const scope = l.scope === "game" ? "" : l.scope === "turn" ? String(turn) : action;
        const who = l.per === "seat" ? ev.seat : l.per === "vampire" ? String(ev.minion) : "";
        const key = `${scope}|${who}`;
        if (seen.has(key)) throw new Error(`[seed ${seed}] ${d.name} played twice in one ${l.scope} (${key})`);
        seen.add(key);
      }
    }
  }
}

/** The advanced card of each pair on `mergingTable`. */
const MERGING: HandVampireDef[] = ["A", "B", "C", "D"].map((id, i) => ({
  ...vampireDef(`Fuzz Elder ${id} (G2 ADV)`, 999100 + i),
  capacity: 6,
  merged: {
    // Each has one text, and it's the merged one, so a window under this
    // card's name shows that the vampire is merged.
    ability: "Gain 1 pool.",
    rush: { targets: "minion" as const, othersOnly: true as const },
    ...[
      // Two barons of one city, so their title can be contested (p. 18).
      { sect: "anarch" as const, title: "baron" as const, city: "Fuzzville" },
      {},
      { sect: "anarch" as const, title: "baron" as const, city: "Fuzzville", disciplines: { dom: 1 as const, cel: 1 as const } },
      { handSizeAura: { amount: 1, who: "you" as const, whileInCombat: true as const }, disciplines: { aus: "superior" as const } },
    ][i],
  },
}));

/** A merge, or the rush that only a merged vampire of `mergingTable` has. */
const isMerging = (o: LegalOption): boolean => o.kind === "mergeVampires" || o.id.startsWith("act:Fuzz Elder ");

function vampireDef(name: string, id: number): HandVampireDef {
  return {
    id,
    name,
    clan: "Brujah",
    capacity: 5,
    group: 2,
    disciplines: { dom: "basic", pre: "basic" },
    sect: "camarilla",
    title: null,
    text: "",
  };
}

/** `anyCardTable`, where each seat also has both versions of a vampire
 *  played by hand, one in play and the other uncontrolled: the base card in
 *  play for A and B, and the advanced one for C and D.
 *  docs/hand-play-merge-design.md §6 */
function mergingTable(seed: number): GameState {
  const state = anyCardTable(seed);
  const bases = MERGING.map((d, i) => ({
    ...vampireDef(d.name.replace(" ADV", ""), 999000 + i),
    ability: "Burn 1 pool.",
    ...(i === 3 ? { title: "bishop" as const, sect: "sabbat" as const } : {}),
  }));
  state.handPlay!.vampires = Object.fromEntries([...bases, ...MERGING].map((d) => [String(d.id), d]));
  const registry = registryFor(state, testRegistry);
  state.seats.forEach((seat, i) => {
    const card = (d: HandVampireDef, id: string, blood: number): MinionState => {
      const entry = registry[d.name]!.cryptEntry!();
      return makeMinion(id, seat.id, {
        name: d.name,
        owner: seat.id,
        clan: d.clan,
        capacity: d.capacity,
        disciplines: { ...d.disciplines },
        sect: d.sect,
        title: d.title,
        blood,
        attached: [{ card: { id, name: d.name }, locked: false, usedThisPhase: false, statics: entry.statics, tags: entry.tags }],
      });
    };
    const [first, second] = i < 2 ? [bases[i]!, MERGING[i]!] : [MERGING[i]!, bases[i]!];
    seat.minions.push(card(first, `${seat.id}m`, 5));
    seat.uncontrolled.push({ card: card(second, `${seat.id}n`, 0), counters: 0 });
  });
  // From the fifth turn on, every seat has the 4 transfers that a merge
  // costs in its first influence phase. The game is as long as the others.
  const turn = state.frames[0]!;
  if (turn.kind !== "turn") throw new Error("no turn frame");
  turn.turnNumber += 4;
  state.maxTurns! += 4;
  return state;
}

function playHandFuzzGame(seed: number, cov: Coverage, state: GameState = anyCardTable(seed)): void {
  const pairIds = new Set(state.seats.flatMap((s) => [`${s.id}m`, `${s.id}n`]).filter((id) => cryptCardsOf(state).includes(id)));
  const initialPools = new Map(state.seats.map((s) => [s.id, s.pool]));
  const initialBlood = new Map(state.seats.flatMap((s) => s.minions.map((m) => [m.id, m.blood] as const)));
  const capacities = new Map(
    state.seats.flatMap((s) => [
      ...s.minions.map((m) => [m.id, m.capacity] as const),
      ...s.uncontrolled.map((u) => [u.card.id, u.card.capacity] as const),
      ...s.crypt.map((m) => [m.id, m.capacity] as const),
    ]),
  );
  const registry = registryFor(state, testRegistry);
  const engine = new VtesEngine(state, registry);
  const rng = { rngState: (seed * 7919 + 17) >>> 0 || 1 };
  const pick = (n: number): number => rngInt(rng, n);
  const handNames = new Set(HAND_DEFS.map((d) => d.name));
  const toolUses = new Map<string, number>();

  let steps = 0;
  for (; steps < DECISION_CAP; steps++) {
    const dp = engine.decision();
    if (!dp) break;
    const where = `[seed ${seed}] step ${steps} (${dp.seat}, ${dp.window})`;
    if (dp.options.length === 0) throw new Error(`${where}: no legal options`);
    const ids = dp.options.map((o) => o.id);
    if (new Set(ids).size !== ids.length) {
      const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
      throw new Error(`${where}: duplicate option ids ${dupes.join(", ")}`);
    }
    if (isDeckGatedWindow(dp.window)) {
      const indexed = deckGatedIndex(registry)[dp.window];
      for (const o of dp.options) {
        if (o.kind === "playCard" && !indexed.has(o.name)) {
          throw new Error(`${where}: ${o.name} is played in a deck-gated window it isn't indexed for`);
        }
      }
    }
    {
      const hand = state.seats.find((s) => s.id === dp.seat)!.hand.map((c) => c.id);
      const named = new Set(
        dp.options.flatMap((o) =>
          o.kind === "playCard" || o.kind === "discard" || o.kind === "burnOptionDiscard" ? [o.card] : [],
        ),
      );
      const reasons = dp.unplayable ?? {};
      for (const c of state.seats.find((s) => s.id === dp.seat)!.hand) {
        if (LIMITED.has(c.name) && reasons[c.id]?.code === "limit") cov.limited.add(c.name);
      }
      for (const id of hand) {
        if (named.has(id) === id in reasons) {
          throw new Error(`${where}: hand card ${id} is ${named.has(id) ? "both offered and refused" : "neither"}`);
        }
      }
    }
    for (const seat of state.seats) {
      for (const m of seat.minions) {
        const cap = capacityOf(m);
        if (m.blood < 0 || (m.kind === "vampire" && m.blood > cap)) {
          throw new Error(`${where}: ${m.id} blood ${m.blood} outside [0, ${cap}]`);
        }
      }
    }
    // A merge puts two cards in one vampire, and a burn makes them two again:
    // none is ever in two places (docs/anarchs-design.md §8.8).
    if (pairIds.size > 0) {
      const found = cryptCardsOf(state).filter((id) => pairIds.has(id));
      if (new Set(found).size !== found.length) throw new Error(`${where}: a crypt card in two places: ${found.join(", ")}`);
    }

    // THE WALKER. In a hand window: sometimes a tool, at most three, then
    // Done. Elsewhere: a hand play a third of the time it is offered, so
    // the table sees them, and otherwise any option at random.
    let choice: string;
    const done = dp.options.find((o) => o.id.endsWith(":hand:done"));
    if (done) {
      const window = done.id.slice(0, -":hand:done".length);
      cov.windows.add(window.split(":")[1]!);
      const used = toolUses.get(window) ?? 0;
      const tools = dp.options.filter((o) => o !== done);
      // An unused family skips the coin toss too: a rare tool offered in a
      // window that opens rarely was lost to it when the event joined the
      // decks (pressCombat, 0.12.57).
      const anyUnseen = tools.some((o) => {
        const f = o.kind === "answerChoice" ? o.params["tool"] : o.kind;
        return f !== undefined && (cov.tools.get(f) ?? 0) === 0;
      });
      if (used < 3 && tools.length > 0 && (anyUnseen || pick(2) === 0)) {
        // A tool FAMILY first, then one of its options, so the move tool's
        // hundreds of ash heap options don't drown the one-option tools
        // (end the action, cancel, the Edge).
        const families = [...new Set(tools.map((o) => (o.kind === "answerChoice" ? o.params["tool"] : o.kind)))];
        // The card's own strike is offered only at the strike step, in a
        // window that opens rarely; shaping it first when it is offered keeps
        // the coverage below from hanging on the random walk. Likewise a
        // family no seed has used yet comes before the rest: every new
        // option shifts the walk, and a rare tool (pressCombat) fell out of
        // the coverage twice that way (0.12.38, 0.12.42).
        const unseen = families.filter((f) => f !== undefined && (cov.tools.get(f) ?? 0) === 0);
        const family =
          families.includes("strike") && used === 0
            ? "strike"
            : unseen.length > 0
              ? unseen[pick(unseen.length)]
              : families[pick(families.length)];
        const inFamily = tools.filter((o) => (o.kind === "answerChoice" ? o.params["tool"] : o.kind) === family);
        choice = inFamily[pick(inFamily.length)]!.id;
        toolUses.set(window, used + 1);
      } else {
        choice = done.id;
        toolUses.delete(window);
      }
    } else if (dp.options.some((o) => o.kind === "mergeVampires") || (dp.options.some(isMerging) && pick(2) === 0)) {
      // Four transfers at once is one option in a phase of single ones, and
      // a vampire seldom lives long at this table, so a merge is always
      // taken. The merged rush is one action among many, so it's taken half
      // of the time. Only `mergingTable` ever offers either.
      choice = dp.options.find(isMerging)!.id;
    } else {
      const offered = dp.options.filter((o) => o.kind === "playCard" && handNames.has(o.name));
      // A card no seed has played yet comes first, as an unused tool family
      // does above: the polling cards fell out of the coverage when step 6's
      // permanents shifted the walk (0.12.55).
      const fresh = offered.filter((o) => o.kind === "playCard" && !cov.played.has(o.name));
      const handPlays = fresh.length > 0 ? fresh : offered;
      if (handPlays.length > 0 && (fresh.length > 0 || pick(3) === 0)) {
        const o = handPlays[pick(handPlays.length)]!;
        choice = o.id;
        if (o.kind === "playCard") cov.played.add(o.name);
      } else {
        const o = dp.options[pick(dp.options.length)]!;
        choice = o.id;
        if (o.kind === "playCard" && handNames.has(o.name)) cov.played.add(o.name);
      }
    }
    try {
      engine.choose(choice);
    } catch (e) {
      throw new Error(`${where} on option ${choice}: ${String(e)}\n${(e as Error).stack}`);
    }
  }
  if (steps >= DECISION_CAP) throw new Error(`[seed ${seed}] did not terminate`);
  expect(state.eventLog.at(-1)?.type, `[seed ${seed}] last event`).toBe("GameEnded");
  checkLimits(state, seed);

  state.eventLog.forEach((ev, i) => {
    if (ev.type === "ActionAnnounced") {
      const prev = state.eventLog[i - 1];
      if (prev?.type !== "MinionLocked" || prev.minion !== ev.acting) {
        throw new Error(`[seed ${seed}] ActionAnnounced for ${ev.acting} not preceded by its lock`);
      }
    }
    if (ev.type === "HandToolUsed") {
      cov.tools.set(ev.tool, (cov.tools.get(ev.tool) ?? 0) + 1);
      const after = state.eventLog.slice(i + 1);
      const stop = after.findIndex((e) => e.type === "HandToolUsed");
      const rest = stop < 0 ? after : after.slice(0, stop);
      if (!toolFollowedBy(ev, rest)) {
        throw new Error(
          `[seed ${seed}] HandToolUsed ${JSON.stringify(ev)} followed by ${JSON.stringify(state.eventLog[i + 1])}`,
        );
      }
    }
  });

  for (const seat of state.seats) {
    let pool = initialPools.get(seat.id)!;
    for (const ev of state.eventLog) {
      if (ev.type === "PoolBurned" && ev.seat === seat.id) pool -= ev.amount;
      if (ev.type === "PoolGained" && ev.seat === seat.id) pool += ev.amount;
      if (ev.type === "PoolMovedToUncontrolled" && ev.seat === seat.id) pool -= 1;
      if (ev.type === "CounterMovedToPool" && ev.seat === seat.id) pool += 1;
    }
    expect(pool, `[seed ${seed}] pool conservation for ${seat.id}`).toBe(seat.pool);
  }
  for (const seat of state.seats) {
    for (const m of seat.minions) {
      let blood = initialBlood.get(m.id) ?? 0;
      let isAlly = m.kind === "ally" && initialBlood.has(m.id);
      let cap = capacities.get(m.id) ?? Number.POSITIVE_INFINITY;
      for (const ev of state.eventLog) {
        // The advanced card's capacity, until the cards come apart (p. 37).
        if (ev.type === "VampireMerged" && ev.minion === m.id) cap = ev.capacity;
        if (ev.type === "MinionBurned" && ev.minion === m.id) cap = capacities.get(m.id) ?? cap;
        if (ev.type === "VampireEnteredPlay" && ev.minion === m.id) blood = ev.blood;
        if (ev.type === "AllyEnteredPlay" && ev.minion === m.id) {
          blood = ev.life;
          isAlly = true;
        }
        if (ev.type === "BloodBurned" && ev.minion === m.id) blood = Math.max(0, blood - ev.amount);
        if (ev.type === "BloodGained" && ev.minion === m.id) {
          blood = isAlly ? blood + ev.amount : Math.min(cap, blood + ev.amount);
        }
      }
      expect(blood, `[seed ${seed}] blood conservation for ${m.id}`).toBe(m.blood);
    }
  }
}

describe("random-playout fuzzing of an Any card table (seeded)", () => {
  const cov: Coverage = { played: new Set(), windows: new Set(), tools: new Map(), limited: new Set() };
  for (const seed of SEEDS) {
    it(`seed ${seed}: random play with hand cards reaches game end with invariants intact`, () => {
      playHandFuzzGame(seed, cov);
    });
  }

  // NOT EMPTY FOR THE WRONG REASON: across the standing seeds, the walker
  // played every type, opened windows, and used the tools.
  it("the seeds between them played every type and used the tools", () => {
    const kinds = new Set([...cov.played].map((n) => KIND[n]));
    expect([...kinds].sort()).toEqual(
      ["action", "after", "asPlayed", "bleed", "combat", "directed", "limited", "master", "modifier", "modifierOrReaction", "permanent", "political", "polling", "reaction", "rush", "timed", "trifle"],
    );
    // Step 6 (0.12.55): each permanent went into play, was used from there,
    // and a retainer's life went through `burnRetainerLife`.
    for (const n of [
      "Fuzz Gear",
      "Fuzz Gun",
      "Fuzz Ghoul",
      "Fuzz Location",
      "Fuzz Archetype",
      "Fuzz Event",
      "Fuzz Crusade",
      "Fuzz Edict",
      "Fuzz Placed Modifier",
      "Fuzz Placed Reaction",
      "Fuzz Placed Combat",
      // §13.12: and the vampire it went on became Anarch.
      "Fuzz Go Anarch",
      // §14.14: on a Black Hand vampire, with its granted rush.
      "Fuzz Shakar",
      // §14.15: an ally whose window a successful bleed opens.
      "Fuzz Courier",
    ]) {
      expect(cov.played.has(n), n).toBe(true);
    }
    // §14.15: the bleed's window opened and its look was taken (the only
    // def in these decks that prints a look).
    expect(cov.tools.get("lookLibrary") ?? 0, "lookLibrary").toBeGreaterThan(0);
    for (const t of ["use", "life"]) expect(cov.tools.get(t) ?? 0, t).toBeGreaterThan(0);
    // §9.5 step 4: a combat card in every step a shape names, and each
    // combat tool used, so the strike and the credits went through their
    // ops in a real game and not only in a scenario.
    for (const n of ["Fuzz Strike", "Fuzz Before Range", "Fuzz Before Strikes", "Fuzz Prevent", "Fuzz Maneuver", "Fuzz Press", "Fuzz Rush"]) {
      expect(cov.played.has(n), n).toBe(true);
    }
    for (const t of ["strike", "maneuver", "press", "pressCombat", "additionalStrike", "strength", "prevent", "firstStrike", "endCombat"]) {
      expect(cov.tools.get(t) ?? 0, t).toBeGreaterThan(0);
    }
    expect(cov.windows.size).toBeGreaterThanOrEqual(6);
    for (const t of ["pool", "blood", "lock"]) expect(cov.tools.get(t) ?? 0, t).toBeGreaterThan(0);
    // An action's own totals were changed in a live window at least once.
    expect((cov.tools.get("stealth") ?? 0) + (cov.tools.get("bleed") ?? 0) + (cov.tools.get("intercept") ?? 0)).toBeGreaterThan(0);
    // §9.4 gap 4: the new tools were used, so the conservation folds above
    // ran over their events and not around them.
    for (const t of ["move", "burnMinion", "burnCard", "torpor", "takeEdge", "look", "show", "endAction", "failAction", "cancel"]) {
      expect(cov.tools.get(t) ?? 0, t).toBeGreaterThan(0);
    }
    // Owner answer 7: a limit was reached and refused, so `checkLimits`
    // above did not pass only because nothing was ever played twice.
    expect(cov.limited.size).toBeGreaterThan(0);
  });
});

describe("the same, with a hand-played pair in each seat that can merge (p. 37)", () => {
  const cov: Coverage = { played: new Set(), windows: new Set(), tools: new Map(), limited: new Set() };
  const events: GameEvent[] = [];
  const commands: string[] = [];
  // Four standing seeds reach everything that the last test asks for, at
  // about 20 seconds each. All ten passed when this table was added.
  for (const seed of WIDE > 0 ? SEEDS : SEEDS.slice(0, 4)) {
    it(`seed ${seed}: reaches game end with invariants intact`, () => {
      const state = mergingTable(seed);
      playHandFuzzGame(seed, cov, state);
      events.push(...state.eventLog);
      commands.push(...state.commandLog.map((c) => c.option));
    });
  }

  it("the seeds between them merged both ways, used both texts, and rushed", () => {
    const merges = events.filter((e) => e.type === "VampireMerged");
    // The vampire that joined in A or B is the advanced one, and in C or D
    // the base one.
    expect(new Set(merges.map((e) => e.minion))).toEqual(new Set(["Am", "Bm", "Cm", "Dm"]));
    const used = (name: RegExp): boolean => [...cov.windows].some((w) => name.test(w));
    expect(used(/^Fuzz Elder . \(G2 ADV\)$/), "the merged text").toBe(true);
    expect(used(/^Fuzz Elder . \(G2\)$/), "the base card's text").toBe(true);
    // Seat C's two levels and seat D's one: dom is basic on the card, and
    // aus isn't on it at all, so its superior is two gains.
    for (const [minion, discipline] of [["Cm", "dom"], ["Cm", "cel"], ["Dm", "aus"]]) {
      expect(events.some((e) => e.type === "DisciplineGained" && e.minion === minion && e.discipline === discipline)).toBe(true);
    }
    expect(events.some((e) => e.type === "TitleGranted" && e.city === "Fuzzville")).toBe(true);
    // The rush that only a merged vampire has.
    expect(commands.some((c) => /^act:Fuzz Elder . \(G2 ADV\):/.test(c))).toBe(true);
    // A merged vampire came apart.
    const merged = new Set(merges.map((e) => e.minion));
    expect(events.some((e) => e.type === "MinionBurned" && merged.has(e.minion))).toBe(true);
  });
});
