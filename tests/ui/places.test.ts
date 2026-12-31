/**
 * Where each card of a section sits (docs/still-table-design.md §2): a card
 * keeps its place, one that leaves leaves a gap, and the next one fills it.
 */

import { describe, expect, it } from "vitest";
import { arrange, placesFor, sectionKey, type Places, type Tile } from "../../src/ui/places.ts";

const tile = (...ids: string[]): Tile => ({ ids });
const stack = (look: string, ...ids: string[]): Tile => ({ ids, look });
/** A section over time: what it shows after each list of tiles. */
function section(places: Places = new Map(), key = "ready:Alice") {
  return (...tiles: Tile[]): Array<string | null> =>
    placesFor(places, key, tiles).map((t) => (t ? t.ids.join("+") : null));
}

describe("a section's places", () => {
  it("puts an arriving card after the others", () => {
    const show = section();
    expect(show(tile("a"), tile("b"))).toEqual(["a", "b"]);
    // Even when the game lists it first.
    expect(show(tile("c"), tile("a"), tile("b"))).toEqual(["a", "b", "c"]);
  });

  it("keeps a gap where a card left, whatever is repainted", () => {
    const show = section();
    show(tile("a"), tile("b"), tile("c"));
    expect(show(tile("b"), tile("c"))).toEqual([null, "b", "c"]);
    expect(show(tile("b"), tile("c"))).toEqual([null, "b", "c"]);
  });

  it("fills the first gap with the next card to arrive", () => {
    const show = section();
    show(tile("a"), tile("b"), tile("c"), tile("d"));
    show(tile("b"), tile("d"));
    expect(show(tile("b"), tile("d"), tile("e"))).toEqual(["e", "b", null, "d"]);
    expect(show(tile("b"), tile("d"), tile("e"), tile("f"), tile("g"))).toEqual(["e", "b", "f", "d", "g"]);
  });

  it("drops the gaps at the end", () => {
    const show = section();
    show(tile("a"), tile("b"), tile("c"));
    show(tile("a"), tile("c"));
    expect(show(tile("a"))).toEqual(["a"]);
    expect(show()).toEqual([]);
  });

  it("moves a card between two sections, with a gap only where it was", () => {
    const places: Places = new Map();
    const ready = section(places, sectionKey("Alice", "ready"));
    const torpor = section(places, sectionKey("Alice", "torpor"));
    ready(tile("a"), tile("b"));
    torpor(tile("x"));
    expect(ready(tile("b"))).toEqual([null, "b"]);
    expect(torpor(tile("a"), tile("x"))).toEqual(["x", "a"]);
    // Rescued: back to the free place.
    expect(torpor(tile("x"))).toEqual(["x"]);
    expect(ready(tile("a"), tile("b"))).toEqual(["a", "b"]);
  });

  it("keeps each player's sections apart", () => {
    const places: Places = new Map();
    section(places, sectionKey("Alice", "ready"))(tile("a"));
    expect(section(places, sectionKey("Bob", "ready"))(tile("b"))).toEqual(["b"]);
  });

  it("starts with no gaps on a new table, and in a view without places", () => {
    const show = section();
    show(tile("a"), tile("b"));
    show(tile("b"));
    expect(section()(tile("b"))).toEqual(["b"]);
    expect(placesFor(null, "ready:Alice", [tile("b")])).toHaveLength(1);
  });

  it("copes with a rewind that brings cards back", () => {
    const show = section();
    show(tile("a"), tile("b"), tile("c"));
    show(tile("c"));
    expect(show(tile("a"), tile("b"), tile("c")).sort()).toEqual(["a", "b", "c"]);
  });
});

describe("a stack's place", () => {
  it("stays when a copy locks, whichever copy it is", () => {
    for (const locked of ["a", "b", "c"]) {
      const show = section();
      show(stack("free", "a", "b", "c"), tile("x"));
      const rest = ["a", "b", "c"].filter((id) => id !== locked);
      expect(show(stack("free", ...rest), stack("locked", locked), tile("x"))).toEqual([
        rest.join("+"),
        "x",
        locked,
      ]);
    }
  });

  it("stays when the copy comes back", () => {
    const show = section();
    show(stack("free", "a", "b"), tile("x"));
    show(stack("locked", "a"), stack("free", "b"), tile("x"));
    expect(show(stack("free", "a", "b"), tile("x"))).toEqual(["a+b", "x"]);
  });

  it("holds one place when two stacks merge into one", () => {
    const show = section();
    show(stack("free", "a"), tile("x"), stack("locked", "b", "c"));
    expect(show(stack("free", "a", "b", "c"), tile("x"))).toEqual(["a+b+c", "x"]);
  });
});

it("draws every tile exactly once, and changes neither list", () => {
  const before = Object.freeze([tile("a"), null, tile("b")]);
  const tiles = Object.freeze([tile("b"), tile("c"), tile("d")]);
  const now = arrange(before, tiles);
  expect(now.filter((t) => t !== null)).toHaveLength(3);
  expect(new Set(now)).toEqual(new Set(tiles));
});
