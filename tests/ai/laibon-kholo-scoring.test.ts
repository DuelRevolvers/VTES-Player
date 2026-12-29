/**
 * What the bots make of Bundle K's wave K7 (docs/laibon-design.md §8): when a
 * kholo is worth playing, and whose vampire gets the card on a tie. Every
 * option comes from the engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { summariseMode } from "../../src/cards/effects/summary.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { attach, board, can, drive, give, must, pick, seat } from "../cards/block-combat.ts";
import { makeMinion } from "../engine/fixtures.ts";

const KHOLO = "Guruhi Kholo";

/** What the bot in the asked seat does, over several tie-break seeds. */
function choices(engine: VtesEngine): string[] {
  const dp = engine.decision()!;
  const out = new Set<string>();
  for (let seed = 1; seed <= 8; seed++) {
    out.add(new HeuristicAgent({ seed }).decide(dp, dp.options, viewFor(engine.state, dp.seat)));
  }
  return [...out];
}
const pollingFor = (engine: VtesEngine, who: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling";
const guruhi = (more: Partial<MinionState> = {}): Partial<MinionState> => ({
  clan: "Guruhi",
  sect: "laibon",
  capacity: 5,
  blood: 4,
  ...more,
});
/** The card on `id`, who is the kholo by it. */
function kholo(s: GameState, id: string, who: string): void {
  attach(s, id, "K", KHOLO, { owner: who, tags: ["title"] });
  must(s, id).title = "kholo";
}

/** Alice's own referendum, with a prince of Bob's against it, and a kholo in
 *  her hand. */
function behind(tweak: (s: GameState) => void = () => {}) {
  const g = board((s) => {
    give(s, "Alice", "Political Flux", KHOLO);
    Object.assign(must(s, "V1"), guruhi());
    Object.assign(must(s, "W"), { title: "prince", sect: "camarilla" });
    // Alice's prey is nearly out, so she wants the oust to pay more.
    seat(s, "Bob").pool = 3;
    tweak(s);
  });
  pick(g.engine, "play:Political Flux");
  drive(g.engine, can(g.engine, "terms:"));
  pick(g.engine, "terms:12");
  drive(g.engine, pollingFor(g.engine, "Bob"));
  pick(g.engine, "vote:W:against");
  drive(g.engine, pollingFor(g.engine, "Alice"));
  // The fixture: the play is there to be weighed.
  expect(g.engine.decision()!.options.some((o) => o.id.startsWith(`play:${KHOLO}`))).toBe(true);
  return g;
}

describe("playing a kholo", () => {
  it("is priced at the title's 2 votes", () => {
    const kholos = cardSpecs.filter((s) => s.name.endsWith(" Kholo"));
    expect(kholos).toHaveLength(4);
    for (const s of kholos) expect(summariseMode(s, s.modes[0]!.effects)).toContainEqual({ tag: "votes", amount: 2 });
  });

  it("wins a referendum that the bot would lose", () => {
    const { state, engine } = behind();
    const bot = new HeuristicAgent({ seed: 1 });
    const mine: string[] = [];
    for (let i = 0; i < 60 && state.frames.length > 1; i++) {
      const dp = engine.decision()!;
      const id = dp.seat === "Alice" ? bot.decide(dp, dp.options, viewFor(state, "Alice")) : "pass";
      if (dp.seat === "Alice" && id !== "pass") mine.push(id);
      engine.choose(id);
    }
    expect(mine.some((id) => id.startsWith(`play:${KHOLO}`))).toBe(true);
    expect(must(state, "V1").title).toBe("kholo");
    expect(state.eventLog.filter((e) => e.type === "ReferendumResolved")).toEqual([
      expect.objectContaining({ passed: true, votesFor: 3, votesAgainst: 2 }),
    ]);
  });

  /** Alice has cast all her votes, and doesn't beat the justicar's 3, so only
   *  the card is left to weigh. */
  const spent = (tweak: (s: GameState) => void): string[] => {
    const { engine } = behind((s) => {
      Object.assign(must(s, "W"), { title: "justicar" });
      tweak(s);
    });
    for (let o; (o = engine.decision()!.options.find((x) => /^vote:.*:for$/.test(x.id))); ) pick(engine, o.id);
    expect(engine.decision()!.options.map((o) => o.id)).toEqual(["pass", expect.stringMatching(`^play:${KHOLO}`)]);
    return choices(engine);
  };
  /** Alice's V2, with this title. */
  const second = (title: MinionState["title"]) => (s: GameState): void => {
    seat(s, "Alice").minions.push(makeMinion("V2", "Alice", guruhi()));
    if (title === "kholo") kholo(s, "V2", "Alice");
    else must(s, "V2").title = title;
  };

  it("is played by a vampire with no title, beside a magaji", () => {
    expect(spent(second("magaji"))).toEqual([expect.stringMatching(`^play:${KHOLO}`)]);
  });

  it.each([
    ["a vampire whose title is worth as many votes", (s: GameState) => void (must(s, "V1").title = "magaji")],
    ["one whose own Methuselah already has the kholo", second("kholo")],
  ])("NEGATIVE: isn't played on %s", (_, tweak) => {
    expect(spent(tweak)).toEqual(["pass"]);
  });
});

describe("whom a kholo moves to", () => {
  it("on a tie, the bot's own vampire", () => {
    for (const mine of ["a", "b"]) {
      const { engine } = board((s) => {
        Object.assign(must(s, "V1"), guruhi());
        kholo(s, "V1", "Alice");
        for (const id of ["a", "b"]) {
          const who = id === mine ? "Alice" : "Bob";
          seat(s, who).minions.push(makeMinion(id, who, guruhi({ capacity: 3, blood: 1 })));
        }
      });
      engine.decision();
      engine.sendToTorpor("V1");
      expect(engine.decision()?.options).toHaveLength(2);
      expect(choices(engine)).toEqual([`choice:${KHOLO}:K:titleMove:${mine}`]);
    }
  });
});
