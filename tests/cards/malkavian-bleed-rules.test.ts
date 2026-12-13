/**
 * Bundle F, wave F2b — the four F2 cards that each needed a new sentence
 * (docs/malkavian-design.md §6.2): Aristotle de Laurent (200137), Bela
 * (200186), Tryphosa (201390) and Into Thin Air (101001).
 *
 * In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import {
  auraBlocksPolitical,
  currentIntercept,
  currentStealth,
  handSizeOf,
  VtesEngine,
} from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import supported from "../../config/supported.json";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function actionId(state: GameState): string {
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  if (!af || af.kind !== "action") throw new Error("no action frame");
  return af.actionId;
}
function options(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** Put a real crypt card's ability onto a minion, as a dealt deck does. */
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
    ...(entry.aura ? { aura: entry.aura } : {}),
  });
  return m;
}

/** Step, preferring to do nothing, until `until` holds. */
function drive(engine: VtesEngine, until: () => boolean, limit = 200): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!]]);
  }
  throw new Error("condition never held");
}
const resolved = (state: GameState) => () =>
  state.eventLog.some((e) => e.type === "ActionResolved");

describe("F2b admission", () => {
  it("all four are supported", () => {
    for (const id of [200137, 200186, 201390, 101001]) {
      expect((supported as Record<string, boolean>)[String(id)], String(id)).toBe(true);
    }
  });
});

describe("Aristotle de Laurent (200137)", () => {
  const aristotle = "Aristotle de Laurent (G3)";

  it("while ready, EVERY Methuselah gets +1 hand size", () => {
    const state = threeSeatGame();
    asVampire(must(state, "W"), aristotle); // Bob's
    for (const s of ["Alice", "Bob", "Carol"]) expect(handSizeOf(state, s), s).toBe(8);
  });

  it("not while he is in torpor; the control is 7", () => {
    const state = threeSeatGame();
    asVampire(must(state, "W"), aristotle).inTorpor = true;
    for (const s of ["Alice", "Bob", "Carol"]) expect(handSizeOf(state, s), s).toBe(7);
    const control = threeSeatGame();
    expect(handSizeOf(control, "Bob")).toBe(7);
  });

  it("+1 stealth on his actions", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), aristotle);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(currentStealth(state, actionId(state))).toBe(1);
  });
});

describe("Bela (200186)", () => {
  const bela = "Bela (G5)";

  it("-1 stealth: her hunt has 0, the control's has 1", () => {
    const hunt = (withBela: boolean) => {
      const state = threeSeatGame();
      must(state, "V1").blood = 1;
      if (withBela) asVampire(must(state, "V1"), bela);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "hunt:V1"]]);
      return currentStealth(state, actionId(state));
    };
    expect(hunt(true)).toBe(0);
    expect(hunt(false)).toBe(1);
  });

  it("cannot perform political actions; another of Alice's vampires still can", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), bela);
    state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
    state.seats[0]!.hand.push({ id: "kr", name: "Kine Resources Contested" });
    expect(auraBlocksPolitical(state, must(state, "V1"))).toBe(true);
    expect(auraBlocksPolitical(state, must(state, "V2"))).toBe(false);
    const plays = options(new VtesEngine(state, testRegistry)).filter((o) =>
      o.startsWith("play:Kine Resources Contested"),
    );
    expect(plays.some((o) => o.includes(":V1:"))).toBe(false);
    expect(plays.some((o) => o.includes(":V2:"))).toBe(true);
  });
});

