/**
 * The search agent explains its moves (docs/meialua-ideas-design.md §7.1),
 * under the promises that tests/ai/bot-reasons.test.ts holds the policy to:
 * a reason is true, it says nothing hidden, not even by being absent, and
 * asking for it changes nothing.
 */

import { describe, expect, it, vi } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { lookaheadReasonFor, publicOptions, reasonFor } from "../../src/ai/reasons.ts";
import { SearchAgent, type SearchOptions } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { PlayerView } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import type { GameState, SeatId } from "../../src/engine/state.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { testRegistry as registry, threeSeatGame } from "../engine/fixtures.ts";
import { otherWorld } from "./hidden-worlds.ts";

const SEATS: SeatId[] = ["A", "B", "C", "D"];
const precons = supportedPrecons().filter((p) => p.playable);
const table = (names: string[], seed: number): VtesEngine => {
  const decks = names.map((name, i) => {
    const p = precons.find((x) => x.name === name)!;
    return preconDeck(p.set, p.name, SEATS[i]!)!;
  });
  return new VtesEngine(buildGame({ decks, seed, maxTurns: 60 }), registry);
};

/** Ask at the next decision of a built position. */
function ask(state: GameState, opts: Partial<SearchOptions> = {}) {
  const dp = new VtesEngine(state, registry).decision()!;
  const view = viewFor(state, dp.seat);
  const agent = new SearchAgent({ registry, seed: 3, ...opts });
  const chosen = agent.decide(dp, dp.options, view, redactFor(state, dp.seat));
  const policy = new HeuristicAgent({
    seed: opts.seed ?? 3,
    ...(opts.policyWeights ? { weights: opts.policyWeights } : {}),
  });
  const own = policy.decide(dp, dp.options, view);
  return { chosen, reason: agent.explain(), own, ownReason: policy.explain(), agent };
}

/** What the agent would say about a choice, whether or not it made it. */
function explained(
  agent: SearchAgent,
  chosen: LegalOption,
  dp: DecisionPoint,
  view: PlayerView,
  masked: GameState,
): string | null {
  (agent as unknown as { last: unknown }).last = { chosen, dp, options: dp.options, view, masked };
  return agent.explain();
}

