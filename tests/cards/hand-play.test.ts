/**
 * Any card tables, step 2: one-shot cards played by hand
 * (docs/hand-play-design.md §2, §9.2, built 0.12.32).
 *
 * The engine enforces a hand card's type, cost, Disciplines and
 * requirements as it does a built card's; its EFFECT is the player's, in a
 * hand window of tools. The defs here are made up, so no test changes the
 * day a real card of the same shape is built.
 */
import { describe, expect, it } from "vitest";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth } from "../../src/engine/index.ts";
import { sightOf } from "../../src/engine/wire.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];

function def(
  name: string,
  types: string[],
  modes: Array<Partial<HandMode>>,
  extra: Partial<HandCardDef> = {},
): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: modes.map((m) => ({ level: "basic", disciplines: [], directed: false, bleed: false, ...m })),
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

/** The three-seat game on an Any card table holding `defs`. */
function handGame(...defs: HandCardDef[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

const isWindow = (card: string) => (dp: DecisionPoint): boolean =>
  dp.options.some((o) => o.id.startsWith(`choice:${card}:`) && o.id.includes(":hand:"));

/** Pass every decision until `until` holds. A decision with no Pass fails
 *  the test rather than being answered some other way. */
function passUntil(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 300; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    if (!dp.options.some((o) => o.id === "pass")) {
      throw new Error(`${dp.seat} has no pass in ${dp.window}: ${ids(dp).join(", ")}`);
    }
    engine.choose("pass");
  }
  throw new Error("never reached");
}

/** Pass until the hand window of `card` opens. */
function passToWindow(engine: VtesEngine, card: string): DecisionPoint {
  return passUntil(engine, isWindow(card));
}

/** Pass the card's as-played window (p. 7) until its action is announced,
 *  and return the action frame. */
function announced(engine: VtesEngine): Extract<GameState["frames"][number], { kind: "action" }> {
  passUntil(engine, () => engine.state.frames.some((f) => f.kind === "action"));
  const af = engine.state.frames.find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action");
  return af;
}

const resolved = (s: GameState, passed: boolean): boolean =>
  s.eventLog.some((e) => e.type === "ReferendumResolved" && e.passed === passed);

const pools = (s: GameState): number[] => s.seats.map((x) => x.pool);

describe("handSpecFor", () => {
  it("compiles each type to the compiler that owns its law", () => {
    expect(handSpecFor(def("A", ["Action"], [{}])).cardType).toBe("action");
    expect(handSpecFor(def("B", ["Action Modifier"], [{}])).cardType).toBe("actionModifier");
    expect(handSpecFor(def("C", ["Reaction"], [{}])).cardType).toBe("reaction");
    expect(handSpecFor(def("D", ["Political Action"], [{}])).referendumEffect).toBe("other");
    expect(handSpecFor(def("E", ["Master"], [{}], { text: "Master: trifle.\nGain 1 pool." })).trifle).toBe(true);
    expect(handSpecFor(def("F", ["Master"], [{}], { text: "Master.\nGain 1 pool." })).trifle).toBeUndefined();
    // Action Modifier/Reaction: each printed mode either way, by role.
    const amr = handSpecFor(def("G", ["Action Modifier", "Reaction"], [{ disciplines: ["aus"] }]));
    expect(amr.cardType).toBe("modifierOrReaction");
    expect(amr.modes.map((m) => [m.role, m.variant, m.discipline])).toEqual([
      ["modifier", "modifier", "aus"],
      ["reaction", "reaction", "aus"],
    ]);
  });

  it("names two modes at one level apart, and needs every icon on a line (p. 7)", () => {
    const spec = handSpecFor(
      def("H", ["Action"], [{ disciplines: ["aus"] }, { disciplines: ["dom", "pre"] }]),
    );
    expect(spec.modes.map((m) => [m.level, m.variant, m.discipline])).toEqual([
      ["basic", "aus", "aus"],
      ["basic", "dom+pre", { all: ["dom", "pre"] }],
    ]);
  });

  it("puts a master's requirement on its Methuselah, anything else's on the minion", () => {
    const req = { requiresSects: ["Camarilla"], requiresTitles: ["prince"], requiresClans: ["Ventrue"] };
    const master = handSpecFor(def("I", ["Master"], [{}], req));
    expect(master.requiresControlledSect).toEqual(["camarilla"]);
    expect(master.requiresControlledTitle).toEqual(["prince"]);
    expect(master.requiresControlledClan).toEqual(["Ventrue"]);
    expect(master.requiresSect).toBeUndefined();
    const action = handSpecFor(def("J", ["Action"], [{}], req));
    expect(action.requiresSect).toEqual(["camarilla"]);
    expect(action.requiresTitle).toEqual(["prince"]);
    expect(action.requiresClan).toEqual(["Ventrue"]);
    expect(action.requiresControlledSect).toBeUndefined();
    // "A titled vampire" on a master: any title at all.
    const titled = handSpecFor(def("K", ["Master"], [{}], { requiresTitled: true }));
    expect(titled.requiresControlledTitle).toContain("prince");
    expect(titled.requiresControlledTitle).toContain("regent");
  });
});

describe("registryFor", () => {
  it("a Whole cards only table runs on the shared registry, unchanged", () => {
    expect(registryFor(threeSeatGame(), testRegistry)).toBe(testRegistry);
  });

  it("an Any card table gets a NEW registry; the shared one is never written", () => {
    const state = handGame(def("Hand Only Card", ["Action"], [{}]));
    const reg = registryFor(state, testRegistry);
    expect(reg).not.toBe(testRegistry);
    expect(reg["Hand Only Card"]).toBeDefined();
    expect(testRegistry["Hand Only Card"]).toBeUndefined();
    expect(reg["Conditioning"]).toBe(testRegistry["Conditioning"]);
    // One compile per game: the same `handPlay` gives the same registry.
    expect(registryFor(state, testRegistry)).toBe(reg);
  });

  it("NEGATIVE: a def named like a built card keeps the built handler", () => {
    const state = handGame(def("Conditioning", ["Action"], [{}]));
    expect(registryFor(state, testRegistry)).toBe(testRegistry);
  });
});

describe("an undirected action played by hand", () => {
  const card = "Hand Undirected";
  const setup = (): GameState => {
    const state = handGame(def(card, ["Action"], [{ disciplines: ["dom"] }]));
    // V2 has no Dominate.
    state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    return state;
  };

  it("is offered with its Discipline and not without", () => {
    const engine = engineFor(setup());
    const offered = ids(engine.decision()).filter((id) => id.startsWith(`play:${card}:`));
    expect(offered).toEqual([`play:${card}:basic:V1:h1`]);
  });

  it("is at 0 stealth when it prints none (p. 24), and its window opens at success, not before", () => {
    // p. 24, action cards: "Unless otherwise noted on the card, these
    // actions are at 0 stealth." The +1 this test pinned until 0.12.35 read
    // p. 22's basic actions as a rule for action cards (§9.4 gap 1; owner
    // answer 2, December 6, 2026).
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const af = announced(engine);
    expect(af.directed).toBe(false);
    expect(currentStealth(state, af.actionId)).toBe(0);
    // Nobody blocks; the window is Alice's, once the action has succeeded.
    const dp = passToWindow(engine, card);
    expect(dp.seat).toBe("Alice");
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success)).toBe(true);
    // The action is resolved, so its stealth is nothing to change.
    expect(ids(dp).some((id) => id.includes(":hand:stealth"))).toBe(false);
    // Done is first, so a walker answering in order closes the window.
    expect(ids(dp)[0]).toBe(`choice:${card}:h1:hand:done`);
  });

  it("the pool tool moves one pool and logs it; Done closes the window", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    passToWindow(engine, card);
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:pool:Bob:-1`]]);
    expect(pools(state)).toEqual([10, 9, 10]);
    expect(state.eventLog.at(-2)).toEqual({
      type: "HandToolUsed",
      seat: "Alice",
      card,
      tool: "pool",
      target: "Bob",
      delta: -1,
    });
    // Raised again until Done.
    expect(isWindow(card)(engine.decision()!)).toBe(true);
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:done`]]);
    const next = engine.decision();
    expect(next && isWindow(card)(next)).toBe(false);
    expect(state.frames.some((f) => f.kind === "action")).toBe(false);
  });

  it("NEGATIVE: the tools stay within the rules' bounds", () => {
    const state = setup();
    state.seats[1]!.minions[1]!.blood = 0; // M, empty
    state.seats[2]!.minions[0]!.blood = 5; // N, at capacity 5 (p. 11)
    state.seats[2]!.library = [{ id: "lib1", name: "Conditioning" }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const dp = passToWindow(engine, card);
    const answers = ids(dp).map((id) => id.slice(`choice:${card}:h1:hand:`.length));
    expect(answers).toContain("blood:M:+1");
    expect(answers).not.toContain("blood:M:-1");
    expect(answers).toContain("blood:N:-1");
    expect(answers).not.toContain("blood:N:+1");
    // Lock offers the one way the card isn't: V1 acted, so it's locked.
    expect(answers).toContain("unlock:V1");
    expect(answers).not.toContain("lock:V1");
    // Only a seat with a library can draw.
    expect(answers).toContain("draw:Carol");
    expect(answers).not.toContain("draw:Bob");
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:draw:Carol`]]);
    expect(state.seats[2]!.hand.map((c) => c.id)).toEqual(["lib1"]);
  });
});

describe("a directed action played by hand", () => {
  const card = "Hand Directed";

  it("is one play per other Methuselah, aimed at that seat", () => {
    const state = handGame(def(card, ["Action"], [{ directed: true }]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    const offered = ids(engine.decision()).filter((id) => id.startsWith(`play:${card}:`));
    expect(offered.sort()).toEqual([`play:${card}:basic:V1:Bob:h1`, `play:${card}:basic:V1:Carol:h1`]);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:Carol:h1`]]);
    const af = announced(engine);
    expect(af.target).toBe("Carol");
    expect(af.directed).toBe(true);
    // A directed action has no inherent stealth (p. 22).
    expect(currentStealth(state, af.actionId)).toBe(0);
    expect(passToWindow(engine, card).seat).toBe("Alice");
  });
});

