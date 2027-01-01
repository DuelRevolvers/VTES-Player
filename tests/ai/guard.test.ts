/**
 * Bots keep a blocker back when a bleed could oust them
 * (docs/ai-keep-blocker-design.md §7).
 *
 * At `threeSeatGame`'s table, Alice's prey is Bob and her predator is Carol.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { breaksGuard, guardedOptions, guardNeeded, stopsOustingBleeds } from "../../src/ai/guard.ts";
import { DEFAULT_WEIGHTS, HeuristicAgent } from "../../src/ai/heuristic.ts";
import { PLAYSTYLES, PLAYSTYLES_LIST, type Playstyle } from "../../src/ai/playstyles.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import type { Agent, PlayerView } from "../../src/engine/agent.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { predatorBleedsAt } from "../../src/engine/derived.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import type { ActionFrame, GameState, MinionState, PermanentStatics, SeatId, TurnFrame } from "../../src/engine/state.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame, type DeckDef } from "../../src/ui/decks.ts";
import { at, attach, drive, must, seat } from "../cards/block-combat.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { otherWorld } from "./hidden-worlds.ts";

type Bot = "normal" | "hard";
const BOTS: Bot[] = ["normal", "hard"];

function bot(kind: Bot, style: Playstyle = "balanced", seed = 5): HeuristicAgent | SearchAgent {
  return kind === "normal"
    ? new HeuristicAgent({ seed, weights: PLAYSTYLES[style] })
    : new SearchAgent({ registry: testRegistry, seed, policyWeights: PLAYSTYLES[style] });
}

/** Alice's turn, with these minions for her (`A1`, `A2`…) and one of Carol's
 *  (`C1`, `C2`…) for each bleed. */
function table(
  pool: number,
  bleeds: number[],
  mine: Array<Partial<MinionState>> = [{}, {}],
  tweak: (s: GameState) => void = () => {},
): GameState {
  const s = threeSeatGame();
  for (const x of s.seats) x.hand = [];
  seat(s, "Alice").pool = pool;
  seat(s, "Alice").minions = mine.map((m, i) => makeMinion(`A${i + 1}`, "Alice", { blood: 3, ...m }));
  seat(s, "Carol").minions = bleeds.map((b, i) => makeMinion(`C${i + 1}`, "Carol", { blood: 3, bleedAmount: b }));
  tweak(s);
  return s;
}

function phase(s: GameState, who: SeatId, name: TurnFrame["phase"], transfers = 0): GameState {
  Object.assign(s.frames[0]!, { seat: who, phase: name, transfersLeft: transfers });
  return s;
}

/** The engine's own question, and what the seat is shown with it. */
function asked(s: GameState): { engine: VtesEngine; dp: DecisionPoint; view: PlayerView } {
  const engine = new VtesEngine(s, testRegistry);
  const dp = engine.decision()!;
  return { engine, dp, view: viewFor(engine.state, dp.seat) };
}

