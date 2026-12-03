/**
 * Bundle B, wave 129 — blocks and the hunt
 * (docs/tremere-antitribu-design.md §7): Lucubratio (200877), Paul Cordwood
 * (201100), Concoction of Vitality (100394), Fast Reaction (100705) and
 * Strained Vitae Supply (101879).
 *
 * In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { ActionFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth } from "../../src/engine/index.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}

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

function equip(m: MinionState, id: string, name: string): void {
  const spec = cardSpecs.find((s) => s.name === name)!;
  m.attached.push({
    card: { id, name },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: spec.permanent?.statics ?? {},
    tags: spec.permanent?.tags ?? [],
  });
}

function ids(engine: VtesEngine): string[] {
  return (engine.decision()?.options ?? []).map((o) => o.id);
}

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

function take(engine: VtesEngine, who: string, prefix: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === who ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[who, hit.id]]);
      return;
    }
    step(engine);
  }
  throw new Error(`${who} was never offered ${prefix}`);
}

/** Step to the end of the action, recording every option offered on the way. */
function runOutAction(engine: VtesEngine, state: GameState, limit = 120): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit; i++) {
    if (!state.frames.some((f) => f.kind === "action")) break;
    const dp = engine.decision();
    if (!dp) break;
    seen.push(...dp.options.map((o) => `${dp.seat}|${o.id}`));
    step(engine);
  }
  return seen;
}

/** Step (passing) until `who` is offered an option starting with `prefix`. */
function untilAsked(engine: VtesEngine, who: string, prefix: string, limit = 40): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (dp.seat === who && dp.options.some((o) => o.id.startsWith(prefix))) return;
    step(engine);
  }
  throw new Error(`${who} was never offered ${prefix}`);
}

/** Step until a combat has begun, recording every option offered. */
function untilCombat(engine: VtesEngine, state: GameState, limit = 40): string[] {
  const seen: string[] = [];
  const combats = () => state.eventLog.filter((e) => e.type === "CombatBegan").length;
  const before = combats();
  for (let i = 0; i < limit && combats() === before; i++) {
    seen.push(...ids(engine));
    if (!step(engine)) break;
  }
  return seen;
}

function action(state: GameState): ActionFrame | undefined {
  return state.frames.find((f): f is ActionFrame => f.kind === "action");
}

// ---------------------------------------------------------------------------

