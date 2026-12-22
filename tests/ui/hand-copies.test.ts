/**
 * Hand copies together (docs/meialua-ideas-design.md §4.5).
 *
 * A card the order has never seen lands right after the last copy of the
 * same name already shown, wherever the player dragged the copies, and at
 * the end when there is no copy. The pure functions are tested here; the
 * only code outside them is one `rememberHand` call in the loop.
 */

import { describe, expect, it } from "vitest";
import { orderHand, rememberHandOrder } from "../../src/ui/render.ts";

/** A hand card. The id says which copy it is; the name is what is shared. */
const card = (id: string, name: string) => ({ id, name });
const ids = (hand: { id: string }[]) => hand.map((c) => c.id);

describe("orderHand: a new card lands by its copies", () => {
  it("goes right after the last copy, not at the end", () => {
    const a1 = card("a1", "Blood Doll");
    const b1 = card("b1", "Govern the Unaligned");
    const c1 = card("c1", "Sudden Reversal");
    const a2 = card("a2", "Blood Doll"); // just drawn
    const out = orderHand([a1, b1, c1, a2], ["a1", "b1", "c1"]);
    expect(ids(out)).toEqual(["a1", "a2", "b1", "c1"]);
    // Negative space: the old rule put it at the end.
    expect(ids(out).at(-1)).not.toBe("a2");
  });

  it("follows the copies the player dragged apart: after the LAST one shown", () => {
    const hand = [
      card("a1", "Blood Doll"),
      card("b1", "Govern the Unaligned"),
      card("c1", "Sudden Reversal"),
      card("a3", "Blood Doll"),
      card("d1", "Pentex"),
      card("a2", "Blood Doll"), // just drawn
    ];
    // The player has dragged a3 well away from a1.
    const out = orderHand(hand, ["a1", "b1", "c1", "a3", "d1"]);
    expect(ids(out)).toEqual(["a1", "b1", "c1", "a3", "a2", "d1"]);
    // Not beside the FIRST copy, and not at the end.
    expect(ids(out).indexOf("a2")).not.toBe(ids(out).indexOf("a1") + 1);
    expect(ids(out).at(-1)).not.toBe("a2");
  });

  it("reads the copy's place from the player's order, not from the engine's", () => {
    const hand = [
      card("a1", "Blood Doll"),
      card("b1", "Govern the Unaligned"),
      card("a2", "Blood Doll"),
    ];
    // The engine has a1 first; the player put it last.
    const out = orderHand(hand, ["b1", "a1"]);
    expect(ids(out)).toEqual(["b1", "a1", "a2"]);
  });

  it("lands at the end when no copy is in hand", () => {
    const hand = [
      card("a1", "Blood Doll"),
      card("b1", "Govern the Unaligned"),
      card("z1", "Archon Investigation"), // just drawn, one of a kind
    ];
    const out = orderHand(hand, ["a1", "b1"]);
    expect(ids(out)).toEqual(["a1", "b1", "z1"]);
    expect(ids(out).indexOf("z1")).not.toBe(0);
  });

  it("matches the whole name: a card with a longer name is not a copy", () => {
    const hand = [
      card("a1", "Blood Doll"),
      card("b1", "Blood Doll II"),
      card("a2", "Blood Doll"),
    ];
    const out = orderHand(hand, ["a1", "b1"]);
    // a2 is a copy of a1 alone, so it goes between them.
    expect(ids(out)).toEqual(["a1", "a2", "b1"]);
  });

  it("leaves the order of every other card as the player set it", () => {
    const hand = [
      card("d1", "Pentex"),
      card("b1", "Govern the Unaligned"),
      card("a1", "Blood Doll"),
      card("c1", "Sudden Reversal"),
      card("a2", "Blood Doll"), // just drawn
      card("z1", "Archon Investigation"), // just drawn
    ];
    const order = ["d1", "b1", "a1", "c1"];
    const out = orderHand(hand, order);
    expect(ids(out)).toEqual(["d1", "b1", "a1", "a2", "c1", "z1"]);
    // The old cards keep their relative order exactly.
    expect(ids(out).filter((id) => order.includes(id))).toEqual(order);
  });

  it("still drops a card that has left the hand", () => {
    // b1 was played since; the order still remembers it.
    const hand = [
      card("a1", "Blood Doll"),
      card("c1", "Sudden Reversal"),
      card("a2", "Blood Doll"), // just drawn
    ];
    const out = orderHand(hand, ["a1", "b1", "c1"]);
    expect(ids(out)).toEqual(["a1", "a2", "c1"]);
    expect(ids(out)).not.toContain("b1");
  });

  it("puts two new copies of a new card together", () => {
    const hand = [
      card("a1", "Blood Doll"),
      card("b1", "Govern the Unaligned"),
      card("z1", "Archon Investigation"), // drawn
      card("c1", "Sudden Reversal"), // drawn
      card("z2", "Archon Investigation"), // drawn
    ];
    const out = orderHand(hand, ["a1", "b1"]);
    expect(ids(out)).toEqual(["a1", "b1", "z1", "z2", "c1"]);
  });

  it("leaves the hand alone when no order has been expressed", () => {
    const hand = [card("x", "Blood Doll"), card("y", "Blood Doll")];
    expect(orderHand(hand, [])).toBe(hand);
  });
});

describe("rememberHandOrder: a card stays where it landed", () => {
  it("keeps a new card by its copy after the copy is played", () => {
    const a1 = card("a1", "Blood Doll");
    const b1 = card("b1", "Govern the Unaligned");
    const c1 = card("c1", "Sudden Reversal");
    const a2 = card("a2", "Blood Doll");
    let order = ["a1", "b1", "c1"];

    const shown = ids(orderHand([a1, b1, c1, a2], order));
    expect(shown).toEqual(["a1", "a2", "b1", "c1"]);
    order = rememberHandOrder(order, shown);

    // a1 is played. a2 has no copy now, but it must not jump to the end.
    const after = orderHand([b1, c1, a2], order);
    expect(ids(after)).toEqual(["a2", "b1", "c1"]);
    // Without remembering, the old rule would have moved it to the end.
    expect(ids(orderHand([b1, c1, a2], ["a1", "b1", "c1"]))).toEqual(["b1", "c1", "a2"]);
  });

  it("gives a player who has never dragged anything an order to land in", () => {
    const first = ["a1", "b1", "c1"];
    const order = rememberHandOrder([], first);
    expect(order).toEqual(first);
    const hand = [
      card("a1", "Blood Doll"),
      card("b1", "Govern the Unaligned"),
      card("c1", "Sudden Reversal"),
      card("a2", "Blood Doll"),
    ];
    expect(ids(orderHand(hand, order))).toEqual(["a1", "a2", "b1", "c1"]);
  });

  it("inserts each unknown card after the one shown before it, and keeps stale ids in place", () => {
    // x1 was played, so it is not shown, but the order still holds its place.
    const out = rememberHandOrder(["a1", "x1", "b1"], ["a1", "a2", "b1", "z1"]);
    expect(out).toEqual(["a1", "a2", "x1", "b1", "z1"]);
  });

  it("changes nothing when every shown card is already in the order", () => {
    const order = ["a1", "a2", "b1"];
    expect(rememberHandOrder(order, ["a2", "b1"])).toEqual(order);
  });

  it("does not touch the array it was given", () => {
    const order = ["a1"];
    rememberHandOrder(order, ["a1", "a2"]);
    expect(order).toEqual(["a1"]);
  });
});
