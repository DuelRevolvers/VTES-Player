/**
 * Hand size while a card isn't replaced yet (docs/held-hand-size-design.md).
 *
 * Page 7: "cards that are replaced later reduce your hand size for the
 * duration of the effect." Page 50, for Mirror Walk: "if you had a hand size
 * of 7 before playing the card, you now have a hand size of 6 until your
 * discard phase."
 *
 * In every fixture Alice's prey is Bob, and Bob's is Carol. Library card ids
 * are `<seat>-l0` (the top) on.
 */

import { describe, expect, it } from "vitest";
import type { GameState, PlayedBy, TurnFrame } from "../../src/engine/index.ts";
import type { VtesEngine } from "../../src/engine/index.ts";
import { handSizeOf, heldReplacements } from "../../src/engine/index.ts";
import {
  asVampire, at, attach, board, can, combat, drive, events, give, ids, intoCombat, must, offered,
  pick, seat, stock, strikeTime,
} from "../cards/block-combat.ts";

const VLAD = "Count Vladimir Rustovitch (G4)";
const FILLER = "Conditioning";
const fill = (s: GameState, who: string, n: number): void =>
  give(s, who, ...Array<string>(n).fill(FILLER));
const cards = (state: GameState, who: string): string[] => seat(state, who).hand.map((c) => c.id);
const count = (state: GameState, who: string): number => seat(state, who).hand.length;
const drawn = (state: GameState): string[] => events(state, "CardDrawn").map((e) => e.cardId);
const discarding = (engine: VtesEngine): boolean =>
  ids(engine).length > 0 && ids(engine).every((o) => o.includes(":handSizeDown:"));
const playing = (state: GameState): boolean => state.frames.some((f) => f.kind === "cardPlay");
const turnOf = (state: GameState): TurnFrame => {
  const f = state.frames[0]!;
  if (f.kind !== "turn") throw new Error("fixture: no turn frame");
  return f;
};
const grant = (seatId: string, amount: number, scope: "turn" | "combat") => ({
  seat: seatId, amount, scope, cardName: "Test grant", cardId: "grant",
});

/** Discard down until nobody is asked, and say how many cards went. */
function shed(engine: VtesEngine): number {
  let n = 0;
  for (; discarding(engine); n++) pick(engine, ids(engine)[0]!);
  return n;
}

describe("every held replacement lowers the hand size by one", () => {
  const kinds: Record<string, (s: GameState) => void> = {
    "your unlock phase": (s) => { seat(s, "Alice").delayedDraws = 1; },
    "your discard phase": (s) => { seat(s, "Alice").delayedDrawsDiscard = 1; },
    "your influence phase": (s) => { seat(s, "Alice").delayedDrawsInfluence = 1; },
    "a condition": (s) => { s.drawWhenCondition = [{ seat: "Alice", until: "diablerie" }]; },
    "the card to leave play": (s) => { s.drawWhenLeavesPlay = [{ seat: "Alice", cardId: "x" }]; },
    "the end of the turn": (s) => { turnOf(s).drawAfterTurn = ["Alice"]; },
    "a discard that comes first": (s) => { s.drawsDue = [{ seat: "Alice" }]; },
  };
  for (const [name, hold] of Object.entries(kinds)) {
    it(`waiting for ${name}`, () => {
      const { state } = board(hold);
      expect(heldReplacements(state, "Alice")).toBe(1);
      expect(handSizeOf(state, "Alice")).toBe(6);
      // Nobody else's hand is smaller for it.
      expect(handSizeOf(state, "Bob")).toBe(7);
    });
  }

  it("waiting for the end of the combat, or for an earlier replacement in it", () => {
    const { state } = intoCombat();
    const cf = combat(state)!;
    cf.drawAfterCombat = ["Alice", "Bob"];
    expect([handSizeOf(state, "Alice"), handSizeOf(state, "Bob")]).toEqual([6, 6]);
    cf.replaceExtraOwed = [
      { seat: "Alice", waiting: true, left: 0, drawn: 0 },
      // Already drawn, so not owed.
      { seat: "Bob", waiting: false, left: 1, drawn: 0 },
    ];
    expect([handSizeOf(state, "Alice"), handSizeOf(state, "Bob")]).toEqual([5, 6]);
  });

  it("adds up, and stops at 0", () => {
    const { state, engine } = board((s) => {
      seat(s, "Alice").delayedDraws = 2;
      seat(s, "Alice").delayedDrawsDiscard = 1;
    });
    expect(handSizeOf(state, "Alice")).toBe(4);
    seat(state, "Alice").delayedDraws = 20;
    expect(handSizeOf(state, "Alice")).toBe(0);
    // An empty hand has nothing to discard.
    engine.discardDownToHandSize("Alice", "Test", "test");
    expect(discarding(engine)).toBe(false);
  });
});

