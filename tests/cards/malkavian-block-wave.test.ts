/**
 * Bundle F wave F3 — the block attempt: failed, taxed, or ending the
 * action (docs/malkavian-design.md §8).
 *
 * Voice of Madness (102129), Shattered Mirror (101758), Circumspect
 * Revelation (100350), Dominion (100574).
 *
 * Every card here is a gate on WHO and WHAT, so each one asserts the
 * negative space beside its positive case: the wrong minion playing it,
 * the wrong opposing minion, the wrong action.
 */

import { describe, expect, it } from "vitest";
import supported from "../../config/supported.json";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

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

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** A card in play on a minion, with the statics and tags its handler gives. */
function attach(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  const p: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
  };
  find(state, minion).attached.push(p);
  return p;
}

/** The Black Hand trait: the `blackHand` tag a crypt entry carries. */
function makeBlackHand(state: GameState, minion: string): void {
  find(state, minion).attached.push({
    card: { id: `bh-${minion}`, name: minion },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["blackHand"],
  });
}

/** Pass every seat through the impulse cycle until the action is gone. */
function settle(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 30; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (!state.frames.some((f) => f.kind === "action" || f.kind === "blockAttempt")) break;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
}

/**
 * Alice's V1 (capacity 4, younger than Bob's M at 5) bleeds Bob, and M
 * attempts to block. Stops with the attempt open and Alice holding the
 * impulse; `bobCard` is in Bob's hand.
 */
function intoBlock(
  bobCard: { id: string; name: string },
  opts: { v1?: Partial<MinionState>; m?: Partial<MinionState>; aliceCard?: { id: string; name: string } } = {},
): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { blood: 3, capacity: 4, ...opts.v1 });
  Object.assign(find(state, "M"), { blood: 3, disciplines: { dem: "basic" }, ...opts.m });
  seat(state, "Bob").hand.push(bobCard);
  if (opts.aliceCard) seat(state, "Alice").hand.push(opts.aliceCard);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // announce
    ["Alice", "pass"], ["Bob", "block:M"],
  ]);
  return { state, engine };
}

