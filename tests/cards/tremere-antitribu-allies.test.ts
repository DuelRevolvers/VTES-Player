/**
 * Bundle B, wave 127 — mage and demon allies
 * (docs/tremere-antitribu-design.md §4): Nephandus (101272), Succubus
 * (101892), Talaq, The Immortal (101930), Carlton Van Wyk (100298),
 * Antonio d'Erlette (200116) and The Unmasking (102079).
 *
 * In every fixture it is Alice's turn; her prey is Bob.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PendingDamage, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, currentIntercept } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState | undefined {
  return state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
}

function allyInPlay(state: GameState, seat: string, id: string, name: string, life: number): MinionState {
  const stats = testRegistry[name]?.allyEntry?.(null);
  const self: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: stats?.statics ?? {},
    tags: stats?.tags ?? [],
  };
  const m = makeAlly(id, seat, life, { name, attached: [self], strength: 0 });
  // As the reducer does: "as a vampire" is a permission, not a Discipline
  // (docs/tremere-antitribu-design.md §6.3).
  if (stats?.disciplines) m.playsAsVampire = { ...stats.disciplines };
  state.seats.find((s) => s.id === seat)!.minions.push(m);
  return m;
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

function ids(engine: VtesEngine): string[] {
  return (engine.decision()?.options ?? []).map((o) => o.id);
}

/** One "do nothing" decision: a choice is never auto-answered here. */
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

/** Steps until no action frame is left. */
function settle(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 80; i++) {
    if (!state.frames.some((f) => f.kind === "action" || f.kind === "combat")) return;
    if (!step(engine)) return;
  }
}

function toPhase(engine: VtesEngine, state: GameState, phase: string, limit = 80): boolean {
  for (let i = 0; i < limit; i++) {
    const tf = state.frames.find((f) => f.kind === "turn");
    if (tf?.kind === "turn" && tf.phase === phase) return true;
    if (!step(engine)) return false;
  }
  return false;
}

function combatFrame(state: GameState) {
  const cf = state.frames.find((f) => f.kind === "combat");
  if (!cf || cf.kind !== "combat") throw new Error("no combat frame");
  return cf;
}

// ---------------------------------------------------------------------------

