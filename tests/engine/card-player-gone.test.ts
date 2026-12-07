/**
 * OWNER RULING (December 7, 2026; docs/hand-play-design.md §9.5, answer 8):
 * ANY card whose playing minion has left play before the card resolves
 * FAILS. No effect takes place, and a cost already paid stays paid. Built
 * and hand cards alike, in one place (`cardPlayerGone`, beside the actions'
 * `actorGone` it widens).
 *
 * Each kind is played, and its minion is burned while the card is still in
 * its as-played window (p. 7), through the engine's own burn. Then the card
 * must fail; and, as the negative space, the same play with the minion left
 * in play resolves.
 */

import { describe, expect, it } from "vitest";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "./fixtures.ts";

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

/** Pass, strike by hand, end the press, or close a hand window, until `until`. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer =
      ["pass", "strike:hand", "press:end", "end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id ??
      dp.options.find((o) => o.kind === "castVote" || o.id.startsWith("vote:"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** Walk on until the game is past the card: it resolved, failed or was
 *  cancelled. */
function settleCard(engine: VtesEngine, state: GameState, cardId: string): void {
  walk(engine, () =>
    state.eventLog.some(
      (e) => (e.type === "CardResolved" || e.type === "CardFailed" || e.type === "CardCanceled") && e.cardId === cardId,
    ),
  );
}

/** Plays `optionId` (whose prefix is enough), and, with `burn`, burns that
 *  minion while the card is still being played. */
function playAndMaybeBurn(engine: VtesEngine, seat: string, prefix: string, burn: string | null): void {
  const dp = walk(engine, (d) => d.seat === seat && d.options.some((o) => o.id.startsWith(prefix)));
  engine.choose(dp.options.find((o) => o.id.startsWith(prefix))!.id);
  expect(engine.state.frames.at(-1)?.kind, "the card is in its as-played window").toBe("cardPlay");
  if (burn) engine.burnMinion(burn);
}

const failed = (state: GameState, cardId: string): boolean =>
  state.eventLog.some((e) => e.type === "CardFailed" && e.cardId === cardId);
const resolved = (state: GameState, cardId: string): boolean =>
  state.eventLog.some((e) => e.type === "CardResolved" && e.cardId === cardId);
const inAshHeap = (state: GameState, seat: number, cardId: string): boolean =>
  state.seats[seat]!.ashHeap?.some((c) => c.id === cardId) ?? false;

/** Both halves of every case: burned, the card fails and is filed as
 *  played; left in play, it resolves. */
function bothWays(run: (burn: boolean) => { state: GameState; cardId: string; seat: number }): void {
  const gone = run(true);
  expect(failed(gone.state, gone.cardId), "fails").toBe(true);
  expect(resolved(gone.state, gone.cardId), "never resolves").toBe(false);
  expect(inAshHeap(gone.state, gone.seat, gone.cardId), "filed as played").toBe(true);
  const kept = run(false);
  expect(failed(kept.state, kept.cardId), "NEGATIVE: does not fail").toBe(false);
  expect(resolved(kept.state, kept.cardId), "NEGATIVE: resolves").toBe(true);
}

