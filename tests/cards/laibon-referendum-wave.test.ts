/**
 * Bundle K, wave K6: referendums (docs/laibon-design.md §2, §8): Awe (100119),
 * Overseer (101339), King's Favor (101058), Political Flux (101414), and
 * Rumors of Gehenna (101663), and the fix for title cards (§7 item 1).
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption, MinionState, PermanentInPlay, ReferendumFrame } from "../../src/engine/index.ts";
import { VtesEngine, baseMasterActions, currentStealth, effectiveTitle, mayBlock, votesNotCast } from "../../src/engine/index.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";
import { attach, blood, board, can, drive, events, give, ids, must, pick, seat } from "./block-combat.ts";

type Tweak = (s: GameState) => void;

const refOf = (s: GameState): ReferendumFrame | undefined => {
  const f = s.frames.find((x) => x.kind === "referendum");
  return f?.kind === "referendum" ? f : undefined;
};
const polling = (engine: VtesEngine, who: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling";
const options = (engine: VtesEngine, prefix: string): LegalOption[] =>
  (engine.decision()?.options ?? []).filter((o) => o.id.startsWith(prefix));
const over = (s: GameState) => (): boolean => s.frames.length === 1;
const result = (s: GameState) => events(s, "ReferendumResolved").at(-1);

/** Alice's V1 calls the referendum of a card from her hand, up to her first
 *  polling decision. */
function called(card: string, tweak: Tweak = () => {}, terms?: string) {
  const g = board((s) => {
    give(s, "Alice", card);
    tweak(s);
  });
  pick(g.engine, `play:${card}`);
  if (terms !== undefined) {
    drive(g.engine, can(g.engine, "terms:"));
    pick(g.engine, `terms:${terms}`);
  }
  drive(g.engine, polling(g.engine, "Alice"));
  return g;
}

/** The turn of this seat, from its unlock phase on. */
function turn(s: GameState, who: string): void {
  s.frames = [
    {
      kind: "turn",
      seat: who,
      phase: "unlock",
      turnNumber: 5,
      unlockDone: false,
      edgeDone: false,
      unlockAbilitiesDone: false,
      unlockOthersDone: [],
      transfersLeft: 0,
      masterActionsLeft: 0,
      trifleGained: false,
    } as unknown as GameState["frames"][number],
  ];
}

/** In this seat's next unlock phase, they yield what they're contesting. */
function yields(state: GameState, who: string): void {
  turn(state, who);
  const engine = new VtesEngine(state, testRegistry);
  const dp = engine.decision();
  const o = dp?.options.find((x) => x.id.endsWith(":yield"));
  if (dp?.seat !== who || !o) throw new Error(`${who} has nothing to yield: ${ids(engine).join(", ")}`);
  engine.choose(o.id);
  engine.decision();
}
/** This seat's next unlock phase begins, where a contest that's over ends. */
function unlocks(state: GameState, who: string): void {
  turn(state, who);
  new VtesEngine(state, testRegistry).decision();
}

const title = (id: string, t: MinionState["title"], sect: MinionState["sect"] = "camarilla"): Tweak => (s) =>
  void Object.assign(must(s, id), { title: t, sect });
const on = (s: GameState, id: string, card: string): boolean => must(s, id).attached.some((p) => p.card.name === card);

// ---------------------------------------------------------------------------
// Awe
// ---------------------------------------------------------------------------

describe("Awe", () => {
  // Any referendum would do. This one moves nothing until an oust.
  const awe = (level: "basic" | "superior", b = 3, tweak: Tweak = () => {}) =>
    called("Political Flux", (s) => {
      give(s, "Alice", "Awe");
      Object.assign(must(s, "V1"), { disciplines: { pre: level }, blood: b });
      tweak(s);
    }, "9");
  const xs = (engine: VtesEngine, level: string): string[] =>
    options(engine, `play:Awe:${level}:V1:`).map((o) => (o.kind === "playCard" ? o.params["xVotes"]! : ""));

  it("[pre] gives X+1 votes for X blood, X from 0 to all the blood they have", () => {
    const { state, engine } = awe("basic");
    expect(xs(engine, "basic")).toEqual(["0", "1", "2", "3"]);
    expect(xs(engine, "superior")).toEqual([]);
    pick(engine, "play:Awe:basic:V1:2:");
    expect(blood(state, "V1")).toBe(1);
    drive(engine, can(engine, "vote:V1:for"));
    const vote = options(engine, "vote:V1:for")[0]!;
    expect(vote.kind === "castVote" && vote.count).toBe(3);
  });

  it("[PRE] gives 2X+1 votes", () => {
    const { state, engine } = awe("superior");
    pick(engine, "play:Awe:superior:V1:2:");
    expect(blood(state, "V1")).toBe(1);
    drive(engine, can(engine, "vote:V1:for"));
    const vote = options(engine, "vote:V1:for")[0]!;
    expect(vote.kind === "castVote" && vote.count).toBe(5);
  });

  it("X can be 0: 1 vote, for no blood [LSJ 20030502]", () => {
    const { state, engine } = awe("superior", 1);
    expect(xs(engine, "superior")).toEqual(["0", "1"]);
    pick(engine, "play:Awe:superior:V1:0:");
    expect(blood(state, "V1")).toBe(1);
    drive(engine, can(engine, "vote:V1:for"));
    const vote = options(engine, "vote:V1:for")[0]!;
    expect(vote.kind === "castVote" && vote.count).toBe(1);
  });

  it("X is the card's cost, so a card that adds to costs leaves less for it", () => {
    const { state, engine } = awe("basic", 3, (s) => {
      // "Action modifiers cost their bearer +1 blood", on a card of V1's.
      attach(s, "V1", "TAX", "Leather Jacket", {
        statics: { playCostMod: { amount: 1, pays: "blood", cardTypes: ["actionModifier"], minions: "bearer" } },
      });
    });
    expect(xs(engine, "basic")).toEqual(["0", "1", "2"]);
    pick(engine, "play:Awe:basic:V1:1:");
    expect(blood(state, "V1")).toBe(1);
  });

  it("NEGATIVE: not without Presence, not by another vampire, not outside the polling step", () => {
    const none = called("Political Flux", (s) => give(s, "Alice", "Awe"), "9");
    expect(options(none.engine, "play:Awe")).toEqual([]);

    const other = called("Political Flux", (s) => {
      give(s, "Alice", "Awe");
      give(s, "Bob", "Awe");
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { pre: "superior" } }));
      must(s, "W").disciplines = { pre: "superior" };
    }, "9");
    expect(options(other.engine, "play:Awe")).toEqual([]);
    drive(other.engine, polling(other.engine, "Bob"));
    expect(options(other.engine, "play:Awe")).toEqual([]);

    // A bleed has no polling step.
    const bleed = board((s) => {
      give(s, "Alice", "Awe");
      must(s, "V1").disciplines = { pre: "superior" };
    });
    pick(bleed.engine, "bleed:V1");
    for (let i = 0; i < 40 && bleed.state.frames.length > 1; i++) {
      expect(options(bleed.engine, "play:Awe")).toEqual([]);
      pick(bleed.engine, "pass");
    }
  });

  it("NEGATIVE: not while the referendum passes automatically: there's no polling step [PIB 20150105]", () => {
    const { state, engine } = board((s) => {
      give(s, "Alice", "Political Flux", "Awe");
      Object.assign(must(s, "V1"), { disciplines: { pre: "superior" } });
      seat(s, "Alice").autoPassReferendum = {};
    });
    pick(engine, "play:Political Flux");
    drive(engine, can(engine, "terms:"));
    pick(engine, "terms:9");
    drive(engine, () => {
      expect(engine.decision()?.window).not.toBe("referendum.polling");
      expect(options(engine, "play:Awe")).toEqual([]);
      return state.frames.length === 1;
    });
    expect(result(state)).toMatchObject({ passed: true, votesFor: 0 });
    expect(seat(state, "Alice").hand.map((c) => c.name)).toContain("Awe");
  });

  it("NEGATIVE: never in a blood hunt's referendum (p. 35)", () => {
    const { state, engine } = board((s) => {
      give(s, "Alice", "Awe");
      Object.assign(must(s, "V1"), { disciplines: { pre: "superior" } });
      Object.assign(must(s, "W"), { inTorpor: true, blood: 0 });
    });
    pick(engine, "diablerize:V1:W");
    drive(engine, () => refOf(state)?.variant === "bloodHunt" && polling(engine, "Alice")());
    expect(options(engine, "play:Awe")).toEqual([]);
    expect(ids(engine)).toContain("pass");
  });
});

