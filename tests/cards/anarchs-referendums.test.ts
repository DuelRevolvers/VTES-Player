/**
 * Bundle H, wave H5: referendums (docs/anarchs-design.md §1, §8.5).
 *
 * - Sundown (G3), 201325: "During a referendum, Sundown can burn 1 blood to
 *   gain 1 vote."
 * - Ilyana Ravidovich (G3), 200629: "You get 2 additional votes in any
 *   referendum to call a blood hunt on Ilyana. Once each action, Ilyana may
 *   burn 1 blood to get +1 intercept."
 * - Michael Luther (G3), 200982: "You may lock Michael during a referendum to
 *   change the votes and ballots of a Camarilla vampire to votes and ballots
 *   of your choice. When Michael enters combat, you may draw 1 card. Discard
 *   down to your hand size afterward."
 * - Free States Rant, 100790: "Requires an Anarch or Independent vampire.
 *   Allocate X points among one or more ready vampires, where X is half the
 *   capacity of the acting vampire (rounded up). No more than 3 points can be
 *   allocated to each vampire. Successful referendum means each vampire burns
 *   1 blood for each point allocated. In this referendum, non-priscus titles
 *   are worth 1 less vote each, priscus title is worth 1 less ballot, and
 *   burning the Edge is worth 1 additional vote."
 *
 * Alice's V1 calls the referendums; Bob's M is the named vampire.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { currentIntercept } from "../../src/engine/derived.ts";
import type { GameState, LegalOption, ReferendumFrame, VtesEngine } from "../../src/engine/index.ts";
import { phaseTipFor } from "../../src/ui/phasetips.ts";
import { stageWindowFor } from "../../src/ui/stagewindow.ts";
import { makeMinion, runTrace } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock,
} from "./block-combat.ts";

const SUNDOWN = "Sundown (G3)";
const ILYANA = "Ilyana Ravidovich (G3)";
const MICHAEL = "Michael Luther (G3)";
const RANT = "Free States Rant";

type Tweak = (s: GameState) => void;
const all =
  (...tweaks: Tweak[]): Tweak =>
  (s) => tweaks.forEach((t) => t(s));

const ref = (state: GameState): ReferendumFrame | undefined =>
  state.frames.find((f): f is ReferendumFrame => f.kind === "referendum");
const polling = (state: GameState, who: string, engine: VtesEngine) => (): boolean =>
  ref(state)?.step === "polling" && engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling";
const votes = (engine: VtesEngine): string[] =>
  engine.decision()!.options.flatMap((o) => (o.kind === "castVote" ? [`${o.id}=${o.count}`] : []));
const score = (engine: VtesEngine, option: LegalOption): number => {
  const dp = engine.decision()!;
  return new HeuristicAgent().score(option, dp, viewFor(engine.state, dp.seat));
};
const option = (engine: VtesEngine, prefix: string): LegalOption => {
  const o = engine.decision()?.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return o;
};
const botPicks = (engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(engine.state, dp.seat));
};
const result = (state: GameState) => events(state, "ReferendumResolved").at(-1);

/** Alice's V1 calls `card` (Anarchist Uprising has no terms), up to `who`'s
 *  first turn to poll. */
function poll(who: string, tweak: Tweak, card = "Anarchist Uprising") {
  const { state, engine } = board((s) => {
    give(s, "Alice", card);
    tweak(s);
  });
  pick(engine, `play:${card}`);
  drive(engine, polling(state, who, engine), ["terms:"]);
  return { state, engine };
}
/** Everybody passes until the referendum is over. */
const finish = (state: GameState, engine: VtesEngine): void => drive(engine, () => ref(state) === undefined);

// ---------------------------------------------------------------------------

