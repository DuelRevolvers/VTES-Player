/**
 * Bundle E, wave E9 (docs/tzimisce-design.md §1 and §8.10): the strike that
 * is canceled and chosen again (Primal Instincts, 101485), the damage a
 * whole combat adds up (Kraken's Kiss, 101066), the vampire who would be
 * burned (Reform Body, 101581), and the damage dealt back once a strike
 * resolution is done (Blood of Acid, 100203).
 *
 * Alice's V1 bleeds and Bob's M blocks, with 7 blood of 8 and 1 strength
 * each, so V1 is the acting vampire of the combat.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { damageToCome, redactFor, VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, testRegistry } from "../engine/fixtures.ts";
import {
  attach, blood, board, combat, combatOver, events, give, hurt, ids, intoCombat, must, offered, pending, seat, strikeTime, taken,
} from "./block-combat.ts";

type Tweak = (s: GameState) => void;
type Disciplines = Record<string, "basic" | "superior">;

const LATE = "combat.beforeResolution";
const PRIMAL = "play:Primal Instincts";

const both =
  (...tweaks: Tweak[]): Tweak =>
  (s) => {
    for (const t of tweaks) t(s);
  };
const dressed =
  (disciplines: Disciplines, ...cards: string[]): Tweak =>
  (s) => {
    must(s, "V1").disciplines = { ...disciplines };
    give(s, "Alice", ...cards);
  };
const foe =
  (disciplines: Disciplines, ...cards: string[]): Tweak =>
  (s) => {
    must(s, "M").disciplines = { ...disciplines };
    give(s, "Bob", ...cards);
  };

const inWindow = (engine: VtesEngine, who: string, w: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === w;

// `runTrace` skips a step where everybody can only pass, and that step is
// part of what these tests look at, so these answer the engine directly.

function pick(engine: VtesEngine, prefix: string): void {
  const id = ids(engine).find((x) => x.startsWith(prefix));
  if (!id) throw new Error(`no ${prefix} in ${engine.decision()?.window}: ${ids(engine).join(", ")}`);
  engine.choose(id);
}

function drive(engine: VtesEngine, until: () => boolean, prefer: string[] = []): void {
  for (let i = 0; i < 400; i++) {
    if (until()) return;
    const o = ids(engine);
    const id = [...prefer, "pass", "strike:hand", ""]
      .map((p) => o.find((x) => x.startsWith(p)))
      .find((x) => x !== undefined);
    if (id === undefined) throw new Error("game ended before the condition held");
    engine.choose(id);
  }
  throw new Error(`condition never held; now in ${engine.decision()?.window}`);
}

function resolve(state: GameState, engine: VtesEngine, prefix: string): void {
  pick(engine, prefix);
  drive(engine, () => pending(state) === undefined);
}

/** Every window opened until `until`, as `seat@window`. */
function asked(engine: VtesEngine, until: () => boolean): string[] {
  const seen: string[] = [];
  drive(engine, () => {
    const dp = engine.decision();
    if (dp) seen.push(`${dp.seat}@${dp.window}`);
    return until();
  });
  return seen;
}

/** Alice plays or picks `mine`, Bob picks `theirs`, and Alice is asked in the
 *  step between the choices and the resolution. */
function chosen(tweak: Tweak, mine = "strike:hand", theirs = "strike:hand", range: "close" | "long" = "close") {
  const r = intoCombat(tweak);
  drive(r.engine, strikeTime(r.engine, "Alice"));
  combat(r.state)!.range = range;
  resolve(r.state, r.engine, mine);
  drive(r.engine, inWindow(r.engine, "Alice", LATE), [theirs]);
  return r;
}

/** A saved and reloaded game, from here. */
function reloaded(state: GameState): { state: GameState; engine: VtesEngine } {
  const copy = JSON.parse(JSON.stringify(state)) as GameState;
  return { state: copy, engine: new VtesEngine(copy, testRegistry) };
}

