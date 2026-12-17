/**
 * Bundle F wave F5 — torpor (docs/malkavian-design.md §10).
 *
 * Coma (100378), Sleep of Reason (101803), Cardinal Sin: Insubordination
 * (100296).
 *
 * In every fixture it is Alice's turn; her prey is Bob. Each positive case
 * sits beside the negatives that would catch a gate written too wide.
 */

import { describe, expect, it } from "vitest";
import supported from "../../config/supported.json";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string): GameState["seats"][number] {
  const s = state.seats.find((x) => x.id === id);
  if (!s) throw new Error(`no seat ${id}`);
  return s;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function attach(state: GameState, minion: string, id: string, name: string): void {
  const h = testRegistry[name];
  const p: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
  };
  find(state, minion).attached.push(p);
}
/** Pass where possible (a hand strike in combat, end a press). */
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
/** Step until `who` is offered an option starting with `prefix`; take it. */
function take(engine: VtesEngine, who: string, prefix: string, limit = 120): string {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === who ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[who, hit.id]]);
      return hit.id;
    }
    step(engine);
  }
  throw new Error(`${who} was never offered ${prefix}`);
}
/** Step to the end of the action, recording every option offered. */
function runOutAction(engine: VtesEngine, state: GameState, limit = 200): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit; i++) {
    if (!state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay")) break;
    const dp = engine.decision();
    if (!dp) break;
    seen.push(...dp.options.map((o) => `${dp.seat}|${o.id}`));
    step(engine);
  }
  expect(state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay")).toBe(false);
  return seen;
}

describe("F5 admission", () => {
  it("all three are supported", () => {
    for (const id of [100378, 101803, 100296]) {
      expect((supported as Record<string, boolean>)[String(id)], String(id)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------

describe("Coma (100378)", () => {
  /** Alice's V1 bleeds, Bob's M blocks; V1 holds Coma. */
  function game(level: "basic" | "superior"): GameState {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { disciplines: { dem: level }, blood: 4 });
    // Strength 0: M's hand strike takes nothing from V1, so V1's blood
    // is the card's cost alone.
    Object.assign(find(state, "M"), { blood: 3, strength: 0 });
    seat(state, "Alice").hand.push({ id: "co", name: "Coma" });
    return state;
  }
  function toStrike(engine: VtesEngine): void {
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
  }

  it("[dem] sends the opposing vampire to torpor, close range, and costs 3 blood", () => {
    const state = game("basic");
    const engine = new VtesEngine(state, testRegistry);
    toStrike(engine);
    const played = take(engine, "Alice", "play:Coma:basic");
    expect(played.startsWith("play:Coma:superior")).toBe(false);
    runOutAction(engine, state);
    expect(find(state, "M").inTorpor).toBe(true);
    expect(find(state, "M").skipNextUnlock ?? false).toBe(false);
    expect(find(state, "V1").blood).toBe(1);
    // Not damage: M lost no blood to the strike itself.
    expect(find(state, "M").blood).toBe(3);
  });

  it("[DEM] and the vampire does not unlock in its next unlock phase", () => {
    const state = game("superior");
    const engine = new VtesEngine(state, testRegistry);
    toStrike(engine);
    take(engine, "Alice", "play:Coma:superior");
    runOutAction(engine, state);
    const m = find(state, "M");
    expect(m.inTorpor).toBe(true);
    expect(m.locked).toBe(true);
    expect(m.skipNextUnlock).toBe(true);
    // Bob's unlock phase spends it: M stays locked once, then unlocks.
    const unlock = () => {
      const tf = state.frames[0]!;
      if (tf.kind !== "turn") throw new Error("no turn frame");
      state.frames.length = 1;
      Object.assign(tf, { seat: "Bob", phase: "unlock", unlockDone: false, unlockAbilitiesDone: false });
      engine.decision();
    };
    unlock();
    expect(find(state, "M").locked).toBe(true);
    expect(find(state, "M").skipNextUnlock).toBe(false);
    unlock();
    expect(find(state, "M").locked).toBe(false);
  });

  it("NEGATIVE SPACE: never offered against an ally", () => {
    const state = game("superior");
    find(state, "M").kind = "ally";
    const engine = new VtesEngine(state, testRegistry);
    toStrike(engine);
    const seen = runOutAction(engine, state);
    expect(seen.some((o) => o.startsWith("Alice|strike:hand"))).toBe(true); // the strike step came
    expect(seen.some((o) => o.includes("play:Coma"))).toBe(false);
    expect(find(state, "M").inTorpor).toBe(false);
  });

  it("a Martinelli's Ring bearer may strike with it (used on the opposing vampire, §6.1)", () => {
    const state = game("basic");
    attach(state, "V1", "ring", "Martinelli's Ring");
    const engine = new VtesEngine(state, testRegistry);
    toStrike(engine);
    take(engine, "Alice", "play:Coma:basic");
    runOutAction(engine, state);
    expect(find(state, "M").inTorpor).toBe(true);
  });

  it("NEGATIVE SPACE: never struck at a Ring bearer (\"cannot be the target\")", () => {
    const state = game("superior");
    attach(state, "M", "ring", "Martinelli's Ring");
    const engine = new VtesEngine(state, testRegistry);
    toStrike(engine);
    const seen = runOutAction(engine, state);
    expect(seen.some((o) => o.startsWith("Alice|strike:hand"))).toBe(true);
    expect(seen.some((o) => o.includes("play:Coma"))).toBe(false);
    expect(find(state, "M").inTorpor).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Sleep of Reason (101803)", () => {
  /** V1 (capacity 5) holds Sleep of Reason. W: younger, 1 blood. M: younger,
   *  2 blood. N: older, 0 blood. T: younger, 0 blood, in torpor. */
  function game(level: "basic" | "superior"): GameState {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { disciplines: { dem: level }, blood: 3, capacity: 5 });
    Object.assign(find(state, "W"), { capacity: 4, blood: 1 });
    Object.assign(find(state, "M"), { capacity: 4, blood: 2 });
    Object.assign(find(state, "N"), { capacity: 6, blood: 0 });
    seat(state, "Carol").minions.push({
      ...find(state, "N"),
      id: "T",
      name: "T",
      capacity: 3,
      blood: 0,
      inTorpor: true,
      attached: [],
    });
    seat(state, "Alice").hand.push({ id: "sr", name: "Sleep of Reason" });
    return state;
  }
  const offered = (engine: VtesEngine, level = "basic") =>
    ids(engine)
      .filter((o) => o.startsWith(`play:Sleep of Reason:${level}:`))
      .sort();

  it("[dem] a younger READY vampire with 0 or 1 blood, never the actor", () => {
    const engine = new VtesEngine(game("basic"), testRegistry);
    // Not M (2 blood), not N (older), not T (in torpor), not V1.
    expect(offered(engine)).toEqual(["play:Sleep of Reason:basic:V1:W:sr"]);
  });

  it("[DEM] the same age or older too", () => {
    const state = game("superior");
    Object.assign(find(state, "M"), { capacity: 5, blood: 1 }); // same age now
    const engine = new VtesEngine(state, testRegistry);
    expect(offered(engine, "superior")).toEqual([
      "play:Sleep of Reason:superior:V1:M:sr",
      "play:Sleep of Reason:superior:V1:N:sr",
      "play:Sleep of Reason:superior:V1:W:sr",
    ]);
  });

  it("NEGATIVE SPACE: a Ring bearer is never its target", () => {
    const state = game("basic");
    attach(state, "W", "ring", "Martinelli's Ring");
    const engine = new VtesEngine(state, testRegistry);
    expect(offered(engine)).toEqual([]);
  });

  it("sends the target to torpor, without a combat, for 2 blood", () => {
    const state = game("basic");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "play:Sleep of Reason:basic:V1:W:sr");
    runOutAction(engine, state);
    expect(find(state, "W").inTorpor).toBe(true);
    expect(find(state, "V1").blood).toBe(1);
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(false);
  });

  it("fizzles if the target has 2 or more blood at resolution [LSJ 20090514]", () => {
    const state = game("basic");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "play:Sleep of Reason:basic:V1:W:sr");
    find(state, "W").blood = 2; // fed after announcement
    runOutAction(engine, state);
    expect(find(state, "W").inTorpor).toBe(false);
    expect(find(state, "V1").blood).toBe(1); // the cost stays paid
    expect(seat(state, "Alice").ashHeap?.map((c) => c.id)).toContain("sr");
  });
});

// ---------------------------------------------------------------------------

describe("Cardinal Sin: Insubordination (100296)", () => {
  const CS = "play:Cardinal Sin: Insubordination:";
  /** Alice's V1: an untitled Sabbat vampire. Bob's M: an archbishop. */
  function game(): GameState {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { sect: "sabbat", title: null, blood: 4, capacity: 6 });
    Object.assign(find(state, "M"), { sect: "sabbat", title: "archbishop", blood: 4, capacity: 6 });
    Object.assign(find(state, "W"), { sect: "sabbat", title: "cardinal", blood: 4, capacity: 6 });
    seat(state, "Bob").hand = [{ id: "cs", name: "Cardinal Sin: Insubordination" }];
    return state;
  }
  function blockCombat(state: GameState): { engine: VtesEngine; seen: string[] } {
    const engine = new VtesEngine(state, testRegistry);
    const seen: string[] = [];
    take(engine, "Alice", "bleed:V1");
    // Before the block, nothing.
    seen.push(...ids(engine).map((o) => `${engine.decision()?.seat}|${o}`));
    take(engine, "Bob", "block:M");
    return { engine, seen };
  }

  it("after the combat this vampire blocked: the acting vampire goes to torpor", () => {
    const state = game();
    const { engine, seen } = blockCombat(state);
    expect(seen.some((o) => o.includes(CS))).toBe(false);
    const played = take(engine, "Bob", CS);
    // Only the blocker, though W is titled too; and while locked.
    expect(played).toBe(`${CS}basic:M:cs`);
    expect(find(state, "M").locked).toBe(true);
    runOutAction(engine, state);
    expect(find(state, "V1").inTorpor).toBe(true);
  });

  it("NEGATIVE SPACE: not against a titled or non-Sabbat vampire, nor by an untitled one", () => {
    for (const tweak of [
      (s: GameState) => (find(s, "V1").title = "bishop"),
      (s: GameState) => (find(s, "V1").sect = "camarilla"),
      (s: GameState) => (find(s, "M").title = null),
      (s: GameState) => (find(s, "M").title = "bishop"), // not one of the four
    ]) {
      const state = game();
      tweak(state);
      const { engine } = blockCombat(state);
      const seen = runOutAction(engine, state);
      expect(seen.some((o) => o.includes(CS))).toBe(false);
      expect(find(state, "V1").inTorpor).toBe(false);
    }
  });

  it("NEGATIVE SPACE: not if the opposing vampire is no longer ready", () => {
    const state = game();
    // M's hand strike (2) is more than V1's 1 blood: V1 goes to torpor.
    find(state, "V1").blood = 1;
    find(state, "M").strength = 2;
    const { engine } = blockCombat(state);
    const seen = runOutAction(engine, state);
    expect(find(state, "V1").inTorpor).toBe(true);
    expect(seen.some((o) => o.includes(CS))).toBe(false);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["cs"]);
  });

  it("after a rush's combat, by the vampire it named", () => {
    const state = game();
    seat(state, "Alice").hand.push({ id: "br", name: "Bum's Rush" });
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "play:Bum's Rush:basic:V1:M:br");
    const played = take(engine, "Bob", CS);
    expect(played).toBe(`${CS}basic:M:cs`);
    // The combat came first.
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(true);
    runOutAction(engine, state);
    expect(find(state, "V1").inTorpor).toBe(true);
  });

  it("NEGATIVE SPACE: a rush on ANOTHER minion gives this vampire nothing", () => {
    const state = game();
    seat(state, "Alice").hand.push({ id: "br", name: "Bum's Rush" });
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "play:Bum's Rush:basic:V1:N:br"); // Carol's N
    const seen = runOutAction(engine, state);
    expect(seen.some((o) => o.includes(CS))).toBe(false);
  });
});
