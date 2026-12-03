/**
 * Bundle B, wave 130 — before range, and the Black Hand
 * (docs/tremere-antitribu-design.md §8): Alejandro Aguirre (200044), Aura
 * Reading (100113), Meat Hook (101191), Selena (201261) and Mosfair
 * (201013).
 *
 * In every fixture it is Alice's turn; her prey is Bob. The combat is
 * Alice's V1 bleeding Bob and Bob's M blocking, unless a test says
 * otherwise; Carol's N is outside it.
 */

import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, handSizeOf, openHandsFor } from "../../src/engine/index.ts";
import { makeAlly, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import registry from "../../src/cards/registry.json";

function find(state: GameState, id: string): MinionState | undefined {
  return state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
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

function hook(id: string, controller: string): PermanentInPlay {
  return {
    card: { id, name: "Meat Hook" },
    controller,
    owner: controller,
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["weapon", "melee"],
  };
}

function allyInPlay(state: GameState, s: string, id: string, name: string, life: number): MinionState {
  const stats = testRegistry[name]?.allyEntry?.(null);
  const self: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: stats?.statics ?? {},
    tags: stats?.tags ?? [],
  };
  const m = makeAlly(id, s, life, { name, attached: [self], strength: stats?.strength ?? 0 });
  seat(state, s).minions.push(m);
  return m;
}

function ids(engine: VtesEngine): string[] {
  return (engine.decision()?.options ?? []).map((o) => o.id);
}

/** One "do nothing" decision: pass, a hand strike, or ending combat. */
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

/** Steps until `seat` is offered an option starting with `prefix`; takes it. */
function take(engine: VtesEngine, s: string, prefix: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === s ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[s, hit.id]]);
      return;
    }
    step(engine);
  }
  throw new Error(`${s} was never offered ${prefix}`);
}

/** Every option offered to anyone until the combat is over, by window. */
function walkCombat(engine: VtesEngine, state: GameState): Array<{ seat: string; window: string; id: string }> {
  const seen: Array<{ seat: string; window: string; id: string }> = [];
  for (let i = 0; i < 120; i++) {
    if (!state.frames.some((f) => f.kind === "combat")) break;
    const dp = engine.decision();
    if (!dp) break;
    for (const o of dp.options) seen.push({ seat: dp.seat, window: dp.window, id: o.id });
    step(engine);
  }
  return seen;
}

function combat(state: GameState): CombatFrame | null {
  const cf = state.frames.find((f) => f.kind === "combat");
  return cf && cf.kind === "combat" ? cf : null;
}

/** Steps until the combat frame exists (the block has resolved). */
function intoCombat(engine: VtesEngine, state: GameState): CombatFrame {
  for (let i = 0; i < 40 && !combat(state); i++) step(engine);
  const cf = combat(state);
  if (!cf) throw new Error("no combat");
  return cf;
}

/** Steps until the combat reaches `stepName` (round `round`). */
function toStep(engine: VtesEngine, state: GameState, stepName: string, round = 1): CombatFrame {
  for (let i = 0; i < 80; i++) {
    const cf = combat(state);
    if (cf && cf.step === stepName && cf.round === round) return cf;
    if (!step(engine)) break;
  }
  throw new Error(`combat never reached ${stepName} in round ${round}`);
}

/** Steps until no card is waiting in its as-played period (p. 7). */
function resolvePlays(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 20 && state.frames.some((f) => f.kind === "cardPlay"); i++) step(engine);
}

/** Alice's V1 bleeds Bob; Bob's M blocks. */
function bleedAndBlock(state: GameState): VtesEngine {
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", "bleed:V1"]]);
  take(engine, "Bob", "block:M");
  return engine;
}

function damageTo(state: GameState, minion: string) {
  return state.eventLog.flatMap((e) =>
    e.type === "DamageInflicted" && e.minion === minion ? [e] : [],
  );
}

// ---------------------------------------------------------------------------

