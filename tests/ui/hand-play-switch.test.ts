/**
 * The host's "Play cards by hand" switch
 * (docs/hand-play-built-cards-design.md §7, step 1 of §11): the command, the
 * state, the event, the registry seam, saves and replays, and rewinds. What
 * the options do is in `tests/cards/hand-play-built*.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { DecisionPoint, GameState, HandlerRegistry } from "../../src/engine/index.ts";
import {
  HAND_PLAY_OFF,
  HAND_PLAY_ON,
  VtesEngine,
  handPlayBuiltOn,
  turnSeatOf,
} from "../../src/engine/index.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { GameLog, MemorySink } from "../../src/ui/gamelog.ts";
import type { SavedGame } from "../../src/ui/history.ts";
import { decisionsIn, freshEngine, isSavedGame, replay, undoToActionStart } from "../../src/ui/history.ts";
import { CHECKPOINT_EVERY, ReplayTransport } from "../../src/ui/replay.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };

const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x));
const ids = (dp: DecisionPoint | null): string[] => (dp?.options ?? []).map((o) => o.id);
const optionsLogged = (s: GameState): string[] => s.commandLog.map((c) => c.option);

/** A walk that plays cards, bleeds and blocks, the same way every time. */
function picker(seed: number): (n: number) => number {
  let x = seed;
  return (n) => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x % n;
  };
}

async function walk(t: LocalTransport, moves: number, pick = picker(7)): Promise<void> {
  for (let i = 0; i < moves; i++) {
    const dp = t.decision();
    if (!dp) throw new Error("the game ended before the walk did");
    await t.choose(dp.options[pick(dp.options.length)]!.id);
  }
}

describe("the command", () => {
  it("works with no tournament rules, and leaves the pending decision as it was", () => {
    const engine = freshEngine(setup);
    expect(engine.state.tournament).toBeUndefined();
    const before = plain(engine.decision());
    const seat = engine.decision()!.seat;
    const { decisionSeq, rngState } = engine.state;

    engine.choose(HAND_PLAY_ON);
    expect(engine.state.handPlayBuilt).toEqual({ on: true });
    expect(plain(engine.decision())).toEqual(before);
    expect(engine.state.commandLog.at(-1)).toEqual({ seq: decisionSeq, seat, option: HAND_PLAY_ON });
    expect(engine.state.eventLog.at(-1)).toEqual({ type: "HandPlaySwitched", on: true });

    engine.choose(HAND_PLAY_OFF);
    expect(engine.state.handPlayBuilt).toEqual({ on: false });
    expect(plain(engine.decision())).toEqual(before);
    expect(engine.state).toMatchObject({ decisionSeq, rngState });
  });

  it("is never among the options", () => {
    const engine = freshEngine(setup);
    engine.choose(HAND_PLAY_ON);
    expect(ids(engine.decision()).filter((id) => id.startsWith("table:"))).toEqual([]);
  });

  it("does nothing and logs nothing for the setting it already has", () => {
    const engine = freshEngine(setup);
    engine.decision();
    const untouched = plain(engine.state);
    // Off, on a game that never used it: still absent, not `{ on: false }`.
    engine.choose(HAND_PLAY_OFF);
    expect(plain(engine.state)).toEqual(untouched);
    engine.choose(HAND_PLAY_ON);
    const once = plain(engine.state);
    engine.choose(HAND_PLAY_ON);
    expect(plain(engine.state)).toEqual(once);
  });
});

describe("the registry seam", () => {
  it("builds the registry again at each switch, from the state with the new setting", () => {
    const other: HandlerRegistry = { ...testRegistry };
    const seen: Array<boolean | undefined> = [];
    const engine = new VtesEngine(threeSeatGame(), testRegistry, (state) => {
      seen.push(state.handPlayBuilt?.on);
      return state.handPlayBuilt?.on ? other : testRegistry;
    });
    expect(engine.registry).toBe(testRegistry);
    engine.choose(HAND_PLAY_ON);
    expect(engine.registry).toBe(other);
    engine.choose(HAND_PLAY_ON);
    engine.choose(HAND_PLAY_OFF);
    expect(engine.registry).toBe(testRegistry);
    expect(seen).toEqual([true, false]);
  });

  it("leaves an engine with no builder on the registry it has", () => {
    const engine = new VtesEngine(threeSeatGame(), testRegistry);
    engine.choose(HAND_PLAY_ON);
    expect(engine.registry).toBe(testRegistry);
    expect(handPlayBuiltOn(engine.state)).toBe(true);
  });
});

