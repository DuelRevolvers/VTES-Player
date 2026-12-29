/**
 * "Cannot use equipment" (docs/anarchs-design.md §8.7).
 *
 * "The minion cannot use the discipline nor the maneuver provided if some
 * effect prevents him to use the equipment" [RTR 20010710]. So a bar takes
 * away everything that equipment gives its bearer, for as long as it lasts,
 * and nothing that comes from somewhere else. What was used before the bar
 * stays used [TOM 19960326].
 *
 * The cards that set the bar: Frenzy (100791, one round), and for the combat
 * Form of the Bat (102223), Drawing Out the Beast (100585) and Terror Frenzy
 * (101960).
 *
 * Alice's V1 bleeds and Bob's M blocks. Both have 7 blood and strength 1.
 * Carol, who isn't in the combat, plays Frenzy.
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, PermanentStatics, VtesEngine } from "../../src/engine/index.ts";
import { disciplinesOf, EQUIPMENT_USE_STATICS } from "../../src/engine/index.ts";
import { testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, give, hurt, ids, intoCombat, must, offered, pick, seat,
  stock, strikeTime, taken,
} from "./block-combat.ts";

type Tweak = (s: GameState) => void;
const all =
  (...tweaks: Tweak[]): Tweak =>
  (s) => tweaks.forEach((t) => t(s));
const cf = (state: GameState): CombatFrame => {
  const c = combat(state);
  if (!c) throw new Error("no combat");
  return c;
};
/** `who` decides in this step of this round, with nothing on top. */
const turnIn = (state: GameState, engine: VtesEngine, who: string, step: CombatFrame["step"], round = 1) => (): boolean =>
  combat(state)?.step === step &&
  combat(state)?.round === round &&
  state.frames.at(-1)?.kind === "combat" &&
  engine.decision()?.seat === who;
const carries =
  (minion: string, ...cards: string[]): Tweak =>
  (s) => cards.forEach((c, i) => attach(s, minion, `${minion}-e${i}`, c));
/** Alice's Trap keeps the combat going. */
const trap: Tweak = (s) => give(s, "Alice", "Trap");

/** Carol plays Frenzy on `minion` before range in `round`. */
function frenzy(state: GameState, engine: VtesEngine, minion: string, round = 1): void {
  drive(engine, turnIn(state, engine, "Carol", "beforeRange", round));
  pick(engine, `play:Frenzy:-:${minion}`);
  drive(engine, () => (cf(state).roundFrenzies ?? []).length > 0);
}
/** Into a combat with a Trap and Carol's Frenzy, not played yet. */
function fight(tweak: Tweak) {
  const made = intoCombat(all(trap, (s) => give(s, "Carol", "Frenzy"), tweak));
  pick(made.engine, "play:Trap");
  return made;
}
/** …and with Frenzy played on `minion` in round 1. */
function barred(minion: string, tweak: Tweak) {
  const made = fight(tweak);
  frenzy(made.state, made.engine, minion);
  return made;
}
/** Every option that `who` had in this step of this round. */
function had(state: GameState, engine: VtesEngine, who: string, step: CombatFrame["step"], round: number): string[] {
  drive(engine, turnIn(state, engine, who, step, round));
  return ids(engine);
}

// ---------------------------------------------------------------------------
// Maneuvers and presses

