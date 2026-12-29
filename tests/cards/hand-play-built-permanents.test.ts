/**
 * Built cards that stay in play, played by hand
 * (docs/hand-play-built-cards-design.md §5, step 4 of §11): one scenario for
 * each family, then limits and contests across both versions (§6), cards
 * leaving play and changing hands, the switch going off, and replays. The
 * loop over every such card is in `hand-play-built-registry.test.ts`.
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay, TurnFrame, VtesEngine } from "../../src/engine/index.ts";
import {
  HAND_PLAY_OFF,
  HAND_PLAY_ON,
  currentBleed,
  currentIntercept,
  disciplinesOf,
  effectiveTitle,
} from "../../src/engine/index.ts";
import { testRegistry } from "../engine/fixtures.ts";
import type { PlayOption, Walk } from "./by-hand-fixture.ts";
import { builtOf, byHandOf, engineOf, fork, reach, step, stepUntil, tableFor, walkTo, walksOf, whereIs, windowOf } from "./by-hand-fixture.ts";

type Fix = (s: GameState) => void;
const minion = (s: GameState, id: string): MinionState => s.seats.flatMap((x) => x.minions).find((m) => m.id === id)!;
const seatOf = (s: GameState, id: string) => s.seats.find((x) => x.id === id)!;
const change = (id: string, over: Partial<MinionState>): Fix => (s) => void Object.assign(minion(s, id), over);
const all = (...fixes: Fix[]): Fix => (s) => fixes.forEach((f) => f(s));
const ids = (e: VtesEngine): string[] => (e.decision()?.options ?? []).map((o) => o.id);

/** The card in play, wherever it is. */
function entry(s: GameState, id = "X"): PermanentInPlay {
  const found = s.seats
    .flatMap((x) => [...x.permanents, ...x.minions.flatMap((m) => m.attached)])
    .find((p) => p.card.id === id);
  if (!found) throw new Error(`${id} isn't in play: ${whereIs(s, id).join(", ") || "nowhere"}`);
  return found;
}

/** The game when `name` is first offered by hand, with `fix` made to the
 *  table on top of the walk's own. */
function offered(name: string, fix: Fix = () => {}): VtesEngine {
  for (const w of walksOf(name)) {
    const engine = walkTo(name, { ...w, fix: all(w.fix ?? (() => {}), fix) }, (dp) => byHandOf(dp, name).length > 0);
    if (engine) return fork(engine);
  }
  throw new Error(`no walk offers ${name}`);
}

/** Choose the first by-hand option that `pick` takes. */
function play(engine: VtesEngine, name: string, pick: (o: PlayOption) => boolean = () => true, of = byHandOf): void {
  const o = of(engine.decision(), name).find(pick);
  if (!o) throw new Error(`${name} isn't offered: ${ids(engine).join(", ")}`);
  engine.choose(o.id);
}

/** Choose each pattern as it's offered, and pass until then. */
function go(engine: VtesEngine, ...wants: RegExp[]): void {
  for (const want of wants) {
    if (!stepUntil(engine, () => ids(engine).some((x) => want.test(x)))) throw new Error(`never offered ${want}: ${ids(engine).join(", ")}`);
    engine.choose(ids(engine).find((x) => want.test(x))!);
  }
}

/** Pass until nothing but the turn is left. No question is left unanswered. */
function settle(engine: VtesEngine): void {
  expect(stepUntil(engine, () => engine.decision() !== null && engine.state.frames.length === 1), ids(engine).join(", ")).toBe(true);
}

const tool = (engine: VtesEngine, end: string): void => go(engine, new RegExp(`:hand:${end.replace("+", "\\+")}$`));

/** The same table in `seat`'s turn, at the start of `phase`, with everybody
 *  unlocked. */
function turnOf(engine: VtesEngine, seat: string, phase: TurnFrame["phase"], fix: Fix = () => {}): VtesEngine {
  const state = structuredClone(engine.state);
  const turn = state.frames[0]!;
  if (turn.kind !== "turn" || state.frames.length > 1) throw new Error("not between plays");
  const before = phase === "unlock";
  Object.assign(turn, {
    seat,
    phase,
    turnNumber: turn.turnNumber + 1,
    unlockAbilitiesDone: !before,
    unlockOthersDone: [],
    masterActionsLeft: phase === "master" ? 1 : 0,
    discardActionsLeft: phase === "discard" ? 1 : 0,
  });
  for (const m of state.seats.flatMap((s) => s.minions)) Object.assign(m, { locked: false, cannotActThisTurn: false, playedSinceUnlock: [] });
  fix(state);
  return engineOf(state);
}

/** `name` played by hand and in play, with nothing else open. */
function inPlay(name: string, fix?: Fix, pick?: (o: PlayOption) => boolean): VtesEngine {
  const engine = offered(name, fix);
  play(engine, name, pick);
  settle(engine);
  return engine;
}

