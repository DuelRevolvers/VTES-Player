/**
 * Wave 124 — X costs and investments (docs/x-cost-investments-design.md).
 *
 * Secret Horde (101707), Bounty (100242), Swiss Cut (101917).
 *
 * X is chosen and paid as the card is played (§2). Secret Horde and Bounty
 * size their stores from it; Swiss Cut grows on every investment PLAYED,
 * cancelled or not, and never on its own play (§3.3).
 */

import { describe, expect, it } from "vitest";
import type { GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** Alice's master phase with `actions` master-phase actions. */
function masterPhase(state: GameState, actions = 2): void {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.phase = "master";
  tf.masterActionsLeft = actions;
}

/** Pass until only the turn frame is left (the as-played window closes). */
function settle(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 30 && state.frames.length > 1; i++) {
    const ids = optionIds(engine);
    if (!ids.includes("pass")) throw new Error(`no pass among ${ids.join(", ")}`);
    engine.choose("pass");
  }
}

function seatCard(state: GameState, seat: number, id: string): PermanentInPlay | undefined {
  return state.seats[seat]!.permanents.find((p) => p.card.id === id);
}

function swissCutIn(state: GameState, seat: number, counters = 2): void {
  state.seats[seat]!.permanents.push({
    card: { id: `sc${seat}`, name: "Swiss Cut" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["investment"],
    counters,
  });
}

function bountyOn(state: GameState, minion: string, counters: number): PermanentInPlay {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === minion)!;
  const entry: PermanentInPlay = {
    card: { id: "b1", name: "Bounty" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["Bounty"],
    counters,
    controller: "Carol",
  };
  m.attached.push(entry);
  return entry;
}

/** Bob's M blocks Alice's V1 and goes to torpor from V1's 5 (the Dead Pool
 *  trace), stopping where the strike damage has just resolved. */
function torporM(state: GameState, engine: VtesEngine): void {
  const v1 = state.seats[0]!.minions[0]!;
  Object.assign(v1, { strength: 5, blood: 5, capacity: 5 });
  Object.assign(state.seats[1]!.minions.find((x) => x.id === "M")!, { blood: 1, capacity: 1 });
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"],
    ["Bob", "block:M"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "pass"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "strike:hand"],
    ["Bob", "strike:hand"],
    ["Alice", "pass"],
    ["Bob", "pass"],
  ]);
}

// ---------------------------------------------------------------------------

describe("Secret Horde (101707) — X pool for 2X blood", () => {
  it("offers X from 0 to all of the pool, and no more (p. 9; the last pool ousts, owner 2026-12-05)", () => {
    const state = threeSeatGame();
    masterPhase(state);
    state.seats[0]!.hand.push({ id: "sh", name: "Secret Horde" });
    const ids = optionIds(new VtesEngine(state, testRegistry)).filter((o) =>
      o.startsWith("play:Secret Horde"),
    );
    expect(ids).toHaveLength(11);
    expect(ids).toContain("play:Secret Horde:-:0:sh");
    expect(ids).toContain("play:Secret Horde:-:10:sh");
    expect(ids).not.toContain("play:Secret Horde:-:11:sh");
  });

  it("X = 3 costs 3 pool and holds 6 blood; a master phase action moves 1", () => {
    const state = threeSeatGame();
    masterPhase(state);
    state.seats[0]!.hand.push({ id: "sh", name: "Secret Horde" });
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("play:Secret Horde:-:3:sh");
    settle(engine, state);
    expect(state.seats[0]!.pool).toBe(7);
    expect(seatCard(state, 0, "sh")?.counters).toBe(6);
    expect(seatCard(state, 0, "sh")?.tags).toContain("investment");
    engine.choose("ability:Secret Horde:sh:store:0");
    expect(seatCard(state, 0, "sh")?.counters).toBe(5);
    expect(state.seats[0]!.pool).toBe(8);
  });

  it("X = 0 burns at once [LSJ 20070308], costs nothing, and was still played", () => {
    const state = threeSeatGame();
    masterPhase(state);
    state.seats[0]!.hand.push({ id: "sh", name: "Secret Horde" });
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("play:Secret Horde:-:0:sh");
    settle(engine, state);
    expect(state.seats[0]!.pool).toBe(10);
    expect(seatCard(state, 0, "sh")).toBeUndefined();
    expect(state.eventLog.some((e) => e.type === "CardPlayed" && e.cardId === "sh")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "sh")).toBe(true);
  });

  it("Sudden Reversal's refund gives back X with the printed cost", () => {
    const state = threeSeatGame();
    masterPhase(state);
    state.seats[0]!.hand.push({ id: "sh", name: "Secret Horde" });
    state.seats[1]!.hand.push({ id: "sr", name: "Sudden Reversal" });
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("play:Secret Horde:-:4:sh");
    expect(state.seats[0]!.pool).toBe(6); // paid as played
    engine.choose("pass"); // Alice
    const cancel = optionIds(engine).find((o) => o.startsWith("play:Sudden Reversal"));
    expect(cancel, "Sudden Reversal not offered").toBeDefined();
    engine.choose(cancel!);
    settle(engine, state);
    expect(seatCard(state, 0, "sh")).toBeUndefined();
    expect(state.seats[0]!.pool).toBe(10);
  });
});