describe("a bleed played by hand", () => {
  const card = "Hand Bleed";
  const setup = (): GameState => {
    const state = handGame(def(card, ["Action"], [{ directed: true, bleed: true }]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    return state;
  };

  it("opens its window BEFORE the burn, and the bleed tool changes what is burned", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const af = announced(engine);
    expect(af.actionKind).toBe("bleed");
    expect(af.target).toBe("Bob");
    const dp = passToWindow(engine, card);
    expect(dp.seat).toBe("Alice");
    // Nothing burned yet: the window comes first.
    expect(pools(state)).toEqual([10, 10, 10]);
    expect(ids(dp)).toContain(`choice:${card}:h1:hand:bleed:+1`);
    expect(ids(dp)).toContain(`choice:${card}:h1:hand:bleed:-1`);
    runTrace(engine, [
      ["Alice", `choice:${card}:h1:hand:bleed:+1`],
      ["Alice", `choice:${card}:h1:hand:done`],
    ]);
    // 1 + 1: the bleed burned what the tool made it.
    expect(state.seats[1]!.pool).toBe(8);
    // …and the window does not open a second time at success.
    const next = engine.decision();
    expect(next && isWindow(card)(next)).toBe(false);
  });

  it("bleed −1 is offered only while the bleed is above zero", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    passToWindow(engine, card);
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:bleed:-1`]]);
    expect(ids(engine.decision())).not.toContain(`choice:${card}:h1:hand:bleed:-1`);
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:done`]]);
    expect(state.seats[1]!.pool).toBe(10);
  });

  it("NEGATIVE: a vampire who has bled this turn can't bleed again (p. 20)", () => {
    const state = setup();
    state.seats[0]!.minions[0]!.bledThisTurn = true;
    const engine = engineFor(state);
    expect(ids(engine.decision()).some((id) => id.startsWith(`play:${card}:`))).toBe(false);
  });
});

