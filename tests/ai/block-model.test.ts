/**
 * Rivals block inside a simulation (docs/ai-value-function-design.md §5.7,
 * §6.3): from the face-up board, by the policy's own formula, and never
 * with a card.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchAgent, type SearchWeights } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import type { GameState, SeatId } from "../../src/engine/state.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame } from "../../src/ui/decks.ts";
import { newCycle } from "../../src/engine/state.ts";
import { runTrace, testRegistry as registry, threeSeatGame } from "../engine/fixtures.ts";

afterEach(() => vi.restoreAllMocks());

/**
 * What the search says V1's bleed is worth to Alice.
 *
 * Read off the private `simulate`, because the CHOICE can't show it: a
 * policy that likes bleeding this much bleeds either way.
 */
function bleedValue(
  weights: Partial<SearchWeights>,
  arrange: (state: GameState) => void = () => {},
): { value: number; agent: SearchAgent } {
  const state = threeSeatGame();
  state.seats[0]!.hand = [];
  state.seats[1]!.hand = [];
  arrange(state);
  const dp = new VtesEngine(state, registry).decision()!;
  const bleed = dp.options.find((o) => o.id === "bleed:V1")!;
  // Cards in hand are priced at nothing, so holding one is worth only what
  // playing it does.
  const agent = new SearchAgent({ registry, seed: 3, weights: { fitted: 0, hand: 0, ...weights } });
  const world = agent.determinize(redactFor(state, "Alice"), "Alice");
  const { simulate } = agent as unknown as {
    simulate(w: GameState, d: DecisionPoint, o: LegalOption): number | null;
  };
  const value = simulate.call(agent, world, dp, bleed);
  expect(value).not.toBeNull();
  expect(agent.simulationFailures).toBe(0);
  return { value: value!, agent };
}

const lockBob = (state: GameState): void => {
  for (const m of state.seats[1]!.minions) m.locked = true;
};
const both = { finishActions: 1, modelBlocks: 1 };

describe("a bleed into an unlocked blocker", () => {
  it("is worth less than the same bleed into a locked table — only with `modelBlocks`", () => {
    for (const finishActions of [0, 1]) {
      const blind = { finishActions, modelBlocks: 0 };
      expect(bleedValue(blind).value).toBe(bleedValue(blind, lockBob).value);

      const seeing = { finishActions, modelBlocks: 1 };
      const open = bleedValue(seeing);
      const locked = bleedValue(seeing, lockBob);
      expect(open.value).toBeLessThan(locked.value);
      expect(open.agent.modelledBlocks).toBe(1);
      expect(locked.agent.modelledBlocks).toBe(0);
    }
  });

  const withStealth = (state: GameState): void => {
    state.seats[0]!.minions[0]!.disciplines = { obf: "basic" };
    state.seats[0]!.hand = [{ id: "s1", name: "Spying Mission" }];
  };

  it("gets through when I hold the stealth to answer the block", () => {
    const { value, agent } = bleedValue(both, withStealth);
    // Bob tries once, Alice adds stealth, and neither of his minions tries
    // an attempt that would now fail.
    expect(agent.modelledBlocks).toBe(1);
    expect(value).toBe(bleedValue(both, lockBob).value);
    expect(value).toBeGreaterThan(bleedValue(both).value);
  });

  it("forgets that stealth without `finishActions`, so the switches go together", () => {
    const half = { finishActions: 0, modelBlocks: 1 };
    expect(bleedValue(half, withStealth).value).toBe(bleedValue(half).value);
  });
});

describe("a modelled rival", () => {
  it("never plays a card, even one this seat was shown", () => {
    // Every rival card is marked as seen, so the copy names them all and
    // the engine really does offer the plays. Without that this would pass
    // because a blank card can't be played.
    const SEATS: SeatId[] = ["A", "B", "C", "D"];
    const precon = supportedPrecons().filter((p) => p.playable)[0]!;
    const decks = SEATS.map((s) => preconDeck(precon.set, precon.name, s)!);
    const engine = new VtesEngine(buildGame({ decks, seed: 3, maxTurns: 25 }), registry);
    const agents = Object.fromEntries(
      SEATS.map((s, i) => [s, new SearchAgent({ registry, seed: i + 1, weights: both })]),
    );
    const choose = VtesEngine.prototype.choose;
    let searcher: SeatId | null = null;
    let offered = 0;
    let answered = 0;
    let mine = 0;
    const played: string[] = [];
    vi.spyOn(VtesEngine.prototype, "choose").mockImplementation(function (this: VtesEngine, id) {
      const dp = searcher === null ? null : this.decision();
      if (dp) {
        const kind = dp.options.find((o) => o.id === id)?.kind;
        if (dp.seat === searcher) {
          if (kind === "playCard") mine++;
        } else {
          answered++;
          if (dp.options.some((o) => o.kind === "playCard")) offered++;
          if (kind === "playCard") played.push(`${dp.seat} @ ${dp.window}: ${id}`);
        }
      }
      choose.call(this, id);
    });
    for (let i = 0; i < 400; i++) {
      const dp = engine.decision();
      if (!dp) break;
      const real = engine.state;
      const shown = {
        ...real,
        knowledge: { [dp.seat]: real.seats.flatMap((s) => s.hand.map((c) => c.id)) },
      };
      searcher = dp.seat;
      const id = agents[dp.seat]!.decide(
        dp,
        dp.options,
        viewFor(shown, dp.seat),
        redactFor(shown, dp.seat),
      );
      searcher = null;
      engine.choose(id);
    }
    expect(played).toEqual([]);
    // Not vacuous: rivals were asked, held playable cards, and I did play mine.
    expect(answered).toBeGreaterThan(100);
    expect(offered).toBeGreaterThan(20);
    expect(mine).toBeGreaterThan(0);
  }, 60_000);
});

