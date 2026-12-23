/**
 * The position as named numbers, and the regression that prices them
 * (docs/ai-value-function-design.md §5.9).
 */

import { describe, expect, it } from "vitest";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { GameState, PermanentInPlay, SeatId } from "../../src/engine/state.ts";
import { FEATURES, features, type Features } from "../../src/ai/features.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { DEFAULT_SEARCH_WEIGHTS, SearchAgent, type SearchWeights } from "../../src/ai/search.ts";
import fit from "../../config/search-weights.json" with { type: "json" };
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame } from "../../src/ui/decks.ts";
import {
  deckBuilder,
  handWeights,
  meanSquaredError,
  moments,
  planGames,
  play,
  pool,
  rescale,
  ridge,
} from "../../scripts/fit-search-weights.mts";
import { makeAlly, makeMinion, threeSeatGame } from "../engine/fixtures.ts";

const registry = buildHandlerRegistry();

/** Four seats, Alice to Dave, with every feature of Alice's above zero. */
function table(): GameState {
  const state = threeSeatGame();
  const [alice, bob, carol] = state.seats as [GameState["seats"][0], GameState["seats"][0], GameState["seats"][0]];
  state.seats.push({ ...structuredClone(carol), id: "Dave", pool: 13, minions: [] });
  const card = (id: string): PermanentInPlay => ({ card: { id, name: id } }) as PermanentInPlay;

  Object.assign(alice, { pool: 11, victoryPoints: 1, permanents: [card("p1"), card("p2")] });
  alice.minions = [
    makeMinion("A1", "Alice", { capacity: 6, blood: 4, attached: [card("e1")] }),
    makeMinion("A2", "Alice", { capacity: 3, blood: 1, locked: true }),
    makeAlly("A3", "Alice", 2),
    // In torpor: none of it counts.
    makeMinion("A4", "Alice", { capacity: 9, blood: 7, inTorpor: true, attached: [card("e2")] }),
  ];
  alice.uncontrolled = [
    { card: makeMinion("U1", "Alice"), counters: 3 },
    { card: makeMinion("U2", "Alice"), counters: 2 },
  ];
  alice.contested = [{ card: { id: "x1", name: "x1" } }];
  alice.hand = [1, 2, 3].map((i) => ({ id: `h${i}`, name: "Conditioning" }));
  state.edge = "Alice";

  bob.pool = 5;
  bob.minions = [
    makeMinion("B1", "Bob", { capacity: 4, locked: true }),
    makeMinion("B2", "Bob", { capacity: 8, inTorpor: true }),
  ];
  carol.pool = 20;
  carol.minions = [makeMinion("C1", "Carol", { capacity: 7 })];
  state.seats[3]!.minions = [makeMinion("D1", "Dave", { capacity: 10 })];
  return state;
}

describe("the features of a hand-made position", () => {
  it("counts what the table shows, for the seat that asks", () => {
    const expected: Features = {
      victoryPoints: 1,
      poolLow: 8,
      poolHigh: 3,
      preyPoolLow: 5,
      preyPoolHigh: 0,
      predatorPool: 13,
      capacity: 11,
      unlockedCapacity: 8,
      blood: 7,
      uncontrolled: 5,
      hand: 3,
      cardsInPlay: 3,
      contested: 1,
      edge: 1,
      preyCapacity: 4,
      predatorCapacity: 10,
      othersCapacity: 7,
      seatsLeft: 4,
      ousted: 0,
    };
    expect(features(table(), "Alice")).toEqual(expected);
    // Another seat's answer is its own: Bob's prey is Carol.
    expect(features(table(), "Bob")).toMatchObject({
      poolLow: 5, poolHigh: 0, preyPoolLow: 8, preyPoolHigh: 12, predatorPool: 11,
      capacity: 4, unlockedCapacity: 0, edge: 0, preyCapacity: 7, predatorCapacity: 11, othersCapacity: 10,
    });
  });

  it("walks past an ousted seat, and counts nothing it left behind", () => {
    const state = table();
    state.seats[1]!.ousted = true;
    expect(features(state, "Alice")).toMatchObject({
      seatsLeft: 3, preyPoolLow: 8, preyPoolHigh: 12, preyCapacity: 7, predatorCapacity: 10, othersCapacity: 0,
    });
    expect(features(state, "Bob")).toMatchObject({ ousted: 1, preyPoolLow: 0, predatorPool: 0 });
  });

  it("counts the last rival as the prey, and not again as the predator", () => {
    const state = table();
    state.seats[1]!.ousted = true;
    state.seats[2]!.ousted = true;
    expect(features(state, "Alice")).toMatchObject({
      seatsLeft: 2, preyPoolLow: 8, preyPoolHigh: 5, preyCapacity: 10, predatorPool: 0, predatorCapacity: 0,
    });
  });
});

const SEATS: SeatId[] = ["A", "B", "C", "D"];

