/**
 * Bundle C, wave 135 — strikes (docs/brujah-antitribu-design.md §7).
 *
 * Stunt Cycle (101888), Decapitate (100511), Starshell Grenade Launcher
 * (101860), Bronwen (200220), Hektor (200584), Richter (201187). Each crypt
 * ability is the REAL compiled entry (`cryptEntry`), aura included.
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { bleedAuraAgainst } from "../../src/engine/derived.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const handlers = buildHandlerRegistry();

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string): GameState["seats"][number] {
  const s = state.seats.find((x) => x.id === id);
  if (!s) throw new Error(`no seat ${id}`);
  return s;
}
function combat(state: GameState): CombatFrame | undefined {
  const f = state.frames.find((x) => x.kind === "combat");
  return f?.kind === "combat" ? f : undefined;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
const offered = (engine: VtesEngine, prefix: string): boolean =>
  ids(engine).some((x) => x.startsWith(prefix));

function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = handlers[cryptName]?.cryptEntry?.();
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
function equip(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  const p: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
  };
  must(state, minion).attached.push(p);
  return p;
}
function drive(
  engine: VtesEngine,
  until: () => boolean,
  prefer: string[] = [],
  limit = 200,
): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    const id =
      prefer.map((p) => o.find((x) => x.startsWith(p))).find((x) => x !== undefined) ??
      o.find((x) => x === "pass") ??
      o.find((x) => x === "end") ??
      o[0]!;
    runTrace(engine, [[dp.seat, id]]);
  }
  throw new Error("condition never held");
}
/** Choose the first offered option starting with `prefix`. */
function pick(engine: VtesEngine, prefix: string): void {
  const dp = engine.decision()!;
  const id = dp.options.map((o) => o.id).find((x) => x.startsWith(prefix));
  if (!id) throw new Error(`no ${prefix} for ${dp.seat}: ${dp.options.map((o) => o.id).join(", ")}`);
  runTrace(engine, [[dp.seat, id]]);
}
const combatOver = (state: GameState) => (): boolean =>
  state.eventLog.some((e) => e.type === "CombatEnded");

/** Alice's V1 bleeds, Bob's M blocks; the combat is live at before-range. */
function intoCombat(
  cards: Array<[seat: "Alice" | "Bob", name: string]>,
  tweak: (s: GameState) => void = () => {},
) {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  let a = 0;
  let b = 0;
  for (const [s, name] of cards) {
    if (s === "Alice") seat(state, "Alice").hand.push({ id: `a${a++}`, name });
    else seat(state, "Bob").hand.push({ id: `b${b++}`, name });
  }
  tweak(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
  ]);
  expect(combat(state)).toBeDefined();
  return { state, engine };
}
/** Drive to Alice's strike choice and fix the range. */
function toStrikes(engine: VtesEngine, state: GameState, range: "close" | "long"): void {
  drive(engine, () => engine.decision()?.window === "combat.chooseStrike");
  combat(state)!.range = range;
}
/** Alice strikes with `alice`, then Bob with `bob`. */
function strikes(engine: VtesEngine, alice: string, bob: string): void {
  expect(engine.decision()?.seat).toBe("Alice");
  pick(engine, alice);
  drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "combat.chooseStrike");
  pick(engine, bob);
}

// ---------------------------------------------------------------------------

