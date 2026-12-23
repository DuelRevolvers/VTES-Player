/**
 * Bundle E, wave E8: hidden cards (docs/tzimisce-design.md §8.9).
 *
 * - Pulse of the Canaille, 101517: "+1 stealth action. [aus] For the remainder
 *   of this turn, you may look at all Methuselahs' hands. [AUS] Put this card
 *   on the acting vampire. The vampire with this card gets +2 bleed. A vampire
 *   can have only one Pulse of the Canaille."
 * - Scrying of Secrets, 101702: "Only usable when this vampire successfully
 *   bleeds a Methuselah. [aus] Look at the next 7 cards in that Methuselah's
 *   library. [AUS] As above, and if any of those cards are action cards that
 *   can be used to bleed, that Methuselah discards your choice of one of those
 *   cards."
 *
 * Alice's V1 acts. Bob is her prey, and Carol is the third seat. What every
 * other seat, a spectator, and the network see is tested here; what the bots
 * see is in `tests/ai/tzimisce-hidden.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { currentBleed } from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import catalog from "../../src/cards/catalog.json";
import { at, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock } from "./block-combat.ts";
import { testRegistry } from "../engine/fixtures.ts";

const PULSE = "play:Pulse of the Canaille:";
const SCRY = "play:Scrying of Secrets:";
const LOOK = "choice:Scrying of Secrets:Alice-h0:libraryLook:";
const WATCHERS = ["Bob", "Carol", ""];

const handOf = (state: GameState, viewer: string, whose: string): string[] =>
  redactFor(state, viewer).seats.find((s) => s.id === whose)!.hand.map((c) => c.name);
/** What goes over the network to `viewer`, a spectator for "". */
const wired = (book: AliasBook, state: GameState, viewer: string): string =>
  JSON.stringify(book.state(redactFor(state, viewer), viewer === "" ? null : viewer));

// ---------------------------------------------------------------------------

/** Alice's V1 plays Pulse at `mode`. Bob holds two cards, Carol one. */
function pulse(
  mode: "basic" | "superior",
  tweak: (s: GameState) => void = () => {},
): { state: GameState; engine: VtesEngine; book: AliasBook } {
  const { state, engine } = board((s) => {
    must(s, "V1").disciplines = { aus: "superior" };
    give(s, "Alice", "Pulse of the Canaille");
    give(s, "Bob", "Wake with Evening's Freshness", "Deflection");
    give(s, "Carol", "Dodge");
    for (const who of ["Alice", "Bob", "Carol"]) stock(s, who, 4);
    tweak(s);
  });
  const book = new AliasBook();
  for (const v of WATCHERS) book.state(redactFor(state, v), v === "" ? null : v);
  pick(engine, `${PULSE}${mode}:V1`);
  return { state, engine, book };
}
const home = (engine: VtesEngine) => at(engine, "Alice", "turn.minion");

