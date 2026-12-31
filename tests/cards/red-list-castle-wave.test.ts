/**
 * Bundle J, wave J7 (docs/red-list-design.md §1, §8): Heidelberg Castle,
 * Germany (100908), and Rabbat, The Sewer Goddess (201147).
 *
 * Alice (V1) preys on Bob (W and M), who preys on Carol (N). Everybody has 10
 * pool and a library. Bob has the castle, so that Alice's and Carol's actions
 * end in the window it opens.
 */

import { describe, expect, it, vi } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { ActionFrame, GameState, MinionState, TurnFrame } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { askFor } from "../../src/ui/bars.ts";
import { phaseTipFor } from "../../src/ui/phasetips.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, combat, combatOver, drive, events, give, ids, must, offered, pick, seat, stock, strikeTime,
} from "./block-combat.ts";

const CASTLE = "Heidelberg Castle, Germany";
const RABBAT = "Rabbat, The Sewer Goddess (G4)";
const USE = `ability:${CASTLE}:hc:between:`;
const ASK = `choice:${CASTLE}:hc:pairMoves:`;
const BETWEEN = "turn.betweenActions";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
const as = (id: string, over: Partial<MinionState>): Tweak => (s) => void Object.assign(must(s, id), over);
const vamp = (id: string, who: string, over: Partial<MinionState> = {}): Tweak => (s) =>
  void seat(s, who).minions.push(makeMinion(id, who, { capacity: 6, blood: 3, ...over }));
const libraries: Tweak = (s) => s.seats.forEach((x) => stock(s, x.id, 30));
const castle = (who: string): Tweak => (s) =>
  void seat(s, who).permanents.push({
    card: { id: "hc", name: CASTLE },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [...(testRegistry[CASTLE]!.permanentTags ?? [])],
  });
const wears = (id: string, card: string, name: string, over = {}): Tweak => (s) => void attach(s, id, card, name, over);
const turn = (s: GameState): TurnFrame => s.frames[0] as TurnFrame;
const phase = (p: TurnFrame["phase"], who = "Alice"): Tweak => (s) =>
  void Object.assign(turn(s), { phase: p, seat: who, masterActionsLeft: 1 });
const action = (s: GameState): ActionFrame | undefined => s.frames.find((f): f is ActionFrame => f.kind === "action");
const carried = (s: GameState, id: string): string[] => must(s, id).attached.map((p) => p.card.id).sort();
const pool = (s: GameState, who: string): number => seat(s, who).pool;
const isLocked = (s: GameState, who: string): boolean =>
  seat(s, who).permanents.find((p) => p.card.id === "hc")!.locked;
const between = (engine: VtesEngine, who: string) => (): boolean =>
  engine.decision()?.window === BETWEEN && engine.decision()?.seat === who;
const nextPhaseOption = (engine: VtesEngine, who: string) => (): boolean =>
  engine.decision()?.window === "turn.minion" && engine.decision()?.seat === who;
const start = (tweak: Tweak) => board(all(libraries, tweak));
const agent = (): HeuristicAgent => new HeuristicAgent({ seed: 4 });
const bot = (engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return agent().decide(dp, dp.options, viewFor(engine.state, dp.seat));
};

// ---------------------------------------------------------------------------

