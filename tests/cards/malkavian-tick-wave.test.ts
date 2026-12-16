/**
 * Bundle F, wave F7a — cards that tick (docs/malkavian-design.md §7):
 * The Haunting (100894), Cooler (100422), Palatial Estate (101345) and
 * Catacombs (100306).
 *
 * In every fixture Alice's prey is Bob, and Carol is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { currentStealth, VtesEngine } from "../../src/engine/index.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { makeAlly, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import supported from "../../config/supported.json";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function options(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function actionId(state: GameState): string {
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  if (!af || af.kind !== "action") throw new Error("no action frame");
  return af.actionId;
}
/** A card in play on `m`, with the statics its spec prints. */
function onMinion(
  m: MinionState,
  id: string,
  name: string,
  over: Partial<PermanentInPlay> = {},
): PermanentInPlay {
  const spec = cardSpecs.find((s) => s.name === name);
  if (!spec?.permanent) throw new Error(`no permanent spec for ${name}`);
  const p: PermanentInPlay = {
    card: { id, name },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: spec.permanent.statics ?? {},
    tags: [...(spec.permanent.tags ?? []), name],
    ...over,
  };
  m.attached.push(p);
  return p;
}
function phase(state: GameState, who: string, p: "unlock" | "master" | "minion"): void {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.seat = who;
  tf.phase = p;
  if (p === "unlock") {
    tf.unlockDone = false;
    tf.unlockAbilitiesDone = false;
  }
  if (p === "master") tf.masterActionsLeft = 1;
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
const announced = (state: GameState) => () => state.frames.some((f) => f.kind === "action");
const resolved = (state: GameState) => () =>
  state.eventLog.some((e) => e.type === "ActionResolved");

describe("F7a admission", () => {
  it("all four are supported; Learjet waits for F7b", () => {
    const s = supported as Record<string, boolean>;
    for (const id of [100894, 100422, 101345, 100306]) expect(s[String(id)]).toBe(true);
    expect(s["101080"]).not.toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("The Haunting (100894)", () => {
  function table(level: "basic" | "superior"): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { disciplines: { dem: level }, blood: 4 });
    seat(state, "Alice").hand.push({ id: "h1", name: "The Haunting" });
    return state;
  }
  const plays = (engine: VtesEngine) => options(engine).filter((i) => i.startsWith("play:The Haunting"));
  const onTarget = (ids: string[], t: string) => ids.filter((i) => i.split(":").includes(t));

  it("goes on any minion — rivals' and your own — and needs Dementation", () => {
    const state = table("basic");
    const ids = plays(new VtesEngine(state, testRegistry));
    for (const t of ["W", "M", "N", "V1"]) expect(onTarget(ids, t).length).toBeGreaterThan(0);
    // Negative control: no Dementation, no play.
    const bare = table("basic");
    Object.assign(must(bare, "V1"), { disciplines: { dom: "basic" } });
    expect(plays(new VtesEngine(bare, testRegistry))).toEqual([]);
  });

  it("basic: on success it sits on the target; it is not +1 stealth", () => {
    const state = table("basic");
    const engine = new VtesEngine(state, testRegistry);
    const id = onTarget(plays(engine), "W")[0]!;
    runTrace(engine, [["Alice", id]]);
    drive(engine, announced(state));
    expect(currentStealth(state, actionId(state))).toBe(0);
    drive(engine, resolved(state));
    const h = must(state, "W").attached.find((p) => p.card.name === "The Haunting");
    expect(h?.statics.unlockBurnLife).toBe(1);
    expect(h?.controller ?? "Alice").toBe("Alice");
  });

  it("superior: +1 stealth action", () => {
    const state = table("superior");
    const engine = new VtesEngine(state, testRegistry);
    const sup = onTarget(plays(engine), "W").filter((i) => i.includes(":superior:"));
    expect(sup.length).toBe(1);
    runTrace(engine, [["Alice", sup[0]!]]);
    drive(engine, announced(state));
    expect(currentStealth(state, actionId(state))).toBe(1);
  });

  it("only one per minion", () => {
    const state = table("basic");
    onMinion(must(state, "W"), "h0", "The Haunting", { statics: { unlockBurnLife: 1 } });
    const ids = plays(new VtesEngine(state, testRegistry));
    expect(onTarget(ids, "W")).toEqual([]);
    expect(onTarget(ids, "M").length).toBeGreaterThan(0);
  });

  it("the attached minion burns 1 blood in ITS controller's unlock phase, not another's", () => {
    const state = table("basic");
    onMinion(must(state, "W"), "h0", "The Haunting", {
      controller: "Alice",
      owner: "Alice",
      statics: { unlockBurnLife: 1 },
    });
    // Alice's unlock phase: W is Bob's, so nothing.
    phase(state, "Alice", "unlock");
    let engine = new VtesEngine(state, testRegistry);
    engine.decision();
    expect(must(state, "W").blood).toBe(3);
    // Bob's unlock phase: W burns 1.
    phase(state, "Bob", "unlock");
    engine = new VtesEngine(state, testRegistry);
    engine.decision();
    expect(must(state, "W").blood).toBe(2);
    expect(must(state, "M").blood).toBe(2); // the one beside it is untouched
  });

  it("an ally burns life, and leaves play at 0", () => {
    const state = table("basic");
    const ally = makeAlly("A1", "Bob", 1);
    seat(state, "Bob").minions.push(ally);
    onMinion(ally, "h0", "The Haunting", { controller: "Alice", statics: { unlockBurnLife: 1 } });
    phase(state, "Bob", "unlock");
    new VtesEngine(state, testRegistry).decision();
    expect(seat(state, "Bob").minions.some((m) => m.id === "A1")).toBe(false);
  });

  it("any minion can burn it as an action, the bearer included", () => {
    const state = threeSeatGame();
    onMinion(must(state, "W"), "h0", "The Haunting", { controller: "Alice", statics: { unlockBurnLife: 1 } });
    phase(state, "Bob", "minion");
    const engine = new VtesEngine(state, testRegistry);
    const acts = options(engine).filter((i) => i.includes("The Haunting"));
    expect(acts.some((i) => i.split(":").includes("W"))).toBe(true);
    expect(acts.some((i) => i.split(":").includes("M"))).toBe(true);
    runTrace(engine, [["Bob", acts.find((i) => i.split(":").includes("M"))!]]);
    drive(engine, resolved(state));
    expect(must(state, "W").attached.some((p) => p.card.name === "The Haunting")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Cooler (100422)", () => {
  it("is played with 4 blood counters on it", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { blood: 3 });
    seat(state, "Alice").hand.push({ id: "co", name: "Cooler" });
    const engine = new VtesEngine(state, testRegistry);
    const play = options(engine).find((i) => i.startsWith("play:Cooler"));
    expect(play).toBeDefined();
    runTrace(engine, [["Alice", play!]]);
    drive(engine, resolved(state));
    const c = must(state, "V1").attached.find((p) => p.card.name === "Cooler");
    expect(c?.counters).toBe(4);
    expect(seat(state, "Alice").pool).toBe(9); // its 1-pool cost
  });

  function cooled(counters: number): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { blood: 1, capacity: 5 });
    onMinion(must(state, "V1"), "co", "Cooler", { counters });
    return state;
  }
  const coolerIds = (engine: VtesEngine) => options(engine).filter((i) => i.startsWith("ability:Cooler"));

  it("your unlock phase: you MAY move 1 blood to the bearer, once", () => {
    const state = cooled(4);
    phase(state, "Alice", "unlock");
    const engine = new VtesEngine(state, testRegistry);
    const ids = coolerIds(engine);
    expect(ids).toEqual(["ability:Cooler:co:store:0"]);
    // Optional: passing is there too.
    expect(options(engine)).toContain("pass");
    engine.choose(ids[0]!);
    expect(must(state, "V1").blood).toBe(2);
    expect(must(state, "V1").attached.find((p) => p.card.name === "Cooler")?.counters).toBe(3);
    expect(coolerIds(engine)).toEqual([]); // once per phase
  });

  it("not in another phase, not on another's unlock, not to a vampire in torpor or at capacity", () => {
    let state = cooled(4);
    phase(state, "Alice", "master");
    expect(coolerIds(new VtesEngine(state, testRegistry))).toEqual([]);

    state = cooled(4);
    phase(state, "Bob", "unlock");
    expect(coolerIds(new VtesEngine(state, testRegistry))).toEqual([]);

    state = cooled(4);
    must(state, "V1").inTorpor = true;
    phase(state, "Alice", "unlock");
    expect(coolerIds(new VtesEngine(state, testRegistry))).toEqual([]);

    state = cooled(4);
    must(state, "V1").blood = 5;
    phase(state, "Alice", "unlock");
    expect(coolerIds(new VtesEngine(state, testRegistry))).toEqual([]);
  });

  it("burns when its last counter leaves", () => {
    const state = cooled(1);
    phase(state, "Alice", "unlock");
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("ability:Cooler:co:store:0");
    expect(must(state, "V1").blood).toBe(2);
    expect(must(state, "V1").attached.some((p) => p.card.name === "Cooler")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Palatial Estate (101345)", () => {
  function estate(): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { blood: 1, capacity: 5 });
    onMinion(must(state, "V1"), "pe", "Palatial Estate");
    return state;
  }

  it("your master phase: the bearer gains 1 blood, without being asked", () => {
    const state = estate();
    phase(state, "Alice", "unlock");
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, () => {
      const tf = state.frames[0]!;
      return tf.kind === "turn" && tf.phase === "master";
    });
    expect(must(state, "V1").blood).toBe(2);
    expect(options(engine).some((i) => i.includes("Palatial Estate"))).toBe(false);
  });

  it("not in another Methuselah's master phase, and never past capacity", () => {
    const state = estate();
    phase(state, "Bob", "unlock");
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, () => {
      const tf = state.frames[0]!;
      return tf.kind === "turn" && tf.seat === "Bob" && tf.phase === "master";
    });
    expect(must(state, "V1").blood).toBe(1);

    const full = estate();
    must(full, "V1").blood = 5;
    phase(full, "Alice", "unlock");
    const e2 = new VtesEngine(full, testRegistry);
    drive(e2, () => {
      const tf = full.frames[0]!;
      return tf.kind === "turn" && tf.phase === "master";
    });
    expect(must(full, "V1").blood).toBe(5);
  });

  it("is a location, not equipment, in play; it is unique", () => {
    const spec = cardSpecs.find((s) => s.name === "Palatial Estate")!;
    expect(spec.permanent?.tags).toContain("location");
    expect(spec.permanent?.notEquipment).toBe(true);
    expect(spec.unique).toBe(true);
    const state = estate();
    seat(state, "Alice").hand.push({ id: "pe2", name: "Palatial Estate" });
    Object.assign(must(state, "V1"), { blood: 4 });
    const ids = options(new VtesEngine(state, testRegistry));
    expect(ids.some((i) => i.startsWith("play:Palatial Estate"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Catacombs (100306)", () => {
  function crypt(withCatacombs: boolean): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { blood: 1 });
    const torpid = Object.assign(must(state, "W"), { inTorpor: true, blood: 0 });
    void torpid;
    if (withCatacombs) onMinion(must(state, "V1"), "cc", "Catacombs");
    return state;
  }
  const rescues = (engine: VtesEngine) => options(engine).filter((i) => i.startsWith("rescue:V1:W:"));

  it("the rescue costs 1 less blood: a 1-blood vampire can rescue alone", () => {
    expect(rescues(new VtesEngine(crypt(false), testRegistry))).toEqual([]);
    const state = crypt(true);
    const engine = new VtesEngine(state, testRegistry);
    const ids = rescues(engine);
    expect(ids).toContain("rescue:V1:W:2");
    runTrace(engine, [["Alice", "rescue:V1:W:2"]]);
    expect(currentStealth(state, actionId(state))).toBe(1);
    drive(engine, resolved(state));
    expect(must(state, "V1").blood).toBe(0);
    expect(must(state, "W").inTorpor).toBe(false);
  });

  it("the +1 stealth is for rescues only: a bleed has none", () => {
    const state = crypt(true);
    must(state, "V1").blood = 3;
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(currentStealth(state, actionId(state))).toBe(0);
  });
});
