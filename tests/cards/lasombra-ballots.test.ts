/**
 * Bundle G, wave G9 (docs/lasombra-design.md §1 and §8.9): votes and ballots.
 * Gratiano (200534), Alvaro, The Scion of Angelica (200063), Antonio Delgado
 * (200117), Covincraft (100437), and Political Struggle (101418). The prisci
 * block itself is tested in `prisci-block.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { findMinion, prisciBlock, standingVotes, vampireVotes } from "../../src/engine/index.ts";
import type { ActionFrame, GameState, PermanentStatics, ReferendumFrame, VtesEngine } from "../../src/engine/index.ts";
import { currentStealth } from "../../src/engine/derived.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { makeAlly } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, drive, events, give, ids, must, offered, pick, seat, stock,
} from "./block-combat.ts";

const GRATIANO = "Gratiano (G2)";
const ALVARO = "Alvaro, The Scion of Angelica (G2)";
const ANTONIO = "Antonio Delgado (G2)";
const COVIN = "Covincraft";
const STRUGGLE = "Political Struggle";
/** A referendum with no terms: each Methuselah burns 1 pool per minion. */
const UPRISING = "Anarchist Uprising";

const settled = (s: GameState) => (): boolean => s.frames.every((f) => f.kind === "turn");
const refOf = (s: GameState): ReferendumFrame | undefined => {
  const f = s.frames.find((x) => x.kind === "referendum");
  return f?.kind === "referendum" ? f : undefined;
};
const ref = (s: GameState): ReferendumFrame => {
  const f = refOf(s);
  if (!f) throw new Error("no referendum underway");
  return f;
};
const polling = (s: GameState) => (): boolean => refOf(s)?.step === "polling";

/** A card on `minion` that does this and nothing else. */
function card(s: GameState, minion: string, statics: PermanentStatics): void {
  attach(s, minion, `card-${minion}`, "Preternatural Strength", { statics, tags: [] });
}

/** The action under way, once its card has been played. */
function announced(state: GameState, engine: VtesEngine): ActionFrame {
  const find = (): ActionFrame | undefined => {
    const f = state.frames.find((x) => x.kind === "action");
    return f?.kind === "action" ? f : undefined;
  };
  drive(engine, () => find() !== undefined);
  return find()!;
}

/** Alice's V1 calls a referendum, up to the polling step. */
function called(tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
  const g = board((s) => {
    for (const x of s.seats) x.pool = 30;
    give(s, "Alice", UPRISING);
    tweak(s);
  });
  pick(g.engine, `play:${UPRISING}`);
  drive(g.engine, polling(g.state));
  return g;
}

// ---------------------------------------------------------------------------
// Gratiano
// ---------------------------------------------------------------------------

