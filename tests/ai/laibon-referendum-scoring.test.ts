/**
 * What the bots make of Bundle K's wave K6 (docs/laibon-design.md §8): Awe's X,
 * Overseer's ignored votes, King's Favor's burn, Political Flux's number, and
 * Rumors of Gehenna's Methuselahs. Every option comes from the engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { board, can, drive, give, must, pick, seat } from "../cards/block-combat.ts";
import { testRegistry } from "../engine/fixtures.ts";

type Tweak = (s: GameState) => void;

/** What the bot in the asked seat does, over several tie-break seeds. */
function choices(engine: VtesEngine): string[] {
  const dp = engine.decision()!;
  const out = new Set<string>();
  for (let seed = 1; seed <= 8; seed++) {
    out.add(new HeuristicAgent({ seed }).decide(dp, dp.options, viewFor(engine.state, dp.seat)));
  }
  return [...out];
}

function called(card: string, tweak: Tweak, terms?: string) {
  const g = board((s) => {
    give(s, "Alice", card);
    tweak(s);
  });
  pick(g.engine, `play:${card}`);
  if (terms !== undefined) {
    drive(g.engine, can(g.engine, "terms:"));
    pick(g.engine, `terms:${terms}`);
  }
  return g;
}
const pollingFor = (engine: VtesEngine, who: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling";

const rumors = (id: string, chosen: string[], owner: string): PermanentInPlay => ({
  card: { id, name: "Rumors of Gehenna" },
  controller: owner,
  owner,
  locked: false,
  usedThisPhase: false,
  statics: { ...testRegistry["Rumors of Gehenna"]!.permanentStatics },
  tags: [],
  chosenSeats: chosen,
});

describe("Awe", () => {
  /** Alice's own referendum, with Bob's W casting `against` votes on it. */
  const behind = (
    over: { blood?: number; level?: "basic" | "superior"; title?: "prince" | "justicar" | "innerCircle"; hand?: string[] } = {},
  ) => {
    const g = called("Political Flux", (s) => {
      give(s, "Alice", "Awe", ...(over.hand ?? []));
      Object.assign(must(s, "V1"), { disciplines: { pre: over.level ?? "basic" }, blood: over.blood ?? 7 });
      Object.assign(must(s, "W"), { title: over.title ?? "prince", sect: "camarilla" });
      seat(s, "Bob").pool = 3;
    }, "12");
    drive(g.engine, pollingFor(g.engine, "Bob"));
    pick(g.engine, "vote:W:against");
    drive(g.engine, pollingFor(g.engine, "Alice"));
    return g;
  };

  it("buys the smallest X that carries it, with the vote it still has", () => {
    // Alice has the political card's own vote, and may cast it first.
    const awe = (over: Parameters<typeof behind>[0]): string[] =>
      choices(behind(over).engine).filter((id) => id !== "vote:caller:for");
    // Against 2, she needs 2 more.
    expect(awe({})).toEqual([expect.stringMatching(/^play:Awe:basic:V1:1:/)]);
    // Against a justicar's 3, she needs 3 more, for 2 blood, or 1 at superior.
    expect(awe({ title: "justicar" })).toEqual([expect.stringMatching(/^play:Awe:basic:V1:2:/)]);
    expect(awe({ title: "justicar", level: "superior" })).toEqual([expect.stringMatching(/^play:Awe:superior:V1:1:/)]);
  });

  // "Each Methuselah can gain no more than 1 vote from political action cards"
  // (p. 28), so the two in her hand add nothing to the calling card's.
  it.each([
    ["justicar", 3, "2"],
    ["innerCircle", 4, "3"],
  ] as const)("holding two more political action cards, it still buys enough to beat a %s's %i votes", (title, against, x) => {
    const { state, engine } = behind({ title, hand: ["Conservative Agitation", "Conservative Agitation"] });
    // The fixture: the cards in hand are votes that the bot is offered.
    expect(engine.decision()!.options.filter((o) => /^vote:card:.*:for$/.test(o.id))).toHaveLength(2);
    const bot = new HeuristicAgent({ seed: 1 });
    const plays: string[] = [];
    for (let i = 0; i < 60 && state.frames.length > 1; i++) {
      const dp = engine.decision()!;
      const id = dp.seat === "Alice" ? bot.decide(dp, dp.options, viewFor(state, "Alice")) : "pass";
      if (id.startsWith("play:")) plays.push(id);
      engine.choose(id);
    }
    expect(plays).toEqual([expect.stringMatching(new RegExp(`^play:Awe:basic:V1:${x}:`))]);
    expect(state.eventLog.filter((e) => e.type === "ReferendumResolved")).toEqual([
      expect.objectContaining({ passed: true, votesFor: against + 1, votesAgainst: against }),
    ]);
  });

  it("NEGATIVE: isn't played when the referendum is carried already, or can't be, or for the last blood", () => {
    const none = (g: { engine: VtesEngine }): void => {
      expect(g.engine.decision()!.options.some((o) => o.id.startsWith("play:Awe"))).toBe(true);
      for (const id of choices(g.engine)) expect(id).not.toContain("play:Awe");
    };
    const ahead = called("Political Flux", (s) => {
      give(s, "Alice", "Awe");
      Object.assign(must(s, "V1"), { disciplines: { pre: "basic" }, title: "prince", sect: "camarilla" });
      seat(s, "Bob").pool = 3;
    }, "12");
    drive(ahead.engine, pollingFor(ahead.engine, "Alice"));
    none(ahead);
    // X would have to be 1 against a prince: all of a vampire's 1 blood.
    none(behind({ blood: 1 }));
    // …and 2 against a justicar, from a vampire with 2.
    none(behind({ blood: 2, title: "justicar" }));
  });
});

describe("Overseer", () => {
  it("NEGATIVE: a magaji's votes for it aren't cast, because the tally ignores them", () => {
    const g = called("Overseer", (s) => {
      Object.assign(must(s, "V1"), { sect: "laibon", clan: "Osebo", capacity: 5, blood: 5 });
      seat(s, "Alice").minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2", title: "magaji", clan: "Osebo" });
    });
    drive(g.engine, pollingFor(g.engine, "Alice"));
    expect(can(g.engine, "vote:V2:for")()).toBe(true);
    expect(choices(g.engine)).not.toContain("vote:V2:for");
  });

  it("isn't called by a vampire whose title is worth as much, but is by one without", () => {
    const at = (title: "magaji" | null): string[] => {
      const g = board((s) => {
        give(s, "Alice", "Overseer");
        Object.assign(must(s, "V1"), { sect: "laibon", clan: "Guruhi", capacity: 5, blood: 5, title });
      });
      const o = g.engine.decision()!.options.find((x) => x.id.startsWith("play:Overseer"));
      return o?.kind === "playCard" && o.idle ? ["idle"] : [];
    };
    expect(at("magaji")).toEqual(["idle"]);
    expect(at(null)).toEqual([]);
  });
});

describe("King's Favor", () => {
  const atUnlock = (tweak: Tweak): VtesEngine => {
    const { state } = board((s) => {
      Object.assign(must(s, "W"), { clan: "Guruhi", capacity: 6, blood: 1 });
      seat(s, "Bob").permanents.push({
        card: { id: "KF", name: "King's Favor" },
        controller: "Bob",
        owner: "Bob",
        locked: false,
        usedThisPhase: false,
        statics: { ...testRegistry["King's Favor"]!.permanentStatics },
        tags: ["boon"],
        favor: { to: "W", by: "V1" },
      });
      tweak(s);
      const tf = s.frames[0]!;
      if (tf.kind === "turn") {
        Object.assign(tf, { seat: "Carol", phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false });
      }
    });
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, can(engine, "ability:King's Favor"));
    return engine;
  };

  it("calls it in for all the blood it can move", () => {
    expect(choices(atUnlock(() => {}))).toEqual(["ability:King's Favor:KF:3"]);
  });

  it("NEGATIVE: keeps it when there's little or nothing to move", () => {
    expect(choices(atUnlock((s) => void (must(s, "V1").blood = 1)))).toEqual(["pass"]);
    expect(choices(atUnlock((s) => void (must(s, "W").blood = 6)))).toEqual(["pass"]);
  });
});