describe("Lucubratio (200877) — discard an Auspex card instead of locking", () => {
  const LUC = "Lucubratio (G4)";
  const ASK = `choice:${LUC}:M:blockLockDiscard:`;

  function table(hand: Array<{ id: string; name: string }>) {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 4, capacity: 6 });
    Object.assign(find(state, "M"), { blood: 6, capacity: 10 });
    asVampire(find(state, "M"), LUC);
    seat(state, "Bob").hand = hand;
    seat(state, "Bob").library = [
      { id: "lib1", name: "Deflection" },
      { id: "lib2", name: "Deflection" },
    ];
    return state;
  }

  it("asks BEFORE the combat; discarding leaves him unlocked and is replaced (p. 7)", () => {
    const state = table([
      { id: "fr", name: "Fast Reaction" },
      { id: "d1", name: "Deflection" },
    ]);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    untilAsked(engine, "Bob", ASK);
    const opts = ids(engine);
    expect(opts).toContain(`${ASK}fr`);
    expect(opts).toContain(`${ASK}lock`);
    // NEGATIVE SPACE: a Dominate card does not require Auspex.
    expect(opts).not.toContain(`${ASK}d1`);
    // Asked before any step of the combat: the question sits above it.
    expect(state.frames.at(-1)?.kind).toBe("choice");
    expect(state.frames.at(-2)?.kind).toBe("combat");
    runTrace(engine, [["Bob", `${ASK}fr`]]);
    expect(find(state, "M").locked).toBe(false);
    expect(seat(state, "Bob").hand.map((c) => c.id).sort()).toEqual(["d1", "lib1"]);
    expect(seat(state, "Bob").ashHeap?.map((c) => c.id)).toContain("fr");
    runOutAction(engine, state);
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(true);
    expect(find(state, "M").locked).toBe(false);
  });

  it("declining locks him", () => {
    const state = table([{ id: "fr", name: "Fast Reaction" }]);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Bob", `${ASK}lock`);
    expect(find(state, "M").locked).toBe(true);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["fr"]);
  });

  it("NEGATIVE SPACE: no Auspex card in hand, no question — he locks", () => {
    const state = table([{ id: "d1", name: "Deflection" }]);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    const seen = untilCombat(engine, state);
    expect(seen.some((id) => id.includes(ASK))).toBe(false);
    expect(find(state, "M").locked).toBe(true);
  });

  it("once each turn: the second block of the turn locks him", () => {
    const state = table([
      { id: "fr", name: "Fast Reaction" },
      { id: "fr2", name: "Fast Reaction" },
    ]);
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 4, capacity: 6 }));
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Bob", `${ASK}fr`);
    runOutAction(engine, state);
    expect(find(state, "M").locked).toBe(false);
    take(engine, "Alice", "bleed:V2");
    take(engine, "Bob", "block:M");
    const seen = untilCombat(engine, state);
    expect(seen.some((id) => id.includes(ASK))).toBe(false);
    expect(find(state, "M").locked).toBe(true);
  });

  it("NEGATIVE SPACE: a locked Lucubratio is not offered a block (p. 26)", () => {
    const state = table([{ id: "fr", name: "Fast Reaction" }]);
    find(state, "M").locked = true;
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    const seen = runOutAction(engine, state);
    expect(seen).not.toContain("Bob|block:M");
  });

  it("Mirror Walk's 'lock the blocker anyway' asks him too (one lock helper)", () => {
    const state = table([{ id: "fr", name: "Fast Reaction" }]);
    Object.assign(find(state, "V1"), { disciplines: { tha: "superior" } });
    seat(state, "Alice").hand = [{ id: "mw", name: "Mirror Walk" }];
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Alice", "play:Mirror Walk:superior");
    take(engine, "Bob", `${ASK}fr`);
    expect(find(state, "M").locked).toBe(false);
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Paul Cordwood (201100) — a crypt card for +1 stealth or +1 intercept", () => {
  const PAUL = "Paul Cordwood (G4)";

  it("+1 stealth on his own bleed; the crypt card leaves the game; once each action", () => {
    const state = threeSeatGame();
    const v1 = asVampire(find(state, "V1"), PAUL);
    Object.assign(v1, { blood: 4, capacity: 8 });
    seat(state, "Alice").crypt = [makeMinion("c1", "Alice"), makeMinion("c2", "Alice")];
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    // NEGATIVE SPACE: no block attempt yet, so stealth is not needed (p. 26).
    expect(ids(engine).some((id) => id.includes(":cryptStealth"))).toBe(false);
    take(engine, "Bob", "block:W");
    take(engine, "Alice", `ability:${PAUL}:V1:cryptStealth`);
    expect(seat(state, "Alice").crypt.map((c) => c.id)).toEqual(["c2"]);
    expect(
      state.eventLog.some((e) => e.type === "CardRemovedFromGame" && e.cardId === "c1"),
    ).toBe(true);
    // The block now fails; M tries; Paul is not offered again this action.
    take(engine, "Bob", "block:M");
    expect(ids(engine).some((id) => id.includes(":cryptStealth"))).toBe(false);
    expect(seat(state, "Alice").crypt).toHaveLength(1);
  });

  it("NEGATIVE SPACE: an empty crypt pays for nothing", () => {
    const state = threeSeatGame();
    asVampire(find(state, "V1"), PAUL);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:W");
    expect(ids(engine).some((id) => id.includes(":cryptStealth"))).toBe(false);
  });

  it("+1 intercept when he blocks a hunt (+1 stealth), and the block lands", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 1, capacity: 5 });
    const m = asVampire(find(state, "M"), PAUL);
    Object.assign(m, { blood: 4, capacity: 8 });
    seat(state, "Bob").crypt = [makeMinion("bc1", "Bob")];
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "hunt:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Bob", `ability:${PAUL}:M:cryptIntercept`);
    expect(seat(state, "Bob").crypt).toHaveLength(0);
    runOutAction(engine, state);
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("Concoction of Vitality (100394)", () => {
  const USE = "ability:Concoction of Vitality:cv:unblockable";

  function table() {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 4, capacity: 6 });
    equip(find(state, "V1"), "cv", "Concoction of Vitality");
    seat(state, "Bob").minions.push(makeAlly("al", "Bob", 2, { name: "Ghoul" }));
    return state;
  }

  it("vampires cannot block, an ally can; the card burns", () => {
    const state = table();
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Alice", USE);
    expect(find(state, "V1").attached.some((p) => p.card.id === "cv")).toBe(false);
    const seen = runOutAction(engine, state);
    expect(seen).not.toContain("Bob|block:W");
    expect(seen).not.toContain("Bob|block:M");
    expect(seen).toContain("Bob|block:al");
  });

  it("the acting vampire cannot play a Discipline card for the rest of the action", () => {
    const state = table();
    seat(state, "Bob").minions = seat(state, "Bob").minions.filter((m) => m.id !== "al");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Alice", USE);
    const seen = runOutAction(engine, state);
    expect(seen.some((s) => s.startsWith("Alice|play:Conditioning"))).toBe(false);
  });

  it("CONTROL: without using it, Conditioning is offered", () => {
    const state = table();
    seat(state, "Bob").minions = seat(state, "Bob").minions.filter((m) => m.id !== "al");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    const seen = runOutAction(engine, state);
    expect(seen).toContain(`Alice|${USE}`);
    expect(seen.some((s) => s.startsWith("Alice|play:Conditioning"))).toBe(true);
  });

  it("NEGATIVE SPACE: an ally carrying it cannot use it ('the vampire with this card')", () => {
    const state = threeSeatGame();
    const ally = makeAlly("ga", "Alice", 3, { name: "Ghoul" });
    seat(state, "Alice").minions.push(ally);
    equip(ally, "cv", "Concoction of Vitality");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:ga");
    const seen = runOutAction(engine, state);
    expect(seen).not.toContain(`Alice|${USE}`);
  });
});

