/**
 * Concession (VEKN 3.5, docs/meialua-ideas-design.md §9.4.9): every seat
 * still in but one concedes, and the game is "recorded as if the
 * remaining player had succeeded in ousting the conceding players in
 * sequence": 1 VP per conceder (p. 44) and 1 more as the last Methuselah
 * (3.7.2). The conceders keep their VPs and gain no ½ VP. The game win
 * follows 3.7.1, so it can go to a conceder, or to nobody.
 */

import { describe, expect, it } from "vitest";
import type { GameEvent, GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, concedeTo } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "./fixtures.ts";

const EXTRA = ["Dee", "Eve"];

/** Alice's master phase on a tournament table of `n` seats (2–5).
 *  Seats past Carol copy Carol's. */
function table(n: number, tournament = true): GameState {
  const state = threeSeatGame();
  for (const id of EXTRA.slice(0, Math.max(0, n - 3))) {
    const copy = structuredClone(state.seats[2]!);
    copy.id = id;
    copy.minions = copy.minions.map((m) => ({ ...m, id: `${id}-N`, controller: id }));
    state.seats.push(copy);
  }
  if (n === 2) state.seats[2]!.ousted = true;
  const tf = state.frames[0]!;
  if (tf.kind === "turn") {
    tf.seat = "Alice";
    tf.phase = "master";
    tf.unlockDone = true;
    tf.unlockAbilitiesDone = true;
    tf.edgeDone = true;
  }
  if (tournament) state.tournament = { timeLimitMs: null };
  return state;
}

const vp = (engine: VtesEngine): Record<string, number> =>
  Object.fromEntries(engine.state.seats.map((s) => [s.id, s.victoryPoints]));
const events = <T extends GameEvent["type"]>(engine: VtesEngine, type: T) =>
  engine.state.eventLog.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const winner = (engine: VtesEngine): string | null | undefined => events(engine, "GameEnded")[0]?.winner;

describe("scoring a concession (VEKN 3.5, 3.7.2)", () => {
  it.each([
    [5, { Alice: 0, Bob: 5, Carol: 0, Dee: 0, Eve: 0 }],
    [4, { Alice: 0, Bob: 4, Carol: 0, Dee: 0 }],
    [3, { Alice: 0, Bob: 3, Carol: 0 }],
    [2, { Alice: 0, Bob: 2, Carol: 0 }],
  ])("at %i seats, the remaining player gains 1 VP per conceder and 1 more", (n, expected) => {
    const engine = new VtesEngine(table(n), testRegistry);
    engine.choose(concedeTo("Bob"));
    expect(vp(engine)).toEqual(expected);
    expect(winner(engine)).toBe("Bob");
    expect(engine.decision()).toBeNull();
    // Every other seat still in is out; the remaining player is not.
    expect(engine.state.seats.filter((s) => !s.ousted).map((s) => s.id)).toEqual(["Bob"]);
  });

  it("ousts the conceders in prey order from the remaining player", () => {
    const engine = new VtesEngine(table(5), testRegistry);
    engine.choose(concedeTo("Carol"));
    expect(events(engine, "ConcessionAgreed")).toEqual([
      { type: "ConcessionAgreed", winner: "Carol", conceded: ["Dee", "Eve", "Alice", "Bob"] },
    ]);
    expect(events(engine, "Ousted").map((e) => e.seat)).toEqual(["Dee", "Eve", "Alice", "Bob"]);
  });

  it("gives the conceders no ½ VP, the remaining player no pool, and keeps VPs already won", () => {
    const state = table(4);
    state.seats[0]!.victoryPoints = 1;
    const pool = state.seats[1]!.pool;
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(concedeTo("Bob"));
    expect(vp(engine)).toEqual({ Alice: 1, Bob: 4, Carol: 0, Dee: 0 });
    expect(events(engine, "VictoryPointGained").every((e) => e.seat === "Bob" && !e.half)).toBe(true);
    // The oust's 6 pool is left out: the game is over (owner, §9.4.9).
    expect(events(engine, "PoolGained")).toEqual([]);
    expect(engine.state.seats[1]!.pool).toBe(pool);
    expect(events(engine, "DrawAgreed")).toEqual([]);
  });

  it("leaves no game win on a tie at the top (3.7.1)", () => {
    const state = table(4);
    state.seats[0]!.victoryPoints = 4;
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(concedeTo("Bob"));
    expect(vp(engine)).toMatchObject({ Alice: 4, Bob: 4 });
    expect(winner(engine)).toBeNull();
  });

  it("gives the game win to a conceder with more VP (3.7.1)", () => {
    const state = table(3);
    state.seats[0]!.victoryPoints = 4;
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(concedeTo("Bob"));
    expect(vp(engine)).toMatchObject({ Alice: 4, Bob: 3 });
    expect(winner(engine)).toBe("Alice");
  });

  it("can follow a time call: 'at any time' (3.5)", () => {
    const engine = new VtesEngine(table(3), testRegistry);
    engine.choose("table:timeUp");
    engine.choose(concedeTo("Carol"));
    expect(vp(engine)).toEqual({ Alice: 0, Bob: 0, Carol: 3 });
    expect(winner(engine)).toBe("Carol");
  });
});

