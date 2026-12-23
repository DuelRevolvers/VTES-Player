/**
 * Bundle F, wave F2a — bleed and stealth with no new engine code
 * (docs/malkavian-design.md §6): Kindred Spirits (101055), Deny (100524),
 * Enchanted Marionette (100641) and Harold Zettler, Pentex Director
 * (200572).
 *
 * In every fixture it is Alice's turn; her prey is Bob, and Carol is
 * Bob's prey (Alice's predator).
 */

import { describe, expect, it } from "vitest";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { bleedAuraAgainst, currentStealth, VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import registry from "../../src/cards/registry.json";
import supported from "../../config/supported.json";

const reg = registry as unknown as CardRegistry;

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

/** Alice's V1 holding `card`, with `disc` and 4 blood. */
function holding(card: string, disc: Record<string, "basic" | "superior">): GameState {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: disc, blood: 4 });
  seat(state, "Alice").hand.push({ id: "k", name: card });
  return state;
}

describe("F2a admission", () => {
  it("all four are supported and in the registry", () => {
    for (const id of [101055, 100524, 100641, 200572]) {
      expect((supported as Record<string, boolean>)[String(id)]).toBe(true);
    }
    const names = new Set(
      Object.values((reg as unknown as { entries: Record<string, { card: { name: string } }> }).entries).map(
        (e) => e.card.name,
      ),
    );
    for (const n of ["Kindred Spirits", "Deny", "Enchanted Marionette", "Harold Zettler, Pentex Director (G4)"]) {
      expect(names.has(n)).toBe(true);
    }
  });
});

describe("Kindred Spirits (101055)", () => {
  const plays = (engine: VtesEngine) => options(engine).filter((o) => o.startsWith("play:Kindred Spirits:"));

  it("offers one bleed per other standing Methuselah, never Alice herself", () => {
    const state = holding("Kindred Spirits", { dem: "basic" });
    const engine = new VtesEngine(state, testRegistry);
    const p = plays(engine);
    expect(p.some((o) => o.includes(":Bob:"))).toBe(true);
    expect(p.some((o) => o.includes(":Carol:"))).toBe(true);
    expect(p.some((o) => o.includes(":Alice:"))).toBe(false);
    expect(p).toHaveLength(2);
  });

  it("is not offered without Dementation", () => {
    const state = holding("Kindred Spirits", { dom: "basic" });
    expect(plays(new VtesEngine(state, testRegistry))).toEqual([]);
  });

  it("bleeds the chosen seat (Carol, not the prey) and gains 1 pool", () => {
    const state = holding("Kindred Spirits", { dem: "basic" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", plays(engine).find((o) => o.includes(":Carol:"))!]]);
    drive(engine, resolved(state));
    expect(seat(state, "Carol").pool).toBe(9);
    expect(seat(state, "Bob").pool).toBe(10);
    expect(seat(state, "Alice").pool).toBe(11);
  });

  it("at superior bleeds for 2 and gains 1 pool", () => {
    const state = holding("Kindred Spirits", { dem: "superior" });
    const engine = new VtesEngine(state, testRegistry);
    const sup = plays(engine).find((o) => o.includes(":superior:") && o.includes(":Bob:"))!;
    runTrace(engine, [["Alice", sup]]);
    drive(engine, resolved(state));
    expect(seat(state, "Bob").pool).toBe(8);
    expect(seat(state, "Alice").pool).toBe(11);
  });

  it("only the chosen seat may block, and a blocked bleed gains nothing", () => {
    const state = holding("Kindred Spirits", { dem: "basic" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", plays(engine).find((o) => o.includes(":Carol:"))!]]);
    let carolBlocked = false;
    for (let i = 0; i < 60 && !resolved(state)(); i++) {
      const dp = engine.decision()!;
      const o = dp.options.map((x) => x.id);
      // Bob isn't the target, so he is never offered a block (p. 24).
      expect(o.some((x) => x.startsWith("block:W") || x.startsWith("block:M"))).toBe(false);
      if (!carolBlocked && o.includes("block:N")) {
        carolBlocked = true;
        runTrace(engine, [[dp.seat, "block:N"]]);
        continue;
      }
      runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!]]);
      if (carolBlocked && !state.frames.some((f) => f.kind === "action")) break;
    }
    expect(carolBlocked).toBe(true);
    expect(seat(state, "Carol").pool).toBe(10);
    expect(seat(state, "Alice").pool).toBe(10);
  });
});

describe("Deny (100524)", () => {
  it("[DEM] is a +1 stealth action modifier once a block is up", () => {
    const state = holding("Deny", { dem: "superior" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
      ["Bob", "block:M"],
    ]);
    const id = actionId(state);
    expect(currentStealth(state, id)).toBe(0);
    const play = options(engine).find((o) => o.startsWith("play:Deny:superior"));
    expect(play).toBeDefined();
    // The basic mode is a combat card: it is no action modifier.
    expect(options(engine).some((o) => o.startsWith("play:Deny:basic"))).toBe(false);
    runTrace(engine, [["Alice", play!]]);
    drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
    expect(currentStealth(state, id)).toBe(1);
  });

  it("[dem] is not an action modifier at all", () => {
    const state = holding("Deny", { dem: "basic" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
      ["Bob", "block:M"],
    ]);
    expect(options(engine).some((o) => o.startsWith("play:Deny"))).toBe(false);
  });

  it("[dem] is a press in combat", () => {
    const state = holding("Deny", { dem: "basic" });
    must(state, "M").blood = 3;
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
      ["Bob", "block:M"],
    ]);
    let pressed = false;
    for (let i = 0; i < 80; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const o = dp.options.map((x) => x.id);
      const deny = o.find((x) => x.startsWith("play:Deny:basic"));
      if (deny) {
        runTrace(engine, [[dp.seat, deny]]);
        pressed = true;
        break;
      }
      runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o.find((x) => x === "strike:hand") ?? o[0]!]]);
    }
    expect(pressed).toBe(true);
    expect(seat(state, "Alice").hand.some((c) => c.id === "k")).toBe(false);
  });
});