/** Simulate my option `mine`, and report what `rival` chose inside it. */
function rivalChoices(
  agent: SearchAgent,
  state: GameState,
  dp: DecisionPoint,
  mine: string,
  rival: SeatId,
): { id: string; offered: string[] }[] {
  const world = agent.determinize(redactFor(state, "Alice"), "Alice");
  const choose = VtesEngine.prototype.choose;
  const seen: { id: string; offered: string[] }[] = [];
  vi.spyOn(VtesEngine.prototype, "choose").mockImplementation(function (this: VtesEngine, id) {
    const at = this.decision();
    if (at?.seat === rival) seen.push({ id, offered: at.options.map((o) => o.id) });
    choose.call(this, id);
  });
  const { simulate } = agent as unknown as {
    simulate(w: GameState, d: DecisionPoint, o: LegalOption): number | null;
  };
  expect(simulate.call(agent, world, dp, dp.options.find((o) => o.id === mine)!)).not.toBeNull();
  vi.restoreAllMocks();
  return seen;
}

describe("a modelled rival's choice", () => {
  it("is scored from the rival's own seat, not from mine", () => {
    // Carol's referendum burns Bob's pool. I like that; Bob doesn't.
    const state = threeSeatGame();
    state.seats[0]!.minions[0]!.title = "prince";
    state.seats[1]!.minions[0]!.title = "prince";
    state.frames.push({
      kind: "referendum",
      actionId: "a1",
      caller: "Carol",
      cardName: "Kine Resources Contested",
      variant: "political",
      bloodHuntTarget: null,
      callingMinion: null,
      voteGrants: {},
      effectKind: "burn",
      seatMap: { losers: { key: "alloc" } },
      step: "polling",
      terms: { alloc: "Bob=4" },
      votes: [],
      usedSources: [],
      cycle: newCycle(["Alice", "Bob", "Carol"]),
    });
    const dp = new VtesEngine(state, registry).decision()!;
    const mine = dp.options.find((o) => o.kind === "castVote")!.id;
    const agent = new SearchAgent({ registry, seed: 3 });
    const votes = rivalChoices(agent, state, dp, mine, "Bob").filter((c) =>
      c.id.startsWith("vote:"),
    );
    expect(votes.map((v) => v.id)).toEqual(["vote:W:against"]);
  });

  it("at a forced decision is its best one in play, never a card or just the first", () => {
    // Bob must strike. Bare hands come first in the list, the gun on his
    // minion scores higher, and the card he showed me higher still.
    const state = threeSeatGame();
    const w = state.seats[1]!.minions[0]!;
    w.disciplines = { tha: "superior" };
    w.attached = [
      {
        card: { id: "g1", name: ".44 Magnum" },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["weapon", "gun"],
      },
    ];
    state.seats[1]!.hand = [{ id: "k1", name: "Theft of Vitae" }];
    state.knowledge = { Alice: ["k1"] };
    const engine = new VtesEngine(state, registry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
      ["Bob", "block:W"],
    ]);
    let dp = engine.decision()!;
    for (let i = 0; i < 20 && dp.window !== "combat.chooseStrike"; i++) {
      engine.choose((dp.options.find((o) => o.kind === "pass") ?? dp.options[0]!).id);
      dp = engine.decision()!;
    }
    expect([dp.window, dp.seat]).toEqual(["combat.chooseStrike", "Alice"]);
    // The gun is worth `playCard`, so this puts it above bare hands.
    const agent = new SearchAgent({
      registry,
      seed: 3,
      weights: { finishActions: 1 },
      policyWeights: { playCard: 10 },
    });
    const strike = rivalChoices(agent, engine.state, dp, "strike:hand", "Bob")[0]!;
    expect(strike.offered[0]).toBe("strike:hand");
    expect(strike.offered.some((id) => id.startsWith("play:Theft of Vitae"))).toBe(true);
    expect(strike.id).toBe("ability:.44 Magnum:g1:strike");
  });
});
