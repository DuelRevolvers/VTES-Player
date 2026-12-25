/**
 * Bundle I, wave I10 (docs/sabbat-clans-design.md §8): combat cards for
 * Kindred Most Wanted's Gangrel antitribu deck. Shadow Feint (101738), Quick
 * Meld (101530), Harry Reese (200574), Black Spiral Buddy (100170), and Talons
 * of the Dead (101933). The last block is the wave's fix: a surcharge on
 * directed actions, Kaymakli Barrier's included, is checked before the action.
 *
 * It starts in Alice's turn. Her V1 fights Bob's M, her prey is Bob (W and M),
 * and Carol (N) is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, LegalOption, PermanentInPlay, VtesEngine } from "../../src/engine/index.ts";
import { groupChoices } from "../../src/ui/choices.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, combatOver, drive, events, give, ids, intoCombat, must, offered, pick, seat, stock, strikeTime, taken,
} from "./block-combat.ts";

const FEINT = "Shadow Feint";
const MELD = "Quick Meld";
const HARRY = "Harry Reese (G3)";
const BUDDY = "Black Spiral Buddy";
const TALONS = "Talons of the Dead";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
const as = (id: string, over: Partial<ReturnType<typeof must>>): Tweak => (s) => void Object.assign(must(s, id), over);
const onIt = (minion: string, id: string, name: string, over: Partial<PermanentInPlay> = {}): Tweak => (s) =>
  void attach(s, minion, id, name, over);
const hand = (who: string, ...names: string[]): Tweak => (s) => give(s, who, ...names);

const score = (engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(engine.state, dp.seat));
};
const bot = (engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(engine.state, dp.seat));
};
const option = (engine: VtesEngine, prefix: string): LegalOption => {
  const o = engine.decision()!.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return o;
};
/** V1 gets a press to continue, so a second round follows. */
const another: Tweak = () => {};
const secondRound = (state: GameState, engine: VtesEngine, prefer: string[] = []): void => {
  combat(state)!.pressesCombat.acting += 1;
  drive(engine, () => combat(state)?.round === 2, [...prefer, "press:continue"]);
};

// ---------------------------------------------------------------------------

