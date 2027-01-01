/**
 * A bot discards one card from a hand that hasn't changed
 * (docs/ai-keep-blocker-design.md §4).
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { PLAYSTYLES, PLAYSTYLES_LIST } from "../../src/ai/playstyles.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import type { Agent } from "../../src/engine/agent.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { CardInstance, GameState, TurnFrame } from "../../src/engine/state.ts";
import { seat } from "../cards/block-combat.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const BOTS = ["normal", "hard"] as const;
const bot = (kind: (typeof BOTS)[number], weights = {}): Agent =>
  kind === "normal"
    ? new HeuristicAgent({ seed: 5, weights })
    : new SearchAgent({ registry: testRegistry, seed: 5, policyWeights: weights });

const card = (id: string, name: string): CardInstance => ({ id, name }) as CardInstance;
const DEAD = [card("h1", "Dead One"), card("h2", "Dead Two"), card("h3", "Dead Two"), card("h4", "Dead Three")];

/** Alice's turn, in `phase`, with this hand. */
function table(hand: CardInstance[], phase: TurnFrame["phase"] = "discard", tweak: (s: GameState) => void = () => {}): GameState {
  const s = threeSeatGame();
  seat(s, "Alice").hand = hand.map((c) => ({ ...c }));
  if (seat(s, "Alice").library.length === 0) seat(s, "Alice").library = [card("next", "Next Card")];
  Object.assign(s.frames[0]!, { seat: "Alice", phase });
  tweak(s);
  return s;
}

function ask(a: Agent, s: GameState): string {
  const engine = new VtesEngine(s, testRegistry);
  const dp = engine.decision()!;
  expect(dp.seat).toBe("Alice");
  if (s.frames[0]!.kind === "turn" && s.frames[0]!.phase === "discard") {
    // The choice is there each time, so passing is the bot's own.
    expect(dp.window).toBe("turn.discard");
    if (seat(s, "Alice").hand.length > 0) expect(dp.options.some((o) => o.kind === "discard")).toBe(true);
  }
  return a.decide(dp, dp.options, viewFor(engine.state, "Alice"), redactFor(engine.state, "Alice"));
}

/** One discard phase, and then the minion phase of the turn that follows. */
function turn(a: Agent, hand: CardInstance[], tweak?: (s: GameState) => void): string {
  const id = ask(a, table(hand, "discard", tweak));
  ask(a, table(hand, "minion"));
  return id;
}

describe.each(BOTS)("the %s bot's unchanged hand", (kind) => {
  it("keeps it the first time, and discards a second copy the next", () => {
    const a = bot(kind);
    expect(turn(a, DEAD)).toBe("pass");
    expect(turn(a, DEAD)).toBe("discard:h3");
  });

  it("the order of the cards isn't a change", () => {
    const a = bot(kind);
    turn(a, DEAD);
    expect(turn(a, [DEAD[3]!, DEAD[2]!, DEAD[1]!, DEAD[0]!])).toBe("discard:h2");
  });

  it("without a second copy, discards the card held longest", () => {
    const a = bot(kind);
    const hand = [DEAD[0]!, DEAD[1]!, DEAD[3]!];
    turn(a, hand);
    expect(turn(a, hand)).toBe("discard:h1");
  });

  it("keeps a hand that changed, even by one copy of the same card", () => {
    const a = bot(kind);
    turn(a, DEAD);
    expect(turn(a, [...DEAD.slice(0, 3), card("h5", "Dead Three")])).toBe("pass");
  });

  it("is weighed once in a phase, however often the phase asks", () => {
    const a = bot(kind);
    expect(ask(a, table(DEAD))).toBe("pass");
    expect(ask(a, table(DEAD))).toBe("pass");
  });

  it("not with an empty library: there's no card to draw", () => {
    const a = bot(kind);
    const empty = (s: GameState): void => void (seat(s, "Alice").library = []);
    turn(a, DEAD, empty);
    expect(turn(a, DEAD, empty)).toBe("pass");
  });

  it("not when a discard costs pool, whoever controls the card (Camarilla Threat)", () => {
    const a = bot(kind);
    const threat = (s: GameState): void =>
      void seat(s, "Bob").permanents.push({
        card: card("threat", "Camarilla Threat"),
        controller: "Bob",
        locked: false,
        statics: { discardActionPoolTax: 1 },
      } as never);
    turn(a, DEAD, threat);
    expect(turn(a, DEAD, threat)).toBe("pass");
    // The hand is still remembered: with the card gone, it goes.
    expect(turn(a, DEAD)).toBe("discard:h3");
  });

  it("nothing happens with an empty hand", () => {
    const a = bot(kind);
    turn(a, []);
    expect(turn(a, [])).toBe("pass");
  });

  it("is the same for every style", () => {
    for (const style of PLAYSTYLES_LIST) {
      const a = bot(kind, PLAYSTYLES[style]);
      turn(a, DEAD);
      expect(turn(a, DEAD), style).toBe("discard:h3");
    }
  });
});