describe("each family enters play by hand, and then runs as built", () => {
  it("an ally: Raven Spy's cousin with abilities, Carlton Van Wyk", () => {
    const engine = offered("Carlton Van Wyk");
    const pool = seatOf(engine.state, "Alice").pool;
    play(engine, "Carlton Van Wyk", (o) => o.minion === "A1");
    // It isn't in play until the action succeeds.
    expect(whereIs(engine.state, "X")).toEqual([]);
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["minion Alice"]);
    const cost = pool - seatOf(engine.state, "Alice").pool;
    expect(cost).toBeGreaterThan(0);
    expect(minion(engine.state, "X")).toMatchObject({ kind: "ally", blood: 2, bleedAmount: 0, strength: 0 });
    // Recruited this turn, so it can't act (p. 22).
    expect(ids(engine).filter((x) => x.includes(":X"))).toEqual([]);
    expect(engine.state.eventLog.filter((e) => e.type === "HandToolUsed")).toEqual([]);

    // "He can strike: 1R damage. Once each combat, he can strike: dodge."
    const later = turnOf(engine, "Alice", "minion", (s) => void seatOf(s, "Alice").hand.push({ id: "R", name: "Bum's Rush" }));
    go(later, /^play:Bum's Rush:\w+:X:B1:/, /^pass$/);
    expect(stepUntil(later, () => ids(later).some((x) => x.startsWith("strike:")))).toBe(true);
    expect(later.decision()!.seat).toBe("Alice");
    expect(ids(later).filter((x) => /ranged|dodge|Carlton/i.test(x)).length).toBeGreaterThan(1);
  });

  it("an ally that asks as it's played: War Ghoul burns the ally chosen", () => {
    const engine = offered("War Ghoul");
    expect(byHandOf(engine.decision(), "War Ghoul").map((o) => o.params["burn"])).toContain("AA");
    play(engine, "War Ghoul", (o) => o.params["burn"] === "AA");
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["minion Alice"]);
    expect(minion(engine.state, "AA")).toBeUndefined();
  });

  it("equipment: .44 Magnum is a weapon in the next combat", () => {
    const engine = inPlay(".44 Magnum", undefined, (o) => o.minion === "A1");
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    expect(entry(engine.state).tags).toEqual(["weapon", "gun", "equipment"]);
    const rush = turnOf(engine, "Alice", "minion", (s) => void seatOf(s, "Alice").hand.push({ id: "R", name: "Bum's Rush" }));
    go(rush, /^play:Bum's Rush:\w+:A1:B1:/);
    expect(stepUntil(rush, () => ids(rush).some((x) => x.startsWith("strike:")))).toBe(true);
    const blood = minion(rush.state, "B1").blood;
    go(rush, /^ability:\.44 Magnum:X:strike$/, /^strike:hand/);
    settle(rush);
    expect(minion(rush.state, "B1").blood).toBe(blood - 2);
  });

  it("a retainer: Raven Spy at the level it was played", () => {
    for (const [level, life] of [["basic", 1], ["superior", 2]] as const) {
      const engine = inPlay("Raven Spy", undefined, (o) => o.minion === "A1" && o.mode === level);
      expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
      expect(entry(engine.state).life).toBe(life);
      // "The employer gets +1 intercept", on another's action.
      const bled = turnOf(engine, "Carol", "minion");
      go(bled, /^hunt:C1/);
      const af = bled.state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no action");
      expect(currentIntercept(bled.state, af.actionId, "A1")).toBe(1);
      expect(currentIntercept(bled.state, af.actionId, "A2")).toBe(0);
    }
  });

  it("an event: Hunger Moon takes the hunter's blood", () => {
    const engine = inPlay("Hunger Moon");
    expect(whereIs(engine.state, "X")).toEqual(["seat Alice"]);
    expect(entry(engine.state).tags).toContain("event");
    // Room for the blood that it hunts, which the card then takes. The walk
    // gave Bob a Hunger Moon of his own, which would take another.
    const hunt = turnOf(engine, "Bob", "minion", all(change("B1", { blood: 3 }), (s) => void (seatOf(s, "Bob").permanents = [])));
    go(hunt, /^hunt:B1/);
    settle(hunt);
    expect(minion(hunt.state, "B1").blood).toBe(3);
    expect(entry(hunt.state).counters).toBe(1);
  });

  it("a location: The Rack asks for its vampire, and feeds that one", () => {
    const engine = offered("The Rack");
    play(engine, "The Rack");
    go(engine, /^choice:The Rack:X:chooseVampire:A2$/);
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["seat Alice"]);
    expect(entry(engine.state).chosen).toBe("A2");
    const unlock = turnOf(engine, "Alice", "unlock");
    const uses = ids(unlock).filter((x) => x.startsWith("ability:The Rack:"));
    expect(uses.length).toBe(1);
    const blood = minion(unlock.state, "A2").blood;
    unlock.choose(uses[0]!);
    expect(minion(unlock.state, "A2").blood).toBe(blood + 2);
  });

  it("a master on a minion: Celerity asks nothing by hand that it doesn't as built", () => {
    const lower: Fix = change("A1", { disciplines: { cel: "basic" } });
    const engine = offered("Celerity", lower);
    // "Cannot be put on a vampire with superior Celerity": A2 has it.
    expect(byHandOf(engine.decision(), "Celerity").map((o) => o.params["target"])).toEqual(["A1"]);
    play(engine, "Celerity");
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    expect(disciplinesOf(minion(engine.state, "A1"))["cel"]).toBe("superior");
  });

  it("a master with no spec: Blood Doll moves blood in the master phase", () => {
    const engine = inPlay("Blood Doll", undefined, (o) => o.params["target"] === "A1");
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    const next = turnOf(engine, "Alice", "master");
    expect(ids(next).filter((x) => x.startsWith("ability:Blood Doll:X")).length).toBeGreaterThan(0);
  });

  it("a trophy: it waits unawarded, with nothing but its tags", () => {
    const engine = inPlay("Trophy: Revered");
    expect(whereIs(engine.state, "X")).toEqual(["seat Alice"]);
    expect(entry(engine.state).statics).toEqual({});
    expect(entry(engine.state).tags).toContain("trophy");
    go(turnOf(engine, "Alice", "minion"), /^bleed:A1/);
  });

  it("an action that attaches, and leaves blood to move: Blooding", () => {
    const engine = offered("Blooding", change("A1", { blood: 3 }));
    play(engine, "Blooding", (o) => o.minion === "A1");
    expect(stepUntil(engine, () => windowOf(engine, "Blooding") !== null)).toBe(true);
    // The card is in play already, and the blood hasn't moved.
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    expect(entry(engine.state).tags).toContain("blackHand");
    expect(minion(engine.state, "A1").blood).toBe(3);
    tool(engine, "blood:A1:+1");
    tool(engine, "done");
    settle(engine);
    expect(minion(engine.state, "A1").blood).toBe(4);
    // "A vampire can have only one Blooding."
    const again = turnOf(engine, "Alice", "minion", (s) => void seatOf(s, "Alice").hand.push({ id: "X2", name: "Blooding" }));
    expect(new Set([...builtOf(again.decision(), "Blooding"), ...byHandOf(again.decision(), "Blooding")].map((o) => o.minion))).toEqual(new Set(["A2"]));
  });

  it("an action that is blocked never enters play", () => {
    const engine = offered("Constant Revolution");
    play(engine, "Constant Revolution", (o) => o.minion === "A1");
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["seat Alice"]);

    // Bob's vampire has the intercept to stop her.
    const blocked = offered("Constant Revolution", (s) => {
      minion(s, "B1").attached.push({ card: { id: "spy", name: "Raven Spy" }, locked: false, usedThisPhase: false, statics: { intercept: 5 }, tags: [] });
    });
    play(blocked, "Constant Revolution", (o) => o.minion === "A1");
    go(blocked, /^block:B1/);
    for (let i = 0; i < 60 && blocked.state.frames.length > 1; i++) {
      if (!step(blocked)) blocked.choose(ids(blocked)[0]!);
    }
    expect(whereIs(blocked.state, "X")).toEqual(["ashHeap Alice"]);
  });

  it("a card on the target of an action that its player finishes: Shadow Twin", () => {
    const engine = offered("Shadow Twin");
    const mine = byHandOf(engine.decision(), "Shadow Twin").filter((o) => o.minion === "A1");
    expect(new Set(mine.map((o) => o.params["target"]))).toContain("B1");
    const blood = minion(engine.state, "B1").blood;
    play(engine, "Shadow Twin", (o) => o.minion === "A1" && o.mode === "superior" && o.params["target"] === "B1");
    expect(stepUntil(engine, () => windowOf(engine, "Shadow Twin") !== null)).toBe(true);
    expect(whereIs(engine.state, "X")).toEqual(["on B1"]);
    expect(entry(engine.state).statics.stealth).toBe(-1);
    expect(minion(engine.state, "B1").blood).toBe(blood);
  });
});