/** Real positions, from a policy game of four different decks. */
function positions(every: number): { state: GameState; seat: SeatId }[] {
  const decks = ["Hecata", "Toreador", "Brujah", "Nosferatu"].map((name, i) => {
    const p = supportedPrecons().find((x) => x.playable && x.name === name)!;
    return preconDeck(p.set, p.name, SEATS[i]!)!;
  });
  const engine = new VtesEngine(buildGame({ decks, seed: 7, maxTurns: 60 }), registry);
  const agent = new HeuristicAgent({ seed: 7 });
  const out: { state: GameState; seat: SeatId }[] = [];
  for (let i = 0; i < 20_000; i++) {
    const dp = engine.decision();
    if (!dp) return out;
    if (i % every === 0) {
      const state = structuredClone(engine.state);
      for (const seat of SEATS) out.push({ state, seat });
    }
    engine.choose(agent.decide(dp, dp.options, viewFor(engine.state, dp.seat)));
  }
  throw new Error("the game never ended");
}

/** The same table to `seat`, with every card it can't see replaced. */
function otherWorld(state: GameState, seat: SeatId): GameState {
  const out = structuredClone(state);
  out.rngState = (out.rngState + 12345) >>> 0;
  const vampire = (id: string) =>
    makeMinion(id, seat, { name: "Someone Else", capacity: 11, blood: 9, clan: "Nobody" });
  for (const s of out.seats) {
    s.library = s.library.map((_, i) => ({ id: `other-lib-${i}`, name: "Something Else" }));
    s.crypt = s.crypt.map((_, i) => vampire(`other-crypt-${i}`));
    if (s.id === seat) continue;
    delete s.deckList;
    s.hand = s.hand.map((_, i) => ({ id: `other-hand-${i}`, name: "Something Else" }));
    s.uncontrolled = s.uncontrolled.map((u, i) => ({ ...u, card: vampire(`other-${s.id}-${i}`) }));
  }
  return out;
}

describe("over a real game", () => {
  const sample = positions(25);

  it("reads nothing hidden: other worlds and the masked copy give the same numbers", () => {
    expect(sample.length).toBeGreaterThan(80);
    /** What a leak would look like: capacities in a rival's face-down region. */
    const leaky = (state: GameState, seat: SeatId): number =>
      state.seats.filter((s) => s.id !== seat)
        .reduce((n, s) => n + s.uncontrolled.reduce((k, u) => k + u.card.capacity, 0), 0);
    let caught = 0;
    for (const { state, seat } of sample) {
      const here = features(state, seat);
      const twin = otherWorld(state, seat);
      expect(features(twin, seat)).toEqual(here);
      expect(features(redactFor(state, seat), seat)).toEqual(here);
      if (leaky(twin, seat) !== leaky(state, seat)) caught++;
    }
    // The worlds really did differ, or agreeing means nothing.
    expect(caught).toBeGreaterThan(sample.length / 2);
  });

  it("holds everything `evaluate` counts today, so its weights carry over exactly", () => {
    // Every weight apart, so that no two terms can stand in for each other.
    // But for `contestedTitle`, which came after the fit and is no feature.
    const weights: SearchWeights = {
      ...DEFAULT_SEARCH_WEIGHTS,
      fitted: 0,
      contested: 7,
      inPlay: 1.7,
      contestedTitle: 0,
    };
    const agent = new SearchAgent({ registry, weights }) as unknown as {
      evaluate(state: GameState, me: SeatId): number;
    };
    const byHand = handWeights(weights);
    const cases = [...sample, { state: table(), seat: "Alice" }];
    for (const { state, seat } of cases) {
      const f = features(state, seat);
      const total = FEATURES.reduce((n, name) => n + byHand[name] * f[name], 0);
      expect(total).toBeCloseTo(agent.evaluate(state, seat), 6);
    }
    expect(cases.some((c) => features(c.state, c.seat).ousted === 1)).toBe(true);
  });

  it("is what `fitted` prices, but for a victory point and an oust, and 0 turns it off", () => {
    const evaluate = (fitted: number, state: GameState, seat: SeatId): number =>
      (new SearchAgent({ registry, weights: { fitted } }) as unknown as {
        evaluate(state: GameState, me: SeatId): number;
      }).evaluate(state, seat);
    const { victoryPoints, ousted } = DEFAULT_SEARCH_WEIGHTS;
    const byHand = handWeights();
    let apart = 0;
    for (const { state, seat } of [...sample, { state: table(), seat: "Alice" }]) {
      const f = features(state, seat);
      const { victoryPoints: _replaced, ...weights } = fit.weights;
      const more = Object.entries(weights).reduce(
        (n, [name, w]) => n + w * f[name as keyof typeof f],
        fit.intercept,
      );
      const total =
        f.victoryPoints * victoryPoints +
        (f.ousted ? ousted : fit.policyUnitsPerVictoryPoint * more);
      expect(evaluate(1, state, seat)).toBeCloseTo(total, 6);
      const hand = FEATURES.reduce((n, name) => n + byHand[name] * f[name], 0);
      if (Math.abs(evaluate(0, state, seat) - hand) < 1e-6 && Math.abs(total - hand) > 1) apart++;
    }
    expect(apart).toBeGreaterThan(sample.length / 2);
  });
});