describe("Pulse of the Canaille, basic", () => {
  it("costs 3 blood, has +1 stealth, and opens nothing before it resolves", () => {
    const { state, engine } = pulse("basic");
    drive(engine, () => viewFor(state, "Alice").action !== undefined);
    expect(viewFor(state, "Alice").action?.stealth).toBe(1);
    expect(handOf(state, "Alice", "Bob")).toEqual(["", ""]);
    drive(engine, home(engine));
    expect(must(state, "V1").blood).toBe(4);
    expect(must(state, "V1").attached).toEqual([]);
  });

  it("shows every hand to the actor, in the masked state and in the view", () => {
    const { state, engine } = pulse("basic");
    drive(engine, home(engine));
    expect(handOf(state, "Alice", "Bob")).toEqual(["Wake with Evening's Freshness", "Deflection"]);
    expect(handOf(state, "Alice", "Carol")).toEqual(["Dodge"]);
    const { hand } = viewFor(state, "Alice").seats.find((s) => s.id === "Bob")!;
    expect(Array.isArray(hand) && hand.map((c) => c.name)).toEqual(["Wake with Evening's Freshness", "Deflection"]);
  });

  it("shows nobody else anything: their views match the views without it", () => {
    const { state, engine } = pulse("basic");
    drive(engine, home(engine));
    const without = structuredClone(state);
    const tf = without.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    expect(tf.handsOpenTo).toBe("Alice");
    delete tf.handsOpenTo;
    for (const viewer of WATCHERS) {
      expect(JSON.stringify(redactFor(state, viewer).seats)).toBe(JSON.stringify(redactFor(without, viewer).seats));
      expect(JSON.stringify(viewFor(state, viewer))).toBe(JSON.stringify(viewFor(without, viewer)));
    }
    // Bob still sees his own hand, and not Carol's.
    expect(handOf(state, "Bob", "Carol")).toEqual([""]);
    expect(handOf(state, "", "Bob")).toEqual(["", ""]);
  });

  it("sends the names over the network to the actor only, and hides the IDs seen", () => {
    const { state, engine, book } = pulse("basic");
    drive(engine, home(engine));
    expect(events(state, "CardsRevealed")).toEqual([
      { type: "CardsRevealed", to: "Alice", cards: ["Bob-h0", "Bob-h1", "Carol-h0"] },
    ]);
    expect(wired(book, state, "Alice")).toContain("Deflection");
    for (const viewer of ["Carol", ""]) {
      const sent = wired(book, state, viewer);
      expect(sent).not.toContain("Deflection");
      expect(sent).not.toContain("Wake with Evening's Freshness");
      expect(sent).not.toMatch(/Bob-h|Carol-h/);
    }
    expect(wired(book, state, "Bob")).not.toContain("Dodge");
  });

  it("shows a card drawn later that turn, and next turn only the cards that were seen", () => {
    const { state, engine } = pulse("basic", (s) => {
      seat(s, "Bob").library[0] = { id: "Bob-l0", name: "Majesty" };
      seat(s, "Bob").library[1] = { id: "Bob-l1", name: "Blur" };
    });
    drive(engine, home(engine));
    engine.drawCards("Bob", 1);
    expect(handOf(state, "Alice", "Bob")).toContain("Majesty");
    expect(handOf(state, "Carol", "Bob")).toEqual(["", "", ""]);
    drive(engine, () => state.frames[0]!.kind === "turn" && state.frames[0]!.seat === "Bob", ["end"]);
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    expect(tf.handsOpenTo).toBeUndefined();
    // Known cards stay known; a card drawn now does not join them.
    expect(handOf(state, "Alice", "Bob")).toEqual(["Wake with Evening's Freshness", "Deflection", "Majesty"]);
    engine.drawCards("Bob", 1);
    expect(handOf(state, "Alice", "Bob")).toEqual(["Wake with Evening's Freshness", "Deflection", "Majesty", ""]);
    expect(handOf(state, "Carol", "Bob")).toEqual(["", "", "", ""]);
  });

  it("opens nothing when the action is blocked", () => {
    const { state, engine } = pulse("basic", (s) => {
      attachIntercept(s);
    });
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, home(engine));
    expect(handOf(state, "Alice", "Bob").every((n) => n === "")).toBe(true);
    expect(events(state, "CardsRevealed")).toEqual([]);
  });
});

/** Bob's M gets +1 intercept, enough for Pulse's stealth. */
function attachIntercept(s: GameState): void {
  must(s, "M").attached.push({
    card: { id: "eye", name: "Conditioning" },
    locked: false,
    usedThisPhase: false,
    statics: { intercept: 1 },
    tags: [],
  });
}

describe("Pulse of the Canaille, superior", () => {
  it("goes on the acting vampire for +2 bleed, and opens no hand", () => {
    const { state, engine } = pulse("superior", (s) => {
      s.seats[0]!.minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2" });
    });
    drive(engine, home(engine));
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual(["Pulse of the Canaille"]);
    expect(events(state, "CardsRevealed")).toEqual([]);
    expect(handOf(state, "Alice", "Bob")).toEqual(["", ""]);
    pick(engine, "bleed:V2");
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    expect(currentBleed(state, af)).toBe(1);
  });

  it("+2 bleed counts in the bearer's bleed", () => {
    const { state, engine } = pulse("superior");
    drive(engine, home(engine));
    must(state, "V1").locked = false;
    pick(engine, "bleed:V1");
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    expect(currentBleed(state, af)).toBe(3);
  });

  it("isn't offered again to the vampire that has one; the basic is, and another vampire may", () => {
    const { state, engine } = pulse("superior");
    drive(engine, home(engine));
    const [mine] = must(state, "V1").attached;
    // The card the engine attached, on a board where V1 hasn't acted yet: a
    // minion can't repeat an action card's action in one turn anyway.
    const later = board((s) => {
      must(s, "V1").disciplines = { aus: "superior" };
      s.seats[0]!.minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2" });
      must(s, "V1").attached.push(structuredClone(mine!));
      give(s, "Alice", "Pulse of the Canaille");
    });
    expect(offered(later.engine, `${PULSE}superior:V1`)).toBe(false);
    expect(offered(later.engine, `${PULSE}basic:V1`)).toBe(true);
    expect(offered(later.engine, `${PULSE}superior:V2`)).toBe(true);
  });
});

