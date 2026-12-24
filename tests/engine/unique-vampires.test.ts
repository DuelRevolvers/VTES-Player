/**
 * Which cards are the same unique vampire, and what a Methuselah may do
 * with a second copy. docs/anarchs-design.md §8.1
 *
 * p. 17: "all crypt cards represent unique minions. If more than one unique
 * card with the same name is brought into play, that means control of the
 * card is being contested." And: "You cannot control more than one of the
 * same unique card at a time, and you cannot voluntarily contest cards with
 * yourself (if some effect would force you to contest a card with yourself,
 * then you simply burn the incoming copy of the unique card). On the other
 * hand, you may wish to have a second copy handy in case the first is
 * burned."
 *
 * "Cannot bring more than one copy of a unique vampire out, by the rule
 * prohibiting self-contesting." [LSJ 20040722] (Chain of Command)
 *
 * p. 37: "The advanced vampire (merged or not) will contest other copies of
 * the same vampire (advanced or not) in play, as usual."
 */
import { describe, expect, it } from "vitest";
import registry from "../../src/cards/registry.json";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import {
  isSecondCopyFor,
  isVampireNamed,
  redactFor,
  vampireNameOf,
  viewFor,
  VtesEngine,
} from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "./fixtures.ts";

const BASE = "Theo Bell (G2)";
const REPRINT = "Theo Bell (G6)";
const ADVANCED = "Theo Bell (G2 ADV)";

/** Alice's influence phase with 4 transfers and an empty hand. */
function influencePhase(): GameState {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture");
  tf.phase = "influence";
  tf.transfersLeft = 4;
  tf.turnNumber = 5;
  state.seats[0]!.hand = [];
  return state;
}

const vampire = (id: string, seat: string, name: string, over: Partial<MinionState> = {}): MinionState =>
  makeMinion(id, seat, { name, capacity: 4, ...over });

/** A vampire in Alice's uncontrolled region with `counters` on it. */
function waiting(state: GameState, id: string, name: string, counters: number, over: Partial<MinionState> = {}): void {
  state.seats[0]!.uncontrolled.push({ card: vampire(id, "Alice", name, { blood: 0, ...over }), counters });
}

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];
const idsOf = (state: GameState): string[] => ids(new VtesEngine(state, testRegistry));
const inPlay = (state: GameState, seat: number): string[] => state.seats[seat]!.minions.map((m) => m.id);
const contested = (state: GameState, seat: number): string[] =>
  (state.seats[seat]!.contested ?? []).map((c) => c.card.id);

function unlockPhase(state: GameState, seat: string): GameState {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture");
  tf.seat = seat;
  tf.phase = "unlock";
  tf.unlockDone = false;
  tf.edgeDone = false;
  tf.unlockAbilitiesDone = false;
  tf.unlockOthersDone = [];
  delete tf.contestsDone;
  delete tf.contestsHandled;
  return state;
}

describe("vampireNameOf: the printed name", () => {
  it("drops the group and the advanced mark, and nothing else", () => {
    expect([BASE, REPRINT, ADVANCED].map(vampireNameOf)).toEqual(["Theo Bell", "Theo Bell", "Theo Bell"]);
    expect(vampireNameOf("Lodin (Olaf Holte) (G5)")).toBe("Lodin (Olaf Holte)");
    expect(vampireNameOf("Lodin (Olaf Holte)")).toBe("Lodin (Olaf Holte)");
    expect(vampireNameOf("Quentin King III (Prince of Boston) (G3)")).toBe("Quentin King III (Prince of Boston)");
    expect(vampireNameOf("V1")).toBe("V1");
  });

  it("agrees with the printed name of every crypt card in the catalog", () => {
    const crypt = (catalogFile as unknown as CatalogFile).cards.filter((c) => c.kind === "crypt");
    expect(crypt.length).toBeGreaterThan(1000);
    expect(crypt.filter((c) => vampireNameOf(c.name) !== c.printedName).map((c) => c.name)).toEqual([]);
  });

  it("no vampire shares its printed name with a library card, so the two can't collide in a contest", () => {
    const cards = (catalogFile as unknown as CatalogFile).cards;
    const library = new Set(cards.filter((c) => c.kind !== "crypt").map((c) => c.name));
    expect(cards.filter((c) => c.kind === "crypt" && library.has(vampireNameOf(c.name)))).toEqual([]);
  });

  it("answers for a vampire that a card names, in any printing", () => {
    expect(isVampireNamed(vampire("t", "Bob", REPRINT), "Theo Bell")).toBe(true);
    expect(isVampireNamed(vampire("t", "Bob", REPRINT), "Theo")).toBe(false);
    expect(isVampireNamed(makeAlly("a", "Bob", 1, { name: "Theo Bell" }), "Theo Bell")).toBe(false);
  });
});

