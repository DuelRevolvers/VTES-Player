/**
 * Commons wave 126 — going to torpor in combat (docs/commons-design.md §4):
 * Amaranth (100043), Undead Persistence (102060), Rötschreck (101654).
 *
 * Alice's V1 bleeds and Bob's M blocks in every combat here, so Alice is
 * the ACTING side, M the opposing minion, and it is Alice's turn — so only
 * Bob and Carol can play an out-of-turn master.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** One "do nothing" decision: pass, else a plain hand strike, else end a
 *  press, else the first option. */
function step(engine: VtesEngine): boolean {
  const dp = engine.decision();
  if (!dp) return false;
  const pick =
    dp.options.find((o) => o.id === "pass") ??
    dp.options.find((o) => o.id === "strike:hand") ??
    dp.options.find((o) => o.id === "press:end") ??
    dp.options[0]!;
  runTrace(engine, [[dp.seat, pick.id]]);
  return true;
}

/** Steps until `seat` is offered an option starting with `prefix`, then
 *  takes it. Fails the test if it never appears. */
function take(engine: VtesEngine, seat: string, prefix: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === seat ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[seat, hit.id]]);
      return;
    }
    step(engine);
  }
  throw new Error(`${seat} was never offered ${prefix}`);
}

/** `take`, then steps until that card has RESOLVED — a played card waits in
 *  its as-played window first. */
function play(engine: VtesEngine, state: GameState, seat: string, prefix: string): void {
  const before = state.eventLog.filter((e) => e.type === "CardResolved").length;
  take(engine, seat, prefix);
  for (let i = 0; i < 20; i++) {
    if (state.eventLog.filter((e) => e.type === "CardResolved").length > before) return;
    step(engine);
  }
  throw new Error(`${prefix} never resolved`);
}

/** Steps until `seat` decides in `window`. */
function walkToWindow(engine: VtesEngine, seat: string, window: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (dp.seat === seat && dp.window === window) return;
    step(engine);
  }
  throw new Error(`${seat} never reached ${window}`);
}

function inCombat(state: GameState): boolean {
  return state.frames.some((f) => f.kind === "combat");
}

function combat(state: GameState) {
  const cf = state.frames.find((f) => f.kind === "combat");
  if (!cf || cf.kind !== "combat") throw new Error("no combat frame");
  return cf;
}

/** Steps through the rest of the combat, recording every option offered
 *  on the way, and fails if it does not end. */
function finishCombat(engine: VtesEngine, state: GameState, limit = 80): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit && inCombat(state); i++) {
    seen.push(...optionIds(engine));
    step(engine);
  }
  expect(inCombat(state)).toBe(false);
  return seen;
}

/** Steps (offering nothing) until the combat frame exists. */
function toCombat(engine: VtesEngine, state: GameState): void {
  take(engine, "Alice", "bleed:");
  take(engine, "Bob", "block:M");
  for (let i = 0; i < 20 && !inCombat(state); i++) step(engine);
  expect(inCombat(state)).toBe(true);
}

function windowsSeen(engine: VtesEngine, state: GameState, limit = 80): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit && inCombat(state); i++) {
    const dp = engine.decision();
    if (!dp) break;
    seen.push(dp.window);
    step(engine);
  }
  return seen;
}

function perm(id: string, name: string, statics: PermanentInPlay["statics"]): PermanentInPlay {
  return { card: { id, name }, locked: false, usedThisPhase: false, statics, tags: [] };
}

function setup(): { state: GameState; v1: MinionState; m: MinionState } {
  const state = threeSeatGame();
  const v1 = state.seats[0]!.minions[0]!;
  const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
  for (const s of state.seats) s.hand = [];
  v1.strength = 1;
  v1.blood = 5;
  v1.capacity = 6;
  m.strength = 1;
  m.blood = 6;
  m.capacity = 6;
  return { state, v1, m };
}

const got = (state: GameState, type: string, minion?: string) =>
  state.eventLog.some(
    (e) => e.type === type && (minion === undefined || (e as { minion?: string }).minion === minion),
  );

describe("the going-to-torpor step", () => {
  it("asks nobody anything when no seat holds a card for it", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.blood = 1;
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    expect(windowsSeen(engine, state)).not.toContain("combat.goingToTorpor");
    expect(m.inTorpor).toBe(true);
  });
});

