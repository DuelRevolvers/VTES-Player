/**
 * Red List (p. 41) and master trophies (p. 9): the mark, the +1 stealth
 * combat action, and the award to a vampire that burns a Red List minion,
 * before any blood hunt (docs/hand-play-design.md §9.7, built 0.12.51).
 *
 * A Red List minion today is a hand vampire, so the Red List card is a hand
 * vampire's entry put on Bob's W. The trophy is made up, so no test changes
 * the day a real trophy is built.
 */
import { describe, expect, it } from "vitest";
import { compileSpec } from "../../src/cards/effects/compile.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { CardSpec } from "../../src/cards/effects/spec.ts";
import type { GameState, HandVampireDef, TurnFrame } from "../../src/engine/index.ts";
import { VtesEngine, isRedList } from "../../src/engine/index.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const RED = "Hand Red List";

function redDef(): HandVampireDef {
  return {
    id: 999101,
    name: RED,
    capacity: 5,
    clan: "Malkavian",
    sect: "camarilla",
    disciplines: {},
    group: "5",
    redList: true,
    title: null,
    text: "Red List.",
  } as unknown as HandVampireDef;
}

function trophySpec(name: string, extra: Partial<CardSpec> = {}): CardSpec {
  return {
    krcgId: 0,
    name,
    cardType: "master",
    bloodCost: 0,
    poolCost: 0,
    trophy: {},
    permanent: { where: "bearer", statics: { bleed: 2 }, tags: [] },
    usable: [],
    modes: [{ level: "basic", discipline: null, effects: [] }],
    ...extra,
  };
}