// ---------------------------------------------------------------------------

/** The top 7 of Bob's library hold two bleed actions, a rush, and a bleed
 *  modifier; the eighth card is a third bleed action. */
const TOP = ["Govern the Unaligned", "Bum's Rush", "Conditioning", "Majesty", "Computer Hacking", "Blur", "Dodge"];
const EIGHTH = "Social Charm";

/** V1 bleeds Bob, up to the window after a successful bleed. */
function bled(
  level: "basic" | "superior",
  tweak: (s: GameState) => void = () => {},
): { state: GameState; engine: VtesEngine } {
  const { state, engine } = board((s) => {
    must(s, "V1").disciplines = { aus: level };
    give(s, "Alice", "Scrying of Secrets");
    seat(s, "Bob").library = [...TOP, EIGHTH].map((name, i) => ({ id: `Bob-l${i}`, name }));
    tweak(s);
  });
  pick(engine, "bleed:V1");
  return { state, engine };
}
function scry(level: "basic" | "superior", tweak?: (s: GameState) => void) {
  const g = bled(level, tweak);
  const book = new AliasBook();
  for (const v of WATCHERS) book.state(redactFor(g.state, v), v === "" ? null : v);
  drive(g.engine, can(g.engine, `${SCRY}${level}`));
  expect(seat(g.state, "Bob").pool).toBe(9);
  pick(g.engine, `${SCRY}${level}`);
  drive(g.engine, can(g.engine, LOOK));
  return { ...g, book };
}

describe("Scrying of Secrets: the look", () => {
  it("shows the actor the next 7 cards, top first, for 1 blood", () => {
    const { state, engine } = scry("basic");
    expect(engine.decision()!.seat).toBe("Alice");
    expect(ids(engine)).toEqual([`${LOOK}done`]);
    expect(engine.decision()!.options[0]!.label).toContain(TOP.join(", "));
    expect(engine.decision()!.options[0]!.label).not.toContain(EIGHTH);
    expect(state.knowledge?.["Alice"]).toEqual(TOP.map((_, i) => `Bob-l${i}`));
    expect(must(state, "V1").blood).toBe(6);
    pick(engine, `${LOOK}done`);
    // Nothing moved, and nothing was shuffled.
    expect(seat(state, "Bob").library.map((c) => c.name)).toEqual([...TOP, EIGHTH]);
    expect(events(state, "LibraryShuffled")).toEqual([]);
    expect(seat(state, "Bob").ashHeap ?? []).toEqual([]);
  });

  it("shows 3 from a library of 3", () => {
    const { state, engine } = scry("basic", (s) => void (seat(s, "Bob").library.length = 3));
    expect(engine.decision()!.options[0]!.label).toContain(TOP.slice(0, 3).join(", "));
    expect(state.knowledge?.["Alice"]).toHaveLength(3);
  });

  it("names none of the cards to the prey, the third seat, or a spectator", () => {
    const { state, engine, book } = scry("superior");
    // The frame everybody can see holds the pile and the count.
    const frame = state.frames.at(-1)!;
    expect(frame.kind === "choice" && frame.params).toEqual({ pile: "Bob", count: "7", discard: "1" });
    for (const viewer of WATCHERS) {
      const seen = redactFor(state, viewer);
      expect(seen.seats.find((s) => s.id === "Bob")!.library.every((c) => c.name === "")).toBe(true);
      for (const text of [JSON.stringify(seen.frames), JSON.stringify(viewFor(state, viewer).seats.map((s) => s.hand))]) {
        for (const name of TOP) expect(text).not.toContain(name);
      }
      // Bob is sent his own library's composition, sorted. Its order, and
      // which 7 were seen, he isn't.
      const sent = wired(book, state, viewer);
      if (viewer !== "Bob") for (const name of TOP) expect(sent).not.toContain(name);
      expect(sent).not.toMatch(/Bob-l\d/);
    }
    pick(engine, `${LOOK}Bob-l4`);
    // The discard is public, and only the discard.
    const after = wired(book, state, "Carol");
    expect(after).toContain("Computer Hacking");
    for (const name of TOP.filter((n) => n !== "Computer Hacking")) expect(after).not.toContain(name);
  });

  it("the actor still knows a card they saw once it's drawn; nobody else does", () => {
    const { state, engine } = scry("basic");
    pick(engine, `${LOOK}done`);
    engine.drawCards("Bob", 1);
    expect(handOf(state, "Alice", "Bob")).toEqual([TOP[0]]);
    expect(handOf(state, "Carol", "Bob")).toEqual([""]);
  });
});

