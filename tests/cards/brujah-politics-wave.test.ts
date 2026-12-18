/**
 * Bundle D, wave D4 — referendums and blood hunts
 * (docs/brujah-camarilla-design.md §9): Anathema (100060), Finding the Path
 * (100732) and Theo Bell, G2 (201362).
 *
 * In every fixture it is Alice's turn; her prey is Bob, Bob's is Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function inPlay(state: GameState, id: string): boolean {
  return state.seats.some((s) => s.minions.some((m) => m.id === id));
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** A card in play on `minion`, with the statics its handler declares. */
function attach(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  const p: PermanentInPlay = {
    card: { id, name },
    controller: must(state, minion).controller,
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
  };
  must(state, minion).attached.push(p);
  return p;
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

/** Announce the political action and pass every impulse up to the terms. */
function politicalTrace(prefix: string): Array<[string, string]> {
  return [
    ["Alice", prefix],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ];
}

function finish(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 40; i++) {
    if (!state.frames.some((f) => f.kind === "referendum")) return;
    const dp = engine.decision();
    if (!dp) return;
    engine.choose((dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
  }
}

// ---------------------------------------------------------------------------
// Anathema: the referendum
// ---------------------------------------------------------------------------

describe("Anathema (100060) — the referendum", () => {
  function game(title: MinionState["title"]): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { title, sect: "camarilla" });
    Object.assign(must(state, "M"), { inTorpor: true });
    seat(state, "Alice").hand.push({ id: "an", name: "Anathema" });
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("the terms are every READY vampire, the caller's own included", () => {
    const { engine } = game("prince");
    runTrace(engine, politicalTrace("play:Anathema"));
    const terms = ids(engine).filter((o) => o.startsWith("terms:"));
    expect(terms).toContain("terms:V1");
    expect(terms).toContain("terms:W");
    expect(terms).toContain("terms:N");
    expect(terms).not.toContain("terms:M"); // in torpor
  });

  it("attaches to the chosen vampire on a pass", () => {
    const { state, engine } = game("prince");
    runTrace(engine, [...politicalTrace("play:Anathema"), ["Alice", "terms:W"], ["Alice", "vote:V1:for"]]);
    finish(engine, state);
    const on = must(state, "W").attached.find((p) => p.card.name === "Anathema");
    expect(on?.statics.burnWhenEmptiedInCombat).toBe(true);
  });

  it("NEGATIVE SPACE: needs a prince or justicar to call it", () => {
    expect(game("primogen").engine.decision()!.options.some((o) => o.id.startsWith("play:Anathema"))).toBe(false);
    expect(game("justicar").engine.decision()!.options.some((o) => o.id.startsWith("play:Anathema"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Anathema: the trigger
// ---------------------------------------------------------------------------

describe("Anathema (100060) — blood reduced to 0 in combat", () => {
  /** Alice's V1 (strength `strength`) bleeds; Bob's M (`blood`, with
   *  `copies` Anathemas) blocks; both hand strike once. */
  function fight(blood: number, strength: number, copies = 1) {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8, strength });
    Object.assign(must(state, "M"), { disciplines: {}, blood, capacity: 6, strength: 1 });
    for (let i = 0; i < copies; i++) attach(state, "M", `an${i}`, "Anathema");
    const engine = new VtesEngine(state, testRegistry);
    const alicePool = seat(state, "Alice").pool;
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, () => ids(engine).includes("block:M"));
    runTrace(engine, [["Bob", "block:M"]]);
    drive(engine, () => engine.decision()?.window === "combat.chooseStrike");
    const cf = state.frames.find((f) => f.kind === "combat");
    if (cf?.kind === "combat") cf.range = "close";
    runTrace(engine, [["Alice", "strike:hand"]]);
    drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "combat.chooseStrike");
    runTrace(engine, [["Bob", "strike:hand"]]);
    drive(engine, () => state.eventLog.some((e) => e.type === "CombatEnded"));
    return { state, gained: seat(state, "Alice").pool - alicePool };
  }

  it("damage to 0 blood burns the vampire; the opposing minion's controller gains its capacity", () => {
    const { state, gained } = fight(1, 1);
    expect(inPlay(state, "M")).toBe(false);
    expect(gained).toBe(6);
  });
  it("sent to torpor by the same damage, it is still burned", () => {
    const { state, gained } = fight(1, 3);
    expect(inPlay(state, "M")).toBe(false);
    expect(gained).toBe(6);
  });
  it("two Anathemas pay once [LSJ 20021117]", () => {
    expect(fight(1, 1, 2).gained).toBe(6);
  });
  it("NEGATIVE SPACE: entering combat with 0 blood isn't a loss [RTR 19980623]", () => {
    const { state, gained } = fight(0, 1);
    expect(inPlay(state, "M")).toBe(true);
    expect(must(state, "M").inTorpor).toBe(true);
    expect(gained).toBe(0);
  });
  it("NEGATIVE SPACE: blood reduced but not to 0 does nothing", () => {
    const { state, gained } = fight(3, 1);
    expect(must(state, "M").blood).toBe(2);
    expect(gained).toBe(0);
  });
  it("without Anathema the emptied vampire stays in play — the control", () => {
    const { state, gained } = fight(1, 1, 0);
    expect(must(state, "M").blood).toBe(0);
    expect(gained).toBe(0);
  });
  it("NEGATIVE SPACE: blood lost outside combat doesn't trigger it", () => {
    const state = threeSeatGame();
    must(state, "M").blood = 1;
    attach(state, "M", "an0", "Anathema");
    const engine = new VtesEngine(state, testRegistry);
    engine.emit({ type: "BloodBurned", minion: "M", amount: 1 });
    engine.decision();
    expect(inPlay(state, "M")).toBe(true);
    expect(must(state, "M").emptiedInCombatFor).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Finding the Path
// ---------------------------------------------------------------------------

describe("Finding the Path (100732)", () => {
  function game(): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "fp", name: "Finding the Path" });
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("with 3 Methuselahs, the terms are every set of 2 or 3 — never 1", () => {
    const { engine } = game();
    runTrace(engine, politicalTrace("play:Finding the Path"));
    const terms = ids(engine).filter((o) => o.startsWith("terms:")).sort();
    expect(terms).toEqual(["terms:Alice,Bob", "terms:Alice,Bob,Carol", "terms:Alice,Carol", "terms:Bob,Carol"]);
  });

  it("an ousted Methuselah isn't in the game: with 2 standing, 1 is enough", () => {
    const { state, engine } = game();
    seat(state, "Carol").ousted = true;
    seat(state, "Carol").minions = [];
    runTrace(engine, [
      ["Alice", "play:Finding the Path"],
      ["Alice", "pass"], ["Bob", "pass"],
      ["Alice", "pass"], ["Bob", "pass"],
      ["Alice", "pass"], ["Bob", "pass"],
      ["Alice", "pass"], ["Bob", "pass"],
    ]);
    const terms = ids(engine).filter((o) => o.startsWith("terms:")).sort();
    expect(terms).toEqual(["terms:Alice", "terms:Alice,Bob", "terms:Bob"]);
  });

  it("on a pass, each chosen Methuselah burns 1 pool and each other gains 1", () => {
    const { state, engine } = game();
    const before = state.seats.map((s) => s.pool);
    runTrace(engine, [...politicalTrace("play:Finding the Path"), ["Alice", "terms:Bob,Carol"], ["Alice", "vote:caller:for"]]);
    finish(engine, state);
    expect(state.seats.map((s, i) => s.pool - before[i]!)).toEqual([1, -1, -1]);
  });

  it("choosing everyone burns 1 from each, and nobody gains", () => {
    const { state, engine } = game();
    const before = state.seats.map((s) => s.pool);
    runTrace(engine, [
      ...politicalTrace("play:Finding the Path"),
      ["Alice", "terms:Alice,Bob,Carol"],
      ["Alice", "vote:caller:for"],
    ]);
    finish(engine, state);
    expect(state.seats.map((s, i) => s.pool - before[i]!)).toEqual([-1, -1, -1]);
  });
});

// ---------------------------------------------------------------------------
// Theo Bell (G2)
// ---------------------------------------------------------------------------

describe("Theo Bell, G2 (201362)", () => {
  it("may enter combat with a ready minion of another Methuselah, not his own side's or one in torpor", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Theo Bell (G2)");
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice"));
    must(state, "M").inTorpor = true;
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, () => ids(engine).some((o) => o.startsWith("act:Theo Bell (G2)")), 30);
    const targets = ids(engine)
      .filter((o) => o.startsWith("act:Theo Bell (G2)"))
      .map((o) => o.split(":").pop()!)
      .sort();
    expect(targets).toEqual(["N", "W"]);
  });

  /** V1 (Theo, or plain) diablerizes Bob's W in torpor; `title` on Alice's
   *  V2. Whether the blood hunt was called. */
  function huntCalled(opts: { theo?: boolean; title?: MinionState["title"]; v2InTorpor?: boolean }): boolean {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { blood: 4, sect: "camarilla" });
    if (opts.theo !== false) asVampire(must(state, "V1"), "Theo Bell (G2)");
    seat(state, "Alice").minions.push(
      makeMinion("V2", "Alice", { title: opts.title ?? null, inTorpor: opts.v2InTorpor ?? false }),
    );
    Object.assign(must(state, "W"), { inTorpor: true, blood: 1 });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "diablerize:V1:W"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(state.eventLog.some((e) => e.type === "DiablerieCommitted")).toBe(true);
    return state.frames.some((f) => f.kind === "referendum") || state.eventLog.some((e) => e.type === "BloodHuntCalled");
  }

  it("no blood hunt while his controller controls a ready prince or justicar", () => {
    expect(huntCalled({ title: "prince" })).toBe(false);
    expect(huntCalled({ title: "justicar" })).toBe(false);
  });
  it("NEGATIVE SPACE: a primogen doesn't shield him, nor a prince in torpor", () => {
    expect(huntCalled({ title: "primogen" })).toBe(true);
    expect(huntCalled({ title: "prince", v2InTorpor: true })).toBe(true);
  });
  it("a plain vampire beside a prince is hunted — the control", () => {
    expect(huntCalled({ theo: false, title: "prince" })).toBe(true);
  });
});
