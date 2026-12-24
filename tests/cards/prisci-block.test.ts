/**
 * The prisci block (docs/ballots-design.md §2, p. 40): the prisci as a group
 * have 3 votes, cast by a sub-referendum in which each ready priscus has 1
 * ballot. More ballots win the block, and a tie abstains.
 */

import { describe, expect, it } from "vitest";
import type {
  GameState,
  LegalOption,
  MinionState,
  PermanentInPlay,
  PermanentStatics,
  ReferendumFrame,
} from "../../src/engine/index.ts";
import { VtesEngine, pollingOptionsFor, prisciBlock, referendumTally, viewFor } from "../../src/engine/index.ts";
import { loggedOption } from "../../src/ui/history.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type Vote = Extract<LegalOption, { kind: "castVote" }>;

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function ref(state: GameState): ReferendumFrame {
  const f = state.frames.find((x) => x.kind === "referendum");
  if (!f || f.kind !== "referendum") throw new Error("no referendum underway");
  return f;
}

function perm(id: string, statics: PermanentStatics = {}, tags: string[] = []): PermanentInPlay {
  return { card: { id, name: id }, locked: false, usedThisPhase: false, statics, tags };
}

const pass3: Array<[string, string]> = [["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"]];

/** Alice's V1 calls Anarchist Uprising (no terms) and reaches polling. */
function toPolling(state: GameState): VtesEngine {
  state.seats[0]!.hand.push({ id: "au1", name: "Anarchist Uprising" });
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", "play:Anarchist Uprising"], ...pass3, ...pass3, ...pass3, ...pass3]);
  return engine;
}

/** Pass until the referendum is gone. */
function finish(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 30 && state.frames.some((f) => f.kind === "referendum"); i++) {
    runTrace(engine, [[engine.decision()!.seat, "pass"]]);
  }
}

/** Pass until `seat` decides, then cast `id`. */
function cast(engine: VtesEngine, seat: string, id: string): void {
  walkTo(engine, seat);
  runTrace(engine, [[seat, id]]);
}

function walkTo(engine: VtesEngine, seat: string): void {
  for (let i = 0; i < 10 && engine.decision()!.seat !== seat; i++) {
    runTrace(engine, [[engine.decision()!.seat, "pass"]]);
  }
  expect(engine.decision()!.seat).toBe(seat);
}

/** What `seat` could cast now, whoever's turn it is to decide. */
const offered = (state: GameState, seat: string): Vote[] =>
  pollingOptionsFor(state, ref(state), seat, (n) => !!testRegistry[n]?.isPoliticalAction).filter(
    (o): o is Vote => o.kind === "castVote",
  );
const ids = (state: GameState, seat: string): string[] => offered(state, seat).map((o) => o.id);
const resolved = (state: GameState) => state.eventLog.find((e) => e.type === "ReferendumResolved");

/** Prisci W and M (Bob) and N (Carol), plus `more` for Carol. */
function prisci(more = 0): GameState {
  const state = threeSeatGame();
  for (const id of ["W", "M", "N"]) find(state, id).title = "priscus";
  for (let i = 1; i <= more; i++) {
    state.seats[2]!.minions.push(makeMinion(`P${i}`, "Carol", { title: "priscus" }));
  }
  return state;
}

