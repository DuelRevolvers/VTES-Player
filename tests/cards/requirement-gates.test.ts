/**
 * Two requirement gaps closed in 0.11.74.
 *
 * 1. "Requires a VAMPIRE" on a card with no Discipline. An ally plays a
 *    card "as a vampire" only through a Discipline it has [LSJ 20060409],
 *    so on these cards the word VAMPIRE is the only thing that keeps an
 *    ally off. Atonement shows why a capacity clause is not enough: an
 *    ally's capacity is 0, which passes "capacity 5 or less".
 * 2. A clan icon on an action modifier is a requirement (p. 10), and
 *    KRCG's text does not repeat it. No vampire of these three clans is in
 *    the pool yet, so the cards are whole but inert until their clans open.
 *
 * Every negative has a positive control in the same scenario, differing
 * only in the one property the gate reads.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** Walk Alice's bleed with pass-first answers; true if Alice is ever
 *  offered `prefix` before the action ends. */
function aliceOffered(
  engine: VtesEngine,
  state: GameState,
  prefix: string,
  bobBlocks: boolean,
): boolean {
  let started = false;
  for (let i = 0; i < 80; i++) {
    const inAction = state.frames.some((f) => f.kind === "action");
    if (inAction) started = true;
    else if (started) return false;
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.seat === "Alice" && dp.options.some((o) => o.id.startsWith(prefix))) return true;
    const block = bobBlocks ? dp.options.find((o) => o.id === "block:M") : undefined;
    runTrace(engine, [[dp.seat, (block ?? dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id]]);
  }
  return false;
}

describe("Requires a VAMPIRE: actions an ally cannot take", () => {
  it("Atonement: a capacity-4 vampire may, an ally (capacity 0 passes 'or less') may not", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { capacity: 4, blood: 4 });
    const alice = state.seats[0]!;
    alice.minions.push(makeAlly("AL", "Alice", 3));
    alice.hand.push({ id: "at1", name: "Atonement" });
    const engine = new VtesEngine(state, testRegistry);
    const o = ids(engine);
    expect(o.some((id) => id.startsWith("play:Atonement:basic:V1"))).toBe(true);
    expect(o.some((id) => id.startsWith("play:Atonement:basic:AL"))).toBe(false);
  });

  it("Kaymakli Barrier: the oldest vampire may, an ally given the same capacity may not", () => {
    // The ally gets capacity 11 so "a younger ready vampire" has targets
    // for it too: only the VAMPIRE requirement can be what refuses it.
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { capacity: 11, blood: 4 });
    const alice = state.seats[0]!;
    alice.pool = 10;
    const al = makeAlly("AL", "Alice", 3);
    al.capacity = 11;
    alice.minions.push(al);
    alice.hand.push({ id: "kb1", name: "Kaymakli Barrier" });
    const engine = new VtesEngine(state, testRegistry);
    const o = ids(engine);
    expect(o.some((id) => id.startsWith("play:Kaymakli Barrier:basic:V1"))).toBe(true);
    expect(o.some((id) => id.startsWith("play:Kaymakli Barrier:basic:AL"))).toBe(false);
  });
});

describe("clan icons on action modifiers are requirements (p. 10)", () => {
  // A stealth modifier is offered only in a live block attempt (p. 26), so
  // Bob blocks for the first two; Innocent Bystander needs the bleed to
  // SUCCEED and a crypt card to remove, so Bob lets it through.
  const cases: Array<[name: string, clan: string, bobBlocks: boolean]> = [
    ["Uncontrolled Impulse", "Ishtarri", true],
    ["Walk through Arcadia", "Malkavian antitribu", true],
    ["Innocent Bystander", "Ventrue antitribu", false],
  ];
  for (const [name, clan, bobBlocks] of cases) {
    it(`${name}: only a ${clan} acting vampire is offered it`, () => {
      for (const ofClan of [true, false]) {
        const state = threeSeatGame();
        const v1 = find(state, "V1");
        Object.assign(v1, { blood: 4, clan: ofClan ? clan : "Brujah" });
        state.seats[1]!.crypt = [makeMinion("bc1", "Bob", { capacity: 3 })];
        state.seats[0]!.hand.push({ id: "c1", name });
        const engine = new VtesEngine(state, testRegistry);
        runTrace(engine, [["Alice", "bleed:V1"]]);
        expect(
          aliceOffered(engine, state, `play:${name}`, bobBlocks),
          `${name} ofClan=${ofClan}`,
        ).toBe(ofClan);
      }
    });
  }
});