describe("Tryphosa (201390)", () => {
  const tryphosa = "Tryphosa (G4)";

  /** Alice's V1 (clan `clan`, `blood` blood) bleeds Bob; Tryphosa is Carol's N. */
  function setup(clan: string, blood = 3, tweak: (t: MinionState) => void = () => {}) {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { clan, blood });
    tweak(asVampire(must(state, "N"), tryphosa));
    return state;
  }

  it("a Malkavian's bleed gets +1 stealth and costs 1 blood, paid on success", () => {
    const state = setup("Malkavian");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(currentStealth(state, actionId(state))).toBe(1);
    // Not paid at announcement (p. 27).
    expect(must(state, "V1").blood).toBe(3);
    drive(engine, resolved(state));
    expect(seat(state, "Bob").pool).toBe(9);
    expect(must(state, "V1").blood).toBe(2);
  });

  it("a blocked bleed doesn't pay it [PIB 20121031]", () => {
    const state = setup("Malkavian");
    // M's 2 intercept beats Tryphosa's +1 stealth: the block succeeds.
    must(state, "M").attached.push({
      card: { id: "M-x", name: "test intercept" },
      locked: false,
      usedThisPhase: false,
      statics: { intercept: 2 },
      tags: [],
    });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
      ["Bob", "block:M"],
    ]);
    drive(engine, () => !state.frames.some((f) => f.kind === "action"));
    expect(seat(state, "Bob").pool).toBe(10);
    // Only combat damage cost V1 blood; the 1 extra was never paid.
    const damage = state.eventLog.reduce(
      (n, e) => n + (e.type === "DamageInflicted" && e.minion === "V1" ? e.amount : 0),
      0,
    );
    expect(3 - must(state, "V1").blood).toBe(damage);
  });

  it("not a Malkavian antitribu's bleed, nor a Brujah's", () => {
    for (const clan of ["Malkavian antitribu", "Brujah"]) {
      const state = setup(clan);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:V1"]]);
      expect(currentStealth(state, actionId(state)), clan).toBe(0);
      drive(engine, resolved(state));
      expect(must(state, "V1").blood, clan).toBe(3);
    }
  });

  it("nothing while Tryphosa is in torpor", () => {
    const state = setup("Malkavian", 3, (t) => void (t.inTorpor = true));
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(currentStealth(state, actionId(state))).toBe(0);
    drive(engine, resolved(state));
    expect(must(state, "V1").blood).toBe(3);
  });

  it("a Malkavian who can't pay the card's blood AND the extra isn't offered the bleed card", () => {
    // 1 blood: Public Trust's own 1 plus Tryphosa's 1 is 2. Blood 0 would
    // make the hunt mandatory (p. 21), so the gate is read on a card.
    const offered = (clan: string) => {
      const state = setup(clan, 1);
      must(state, "V1").disciplines = { pre: "basic" };
      seat(state, "Alice").hand.push({ id: "pt", name: "Public Trust" });
      return options(new VtesEngine(state, testRegistry)).some((o) => o.startsWith("play:Public Trust"));
    };
    expect(offered("Malkavian")).toBe(false);
    expect(offered("Brujah")).toBe(true);
    // The basic bleed costs nothing of its own: 1 blood covers the extra.
    expect(options(new VtesEngine(setup("Malkavian", 1), testRegistry))).toContain("bleed:V1");
  });

  it("her own bleeds pay it too", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { clan: "Malkavian", blood: 3 });
    asVampire(must(state, "V1"), tryphosa);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, resolved(state));
    expect(must(state, "V1").blood).toBe(2);
  });
});