describe("Political Flux", () => {
  const terms = (tweak: Tweak): string[] => {
    const g = called("Political Flux", tweak);
    drive(g.engine, can(g.engine, "terms:"));
    return choices(g.engine);
  };
  const pools = (a: number, b: number, c: number): Tweak => (s) => {
    [a, b, c].forEach((n, i) => (s.seats[i]!.pool = n));
  };

  it("names 12 when its own prey has the least pool, and 1 when a rival's prey does", () => {
    expect(terms(pools(10, 2, 10))).toEqual(["terms:12"]);
    // Carol, Bob's prey, is nearest to an oust, and Bob is Alice's prey.
    expect(terms(pools(10, 10, 2))).toEqual(["terms:1"]);
  });

  it("votes the same way: for a number that pays it, against one that pays a rival", () => {
    const vote = (n: number): string[] => {
      const g = called("Political Flux", (s) => {
        pools(10, 10, 2)(s);
        Object.assign(must(s, "W"), { title: "prince", sect: "camarilla" });
      }, String(n));
      drive(g.engine, pollingFor(g.engine, "Bob"));
      return choices(g.engine);
    };
    expect(vote(12)).toEqual(["vote:W:for"]);
    expect(vote(1)).toEqual(["vote:W:against"]);
  });
});

describe("Rumors of Gehenna", () => {
  it("chooses only itself, and doesn't call a second one", () => {
    const g = called("Rumors of Gehenna", () => {});
    drive(g.engine, can(g.engine, "terms:"));
    expect(choices(g.engine)).toEqual(["terms:Alice"]);

    const again = board((s) => {
      give(s, "Alice", "Rumors of Gehenna");
      seat(s, "Carol").permanents.push(rumors("R", ["Alice"], "Carol"));
    });
    for (const id of choices(again.engine)) expect(id).not.toContain("play:Rumors");
  });

  it("votes for one that names it, and against one that names a rival", () => {
    const vote = (named: string): string[] => {
      const g = called("Rumors of Gehenna", (s) => void Object.assign(must(s, "W"), { title: "prince", sect: "camarilla" }), named);
      drive(g.engine, pollingFor(g.engine, "Bob"));
      return choices(g.engine);
    };
    expect(vote("Bob")).toEqual(["vote:W:for"]);
    expect(vote("Alice")).toEqual(["vote:W:against"]);
  });

  it("votes to burn one that helps its rivals, and not one that helps it", () => {
    const vote = (named: string): string[] => {
      const g = board((s) => {
        seat(s, "Carol").permanents.push(rumors("R", [named], "Carol"));
        Object.assign(must(s, "W"), { title: "prince", sect: "camarilla" });
      });
      pick(g.engine, "act:Rumors of Gehenna:R");
      drive(g.engine, pollingFor(g.engine, "Bob"));
      return choices(g.engine);
    };
    expect(vote("Carol")).toEqual(["vote:W:for"]);
    expect(vote("Bob")).toEqual(["vote:W:against"]);
  });

  it("NEGATIVE: never calls the referendum to burn one that names it", () => {
    const g = board((s) => seat(s, "Carol").permanents.push(rumors("R", ["Alice"], "Carol")));
    expect(can(g.engine, "act:Rumors of Gehenna:R")()).toBe(true);
    for (const id of choices(g.engine)) expect(id).not.toContain("act:Rumors");
  });
});
