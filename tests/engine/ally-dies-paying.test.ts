/**
 * An ally that spends its last LIFE to play a card.
 *
 * p. 11: an ally's life is held in the same field a vampire's blood is, so
 * "burn 1 blood to play this" spends a point of life — and an ally at 1
 * life pays with the last of itself. `burnDepleted` then removes it from
 * play, in the middle of the card play it just paid for.
 *
 * Reported from a playtest as "the action buttons disappear and I can't do
 * anything", which is the worst shape a bug can have: the game is not over
 * and there is nothing on screen to answer. The two halves are not the
 * same problem, which is why both are here:
 *
 *  - a REACTION is played by a bystander, so the frames outlive it;
 *  - a MODIFIER is played by the ACTING minion, so the action frame is
 *    left pointing at a minion that no longer exists.
 */

import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, testRegistry, threeSeatGame } from "./fixtures.ts";

/** Every decision must be answerable. A decision with no options is the
 *  reported bug: nothing on screen, and the game not over. */
function walkOut(engine: VtesEngine, steps = 60): void {
  for (let i = 0; i < steps; i++) {
    const dp = engine.decision();
    if (!dp) return;
    expect(
      dp.options.length,
      `decision ${dp.seq} (${dp.seat}, ${dp.window}) had no options`,
    ).toBeGreaterThan(0);
    engine.choose((dp.options.find((o) => o.kind === "pass") ?? dp.options[0]!).id);
  }
}

describe("an ally that burns its last life to play a card", () => {
  it("survives being the REACTING minion — the bystander case", () => {
    // Alice bleeds Bob. Bob answers with an ally on its last point of
    // life, holding a reaction that costs exactly that point.
    const state = threeSeatGame();
    const bob = state.seats[1]!;
    // "Plays cards as a vampire" (p. 11) — the ally holds the Discipline
    // the card requires, which is the whole reason it can play one.
    bob.minions.push(makeAlly("A1", "Bob", 1, { disciplines: { ani: "superior" } }));
    bob.hand.push({ id: "ss1", name: "Sentry Signal" });
    const engine = new VtesEngine(state, testRegistry);

    const first = engine.decision()!;
    engine.choose(first.options.find((o) => o.id.startsWith("bleed:V1"))!.id);

    let played = false;
    for (let i = 0; i < 40 && !played; i++) {
      const dp = engine.decision();
      if (!dp) break;
      expect(dp.options.length).toBeGreaterThan(0);
      const signal = dp.options.find((o) => o.id.startsWith("play:Sentry Signal"));
      if (signal && dp.seat === "Bob") {
        engine.choose(signal.id);
        played = true;
        break;
      }
      engine.choose((dp.options.find((o) => o.kind === "pass") ?? dp.options[0]!).id);
    }
    expect(played, "Sentry Signal was never offered — the fixture is wrong").toBe(true);

    expect(engine.state.seats.flatMap((s) => s.minions).some((m) => m.id === "A1")).toBe(false);
    walkOut(engine);
    // OWNER RULING (December 7, 2026; §9.5 answer 8): the ally that played
    // it has left play, so Sentry Signal FAILS rather than resolving.
    expect(engine.state.eventLog.some((e) => e.type === "CardFailed" && e.cardId === "ss1")).toBe(true);
    expect(engine.state.eventLog.some((e) => e.type === "CardResolved" && e.cardId === "ss1")).toBe(false);
  });

  it("a cancel that says \"its cost is not paid\" has no ally to give the life back to", () => {
    // Fuzz seed 17: the refund named a minion that had left play, and the
    // engine threw.
    const state = threeSeatGame();
    const [alice, , carol] = state.seats;
    alice!.minions.push(makeAlly("A1", "Alice", 1, { disciplines: { obf: "basic" } }));
    alice!.hand.push({ id: "st1", name: "Seeds of Terror" });
    carol!.hand.push({ id: "di1", name: "Direct Intervention" });
    const engine = new VtesEngine(state, testRegistry);
    const take = (prefix: string): void => {
      for (let i = 0; i < 40; i++) {
        const dp = engine.decision()!;
        const found = dp.options.find((o) => o.id.startsWith(prefix));
        if (found) return engine.choose(found.id);
        engine.choose(dp.options.find((o) => o.kind === "pass")!.id);
      }
      throw new Error(`${prefix} was never offered`);
    };
    take("bleed:A1");
    take("play:Seeds of Terror");
    expect(state.seats[0]!.minions.some((m) => m.id === "A1")).toBe(false);
    take("play:Direct Intervention");
    walkOut(engine);
    expect(state.eventLog.some((e) => e.type === "CardCanceled" && e.name === "Seeds of Terror")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "BloodGained" && e.minion === "A1")).toBe(false);
    expect(state.seats[0]!.minions.some((m) => m.id === "A1")).toBe(false);
    // Canceled, and still played (p. 16).
    expect(state.seats[0]!.ashHeap!.map((c) => c.name)).toContain("Seeds of Terror");
  });

  it("survives being the ACTING minion — the case that broke", () => {
    // The ally acts, then pays its last life for an action modifier. The
    // action frame is now pointing at a minion that has left play, and
    // everything that follows — the block window, resolution, the p. 25
    // consequences — has to cope with that.
    const state = threeSeatGame();
    const alice = state.seats[0]!;
    alice.minions.push(makeAlly("A1", "Alice", 1, { disciplines: { obf: "basic" } }));
    alice.hand.push({ id: "st1", name: "Seeds of Terror" });
    const engine = new VtesEngine(state, testRegistry);

    const first = engine.decision()!;
    engine.choose(first.options.find((o) => o.id.startsWith("bleed:A1"))!.id);

    let played = false;
    for (let i = 0; i < 40 && !played; i++) {
      const dp = engine.decision();
      if (!dp) break;
      expect(dp.options.length).toBeGreaterThan(0);
      const seeds = dp.options.find((o) => o.id.startsWith("play:Seeds of Terror"));
      if (seeds && dp.seat === "Alice") {
        engine.choose(seeds.id);
        played = true;
        break;
      }
      engine.choose((dp.options.find((o) => o.kind === "pass") ?? dp.options[0]!).id);
    }
    expect(played, "Seeds of Terror was never offered — the fixture is wrong").toBe(true);

    expect(engine.state.seats.flatMap((s) => s.minions).some((m) => m.id === "A1")).toBe(false);
    walkOut(engine);
    // OWNER RULING (December 6, 2026; docs/hand-play-design.md §9.5,
    // answer 1): an action whose acting minion has left play by resolution
    // FAILS, with no effect. Until 0.12.35 this bleed resolved as
    // successful, worth 0. Seeds of Terror's blood, paid as it was played,
    // stays paid: nothing is refunded.
    const log = engine.state.eventLog;
    const resolved = log.find((e) => e.type === "ActionResolved");
    expect(resolved).toEqual({ type: "ActionResolved", actionId: "action-1", success: false });
    const before = log.slice(0, log.indexOf(resolved!));
    expect(before.some((e) => e.type === "EdgeTaken" || (e.type === "PoolBurned" && e.seat === "Bob"))).toBe(false);
    expect(before.some((e) => e.type === "BloodBurned" && e.minion === "A1")).toBe(true);
    // Answer 8 (December 7, 2026): Seeds of Terror itself fails too.
    expect(log.some((e) => e.type === "CardFailed" && e.cardId === "st1")).toBe(true);
    expect(log.some((e) => e.type === "CardResolved" && e.cardId === "st1")).toBe(false);
  });
});