describe("Heidelberg Castle, Germany (100908): what moves", () => {
  /** Alice's master phase, with the castle, V1 (7 of 8), and V2 (3 of 6). */
  const mine = (tweak: Tweak = () => {}) => start(all(castle("Alice"), vamp("V2", "Alice"), phase("master"), tweak));
  const open = (tweak: Tweak = () => {}) => {
    const x = mine(tweak);
    pick(x.engine, `${USE}V1:V2`);
    return x;
  };

  it("is a unique location for 2 pool", () => {
    const h = testRegistry[CASTLE]!;
    expect([h.poolCost, h.isUnique, h.permanentTags]).toEqual([2, true, ["location"]]);
    const { state, engine } = start(all(phase("master"), (s) => give(s, "Alice", CASTLE)));
    pick(engine, `play:${CASTLE}`);
    drive(engine, () => seat(state, "Alice").permanents.length > 0);
    expect(pool(state, "Alice")).toBe(8);
  });

  it("one lock moves blood, two equipment, and a retainer, some each way, all at once", () => {
    const { state, engine } = open(all(
      wears("V1", "gun", ".44 Magnum"), wears("V1", "vest", "Flak Jacket", { locked: true }),
      wears("V2", "bird", "Raven Spy", { life: 1, counters: 3 }),
    ));
    expect(isLocked(state, "Alice")).toBe(true);
    // Nothing moved yet, so there is no "done", and no way out.
    expect(ids(engine)).not.toContain(`${ASK}done`);
    expect(ids(engine)).not.toContain("pass");
    pick(engine, `${ASK}gun`);
    pick(engine, `${ASK}bird`);
    pick(engine, `${ASK}ab:2`);
    pick(engine, `${ASK}vest`);
    expect([carried(state, "V1"), carried(state, "V2"), blood(state, "V1")]).toEqual([["gun", "vest"], ["bird"], 7]);
    // Each card once, and blood once each way.
    expect(ids(engine).filter((x) => x.startsWith(ASK))).toEqual([`${ASK}ba:1`, `${ASK}ba:2`, `${ASK}ba:3`, `${ASK}done`]);
    pick(engine, `${ASK}done`);
    expect([carried(state, "V1"), carried(state, "V2")]).toEqual([["bird"], ["gun", "vest"]]);
    expect([blood(state, "V1"), blood(state, "V2")]).toEqual([5, 5]);
    // A moved card keeps its lock, its life, and its counters.
    expect(must(state, "V2").attached.find((p) => p.card.id === "vest")!.locked).toBe(true);
    expect(must(state, "V1").attached[0]).toMatchObject({ life: 1, counters: 3 });
    expect(offered(engine, USE)).toBe(false);
  });

  it("asks nothing more once everything that can move has moved", () => {
    const { state, engine } = open(all(as("V1", { blood: 0 }), as("V2", { blood: 1 })));
    expect(ids(engine)).toEqual([`${ASK}ba:1`]);
    pick(engine, `${ASK}ba:1`);
    expect([blood(state, "V1"), blood(state, "V2"), state.frames.length]).toEqual([1, 0, 1]);
  });

  it("moves more blood than the target can hold, and the rest goes to the blood bank [ANK 20170804]", () => {
    const { state, engine } = open(as("V2", { blood: 6 }));
    pick(engine, `${ASK}ab:7`);
    pick(engine, `${ASK}done`);
    expect([blood(state, "V1"), blood(state, "V2")]).toEqual([0, 6]);
  });

  it("NEGATIVE: gives no equipment or retainer to a vampire that can't have one [LSJ 19980831]", () => {
    const cards = (tweak: Tweak): string[] =>
      ids(open(all(wears("V1", "gun", ".44 Magnum"), wears("V1", "muse", "Childling Muse", { life: 1 }), tweak)).engine)
        .flatMap((x) => (/:(gun|muse)$/.exec(x)?.[1] ?? []));
    const enkidu: Tweak = (s) => asVampire(s, "V2", "Enkidu, The Noah (G4)");
    expect(cards(() => {})).toEqual(["gun", "muse"]);
    // He can have a retainer. A minion that can have neither gets neither.
    expect(cards(enkidu)).toEqual(["muse"]);
    expect(cards(all(enkidu, (s) => void (must(s, "V2").attached[0]!.statics = { cannotBeEquipped: { retainers: true } })))).toEqual([]);
    // The Ring's bearer can't have a card that requires Malkavian.
    expect(cards(wears("V2", "ring", "Martinelli's Ring"))).toEqual(["gun"]);
    // Nor a second one of what a minion can have only one of.
    expect(cards(all(wears("V1", "lap", "Laptop Computer"), wears("V2", "lap2", "Laptop Computer")))).toEqual(["gun", "muse"]);
  });

  it("two cards that a minion can have only one of change places, and neither moves alone", () => {
    const { state, engine } = open(all(wears("V1", "j1", "Leather Jacket"), wears("V2", "j2", "Leather Jacket")));
    expect(ids(engine).filter((x) => /:j\d/.test(x))).toEqual([`${ASK}j1:j2`]);
    pick(engine, `${ASK}j1:j2`);
    pick(engine, `${ASK}done`);
    expect([carried(state, "V1"), carried(state, "V2")]).toEqual([["j2"], ["j1"]]);
  });

  it("NEGATIVE: only ready vampires, only yours, only with something to move, and only unlocked", () => {
    const uses = (tweak: Tweak): string[] => ids(mine(tweak).engine).filter((x) => x.startsWith(USE));
    const ally: Tweak = (s) => void seat(s, "Alice").minions.push(makeAlly("A", "Alice", 2));
    expect(uses(all(vamp("V3", "Alice"), ally))).toEqual([`${USE}V1:V2`, `${USE}V1:V3`, `${USE}V2:V3`]);
    expect(uses(as("V2", { inTorpor: true }))).toEqual([]);
    expect(uses(all(as("V1", { blood: 0 }), as("V2", { blood: 0 })))).toEqual([]);
    expect(uses((s) => void (seat(s, "Alice").permanents[0]!.locked = true))).toEqual([]);
  });
});

