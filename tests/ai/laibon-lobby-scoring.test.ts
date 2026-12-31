/**
 * What the bots make of Bundle K's wave K8 (docs/laibon-design.md §4):
 * Charming Lobby is worth the best referendum that it can call, its votes, and
 * a little for the automatic pass. Every option comes from the engine.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTS, HeuristicAgent } from "../../src/ai/heuristic.ts";
import { SearchAgent } from "../../src/ai/search.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import type { VtesEngine } from "../../src/engine/index.ts";
import { attach, board, drive,give, must, pick, seat } from "../cards/block-combat.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";

const LOBBY = "Charming Lobby";
const FLUX = "Political Flux";
const KRC = "Kine Resources Contested";
type Play = Extract<LegalOption, { kind: "playCard" }>;

const bot = new HeuristicAgent({ seed: 1 });
const score = (engine: VtesEngine, o: LegalOption): number => {
  const dp = engine.decision()!;
  return bot.score(o, dp, viewFor(engine.state, dp.seat));
};
const plays = (engine: VtesEngine): Play[] => engine.decision()!.options.filter((o): o is Play => o.kind === "playCard");
const lobby = (engine: VtesEngine, card: string, mode: string, minion = "V1"): Play =>
  plays(engine).find((o) => o.calls?.name === card && o.mode === mode && o.minion === minion)!;
const direct = (engine: VtesEngine, card: string, minion = "V1"): Play =>
  plays(engine).find((o) => o.name === card && o.minion === minion)!;

function table(cards: string[], tweak: (s: GameState) => void = () => {}) {
  return board((s) => {
    Object.assign(must(s, "V1"), { disciplines: { pre: "superior" } });
    give(s, "Alice", LOBBY, ...cards);
    tweak(s);
  });
}
const second = (s: GameState): void => void seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 3 }));
/** Bob's prince has 2 votes, against Alice's 1 for the card. */
const prince = (s: GameState): void => void Object.assign(must(s, "W"), { title: "prince", sect: "camarilla" });

describe("Charming Lobby", () => {
  it("is worth the referendum that it calls, less the second card", () => {
    const { engine } = table([KRC]);
    const [through, itself] = [score(engine, lobby(engine, KRC, "basic")), score(engine, direct(engine, KRC))];
    expect(through).toBeLessThan(itself);
    expect(through).toBeGreaterThan(itself - 1);
  });

  it("calls the better of two referendums", () => {
    const { engine } = table([FLUX, KRC]);
    expect(score(engine, lobby(engine, KRC, "superior"))).toBeGreaterThan(score(engine, lobby(engine, FLUX, "superior")));
  });

  it("[PRE]'s 2 votes are worth it when they carry the referendum", () => {
    const { engine } = table([KRC], prince);
    const [sup, bas, itself] = [
      score(engine, lobby(engine, KRC, "superior")),
      score(engine, lobby(engine, KRC, "basic")),
      score(engine, direct(engine, KRC)),
    ];
    expect(sup).toBeGreaterThan(itself + 1);
    expect(bas).toBeLessThan(itself);
    const dp = engine.decision()!;
    expect(bot.decide(dp, dp.options, viewFor(engine.state, "Alice"))).toBe(lobby(engine, KRC, "superior").id);
  });

  it("…and the higher level is still the better one when nothing depends on them", () => {
    const { engine } = table([KRC]);
    const [sup, bas] = [score(engine, lobby(engine, KRC, "superior")), score(engine, lobby(engine, KRC, "basic"))];
    expect(sup).toBeGreaterThan(bas);
    expect(sup - bas).toBeLessThanOrEqual(0.5);
  });

  it("the automatic pass is a small plus, only when another vampire has another referendum to call", () => {
    const plus = (cards: string[], tweak?: (s: GameState) => void): number => {
      const { engine } = table(cards, tweak);
      return score(engine, lobby(engine, KRC, "basic")) - score(engine, direct(engine, KRC));
    };
    const alone = plus([KRC]);
    // V2 with nothing left to call, and a second card with nobody to call it.
    expect(plus([KRC], second)).toBe(alone);
    expect(plus([KRC, "Conservative Agitation"])).toBe(alone);
    const both = plus([KRC, "Conservative Agitation"], second);
    expect(both).toBeGreaterThan(0);
    expect(both - alone).toBeLessThanOrEqual(1);
  });

  it("NEGATIVE: never for the vampire's last blood", () => {
    const { engine } = table(["Reckless Agitation"], (s) => void Object.assign(must(s, "V1"), { sect: "independent", blood: 2 }));
    expect(score(engine, lobby(engine, "Reckless Agitation", "superior"))).toBeLessThan(0);
  });

  it("isn't used to burn a card of the bot's own that helps it", () => {
    const rumors = (chosenSeats: string[]): number => {
      const { engine } = table([], (s) => {
        seat(s, "Bob").permanents.push({
          card: { id: "RG", name: "Rumors of Gehenna" },
          controller: "Bob",
          owner: "Bob",
          locked: false,
          usedThisPhase: false,
          statics: { chosenSeatMasterActions: 1 },
          tags: ["Rumors of Gehenna"],
          chosenSeats,
        });
      });
      return score(engine, lobby(engine, "Rumors of Gehenna", "basic"));
    };
    expect(rumors(["Alice"])).toBeLessThan(0);
    expect(rumors(["Bob"])).toBeGreaterThan(0);
  });
});