describe("political actions that stay in play", () => {
  /** The referendum of `name`, called by A1, with Bob voting it down if
   *  `down` is true. */
  function call(name: string, down: boolean, fix?: Fix): VtesEngine {
    const engine = offered(name, fix);
    play(engine, name, (o) => o.minion === "A1");
    for (let i = 0; i < 200 && engine.state.frames.length > 1; i++) {
      const against = down ? ids(engine).find((x) => /^vote:.*:against$/.test(x)) : undefined;
      const terms = ids(engine).find((x) => x.startsWith("terms:"));
      if (against ?? terms) engine.choose((against ?? terms)!);
      else if (!step(engine)) engine.choose(ids(engine)[0]!);
    }
    return engine;
  }

  it("Crusade: Atlanta puts itself, and the title, on the vampire that called it", () => {
    const engine = call("Crusade: Atlanta", false);
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    expect(entry(engine.state).tags).toContain("title");
    expect(engine.state.eventLog.filter((e) => e.type === "TitleGranted")).toMatchObject([{ minion: "A1", title: "archbishop" }]);
    expect(effectiveTitle(minion(engine.state, "A1"))).toBe("archbishop");
  });

  it("Anathema asks for its vampire: the terms are the built ones", () => {
    const askedOf = (of: typeof byHandOf): VtesEngine => {
      const engine = offered("Anathema");
      play(engine, "Anathema", (o) => o.minion === "A1", of);
      expect(stepUntil(engine, () => ids(engine).some((x) => x.startsWith("terms:")))).toBe(true);
      return engine;
    };
    const engine = askedOf(byHandOf);
    expect(ids(engine)).toEqual(ids(askedOf(builtOf)));
    const terms = ids(engine).find((x) => x.startsWith("terms:") && x.includes("B1"))!;
    engine.choose(terms);
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["on B1"]);
  });

  it.each(["Crusade: Atlanta", "Anathema", "Warrant", "Year of Fortune"])("%s that fails is burned, and nothing enters play", (name) => {
    // Anathema requires a prince or a justicar.
    const engine = call(name, true, name === "Anathema" ? undefined : change("A1", { title: null, ...(name === "Crusade: Atlanta" ? { sect: "sabbat" as const } : {}) }));
    const e = engine.state.eventLog.find((x) => x.type === "ReferendumResolved");
    expect(e).toMatchObject({ passed: false });
    expect(whereIs(engine.state, "X")).toEqual(["ashHeap Alice"]);
    expect(engine.state.eventLog.map((x) => x.type)).not.toContain("PermanentEnteredPlay");
    expect(engine.state.eventLog.map((x) => x.type)).not.toContain("TitleGranted");
  });
});

