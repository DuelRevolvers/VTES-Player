/**
 * Bundle D, wave D6 — uncontrolled regions and locations
 * (docs/brujah-camarilla-design.md §11): Menele, G3 (200975), Cairo Int'l
 * Airport (100277) and Rampage (101539).
 *
 * In every fixture it is Alice's turn; her prey is Bob, Bob's is Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function uncontrolled(state: GameState, owner: string, id: string, capacity: number, counters: number): void {
  seat(state, owner).uncontrolled.push({
    card: makeMinion(id, owner, { blood: 0, capacity }),
    counters,
  });
}
function counters(state: GameState, owner: string, id: string): number {
  return seat(state, owner).uncontrolled.find((u) => u.card.id === id)!.counters;
}

/** A seat card in play, with the statics and tags its handler declares. */
function location(state: GameState, owner: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  const p: PermanentInPlay = {
    card: { id, name },
    controller: owner,
    owner,
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? ["location"],
  };
  seat(state, owner).permanents.push(p);
  return p;
}

/** Put a real crypt card's ability onto a minion, as a dealt deck does. */
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  return m;
}

/** Take `first`, then pass every window until the action it began is over. */
function runAction(engine: VtesEngine, state: GameState, first: string): void {
  runTrace(engine, [["Alice", first]]);
  let announced = false;
  for (let i = 0; i < 60; i++) {
    const inAction = state.frames.some((f) => f.kind === "action");
    announced ||= inAction;
    if (announced && !inAction) return;
    const dp = engine.decision();
    if (!dp) return;
    const o = dp.options.map((x) => x.id);
    runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o[0]!]]);
  }
  throw new Error("the action never ended");
}

function announced(state: GameState) {
  const ev = [...state.eventLog].reverse().find((e) => e.type === "ActionAnnounced");
  if (ev?.type !== "ActionAnnounced") throw new Error("no action announced");
  return ev;
}

// ---------------------------------------------------------------------------
// Menele (G3)
// ---------------------------------------------------------------------------