/** Bob's W is Red List; Alice (the turn) holds a trophy in hand. */
function game(opts: { phase?: TurnFrame["phase"]; trophies?: CardSpec[] } = {}): {
  state: GameState;
  engine: VtesEngine;
  tf: TurnFrame;
} {
  const state = threeSeatGame();
  const def = redDef();
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  const reg = { ...registryFor(state, testRegistry) };
  for (const t of opts.trophies ?? [trophySpec("Test Trophy")]) reg[t.name] = compileSpec(t);
  const entry = reg[RED]!.cryptEntry!();
  const w = state.seats[1]!.minions[0]!;
  w.name = RED;
  w.attached.push({
    card: { id: "W", name: RED },
    controller: "Bob",
    owner: "Bob",
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  state.seats[0]!.hand.push({ id: "t1", name: "Test Trophy" });
  state.seats[0]!.library.push({ id: "L1", name: "Conditioning" }, { id: "L2", name: "Conditioning" });
  const tf = state.frames[0] as TurnFrame;
  tf.phase = opts.phase ?? "minion";
  if (tf.phase === "master") tf.masterActionsLeft = 1;
  return { state, engine: new VtesEngine(state, reg), tf };
}

const ids = (e: VtesEngine): string[] => e.decision()?.options.map((o) => o.id) ?? [];
const RUSH = "redlist:rush:V1:W";

describe("Red List: the mark and the action (p. 41)", () => {
  it("the Red List tag rides on the minion's own card", () => {
    const { state } = game();
    expect(isRedList(state.seats[1]!.minions[0]!)).toBe(true);
    expect(isRedList(state.seats[0]!.minions[0]!)).toBe(false);
  });

  it("a master phase action marks another Methuselah's Red List minion, once", () => {
    const { engine, tf } = game({ phase: "master" });
    expect(ids(engine)).toContain("redlist:mark:W");
    // Not a minion that is not Red List.
    expect(ids(engine)).not.toContain("redlist:mark:M");
    engine.choose("redlist:mark:W");
    expect(tf.redListMarked).toEqual(["W"]);
    expect(tf.masterActionsLeft).toBe(0);
    expect(ids(engine).some((id) => id.startsWith("redlist:mark:"))).toBe(false);
  });

  it("NEGATIVE: no mark without a master phase action left", () => {
    const { engine, tf } = game({ phase: "master" });
    tf.masterActionsLeft = 0;
    expect(ids(engine).some((id) => id.startsWith("redlist:mark:"))).toBe(false);
  });

  it("NEGATIVE: your own Red List minion is not offered to mark", () => {
    const { engine, tf } = game({ phase: "master" });
    tf.seat = "Bob";
    expect(ids(engine)).not.toContain("redlist:mark:W");
  });

  it("only a marked Red List minion can be entered into combat, at +1 stealth and 1 blood", () => {
    const { state, engine, tf } = game();
    expect(ids(engine)).not.toContain(RUSH);
    tf.redListMarked = ["W"];
    expect(ids(engine)).toContain(RUSH);
    engine.choose(RUSH);
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && af.targetMinion).toBe("W");
    expect(af?.kind === "action" && af.directed).toBe(true);
    expect(state.eventLog.some((e) => e.type === "StealthModified" && e.delta === 1 && e.source === "Red List")).toBe(true);
    // The rule's one action, and none on the vampire's own card.
    expect(state.eventLog.filter((e) => e.type === "ActionAnnounced" && e.cardName === RED)).toEqual([]);
    expect(tf.redListActed).toEqual(["V1"]);
  });

  it("once each turn per vampire, across every Red List minion", () => {
    const { engine, tf } = game();
    tf.redListMarked = ["W"];
    tf.redListActed = ["V1"];
    expect(ids(engine)).not.toContain(RUSH);
  });

  it("NEGATIVE: a vampire with no blood cannot pay for it", () => {
    const { state, engine, tf } = game();
    tf.redListMarked = ["W"];
    state.seats[0]!.minions[0]!.blood = 0;
    expect(ids(engine)).not.toContain(RUSH);
  });
});

describe("Red List: the trophy award (p. 41)", () => {
  /** V1 enters combat with the marked W by the Red List action, and W is
   *  burned while the combat is live. */
  function burnInCombat(state: GameState, engine: VtesEngine): void {
    (state.frames[0] as TurnFrame).redListMarked = ["W"];
    engine.choose(RUSH);
    for (let i = 0; i < 30 && !state.frames.some((f) => f.kind === "combat"); i++) {
      const o = ids(engine);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    expect(state.frames.some((f) => f.kind === "combat")).toBe(true);
    engine.burnMinion("W");
  }

  it("the award fires the trophy's own hook (Trophy: Chosen asks its question)", () => {
    const { state, engine } = game();
    state.seats[0]!.hand[state.seats[0]!.hand.findIndex((c) => c.id === "t1")] = { id: "t1", name: "Trophy: Chosen" };
    burnInCombat(state, engine);
    engine.choose("choice:Red List:V1:trophyAward:t1");
    for (let i = 0; i < 30 && !ids(engine).includes("choice:Trophy: Chosen:t1:chosen:accept"); i++) {
      const o = ids(engine);
      if (!o.length) break;
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    expect(ids(engine)).toContain("choice:Trophy: Chosen:t1:chosen:accept");
  });

  it("a vampire that burns a Red List minion in combat earns a trophy from hand", () => {
    const { state, engine } = game();
    burnInCombat(state, engine);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options.map((o) => o.id)).toEqual([
      "choice:Red List:V1:trophyAward:t1",
      "choice:Red List:V1:trophyAward:none",
    ]);
    engine.choose("choice:Red List:V1:trophyAward:t1");
    const v1 = state.seats[0]!.minions[0]!;
    const t = v1.attached.find((p) => p.card.id === "t1");
    expect(t?.statics.bleed).toBe(2);
    expect(t?.tags).toContain("trophyAwarded");
    // "…or draw back up to her hand size as necessary".
    expect(state.seats[0]!.hand.some((c) => c.id === "t1")).toBe(false);
    expect(state.seats[0]!.hand.map((c) => c.id)).toEqual(["c1", "L1", "L2"]);
  });

  it("searches the library and the ash heap too", () => {
    const { state, engine } = game();
    state.seats[0]!.hand = [];
    state.seats[0]!.library.push({ id: "t2", name: "Test Trophy" });
    state.seats[0]!.ashHeap = [{ id: "t3", name: "Test Trophy" }];
    burnInCombat(state, engine);
    expect(ids(engine)).toEqual(expect.arrayContaining(["choice:Red List:V1:trophyAward:t2", "choice:Red List:V1:trophyAward:t3"]));
    engine.choose("choice:Red List:V1:trophyAward:t3");
    expect(state.seats[0]!.ashHeap).toEqual([]);
    expect(state.seats[0]!.minions[0]!.attached.some((p) => p.card.id === "t3")).toBe(true);
  });

  it("a trophy played earlier has no effect until moved, then its controller may move it", () => {
    const { state, engine } = game();
    state.seats[0]!.hand = [];
    // Carol's unawarded trophy, in play with nothing but its tag (p. 9).
    state.seats[2]!.permanents.push({
      card: { id: "tc", name: "Test Trophy" },
      controller: "Carol",
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["trophy"],
    });
    burnInCombat(state, engine);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Carol");
    expect(dp.options.map((o) => o.id)).toEqual(["choice:Red List:V1:trophyMove:move", "choice:Red List:V1:trophyMove:keep"]);
    engine.choose("choice:Red List:V1:trophyMove:move");
    const t = state.seats[0]!.minions[0]!.attached.find((p) => p.card.id === "tc");
    expect(t?.controller).toBe("Alice");
    expect(t?.statics.bleed).toBe(2);
    expect(state.seats[2]!.permanents).toEqual([]);
  });

  it("playing a trophy puts it in play unawarded, with no effect", () => {
    const { state, engine } = game({ phase: "master" });
    const play = ids(engine).find((id) => id.startsWith("play:Test Trophy:"));
    expect(play).toBeDefined();
    engine.choose(play!);
    // Through the as-played window, until the card resolves.
    for (let i = 0; i < 10 && state.frames.at(-1)?.kind !== "turn"; i++) engine.choose("pass");
    const t = state.seats[0]!.permanents.find((p) => p.card.id === "t1");
    expect(t?.tags).toEqual(["trophy"]);
    expect(t?.statics).toEqual({});
  });

  it("a vampire may not have more copies than the trophy allows", () => {
    const { state, engine } = game({ trophies: [trophySpec("Test Trophy", { trophy: { maxPerVampire: 1 } })] });
    state.seats[0]!.minions[0]!.attached.push({
      card: { id: "t0", name: "Test Trophy" },
      locked: false,
      usedThisPhase: false,
      statics: { bleed: 2 },
      tags: ["trophy", "trophyAwarded"],
    });
    burnInCombat(state, engine);
    // Nothing to offer, so nothing is asked.
    expect(state.frames.some((f) => f.kind === "choice")).toBe(false);
  });

  it("NEGATIVE: no award for a burn with no burner, or for an ally's burn", () => {
    const { state, engine } = game();
    engine.burnMinion("W");
    expect(state.frames.some((f) => f.kind === "choice")).toBe(false);
    const g2 = game();
    g2.state.seats[0]!.minions.push(makeMinion("A1", "Alice", { kind: "ally" }));
    g2.state.frames.push({ kind: "combat", acting: "A1", opposing: "W", pendingDamage: [] } as unknown as GameState["frames"][number]);
    g2.engine.burnMinion("W");
    expect(g2.state.frames.some((f) => f.kind === "choice")).toBe(false);
  });

  it("diablerie of a Red List vampire: the trophy first, then the blood hunt", () => {
    const { state, engine } = game();
    state.seats[1]!.minions[0]!.inTorpor = true;
    engine.commitDiablerie("V1", "W");
    expect(state.frames.at(-1)?.kind).toBe("choice");
    expect(state.frames.some((f) => f.kind === "referendum")).toBe(false);
    engine.choose("choice:Red List:V1:trophyAward:t1");
    const hunt = state.frames.find((f) => f.kind === "referendum");
    expect(hunt?.kind === "referendum" && hunt.variant).toBe("bloodHunt");
  });

  it("a trophy that bars blood hunts, received in the diablerie, protects in that hunt", () => {
    const { state, engine } = game({ trophies: [trophySpec("Test Trophy", { permanent: { where: "bearer", statics: { noBloodHunt: true }, tags: [] } })] });
    state.seats[1]!.minions[0]!.inTorpor = true;
    engine.commitDiablerie("V1", "W");
    engine.choose("choice:Red List:V1:trophyAward:t1");
    expect(state.frames.some((f) => f.kind === "referendum")).toBe(false);
  });

  it("NEGATIVE: diablerie of a vampire that is not Red List calls the hunt at once", () => {
    const { state, engine } = game();
    const w = state.seats[1]!.minions[0]!;
    w.attached = [];
    w.inTorpor = true;
    engine.commitDiablerie("V1", "W");
    expect(state.frames.some((f) => f.kind === "referendum")).toBe(true);
    expect(state.frames.some((f) => f.kind === "choice" && f.key === "trophyAward")).toBe(false);
  });
});

describe("Trophy: Progeny becomes a vampire instead (0.12.54)", () => {
  function burnInCombat(state: GameState, engine: VtesEngine): void {
    (state.frames[0] as TurnFrame).redListMarked = ["W"];
    engine.choose(RUSH);
    for (let i = 0; i < 30 && !state.frames.some((f) => f.kind === "combat"); i++) {
      const o = ids(engine);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    engine.burnMinion("W");
  }
  function progenyInHand(state: GameState): void {
    const hand = state.seats[0]!.hand;
    hand[hand.findIndex((c) => c.id === "t1")] = { id: "t1", name: "Trophy: Progeny" };
  }

  it("awarded to a non-sterile vampire: a 2-capacity vampire of its clan and sect, with 2 blood, and a Discipline search", () => {
    const { state, engine } = game();
    progenyInHand(state);
    const v1 = state.seats[0]!.minions[0]!;
    v1.clan = "Toreador";
    v1.sect = "camarilla";
    // The draw-up after taking a trophy from hand (p. 41) draws it.
    state.seats[0]!.library.push({ id: "D1", name: "Celerity" });
    burnInCombat(state, engine);
    engine.choose("choice:Red List:V1:trophyAward:t1");
    const p = state.seats[0]!.minions.find((m) => m.id === "t1");
    expect(p?.kind).toBe("vampire");
    expect(p?.capacity).toBe(2);
    expect(p?.blood).toBe(2);
    expect(p?.clan).toBe("Toreador");
    expect(p?.sect).toBe("camarilla");
    expect(p?.nonUnique).toBe(true);
    expect(p?.attached.map((e) => e.card.id)).toEqual(["t1"]);
    expect(v1.attached.some((e) => e.card.id === "t1")).toBe(false);
    // The search is asked next, before the award chain goes on.
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options.map((o) => o.id)).toContain("choice:Trophy: Progeny:t1:searchDiscipline:hand:D1");
    expect(dp.options.map((o) => o.id)).toContain("choice:Trophy: Progeny:t1:searchDiscipline:none");
    engine.choose("choice:Trophy: Progeny:t1:searchDiscipline:hand:D1");
    expect(p?.attached.map((e) => e.card.id)).toEqual(["t1", "D1"]);
  });

  it("NEGATIVE: a sterile vampire takes it as a trophy, with no effect", () => {
    const { state, engine } = game();
    progenyInHand(state);
    state.seats[0]!.minions[0]!.sterile = true;
    burnInCombat(state, engine);
    engine.choose("choice:Red List:V1:trophyAward:t1");
    expect(state.seats[0]!.minions.some((m) => m.id === "t1")).toBe(false);
    expect(state.seats[0]!.minions[0]!.attached.find((e) => e.card.id === "t1")?.statics).toEqual({});
    expect(ids(engine).some((id) => id.includes("searchDiscipline"))).toBe(false);
  });

  it("moved from another Methuselah: the vampire's controller takes control, its owner stays", () => {
    const { state, engine } = game();
    state.seats[0]!.hand = state.seats[0]!.hand.filter((c) => c.id !== "t1");
    state.seats[2]!.permanents.push({
      card: { id: "tp", name: "Trophy: Progeny" },
      controller: "Carol",
      owner: "Carol",
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["trophy"],
    });
    burnInCombat(state, engine);
    engine.choose("choice:Red List:V1:trophyMove:move");
    const p = state.seats[0]!.minions.find((m) => m.id === "tp");
    expect(p?.controller).toBe("Alice");
    expect(p?.owner).toBe("Carol");
    expect(p?.attached[0]?.owner).toBe("Carol");
    expect(state.seats[2]!.permanents).toEqual([]);
    // Alice searches her own piles for it.
    expect(engine.decision()!.seat).toBe("Alice");
  });
});