describe("Bounty (100242) — X+1 counters on any ready vampire", () => {
  it("is offered on every ready vampire, the player's own included, and on none in torpor", () => {
    const state = threeSeatGame();
    masterPhase(state);
    state.seats[0]!.hand.push({ id: "b1", name: "Bounty" });
    state.seats[1]!.minions.find((x) => x.id === "M")!.inTorpor = true;
    const ids = optionIds(new VtesEngine(state, testRegistry));
    expect(ids).toContain("play:Bounty:-:V1:0:b1");
    expect(ids).toContain("play:Bounty:-:W:0:b1");
    expect(ids.some((o) => o.startsWith("play:Bounty:-:M:"))).toBe(false);
  });

  it("X = 0 holds 1 counter for no pool; X = 2 holds 3 for 2", () => {
    for (const [x, counters, pool] of [[0, 1, 10], [2, 3, 8]] as const) {
      const state = threeSeatGame();
      masterPhase(state);
      state.seats[0]!.hand.push({ id: "b1", name: "Bounty" });
      const engine = new VtesEngine(state, testRegistry);
      engine.choose(`play:Bounty:-:W:${x}:b1`);
      settle(engine, state);
      const w = state.seats[1]!.minions.find((m) => m.id === "W")!;
      const entry = w.attached.find((p) => p.card.id === "b1");
      expect(entry?.counters).toBe(counters);
      // On Bob's vampire, Alice's card (p. 16).
      expect(entry?.controller).toBe("Alice");
      expect(state.seats[0]!.pool).toBe(pool);
    }
  });

  it("sent to torpor in combat: the opposing controller moves 1 or 2, their choice", () => {
    const state = threeSeatGame();
    const entry = bountyOn(state, "M", 3);
    const engine = new VtesEngine(state, testRegistry);
    torporM(state, engine);
    const ids = optionIds(engine);
    expect(ids).toContain("choice:Bounty:b1:collect:1");
    expect(ids).toContain("choice:Bounty:b1:collect:2");
    expect(ids).not.toContain("choice:Bounty:b1:collect:3"); // "up to 2"
    expect(engine.decision()!.seat).toBe("Alice");
    engine.choose("choice:Bounty:b1:collect:2");
    expect(state.seats[0]!.pool).toBe(12);
    expect(entry.counters).toBe(1);
    // Still on the torpid vampire, waiting for a burn.
    const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
    expect(m.inTorpor).toBe(true);
    expect(m.attached.some((p) => p.card.id === "b1")).toBe(true);
  });

  it("going to torpor through the Minor Boon window still pays the opponent it left", () => {
    const state = threeSeatGame();
    const entry = bountyOn(state, "M", 3);
    state.seats[2]!.hand.push({ id: "mnb", name: "Minor Boon" });
    const engine = new VtesEngine(state, testRegistry);
    torporM(state, engine);
    // M is only GOING: its combat is over before it arrives.
    expect(state.eventLog.some((e) => e.type === "TorporPending" && e.minion === "M")).toBe(true);
    for (let i = 0; i < 20 && !optionIds(engine).some((o) => o.startsWith("choice:Bounty")); i++) {
      engine.choose("pass");
    }
    expect(engine.decision()!.seat).toBe("Alice");
    engine.choose("choice:Bounty:b1:collect:2");
    expect(state.seats[0]!.pool).toBe(12);
    expect(entry.counters).toBe(1);
  });

  it("taking the last counter burns the card", () => {
    const state = threeSeatGame();
    bountyOn(state, "M", 1);
    const engine = new VtesEngine(state, testRegistry);
    torporM(state, engine);
    expect(optionIds(engine)).not.toContain("choice:Bounty:b1:collect:2");
    engine.choose("choice:Bounty:b1:collect:1");
    expect(state.seats[0]!.pool).toBe(11);
    const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
    expect(m.attached.some((p) => p.card.id === "b1")).toBe(false);
  });

  it("burned in combat: the opposing controller takes them all", () => {
    const state = threeSeatGame();
    bountyOn(state, "M", 4);
    // M is already empty and takes aggravated damage it cannot survive.
    const v1 = state.seats[0]!.minions[0]!;
    Object.assign(v1, { disciplines: { pro: "basic" }, strength: 3, blood: 5, capacity: 5 });
    Object.assign(state.seats[1]!.minions.find((x) => x.id === "M")!, { blood: 0, capacity: 1 });
    state.seats[0]!.hand.push({ id: "cd1", name: "Claws of the Dead" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
      ["Bob", "block:M"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"],
      ["Alice", "play:Claws of the Dead:basic:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "strike:hand"],
      ["Bob", "strike:hand"],
      ["Alice", "pass"],
      ["Bob", "pass"],
    ]);
    expect(state.seats[1]!.minions.some((x) => x.id === "M")).toBe(false);
    expect(state.seats[0]!.pool).toBe(14);
    expect(state.eventLog.some((e) => e.type === "PoolGained" && e.seat === "Carol")).toBe(false);
  });

  it("diablerized: the diablerist's controller takes them all, once", () => {
    const state = threeSeatGame();
    const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
    m.inTorpor = true;
    bountyOn(state, "M", 3);
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:M");
    for (let i = 0; i < 40 && !state.eventLog.some((e) => e.type === "DiablerieCommitted"); i++) {
      engine.choose(optionIds(engine).includes("pass") ? "pass" : optionIds(engine)[0]!);
    }
    const gains = state.eventLog.filter((e) => e.type === "PoolGained" && e.seat === "Alice");
    expect(gains.map((e) => (e.type === "PoolGained" ? e.amount : 0))).toEqual([3]);
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "b1")).toBe(true);
  });

  it("burned outside combat: nobody gains pool", () => {
    const state = threeSeatGame();
    bountyOn(state, "M", 3);
    const engine = new VtesEngine(state, testRegistry);
    engine.burnMinion("M");
    expect(state.eventLog.some((e) => e.type === "PoolGained")).toBe(false);
  });
});