const option = (dp: DecisionPoint, prefix: string): LegalOption => {
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${dp.options.map((x) => x.id).join(", ")}`);
  return o;
};
const breaks = (s: GameState, prefix: string): boolean => {
  const { dp, view } = asked(s);
  return breaksGuard(option(dp, prefix), dp, view);
};

const decide = (a: Agent, engine: VtesEngine, dp: DecisionPoint): string =>
  a.decide(dp, dp.options, viewFor(engine.state, dp.seat), redactFor(engine.state, dp.seat));

/** Alice's bot plays until `window` isn't hers any more; nobody else does
 *  anything. Returns the table then, and the last reason she gave. */
function playOut(s: GameState, a: Agent, window: DecisionPoint["window"]): { state: GameState; reason: string | null } {
  const engine = new VtesEngine(s, testRegistry);
  let reason: string | null = null;
  for (let i = 0; i < 300; i++) {
    const dp = engine.decision();
    const top = engine.state.frames.at(-1);
    if (!dp || (top?.kind === "turn" && dp.window !== window)) return { state: engine.state, reason };
    if (dp.window === window) {
      const id = decide(a, engine, dp);
      reason = a.explain?.() ?? null;
      engine.choose(id);
    } else {
      const quiet = dp.options.find((o) => o.kind === "pass") ?? dp.options[0]!;
      engine.choose(quiet.id);
    }
  }
  throw new Error("the phase never ended");
}
const free = (s: GameState): number => seat(s, "Alice").minions.filter((m) => !m.locked && !m.inTorpor).length;

describe("the guard's arithmetic", () => {
  it.each([
    // The design's own examples (§2).
    [[3, 2, 1], 5, 3, 1],
    [[3, 2, 1], 3, 3, 2],
    [[1, 3, 2], 3, 3, 2],
    // The last pool is lost at an equal bleed.
    [[3], 3, 1, 1],
    [[3], 4, 1, 0],
    [[], 1, 0, 0],
    // More blockers than bleeds.
    [[2], 1, 4, 1],
    // Not enough of them.
    [[1, 1, 1], 1, 2, null],
    [[3], 3, 0, null],
    [[], 0, 3, null],
  ])("bleeds of %j against %i pool with %i blockers: %s", (bleeds, pool, have, want) => {
    expect(guardNeeded(bleeds, pool, have)).toBe(want);
  });
});

describe("place 1: its own actions", () => {
  it.each(BOTS)("the %s bot holds back the guard, and lets the rest act", (kind) => {
    // 5 pool against 3, 2, and 1: one blocker is enough.
    expect(free(playOut(table(5, [3, 2, 1], [{}, {}, {}]), bot(kind), "turn.minion").state)).toBe(1);
    expect(free(playOut(table(3, [3, 2, 1], [{}, {}, {}]), bot(kind), "turn.minion").state)).toBe(2);
    // The control: with pool to spare, everybody acts.
    expect(free(playOut(table(20, [3, 2, 1], [{}, {}, {}]), bot(kind), "turn.minion").state)).toBe(0);
  });

  it("is the same guard for every style, at both difficulties", () => {
    for (const style of PLAYSTYLES_LIST) {
      for (const kind of BOTS) {
        const held = (pool: number): number =>
          free(playOut(table(pool, [3, 2, 1], [{}, {}, {}]), bot(kind, style), "turn.minion").state);
        expect([held(5), held(3)], `${style}, ${kind}`).toEqual([1, 2]);
      }
    }
  });

  it("no weight turns it off", () => {
    const eager = new HeuristicAgent({ seed: 1, weights: { bleedPrey: 5000, pass: -5000, hunt: 5000 } });
    expect(free(playOut(table(3, [3]), eager, "turn.minion").state)).toBe(1);
  });

  it("the minion that stays back is the one with the least to do", () => {
    const { state } = playOut(table(3, [3], [{ bleedAmount: 1 }, { bleedAmount: 3 }]), bot("normal"), "turn.minion");
    expect(must(state, "A1").locked).toBe(false);
    expect(must(state, "A2").locked).toBe(true);
  });

  it("a refused option scores below every ordinary one, and above ousting itself", () => {
    const { dp, view } = asked(table(3, [3], [{}]));
    const a = new HeuristicAgent({ seed: 1 });
    for (const prefix of ["bleed:A1", "hunt:A1"]) {
      const s = a.score(option(dp, prefix), dp, view);
      expect(s).toBeLessThan(-300);
      expect(s).toBeGreaterThan(DEFAULT_WEIGHTS.selfOustGuard);
    }
  });

  it("covers an action card, and not another card a minion plays then", () => {
    const s = table(3, [3], [{ disciplines: { dom: "superior" } }], (x) => {
      seat(x, "Alice").hand = [{ id: "g1", name: "Govern the Unaligned" }];
    });
    const { dp, view } = asked(s);
    const govern = option(dp, "play:Govern the Unaligned");
    expect(govern).toMatchObject({ kind: "playCard", minion: "A1", announces: true });
    expect(breaksGuard(govern, dp, view)).toBe(true);
    const { announces: _, ...notAnAction } = govern as Extract<LegalOption, { kind: "playCard" }>;
    expect(breaksGuard(notAnAction, dp, view)).toBe(false);
  });

  it("covers an action that a card in play grants, and not an ability", () => {
    const { dp, view } = asked(table(3, [3], [{}]));
    const act: LegalOption = { id: "act:X:x1:A1", kind: "useEntryAction", label: "", source: "x1", minion: "A1", params: {} };
    const ability: LegalOption = { id: "ability:X:x1", kind: "useAbility", label: "", source: "x1", params: { minion: "A1" } };
    expect(breaksGuard(act, dp, view)).toBe(true);
    expect(breaksGuard(ability, dp, view)).toBe(false);
  });
});

describe("when the rule doesn't apply", () => {
  it.each(BOTS)("two players left: the %s bot sends everybody", (kind) => {
    const two = table(3, [3], [{}, {}], (s) => Object.assign(seat(s, "Bob"), { ousted: true, pool: 0, minions: [] }));
    expect(viewFor(two, "Alice").predatorBleeds).toHaveLength(1);
    expect(free(playOut(two, bot(kind), "turn.minion").state)).toBe(0);
  });

  it.each(BOTS)("nothing would save it: the %s bot plays on", (kind) => {
    expect(free(playOut(table(1, [1, 1, 1]), bot(kind), "turn.minion").state)).toBe(0);
  });

  it("the action ousts its prey, by the bleed that the option announces", () => {
    const lastPool = (n: number) => (s: GameState): void => {
      seat(s, "Bob").pool = n;
      seat(s, "Alice").hand = [{ id: "g1", name: "Govern the Unaligned" }];
    };
    const mine = [{ disciplines: { dom: "basic" as const } }];
    expect(breaks(table(3, [3], mine, lastPool(1)), "bleed:A1")).toBe(false);
    expect(breaks(table(3, [3], mine, lastPool(1)), "hunt:A1")).toBe(true);
    // 3 pool: the plain bleed isn't enough, and the card's is.
    expect(breaks(table(3, [3], mine, lastPool(3)), "bleed:A1")).toBe(true);
    const { dp, view } = asked(table(3, [3], mine, lastPool(3)));
    const card = dp.options.find((o) => o.kind === "playCard" && o.bleed === 3)!;
    expect(breaksGuard(card, dp, view)).toBe(false);
    // A granted bleed counts at the prey only.
    const grant = (to: SeatId): LegalOption => ({
      id: `act:X:x1:${to}`, kind: "useEntryAction", label: "", source: "x1", minion: "A1", params: {}, bleedAt: { seat: to, amount: 3 },
    });
    expect(breaksGuard(grant("Bob"), dp, view)).toBe(false);
    expect(breaksGuard(grant("Carol"), dp, view)).toBe(true);
  });

  it.each(BOTS)("a mandatory hunt: the %s bot makes it", (kind) => {
    const s = table(3, [3], [{ blood: 0 }]);
    expect(asked(s).dp.options.map((o) => o.id)).toEqual(["hunt:A1"]);
    expect(breaks(s, "hunt:A1")).toBe(false);
    const { engine, dp } = asked(s);
    expect(decide(bot(kind), engine, dp)).toBe("hunt:A1");
  });

  it("a minion that couldn't block anyway acts, and doesn't count as a blocker", () => {
    // In torpor: leaving it is free.
    const torpid = table(3, [3], [{}, { inTorpor: true }]);
    expect(breaks(torpid, "leave:A2")).toBe(false);
    expect(breaks(torpid, "bleed:A1")).toBe(true);
    // Barred by a card on it, each in its own words.
    const bars: Array<[PermanentStatics, SeatId]> = [
      [{ cannotBlock: true }, "Bob"],
      [{ blocksOnlyForSelf: true }, "Alice"],
      [{ cannotBlockKind: "vampire" }, "Alice"],
      [{ cannotBlockControllersMinions: true }, "Carol"],
    ];
    for (const [statics, controller] of bars) {
      const s = table(3, [3], [{}, {}], (x) => void attach(x, "A2", "p1", "Blood Doll", { statics, controller }));
      expect(breaks(s, "bleed:A2"), JSON.stringify(statics)).toBe(false);
      expect(breaks(s, "bleed:A1"), JSON.stringify(statics)).toBe(true);
    }
    // Barred from the only bleeder's clan (Tyler McGill) or title (Volker).
    const only = [{ cannotBlockClans: ["Nosferatu"] }, { cannotBlockTitles: ["primogen"] }] as PermanentStatics[];
    for (const statics of only) {
      const against = (clan: string, title: MinionState["title"]): GameState =>
        table(3, [3], [{}, {}], (x) => {
          Object.assign(seat(x, "Carol").minions[0]!, { clan, title });
          attach(x, "A2", "p1", "Blood Doll", { statics, controller: "Alice" });
        });
      expect(breaks(against("Nosferatu", "primogen"), "bleed:A1"), JSON.stringify(statics)).toBe(true);
      expect(breaks(against("Brujah", null), "bleed:A1"), JSON.stringify(statics)).toBe(false);
    }
    // A bar that's about somebody else's minions leaves the blocker.
    const boon = table(3, [3], [{}, {}], (x) => {
      attach(x, "A2", "p1", "Blood Doll", { statics: { cannotBlockControllersMinions: true }, controller: "Bob" });
    });
    expect(breaks(boon, "bleed:A1")).toBe(false);
    // Borrowed until the end of the turn: it goes home before Carol's turn.
    const borrowed = table(3, [3], [{}, { controlRevertsTo: "Bob" }]);
    expect(breaks(borrowed, "bleed:A2")).toBe(false);
    expect(breaks(borrowed, "bleed:A1")).toBe(true);
  });

  it("the guard is already too small: nothing changes", () => {
    expect(breaks(table(3, [3, 3], [{}, { locked: true }]), "bleed:A1")).toBe(false);
  });

  it("a forced choice is still made", () => {
    const { dp, view, engine } = asked(table(3, [3], [{}]));
    const only = dp.options.filter((o) => o.kind === "takeAction");
    expect(only.length).toBeGreaterThan(1);
    expect(only.every((o) => breaksGuard(o, dp, view))).toBe(true);
    expect(guardedOptions(only, dp, view)).toBe(only);
    for (const kind of BOTS) {
      const id = bot(kind).decide(dp, only, view, redactFor(engine.state, "Alice"));
      expect(only.map((o) => o.id)).toContain(id);
    }
  });
});

describe("place 2: blocks before the predator's turn", () => {
  /** Bob's M diablerizes Alice's vampire in torpor, which any bot would stop. */
  const eaten = (pool: number, mine: Array<Partial<MinionState>> = [{}]): VtesEngine => {
    const s = phase(table(pool, [3], [...mine, { inTorpor: true }]), "Bob", "minion");
    const engine = new VtesEngine(s, testRegistry);
    engine.choose(option(engine.decision()!, `diablerize:M:A${mine.length + 1}`).id);
    drive(engine, () => engine.decision()!.options.some((o) => o.kind === "declareBlock"));
    return engine;
  };

  it.each(BOTS)("the %s bot doesn't spend its guard on another player's action", (kind) => {
    const chosen = (engine: VtesEngine): string => decide(bot(kind), engine, engine.decision()!);
    expect(chosen(eaten(3))).toBe("pass");
    // The controls: pool to spare, or a blocker to spare.
    expect(chosen(eaten(20))).toBe("block:A1");
    expect(chosen(eaten(3, [{}, {}]))).toMatch(/^block:/);
  });

  it("still blocks a bleed that would leave it past saving", () => {
    const blockBreaks = (bleed: number): boolean => {
      const s = phase(table(4, [4], [{}]), "Bob", "minion");
      s.frames.push({
        kind: "action", actionId: "a1", actionKind: "bleed", card: null, acting: "M", actingSeat: "Bob",
        target: "Alice", directed: true, targetMinion: null, blockedBy: null,
      } as unknown as ActionFrame);
      must(s, "M").bleedAmount = bleed;
      const block: LegalOption = {
        id: "block:A1", kind: "declareBlock", label: "", minion: "A1", intercept: 0, stealth: 0, wouldSucceed: true, toll: 0,
      };
      const dp: DecisionPoint = { seq: 1, seat: "Alice", window: "action.effects", options: [block] };
      return breaksGuard(block, dp, viewFor(s, "Alice"));
    };
    // 1 pool lost leaves 3, which one blocker still protects. 4 is the last.
    expect(blockBreaks(1)).toBe(true);
    expect(blockBreaks(4)).toBe(false);
  });
});

describe("place 3: blocks on the predator's turn", () => {
  /** C1 bleeds, and it would flatten the blocker. */
  const bled = (pool: number, bleeds: number[], mine: Array<Partial<MinionState>> = [{ blood: 1 }], tweak = (_: GameState): void => {}): VtesEngine => {
    const s = phase(table(pool, bleeds, mine, tweak), "Carol", "minion");
    must(s, "C1").strength = 6;
    const engine = new VtesEngine(s, testRegistry);
    engine.choose("bleed:C1");
    drive(engine, () => engine.decision()!.options.some((o) => o.kind === "declareBlock"));
    return engine;
  };
  const saves = (engine: VtesEngine): boolean => stopsOustingBleeds(viewFor(engine.state, "Alice"), "A1");

  it("counts the bleeds still to come: 3 pool against three bleeds of 1", () => {
    const three = bled(3, [1, 1, 1]);
    expect(saves(three)).toBe(true);
    expect(decide(bot("normal"), three, three.decision()!)).toBe("block:A1");
    // The control: the fight isn't worth it with a pool to spare.
    const spare = bled(4, [1, 1, 1]);
    expect(saves(spare)).toBe(false);
    expect(decide(bot("normal"), spare, spare.decision()!)).toBe("pass");
  });

  it("only from ready, unlocked minions that haven't bled", () => {
    for (const out of [{ locked: true }, { bledThisTurn: true }, { inTorpor: true }]) {
      expect(saves(bled(3, [1, 1, 1], [{}], (s) => void Object.assign(must(s, "C3"), out))), JSON.stringify(out)).toBe(false);
    }
  });

  it("not when stopping this bleed wouldn't save it", () => {
    // Five bleeds of 1: four still get through.
    expect(saves(bled(3, [1, 1, 1, 1, 1]))).toBe(false);
    // The one blocker is needed for the 3 that comes next.
    expect(saves(bled(3, [1, 3]))).toBe(false);
    expect(saves(bled(3, [1, 3], [{}, {}]))).toBe(true);
  });

  it("not with two players left", () => {
    const two = bled(3, [1, 1, 1], [{}], (s) => void Object.assign(seat(s, "Bob"), { ousted: true, pool: 0, minions: [] }));
    expect(saves(two)).toBe(false);
  });
});

describe("place 4: transfers", () => {
  const influencing = (pool: number, bleeds: number[], mine: Array<Partial<MinionState>> = [{ locked: true }]): GameState =>
    phase(
      table(pool, bleeds, mine, (s) => {
        seat(s, "Alice").uncontrolled = [{ card: makeMinion("u1", "Alice", { capacity: 8 }), counters: 0 }];
        seat(s, "Alice").crypt = [makeMinion("k1", "Alice")];
      }),
      "Alice",
      "influence",
      4,
    );
  const poolAfter = (s: GameState, kind: Bot): number => seat(playOut(s, bot(kind), "turn.influence").state, "Alice").pool;

  it.each(BOTS)("the %s bot stops at the pool that its guard needs", (kind) => {
    expect(poolAfter(influencing(9, [3, 3]), kind)).toBe(7);
    // The controls: no bleeds, or a blocker for one of them.
    expect(poolAfter(influencing(9, []), kind)).toBe(5);
    expect(poolAfter(influencing(9, [3, 3], [{}]), kind)).toBe(5);
  });

  it("covers a crypt draw and a merge, which cost a pool too", () => {
    const { dp, view } = asked(influencing(7, [3, 3]));
    const merge: LegalOption = { id: "inf:merge:u1", kind: "mergeVampires", label: "", minion: "u1", with: "A1", transfers: 4, capacity: 8 };
    expect(breaksGuard(option(dp, "inf:crypt"), dp, view)).toBe(true);
    expect(breaksGuard(merge, dp, view)).toBe(true);
    expect(breaksGuard(option(dp, "pass"), dp, view)).toBe(false);
    expect(breaks(influencing(8, [3, 3]), "inf:crypt")).toBe(false);
  });

  it("changes nothing for a seat it can't save, with nobody in play, or with two players left", () => {
    expect(breaks(influencing(6, [3, 3]), "inf:add")).toBe(false);
    expect(breaks(influencing(7, [3, 3], []), "inf:add")).toBe(false);
    const two = influencing(7, [3, 3]);
    Object.assign(seat(two, "Bob"), { ousted: true, pool: 0, minions: [] });
    expect(breaks(two, "inf:add")).toBe(false);
    expect(breaks(influencing(7, [3, 3]), "inf:add")).toBe(true);
  });
});

describe("the predator's bleeds, as the engine says them", () => {
  /** One of Carol's two, changed: is it on the list, and does the engine
   *  unlock it in her next unlock phase? */
  function fact(change: (s: GameState) => void): { listed: boolean; unlocked: boolean } {
    const s = table(20, [2, 1], [{}], change);
    const engine = new VtesEngine(s, testRegistry);
    engine.decision();
    const listed = viewFor(engine.state, "Alice").predatorBleeds!.some((b) => b.minion === "C1");
    drive(engine, at(engine, "Carol", "turn.master"), ["end"]);
    return { listed, unlocked: !must(engine.state, "C1").locked };
  }
  const lockC1 = (over: Partial<MinionState> = {}) => (s: GameState): void =>
    void Object.assign(must(s, "C1"), { locked: true, ...over });

  it("a locked minion counts when the engine will unlock it, and not when it won't", () => {
    expect(fact(lockC1())).toEqual({ listed: true, unlocked: true });
    const held: Record<string, (s: GameState) => void> = {
      stunned: lockC1({ counters: { stun: 1 } }),
      "one unlock skipped": lockC1({ skipNextUnlock: true }),
      "held by a card": (s) => {
        lockC1()(s);
        attach(s, "C1", "p1", "Blood Doll", { preventsUnlock: "C1" });
      },
      "a counter instead": (s) => {
        lockC1()(s);
        attach(s, "C1", "p1", "Blood Doll", { counters: 1, counterSink: { instead: "unlock" } });
      },
      "can't pay to unlock": (s) => {
        lockC1({ clan: "Nosferatu", blood: 1 })(s);
        attach(s, "C2", "p1", "Blood Doll", { statics: { clanUnlockSurcharge: { clan: "Nosferatu", blood: 2 } } });
      },
    };
    for (const [why, change] of Object.entries(held)) {
      expect(fact(change), why).toEqual({ listed: false, unlocked: false });
    }
    // An unlocked minion stays unlocked, stunned or not.
    expect(fact((s) => void (must(s, "C1").counters = { stun: 1 }))).toEqual({ listed: true, unlocked: true });
  });

  it("carries the whole bleed, and leaves out a minion that can't bleed Alice", () => {
    const bleeds = (change: (s: GameState) => void): unknown => viewFor(table(20, [2], [{}], change), "Alice").predatorBleeds;
    expect(bleeds(() => {})).toEqual([{ minion: "C1", amount: 2 }]);
    expect(bleeds((s) => void attach(s, "C1", "p1", "Blood Doll", { statics: { bleed: 1 } }))).toEqual([{ minion: "C1", amount: 3 }]);
    const none: Array<(s: GameState) => void> = [
      (s) => void (must(s, "C1").inTorpor = true),
      // It must hunt (p. 21).
      (s) => void (must(s, "C1").blood = 0),
      (s) => void (must(s, "C1").bleedAmount = 0),
      (s) => void attach(s, "C1", "p1", "Blood Doll", { statics: { cannotBleedController: true }, controller: "Alice" }),
      (s) => void Object.assign(must(s, "C1"), { controlRevertsTo: "Bob", controlRevertsAt: "borrowerUnlock" }),
    ];
    for (const change of none) expect(bleeds(change)).toEqual([]);
  });

  it("is there only where it can matter, and survives being sent", () => {
    const s = table(20, [2]);
    expect(viewFor(s, "Bob").predatorBleeds).toBeUndefined();
    expect(viewFor(phase(structuredClone(s), "Alice", "master"), "Alice").predatorBleeds).toBeUndefined();
    const view = viewFor(s, "Alice");
    expect(JSON.parse(JSON.stringify(view)).predatorBleeds).toEqual([{ minion: "C1", amount: 2 }]);
  });
});

// ---------------------------------------------------------------------------
// Whole games
// ---------------------------------------------------------------------------

const SEATS: SeatId[] = ["A", "B", "C", "D"];
const PRECONS = supportedPrecons().filter((p) => p.playable);
const decksAt = (from: number, seats = SEATS): DeckDef[] =>
  seats.map((s, i) => {
    const p = PRECONS[(from + i * 7) % PRECONS.length]!;
    return preconDeck(p.set, p.name, s)!;
  });

/** Play a game, with `at` called before each choice is applied. */
function game(
  decks: DeckDef[],
  seed: number,
  agents: (seat: SeatId, i: number) => Agent,
  each: (x: { state: GameState; dp: DecisionPoint; view: PlayerView; id: string; agent: Agent; engine: VtesEngine }) => void,
  limit = Infinity,
): GameState {
  const engine = new VtesEngine(buildGame({ decks, seed, maxTurns: 40 }), testRegistry);
  const by = Object.fromEntries(decks.map((d, i) => [d.seat, agents(d.seat, i)]));
  for (let n = 0; n < limit; n++) {
    const dp = engine.decision();
    if (!dp) break;
    const view = viewFor(engine.state, dp.seat);
    const agent = by[dp.seat]!;
    const id = agent.decide(dp, dp.options, view, redactFor(engine.state, dp.seat));
    each({ state: engine.state, dp, view, id, agent, engine });
    engine.choose(id);
  }
  return engine.state;
}
const styled = (kind: Bot, seed: number) => (_: SeatId, i: number): Agent =>
  bot(kind, PLAYSTYLES_LIST[(i + seed) % PLAYSTYLES_LIST.length], seed * 100 + i);

describe("over whole games", () => {
  it.each([["normal", 6], ["hard", 1]] as Array<[Bot, number]>)("no %s bot of any style breaks the guard by choice", (kind, games) => {
    let refused = 0;
    for (let seed = 1; seed <= games; seed++) {
      game(decksAt(seed), seed, styled(kind, seed), ({ dp, view, id }) => {
        const broken = dp.options.filter((o) => breaksGuard(o, dp, view));
        if (broken.length === 0) return;
        refused += 1;
        expect(broken.length, dp.window).toBeLessThan(dp.options.length);
        expect(broken.map((o) => o.id)).not.toContain(id);
      });
    }
    expect(refused).toBeGreaterThan(5);
  }, 120_000);

  it("the option field says exactly which plays announce an action", () => {
    let cards = 0;
    let others = 0;
    for (const seed of [1, 2, 3, 4]) {
      /** The last minion-phase choice, and how many events came before it. */
      let last: { o: LegalOption; from: number } | null = null;
      game(decksAt(seed + 20), seed, styled("normal", seed), ({ state, dp, id }) => {
        if (state.frames.length !== 1) return;
        if (last) {
          const since = state.eventLog.slice(last.from);
          const announced = since.some((e) => e.type === "ActionAnnounced");
          const o = last.o;
          if (o.kind === "takeAction" || o.kind === "useEntryAction") expect(announced, o.id).toBe(true);
          else if (o.kind === "playCard" && o.announces) {
            // A canceled card announces nothing (p. 16).
            if (!since.some((e) => e.type === "CardCanceled")) expect(announced, o.id).toBe(true);
            cards += 1;
          } else {
            expect(announced, o.id).toBe(false);
            others += 1;
          }
        }
        last = dp.window === "turn.minion" ? { o: dp.options.find((x) => x.id === id)!, from: state.eventLog.length } : null;
      });
    }
    expect(cards).toBeGreaterThan(20);
    expect(others).toBeGreaterThan(20);
  }, 120_000);

  it("no other option can announce one: only `useActionOption` calls `announceEntryAction`", () => {
    // `actorOf` leaves out `useAbility` on this ground.
    for (const file of ["cards", "compile", "handplay"]) {
      const lines = readFileSync(join(process.cwd(), `src/cards/effects/${file}.ts`), "utf-8").split("\n");
      let inside = "";
      let calls = 0;
      for (const line of lines) {
        const hook = /\b(useActionOption|useAbility|applyChoice|resolve\w*|options)\s*(?:\(|=\s*(?:async\s*)?\()/.exec(line);
        if (hook && (/\{\s*$/.test(line) || line.trim().endsWith("("))) inside = hook[1]!;
        if (!line.includes("ops.announceEntryAction(")) continue;
        expect(inside, `${file}: ${line.trim()}`).toBe("useActionOption");
        calls += 1;
      }
      expect(calls, file).toBeGreaterThan(0);
    }
  });

  it("hidden cards change nothing, and the masked state says the same", () => {
    let compared = 0;
    let broken = 0;
    for (const seed of [3, 5]) {
      let n = 0;
      game(decksAt(seed), seed, styled("normal", seed), ({ state, dp, view }) => {
        n += 1;
        if (view.predatorBleeds === undefined) return;
        const masked = redactFor(state, dp.seat);
        expect(viewFor(masked, dp.seat).predatorBleeds).toEqual(view.predatorBleeds);
        const other = otherWorld(state, dp.seat, n);
        const twin = viewFor(other.state, dp.seat);
        expect(twin.predatorBleeds).toEqual(view.predatorBleeds);
        for (const o of dp.options) {
          const b = breaksGuard(o, dp, view);
          expect(breaksGuard(o, dp, twin), o.id).toBe(b);
          if (b) broken += 1;
        }
        compared += 1;
      });
    }
    expect(compared).toBeGreaterThan(200);
    expect(broken).toBeGreaterThan(10);
  }, 120_000);

  it("where the rule isn't triggered, the same seed makes the same choice", () => {
    let same = 0;
    let changed = 0;
    for (const seed of [1, 2]) {
      let n = 0;
      game(decksAt(seed), seed, styled("normal", seed), ({ state, dp, view }) => {
        if (view.predatorBleeds === undefined || dp.options.length < 2) return;
        const { predatorBleeds: _, ...without } = view;
        const triggered =
          dp.options.some((o) => breaksGuard(o, dp, view)) ||
          dp.options.some((o) => o.kind === "declareBlock" && stopsOustingBleeds(view, o.minion));
        const kinds: Bot[] = n++ % 10 === 0 ? BOTS : ["normal"];
        for (const kind of kinds) {
          const masked = redactFor(state, dp.seat);
          const now = bot(kind, "balanced", n).decide(dp, dp.options, view, masked);
          const before = bot(kind, "balanced", n).decide(dp, dp.options, without, masked);
          if (triggered) changed += now === before ? 0 : 1;
          else {
            expect(now, dp.window).toBe(before);
            same += 1;
          }
        }
      });
    }
    expect(same).toBeGreaterThan(200);
    // The control: where it is triggered, it does something.
    expect(changed).toBeGreaterThan(5);
  }, 120_000);

  it("with the lookahead off, the search is still the policy, dice included", () => {
    let refused = 0;
    for (const seed of [1, 2]) {
      const twins: Record<SeatId, SearchAgent> = {};
      SEATS.forEach((s, i) => {
        twins[s] = new SearchAgent({ registry: testRegistry, seed: seed * 10 + i, weights: { lookahead: 0 } });
      });
      game(decksAt(seed), seed, (_, i) => new HeuristicAgent({ seed: seed * 10 + i }), ({ state, dp, view, id }) => {
        if (dp.options.some((o) => breaksGuard(o, dp, view))) refused += 1;
        expect(twins[dp.seat]!.decide(dp, dp.options, view, redactFor(state, dp.seat))).toBe(id);
      }, 1500);
    }
    expect(refused).toBeGreaterThan(5);
  }, 120_000);
});

describe("the reason in the game log", () => {
  const LINE = "Keeps a blocker back: Carol, its predator, could take Alice's last pool.";

  it.each(BOTS)("the %s bot says why its minion phase ended early", (kind) => {
    expect(playOut(table(3, [3]), bot(kind), "turn.minion").reason).toBe(LINE);
    // Not when everybody acted, and not when ending was the choice anyway.
    expect(playOut(table(20, [3]), bot(kind), "turn.minion").reason).toBeNull();
    expect(playOut(table(1, [1, 1, 1]), bot(kind), "turn.minion").reason).toBeNull();
  });

  it("not when the bot would have ended the phase without the rule", () => {
    // It has bled, and a hunt would gain it nothing.
    const idle = table(3, [3], [{ bledThisTurn: true, blood: 5 }]);
    expect(breaks(idle, "hunt:A1")).toBe(true);
    expect(playOut(idle, bot("normal"), "turn.minion").reason).toBeNull();
  });

  it.each(BOTS)("the %s bot's line never depends on its hand", (kind) => {
    const ending = (hand: string[], blocker: Partial<MinionState>, bleed = 3): { id: string; reason: string | null } => {
      const s = table(3, [bleed], [blocker], (x) => {
        seat(x, "Alice").hand = hand.map((name, i) => ({ id: `h${i}`, name }));
      });
      const { engine, dp } = asked(s);
      const a = bot(kind);
      return { id: decide(a, engine, dp), reason: a.explain() };
    };
    const recruit = ["Tasha Morgan"];
    // Only a card in hand is held back: a line would give it away.
    const idle = { bledThisTurn: true, blood: 5 };
    expect(ending(recruit, idle, 1).id, "it would play the card without the rule").toMatch(/^play:Tasha Morgan/);
    expect(ending(recruit, idle)).toEqual({ id: "end", reason: null });
    expect(ending([], idle)).toEqual({ id: "end", reason: null });
    // A face-up action is held back: the same line, whatever the hand.
    expect(ending(recruit, {})).toEqual({ id: "end", reason: LINE });
    expect(ending([], {})).toEqual({ id: "end", reason: LINE });
  });

  it("the bleeds that it names are the ones on the table", () => {
    const s = table(3, [2, 1]);
    expect(predatorBleedsAt(s, "Alice").reduce((n, b) => n + b.amount, 0)).toBe(3);
  });
});
