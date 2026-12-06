/**
 * The phase bar and the step trackers (docs/meialua-ideas-design.md §3.1,
 * §3.12): pure functions over the state, derived on every paint.
 */
import { describe, expect, it } from "vitest";
import type {
  ActionFrame,
  ActionStep,
  CombatFrame,
  CombatStep,
  DecisionPoint,
  Frame,
  GameState,
  ReferendumFrame,
  TurnPhase,
  WindowId,
} from "../../src/engine/index.ts";
import {
  ACTION_CELL,
  COMBAT_CELL,
  PHASE_LABEL,
  phaseBarFor,
  REFERENDUM_CELL,
  TRACKER_LABELS,
  trackerFor,
} from "../../src/ui/steps.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

function atPhase(phase: TurnPhase, counts = { mpa: 1, transfers: 4 }): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture has no turn frame");
  tf.phase = phase;
  tf.turnNumber = 3;
  tf.masterActionsLeft = counts.mpa;
  tf.transfersLeft = counts.transfers;
  return state;
}

describe("phaseBarFor (3.12)", () => {
  const phases = Object.keys(PHASE_LABEL) as TurnPhase[];

  it("names the five phases in turn order, none empty", () => {
    expect(phases).toEqual(["unlock", "master", "minion", "influence", "discard"]);
    for (const p of phases) expect(PHASE_LABEL[p].length).toBeGreaterThan(0);
  });

  it("marks earlier phases done, the current one current, later ones next", () => {
    for (const [at, phase] of phases.entries()) {
      const bar = phaseBarFor(atPhase(phase))!;
      expect(bar.cells.map((c) => c.state)).toEqual(
        phases.map((_, i) => (i < at ? "done" : i === at ? "current" : "next")),
      );
    }
  });

  it("carries the master phase actions and the transfers on the current cell only", () => {
    const master = phaseBarFor(atPhase("master", { mpa: 2, transfers: 4 }))!;
    expect(master.cells[1]).toMatchObject({ label: "Master", state: "current", count: 2 });
    expect(master.cells.filter((c) => c.count !== undefined)).toHaveLength(1);

    const influence = phaseBarFor(atPhase("influence", { mpa: 1, transfers: 3 }))!;
    expect(influence.cells[3]).toMatchObject({ label: "Influence", state: "current", count: 3 });
    expect(influence.cells.filter((c) => c.count !== undefined)).toHaveLength(1);

    // A count of 0 is still a count: "no transfers left" is the reading.
    const spent = phaseBarFor(atPhase("influence", { mpa: 1, transfers: 0 }))!;
    expect(spent.cells[3]!.count).toBe(0);

    const minion = phaseBarFor(atPhase("minion"))!;
    expect(minion.cells.some((c) => c.count !== undefined)).toBe(false);
  });

  it("reads Turn N and the seat, and says Your turn only for this client's seat", () => {
    const state = atPhase("minion");
    expect(phaseBarFor(state)!.line).toBe("Turn 3 · Alice");
    expect(phaseBarFor(state)!.yours).toBe(false); // hotseat: no badge
    expect(phaseBarFor(state, "Alice")!.yours).toBe(true);
    expect(phaseBarFor(state, "Bob")!.yours).toBe(false);
  });

  it("gives null with no turn frame", () => {
    const state = threeSeatGame();
    state.frames = [];
    expect(phaseBarFor(state)).toBeNull();
  });
});

// trackerFor reads only a frame's kind, step and naming fields, so these
// frames carry exactly those; the rest of each frame is the engine's.
const action = (step: ActionStep, extra: Partial<ActionFrame> = {}): Frame =>
  ({
    kind: "action",
    step,
    actionKind: "bleed",
    card: null,
    directed: true,
    target: "Bob",
    ...extra,
  }) as unknown as ActionFrame;
const combat = (step: CombatStep): Frame =>
  ({ kind: "combat", step, round: 2 }) as unknown as CombatFrame;
const referendum = (
  step: ReferendumFrame["step"],
  extra: Partial<ReferendumFrame> = {},
): Frame =>
  ({
    kind: "referendum",
    step,
    variant: "political",
    cardName: "Anarch Revolt",
    ...extra,
  }) as unknown as ReferendumFrame;
const ask = (window: WindowId, seat: string): DecisionPoint => ({
  seq: 1,
  seat,
  window,
  options: [],
});

