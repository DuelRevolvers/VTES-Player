/**
 * Bundle C, wave 136 — bishops and archbishops
 * (docs/brujah-antitribu-design.md §8).
 *
 * Crusade: Rome (100471), Armin Brenner (200138), Sela (201259), Sarah
 * Brando (201237), Rigby (201190), Reinforcements (101590). Each crypt
 * ability is the REAL compiled entry (`cryptEntry`), and every referendum
 * is driven through the real polling.
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth } from "../../src/engine/index.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const handlers = buildHandlerRegistry();

function must(state: GameState, id: string): MinionState {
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
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = handlers[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
    ...(entry.aura ? { aura: entry.aura } : {}),
  });
  return m;
}
const SABBAT = { sect: "sabbat", clan: "Brujah antitribu" } as const;

/**
 * Alice's `caller` plays `card`; every decision then takes the first option
 * matching `prefer` (in order), else `pass`, until the referendum and its
 * choices are over and Alice is back in her minion phase.
 */
function callReferendum(
  state: GameState,
  card: string,
  caller: string,
  prefer: string[] = [],
): VtesEngine {
  state.seats[0]!.hand.push({ id: "tc", name: card });
  state.seats[0]!.library = Array.from({ length: 8 }, (_, i) => ({ id: `lib${i}`, name: "Conditioning" }));
  const engine = new VtesEngine(state, testRegistry);
  const play = ids(engine).find((o) => o.startsWith(`play:${card}:`) && o.includes(`:${caller}:`));
  if (!play) throw new Error(`${card} not playable by ${caller}: ${ids(engine).join(", ")}`);
  engine.choose(play);
  for (let i = 0; i < 80; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (dp.window === "turn.minion" && state.frames.length === 1) break;
    // A card's own question after the referendum is the test's to answer.
    if (dp.window === "choice") break;
    const o = dp.options.map((x) => x.id);
    const id =
      prefer.map((p) => o.find((x) => x.startsWith(p))).find((x) => x !== undefined) ??
      o.find((x) => x === "pass");
    if (!id) throw new Error(`stuck at ${dp.window} for ${dp.seat}: ${o.join(", ")}`);
    runTrace(engine, [[dp.seat, id]]);
  }
  return engine;
}

function walkToNextTurn(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 80; i++) {
    const tf = state.frames[0];
    if (tf?.kind === "turn" && tf.seat !== "Alice") return;
    const dp = engine.decision();
    if (!dp) return;
    const pick =
      dp.options.find((o) => o.id === "pass") ?? dp.options.find((o) => o.id === "end");
    if (!pick) return;
    engine.choose(pick.id);
  }
  throw new Error("never left Alice's turn");
}

describe("Crusade: Rome (100471)", () => {
  it("makes a Brujah antitribu Archbishop of Rome, who unlocks in the discard phase", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { title: null, capacity: 6, blood: 4, ...SABBAT });
    const engine = callReferendum(state, "Crusade: Rome", "V1", ["vote:caller:for"]);
    expect(must(state, "V1").title).toBe("archbishop");
    expect(must(state, "V1").titleCity).toBe("Rome");
    expect(must(state, "V1").locked).toBe(true);
    walkToNextTurn(engine, state);
    expect(must(state, "V1").locked).toBe(false);
  });

  it("THE TWIN: a Sabbat Lasombra under Rome stays locked", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), {
      title: null, capacity: 6, blood: 4, sect: "sabbat", clan: "Lasombra",
    });
    const engine = callReferendum(state, "Crusade: Rome", "V1", ["vote:caller:for"]);
    expect(must(state, "V1").title).toBe("archbishop");
    walkToNextTurn(engine, state);
    expect(must(state, "V1").locked).toBe(true);
  });
});

