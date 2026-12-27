/**
 * Bundle J, wave J6 (docs/red-list-design.md §1, §8): the unlock phase.
 * Society of Leopold (101822), Jayne Jonestown (200683), Sabbat Threat
 * (101668), and Benedict Giovanni, Agent (200189).
 *
 * Alice (V1) preys on Bob (W and M), who preys on Carol (N). Everybody has 10
 * pool and a library, so that nobody is offered a withdrawal (p. 38).
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { currentStealth } from "../../src/engine/derived.ts";
import type {
  ActionFrame, GameState, MinionState, PermanentInPlay, ReferendumFrame, TurnFrame, VtesEngine,
} from "../../src/engine/index.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import { asVampire, blood, board, attach, drive, events, give, ids, must, offered, pick, seat, stock } from "./block-combat.ts";

const SOCIETY = "Society of Leopold";
const JAYNE = "Jayne Jonestown (G4)";
const THREAT = "Sabbat Threat";
const BENEDICT = "Benedict Giovanni, Agent (G4)";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
const as = (id: string, over: Partial<MinionState>): Tweak => (s) => void Object.assign(must(s, id), over);
const vamp = (id: string, who: string, over: Partial<MinionState> = {}): Tweak => (s) =>
  void seat(s, who).minions.push(makeMinion(id, who, { capacity: 6, blood: 3, ...over }));
/** The Society on `id`, controlled by Alice, who played it. */
const society = (id: string): Tweak => (s) => void attach(s, id, "soc", SOCIETY, { controller: "Alice" });
const edge = (who: string): Tweak => (s) => void (s.edge = who);
const libraries: Tweak = (s) => s.seats.forEach((x) => stock(s, x.id, 30));
const find = (s: GameState, id: string): MinionState | undefined => s.seats.flatMap((x) => x.minions).find((m) => m.id === id);
const pool = (s: GameState, who: string): number => seat(s, who).pool;
const turn = (s: GameState): TurnFrame => s.frames[0] as TurnFrame;
const action = (s: GameState): ActionFrame | undefined => s.frames.find((f): f is ActionFrame => f.kind === "action");
const refOf = (s: GameState): ReferendumFrame | undefined =>
  s.frames.find((f): f is ReferendumFrame => f.kind === "referendum");
/** The vampire that has the Society, and who controls it. */
const held = (s: GameState): [string, string | undefined] | null => {
  for (const m of s.seats.flatMap((x) => x.minions)) {
    const p = m.attached.find((x: PermanentInPlay) => x.card.id === "soc");
    if (p) return [m.id, p.controller];
  }
  return null;
};

/** `who`'s unlock phase, from its start. */
function unlock(who: string, tweak: Tweak = () => {}) {
  return board(
    all(tweak, libraries, (s) =>
      void Object.assign(turn(s), { seat: who, phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false }),
    ),
  );
}
const phaseOver = (s: GameState) => (): boolean => turn(s).phase !== "unlock";
const seatOf = (engine: VtesEngine): string | undefined => engine.decision()?.seat;

const agent = (): HeuristicAgent => new HeuristicAgent({ seed: 4 });
const bot = (engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return agent().decide(dp, dp.options, viewFor(engine.state, dp.seat));
};
const score = (engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return agent().score(o, dp, viewFor(engine.state, dp.seat));
};

const PAY = `choice:${SOCIETY}:soc:bloodOrBurn:`;
const NOW = `ability:${SOCIETY}:soc:now`;
const MOVE = `act:${SOCIETY}:soc:granted:`;

// ---------------------------------------------------------------------------