describe("used, and then off", () => {
  it("offers the same options, for the same reasons, all through a game with real decks", () => {
    const never = freshEngine(setup);
    const off = freshEngine(setup);
    off.choose(HAND_PLAY_ON);
    off.choose(HAND_PLAY_OFF);
    const pick = picker(3);
    let plays = 0;
    for (let i = 0; i < 400; i++) {
      const a = never.decision();
      const b = off.decision();
      expect(plain(b)).toEqual(plain(a));
      if (!a) break;
      plays += a.options.some((o) => o.kind === "playCard") ? 1 : 0;
      const id = a.options[pick(a.options.length)]!.id;
      never.choose(id);
      off.choose(id);
    }
    // The walk has to meet cards that can be played, or it proves nothing.
    expect(plays).toBeGreaterThan(20);
  });
});

describe("saves and replays", () => {
  it("replays a game that used the switch both ways to the identical state", async () => {
    const t = new LocalTransport({ setup, omniscient: true });
    const pick = picker(7);
    await walk(t, 30, pick);
    t.setHandPlay(true);
    await walk(t, 40, pick);
    t.setHandPlay(false);
    await walk(t, 25, pick);
    t.setHandPlay(true);
    await walk(t, 10, pick);

    const save = plain(t.history.snapshot()) as SavedGame;
    expect(isSavedGame(save)).toBe(true);
    expect(save.version).toBe(1);
    expect(plain(replay(save.setup, save.commands).state)).toEqual(plain(t.view()));

    const loaded = new LocalTransport({ setup, omniscient: true });
    await loaded.history.load(save);
    expect(plain(loaded.view())).toEqual(plain(t.view()));
    expect(handPlayBuiltOn(loaded.view())).toBe(true);
  });

  it("loads a save from before the switch, with the field absent, and can turn it on", async () => {
    const t = new LocalTransport({ setup, omniscient: true });
    await walk(t, 25);
    const old = plain(t.history.snapshot()) as SavedGame;
    expect(JSON.stringify(old)).not.toContain("handPlay");

    const loaded = new LocalTransport({ setup: old.setup, commands: old.commands, omniscient: true });
    expect("handPlayBuilt" in loaded.view()).toBe(false);
    expect(plain(loaded.view())).toEqual(plain(t.view()));
    loaded.setHandPlay(true);
    expect(handPlayBuiltOn(loaded.view())).toBe(true);
  });

  it("steps through a report across the switch, back from a checkpoint too", async () => {
    const t = new LocalTransport({ setup, omniscient: true });
    const pick = picker(7);
    const at = CHECKPOINT_EVERY - 5;
    await walk(t, at, pick);
    t.setHandPlay(true);
    await walk(t, 20, pick);
    t.setHandPlay(false);
    await walk(t, 5, pick);
    const save = t.history.snapshot();
    const rv = new ReplayTransport({ save });
    expect(rv.failure).toBeNull();
    // Each position shows the setting as it was THEN, not the last one.
    for (const n of [at, at + 1, CHECKPOINT_EVERY + 3, at + 21, at + 22]) {
      rv.end();
      rv.goTo(n);
      expect(plain(rv.view()), `position ${n}`).toEqual(plain(replay(setup, save.commands.slice(0, n)).state));
      expect(handPlayBuiltOn(rv.view()), `position ${n}`).toBe(n > at && n < at + 22);
    }
    rv.goTo(at);
    expect(rv.nextMove()?.label).toBe("the host turns on Play cards by hand");
  });
});

