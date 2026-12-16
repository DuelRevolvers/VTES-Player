/**
 * Bundle F wave F4 — intercept and unlocking to block
 * (docs/malkavian-design.md §9).
 *
 * Babble (100122), Random Patterns (101540), Communal Haven: Temple
 * (100386), General Perfidio Díos (200500).
 *
 * Each positive case sits beside the negatives that would catch a gate
 * written too wide: the wrong minion, the wrong window, the wrong target.
 */

import { describe, expect, it } from "vitest";
import supported from "../../config/supported.json";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { currentIntercept } from "../../src/engine/derived.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string): GameState["seats"][number] {
  const s = state.seats.find((x) => x.id === id);
  if (!s) throw new Error(`no seat ${id}`);
  return s;
}
function optionIds(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function actionId(state: GameState): string {
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  if (!af || af.kind !== "action") throw new Error("no action frame");
  return af.actionId;
}
/** Give the live action +N stealth, so intercept is needed (p. 26). */
function addStealth(state: GameState, n: number): void {
  state.eventLog.push({ type: "StealthModified", actionId: actionId(state), delta: n, source: "test" });
}
const entry = (id: string, name: string, extra: Partial<PermanentInPlay> = {}): PermanentInPlay => ({
  card: { id, name },
  locked: false,
  usedThisPhase: false,
  statics: {},
  tags: [],
  ...extra,
});
/** Put a real crypt card's ability onto a minion, as a dealt deck does. */
function asVampire(m: MinionState, cryptName: string): MinionState {
  const e = testRegistry[cryptName]?.cryptEntry?.();
  if (!e) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: e.statics,
    tags: e.tags,
    ...(e.aura ? { aura: e.aura } : {}),
  });
  return m;
}
/** Play an option, then pass its as-played round until it resolves. */
function play(engine: VtesEngine, state: GameState, who: string, id: string): void {
  runTrace(engine, [[who, id]]);
  for (let i = 0; i < 10 && state.frames.at(-1)?.kind === "cardPlay"; i++) {
    const dp = engine.decision();
    if (!dp) break;
    runTrace(engine, [[dp.seat, "pass"]]);
  }
  expect(state.frames.at(-1)?.kind).not.toBe("cardPlay");
}
/** Pass until `seatId` holds the impulse with `option` on offer. */
function passUntil(engine: VtesEngine, seatId: string, option: string, limit = 20): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (dp.seat === seatId && dp.options.some((o) => o.id === option)) return;
    runTrace(engine, [[dp.seat, "pass"]]);
  }
  throw new Error(`${seatId} never offered ${option}`);
}
function walkTo(engine: VtesEngine, prefix: string, limit = 120): boolean {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  return false;
}

/** Alice's V1 bleeds Bob; Alice and Bob have passed the announcement, so
 *  Bob holds the impulse in state A. */
const BLEED_TO_BOB_A: Array<[string, string]> = [
  ["Alice", "bleed:V1"],
  ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ["Alice", "pass"],
];