describe("Primal Instincts (101485)", () => {
  const AUS = { aus: "superior" } as const;

  it("[aus] is a dodge, and the cancel isn't offered while strikes are chosen", () => {
    const { state, engine } = intoCombat(dressed(AUS, "Primal Instincts"));
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, `${PRIMAL}:basic`)).toBe(true);
    expect(offered(engine, `${PRIMAL}:superior`)).toBe(false);
    resolve(state, engine, `${PRIMAL}:basic`);
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(6);
    expect(taken(state, "V1")).toEqual([]);
    expect(taken(state, "M")).toEqual([]);
  });

  it("[AUS] cancels the strike: only V1 chooses again, and M's strike stands", () => {
    const { state, engine } = chosen(dressed(AUS, "Primal Instincts", "Stutter-Step"));
    must(state, "V1").disciplines.cel = "basic";
    expect(offered(engine, `${PRIMAL}:superior`)).toBe(true);
    expect(offered(engine, `${PRIMAL}:basic`)).toBe(false);
    const theirs = combat(state)!.strikes.opposing;
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(blood(state, "V1")).toBe(6);
    expect(combat(state)!.step).toBe("chooseStrike");
    expect(engine.decision()!.seat).toBe("Alice");
    expect(combat(state)!.strikes.acting).toBeNull();
    expect(combat(state)!.strikes.opposing).toEqual(theirs);
    resolve(state, engine, "play:Stutter-Step:basic");
    expect(asked(engine, combatOver(state))).not.toContain("Bob@combat.chooseStrike");
    expect(taken(state, "V1")).toEqual([]);
    expect(taken(state, "M")).toEqual([]);
    expect((seat(state, "Alice").ashHeap ?? []).map((c) => c.name).sort()).toEqual([
      "Primal Instincts",
      "Stutter-Step",
    ]);
  });

  it("[AUS] can be played again on the new strike", () => {
    const { state, engine } = chosen(dressed(AUS, "Primal Instincts", "Primal Instincts"));
    resolve(state, engine, `${PRIMAL}:superior`);
    pick(engine, "strike:hand");
    drive(engine, inWindow(engine, "Alice", LATE));
    expect(offered(engine, `${PRIMAL}:superior`)).toBe(true);
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(blood(state, "V1")).toBe(5);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("[AUS] takes back the press the canceled strike gave [RTR 20040501]", () => {
    const setup = dressed(AUS, "Primal Instincts", "Backflip");
    const { state, engine } = chosen(setup, "play:Backflip", "strike:hand", "long");
    expect(combat(state)!.presses.acting).toBe(1);
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(combat(state)!.presses.acting).toBe(0);
    pick(engine, "strike:hand");
    let pressSteps = 0;
    drive(engine, () => {
      if (engine.decision()?.window === "combat.press" && engine.decision()?.seat === "Alice") {
        pressSteps++;
        expect(offered(engine, "press:")).toBe(false);
      }
      return combatOver(state)();
    });
    expect(pressSteps).toBeGreaterThan(0);
  });

  it("the press is there when nothing cancels the strike", () => {
    const { state, engine } = chosen(dressed(AUS, "Primal Instincts", "Backflip"), "play:Backflip", "strike:hand", "long");
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    expect(combat(state)!.presses.acting).toBe(1);
    expect(offered(engine, "press:continue")).toBe(true);
  });

  it("[AUS] a press that another card gave stays", () => {
    const { state, engine } = chosen(
      both(dressed(AUS, "Primal Instincts", "Backflip"), (s) => {
        attach(s, "V1", "presser", "Blood Doll", { statics: { pressPerCombat: 1 } });
      }),
      "play:Backflip",
      "strike:hand",
      "long",
    );
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(combat(state)!.presses.acting).toBe(0);
    expect(combat(state)!.pressesCombat.acting).toBe(1);
  });

  it("[AUS] takes back a limited additional strike, and the limit with it [LSJ 20030224]", () => {
    const { state, engine } = chosen(
      both(dressed({ aus: "superior", cel: "basic" }, "Primal Instincts", "Dust Up", "Blur"), (s) => {
        must(s, "V1").sect = "anarch";
      }),
      "play:Dust Up",
    );
    expect(combat(state)!.additionalStrikes.acting).toBe(1);
    expect(combat(state)!.usedLimitedAddl.acting).toBe(true);
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(combat(state)!.additionalStrikes.acting).toBe(0);
    expect(combat(state)!.usedLimitedAddl.acting).toBe(false);
    expect(offered(engine, "play:Blur")).toBe(true);
  });

  it("[AUS] the canceled strike's Aim goes with it, and another may be played", () => {
    const r = intoCombat(dressed(AUS, "Primal Instincts", "Target Vitals", "Target Vitals"));
    const { state, engine } = r;
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, "play:Target Vitals");
    expect(offered(engine, "play:Target Vitals")).toBe(false);
    pick(engine, "strike:hand");
    drive(engine, inWindow(engine, "Alice", LATE));
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(combat(state)!.aimRiders!.acting).toEqual([]);
    expect(offered(engine, "play:Target Vitals")).toBe(true);
    pick(engine, "strike:hand");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("[AUS] a weapon whose maneuver was used is still the only initial strike (p. 30)", () => {
    const r = intoCombat(
      both(dressed(AUS, "Primal Instincts"), (s) => void attach(s, "V1", "gun1", ".44 Magnum")),
    );
    const { state, engine } = r;
    drive(engine, inWindow(engine, "Alice", "combat.range"));
    pick(engine, "ability:.44 Magnum:gun1:maneuver");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:.44 Magnum:gun1:strike");
    drive(engine, inWindow(engine, "Alice", LATE));
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(offered(engine, "strike:hand")).toBe(false);
    expect(offered(engine, "ability:.44 Magnum:gun1:strike")).toBe(true);
  });

  it("NEGATIVE SPACE: not for the opposing vampire", () => {
    const { state, engine } = intoCombat(foe(AUS, "Primal Instincts"));
    drive(engine, inWindow(engine, "Bob", "combat.chooseStrike"));
    expect(offered(engine, `${PRIMAL}:basic`)).toBe(true);
    pick(engine, "strike:hand");
    drive(engine, inWindow(engine, "Bob", LATE));
    expect(ids(engine)).toEqual(["pass"]);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("NEGATIVE SPACE: not with basic Auspex, and not at 0 blood", () => {
    const basic = chosen(dressed({ aus: "basic" }, "Primal Instincts"));
    expect(ids(basic.engine)).toEqual(["pass"]);
    const poor = intoCombat(dressed(AUS, "Primal Instincts"));
    must(poor.state, "V1").blood = 0;
    drive(poor.engine, inWindow(poor.engine, "Alice", LATE), ["strike:hand"]);
    expect(ids(poor.engine)).toEqual(["pass"]);
  });

  it("NEGATIVE SPACE: not when the opposing minion has chosen no strike", () => {
    const { state, engine } = intoCombat(dressed(AUS, "Primal Instincts"));
    combat(state)!.strikeBarred = { minion: "M", round: 1 };
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    expect(combat(state)!.strikes.opposing!.none).toBe(true);
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("NEGATIVE SPACE: not when V1 cannot strike, so there's nothing to cancel", () => {
    const { state, engine } = intoCombat(dressed(AUS, "Primal Instincts"));
    combat(state)!.strikeBarred = { minion: "V1", round: 1 };
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("NEGATIVE SPACE: not on an additional strike that M doesn't answer", () => {
    const { state, engine } = intoCombat(
      dressed({ aus: "superior", cel: "basic" }, "Primal Instincts", "Blur"),
    );
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, "play:Blur");
    pick(engine, "strike:hand");
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    expect(offered(engine, `${PRIMAL}:superior`)).toBe(true);
    drive(engine, () => combat(state)?.strikeRound === "additional");
    drive(engine, inWindow(engine, "Alice", LATE), ["strike:hand"]);
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("opens the step for a deck that holds it, and for no other", () => {
    const none = intoCombat();
    expect(asked(none.engine, combatOver(none.state)).filter((x) => x.endsWith(LATE))).toEqual([]);
    const library = intoCombat((s) => {
      must(s, "V1").disciplines = { ...AUS };
      seat(s, "Alice").library.push({ id: "A-l0", name: "Primal Instincts" });
    });
    const late: string[][] = [];
    drive(library.engine, () => {
      if (library.engine.decision()?.window === LATE) late.push(ids(library.engine));
      return combatOver(library.state)();
    });
    expect(late).toEqual([["pass"]]);
  });

  it("a game saved after the cancel goes on the same way", () => {
    const { state, engine } = chosen(dressed(AUS, "Primal Instincts", "Backflip"), "play:Backflip", "strike:hand", "long");
    const early = reloaded(state);
    resolve(early.state, early.engine, `${PRIMAL}:superior`);
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(combat(early.state)).toEqual(combat(state));
    const later = reloaded(state);
    drive(later.engine, combatOver(later.state));
    drive(engine, combatOver(state));
    expect(events(later.state, "DamageInflicted")).toEqual(events(state, "DamageInflicted"));
  });
});

describe("Kraken's Kiss (101066)", () => {
  const KISS = "play:Kraken's Kiss";
  const VIC = { vic: "superior" } as const;
  const STEAL = "strike:stealBlood:2";

  const strengthOf =
    (n: number): Tweak =>
    (s) => {
      must(s, "M").strength = n;
    };
  /** A press for each round, so a combat can go on. */
  const presses: Tweak = (s) => {
    attach(s, "M", "presser", "Blood Doll", { statics: { pressPerCombat: 1 } });
  };
  const inRound = (state: GameState, n: number) => (): boolean => combat(state)?.round === n;
  const fell = (state: GameState): string[] => events(state, "WentToTorpor").map((e) => e.minion);

  /** V1 strikes with Kraken's Kiss against M's hand strike, and the pair
   *  resolves. */
  function kiss(tweak: Tweak, level: "basic" | "superior" = "basic") {
    const r = intoCombat(both(dressed(VIC, "Kraken's Kiss"), tweak));
    drive(r.engine, strikeTime(r.engine, "Alice"));
    resolve(r.state, r.engine, `${KISS}:${level}`);
    return r;
  }

  it("[vic] is strength + 1, ranged, and no hand strike", () => {
    const r = intoCombat(both(dressed(VIC, "Kraken's Kiss"), strengthOf(1)));
    drive(r.engine, strikeTime(r.engine, "Alice"));
    combat(r.state)!.range = "long";
    combat(r.state)!.handStrikesAggravated.acting = true;
    resolve(r.state, r.engine, `${KISS}:basic`);
    drive(r.engine, combatOver(r.state));
    expect(blood(r.state, "V1")).toBe(6);
    expect(taken(r.state, "M")).toEqual([[2, false]]);
    expect(taken(r.state, "V1")).toEqual([]);
  });

  it("[vic] 4 damage from the opposing strike of the same pair sends V1 to torpor", () => {
    const { state, engine } = kiss(strengthOf(4));
    drive(engine, combatOver(state));
    expect(fell(state)).toEqual(["V1"]);
    // It mended every point: the clause sent it, not the wound.
    expect(blood(state, "V1")).toBe(2);
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("[vic] 3 damage doesn't", () => {
    const { state, engine } = kiss(strengthOf(3));
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(3);
    expect(fell(state)).toEqual([]);
  });

  it("[vic] the damage adds up over the rounds of the combat", () => {
    const { state, engine } = kiss(both(strengthOf(2), presses));
    drive(engine, inRound(state, 2), ["press:continue"]);
    expect(fell(state)).toEqual([]);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[2, false], [2, false]]);
    expect(fell(state)).toEqual(["V1"]);
  });

  it("[vic] damage from before the card was played isn't counted [LSJ 20010610]", () => {
    const { state, engine } = intoCombat(both(dressed(VIC, "Kraken's Kiss"), strengthOf(3), presses));
    drive(engine, inRound(state, 2), ["press:continue"]);
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, `${KISS}:basic`);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[3, false], [3, false]]);
    expect(blood(state, "V1")).toBe(0);
    expect(fell(state)).toEqual([]);
  });

  it("[vic] prevented damage isn't counted", () => {
    const { state, engine } = kiss(
      both(strengthOf(5), (s) => {
        must(s, "V1").disciplines.for = "superior";
        give(s, "Alice", "Undead Persistence");
      }),
    );
    drive(engine, () => offered(engine, "play:Undead Persistence:superior"));
    resolve(state, engine, "play:Undead Persistence:superior");
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(3);
    expect(fell(state)).toEqual([]);
  });

  it("[vic] environmental damage is counted", () => {
    const { state, engine } = kiss(
      both(strengthOf(2), (s) => {
        attach(s, "M", "crow1", "Raven Spy", { statics: { combatRoundDamage: { amount: 2, ranged: true } } });
      }),
    );
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[2, false], [2, false]]);
    expect(fell(state)).toEqual(["V1"]);
  });

  it("[vic] a first strike that lands before it does count, once it has resolved", () => {
    const { state, engine } = kiss(
      both(strengthOf(4), (s) => {
        attach(s, "M", "quick", "Blood Doll", { statics: { firstStrike: true } });
      }),
    );
    drive(engine, combatOver(state));
    // V1 was still ready after the first strike, so its own strike landed.
    expect(taken(state, "M")).toEqual([[2, false]]);
    expect(fell(state)).toEqual(["V1"]);
  });

  it("[vic] nothing follows a strike that never resolves", () => {
    const { state, engine } = kiss(
      both(
        strengthOf(4),
        foe({ pre: "basic" }, "Majesty"),
        (s) => {
          attach(s, "V1", "crow1", "Raven Spy", { statics: { combatRoundDamage: { amount: 1, ranged: true } } });
        },
      ),
    );
    drive(engine, combatOver(state), ["play:Majesty"]);
    expect(taken(state, "V1")).toEqual([]);
    expect(fell(state)).toEqual([]);
  });

  it("[vic] Undead Persistence holds V1 up until the combat ends", () => {
    const { state, engine } = kiss(
      both(strengthOf(4), (s) => {
        must(s, "V1").disciplines.for = "basic";
        give(s, "Alice", "Undead Persistence");
      }),
    );
    drive(engine, () => offered(engine, "play:Undead Persistence:basic"));
    expect(engine.decision()!.window).toBe("combat.goingToTorpor");
    resolve(state, engine, "play:Undead Persistence:basic");
    drive(engine, inRound(state, 2), ["press:continue"]);
    expect(fell(state)).toEqual([]);
    drive(engine, combatOver(state));
    expect(fell(state)).toEqual(["V1"]);
  });

  it("[vic] a Minor Boon keeps V1 out of torpor", () => {
    const { state, engine } = kiss(both(strengthOf(4), (s) => give(s, "Carol", "Minor Boon")));
    drive(engine, () => offered(engine, "play:Minor Boon"));
    expect(combat(state)).toBeUndefined();
    resolve(state, engine, "play:Minor Boon");
    drive(engine, () => state.frames.length === 1);
    expect(fell(state)).toEqual([]);
    expect(must(state, "V1").inTorpor).toBe(false);
  });

  it("[vic] Psyche!'s new combat starts the count over", () => {
    const { state, engine } = kiss(
      both(strengthOf(3), foe({ cel: "superior" }, "Psyche!"), (s) => {
        must(s, "V1").blood = 8;
      }),
    );
    drive(engine, () => offered(engine, "play:Psyche!:superior"));
    resolve(state, engine, "play:Psyche!:superior");
    drive(engine, () => events(state, "CombatEnded").length === 1);
    expect(combat(state)?.damageWatch).toBeUndefined();
    drive(engine, () => events(state, "CombatEnded").length === 2);
    expect(taken(state, "V1")).toEqual([[3, false], [3, false]]);
    expect(fell(state)).toEqual([]);
  });

  it("[VIC] gives a press to continue, for this round only [TOM 19960521]", () => {
    const { state, engine } = kiss(strengthOf(1), "superior");
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    expect(offered(engine, "press:continue")).toBe(true);
    drive(engine, inRound(state, 2), ["press:continue"]);
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    expect(offered(engine, "press:")).toBe(false);
  });

  it("[VIC] can steal 2 blood once in each round of the combat", () => {
    const { state, engine } = kiss(both(strengthOf(1), presses), "superior");
    must(state, "M").blood = 8;
    drive(engine, inRound(state, 2), ["press:continue"]);
    for (const n of [2, 3]) {
      drive(engine, strikeTime(engine, "Alice"));
      expect(combat(state)!.round).toBe(n);
      expect(offered(engine, STEAL)).toBe(true);
      const mine = blood(state, "V1");
      const theirs = blood(state, "M");
      pick(engine, STEAL);
      drive(engine, inWindow(engine, "Alice", "combat.press"));
      // It took 2, and then M's hand strike cost it 1.
      expect(blood(state, "V1")).toBe(mine + 2 - 1);
      expect(blood(state, "M")).toBe(theirs - 2);
      if (n === 2) drive(engine, inRound(state, 3), ["press:continue"]);
    }
  });

  it("[VIC] not twice in one round, additional strikes included", () => {
    const { state, engine } = intoCombat(dressed({ vic: "superior", cel: "superior" }, "Kraken's Kiss", "Blur"));
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, "play:Blur:superior");
    expect(offered(engine, STEAL)).toBe(false);
    resolve(state, engine, `${KISS}:superior`);
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine).filter((x) => x === STEAL)).toHaveLength(1);
    pick(engine, STEAL);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, STEAL)).toBe(false);
    expect(offered(engine, "strike:hand")).toBe(true);
  });

  it("[VIC] two copies are two steals, and one option", () => {
    const { state, engine } = intoCombat(
      dressed({ vic: "superior", cel: "superior" }, "Kraken's Kiss", "Kraken's Kiss", "Blur", "Blur"),
    );
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, "play:Blur:superior");
    resolve(state, engine, `${KISS}:superior`);
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, `${KISS}:superior`);
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine).filter((x) => x === STEAL)).toHaveLength(1);
    combat(state)!.additionalStrikes.acting += 2; // room for both, and one more
    pick(engine, STEAL);
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine).filter((x) => x === STEAL)).toHaveLength(1);
    pick(engine, STEAL);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, STEAL)).toBe(false);
  });

  it("[VIC] steals what's there from a minion with 1 blood [RTR 20010711]", () => {
    const { state, engine } = kiss(both(strengthOf(1), presses), "superior");
    drive(engine, inRound(state, 2), ["press:continue"]);
    must(state, "M").blood = 1;
    drive(engine, strikeTime(engine, "Alice"));
    const mine = blood(state, "V1");
    pick(engine, STEAL);
    drive(engine, combatOver(state));
    expect(blood(state, "M")).toBe(0);
    expect(blood(state, "V1")).toBe(mine + 1 - 1);
    expect(must(state, "M").inTorpor).toBe(false);
  });

  it("[VIC] under Immortal Grapple's bar, the steal isn't offered", () => {
    const { state, engine } = kiss(both(strengthOf(1), presses), "superior");
    drive(engine, inRound(state, 2), ["press:continue"]);
    combat(state)!.handStrikesOnly = true;
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, STEAL)).toBe(false);
  });

  it("NEGATIVE SPACE: [vic] gives no press and no steal", () => {
    const { state, engine } = kiss(both(strengthOf(1), presses));
    drive(engine, inWindow(engine, "Alice", "combat.press"));
    expect(offered(engine, "press:")).toBe(false);
    drive(engine, inRound(state, 2), ["press:continue"]);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, STEAL)).toBe(false);
  });

  it("canceled by Primal Instincts, nothing it says holds [RTR 20040501]", () => {
    const { state, engine } = chosen(
      both(dressed({ vic: "superior", aus: "superior" }, "Kraken's Kiss", "Primal Instincts"), strengthOf(4)),
      `${KISS}:superior`,
    );
    expect(combat(state)!.pressesContinueOnlyRound!.acting).toBe(1);
    resolve(state, engine, `${PRIMAL}:superior`);
    expect(combat(state)!.pressesContinueOnlyRound!.acting).toBe(0);
    expect(offered(engine, STEAL)).toBe(false);
    pick(engine, "strike:hand");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[4, false]]);
    expect(fell(state)).toEqual([]);
  });

  it("a game saved in round 2 remembers the count and the steal", () => {
    const { state, engine } = kiss(both(strengthOf(2), presses), "superior");
    drive(engine, inRound(state, 2), ["press:continue"]);
    const copy = reloaded(state);
    drive(copy.engine, strikeTime(copy.engine, "Alice"));
    expect(offered(copy.engine, STEAL)).toBe(true);
    drive(copy.engine, combatOver(copy.state));
    expect(fell(copy.state)).toEqual(["V1"]);
  });
});

