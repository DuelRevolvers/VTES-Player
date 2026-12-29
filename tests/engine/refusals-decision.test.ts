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

/** §4.6.2: another version of the card is on offer, so the card isn't in
 *  `unplayable`. Bonding's cases are in tests/cards/bonding.test.ts. */
describe("modeRefusals: why one version isn't offered beside another", () => {
  const versions = (engine: VtesEngine, id: string) =>
    engine.decision()!.options.flatMap((o) => (o.kind === "playCard" && o.card === id ? [`${o.mode} ${o.minion}`] : []));
  /** Pass until `seat` is offered `prefix`, and take it. */
  const take = (engine: VtesEngine, seat: string, prefix: string): void => {
    for (let i = 0; i < 60; i++) {
      const dp = engine.decision()!;
      const o = dp.seat === seat ? dp.options.find((x) => x.id.startsWith(prefix)) : undefined;
      engine.choose(o?.id ?? "pass");
      if (o) return;
    }
    throw new Error(`${seat} was never offered ${prefix}`);
  };
  /** Pass until `seat` decides with `card` on offer. */
  const reach = (engine: VtesEngine, seat: string, card: string): void => {
    for (let i = 0; i < 60; i++) {
      if (engine.decision()!.seat === seat && offered(engine, card)) return;
      engine.choose("pass");
    }
    throw new Error(`${seat} was never offered ${card}`);
  };

  /** Govern the Unaligned: [dom] bleed; [DOM] blood on a younger uncontrolled vampire. */
  function governBoard(): GameState {
    const s = threeSeatGame();
    alice(s).hand = [{ id: "gu", name: "Govern the Unaligned" }];
    alice(s).uncontrolled.push({ card: makeMinion("U1", "Alice", { capacity: 3 }), counters: 0 });
    return s;
  }

  it("an action card: the superior needs the Discipline", () => {
    const engine = new VtesEngine(governBoard(), testRegistry);
    expect(new Set(versions(engine, "gu"))).toEqual(new Set(["basic V1"]));
    expect(engine.decision()!.modeRefusals).toEqual({
      gu: { superior: { code: "discipline", detail: "superior dom" } },
    });
  });

  it("two minions, one with superior: every version is on offer, so nothing is said", () => {
    const s = governBoard();
    alice(s).minions.push(makeMinion("V2", "Alice", { disciplines: { dom: "superior" } }));
    const engine = new VtesEngine(s, testRegistry);
    expect(new Set(versions(engine, "gu"))).toEqual(new Set(["basic V1", "basic V2", "superior V2"]));
    expect(engine.decision()!.modeRefusals).toBeUndefined();
  });

  it("two minions, one with superior and no target: the target, not the Discipline the other lacks", () => {
    const s = governBoard();
    alice(s).minions.push(makeMinion("V2", "Alice", { disciplines: { dom: "superior" } }));
    alice(s).uncontrolled.length = 0;
    const engine = new VtesEngine(s, testRegistry);
    expect(versions(engine, "gu").some((v) => v.startsWith("superior"))).toBe(false);
    expect(engine.decision()!.modeRefusals?.["gu"]?.["superior"]?.code).toBe("target");
  });

  it("a combat card: Majesty's superior needs the Discipline, and is offered with it", () => {
    for (const level of ["basic", "superior"] as const) {
      const s = threeSeatGame();
      v1(s).disciplines = { pre: level };
      alice(s).hand = [{ id: "mj", name: "Majesty" }];
      const engine = new VtesEngine(s, testRegistry);
      take(engine, "Alice", "bleed:V1");
      take(engine, "Bob", "block:M");
      reach(engine, "Alice", "mj");
      expect(engine.decision()!.window).toBe("combat.chooseStrike");
      expect(versions(engine, "mj")).toEqual(level === "basic" ? ["basic V1"] : ["basic V1", "superior V1"]);
      expect(engine.decision()!.modeRefusals).toEqual(
        level === "basic" ? { mj: { superior: { code: "discipline", detail: "superior pre" } } } : undefined,
      );
    }
  });

  it("a reaction: the minion with superior isn't the blocker, so the Discipline isn't the reason", () => {
    const s = threeSeatGame();
    v1(s).blood = 0;
    const [w, m] = s.seats[1]!.minions;
    w!.disciplines = { aus: "superior" };
    m!.disciplines = { aus: "basic" };
    s.seats[1]!.hand = [{ id: "es", name: "Enhanced Senses" }];
    const engine = new VtesEngine(s, testRegistry);
    // A hunt has +1 stealth, so the blocker needs intercept.
    take(engine, "Alice", "hunt:V1");
    take(engine, "Bob", "block:M");
    reach(engine, "Bob", "es");
    expect(versions(engine, "es")).toEqual(["basic M"]);
    expect(engine.decision()!.modeRefusals).toEqual({
      es: { superior: { code: "actor", detail: "the blocking minion" } },
    });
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
