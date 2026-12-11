/**
 * The Hint button (docs/meialua-ideas-design.md §7.3): the bot's five
 * best-scored options for your decision, from your view only.
 */

import { describe, expect, it } from "vitest";
import type { DecisionPoint, GameState } from "../../src/engine/index.ts";
import { VtesEngine, redactFor, viewFor } from "../../src/engine/index.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { PLAYSTYLES } from "../../src/ai/playstyles.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { HINT_COUNT, hintsFor } from "../../src/ui/hint.ts";

function opening(): { state: GameState; dp: DecisionPoint } {
  const state = threeSeatGame();
  const engine = new VtesEngine(state, testRegistry);
  const dp = engine.decision()!;
  expect(dp.seat).toBe("Alice");
  expect(dp.options.length, "the fixture offers a real choice").toBeGreaterThan(1);
  return { state: engine.state, dp };
}

describe("hintsFor", () => {
  it("lists your legal options, best first, by the bot's own score", () => {
    const { state, dp } = opening();
    const hints = hintsFor(state, dp, "balanced");
    expect(hints).toHaveLength(Math.min(HINT_COUNT, dp.options.length));
    const legal = new Set(dp.options.map((o) => o.id));
    for (const h of hints) expect(legal.has(h.id), h.id).toBe(true);
    expect(new Set(hints.map((h) => h.id)).size).toBe(hints.length);
    // The order IS the score order: re-score each one independently.
    const agent = new HeuristicAgent({ weights: PLAYSTYLES.balanced });
    const view = viewFor(state, dp.seat);
    const score = (id: string) => agent.score(dp.options.find((o) => o.id === id)!, dp, view);
    for (let i = 1; i < hints.length; i++) {
      expect(score(hints[i - 1]!.id)).toBeGreaterThanOrEqual(score(hints[i]!.id));
    }
    // Nothing left out scores above the fifth.
    const shown = new Set(hints.map((h) => h.id));
    const fifth = score(hints.at(-1)!.id);
    for (const o of dp.options) if (!shown.has(o.id)) expect(score(o.id)).toBeLessThanOrEqual(fifth);
  });

  it("the first hint is the bot's own choice when nothing ties for best", () => {
    const { state, dp } = opening();
    const hints = hintsFor(state, dp, "balanced");
    const agent = new HeuristicAgent({ weights: PLAYSTYLES.balanced });
    const view = viewFor(state, dp.seat);
    const scores = dp.options.map((o) => agent.score(o, dp, view));
    const best = Math.max(...scores);
    expect(scores.filter((s) => s === best), "the fixture has one best option").toHaveLength(1);
    expect(hints[0]!.id).toBe(agent.decide(dp, dp.options, view));
  });

  it("bars run from 1 for the best, never rising", () => {
    const { state, dp } = opening();
    const hints = hintsFor(state, dp, "balanced");
    expect(hints[0]!.bar).toBe(1);
    for (const h of hints) {
      expect(h.bar).toBeGreaterThanOrEqual(0);
      expect(h.bar).toBeLessThanOrEqual(1);
    }
    for (let i = 1; i < hints.length; i++) expect(hints[i]!.bar).toBeLessThanOrEqual(hints[i - 1]!.bar);
  });

  it("knows nothing you don't: another player's hand changes nothing", () => {
    const { state, dp } = opening();
    const before = hintsFor(state, dp, "balanced");
    // What Alice may see is the same table…
    expect(hintsFor(redactFor(state, "Alice"), dp, "balanced")).toEqual(before);
    // …and swapping every card in Bob's hidden hand doesn't move a hint.
    const swapped = structuredClone(state);
    const bob = swapped.seats.find((s) => s.id === "Bob")!;
    expect(bob.hand.length, "Bob holds cards to swap").toBeGreaterThan(0);
    bob.hand = bob.hand.map((c) => ({ ...c, name: "Deflection" }));
    expect(hintsFor(swapped, dp, "balanced")).toEqual(before);
  });

  it("ties keep the order the engine offered them in, all at a full bar", () => {
    const { state } = opening();
    const dp: DecisionPoint = {
      seq: 0,
      seat: "Alice",
      window: "turn.minion",
      options: ["a", "b", "c"].map((id) => ({ id, kind: "pass" as const, label: id })),
    };
    expect(hintsFor(state, dp, "balanced")).toEqual([
      { id: "a", label: "a", bar: 1 },
      { id: "b", label: "b", bar: 1 },
      { id: "c", label: "c", bar: 1 },
    ]);
  });

  it("lists no more than five", () => {
    const { state } = opening();
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    const dp: DecisionPoint = {
      seq: 0,
      seat: "Alice",
      window: "turn.minion",
      options: ids.map((id) => ({ id, kind: "pass" as const, label: id })),
    };
    expect(hintsFor(state, dp, "balanced").map((h) => h.id)).toEqual(ids.slice(0, HINT_COUNT));
  });

  it("no options, no hints", () => {
    const { state } = opening();
    expect(hintsFor(state, { seq: 0, seat: "Alice", window: "turn.minion", options: [] }, "balanced")).toEqual([]);
  });
});
