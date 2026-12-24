/**
 * The words and data of the two fixed bars (docs/table-bars-design.md).
 */

import { describe, expect, it } from "vitest";
import type { DecisionPoint, Frame, GameState, LegalOption, WindowId } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { askFor, exitLabel, exitOption, nowFor, playedFor, waitFor } from "../../src/ui/bars.ts";
import { WINDOW_TIP } from "../../src/ui/phasetips.ts";

const windows = Object.keys(WINDOW_TIP) as WindowId[];
const PASS: LegalOption = { id: "pass", kind: "pass", label: "Pass" };
const OTHER = { id: "x", kind: "useAbility", label: "x", source: "x", params: {} } as LegalOption;

const decision = (window: WindowId, options: LegalOption[], seat = "Alice"): DecisionPoint => ({
  seq: 0,
  seat,
  window,
  options,
});

/** Alice's V1 bleeds Bob, walked to Bob's block decision. */
function atBobsBlock(): { engine: VtesEngine; dp: DecisionPoint } {
  const engine = new VtesEngine(threeSeatGame(), testRegistry);
  engine.choose("bleed:V1");
  let dp = engine.decision()!;
  for (let i = 0; i < 20 && !dp.options.some((o) => o.kind === "declareBlock"); i++) {
    engine.choose("pass");
    dp = engine.decision()!;
  }
  expect(dp.seat).toBe("Bob");
  return { engine, dp };
}

function withFrame(frame: unknown): GameState {
  const state = threeSeatGame();
  new VtesEngine(state, testRegistry).decision();
  state.frames.push(frame as Frame);
  return state;
}

const combat = (): unknown => ({
  kind: "combat",
  step: "chooseStrike",
  round: 2,
  range: "close",
  acting: "V1",
  actingSeat: "Alice",
  opposing: "W",
  opposingSeat: "Bob",
  strikes: { acting: { source: "weapon", name: ".44 Magnum", handBonus: 0 }, opposing: null },
  pendingDamage: [{ minion: "W", amount: 2, aggravated: true }],
});

const referendum = (): unknown => ({
  kind: "referendum",
  variant: "political",
  step: "polling",
  caller: "Alice",
  cardName: "Kine Resources Contested",
  votes: [
    { seat: "Alice", source: "caller", count: 1, inFavor: true },
    { seat: "Bob", source: "edge", count: 1, inFavor: false },
  ],
  usedSources: [],
  voteGrants: {},
  terms: { alloc: "Bob=3" },
  seatMap: { losers: { key: "alloc" } },
});

const play = (name: string, seat: string, minion: string | null = null): unknown => ({
  kind: "cardPlay",
  card: { id: `${name}-id`, name },
  seat,
  minion,
  mode: "basic",
  params: {},
});

describe("askFor", () => {
  it("has a short question and reason for every window", () => {
    const state = threeSeatGame();
    new VtesEngine(state, testRegistry).decision();
    for (const w of windows) {
      for (const options of [[PASS], [PASS, OTHER]]) {
        const { q, why } = askFor(state, decision(w, options));
        expect(q.length, w).toBeGreaterThan(0);
        expect(q.length, w).toBeLessThanOrEqual(45);
        expect(why.length, w).toBeGreaterThan(0);
        expect(why.length, w).toBeLessThanOrEqual(100);
      }
    }
  });

  it("asks which minion acts", () => {
    const engine = new VtesEngine(threeSeatGame(), testRegistry);
    expect(askFor(engine.state, engine.decision()!).q).toBe("Which minion acts?");
  });

  it("out of turn, says whose phase it is", () => {
    const state = threeSeatGame();
    new VtesEngine(state, testRegistry).decision();
    expect(askFor(state, decision("turn.minion", [PASS, OTHER], "Bob")).why).toContain("Alice's minion phase");
  });

  it("says when a block would fail", () => {
    const { engine, dp } = atBobsBlock();
    expect(askFor(engine.state, dp).q).toBe("Do you block V1?");
    expect(askFor(engine.state, dp).why).not.toContain("fails");
    const failing = {
      ...dp,
      options: dp.options.map((o) => (o.kind === "declareBlock" ? { ...o, wouldSucceed: false } : o)),
    };
    expect(askFor(engine.state, failing).why).toContain("a block fails unless you add intercept");
  });

  it("says that a press cancels, once combat is set to continue", () => {
    const state = withFrame({ ...(combat() as object), step: "press", willContinue: true });
    expect(askFor(state, decision("combat.press", [PASS, OTHER])).q).toBe("Cancel the press to continue?");
  });

  it("names the strike to choose, and the card that asks", () => {
    expect(askFor(withFrame(combat()), decision("combat.chooseStrike", [OTHER], "Bob")).q).toBe("Choose W's strike");
    const state = withFrame({ kind: "choice", seat: "Alice", cardName: "Slave", key: "k", params: {} });
    expect(askFor(state, decision("choice", [OTHER])).why).toBe("Slave asks. Pick an answer.");
  });
});

