/**
 * Any card tables, the §9.4 gap fixes part 2: gap 4's tools and the move
 * tool (docs/hand-play-design.md §9.4, built 0.12.36).
 *
 * Each tool's positive case and its negative space: a tool is offered only
 * while the op it calls would change something, as the built cards' gates
 * are. The defs are made up, so no test changes the day a real card of the
 * same shape is built; the reader's refusals read real cards from the
 * catalogue.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameEvent, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine, redactFor } from "../../src/engine/index.ts";
import { PLACEHOLDER } from "../../src/engine/wire.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];
type HandToolUsed = Extract<GameEvent, { type: "HandToolUsed" }>;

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

function handGame(...defs: HandCardDef[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

const isWindow = (card: string) => (dp: DecisionPoint): boolean =>
  dp.options.some((o) => o.id.startsWith(`choice:${card}:`) && o.id.includes(":hand:"));

/**
 * Answer every decision the plain way until `until` holds: Pass, a hand
 * strike, ending the press, or Done in a hand window. Anything else fails
 * the test rather than being answered by whatever comes first.
 */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer =
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** Choose exactly `id` (never a prefix: `…:library` would match
 *  `…:libraryTop`), as `seat`. */
function use(engine: VtesEngine, seat: string, id: string): DecisionPoint {
  const dp = engine.decision();
  expect(dp?.seat).toBe(seat);
  expect(ids(dp), id).toContain(id);
  engine.choose(id);
  const next = engine.decision();
  if (!next) throw new Error("no decision after the tool");
  return next;
}

const used = (state: GameState, tool: string): HandToolUsed[] =>
  state.eventLog.filter((e): e is HandToolUsed => e.type === "HandToolUsed" && e.tool === tool);

const actionGone = (state: GameState) => (): boolean => !state.frames.some((f) => f.kind === "action");

const MOD = "Hand Tool Modifier";
const AFTER = "Hand After Modifier";
const ACT = "Hand Stealthy Action";
const REA = "Hand Tool Reaction";
const CANCEL = "Hand Cancel";

/** Alice bleeds Bob with V1 and plays the hand modifier h1: its window. */
function modifierWindow(state: GameState): { engine: VtesEngine; w: DecisionPoint } {
  const engine = engineFor(state);
  runTrace(engine, [["Alice", "bleed:V1"]]);
  walk(engine, (d) => d.options.some((o) => o.id === `play:${MOD}:basic:V1:h1`));
  runTrace(engine, [["Alice", `play:${MOD}:basic:V1:h1`]]);
  return { engine, w: walk(engine, isWindow(MOD)) };
}

const tool = (card: string, cardId: string, answer: string): string => `choice:${card}:${cardId}:hand:${answer}`;

function modGame(): GameState {
  const state = handGame(def(MOD, ["Action Modifier"], [{ disciplines: ["dom"] }]));
  state.seats[0]!.hand = [{ id: "h1", name: MOD }];
  return state;
}

// ---------------------------------------------------------------------------
// The action's outcome
// ---------------------------------------------------------------------------

describe("ending and failing the action", () => {
  it("ends an unresolved action: it resolves unsuccessfully and nothing is bled", () => {
    const state = modGame();
    const { engine, w } = modifierWindow(state);
    const t = (a: string): string => tool(MOD, "h1", a);
    expect(ids(w)).toContain(t("endaction"));
    expect(ids(w)).toContain(t("failaction"));
    // NEGATIVE: no block attempt is open, the action isn't blocked, and no
    // card is being played under the window.
    expect(ids(w)).not.toContain(t("blockfails"));
    expect(ids(w)).not.toContain(t("unblocked"));
    expect(ids(w)).not.toContain(t("cancel"));
    const after = use(engine, "Alice", t("endaction"));
    // Ended: neither tool is offered again (the window stays open).
    expect(ids(after)).not.toContain(t("endaction"));
    expect(ids(after)).not.toContain(t("failaction"));
    expect(used(state, "endAction")).toHaveLength(1);
    walk(engine, actionGone(state));
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success === false)).toBe(true);
    expect(state.seats[1]!.pool).toBe(10);
  });

  it("fails an unresolved action the same way", () => {
    const state = modGame();
    const { engine } = modifierWindow(state);
    use(engine, "Alice", tool(MOD, "h1", "failaction"));
    walk(engine, actionGone(state));
    expect(used(state, "failAction")).toHaveLength(1);
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success === false)).toBe(true);
    expect(state.seats[1]!.pool).toBe(10);
  });

  it("NEGATIVE: none once the action has resolved, and no 'unblocked' on an unblocked action", () => {
    const state = handGame(def(AFTER, ["Action Modifier"], [{ disciplines: ["dom"] }], { timing: ["afterAction"] }));
    state.seats[0]!.hand = [{ id: "h1", name: AFTER }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walk(engine, (d) => d.options.some((o) => o.id === `play:${AFTER}:basic:V1:h1`));
    expect(dp.window).toBe("action.afterResolution");
    // The bleed succeeded.
    expect(state.seats[1]!.pool).toBe(9);
    runTrace(engine, [["Alice", `play:${AFTER}:basic:V1:h1`]]);
    const w = walk(engine, isWindow(AFTER));
    const t = (a: string): string => tool(AFTER, "h1", a);
    for (const a of ["endaction", "failaction", "blockfails", "unblocked"]) expect(ids(w)).not.toContain(t(a));
    // The window is open all the same: the pool tool is there.
    expect(ids(w)).toContain(t("pool:Bob:+1"));
  });
});