describe("the recorder", () => {
  it("gives each row its own seat's final score, though the deal turns the table", () => {
    const decksFor = deckBuilder();
    const plans = planGames(2000, 20001).filter((p) => p.search.length === 0).slice(0, 4);
    /** Rows whose seat would end below the score it already had. */
    let wrong = 0;
    let wrongByPlace = 0;
    let turned = 0;
    for (const plan of plans) {
      const game = play(plan, registry, decksFor);
      expect(game.error).toBeUndefined();
      const order = buildGame({ decks: decksFor(plan.table), seed: plan.seed, maxTurns: 60 }).seats;
      if (order[0]!.id !== "A") turned++;
      for (const r of game.rows) {
        const place = order.findIndex((s) => s.id === SEATS[r.seat]);
        if (game.victoryPoints[r.seat]! < r.x[0]!) wrong++;
        if (game.victoryPoints[place]! < r.x[0]!) wrongByPlace++;
      }
    }
    expect(FEATURES[0]).toBe("victoryPoints");
    expect(wrong).toBe(0);
    // The mistake this pins was made once: a seat's place read as its letter.
    expect(turned).toBeGreaterThan(0);
    expect(wrongByPlace).toBeGreaterThan(0);
  }, 60_000);

  it("plans distinct deals, and holds out the same share of every table and kind", () => {
    const plans = planGames(2000, 20001);
    expect(new Set(plans.map((p) => p.seed)).size).toBe(plans.length);
    for (const table of new Set(plans.map((p) => p.table))) {
      for (const search of [false, true]) {
        const mine = plans.filter((p) => p.table === table && p.search.length > 0 === search);
        const held = mine.filter((p) => p.heldOut).length / mine.length;
        expect(held).toBeGreaterThan(0.28);
        expect(held).toBeLessThan(0.32);
      }
    }
  });
});

describe("the regression", () => {
  const TRUE = { intercept: 0.4, weights: [0.05, -0.3, 0, 2] };
  /** Two features that move together, one that is noise to `y`, and one on a
   *  far smaller scale. */
  function madeUp(rows: number, noise: number, seed: number): { xs: number[][]; ys: number[] } {
    let s = seed;
    const roll = (): number => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000 - 0.5;
    const xs = Array.from({ length: rows }, () => {
      const a = roll() * 30;
      return [a, a / 5 + roll() * 4, roll() * 10, roll() * 0.2];
    });
    const ys = xs.map(
      (x) => TRUE.intercept + x.reduce((n, v, i) => n + v * TRUE.weights[i]!, 0) + roll() * noise,
    );
    return { xs, ys };
  }

  it("recovers known weights, from chunks as from the whole", () => {
    const { xs, ys } = madeUp(4000, 1, 3);
    const parts = [0, 1, 2, 3].map((k) =>
      moments(xs.filter((_, i) => i % 4 === k), ys.filter((_, i) => i % 4 === k), 4),
    );
    const line = ridge(pool(parts), 0);
    expect(line.intercept).toBeCloseTo(TRUE.intercept, 1);
    TRUE.weights.forEach((w, i) => expect(Math.abs(line.weights[i]! - w)).toBeLessThan(i === 3 ? 0.3 : 0.02));

    const exact = madeUp(200, 0, 5);
    const m = moments(exact.xs, exact.ys, 4);
    ridge(m, 0).weights.forEach((w, i) => expect(w).toBeCloseTo(TRUE.weights[i]!, 6));
    expect(meanSquaredError(m, ridge(m, 0))).toBeCloseTo(0, 8);
  });

  it("shrinks with lambda, and gives a feature that never varies no weight", () => {
    const { xs, ys } = madeUp(500, 1, 9);
    const m = moments(xs.map((x) => [...x, 3]), ys, 5);
    const size = (lambda: number): number =>
      ridge(m, lambda).weights.reduce((n, w) => n + w * w, 0);
    expect(size(1)).toBeLessThan(size(0));
    expect(ridge(m, 0).weights[4]).toBe(0);
    expect(ridge(m, 0, [true, false, true, true, true]).weights[1]).toBe(0);
  });

  it("finds the best single factor, and an error that matches the sum by hand", () => {
    const { xs, ys } = madeUp(500, 1, 11);
    const m = moments(xs, ys, 4);
    const line = rescale(m, TRUE.weights.map((w) => w * 50));
    expect(line.factor).toBeCloseTo(0.02, 3);
    const byHand = xs.reduce((n, x, row) => {
      const guess = x.reduce((g, v, i) => g + v * line.weights[i]!, line.intercept);
      return n + (ys[row]! - guess) ** 2;
    }, 0) / xs.length;
    expect(meanSquaredError(m, line)).toBeCloseTo(byHand, 8);
    // A known share taken out first: y - x0 = the same line without it.
    const less = rescale(m, [0, -0.3, 0, 2], [0.05, 0, 0, 0]);
    expect(less.factor).toBeCloseTo(1, 1);
    expect(less.weights[0]).toBeCloseTo(0.05, 6);
  });
});