describe("Sundown (201325): 1 blood for 1 vote", () => {
  const VOTE = "vote:ownblood:M:";
  const sundown = (tweak: Tweak = () => {}) => poll("Bob", all((s) => asVampire(s, "M", SUNDOWN), tweak));

  it("offers 1 vote either way, burns 1 blood, and counts the vote", () => {
    const { state, engine } = sundown();
    expect(votes(engine)).toEqual([`${VOTE}for=1`, `${VOTE}against=1`]);
    pick(engine, `${VOTE}for`);
    expect(blood(state, "M")).toBe(6);
    finish(state, engine);
    expect(result(state)).toMatchObject({ passed: true, votesFor: 1, votesAgainst: 0 });
  });

  it("works while he is locked, once each referendum [ANK 20220705]", () => {
    const { state, engine } = sundown((s) => { must(s, "M").locked = true; });
    pick(engine, `${VOTE}against`);
    let again = false;
    drive(engine, () => {
      again ||= offered(engine, VOTE);
      return ref(state) === undefined;
    });
    expect(again).toBe(false);
    expect(blood(state, "M")).toBe(6);
    expect(result(state)).toMatchObject({ votesAgainst: 1 });
  });

  it("is his own vote, so it goes the way of his title votes (p. 28)", () => {
    const { engine } = sundown((s) => { Object.assign(must(s, "M"), { title: "prince", sect: "camarilla" }); });
    expect(votes(engine)).toEqual(["vote:M:for=2", "vote:M:against=2", `${VOTE}for=1`, `${VOTE}against=1`]);
    pick(engine, "vote:M:for");
    drive(engine, can(engine, VOTE));
    expect(votes(engine)).toEqual([`${VOTE}for=1`]);
  });

  it("is on the table screen: a source not cast yet, then cast with blood, and in the tip", () => {
    const { state, engine } = sundown();
    const bob = () => {
      const win = stageWindowFor(state, null, "Bob", new Map());
      if (win?.kind !== "referendum") throw new Error("no referendum window");
      return win.seats.find((s) => s.seat === "Bob")!;
    };
    expect(bob().notCast).toEqual([{ label: "M, with blood", count: 1 }]);
    expect(phaseTipFor(state, null, "Bob", false)?.text).toContain("You can vote with M's ability");
    pick(engine, `${VOTE}for`);
    expect(bob()).toMatchObject({ for: [{ label: "M, with blood", count: 1 }], notCast: [] });
  });

  it.each<[string, Tweak]>([
    ["with no blood", (s) => { must(s, "M").blood = 0; }],
    ["in torpor (p. 34)", (s) => { must(s, "M").inTorpor = true; }],
  ])("NEGATIVE SPACE: not %s", (_what, tweak) => {
    expect(votes(sundown(tweak).engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: not while he abstains", () => {
    const { state, engine } = sundown();
    expect(offered(engine, VOTE)).toBe(true);
    engine.forceAbstain("M");
    expect(ref(state)!.abstaining).toEqual(["M"]);
    expect(votes(engine)).toEqual([]);
  });

  it("bots buy it with blood to spare, and never with his last blood", () => {
    const rich = sundown().engine;
    expect(botPicks(rich)).toBe(`${VOTE}against`);
    const poor = sundown((s) => { must(s, "M").blood = 1; }).engine;
    expect(offered(poor, VOTE)).toBe(true);
    expect(botPicks(poor)).toBe("pass");
  });
});

// ---------------------------------------------------------------------------

describe("Ilyana Ravidovich (200629): blood hunt votes, and blood for intercept", () => {
  /** V1, whom Alice controls, diablerizes Bob's torpid W, up to the blood
   *  hunt's polling step. */
  function hunt(who: string, ilyana: string) {
    const { state, engine } = board((s) => {
      asVampire(s, ilyana, ILYANA);
      Object.assign(must(s, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    });
    pick(engine, "diablerize:V1:W");
    drive(engine, polling(state, who, engine));
    return { state, engine };
  }

  it("gives her controller 2 votes in a blood hunt on her, and the hunt can pass on them", () => {
    const { state, engine } = hunt("Alice", "V1");
    expect(votes(engine)).toEqual(["vote:hunted:V1:for=2", "vote:hunted:V1:against=2"]);
    pick(engine, "vote:hunted:V1:against");
    finish(state, engine);
    expect(result(state)).toMatchObject({ passed: false, votesAgainst: 2 });
    expect(must(state, "V1").id).toBe("V1");
  });

  it("NEGATIVE SPACE: none in a blood hunt on another vampire, or in another referendum", () => {
    expect(votes(hunt("Bob", "M").engine)).toEqual([]);
    expect(votes(poll("Bob", (s) => asVampire(s, "M", ILYANA)).engine)).toEqual([]);
  });

  const BUY = `ability:${ILYANA}:M:interceptForBlood`;
  /** V1 bleeds with `stealth` and M attempts to block it. */
  function block(stealth: number, tweak: Tweak = () => {}) {
    const { state, engine } = board((s) => {
      asVampire(s, "M", ILYANA);
      if (stealth > 0) attach(s, "V1", "lent", "Double Deuce", { statics: { stealth } });
      tweak(s);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "block:M"));
    pick(engine, "block:M");
    return { state, engine };
  }

  it("burns 1 blood for the 1 intercept she needs, and the block succeeds", () => {
    const { state, engine } = block(1);
    drive(engine, can(engine, BUY));
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, BUY);
    expect(blood(state, "M")).toBe(6);
    drive(engine, () => combat(state) !== undefined);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
  });

  it("buys it once each action, even when that isn't enough", () => {
    const { state, engine } = block(2);
    drive(engine, can(engine, BUY));
    pick(engine, BUY);
    const af = state.frames.find((f) => f.kind === "action")!;
    expect(af.kind === "action" && currentIntercept(state, af.actionId, "M")).toBe(1);
    let again = false;
    drive(engine, () => {
      again ||= offered(engine, BUY);
      return at(engine, "Alice", "turn.minion")();
    });
    expect(again).toBe(false);
    expect(blood(state, "M")).toBe(6);
    expect(events(state, "BlockSucceeded")).toEqual([]);
  });

  it.each<[string, number, Tweak]>([
    ["when she doesn't need it (p. 26)", 0, () => {}],
    ["with no blood", 1, (s) => { must(s, "M").blood = 0; }],
  ])("NEGATIVE SPACE: not offered %s", (_what, stealth, tweak) => {
    const { state, engine } = block(stealth, tweak);
    let seen = false;
    drive(engine, () => {
      seen ||= offered(engine, BUY);
      return combat(state) !== undefined || at(engine, "Alice", "turn.minion")();
    });
    expect(seen).toBe(false);
  });

  it("NEGATIVE SPACE: not while another vampire of hers blocks", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", ILYANA);
      attach(s, "V1", "lent", "Double Deuce", { statics: { stealth: 1 } });
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "block:W"));
    pick(engine, "block:W");
    let seen = false;
    drive(engine, () => {
      seen ||= offered(engine, BUY);
      const f = state.frames.find((x) => x.kind === "blockAttempt");
      return f === undefined;
    });
    expect(seen).toBe(false);
  });

  it("bots buy it only when it reaches the action, and not with her last blood", () => {
    const worth = (stealth: number, m: number): number => {
      const { engine } = block(stealth, (s) => { must(s, "M").blood = m; });
      drive(engine, can(engine, BUY));
      return score(engine, option(engine, BUY)) - score(engine, option(engine, "pass"));
    };
    expect(worth(1, 5)).toBeGreaterThan(0);
    expect(worth(2, 5)).toBeLessThan(0);
    expect(worth(1, 1)).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------

describe("Michael Luther (200982): a Camarilla vampire's votes, your way", () => {
  const TURN = `ability:${MICHAEL}:M:turnVotes:`;
  const prince = (s: GameState, id: string, sect = "camarilla"): void => {
    Object.assign(must(s, id), { title: sect === "camarilla" ? "prince" : null, sect });
    if (sect !== "camarilla") attach(s, id, `v-${id}`, "Double Deuce", { statics: { votes: 2 } });
  };
  const michael = (who: string, tweak: Tweak = () => {}) =>
    poll(who, all((s) => { asVampire(s, "M", MICHAEL); must(s, "M").sect = "camarilla"; }, (s) => prince(s, "V1"), tweak));

  it("changes votes already cast, and locks him; only the other way is left, so nothing is asked", () => {
    const { state, engine } = michael("Alice");
    pick(engine, "vote:V1:for");
    drive(engine, can(engine, TURN));
    expect(engine.decision()!.seat).toBe("Bob");
    expect(option(engine, TURN)).toMatchObject({ label: `${MICHAEL}: lock to change V1's votes to against` });
    pick(engine, `${TURN}V1`);
    expect(must(state, "M").locked).toBe(true);
    expect(events(state, "VotesChanged")).toMatchObject([{ minion: "V1", inFavor: false, votesChanged: 2 }]);
    finish(state, engine);
    expect(result(state)).toMatchObject({ passed: false, votesFor: 0, votesAgainst: 2 });
  });

  it("fixes votes not cast yet, and asks which way", () => {
    const { state, engine } = michael("Bob");
    pick(engine, `${TURN}V1`);
    expect(ids(engine)).toEqual([
      `choice:${MICHAEL}:M:turnVotes:for`,
      `choice:${MICHAEL}:M:turnVotes:against`,
    ]);
    pick(engine, `choice:${MICHAEL}:M:turnVotes:against`);
    drive(engine, polling(state, "Alice", engine));
    expect(votes(engine).filter((v) => v.startsWith("vote:V1"))).toEqual(["vote:V1:against=2"]);
  });

  it("changes ballots too", () => {
    const { state, engine } = michael("Bob", (s) => {
      Object.assign(must(s, "V1"), { title: "priscus" });
    });
    // A Sabbat title on a Camarilla vampire gives nothing (p. 39), so the
    // ballot is lent by a card.
    expect(offered(engine, `${TURN}V1`)).toBe(false);
    attach(state, "V1", "lent", "Double Deuce", { statics: { ballots: 1 } });
    ref(state)!.ballots = [{ seat: "Alice", source: "ballot:V1", minion: "V1", count: 1, inFavor: true }];
    pick(engine, `${TURN}V1`);
    expect(ref(state)!.ballots).toMatchObject([{ minion: "V1", inFavor: false }]);
  });

  it("may name a Camarilla vampire of his controller's, himself included (§5, question 8)", () => {
    const { engine } = michael("Bob", all((s) => prince(s, "W"), (s) => prince(s, "M")));
    expect(ids(engine).filter((o) => o.startsWith(TURN))).toEqual([`${TURN}V1`, `${TURN}W`, `${TURN}M`]);
  });

  it("works in torpor [LSJ 20011022]", () => {
    expect(offered(michael("Bob", (s) => { must(s, "M").inTorpor = true; }).engine, `${TURN}V1`)).toBe(true);
  });

  it("NEGATIVE SPACE: not a second time, even if he unlocks [LSJ 20041207]", () => {
    const { state, engine } = michael("Bob", (s) => prince(s, "N"));
    pick(engine, `${TURN}V1`);
    pick(engine, `choice:${MICHAEL}:M:turnVotes:against`);
    engine.emit({ type: "MinionUnlocked", minion: "M" });
    let again = false;
    let asked = 0;
    drive(engine, () => {
      if (polling(state, "Bob", engine)()) asked++;
      again ||= offered(engine, TURN);
      return ref(state) === undefined;
    });
    expect(asked).toBeGreaterThan(0);
    expect(again).toBe(false);
  });

  it.each<[string, Tweak]>([
    ["when he is locked", (s) => { must(s, "M").locked = true; }],
    ["against a Sabbat vampire", (s) => prince(s, "V1", "sabbat")],
    ["against an Anarch", (s) => prince(s, "V1", "anarch")],
    ["against an Independent vampire", (s) => prince(s, "V1", "independent")],
    ["against a Camarilla vampire with no votes", (s) => { must(s, "V1").title = null; }],
  ])("NEGATIVE SPACE: not %s", (_what, tweak) => {
    expect(offered(michael("Bob", tweak).engine, TURN)).toBe(false);
  });

  it("NEGATIVE SPACE: not a vampire that abstains", () => {
    const { engine } = michael("Bob");
    engine.forceAbstain("V1");
    expect(offered(engine, TURN)).toBe(false);
  });

  it("bots turn a rival's votes their own way, and leave their own alone", () => {
    const rival = michael("Bob").engine;
    const pass = score(rival, option(rival, "pass"));
    expect(score(rival, option(rival, `${TURN}V1`))).toBeGreaterThan(pass);
    pick(rival, `${TURN}V1`);
    expect(botPicks(rival)).toBe(`choice:${MICHAEL}:M:turnVotes:against`);
    const own = michael("Bob", (s) => { prince(s, "W"); must(s, "V1").title = null; }).engine;
    expect(score(own, option(own, `${TURN}W`))).toBeLessThan(score(own, option(own, "pass")));
  });

  const DRAW = `choice:${MICHAEL}:M:combatBeginsDraw:draw`;
  /** V1 bleeds, and M blocks. `asked`: how often the draw was offered. */
  function fight(tweak: Tweak, prefer: string[] = []) {
    const { state, engine } = board((s) => {
      asVampire(s, "M", MICHAEL);
      tweak(s);
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    let asked = 0;
    let rounds = 0;
    drive(engine, () => {
      if (offered(engine, DRAW)) asked++;
      rounds = Math.max(rounds, combat(state)?.round ?? 0);
      return combat(state) === undefined;
    }, prefer);
    return { state, asked, rounds };
  }

  it("draws 1 card as he enters combat", () => {
    const { state, asked } = fight((s) => stock(s, "Bob", 3), [DRAW]);
    expect(asked).toBe(1);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["Bob-l0"]);
  });

  it("discards down to hand size afterward, and doesn't replace the discard", () => {
    const { state } = fight(
      (s) => { stock(s, "Bob", 3); give(s, "Bob", ...Array<string>(7).fill("Conditioning")); },
      [DRAW, "discard:"],
    );
    expect(seat(state, "Bob").hand).toHaveLength(7);
    expect(seat(state, "Bob").library).toHaveLength(2);
  });

  it("asks once each combat, not each round", () => {
    const { asked, rounds } = fight((s) => {
      stock(s, "Bob", 3);
      attach(s, "V1", "lent", "Double Deuce", { statics: { continuePressPerCombat: 1 } });
    }, [DRAW, "press:continue"]);
    expect(rounds).toBeGreaterThan(1);
    expect(asked).toBe(1);
  });

  it("NEGATIVE SPACE: not with an empty library, and not in another vampire's combat", () => {
    expect(fight(() => {}).asked).toBe(0);
    const { state, engine } = board((s) => { asVampire(s, "M", MICHAEL); stock(s, "Bob", 3); });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:W"]);
    let seen = false;
    drive(engine, () => {
      seen ||= offered(engine, DRAW);
      return combat(state) === undefined;
    });
    expect(seen).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Free States Rant (100790)", () => {
  /** V1 is an Anarch of capacity 8, so 4 points; the ready vampires are V1,
   *  W, M, and N. */
  const caller =
    (over: object = {}): Tweak =>
    (s) => { Object.assign(must(s, "V1"), { sect: "anarch", capacity: 8, ...over }); };
  function terms(tweak: Tweak = () => {}) {
    const { state, engine } = board((s) => {
      give(s, "Alice", RANT);
      caller()(s);
      tweak(s);
    });
    pick(engine, `play:${RANT}`);
    drive(engine, can(engine, "terms:"));
    return { state, engine };
  }
  const labels = (engine: VtesEngine): string[] => engine.decision()!.options.map((o) => o.label);
  /** Give all 4 points, 3 of them to M and 1 to N, up to Bob's poll. */
  function called(tweak: Tweak = () => {}, who = "Alice") {
    const t = terms(tweak);
    for (const p of ["terms:burns:M", "terms:points:3", "terms:burns:N"]) pick(t.engine, p);
    drive(t.engine, polling(t.state, who, t.engine));
    return t;
  }

  it("asks for one vampire, then its points, until none are left", () => {
    const { state, engine } = terms();
    expect(engine.decision()!.seat).toBe("Alice");
    expect(ids(engine)).toEqual(["terms:burns:V1", "terms:burns:W", "terms:burns:M", "terms:burns:N"]);
    expect(labels(engine)[2]).toBe("M: 1 to 3 of the 4 points left");
    pick(engine, "terms:burns:M");
    // Never 4 points to one vampire.
    expect(labels(engine)).toEqual(["M: 3 points (1 left)", "M: 2 points (2 left)", "M: 1 point (3 left)"]);
    pick(engine, "terms:points:3");
    // One left, so nothing to ask about how many; and M isn't asked again.
    expect(labels(engine)).toEqual(["V1: 1 point (0 left)", "W: 1 point (0 left)", "N: 1 point (0 left)"]);
    pick(engine, "terms:burns:N");
    expect(ref(state)!.terms).toEqual({ burns: "M=3,N=1" });
    expect(engine.decision()!.window).not.toBe("referendum.chooseTerms");
    expect(ref(state)!.termsLabel).toBe("M burns 3 blood; N burns 1 blood");
  });

  it("rounds half the capacity up", () => {
    expect(labels(terms(caller({ capacity: 5 })).engine)[0]).toBe("V1: 1 to 3 of the 3 points left");
  });

  it("only offers a number that leaves the rest of the points a place", () => {
    // 5 points among V1 and M: each takes at least 2.
    const { engine } = terms((s) => {
      caller({ capacity: 10 })(s);
      must(s, "W").inTorpor = true;
      must(s, "N").inTorpor = true;
    });
    expect(labels(engine)).toEqual(["V1: 2 to 3 of the 5 points left", "M: 2 to 3 of the 5 points left"]);
    pick(engine, "terms:burns:M");
    expect(ids(engine)).toEqual(["terms:points:3", "terms:points:2"]);
    pick(engine, "terms:points:2");
    expect(labels(engine)).toEqual(["V1: 3 points (0 left)"]);
  });

  it("burns 1 blood for each point when it passes, and what a vampire has if that's less (§5, question 9)", () => {
    const { state, engine } = called((s) => { must(s, "M").blood = 2; });
    pick(engine, "vote:caller:for");
    finish(state, engine);
    expect(result(state)).toMatchObject({ passed: true });
    expect(events(state, "BloodBurned").map((e) => [e.minion, e.amount])).toEqual([["M", 2], ["N", 1]]);
    expect([blood(state, "M"), blood(state, "N"), blood(state, "W")]).toEqual([0, 1, 3]);
  });

  it("burns nobody's blood when it fails", () => {
    const { state, engine } = called();
    finish(state, engine);
    expect(result(state)).toMatchObject({ passed: false });
    expect(events(state, "BloodBurned")).toEqual([]);
  });

  it("a prince casts 1 vote, a priscus has no ballot, and burning the Edge is worth 2", () => {
    const { engine } = called(
      (s) => {
        Object.assign(must(s, "M"), { sect: "camarilla", title: "prince" });
        Object.assign(must(s, "W"), { sect: "sabbat", title: "priscus" });
        s.edge = "Bob";
      },
      "Bob",
    );
    expect(votes(engine)).toEqual(["vote:M:for=1", "vote:M:against=1", "vote:edge:for=2", "vote:edge:against=2"]);
  });

  it("an Independent vampire may call it", () => {
    expect(offered(terms(caller({ sect: "independent" })).engine, "terms:burns:")).toBe(true);
  });

  const offers = (tweak: Tweak): boolean =>
    offered(board(all((s) => give(s, "Alice", RANT), caller(), tweak)).engine, `play:${RANT}`);
  it.each<[string, Tweak]>([
    ["to a Camarilla vampire", caller({ sect: "camarilla" })],
    ["to a Sabbat vampire", caller({ sect: "sabbat" })],
    // 5 points and one ready vampire, who can take 3.
    [
      "with too few ready vampires for the points [LSJ 20010810]",
      all(caller({ capacity: 10 }), (s) => ["W", "M", "N"].forEach((id) => { must(s, id).inTorpor = true; })),
    ],
  ])("NEGATIVE SPACE: not offered %s", (_what, tweak) => {
    expect(offers(() => {})).toBe(true);
    expect(offers(tweak)).toBe(false);
  });

  it("allies don't count, as a vampire or as a target", () => {
    const { engine } = terms((s) => { seat(s, "Bob").minions.push(makeMinion("A", "Bob", { kind: "ally" })); });
    expect(ids(engine)).not.toContain("terms:burns:A");
  });

  it("bots aim at rivals with blood to burn, and at their own only when nobody else is left", () => {
    const { state, engine } = terms((s) => { must(s, "W").blood = 1; });
    // Bob is Alice's prey, and his M has the most blood to lose.
    for (let i = 0; i < 6 && ref(state)!.terms["burns"]?.includes("N") !== true && offered(engine, "terms:"); i++) {
      runTrace(engine, [["Alice", botPicks(engine)]]);
    }
    expect(ref(state)!.terms).toEqual({ burns: "M=3,W=1" });
  });

  it("bots vote against it when it burns their own vampires' blood, and for it when it burns their prey's", () => {
    const bob = called((s) => { Object.assign(must(s, "M"), { sect: "camarilla", title: "justicar" }); }, "Bob").engine;
    expect(botPicks(bob)).toBe("vote:M:against");
    expect(botPicks(called().engine)).toBe("vote:caller:for");
    // Carol's prey is Alice, whose V1 has all the points.
    const { state, engine } = terms((s) => {
      caller({ capacity: 6 })(s);
      Object.assign(must(s, "N"), { sect: "camarilla", title: "justicar" });
    });
    pick(engine, "terms:burns:V1");
    pick(engine, "terms:points:3");
    drive(engine, polling(state, "Carol", engine));
    expect(botPicks(engine)).toBe("vote:N:for");
  });
});