describe("the block (p. 40)", () => {
  it("a priscus is offered 1 ballot each way, and no vote", () => {
    const state = prisci();
    toPolling(state);
    expect(offered(state, "Bob").filter((o) => o.minion === "W")).toEqual([
      expect.objectContaining({ id: "vote:ballot:W:for", ballot: true, count: 1, swing: 3 }),
      expect.objectContaining({ id: "vote:ballot:W:against", ballot: true, count: 1, swing: 3 }),
    ]);
    expect(offered(state, "Bob").find((o) => o.id === "vote:ballot:W:for")!.label).toContain("1 ballot for");
    expect(ids(state, "Bob")).not.toContain("vote:W:for");
  });

  it("1 for and 4 against, across Methuselahs, is 3 against, not 1 to 4", () => {
    const state = prisci(2);
    const engine = toPolling(state);
    cast(engine, "Bob", "vote:ballot:W:for");
    cast(engine, "Bob", "vote:ballot:M:against");
    for (const p of ["N", "P1", "P2"]) cast(engine, "Carol", `vote:ballot:${p}:against`);
    expect(prisciBlock(ref(state))).toEqual({
      ballots: { for: 1, against: 4 },
      side: "against",
      votes: { for: 0, against: 3 },
    });
    expect(ref(state).votes).toEqual([]); // a ballot is never a vote
    finish(engine, state);
    expect(resolved(state)).toMatchObject({ passed: false, votesFor: 0, votesAgainst: 3 });
  });

  it("a tie abstains, and a ballot that breaks it moves the block", () => {
    const state = prisci();
    const engine = toPolling(state);
    cast(engine, "Bob", "vote:ballot:W:for");
    expect(referendumTally(state, ref(state))).toEqual({ for: 3, against: 0 });
    // The next one makes a tie, so it takes the 3 away.
    cast(engine, "Bob", "vote:ballot:M:against");
    expect(referendumTally(state, ref(state))).toEqual({ for: 0, against: 0 });
    expect(offered(state, "Carol").find((o) => o.id === "vote:ballot:N:against")!.swing).toBe(3);
    cast(engine, "Carol", "vote:ballot:N:against");
    expect(referendumTally(state, ref(state))).toEqual({ for: 0, against: 3 });
    expect(state.eventLog.filter((e) => e.type === "VoteCast").map((e) => e.type === "VoteCast" && e.block)).toEqual([
      "for", "abstain", "against",
    ]);
  });

  it("a ballot that can't move the block moves nothing", () => {
    const state = prisci();
    const engine = toPolling(state);
    cast(engine, "Bob", "vote:ballot:W:for");
    const n = offered(state, "Carol").filter((o) => o.minion === "N");
    expect(n.map((o) => [o.inFavor, o.swing])).toEqual([[true, 0], [false, 3]]);
  });

  it("a priscus in torpor has no ballot (p. 34); a locked one has (p. 28)", () => {
    const state = prisci();
    toPolling(state);
    find(state, "W").inTorpor = true;
    find(state, "M").locked = true;
    expect(ids(state, "Bob").some((id) => id.includes("ballot:W"))).toBe(false);
    expect(ids(state, "Bob")).toContain("vote:ballot:M:for");
  });

  it("no other title has a ballot", () => {
    const state = threeSeatGame();
    find(state, "W").title = "cardinal";
    toPolling(state);
    expect(offered(state, "Bob").some((o) => o.ballot)).toBe(false);
    expect(offered(state, "Bob").find((o) => o.id === "vote:W:for")!.count).toBe(3);
  });

  it("the agent's view has the block's votes in its tally", () => {
    const state = prisci();
    const engine = toPolling(state);
    cast(engine, "Bob", "vote:ballot:W:against");
    expect(viewFor(state, "Alice").referendum).toMatchObject({ votesFor: 0, votesAgainst: 3 });
  });
});

describe("one vampire, one direction (p. 28) [LSJ 20051113-2]", () => {
  /** W is a priscus with +1 vote from a card. */
  function game(): GameState {
    const state = prisci();
    find(state, "W").attached.push(perm("vote-card", { votes: 1 }));
    return state;
  }

  it("casts its vote and its ballot separately", () => {
    const state = game();
    const engine = toPolling(state);
    expect(ids(state, "Bob")).toEqual(expect.arrayContaining(["vote:W:for", "vote:ballot:W:for"]));
    expect(offered(state, "Bob").find((o) => o.id === "vote:W:for")!.count).toBe(1);
    cast(engine, "Bob", "vote:W:for");
    cast(engine, "Bob", "vote:ballot:W:for");
    expect(referendumTally(state, ref(state))).toEqual({ for: 4, against: 0 });
    expect(offered(state, "Bob").some((o) => o.minion === "W")).toBe(false); // spent
  });

  it("a vote cast fixes the ballot, and a ballot cast fixes the vote", () => {
    const a = game();
    cast(toPolling(a), "Bob", "vote:W:for");
    expect(ids(a, "Bob")).toContain("vote:ballot:W:for");
    expect(ids(a, "Bob")).not.toContain("vote:ballot:W:against");
    // M is another vampire, so it's still free.
    expect(ids(a, "Bob")).toContain("vote:ballot:M:against");

    const b = game();
    cast(toPolling(b), "Bob", "vote:ballot:W:against");
    expect(ids(b, "Bob")).toContain("vote:W:against");
    expect(ids(b, "Bob")).not.toContain("vote:W:for");
  });
});

