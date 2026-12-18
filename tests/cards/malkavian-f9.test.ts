/**
 * Bundle F, wave F9 — combat (docs/malkavian-design.md §14).
 *
 * Mind Tricks (101216), Blessing of Chaos (100182), Escaped Mental Patient
 * (100661), White Lily (G4) (201467).
 *
 * In every fixture Alice's V1 acts and Bob's M blocks.
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import supported from "../../config/supported.json";

const BANNED = ["dem", "chi", "dom", "pre"];

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function combat(state: GameState): CombatFrame {
  const f = state.frames.find((x) => x.kind === "combat");
  if (!f || f.kind !== "combat") throw new Error("no combat frame");
  return f;
}
const hasCombat = (state: GameState): boolean => state.frames.some((f) => f.kind === "combat");
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
/** Pass (else the first option) until a decision offers `prefix`. */
function walkTo(engine: VtesEngine, prefix: string, stop: () => boolean = () => false, limit = 80): boolean {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
    if (stop()) return false;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  return false;
}
/** Every option id offered on the way, while passing, until `stop`. */
function offeredUntil(engine: VtesEngine, stop: () => boolean, limit = 80): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp || stop()) break;
    seen.push(...dp.options.map((o) => o.id));
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  return seen;
}
function take(engine: VtesEngine, prefix: string): void {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} for ${dp.seat}: ${dp.options.map((x) => x.id).join(", ")}`);
  runTrace(engine, [[dp.seat, o.id]]);
}
/** A card's own entry on a minion, as the engine leaves it. */
function on(m: MinionState, id: string, name: string, statics: PermanentInPlay["statics"] = {}): PermanentInPlay {
  const p: PermanentInPlay = {
    card: { id, name },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics,
    tags: [],
  };
  m.attached.push(p);
  return p;
}
function blessing(m: MinionState, superior = false): void {
  on(m, "boc", "Blessing of Chaos", {
    bansDisciplineCards: BANNED,
    ...(superior ? { untargetableByDisciplines: BANNED } : {}),
  });
}
function interceptTwo(state: GameState): void {
  on(find(state, "M"), "ix", "Fixture Intercept", { intercept: 2 });
}
/**
 * Alice's V1 bleeds Bob; Bob's M attempts the block. Stops with the
 * attempt open (Alice to answer it), or, with `toCombat`, in the
 * resulting combat's before-range window.
 */
function bleedBlocked(tweak: (state: GameState) => void, toCombat: boolean): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { blood: 4, strength: 1, clan: "Malkavian antitribu", sect: "sabbat" });
  Object.assign(find(state, "M"), { blood: 4, strength: 1 });
  tweak(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
  ]);
  if (toCombat) runTrace(engine, [["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"]]);
  return { state, engine };
}

// ---------------------------------------------------------------------------

describe("F9 admission", () => {
  it("all four are supported", () => {
    for (const id of ["101216", "100182", "100661", "201467"]) {
      expect((supported as Record<string, boolean>)[id], id).toBe(true);
    }
  });
});

describe("Mind Tricks (101216)", () => {
  function play(level: "basic" | "superior"): { state: GameState; engine: VtesEngine } {
    const { state, engine } = bleedBlocked((s) => {
      find(s, "V1").disciplines = { dem: level };
      s.seats[0]!.hand.push({ id: "mt", name: "Mind Tricks" });
      interceptTwo(s);
    }, false);
    expect(walkTo(engine, `play:Mind Tricks:${level}`)).toBe(true);
    take(engine, `play:Mind Tricks:${level}`);
    walkTo(engine, "@never", () => hasCombat(engine.state) && combat(engine.state).step === "range");
    return { state, engine };
  }
  /** Pass to Alice's turn in the range step, without maneuvering. */
  function toAliceRange(engine: VtesEngine, state: GameState): void {
    walkTo(engine, "@never", () => {
      const dp = engine.decision();
      return !hasCombat(state) || (combat(state).step === "range" && dp?.seat === "Alice");
    });
  }

  it("superior, blocked anyway: one combat-long credit, offered as a maneuver", () => {
    const { state, engine } = play("superior");
    const cf = combat(state);
    expect(cf.maneuverOrPress?.acting).toBe(1);
    // Its own pool, not either single-kind one.
    expect(cf.maneuverCredits.acting).toBe(0);
    expect(cf.pressesCombat.acting).toBe(0);
    toAliceRange(engine, state);
    take(engine, "maneuver:credit");
    expect(cf.range).toBe("long");
    expect(cf.maneuverOrPress?.acting).toBe(0);
    // Mind Tricks cost 1 blood.
    expect(find(state, "V1").blood).toBe(3);
  });

  it("NEGATIVE SPACE: spent as a maneuver, it buys no press", () => {
    const { state, engine } = play("superior");
    toAliceRange(engine, state);
    take(engine, "maneuver:credit");
    const seen = offeredUntil(engine, () => !hasCombat(state));
    expect(seen).not.toContain("press:continue");
  });

  it("or as a press, and then no maneuver in the next round", () => {
    const { state, engine } = play("superior");
    const cf = combat(state);
    expect(walkTo(engine, "press:continue", () => !hasCombat(state))).toBe(true);
    take(engine, "press:continue");
    expect(cf.maneuverOrPress?.acting).toBe(0);
    walkTo(engine, "@never", () => !hasCombat(state) || cf.round === 2);
    expect(cf.round).toBe(2);
    const seen = offeredUntil(engine, () => !hasCombat(state) || cf.step !== "range");
    expect(seen).not.toContain("maneuver:credit");
  });

  it("is spent LAST: a narrower maneuver credit pays first", () => {
    const { state, engine } = play("superior");
    const cf = combat(state);
    cf.maneuverCredits.acting = 1;
    toAliceRange(engine, state);
    take(engine, "maneuver:credit");
    expect(cf.maneuverCredits.acting).toBe(0);
    expect(cf.maneuverOrPress?.acting).toBe(1);
    // …so it can still buy the press.
    expect(walkTo(engine, "press:continue", () => !hasCombat(state))).toBe(true);
  });

  it("NEGATIVE SPACE: basic gives the stealth and no credit", () => {
    const { state, engine } = play("basic");
    expect(hasCombat(state)).toBe(true);
    expect(combat(state).maneuverOrPress?.acting ?? 0).toBe(0);
    const seen = offeredUntil(engine, () => !hasCombat(state));
    expect(seen).not.toContain("maneuver:credit");
    expect(seen).not.toContain("press:continue");
  });
});

describe("Blessing of Chaos (100182)", () => {
  it("is a +1 stealth action that puts the card on the actor", () => {
    for (const level of ["basic", "superior"] as const) {
      const state = threeSeatGame();
      Object.assign(find(state, "V1"), { blood: 4, disciplines: { dem: level } });
      state.seats[0]!.hand.push({ id: "bc", name: "Blessing of Chaos" });
      const engine = new VtesEngine(state, testRegistry);
      take(engine, `play:Blessing of Chaos:${level}`);
      walkTo(engine, "@never", () => state.frames.length === 1);
      const card = find(state, "V1").attached.find((p) => p.card.name === "Blessing of Chaos");
      expect(card, level).toBeDefined();
      expect(card!.statics.bansDisciplineCards).toEqual(BANNED);
      expect(card!.statics.untargetableByDisciplines ?? null).toEqual(level === "superior" ? BANNED : null);
    }
  });

  /** V1 fights M; V1 holds Majesty [pre] and Immortal Grapple [pot]. */
  function fight(bearer: boolean): string[] {
    const { state, engine } = bleedBlocked((s) => {
      find(s, "V1").disciplines = { pre: "basic", pot: "basic" };
      s.seats[0]!.hand.push({ id: "mj", name: "Majesty" }, { id: "ig", name: "Immortal Grapple" });
      if (bearer) blessing(find(s, "M"));
    }, true);
    return offeredUntil(engine, () => !hasCombat(state));
  }

  it("in combat, the opposing vampire can't play a card requiring [pre]", () => {
    const seen = fight(true);
    expect(seen.some((o) => o.startsWith("play:Majesty"))).toBe(false);
    // POSITIVE CONTROL: [pot] isn't one of the four.
    expect(seen.some((o) => o.startsWith("play:Immortal Grapple"))).toBe(true);
  });

  it("NEGATIVE SPACE: without the card on her opponent, Majesty is offered", () => {
    expect(fight(false).some((o) => o.startsWith("play:Majesty"))).toBe(true);
  });

  /** M attempts to block V1, who holds Mind Tricks [dem] and Alacrity [cel]. */
  function attempt(bearer: boolean): string[] {
    const { engine } = bleedBlocked((s) => {
      find(s, "V1").disciplines = { dem: "basic", cel: "basic" };
      s.seats[0]!.hand.push({ id: "mt", name: "Mind Tricks" }, { id: "al", name: "Alacrity" });
      if (bearer) blessing(find(s, "M"));
    }, false);
    return ids(engine);
  }

  it("once the bearer attempts to block, the actor can't play a [dem] action modifier", () => {
    const opts = attempt(true);
    expect(opts.some((o) => o.startsWith("play:Mind Tricks"))).toBe(false);
    // POSITIVE CONTROL: [cel] isn't one of the four.
    expect(opts.some((o) => o.startsWith("play:Alacrity"))).toBe(true);
  });

  it("NEGATIVE SPACE: against another blocker, Mind Tricks is offered", () => {
    expect(attempt(false).some((o) => o.startsWith("play:Mind Tricks"))).toBe(true);
  });

  it("records every attempt on the action, whoever made it", () => {
    const { state } = bleedBlocked(() => {}, false);
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" ? af.blockAttempters : null).toEqual(["M"]);
  });

  /** Alice's V1 [pre] looks for Mind Numb targets; M bears the card. */
  function numbTargets(superior: boolean): string[] {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { blood: 4, disciplines: { pre: "basic" } });
    state.seats[0]!.hand.push({ id: "mn", name: "Mind Numb" });
    blessing(find(state, "M"), superior);
    const engine = new VtesEngine(state, testRegistry);
    return ids(engine).filter((o) => o.startsWith("play:Mind Numb"));
  }

  it("superior: no action requiring [pre] may be directed at the bearer", () => {
    const opts = numbTargets(true);
    expect(opts.some((o) => o.includes(":M:") || o.endsWith(":M"))).toBe(false);
  });

  it("superior: nor Enrage's [PRE] \"Ⓓ put this card on any vampire\" — the attach enumerator asks too", () => {
    for (const superior of [true, false]) {
      const state = threeSeatGame();
      Object.assign(find(state, "V1"), { blood: 4, disciplines: { pre: "superior" } });
      state.seats[0]!.hand.push({ id: "en", name: "Enrage" });
      blessing(find(state, "M"), superior);
      const engine = new VtesEngine(state, testRegistry);
      const opts = ids(engine).filter((o) => o.startsWith("play:Enrage"));
      // POSITIVE CONTROL first: Enrage is offered at all, against someone.
      expect(opts.length, String(superior)).toBeGreaterThan(0);
      expect(opts.some((o) => o.split(":").includes("M")), String(superior)).toBe(!superior);
    }
  });

  it("NEGATIVE SPACE: basic doesn't protect the bearer from directed actions", () => {
    const opts = numbTargets(false);
    expect(opts.length).toBeGreaterThan(0);
    expect(opts.some((o) => o.split(":").includes("M"))).toBe(true);
  });
});

describe("Escaped Mental Patient (100661)", () => {
  /** Alice's ally E fights Bob's M (E's rush), at close range. */
  function rushed(): { state: GameState; engine: VtesEngine; e: MinionState } {
    const state = threeSeatGame();
    const h = testRegistry["Escaped Mental Patient"]!;
    // 3 life, not his printed 1, so M's hand strike doesn't kill him first
    // and the end-of-combat burn is the only thing that can.
    const e = makeAlly("E", "Alice", 3, {
      name: "Escaped Mental Patient",
      strength: 1,
      attached: [
        {
          card: { id: "E", name: "Escaped Mental Patient" },
          locked: false,
          usedThisPhase: false,
          statics: h.permanentStatics ?? {},
          tags: h.permanentTags ?? [],
        },
      ],
    });
    state.seats[0]!.minions.push(e);
    Object.assign(find(state, "M"), { blood: 4, strength: 1 });
    const engine = new VtesEngine(state, testRegistry);
    return { state, engine, e };
  }

  it("enters combat with a minion as a Ⓓ action", () => {
    const { engine } = rushed();
    expect(ids(engine).some((o) => o.includes("Escaped Mental Patient") && o.includes(":M"))).toBe(true);
  });

  function toStrike(engine: VtesEngine, state: GameState): string[] {
    const rush = ids(engine).find((o) => o.includes("Escaped Mental Patient") && o.split(":").includes("M"))!;
    runTrace(engine, [["Alice", rush]]);
    expect(walkTo(engine, "strike:", () => !hasCombat(state) && state.frames.length === 1)).toBe(true);
    // Alice strikes first when the walk stops on her.
    walkTo(engine, "@never", () => engine.decision()?.seat === "Alice" && ids(engine).includes("strike:hand"));
    return ids(engine);
  }

  it("offers his own aggravated hand strike beside the plain one [ANK 20190717-2]", () => {
    const { state, engine } = rushed();
    const opts = toStrike(engine, state);
    expect(opts).toContain("strike:hand");
    expect(opts.some((o) => o.startsWith("ability:Escaped Mental Patient:E:strike"))).toBe(true);
  });

  it("his strike deals 2 aggravated, and he is burned when the combat ends", () => {
    const { state, engine } = rushed();
    toStrike(engine, state);
    take(engine, "ability:Escaped Mental Patient:E:strike");
    const s = combat(state).strikes.acting!;
    expect([s.source, s.handBonus, s.aggravated, s.burnStrikerAtCombatEnd]).toEqual(["hand", 1, true, true]);
    walkTo(engine, "@never", () => !hasCombat(state));
    expect(state.seats[0]!.minions.some((m) => m.id === "E")).toBe(false);
    expect(
      state.eventLog.some(
        (ev) => ev.type === "DamageInflicted" && ev.minion === "M" && ev.amount === 2 && ev.aggravated,
      ),
    ).toBe(true);
  });

  it("NEGATIVE SPACE: a plain hand strike doesn't burn him", () => {
    const { state, engine } = rushed();
    toStrike(engine, state);
    take(engine, "strike:hand");
    walkTo(engine, "@never", () => !hasCombat(state));
    expect(state.seats[0]!.minions.some((m) => m.id === "E")).toBe(true);
  });

  it("NEGATIVE SPACE: if his strike never resolves (strike: combat ends), he isn't burned", () => {
    const { state, engine } = rushed();
    toStrike(engine, state);
    take(engine, "ability:Escaped Mental Patient:E:strike");
    // Bob answers with a strike: combat ends.
    const cf = combat(state);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Bob");
    cf.strikes.opposing = {
      source: "card",
      name: "Fixture Combat Ends",
      handBonus: 0,
      damage: null,
      ranged: true,
      combatEnds: true,
      unlockSelf: false,
      dodge: false,
      aggravated: false,
      stealBlood: 0,
    };
    walkTo(engine, "@never", () => !hasCombat(state));
    expect(state.seats[0]!.minions.some((m) => m.id === "E")).toBe(true);
  });
});

describe("White Lily (G4) (201467)", () => {
  /** White Lily as V1, in a block combat, with `cards` in hand. */
  function lily(cards: Array<{ id: string; name: string }>, inCombat = true) {
    const state = threeSeatGame();
    const v1 = find(state, "V1");
    const entry = testRegistry["White Lily (G4)"]?.cryptEntry?.();
    if (!entry) throw new Error("no crypt entry for White Lily");
    v1.attached.push({
      card: { id: v1.id, name: "White Lily (G4)" },
      controller: v1.controller,
      owner: v1.controller,
      locked: false,
      usedThisPhase: false,
      statics: entry.statics,
      tags: entry.tags,
    });
    state.seats[0]!.hand.push(...cards);
    if (!inCombat) return { state, engine: new VtesEngine(state, testRegistry) };
    return bleedBlockedWith(state);
  }
  function bleedBlockedWith(state: GameState): { state: GameState; engine: VtesEngine } {
    Object.assign(find(state, "V1"), { blood: 4, strength: 1, sect: "sabbat" });
    Object.assign(find(state, "M"), { blood: 4, strength: 1 });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "block:M"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    return { state, engine };
  }

  it("before range, equips a weapon from hand, paying its cost", () => {
    const { state, engine } = lily([{ id: "mg", name: ".44 Magnum" }]);
    expect(walkTo(engine, "ability:White Lily (G4):V1:equip:mg", () => !hasCombat(state))).toBe(true);
    const pool = state.seats[0]!.pool;
    take(engine, "ability:White Lily (G4):V1:equip:mg");
    expect(find(state, "V1").attached.some((p) => p.card.id === "mg")).toBe(true);
    expect(state.seats[0]!.hand.some((c) => c.id === "mg")).toBe(false);
    expect(state.seats[0]!.pool).toBeLessThan(pool);
  });

  it("NEGATIVE SPACE: once each combat — a second weapon isn't offered in round 2", () => {
    const { state, engine } = lily([{ id: "mg", name: ".44 Magnum" }, { id: "mg2", name: ".44 Magnum" }]);
    walkTo(engine, "ability:White Lily (G4):V1:equip:", () => !hasCombat(state));
    take(engine, "ability:White Lily (G4):V1:equip:");
    const cf = combat(state);
    cf.pressesCombat.acting = 1;
    walkTo(engine, "press:continue", () => !hasCombat(state));
    take(engine, "press:continue");
    walkTo(engine, "@never", () => !hasCombat(state) || cf.round === 2);
    expect(cf.round).toBe(2);
    const seen = offeredUntil(engine, () => !hasCombat(state) || cf.step !== "beforeRange");
    expect(seen.some((o) => o.startsWith("ability:White Lily (G4)"))).toBe(false);
  });

  it("NEGATIVE SPACE: not armour (a weapon only), and not outside her own combat", () => {
    const { state, engine } = lily([{ id: "lj", name: "Leather Jacket" }]);
    const seen = offeredUntil(engine, () => !hasCombat(state));
    expect(seen.some((o) => o.startsWith("ability:White Lily (G4)"))).toBe(false);
    const out = lily([{ id: "mg", name: ".44 Magnum" }], false);
    expect(ids(out.engine).some((o) => o.startsWith("ability:White Lily (G4)"))).toBe(false);
  });

  it("is Black Hand", () => {
    expect(testRegistry["White Lily (G4)"]?.cryptEntry?.()?.tags).toContain("blackHand");
  });
});