describe("waitFor", () => {
  it("names who decides, within the limits, in hotseat too", () => {
    const state = withFrame(referendum());
    for (const you of ["Carol", null]) {
      const { q, why } = waitFor(state, "Bob", you);
      expect(q).toBe("Bob is deciding");
      expect(why.length).toBeLessThanOrEqual(100);
    }
  });
});

describe("exit", () => {
  it("is null with nothing to move on with", () => {
    expect(exitOption(decision("choice", [OTHER]))).toBeNull();
  });

  it("says Don't block on a block decision, Pass otherwise", () => {
    const { engine, dp } = atBobsBlock();
    expect(exitLabel(exitOption(dp)!, dp, engine.state)).toBe("Don't block");
    expect(exitLabel(PASS, decision("action.effects", [PASS]), engine.state)).toBe("Pass");
  });

  it("keeps the engine's own labels", () => {
    const engine = new VtesEngine(threeSeatGame(), testRegistry);
    const dp = engine.decision()!;
    expect(exitLabel(exitOption(dp)!, dp, engine.state)).toBe("End minion phase");
    const master = { id: "pass", kind: "pass", label: "End master phase" } as LegalOption;
    expect(exitLabel(master, decision("turn.master", [master]), engine.state)).toBe("End master phase");
  });
});

describe("nowFor", () => {
  it("names the phase, with seat names in hotseat", () => {
    const state = threeSeatGame();
    new VtesEngine(state, testRegistry).decision();
    expect(nowFor(state, null, "Alice", false)).toMatchObject({ title: "Your minion phase", frame: null, tracker: null });
    expect(nowFor(state, null, null, false).title).toBe("Alice's minion phase");
  });

  it("describes a bleed", () => {
    const { engine, dp } = atBobsBlock();
    const now = nowFor(engine.state, dp, "Bob", false);
    expect(now.title).toBe("Alice's V1 bleeds you for 1");
    expect(now.frame).toBe("action");
    expect(now.tracker).not.toBeNull();
    expect(now.facts).toEqual(["Stealth 0", "Your best intercept 0"]);
    expect(now.detail).toContain("Your W: 0");
    expect(now.detail).toContain("Your M: 0");
    expect(nowFor(engine.state, dp, null, false).title).toBe("Alice's V1 bleeds Bob for 1");
  });

  it("gives a combat's facts, and drops what an open window shows", () => {
    const state = withFrame(combat());
    const now = nowFor(state, null, "Bob", false);
    expect(now.title).toBe("Combat: V1 and your W");
    expect(now.facts).toEqual([
      "Round 2",
      "Close range",
      "Strikes: V1 .44 Magnum, W not chosen",
      "Damage to come: 2 aggravated on W",
    ]);
    const open = nowFor(state, null, "Bob", true);
    // The open window's title and sides say all of it.
    expect(open.facts).toEqual([]);
    expect(open.detail).toContain("Round 2, close range");
    expect(open.detail).toContain("Damage to come: 2 aggravated on W");
    expect(nowFor(state, null, null, false).title).toBe("Combat: Alice's V1 and Bob's W");
  });

  it("gives a referendum's facts and detail", () => {
    const state = withFrame(referendum());
    const now = nowFor(state, null, "Bob", false);
    expect(now.title).toBe("Alice's referendum: Kine Resources Contested");
    expect(now.facts).toEqual(["You −3", "1 for, 1 against", "Would fail"]);
    expect(now.detail).toContain("Called by Alice");
    expect(now.detail).toContain("Alice: 1 for, 0 against");
    expect(now.detail).toContain("For: Alice: calling card 1");
    expect(now.detail).toContain("Against: Bob: the Edge 1");
    expect(nowFor(state, null, "Bob", true).facts).toEqual([]);
  });
});

describe("playedFor", () => {
  it("shows a card outside an action from its frame", () => {
    const state = withFrame(play("Blood Doll", "Alice"));
    expect(playedFor(state)).toEqual([
      {
        name: "Blood Doll",
        mode: "basic",
        seat: "Alice",
        by: "Alice",
        chose: [],
        canceled: false,
        inCombat: false,
        resolving: true,
      },
    ]);
  });

  it("merges the chain and the stack with no card twice, newest first", () => {
    const { engine } = atBobsBlock();
    const state = engine.state;
    const actionId = state.frames.find((f) => f.kind === "action")!;
    expect(actionId).toBeDefined();
    const log = (name: string, seat: string): void => {
      state.eventLog.push({ type: "CardPlayed", cardId: `${name}-id`, name, seat, mode: "basic" } as never);
    };
    log("Conditioning", "Alice");
    log("Deflection", "Bob");
    state.frames.push(play("Deflection", "Bob", "W") as Frame);
    const cards = playedFor(state);
    expect(cards.map((c) => [c.name, c.resolving])).toEqual([
      ["Deflection", true],
      ["Conditioning", false],
    ]);
    expect(cards[0]!.by).toBe("Bob's W");
  });
});
