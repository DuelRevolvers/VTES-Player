/**
 * Bundle H, wave H6: combat (docs/anarchs-design.md §1, §8.6).
 *
 * - Xaviar (G3), 201477: "Xaviar has 2 votes (titled). He can prevent 1 damage
 *   each combat. Once each combat, before range is determined, he may burn 2
 *   blood to get +2 strength for the remainder of combat."
 * - Ecstatic Agony, 100611: "[aus] Put this card on this acting vampire. Each
 *   round of combat, this vampire gets +X strength, where X is the amount of
 *   damage successfully inflicted on this vampire in the previous round of
 *   this combat. [AUS] As above, and once per combat, this vampire may press
 *   to continue combat if any damage has been successfully inflicted on him or
 *   her in the current round."
 * - Improvised Tactics, 100965: "Requires a ready anarch. Only usable before
 *   range is determined on the first round. A minion can play only 1
 *   Improvised Tactics each combat. [aus] During the press step each round,
 *   draw one card. Discard down to your hand size afterward. [pot] At long
 *   range, each round, this minion may strike for 2R damage each strike. [pro]
 *   Once each round, this vampire may burn 1 blood to get one maneuver."
 * - Frenzy, 100791: "Master: out-of-turn. Frenzy. Only usable before range is
 *   chosen. Choose a vampire in combat. In this round, that vampire cannot use
 *   equipment and cannot use presses to end combat. This round has a press,
 *   only usable to continue combat."
 *
 * Alice's V1 bleeds and Bob's M blocks. Both have 7 blood and strength 1.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { CombatFrame, GameState, LegalOption, VtesEngine } from "../../src/engine/index.ts";
import { currentStealth } from "../../src/engine/index.ts";
import { effectiveTitle } from "../../src/engine/titles.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeMinion, runTrace } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, events, give, hurt, ids, intoCombat, must,
  offered, pick, seat, stock, strikeTime, taken,
} from "./block-combat.ts";

const XAVIAR = "Xaviar (G3)";

type Tweak = (s: GameState) => void;
const all =
  (...tweaks: Tweak[]): Tweak =>
  (s) => tweaks.forEach((t) => t(s));
const cf = (state: GameState): CombatFrame => {
  const c = combat(state);
  if (!c) throw new Error("no combat");
  return c;
};
const inStep = (state: GameState, step: CombatFrame["step"], round = 1) => (): boolean =>
  combat(state)?.step === step && combat(state)?.round === round;
/** `who` decides in this step of this round, with nothing on top. */
const turnIn = (state: GameState, engine: VtesEngine, who: string, step: CombatFrame["step"], round = 1) => (): boolean =>
  inStep(state, step, round)() && state.frames.at(-1)?.kind === "combat" && engine.decision()?.seat === who;
const option = (engine: VtesEngine, prefix: string): LegalOption => {
  const o = engine.decision()?.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return o;
};
/** What the bot thinks of an option, against passing. */
const overPass = (engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  const bot = new HeuristicAgent();
  const view = viewFor(engine.state, dp.seat);
  return bot.score(option(engine, prefix), dp, view) - bot.score(option(engine, "pass"), dp, view);
};
/** Another combat this turn: V2 bleeds, and M, unlocked by hand, blocks. */
const secondCombat = (state: GameState, engine: VtesEngine): void => {
  drive(engine, combatOver(state));
  must(state, "M").locked = false;
  drive(engine, can(engine, "bleed:V2"));
  pick(engine, "bleed:V2");
  drive(engine, () => combat(state) !== undefined, ["block:M"]);
};
const withV2: Tweak = (s) => {
  seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 7, capacity: 8 }));
};
/** Alice's Trap keeps the combat going. */
const trap: Tweak = (s) => give(s, "Alice", "Trap");

// ---------------------------------------------------------------------------