describe("a block attempt fails", () => {
  const setup = (): GameState => {
    const state = handGame(def(ACT, ["Action"], [{ stealth: 1 }]), def(REA, ["Reaction"], [{}]));
    state.seats[0]!.hand = [{ id: "a1", name: ACT }];
    state.seats[1]!.hand = [{ id: "b1", name: REA }];
    return state;
  };

  it("is offered only during an open block attempt, and the blocker can't try again", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${ACT}:basic:V1:a1`]]);
    walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    walk(engine, (d) => d.options.some((o) => o.id === `play:${REA}:basic:W:b1`));
    runTrace(engine, [["Bob", `play:${REA}:basic:W:b1`]]);
    const w = walk(engine, isWindow(REA));
    const t = (a: string): string => tool(REA, "b1", a);
    expect(ids(w)).toContain(t("blockfails"));
    // Ending is still open; failing is not while a block attempt is (its
    // failure would send the action back to state A).
    expect(ids(w)).toContain(t("endaction"));
    expect(ids(w)).not.toContain(t("failaction"));
    const after = use(engine, "Bob", t("blockfails"));
    // Settled once: not offered twice.
    expect(ids(after)).not.toContain(t("blockfails"));
    expect(used(state, "blockFails")[0]?.target).toBe("W");
    runTrace(engine, [["Bob", t("done")]]);
    walk(engine, actionGone(state));
    expect(state.eventLog.some((e) => e.type === "BlockFailed" && e.blocker === "W")).toBe(true);
    // Nobody else blocked: the action succeeded.
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success === true)).toBe(true);
  });

  it("NEGATIVE: not offered with no block attempt", () => {
    const state = modGame();
    const { w } = modifierWindow(state);
    expect(ids(w)).not.toContain(tool(MOD, "h1", "blockfails"));
  });
});

describe("continuing as if unblocked", () => {
  it("is offered after a BLOCKED action to its actor's player, and the action then succeeds", () => {
    const state = handGame(def(AFTER, ["Action Modifier"], [{ disciplines: ["dom"] }], { timing: ["afterAction"] }));
    state.seats[0]!.hand = [{ id: "h1", name: AFTER }];
    state.seats[0]!.minions[0]!.blood = 4;
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    const dp = walk(engine, (d) => d.options.some((o) => o.id === `play:${AFTER}:basic:V1:h1`));
    expect(dp.window).toBe("action.afterResolution");
    expect(state.seats[1]!.pool).toBe(10);
    runTrace(engine, [["Alice", `play:${AFTER}:basic:V1:h1`]]);
    const w = walk(engine, isWindow(AFTER));
    const t = (a: string): string => tool(AFTER, "h1", a);
    expect(ids(w)).toContain(t("unblocked"));
    // Resolved: no ending or failing it now.
    expect(ids(w)).not.toContain(t("endaction"));
    expect(ids(w)).not.toContain(t("failaction"));
    const after = use(engine, "Alice", t("unblocked"));
    expect(ids(after)).not.toContain(t("unblocked"));
    runTrace(engine, [["Alice", t("done")]]);
    walk(engine, actionGone(state));
    expect(used(state, "unblocked")).toHaveLength(1);
    // The bleed went through after all.
    expect(state.seats[1]!.pool).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// Cancelling a card as it is played
// ---------------------------------------------------------------------------

describe("cancel as it is played", () => {
  const setup = (): GameState => {
    const state = handGame(
      def(MOD, ["Action Modifier"], [{ disciplines: ["dom"] }]),
      def(CANCEL, ["Reaction"], [{}], { timing: ["asPlayed"] }),
    );
    state.seats[0]!.hand = [{ id: "h1", name: MOD }];
    state.seats[1]!.hand = [{ id: "b1", name: CANCEL }];
    return state;
  };

  it("is played in the card's as-played window, and cancels it", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    // NEGATIVE: before a card is played, the cancel is offered nowhere.
    walk(engine, (d) => {
      expect(ids(d).some((id) => id.startsWith(`play:${CANCEL}:`))).toBe(false);
      return d.options.some((o) => o.id === `play:${MOD}:basic:V1:h1`);
    });
    runTrace(engine, [["Alice", `play:${MOD}:basic:V1:h1`]]);
    const dp = walk(engine, (d) => d.options.some((o) => o.id.startsWith(`play:${CANCEL}:`)));
    expect(dp.seat).toBe("Bob");
    expect(dp.window).toBe("card.asPlayed");
    runTrace(engine, [["Bob", `play:${CANCEL}:basic:W:b1`]]);
    const w = walk(engine, isWindow(CANCEL));
    const t = (a: string): string => tool(CANCEL, "b1", a);
    expect(ids(w)).toContain(t("cancel"));
    // The minion still playing a card can be burned by hand: that card then
    // fails as it resolves (owner ruling, §9.5 answer 8, 0.12.37). The
    // reacting minion, whose card is resolving, can be burned too.
    expect(ids(w)).toContain(t("burn:V1"));
    expect(ids(w)).toContain(t("torpor:V1"));
    expect(ids(w)).toContain(t("burn:W"));
    const after = use(engine, "Bob", t("cancel"));
    // Cancelled once: gone.
    expect(ids(after)).not.toContain(t("cancel"));
    expect(used(state, "cancel")[0]?.name).toBe(MOD);
    runTrace(engine, [["Bob", t("done")]]);
    // The cancelled card never opens its window, and is filed as played.
    walk(engine, (d) => {
      expect(isWindow(MOD)(d)).toBe(false);
      return actionGone(state)();
    });
    expect(state.eventLog.some((e) => e.type === "CardCanceled" && e.cardId === "h1")).toBe(true);
  });

  it("burning the minion whose card is being played: that card FAILS, filed as played (answer 8)", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === `play:${MOD}:basic:V1:h1`));
    runTrace(engine, [["Alice", `play:${MOD}:basic:V1:h1`]]);
    walk(engine, (d) => d.options.some((o) => o.id.startsWith(`play:${CANCEL}:`)));
    runTrace(engine, [["Bob", `play:${CANCEL}:basic:W:b1`]]);
    walk(engine, isWindow(CANCEL));
    use(engine, "Bob", tool(CANCEL, "b1", "burn:V1"));
    runTrace(engine, [["Bob", tool(CANCEL, "b1", "done")]]);
    walk(engine, (d) => {
      // The failed card never opens its window.
      expect(isWindow(MOD)(d)).toBe(false);
      return actionGone(state)();
    });
    expect(state.eventLog.some((e) => e.type === "CardFailed" && e.cardId === "h1" && e.minion === "V1")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "CardResolved" && e.cardId === "h1")).toBe(false);
    expect(state.seats[0]!.ashHeap?.some((c) => c.id === "h1")).toBe(true);
    // NEGATIVE: the canceller's own card, whose minion is still in play, resolved.
    expect(state.eventLog.some((e) => e.type === "CardResolved" && e.cardId === "b1")).toBe(true);
  });

  it("NEGATIVE: a card with no as-played tag offers no cancel", () => {
    const state = modGame();
    const { w } = modifierWindow(state);
    expect(ids(w)).not.toContain(tool(MOD, "h1", "cancel"));
  });
});

// ---------------------------------------------------------------------------
// The Edge, torpor, burning
// ---------------------------------------------------------------------------

describe("the Edge, torpor and burning", () => {
  it("takes the Edge, then offers only to burn it", () => {
    const state = modGame();
    const { engine, w } = modifierWindow(state);
    const t = (a: string): string => tool(MOD, "h1", a);
    expect(ids(w)).toContain(t("edge:take"));
    expect(ids(w)).not.toContain(t("edge:burn"));
    const held = use(engine, "Alice", t("edge:take"));
    expect(state.edge).toBe("Alice");
    expect(ids(held)).toContain(t("edge:burn"));
    expect(ids(held)).not.toContain(t("edge:take"));
    use(engine, "Alice", t("edge:burn"));
    expect(state.edge).toBeNull();
  });

  it("sends a vampire to torpor, burns a minion with what it carries, and burns a card in play", () => {
    const state = modGame();
    state.seats[2]!.minions[0]!.attached.push({
      card: { id: "eq1", name: "Double Deuce" },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [],
    });
    state.seats[1]!.permanents.push({
      card: { id: "loc1", name: "Meditative Grove" },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [],
    });
    const { engine, w } = modifierWindow(state);
    const t = (a: string): string => tool(MOD, "h1", a);
    expect(ids(w)).toContain(t("torpor:W"));
    let next = use(engine, "Alice", t("torpor:W"));
    expect(state.seats[1]!.minions.find((m) => m.id === "W")?.inTorpor).toBe(true);
    // NEGATIVE: already there.
    expect(ids(next)).not.toContain(t("torpor:W"));
    expect(ids(next)).toContain(t("burncard:eq1"));
    next = use(engine, "Alice", t("burn:N"));
    expect(state.seats[2]!.minions.some((m) => m.id === "N")).toBe(false);
    // p. 11: what it carried burns with it.
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "eq1")).toBe(true);
    expect(ids(next)).not.toContain(t("burn:N"));
    expect(ids(next)).not.toContain(t("burncard:eq1"));
    next = use(engine, "Alice", t("burncard:loc1"));
    expect(state.seats[1]!.permanents.some((p) => p.card.id === "loc1")).toBe(false);
    expect(ids(next)).not.toContain(t("burncard:loc1"));
    expect(used(state, "burnMinion")[0]?.name).toBe("N");
    expect(used(state, "burnCard")[0]?.name).toBe("Meditative Grove");
  });
});

describe("found by the 100-seed hand fuzz", () => {
  it("a minion owing a not-block penalty that left play owes nothing (Forced Awakening)", () => {
    // Before 0.12.36 `resolveActionInner` burned the penalty from a minion
    // that was gone, and the engine threw. Its sibling loop below it,
    // `blockPenalties`, already asked `findMinion`.
    const state = modGame();
    const bob = state.seats[1]!;
    bob.minions.find((m) => m.id === "W")!.locked = true;
    bob.minions.find((m) => m.id === "M")!.locked = true;
    bob.hand = [{ id: "fa1", name: "Forced Awakening" }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.seat === "Bob" && d.options.some((o) => o.id.startsWith("play:Forced Awakening:")));
    runTrace(engine, [["Bob", "play:Forced Awakening"]]);
    walk(engine, (d) => d.options.some((o) => o.id === `play:${MOD}:basic:V1:h1`));
    runTrace(engine, [["Alice", `play:${MOD}:basic:V1:h1`]]);
    walk(engine, isWindow(MOD));
    use(engine, "Alice", tool(MOD, "h1", "burn:W"));
    runTrace(engine, [["Alice", tool(MOD, "h1", "done")]]);
    walk(engine, actionGone(state));
    expect(state.eventLog.some((e) => e.type === "BloodBurned" && e.minion === "W")).toBe(false);
    // The bleed landed: nobody blocked.
    expect(bob.pool).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// The move tool
// ---------------------------------------------------------------------------

function zonesGame(): GameState {
  const state = modGame();
  const [alice, bob] = state.seats;
  alice!.hand.push({ id: "h2", name: "Spare Card" });
  alice!.library = [
    { id: "l1", name: "Lib A" },
    { id: "l2", name: "Lib B" },
    { id: "l3", name: "Lib A" },
  ];
  alice!.ashHeap = [
    { id: "a1", name: "Ash Lib" },
    { id: "a2", name: "Burned Vamp", crypt: true },
  ];
  alice!.crypt = [makeMinion("k1", "Alice", { name: "Crypt Vamp" }), makeMinion("k2", "Alice", { name: "Other Vamp" })];
  alice!.uncontrolled = [{ card: makeMinion("u1", "Alice", { name: "Waiting Vamp" }), counters: 0 }];
  bob!.library = [{ id: "bl1", name: "Bob Lib" }];
  bob!.crypt = [makeMinion("bk1", "Bob")];
  bob!.uncontrolled = [{ card: makeMinion("bu1", "Bob"), counters: 2 }];
  return state;
}

describe("the move tool", () => {
  it("offers exactly the pairs with a path", () => {
    const state = zonesGame();
    const { w } = modifierWindow(state);
    const moves = ids(w)
      .filter((id) => id.startsWith(`choice:${MOD}:h1:hand:move:`))
      .map((id) => id.slice(`choice:${MOD}:h1:hand:move:`.length))
      .sort();
    // h1 has resolved and is in the ash heap (p. 8), and Alice drew l1 to
    // replace it (p. 7).
    expect(state.seats[0]!.hand.map((c) => c.id)).toEqual(["h2", "l1"]);
    expect(moves).toEqual(
      [
        // Your hand.
        "h2:ashHeap",
        "h2:libraryTop",
        "h2:libraryBottom",
        "l1:ashHeap",
        "l1:libraryTop",
        "l1:libraryBottom",
        // Another hand, by place, and any hand at random.
        "d1:ashHeap",
        "random:Alice:ashHeap",
        "random:Bob:ashHeap",
        // Your library, by name (one option per name, never per copy).
        "library:Lib A:hand",
        "library:Lib A:libraryTop",
        "library:Lib B:hand",
        "library:Lib B:libraryTop",
        // The top of any library that has one: burned, or revealed to the
        // table where it is (§13.3); and your own top to its bottom.
        "top:Alice:ashHeap",
        "top:Alice:libraryTop",
        "top:Alice:libraryBottom",
        "top:Bob:ashHeap",
        "top:Bob:libraryTop",
        // Your ash heap's library cards, back (the card being applied is
        // one: "Remove this card from the game"); any ash heap card, out.
        "a1:hand",
        "a1:libraryTop",
        "a1:libraryBottom",
        "a1:library",
        "a1:removed",
        "h1:hand",
        "h1:libraryTop",
        "h1:libraryBottom",
        "h1:library",
        "h1:removed",
        "a2:removed",
        // Crypts and uncontrolled regions.
        "crypt:Crypt Vamp:uncontrolled",
        "crypt:Other Vamp:uncontrolled",
        "cryptTop:Alice:uncontrolled",
        "cryptTop:Alice:removed",
        "cryptTop:Bob:removed",
        "u1:removed",
        "bu1:removed",
      ].sort(),
    );
    // NEGATIVE, spelled out: no path, so no option.
    for (const none of [
      "u1:crypt", // uncontrolled back to a crypt
      "h2:removed", // a hand card out of the game
      "a2:hand", // a burned vampire is not a library card
      "library:Bob Lib:hand", // another Methuselah's library
      "cryptTop:Bob:uncontrolled", // another Methuselah's crypt
      "top:Carol:ashHeap", // an empty library
    ]) {
      expect(moves, none).not.toContain(none);
    }
  });

  it("each move goes through the engine's own path", () => {
    const state = zonesGame();
    const { engine } = modifierWindow(state);
    const t = (a: string): string => tool(MOD, "h1", `move:${a}`);
    const alice = state.seats[0]!;

    // l1 was drawn to replace h1, so the library holds l2 and l3.
    use(engine, "Alice", t("library:Lib A:libraryTop"));
    expect(alice.library[0]!.id).toBe("l3");
    expect(alice.library).toHaveLength(2);
    expect(state.eventLog.some((e) => e.type === "LibraryShuffled" && e.seat === "Alice")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "LibraryTopRevealed" && e.name === "Lib A")).toBe(true);

    use(engine, "Alice", t("h2:libraryTop"));
    expect(alice.library[0]!.id).toBe("h2");
    expect(alice.hand.some((c) => c.id === "h2")).toBe(false);

    use(engine, "Alice", t("a1:removed"));
    expect(alice.ashHeap!.some((c) => c.id === "a1")).toBe(false);

    use(engine, "Alice", t("crypt:Crypt Vamp:uncontrolled"));
    expect(alice.uncontrolled.some((u) => u.card.id === "k1")).toBe(true);
    expect(alice.crypt.some((c) => c.id === "k1")).toBe(false);

    const next = use(engine, "Alice", t("top:Bob:ashHeap"));
    expect(state.seats[1]!.library).toHaveLength(0);
    // Nothing left on top of Bob's library.
    expect(ids(next)).not.toContain(t("top:Bob:ashHeap"));

    // The log line names zones and whose pile, never a hidden card.
    const moved = used(state, "move");
    expect(moved.map((e) => `${e.from}>${e.to}`)).toEqual([
      "library>libraryTop",
      "hand>libraryTop",
      "ashHeap>removed",
      "crypt>uncontrolled",
      "library>ashHeap",
    ]);
    expect(moved[1]!.name).toBeUndefined();
    // From a public ash heap the card is named.
    expect(moved[2]!.name).toBe("Ash Lib");
  });

  it("a search that misses still shuffles (p. 14)", () => {
    const state = zonesGame();
    const { engine } = modifierWindow(state);
    // Lib B is the only one; take it, and its option is gone.
    const next = use(engine, "Alice", tool(MOD, "h1", "move:library:Lib B:hand"));
    expect(state.seats[0]!.hand.some((c) => c.id === "l2")).toBe(true);
    expect(ids(next)).not.toContain(tool(MOD, "h1", "move:library:Lib B:hand"));
  });

  it("blood on a vampire in an uncontrolled region, within the counters there", () => {
    const state = zonesGame();
    const { engine, w } = modifierWindow(state);
    const t = (a: string): string => tool(MOD, "h1", a);
    expect(ids(w)).toContain(t("blood:u1:+1"));
    expect(ids(w)).not.toContain(t("blood:u1:-1"));
    expect(ids(w)).toContain(t("blood:bu1:-1"));
    use(engine, "Alice", t("blood:u1:+1"));
    expect(state.seats[0]!.uncontrolled[0]!.counters).toBe(1);
    const line = narrate(used(state, "blood").at(-1)!, redactFor(state, "Bob"))!.text;
    // Face down to everyone but its owner: Bob reads a place, not a name.
    expect(line).not.toContain("Waiting Vamp");
    expect(line).toContain("Alice's uncontrolled region");
  });
});

describe("looking at a hand and showing a card", () => {
  it("looks at another hand once, and shows a card to every other Methuselah once", () => {
    const state = zonesGame();
    const { engine, w } = modifierWindow(state);
    const t = (a: string): string => tool(MOD, "h1", a);
    expect(ids(w)).toContain(t("look:Bob"));
    // NEGATIVE: Carol's hand is empty, and your own is no look.
    expect(ids(w)).not.toContain(t("look:Carol"));
    expect(ids(w)).not.toContain(t("look:Alice"));
    let next = use(engine, "Alice", t("look:Bob"));
    expect(state.knowledge?.["Alice"]).toContain("d1");
    expect(ids(next)).not.toContain(t("look:Bob"));
    expect(ids(next)).toContain(t("show:h2"));
    next = use(engine, "Alice", t("show:h2"));
    expect(state.knowledge?.["Bob"]).toContain("h2");
    expect(state.knowledge?.["Carol"]).toContain("h2");
    expect(ids(next)).not.toContain(t("show:h2"));
  });
});

// ---------------------------------------------------------------------------
// The wire, the bots
// ---------------------------------------------------------------------------

describe("who sees a move", () => {
  it("a card moved out of a hand is seen by name by its owner only", () => {
    const state = zonesGame();
    const { engine } = modifierWindow(state);
    use(engine, "Alice", tool(MOD, "h1", "move:h2:libraryBottom"));
    const book = new AliasBook();
    const sent = (seat: string): GameState => book.state(redactFor(state, seat), seat);
    const buried = (s: GameState) => s.eventLog.find((e) => e.type === "CardBuried");
    const mine = buried(sent("Alice"));
    expect(mine?.type === "CardBuried" && mine.name).toBe("Spare Card");
    for (const seat of ["Bob", "Carol"]) {
      const theirs = sent(seat);
      const ev = buried(theirs);
      expect(ev?.type === "CardBuried" && ev.name, seat).toBe(PLACEHOLDER);
      expect(ev?.type === "CardBuried" && ev.cardId, seat).toBe(PLACEHOLDER);
      // The tool's own public line names neither the card nor its ID.
      const line = theirs.eventLog.find((e) => e.type === "HandToolUsed" && e.tool === "move");
      expect(JSON.stringify(line), seat).not.toContain("Spare Card");
      expect(JSON.stringify(line), seat).not.toContain("h2");
      // And nothing anywhere in what they are sent names it.
      expect(JSON.stringify(theirs), seat).not.toContain("Spare Card");
    }
  });
});

describe("the bots", () => {
  it("botOptions still leaves a bot only Done in a window full of the new tools", () => {
    const state = zonesGame();
    const { engine, w } = modifierWindow(state);
    expect(w.options.length).toBeGreaterThan(30);
    expect(botOptions(state, engine.registry, w.options).map((o) => o.id)).toEqual([tool(MOD, "h1", "done")]);
  });
});

// ---------------------------------------------------------------------------
// The reader: the as-played tag and the refusals (real cards)
// ---------------------------------------------------------------------------

const index = indexCatalog(catalogFile as unknown as CatalogFile);
const catalogCard = (name: string): CatalogCard => {
  const c = index.byName.get(name.toLowerCase());
  expect(c, name).toBeDefined();
  expect(c!.status, `${name} must be unbuilt for this test`).not.toBe("playable");
  return c!;
};
const verdict = (name: string) => handCardDef(catalogCard(name));
const why = (name: string): string => {
  const v = verdict(name);
  return "refused" in v ? v.refused : "ADMITTED";
};

describe("handCardDef: cancelling as it is played", () => {
  it("tags the lines that cancel a modifier or a reaction as it is played", () => {
    const iron = verdict("Iron Heart");
    if (!("def" in iron)) throw new Error(iron.refused);
    expect(iron.def.modes.map((m) => m.timing)).toEqual([["asPlayed"], ["asPlayed"]]);
    // "Only usable by a blocking vampire" stays on the card.
    const blind = verdict("Pseudo-Blindness");
    if (!("def" in blind)) throw new Error(blind.refused);
    expect(blind.def.timing).toEqual(["byBlockingMinion"]);
    expect(blind.def.modes.map((m) => m.timing)).toEqual([["asPlayed"], ["asPlayed"]]);
    // Only the line that cancels: False Resonance's superior is +1 stealth.
    const res = verdict("False Resonance");
    if (!("def" in res)) throw new Error(res.refused);
    expect(res.def.modes.map((m) => m.timing)).toEqual([["asPlayed"], undefined]);
  });

  it("NEGATIVE: refuses a cancel that could name a card played outside an action", () => {
    expect(why("Scry the Hearthstone")).toMatch(/outside an action can't be cancelled/);
    expect(why("Touch of Clarity")).toMatch(/outside an action can't be cancelled/);
  });
});

describe("handCardDef: effects no tool applies (§9.4 gap 4)", () => {
  it.each([
    // Sense Death is a plain rush, admitted in 0.12.37; Siren's Lure starts
    // its combat after the action, so it can't be read as one. Big Game held
    // this place until J2 built it.
    ["Siren's Lure", /starts a combat/],
    ["Legend of the Leopard", /taking control/],
    ["Corruption", /taking control|counters that mean something/],
    // Its [SER] vote bar is read first since 0.12.44; its counters refuse it too.
    ["Velvet Tongue", /counters that mean something|restricts an opponent.*cannot cast votes/],
    // Inquisition held this place until I11 built it.
    ["Framing an Ancient Grudge", /title change/],
    ["Gestalt", /Discipline grant/],
    ["The Portrait", /further action/],
    // Memory's Fading Glimpse held this place until F6 built it (0.13.24).
    ["Kaymakli Nightmares", /back in a crypt/],
    ["Mistrust", /to an uncontrolled region/],
    ["Might of the Camarilla", /in an uncontrolled region/],
    ["Chair of Hades", /minion in play from the game/],
    ["Gift of Experience", /advanced vampire/],
    ["Patterns in the Chaos", /card in a library/],
    ["Mesu Bedshet", /from a crypt/],
    ["Red Herring", /announced with/],
    ["Research", /research area/],
  ])("refuses %s", (name, reason) => {
    expect(why(name)).toMatch(reason);
  });

  it("keeps a timing refusal a timing refusal ('Only usable … enters combat' is a timing)", () => {
    expect(why("Winged Second")).toMatch(/its timing can't be read yet/);
  });

  it("admits the cards a move path now reaches", () => {
    for (const name of ["Scarlet Lore", "Clio's Kiss", "Coroner's Contact", "Whispers from the Dead", "Convergence"]) {
      expect(why(name), name).toBe("ADMITTED");
    }
  });
});