describe("a search bot", () => {
  it("plays ahead while a card is set aside, its own or a rival's, which it can't see", () => {
    const { state, engine } = table([KRC]);
    pick(engine, lobby(engine, KRC, "superior").id);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    for (const who of ["Alice", "Bob"]) {
      drive(engine, () => engine.decision()?.seat === who && engine.decision()!.options.length > (who === "Bob" ? 1 : 0));
      const dp = engine.decision()!;
      const agent = new SearchAgent({ registry: testRegistry, seed: 3 });
      const world = agent.determinize(redactFor(state, who), who);
      const inner = agent as unknown as { simulate(w: GameState, d: typeof dp, o: LegalOption): number | null };
      expect(inner.simulate(world, dp, dp.options.find((o) => o.id === "pass")!)).not.toBeNull();
      expect(agent.simulationFailures).toBe(0);
      expect(JSON.stringify(world).includes(KRC)).toBe(who === "Alice");
    }
  });

  type Inner = {
    simulate(w: GameState, d: DecisionPoint, o: LegalOption): number | null;
    evaluate(s: GameState, who: string): number;
    play(w: GameState, d: DecisionPoint, o: LegalOption): { state: GameState };
  };
  /** What each option changes for `who` at the decision on the table. */
  function gains(state: GameState, engine: VtesEngine, who: string) {
    const dp = engine.decision()!;
    expect(dp.seat).toBe(who);
    const agent = new SearchAgent({ registry: testRegistry, seed: 3 });
    const inner = agent as unknown as Inner;
    const masked = redactFor(state, who);
    const world = agent.determinize(masked, who);
    const before = inner.evaluate(world, who);
    const gain = (o: LegalOption): number => {
      const after = inner.simulate(world, dp, o);
      if (after === null) throw new Error(`${o.id} wasn't simulated`);
      return after - before;
    };
    /** The same, from the position alone. */
    const bare = (o: LegalOption): number => inner.evaluate(inner.play(world, dp, o).state, who) - before;
    const events = (o: LegalOption): string[] =>
      inner.play(world, dp, o).state.eventLog.slice(world.eventLog.length).map((e) => e.type);
    return { dp, gain, bare, events, choice: () => agent.decide(dp, dp.options, viewFor(state, who), masked) };
  }
  /** Bob may block what Alice does, with intercept enough for a political
   *  action's stealth. */
  function bobMayBlock(start: (engine: VtesEngine) => string, cards: string[] = [], pool = 10) {
    const { state, engine } = table(cards, (s) => {
      seat(s, "Bob").pool = pool;
      attach(s, "M", "bike", "Sport Bike");
    });
    pick(engine, start(engine));
    drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()!.options.some((o) => o.id === "block:M"));
    const g = gains(state, engine, "Bob");
    return { ...g, pass: g.dp.options.find((o) => o.id === "pass")!, block: g.dp.options.find((o) => o.id === "block:M")! };
  }
  const hidden = (card: string, pool?: number) =>
    bobMayBlock((e) => lobby(e, card, "superior").id, [card], pool);

  it("passing on a rival's Lobby costs what a referendum that can't be priced does", () => {
    const nothing = bobMayBlock(() => "hunt:V1");
    const call = hidden(KRC);
    expect(call.events(call.pass)).toContain("ReferendumNotCalled");
    expect(call.gain(call.pass)).toBeLessThan(nothing.gain(nothing.pass));
    expect(call.gain(call.pass)).toBeCloseTo(-DEFAULT_WEIGHTS.voteAgainstOthers, 9);
    // Blocked, the action never gets as far as a referendum, and costs nothing.
    expect(call.events(call.block)).not.toContain("ReferendumNotCalled");
    expect(call.gain(call.block)).toBe(call.bare(call.block));
  });

  it("…but not when Yawp Court's combat stops the referendum: the real game calls none either", () => {
    const { state, engine } = table([KRC]);
    pick(engine, lobby(engine, KRC, "superior").id);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    const agent = new SearchAgent({ registry: testRegistry, seed: 3 });
    const world = agent.determinize(redactFor(state, "Bob"), "Bob");
    const inner = agent as unknown as { unseenCallCost(w: GameState, end: GameState): number };
    const cost = (notReady: object): number =>
      inner.unseenCallCost(world, {
        ...world,
        eventLog: [...world.eventLog, { type: "ReferendumNotCalled", actionId: "x", seat: "Alice", ...notReady }],
      });
    expect(cost({})).toBe(DEFAULT_WEIGHTS.voteAgainstOthers);
    expect(cost({ notReady: "V1" })).toBe(0);
  });

  it("two hidden cards give exactly the same scores and choice, at 10 pool and at 2", () => {
    for (const pool of [10, 2]) {
      const [a, b] = [KRC, FLUX].map((card) => {
        const h = hidden(card, pool);
        return { scores: h.dp.options.map((o) => [o.id, h.gain(o)]), choice: h.choice() };
      });
      expect(a!.scores.length).toBeGreaterThan(1);
      expect(a).toEqual(b);
    }
  });

  it("its own Lobby still calls the real card's referendum", () => {
    const own = (card: string) => {
      const { state, engine } = table([KRC, FLUX]);
      const g = gains(state, engine, "Alice");
      const o = lobby(engine, card, "superior");
      expect(g.events(o)).toContain("ReferendumCalled");
      expect(g.events(o)).not.toContain("ReferendumNotCalled");
      expect(g.gain(o)).toBe(g.bare(o));
      return g.gain(o);
    };
    expect(own(KRC)).toBeGreaterThan(own(FLUX));
  });
});