/** Alice contests Elder Library with Bob, at her unlock phase. */
function contest(pool: number): GameState {
  const state = threeSeatGame();
  const library = (id: string) => ({
    card: { id, name: "Elder Library" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
  });
  state.seats[0]!.permanents.push(library("a1"));
  state.seats[1]!.permanents.push(library("b1"));
  state.seats[0]!.pool = pool;
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture");
  Object.assign(tf, { phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false });
  return state;
}

/** The lookahead has sentences for the hand-set weights only. */
const BY_HAND = { fitted: 0 };
const BLEEDS = "Bleeds Bob, its prey, for 1.";

describe("a reason for the move that was made", () => {
  it("never the policy's reason for the move that wasn't", () => {
    // Priced backwards, so the search turns down the bleed that the policy
    // wants and could explain.
    const state = threeSeatGame();
    state.seats[0]!.hand = [];
    const x = ask(state, { weights: { ...BY_HAND, preyPool: 40 } });
    expect([x.own, x.ownReason]).toEqual(["bleed:V1", BLEEDS]);
    expect(x.chosen).not.toBe("bleed:V1");
    expect(x.reason).toBeNull();
  });

  it("the prey's pool, when that is what looking ahead gained", () => {
    // A policy that hardly wants to act ends the phase. The prey's pool is
    // worth more than the difference.
    const state = threeSeatGame();
    state.seats[0]!.hand = [];
    const policyWeights = { bleedPrey: 0.1, bleedPerPoint: 0, hunt: -5 };
    const x = ask(state, { policyWeights, weights: BY_HAND });
    expect(x.own).not.toBe("bleed:V1");
    expect(x.ownReason).toBeNull();
    expect([x.chosen, x.reason]).toEqual(["bleed:V1", BLEEDS]);
    // When the pool is worth hardly more than the difference, the same bleed
    // isn't clearly about it.
    const close = ask(state, { policyWeights, weights: { ...BY_HAND, preyPool: -0.36 } });
    expect([close.chosen, close.reason]).toEqual(["bleed:V1", null]);
  });

  it("a contested card kept, or given up for the last pool, whichever way the policy leaned", () => {
    const kept = new Set<boolean>();
    for (let seed = 1; seed <= 12; seed++) {
      const x = ask(contest(10), { seed, weights: BY_HAND });
      expect(x.chosen).toMatch(/:pay$/);
      // The policy flips a coin here. Whether the search overruled it is the
      // bot's own business, so the line is the same.
      kept.add(x.own === x.chosen);
      expect(x.reason).toBe("Pays to keep the contested card, which yielding would burn.");

      const poor = ask(contest(1), { seed, weights: BY_HAND });
      expect(poor.chosen).toMatch(/:yield$/);
      expect(poor.reason).toBe("Yields the contested card: paying would take Alice's last pool.");
    }
    expect(kept.size).toBe(2);
    // With a contested card worth nothing, it yields to save a pool, and
    // there is no sentence for that.
    const cheap = ask(contest(10), { weights: { ...BY_HAND, contested: 0 } });
    expect(cheap.chosen).toMatch(/:yield$/);
    expect(cheap.reason).toBeNull();
  });

  it("a contested title never gets the contested card's lines, whatever the lookahead found", () => {
    const title = contest(10);
    for (const s of title.seats) s.permanents = [];
    for (const s of title.seats.slice(0, 2)) {
      Object.assign(s.minions[0]!, { titleContest: { title: "prince", city: "Mannheim" }, blood: 3 });
    }
    const line = (state: GameState, answer: string, term: "contested" | "ousted"): string | null => {
      const dp = new VtesEngine(state, registry).decision()!;
      const chosen = dp.options.find((o) => o.id.endsWith(`:contest:${answer}`))!;
      const nothing = {
        victoryPoints: 0, pool: 0, preyPool: 0, predatorPool: 0, board: 0, uncontrolled: 0,
        contested: 0, contestedTitle: 0, inPlay: 0, blood: 0, hand: 0, ousted: 0,
      };
      return lookaheadReasonFor(chosen, dp, dp.options, viewFor(state, "Alice"), () => 0, (o) => ({
        ...nothing,
        [term]: o.id === chosen.id ? 4 : 0,
      }));
    };
    // The control: the same numbers for a contested card.
    expect(line(contest(10), "pay", "contested")).toMatch(/^Pays to keep the contested card/);
    expect(line(contest(10), "yield", "ousted")).toMatch(/^Yields the contested card/);
    expect(line(title, "pay", "contested")).toBeNull();
    expect(line(title, "yield", "ousted")).toBeNull();
  });

  it("none from looking ahead with the fitted weights, which no sentence is about", () => {
    const state = contest(10);
    const dp = new VtesEngine(state, registry).decision()!;
    const pay = dp.options.find((o) => o.id.endsWith(":pay"))!;
    const why = (fitted: number): string | null =>
      explained(
        new SearchAgent({ registry, seed: 3, weights: { fitted } }),
        pay,
        dp,
        viewFor(state, "Alice"),
        redactFor(state, "Alice"),
      );
    // The control: the same choice has a line with the weights it names.
    expect(why(0)).toMatch(/^Pays to keep the contested card/);
    expect(why(1)).toBeNull();
  });

  it("none before a decision, and the policy's own when there was nothing to search", () => {
    const agent = new SearchAgent({ registry, seed: 3 });
    expect(agent.explain()).toBeNull();
    const state = threeSeatGame();
    state.seats[0]!.hand = [];
    const dp = new VtesEngine(state, registry).decision()!;
    expect(agent.decide(dp, dp.options, viewFor(state, "Alice"))).toBe("bleed:V1");
    expect(agent.explain()).toBe(BLEEDS);
  });
});

const TABLES = [
  ["Hecata", "Toreador", "Brujah", "Nosferatu"],
  ["Ventrue", "Ministry", "Ravnos", "Salubri"],
];

describe("asking", () => {
  it("changes no choice, no count and no dice, and agrees with the policy when it was kept", () => {
    const play = (names: string[], askWhy: boolean) => {
      const engine = table(names, 5);
      const agents = SEATS.map((_, i) => new SearchAgent({ registry, seed: 50 + i }));
      const policies = SEATS.map((_, i) => new HeuristicAgent({ seed: 50 + i }));
      let lines = 0;
      for (let i = 0; i < 1100; i++) {
        const dp = engine.decision();
        if (!dp) break;
        const n = SEATS.indexOf(dp.seat);
        const view = viewFor(engine.state, dp.seat);
        const id = agents[n]!.decide(dp, dp.options, view, redactFor(engine.state, dp.seat));
        if (askWhy) {
          const why = agents[n]!.explain();
          expect(agents[n]!.explain()).toBe(why);
          if (why !== null) lines++;
          const kept = policies[n]!.decide(dp, dp.options, view) === id;
          const own = policies[n]!.explain();
          if (kept && own !== null) expect(why).toBe(own);
        }
        engine.choose(id);
      }
      const rng = agents.map((a) => (a as unknown as { rng: number }).rng);
      const counts = agents.map((a) => [a.simulationsRun, a.simulationFailures, a.counters, a.tally]);
      return { log: engine.state.commandLog, rng, counts, lines };
    };
    for (const names of TABLES) {
      const { lines: _none, ...quiet } = play(names, false);
      const { lines, ...loud } = play(names, true);
      expect(loud).toEqual(quiet);
      expect(lines).toBeGreaterThan(20);
    }
  }, 120_000);
});

describe("nothing hidden", () => {
  it.each(TABLES)("every public choice gets the same line, or silence, whatever anybody holds: %s, %s, %s, %s", (...names) => {
    const engine = table(names, 9);
    const player = new HeuristicAgent({ seed: 9 });
    // A policy that hardly cares, so that most choices have a reason that
    // only the lookahead can give.
    const policyWeights = {
      bleedPrey: 0.1,
      bleedPerPoint: 0,
      hunt: -5,
      blockBleed: 0.1,
      blockPerBleedPoint: 0,
    };
    const agent = new SearchAgent({ registry, seed: 9, policyWeights, weights: BY_HAND });
    const policy = new HeuristicAgent({ weights: policyWeights });
    const seen = { choices: 0, lines: 0, lookahead: 0, otherHands: 0, otherOptions: 0 };
    for (let i = 0; ; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const me = dp.seat;
      const real = engine.state;
      const choices = publicOptions(dp.options).filter(
        (o) => o.kind !== "pass" && o.kind !== "endMinionPhase",
      );
      if (choices.length > 0) {
        const at = `${i}: ${me} @ ${dp.window}`;
        // Nobody sits at "", so this redeals the bot's own hand, uncontrolled
        // region and decks with everybody else's.
        const { state: twin, inOurIds } = otherWorld(real, "", i + 1, { thorough: true });
        const dp2 = new VtesEngine(twin, registry).decision()!;
        expect(dp2.seat, at).toBe(me);
        const hand = (s: GameState): string =>
          s.seats.find((x) => x.id === me)!.hand.map((c) => c.name).join("|");
        if (hand(twin) !== hand(real)) seen.otherHands++;
        if (dp2.options.length !== dp.options.length) seen.otherOptions++;
        const [view, view2] = [viewFor(real, me), viewFor(twin, me)];
        const [masked, masked2] = [redactFor(real, me), redactFor(twin, me)];
        for (const o of choices.slice(0, 6)) {
          const o2 = dp2.options.find((x) => inOurIds(x.id) === o.id)!;
          expect(o2, `${at} ${o.id}`).toBeDefined();
          const a = explained(agent, o, dp, view, masked);
          const b = explained(agent, o2, dp2, view2, masked2);
          expect(b, `${at} ${o.id}`).toBe(a);
          seen.choices++;
          if (a === null) continue;
          seen.lines++;
          const own = reasonFor(o, dp, dp.options, view, (...x) => policy.score(...x));
          if (own === null) seen.lookahead++;
        }
      }
      engine.choose(player.decide(dp, dp.options, viewFor(real, me)));
    }
    expect(seen.choices).toBeGreaterThan(100);
    expect(seen.lines).toBeGreaterThan(20);
    expect(seen.lookahead).toBeGreaterThan(20);
    expect(seen.otherHands).toBeGreaterThan(50);
    expect(seen.otherOptions).toBeGreaterThan(20);
  }, 120_000);

  it("is on the copy it plays on: no hand, no deck, and neither the real dice nor its own", () => {
    // A real roll that showed in a line would tell the table how the next
    // one lands. Few lines turn on a coin, so this reads the copy itself.
    const state = contest(10);
    state.knowledge = { Alice: ["d1"] };
    state.seats[0]!.deckList = { crypt: [], library: ["Conditioning", "Villein"] };
    state.seats[0]!.library = [{ id: "l1", name: "Villein" }];
    const agent = new SearchAgent({ registry, seed: 3, weights: BY_HAND });
    const dp = new VtesEngine(state, registry).decision()!;
    const masked = redactFor(state, "Alice");
    // What it holds, and knows of its deck, is there to be seen.
    for (const name of ["Conditioning", "Villein", "Deflection"]) {
      expect(JSON.stringify(masked)).toContain(name);
    }
    const played: GameState[] = [];
    const choose = VtesEngine.prototype.choose;
    const spy = vi.spyOn(VtesEngine.prototype, "choose").mockImplementation(function (this: VtesEngine, id) {
      played.push(structuredClone(this.state));
      choose.call(this, id);
    });
    try {
      agent.decide(dp, dp.options, viewFor(state, "Alice"), masked);
      const searched = new Set(played.splice(0).map((s) => s.rngState));
      expect(agent.explain()).not.toBeNull();
      expect(played.length).toBeGreaterThan(1);
      for (const s of played) {
        expect(s.rngState).not.toBe(state.rngState);
        expect(searched.has(s.rngState)).toBe(false);
        expect(JSON.stringify(s)).not.toMatch(/Conditioning|Villein|Deflection|"d1"\]/);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("and the same for the choices it makes, when only the rivals' cards differ", () => {
    const engine = table(TABLES[0]!, 11);
    const pair = SEATS.map((_, i) => [0, 1].map(() => new SearchAgent({ registry, seed: 70 + i })));
    let lines = 0;
    for (let i = 0; i < 750; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const me = dp.seat;
      const { state: twin, inOurIds } = otherWorld(engine.state, me, i + 1);
      const dp2 = new VtesEngine(twin, registry).decision()!;
      const [here, there] = pair[SEATS.indexOf(me)]!;
      const a = here!.decide(dp, dp.options, viewFor(engine.state, me), redactFor(engine.state, me));
      const b = there!.decide(dp2, dp2.options, viewFor(twin, me), redactFor(twin, me));
      expect(inOurIds(b)).toBe(a);
      const why = here!.explain();
      expect(there!.explain()).toBe(why);
      if (why !== null) lines++;
      engine.choose(a);
    }
    expect(lines).toBeGreaterThan(20);
  }, 120_000);
});
