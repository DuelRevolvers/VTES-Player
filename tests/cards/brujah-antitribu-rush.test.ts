/**
 * Bundle C, wave 134 — entering combat as an action
 * (docs/brujah-antitribu-design.md §6): Amelia (200071), Salinger (201225),
 * Dogs of War (100569), Vendetta (102101), Alessandro Garcia (200046) and
 * Hugo (200610).
 *
 * In every fixture Alice's prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, currentBleed, currentIntercept, currentStealth } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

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

function entry(id: string, name: string, controller: string, over: Partial<PermanentInPlay> = {}): PermanentInPlay {
  return {
    card: { id, name },
    controller,
    owner: controller,
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [name],
    ...over,
  };
}

/** Vendetta already on `m`, controlled by `controller`. */
function withVendetta(m: MinionState, controller: string): void {
  m.attached.push(
    entry("vend", "Vendetta", controller, {
      statics: { opposingStrengthBonus: { amount: 1, clan: "Brujah antitribu" } },
      tags: ["Vendetta"],
    }),
  );
}

function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** Step, preferring to do nothing, until `prefix` is offered. */
function walkTo(engine: VtesEngine, prefix: string, limit = 140): boolean {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
    const pick =
      dp.options.find((o) => o.id === "pass") ??
      dp.options.find((o) => o.id === "end") ??
      dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  return false;
}

/** Walk to Alice's minion phase, where `bleed:V1` is offered. */
function minionPhase(state: GameState): VtesEngine {
  const engine = new VtesEngine(state, testRegistry);
  if (!walkTo(engine, "bleed:V1")) throw new Error("no minion phase");
  return engine;
}

function actionFrame(state: GameState) {
  const af = state.frames.find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action");
  return af;
}

/**
 * Alice's V1 rushes Bob's W with Hunter's Mark and both hand strike; report
 * the damage W took.
 */
function duelDamage(setUp: (s: GameState) => void): number {
  const state = threeSeatGame();
  const v1 = state.seats[0]!.minions[0]!;
  v1.disciplines = { cel: "basic", tha: "basic" };
  v1.blood = 4;
  const w = state.seats[1]!.minions[0]!;
  w.blood = 8;
  w.capacity = 8;
  setUp(state);
  state.seats[0]!.hand.push({ id: "rush9", name: "Hunter's Mark" });
  const engine = new VtesEngine(state, testRegistry);
  if (!walkTo(engine, "play:Hunter's Mark")) throw new Error("no rush");
  const rush = optionIds(engine).find((o) => o.startsWith("play:Hunter's Mark") && o.includes(":W:"));
  if (!rush) throw new Error("no rush at W");
  runTrace(engine, [["Alice", rush]]);
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (state.eventLog.some((e) => e.type === "CombatEnded")) break;
    const pick =
      dp.options.find((o) => o.id === "strike:hand") ??
      dp.options.find((o) => o.id === "press:end") ??
      dp.options.find((o) => o.id === "pass") ??
      dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  const hit = state.eventLog.find(
    (e) => e.type === "DamageInflicted" && e.minion === "W" && e.source === "V1",
  );
  return hit && hit.type === "DamageInflicted" ? hit.amount : 0;
}

// ---------------------------------------------------------------------------
// Amelia
// ---------------------------------------------------------------------------

describe("Amelia (200071) — a +1 stealth rush on a younger rival", () => {
  function game() {
    const state = threeSeatGame();
    asVampire(find(state, "V1"), "Amelia (G2)");
    find(state, "W").capacity = 3;
    find(state, "M").capacity = 4;
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 2 }));
    return { state, engine: minionPhase(state) };
  }
  const rushes = (engine: VtesEngine) =>
    optionIds(engine).filter((o) => o.startsWith("act:Amelia (G2):V1:rush:V1:"));

  it("is offered against another Methuselah's vampire of capacity 3, with +1 stealth", () => {
    const { state, engine } = game();
    const ids = rushes(engine);
    expect(ids).toContain("act:Amelia (G2):V1:rush:V1:W");
    runTrace(engine, [["Alice", "act:Amelia (G2):V1:rush:V1:W"]]);
    expect(currentStealth(state, actionFrame(state).actionId)).toBe(1);
  });

  it("NEGATIVE SPACE: not against capacity 4, nor against her own side's", () => {
    const { engine } = game();
    const ids = rushes(engine);
    expect(ids).not.toContain("act:Amelia (G2):V1:rush:V1:M");
    expect(ids).not.toContain("act:Amelia (G2):V1:rush:V1:V2");
  });
});

// ---------------------------------------------------------------------------
// Salinger
// ---------------------------------------------------------------------------

