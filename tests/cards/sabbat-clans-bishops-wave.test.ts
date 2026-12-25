/**
 * Bundle I, wave I11 (docs/sabbat-clans-design.md §8): the last cards of
 * Kindred Most Wanted's Gangrel antitribu deck. Hartmut Stover (200575),
 * Phillipe Rigaud (201123), and Inquisition (100988).
 *
 * It starts in Alice's turn with V1. Her prey is Bob (W and M), and Carol (N)
 * is Bob's prey and Alice's predator.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { currentStealth } from "../../src/engine/derived.ts";
import type { GameState, LegalOption, PermanentInPlay, ReferendumFrame, VtesEngine } from "../../src/engine/index.ts";
import { groupChoices } from "../../src/ui/choices.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import { asVampire, attach, blood, board, drive, events, give, ids, must, offered, pick, seat, taken } from "./block-combat.ts";

const HARTMUT = "Hartmut Stover (G3)";
const PHILLIPE = "Phillipe Rigaud (G4)";
const INQUISITION = "Inquisition";
/** A political action with no terms and no requirement. */
const UPRISING = "Anarchist Uprising";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
const as = (id: string, over: Partial<ReturnType<typeof must>>): Tweak => (s) => void Object.assign(must(s, id), over);
const hand = (who: string, ...names: string[]): Tweak => (s) => give(s, who, ...names);
const add = (who: string, id: string, over: Partial<ReturnType<typeof must>> = {}): Tweak => (s) =>
  void seat(s, who).minions.push(makeMinion(id, who, { blood: 5, capacity: 5, ...over }));
const onIt = (minion: string, id: string, name: string, over: Partial<PermanentInPlay> = {}): Tweak => (s) =>
  void attach(s, minion, id, name, over);

const agent = (): HeuristicAgent => new HeuristicAgent({ seed: 4 });
const bot = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return agent().decide(dp, dp.options, viewFor(state, dp.seat));
};
const option = (engine: VtesEngine, prefix: string): LegalOption => {
  const o = engine.decision()!.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return o;
};
const score = (state: GameState, engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  return agent().score(option(engine, prefix), dp, viewFor(state, dp.seat));
};

const refOf = (s: GameState): ReferendumFrame | undefined =>
  s.frames.find((f): f is ReferendumFrame => f.kind === "referendum");
const polls = (s: GameState, engine: VtesEngine, who: string) => (): boolean =>
  refOf(s)?.step === "polling" && engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling";
const finish = (s: GameState, engine: VtesEngine): void => drive(engine, () => refOf(s) === undefined);
const result = (s: GameState) => events(s, "ReferendumResolved").at(-1);
/** Who has been asked to block the action underway, in order. */
const askedToBlock = (engine: VtesEngine, over: () => boolean): string[] => {
  const asked: string[] = [];
  drive(engine, () => {
    if (over()) return true;
    const dp = engine.decision()!;
    if (dp.options.some((o) => o.kind === "declareBlock") && !asked.includes(dp.seat)) asked.push(dp.seat);
    return false;
  });
  return asked;
};

// ---------------------------------------------------------------------------

