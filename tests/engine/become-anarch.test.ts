/**
 * The rulebook's Become Anarch action (p. 24), and what a sect change does
 * (docs/anarchs-design.md §8.2).
 *
 * "Who can become Anarch: any ready untitled non-Anarch vampire. Cost: 2
 * blood, or 1 blood if the controller controls at least 1 other ready
 * Anarch." Undirected, at +1 stealth. The cost is set as the action is
 * announced (p. 25) and paid only if it succeeds (p. 27).
 *
 * In every fixture it is Alice's turn; her prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { ActionFrame, GameState, LegalOption, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth, viewFor } from "../../src/engine/index.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "./fixtures.ts";

const V1 = "anarch:V1";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

/** Alice's V1 is a ready untitled Camarilla vampire with 3 blood. */
function game(edit: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { sect: "camarilla", blood: 3 });
  state.seats[0]!.hand = [];
  edit(state);
  return { state, engine: new VtesEngine(state, testRegistry) };
}

/** Another ready Anarch of Alice's. */
const another = (over: Partial<MinionState> = {}) => (s: GameState): void => {
  s.seats[0]!.minions.push(makeMinion("V2", "Alice", { sect: "anarch", ...over }));
};

type Take = Extract<LegalOption, { kind: "takeAction" }>;
const option = (engine: VtesEngine, id = V1): Take | undefined =>
  engine.decision()!.options.find((o): o is Take => o.id === id && o.kind === "takeAction");

/** Answer every decision with `pass` until the action is over. */
function finish(engine: VtesEngine): void {
  for (let i = 0; i < 100; i++) {
    if (engine.state.frames.every((f) => f.kind === "turn")) return;
    const dp = engine.decision();
    if (!dp) throw new Error("the game ended");
    runTrace(engine, [[dp.seat, "pass"]]);
  }
  throw new Error("the action never ended");
}