describe("F4 admission", () => {
  it("all four are supported", () => {
    for (const id of [100122, 101540, 100386, 200500]) {
      expect((supported as Record<string, boolean>)[String(id)], String(id)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------

describe("Babble (100122)", () => {
  const babble = { id: "bb", name: "Babble" };

  /** Bob's M attempts to block a +1 stealth bleed; Bob's W holds Babble. */
  function intoBlock(dem: "basic" | "superior"): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    Object.assign(find(state, "W"), { disciplines: { dem }, blood: 3 });
    seat(state, "Bob").hand.push(babble);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [...BLEED_TO_BOB_A, ["Bob", "block:M"]]);
    addStealth(state, 1);
    runTrace(engine, [["Alice", "pass"]]);
    return { state, engine };
  }

  it("[dem] another minion gives the blocker +1 intercept", () => {
    const { state, engine } = intoBlock("basic");
    const ids = optionIds(engine).filter((o) => o.startsWith("play:Babble"));
    expect(ids).toEqual(["play:Babble:basic:W:M:bb"]);
    const aid = actionId(state);
    expect(currentIntercept(state, aid, "M")).toBe(0);
    play(engine, state, "Bob", ids[0]!);
    expect(currentIntercept(state, aid, "M")).toBe(1);
    expect(currentIntercept(state, aid, "W")).toBe(0); // not the reactor's
  });

  it("[dem] not by the blocker itself, and not when intercept is not needed", () => {
    // The blocker holds the only Dementation: nobody else can play it.
    const state = threeSeatGame();
    Object.assign(find(state, "M"), { disciplines: { dem: "basic" } });
    seat(state, "Bob").hand.push(babble);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [...BLEED_TO_BOB_A, ["Bob", "block:M"]]);
    addStealth(state, 1);
    runTrace(engine, [["Alice", "pass"]]);
    expect(engine.decision()?.seat).toBe("Bob");
    expect(optionIds(engine).some((o) => o.startsWith("play:Babble"))).toBe(false);

    // Stealth 0 against intercept 0: the block already holds.
    const s2 = threeSeatGame();
    Object.assign(find(s2, "W"), { disciplines: { dem: "basic" } });
    seat(s2, "Bob").hand.push(babble);
    const e2 = new VtesEngine(s2, testRegistry);
    runTrace(e2, [...BLEED_TO_BOB_A, ["Bob", "block:M"], ["Alice", "pass"]]);
    expect(e2.decision()?.seat).toBe("Bob");
    expect(optionIds(e2).some((o) => o.startsWith("play:Babble"))).toBe(false);
  });

  it("[DEM] locks the reactor to unlock another ready minion, which can then block", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "W"), { disciplines: { dem: "superior" }, blood: 3 });
    find(state, "M").locked = true;
    seat(state, "Bob").hand.push(babble);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, BLEED_TO_BOB_A);
    const ids = optionIds(engine).filter((o) => o.startsWith("play:Babble:superior"));
    // Bob's locked M and Alice's acting (locked) V1 — any Methuselah's.
    expect(ids.sort()).toEqual(["play:Babble:superior:W:M:bb", "play:Babble:superior:W:V1:bb"]);
    expect(optionIds(engine)).not.toContain("block:M");
    play(engine, state, "Bob", "play:Babble:superior:W:M:bb");
    expect(find(state, "W").locked).toBe(true);
    expect(find(state, "M").locked).toBe(false);
    expect(walkTo(engine, "block:M")).toBe(true);
    expect(optionIds(engine)).not.toContain("block:W");
  });

  it("[DEM] not on an unlocked or torpid minion, nor during a block attempt", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "W"), { disciplines: { dem: "superior" } });
    Object.assign(find(state, "N"), { locked: true, inTorpor: true });
    seat(state, "Bob").hand.push(babble);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, BLEED_TO_BOB_A);
    const ids = optionIds(engine).filter((o) => o.startsWith("play:Babble:superior"));
    // V1 (acting, locked) is the only locked ready minion; M is unlocked
    // and N is in torpor.
    expect(ids).toEqual(["play:Babble:superior:W:V1:bb"]);

    const { engine: e2 } = intoBlock("superior");
    expect(optionIds(e2).some((o) => o.startsWith("play:Babble:superior"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Random Patterns (101540)", () => {
  const rp = { id: "rp", name: "Random Patterns" };

  it("[aus][dem] reaction: the blocker gets +1 intercept; needs BOTH Disciplines", () => {
    const run = (disc: Record<string, "basic" | "superior">): { state: GameState; engine: VtesEngine } => {
      const state = threeSeatGame();
      Object.assign(find(state, "M"), { disciplines: disc });
      seat(state, "Bob").hand.push(rp);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [...BLEED_TO_BOB_A, ["Bob", "block:M"]]);
      addStealth(state, 1);
      runTrace(engine, [["Alice", "pass"]]);
      return { state, engine };
    };
    const { state, engine } = run({ aus: "basic", dem: "basic" });
    const ids = optionIds(engine).filter((o) => o.startsWith("play:Random Patterns"));
    expect(ids).toEqual(["play:Random Patterns:basic:M:rp"]);
    play(engine, state, "Bob", ids[0]!);
    expect(currentIntercept(state, actionId(state), "M")).toBe(1);

    for (const only of [{ aus: "basic" as const }, { dem: "basic" as const }]) {
      const { engine: e } = run(only);
      expect(optionIds(e).some((o) => o.startsWith("play:Random Patterns")), JSON.stringify(only)).toBe(false);
    }
  });

  it("[AUS][DEM] action modifier: the blocking minion gets -1 intercept; not before a block", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { disciplines: { aus: "superior", dem: "superior" }, blood: 3 });
    seat(state, "Alice").hand.push(rp);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(optionIds(engine).some((o) => o.startsWith("play:Random Patterns"))).toBe(false);
    runTrace(engine, [["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], ["Alice", "pass"], ["Bob", "block:M"]]);
    expect(engine.decision()?.seat).toBe("Alice");
    const ids = optionIds(engine).filter((o) => o.startsWith("play:Random Patterns"));
    // Only the superior half: the basic is a reaction, never the actor's.
    expect(ids).toEqual(["play:Random Patterns:superior:V1:rp"]);
    play(engine, state, "Alice", ids[0]!);
    expect(currentIntercept(state, actionId(state), "M")).toBe(-1);
  });
});

// ---------------------------------------------------------------------------

describe("Martinelli's Ring and the two [dem] cards (§9.4)", () => {
  /** The Ring's real statics, asserted present so no case passes empty. */
  function ring(state: GameState, id: string): void {
    const h = testRegistry["Martinelli's Ring"];
    expect(h?.permanentStatics?.barsCardsRequiring?.disciplines).toContain("dem");
    find(state, id).attached.push(
      entry(`ring-${id}`, "Martinelli's Ring", { statics: h!.permanentStatics!, tags: h!.permanentTags ?? [] }),
    );
  }
  /** Bob's M blocks a +1 stealth bleed; `setup` runs before the engine. */
  function blocking(setup: (state: GameState) => void): VtesEngine {
    const state = threeSeatGame();
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [...BLEED_TO_BOB_A, ["Bob", "block:M"]]);
    addStealth(state, 1);
    runTrace(engine, [["Alice", "pass"]]);
    return engine;
  }
  const offered = (engine: VtesEngine, prefix: string): string[] =>
    optionIds(engine).filter((o) => o.startsWith(prefix));

  it("Babble [dem]: not onto a bearing blocker; a bearing reactor may give it", () => {
    const base = (s: GameState): void => {
      Object.assign(find(s, "W"), { disciplines: { dem: "basic" } });
      seat(s, "Bob").hand.push({ id: "bb", name: "Babble" });
    };
    expect(offered(blocking((s) => { base(s); ring(s, "M"); }), "play:Babble")).toEqual([]);
    expect(offered(blocking((s) => { base(s); ring(s, "W"); }), "play:Babble")).toEqual(["play:Babble:basic:W:M:bb"]);
  });

  it("Babble [DEM]: a bearer can't lock itself for it, nor be the one unlocked", () => {
    const run = (bearer: string): string[] => {
      const state = threeSeatGame();
      Object.assign(find(state, "W"), { disciplines: { dem: "superior" } });
      find(state, "M").locked = true;
      seat(state, "Bob").hand.push({ id: "bb", name: "Babble" });
      ring(state, bearer);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, BLEED_TO_BOB_A);
      return offered(engine, "play:Babble:superior");
    };
    expect(run("W")).toEqual([]);
    expect(run("M")).toEqual(["play:Babble:superior:W:V1:bb"]);
  });

  it("Random Patterns: not for a bearing blocker, a bearing actor, or onto a bearing blocker", () => {
    const rp = { id: "rp", name: "Random Patterns" };
    // Reaction half, the bearer's own intercept.
    expect(
      offered(
        blocking((s) => {
          Object.assign(find(s, "M"), { disciplines: { aus: "basic", dem: "basic" } });
          seat(s, "Bob").hand.push(rp);
          ring(s, "M");
        }),
        "play:Random Patterns",
      ),
    ).toEqual([]);
    // Modifier half: the actor's own action, then a blocker who bears it.
    const modifier = (bearer: string): string[] => {
      const state = threeSeatGame();
      Object.assign(find(state, "V1"), { disciplines: { aus: "superior", dem: "superior" }, blood: 3 });
      seat(state, "Alice").hand.push(rp);
      ring(state, bearer);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [...BLEED_TO_BOB_A, ["Bob", "block:M"]]);
      expect(engine.decision()?.seat).toBe("Alice");
      return offered(engine, "play:Random Patterns");
    };
    expect(modifier("V1")).toEqual([]);
    expect(modifier("M")).toEqual([]);
    expect(modifier("W")).toEqual(["play:Random Patterns:superior:V1:rp"]); // control
  });
});

