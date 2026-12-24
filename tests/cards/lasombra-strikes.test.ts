/**
 * Bundle G, wave G5: shadow strikes, and the maneuver a strike card gives
 * (docs/lasombra-design.md §1, §8.5).
 *
 * Arms of the Abyss (100091), Shadow Strike (101745), Entombment (100651),
 * Shadow Body (101735), and Oubliette (101334). Then the shared rule: "To use
 * a maneuver from a strike card, the minion plays the strike card during this
 * step instead of during the choose strike step" (p. 29).
 *
 * Alice's V1 acts and Bob's M blocks. Both have 7 blood and strength 1.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import { findMinion } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  attach, blood, board, can, combat, combatOver, drive, events, give, ids, must, offered, pick, seat, stock,
  strikeTime, taken,
} from "./block-combat.ts";

const ARMS = "Arms of the Abyss";
const SHADOW = "Shadow Strike";
const ENTOMB = "Entombment";
const BODY = "Shadow Body";
const OUB = "Oubliette";
const IG = "Immortal Grapple";
const OBT = { obt: "superior" } as const;
type Tweak = (s: GameState) => void;

const having = (engine: VtesEngine, part: string): string[] => ids(engine).filter((i) => i.includes(part));
/** The levels of `card` on offer. */
const levels = (engine: VtesEngine, card: string): string[] =>
  having(engine, `play:${card}:`).map((i) => i.split(":")[2]!);
const over = (state: GameState) => (): boolean =>
  !state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay" || f.kind === "combat");
const resolved = (state: GameState): boolean[] => events(state, "ActionResolved").map((e) => e.success);

/** V1 takes `act` with `cards` in Alice's hand, and `blocker` blocks. */
function fight(disc: MinionState["disciplines"], cards: string[], tweak: Tweak = () => {}, act = "bleed:V1", blocker = "M") {
  const r = board((s) => {
    must(s, "V1").disciplines = disc;
    give(s, "Alice", ...cards);
    for (const who of ["Alice", "Bob", "Carol"]) stock(s, who, 6, "Vessel");
    // Enough to block a hunt or an equip (+1 stealth).
    attach(s, "M", "bike", "Sport Bike");
    tweak(s);
  });
  pick(r.engine, act);
  drive(r.engine, () => combat(r.state) !== undefined, [`block:${blocker}`]);
  return r;
}
const ally = (life: number): Tweak => (s) => {
  seat(s, "Bob").minions.push(makeAlly("AL", "Bob", life));
};
/** Alice at her turn to choose a strike, at `range`. */
function atStrike(engine: VtesEngine, state: GameState, range: "close" | "long" = "close"): void {
  drive(engine, strikeTime(engine, "Alice"));
  combat(state)!.range = range;
}
/** Alice at her turn in the determine range step. */
const toRange = (engine: VtesEngine, state: GameState, who = "Alice"): void =>
  drive(engine, () => combat(state)?.step === "range" && engine.decision()?.seat === who);
function play(state: GameState, engine: VtesEngine, id: string): void {
  pick(engine, id);
  drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
}

// ---------------------------------------------------------------------------
// Arms of the Abyss
// ---------------------------------------------------------------------------

describe("Arms of the Abyss (100091)", () => {
  it("[obt] is a dodge; [OBT] adds 1 additional strike", () => {
    const basic = fight(OBT, [ARMS]);
    atStrike(basic.engine, basic.state);
    expect(levels(basic.engine, ARMS)).toEqual(["basic", "superior"]);
    play(basic.state, basic.engine, `play:${ARMS}:basic`);
    drive(basic.engine, combatOver(basic.state));
    expect(taken(basic.state, "V1")).toEqual([]);
    expect(taken(basic.state, "M")).toEqual([]);

    const sup = fight(OBT, [ARMS]);
    atStrike(sup.engine, sup.state);
    play(sup.state, sup.engine, `play:${ARMS}:superior`);
    drive(sup.engine, combatOver(sup.state));
    // The dodge, and then a hand strike.
    expect(taken(sup.state, "V1")).toEqual([]);
    expect(taken(sup.state, "M")).toEqual([[1, false]]);
  });

  it("NEGATIVE: the superior isn't offered after another limited additional strike", () => {
    const { state, engine } = fight({ obt: "superior", cel: "superior" }, ["Blur", ARMS]);
    atStrike(engine, state);
    expect(levels(engine, ARMS)).toEqual(["basic", "superior"]);
    play(state, engine, "play:Blur:");
    drive(engine, strikeTime(engine, "Alice"));
    expect(combat(state)!.usedLimitedAddl.acting).toBe(true);
    expect(levels(engine, ARMS)).toEqual(["basic"]);
  });
});