describe("cards that enter play by what happens next", () => {
  it("Monomancy: the vampire that ends the combat gets the card", () => {
    const engine = offered("Monomancy");
    play(engine, "Monomancy", (o) => o.minion === "A1" && o.params["target"] === "B1");
    go(engine, /^endcombat:Monomancy:/);
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["on B1"]);
    expect(entry(engine.state).statics.bleed).toBe(-1);
    expect(entry(engine.state).controller).toBe("Alice");
  });

  it("Dogged Pursuit [ANI]: on the vampire that didn't block, and not on one that did", () => {
    const chase = (stealth: number): VtesEngine => {
      const engine = offered("Dogged Pursuit", (s) => {
        minion(s, "B1").locked = true;
        minion(s, "A1").attached.push({ card: { id: "st", name: "Raven Spy" }, locked: false, usedThisPhase: false, statics: { stealth }, tags: [] });
      });
      play(engine, "Dogged Pursuit", (o) => o.minion === "B1" && o.mode === "superior");
      for (let i = 0; i < 80 && engine.state.frames.length > 1; i++) if (!step(engine)) engine.choose(ids(engine)[0]!);
      return engine;
    };
    const missed = chase(3);
    expect(whereIs(missed.state, "X")).toContain("on B1");
    expect(entry(missed.state).tags).toContain("did-not-block");
    const caught = chase(0);
    expect(whereIs(caught.state, "X")).toEqual(["ashHeap Bob"]);
  });

  it.each(["Darksight", "Melange"])("%s at superior: the intercept is a tool, and the card goes on the minion that's blocked", (name) => {
    const answer = (level: string, block: boolean): VtesEngine => {
      const engine = offered(name);
      play(engine, name, (o) => o.minion === "B1" && o.mode === level);
      expect(stepUntil(engine, () => windowOf(engine, name) !== null)).toBe(true);
      const af = engine.state.frames.find((f) => f.kind === "action")!;
      if (af.kind !== "action") throw new Error("no action");
      expect(currentIntercept(engine.state, af.actionId, "B1")).toBe(0);
      tool(engine, "done");
      if (block) go(engine, /^block:B1/);
      for (let i = 0; i < 80 && engine.state.frames.length > 1; i++) if (!step(engine)) engine.choose(ids(engine)[0]!);
      return engine;
    };
    const on = (e: VtesEngine): boolean => e.state.eventLog.some((x) => x.type === "PermanentEnteredPlay" && x.cardId === "X");
    expect(on(answer("superior", true))).toBe(true);
    expect(on(answer("superior", false))).toBe(false);
    expect(on(answer("basic", true))).toBe(false);
  });

  it("Shattered Mirror: the card is on the actor, and its player locks the vampire and ends the action", () => {
    const engine = offered("Shattered Mirror");
    play(engine, "Shattered Mirror", (o) => o.minion === "B1" && o.mode === "basic");
    expect(stepUntil(engine, () => windowOf(engine, "Shattered Mirror") !== null)).toBe(true);
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    expect(minion(engine.state, "B1").locked).toBe(false);
    expect(engine.state.frames.some((f) => f.kind === "action")).toBe(true);
    tool(engine, "lock:B1");
    tool(engine, "endaction");
    tool(engine, "done");
    settle(engine);
    expect(engine.state.eventLog.map((e) => e.type)).not.toContain("CombatBegan");
    expect(minion(engine.state, "B1").locked).toBe(true);
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
  });

  it("King's Rising: the pool is its player's to gain, and then the card works by itself", () => {
    const engine = offered("King's Rising", (s) => void (seatOf(s, "Alice").pool = 4));
    play(engine, "King's Rising");
    expect(stepUntil(engine, () => windowOf(engine, "King's Rising") !== null)).toBe(true);
    expect(whereIs(engine.state, "X")).toEqual(["seat Alice"]);
    expect(seatOf(engine.state, "Alice").pool).toBe(4);
    for (let i = 0; i < 3; i++) tool(engine, "pool:Alice:+1");
    tool(engine, "done");
    settle(engine);
    expect(seatOf(engine.state, "Alice").pool).toBe(7);
    // "If you control the Edge during your unlock phase, burn this card."
    const start = (edge: string | null) => {
      const e = turnOf(engine, "Alice", "unlock", (s) => {
        s.edge = edge;
        const turn = s.frames[0] as TurnFrame;
        Object.assign(turn, { unlockDone: false, edgeDone: false, unlockAbilitiesDone: false });
      });
      stepUntil(e, () => (e.state.frames[0] as TurnFrame).phase !== "unlock");
      return whereIs(e.state, "X");
    };
    expect(start("Alice")).toEqual(["ashHeap Alice"]);
    expect(start(null)).toEqual(["seat Alice"]);
  });
});

