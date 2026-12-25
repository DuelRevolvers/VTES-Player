/**
 * When a played card is replaced (docs/replacement-timing-design.md).
 *
 * Page 7: cancels and wakes "are the only effects allowed during the 'as
 * played' time period of another card. Even drawing to replace cards, comes
 * after this time period." So: play the card, close the as-played window,
 * draw the replacement, and then apply the effect or the cancel.
 *
 * In every fixture Alice's prey is Bob, and Bob's is Carol. Library card ids
 * are `<seat>-l0` (the top) on.
 */

import { describe, expect, it } from "vitest";
import type { GameEvent, GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, at, attach, board, can, drive, events, give, ids, must, offered, pick, seat, stock,
} from "../cards/block-combat.ts";

const IRA = "Ira Rivers (G3)";

const hand = (state: GameState, who: string): string[] => seat(state, who).hand.map((c) => c.id);
const library = (state: GameState, who: string): string[] =>
  seat(state, who).library.map((c) => c.id);
const drawn = (state: GameState): string[] => events(state, "CardDrawn").map((e) => e.cardId);

/** Is the as-played window of `card` still open? */
const open = (state: GameState, card: string): boolean =>
  state.frames.some((f) => f.kind === "cardPlay" && f.card.id === card);

/** Where the first event that matches sits in the log. Fails if none does. */
function indexOf(state: GameState, matches: (e: GameEvent) => boolean): number {
  const i = state.eventLog.findIndex(matches);
  expect(i).toBeGreaterThanOrEqual(0);
  return i;
}
const drawAt = (state: GameState, card: string): number =>
  indexOf(state, (e) => e.type === "CardDrawn" && e.cardId === card);
const resolvedAt = (state: GameState, card: string): number =>
  indexOf(state, (e) => e.type === "CardResolved" && e.cardId === card);
const canceledAt = (state: GameState, card: string): number =>
  indexOf(state, (e) => e.type === "CardCanceled" && e.cardId === card);

/** Pass until `card` is off the stack, or a question is put above it.
 *  Returns everything offered to anybody on the way. */
function closeWindow(engine: VtesEngine, state: GameState, card: string): string[] {
  const seen: string[] = [];
  drive(engine, () => {
    if (!open(state, card) || state.frames.at(-1)?.kind === "choice") return true;
    seen.push(...ids(engine));
    return false;
  });
  return seen;
}

/** Alice's master phase. */
function masterPhase(s: GameState): void {
  const turn = s.frames[0]!;
  if (turn.kind !== "turn") throw new Error("fixture: no turn frame");
  turn.phase = "master";
  turn.masterActionsLeft = 1;
}

/** Alice's V1 bleeds, and Alice holds Conditioning. */
function conditioning(tweak: (s: GameState) => void = () => {}) {
  const { state, engine } = board((s) => {
    must(s, "V1").disciplines = { dom: "basic" };
    give(s, "Alice", "Conditioning");
    stock(s, "Alice", 3);
    tweak(s);
  });
  pick(engine, "bleed:V1");
  drive(engine, can(engine, "play:Conditioning"));
  return { state, engine };
}

describe("the replacement waits for the as-played window", () => {
  it("leaves the hand one short while it's open, and draws before the effect", () => {
    const { state, engine } = conditioning();
    pick(engine, "play:Conditioning");
    expect(open(state, "Alice-h0")).toBe(true);
    expect(engine.decision()!.window).toBe("card.asPlayed");
    expect(hand(state, "Alice")).toEqual([]);
    expect(library(state, "Alice")).toEqual(["Alice-l0", "Alice-l1", "Alice-l2"]);
    expect(drawn(state)).toEqual([]);
    closeWindow(engine, state, "Alice-h0");
    expect(hand(state, "Alice")).toEqual(["Alice-l0"]);
    expect(drawn(state)).toEqual(["Alice-l0"]);
    expect(drawAt(state, "Alice-l0")).toBeLessThan(resolvedAt(state, "Alice-h0"));
  });

  it("draws nothing from an empty library, and the card still resolves", () => {
    const { state, engine } = board((s) => {
      masterPhase(s);
      give(s, "Alice", "Misdirection");
    });
    pick(engine, "play:Misdirection:-:M");
    expect(open(state, "Alice-h0")).toBe(true);
    closeWindow(engine, state, "Alice-h0");
    expect(drawn(state)).toEqual([]);
    expect(hand(state, "Alice")).toEqual([]);
    expect(must(state, "M").locked).toBe(true);
    resolvedAt(state, "Alice-h0");
  });
});

