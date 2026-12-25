/**
 * What a bot pays attention to when it picks an action
 * (docs/ai-action-prices-design.md).
 *
 * A bleed card used to be priced for the bleed it ADDS, so it lost to the
 * plain bleed it improves on, and bots held their bleed cards all game.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import { currentBleed } from "../../src/engine/index.ts";
import type { GameState, LegalOption, MinionState } from "../../src/engine/index.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type Play = Extract<LegalOption, { kind: "playCard" }>;

/** Alice's V1, with one card in hand and `extra` bleed from a card on it. */
function game(card: string, v1: Partial<MinionState>, extra = 0): GameState {
  const state = threeSeatGame();
  const alice = state.seats[0]!;
  alice.hand = [{ id: "c", name: card }];
  Object.assign(alice.minions[0]!, { blood: 4 }, v1);
  if (extra > 0) {
    alice.minions[0]!.attached.push({
      card: { id: "hc", name: "hc" },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: { bleed: extra },
      tags: [],
    });
  }
  return state;
}

function plays(engine: VtesEngine): Play[] {
  return engine.decision()!.options.filter((o): o is Play => o.kind === "playCard");
}

function choice(engine: VtesEngine): string {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 1 }).decide(dp, dp.options, viewFor(engine.state, dp.seat));
}

describe("an action card that bleeds reports its whole bleed", () => {
  it("matches what the action announces at, attached cards included", () => {
    const engine = new VtesEngine(game("Enchant Kindred", { disciplines: { pre: "basic" } }, 2), testRegistry);
    const [play, ...others] = plays(engine);
    expect(others).toEqual([]);
    expect(play!.bleed).toBe(4); // 1 printed, 2 attached, 1 from the card

    engine.choose(play!.id);
    for (let i = 0; i < 10 && !engine.state.frames.some((f) => f.kind === "action"); i++) {
      engine.choose("pass");
    }
    const af = engine.state.frames.find((f) => f.kind === "action");
    expect(af).toBeDefined();
    expect(currentBleed(engine.state, af as never)).toBe(play!.bleed);
  });

  it("stops at the card's cap (Speed of Thought)", () => {
    const engine = new VtesEngine(game("Speed of Thought", { disciplines: { cel: "basic" } }, 2), testRegistry);
    expect(plays(engine).map((o) => o.bleed)).toEqual([1]);
  });

  it("NEGATIVE SPACE: a mode that doesn't bleed reports nothing", () => {
    const state = game("Govern the Unaligned", { disciplines: { dom: "superior" }, capacity: 8 });
    state.seats[0]!.uncontrolled.push({
      card: makeMinion("U", "Alice", { capacity: 3, blood: 0 }),
      counters: 0,
    });
    const byMode = new Map(plays(new VtesEngine(state, testRegistry)).map((o) => [o.mode, o]));
    expect(byMode.get("basic")?.bleed).toBe(3);
    expect(byMode.has("superior")).toBe(true);
    expect(byMode.get("superior")).not.toHaveProperty("bleed");
  });
});

describe("a bot prices a bleed card as the bleed it is", () => {
  it("plays it over the plain bleed it improves on", () => {
    const engine = new VtesEngine(game("Enchant Kindred", { disciplines: { pre: "basic" } }), testRegistry);
    expect(engine.decision()!.options.map((o) => o.id)).toContain("bleed:V1");
    expect(choice(engine)).toMatch(/^play:Enchant Kindred:basic:V1/);
  });

  it("pays a blood for two more bleed, but not the vampire's last blood", () => {
    const at = (blood: number): VtesEngine =>
      new VtesEngine(game("Govern the Unaligned", { disciplines: { dom: "basic" }, blood }), testRegistry);
    expect(choice(at(2))).toMatch(/^play:Govern the Unaligned:basic:V1/);
    expect(plays(at(1))).toHaveLength(1); // offered, and refused
    expect(choice(at(1))).toBe("bleed:V1");
  });

  it("still keeps Force of Will for a bleed worth going to torpor for", () => {
    const state = game("Force of Will", { disciplines: { for: "basic" }, locked: true });
    const small = new VtesEngine(state, testRegistry);
    expect(plays(small).map((o) => o.bleed)).toEqual([2]);
    expect(choice(small)).not.toMatch(/^play:/);

    const last = structuredClone(state);
    last.seats[1]!.pool = 2;
    expect(choice(new VtesEngine(last, testRegistry))).toMatch(/^play:Force of Will/);
  });
});