describe("Alejandro Aguirre (200044) — lock to damage each combatant", () => {
  const ALEJANDRO = "Alejandro Aguirre (G3)";

  it("in a combat between two OTHER seats: he locks, each combatant takes 1 unpreventable damage", () => {
    const state = threeSeatGame();
    const n = asVampire(find(state, "N")!, ALEJANDRO);
    const engine = bleedAndBlock(state);
    intoCombat(engine, state);
    take(engine, "Carol", `ability:${ALEJANDRO}:N:damage`);
    expect(n.locked).toBe(true);
    // His damage, on each combatant, resolved on the spot: nobody was asked
    // to prevent it and nothing is left in the queue.
    const v1 = damageTo(state, "V1");
    const m = damageTo(state, "M");
    expect(v1.map((e) => [e.amount, e.source])).toEqual([[1, "N"]]);
    expect(m.map((e) => [e.amount, e.source])).toEqual([[1, "N"]]);
    expect(combat(state)!.pendingDamage).toEqual([]);
    expect(find(state, "V1")!.blood).toBe(1);
    expect(find(state, "M")!.blood).toBe(1);
  });

  it("is offered in a combat his own controller's minion is in", () => {
    const state = threeSeatGame();
    asVampire(find(state, "W")!, ALEJANDRO);
    const engine = bleedAndBlock(state);
    intoCombat(engine, state);
    take(engine, "Bob", `ability:${ALEJANDRO}:W:damage`);
    expect(damageTo(state, "M").map((e) => e.source)).toEqual(["W"]);
  });

  it("is offered only before range, and never in his own combat, locked or in torpor", () => {
    const offered = (setup: (s: GameState) => void): Array<{ window: string }> => {
      const state = threeSeatGame();
      setup(state);
      const engine = bleedAndBlock(state);
      intoCombat(engine, state);
      return walkCombat(engine, state).filter((o) => o.id.startsWith(`ability:${ALEJANDRO}`));
    };
    // Positive control: free, and only ever in the before-range window.
    const free = offered((s) => asVampire(find(s, "N")!, ALEJANDRO));
    expect(free.length).toBeGreaterThan(0);
    expect(free.every((o) => o.window === "combat.beforeRange")).toBe(true);
    // In his own combat (he is the acting vampire).
    expect(offered((s) => asVampire(find(s, "V1")!, ALEJANDRO))).toEqual([]);
    // Locked.
    expect(
      offered((s) => {
        asVampire(find(s, "N")!, ALEJANDRO).locked = true;
      }),
    ).toEqual([]);
    // In torpor: not ready.
    expect(
      offered((s) => {
        asVampire(find(s, "N")!, ALEJANDRO).inTorpor = true;
      }),
    ).toEqual([]);
  });

  it("Nephandus does not reduce his damage — Alejandro is not the opposing minion", () => {
    const state = threeSeatGame();
    asVampire(find(state, "N")!, ALEJANDRO);
    const neph = allyInPlay(state, "Alice", "nf", "Nephandus", 2);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `bleed:${neph.id}`]]);
    take(engine, "Bob", "block:M");
    intoCombat(engine, state);
    take(engine, "Carol", `ability:${ALEJANDRO}:N:damage`);
    expect(damageTo(state, "nf").map((e) => e.amount)).toEqual([1]);
    expect(find(state, "nf")!.blood).toBe(1);
  });
});

