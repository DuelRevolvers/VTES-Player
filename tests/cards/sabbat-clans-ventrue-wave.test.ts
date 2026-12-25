/**
 * Bundle I, wave I8 (docs/sabbat-clans-design.md §8): the rest of Sabbat
 * War's Ventrue antitribu deck. March Halcyon (200911), Out of Control
 * (101335), Antediluvian Awakening (100073), Thoughts Betrayed (101976), and
 * Dominique (200357). The first block is the wave's fix to blood stores: an
 * offer that spends a master phase action has no limit of its own.
 *
 * It starts in Alice's turn. Her prey is Bob (W and M), and Carol (N) is
 * Bob's prey.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, HandCardDef, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, combat, combatOver, drive, events, give, ids, intoCombat, must, offered, pick, seat, strikeTime, taken,
} from "./block-combat.ts";

const MARCH = "March Halcyon (G2)";
const OUT = "Out of Control";
const AWAKENING = "Antediluvian Awakening";
const BETRAYED = "Thoughts Betrayed";
const DOMINIQUE = "Dominique (G2)";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
/** One more vampire for `who`. */
const vamp = (id: string, who: string, over: Parameters<typeof makeMinion>[2] = {}): Tweak => (s) =>
  void seat(s, who).minions.push(makeMinion(id, who, { capacity: 6, blood: 3, ...over }));