describe("Life Boon and a concession", () => {
  const boon = (id: string, target: string): PermanentInPlay => ({
    card: { id, name: "Life Boon" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["Life Boon"],
    boonTarget: target,
  });

  it("a conceder's boon on the remaining player claims nothing: 'until you are being ousted'", () => {
    const state = table(3);
    state.seats[2]!.permanents.push(boon("lb", "Bob"));
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(concedeTo("Bob"));
    expect(vp(engine)).toEqual({ Alice: 0, Bob: 3, Carol: 0 });
    expect(events(engine, "VictoryPointGained").map((e) => e.seat)).toEqual(["Bob", "Bob", "Bob"]);
  });

  it("control: the same boon claims a point when its holder isn't being ousted", () => {
    const state = table(3);
    state.seats[2]!.permanents.push(boon("lb", "Bob"));
    const engine = new VtesEngine(state, testRegistry);
    engine.gainVictoryPoint("Bob");
    expect(vp(engine)).toMatchObject({ Bob: 0, Carol: 1 });
  });
});

describe("a concession is refused where it doesn't belong", () => {
  it("without tournament rules", () => {
    const engine = new VtesEngine(table(3, false), testRegistry);
    expect(() => engine.choose(concedeTo("Bob"))).toThrow(/no tournament rules/);
    expect(engine.state.commandLog).toEqual([]);
  });

  it("once the game is over", () => {
    const engine = new VtesEngine(table(3), testRegistry);
    engine.choose(concedeTo("Bob"));
    expect(() => engine.choose(concedeTo("Bob"))).toThrow(/game is over/);
  });

  it("to a seat that is ousted, or isn't a seat", () => {
    const engine = new VtesEngine(table(2), testRegistry);
    expect(() => engine.choose(concedeTo("Carol"))).toThrow(/isn't still in/);
    expect(() => engine.choose(concedeTo("Zed"))).toThrow(/isn't still in/);
    expect(engine.state.commandLog).toEqual([]);
    expect(events(engine, "ConcessionAgreed")).toEqual([]);
  });

  it("is never among a seat's options", () => {
    const engine = new VtesEngine(table(3), testRegistry);
    expect(engine.decision()!.options.some((o) => o.id.startsWith("table:concede"))).toBe(false);
  });
});

describe("a concession replays", () => {
  it("from the command log, to the same end", () => {
    const initial = table(4);
    const engine = new VtesEngine(structuredClone(initial), testRegistry);
    engine.choose(concedeTo("Dee"));
    const again = new VtesEngine(structuredClone(initial), testRegistry);
    for (const c of engine.state.commandLog) again.choose(c.option);
    expect(vp(again)).toEqual(vp(engine));
    expect(again.state.eventLog).toEqual(engine.state.eventLog);
  });
});
