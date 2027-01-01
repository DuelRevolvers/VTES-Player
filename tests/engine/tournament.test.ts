/**
 * Tournament scoring and the table commands (docs/meialua-ideas-design.md
 * §9.4), from the VEKN Tournament Rules:
 *
 * - 3.1.1: when time is called, the game ends with the current minion
 *   action, or at the end of the current phase outside the minion phase.
 * - 3.7.2: ½ VP to each player still in when time runs out, and ½ VP for
 *   a withdrawal.
 * - 3.6: an agreed draw is the same as playing to the time limit.
 * - 3.7.1: a game win is at least 2 VP and more than anyone else.
 */

import { describe, expect, it } from "vitest";
import type { GameState, TurnPhase } from "../../src/engine/index.ts";
import { AGREED_DRAW, TIME_UP, VtesEngine, gameWinner } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "./fixtures.ts";

/** Alice's turn, in `phase`, on a tournament table. */
function aliceIn(phase: TurnPhase, tournament = true): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind === "turn") {
    tf.seat = "Alice";
    tf.phase = phase;
    if (phase === "unlock") {
      tf.unlockDone = false;
      tf.unlockAbilitiesDone = false;
    } else {
      tf.unlockDone = true;
      tf.unlockAbilitiesDone = true;
      tf.edgeDone = true;
    }
  }
  if (tournament) state.tournament = { timeLimitMs: 2 * 3600_000 };
  return state;
}

const types = (engine: VtesEngine): string[] => engine.state.eventLog.map((e) => e.type);
const ended = (engine: VtesEngine) => engine.state.eventLog.find((e) => e.type === "GameEnded");

/** Pass, then end the phase, then anything: a walker that does nothing. */
function quietly(engine: VtesEngine, limit = 400): void {
  for (let i = 0; i < limit && !ended(engine); i++) {
    const dp = engine.decision();
    if (!dp) return;
    const quiet =
      dp.options.find((o) => o.kind === "pass") ??
      dp.options.find((o) => o.kind === "endMinionPhase") ??
      dp.options[0]!;
    engine.choose(quiet.id);
  }
}

describe("the table commands are refused where they don't belong", () => {
  it("refuses a time call on a table without tournament rules", () => {
    const engine = new VtesEngine(aliceIn("master", false), testRegistry);
    expect(() => engine.choose(TIME_UP)).toThrow(/no tournament rules/);
    expect(() => engine.choose(AGREED_DRAW)).toThrow(/no tournament rules/);
    expect(engine.state.commandLog).toEqual([]);
  });

  it("refuses a second time call", () => {
    const engine = new VtesEngine(aliceIn("master"), testRegistry);
    engine.choose(TIME_UP);
    expect(() => engine.choose(TIME_UP)).toThrow(/already called/);
    expect(engine.state.commandLog.filter((c) => c.option === TIME_UP)).toHaveLength(1);
  });

  it("refuses either once the game is over", () => {
    const engine = new VtesEngine(aliceIn("master"), testRegistry);
    engine.choose(AGREED_DRAW);
    expect(() => engine.choose(TIME_UP)).toThrow(/game is over/);
    expect(() => engine.choose(AGREED_DRAW)).toThrow(/game is over/);
  });

  it("is never among a seat's options", () => {
    const engine = new VtesEngine(aliceIn("minion"), testRegistry);
    const ids = engine.decision()!.options.map((o) => o.id);
    expect(ids.some((id) => id.startsWith("table:"))).toBe(false);
  });
});