describe("Armin Brenner (200138)", () => {
  function setUp(): GameState {
    const state = threeSeatGame();
    const armin = makeMinion("AB", "Alice", {
      capacity: 10, blood: 6, title: "archbishop", titleCity: "Washington, D.C.", ...SABBAT,
    });
    state.seats[0]!.minions.push(asVampire(armin, "Armin Brenner (G4)"));
    Object.assign(must(state, "V1"), { title: null, capacity: 6, blood: 4, ...SABBAT });
    return state;
  }

  it("gains 1 pool when a referendum he calls passes", () => {
    const state = setUp();
    const before = seat(state, "Alice").pool;
    callReferendum(state, "Crusade: Rome", "AB", ["vote:caller:for"]);
    expect(must(state, "AB").locked).toBe(true);
    expect(seat(state, "Alice").pool).toBe(before + 1);
  });

  it("gains nothing when another vampire calls it", () => {
    const state = setUp();
    const before = seat(state, "Alice").pool;
    callReferendum(state, "Crusade: Rome", "V1", ["vote:caller:for"]);
    expect(must(state, "V1").title).toBe("archbishop");
    expect(seat(state, "Alice").pool).toBe(before);
  });

  it("gains nothing when his referendum fails", () => {
    const state = setUp();
    const before = seat(state, "Alice").pool;
    // Nobody votes: 0–0, and ties fail (p. 28).
    callReferendum(state, "Crusade: Rome", "AB");
    expect(seat(state, "Alice").pool).toBe(before);
  });
});

describe("Sela (201259)", () => {
  function setUp(): GameState {
    const state = threeSeatGame();
    asVampire(Object.assign(must(state, "V1"), { title: "bishop", capacity: 6, blood: 4, ...SABBAT }), "Sela (G2)");
    // Bob is Alice's prey; Carol is her predator.
    Object.assign(must(state, "W"), { title: "bishop", blood: 3, capacity: 5, ...SABBAT });
    Object.assign(must(state, "M"), { title: null, blood: 3, capacity: 5 });
    Object.assign(must(state, "N"), { title: "bishop", blood: 3, capacity: 5, ...SABBAT });
    return state;
  }

  it("becoming an archbishop burns 1 blood from each ready bishop of her prey", () => {
    const state = setUp();
    callReferendum(state, "Crusade: Rome", "V1", ["vote:caller:for"]);
    expect(must(state, "V1").title).toBe("archbishop");
    expect(must(state, "W").blood).toBe(2);
    // Not a bishop, and a bishop who is not the prey's: untouched.
    expect(must(state, "M").blood).toBe(3);
    expect(must(state, "N").blood).toBe(3);
  });

  it("a prey bishop in torpor keeps its blood", () => {
    const state = setUp();
    must(state, "W").inTorpor = true;
    callReferendum(state, "Crusade: Rome", "V1", ["vote:caller:for"]);
    expect(must(state, "V1").title).toBe("archbishop");
    expect(must(state, "W").blood).toBe(3);
  });

  it("a Crusade on another vampire triggers nothing", () => {
    const state = setUp();
    const other = makeMinion("V2", "Alice", { title: null, capacity: 6, blood: 4, ...SABBAT });
    state.seats[0]!.minions.push(other);
    callReferendum(state, "Crusade: Rome", "V2", ["vote:caller:for"]);
    expect(must(state, "V2").title).toBe("archbishop");
    expect(must(state, "W").blood).toBe(3);
  });

  it("gets +1 bleed", () => {
    const state = setUp();
    expect(must(state, "V1").attached[0]!.statics.bleed).toBe(1);
  });
});

describe("Sarah Brando (201237)", () => {
  function bleedStealth(tweak: (s: GameState) => void): number {
    const state = threeSeatGame();
    asVampire(Object.assign(must(state, "V1"), { title: null, ...SABBAT }), "Sarah Brando (G2)");
    tweak(state);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const announced = state.eventLog.find((e) => e.type === "ActionAnnounced");
    if (!announced || announced.type !== "ActionAnnounced") throw new Error("no action");
    return currentStealth(state, announced.actionId);
  }

  it("-1 stealth bleeding a Methuselah who controls a ready bishop", () => {
    expect(bleedStealth((s) => { must(s, "W").title = "bishop"; })).toBe(-1);
  });

  it("…or a ready archbishop", () => {
    expect(bleedStealth((s) => { must(s, "W").title = "archbishop"; })).toBe(-1);
  });

  it("no change when the bishop is in torpor", () => {
    expect(
      bleedStealth((s) => { Object.assign(must(s, "W"), { title: "bishop", inTorpor: true }); }),
    ).toBe(0);
  });

  it("no change for another title, or a bishop at a seat the action is not directed at", () => {
    expect(bleedStealth((s) => { must(s, "W").title = "prince"; })).toBe(0);
    expect(bleedStealth((s) => { must(s, "N").title = "bishop"; })).toBe(0);
  });
});