describe("Scrying of Secrets: the discard", () => {
  it("offers each action card that can be used to bleed, and must take one", () => {
    const { state, engine } = scry("superior");
    // Not the rush, not Conditioning (a modifier), and not the eighth card.
    expect(ids(engine)).toEqual([`${LOOK}Bob-l0`, `${LOOK}Bob-l4`]);
    pick(engine, `${LOOK}Bob-l4`);
    expect(seat(state, "Bob").ashHeap!.map((c) => c.name)).toEqual(["Computer Hacking"]);
    // Not replaced, and the others keep their order.
    expect(seat(state, "Bob").hand).toEqual([]);
    expect(seat(state, "Bob").library.map((c) => c.name)).toEqual(
      [...TOP, EIGHTH].filter((n) => n !== "Computer Hacking"),
    );
    // One card, not one after another.
    expect(offered(engine, LOOK)).toBe(false);
  });

  it("with no such card among the 7, is a look only", () => {
    const { state, engine } = scry("superior", (s) => {
      seat(s, "Bob").library = ["Bum's Rush", "Conditioning", "Pulse of the Canaille", "Dodge", "Blur", "Majesty", "Dodge", EIGHTH]
        .map((name, i) => ({ id: `Bob-l${i}`, name }));
    });
    expect(ids(engine)).toEqual([`${LOOK}done`]);
    pick(engine, `${LOOK}done`);
    expect(seat(state, "Bob").library).toHaveLength(8);
  });
});

describe("Scrying of Secrets: when it's offered", () => {
  /** Finish the action, and say whether it was ever offered. */
  function ever(g: { state: GameState; engine: VtesEngine }, prefer: string[] = []): boolean {
    let seen = false;
    drive(g.engine, () => {
      seen ||= offered(g.engine, SCRY);
      return at(g.engine, "Alice", "turn.minion")();
    }, prefer);
    return seen;
  }

  it("after a successful bleed (the control)", () => {
    expect(ever(bled("superior"))).toBe(true);
  });
  it("not after a blocked bleed", () => {
    expect(ever(bled("superior"), ["block:M"])).toBe(false);
  });
  it("not after a bleed for 0", () => {
    const g = bled("superior", (s) => void (must(s, "V1").bleedAmount = 0));
    expect(ever(g)).toBe(false);
    expect(seat(g.state, "Bob").pool).toBe(10);
  });
  it("not after another vampire's bleed", () => {
    const g = bled("superior", (s) => {
      s.seats[0]!.minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2" });
      must(s, "V1").disciplines = {};
    });
    expect(ever(g)).toBe(false);
    expect(seat(g.state, "Bob").pool).toBe(9);
  });
  it("not with an empty library", () => {
    expect(ever(bled("superior", (s) => void (seat(s, "Bob").library = [])))).toBe(false);
  });
});

describe("action cards that can be used to bleed", () => {
  it("every built action card whose text bleeds says so, and nothing else does", () => {
    const wrong: string[] = [];
    let bleeders = 0;
    const cards = (catalog as unknown as { cards: Array<{ name: string; kind: string; types: string[]; text: string }> }).cards;
    for (const c of cards) {
      const h = c.kind === "crypt" ? undefined : testRegistry[c.name];
      if (!h) continue;
      const prints = c.types.includes("Action") && /Ⓓ Bleed\b/.test(c.text);
      if (prints) bleeders++;
      if (prints !== (h.canBleed === true)) wrong.push(c.name);
    }
    expect(wrong).toEqual([]);
    expect(bleeders).toBeGreaterThan(20);
  });
});