describe("built cards: a card whose minion left play fails (answer 8)", () => {
  it("an action modifier (Conditioning): no +2 bleed, and its blood stays paid", () => {
    let pool = 0;
    let paid = false;
    bothWays((burn) => {
      const state = threeSeatGame();
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:V1"]]);
      playAndMaybeBurn(engine, "Alice", "play:Conditioning:basic:V1:c1", burn ? "V1" : null);
      settleCard(engine, state, "c1");
      walk(engine, () => !state.frames.some((f) => f.kind === "action"));
      if (burn) {
        pool = state.seats[1]!.pool;
        paid = state.eventLog.some((e) => e.type === "BloodBurned" && e.minion === "V1" && e.amount === 1);
      } else {
        // NEGATIVE: the bleed went through at 1 + 2.
        expect(state.seats[1]!.pool).toBe(7);
      }
      return { state, cardId: "c1", seat: 0 };
    });
    // The actor is gone too, so the bleed fails (answer 1) and Bob burns nothing.
    expect(pool).toBe(10);
    expect(paid).toBe(true);
  });

  it("a reaction (Deflection): the bleed is not redirected", () => {
    bothWays((burn) => {
      const state = threeSeatGame();
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:V1"]]);
      playAndMaybeBurn(engine, "Bob", "play:Deflection:", burn ? "W" : null);
      settleCard(engine, state, "d1");
      const redirected = state.eventLog.some((e) => e.type === "TargetChanged");
      expect(redirected, burn ? "no redirect" : "NEGATIVE: redirected").toBe(!burn);
      return { state, cardId: "d1", seat: 1 };
    });
  });

  it("an action card (Govern the Unaligned): no action is announced", () => {
    bothWays((burn) => {
      const state = threeSeatGame();
      state.seats[0]!.hand = [{ id: "g1", name: "Govern the Unaligned" }];
      const engine = new VtesEngine(state, testRegistry);
      playAndMaybeBurn(engine, "Alice", "play:Govern the Unaligned:basic:V1:", burn ? "V1" : null);
      settleCard(engine, state, "g1");
      const announced = state.eventLog.some((e) => e.type === "ActionAnnounced");
      expect(announced, burn ? "no action" : "NEGATIVE: announced").toBe(!burn);
      // Its blood is paid on success (p. 27), so a failed action card paid none.
      return { state, cardId: "g1", seat: 0 };
    });
  });

  it("a political action card (Kine Resources Contested): no referendum", () => {
    bothWays((burn) => {
      const state = threeSeatGame();
      state.seats[0]!.hand = [{ id: "k1", name: "Kine Resources Contested" }];
      const engine = new VtesEngine(state, testRegistry);
      playAndMaybeBurn(engine, "Alice", "play:Kine Resources Contested:", burn ? "V1" : null);
      settleCard(engine, state, "k1");
      const announced = state.eventLog.some((e) => e.type === "ActionAnnounced");
      expect(announced, burn ? "no action" : "NEGATIVE: announced").toBe(!burn);
      return { state, cardId: "k1", seat: 0 };
    });
  });

  it("a combat card (Majesty): no combat-ends strike is chosen", () => {
    bothWays((burn) => {
      const state = threeSeatGame();
      state.seats[0]!.minions[0] = makeMinion("V1", "Alice", { disciplines: { pre: "basic" }, blood: 3 });
      state.seats[0]!.hand = [{ id: "j1", name: "Majesty" }];
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:V1"]]);
      walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
      engine.choose("block:W");
      playAndMaybeBurn(engine, "Alice", "play:Majesty:basic:V1:j1", burn ? "V1" : null);
      settleCard(engine, state, "j1");
      const chosen = state.eventLog.some((e) => e.type === "StrikeChosen" && e.minion === "V1");
      expect(chosen, burn ? "no strike" : "NEGATIVE: struck").toBe(!burn);
      // Majesty's blood was paid as it was played, and stays paid.
      expect(state.eventLog.some((e) => e.type === "BloodBurned" && e.minion === "V1")).toBe(true);
      return { state, cardId: "j1", seat: 0 };
    });
  });
});

// ---------------------------------------------------------------------------
// Hand cards (registryFor): the same one rule.
// ---------------------------------------------------------------------------

function def(name: string, types: string[], extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

function handGame(...defs: HandCardDef[]): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  return { state, engine: new VtesEngine(state, registryFor(state, testRegistry)) };
}

const windowOpened = (state: GameState, card: string): boolean =>
  state.frames.some((f) => f.kind === "choice" && f.cardName === card);

