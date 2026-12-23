/**
 * Bundle F, wave F7b — Learjet (101080), docs/malkavian-design.md §7.2:
 * "Vehicle. Each time you draw to replace a card this minion played as an
 * acting minion, you may draw an additional card (discard afterward). A
 * minion may have only one vehicle."
 *
 * - [PIB 20110718]: a delayed replacement brings the extra card when the
 *   replacement is drawn — so Learjet is asked THEN, not at the play.
 * - [LSJ 20050224-4]: optional, decided after seeing the replacement.
 * - Owner, 2026-12-15: combat cards the acting minion plays in its own
 *   action's combat count.
 *
 * In every fixture Alice's prey is Bob, and Carol is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import supported from "../../config/supported.json";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
/** Learjet on `m`, with the statics its spec prints. */
function jet(m: MinionState, id = "lj"): PermanentInPlay {
  const spec = cardSpecs.find((s) => s.name === "Learjet");
  if (!spec?.permanent) throw new Error("no Learjet spec");
  const p: PermanentInPlay = {
    card: { id, name: "Learjet" },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: spec.permanent.statics ?? {},
    tags: [...(spec.permanent.tags ?? []), "Learjet"],
  };
  m.attached.push(p);
  return p;
}
const BONUS = "choice:Learjet:lj:replaceBonus:draw";
const isBonus = (o: string) => o.startsWith("choice:Learjet:");

/**
 * Step until `stop` holds, answering cheaply (pass, then a hand strike,
 * then the first option) and recording every option id any seat was
 * offered on the way — so a Learjet offer that should NOT appear cannot
 * slip past unseen.
 */
function walk(
  engine: VtesEngine,
  stop: (o: string[]) => boolean,
  seen: string[] = [],
  limit = 120,
): string[] {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    if (stop(o)) return seen;
    seen.push(...o);
    const pick = o.find((x) => x === "pass") ?? o.find((x) => x === "strike:hand") ?? o[0]!;
    runTrace(engine, [[dp.seat, pick]]);
  }
  throw new Error("condition never held");
}
const offersBonus = (o: string[]) => o.includes(BONUS);
const minionPhase = (engine: VtesEngine) => () =>
  engine.decision()?.window === "turn.minion" && engine.decision()?.seat === "Alice";

/** Alice's V1 holds Kindred Spirits (a Dementation bleed ACTION card), with
 *  two cards in Alice's library. */
function kindred(setup: (state: GameState) => void = () => {}) {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { disciplines: { dem: "basic" }, blood: 4 });
  seat(state, "Alice").hand.push({ id: "k", name: "Kindred Spirits" });
  seat(state, "Alice").library.push({ id: "r1", name: "Conditioning" }, { id: "r2", name: "Deflection" });
  setup(state);
  const engine = new VtesEngine(state, testRegistry);
  const play = ids(engine).find((o) => o.startsWith("play:Kindred Spirits:") && o.includes(":Bob:"));
  if (!play) throw new Error("Kindred Spirits not offered");
  runTrace(engine, [["Alice", play]]);
  return { state, engine };
}

// ---------------------------------------------------------------------------

describe("F7b admission", () => {
  it("Learjet is supported, a vehicle, and costs 1 pool", () => {
    expect((supported as Record<string, boolean>)["101080"]).toBe(true);
    const spec = cardSpecs.find((s) => s.name === "Learjet")!;
    expect(spec.poolCost).toBe(1);
    expect(spec.bloodCost).toBe(0);
    expect(spec.permanent?.tags).toContain("vehicle");
    expect(spec.permanent?.exclusiveKey).toBe("vehicle");
  });

  it("'only one vehicle': not offered to a minion that already has a Helicopter", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "j", name: "Learjet" });
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((o) => o.startsWith("play:Learjet:") && o.includes(":V1:"))).toBe(true);
    const heli = cardSpecs.find((s) => s.name === "Helicopter")!.permanent!;
    find(state, "V1").attached.push({
      card: { id: "h", name: "Helicopter" },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: heli.statics ?? {},
      tags: [...(heli.tags ?? []), "Helicopter"],
    });
    const again = new VtesEngine(state, testRegistry);
    expect(ids(again).some((o) => o.startsWith("play:Learjet:") && o.includes(":V1:"))).toBe(false);
  });
});

