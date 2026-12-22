/**
 * "END MY PHASE WHEN THERE'S NOTHING TO DO" (docs/meialua-ideas-design.md
 * §4.8).
 *
 * A switch for a player's OWN seat, off by default. On the seat's own turn it
 * answers `end` when `end` is the ONLY option, after the same random 1-3 s
 * wait as a lone pass (§2.2). What these pin, worst first:
 *
 *  1. **Nobody is skipped past a real choice.** A minion phase that offers
 *     anything besides `end`, or `end` beside anything, asks. A phase whose
 *     only option is a MANDATORY HUNT (the engine withholds `end`, p. 19) is
 *     never answered: the rule reads the option's kind, not "one option".
 *  2. **Off changes nothing**, and the lone-pass toggle alone does not take
 *     it: the master and influence phases end with a `pass` that toggle
 *     already answers, and a switch for `end` is a different decision.
 *  3. **It looks like any auto-pass:** the same wait, the same masked view,
 *     the engine's own `end` command, and undo steps back past it.
 *  4. **Per seat, and bots are untouched.**
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { Agent, DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import { isFaceDown, turnSeatOf } from "../../src/engine/index.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import type { PassSwitches } from "../../src/ui/passswitches.ts";
import {
  NO_PASS_SWITCHES,
  cleanPassSwitches,
  loneEnd,
  switchedPass,
} from "../../src/ui/passswitches.ts";
import { DEFAULT_SETTINGS, loadSettings, seatSeed } from "../../src/ui/settings.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };

const sw = (p: Partial<PassSwitches>): PassSwitches => ({ ...NO_PASS_SWITCHES, ...p });
const ON = sw({ endPhase: true });

// --- the rule itself, on decisions built to order --------------------------

const END: LegalOption = { id: "end", kind: "endMinionPhase", label: "End minion phase" };
const PASS: LegalOption = { id: "pass", kind: "pass", label: "Pass" };
const hunt = (minion: string): LegalOption =>
  ({
    id: `hunt:${minion}`,
    kind: "takeAction",
    label: `${minion}: hunt (mandatory)`,
    minion,
    action: "hunt",
    gain: 1,
  }) as unknown as LegalOption;
const block = (minion: string): LegalOption =>
  ({ id: `block:${minion}`, kind: "declareBlock", label: "block", minion }) as unknown as LegalOption;
const dpOf = (options: LegalOption[], window: DecisionPoint["window"] = "turn.minion"): DecisionPoint => ({
  seq: 4,
  seat: "Bob",
  window,
  options,
});

describe("which minion phases the switch ends", () => {
  it("off: ends nothing at all", () => {
    expect(loneEnd(dpOf([END]), NO_PASS_SWITCHES)).toBeNull();
    expect(loneEnd(dpOf([END]), sw({ endPhase: false, undirected: true }))).toBeNull();
  });

  it("on: a lone `end` in the minion window is taken, and it is the engine's own option", () => {
    expect(loneEnd(dpOf([END]), ON)).toBe(END);
  });

  it("on: `end` beside any other option asks", () => {
    expect(loneEnd(dpOf([hunt("m1"), END]), ON)).toBeNull();
    expect(loneEnd(dpOf([END, hunt("m1")]), ON)).toBeNull();
    expect(loneEnd(dpOf([END, END]), ON)).toBeNull();
  });

  it("on: a lone option that is NOT `end` — a mandatory hunt — is never taken", () => {
    expect(loneEnd(dpOf([hunt("m1")]), ON)).toBeNull();
    expect(loneEnd(dpOf([hunt("m1"), hunt("m2")]), ON)).toBeNull();
    // Whatever its id says: the kind decides, never a position.
    const odd = { ...hunt("m1"), id: "end" } as LegalOption;
    expect(loneEnd(dpOf([odd]), ON)).toBeNull();
  });

  it("on: no options at all, and a lone pass, are not its business", () => {
    expect(loneEnd(dpOf([]), ON)).toBeNull();
    expect(loneEnd(dpOf([PASS]), ON)).toBeNull();
    expect(loneEnd(dpOf([PASS], "turn.master"), ON)).toBeNull();
    expect(loneEnd(dpOf([PASS], "turn.influence"), ON)).toBeNull();
  });

  it("on: a lone `end` outside the minion window is not taken", () => {
    expect(loneEnd(dpOf([END], "turn.master"), ON)).toBeNull();
    expect(loneEnd(dpOf([END], "action.effects"), ON)).toBeNull();
  });

  it("the three pass switches never take a lone `end`, and this one never passes a question", () => {
    const state = { frames: [], seats: [] } as unknown as GameState;
    const passSwitchesOn = sw({ undirected: true, onlyBlockers: [], skipCards: ["c1"] });
    expect(switchedPass(dpOf([END]), state, passSwitchesOn)).toBeNull();
    // `endPhase` alone passes nothing: a block question stays a question.
    expect(switchedPass(dpOf([PASS, block("m1")], "action.effects"), state, ON)).toBeNull();
    // Positive control: the same question IS passed when a pass switch is on.
    expect(
      switchedPass(dpOf([PASS, block("m1")], "action.effects"), state, sw({ onlyBlockers: [] })),
    ).toBe(PASS);
  });
});

describe("checking the switch as it arrives", () => {
  const state = {
    frames: [],
    seats: [
      {
        id: "Bob",
        minions: [{ id: "bm1", controller: "Bob" }],
        hand: [{ id: "bc1", name: "Deflection" }],
      },
    ],
  } as unknown as GameState;
  const base = { undirected: true, onlyBlockers: ["bm1"], skipCards: ["bc1"] };

  it("keeps a boolean as it was sent", () => {
    expect(cleanPassSwitches({ ...base, endPhase: true }, state, "Bob")).toEqual({ ...base, endPhase: true });
    expect(cleanPassSwitches({ ...base, endPhase: false }, state, "Bob")).toEqual({ ...base, endPhase: false });
  });

  it("an ABSENT field (a guest on an older version) reads as off, and the rest of the message still applies", () => {
    expect(cleanPassSwitches(base, state, "Bob")).toEqual({ ...base, endPhase: false });
    // …also when the key is there and empty, as the host builds it.
    expect(cleanPassSwitches({ ...base, endPhase: undefined }, state, "Bob")).toEqual({
      ...base,
      endPhase: false,
    });
  });

  it("a field that is present and not a boolean refuses the whole message", () => {
    for (const bad of ["yes", "true", 1, 0, null, [], {}, [true]]) {
      expect(cleanPassSwitches({ ...base, endPhase: bad }, state, "Bob")).toBeNull();
    }
  });
});

describe("the stored setting", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is off for every seat until stored on", () => {
    expect(DEFAULT_SETTINGS.passEndPhase ?? {}).toEqual({});
    expect(loadSettings().passEndPhase).toEqual({});
  });

  it("keeps a stored `true` and drops everything else", () => {
    store.set(
      "vtes-ui-settings",
      JSON.stringify({ passEndPhase: { Alice: true, Bob: false, Carol: "yes", Dee: 1, Eve: null } }),
    );
    expect(loadSettings().passEndPhase).toEqual({ Alice: true });
    store.set("vtes-ui-settings", JSON.stringify({ passEndPhase: "all" }));
    expect(loadSettings().passEndPhase).toEqual({});
  });

  it("a blob from before the switch existed reads as off", () => {
    store.set("vtes-ui-settings", JSON.stringify({ autoPass: { Alice: true }, passUndirected: { Alice: true } }));
    expect(loadSettings().passEndPhase).toEqual({});
  });
});

// --- on the table ------------------------------------------------------------

/** Walk the playtest table with a walker that takes the first option id
 *  starting with one of `prefer`, passes otherwise, to the first decision
 *  satisfying `stop`. A fixture the test needs, the test BUILDS: it fails if
 *  it is never reached. */
