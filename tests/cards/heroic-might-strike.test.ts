/**
 * Heroic Might (100913) superior: "…and this vampire can strike: 2R damage."
 *
 * Driven by a REAL play of the card. The older test built the card in play
 * by hand and only asserted that the strike was absent, so it passed while
 * no version ever offered it. docs/ledger-closeout.md §8
 */

import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const STRIKE = "ability:Heroic Might:hm:rangedstrike";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function combat(state: GameState): CombatFrame {
  const cf = state.frames.find((f) => f.kind === "combat");
  if (!cf || cf.kind !== "combat") throw new Error("no combat frame");
  return cf;
}

/** Take `seat`'s first option starting with `prefix`, passing until then. */
function take(engine: VtesEngine, seat: string, prefix: string): void {
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === seat ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[seat, hit.id]]);
      return;
    }
    const pass = dp.options.find((o) => o.id === "pass");
    if (!pass) break;
    runTrace(engine, [[dp.seat, pass.id]]);
  }
  throw new Error(
    `${seat} was never offered ${prefix}; got ${engine.decision()?.options.map((o) => o.id).join(", ")}`,
  );
}

function toChooseStrike(engine: VtesEngine, seat: string): string[] {
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision()!;
    if (dp.window === "combat.chooseStrike" && dp.seat === seat) return dp.options.map((o) => o.id);
    runTrace(engine, [[dp.seat, (dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id]]);
  }
  throw new Error("never reached chooseStrike");
}

/** Alice's V1 plays Heroic Might for real, then rushes Bob's W. */
function rushing(
  level: "basic" | "superior",
  opts: { alice?: string[]; bob?: string[]; tweak?: (s: GameState) => void } = {},
): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), {
    disciplines: { pot: level, obl: "basic" },
    blood: 8,
    capacity: 8,
    strength: 1,
  });
  Object.assign(must(state, "W"), {
    disciplines: { tha: "superior" },
    blood: 6,
    capacity: 6,
    strength: 1,
  });
  state.seats[0]!.hand = [
    { id: "hm", name: "Heroic Might" },
    { id: "uc", name: "Umbrous Clutch" },
    ...(opts.alice ?? []).map((name, i) => ({ id: `a${i}`, name })),
  ];
  state.seats[1]!.hand = (opts.bob ?? []).map((name, i) => ({ id: `b${i}`, name }));
  opts.tweak?.(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", `play:Heroic Might:${level}:V1:hm`]]);
  for (let i = 0; i < 40 && !state.eventLog.some((e) => e.type === "ActionResolved"); i++) {
    runTrace(engine, [[engine.decision()!.seat, "pass"]]);
  }
  expect(must(state, "V1").attached.some((p) => p.card.id === "hm")).toBe(true);
  must(state, "V1").locked = false;
  runTrace(engine, [["Alice", "play:Umbrous Clutch:basic:V1:W:uc"]]);
  return { state, engine };
}

const inflictedOn = (state: GameState, id: string): number[] =>
  state.eventLog.flatMap((e) => (e.type === "DamageInflicted" && e.minion === id ? [e.amount] : []));

/** Resolve the round's strikes. */
function resolve(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 40 && state.frames.some((f) => f.kind === "combat"); i++) {
    const dp = engine.decision()!;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options.find((o) => o.id === "press:end");
    runTrace(engine, [[dp.seat, (pick ?? dp.options[0]!).id]]);
  }
}

