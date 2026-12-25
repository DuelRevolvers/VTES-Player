/**
 * EVERY LINE OF THE LOG IS A SENTENCE, and none of them holds an ID.
 *
 * Three parts: every event type has a case, whole games narrate cleanly for
 * the host and for a peer, and the lines that a short game never reaches are
 * pinned by hand.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import politicsDecks from "../../config/playtest-decks-politics.json";
import { runGame } from "../../src/ai/batch.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { Agent, GameEvent, GameState, SeatId } from "../../src/engine/index.ts";
import { redactFor, rngInt } from "../../src/engine/index.ts";
import { EVENT_SIGHT, sightOf } from "../../src/engine/wire.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import type { DeckDef } from "../../src/ui/decks.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { minionName, narrate } from "../../src/ui/narrate.ts";
import { FUZZ_MAX_TURNS } from "../engine/fuzz-game.ts";
import { LASOMBRA, seatsOf, TZIMISCE } from "../engine/fuzz-decks.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const NOBODY = "\u0000nobody";

describe("every event type", () => {
  // The switch is exhaustive for the typecheck too; this names the gap.
  it("has a case in the narrator", () => {
    const source = readFileSync(join(process.cwd(), "src", "ui", "narrate.ts"), "utf-8");
    const missing = Object.keys(EVENT_SIGHT).filter((type) => !source.includes(`case "${type}":`));
    expect(missing).toEqual([]);
  });

  it("prints nothing for a type that this build doesn't know", () => {
    const later = { type: "FromANewerHost", cardId: "Bot 2-lib-1" } as unknown as GameEvent;
    expect(narrate(later, threeSeatGame())).toBeNull();
  });
});

/** An ID, a stand-in for one, or a type name that nobody put in words. */
const INTERNAL = /-lib-\d|-[cvu]\d|\baction-\d|\bk:[0-9a-f]|\bp:\w|\?|[a-z][A-Z]|undefined|\bnull\b|NaN/;

/** Every card of the game by its real ID, read before a card has moved. */
function namesOf(state: GameState): Map<string, string> {
  const names = new Map<string, string>();
  for (const s of state.seats) {
    const cards = [...s.hand, ...s.library, ...s.crypt, ...s.minions, ...s.uncontrolled.map((u) => u.card)];
    for (const c of cards) names.set(c.id, c.name);
  }
  return names;
}

interface Played {
  state: GameState;
  names: Map<string, string>;
  /** Lines narrated while the game ran, as a table does at each repaint. */
  live: string[];
  peer: { seat: SeatId; view: GameState };
}

function play(decks: DeckDef[], seed: number, random: boolean): Played {
  const state = buildGame({ decks, seed, maxTurns: random ? FUZZ_MAX_TURNS : 40 });
  const names = namesOf(state);
  const agents: Record<SeatId, Agent> = {};
  decks.forEach((d, i) => {
    const rng = { rngState: seed * 10 + i + 1 };
    agents[d.seat] = random
      ? { decide: (_dp, options) => options[rngInt(rng, options.length)]!.id }
      : new HeuristicAgent({ seed: seed * 1000 + i });
  });
  const host = decks[0]!.seat;
  const guest = decks[1]!.seat;
  const book = new AliasBook();
  const live: string[] = [];
  let told = 0;
  const result = runGame(seed, state, agents, testRegistry, 100_000, (_dp, now) => {
    // The peer's masked log is built as the game goes, like the host's send.
    if (now.eventLog.length > told) book.state(redactFor(now, guest), guest);
    const view = redactFor(now, host);
    for (; told < now.eventLog.length; told++) {
      const line = narrate(now.eventLog[told]!, view);
      if (line) live.push(line.text);
    }
  });
  expect(result.error).toBeUndefined();
  return { state, names, live, peer: { seat: guest, view: book.state(redactFor(state, guest), guest) } };
}

const games: Array<[string, () => Played]> = [
  ["the playtest decks", () => play(playtestDecks.decks as unknown as DeckDef[], 1, false)],
  ["the politics decks", () => play(politicsDecks.decks as unknown as DeckDef[], 2, false)],
  ["Tzimisce decks at random", () => play(seatsOf(TZIMISCE, 1), 1, true)],
  ["Lasombra decks at random", () => play(seatsOf(LASOMBRA, 2), 2, true)],
];

const textOf = (state: GameState): string[] =>
  state.eventLog.flatMap((ev) => {
    const line = narrate(ev, state);
    return line ? [line.text] : [];
  });