describe("Aura Reading (100113)", () => {
  function auraGame(alice: string[], bob: string[] = []) {
    const state = threeSeatGame();
    find(state, "V1")!.disciplines = { aus: "superior" };
    find(state, "M")!.disciplines = { aus: "superior" };
    seat(state, "Alice").hand = alice.map((id) => ({ id, name: "Aura Reading" }));
    seat(state, "Bob").hand = bob.map((id) => ({ id, name: "Aura Reading" }));
    // A library to draw up from when the hand size grows (p. 7).
    seat(state, "Alice").library = ["l1", "l2", "l3", "l4", "l5"].map((id) => ({ id, name: "Dodge" }));
    const engine = bleedAndBlock(state);
    intoCombat(engine, state);
    return { state, engine };
  }

  it("basic: the opposing minion's controller plays with an open hand for the rest of combat, to the whole table", () => {
    const { state, engine } = auraGame(["ar1"]);
    expect(openHandsFor(state, "Carol")).not.toContain("Bob");
    take(engine, "Alice", "play:Aura Reading:basic:V1:ar1");
    resolvePlays(engine, state);
    expect(combat(state)).not.toBeNull();
    expect(openHandsFor(state, "Carol")).toContain("Bob");
    expect(openHandsFor(state, "Alice")).toContain("Bob");
    // Not the player's own hand.
    expect(openHandsFor(state, "Bob")).not.toContain("Alice");
    walkCombat(engine, state);
    expect(combat(state)).toBeNull();
    expect(openHandsFor(state, "Carol")).not.toContain("Bob");
  });

  it("superior: +2 hand size during the combat, and back after it", () => {
    const { state, engine } = auraGame(["ar1"]);
    const before = handSizeOf(state, "Alice");
    take(engine, "Alice", "play:Aura Reading:superior:V1:ar1");
    resolvePlays(engine, state);
    expect(combat(state)).not.toBeNull();
    expect(handSizeOf(state, "Alice")).toBe(before + 2);
    walkCombat(engine, state);
    expect(combat(state)).toBeNull();
    expect(handSizeOf(state, "Alice")).toBe(before);
  });

  it("is played before range only", () => {
    const { state, engine } = auraGame(["ar1"]);
    const seen = walkCombat(engine, state).filter((o) => o.id.startsWith("play:Aura Reading"));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((o) => o.window === "combat.beforeRange")).toBe(true);
  });

  it("only one at superior each combat is PER VAMPIRE: both combatants play one, the same vampire not a second", () => {
    const { state, engine } = auraGame(["ar1", "ar2"], ["br1"]);
    take(engine, "Alice", "play:Aura Reading:superior:V1:ar1");
    // The second combatant is not barred by the first one's play — the bug
    // the per-frame key had.
    take(engine, "Bob", "play:Aura Reading:superior:M:br1");
    // Alice's next before-range decision: her second copy at basic, never
    // at superior.
    let checked = false;
    for (let i = 0; i < 80 && combat(state); i++) {
      const dp = engine.decision();
      if (!dp) break;
      if (dp.seat === "Alice" && dp.window === "combat.beforeRange") {
        const o = ids(engine);
        expect(o).toContain("play:Aura Reading:basic:V1:ar2");
        expect(o.some((x) => x.startsWith("play:Aura Reading:superior"))).toBe(false);
        checked = true;
        break;
      }
      step(engine);
    }
    expect(checked).toBe(true);
    // The record carries the mode, which is what the gate reads.
    expect(combat(state)!.playedHistory?.filter((h) => h.mode === "superior").map((h) => h.minion)).toEqual([
      "V1",
      "M",
    ]);
  });
});