describe("Shadow Feint (101738): first strike, and strikes that can't be dodged", () => {
  const both = (level: "basic" | "superior"): Tweak => as("V1", { disciplines: { cel: level, obf: level }, strength: 7 });
  /** V1's strike for 7 sends M to torpor, unless M strikes back at once. */
  const fight = (tweak: Tweak, card: string | null): { state: GameState; engine: VtesEngine } => {
    const { state, engine } = intoCombat(all(tweak, as("M", { blood: 6 }), hand("Alice", FEINT)));
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    if (card) pick(engine, card);
    return { state, engine };
  };

  it("needs both Disciplines, at the level it's played at", () => {
    const plays = (disciplines: Record<string, "basic" | "superior">): string[] => {
      const { engine } = intoCombat(all(as("V1", { disciplines }), hand("Alice", FEINT), hand("Alice", "Trap")));
      drive(engine, () => engine.decision()!.window.startsWith("combat."));
      return ids(engine).filter((x) => x.startsWith(`play:${FEINT}`)).map((x) => x.split(":")[2]!);
    };
    expect(plays({ cel: "superior", obf: "superior" })).toEqual(["basic", "superior"]);
    expect(plays({ cel: "superior", obf: "basic" })).toEqual(["basic"]);
    expect(plays({ cel: "superior" })).toEqual([]);
    expect(plays({ obf: "superior" })).toEqual([]);
  });

  it("costs 1 blood, and is offered before range is determined and at no other time", () => {
    const { state, engine } = fight(both("superior"), null);
    const windows = new Set<string>();
    drive(engine, () => {
      if (offered(engine, `play:${FEINT}`)) windows.add(engine.decision()!.window);
      return combat(state) === undefined;
    });
    expect([...windows]).toEqual(["combat.beforeRange"]);

    const played = fight(both("superior"), `play:${FEINT}:basic`);
    drive(played.engine, strikeTime(played.engine, "Alice"));
    expect(blood(played.state, "V1")).toBe(6);
  });

  it("[cel][obf] strikes first: a minion it sends to torpor doesn't strike back", () => {
    const control = fight(both("basic"), null);
    drive(control.engine, combatOver(control.state));
    expect(taken(control.state, "V1")).toEqual([[1, false]]);

    const { state, engine } = fight(both("basic"), `play:${FEINT}:basic`);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[7, false]]);
    expect(must(state, "M").inTorpor).toBe(true);
    expect(taken(state, "V1")).toEqual([]);
  });

  it("covers the round's additional strikes, and not the next round's", () => {
    const { state, engine } = intoCombat(
      all(as("V1", { disciplines: { cel: "basic", obf: "basic" }, blood: 7 }), hand("Alice", FEINT, "Blur")),
    );
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    pick(engine, `play:${FEINT}`);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Blur:basic");
    // V1's additional strike sends M to torpor before M's own.
    combat(state)!.additionalStrikes.opposing = 1;
    drive(engine, () => combat(state)!.strikeRound === "additional");
    must(state, "V1").strength = 9;
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(taken(state, "V1")).toEqual([[1, false]]);

    const next = intoCombat(all(as("V1", { disciplines: { cel: "basic", obf: "basic" } }), hand("Alice", FEINT)));
    drive(next.engine, at(next.engine, "Alice", "combat.beforeRange"));
    pick(next.engine, `play:${FEINT}`);
    secondRound(next.state, next.engine);
    const before = taken(next.state, "V1").length;
    must(next.state, "V1").strength = 9;
    drive(next.engine, combatOver(next.state));
    expect(must(next.state, "M").inTorpor).toBe(true);
    expect(taken(next.state, "V1").length).toBe(before + 1);
  });

  it("two first strikes land together (p. 33)", () => {
    const { state, engine } = intoCombat(
      all(both("basic"), as("M", { blood: 6, disciplines: { cel: "basic", obf: "basic" } }), hand("Alice", FEINT), hand("Bob", FEINT)),
    );
    for (const who of ["Alice", "Bob"]) {
      drive(engine, at(engine, who, "combat.beforeRange"));
      pick(engine, `play:${FEINT}`);
    }
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("[CEL][OBF] a dodge is still a legal strike, and does nothing [LSJ 20030902-2]", () => {
    const against = (level: "basic" | "superior"): [number, boolean][] => {
      const { state, engine } = fight(all(both("superior"), hand("Bob", "Dodge")), `play:${FEINT}:${level}`);
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, "play:Dodge");
      drive(engine, combatOver(state));
      return taken(state, "M");
    };
    expect(against("basic")).toEqual([]);
    expect(against("superior")).toEqual([[7, false]]);
  });
});

// ---------------------------------------------------------------------------

