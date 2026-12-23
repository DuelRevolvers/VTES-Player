/**
 * The search agent's CHOICE does not depend on anything its seat can't see
 * (docs/ai-value-function-design.md §4.7, §5.5).
 *
 * `information-boundary.test.ts` checks that no hidden card NAME reaches an
 * agent. It can't see a leak that has no name, and there was one: the
 * masked copy carries the real `rngState`, so a simulated coin flip landed
 * the way the real one was about to.
 *
 * At each decision of a real game this builds a second world that the seat
 * can't tell from the first, with other cards in the rivals' hands and
 * uncontrolled regions, other library and crypt orders, other ids on every
 * hidden card, and other dice, and asks two identical agents. They must
 * answer alike.
 *
 * THE ANSWER ALONE PROVES LITTLE. Measured: with the real dice put back,
 * or even with nothing masked at all, the choices still agreed at 1,800 of
 * 1,800 decisions, because few moves turn on a hidden fact. So it also
 * compares the COPY each agent searched, which does catch both.
 */

import { describe, expect, it } from "vitest";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import type { GameState, SeatId } from "../../src/engine/state.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent, type SearchOptions, type SearchWeights } from "../../src/ai/search.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { runTrace, threeSeatGame } from "../engine/fixtures.ts";
import { otherWorld, ScoredAgent } from "./hidden-worlds.ts";

const registry = buildHandlerRegistry();
const SEATS: SeatId[] = ["A", "B", "C", "D"];
// Four different decks, so that a rival's swapped hand is a real change.
const precons = supportedPrecons().filter((p) => p.playable);
const decks = SEATS.map((s, i) => {
  const p = precons[i % precons.length]!;
  return preconDeck(p.set, p.name, s)!;
});

const names = (cards: { name: string }[]): string => cards.map((c) => c.name).join("|");

/** Keeps the last copy it searched, so the test can read it. */
class Watched extends SearchAgent {
  world: GameState | null = null;
  override determinize(masked: GameState, seat: SeatId): GameState {
    this.world = super.determinize(masked, seat);
    return this.world;
  }
}

/** The leak put back: this agent simulates with the real dice. */
class SeesTheDice extends Watched {
  override determinize(masked: GameState, seat: SeatId): GameState {
    const world = super.determinize(masked, seat);
    world.rngState = masked.rngState;
    return world;
  }
}

/**
 * A searched copy as text.
 *
 * KNOWN GAP, left out by name: `redactFor` leaves `titleCity` and `path` on
 * a face-down vampire. That is the engine's to fix; when it is, drop them
 * from here.
 */
function readable(world: GameState): string {
  const known = { titleCity: undefined, path: undefined };
  const seats = world.seats.map((s) => ({
    ...s,
    crypt: s.crypt.map((c) => (c.name === "" ? { ...c, ...known } : c)),
    uncontrolled: s.uncontrolled.map((u) =>
      u.card.name === "" ? { ...u, card: { ...u.card, ...known } } : u,
    ),
  }));
  return JSON.stringify({ ...world, seats }, sortedKeys);
}

/** Two equal objects can be built in a different order. */
function sortedKeys(_: string, v: unknown): unknown {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
  return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));
}

interface Walk {
  searched: number;
  blocks: number;
  otherHands: number;
  otherLibraries: number;
  /** Where the two agents chose differently. */
  choices: string[];
  /** Where the two agents searched different copies. */
  copies: string[];
}

/** Play a real game, asking a twin agent the same question in the other
 *  world at every decision. */
function walk(
  Agent: new (o: SearchOptions) => Watched,
  mask: (state: GameState, seat: SeatId) => GameState,
  maxDecisions: number,
  weights: Partial<SearchWeights> = {},
): Walk {
  const engine = new VtesEngine(buildGame({ decks, seed: 19, maxTurns: 25 }), registry);
  const pair = Object.fromEntries(
    SEATS.map((s) => {
      const make = (): Watched => new Agent({ registry, seed: s.charCodeAt(0), weights });
      return [s, { here: make(), there: make() }];
    }),
  );
  const w: Walk = {
    searched: 0,
    blocks: 0,
    otherHands: 0,
    otherLibraries: 0,
    choices: [],
    copies: [],
  };
  for (let i = 0; i < maxDecisions; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const me = dp.seat;
    const at = `${i}: ${me} @ ${dp.window}`;
    const real = engine.state;
    const { state: twin, inOurIds } = otherWorld(real, me, i + 1);

    expect(twin.rngState).not.toBe(real.rngState);
    const inTwin = (id: SeatId) => twin.seats.find((s) => s.id === id)!;
    const rivals = real.seats.filter((s) => s.id !== me);
    if (rivals.some((s) => names(s.hand) !== names(inTwin(s.id).hand))) w.otherHands++;
    if (real.seats.some((s) => names(s.library) !== names(inTwin(s.id).library))) {
      w.otherLibraries++;
    }

    // A drawn pile shares no id with its twin. This seat's own library
    // holds no card it was shown, so it stands in for the rest.
    const ids = new Set(real.seats.find((s) => s.id === me)!.library.map((c) => c.id));
    expect(inTwin(me).library.some((c) => ids.has(c.id)), at).toBe(false);

    // The engine puts the same question in both.
    const dp2 = new VtesEngine(twin, registry).decision()!;
    expect(dp2.seat, at).toBe(me);
    expect(JSON.parse(inOurIds(JSON.stringify(dp2.options))), at).toEqual(dp.options);

    const { here, there } = pair[me]!;
    const before = here.simulationsRun;
    const a = here.decide(dp, dp.options, viewFor(real, me), mask(real, me));
    const b = there.decide(dp2, dp2.options, viewFor(twin, me), mask(twin, me));
    if (inOurIds(b) !== a) w.choices.push(at);
    // And they simulated alike, down to how each simulation ended.
    expect(there.counters, at).toEqual(here.counters);
    if (here.simulationsRun > before) {
      w.searched++;
      if (inOurIds(readable(there.world!)) !== readable(here.world!)) w.copies.push(at);
    }
    engine.choose(a);
  }
  for (const s of SEATS) w.blocks += pair[s]!.here.modelledBlocks;
  return w;
}

