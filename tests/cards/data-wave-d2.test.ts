/**
 * Wave D2 — bleed, stealth, block and strike in five more Disciplines
 * (docs/data-cards-plan.md §6.1): Eyes of Chaos (100682), Changeling
 * (100324), Confusion (100405), Shadow Play (101743), Truth of a Thousand
 * Lies (102044), Black Sunrise (100171) and Taste of Death (101944).
 *
 * No new engine code: each card is a spec over built primitives, so the
 * assertions are about the GATES each level carries, positive and negative.
 *
 * In every fixture Alice's prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

function quiet(engine: VtesEngine): string {
  const dp = engine.decision()!;
  return (
    dp.options.find((o) => o.id === "pass") ??
    dp.options.find((o) => o.id.startsWith("press:end")) ??
    dp.options.find((o) => o.id === "end") ??
    dp.options[0]!
  ).id;
}

/** Step, preferring to do nothing, until `prefix` is offered. */
function walkTo(engine: VtesEngine, prefix: string, limit = 60): boolean {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
    runTrace(engine, [[dp.seat, quiet(engine)]]);
  }
  return false;
}

/** Play the one option starting with `prefix` for whoever is deciding. */
function play(engine: VtesEngine, prefix: string): void {
  const dp = engine.decision()!;
  const id = dp.options.find((o) => o.id.startsWith(prefix))?.id;
  if (!id) throw new Error(`${dp.seat} has no ${prefix}; legal: ${dp.options.map((o) => o.id).join(", ")}`);
  runTrace(engine, [[dp.seat, id]]);
}

/** Step, preferring to do nothing, until the action has ended. Reports
 *  whether `prefix` was offered to anyone on the way. */
function finishAction(engine: VtesEngine, state: GameState, prefix = "\u0000", limit = 120): boolean {
  let seen = false;
  for (let i = 0; i < limit && state.frames.some((f) => f.kind === "action"); i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (dp.options.some((o) => o.id.startsWith(prefix))) seen = true;
    runTrace(engine, [[dp.seat, quiet(engine)]]);
  }
  if (state.frames.some((f) => f.kind === "action")) throw new Error("the action never ended");
  return seen;
}

/** +N intercept on a minion, from a card in play. */
function intercept(m: MinionState, n: number): void {
  m.attached.push({
    card: { id: `int-${m.id}`, name: "KRCG News Radio" },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: { intercept: n },
    tags: ["location"],
  });
}

function mods(state: GameState, source: string): Array<[string, number]> {
  return state.eventLog.flatMap((e) =>
    (e.type === "StealthModified" || e.type === "BleedAmountModified") && e.source === source
      ? [[e.type, e.delta] as [string, number]]
      : [],
  );
}

/** Alice's V1 takes `action` with `cards` in hand (ids the fixture does
 *  not already use), and the announcement has been passed. Alice is
 *  deciding in state A. */
function acting(
  action: "bleed" | "hunt",
  cards: string[],
  v1: Partial<MinionState>,
  setup: (s: GameState) => void = () => {},
) {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { blood: 4, ...v1 });
  cards.forEach((name, i) => seat(state, "Alice").hand.push({ id: `d2-${i}`, name }));
  setup(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", `${action}:V1`],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // announce
  ]);
  expect(engine.decision()!.seat).toBe("Alice");
  return { state, engine };
}

/** As `acting`, then Bob's W (with `int` intercept) blocks; Alice is
 *  deciding whether to answer it. */
function blockedBy(
  action: "bleed" | "hunt",
  cards: string[],
  v1: Partial<MinionState>,
  int: number,
  before: (engine: VtesEngine) => void = () => {},
) {
  const t = acting(action, cards, v1, (s) => intercept(find(s, "W"), int));
  before(t.engine);
  if (!walkTo(t.engine, "block:W")) throw new Error("no block offered");
  runTrace(t.engine, [["Bob", "block:W"]]);
  expect(t.engine.decision()!.seat).toBe("Alice");
  return t;
}

// ---------------------------------------------------------------------------
// Eyes of Chaos
// ---------------------------------------------------------------------------