describe("Into Thin Air (101001)", () => {
  /** Alice's V1 (capacity 8, obf) bleeds Bob; Bob's `blocker` blocks with
   *  2 intercept, so stealth is needed. */
  function blocked(level: "basic" | "superior", blocker: MinionState) {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { disciplines: { obf: level }, blood: 4, capacity: 8 });
    seat(state, "Alice").hand.push({ id: "ita", name: "Into Thin Air" }, { id: "lic", name: "Lost in Crowds" });
    seat(state, "Bob").minions.push(blocker);
    const plus2: PermanentInPlay = {
      card: { id: `${blocker.id}-x`, name: "test intercept" },
      locked: false,
      usedThisPhase: false,
      statics: { intercept: 2 },
      tags: [],
    };
    blocker.attached.push(plus2);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
      ["Bob", `block:${blocker.id}`],
    ]);
    return { state, engine };
  }
  const play = (engine: VtesEngine, level: string) =>
    options(engine).find((o) => o.startsWith(`play:Into Thin Air:${level}`));
  const settle = (state: GameState, engine: VtesEngine) =>
    drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
  const penalty = (engine: VtesEngine, id: string) =>
    options(engine).filter((o) => o === `penalty:intercept:${id}`);

  it("+1 stealth, and +2 at superior", () => {
    for (const [level, s] of [["basic", 1], ["superior", 2]] as const) {
      const { state, engine } = blocked(level, makeMinion("Y", "Bob", { capacity: 3 }));
      runTrace(engine, [["Alice", play(engine, level)!]]);
      settle(state, engine);
      expect(currentStealth(state, actionId(state)), level).toBe(s);
    }
  });

  it("Lost in Crowds can't be played on the same action", () => {
    const { state, engine } = blocked("basic", makeMinion("Y", "Bob", { capacity: 3 }));
    expect(options(engine).some((o) => o.startsWith("play:Lost in Crowds"))).toBe(true);
    runTrace(engine, [["Alice", play(engine, "basic")!]]);
    settle(state, engine);
    expect(options(engine).some((o) => o.startsWith("play:Lost in Crowds"))).toBe(false);
  });

  it("…and the other way round", () => {
    const { state, engine } = blocked("basic", makeMinion("Y", "Bob", { capacity: 3 }));
    runTrace(engine, [["Alice", options(engine).find((o) => o.startsWith("play:Lost in Crowds"))!]]);
    settle(state, engine);
    expect(options(engine).some((o) => o.startsWith("play:Into Thin Air"))).toBe(false);
  });

  it("isn't replaced until the unlock phase", () => {
    expect(testRegistry["Into Thin Air"]?.delayedReplace).toBe("unlock");
  });

  it("once: burn 1 blood to give a younger blocker -1 intercept", () => {
    const { state, engine } = blocked("basic", makeMinion("Y", "Bob", { capacity: 3 }));
    expect(penalty(engine, "Y")).toEqual([]); // not before the card is played
    runTrace(engine, [["Alice", play(engine, "basic")!]]);
    settle(state, engine);
    const id = actionId(state);
    expect(currentIntercept(state, id, "Y")).toBe(2);
    expect(penalty(engine, "Y")).toHaveLength(1);
    runTrace(engine, [["Alice", "penalty:intercept:Y"]]);
    expect(currentIntercept(state, id, "Y")).toBe(1);
    expect(must(state, "V1").blood).toBe(3);
    // Still short (stealth 1, intercept 1), but it was once this action.
    for (let i = 0; i < 20 && state.frames.some((f) => f.kind === "blockAttempt"); i++) {
      expect(penalty(engine, "Y")).toEqual([]);
      const dp = engine.decision()!;
      runTrace(engine, [[dp.seat, "pass"]]);
    }
  });

  it("also against an ally", () => {
    const { state, engine } = blocked("basic", makeAlly("A", "Bob", 2));
    runTrace(engine, [["Alice", play(engine, "basic")!]]);
    settle(state, engine);
    expect(penalty(engine, "A")).toHaveLength(1);
  });

  it("not against an older vampire, nor once the stealth already wins", () => {
    {
      const { state, engine } = blocked("basic", makeMinion("O", "Bob", { capacity: 9 }));
      runTrace(engine, [["Alice", play(engine, "basic")!]]);
      settle(state, engine);
      expect(penalty(engine, "O")).toEqual([]);
    }
    {
      const { state, engine } = blocked("superior", makeMinion("Y", "Bob", { capacity: 3 }));
      runTrace(engine, [["Alice", play(engine, "superior")!]]);
      settle(state, engine);
      // Drop the blocker's intercept to 1: stealth 2 already wins, so the
      // burn isn't needed and isn't offered (p. 26).
      must(state, "Y").attached.find((p) => p.card.name === "test intercept")!.statics = { intercept: 1 };
      expect(currentStealth(state, actionId(state))).toBe(2);
      expect(penalty(engine, "Y")).toEqual([]);
    }
  });

  it("not with no blood to burn", () => {
    const { state, engine } = blocked("basic", makeMinion("Y", "Bob", { capacity: 3 }));
    runTrace(engine, [["Alice", play(engine, "basic")!]]);
    settle(state, engine);
    must(state, "V1").blood = 0;
    expect(penalty(engine, "Y")).toEqual([]);
  });
});