describe("a second copy of a vampire that you control", () => {
  it("can't be influenced out, though it's full", () => {
    const state = influencePhase();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    waiting(state, "t2", BASE, 4);
    waiting(state, "other", "Jaroslav Pascek (G2)", 4);
    // The control in the same list: another full vampire can come out.
    expect(idsOf(state).filter((i) => i.startsWith("inf:out:"))).toEqual(["inf:out:other"]);
  });

  it("still takes transfers, and gives them back: it's a vampire in your uncontrolled region (p. 36)", () => {
    const state = influencePhase();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    waiting(state, "t2", BASE, 2);
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine)).toEqual(expect.arrayContaining(["inf:add:t2", "inf:take:t2"]));
    runTrace(engine, [["Alice", "inf:add:t2"]]);
    expect(state.seats[0]!.uncontrolled[0]!.counters).toBe(3);
    expect(state.seats[0]!.pool).toBe(9);
  });

  it("counts another printing and the advanced version, in either order", () => {
    for (const [first, second] of [[BASE, REPRINT], [BASE, ADVANCED], [ADVANCED, BASE]] as const) {
      const state = influencePhase();
      state.seats[0]!.minions.push(vampire("t1", "Alice", first));
      waiting(state, "t2", second, 4);
      expect(idsOf(state), `${first}, then ${second}`).not.toContain("inf:out:t2");
      // It stays there, for the merge (p. 37), and takes transfers.
      expect(state.seats[0]!.uncontrolled.map((u) => u.card.id)).toEqual(["t2"]);
    }
  });

  it("counts a first copy in torpor, which is still controlled", () => {
    const state = influencePhase();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE, { inTorpor: true }));
    waiting(state, "t2", BASE, 4);
    expect(idsOf(state)).not.toContain("inf:out:t2");
  });

  it("counts a first copy that's face down in a contest: the second would contest it", () => {
    const state = influencePhase();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    state.seats[1]!.minions.push(vampire("t9", "Bob", BASE));
    waiting(state, "t2", BASE, 4);
    expect(idsOf(state)).not.toContain("inf:out:t2");
    expect(contested(state, 0)).toEqual(["t1"]);
  });

  it("comes out as soon as the first copy is gone", () => {
    const state = influencePhase();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    waiting(state, "t2", BASE, 4);
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine)).not.toContain("inf:out:t2");
    engine.burnMinion("t1");
    const after = new VtesEngine(state, testRegistry);
    expect(ids(after)).toContain("inf:out:t2");
    runTrace(after, [["Alice", "inf:out:t2"]]);
    expect(inPlay(state, 0)).toContain("t2");
  });

  it("is no bar when ANOTHER Methuselah controls the first copy: that one contests", () => {
    const state = influencePhase();
    state.seats[1]!.minions.push(vampire("t9", "Bob", BASE));
    waiting(state, "t2", REPRINT, 4);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "inf:out:t2"]]);
    engine.decision();
    expect([contested(state, 0), contested(state, 1)]).toEqual([["t2"], ["t9"]]);
  });

  it("is no bar for a vampire that isn't unique", () => {
    const state = influencePhase();
    state.seats[0]!.minions.push(vampire("t1", "Alice", "Grotesque (G5)", { nonUnique: true }));
    waiting(state, "t2", "Grotesque (G5)", 4, { nonUnique: true });
    expect(idsOf(state)).toContain("inf:out:t2");
  });

  it("tells the deciding seat on the option, and tells no other seat anything", () => {
    const state = influencePhase();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    waiting(state, "t2", REPRINT, 2);
    waiting(state, "other", "Jaroslav Pascek (G2)", 2);
    const engine = new VtesEngine(state, testRegistry);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    const second = dp.options.flatMap((o) => (o.kind === "transferToVampire" && o.secondCopy ? [o.minion] : []));
    expect(second).toEqual(["t2"]);
    // Neither copy's twin is named to Bob: not in his state, not in his
    // view, and not in the log.
    for (const seen of [redactFor(state, "Bob"), viewFor(state, "Bob"), state.eventLog]) {
      expect(JSON.stringify(seen)).not.toContain("(G6)");
      expect(JSON.stringify(seen)).not.toContain("secondCopy");
    }
    expect(JSON.stringify(viewFor(state, "Alice"))).toContain("(G6)"); // the control
  });
});

