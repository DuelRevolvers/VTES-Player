/**
 * Report a problem (docs/meialua-ideas-design.md §8.5).
 *
 * The claims worth making: a host's report replays to the same position,
 * through the same Load that opens a saved game; a guest's report holds
 * no command log, no RNG and no card another seat keeps hidden, and Load
 * refuses it with a reason rather than as "not a saved game".
 */

import { beforeAll, describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { FACE_DOWN, redactFor } from "../../src/engine/agent.ts";
import type { GameState } from "../../src/engine/index.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import type { SavedGame } from "../../src/ui/history.ts";
import { replay, savedGameFrom } from "../../src/ui/history.ts";
import { guestReport, hostReport, isGameReport, reportLog } from "../../src/ui/report.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import { PLATFORM_VERSION } from "../../src/version.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 60 };
const seats = config.decks.map((d) => d.seat);
const you = seats[0]!;

/** A file's trip: written as JSON, read back as JSON. */
const roundTrip = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

let transport: LocalTransport;
let save: SavedGame;
let real: GameState;

beforeAll(async () => {
  // One human seat, so the game STOPS mid-way with a real position.
  transport = new LocalTransport({ setup });
  for (const seat of seats.slice(1)) transport.setAgent(seat, new HeuristicAgent({ seed: 11 }));
  for (let i = 0; i < 60; i++) {
    const dp = transport.decision();
    if (!dp) break;
    const ids = dp.options.map((o) => o.id);
    const pick = ids.find((o) => o === "pass") ?? ids.find((o) => o === "end") ?? ids[0];
    if (!pick) break;
    await transport.choose(pick);
  }
  save = transport.history.snapshot();
  // The REAL state, every card named: what the host's engine holds.
  real = replay(save.setup, save.commands).state;
});

describe("a host's report", () => {
  it("replays to the same position through Load", () => {
    // The fixture has to have got somewhere, or this asserts nothing.
    expect(save.commands.length).toBeGreaterThan(0);
    expect(transport.decision(), "the game ended — nothing mid-game to report").not.toBeNull();

    const file = roundTrip(hostReport(save, transport.view(), "the bot skipped my block"));
    expect(isGameReport(file)).toBe(true);
    const loaded = savedGameFrom(file);
    const reloaded = new LocalTransport({ setup: loaded.setup, commands: loaded.commands });
    const before = transport.view();
    const after = reloaded.view();
    expect(after.commandLog.length).toBe(before.commandLog.length);
    expect(after.seats.map((s) => s.pool)).toEqual(before.seats.map((s) => s.pool));
    expect(reloaded.decision()?.seat).toBe(transport.decision()?.seat);
  });

  it("carries the version, the player's words and the log their screen showed", () => {
    const report = hostReport(save, transport.view(), "the bot skipped my block");
    expect(report.platformVersion).toBe(PLATFORM_VERSION);
    expect(report.description).toBe("the bot skipped my block");
    expect(report.log.length).toBeGreaterThan(0);
    expect(report.log).toEqual(reportLog(transport.view()));
    // A host's report has the game and no guest half.
    expect(report.guest).toBeUndefined();
  });
});

describe("a guest's report", () => {
  // What a seated guest holds: its seat's redacted state. The command
  // log is left IN here on purpose — the wire drops it, but the report
  // must not depend on the sender having done so.
  const guestState = (): GameState => redactFor(real, you);

  it("holds no command log, no RNG and no saved game", () => {
    expect(guestState().commandLog.length, "the fixture must carry a log to strip").toBeGreaterThan(0);
    const report = guestReport(you, guestState(), "");
    const file = roundTrip(report) as Record<string, unknown>;
    expect(isGameReport(file)).toBe(true);
    expect(report.save).toBeUndefined();
    const state = (file["guest"] as { state: Record<string, unknown> }).state;
    expect(state).not.toHaveProperty("commandLog");
    expect(state).not.toHaveProperty("rngState");
    expect(JSON.stringify(file)).not.toContain('"commands"');
  });

  it("holds no card another seat keeps hidden", () => {
    const report = guestReport(you, guestState(), "");
    const others = report.guest!.state.seats.filter((s) => s.id !== you);
    expect(others.length).toBeGreaterThan(0);
    for (const seat of others) {
      // The fixture: each other seat really holds named cards.
      const realSeat = real.seats.find((s) => s.id === seat.id)!;
      expect(realSeat.hand.some((c) => c.name !== FACE_DOWN)).toBe(true);
      expect(seat.hand.every((c) => c.name === FACE_DOWN)).toBe(true);
      expect(seat.library.every((c) => c.name === FACE_DOWN)).toBe(true);
      expect(seat).not.toHaveProperty("deckList");
    }
  });

  it("is refused by Load, with the reason", () => {
    const file = roundTrip(guestReport(you, guestState(), ""));
    expect(() => savedGameFrom(file)).toThrow("guest's seat");
  });
});

describe("what is not a report", () => {
  const good = (): Record<string, unknown> =>
    roundTrip(hostReport(save, transport.view(), "x")) as Record<string, unknown>;

  it("refuses a report with both halves, or neither", () => {
    expect(isGameReport({ ...good(), guest: { seat: you, state: {} } })).toBe(false);
    const { save: _s, ...neither } = good();
    expect(isGameReport(neither)).toBe(false);
  });

  it("refuses a report whose save is not a saved game", () => {
    const bad = { ...good(), save: { version: 2 } };
    expect(isGameReport(bad)).toBe(false);
    // Not blamed on a guest: this report had a save, and it is broken.
    expect(() => savedGameFrom(bad)).toThrow("that file is not a saved game");
  });

  it("still says a stranger's file is not a saved game", () => {
    expect(() => savedGameFrom({ hello: 1 })).toThrow("that file is not a saved game");
  });
});