describe("Quick Meld (101530): a maneuver, and one more for a blood", () => {
  const PRO = (level: "basic" | "superior"): Tweak => as("V1", { disciplines: { pro: level } });
  /** V1 maneuvers to long with it, and M maneuvers back to close. */
  const melded = (level: "basic" | "superior", life = 7): { state: GameState; engine: VtesEngine } => {
    const { state, engine } = intoCombat(all(PRO(level), hand("Alice", MELD)));
    must(state, "V1").blood = life;
    combat(state)!.maneuverCredits.opposing = 5;
    drive(engine, at(engine, "Alice", "combat.range"));
    pick(engine, `play:${MELD}:${level}`);
    drive(engine, at(engine, "Bob", "combat.range"));
    expect(combat(state)!.range).toBe("long");
    pick(engine, "maneuver:credit");
    expect(combat(state)!.range).toBe("close");
    return { state, engine };
  };

  it("[PRO] sells 1 more maneuver this round for 1 blood, and only 1", () => {
    const { state, engine } = melded("superior");
    expect(engine.decision()!.seat).toBe("Alice");
    pick(engine, "maneuver:blood");
    expect([combat(state)!.range, blood(state, "V1")]).toEqual(["long", 6]);
    pick(engine, "maneuver:credit");
    expect(engine.decision()!.seat).toBe("Alice");
    expect(offered(engine, "maneuver:")).toBe(false);
  });

  it("[pro] is a maneuver and sells nothing", () => {
    const { state, engine } = melded("basic");
    expect(engine.decision()!.seat).toBe("Alice");
    expect(offered(engine, "maneuver:")).toBe(false);
    expect(blood(state, "V1")).toBe(7);
  });

  it("isn't sold to a vampire with no blood", () => {
    const { engine } = melded("superior", 0);
    expect(offered(engine, "maneuver:")).toBe(false);
  });

  it("ends with the round, unlike Improvised Tactics, and works beside it", () => {
    const later = (tweak: Tweak, first: string | null): { state: GameState; engine: VtesEngine } => {
      const { state, engine } = intoCombat(all(PRO("superior"), as("V1", { sect: "anarch" }), hand("Alice", MELD), tweak));
      combat(state)!.maneuverCredits.opposing = 5;
      if (first) {
        drive(engine, can(engine, first));
        pick(engine, first);
      }
      drive(engine, at(engine, "Alice", "combat.range"));
      pick(engine, `play:${MELD}:superior`);
      return { state, engine };
    };
    const own = later(another, null);
    secondRound(own.state, own.engine);
    drive(own.engine, at(own.engine, "Alice", "combat.range"));
    expect(offered(own.engine, "maneuver:blood")).toBe(false);

    // Both cards sell one this round, and only Improvised Tactics the next.
    const two = later(hand("Alice", "Improvised Tactics"), "play:Improvised Tactics:basic:V1:pro");
    for (const left of [6, 5]) {
      drive(two.engine, at(two.engine, "Bob", "combat.range"));
      pick(two.engine, "maneuver:credit");
      pick(two.engine, "maneuver:blood");
      expect(blood(two.state, "V1")).toBe(left);
    }
    pick(two.engine, "maneuver:credit");
    expect(offered(two.engine, "maneuver:blood")).toBe(false);
    secondRound(two.state, two.engine);
    drive(two.engine, at(two.engine, "Alice", "combat.range"));
    pick(two.engine, "maneuver:blood");
    drive(two.engine, at(two.engine, "Bob", "combat.range"));
    pick(two.engine, "maneuver:credit");
    expect(offered(two.engine, "maneuver:blood")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Harry Reese (200574): +1 damage against an ally that isn't mortal", () => {
  /** What Harry's strike does to the ally of Bob's that blocks him. */
  const against = (tags: string[], strike: string, tweak: Tweak = another): [number, boolean][] => {
    const { state, engine } = board(
      all(
        (s) => {
          asVampire(s, "V1", HARRY);
          const a = makeAlly("al", "Bob", 9);
          a.attached.push({ card: { id: "al", name: "al" }, locked: false, usedThisPhase: false, statics: {}, tags });
          seat(s, "Bob").minions.push(a);
        },
        tweak,
      ),
    );
    pick(engine, "bleed:V1");
    drive(engine, strikeTime(engine, "Alice"), ["block:al"]);
    pick(engine, strike);
    drive(engine, combatOver(state));
    return taken(state, "al");
  };

  it("adds it to a hand strike and a weapon's, and to no mortal's damage", () => {
    expect(against(["wraith"], "strike:hand")).toEqual([[2, false]]);
    // An ally with no type printed isn't a mortal.
    expect(against([], "strike:hand")).toEqual([[2, false]]);
    expect(against(["mortal"], "strike:hand")).toEqual([[1, false]]);
    expect(against(["wraith"], "ability:Poker", onIt("V1", "pk", "Poker"))).toEqual([[3, false]]);
    expect(against(["mortal"], "ability:Poker", onIt("V1", "pk", "Poker"))).toEqual([[2, false]]);
  });

  it("adds nothing against a vampire, or to a strike that does no damage", () => {
    const { state, engine } = intoCombat((s) => asVampire(s, "V1", HARRY));
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
    expect(against(["wraith"], "strike:hand", as("V1", { strength: 0 }))).toEqual([]);
    expect(against(["wraith"], "play:Dodge", hand("Alice", "Dodge"))).toEqual([]);
  });

  it("isn't added to damage that his opponent does, or another minion of his Methuselah's", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", HARRY);
      const a = makeAlly("al", "Bob", 9);
      seat(s, "Bob").minions.push(a);
      seat(s, "Alice").minions.push(makeMinion("V3", "Alice", { blood: 5, capacity: 6, strength: 1 }));
    });
    pick(engine, "bleed:V3");
    drive(engine, combatOver(state), ["block:al"]);
    drive(engine, () => events(state, "DamageInflicted").length > 0, ["block:al"]);
    expect(taken(state, "al")).toEqual([[1, false]]);
  });

  it("the built allies carry the type that their cards print", () => {
    const fight = (name: string): [number, boolean][] => {
      const { state, engine } = board((s) => {
        asVampire(s, "V1", HARRY);
        seat(s, "Bob").minions.push(makeAlly("al", "Bob", 9));
        attach(s, "al", "al", name);
      });
      pick(engine, "bleed:V1");
      drive(engine, strikeTime(engine, "Alice"), ["block:al"]);
      drive(engine, () => taken(state, "al").length > 0, ["strike:hand"]);
      return taken(state, "al");
    };
    // "Mortal with 1 life", which this wave's check found untagged.
    expect(fight("Survivalist")).toEqual([[1, false]]);
    // "Unique mummy with 3 life", which it found tagged as a mortal.
    expect(fight("Amam the Devourer")).toEqual([[2, false]]);
  });
});