describe("Rigby, Crusade Vanguard (201190)", () => {
  /** Alice's V1 acts; Bob's M (Rigby) blocks. Rigby's predator is Alice. */
  function setUp(actorSect: "sabbat" | "camarilla" = "sabbat"): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), {
      title: "bishop", capacity: 8, blood: 4, sect: actorSect, clan: "Brujah antitribu",
    });
    asVampire(Object.assign(must(state, "M"), { blood: 5, capacity: 6, ...SABBAT }), "Rigby, Crusade Vanguard (G2)");
    return state;
  }
  /** A hunt: +1 inherent stealth, so Rigby's block fails at 0 intercept. */
  function failBlock(state: GameState): VtesEngine {
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "hunt:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
    ]);
    for (let i = 0; i < 20; i++) {
      if (state.eventLog.some((e) => e.type === "BlockFailed")) break;
      const dp = engine.decision()!;
      if (dp.window.startsWith("choice")) break;
      runTrace(engine, [[dp.seat, dp.options.find((o) => o.id === "pass")!.id]]);
    }
    return engine;
  }
  const moved = (state: GameState, to: string): boolean =>
    state.eventLog.some((e) => e.type === "BloodGained" && e.minion === to && e.amount === 1) &&
    state.eventLog.some((e) => e.type === "BloodBurned" && e.minion === "M" && e.amount === 1);

  it("failing to block a Sabbat vampire moves 1 blood to the predator's bishop", () => {
    const state = setUp();
    failBlock(state);
    expect(state.eventLog.some((e) => e.type === "BlockFailed" && e.blocker === "M")).toBe(true);
    expect(moved(state, "V1")).toBe(true);
    expect(must(state, "M").blood).toBe(4);
  });

  it("a bishop at full capacity gets nothing", () => {
    const state = setUp();
    must(state, "V1").blood = 8;
    failBlock(state);
    expect(state.eventLog.some((e) => e.type === "BlockFailed")).toBe(true);
    expect(must(state, "M").blood).toBe(5);
  });

  it("failing to block a non-Sabbat vampire moves nothing", () => {
    const state = setUp("camarilla");
    failBlock(state);
    expect(state.eventLog.some((e) => e.type === "BlockFailed")).toBe(true);
    expect(must(state, "M").blood).toBe(5);
  });

  it("a SUCCESSFUL block moves nothing", () => {
    const state = setUp();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(state.frames.some((f) => f.kind === "combat")).toBe(true);
    expect(must(state, "M").blood).toBe(5);
  });

  it("two eligible bishops raise a choice for Rigby's controller", () => {
    const state = setUp();
    state.seats[0]!.minions.push(
      makeMinion("B2", "Alice", { title: "bishop", capacity: 6, blood: 2, ...SABBAT }),
    );
    const engine = failBlock(state);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Bob");
    const o = dp.options.map((x) => x.id);
    expect(o.some((x) => x.endsWith(":bishop:V1"))).toBe(true);
    expect(o.some((x) => x.endsWith(":bishop:B2"))).toBe(true);
    runTrace(engine, [["Bob", o.find((x) => x.endsWith(":bishop:B2"))!]]);
    expect(moved(state, "B2")).toBe(true);
    expect(must(state, "M").blood).toBe(4);
  });
});