// ---------------------------------------------------------------------------

describe("Communal Haven: Temple (100386)", () => {
  const AURA = {
    scope: "controller" as const,
    sect: "sabbat" as const,
    kind: "vampire" as const,
    conditional: [
      { intercept: 1, targetMinion: { kind: "vampire" as const, sect: "sabbat" as const, ownedByBearerController: true } },
    ],
  };
  const temple = (holder: GameState["seats"][number]): void => {
    holder.permanents.push(entry(`ht-${holder.id}`, "Communal Haven: Temple", { tags: ["location"], aura: AURA }));
  };

  it("enters play as a location with its aura, one per Methuselah and no contest", () => {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "t1", name: "Communal Haven: Temple" }, { id: "t2", name: "Communal Haven: Temple" });
    temple(seat(state, "Bob")); // Bob's copy does not stop Alice's
    const engine = new VtesEngine(state, testRegistry);
    expect(walkTo(engine, "play:Communal Haven: Temple")).toBe(true);
    const first = optionIds(engine).find((o) => o.startsWith("play:Communal Haven: Temple"))!;
    play(engine, state, "Alice", first);
    const mine = seat(state, "Alice").permanents.filter((p) => p.card.name === "Communal Haven: Temple");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.tags).toContain("location");
    expect(mine[0]!.aura).toEqual(AURA);
    // A second copy is not offered while the first is in play, and the
    // two seats' copies are not contested.
    expect(optionIds(engine).some((o) => o.startsWith("play:Communal Haven: Temple"))).toBe(false);
    expect(seat(state, "Bob").permanents.some((p) => p.card.name === "Communal Haven: Temple")).toBe(true);
    expect(state.seats.every((s) => (s.contested ?? []).length === 0)).toBe(true);
  });

  /** Alice's V1 diablerizes Bob's torpid M; returns W's intercept. */
  function wInterceptVsDiablerie(setup: (state: GameState) => void): number {
    const state = threeSeatGame();
    Object.assign(find(state, "M"), { inTorpor: true, sect: "sabbat" });
    Object.assign(find(state, "W"), { sect: "sabbat" });
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:M");
    return currentIntercept(state, actionId(state), "W");
  }

  it("+1 intercept for your Sabbat vampire against an action at your Sabbat vampire", () => {
    expect(wInterceptVsDiablerie((s) => temple(seat(s, "Bob")))).toBe(1);
    // Controls: no Temple; the Temple is another Methuselah's.
    expect(wInterceptVsDiablerie(() => {})).toBe(0);
    expect(wInterceptVsDiablerie((s) => temple(seat(s, "Carol")))).toBe(0);
  });

  it("not for a non-Sabbat blocker, nor for an action at a non-Sabbat vampire", () => {
    expect(wInterceptVsDiablerie((s) => { temple(seat(s, "Bob")); find(s, "W").sect = "camarilla"; })).toBe(0);
    expect(wInterceptVsDiablerie((s) => { temple(seat(s, "Bob")); find(s, "M").sect = null; })).toBe(0);
  });

  it("not against an action directed at a Methuselah (a bleed names no minion)", () => {
    const state = threeSeatGame();
    Object.assign(find(state, "W"), { sect: "sabbat" });
    Object.assign(find(state, "M"), { sect: "sabbat" });
    temple(seat(state, "Bob"));
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    expect(currentIntercept(state, actionId(state), "W")).toBe(0);
  });
});

