/**
 * Any card tables, §13.2 (0.13.44): a clause in a Methuselah's own unlock
 * phase, played by hand.
 *
 * `readSeatPhase` reads the clause out of the card's text: a Methuselah who
 * holds the card's counter (Deploy the Hand, Sabbat Threat), or each
 * Methuselah while the card is in play (Antediluvian Awakening). The
 * window's `seatCounter` tool puts the counter on a seat, up to the cap the
 * card prints. In the named seat's own unlock phase, that seat is offered
 * the clause's window, or may let the card's player apply it for them,
 * which is all a bot is left with (`botOptions`).
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameEvent, GameState, HandCardDef, TurnFrame } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef, readSeatPhase } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => catalog.cards.find((x) => x.name.startsWith(name))!;

const def = (name: string, text?: string): HandCardDef => {
  const c = card(name);
  const v = handCardDef(text === undefined ? c : { ...c, text });
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};

const turnOf = (state: GameState): TurnFrame => {
  const tf = state.frames.find((f) => f.kind === "turn");
  if (tf?.kind !== "turn") throw new Error("no turn");
  return tf;
};

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];
const seatOf = (engine: VtesEngine): string | undefined => engine.decision()?.seat;
const ofType = <T extends GameEvent["type"]>(state: GameState, type: T): Extract<GameEvent, { type: T }>[] =>
  state.eventLog.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** `seat`'s turn, in `phase`, with the hand defs `defs`. Every seat has a
 *  library, so no hunt or draw is forced. */
function game(defs: HandCardDef[], seat: string, phase: TurnFrame["phase"]): { engine: VtesEngine; state: GameState } {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  Object.assign(turnOf(state), {
    seat,
    phase,
    unlockDone: true,
    edgeDone: true,
    contestsDone: true,
    unlockAbilitiesDone: false,
    unlockOthersDone: [],
    masterActionsLeft: 1,
  });
  for (const s of state.seats) {
    s.library = [1, 2, 3].map((i) => ({ id: `${s.id}-L${i}`, name: `${s.id} Card ${i}` }));
  }
  return { engine: new VtesEngine(state, registryFor(state, testRegistry)), state };
}

/** A hand window of `name` for `seat`, raised as a card's would be. */
function openWindow(state: GameState, name: string, seat: string): void {
  state.frames.push({ kind: "choice", seat, cardName: name, cardId: "w1", key: "hand", params: { card: name }, optional: false });
}