describe("Salinger (201225) — a rush on any rival Lasombra or Tzimisce; +1 bleed", () => {
  function game() {
    const state = threeSeatGame();
    asVampire(find(state, "V1"), "Salinger (G2)");
    find(state, "W").clan = "Lasombra";
    find(state, "M").clan = "Tzimisce";
    find(state, "N").clan = "Brujah antitribu";
    seat(state, "Carol").minions.push(
      makeMinion("T", "Carol", { clan: "Lasombra", inTorpor: true, blood: 0 }),
    );
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Lasombra" }));
    return { state, engine: minionPhase(state) };
  }
  const rushes = (engine: VtesEngine) =>
    optionIds(engine).filter((o) => o.startsWith("act:Salinger (G2):V1:rush:V1:"));

  it("is offered against a ready Lasombra and a ready Tzimisce of another seat", () => {
    const { engine } = game();
    expect(rushes(engine).sort()).toEqual([
      "act:Salinger (G2):V1:rush:V1:M",
      "act:Salinger (G2):V1:rush:V1:W",
    ]);
  });

  it("NEGATIVE SPACE: not a Brujah antitribu, not one in torpor, not his own side's", () => {
    const { engine } = game();
    const ids = rushes(engine);
    expect(ids).not.toContain("act:Salinger (G2):V1:rush:V1:N");
    expect(ids).not.toContain("act:Salinger (G2):V1:rush:V1:T");
    expect(ids).not.toContain("act:Salinger (G2):V1:rush:V1:V2");
  });

  it("bleeds for 2", () => {
    const { state, engine } = game();
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(currentBleed(state, actionFrame(state))).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Alessandro Garcia and Hugo
// ---------------------------------------------------------------------------

describe("Alessandro Garcia (200046) — +1 strength against a Lasombra", () => {
  it("hits a Lasombra harder, and a Tzimisce normally", () => {
    const vsLasombra = duelDamage((s) => {
      asVampire(s.seats[0]!.minions[0]!, "Alessandro Garcia (G4)");
      s.seats[1]!.minions[0]!.clan = "Lasombra";
    });
    const vsTzimisce = duelDamage((s) => {
      asVampire(s.seats[0]!.minions[0]!, "Alessandro Garcia (G4)");
      s.seats[1]!.minions[0]!.clan = "Tzimisce";
    });
    expect(vsLasombra).toBe(vsTzimisce + 1);
  });
});

describe("Hugo (200610) — −1 intercept against Lasombra and Tzimisce", () => {
  function hugoIntercept(actorClan: string): number {
    const state = threeSeatGame();
    const hugo = asVampire(find(state, "W"), "Hugo (G2)");
    hugo.attached.push(entry("radio", "KRCG News Radio", "Bob", { statics: { intercept: 1 }, tags: ["location"] }));
    find(state, "V1").clan = actorClan;
    const engine = minionPhase(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    return currentIntercept(state, actionFrame(state).actionId, "W");
  }

  it("loses a point against a Lasombra and against a Tzimisce", () => {
    const base = hugoIntercept("Brujah");
    expect(hugoIntercept("Lasombra")).toBe(base - 1);
    expect(hugoIntercept("Tzimisce")).toBe(base - 1);
  });

  it("NEGATIVE SPACE: none against a Brujah acting", () => {
    expect(hugoIntercept("Brujah")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Dogs of War
// ---------------------------------------------------------------------------

describe("Dogs of War (100569) — the referendum and its rush", () => {
  it("passes into play", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), {
      clan: "Brujah antitribu",
      sect: "sabbat",
      title: "archbishop",
      blood: 4,
      capacity: 7,
    });
    seat(state, "Alice").hand.push({ id: "dw", name: "Dogs of War" });
    const engine = minionPhase(state);
    const call = optionIds(engine).find((o) => o.startsWith("play:Dogs of War"));
    expect(call, "Dogs of War never offered").toBeDefined();
    runTrace(engine, [["Alice", call!]]);
    // Until only the turn frame is left: the card's as-played window comes
    // BEFORE its action frame exists.
    for (let i = 0; i < 80 && !state.frames.every((f) => f.kind === "turn"); i++) {
      const dp = engine.decision();
      if (!dp) break;
      const pick =
        dp.options.find((o) => o.id.endsWith(":for")) ??
        dp.options.find((o) => o.id === "pass") ??
        dp.options.find((o) => o.id.startsWith("terms:")) ??
        dp.options[0]!;
      runTrace(engine, [[dp.seat, pick.id]]);
    }
    expect(seat(state, "Alice").permanents.map((p) => p.card.name)).toContain("Dogs of War");
  });

  function inPlay() {
    const state = threeSeatGame();
    find(state, "V1").clan = "Brujah antitribu";
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Brujah" }));
    seat(state, "Alice").permanents.push(entry("dw", "Dogs of War", "Alice"));
    find(state, "M").inTorpor = true;
    return { state, engine: minionPhase(state) };
  }

  it("a Brujah antitribu may enter combat with a ready minion", () => {
    const { engine } = inPlay();
    const ids = optionIds(engine).filter((o) => o.startsWith("act:Dogs of War:dw:rush:"));
    expect(ids).toContain("act:Dogs of War:dw:rush:V1:W");
    expect(ids).toContain("act:Dogs of War:dw:rush:V1:N");
  });

  it("NEGATIVE SPACE: not another clan, and not into torpor", () => {
    const { engine } = inPlay();
    const ids = optionIds(engine).filter((o) => o.startsWith("act:Dogs of War:dw:rush:"));
    expect(ids.some((o) => o.includes(":rush:V2:"))).toBe(false);
    expect(ids).not.toContain("act:Dogs of War:dw:rush:V1:M");
  });

  it("any vampire may call the referendum to burn it", () => {
    const { engine } = inPlay();
    const burns = optionIds(engine).filter(
      (o) => o.startsWith("act:Dogs of War:dw:") && !o.includes(":rush:"),
    );
    expect(burns.some((o) => o.endsWith(":V1"))).toBe(true);
    expect(burns.some((o) => o.endsWith(":V2"))).toBe(true);
  });
});

describe("Dogs of War (100569) — burn it to cancel a blood hunt on a Brujah antitribu", () => {
  /** Alice's V1 diablerizes Bob's torpid W; Carol's prince votes for the hunt. */
  function game(clan: string) {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { clan, sect: "sabbat", capacity: 6, blood: 4 });
    Object.assign(find(state, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    Object.assign(find(state, "N"), { title: "prince" });
    seat(state, "Alice").permanents.push(entry("dw", "Dogs of War", "Alice"));
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:W");
    return { state, engine };
  }

  function drive(engine: VtesEngine, state: GameState, take?: string): boolean {
    let tookIt = false;
    for (let i = 0; i < 60; i++) {
      if (state.frames.every((f) => f.kind === "turn")) return tookIt;
      const dp = engine.decision();
      if (!dp) return tookIt;
      const wanted = take ? dp.options.find((o) => o.id.startsWith(take)) : undefined;
      if (wanted) tookIt = true;
      const pick =
        wanted ??
        dp.options.find((o) => o.id.endsWith(":for")) ??
        dp.options.find((o) => o.id === "pass") ??
        dp.options.find((o) => o.id === "end") ??
        dp.options.find((o) => o.id.startsWith("choice:"));
      if (!pick) return tookIt;
      engine.choose(pick.id);
    }
    return tookIt;
  }

  it("cancels the hunt and burns itself", () => {
    const { state, engine } = game("Brujah antitribu");
    expect(drive(engine, state, "ability:Dogs of War:dw:cancelHunt"), "never offered").toBe(true);
    expect(state.eventLog.some((e) => e.type === "ReferendumResolved")).toBe(true);
    expect(state.seats.flatMap((s) => s.minions).some((m) => m.id === "V1")).toBe(true);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "dw")).toBe(false);
  });

  it("NEGATIVE SPACE: not offered on a blood hunt against another clan", () => {
    const { state, engine } = game("Brujah");
    expect(drive(engine, state, "ability:Dogs of War")).toBe(false);
    expect(state.seats.flatMap((s) => s.minions).some((m) => m.id === "V1")).toBe(false);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "dw")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Vendetta
// ---------------------------------------------------------------------------

describe("Vendetta (102101) — played when you are bled for more than 2", () => {
  /** Alice's V1 bleeds Bob for `amount`; Bob's M holds Vendetta. */
  function bleed(amount: number, mClan = "Brujah antitribu") {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { bleedAmount: amount, blood: 3 });
    Object.assign(find(state, "M"), { clan: mClan, blood: 3 });
    seat(state, "Bob").hand.push({ id: "vd", name: "Vendetta" });
    const engine = minionPhase(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    return { state, engine };
  }

  function offered(engine: VtesEngine, prefix: string, limit = 40): string | null {
    for (let i = 0; i < limit; i++) {
      const dp = engine.decision();
      if (!dp) return null;
      const hit = dp.options.find((o) => o.id.startsWith(prefix));
      if (hit) return hit.id;
      const pick = dp.options.find((o) => o.id === "pass");
      if (!pick) return null;
      engine.choose(pick.id);
    }
    return null;
  }

  it("lands on the acting minion after a successful bleed for 3, still Bob's card", () => {
    const { state, engine } = bleed(3);
    const id = offered(engine, "play:Vendetta");
    expect(id, "never offered").not.toBeNull();
    engine.choose(id!);
    for (let i = 0; i < 6; i++) {
      const dp = engine.decision();
      if (!dp || dp.window !== "card.asPlayed") break;
      engine.choose("pass");
    }
    const on = find(state, "V1").attached.find((p) => p.card.id === "vd");
    expect(on, "Vendetta is not on V1").toBeDefined();
    expect(on!.controller).toBe("Bob");
    expect(seat(state, "Bob").ashHeap?.some((c) => c.id === "vd") ?? false).toBe(false);
  });

  it("NEGATIVE SPACE: not for a bleed of 2", () => {
    const { engine } = bleed(2);
    expect(offered(engine, "play:Vendetta")).toBeNull();
  });

  it("NEGATIVE SPACE: not by a vampire of another clan", () => {
    const { engine } = bleed(3, "Brujah");
    expect(offered(engine, "play:Vendetta")).toBeNull();
  });

  it("NEGATIVE SPACE: not after a blocked bleed", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { bleedAmount: 3, blood: 3 });
    Object.assign(find(state, "M"), { clan: "Brujah antitribu", blood: 3 });
    seat(state, "Bob").hand.push({ id: "vd", name: "Vendetta" });
    const engine = minionPhase(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    if (!walkTo(engine, "block:M")) throw new Error("no block");
    runTrace(engine, [["Bob", "block:M"]]);
    for (let i = 0; i < 60 && state.frames.some((f) => f.kind === "action"); i++) {
      const dp = engine.decision();
      if (!dp) break;
      expect(dp.options.some((o) => o.id.startsWith("play:Vendetta"))).toBe(false);
      const pick =
        dp.options.find((o) => o.id === "pass") ??
        dp.options.find((o) => o.id === "strike:hand") ??
        dp.options.find((o) => o.id.startsWith("press:end")) ??
        dp.options[0]!;
      runTrace(engine, [[dp.seat, pick.id]]);
    }
  });
});

describe("Vendetta (102101) — in play on its minion", () => {
  function onW() {
    const state = threeSeatGame();
    withVendetta(find(state, "W"), "Carol");
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Brujah antitribu" }));
    seat(state, "Alice").minions.push(makeMinion("V3", "Alice", { clan: "Brujah" }));
    return state;
  }

  it("any ready Brujah antitribu may enter combat with its minion, whoever controls the card", () => {
    const state = onW();
    const engine = minionPhase(state);
    expect(optionIds(engine)).toContain("act:Vendetta:vend:rush:V2:W");
  });

  it("NEGATIVE SPACE: not another clan, and not once the minion is in torpor", () => {
    const state = onW();
    const engine = minionPhase(state);
    expect(optionIds(engine).some((o) => o.startsWith("act:Vendetta:vend:rush:V3:"))).toBe(false);
    const state2 = onW();
    find(state2, "W").inTorpor = true;
    const engine2 = minionPhase(state2);
    expect(optionIds(engine2).some((o) => o.startsWith("act:Vendetta:vend:rush:"))).toBe(false);
  });

  it("a Brujah antitribu gets +1 strength in combat with its minion; another clan doesn't", () => {
    const brujahAnti = duelDamage((s) => {
      s.seats[0]!.minions[0]!.clan = "Brujah antitribu";
      withVendetta(s.seats[1]!.minions[0]!, "Carol");
    });
    const brujah = duelDamage((s) => {
      s.seats[0]!.minions[0]!.clan = "Brujah";
      withVendetta(s.seats[1]!.minions[0]!, "Carol");
    });
    expect(brujahAnti).toBe(brujah + 1);
  });

  it("burns when its minion goes to torpor", () => {
    let captured: GameState | null = null;
    duelDamage((s) => {
      captured = s;
      s.seats[0]!.minions[0]!.strength = 3;
      // After duelDamage's own defaults, so W falls to the one strike.
      s.seats[1]!.minions[0]!.blood = 1;
      withVendetta(s.seats[1]!.minions[0]!, "Carol");
    });
    const state = captured as GameState | null;
    if (!state) throw new Error("no state");
    const w = find(state, "W");
    expect(w.inTorpor, "W never went to torpor").toBe(true);
    expect(w.attached.some((p) => p.card.id === "vend")).toBe(false);
  });

  it("NEGATIVE SPACE: stays on a minion that survives the combat", () => {
    let captured: GameState | null = null;
    duelDamage((s) => {
      captured = s;
      withVendetta(s.seats[1]!.minions[0]!, "Carol");
    });
    const state = captured as GameState | null;
    if (!state) throw new Error("no state");
    expect(find(state, "W").attached.some((p) => p.card.id === "vend")).toBe(true);
  });
});
