/**
 * Bundle F, wave F11 — secret choices and changing seats
 * (docs/malkavian-design.md §15).
 *
 * Malkavian Game (101153), Game of Malkav (100800), Dramatic Upheaval
 * (100583). The table is Alice, Bob, Carol: Alice's prey is Bob, Bob's is
 * Carol, Carol's is Alice.
 */
import { describe, expect, it } from "vitest";
import type { GameEvent, GameState, LegalOption, SecretFrame, SeatState } from "../../src/engine/index.ts";
import { VtesEngine, predatorOf, preyOf, redactFor, viewFor } from "../../src/engine/index.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { seatColorFor } from "../../src/ui/chain.ts";
import { statsFrom } from "../../src/ui/stats.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import supported from "../../config/supported.json";

function seat(state: GameState, id: string): SeatState {
  const s = state.seats.find((x) => x.id === id);
  if (!s) throw new Error(`no seat ${id}`);
  return s;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function secret(state: GameState): SecretFrame | undefined {
  const f = state.frames.find((x) => x.kind === "secret");
  return f?.kind === "secret" ? f : undefined;
}
function take(engine: VtesEngine, prefix: string): void {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} for ${dp.seat}: ${dp.options.map((x) => x.id).join(", ")}`);
  runTrace(engine, [[dp.seat, o.id]]);
}
/** Pass (else the first option) until a decision offers `prefix`. */
function walkTo(engine: VtesEngine, prefix: string, limit = 80): boolean {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  return false;
}
/** Play a master, then pass the as-played window to its first secret pick. */
function play(engine: VtesEngine, prefix: string): void {
  take(engine, prefix);
  if (!walkTo(engine, "choice:")) throw new Error(`${prefix}: no secret choice followed`);
}
/** Alice's master phase, one master action, `card` in hand. */
function master(card: string, tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  const tf = state.frames.find((f) => f.kind === "turn")!;
  if (tf.kind === "turn") {
    tf.phase = "master";
    tf.masterActionsLeft = 1;
  }
  seat(state, "Alice").hand.push({ id: "mc", name: card });
  tweak(state);
  return { state, engine: new VtesEngine(state, testRegistry) };
}
const events = (state: GameState, type: GameEvent["type"]): GameEvent[] =>
  state.eventLog.filter((e) => e.type === type);
const RPS = ["rock", "paper", "scissors"];
const beats = (a: string, b: string): boolean =>
  (a === "rock" && b === "scissors") || (a === "scissors" && b === "paper") || (a === "paper" && b === "rock");

// ---------------------------------------------------------------------------

describe("F11 admission", () => {
  it("all three are supported", () => {
    for (const id of ["101153", "100800", "100583"]) {
      expect((supported as Record<string, boolean>)[id], id).toBe(true);
    }
  });
});

describe("the secret choice (§15.2)", () => {
  function started(): { state: GameState; engine: VtesEngine } {
    const g = master("Malkavian Game");
    play(g.engine, "play:Malkavian Game:-:Bob:");
    return g;
  }

  it("asks the player first, with the three answers and no pass", () => {
    const { engine } = started();
    expect(engine.decision()!.seat).toBe("Alice");
    expect(engine.decision()!.window).toBe("choice");
    expect(ids(engine).sort()).toEqual(
      RPS.map((a) => `choice:Malkavian Game:mc:secret.rps:${a}`).sort(),
    );
  });

  it("shows a seat its own pick and '?' for every other seat's", () => {
    const { state, engine } = started();
    take(engine, "choice:Malkavian Game:mc:secret.rps:rock");
    expect(engine.decision()!.seat).toBe("Bob");
    expect(secret(redactFor(state, "Alice"))!.picks).toEqual({ Alice: "rock" });
    expect(secret(redactFor(state, "Bob"))!.picks).toEqual({ Alice: "?" });
    expect(secret(redactFor(state, "Carol"))!.picks).toEqual({ Alice: "?" });
    // The command log names the answer in its option id: masked too.
    const last = (s: GameState) => s.commandLog[s.commandLog.length - 1]!.option;
    expect(last(redactFor(state, "Alice"))).toBe("choice:Malkavian Game:mc:secret.rps:rock");
    for (const viewer of ["Bob", "Carol"]) {
      expect(last(redactFor(state, viewer)), viewer).toBe("choice:Malkavian Game:mc:secret.rps:?");
      // Nothing in the log a peer sees names the answer either.
      expect(JSON.stringify(redactFor(state, viewer).eventLog), viewer).not.toContain("rock");
    }
    // The real state is untouched.
    expect(secret(state)!.picks).toEqual({ Alice: "rock" });
  });

  it("logs that a seat chose, never what, and reveals only after the last answer", () => {
    const { state, engine } = started();
    take(engine, "choice:Malkavian Game:mc:secret.rps:rock");
    expect(events(state, "SecretPicked")).toEqual([{ type: "SecretPicked", seat: "Alice", cardId: "mc" }]);
    expect(events(state, "SecretRevealed")).toEqual([]);
    take(engine, "choice:Malkavian Game:mc:secret.rps:scissors");
    expect(events(state, "SecretPicked").length).toBe(2);
    expect(events(state, "SecretRevealed")).toEqual([
      { type: "SecretRevealed", cardId: "mc", key: "secret.rps", picks: { Alice: "rock", Bob: "scissors" } },
    ]);
    expect(secret(state)).toBeUndefined();
  });

  it("cannot be passed", () => {
    const { engine } = started();
    expect(ids(engine)).not.toContain("pass");
    expect(() => runTrace(engine, [["Alice", "pass"]])).toThrow();
  });
});

describe("Malkavian Game (101153)", () => {
  it("is offered against each other standing Methuselah, never yourself", () => {
    const { engine } = master("Malkavian Game", (s) => {
      seat(s, "Carol").ousted = true;
    });
    const plays = ids(engine).filter((id) => id.startsWith("play:Malkavian Game"));
    expect(plays).toEqual(["play:Malkavian Game:-:Bob:mc"]);
  });

  it("is a master-phase card only", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "mc", name: "Malkavian Game" });
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((id) => id.startsWith("play:Malkavian Game"))).toBe(false);
  });

  it("each of the nine answer pairs: the winner steals 2, a tie plays again", () => {
    for (const a of RPS) {
      for (const b of RPS) {
        const { state, engine } = master("Malkavian Game");
        play(engine, "play:Malkavian Game:-:Bob:");
        const asked: string[] = [];
        asked.push(engine.decision()!.seat);
        take(engine, `choice:Malkavian Game:mc:secret.rps:${a}`);
        asked.push(engine.decision()!.seat);
        take(engine, `choice:Malkavian Game:mc:secret.rps:${b}`);
        const pair = `${a}/${b}`;
        expect(asked, pair).toEqual(["Alice", "Bob"]);
        expect(seat(state, "Carol").pool, pair).toBe(10);
        if (a === b) {
          expect(seat(state, "Alice").pool, pair).toBe(10);
          expect(seat(state, "Bob").pool, pair).toBe(10);
          expect(secret(state)?.round, pair).toBe(2);
          expect(engine.decision()!.seat, pair).toBe("Alice");
        } else {
          const aliceWins = beats(a, b);
          expect(seat(state, "Alice").pool, pair).toBe(aliceWins ? 12 : 8);
          expect(seat(state, "Bob").pool, pair).toBe(aliceWins ? 8 : 12);
          expect(secret(state), pair).toBeUndefined();
        }
      }
    }
  });

  it("each tie raises the stake by 1: 2, then 3, then 4", () => {
    const { state, engine } = master("Malkavian Game");
    play(engine, "play:Malkavian Game:-:Bob:");
    for (const tie of ["rock", "paper"]) {
      take(engine, `choice:Malkavian Game:mc:secret.rps:${tie}`);
      take(engine, `choice:Malkavian Game:mc:secret.rps:${tie}`);
    }
    expect(secret(state)!.round).toBe(3);
    // Each round's answers are hidden again until both are in.
    take(engine, "choice:Malkavian Game:mc:secret.rps:rock");
    expect(secret(redactFor(state, "Bob"))!.picks).toEqual({ Alice: "?" });
    take(engine, "choice:Malkavian Game:mc:secret.rps:paper");
    expect(seat(state, "Bob").pool).toBe(14);
    expect(seat(state, "Alice").pool).toBe(6);
    expect(events(state, "SecretRevealed").length).toBe(3);
  });

  it("steals no more than the loser has, and a loser on 0 is ousted", () => {
    const { state, engine } = master("Malkavian Game", (s) => {
      seat(s, "Bob").pool = 1;
    });
    play(engine, "play:Malkavian Game:-:Bob:");
    take(engine, "choice:Malkavian Game:mc:secret.rps:rock");
    take(engine, "choice:Malkavian Game:mc:secret.rps:scissors");
    expect(events(state, "PoolBurned")).toContainEqual({ type: "PoolBurned", seat: "Bob", amount: 1 });
    expect(events(state, "PoolGained")).toContainEqual({ type: "PoolGained", seat: "Alice", amount: 1 });
    expect(seat(state, "Bob").ousted).toBe(true);
    // Alice is Bob's predator: the point and the 6 pool (p. 37).
    expect(seat(state, "Alice").victoryPoints).toBe(1);
    expect(seat(state, "Alice").pool).toBe(17);
  });
});

describe("Game of Malkav (100800)", () => {
  function played(tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
    const g = master("Game of Malkav", tweak);
    play(g.engine, "play:Game of Malkav:");
    return g;
  }
  const answer = (engine: VtesEngine, n: number): void => take(engine, `choice:Game of Malkav:mc:secret.number:${n}`);

  it("the player chooses 1–6 and everyone else 1–5, in seating order", () => {
    const { engine } = played();
    const range = (top: number) => Array.from({ length: top }, (_, i) => `choice:Game of Malkav:mc:secret.number:${i + 1}`);
    expect(engine.decision()!.seat).toBe("Alice");
    expect(ids(engine)).toEqual(range(6));
    answer(engine, 1);
    expect(engine.decision()!.seat).toBe("Bob");
    expect(ids(engine)).toEqual(range(5));
    answer(engine, 1);
    expect(engine.decision()!.seat).toBe("Carol");
    expect(ids(engine)).toEqual(range(5));
  });

  it("a chain 1, 2, 3 gives gain 1, burn 2, burn 3", () => {
    const { state, engine } = played();
    answer(engine, 1);
    answer(engine, 2);
    answer(engine, 3);
    expect(seat(state, "Alice").pool).toBe(11);
    expect(seat(state, "Bob").pool).toBe(8);
    expect(seat(state, "Carol").pool).toBe(7);
  });

  it("two seats on the same number don't affect each other", () => {
    const { state, engine } = played();
    answer(engine, 2);
    answer(engine, 2);
    answer(engine, 5);
    expect(seat(state, "Alice").pool).toBe(12);
    expect(seat(state, "Bob").pool).toBe(12);
    expect(seat(state, "Carol").pool).toBe(15);
  });

  it("the player's 6 burns when anyone chose 5", () => {
    const { state, engine } = played();
    answer(engine, 6);
    answer(engine, 5);
    answer(engine, 1);
    expect(seat(state, "Alice").pool).toBe(4);
    expect(seat(state, "Bob").pool).toBe(15);
    expect(seat(state, "Carol").pool).toBe(11);
  });

  it("a seat and its prey ousted together: the point, not the 6 pool (p. 37)", () => {
    const { state, engine } = played((s) => {
      seat(s, "Bob").pool = 2;
      seat(s, "Carol").pool = 3;
    });
    answer(engine, 1);
    answer(engine, 2);
    answer(engine, 3);
    expect(seat(state, "Bob").ousted).toBe(true);
    expect(seat(state, "Carol").ousted).toBe(true);
    // Bob was ousted with his prey Carol: her point, and no 6 pool.
    expect(seat(state, "Bob").victoryPoints).toBe(1);
    expect(events(state, "PoolGained")).not.toContainEqual({ type: "PoolGained", seat: "Bob", amount: 6 });
    // Alice survives Bob, her prey: his point and the 6 pool.
    expect(events(state, "PoolGained")).toContainEqual({ type: "PoolGained", seat: "Alice", amount: 6 });
  });
});

describe("Dramatic Upheaval (100583)", () => {
  function called(tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "du", name: "Dramatic Upheaval" });
    tweak(state);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "play:Dramatic Upheaval:basic:V1:");
    expect(walkTo(engine, "terms:")).toBe(true);
    return { state, engine };
  }
  const order = (state: GameState) => state.seats.map((s) => s.id);
  /** Pass (or end) until the next turn begins; whose is it? */
  function nextTurn(state: GameState, engine: VtesEngine): string {
    for (let i = 0; i < 200; i++) {
      const tf = state.frames.find((f) => f.kind === "turn");
      if (tf?.kind === "turn" && tf.seat !== "Alice") return tf.seat;
      const dp = engine.decision();
      if (!dp) break;
      const pick = dp.options.find((o) => o.id === "pass") ?? dp.options.find((o) => o.id === "end") ?? dp.options[0]!;
      runTrace(engine, [[dp.seat, pick.id]]);
    }
    throw new Error("the turn never passed");
  }

  it("terms are another standing Methuselah, never the caller or an ousted seat", () => {
    expect(called().engine.decision()!.options.map((o) => o.id)).toEqual(["terms:Bob", "terms:Carol"]);
    const { engine } = called((s) => {
      seat(s, "Carol").ousted = true;
    });
    expect(ids(engine)).toEqual(["terms:Bob"]);
  });

  it("on success the two switch places, and prey, predator and the next turn follow", () => {
    const { state, engine } = called();
    const before = Object.fromEntries(
      state.seats.map((s) => [s.id, { pool: s.pool, hand: s.hand.length, minions: s.minions.map((m) => m.id) }]),
    );
    const colours = Object.fromEntries(state.seats.map((s) => [s.id, seatColorFor(state, s.id)]));
    runTrace(engine, [["Alice", "terms:Carol"], ["Alice", "vote:caller:for"]]);
    expect(walkTo(engine, "end")).toBe(true);
    expect(events(state, "SeatsSwitched")).toEqual([{ type: "SeatsSwitched", a: "Alice", b: "Carol" }]);
    expect(order(state)).toEqual(["Carol", "Bob", "Alice"]);
    expect(preyOf(state, "Alice")).toBe("Carol");
    expect(predatorOf(state, "Alice")).toBe("Bob");
    expect(preyOf(state, "Bob")).toBe("Alice");
    // Nothing else moved: each keeps their pool, hand and minions.
    for (const s of state.seats) {
      const was = before[s.id]!;
      expect(s.minions.map((m) => m.id), s.id).toEqual(was.minions);
      expect(s.hand.length, s.id).toBeLessThanOrEqual(was.hand);
    }
    expect(seat(state, "Bob").pool).toBe(before["Bob"]!.pool);
    expect(seat(state, "Carol").pool).toBe(before["Carol"]!.pool);
    // A colour follows the Methuselah, not the chair.
    for (const id of ["Alice", "Bob", "Carol"]) expect(seatColorFor(state, id), id).toBe(colours[id]);
    // The current turn stayed Alice's; the next goes to her new prey.
    expect(nextTurn(state, engine)).toBe("Carol");
  });

  it("a failed referendum moves nothing", () => {
    const { state, engine } = called();
    runTrace(engine, [["Alice", "terms:Carol"]]);
    expect(walkTo(engine, "end")).toBe(true);
    expect(events(state, "SeatsSwitched")).toEqual([]);
    expect(order(state)).toEqual(["Alice", "Bob", "Carol"]);
    expect(nextTurn(state, engine)).toBe("Bob");
  });

  it("the stats credit an oust from before a swap to the predator at the time", () => {
    // Bob is ousted while seated A B C (Alice his predator); then Alice and
    // Carol switch, so the table ends C B A, where Bob's predator would
    // read as Carol.
    const log: GameEvent[] = [
      { type: "TurnBegan", seat: "Alice", turnNumber: 1 },
      { type: "Ousted", seat: "Bob" },
      { type: "TurnBegan", seat: "Carol", turnNumber: 2 },
      { type: "SeatsSwitched", a: "Alice", b: "Carol" },
    ];
    const stats = statsFrom(log, ["Carol", "Bob", "Alice"]);
    const ousted = (id: string) => stats.find((s) => s.seat === id)!.preyOusted;
    expect(ousted("Alice")).toBe(1);
    expect(ousted("Carol")).toBe(0);
  });
});

describe("a random walk through all three", () => {
  // The fuzz deals one copy of every card into a long library, so these
  // three are almost never drawn there. Here they start in hand, and a
  // seeded random walker answers everything.
  it("never strands the loop, and reaches every reveal and a swap", () => {
    const reveals: Record<string, number> = {};
    let swaps = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { state, engine } = master("Malkavian Game", (s) => {
        const tf = s.frames.find((f) => f.kind === "turn")!;
        if (tf.kind === "turn") tf.masterActionsLeft = 2;
        seat(s, "Alice").hand.push({ id: "gm", name: "Game of Malkav" }, { id: "du", name: "Dramatic Upheaval" });
      });
      // xorshift32 in integer arithmetic: a float LCG overflows to 0.
      let x = Math.imul(seed, 2654435761) | 1;
      const next = (n: number): number => {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        return (x >>> 0) % n;
      };
      for (let step = 0; step < 300; step++) {
        const dp = engine.decision();
        if (!dp) break;
        const optionIds = dp.options.map((o) => o.id);
        expect(optionIds.length, `seed ${seed} step ${step}`).toBeGreaterThan(0);
        expect(new Set(optionIds).size, `seed ${seed} step ${step}`).toBe(optionIds.length);
        // Prefer the F11 cards, so the walk spends its steps on them.
        const ours = dp.options.filter((o) => /Malkavian Game|Game of Malkav|Dramatic Upheaval|^terms:|^vote:/.test(o.id));
        const from = ours.length > 0 && next(4) !== 0 ? ours : dp.options;
        runTrace(engine, [[dp.seat, from[next(from.length)]!.id]]);
        for (const s of state.seats) expect(s.pool, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      }
      for (const ev of events(state, "SecretRevealed")) {
        if (ev.type === "SecretRevealed") reveals[ev.key] = (reveals[ev.key] ?? 0) + 1;
      }
      swaps += events(state, "SeatsSwitched").length;
    }
    expect(reveals["secret.rps"] ?? 0).toBeGreaterThan(0);
    expect(reveals["secret.number"] ?? 0).toBeGreaterThan(0);
    expect(swaps).toBeGreaterThan(0);
  });
});

describe("the bots (§15.6)", () => {
  const optionsOf = (engine: VtesEngine): LegalOption[] => engine.decision()!.options;

  it("pick rock, paper and scissors at random, each from its own seed", () => {
    const { state, engine } = master("Malkavian Game");
    play(engine, "play:Malkavian Game:-:Bob:");
    const dp = engine.decision()!;
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const id = new HeuristicAgent({ seed }).decide(dp, optionsOf(engine), viewFor(state, "Alice"));
      seen.add(id.split(":").pop()!);
    }
    expect([...seen].sort()).toEqual(["paper", "rock", "scissors"]);
  });

  it("price a Game of Malkav number by its expected value", () => {
    const { state, engine } = master("Game of Malkav");
    play(engine, "play:Game of Malkav:");
    const dp = engine.decision()!;
    const view = viewFor(state, "Alice");
    const agent = new HeuristicAgent({ seed: 3 });
    const score = (n: number, ranges: string) =>
      agent.score(
        {
          id: `choice:Game of Malkav:mc:secret.number:${n}`,
          kind: "answerChoice",
          label: "",
          params: { answer: String(n), secret: "1", rivalRanges: ranges },
        },
        dp,
        view,
      );
    // Two rivals on 1–5: q is 0.36 from 2 up, so the value climbs with n.
    expect(agent.decide(dp, dp.options, view)).toBe("choice:Game of Malkav:mc:secret.number:6");
    // Four rivals (a five-seat table): anything above 1 loses on average.
    const five = [1, 2, 3, 4, 5, 6].map((n) => score(n, "5,5,5,5"));
    expect(five.indexOf(Math.max(...five))).toBe(0);
    // A pick that could oust is never made: at 3 pool, 3 and up are out.
    seat(state, "Alice").pool = 3;
    const poor = viewFor(state, "Alice");
    const at = (n: number) =>
      agent.score(
        { id: "x", kind: "answerChoice", label: "", params: { answer: String(n), secret: "1", rivalRanges: "5,5" } },
        dp,
        poor,
      );
    expect(at(3)).toBe(-1000);
    expect(at(6)).toBe(-1000);
    expect(at(1)).toBeGreaterThan(-1000);
    expect(at(2)).toBeGreaterThan(-1000);
  });

  it("play Malkavian Game only on the richest Methuselah, and only above the stake", () => {
    const { state, engine } = master("Malkavian Game", (s) => {
      seat(s, "Carol").pool = 14;
    });
    const dp = engine.decision()!;
    const agent = new HeuristicAgent({ seed: 1 });
    const play = (who: string) => dp.options.find((o) => o.id.startsWith(`play:Malkavian Game:-:${who}:`))!;
    const view = viewFor(state, "Alice");
    expect(agent.score(play("Bob"), dp, view)).toBe(-1000);
    expect(agent.score(play("Carol"), dp, view)).toBeGreaterThan(-1000);
    seat(state, "Alice").pool = 2;
    expect(agent.score(play("Carol"), dp, viewFor(state, "Alice"))).toBe(-1000);
  });

  it("call Dramatic Upheaval only for a weaker prey, and vote for it only when it helps them", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "du", name: "Dramatic Upheaval" });
    seat(state, "Carol").pool = 20;
    const engine = new VtesEngine(state, testRegistry);
    const dp = engine.decision()!;
    const agent = new HeuristicAgent({ seed: 1 });
    const play = dp.options.find((o) => o.id.startsWith("play:Dramatic Upheaval"))!;
    expect(play.kind === "playCard" && play.effects?.some((e) => e.tag === "seatSwap")).toBe(true);
    // Any swap leaves Alice preying on Carol (20) instead of Bob (10).
    expect(agent.score(play, dp, viewFor(state, "Alice"))).toBe(-1000);
    seat(state, "Carol").pool = 3;
    expect(agent.score(play, dp, viewFor(state, "Alice"))).toBeGreaterThan(-1000);

    take(engine, "play:Dramatic Upheaval:basic:V1:");
    expect(walkTo(engine, "terms:")).toBe(true);
    const terms = engine.decision()!;
    const termScore = (id: string) => agent.score(terms.options.find((o) => o.id === id)!, terms, viewFor(state, "Alice"));
    expect(termScore("terms:Carol")).toBeGreaterThan(termScore("terms:Bob") - 1e-9);
    expect(termScore("terms:Carol")).toBeGreaterThan(agent.score({ id: "t", kind: "chooseTerms", label: "", params: {} }, terms, viewFor(state, "Alice")));

    runTrace(engine, [["Alice", "terms:Carol"]]);
    const poll = engine.decision()!;
    const vote = (seatId: string, inFavor: boolean) =>
      agent.score(
        { id: `vote:caller:${inFavor ? "for" : "against"}`, kind: "castVote", label: "", source: "caller", inFavor, count: 1 } as LegalOption,
        poll,
        viewFor(state, seatId),
      );
    // Alice gains a weaker prey: FOR.
    expect(vote("Alice", true)).toBeGreaterThan(vote("Alice", false));
    // Bob is not one of the two: AGAINST.
    expect(vote("Bob", true)).toBeLessThan(vote("Bob", false));
  });
});