describe("the \"decided\" flag counts a ballot still to come", () => {
  it("3 for isn't decided while one ballot could bring 3 against, and is once it's gone", () => {
    const state = threeSeatGame();
    find(state, "V1").title = "prince";
    find(state, "N").title = "priscus";
    const engine = toPolling(state);
    cast(engine, "Alice", "vote:V1:for");
    cast(engine, "Alice", "vote:caller:for");
    // 3 to 3 at worst, and a tie fails (p. 28). Counted as 1 vote, the
    // ballot would have left this "decided".
    expect(engine.referendumDecided(ref(state))).toBeNull();
    walkTo(engine, "Carol");
    const flags = engine.decision()!.options.filter((o): o is Vote => o.kind === "castVote");
    expect(flags.map((o) => o.id)).toEqual(["vote:ballot:N:for", "vote:ballot:N:against"]);
    expect(flags.map((o) => o.decided)).toEqual([undefined, undefined]);
    engine.forceAbstain("N");
    expect(engine.referendumDecided(ref(state))).toBe("pass");
  });

  it("a block already cast can still turn, a swing of 6", () => {
    const state = prisci();
    find(state, "V1").title = "prince";
    const engine = toPolling(state);
    cast(engine, "Alice", "vote:V1:for");
    cast(engine, "Bob", "vote:ballot:W:for");
    // 5 for. M and N against would make it 2 to 3.
    expect(referendumTally(state, ref(state))).toEqual({ for: 5, against: 0 });
    expect(engine.referendumDecided(ref(state))).toBeNull();
    // One of the two left can only tie the block: 2 to 0 at worst.
    engine.forceAbstain("M");
    expect(engine.referendumDecided(ref(state))).toBe("pass");
  });
});

