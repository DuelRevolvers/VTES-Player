/**
 * Bundle C, wave 134 — entering combat as an action
 * (docs/brujah-antitribu-design.md §6): Amelia (200071), Salinger (201225),
 * Alessandro Garcia (200046), Hugo (200610), Dogs of War (100569) and
 * Vendetta (102101).
 *
 * In every fixture Alice's prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import {
  VtesEngine,
  actionRequiresClans,
  currentBleed,
  currentIntercept,
  currentStealth,
  prospectiveBleed,
} from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function seat(state: GameState, id: string) {
  const s = state.seats.find((x) => x.id === id);
  if (!s) throw new Error(`no seat ${id}`);
  return s;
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

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

const BA = { clan: "Brujah antitribu", sect: "sabbat" } as const;

/** The action frame on the stack, or throw. */
function actionFrame(state: GameState) {
  const af = state.frames.find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action");
  return af;
}

/**
 * Step until `prefix` is offered to anyone, preferring to do nothing (and
 * hand strikes and ending presses through a combat), and return its id.
 */
function offeredTo(engine: VtesEngine, prefix: string, limit = 80): string | null {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return null;
    const hit = dp.options.find((o) => o.id.startsWith(prefix));
    if (hit) return hit.id;
    const pick =
      dp.options.find((o) => o.id === "pass") ??
      dp.options.find((o) => o.id === "strike:hand") ??
      dp.options.find((o) => o.id.startsWith("press:end")) ??
      dp.options.find((o) => o.id.startsWith("strike:"));
    if (!pick) return null;
    engine.choose(pick.id);
  }
  return null;
}

/**
 * Every option any seat is offered until no action is on the stack. With
 * `votesFor`, every seat votes FOR a referendum rather than abstaining.
 */
function finishAction(engine: VtesEngine, state: GameState, votesFor = false, limit = 120): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit && state.frames.some((f) => f.kind !== "turn"); i++) {
    const dp = engine.decision();
    if (!dp) break;
    for (const o of dp.options) seen.push(o.id);
    const pick =
      (votesFor ? dp.options.find((o) => o.id.startsWith("vote:") && o.id.endsWith(":for")) : undefined) ??
      dp.options.find((o) => o.id === "pass") ??
      dp.options.find((o) => o.id === "strike:hand") ??
      dp.options.find((o) => o.id.startsWith("press:end")) ??
      dp.options.find((o) => o.id.endsWith(":for")) ??
      dp.options.find((o) => o.id.startsWith("choice:")) ??
      dp.options[0]!;
    engine.choose(pick.id);
  }
  if (state.frames.some((f) => f.kind !== "turn")) throw new Error("the action never ended");
  return seen;
}

/** Damage `to` took from `from` across the log. */
function damage(state: GameState, to: string, from: string): number {
  return state.eventLog
    .filter((e) => e.type === "DamageInflicted" && e.minion === to && e.source === from)
    .reduce((n, e) => n + (e.type === "DamageInflicted" ? e.amount : 0), 0);
}

// ---------------------------------------------------------------------------
// Amelia
// ---------------------------------------------------------------------------