describe("Stunt Cycle (101888)", () => {
  const pot = (level: "basic" | "superior") => (s: GameState) =>
    void (must(s, "V1").disciplines = { pot: level });

  it("is not offered at close range, and is at long range", () => {
    const close = intoCombat([["Alice", "Stunt Cycle"]], pot("basic"));
    toStrikes(close.engine, close.state, "close");
    expect(offered(close.engine, "play:Stunt Cycle")).toBe(false);
    const long = intoCombat([["Alice", "Stunt Cycle"]], pot("basic"));
    toStrikes(long.engine, long.state, "long");
    expect(offered(long.engine, "play:Stunt Cycle:basic")).toBe(true);
  });

  it("deals 3R and prevents 1 of the opposing strike's 2", () => {
    const { state, engine } = intoCombat([["Alice", "Stunt Cycle"]], (s) => {
      pot("basic")(s);
      equip(s, "M", "sr", "Sniper Rifle");
    });
    toStrikes(engine, state, "long");
    strikes(engine, "play:Stunt Cycle:basic", "ability:Sniper Rifle:sr:strike");
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(2); // 5 - 3
    expect(must(state, "V1").blood).toBe(4); // 5 - (2 - 1)
  });

  it("prevents a first strike too (owner, 2026-12-06)", () => {
    const { state, engine } = intoCombat([["Alice", "Stunt Cycle"]], (s) => {
      pot("basic")(s);
      equip(s, "M", "sr", "Sniper Rifle");
    });
    toStrikes(engine, state, "long");
    strikes(engine, "play:Stunt Cycle:basic", "ability:Sniper Rifle:sr:strike");
    combat(state)!.firstStrikeRound = { acting: false, opposing: true };
    drive(engine, combatOver(state));
    expect(must(state, "V1").blood).toBe(4);
    expect(must(state, "M").blood).toBe(2);
  });

  it("superior deals 4R and prevents 2; a strike of 1 is all prevented, nothing carried", () => {
    const { state, engine } = intoCombat([["Alice", "Stunt Cycle"]], (s) => {
      pot("superior")(s);
      equip(s, "M", "ss", "Starshell Grenade Launcher");
    });
    toStrikes(engine, state, "long");
    strikes(engine, "play:Stunt Cycle:superior", "ability:Starshell Grenade Launcher:ss:strike");
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(1); // 5 - 4
    expect(must(state, "V1").blood).toBe(5);
    expect(must(state, "V1").torporPending).toBeFalsy();
    const prevented = state.eventLog.filter(
      (e) => e.type === "DamagePrevented" && e.minion === "V1",
    );
    expect(prevented.map((e) => (e.type === "DamagePrevented" ? e.amount : 0))).toEqual([1]);
  });

  it("an opposing vampire with Celerity may burn 1 blood to prevent all of it", () => {
    const { state, engine } = intoCombat([["Alice", "Stunt Cycle"]], (s) => {
      pot("basic")(s);
      must(s, "M").disciplines = { cel: "basic" };
    });
    toStrikes(engine, state, "long");
    strikes(engine, "play:Stunt Cycle:basic", "strike:hand");
    drive(engine, () => offered(engine, "prevent:escape"));
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, "prevent:escape");
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(4); // the 1 burned, no damage
  });

  it("an ally with Celerity may escape too, paying life (owner, 2026-12-06)", () => {
    const { state, engine } = intoCombat([["Alice", "Stunt Cycle"]], (s) => {
      pot("basic")(s);
      Object.assign(must(s, "M"), { kind: "ally", blood: 4, playsAsVampire: { cel: "basic" } });
    });
    toStrikes(engine, state, "long");
    strikes(engine, "play:Stunt Cycle:basic", "strike:hand");
    drive(engine, () => offered(engine, "prevent:escape"));
    pick(engine, "prevent:escape");
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(3);
  });

  it("is not offered without Celerity, nor with 0 blood", () => {
    for (const m of [{ disciplines: {} }, { disciplines: { cel: "basic" }, blood: 0 }]) {
      const { state, engine } = intoCombat([["Alice", "Stunt Cycle"]], (s) => {
        pot("basic")(s);
        Object.assign(must(s, "M"), m);
      });
      toStrikes(engine, state, "long");
      strikes(engine, "play:Stunt Cycle:basic", "strike:hand");
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "prevent:escape");
        return combatOver(state)();
      });
      expect(seen).toBe(false);
    }
  });
});