/**
 * Sudden Reversal is out-of-turn, so nobody can play it on their own turn
 * (p. 9). Bob's reaction on Alice's turn, canceled by Carol, is the case
 * where the player of the canceled card could legally answer.
 */
describe("the replacement can't answer a cancel of the card that draws it", () => {
  const SR = "play:Sudden Reversal";

  /** Bob's W plays Deflection, and Carol holds Direct Intervention. */
  function deflected(tweak: (s: GameState) => void) {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = {};
      give(s, "Bob", "Deflection");
      give(s, "Carol", "Direct Intervention");
      tweak(s);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Deflection"));
    pick(engine, "play:Deflection");
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    return { state, engine };
  }

  it("is offered from a card already in hand", () => {
    const { engine } = deflected((s) => give(s, "Bob", "Sudden Reversal"));
    drive(engine, () => engine.decision()!.seat === "Bob");
    expect(offered(engine, SR)).toBe(true);
  });

  it("isn't offered from the top of the library, and is drawn afterward", () => {
    const { state, engine } = deflected((s) => stock(s, "Bob", 1, "Sudden Reversal"));
    const askedInWindow: string[] = [];
    drive(engine, () => {
      if (!open(state, "Bob-h0")) return true;
      const dp = engine.decision()!;
      if (dp.seat === "Bob") {
        askedInWindow.push(dp.window);
        expect(offered(engine, SR)).toBe(false);
        expect(library(state, "Bob")).toEqual(["Bob-l0"]);
      }
      return false;
    });
    expect(askedInWindow).toContain("card.asPlayed");
    canceledAt(state, "Bob-h0");
    expect(hand(state, "Bob")).toEqual(["Bob-l0"]);
  });
});

describe("a canceled card is replaced exactly once", () => {
  /** Alice's V1 bleeds and plays `card`; Carol cancels it. */
  function canceled(card: string) {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { dom: "basic", obf: "basic" };
      give(s, "Alice", card);
      give(s, "Carol", "Direct Intervention");
      stock(s, "Alice", 3);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, `play:${card}`));
    pick(engine, `play:${card}`);
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    expect(drawn(state)).toEqual([]);
    closeWindow(engine, state, "Alice-h0");
    canceledAt(state, "Alice-h0");
    return { state, engine };
  }

  /** Play on until Alice's next minion phase, past every delayed draw. */
  function nextTurn(engine: VtesEngine, state: GameState): void {
    drive(
      engine,
      () => {
        const turn = state.frames[0]!;
        return (
          turn.kind === "turn" &&
          turn.turnNumber > 1 &&
          turn.seat === "Alice" &&
          turn.phase === "minion"
        );
      },
      ["end"],
    );
  }

  it.each(["Conditioning", "Old Friends"])(
    "%s (Old Friends prints 'do not replace until')",
    (card) => {
      const { state, engine } = canceled(card);
      expect(hand(state, "Alice")).toEqual(["Alice-l0"]);
      nextTurn(engine, state);
      expect(events(state, "CardDrawn").filter((e) => e.seat === "Alice")).toHaveLength(1);
    },
  );
});

