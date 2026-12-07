/**
 * Why a hand card can't be played, as the decision reports it
 * (docs/meialua-ideas-design.md §4.6 and §4.6.1). Each reason is shown on
 * one card, beside a positive control on the same board: a card that the
 * same change lets through.
 */

import { describe, expect, it } from "vitest";
import { VtesEngine, type GameState } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, testRegistry, threeSeatGame } from "./fixtures.ts";

const alice = (s: GameState) => s.seats[0]!;
const v1 = (s: GameState) => alice(s).minions[0]!;

/** Kindred Intelligence moves the top card of Alice's crypt, so an empty
 *  crypt is a `target` refusal (as the first run of these tests showed). */
function nosferatuBoard(): GameState {
  const s = threeSeatGame();
  alice(s).hand.push({ id: "ki", name: "Kindred Intelligence" });
  alice(s).crypt.push(makeMinion("CR1", "Alice"));
  return s;
}

function reasonOf(engine: VtesEngine, id: string) {
  return engine.decision()!.unplayable?.[id];
}
function offered(engine: VtesEngine, id: string): boolean {
  return engine.decision()!.options.some((o) => o.kind === "playCard" && o.card === id);
}
function masterPhase(s: GameState, actionsLeft: number): void {
  const tf = s.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture has no turn frame");
  tf.phase = "master";
  tf.masterActionsLeft = actionsLeft;
}

describe("unplayable: why a hand card has no option", () => {
  it("window: a combat card in the minion phase; an offered card is never listed", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "ig", name: "Immortal Grapple" }, { id: "gu", name: "Govern the Unaligned" });
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "ig")?.code).toBe("window");
    expect(offered(engine, "gu")).toBe(true); // the positive control
    expect(reasonOf(engine, "gu")).toBeUndefined();
  });

  it("discipline: names the level and the Discipline it needs", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "gu", name: "Govern the Unaligned" });
    v1(s).disciplines = {};
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "gu")).toEqual({ code: "discipline", detail: "basic dom" });
    v1(s).disciplines = { dom: "basic" };
    expect(offered(engine, "gu")).toBe(true);
  });

  it("clan: a clan icon on an action card is a requirement (p. 10)", () => {
    const s = nosferatuBoard();
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "ki")).toEqual({ code: "clan", detail: "Nosferatu" });
    v1(s).clan = "Nosferatu";
    expect(offered(engine, "ki")).toBe(true);
  });

  it("target: nothing to move from an empty crypt", () => {
    const s = nosferatuBoard();
    v1(s).clan = "Nosferatu";
    alice(s).crypt.length = 0;
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "ki")?.code).toBe("target");
    alice(s).crypt.push(makeMinion("CR1", "Alice"));
    expect(offered(engine, "ki")).toBe(true);
  });

  it("actor: a vampire that must hunt crowds out the cards the gates let through (p. 19)", () => {
    const s = nosferatuBoard();
    v1(s).clan = "Nosferatu";
    v1(s).blood = 0;
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "ki")).toEqual({ code: "actor", detail: "a vampire must hunt" });
    v1(s).blood = 2;
    expect(offered(engine, "ki")).toBe(true);
  });

  it("barred: a name barred this turn (Dark Influences)", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "gu", name: "Govern the Unaligned" });
    const tf = s.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture has no turn frame");
    tf.barredNames = ["Govern the Unaligned"];
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "gu")?.code).toBe("barred");
    tf.barredNames = [];
    expect(offered(engine, "gu")).toBe(true);
  });

  it("limit: a master with no master phase action left; a card never asked stays window", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "ve", name: "Vessel" });
    masterPhase(s, 0);
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "ve")).toEqual({ code: "limit", detail: "no master phase action left" });
    // Conditioning is the fixture's own hand card. Nothing asked it in this
    // decision, settle's window predicates included, so it is "window".
    expect(reasonOf(engine, "c1")?.code).toBe("window");
    masterPhase(s, 1);
    expect(offered(engine, "ve")).toBe(true);
  });

  it("other: a card with no handler was asked and gave no reason", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "zz", name: "No Such Card" });
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "zz")).toEqual({ code: "other" });
  });

  it("lists only the deciding seat's own hand", () => {
    const s = threeSeatGame();
    const engine = new VtesEngine(s, testRegistry);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    const keys = Object.keys(dp.unplayable ?? {});
    expect(keys).toContain("c1");
    expect(keys).not.toContain("d1"); // Bob's Deflection
    for (const k of keys) expect(alice(s).hand.some((c) => c.id === k)).toBe(true);
  });
});

/** The hand-written handlers in cards.ts (0.12.29): each gate that drops an
 *  option now says why, so none of these reads "other" any more. */
describe("unplayable: hand-written handlers give a reason", () => {
  it("Powerbase: Madrid — window outside the master phase; limit when a copy is in play", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "pm", name: "Powerbase: Madrid" });
    const engine = new VtesEngine(s, testRegistry);
    // The fixture's minion phase.
    expect(reasonOf(engine, "pm")?.code).toBe("window");
    masterPhase(s, 1);
    alice(s).permanents.push({
      card: { id: "pm0", name: "Powerbase: Madrid" },
      controller: "Alice",
      owner: "Alice",
      statics: {},
      tags: ["location"],
      locked: false,
      usedThisPhase: false,
      counters: 0,
    });
    expect(reasonOf(engine, "pm")).toEqual({ code: "limit", detail: "unique, already in play" });
    alice(s).permanents.length = 0;
    expect(offered(engine, "pm")).toBe(true);
    expect(reasonOf(engine, "pm")).toBeUndefined();
  });

  it("Blood Doll — target when no vampire of yours can carry it (an ally is not one)", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "bd", name: "Blood Doll" });
    alice(s).minions[0] = makeAlly("A1", "Alice", 2);
    masterPhase(s, 1);
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "bd")).toEqual({ code: "target", detail: "a vampire you control" });
    alice(s).minions.push(makeMinion("V1", "Alice"));
    expect(offered(engine, "bd")).toBe(true);
  });

  it(".44 Magnum — cost when the pool cannot pay 2; actor when the only minion is locked", () => {
    const s = threeSeatGame();
    alice(s).hand.push({ id: "mg", name: ".44 Magnum" });
    alice(s).pool = 1;
    const engine = new VtesEngine(s, testRegistry);
    expect(reasonOf(engine, "mg")).toEqual({ code: "cost", detail: "2 pool" });
    alice(s).pool = 10;
    v1(s).locked = true;
    expect(reasonOf(engine, "mg")?.code).toBe("actor");
    v1(s).locked = false;
    expect(offered(engine, "mg")).toBe(true);
  });
});