describe("cards that say \"votes and ballots\"", () => {
  it("a forced abstention removes the ballot, and it can't be cast again", () => {
    const state = prisci();
    find(state, "V1").disciplines = { cel: "basic", pre: "basic" };
    state.seats[0]!.hand.push({ id: "st1", name: "Scalpel Tongue" });
    const engine = toPolling(state);
    cast(engine, "Bob", "vote:ballot:W:against");
    walkTo(engine, "Alice");
    runTrace(engine, [["Alice", "play:Scalpel Tongue:basic:V1:W:st1"], ...pass3]);
    expect(ref(state).ballots).toEqual([]);
    expect(referendumTally(state, ref(state))).toEqual({ for: 0, against: 0 });
    expect(state.eventLog.find((e) => e.type === "VampireAbstained")).toMatchObject({
      votesCancelled: 0,
      ballotsCancelled: 1,
      block: "abstain",
    });
    expect(ids(state, "Bob").some((id) => id.includes(":W:"))).toBe(false);
    expect(ids(state, "Bob")).toContain("vote:ballot:M:against");
  });

  it("changing votes turns the ballot and fixes the group (Distant Friend)", () => {
    const state = prisci();
    find(state, "W").attached.push(perm("vote-card", { votes: 1 }));
    const engine = toPolling(state);
    cast(engine, "Bob", "vote:ballot:W:for");
    engine.changeVotes("W", false, false);
    expect(prisciBlock(ref(state)).side).toBe("against");
    expect(ids(state, "Bob")).toContain("vote:W:against");
    expect(ids(state, "Bob")).not.toContain("vote:W:for");
  });

  it("Distant Friend at superior makes a priscus cast its ballot now", () => {
    const state = prisci();
    state.seats[0]!.permanents.push({
      ...perm("df1", {}, ["Distant Friend", "superior"]),
      card: { id: "df1", name: "Distant Friend" },
      chosenMinion: "W",
    });
    const engine = toPolling(state);
    const force = engine.decision()!.options.find((o) => o.id === "ability:Distant Friend:df1:against:cast")!;
    expect(force.label).toContain("casts 1 ballot against");
    runTrace(engine, [["Alice", force.id]]);
    expect(referendumTally(state, ref(state))).toEqual({ for: 0, against: 3 });
  });

  it("a forced cast casts votes and ballots, and pays Alexander Silverson once [ANK 20221019]", () => {
    const state = prisci();
    find(state, "V1").attached.push(perm("toll", { voteTollAgainst: { blood: 1 } }));
    find(state, "W").attached.push(perm("vote-card", { votes: 1 }));
    const engine = toPolling(state);
    const blood = find(state, "W").blood;
    const against = offered(state, "Bob").filter((o) => o.minion === "W" && !o.inFavor);
    expect(against.map((o) => o.toll)).toEqual([1, 1]);
    engine.changeVotes("W", false, true);
    expect(referendumTally(state, ref(state))).toEqual({ for: 0, against: 4 });
    expect(find(state, "W").blood).toBe(blood - 1);
  });

  it("a ballot against pays Alexander Silverson's toll, and isn't offered without the blood", () => {
    const state = prisci();
    find(state, "V1").attached.push(perm("toll", { voteTollAgainst: { blood: 1 } }));
    const engine = toPolling(state);
    find(state, "M").blood = 0;
    expect(ids(state, "Bob")).toContain("vote:ballot:M:for");
    expect(ids(state, "Bob")).not.toContain("vote:ballot:M:against");
    const blood = find(state, "W").blood;
    cast(engine, "Bob", "vote:ballot:W:against");
    expect(find(state, "W").blood).toBe(blood - 1);
  });

  it("Cheval de Bataille taxes a ballot against, once for each vampire", () => {
    const state = prisci();
    find(state, "W").attached.push(perm("vote-card", { votes: 1 }));
    const engine = toPolling(state);
    ref(state).againstBloodTaxAtTally = 1;
    const blood = (id: string): number => find(state, id).blood;
    const before = { W: blood("W"), M: blood("M"), N: blood("N") };
    cast(engine, "Bob", "vote:W:against");
    cast(engine, "Bob", "vote:ballot:W:against");
    cast(engine, "Bob", "vote:ballot:M:against");
    cast(engine, "Carol", "vote:ballot:N:for");
    finish(engine, state);
    expect(resolved(state)).toBeDefined();
    expect([blood("W"), blood("M")]).toEqual([before.W - 1, before.M - 1]);
    expect(blood("N")).toBe(before.N); // voted for
  });

  it("Scorn of Adonis burns pool from a Methuselah whose priscus cast a ballot against", () => {
    const state = prisci();
    const engine = toPolling(state);
    ref(state).postTally = [{ kind: "burnPoolVotedAgainst", amount: 1 }];
    cast(engine, "Bob", "vote:ballot:W:against");
    cast(engine, "Bob", "vote:ballot:M:against"); // one Methuselah, one burn
    cast(engine, "Carol", "vote:ballot:N:for");
    finish(engine, state);
    const burns = state.eventLog.filter((e) => e.type === "PoolBurned");
    expect(burns).toEqual([expect.objectContaining({ seat: "Bob", amount: 1 })]);
  });

  it("Disarming Presence locks a priscus as it casts its ballot", () => {
    const state = prisci();
    find(state, "V1").disciplines = { pre: "basic" };
    state.seats[0]!.hand.push({ id: "dp1", name: "Disarming Presence" });
    const engine = toPolling(state);
    runTrace(engine, [["Alice", "play:Disarming Presence:basic"], ...pass3]);
    cast(engine, "Bob", "vote:ballot:W:for");
    expect(find(state, "W").locked).toBe(true);
    expect(find(state, "M").locked).toBe(false);
  });

  it("Traditionalist's vampire gains blood for a ballot against", () => {
    const state = prisci();
    Object.assign(find(state, "V1"), { title: "priscus" });
    find(state, "V1").attached.push({
      ...perm("tr1", {}, ["archetype"]),
      card: { id: "tr1", name: "Traditionalist" },
    });
    const engine = toPolling(state);
    cast(engine, "Alice", "vote:ballot:V1:against");
    finish(engine, state);
    expect(state.eventLog.filter((e) => e.type === "BloodGained" && e.minion === "V1").length).toBe(1);
  });

  it("\"before votes and ballots are cast\" closes on a ballot", () => {
    const state = prisci();
    find(state, "V1").disciplines = { pre: "basic" };
    state.seats[0]!.hand.push({ id: "dp1", name: "Disarming Presence" });
    const engine = toPolling(state);
    const open = (): boolean =>
      engine.decision()!.options.some((o) => o.id.startsWith("play:Disarming Presence"));
    expect(open()).toBe(true);
    cast(engine, "Bob", "vote:ballot:W:for");
    walkTo(engine, "Alice");
    expect(open()).toBe(false);
  });

  it("Closed Session's bar on a sect bars its prisci's ballots", () => {
    const state = prisci();
    // Sabbat: a priscus of any other sect has a dormant title (p. 39).
    find(state, "M").sect = "sabbat";
    toPolling(state);
    ref(state).voteRestriction = { sect: "sabbat" };
    expect(ids(state, "Bob").some((id) => id.includes("ballot:W"))).toBe(false);
    expect(ids(state, "Bob")).toContain("vote:ballot:M:for");
  });
});

