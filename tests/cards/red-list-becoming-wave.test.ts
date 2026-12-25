/**
 * Bundle J, wave J2 (docs/red-list-design.md §1, §8): becoming Red List
 * (p. 41). Red List (101574), Trumped-Up Charges (102042), Big Game (100159),
 * Echo (200399), and Rebirth (101565), and the marked rush, which is the
 * engine's own action now, whatever makes the minion Red List.
 *
 * In every fixture it is Alice's turn; her prey is Bob (W and M), and Carol
 * (N) is Bob's prey. V1 and M have capacity 8, and W and N have 5.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, HandVampireDef, LegalOption, TurnFrame } from "../../src/engine/index.ts";
import { VtesEngine, deckGatedIndex, isRedList } from "../../src/engine/index.ts";
import { EVENT_SIGHT } from "../../src/engine/wire.ts";
import { loggedOption } from "../../src/ui/history.ts";
import { makeAlly, makeMinion, runTrace, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock, strikeTime, taken,
} from "./block-combat.ts";

type Tweak = (s: GameState) => void;
const ENKIDU = "Enkidu, The Noah (G4)";
const ALEXIS = "Alexis Sorokin (G4)";
const ECHO = "Echo (G4)";

const turnOf = (s: GameState): TurnFrame => {
  const tf = s.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  return tf;
};
const action = (s: GameState) => {
  const f = s.frames.find((x) => x.kind === "action");
  return f?.kind === "action" ? f : undefined;
};
const referendum = (s: GameState) => {
  const f = [...s.frames].reverse().find((x) => x.kind === "referendum");
  return f?.kind === "referendum" ? f : undefined;
};
/** Back at Alice's minion phase, with nothing underway. */
const idle = (s: GameState) => (): boolean => s.frames.length === 1;
const rushes = (engine: VtesEngine): string[] => ids(engine).filter((o) => o.startsWith("redlist:rush:"));
const prince: Partial<GameState["seats"][number]["minions"][number]> = { sect: "camarilla", title: "prince" };
/** What the bot at Alice's seat would answer now. */
const bot = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(state, dp.seat));
};

// ---------------------------------------------------------------------------
// Red List
// ---------------------------------------------------------------------------