describe("an automatic pass that waits", () => {
  it("makes the bot's own referendum worth its whole price, whoever has the votes", () => {
    const price = (waits: boolean): number => {
      const { engine } = table([KRC], (s) => {
        prince(s);
        if (waits) s.nextReferendumAutoPasses = true;
      });
      return score(engine, direct(engine, KRC));
    };
    expect(price(true)).toBeGreaterThan(price(false) + 1);
  });

  it("makes a rival's political action more worth blocking", () => {
    const block = (waits: boolean): number => {
      const { engine } = board((s) => {
        give(s, "Alice", KRC);
        if (waits) s.nextReferendumAutoPasses = true;
        Object.assign(must(s, "M"), { attached: [] });
      });
      pick(engine, `play:${KRC}`);
      drive(engine, () => engine.decision()!.options.some((o) => o.id === "block:M"));
      const o = engine.decision()!.options.find((x) => x.id === "block:M")!;
      return score(engine, { ...o, wouldSucceed: true } as LegalOption);
    };
    expect(block(true)).toBeGreaterThan(block(false));
  });

  it("makes a rival's vote for a Lobby referendum worth a little less, and changes nothing for the caller", () => {
    const votes = (who: string, through: boolean): number => {
      const { state, engine } = table([FLUX], (s) => {
        // Bob would gain by the oust that Flux pays for.
        Object.assign(must(s, "W"), { title: "prince", sect: "camarilla" });
        seat(s, "Carol").pool = 2;
      });
      pick(engine, through ? lobby(engine, FLUX, "basic").id : `play:${FLUX}`);
      drive(engine, () => engine.decision()!.options.some((o) => o.id === "terms:12"));
      pick(engine, "terms:12");
      drive(engine, () => engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling");
      expect(viewFor(state, who).referendum!.armsNextPass).toBe(through ? true : undefined);
      const o = engine.decision()!.options.find((x) => x.kind === "castVote" && x.inFavor)!;
      return score(engine, o);
    };
    const [through, itself] = [votes("Bob", true), votes("Bob", false)];
    expect(through).toBeLessThan(itself);
    expect(through).toBeGreaterThan(itself - 1);
    expect(votes("Alice", true)).toBe(votes("Alice", false));
  });
});