describe("the regression: votes only, and Eat the Rich", () => {
  it("a Fee Stake's -1 vote leaves the block at 3 [ANK 20180307-1]", () => {
    const state = prisci();
    const engine = toPolling(state);
    ref(state).voteModifiers = [{ amount: -1, titledOnly: true, notSect: "anarch" }];
    expect(offered(state, "Bob").find((o) => o.id === "vote:ballot:W:for")!.count).toBe(1);
    cast(engine, "Bob", "vote:ballot:W:for");
    expect(referendumTally(state, ref(state))).toEqual({ for: 3, against: 0 });
  });

  it("Eat the Rich takes a priscus to 0 ballots, and leaves its card vote", () => {
    const state = prisci();
    find(state, "V1").sect = "anarch";
    find(state, "W").attached.push(perm("vote-card", { votes: 1 }));
    find(state, "N").title = "prince";
    state.seats[0]!.hand.push({ id: "er", name: "Eat the Rich" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Eat the Rich"], ...pass3, ...pass3, ...pass3, ...pass3, ["Alice", "terms:Bob"]]);
    expect(offered(state, "Bob").some((o) => o.ballot)).toBe(false);
    // "Each NON-PRISCUS titled vampire gets -1 vote."
    expect(offered(state, "Bob").find((o) => o.id === "vote:W:for")!.count).toBe(1);
    expect(offered(state, "Carol").find((o) => o.id === "vote:N:for")!.count).toBe(1);
  });
});

describe("older states and saves", () => {
  it("a referendum saved without `ballots` still counts", () => {
    const state = prisci();
    const engine = toPolling(state);
    delete ref(state).ballots;
    expect(referendumTally(state, ref(state))).toEqual({ for: 0, against: 0 });
    cast(engine, "Bob", "vote:ballot:W:for");
    expect(JSON.parse(JSON.stringify(state))).toEqual(state); // still serializable
  });

  it("a logged priscus vote from before the block is that priscus's ballot now", () => {
    const state = prisci();
    find(state, "M").attached.push(perm("vote-card", { votes: 1 }));
    const engine = toPolling(state);
    walkTo(engine, "Bob");
    expect(loggedOption(engine, "vote:W:against")).toBe("vote:ballot:W:against");
    // What is still offered is left alone, and so is what never was.
    expect(loggedOption(engine, "vote:M:for")).toBe("vote:M:for");
    expect(loggedOption(engine, "vote:ZZ:for")).toBe("vote:ZZ:for");
    expect(loggedOption(engine, "pass")).toBe("pass");
  });
});