describe("Xaviar (201477)", () => {
  const BURN = `ability:${XAVIAR}:M:strengthForBlood`;
  const PREVENT = `ability:${XAVIAR}:M:vest`;
  const xaviar: Tweak = (s) => asVampire(s, "M", XAVIAR);

  it("has 2 votes that count as a title, and keeps them in another sect [LSJ 20010714]", () => {
    expect(importCryptCard(201477)).toMatchObject({ sect: "independent", title: "votes2" });
    const { state } = board((s) => Object.assign(must(s, "M"), { title: "votes2", sect: "anarch" }));
    expect(effectiveTitle(must(state, "M"))).toBe("votes2");
  });

  it("burns 2 blood for +2 strength, for the rest of this combat and not the next", () => {
    const { state, engine } = intoCombat(all(xaviar, trap, withV2));
    pick(engine, "play:Trap");
    drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
    pick(engine, BURN);
    expect(blood(state, "M")).toBe(5);
    drive(engine, inStep(state, "beforeRange", 3));
    // Rounds 1 and 2, both at strength 3.
    expect(taken(state, "V1").map(([n]) => n)).toEqual([3, 3]);
    drive(engine, combatOver(state));
    const before = taken(state, "V2").length;
    secondCombat(state, engine);
    drive(engine, combatOver(state));
    expect(taken(state, "V2").slice(before)).toEqual([[1, false]]);
  });

  it("isn't offered twice, in a later round either, or at 1 blood", () => {
    const { state, engine } = intoCombat(all(xaviar, trap));
    pick(engine, "play:Trap");
    drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
    pick(engine, BURN);
    let again = false;
    drive(engine, () => {
      again ||= offered(engine, BURN);
      return combat(state) === undefined;
    });
    expect(again).toBe(false);

    const poor = intoCombat(all(xaviar, (s) => { must(s, "M").blood = 1; }));
    drive(poor.engine, turnIn(poor.state, poor.engine, "Bob", "beforeRange"));
    expect(offered(poor.engine, BURN)).toBe(false);
    // At exactly 2, he can.
    const enough = intoCombat(all(xaviar, (s) => { must(s, "M").blood = 2; }));
    drive(enough.engine, turnIn(enough.state, enough.engine, "Bob", "beforeRange"));
    pick(enough.engine, BURN);
    expect(blood(enough.state, "M")).toBe(0);
  });

  it("only before range, and in round 2 when he hasn't yet", () => {
    const { state, engine } = intoCombat(all(xaviar, trap));
    pick(engine, "play:Trap");
    const seen: string[] = [];
    drive(engine, () => {
      if (offered(engine, BURN)) seen.push(`${cf(state).step}:${cf(state).round}`);
      return inStep(state, "beforeRange", 3)();
    });
    expect([...new Set(seen)]).toEqual(["beforeRange:1", "beforeRange:2"]);
  });

  it("prevents 1 damage in the whole combat, whatever the source, beside the strength", () => {
    const { state, engine } = intoCombat(all(xaviar, trap));
    pick(engine, "play:Trap");
    drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
    pick(engine, BURN);
    drive(engine, hurt(state, "M"));
    pick(engine, PREVENT);
    expect(blood(state, "M")).toBe(5);
    let again = false;
    drive(engine, () => {
      again ||= offered(engine, PREVENT);
      return inStep(state, "press", 2)();
    });
    expect(again).toBe(false);
    // Round 2's point landed.
    expect(blood(state, "M")).toBe(4);
  });

  it("the bot spends blood on strength only when the fight needs it and it can spare it", () => {
    const at = (tweak: Tweak): number => {
      const { state, engine } = intoCombat(all(xaviar, tweak));
      drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
      return overPass(engine, BURN);
    };
    expect(at(() => {})).toBeGreaterThan(0);
    // His hand finishes V1 already: 2 damage is more than 1 blood mends (p. 31).
    expect(at((s) => { must(s, "V1").blood = 1; must(s, "M").strength = 2; })).toBeLessThan(0);
    // One damage isn't.
    expect(at((s) => { must(s, "V1").blood = 1; must(s, "M").strength = 1; })).toBeGreaterThan(0);
    // It would leave him 1 blood.
    expect(at((s) => { must(s, "M").blood = 3; })).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------

describe("Ecstatic Agony (100611)", () => {
  const agony =
    (level: "basic" | "superior", id = "ea"): Tweak =>
    (s) => {
      attach(s, "M", id, "Ecstatic Agony", {
        statics: { strengthFromLastRound: true, ...(level === "superior" ? { continuePressIfDamaged: true } : {}) },
      });
    };
  /** What M's strikes did to V1, round by round. */
  const dealt = (state: GameState): number[] => taken(state, "V1").map(([n]) => n);

  it.each(["basic", "superior"] as const)("goes on the acting vampire at +1 stealth (%s)", (level) => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { aus: level };
      give(s, "Alice", "Ecstatic Agony");
    });
    pick(engine, `play:Ecstatic Agony:${level}:V1`);
    drive(engine, () => state.frames.at(-1)?.kind === "action");
    const action = state.frames.at(-1);
    if (action?.kind !== "action") throw new Error("no action");
    expect(currentStealth(state, action.actionId)).toBe(1);
    drive(engine, () => must(state, "V1").attached.length > 0);
    const on = must(state, "V1").attached[0]!;
    expect(on.card.name).toBe("Ecstatic Agony");
    expect(on.statics).toMatchObject({ strengthFromLastRound: true });
    expect(on.statics.continuePressIfDamaged).toBe(level === "superior" ? true : undefined);
  });

  it("gives nothing in round 1, then last round's damage, which replaces the round before's", () => {
    const { state, engine } = intoCombat(
      all(agony("basic"), trap, (s) => {
        must(s, "V1").strength = 2;
        Object.assign(must(s, "V1"), { blood: 12, capacity: 12 });
      }),
    );
    pick(engine, "play:Trap");
    drive(engine, inStep(state, "beforeRange", 3));
    expect(dealt(state)).toEqual([1, 3]);
    // Round 2 took 2 more, so round 3 is 1 + 2, not 1 + 4.
    drive(engine, inStep(state, "press", 3));
    expect(dealt(state)).toEqual([1, 3, 3]);
  });

  it("two copies each give the bonus", () => {
    const { state, engine } = intoCombat(all(agony("basic", "ea1"), agony("basic", "ea2"), trap));
    pick(engine, "play:Trap");
    drive(engine, inStep(state, "press", 2));
    expect(dealt(state)).toEqual([1, 3]);
  });

  it("prevented damage isn't inflicted, so it gives nothing", () => {
    const { state, engine } = intoCombat(all(agony("superior"), trap, (s) => asVampire(s, "M", XAVIAR)));
    pick(engine, "play:Trap");
    drive(engine, hurt(state, "M"));
    pick(engine, `ability:${XAVIAR}:M:vest`);
    drive(engine, inStep(state, "press", 2));
    expect(dealt(state)).toEqual([1, 1]);
  });

  it("doesn't carry into the next combat", () => {
    const { state, engine } = intoCombat(all(agony("basic"), withV2));
    secondCombat(state, engine);
    drive(engine, combatOver(state));
    expect(taken(state, "V2")).toEqual([[1, false]]);
  });

  it("at superior, presses to continue once a combat, after damage this round", () => {
    const { state, engine } = intoCombat(agony("superior"));
    drive(engine, turnIn(state, engine, "Bob", "press"));
    expect(ids(engine)).toEqual(["pass", "press:continue"]);
    pick(engine, "press:continue");
    drive(engine, inStep(state, "press", 2));
    drive(engine, turnIn(state, engine, "Bob", "press", 2));
    expect(ids(engine)).toEqual(["pass"]);
    drive(engine, combatOver(state));
    expect(dealt(state)).toEqual([1, 2]);
  });

  it("no press at basic, or in a round that did no damage", () => {
    const basic = intoCombat(agony("basic"));
    drive(basic.engine, turnIn(basic.state, basic.engine, "Bob", "press"));
    expect(ids(basic.engine)).toEqual(["pass"]);

    const unhurt = intoCombat(all(agony("superior"), (s) => { must(s, "V1").strength = 0; }));
    drive(unhurt.engine, turnIn(unhurt.state, unhurt.engine, "Bob", "press"));
    expect(ids(unhurt.engine)).toEqual(["pass"]);
  });

  it("only continues: it can't end what a standing press continues", () => {
    const { state, engine } = intoCombat(all(agony("superior"), trap));
    pick(engine, "play:Trap");
    drive(engine, turnIn(state, engine, "Bob", "press"));
    expect(cf(state).willContinue).toBe(true);
    expect(ids(engine)).toEqual(["pass"]);
  });
});

// ---------------------------------------------------------------------------

describe("Improvised Tactics (100965)", () => {
  const CARD = "Improvised Tactics";
  const NAME = `play:${CARD}`;
  const anarch =
    (...minions: string[]): Tweak =>
    (s) => {
      for (const id of minions) {
        Object.assign(must(s, id), { sect: "anarch", disciplines: { aus: "basic", pot: "basic", pro: "basic" } });
      }
    };
  /** Alice's V1 plays it for one of its Disciplines. */
  const played = (variant: "aus" | "pot" | "pro", tweak: Tweak = () => {}) => {
    const made = intoCombat(all(anarch("V1"), (s) => give(s, "Alice", CARD, "Trap"), tweak));
    const o = made.engine.decision()!.options.find((x) => x.id.startsWith(`${NAME}:basic:V1:${variant}`));
    if (!o) throw new Error(`no ${variant} in ${ids(made.engine).join(", ")}`);
    runTrace(made.engine, [["Alice", o.id]]);
    drive(made.engine, turnIn(made.state, made.engine, "Alice", "beforeRange"));
    pick(made.engine, "play:Trap");
    return made;
  };
  /** Take the first maneuver offered, so that the range is long. */
  const toLong = (state: GameState, engine: VtesEngine, round = 1): void => {
    drive(engine, turnIn(state, engine, "Alice", "range", round));
    pick(engine, "maneuver:");
    drive(engine, () => cf(state).step !== "range");
    expect(cf(state).range).toBe("long");
  };
  const maneuvers =
    (n: number): Tweak =>
    (s) => {
      attach(s, "V1", "legs", "Zip Gun", { tags: [], statics: { maneuverPerCombat: n } });
    };

  it("offers one mode for each Discipline, to a ready anarch only", () => {
    const { engine } = intoCombat(all(anarch("V1"), (s) => give(s, "Alice", CARD)));
    expect(ids(engine).filter((x) => x.startsWith(NAME))).toHaveLength(3);

    const outsider = intoCombat(
      all(anarch("V1"), (s) => { must(s, "V1").sect = "camarilla"; }, (s) => give(s, "Alice", CARD)),
    );
    expect(outsider.engine.decision()?.window).toBe("combat.beforeRange");
    expect(offered(outsider.engine, NAME)).toBe(false);
  });

  it("isn't offered in round 2", () => {
    const { state, engine } = intoCombat(all(anarch("V1"), (s) => give(s, "Alice", CARD, "Trap")));
    pick(engine, "play:Trap");
    drive(engine, turnIn(state, engine, "Alice", "beforeRange"));
    expect(offered(engine, NAME)).toBe(true);
    drive(engine, turnIn(state, engine, "Alice", "beforeRange", 2));
    expect(offered(engine, NAME)).toBe(false);
  });

  it("one for each minion: not a second time, but the other combatant still can", () => {
    const { state, engine } = intoCombat(
      all(anarch("V1", "M"), (s) => give(s, "Alice", CARD, CARD), (s) => give(s, "Bob", CARD)),
    );
    pick(engine, NAME);
    drive(engine, turnIn(state, engine, "Alice", "beforeRange"));
    expect(offered(engine, NAME)).toBe(false);
    drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
    expect(offered(engine, NAME)).toBe(true);
  });

  it("[aus] draws a card each press step, and discards down to hand size", () => {
    const { state, engine } = played("aus", (s) => {
      stock(s, "Alice", 12);
      // Seven more, and the two cards played are replaced: a full hand.
      give(s, "Alice", ...Array<string>(5).fill("Conditioning"));
    });
    drive(engine, inStep(state, "chooseStrike"));
    const hand = seat(state, "Alice").hand.length;
    expect(hand).toBe(7);
    drive(engine, inStep(state, "press"));
    expect(seat(state, "Alice").hand).toHaveLength(8);
    expect(engine.decision()?.seat).toBe("Alice");
    expect(state.frames.at(-1)?.kind).toBe("choice");
    pick(engine, "choice:");
    expect(seat(state, "Alice").hand).toHaveLength(7);
    const library = seat(state, "Alice").library.length;
    // And again in round 2.
    drive(engine, inStep(state, "press", 2));
    expect(seat(state, "Alice").library).toHaveLength(library - 1);
    expect(seat(state, "Alice").hand).toHaveLength(8);
  });

  it("[aus] keeps the card when there's room for it", () => {
    const { state, engine } = played("aus", (s) => stock(s, "Alice", 12));
    drive(engine, inStep(state, "chooseStrike"));
    const hand = seat(state, "Alice").hand.length;
    expect(hand).toBeLessThan(7);
    drive(engine, inStep(state, "press"));
    expect(seat(state, "Alice").hand).toHaveLength(hand + 1);
    expect(state.frames.at(-1)?.kind).toBe("combat");
  });

  it("[aus] draws nothing when combat ends before the press step [LSJ 20010312]", () => {
    const { state, engine } = played("aus", (s) => {
      stock(s, "Alice", 12);
      must(s, "M").blood = 0;
    });
    // Trap's own replacement is drawn when its as-played window closes.
    drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
    const library = seat(state, "Alice").library.length;
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(seat(state, "Alice").library).toHaveLength(library);
  });

  it("[pot] strikes for 2R at long range, each round and each strike, and not at close", () => {
    const { state, engine } = played("pot", maneuvers(1));
    toLong(state, engine);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "strike:ranged:2")).toBe(true);
    // An additional strike may be one too.
    cf(state).additionalStrikes.acting = 1;
    pick(engine, "strike:ranged:2");
    drive(engine, () => cf(state).strikeRound === "additional" && strikeTime(engine, "Alice")());
    pick(engine, "strike:ranged:2");
    drive(engine, inStep(state, "press"));
    expect(taken(state, "M")).toEqual([[2, false], [2, false]]);
    // Round 2 starts at close range, with no maneuver left.
    drive(engine, () => cf(state).round === 2 && strikeTime(engine, "Alice")());
    expect(cf(state).range).toBe("close");
    expect(offered(engine, "strike:ranged")).toBe(false);
  });

  it("[pot] comes back in a later round at long range", () => {
    const { state, engine } = played("pot", maneuvers(1));
    drive(engine, inStep(state, "beforeRange", 2));
    toLong(state, engine, 2);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "strike:ranged:2")).toBe(true);
  });

  it("[pot] requires Potence, so Increased Strength adds to it [LSJ 20030611]", () => {
    const { state, engine } = played("pot", all(maneuvers(1), (s) => give(s, "Alice", "Increased Strength")));
    drive(engine, turnIn(state, engine, "Alice", "beforeRange"));
    pick(engine, "play:Increased Strength:basic:V1");
    toLong(state, engine);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "strike:ranged:2");
    drive(engine, inStep(state, "press"));
    expect(taken(state, "M")).toEqual([[3, false]]);
  });

  it("[pro] sells one maneuver a round for 1 blood, and none at 0 blood", () => {
    const { state, engine } = played("pro");
    drive(engine, turnIn(state, engine, "Alice", "range"));
    expect(ids(engine)).toContain("maneuver:blood");
    pick(engine, "maneuver:blood");
    expect(blood(state, "V1")).toBe(6);
    expect(cf(state).range).toBe("long");
    // Once each round: not for the answer to a maneuver.
    drive(engine, () => cf(state).step !== "range" || turnIn(state, engine, "Alice", "range")());
    expect(ids(engine)).not.toContain("maneuver:blood");
    // Offered again in round 2.
    drive(engine, turnIn(state, engine, "Alice", "range", 2));
    expect(ids(engine)).toContain("maneuver:blood");
  });

  it("[pro] a bar on maneuvers covers it", () => {
    const { state, engine } = played("pro");
    cf(state).restrict.acting.maneuver = true;
    drive(engine, turnIn(state, engine, "Alice", "range"));
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("[pro] isn't offered at 0 blood", () => {
    const { state, engine } = played("pro");
    must(state, "V1").blood = 0;
    drive(engine, turnIn(state, engine, "Alice", "range"));
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("[pro] the blood isn't a card cost, so Adana de Sforza still burns 1 [ANK 20210226]", () => {
    const { state, engine } = played("pro", (s) => asVampire(s, "V1", "Adana de Sforza (G4)"));
    drive(engine, turnIn(state, engine, "Alice", "range"));
    pick(engine, "maneuver:blood");
    expect(blood(state, "V1")).toBe(6);
  });

  it("the bot burns blood for a maneuver only when it helps and isn't the last", () => {
    const { state, engine } = played("pro");
    drive(engine, turnIn(state, engine, "Alice", "range"));
    // Unarmed at close range: nothing to maneuver for.
    expect(overPass(engine, "maneuver:blood")).toBeLessThan(0);
    // Long range, where hands don't reach.
    cf(state).range = "long";
    expect(overPass(engine, "maneuver:blood")).toBeGreaterThan(0);
    must(state, "V1").blood = 1;
    expect(overPass(engine, "maneuver:blood")).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------

describe("Frenzy (100791)", () => {
  const ON = (minion: string): string => `play:Frenzy:-:${minion}`;
  const holds =
    (who: string, n = 1): Tweak =>
    (s) => give(s, who, ...Array<string>(n).fill("Frenzy"));
  const armed: Tweak = (s) => {
    attach(s, "M", "gunM", ".44 Magnum");
    attach(s, "V1", "gunV", ".44 Magnum");
  };
  /** Both can press either way. */
  const cel: Tweak = (s) => {
    must(s, "V1").disciplines = { cel: "basic" };
    must(s, "M").disciplines = { cel: "basic" };
    give(s, "Alice", "Psyche!", "Psyche!");
    give(s, "Bob", "Psyche!", "Psyche!");
  };
  const gun = (engine: VtesEngine, id: string): boolean => ids(engine).some((x) => x.includes(`:${id}`));
  /** Carol, who isn't in the combat, plays Frenzy on a combatant. */
  const frenzy = (minion: string, tweak: Tweak = () => {}) => {
    const made = intoCombat(all(holds("Carol"), tweak));
    drive(made.engine, turnIn(made.state, made.engine, "Carol", "beforeRange"));
    pick(made.engine, ON(minion));
    drive(made.engine, () => (cf(made.state).roundFrenzies ?? []).length > 0);
    return made;
  };

  it("is offered on either vampire, by a Methuselah outside the combat too", () => {
    const { state, engine } = intoCombat(all(holds("Carol"), holds("Bob")));
    drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
    expect(ids(engine).filter((x) => x.startsWith("play:Frenzy"))).toHaveLength(2);
    drive(engine, turnIn(state, engine, "Carol", "beforeRange"));
    expect(offered(engine, ON("V1"))).toBe(true);
    expect(offered(engine, ON("M"))).toBe(true);
  });

  it("isn't offered on your own turn, after another out-of-turn master, or past the window", () => {
    const mine = intoCombat(holds("Alice"));
    expect(mine.engine.decision()?.seat).toBe("Alice");
    expect(offered(mine.engine, "play:Frenzy")).toBe(false);

    const spent = intoCombat(all(holds("Carol"), (s) => { seat(s, "Carol").outOfTurnMasterUsed = true; }));
    drive(spent.engine, turnIn(spent.state, spent.engine, "Carol", "beforeRange"));
    expect(offered(spent.engine, "play:Frenzy")).toBe(false);

    const { state, engine } = intoCombat(holds("Bob"));
    const seen: string[] = [];
    drive(engine, () => {
      if (offered(engine, "play:Frenzy")) seen.push(cf(state).step);
      return combat(state) === undefined;
    });
    expect([...new Set(seen)]).toEqual(["beforeRange"]);
  });

  it("isn't offered on an ally, or on Gotsdam", () => {
    const { state, engine } = intoCombat(
      all(
        holds("Carol"),
        (s) => { must(s, "V1").kind = "ally"; },
        (s) => asVampire(s, "M", "Gotsdam, The Tired Warrior (G4)"),
      ),
    );
    drive(engine, turnIn(state, engine, "Carol", "beforeRange"));
    expect(offered(engine, "play:Frenzy")).toBe(false);
  });

  it("this round, its vampire has no weapon strike and no press to end; the opponent has both", () => {
    const { state, engine } = frenzy("M", all(armed, cel));
    drive(engine, strikeTime(engine, "Alice"));
    expect(gun(engine, "gunV")).toBe(true);
    pick(engine, "strike:hand");
    drive(engine, strikeTime(engine, "Bob"));
    expect(gun(engine, "gunM")).toBe(false);
    expect(offered(engine, "strike:hand")).toBe(true);
    drive(engine, turnIn(state, engine, "Alice", "press"));
    // The round's own press stands before anybody is asked.
    expect(cf(state).willContinue).toBe(true);
    expect(offered(engine, "play:Psyche!")).toBe(true);
    drive(engine, turnIn(state, engine, "Bob", "press"));
    expect(offered(engine, "play:Psyche!")).toBe(false);
  });

  it("next round, both come back, and the round has no press of its own", () => {
    const { state, engine } = frenzy("M", all(armed, cel));
    drive(engine, () => cf(state).round === 2 && strikeTime(engine, "Bob")());
    expect(gun(engine, "gunM")).toBe(true);
    drive(engine, turnIn(state, engine, "Alice", "press", 2));
    expect(cf(state).willContinue).toBe(false);
    pick(engine, "play:Psyche!");
    drive(engine, turnIn(state, engine, "Bob", "press", 2));
    expect(offered(engine, "play:Psyche!")).toBe(true);
  });

  it("the opponent can press to end, and then the chosen vampire may press to continue", () => {
    const { state, engine } = frenzy("M", cel);
    drive(engine, turnIn(state, engine, "Alice", "press"));
    pick(engine, "play:Psyche!");
    drive(engine, turnIn(state, engine, "Bob", "press"));
    expect(cf(state).willContinue).toBe(false);
    expect(offered(engine, "play:Psyche!")).toBe(true);
    drive(engine, combatOver(state));
    expect(events(state, "PressUsed").map((e) => [e.seat, e.toContinue])).toEqual([
      ["Carol", true],
      ["Alice", false],
    ]);
  });

  it("with a Trap, one press stands at a time, and the second needs its own answer", () => {
    const { state, engine } = intoCombat(all(holds("Carol"), cel, trap));
    pick(engine, "play:Trap");
    drive(engine, turnIn(state, engine, "Carol", "beforeRange"));
    pick(engine, ON("M"));
    drive(engine, turnIn(state, engine, "Alice", "press"));
    expect(cf(state)).toMatchObject({ willContinue: true, trapPressesQueued: 1 });
    pick(engine, "play:Psyche!");
    drive(engine, turnIn(state, engine, "Bob", "press"));
    // The first is canceled, and the other stands in its place.
    expect(cf(state)).toMatchObject({ willContinue: true, trapPressesQueued: 0 });
    drive(engine, turnIn(state, engine, "Alice", "press"));
    pick(engine, "play:Psyche!");
    drive(engine, turnIn(state, engine, "Bob", "press"));
    expect(cf(state).willContinue).toBe(false);
  });

  it("works on a vampire that can't press at all [LSJ 20040521]", () => {
    const { state, engine } = intoCombat(all(holds("Carol"), cel));
    cf(state).restrict.opposing.press = true;
    drive(engine, turnIn(state, engine, "Carol", "beforeRange"));
    pick(engine, ON("M"));
    drive(engine, inStep(state, "beforeRange", 2));
    expect(cf(state).round).toBe(2);
  });

  it("Tranquility Shield takes back its bars and its press", () => {
    const { state, engine } = intoCombat(
      all(armed, (s) => {
        Object.assign(must(s, "V1"), { clan: "Salubri", disciplines: { for: "basic" } });
        give(s, "Alice", "Tranquility Shield");
        give(s, "Bob", "Frenzy");
      }),
    );
    drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
    pick(engine, ON("V1"));
    drive(engine, turnIn(state, engine, "Alice", "beforeRange"));
    pick(engine, "play:Tranquility Shield");
    drive(engine, strikeTime(engine, "Alice"));
    expect(gun(engine, "gunV")).toBe(true);
    drive(engine, turnIn(state, engine, "Alice", "press"));
    expect(cf(state).willContinue).toBe(false);
  });

  it("Meditative Grove cancels it as it's played on a Salubri, and it still counts as played", () => {
    const { state, engine } = intoCombat(
      all(holds("Carol"), (s) => {
        must(s, "M").clan = "Salubri";
        seat(s, "Bob").permanents.push({
          card: { id: "grove", name: "Meditative Grove" },
          locked: false,
          usedThisPhase: false,
          statics: {},
          tags: ["location", "huntingGround"],
        });
      }),
    );
    drive(engine, turnIn(state, engine, "Carol", "beforeRange"));
    pick(engine, ON("M"));
    drive(engine, can(engine, "ability:Meditative Grove:grove:cancel"));
    pick(engine, "ability:Meditative Grove:grove:cancel");
    drive(engine, inStep(state, "press"));
    expect(cf(state).willContinue).toBe(false);
    expect(seat(state, "Carol").outOfTurnMasterUsed).toBe(true);
  });

  it("the bot plays it only on the minion its own is fighting, in a fight that needs it", () => {
    const bob = (tweak: Tweak = () => {}) => {
      const { state, engine } = intoCombat(all(holds("Bob"), tweak));
      drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
      return engine;
    };
    // The first strike's damage is mended with the last blood (p. 31).
    const inTwo: Tweak = (s) => { must(s, "V1").blood = 1; };
    expect(overPass(bob(inTwo), ON("V1"))).toBeGreaterThan(0);
    // Never on its own vampire.
    expect(overPass(bob(inTwo), ON("M"))).toBeLessThan(0);
    // An enemy with a weapon is worth disarming.
    expect(overPass(bob(armed), ON("V1"))).toBeGreaterThan(0);
    // Nothing to gain, or losing already.
    expect(overPass(bob(), ON("V1"))).toBeLessThan(0);
    expect(overPass(bob((s) => { must(s, "V1").blood = 2; }), ON("V1"))).toBeLessThan(0);
    expect(overPass(bob(all(inTwo, (s) => { must(s, "M").blood = 0; })), ON("V1"))).toBeLessThan(0);
    // Somebody else's fight.
    const { state, engine } = intoCombat(all(holds("Carol"), inTwo));
    drive(engine, turnIn(state, engine, "Carol", "beforeRange"));
    expect(overPass(engine, ON("V1"))).toBeLessThan(0);
    expect(overPass(engine, ON("M"))).toBeLessThan(0);
  });
});
