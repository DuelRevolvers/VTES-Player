/**
 * Any card tables, step 3: hardening (docs/hand-play-design.md §9, step 3,
 * 0.12.33).
 *
 * The audit of lookups by name, the step 2 findings fixed, the requirement
 * words the def now carries, and the negative space of every §1 check. The
 * defs are made up, so no test changes the day a real card of the same
 * shape is built.
 */
import { describe, expect, it } from "vitest";
import registryJson from "../../src/cards/registry.json";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { CardRegistry } from "../../src/cards/types.ts";
import type {
  Agent,
  DecisionPoint,
  GameState,
  HandCardDef,
  LegalOption,
  PlayerView,
} from "../../src/engine/index.ts";
import { VtesEngine, deckGatedIndex, viewFor } from "../../src/engine/index.ts";
import { cardNamePattern, cardText, imageFor, rememberHandCards } from "../../src/ui/cardinfo.ts";
import type { DeckList, GameSetup } from "../../src/ui/decks.ts";
import { render } from "../../src/ui/render.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];
type ActionFrame = Extract<GameState["frames"][number], { kind: "action" }>;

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

const plays = (dp: DecisionPoint | null, card: string): string[] =>
  ids(dp).filter((id) => id.startsWith(`play:${card}:`));

const isWindow = (card: string) => (dp: DecisionPoint): boolean =>
  dp.options.some((o) => o.id.startsWith(`choice:${card}:`) && o.id.includes(":hand:"));

/**
 * Answer every decision the plain way until `until` holds: Pass where it is
 * offered, a hand strike and ending the press in combat (no combat card is
 * dealt here), and nothing else. Any other decision fails the test rather
 * than being answered by whatever comes first.
 */
function walkUntil(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer = ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id));
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

const actionFrame = (state: GameState): ActionFrame | undefined =>
  state.frames.find((f): f is ActionFrame => f.kind === "action");

const turnFrame = (state: GameState) => {
  const tf = state.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  return tf;
};

/** Put Alice in her master phase with one master action. */
function masterPhase(state: GameState): GameState {
  const tf = turnFrame(state);
  tf.phase = "master";
  tf.masterActionsLeft = 1;
  return state;
}

// ---------------------------------------------------------------------------
// 1. The audit: what the screen and the AI look up by name
// ---------------------------------------------------------------------------

/** The table as `render` draws it, from a hand-made state. */
function screen(state: GameState, dp: DecisionPoint | null, ashOpen: string | null = null): string {
  return render({
    cardTextPx: 15,
    seatFaces: {},
    localSeat: "Alice",
    ashOpen,
    canLeave: false,
    canChat: false,
    canModerate: true,
    moderation: null,
    chatColor: "#c9a227",
    chatSettingsOpen: false,
    emojiOpen: false,
    emojiCategory: "vtes",
    state,
    dp,
    eventFilter: "",
    canUndo: false,
    canRewind: true,
    omniscient: false,
    selectedCard: null,
    handOrder: [],
    settingsOpen: false,
    autoPass: {},
    aiSeats: {},
    thinking: false,
    waitingFor: null,
    notices: [],
    finished: null,
    aiDelayMs: 0,
    passTimeoutMs: 0,
    passClockMs: null,
    helpQuery: "",
    helpOpen: false,
    helpOpenSections: [],
  });
}

describe("the screen reads a hand card's printed face", () => {
  const scan = "https://static.krcg.org/card/handzoomtest.jpg";
  const card = "Hand Zoom Test";
  const text = "Choose a Methuselah. That Methuselah burns 1 pool.";

  it("NEGATIVE: before the table is drawn, a hand card is unknown to the screen", () => {
    expect(imageFor("Hand Never Dealt")).toBeNull();
    expect(cardText("Hand Never Dealt")).toBeNull();
  });

  it("the scan, the zoom text and the log link come from the def", () => {
    rememberHandCards({ cards: { [card]: def(card, ["Action"], [{}], { text, image: scan }) } });
    expect(imageFor(card)).toBe(scan);
    expect(cardText(card)).toBe(text);
    // The log's link pattern is rebuilt for the new name.
    expect(`Alice played ${card}.`.match(cardNamePattern())).toEqual([card]);
  });

  it("NEGATIVE: a def can never repaint a built card", () => {
    const built = cardText("Conditioning");
    rememberHandCards({ cards: { Conditioning: def("Conditioning", ["Action"], [{}], { text: "forged" }) } });
    expect(cardText("Conditioning")).toBe(built);
    expect(built).not.toBe("forged");
  });

  it("zooms a hand card in the hand and in the ash heap", () => {
    const state = handGame(def(card, ["Action"], [{}], { text, image: scan }));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    state.seats[0]!.ashHeap = [{ id: "h2", name: card }];
    const engine = engineFor(state);
    const html = screen(state, engine.decision(), "Alice");
    // Twice: once in the hand, once in the ash heap panel.
    const zooms = html.split(`data-zoom="${scan}"`).length - 1;
    expect(zooms).toBeGreaterThanOrEqual(2);
    expect(html).toContain(`alt="${card}"`);
  });

  it("a def saved with no scan still zooms, as text", () => {
    const bare = "Hand Bare Text";
    const state = handGame(def(bare, ["Action"], [{}], { text: "Gain 1 pool." }));
    state.seats[0]!.hand = [{ id: "h1", name: bare }];
    const html = screen(state, engineFor(state).decision());
    expect(html).toContain(`data-zoom="" data-name="${bare}"`);
    expect(cardText(bare)).toBe("Gain 1 pool.");
  });
});

