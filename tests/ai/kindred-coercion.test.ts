/**
 * What the bots and the table make of Kindred Coercion's questions: X, its
 * vampires one at a time, and what becomes of their votes
 * (docs/vote-changing-design.md §2). Every option comes from the engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { describePlay, render } from "../../src/ui/render.ts";
import { must, offered } from "../cards/block-combat.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const pass3: Array<[string, string]> = [["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"]];
const PLAY = "play:Kindred Coercion:";
const PICK = "choice:Kindred Coercion:kc1:prePlayPick:";

/** Alice's V1 calls a vote that Bob would rather see fail. Bob's W holds the
 *  card; `votes` are cast, and then Bob is asked. */
function polling(votes: Array<[string, string]>, tweak: (s: GameState) => void = () => {}) {
  const state = threeSeatGame();
  for (const id of ["V1", "M", "N"]) Object.assign(must(state, id), { title: "primogen", capacity: 4 });
  Object.assign(must(state, "W"), { capacity: 8, blood: 4 });
  state.seats[0]!.hand = [{ id: "au1", name: "Anarchist Uprising" }];
  state.seats[1]!.hand = [{ id: "kc1", name: "Kindred Coercion" }];
  tweak(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", "play:Anarchist Uprising"], ...pass3, ...pass3, ...pass3, ...pass3, ...votes]);
  for (let i = 0; i < 10 && engine.decision()!.seat !== "Bob"; i++) {
    runTrace(engine, [[engine.decision()!.seat, "pass"]]);
  }
  expect(offered(engine, PLAY)).toBe(true);
  const answer = (): string => {
    const dp = engine.decision()!;
    const id = new HeuristicAgent({ seed: 5 }).decide(dp, dp.options, viewFor(state, dp.seat));
    engine.choose(id);
    return id;
  };
  return { state, engine, answer };
}

describe("the bots and Kindred Coercion", () => {
  it("pay for each vote against them, and turn it", () => {
    const { engine, answer } = polling([["Alice", "vote:V1:for"]]);
    expect(answer()).toBe(`${PLAY}superior:W:1:kc1`);
    // Not Bob's own M, nor Carol's N, which hasn't voted.
    expect(offered(engine, `${PICK}M`)).toBe(true);
    expect(offered(engine, `${PICK}N`)).toBe(true);
    expect(answer()).toBe(`${PICK}V1`);
    runTrace(engine, pass3);
    expect(answer()).toBe("choice:Kindred Coercion:kc1:coerce:against");
  });

  it("don't play it before a vote is cast against them, or with their last blood", () => {
    expect(polling([]).answer()).not.toContain(PLAY);
    expect(
      polling([["Alice", "vote:V1:for"]], (s) => void (must(s, "W").blood = 1)).answer(),
    ).not.toContain(PLAY);
  });
});

describe("the Hard bot and Kindred Coercion", () => {
  it("looks ahead at every option of each question, and picks two vampires", () => {
    const { state, engine } = polling([["Alice", "vote:V1:for"]]);
    const agent = new SearchAgent({ registry: testRegistry, seed: 5 });
    /** Bob's answer, with every option simulated on the masked state. */
    const answer = (): string => {
      const dp = engine.decision()!;
      expect(dp.seat).toBe("Bob");
      const before = agent.simulationsRun;
      const id = agent.decide(dp, dp.options, viewFor(state, "Bob"), redactFor(state, "Bob"));
      expect(agent.simulationsRun - before).toBe(dp.options.length);
      expect(agent.counters).toMatchObject({ failed: 0, notOffered: 0, cutShort: 0, settleLimit: 0 });
      return id;
    };
    expect(answer()).toContain(PLAY);
    engine.choose(`${PLAY}superior:W:2:kc1`);
    const picked: string[] = [];
    for (let i = 0; i < 2; i++) {
      expect(engine.decision()!.options.every((o) => o.id.startsWith(PICK))).toBe(true);
      picked.push(answer());
      engine.choose(picked[i]!);
    }
    expect(new Set(picked).size).toBe(2);
    // The card is played now, and everyone may answer it with its targets
    // known.
    expect(state.frames.at(-1)!.kind).toBe("cardPlay");
  });
});

function screen(state: GameState, engine: VtesEngine): string {
  return render({
    state,
    dp: engine.decision(),
    eventFilter: "",
    canUndo: false,
    canRewind: true,
    omniscient: false,
    selectedCard: null,
    handOrder: [],
    settingsOpen: false,
    helpOpen: false,
    helpOpenSections: [],
    helpQuery: "",
    autoPass: {},
    aiSeats: {},
    thinking: false,
    waitingFor: null,
    notices: [],
    finished: null,
    aiDelayMs: 0,
    cardTextPx: 15,
    seatFaces: {},
    localSeat: null,
    ashOpen: null,
    canLeave: false,
    canChat: false,
    canModerate: false,
    moderation: null,
    chatColor: "#c9a227",
    chatSettingsOpen: false,
    emojiOpen: false,
    emojiCategory: "vtes",
  });
}

describe("the table and Kindred Coercion", () => {
  it("says what X is, and names the vampires while the card can be canceled", () => {
    const { state, engine } = polling([]);
    const two = engine.decision()!.options.find((o) => o.id === `${PLAY}basic:W:2:kc1`)!;
    expect(describePlay(two, state).detail).toContain("X = 2");
    const html = (): string => screen(state, engine);
    engine.choose(two.id);
    expect(html()).toContain(`data-opt="${PICK}V1"`);
    expect(html()).not.toContain("chose ");
    engine.choose(`${PICK}V1`);
    engine.choose(`${PICK}N`);
    expect(html()).toMatch(/chose [^<]*V1[^<]*, [^<]*N/);
  });
});