describe("Vox Senis, which has another way to be played", () => {
  const NAME = "Vox Senis";
  const POLL: Walk = { holder: "Bob", start: "play:Ancient Influence:", also: "Ancient Influence" };

  it("into play by hand, with an ID that isn't its built one's", () => {
    const engine = reach(NAME);
    const [built] = builtOf(engine.decision(), NAME);
    const [hand] = byHandOf(engine.decision(), NAME);
    expect(built!.id).toBe("play:Vox Senis:-:X");
    expect(hand!.id).toBe("play:Vox Senis:-:X:hand-play");
    engine.choose(hand!.id);
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["seat Alice"]);
  });

  it("and its built play in a referendum stays a built one while the switch is on", () => {
    const engine = walkTo(NAME, POLL, (dp) => builtOf(dp, NAME).length > 0)!;
    const [vote] = builtOf(engine.decision(), NAME);
    expect(vote!.id).toBe("play:Vox Senis:-:hand:X");
    // The by-hand play beside it has its own ID and variant.
    expect(byHandOf(engine.decision(), NAME).map((o) => [o.id, o.params["variant"]])).toEqual([["play:Vox Senis:-:hand:X:hand-play-hand", "hand-play-hand"]]);
    engine.choose(vote!.id);
    expect(stepUntil(engine, () => ids(engine).some((x) => x.startsWith("vote:card:X") || x.includes("X:for")))).toBe(true);
    expect(engine.state.eventLog.find((e) => e.type === "CardPlayed" && e.cardId === "X")).not.toHaveProperty("byHand");
    // An out-of-turn master, which is what the variant tells the engine.
    expect(seatOf(engine.state, "Bob").outOfTurnMasterUsed).toBe(true);
  });
});