describe("Meat Hook (101191)", () => {
  /** V1 carries `hooks`; M blocks with `mDisc` and `mHand`. */
  function hookGame(opts: {
    hooks?: string[];
    v1?: Partial<MinionState>;
    m?: Partial<MinionState>;
    aliceHand?: string[];
    bobHand?: string[];
  }) {
    const state = threeSeatGame();
    const v1 = find(state, "V1")!;
    Object.assign(v1, { strength: 1, blood: 4, capacity: 5 }, opts.v1 ?? {});
    for (const id of opts.hooks ?? ["mh1"]) v1.attached.push(hook(id, "Alice"));
    Object.assign(find(state, "M")!, { blood: 4, capacity: 5 }, opts.m ?? {});
    seat(state, "Alice").hand = (opts.aliceHand ?? []).map((n, i) => ({ id: `a${i}`, name: n }));
    seat(state, "Bob").hand = (opts.bobHand ?? []).map((n, i) => ({ id: `b${i}`, name: n }));
    const engine = bleedAndBlock(state);
    intoCombat(engine, state);
    return { state, engine };
  }

  it("strikes for strength+1", () => {
    const { state, engine } = hookGame({});
    take(engine, "Alice", "ability:Meat Hook:mh1:strike");
    take(engine, "Bob", "strike:hand");
    expect(damageTo(state, "M")[0]?.amount).toBe(2);
  });

  it("an undodged close-range strike grants a continue-only press, once each combat", () => {
    const { state, engine } = hookGame({});
    take(engine, "Alice", "ability:Meat Hook:mh1:strike");
    take(engine, "Bob", "strike:hand");
    const cf = toStep(engine, state, "press");
    expect(cf.pressesContinueOnlyRound?.acting).toBe(1);
    // Spend it: round 2.
    take(engine, "Alice", "press:continue");
    // Once each ROUND for the strike, so it is offered again in round 2…
    toStep(engine, state, "chooseStrike", 2);
    take(engine, "Alice", "ability:Meat Hook:mh1:strike");
    take(engine, "Bob", "strike:hand");
    // …but the press is once each COMBAT.
    const cf2 = toStep(engine, state, "press", 2);
    expect(cf2.pressesContinueOnlyRound?.acting ?? 0).toBe(0);
    const grants = state.eventLog.filter((e) => e.type === "PressGranted" && e.minion === "V1");
    expect(grants).toHaveLength(1);
  });

  it("no press at long range or after a dodge", () => {
    // Long range: the strike is made and inflicts nothing, and grants nothing.
    {
      const { state, engine } = hookGame({});
      const cf = toStep(engine, state, "chooseStrike");
      cf.range = "long";
      take(engine, "Alice", "ability:Meat Hook:mh1:strike");
      take(engine, "Bob", "strike:hand");
      expect(state.eventLog.some((e) => e.type === "PressGranted" && e.minion === "V1")).toBe(false);
    }
    // Dodged.
    {
      const { state, engine } = hookGame({ bobHand: ["Dodge"] });
      take(engine, "Alice", "ability:Meat Hook:mh1:strike");
      take(engine, "Bob", "play:Dodge");
      expect(state.eventLog.some((e) => e.type === "PressGranted" && e.minion === "V1")).toBe(false);
      expect(damageTo(state, "M")).toEqual([]);
    }
  });

  it("two copies are two strikes' worth: each is offered, and spending one leaves the other", () => {
    const { state, engine } = hookGame({ hooks: ["mh1", "mh2"] });
    const cf = toStep(engine, state, "chooseStrike");
    expect(ids(engine)).toEqual(
      expect.arrayContaining(["ability:Meat Hook:mh1:strike", "ability:Meat Hook:mh2:strike"]),
    );
    // An additional strike (p. 32) for Alice, then spend mh1.
    cf.additionalStrikes.acting = 1;
    take(engine, "Alice", "ability:Meat Hook:mh1:strike");
    take(engine, "Bob", "strike:hand");
    // The additional sub-round: mh1 is spent this round, mh2 is not
    // [ANK 20230316].
    for (let i = 0; i < 20; i++) {
      const dp = engine.decision();
      if (dp?.seat === "Alice" && dp.window === "combat.chooseStrike") break;
      step(engine);
    }
    expect(ids(engine)).toContain("ability:Meat Hook:mh2:strike");
    expect(ids(engine)).not.toContain("ability:Meat Hook:mh1:strike");
  });

  it("the opposing Potence vampire may destroy it with first strike for 1 blood — and the bearer loses their hook strike (p. 34)", () => {
    const { state, engine } = hookGame({ m: { disciplines: { pot: "basic" } } });
    take(engine, "Alice", "ability:Meat Hook:mh1:strike");
    take(engine, "Bob", "ability:Meat Hook:mh1:destroy:M");
    expect(find(state, "M")!.blood).toBe(3);
    expect(combat(state)!.strikes.opposing?.firstStrike).toBe(true);
    for (let i = 0; i < 20 && combat(state)?.step !== "press" && combat(state); i++) step(engine);
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "mh1")).toBe(true);
    expect(find(state, "V1")!.attached.some((p) => p.card.id === "mh1")).toBe(false);
    // "…the opposing minion simply loses their strike altogether."
    expect(damageTo(state, "M")).toEqual([]);
  });

  it("the bearer with Potence may destroy their own — and the opposing dodge does not stop it", () => {
    const { state, engine } = hookGame({ v1: { disciplines: { pot: "basic" } }, bobHand: ["Dodge"] });
    take(engine, "Alice", "ability:Meat Hook:mh1:destroy:V1");
    take(engine, "Bob", "play:Dodge");
    for (let i = 0; i < 20 && combat(state)?.step !== "press" && combat(state); i++) step(engine);
    expect(find(state, "V1")!.blood).toBe(3);
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "mh1")).toBe(true);
  });

  it("the dodge of the hook's own bearer stops the opposing destroy", () => {
    const { state, engine } = hookGame({ m: { disciplines: { pot: "basic" } }, aliceHand: ["Dodge"] });
    take(engine, "Alice", "play:Dodge");
    take(engine, "Bob", "ability:Meat Hook:mh1:destroy:M");
    for (let i = 0; i < 20 && combat(state)?.step !== "press" && combat(state); i++) step(engine);
    // Paid when chosen, and lost to the dodge.
    expect(find(state, "M")!.blood).toBe(3);
    expect(find(state, "V1")!.attached.some((p) => p.card.id === "mh1")).toBe(true);
  });

  it("the destroy strike is not offered without Potence, to an ally, at long range or with no blood", () => {
    const destroyOffered = (opts: Parameters<typeof hookGame>[0], long = false): boolean => {
      const { state, engine } = hookGame(opts);
      const cf = toStep(engine, state, "chooseStrike");
      if (long) cf.range = "long";
      take(engine, "Alice", "strike:hand");
      for (let i = 0; i < 10; i++) {
        const dp = engine.decision();
        if (dp?.seat === "Bob" && dp.window === "combat.chooseStrike") break;
        step(engine);
      }
      expect(engine.decision()?.window).toBe("combat.chooseStrike");
      return ids(engine).some((x) => x.startsWith("ability:Meat Hook:mh1:destroy"));
    };
    // Positive control.
    expect(destroyOffered({ m: { disciplines: { pot: "basic" } } })).toBe(true);
    expect(destroyOffered({ m: { disciplines: {} } })).toBe(false);
    expect(destroyOffered({ m: { kind: "ally", disciplines: { pot: "basic" } } })).toBe(false);
    expect(destroyOffered({ m: { disciplines: { pot: "basic" } } }, true)).toBe(false);
    expect(destroyOffered({ m: { disciplines: { pot: "basic" }, blood: 0 } })).toBe(false);
  });

  it("Bob never sees the hook's own strike — only its bearer's controller uses it", () => {
    const { state, engine } = hookGame({ m: { disciplines: { pot: "basic" } } });
    const seen = walkCombat(engine, state);
    expect(seen.some((o) => o.seat === "Bob" && o.id === "ability:Meat Hook:mh1:strike")).toBe(false);
    expect(seen.some((o) => o.seat === "Alice" && o.id === "ability:Meat Hook:mh1:strike")).toBe(true);
  });
});