describe("an action modifier played by hand", () => {
  const card = "Hand Modifier";
  const setup = (): GameState => {
    const state = handGame(def(card, ["Action Modifier"], [{ disciplines: ["dom"] }]));
    // V2 has Dominate too, but isn't acting.
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { disciplines: { dom: "basic" } }));
    state.seats[0]!.hand = [
      { id: "h1", name: card },
      { id: "h2", name: card },
    ];
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    return state;
  };

  it("goes to the acting minion only, once per action, with the action's tools", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = passUntil(engine, (d) => d.options.some((o) => o.id.startsWith(`play:${card}:`)));
    expect(dp.seat).toBe("Alice");
    const offered = ids(dp).filter((id) => id.startsWith(`play:${card}:`));
    expect(offered).toEqual([`play:${card}:basic:V1:h1`, `play:${card}:basic:V1:h2`]);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const w = passToWindow(engine, card);
    expect(w.seat).toBe("Alice");
    // The action is live and unblocked: the bleed tools, plain and limited.
    expect(ids(w)).toContain(`choice:${card}:h1:hand:bleed:+1`);
    expect(ids(w)).toContain(`choice:${card}:h1:hand:bleed:+1:limited`);
    // NEGATIVE (p. 26, "only when needed"; since 0.12.35): no block attempt
    // is open, so stealth and intercept can't be added yet.
    expect(ids(w)).not.toContain(`choice:${card}:h1:hand:stealth:+1`);
    expect(ids(w)).not.toContain(`choice:${card}:h1:hand:intercept:W:+1`);
    // Never the acting Methuselah's own minions' intercept.
    expect(ids(w)).not.toContain(`choice:${card}:h1:hand:intercept:V2:+1`);
    runTrace(engine, [
      ["Alice", `choice:${card}:h1:hand:bleed:+1:limited`],
      ["Alice", `choice:${card}:h1:hand:done`],
    ]);
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    // The limited increase is recorded as limited (p. 20).
    expect(
      state.eventLog.some(
        (e) => e.type === "BleedAmountModified" && e.actionId === af.actionId && e.limited === true,
      ),
    ).toBe(true);
    // Once per action per minion (p. 10): when Alice is next asked in the
    // action, the second copy is not offered.
    const later = passUntil(engine, (d) => d.seat === "Alice");
    expect(later.window).toBe("action.effects");
    expect(ids(later).some((id) => id.startsWith(`play:${card}:`))).toBe(false);
  });

  it("NEGATIVE: never to another Methuselah", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    // Walk the whole action by passing: Bob is never offered his copy.
    let bobAsked = 0;
    passUntil(engine, (dp) => {
      if (dp.seat === "Bob") bobAsked++;
      expect(ids(dp).some((id) => id.endsWith(":b1"))).toBe(false);
      return !state.frames.some((f) => f.kind === "action");
    });
    // The test saw Bob's options during the action, not none at all.
    expect(bobAsked).toBeGreaterThan(0);
  });
});