describe("cards that move a vampire into play", () => {
  function linked(card: string, counters = 0): PermanentInPlay {
    const h = testRegistry[card]!;
    return {
      card: { id: "g", name: card },
      locked: false,
      usedThisPhase: false,
      statics: { ...(h.permanentStatics ?? {}) },
      tags: [...(h.permanentTags ?? [])],
      controller: "Alice",
      linkedUncontrolled: "t2",
      counters,
    };
  }

  it("Gather doesn't move a second copy out, whichever printing it is", () => {
    const state = influencePhase();
    waiting(state, "t2", REPRINT, 4);
    state.seats[0]!.permanents.push(linked("Gather"));
    expect(idsOf(state)).toContain("ability:Gather:g:graduate:t2"); // the control
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    expect(idsOf(state)).not.toContain("ability:Gather:g:graduate:t2");
  });

  it("Gather: 'would contest a vampire in play' counts another Methuselah's other printing", () => {
    const state = influencePhase();
    waiting(state, "t2", REPRINT, 4);
    state.seats[0]!.permanents.push(linked("Gather"));
    state.seats[1]!.minions.push(vampire("t9", "Bob", BASE));
    expect(idsOf(state)).not.toContain("ability:Gather:g:graduate:t2");
  });

  it("Tomb of Rameses III doesn't ask to move a second copy out", () => {
    const asked = (first: boolean): boolean => {
      const state = influencePhase();
      waiting(state, "t2", BASE, 2);
      state.seats[0]!.permanents.push(linked("Tomb of Rameses III", 2));
      if (first) state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "pass"]]);
      return ids(engine).some((i) => i.includes("graduateAtEnd"));
    };
    expect(asked(false)).toBe(true); // the control
    expect(asked(true)).toBe(false);
  });

  it("Possession, played by hand: not to the ready region, but to the uncontrolled one", () => {
    const cards = (catalogFile as unknown as CatalogFile).cards;
    const read = handCardDef(cards.find((c) => c.name === "Possession")!);
    if (!("def" in read)) throw new Error(read.refused);
    const picks = (level: "basic" | "superior", first: boolean): string[] => {
      const state = threeSeatGame();
      state.handPlay = { cards: { Possession: read.def } };
      const alice = state.seats[0]!;
      Object.assign(alice.minions[0]!, { disciplines: { nec: level }, blood: 4 });
      alice.hand = [{ id: "h1", name: "Possession" }];
      alice.minions.push(vampire("t2", "Alice", BASE, { owner: "Alice" }));
      const engine = new VtesEngine(state, registryFor(state, testRegistry));
      engine.burnMinion("t2");
      if (first) alice.minions.push(vampire("t1", "Alice", REPRINT));
      return ids(engine).filter((o) => o.startsWith(`play:Possession:${level}:`));
    };
    expect(picks("superior", false)).toHaveLength(1);
    expect(picks("superior", true)).toEqual([]);
    expect(picks("basic", true)).toHaveLength(1);
  });

  it("a steal burns the incoming copy, whichever printing it is (p. 17)", () => {
    const state = threeSeatGame();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    const engine = new VtesEngine(state, testRegistry);
    // Put in after the engine's sweep, so that they haven't contested yet.
    state.seats[1]!.minions.push(vampire("t9", "Bob", REPRINT));
    engine.changeMinionControl("t9", "Alice");
    expect(inPlay(state, 0)).toEqual(["V1", "t1"]);
    expect(inPlay(state, 1)).toEqual(["W", "M"]);
    expect(state.eventLog.some((e) => e.type === "MinionBurned" && e.minion === "t9")).toBe(true);
  });

  it("a steal of a different vampire just moves it", () => {
    const state = threeSeatGame();
    state.seats[0]!.minions.push(vampire("t1", "Alice", BASE));
    const engine = new VtesEngine(state, testRegistry);
    engine.changeMinionControl("W", "Alice");
    expect(inPlay(state, 0)).toEqual(["V1", "t1", "W"]);
  });
});