describe("F3 admission", () => {
  it("all four are supported", () => {
    const s = supported as Record<string, boolean>;
    for (const id of [102129, 101758, 100350, 100574]) expect(s[String(id)]).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("Voice of Madness (102129)", () => {
  const vom = { id: "vom", name: "Voice of Madness" };

  it("[dem] the blocker locks itself and ends the action: no bleed, no combat", () => {
    const { state, engine } = intoBlock(vom);
    const bobPool = seat(state, "Bob").pool;
    runTrace(engine, [["Alice", "pass"], ["Bob", "play:Voice of Madness:basic:M"]]);
    settle(engine, state);

    expect(find(state, "M").locked).toBe(true); // by the card's own words
    expect(find(state, "M").blood).toBe(2); // its 1-blood cost
    expect(seat(state, "Bob").pool).toBe(bobPool); // the bleed never resolved
    expect(state.eventLog.some((e) => e.type === "BlockSucceeded")).toBe(false);
    expect(state.frames.some((f) => f.kind === "combat")).toBe(false);
    expect(find(state, "V1").blood).toBe(3); // basic burns nothing from the actor
  });

  it("[DEM] as above, and the acting minion burns 1 blood", () => {
    const { state, engine } = intoBlock(vom, { m: { disciplines: { dem: "superior" } } });
    runTrace(engine, [["Alice", "pass"], ["Bob", "play:Voice of Madness:superior:M"]]);
    settle(engine, state);
    expect(find(state, "V1").blood).toBe(2);
    expect(find(state, "M").locked).toBe(true);
  });

  it("[DEM] an acting ALLY burns life, and one at its last life is burned", () => {
    const state = threeSeatGame();
    seat(state, "Alice").minions.push(makeAlly("AL", "Alice", 1));
    Object.assign(find(state, "M"), { blood: 3, disciplines: { dem: "superior" } });
    seat(state, "Bob").hand.push(vom);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:AL"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"], ["Bob", "play:Voice of Madness:superior:M"],
    ]);
    settle(engine, state);
    expect(seat(state, "Alice").minions.some((m) => m.id === "AL")).toBe(false);
  });

  it("not against an OLDER vampire; an equal-capacity one is not younger either", () => {
    for (const capacity of [6, 5]) {
      const { engine } = intoBlock(vom, { v1: { capacity } });
      runTrace(engine, [["Alice", "pass"]]);
      expect(engine.decision()?.seat).toBe("Bob");
      const ids = optionIds(engine);
      expect(ids.some((o) => o.startsWith("play:Voice of Madness"))).toBe(false);
      expect(ids).toContain("pass"); // Bob is being asked, so the gate is the card's
    }
  });

  it("not by the acting minion, even one with Dementation", () => {
    const { state, engine } = intoBlock(vom, {
      v1: { disciplines: { dem: "basic" } },
      aliceCard: { id: "vom2", name: "Voice of Madness" },
    });
    expect(engine.decision()?.seat).toBe("Alice");
    expect(optionIds(engine).some((o) => o.startsWith("play:Voice of Madness"))).toBe(false);
    expect(state.frames.some((f) => f.kind === "blockAttempt")).toBe(true);
  });

  it("not by a minion that is not blocking", () => {
    // Bob's W has Dementation too, but M is the one attempting the block.
    const { state, engine } = intoBlock(vom, { m: { disciplines: {} } });
    Object.assign(find(state, "W"), { disciplines: { dem: "basic" } });
    runTrace(engine, [["Alice", "pass"]]);
    expect(engine.decision()?.seat).toBe("Bob");
    expect(optionIds(engine).some((o) => o.startsWith("play:Voice of Madness"))).toBe(false);
  });

  it("not before a block is attempted", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3, capacity: 4 });
    Object.assign(find(state, "M"), { blood: 3, disciplines: { dem: "basic" } });
    seat(state, "Bob").hand.push(vom);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"], ["Alice", "pass"]]);
    expect(engine.decision()?.seat).toBe("Bob");
    expect(optionIds(engine).some((o) => o.startsWith("play:Voice of Madness"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Shattered Mirror (101758)", () => {
  const sm = { id: "sm", name: "Shattered Mirror" };

  it("[dem] goes on the acting minion at -1 bleed, locks the blocker, ends the action", () => {
    const { state, engine } = intoBlock(sm);
    const bobPool = seat(state, "Bob").pool;
    runTrace(engine, [["Alice", "pass"], ["Bob", "play:Shattered Mirror:basic:M"]]);
    settle(engine, state);

    const on = find(state, "V1").attached.find((p) => p.card.id === "sm");
    expect(on).toBeDefined();
    expect(on!.statics.bleed).toBe(-1);
    expect(on!.controller).toBe("Bob"); // still Bob's card (p. 16)
    expect(find(state, "M").locked).toBe(true);
    expect(seat(state, "Bob").pool).toBe(bobPool);
    expect(state.frames.some((f) => f.kind === "combat")).toBe(false);
    expect(seat(state, "Bob").hand.some((c) => c.id === "sm")).toBe(false);
  });

  it("[DEM] as above, but the blocker stays unlocked", () => {
    const { state, engine } = intoBlock(sm, { m: { disciplines: { dem: "superior" } } });
    runTrace(engine, [["Alice", "pass"], ["Bob", "play:Shattered Mirror:superior:M"]]);
    settle(engine, state);
    expect(find(state, "V1").attached.some((p) => p.card.id === "sm")).toBe(true);
    expect(find(state, "M").locked).toBe(false);
  });

  it("the attached vampire can burn it as an action that costs 1 blood; nobody else can", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3 });
    attach(state, "V1", "sm", "Shattered Mirror");
    const engine = new VtesEngine(state, testRegistry);
    const ids = optionIds(engine);
    expect(ids).toContain("act:Shattered Mirror:sm:burn:V1");
    expect(ids.filter((o) => o.startsWith("act:Shattered Mirror"))).toEqual([
      "act:Shattered Mirror:sm:burn:V1",
    ]);

    runTrace(engine, [["Alice", "act:Shattered Mirror:sm:burn:V1"]]);
    settle(engine, state);
    expect(find(state, "V1").attached.some((p) => p.card.id === "sm")).toBe(false);
    expect(find(state, "V1").blood).toBe(2); // the action's 1-blood cost
  });

  it("an ALLY carrying it cannot burn it: the card says the attached VAMPIRE", () => {
    const state = threeSeatGame();
    seat(state, "Alice").minions.push(makeAlly("AL", "Alice", 3));
    attach(state, "AL", "sm", "Shattered Mirror");
    const engine = new VtesEngine(state, testRegistry);
    const ids = optionIds(engine);
    expect(ids).toContain("bleed:AL"); // the ally is asked for actions
    expect(ids.some((o) => o.startsWith("act:Shattered Mirror"))).toBe(false);
  });

  it("not if the acting minion already has one", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3, capacity: 4 });
    Object.assign(find(state, "M"), { blood: 3, disciplines: { dem: "basic" } });
    attach(state, "V1", "sm0", "Shattered Mirror");
    seat(state, "Bob").hand.push(sm);
    // Voice of Madness beside it: the control that Bob IS asked here.
    seat(state, "Bob").hand.push({ id: "vom", name: "Voice of Madness" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"],
    ]);
    const ids = optionIds(engine);
    expect(ids.some((o) => o.startsWith("play:Voice of Madness:basic:M"))).toBe(true);
    expect(ids.some((o) => o.startsWith("play:Shattered Mirror"))).toBe(false);
  });

  it("not against an older vampire", () => {
    const { engine } = intoBlock(sm, { v1: { capacity: 7 } });
    runTrace(engine, [["Alice", "pass"]]);
    expect(engine.decision()?.seat).toBe("Bob");
    expect(optionIds(engine).some((o) => o.startsWith("play:Shattered Mirror"))).toBe(false);
  });

  it("only against a BLEED: blocking a younger vampire's rush at Bob offers nothing", () => {
    // Voice of Madness has no bleed clause, so it is the positive control
    // on the same block of the same directed, non-bleed action.
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3, capacity: 4 });
    Object.assign(find(state, "M"), { blood: 3, disciplines: { dem: "basic" } });
    seat(state, "Alice").hand.push({ id: "br", name: "Bum's Rush" });
    seat(state, "Bob").hand.push(sm, { id: "vom", name: "Voice of Madness" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Bum's Rush:basic:V1:W:br"]]);
    // Pass the announcement windows until Bob may block.
    for (let i = 0; i < 12 && !optionIds(engine).includes("block:M"); i++) {
      const dp = engine.decision()!;
      runTrace(engine, [[dp.seat, "pass"]]);
    }
    runTrace(engine, [["Bob", "block:M"], ["Alice", "pass"]]);
    const ids = optionIds(engine);
    expect(ids.some((o) => o.startsWith("play:Voice of Madness:basic:M"))).toBe(true);
    expect(ids.some((o) => o.startsWith("play:Shattered Mirror"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Martinelli's Ring meets the two blocker reactions (§8.3)", () => {
  /** M (superior Dementation) blocks V1 holding both cards; who wears the Ring varies. */
  function offers(ringOn: "M" | "V1" | null): string[] {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3, capacity: 4 });
    Object.assign(find(state, "M"), { blood: 3, disciplines: { dem: "superior" } });
    if (ringOn) attach(state, ringOn, "ring", "Martinelli's Ring");
    seat(state, "Bob").hand.push({ id: "vom", name: "Voice of Madness" }, { id: "sm", name: "Shattered Mirror" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"],
    ]);
    expect(engine.decision()?.seat).toBe("Bob");
    return optionIds(engine).filter((o) => o.startsWith("play:"));
  }
  const has = (ids: string[], prefix: string) => ids.some((o) => o.startsWith(prefix));

  it("control: with no Ring, all four modes are offered", () => {
    const ids = offers(null);
    for (const p of [
      "play:Voice of Madness:basic:M",
      "play:Voice of Madness:superior:M",
      "play:Shattered Mirror:basic:M",
      "play:Shattered Mirror:superior:M",
    ]) {
      expect(has(ids, p), p).toBe(true);
    }
  });

  it("a bearing BLOCKER can't lock itself with them; superior Shattered Mirror, aimed only at the actor, stands", () => {
    const ids = offers("M");
    expect(has(ids, "play:Voice of Madness")).toBe(false);
    expect(has(ids, "play:Shattered Mirror:basic:M")).toBe(false);
    expect(has(ids, "play:Shattered Mirror:superior:M")).toBe(true);
  });

  it("a bearing ACTOR can't be given the Mirror or burned; basic Voice of Madness, which touches only the blocker, stands", () => {
    const ids = offers("V1");
    expect(has(ids, "play:Shattered Mirror")).toBe(false);
    expect(has(ids, "play:Voice of Madness:superior:M")).toBe(false);
    expect(has(ids, "play:Voice of Madness:basic:M")).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("Circumspect Revelation (100350)", () => {
  const cr = { id: "cr", name: "Circumspect Revelation" };

  /** Alice's V1 bleeds; Bob's M attempts; Alice holds the card. */
  function game(opts: { blackHand: boolean; m: Partial<MinionState> }): {
    state: GameState;
    engine: VtesEngine;
  } {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3, sect: "sabbat" });
    if (opts.blackHand) makeBlackHand(state, "V1");
    Object.assign(find(state, "M"), opts.m);
    seat(state, "Alice").hand.push(cr);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
    ]);
    return { state, engine };
  }

  it("a Sabbat blocker's attempt fails, it cannot try again, and the bleed lands", () => {
    const { state, engine } = game({ blackHand: true, m: { sect: "sabbat" } });
    const bobPool = seat(state, "Bob").pool;
    expect(optionIds(engine)).toContain("play:Circumspect Revelation:basic:V1:cr");
    runTrace(engine, [["Alice", "play:Circumspect Revelation:basic:V1:cr"]]);
    // The attempt is over and M is not offered again.
    for (let i = 0; i < 30; i++) {
      const dp = engine.decision();
      if (!dp || !state.frames.some((f) => f.kind === "action")) break;
      expect(dp.options.map((o) => o.id)).not.toContain("block:M");
      const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
      runTrace(engine, [[dp.seat, pick.id]]);
    }
    expect(state.eventLog.some((e) => e.type === "BlockSucceeded")).toBe(false);
    expect(seat(state, "Bob").pool).toBe(bobPool - 1);
  });

  it("not against a non-Sabbat vampire's attempt", () => {
    const { engine } = game({ blackHand: true, m: { sect: "camarilla" } });
    expect(engine.decision()?.seat).toBe("Alice");
    expect(optionIds(engine).some((o) => o.startsWith("play:Circumspect Revelation"))).toBe(false);
  });

  it("not against a Sabbat ALLY's attempt", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3, sect: "sabbat" });
    makeBlackHand(state, "V1");
    seat(state, "Bob").minions.push(makeAlly("BA", "Bob", 2, { sect: "sabbat" }));
    seat(state, "Alice").hand.push(cr);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:BA"],
    ]);
    expect(engine.decision()?.seat).toBe("Alice");
    expect(optionIds(engine).some((o) => o.startsWith("play:Circumspect Revelation"))).toBe(false);
  });

  it("requires a Black Hand vampire: a plain Sabbat actor cannot play it", () => {
    const { engine } = game({ blackHand: false, m: { sect: "sabbat" } });
    expect(engine.decision()?.seat).toBe("Alice");
    expect(optionIds(engine).some((o) => o.startsWith("play:Circumspect Revelation"))).toBe(false);
  });

  it("not before a block is attempted", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 3, sect: "sabbat" });
    makeBlackHand(state, "V1");
    seat(state, "Alice").hand.push(cr);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(engine.decision()?.seat).toBe("Alice");
    expect(optionIds(engine).some((o) => o.startsWith("play:Circumspect Revelation"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Dominion (100574)", () => {
  /** Answer everything the cheapest way until `prefix` is on the table. */
  function walkTo(engine: VtesEngine, prefix: string, limit = 120): boolean {
    for (let i = 0; i < limit; i++) {
      const dp = engine.decision();
      if (!dp) return false;
      if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
      const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
      runTrace(engine, [[dp.seat, pick.id]]);
    }
    return false;
  }

  it("goes on a Black Hand vampire, anyone's, in torpor too — never on another", () => {
    const state = threeSeatGame();
    makeBlackHand(state, "V1");
    makeBlackHand(state, "W");
    Object.assign(find(state, "W"), { inTorpor: true });
    seat(state, "Alice").hand.push({ id: "dm", name: "Dominion" });
    const engine = new VtesEngine(state, testRegistry);
    expect(walkTo(engine, "play:Dominion")).toBe(true);
    const ids = optionIds(engine).filter((o) => o.startsWith("play:Dominion"));
    expect(ids.some((o) => o.includes(":V1:"))).toBe(true);
    expect(ids.some((o) => o.includes(":W:"))).toBe(true);
    expect(ids.some((o) => o.includes(":M:"))).toBe(false);
    expect(ids.some((o) => o.includes(":N:"))).toBe(false);

    runTrace(engine, [[engine.decision()!.seat, ids.find((o) => o.includes(":V1:"))!]]);
    for (let i = 0; i < 10 && !find(state, "V1").attached.some((p) => p.card.id === "dm"); i++) {
      const dp = engine.decision();
      if (!dp) break;
      runTrace(engine, [[dp.seat, (dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id]]);
    }
    const on = find(state, "V1").attached.find((p) => p.card.id === "dm");
    expect(on?.statics.blockToll).toEqual({ amount: 1, payWith: "blood", kinds: ["vampire"] });
  });

  it("a vampire can have only one Dominion", () => {
    const state = threeSeatGame();
    makeBlackHand(state, "V1");
    makeBlackHand(state, "W");
    attach(state, "V1", "dm0", "Dominion");
    seat(state, "Alice").hand.push({ id: "dm", name: "Dominion" });
    const engine = new VtesEngine(state, testRegistry);
    expect(walkTo(engine, "play:Dominion")).toBe(true);
    const ids = optionIds(engine).filter((o) => o.startsWith("play:Dominion"));
    expect(ids.some((o) => o.includes(":W:"))).toBe(true);
    expect(ids.some((o) => o.includes(":V1:"))).toBe(false);
  });

  it("a VAMPIRE pays 1 blood to attempt the block; an ally blocks for free", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "W"), { blood: 3 });
    makeBlackHand(state, "W");
    attach(state, "W", "dm", "Dominion");
    seat(state, "Carol").minions.push(makeAlly("CA", "Carol", 2));
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    tf.seat = "Bob"; // Bob's W bleeds Carol, his prey
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Bob", "bleed:W"],
      ["Bob", "pass"], ["Carol", "pass"], ["Alice", "pass"],
      ["Bob", "pass"],
    ]);
    const blocks = optionIds(engine).filter((o) => o.startsWith("block:"));
    expect(blocks).toContain("block:N");
    expect(blocks).toContain("block:CA"); // not barred, as a blood toll would bar an ally

    const nBlood = find(state, "N").blood;
    runTrace(engine, [["Carol", "block:N"]]);
    expect(find(state, "N").blood).toBe(nBlood - 1);
  });

  it("the ally's attempt costs it nothing", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "W"), { blood: 3 });
    makeBlackHand(state, "W");
    attach(state, "W", "dm", "Dominion");
    seat(state, "Carol").minions.push(makeAlly("CA", "Carol", 2));
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    tf.seat = "Bob";
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Bob", "bleed:W"],
      ["Bob", "pass"], ["Carol", "pass"], ["Alice", "pass"],
      ["Bob", "pass"], ["Carol", "block:CA"],
    ]);
    expect(find(state, "CA").blood).toBe(2);
  });

  it("a vampire with no blood cannot attempt to block the bearer", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "W"), { blood: 3 });
    makeBlackHand(state, "W");
    attach(state, "W", "dm", "Dominion");
    Object.assign(find(state, "N"), { blood: 0 });
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    tf.seat = "Bob";
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Bob", "bleed:W"],
      ["Bob", "pass"], ["Carol", "pass"], ["Alice", "pass"],
    ]);
    // With no blocker able to pay, the block window is not opened at all
    // or offers only a pass; either way N is absent.
    for (let i = 0; i < 6; i++) {
      const dp = engine.decision();
      if (!dp || !state.frames.some((f) => f.kind === "action")) break;
      expect(dp.options.map((o) => o.id)).not.toContain("block:N");
      runTrace(engine, [[dp.seat, (dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id]]);
    }
  });
});