describe("Heidelberg Castle, Germany (100908): when", () => {
  const bobs = (tweak: Tweak = () => {}) => start(all(castle("Bob"), as("W", { capacity: 6, blood: 3 }), tweak));

  it("in your own master, minion, and discard phases, a hungry vampire's hunt still owed included", () => {
    const own = (p: TurnFrame["phase"], tweak: Tweak = () => {}) =>
      start(all(castle("Alice"), vamp("V2", "Alice"), phase(p), tweak));
    expect(offered(own("master").engine, USE)).toBe(true);
    expect(offered(own("minion").engine, USE)).toBe(true);
    const discard = own("minion");
    drive(discard.engine, () => turn(discard.state).phase === "discard", ["end"]);
    expect(offered(discard.engine, USE)).toBe(true);
    // Your own minion phase has the option, so the window isn't for you.
    const acted = own("minion");
    pick(acted.engine, "hunt:V1");
    drive(acted.engine, () => action(acted.state) === undefined);
    expect(acted.engine.decision()!.window).toBe("turn.minion");
    expect(offered(acted.engine, USE)).toBe(true);
    // Mandatory actions come before other actions (p. 19), and this isn't one.
    const hungry = own("minion", as("V2", { blood: 0 }));
    expect(ids(hungry.engine)).toEqual(["hunt:V2", `${USE}V1:V2`]);
    pick(hungry.engine, USE);
    pick(hungry.engine, `${ASK}ab:3`);
    expect(ids(hungry.engine)).toContain("bleed:V2");
  });

  it("between two actions of another Methuselah, once, before the next one [ANK 20210608]", () => {
    const { state, engine } = bobs(vamp("V2", "Alice"));
    pick(engine, "hunt:V1");
    drive(engine, between(engine, "Bob"));
    expect(action(state)).toBeUndefined();
    expect(ids(engine)).toEqual([`${USE}W:M`, "pass"]);
    pick(engine, "pass");
    // Bob was asked once. It's Alice's phase again.
    expect(nextPhaseOption(engine, "Alice")()).toBe(true);
    expect(turn(state).betweenActions).toBeUndefined();
    pick(engine, "hunt:V2");
    drive(engine, between(engine, "Bob"));
    pick(engine, USE);
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, `${ASK}ba:4`);
    pick(engine, `${ASK}done`);
    expect([blood(state, "W"), blood(state, "M")]).toEqual([6, 3]);
    expect(nextPhaseOption(engine, "Alice")()).toBe(true);
  });

  it("NEGATIVE: never during an action, whoever's it is", () => {
    const { state, engine } = bobs(vamp("V2", "Alice"));
    pick(engine, "bleed:V1");
    drive(engine, () => {
      if (action(state)) expect(offered(engine, USE)).toBe(false);
      return action(state) === undefined;
    }, ["block:M"]);
    expect(between(engine, "Bob")()).toBe(true);
  });

  it("NEGATIVE: not between a diablerie and its blood hunt [LSJ 20090722-2]", () => {
    const { state, engine } = bobs(all(vamp("V2", "Alice"), as("N", { inTorpor: true, blood: 2 })));
    pick(engine, "diablerize:V1:N");
    let hunted = false;
    drive(engine, () => {
      const hunt = state.frames.some((f) => f.kind === "referendum" && f.variant === "bloodHunt");
      if (between(engine, "Bob")()) return true;
      hunted ||= hunt;
      return false;
    });
    expect(hunted).toBe(true);
    expect(state.frames.length).toBe(1);
  });

  it("NEGATIVE: not before the combats that an action queued [ANK 20170918-2]", () => {
    const { state, engine } = bobs(vamp("V2", "Alice"));
    pick(engine, "hunt:V1");
    drive(engine, () => action(state)?.step === "B" || action(state)?.step === "C" || engine.decision()!.seat === "Alice");
    action(state)!.queuedCombats.push({ a: "V1", b: "M" });
    drive(engine, () => combat(state) !== undefined || between(engine, "Bob")());
    expect(combat(state)).toBeDefined();
    drive(engine, between(engine, "Bob"));
    expect(combat(state)).toBeUndefined();
  });

  it("NEGATIVE: nobody is asked with nothing to move, a locked castle, or a seat that is out", () => {
    const asked = (tweak: Tweak): boolean => {
      const { engine } = bobs(all(vamp("V2", "Alice"), tweak));
      pick(engine, "hunt:V1");
      let seen = false;
      drive(engine, () => {
        seen ||= engine.decision()!.window === BETWEEN;
        return seen || nextPhaseOption(engine, "Alice")();
      });
      return seen;
    };
    expect(asked(() => {})).toBe(true);
    expect(asked(all(as("W", { blood: 0 }), as("M", { blood: 0 })))).toBe(false);
    expect(asked((s) => void (seat(s, "Bob").permanents[0]!.locked = true))).toBe(false);
    expect(asked(as("W", { inTorpor: true }))).toBe(false);
  });

  it("asks each Methuselah with a card for it, clockwise from the acting one", () => {
    // The castle is unique, so Carol's is a card of another name.
    const twin = "Another Castle";
    const { state } = bobs(all(castle("Carol"), vamp("N2", "Carol"), vamp("V2", "Alice"), (s) => {
      seat(s, "Carol").permanents[0]!.card = { id: "hc2", name: twin };
    }));
    const engine = new VtesEngine(state, { ...testRegistry, [twin]: { ...testRegistry[CASTLE]!, name: twin } });
    pick(engine, "hunt:V1");
    const order: string[] = [];
    drive(engine, () => {
      const dp = engine.decision()!;
      if (dp.window === BETWEEN) order.push(dp.seat);
      return nextPhaseOption(engine, "Alice")();
    });
    expect(order).toEqual(["Bob", "Carol"]);
  });

  it("offers no other card in play there, and no counter's option", () => {
    // Ennoia's Theater is offered in most windows. It isn't offered here.
    const theater: Tweak = (s) =>
      void seat(s, "Bob").permanents.push({
        card: { id: "et", name: "Ennoia's Theater" }, locked: false, usedThisPhase: false, statics: {},
        tags: [...(testRegistry["Ennoia's Theater"]!.permanentTags ?? [])],
      });
    const { engine } = bobs(all(theater, vamp("V2", "Alice")));
    pick(engine, "hunt:V1");
    drive(engine, between(engine, "Bob"));
    expect(ids(engine)).toEqual([`${USE}W:M`, "pass"]);
  });

  it("a table without a castle asks the same questions, option for option", () => {
    // Bob's other location is there either way, with the window's own code
    // taken out by a registry whose cards never opt in.
    const play = (optIn: boolean): string[] => {
      const registry = optIn
        ? testRegistry
        : Object.fromEntries(Object.entries(testRegistry).map(([n, h]) => [n, h.abilityBetweenActions ? { ...h, abilityBetweenActions: false } : h]));
      const { state } = start(all(vamp("V2", "Alice"), vamp("N2", "Carol")));
      const engine = new VtesEngine(structuredClone(state), registry);
      const seen: string[] = [];
      for (let i = 0; i < 400; i++) {
        const dp = engine.decision();
        if (!dp) break;
        seen.push(`${dp.seat} ${dp.window} ${dp.options.map((o) => o.id).join(" ")}`);
        const pickOne = dp.options.find((o) => o.id.startsWith("hunt:") || o.id.startsWith("bleed:")) ?? dp.options[i % dp.options.length]!;
        engine.choose(pickOne.id);
      }
      return seen;
    };
    const seen = play(true);
    expect(seen.length).toBeGreaterThan(100);
    expect(seen.some((x) => x.includes(BETWEEN))).toBe(false);
    expect(seen).toEqual(play(false));
  });

  it("a game saved in the window, or in the middle of the moves, goes on the same way", () => {
    const { state, engine } = bobs(vamp("V2", "Alice"));
    const twin = (): VtesEngine => new VtesEngine(JSON.parse(JSON.stringify(state)) as GameState, testRegistry);
    pick(engine, "hunt:V1");
    drive(engine, between(engine, "Bob"));
    expect(ids(twin())).toEqual(ids(engine));
    pick(engine, USE);
    pick(engine, `${ASK}ab:1`);
    const copy = twin();
    expect(ids(copy)).toEqual(ids(engine));
    copy.choose(`${ASK}done`);
    engine.choose(`${ASK}done`);
    expect(copy.state.seats).toEqual(state.seats);
    // A game saved before the window existed has no such field.
    const old = JSON.parse(JSON.stringify(start(castle("Bob")).state)) as GameState;
    expect("betweenActions" in turn(old)).toBe(false);
    expect(new VtesEngine(old, testRegistry).decision()!.window).toBe("turn.minion");
  });

  it("the table says what the window is", () => {
    const { state, engine } = bobs(vamp("V2", "Alice"));
    pick(engine, "hunt:V1");
    drive(engine, between(engine, "Bob"));
    const dp = engine.decision()!;
    expect(askFor(state, dp).q).toBe("Use anything between actions?");
    expect(phaseTipFor(state, dp, "Bob", true)?.text).toMatch(/^Between actions/);
  });

  describe("a bot", () => {
    /** Bob's bot in the window after Alice's hunt, to the end of it. */
    const run = (tweak: Tweak): { state: GameState; answers: string[] } => {
      const { state, engine } = bobs(all(vamp("V2", "Alice"), tweak));
      pick(engine, "hunt:V1");
      drive(engine, between(engine, "Bob"));
      const answers: string[] = [];
      while (engine.decision()!.seat === "Bob" && answers.length < 20) {
        const id = bot(engine);
        answers.push(id);
        engine.choose(id);
      }
      return { state, answers };
    };

    it("feeds a vampire that is about to have to hunt, with half the difference", () => {
      const { state, answers } = run(all(as("W", { blood: 0 }), as("M", { blood: 7 }), wears("M", "gun", ".44 Magnum")));
      expect(answers).toEqual([`${USE}W:M`, `${ASK}ba:3`, `${ASK}done`]);
      expect(carried(state, "M")).toEqual(["gun"]);
      expect([blood(state, "W"), blood(state, "M")]).toEqual([3, 4]);
    });

    it("gives a locked vampire's gear to one that can block", () => {
      const { state, answers } = run(all(as("M", { locked: true }), wears("M", "gun", ".44 Magnum"), wears("M", "vest", "Flak Jacket")));
      expect(answers).toHaveLength(4);
      expect([carried(state, "W"), carried(state, "M")]).toEqual([["gun", "vest"], []]);
    });

    it("passes when nothing is worth moving", () => {
      expect(run(() => {}).answers).toEqual(["pass"]);
      expect(run(wears("M", "gun", ".44 Magnum")).answers).toEqual(["pass"]);
    });
  });
});