describe("a rewind steps over the switch, and the switch keeps its last setting", () => {
  /** 30 moves, a copy of the state, and one more. */
  async function oneMoveOn(): Promise<{ t: LocalTransport; before: GameState }> {
    const t = new LocalTransport({ setup, omniscient: true });
    const pick = picker(7);
    await walk(t, 30, pick);
    const before = structuredClone(t.view());
    await walk(t, 1, pick);
    return { t, before };
  }
  /** The state without the switch's own marks. */
  const game = (s: GameState): unknown => {
    const { handPlayBuilt: _on, commandLog, eventLog, ...rest } = s;
    return plain({
      ...rest,
      commandLog: commandLog.filter((c) => !c.option.startsWith("table:handPlay")),
      eventLog: eventLog.filter((e) => e.type !== "HandPlaySwitched"),
    });
  };

  it("undoes the last move right after the switch, and keeps the switch", async () => {
    const { t, before } = await oneMoveOn();
    t.setHandPlay(true);
    await t.history.undo();
    expect(game(t.view())).toEqual(game(before));
    expect(handPlayBuiltOn(t.view())).toBe(true);
    expect(optionsLogged(t.view())).toEqual([...optionsLogged(before), HAND_PLAY_ON]);
    // And what is left is still a game that replays.
    const { commands } = t.history.snapshot();
    expect(plain(replay(setup, commands).state)).toEqual(plain(t.view()));
  });

  it("sends only the last setting again, after several uses", async () => {
    const { t, before } = await oneMoveOn();
    for (const on of [true, false, true, false]) t.setHandPlay(on);
    await t.history.undo();
    // Off is what an unused switch means, so there is nothing to send.
    expect(plain(t.view())).toEqual(plain(before));
  });

  it("leaves a switch from before the move where it was", async () => {
    const t = new LocalTransport({ setup, omniscient: true });
    const pick = picker(7);
    await walk(t, 30, pick);
    t.setHandPlay(true);
    const before = structuredClone(t.view());
    await walk(t, 1, pick);
    await t.history.undo();
    expect(plain(t.view())).toEqual(plain(before));
  });

  it("counts decisions, not commands, for an undo of several moves", async () => {
    const t = new LocalTransport({ setup, omniscient: true });
    const pick = picker(7);
    await walk(t, 20, pick);
    t.setHandPlay(true);
    await walk(t, 5, pick);
    t.setHandPlay(false);
    await walk(t, 5, pick);
    await t.history.undo(8);
    expect(decisionsIn(t.view().commandLog)).toBe(22);
    expect(handPlayBuiltOn(t.view())).toBe(false);
    await t.history.undo(100);
    expect(decisionsIn(t.view().commandLog)).toBe(0);
    expect(t.history.canUndo()).toBe(false);
  });

  it("offers no undo when the switch is all there is to take back", () => {
    const t = new LocalTransport({ setup, omniscient: true });
    t.setHandPlay(true);
    expect(t.history.canUndo()).toBe(false);
  });

  it("undoes to the start of the action, switch and all", async () => {
    const t = new LocalTransport({ setup, omniscient: true });
    const inAction = (s: GameState): boolean => s.frames.some((f) => f.kind === "action");
    const pick = picker(7);
    for (let i = 0; i < 600 && !inAction(t.view()); i++) await walk(t, 1, pick);
    expect(inAction(t.view())).toBe(true);
    const plainUndo = undoToActionStart(setup, t.history.snapshot().commands);
    t.setHandPlay(true);
    await t.history.undoToActionStart();
    expect(inAction(t.view())).toBe(false);
    expect(game(t.view())).toEqual(game(plainUndo.state));
    expect(handPlayBuiltOn(t.view())).toBe(true);
  });

  it("previews the rewind it takes, and marks only events that go", async () => {
    const { t, before } = await oneMoveOn();
    t.setHandPlay(true);
    const target = t.history.rewindTarget!("undo");
    expect(target).toEqual({ decisions: 30, events: before.eventLog.length });
    await t.history.undo();
    expect(decisionsIn(t.view().commandLog)).toBe(target.decisions);
  });

  it("ends when a bot leads and only the switch is left", async () => {
    const lead = freshEngine(setup).decision()!.seat;
    const seats = setup.decks.map((d) => d.seat);
    const t = new LocalTransport({ setup, omniscient: true, agents: { [lead]: new HeuristicAgent() } });
    expect(seats).toContain(t.decision()!.seat);
    t.setHandPlay(true);
    await t.history.undo();
    expect(t.decision()!.seat).not.toBe(lead);
    expect(handPlayBuiltOn(t.view())).toBe(true);
  });

  it("is off again after a restart, which is a new game", async () => {
    const { t } = await oneMoveOn();
    t.setHandPlay(true);
    await t.history.restart();
    // Compared with a table just dealt, which has been asked its decision.
    expect(plain(t.view())).toEqual(plain(new LocalTransport({ setup, omniscient: true }).view()));
    expect("handPlayBuilt" in t.view()).toBe(false);
  });

  it("keeps the log file a replay of the game", async () => {
    const sink = new MemorySink();
    const t = new LocalTransport({ setup, omniscient: true, log: new GameLog(sink, setup) });
    const pick = picker(7);
    await walk(t, 12, pick);
    t.setHandPlay(true);
    await t.history.undo();
    await walk(t, 3, pick);
    await t.history.undo(2);
    // Read the file as a person would: take the ids in order, and cut back
    // to the number each rewind names.
    const read: string[] = [];
    for (const line of sink.text.split("\n")) {
      const back = /~~ rewound to decision (\d+) ~~/.exec(line);
      if (back) read.length = Number(back[1]);
      const id = /^ {8}> (.+)$/.exec(line);
      if (id) read.push(id[1]!);
    }
    expect(read).toEqual(optionsLogged(t.view()));
    expect(sink.text).toContain("The host turned on Play cards by hand for the whole table.");
  });
});