describe("two printings of one vampire contest", () => {
  function twoTheos(mine: string, theirs: string): GameState {
    const state = threeSeatGame();
    state.seats[0]!.minions.push(vampire("t1", "Alice", mine));
    state.seats[1]!.minions.push(vampire("t9", "Bob", theirs));
    return state;
  }

  it("Theo Bell (G2) and Theo Bell (G6) are both in the pool", () => {
    const names = Object.values(registry.entries).map((e) => e.card.name);
    expect(names).toEqual(expect.arrayContaining([BASE, REPRINT]));
  });

  it("both go face down, each logged under its own card's name", () => {
    const state = twoTheos(BASE, REPRINT);
    new VtesEngine(state, testRegistry).decision();
    expect([contested(state, 0), contested(state, 1)]).toEqual([["t1"], ["t9"]]);
    expect(inPlay(state, 0)).toEqual(["V1"]);
    const began = state.eventLog.flatMap((e) => (e.type === "ContestBegan" ? [`${e.seat}: ${e.name}`] : []));
    expect(began).toEqual([`Alice: ${BASE}`, `Bob: ${REPRINT}`]);
  });

  it("the advanced version contests the base one (p. 37)", () => {
    const state = twoTheos(ADVANCED, BASE);
    new VtesEngine(state, testRegistry).decision();
    expect([contested(state, 0), contested(state, 1)]).toEqual([["t1"], ["t9"]]);
  });

  it("a third copy joins the contest as it comes into play", () => {
    const state = twoTheos(BASE, REPRINT);
    const engine = new VtesEngine(state, testRegistry);
    engine.decision();
    state.seats[2]!.minions.push(vampire("t5", "Carol", BASE));
    new VtesEngine(state, testRegistry).decision();
    expect(contested(state, 2)).toEqual(["t5"]);
  });

  it("goes on while both hold one, and ends when one is yielded", () => {
    const state = twoTheos(BASE, REPRINT);
    new VtesEngine(state, testRegistry).decision();
    // Alice is asked: the other printing still contests hers.
    const alice = new VtesEngine(unlockPhase(state, "Alice"), testRegistry);
    runTrace(alice, [["Alice", "choice:contest:t1:contest:pay"]]);
    expect(contested(state, 0)).toEqual(["t1"]);
    const bob = new VtesEngine(unlockPhase(state, "Bob"), testRegistry);
    runTrace(bob, [["Bob", "choice:contest:t9:contest:yield"]]);
    expect(contested(state, 1)).toEqual([]);
    new VtesEngine(unlockPhase(state, "Alice"), testRegistry).decision();
    expect(contested(state, 0)).toEqual([]);
    expect(inPlay(state, 0)).toContain("t1");
  });

  it("two different vampires of one group don't contest", () => {
    const state = twoTheos(BASE, "Gwendolyn (G2)");
    new VtesEngine(state, testRegistry).decision();
    expect([contested(state, 0), contested(state, 1)]).toEqual([[], []]);
  });
});

describe("isSecondCopyFor", () => {
  it("is about vampires: an ally of the same name isn't one", () => {
    const ally = makeAlly("a", "Alice", 1, { name: "Theo Bell" });
    expect(isSecondCopyFor({ minions: [ally] }, vampire("t", "Alice", BASE))).toBe(false);
    expect(isSecondCopyFor({ minions: [vampire("t1", "Alice", REPRINT)] }, vampire("t", "Alice", BASE))).toBe(true);
  });
});