// ---------------------------------------------------------------------------

describe("Black Spiral Buddy (100170): aggravated hands, and a strike he must use", () => {
  const buddy = (over: Partial<ReturnType<typeof must>> = {}): Tweak => (s) => {
    const a = makeAlly("bb", "Alice", 3);
    Object.assign(a, { strength: 1, bleedAmount: 1, ...over });
    seat(s, "Alice").minions.push(a);
    attach(s, "bb", "bb", BUDDY);
  };
  /** Bob's ally, because one point of aggravated damage would send a vampire
   *  to torpor and end the combat. */
  const foe: Tweak = (s) => {
    const a = makeAlly("al", "Bob", 12);
    a.strength = 0;
    seat(s, "Bob").minions.push(a);
  };
  /** The Buddy bleeds, and the ally blocks. */
  const fight = (tweak: Tweak = another): { state: GameState; engine: VtesEngine } => {
    const { state, engine } = board(all(buddy({ blood: 9 }), foe, tweak));
    pick(engine, "bleed:bb");
    drive(engine, () => combat(state) !== undefined, ["block:al"]);
    return { state, engine };
  };

  it("is recruited by a Gangrel antitribu for 4 pool, with 3 life", () => {
    const { state, engine } = board(all(as("V1", { clan: "Gangrel antitribu" }), hand("Alice", BUDDY)));
    pick(engine, `play:${BUDDY}`);
    drive(engine, () => seat(state, "Alice").minions.some((m) => m.name === BUDDY));
    const m = seat(state, "Alice").minions.find((x) => x.name === BUDDY)!;
    expect(m).toMatchObject({ kind: "ally", blood: 3, strength: 1, bleedAmount: 0 });
    expect(seat(state, "Alice").pool).toBe(6);

    const other = board(all(as("V1", { clan: "Gangrel" }), hand("Alice", BUDDY)));
    expect(offered(other.engine, `play:${BUDDY}`)).toBe(false);
  });

  it("strikes twice in the first round without being asked, and once in the next", () => {
    const { state, engine } = fight();
    const asked: string[] = [];
    combat(state)!.pressesCombat.acting += 1;
    drive(
      engine,
      () => {
        const dp = engine.decision();
        if (dp?.seat === "Alice") asked.push(...dp.options.map((o) => o.id).filter((x) => x.includes(BUDDY)));
        return combat(state) === undefined;
      },
      ["press:continue"],
    );
    expect(asked).toEqual([]);
    expect(taken(state, "al")).toEqual([[1, true], [1, true], [1, true]]);
  });

  it("saves it for a round in which he can use it", () => {
    const later = (bar: (state: GameState) => void): number[] => {
      const { state, engine } = fight();
      bar(state);
      secondRound(state, engine);
      const first = taken(state, "al").length;
      drive(engine, combatOver(state));
      return [first, taken(state, "al").length - first];
    };
    expect(later(another)).toEqual([2, 1]);
    // "…cannot use any additional strikes this round" (Target Head).
    expect(later((s) => void (combat(s)!.noAdditionalStrikes = { acting: true, opposing: false }))).toEqual([1, 2]);
    // Another limited source gave him one this round (p. 30).
    expect(later((s) => void (combat(s)!.usedLimitedAddl.acting = true))).toEqual([1, 2]);
    // He can't strike this round: one minion's bar, and both.
    expect(later((s) => void (combat(s)!.strikeBarred = { minion: "bb", round: 1 }))).toEqual([0, 2]);
    expect(later((s) => void (combat(s)!.suppressStrikesRound = 1))).toEqual([0, 2]);
  });

  it("gets a new one in his next combat, and gives his opponent none", () => {
    const { state, engine } = fight();
    drive(engine, combatOver(state));
    expect(taken(state, "al").length).toBe(2);
    expect(events(state, "StrikeChosen").map((e) => e.minion).sort()).toEqual(["al", "bb", "bb"]);

    must(state, "bb").locked = false;
    must(state, "al").locked = false;
    must(state, "bb").bledThisTurn = false;
    drive(engine, can(engine, "bleed:bb"));
    pick(engine, "bleed:bb");
    drive(engine, () => combat(state) !== undefined, ["block:al"]);
    drive(engine, combatOver(state));
    expect(taken(state, "al").length).toBe(4);
  });

  it("only his hand strikes are aggravated", () => {
    const { state, engine } = fight();
    attach(state, "bb", "pk", "Poker");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "ability:Poker");
    drive(engine, () => taken(state, "al").length === 2);
    expect(taken(state, "al")).toEqual([[2, false], [1, true]]);
  });

  it("gains 1 life in his controller's unlock phase with fewer than 3, and none at 3 or more", () => {
    const after = (life: number): number => {
      const { state, engine } = board(
        all(buddy({ blood: life }), (s) => ["Alice", "Bob", "Carol"].forEach((who) => stock(s, who, 9))),
      );
      drive(engine, at(engine, "Bob", "turn.minion"), ["hunt:", "end"]);
      expect(must(state, "bb").blood).toBe(life);
      drive(engine, at(engine, "Alice", "turn.minion"), ["hunt:", "end"]);
      return must(state, "bb").blood;
    };
    expect([after(1), after(2), after(3)]).toEqual([2, 3, 3]);
  });
});