describe("Eyes of Chaos (100682) — +1 / +2 bleed (limited)", () => {
  it("basic: +1 bleed", () => {
    const { state, engine } = acting("bleed", ["Eyes of Chaos"], { disciplines: { dem: "basic" } });
    play(engine, "play:Eyes of Chaos:basic:V1");
    finishAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(8);
    expect(mods(state, "Eyes of Chaos")).toEqual([["BleedAmountModified", 1]]);
  });

  it("superior: +2 bleed", () => {
    const { state, engine } = acting("bleed", ["Eyes of Chaos"], { disciplines: { dem: "superior" } });
    play(engine, "play:Eyes of Chaos:superior:V1");
    finishAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(7);
  });

  it("NEGATIVE SPACE: not during a hunt", () => {
    const { engine } = acting("hunt", ["Eyes of Chaos"], { disciplines: { dem: "superior" } });
    expect(optionIds(engine).some((o) => o.startsWith("play:Eyes of Chaos"))).toBe(false);
  });

  it("NEGATIVE SPACE: not once another limited bleed is on the action (p. 20)", () => {
    const { state, engine } = acting("bleed", ["Confusion", "Eyes of Chaos"], {
      disciplines: { dem: "superior" },
    });
    // The positive control, at the same decision: both are offered.
    expect(optionIds(engine).some((o) => o.startsWith("play:Eyes of Chaos:superior:V1"))).toBe(true);
    play(engine, "play:Confusion:basic:V1");
    expect(finishAction(engine, state, "play:Eyes of Chaos")).toBe(false);
    expect(seat(state, "Bob").pool).toBe(8); // base 1 + Confusion's 1 only
  });
});

// ---------------------------------------------------------------------------
// Changeling
// ---------------------------------------------------------------------------

describe("Changeling (100324) — [vic] +1 bleed on a bleed, [VIC] +1 stealth on any action", () => {
  it("basic: +1 bleed", () => {
    const { state, engine } = acting("bleed", ["Changeling"], { disciplines: { vic: "basic" } });
    play(engine, "play:Changeling:basic:V1");
    finishAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(8);
  });

  it("superior: +1 stealth on a HUNT, once a block makes stealth needed", () => {
    const { state, engine } = acting("hunt", ["Changeling"], { disciplines: { vic: "superior" } }, (s) =>
      intercept(find(s, "W"), 1),
    );
    // Before any block, stealth is not needed (p. 26), and the basic level
    // is tied to a bleed: nothing is offered.
    expect(optionIds(engine).some((o) => o.startsWith("play:Changeling"))).toBe(false);
    if (!walkTo(engine, "block:W")) throw new Error("no block offered");
    runTrace(engine, [["Bob", "block:W"]]);
    const ids = optionIds(engine);
    expect(ids.some((o) => o.startsWith("play:Changeling:superior:V1"))).toBe(true);
    expect(ids.some((o) => o.startsWith("play:Changeling:basic"))).toBe(false);
    play(engine, "play:Changeling:superior:V1");
    finishAction(engine, state);
    expect(mods(state, "Changeling")).toEqual([["StealthModified", 1]]);
  });
});

// ---------------------------------------------------------------------------
// Confusion
// ---------------------------------------------------------------------------