describe("§6: both versions share the card's limits", () => {
  const versions = (e: VtesEngine, name: string): string[] => [
    ...(builtOf(e.decision(), name).length > 0 ? ["built"] : []),
    ...(byHandOf(e.decision(), name).length > 0 ? ["byHand"] : []),
  ];

  it.each([
    ["byHand", "built"],
    ["built", "byHand"],
  ])("a unique location: a %s copy is contested by a %s one", (first, second) => {
    const of = (v: string) => (v === "built" ? builtOf : byHandOf);
    const engine = offered("The Rack");
    play(engine, "The Rack", () => true, of(first));
    go(engine, /^choice:The Rack:X:chooseVampire:A1$/);
    settle(engine);
    // Your own second copy is refused, whichever way (p. 17).
    const more = (s: GameState): void => s.seats.forEach((x) => x.hand.push({ id: `${x.id}2`, name: "The Rack" }));
    expect(versions(turnOf(engine, "Alice", "master", more), "The Rack")).toEqual([]);
    // Bob's contests hers.
    const bob = turnOf(engine, "Bob", "master", more);
    expect(versions(bob, "The Rack")).toEqual(["built", "byHand"]);
    play(bob, "The Rack", () => true, of(second));
    go(bob, /^choice:The Rack:Bob2:chooseVampire:B1$/);
    settle(bob);
    expect(whereIs(bob.state, "X")).toEqual(["contested Alice"]);
    expect(whereIs(bob.state, "Bob2")).toEqual(["contested Bob"]);
  });

  it("a unique ally: a by-hand copy contests a built one", () => {
    const engine = offered("Carlton Van Wyk");
    play(engine, "Carlton Van Wyk", () => true, builtOf);
    settle(engine);
    const bob = turnOf(engine, "Bob", "minion", (s) => void seatOf(s, "Bob").hand.push({ id: "X2", name: "Carlton Van Wyk" }));
    play(bob, "Carlton Van Wyk", (o) => o.minion === "B1");
    settle(bob);
    expect(bob.state.eventLog.filter((e) => e.type === "ContestBegan").map((e) => e.type === "ContestBegan" && e.seat).sort()).toEqual(["Alice", "Bob"]);
  });

  it.each([
    ["Hunger Moon", "discard"],
    ["Open War", "minion"],
    ["Festivo dello Estinto", "master"],
  ] as const)("once each game: %s, even after it has left play", (name, phase) => {
    for (const of of [builtOf, byHandOf]) {
      const engine = offered(name);
      play(engine, name, () => true, of);
      stepUntil(engine, () => engine.state.frames.length === 1);
      for (const seat of ["Alice", "Bob"]) {
        const later = turnOf(engine, seat, phase, (s) => {
          for (const x of s.seats) {
            x.permanents = x.permanents.filter((p) => p.card.id !== "X");
            x.hand.push({ id: `${x.id}2`, name });
          }
        });
        expect(versions(later, name), `${name}, ${seat}`).toEqual([]);
      }
      // The control: another table, where nobody has played it.
      expect(versions(offered(name), name)).toEqual(["built", "byHand"]);
    }
  });

  it("one for each Methuselah: Communal Haven: Temple", () => {
    const engine = inPlay("Communal Haven: Temple");
    const more = (s: GameState): void => s.seats.forEach((x) => x.hand.push({ id: `${x.id}2`, name: "Communal Haven: Temple" }));
    expect(versions(turnOf(engine, "Alice", "master", more), "Communal Haven: Temple")).toEqual([]);
    expect(versions(turnOf(engine, "Bob", "master", more), "Communal Haven: Temple")).toEqual(["built", "byHand"]);
  });

  it("one for each vampire: an archetype played by hand bars every other", () => {
    const engine = inPlay("Rebel", undefined, (o) => o.params["target"] === "A1");
    const next = turnOf(engine, "Alice", "master", (s) => void seatOf(s, "Alice").hand.push({ id: "X2", name: "Dabbler" }));
    for (const of of [builtOf, byHandOf]) expect(of(next.decision(), "Dabbler").map((o) => o.params["target"])).toEqual(["A2"]);
  });

  it.each([
    ["Sudden Reversal", "The Rack"],
    ["Direct Intervention", "Constant Revolution"],
  ])("%s cancels %s played by hand, and it never enters play", (cancel, name) => {
    const engine = offered(name, (s) => void seatOf(s, "Bob").hand.push({ id: "NO", name: cancel }));
    play(engine, name);
    go(engine, new RegExp(`^play:${cancel}:`));
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["ashHeap Alice"]);
    expect(engine.state.eventLog.filter((e) => e.type === "PermanentEnteredPlay")).toEqual([]);
  });
});