describe("the Become Anarch action (p. 24)", () => {
  it("costs 2 blood, at +1 stealth, undirected, and makes the vampire Anarch", () => {
    const { state, engine } = game();
    expect(option(engine)).toMatchObject({ action: "becomeAnarch", minion: "V1", cost: { blood: 2 } });
    engine.choose(V1);
    const af = state.frames.find((f): f is ActionFrame => f.kind === "action")!;
    expect(af).toMatchObject({ actionKind: "becomeAnarch", directed: false, target: null });
    expect(currentStealth(state, af.actionId)).toBe(1);
    expect(must(state, "V1").locked).toBe(true);
    // Not paid yet: a cost is paid when the action succeeds (p. 27).
    expect(must(state, "V1").blood).toBe(3);
    // Undirected: prey, then predator, may block (p. 25).
    const asked: string[] = [];
    for (let i = 0; i < 100 && state.frames.some((f) => f.kind === "action"); i++) {
      const dp = engine.decision()!;
      if (dp.options.some((o) => o.kind === "declareBlock")) asked.push(dp.seat);
      runTrace(engine, [[dp.seat, "pass"]]);
    }
    expect(asked).toEqual(["Bob", "Carol"]);
    expect(must(state, "V1")).toMatchObject({ sect: "anarch", printedSect: "camarilla", blood: 1, locked: true });
    expect(state.eventLog.filter((e) => e.type === "MinionSectChanged")).toEqual([
      { type: "MinionSectChanged", minion: "V1", sect: "anarch" },
    ]);
    // It leaves no card, and there's nothing to take twice.
    expect(must(state, "V1").attached).toEqual([]);
    must(state, "V1").locked = false;
    expect(option(engine)).toBeUndefined();
  });

  it("costs 1 with another ready Anarch, and not with a torpid one or somebody else's", () => {
    expect(option(game(another()).engine)!.cost).toEqual({ blood: 1 });
    expect(option(game(another({ locked: true })).engine)!.cost).toEqual({ blood: 1 });
    expect(option(game(another({ inTorpor: true })).engine)!.cost).toEqual({ blood: 2 });
    expect(option(game((s) => (must(s, "W").sect = "anarch")).engine)!.cost).toEqual({ blood: 2 });
  });

  it("the cost is set at announcement (p. 25): losing the other Anarch doesn't raise it", () => {
    const { state, engine } = game(another());
    engine.choose(V1);
    must(state, "V2").inTorpor = true;
    finish(engine);
    expect(must(state, "V1")).toMatchObject({ sect: "anarch", blood: 2 });
  });

  it("is offered only to a vampire that can pay for it", () => {
    expect(option(game((s) => (must(s, "V1").blood = 2)).engine)).toBeDefined();
    expect(option(game((s) => (must(s, "V1").blood = 1)).engine)).toBeUndefined();
    const helped = game((s) => {
      must(s, "V1").blood = 1;
      another()(s);
    });
    expect(option(helped.engine)!.cost).toEqual({ blood: 1 });
  });

  it("NEGATIVE: not to an Anarch, a titled vampire, an ally, or a vampire that is locked or in torpor", () => {
    expect(option(game().engine)).toBeDefined();
    expect(option(game((s) => (must(s, "V1").sect = "anarch")).engine)).toBeUndefined();
    expect(option(game((s) => (must(s, "V1").title = "primogen")).engine)).toBeUndefined();
    expect(option(game((s) => (must(s, "V1").title = "votes1")).engine)).toBeUndefined();
    expect(option(game((s) => (must(s, "V1").locked = true)).engine)).toBeUndefined();
    expect(option(game((s) => (must(s, "V1").inTorpor = true)).engine)).toBeUndefined();
    const ally = game((s) => s.seats[0]!.minions.push(makeAlly("A1", "Alice", 3)));
    expect(option(ally.engine)).toBeDefined();
    expect(option(ally.engine, "anarch:A1")).toBeUndefined();
  });

  it("NEGATIVE: not while another vampire has a mandatory hunt to take (p. 21)", () => {
    const { engine } = game((s) => s.seats[0]!.minions.push(makeMinion("V2", "Alice", { blood: 0 })));
    const ids = engine.decision()!.options.map((o) => o.id);
    expect(ids).toContain("hunt:V2");
    expect(ids).not.toContain(V1);
  });

  it("a vampire with a dormant title counts as untitled [ANK 20190211], so it's offered", () => {
    const dormant = game((s) => Object.assign(must(s, "V1"), { title: "prince", sect: "sabbat" }));
    expect(option(dormant.engine)).toBeDefined();
  });

  it("blocked: no blood is paid and the sect stays (p. 27)", () => {
    const { state, engine } = game((s) => {
      must(s, "W").blood = 3;
      must(s, "W").attached.push({
        card: { id: "i1", name: "Test Eyes" },
        locked: false,
        usedThisPhase: false,
        statics: { intercept: 1 },
        tags: [],
      });
    });
    engine.choose(V1);
    for (let i = 0; i < 100 && state.frames.some((f) => f.kind === "action"); i++) {
      const dp = engine.decision()!;
      const block = dp.options.find((o) => o.id === "block:W");
      const strike = dp.options.find((o) => o.id === "strike:hand");
      engine.choose((block ?? strike ?? dp.options.find((o) => o.id === "pass"))!.id);
    }
    expect(state.eventLog.some((e) => e.type === "CombatBegan")).toBe(true);
    expect(must(state, "V1").sect).toBe("camarilla");
    // One hand strike of damage, and no cost.
    expect(must(state, "V1").blood).toBe(2);
    expect(state.eventLog.some((e) => e.type === "MinionSectChanged")).toBe(false);
  });

  it("is told in the log", () => {
    const { state, engine } = game();
    engine.choose(V1);
    finish(engine);
    const lines = state.eventLog.map((e) => narrate(e, state)?.text ?? "");
    expect(lines).toContain("Alice's V1 tries to become Anarch.");
    expect(lines).toContain("V1 becomes Anarch.");
  });
});

describe("what it's worth to a bot", () => {
  /** What the bot does first with this table. */
  function first(edit: (s: GameState) => void): string {
    const { state, engine } = game((s) => {
      must(s, "V1").bledThisTurn = true;
      edit(s);
    });
    const dp = engine.decision()!;
    return new HeuristicAgent({ seed: 1 }).decide(dp, dp.options, viewFor(state, "Alice"));
  }

  it("counts the hand and table cards that need an Anarch, and none with another ready Anarch", () => {
    const hand = [{ id: "bs", name: "Border Skirmish" }, { id: "c1", name: "Conditioning" }];
    const gain = (edit: (s: GameState) => void): number | undefined =>
      option(game((s) => ((s.seats[0]!.hand = [...hand]), edit(s))).engine)!.sectGain;
    expect(gain(() => {})).toBe(1);
    expect(gain((s) => (s.seats[0]!.hand = [hand[1]!]))).toBe(0);
    expect(gain(another())).toBe(0);
    // A card that this vampire has no Discipline for isn't a gain.
    expect(gain((s) => (s.seats[0]!.hand = [{ id: "sk", name: "Skullduggery" }]))).toBe(0);
  });

  it("takes it for a card it turns on, and never for nothing", () => {
    expect(first((s) => s.seats[0]!.hand.push({ id: "bs", name: "Border Skirmish" }))).toBe(V1);
    expect(first(() => {})).not.toBe(V1);
  });
});