describe("Menele (G3) (200975) — 2 blood to a younger uncontrolled vampire in the unlock phase", () => {
  function game(opts: { blood?: number; turn?: string; torpor?: boolean } = {}) {
    const state = threeSeatGame();
    const v1 = must(state, "V1");
    Object.assign(v1, { capacity: 10, blood: opts.blood ?? 4 });
    if (opts.torpor) v1.inTorpor = true;
    asVampire(v1, "Menele (G3)");
    uncontrolled(state, "Alice", "Y", 4, 1);
    uncontrolled(state, "Alice", "O", 11, 0);
    uncontrolled(state, "Bob", "B", 3, 0);
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    Object.assign(tf, { seat: opts.turn ?? "Alice", phase: "unlock", unlockDone: true, unlockAbilitiesDone: false });
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const MOVE = "ability:Menele (G3):V1:tounc:";

  it("offers only a YOUNGER vampire in HIS controller's region, and moves 2 blood", () => {
    const { state, engine } = game();
    const offered = ids(engine).filter((o) => o.startsWith(MOVE));
    expect(offered).toEqual([`${MOVE}Y`]);
    runTrace(engine, [["Alice", `${MOVE}Y`]]);
    expect(must(state, "V1").blood).toBe(2);
    expect(counters(state, "Alice", "Y")).toBe(3);
    expect(counters(state, "Alice", "O")).toBe(0);
    expect(seat(state, "Alice").pool).toBe(10);
  });

  it("is once per unlock phase", () => {
    const { engine } = game({ blood: 6 });
    runTrace(engine, [["Alice", `${MOVE}Y`]]);
    expect(ids(engine).some((o) => o.startsWith(MOVE))).toBe(false);
  });

  it("works in torpor [LSJ 20011022]", () => {
    const { engine } = game({ torpor: true });
    expect(ids(engine)).toContain(`${MOVE}Y`);
  });

  it("NEGATIVE SPACE: not with fewer than 2 blood, and not in another Methuselah's unlock phase", () => {
    expect(ids(game({ blood: 1 }).engine).some((o) => o.startsWith(MOVE))).toBe(false);
    const other = game({ turn: "Bob" });
    expect(other.engine.decision()?.options.some((o) => o.id.startsWith(MOVE)) ?? false).toBe(false);
  });

  it("has +1 bleed", () => {
    expect(testRegistry["Menele (G3)"]?.cryptEntry?.().statics.bleed).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Cairo Int'l Airport
// ---------------------------------------------------------------------------

describe("Cairo Int'l Airport (100277) — burn 1 blood in the prey's uncontrolled region", () => {
  function game(opts: { cairo?: boolean } = {}) {
    const state = threeSeatGame();
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice"));
    if (opts.cairo !== false) location(state, "Alice", "cairo", "Cairo Int'l Airport");
    uncontrolled(state, "Bob", "U1", 5, 2);
    uncontrolled(state, "Bob", "U2", 5, 0);
    uncontrolled(state, "Carol", "U3", 5, 3);
    uncontrolled(state, "Alice", "U4", 5, 3);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const ACT = "act:Cairo Int'l Airport:cairo:granted:";

  it("offers each minion you control the prey's uncontrolled cards that have blood, and nothing else", () => {
    const { engine } = game();
    const offered = ids(engine).filter((o) => o.startsWith(ACT)).sort();
    expect(offered).toEqual([`${ACT}V1:unc:U1`, `${ACT}V2:unc:U1`]);
  });

  it("is a Ⓓ action at the prey that burns 1 blood to the bank", () => {
    const { state, engine } = game();
    runAction(engine, state, `${ACT}V1:unc:U1`);
    const a = announced(state);
    expect(a.directed).toBe(true);
    expect(a.target).toBe("Bob");
    expect(counters(state, "Bob", "U1")).toBe(1);
    expect(seat(state, "Bob").pool).toBe(10);
    expect(seat(state, "Alice").pool).toBe(10);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("is once each turn per minion, even if it unlocks (p. 20)", () => {
    const { state, engine } = game();
    runAction(engine, state, `${ACT}V1:unc:U1`);
    must(state, "V1").locked = false;
    const offered = ids(engine).filter((o) => o.startsWith(ACT));
    expect(offered).toEqual([`${ACT}V2:unc:U1`]);
  });

  it("NEGATIVE SPACE: no Cairo, no action", () => {
    expect(ids(game({ cairo: false }).engine).some((o) => o.includes("Cairo"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Rampage
// ---------------------------------------------------------------------------

describe("Rampage (101539) — burn any location, +1 stealth if it is yours", () => {
  function game(opts: { pot?: boolean } = {}) {
    const state = threeSeatGame();
    if (opts.pot !== false) must(state, "V1").disciplines = { pot: "basic" };
    seat(state, "Alice").hand.push({ id: "rp", name: "Rampage" });
    location(state, "Alice", "mine", "Powerbase: Chicago");
    location(state, "Bob", "theirs", "Threestar Cab Company");
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  function play(engine: VtesEngine, target: string): string {
    const id = ids(engine).find((o) => o.startsWith("play:Rampage:") && o.includes(target) && o.endsWith(":rp"));
    if (!id) throw new Error(`Rampage at ${target} not offered: ${ids(engine).join(", ")}`);
    return id;
  }
  function stealthFromRampage(state: GameState): number {
    return state.eventLog
      .filter((e) => e.type === "StealthModified" && e.source === "Rampage")
      .reduce((n, e) => n + (e.type === "StealthModified" ? e.delta : 0), 0);
  }

  it("burns your OWN location as an undirected +1 stealth action", () => {
    const { state, engine } = game();
    runAction(engine, state, play(engine, "mine"));
    const a = announced(state);
    expect(a.directed).toBe(false);
    expect(stealthFromRampage(state)).toBe(1);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "mine")).toBe(false);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "theirs")).toBe(true);
  });

  it("burns another Methuselah's location as a Ⓓ action with no extra stealth", () => {
    const { state, engine } = game();
    runAction(engine, state, play(engine, "theirs"));
    const a = announced(state);
    expect(a.directed).toBe(true);
    expect(a.target).toBe("Bob");
    expect(stealthFromRampage(state)).toBe(0);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "theirs")).toBe(false);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "mine")).toBe(true);
  });

  it("NEGATIVE SPACE: requires Potence", () => {
    expect(ids(game({ pot: false }).engine).some((o) => o.startsWith("play:Rampage:"))).toBe(false);
  });

  it("Arson still never targets your own location", () => {
    const { state, engine } = game();
    seat(state, "Alice").hand.push({ id: "ar", name: "Arson" });
    const fresh = new VtesEngine(state, testRegistry);
    const arson = ids(fresh).filter((o) => o.startsWith("play:Arson:"));
    expect(arson.some((o) => o.includes("theirs"))).toBe(true);
    expect(arson.some((o) => o.includes("mine"))).toBe(false);
    void engine;
  });
});