describe("Hartmut Stover (200575): a vote against his referendum costs a blood", () => {
  const archbishop: Tweak = all((s) => asVampire(s, "V1", HARTMUT), as("V1", { title: "archbishop", sect: "sabbat" }));
  const prince = (id: string): Tweak => as(id, { title: "prince", sect: "camarilla", blood: 5, capacity: 5 });

  /** V1 calls a referendum, up to `who`'s first turn to poll. */
  const poll = (who: string, tweak: Tweak): { state: GameState; engine: VtesEngine } => {
    const { state, engine } = board((s) => {
      for (const x of s.seats) x.pool = 30;
      give(s, "Alice", UPRISING);
      tweak(s);
    });
    pick(engine, `play:${UPRISING}`);
    drive(engine, polls(state, engine, who), ["terms:"]);
    return { state, engine };
  };

  it("charges each vampire that voted against, his controller's own too, once results are tallied", () => {
    const { state, engine } = poll(
      "Alice",
      all(archbishop, prince("M"), prince("N"), add("Alice", "V2", { title: "prince", sect: "camarilla" })),
    );
    pick(engine, "vote:V2:against");
    drive(engine, polls(state, engine, "Bob"));
    pick(engine, "vote:M:against");
    drive(engine, polls(state, engine, "Carol"));
    pick(engine, "vote:N:for");
    // Nothing is due while the polls are open.
    expect(["V2", "M", "N"].map((m) => blood(state, m))).toEqual([5, 5, 5]);
    finish(state, engine);
    expect(["V2", "M", "N"].map((m) => blood(state, m))).toEqual([4, 4, 5]);
    // The votes still count.
    expect(result(state)).toMatchObject({ votesAgainst: 4, votesFor: 2, passed: false });
  });

  it("charges them when the referendum passes, too", () => {
    const { state, engine } = poll("Alice", all(archbishop, prince("M"), prince("N")));
    pick(engine, "vote:V1:for");
    drive(engine, polls(state, engine, "Bob"));
    pick(engine, "vote:M:against");
    drive(engine, polls(state, engine, "Carol"));
    pick(engine, "vote:N:for");
    finish(state, engine);
    expect(result(state)?.passed).toBe(true);
    expect(blood(state, "M")).toBe(4);
  });

  it("charges a vampire once, however many times it cast, and lets one with no blood vote", () => {
    const twice = poll("Bob", all(archbishop, prince("M"), as("M", { capacity: 8 })));
    refOf(twice.state)!.bloodVoteOffers = [{ minCapacity: 4, votesPerBlood: 1 }];
    pick(twice.engine, "vote:M:against");
    drive(twice.engine, polls(twice.state, twice.engine, "Bob"));
    pick(twice.engine, ids(twice.engine).find((x) => x.startsWith("vote:blood:M:") && x.endsWith(":against"))!);
    // 1 for the bought vote so far, and 1 at the tally for both.
    expect(blood(twice.state, "M")).toBe(4);
    finish(twice.state, twice.engine);
    expect(result(twice.state)?.votesAgainst).toBe(3);
    expect(blood(twice.state, "M")).toBe(3);

    const empty = poll("Bob", all(archbishop, prince("M"), as("M", { blood: 0 })));
    pick(empty.engine, "vote:M:against");
    finish(empty.state, empty.engine);
    expect(blood(empty.state, "M")).toBe(0);
    expect(result(empty.state)?.votesAgainst).toBe(2);
  });

  it("charges nobody for the Edge's vote, or in another vampire's referendum", () => {
    const edge = poll("Bob", all(archbishop, prince("M"), (s) => void (s.edge = "Bob")));
    pick(edge.engine, "vote:edge:against");
    finish(edge.state, edge.engine);
    expect(result(edge.state)?.votesAgainst).toBe(1);
    expect(blood(edge.state, "M")).toBe(5);

    // Hartmut is Alice's, but V1 calls it.
    const other = poll(
      "Bob",
      all(prince("M"), add("Alice", "H", { locked: true }), (s) => asVampire(s, "H", HARTMUT)),
    );
    expect(option(other.engine, "vote:M:against")).not.toHaveProperty("tallyTax");
    pick(other.engine, "vote:M:against");
    finish(other.state, other.engine);
    expect(result(other.state)?.votesAgainst).toBe(2);
    expect(blood(other.state, "M")).toBe(5);
  });

  it("the vote's option says what it costs, and a bot counts it", () => {
    const { state, engine } = poll("Bob", all(archbishop, prince("M")));
    expect(option(engine, "vote:M:against")).toMatchObject({ tallyTax: 1 });
    expect(option(engine, "vote:M:for")).not.toHaveProperty("tallyTax");
    const free = poll("Bob", all(archbishop, prince("M"), (s) => void must(s, "V1").attached.pop()));
    expect(score(state, engine, "vote:M:against")).toBeLessThan(score(free.state, free.engine, "vote:M:against"));
    expect(score(state, engine, "vote:M:for")).toBe(score(free.state, free.engine, "vote:M:for"));
  });

  const USE = `ability:${HARTMUT}:V1:edgePool`;
  const discardPhase = (engine: VtesEngine, who: string) => (): boolean =>
    engine.decision()?.window === "turn.discard" && engine.decision()?.seat === who;

  it("burns the Edge in his controller's discard phase for 1 pool, once, even from torpor", () => {
    const { state, engine } = board(all(archbishop, as("V1", { inTorpor: true }), (s) => void (s.edge = "Alice")));
    let early = false;
    drive(engine, () => {
      if (discardPhase(engine, "Alice")()) return true;
      early ||= offered(engine, USE);
      return false;
    }, ["end"]);
    expect(early).toBe(false);
    // A pool now, for an Edge that the next bleed can take, is worth having.
    expect(bot(state, engine)).toBe(USE);
    pick(engine, USE);
    expect(seat(state, "Alice").pool).toBe(11);
    expect(state.edge).toBeNull();
    expect(offered(engine, USE)).toBe(false);
  });

  it("isn't offered without the Edge, or in another Methuselah's discard phase", () => {
    const without = board(all(archbishop, (s) => void (s.edge = "Bob")));
    drive(without.engine, discardPhase(without.engine, "Alice"), ["end"]);
    expect(offered(without.engine, USE)).toBe(false);

    const { state, engine } = board(all(archbishop, (s) => void (s.edge = "Alice")));
    drive(engine, discardPhase(engine, "Alice"), ["end"]);
    expect(offered(engine, USE)).toBe(true);
    let later = false;
    drive(engine, () => {
      const dp = engine.decision()!;
      if (dp.seat !== "Alice") later ||= offered(engine, USE);
      else if (dp.window !== "turn.discard") later ||= offered(engine, USE);
      return discardPhase(engine, "Bob")();
    }, ["pass", "end"]);
    expect(later).toBe(false);
    expect(state.edge).toBe("Alice");
  });
});