describe("Selena (201261) — damage from a werewolf is aggravated", () => {
  /** Alice's V1 (Selena or not) bleeds Bob; Bob's Double Deuce (the
   *  pool's werewolf) or M blocks, and strikes. */
  function fight(werewolf: boolean, selena: boolean) {
    const state = threeSeatGame();
    const v1 = find(state, "V1")!;
    Object.assign(v1, { blood: 5, capacity: 6 });
    if (selena) asVampire(v1, "Selena (G3)");
    let blocker = "M";
    if (werewolf) {
      const dd = allyInPlay(state, "Bob", "dd", "Double Deuce", 4);
      dd.strength = 2;
      blocker = dd.id;
    }
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    take(engine, "Bob", `block:${blocker}`);
    intoCombat(engine, state);
    take(engine, "Alice", "strike:hand");
    take(engine, "Bob", "strike:hand");
    return damageTo(state, "V1");
  }

  it("a werewolf's strike on Selena is aggravated", () => {
    const hits = fight(true, true);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => e.aggravated === true)).toBe(true);
  });

  it("the same strike on another vampire is not", () => {
    const hits = fight(true, false);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((e) => e.aggravated)).toBe(false);
  });

  it("a non-werewolf's strike on Selena is not", () => {
    const hits = fight(false, true);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((e) => e.aggravated)).toBe(false);
  });
});

describe("Black Hand (Selena, Mosfair)", () => {
  it("both carry the tag and are admitted", () => {
    const entries = (registry as { entries: Record<string, { card: { name: string }; supported: boolean }> })
      .entries;
    for (const [id, name] of [
      ["201261", "Selena (G3)"],
      ["201013", "Mosfair (G4)"],
    ] as const) {
      expect(testRegistry[name]?.cryptEntry?.().tags).toContain("blackHand");
      expect(entries[id]?.card.name).toBe(name);
      expect(entries[id]?.supported).toBe(true);
    }
  });
});