// ---------------------------------------------------------------------------

describe("Talons of the Dead (101933)", () => {
  const GANGREL = as("V1", { clan: "Gangrel antitribu" });
  const master = (tweak: Tweak, who = "Alice"): { state: GameState; engine: VtesEngine } =>
    board(
      all((s) => {
        const tf = s.frames[0]!;
        if (tf.kind !== "turn") throw new Error("no turn");
        Object.assign(tf, { seat: who, phase: "master", masterActionsLeft: 1 });
      }, tweak),
    );

  it("goes on a Gangrel antitribu you control, for 2 pool, once", () => {
    const { state, engine } = master(
      all(GANGREL, as("M", { clan: "Gangrel antitribu" }), hand("Alice", TALONS), (s) => {
        seat(s, "Alice").minions.push(makeMinion("V4", "Alice", { clan: "Gangrel" }));
      }),
    );
    expect(ids(engine).filter((x) => x.startsWith(`play:${TALONS}`)).length).toBe(1);
    pick(engine, `play:${TALONS}`);
    drive(engine, () => must(state, "V1").attached.some((p) => p.card.name === TALONS));
    expect(seat(state, "Alice").pool).toBe(8);
    // Unique (p. 17): Bob's own copy contests it.
    expect(events(state, "ContestBegan")).toEqual([]);
    const two = master(
      all(as("M", { clan: "Gangrel antitribu" }), onIt("V1", "tl", TALONS, { controller: "Alice", owner: "Alice" }), hand("Bob", TALONS)),
      "Bob",
    );
    pick(two.engine, `play:${TALONS}`);
    drive(two.engine, () => two.state.frames.every((f) => f.kind !== "cardPlay"));
    expect(events(two.state, "ContestBegan").length).toBeGreaterThan(0);
  });

  it("makes damage from the vampire's hand strikes aggravated, and not a weapon's", () => {
    const damage = (strike: string): [number, boolean][] => {
      const { state, engine } = intoCombat(all(onIt("V1", "tl", TALONS), onIt("V1", "pk", "Poker")));
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, strike);
      drive(engine, () => taken(state, "M").length > 0);
      return taken(state, "M");
    };
    expect(damage("strike:hand")).toEqual([[1, true]]);
    expect(damage("ability:Poker")).toEqual([[2, false]]);
  });

  it("the vampire's controller, and nobody else, can burn it with a master phase action", () => {
    const BURN = `ability:${TALONS}:tl:razeMaster`;
    const { state, engine } = master(onIt("V1", "tl", TALONS, { controller: "Alice", owner: "Alice" }));
    pick(engine, BURN);
    expect(must(state, "V1").attached).toEqual([]);
    const tf = state.frames[0]!;
    expect(tf.kind === "turn" && tf.masterActionsLeft).toBe(0);
    expect((seat(state, "Alice").ashHeap ?? []).map((c) => c.name)).toContain(TALONS);

    // Alice's card on a vampire that Bob has taken: Bob's to burn, not hers.
    const taken_ = onIt("M", "tl", TALONS, { controller: "Alice", owner: "Alice" });
    expect(offered(master(taken_, "Alice").engine, BURN)).toBe(false);
    expect(offered(master(taken_, "Bob").engine, BURN)).toBe(true);
    // Not without a master phase action, and not in the minion phase.
    const spent = master(all(onIt("V1", "tl", TALONS), (s) => void Object.assign(s.frames[0]!, { masterActionsLeft: 0 })));
    expect(offered(spent.engine, BURN)).toBe(false);
    expect(offered(board(onIt("V1", "tl", TALONS)).engine, BURN)).toBe(false);
  });

  it("the bot keeps it", () => {
    const { engine } = master(onIt("V1", "tl", TALONS));
    expect(bot(engine)).toBe("pass");
  });
});

