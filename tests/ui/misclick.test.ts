/**
 * §4.3's misclick guard (docs/meialua-ideas-design.md §4.3).
 */
import { describe, expect, it } from "vitest";
import type { DecisionPoint, LegalOption } from "../../src/engine/index.ts";
import { BLOCK_GUARD_MS, guardMs, guardNow, isGuarded } from "../../src/ui/misclick.ts";

const pass = { id: "pass", kind: "pass", label: "No block" } as LegalOption;
const block = {
  id: "block:m1",
  kind: "declareBlock",
  label: "Block with m1",
  minion: "m1",
  wouldSucceed: true,
} as unknown as LegalOption;
const bleed = {
  id: "bleed:m2",
  kind: "takeAction",
  label: "Bleed",
  minion: "m2",
  action: "bleed",
} as unknown as LegalOption;

const blockDp = (seq: number): DecisionPoint =>
  ({ seq, seat: "Bob", window: "action.announce", options: [block, pass] }) as DecisionPoint;
const minionDp = (seq: number): DecisionPoint =>
  ({ seq, seat: "Bob", window: "turn.minion", options: [bleed, pass] }) as DecisionPoint;

describe("guardMs", () => {
  it("holds a block question for 1.5 seconds and a minion-phase decision not at all", () => {
    expect(guardMs(blockDp(1))).toBe(1500);
    expect(BLOCK_GUARD_MS).toBe(1500);
    expect(guardMs(minionDp(1))).toBe(0);
    expect(guardMs(null)).toBe(0);
  });

  it("holds back the Pass and nothing else", () => {
    expect(isGuarded(pass)).toBe(true);
    expect(isGuarded(block)).toBe(false);
  });
});

describe("guardNow", () => {
  it("starts on the first paint of a block question", () => {
    const g = guardNow(null, blockDp(7), 1000, true);
    expect(g.keep).toEqual({ seq: 7, startedAt: 1000 });
    expect(g.remainingMs).toBe(1500);
    expect(g.totalMs).toBe(1500);
  });

  it("survives a repaint of the same decision without restarting", () => {
    const first = guardNow(null, blockDp(7), 1000, true);
    const again = guardNow(first.keep, blockDp(7), 1600, true);
    expect(again.keep).toEqual({ seq: 7, startedAt: 1000 });
    expect(again.remainingMs).toBe(900);
    const done = guardNow(again.keep, blockDp(7), 3000, true);
    expect(done.remainingMs).toBe(0);
  });

  it("starts again on a new decision", () => {
    const first = guardNow(null, blockDp(7), 1000, true);
    const next = guardNow(first.keep, blockDp(8), 5000, true);
    expect(next.keep).toEqual({ seq: 8, startedAt: 5000 });
    expect(next.remainingMs).toBe(1500);
  });

  it("holds nothing when switched off, or on a decision with no block", () => {
    expect(guardNow(null, blockDp(7), 1000, false)).toEqual({ keep: null, remainingMs: 0, totalMs: 0 });
    expect(guardNow(null, minionDp(7), 1000, true)).toEqual({ keep: null, remainingMs: 0, totalMs: 0 });
  });
});
