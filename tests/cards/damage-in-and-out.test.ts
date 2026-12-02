/**
 * Commons wave 125 — damage in and out (docs/commons-design.md §3):
 * Increased Strength (100971), Superior Mettle (101905), Wolf Companion
 * (102191).
 *
 * Alice's V1 bleeds and Bob's M blocks in every combat here, so Alice is
 * the ACTING side and M is the opposing minion.
 */

import { describe, expect, it } from "vitest";
import type { GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** One "do nothing" decision: pass, else a plain hand strike, else end a
 *  press, else the first option. */
function step(engine: VtesEngine): boolean {
  const dp = engine.decision();
  if (!dp) return false;
  const pick =
    dp.options.find((o) => o.id === "pass") ??
    dp.options.find((o) => o.id === "strike:hand") ??
    dp.options.find((o) => o.id === "press:end") ??
    dp.options[0]!;
  runTrace(engine, [[dp.seat, pick.id]]);
  return true;
}

/** Steps until `seat` is offered an option starting with `prefix`, then
 *  takes it. Fails the test if it never appears. */
function take(engine: VtesEngine, seat: string, prefix: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === seat ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[seat, hit.id]]);
      return;
    }
    step(engine);
  }
  throw new Error(`${seat} was never offered ${prefix}`);
}

/** Steps until `seat` decides in `window`. */
function walkToWindow(engine: VtesEngine, seat: string, window: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (dp.seat === seat && dp.window === window) return;
    step(engine);
  }
  throw new Error(`${seat} never reached ${window}`);
}

function combat(state: GameState) {
  const cf = state.frames.find((f) => f.kind === "combat");
  if (!cf || cf.kind !== "combat") throw new Error("no combat frame");
  return cf;
}

/** Damage that got through: `DamageInflicted` is emitted when a strike
 *  resolves, BEFORE the prevention window, so prevention is subtracted. */
function damageTo(state: GameState, minion: string): number {
  const sum = (type: string) =>
    state.eventLog
      .filter((e) => e.type === type && (e as { minion?: string }).minion === minion)
      .reduce((n, e) => n + (e as unknown as { amount: number }).amount, 0);
  return sum("DamageInflicted") - sum("DamagePrevented");
}

function wolfEntry(id: string): PermanentInPlay {
  return {
    card: { id, name: "Wolf Companion" },
    locked: false,
    usedThisPhase: false,
    statics: { combatRoundDamage: { amount: 1, ranged: false } },
    tags: ["animal"],
    life: 2,
  };
}

/** Steps until a combat has begun (a block is declared before its frame
 *  exists) and then ended. */
function runOut(engine: VtesEngine, state: GameState, limit = 60): void {
  const began = () => state.eventLog.some((e) => e.type === "CombatBegan");
  for (let i = 0; i < limit && !began(); i++) step(engine);
  expect(began()).toBe(true);
  for (let i = 0; i < limit && state.frames.some((f) => f.kind === "combat"); i++) step(engine);
  expect(state.frames.some((f) => f.kind === "combat")).toBe(false);
}

function setup(): { state: GameState; v1: GameState["seats"][0]["minions"][0]; m: GameState["seats"][0]["minions"][0] } {
  const state = threeSeatGame();
  const v1 = state.seats[0]!.minions[0]!;
  const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
  state.seats[0]!.hand = [];
  state.seats[1]!.hand = [];
  v1.strength = 1;
  v1.blood = 5;
  v1.capacity = 6;
  m.strength = 1;
  m.blood = 6;
  m.capacity = 6;
  return { state, v1, m };
}

function bleedAndBlock(engine: VtesEngine): void {
  take(engine, "Alice", "bleed:V1");
  take(engine, "Bob", "block:M");
}