/** A card in play that `who` controls, as its own handler declares it. */
const table = (who: string, id: string, name: string, over: Partial<PermanentInPlay> = {}): Tweak => (s) => {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler for ${name}`);
  seat(s, who).permanents.push({
    card: { id, name }, locked: false, usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) }, tags: [...(h.permanentTags ?? [])], ...over,
  });
};
/** Alice's turn at `phase`, with `n` master phase actions. */
const phase = (p: "unlock" | "master", n = 1): Tweak => (s) => {
  const tf = s.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  Object.assign(tf, { phase: p, masterActionsLeft: n });
  if (p === "unlock") Object.assign(tf, { unlockDone: false, edgeDone: false, unlockAbilitiesDone: false });
};
const master = (n = 1): Tweak => phase("master", n);
const actionsLeft = (s: GameState): number => {
  const tf = s.frames[0]!;
  return tf.kind === "turn" ? tf.masterActionsLeft : -1;
};
const inPlay = (s: GameState, id: string): PermanentInPlay | undefined =>
  s.seats.flatMap((x) => [...x.permanents, ...x.minions.flatMap((m) => m.attached)]).find((p) => p.card.id === id);

const minionPhase = (engine: VtesEngine, who: string) => at(engine, who, "turn.minion");
const bot = (engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(engine.state, dp.seat));
};
const score = (engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(engine.state, dp.seat));
};

// ---------------------------------------------------------------------------

describe("a blood store's offer for a master phase action is as often as there are actions [LSJ 20020814]", () => {
  // "Use a master phase action to move 1 blood from this card to your pool"
  // prints no limit. Each is in play with 4 blood.
  const MOVES = ["Ventrue Investment", "Short-Term Investment", "Protracted Investment"];
  const TAKE = (name: string) => `ability:${name}:inv:store:0`;

  it.each(MOVES)("%s: twice with two actions, once with one, never with none", (name) => {
    const game = (n: number) => board(all(master(n), table("Alice", "inv", name, { counters: 4 })));
    const two = game(2);
    pick(two.engine, TAKE(name));
    expect([actionsLeft(two.state), offered(two.engine, TAKE(name))]).toEqual([1, true]);
    pick(two.engine, TAKE(name));
    expect(inPlay(two.state, "inv")!.counters).toBe(2);
    expect(seat(two.state, "Alice").pool).toBe(12);
    expect([actionsLeft(two.state), offered(two.engine, TAKE(name))]).toEqual([0, false]);

    const one = game(1);
    pick(one.engine, TAKE(name));
    expect([inPlay(one.state, "inv")!.counters, offered(one.engine, TAKE(name))]).toEqual([3, false]);
    expect(offered(game(0).engine, TAKE(name))).toBe(false);
  });

  it("Powerbase: New York can buy blood with one action and cash 1 with the next", () => {
    const NY = "ability:Powerbase: New York:ny:store:";
    const { state, engine } = board(all(master(2), table("Alice", "ny", "Powerbase: New York", { counters: 0 })));
    pick(engine, `${NY}0`);
    pick(engine, `${NY}1`);
    expect(inPlay(state, "ny")!.counters).toBe(2);
    // 10, less the 1 it cost, and the 1 back.
    expect(seat(state, "Alice").pool).toBe(10);
    expect(offered(engine, NY)).toBe(false);
  });

  it("NEGATIVE SPACE: an offer that costs no action is still once a phase (p. 16)", () => {
    const CHICAGO = "ability:Powerbase: Chicago:pc:store:";
    const { state, engine } = board(all(phase("unlock"), table("Alice", "pc", "Powerbase: Chicago", { counters: 2 })));
    drive(engine, () => offered(engine, CHICAGO));
    pick(engine, `${CHICAGO}0`);
    let again = false;
    drive(engine, () => { again ||= offered(engine, CHICAGO); return at(engine, "Alice", "turn.master")() || minionPhase(engine, "Alice")(); });
    expect([again, inPlay(state, "pc")!.counters]).toEqual([false, 3]);
  });

  it("the bot cashes with every action it has, and stops", () => {
    const { state, engine } = board(all(master(3), table("Alice", "inv", "Ventrue Investment", { counters: 4 })));
    for (let i = 0; i < 3; i++) {
      expect(bot(engine)).toBe(TAKE("Ventrue Investment"));
      pick(engine, bot(engine));
    }
    expect([inPlay(state, "inv")!.counters, actionsLeft(state)]).toEqual([1, 0]);
  });

  it("the bot buys New York's blood once and then cashes it, never with a short pool", () => {
    const NY = "ability:Powerbase: New York:ny:store:";
    const game = (pool: number) =>
      board(all(master(4), table("Alice", "ny", "Powerbase: New York", { counters: 0 }), (s) => { seat(s, "Alice").pool = pool; }));
    const rich = game(20);
    const chosen: string[] = [];
    while (offered(rich.engine, NY)) {
      const id = bot(rich.engine);
      if (!id.startsWith(NY)) break;
      chosen.push(id.slice(NY.length));
      pick(rich.engine, id);
    }
    expect(chosen).toEqual(["0", "1", "1", "1"]);
    const poor = game(3);
    expect(offered(poor.engine, `${NY}0`)).toBe(true);
    expect(bot(poor.engine)).not.toContain(NY);
  });
});

// ---------------------------------------------------------------------------

describe("March Halcyon (200911): no blood hunt for diablerizing him", () => {
  /** V1 diablerizes Bob's T, whom `tweak` can make March. */
  function eat(tweak: Tweak) {
    const { state, engine } = board(all(vamp("T", "Bob", { inTorpor: true, blood: 1, capacity: 1 }), tweak));
    pick(engine, "diablerize:V1:T");
    drive(engine, minionPhase(engine, "Alice"));
    expect(events(state, "DiablerieCommitted")).toHaveLength(1);
    return { state, hunts: events(state, "ReferendumResolved").length };
  }

  it("calls no referendum when March is the victim", () => {
    const { state, hunts } = eat((s) => asVampire(s, "T", MARCH));
    expect(hunts).toBe(0);
    expect(seat(state, "Bob").minions.map((m) => m.id)).not.toContain("T");
    // V1 still has his blood: the rest of the diablerie is as usual (p. 35).
    expect(blood(state, "V1")).toBe(8);
  });

  it("NEGATIVE SPACE: calls one for any other victim, March the diablerist or March elsewhere included", () => {
    expect(eat(() => {}).hunts).toBe(1);
    expect(eat((s) => asVampire(s, "V1", MARCH)).hunts).toBe(1);
    expect(eat((s) => asVampire(s, "M", MARCH)).hunts).toBe(1);
  });
});

// ---------------------------------------------------------------------------

describe("Out of Control (101335): burn a Brujah antitribu below capacity 6", () => {
  const BA = { clan: "Brujah antitribu" as const, sect: "sabbat" as const, capacity: 5 };
  const targets = (engine: VtesEngine): string[] =>
    engine.decision()!.options.flatMap((o) => (o.kind === "playCard" && o.name === OUT ? [String(o.params["target"])] : []));
  const game = (...tweaks: Tweak[]) => board(all(master(2), (s) => give(s, "Alice", OUT, OUT), ...tweaks));

  it("burns any Methuselah's, ready or in torpor, for 2 pool", () => {
    const { state, engine } = game(vamp("A1", "Alice", BA), vamp("B1", "Bob", BA), vamp("C1", "Carol", { ...BA, inTorpor: true }));
    expect(new Set(targets(engine))).toEqual(new Set(["A1", "B1", "C1"]));
    pick(engine, engine.decision()!.options.find((o) => o.kind === "playCard" && o.params["target"] === "C1")!.id);
    drive(engine, at(engine, "Alice", "turn.master"));
    expect(seat(state, "Carol").minions.map((m) => m.id)).toEqual(["N"]);
    expect(seat(state, "Alice").pool).toBe(8);
  });

  it.each<[string, Parameters<typeof makeMinion>[2]]>([
    ["capacity 6", { ...BA, capacity: 6 }],
    ["a plain Brujah", { ...BA, clan: "Brujah" }],
    ["an ally", { ...BA, kind: "ally" }],
  ])("NEGATIVE SPACE: not %s", (_what, over) => {
    expect(targets(game(vamp("B1", "Bob", over)).engine)).toEqual([]);
  });

  it("only one is played in the game, by anybody", () => {
    const { engine } = game(vamp("B1", "Bob", BA), vamp("B2", "Bob", BA), (s) => give(s, "Bob", OUT));
    pick(engine, `play:${OUT}`);
    drive(engine, at(engine, "Alice", "turn.master"));
    // A second action, a second copy, and a second target.
    expect(targets(engine)).toEqual([]);
    drive(engine, at(engine, "Bob", "turn.master"), ["end"]);
    expect(targets(engine)).toEqual([]);
  });

  it("the bot burns its prey's biggest, and never its own", () => {
    const mine = game(vamp("A1", "Alice", BA));
    expect(targets(mine.engine)).toContain("A1");
    expect(bot(mine.engine)).not.toContain(OUT);
    const both = game(vamp("A1", "Alice", BA), vamp("B0", "Bob", { ...BA, capacity: 2 }), vamp("B1", "Bob", BA), vamp("C1", "Carol", BA));
    expect(bot(both.engine)).toMatch(new RegExp(`^play:${OUT}:.*B1`));
  });

  it("the bot no longer burns its own with Toy Chest Test either", () => {
    const { engine } = board(all(master(), (s) => { give(s, "Alice", "Toy Chest Test"); must(s, "V1").sect = "sabbat"; }, vamp("A1", "Alice", { sect: "sabbat", capacity: 3, enteredPlayTurn: 1 })));
    expect(offered(engine, "play:Toy Chest Test")).toBe(true);
    expect(bot(engine)).not.toContain("Toy Chest Test");
  });
});

// ---------------------------------------------------------------------------

describe("Antediluvian Awakening (100073): 1 pool, or a vampire of capacity 4 or more", () => {
  const ASK = `choice:${AWAKENING}:aa:drainOrBurn:`;
  /** Carol's card, at Alice's unlock phase. */
  const game = (...tweaks: Tweak[]) => board(all(phase("unlock"), table("Carol", "aa", AWAKENING), ...tweaks));
  const answers = (engine: VtesEngine): string[] => ids(engine).map((o) => o.slice(ASK.length));

  it("asks the Methuselah whose unlock phase it is, and nobody can decline", () => {
    const { state, engine } = game(vamp("T", "Alice", { capacity: 4, inTorpor: true }), vamp("S", "Alice", { capacity: 3 }));
    expect(engine.decision()!.seat).toBe("Alice");
    // V1 and the one in torpor (p. 33), not the one of capacity 3.
    expect(answers(engine)).toEqual(["pool", "burn:V1", "burn:T"]);
    pick(engine, `${ASK}pool`);
    expect(seat(state, "Alice").pool).toBe(9);
    expect(inPlay(state, "aa")).toBeDefined();
    expect(offered(engine, ASK)).toBe(false);
  });

  it("burns itself with the vampire, for no pool", () => {
    const { state, engine } = game();
    pick(engine, `${ASK}burn:V1`);
    expect(seat(state, "Alice").minions).toEqual([]);
    expect(seat(state, "Alice").pool).toBe(10);
    expect(inPlay(state, "aa")).toBeUndefined();
    expect(seat(state, "Carol").ashHeap!.map((c) => c.name)).toEqual([AWAKENING]);
  });

  it("takes the pool without asking when there is no such vampire, an ally or a rival's included", () => {
    const { state, engine } = game((s) => {
      must(s, "V1").capacity = 3;
      seat(s, "Alice").minions.push(makeAlly("A", "Alice", 5, { capacity: 5 }));
    });
    expect(offered(engine, ASK)).toBe(false);
    expect(seat(state, "Alice").pool).toBe(9);
  });

  it("costs its own controller too, each turn: 'each Methuselah's'", () => {
    const { state, engine } = game();
    // One full round of the table, each asked once.
    const asked: string[] = [];
    drive(engine, () => {
      if (offered(engine, ASK)) asked.push(engine.decision()!.seat);
      return asked.length === 4;
    }, [`${ASK}pool`, "end"]);
    expect(asked).toEqual(["Alice", "Bob", "Carol", "Alice"]);
    expect(state.seats.map((s) => events(state, "PoolBurned").filter((e) => e.seat === s.id).length)).toEqual([1, 1, 1]);
  });

  it("the last pool can be paid, and ousts", () => {
    const { state, engine } = game((s) => { seat(s, "Alice").pool = 1; });
    pick(engine, `${ASK}pool`);
    expect(seat(state, "Alice").ousted).toBe(true);
  });

  it("is a master from hand: it goes in play, unique, for no pool", () => {
    const { state, engine } = board(all(master(), (s) => give(s, "Alice", AWAKENING)));
    pick(engine, `play:${AWAKENING}`);
    drive(engine, () => seat(state, "Alice").permanents.length > 0);
    expect(seat(state, "Alice").pool).toBe(10);
    expect(testRegistry[AWAKENING]!.isUnique).toBe(true);
  });

  it("the bot pays the pool, and gives up its least vampire only when the pool would oust it", () => {
    const more = all(vamp("S", "Alice", { capacity: 4 }), vamp("B", "Alice", { capacity: 9 }));
    expect(bot(game(more).engine)).toBe(`${ASK}pool`);
    expect(bot(game(more, (s) => { seat(s, "Alice").pool = 1; }).engine)).toBe(`${ASK}burn:S`);
  });
});

// ---------------------------------------------------------------------------

describe("Thoughts Betrayed (101976)", () => {
  const PLAY = `play:${BETRAYED}`;
  /** V1 fights Bob's M, holding it at `level`. */
  const fight = (level: "basic" | "superior", ...tweaks: Tweak[]) =>
    intoCombat(all((s) => { must(s, "V1").disciplines = { dom: level }; give(s, "Alice", BETRAYED, BETRAYED); }, ...tweaks));
  const play = (engine: VtesEngine, level: "basic" | "superior") => {
    drive(engine, () => offered(engine, PLAY));
    pick(engine, `${PLAY}:${level}`);
  };
  const strikes = (state: GameState, engine: VtesEngine, who: string): string[] => {
    drive(engine, strikeTime(engine, who));
    expect(combat(state)!.round).toBe(1);
    return ids(engine);
  };

  describe("[dom]: 1 additional damage in the first round", () => {
    it("lands beside the strikes, for 2 blood, and not in the second round", () => {
      const { state, engine } = fight("basic", (s) => { attach(s, "V1", "boots", "Flash", { statics: {} }); s.seats[0]!.hand.push({ id: "p", name: "Dead-End Alley" }); });
      play(engine, "basic");
      drive(engine, combatOver(state), ["play:Dead-End Alley", "press:continue"]);
      expect(events(state, "CombatEnded")[0]!.rounds).toBe(2);
      // Round 1: a hand strike and the card. Round 2: a hand strike.
      expect(taken(state, "M").map(([n]) => n).reduce((a, b) => a + b, 0)).toBe(3);
      expect(taken(state, "V1").map(([n]) => n).reduce((a, b) => a + b, 0)).toBe(2);
      expect(events(state, "BloodBurned").filter((e) => e.minion === "V1")[0]!.amount).toBe(2);
    });

    it("lands at long range, and through a dodge: it's environmental [RTR 19970630]", () => {
      const far = fight("basic", (s) => give(s, "Alice", "Fake Out"));
      play(far.engine, "basic");
      drive(far.engine, combatOver(far.state), ["play:Fake Out"]);
      expect(taken(far.state, "M")).toEqual([[1, false]]);
      const dodge = fight("basic", (s) => give(s, "Bob", "Dodge"));
      play(dodge.engine, "basic");
      drive(dodge.engine, combatOver(dodge.state), ["play:Dodge"]);
      expect(taken(dodge.state, "M")).toEqual([[1, false]]);
    });

    it("NEGATIVE SPACE: a 'combat ends' strike resolves first [RTR 19941109]", () => {
      const { state, engine } = fight("basic", (s) => { must(s, "M").disciplines = { pre: "basic" }; give(s, "Bob", "Majesty"); });
      play(engine, "basic");
      drive(engine, combatOver(state), ["play:Majesty"]);
      expect(taken(state, "M")).toEqual([]);
    });
  });

  it("NEGATIVE SPACE: only before range in the first round, only with Dominate, and only for 2 blood", () => {
    const { state, engine } = fight("basic", (s) => { s.seats[0]!.hand.push({ id: "p", name: "Dead-End Alley" }); });
    const seen = new Set<string>();
    drive(engine, () => {
      if (offered(engine, PLAY)) seen.add(`${combat(state)!.round} ${engine.decision()!.window}`);
      return combatOver(state)();
    }, ["play:Dead-End Alley"]);
    expect(events(state, "CombatEnded")[0]!.rounds).toBe(2);
    expect([...seen]).toEqual(["1 combat.beforeRange"]);
    const never = (tweak: Tweak): boolean => {
      const f = fight("basic", tweak);
      let found = false;
      drive(f.engine, () => { found ||= offered(f.engine, PLAY); return combatOver(f.state)(); });
      return !found;
    };
    expect(never((s) => { must(s, "V1").disciplines = {}; })).toBe(true);
    expect(never((s) => { must(s, "V1").blood = 1; })).toBe(true);
  });

  describe("[DOM]: the opposing minion plays no strike cards this combat", () => {
    const CARDS = ["Dodge", "Majesty", "Aid from Bats", "Blur", "Target Vitals"];
    const armed: Tweak = (s) => {
      must(s, "M").disciplines = { ani: "basic", pre: "basic", cel: "superior", pro: "basic" };
      give(s, "Bob", ...CARDS);
      attach(s, "M", "gun", ".44 Magnum");
    };
    const cardsIn = (o: string[]): string[] => CARDS.filter((c) => o.some((x) => x.startsWith(`play:${c}:`)));

    it("bars strike cards and dodges, and leaves hand strikes, weapons, and aims", () => {
      // The positive control: without it, he can play them all.
      const open = fight("superior", armed);
      expect(cardsIn(strikes(open.state, open.engine, "Bob"))).toEqual(CARDS);
      const { state, engine } = fight("superior", armed);
      play(engine, "superior");
      const o = strikes(state, engine, "Bob");
      expect(cardsIn(o)).toEqual(["Blur", "Target Vitals"]);
      // "Cards that merely provide the ability to strike" [ANK 20210928-2].
      expect(o).toContain("strike:hand");
      expect(o).toContain("ability:.44 Magnum:gun:strike");
    });

    it("bars one played for its maneuver in the range step [ANK 20210928-2]", () => {
      const bats = (engine: VtesEngine, state: GameState): boolean => {
        let found = false;
        drive(engine, () => {
          found ||= engine.decision()!.seat === "Bob" && engine.decision()!.window === "combat.range" && offered(engine, "play:Aid from Bats");
          return strikeTime(engine, "Bob")() || combatOver(state)();
        });
        return found;
      };
      const open = fight("superior", armed);
      expect(bats(open.engine, open.state)).toBe(true);
      const { state, engine } = fight("superior", armed);
      play(engine, "superior");
      expect(bats(engine, state)).toBe(false);
    });

    it("leaves an additional strike, which is made with his hands or his weapon", () => {
      const { state, engine } = fight("superior", armed);
      play(engine, "superior");
      let blur = false;
      drive(engine, () => { blur ||= offered(engine, "play:Blur"); return combatOver(state)(); }, ["play:Blur", "strike:hand"]);
      expect(blur).toBe(true);
      expect(taken(state, "V1").length).toBeGreaterThan(1);
    });

    it("lasts for the combat, and only for the opposing minion", () => {
      const { state, engine } = fight("superior", armed, (s) => { s.seats[0]!.hand.push({ id: "p", name: "Dead-End Alley" }); give(s, "Alice", "Dodge"); });
      play(engine, "superior");
      const mine = strikes(state, engine, "Alice");
      expect(mine.some((x) => x.startsWith("play:Dodge"))).toBe(true);
      drive(engine, () => combat(state)?.round === 2 && strikeTime(engine, "Bob")(), ["play:Dead-End Alley", "strike:hand"]);
      expect(cardsIn(ids(engine))).toEqual(["Blur", "Target Vitals"]);
    });

    it("bars an ally that plays cards as a vampire", () => {
      const ally: Tweak = all(armed, (s) => {
        Object.assign(must(s, "M"), { kind: "ally", clan: null, disciplines: {}, playsAsVampire: { ani: "basic", pre: "basic" } });
      });
      const open = fight("superior", ally);
      expect(cardsIn(strikes(open.state, open.engine, "Bob"))).toEqual(expect.arrayContaining(["Dodge", "Aid from Bats"]));
      const { state, engine } = fight("superior", ally);
      play(engine, "superior");
      expect(cardsIn(strikes(state, engine, "Bob"))).toEqual(["Target Vitals"]);
    });

    it("bars a stored strike card, played as if from the hand", () => {
      const stored: Tweak = all(armed, (s) => {
        must(s, "M").clan = "Gangrel";
        attach(s, "M", "gift", "Gift of Proteus", { stored: [{ id: "cobra", name: "Form of the Cobra" }] });
      });
      const cobra = (o: string[]): boolean => o.some((x) => x.startsWith("play:Form of the Cobra"));
      const open = fight("superior", stored);
      expect(cobra(strikes(open.state, open.engine, "Bob"))).toBe(true);
      const { state, engine } = fight("superior", stored);
      play(engine, "superior");
      expect(cobra(strikes(state, engine, "Bob"))).toBe(false);
    });

    it("bars a strike card played by hand, and not one with an additional strike", () => {
      const def = (name: string, strike: boolean): HandCardDef => ({
        name, types: ["Combat"], poolCost: 0, bloodCost: 0, requiresClans: [], requiresSects: [], requiresTitles: [], requiresTitled: false, text: "",
        modes: [{ level: "basic", disciplines: [], directed: false, bleed: false, combat: { window: "chooseStrike", ...(strike ? { strike: true as const } : {}) } }],
      });
      const seen = (barred: boolean): string[] => {
        const { state } = board((s) => {
          must(s, "V1").disciplines = { dom: "superior" };
          give(s, "Alice", BETRAYED);
          s.handPlay = { cards: { HandStrike: def("HandStrike", true), HandMore: def("HandMore", false) } };
          give(s, "Bob", "HandStrike", "HandMore");
        });
        const engine = new VtesEngine(state, registryFor(state, testRegistry));
        pick(engine, "bleed:V1");
        drive(engine, () => combat(state) !== undefined, ["block:M"]);
        if (barred) play(engine, "superior");
        const found = new Set<string>();
        drive(engine, () => {
          for (const c of ["HandStrike", "HandMore"]) if (combat(state) && offered(engine, `play:${c}`)) found.add(c);
          return combatOver(state)();
        }, ["strike:hand"]);
        return [...found];
      };
      expect(seen(false)).toEqual(expect.arrayContaining(["HandStrike", "HandMore"]));
      expect(seen(true)).toEqual(["HandMore"]);
    });

    it("Groundfighting can cancel it, and can't cancel [dom] [LSJ 20050224-2]", () => {
      const asked = (level: "basic" | "superior") => {
        const { state, engine } = fight(level, armed, (s) => { must(s, "M").sect = "anarch"; give(s, "Bob", "Groundfighting"); });
        play(engine, level);
        // Bob's own turn in the as-played window.
        drive(engine, () => engine.decision()!.seat === "Bob");
        return { state, engine, can: ids(engine).filter((x) => x.startsWith("play:Groundfighting") && x.includes("cancel")) };
      };
      expect(asked("basic").can).toEqual([]);
      const { state, engine, can } = asked("superior");
      expect(can).toHaveLength(1);
      pick(engine, can[0]!);
      expect(cardsIn(strikes(state, engine, "Bob"))).toContain("Dodge");
    });
  });

  it("[DOM] isn't a frenzy, so Tranquility Shield cancels Drawing Out the Beast and not it", () => {
    const { state, engine } = fight("superior", (s) => {
      Object.assign(must(s, "V1").disciplines, { ani: "basic" });
      give(s, "Alice", "Drawing Out the Beast");
      Object.assign(must(s, "M"), { clan: "Salubri", disciplines: { for: "basic" } });
      give(s, "Bob", "Tranquility Shield", "Dodge");
    });
    play(engine, "superior");
    drive(engine, () => offered(engine, "play:Drawing Out the Beast"));
    pick(engine, "play:Drawing Out the Beast");
    drive(engine, () => offered(engine, "play:Tranquility Shield"));
    expect(combat(state)!.restrict.opposing).toMatchObject({ equipment: true, strikeCards: true });
    pick(engine, "play:Tranquility Shield");
    const o = strikes(state, engine, "Bob");
    expect(combat(state)!.restrict.opposing.equipment).toBe(false);
    expect(o.some((x) => x.startsWith("play:Dodge"))).toBe(false);
  });

  it("the bot plays either level", () => {
    const { engine } = fight("superior");
    drive(engine, () => offered(engine, PLAY));
    for (const level of ["basic", "superior"]) expect(score(engine, `${PLAY}:${level}`), level).toBeGreaterThan(score(engine, "pass"));
  });
});

// ---------------------------------------------------------------------------

describe("Dominique (200357): a vandal counter on a location", () => {
  const ACT = `act:${DOMINIQUE}:V1:granted:V1:counter:`;
  // The Barrens' handler gives its tag as it enters play.
  const free = table("Bob", "free", "The Barrens", { tags: ["location"] });
  const two = table("Bob", "two", "Arcane Library");
  const game = (...tweaks: Tweak[]) => board(all((s) => asVampire(s, "V1", DOMINIQUE), ...tweaks));
  const vandal = (s: GameState, id: string): number => inPlay(s, id)?.namedCounters?.["vandal"] ?? 0;
  const targets = (engine: VtesEngine): string[] => ids(engine).filter((o) => o.startsWith(ACT)).map((o) => o.slice(ACT.length));
  /** The action succeeds, and Alice is asked again. */
  const act = (engine: VtesEngine, id: string) => {
    pick(engine, ACT + id);
    drive(engine, minionPhase(engine, "Alice"));
  };

  it("burns a location with no cost at once, as a directed action with no stealth", () => {
    const { state, engine } = game(free);
    pick(engine, ACT);
    expect(events(state, "ActionAnnounced")[0]).toMatchObject({ target: "Bob", directed: true });
    drive(engine, () => viewFor(state, "Alice").action !== undefined);
    expect(viewFor(state, "Alice").action!.stealth).toBe(0);
    drive(engine, minionPhase(engine, "Alice"));
    expect(inPlay(state, "free")).toBeUndefined();
    expect(events(state, "PermanentCountersChanged")).toEqual([expect.objectContaining({ cardId: "free", kind: "vandal", delta: 1 })]);
  });

  it("needs as many as the location's cost, in pool or in blood [LSJ 20001118]", () => {
    for (const name of ["Arcane Library", "Local 1111"]) {
      const { state, engine } = game(table("Bob", "two", name));
      const h = testRegistry[name]!;
      expect((h.poolCost ?? 0) + (h.bloodCost ?? 0), name).toBe(2);
      act(engine, "two");
      expect([inPlay(state, "two") !== undefined, vandal(state, "two")], name).toEqual([true, 1]);
      // Her next turn.
      drive(engine, () => minionPhase(engine, "Alice")() && offered(engine, ACT), ["end"]);
      act(engine, "two");
      expect(inPlay(state, "two"), name).toBeUndefined();
    }
  });

  it("the counters stay when she leaves play, and the location's own counters neither count nor change", () => {
    const { state, engine } = game(table("Bob", "ny", "Powerbase: Washington, D.C.", { counters: 4 }), table("Bob", "two", "Arcane Library", { counters: 5 }));
    act(engine, "two");
    expect(inPlay(state, "two")).toMatchObject({ counters: 5, namedCounters: { vandal: 1 } });
    seat(state, "Alice").minions = [];
    expect(vandal(state, "two")).toBe(1);
  });

  it("can name a location on a minion", () => {
    const { state, engine } = game((s) => { attach(s, "N", "haven", "Palatial Estate"); });
    expect(targets(engine)).toEqual(["haven"]);
    act(engine, "haven");
    expect(vandal(state, "haven")).toBe(1);
  });

  it("NEGATIVE SPACE: not her controller's own, not a card that is no location, and nothing when blocked", () => {
    const { engine } = game(table("Alice", "mine", "The Barrens", { tags: ["location"] }), table("Bob", "inv", "Short-Term Investment", { counters: 3 }));
    expect(targets(engine)).toEqual([]);
    const { state, engine: e } = game(free);
    pick(e, ACT);
    drive(e, minionPhase(e, "Alice"), ["block:M"]);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect([inPlay(state, "free") !== undefined, vandal(state, "free")]).toEqual([true, 0]);
  });

  it("only she can do it", () => {
    const { engine } = board(all(free, vamp("X", "Alice")));
    expect(ids(engine).some((o) => o.includes("vandal") || o.includes(":counter:"))).toBe(false);
  });

  it("the bot values the burn, and less a location that needs more", () => {
    const { engine } = game(free, two);
    expect(score(engine, `${ACT}free`)).toBeGreaterThan(score(engine, `${ACT}two`));
    expect(score(engine, `${ACT}two`)).toBeGreaterThan(score(engine, "end"));
  });
});