describe("Mirror Walk (p. 50)", () => {
  /** V1 bleeds, M tries to block, and Alice plays Mirror Walk. */
  function walked() {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { tha: "basic" };
      give(s, "Alice", "Mirror Walk");
      fill(s, "Alice", 6);
      stock(s, "Alice", 6);
    });
    expect(handSizeOf(state, "Alice")).toBe(7);
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Mirror Walk"), ["block:M"]);
    pick(engine, "play:Mirror Walk");
    drive(engine, () => !playing(state));
    return { state, engine };
  }
  const toDiscardPhase = (state: GameState, engine: VtesEngine): void =>
    drive(engine, at(engine, "Alice", "turn.discard"), ["pass", "end"]);

  it("is a hand size of 6 until the discard phase, and then 7", () => {
    const { state, engine } = walked();
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([6, 6]);
    expect(drawn(state)).toEqual([]);
    toDiscardPhase(state, engine);
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
    expect(drawn(state)).toEqual(["Alice-l0"]);
  });

  it("isn't drawn early when the hand size grows", () => {
    const { state, engine } = walked();
    engine.addHandSizeBonus(grant("Alice", 2, "turn"));
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([8, 8]);
    toDiscardPhase(state, engine);
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([9, 9]);
  });
});

describe("drawing, and then discarding down", () => {
  it("counts the card that's still owed", () => {
    const { state, engine } = board((s) => {
      fill(s, "Alice", 6);
      stock(s, "Alice", 6);
      seat(s, "Alice").delayedDraws = 1;
    });
    engine.drawCards("Alice", 3);
    engine.discardDownToHandSize("Alice", "Test", "test");
    expect(shed(engine)).toBe(3);
    expect(count(state, "Alice")).toBe(6);
  });

  it("asks when a +1 hand size card leaves play", () => {
    for (const hold of [true, false]) {
      const { state, engine } = board((s) => {
        fill(s, "Alice", 7);
        seat(s, "Alice").permanents.push({
          card: { id: "el", name: "Elder Library" }, locked: false, usedThisPhase: false,
          statics: { handSize: 1 }, tags: ["location"],
        });
        if (hold) seat(s, "Alice").delayedDraws = 1;
      });
      engine.burnPermanent("el");
      expect(discarding(engine)).toBe(hold);
      expect(shed(engine)).toBe(hold ? 1 : 0);
      expect(count(state, "Alice")).toBe(handSizeOf(state, "Alice"));
    }
  });
});

/**
 * Regression, 0.14.25: two of Bob's replacements wait for one as-played
 * window. Vladimir's additional card came between them, when the hand still
 * looked short, so nothing was discarded and Bob kept 8 cards.
 */
describe("two replacements owed to one window", () => {
  it("discards for Vladimir's additional card before the second one is drawn", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", VLAD);
      must(s, "M").disciplines = { pro: "superior" };
      must(s, "W").locked = true;
      give(s, "Bob", "Rapid Change", "Forced Awakening");
      fill(s, "Bob", 5);
      stock(s, "Bob", 6);
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, "play:Rapid Change:superior");
    drive(engine, can(engine, "play:Forced Awakening"));
    pick(engine, "play:Forced Awakening");
    drive(engine, can(engine, `choice:${VLAD}:M:replaceBonus:draw`));
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([6, 6]);
    pick(engine, `choice:${VLAD}:M:replaceBonus:draw`);
    expect(count(state, "Bob")).toBe(7);
    expect(ids(engine).every((o) => o.includes(":replaceBonusDiscard:"))).toBe(true);
    pick(engine, `choice:${VLAD}:M:replaceBonusDiscard`);
    drive(engine, () => !playing(state));
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([7, 7]);
    expect(drawn(state)).toEqual(["Bob-l0", "Bob-l1", "Bob-l2"]);
  });
});

/** The owner's answer to question 1 (2026-12-24): the bonus lasts for "this
 *  combat", and the replacement comes "after combat". */