describe("a reaction played by hand", () => {
  const card = "Hand Reaction";

  it("goes to another Methuselah's unlocked minion, never a locked one or the actor's", () => {
    const state = handGame(def(card, ["Reaction"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    state.seats[1]!.minions[1]!.locked = true; // M
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = passUntil(engine, (d) => d.options.some((o) => o.id.startsWith(`play:${card}:`)));
    expect(dp.seat).toBe("Bob");
    expect(ids(dp).filter((id) => id.startsWith(`play:${card}:`))).toEqual([`play:${card}:basic:W:b1`]);
    runTrace(engine, [["Bob", `play:${card}:basic:W:b1`]]);
    const w = passToWindow(engine, card);
    expect(w.seat).toBe("Bob");
    // NEGATIVE (p. 26, since 0.12.35): no block attempt is open, so W's
    // intercept isn't needed and can't be added.
    expect(ids(w).some((id) => id.includes(":hand:intercept:") && id.endsWith(":+1"))).toBe(false);
    runTrace(engine, [["Bob", `choice:${card}:b1:hand:done`]]);
  });

  it("adds intercept only to the blocker, only while the stealth is higher (p. 26)", () => {
    // p. 26: "Stealth can be added during an action only when needed",
    // and the same for intercept. A printed "+1 stealth action" makes the
    // block attempt need intercept.
    const action = "Hand Stealthy Action";
    const state = handGame(def(card, ["Reaction"], [{}]), def(action, ["Action"], [{ stealth: 1 }]));
    state.seats[0]!.hand = [{ id: "h1", name: action }];
    state.seats[1]!.hand = [
      { id: "b1", name: card },
      { id: "b2", name: card },
    ];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${action}:basic:V1:h1`]]);
    passUntil(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    const dp = passUntil(engine, (d) => d.options.some((o) => o.id === `play:${card}:basic:W:b1`));
    expect(dp.seat).toBe("Bob");
    runTrace(engine, [["Bob", `play:${card}:basic:W:b1`]]);
    const w = passToWindow(engine, card);
    // Stealth 1 against intercept 0: W, the blocker, may add one; M, which
    // isn't blocking, may not.
    expect(ids(w)).toContain(`choice:${card}:b1:hand:intercept:W:+1`);
    expect(ids(w)).not.toContain(`choice:${card}:b1:hand:intercept:M:+1`);
    // Bob's window can't add stealth to Alice's action: it isn't needed
    // while it already beats the intercept.
    expect(ids(w)).not.toContain(`choice:${card}:b1:hand:stealth:+1`);
    runTrace(engine, [["Bob", `choice:${card}:b1:hand:intercept:W:+1`]]);
    expect(state.eventLog.some((e) => e.type === "InterceptModified" && e.minion === "W" && e.delta === 1)).toBe(
      true,
    );
    // Now 1 against 1: intercept is no longer needed, so it isn't offered.
    expect(ids(engine.decision())).not.toContain(`choice:${card}:b1:hand:intercept:W:+1`);
    runTrace(engine, [["Bob", `choice:${card}:b1:hand:done`]]);
  });
});

describe("a master played by hand", () => {
  const trifle = "Hand Trifle";
  const plain = "Hand Master";
  const setup = (phase: "master" | "minion"): GameState => {
    const state = handGame(
      def(trifle, ["Master"], [{}], { poolCost: 1, text: "Master: trifle.\nDo something." }),
      def(plain, ["Master"], [{}], { text: "Master.\nDo something." }),
    );
    state.seats[0]!.hand = [
      { id: "t1", name: trifle },
      { id: "m1", name: plain },
    ];
    const tf = state.frames[0]!;
    if (tf.kind === "turn") {
      tf.phase = phase;
      tf.masterActionsLeft = phase === "master" ? 1 : 0;
    }
    return state;
  };

  it("NEGATIVE: is not offered outside the master phase", () => {
    const engine = engineFor(setup("minion"));
    expect(ids(engine.decision()).some((id) => id.startsWith(`play:${trifle}:`))).toBe(false);
  });

  it("pays its pool cost, opens its window, and a trifle gives the action back", () => {
    const state = setup("master");
    const engine = engineFor(state);
    expect(ids(engine.decision())).toContain(`play:${trifle}:-:t1`);
    runTrace(engine, [["Alice", `play:${trifle}:-:t1`]]);
    expect(state.seats[0]!.pool).toBe(9);
    const w = passToWindow(engine, trifle);
    expect(w.seat).toBe("Alice");
    runTrace(engine, [
      ["Alice", `choice:${trifle}:t1:hand:pool:Alice:+1`],
      ["Alice", `choice:${trifle}:t1:hand:done`],
    ]);
    expect(state.seats[0]!.pool).toBe(10);
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn");
    // A trifle: the master phase action is refunded (p. 10)…
    expect(tf.masterActionsLeft).toBe(1);
    // …so the plain master can still be played, and it is not refunded.
    runTrace(engine, [["Alice", `play:${plain}:-:m1`]]);
    passToWindow(engine, plain);
    runTrace(engine, [["Alice", `choice:${plain}:m1:hand:done`]]);
    expect(tf.masterActionsLeft).toBe(0);
  });
});

describe("a political action played by hand", () => {
  const card = "Hand Politics";
  const setup = (): GameState => {
    const state = handGame(def(card, ["Political Action"], [{}]));
    state.seats[0]!.hand = [{ id: "p1", name: card }];
    return state;
  };

  it("opens its window for the caller when the referendum passes", () => {
    const state = setup();
    Object.assign(state.seats[0]!.minions[0]!, { title: "innerCircle", sect: "camarilla" });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:p1`]]);
    // Polling: Alice votes for; everything else passes.
    passUntil(engine, (d) => d.options.some((o) => o.id === "vote:V1:for"));
    engine.choose("vote:V1:for");
    const w = passToWindow(engine, card);
    expect(w.seat).toBe("Alice");
    expect(resolved(state, true)).toBe(true);
    runTrace(engine, [
      ["Alice", `choice:${card}:p1:hand:pool:Carol:-1`],
      ["Alice", `choice:${card}:p1:hand:done`],
    ]);
    expect(pools(state)).toEqual([10, 10, 9]);
  });

  it("NEGATIVE: no window when it fails", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:p1`]]);
    // No votes at all: a tie, and ties fail (p. 28). Pass until it is over.
    const after = passUntil(engine, (d) => {
      expect(isWindow(card)(d)).toBe(false);
      return resolved(state, false) && !state.frames.some((f) => f.kind === "referendum");
    });
    expect(isWindow(card)(after)).toBe(false);
    expect(after.seat).toBe("Alice");
    expect(after.window).toBe("turn.minion");
  });
});

describe("the log and the wire", () => {
  it("HandToolUsed is public: the table checks the effect by it", () => {
    expect(sightOf({ type: "HandToolUsed", seat: "Alice", card: "X", tool: "pool", target: "Bob", delta: -1 })).toBe(
      "public",
    );
  });

  it("the log names who applied which card, and what to whom", () => {
    const state = threeSeatGame();
    const line = (ev: Extract<GameState["eventLog"][number], { type: "HandToolUsed" }>): string =>
      narrate(ev, state)!.text;
    const base = { type: "HandToolUsed" as const, seat: "Alice", card: "Feline Saboteur" };
    expect(line({ ...base, tool: "pool", target: "Bob", delta: -1 })).toBe(
      "Alice applied Feline Saboteur by hand: -1 pool from Bob.",
    );
    expect(line({ ...base, tool: "blood", target: "W", delta: 1 })).toBe(
      "Alice applied Feline Saboteur by hand: +1 blood to Bob's W.",
    );
    expect(line({ ...base, tool: "lock", target: "N" })).toBe("Alice applied Feline Saboteur by hand: lock Carol's N.");
    expect(line({ ...base, tool: "bleed", delta: 1 })).toBe("Alice applied Feline Saboteur by hand: +1 bleed.");
  });
});
