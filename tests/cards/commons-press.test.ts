/**
 * Wave 123 — the press step (docs/commons-design.md §2).
 *
 * Trap (102012), Drawing Out the Beast (100585), Mighty Grapple (101209),
 * plus the Terror Frenzy (101960) fix the wave found: it barred every
 * maneuver and press, where the card bars only "maneuver to close range"
 * and "press to continue combat".
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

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
function cf(state: GameState): CombatFrame {
  const c = combat(state);
  if (!c) throw new Error("no combat");
  return c;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
const offered = (engine: VtesEngine, prefix: string): boolean =>
  ids(engine).some((x) => x.startsWith(prefix));
const whoDecides = (engine: VtesEngine): string | undefined => engine.decision()?.seat;

/** Answer until `until` holds: the first `prefer` prefix offered, else
 *  pass, then end, then the first option. */
function drive(engine: VtesEngine, until: () => boolean, prefer: string[] = [], limit = 300): void {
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
/** Take the first offered option starting with `prefix`, as whoever
 *  decides. A card play is then passed through its as-played window, so
 *  the card has RESOLVED when this returns. */
function take(engine: VtesEngine, prefix: string): void {
  const id = ids(engine).find((x) => x.startsWith(prefix));
  if (!id) throw new Error(`not offered: ${prefix} (have ${ids(engine).join(", ")})`);
  runTrace(engine, [[whoDecides(engine)!, id]]);
  if (!id.startsWith("play:")) return;
  const s = engine.state;
  drive(engine, () => !s.frames.some((f) => f.kind === "cardPlay"));
}

/** Alice's V1 bleeds, Bob's M blocks; the combat is live at before-range. */
function intoCombat(
  cards: Array<[seat: "Alice" | "Bob" | "Carol", name: string]>,
  tweak: (s: GameState) => void = () => {},
) {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  Object.assign(must(state, "M"), { disciplines: {}, blood: 5, capacity: 8, strength: 1 });
  let n = 0;
  for (const [s, name] of cards) seat(state, s).hand.push({ id: `h${n++}`, name });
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
const trapCounters = (state: GameState): number[] =>
  seat(state, "Alice").permanents.filter((p) => p.card.name === "Trap").map((p) => p.counters ?? 0);
const atPressStep = (state: GameState, round: number) => (): boolean =>
  combat(state)?.step === "press" && combat(state)?.round === round;
const atStep = (state: GameState, step: CombatFrame["step"], round = 1) => (): boolean =>
  combat(state)?.step === step && combat(state)?.round === round;

// ---------------------------------------------------------------------------

describe("Trap (102012)", () => {
  it("burns a counter for a standing press each round, and runs out after three", () => {
    const { state, engine } = intoCombat([["Alice", "Trap"], ["Alice", "Trap"]]);
    // No Discipline: any combatant may play it, before range in round 1.
    take(engine, "play:Trap:basic:V1");
    expect(trapCounters(state)).toEqual([3]);
    drive(engine, atPressStep(state, 1));
    // Applied before anyone is asked [ANK 20200525-1].
    expect(trapCounters(state)).toEqual([2]);
    expect(cf(state).willContinue).toBe(true);
    // Round 2: "only usable … during the first round of combat".
    drive(engine, atStep(state, "beforeRange", 2));
    drive(engine, () => whoDecides(engine) === "Alice");
    expect(offered(engine, "play:Trap")).toBe(false);
    drive(engine, atPressStep(state, 3));
    expect(trapCounters(state)).toEqual([0]);
    expect(cf(state).willContinue).toBe(true);
    // Round 4: no counter left, so no press; the combat ends there.
    drive(engine, atPressStep(state, 4));
    expect(trapCounters(state)).toEqual([0]);
    expect(cf(state).willContinue).toBe(false);
    drive(engine, () => combat(state) === undefined);
    // "Burn this card at the end of combat."
    expect(trapCounters(state)).toEqual([]);
    expect((seat(state, "Alice").ashHeap ?? []).some((c) => c.name === "Trap")).toBe(true);
  });

  it("either combatant can press to end it", () => {
    const { state, engine } = intoCombat([["Alice", "Trap"], ["Bob", "Psyche!"]], (s) => {
      must(s, "M").disciplines = { cel: "basic" };
    });
    take(engine, "play:Trap:basic:V1");
    drive(engine, atPressStep(state, 1));
    drive(engine, () => whoDecides(engine) === "Bob");
    take(engine, "play:Psyche!:basic:M");
    expect(cf(state).willContinue).toBe(false);
    drive(engine, () => combat(state) === undefined || cf(state).round === 2);
    expect(combat(state)).toBeUndefined();
  });

  it("a second Trap's press stands once the first is cancelled", () => {
    const { state, engine } = intoCombat(
      [["Alice", "Trap"], ["Alice", "Trap"], ["Bob", "Psyche!"]],
      (s) => void (must(s, "M").disciplines = { cel: "basic" }),
    );
    take(engine, "play:Trap:basic:V1");
    drive(engine, () => whoDecides(engine) === "Alice" && offered(engine, "play:Trap"));
    take(engine, "play:Trap:basic:V1");
    drive(engine, atPressStep(state, 1));
    expect(trapCounters(state)).toEqual([2, 2]);
    drive(engine, () => whoDecides(engine) === "Bob");
    take(engine, "play:Psyche!:basic:M");
    // The queued press stands at once.
    expect(cf(state).willContinue).toBe(true);
    drive(engine, () => combat(state) === undefined || cf(state).round === 2);
    expect(cf(state).round).toBe(2);
  });

  // Nosferatu Putrescence is playable by a vampire NOT in the combat, so
  // it can come from either a combatant's controller or an outsider.
  const resetRun = (who: "Bob" | "Carol", by: "W" | "N") => {
    const { state, engine } = intoCombat(
      [["Alice", "Trap"], [who, "Nosferatu Putrescence"]],
      (s) => void (must(s, "M").clan = "Nosferatu"),
    );
    take(engine, "play:Trap:basic:V1");
    drive(engine, atStep(state, "beforeRange", 2));
    expect(trapCounters(state)).toEqual([2]);
    drive(engine, () => whoDecides(engine) === who && offered(engine, "play:Nosferatu Putrescence"));
    take(engine, `play:Nosferatu Putrescence:basic:${by}`);
    return trapCounters(state);
  };

  it("resets to 3 when a combatant's controller plays a card", () => {
    // Bob controls the blocker; his play counts even from a vampire that is
    // not itself in the fight.
    expect(resetRun("Bob", "W")).toEqual([3]);
  });

  it("does not reset for a card played by a seat outside the combat", () => {
    // Owner ruling 2026-11-29: "anyone who is involved in the combat".
    expect(resetRun("Carol", "N")).toEqual([2]);
  });
});

describe("Drawing Out the Beast (100585)", () => {
  const setup = (level: "basic" | "superior", extra: Array<["Alice" | "Bob", string]> = [], tweak = (_s: GameState) => {}) =>
    intoCombat([["Alice", "Drawing Out the Beast"], ["Alice", "Drawing Out the Beast"], ...extra], (s) => {
      must(s, "V1").disciplines = { ani: level };
      tweak(s);
    });

  it("gives the opposing vampire +1 strength and three bars, once each combat", () => {
    const { state, engine } = setup("basic");
    take(engine, "play:Drawing Out the Beast:basic:V1");
    expect(cf(state).strengthBonus.opposing).toBe(1);
    expect(cf(state).strengthBonus.acting).toBe(0);
    const r = cf(state).restrict.opposing;
    expect(r).toMatchObject({ noManeuverToLong: true, noPressToEnd: true, equipment: true });
    // Only one direction each: the full bars stay off.
    expect(r.maneuver).toBe(false);
    expect(r.press).toBe(false);
    expect(cf(state).restrict.acting.equipment).toBe(false);
    // "A vampire may play only one … each combat."
    drive(engine, () => whoDecides(engine) === "Alice");
    expect(offered(engine, "play:Drawing Out the Beast")).toBe(false);
  });

  it("is not usable against an ally", () => {
    const { engine } = setup("basic", [], (s) => void (must(s, "M").kind = "ally"));
    expect(whoDecides(engine)).toBe("Alice");
    expect(offered(engine, "play:Drawing Out the Beast")).toBe(false);
  });

  it("bars the maneuver to long range but not the one back to close", () => {
    const close = setup("basic");
    take(close.engine, "play:Drawing Out the Beast:basic:V1");
    cf(close.state).maneuverCredits.opposing = 1;
    drive(close.engine, () => combat(close.state)?.step === "range" && cf(close.state).awaiting === "opposing");
    expect(cf(close.state).range).toBe("close");
    expect(offered(close.engine, "maneuver:credit")).toBe(false);

    const long = setup("basic");
    take(long.engine, "play:Drawing Out the Beast:basic:V1");
    cf(long.state).maneuverCredits.acting = 1;
    cf(long.state).maneuverCredits.opposing = 1;
    drive(long.engine, () => combat(long.state)?.step === "range");
    take(long.engine, "maneuver:credit"); // Alice opens to long range
    expect(cf(long.state).range).toBe("long");
    expect(whoDecides(long.engine)).toBe("Bob");
    expect(offered(long.engine, "maneuver:credit")).toBe(true);
  });

  it("bars the press to end, not the press to continue", () => {
    const { state, engine } = setup("basic");
    take(engine, "play:Drawing Out the Beast:basic:V1");
    cf(state).pressesCombat.acting = 1;
    cf(state).pressesCombat.opposing = 2;
    drive(engine, atPressStep(state, 1));
    expect(whoDecides(engine)).toBe("Alice");
    take(engine, "press:continue");
    // Bob holds two press credits and may not cancel Alice's press.
    expect(whoDecides(engine)).toBe("Bob");
    expect(offered(engine, "press:end")).toBe(false);

    // …but may press to continue himself when nothing stands.
    const other = setup("basic");
    take(other.engine, "play:Drawing Out the Beast:basic:V1");
    cf(other.state).pressesCombat.opposing = 1;
    drive(other.engine, atPressStep(other.state, 1));
    take(other.engine, "pass"); // Alice
    expect(whoDecides(other.engine)).toBe("Bob");
    expect(offered(other.engine, "press:continue")).toBe(true);
  });

  it("superior: 1 unpreventable damage to the opposing vampire in each press step", () => {
    const blood = (level: "basic" | "superior"): number => {
      const { state, engine } = setup(level);
      take(engine, `play:Drawing Out the Beast:${level}:V1`);
      drive(engine, atPressStep(state, 1));
      return must(state, "M").blood;
    };
    expect(blood("superior")).toBe(blood("basic") - 1);
  });

  it("Tranquility Shield takes back the strength, the bars and the damage", () => {
    const { state, engine } = setup("superior", [["Bob", "Tranquility Shield"]], (s) => {
      // "Requires a Salubri" is the Shield's clan icon.
      Object.assign(must(s, "M"), { disciplines: { for: "basic" }, clan: "Salubri" });
    });
    take(engine, "play:Drawing Out the Beast:superior:V1");
    expect(cf(state).roundDamage).toHaveLength(1);
    drive(engine, () => whoDecides(engine) === "Bob" && offered(engine, "play:Tranquility Shield"));
    take(engine, "play:Tranquility Shield:basic:M");
    expect(cf(state).strengthBonus.opposing).toBe(0);
    expect(cf(state).restrict.opposing).toEqual({ maneuver: false, press: false, equipment: false });
    expect(cf(state).roundDamage).toHaveLength(0);
  });
});

describe("Terror Frenzy (101960) — one direction each (fixed 0.11.84)", () => {
  const setup = () =>
    intoCombat([["Alice", "Terror Frenzy"]], (s) => {
      must(s, "V1").disciplines = { ani: "basic" };
    });

  it("leaves the opposing minion's maneuver to long range open", () => {
    const { state, engine } = setup();
    take(engine, "play:Terror Frenzy:basic:V1");
    cf(state).maneuverCredits.opposing = 1;
    drive(engine, () => combat(state)?.step === "range" && cf(state).awaiting === "opposing");
    expect(cf(state).range).toBe("close");
    expect(offered(engine, "maneuver:credit")).toBe(true);
  });

  it("bars the opposing minion's maneuver to close range", () => {
    const { state, engine } = setup();
    take(engine, "play:Terror Frenzy:basic:V1");
    cf(state).maneuverCredits.acting = 1;
    cf(state).maneuverCredits.opposing = 1;
    drive(engine, () => combat(state)?.step === "range");
    take(engine, "maneuver:credit");
    expect(whoDecides(engine)).toBe("Bob");
    expect(offered(engine, "maneuver:credit")).toBe(false);
  });

  it("bars the press to continue and leaves the press to end", () => {
    const { state, engine } = setup();
    take(engine, "play:Terror Frenzy:basic:V1");
    cf(state).pressesCombat.acting = 1;
    cf(state).pressesCombat.opposing = 1;
    drive(engine, atPressStep(state, 1));
    take(engine, "pass"); // Alice
    expect(whoDecides(engine)).toBe("Bob");
    expect(offered(engine, "press:continue")).toBe(false);
    take(engine, "pass");
    // A fresh look: Alice presses, and now Bob may cancel it.
    const again = setup();
    take(again.engine, "play:Terror Frenzy:basic:V1");
    cf(again.state).pressesCombat.acting = 1;
    cf(again.state).pressesCombat.opposing = 1;
    drive(again.engine, atPressStep(again.state, 1));
    take(again.engine, "press:continue");
    expect(offered(again.engine, "press:end")).toBe(true);
    expect(state).toBeDefined();
  });
});

describe("Mighty Grapple (101209)", () => {
  it("is a grapple card", () => {
    expect(cardSpecs.find((s) => s.name === "Mighty Grapple")?.keywords).toEqual(["grapple"]);
  });

  it("basic: a press to continue, never one to end", () => {
    const { state, engine } = intoCombat([["Alice", "Mighty Grapple"], ["Bob", "Mighty Grapple"]], (s) => {
      must(s, "V1").disciplines = { pot: "basic" };
      must(s, "M").disciplines = { pot: "basic" };
    });
    drive(engine, atPressStep(state, 1));
    expect(offered(engine, "play:Mighty Grapple:basic:V1")).toBe(true);
    take(engine, "play:Mighty Grapple:basic:V1");
    expect(cf(state).willContinue).toBe(true);
    expect(whoDecides(engine)).toBe("Bob");
    expect(offered(engine, "play:Mighty Grapple")).toBe(false);
  });

  it("superior: +1 hand damage and a continue-only press for this round", () => {
    const { state, engine } = intoCombat([["Alice", "Mighty Grapple"]], (s) => {
      must(s, "V1").disciplines = { pot: "superior" };
    });
    drive(engine, () => offered(engine, "play:Mighty Grapple:superior:V1"));
    take(engine, "play:Mighty Grapple:superior:V1");
    cf(state).pressesCombat.opposing = 1;
    drive(engine, atPressStep(state, 1));
    // Strength 1 hand strike at +1.
    expect(must(state, "M").blood).toBe(3);
    expect(offered(engine, "press:continue")).toBe(true);
    take(engine, "pass"); // Alice keeps it
    take(engine, "press:continue"); // Bob continues instead
    // Continue-only: it cannot cancel Bob's press.
    expect(whoDecides(engine)).toBe("Alice");
    expect(offered(engine, "press:end")).toBe(false);
    // "The optional press can only be used during the current round."
    drive(engine, atPressStep(state, 2));
    expect(whoDecides(engine)).toBe("Alice");
    expect(offered(engine, "press:continue")).toBe(false);
  });
});
