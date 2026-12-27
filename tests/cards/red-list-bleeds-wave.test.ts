/**
 * Bundle J, wave J3 (docs/red-list-design.md §1, §8): bleeds, rushes, and
 * merged vampires. Lucinde, Alastor (200873), Antara (200108), Count Germaine
 * (200292) and his advanced card (200293), and Marcus Vitel (200915) and his
 * advanced card (200916).
 *
 * In every fixture it is Alice's turn; her prey is Bob (W and M), and Carol
 * (N) is Bob's prey. V1 and M have capacity 8, and W and N have 5.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import {
  VtesEngine as Engine, currentIntercept, currentStealth, effectiveTitle, isRedList, prospectiveBleed,
} from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, events, give, ids, intoCombat, must, offered, pick, seat,
  strikeTime, taken,
} from "./block-combat.ts";

type Tweak = (s: GameState) => void;
const LUCINDE = "Lucinde, Alastor (G3)";
const ANTARA = "Antara (G4)";
const GERMAINE = "Count Germaine (G4)";
const GERMAINE_ADV = "Count Germaine (G4 ADV)";
const MARCUS = "Marcus Vitel (G3)";
const MARCUS_ADV = "Marcus Vitel (G3 ADV)";
/** An event that isn't a Gehenna one. */
const OTHER_EVENT = "NRA PAC";

const PRINTED: Record<string, Partial<MinionState>> = {
  [LUCINDE]: { clan: "Ventrue", sect: "camarilla", title: "justicar", capacity: 10 },
  [ANTARA]: { clan: "Banu Haqim", sect: "independent", capacity: 8 },
  [GERMAINE]: { clan: "Brujah", sect: "camarilla", capacity: 8 },
  [GERMAINE_ADV]: { clan: "Brujah", sect: "independent", capacity: 8 },
  [MARCUS]: { clan: "Ventrue", sect: "camarilla", title: "prince", titleCity: "Washington, D.C.", capacity: 10 },
  [MARCUS_ADV]: { clan: "Lasombra", sect: "sabbat", capacity: 10 },
};
/** `minion` is this vampire, with its printed traits and text. */
const plays =
  (minion: string, name: string): Tweak =>
  (s) => {
    asVampire(s, minion, name);
    Object.assign(must(s, minion), { name, ...PRINTED[name] });
  };
const all =
  (...tweaks: Tweak[]): Tweak =>
  (s) => tweaks.forEach((t) => t(s));
const idle = (s: GameState) => (): boolean => s.frames.length === 1;
const action = (s: GameState) => {
  const f = s.frames.find((x) => x.kind === "action");
  return f?.kind === "action" ? f : undefined;
};
const rushTargets = (engine: VtesEngine, name: string, card = "V1"): string[] =>
  ids(engine)
    .filter((o) => o.startsWith(`act:${name}:${card}:`))
    .map((o) => o.split(":").at(-1)!)
    .sort();
const bleeds = (s: GameState, minion: string, target = "Bob"): number => prospectiveBleed(s, must(s, minion), target);
const scores = (state: GameState, engine: VtesEngine, id: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(id));
  if (!o) throw new Error(`no ${id} in ${ids(engine).join(", ")}`);
  return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(state, dp.seat));
};

/** Alice merges V1, whose card is `base`, with `advanced` in her influence
 *  phase, and is back in her minion phase with V1 unlocked. */
function merged(base: string, advanced: string, tweak: Tweak = () => {}): { state: GameState; engine: VtesEngine } {
  const { state, engine } = board((s) => {
    const tf = s.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    Object.assign(tf, { phase: "influence", transfersLeft: 4, turnNumber: 5 });
    seat(s, "Alice").pool = 20;
    plays("V1", base)(s);
    seat(s, "Alice").minions.push(makeMinion("adv", "Alice", { blood: 0 }));
    plays("adv", advanced)(s);
    seat(s, "Alice").uncontrolled.push({ card: seat(s, "Alice").minions.pop()!, counters: 0 });
    tweak(s);
  });
  runTrace(engine, [["Alice", "inf:merge:adv"]]);
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture");
  tf.phase = "minion";
  return { state, engine: new Engine(state, testRegistry) };
}