describe("time is called (VEKN 3.1.1)", () => {
  it("outside the minion phase, lets the phase finish before ending", () => {
    const engine = new VtesEngine(aliceIn("master"), testRegistry);
    const seq = engine.state.decisionSeq;
    engine.choose(TIME_UP);
    // Not over yet, and the question Alice was asked is still the question.
    expect(ended(engine)).toBeUndefined();
    expect(engine.decision()).not.toBeNull();
    expect(engine.state.decisionSeq).toBe(seq);
    expect(engine.state.timeCalled).toEqual({ turnNumber: 1, phase: "master" });

    quietly(engine);
    expect(ended(engine)).toBeDefined();
    // It ended as the master phase did: no minion-phase decision, no turn 2.
    const after = types(engine).slice(types(engine).indexOf("TimeCalled"));
    expect(after).not.toContain("TurnBegan");
    expect(after).not.toContain("ActionAnnounced");
  });

  it("in the minion phase with no action underway, ends at once", () => {
    const engine = new VtesEngine(aliceIn("minion"), testRegistry);
    engine.choose(TIME_UP);
    expect(ended(engine)).toBeDefined();
    expect(engine.decision()).toBeNull();
  });

  it("during an action, lets that action finish, and starts no other", () => {
    const engine = new VtesEngine(aliceIn("minion"), testRegistry);
    const bleed = engine.decision()!.options.find((o) => o.id.startsWith("bleed:"))!;
    engine.choose(bleed.id);
    engine.choose(TIME_UP);
    expect(ended(engine)).toBeUndefined();

    quietly(engine);
    const log = types(engine);
    const called = log.indexOf("TimeCalled");
    expect(log.indexOf("ActionResolved", called)).toBeGreaterThan(called);
    expect(log.indexOf("GameEnded")).toBeGreaterThan(log.indexOf("ActionResolved", called));
    expect(log.slice(called)).not.toContain("ActionAnnounced");
  });

  it("gives each seat still in ½ VP, and no game win below 2 VP", () => {
    const engine = new VtesEngine(aliceIn("minion"), testRegistry);
    engine.choose(TIME_UP);
    expect(engine.state.seats.map((s) => s.victoryPoints)).toEqual([0.5, 0.5, 0.5]);
    const end = ended(engine);
    expect(end?.type === "GameEnded" && end.winner).toBe(null);
  });

  it("gives an ousted seat nothing", () => {
    const state = aliceIn("minion");
    state.seats[2]!.ousted = true;
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(TIME_UP);
    expect(engine.state.seats.map((s) => s.victoryPoints)).toEqual([0.5, 0.5, 0]);
  });

  it("replays from its command log to the same ending", () => {
    const start = aliceIn("master");
    const engine = new VtesEngine(structuredClone(start), testRegistry);
    engine.choose(TIME_UP);
    quietly(engine);
    const again = new VtesEngine(structuredClone(start), testRegistry);
    for (const cmd of engine.state.commandLog) again.choose(cmd.option);
    expect(again.state.eventLog).toEqual(engine.state.eventLog);
  });
});

describe("the turn cap", () => {
  it("is a draw in an ordinary game, whoever leads, and still names a tournament's game win", () => {
    const capped = (tournament: boolean) => {
      const state = aliceIn("discard", tournament);
      state.seats[1]!.victoryPoints = 2;
      state.maxTurns = 1;
      const engine = new VtesEngine(state, testRegistry);
      quietly(engine);
      const end = ended(engine);
      return end?.type === "GameEnded" ? end.winner : undefined;
    };
    expect(capped(false)).toBeNull();
    expect(capped(true)).toBe("Bob");
  });
});

describe("a draw by agreement (VEKN 3.6)", () => {
  it("ends at once, scored as a time-out", () => {
    const engine = new VtesEngine(aliceIn("master"), testRegistry);
    engine.choose(AGREED_DRAW);
    expect(types(engine)).toContain("DrawAgreed");
    expect(types(engine)).not.toContain("TimeCalled");
    expect(engine.state.seats.map((s) => s.victoryPoints)).toEqual([0.5, 0.5, 0.5]);
    expect(engine.decision()).toBeNull();
  });

  it("names the game win when one seat has it", () => {
    const state = aliceIn("master");
    state.seats[1]!.victoryPoints = 2;
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(AGREED_DRAW);
    const end = ended(engine);
    expect(end?.type === "GameEnded" && end.winner).toBe("Bob");
  });
});

describe("the game win (VEKN 3.7.1)", () => {
  const seats = (...vps: number[]) =>
    vps.map((v, i) => ({ id: `S${i}`, victoryPoints: v })) as unknown as GameState["seats"];

  it("needs at least 2 VP", () => {
    expect(gameWinner(seats(1.5, 0.5, 0))).toBeNull();
    expect(gameWinner(seats(2, 0.5, 0))).toBe("S0");
  });

  it("needs more than anyone else: a tie is no game win", () => {
    expect(gameWinner(seats(2.5, 2.5, 0))).toBeNull();
    expect(gameWinner(seats(2.5, 2, 0))).toBe("S0");
  });
});

describe("a withdrawal under tournament scoring (VEKN 3.7.2)", () => {
  it("is worth ½ VP, and still nothing to the predator", () => {
    const engine = new VtesEngine(aliceIn("unlock"), testRegistry);
    const carolPool = engine.state.seats[2]!.pool;
    engine.choose("withdraw");
    for (let i = 0; i < 400 && !engine.state.seats[0]!.ousted; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const quiet =
        dp.options.find((o) => o.kind === "pass") ??
        dp.options.find((o) => o.kind === "endMinionPhase") ??
        dp.options[0]!;
      engine.choose(quiet.id);
    }
    const withdrew = engine.state.eventLog.find((e) => e.type === "Withdrew");
    expect(withdrew).toEqual({ type: "Withdrew", seat: "Alice", half: true });
    expect(engine.state.seats[0]!.victoryPoints).toBe(0.5);
    expect(engine.state.seats[2]!.victoryPoints).toBe(0);
    expect(engine.state.seats[2]!.pool).toBe(carolPool);
  });
});