describe("a whole game's log", () => {
  it.each(games)("holds no ID and no raw event: %s", (_name, start) => {
    const { state, live, peer, names } = play1(start);
    const host = redactFor(state, state.seats[0]!.id);
    for (const [who, lines] of [
      ["as it was played", live],
      ["the host at the end", textOf(host)],
      ["nobody's seat", textOf(redactFor(state, NOBODY))],
      ["a peer at the end", textOf(peer.view)],
    ] as const) {
      expect(lines.length, who).toBeGreaterThan(100);
      const bad = lines.filter((text) => INTERNAL.test(text));
      expect(bad.slice(0, 5), who).toEqual([]);
      expect(lines.filter((text) => !/[.!—]$/.test(text)).slice(0, 5), who).toEqual([]);
    }

    // The host watched the whole game, so every minion still has its name,
    // the minions of an ousted Methuselah included.
    expect(textOf(host).filter((text) => /\ba minion\b/i.test(text)).slice(0, 5)).toEqual([]);

    // Every discard is one line, and it names the card.
    const discards = state.eventLog.filter((ev) => ev.type === "CardDiscarded");
    for (const ev of discards) {
      expect(narrate(ev, host)?.text).toBe(`${ev.seat} discards ${names.get(ev.cardId)}.`);
    }
  });

  it("never names a card to a viewer who didn't see it", () => {
    const checked = new Map<string, number>();
    for (const [, start] of games) {
      const { state, names } = play1(start);
      for (const viewer of [...state.seats.map((s) => s.id), null]) {
        const view = redactFor(state, viewer ?? NOBODY);
        for (const ev of state.eventLog) {
          const sight = sightOf(ev);
          if (sight === "public" || sight.saw(ev, viewer)) continue;
          if (sight.nameHidden && !sight.nameHidden(ev)) continue;
          // The event names the card, so the table saw it (`EVENT_SIGHT`
          // hides only which copy it is from here on).
          if ("name" in ev && sight.names.length === 0) continue;
          // From the ash heap, which is public.
          if (ev.type === "CardTakenFromAshHeap") continue;
          const text = narrate(ev, view)?.text ?? "";
          for (const field of sight.ids) {
            const value = (ev as unknown as Record<string, string | string[]>)[field]!;
            for (const id of [value].flat()) {
              const name = names.get(id);
              if (!name) continue;
              expect(text, `${ev.type} to ${viewer ?? "a spectator"}`).not.toContain(name);
              checked.set(ev.type, (checked.get(ev.type) ?? 0) + 1);
            }
          }
        }
      }
    }
    // The cases this is about did come up.
    // (`CardBuried`, which carries the name, has its own test below.)
    for (const type of ["CardDrawn", "CryptCardDrawn", "PoolMovedToUncontrolled"]) {
      expect(checked.get(type) ?? 0, type).toBeGreaterThan(0);
    }
  });
});

/** Each game is played once and read by both tests. */
const done = new Map<() => Played, Played>();
function play1(start: () => Played): Played {
  let game = done.get(start);
  if (!game) done.set(start, (game = start()));
  return game;
}