describe("the deck-gated windows on a per-game registry", () => {
  // Rewritten 0.12.35 (§9.4 gap 1, item 6): a hand card's printed
  // after-resolution timing is read into its def, so it joins the index
  // exactly as a built card with that rule does. Before, no hand card
  // could, and these two tests pinned that gap.
  it("index the same built cards as the shared registry, plus exactly the hand cards whose timing is deck-gated", () => {
    const state = handGame(
      def("Hand Gated Reaction", ["Reaction"], [{}]),
      def("Hand Gated Modifier", ["Action Modifier"], [{}]),
      // "Only usable after a vampire successfully bleeds you." (card level)
      def("Hand After Bled", ["Reaction"], [{}], { timing: ["afterBledYou"] }),
      // "Only usable after resolution of a successful action." (one line)
      def("Hand After Action", ["Action Modifier"], [{}, { level: "superior", timing: ["afterSuccessfulAction"] }]),
    );
    const perGame = registryFor(state, testRegistry);
    expect(perGame).not.toBe(testRegistry);
    const mine = deckGatedIndex(perGame);
    const shared = deckGatedIndex(testRegistry);
    expect([...mine["action.afterResolution"]].sort()).toEqual(
      [...shared["action.afterResolution"], "Hand After Action", "Hand After Bled"].sort(),
    );
    expect([...mine["combat.damageResolution"]].sort()).toEqual([...shared["combat.damageResolution"]].sort());
    for (const w of ["action.afterResolution", "combat.damageResolution"] as const) {
      expect(mine[w].has("Hand Gated Reaction")).toBe(false);
      expect(mine[w].has("Hand Gated Modifier")).toBe(false);
    }
    // NEGATIVE: the shared index never learns a hand card.
    expect(shared["action.afterResolution"].has("Hand After Bled")).toBe(false);
  });

  it("NEGATIVE: a hand reaction never opens, or is played in, the after-resolution window unless it prints an after-resolution timing", () => {
    const card = "Hand Late Reaction";
    const state = handGame(def(card, ["Reaction"], [{}]));
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const windows: string[] = [];
    let bobOffered = 0;
    walkUntil(engine, (dp) => {
      windows.push(dp.window);
      if (dp.seat === "Bob") bobOffered += plays(dp, card).length;
      if (dp.window === "action.afterResolution") expect(plays(dp, card)).toEqual([]);
      return !actionFrame(state);
    });
    // The test walked the action: Bob was offered his reaction in it.
    expect(bobOffered).toBeGreaterThan(0);
    // Nobody at this table holds a card the window is for.
    expect(windows).not.toContain("action.afterResolution");
  });

  it("a hand reaction that prints an after-resolution timing opens the window for its holder, and is played only there", () => {
    const card = "Hand After Bled";
    // "Only usable after a vampire successfully bleeds you."
    const state = handGame(def(card, ["Reaction"], [{}], { timing: ["afterBledYou"] }));
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let beforeOffered = 0;
    const dp = walkUntil(engine, (d) => {
      if (d.window !== "action.afterResolution") beforeOffered += plays(d, card).length;
      return d.window === "action.afterResolution" && d.seat === "Bob";
    });
    // NEGATIVE: never offered before the action resolves.
    expect(beforeOffered).toBe(0);
    expect(plays(dp, card).length).toBeGreaterThan(0);
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success)).toBe(true);
    // Once open, every seat is asked (`anyAfterResolutionPlay`); Carol
    // holds no card of that name and is offered none.
    walkUntil(engine, (d) => {
      if (d.seat === "Carol") expect(plays(d, card)).toEqual([]);
      return !actionFrame(state);
    });
  });

  it("NEGATIVE: the same def on the table, held by no seat, opens no after-resolution window", () => {
    const card = "Hand After Bled";
    const state = handGame(def(card, ["Reaction"], [{}], { timing: ["afterBledYou"] }));
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const windows: string[] = [];
    walkUntil(engine, (d) => {
      windows.push(d.window);
      return !actionFrame(state);
    });
    expect(state.eventLog.some((e) => e.type === "ActionResolved" && e.success)).toBe(true);
    expect(windows).not.toContain("action.afterResolution");
  });
});