describe("two worlds this seat can't tell apart", () => {
  it.each([
    ["the defaults", {}],
    ["both simulation switches on", { finishActions: 1, modelBlocks: 1 }],
  ])("get the same search and the same choice, over a real game, on %s", (_, weights) => {
    const w = walk(Watched, redactFor, 600, weights);
    expect(w.choices).toEqual([]);
    expect(w.copies).toEqual([]);
    // The worlds really did differ, or agreeing means nothing.
    expect(w.searched).toBeGreaterThan(100);
    expect(w.otherHands).toBeGreaterThan(100);
    expect(w.otherLibraries).toBeGreaterThan(100);
    if (Object.keys(weights).length > 0) expect(w.blocks).toBeGreaterThan(0);
  }, 60_000);

  it("catches visible dice, and an unmasked state — the positive controls", () => {
    const seesDice = walk(SeesTheDice, redactFor, 60);
    expect(seesDice.searched).toBeGreaterThan(5);
    expect(seesDice.copies.length).toBe(seesDice.searched);

    // The dice are hidden here, so what it catches is the cards.
    const unmasked = walk(Watched, (state) => state, 60);
    expect(unmasked.searched).toBeGreaterThan(5);
    expect(unmasked.copies.length).toBe(unmasked.searched);
  });
});

/**
 * Every option's SCORE on tables of four different decks, with the default
 * weights, which beat the policy there by about 0.8 VP a seat. A lead that size is
 * worth suspecting, and a leak too small to change a choice still shows in
 * a score.
 *
 * The second world is the thorough one: rivals' cards are dealt among all
 * the rivals, every card id changes, and the hidden parts of both logs say
 * something else. The policy plays each game and the search is asked at
 * every `EVERY`th decision, so a short test still sees the whole game.
 *
 * KNOWN GAP, left out by name: `decided` on a vote. The engine works it out
 * from whether a rival's hand OR library still holds a political action,
 * which says something about a deck and nothing about a hand (owner,
 * question 16, December 5, 2026). It only prices blood tolls, and the policy
 * bot reads it as well.
 */