describe("Reform Body (101581)", () => {
  const REFORM = "play:Reform Body";
  const VIC = { vic: "superior" } as const;
  const burning = (engine: VtesEngine) => (): boolean => engine.decision()?.window === "burning";
  const burned = (state: GameState): string[] => events(state, "MinionBurned").map((e) => e.minion);
  const inPlay = (state: GameState, id: string): MinionState | undefined =>
    state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  /** `who`'s hand strikes are aggravated, for `n`. */
  const claws = (r: { state: GameState }, who: "acting" | "opposing", n: number): void => {
    const cf = combat(r.state)!;
    cf.handStrikesAggravated[who] = true;
    must(r.state, cf[who]).strength = n;
  };
  /** V1's aggravated hand strike burns M, whose controller is ready for it. */
  function clawed(tweak: Tweak, n = 9) {
    const r = intoCombat(tweak);
    claws(r, "acting", n);
    return r;
  }

  describe("in combat", () => {
    it("[vic] M goes to torpor instead of burning, and the combat ends", () => {
      const { state, engine } = clawed(foe(VIC, "Reform Body"));
      drive(engine, burning(engine));
      expect(engine.decision()!.seat).toBe("Bob");
      expect(ids(engine).sort()).toEqual([
        "pass", `${REFORM}:basic:M:Bob-h0`, `${REFORM}:superior:M:Bob-h0`,
      ]);
      pick(engine, `${REFORM}:basic`);
      expect(pending(state)!.isCombat).toBe(true);
      expect(pending(state)!.isReaction).toBe(false);
      drive(engine, combatOver(state));
      expect(must(state, "M").inTorpor).toBe(true);
      expect(must(state, "M").burnPending).toBeUndefined();
      // The points it could pay for took all 7 blood first (p. 32).
      expect(blood(state, "M")).toBe(0);
      expect(burned(state)).toEqual([]);
      expect(events(state, "CombatEnded")).toHaveLength(1);
      expect((seat(state, "Bob").ashHeap ?? []).map((c) => c.name)).toContain("Reform Body");
    });

    it("[VIC] and M gains 2 blood", () => {
      const { state, engine } = clawed(foe(VIC, "Reform Body"));
      drive(engine, burning(engine));
      resolve(state, engine, `${REFORM}:superior`);
      drive(engine, combatOver(state));
      expect(must(state, "M").inTorpor).toBe(true);
      expect(blood(state, "M")).toBe(2);
    });

    it("is a combat card on its controller's own turn too", () => {
      const r = intoCombat(dressed(VIC, "Reform Body"));
      claws(r, "opposing", 9);
      drive(r.engine, burning(r.engine));
      expect(r.engine.decision()!.seat).toBe("Alice");
      resolve(r.state, r.engine, `${REFORM}:basic`);
      drive(r.engine, combatOver(r.state));
      expect(must(r.state, "V1").inTorpor).toBe(true);
    });

    it("declined, M burns as it always did", () => {
      const end = (tweak: Tweak) => {
        const { state, engine } = clawed(tweak);
        drive(engine, combatOver(state));
        return state;
      };
      const asked = end(foe(VIC, "Reform Body"));
      const never = end(foe(VIC));
      expect(inPlay(asked, "M")).toBeUndefined();
      const after = (s: GameState): string[] =>
        s.eventLog.slice(s.eventLog.findIndex((e) => e.type === "MinionBurned")).map((e) => e.type);
      expect(after(asked)).toEqual(after(never));
      expect(events(never, "BurnPending")).toEqual([]);
      expect(events(asked, "BurnPending")).toHaveLength(1);
    });

    it("[basic vic] can't play the superior", () => {
      const { engine } = clawed(foe({ vic: "basic" }, "Reform Body"));
      drive(engine, burning(engine));
      expect(offered(engine, `${REFORM}:basic`)).toBe(true);
      expect(offered(engine, `${REFORM}:superior`)).toBe(false);
    });

    it("NEGATIVE SPACE: isn't asked for a vampire who is only wounded", () => {
      // 1 point wounds, and the 7 after it take the 7 blood.
      const { state, engine } = clawed(foe(VIC, "Reform Body"), 8);
      expect(asked(engine, combatOver(state))).not.toContain("Bob@burning");
      expect(must(state, "M").inTorpor).toBe(true);
      expect(blood(state, "M")).toBe(0);
    });

    it("the pause follows the deck and the Discipline, never the hand", () => {
      const windows = (tweak: Tweak): string[] => {
        const { state, engine } = clawed(tweak);
        const seen = asked(engine, combatOver(state));
        expect(inPlay(state, "M")).toBeUndefined();
        return seen.filter((w) => w.endsWith("@burning"));
      };
      const inLibrary: Tweak = (s) => {
        must(s, "M").disciplines = { ...VIC };
        seat(s, "Bob").library.push({ id: "deep", name: "Reform Body" });
      };
      expect(windows(foe(VIC, "Reform Body"))).toEqual(["Bob@burning"]);
      expect(windows(inLibrary)).toEqual(["Bob@burning"]);
      // No such card in the deck; no Vicissitude; and somebody else's deck.
      expect(windows(foe(VIC))).toEqual([]);
      expect(windows(foe({ pro: "superior" }, "Reform Body"))).toEqual([]);
      expect(windows(both(foe(VIC), (s) => give(s, "Alice", "Reform Body")))).toEqual([]);
      expect(windows(both(foe(VIC), (s) => give(s, "Carol", "Reform Body")))).toEqual([]);
    });

    it("a second copy answers a canceled first one", () => {
      const { state, engine } = clawed(
        both(foe(VIC, "Reform Body", "Reform Body"), (s) => give(s, "Carol", "Direct Intervention")),
      );
      drive(engine, burning(engine));
      pick(engine, `${REFORM}:superior`);
      drive(engine, () => pending(state) === undefined, ["play:Direct Intervention"]);
      expect(engine.decision()!.window).toBe("burning");
      expect(must(state, "M").burnPending).toBeDefined();
      resolve(state, engine, `${REFORM}:superior`);
      drive(engine, combatOver(state));
      expect(must(state, "M").inTorpor).toBe(true);
    });

    it("M's strike is lost when V1 struck first, saved or not (p. 33)", () => {
      const { state, engine } = clawed(
        both(foe(VIC, "Reform Body"), (s) => attach(s, "V1", "quick", "Blood Doll", { statics: { firstStrike: true } })),
      );
      drive(engine, burning(engine));
      resolve(state, engine, `${REFORM}:basic`);
      drive(engine, combatOver(state));
      expect(taken(state, "V1")).toEqual([]);
      expect(must(state, "M").inTorpor).toBe(true);
    });

    it("a Minor Boon can keep the saved vampire out of torpor", () => {
      const { state, engine } = clawed(both(foe(VIC, "Reform Body"), (s) => give(s, "Carol", "Minor Boon")));
      drive(engine, burning(engine));
      resolve(state, engine, `${REFORM}:superior`);
      drive(engine, () => offered(engine, "play:Minor Boon"));
      expect(combat(state)).toBeUndefined();
      resolve(state, engine, "play:Minor Boon");
      drive(engine, () => state.frames.length === 1);
      expect(must(state, "M").inTorpor).toBe(false);
      expect(blood(state, "M")).toBe(2);
    });

    it("saves a vampire who was fighting on under Undead Persistence", () => {
      const { state, engine } = clawed(
        both(foe({ ...VIC, for: "basic" }, "Reform Body", "Undead Persistence"), (s) => {
          attach(s, "V1", "presser", "Blood Doll", { statics: { pressPerCombat: 1 } });
        }),
        8,
      );
      drive(engine, () => offered(engine, "play:Undead Persistence:basic"));
      resolve(state, engine, "play:Undead Persistence:basic");
      drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
      claws({ state }, "acting", 8); // a round's effect
      drive(engine, burning(engine));
      resolve(state, engine, `${REFORM}:basic`);
      drive(engine, combatOver(state));
      // Its one trip to torpor waited for the end of combat, as it said.
      expect(events(state, "WentToTorpor").map((e) => e.minion)).toEqual(["M"]);
      expect(must(state, "M").inTorpor).toBe(true);
    });

    it("a Wooden Stake whose own damage would have burned M still follows them", () => {
      const { state, engine } = intoCombat(
        both(foe(VIC, "Reform Body"), (s) => {
          must(s, "V1").strength = 9;
          attach(s, "V1", "st", "Wooden Stake");
        }),
      );
      combat(state)!.allDamageAggravated = true;
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, "ability:Wooden Stake:st:strike");
      drive(engine, burning(engine));
      resolve(state, engine, `${REFORM}:basic`);
      drive(engine, combatOver(state));
      expect(must(state, "M").inTorpor).toBe(true);
      expect(must(state, "M").attached.map((p) => p.card.id)).toContain("st");
    });

    it("a game saved in the middle of the window goes on the same way", () => {
      const { state, engine } = clawed(foe(VIC, "Reform Body"));
      drive(engine, burning(engine));
      const copy = reloaded(state);
      expect(ids(copy.engine)).toEqual(ids(engine));
      for (const g of [copy, { state, engine }]) {
        resolve(g.state, g.engine, `${REFORM}:superior`);
        drive(g.engine, combatOver(g.state));
      }
      expect(copy.state.seats).toEqual(state.seats);
      const passed = clawed(foe(VIC, "Reform Body"));
      drive(passed.engine, burning(passed.engine));
      const later = reloaded(passed.state);
      drive(later.engine, combatOver(later.state));
      expect(burned(later.state)).toEqual(["M"]);
    });

    it("the others see who is asked and nothing of the hand", () => {
      const { state, engine } = clawed(foe(VIC, "Reform Body"));
      drive(engine, burning(engine));
      const seen = redactFor(state, "Alice");
      expect(seen.frames.at(-1)).toMatchObject({ kind: "burning", minion: "M" });
      expect(must(seen, "M").burnPending).toEqual({ as: "combat", damage: { by: "V1" } });
      expect(JSON.stringify(seen)).not.toContain("Reform Body");
    });
  });

  describe("against a diablerie", () => {
    it("in combat, Amaranth gets nothing, and another can follow [LSJ 20011214-4]", () => {
      const { state, engine } = clawed(
        both(foe(VIC, "Reform Body"), (s) => {
          give(s, "Alice", "Amaranth", "Amaranth");
          attach(s, "M", "vest", "Flak Jacket", { tags: ["equipment"] });
        }),
        2,
      );
      const before = blood(state, "V1");
      drive(engine, () => offered(engine, "play:Amaranth"));
      resolve(state, engine, "play:Amaranth");
      expect(engine.decision()!.window).toBe("burning");
      expect(engine.decision()!.seat).toBe("Bob");
      resolve(state, engine, `${REFORM}:superior`);
      expect(events(state, "DiablerieCommitted")).toEqual([]);
      expect(state.frames.some((f) => f.kind === "referendum")).toBe(false);
      expect(blood(state, "V1")).toBe(before - 1); // M's hand strike
      expect(must(state, "V1").attached).toEqual([]);
      expect(must(state, "M").attached.map((p) => p.card.id)).toEqual(["vest"]);
      drive(engine, () => offered(engine, "play:Amaranth"));
      resolve(state, engine, "play:Amaranth");
      // No second copy in hand, but the deck held one: still asked.
      drive(engine, () => events(state, "DiablerieCommitted").length === 1);
      expect(burned(state)).toEqual(["M"]);
      expect(state.frames.some((f) => f.kind === "referendum")).toBe(true);
    });

    /** V1 diablerizes `victim`, in torpor and locked, as an action. */
    function eaten(tweak: Tweak) {
      const { state, engine } = board(
        both((s) => {
          Object.assign(must(s, "W"), {
            disciplines: { ...VIC }, inTorpor: true, locked: true, blood: 3, capacity: 9,
          });
          attach(s, "W", "vest", "Flak Jacket", { tags: ["equipment"] });
        }, tweak),
      );
      return { state, engine };
    }

    it("the action: no blood, no equipment, no hunt, and the action is over [LSJ 19970224]", () => {
      const { state, engine } = eaten((s) => give(s, "Bob", "Reform Body"));
      pick(engine, "diablerize:V1:W");
      drive(engine, burning(engine));
      expect(engine.decision()!.seat).toBe("Bob");
      pick(engine, `${REFORM}:superior`);
      expect(pending(state)!.isReaction).toBe(true);
      expect(pending(state)!.isCombat).toBe(false);
      drive(engine, () => state.frames.length === 1);
      expect(must(state, "W")).toMatchObject({ inTorpor: true, blood: 5 });
      expect(must(state, "W").attached.map((p) => p.card.id)).toEqual(["vest"]);
      expect(blood(state, "V1")).toBe(7);
      expect(must(state, "V1").locked).toBe(true);
      expect(events(state, "DiablerieCommitted")).toEqual([]);
      expect(events(state, "ActionResolved")).toHaveLength(1);
      expect(events(state, "WentToTorpor")).toEqual([]); // there already
      expect(state.eventLog.some((e) => e.type === "ReferendumResolved")).toBe(false);
    });

    it("declined, the diablerie runs in its usual order", () => {
      const run = (tweak: Tweak) => {
        const { state, engine } = eaten(tweak);
        pick(engine, "diablerize:V1:W");
        drive(engine, () => state.frames.length === 1, ["choice:"]);
        expect(burned(state)).toContain("W");
        return state.eventLog
          .map((e) => e.type)
          .filter((t) => t !== "BurnPending" && t !== "BlocksDeclined");
      };
      expect(run((s) => give(s, "Bob", "Reform Body"))).toEqual(run(() => {}));
    });

    it("Cloak of Blood asks for no Discipline of a victim who got away", () => {
      const { state, engine } = eaten((s) => {
        give(s, "Bob", "Reform Body");
        give(s, "Alice", "Cloak of Blood");
      });
      pick(engine, "play:Cloak of Blood:basic:V1:W");
      drive(engine, burning(engine));
      resolve(state, engine, `${REFORM}:basic`);
      let questions = 0;
      drive(engine, () => {
        if (ids(engine).some((x) => x.startsWith("choice:"))) questions += 1;
        return state.frames.length === 1;
      });
      expect(questions).toBe(0);
      expect(must(state, "V1").bloodHuntVoteRiders).toBeUndefined();
      expect(must(state, "V1").disciplines).toEqual({});
    });

    it("a game saved in the action's window goes on the same way", () => {
      const { state, engine } = eaten((s) => give(s, "Bob", "Reform Body"));
      pick(engine, "diablerize:V1:W");
      drive(engine, burning(engine));
      const saved = reloaded(state);
      const passed = reloaded(state);
      resolve(saved.state, saved.engine, `${REFORM}:basic`);
      drive(saved.engine, () => saved.state.frames.length === 1);
      expect(events(saved.state, "DiablerieCommitted")).toEqual([]);
      drive(passed.engine, () => passed.state.frames.length === 1, ["choice:"]);
      expect(events(passed.state, "DiablerieCommitted")).toHaveLength(1);
      expect(events(passed.state, "ActionResolved")).toHaveLength(1);
    });

    it("NEGATIVE SPACE: not for the blood hunt that follows [LSJ 20010814-4]", () => {
      const { state, engine } = eaten((s) => {
        must(s, "V1").disciplines = { ...VIC };
        give(s, "Alice", "Reform Body");
        must(s, "N").title = "prince";
      });
      pick(engine, "diablerize:V1:W");
      let windows = 0;
      drive(engine, () => {
        if (burning(engine)()) windows += 1;
        return state.frames.length === 1;
      }, ["vote:N:for", "choice:"]);
      expect(burned(state)).toEqual(["W", "V1"]);
      expect(windows).toBe(0);
    });
  });

  describe("other effects that burn", () => {
    const nephandus: Tweak = (s) => {
      s.seats[0]!.minions.push(
        makeAlly("nf", "Alice", 2, {
          name: "Nephandus",
          attached: [{
            card: { id: "nf", name: "Nephandus" },
            locked: false,
            usedThisPhase: false,
            statics: {},
            tags: [],
          }],
        }),
      );
      Object.assign(must(s, "W"), { inTorpor: true, blood: 1, disciplines: { ...VIC } });
    };
    const act = (r: { engine: VtesEngine }): void => {
      const id = ids(r.engine).find((x) => x.startsWith("act:Nephandus:nf") && x.endsWith("torpor:W"));
      expect(id).toBeDefined();
      r.engine.choose(id!);
    };

    it("Nephandus's 'burn … to gain 1 life': saved, no life; declined, 1 life", () => {
      for (const save of [true, false]) {
        const { state, engine } = board(both(nephandus, (s) => give(s, "Bob", "Reform Body")));
        act({ engine });
        drive(engine, burning(engine));
        expect(blood(state, "nf")).toBe(2);
        if (save) resolve(state, engine, `${REFORM}:superior`);
        drive(engine, () => state.frames.length === 1);
        expect(blood(state, "nf")).toBe(save ? 2 : 3);
        expect(inPlay(state, "W")?.blood).toBe(save ? 3 : undefined);
      }
    });

    it("once an action for each vampire, as a reaction (p. 12)", () => {
      const { state, engine } = board(both(nephandus, (s) => give(s, "Bob", "Reform Body", "Reform Body")));
      act({ engine });
      drive(engine, burning(engine));
      resolve(state, engine, `${REFORM}:basic`);
      engine.burnMinion("W");
      expect(inPlay(state, "W")).toBeUndefined();
    });

    it("NEGATIVE SPACE: not in its controller's own action outside combat", () => {
      const { state, engine } = board(
        both(dressed(VIC, "Reform Body"), (s) => {
          must(s, "V1").bleedAmount = 5;
          give(s, "Bob", "Archon Investigation");
        }),
      );
      pick(engine, "bleed:V1");
      let windows = 0;
      drive(engine, () => {
        if (burning(engine)()) windows += 1;
        return state.frames.length === 1;
      }, ["play:Archon Investigation"]);
      expect(burned(state)).toEqual(["V1"]);
      expect(windows).toBe(0);
    });

    it("NEGATIVE SPACE: not when there's no action, and not for an ally", () => {
      const quiet = board(foe(VIC, "Reform Body"));
      quiet.engine.burnMinion("M");
      expect(inPlay(quiet.state, "M")).toBeUndefined();

      const r = board((s) => {
        s.seats[1]!.minions.push(makeAlly("war", "Bob", 1, { name: "War Ghoul", disciplines: { ...VIC } }));
        give(s, "Bob", "Reform Body");
      });
      pick(r.engine, "bleed:V1");
      r.engine.burnMinion("war");
      expect(inPlay(r.state, "war")).toBeUndefined();
      expect(events(r.state, "BurnPending")).toEqual([]);
    });
  });
});

