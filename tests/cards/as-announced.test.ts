/**
 * The shared "as the action is announced" window (0.11.89,
 * docs/as-announced-design.md).
 *
 * [ANK 20190425]: cards and effects played "as the action is announced"
 * must be played before any "regular" action modifier or reaction card.
 * Another as-announced card does not close the window; a regular one, from
 * any seat, does. `asAnnouncedOpen` is the one reading, used by every
 * `onlyAsAnnounced` card, Paths in Two Worlds, the `atAnnouncement`
 * locations, Screamer, Yoruba Shrine and Approximation of Loyalty.
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const handlers = buildHandlerRegistry();

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
const ids = (engine: VtesEngine) => engine.decision()?.options.map((o) => o.id) ?? [];
const offers = (engine: VtesEngine, prefix: string) => ids(engine).some((i) => i.startsWith(prefix));

/** Alice's V1 (capacity 8, superior Dominate and Protean) bleeds Bob; Bob's W
 *  is younger. Alice holds Conditioning (a REGULAR modifier) and the
 *  as-announced cards under test. */
function table(): GameState {
  const state = threeSeatGame();
  Object.assign(state.seats[0]!.minions[0]!, {
    capacity: 8,
    blood: 8,
    disciplines: { dom: "superior", pro: "superior" },
  });
  must(state, "W").capacity = 3;
  must(state, "M").locked = true; // a target for The Sleeping Mind
  state.seats[0]!.hand.push(
    { id: "cd1", name: "Conditioning" },
    { id: "sd1", name: "Seduction" },
    { id: "fc1", name: "Form of the Cobra" },
    { id: "tsm1", name: "The Sleeping Mind" },
  );
  return state;
}
/** Bleed, then pass the announcement round: Alice is asked for modifiers. */
function announced(state = table()): VtesEngine {
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ]);
  expect(engine.decision()!.seat).toBe("Alice");
  return engine;
}
const AS_ANNOUNCED = [
  "play:Seduction:basic:V1",
  "play:Form of the Cobra:superior:V1",
  "play:The Sleeping Mind:basic:V1:M",
];

describe("the as-announced window [ANK 20190425]", () => {
  it("is open at the announcement: every as-announced card is offered", () => {
    const engine = announced();
    for (const p of AS_ANNOUNCED) expect(offers(engine, p), p).toBe(true);
    expect(offers(engine, "play:Conditioning")).toBe(true); // the control
  });

  it("closes once a REGULAR action modifier is played", () => {
    const engine = announced();
    runTrace(engine, [
      ["Alice", "play:Conditioning:basic:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(engine.decision()!.seat).toBe("Alice");
    for (const p of AS_ANNOUNCED) expect(offers(engine, p), p).toBe(false);
  });

  it("stays open after another as-announced card", () => {
    const engine = announced();
    runTrace(engine, [
      ["Alice", "play:Seduction:basic:V1:W"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(engine.decision()!.seat).toBe("Alice");
    expect(offers(engine, "play:Form of the Cobra:superior:V1")).toBe(true);
    expect(offers(engine, "play:The Sleeping Mind:basic:V1:M")).toBe(true);
  });

  it("is per MODE: Form of the Cobra's strike is not played as announced", () => {
    const cobra = handlers["Form of the Cobra"]!;
    expect(cobra.playedAsAnnounced?.("superior")).toBe(true);
    expect(cobra.playedAsAnnounced?.("basic")).toBe(false);
    const appr = handlers["Approximation of Loyalty"]!;
    expect(appr.playedAsAnnounced?.("basic")).toBe(true);
    expect(appr.playedAsAnnounced?.("superior")).toBe(false);
    expect(handlers["Conditioning"]!.playedAsAnnounced?.("basic") ?? false).toBe(false);
  });
});