// ---------------------------------------------------------------------------
// Overseer
// ---------------------------------------------------------------------------

describe("Overseer", () => {
  const laibon: Tweak = (s) => void Object.assign(must(s, "V1"), { sect: "laibon", clan: "Guruhi", capacity: 5, blood: 5 });
  const voteOf = (engine: VtesEngine, id: string): Extract<LegalOption, { kind: "castVote" }> => {
    const o = options(engine, `vote:${id}`)[0];
    if (o?.kind !== "castVote") throw new Error(`no ${id} in ${ids(engine).join(", ")}`);
    return o;
  };

  it("needs a Laibon with a capacity above 4", () => {
    const offered = (over: Partial<MinionState>): boolean => {
      const { engine } = board((s) => {
        give(s, "Alice", "Overseer");
        laibon(s);
        Object.assign(must(s, "V1"), over);
      });
      return options(engine, "play:Overseer").length > 0;
    };
    expect(offered({})).toBe(true);
    expect(offered({ capacity: 4, blood: 4 })).toBe(false);
    expect(offered({ sect: "camarilla" })).toBe(false);
    // The clan isn't a requirement.
    expect(offered({ clan: "Osebo" })).toBe(true);
  });

  it("gives each Guruhi 1 more vote, whoever controls them, and no other vampire", () => {
    const { engine } = called("Overseer", (s) => {
      laibon(s);
      Object.assign(must(s, "W"), { clan: "Guruhi", sect: "laibon" });
      Object.assign(must(s, "M"), { clan: "Osebo", sect: "laibon" });
    });
    expect(voteOf(engine, "V1:for").count).toBe(1);
    drive(engine, polling(engine, "Bob"));
    expect(voteOf(engine, "W:against").count).toBe(1);
    expect(options(engine, "vote:M")).toEqual([]);
  });

  it("puts the title of magaji on the acting Laibon when it passes, worth 2 votes", () => {
    const { state, engine } = called("Overseer", laibon);
    pick(engine, "vote:V1:for");
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(true);
    expect(effectiveTitle(must(state, "V1"))).toBe("magaji");
    expect(on(state, "V1", "Overseer")).toBe(true);

    // Worth 2 votes, in the next referendum.
    give(state, "Alice", "Political Flux");
    Object.assign(must(state, "V1"), { locked: false, calledPoliticalThisTurn: false });
    pick(engine, "play:Political Flux");
    drive(engine, can(engine, "terms:"));
    pick(engine, "terms:9");
    drive(engine, can(engine, "vote:V1:for"));
    expect(voteOf(engine, "V1:for").count).toBe(2);
  });

  it("NEGATIVE: a referendum that fails gives no title, and the card burns", () => {
    const { state, engine } = called("Overseer", laibon);
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(false);
    expect(must(state, "V1").title).toBeNull();
    expect(seat(state, "Alice").ashHeap?.some((c) => c.name === "Overseer")).toBe(true);
  });

  it("ignores a magaji's votes in favor, by any Methuselah, but they were cast", () => {
    const { state, engine } = called("Overseer", (s) => {
      Object.assign(must(s, "V1"), { sect: "laibon", capacity: 5, blood: 5, clan: "Osebo" });
      title("W", "magaji", "laibon")(s);
    });
    drive(engine, polling(engine, "Bob"));
    const yes = voteOf(engine, "W:for");
    expect(yes.count).toBe(2);
    expect(yes.ignored).toBe(true);
    expect(yes.label).toContain("ignored at the tally");
    expect(voteOf(engine, "W:against").ignored).toBeUndefined();
    pick(engine, "vote:W:for");
    expect(events(state, "VoteCast").at(-1)).toMatchObject({ inFavor: true, count: 2, ignored: true });
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ passed: false, votesFor: 0, votesByMinion: { W: 2 } });
  });

  it("counts a magaji's votes against", () => {
    const { state, engine } = called("Overseer", (s) => {
      laibon(s);
      title("W", "magaji", "laibon")(s);
    });
    pick(engine, "vote:V1:for");
    drive(engine, polling(engine, "Bob"));
    pick(engine, "vote:W:against");
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ passed: false, votesFor: 1, votesAgainst: 2 });
  });

  /** Bob's W is a magaji with a ballot: Gratiano, who has 1 without the title
   *  of priscus [LSJ 20040519], and is Laibon by Mozambique Allure. */
  const magajiWithBallot = () => {
    const g = called("Overseer", (s) => {
      laibon(s);
      title("W", "magaji", "laibon")(s);
      attach(s, "W", "GR", "Gratiano (G2)");
    });
    pick(g.engine, "vote:V1:for");
    drive(g.engine, polling(g.engine, "Bob"));
    return g;
  };

  it("ignores a magaji's ballot in favor: the prisci block abstains", () => {
    const { state, engine } = magajiWithBallot();
    expect(voteOf(engine, "ballot:W:for")).toMatchObject({ count: 1, ballot: true, ignored: true, swing: 0 });
    pick(engine, "vote:ballot:W:for");
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ passed: true, votesFor: 1, votesAgainst: 0 });
  });

  it("counts a magaji's ballot against: the prisci block's 3 votes", () => {
    const { state, engine } = magajiWithBallot();
    const no = voteOf(engine, "ballot:W:against");
    expect(no).toMatchObject({ count: 1, ballot: true, swing: 3 });
    expect(no.ignored).toBeUndefined();
    pick(engine, "vote:ballot:W:against");
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ passed: false, votesFor: 1, votesAgainst: 3 });
  });

  it("the votes still to come leave out those that the tally would ignore, so a lost referendum is known to be lost", () => {
    const { state, engine } = called("Overseer", (s) => {
      Object.assign(must(s, "V1"), { sect: "laibon", clan: "Osebo", capacity: 5, blood: 5 });
      title("W", "magaji", "laibon")(s);
    });
    // Alice's calling card is the only vote in favor that would count.
    const w = votesNotCast(state, refOf(state)!, () => false).sources.find((u) => u.source === "W");
    expect(w).toMatchObject({ seat: "Bob", for: 0, against: 2 });
    expect(engine.referendumDecided(refOf(state)!)).toBeNull();
    pick(engine, "vote:caller:against");
    expect(engine.referendumDecided(refOf(state)!)).toBe("fail");
  });

  it("counts the caller's own votes, unless they already were a magaji", () => {
    const { state, engine } = called("Overseer", (s) => {
      laibon(s);
      title("V1", "magaji", "laibon")(s);
    });
    expect(voteOf(engine, "V1:for")).toMatchObject({ count: 3, ignored: true });
    pick(engine, "vote:V1:for");
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ passed: false, votesFor: 0 });
  });

  it("Bribes pays a Methuselah for votes that the tally ignores", () => {
    const { state, engine } = called("Overseer", (s) => {
      laibon(s);
      give(s, "Alice", "Bribes");
      title("W", "magaji", "laibon")(s);
    });
    pick(engine, "play:Bribes");
    drive(engine, polling(engine, "Bob"));
    const before = seat(state, "Bob").pool;
    pick(engine, "vote:W:for");
    drive(engine, over(state));
    expect(seat(state, "Bob").pool).toBe(before + 1);
  });

  it("NEGATIVE: a magaji's votes count in any other referendum", () => {
    const { engine } = called("Political Flux", title("V1", "magaji", "laibon"), "9");
    expect(voteOf(engine, "V1:for")).toMatchObject({ count: 2 });
    expect(voteOf(engine, "V1:for").ignored).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// King's Favor
// ---------------------------------------------------------------------------

describe("King's Favor", () => {
  /** Alice's V1 calls; Bob's W, a Guruhi, has the card. */
  const guruhi: Tweak = (s) => {
    give(s, "Bob", "King's Favor");
    Object.assign(must(s, "W"), { clan: "Guruhi", sect: "laibon", capacity: 6, blood: 3 });
  };
  const favor = (tweak: Tweak = () => {}) => {
    const g = called("Political Flux", (s) => {
      guruhi(s);
      tweak(s);
    }, "9");
    drive(g.engine, polling(g.engine, "Bob"));
    return g;
  };
  const inPlay = (s: GameState): PermanentInPlay | undefined =>
    seat(s, "Bob").permanents.find((p) => p.card.name === "King's Favor");
  const votes = (engine: VtesEngine, id: string): number => {
    const o = options(engine, `vote:${id}`)[0];
    return o?.kind === "castVote" ? o.count : 0;
  };

  it("gives the Guruhi 3 more votes, and goes into play when their votes decided it", () => {
    const { state, engine } = favor();
    pick(engine, "play:King's Favor:basic:W");
    drive(engine, can(engine, "vote:W:for"));
    expect(votes(engine, "W:for")).toBe(3);
    expect(inPlay(state)).toBeUndefined();
    pick(engine, "vote:W:for");
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(true);
    expect(inPlay(state)).toMatchObject({ favor: { to: "W", by: "V1" }, tags: ["boon"] });
    expect(seat(state, "Bob").ashHeap?.some((c) => c.name === "King's Favor") ?? false).toBe(false);
  });

  it("counts all of their votes, not only the card's: a margin of 5 with 2 votes from a title", () => {
    const { state, engine } = favor(title("W", "magaji", "laibon"));
    pick(engine, "play:King's Favor:basic:W");
    drive(engine, can(engine, "vote:W:for"));
    expect(votes(engine, "W:for")).toBe(5);
    pick(engine, "vote:W:for");
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ votesFor: 5, votesAgainst: 0 });
    expect(inPlay(state)).toBeDefined();
  });

  it("NEGATIVE: not when it passes by more than their votes", () => {
    const { state, engine } = favor(title("V1", "prince"));
    pick(engine, "play:King's Favor:basic:W");
    drive(engine, can(engine, "vote:W:for"));
    pick(engine, "vote:W:for");
    drive(engine, over(state), ["vote:V1:for"]);
    // 5 to 0: a margin of 5, and 3 votes from W.
    expect(result(state)).toMatchObject({ passed: true, votesFor: 5 });
    expect(inPlay(state)).toBeUndefined();
    expect(seat(state, "Bob").ashHeap?.some((c) => c.name === "King's Favor")).toBe(true);
  });

  it("a margin equal to their votes is enough", () => {
    const { state, engine } = favor((s) => {
      title("V1", "prince")(s);
      title("N", "prince")(s);
    });
    pick(engine, "play:King's Favor:basic:W");
    drive(engine, can(engine, "vote:W:for"));
    pick(engine, "vote:W:for");
    drive(engine, over(state), ["vote:V1:for", "vote:N:against"]);
    expect(result(state)).toMatchObject({ votesFor: 5, votesAgainst: 2 });
    expect(inPlay(state)).toBeDefined();
  });

  it("NEGATIVE: not when they vote against, don't vote, or it fails", () => {
    const against = favor(title("V1", "prince"));
    pick(against.engine, "play:King's Favor:basic:W");
    drive(against.engine, can(against.engine, "vote:W:against"));
    pick(against.engine, "vote:W:against");
    drive(against.engine, over(against.state), ["vote:V1:for"]);
    expect(result(against.state)?.passed).toBe(false);
    expect(inPlay(against.state)).toBeUndefined();

    const silent = favor(title("V1", "prince"));
    pick(silent.engine, "play:King's Favor:basic:W");
    drive(silent.engine, over(silent.state), ["vote:V1:for"]);
    expect(result(silent.state)).toMatchObject({ passed: true, votesFor: 2 });
    expect(inPlay(silent.state)).toBeUndefined();
  });

  it("NEGATIVE: votes that Overseer ignores don't pass anything", () => {
    const g = called("Overseer", (s) => {
      guruhi(s);
      title("W", "magaji", "laibon")(s);
      Object.assign(must(s, "V1"), { sect: "laibon", clan: "Guruhi", capacity: 5, blood: 5 });
    });
    pick(g.engine, "vote:V1:for");
    drive(g.engine, can(g.engine, "play:King's Favor"));
    pick(g.engine, "play:King's Favor");
    drive(g.engine, can(g.engine, "vote:W:for"));
    pick(g.engine, "vote:W:for");
    drive(g.engine, over(g.state));
    expect(result(g.state)).toMatchObject({ passed: true, votesFor: 1 });
    expect(inPlay(g.state)).toBeUndefined();
  });

  it("NEGATIVE: only a ready, unlocked Guruhi of another Methuselah, and only in a referendum", () => {
    const wrongClan = favor((s) => void Object.assign(must(s, "W"), { clan: "Osebo" }));
    expect(options(wrongClan.engine, "play:King's Favor")).toEqual([]);
    const locked = favor((s) => void Object.assign(must(s, "W"), { locked: true }));
    expect(options(locked.engine, "play:King's Favor")).toEqual([]);

    const own = called("Political Flux", (s) => {
      give(s, "Alice", "King's Favor");
      Object.assign(must(s, "V1"), { clan: "Guruhi", sect: "laibon" });
    }, "9");
    expect(options(own.engine, "play:King's Favor")).toEqual([]);

    const bleed = board(guruhi);
    pick(bleed.engine, "bleed:V1");
    for (let i = 0; i < 40 && bleed.state.frames.length > 1; i++) {
      expect(options(bleed.engine, "play:King's Favor")).toEqual([]);
      pick(bleed.engine, "pass");
    }
  });

  it("NEGATIVE: not by one who can't play reaction cards in this action, or this turn", () => {
    const bars: ((e: VtesEngine) => void)[] = [
      (e) => e.barReactionsFrom("W"),
      (e) => e.emit({ type: "MinionBarredThisTurn", acting: "V1", minion: "W", card: "spot", name: "Blind Spot" }),
    ];
    for (const bar of bars) {
      const { engine } = favor();
      expect(options(engine, "play:King's Favor")).toHaveLength(1);
      bar(engine);
      expect(options(engine, "play:King's Favor")).toEqual([]);
    }
  });

  it("is a boon, so a card that bars boons bars it", () => {
    const bars = Object.values(testRegistry).find((h) => h.permanentStatics?.barsBoons);
    expect(bars).toBeDefined();
    const { engine } = favor((s) => {
      seat(s, "Carol").permanents.push({
        card: { id: "BAR", name: bars!.name },
        controller: "Carol",
        owner: "Carol",
        locked: false,
        usedThisPhase: false,
        statics: { ...bars!.permanentStatics },
        tags: [...(bars!.permanentTags ?? [])],
      });
    });
    expect(options(engine, "play:King's Favor")).toEqual([]);
  });

  /** The card in Bob's play, between W (owed) and V1 (owes). */
  const owed = (tweak: Tweak = () => {}): GameState => {
    const { state } = board((s) => {
      Object.assign(must(s, "W"), { clan: "Guruhi", capacity: 6, blood: 1 });
      const h = testRegistry["King's Favor"]!;
      seat(s, "Bob").permanents.push({
        card: { id: "KF", name: "King's Favor" },
        controller: "Bob",
        owner: "Bob",
        locked: false,
        usedThisPhase: false,
        statics: { ...h.permanentStatics },
        tags: ["boon"],
        favor: { to: "W", by: "V1" },
      });
      tweak(s);
    });
    return state;
  };
  const burns = (engine: VtesEngine): string[] => options(engine, "ability:King's Favor:KF").map((o) => o.id.split(":").at(-1)!);

  it("the acting vampire can't block the Guruhi, and nothing else changes", () => {
    const blockers = (state: GameState, actor: string): string[] => {
      const engine = new VtesEngine(state, testRegistry);
      drive(engine, () => engine.decision()?.window === "turn.minion" && engine.decision()?.seat === must(state, actor).controller, ["end"]);
      pick(engine, `bleed:${actor}`);
      const af = state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no action");
      return state.seats
        .flatMap((s) => s.minions)
        .filter((m) => m.controller !== must(state, actor).controller && mayBlock(state, af, m))
        .map((m) => m.id);
    };
    const start = (who: string, prey: string): GameState => {
      const s = owed();
      turn(s, who);
      // Make V1's Methuselah the prey, so that V1 may block at all.
      s.seats.sort((a, b) => [who, prey].indexOf(b.id) - [who, prey].indexOf(a.id) || 0);
      const order = [who, prey, ...s.seats.map((x) => x.id).filter((x) => x !== who && x !== prey)];
      s.seats.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      return s;
    };
    expect(blockers(start("Bob", "Alice"), "W")).toContain("V2");
    expect(blockers(start("Bob", "Alice"), "W")).not.toContain("V1");
    // Another of Bob's vampires is no part of it, and it runs one way.
    expect(blockers(start("Bob", "Alice"), "M")).toContain("V1");
    expect(blockers(start("Alice", "Bob"), "V1")).toContain("W");
  });

  it.each(["Alice", "Bob", "Carol"])("its controller may burn it in %s's unlock phase, for 0 to 3 blood", (who) => {
    const state = owed();
    turn(state, who);
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, can(engine, "ability:King's Favor"));
    expect(engine.decision()?.seat).toBe("Bob");
    expect(engine.decision()?.window).toBe("turn.unlock");
    expect(burns(engine)).toEqual(["0", "1", "2", "3"]);
    const had = [blood(state, "V1"), blood(state, "W")] as const;
    pick(engine, "ability:King's Favor:KF:2");
    expect([blood(state, "V1"), blood(state, "W")]).toEqual([had[0] - 2, had[1] + 2]);
    expect(inPlay(state)).toBeUndefined();
    expect(seat(state, "Bob").ashHeap?.some((c) => c.id === "KF")).toBe(true);
  });

  it("moves no more than the one has, or than the other has room for", () => {
    const poor = owed((s) => void Object.assign(must(s, "V1"), { blood: 1 }));
    turn(poor, "Carol");
    const a = new VtesEngine(poor, testRegistry);
    drive(a, can(a, "ability:King's Favor"));
    expect(burns(a)).toEqual(["0", "1"]);

    const full = owed((s) => void Object.assign(must(s, "W"), { blood: 4 }));
    turn(full, "Carol");
    const b = new VtesEngine(full, testRegistry);
    drive(b, can(b, "ability:King's Favor"));
    expect(burns(b)).toEqual(["0", "1", "2"]);
  });

  it("torpor changes nothing", () => {
    const state = owed((s) => void Object.assign(must(s, "V1"), { inTorpor: true }));
    turn(state, "Carol");
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, can(engine, "ability:King's Favor"));
    expect(burns(engine)).toEqual(["0", "1", "2", "3"]);
  });

  it("NEGATIVE: with either vampire out of play, the card stays and does nothing, even if they come back", () => {
    const never = (state: GameState): void => {
      turn(state, "Carol");
      const engine = new VtesEngine(state, testRegistry);
      drive(engine, () => {
        expect(options(engine, "ability:King's Favor")).toEqual([]);
        return engine.decision()?.window === "turn.minion";
      });
      expect(inPlay(state)).toBeDefined();
    };
    for (const gone of ["V1", "W"]) {
      const state = owed();
      new VtesEngine(state, testRegistry).emit({ type: "MinionBurned", minion: gone });
      never(state);
    }
    // To the uncontrolled region, and back into play as a new card.
    const state = owed();
    new VtesEngine(state, testRegistry).emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "V1" });
    seat(state, "Alice").minions.push(seat(state, "Alice").uncontrolled.pop()!.card as MinionState);
    never(state);
    // Burned, and back from the ash heap (Possession).
    const burned = owed();
    const engine = new VtesEngine(burned, testRegistry);
    engine.burnMinion("V1");
    engine.moveMinionFromAshHeap("Alice", "Alice", "V1", { region: "ready", blood: 3, locked: false });
    expect(must(burned, "V1").blood).toBe(3);
    never(burned);
  });

  it.each([
    ["V1", "Alice"],
    ["W", "Bob"],
  ])("NEGATIVE: a contest over %s takes them out of play (p. 17), so winning it doesn't bring the favor back", (id, who) => {
    const state = owed((s) => {
      seat(s, "Carol").minions.push(makeMinion("COPY", "Carol", { name: must(s, id).name }));
    });
    new VtesEngine(state, testRegistry).decision();
    expect(seat(state, who).contested?.map((c) => c.card.id)).toEqual([id]);
    expect(inPlay(state)?.favor).toBeUndefined();
    yields(state, "Carol");
    unlocks(state, who);
    expect(must(state, id).controller).toBe(who);
    turn(state, "Carol");
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, () => {
      expect(options(engine, "ability:King's Favor")).toEqual([]);
      return engine.decision()?.window === "turn.minion";
    });
    // The card stays.
    expect(inPlay(state)).toBeDefined();
  });

  it("NEGATIVE: it can't be burned outside an unlock phase", () => {
    const state = owed();
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, () => {
      expect(options(engine, "ability:King's Favor")).toEqual([]);
      return engine.decision()?.window === "turn.discard";
    }, ["end"]);
  });

  it("played by hand, its player gives the votes and the rest is as built", () => {
    const { state } = board((s) => {
      give(s, "Alice", "Political Flux");
      guruhi(s);
      s.handPlayBuilt = { on: true };
    });
    const engine = new VtesEngine(state, registryFor(state, testRegistry));
    pick(engine, "play:Political Flux:basic:V1");
    drive(engine, can(engine, "terms:"));
    pick(engine, "terms:9");
    drive(engine, polling(engine, "Bob"));
    const byHand = options(engine, "play:King's Favor").find((o) => o.kind === "playCard" && o.params["byHand"] !== undefined);
    expect(byHand).toBeDefined();
    engine.choose(byHand!.id);
    drive(engine, can(engine, "choice:King's Favor"));
    // The tool gives one vote at a time.
    for (let i = 0; i < 3; i++) pick(engine, "choice:King's Favor:Bob-h0:hand:votes:W:+1");
    pick(engine, "choice:King's Favor:Bob-h0:hand:done");
    drive(engine, can(engine, "vote:W:for"));
    expect(votes(engine, "W:for")).toBe(3);
    pick(engine, "vote:W:for");
    drive(engine, over(state));
    expect(inPlay(state)).toMatchObject({ favor: { to: "W", by: "V1" } });
  });
});