describe("Red List (101574)", () => {
  const CARD = "play:Red List:basic:V1:";
  const list = (tweak: Tweak = () => {}): ReturnType<typeof board> =>
    board((s) => {
      Object.assign(must(s, "V1"), prince);
      give(s, "Alice", "Red List");
      tweak(s);
    });
  const targets = (engine: VtesEngine): string[] =>
    ids(engine).filter((o) => o.startsWith("play:Red List:")).map((o) => o.split(":")[4]!).sort();

  it("offers a ready ally or a ready younger vampire, any Methuselah's, and nothing else", () => {
    const { engine } = list((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      // An ally has no capacity to be younger by.
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 9), makeMinion("T", "Bob", { inTorpor: true }));
      seat(s, "Carol").minions.push(makeMinion("R", "Carol", { redList: true }));
    });
    // Not V1 itself, M (as old as V1), T (in torpor), or R (Red List already).
    expect(targets(engine)).toEqual(["AL", "N", "V2", "W"]);
  });

  it.each<[string, Tweak]>([
    ["an untitled vampire", (s) => (must(s, "V1").title = null)],
    ["a vampire whose title is dormant", (s) => (must(s, "V1").sect = "anarch")],
    ["a Red List vampire", (s) => (must(s, "V1").redList = true)],
    ["a vampire in torpor", (s) => (must(s, "V1").inTorpor = true)],
  ])("NEGATIVE: isn't offered to %s", (_, tweak) => {
    expect(targets(list().engine)).toEqual(["N", "W"]);
    expect(targets(list(tweak).engine)).toEqual([]);
  });

  it("makes the chosen minion Red List for good, in torpor too, and leaves no card on it", () => {
    const { state, engine } = list();
    pick(engine, `${CARD}W`);
    drive(engine, () => action(state) !== undefined);
    expect(action(state)).toMatchObject({ directed: true, target: "Bob", targetMinion: "W" });
    drive(engine, idle(state));
    expect(events(state, "RedListGained")).toEqual([{ type: "RedListGained", minion: "W" }]);
    expect(events(state, "CombatBegan")).toEqual([]);
    expect(must(state, "W").attached).toEqual([]);
    expect(isRedList(must(state, "W"))).toBe(true);
    expect(isRedList(must(state, "M"))).toBe(false);
    must(state, "W").inTorpor = true;
    expect(isRedList(must(state, "W"))).toBe(true);
    // Everyone can see it, as they see the action.
    expect(EVENT_SIGHT.RedListGained).toBe("public");
  });

  it("the chosen minion can't attempt to block, and another can; blocked, nothing changes", () => {
    const { state, engine } = list();
    pick(engine, `${CARD}W`);
    drive(engine, can(engine, "block:"));
    expect(ids(engine).filter((o) => o.startsWith("block:"))).toEqual(["block:M"]);
    drive(engine, idle(state), ["block:M"]);
    expect(isRedList(must(state, "W"))).toBe(false);
  });

  it("the mark, the rush, and the trophy see the gained trait; the card of that name doesn't answer for the trophy", () => {
    const { state, engine } = list((s) => {
      must(s, "W").redList = true;
      give(s, "Alice", "Trophy: Retainers");
      Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1 });
    });
    drive(engine, can(engine, "redlist:mark:"));
    expect(ids(engine).filter((o) => o.startsWith("redlist:mark:"))).toEqual(["redlist:mark:W"]);
    pick(engine, "redlist:mark:W");
    drive(engine, can(engine, "redlist:rush:"));
    pick(engine, "redlist:rush:V1:W");
    drive(engine, () => combat(state) !== undefined);
    engine.burnMinion("W");
    // Both the award and the card in Alice's hand are called "Red List".
    expect(ids(engine)).toEqual(["choice:Red List:V1:trophyAward:Alice-h1", "choice:Red List:V1:trophyAward:none"]);
    pick(engine, "choice:Red List:V1:trophyAward:Alice-h1");
    expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["Alice-h1"]);
    expect(seat(state, "Alice").hand.map((c) => c.id)).toContain("Alice-h0");
    drive(engine, idle(state));
    must(state, "V1").locked = false;
    // N is the only younger vampire left.
    expect(targets(engine)).toEqual(["N"]);
  });

  it("the trait goes with the minion to another Methuselah", () => {
    const { state, engine } = board((s) => {
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2, { redList: true }));
      must(s, "V1").disciplines = { pre: "superior" };
      give(s, "Alice", "Entrancement");
    });
    pick(engine, "play:Entrancement:superior:V1:AL");
    drive(engine, idle(state));
    expect(must(state, "AL").controller).toBe("Alice");
    expect(isRedList(must(state, "AL"))).toBe(true);
  });

  it("the trait stays through a merge", () => {
    const [base, adv] = ["Jeremy MacNeil (G3)", "Jeremy MacNeil (G3 ADV)"];
    const { state, engine } = board((s) => {
      Object.assign(turnOf(s), { phase: "influence", transfersLeft: 4, turnNumber: 5 });
      seat(s, "Alice").pool = 20;
      Object.assign(must(s, "V1"), { name: base, clan: "Brujah", capacity: 7, blood: 7, redList: true });
      const card = makeMinion("adv", "Alice", { name: adv, clan: "Brujah", sect: "independent", capacity: 8, blood: 0 });
      seat(s, "Alice").uncontrolled.push({ card, counters: 0 });
    });
    runTrace(engine, [["Alice", "inf:merge:adv"]]);
    expect(must(state, "V1").name).toBe(adv);
    expect(isRedList(must(state, "V1"))).toBe(true);
  });

  it("a bot takes a rival's minion that it can beat first, and never its own", () => {
    const { state, engine } = list((s) => {
      must(s, "V1").strength = 4;
      must(s, "W").blood = 1;
      must(s, "N").blood = 1;
      seat(s, "Alice").minions = [must(s, "V1"), makeMinion("V2", "Alice", { locked: true })];
      must(s, "V1").bledThisTurn = true;
    });
    const dp = engine.decision()!;
    const view = viewFor(state, "Alice");
    const agent = new HeuristicAgent({ seed: 4 });
    const score = (id: string): number => agent.score(dp.options.find((o) => o.id.startsWith(id))!, dp, view);
    expect(score(`${CARD}W`)).toBeGreaterThan(score(`${CARD}N`));
    expect(score(`${CARD}W`)).toBeGreaterThan(score("end"));
    expect(score(`${CARD}V2`)).toBeLessThan(-100);
  });
});

// ---------------------------------------------------------------------------
// The marked rush, in one place
// ---------------------------------------------------------------------------