describe("Blood of Acid (100203)", () => {
  const ACID = "play:Blood of Acid";
  const VIC = { vic: "superior" } as const;
  const fell = (state: GameState): string[] => events(state, "WentToTorpor").map((e) => e.minion);
  const strong =
    (v1: number, m = 1): Tweak =>
    (s) => {
      must(s, "V1").strength = v1;
      must(s, "M").strength = m;
    };
  const inRound = (state: GameState, n: number) => (): boolean => combat(state)?.round === n;

  /** M plays Blood of Acid before strikes, against V1. */
  function acid(tweak: Tweak, level: "basic" | "superior" = "basic") {
    const r = intoCombat(both(foe(VIC, "Blood of Acid"), tweak));
    drive(r.engine, () => offered(r.engine, `${ACID}:${level}`));
    expect(r.engine.decision()!.window).toBe("combat.beforeStrikes");
    resolve(r.state, r.engine, `${ACID}:${level}`);
    return r;
  }

  it("[vic] V1 takes what it inflicts, as damage with no source", () => {
    const { state, engine } = acid(strong(3));
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[3, false]]);
    expect(taken(state, "V1")).toEqual([[1, false], [3, false]]);
    expect(events(state, "DamageInflicted").filter((e) => e.minion === "V1").map((e) => e.source)).toEqual(["M", null]);
    expect(blood(state, "M")).toBe(7 - 2 - 3);
    expect(blood(state, "V1")).toBe(7 - 1 - 3);
    expect(fell(state)).toEqual([]);
  });

  it("[VIC] the damage dealt back is aggravated, and 1 point only wounds", () => {
    const { state, engine } = acid(strong(1, 0), "superior");
    must(state, "V1").blood = 0;
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, true]]);
    expect(events(state, "MinionBurned")).toEqual([]);
    expect(fell(state)).toEqual(["V1"]);
  });

  it("a combat without it applies each item as its prevention ends", () => {
    const { state, engine } = intoCombat(strong(3));
    drive(engine, () => taken(state, "M").length > 0);
    expect(combat(state)!.strikeBatch).toBeUndefined();
    drive(engine, () => blood(state, "V1") === 6);
    expect(blood(state, "M")).toBe(7);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("nothing is applied until every prevention is done [ANK 20170427]", () => {
    const { state, engine } = acid(strong(3));
    const seen: string[] = [];
    drive(engine, () => {
      const cf = combat(state);
      if (cf?.step === "damageResolution" && cf.pendingDamage.length > 0) {
        const pd = cf.pendingDamage[0]!;
        seen.push(`${pd.minion}<${pd.source}:${pd.amount}`);
        expect([blood(state, "V1"), blood(state, "M")]).toEqual([7, 5]);
      }
      return combatOver(state)();
    });
    // The acting player first, then the acid.
    expect([...new Set(seen)]).toEqual(["V1<M:1", "M<V1:3", "V1<null:3"]);
  });

  it("3 inflicted with 1 prevented deals 2 back", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        must(s, "M").disciplines.for = "basic";
        give(s, "Bob", "Rolling with the Punches");
      }),
    );
    drive(engine, () => offered(engine, "play:Rolling with the Punches"));
    resolve(state, engine, "play:Rolling with the Punches:basic");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false], [2, false]]);
    expect(blood(state, "M")).toBe(3);
  });

  it("damage that is all prevented deals nothing back", () => {
    const { state, engine } = acid(
      both(strong(1), (s) => {
        must(s, "M").disciplines.for = "basic";
        give(s, "Bob", "Rolling with the Punches");
      }),
    );
    drive(engine, () => offered(engine, "play:Rolling with the Punches"));
    resolve(state, engine, "play:Rolling with the Punches:basic");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false]]);
    expect(blood(state, "V1")).toBe(6);
  });

  it("a prevention card used on the strike doesn't cover the acid [ANK 20200517-2]", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        must(s, "V1").disciplines.for = "basic";
        give(s, "Alice", "Rolling with the Punches", "Rolling with the Punches");
      }),
    );
    drive(engine, () => offered(engine, "play:Rolling with the Punches"));
    expect(combat(state)!.pendingDamage[0]).toMatchObject({ minion: "V1", source: "M", amount: 1 });
    resolve(state, engine, "play:Rolling with the Punches:basic");
    // The second copy answers the acid, in a window of its own.
    drive(engine, () => offered(engine, "play:Rolling with the Punches"));
    expect(combat(state)!.pendingDamage[0]).toMatchObject({ minion: "V1", source: null, amount: 3 });
    resolve(state, engine, "play:Rolling with the Punches:basic");
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(5);
  });

  it("a prevention that lasts covers both [ANK 20200517-2]", () => {
    const { state, engine } = acid(strong(3));
    combat(state)!.autoPreventAfterFirst.acting = "nonAgg"; // Flesh of Marble
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false], [3, false]]);
    expect(blood(state, "V1")).toBe(6);
  });

  it("isn't dodged, and preventing all of M's strikes doesn't stop it", () => {
    const { state, engine } = acid(strong(3));
    combat(state)!.preventAllFrom.opposing = true;
    drive(engine, combatOver(state));
    expect(blood(state, "V1")).toBe(4);
  });

  it("nothing comes back from a strike that M dodges", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        must(s, "M").disciplines.aus = "basic";
        give(s, "Bob", "Primal Instincts");
      }),
    );
    drive(engine, combatOver(state), [`${PRIMAL}:basic`]);
    expect(taken(state, "M")).toEqual([]);
    expect(taken(state, "V1")).toEqual([]);
  });

  it("a strike that ends combat leaves nothing to deal back", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        must(s, "V1").disciplines.pre = "basic";
        give(s, "Alice", "Majesty");
      }),
    );
    drive(engine, combatOver(state), ["play:Majesty"]);
    expect(taken(state, "V1")).toEqual([]);
  });

  it("the wielder goes to torpor and the acid still lands [PIB 20150426]", () => {
    const { state, engine } = acid(strong(6));
    drive(engine, combatOver(state));
    expect(fell(state)).toEqual(["M"]);
    expect(taken(state, "V1")).toEqual([[1, false], [6, false]]);
    expect(blood(state, "V1")).toBe(0);
  });

  it("one pair of strikes can send both to torpor", () => {
    const { state, engine } = acid(strong(7));
    drive(engine, combatOver(state));
    expect(fell(state).sort()).toEqual(["M", "V1"]);
  });

  it("burned by the strike, M still deals it back", () => {
    const { state, engine } = acid(strong(8));
    combat(state)!.handStrikesAggravated.acting = true;
    drive(engine, combatOver(state));
    expect(events(state, "MinionBurned").map((e) => e.minion)).toEqual(["M"]);
    expect(taken(state, "V1")).toEqual([[1, false], [8, false]]);
    expect(fell(state)).toEqual(["V1"]);
  });

  it("a strike that steals blood deals nothing back", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        must(s, "V1").disciplines.tha = "basic";
        give(s, "Alice", "Theft of Vitae");
      }),
    );
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, "play:Theft of Vitae");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([]);
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("environmental damage on M isn't dealt back [RTR 19970630]", () => {
    const { state, engine } = acid(
      both(strong(2), (s) => {
        attach(s, "V1", "crow1", "Raven Spy", { statics: { combatRoundDamage: { amount: 2, ranged: true } } });
      }),
    );
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, false]]);
    expect(taken(state, "V1")).toEqual([[1, false], [2, false]]);
    expect(blood(state, "M")).toBe(1);
  });

  it("two wielders each deal back the strike, once", () => {
    // The acting seat is asked first, so the basic one is V1's.
    const { state, engine } = acid(both(strong(3, 2), dressed(VIC, "Blood of Acid")));
    drive(engine, () => offered(engine, ACID));
    expect(engine.decision()!.seat).toBe("Bob");
    resolve(state, engine, `${ACID}:superior`);
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[2, false], [3, true]]);
    expect(taken(state, "M")).toEqual([[3, false], [2, false]]);
  });

  it("a first strike is dealt back before M strikes", () => {
    const { state, engine } = acid(
      both(strong(7), (s) => {
        attach(s, "V1", "quick", "Blood Doll", { statics: { firstStrike: true } });
      }),
    );
    drive(engine, combatOver(state));
    // Both are down after the first half, so M's strike is lost (p. 33).
    expect(taken(state, "V1")).toEqual([[7, false]]);
    expect(taken(state, "M")).toEqual([[7, false]]);
    expect(fell(state)).toEqual(["M"]);
    expect(blood(state, "V1")).toBe(0);
  });

  it("M's first strike lands, and the acid answers V1's in the second half", () => {
    const { state, engine } = acid(
      both(strong(2), (s) => {
        attach(s, "M", "quick", "Blood Doll", { statics: { firstStrike: true } });
      }),
    );
    drive(engine, hurt(state, "M"));
    expect(blood(state, "V1")).toBe(6); // the first half is applied already
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false], [2, false]]);
    expect(blood(state, "V1")).toBe(4);
  });

  it("each additional strike is a strike resolution of its own", () => {
    const { state, engine } = acid(
      both(strong(2), (s) => {
        must(s, "V1").disciplines.cel = "basic";
        give(s, "Alice", "Blur");
      }),
    );
    drive(engine, () => offered(engine, "play:Blur"));
    resolve(state, engine, "play:Blur:basic");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, false]]);
    expect(taken(state, "V1")).toEqual([[1, false], [2, false], [2, false]]);
    expect(blood(state, "V1")).toBe(7 - 1 - 1 - 2 - 2); // Blur costs 1
  });

  it("lasts for this round only", () => {
    const { state, engine } = acid(
      both(strong(1), (s) => {
        attach(s, "V1", "presser", "Blood Doll", { statics: { pressPerCombat: 1 } });
      }),
    );
    drive(engine, inRound(state, 2), ["press:continue"]);
    expect(taken(state, "V1")).toEqual([[1, false], [1, false]]);
    expect(combat(state)!.damageReturned).toBeUndefined();
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false], [1, false], [1, false]]);
    expect(taken(state, "M")).toEqual([[1, false], [1, false]]);
  });

  it("Psyche!'s new combat has no acid", () => {
    const { state, engine } = acid(
      both(strong(1), (s) => {
        must(s, "V1").disciplines.cel = "superior";
        give(s, "Alice", "Psyche!");
      }),
    );
    drive(engine, () => offered(engine, "play:Psyche!:superior"));
    resolve(state, engine, "play:Psyche!:superior");
    drive(engine, () => events(state, "CombatEnded").length === 2);
    expect(taken(state, "M")).toEqual([[1, false], [1, false]]);
    expect(taken(state, "V1")).toEqual([[1, false], [1, false], [1, false]]);
  });

  it("a Minor Boon keeps V1 out of the torpor the acid sends it to", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        must(s, "V1").blood = 2;
        give(s, "Carol", "Minor Boon");
      }),
    );
    drive(engine, () => offered(engine, "play:Minor Boon"));
    resolve(state, engine, "play:Minor Boon");
    drive(engine, () => state.frames.length === 1);
    expect(must(state, "V1").inTorpor).toBe(false);
    expect(fell(state)).toEqual([]);
  });

  it("Undead Persistence holds V1 up, asked once everything is applied", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        must(s, "V1").blood = 2;
        must(s, "V1").disciplines.for = "basic";
        give(s, "Alice", "Undead Persistence");
      }),
    );
    drive(engine, () => offered(engine, "play:Undead Persistence:basic"));
    expect(engine.decision()!.window).toBe("combat.goingToTorpor");
    expect(combat(state)!.strikeBatch).toBeUndefined();
    expect(blood(state, "M")).toBe(2);
    resolve(state, engine, "play:Undead Persistence:basic");
    drive(engine, combatOver(state));
    expect(fell(state)).toEqual(["V1"]);
  });

  it("a Wooden Stake's damage is dealt back, and its torpor waits for all of it", () => {
    const { state, engine } = acid(
      both(strong(2), (s) => {
        attach(s, "V1", "st", "Wooden Stake");
      }),
    );
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:Wooden Stake:st:strike");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false], [2, false]]);
    expect(blood(state, "V1")).toBe(4);
    expect(must(state, "M").inTorpor).toBe(true);
    expect(must(state, "M").attached.map((p) => p.card.id)).toContain("st");
  });

  it("the acid counts toward Kraken's Kiss", () => {
    const { state, engine } = acid(
      both(strong(2, 1), (s) => {
        must(s, "V1").disciplines.vic = "basic";
        give(s, "Alice", "Kraken's Kiss");
      }),
    );
    drive(engine, strikeTime(engine, "Alice"));
    resolve(state, engine, "play:Kraken's Kiss:basic");
    drive(engine, combatOver(state));
    // 1 from M's strike and 3 from the acid.
    expect(taken(state, "V1")).toEqual([[1, false], [3, false]]);
    expect(blood(state, "V1")).toBe(2);
    expect(fell(state)).toEqual(["V1"]);
  });

  it("[VIC] burns a vampire the strike has wounded, who may use Reform Body", () => {
    const { state, engine } = acid(
      both(strong(2, 3), (s) => {
        must(s, "V1").blood = 2;
        must(s, "V1").disciplines.vic = "basic";
        give(s, "Alice", "Reform Body");
      }),
      "superior",
    );
    drive(engine, () => engine.decision()?.window === "burning");
    expect(engine.decision()!.seat).toBe("Alice");
    // What waits behind it is not lost: M's 2 points are still to come.
    expect(combat(state)!.strikeBatch!.held.map((pd) => pd.minion)).toEqual(["M"]);
    resolve(state, engine, "play:Reform Body:basic");
    drive(engine, combatOver(state));
    expect(must(state, "V1").inTorpor).toBe(true);
    expect(blood(state, "M")).toBe(3);
  });

  it("works against an ally", () => {
    const { state, engine } = acid(
      both(strong(3), (s) => {
        const at = s.seats[0]!.minions.findIndex((x) => x.id === "V1");
        s.seats[0]!.minions[at] = makeAlly("V1", "Alice", 4, { strength: 3 });
      }),
      "superior",
    );
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([[1, false], [3, true]]);
    expect(events(state, "MinionBurned").map((e) => e.minion)).toEqual(["V1"]);
  });

  it("NEGATIVE SPACE: close range, before strikes, once a round, and with Vicissitude", () => {
    const windows = (tweak: Tweak, range: "close" | "long" = "close", prefer: string[] = []): string[] => {
      const { state, engine } = intoCombat(tweak);
      const seen: string[] = [];
      drive(engine, () => {
        const cf = combat(state);
        if (cf && range === "long") cf.range = "long";
        if (offered(engine, ACID)) seen.push(`${engine.decision()!.seat}@${engine.decision()!.window}`);
        return combatOver(state)();
      }, prefer);
      return [...new Set(seen)];
    };
    const two = foe(VIC, "Blood of Acid", "Blood of Acid");
    expect(windows(two)).toEqual(["Bob@combat.beforeStrikes"]);
    expect(windows(two, "long")).toEqual([]);
    expect(windows(foe({ vic: "basic" }, "Blood of Acid"))).toEqual(["Bob@combat.beforeStrikes"]);
    expect(windows(foe({ pro: "superior" }, "Blood of Acid"))).toEqual([]);
    expect(windows(both(two, (s) => { must(s, "M").blood = 1; }))).toEqual([]);

    const { state, engine } = acid(both(strong(1), (s) => give(s, "Bob", "Blood of Acid")));
    expect(seat(state, "Bob").hand.map((c) => c.name)).toContain("Blood of Acid");
    drive(engine, () => {
      expect(offered(engine, ACID)).toBe(false);
      return combatOver(state)();
    });

    const basic = intoCombat(foe({ vic: "basic" }, "Blood of Acid"));
    drive(basic.engine, () => offered(basic.engine, `${ACID}:basic`));
    expect(offered(basic.engine, `${ACID}:superior`)).toBe(false);
  });

  it("a game saved while damage waits goes on the same way", () => {
    const { state, engine } = acid(strong(3), "superior");
    drive(engine, () => combat(state)?.pendingDamage[0]?.source === null);
    expect(combat(state)!.strikeBatch!.held).toHaveLength(2);
    // The table sees the acid and what waits behind it.
    expect(damageToCome(combat(state)!).map((pd) => [pd.minion, pd.amount])).toEqual([["V1", 3], ["V1", 1], ["M", 3]]);
    expect(redactFor(state, "Carol").frames).toEqual(state.frames);
    const copy = reloaded(state);
    expect(ids(copy.engine)).toEqual(ids(engine));
    for (const g of [copy, { state, engine }]) drive(g.engine, combatOver(g.state));
    expect(copy.state.seats).toEqual(state.seats);
    expect(blood(state, "V1")).toBe(4); // 1 from the strike, 2 of the acid, and torpor
    expect(fell(state)).toEqual(["V1"]);
  });
});