describe("LocalTransport.setHandPlay", () => {
  it("does nothing for the current setting: no command, no event, no repaint", () => {
    const t = new LocalTransport({ setup, omniscient: true });
    let repaints = 0;
    t.onChanged(() => repaints++);
    t.setHandPlay(false);
    expect(repaints).toBe(0);
    t.setHandPlay(true);
    expect(repaints).toBe(1);
    t.setHandPlay(true);
    expect(repaints).toBe(1);
    expect(optionsLogged(t.view())).toEqual([HAND_PLAY_ON]);
  });

  it("does nothing once the table is left or the game is over", async () => {
    const left = new LocalTransport({ setup, omniscient: true });
    left.close();
    left.setHandPlay(true);
    expect(left.view().commandLog).toEqual([]);

    const over = new LocalTransport({ setup: { ...setup, maxTurns: 1 }, omniscient: true });
    for (let i = 0; i < 4000 && over.decision(); i++) {
      const dp = over.decision()!;
      const quiet = dp.options.find((o) => o.kind === "pass" || o.kind === "endMinionPhase") ?? dp.options[0]!;
      await over.choose(quiet.id);
    }
    expect(over.decision()).toBeNull();
    const ended = plain(over.view());
    over.setHandPlay(true);
    expect(plain(over.view())).toEqual(ended);
  });
});

describe("whatever is being timed runs on", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const lead = freshEngine(setup).decision()!.seat;

  it("holds a bot's move for the time it had left", () => {
    const t = new LocalTransport({
      setup,
      omniscient: true,
      agents: { [lead]: new HeuristicAgent() },
      openingDelayMs: 1_000,
    });
    expect(t.isThinking).toBe(true);
    vi.advanceTimersByTime(600);
    t.setHandPlay(true);
    expect(t.isThinking).toBe(true);
    expect(optionsLogged(t.view())).toEqual([HAND_PLAY_ON]);
    vi.advanceTimersByTime(399);
    expect(decisionsIn(t.view().commandLog)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(decisionsIn(t.view().commandLog)).toBeGreaterThan(0);
    t.close();
  });

  it("neither restarts the pass clock nor gives back a used Wait", async () => {
    const t = new LocalTransport({ setup, omniscient: true, passTimeoutMs: 10_000 });
    for (let i = 0; i < 4000 && t.passClockMs() === null; i++) {
      const dp = t.decision()!;
      const next =
        dp.options.find((o) => o.id.startsWith("bleed:")) ??
        dp.options.find((o) => o.kind === "pass") ??
        dp.options.find((o) => o.kind === "endMinionPhase") ??
        dp.options[0]!;
      await t.choose(next.id);
    }
    const dp = t.decision()!;
    expect(dp.seat).not.toBe(turnSeatOf(t.view()));
    expect(t.passClockMs()).toBe(10_000);
    vi.advanceTimersByTime(4_000);
    t.passWait();
    expect(t.passClockMs()).toBe(16_000);
    t.setHandPlay(true);
    expect(t.passClockMs()).toBe(16_000);
    expect(t.passWaitOpen()).toBe(false);
    // It still passes for them, on time.
    vi.advanceTimersByTime(16_000);
    expect(optionsLogged(t.view()).slice(-2)).toEqual([HAND_PLAY_ON, "pass"]);
    t.close();
  });

  it("does not draw a waiting auto-pass a new wait", async () => {
    const autoPass = Object.fromEntries(setup.decks.map((d) => [d.seat, true]));
    const t = new LocalTransport({ setup, omniscient: true, autoPass, autoPassDelayMs: [1_000, 1_000] });
    const lone = (): boolean => ids(t.decision()).join() === "pass";
    const pick = picker(7);
    for (let i = 0; i < 600 && !lone(); i++) await walk(t, 1, pick);
    expect(lone()).toBe(true);
    const moves = decisionsIn(t.view().commandLog);
    vi.advanceTimersByTime(600);
    t.setHandPlay(true);
    vi.advanceTimersByTime(399);
    expect(decisionsIn(t.view().commandLog)).toBe(moves);
    vi.advanceTimersByTime(1);
    expect(decisionsIn(t.view().commandLog)).toBe(moves + 1);
    t.close();
  });
});