describe("Enchanted Marionette (100641)", () => {
  function marionetteOn(state: GameState, id: string): void {
    const h = testRegistry["Enchanted Marionette"];
    if (!h?.permanentStatics) throw new Error("Enchanted Marionette has no statics");
    const p: PermanentInPlay = {
      card: { id: "em", name: "Enchanted Marionette" },
      locked: false,
      usedThisPhase: false,
      statics: h.permanentStatics,
      tags: h.permanentTags ?? [],
    };
    must(state, id).attached.push(p);
  }

  it("needs a Malkavian antitribu to equip (p. 10)", () => {
    const offered = (clan: string) => {
      const state = threeSeatGame();
      Object.assign(must(state, "V1"), { clan });
      seat(state, "Alice").hand.push({ id: "em", name: "Enchanted Marionette" });
      return options(new VtesEngine(state, testRegistry)).some((o) =>
        o.startsWith("play:Enchanted Marionette"),
      );
    };
    expect(offered("Malkavian antitribu")).toBe(true);
    expect(offered("Malkavian")).toBe(false);
  });

  it("+1 bleed: a Malkavian antitribu bearer bleeds for 2, another clan's for 1", () => {
    const poolAfter = (clan: string) => {
      const state = threeSeatGame();
      must(state, "V1").clan = clan;
      marionetteOn(state, "V1");
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:V1"]]);
      drive(engine, resolved(state));
      return seat(state, "Bob").pool;
    };
    expect(poolAfter("Malkavian antitribu")).toBe(8);
    // "This Malkavian antitribu gets" (p. 41; owner, 2026-12-22).
    expect(poolAfter("Malkavian")).toBe(9);
  });

  it("+1 stealth during a bleed, and not during a hunt", () => {
    const stealthOn = (action: string) => {
      const state = threeSeatGame();
      must(state, "V1").blood = 1;
      must(state, "V1").clan = "Malkavian antitribu";
      marionetteOn(state, "V1");
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", action]]);
      return currentStealth(state, actionId(state));
    };
    expect(stealthOn("bleed:V1")).toBe(1);
    // An undirected action's own +1, and nothing from the card.
    expect(stealthOn("hunt:V1")).toBe(1);
  });
});

describe("Harold Zettler, Pentex Director (200572)", () => {
  const harold = "Harold Zettler, Pentex Director (G4)";

  it("+1 stealth on his actions; the control has none", () => {
    const stealth = (withHarold: boolean) => {
      const state = threeSeatGame();
      if (withHarold) asVampire(must(state, "V1"), harold);
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:V1"]]);
      return currentStealth(state, actionId(state));
    };
    expect(stealth(true)).toBe(1);
    expect(stealth(false)).toBe(0);
  });

  /** Alice's V1 (clan `clan`) bleeds Bob unblocked; Harold is on `holder`. */
  function bleedWithHarold(clan: string, holder: "W" | "N"): number {
    const state = threeSeatGame();
    must(state, "V1").clan = clan;
    asVampire(must(state, holder), harold);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, resolved(state));
    return 10 - seat(state, "Bob").pool;
  }

  it("a Giovanni bleeding his controller gets +1 bleed", () => {
    const state = threeSeatGame();
    must(state, "V1").clan = "Giovanni";
    asVampire(must(state, "W"), harold);
    expect(bleedAuraAgainst(state, must(state, "V1"), "Bob")).toBe(1);
    expect(bleedWithHarold("Giovanni", "W")).toBe(2);
  });

  it("not a Hecata, and not when the Giovanni bleeds another seat", () => {
    expect(bleedWithHarold("Hecata", "W")).toBe(1);
    expect(bleedWithHarold("Giovanni", "N")).toBe(1);
  });
});
