/**
 * Two rush-target gaps closed in 0.12.38 (docs/hand-play-design.md §9.5,
 * answers 12 and the known-gaps list):
 *
 * - Secure Haven now guards the BEARER branch of `permanentRushGrant`, so
 *   Haven Uncovered, Blood Hunt and Vendetta cannot rush its vampire
 *   (owner, answer 12). The prey and table branches always asked.
 * - "Your prey" on a card in play is re-asked at resolution through
 *   `RushTargetFilter.preyOfSeat`, so an oust during the action that
 *   changes the prey fizzles the rush [LSJ 20070411].
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { rushTargetOk } from "../../src/engine/derived.ts";
import { preyOf } from "../../src/ai/seats.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function minionPhase(seat: string): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind === "turn") tf.seat = seat;
  return state;
}

function attach(state: GameState, minionId: string, cardId: string, name: string, controller: string, statics = {}): void {
  find(state, minionId).attached.push({
    card: { id: cardId, name },
    controller,
    locked: false,
    usedThisPhase: false,
    statics,
    tags: [name],
  });
}

describe("Secure Haven against a rush granted on the bearer (owner, §9.5 answer 12)", () => {
  it("Haven Uncovered's rush is offered without Secure Haven and refused with it", () => {
    for (const havened of [false, true]) {
      const state = minionPhase("Carol");
      attach(state, "W", "hu", "Haven Uncovered", "Alice");
      if (havened) attach(state, "W", "sh", "Secure Haven", "Bob", { untargetableByOthers: true });
      const engine = new VtesEngine(state, testRegistry);
      const offered = engine.decision()!.options.some((o) => o.id === "act:Haven Uncovered:hu:rush:N:W");
      expect(offered, `havened ${havened}`).toBe(!havened);
    }
  });
});

describe("a prey-scope rush re-asks the prey at resolution", () => {
  it("passes for the card controller's prey, and fails once an oust moves the prey on", () => {
    const state = threeSeatGame();
    const alice = state.seats[0]!.id;
    const prey = preyOf(state, alice);
    const actor = state.seats[0]!.minions[0]!;
    const target = state.seats.find((s) => s.id === prey)!.minions[0]!;
    const filter = { targets: "minion" as const, preyOfSeat: alice };
    expect(rushTargetOk(state, actor, target, filter)).toBe(true);
    // A minion of the third seat is not the prey's.
    const other = state.seats.find((s) => s.id !== alice && s.id !== prey)!.minions[0]!;
    expect(rushTargetOk(state, actor, other, filter)).toBe(false);
    // The prey is ousted mid-action: the next seat on is the prey now.
    state.seats.find((s) => s.id === prey)!.ousted = true;
    expect(rushTargetOk(state, actor, target, filter)).toBe(false);
    expect(rushTargetOk(state, actor, other, filter)).toBe(true);
  });
});