/** Every cell before the current one is done, every one after it next. */
function expectOrdered(frame: Frame): string {
  const t = trackerFor(frame, null)!;
  const at = t.cells.findIndex((c) => c.state === "current");
  expect(at).toBeGreaterThanOrEqual(0);
  t.cells.forEach((c, i) =>
    expect(c.state).toBe(i < at ? "done" : i === at ? "current" : "next"),
  );
  return t.cells[at]!.label;
}

describe("trackerFor (3.1)", () => {
  it("draws no empty cell label", () => {
    expect(TRACKER_LABELS.length).toBeGreaterThan(0);
    for (const label of TRACKER_LABELS) expect(label.trim()).not.toBe("");
  });

  it("orders the cells for every action, combat and referendum step", () => {
    for (const s of Object.keys(ACTION_CELL) as ActionStep[]) expectOrdered(action(s));
    for (const s of Object.keys(COMBAT_CELL) as CombatStep[]) expectOrdered(combat(s));
    for (const s of Object.keys(REFERENDUM_CELL) as ReferendumFrame["step"][]) {
      expectOrdered(referendum(s));
    }
  });

  it("puts each step in the cell a player would name", () => {
    expect(expectOrdered(action("announce"))).toBe("Announce");
    expect(expectOrdered(action("A"))).toBe("Blocks");
    expect(expectOrdered(action("B"))).toBe("Blocks");
    expect(expectOrdered(action("C"))).toBe("Resolve");
    expect(expectOrdered(action("afterResolution"))).toBe("After");
    expect(expectOrdered(combat("beforeRange"))).toBe("Before range");
    expect(expectOrdered(combat("chooseStrike"))).toBe("Strikes");
    expect(expectOrdered(combat("goingToTorpor"))).toBe("Damage");
    expect(expectOrdered(combat("endOfRound"))).toBe("End of round");
    expect(expectOrdered(referendum("terms"))).toBe("Terms");
    expect(expectOrdered(referendum("polling"))).toBe("Votes");
    // The tally asks nobody, so Result is done by the time After is current.
    const after = trackerFor(referendum("afterResolution"), null)!;
    expect(after.cells.map((c) => [c.label, c.state])).toEqual([
      ["Terms", "done"],
      ["Votes", "done"],
      ["Result", "done"],
      ["After", "current"],
    ]);
  });

  it("names the step in plain words", () => {
    expect(trackerFor(action("A"), null)!.line).toBe("Bleed at Bob: waiting for blocks.");
    expect(
      trackerFor(
        action("A", {
          actionKind: "cardEffect",
          directed: false,
          target: null,
          card: { instance: { id: "c1", name: "Anarch Revolt" }, mode: null, params: {} },
        } as Partial<ActionFrame>),
        null,
      )!.line,
    ).toBe("Anarch Revolt: waiting for blocks.");
    expect(trackerFor(combat("press"), null)!.line).toBe(
      "Combat, round 2: deciding whether to press.",
    );
    expect(
      trackerFor(
        referendum("afterResolution", { passed: true, votesFor: 5, votesAgainst: 3 }),
        null,
      )!.line,
    ).toBe("Anarch Revolt: passed, 5 to 3.");
    expect(
      trackerFor(referendum("polling", { variant: "bloodHunt", cardName: "" }), null)!.line,
    ).toBe("Blood hunt: voting.");
  });

  it("says whose decision it is only when the decision is this frame's", () => {
    const blocks = action("A");
    expect(trackerFor(blocks, ask("action.effects", "Bob"), "Bob")!.line).toMatch(
      /Your decision\.$/,
    );
    expect(trackerFor(blocks, ask("action.effects", "Bob"), "Alice")!.line).toMatch(
      /Waiting on Bob\.$/,
    );
    // The decision belongs to the combat inside the action, so the action's
    // line names nobody; the combat's does.
    expect(trackerFor(blocks, ask("combat.press", "Bob"), "Bob")!.line).toBe(
      "Bleed at Bob: waiting for blocks.",
    );
    expect(trackerFor(combat("press"), ask("combat.press", "Bob"), "Bob")!.line).toMatch(
      /Your decision\.$/,
    );
    // A guest who is not asked has no decision, and names nobody.
    expect(trackerFor(blocks, null, "Alice")!.line).not.toMatch(/decision|Waiting/);
  });

  it("gives null for a frame with no tracker", () => {
    const state = threeSeatGame();
    expect(trackerFor(state.frames[0]!, null)).toBeNull();
  });
});
