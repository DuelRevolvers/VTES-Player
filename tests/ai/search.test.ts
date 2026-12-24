/**
 * AI v2 — the search agent (docs/ai-v2-design.md).
 *
 * How WELL it plays is the bench's to say
 * (docs/ai-value-function-design.md §9). These tests are about the rest:
 * that it plays legally, that it searches only what a player may see, that it
 * cannot disturb the real game, and — the control that makes the rest
 * meaningful — that with the lookahead turned off it reproduces the
 * policy, so any difference measured is the lookahead and not the
 * plumbing.
 */

import { describe, expect, it } from "vitest";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import type { GameState, HandCardDef, SeatId } from "../../src/engine/state.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { DEFAULT_SEARCH_WEIGHTS, SearchAgent, type SearchWeights } from "../../src/ai/search.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { makeMinion, runTrace, threeSeatGame } from "../engine/fixtures.ts";

const registry = buildHandlerRegistry();
const SEATS: SeatId[] = ["A", "B", "C", "D"];
const precon = supportedPrecons().filter((p) => p.playable)[0]!;
const decks = SEATS.map((s) => preconDeck(precon.set, precon.name, s)!);
const game = (seed = 3) => new VtesEngine(buildGame({ decks, seed, maxTurns: 25 }), registry);