describe("Increased Strength (100971)", () => {
  it("adds +1 to a Potence card strike for the rest of combat", () => {
    const { state, v1 } = setup();
    v1.disciplines = { pot: "basic" };
    state.seats[0]!.hand.push(
      { id: "is1", name: "Increased Strength" },
      { id: "bf1", name: "Brute Force" },
    );
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    take(engine, "Alice", "play:Increased Strength:basic:V1");
    take(engine, "Alice", "play:Brute Force:basic:V1");
    runOut(engine, state);
    // strength 1 + Brute Force 1 + Increased Strength 1.
    expect(damageTo(state, "M")).toBe(3);
  });

  it("superior adds +2, and two plays stack", () => {
    const { state, v1 } = setup();
    v1.disciplines = { pot: "superior" };
    state.seats[0]!.hand.push(
      { id: "is1", name: "Increased Strength" },
      { id: "is2", name: "Increased Strength" },
      { id: "bf1", name: "Brute Force" },
    );
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    take(engine, "Alice", "play:Increased Strength:superior:V1");
    take(engine, "Alice", "play:Increased Strength:basic:V1");
    take(engine, "Alice", "play:Brute Force:basic:V1");
    runOut(engine, state);
    // strength 1 + Brute Force 1 + 2 + 1.
    expect(damageTo(state, "M")).toBe(5);
  });

  it("adds nothing to a plain hand strike", () => {
    const { state, v1 } = setup();
    v1.disciplines = { pot: "basic" };
    state.seats[0]!.hand.push({ id: "is1", name: "Increased Strength" });
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    take(engine, "Alice", "play:Increased Strength:basic:V1");
    take(engine, "Alice", "strike:hand");
    runOut(engine, state);
    expect(damageTo(state, "M")).toBe(1);
  });

  it("is this vampire's only: the opposing minion's Potence strike gets nothing", () => {
    const { state, v1, m } = setup();
    v1.disciplines = { pot: "basic" };
    m.disciplines = { pot: "basic" };
    state.seats[0]!.hand.push({ id: "is1", name: "Increased Strength" });
    state.seats[1]!.hand.push({ id: "bf2", name: "Brute Force" });
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    take(engine, "Alice", "play:Increased Strength:basic:V1");
    take(engine, "Bob", "play:Brute Force:basic:M");
    runOut(engine, state);
    // M: strength 1 + Brute Force 1, no bonus.
    expect(damageTo(state, "V1")).toBe(2);
  });

  it("the strike records the disciplines its card required, and a hand strike none", () => {
    const { state, v1 } = setup();
    v1.disciplines = { pot: "basic" };
    state.seats[0]!.hand.push({ id: "bf1", name: "Brute Force" });
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    take(engine, "Alice", "play:Brute Force:basic:V1");
    // The card's strike is set when it RESOLVES, after its as-played window.
    for (let i = 0; i < 10 && !combat(state).strikes.acting; i++) step(engine);
    expect(combat(state).strikes.acting?.disciplines).toEqual(["pot"]);
    take(engine, "Bob", "strike:hand");
    expect(combat(state).strikes.opposing).toBeTruthy();
    expect(combat(state).strikes.opposing?.disciplines).toBeUndefined();
  });
});