describe("Nephandus (101272) — opposing damage reduced by 1", () => {
  /** Alice's Nephandus bleeds Bob; Bob's M (strength `str`) blocks. */
  function fight(str: number) {
    const state = threeSeatGame();
    const neph = allyInPlay(state, "Alice", "nf", "Nephandus", 2);
    Object.assign(find(state, "M")!, { strength: str, blood: 4, capacity: 5 });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `bleed:${neph.id}`]]);
    take(engine, "Bob", "block:M");
    return { state, engine };
  }

  /** `fight`, walked on until the combat frame is up. */
  function inCombat(str: number) {
    const g = fight(str);
    for (let i = 0; i < 20 && !g.state.frames.some((f) => f.kind === "combat"); i++) step(g.engine);
    return g;
  }

  it("a 2-damage hand strike inflicts 1", () => {
    const { state, engine } = fight(2);
    settle(engine, state);
    expect(find(state, "nf")?.blood).toBe(1);
    const hits = state.eventLog.filter(
      (e) => e.type === "DamageInflicted" && e.minion === "nf",
    );
    expect(hits.map((e) => (e.type === "DamageInflicted" ? e.amount : -1))).toEqual([1]);
  });

  it("a 1-damage strike inflicts nothing at all — no packet", () => {
    const { state, engine } = fight(1);
    settle(engine, state);
    expect(find(state, "nf")?.blood).toBe(2);
    expect(state.eventLog.some((e) => e.type === "DamageInflicted" && e.minion === "nf")).toBe(false);
  });

  it("reduces UNPREVENTABLE damage from the opposing minion, but not ENVIRONMENTAL damage", () => {
    const { state, engine } = inCombat(0);
    const cf = combatFrame(state);
    const push = (engine as unknown as {
      pushPendingDamage(cf: unknown, pd: PendingDamage): void;
    }).pushPendingDamage.bind(engine);
    push(cf, { minion: "nf", amount: 2, source: "M", aggravated: false, unpreventable: true });
    push(cf, { minion: "nf", amount: 2, source: null, aggravated: false });
    expect(cf.pendingDamage.map((p) => p.amount)).toEqual([1, 2]);
  });

  it("reduces damage AFTER combat that comes from the opposing minion's strike [LSJ 20080630]", () => {
    // Catatonic Fear's superior rider, as its strike leaves it on the frame.
    const { state, engine } = inCombat(0);
    const cf = combatFrame(state);
    cf.afterCombatEnds.push({
      kind: "damage",
      source: "M",
      amount: 2,
      closeRangeOnly: false,
    } as (typeof cf.afterCombatEnds)[number]);
    settle(engine, state);
    expect(find(state, "nf")?.blood).toBe(1); // 2 life − (2 − 1)
  });

  it("NEGATIVE SPACE: the opposing minion is not reduced — the clause is on Nephandus alone", () => {
    const { state, engine } = inCombat(0);
    const cf = combatFrame(state);
    const push = (engine as unknown as {
      pushPendingDamage(cf: unknown, pd: PendingDamage): void;
    }).pushPendingDamage.bind(engine);
    push(cf, { minion: "M", amount: 2, source: "nf", aggravated: false });
    expect(cf.pendingDamage.map((p) => p.amount)).toEqual([2]);
  });

  it("burns a vampire in torpor to gain 1 life", () => {
    const state = threeSeatGame();
    allyInPlay(state, "Alice", "nf", "Nephandus", 2);
    state.seats[1]!.minions.push(makeMinion("T", "Bob", { inTorpor: true, blood: 1, capacity: 3 }));
    const engine = new VtesEngine(state, testRegistry);
    const act = ids(engine).find((o) => o.startsWith("act:Nephandus:nf") && o.endsWith("torpor:T"));
    expect(act).toBeDefined();
    runTrace(engine, [["Alice", act!]]);
    settle(engine, state);
    expect(find(state, "T")).toBeUndefined();
    expect(find(state, "nf")!.blood).toBe(3);
  });

  it("is recruited only by a Tremere antitribu (its clan icon, p. 10)", () => {
    for (const [clan, offered] of [
      ["Tremere antitribu", true],
      ["Tremere", false],
    ] as const) {
      const state = threeSeatGame();
      Object.assign(find(state, "V1")!, { clan });
      state.seats[0]!.hand.push({ id: "nh", name: "Nephandus" });
      const engine = new VtesEngine(state, testRegistry);
      expect(ids(engine).some((o) => o.startsWith("play:Nephandus:"))).toBe(offered);
    }
  });

  it("is a MAGE and has one optional press each combat", () => {
    expect(testRegistry["Nephandus"]!.permanentTags).toContain("mage");
    expect(testRegistry["Nephandus"]!.allyEntry!(null).statics.pressPerCombat).toBe(1);
  });
});