describe("a maneuver that equipment gives", () => {
  it.each(["IR Goggles", "Drum of Xipe Totec"])("%s: barred this round, back the next", (card) => {
    const { state, engine } = barred("M", carries("M", card));
    expect(had(state, engine, "Bob", "range", 1)).not.toContain("maneuver:credit");
    expect(had(state, engine, "Bob", "range", 2)).toContain("maneuver:credit");
  });

  it("the other side keeps its own", () => {
    const { state, engine } = barred("M", all(carries("M", "IR Goggles"), carries("V1", "IR Goggles")));
    expect(had(state, engine, "Alice", "range", 1)).toContain("maneuver:credit");
  });

  it("without a bar, it's there in round 1", () => {
    const { state, engine } = fight(carries("M", "IR Goggles"));
    expect(had(state, engine, "Bob", "range", 1)).toContain("maneuver:credit");
  });

  it("one that was spent before the bar doesn't come back", () => {
    const { state, engine } = fight(carries("M", "IR Goggles"));
    drive(engine, turnIn(state, engine, "Bob", "range"));
    pick(engine, "maneuver:credit");
    expect(cf(state).range).toBe("long");
    frenzy(state, engine, "M", 2);
    expect(cf(state).range).toBe("close");
    expect(had(state, engine, "Bob", "range", 2)).not.toContain("maneuver:credit");
    expect(had(state, engine, "Bob", "range", 3)).not.toContain("maneuver:credit");
  });

  it("the vampire's own maneuver stays, and the bar doesn't use up the equipment's", () => {
    const both = all(carries("M", "IR Goggles"), (s) => asVampire(s, "M", "Saku Pihlajamäki (G6)"));
    const { state, engine } = barred("M", both);
    drive(engine, turnIn(state, engine, "Bob", "range"));
    pick(engine, "maneuver:credit");
    drive(engine, turnIn(state, engine, "Alice", "range"));
    pick(engine, "pass");
    // His own is spent, so nothing is left this round. The goggles' is back
    // in round 2, and only once.
    expect(cf(state).maneuverCredits.opposing).toBe(1);
    drive(engine, turnIn(state, engine, "Bob", "range", 2));
    pick(engine, "maneuver:credit");
    expect(had(state, engine, "Bob", "range", 3)).not.toContain("maneuver:credit");
  });

  it("with both to spend, the equipment's goes first, so a later bar leaves the vampire's own", () => {
    const both = all(carries("M", "IR Goggles"), (s) => asVampire(s, "M", "Saku Pihlajamäki (G6)"));
    const { state, engine } = fight(both);
    drive(engine, turnIn(state, engine, "Bob", "range"));
    pick(engine, "maneuver:credit");
    frenzy(state, engine, "M", 2);
    expect(had(state, engine, "Bob", "range", 2)).toContain("maneuver:credit");
  });

  it("an aura's maneuver and an attached card's stay: neither is equipment", () => {
    // Brujah Debate gives its maneuver to every Brujah.
    const { state, engine } = barred("M", (s) => {
      must(s, "M").clan = "Brujah";
      seat(s, "Bob").permanents.push({
        card: { id: "deb", name: "Brujah Debate" },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: [],
        aura: { scope: "global", clan: "Brujah", strength: 1, maneuverPerCombat: 1 },
      });
    });
    expect(had(state, engine, "Bob", "range", 1)).toContain("maneuver:credit");

    const attached = barred("M", (s) => {
      attach(s, "M", "bio", "Biothaumaturgic Experiment", { statics: { maneuverPerCombat: 1 }, tags: [] });
    });
    expect(had(attached.state, attached.engine, "Bob", "range", 1)).toContain("maneuver:credit");
  });
});

describe("a press that equipment gives", () => {
  /** Nobody else presses, so what's offered is the equipment's. */
  const upTo = (card: string, bar: boolean) => {
    const made = intoCombat(all((s) => give(s, "Carol", "Frenzy"), (s) => give(s, "Alice", "Psyche!"), carries("M", card), (s) => {
      must(s, "V1").disciplines = { cel: "basic" };
    }));
    if (bar) {
      frenzy(made.state, made.engine, "M");
      // Alice cancels the round's own press, so that one to continue is
      // open to Bob.
      drive(made.engine, turnIn(made.state, made.engine, "Alice", "press"));
      pick(made.engine, "play:Psyche!");
    }
    return made;
  };

  it.each(["Hawg", "Righteous Blade"])("%s: barred, it can't continue combat; otherwise it can", (card) => {
    const free = upTo(card, false);
    expect(had(free.state, free.engine, "Bob", "press", 1)).toContain("press:continue");

    const { state, engine } = upTo(card, true);
    expect(had(state, engine, "Bob", "press", 1)).toEqual(["pass"]);
    expect(cf(state).willContinue).toBe(false);
  });

  it.each(["Hawg", "Righteous Blade"])("%s: it's back in round 2", (card) => {
    const { state, engine } = intoCombat(all((s) => give(s, "Carol", "Frenzy"), carries("M", card)));
    frenzy(state, engine, "M");
    // Frenzy's own press continues combat. Round 2 has none.
    expect(had(state, engine, "Bob", "press", 2)).toContain("press:continue");
    pick(engine, "press:continue");
    expect(had(state, engine, "Bob", "press", 3)).toEqual(["pass"]);
  });

  it("the vampire's own press stays while Hawg's is barred", () => {
    const { state, engine } = upTo("Hawg", true);
    expect(cf(state).pressesCombat.opposing).toBe(1);
    cf(state).pressesCombat.opposing += 1; // a press that isn't equipment's
    drive(engine, turnIn(state, engine, "Bob", "press"));
    pick(engine, "press:continue");
    // The one left is Hawg's.
    expect(cf(state).equipmentCredits?.opposing).toEqual({ pressesCombat: 1 });
    expect(cf(state).pressesCombat.opposing).toBe(1);
  });

  it("Talbot's Chainsaw's mandatory press is a use of it too, so a barred bearer owes none", () => {
    const at = (bar: boolean): string[] => {
      const { state, engine } = intoCombat(carries("V1", "Talbot's Chainsaw"));
      // What Form of the Bat sets. Frenzy would add a press of its own.
      if (bar) cf(state).restrict.acting.equipment = true;
      return had(state, engine, "Alice", "press", 1);
    };
    expect(at(false)).toEqual(["press:continue"]);
    expect(at(true)).toEqual(["pass"]);
  });
});

