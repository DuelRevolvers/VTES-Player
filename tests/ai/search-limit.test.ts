/**
 * The search agent's work limit (`SearchOptions.maxSteps`): counted in
 * engine steps, never in time, and never a way for an option to win unseen.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { DEFAULT_MAX_STEPS, SearchAgent, type SearchOptions } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { GameState, SeatId } from "../../src/engine/state.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { testRegistry as registry, threeSeatGame } from "../engine/fixtures.ts";
import { ScoredAgent } from "./hidden-worlds.ts";

afterEach(() => vi.restoreAllMocks());

const SEATS: SeatId[] = ["A", "B", "C", "D"];
const precons = supportedPrecons().filter((p) => p.playable);
const decks = ["Hecata", "Toreador", "Brujah", "Nosferatu"].map((name, i) => {
  const p = precons.find((x) => x.name === name)!;
  return preconDeck(p.set, p.name, SEATS[i]!)!;
});

/** Small enough to run out often, and too small for some single options. */
const LIMIT = 12;

describe("the work limit, over a real game", () => {
  it("bounds the work, finishes the policy's choice first, and values nothing half done", () => {
    const engine = new VtesEngine(buildGame({ decks, seed: 7, maxTurns: 40 }), registry);
    const make = (seat: SeatId, maxSteps: number): ScoredAgent =>
      new ScoredAgent({ registry, seed: seat.charCodeAt(0), maxSteps });
    const bySeat = Object.fromEntries(
      SEATS.map((s) => [
        s,
        {
          limited: make(s, LIMIT),
          twin: make(s, LIMIT),
          full: make(s, Infinity),
          none: make(s, 0),
          policy: new HeuristicAgent({ seed: s.charCodeAt(0) }),
        },
      ]),
    );
    const choose = VtesEngine.prototype.choose;
    let steps = 0;
    vi.spyOn(VtesEngine.prototype, "choose").mockImplementation(function (this: VtesEngine, id) {
      steps++;
      choose.call(this, id);
    });
    const seen = { limited: 0, overruled: 0, exempt: 0 };

    for (let i = 0; i < 900; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const at = `${i}: ${dp.seat} @ ${dp.window}`;
      const { limited, twin, full, none, policy } = bySeat[dp.seat]!;
      const view = viewFor(engine.state, dp.seat);
      const masked = redactFor(engine.state, dp.seat);
      const ask = (agent: ScoredAgent): { id: string; steps: number; sims: number } => {
        steps = 0;
        const sims = agent.simulationsRun;
        const id = agent.decide(dp, dp.options, view, masked);
        return { id, steps, sims: agent.simulationsRun - sims };
      };
      const own = policy.decide(dp, dp.options, view);
      const hits = limited.counters["workLimit"]!;
      const a = ask(limited);
      // A slow computer: hours go by between any two looks at a clock.
      let clock = 0;
      const clocks = [
        vi.spyOn(performance, "now").mockImplementation(() => (clock += 1e7)),
        vi.spyOn(Date, "now").mockImplementation(() => (clock += 1e7)),
      ];
      const b = ask(twin);
      for (const c of clocks) c.mockRestore();
      expect(b, at).toEqual(a);
      expect(twin.counters, at).toEqual(limited.counters);
      expect(twin.sheet(dp.options), at).toBe(limited.sheet(dp.options));

      const all = ask(full);
      const only = ask(none);
      if (all.sims > 0) {
        // With no steps at all, the policy's choice is still simulated, and
        // since nothing else is, it stands.
        expect([only.id, only.sims], at).toEqual([own, 1]);
        expect(none.scores.get(own)![2], at).toBe(full.scores.get(own)![2]);
        expect(a.steps, at).toBeLessThanOrEqual(Math.max(LIMIT, only.steps));
        if (only.steps > LIMIT) seen.exempt++;

        // An option has the value it has without a limit, or none.
        let unsearched = 0;
        for (const o of dp.options) {
          const value = limited.scores.get(o.id)![2];
          if (value !== null) expect(value, `${at} ${o.id}`).toBe(full.scores.get(o.id)![2]);
          else if (full.scores.get(o.id)![2] !== null) unsearched++;
        }
        expect(limited.scores.get(own)![2], at).not.toBeNull();
        expect(limited.scores.get(a.id)![2], at).not.toBeNull();
        expect(limited.counters["workLimit"]! - hits, at).toBe(unsearched > 0 ? 1 : 0);
        if (unsearched > 0) {
          seen.limited++;
          if (a.id !== own) seen.overruled++;
        } else {
          expect(a.id, at).toBe(all.id);
        }
      }
      choose.call(engine, own);
    }
    // Not vacuous: it ran out often, once inside an option and once before
    // one, still overruled on what it had seen, and let a long policy choice
    // finish.
    expect(seen.limited).toBeGreaterThan(20);
    expect(seen.overruled).toBeGreaterThan(0);
    expect(seen.exempt).toBeGreaterThan(0);
    const cut = SEATS.reduce((n, s) => n + bySeat[s]!.limited.counters["cutShort"]!, 0);
    expect(cut).toBeGreaterThan(0);
    expect(cut).toBeLessThanOrEqual(seen.limited);
  }, 120_000);

  it("is on by default", () => {
    expect(DEFAULT_MAX_STEPS).toBe(300);
    const cap = (o: Partial<SearchOptions>): number =>
      (new SearchAgent({ registry, ...o }) as unknown as { maxSteps: number }).maxSteps;
    expect(cap({})).toBe(DEFAULT_MAX_STEPS);
    expect(cap({ maxSteps: 5 })).toBe(5);
  });
});