describe("Society of Leopold (101822)", () => {
  const PLAY = `play:${SOCIETY}`;
  const master = (tweak: Tweak = () => {}) =>
    board(all(libraries, tweak, (s) => {
      give(s, "Alice", SOCIETY);
      Object.assign(turn(s), { phase: "master", masterActionsLeft: 1 });
    }));

  it("goes on any vampire, in torpor too, but no ally, and stays its player's", () => {
    const { state, engine } = master(all(as("W", { inTorpor: true }), (s) => void seat(s, "Bob").minions.push(makeAlly("A", "Bob", 2))));
    const on = ids(engine).filter((x) => x.startsWith(PLAY));
    const named = (id: string): boolean => on.some((x) => x.split(":").includes(id));
    expect(["V1", "W", "M", "N"].map(named)).toEqual([true, true, true, true]);
    expect(named("A")).toBe(false);
    pick(engine, on.find((x) => x.split(":").includes("M"))!);
    drive(engine, () => must(state, "M").attached.length > 0);
    expect(must(state, "M").attached.map((p) => [p.card.name, p.controller])).toEqual([[SOCIETY, "Alice"]]);
  });

  it("is unique: a second one contests it", () => {
    const { state, engine } = master((s) => void attach(s, "N", "soc", SOCIETY, { controller: "Carol" }));
    pick(engine, PLAY);
    drive(engine, () => turn(state).phase === "minion");
    expect(state.seats.map((s) => (s.contested ?? []).length)).toEqual([1, 0, 1]);
    expect(held(state)).toBeNull();
  });

  it("the bearer's controller chooses, in that Methuselah's own unlock phase: 1 blood, or the vampire", () => {
    const paid = unlock("Bob", society("M"));
    drive(paid.engine, () => offered(paid.engine, PAY));
    expect(seatOf(paid.engine)).toBe("Bob");
    expect(ids(paid.engine)).toEqual([`${PAY}blood`, `${PAY}burn`]);
    pick(paid.engine, `${PAY}blood`);
    expect(blood(paid.state, "M")).toBe(6);
    // Once a phase.
    drive(paid.engine, phaseOver(paid.state));
    expect([blood(paid.state, "M"), held(paid.state)]).toEqual([6, ["M", "Alice"]]);

    const burned = unlock("Bob", society("M"));
    drive(burned.engine, () => offered(burned.engine, PAY));
    pick(burned.engine, `${PAY}burn`);
    expect(find(burned.state, "M")).toBeUndefined();
    expect(held(burned.state)).toBeNull();
    // Its own owner's ash heap, not the vampire's.
    drive(burned.engine, phaseOver(burned.state));
    expect(seat(burned.state, "Bob").ashHeap?.map((c) => c.name) ?? []).not.toContain(SOCIETY);
  });

  it("with no blood, the vampire is burned, nobody is asked, and nobody gets a trophy", () => {
    const { state, engine } = unlock("Bob", all(society("M"), as("M", { blood: 0, redList: true })));
    let asked = false;
    drive(engine, () => {
      asked ||= offered(engine, PAY);
      return phaseOver(state)();
    });
    expect(asked).toBe(false);
    expect(find(state, "M")).toBeUndefined();
    expect(events(state, "TrophyAwarded")).toEqual([]);
  });

  it("NEGATIVE: not in its own player's unlock phase, or anybody else's", () => {
    for (const who of ["Alice", "Carol"]) {
      const { state, engine } = unlock(who, society("M"));
      drive(engine, phaseOver(state));
      expect([blood(state, "M"), held(state)], who).toEqual([7, ["M", "Alice"]]);
    }
  });

  it("comes when that Methuselah wants it to among the phase's effects (p. 17)", () => {
    // With nothing else to do, it isn't an option but the question itself.
    const alone = unlock("Bob", society("M"));
    expect(ids(alone.engine)).toEqual([`${PAY}blood`, `${PAY}burn`]);
    const { state, engine } = unlock("Bob", all(society("M"), edge("Bob")));
    expect(ids(engine).sort()).toEqual([NOW, "edge:gain", "pass"].sort());
    pick(engine, NOW);
    pick(engine, `${PAY}blood`);
    expect(offered(engine, NOW)).toBe(false);
    drive(engine, phaseOver(state));
    expect(blood(state, "M")).toBe(6);
  });

  const minionPhase = (tweak: Tweak, who = "Alice") =>
    board(all(libraries, tweak, (s) => void Object.assign(turn(s), { seat: who })));

  it("its vampire moves it to any other vampire as an action, in torpor too, whoever controls the card", () => {
    const { engine } = minionPhase(all(society("M"), as("W", { inTorpor: true }), (s) => void seat(s, "Carol").minions.push(makeAlly("A", "Carol", 2))), "Bob");
    expect(ids(engine).filter((x) => x.startsWith(MOVE)).sort()).toEqual(
      ["N", "V1", "W"].map((m) => `${MOVE}M:move:${m}`),
    );
    // Alice's card, but not Alice's vampire.
    expect(offered(minionPhase(society("M")).engine, MOVE)).toBe(false);
    expect(offered(minionPhase(all(society("M"), as("M", { locked: true })), "Bob").engine, MOVE)).toBe(false);
  });

  it("directed and at +1 stealth onto a rival's vampire, and undirected onto your own; the card keeps its controller", () => {
    const { state, engine } = minionPhase(society("M"), "Bob");
    pick(engine, `${MOVE}M:move:N`);
    const af = action(state)!;
    expect([af.directed, af.target, af.targetMinion]).toEqual([true, "Carol", "N"]);
    expect(currentStealth(state, af.actionId)).toBe(1);
    drive(engine, () => action(state) === undefined);
    expect(held(state)).toEqual(["N", "Alice"]);
    // The new bearer can move it in turn, but M can't any more.
    expect(offered(engine, MOVE)).toBe(false);

    const own = minionPhase(society("M"), "Bob");
    pick(own.engine, `${MOVE}M:move:W`);
    expect(action(own.state)!.directed).toBe(false);
    drive(own.engine, () => action(own.state) === undefined);
    expect(held(own.state)).toEqual(["W", "Alice"]);
  });

  it("stays where it is when the action is blocked, or the new bearer or the card has gone", () => {
    const run = (midway: Tweak, prefer: string[] = []) => {
      const { state, engine } = minionPhase(all(society("M"), as("N", { attached: [], blood: 5 })), "Bob");
      pick(engine, `${MOVE}M:move:N`);
      midway(state);
      drive(engine, () => action(state) === undefined, prefer);
      return state;
    };
    const lift: Tweak = (s) => {
      const m = must(s, "M");
      const i = m.attached.findIndex((p) => p.card.id === "soc");
      must(s, "W").attached.push(...m.attached.splice(i, 1));
    };
    expect(held(run(() => {}))?.[0]).toBe("N");
    expect(held(run((s) => void (seat(s, "Carol").minions = [])))?.[0]).toBe("M");
    expect(held(run(lift))?.[0]).toBe("W");
    expect(held(run((s) => void attach(s, "N", "i1", "Jaroslav Pascek (G3)"), ["block:N"]))?.[0]).toBe("M");
  });

  it("NEGATIVE: not onto a rival's vampire that can't be targeted", () => {
    const { engine } = minionPhase(all(society("M"), (s) => void attach(s, "N", "sh", "Secure Haven", { controller: "Carol" })), "Bob");
    expect(ids(engine).filter((x) => x.startsWith(MOVE)).sort()).toEqual(["V1", "W"].map((m) => `${MOVE}M:move:${m}`));
  });

  it("a bot plays it on the prey's emptiest big vampire, never its own, pays blood, and passes it on", () => {
    const { engine } = master(all(as("W", { blood: 1, capacity: 9 }), vamp("V2", "Alice", { blood: 0 })));
    expect(bot(engine).split(":")).toContain("W");
    const on = (id: string) => ids(engine).find((x) => x.startsWith(PLAY) && x.split(":").includes(id))!;
    expect(score(engine, on("V2"))).toBeLessThan(0);
    expect(score(engine, on("W"))).toBeGreaterThan(score(engine, on("M")));

    const due = unlock("Bob", all(society("M"), as("M", { blood: 1 })));
    expect(bot(due.engine)).toBe(`${PAY}blood`);
    // Not before the rest of the phase.
    expect(bot(unlock("Bob", all(society("M"), edge("Bob"))).engine)).toBe("edge:gain");

    const { engine: mine } = minionPhase(society("M"), "Bob");
    expect(bot(mine)).toBe(`${MOVE}M:move:N`);
    expect(score(mine, `${MOVE}M:move:N`)).toBeGreaterThan(score(mine, "bleed:M"));
    expect(score(mine, `${MOVE}M:move:W`)).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------

describe("Jayne Jonestown (200683)", () => {
  const jayne: Tweak = all(vamp("J", "Alice", { capacity: 2, blood: 1, sect: "sabbat", clan: "Brujah antitribu" }), (s) => asVampire(s, "J", JAYNE));
  const GO = `ability:${JAYNE}:J:move:`;

  it("is Red List, hunts at +2 stealth, and does anything else at -1", () => {
    const at = (pickId: string, tweak: Tweak = () => {}): number => {
      const { state, engine } = board(all(jayne, tweak));
      pick(engine, pickId);
      return currentStealth(state, action(state)!.actionId);
    };
    expect(at("hunt:J")).toBe(2);
    expect(at("bleed:J")).toBe(-1);
    // Become Anarch and the Society's move are +1 stealth actions.
    expect(at("anarch:J", as("J", { blood: 2 }))).toBe(0);
    expect(at(`${MOVE}J`, society("J"))).toBe(0);
    // The others' stealth is their own.
    expect(at("bleed:V1")).toBe(0);
    const { engine } = board(all(jayne, libraries, (s) => void Object.assign(turn(s), { seat: "Bob", phase: "master", masterActionsLeft: 1 })));
    expect(ids(engine)).toContain("redlist:mark:J");
    expect(ids(engine)).not.toContain("redlist:mark:V1");
  });

  it("moves the Society from any vampire to any ready one in her controller's unlock phase, once", () => {
    const { state, engine } = unlock("Alice", all(jayne, society("M"), as("W", { inTorpor: true })));
    expect(ids(engine).filter((x) => x.startsWith(GO)).sort()).toEqual(["J", "N", "V1"].map((m) => `${GO}${m}`));
    pick(engine, `${GO}N`);
    expect(held(state)).toEqual(["N", "Alice"]);
    drive(engine, () => {
      expect(offered(engine, GO)).toBe(false);
      return phaseOver(state)();
    });
    // It's still the Methuselah's who played it, when Jayne's isn't.
    const other = unlock("Alice", all(jayne, society("M"), (s) => void (must(s, "M").attached.at(-1)!.controller = "Carol")));
    pick(other.engine, `${GO}N`);
    expect(held(other.state)).toEqual(["N", "Carol"]);
    // Not an action: she isn't locked.
    expect(must(other.state, "J").locked).toBe(false);
  });

  it.each<[string, string, Tweak]>([
    ["in torpor", "Alice", all(society("M"), as("J", { inTorpor: true }))],
    ["without the Society in play", "Alice", () => {}],
    ["with another card of the same Methuselah's there", "Alice", (s) => void attach(s, "M", "f1", "Fame", { controller: "Alice" })],
    ["in another Methuselah's unlock phase", "Bob", society("V1")],
  ])("NEGATIVE: she moves nothing %s", (_, who, tweak) => {
    const { state, engine } = unlock(who, all(jayne, tweak));
    drive(engine, () => {
      expect(offered(engine, GO)).toBe(false);
      return phaseOver(state)();
    });
  });

  it("moved away first, the Society takes nothing this phase; moved between yours, it takes its blood once", () => {
    // Off Alice's own vampire, before its upkeep.
    const away = unlock("Alice", all(jayne, society("V1")));
    pick(away.engine, `${GO}M`);
    drive(away.engine, phaseOver(away.state));
    expect([blood(away.state, "V1"), blood(away.state, "M")]).toEqual([7, 7]);
    // From a rival's onto Alice's own: that one owes it now.
    const onto = unlock("Alice", all(jayne, society("M")));
    pick(onto.engine, `${GO}V1`);
    drive(onto.engine, phaseOver(onto.state));
    expect(blood(onto.state, "V1")).toBe(6);
    // After V1 has paid, J owes nothing until the next phase.
    const twice = unlock("Alice", all(jayne, society("V1")));
    pick(twice.engine, NOW);
    pick(twice.engine, `${PAY}blood`);
    pick(twice.engine, `${GO}J`);
    drive(twice.engine, phaseOver(twice.state));
    expect([blood(twice.state, "V1"), blood(twice.state, "J")]).toEqual([6, 1]);
  });

  it("a bot moves it off its own vampire or onto a worse place for a rival, and never onto its own", () => {
    const off = unlock("Alice", all(jayne, society("V1"), as("W", { blood: 0 })));
    expect(bot(off.engine)).toBe(`${GO}W`);
    const { engine } = unlock("Alice", all(jayne, society("W"), as("W", { blood: 0 })));
    expect(score(engine, `${GO}M`)).toBeLessThan(score(engine, "pass"));
    expect(score(engine, `${GO}V1`)).toBeLessThan(score(engine, "pass"));
  });
});

// ---------------------------------------------------------------------------

describe("Sabbat Threat (101668)", () => {
  const prince: Tweak = as("V1", { title: "prince", sect: "camarilla" });
  const threat = (who: string, count: number): Tweak => (s) => void (seat(s, who).counters = { threat: { count, card: THREAT, by: "Alice" } });
  const counters = (s: GameState): number[] => s.seats.map((x) => x.counters?.["threat"]?.count ?? 0);
  const caller = (tweak: Tweak = () => {}) => board(all(prince, (s) => give(s, "Alice", THREAT), tweak));
  const called = (tweak: Tweak = () => {}) => {
    const { state, engine } = caller(tweak);
    pick(engine, `play:${THREAT}`);
    drive(engine, () => offered(engine, "terms:"));
    return { state, engine };
  };
  const terms = (engine: VtesEngine): string[] => ids(engine).filter((x) => x.startsWith("terms:")).sort();
  const EDGE = `ability:${THREAT}:`;

  it("needs a prince or justicar", () => {
    const can = (title: MinionState["title"]): boolean =>
      offered(caller(as("V1", { title })).engine, `play:${THREAT}`);
    expect([can("prince"), can("justicar")]).toEqual([true, true]);
    expect([can("primogen"), can("innerCircle"), can(null)]).toEqual([false, false, false]);
  });

  it("chooses one or more Methuselahs, yourself included, but nobody with two counters", () => {
    expect(terms(called().engine)).toEqual(
      ["Alice", "Alice,Bob", "Alice,Bob,Carol", "Alice,Carol", "Bob", "Bob,Carol", "Carol"].map((x) => `terms:${x}`),
    );
    expect(terms(called(all(threat("Bob", 2), threat("Carol", 1))).engine)).toEqual(
      ["Alice", "Alice,Carol", "Carol"].map((x) => `terms:${x}`),
    );
  });

  it("can't be played when everybody has two [LSJ 20100129]", () => {
    const full = all(threat("Alice", 2), threat("Bob", 2));
    expect(offered(caller(all(full, threat("Carol", 1))).engine, `play:${THREAT}`)).toBe(true);
    expect(offered(caller(all(full, threat("Carol", 2))).engine, `play:${THREAT}`)).toBe(false);
  });

  it("gives each chosen one a counter if it passes, and nothing if it fails", () => {
    const run = (vote: string, midway: Tweak = () => {}) => {
      const { state, engine } = called(threat("Bob", 1));
      pick(engine, "terms:Bob,Carol");
      midway(state);
      drive(engine, () => refOf(state) === undefined, [`vote:V1:${vote}`]);
      return state;
    };
    expect(counters(run("for"))).toEqual([0, 2, 1]);
    expect(counters(run("against"))).toEqual([0, 1, 0]);
    // "May NEVER have more than two": read again as it passes.
    expect(counters(run("for", threat("Bob", 2)))).toEqual([0, 2, 1]);
  });

  it("burns 1 pool for each counter in their own unlock phase, with nobody asked, and the counters stay", () => {
    const { state, engine } = unlock("Bob", all(threat("Bob", 2), threat("Carol", 1)));
    drive(engine, phaseOver(state));
    expect(state.seats.map((s) => s.pool)).toEqual([10, 8, 10]);
    expect(counters(state)).toEqual([0, 2, 1]);
    expect(events(state, "PoolBurned").filter((e) => e.seat === "Bob")).toHaveLength(1);
  });

  it("the Edge pays its pool first, and then burns all the counters, for no loss [TOM 19951214-1]", () => {
    const { state, engine } = unlock("Bob", all(threat("Bob", 2), edge("Bob")));
    pick(engine, "edge:gain");
    pick(engine, EDGE + "Bob-threat:edgeBurn");
    expect(counters(state)).toEqual([0, 0, 0]);
    expect(state.edge).toBeNull();
    drive(engine, phaseOver(state));
    expect(pool(state, "Bob")).toBe(11);
  });

  it("NEGATIVE: only with the Edge, and only your own counters", () => {
    const none = unlock("Bob", all(threat("Bob", 1), edge("Alice")));
    drive(none.engine, () => {
      expect(offered(none.engine, EDGE)).toBe(false);
      return phaseOver(none.state)();
    });
    const free = unlock("Bob", all(threat("Carol", 1), edge("Bob")));
    expect(offered(free.engine, EDGE)).toBe(false);
  });

  it("ousts a Methuselah at 1 pool who doesn't burn the Edge", () => {
    const poor: Tweak = (s) => void (seat(s, "Bob").pool = 1);
    const out = unlock("Bob", all(threat("Bob", 1), poor));
    drive(out.engine, () => seat(out.state, "Bob").ousted || phaseOver(out.state)());
    expect(seat(out.state, "Bob").ousted).toBe(true);
    const safe = unlock("Bob", all(threat("Bob", 1), poor, edge("Bob")));
    pick(safe.engine, EDGE + "Bob-threat:edgeBurn");
    drive(safe.engine, phaseOver(safe.state));
    expect([seat(safe.state, "Bob").ousted, pool(safe.state, "Bob")]).toEqual([false, 1]);
  });

  it("a bot chooses its rivals, takes the Edge's pool, and burns the Edge at two counters or its last pool", () => {
    const { engine } = called();
    expect(bot(engine)).not.toContain("Alice");
    const at = (count: number, left = 10) => {
      const g = unlock("Bob", all(threat("Bob", count), edge("Bob"), (s) => void (seat(s, "Bob").pool = left)));
      expect(bot(g.engine)).toBe("edge:gain");
      pick(g.engine, "edge:gain");
      return bot(g.engine);
    };
    expect(at(2)).toBe(`${EDGE}Bob-threat:edgeBurn`);
    expect(at(1)).toBe("pass");
    // The Edge pays the first of them, so 1 pool is enough for one counter.
    const last = unlock("Bob", all(threat("Bob", 1), edge("Bob"), (s) => {
      seat(s, "Bob").pool = 1;
      turn(s).edgeDone = true;
    }));
    turn(last.state).edgeDone = true;
    expect(score(last.engine, EDGE)).toBeGreaterThan(score(last.engine, "pass"));
  });
});

// ---------------------------------------------------------------------------

describe("Benedict Giovanni, Agent (200189)", () => {
  const STEAL = `ability:${BENEDICT}:B:steal:`;
  const giovanni = (id: string, who: string, capacity: number, over: Partial<MinionState> = {}): Tweak =>
    vamp(id, who, { clan: "Giovanni", sect: "independent", capacity, blood: 3, ...over });
  /** Bob's Benedict, capacity 6. */
  const benedict: Tweak = all(giovanni("B", "Bob", 6), (s) => asVampire(s, "B", BENEDICT));
  /** Who is offered what in `who`'s unlock phase. */
  const thieves = (tweak: Tweak, who = "Bob"): string[] => {
    const { state, engine } = unlock(who, all(benedict, tweak));
    const seen = new Set<string>();
    drive(engine, () => {
      for (const x of ids(engine)) if (x.startsWith(STEAL)) seen.add(`${seatOf(engine)}:${x.slice(STEAL.length)}`);
      return phaseOver(state)();
    });
    return [...seen].sort();
  };

  it("an older Giovanni burns 1 blood to steal him in his controller's unlock phase, for good", () => {
    const { state, engine } = unlock("Bob", all(benedict, giovanni("T", "Carol", 7), as("B", { locked: false, blood: 2 }), (s) => void attach(s, "B", "gun", ".44 Magnum")));
    drive(engine, () => offered(engine, STEAL));
    expect(seatOf(engine)).toBe("Carol");
    pick(engine, `${STEAL}T`);
    expect(blood(state, "T")).toBe(2);
    expect(seat(state, "Carol").minions.map((m) => m.id)).toContain("B");
    expect(seat(state, "Bob").minions.map((m) => m.id)).not.toContain("B");
    // His blood and cards come with him, and nothing gives him back.
    const b = must(state, "B");
    expect([b.controller, b.blood, b.attached.some((p) => p.card.id === "gun")]).toEqual(["Carol", 2, true]);
    drive(engine, () => turn(state).seat === "Alice", ["end"]);
    expect(must(state, "B").controller).toBe("Carol");
  });

  it("older than the oldest READY Giovanni that his controller has", () => {
    const old = giovanni("T", "Carol", 8);
    expect(thieves(old)).toEqual(["Carol:T"]);
    // He's 6 himself: the same capacity isn't older.
    expect(thieves(giovanni("T", "Carol", 6))).toEqual([]);
    expect(thieves(all(old, giovanni("K", "Bob", 8)))).toEqual([]);
    expect(thieves(all(old, giovanni("K", "Bob", 8, { inTorpor: true })))).toEqual(["Carol:T"]);
    // Somebody else's Giovanni, or another clan of Bob's, doesn't matter.
    expect(thieves(all(old, giovanni("K", "Alice", 9), vamp("X", "Bob", { capacity: 10 })))).toEqual(["Alice:K", "Carol:T"]);
  });

  it("with no ready Giovanni of theirs, any of yours will do, and one in torpor can (§5, answer 10)", () => {
    expect(thieves(all(as("B", { inTorpor: true }), giovanni("T", "Carol", 2)))).toEqual(["Carol:T"]);
    expect(thieves(giovanni("T", "Carol", 7, { inTorpor: true }))).toEqual(["Carol:T"]);
  });

  it("NEGATIVE: not without a blood, for another clan, for his own controller, or in another unlock phase", () => {
    expect(thieves(giovanni("T", "Carol", 7, { blood: 0 }))).toEqual([]);
    expect(thieves(vamp("T", "Carol", { capacity: 9, clan: "Tremere" }))).toEqual([]);
    expect(thieves(all(as("B", { inTorpor: true }), giovanni("K", "Bob", 8, { inTorpor: true })))).toEqual([]);
    expect(thieves(giovanni("T", "Carol", 7), "Carol")).toEqual([]);
    expect(thieves(giovanni("T", "Carol", 7), "Alice")).toEqual([]);
  });

  it("can't block an undirected action, and can block a directed one", () => {
    const blocks = (id: string, onBoard: Tweak = benedict): boolean => {
      const { state, engine } = board(all(onBoard, (s) => void attach(s, "B", "eye", "Jaroslav Pascek (G3)")));
      pick(engine, id);
      let could = false;
      drive(engine, () => {
        could ||= offered(engine, "block:B");
        return state.frames.length === 1;
      });
      return could;
    };
    expect(blocks("bleed:V1")).toBe(true);
    expect(blocks("hunt:V1")).toBe(false);
    expect(blocks("hunt:V1", giovanni("B", "Bob", 6))).toBe(true);
  });

  it("a bot steals him whenever it can, with the vampire that has blood to spare", () => {
    const { engine } = unlock("Bob", all(benedict, giovanni("T", "Carol", 7, { blood: 1 }), giovanni("U", "Carol", 8)));
    drive(engine, () => offered(engine, STEAL));
    expect(bot(engine)).toBe(`${STEAL}U`);
    expect(score(engine, `${STEAL}T`)).toBeGreaterThan(score(engine, "pass"));
  });
});