describe("Superior Mettle (101905)", () => {
  it("basic prevents all damage from the opposing strike", () => {
    const { state, v1, m } = setup();
    v1.disciplines = { for: "basic" };
    m.strength = 3;
    state.seats[0]!.hand.push({ id: "sm1", name: "Superior Mettle" });
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    take(engine, "Alice", "play:Superior Mettle:basic:V1");
    runOut(engine, state);
    expect(damageTo(state, "V1")).toBe(0);
    expect(v1.blood).toBe(4); // the card's 1 blood
  });

  it("superior needs a blood beyond the card's cost to be played [ANK 20210226]", () => {
    const { state, v1 } = setup();
    v1.disciplines = { for: "superior" };
    v1.blood = 1;
    state.seats[0]!.hand.push({ id: "sm1", name: "Superior Mettle" });
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    walkToWindow(engine, "Alice", "combat.damageResolution");
    const ids = optionIds(engine);
    expect(ids.some((o) => o.startsWith("play:Superior Mettle:basic:V1"))).toBe(true);
    expect(ids.some((o) => o.startsWith("play:Superior Mettle:superior"))).toBe(false);
  });

  it("superior buys off the initial strike in later rounds, once a round, never retainer damage", () => {
    const { state, v1, m } = setup();
    v1.disciplines = { for: "superior" };
    m.strength = 2;
    // Bob's Wolf Companion: damage from M's side that is NOT a strike.
    m.attached.push(wolfEntry("wc"));
    state.seats[0]!.hand.push({ id: "sm1", name: "Superior Mettle" });
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);

    // Round 1: the card itself stops M's strike. The current round's buy
    // is still there, but the only damage left is the wolf's.
    take(engine, "Alice", "play:Superior Mettle:superior:V1");
    expect(v1.blood).toBe(4);
    combat(state).pressesCombat.acting = 5;
    walkToWindow(engine, "Alice", "combat.damageResolution");
    expect(combat(state).pendingDamage[0]?.fromInitialStrike).toBeUndefined();
    expect(optionIds(engine)).not.toContain("prevent:initialStrike");
    // M's 2 were prevented; only the wolf's 1 (still pending) is counted.
    expect(damageTo(state, "V1")).toBe(1);

    // Round 2: M's initial strike can be bought off for 1 blood.
    take(engine, "Alice", "press:continue");
    take(engine, "Alice", "prevent:initialStrike");
    // Only the wolf's damage is left, and the buy is not offered against it.
    walkToWindow(engine, "Alice", "combat.damageResolution");
    expect(optionIds(engine)).not.toContain("prevent:initialStrike");

    // Round 3: offered again — once a ROUND, not once a combat.
    take(engine, "Alice", "press:continue");
    walkToWindow(engine, "Alice", "combat.damageResolution");
    expect(optionIds(engine)).toContain("prevent:initialStrike");
  });

  it("the buy is not offered with no blood to burn", () => {
    const { state, v1 } = setup();
    v1.disciplines = { for: "superior" };
    state.seats[0]!.hand.push({ id: "sm1", name: "Superior Mettle" });
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    take(engine, "Alice", "play:Superior Mettle:superior:V1");
    combat(state).pressesCombat.acting = 5;
    take(engine, "Alice", "press:continue");
    v1.blood = 0;
    walkToWindow(engine, "Alice", "combat.damageResolution");
    expect(combat(state).pendingDamage[0]?.fromInitialStrike).toBe(true);
    expect(optionIds(engine)).not.toContain("prevent:initialStrike");
  });
});

describe("Wolf Companion (102191)", () => {
  it("is close-range retainer damage, as data", () => {
    const spec = testRegistry["Wolf Companion"]!;
    expect(spec.permanentStatics?.combatRoundDamage).toEqual({ amount: 1, ranged: false });
  });

  for (const [level, life] of [["basic", 2], ["superior", 3]] as const) {
    it(`the recruiting level fixes its life: ${level} → ${life}`, () => {
      const { state, v1 } = setup();
      v1.disciplines = { ani: level };
      state.seats[0]!.hand.push({ id: "wc1", name: "Wolf Companion" });
      const engine = new VtesEngine(state, testRegistry);
      take(engine, "Alice", `play:Wolf Companion:${level}:V1`);
      for (let i = 0; i < 20 && !v1.attached.some((p) => p.card.id === "wc1"); i++) step(engine);
      expect(v1.attached.find((p) => p.card.id === "wc1")?.life).toBe(life);
    });
  }

  it("hits the opposing minion once a round at close range, on top of the strike", () => {
    const { state, v1 } = setup();
    v1.attached.push(wolfEntry("wc1"));
    const engine = new VtesEngine(state, testRegistry);
    bleedAndBlock(engine);
    runOut(engine, state);
    // V1's hand strike 1 + the wolf 1.
    expect(damageTo(state, "M")).toBe(2);
  });
});