async function walkTo(
  t: LocalTransport,
  prefer: string | string[],
  stop: (dp: DecisionPoint) => boolean,
): Promise<DecisionPoint> {
  const prefs = Array.isArray(prefer) ? prefer : [prefer];
  for (let i = 0; i < 4000; i++) {
    const dp = t.decision();
    if (!dp) break;
    if (stop(dp)) return dp;
    const preferred = prefs
      .map((p) => dp.options.find((o) => o.id.startsWith(p)))
      .find((o) => o !== undefined);
    const pick =
      preferred ??
      dp.options.find((o) => o.kind === "pass") ??
      dp.options.find((o) => o.kind === "endMinionPhase") ??
      dp.options[0]!;
    await t.choose(pick.id);
  }
  throw new Error("fixture never reached");
}

const isLoneEnd = (dp: DecisionPoint): boolean =>
  dp.window === "turn.minion" && dp.options.length === 1 && dp.options[0]!.kind === "endMinionPhase";
const ownTurn = (t: LocalTransport, dp: DecisionPoint): boolean => turnSeatOf(t.view()) === dp.seat;

/** The seat's own minion phase with nothing left to do but end it. */
const toOwnLoneEnd = (t: LocalTransport, from = "hunt:") =>
  walkTo(t, from, (dp) => isLoneEnd(dp) && ownTurn(t, dp));