// ---------------------------------------------------------------------------

describe("General Perfidio Díos (200500)", () => {
  const perfidio = "General Perfidio Díos (G3)";
  const ABILITY = `ability:${perfidio}:M:payunlock:M`;

  /** Bob's M is Perfidio, locked, 3 blood; Bob holds The Rack. */
  function setup(tweak: (state: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    state.seats[1]!.permanents.push(entry("rk", "The Rack", { tags: ["location"] }));
    Object.assign(asVampire(find(state, "M"), perfidio), { locked: true, blood: 3 });
    tweak(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const STEAL_TO_BOB: Array<[string, string]> = [
    ["Alice", "act:The Rack:rk:steal:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"],
  ];

  it("burns 1 blood to unlock and attempt to block an action at his location", () => {
    const { state, engine } = setup();
    runTrace(engine, STEAL_TO_BOB);
    expect(engine.decision()?.seat).toBe("Bob");
    expect(optionIds(engine)).toContain(ABILITY);
    runTrace(engine, [["Bob", ABILITY]]);
    const m = find(state, "M");
    expect(m.blood).toBe(2);
    expect(m.locked).toBe(false);
    expect(state.frames.some((f) => f.kind === "blockAttempt" && f.blocker === "M")).toBe(true);
  });

  it("not against a bleed, nor at a location another Methuselah controls", () => {
    const bleed = setup();
    runTrace(bleed.engine, [["Alice", "bleed:V1"]]);
    passUntil(bleed.engine, "Bob", "block:W");
    expect(optionIds(bleed.engine)).not.toContain(ABILITY);

    const stolen = setup((s) => {
      const rack = s.seats[1]!.permanents.pop()!;
      s.seats[2]!.permanents.push({ ...rack, controller: "Carol" });
    });
    runTrace(stolen.engine, [["Alice", "act:The Rack:rk:steal:V1"]]);
    // Every decision of the whole action, offered to anyone: never his.
    let seen = 0;
    for (let i = 0; i < 30 && stolen.state.frames.some((f) => f.kind === "action"); i++) {
      const dp = stolen.engine.decision();
      if (!dp) break;
      seen++;
      expect(dp.options.some((o) => o.id.startsWith(`ability:${perfidio}`))).toBe(false);
      runTrace(stolen.engine, [[dp.seat, dp.options.find((o) => o.id === "pass")?.id ?? dp.options[0]!.id]]);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("not when he is already unlocked, has no blood, or is in torpor", () => {
    for (const tweak of [
      (s: GameState) => { find(s, "M").locked = false; },
      (s: GameState) => { find(s, "M").blood = 0; },
      (s: GameState) => { find(s, "M").inTorpor = true; },
    ]) {
      const { engine } = setup(tweak);
      runTrace(engine, STEAL_TO_BOB);
      expect(optionIds(engine)).not.toContain(ABILITY);
    }
  });
});