describe("an option nobody looked at", () => {
  it("can't overrule a policy choice that turned out to lose something", () => {
    // Priced backwards: taking the prey's pool is a great loss. Alice's
    // policy bleeds, and the search sees that it's a mistake. Ending the
    // phase scores far less with the policy, and only looking at it shows
    // that it's better.
    const state = threeSeatGame();
    state.seats[0]!.hand = [];
    const dp = new VtesEngine(state, registry).decision()!;
    const ask = (maxSteps: number): string =>
      new SearchAgent({ registry, seed: 3, maxSteps, weights: { fitted: 0, preyPool: 40 } }).decide(
        dp,
        dp.options,
        viewFor(state, "Alice"),
        redactFor(state, "Alice"),
      );
    expect(ask(0)).toBe("bleed:V1");
    // The control: with steps to spend, it does overrule.
    expect(ask(DEFAULT_MAX_STEPS)).not.toBe("bleed:V1");
  });
});

describe("the copies it simulates on", () => {
  it("share log entries with the real game, and nothing writes to one", () => {
    // Frozen, so a write would throw and count as a failed simulation.
    const freeze = (v: unknown): void => {
      if (v === null || typeof v !== "object" || Object.isFrozen(v)) return;
      Object.freeze(v);
      Object.values(v).forEach(freeze);
    };
    const engine = new VtesEngine(buildGame({ decks, seed: 8, maxTurns: 60 }), registry);
    const driver = new HeuristicAgent({ seed: 8 });
    const agent = new SearchAgent({ registry, seed: 8 });
    let entries = 0;
    for (let i = 0; ; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const view = viewFor(engine.state, dp.seat);
      if (i % 5 === 0) {
        const masked: GameState = structuredClone(redactFor(engine.state, dp.seat));
        // The entries, not the lists: a copy has lists of its own.
        masked.eventLog.forEach(freeze);
        masked.commandLog.forEach(freeze);
        const before = JSON.stringify(masked);
        agent.decide(dp, dp.options, view, masked);
        expect(JSON.stringify(masked)).toBe(before);
        entries = masked.eventLog.length;
      }
      engine.choose(driver.decide(dp, dp.options, view));
    }
    expect(agent.simulationsRun).toBeGreaterThan(200);
    expect(agent.simulationFailures).toBe(0);
    expect(entries).toBeGreaterThan(300);
  }, 60_000);
});