describe("the wording", () => {
  const table = (): GameState => {
    const state = threeSeatGame();
    const [alice, bob] = state.seats;
    alice!.minions[0]!.name = "Nik Sikko";
    bob!.minions[0]!.name = "Casey Snyder";
    bob!.permanents.push({ card: { id: "Bob-lib-1", name: "The Barrens" }, statics: {}, tags: [] } as never);
    return state;
  };
  const say = (ev: GameEvent, state = table()): string | null => narrate(ev, state)?.text ?? null;

  it("is what the owner approved", () => {
    expect(say({ type: "CardResolved", cardId: "Bob-lib-1", name: "The Barrens" })).toBeNull();
    expect(say({ type: "PermanentLocked", cardId: "Bob-lib-1" })).toBe("Bob locks The Barrens.");
    expect(say({ type: "BlocksDeclined", actionId: "action-3", seat: "Bob" })).toBe("Bob doesn't block.");

    const state = table();
    state.eventLog.push(
      { type: "CardDiscarded", seat: "Bob", cardId: "Bob-lib-8" },
      { type: "CardToAshHeap", seat: "Bob", cardId: "Bob-lib-8", name: "Bonding" },
    );
    expect(state.eventLog.map((ev) => say(ev, state))).toEqual(["Bob discards Bonding.", null]);
  });

  it("says the terms in the caller's words, and keeps them after the vote", () => {
    const state = table();
    const ev: GameEvent = { type: "TermsChosen", actionId: "action-3", terms: { target: "V1" } };
    state.eventLog.push(ev);
    // Nobody saw the referendum on the table: the event still names them.
    expect(say(ev, state)).toBe("Terms: Alice's Nik Sikko.");
    const frame = { kind: "referendum", actionId: "action-3", step: "polling", termsLabel: "Grant justicar to Nik Sikko (Alice)" };
    state.frames.push(frame as never);
    expect(say(ev, state)).toBe("Terms: grant justicar to Nik Sikko (Alice).");
    state.frames.pop();
    expect(say(ev, state)).toBe("Terms: grant justicar to Nik Sikko (Alice).");
  });

  it("never copies an ID out of a terms label", () => {
    const state = table();
    state.seats[1]!.minions.push(makeMinion("Bob-v7", "Bob", { name: "Brandon Grime" }));
    const ev: GameEvent = { type: "TermsChosen", actionId: "action-3", terms: { minions: "Bob-v7,V1" } };
    state.frames.push({ kind: "referendum", actionId: "action-3", step: "polling", termsLabel: "Expel: Bob-v7, V1" } as never);
    expect(say(ev, state)).toBe("Terms: Bob's Brandon Grime, Alice's Nik Sikko.");
    expect(say({ ...ev, terms: { minions: "" } }, table())).toBe("The terms are chosen.");
    expect(say({ ...ev, terms: { alloc: "Bob=2,card:Bob-lib-1=1" } }, table())).toBe("Terms: 2 to Bob, The Barrens.");
  });

  it("names a card that has left play from the public log, and never shows an ID", () => {
    const state = table();
    state.eventLog.push({
      type: "PermanentEnteredPlay", seat: "Carol", cardId: "Carol-lib-4", name: "Blood Doll", attachedTo: null, statics: {}, tags: [],
    });
    expect(say({ type: "PermanentLocked", cardId: "Carol-lib-4" }, state)).toBe("Carol locks Blood Doll.");
    expect(say({ type: "PermanentLocked", cardId: "Carol-lib-5" }, state)).toBe("A card locks.");
    expect(say({ type: "MinionLocked", minion: "Carol-c9" }, state)).toBe("A minion locks.");
  });

  it("remembers the minions of an ousted Methuselah", () => {
    const state = table();
    const ev: GameEvent = { type: "MinionLocked", minion: "W" };
    state.eventLog.push(ev);
    expect(say(ev, state)).toBe("Casey Snyder locks.");
    state.seats[1]!.minions = [];
    state.eventLog.push({ type: "Ousted", seat: "Bob" });
    expect(say(ev, state)).toBe("Casey Snyder locks.");
    expect(minionName(state, "W")).toBe("Casey Snyder");
  });

  it("says when a set-aside card is burned, which no other line does", () => {
    const state = table();
    state.eventLog.push(
      { type: "CardStored", seat: "Bob", holder: "Bob-lib-1", cardId: "Bob-lib-9", name: "Bonding", from: "hand", faceUp: false },
      { type: "CardToAshHeap", seat: "Bob", cardId: "Bob-lib-9", name: "Bonding" },
    );
    expect(state.eventLog.map((ev) => say(ev, state))).toEqual([
      "Bob puts a card face down on The Barrens.",
      "Bonding goes to Bob's ash heap.",
    ]);
  });

  it("hides from the host what a bot put on the bottom of its library", () => {
    const state = table();
    const ev: GameEvent = { type: "CardBuried", seat: "Bob", cardId: "d1", name: "Deflection" };
    expect(say(ev, redactFor(state, "Alice"))).toBe("Bob puts a card from their hand on the bottom of their library.");
    expect(say(ev, redactFor(state, "Bob"))).toBe("Bob puts Deflection from their hand on the bottom of their library.");
  });

  it.each<[GameEvent, string | null]>([
    [{ type: "CoinFlipped", minion: "V1", tails: true }, "Alice's Nik Sikko flips a coin: tails."],
    [{ type: "LibraryTopRevealed", seat: "Bob", name: "Bonding" }, "Bonding is revealed on top of Bob's library."],
    [{ type: "LibraryTopBurned", seat: "Bob", cardId: "Bob-lib-2", name: "Bonding" }, "Bonding is burned from Bob's library."],
    [{ type: "TitleGranted", minion: "V1", title: "prince", city: "Chicago" }, "Alice's Nik Sikko becomes prince of Chicago."],
    [{ type: "TitleGranted", minion: "V1", title: "innerCircle" }, "Alice's Nik Sikko becomes an Inner Circle member."],
    [{ type: "TitleGranted", minion: "V1", title: "archbishop", restored: true }, "Alice's Nik Sikko is an archbishop again."],
    [{ type: "TitleLost", minion: "V1" }, "Alice's Nik Sikko loses their title."],
    [{ type: "PermanentMoved", cardId: "Bob-lib-1", to: "V1", controller: "Alice" }, "The Barrens moves to Alice's Nik Sikko."],
    [{ type: "PermanentSetAside", cardId: "Bob-lib-1", seat: "Bob" }, null],
    [{ type: "RedListMarked", seat: "Alice", minion: "W" }, "Alice marks Bob's Casey Snyder, a Red List minion, for this turn."],
    [{ type: "RedListGained", minion: "W" }, "Bob's Casey Snyder becomes Red List."],
    [{ type: "TrophyAwarded", cardId: "Bob-lib-1", to: "W", controller: "Bob", statics: {}, tags: [] }, "The Barrens is awarded to Bob's Casey Snyder."],
    [{ type: "MinionSectChanged", minion: "V1", sect: "sabbat" }, "Nik Sikko becomes Sabbat."],
    [{ type: "HuntingGroundUsed", minion: "V1" }, null],
    [{ type: "CorruptionChanged", minion: "V1", seat: "Bob", delta: 1 }, "Alice's Nik Sikko gets a corruption counter of Bob's."],
    [{ type: "MinionCountersChanged", minion: "V1", kind: "stun", delta: -2 }, "Alice's Nik Sikko loses 2 stun counters."],
    [{ type: "CountersChanged", cardId: "Bob-lib-1", delta: 2 }, "The Barrens gets 2 counters."],
    [{ type: "CountersChanged", cardId: "Bob-lib-1", delta: 0 }, null],
    [{ type: "PermanentCountersChanged", cardId: "Bob-lib-1", kind: "vandal", delta: 1 }, "The Barrens gets a vandal counter."],
    [{ type: "ActionContinued", actionId: "action-3", acting: "V1" }, "The action continues as if unblocked."],
    [{ type: "PressGranted", minion: "V1" }, "Nik Sikko gets an optional press."],
    [{ type: "CombatCancelled", acting: "V1", opposing: "W" }, "Nik Sikko and Casey Snyder don't enter combat."],
    [{ type: "VictoryPointLost", seat: "Bob" }, "Bob loses a victory point."],
    [{ type: "GameEnded", winner: "Bob" }, "Bob wins the game."],
    [{ type: "GameEnded", winner: null }, "The game ends with no winner."],
    [{ type: "PermanentUnlocked", cardId: "Bob-lib-1" }, "Bob unlocks The Barrens."],
    [{ type: "LeftTorpor", minion: "V1" }, "Alice's Nik Sikko leaves torpor."],
    [{ type: "CardRemovedFromGame", seat: "Bob", cardId: "Bob-lib-2", name: "Bonding" }, "Bonding is removed from the game."],
    [{ type: "ReferendumCancelled", actionId: "action-3", cardName: "Parity Shift" }, "The referendum with Parity Shift is cancelled."],
    [{ type: "ReferendumCancelled", actionId: "action-3", cardName: "" }, "The blood hunt referendum is cancelled."],
    [{ type: "MinionExpelled", minion: "V1" }, "Alice's Nik Sikko can't block, play reaction cards, or cast votes or ballots this turn."],
    [{ type: "EquipmentMoved", cardId: "Bob-lib-1", from: "W", to: "V1" }, "The Barrens moves from Bob's Casey Snyder to Alice's Nik Sikko."],
    [{ type: "DisciplineGained", minion: "V1", discipline: "pot" }, "Alice's Nik Sikko gains a level of Potence."],
    [{ type: "MinionRemovedFromGame", minion: "V1" }, "Alice's Nik Sikko is removed from the game."],
    [{ type: "RetainerLifeBurned", cardId: "Bob-lib-1", amount: 1 }, "The Barrens burns 1 life."],
    [{ type: "RetainerLifeGained", cardId: "Bob-lib-1", amount: 1 }, "The Barrens gains 1 life."],
    [{ type: "EdgeBurned", seat: "Bob" }, "Bob burns the Edge."],
    [{ type: "DiablerieCommitted", diablerist: "V1", victim: "W" }, "Alice's Nik Sikko commits diablerie on Bob's Casey Snyder."],
    [{ type: "BloodHuntCalled", diablerist: "V1" }, "A blood hunt is called on Alice's Nik Sikko."],
    [{ type: "StealthModified", actionId: "action-3", delta: 1, source: "leaveTorpor" }, "Stealth +1 (leaving torpor)."],
    [{ type: "PoolBurned", seat: "Bob", amount: 3 }, "Bob burns 3 pool."],
  ])("%j", (ev, text) => {
    expect(say(ev)).toBe(text);
  });
});