// ---------------------------------------------------------------------------

describe("Rabbat, The Sewer Goddess (201147)", () => {
  const rabbat = (id: string): Tweak => (s) => asVampire(s, id, RABBAT);

  it("is Red List, and can't take a directed action", () => {
    const table = (tweak: Tweak) => start(all(
      vamp("V2", "Alice", { inTorpor: true }), as("V1", { blood: 7, disciplines: { dom: "superior", pre: "superior", pot: "superior" } }),
      as("N", { inTorpor: true }), as("W", { redList: true }), (s) => {
        if (turn(s).kind === "turn") turn(s).redListMarked = ["W"];
        give(s, "Alice", "Governor", "Bum's Rush", "Entrancement", "Kine Resources Contested", ".44 Magnum");
      }, tweak,
    ));
    const free = ids(table(() => {}).engine);
    const hers = ids(table(rabbat("V1")).engine);
    const lost = free.filter((x) => !hers.includes(x));
    expect(testRegistry[RABBAT]!.permanentTags).toContain("redList");
    // A bleed, a rush, Ⓓ cards, and a diablerie of a rival's vampire.
    expect(lost.map((x) => x.split(":").slice(0, 2).join(":"))).toEqual(
      expect.arrayContaining(["bleed:V1", "diablerize:V1", "rescue:V1", "play:Bum's Rush", "redlist:rush"]),
    );
    // What isn't directed stays: a hunt, equipping, a vote, and your own vampire.
    for (const kept of ["hunt:V1", "play:.44 Magnum", "play:Kine Resources Contested", "rescue:V1:V2", "diablerize:V1:V2"]) {
      expect(hers.some((x) => x.startsWith(kept)), kept).toBe(true);
    }
    expect(hers.some((x) => x.startsWith("rescue:V1:N") || x.startsWith("diablerize:V1:N"))).toBe(false);
  });

  it("a hand card says why she can't play it, and another minion still can", () => {
    const { engine } = start(all(rabbat("V1"), as("V1", { disciplines: { pot: "superior" } }), vamp("V2", "Alice", { disciplines: { pot: "superior" } }), (s) =>
      give(s, "Alice", "Bum's Rush")));
    const rushes = ids(engine).filter((x) => x.startsWith("play:Bum's Rush")).map((x) => x.split(":").slice(3, 5).join(">"));
    // An action at your own minion isn't directed (p. 25).
    expect(rushes.sort()).toEqual(["V1>V2", "V2>M", "V2>N", "V2>V1", "V2>W"]);
    expect(ids(engine)).toContain("bleed:V2");
    const alone = start(all(rabbat("V1"), (s) => give(s, "Alice", "Bum's Rush")));
    expect(offered(alone.engine, "play:Bum's Rush")).toBe(false);
    const told = alone.engine.decision()!;
    expect(Object.values(told.unplayable ?? {}).map((r) => r.detail)).toEqual(["a minion that can't take directed actions"]);
  });

  // Each of her options is tried on a copy of the game. A copy that looks its
  // option up by id asks every card for its options again, once for each
  // target (docs/option-listing-cost-design.md).
  it("trying her options doesn't ask the hand for its options again", () => {
    const { engine } = start(all(rabbat("V1"), as("V1", { disciplines: { pot: "superior" } }), vamp("V2", "Alice"), (s) =>
      give(s, "Alice", "Bum's Rush")));
    const asked = vi.spyOn(testRegistry["Bum's Rush"]!, "options");
    try {
      const hers = ids(engine).filter((x) => x.startsWith("play:Bum's Rush:") && x.split(":")[3] === "V1");
      // M, N, and W were tried and dropped, and V2 was tried and kept.
      expect(hers.map((x) => x.split(":")[4])).toEqual(["V2"]);
      expect(asked).toHaveBeenCalledTimes(1);
    } finally {
      asked.mockRestore();
    }
  });

  it("blocks an action at her or at a card on her, and nothing else", () => {
    const blocks = (tweak: Tweak, act: string): boolean => {
      const { state, engine } = start(all(rabbat("M"), wears("M", "gun", ".44 Magnum"), tweak));
      pick(engine, act);
      // A card is announced after its as-played period.
      drive(engine, () => action(state) !== undefined);
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "block:M");
        return seen || action(state) === undefined || combat(state) !== undefined;
      });
      return seen;
    };
    expect(blocks(() => {}, "bleed:V1")).toBe(false);
    expect(blocks(() => {}, "hunt:V1")).toBe(false);
    const rush: Tweak = (s) => give(s, "Alice", "Bum's Rush");
    expect(blocks(rush, "play:Bum's Rush:basic:V1:M")).toBe(true);
    expect(blocks(rush, "play:Bum's Rush:basic:V1:W")).toBe(false);
    // Alexis steals equipment as a Ⓓ action.
    const thief: Tweak = all((s) => asVampire(s, "V1", "Alexis Sorokin (G4)"), wears("W", "vest", "Flak Jacket"));
    const theft = ids(start(all(rabbat("M"), wears("M", "gun", ".44 Magnum"), thief)).engine).filter((x) => x.startsWith("act:Alexis"));
    const of = (card: string): string => theft.find((x) => x.includes(`:${card}`)) ?? `no theft of ${card} in ${theft.join()}`;
    expect(blocks(thief, of("gun"))).toBe(true);
    expect(blocks(thief, of("vest"))).toBe(false);
  });

  const STRIKE = `ability:${RABBAT}:V1:strike`;
  /** W blocks Rabbat's hunt, or an ally does. */
  const fight = (tweak: Tweak = () => {}, blocker = "M") => {
    const x = start(all(rabbat("V1"), (s) => void attach(s, blocker, "i1", "Jaroslav Pascek (G3)"), tweak));
    pick(x.engine, "hunt:V1");
    drive(x.engine, () => combat(x.state) !== undefined, [`block:${blocker}`]);
    return x;
  };

  it("sends a vampire to torpor as a strike, with no damage", () => {
    const { state, engine } = fight();
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STRIKE);
    drive(engine, combatOver(state));
    expect([must(state, "M").inTorpor, blood(state, "M")]).toEqual([true, 7]);
    expect(events(state, "DamageInflicted").filter((e) => e.minion === "M")).toEqual([]);
  });

  it("burns an ally", () => {
    const ally: Tweak = (s) => void seat(s, "Bob").minions.push(makeAlly("A", "Bob", 5));
    const x = start(all(rabbat("V1"), ally, (s) => void attach(s, "A", "i1", "Jaroslav Pascek (G3)")));
    pick(x.engine, "hunt:V1");
    drive(x.engine, () => combat(x.state) !== undefined, ["block:A"]);
    drive(x.engine, strikeTime(x.engine, "Alice"));
    pick(x.engine, STRIKE);
    drive(x.engine, combatOver(x.state));
    expect(seat(x.state, "Bob").minions.map((m) => m.id)).toEqual(["W", "M"]);
  });

  it("NEGATIVE: isn't offered at long range or as a hand strike, and doesn't reach there", () => {
    const { state, engine } = fight();
    drive(engine, strikeTime(engine, "Alice"));
    const strike = (): boolean => offered(engine, STRIKE);
    expect(strike()).toBe(true);
    const dp = engine.decision()!;
    expect("strikeReaches" in dp.options.find((o) => o.id.startsWith(STRIKE))!).toBe(false);
    combat(state)!.range = "long";
    expect(strike()).toBe(false);
    combat(state)!.range = "close";
    combat(state)!.handStrikesOnly = true;
    expect(strike()).toBe(false);
  });

  it("NEGATIVE: a dodge stops it", () => {
    const { state, engine } = fight(all((s) => give(s, "Bob", "Flash"), as("M", { disciplines: { cel: "superior" } })));
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STRIKE);
    combat(state)!.strikes.opposing = {
      source: "hand", name: "dodge", handBonus: 0, damage: 0, ranged: false, combatEnds: false,
      unlockSelf: false, dodge: true, aggravated: false, stealBlood: 0,
    };
    drive(engine, combatOver(state));
    expect(must(state, "M").inTorpor).toBe(false);
  });

  it("a bot takes the strike", () => {
    const { engine } = fight();
    drive(engine, strikeTime(engine, "Alice"));
    expect(bot(engine)).toBe(STRIKE);
  });

  const HUNT = `choice:${RABBAT}:V1:huntToPool:`;
  /** Rabbat hunts, up to the question or the end of the hunt. */
  const hunt = (tweak: Tweak = () => {}) => {
    const x = start(all(rabbat("V1"), as("V1", { blood: 3 }), tweak));
    pick(x.engine, "hunt:V1");
    drive(x.engine, () => offered(x.engine, HUNT) || action(x.state) === undefined);
    return x;
  };

  it("1 blood of the hunt goes to the pool, or she keeps it all", () => {
    const { state, engine } = hunt(vamp("V9", "Alice"));
    expect(ids(engine)).toEqual([`${HUNT}pool`, `${HUNT}keep`]);
    // Nothing has been gained yet.
    expect(blood(state, "V1")).toBe(3);
    pick(engine, `${HUNT}pool`);
    drive(engine, () => action(state) === undefined);
    expect([pool(state, "Alice"), blood(state, "V1")]).toEqual([11, 3]);
    const kept = hunt();
    pick(kept.engine, `${HUNT}keep`);
    drive(kept.engine, () => action(kept.state) === undefined);
    expect([pool(kept.state, "Alice"), blood(kept.state, "V1")]).toEqual([10, 4]);
  });

  it("only 1, whatever the hunt is worth, and at full capacity too [LSJ 20050331]", () => {
    const more = hunt((s) => void (must(s, "V1").attached[0]!.statics = { ...must(s, "V1").attached[0]!.statics, hunt: 2 }));
    pick(more.engine, `${HUNT}pool`);
    drive(more.engine, () => action(more.state) === undefined);
    expect([pool(more.state, "Alice"), blood(more.state, "V1")]).toEqual([11, 5]);
    const full = hunt(as("V1", { blood: 8 }));
    pick(full.engine, `${HUNT}pool`);
    drive(full.engine, () => action(full.state) === undefined);
    expect([pool(full.state, "Alice"), blood(full.state, "V1")]).toEqual([11, 8]);
  });

  it("NEGATIVE: a hunt that is blocked or gains nothing asks nothing, and nobody else's hunt does", () => {
    const run = (tweak: Tweak, who = "V1", midway: Tweak = () => {}): boolean => {
      const { state, engine } = start(all(rabbat("V1"), vamp("V2", "Alice"), tweak));
      pick(engine, `hunt:${who}`);
      midway(state);
      let asked = false;
      drive(engine, () => {
        asked ||= offered(engine, HUNT);
        return action(state) === undefined;
      }, ["block:M"]);
      expect(pool(state, "Alice")).toBe(asked ? 11 : 10);
      return asked;
    };
    expect(run(() => {})).toBe(true);
    expect(run(() => {}, "V2")).toBe(false);
    expect(run((s) => void attach(s, "M", "i1", "Jaroslav Pascek (G3)"))).toBe(false);
    expect(run(() => {}, "V1", (s) => void (action(s)!.huntGainsNoBlood = true))).toBe(false);
  });

  it("a bot takes the pool, unless she needs the blood", () => {
    expect(bot(hunt().engine)).toBe(`${HUNT}pool`);
    expect(bot(hunt(as("V1", { blood: 0 })).engine)).toBe(`${HUNT}keep`);
  });
});