describe("Decapitate (100511)", () => {
  it("basic: a hand strike and one per melee weapon at +2, no gun", () => {
    const { state, engine } = intoCombat([["Alice", "Decapitate"]], (s) => {
      must(s, "V1").disciplines = { pot: "basic" };
      equip(s, "V1", "rb", "Righteous Blade");
      equip(s, "V1", "sr", "Sniper Rifle");
    });
    toStrikes(engine, state, "close");
    const decap = ids(engine).filter((x) => x.startsWith("play:Decapitate:basic"));
    expect(decap).toHaveLength(2);
    expect(decap.some((x) => x.includes("rb"))).toBe(true);
    expect(decap.some((x) => x.includes(":sr"))).toBe(false);
    expect(offered(engine, "play:Decapitate:superior")).toBe(false);
    pick(engine, decap.find((x) => !x.includes("rb"))!);
    drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "combat.chooseStrike");
    pick(engine, "strike:hand");
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(2); // strength 1 + 2
    expect(must(state, "V1").blood).toBe(2); // 5 - 2 cost - 1 damage
  });

  /** V1 (strength 2) knocks M (blood 1) into torpor at close range. */
  function torporRound(pot: "basic" | "superior", tweak: (s: GameState) => void = () => {}) {
    const r = intoCombat([["Alice", "Decapitate"]], (s) => {
      Object.assign(must(s, "V1"), { disciplines: { pot }, strength: 2 });
      must(s, "M").blood = 1;
      tweak(s);
    });
    toStrikes(r.engine, r.state, "close");
    strikes(r.engine, "strike:hand", "strike:hand");
    return r;
  }

  it("superior burns an opposing vampire going to torpor", () => {
    const { state, engine } = torporRound("superior");
    drive(engine, () => offered(engine, "play:Decapitate:superior"));
    expect(engine.decision()!.window).toBe("combat.goingToTorpor");
    pick(engine, "play:Decapitate:superior");
    const inPlay = () => state.seats.flatMap((s) => s.minions).some((m) => m.id === "M");
    drive(engine, () => !inPlay());
    expect(state.eventLog.some((e) => e.type === "TorporPrevented" && e.minion === "M")).toBe(true);
    expect(must(state, "V1").blood).toBe(2); // 5 - 1 damage - 2 cost
  });

  it("superior is offered on the live price, not the printed 2 blood", () => {
    /** Was superior offered to V1 with this much blood left, as `who`? */
    const seenAt = (blood: number, who: string | null): boolean => {
      const r = torporRound("superior", (s) => {
        if (who) asVampire(must(s, "V1"), who);
      });
      must(r.state, "V1").blood = blood + 1; // M's hand strike takes 1
      let seen = false;
      drive(r.engine, () => {
        seen ||= offered(r.engine, "play:Decapitate:superior");
        return seen || combatOver(r.state)();
      });
      expect(must(r.state, "V1").blood).toBe(blood);
      return seen;
    };
    expect(seenAt(2, null)).toBe(true);
    expect(seenAt(1, null)).toBe(false);
    expect(seenAt(1, "Adana de Sforza (G4)")).toBe(true); // combat cards cost her 1 less
    expect(seenAt(0, "Adana de Sforza (G4)")).toBe(false);
    expect(seenAt(0, "Dragos (G2)")).toBe(true); // he burns none for combat cards
  });

  it("is not offered with basic Potence, or when the player is going to torpor too", () => {
    for (const r of [
      torporRound("basic"),
      // M's hand strike is aggravated (Hektor), so V1 goes to torpor with
      // its 5 blood intact and could still pay — only the rule bars it.
      torporRound("superior", (s) => void asVampire(must(s, "M"), "Hektor (G4)")),
    ]) {
      let seen = false;
      drive(r.engine, () => {
        seen ||= offered(r.engine, "play:Decapitate:superior");
        return combatOver(r.state)();
      });
      expect(seen).toBe(false);
    }
  });

  it("is not offered once Undead Persistence has stopped the torpor [RTR 20010711]", () => {
    const { state, engine } = torporRound("superior", (s) => {
      must(s, "M").disciplines = { for: "basic" };
      seat(s, "Bob").hand.push({ id: "up", name: "Undead Persistence" });
    });
    drive(engine, () => engine.decision()?.window === "combat.goingToTorpor");
    // Alice declines first; Bob then plays Undead Persistence.
    if (engine.decision()!.seat === "Alice") runTrace(engine, [["Alice", "pass"]]);
    drive(engine, () => offered(engine, "play:Undead Persistence:basic"));
    pick(engine, "play:Undead Persistence:basic");
    let seen = false;
    drive(engine, () => {
      if (must(state, "M").torporPending) return false;
      seen ||= offered(engine, "play:Decapitate:superior");
      return combatOver(state)() || engine.decision()?.window !== "combat.goingToTorpor";
    });
    expect(must(state, "M").torporDeferred).toBe(true);
    expect(seen).toBe(false);
  });
});

describe("Starshell Grenade Launcher (101860)", () => {
  it("strikes for 1R aggravated at long range, once each combat", () => {
    const { state, engine } = intoCombat([], (s) => void equip(s, "M", "ss", "Starshell Grenade Launcher"));
    toStrikes(engine, state, "long");
    strikes(engine, "strike:hand", "ability:Starshell Grenade Launcher:ss:strike");
    expect(combat(state)!.usedThisCombat).toContain("ss");
    drive(engine, combatOver(state));
    expect(
      state.eventLog.some(
        (e) => e.type === "DamageInflicted" && e.minion === "V1" && e.amount === 1 && e.aggravated,
      ),
    ).toBe(true);
  });

  it("is spent per copy: a second copy strikes again [ANK 20230316]", () => {
    const { state, engine } = intoCombat([], (s) => {
      equip(s, "M", "ss1", "Starshell Grenade Launcher");
      equip(s, "M", "ss2", "Starshell Grenade Launcher");
    });
    toStrikes(engine, state, "long");
    combat(state)!.usedThisCombat.push("ss1");
    pick(engine, "strike:hand");
    drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "combat.chooseStrike");
    expect(offered(engine, "ability:Starshell Grenade Launcher:ss1:strike")).toBe(false);
    expect(offered(engine, "ability:Starshell Grenade Launcher:ss2:strike")).toBe(true);
  });

  it("is not offered at close range; a bearer may still hand strike", () => {
    const { state, engine } = intoCombat([], (s) => void equip(s, "M", "ss", "Starshell Grenade Launcher"));
    toStrikes(engine, state, "close");
    pick(engine, "strike:hand");
    drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "combat.chooseStrike");
    expect(offered(engine, "ability:Starshell Grenade Launcher")).toBe(false);
    expect(offered(engine, "strike:hand")).toBe(true);
  });

  it("locks its bearer to give the acting minion -1 stealth, with no block", () => {
    const state = threeSeatGame();
    equip(state, "W", "ss", "Starshell Grenade Launcher");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
    ]);
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, "ability:Starshell Grenade Launcher:ss:stealth");
    expect(must(state, "W").locked).toBe(true);
    expect(
      state.eventLog.some(
        (e) =>
          e.type === "StealthModified" &&
          e.source === "Starshell Grenade Launcher" &&
          e.delta === -1,
      ),
    ).toBe(true);
    // Locked: not offered again. Unlocked by some other card: offered again
    // [LSJ 20011023-2].
    drive(engine, () => engine.decision()?.seat === "Bob");
    expect(offered(engine, "ability:Starshell Grenade Launcher:ss:stealth")).toBe(false);
    must(state, "W").locked = false;
    expect(offered(engine, "ability:Starshell Grenade Launcher:ss:stealth")).toBe(true);
  });
});

