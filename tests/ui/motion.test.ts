/**
 * Card movement (docs/meialua-ideas-design.md §3.5): which cards moved,
 * arrived or left between two paints, from their rectangles alone.
 */

import { describe, expect, it } from "vitest";
import { flowsBetween, flowValues, movesBetween, type Rect } from "../../src/ui/motion.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

describe("flowsBetween (§3.6)", () => {
  it("pairs a pool loss of two with a blood gain of two", () => {
    const before = new Map([
      ["pool:Alice", 10],
      ["blood:V1", 1],
    ]);
    const after = new Map([
      ["pool:Alice", 8],
      ["blood:V1", 3],
    ]);
    expect(flowsBetween(before, after)).toEqual({
      changes: [
        { key: "pool:Alice", delta: -2 },
        { key: "blood:V1", delta: 2 },
      ],
      drops: [{ from: "pool:Alice", to: "blood:V1", amount: 2 }],
    });
  });

  it("pairs nothing when two changes could match, but still counts them", () => {
    const before = new Map([
      ["pool:Alice", 10],
      ["pool:Bob", 10],
      ["blood:V1", 1],
    ]);
    const after = new Map([
      ["pool:Alice", 8],
      ["pool:Bob", 8],
      ["blood:V1", 3],
    ]);
    const f = flowsBetween(before, after);
    expect(f.drops).toEqual([]);
    expect(f.changes.length).toBe(3);
  });

  it("a first paint shows nothing moving", () => {
    expect(flowsBetween(null, flowValues(threeSeatGame()))).toEqual({ changes: [], drops: [] });
  });

  it("an amount that appears (a minion entering play) is not a change", () => {
    const f = flowsBetween(new Map([["pool:Alice", 10]]), new Map([["pool:Alice", 10], ["blood:V9", 3]]));
    expect(f).toEqual({ changes: [], drops: [] });
  });

  it("reads pool, blood and uncontrolled counters from a view", () => {
    const state = threeSeatGame();
    const v = flowValues(state);
    expect(v.get("pool:Alice")).toBe(10);
    expect([...v.keys()].some((k) => k.startsWith("blood:"))).toBe(true);
  });
});

const at = (x: number, y: number): Rect => ({ x, y, w: 80, h: 110 });

describe("movesBetween", () => {
  it("returns the moved, added and removed ids", () => {
    const before = new Map([
      ["a", at(0, 0)],
      ["b", at(100, 0)],
      ["gone", at(200, 0)],
    ]);
    const after = new Map([
      ["a", at(0, 0)],
      ["b", at(100, 300)],
      ["new", at(300, 0)],
    ]);
    expect(movesBetween(before, after)).toEqual({
      moved: [{ id: "b", dx: 0, dy: -300 }],
      added: ["new"],
      removed: ["gone"],
    });
  });

  it("a shift under the threshold is not a move", () => {
    const m = movesBetween(new Map([["a", at(0, 0)]]), new Map([["a", at(1, 1)]]));
    expect(m.moved).toEqual([]);
  });

  it("a first paint has nothing to compare, so nothing moves or leaves", () => {
    const m = movesBetween(new Map(), new Map([["a", at(0, 0)]]));
    expect(m).toEqual({ moved: [], added: ["a"], removed: [] });
  });
});