// ---------------------------------------------------------------------------

describe("Lucinde, Alastor (200873)", () => {
  const hers = (tweak: Tweak = () => {}) => board(all(plays("V1", LUCINDE), tweak));

  it("rushes any ready non-Camarilla vampire of another Methuselah, and nothing else", () => {
    const { engine } = hers((s) => {
      must(s, "W").sect = "camarilla";
      must(s, "M").sect = "sabbat";
      must(s, "N").sect = "independent";
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2), makeMinion("T", "Bob", { sect: "sabbat", inTorpor: true }));
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { sect: "sabbat" }));
    });
    expect(rushTargets(engine, LUCINDE)).toEqual(["M", "N"]);
  });

  it("is directed, and starts the combat", () => {
    const { state, engine } = hers();
    pick(engine, `act:${LUCINDE}:V1:W`);
    expect(action(state)).toMatchObject({ directed: true, target: "Bob", targetMinion: "W" });
    drive(engine, () => combat(state) !== undefined);
    expect(combat(state)).toMatchObject({ acting: "V1", opposing: "W" });
  });

  it("fizzles when the target is Camarilla before it resolves", () => {
    const { state, engine } = hers();
    pick(engine, `act:${LUCINDE}:V1:W`);
    must(state, "W").sect = "camarilla";
    drive(engine, idle(state));
    expect(events(state, "CombatBegan")).toEqual([]);
  });

  /** Alice's unlock phase: her Edge has paid its pool already. */
  const unlock = (tweak: Tweak = () => {}) =>
    hers((s) => {
      Object.assign(s.frames[0]!, { phase: "unlock", unlockAbilitiesDone: false });
      s.edge = "Alice";
      tweak(s);
    });
  const EDGE = `ability:${LUCINDE}:V1:edgeBlood`;

  it("burns the Edge for 1 blood in her controller's unlock phase, in torpor too", () => {
    for (const inTorpor of [false, true]) {
      const { state, engine } = unlock((s) => (must(s, "V1").inTorpor = inTorpor));
      expect(engine.decision()!.seat).toBe("Alice");
      pick(engine, EDGE);
      expect(blood(state, "V1")).toBe(8);
      expect(state.edge).toBeNull();
      expect(offered(engine, EDGE)).toBe(false);
    }
  });

  it.each<[string, Tweak]>([
    ["at full blood", (s) => (must(s, "V1").blood = 10)],
    ["without the Edge", (s) => (s.edge = "Bob")],
    ["in the minion phase", (s) => Object.assign(s.frames[0]!, { phase: "minion" })],
  ])("NEGATIVE: not %s", (_, tweak) => {
    expect(offered(unlock(tweak).engine, EDGE)).toBe(false);
  });

  it("a bot burns it only when she's nearly empty", () => {
    const low = unlock((s) => (must(s, "V1").blood = 1));
    expect(scores(low.state, low.engine, EDGE)).toBeGreaterThan(scores(low.state, low.engine, "pass"));
    const fed = unlock();
    expect(scores(fed.state, fed.engine, EDGE)).toBeLessThan(scores(fed.state, fed.engine, "pass"));
  });
});

// ---------------------------------------------------------------------------