describe("a political action reports what its referendum could do", () => {
  const KINE = "Kine Resources Contested";
  const SCREW = "Screw the Masquerade!";
  const politics = (card: string, v1: Partial<MinionState> = {}): GameState => game(card, v1);
  const report = (state: GameState): Play["referendum"] => plays(new VtesEngine(state, testRegistry))[0]?.referendum;
  const key = (choice: Record<string, number>): string => JSON.stringify(Object.entries(choice).sort());

  it.each([
    [KINE, {}],
    ["Parity Shift", { title: "prince", sect: "camarilla", clan: "Ventrue" }],
    ["Neonate Breach", {}],
    [SCREW, {}],
  ] as Array<[string, Partial<MinionState>]>)("matches the terms that %s then offers", (card, v1) => {
    const state = politics(card, v1);
    state.seats[0]!.pool = 10;
    state.seats[1]!.pool = 20;
    const engine = new VtesEngine(state, testRegistry);
    const play = plays(engine)[0]!;
    expect(play.referendum!.choices.length).toBeGreaterThan(1);

    engine.choose(play.id);
    for (let i = 0; i < 30 && engine.decision()!.window !== "referendum.terms"; i++) engine.choose("pass");
    const terms = engine.decision()!;
    expect(terms.window).toBe("referendum.terms");
    const offered = terms.options.flatMap((o) => (o.kind === "chooseTerms" && o.perSeat ? [key(o.perSeat)] : []));
    expect(play.referendum!.choices.map(key).sort()).toEqual([...new Set(offered)].sort());
  });

  it("counts the votes of ready vampires, and none in torpor", () => {
    const state = politics(KINE, { title: "prince", sect: "camarilla" });
    const bob = state.seats[1]!;
    bob.minions = [
      makeMinion("B1", "Bob", { title: "primogen", sect: "camarilla" }),
      makeMinion("B2", "Bob", { title: "prince", sect: "camarilla", inTorpor: true }),
    ];
    expect(report(state)!.votes).toMatchObject({ Alice: 2, Bob: 1 });
  });

  it("NEGATIVE SPACE: a card whose terms move no pool reports nothing", () => {
    const state = politics("Banishment", { capacity: 9 });
    const [play] = plays(new VtesEngine(state, testRegistry));
    expect(play).toBeDefined();
    expect(play).not.toHaveProperty("referendum");
  });

  it("is called by a bot with the votes, and not by one without them", () => {
    const state = politics(KINE, { title: "prince", sect: "camarilla" });
    expect(choice(new VtesEngine(state, testRegistry))).toMatch(/^play:Kine Resources Contested/);

    const outvoted = structuredClone(state);
    outvoted.seats[1]!.minions.push(makeMinion("B9", "Bob", { title: "justicar", sect: "camarilla" }));
    outvoted.seats[2]!.minions.push(makeMinion("C9", "Carol", { title: "justicar", sect: "camarilla" }));
    expect(choice(new VtesEngine(outvoted, testRegistry))).toBe("bleed:V1");
  });

  it("counts the pool that every Methuselah burns, the caller's included", () => {
    const choices = report(politics(SCREW))!.choices.map(key);
    expect(choices).toContain(key({ Alice: -1, Bob: -2, Carol: -1 }));
    expect(choices).toHaveLength(3);
  });

  it("is never called when every choice takes the caller's last pool", () => {
    const state = politics(SCREW, { title: "prince", sect: "camarilla", bledThisTurn: true });
    state.seats[0]!.pool = 1;
    const engine = new VtesEngine(state, testRegistry);
    expect(plays(engine)).toHaveLength(1); // offered, and refused
    expect(choice(engine)).not.toMatch(/^play:/);
  });
});