describe("Learjet: an action card (replaced at once)", () => {
  it("offers the extra card only AFTER the normal replacement is in hand", () => {
    const { state, engine } = kindred((s) => jet(find(s, "V1")));
    walk(engine, offersBonus);
    // [LSJ 20050224-4]: the replacement is seen before deciding.
    expect(seat(state, "Alice").hand.map((c) => c.id)).toContain("r1");
    expect(seat(state, "Alice").library.map((c) => c.id)).toEqual(["r2"]);
    // Asked AT the replacement — above the card's own play, not after the
    // action it announces has resolved.
    expect(state.frames.at(-1)?.kind).toBe("choice");
    expect(state.frames.at(-2)?.kind).toBe("cardPlay");
    expect(state.eventLog.some((e) => e.type === "ActionResolved")).toBe(false);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    // Optional: the draw, or decline. Nothing else.
    expect(ids(engine).sort()).toEqual([BONUS, "pass"].sort());
  });

  it("yes draws one more, then Alice discards a card of her choice, unreplaced", () => {
    const { state, engine } = kindred((s) => jet(find(s, "V1")));
    walk(engine, offersBonus);
    runTrace(engine, [["Alice", BONUS]]);
    expect(seat(state, "Alice").library).toEqual([]);
    const hand = seat(state, "Alice").hand.map((c) => c.id).sort();
    expect(hand).toEqual(["c1", "r1", "r2"]);
    // The discard is offered over the whole hand, the new card included.
    const discards = ids(engine).filter((o) => o.startsWith("choice:Learjet:lj:replaceBonusDiscard:"));
    expect(discards.map((o) => o.split(":").pop()).sort()).toEqual(hand);
    // Mandatory: "(discard afterward)" — no decline.
    expect(ids(engine)).not.toContain("pass");
    runTrace(engine, [["Alice", "choice:Learjet:lj:replaceBonusDiscard:r1"]]);
    expect(seat(state, "Alice").hand.map((c) => c.id).sort()).toEqual(["c1", "r2"]);
    expect((seat(state, "Alice").ashHeap ?? []).map((c) => c.id)).toContain("r1");
  });

  it("declining draws nothing more and asks for no discard", () => {
    const { state, engine } = kindred((s) => jet(find(s, "V1")));
    walk(engine, offersBonus);
    runTrace(engine, [["Alice", "pass"]]);
    expect(seat(state, "Alice").library.map((c) => c.id)).toEqual(["r2"]);
    expect(ids(engine).some(isBonus)).toBe(false);
  });

  it("is asked once per replacement, not again later in the turn", () => {
    const { engine } = kindred((s) => jet(find(s, "V1")));
    walk(engine, offersBonus);
    runTrace(engine, [["Alice", "pass"]]);
    const seen = walk(engine, minionPhase(engine));
    expect(seen.some(isBonus)).toBe(false);
  });

  it("NEGATIVE: Learjet on ANOTHER of Alice's minions gives V1's card nothing", () => {
    const { engine } = kindred((s) => {
      const v2 = makeMinion("V2", "Alice", {});
      seat(s, "Alice").minions.push(v2);
      jet(v2);
    });
    const seen = walk(engine, minionPhase(engine));
    expect(seen.some(isBonus)).toBe(false);
  });

  it("NEGATIVE: an empty library after the replacement means no offer", () => {
    const { state, engine } = kindred((s) => {
      jet(find(s, "V1"));
      seat(s, "Alice").library.splice(1);
    });
    const seen = walk(engine, minionPhase(engine));
    expect(seen.some(isBonus)).toBe(false);
    expect(seat(state, "Alice").hand.map((c) => c.id)).toContain("r1");
  });
});