describe("the rush into a marked Red List minion (p. 41)", () => {
  const HAND = "Hand Red List";
  const handDef = {
    id: 999102, name: HAND, capacity: 5, clan: "Malkavian", sect: "camarilla", disciplines: {},
    group: "5", redList: true, title: null, text: "Red List.",
  } as unknown as HandVampireDef;
  /** Alice has V1 and V2, and `marks` are marked. */
  const hunted = (marks: string[], tweak: Tweak): { state: GameState; engine: VtesEngine } => {
    const { state } = board((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"), makeAlly("AL", "Alice", 2));
      turnOf(s).redListMarked = marks;
      tweak(s);
    });
    state.handPlay = { cards: {}, vampires: { [String(handDef.id)]: handDef } };
    const reg = registryFor(state, testRegistry);
    if (state.seats.some((s) => s.minions.some((m) => m.name === HAND))) {
      const w = must(state, "W");
      const entry = reg[HAND]!.cryptEntry!();
      w.attached.push({
        card: { id: "W", name: HAND }, controller: "Bob", owner: "Bob",
        locked: false, usedThisPhase: false, statics: entry.statics, tags: entry.tags,
      });
    }
    return { state, engine: new VtesEngine(state, reg) };
  };
  const byHand: Tweak = (s) => (must(s, "W").name = HAND);
  const charged: Tweak = (s) => void attach(s, "W", "tc", "Trumped-Up Charges", { controller: "Alice" });

  it.each<[string, Tweak]>([
    ["Enkidu", (s) => asVampire(s, "W", ENKIDU)],
    ["Alexis Sorokin", (s) => asVampire(s, "W", ALEXIS)],
    ["a vampire played by hand", byHand],
    ["a vampire that the Red List card chose", (s) => (must(s, "W").redList = true)],
    ["a vampire with Trumped-Up Charges", charged],
    ["Enkidu with Trumped-Up Charges, and chosen by Red List", (s) => {
      asVampire(s, "W", ENKIDU);
      must(s, "W").redList = true;
      charged(s);
    }],
    ["a vampire played by hand with Trumped-Up Charges", (s) => {
      byHand(s);
      charged(s);
    }],
  ])("%s: once for each of Alice's vampires, not her ally", (_, tweak) => {
    expect(rushes(hunted(["W"], tweak).engine)).toEqual(["redlist:rush:V1:W", "redlist:rush:V2:W"]);
    // Nor by any card of its own, which offered it before.
    expect(ids(hunted(["W"], tweak).engine).filter((o) => o.startsWith("act:"))).toEqual([]);
    // Unmarked, nobody has it.
    expect(rushes(hunted([], tweak).engine)).toEqual([]);
  });

  it("each vampire gets one a turn, across every marked minion", () => {
    const { state, engine } = hunted(["W", "N"], (s) => {
      charged(s);
      must(s, "W").redList = true;
      must(s, "N").redList = true;
    });
    expect(rushes(engine)).toEqual(["redlist:rush:V1:W", "redlist:rush:V1:N", "redlist:rush:V2:W", "redlist:rush:V2:N"]);
    pick(engine, "redlist:rush:V1:W");
    expect(events(state, "StealthModified")).toMatchObject([{ delta: 1, source: "Red List" }]);
    drive(engine, () => combat(state) !== undefined);
    expect(combat(state)).toMatchObject({ acting: "V1", opposing: "W" });
    expect(blood(state, "V1")).toBe(6);
    drive(engine, idle(state));
    Object.assign(must(state, "V1"), { locked: false, inTorpor: false });
    Object.assign(must(state, "W"), { inTorpor: false });
    expect(rushes(engine)).toEqual(["redlist:rush:V2:W", "redlist:rush:V2:N"]);
  });

  it.each<[string, Tweak]>([
    ["a minion in torpor", (s) => (must(s, "W").inTorpor = true)],
    ["a minion that Alice controls now", (s) => {
      const w = must(s, "W");
      seat(s, "Bob").minions = seat(s, "Bob").minions.filter((m) => m !== w);
      w.controller = "Alice";
      seat(s, "Alice").minions.push(w);
    }],
    ["a minion with Secure Haven", (s) => void attach(s, "W", "sh", "Secure Haven", { controller: "Bob" })],
    ["a minion that is no longer Red List", (s) => delete must(s, "W").redList],
  ])("NEGATIVE: not at %s", (_, tweak) => {
    expect(rushes(hunted(["W"], (s) => { must(s, "W").redList = true; tweak(s); }).engine)).toEqual([]);
  });

  it("fizzles when the minion stops being Red List before it resolves", () => {
    const { state, engine } = hunted(["W"], (s) => (must(s, "W").redList = true));
    pick(engine, "redlist:rush:V1:W");
    delete must(state, "W").redList;
    drive(engine, idle(state));
    expect(events(state, "CombatBegan")).toEqual([]);
    expect(blood(state, "V1")).toBe(6);
  });

  it("canceled, the same vampire can take it again (The Kiss of Ra) [LSJ 20090220]", () => {
    const { state, engine } = hunted(["W"], (s) => {
      must(s, "W").redList = true;
      must(s, "V1").disciplines = { for: "basic" };
      attach(s, "M", "eyes", "Zip Gun", { statics: { intercept: 1 } });
      give(s, "Alice", "The Kiss of Ra");
    });
    pick(engine, "redlist:rush:V1:W");
    expect(turnOf(state).redListActed).toEqual(["V1"]);
    drive(engine, idle(state), ["block:M", "play:The Kiss of Ra"]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
    must(state, "V1").locked = false;
    expect(rushes(engine)).toContain("redlist:rush:V1:W");
  });

  it("a game saved when the rush was the vampire's own card's still replays", () => {
    const { engine } = hunted(["W"], (s) => asVampire(s, "W", ENKIDU));
    expect(loggedOption(engine, `act:${ENKIDU}:W:rush:V1:W`)).toBe("redlist:rush:V1:W");
    // What was never offered isn't invented, and another card's rush is left.
    expect(loggedOption(engine, `act:${ENKIDU}:W:rush:AL:W`)).toBe(`act:${ENKIDU}:W:rush:AL:W`);
    expect(loggedOption(engine, "act:Scourge:sc:rush:V1:N")).toBe("act:Scourge:sc:rush:V1:N");
  });
});

// ---------------------------------------------------------------------------
// Trumped-Up Charges
// ---------------------------------------------------------------------------

describe("Trumped-Up Charges (102042)", () => {
  const charge = (tweak: Tweak = () => {}): ReturnType<typeof board> =>
    board((s) => {
      Object.assign(must(s, "V1"), prince);
      give(s, "Alice", "Trumped-Up Charges");
      tweak(s);
    });
  /** The referendum is called: at its terms. */
  const called = (tweak: Tweak = () => {}): ReturnType<typeof board> => {
    const r = charge(tweak);
    pick(r.engine, "play:Trumped-Up Charges");
    drive(r.engine, can(r.engine, "terms:"));
    return r;
  };
  const GRANT = "vote:grant:Alice-h0";
  const voter = (state: GameState, engine: VtesEngine): string | undefined => {
    let who: string | undefined;
    drive(engine, () => {
      if (offered(engine, GRANT)) who = engine.decision()!.seat;
      return who !== undefined || referendum(state)?.step !== "polling";
    });
    return who;
  };

  it("names any ready minion that isn't Red List: an ally, one of Alice's, or one Secure Haven protects", () => {
    const { engine } = called((s) => {
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2), makeMinion("T", "Bob", { inTorpor: true }));
      seat(s, "Carol").minions.push(makeMinion("R", "Carol", { redList: true }));
      // Terms aren't targeting [ANK 20221019-3].
      attach(s, "W", "sh", "Secure Haven", { controller: "Bob" });
    });
    expect(ids(engine).sort()).toEqual(["terms:AL", "terms:M", "terms:N", "terms:V1", "terms:W"]);
  });

  it.each<[string, Tweak]>([
    ["an untitled vampire", (s) => (must(s, "V1").title = null)],
    ["a Red List vampire", (s) => (must(s, "V1").redList = true)],
  ])("NEGATIVE: isn't offered to %s", (_, tweak) => {
    expect(offered(charge().engine, "play:Trumped-Up Charges")).toBe(true);
    expect(offered(charge(tweak).engine, "play:Trumped-Up Charges")).toBe(false);
  });

  it("gives the chosen minion's controller 2 votes for each Red List minion, in torpor too, and not for the chosen one", () => {
    const { state, engine } = called((s) => {
      seat(s, "Alice").minions.push(makeMinion("R1", "Alice", { redList: true }));
      seat(s, "Carol").minions.push(makeMinion("R2", "Carol", { redList: true, inTorpor: true }));
    });
    expect(referendum(state)!.voteGrants).toEqual({});
    pick(engine, "terms:W");
    expect(referendum(state)!.voteGrants).toEqual({
      "Alice-h0": { seat: "Bob", name: "Trumped-Up Charges", any: 4, for: 0, against: 0 },
    });
    expect(voter(state, engine)).toBe("Bob");
    // They beat the prince's 2, so the referendum fails and the card burns.
    pick(engine, `${GRANT}:against`);
    drive(engine, idle(state), ["vote:V1:for"]);
    expect(events(state, "ReferendumResolved")).toMatchObject([{ passed: false }]);
    expect(isRedList(must(state, "W"))).toBe(false);
    expect(must(state, "W").attached).toEqual([]);
  });

  it("NEGATIVE: no votes with no Red List minion in play", () => {
    const { state, engine } = called();
    pick(engine, "terms:W");
    expect(referendum(state)!.voteGrants).toEqual({});
    expect(voter(state, engine)).toBeUndefined();
  });

  /** W has the card, and Alice's V1 is a prince who is asked now. */
  function charged(tweak: Tweak = () => {}): ReturnType<typeof board> {
    const { state, engine } = called(tweak);
    pick(engine, "terms:W");
    drive(engine, idle(state), ["vote:V1:for"]);
    must(state, "V1").locked = false;
    must(state, "V1").calledPoliticalThisTurn = false;
    return { state, engine };
  }

  it("passed, it goes on the minion, which is Red List from then on, under Alice's control", () => {
    const { state } = charged();
    expect(must(state, "W").attached).toMatchObject([{ card: { name: "Trumped-Up Charges" }, controller: "Alice" }]);
    expect(isRedList(must(state, "W"))).toBe(true);
    expect(must(state, "W").redList).toBeUndefined();
  });

  it("any titled vampire can call a referendum to burn it, at +1 stealth; burned, the minion isn't Red List", () => {
    const BURN = "act:Trumped-Up Charges:Alice-h0:";
    const { state, engine } = charged((s) => seat(s, "Alice").minions.push(makeMinion("V2", "Alice")));
    const calls = ids(engine).filter((o) => o.startsWith(BURN));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("V1");
    pick(engine, calls[0]!);
    drive(engine, () => action(state) !== undefined);
    expect(action(state)).toMatchObject({ political: true, directed: false });
    expect(events(state, "StealthModified").at(-1)).toMatchObject({ delta: 1 });
    // Its own referendum gives nobody votes: Bob has no Red List votes in it.
    drive(engine, () => referendum(state)?.step === "polling");
    expect(referendum(state)!.voteGrants).toEqual({});
    drive(engine, idle(state), ["vote:V1:for"]);
    expect(must(state, "W").attached).toEqual([]);
    expect(isRedList(must(state, "W"))).toBe(false);
    // NEGATIVE: an untitled V1 can't.
    const none = charged();
    must(none.state, "V1").title = null;
    expect(offered(none.engine, BURN)).toBe(false);
  });

  it("burns if the minion is no longer Red List", () => {
    // No built card takes the trait away, so the entry's own tag is removed.
    const { state, engine } = charged();
    must(state, "W").attached[0]!.tags = [];
    pick(engine, "bleed:V1");
    drive(engine, idle(state));
    expect(must(state, "W").attached).toEqual([]);
    expect(events(state, "PermanentBurned")).toMatchObject([{ cardId: "Alice-h0" }]);
  });

  it("a bot names its prey's minion, never its own, and burns the card only off its own", () => {
    const { state, engine } = called((s) => {
      must(s, "V1").strength = 3;
      must(s, "W").blood = 1;
    });
    expect(bot(state, engine)).toBe("terms:W");
    const score = (r: ReturnType<typeof board>, prefix: string): number => {
      const dp = r.engine.decision()!;
      const o = dp.options.find((x: LegalOption) => x.id.startsWith(prefix));
      if (!o) throw new Error(`no ${prefix}`);
      return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(r.state, "Alice"));
    };
    const BURN = "act:Trumped-Up Charges:";
    expect(score(charged(), BURN)).toBeLessThan(-100);
    const own = board((s) => {
      Object.assign(must(s, "V1"), prince);
      attach(s, "V1", "tc", "Trumped-Up Charges", { controller: "Bob" });
    });
    expect(score(own, BURN)).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Big Game
// ---------------------------------------------------------------------------

describe("Big Game (100159)", () => {
  const game = (redList: boolean, tweak: Tweak = () => {}): ReturnType<typeof board> =>
    board((s) => {
      if (redList) must(s, "M").redList = true;
      give(s, "Alice", "Big Game");
      stock(s, "Alice", 3);
      tweak(s);
    });
  const start = (redList: boolean, tweak: Tweak = () => {}): ReturnType<typeof board> => {
    const r = game(redList, tweak);
    pick(r.engine, "play:Big Game:basic:V1:M");
    drive(r.engine, () => combat(r.state) !== undefined);
    return r;
  };

  it("offers only ready minions that another Methuselah controls", () => {
    const { engine } = game(false, (s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { locked: true }));
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 1), makeMinion("T", "Bob", { inTorpor: true }));
    });
    expect(ids(engine).filter((o) => o.startsWith("play:Big Game")).map((o) => o.split(":")[4]).sort()).toEqual(
      ["AL", "M", "N", "W"],
    );
  });

  it("against a Red List minion: one credit, taken as a maneuver, leaves no press; the actor unlocks", () => {
    const { state, engine } = start(true);
    expect(combat(state)!.maneuverOrPress).toEqual({ acting: 1, opposing: 0 });
    drive(engine, can(engine, "maneuver:credit"));
    expect(engine.decision()!.seat).toBe("Alice");
    pick(engine, "maneuver:credit");
    let pressed = false;
    drive(engine, () => {
      pressed ||= offered(engine, "press:");
      return idle(state)();
    });
    expect(pressed).toBe(false);
    expect(must(state, "V1").locked).toBe(false);
  });

  it("…or as a press, once", () => {
    const { state, engine } = start(true);
    drive(engine, can(engine, "press:continue"));
    pick(engine, "press:continue");
    let again = 0;
    drive(engine, () => {
      if (combat(state)?.round === 2 && (offered(engine, "press:") || offered(engine, "maneuver:"))) again += 1;
      return idle(state)();
    });
    expect(events(state, "PressUsed")).toHaveLength(1);
    expect(again).toBe(0);
  });

  it("NEGATIVE: neither the credit nor the unlock against a minion that isn't Red List", () => {
    const { state, engine } = start(false);
    expect(combat(state)!.maneuverOrPress).toBeUndefined();
    drive(engine, idle(state));
    expect(must(state, "V1").locked).toBe(true);
  });

  it("NEGATIVE: neither in the combat that a block starts", () => {
    const { state, engine } = game(true);
    pick(engine, "play:Big Game:basic:V1:M");
    drive(engine, () => combat(state) !== undefined, ["block:W"]);
    expect(combat(state)!.opposing).toBe("W");
    expect(combat(state)!.maneuverOrPress).toBeUndefined();
    drive(engine, idle(state));
    expect(must(state, "V1").locked).toBe(true);
  });

  it("NEGATIVE: an actor who isn't ready at the end doesn't unlock", () => {
    const { state, engine } = start(true, (s) => {
      must(s, "V1").blood = 1;
      must(s, "M").strength = 3;
    });
    drive(engine, idle(state));
    expect(must(state, "V1")).toMatchObject({ inTorpor: true, locked: true });
  });

  it("isn't replaced until the action is over", () => {
    const { state, engine } = start(true);
    expect(seat(state, "Alice").hand).toEqual([]);
    drive(engine, idle(state));
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0"]);
  });

  it("a bot scores it higher on a Red List minion, and never uses it on a friend", () => {
    const score = (redList: boolean): number => {
      const { state, engine } = game(redList);
      const dp = engine.decision()!;
      return new HeuristicAgent({ seed: 4 }).score(
        dp.options.find((o) => o.id.startsWith("play:Big Game:basic:V1:M"))!, dp, viewFor(state, "Alice"),
      );
    };
    expect(score(true)).toBeGreaterThan(score(false));
  });
});

