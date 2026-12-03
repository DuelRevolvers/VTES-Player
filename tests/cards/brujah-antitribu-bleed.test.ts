/**
 * Bundle C, wave 133 — bleed, the Edge and "since your last turn"
 * (docs/brujah-antitribu-design.md §5): Father Juan Carlos (200458),
 * Urraca (201417), Marcel de Breau (200909) and Toy Chest Test (102002),
 * plus the two vampire stamps Toy Chest Test reads.
 *
 * In every fixture Alice's prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, UncontrolledEntry } from "../../src/engine/index.ts";
import { VtesEngine, prospectiveBleed } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}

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

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** Step, preferring to do nothing, until `prefix` is offered. */
function walkTo(engine: VtesEngine, prefix: string, limit = 160): boolean {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
    const pick =
      dp.options.find((o) => o.id === "pass") ??
      dp.options.find((o) => o.id === "end") ??
      dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  return false;
}

/** Step, preferring to do nothing, until no action is on the stack. */
function finishAction(engine: VtesEngine, state: GameState, limit = 80): void {
  for (let i = 0; i < limit && state.frames.some((f) => f.kind === "action"); i++) {
    const dp = engine.decision();
    if (!dp) return;
    const pick =
      dp.options.find((o) => o.id === "pass") ??
      dp.options.find((o) => o.id.startsWith("press:end")) ??
      dp.options.find((o) => o.id === "end") ??
      dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  if (state.frames.some((f) => f.kind === "action")) throw new Error("the action never ended");
}

const juanOpts = (engine: VtesEngine) =>
  optionIds(engine).filter((o) => o.startsWith("ability:Father Juan Carlos (G4)") && o.includes(":stealthGrant:"));

// ---------------------------------------------------------------------------
// Father Juan Carlos
// ---------------------------------------------------------------------------

describe("Father Juan Carlos (200458) — blood for −1 bleed and +1 stealth", () => {
  function juanBleeds(blood: number, wIntercept: number) {
    const state = threeSeatGame();
    const juan = asVampire(find(state, "V1"), "Father Juan Carlos (G4)");
    juan.blood = blood;
    juan.capacity = 6;
    intercept(find(state, "W"), wIntercept);
    const engine = new VtesEngine(state, testRegistry);
    if (!walkTo(engine, "bleed:V1")) throw new Error("no bleed");
    runTrace(engine, [["Alice", "bleed:V1"]]);
    return { state, engine, juan };
  }

  it("is offered on his own bleed only once a block makes stealth needed, and again while it stays needed", () => {
    const { state, engine, juan } = juanBleeds(3, 1);
    // Before any block attempt, stealth is not needed (p. 26).
    expect(juanOpts(engine)).toEqual([]);
    if (!walkTo(engine, "block:W")) throw new Error("no block");
    runTrace(engine, [["Bob", "block:W"]]);

    const first = juanOpts(engine);
    expect(first).toHaveLength(1);
    runTrace(engine, [["Alice", first[0]!]]);
    expect(juan.blood).toBe(2);

    // Stealth 1 against intercept 1 still loses the block, so it is still
    // needed, and the owner's ruling lets him pay again.
    const second = juanOpts(engine);
    expect(second).toHaveLength(1);
    runTrace(engine, [["Alice", second[0]!]]);
    expect(juan.blood).toBe(1);

    // Stealth 2 against intercept 1: no longer needed, so not offered,
    // though he still has blood.
    expect(juanOpts(engine)).toEqual([]);
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    const mods = state.eventLog.filter(
      (e) =>
        (e.type === "StealthModified" || e.type === "BleedAmountModified") &&
        e.actionId === af.actionId &&
        e.source === "Father Juan Carlos (G4)",
    );
    expect(mods.map((e) => [e.type, "delta" in e ? e.delta : 0])).toEqual([
      ["StealthModified", 1],
      ["BleedAmountModified", -1],
      ["StealthModified", 1],
      ["BleedAmountModified", -1],
    ]);

    // The block fails and the bleed resolves at 1 − 2: it burns nothing
    // and does not take the Edge.
    const bobPool = seat(state, "Bob").pool;
    finishAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(bobPool);
    expect(state.edge).not.toBe("Alice");
  });

  it("stops when he runs out of blood, even while stealth is still needed", () => {
    const { engine, juan } = juanBleeds(1, 2);
    if (!walkTo(engine, "block:W")) throw new Error("no block");
    runTrace(engine, [["Bob", "block:W"]]);
    const first = juanOpts(engine);
    expect(first).toHaveLength(1);
    runTrace(engine, [["Alice", first[0]!]]);
    expect(juan.blood).toBe(0);
    expect(juanOpts(engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not on a hunt, where stealth is needed", () => {
    const state = threeSeatGame();
    const juan = asVampire(find(state, "V1"), "Father Juan Carlos (G4)");
    juan.capacity = 6;
    juan.blood = 2;
    intercept(find(state, "W"), 1);
    const engine = new VtesEngine(state, testRegistry);
    if (!walkTo(engine, "hunt:V1")) throw new Error("no hunt");
    runTrace(engine, [["Alice", "hunt:V1"]]);
    if (!walkTo(engine, "block:W")) throw new Error("no block on the hunt");
    runTrace(engine, [["Bob", "block:W"]]);
    // The hunt's +1 stealth against intercept 1: stealth IS needed, so
    // only the bleed filter keeps him out.
    expect(juanOpts(engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not on a stablemate's bleed", () => {
    const state = threeSeatGame();
    const juan = asVampire(find(state, "V1"), "Father Juan Carlos (G4)");
    juan.blood = 3;
    seat(state, "Alice").minions.push(makeMinion("V9", "Alice", { capacity: 4, blood: 2 }));
    intercept(find(state, "W"), 1);
    const engine = new VtesEngine(state, testRegistry);
    if (!walkTo(engine, "bleed:V9")) throw new Error("no bleed");
    runTrace(engine, [["Alice", "bleed:V9"]]);
    if (!walkTo(engine, "block:W")) throw new Error("no block");
    runTrace(engine, [["Bob", "block:W"]]);
    expect(juanOpts(engine)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Urraca
// ---------------------------------------------------------------------------

describe("Urraca (201417) — +1 bleed while you control the Edge", () => {
  it("bleeds for 2 with the Edge and 1 without, and follows the Edge", () => {
    const state = threeSeatGame();
    const urraca = asVampire(find(state, "V1"), "Urraca (G4)");
    state.edge = null;
    expect(prospectiveBleed(state, urraca, "Bob")).toBe(1);
    state.edge = "Alice";
    expect(prospectiveBleed(state, urraca, "Bob")).toBe(2);
    state.edge = "Bob";
    expect(prospectiveBleed(state, urraca, "Bob")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Marcel de Breau, and Toy Chest Test: both played in a master phase
// ---------------------------------------------------------------------------

/** A game parked in Alice's MASTER phase with `name` in hand. */
function masterPhase(name: string, setup: (s: GameState) => void = () => {}): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind === "turn") {
    tf.phase = "master";
    tf.masterActionsLeft = 1;
  }
  setup(state);
  seat(state, "Alice").hand.push({ id: "m1", name });
  return state;
}

function playMaster(engine: VtesEngine, name: string, includes = ""): void {
  const opt = engine
    .decision()!
    .options.find((o) => o.id.startsWith(`play:${name}`) && o.id.includes(includes));
  if (!opt) throw new Error(`${name} was not offered: ${optionIds(engine).join(", ")}`);
  runTrace(engine, [
    ["Alice", opt.id],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // as played
  ]);
}

describe("Marcel de Breau (200909) — pool on a Gehenna card, with the Edge", () => {
  /** Bob's Marcel; Alice plays `card` in whichever phase it is played in
   *  (an event in the discard phase, a master in the master phase);
   *  returns Bob's pool change across the play. */
  function bobGains(card: string, edge: string | null): number {
    const state = threeSeatGame();
    asVampire(find(state, "W"), "Marcel de Breau (G3)");
    // An id no fixture card uses: the fixture hand already holds a "c1".
    seat(state, "Alice").hand.push({ id: "gx1", name: card });
    const engine = new VtesEngine(state, testRegistry);
    if (!walkTo(engine, `play:${card}`)) throw new Error(`${card} was never offered`);
    // Set the Edge only now: the walk passes through unlock phases.
    state.edge = edge;
    const before = seat(state, "Bob").pool;
    const opt = optionIds(engine).find((o) => o.startsWith(`play:${card}`))!;
    runTrace(engine, [["Alice", opt]]);
    for (
      let i = 0;
      i < 20 && !state.eventLog.some((e) => e.type === "CardResolved" && e.cardId === "gx1");
      i++
    ) {
      const dp = engine.decision();
      if (!dp) break;
      const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
      runTrace(engine, [[dp.seat, pick.id]]);
    }
    expect(state.eventLog.some((e) => e.type === "CardPlayed" && e.cardId === "gx1")).toBe(true);
    return seat(state, "Bob").pool - before;
  }

  it("pays his controller when ANY Methuselah plays a Gehenna card while that controller has the Edge", () => {
    // The Unmasking is a Gehenna event; Alice plays it, Bob's Marcel pays Bob.
    expect(bobGains("The Unmasking", "Bob")).toBe(1);
  });

  it("NEGATIVE SPACE: nothing without the Edge, or when another seat holds it", () => {
    expect(bobGains("The Unmasking", null)).toBe(0);
    expect(bobGains("The Unmasking", "Alice")).toBe(0);
  });

  it("NEGATIVE SPACE: nothing for a card that is not a Gehenna card", () => {
    expect(bobGains("Ascendance", "Bob")).toBe(0);
  });

  it("+1 bleed", () => {
    const state = threeSeatGame();
    const marcel = asVampire(find(state, "V1"), "Marcel de Breau (G3)");
    expect(prospectiveBleed(state, marcel, "Bob")).toBe(2);
  });
});

describe("Toy Chest Test (102002) — burn a small Sabbat vampire put into play since your last turn", () => {
  /** Alice has a ready Sabbat capacity-6 vampire; Bob's W is the candidate:
   *  Sabbat, capacity 3, put into play on turn 5. Alice's last turn ended
   *  on turn 4 unless the setup says otherwise. */
  function table(setup: (s: GameState) => void = () => {}): GameState {
    return masterPhase("Toy Chest Test", (s) => {
      Object.assign(find(s, "V1"), { sect: "sabbat", capacity: 6 });
      Object.assign(find(s, "W"), { sect: "sabbat", capacity: 3, enteredPlayTurn: 5 });
      seat(s, "Alice").lastTurnEnded = 4;
      setup(s);
    });
  }
  const offered = (state: GameState) =>
    optionIds(new VtesEngine(state, testRegistry)).filter((o) => o.startsWith("play:Toy Chest Test"));

  it("burns another Methuselah's vampire put into play after your last turn ended", () => {
    const state = table();
    playMaster(new VtesEngine(state, testRegistry), "Toy Chest Test", "W");
    expect(seat(state, "Bob").minions.map((m) => m.id)).not.toContain("W");
  });

  it("burns your own vampire, and one in torpor (owner ruling, §5.4)", () => {
    const state = table((s) => {
      seat(s, "Alice").minions.push(
        makeMinion("V8", "Alice", { sect: "sabbat", capacity: 2, inTorpor: true, enteredPlayTurn: 6 }),
      );
    });
    expect(offered(state).some((o) => o.includes("V8"))).toBe(true);
    playMaster(new VtesEngine(state, testRegistry), "Toy Chest Test", "V8");
    expect(seat(state, "Alice").minions.map((m) => m.id)).not.toContain("V8");
  });

  it("before you have finished a turn, any stamped vampire counts", () => {
    const state = table((s) => {
      delete seat(s, "Alice").lastTurnEnded;
    });
    expect(offered(state).some((o) => o.includes("W"))).toBe(true);
  });

  it("NEGATIVE SPACE: not a vampire put into play DURING your last turn, or before it", () => {
    // [LSJ 20020429]: "your last turn does not qualify".
    expect(offered(table((s) => (find(s, "W").enteredPlayTurn = 4)))).toEqual([]);
    expect(offered(table((s) => (find(s, "W").enteredPlayTurn = 2)))).toEqual([]);
    expect(offered(table((s) => delete find(s, "W").enteredPlayTurn))).toEqual([]);
  });

  it("NEGATIVE SPACE: not capacity 4, not a non-Sabbat vampire, not one that has been contested", () => {
    expect(offered(table((s) => (find(s, "W").capacity = 4)))).toEqual([]);
    expect(offered(table((s) => (find(s, "W").sect = "camarilla")))).toEqual([]);
    expect(offered(table((s) => (find(s, "W").contested = true)))).toEqual([]);
    // The positive control: the same table with none of those is offered.
    expect(offered(table())).toHaveLength(1);
  });

  it("NEGATIVE SPACE: the requirement is ONE ready vampire both Sabbat and above capacity 4", () => {
    // The big Sabbat vampire is in torpor: not ready.
    expect(offered(table((s) => (find(s, "V1").inTorpor = true)))).toEqual([]);
    // Capacity 4 is not ABOVE 4.
    expect(offered(table((s) => (find(s, "V1").capacity = 4)))).toEqual([]);
    // A small Sabbat vampire and a big independent one do not add up.
    expect(
      offered(
        table((s) => {
          Object.assign(find(s, "V1"), { capacity: 3 });
          seat(s, "Alice").minions.push(
            makeMinion("V7", "Alice", { sect: "independent", capacity: 8 }),
          );
        }),
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The two stamps
// ---------------------------------------------------------------------------

describe("the stamps Toy Chest Test reads", () => {
  it("a vampire moved from the uncontrolled region is stamped with the current turn", () => {
    const state = threeSeatGame();
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    const u: UncontrolledEntry = { card: makeMinion("U1", "Bob", { capacity: 3 }), counters: 3 };
    seat(state, "Bob").uncontrolled.push(u);
    const engine = new VtesEngine(state, testRegistry);
    engine.emit({ type: "VampireEnteredPlay", seat: "Bob", minion: "U1", blood: 3 });
    expect(find(state, "U1").enteredPlayTurn).toBe(tf.turnNumber);
  });

  it("a contested vampire is marked, and keeps the mark", () => {
    const state = threeSeatGame();
    const w = find(state, "W");
    const engine = new VtesEngine(state, testRegistry);
    engine.emit({ type: "ContestBegan", seat: "Bob", cardId: w.id, name: w.name, minion: w.id });
    const held = seat(state, "Bob").contested?.find((c) => c.card.id === w.id);
    expect(held?.minion?.contested).toBe(true);
  });
});