// ---------------------------------------------------------------------------
// Disciplines, strength, and cost

describe("what equipment gives through its statics", () => {
  it("Drum of Xipe Totec: no Celerity this round, for its bearer only, and superior again the next", () => {
    const { state, engine } = barred(
      "M",
      all(carries("M", "Drum of Xipe Totec"), (s) => {
        give(s, "Bob", "Blur");
        stock(s, "Bob", 5);
      }),
    );
    drive(engine, strikeTime(engine, "Bob"));
    expect(disciplinesOf(must(state, "M"))).toEqual({});
    expect(offered(engine, "play:Blur")).toBe(false);
    drive(engine, () => cf(state).round === 2 && strikeTime(engine, "Bob")());
    expect(disciplinesOf(must(state, "M"))).toEqual({ cel: "superior" });
    expect(offered(engine, "play:Blur:superior")).toBe(true);
  });

  it("the opponent's Drum still works", () => {
    const { state, engine } = barred(
      "M",
      all(carries("V1", "Drum of Xipe Totec"), (s) => give(s, "Alice", "Blur")),
    );
    drive(engine, strikeTime(engine, "Alice"));
    expect(disciplinesOf(must(state, "V1"))).toEqual({ cel: "superior" });
    expect(offered(engine, "play:Blur:superior")).toBe(true);
  });

  it("a Discipline that the vampire has anyway stays, at the vampire's own level", () => {
    const { state } = barred(
      "M",
      all(carries("M", "Drum of Xipe Totec"), (s) => { must(s, "M").disciplines = { cel: "basic" }; }),
    );
    expect(disciplinesOf(must(state, "M"))).toEqual({ cel: "basic" });
  });

  it("a Discipline master isn't equipment", () => {
    const { state } = barred("M", (s) => {
      attach(s, "M", "cel", "Celerity", { statics: { disciplineBoost: "cel" }, tags: [] });
    });
    expect(disciplinesOf(must(state, "M"))).toEqual({ cel: "basic" });
  });

  it("Eye of Hazimel: no strength, Disciplines or discount, but its drawback and its guard stay", () => {
    const { state, engine } = barred(
      "M",
      all(carries("M", "Eye of Hazimel"), (s) => Object.assign(must(s, "V1"), { blood: 12, capacity: 12 })),
    );
    const eye = (): PermanentStatics => must(state, "M").attached[0]!.statics;
    expect(disciplinesOf(must(state, "M"))).toEqual({});
    expect(eye()).toEqual({ bleed: 1, immovableWhileReady: true, burnDamagesBearer: { amount: 5 } });
    drive(engine, () => combat(state)?.step === "press" && cf(state).round === 2);
    // Strength 1 in round 1, and 2 in round 2.
    expect(taken(state, "V1").map(([n]) => n)).toEqual([1, 2]);
    expect(eye()).toEqual(testRegistry["Eye of Hazimel"]!.permanentStatics);
  });

  it("Eye of Hazimel's discount: a combat card costs full price while it's barred", () => {
    const cost = (bar: boolean): number => {
      const { state, engine } = fight(
        all(carries("M", "Eye of Hazimel"), (s) => {
          must(s, "M").disciplines = { cel: "basic" };
          give(s, "Bob", "Blur");
        }),
      );
      if (bar) frenzy(state, engine, "M");
      drive(engine, strikeTime(engine, "Bob"));
      const before = blood(state, "M");
      pick(engine, "play:Blur");
      return before - blood(state, "M");
    };
    expect(cost(false)).toBe(0);
    expect(cost(true)).toBe(1);
  });

  it("nothing is left on the cards once combat is over, or canceled", () => {
    const { state, engine } = barred("M", carries("M", "Drum of Xipe Totec"));
    expect(JSON.stringify(state)).toContain(`"withheld"`);
    drive(engine, combatOver(state));
    expect(JSON.stringify(state)).not.toContain(`"withheld"`);

    // Form of the Bat's bar lasts to the end of the combat, and a canceled
    // combat has no later round to end it.
    const gone = intoCombat(carries("V1", "Drum of Xipe Totec"));
    cf(gone.state).restrict.acting.equipment = true;
    pick(gone.engine, "pass");
    expect(disciplinesOf(must(gone.state, "V1"))).toEqual({});
    gone.engine.cancelCombat("actionBlocked");
    expect(disciplinesOf(must(gone.state, "V1"))).toEqual({ cel: "superior" });
  });

  it("a canceled combat gives a silenced retainer its abilities back too", () => {
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "M", "Stanislava (G2)");
      attach(s, "V1", "crow", "Murder of Crows");
    });
    expect(must(state, "V1").attached[0]!.silenced).toBeDefined();
    engine.cancelCombat("actionBlocked");
    expect(must(state, "V1").attached[0]!.silenced).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Abilities

describe("what a barred bearer isn't offered", () => {
  /** What M is offered for the card in this step, in round 1 and round 2. */
  const rounds = (card: string, prefix: string, until: (s: GameState, e: VtesEngine) => () => boolean, over: Tweak = () => {}) => {
    const { state, engine } = barred("M", all(carries("M", card), over));
    return [1, 2].map((round) => {
      drive(engine, () => combat(state)?.round === round && until(state, engine)());
      return offered(engine, `ability:${card}:M-e0:${prefix}`);
    });
  };
  const damaged = (s: GameState) => hurt(s, "M");
  const striking = (_: GameState, e: VtesEngine) => strikeTime(e, "Bob");
  const early = (s: GameState, e: VtesEngine) => (): boolean =>
    e.decision()?.seat === "Bob" && combat(s)?.step === "beforeRange" && s.frames.at(-1)?.kind === "combat";

  it.each([
    ["Kevlar Vest", "vest", damaged],
    ["Flak Jacket", "vest", damaged],
    ["Talbot's Chainsaw", "vest", damaged],
    ["Leather Jacket", "burnpreventstrike", damaged],
    ["Blood Tears of Kephran", "burnprevent", damaged],
    ["Blood Tears of Kephran", "burnblood", striking],
    ["Vial of Elder Vitae", "disc", striking],
    ["Powder of Rigidity", "ban", early],
    [".44 Magnum", "strike", striking],
    ["Meat Hook", "strike", striking],
  ] as const)("%s (%s): not in Frenzy's round, and again after it", (card, prefix, until) => {
    expect(rounds(card, prefix, until)).toEqual([false, true]);
  });

  it("Treasured Samadji's dodge", () => {
    expect(rounds("Treasured Samadji", "grantstrike", striking, (s) => { must(s, "M").clan = "Ravnos"; })).toEqual([
      false,
      true,
    ]);
  });

  it("Tinglestripe and Blade of Bellona: neither the strike nor the maneuver", () => {
    const { state, engine } = barred("M", (s) => {
      attach(s, "M", "tingle", "Tinglestripe", { statics: { superiorVersion: true } });
      attach(s, "M", "blade", "Blade of Bellona");
      attach(s, "V1", "gog", "IR Goggles");
    });
    // Alice goes long, so that the Blade could close.
    expect(had(state, engine, "Alice", "range", 1)).toContain("maneuver:credit");
    pick(engine, "maneuver:credit");
    expect(had(state, engine, "Bob", "range", 1)).toEqual(["pass"]);
    drive(engine, strikeTime(engine, "Bob"));
    expect(ids(engine)).toEqual(["strike:hand"]);
    expect(had(state, engine, "Bob", "range", 2)).toContain("ability:Tinglestripe:tingle:maneuver");
  });

  it("the opponent's equipment is offered as usual", () => {
    const { state, engine } = barred("M", carries("V1", "Kevlar Vest", ".44 Magnum"));
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, "ability:.44 Magnum")).toBe(true);
    drive(engine, hurt(state, "V1"));
    expect(offered(engine, "ability:Kevlar Vest")).toBe(true);
  });

  it("Living Manse is a location, not equipment, while it's in play", () => {
    const { state, engine } = barred("M", carries("M", "Living Manse"));
    drive(engine, turnIn(state, engine, "Bob", "beforeRange"));
    expect(offered(engine, "ability:Living Manse:M-e0:endcombat")).toBe(true);
  });

  it("a strike committed to a weapon before the bar isn't made, and the bearer isn't stuck", () => {
    const { state, engine } = fight(carries("M", "Sniper Rifle"));
    drive(engine, can(engine, "ability:Sniper Rifle:M-e0:snipe"));
    pick(engine, "ability:Sniper Rifle:M-e0:snipe");
    frenzy(state, engine, "M");
    // The range it set stays set: that use came first [TOM 19960326].
    expect(cf(state).range).toBe("long");
    drive(engine, () => combat(state)?.round === 2);
    expect(taken(state, "V1")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Every card that sets the bar

describe("the bars that last the combat", () => {
  /** M's goggles and Drum in rounds 1 and 2 of a combat that Alice's card
   *  bars, or M's own Form of the Bat does. */
  const both = (state: GameState, engine: VtesEngine): void => {
    for (const round of [1, 2]) {
      expect(had(state, engine, "Bob", "range", round)).not.toContain("maneuver:credit");
      expect(disciplinesOf(must(state, "M"))["cel"]).toBeUndefined();
    }
  };

  it.each(["Terror Frenzy", "Drawing Out the Beast"])("%s", (card) => {
    const { state, engine } = intoCombat(
      all(trap, carries("M", "Drum of Xipe Totec"), (s) => {
        must(s, "V1").disciplines = { ani: "basic" };
        give(s, "Alice", card);
      }),
    );
    pick(engine, "play:Trap");
    drive(engine, can(engine, `play:${card}`));
    pick(engine, `play:${card}`);
    both(state, engine);
    drive(engine, combatOver(state));
    expect(disciplinesOf(must(state, "M"))["cel"]).toBe("superior");
  });

  it("Form of the Bat: its own maneuver stays, and the equipment's doesn't", () => {
    // Played as M attempts to block, so the bar is there before the combat.
    const { state, engine } = board(
      all(trap, carries("V1", "Drum of Xipe Totec"), (s) => {
        must(s, "V1").disciplines = { pro: "basic" };
        give(s, "Alice", "Form of the Bat");
        // It gives the blocker -1 intercept, and the block still has to work.
        attach(s, "M", "bike", "Sport Bike");
      }),
    );
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["play:Form of the Bat:basic:V1", "block:M"]);
    pick(engine, "play:Trap");
    drive(engine, turnIn(state, engine, "Alice", "range"));
    expect(cf(state).maneuverCredits.acting).toBe(2);
    expect(disciplinesOf(must(state, "V1"))).toEqual({ pro: "basic" });
    pick(engine, "maneuver:credit");
    // The one that Form of the Bat gave is spent. The Drum's stays barred.
    expect(had(state, engine, "Alice", "range", 2)).not.toContain("maneuver:credit");
    drive(engine, combatOver(state));
    expect(disciplinesOf(must(state, "V1"))).toEqual({ pro: "basic", cel: "superior" });
  });
});

// ---------------------------------------------------------------------------

describe("every static that built equipment has", () => {
  /** Counted as combat begins: `equipmentCredits`. */
  const CREDITS: (keyof PermanentStatics)[] = ["maneuverPerCombat", "pressPerCombat", "continuePressPerCombat"];
  /** Not the bearer using the card in combat: a drawback, a rule about the
   *  card itself, a benefit that has no meaning in combat, or a draw that
   *  the card gives its controller. */
  const KEPT: (keyof PermanentStatics)[] = [
    "bleed", "hunt", "intercept", "conditional", "cannotBeBlockedBy", "opposingInterceptPenalty", "rescueDiscount",
    "locksOnEquip", "startsWithCounters", "superiorVersion", "masterPhaseBearerBlood",
    "cannotHunt", "unlockDamageOwnMinion", "burnDamagesBearer", "immovableWhileReady", "barsCardsRequiring",
    "replaceBonusDraw",
    // "He or she is one generation older" (Akunanse Remains): the vampire's
    // age, not something that the bearer uses in the combat.
    "capacityBonusIfClan",
    // "…this weapon is burned and the bearer takes 2 aggravated (non-strike)
    // damage" (Improvised Flamethrower): a drawback.
    "backfiresAtLongRange",
  ];

  it("is withheld, counted as a credit, or listed here with a reason", () => {
    const sorted = new Set<string>([...EQUIPMENT_USE_STATICS, ...CREDITS, ...KEPT]);
    const seen = new Set<string>();
    const unsorted: string[] = [];
    for (const h of Object.values(testRegistry).filter((x) => x.isEquipment)) {
      const entries = [h.permanentStatics ?? {}];
      for (const mode of ["basic", "superior"] as const) entries.push(h.permanentEntry?.(mode)?.statics ?? {});
      for (const key of new Set(entries.flatMap((s) => Object.keys(s)))) {
        seen.add(key);
        if (!sorted.has(key)) unsorted.push(`${h.name}: ${key}`);
      }
    }
    expect(unsorted).toEqual([]);
    // The list names nothing that no equipment has.
    expect([...sorted].filter((k) => !seen.has(k))).toEqual([]);
  });
});