describe("Amelia (200071) — +1 stealth Ⓓ rush on another Methuselah's vampire below capacity 4", () => {
  const RUSH = "act:Amelia (G2):V1:";
  function table(setup: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    Object.assign(asVampire(find(state, "V1"), "Amelia (G2)"), { ...BA, capacity: 7, blood: 4 });
    Object.assign(find(state, "W"), { capacity: 3 });
    Object.assign(find(state, "M"), { capacity: 4 });
    Object.assign(find(state, "N"), { capacity: 2 });
    setup(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const targets = (engine: VtesEngine) =>
    optionIds(engine)
      .filter((o) => o.startsWith(RUSH))
      .map((o) => o.slice(RUSH.length))
      .sort();

  it("is offered against another Methuselah's vampire of capacity 3 or less", () => {
    const { engine } = table();
    expect(targets(engine)).toEqual(["N", "W"]);
  });

  it("NEGATIVE SPACE: not capacity 4, not her own side's, not one in torpor, not an ally", () => {
    const { engine } = table((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 2 }));
      find(s, "N").inTorpor = true;
      seat(s, "Bob").minions.push(makeAlly("A1", "Bob", 2));
    });
    expect(targets(engine)).toEqual(["W"]);
  });

  it("is a +1 stealth action and enters combat with the target", () => {
    const { state, engine } = table();
    runTrace(engine, [["Alice", `${RUSH}W`]]);
    expect(currentStealth(state, actionFrame(state).actionId)).toBe(1);
    offeredTo(engine, "strike:");
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(true);
    const cf = state.frames.find((f) => f.kind === "combat");
    expect(cf?.kind === "combat" ? [cf.acting, cf.opposing] : []).toEqual(["V1", "W"]);
  });

  it("FIZZLES when the target is no longer below capacity 4 at resolution [LSJ 20070411]", () => {
    const { state, engine } = table();
    runTrace(engine, [["Alice", `${RUSH}W`]]);
    // A point of capacity arrives mid-action (a title rider's shape).
    find(state, "W").attached.push({
      card: { id: "capx", name: "Praxis Seizure: Berlin" },
      controller: "Bob",
      owner: "Bob",
      locked: false,
      usedThisPhase: false,
      statics: { capacityBonus: 1 },
      tags: [],
    });
    finishAction(engine, state);
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(false);
    // The action still resolved — a fizzle is a success with no combat.
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Salinger
// ---------------------------------------------------------------------------

describe("Salinger (201225) — Ⓓ rush on another Methuselah's ready Lasombra or Tzimisce; +1 bleed", () => {
  const RUSH = "act:Salinger (G2):V1:";
  function table(setup: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    Object.assign(asVampire(find(state, "V1"), "Salinger (G2)"), { ...BA, capacity: 9, blood: 5 });
    find(state, "W").clan = "Lasombra";
    find(state, "M").clan = "Tzimisce";
    Object.assign(find(state, "N"), BA);
    setup(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const targets = (engine: VtesEngine) =>
    optionIds(engine)
      .filter((o) => o.startsWith(RUSH))
      .map((o) => o.slice(RUSH.length))
      .sort();

  it("is offered against a ready Lasombra and a ready Tzimisce of another Methuselah", () => {
    expect(targets(table().engine)).toEqual(["M", "W"]);
  });

  it("NEGATIVE SPACE: not a Brujah antitribu, not his own side's Lasombra, not one in torpor, not an ally", () => {
    const { engine } = table((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Lasombra" }));
      find(s, "M").inTorpor = true;
      seat(s, "Carol").minions.push(makeAlly("A1", "Carol", 2));
    });
    expect(targets(engine)).toEqual(["W"]);
  });

  it("enters combat with the target", () => {
    const { state, engine } = table();
    runTrace(engine, [["Alice", `${RUSH}M`]]);
    offeredTo(engine, "strike:");
    const cf = state.frames.find((f) => f.kind === "combat");
    expect(cf?.kind === "combat" ? [cf.acting, cf.opposing] : []).toEqual(["V1", "M"]);
  });

  it("+1 bleed", () => {
    const { state } = table();
    expect(prospectiveBleed(state, find(state, "V1"), "Bob")).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Alessandro Garcia
// ---------------------------------------------------------------------------

/**
 * Alice's `actor` rushes `target` with Hunter's Mark (a card from hand, so
 * the rush itself carries no strength) and both hand strike; report the
 * damage `target` took from `actor`.
 */
function rushDamage(
  setup: (s: GameState) => void,
  actor = "V1",
  target = "W",
  prepare?: (engine: VtesEngine, state: GameState) => void,
): number {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { blood: 4, capacity: 6 });
  Object.assign(find(state, "W"), { blood: 8, capacity: 8 });
  setup(state);
  Object.assign(find(state, actor), { disciplines: { cel: "basic", tha: "basic" } });
  seat(state, "Alice").hand.push({ id: "hm9", name: "Hunter's Mark" });
  const engine = new VtesEngine(state, testRegistry);
  prepare?.(engine, state);
  const rush = optionIds(engine).find(
    (o) => o.startsWith("play:Hunter's Mark:basic") && o.includes(`:${actor}:`) && o.includes(`:${target}:`),
  );
  if (!rush) throw new Error(`no Hunter's Mark from ${actor} at ${target}: ${optionIds(engine).join(", ")}`);
  runTrace(engine, [["Alice", rush]]);
  finishAction(engine, state);
  return damage(state, target, actor);
}

describe("Alessandro Garcia (200046) — +1 strength in combat with a Lasombra", () => {
  it("hits a Lasombra for 2 and anyone else for 1", () => {
    const alessandro = (clan: string | null) =>
      rushDamage((s) => {
        Object.assign(asVampire(find(s, "V1"), "Alessandro Garcia (G4)"), BA);
        find(s, "W").clan = clan;
      });
    expect(alessandro("Lasombra")).toBe(2);
    // NEGATIVE SPACE: Tzimisce is not named, and neither is a clanless minion.
    expect(alessandro("Tzimisce")).toBe(1);
    expect(alessandro(null)).toBe(1);
  });

  it("NEGATIVE SPACE: a vampire without his text gets nothing against a Lasombra", () => {
    expect(rushDamage((s) => (find(s, "W").clan = "Lasombra"))).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Hugo
// ---------------------------------------------------------------------------

describe("Hugo (200610) — −1 intercept against Lasombra and Tzimisce", () => {
  function interceptVs(hugo: boolean, clan: string | null): number {
    const state = threeSeatGame();
    if (hugo) Object.assign(asVampire(find(state, "W"), "Hugo (G2)"), BA);
    find(state, "V1").clan = clan;
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    if (!offeredTo(engine, "block:W")) throw new Error("no block");
    return currentIntercept(state, actionFrame(state).actionId, "W");
  }

  it("loses 1 intercept against an acting Lasombra, and against an acting Tzimisce", () => {
    expect(interceptVs(true, "Lasombra")).toBe(interceptVs(false, "Lasombra") - 1);
    expect(interceptVs(true, "Tzimisce")).toBe(interceptVs(false, "Tzimisce") - 1);
  });

  it("NEGATIVE SPACE: nothing against a Brujah, a Brujah antitribu or a clanless actor", () => {
    expect(interceptVs(true, "Brujah")).toBe(interceptVs(false, "Brujah"));
    expect(interceptVs(true, "Brujah antitribu")).toBe(interceptVs(false, "Brujah antitribu"));
    expect(interceptVs(true, null)).toBe(interceptVs(false, null));
  });
});

// ---------------------------------------------------------------------------
// Dogs of War
// ---------------------------------------------------------------------------

/** Dogs of War in `who`'s play area, as its referendum puts it there. */
function dogsInPlay(state: GameState, who: string, id = "dw"): void {
  seat(state, who).permanents.push({
    card: { id, name: "Dogs of War" },
    controller: who,
    owner: who,
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
  });
}

describe("Dogs of War (100569)", () => {
  it("a Brujah antitribu calls it, and a passed referendum puts it in play", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { ...BA, title: "bishop" });
    seat(state, "Alice").hand.push({ id: "dw1", name: "Dogs of War" });
    const engine = new VtesEngine(state, testRegistry);
    const play = optionIds(engine).find((o) => o.startsWith("play:Dogs of War:") && o.includes(":V1:"));
    expect(play, "Dogs of War was not offered to a Brujah antitribu").toBeDefined();
    runTrace(engine, [["Alice", play!]]);
    finishAction(engine, state, true);
    const p = seat(state, "Alice").permanents.find((x) => x.card.id === "dw1");
    expect(p).toBeDefined();
    expect(p!.controller ?? "Alice").toBe("Alice");
  });

  it("NEGATIVE SPACE: no other clan can call it (the clan icon, p. 10)", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { clan: "Brujah", sect: "camarilla", title: "prince" });
    seat(state, "Alice").hand.push({ id: "dw1", name: "Dogs of War" });
    const engine = new VtesEngine(state, testRegistry);
    expect(optionIds(engine).some((o) => o.startsWith("play:Dogs of War:"))).toBe(false);
  });

  const rushes = (engine: VtesEngine, actor: string) =>
    optionIds(engine)
      .filter((o) => o.startsWith(`act:Dogs of War:dw:rush:${actor}:`))
      .map((o) => o.split(":").at(-1)!)
      .sort();

  it("any Brujah antitribu — another Methuselah's card included — may rush any ready minion", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), BA);
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice"));
    seat(state, "Bob").minions.push(makeAlly("A1", "Bob", 2));
    // The card is BOB's: "Any Brujah antitribu" is not "you control".
    dogsInPlay(state, "Bob");
    const engine = new VtesEngine(state, testRegistry);
    // Every ready minion but himself — his own side's, and an ally.
    expect(rushes(engine, "V1")).toEqual(["A1", "M", "N", "V2", "W"]);
  });

  it("NEGATIVE SPACE: not to another clan, and never at a minion in torpor", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), BA);
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Brujah" }));
    find(state, "W").inTorpor = true;
    dogsInPlay(state, "Alice");
    const engine = new VtesEngine(state, testRegistry);
    expect(rushes(engine, "V2")).toEqual([]);
    expect(rushes(engine, "V1")).not.toContain("W");
  });

  it("the rush is an action requiring Brujah antitribu [LSJ 20080604], and enters combat", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), BA);
    dogsInPlay(state, "Alice");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "act:Dogs of War:dw:rush:V1:W"]]);
    // The grant's own sentence names the clan, so the action requires it.
    expect(actionRequiresClans(actionFrame(state), testRegistry)).toEqual(["Brujah antitribu"]);
    offeredTo(engine, "strike:");
    const cf = state.frames.find((f) => f.kind === "combat");
    expect(cf?.kind === "combat" ? [cf.acting, cf.opposing] : []).toEqual(["V1", "W"]);
  });

  it("any vampire may call a referendum to burn it, a Brujah antitribu or not", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), BA);
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Ventrue" }));
    seat(state, "Alice").minions.push(makeAlly("A2", "Alice", 2));
    dogsInPlay(state, "Bob");
    const engine = new VtesEngine(state, testRegistry);
    const ids = optionIds(engine);
    expect(ids).toContain("act:Dogs of War:dw:vote:V1");
    expect(ids).toContain("act:Dogs of War:dw:vote:V2");
    // NEGATIVE SPACE: an ally calls no referendum (p. 10).
    expect(ids).not.toContain("act:Dogs of War:dw:vote:A2");
  });

  it("the burn referendum is a +1 stealth political action and, passed, burns the card", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { title: "prince", sect: "camarilla" });
    dogsInPlay(state, "Bob");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "act:Dogs of War:dw:vote:V1"]]);
    expect(currentStealth(state, actionFrame(state).actionId)).toBe(1);
    finishAction(engine, state, true);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "dw")).toBe(false);
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "dw")).toBe(true);
  });

  it("NEGATIVE SPACE: a failed burn referendum leaves it in play", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { title: "prince", sect: "camarilla" });
    dogsInPlay(state, "Bob");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "act:Dogs of War:dw:vote:V1"]]);
    // Nobody votes: 0–0 is a tie, and a tie fails (p. 28).
    finishAction(engine, state);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "dw")).toBe(true);
  });

  /**
   * Alice's V1 diablerizes Bob's torpid W; Carol's N is a prince, so the
   * blood hunt has votes FOR it and passes (a tie fails, p. 28).
   */
  function bloodHunt(opts: { clan: string; dogsWith: string; votesFor?: boolean }) {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), {
      clan: opts.clan,
      sect: "sabbat",
      capacity: 6,
      blood: 4,
    });
    Object.assign(find(state, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    Object.assign(find(state, "N"), { title: "prince" });
    dogsInPlay(state, opts.dogsWith);
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:W");
    const offered: Array<{ seat: string; id: string }> = [];
    for (let i = 0; i < 80 && state.frames.some((f) => f.kind !== "turn"); i++) {
      const dp = engine.decision();
      if (!dp) break;
      for (const o of dp.options) offered.push({ seat: dp.seat, id: o.id });
      const pick =
        (opts.votesFor !== false ? dp.options.find((o) => o.id.endsWith(":for")) : undefined) ??
        dp.options.find((o) => o.id === "pass") ??
        dp.options.find((o) => o.id === "end") ??
        dp.options.find((o) => o.id.startsWith("choice:")) ??
        dp.options[0]!;
      engine.choose(pick.id);
    }
    return { state, engine, offered };
  }
  const CANCEL = "ability:Dogs of War:dw:cancelBloodHunt";

  it("its controller may burn it to cancel a passed blood hunt on a Brujah antitribu, and the vampire lives", () => {
    const { state, engine } = bloodHunt({ clan: "Brujah antitribu", dogsWith: "Alice" });
    void engine;
    // Re-drive, taking the cancel the moment it is offered.
    const s2 = threeSeatGame();
    Object.assign(find(s2, "V1"), { clan: "Brujah antitribu", sect: "sabbat", capacity: 6, blood: 4 });
    Object.assign(find(s2, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    Object.assign(find(s2, "N"), { title: "prince" });
    dogsInPlay(s2, "Alice");
    const e2 = new VtesEngine(s2, testRegistry);
    e2.choose("diablerize:V1:W");
    let took = false;
    for (let i = 0; i < 80 && s2.frames.some((f) => f.kind !== "turn"); i++) {
      const dp = e2.decision();
      if (!dp) break;
      const cancel = dp.options.find((o) => o.id === CANCEL);
      if (cancel) {
        // After the votes: the hunt has passed and V1 is still here.
        const rf = s2.frames.find((f) => f.kind === "referendum");
        expect(rf?.kind === "referendum" ? rf.passed : null).toBe(true);
        expect(dp.seat).toBe("Alice");
        took = true;
      }
      const pick =
        cancel ??
        dp.options.find((o) => o.id.endsWith(":for")) ??
        dp.options.find((o) => o.id === "pass") ??
        dp.options.find((o) => o.id.startsWith("choice:")) ??
        dp.options[0]!;
      e2.choose(pick.id);
    }
    expect(took, "the cancel was never offered").toBe(true);
    expect(find(s2, "V1")).toBeDefined();
    expect(seat(s2, "Alice").permanents.some((p) => p.card.id === "dw")).toBe(false);
    // The control: unanswered, the same hunt burns him.
    expect(state.seats.flatMap((x) => x.minions).some((m) => m.id === "V1")).toBe(false);
  });

  it("NEGATIVE SPACE: not on a blood hunt against another clan", () => {
    const { state, offered } = bloodHunt({ clan: "Brujah", dogsWith: "Alice" });
    expect(offered.some((o) => o.id === CANCEL)).toBe(false);
    expect(state.seats.flatMap((x) => x.minions).some((m) => m.id === "V1")).toBe(false);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "dw")).toBe(true);
  });

  it("NEGATIVE SPACE: only its controller is offered it — 'you' is the card's, not the vampire's", () => {
    const { offered } = bloodHunt({ clan: "Brujah antitribu", dogsWith: "Bob" });
    const cancels = offered.filter((o) => o.id === CANCEL);
    expect(cancels.length).toBeGreaterThan(0);
    expect(cancels.every((o) => o.seat === "Bob")).toBe(true);
  });

  it("NEGATIVE SPACE: not before the votes, and not on a hunt that failed", () => {
    // Nobody votes FOR: the tie fails (p. 28), and there is nothing to cancel.
    const { state, offered } = bloodHunt({
      clan: "Brujah antitribu",
      dogsWith: "Alice",
      votesFor: false,
    });
    expect(offered.some((o) => o.id === CANCEL)).toBe(false);
    expect(find(state, "V1")).toBeDefined();
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "dw")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Vendetta
// ---------------------------------------------------------------------------

describe("Vendetta (102101)", () => {
  /** Alice's V1 bleeds Bob for `amount`; Bob's W is a Brujah antitribu with
   *  Vendetta in hand. Alice also has a Brujah antitribu V2 and a Ventrue V3,
   *  both able to play Hunter's Mark. */
  function bleed(amount: number, setup: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { bleedAmount: amount, blood: 4, capacity: 6 });
    Object.assign(find(state, "W"), BA);
    seat(state, "Bob").hand.push({ id: "vd1", name: "Vendetta" });
    seat(state, "Alice").minions.push(
      makeMinion("V2", "Alice", { ...BA, blood: 4, capacity: 6, disciplines: { cel: "basic", tha: "basic" } }),
      makeMinion("V3", "Alice", { clan: "Ventrue", blood: 4, capacity: 6, disciplines: { cel: "basic", tha: "basic" } }),
    );
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    return { state, engine };
  }

  /** Play Vendetta the moment it is offered; finish the action. */
  function vendettaOnV1(amount = 3, setup?: (s: GameState) => void) {
    const { state, engine } = bleed(amount, setup);
    const play = offeredTo(engine, "play:Vendetta");
    if (!play) throw new Error("Vendetta was never offered");
    engine.choose(play);
    finishAction(engine, state);
    return { state, engine };
  }

  it("is offered to the bled Methuselah's Brujah antitribu after a successful bleed for 3", () => {
    const { engine } = bleed(3);
    const play = offeredTo(engine, "play:Vendetta");
    expect(play).not.toBeNull();
    expect(play).toContain(":W:");
  });

  it("NEGATIVE SPACE: not for a bleed of 2, not after a blocked bleed, not by another clan", () => {
    expect(offeredTo(bleed(2).engine, "play:Vendetta")).toBeNull();
    // Blocked: W's block succeeds and the bleed fails.
    const blocked = bleed(3);
    const block = offeredTo(blocked.engine, "block:W");
    expect(block).not.toBeNull();
    blocked.engine.choose(block!);
    expect(offeredTo(blocked.engine, "play:Vendetta")).toBeNull();
    // The bled seat's only reactor is not a Brujah antitribu.
    expect(offeredTo(bleed(3, (s) => (find(s, "W").clan = "Brujah")).engine, "play:Vendetta")).toBeNull();
  });

  it("reads what the bleed WAS for: an Edge it takes does not lift a bleed of 2 over the bar", () => {
    // Urraca bleeds for 2 without the Edge; the bleed takes it for Alice,
    // after which her bleed would read 3. Vendetta asks what it was.
    const { state, engine } = bleed(2, (s) => {
      asVampire(find(s, "V1"), "Urraca (G4)");
      s.edge = null;
    });
    // Walk to the after-resolution window: the bleed has landed and the
    // action is still on the stack.
    const resolved = () => state.eventLog.some((e) => e.type === "ActionResolved" && e.success);
    for (let i = 0; i < 40 && !resolved(); i++) {
      const dp = engine.decision();
      expect(dp?.options.some((o) => o.id.startsWith("play:Vendetta"))).toBe(false);
      engine.choose(dp!.options.find((o) => o.id === "pass")!.id);
    }
    expect(resolved()).toBe(true);
    // The drift is real: Alice took the Edge, so re-deriving now reads 3.
    expect(state.edge).toBe("Alice");
    const af = actionFrame(state);
    expect(af.resolvedBleed).toBe(2);
    expect(currentBleed(state, af)).toBe(3);
    // And Vendetta, which reads what the bleed was, is never offered.
    expect(offeredTo(engine, "play:Vendetta")).toBeNull();
    // The control: the same Urraca bleeding with the Edge already held
    // bleeds for 3, and Vendetta is offered.
    const held = bleed(2, (s) => {
      asVampire(find(s, "V1"), "Urraca (G4)");
      s.edge = "Alice";
    });
    expect(offeredTo(held.engine, "play:Vendetta")).not.toBeNull();
  });

  it("goes on the acting minion, controlled by the player who played it", () => {
    const { state } = vendettaOnV1();
    const v1 = find(state, "V1");
    const card = v1.attached.find((p) => p.card.id === "vd1");
    expect(card).toBeDefined();
    expect(card!.controller).toBe("Bob");
    expect(v1.controller).toBe("Alice");
    expect(card!.statics.opposingStrengthBonus).toEqual({ amount: 1, clan: "Brujah antitribu" });
    expect(find(state, "W").attached.some((p) => p.card.id === "vd1")).toBe(false);
  });

  it("any ready Brujah antitribu — the bearer's own side's included — may rush the bearer", () => {
    const { engine } = vendettaOnV1();
    const ids = optionIds(engine);
    expect(ids).toContain("act:Vendetta:vd1:rush:V2:V1");
    // NEGATIVE SPACE: a Ventrue is not offered it, and it names only the bearer.
    expect(ids.some((o) => o.startsWith("act:Vendetta:vd1:rush:V3:"))).toBe(false);
    expect(ids.filter((o) => o.startsWith("act:Vendetta:")).every((o) => o.endsWith(":V1"))).toBe(true);
  });

  it("Brujah antitribu get +1 strength in combat with the bearer; another clan does not", () => {
    const hit = (actor: string, withVendetta: boolean) => {
      const { state, engine } = withVendetta ? vendettaOnV1() : bleed(3);
      if (!withVendetta) finishAction(engine, state);
      find(state, "V1").blood = 6;
      seat(state, "Alice").hand.push({ id: "hm9", name: "Hunter's Mark" });
      const rush = optionIds(engine).find(
        (o) => o.startsWith("play:Hunter's Mark:basic") && o.includes(`:${actor}:`) && o.includes(":V1:"),
      );
      if (!rush) throw new Error(`no Hunter's Mark from ${actor}: ${optionIds(engine).join(", ")}`);
      runTrace(engine, [["Alice", rush]]);
      finishAction(engine, state);
      return damage(state, "V1", actor);
    };
    // Same rush card, same strength 1: only the clan and the card differ.
    expect(hit("V2", true)).toBe(2);
    expect(hit("V3", true)).toBe(1);
    expect(hit("V2", false)).toBe(1);
  });

  it("is burned when its minion goes to torpor", () => {
    const { state, engine } = vendettaOnV1();
    find(state, "V1").blood = 1;
    runTrace(engine, [["Alice", "act:Vendetta:vd1:rush:V2:V1"]]);
    finishAction(engine, state);
    expect(find(state, "V1").inTorpor).toBe(true);
    expect(find(state, "V1").attached.some((p) => p.card.id === "vd1")).toBe(false);
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "vd1")).toBe(true);
  });

  it("NEGATIVE SPACE: not burned while its minion is only wounded", () => {
    const { state, engine } = vendettaOnV1();
    find(state, "V1").blood = 6;
    runTrace(engine, [["Alice", "act:Vendetta:vd1:rush:V2:V1"]]);
    finishAction(engine, state);
    expect(find(state, "V1").inTorpor).toBe(false);
    expect(find(state, "V1").attached.some((p) => p.card.id === "vd1")).toBe(true);
  });

  it("on an ally it still lands, and the ally can be rushed (owner, §9.5 answer 13)", () => {
    const { state, engine } = (() => {
      const state = threeSeatGame();
      Object.assign(find(state, "W"), BA);
      seat(state, "Bob").hand.push({ id: "vd1", name: "Vendetta" });
      seat(state, "Alice").minions.push(
        makeAlly("A1", "Alice", 3, { bleedAmount: 3 }),
        makeMinion("V2", "Alice", { ...BA, blood: 4, capacity: 6 }),
      );
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:A1"]]);
      const play = offeredTo(engine, "play:Vendetta");
      if (!play) throw new Error("Vendetta was never offered on the ally's bleed");
      engine.choose(play);
      finishAction(engine, state);
      return { state, engine };
    })();
    const ally = find(state, "A1");
    expect(ally.attached.some((p) => p.card.id === "vd1")).toBe(true);
    // "Any ready Brujah antitribu": Alice's V2 is one, and the rush is
    // offered against the ally that carries the card.
    expect(optionIds(engine)).toContain("act:Vendetta:vd1:rush:V2:A1");
  });
});

