/**
 * Bundle I, wave I5 (docs/sabbat-clans-design.md §8): votes. Quentin
 * (201140), Vincent Day (201448), Kindred Manipulation (101051),
 * Demonstration (100522), City Gangrel Connections (100351), and Confusion
 * of the Eye (100406). Kateline Nadasdy's own tests, whose ability Quentin and
 * Demonstration now share, are in `first-blood-toreador.test.ts`.
 *
 * Alice's V1 calls the referendums. Her prey is Bob (W and M), and Carol (N)
 * is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, ReferendumFrame, VtesEngine } from "../../src/engine/index.ts";
import { prisciBlock } from "../../src/engine/index.ts";
import { stageWindowFor } from "../../src/ui/stagewindow.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import { asVampire, attach, blood, board, drive, events, give, ids, must, offered, pick, seat } from "./block-combat.ts";

const QUENTIN = "Quentin (G2)";
const VINCENT = "Vincent Day, Paladin and Paragon (G2)";
const MANIPULATION = "Kindred Manipulation";
const DEMO = "Demonstration";
const CITY = "City Gangrel Connections";
const CONFUSION = "Confusion of the Eye";
/** A political action with no terms and no requirement. */
const UPRISING = "Anarchist Uprising";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));

const refOf = (s: GameState): ReferendumFrame | undefined =>
  s.frames.find((f): f is ReferendumFrame => f.kind === "referendum");
const ref = (s: GameState): ReferendumFrame => {
  const f = refOf(s);
  if (!f) throw new Error("no referendum underway");
  return f;
};
const polls = (s: GameState, engine: VtesEngine, who: string) => (): boolean =>
  refOf(s)?.step === "polling" && engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling";
const votes = (engine: VtesEngine): string[] =>
  engine.decision()!.options.flatMap((o) => (o.kind === "castVote" ? [`${o.id}=${o.count}`] : []));
const result = (s: GameState) => events(s, "ReferendumResolved").at(-1);
const finish = (s: GameState, engine: VtesEngine): void => drive(engine, () => refOf(s) === undefined);
const bot = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(state, dp.seat));
};
/** A 2-vote prince or a 1-ballot priscus. */
const prince = (id: string): Tweak => (s) => void Object.assign(must(s, id), { title: "prince", sect: "camarilla" });
const priscus = (id: string): Tweak => (s) => void Object.assign(must(s, id), { title: "priscus", sect: "sabbat" });

