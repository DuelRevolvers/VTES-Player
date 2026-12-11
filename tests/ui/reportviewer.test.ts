/**
 * The report viewer (docs/meialua-ideas-design.md §8.5).
 *
 * The claims worth making: every position the viewer shows is exactly the
 * state a replay to that point gives, whichever way it got there (forward
 * on the live engine, back from a checkpoint, a jump across one); nobody
 * can choose and no bot acts; a command that will not replay stops the
 * viewer at the decision before it, with the reason; a guest's report is
 * a still picture.
 */

import { beforeAll, describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { GameState } from "../../src/engine/index.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import type { SavedGame } from "../../src/ui/history.ts";
import { freshEngine, replay } from "../../src/ui/history.ts";
import { replayBarMarkup } from "../../src/ui/render.ts";
import type { ReplayBarView } from "../../src/ui/render.ts";
import { CHECKPOINT_EVERY, ReplayTransport } from "../../src/ui/replay.ts";
import { guestReport, guestStateOf, hostReport, openedReportFrom } from "../../src/ui/report.ts";
import { PLATFORM_VERSION } from "../../src/version.ts";
import { redactFor } from "../../src/engine/agent.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 60 };
const seats = config.decks.map((d) => d.seat);

/** States compared as the file would carry them. */
const plain = (s: GameState): unknown => JSON.parse(JSON.stringify(s));
const at = (n: number): unknown => plain(replay(save.setup, save.commands.slice(0, n)).state);

let save: SavedGame;

beforeAll(() => {
  // Long enough to cross several checkpoints, so Back has to use them.
  const engine = freshEngine(setup);
  for (let i = 0; i < CHECKPOINT_EVERY * 3 + 7; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const ids = dp.options.map((o) => o.id);
    const pick = ids.find((o) => o === "pass") ?? ids.find((o) => o === "end") ?? ids[0];
    if (!pick) break;
    engine.choose(pick);
  }
  save = { version: 1, setup, commands: [...engine.state.commandLog] };
});

describe("stepping through a host's game", () => {
  it("opens at End, where the report was made", () => {
    // The fixture must cross checkpoints, or the Back test below proves
    // nothing about them.
    expect(save.commands.length).toBeGreaterThan(CHECKPOINT_EVERY * 2);
    const rv = new ReplayTransport({ save });
    expect(rv.failure).toBeNull();
    expect(rv.total).toBe(save.commands.length);
    expect(rv.position).toBe(rv.total);
    expect(plain(rv.view())).toEqual(at(rv.total));
    expect(rv.nextMove()).toBeNull();
  });

  it("shows the replayed state at every position, however it got there", () => {
    const rv = new ReplayTransport({ save });
    const total = rv.total;
    // Back from End: a checkpoint, then forward to one short of End.
    rv.back();
    expect(rv.position).toBe(total - 1);
    expect(plain(rv.view())).toEqual(at(total - 1));
    // Across a checkpoint boundary, both sides of it, and onto it.
    for (const n of [CHECKPOINT_EVERY + 1, CHECKPOINT_EVERY - 1, CHECKPOINT_EVERY, 2 * CHECKPOINT_EVERY + 3, 1]) {
      rv.goTo(n);
      expect(rv.position).toBe(n);
      expect(plain(rv.view()), `position ${n}`).toEqual(at(n));
    }
    // Start is the deal; Forward from it is one command.
    rv.start();
    expect(plain(rv.view())).toEqual(plain(freshEngine(setup).state));
    rv.forward();
    expect(plain(rv.view())).toEqual(at(1));
    rv.end();
    expect(plain(rv.view())).toEqual(at(total));
  });

  it("names the next decision as the table offered it", () => {
    const rv = new ReplayTransport({ save });
    rv.goTo(3);
    const cmd = save.commands[3]!;
    const live = replay(save.setup, save.commands.slice(0, 3)).decision();
    const offered = live?.options.find((o) => o.id === cmd.option);
    expect(offered, "the fixture's next command is not on the live list").toBeDefined();
    expect(rv.nextMove()).toEqual({ seat: cmd.seat, label: offered!.label });
    expect(rv.nextSeat()).toBe(cmd.seat);
  });

  it("offers nobody a choice, refuses one, and has no history", async () => {
    const rv = new ReplayTransport({ save });
    for (const n of [0, 5, rv.total - 1]) {
      rv.goTo(n);
      // A live game at this point HAS a decision; the viewer offers none.
      expect(replay(save.setup, save.commands.slice(0, n)).decision()).not.toBeNull();
      expect(rv.decision()).toBeNull();
    }
    await expect(rv.choose(save.commands[rv.position]!.option)).rejects.toThrow("read-only");
    expect(rv.position).toBe(rv.total - 1);
    expect(rv.history).toBeNull();
  });

  it("does not move by itself: no bot acts", async () => {
    const rv = new ReplayTransport({ save });
    rv.start();
    let changed = 0;
    rv.onChanged(() => changed++);
    await new Promise((r) => setTimeout(r, 50));
    expect(changed).toBe(0);
    expect(rv.position).toBe(0);
    expect(rv.view().commandLog).toHaveLength(0);
  });

  it("marks one step forward as playable and anything else as a jump", () => {
    const rv = new ReplayTransport({ save });
    rv.start();
    expect(rv.lastMove).toBe("jump");
    rv.forward();
    expect(rv.lastMove).toBe("forward");
    rv.back();
    expect(rv.lastMove).toBe("jump");
  });
});

describe("a command that will not replay", () => {
  it("stops the viewer at the decision before it, with the reason", () => {
    const broken = 7;
    const bad: SavedGame = {
      ...save,
      commands: save.commands.map((c, i) => (i === broken ? { ...c, option: "no-such-option" } : c)),
    };
    const rv = new ReplayTransport({ save: bad });
    expect(rv.failure?.at).toBe(broken);
    expect(rv.failure?.reason).toContain("illegal option");
    expect(rv.total).toBe(broken);
    expect(rv.position).toBe(broken);
    expect(plain(rv.view())).toEqual(at(broken));
    // Forward goes no further than the last good decision.
    rv.forward();
    expect(rv.position).toBe(broken);
    rv.goTo(broken + 5);
    expect(rv.position).toBe(broken);
  });
});

describe("opening a file", () => {
  const real = (): GameState => replay(save.setup, save.commands).state;

  it("opens a host's report and a plain saved game as games", () => {
    const host = JSON.parse(JSON.stringify(hostReport(save, real(), "it skipped my block")));
    const opened = openedReportFrom(host);
    expect(opened.kind).toBe("game");
    expect(opened.kind === "game" && opened.report?.description).toBe("it skipped my block");
    const plainSave = openedReportFrom(JSON.parse(JSON.stringify(save)));
    expect(plainSave.kind === "game" && plainSave.report).toBeNull();
  });

  it("opens a guest's report as a still picture of that seat's view", () => {
    const seat = seats[1]!;
    const guest = JSON.parse(JSON.stringify(guestReport(seat, redactFor(real(), seat), "")));
    const opened = openedReportFrom(guest);
    if (opened.kind !== "guest") throw new Error(`opened as ${opened.kind}`);
    const rv = new ReplayTransport({ state: guestStateOf(opened.report) });
    expect(rv.still).toBe(true);
    expect(rv.total).toBe(0);
    expect(rv.decision()).toBeNull();
    expect(rv.nextMove()).toBeNull();
    const before = plain(rv.view());
    rv.forward();
    rv.end();
    expect(plain(rv.view())).toEqual(before);
    // It holds no command log, so it cannot carry another seat's choices.
    expect(rv.view().commandLog).toEqual([]);
  });

  it("refuses anything else, and says what it wanted", () => {
    expect(() => openedReportFrom({ hello: 1 })).toThrow("not a report or a saved game");
    expect(() => openedReportFrom({ kind: "vtes-report", reportVersion: 1 })).toThrow(
      "not a report or a saved game",
    );
  });
});

describe("the viewer's bar", () => {
  const base: ReplayBarView = {
    position: 0,
    total: 10,
    still: false,
    next: { seat: "A", label: "Pass" },
    failure: null,
    description: "",
    platformVersion: PLATFORM_VERSION,
    createdAt: "2026-12-11T09:00:00.000Z",
    seats: ["A", "B"],
    handSeat: "B",
  };

  it("disables the way back at Start and the way on at End", () => {
    const start = replayBarMarkup(base);
    expect(start).toMatch(/id="rv-back" disabled/);
    expect(start).not.toMatch(/id="rv-fwd" disabled/);
    expect(start).toContain("Decision 0 of 10");
    const end = replayBarMarkup({ ...base, position: 10, next: null });
    expect(end).toMatch(/id="rv-fwd" disabled/);
    expect(end).not.toMatch(/id="rv-back" disabled/);
    expect(end).toContain("where the report was made");
  });

  it("marks the open hand, and warns only when the platform differs", () => {
    const html = replayBarMarkup(base);
    expect(html).toMatch(/class="rv-hand on" data-seat="B"/);
    expect(html).not.toMatch(/class="rv-hand on" data-seat="A"/);
    expect(html).not.toContain("may not match");
    expect(replayBarMarkup({ ...base, platformVersion: "0.0.1" })).toContain("may not match");
  });

  it("gives a guest's report no step buttons", () => {
    const html = replayBarMarkup({ ...base, still: true, total: 0, seats: [] });
    expect(html).not.toContain("rv-fwd");
    expect(html).not.toContain("rv-back");
    expect(html).toContain("guest's seat");
  });

  it("says why a replay stopped short", () => {
    const html = replayBarMarkup({ ...base, total: 7, failure: { at: 7, reason: "illegal option" } });
    expect(html).toContain("decision 8 would not replay");
  });
});