describe("the AI and a hand card", () => {
  it("survives seeing one: the heuristic reads option fields, never a handler", () => {
    const card = "Hand Seen By AI";
    const state = handGame(def(card, ["Action"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    const agent = new HeuristicAgent({ seed: 1 });
    const dp = engine.decision()!;
    expect(plays(dp, card).length).toBeGreaterThan(0);
    const picked = agent.decide(dp, dp.options, viewFor(state, dp.seat));
    expect(ids(dp)).toContain(picked);
    // And in the window itself.
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const w = walkUntil(engine, isWindow(card));
    expect(ids(w)).toContain(agent.decide(w, w.options, viewFor(state, w.seat)));
  });
});

describe("a bot is never offered a hand card or a hand tool (§4)", () => {
  const card = "Hand Bot Card";

  it("botOptions drops the hand plays and keeps every built one", () => {
    const state = handGame(def(card, ["Action"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    const dp = engine.decision()!;
    expect(plays(dp, card).length).toBeGreaterThan(0);
    const kept = botOptions(state, engine.registry, dp.options).map((o) => o.id);
    expect(kept.filter((id) => id.startsWith(`play:${card}:`))).toEqual([]);
    // Everything else is untouched.
    expect(kept).toEqual(ids(dp).filter((id) => !id.startsWith(`play:${card}:`)));
    expect(kept).toContain("bleed:V1");
  });

  it("in a hand window a bot is offered Done and nothing else", () => {
    const state = handGame(def(card, ["Action"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const w = walkUntil(engine, isWindow(card));
    expect(ids(w).length).toBeGreaterThan(1);
    expect(botOptions(state, engine.registry, w.options).map((o) => o.id)).toEqual([
      `choice:${card}:h1:hand:done`,
    ]);
  });

  it("NEGATIVE: a Whole cards only table, and a def named like a built card, are untouched", () => {
    const whole = threeSeatGame();
    const engine = new VtesEngine(whole, testRegistry);
    const dp = engine.decision()!;
    expect(botOptions(whole, testRegistry, dp.options)).toBe(dp.options);
    // "Conditioning" keeps its built handler, so its plays stay.
    const named = handGame(def("Conditioning", ["Action"], [{}]));
    const e2 = engineFor(named);
    const d2 = e2.decision()!;
    expect(botOptions(named, e2.registry, d2.options).map((o) => o.id)).toEqual(ids(d2));
  });

  // Through the transport, which is where every bot is asked.
  const cryptId = Object.values((registryJson as unknown as CardRegistry).entries).find(
    (e) => e.card.kind === "crypt",
  )!.card.id;
  const master = def("Hand Bot Master", ["Master"], [{}], { text: "Master.\nDo something." });
  const deck = (seat: string): DeckList => ({
    kind: "deck",
    seat,
    crypt: Array.from({ length: 12 }, () => ({ id: cryptId })),
    library: Array.from({ length: 60 }, () => master.name),
    handCards: [master],
  });
  const setup: GameSetup = {
    decks: ["Alice", "Bob", "Carol"].map(deck),
    seed: 3,
    maxTurns: 6,
    handPlay: true,
  };

  /** Records what it was offered against what the engine offered. */
  class Spy implements Agent {
    offered: LegalOption[][] = [];
    engineOffered: LegalOption[][] = [];
    decide(dp: DecisionPoint, options: LegalOption[], _view: PlayerView): string {
      this.offered.push(options);
      this.engineOffered.push(dp.options);
      return (options.find((o) => o.kind === "pass") ?? options.find((o) => o.id === "end") ?? options[0]!).id;
    }
  }

  it("a bot seat holding hand cards is never offered one (a seat taken over mid-game)", () => {
    const spy = new Spy();
    new LocalTransport({ setup, agents: { Alice: spy, Bob: spy, Carol: spy } });
    const handPlay = (o: LegalOption): boolean => o.kind === "playCard" && o.name === master.name;
    // The engine did offer the hand master, so the filter had work to do.
    expect(spy.engineOffered.some((opts) => opts.some(handPlay))).toBe(true);
    expect(spy.offered.some((opts) => opts.some(handPlay))).toBe(false);
  });

  it("a seat handed to a bot inside its own hand window can only close it", async () => {
    const t = new LocalTransport({ setup });
    // A person plays the hand master…
    for (let i = 0; ; i++) {
      if (i > 200) throw new Error("the hand master was never offered");
      const dp = t.decision()!;
      const play = dp.options.find((o) => o.kind === "playCard" && o.name === master.name);
      if (play) {
        await t.choose(play.id);
        break;
      }
      await t.choose((dp.options.find((o) => o.kind === "pass") ?? dp.options.find((o) => o.id === "end"))!.id);
    }
    let dp = t.decision()!;
    for (let i = 0; !isWindow(master.name)(dp); i++) {
      if (i > 50) throw new Error("the window never opened");
      await t.choose(dp.options.find((o) => o.kind === "pass")!.id);
      dp = t.decision()!;
    }
    expect(dp.options.length).toBeGreaterThan(1);
    // …and the seat is handed to the AI with the window open.
    const spy = new Spy();
    t.setAgent(dp.seat, spy);
    expect(spy.offered[0]!.map((o) => o.id)).toEqual([dp.options[0]!.id]);
    expect(spy.offered[0]![0]!.id.endsWith(":hand:done")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. Step 2's findings
// ---------------------------------------------------------------------------

describe("finding 3: Go-getter continues a hand action as if unblocked", () => {
  const card = "Hand Go Directed";
  const setup = (): GameState => {
    const state = handGame(def(card, ["Action"], [{ directed: true }]));
    Object.assign(state.seats[0]!.minions[0]!, {
      clan: "Ravnos",
      blood: 4,
      disciplines: { dom: "basic", obf: "superior" },
    });
    state.seats[0]!.hand = [
      { id: "h1", name: card },
      { id: "g1", name: "Go-getter" },
    ];
    return state;
  };

  /** Bob's W blocks Alice's directed action; the combat is fought out. */
  function blockedToAfterResolution(engine: VtesEngine, state: GameState): ActionFrame {
    runTrace(engine, [["Alice", `play:${card}:basic:V1:Bob:h1`]]);
    walkUntil(engine, (dp) => dp.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    walkUntil(engine, (dp) => dp.options.some((o) => o.id.startsWith("play:Go-getter:superior:")));
    const af = actionFrame(state)!;
    expect(af.resolvedSuccess).toBe(false);
    return af;
  }

  it("opens the window exactly once and finishes the action exactly once", () => {
    const state = setup();
    const engine = engineFor(state);
    blockedToAfterResolution(engine, state);
    const go = ids(engine.decision()).find((id) => id.startsWith("play:Go-getter:superior:"))!;
    engine.choose(go);
    let opened = 0;
    const w = walkUntil(engine, (dp) => {
      if (isWindow(card)(dp)) opened++;
      return isWindow(card)(dp);
    });
    expect(opened).toBe(1);
    expect(w.seat).toBe("Alice");
    expect(state.eventLog.filter((e) => e.type === "ActionContinued")).toHaveLength(1);
    // The window sits after the action, which is over.
    expect(actionFrame(state)).toBeUndefined();
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:pool:Bob:-1`]]);
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:done`]]);
    expect(state.seats[1]!.pool).toBe(9);
    // Finished once: the turn is still Alice's and back in her minion phase,
    // and the card is in her ash heap once.
    const next = engine.decision()!;
    expect(isWindow(card)(next)).toBe(false);
    expect(next.seat).toBe("Alice");
    expect(next.window).toBe("turn.minion");
    expect(state.frames.map((f) => f.kind)).toEqual(["turn"]);
    expect((state.seats[0]!.ashHeap ?? []).filter((c) => c.id === "h1")).toHaveLength(1);
  });

  it("a blocked hand BLEED continued as if unblocked gets its before-burn window, once", () => {
    // No card in the pool continues a BLEED as if unblocked (Go-getter is
    // not usable during one), so the flag is set by hand where a card would
    // set it: in the after-resolution window.
    const bleed = "Hand Go Bleed";
    const state = handGame(def(bleed, ["Action"], [{ directed: true, bleed: true }]));
    Object.assign(state.seats[0]!.minions[0]!, { clan: "Ravnos", blood: 4, disciplines: { obf: "superior" } });
    // Go-getter in hand is what opens Alice's after-resolution window.
    state.seats[0]!.hand = [
      { id: "h1", name: bleed },
      { id: "g1", name: "Go-getter" },
    ];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${bleed}:basic:V1:h1`]]);
    walkUntil(engine, (dp) => dp.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    walkUntil(engine, (dp) => dp.window === "action.afterResolution");
    // NEGATIVE: Go-getter is not usable during a bleed.
    expect(plays(engine.decision(), "Go-getter")).toEqual([]);
    const af = actionFrame(state)!;
    expect(af.resolvedSuccess).toBe(false);
    af.continueUnblocked = true;
    let opened = 0;
    const w = walkUntil(engine, (dp) => {
      if (isWindow(bleed)(dp)) opened++;
      return isWindow(bleed)(dp);
    });
    expect(opened).toBe(1);
    // Before the burn: Bob has burned nothing, and the bleed tool is live.
    expect(state.seats[1]!.pool).toBe(10);
    expect(ids(w)).toContain(`choice:${bleed}:h1:hand:bleed:+1`);
    runTrace(engine, [
      ["Alice", `choice:${bleed}:h1:hand:bleed:+1`],
      ["Alice", `choice:${bleed}:h1:hand:done`],
    ]);
    expect(state.seats[1]!.pool).toBe(8);
    const next = engine.decision()!;
    expect(isWindow(bleed)(next)).toBe(false);
    expect(state.eventLog.filter((e) => e.type === "ActionContinued")).toHaveLength(1);
  });
});

describe("found by the fuzz: an actor its player burns away in the window", () => {
  it("a bleed whose ally leaves play in the before-burn window FAILS (owner ruling)", () => {
    // Seed 5 of the hand-play fuzz: an ally bleeds by hand, and in the
    // before-burn window its player's blood tool takes its last life. Until
    // 0.12.33 the cost was then taken from a minion no longer in play,
    // which threw "unknown minion"; until 0.12.35 the bleed then resolved
    // as SUCCESSFUL, worth 0. The owner's ruling of December 6, 2026
    // (docs/hand-play-design.md §9.5, answer 1): an action whose acting
    // minion has left play by resolution fails, with no effect, and a cost
    // already paid stays paid. This one had paid nothing yet (p. 27: the
    // cost is paid on success).
    const card = "Hand Ally Bleed";
    const state = handGame(def(card, ["Action"], [{ directed: true, bleed: true }], { bloodCost: 1, poolCost: 1 }));
    state.seats[0]!.minions = [makeAlly("A1", "Alice", 2)];
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:A1:h1`]]);
    walkUntil(engine, isWindow(card));
    runTrace(engine, [
      ["Alice", `choice:${card}:h1:hand:blood:A1:-1`],
      ["Alice", `choice:${card}:h1:hand:blood:A1:-1`],
    ]);
    expect(state.seats[0]!.minions.some((m) => m.id === "A1")).toBe(false);
    const alicePool = state.seats[0]!.pool;
    expect(() => engine.choose(`choice:${card}:h1:hand:done`)).not.toThrow();
    // No cost was taken from anyone: not the blood, not Alice's pool.
    expect(state.eventLog.filter((e) => e.type === "BloodBurned" && e.minion !== "A1")).toEqual([]);
    expect(state.seats[0]!.pool).toBe(alicePool);
    // The action FAILED: no pool bled, no Edge, recorded unsuccessful.
    expect(state.seats[1]!.pool).toBe(10);
    expect(state.eventLog.some((e) => e.type === "EdgeTaken")).toBe(false);
    expect(state.eventLog.flatMap((e) => (e.type === "ActionResolved" ? [e.success] : []))).toEqual([false]);
    expect(actionFrame(state)).toBeUndefined();
    expect(engine.decision()!.seat).toBe("Alice");
  });
});

describe("finding 5: a political action offers every printed mode", () => {
  const card = "Hand Two-Mode Politics";
  const setup = (): GameState => {
    const state = handGame(
      def(card, ["Political Action"], [{ disciplines: ["dom"] }, { level: "superior", disciplines: ["dom"] }]),
    );
    state.seats[0]!.minions.push(makeMinion("V3", "Alice", { disciplines: { dom: "superior" } }));
    state.seats[0]!.hand = [{ id: "p1", name: card }];
    return state;
  };

  it("a superior vampire is offered both modes, a basic one only basic", () => {
    const dp = engineFor(setup()).decision();
    expect(plays(dp, card).sort()).toEqual([
      `play:${card}:basic:V1:p1`,
      `play:${card}:basic:V3:p1`,
      `play:${card}:superior:V3:p1`,
    ]);
  });

  it("the superior mode is the one announced", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:superior:V3:p1`]]);
    walkUntil(engine, () => actionFrame(state) !== undefined);
    expect(actionFrame(state)!.card!.mode).toBe("superior");
  });
});

// ---------------------------------------------------------------------------
// 3. The requirement words the def now carries
// ---------------------------------------------------------------------------

describe("capacity, vampire and non-sterile requirements", () => {
  const card = "Hand Requirement";
  const solo = (extra: Partial<HandCardDef>, minion = makeMinion("V1", "Alice")): GameState => {
    const state = handGame(def(card, ["Action"], [{}], extra));
    state.seats[0]!.minions = [minion];
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    return state;
  };
  const reason = (state: GameState) => engineFor(state).decision()!.unplayable?.["h1"];

  it("capacity N or more: refused below, offered at N", () => {
    expect(reason(solo({ requiresCapacity: 6, requiresVampire: true }))).toEqual({
      code: "capacity",
      detail: "6 or more",
    });
    const ok = solo({ requiresCapacity: 6, requiresVampire: true }, makeMinion("V1", "Alice", { capacity: 6 }));
    expect(plays(engineFor(ok).decision(), card)).toEqual([`play:${card}:basic:V1:h1`]);
  });

  it("capacity N or less: refused above, offered at N", () => {
    expect(reason(solo({ requiresMaxCapacity: 4, requiresVampire: true }))?.code).toBe("capacity");
    const ok = solo({ requiresMaxCapacity: 5, requiresVampire: true });
    expect(plays(engineFor(ok).decision(), card)).toEqual([`play:${card}:basic:V1:h1`]);
  });

  it("a vampire: an ally may not play it", () => {
    const ally = makeAlly("A1", "Alice", 3);
    expect(reason(solo({ requiresVampire: true }, ally))).toEqual({ code: "actor", detail: "vampire" });
    // NEGATIVE: without the requirement the ally may (p. 11).
    expect(plays(engineFor(solo({}, makeAlly("A1", "Alice", 3))).decision(), card)).toEqual([
      `play:${card}:basic:A1:h1`,
    ]);
  });

  it("non-sterile: a sterile vampire may not play it", () => {
    const sterile = makeMinion("V1", "Alice", { sterile: true });
    expect(reason(solo({ requiresNonSterile: true, requiresVampire: true }, sterile))).toEqual({
      code: "other",
      detail: "non-sterile",
    });
    expect(plays(engineFor(solo({ requiresNonSterile: true, requiresVampire: true })).decision(), card)).toEqual([
      `play:${card}:basic:V1:h1`,
    ]);
  });

  it("Black Hand: only a vampire whose crypt card carries the trait", () => {
    expect(reason(solo({ requiresBlackHand: true, requiresVampire: true }))).toEqual({
      code: "other",
      detail: "blackHand",
    });
    // Mosfair's crypt spec carries the tag (wave 130), on his own entry.
    const mosfair = makeMinion("V1", "Alice", { name: "Mosfair (G4)" });
    const entry = testRegistry["Mosfair (G4)"]!.cryptEntry!();
    mosfair.attached.push({
      card: { id: "V1", name: "Mosfair (G4)" },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: entry.statics,
      tags: entry.tags,
    });
    const ok = solo({ requiresBlackHand: true, requiresVampire: true }, mosfair);
    expect(plays(engineFor(ok).decision(), card)).toEqual([`play:${card}:basic:V1:h1`]);
  });

  it("every Black Hand vampire in the pool carries the tag the requirement reads", () => {
    // The requirement is only as good as the tag: a Black Hand vampire
    // admitted without it would be refused every Black Hand card.
    const reg = registryJson as unknown as CardRegistry;
    const blackHand = Object.values(reg.entries).filter(
      (e) => e.card.kind === "crypt" && /\bBlack Hand\b/.test(e.card.cardText),
    );
    expect(blackHand.length).toBeGreaterThan(0);
    for (const e of blackHand) {
      expect(testRegistry[e.card.name]?.cryptEntry?.().tags, e.card.name).toContain("blackHand");
    }
  });

  it("a master's capacity floor is on a ready vampire its Methuselah controls", () => {
    const m = "Hand Big Master";
    const state = masterPhase(handGame(def(m, ["Master"], [{}], { requiresCapacity: 7, text: "Master.\nX." })));
    state.seats[0]!.hand = [{ id: "m1", name: m }];
    const engine = engineFor(state);
    expect(plays(engine.decision(), m)).toEqual([]);
    expect(engine.decision()!.unplayable?.["m1"]?.code).toBe("capacity");
    state.seats[0]!.minions.push(makeMinion("V7", "Alice", { capacity: 7, blood: 7 }));
    expect(plays(engine.decision(), m)).toEqual([`play:${m}:-:m1`]);
  });
});

// ---------------------------------------------------------------------------
// 4. The negative space of every §1 check
// ---------------------------------------------------------------------------

describe("§1: when a hand card can be played (its type)", () => {
  it("an action is not played in the master phase", () => {
    const card = "Hand Wrong Phase Action";
    const state = masterPhase(handGame(def(card, ["Action"], [{}])));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const dp = engineFor(state).decision()!;
    expect(plays(dp, card)).toEqual([]);
    expect(dp.unplayable?.["h1"]?.code).toBe("window");
  });

  it("an action modifier is not played with no action", () => {
    const card = "Hand Idle Modifier";
    const state = handGame(def(card, ["Action Modifier"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const dp = engineFor(state).decision()!;
    expect(plays(dp, card)).toEqual([]);
    expect(dp.unplayable?.["h1"]?.code).toBe("window");
  });

  it("a reaction is not played on its player's own turn with no action", () => {
    const card = "Hand Idle Reaction";
    const state = handGame(def(card, ["Reaction"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const dp = engineFor(state).decision()!;
    expect(plays(dp, card)).toEqual([]);
    expect(dp.unplayable?.["h1"]?.code).toBe("window");
  });

  it("an action modifier/reaction is a modifier for the actor and a reaction for anyone else", () => {
    const card = "Hand Either Way";
    const state = handGame(def(card, ["Action Modifier", "Reaction"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const seen = { alice: new Set<string>(), bob: new Set<string>() };
    walkUntil(engine, (dp) => {
      for (const id of plays(dp, card)) (dp.seat === "Alice" ? seen.alice : seen.bob).add(id);
      return !actionFrame(state);
    });
    expect([...seen.alice].every((id) => id.includes(":V1:") && id.endsWith(":h1"))).toBe(true);
    expect([...seen.alice].some((id) => id.includes(":modifier:"))).toBe(true);
    expect([...seen.alice].some((id) => id.includes(":reaction:"))).toBe(false);
    expect([...seen.bob].some((id) => id.includes(":reaction:"))).toBe(true);
    expect([...seen.bob].some((id) => id.includes(":modifier:"))).toBe(false);
  });

  it("a political action is not called by a locked vampire", () => {
    const card = "Hand Locked Politics";
    const state = handGame(def(card, ["Political Action"], [{}]));
    state.seats[0]!.minions[0]!.locked = true;
    state.seats[0]!.hand = [{ id: "p1", name: card }];
    const dp = engineFor(state).decision()!;
    expect(plays(dp, card)).toEqual([]);
    expect(dp.unplayable?.["p1"]).toBeDefined();
  });

  it("the acting minion locks as the action is announced (p. 25)", () => {
    const card = "Hand Lock Check";
    const state = handGame(def(card, ["Action"], [{}]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    walkUntil(engine, () => actionFrame(state) !== undefined);
    expect(state.seats[0]!.minions[0]!.locked).toBe(true);
    const i = state.eventLog.findIndex((e) => e.type === "ActionAnnounced");
    expect(state.eventLog[i - 1]).toEqual({ type: "MinionLocked", minion: "V1" });
  });
});

describe("§1: what a hand card costs", () => {
  it("an action whose pool cost can't be paid", () => {
    const card = "Hand Dear Action";
    const state = handGame(def(card, ["Action"], [{}], { poolCost: 11 }));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const dp = engineFor(state).decision()!;
    expect(plays(dp, card)).toEqual([]);
    expect(dp.unplayable?.["h1"]?.code).toBe("cost");
  });

  it("an action whose blood cost can't be paid, and can at exactly the cost", () => {
    const card = "Hand Bloody Action";
    const state = handGame(def(card, ["Action"], [{}], { bloodCost: 3 }));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    expect(engine.decision()!.unplayable?.["h1"]?.code).toBe("cost");
    state.seats[0]!.minions[0]!.blood = 3;
    expect(plays(engine.decision(), card)).toEqual([`play:${card}:basic:V1:h1`]);
  });

  it("a master whose pool cost can't be paid", () => {
    const card = "Hand Dear Master";
    const state = masterPhase(handGame(def(card, ["Master"], [{}], { poolCost: 11, text: "Master.\nX." })));
    state.seats[0]!.hand = [{ id: "m1", name: card }];
    const dp = engineFor(state).decision()!;
    expect(plays(dp, card)).toEqual([]);
    expect(dp.unplayable?.["m1"]?.code).toBe("cost");
  });

  it("a reaction's blood cost is paid by the reacting minion", () => {
    const card = "Hand Bloody Reaction";
    const state = handGame(def(card, ["Reaction"], [{}], { bloodCost: 3 }));
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const seen = new Set<string>();
    walkUntil(engine, (dp) => {
      for (const id of plays(dp, card)) seen.add(id);
      return !actionFrame(state);
    });
    // W has 3 blood, M has 2: only W can pay.
    expect([...seen]).toEqual([`play:${card}:basic:W:b1`]);
  });
});

describe("§1: who can play a hand card", () => {
  const solo = (extra: Partial<HandCardDef>, mode: Partial<HandMode> = {}): DecisionPoint => {
    const card = "Hand Who";
    const state = handGame(def(card, ["Action"], [mode], extra));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const dp = engineFor(state).decision()!;
    expect(plays(dp, card)).toEqual([]);
    return dp;
  };

  it("a missing Discipline", () => {
    expect(solo({}, { disciplines: ["pot"] }).unplayable?.["h1"]?.code).toBe("discipline");
  });

  it("only basic where the mode needs superior", () => {
    expect(solo({}, { level: "superior", disciplines: ["dom"] }).unplayable?.["h1"]?.code).toBe("discipline");
  });

  it("every icon on a two-icon line (p. 7)", () => {
    expect(solo({}, { disciplines: ["dom", "pot"] }).unplayable?.["h1"]?.code).toBe("discipline");
  });

  it("a clan requirement", () => {
    expect(solo({ requiresClans: ["Ventrue"] }).unplayable?.["h1"]).toEqual({ code: "clan", detail: "Ventrue" });
  });

  it("a sect requirement", () => {
    expect(solo({ requiresSects: ["Sabbat"] }).unplayable?.["h1"]).toEqual({ code: "sect", detail: "sabbat" });
  });

  it("a title requirement, and any title", () => {
    expect(solo({ requiresTitles: ["prince"] }).unplayable?.["h1"]?.code).toBe("title");
    expect(solo({ requiresTitled: true }).unplayable?.["h1"]).toEqual({ code: "title", detail: "any title" });
  });

  it("each requirement is met by a vampire who has it", () => {
    const card = "Hand Who Met";
    const state = handGame(
      def(card, ["Action"], [{ level: "superior", disciplines: ["dom"] }], {
        requiresClans: ["Ventrue"],
        requiresSects: ["Camarilla"],
        requiresTitles: ["prince"],
      }),
    );
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    state.seats[0]!.minions.push(
      makeMinion("V9", "Alice", {
        disciplines: { dom: "superior" },
        clan: "Ventrue",
        sect: "camarilla",
        title: "prince",
      }),
    );
    expect(plays(engineFor(state).decision(), card)).toEqual([`play:${card}:superior:V9:h1`]);
  });

  it("a magaji requirement: met by a Laibon magaji, refused to a plain Laibon (§9.7, 0.12.47)", () => {
    const card = "Hand Magaji";
    const state = handGame(def(card, ["Action"], [{}], { requiresTitles: ["magaji"] }));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    state.seats[0]!.minions.push(makeMinion("V8", "Alice", { sect: "laibon", title: null }));
    state.seats[0]!.minions.push(makeMinion("V9", "Alice", { sect: "laibon", title: "magaji" }));
    expect(plays(engineFor(state).decision(), card)).toEqual([`play:${card}:basic:V9:h1`]);
  });

  it("a Seraph requirement: met only by a vampire whose crypt entry carries the tag (§9.7, 0.12.48)", () => {
    const card = "Hand Seraph";
    const state = handGame(def(card, ["Action"], [{}], { requiresTag: "seraph" }));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const tagged = makeMinion("V9", "Alice", {});
    tagged.attached.push({
      card: { id: "V9", name: "Tagged" },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["seraph"],
    });
    state.seats[0]!.minions.push(tagged);
    expect(plays(engineFor(state).decision(), card)).toEqual([`play:${card}:basic:V9:h1`]);
  });

  it("a requirement on a reaction is the reacting minion's", () => {
    const card = "Hand Clan Reaction";
    const state = handGame(def(card, ["Reaction"], [{}], { requiresClans: ["Nosferatu"] }));
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    state.seats[1]!.minions[1]!.clan = "Nosferatu"; // M
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const seen = new Set<string>();
    walkUntil(engine, (dp) => {
      for (const id of plays(dp, card)) seen.add(id);
      return !actionFrame(state);
    });
    expect([...seen]).toEqual([`play:${card}:basic:M:b1`]);
  });

  it("a requirement on a modifier is the acting minion's", () => {
    const card = "Hand Sect Modifier";
    const state = handGame(def(card, ["Action Modifier"], [{}], { requiresSects: ["Sabbat"] }));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let asked = 0;
    walkUntil(engine, (dp) => {
      if (dp.seat === "Alice") {
        asked++;
        expect(plays(dp, card)).toEqual([]);
        expect(dp.unplayable?.["h1"]).toBeDefined();
      }
      return !actionFrame(state);
    });
    expect(asked).toBeGreaterThan(0);
  });

  it("a requirement on a political action is the caller's", () => {
    const card = "Hand Titled Politics";
    const state = handGame(def(card, ["Political Action"], [{}], { requiresTitled: true }));
    state.seats[0]!.hand = [{ id: "p1", name: card }];
    const engine = engineFor(state);
    expect(engine.decision()!.unplayable?.["p1"]?.code).toBe("title");
    state.seats[0]!.minions[0]!.title = "primogen";
    expect(plays(engine.decision(), card)).toEqual([`play:${card}:basic:V1:p1`]);
  });
});