describe("after it enters", () => {
  it("there's no by-hand button on it (§12, question 2)", () => {
    for (const name of ["The Rack", "Blood Doll", ".44 Magnum", "Hunger Moon", "Carlton Van Wyk"]) {
      const engine = offered(name);
      play(engine, name);
      stepUntil(engine, () => ids(engine).some((x) => x.startsWith("choice:")) || engine.state.frames.length === 1);
      if (engine.state.frames.length > 1) engine.choose(ids(engine)[0]!);
      settle(engine);
      for (const phase of ["unlock", "master", "minion", "discard"] as const) {
        const e = turnOf(engine, "Alice", phase);
        expect(ids(e).filter((x) => x.includes("X") && /:hand/.test(x)), `${name}, ${phase}`).toEqual([]);
      }
    }
  });

  it("a location is stolen, and asks its new controller", () => {
    const engine = offered("The Rack");
    play(engine, "The Rack");
    go(engine, /^choice:The Rack:X:chooseVampire:A1$/);
    settle(engine);
    const bob = turnOf(engine, "Bob", "minion");
    go(bob, /^act:The Rack:X:.*B1/, /^choice:The Rack:X:chooseVampire:B2$/);
    settle(bob);
    expect(whereIs(bob.state, "X")).toEqual(["seat Bob"]);
    expect(entry(bob.state).chosen).toBe("B2");
    // It's Bob's now, in his unlock phase and not in hers.
    const use = (seat: string) => ids(turnOf(bob, seat, "unlock")).filter((x) => x.startsWith("ability:The Rack:"));
    expect(use("Bob")).toHaveLength(1);
    expect(use("Alice")).toEqual([]);
  });

  it("a weapon is stolen in combat", () => {
    const engine = inPlay(".44 Magnum", undefined, (o) => o.minion === "A1");
    const bob = turnOf(engine, "Bob", "minion", (s) => seatOf(s, "Bob").hand.push({ id: "R", name: "Bum's Rush" }, { id: "F", name: "Fast Hands" }));
    go(bob, /^play:Bum's Rush:\w+:B1:A1:/, /^play:Fast Hands:basic:B1:/);
    for (let i = 0; i < 80 && bob.state.frames.length > 1; i++) if (!step(bob)) bob.choose(ids(bob).find((x) => x === "strike:hand") ?? ids(bob)[0]!);
    expect(whereIs(bob.state, "X")).toEqual(["on B1"]);
  });

  it("an ally changes controllers, with what it can do", () => {
    const engine = inPlay("Carlton Van Wyk");
    const bob = turnOf(engine, "Bob", "minion", (s) => void seatOf(s, "Bob").hand.push({ id: "E", name: "Entrancement" }));
    go(bob, /^play:Entrancement:superior:B1:.*X/);
    settle(bob);
    expect(whereIs(bob.state, "X")).toEqual(["minion Bob"]);
    expect(minion(bob.state, "X").controller).toBe("Bob");
  });

  it("a location is burned, and goes to its owner's ash heap once", () => {
    const engine = inPlay("The Barrens");
    const bob = turnOf(engine, "Bob", "minion", (s) => void seatOf(s, "Bob").hand.push({ id: "F", name: "Arson" }));
    play(bob, "Arson", (o) => o.minion === "B1", builtOf);
    settle(bob);
    expect(whereIs(bob.state, "X")).toEqual(["ashHeap Alice"]);
  });

  it("a bearer that's burned takes the card with it", () => {
    const engine = inPlay("Blood Doll", undefined, (o) => o.params["target"] === "A1");
    engine.burnMinion("A1");
    expect(whereIs(engine.state, "X")).toEqual(["ashHeap Alice"]);
  });
});

describe("§7: the switch goes off", () => {
  it("in the middle of an action: the card still enters play, once", () => {
    for (const name of [".44 Magnum", "Carlton Van Wyk", "Raven Spy", "Blooding", "Crusade: Atlanta"]) {
      const engine = offered(name);
      play(engine, name, (o) => o.minion === "A1");
      expect(stepUntil(engine, () => engine.state.frames.some((f) => f.kind === "action"))).toBe(true);
      engine.choose(HAND_PLAY_OFF);
      stepUntil(engine, () => windowOf(engine, name) !== null || engine.state.frames.length === 1);
      if (windowOf(engine, name)) tool(engine, "done");
      settle(engine);
      expect(whereIs(engine.state, "X"), name).toHaveLength(1);
      expect(whereIs(engine.state, "X")[0], name).toMatch(/^(on A1|minion Alice)$/);
      expect(engine.state.eventLog.filter((e) => e.type === "PermanentEnteredPlay" && e.cardId === "X").length, name).toBeLessThanOrEqual(1);
    }
  });

  it("while its question is open: The Rack's vampire is still chosen", () => {
    const engine = offered("The Rack");
    play(engine, "The Rack");
    expect(stepUntil(engine, () => ids(engine).some((x) => x.startsWith("choice:The Rack:")))).toBe(true);
    engine.choose(HAND_PLAY_OFF);
    go(engine, /^choice:The Rack:X:chooseVampire:A2$/);
    settle(engine);
    expect(entry(engine.state).chosen).toBe("A2");
  });

  it("and the card in play works the same, off or on", () => {
    const engine = offered("The Rack");
    play(engine, "The Rack");
    go(engine, /^choice:The Rack:X:chooseVampire:A1$/);
    settle(engine);
    engine.choose(HAND_PLAY_OFF);
    const off = turnOf(engine, "Alice", "unlock");
    engine.choose(HAND_PLAY_ON);
    const on = turnOf(engine, "Alice", "unlock");
    expect(ids(off)).toEqual(ids(on));
    expect(ids(off).some((x) => x.startsWith("ability:The Rack:X"))).toBe(true);
    expect(byHandOf(turnOf(engine, "Alice", "master", (s) => void (s.handPlayBuilt = { on: false })).decision())).toEqual([]);
  });

  it("a second bleed counts Tier of Souls, whichever way it came", () => {
    // "+1 bleed against your prey" is the card's own, from play.
    const engine = offered("Tier of Souls");
    play(engine, "Tier of Souls", (o) => o.minion === "A1" && o.mode === "superior");
    expect(stepUntil(engine, () => windowOf(engine, "Tier of Souls") !== null)).toBe(true);
    engine.choose(HAND_PLAY_OFF);
    tool(engine, "done");
    settle(engine);
    const bleed = turnOf(engine, "Alice", "minion");
    go(bleed, /^bleed:A1/);
    const af = bleed.state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    expect(currentBleed(bleed.state, af)).toBe(2);
  });
});

describe("saves, replays, and undo", () => {
  const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

  /** Alice's master phase, with a location, an equipment card, a retainer,
   *  and an action that attaches in hand, and the switch not used yet. */
  function start(): GameState {
    const state = tableFor("Blooding", "Alice", null);
    seatOf(state, "Alice").hand.push(
      { id: "rack", name: "The Rack" },
      { id: "gun", name: ".44 Magnum" },
      { id: "raven", name: "Raven Spy" },
    );
    const turn = state.frames[0] as TurnFrame;
    turn.phase = "master";
    turn.masterActionsLeft = 1;
    return state;
  }

  it("a game with permanents played by hand replays to the same state, from any step", () => {
    const engine = engineOf(start());
    engine.choose(HAND_PLAY_ON);
    // What an undo gives back is a prefix of the log, so keep the state at
    // each step. The next decision is asked for first, as a table does.
    const states: unknown[] = [];
    const keep = (): void => {
      engine.decision();
      states[engine.state.commandLog.length] = plain(engine.state);
    };
    const pick = (want: RegExp): void => {
      for (let i = 0; i < 100; i++) {
        keep();
        const id = ids(engine).find((x) => want.test(x));
        engine.choose(id ?? (ids(engine).includes("pass") ? "pass" : ids(engine)[0]!));
        if (id) return;
      }
      throw new Error(`never offered ${want}`);
    };
    pick(/^play:The Rack:.*:hand$/);
    pick(/^choice:The Rack:rack:chooseVampire:A1$/);
    pick(/^play:Blooding:.*A1.*:hand/);
    pick(/:hand:blood:A1:\+1$/);
    pick(/:hand:done$/);
    pick(/^play:\.44 Magnum:.*A2.*:hand/);
    engine.choose(HAND_PLAY_OFF);
    for (let i = 0; i < 12; i++) {
      keep();
      engine.choose(ids(engine).find((x) => x === "pass") ?? ids(engine).find((x) => x.startsWith("end")) ?? ids(engine)[0]!);
    }
    keep();
    expect(whereIs(engine.state, "rack")).toEqual(["seat Alice"]);
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    expect(whereIs(engine.state, "gun")).toEqual(["on A2"]);

    const log = engine.state.commandLog.map((c) => c.option);
    const again = engineOf(start());
    let compared = 0;
    for (const [i, option] of log.entries()) {
      if (states[i]) {
        again.decision();
        expect(plain(again.state), `after ${i} commands`).toEqual(states[i]);
        // A game can also go on from a saved state.
        expect(engineOf(structuredClone(again.state)).decision()?.options.map((o) => o.id)).toEqual(ids(again));
        compared++;
      }
      again.choose(option);
    }
    again.decision();
    expect(plain(again.state)).toEqual(states[log.length]);
    expect(compared).toBeGreaterThan(20);
  });

  it("a table that never used the switch isn't offered any of them, and its state has no trace of it", () => {
    const engine = engineOf(start());
    expect(engine.registry).toBe(testRegistry);
    for (let i = 0; i < 30 && engine.decision(); i++) {
      expect(byHandOf(engine.decision())).toEqual([]);
      const own = engine.decision()!.options.find((o) => o.kind === "playCard");
      engine.choose((own ?? engine.decision()!.options.find((o) => o.id === "pass") ?? engine.decision()!.options[0]!).id);
    }
    expect(engine.state.handPlayBuilt).toBeUndefined();
    expect(JSON.stringify(engine.state)).not.toMatch(/byHand/);
  });
});

// The built play of each used to lose or double the card, which a by-hand
// play would have shared. Each way of playing it leaves the card in one place.
describe("a card that its own effect puts in play, or burns", () => {
  const WAYS = [["built", builtOf], ["by hand", byHandOf]] as const;
  const playOf = (name: string, fix: Fix, pick: (o: PlayOption) => boolean, way: typeof builtOf): VtesEngine => {
    const state = tableFor(name, "Alice");
    fix(state);
    const engine = engineOf(state);
    expect(stepUntil(engine, () => way(engine.decision(), name).some(pick)), name).toBe(true);
    play(engine, name, pick, way);
    return engine;
  };

  for (const [label, way] of WAYS) {
    it(`Puppet Master and Slaughtering the Herd, ${label}: on the vampire, and not in the ash heap`, () => {
      for (const [name, on] of [["Puppet Master", "B1"], ["Slaughtering the Herd", "C1"]] as const) {
        const engine = playOf(name, change(on, { capacity: 3, blood: 3 }), (o) => o.mode === "superior" && o.params["target"] === on, way);
        settle(engine);
        expect(whereIs(engine.state, "X"), name).toEqual([`on ${on}`]);
      }
    });

    it(`Pillars Fall, ${label}: in its player's ash heap if they decline, and on the vampire if they don't`, () => {
      for (const [answer, where] of [["no", "ashHeap Alice"], ["yes", "on A1"]] as const) {
        const engine = playOf("Pillars Fall", change("B1", { blood: 0 }), (o) => o.minion === "A1" && o.params["target"] === "B1", way);
        go(engine, /^strike:hand/, /^strike:hand/, new RegExp(`^choice:Pillars Fall:X:attachOutcome:${answer}$`));
        settle(engine);
        expect(whereIs(engine.state, "X"), answer).toEqual([where]);
      }
    });

    it(`a Justicar's title, ${label}: in the caller's ash heap if its vampire has left play`, () => {
      const engine = playOf("Brujah Justicar", change("B2", { clan: "Brujah", title: null, sect: "camarilla" }), (o) => o.minion === "A1", way);
      go(engine, /^terms:B2$/);
      engine.burnMinion("B2");
      settle(engine);
      expect(whereIs(engine.state, "X")).toEqual(["ashHeap Alice"]);
    });
  }
});