describe("readSeatPhase (§13.2)", () => {
  it("reads the three cards' clauses, and keeps the clause's damage out of the card's window", () => {
    const deploy = def("Deploy the Hand");
    expect(deploy.seatCounter).toEqual({ name: "target", cap: 1 });
    expect(deploy.seatPhase?.whose).toBe("counter");
    expect(deploy.seatPhase?.clause).toMatch(/^During his or her unlock phase, a Methuselah with a target counter/);
    expect(deploy.seatPhase?.damage).toEqual({ amount: 2 });
    // The referendum's own window deals no damage: the clause isn't its.
    expect(deploy.modes.every((m) => m.damage === undefined)).toBe(true);
    expect(deploy.text).toBe(card("Deploy the Hand").text);

    const threat = def("Sabbat Threat");
    expect(threat.seatCounter).toEqual({ name: "threat", cap: 2 });
    expect(threat.seatPhase?.whose).toBe("counter");
    expect(threat.seatPhase?.damage).toBeUndefined();

    const awakening = def("Antediluvian Awakening");
    expect(awakening.seatPhase?.whose).toBe("each");
    expect(awakening.seatCounter).toBeUndefined();
    expect(awakening.staysInPlay).toBeDefined();
  });

  it("leaves every other phase clause refused, with today's reason", () => {
    const refused = (name: string, text?: string): string => {
      const c = card(name);
      const v = handCardDef(text === undefined ? c : { ...c, text });
      return "refused" in v ? v.refused : "accepted";
    };
    // Another seat's phase: the card's controller acts in someone else's turn.
    expect(refused("Ruins of Charizel")).toMatch(/^its player is asked nothing in another Methuselah's .*"your predator's discard phase"/);
    // The holder's own phase, but not the unlock phase.
    const master = card("Deploy the Hand").text.replace("During his or her unlock phase", "During his or her master phase");
    expect(refused("Deploy the Hand", master)).toMatch(/^its player is asked nothing in another Methuselah's/);
    // "Each Methuselah's" phase on a card that doesn't stay in play.
    const each = card("Sabbat Threat").text.replace(
      "Each Methuselah burns 1 pool for each threat counter he or she has during his or her unlock phase.",
      "During each Methuselah's unlock phase, that Methuselah burns 1 pool.",
    );
    expect(refused("Sabbat Threat", each)).toMatch(/^its player is asked nothing in another Methuselah's/);
  });

  it("refuses a cap it can't read, and reads nothing without a clause", () => {
    const text = card("Sabbat Threat").text.replace("never have more than two threat counters", "have no more than a few threat counters");
    expect(readSeatPhase(text).refused).toMatch(/^a cap on a Methuselah's counters the reader can't read: "A Methuselah may have no more than a few/);
    expect(readSeatPhase("Gain 1 pool.")).toEqual({});
    // A counter clause that names a different counter from the one given.
    expect(readSeatPhase("Each chosen Methuselah gets a target counter. Each Methuselah burns 1 pool for each threat counter he or she has during his or her unlock phase.")).toEqual({});
  });
});

// Bundle I's wave I9 built Deploy the Hand, the only card with this counter,
// so the hand-played card is its text under another name.
const DEPLOY = "Hand Deploy";
const deployDef = (): HandCardDef => ({ ...def("Deploy the Hand"), name: DEPLOY });
// Bundle J's wave J6 built Sabbat Threat, so it's the same here.
const THREAT = "Hand Threat";
const threatDef = (): HandCardDef => ({ ...def("Sabbat Threat"), name: THREAT });

describe("the seatCounter tool (§13.2)", () => {
  it("gives a counter up to the card's cap, and burns one only from a seat that has one", () => {
    const { engine, state } = game([threatDef()], "Alice", "minion");
    openWindow(state, THREAT, "Alice");
    const tool = (rest: string): string => `choice:${THREAT}:w1:hand:seatcounter:${rest}`;
    expect(ids(engine)).toEqual(expect.arrayContaining([tool("Alice:threat:+1"), tool("Bob:threat:+1"), tool("Carol:threat:+1")]));
    expect(ids(engine).filter((id) => id.endsWith(":-1") && id.includes("seatcounter"))).toEqual([]);

    engine.choose(tool("Bob:threat:+1"));
    engine.choose(tool("Bob:threat:+1"));
    expect(state.seats[1]!.counters).toEqual({ threat: { count: 2, card: THREAT, by: "Alice" } });
    // "A Methuselah may never have more than two threat counters."
    expect(ids(engine)).not.toContain(tool("Bob:threat:+1"));
    expect(ids(engine)).toContain(tool("Carol:threat:+1"));
    engine.choose(tool("Bob:threat:-1"));
    expect(state.seats[1]!.counters?.["threat"]?.count).toBe(1);
    engine.choose(tool("Bob:threat:-1"));
    expect(state.seats[1]!.counters).toBeUndefined();
    expect(ofType(state, "SeatCounterChanged").map((e) => [e.seat, e.delta])).toEqual([
      ["Bob", 1],
      ["Bob", 1],
      ["Bob", -1],
      ["Bob", -1],
    ]);
  });

  it("is offered only in the window of a card that gives the counter", () => {
    const { engine, state } = game([threatDef(), eachDef()], "Alice", "minion");
    openWindow(state, EACH, "Alice");
    // The window is there, and has other tools.
    expect(ids(engine)).toContain(`choice:${EACH}:w1:hand:done`);
    expect(ids(engine).filter((id) => id.includes("seatcounter"))).toEqual([]);
  });

  it("a card like Deploy the Hand gives one target counter at most", () => {
    const { engine, state } = game([deployDef()], "Alice", "minion");
    openWindow(state, DEPLOY, "Alice");
    engine.choose(`choice:${DEPLOY}:w1:hand:seatcounter:Carol:target:+1`);
    expect(ids(engine)).not.toContain(`choice:${DEPLOY}:w1:hand:seatcounter:Carol:target:+1`);
    // The referendum's window deals no damage.
    expect(ids(engine).filter((id) => id.includes(":hand:damage:"))).toEqual([]);
  });
});

describe("the window in a counter holder's own unlock phase (§13.2)", () => {
  /** Bob holds Alice's target counter; it is `seat`'s turn. */
  const held = (seat: string, phase: TurnFrame["phase"] = "unlock") => {
    const g = game([deployDef()], seat, phase);
    g.state.seats[1]!.counters = { target: { count: 1, card: DEPLOY, by: "Alice" } };
    return g;
  };
  const USE = `ability:${DEPLOY}:Bob-target:hand`;
  const HANDOVER = `ability:${DEPLOY}:Bob-target:handover`;
  const WIN = `choice:${DEPLOY}:Bob-target-counter:hand:`;

  it("is offered to the holder in their own unlock phase, once, and deals the clause's damage", () => {
    const { engine, state } = held("Bob");
    expect(seatOf(engine)).toBe("Bob");
    expect(ids(engine)).toEqual(expect.arrayContaining([USE, HANDOVER]));
    engine.choose(USE);
    expect(seatOf(engine)).toBe("Bob");
    // "… one of his or her ready minions, who takes 2 unpreventable damage."
    engine.choose(`${WIN}damage:W`);
    engine.choose(`${WIN}damage:W`);
    expect(ids(engine)).not.toContain(`${WIN}damage:W`);
    expect(ids(engine)).toContain(`${WIN}damage:M`);
    engine.choose(`${WIN}done`);
    // Latched for the phase: neither option comes back.
    expect(ids(engine)).not.toContain(USE);
    expect(ids(engine)).not.toContain(HANDOVER);
    const used = ofType(state, "HandToolUsed").find((e) => e.tool === "use")!;
    expect(used).toMatchObject({ seat: "Bob", card: DEPLOY, target: "seatCounter:target" });
    expect(used.onBehalfOf).toBeUndefined();
  });

  it("goes to the card's player on a handover, and the log says for whom", () => {
    const { engine, state } = held("Bob");
    engine.choose(HANDOVER);
    expect(seatOf(engine)).toBe("Alice");
    expect(ids(engine)).toContain(`${WIN}damage:W`);
    const used = ofType(state, "HandToolUsed").find((e) => e.tool === "use")!;
    expect(used).toMatchObject({ seat: "Alice", onBehalfOf: "Bob" });
  });

  it("leaves a bot holder only the handover", () => {
    const { engine, state } = held("Bob");
    const d = engine.decision()!;
    const kept = botOptions(state, registryFor(state, testRegistry), d.options).map((o) => o.id);
    expect(kept).toEqual([HANDOVER]);
  });

  it("is never offered in another seat's unlock phase, another phase, or once the counter is gone", () => {
    const seatCounterOpt = (engine: VtesEngine): string[] =>
      (engine.decision()?.options ?? []).filter((o) => o.kind === "useAbility" && o.source.startsWith("seatCounter:")).map((o) => o.id);
    // Alice's unlock phase: Bob isn't asked, and nobody is offered it.
    const alice = held("Alice");
    expect(seatOf(alice.engine)).not.toBe("Bob");
    expect(seatCounterOpt(alice.engine)).toEqual([]);
    // Bob's master phase.
    const master = held("Bob", "master");
    expect(seatCounterOpt(master.engine)).toEqual([]);
    // Bob's unlock phase with no counter.
    const gone = held("Bob");
    delete gone.state.seats[1]!.counters;
    expect(seatCounterOpt(gone.engine)).toEqual([]);
  });

  it("offers no handover when the holder is the card's player", () => {
    const { engine, state } = held("Bob");
    state.seats[1]!.counters = { target: { count: 1, card: DEPLOY, by: "Bob" } };
    expect(ids(engine)).toContain(USE);
    expect(ids(engine)).not.toContain(HANDOVER);
  });
});

// Bundle I's wave I8 built Antediluvian Awakening, the only card with this
// clause, so the hand-played card is its text under another name.
const EACH = "Hand Awakening";
const eachDef = (): HandCardDef => ({ ...def("Antediluvian Awakening"), name: EACH });

describe("a card like Antediluvian Awakening: each Methuselah's unlock phase (§13.2)", () => {
  const inPlay = (seat: string, phase: TurnFrame["phase"] = "unlock") => {
    const g = game([eachDef()], seat, phase);
    g.state.seats[0]!.permanents.push({ card: { id: "aa", name: EACH }, locked: false, usedThisPhase: false, statics: {}, tags: [] });
    return g;
  };
  const opt = (rest: string): string => `ability:${EACH}:aa:${rest}`;

  it("is offered to each other Methuselah in their own unlock phase, once", () => {
    const { engine, state } = inPlay("Bob");
    expect(seatOf(engine)).toBe("Bob");
    expect(ids(engine)).toEqual(expect.arrayContaining([opt("hand"), opt("handover")]));
    engine.choose(opt("hand"));
    expect(seatOf(engine)).toBe("Bob");
    // "… unless they burn a vampire they control … to burn this card."
    expect(ids(engine)).toEqual(
      expect.arrayContaining([
        `choice:${EACH}:aa:hand:pool:Bob:-1`,
        `choice:${EACH}:aa:hand:burn:W`,
        `choice:${EACH}:aa:hand:burncard:aa`,
      ]),
    );
    engine.choose(`choice:${EACH}:aa:hand:done`);
    expect(ids(engine)).not.toContain(opt("hand"));
    expect(ofType(state, "HandToolUsed").find((e) => e.tool === "use")).toMatchObject({ seat: "Bob", target: "aa" });
  });

  it("goes to its controller on a handover, and a bot gets only that", () => {
    const { engine, state } = inPlay("Carol");
    expect(botOptions(state, registryFor(state, testRegistry), engine.decision()!.options).map((o) => o.id)).toEqual([
      opt("handover"),
    ]);
    engine.choose(opt("handover"));
    expect(seatOf(engine)).toBe("Alice");
    expect(ofType(state, "HandToolUsed").find((e) => e.tool === "use")).toMatchObject({ seat: "Alice", onBehalfOf: "Carol" });
  });

  it("isn't offered to another seat outside its own unlock phase", () => {
    // Bob's master phase: Bob is asked, but not for the clause.
    const { engine } = inPlay("Bob", "master");
    expect(seatOf(engine)).toBe("Bob");
    expect(ids(engine)).not.toContain(opt("hand"));
    expect(ids(engine)).not.toContain(opt("handover"));
  });

  it("is still its controller's to use, with no handover", () => {
    const { engine } = inPlay("Alice");
    expect(seatOf(engine)).toBe("Alice");
    expect(ids(engine)).toContain(opt("hand"));
    expect(ids(engine)).not.toContain(opt("handover"));
  });
});
