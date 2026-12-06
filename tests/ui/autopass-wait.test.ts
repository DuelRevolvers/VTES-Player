/**
 * An auto-pass waits like a person (docs/meialua-ideas-design.md §2.2,
 * owner ruling 2026-12-04: a random 1 to 3 seconds).
 *
 * A pass that came back instantly told every screen at the table that the
 * seat had nothing to play. The wait is drawn from `Math.random`, never
 * from the game's random state, and the answer is still an ordinary `pass`
 * command — so a replay of the saved game is the same game.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { AUTO_PASS_DELAY_MS, LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };

const lonePass = (t: LocalTransport): boolean => {
  const dp = t.decision();
  return dp !== null && dp.options.length === 1 && dp.options[0]!.kind === "pass";
};

/** Play first options until some seat's only legal option is Pass. */
function toLonePass(t: LocalTransport): string {
  for (let i = 0; i < 4000; i++) {
    const dp = t.decision();
    if (!dp) break;
    if (lonePass(t)) return dp.seat;
    void t.choose(dp.options[0]!.id);
  }
  throw new Error("no lone Pass reached");
}

describe("the auto-pass wait", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is 1 to 3 seconds", () => {
    expect(AUTO_PASS_DELAY_MS).toEqual([1000, 3000]);
  });

  it("at its shortest, answers at 1 second and not before", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const t = new LocalTransport({ setup });
    const seat = toLonePass(t);
    const seq = t.decision()!.seq;
    t.setAutoPass(seat, true);
    vi.advanceTimersByTime(999);
    expect(t.decision()!.seq).toBe(seq);
    vi.advanceTimersByTime(1);
    expect(t.decision()?.seq).not.toBe(seq);
  });

  it("at its longest, has not answered a moment before 3 seconds", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9999);
    const t = new LocalTransport({ setup });
    const seat = toLonePass(t);
    const seq = t.decision()!.seq;
    t.setAutoPass(seat, true);
    vi.advanceTimersByTime(2998);
    expect(t.decision()!.seq).toBe(seq);
    vi.advanceTimersByTime(2);
    expect(t.decision()?.seq).not.toBe(seq);
  });

  it("is answered by the person instead, if they click Pass during the wait", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0); // every wait is exactly 1 s
    const t = new LocalTransport({ setup });
    const seat = toLonePass(t);
    t.setAutoPass(seat, true); // the wait is due at 1000
    const before = t.view().commandLog.length;
    vi.advanceTimersByTime(500);
    await t.choose(t.decision()!.options[0]!.id);
    expect(t.view().commandLog.length).toBe(before + 1);
    // 1100: past the first wait's due time, before any wait armed by the
    // click (due 1500). The first was for a question already answered, so
    // it must not answer the NEXT one too.
    vi.advanceTimersByTime(600);
    expect(t.view().commandLog.length).toBe(before + 1);
  });

  it("does not answer once the seat switches auto-pass off during the wait", () => {
    const t = new LocalTransport({ setup });
    const seat = toLonePass(t);
    const seq = t.decision()!.seq;
    t.setAutoPass(seat, true);
    vi.advanceTimersByTime(500);
    t.setAutoPass(seat, false);
    vi.advanceTimersByTime(10_000);
    expect(t.decision()!.seq).toBe(seq);
  });

  it("never draws from the game's random state: a replay of the save is the same game", async () => {
    const seats = config.decks.map((d) => d.seat);
    const t = new LocalTransport({
      setup,
      autoPass: Object.fromEntries(seats.map((s) => [s, true])),
    });
    let autoPassed = 0;
    for (let i = 0; i < 150; i++) {
      const before = t.view().commandLog.length;
      vi.runAllTimers();
      if (t.view().commandLog.length > before) autoPassed += 1;
      const dp = t.decision();
      if (!dp) break;
      await t.choose(dp.options[0]!.id);
    }
    vi.runAllTimers();
    expect(autoPassed).toBeGreaterThan(0);
    const save = t.history!.snapshot();
    const resumed = new LocalTransport({ setup: save.setup, commands: save.commands });
    expect(JSON.stringify(resumed.view())).toBe(JSON.stringify(t.view()));
  });

  it("can be switched off with [0, 0], answering at once as before", () => {
    const t = new LocalTransport({ setup, autoPassDelayMs: [0, 0] });
    const seat = toLonePass(t);
    const seq = t.decision()!.seq;
    t.setAutoPass(seat, true);
    expect(t.decision()?.seq).not.toBe(seq);
  });
});