describe("Antara (200108)", () => {
  it.each<[string, Partial<MinionState>, number]>([
    ["a Sabbat vampire", { sect: "sabbat" }, 1],
    ["a Camarilla vampire", { sect: "camarilla" }, 0],
    ["a Sabbat ally", { sect: "sabbat", kind: "ally" }, 0],
  ])("intercept against %s: +%s", (_, acting, n) => {
    const { state, engine } = board(all(plays("M", ANTARA), (s) => Object.assign(must(s, "V1"), acting)));
    pick(engine, "bleed:V1");
    expect(currentIntercept(state, action(state)!.actionId, "M")).toBe(n);
    expect(currentIntercept(state, action(state)!.actionId, "W")).toBe(0);
  });

  /** Alice's discard phase, with Thirst in hand; M is Antara. */
  const gehenna = (tweak: Tweak = () => {}, card = "Thirst") =>
    board(all(plays("M", ANTARA), (s) => {
      Object.assign(s.frames[0]!, { phase: "discard", discardActionsLeft: 1 });
      give(s, "Alice", card);
      tweak(s);
    }));

  it("burns 1 blood after another Methuselah plays a Gehenna event, in torpor too", () => {
    for (const inTorpor of [false, true]) {
      const { state, engine } = gehenna((s) => (must(s, "M").inTorpor = inTorpor));
      pick(engine, "play:Thirst");
      expect(blood(state, "M")).toBe(6);
      expect(blood(state, "W")).toBe(3);
    }
  });

  it("burns 1 for each one played", () => {
    const { state, engine } = gehenna((s) => {
      give(s, "Alice", "Blood Trade");
      Object.assign(s.frames[0]!, { discardActionsLeft: 2 });
    });
    pick(engine, "play:Thirst");
    drive(engine, can(engine, "play:Blood Trade"));
    pick(engine, "play:Blood Trade");
    expect(events(state, "BloodBurned")).toEqual([
      { type: "BloodBurned", minion: "M", amount: 1 },
      { type: "BloodBurned", minion: "M", amount: 1 },
    ]);
  });

  it("a canceled event was still played (\"Cancel a card\"), so it counts", () => {
    const { state, engine } = gehenna((s) => give(s, "Carol", "Emergency Preparations"));
    pick(engine, "play:Thirst");
    drive(engine, can(engine, "play:Emergency Preparations"));
    pick(engine, "play:Emergency Preparations");
    drive(engine, () => state.frames.every((f) => f.kind !== "cardPlay"));
    expect(seat(state, "Alice").permanents).toEqual([]);
    expect(blood(state, "M")).toBe(6);
  });

  it("NEGATIVE: burns nothing at 0 blood, and nothing for an event that isn't a Gehenna one", () => {
    const empty = gehenna((s) => (must(s, "M").blood = 0));
    pick(empty.engine, "play:Thirst");
    expect(events(empty.state, "BloodBurned")).toEqual([]);
    const other = gehenna(() => {}, OTHER_EVENT);
    pick(other.engine, `play:${OTHER_EVENT}`);
    drive(other.engine, () => other.state.frames.every((f) => f.kind !== "cardPlay"));
    expect(seat(other.state, "Alice").permanents.map((p) => p.card.name)).toEqual([OTHER_EVENT]);
    expect(events(other.state, "BloodBurned")).toEqual([]);
  });

  it("is blood cursed: never offered a diablerie", () => {
    const down: Tweak = (s) => (must(s, "W").inTorpor = true);
    expect(offered(board(down).engine, "diablerize:V1:W")).toBe(true);
    expect(offered(board(all(plays("V1", ANTARA), down)).engine, "diablerize:V1:W")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Count Germaine (200292)", () => {
  it("rushes any Toreador of another Methuselah, and nobody else", () => {
    const { engine } = board(all(plays("V1", GERMAINE), (s) => {
      must(s, "W").clan = "Toreador";
      must(s, "M").clan = "Toreador antitribu";
      must(s, "N").clan = "Toreador";
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Toreador" }));
    }));
    expect(rushTargets(engine, GERMAINE)).toEqual(["N", "W"]);
  });

  /** V1 fights M. `who` is Germaine, and the other one carries the cards. */
  const armed = (who: "V1" | "M" | null, cards: string[], tweak: Tweak = () => {}) => {
    const foe = who === "M" ? "V1" : "M";
    const made = intoCombat(all(who ? plays(who, GERMAINE) : () => {}, (s) => {
      cards.forEach((c, i) => attach(s, foe, `e${i}`, c));
      // Trap keeps the combat going.
      give(s, "Alice", "Trap");
      tweak(s);
    }));
    pick(made.engine, "play:Trap");
    return { ...made, seatId: foe === "V1" ? "Alice" : "Bob", foe };
  };
  /** Every option that `who` is given while this combat lasts, in rounds 1
   *  and 2. */
  const everything = (made: { state: GameState; engine: VtesEngine }, who: string): Set<string> => {
    const seen = new Set<string>();
    drive(made.engine, () => {
      const over = (combat(made.state)?.round ?? 3) > 2;
      if (!over && made.engine.decision()?.seat === who) for (const o of ids(made.engine)) seen.add(o);
      return over;
    });
    return seen;
  };

  // Every way a weapon has of being used: a gun's maneuver and strike, a
  // press credit, a prevention, a mandatory press, an additional strike, a
  // weapon that isn't equipment, and the one bespoke weapon.
  const WEAPONS: Array<[string, RegExp]> = [
    [".44 Magnum", /ability:\.44 Magnum:e0:(maneuver|strike)/],
    ["Sniper Rifle", /ability:Sniper Rifle/],
    ["Saturday-Night Special", /ability:Saturday-Night Special:e0:(maneuver|strike)/],
    ["Righteous Blade", /ability:Righteous Blade|press:continue/],
    ["Talbot's Chainsaw", /ability:Talbot's Chainsaw|press:continue/],
    ["Zip Gun", /ability:Zip Gun/],
    ["Weighted Walking Stick", /ability:Weighted Walking Stick/],
  ];
  describe.each(["V1", "M"] as const)("as %s", (who) => {
    it.each(WEAPONS)("his opponent can't use %s, and against anyone else can", (card, use) => {
      const over = card === "Weighted Walking Stick" ? (s: GameState) => {
        for (const m of [must(s, "V1"), must(s, "M")]) for (const p of m.attached) if (p.card.name === card) p.counters = 3;
      } : undefined;
      // Trap's press to continue is spent for the round, so `press:continue`
      // from anything else is the weapon's.
      const trapless = (r: ReturnType<typeof armed>): string[] =>
        [...everything(r, r.seatId)].filter((o) => use.test(o));
      const barred = armed(who, [card], over);
      const free = armed(null, [card], over);
      expect(trapless(barred)).toEqual([]);
      if (who === "M") return; // V1 carries it there: the control is the other side's
      expect(trapless(free)).not.toEqual([]);
    });
  });

  it("other equipment still works, and so do hands", () => {
    const made = armed("V1", ["Kevlar Vest", "IR Goggles", ".44 Magnum"]);
    const seen = [...everything(made, "Bob")];
    expect(seen.some((o) => o.startsWith("ability:Kevlar Vest"))).toBe(true);
    expect(seen).toContain("maneuver:credit");
    expect(seen).toContain("strike:hand");
    expect(taken(made.state, "V1").length).toBeGreaterThan(0);
  });

  it("a card can't strike with the weapon either, and can still make a hand strike", () => {
    const strength: Tweak = (s) => {
      must(s, "M").disciplines = { pot: "basic" };
      give(s, "Bob", "Undead Strength");
    };
    const options = (who: "V1" | null): string[] => {
      const { engine } = armed(who, ["Bang Nakh — Tiger's Claws"], strength);
      drive(engine, strikeTime(engine, "Bob"));
      return ids(engine).filter((o) => o.startsWith("play:Undead Strength"));
    };
    expect(options(null)).toHaveLength(2);
    expect(options("V1")).toHaveLength(1);
    expect(options("V1")[0]).not.toContain("e0");
  });

  it("his own weapon works, and a Meat Hook can still be destroyed: that isn't using it", () => {
    const own = armed("V1", [], (s) => void attach(s, "V1", "gun", ".44 Magnum"));
    drive(own.engine, strikeTime(own.engine, "Alice"));
    expect(offered(own.engine, "ability:.44 Magnum:gun:strike")).toBe(true);
    const hook = armed("V1", ["Meat Hook"], (s) => (must(s, "V1").disciplines = { pot: "basic" }));
    drive(hook.engine, strikeTime(hook.engine, "Alice"));
    expect(offered(hook.engine, "ability:Meat Hook:e0:destroy:V1")).toBe(true);
    drive(hook.engine, strikeTime(hook.engine, "Bob"));
    expect(offered(hook.engine, "ability:Meat Hook:e0:strike")).toBe(false);
  });

  it("the weapon isn't lost: nothing is left on it, and it works in the next combat", () => {
    const { state, engine } = intoCombat(all(plays("V1", GERMAINE), (s) => {
      attach(s, "M", "saw", "Talbot's Chainsaw");
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
    }));
    expect(JSON.stringify(state)).toContain(`"withheld"`);
    drive(engine, combatOver(state));
    expect(JSON.stringify(state)).not.toContain(`"withheld"`);
    drive(engine, idle(state));
    Object.assign(must(state, "M"), { locked: false, inTorpor: false, blood: 7 });
    pick(engine, "bleed:V2");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, strikeTime(engine, "Bob"));
    expect(offered(engine, "ability:Talbot's Chainsaw:saw:strike")).toBe(true);
  });

  it("a weapon's credit and another card's are counted apart", () => {
    const { state, engine } = armed("V1", ["Righteous Blade", "Hawg"]);
    expect(combat(state)!.equipmentCredits!.opposing).toEqual({ pressesContinueOnly: 1, pressesCombat: 1 });
    expect(combat(state)!.weaponCredits!.opposing).toEqual({ pressesContinueOnly: 1 });
    void engine;
  });
});

describe("Count Germaine ADV (200293)", () => {
  const his = (tweak: Tweak = () => {}) => board(all(plays("V1", GERMAINE_ADV), tweak)).state;

  it.each<[string, Partial<MinionState>, number]>([
    ["a justicar", { sect: "camarilla", title: "justicar" }, 3],
    ["an archbishop", { sect: "sabbat", title: "archbishop" }, 3],
    ["a titled vampire in torpor", { sect: "camarilla", title: "prince", inTorpor: true }, 3],
    ["an untitled Camarilla vampire", { sect: "camarilla" }, 1],
    ["a baron", { sect: "anarch", title: "baron" }, 1],
    ["an Independent with 2 votes", { sect: "independent", title: "votes2" }, 1],
    ["a prince who is Independent now, so his title is dormant", { sect: "independent", title: "prince" }, 1],
    ["a prince who is Sabbat now", { sect: "sabbat", title: "prince" }, 1],
  ])("against %s, he bleeds for the right amount", (_, m, n) => {
    const state = his((s) => Object.assign(must(s, "W"), m));
    expect(bleeds(state, "V1")).toBe(n);
    // It's the target's vampires that count, and nobody else's.
    expect(bleeds(state, "V1", "Carol")).toBe(1);
  });

  it("is Red List, and isn't barred from anything by it", () => {
    expect(isRedList(must(his(), "V1"))).toBe(true);
  });

  const pressing = (state: GameState, engine: VtesEngine): boolean => {
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state)?.step === "press" && engine.decision()?.seat === "Alice", ["block:M"]);
    return offered(engine, "press:continue");
  };

  it("has the press only when he's merged, one each combat; then he's an Anarch", () => {
    const alone = board(plays("V1", GERMAINE_ADV));
    expect(pressing(alone.state, alone.engine)).toBe(false);

    const { state, engine } = merged(GERMAINE, GERMAINE_ADV);
    expect(must(state, "V1")).toMatchObject({ name: GERMAINE_ADV, sect: "anarch", clan: "Brujah" });
    expect(isRedList(must(state, "V1"))).toBe(true);
    expect(pressing(state, engine)).toBe(true);
    pick(engine, "press:continue");
    drive(engine, () => combat(state)?.round === 2 && combat(state)?.step === "press" && engine.decision()?.seat === "Alice");
    expect(offered(engine, "press:continue")).toBe(false);
  });

  it("merged, the base card's text stays: the weapon bar and the rush", () => {
    const { state, engine } = merged(GERMAINE, GERMAINE_ADV, (s) => {
      attach(s, "M", "gun", ".44 Magnum");
      must(s, "W").clan = "Toreador";
    });
    expect(rushTargets(engine, GERMAINE)).toEqual(["W"]);
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, strikeTime(engine, "Bob"));
    expect(offered(engine, "ability:.44 Magnum")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

/** Bob has a ready Camarilla vampire, and Alice has S (Sabbat) and C
 *  (Camarilla). */
const court: Tweak = (s) => {
  must(s, "W").sect = "camarilla";
  seat(s, "Alice").minions.push(
    makeMinion("S", "Alice", { sect: "sabbat" }),
    makeMinion("C", "Alice", { sect: "camarilla" }),
  );
  must(s, "M").sect = "sabbat";
};

describe("Marcus Vitel (200915)", () => {
  const his = (tweak: Tweak = () => {}) => board(all(plays("V1", MARCUS), court, tweak));

  it("while he's ready and a prince, your Sabbat vampires get +1 bleed against a ready Camarilla vampire's controller", () => {
    const { state } = his();
    expect(bleeds(state, "S")).toBe(2);
    // Not a Camarilla vampire, himself, a rival's, or a Methuselah without one.
    expect(bleeds(state, "C")).toBe(1);
    expect(bleeds(state, "V1")).toBe(1);
    expect(bleeds(state, "S", "Carol")).toBe(1);
    must(state, "N").sect = "camarilla";
    expect(bleeds(state, "M", "Carol")).toBe(1);
    expect(bleeds(state, "S", "Carol")).toBe(2);
  });

  it.each<[string, Tweak]>([
    ["he's in torpor", (s) => (must(s, "V1").inTorpor = true)],
    ["he's on his way to torpor", (s) => (must(s, "V1").torporPending = { other: null })],
    ["he isn't a prince", (s) => (must(s, "V1").title = "justicar")],
    ["his title is dormant", (s) => (must(s, "V1").sect = "sabbat")],
    ["his title is contested", (s) => {
      const v = must(s, "V1");
      v.titleContest = { title: "prince", city: "Washington, D.C." };
      v.title = null;
    }],
    ["the only Camarilla vampire is in torpor", (s) => (must(s, "W").inTorpor = true)],
    ["the only Camarilla minion is an ally", (s) => (must(s, "W").kind = "ally")],
    ["he's burned", (s) => (seat(s, "Alice").minions = seat(s, "Alice").minions.filter((m) => m.id !== "V1"))],
  ])("NEGATIVE: not when %s", (_, tweak) => {
    expect(bleeds(his(tweak).state, "S")).toBe(1);
  });

  /** Two retainers of Bob's, one of Carol's, and one of Alice's. */
  const retainers: Tweak = (s) => {
    const employ = (m: string, id: string): void =>
      void attach(s, m, id, "Raven Spy", { life: 1, tags: ["retainer", "animal"] });
    employ("W", "r-W");
    employ("M", "r-M");
    employ("N", "r-N");
    employ("S", "r-S");
    attach(s, "M", "gun", ".44 Magnum");
    attach(s, "W", "sh", "Secure Haven", { controller: "Bob" });
  };
  const BURN = `act:${MARCUS}:V1:granted:V1:burn:`;

  it("burns another Methuselah's retainer as a +1 stealth directed action, and no other card", () => {
    const { state, engine } = his(retainers);
    // Secure Haven protects its vampire, and the target is the retainer.
    expect(ids(engine).filter((o) => o.startsWith(BURN)).map((o) => o.slice(BURN.length)).sort()).toEqual(["r-M", "r-N", "r-W"]);
    pick(engine, `${BURN}r-M`);
    expect(action(state)).toMatchObject({ directed: true, target: "Bob" });
    expect(currentStealth(state, action(state)!.actionId)).toBe(1);
    drive(engine, idle(state));
    expect(must(state, "M").attached.map((p) => p.card.id)).toEqual(["gun"]);
  });

  it("a bot burns the retainer of its prey's strongest minion first", () => {
    const { state, engine } = his(all(retainers, (s) => (must(s, "M").strength = 3)));
    expect(scores(state, engine, `${BURN}r-M`)).toBeGreaterThan(scores(state, engine, `${BURN}r-W`));
    expect(scores(state, engine, `${BURN}r-W`)).toBeGreaterThan(scores(state, engine, `${BURN}r-N`));
  });
});

describe("Marcus Vitel ADV (200916)", () => {
  it("any Brujah can rush him, as an action that requires a Brujah, and no other clan", () => {
    const { state, engine } = board(all(plays("M", MARCUS_ADV), (s) => {
      must(s, "V1").clan = "Brujah";
      seat(s, "Alice").minions.push(
        makeMinion("V2", "Alice", { clan: "Brujah antitribu" }),
        makeMinion("V3", "Alice", { clan: "Brujah", locked: true }),
        makeAlly("AL", "Alice", 2),
      );
    }));
    const rushes = ids(engine).filter((o) => o.startsWith(`act:${MARCUS_ADV}`));
    expect(rushes).toHaveLength(1);
    expect(rushes[0]).toContain("V1");
    pick(engine, rushes[0]!);
    expect(action(state)).toMatchObject({ directed: true, target: "Bob", targetMinion: "M", grantRequires: { clans: ["Brujah"] } });
    drive(engine, () => combat(state) !== undefined);
    expect(combat(state)).toMatchObject({ acting: "V1", opposing: "M" });
  });

  it("NEGATIVE: unmerged, he gives nobody a bleed", () => {
    const { state } = board(all(plays("V1", MARCUS_ADV), court));
    expect(bleeds(state, "S")).toBe(1);
    expect(bleeds(state, "V1")).toBe(1);
  });

  it("merged, he's Sabbat with a dormant title, so exactly one of the two auras is on", () => {
    const { state } = merged(MARCUS, MARCUS_ADV, court);
    const v = must(state, "V1");
    expect(v).toMatchObject({ name: MARCUS_ADV, clan: "Lasombra", sect: "sabbat" });
    expect(effectiveTitle(v)).toBeNull();
    expect(bleeds(state, "S")).toBe(2);
    expect(bleeds(state, "V1")).toBe(2);
    expect(bleeds(state, "C")).toBe(1);
    // Camarilla again, he's a prince again, and the other one is on.
    v.sect = "camarilla";
    expect(effectiveTitle(v)).toBe("prince");
    expect(bleeds(state, "S")).toBe(2);
    expect(bleeds(state, "V1")).toBe(1);
    // An Anarch is neither.
    v.sect = "anarch";
    expect(bleeds(state, "S")).toBe(1);
    v.sect = "sabbat";
    v.inTorpor = true;
    expect(bleeds(state, "S")).toBe(1);
  });

  it("an Anarch Marcus changes sect as he's merged [ANK 20180524]", () => {
    const { state } = merged(MARCUS, MARCUS_ADV, (s) => (must(s, "V1").sect = "anarch"));
    expect(must(state, "V1").sect).toBe("sabbat");
  });
});