describe("cards played inside another card's window", () => {
  /**
   * Bob's W plays Deflection, Carol cancels it with Direct Intervention, and
   * Bob cancels that with Sudden Reversal. So the order of play is Bob,
   * Carol, Bob.
   */
  function nested() {
    const { state, engine } = board((s) => {
      give(s, "Bob", "Deflection", "Sudden Reversal");
      give(s, "Carol", "Direct Intervention");
      stock(s, "Bob", 3);
      stock(s, "Carol", 3);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Deflection"));
    pick(engine, "play:Deflection");
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    drive(engine, can(engine, "play:Sudden Reversal"));
    pick(engine, "play:Sudden Reversal");
    // Nobody draws while the outer window is open.
    drive(engine, () => {
      if (!open(state, "Bob-h0")) return true;
      expect(drawn(state)).toEqual([]);
      return false;
    });
    return { state, engine };
  }

  it("are replaced after the outer window closes, one seat's in the order played", () => {
    const { state } = nested();
    canceledAt(state, "Carol-h0");
    expect(hand(state, "Bob")).toEqual(["Bob-l0", "Bob-l1"]);
    expect(hand(state, "Carol")).toEqual(["Carol-l0"]);
    expect(drawn(state)).toHaveLength(3);
    expect(drawAt(state, "Bob-l1")).toBeLessThan(resolvedAt(state, "Bob-h0"));
  });

  it("are drawn in the order played across seats (design §3)", () => {
    const { state } = nested();
    expect(drawn(state)).toEqual(["Bob-l0", "Carol-l0", "Bob-l1"]);
  });

  it("holds a wake's replacement until the outer window closes (p. 44)", () => {
    const { state, engine } = conditioning((s) => {
      must(s, "M").locked = true;
      give(s, "Bob", "On the Qui Vive");
      stock(s, "Bob", 3);
    });
    pick(engine, "play:Conditioning");
    drive(engine, can(engine, "play:On the Qui Vive"));
    expect(open(state, "Alice-h0")).toBe(true);
    pick(engine, "play:On the Qui Vive");
    let wokeInWindow = false;
    drive(engine, () => {
      if (!open(state, "Alice-h0")) return true;
      wokeInWindow ||= state.eventLog.some((e) => e.type === "MinionWoke");
      expect(drawn(state)).toEqual([]);
      return false;
    });
    expect(wokeInWindow).toBe(true);
    expect(drawn(state)).toEqual(["Alice-l0", "Bob-l0"]);
  });
});

describe("a wake outside any as-played window", () => {
  it("is replaced before the next decision its player gets (On the Qui Vive)", () => {
    const { state, engine } = board((s) => {
      must(s, "M").locked = true;
      give(s, "Bob", "On the Qui Vive");
      stock(s, "Bob", 3);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:On the Qui Vive"));
    expect(state.frames.some((f) => f.kind === "cardPlay")).toBe(false);
    pick(engine, "play:On the Qui Vive");
    expect(open(state, "Bob-h0")).toBe(true);
    expect(hand(state, "Bob")).toEqual([]);
    drive(engine, () => !open(state, "Bob-h0") && engine.decision()!.seat === "Bob");
    expect(hand(state, "Bob")).toEqual(["Bob-l0"]);
  });
});

describe("Visit from the Capuchin (p. 52)", () => {
  it("replaces itself first and then draws 4, keeping its 4 counters", () => {
    const { state, engine } = board((s) => {
      masterPhase(s);
      give(s, "Alice", "Visit from the Capuchin", ...Array<string>(6).fill("Conditioning"));
      stock(s, "Alice", 8);
    });
    pick(engine, "play:Visit from the Capuchin");
    expect(open(state, "Alice-h0")).toBe(true);
    expect(hand(state, "Alice")).toHaveLength(6);
    expect(library(state, "Alice")).toHaveLength(8);
    closeWindow(engine, state, "Alice-h0");
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1", "Alice-l2", "Alice-l3", "Alice-l4"]);
    const entered = indexOf(state, (e) => e.type === "PermanentEnteredPlay");
    expect(drawAt(state, "Alice-l0")).toBeLessThan(entered);
    expect(drawAt(state, "Alice-l1")).toBeGreaterThan(entered);
    expect(hand(state, "Alice")).toHaveLength(11);
    const capuchin = seat(state, "Alice").permanents.find((p) => p.card.id === "Alice-h0");
    expect(capuchin?.counters).toBe(4);
  });
});

describe("a question the replacement raises is answered before the card's effect", () => {
  it("Black Market Cache", () => {
    const DRAW = "choice:Black Market Cache:bmc:drawFrom:";
    const { state, engine } = board((s) => {
      masterPhase(s);
      const cache: PermanentInPlay = {
        card: { id: "bmc", name: "Black Market Cache" },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["Black Market Cache", "location"],
        stored: [{ id: "s1", name: ".44 Magnum" }],
        storedFaceUp: true,
      };
      seat(s, "Alice").permanents.push(cache);
      give(s, "Alice", "Misdirection");
      stock(s, "Alice", 3);
    });
    pick(engine, "play:Misdirection:-:M");
    const inWindow = closeWindow(engine, state, "Alice-h0");
    expect(inWindow.length).toBeGreaterThan(0);
    expect(inWindow.some((o) => o.startsWith(DRAW))).toBe(false);
    expect(offered(engine, DRAW)).toBe(true);
    expect(must(state, "M").locked).toBe(false);
    expect(events(state, "CardResolved")).toEqual([]);
    pick(engine, `${DRAW}library`);
    expect(hand(state, "Alice")).toEqual(["Alice-l0"]);
    expect(must(state, "M").locked).toBe(true);
    expect(drawAt(state, "Alice-l0")).toBeLessThan(resolvedAt(state, "Alice-h0"));
  });

  it("Learjet", () => {
    const BONUS = "choice:Learjet:lj:replaceBonus:draw";
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { dem: "basic" };
      attach(s, "V1", "lj", "Learjet", { tags: ["vehicle", "Learjet"] });
      give(s, "Alice", "Kindred Spirits");
      stock(s, "Alice", 3);
    });
    const play = ids(engine).find((o) => o.startsWith("play:Kindred Spirits:") && o.includes(":Bob"));
    expect(play).toBeDefined();
    pick(engine, play!);
    expect(drawn(state)).toEqual([]);
    const inWindow = closeWindow(engine, state, "Alice-h0");
    expect(inWindow.length).toBeGreaterThan(0);
    expect(inWindow.some((o) => o.startsWith("choice:Learjet:"))).toBe(false);
    expect(offered(engine, BONUS)).toBe(true);
    expect(hand(state, "Alice")).toEqual(["Alice-l0"]);
    expect(open(state, "Alice-h0")).toBe(true);
    expect(events(state, "CardResolved")).toEqual([]);
    pick(engine, BONUS);
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    drive(engine, () => !open(state, "Alice-h0"));
    expect(drawAt(state, "Alice-l1")).toBeLessThan(resolvedAt(state, "Alice-h0"));
  });
});

describe("Ira Rivers", () => {
  const DRAW = `choice:${IRA}:M:replaceBonus:draw`;

  /** Bob's M is Ira, who reacts to Alice's bleed with Enhanced Senses. */
  function reacted(tweak: (s: GameState) => void = () => {}) {
    const { state, engine } = board((s) => {
      asVampire(s, "M", IRA);
      must(s, "M").disciplines = { aus: "basic" };
      // Stealth, so that the intercept is needed (p. 26).
      attach(s, "V1", "lent", "Double Deuce", { statics: { stealth: 1 } });
      give(s, "Bob", "Enhanced Senses");
      stock(s, "Bob", 3);
      tweak(s);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Enhanced Senses:basic"), ["block:M"]);
    pick(engine, "play:Enhanced Senses:basic");
    expect(open(state, "Bob-h0")).toBe(true);
    expect(offered(engine, DRAW)).toBe(false);
    expect(drawn(state)).toEqual([]);
    return { state, engine };
  }

  it("is asked after the window closes and after the replacement", () => {
    const { state, engine } = reacted();
    closeWindow(engine, state, "Bob-h0");
    expect(offered(engine, DRAW)).toBe(true);
    expect(hand(state, "Bob")).toEqual(["Bob-l0"]);
    expect(events(state, "CardResolved")).toEqual([]);
    pick(engine, DRAW);
    expect(hand(state, "Bob")).toEqual(["Bob-l0", "Bob-l1"]);
  });

  it("is asked when the card is canceled too", () => {
    const { state, engine } = reacted((s) => give(s, "Carol", "Direct Intervention"));
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    closeWindow(engine, state, "Bob-h0");
    expect(offered(engine, DRAW)).toBe(true);
    expect(hand(state, "Bob")).toEqual(["Bob-l0"]);
    pick(engine, DRAW);
    expect(hand(state, "Bob")).toEqual(["Bob-l0", "Bob-l1"]);
    drive(engine, () => !open(state, "Bob-h0"));
    canceledAt(state, "Bob-h0");
  });
});

describe("hand size while a draw is owed", () => {
  it("doesn't draw the owed card twice", () => {
    const { state, engine } = conditioning((s) =>
      give(s, "Alice", ...Array<string>(6).fill("Deflection")),
    );
    pick(engine, "play:Conditioning");
    expect(open(state, "Alice-h0")).toBe(true);
    expect(hand(state, "Alice")).toHaveLength(6);
    // No card can raise a hand size inside this window, so the grant is made
    // through the engine directly.
    engine.addHandSizeBonus({
      seat: "Alice",
      amount: 1,
      scope: "turn",
      cardName: "Test grant",
      cardId: "grant",
    });
    expect(drawn(state)).toEqual(["Alice-l0"]);
    closeWindow(engine, state, "Alice-h0");
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    expect(hand(state, "Alice")).toHaveLength(8);
    expect(library(state, "Alice")).toEqual(["Alice-l2"]);
  });
});
