/**
 * Stacked copies (docs/meialua-ideas-design.md §3.4): identical plain
 * copies in play are one tile; anything that tells one apart draws it alone.
 */

import { describe, expect, it } from "vitest";
import type { PermanentInPlay } from "../../src/engine/index.ts";
import { stackPermanents } from "../../src/ui/stacks.ts";

function copy(id: string, extra: Partial<PermanentInPlay> = {}): PermanentInPlay {
  return {
    card: { id, name: "Vessel" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
    controller: "Alice",
    ...extra,
  };
}

const none = (_id: string): boolean => false;
const shape = (
  perms: PermanentInPlay[],
  alone: (id: string) => boolean = none,
  spread?: Set<string>,
): string[][] =>
  stackPermanents(perms, alone, spread).map((s) => s.ids);

describe("stackPermanents", () => {
  it("two plain copies stack, at the first copy's place", () => {
    const other = { ...copy("x"), card: { id: "x", name: "Blood Doll" } };
    expect(shape([copy("a"), other, copy("b")])).toEqual([["a", "b"], ["x"]]);
  });

  it("a locked copy, a copy with a counter, and a copy with an option each stay apart", () => {
    expect(shape([copy("a"), copy("b", { locked: true })])).toEqual([["a"], ["b"]]);
    expect(shape([copy("a"), copy("b", { counters: 1 })])).toEqual([["a"], ["b"]]);
    const vandal = { namedCounters: { vandal: 1 } };
    expect(shape([copy("a", vandal), copy("b", vandal)])).toEqual([["a"], ["b"]]);
    expect(shape([copy("a"), copy("b")], (id) => id === "b")).toEqual([["a"], ["b"]]);
  });

  it("copies under different controllers stay apart", () => {
    expect(shape([copy("a"), copy("b", { controller: "Bob" })])).toEqual([["a"], ["b"]]);
  });

  it("a copy with cards set aside on it stays apart", () => {
    expect(shape([copy("a"), copy("b", { stored: [{ id: "s", name: "x" }] })])).toEqual([["a"], ["b"]]);
  });

  it("gives the copies of a stack one look, and a locked copy another", () => {
    const looks = (perms: PermanentInPlay[]): string[] => stackPermanents(perms, none).map((s) => s.look);
    const [free] = looks([copy("a"), copy("b"), copy("c")]);
    expect(looks([copy("a", { locked: true }), copy("b"), copy("c")])[1]).toBe(free);
    expect(looks([copy("a", { locked: true }), copy("b"), copy("c")])[0]).not.toBe(free);
  });

  it("a spread stack draws every copy alone", () => {
    expect(shape([copy("a"), copy("b"), copy("c")], none, new Set(["a"]))).toEqual([["a"], ["b"], ["c"]]);
  });
});