describe("Heroic Might (100913) superior: strike: 2R damage", () => {
  it("is offered, and lands 2 rather than strength", () => {
    const { state, engine } = rushing("superior");
    expect(toChooseStrike(engine, "Alice")).toContain(STRIKE);
    take(engine, "Alice", STRIKE);
    take(engine, "Bob", "strike:hand");
    resolve(engine, state);
    // Strength is 3 (1 + 2), so 2 can only be the granted strike.
    expect(inflictedOn(state, "W")).toEqual([2]);
  });

  it("the basic version does not offer it", () => {
    const { engine } = rushing("basic");
    const ids = toChooseStrike(engine, "Alice");
    expect(ids).toContain("strike:hand");
    expect(ids).not.toContain(STRIKE);
  });

  it("both strikes are offered against equipment", () => {
    const { engine } = rushing("superior", {
      tweak: (s) =>
        must(s, "W").attached.push({
          card: { id: "sw", name: ".44 Magnum" },
          locked: false,
          usedThisPhase: false,
          statics: {},
          tags: ["equipment", "weapon", "gun"],
        }),
    });
    const ids = toChooseStrike(engine, "Alice");
    expect(ids).toContain(STRIKE);
    expect(ids).toContain("ability:Heroic Might:hm:strike:sw");
  });
});

describe("Heroic Might's 2R is no weapon strike", () => {
  it("Soul Burn does not nullify it", () => {
    const { state, engine } = rushing("superior", { bob: ["Soul Burn"] });
    take(engine, "Alice", STRIKE);
    take(engine, "Bob", "play:Soul Burn:superior:W");
    toResolved(engine, state);
    // The nullifier is live, so the 2 is not there by accident.
    expect(inflictedOn(state, "W")).toEqual([2]);
    expect(inflictedOn(state, "V1")).toEqual([2]);
  });

  it("CONTROL: Soul Burn does nullify the same vampire's gun", () => {
    const { state, engine } = rushing("superior", {
      bob: ["Soul Burn"],
      tweak: (s) => arm(s),
    });
    take(engine, "Alice", "ability:.44 Magnum:gun:strike");
    take(engine, "Bob", "play:Soul Burn:superior:W");
    toResolved(engine, state);
    expect(inflictedOn(state, "W")).toEqual([]);
    expect(inflictedOn(state, "V1")).toEqual([2]);
  });
});

describe("Heroic Might's strikes are Potence strikes [LSJ 20081120-2]", () => {
  it("Increased Strength adds to the 2R", () => {
    const { state, engine } = rushing("superior", { alice: ["Increased Strength"] });
    take(engine, "Alice", "play:Increased Strength:superior:V1");
    take(engine, "Alice", STRIKE);
    take(engine, "Bob", "strike:hand");
    resolve(engine, state);
    expect(inflictedOn(state, "W")).toEqual([4]);
  });

  it("CONTROL: it adds nothing to the same vampire's gun", () => {
    const { state, engine } = rushing("superior", {
      alice: ["Increased Strength"],
      tweak: (s) => arm(s),
    });
    take(engine, "Alice", "play:Increased Strength:superior:V1");
    take(engine, "Alice", "ability:.44 Magnum:gun:strike");
    take(engine, "Bob", "strike:hand");
    resolve(engine, state);
    expect(inflictedOn(state, "W")).toEqual([2]);
  });
});

describe("a weapon's maneuver commits the strike to that weapon", () => {
  it("neither Heroic Might strike is offered after the .44's maneuver", () => {
    const { state, engine } = rushing("superior", {
      tweak: (s) => {
        arm(s);
        must(s, "W").attached.push({
          card: { id: "sw", name: ".44 Magnum" },
          locked: false,
          usedThisPhase: false,
          statics: {},
          tags: ["equipment", "weapon", "gun"],
        });
      },
    });
    take(engine, "Alice", "ability:.44 Magnum:gun:maneuver");
    expect(combat(state).committedStrike.acting).toBe("gun");
    const ids = toChooseStrike(engine, "Alice");
    expect(ids).toContain("ability:.44 Magnum:gun:strike");
    expect(ids.filter((i) => i.startsWith("ability:Heroic Might"))).toEqual([]);
  });
});

function arm(s: GameState): void {
  must(s, "V1").attached.push({
    card: { id: "gun", name: ".44 Magnum" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["equipment", "weapon", "gun"],
  });
}

function toResolved(engine: VtesEngine, state: GameState): void {
  resolve(engine, state);
  expect(state.frames.some((f) => f.kind === "combat")).toBe(false);
}