describe("Learjet: a combat card in the acting minion's own combat", () => {
  /** V1 bleeds, Bob's M blocks; V1 holds Quick Jab ("do not replace until
   *  after combat"), M holds Quick Jab too. */
  function blocked(setup: (state: GameState) => void) {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 5, strength: 1 });
    Object.assign(find(state, "M"), { blood: 5, strength: 1 });
    seat(state, "Alice").hand.push({ id: "qa", name: "Quick Jab" });
    seat(state, "Alice").library.push({ id: "r1", name: "Conditioning" }, { id: "r2", name: "Deflection" });
    seat(state, "Bob").hand.push({ id: "qb", name: "Quick Jab" });
    seat(state, "Bob").library.push({ id: "b1", name: "Conditioning" }, { id: "b2", name: "Deflection" });
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(state.frames.some((f) => f.kind === "combat")).toBe(true);
    return { state, engine };
  }
  /** Each seat plays its Quick Jab as its strike when offered. */
  function fight(engine: VtesEngine, state: GameState, stop: (o: string[]) => boolean): string[] {
    const seen: string[] = [];
    for (let i = 0; i < 120; i++) {
      const dp = engine.decision();
      if (!dp) throw new Error("game ended");
      const o = dp.options.map((x) => x.id);
      if (stop(o)) return seen;
      seen.push(...o);
      const jab = o.find((x) => x.startsWith("play:Quick Jab:"));
      const pick = jab ?? o.find((x) => x === "pass") ?? o.find((x) => x === "strike:hand") ?? o[0]!;
      runTrace(engine, [[dp.seat, pick]]);
    }
    throw new Error("condition never held");
  }

  it("the acting V1's Quick Jab earns the extra card — when combat ends", () => {
    const { state, engine } = blocked((s) => jet(find(s, "V1")));
    fight(engine, state, offersBonus);
    // Delayed "until after combat": the offer comes with that draw.
    expect(state.frames.some((f) => f.kind === "combat")).toBe(false);
    expect(seat(state, "Alice").hand.map((c) => c.id)).toContain("r1");
    expect(seat(state, "Alice").hand.map((c) => c.id)).not.toContain("qa");
  });

  it("NEGATIVE: the BLOCKER's combat card is not played as an acting minion", () => {
    const { state, engine } = blocked((s) => {
      const m = find(s, "M");
      const p = jet(m, "lj");
      p.controller = "Bob";
      p.owner = "Bob";
    });
    const seen = fight(engine, state, () => !state.frames.some((f) => f.kind === "combat"));
    seen.push(...walk(engine, minionPhase(engine)));
    expect(seen.some(isBonus)).toBe(false);
    // Bob's Quick Jab was still replaced, normally.
    expect(seat(state, "Bob").hand.map((c) => c.id)).toContain("b1");
    expect(seat(state, "Bob").library.map((c) => c.id)).toEqual(["b2"]);
  });
});

describe("Learjet: checked when the delayed replacement is DRAWN [PIB 20110718]", () => {
  /** V1 equips with Baseball Bat: "do not replace until after this action". */
  function bat(setup: (state: GameState) => void = () => {}) {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "eq", name: "Baseball Bat" });
    seat(state, "Alice").library.push({ id: "r1", name: "Conditioning" }, { id: "r2", name: "Deflection" });
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    const play = ids(engine).find((o) => o.startsWith("play:Baseball Bat:") && o.includes(":V1:"));
    if (!play) throw new Error("Baseball Bat not offered");
    runTrace(engine, [["Alice", play]]);
    // Through the as-played window until the equip action is announced.
    walk(engine, () => state.frames.some((f) => f.kind === "action"));
    // Held: nothing drawn yet.
    expect(seat(state, "Alice").library.map((c) => c.id)).toEqual(["r1", "r2"]);
    return { state, engine };
  }

  it("Learjet in place at the play and at the draw: offered after the action", () => {
    const { state, engine } = bat((s) => jet(find(s, "V1")));
    walk(engine, offersBonus);
    expect(state.frames.some((f) => f.kind === "action")).toBe(false);
    expect(seat(state, "Alice").hand.map((c) => c.id)).toContain("r1");
  });

  it("Learjet ARRIVING mid-action still counts: the card is asked at the draw", () => {
    const { state, engine } = bat();
    jet(find(state, "V1"));
    walk(engine, offersBonus);
    expect(seat(state, "Alice").hand.map((c) => c.id)).toContain("r1");
  });

  it("NEGATIVE: Learjet LEAVING mid-action means no extra card", () => {
    const { state, engine } = bat((s) => jet(find(s, "V1")));
    const v1 = find(state, "V1");
    v1.attached = v1.attached.filter((p) => p.card.name !== "Learjet");
    const seen = walk(engine, minionPhase(engine));
    expect(seen.some(isBonus)).toBe(false);
    expect(seat(state, "Alice").hand.map((c) => c.id)).toContain("r1");
  });

  it("the held draw carries V1 beside it, one record per held seat", () => {
    const { state } = bat((s) => jet(find(s, "V1")));
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    // The record rides beside the held seat, one for one.
    expect(af.drawAfter).toEqual(["Alice"]);
    expect(af.drawAfterBy).toHaveLength(1);
    expect(af.drawAfterBy![0]).toMatchObject({ seat: "Alice", by: { minion: "V1", acting: true } });
  });
});