// ---------------------------------------------------------------------------

describe("Fast Reaction (100705) — a new combat after the block combat", () => {
  function table(level: "basic" | "superior" = "basic") {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 5, capacity: 6, strength: 1 });
    Object.assign(find(state, "M"), { blood: 5, capacity: 6, strength: 1 });
    Object.assign(find(state, "W"), { blood: 5, capacity: 6, strength: 1, disciplines: { aus: level } });
    seat(state, "Bob").hand = [{ id: "fr", name: "Fast Reaction" }];
    return state;
  }

  it("W fights the acting minion, which cannot strike in round 1", () => {
    const state = table();
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Bob", "play:Fast Reaction:basic:W");
    const seen = runOutAction(engine, state);
    expect(find(state, "W").locked).toBe(true);
    const combats = state.eventLog.filter((e) => e.type === "CombatBegan");
    expect(combats).toHaveLength(2);
    // The new combat: Alice is never asked for a strike (one round, basic).
    expect(seen).toContain("Bob|strike:hand");
    expect(seen).not.toContain("Alice|strike:hand");
    const begun = state.eventLog.findIndex(
      (e) => e.type === "CombatBegan" && (e.acting === "W" || e.opposing === "W"),
    );
    expect(begun).toBeGreaterThan(-1);
    const wDamage = state.eventLog
      .slice(begun)
      .filter((e) => e.type === "BloodBurned" && e.minion === "W")
      .reduce((n, e) => n + (e as { amount: number }).amount, 0);
    expect(wDamage).toBe(0);
    expect(find(state, "W").blood).toBe(5);
  });

  it("[AUS]: the reactor gets an optional press", () => {
    const state = table("superior");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Bob", "play:Fast Reaction:superior:W");
    take(engine, "Bob", "press:continue");
  });

  it("NEGATIVE SPACE: not to the blocker itself, nor to another seat", () => {
    const state = table();
    // The blocker does not lock (an Atonement-style exemption), so only the
    // card's "other than this vampire" can keep it off the list.
    find(state, "M").attached.push({
      card: { id: "nl", name: "No Lock" },
      locked: false,
      usedThisPhase: false,
      statics: { noLockForBlocking: {} },
      tags: [],
    });
    Object.assign(find(state, "M"), { disciplines: { aus: "basic" } });
    Object.assign(find(state, "N"), { disciplines: { aus: "basic" } });
    seat(state, "Carol").hand = [{ id: "fc", name: "Fast Reaction" }];
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    const seen = runOutAction(engine, state);
    expect(seen.some((s) => s.startsWith("Bob|play:Fast Reaction:basic:W"))).toBe(true);
    expect(seen.some((s) => s.startsWith("Bob|play:Fast Reaction:basic:M"))).toBe(false);
    expect(seen.some((s) => s.startsWith("Carol|play:Fast Reaction"))).toBe(false);
  });

  it("NEGATIVE SPACE: not when the acting minion went to torpor", () => {
    const state = table();
    Object.assign(find(state, "V1"), { blood: 1 });
    Object.assign(find(state, "M"), { strength: 2 });
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    const seen = runOutAction(engine, state);
    expect(find(state, "V1").inTorpor).toBe(true);
    expect(seen.some((s) => s.includes("play:Fast Reaction"))).toBe(false);
  });

  it("NEGATIVE SPACE: not while another combat is queued [RTR 20020501]", () => {
    const state = table();
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    for (let i = 0; i < 60 && action(state)?.step !== "afterBlockCombat"; i++) step(engine);
    expect(action(state)?.step).toBe("afterBlockCombat");
    action(state)!.queuedCombats.push({ a: "V1", b: "N" });
    for (let i = 0; i < 10 && engine.decision()?.seat !== "Bob"; i++) step(engine);
    expect(ids(engine).some((id) => id.startsWith("play:Fast Reaction"))).toBe(false);
  });

  it("Form of Mist's 'continue as if unblocked' is LOST when it is played [LSJ 19980109]", () => {
    const run = (react: boolean) => {
      const state = table();
      Object.assign(find(state, "V1"), { disciplines: { pro: "superior" } });
      seat(state, "Alice").hand = [{ id: "fm", name: "Form of Mist" }];
      const engine = new VtesEngine(state, testRegistry);
      take(engine, "Alice", "bleed:V1");
      take(engine, "Bob", "block:M");
      take(engine, "Alice", "play:Form of Mist:superior");
      if (react) take(engine, "Bob", "play:Fast Reaction:basic:W");
      runOutAction(engine, state);
      return state.eventLog.some((e) => e.type === "StealthModified" && e.source === "Form of Mist");
    };
    // CONTROL: nobody reacts, and the action continues.
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Strained Vitae Supply (101879)", () => {
  function inPlay(state: GameState, counters = 0): void {
    const spec = cardSpecs.find((s) => s.name === "Strained Vitae Supply")!;
    seat(state, "Alice").permanents.push({
      card: { id: "sv", name: "Strained Vitae Supply" },
      controller: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: spec.permanent!.statics,
      tags: spec.permanent!.tags ?? [],
      counters,
    });
  }

  function huntStealth(withCard: boolean): number {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 1, capacity: 5 });
    if (withCard) inPlay(state);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", "hunt:V1");
    return currentStealth(state, action(state)!.actionId);
  }

  it("the default hunt loses its +1 stealth (CONTROL: 1 without the card)", () => {
    expect(huntStealth(false)).toBe(1);
    expect(huntStealth(true)).toBe(0);
  });

  function bobsMasterPhase(state: GameState): void {
    state.frames = [
      {
        kind: "turn",
        seat: "Bob",
        phase: "master",
        turnNumber: 2,
        unlockDone: true,
        edgeDone: true,
        unlockAbilitiesDone: true,
        unlockOthersDone: [],
        transfersLeft: 0,
        masterActionsLeft: 1,
        trifleGained: false,
      },
    ];
  }

  it("another Methuselah pays 1 pool and a master phase action for a counter", () => {
    const state = threeSeatGame();
    inPlay(state);
    bobsMasterPhase(state);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Bob", "ability:Strained Vitae Supply:sv:counter");
    expect(seat(state, "Bob").pool).toBe(9);
    expect(seat(state, "Alice").permanents.find((p) => p.card.id === "sv")?.counters).toBe(1);
    // NEGATIVE SPACE: the master phase action is spent.
    expect(ids(engine)).not.toContain("ability:Strained Vitae Supply:sv:counter");
  });

  it("burns when its counters reach the Methuselahs in the game (3)", () => {
    const state = threeSeatGame();
    inPlay(state, 2);
    bobsMasterPhase(state);
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Bob", "ability:Strained Vitae Supply:sv:counter");
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "sv")).toBe(false);
  });

  it("an oust that drops the count to its counters burns it (owner ruling 2026-12-02)", () => {
    const state = threeSeatGame();
    inPlay(state, 2);
    const engine = new VtesEngine(state, testRegistry);
    (engine as unknown as { oustBatch(v: string[]): void }).oustBatch(["Carol"]);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "sv")).toBe(false);
  });

  it("CONTROL: one counter short, an oust leaves it in play", () => {
    const state = threeSeatGame();
    inPlay(state, 1);
    const engine = new VtesEngine(state, testRegistry);
    (engine as unknown as { oustBatch(v: string[]): void }).oustBatch(["Carol"]);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "sv")).toBe(true);
  });
});
