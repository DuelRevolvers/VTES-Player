/**
 * The compact log (docs/meialua-ideas-design.md §7.2): a run of identical
 * lines is drawn once, ×N.
 */

import { describe, expect, it } from "vitest";
import { compactLines, type LogRow } from "../../src/ui/compactlog.ts";

const draw = (
  text: string,
  weight: "major" | "normal" | "minor" = "minor",
): Extract<LogRow, { kind: "event" }> => ({
  kind: "event",
  text,
  weight,
});

describe("compactLines", () => {
  it("merges a run of identical lines, with its count", () => {
    const out = compactLines([draw("Alice draws a card"), draw("Alice draws a card"), draw("Alice draws a card")]);
    expect(out).toEqual([{ ...draw("Alice draws a card"), count: 3 }]);
  });

  it("keeps lines apart when the text or the weight differs", () => {
    const out = compactLines([draw("A"), draw("B"), draw("A"), draw("A", "major")]);
    expect(out.map((r) => r.count)).toEqual([1, 1, 1, 1]);
  });

  it("a note between two identical lines keeps them apart", () => {
    const out = compactLines([draw("A"), { kind: "note", text: "Bob left" }, draw("A")]);
    expect(out.map((r) => r.count)).toEqual([1, 1, 1]);
  });

  it("never merges a line a rewind would undo with one it would not", () => {
    const out = compactLines([draw("A"), { ...draw("A"), undoing: true }, { ...draw("A"), undoing: true }]);
    expect(out.map((r) => r.count)).toEqual([1, 2]);
  });

  it("never merges notes", () => {
    const out = compactLines([
      { kind: "note", text: "x" },
      { kind: "note", text: "x" },
    ]);
    expect(out.map((r) => r.count)).toEqual([1, 1]);
  });
});