// ---------------------------------------------------------------------------
// Echo
// ---------------------------------------------------------------------------

describe("Echo (200399)", () => {
  const hits = (foe: Tweak): number => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", ECHO);
      foe(s);
    });
    pick(engine, "bleed:V1");
    drive(engine, () => taken(state, "V1").length > 0, ["block:M"]);
    return taken(state, "V1")[0]![0];
  };

  it("hits a Red List minion for 1 more, printed or gained", () => {
    expect(hits((s) => asVampire(s, "V1", ALEXIS))).toBe(2);
    expect(hits((s) => (must(s, "V1").redList = true))).toBe(2);
    expect(hits((s) => void attach(s, "V1", "tc", "Trumped-Up Charges"))).toBe(2);
  });

  it("NEGATIVE: and any other for 1, being Red List himself or not", () => {
    expect(hits(() => {})).toBe(1);
    expect(hits((s) => (must(s, "M").redList = true))).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Rebirth
// ---------------------------------------------------------------------------

describe("Rebirth (101565)", () => {
  const REBIRTH = "play:Rebirth:basic:V1";
  /** V1 is Red List, and Bob's W is in torpor. */
  const feast = (tweak: Tweak = () => {}): ReturnType<typeof board> =>
    board((s) => {
      must(s, "V1").redList = true;
      Object.assign(must(s, "W"), { inTorpor: true, blood: 1 });
      give(s, "Alice", "Rebirth");
      tweak(s);
    });
  const hunt = (s: GameState): boolean => events(s, "ReferendumCalled").length > 0 || referendum(s) !== undefined;
  /** Every window in which Rebirth is offered, until nothing is underway. */
  const windows = (state: GameState, engine: VtesEngine, prefer: string[] = []): string[] => {
    const seen = new Set<string>();
    drive(engine, () => {
      if (offered(engine, "play:Rebirth")) seen.add(engine.decision()!.window);
      return idle(state)();
    }, prefer);
    return [...seen];
  };

  it("is played after the diablerie and before the hunt [ANK 20201228]: no hunt, and the vampire unlocks", () => {
    const { state, engine } = feast();
    pick(engine, "diablerize:V1:W");
    drive(engine, can(engine, REBIRTH));
    expect(engine.decision()!.window).toBe("action.afterDiablerie");
    // W is burned already, and nobody has been asked about a hunt.
    expect(seat(state, "Bob").minions.map((m) => m.id)).toEqual(["M"]);
    expect(hunt(state)).toBe(false);
    expect(must(state, "V1").locked).toBe(true);
    pick(engine, REBIRTH);
    drive(engine, () => {
      expect(hunt(state)).toBe(false);
      return idle(state)();
    });
    expect(must(state, "V1").locked).toBe(false);
    expect(events(state, "ActionResolved")).toMatchObject([{ success: true }]);
  });

  it("not played, the hunt is called after the window, and the vampire stays locked", () => {
    const { state, engine } = feast();
    pick(engine, "diablerize:V1:W");
    drive(engine, () => hunt(state));
    expect(referendum(state)).toMatchObject({ variant: "bloodHunt" });
    drive(engine, idle(state));
    expect(must(state, "V1").locked).toBe(true);
  });

  it("canceled, the hunt is still called", () => {
    const { state, engine } = feast((s) => give(s, "Bob", "Direct Intervention"));
    pick(engine, "diablerize:V1:W");
    drive(engine, () => hunt(state), [REBIRTH, "play:Direct Intervention"]);
    expect(events(state, "CardCanceled")).toMatchObject([{ name: "Rebirth" }]);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("only one each turn for each vampire", () => {
    const { state, engine } = feast((s) => {
      give(s, "Alice", "Rebirth");
      seat(s, "Bob").minions.push(makeMinion("T", "Bob", { inTorpor: true }));
    });
    pick(engine, "diablerize:V1:W");
    drive(engine, can(engine, REBIRTH));
    pick(engine, REBIRTH);
    // The second copy isn't offered in the same window, or after the next.
    expect(windows(state, engine)).toEqual([]);
    expect(must(state, "V1").locked).toBe(false);
    pick(engine, "diablerize:V1:T");
    expect(windows(state, engine)).toEqual([]);
    expect(seat(state, "Bob").minions.map((m) => m.id)).toEqual(["M"]);
  });

  it("NEGATIVE: not by a vampire that isn't Red List, in another action, or when the diablerie is blocked", () => {
    const plain = feast((s) => delete must(s, "V1").redList);
    pick(plain.engine, "diablerize:V1:W");
    expect(windows(plain.state, plain.engine)).toEqual([]);
    const bleed = feast();
    pick(bleed.engine, "bleed:V1");
    expect(windows(bleed.state, bleed.engine)).toEqual([]);
    const blocked = feast();
    pick(blocked.engine, "diablerize:V1:W");
    expect(windows(blocked.state, blocked.engine, ["block:M"])).toEqual([]);
    expect(must(blocked.state, "W").inTorpor).toBe(true);
  });

  it("NEGATIVE: not after a diablerie that is no action's own, as Amaranth's isn't [ANK 20190701]", () => {
    const { state, engine } = feast();
    engine.commitDiablerie("V1", "W");
    expect(referendum(state)).toMatchObject({ variant: "bloodHunt" });
    expect(windows(state, engine)).toEqual([]);
  });

  it("NEGATIVE: not when the victim saves themself, since the diablerie is unsuccessful [LSJ 19970224]", () => {
    const { state, engine } = feast((s) => {
      must(s, "W").disciplines = { vic: "basic" };
      give(s, "Bob", "Reform Body");
    });
    pick(engine, "diablerize:V1:W");
    expect(windows(state, engine, ["play:Reform Body"])).toEqual([]);
    expect(must(state, "W").inTorpor).toBe(true);
    expect(must(state, "V1").locked).toBe(true);
    expect(seat(state, "Alice").hand.map((c) => c.name)).toEqual(["Rebirth"]);
  });

  it("the trophies are still awarded, before Rebirth", () => {
    const { state, engine } = feast((s) => {
      must(s, "W").redList = true;
      give(s, "Alice", "Trophy: Retainers");
    });
    pick(engine, "diablerize:V1:W");
    drive(engine, can(engine, "choice:Red List:V1:trophyAward:"));
    expect(offered(engine, "play:Rebirth")).toBe(false);
    pick(engine, "choice:Red List:V1:trophyAward:Alice-h1");
    drive(engine, can(engine, REBIRTH));
    pick(engine, REBIRTH);
    drive(engine, idle(state));
    expect(must(state, "V1")).toMatchObject({ locked: false });
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual(["Trophy: Retainers"]);
    expect(hunt(state)).toBe(false);
  });

  it("Enkidu takes no equipment from the vampire he diablerizes, and Rebirth still works", () => {
    const { state, engine } = feast((s) => {
      delete must(s, "V1").redList;
      asVampire(s, "V1", ENKIDU);
      attach(s, "W", "gun", "Zip Gun", { tags: ["equipment"] });
    });
    pick(engine, "diablerize:V1:W");
    drive(engine, can(engine, REBIRTH), ["choice:"]);
    pick(engine, REBIRTH);
    drive(engine, idle(state));
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual([ENKIDU]);
    expect(seat(state, "Bob").ashHeap?.map((c) => c.id)).toContain("gun");
    expect(must(state, "V1").locked).toBe(false);
  });

  it("with no hunt due, it still unlocks the vampire", () => {
    const { state, engine } = feast((s) => void attach(s, "V1", "ar", "Archon", { statics: { noBloodHunt: true } }));
    pick(engine, "diablerize:V1:W");
    drive(engine, can(engine, REBIRTH));
    pick(engine, REBIRTH);
    drive(engine, idle(state));
    expect(must(state, "V1").locked).toBe(false);
  });

  it("the window says something about a deck, never a hand: it opens for a copy in the library", () => {
    expect(deckGatedIndex(testRegistry)["action.afterDiablerie"]).toEqual(new Set(["Rebirth"]));
    const opens = (tweak: Tweak): boolean => {
      const { state, engine } = feast((s) => {
        seat(s, "Alice").hand = [];
        tweak(s);
      });
      pick(engine, "diablerize:V1:W");
      let open = false;
      drive(engine, () => {
        open ||= engine.decision()!.window === "action.afterDiablerie";
        return idle(state)();
      });
      return open;
    };
    expect(opens((s) => stock(s, "Alice", 1, "Rebirth"))).toBe(true);
    expect(opens(() => {})).toBe(false);
    // Nobody but the acting Methuselah can play it.
    expect(opens((s) => give(s, "Bob", "Rebirth"))).toBe(false);
  });

  it("a bot plays it", () => {
    const { state, engine } = feast();
    pick(engine, "diablerize:V1:W");
    drive(engine, can(engine, REBIRTH));
    expect(bot(state, engine)).toContain("play:Rebirth");
  });

  it("a game with it replays to the same state", () => {
    const { state, engine } = feast();
    const before = structuredClone(state);
    pick(engine, "diablerize:V1:W");
    drive(engine, idle(state), [REBIRTH]);
    const again = new VtesEngine(before, testRegistry);
    runTrace(again, state.commandLog.map((c) => [c.seat, c.option]));
    expect(JSON.stringify(before.seats)).toBe(JSON.stringify(state.seats));
  });
});