describe("Succubus (101892)", () => {
  function game() {
    const state = threeSeatGame();
    allyInPlay(state, "Alice", "sc", "Succubus", 3);
    Object.assign(find(state, "sc")!, { strength: 1, bleedAmount: 0 });
    allyInPlay(state, "Bob", "ba", "Nephandus", 2);
    allyInPlay(state, "Alice", "aa", "Nephandus", 2);
    Object.assign(find(state, "M")!, { blood: 0 });
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("steals 1 LIFE from an ally, gaining a life", () => {
    const { state, engine } = game();
    const act = ids(engine).find((o) => o.startsWith("act:Succubus:sc") && o.endsWith("blood:ba"));
    expect(act).toBeDefined();
    runTrace(engine, [["Alice", act!]]);
    settle(engine, state);
    expect(find(state, "ba")!.blood).toBe(1);
    expect(find(state, "sc")!.blood).toBe(4);
  });

  it("can target a vampire with NO blood [RTR 20010711], and never her own minions", () => {
    const { engine } = game();
    const acts = ids(engine).filter((o) => o.startsWith("act:Succubus:sc"));
    expect(acts.some((o) => o.endsWith("blood:M"))).toBe(true);
    expect(acts.some((o) => o.endsWith("blood:aa"))).toBe(false);
    expect(acts.some((o) => o.endsWith("blood:V1"))).toBe(false);
  });

  it("NEGATIVE SPACE: Gregory Winter's arm still refuses an ally; a STEAL may name an empty vampire", () => {
    const state = threeSeatGame();
    allyInPlay(state, "Alice", "gw", "Gregory Winter", 4);
    allyInPlay(state, "Bob", "ba", "Nephandus", 2);
    Object.assign(find(state, "M")!, { blood: 0 });
    const acts = ids(new VtesEngine(state, testRegistry)).filter((o) =>
      o.startsWith("act:Gregory Winter:gw"),
    );
    expect(acts.some((o) => o.endsWith("blood:ba"))).toBe(false);
    // A steal may target a vampire with no blood [RTR 20010711]; only a
    // plain burn of one is futile (tremere-antitribu-design.md §6.7).
    expect(acts.some((o) => o.endsWith("blood:M"))).toBe(true);
    expect(acts.some((o) => o.endsWith("blood:W"))).toBe(true);
  });

  it("her hand strike is aggravated", () => {
    const { state, engine } = game();
    Object.assign(find(state, "W")!, { blood: 4, capacity: 5 });
    runTrace(engine, [["Alice", "bleed:sc"]]);
    take(engine, "Bob", "block:W");
    take(engine, "Alice", "strike:hand");
    settle(engine, state);
    const hit = state.eventLog.find(
      (e) => e.type === "DamageInflicted" && e.minion === "W" && e.source === "sc",
    );
    expect(hit?.type === "DamageInflicted" && hit.aggravated).toBe(true);
  });

  it("burns 1 life for +1 bleed during HER bleed, once", () => {
    const { state, engine } = game();
    expect(ids(engine).some((o) => o.includes("lifebleed"))).toBe(false); // no action yet
    runTrace(engine, [["Alice", "bleed:sc"]]);
    take(engine, "Alice", "ability:Succubus:sc:lifebleed");
    expect(find(state, "sc")!.blood).toBe(2);
    // Once each turn: the next time Alice decides in this action, it is gone.
    for (let i = 0; i < 20 && state.frames.some((f) => f.kind === "action"); i++) {
      const dp = engine.decision();
      if (dp?.seat === "Alice") {
        expect(dp.options.some((o) => o.id.includes("lifebleed"))).toBe(false);
      }
      step(engine);
    }
    expect(state.seats[1]!.pool).toBe(9); // 0 bleed + 1
  });

  it("NEGATIVE SPACE: not offered during another minion's bleed", () => {
    const { state, engine } = game();
    runTrace(engine, [["Alice", "bleed:V1"]]);
    for (let i = 0; i < 20 && state.frames.some((f) => f.kind === "action"); i++) {
      const dp = engine.decision();
      if (dp?.seat === "Alice") {
        expect(dp.options.some((o) => o.id.includes("lifebleed"))).toBe(false);
      }
      step(engine);
    }
  });
});

describe("Talaq, The Immortal (101930)", () => {
  it("plays cards requiring BASIC Quietus or Blood Sorcery — never superior", () => {
    const entry = testRegistry["Talaq, The Immortal"]!.allyEntry!(null);
    expect(entry.disciplines).toEqual({ qui: "basic", tha: "basic" });
    expect(entry.statics.maneuverPerCombat).toBe(1);
    expect(testRegistry["Talaq, The Immortal"]!.permanentTags).toContain("mage");
  });

  it("strikes for 1R", () => {
    const state = threeSeatGame();
    allyInPlay(state, "Alice", "tq", "Talaq, The Immortal", 3);
    Object.assign(find(state, "M")!, { blood: 4, capacity: 5 });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:tq"]]);
    take(engine, "Bob", "block:M");
    take(engine, "Alice", "ability:Talaq, The Immortal:tq:strike");
  });
});

describe("Carlton Van Wyk (100298)", () => {
  it("+1 intercept against a VAMPIRE's action, not an ally's", () => {
    for (const [actor, expected] of [
      ["V1", 1],
      ["aa", 0],
    ] as const) {
      const state = threeSeatGame();
      allyInPlay(state, "Bob", "cw", "Carlton Van Wyk", 2);
      allyInPlay(state, "Alice", "aa", "Nephandus", 2);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", `bleed:${actor}`]]);
      const af = state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no action");
      expect(currentIntercept(state, af.actionId, "cw")).toBe(expected);
    }
  });

  it("has a dodge strike once each combat", () => {
    const state = threeSeatGame();
    allyInPlay(state, "Bob", "cw", "Carlton Van Wyk", 2);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    take(engine, "Bob", "block:cw");
    take(engine, "Bob", "ability:Carlton Van Wyk:cw:grantstrike");
  });

  /** Alice controls Carlton; W diablerized in turn `when`, and Alice's
   *  last turn ended in turn `lastEnded`. */
  function discard(when: number, lastEnded: number) {
    const state = threeSeatGame();
    allyInPlay(state, "Alice", "cw", "Carlton Van Wyk", 2);
    const tf = state.frames[0]!;
    if (tf.kind === "turn") tf.turnNumber = 4;
    state.seats[0]!.lastTurnEnded = lastEnded;
    find(state, "W")!.lastDiablerieTurn = when;
    const engine = new VtesEngine(state, testRegistry);
    expect(toPhase(engine, state, "discard")).toBe(true);
    return { state, engine };
  }

  it("burns himself to burn a vampire who diablerized since your last turn", () => {
    const { state, engine } = discard(2, 1);
    const opt = ids(engine).find((o) => o.startsWith("choice:Carlton Van Wyk:cw:discardPhaseChoice:W"));
    expect(opt).toBeDefined();
    expect(ids(engine)).toContain("pass"); // "you can"
    runTrace(engine, [["Alice", opt!]]);
    expect(find(state, "W")).toBeUndefined();
    expect(find(state, "cw")).toBeUndefined();
  });

  it("counts a diablerie in YOUR CURRENT turn (the turn he is recruited) [ANK 20180517]", () => {
    const { engine } = discard(4, 1);
    expect(ids(engine).some((o) => o.startsWith("choice:Carlton Van Wyk:cw:discardPhaseChoice:W"))).toBe(true);
  });

  it("NEGATIVE SPACE: a diablerie in your LAST turn does not qualify [LSJ 20020429]", () => {
    const { state, engine } = discard(1, 1);
    expect(ids(engine).some((o) => o.includes("Carlton Van Wyk"))).toBe(false);
    expect(find(state, "cw")).toBeDefined();
  });
});

describe("Antonio d'Erlette (200116)", () => {
  function game(tweak: (s: GameState) => void = () => {}) {
    const state = threeSeatGame();
    const v1 = find(state, "V1")!;
    asVampire(v1, "Antonio d'Erlette (G4)");
    Object.assign(v1, { clan: "Tremere antitribu", sect: "sabbat", blood: 4, capacity: 5 });
    state.seats[0]!.library.push(
      { id: "L1", name: "Nephandus" },
      { id: "L2", name: "Outcast Mage" },
      { id: "L3", name: "Succubus" },
    );
    state.seats[0]!.hand.push({ id: "H1", name: "Talaq, The Immortal" });
    tweak(state);
    const engine = new VtesEngine(state, testRegistry);
    expect(toPhase(engine, state, "influence")).toBe(true);
    const tf = state.frames[0]!;
    if (tf.kind === "turn") tf.transfersLeft = 4;
    return { state, engine };
  }

  const FETCH = "ability:Antonio d'Erlette (G4):V1:fetchally";

  it("4 transfers: puts a mage ally he could play into play, paying its cost", () => {
    const { state, engine } = game();
    expect(ids(engine)).toContain(FETCH);
    runTrace(engine, [["Alice", FETCH]]);
    const picks = ids(engine).filter((o) => o.includes(":fetchAlly:"));
    expect(picks.some((o) => o.endsWith(":L1"))).toBe(true); // Nephandus, library
    expect(picks.some((o) => o.endsWith(":H1"))).toBe(true); // Talaq, hand
    expect(picks.some((o) => o.endsWith(":L2"))).toBe(false); // Outcast Mage: Tremere only
    expect(picks.some((o) => o.endsWith(":L3"))).toBe(false); // Succubus: a demon
    expect(picks.some((o) => o.endsWith(":none"))).toBe(true);
    runTrace(engine, [["Alice", picks.find((o) => o.endsWith(":L1"))!]]);
    const neph = state.seats[0]!.minions.find((m) => m.name === "Nephandus");
    expect(neph?.kind).toBe("ally");
    expect(neph?.blood).toBe(2);
    expect(state.seats[0]!.pool).toBe(8);
    expect(state.seats[0]!.library.some((c) => c.id === "L1")).toBe(false);
    const tf = state.frames[0]!;
    expect(tf.kind === "turn" ? tf.transfersLeft : -1).toBe(0);
  });

  it("finding nothing still spends the transfers", () => {
    const { state, engine } = game();
    runTrace(engine, [["Alice", FETCH]]);
    runTrace(engine, [["Alice", ids(engine).find((o) => o.endsWith(":none"))!]]);
    expect(state.seats[0]!.minions).toHaveLength(1);
    expect(state.seats[0]!.pool).toBe(10);
  });

  it("'ready' is not 'unlocked': a LOCKED Antonio is still ready (p. 34)", () => {
    const locked = game((s) => {
      find(s, "V1")!.locked = true;
    });
    expect(ids(locked.engine)).toContain(FETCH);
  });

  it("NEGATIVE SPACE: not while he is in torpor, nor with fewer than 4 transfers", () => {
    // Set AFTER the walk to the influence phase, which would otherwise
    // take the minion phase's "leave torpor" on the way.
    const torpid = game();
    find(torpid.state, "V1")!.inTorpor = true;
    expect(ids(torpid.engine)).not.toContain(FETCH);
    const short = game();
    const tf = short.state.frames[0]!;
    if (tf.kind === "turn") tf.transfersLeft = 3;
    expect(ids(short.engine)).not.toContain(FETCH);
  });
});

describe("The Unmasking (102079)", () => {
  it("is played as a Gehenna event and carries its aura into play", () => {
    const state = threeSeatGame();
    state.seats[0]!.hand.push({ id: "um", name: "The Unmasking" });
    const engine = new VtesEngine(state, testRegistry);
    expect(toPhase(engine, state, "discard")).toBe(true);
    take(engine, "Alice", "play:The Unmasking");
    // It waits in its as-played window before it resolves.
    for (let i = 0; i < 20 && !state.eventLog.some((e) => e.type === "CardResolved"); i++) {
      step(engine);
    }
    const entry = state.seats[0]!.permanents.find((p) => p.card.name === "The Unmasking");
    expect(entry?.aura?.kind).toBe("ally");
    expect(entry?.tags).toContain("gehenna");
  });

  it("allies get +1 intercept against a vampire's action, not an ally's; vampires get none", () => {
    for (const [actor, expected] of [
      ["V1", 1],
      ["aa", 0],
    ] as const) {
      const state = threeSeatGame();
      state.seats[2]!.permanents.push({
        card: { id: "um", name: "The Unmasking" },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["event", "gehenna"],
        aura: {
          scope: "global",
          kind: "ally",
          conditional: [{ intercept: 1, actingMinion: { kind: "vampire" } }],
        },
      });
      allyInPlay(state, "Bob", "ba", "Talaq, The Immortal", 3);
      allyInPlay(state, "Alice", "aa", "Nephandus", 2);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", `bleed:${actor}`]]);
      const af = state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no action");
      expect(currentIntercept(state, af.actionId, "ba")).toBe(expected);
      expect(currentIntercept(state, af.actionId, "W")).toBe(0);
    }
  });
});