describe("Bronwen (200220) — once each combat, strike: dodge", () => {
  it("offers the dodge, and spends it for the combat", () => {
    const { state, engine } = intoCombat([], (s) => void asVampire(must(s, "V1"), "Bronwen (G2)"));
    toStrikes(engine, state, "close");
    expect(offered(engine, "ability:Bronwen (G2)")).toBe(true);
    pick(engine, "ability:Bronwen (G2)");
    expect(combat(state)!.usedThisCombat).toContain("V1");
    combat(state)!.presses.acting = 1;
    drive(
      engine,
      () => combat(state)!.round === 2 && engine.decision()?.window === "combat.chooseStrike" && engine.decision()?.seat === "Alice",
      ["press:continue"],
    );
    expect(offered(engine, "ability:Bronwen (G2)")).toBe(false);
  });
});

describe("Hektor (200584)", () => {
  it("his hand strikes are aggravated; a weapon strike is not", () => {
    for (const [strike, agg] of [["strike:hand", true], ["ability:Righteous Blade:rb:strike", false]] as const) {
      const { state, engine } = intoCombat([], (s) => {
        asVampire(must(s, "V1"), "Hektor (G4)");
        equip(s, "V1", "rb", "Righteous Blade");
      });
      toStrikes(engine, state, "close");
      strikes(engine, strike, "strike:hand");
      drive(engine, combatOver(state));
      const hit = state.eventLog.find((e) => e.type === "DamageInflicted" && e.minion === "M");
      expect(hit?.type === "DamageInflicted" && hit.aggravated).toBe(agg);
    }
  });

  /** Alice's V1 (clan `clan`) bleeds Bob unblocked; Hektor is on `holder`. */
  function bleedWithHektor(clan: string, holder: "W" | "N", tweak: (h: MinionState) => void = () => {}) {
    const state = threeSeatGame();
    must(state, "V1").clan = clan;
    const h = asVampire(must(state, holder), "Hektor (G4)");
    tweak(h);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, () => seat(state, "Bob").pool !== 10, [], 40);
    return 10 - seat(state, "Bob").pool;
  }

  it("a Baali bleeding his controller gets +1 bleed", () => {
    const state = threeSeatGame();
    must(state, "V1").clan = "Baali";
    asVampire(must(state, "W"), "Hektor (G4)");
    expect(bleedAuraAgainst(state, must(state, "V1"), "Bob")).toBe(1);
    expect(bleedWithHektor("Baali", "W")).toBe(2);
  });

  it("not for a Brujah, and not when the Baali bleeds another seat", () => {
    expect(bleedWithHektor("Brujah", "W")).toBe(1);
    expect(bleedWithHektor("Baali", "N")).toBe(1);
  });

  it("still applies while Hektor is in torpor [LSJ 20011022]", () => {
    expect(bleedWithHektor("Baali", "W", (h) => void (h.inTorpor = true))).toBe(2);
  });
});

describe("Richter (201187) — +1 strength", () => {
  it("hits for 2 with a hand strike", () => {
    const { state, engine } = intoCombat([], (s) => void asVampire(must(s, "V1"), "Richter, The Templar of Du Mont (G2)"));
    toStrikes(engine, state, "close");
    strikes(engine, "strike:hand", "strike:hand");
    drive(engine, combatOver(state));
    expect(must(state, "M").blood).toBe(3);
  });
});