describe("Confusion (100405) — [dem] +1 bleed, [DEM] +1 stealth and +1 bleed, bleed only", () => {
  it("basic: +1 bleed", () => {
    const { state, engine } = acting("bleed", ["Confusion"], { disciplines: { dem: "basic" } });
    play(engine, "play:Confusion:basic:V1");
    finishAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(8);
  });

  it("superior: +1 stealth and +1 bleed, once a block makes stealth needed", () => {
    const { state, engine } = blockedBy("bleed", ["Confusion"], { disciplines: { dem: "superior" } }, 1);
    play(engine, "play:Confusion:superior:V1");
    finishAction(engine, state);
    expect(mods(state, "Confusion")).toEqual([
      ["StealthModified", 1],
      ["BleedAmountModified", 1],
    ]);
  });

  it("NEGATIVE SPACE: the superior is not offered before stealth is needed", () => {
    const { engine } = acting("bleed", ["Confusion"], { disciplines: { dem: "superior" } });
    const ids = optionIds(engine);
    expect(ids.some((o) => o.startsWith("play:Confusion:basic:V1"))).toBe(true);
    expect(ids.some((o) => o.startsWith("play:Confusion:superior"))).toBe(false);
  });

  it("NEGATIVE SPACE: the superior is not offered once a limited bleed is on the action", () => {
    const { engine } = blockedBy("bleed", ["Eyes of Chaos", "Confusion"], { disciplines: { dem: "superior" } }, 1, (e) =>
      play(e, "play:Eyes of Chaos:basic:V1"),
    );
    expect(optionIds(engine).some((o) => o.startsWith("play:Confusion"))).toBe(false);
  });

  it("NEGATIVE SPACE: not during a hunt, even when stealth is needed [ANK 20171023]", () => {
    const { engine } = blockedBy("hunt", ["Confusion"], { disciplines: { dem: "superior" } }, 2);
    expect(optionIds(engine).some((o) => o.startsWith("play:Confusion"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Shadow Play
// ---------------------------------------------------------------------------

describe("Shadow Play (101743) — +1 / +2 stealth for a blood", () => {
  it("superior: +2 stealth on any action, and costs 1 blood", () => {
    const { state, engine } = blockedBy("hunt", ["Shadow Play"], { disciplines: { obt: "superior" } }, 2);
    play(engine, "play:Shadow Play:superior:V1");
    expect(find(state, "V1").blood).toBe(3);
    finishAction(engine, state);
    expect(mods(state, "Shadow Play")).toEqual([["StealthModified", 2]]);
  });

  it("basic: +1 stealth", () => {
    const { state, engine } = blockedBy("bleed", ["Shadow Play"], { disciplines: { obt: "basic" } }, 1);
    play(engine, "play:Shadow Play:basic:V1");
    finishAction(engine, state);
    expect(mods(state, "Shadow Play")).toEqual([["StealthModified", 1]]);
  });

  it("NEGATIVE SPACE: not offered before stealth is needed", () => {
    const { engine } = acting("hunt", ["Shadow Play"], { disciplines: { obt: "superior" } });
    expect(optionIds(engine).some((o) => o.startsWith("play:Shadow Play"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Truth of a Thousand Lies
// ---------------------------------------------------------------------------

describe("Truth of a Thousand Lies (102044) — [ser] +2 bleed, [SER] unlock after a success", () => {
  it("basic: +2 bleed for 2 blood", () => {
    const { state, engine } = acting("bleed", ["Truth of a Thousand Lies"], { disciplines: { ser: "basic" } });
    play(engine, "play:Truth of a Thousand Lies:basic:V1");
    finishAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(7);
    expect(find(state, "V1").blood).toBe(2);
  });

  it("superior: after a successful action resolves, unlocks this vampire for 2 blood", () => {
    const { state, engine } = acting("bleed", ["Truth of a Thousand Lies"], { disciplines: { ser: "superior" } });
    // Only the basic level is offered DURING the action.
    expect(optionIds(engine).some((o) => o.startsWith("play:Truth of a Thousand Lies:superior"))).toBe(false);
    expect(walkTo(engine, "play:Truth of a Thousand Lies:superior:V1")).toBe(true);
    expect(engine.decision()!.window).toBe("action.afterResolution");
    expect(seat(state, "Bob").pool).toBe(9); // the bleed already landed
    expect(find(state, "V1").locked).toBe(true);
    play(engine, "play:Truth of a Thousand Lies:superior:V1");
    finishAction(engine, state);
    expect(find(state, "V1").locked).toBe(false);
    expect(find(state, "V1").blood).toBe(2);
  });

  it("NEGATIVE SPACE: the superior is never offered after a blocked action", () => {
    const { state, engine } = acting("bleed", ["Truth of a Thousand Lies"], { disciplines: { ser: "superior" } });
    if (!walkTo(engine, "block:M")) throw new Error("no block offered");
    runTrace(engine, [["Bob", "block:M"]]);
    expect(finishAction(engine, state, "play:Truth of a Thousand Lies:superior")).toBe(false);
    expect(find(state, "V1").locked).toBe(true);
  });

  it("NEGATIVE SPACE: the basic is not offered during a hunt", () => {
    const { engine } = acting("hunt", ["Truth of a Thousand Lies"], { disciplines: { ser: "superior" } });
    expect(optionIds(engine).some((o) => o.startsWith("play:Truth of a Thousand Lies"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Black Sunrise
// ---------------------------------------------------------------------------

describe("Black Sunrise (100171) — a locked vampire unlocks and attempts to block", () => {
  function bobHolds(action: "bleed" | "hunt", w: Partial<MinionState>, setup: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 4 });
    Object.assign(find(state, "W"), { locked: true, ...w });
    seat(state, "Bob").hand.push({ id: "bs1", name: "Black Sunrise" });
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${action}:V1`]]);
    return { state, engine };
  }

  it("basic: during an action directed at you, unlocks and blocks", () => {
    const { state, engine } = bobHolds("bleed", { disciplines: { qui: "basic" } });
    expect(walkTo(engine, "play:Black Sunrise:basic:W")).toBe(true);
    play(engine, "play:Black Sunrise:basic:W");
    finishAction(engine, state);
    // A successful block locks it again (p. 27), so the lock is not the
    // evidence; the block is.
    expect(state.eventLog.some((e) => e.type === "MinionUnlocked" && e.minion === "W")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "BlockSucceeded" && e.blocker === "W")).toBe(true);
    expect(seat(state, "Bob").pool).toBe(10);
  });

  it("superior: also during an undirected action; the basic is not offered there", () => {
    const { engine } = bobHolds("hunt", { disciplines: { qui: "superior" } });
    expect(walkTo(engine, "play:Black Sunrise:superior:W")).toBe(true);
    expect(optionIds(engine).some((o) => o.startsWith("play:Black Sunrise:basic"))).toBe(false);
  });

  it("NEGATIVE SPACE: the basic is never offered on an action not directed at you", () => {
    const { state, engine } = bobHolds("hunt", { disciplines: { qui: "basic" } });
    expect(finishAction(engine, state, "play:Black Sunrise")).toBe(false);
  });

  it("NEGATIVE SPACE: never by a ready vampire", () => {
    const { state, engine } = bobHolds("bleed", { locked: false, disciplines: { qui: "superior" } });
    expect(finishAction(engine, state, "play:Black Sunrise")).toBe(false);
  });

  it("NEGATIVE SPACE: keeps the target restriction — Carol cannot block a bleed at Bob [ANK 20180623]", () => {
    const { state, engine } = bobHolds("bleed", { disciplines: {} }, (s) => {
      seat(s, "Bob").hand.pop();
      Object.assign(find(s, "N"), { locked: true, disciplines: { qui: "superior" } });
      seat(s, "Carol").hand.push({ id: "bs2", name: "Black Sunrise" });
    });
    expect(finishAction(engine, state, "play:Black Sunrise")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Taste of Death
// ---------------------------------------------------------------------------

describe("Taste of Death (101944) — a ranged aggravated strike at long range", () => {
  function combat(state: GameState): CombatFrame | undefined {
    const f = state.frames.find((x) => x.kind === "combat");
    return f?.kind === "combat" ? f : undefined;
  }

  /** Alice's V1 bleeds, Bob's M blocks; combat is live. */
  function inCombat(level: "basic" | "superior") {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 5, strength: 1, disciplines: { qui: level } });
    Object.assign(find(state, "M"), { blood: 5, strength: 1 });
    seat(state, "Alice").hand.push({ id: "td1", name: "Taste of Death" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    if (!combat(state)) throw new Error("no combat");
    return { state, engine };
  }

  function drain(engine: VtesEngine, state: GameState): void {
    for (let i = 0; i < 60 && combat(state); i++) {
      if (!engine.decision()) return;
      runTrace(engine, [[engine.decision()!.seat, quiet(engine)]]);
    }
  }

  it("NEGATIVE SPACE: not at close range", () => {
    const { state, engine } = inCombat("superior");
    combat(state)!.range = "close";
    expect(walkTo(engine, "play:Taste of Death", 12)).toBe(false);
  });

  for (const [level, amount] of [["basic", 1], ["superior", 2]] as const) {
    it(`${level}: ${amount}R aggravated damage, for 1 blood`, () => {
      const { state, engine } = inCombat(level);
      combat(state)!.range = "long";
      expect(walkTo(engine, `play:Taste of Death:${level}`, 12)).toBe(true);
      play(engine, `play:Taste of Death:${level}`);
      drain(engine, state);
      const hits = state.eventLog.filter((e) => e.type === "DamageInflicted" && e.minion === "M");
      expect(hits.map((e) => [e.type === "DamageInflicted" && e.amount, e.type === "DamageInflicted" && e.aggravated])).toEqual([
        [amount, true],
      ]);
      // M's hand strike at long range does nothing (p. 29), so the blood
      // V1 lost is the card's cost.
      expect(find(state, "V1").blood).toBe(4);
    });
  }
});