/** Alice's V1 calls `card`, up to `who`'s first turn to poll. */
function poll(who: string, tweak: Tweak = () => {}, card = UPRISING) {
  const { state, engine } = board((s) => {
    for (const x of s.seats) x.pool = 30;
    give(s, "Alice", card);
    tweak(s);
  });
  pick(engine, `play:${card}`);
  drive(engine, polls(state, engine, who), ["terms:"]);
  return { state, engine };
}
/** V1 diablerizes Bob's W, up to `who`'s first turn to poll in the hunt. */
function hunt(who: string, tweak: Tweak = () => {}) {
  const { state, engine } = board((s) => {
    Object.assign(must(s, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    tweak(s);
  });
  pick(engine, "diablerize:V1:W");
  drive(engine, polls(state, engine, who));
  expect(ref(state).variant).toBe("bloodHunt");
  return { state, engine };
}
/** Is `prefix` offered to anybody from here to the end of the referendum? */
const ever = (state: GameState, engine: VtesEngine, prefix: string): boolean => {
  let seen = false;
  drive(engine, () => {
    seen ||= offered(engine, prefix);
    return refOf(state) === undefined;
  });
  return seen;
};
/** The same, in a referendum that passes automatically, from its call. */
const everWhenAutomatic = (tweak: Tweak, prefix: string): boolean => {
  const { state, engine } = board((s) => {
    for (const x of s.seats) x.pool = 30;
    give(s, "Alice", UPRISING);
    seat(s, "Alice").autoPassReferendum = { thisTurnOnly: true };
    tweak(s);
  });
  pick(engine, `play:${UPRISING}`);
  let seen = false;
  drive(engine, () => {
    seen ||= offered(engine, prefix);
    return result(state) !== undefined;
  });
  expect(result(state)?.passed).toBe(true);
  return seen;
};
/** A card in play in front of a Methuselah. */
const inPlay = (who: string, id: string, name: string): Tweak => (s) => {
  const p = attach(s, "V1", id, name, { controller: who });
  must(s, "V1").attached.pop();
  seat(s, who).permanents.push(p);
};

// ---------------------------------------------------------------------------

describe("Quentin (201140): 1 blood to force a vampire to abstain", () => {
  const USE = `ability:${QUENTIN}:M:`;
  const quentin = (tweak: Tweak = () => {}): Tweak => all((s) => asVampire(s, "M", QUENTIN), prince("V1"), tweak);
  const targets = (engine: VtesEngine): string[] => ids(engine).filter((o) => o.startsWith(USE)).map((o) => o.slice(USE.length));

  it("cancels the acting vampire's votes, once each political action, even if he unlocks", () => {
    const { state, engine } = poll("Alice", quentin(prince("N")));
    pick(engine, "vote:V1:for");
    drive(engine, polls(state, engine, "Bob"));
    expect(targets(engine)).toEqual(["V1", "N"]);
    pick(engine, `${USE}V1`);
    expect(blood(state, "M")).toBe(6);
    expect(must(state, "M").locked).toBe(false);
    expect(ref(state)).toMatchObject({ votes: [], abstaining: ["V1"] });
    expect(ever(state, engine, USE)).toBe(false);
    expect(result(state)).toMatchObject({ votesFor: 0, passed: false });
  });

  it("cancels a priscus's ballot, and the block's 3 votes with it", () => {
    const { state, engine } = poll("Alice", all((s) => asVampire(s, "M", QUENTIN), priscus("V1")));
    pick(engine, "vote:ballot:V1:for");
    expect(prisciBlock(ref(state))).toMatchObject({ side: "for", votes: { for: 3, against: 0 } });
    drive(engine, polls(state, engine, "Bob"));
    pick(engine, `${USE}V1`);
    expect(ref(state).ballots).toEqual([]);
    expect(prisciBlock(ref(state)).votes).toEqual({ for: 0, against: 0 });
    finish(state, engine);
    expect(result(state)).toMatchObject({ votesFor: 0, passed: false });
  });

  it("works while he is locked or in torpor [LSJ 20011022]", () => {
    expect(targets(poll("Bob", quentin((s) => { must(s, "M").locked = true; })).engine)).toEqual(["V1"]);
    expect(targets(poll("Bob", quentin((s) => { must(s, "M").inTorpor = true; })).engine)).toEqual(["V1"]);
  });

  it("NEGATIVE SPACE: not with no blood, and not on a vampire with nothing to cast or one that abstains", () => {
    expect(targets(poll("Bob", quentin((s) => { must(s, "M").blood = 0; })).engine)).toEqual([]);
    const { engine } = poll("Bob", quentin());
    expect(targets(engine)).toEqual(["V1"]);
    engine.forceAbstain("V1");
    expect(targets(engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not in a blood hunt, or on an automatic pass [PIB 20150105]", () => {
    const h = hunt("Bob", quentin());
    expect(votes(h.engine).length + ids(h.engine).length).toBeGreaterThan(0);
    expect(ever(h.state, h.engine, USE)).toBe(false);
    expect(everWhenAutomatic(quentin(), USE)).toBe(false);
  });

  it("the bot waits for a vote against it, and keeps his last blood", () => {
    const voted = (tweak: Tweak): string => {
      const { state, engine } = poll("Alice", quentin(tweak));
      pick(engine, "vote:V1:for");
      drive(engine, polls(state, engine, "Bob"));
      return bot(state, engine);
    };
    expect(voted(() => {})).toBe(`${USE}V1`);
    expect(voted((s) => { must(s, "M").blood = 1; })).not.toContain(USE);
    const early = poll("Bob", quentin());
    expect(offered(early.engine, USE)).toBe(true);
    expect(bot(early.state, early.engine)).not.toContain(USE);
  });
});

// ---------------------------------------------------------------------------

describe("Demonstration (100522): lock to cancel any vampire's votes and ballots", () => {
  const USE = `ability:${DEMO}:d1:`;
  const demo = all(inPlay("Bob", "d1", DEMO), prince("V1"), priscus("N"));
  const card = (s: GameState) => seat(s, "Bob").permanents.find((p) => p.card.id === "d1")!;

  it("cancels votes, the acting vampire's too, and locks", () => {
    const { state, engine } = poll("Alice", demo);
    pick(engine, "vote:V1:for");
    drive(engine, polls(state, engine, "Bob"));
    expect(ids(engine).filter((o) => o.startsWith(USE))).toEqual([`${USE}V1`, `${USE}N`]);
    pick(engine, `${USE}V1`);
    expect(card(state).locked).toBe(true);
    expect(ref(state)).toMatchObject({ votes: [], abstaining: ["V1"] });
    expect(ever(state, engine, USE)).toBe(false);
  });

  it("cancels ballots, and that vampire can't cast again", () => {
    const { state, engine } = poll("Carol", demo);
    pick(engine, "vote:ballot:N:against");
    drive(engine, polls(state, engine, "Bob"));
    pick(engine, `${USE}N`);
    expect(ref(state).ballots).toEqual([]);
    expect(prisciBlock(ref(state)).votes).toEqual({ for: 0, against: 0 });
    drive(engine, polls(state, engine, "Carol"));
    expect(votes(engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not while it's locked, for its controller alone, and in no blood hunt or automatic pass", () => {
    const locked = poll("Bob", all(demo, (s) => { card(s).locked = true; }));
    expect(ever(locked.state, locked.engine, USE)).toBe(false);
    expect(offered(poll("Carol", demo).engine, USE)).toBe(false);
    const h = hunt("Bob", demo);
    expect(ever(h.state, h.engine, USE)).toBe(false);
    expect(everWhenAutomatic(demo, USE)).toBe(false);
  });

  it("is a unique master for 1 pool", () => {
    const { state, engine } = board((s) => {
      const tf = s.frames[0]!;
      if (tf.kind !== "turn") throw new Error("no turn frame");
      Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
      give(s, "Alice", DEMO);
    });
    pick(engine, `play:${DEMO}`);
    drive(engine, () => seat(state, "Alice").permanents.length > 0);
    expect(seat(state, "Alice").pool).toBe(9);
    expect(seat(state, "Alice").permanents[0]!.tags).not.toContain("location");
    expect(engine.registry[DEMO]!.isUnique).toBe(true);
  });

  it("the bot locks it for a vote against it", () => {
    const { state, engine } = poll("Alice", demo);
    pick(engine, "vote:V1:for");
    drive(engine, polls(state, engine, "Bob"));
    expect(bot(state, engine)).toBe(`${USE}V1`);
  });
});

// ---------------------------------------------------------------------------

describe("Vincent Day (201448): the Edge is worth 1 more vote", () => {
  const edge = (vincent: string, holder: string): Tweak => (s) => {
    asVampire(s, vincent, VINCENT);
    s.edge = holder;
  };

  it("2 votes, which go one way, for the Edge", () => {
    const { state, engine } = poll("Bob", edge("M", "Bob"));
    expect(votes(engine)).toEqual(["vote:edge:for=2", "vote:edge:against=2"]);
    pick(engine, "vote:edge:against");
    expect(state.edge).toBeNull();
    finish(state, engine);
    expect(result(state)).toMatchObject({ votesFor: 0, votesAgainst: 2 });
  });

  it("in torpor too [LSJ 20011022], and in a blood hunt", () => {
    expect(votes(poll("Bob", all(edge("M", "Bob"), (s) => { must(s, "M").inTorpor = true; })).engine)).toContain("vote:edge:for=2");
    expect(votes(hunt("Bob", edge("M", "Bob")).engine)).toContain("vote:edge:for=2");
  });

  it("NEGATIVE SPACE: nothing extra for another Methuselah's Edge, and nothing without it", () => {
    expect(votes(poll("Bob", edge("N", "Bob")).engine)).toEqual(["vote:edge:for=1", "vote:edge:against=1"]);
    expect(votes(poll("Bob", edge("M", "Carol")).engine)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("City Gangrel Connections (100351): 1 vote in each political action", () => {
  const city = inPlay("Bob", "g1", CITY);
  const VOTE = "vote:table:g1:Bob:";

  it("its controller's own, once, with no vampire needed", () => {
    const { state, engine } = poll("Bob", all(city, (s) => { seat(s, "Bob").minions = []; }));
    expect(votes(engine)).toEqual([`${VOTE}for=1`, `${VOTE}against=1`]);
    const win = stageWindowFor(state, new Map());
    if (win?.kind !== "referendum") throw new Error("no referendum window");
    expect(win.seats.find((s) => s.seat === "Bob")!.notCast).toEqual([{ label: CITY, count: 1 }]);
    pick(engine, `${VOTE}against`);
    expect(ever(state, engine, VOTE)).toBe(false);
    expect(result(state)).toMatchObject({ votesAgainst: 1, passed: false });
  });

  it("in your own political action too", () => {
    expect(votes(poll("Alice", inPlay("Alice", "g1", CITY)).engine)).toContain("vote:table:g1:Alice:for=1");
  });

  it("NEGATIVE SPACE: none for the others, and none in a blood hunt, which isn't an action (p. 35)", () => {
    expect(votes(poll("Carol", city).engine)).toEqual([]);
    expect(votes(hunt("Bob", city).engine)).toEqual([]);
  });

  it("is a location", () => {
    const { state } = board(city);
    expect(seat(state, "Bob").permanents[0]!.tags).toContain("location");
  });
});

// ---------------------------------------------------------------------------

describe("Kindred Manipulation (101051): a younger vampire's votes and ballots, your way", () => {
  const PLAY = `play:${MANIPULATION}:basic:V1:`;
  /** V1 is a capacity 8 Ventrue antitribu; M is younger. */
  const hold: Tweak = (s) => {
    Object.assign(must(s, "V1"), { clan: "Ventrue antitribu", sect: "sabbat" });
    must(s, "M").capacity = 7;
    give(s, "Alice", MANIPULATION);
  };
  const plays = (engine: VtesEngine): string[] =>
    ids(engine).filter((o) => o.startsWith(PLAY)).map((o) => o.slice(PLAY.length).split(":").slice(0, 2).join(":"));
  /** M casts against, and Alice is asked again. */
  const against = (source: string, tweak: Tweak) => {
    const g = poll("Bob", all(hold, tweak));
    pick(g.engine, `vote:${source}:against`);
    drive(g.engine, polls(g.state, g.engine, "Alice"));
    return g;
  };

  it("turns votes already cast, for 1 blood, and offers no way to abstain", () => {
    const { state, engine } = against("M", prince("M"));
    expect(plays(engine)).toEqual(["M:for"]);
    pick(engine, `${PLAY}M:for`);
    drive(engine, () => events(state, "VotesChanged").length > 0);
    expect(blood(state, "V1")).toBe(6);
    finish(state, engine);
    expect(result(state)).toMatchObject({ votesFor: 2, votesAgainst: 0, passed: true });
  });

  it("turns ballots, and the block's votes with them", () => {
    const { state, engine } = against("ballot:M", priscus("M"));
    pick(engine, `${PLAY}M:for`);
    drive(engine, () => events(state, "VotesChanged").length > 0);
    expect(ref(state).ballots).toMatchObject([{ minion: "M", inFavor: true }]);
    finish(state, engine);
    expect(result(state)).toMatchObject({ votesFor: 3, votesAgainst: 0, passed: true });
  });

  it("limits a vampire that hasn't voted, and doesn't make it vote [RTR 19991001] [LSJ 20030828]", () => {
    const { state, engine } = poll("Alice", all(hold, prince("M")));
    expect(plays(engine)).toEqual(["M:for", "M:against"]);
    pick(engine, `${PLAY}M:for`);
    drive(engine, () => events(state, "VotesChanged").length > 0);
    expect(ref(state).votes).toEqual([]);
    drive(engine, polls(state, engine, "Bob"));
    expect(votes(engine)).toEqual(["vote:M:for=2"]);
    finish(state, engine);
    expect(result(state)).toMatchObject({ votesFor: 0, votesAgainst: 0, passed: false });
  });

  it.each<[string, Tweak]>([
    ["a vampire of the same capacity", (s) => { must(s, "M").capacity = 8; }],
    ["an older vampire", (s) => { must(s, "M").capacity = 9; }],
    ["a vampire with nothing to cast", (s) => { must(s, "M").title = null; }],
    ["when the caller is a plain Ventrue", (s) => { must(s, "V1").clan = "Ventrue"; }],
  ])("NEGATIVE SPACE: not on, or not, %s", (_what, tweak) => {
    expect(plays(poll("Alice", all(hold, prince("M"), tweak)).engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not on a vampire that a card made abstain", () => {
    const { engine } = poll("Alice", all(hold, prince("M")));
    engine.forceAbstain("M");
    expect(plays(engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not with no blood to pay", () => {
    const { state, engine } = poll("Alice", all(hold, prince("M")));
    expect(plays(engine)).not.toEqual([]);
    must(state, "V1").blood = 0;
    expect(plays(engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not on an automatic pass [PIB 20150105] [LSJ 19980107], and not in a blood hunt (p. 35)", () => {
    expect(everWhenAutomatic(all(hold, prince("M")), PLAY)).toBe(false);
    const h = hunt("Alice", all(hold, prince("M")));
    expect(ever(h.state, h.engine, `play:${MANIPULATION}`)).toBe(false);
  });

  it("NEGATIVE SPACE: not by another Methuselah, and not outside a referendum", () => {
    const other = poll("Bob", all(prince("V1"), (s) => {
      Object.assign(must(s, "M"), { clan: "Ventrue antitribu", capacity: 10 });
      give(s, "Bob", MANIPULATION);
    }));
    expect(ever(other.state, other.engine, `play:${MANIPULATION}`)).toBe(false);
    const { state, engine } = board(hold);
    pick(engine, "bleed:V1");
    let seen = false;
    drive(engine, () => {
      seen ||= offered(engine, `play:${MANIPULATION}`);
      return state.frames.every((f) => f.kind === "turn");
    });
    expect(seen).toBe(false);
  });

  it("the bot turns a vote against its referendum, and doesn't spend the card before one is cast", () => {
    // Alice has the fewest minions, so the Uprising is good for her.
    const more: Tweak = all(prince("M"), (s) => { seat(s, "Bob").minions.push(makeMinion("X", "Bob"), makeMinion("Y", "Bob")); });
    const cast = against("M", more);
    expect(bot(cast.state, cast.engine)).toContain(`${PLAY}M:for`);
    const early = poll("Alice", all(hold, more));
    expect(offered(early.engine, PLAY)).toBe(true);
    expect(bot(early.state, early.engine)).not.toContain(PLAY);
  });
});

// ---------------------------------------------------------------------------

describe("Confusion of the Eye (100406) [obf]: a smaller bleed", () => {
  const PLAY = `play:${CONFUSION}:basic:M:`;
  const bled = (tweak: Tweak, by = "V1") => {
    const g = board((s) => {
      must(s, "M").disciplines = { obf: "basic" };
      must(s, "V1").capacity = 7;
      give(s, "Bob", CONFUSION);
      tweak(s);
    });
    pick(g.engine, `bleed:${by}`);
    return g;
  };
  const seen = (tweak: Tweak): boolean => {
    const { state, engine } = bled(tweak);
    let found = false;
    drive(engine, () => {
      found ||= offered(engine, `play:${CONFUSION}`);
      return state.frames.every((f) => f.kind === "turn");
    });
    return found;
  };

  it("cuts a younger vampire's bleed, or an ally's, by 1", () => {
    for (const by of ["V1", "AL"]) {
      const { state, engine } = bled((s) => {
        seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 3));
        attach(s, by, "lent", "Double Deuce", { statics: { bleed: 1 } });
      }, by);
      drive(engine, () => offered(engine, PLAY));
      pick(engine, PLAY);
      drive(engine, () => state.frames.every((f) => f.kind === "turn"));
      expect(seat(state, "Bob").pool, by).toBe(9);
    }
  });

  it("NEGATIVE SPACE: not against a vampire of the same capacity or more, or by a locked vampire", () => {
    expect(seen(() => {})).toBe(true);
    expect(seen((s) => { must(s, "V1").capacity = 8; })).toBe(false);
    expect(seen((s) => { must(s, "V1").capacity = 9; })).toBe(false);
    expect(seen((s) => { must(s, "M").locked = true; })).toBe(false);
  });
});

describe("Confusion of the Eye (100406) [OBF]: the acting vampire has no votes", () => {
  const PLAY = `play:${CONFUSION}:superior:M:V1:`;
  const hold: Tweak = (s) => {
    must(s, "M").disciplines = { obf: "superior" };
    give(s, "Bob", CONFUSION);
  };
  /** Parity Shift names a Methuselah with more pool than its caller. */
  const richBob: Tweak = (s) => { seat(s, "Bob").pool = 35; };
  const played = (tweak: Tweak, card = UPRISING) => {
    const g = poll("Bob", all(hold, tweak), card);
    pick(g.engine, PLAY);
    drive(g.engine, () => ref(g.state).abstaining !== undefined);
    drive(g.engine, polls(g.state, g.engine, "Alice"));
    return g;
  };

  it("the caller casts neither votes nor ballots, but its controller still has the calling card and the Edge", () => {
    for (const title of [prince, priscus]) {
      const { state, engine } = played(all(title("V1"), (s) => { s.edge = "Alice"; }));
      expect(votes(engine)).toEqual([
        "vote:edge:for=1", "vote:edge:against=1", "vote:caller:for=1", "vote:caller:against=1",
      ]);
      pick(engine, "vote:caller:for");
      finish(state, engine);
      // Anarchist Uprising asks for no title, so it can still pass.
      expect(result(state)).toMatchObject({ votesFor: 1, passed: true });
    }
  });

  it("bars a caller with no votes yet from votes that a card gives it later", () => {
    const { engine, state } = played(() => {});
    engine.grantVotes({ minion: "V1" }, 3);
    expect(votes(engine)).toEqual(["vote:caller:for=1", "vote:caller:against=1"]);
    expect(ref(state).forcedFail).toBeUndefined();
  });

  it("fails a referendum that requires a prince or justicar, whatever the votes", () => {
    const { state, engine } = played(all(prince("V1"), richBob), "Parity Shift");
    expect(ref(state).forcedFail).toBe(true);
    pick(engine, "vote:caller:for");
    finish(state, engine);
    expect(result(state)).toMatchObject({ votesFor: 1, votesAgainst: 0, passed: false });
  });

  it("and one that requires any titled vampire, or that only a titled vampire can call on a card in play", () => {
    expect(ref(played(prince("V1"), "Reinforcements").state).forcedFail).toBe(true);
    // The New Inquisition: "titled vampires can call a referendum to burn
    // this card".
    const { state, engine } = board(all(hold, prince("V1"), inPlay("Carol", "ni", "The New Inquisition")));
    pick(engine, "act:The New Inquisition:ni:");
    drive(engine, polls(state, engine, "Bob"));
    pick(engine, PLAY);
    drive(engine, () => ref(state).abstaining !== undefined);
    expect(ref(state)).toMatchObject({ fromCardInPlay: true, forcedFail: true });
  });

  it("can still fail one whose caller already abstains", () => {
    const { state, engine } = poll("Bob", all(hold, prince("V1"), richBob), "Parity Shift");
    engine.forceAbstain("V1");
    pick(engine, PLAY);
    drive(engine, () => ref(state).forcedFail === true);
    expect(ref(state).abstaining).toEqual(["V1"]);
    const plain = poll("Bob", all(hold, prince("V1")));
    plain.engine.forceAbstain("V1");
    expect(offered(plain.engine, `play:${CONFUSION}`)).toBe(false);
  });

  it("NEGATIVE SPACE: not after a vote or a ballot is cast", () => {
    for (const [title, source] of [[prince, "V1"], [priscus, "ballot:V1"]] as const) {
      const { state, engine } = poll("Alice", all(hold, title("V1")));
      pick(engine, `vote:${source}:for`);
      expect(ever(state, engine, `play:${CONFUSION}`)).toBe(false);
    }
  });

  it("NEGATIVE SPACE: not with basic Obfuscate, on an automatic pass, or in a blood hunt (p. 35)", () => {
    const basic = poll("Bob", all(hold, prince("V1"), (s) => { must(s, "M").disciplines = { obf: "basic" }; }));
    expect(ever(basic.state, basic.engine, `play:${CONFUSION}`)).toBe(false);
    expect(everWhenAutomatic(all(hold, prince("V1")), `play:${CONFUSION}`)).toBe(false);
    const h = hunt("Bob", all(hold, prince("V1")));
    expect(ever(h.state, h.engine, `play:${CONFUSION}`)).toBe(false);
  });

  it("the bot plays it on a referendum that hurts it, and not on one it wants", () => {
    const bad = poll("Bob", all(hold, prince("V1")));
    expect(bot(bad.state, bad.engine)).toContain(PLAY);
    // 3 of the 4 points on Carol, who is Bob's prey, and 1 on Alice.
    const good = board((s) => {
      give(s, "Alice", "Kine Resources Contested");
      all(hold, prince("V1"))(s);
    });
    pick(good.engine, "play:Kine Resources Contested");
    drive(good.engine, () => offered(good.engine, "terms:"));
    const terms = ids(good.engine).find((o) => o.includes("Carol=3") && o.includes("Alice=1"));
    pick(good.engine, terms!);
    drive(good.engine, polls(good.state, good.engine, "Bob"));
    expect(offered(good.engine, PLAY)).toBe(true);
    expect(bot(good.state, good.engine)).not.toContain(PLAY);
  });
});