describe("hand cards: a card whose minion left play fails (answer 8)", () => {
  it("a hand action modifier opens no window", () => {
    bothWays((burn) => {
      const { state, engine } = handGame(def("Hand Gone Modifier", ["Action Modifier"]));
      state.seats[0]!.hand = [{ id: "h1", name: "Hand Gone Modifier" }];
      runTrace(engine, [["Alice", "bleed:V1"]]);
      playAndMaybeBurn(engine, "Alice", "play:Hand Gone Modifier:", burn ? "V1" : null);
      settleCard(engine, state, "h1");
      expect(windowOpened(state, "Hand Gone Modifier")).toBe(!burn);
      return { state, cardId: "h1", seat: 0 };
    });
  });

  it("a hand reaction opens no window", () => {
    bothWays((burn) => {
      const { state, engine } = handGame(def("Hand Gone Reaction", ["Reaction"]));
      state.seats[1]!.hand = [{ id: "r1", name: "Hand Gone Reaction" }];
      runTrace(engine, [["Alice", "bleed:V1"]]);
      playAndMaybeBurn(engine, "Bob", "play:Hand Gone Reaction:basic:W:", burn ? "W" : null);
      settleCard(engine, state, "r1");
      expect(windowOpened(state, "Hand Gone Reaction")).toBe(!burn);
      return { state, cardId: "r1", seat: 1 };
    });
  });

  it("a hand action card announces no action", () => {
    bothWays((burn) => {
      const { state, engine } = handGame(def("Hand Gone Action", ["Action"]));
      state.seats[0]!.hand = [{ id: "a1", name: "Hand Gone Action" }];
      playAndMaybeBurn(engine, "Alice", "play:Hand Gone Action:", burn ? "V1" : null);
      settleCard(engine, state, "a1");
      expect(state.eventLog.some((e) => e.type === "ActionAnnounced")).toBe(!burn);
      return { state, cardId: "a1", seat: 0 };
    });
  });

  it("a hand political action calls no referendum", () => {
    bothWays((burn) => {
      const { state, engine } = handGame(def("Hand Gone Politics", ["Political Action"]));
      state.seats[0]!.hand = [{ id: "p1", name: "Hand Gone Politics" }];
      playAndMaybeBurn(engine, "Alice", "play:Hand Gone Politics:", burn ? "V1" : null);
      settleCard(engine, state, "p1");
      expect(state.eventLog.some((e) => e.type === "ActionAnnounced")).toBe(!burn);
      return { state, cardId: "p1", seat: 0 };
    });
  });

  it("a hand combat card opens no window and chooses no strike", () => {
    bothWays((burn) => {
      const { state, engine } = handGame(
        def("Hand Gone Strike", ["Combat"], {
          modes: [{ level: "basic", disciplines: [], directed: false, bleed: false, combat: { window: "chooseStrike", strike: true } }],
        }),
      );
      state.seats[0]!.hand = [{ id: "s1", name: "Hand Gone Strike" }];
      runTrace(engine, [["Alice", "bleed:V1"]]);
      walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
      engine.choose("block:W");
      playAndMaybeBurn(engine, "Alice", "play:Hand Gone Strike:basic:V1:s1", burn ? "V1" : null);
      settleCard(engine, state, "s1");
      expect(windowOpened(state, "Hand Gone Strike")).toBe(!burn);
      return { state, cardId: "s1", seat: 0 };
    });
  });
});

// The hand fuzz's seeds 61 and 90 (0.12.37): a rescue whose TARGET left
// play during the action threw on `LeftTorpor` for a minion no longer
// there. The victim's events now need the victim; the actor's share is
// paid as before (an open owner question).
describe("a rescue whose victim left play during the action", () => {
  for (const burn of [true, false]) {
    it(burn ? "does not throw, and nothing leaves torpor" : "NEGATIVE: with the victim there, it is rescued", () => {
      const state = threeSeatGame();
      state.seats[0]!.hand = [];
      state.seats[1]!.hand = [];
      state.seats[0]!.minions[0]!.blood = 4;
      state.seats[0]!.minions.push(makeMinion("V2", "Alice", { inTorpor: true, blood: 1 }));
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "rescue:V1:V2:2"]]);
      walk(engine, (d) => d.window === "action.effects");
      if (burn) engine.burnMinion("V2");
      walk(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
      expect(state.eventLog.some((e) => e.type === "LeftTorpor" && e.minion === "V2")).toBe(!burn);
      // The actor's share, unchanged by this fix.
      expect(state.eventLog).toContainEqual({ type: "BloodBurned", minion: "V1", amount: 2 });
    });
  }
});