describe("Reinforcements (101590)", () => {
  function setUp(): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { title: "bishop", capacity: 6, blood: 4, ...SABBAT });
    seat(state, "Alice").ashHeap = [
      { id: "aA", name: "Conditioning" },
      { id: "aB", name: "Deflection" },
      { id: "aC", name: "Conditioning" },
      { id: "aD", name: "Deflection" },
      { id: "aV", name: "Sela (G2)", crypt: true },
    ];
    seat(state, "Bob").ashHeap = [
      { id: "bA", name: "Conditioning" },
      { id: "bB", name: "Deflection" },
    ];
    return state;
  }
  const shuffled = (state: GameState, s: string): number =>
    state.eventLog.filter((e) => e.type === "LibraryShuffled" && e.seat === s).length;

  it("needs a titled vampire", () => {
    const state = setUp();
    must(state, "V1").title = null;
    state.seats[0]!.hand.push({ id: "tc", name: "Reinforcements" });
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((o) => o.startsWith("play:Reinforcements:"))).toBe(false);
  });

  it("each chosen Methuselah, the caller first, shuffles up to three library cards back", () => {
    const state = setUp();
    const order: string[] = [];
    const engine = callReferendum(state, "Reinforcements", "V1", [
      "terms:Alice,Bob",
      "vote:caller:for",
    ]);
    // The referendum passed and the first question is the caller's.
    let dp = engine.decision()!;
    // callReferendum stops at nothing here: the choices are still open.
    for (let i = 0; i < 10 && dp.window.startsWith("choice"); i++) {
      order.push(dp.seat);
      const o = dp.options.map((x) => x.id);
      // The burned vampire is never offered.
      expect(o.some((x) => x.endsWith(":aV"))).toBe(false);
      const id = o.find((x) => !x.endsWith(":done"))!;
      runTrace(engine, [[dp.seat, id]]);
      dp = engine.decision()!;
    }
    expect(order).toEqual(["Alice", "Alice", "Alice", "Bob", "Bob"]);
    // Three of Alice's four, both of Bob's; the vampire stays.
    expect(seat(state, "Alice").ashHeap!.map((c) => c.id).sort()).toEqual(["aD", "aV"]);
    expect(seat(state, "Bob").ashHeap!.length).toBe(0);
    // Eight, less the card drawn to replace Reinforcements, plus three.
    expect(seat(state, "Alice").library.length).toBe(7 + 3);
    expect(shuffled(state, "Alice")).toBe(1);
    expect(shuffled(state, "Bob")).toBe(1);
    // Removed from the game, never filed.
    expect(seat(state, "Alice").ashHeap!.some((c) => c.id === "tc")).toBe(false);
    expect(state.eventLog.some((e) => e.type === "CardRemovedFromGame" && e.cardId === "tc")).toBe(true);
  });

  it("a seat that moves nothing does not shuffle", () => {
    const state = setUp();
    const engine = callReferendum(state, "Reinforcements", "V1", ["terms:Bob", "vote:caller:for"]);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Bob");
    runTrace(engine, [["Bob", dp.options.find((o) => o.id.endsWith(":done"))!.id]]);
    expect(seat(state, "Bob").ashHeap!.length).toBe(2);
    expect(shuffled(state, "Bob")).toBe(0);
  });

  it("is removed from the game when the referendum fails", () => {
    const state = setUp();
    // Nobody votes: 0–0, and ties fail (p. 28).
    callReferendum(state, "Reinforcements", "V1", ["terms:Alice"]);
    // Eight, less the replacement draw: nothing came back.
    expect(seat(state, "Alice").library.length).toBe(7);
    expect(seat(state, "Alice").ashHeap!.some((c) => c.id === "tc")).toBe(false);
    expect(state.eventLog.some((e) => e.type === "CardRemovedFromGame" && e.cardId === "tc")).toBe(true);
  });

  it("is removed from the game when the action is blocked", () => {
    const state = setUp();
    state.seats[0]!.hand.push({ id: "tc", name: "Reinforcements" });
    const engine = new VtesEngine(state, testRegistry);
    const play = ids(engine).find((o) => o.startsWith("play:Reinforcements:"))!;
    engine.choose(play);
    // An undirected political action has +1 stealth (p. 22): give the
    // blocker the intercept to match it.
    must(state, "M").attached.push({
      card: { id: "icpt", name: "Test intercept" },
      locked: false,
      usedThisPhase: false,
      statics: { intercept: 1 },
      tags: [],
    });
    for (let i = 0; i < 30; i++) {
      if (state.eventLog.some((e) => e.type === "CardRemovedFromGame")) break;
      const dp = engine.decision()!;
      const o = dp.options.map((x) => x.id);
      const id =
        o.find((x) => x.startsWith("terms:Alice")) ??
        o.find((x) => x === "block:M") ??
        o.find((x) => x === "pass") ??
        o.find((x) => x.startsWith("strike:")) ??
        o[0]!;
      runTrace(engine, [[dp.seat, id]]);
    }
    expect(state.eventLog.some((e) => e.type === "BlockSucceeded")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "CardRemovedFromGame" && e.cardId === "tc")).toBe(true);
    expect(seat(state, "Alice").ashHeap!.some((c) => c.id === "tc")).toBe(false);
  });

  it("THE NEGATIVE: a copy discarded from hand goes to the ash heap", () => {
    const state = setUp();
    state.seats[0]!.hand.push({ id: "tc", name: "Reinforcements" });
    const engine = new VtesEngine(state, testRegistry);
    engine.discardFromHand("Alice", "tc", false);
    expect(seat(state, "Alice").ashHeap!.some((c) => c.id === "tc")).toBe(true);
  });
});