describe("Amaranth (100043)", () => {
  it("diablerizes the opposing vampire instead of its torpor, and the blood hunt follows", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.blood = 1;
    state.seats[0]!.hand.push({ id: "am1", name: "Amaranth" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    play(engine, state, "Alice", "play:Amaranth:basic:V1");
    expect(
      state.eventLog.some(
        (e) => e.type === "DiablerieCommitted" && e.diablerist === "V1" && e.victim === "M",
      ),
    ).toBe(true);
    expect(got(state, "WentToTorpor", "M")).toBe(false);
    expect(state.seats[1]!.minions.some((x) => x.id === "M")).toBe(false);
    // "Automatically and immediately conducted" (p. 35).
    expect(state.frames.some((f) => f.kind === "referendum")).toBe(true);
  });

  it("is not offered when both combatants are going to torpor", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.strength = 6;
    m.blood = 1;
    v1.blood = 1;
    state.seats[0]!.hand.push({ id: "am1", name: "Amaranth" });
    state.seats[1]!.hand.push({ id: "am2", name: "Amaranth" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    const seen = finishCombat(engine, state);
    expect(seen.some((id) => id.startsWith("play:Amaranth"))).toBe(false);
    expect(got(state, "DiablerieCommitted")).toBe(false);
  });

  it("is not offered to a vampire that cannot commit diablerie, nor to an ally", () => {
    for (const variant of ["barred", "ally"] as const) {
      const { state, v1, m } = setup();
      m.blood = 1;
      if (variant === "barred") {
        v1.strength = 3;
        v1.attached.push(perm("nd1", "No Diablerie", { cannotDiablerize: true }));
      } else {
        state.seats[0]!.minions[0] = makeAlly("A1", "Alice", 4, { strength: 3 });
      }
      state.seats[0]!.hand.push({ id: "am1", name: "Amaranth" });
      const engine = new VtesEngine(state, testRegistry);
      toCombat(engine, state);
      const seen = finishCombat(engine, state);
      expect(seen.some((id) => id.startsWith("play:Amaranth"))).toBe(false);
      expect(m.inTorpor).toBe(true);
    }
  });
});

describe("Undead Persistence (102060)", () => {
  it("NEGATIVE SPACE: the basic asks the shared gate, so a Discipline bar takes it away (0.12.26)", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.blood = 1;
    m.disciplines = { for: "basic" };
    state.seats[1]!.hand.push({ id: "up1", name: "Undead Persistence" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    walkToWindow(engine, "Bob", "combat.goingToTorpor");
    const offered = () =>
      optionIds(engine).some((id) => id.startsWith("play:Undead Persistence:basic:M"));
    expect(offered()).toBe(true); // the positive control
    // The frame field Concoction of Vitality writes; until 0.12.26 the
    // basic mode read Fortitude by itself and never saw it.
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("fixture: no action frame");
    af.disciplineCardsBarred = ["M"];
    expect(offered()).toBe(false);
  });

  it("keeps the vampire fighting with a press for this round, then sends it to torpor after combat", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.blood = 1;
    m.disciplines = { for: "basic" };
    state.seats[1]!.hand.push(
      { id: "up1", name: "Undead Persistence" },
      { id: "up2", name: "Undead Persistence" },
    );
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    play(engine, state, "Bob", "play:Undead Persistence:basic:M");
    expect(m.torporPending).toBeUndefined();
    expect(m.torporDeferred).toBe(true);
    expect(m.inTorpor).toBe(false);
    expect(combat(state).presses.opposing).toBe(1);
    // The press continues combat into round 2.
    take(engine, "Bob", "press:continue");
    const seen: string[] = [];
    const windows: string[] = [];
    for (let i = 0; i < 80 && inCombat(state); i++) {
      const dp = engine.decision()!;
      windows.push(dp.window);
      if (dp.window === "combat.press" && dp.seat === "Bob") seen.push(...optionIds(engine));
      seen.push(...optionIds(engine));
      step(engine);
    }
    expect(inCombat(state)).toBe(false);
    // Round 2: no second copy [LSJ 20030214], and the press did not carry
    // over [TOM 19960521].
    expect(seen.some((id) => id.startsWith("play:Undead Persistence:basic"))).toBe(false);
    expect(seen).not.toContain("press:continue");
    expect(windows).not.toContain("combat.goingToTorpor");
    // "This vampire is sent into torpor after combat."
    expect(m.torporDeferred).toBeUndefined();
    expect(m.inTorpor).toBe(true);
  });

  it("still makes its own strike after a first strike knocks it down", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.blood = 1;
    m.disciplines = { for: "basic" };
    state.seats[1]!.hand.push({ id: "up1", name: "Undead Persistence" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    combat(state).firstStrikeRound = { acting: true, opposing: false };
    play(engine, state, "Bob", "play:Undead Persistence:basic:M");
    finishCombat(engine, state);
    expect(state.eventLog.some((e) => e.type === "DamageInflicted" && e.minion === "V1")).toBe(true);
    expect(m.inTorpor).toBe(true);
  });

  it("ends combat after three rounds with no cards played, and a card played resets the count", () => {
    const run = (resetIn: number | null): number => {
      const { state, v1, m } = setup();
      v1.strength = 3;
      m.blood = 1;
      m.disciplines = { for: "basic" };
      v1.disciplines = { pot: "basic" };
      state.seats[1]!.hand.push({ id: "up1", name: "Undead Persistence" });
      if (resetIn !== null) state.seats[0]!.hand.push({ id: "bf1", name: "Brute Force" });
      const engine = new VtesEngine(state, testRegistry);
      toCombat(engine, state);
      combat(state).pressesCombat.opposing = 20;
      play(engine, state, "Bob", "play:Undead Persistence:basic:M");
      for (let i = 0; i < 400 && inCombat(state); i++) {
        const dp = engine.decision()!;
        const cf = combat(state);
        const pressOn = dp.options.find((o) => o.id === "press:continue");
        const brute = dp.options.find((o) => o.id.startsWith("play:Brute Force"));
        if (dp.seat === "Bob" && pressOn) runTrace(engine, [["Bob", pressOn.id]]);
        else if (brute && cf.round === resetIn) runTrace(engine, [[dp.seat, brute.id]]);
        else step(engine);
      }
      expect(inCombat(state)).toBe(false);
      expect(m.inTorpor).toBe(true);
      const ended = state.eventLog.filter((e) => e.type === "CombatEnded").pop();
      return (ended as unknown as { rounds: number }).rounds;
    };
    // Round 1 had Undead Persistence; rounds 2, 3 and 4 are quiet.
    expect(run(null)).toBe(4);
    // A card in round 3 starts the count again: 4, 5 and 6 are quiet.
    expect(run(3)).toBe(6);
  });

  it("can still be kept out of torpor by a Minor Boon when combat ends", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.blood = 1;
    m.disciplines = { for: "basic" };
    state.seats[1]!.hand.push({ id: "up1", name: "Undead Persistence" });
    state.seats[2]!.hand.push({ id: "mb1", name: "Minor Boon" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    play(engine, state, "Bob", "play:Undead Persistence:basic:M");
    play(engine, state, "Carol", "play:Minor Boon");
    expect(m.inTorpor).toBe(false);
    expect(m.torporPending).toBeUndefined();
    expect(m.attached.some((p) => p.card.name === "Minor Boon")).toBe(true);
  });

  it("superior prevents 2 damage, and only when there is damage to prevent", () => {
    const { state, v1, m } = setup();
    v1.strength = 3;
    m.disciplines = { for: "superior" };
    state.seats[1]!.hand.push({ id: "up1", name: "Undead Persistence" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    walkToWindow(engine, "Bob", "combat.beforeStrikes");
    expect(optionIds(engine).some((id) => id.startsWith("play:Undead Persistence"))).toBe(false);
    play(engine, state, "Bob", "play:Undead Persistence:superior:M");
    expect(
      state.eventLog.some((e) => e.type === "DamagePrevented" && e.minion === "M" && e.amount === 2),
    ).toBe(true);
  });
});

describe("Rötschreck (101654)", () => {
  /** Bob's M facing V1's aggravated hand strike (Dawn Operation's flag). */
  function aggravatedSetup() {
    const { state, v1, m } = setup();
    v1.strength = 2;
    state.seats[1]!.hand.push({ id: "rs1", name: "Rötschreck" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    combat(state).allDamageAggravated = true;
    return { state, v1, m, engine };
  }

  it("ends combat before any strike resolves; the vampire is locked, sent to torpor, and held through one unlock", () => {
    const { state, m, engine } = aggravatedSetup();
    walkToWindow(engine, "Bob", "combat.chooseStrike");
    // The "before" half: V1 has declared, M has not.
    play(engine, state, "Bob", "play:Rötschreck:-:M");
    expect(state.eventLog.some((e) => e.type === "DamageInflicted")).toBe(false);
    for (let i = 0; i < 20 && inCombat(state); i++) step(engine);
    expect(inCombat(state)).toBe(false);
    expect(m.locked).toBe(true);
    expect(m.inTorpor).toBe(true);
    const rs = m.attached.find((p) => p.card.name === "Rötschreck");
    expect(rs?.statics.bearerDoesNotUnlock).toBe(true);
    // Bob's next unlock phase: M stays locked and the card burns.
    const burned = () =>
      state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "rs1");
    for (let i = 0; i < 300 && !burned(); i++) step(engine);
    expect(burned()).toBe(true);
    expect(m.locked).toBe(true);
    expect(m.attached.some((p) => p.card.name === "Rötschreck")).toBe(false);
  });

  it("is not offered against a normal, a 0-damage, or an out-of-range strike", () => {
    for (const variant of ["normal", "zero", "long"] as const) {
      const { state, v1, m } = setup();
      // Both strikes, because Rötschreck answers either side's.
      v1.strength = variant === "zero" ? 0 : 2;
      if (variant === "zero") m.strength = 0;
      state.seats[1]!.hand.push({ id: "rs1", name: "Rötschreck" });
      state.seats[2]!.hand.push({ id: "rs2", name: "Rötschreck" });
      const engine = new VtesEngine(state, testRegistry);
      toCombat(engine, state);
      if (variant !== "normal") combat(state).allDamageAggravated = true;
      if (variant === "long") {
        walkToWindow(engine, "Alice", "combat.beforeStrikes");
        combat(state).range = "long";
      }
      const seen = finishCombat(engine, state);
      expect(seen.some((id) => id.startsWith("play:Rötschreck")), variant).toBe(false);
    }
  });

  it("is offered to the printed-aggravated hand strike too, and to any Methuselah after both strikes", () => {
    const { state, v1, m } = setup();
    v1.strength = 2;
    state.seats[2]!.hand.push({ id: "rs2", name: "Rötschreck" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    combat(state).handStrikesAggravatedCombat = { acting: true, opposing: false };
    // Carol, outside the combat, in the before-resolution step.
    take(engine, "Carol", "play:Rötschreck:-:M");
    finishCombat(engine, state);
    expect(state.eventLog.some((e) => e.type === "DamageInflicted")).toBe(false);
    expect(m.inTorpor).toBe(true);
    expect(m.attached.find((p) => p.card.name === "Rötschreck")).toBeDefined();
  });

  it("is still playable when the victim dodges", () => {
    const { state, v1, m } = setup();
    v1.strength = 2;
    state.seats[1]!.hand.push({ id: "rs1", name: "Rötschreck" });
    state.seats[2]!.hand.push({ id: "ws1", name: "Warning Sirens" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    combat(state).allDamageAggravated = true;
    play(engine, state, "Carol", "play:Warning Sirens:-:dodge:M");
    walkToWindow(engine, "Bob", "combat.chooseStrike");
    const dodge = engine.decision()!.options.find((o) => o.id.includes("dodge"));
    expect(dodge).toBeDefined();
    runTrace(engine, [["Bob", dodge!.id]]);
    play(engine, state, "Bob", "play:Rötschreck:-:M");
    finishCombat(engine, state);
    expect(m.inTorpor).toBe(true);
  });

  it("is not offered on a vampire frenzy cards cannot be used on, and Meditative Grove cancels it on a Salubri", () => {
    // Tranquility Shield's immunity, read off the combat frame.
    {
      const { state, engine } = aggravatedSetup();
      combat(state).frenzyImmune = { acting: false, opposing: true };
      const seen = finishCombat(engine, state);
      expect(seen.some((id) => id.startsWith("play:Rötschreck:-:M"))).toBe(false);
      // V1 is not shielded, and Dawn Operation makes M's strike aggravated.
      expect(seen.some((id) => id.startsWith("play:Rötschreck:-:V1"))).toBe(true);
    }
    // Meditative Grove: "cancel a frenzy card as it is played on a Salubri
    // you control". Carol plays it on Bob's Salubri; Bob locks the Grove.
    const { state, v1, m } = setup();
    v1.strength = 2;
    m.clan = "Salubri";
    state.seats[1]!.permanents.push({
      ...perm("mg1", "Meditative Grove", {}),
      tags: ["location", "huntingGround"],
    });
    state.seats[2]!.hand.push({ id: "rs2", name: "Rötschreck" });
    const engine = new VtesEngine(state, testRegistry);
    toCombat(engine, state);
    combat(state).allDamageAggravated = true;
    take(engine, "Carol", "play:Rötschreck:-:M");
    take(engine, "Bob", "ability:Meditative Grove:mg1:cancel");
    finishCombat(engine, state);
    // Cancelled: the combat went on and the strikes resolved — M is then
    // wounded by V1's aggravated strike itself, not by the card.
    expect(m.attached.some((p) => p.card.name === "Rötschreck")).toBe(false);
    expect(state.eventLog.some((e) => e.type === "DamageInflicted" && e.minion === "V1")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "DamageInflicted" && e.minion === "M")).toBe(true);
  });

  it("can be answered by a Minor Boon after the combat", () => {
    const { state, m, engine } = aggravatedSetup();
    state.seats[2]!.hand.push({ id: "mb1", name: "Minor Boon" });
    walkToWindow(engine, "Bob", "combat.chooseStrike");
    play(engine, state, "Bob", "play:Rötschreck:-:M");
    play(engine, state, "Carol", "play:Minor Boon");
    expect(m.inTorpor).toBe(false);
    // Still locked, and still held by the card.
    expect(m.locked).toBe(true);
    expect(m.attached.some((p) => p.card.name === "Rötschreck")).toBe(true);
  });

  it("sends nobody to torpor when a rematch starts with the vampire", () => {
    const { state, m, engine } = aggravatedSetup();
    walkToWindow(engine, "Bob", "combat.chooseStrike");
    play(engine, state, "Bob", "play:Rötschreck:-:M");
    combat(state).rematch = true;
    const before = state.eventLog.filter((e) => e.type === "CombatBegan").length;
    for (let i = 0; i < 20; i++) {
      if (state.eventLog.filter((e) => e.type === "CombatBegan").length > before) break;
      step(engine);
    }
    expect(state.eventLog.filter((e) => e.type === "CombatBegan").length).toBe(before + 1);
    expect(m.inTorpor).toBe(false);
    expect(m.torporPending).toBeUndefined();
    expect(m.attached.some((p) => p.card.name === "Rötschreck")).toBe(true);
  });

  it("sends nobody to torpor when Telepathic Tracking superior starts a new round instead (§14.17.17)", () => {
    const { state, m, engine } = aggravatedSetup();
    m.disciplines = { aus: "superior" };
    state.seats[1]!.hand.push({ id: "tt1", name: "Telepathic Tracking" });
    walkToWindow(engine, "Bob", "combat.chooseStrike");
    play(engine, state, "Bob", "play:Rötschreck:-:M");
    walkToWindow(engine, "Bob", "combat.endOfRound");
    const cf = combat(state);
    expect(cf.rotschreck).toBe("M");
    play(engine, state, "Bob", "play:Telepathic Tracking:superior:M");
    expect(cf.rotschreck).toBeNull();
    // Plain strikes from here, so only Rötschreck could send M to torpor.
    cf.allDamageAggravated = false;
    // Blocking locked M already; unlocked here, so a lock would show.
    m.locked = false;
    finishCombat(engine, state);
    expect(cf.round).toBe(2);
    expect(m.locked).toBe(false);
    expect(m.inTorpor).toBe(false);
    expect(m.torporPending).toBeUndefined();
    // The card stays on the vampire either way.
    expect(m.attached.some((p) => p.card.name === "Rötschreck")).toBe(true);
  });
});