describe("a bonus and a hold that end together", () => {
  /** Alice plays Dodge with a +1 hand size this combat. */
  function dodged(tweak: (s: GameState) => void = () => {}) {
    const { state, engine } = intoCombat((s) => {
      give(s, "Alice", "Dodge");
      fill(s, "Alice", 6);
      stock(s, "Alice", 6);
      tweak(s);
    });
    engine.addHandSizeBonus(grant("Alice", 1, "combat"));
    expect(count(state, "Alice")).toBe(8);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Dodge");
    drive(engine, () => !playing(state));
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
    return { state, engine };
  }

  it("discards before the replacement is seen, as combat ends", () => {
    const { state, engine } = dodged();
    drive(engine, () => discarding(engine));
    expect(combat(state)).toBeUndefined();
    // Dodge's replacement isn't among the cards to choose from.
    expect(drawn(state)).toEqual(["Alice-l0"]);
    expect(ids(engine)).toHaveLength(7);
    expect(shed(engine)).toBe(1);
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
    expect(state.drawsDue).toBeUndefined();
  });

  it("does both before Psyche!'s new combat [LSJ 20001122]", () => {
    const { state, engine } = dodged();
    const first = combat(state)!;
    first.rematch = true;
    drive(engine, () => discarding(engine));
    // The new combat is there, and nobody has been asked anything in it.
    expect(combat(state)).not.toBe(first);
    expect(drawn(state)).toEqual(["Alice-l0"]);
    expect(shed(engine)).toBe(1);
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    expect(engine.decision()!.window.startsWith("combat.")).toBe(true);
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([7, 7]);
  });

  it("asks Learjet about Dodge before Psyche!'s new combat [PIB 20110718]", () => {
    const { state, engine } = intoCombat((s) => {
      attach(s, "V1", "lj", "Learjet");
      give(s, "Alice", "Dodge");
      fill(s, "Alice", 6);
      stock(s, "Alice", 6);
    });
    const first = combat(state)!;
    first.rematch = true;
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Dodge");
    drive(engine, () => combat(state) !== first);
    expect(combat(state)).toBeDefined();
    expect(offered(engine, "choice:Learjet:lj:replaceBonus")).toBe(true);
  });

  it("does both before the window that can keep a vampire out of torpor", () => {
    const { state, engine } = dodged((s) => give(s, "Carol", "Minor Boon"));
    must(state, "V1").torporPending = { other: null };
    drive(engine, () => combat(state) === undefined);
    expect(discarding(engine)).toBe(true);
    expect(engine.decision()!.seat).toBe("Alice");
    expect(drawn(state)).toEqual(["Alice-l0"]);
    expect(shed(engine)).toBe(1);
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    // And then the window opens.
    expect(state.frames.at(-1)!.kind).toBe("torpor");
    expect(offered(engine, "play:Minor Boon")).toBe(true);
  });

  it("only replaces Dodge when there's no bonus, and gives Raptor's card back", () => {
    const { state, engine } = intoCombat((s) => {
      attach(s, "M", "rap", "Raptor", { statics: { opposingHandSizePenalty: 1 } });
      give(s, "Alice", "Dodge");
      fill(s, "Alice", 5);
      stock(s, "Alice", 6);
    });
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([6, 6]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Dodge");
    drive(engine, () => !playing(state));
    expect([count(state, "Alice"), handSizeOf(state, "Alice")]).toEqual([5, 5]);
    drive(engine, () => combat(state) === undefined);
    expect(discarding(engine)).toBe(false);
    expect(drawn(state)[0]).toBe("Alice-l0");
    expect(handSizeOf(state, "Alice")).toBe(7);
  });

  /** Alice's turn ends. Bob is owed a card "after the current turn" (Sonar). */
  function turnEnding(tweak: (s: GameState) => void = () => {}) {
    const { state, engine } = board((s) => {
      turnOf(s).drawAfterTurn = ["Bob"];
      fill(s, "Bob", 6);
      stock(s, "Bob", 6);
      tweak(s);
    });
    return { state, engine };
  }

  it("discards before Sonar is replaced, as the turn ends", () => {
    const { state, engine } = turnEnding();
    engine.addHandSizeBonus(grant("Bob", 2, "turn"));
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([8, 8]);
    const before = drawn(state).length;
    drive(engine, () => discarding(engine), ["end"]);
    expect(engine.decision()!.seat).toBe("Bob");
    expect(drawn(state)).toHaveLength(before);
    expect(shed(engine)).toBe(2);
    expect(drawn(state)).toHaveLength(before + 1);
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([7, 7]);
  });

  it("burns Visit from the Capuchin's counter instead of drawing for Sonar (p. 52)", () => {
    const { state, engine } = turnEnding((s) => {
      seat(s, "Bob").permanents.push({
        card: { id: "cap", name: "Visit from the Capuchin" }, locked: false, usedThisPhase: false,
        statics: { handSizePerCounter: true }, tags: [], counters: 3,
        counterSink: { instead: "replacement", burnWhenEmpty: true },
      });
      fill(s, "Bob", 3);
    });
    const capuchin = () => seat(state, "Bob").permanents.find((p) => p.card.id === "cap")!;
    // 7, and 3 counters, less the card that's owed.
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([9, 9]);
    expect(capuchin().counters).toBe(3);
    drive(engine, () => turnOf(state).seat === "Bob", ["end"]);
    expect(capuchin().counters).toBe(2);
    expect(drawn(state).filter((c) => c.startsWith("Bob"))).toEqual([]);
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([9, 9]);
  });

  it("releases two holds one at a time", () => {
    const by: PlayedBy = { minion: "M", types: ["reaction"], requires: [] };
    const { state, engine } = turnEnding((s) => {
      seat(s, "Bob").hand.pop();
      seat(s, "Bob").delayedDraws = 1;
      turnOf(s).drawAfterTurnBy = [{ seat: "Bob", by }];
    });
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([5, 5]);
    drive(engine, () => turnOf(state).seat === "Bob", ["end"]);
    // Sonar's as Alice's turn ends, and the other as Bob's unlock phase opens.
    expect(drawn(state).filter((c) => c.startsWith("Bob"))).toEqual(["Bob-l0", "Bob-l1"]);
    expect([count(state, "Bob"), handSizeOf(state, "Bob")]).toEqual([7, 7]);
    expect(heldReplacements(state, "Bob")).toBe(0);
  });
});

/** The question used to replace the new turn's frame, and the old turn stayed
 *  on the stack for the rest of the game. */
it("keeps the discard that a vampire going home at the end of the turn asks for", () => {
  for (const held of [true, false]) {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Carmelita Neillson (G7)");
      must(s, "V1").controlRevertsTo = "Bob";
      if (held) s.drawWhenCondition = [{ seat: "Alice", until: "diablerie" }];
      fill(s, "Alice", held ? 7 : 8);
      fill(s, "Bob", 7);
      for (const who of ["Alice", "Bob", "Carol"]) stock(s, who, 9);
    });
    expect(count(state, "Alice")).toBe(handSizeOf(state, "Alice"));
    drive(engine, () => discarding(engine), ["end"]);
    expect(engine.decision()!.seat).toBe("Alice");
    expect(turnOf(state).seat).toBe("Bob");
    expect(shed(engine)).toBe(1);
    expect(count(state, "Alice")).toBe(handSizeOf(state, "Alice"));
    expect(state.frames.filter((f) => f.kind === "turn")).toHaveLength(1);
  }
});

/** The owner's answer to question 2 (2026-12-24). */
describe("withdrawing (p. 38)", () => {
  /** Bob's unlock phase, with an empty library and a card owed to him. */
  function unlocking(n: number) {
    const { state, engine } = board((s) => {
      fill(s, "Bob", n);
      s.drawWhenCondition = [{ seat: "Bob", until: "diablerie" }];
    });
    let seen = false;
    drive(engine, () => {
      seen ||= engine.decision()?.seat === "Bob" && offered(engine, "withdraw");
      return turnOf(state).seat === "Bob" && turnOf(state).phase !== "unlock";
    }, ["end"]);
    return seen;
  }

  it("isn't offered to a hand that's short only by a held card", () => {
    expect(unlocking(6)).toBe(false);
  });

  it("is offered to a hand that's shorter than that", () => {
    expect(unlocking(5)).toBe(true);
  });
});

it("keeps the cards that nobody owes", () => {
  const { state } = board((s) => fill(s, "Alice", 7));
  expect(cards(state, "Alice")).toHaveLength(handSizeOf(state, "Alice"));
  expect(heldReplacements(state, "Alice")).toBe(0);
});