describe("Gratiano (200534): +1 ballot, +1 bleed", () => {
  const his = (title: "priscus" | "archbishop" | null, more: (s: GameState) => void = () => {}) =>
    called((s) => {
      must(s, "M").title = title;
      asVampire(s, "M", GRATIANO);
      more(s);
    });
  const ballots = (engine: VtesEngine): number | undefined => {
    drive(engine, () => engine.decision()!.seat === "Bob");
    const o = engine.decision()!.options.find((x) => x.id === "vote:ballot:M:against");
    return o?.kind === "castVote" ? o.count : undefined;
  };

  it("has 2 ballots, which outvote one priscus", () => {
    const { state, engine } = his("priscus", (s) => (must(s, "N").title = "priscus"));
    expect(ballots(engine)).toBe(2);
    pick(engine, "vote:ballot:M:against");
    drive(engine, () => ref(state).ballots?.length === 2, ["vote:ballot:N:for"]);
    expect(prisciBlock(ref(state))).toMatchObject({ side: "against", ballots: { for: 1, against: 2 } });
  });

  it("keeps 1 when he loses or changes his title [LSJ 20040519]", () => {
    expect(ballots(his(null).engine)).toBe(1);
    expect(ballots(his("archbishop").engine)).toBe(1);
  });

  it("has none in torpor (p. 34), and 1 under Eat the Rich's -1", () => {
    expect(ballots(his("priscus", (s) => (must(s, "M").inTorpor = true)).engine)).toBeUndefined();
    const { state, engine } = his("priscus");
    ref(state).priscusBallotDelta = -1;
    expect(ballots(engine)).toBe(1);
  });

  it("bleeds for 1 more", () => {
    const { state, engine } = board((s) => asVampire(s, "V1", GRATIANO));
    pick(engine, "bleed:V1");
    drive(engine, settled(state));
    expect(seat(state, "Bob").pool).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// Alvaro
// ---------------------------------------------------------------------------

describe("Alvaro (200063): 2 blood after a political action in which he abstained", () => {
  const GAIN = `choice:${ALVARO}:`;
  const withHim = (minion = "M", tweak: (s: GameState) => void = () => {}) => (s: GameState): void => {
    asVampire(s, minion, ALVARO);
    must(s, minion).blood = 3;
    tweak(s);
  };
  /** Play it out, never answering him. True if he was asked. */
  const asks = (g: { state: GameState; engine: VtesEngine }, prefer: string[] = []): boolean => {
    let seen = false;
    drive(
      g.engine,
      () => {
        seen ||= offered(g.engine, GAIN);
        return settled(g.state)();
      },
      prefer,
    );
    return seen;
  };

  it("asks him once, after the referendum's effects, for another Methuselah's action", () => {
    const { state, engine } = called(withHim("M", (s) => (must(s, "M").title = "archbishop")));
    drive(engine, can(engine, GAIN), ["vote:caller:for"]);
    expect(engine.decision()?.seat).toBe("Bob");
    expect(offered(engine, "pass")).toBe(true);
    expect(events(state, "ReferendumResolved")).toHaveLength(1);
    pick(engine, GAIN);
    expect(blood(state, "M")).toBe(5);
    expect(asks({ state, engine })).toBe(false);
  });

  it("can decline", () => {
    const { state, engine } = called(withHim());
    drive(engine, can(engine, GAIN));
    pick(engine, "pass");
    drive(engine, settled(state));
    expect(blood(state, "M")).toBe(3);
  });

  it("counts a vampire with no title, and one in torpor [LSJ 20010526]", () => {
    expect(asks(called(withHim()))).toBe(true);
    expect(asks(called(withHim("M", (s) => (must(s, "M").inTorpor = true))))).toBe(true);
  });

  it("counts his controller's own action, passed or failed", () => {
    const own = called(withHim("V1"));
    expect(asks(own, ["vote:caller:for"])).toBe(true);
    expect(events(own.state, "ReferendumResolved")[0]!.passed).toBe(true);
    const lost = called(withHim("V1", (s) => (must(s, "N").title = "prince")));
    expect(asks(lost, ["vote:N:against"])).toBe(true);
    expect(events(lost.state, "ReferendumResolved")[0]!.passed).toBe(false);
  });

  it("isn't asked if he cast a vote, or a ballot", () => {
    const vote = called(withHim("M", (s) => (must(s, "M").title = "archbishop")));
    expect(asks(vote, ["vote:M:against"])).toBe(false);
    expect(events(vote.state, "VoteCast").some((e) => e.minion === "M")).toBe(true);
    const ballot = called(withHim("M", (s) => (must(s, "M").title = "priscus")));
    expect(asks(ballot, ["vote:ballot:M:against"])).toBe(false);
    expect(events(ballot.state, "VoteCast").some((e) => e.ballot === true)).toBe(true);
  });

  it("is asked when a card forced him to abstain, or the referendum was canceled", () => {
    const { state, engine } = called(
      withHim("M", (s) => {
        must(s, "M").title = "archbishop";
        must(s, "V1").disciplines = { aus: "superior" };
        give(s, "Alice", "Telepathic Vote Counting");
      }),
    );
    drive(engine, () => events(state, "VampireAbstained").length > 0, [
      "vote:M:against",
      "play:Telepathic Vote Counting:superior",
    ]);
    expect(events(state, "VampireAbstained")[0]!.minion).toBe("M");
    expect(asks({ state, engine })).toBe(true);

    const gone = called(
      withHim("M", (s) => {
        must(s, "V1").disciplines = { aus: "basic" };
        give(s, "Alice", "Telepathic Vote Counting");
      }),
    );
    expect(asks(gone, ["play:Telepathic Vote Counting:basic"])).toBe(true);
    expect(events(gone.state, "ReferendumCancelled")).toHaveLength(1);
  });

  it("isn't asked when the action was blocked, when it isn't political, or when he's full", () => {
    const blocked = board((s) => {
      give(s, "Alice", UPRISING);
      withHim("N")(s);
      // A political action has +1 stealth.
      card(s, "M", { intercept: 1 });
    });
    pick(blocked.engine, `play:${UPRISING}`);
    expect(asks(blocked, ["block:M"])).toBe(false);
    expect(events(blocked.state, "ReferendumCalled")).toHaveLength(0);

    const bleed = board(withHim("N"));
    pick(bleed.engine, "bleed:V1");
    expect(asks(bleed)).toBe(false);

    expect(asks(called(withHim("M", (s) => (must(s, "M").blood = 8))))).toBe(false);
  });

  it("isn't asked while he's uncontrolled, or after a blood hunt", () => {
    const { state, engine } = called((s) => {
      withHim("M")(s);
      const [him] = seat(s, "Bob").minions.splice(1, 1);
      seat(s, "Bob").uncontrolled.push({ card: him!, counters: 1 });
    });
    expect(asks({ state, engine })).toBe(false);

    const hunt = board((s) => {
      withHim("N")(s);
      Object.assign(must(s, "M"), { inTorpor: true, blood: 1 });
    });
    pick(hunt.engine, "diablerize:V1:M");
    expect(asks(hunt)).toBe(false);
    expect(events(hunt.state, "ReferendumResolved")).toHaveLength(1);
  });

  it("has +1 bleed", () => {
    const { state, engine } = board((s) => asVampire(s, "V1", ALVARO));
    pick(engine, "bleed:V1");
    drive(engine, settled(state));
    expect(seat(state, "Bob").pool).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// Antonio Delgado
// ---------------------------------------------------------------------------

describe("Antonio Delgado (200117): a free unlock in the discard phase", () => {
  const UNLOCK = "unlock:discard:V1";
  const discard = (s: GameState) => (): boolean => {
    const f = s.frames[0]!;
    return f.kind === "turn" && f.phase === "discard";
  };
  /** To Alice's discard phase, having acted with V1. */
  const after = (vote: string, tweak: (s: GameState) => void = () => {}, spent = false) => {
    const g = called((s) => {
      asVampire(s, "V1", ANTONIO);
      must(s, "N").title = "prince";
      stock(s, "Alice", 3);
      stock(s, "Bob", 3);
      tweak(s);
    });
    if (spent) must(g.state, "V1").blood = 0;
    drive(g.engine, settled(g.state), [vote]);
    drive(g.engine, discard(g.state), ["end"]);
    return g;
  };

  it("unlocks at no cost, once, and only if he wants to", () => {
    const { state, engine } = after("vote:caller:for");
    expect(events(state, "ReferendumResolved")[0]!.passed).toBe(true);
    expect(must(state, "V1").locked).toBe(true);
    const had = blood(state, "V1");
    const o = engine.decision()!.options.find((x) => x.id === UNLOCK)!;
    expect(o.label).not.toMatch(/burn/);
    expect(offered(engine, "end") || offered(engine, "pass")).toBe(true);
    pick(engine, UNLOCK);
    expect(must(state, "V1").locked).toBe(false);
    expect(blood(state, "V1")).toBe(had);
    expect(offered(engine, UNLOCK)).toBe(false);
  });

  it("works with no blood on him", () => {
    const { state, engine } = after("vote:caller:for", () => {}, true);
    expect(blood(state, "V1")).toBe(0);
    expect(offered(engine, UNLOCK)).toBe(true);
  });

  it("isn't offered when the referendum failed", () => {
    const { state, engine } = after("vote:N:against");
    expect(events(state, "ReferendumResolved")[0]!.passed).toBe(false);
    expect(must(state, "V1").locked).toBe(true);
    expect(offered(engine, UNLOCK)).toBe(false);
  });

  it("isn't offered for another vampire's political action", () => {
    const { state, engine } = after("vote:caller:for", (s) => {
      must(s, "V1").attached = [];
      asVampire(s, "M", ANTONIO);
      must(s, "M").locked = true;
    });
    expect(events(state, "ReferendumResolved")[0]!.passed).toBe(true);
    expect(offered(engine, "unlock:discard:")).toBe(false);
    expect(must(state, "M").discardPhaseUnlockFree).toBeUndefined();
  });

  it("is gone by the next turn", () => {
    const { state, engine } = after("vote:caller:for");
    expect(must(state, "V1").discardPhaseUnlockFree).toBe(true);
    drive(engine, () => engine.decision()!.seat === "Bob" && state.frames[0]!.kind === "turn" &&
      state.frames[0]!.seat === "Bob", ["end"]);
    expect(must(state, "V1").discardPhaseUnlockFree).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Covincraft
// ---------------------------------------------------------------------------

describe("Covincraft (100437): 1 less bleed, or 4 votes", () => {
  const kiasyd = (minion = "M", who = "Bob") => (s: GameState): void => {
    must(s, minion).clan = "Kiasyd";
    give(s, who, COVIN);
  };

  it("reduces a bleed against you by 1, at no cost", () => {
    const { state, engine } = board(kiasyd());
    pick(engine, "bleed:V1");
    drive(engine, can(engine, `play:${COVIN}`));
    expect(ids(engine).filter((o) => o.startsWith(`play:${COVIN}`))).toHaveLength(1);
    pick(engine, `play:${COVIN}`);
    drive(engine, settled(state));
    expect(seat(state, "Bob").pool).toBe(10);
    expect(blood(state, "M")).toBe(7);
  });

  it("gives that Kiasyd 4 votes in a referendum", () => {
    const { state, engine } = called(kiasyd());
    drive(engine, can(engine, `play:${COVIN}`));
    expect(offered(engine, "vote:M:")).toBe(false);
    pick(engine, `play:${COVIN}`);
    drive(engine, can(engine, "vote:M:against"));
    pick(engine, "vote:M:against");
    expect(ref(state).votes.find((v) => v.minion === "M")).toMatchObject({ count: 4, inFavor: false });
  });

  /** Was it ever offered, from this decision to the end of the action? */
  const ever = (g: { state: GameState; engine: VtesEngine }): boolean => {
    let seen = false;
    drive(g.engine, () => {
      seen ||= offered(g.engine, `play:${COVIN}`);
      return settled(g.state)();
    });
    return seen;
  };
  const bleeding = (tweak: (s: GameState) => void) => {
    const g = board(tweak);
    pick(g.engine, "bleed:V1");
    return g;
  };

  it("isn't offered to a vampire of another clan, or a locked one", () => {
    expect(ever(bleeding(kiasyd()))).toBe(true);
    expect(ever(bleeding((s) => give(s, "Bob", COVIN)))).toBe(false);
    expect(ever(called((s) => give(s, "Bob", COVIN)))).toBe(false);
    expect(ever(bleeding((s) => { kiasyd()(s); must(s, "M").locked = true; }))).toBe(false);
  });

  it("isn't offered to the acting Methuselah, or on a bleed against someone else", () => {
    expect(ever(called(kiasyd("V1", "Alice")))).toBe(false);
    expect(ever(bleeding(kiasyd("N", "Carol")))).toBe(false);
  });

  it("can't be used in a referendum that passes automatically [PIB 20150105]", () => {
    const g = board((s) => {
      for (const x of s.seats) x.pool = 30;
      give(s, "Alice", UPRISING);
      kiasyd()(s);
      seat(s, "Alice").autoPassReferendum = { thisTurnOnly: true };
    });
    pick(g.engine, `play:${UPRISING}`);
    expect(ever(g)).toBe(false);
    expect(events(g.state, "ReferendumResolved")[0]).toMatchObject({ passed: true, votesFor: 0 });
  });
});

// ---------------------------------------------------------------------------
// Political Struggle
// ---------------------------------------------------------------------------

describe("Political Struggle (101418): the vampire's votes, if it falls", () => {
  const lasombra = (s: GameState): void => {
    must(s, "V1").clan = "Lasombra";
    give(s, "Alice", STRUGGLE);
  };
  /** V1 has put it on M. */
  const placed = (tweak: (s: GameState) => void = () => {}) => {
    const g = board((s) => {
      lasombra(s);
      must(s, "M").title = "prince";
      tweak(s);
    });
    pick(g.engine, ids(g.engine).find((o) => o.startsWith(`play:${STRUGGLE}`) && o.includes(":M:"))!);
    drive(g.engine, settled(g.state));
    return g;
  };
  const onM = (s: GameState) => must(s, "M").attached.find((p) => p.card.name === STRUGGLE);
  const votesOf = (s: GameState, id: string): number => standingVotes(s, must(s, id));

  it("is a +1 stealth action, directed at the vampire's controller, for a Lasombra only", () => {
    const { state, engine } = board(lasombra);
    pick(engine, ids(engine).find((o) => o.startsWith(`play:${STRUGGLE}`) && o.includes(":M:"))!);
    expect(currentStealth(state, announced(state, engine).actionId)).toBe(1);
    // Directed (p. 25): only Bob may block it.
    let carol = false;
    drive(engine, () => {
      carol ||= engine.decision()!.seat === "Carol" && offered(engine, "block:");
      return settled(state)();
    });
    expect(carol).toBe(false);
    expect(onM(state)).toMatchObject({ controller: "Alice", chosen: "V1" });
    expect(offered(board((s) => give(s, "Alice", STRUGGLE)).engine, `play:${STRUGGLE}`)).toBe(false);
  });

  it("names another Methuselah's ready vampires, and no one else", () => {
    const { engine } = board((s) => {
      lasombra(s);
      seat(s, "Alice").minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2", clan: null });
      seat(s, "Bob").minions.push(makeAlly("A1", "Bob", 2));
      must(s, "W").inTorpor = true;
    });
    const targets = engine.decision()!.options.flatMap((o) =>
      o.kind === "playCard" && o.name === STRUGGLE ? [o.params["target"]] : [],
    );
    expect(targets.sort()).toEqual(["M", "N"]);
  });

  it("burns if the vampire isn't ready any more when it resolves", () => {
    const { state, engine } = board(lasombra);
    pick(engine, ids(engine).find((o) => o.startsWith(`play:${STRUGGLE}`) && o.includes(":M:"))!);
    must(state, "M").inTorpor = true;
    drive(engine, settled(state));
    expect(state.seats.flatMap((s) => s.minions).flatMap((m) => m.attached).some((p) => p.card.name === STRUGGLE)).toBe(
      false,
    );
    expect(seat(state, "Alice").ashHeap?.some((c) => c.name === STRUGGLE)).toBe(true);
  });

  it("lets the acting vampire, and no other, enter combat with it at +1 stealth", () => {
    const { state, engine } = placed((s) => {
      seat(s, "Alice").minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2" });
    });
    const rushes = (): string[] => ids(engine).filter((o) => o.startsWith(`act:${STRUGGLE}:`));
    expect(must(state, "V1").locked).toBe(true);
    expect(rushes()).toEqual([]);
    must(state, "V1").locked = false;
    drive(engine, () => engine.decision()!.seat === "Alice");
    pick(engine, rushes()[0]!);
    const af = announced(state, engine);
    expect(af.acting).toBe("V1");
    expect(currentStealth(state, af.actionId)).toBe(1);
    drive(engine, () => state.frames.some((f) => f.kind === "combat"));
    expect(state.frames.find((f) => f.kind === "combat")).toMatchObject({ acting: "V1", opposing: "M" });
  });

  it("gives V1 a prince's 2 votes when it goes to torpor in the rush's combat", () => {
    const { state, engine } = placed((s) => (must(s, "M").blood = 0));
    Object.assign(must(state, "V1"), { locked: false, strength: 3 });
    pick(engine, `act:${STRUGGLE}:`);
    drive(engine, settled(state));
    expect(must(state, "M").inTorpor).toBe(true);
    expect(onM(state)).toBeUndefined();
    expect(seat(state, "Alice").ashHeap?.some((c) => c.name === STRUGGLE)).toBe(true);
    expect(events(state, "VotesGained")).toMatchObject([{ minion: "V1", amount: 2, source: STRUGGLE }]);
    expect(votesOf(state, "V1")).toBe(2);
    expect(narrate(events(state, "VotesGained")[0]!, state)?.text).toMatch(/gains 2 votes from Political Struggle/);
  });

  it("pays however the vampire is burned [LSJ 19990119], and the votes can be cast", () => {
    const { state, engine } = placed((s) => {
      for (const x of s.seats) x.pool = 30;
      give(s, "Alice", UPRISING);
    });
    engine.burnMinion("M");
    expect(findMinion(state, "M")).toBeNull();
    must(state, "V1").locked = false;
    pick(engine, `play:${UPRISING}`);
    drive(engine, polling(state));
    expect(vampireVotes(state, ref(state), must(state, "V1")).votes).toBe(2);
    drive(engine, can(engine, "vote:V1:for"));
    pick(engine, "vote:V1:for");
    expect(ref(state).votes.find((v) => v.minion === "V1")).toMatchObject({ count: 2, inFavor: true });
  });

  /** The X that M is worth, as it burns. */
  const worth = (tweak: (s: GameState) => void): number => {
    const { state, engine } = placed(tweak);
    expect(onM(state)).toBeDefined();
    engine.burnMinion("M");
    return events(state, "VotesGained").reduce((n, e) => n + e.amount, 0);
  };

  it("counts votes from cards, and votes that it won before [ANK 20211009]", () => {
    expect(worth((s) => card(s, "M", { votes: 2 }))).toBe(4);
    expect(worth((s) => (must(s, "M").votesGained = 3))).toBe(5);
  });

  it("counts no ballots [LSJ 20041025], and no conditional or one-referendum votes", () => {
    expect(worth((s) => (must(s, "M").title = "priscus"))).toBe(0);
    expect(worth((s) => card(s, "M", { ballots: 1, conditional: [{ votes: 1 }] }))).toBe(2);
    expect(worth((s) => card(s, "M", { votesWhenCalling: { amount: 1 } }))).toBe(2);
    // A contested title isn't the vampire's to use (p. 17).
    expect(worth((s) => (must(s, "M").title = null))).toBe(0);
  });

  it("pays nothing if the acting vampire is gone, or for another vampire", () => {
    const { state, engine } = placed();
    engine.burnMinion("W");
    expect(onM(state)).toBeDefined();
    engine.burnMinion("V1");
    engine.burnMinion("M");
    expect(events(state, "VotesGained")).toHaveLength(0);
  });

  it("still pays an acting vampire who is in torpor, and each copy pays", () => {
    const { state, engine } = placed();
    must(state, "V1").inTorpor = true;
    const second = attach(state, "M", "two", STRUGGLE, { controller: "Alice" });
    second.chosen = "V1";
    engine.sendToTorpor("M");
    expect(onM(state)).toBeUndefined();
    expect(votesOf(state, "V1")).toBe(4);
  });
});