describe("Swiss Cut (101917) — grows on every investment played", () => {
  it("starts with 2, and its own play does not count (owner ruling 2026-12-01)", () => {
    const state = threeSeatGame();
    masterPhase(state);
    // No second copy anywhere: one at another seat would be contested
    // (p. 17), which is a different question.
    state.seats[0]!.hand.push({ id: "sc", name: "Swiss Cut" });
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("play:Swiss Cut:-:sc");
    settle(engine, state);
    expect(seatCard(state, 0, "sc")?.counters).toBe(2);
    expect(state.eventLog.some((e) => e.type === "CountersChanged" && e.cardId === "sc")).toBe(false);
  });

  it("gains 1 when another seat plays an investment — a cancelled one included", () => {
    const state = threeSeatGame();
    masterPhase(state);
    swissCutIn(state, 2);
    state.seats[0]!.hand.push({ id: "sh", name: "Secret Horde" });
    state.seats[1]!.hand.push({ id: "sr", name: "Sudden Reversal" });
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("play:Secret Horde:-:2:sh");
    engine.choose("pass");
    engine.choose(optionIds(engine).find((o) => o.startsWith("play:Sudden Reversal"))!);
    settle(engine, state);
    expect(seatCard(state, 0, "sh")).toBeUndefined();
    // "A cancelled card has no effect, but it is still considered played."
    expect(seatCard(state, 2, "sc2")?.counters).toBe(3);
  });

  it("does not gain from a master that is not an investment (Slave Auction)", () => {
    const state = threeSeatGame();
    masterPhase(state);
    swissCutIn(state, 2);
    state.seats[0]!.hand.push({ id: "sa", name: "Slave Auction" });
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(optionIds(engine).find((o) => o.startsWith("play:Slave Auction"))!);
    settle(engine, state);
    expect(seatCard(state, 0, "sa")?.counters).toBe(3);
    expect(seatCard(state, 2, "sc2")?.counters).toBe(2);
  });

  it("moves blood to a ready Giovanni you control, and to no other vampire", () => {
    const state = threeSeatGame();
    masterPhase(state);
    swissCutIn(state, 0);
    const alice = state.seats[0]!;
    alice.minions[0]!.clan = "Giovanni";
    alice.minions.push(
      makeMinion("G2", "Alice", { clan: "Giovanni", inTorpor: true }),
      makeMinion("H1", "Alice", { clan: "Hecata" }),
    );
    state.seats[1]!.minions[0]!.clan = "Giovanni"; // Bob's: not "you control"
    const engine = new VtesEngine(state, testRegistry);
    const ids = optionIds(engine).filter((o) => o.startsWith("ability:Swiss Cut:sc0:store:1"));
    expect(ids).toEqual(["ability:Swiss Cut:sc0:store:1:V1"]);
    expect(optionIds(engine)).toContain("ability:Swiss Cut:sc0:store:0");
    const before = alice.minions[0]!.blood;
    engine.choose("ability:Swiss Cut:sc0:store:1:V1");
    expect(alice.minions[0]!.blood).toBe(before + 1);
    expect(seatCard(state, 0, "sc0")?.counters).toBe(1);
  });

  it("is unique: a second copy is not offered while one is in play", () => {
    const state = threeSeatGame();
    masterPhase(state);
    swissCutIn(state, 0);
    state.seats[0]!.hand.push({ id: "sc", name: "Swiss Cut" });
    const ids = optionIds(new VtesEngine(state, testRegistry));
    expect(ids.some((o) => o.startsWith("play:Swiss Cut"))).toBe(false);
  });
});