// ---------------------------------------------------------------------------

describe("a surcharge on directed actions is checked before the action", () => {
  const CARDS = [
    [TALONS, "Alice"],
    ["Kaymakli Barrier", "Bob"],
  ] as const;

  for (const [name, who] of CARDS) {
    const taxed = (life: number, ...tweaks: Tweak[]): { state: GameState; engine: VtesEngine } =>
      board(all(as("V1", { blood: life }), onIt("V1", "tax", name, { controller: who, owner: who }), ...tweaks));

    describe(name, () => {
      it("with 1 blood, a bleed is offered and pays it; with 0, only the hunt is", () => {
        const { state, engine } = taxed(1);
        expect(option(engine, "bleed:V1")).toMatchObject({ surcharge: 1 });
        pick(engine, "bleed:V1");
        expect(blood(state, "V1")).toBe(0);
        expect(ids(taxed(0).engine).filter((x) => x.includes("V1"))).toEqual(["hunt:V1"]);
      });

      it("with 1 blood, a directed card that's free is offered, and one that costs 1 isn't", () => {
        const plays = (life: number): string[] => {
          const { engine } = taxed(
            life,
            as("V1", { disciplines: { dom: "superior" } }),
            hand("Alice", "Computer Hacking", "Govern the Unaligned"),
            (s) => {
              seat(s, "Alice").uncontrolled.push({ card: makeMinion("U", "Alice", { blood: 0, capacity: 3 }), counters: 0 });
            },
          );
          return ids(engine).flatMap((x) => (x.startsWith("play:") ? [x.split(":").slice(1, 3).join(":")] : []));
        };
        // Govern [DOM] is undirected, so its 1 blood is all that it costs.
        expect(plays(1)).toEqual(["Computer Hacking:basic", "Govern the Unaligned:superior"]);
        expect(plays(2)).toEqual(["Computer Hacking:basic", "Govern the Unaligned:basic", "Govern the Unaligned:superior"]);

        const { state, engine } = taxed(2, as("V1", { disciplines: { dom: "basic" } }), hand("Alice", "Govern the Unaligned"));
        pick(engine, "play:Govern the Unaligned:basic");
        drive(engine, () => events(state, "ActionResolved").length > 0);
        expect(blood(state, "V1")).toBe(0);
      });

      it("a granted directed action's own cost counts too", () => {
        const CODEX = "Codex of the Edenic Groundskeepers";
        const grant = (life: number): boolean => offered(taxed(life, onIt("V1", "cx", CODEX)).engine, `act:${CODEX}`);
        expect([grant(1), grant(2)]).toEqual([false, true]);
        // Control: without the surcharge, 1 blood pays for it.
        expect(offered(board(all(as("V1", { blood: 1 }), onIt("V1", "cx", CODEX))).engine, `act:${CODEX}`)).toBe(true);
      });

      it("a Ⓓ action at your own minion is undirected, and one at another's isn't", () => {
        const { engine } = taxed(1, onIt("V1", "ar", "Archon"), (s) => {
          seat(s, "Alice").minions.push(makeMinion("V4", "Alice", { blood: 2, capacity: 5 }));
        });
        expect(option(engine, "act:Archon:ar:rush:V1:M")).toMatchObject({ surcharge: 1 });
        expect("surcharge" in option(engine, "act:Archon:ar:rush:V1:V4")).toBe(false);
      });

      it("a rescue is directed only when the vampire is another Methuselah's", () => {
        const rescues = (whose: "Alice" | "Bob"): string[] => {
          const { engine } = taxed(2, (s) => {
            seat(s, whose).minions.push(makeMinion("T", whose, { blood: 0, capacity: 5, inTorpor: true }));
          });
          return ids(engine).filter((x) => x.startsWith("rescue:V1:T"));
        };
        expect(rescues("Alice")).toEqual(["rescue:V1:T:2"]);
        expect(rescues("Bob")).toEqual([]);
      });

      it("undirected actions cost nothing extra", () => {
        const { state, engine } = taxed(1);
        expect("surcharge" in option(engine, "hunt:V1")).toBe(false);
        pick(engine, "hunt:V1");
        expect(blood(state, "V1")).toBe(1);
      });
    });
  }

  it("a vampire that must hunt can't steal the blood as a Ⓓ hunt, but hunts as usual", () => {
    const hunts = (tweak: Tweak): string[] => {
      const { engine } = board(
        all(as("V1", { blood: 0 }), as("N", { blood: 3, capacity: 2 }), tweak, (s) => {
          seat(s, "Carol").permanents.push({
            card: { id: "rv", name: "Restricted Vitae" },
            controller: "Carol",
            owner: "Carol",
            locked: false,
            usedThisPhase: false,
            statics: { huntingRestricted: true },
            tags: ["event", "gehenna"],
          });
        }),
      );
      return ids(engine).filter((x) => x.startsWith("hunt:V1"));
    };
    expect(hunts(another)).toContain("hunt:V1:steal:N");
    expect(hunts(onIt("V1", "tax", TALONS))).toEqual(["hunt:V1"]);
  });

  it("a vampire that must bleed only has to when it can pay for it", () => {
    const elen = (...taxes: string[]): VtesEngine =>
      board((s) => {
        asVampire(s, "V1", "Elen Kamjian (G6)");
        must(s, "V1").blood = 1;
        seat(s, "Alice").minions.push(makeMinion("V9", "Alice", { locked: true }));
        taxes.forEach((name, i) => attach(s, "V1", `tax${i}`, name));
      }).engine;
    expect(ids(elen(TALONS))).toEqual(["bleed:V1"]);
    expect(option(elen(TALONS), "bleed:V1")).toMatchObject({ surcharge: 1 });
    // The two cards add up to more than she has.
    const both = elen(TALONS, "Kaymakli Barrier");
    expect(offered(both, "bleed:")).toBe(false);
    expect(ids(both)).toContain("hunt:V1");
  });

  it("shows on the button, and in the bot's price", () => {
    const { state, engine } = board(all(as("V1", { blood: 5 }), onIt("V1", "tax", TALONS)));
    const dp = engine.decision()!;
    const tiles = groupChoices(state, dp, dp.options, "Alice").flatMap((g) => g.tiles);
    expect(tiles.filter((t) => t.detail?.includes("Costs 1 extra blood")).map((t) => t.option.id)).toEqual(["bleed:V1"]);
    const free = board(as("V1", { blood: 5 }));
    expect(score(free.engine, "bleed:V1")).toBeGreaterThan(score(engine, "bleed:V1"));
  });
});