// ---------------------------------------------------------------------------
// Shadow Strike
// ---------------------------------------------------------------------------

describe("Shadow Strike (101745)", () => {
  it("strikes at strength as it resolves, at long range too, and never with a hand strike's bonus", () => {
    const { state, engine } = fight({ obt: "basic" }, [SHADOW]);
    atStrike(engine, state, "long");
    expect(levels(engine, SHADOW)).toEqual(["basic"]);
    play(state, engine, `play:${SHADOW}:basic`);
    expect(blood(state, "V1")).toBe(6);
    // Strength that arrives after the strike is chosen counts.
    must(state, "V1").attached.push({
      card: { id: "st", name: "Vessel" },
      locked: false,
      usedThisPhase: false,
      statics: { strength: 1 },
      tags: [],
    });
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
    // M's hand strike doesn't reach.
    expect(taken(state, "V1")).toEqual([]);
  });

  it("maneuvers by being played in the determine range step, and that is the strike", () => {
    const { state, engine } = fight({ obt: "basic" }, [SHADOW, ARMS]);
    toRange(engine, state);
    expect(levels(engine, SHADOW)).toEqual(["basic"]);
    // A strike with no maneuver isn't played here.
    expect(having(engine, ARMS)).toEqual([]);
    play(state, engine, `play:${SHADOW}:basic`);
    expect(combat(state)!.range).toBe("long");
    expect(blood(state, "V1")).toBe(6);
    // The opponent answers next: no two maneuvers in a row (p. 29).
    expect(combat(state)!.awaiting).toBe("opposing");
    drive(engine, strikeTime(engine, "Alice"));
    // No other strike, by hand or by card.
    expect(ids(engine)).toEqual(["strike:card"]);
    pick(engine, "strike:card");
    expect(combat(state)!.strikes.acting?.name).toBe(SHADOW);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
    expect(taken(state, "V1")).toEqual([]);
    expect(events(state, "StrikeChosen").filter((e) => e.minion === "V1")).toHaveLength(1);
  });

  it("NEGATIVE: played as a strike, it leaves no maneuver for a later round", () => {
    const { state, engine } = fight(OBT, [SHADOW], (s) => attach(s, "V1", "pr", "Vessel", { statics: { pressPerCombat: 1 } }));
    atStrike(engine, state);
    play(state, engine, `play:${SHADOW}:superior`);
    drive(engine, () => combat(state)!.round === 2, ["press:continue"]);
    toRange(engine, state);
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("[OBT] gives 1 press this round, and [obt] none [TOM 19960521]", () => {
    const presses = (level: string, window: "range" | "strike") => {
      const { state, engine } = fight(OBT, [SHADOW]);
      if (window === "range") toRange(engine, state);
      else atStrike(engine, state);
      play(state, engine, `play:${SHADOW}:${level}`);
      const seen: string[] = [];
      drive(engine, () => {
        if (engine.decision()?.seat === "Alice" && offered(engine, "press:")) seen.push(`r${combat(state)!.round}`);
        return combatOver(state)();
      }, ["strike:card", "press:continue"]);
      return seen;
    };
    // One press, used in round 1; round 2 has none, and combat ends.
    expect(presses("superior", "strike")).toEqual(["r1"]);
    expect(presses("superior", "range")).toEqual(["r1"]);
    expect(presses("basic", "strike")).toEqual([]);
    expect(presses("basic", "range")).toEqual([]);
  });

  it("isn't offered without its blood", () => {
    const { state, engine } = fight(OBT, [SHADOW]);
    toRange(engine, state);
    expect(having(engine, SHADOW)).toHaveLength(2);
    must(state, "V1").blood = 0;
    expect(having(engine, SHADOW)).toEqual([]);
    atStrike(engine, state);
    expect(having(engine, SHADOW)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Entombment
// ---------------------------------------------------------------------------

describe("Entombment (100651)", () => {
  it("[OBT] sends the opposing vampire to torpor, wounded, and [obt] isn't offered", () => {
    const { state, engine } = fight(OBT, [ENTOMB]);
    atStrike(engine, state);
    expect(levels(engine, ENTOMB)).toEqual(["superior"]);
    play(state, engine, `play:${ENTOMB}:superior`);
    expect(blood(state, "V1")).toBe(5);
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(blood(state, "M")).toBe(7);
  });

  it("[obt] burns the opposing ally, and [OBT] isn't offered", () => {
    const { state, engine } = fight(OBT, [ENTOMB], ally(3), "bleed:V1", "AL");
    atStrike(engine, state);
    expect(levels(engine, ENTOMB)).toEqual(["basic"]);
    play(state, engine, `play:${ENTOMB}:basic`);
    drive(engine, combatOver(state));
    expect(findMinion(state, "AL")).toBeNull();
    // With [obt] alone, nothing against a vampire.
    const vampire = fight({ obt: "basic" }, [ENTOMB]);
    atStrike(vampire.engine, vampire.state);
    expect(levels(vampire.engine, ENTOMB)).toEqual([]);
  });

  it("NEGATIVE: neither does anything at long range [LSJ 20000110]", () => {
    for (const [level, tweak, blocker] of [
      ["superior", () => {}, "M"],
      ["basic", ally(3), "AL"],
    ] as const) {
      const { state, engine } = fight(OBT, [ENTOMB], tweak, "bleed:V1", blocker);
      atStrike(engine, state);
      play(state, engine, `play:${ENTOMB}:${level}`);
      combat(state)!.range = "long";
      drive(engine, combatOver(state));
      expect(findMinion(state, blocker), level).not.toBeNull();
      expect(must(state, blocker).inTorpor, level).toBe(false);
    }
  });

  it("isn't offered with less than 2 blood", () => {
    const { state, engine } = fight(OBT, [ENTOMB], (s) => void (must(s, "V1").blood = 1));
    atStrike(engine, state);
    expect(levels(engine, ENTOMB)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Shadow Body
// ---------------------------------------------------------------------------

describe("Shadow Body (101735)", () => {
  /** V1's `act` is blocked, and V1 ends the combat at `level`. */
  function slipped(act: string, level: "basic" | "superior", tweak: Tweak = () => {}, blocker = "M") {
    const r = fight(OBT, [BODY], tweak, act, blocker);
    atStrike(r.engine, r.state);
    expect(levels(r.engine, BODY)).toEqual(["basic", "superior"]);
    play(r.state, r.engine, `play:${BODY}:${level}`);
    expect(taken(r.state, "V1")).toEqual([]);
    return r;
  }
  const inHand = (name: string): Tweak => (s) => void seat(s, "Alice").hand.push({ id: "act", name });

  /** Who is offered a block, and by whom, from here to the end. */
  function blocksOffered(state: GameState, engine: VtesEngine): string[] {
    const seen = new Set<string>();
    drive(engine, () => {
      for (const i of having(engine, "block:")) seen.add(`${engine.decision()!.seat} ${i}`);
      return over(state)();
    });
    return [...seen];
  }

  it("[OBT] a blocked hunt goes on as if unblocked", () => {
    const { state, engine } = slipped("hunt:V1", "superior");
    drive(engine, over(state));
    expect(resolved(state)).toEqual([true]);
    expect(blood(state, "V1")).toBe(7); // 7 less 1 for the card, plus the hunt's 1.
  });

  it("a Methuselah that declined to block gets no second chance, and one that didn't still can [ANK 20190116]", () => {
    // Bob declines, and Carol's N blocks.
    const n: Tweak = (s) => {
      attach(s, "N", "bike2", "Sport Bike");
      seat(s, "Carol").minions.push(makeMinion("N2", "Carol"));
    };
    const later = slipped("hunt:V1", "superior", n, "N");
    expect(blocksOffered(later.state, later.engine)).toEqual(["Carol block:N2"]);
    expect(resolved(later.state)).toEqual([true]);
    // Bob's M blocks before Carol is asked: neither has declined.
    const first = slipped("hunt:V1", "superior", n);
    expect(blocksOffered(first.state, first.engine)).toEqual(["Bob block:W", "Carol block:N", "Carol block:N2"]);
  });

  it("[OBT] a blocked equip and a blocked recruit go on, from the card", () => {
    const equip = slipped("play:Sport Bike:", "superior", inHand("Sport Bike"));
    drive(equip.engine, over(equip.state));
    expect(resolved(equip.state)).toEqual([true]);
    expect(must(equip.state, "V1").attached.map((p) => p.card.name)).toEqual(["Sport Bike"]);

    const recruit = slipped("play:Loyal Street Gang:", "superior", (s) => {
      inHand("Loyal Street Gang")(s);
      must(s, "V1").clan = "Brujah";
    });
    expect(seat(recruit.state, "Alice").minions).toHaveLength(1);
    drive(recruit.engine, over(recruit.state));
    expect(resolved(recruit.state)).toEqual([true]);
    expect(seat(recruit.state, "Alice").minions.map((m) => m.name)).toEqual(["V1", "Loyal Street Gang"]);
  });

  it("NEGATIVE: a blocked bleed and a blocked vote don't, though the combat ends", () => {
    const bleed = slipped("bleed:V1", "superior");
    drive(bleed.engine, over(bleed.state));
    expect(resolved(bleed.state)).toEqual([false]);
    expect(seat(bleed.state, "Bob").pool).toBe(10);

    const vote = slipped("play:Kine Resources Contested:", "superior", inHand("Kine Resources Contested"));
    drive(vote.engine, over(vote.state));
    expect(resolved(vote.state)).toEqual([false]);
    expect(events(vote.state, "ReferendumResolved")).toEqual([]);
  });

  it("NEGATIVE: not on [obt]", () => {
    const { state, engine } = slipped("hunt:V1", "basic");
    drive(engine, over(state));
    expect(resolved(state)).toEqual([false]);
  });

  it("NEGATIVE: not for the blocker, whose combat still ends", () => {
    const { state, engine } = fight({}, [], (s) => {
      must(s, "M").disciplines = OBT;
      give(s, "Bob", BODY);
    }, "hunt:V1");
    drive(engine, can(engine, `play:${BODY}:superior`), ["strike:hand"]);
    play(state, engine, `play:${BODY}:superior`);
    drive(engine, over(state));
    expect(resolved(state)).toEqual([false]);
    expect(taken(state, "M")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Oubliette
// ---------------------------------------------------------------------------

describe("Oubliette (101334)", () => {
  function buried(level: "basic" | "superior", o: { range?: "close" | "long"; tweak?: Tweak; blocker?: string } = {}) {
    const r = fight(OBT, [OUB], o.tweak, "bleed:V1", o.blocker);
    atStrike(r.engine, r.state, o.range);
    expect(levels(r.engine, OUB)).toEqual(["basic", "superior"]);
    play(r.state, r.engine, `play:${OUB}:${level}`);
    return r;
  }

  it("[OBT] burns 1 blood from a vampire after combat, at either range, and it isn't damage", () => {
    for (const range of ["close", "long"] as const) {
      const { state, engine } = buried("superior", { range });
      drive(engine, combatOver(state));
      drive(engine, over(state));
      expect(blood(state, "M"), range).toBe(6);
      expect(events(state, "DamageInflicted")).toEqual([]);
    }
  });

  it("[OBT] burns 1 life from an ally, which burns it at 1", () => {
    const two = buried("superior", { tweak: ally(2), blocker: "AL" });
    drive(two.engine, over(two.state));
    expect(blood(two.state, "AL")).toBe(1);
    const one = buried("superior", { tweak: ally(1), blocker: "AL" });
    drive(one.engine, over(one.state));
    expect(findMinion(one.state, "AL")).toBeNull();
  });

  it("NEGATIVE: nothing from a vampire with no blood, and nothing on [obt]", () => {
    const empty = buried("superior", { tweak: (s) => void (must(s, "M").blood = 0) });
    drive(empty.engine, over(empty.state));
    expect(blood(empty.state, "M")).toBe(0);
    expect(events(empty.state, "BloodBurned").filter((e) => e.minion === "M")).toEqual([]);
    const basic = buried("basic");
    drive(basic.engine, over(basic.state));
    expect(blood(basic.state, "M")).toBe(7);
  });

  it("NEGATIVE: nothing if M dodges [LSJ 19980526], though combat still ends", () => {
    const { state, engine } = buried("superior", { tweak: (s) => give(s, "Bob", "Dodge") });
    drive(engine, can(engine, "play:Dodge:"));
    play(state, engine, "play:Dodge:");
    drive(engine, over(state));
    expect(events(state, "CombatEnded")).toHaveLength(1);
    expect(blood(state, "M")).toBe(7);
  });

  it("NEGATIVE: nothing if Psyche! starts a new combat [RTR 20020501]", () => {
    const psyche = (use: boolean): GameState => {
      const { state, engine } = buried("superior", {
        tweak: (s) => {
          must(s, "M").disciplines = { cel: "superior" };
          give(s, "Bob", "Psyche!");
        },
      });
      drive(engine, can(engine, "play:Psyche!:superior"));
      if (use) play(state, engine, "play:Psyche!:superior");
      drive(engine, over(state));
      return state;
    };
    const again = psyche(true);
    expect(events(again, "CombatBegan")).toHaveLength(2);
    // Only V1's hand strike in the second combat.
    expect(taken(again, "M")).toEqual([[1, false]]);
    expect(blood(again, "M")).toBe(6);
    // The control: Psyche! held back, there's no strike, and the blood burns.
    const held = psyche(false);
    expect(taken(held, "M")).toEqual([]);
    expect(blood(held, "M")).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// The maneuver on a strike card (p. 29, p. 30)
// ---------------------------------------------------------------------------

describe("a strike card played for its maneuver", () => {
  /** V1 has maneuvered with Shadow Strike. */
  function maneuvered(cards: string[] = [], tweak: Tweak = () => {}, disc: MinionState["disciplines"] = OBT) {
    const r = fight(disc, [SHADOW, ...cards], tweak);
    toRange(r.engine, r.state);
    play(r.state, r.engine, `play:${SHADOW}:basic`);
    return r;
  }
  /** Bob goes back to close range, and it's Alice's turn again. */
  function closed(state: GameState, engine: VtesEngine): void {
    pick(engine, "maneuver:credit");
    expect(combat(state)!.range).toBe("close");
    expect(engine.decision()?.seat).toBe("Alice");
  }
  const credit: Tweak = (s) => attach(s, "M", "cr", "Vessel", { statics: { maneuverPerCombat: 1 } });

  it("can't be followed by another strike card's or a weapon's maneuver that round", () => {
    const disc = { obt: "superior", ani: "superior" } as const;
    const gun: Tweak = (s) => {
      credit(s);
      attach(s, "V1", "gun", ".44 Magnum");
    };
    // Both are there before it.
    const open = fight(disc, ["Aid from Bats"], gun);
    toRange(open.engine, open.state);
    expect(offered(open.engine, "play:Aid from Bats:basic")).toBe(true);
    expect(offered(open.engine, "ability:.44 Magnum:gun:maneuver")).toBe(true);

    const { state, engine } = maneuvered(["Aid from Bats"], gun, disc);
    closed(state, engine);
    expect(ids(engine)).toEqual(["pass"]);
    // The gun's own strike isn't there either.
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toEqual(["strike:card"]);
  });

  it("a weapon's maneuver bars a strike card's the same way", () => {
    const { state, engine } = fight(OBT, [SHADOW], (s) => {
      credit(s);
      attach(s, "V1", "gun", ".44 Magnum");
    });
    toRange(engine, state);
    expect(offered(engine, `play:${SHADOW}:`)).toBe(true);
    pick(engine, "ability:.44 Magnum:gun:maneuver");
    drive(engine, () => engine.decision()?.seat === "Bob");
    closed(state, engine);
    expect(having(engine, SHADOW)).toEqual([]);
  });

  it("a card that isn't a strike can still be played with it, and the extra strike is chosen freely", () => {
    const { state, engine } = maneuvered(["Blur", ARMS], credit, { obt: "superior", cel: "superior" });
    closed(state, engine);
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "play:Blur:")).toBe(true);
    // Arms of the Abyss would be a second strike.
    expect(having(engine, ARMS)).toEqual([]);
    play(state, engine, "play:Blur:");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "strike:card");
    drive(engine, () => combat(state)?.strikeRound === "additional" && engine.decision()?.seat === "Alice");
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, "strike:card")).toBe(false);
    expect(offered(engine, `play:${ARMS}:basic`)).toBe(true);
  });

  it("under Immortal Grapple a ranged one is no strike at all [TOM 19951217]", () => {
    const { state, engine } = maneuvered([], (s) => {
      credit(s);
      must(s, "M").disciplines = { pot: "basic" };
      give(s, "Bob", IG);
    });
    closed(state, engine);
    drive(engine, can(engine, `play:${IG}:`));
    play(state, engine, `play:${IG}:`);
    const seen: string[] = [];
    drive(engine, () => {
      if (engine.decision()?.seat === "Alice" && engine.decision()?.window === "combat.chooseStrike") {
        seen.push(...ids(engine));
      }
      return combatOver(state)();
    });
    expect(seen).toEqual([]);
    expect(taken(state, "M")).toEqual([]);
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("Slam's maneuver only gets to close range, and its hand strike survives Immortal Grapple", () => {
    const pot = { pot: "superior" } as const;
    const at = (range: "close" | "long") => {
      const r = fight(pot, ["Slam"], (s) => {
        must(s, "M").disciplines = { pot: "basic" };
        give(s, "Bob", IG);
      });
      toRange(r.engine, r.state);
      combat(r.state)!.range = range;
      return r;
    };
    expect(having(at("close").engine, "Slam")).toEqual([]);
    const { state, engine } = at("long");
    // The basic line prints no maneuver.
    expect(levels(engine, "Slam")).toEqual(["superior"]);
    play(state, engine, "play:Slam:superior");
    expect(combat(state)!.range).toBe("close");
    drive(engine, can(engine, `play:${IG}:`));
    play(state, engine, `play:${IG}:`);
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toEqual(["strike:card"]);
    pick(engine, "strike:card");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[3, false]]);
  });

  it("canceled as it's played, it makes no maneuver and leaves the strike free (p. 30)", () => {
    // "Burn 1 life to cancel a strike card played by the opposing minion."
    const VOZHD = "The Vozhd of Gravesend";
    const { state, engine } = fight(OBT, [SHADOW], (s) => {
      const vz = makeAlly("VZ", "Bob", 5, { name: VOZHD });
      const stats = testRegistry[VOZHD]!.allyEntry!(null);
      vz.attached.push({
        card: { id: "VZ", name: VOZHD },
        locked: false,
        usedThisPhase: false,
        statics: stats.statics ?? {},
        tags: stats.tags ?? [],
      });
      seat(s, "Bob").minions.push(vz);
    }, "bleed:V1", "VZ");
    toRange(engine, state);
    pick(engine, `play:${SHADOW}:basic`);
    drive(engine, can(engine, `ability:${VOZHD}:VZ:cancelstrike`));
    pick(engine, `ability:${VOZHD}:VZ:cancelstrike`);
    drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
    expect(events(state, "CardCanceled")).toHaveLength(1);
    expect(combat(state)!.range).toBe("close");
    expect(combat(state)!.committedStrike.acting).toBeNull();
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, "strike:card")).toBe(false);
  });

  it("NEGATIVE: a minion that can't strike this round can't play one [LSJ 20001126]", () => {
    const { state, engine } = fight(OBT, [SHADOW], (s) => attach(s, "V1", "gun", ".44 Magnum"));
    toRange(engine, state);
    expect(ids(engine).length).toBeGreaterThan(1);
    combat(state)!.strikeBarred = { minion: "V1", round: 1 };
    expect(ids(engine)).toEqual(["pass"]);
    // Barred from maneuvering, the same.
    delete combat(state)!.strikeBarred;
    expect(offered(engine, `play:${SHADOW}:`)).toBe(true);
    combat(state)!.restrict.acting.maneuver = true;
    expect(ids(engine)).toEqual(["pass"]);
  });

  it("the blocking minion has the same choice", () => {
    const { state, engine } = fight({}, [], (s) => {
      must(s, "M").disciplines = OBT;
      give(s, "Bob", SHADOW);
    });
    toRange(engine, state, "Bob");
    expect(levels(engine, SHADOW)).toEqual(["basic", "superior"]);
    play(state, engine, `play:${SHADOW}:superior`);
    drive(engine, strikeTime(engine, "Bob"));
    expect(ids(engine)).toEqual(["strike:card"]);
    drive(engine, combatOver(state), ["strike:card"]);
    expect(taken(state, "V1")).toEqual([[1, false]]);
    expect(taken(state, "M")).toEqual([]);
  });
});