// ---------------------------------------------------------------------------

describe("Phillipe Rigaud (201123): he must diablerize an older vampire in torpor", () => {
  const phillipe: Tweak = all((s) => asVampire(s, "V1", PHILLIPE), as("V1", { capacity: 7, blood: 5, sect: "sabbat" }));
  const torpid = (id: string, capacity: number): Tweak => as(id, { inTorpor: true, capacity, blood: 1 });
  const free = (engine: VtesEngine): boolean => offered(engine, "end") && offered(engine, "bleed:V1");

  it("offers nothing else while an older one is there, whoever controls it", () => {
    const { state, engine } = board(all(phillipe, add("Alice", "V2"), torpid("M", 8)));
    expect(ids(engine)).toEqual(["diablerize:V1:M"]);
    const dp = engine.decision()!;
    expect(JSON.stringify(groupChoices(state, dp, dp.options, "Alice"))).toContain("Mandatory");

    // His own controller's counts (design §5).
    const own = board(all(phillipe, add("Alice", "V2", { capacity: 9, inTorpor: true })));
    expect(ids(own.engine)).toEqual(["diablerize:V1:V2"]);
  });

  it("NEGATIVE: a vampire no older than he is doesn't compel him, and can't stand in for one who does", () => {
    const younger = board(all(phillipe, torpid("M", 7), torpid("W", 3)));
    expect(free(younger.engine)).toBe(true);
    expect(ids(younger.engine)).toEqual(expect.arrayContaining(["diablerize:V1:M", "diablerize:V1:W"]));

    const both = board(all(phillipe, torpid("M", 8), torpid("W", 3)));
    expect(ids(both.engine)).toEqual(["diablerize:V1:M"]);
  });

  it("NEGATIVE: without his text, nobody is compelled", () => {
    const { engine } = board(all(as("V1", { capacity: 7 }), torpid("M", 8)));
    expect(free(engine)).toBe(true);
  });

  it("he's free when he can't take it [LSJ 20050514]", () => {
    const { engine: haven } = board(all(phillipe, torpid("M", 8), onIt("M", "sh", "Secure Haven")));
    expect(free(haven)).toBe(true);
    expect(offered(haven, "diablerize:V1:M")).toBe(false);

    const { engine: alastor } = board(all(phillipe, torpid("M", 8), onIt("V1", "al", "Alastor")));
    expect(free(alastor)).toBe(true);

    const { engine: hostage } = board(all(phillipe, torpid("M", 8), as("M", { counters: { hostage: 1 } })));
    expect(free(hostage)).toBe(true);

    // "…cannot perform the same action again this turn" (Change of Target).
    const { engine: repeat } = board(all(phillipe, torpid("M", 8), as("V1", { cannotRepeat: ["diablerize"] })));
    expect(free(repeat)).toBe(true);
    expect(offered(repeat, "diablerize:V1:M")).toBe(false);

    // Two surcharges on a directed action, and 1 blood. A diablerie of his
    // own controller's vampire isn't directed, so that one he can pay for.
    const taxed = all(phillipe, as("V1", { blood: 1 }), onIt("V1", "tl", "Talons of the Dead"), onIt("V1", "kb", "Kaymakli Barrier"));
    const { engine: poor } = board(all(taxed, torpid("M", 8)));
    expect(offered(poor, "end")).toBe(true);
    const { engine: own } = board(all(taxed, torpid("M", 8), add("Alice", "V2", { capacity: 9, inTorpor: true })));
    expect(ids(own)).toEqual(["diablerize:V1:V2"]);
  });

  it("the hunt that he must make comes first", () => {
    const { engine } = board(all(phillipe, as("V1", { blood: 0 }), torpid("M", 8)));
    expect(ids(engine)).toEqual(["hunt:V1"]);
  });

  it("stands beside another vampire's mandatory bleed, and isn't one of the turn's non-mandatory actions", () => {
    const { state, engine } = board(
      all(phillipe, add("Alice", "E"), (s) => asVampire(s, "E", "Elen Kamjian (G6)"), add("Alice", "V3", { locked: true }), torpid("M", 8)),
    );
    expect(ids(engine).sort()).toEqual(["bleed:E", "diablerize:V1:M"]);
    pick(engine, "diablerize:V1:M");
    const turn = state.frames[0];
    if (turn?.kind !== "turn") throw new Error("no turn");
    expect(turn.nonMandatoryActions ?? 0).toBe(0);

    // A younger one's is a free choice, so it counts.
    const younger = board(all(phillipe, torpid("M", 6)));
    pick(younger.engine, "diablerize:V1:M");
    const other = younger.state.frames[0];
    expect(other?.kind === "turn" && other.nonMandatoryActions).toBe(1);
  });

  it("compels nobody while he's locked or in torpor", () => {
    for (const over of [{ locked: true }, { inTorpor: true }]) {
      const { engine } = board(all(phillipe, as("V1", over), add("Alice", "V2"), torpid("M", 8)));
      expect(offered(engine, "end")).toBe(true);
      expect(offered(engine, "bleed:V2")).toBe(true);
    }
  });

  it("frees the others once he has tried, and owes it again if he unlocks [ANK 20211010]", () => {
    const { state, engine } = board(all(phillipe, add("Alice", "V2"), torpid("M", 8)));
    pick(engine, "diablerize:V1:M");
    drive(engine, () => engine.decision()?.window === "turn.minion", ["block:W"]);
    expect(must(state, "V1").locked).toBe(true);
    expect(must(state, "M").inTorpor).toBe(true);
    expect(offered(engine, "bleed:V2")).toBe(true);
    must(state, "V1").locked = false;
    expect(ids(engine).filter((x) => !x.startsWith("diablerize:V1:M"))).toEqual([]);
  });

  it("an action card that diablerizes the older one will do", () => {
    const { engine } = board(all(phillipe, as("V1", { disciplines: { obf: "superior" } }), torpid("M", 8), hand("Alice", "Cloak of Blood")));
    expect(offered(engine, "play:Cloak of Blood")).toBe(true);
    expect(ids(engine).every((x) => x.startsWith("diablerize:V1:M") || x.startsWith("play:Cloak of Blood"))).toBe(true);
  });

  it("can't block an undirected action, and can block a directed one", () => {
    const run = (act: string, tweak: Tweak = () => {}): boolean => {
      const { state, engine } = board(all((s) => asVampire(s, "M", PHILLIPE), as("M", { sect: "sabbat" }), tweak));
      pick(engine, act);
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "block:M");
        return !state.frames.some((f) => f.kind === "action");
      });
      return seen;
    };
    expect(run("bleed:V1")).toBe(true);
    expect(run("hunt:V1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Inquisition (100988): bishops lose their titles", () => {
  const sabbat: Tweak = as("V1", { sect: "sabbat" });
  const bishop = (id: string, over: Partial<ReturnType<typeof must>> = {}): Tweak =>
    as(id, { title: "bishop", sect: "sabbat", blood: 5, capacity: 6, ...over });
  const PLAY = `play:${INQUISITION}:`;
  const picks = (engine: VtesEngine): string[] =>
    ids(engine).filter((x) => x.startsWith(`choice:${INQUISITION}:`)).map((x) => x.split(":").at(-1)!);
  const over = (state: GameState) => (): boolean => !state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay");
  /** V1 plays it and chooses `chosen`, then says that's all. */
  const play = (tweak: Tweak, ...chosen: string[]): { state: GameState; engine: VtesEngine } => {
    const { state, engine } = board(all(sabbat, hand("Alice", INQUISITION), tweak));
    pick(engine, PLAY);
    for (const id of chosen) {
      const answer = ids(engine).find((x) => x.endsWith(`prePlayPick:${id}`));
      if (!answer) throw new Error(`${id} can't be chosen: ${ids(engine).join(", ")}`);
      pick(engine, answer);
    }
    if (picks(engine).includes("done")) pick(engine, ids(engine).find((x) => x.endsWith(":done"))!);
    return { state, engine };
  };

  it("needs a ready Sabbat vampire and a bishop: no archbishop, and no bishop outside the Sabbat", () => {
    const offers = (tweak: Tweak): boolean => offered(board(all(sabbat, hand("Alice", INQUISITION), tweak)).engine, PLAY);
    expect(offers(bishop("M"))).toBe(true);
    expect(offers(all(bishop("M"), as("V1", { sect: "camarilla" })))).toBe(false);
    expect(offers(all(bishop("M"), as("V1", { inTorpor: true })))).toBe(false);
    expect(offers(all(bishop("M"), as("V1", { locked: true })))).toBe(false);
    expect(offers(() => {})).toBe(false);
    expect(offers(as("M", { title: "archbishop", sect: "sabbat" }))).toBe(false);
    // The title is dormant in another sect (p. 39).
    expect(offers(bishop("M", { sect: "independent" }))).toBe(false);
    // An ally isn't a vampire.
    expect(offers(all(bishop("M"), sabbat, (s) => void seat(s, "Alice").minions.splice(0, 1, makeAlly("V1", "Alice", 3, { sect: "sabbat" }))))).toBe(false);
  });

  it("chooses one or more, a torpid one and your own included", () => {
    const { engine } = board(all(sabbat, hand("Alice", INQUISITION), bishop("V1"), bishop("M", { inTorpor: true }), bishop("N")));
    pick(engine, PLAY);
    // At least one, so there's no stopping yet.
    expect(picks(engine).sort()).toEqual(["M", "N", "V1"]);
    pick(engine, ids(engine).find((x) => x.endsWith(":N"))!);
    expect(picks(engine).sort()).toEqual(["M", "V1", "done"]);
  });

  it("takes the title and does 2 unpreventable damage to each chosen one, and to no other", () => {
    const { state, engine } = play(all(bishop("W"), bishop("M"), bishop("N")), "M", "N");
    drive(engine, over(state));
    for (const id of ["M", "N"]) {
      expect(must(state, id).title, id).toBeNull();
      expect(blood(state, id), id).toBe(3);
    }
    expect(must(state, "W").title).toBe("bishop");
    expect(blood(state, "W")).toBe(5);
  });

  it("its damage sends a vampire that can't mend it to torpor", () => {
    const { state, engine } = play(bishop("M", { blood: 1 }), "M");
    drive(engine, over(state));
    expect(must(state, "M")).toMatchObject({ inTorpor: true, title: null, blood: 0 });
  });

  it("only the chosen bishops' controllers can block it, clockwise (design §5)", () => {
    const one = play(all(bishop("M"), bishop("N")), "N");
    expect(askedToBlock(one.engine, over(one.state))).toEqual(["Carol"]);

    const two = play(all(bishop("M"), bishop("N")), "N", "M");
    expect(askedToBlock(two.engine, over(two.state))).toEqual(["Bob", "Carol"]);
  });

  it("is undirected when every chosen bishop is your own: the prey, and then the predator", () => {
    const { state, engine } = play(all(bishop("V1"), bishop("M")), "V1");
    expect(askedToBlock(engine, over(state))).toEqual(["Bob", "Carol"]);
    expect(must(state, "V1").title).toBeNull();
    expect(must(state, "M").title).toBe("bishop");
  });

  it("does nothing when it's blocked, or to one who is no bishop when it resolves", () => {
    const blocked = play(bishop("M"), "M");
    drive(blocked.engine, () => offered(blocked.engine, "block:W"));
    const action = blocked.state.frames.find((f) => f.kind === "action");
    if (action?.kind !== "action") throw new Error("no action underway");
    expect(currentStealth(blocked.state, action.actionId)).toBe(1);
    // Taken away, so that the block succeeds.
    blocked.engine.emit({ type: "StealthModified", actionId: action.actionId, delta: -1, source: "test" });
    drive(blocked.engine, over(blocked.state), ["block:W"]);
    expect(events(blocked.state, "ActionResolved").at(-1)).not.toMatchObject({ outcome: "success" });
    expect(must(blocked.state, "M")).toMatchObject({ title: "bishop", blood: 5 });

    const { state, engine } = play(all(bishop("M"), bishop("N")), "M", "N");
    must(state, "N").title = null;
    drive(engine, over(state));
    expect(blood(state, "N")).toBe(5);
    expect(taken(state, "N")).toEqual([]);
    expect(blood(state, "M")).toBe(3);
  });

  it("a bot plays it on its rivals' bishops, leaves its own alone, and stops", () => {
    const { state, engine } = board(all(sabbat, hand("Alice", INQUISITION), bishop("V1"), bishop("M"), bishop("N")));
    expect(score(state, engine, PLAY)).toBeGreaterThan(score(state, engine, "end"));
    pick(engine, PLAY);
    expect(bot(state, engine)).toMatch(/:M$/);
    pick(engine, bot(state, engine));
    expect(bot(state, engine)).toMatch(/:N$/);
    pick(engine, bot(state, engine));
    expect(bot(state, engine)).toMatch(/:done$/);

    // Only its own: a play it never wants.
    const own = board(all(sabbat, hand("Alice", INQUISITION), bishop("V1")));
    expect(score(own.state, own.engine, PLAY)).toBeLessThan(0);
  });
});