// ---------------------------------------------------------------------------
// Found by this wave's 120-seed fuzz sweep (§6.6): the end of an action that
// raises a question. Seed 57 dealt Arson to a seat holding a stocked Black
// Market Cache. Arson's "do not replace until after the action" draws as the
// action ends, the Cache asks "draw from me instead?", and `finishAction`'s
// `pop()` took THAT question off the stack instead of the action. The action
// sat at afterResolution and `settle` finished it again, forever: on the old
// code `engine.decision()` below never returns.
// ---------------------------------------------------------------------------

describe("ending an action whose replacement draw asks a question", () => {
  function arson(withCache: boolean) {
    const state = threeSeatGame();
    const alice = seat(state, "Alice");
    alice.hand.push({ id: "ar", name: "Arson" });
    alice.library.push({ id: "lib1", name: "Conditioning" });
    if (withCache) {
      alice.permanents.push({
        card: { id: "bmc", name: "Black Market Cache" },
        controller: "Alice",
        owner: "Alice",
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["Black Market Cache", "location"],
        stored: [{ id: "st1", name: ".44 Magnum" }],
        storedFaceUp: true,
      });
    }
    // A card Bob could play after an action resolves, so that window opens
    // (it is deck-gated, docs/meialua-ideas-design.md §2.2) — seed 57's
    // shape. With no such card the action ends straight from resolution.
    seat(state, "Bob").hand.push({ id: "vd9", name: "Vendetta" });
    seat(state, "Bob").permanents.push({
      card: { id: "loc", name: "Threestar Cab Company" },
      controller: "Bob",
      owner: "Bob",
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["location", "huntingGround"],
    });
    const engine = new VtesEngine(state, testRegistry);
    const play = optionIds(engine).find((o) => o.startsWith("play:Arson:") && o.endsWith(":ar") && o.includes("loc"));
    if (!play) throw new Error(`Arson at Bob's location not offered: ${optionIds(engine).join(", ")}`);
    runTrace(engine, [["Alice", play]]);
    // Nobody blocks, nobody plays anything: every window of the action
    // closes on passes. Asking for the decision is what runs the action's
    // end — the call that never returned.
    // Arson is a card play first; its action exists once the card resolves.
    let announced = false;
    for (let i = 0; i < 40; i++) {
      const dp = engine.decision();
      const inAction = state.frames.some((f) => f.kind === "action");
      announced ||= inAction;
      if (!dp || (announced && !inAction)) break;
      engine.choose(dp.options.find((o) => o.id === "pass")!.id);
    }
    expect(announced, "Arson's action never began").toBe(true);
    return { state, engine };
  }

  it("ends the action, then asks the draw question", () => {
    const { state, engine } = arson(true);
    // The location burned and the action is over: no action frame is left.
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "loc")).toBe(false);
    expect(state.frames.some((f) => f.kind === "action")).toBe(false);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    const ids = dp.options.map((o) => o.id);
    expect(ids).toContain("choice:Black Market Cache:bmc:drawFrom:st1");
    expect(ids).toContain("choice:Black Market Cache:bmc:drawFrom:library");
    runTrace(engine, [["Alice", "choice:Black Market Cache:bmc:drawFrom:st1"]]);
    expect(seat(state, "Alice").hand.some((c) => c.id === "st1")).toBe(true);
    // Answered once: the turn goes on, and the question is not asked again.
    expect(optionIds(engine).some((o) => o.startsWith("choice:Black Market Cache"))).toBe(false);
    expect(state.frames.map((f) => f.kind)).toEqual(["turn"]);
  });

  it("the control: with no store, the replacement comes from the library, no question", () => {
    const { state, engine } = arson(false);
    expect(state.frames.some((f) => f.kind === "action")).toBe(false);
    expect(seat(state, "Alice").hand.some((c) => c.id === "lib1")).toBe(true);
    expect(optionIds(engine).some((o) => o.startsWith("choice:"))).toBe(false);
  });
});