/** The seat's own minion phase with a real choice beside `end`. */
const toOwnChoices = (t: LocalTransport) =>
  walkTo(
    t,
    "hunt:",
    (dp) =>
      dp.window === "turn.minion" &&
      ownTurn(t, dp) &&
      dp.options.length > 1 &&
      dp.options.some((o) => o.kind === "endMinionPhase"),
  );

const lastCommand = (t: LocalTransport) => t.view().commandLog.at(-1)!;
const commandCount = (t: LocalTransport): number => t.view().commandLog.length;

describe("the switch at the table", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0); // every wait exactly 1 s
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("off by default: a lone `end` on your own turn waits for the person, however long", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    expect(t.passSwitchesFor(dp.seat)).toEqual(NO_PASS_SWITCHES);
    const commands = commandCount(t);
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(dp.seq);
    expect(commandCount(t)).toBe(commands);
  });

  it("on: a lone `end` on your own turn is answered after the wait, with the engine's own `end`", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    const commands = commandCount(t);
    expect(t.setPassSwitches(dp.seat, ON)).toBe(true);
    // Not at once: an instant answer would tell the table something.
    expect(t.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(999);
    expect(t.decision()!.seq).toBe(dp.seq);
    expect(commandCount(t)).toBe(commands);
    vi.advanceTimersByTime(1);
    expect(commandCount(t)).toBe(commands + 1);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "end" });
    expect(t.decision()?.seq).not.toBe(dp.seq);
    // The same seat is asked its next phase: nothing else was answered.
    expect(t.decision()!.seat).toBe(dp.seat);
    expect(t.decision()!.window).not.toBe("turn.minion");
  });

  it("the wait is at most 3 s", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9999);
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    t.setPassSwitches(dp.seat, ON);
    vi.advanceTimersByTime(2998);
    expect(t.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(2);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "end" });
  });

  it("masks the view during the wait exactly as a lone pass does: the seat's hand is not shown", async () => {
    const control = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(control);
    const handShown = (x: LocalTransport): boolean =>
      x.view().seats.find((s) => s.id === dp.seat)!.hand.some((c) => !isFaceDown(c));
    // Asked: the shared screen turns to the seat being asked.
    expect(handShown(control)).toBe(true);
    // The same game with the switch on from the start, as a player would
    // have it: the question arrives and goes onto the wait.
    const t = new LocalTransport({ setup });
    t.setPassSwitches(dp.seat, ON);
    const same = await walkTo(t, "hunt:", (d) => d.seq === dp.seq);
    expect(same.seat).toBe(dp.seat);
    // Waiting: drawn as an AI's pause, through the last person's eyes.
    expect(handShown(t)).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(t.decision()?.seq).not.toBe(dp.seq);
  });

  it("on: a minion phase with a real choice beside `end` is never answered", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnChoices(t);
    t.setPassSwitches(dp.seat, ON);
    const commands = commandCount(t);
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(dp.seq);
    expect(commandCount(t)).toBe(commands);
  });

  it("on: a minion phase whose ONLY option is a mandatory hunt is never answered", async () => {
    // Live state, so the fixture can be built: a ready vampire at 0 blood
    // MUST hunt (p. 21), and the engine then offers the hunt and withholds
    // `end` (p. 19).
    const t = new LocalTransport({ setup, omniscient: true });
    const choices = await toOwnChoices(t);
    const hunter = choices.options.find((o) => o.kind === "takeAction");
    if (!hunter || hunter.kind !== "takeAction") throw new Error("no acting minion on the choice");
    const seat = t.view().seats.find((s) => s.id === choices.seat)!;
    seat.minions.find((m) => m.id === hunter.minion)!.blood = 0;

    const dp = t.decision()!;
    // The fixture: one option, and it is the hunt — no `end` anywhere.
    expect(dp.window).toBe("turn.minion");
    expect(dp.options.map((o) => o.id)).toEqual([`hunt:${hunter.minion}`]);
    expect(dp.options.some((o) => o.kind === "endMinionPhase")).toBe(false);

    t.setPassSwitches(dp.seat, ON);
    const commands = commandCount(t);
    vi.advanceTimersByTime(60_000);
    expect(commandCount(t)).toBe(commands);
    expect(t.decision()!.options.map((o) => o.id)).toEqual([`hunt:${hunter.minion}`]);
  });

  it("only the lone-pass toggle on: a lone `end` still waits (the toggle is a different switch)", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    t.setAutoPass(dp.seat, true);
    expect(t.autoPassSeats[dp.seat]).toBe(true);
    const commands = commandCount(t);
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(dp.seq);
    expect(commandCount(t)).toBe(commands);
    // Positive control, same table, same seat: the switch alone answers it.
    t.setAutoPass(dp.seat, false);
    t.setPassSwitches(dp.seat, ON);
    vi.advanceTimersByTime(1000);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "end" });
  });

  it("on: the three pass switches are unchanged beside it (a lone end is still not theirs)", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    t.setPassSwitches(dp.seat, sw({ undirected: true, onlyBlockers: [], skipCards: [] }));
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(dp.seq);
  });

  it("switched off during the wait, it does not answer", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    t.setPassSwitches(dp.seat, ON);
    vi.advanceTimersByTime(500);
    t.setPassSwitches(dp.seat, NO_PASS_SWITCHES);
    vi.advanceTimersByTime(10_000);
    expect(t.decision()!.seq).toBe(dp.seq);
    expect(t.view().commandLog.some((c) => c.option === "end" && c.seat === dp.seat)).toBe(false);
  });

  it("is per seat: another seat's switch does not answer this seat's lone `end`", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    const other = config.decks.map((d) => d.seat).find((s) => s !== dp.seat)!;
    t.setPassSwitches(other, ON);
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(dp.seq);
    // …and the other seat's switch is its own.
    expect(t.passSwitchesFor(dp.seat).endPhase).toBe(false);
    expect(t.passSwitchesFor(other).endPhase).toBe(true);
    // Positive control: this seat's own switch answers.
    t.setPassSwitches(dp.seat, ON);
    vi.advanceTimersByTime(1000);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "end" });
  });

  it("bots are untouched: a bot's seat with the switch on is still asked by its agent, at once", async () => {
    const t = new LocalTransport({ setup });
    const seats = config.decks.map((d) => d.seat);
    const seat = t.decision()!.seat; // the first seat to move
    t.setPassSwitches(seat, ON);
    // Every seat a bot, so the whole game plays out inside these calls with
    // no person to stop for; the switch seat's agent records what it is asked.
    const asked: DecisionPoint[] = [];
    for (const s of seats) {
      const inner = new HeuristicAgent({ seed: seatSeed(s) });
      const agent: Agent =
        s === seat
          ? {
              decide(dp, options, view) {
                asked.push(dp);
                return inner.decide(dp, options, view);
              },
            }
          : inner;
      t.setAgent(s, agent);
    }
    // No clock was advanced, and the game is over: no wait stood in a bot's way.
    expect(t.decision()).toBeNull();
    // The agent was asked the lone `end` (the question reached it, whatever
    // the switch says) and answered each one itself, with the engine's `end`.
    const loneEnds = asked.filter(isLoneEnd);
    expect(loneEnds.length).toBeGreaterThan(0);
    expect(loneEnds.every((d) => d.seat === seat)).toBe(true);
    const ended = t.view().commandLog.filter((c) => c.seat === seat && c.option === "end");
    expect(ended.length).toBeGreaterThanOrEqual(loneEnds.length);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("undo steps back past an auto-ended phase, as it does past a lone pass", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    const before = commandCount(t);
    t.setPassSwitches(dp.seat, ON);
    vi.advanceTimersByTime(1000);
    expect(commandCount(t)).toBe(before + 1);

    await t.history!.undo(1);
    // Not back onto the lone `end` (it would be answered again, and the
    // button would look broken): onto the human decision before it.
    const landed = t.decision()!;
    expect(isLoneEnd(landed) && ownTurn(t, landed)).toBe(false);
    expect(commandCount(t)).toBeLessThan(before);
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(landed.seq);
  });

  it("…and with the switch off, undo lands exactly on the lone `end` (control)", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    const before = commandCount(t);
    await t.choose("end");
    expect(commandCount(t)).toBe(before + 1);
    await t.history!.undo(1);
    expect(commandCount(t)).toBe(before);
    expect(t.decision()!.seq).toBe(dp.seq);
  });

  it("the answer is the ordinary `end` command: a replay of the save is the same game", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toOwnLoneEnd(t);
    t.setPassSwitches(dp.seat, ON);
    vi.advanceTimersByTime(1000);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "end" });
    const save = t.history!.snapshot();
    const resumed = new LocalTransport({ setup: save.setup, commands: save.commands });
    expect(JSON.stringify(resumed.view())).toBe(JSON.stringify(t.view()));
  });
});