describe("every option's score, on mixed tables", () => {
  const EVERY = 11;

  const withoutDecided = (dp: DecisionPoint): DecisionPoint => ({
    ...dp,
    options: dp.options.map((o) => {
      if (o.kind !== "castVote") return o;
      const { decided: _known, ...rest } = o;
      return rest;
    }),
  });

  /** What the seat is handed, without the logs: their hidden parts differ. */
  const board = (masked: GameState, inOurIds = (text: string): string => text): string => {
    const bare = { ...masked, eventLog: [], commandLog: [], rngState: 0 };
    // Renamed first: `readable` sorts keys, and some keys are card ids.
    return readable(JSON.parse(inOurIds(JSON.stringify(bare))) as GameState);
  };

  /** A cheat: it searches the real state, and has rivals play their hands. */
  class ReadsHands extends ScoredAgent {
    constructor(opts: SearchOptions) {
      super(opts);
      type Settle = (sim: VtesEngine, dp: DecisionPoint, me: SeatId) => string | null;
      const inner = this as unknown as {
        settleChoice: Settle;
        prefer: (sim: VtesEngine, dp: DecisionPoint, options: LegalOption[]) => string | null;
      };
      const settle = inner.settleChoice;
      inner.settleChoice = (sim, dp, me) =>
        dp.seat === me ? settle.call(this, sim, dp, me) : inner.prefer(sim, dp, dp.options);
    }
  }

  function compare(
    table: string[],
    Agent: new (o: SearchOptions) => ScoredAgent,
    mask: (state: GameState, seat: SeatId) => GameState,
    /** Stop once this many decisions have come out different. */
    enough = Infinity,
  ) {
    const mixed = table.map((name, i) => {
      const p = precons.find((x) => x.name === name)!;
      return preconDeck(p.set, p.name, SEATS[i]!)!;
    });
    const engine = new VtesEngine(buildGame({ decks: mixed, seed: 7, maxTurns: 60 }), registry);
    const player = new HeuristicAgent({ seed: 7 });
    const seen = { asked: 0, simulated: 0, otherWorlds: 0, different: [] as string[] };
    for (let i = 0; seen.different.length < enough; i++) {
      const asked = engine.decision();
      if (!asked) break;
      const dp = withoutDecided(asked);
      const me = dp.seat;
      const real = engine.state;
      if (i % EVERY === 0 && dp.options.length > 1) {
        const at = `${i}: ${me} @ ${dp.window}`;
        const { state: twin, inOurIds } = otherWorld(real, me, i + 1, { thorough: true });
        const hands = (s: GameState): string =>
          s.seats.map((x) => (x.id === me ? "" : names(x.hand))).join("/");
        if (hands(twin) !== hands(real)) seen.otherWorlds++;
        const dp2 = withoutDecided(new VtesEngine(twin, registry).decision()!);
        expect(JSON.parse(inOurIds(JSON.stringify(dp2.options))), at).toEqual(dp.options);
        expect(board(redactFor(twin, me), inOurIds) === board(redactFor(real, me)), at).toBe(true);

        const opts = { registry, seed: i + 1 };
        const here = new Agent(opts);
        const there = new Agent(opts);
        const a = here.decide(dp, dp.options, viewFor(real, me), mask(real, me));
        const b = there.decide(dp2, dp2.options, viewFor(twin, me), mask(twin, me));
        const same =
          inOurIds(b) === a && inOurIds(there.sheet(dp2.options)) === here.sheet(dp.options);
        if (!same) seen.different.push(at);
        seen.asked++;
        seen.simulated += here.simulationsRun;
      }
      engine.choose(player.decide(dp, dp.options, viewFor(real, me)));
    }
    return seen;
  }

  const TABLES = [
    ["Hecata", "Toreador", "Brujah", "Nosferatu"],
    ["Malkavian", "Tremere", "Gangrel", "Lasombra"],
    ["Ventrue", "Ministry", "Ravnos", "Salubri"],
  ];

  it.each(TABLES)("is the same in both worlds: %s, %s, %s, %s", (...table) => {
    const seen = compare(table, ScoredAgent, redactFor);
    expect(seen.different).toEqual([]);
    expect(seen.asked).toBeGreaterThan(15);
    expect(seen.simulated).toBeGreaterThan(seen.asked);
    expect(seen.otherWorlds).toBe(seen.asked);
  }, 60_000);

  it("differs for an agent that reads the rivals' hands — the positive control", () => {
    const seen = compare(TABLES[1]!, ReadsHands, (state) => state, 1);
    expect(seen.different.length).toBe(1);
  }, 60_000);
});

describe("a coin flip", () => {
  /**
   * V1 is mid-bleed with Walk through Arcadia in hand: heads costs only the
   * card's 1 blood, tails burns 1 more. The weights make one blood worth
   * paying and two not, so the choice turns on the coin alone. With
   * `finishActions` it would play the card after passing too, and both
   * choices would hold the same flip.
   */
  function choose(Agent: new (o: SearchOptions) => SearchAgent, rngState: number): string {
    const state = threeSeatGame();
    const alice = state.seats[0]!;
    Object.assign(alice.minions[0]!, { blood: 5, clan: "Malkavian antitribu", disciplines: {} });
    alice.hand = [{ id: "arc", name: "Walk through Arcadia" }];
    const engine = new VtesEngine(state, registry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    // Set last, so that nothing before the choice can depend on it.
    engine.state.rngState = rngState;
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options.some((o) => o.id.startsWith("play:Walk through Arcadia"))).toBe(true);
    const weights = { fitted: 0, blood: 1000, hand: -1500, finishActions: 0 };
    const agent = new Agent({ registry, seed: 5, weights });
    const id = agent.decide(dp, dp.options, viewFor(engine.state, "Alice"), redactFor(engine.state, "Alice"));
    expect(agent.simulationsRun).toBeGreaterThan(1);
    expect(agent.simulationFailures).toBe(0);
    return id;
  }
  const rolls = Array.from({ length: 12 }, (_, i) => i + 1);

  it("changes the choice of an agent that can see the dice — the positive control", () => {
    expect(new Set(rolls.map((r) => choose(SeesTheDice, r))).size).toBe(2);
  });

  it("does not change this agent's choice", () => {
    expect(new Set(rolls.map((r) => choose(SearchAgent, r))).size).toBe(1);
  });
});

describe("the copy it searches", () => {
  it("hides the dice for a seat with no deck list too, and never touches the original", () => {
    const state = threeSeatGame();
    expect(state.seats[0]!.deckList).toBeUndefined();
    const masked = redactFor(state, "Alice");
    const before = JSON.stringify(masked);
    const world = new SearchAgent({ registry, seed: 5 }).determinize(masked, "Alice");
    expect(world).not.toBe(masked);
    expect(world.rngState).not.toBe(masked.rngState);
    expect(JSON.stringify(masked)).toBe(before);
    // Nothing else changed.
    expect({ ...world, rngState: masked.rngState }).toEqual(masked);
  });
});