// ---------------------------------------------------------------------------
// Political Flux
// ---------------------------------------------------------------------------

describe("Political Flux", () => {
  const passes = (n: number, tweak: Tweak = () => {}) => {
    const g = called("Political Flux", (s) => {
      title("V1", "prince")(s);
      tweak(s);
    }, String(n));
    drive(g.engine, over(g.state), ["vote:V1:for"]);
    return g;
  };
  const oust = (state: GameState, engine: VtesEngine, ...who: string[]): void => {
    for (const id of who) engine.emit({ type: "PoolBurned", seat: id, amount: seat(state, id).pool });
    engine.decision();
  };

  it("offers each number from 1 to 12", () => {
    const { engine } = board((s) => give(s, "Alice", "Political Flux"));
    pick(engine, "play:Political Flux");
    drive(engine, can(engine, "terms:"));
    expect(options(engine, "terms:").map((o) => o.id)).toEqual(Array.from({ length: 12 }, (_, i) => `terms:${i + 1}`));
    expect(options(engine, "terms:")[8]!.label).toBe("The next oust pays 9 pool");
  });

  it.each([1, 12])("the next predator earns %i pool for their prey, and the one after them earns 6", (n) => {
    const { state, engine } = passes(n);
    expect(state.nextOustPool).toBe(n);
    // Bob's oust pays Alice, his predator.
    const before = seat(state, "Alice").pool;
    oust(state, engine, "Bob");
    expect(seat(state, "Alice").pool).toBe(before + n);
    expect(state.nextOustPool).toBeUndefined();
    oust(state, engine, "Carol");
    expect(seat(state, "Alice").pool).toBe(before + n + 6);
  });

  it("the number waits for whoever is paid next, not for its caller", () => {
    const { state, engine } = passes(10);
    const before = seat(state, "Bob").pool;
    oust(state, engine, "Carol");
    expect(seat(state, "Bob").pool).toBe(before + 10);
  });

  it("NEGATIVE: a referendum that fails sets nothing", () => {
    const { state, engine } = called("Political Flux", undefined, "9");
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(false);
    expect(state.nextOustPool).toBeUndefined();
    const before = seat(state, "Alice").pool;
    oust(state, engine, "Bob");
    expect(seat(state, "Alice").pool).toBe(before + 6);
  });

  it("a second one replaces the number", () => {
    const { state, engine } = passes(10);
    give(state, "Alice", "Political Flux");
    Object.assign(must(state, "V1"), { locked: false, calledPoliticalThisTurn: false, playedSinceUnlock: [] });
    pick(engine, "play:Political Flux");
    drive(engine, can(engine, "terms:"));
    pick(engine, "terms:2");
    drive(engine, over(state), ["vote:V1:for"]);
    expect(state.nextOustPool).toBe(2);
  });

  it("two paid at once: only the first in turn order", () => {
    const { state, engine } = passes(12, (s) => {
      s.seats.push({ ...structuredClone(seat(s, "Carol")), id: "Dave", minions: [makeMinion("D", "Dave")] });
    });
    // Bob's predator is Alice, whose turn it is; Dave's is Carol.
    const [a, c] = [seat(state, "Alice").pool, seat(state, "Carol").pool];
    oust(state, engine, "Bob", "Dave");
    expect([seat(state, "Alice").pool - a, seat(state, "Carol").pool - c]).toEqual([12, 6]);
  });

  it("a predator who goes out at the same time isn't paid, and doesn't use it up", () => {
    const { state, engine } = passes(12, (s) => {
      s.seats.push({ ...structuredClone(seat(s, "Carol")), id: "Dave", minions: [makeMinion("D", "Dave")] });
    });
    // Bob is Carol's predator, and goes out with her. Alice is paid for Bob.
    const before = seat(state, "Alice").pool;
    oust(state, engine, "Bob", "Carol");
    expect(seat(state, "Alice").pool).toBe(before + 12);
    expect(events(state, "PoolGained").filter((e) => e.amount === 12)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Rumors of Gehenna
// ---------------------------------------------------------------------------

describe("Rumors of Gehenna", () => {
  const NAME = "Rumors of Gehenna";
  const rumors = (s: GameState, id: string, chosen: string[], owner = "Alice"): void => {
    seat(s, owner).permanents.push({
      card: { id, name: NAME },
      controller: owner,
      owner,
      locked: false,
      usedThisPhase: false,
      statics: { ...testRegistry[NAME]!.permanentStatics },
      tags: [...(testRegistry[NAME]!.permanentTags ?? [])],
      chosenSeats: chosen,
    });
  };
  /** The master phase actions that `who` has as their master phase begins. */
  const actions = (state: GameState, who: string): number => {
    turn(state, who);
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, () => {
      engine.decision();
      const tf = state.frames[0];
      return tf?.kind === "turn" && tf.phase !== "unlock";
    });
    const tf = state.frames[0];
    if (tf?.kind !== "turn") throw new Error("no turn");
    return tf.masterActionsLeft;
  };
  const table = (tweak: Tweak): GameState =>
    board((s) => {
      // A master card, so that the master phase waits for its player.
      for (const x of s.seats) give(s, x.id, "Blood Doll");
      tweak(s);
    }).state;

  it("names one or more Methuselahs, the caller too, and enters play when it passes", () => {
    const g = board((s) => {
      give(s, "Alice", NAME);
      title("V1", "prince")(s);
    });
    pick(g.engine, `play:${NAME}`);
    drive(g.engine, can(g.engine, "terms:"));
    expect(options(g.engine, "terms:").map((o) => o.id).sort()).toEqual([
      "terms:Alice", "terms:Alice,Bob", "terms:Alice,Bob,Carol", "terms:Alice,Carol", "terms:Bob", "terms:Bob,Carol", "terms:Carol",
    ]);
    g.engine.choose("terms:Alice,Carol");
    drive(g.engine, over(g.state), ["vote:V1:for"]);
    const p = seat(g.state, "Alice").permanents.find((x) => x.card.name === NAME);
    expect(p?.chosenSeats).toEqual(["Alice", "Carol"]);
    expect(g.state.seats.map((s) => baseMasterActions(g.state, s.id))).toEqual([2, 1, 2]);
  });

  it("NEGATIVE: one that fails is burned", () => {
    const { state, engine } = called(NAME, undefined, "Alice");
    drive(engine, over(state));
    expect(seat(state, "Alice").permanents).toEqual([]);
    expect(seat(state, "Alice").ashHeap?.some((c) => c.name === NAME)).toBe(true);
  });

  it("each chosen Methuselah gets two master phase actions, and nobody else", () => {
    expect(actions(table((s) => rumors(s, "R", ["Bob"])), "Bob")).toBe(2);
    expect(actions(table((s) => rumors(s, "R", ["Bob"])), "Alice")).toBe(1);
  });

  it("a second one adds nothing: two instead of one", () => {
    const two = table((s) => {
      rumors(s, "R", ["Bob"]);
      rumors(s, "R2", ["Bob", "Carol"], "Carol");
    });
    expect(actions(two, "Bob")).toBe(2);
    // …and a Methuselah whom one names can be named by the next.
    const g = board((s) => {
      give(s, "Alice", NAME);
      rumors(s, "R", ["Alice"]);
    });
    pick(g.engine, `play:${NAME}`);
    drive(g.engine, can(g.engine, "terms:"));
    expect(options(g.engine, "terms:Alice").length).toBeGreaterThan(0);
  });

  it("an out-of-turn master takes one of the two away (p. 8)", () => {
    const state = table((s) => {
      rumors(s, "R", ["Bob"]);
      seat(s, "Bob").outOfTurnMasterUsed = true;
    });
    expect(actions(state, "Bob")).toBe(1);
  });

  it("The Parthenon gives a third", () => {
    const state = table((s) => {
      rumors(s, "R", ["Bob"]);
      seat(s, "Bob").permanents.push({
        card: { id: "P", name: "The Parthenon" },
        controller: "Bob",
        owner: "Bob",
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: [...(testRegistry["The Parthenon"]!.permanentTags ?? [])],
      });
    });
    expect(actions(state, "Bob")).toBe(2);
    const engine = new VtesEngine(state, testRegistry);
    pick(engine, "ability:The Parthenon");
    const tf = state.frames[0];
    expect(tf?.kind === "turn" && tf.masterActionsLeft).toBe(3);
  });

  it("any vampire can call a referendum to burn it, at +1 stealth", () => {
    const { state, engine } = board((s) => {
      rumors(s, "R", ["Bob"], "Carol");
      title("V1", "prince")(s);
    });
    pick(engine, `act:${NAME}:R`);
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && currentStealth(state, af.actionId)).toBe(1);
    drive(engine, over(state), ["vote:V1:for"]);
    expect(result(state)?.passed).toBe(true);
    expect(seat(state, "Carol").permanents).toEqual([]);
    expect(seat(state, "Carol").ashHeap?.some((c) => c.id === "R")).toBe(true);
    expect(baseMasterActions(state, "Bob")).toBe(1);
  });

  it("NEGATIVE: that referendum failing leaves it in play, and an ally can't call one", () => {
    const { state, engine } = board((s) => {
      rumors(s, "R", ["Bob"], "Carol");
      seat(s, "Alice").minions.push(makeMinion("AL", "Alice", { kind: "ally" }));
    });
    expect(options(engine, `act:${NAME}:R`).every((o) => !o.id.includes("AL"))).toBe(true);
    pick(engine, `act:${NAME}:R`);
    drive(engine, over(state));
    expect(seat(state, "Carol").permanents).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Title cards (docs/laibon-design.md §7 item 1; p. 39, p. 43 "Title")
// ---------------------------------------------------------------------------

describe("a title card burns when its vampire gains another title", () => {
  /** V1 with a title that this card in play stands for. */
  const titled = (card: string, t: NonNullable<MinionState["title"]>, city?: string): Tweak => (s) => {
    Object.assign(must(s, "V1"), { title: t, sect: "camarilla", ...(city ? { titleCity: city } : {}) });
    const p = attach(s, "V1", "OLD", card, { controller: "Alice", owner: "Alice" });
    if (!p.tags.includes("title")) p.tags.push("title");
  };
  const gone = (state: GameState): boolean =>
    !must(state, "V1").attached.some((p) => p.card.id === "OLD") && seat(state, "Alice").ashHeap?.some((c) => c.id === "OLD") === true;

  it.each([
    ["Praxis Seizure: Chicago", "prince", "Chicago"],
    ["Fee Stake: Los Angeles", "baron", "Los Angeles"],
    ["Overseer", "magaji", undefined],
  ] as const)("%s burns, and the new title stays", (card, t, city) => {
    const { state, engine } = board(titled(card, t, city));
    engine.emit({ type: "TitleGranted", minion: "V1", title: "justicar" });
    expect(gone(state)).toBe(true);
    expect(must(state, "V1").title).toBe("justicar");
    expect(events(state, "TitleLost")).toEqual([]);
  });

  it("played for real: a prince by Praxis Seizure who becomes prince of another city by a second one", () => {
    const { state, engine } = called("Praxis Seizure: Seattle", titled("Praxis Seizure: Chicago", "prince", "Chicago"));
    pick(engine, "vote:V1:for");
    drive(engine, over(state));
    expect(gone(state)).toBe(true);
    expect(must(state, "V1")).toMatchObject({ title: "prince", titleCity: "Seattle" });
    const now = must(state, "V1").attached.filter((p) => p.tags.includes("title"));
    expect(now.map((p) => p.card.name)).toEqual(["Praxis Seizure: Seattle"]);
    // Burning the card that stands for it takes the title away.
    engine.burnPermanent(now[0]!.card.id);
    expect(must(state, "V1").title).toBeNull();
  });

  it("NEGATIVE: the card for the title that they have stays, and so does every other card", () => {
    const { state, engine } = board((s) => {
      titled("Praxis Seizure: Chicago", "prince", "Chicago")(s);
      attach(s, "V1", "EQ", "Leather Jacket");
    });
    engine.emit({ type: "TitleGranted", minion: "M", title: "primogen" });
    expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["OLD", "EQ"]);
    engine.emit({ type: "TitleGranted", minion: "V1", title: "justicar" });
    expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["EQ"]);
  });

  it("a title lost without its card burns the card (p. 43)", () => {
    const { state, engine } = board(titled("Praxis Seizure: Chicago", "prince", "Chicago"));
    engine.emit({ type: "TitleLost", minion: "V1" });
    expect(gone(state)).toBe(true);
    expect(must(state, "V1").title).toBeNull();
  });

  it("a contested title is yielded when another is gained (p. 39), and can't be won back", () => {
    const { state, engine } = board((s) => {
      titled("Praxis Seizure: Chicago", "prince", "Chicago")(s);
      const m = must(s, "V1");
      m.titleContest = { title: "prince", city: "Chicago" } as NonNullable<MinionState["titleContest"]>;
      m.title = null;
    });
    engine.emit({ type: "TitleGranted", minion: "V1", title: "justicar" });
    expect(events(state, "TitleYielded")).toEqual([{ type: "TitleYielded", minion: "V1", title: "prince" }]);
    expect(must(state, "V1").titleContest).toBeUndefined();
    expect(must(state, "V1").title).toBe("justicar");
    expect(gone(state)).toBe(true);
  });

  /** V1 is Prince of Chicago by the card, and so is Bob's W, by print. */
  const twoPrinces = (): GameState => {
    const { state, engine } = board((s) => {
      titled("Praxis Seizure: Chicago", "prince", "Chicago")(s);
      Object.assign(must(s, "W"), { title: "prince", titleCity: "Chicago", sect: "camarilla" });
    });
    engine.decision();
    for (const id of ["V1", "W"]) expect(must(state, id).titleContest).toEqual({ title: "prince", city: "Chicago" });
    expect(on(state, "V1", "Praxis Seizure: Chicago")).toBe(true);
    return state;
  };

  it("yielding a contested title burns its card (p. 43)", () => {
    const state = twoPrinces();
    yields(state, "Alice");
    expect(gone(state)).toBe(true);
    expect(must(state, "V1")).toMatchObject({ title: null });
    expect(must(state, "V1").titleContest).toBeUndefined();
  });

  it("the winner of a contested title keeps its card", () => {
    const state = twoPrinces();
    yields(state, "Bob");
    unlocks(state, "Alice");
    expect(must(state, "V1")).toMatchObject({ title: "prince", titleCity: "Chicago" });
    expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["OLD"]);
    expect(seat(state, "Alice").ashHeap ?? []).toEqual([]);
  });

  it("a card that's face down in a contest is yielded when its vampire gains another title", () => {
    const { state, engine } = called("Praxis Seizure: Seattle", (s) => {
      titled("Praxis Seizure: Chicago", "prince", "Chicago")(s);
      attach(s, "W", "RIVAL", "Praxis Seizure: Chicago", { controller: "Bob", owner: "Bob", tags: ["title"] });
      Object.assign(must(s, "W"), { title: "prince", titleCity: "Chicago", sect: "camarilla" });
    });
    expect(seat(state, "Alice").contested?.map((c) => c.card.id)).toEqual(["OLD"]);
    pick(engine, "vote:caller:for");
    drive(engine, over(state));
    expect(seat(state, "Alice").contested).toEqual([]);
    expect(gone(state)).toBe(true);
    // Bob's is the only copy left, so he wins, and Alice's prince is safe.
    unlocks(state, "Bob");
    expect(must(state, "W").title).toBe("prince");
    unlocks(state, "Alice");
    expect(must(state, "V1")).toMatchObject({ title: "prince", titleCity: "Seattle" });
  });

  it("a title card burned during the contest for its title takes the claim with it", () => {
    const { state, engine } = board((s) => {
      titled("Fee Stake: Los Angeles", "baron", "Los Angeles")(s);
      must(s, "V1").sect = "anarch";
      Object.assign(must(s, "W"), { title: "baron", titleCity: "Los Angeles", sect: "anarch" });
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { title: "justicar", sect: "camarilla" }));
    });
    engine.decision();
    expect(must(state, "V1").titleContest).toEqual({ title: "baron", city: "Los Angeles" });
    // V2 calls the referendum that Fee Stake allows, to burn it.
    const act = options(engine, "act:Fee Stake: Los Angeles:OLD").find((o) => o.id.includes("V2"))!;
    engine.choose(act.id);
    drive(engine, over(state), ["vote:V2:for"]);
    expect(result(state)?.passed).toBe(true);
    expect(gone(state)).toBe(true);
    expect(must(state, "V1").titleContest).toBeUndefined();
    // Nobody contests W any more.
    unlocks(state, "Bob");
    expect(must(state, "W").title).toBe("baron");
    expect(must(state, "V1").title).toBeNull();
  });
});