describe("the search agent", () => {
  it("plays a whole game, only ever answering with an offered option", () => {
    const engine = game();
    const agents: Record<SeatId, SearchAgent> = {};
    for (const s of SEATS) agents[s] = new SearchAgent({ registry, seed: s.charCodeAt(0) });
    let decisions = 0;
    for (let i = 0; i < 1200; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const id = agents[dp.seat]!.decide(
        dp,
        dp.options,
        viewFor(engine.state, dp.seat),
        redactFor(engine.state, dp.seat),
      );
      // The legal-move generator is the single source of legality
      // (principle 4); the agent never reasons about what is allowed.
      expect(dp.options.some((o) => o.id === id)).toBe(true);
      engine.choose(id);
      decisions++;
    }
    expect(decisions).toBeGreaterThan(150);
    // Every simulation it ran actually ran: a search that silently fails
    // and falls back everywhere would pass every other test in this file.
    const total = SEATS.reduce((n, s) => n + agents[s]!.simulationsRun, 0);
    const failed = SEATS.reduce((n, s) => n + agents[s]!.simulationFailures, 0);
    expect(total).toBeGreaterThan(100);
    expect(failed).toBe(0);
  });

  it("does not disturb the game it is searching", () => {
    // It clones. If it did not, searching would BE playing — every
    // candidate move would land on the real table.
    const engine = game(5);
    const agent = new SearchAgent({ registry, seed: 1 });
    const dp = engine.decision()!;
    const masked = redactFor(engine.state, dp.seat);
    const beforeReal = JSON.stringify(engine.state);
    const beforeMasked = JSON.stringify(masked);
    agent.decide(dp, dp.options, viewFor(engine.state, dp.seat), masked);
    expect(JSON.stringify(engine.state)).toBe(beforeReal);
    expect(JSON.stringify(masked)).toBe(beforeMasked);
  });

  it("falls back to the policy when it is given no state to search", () => {
    // A transport that does not supply the masked state must still get a
    // legal answer, not a crash.
    const engine = game(7);
    const dp = engine.decision()!;
    const view = viewFor(engine.state, dp.seat);
    const search = new SearchAgent({ registry, seed: 11 }).decide(dp, dp.options, view);
    const policy = new HeuristicAgent({ seed: 11 }).decide(dp, dp.options, view);
    expect(search).toBe(policy);
  });

  it.each([
    ["the defaults", {}],
    ["both simulation switches on", { finishActions: 1, modelBlocks: 1 }],
  ])("with the lookahead off, it IS the policy — the control, on %s", (_, weights) => {
    // THE ASSERTION THAT MAKES THE MEASUREMENTS MEAN ANYTHING. If this
    // drifts, a bench result attributed to the lookahead is really about
    // candidate ordering or the option cap.
    const engine = game(9);
    const search = new SearchAgent({ registry, seed: 4, weights: { ...weights, lookahead: 0 } });
    const policy = new HeuristicAgent({ seed: 4 });
    let checked = 0;
    for (let i = 0; i < 400; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const view = viewFor(engine.state, dp.seat);
      const masked = redactFor(engine.state, dp.seat);
      const a = search.decide(dp, dp.options, view, masked);
      const b = policy.decide(dp, dp.options, view);
      expect(a).toBe(b);
      if (dp.options.length > 1) checked++;
      engine.choose(b);
    }
    // Not vacuous: there really were choices where the two could differ.
    expect(checked).toBeGreaterThan(40);
  });

  it("leaves the influence phase to the policy when `searchInfluence` is 0", () => {
    const engine = game(3);
    const driver = new HeuristicAgent({ seed: 3 });
    /** Decisions seen with this kind on offer, so neither can be missing. */
    const seen: Record<string, number> = { transferToVampire: 0, influenceOut: 0, elsewhere: 0 };
    for (let i = 0; i < 600; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const view = viewFor(engine.state, dp.seat);
      const has = (kind: string): boolean => dp.options.some((o) => o.kind === kind);
      const influence = has("transferToVampire") || has("influenceOut");
      // Every influence decision, and a few of the others as the control
      // that the switch is about influence and not about searching.
      if (influence || (dp.options.length > 1 && seen["elsewhere"]! < 10)) {
        const masked = redactFor(engine.state, dp.seat);
        const off = new SearchAgent({ registry, seed: 6, weights: { searchInfluence: 0 } });
        const on = new SearchAgent({ registry, seed: 6, weights: { searchInfluence: 1 } });
        const chosen = off.decide(dp, dp.options, view, masked);
        on.decide(dp, dp.options, view, masked);
        expect(on.simulationsRun, dp.window).toBeGreaterThan(0);
        if (influence) {
          expect(dp.window).toBe("turn.influence");
          expect(off.simulationsRun).toBe(0);
          expect(off.tally).toEqual({});
          expect(chosen).toBe(new HeuristicAgent({ seed: 6 }).decide(dp, dp.options, view));
          if (has("transferToVampire")) seen["transferToVampire"]!++;
          if (has("influenceOut")) seen["influenceOut"]!++;
        } else if (dp.window !== "turn.influence") {
          expect(off.simulationsRun, dp.window).toBeGreaterThan(0);
          seen["elsewhere"]!++;
        }
      }
      engine.choose(driver.decide(dp, dp.options, view));
    }
    expect(seen["transferToVampire"]).toBeGreaterThan(0);
    expect(seen["influenceOut"]).toBeGreaterThan(0);
    expect(seen["elsewhere"]).toBe(10);
  });

  it("runs the setup that beat the policy by default, and nothing unproven", () => {
    expect(DEFAULT_SEARCH_WEIGHTS).toMatchObject({
      searchInfluence: 1,
      finishActions: 1,
      contested: 4,
      modelBlocks: 0,
      inPlay: 0,
      fitted: 1,
    });
  });

  it("plays a simulated fight out past the first strike with `finishActions`", () => {
    // Alice's V1 bleeds Bob for 1, and Bob decides whether to block. A
    // fight costs the blocker blood, priced here far above the pool, so
    // Bob declines as soon as he can see how the fight goes.
    const ask = (finishActions: number): { chosen: string; agent: SearchAgent } => {
      const state = threeSeatGame();
      state.seats[1]!.hand = [];
      const engine = new VtesEngine(state, registry);
      runTrace(engine, [
        ["Alice", "bleed:V1"],
        ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
        ["Alice", "pass"],
      ]);
      const dp = engine.decision()!;
      expect(dp.seat).toBe("Bob");
      expect(dp.options.map((o) => o.kind)).toEqual(["pass", "declareBlock", "declareBlock"]);
      const agent = new SearchAgent({ registry, seed: 2, weights: { fitted: 0, blood: 50, finishActions } });
      const chosen = agent.decide(dp, dp.options, viewFor(state, "Bob"), redactFor(state, "Bob"));
      return { chosen, agent };
    };
    const off = ask(0);
    expect(off.agent.counters["stoppedAtStrike"]).toBe(2);
    expect(off.chosen).toMatch(/^block:/);

    const on = ask(1);
    expect(on.agent.counters["stoppedAtStrike"]).toBe(0);
    expect(on.agent.counters["resolved"]).toBe(3);
    expect(on.chosen).toBe("pass");
  });

  it("says how every simulation ended, and leaves none half done with the switches on", () => {
    const play = (weights: Partial<SearchWeights>): Record<string, number> => {
      const engine = game(3);
      const agents = SEATS.map((_, i) => new SearchAgent({ registry, seed: i + 1, weights }));
      for (let i = 0; i < 500; i++) {
        const dp = engine.decision();
        if (!dp) break;
        const agent = agents[SEATS.indexOf(dp.seat)]!;
        const view = viewFor(engine.state, dp.seat);
        engine.choose(agent.decide(dp, dp.options, view, redactFor(engine.state, dp.seat)));
      }
      const sum: Record<string, number> = {};
      for (const a of agents) {
        const { modelledVotes, modelledBlocks, workLimit: _decisions, ...endings } = a.counters;
        expect(Object.values(endings).reduce((x, y) => x + y, 0)).toBe(a.simulationsRun);
        expect(modelledVotes).toBe(a.modelledVotes);
        expect(modelledBlocks).toBe(a.modelledBlocks);
        expect(a.simulationFailures).toBe(0);
        for (const [k, n] of Object.entries(a.counters)) sum[k] = (sum[k] ?? 0) + n;
      }
      return sum;
    };
    // The control: with the switches off the search does stop at strikes, and
    // models no block.
    const off = play({ finishActions: 0, modelBlocks: 0 });
    expect(off["stoppedAtStrike"]).toBeGreaterThan(0);
    expect(off["modelledBlocks"]).toBe(0);

    const on = play({ finishActions: 1, modelBlocks: 1 });
    expect(on["resolved"]).toBeGreaterThan(100);
    expect(on["modelledBlocks"]).toBeGreaterThan(0);
    expect(on["stoppedAtStrike"]).toBe(0);
    expect(on["stoppedAtMyChoice"]).toBe(0);
    expect(on["stoppedAtRivalChoice"]).toBe(0);
  }, 60_000);

  it("tallies what it searched and what it overruled", () => {
    // Counted here a second time from the outside, with a twin policy on
    // the same seed standing in for the one inside the agent.
    const engine = game(3);
    const agent = new SearchAgent({ registry, seed: 8 });
    const twin = new HeuristicAgent({ seed: 8 });
    const tally: Record<string, { decisions: number; overruled: number }> = {};
    const overrules: Record<string, number> = {};
    let overruled = 0;
    for (let i = 0; i < 400; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const view = viewFor(engine.state, dp.seat);
      const before = agent.simulationsRun;
      const chosen = agent.decide(dp, dp.options, view, redactFor(engine.state, dp.seat));
      const own = twin.decide(dp, dp.options, view);
      const kind = (id: string): string => dp.options.find((o) => o.id === id)!.kind;
      if (agent.simulationsRun > before) {
        const row = (tally[kind(own)] ??= { decisions: 0, overruled: 0 });
        row.decisions++;
        if (chosen !== own) {
          row.overruled++;
          overruled++;
          const key = `${kind(own)}->${kind(chosen)}`;
          overrules[key] = (overrules[key] ?? 0) + 1;
        }
      }
      engine.choose(chosen);
    }
    expect(agent.tally).toEqual(tally);
    expect(agent.overrules).toEqual(overrules);
    // Not vacuous: it both agreed and disagreed with the policy.
    const decisions = Object.values(tally).reduce((n, r) => n + r.decisions, 0);
    expect(overruled).toBeGreaterThan(0);
    expect(decisions).toBeGreaterThan(overruled);
  });

  it("fills its OWN library from its deck list, and nobody else's", () => {
    // Owner ruling, 2026-09-06: the AI knows what is in its own deck. A
    // simulated draw should therefore produce a card it might really
    // draw, not the blank the masking leaves behind.
    const engine = game(13);
    const agent = new SearchAgent({ registry, seed: 2 });
    const me = SEATS[0]!;
    const masked = redactFor(engine.state, me);
    const world = agent.determinize(masked, me);

    const mine = world.seats.find((s) => s.id === me)!;
    expect(mine.library.length).toBeGreaterThan(30);
    // Every card in MY library now has a real name…
    for (const c of mine.library) expect(c.name).not.toBe("");
    // …and each is really in my deck, not invented.
    const deck = new Set(mine.deckList!.library);
    for (const c of mine.library) expect(deck.has(c.name)).toBe(true);

    // Nobody else's is touched: deck lists are private, so an opponent's
    // library is exactly what this agent may NOT guess at.
    for (const s of world.seats) {
      if (s.id === me) continue;
      for (const c of s.library) expect(c.name).toBe("");
    }
  });

  it("does not deal itself a card it has already played", () => {
    // The remainder is the deck minus what the owner can see has left it.
    // Without that subtraction the simulation would happily draw a copy
    // of a unique card sitting in front of them.
    const engine = game(17);
    const agent = new SearchAgent({ registry, seed: 5 });
    const me = SEATS[0]!;
    // Play the game on a little so there is a hand and an ash heap.
    const policy = new HeuristicAgent({ seed: 5 });
    for (let i = 0; i < 300; i++) {
      const dp = engine.decision();
      if (!dp) break;
      engine.choose(policy.decide(dp, dp.options, viewFor(engine.state, dp.seat)));
    }
    const masked = redactFor(engine.state, me);
    const mine0 = masked.seats.find((s) => s.id === me)!;
    const world = agent.determinize(masked, me);
    const mine = world.seats.find((s) => s.id === me)!;

    const count = (names: string[]): Map<string, number> => {
      const m = new Map<string, number>();
      for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
      return m;
    };
    const deck = count(mine.deckList!.library);
    // A burned vampire is in the ash heap too, and never was in the library.
    const crypt = new Set(mine.deckList!.crypt);
    const held = count([
      ...mine.library.map((c) => c.name),
      ...mine0.hand.map((c) => c.name),
      ...(mine0.ashHeap ?? []).map((c) => c.name).filter((n) => !crypt.has(n)),
    ]);
    for (const [name, n] of held) {
      expect(n, `more copies of ${name} than the deck holds`).toBeLessThanOrEqual(
        deck.get(name) ?? 0,
      );
    }
    // Not vacuous: cards really had left the library by this point.
    expect(mine0.hand.length + (mine0.ashHeap ?? []).length).toBeGreaterThan(5);
  });

  it("searches ONLY the masked state, so it cannot see a hidden card", () => {
    // The owner's ruling of 2026-09-06. `redactFor` is the boundary and
    // this agent is handed its output — the same object multiplayer sends
    // a remote player — so the check is that what it receives carries no
    // opponent's hand.
    const engine = game(11);
    const dp = engine.decision()!;
    const masked = redactFor(engine.state, dp.seat);
    const others = engine.state.seats.filter((s) => s.id !== dp.seat);
    const json = JSON.stringify(masked);
    let hidden = 0;
    for (const s of others) {
      for (const c of s.hand) {
        hidden++;
        expect(json).not.toContain(`"name":"${c.name}","id":"${c.id}"`);
        // The instance is present (a face-down card occupies a position)
        // but nameless — which is the whole design of FACE_DOWN.
        const masked1 = masked.seats.find((x) => x.id === s.id)!.hand.find((x) => x.id === c.id);
        expect(masked1?.name).toBe("");
      }
    }
    expect(hidden).toBeGreaterThan(10);
  });

  /** What the search picks at the next decision of a built position. */
  const pick = (state: GameState, weights: Partial<SearchWeights> = {}): string => {
    const dp = new VtesEngine(state, registry).decision()!;
    const agent = new SearchAgent({ registry, seed: 3, weights });
    const view = viewFor(state, dp.seat);
    return agent.decide(dp, dp.options, view, redactFor(state, dp.seat));
  };

  /** The fixture's turn frame, to move it to another phase. */
  const turn = (state: GameState) => {
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    return tf;
  };

  const library = (id: string) => ({
    card: { id, name: "Elder Library" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
  });

  it("pays to keep a contest only when a contested card is worth something", () => {
    const contest = (contested?: number): string => {
      const state = threeSeatGame();
      state.seats[0]!.permanents.push(library("a1"));
      state.seats[1]!.permanents.push(library("b1"));
      const tf = turn(state);
      tf.phase = "unlock";
      tf.unlockDone = false;
      tf.edgeDone = false;
      tf.unlockAbilitiesDone = false;
      return pick(state, contested === undefined ? {} : { fitted: 0, contested });
    };
    expect(contest(0)).toMatch(/:yield$/);
    expect(contest(4)).toMatch(/:pay$/);
    // The fitted weights price one too.
    expect(contest()).toMatch(/:pay$/);
  });

  describe("a contested title, which costs the vampire blood", () => {
    /** V1 and Bob's W both claim to be prince of one city. With `twin`,
     *  Alice's V9 claims it too, and with "alone" W does not. */
    const contest = (
      blood: number,
      surcharge = 0,
      weights: Partial<SearchWeights> = {},
      twin?: "with W" | "alone",
    ): string => {
      const state = threeSeatGame();
      const [v1, w] = [state.seats[0]!.minions[0]!, state.seats[1]!.minions[0]!];
      const claimants = twin === "alone" ? [v1] : [v1, w];
      if (twin) {
        const v9 = makeMinion("V9", "Alice", { capacity: 6, blood: 5 });
        state.seats[0]!.minions.push(v9);
        claimants.push(v9);
      }
      for (const m of claimants) m.titleContest = { title: "prince", city: "Mannheim" };
      v1.blood = blood;
      if (surcharge > 0) {
        v1.attached.push({ ...library("vas"), statics: { contestSurchargeUnlessEdge: surcharge } });
      }
      const tf = turn(state);
      Object.assign(tf, { phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false });
      const dp = new VtesEngine(state, registry).decision()!;
      expect(dp.options.map((o) => o.id)).toEqual([
        "choice:contest:V1:contest:pay",
        "choice:contest:V1:contest:yield",
      ]);
      // The policy flips a coin, so ask bots whose coins fall both ways.
      const picks = new Set<string>();
      const coins = new Set<string>();
      for (let seed = 1; seed <= 8; seed++) {
        const view = viewFor(state, "Alice");
        coins.add(new HeuristicAgent({ seed }).decide(dp, dp.options, view));
        // The fitted weights have no price for a title.
        const agent = new SearchAgent({ registry, seed, weights: { fitted: 0, ...weights } });
        picks.add(agent.decide(dp, dp.options, view, redactFor(state, "Alice")));
        // Its sentences are about a contested card, so there is none.
        expect(agent.explain()).toBeNull();
      }
      expect(coins.size).toBe(2);
      expect(picks.size).toBe(1);
      return [...picks][0]!.split(":").at(-1)!;
    };

    it("is paid for while that leaves the vampire some blood", () => {
      expect(contest(2)).toBe("pay");
      expect(contest(5)).toBe("pay");
      // Vasily's price is 2.
      expect(contest(3, 1)).toBe("pay");
      // The control: worth nothing, it is always yielded.
      expect(contest(5, 0, { contestedTitle: 0 })).toBe("yield");
    });

    it("is yielded rather than paid for with the last blood", () => {
      expect(contest(1)).toBe("yield");
      expect(contest(2, 1)).toBe("yield");
    });

    it("is yielded when another vampire of its own can hold it", () => {
      // Yielding gives V9 the title.
      expect(contest(5, 0, {}, "alone")).toBe("yield");
      // V9 goes on contesting it with W, so V1's blood buys nothing more.
      expect(contest(5, 0, {}, "with W")).toBe("yield");
    });
  });

  it("plays a permanent that costs pool only when a card in play is worth something", () => {
    const master = (inPlay: number): string => {
      const state = threeSeatGame();
      state.seats[0]!.hand = [{ id: "e1", name: "Elder Library" }];
      const tf = turn(state);
      tf.phase = "master";
      tf.masterActionsLeft = 1;
      // Cards in hand priced at nothing, so only the pool and the card count.
      return pick(state, { fitted: 0, inPlay, hand: 0 });
    };
    expect(master(0)).toBe("pass");
    expect(master(4)).toMatch(/^play:Elder Library:/);
  });

  it("brings a finished vampire of capacity 9 into play on the default weights", () => {
    const state = threeSeatGame();
    state.seats[0]!.uncontrolled = [
      { card: makeMinion("big", "Alice", { capacity: 9, blood: 0 }), counters: 9 },
    ];
    const tf = turn(state);
    tf.phase = "influence";
    tf.transfersLeft = 4;
    expect(pick(state)).toBe("inf:out:big");
  });

  describe("at an Any card table", () => {
    /** Alice has announced an action card that isn't built, played by hand,
     *  and Bob may block. */
    const table = () => {
      const state = threeSeatGame();
      const name = "Unbuilt Deed";
      const mode = { level: "basic" as const, disciplines: [], directed: false, bleed: false };
      const card: HandCardDef = {
        name,
        types: ["Action"],
        poolCost: 0,
        bloodCost: 0,
        modes: [mode],
        requiresClans: [],
        requiresSects: [],
        requiresTitles: [],
        requiresTitled: false,
        text: "",
      };
      state.handPlay = { cards: { [name]: card } };
      state.seats[0]!.hand = [{ id: "h1", name }];
      state.seats[1]!.hand = [];
      const engine = new VtesEngine(state, registryFor(state, registry));
      let dp = engine.decision()!;
      engine.choose(dp.options.find((o) => o.id.startsWith(`play:${name}:`))!.id);
      for (dp = engine.decision()!; !dp.options.some((o) => o.kind === "declareBlock"); ) {
        engine.choose("pass");
        dp = engine.decision()!;
      }
      return { state, dp };
    };

    it("plays out an action card that only the game's own registry knows", () => {
      const { state, dp } = table();
      expect(dp.seat).toBe("Bob");
      const agent = new SearchAgent({ registry, seed: 3 });
      agent.decide(dp, dp.options, viewFor(state, "Bob"), redactFor(state, "Bob"));
      expect(agent.simulationsRun).toBe(dp.options.length);
      expect(agent.counters["resolved"]).toBe(agent.simulationsRun);
    });

    it("compiles the hand cards once for the game, not for every copy", () => {
      const { state, dp } = table();
      const masked = redactFor(state, "Bob");
      const agent = new SearchAgent({ registry, seed: 3 });
      expect(registryFor(agent.determinize(masked, "Bob"), registry)).toBe(registryFor(state, registry));
      // Frozen, so a write to the shared card data would fail a simulation.
      const freeze = (v: unknown): void => {
        if (v === null || typeof v !== "object") return;
        Object.freeze(v);
        Object.values(v).forEach(freeze);
      };
      freeze(state.handPlay);
      agent.decide(dp, dp.options, viewFor(state, "Bob"), masked);
      expect(agent.simulationsRun).toBeGreaterThan(1);
      expect(agent.simulationFailures).toBe(0);
    });
  });

  it("keeps the policy's own choice under the option cap", () => {
    // 40 options the policy can't tell apart. The engine offers none of
    // them, so none is simulated and only the list itself is under test.
    const state = threeSeatGame();
    const dp = new VtesEngine(state, registry).decision()!;
    const options = Array.from(
      { length: 40 },
      (_, i) => ({ id: `discard:${i}`, kind: "discard" }) as LegalOption,
    );
    const offered: DecisionPoint = { ...dp, options };
    const view = viewFor(state, dp.seat);
    const own = new HeuristicAgent({ seed: 1 }).decide(offered, options, view);
    // Past the cap of 24, or the test proves nothing.
    expect(options.findIndex((o) => o.id === own)).toBeGreaterThanOrEqual(24);
    const agent = new SearchAgent({ registry, seed: 1, weights: { lookahead: 0 } });
    expect(agent.decide(offered, options, view, redactFor(state, dp.seat))).toBe(own);
    expect(agent.simulationsRun).toBe(24);
  });
});
