/**
 * Any card tables: a hand card's limit on its own plays is ENFORCED (owner
 * answer 7, docs/hand-play-design.md §9.5; built 0.12.36), through the
 * built rules where one spells the limit (`oncePerGameByName`,
 * `oncePerTurnPerVampire`) and through `withHandLimits` where none does.
 *
 * Every limit test has a positive control beside it: the same board lets
 * through a play the limit does not count (another vampire, another seat,
 * another line, another turn).
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameEvent, GameState, HandCardDef, HandLimit } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef, readLimits } from "../../src/ui/handcards.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];

function def(
  name: string,
  types: string[],
  modes: Array<Partial<HandMode>>,
  limits: HandLimit[],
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
    ...(limits.length > 0 ? { limits } : {}),
    text: "",
  };
}

function handGame(d: HandCardDef): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: { [d.name]: d } };
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const offered = (dp: DecisionPoint, card: string): boolean =>
  dp.options.some((o) => o.kind === "playCard" && o.card === card);

/** Pass, strike, end the press or say Done until `until` holds. */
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

const actionGone = (state: GameState) => (dp: DecisionPoint): boolean =>
  !state.frames.some((f) => f.kind === "action") && dp.seat === "Alice" && dp.window === "turn.minion";

function played(name: string, cardId: string, seat: string, minion: string | null, mode: "basic" | "superior" | null = "basic"): GameEvent {
  return { type: "CardPlayed", cardId, name, seat, minion, mode };
}

function masterPhase(s: GameState, actionsLeft: number): void {
  const tf = s.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture has no turn frame");
  tf.phase = "master";
  tf.masterActionsLeft = actionsLeft;
}

// ---------------------------------------------------------------------------
// The reader: what the real cards print
// ---------------------------------------------------------------------------

describe("reading a limit on the card's own plays", () => {
  const catalog = catalogFile as unknown as CatalogFile;
  const card = (name: string): CatalogCard => {
    const c = catalog.cards.find((x) => x.name === name);
    if (!c) throw new Error(`not in the catalogue: ${name}`);
    return c;
  };
  const limitsOf = (name: string): HandLimit[] | undefined => {
    const v = handCardDef(card(name));
    if (!("def" in v) || !v.def) throw new Error(`${name} refused: ${"refused" in v ? v.refused : "?"}`);
    return v.def.limits;
  };

  it.each<[string, HandLimit[]]>([
    ["Domain of Evernight", [{ scope: "turn", per: "vampire", level: "superior" }]],
    ["Instantaneous Transformation", [{ scope: "turn", per: "vampire", level: "superior" }]],
    ["Dream World", [{ scope: "turn", per: "table", level: "superior" }]],
    ["Forced March", [{ scope: "turn", per: "vampire" }]],
    ["Fortschritt Library", [{ scope: "game", per: "table" }]],
    ["Great Symposium", [{ scope: "game", per: "table" }]],
    ["Out of Control", [{ scope: "game", per: "table" }]],
    ["Tajdid", [{ scope: "game", per: "table" }]],
    ["Hide the Heart", [{ scope: "action", per: "table", level: "basic", disciplines: ["val"] }]],
    ["Hive Mind", [{ scope: "turn", per: "table", level: "basic", disciplines: ["san"] }]],
    ["Patronage", [{ scope: "turn", per: "seat" }]],
    ["Siphon", [{ scope: "turn", per: "table" }]],
  ])("%s", (name, want) => {
    expect(limitsOf(name)).toEqual(want);
  });

  // Retribution is refused since 0.12.55 for its damage outside a strike;
  // its limit sentence still reads the same.
  it("Retribution's limit, read from its text", () => {
    const text = catalog.cards.find((c) => c.name === "Retribution")!.text;
    expect(readLimits("Retribution", text)).toEqual({ limits: [{ scope: "game", per: "seat" }] });
  });

  it("NEGATIVE: a card with no such sentence has no limits", () => {
    expect(limitsOf("Scarlet Lore")).toBeUndefined();
  });

  it("NEGATIVE: a limit naming another card, or one it can't parse, is refused, not guessed", () => {
    expect(readLimits("Foo", "Only one Bar can be played each turn.")).toHaveProperty("refused");
    expect(readLimits("Foo", "Only one Foo can be played while a referendum is called.")).toHaveProperty("refused");
    expect(readLimits("Foo", "No more Foos can be played this game.")).toHaveProperty("refused");
    expect(readLimits("Foo", "Gain 1 pool.")).toEqual({ limits: [] });
  });
});

// ---------------------------------------------------------------------------
// Enforced through the built rules
// ---------------------------------------------------------------------------

describe("once in a game, by the whole table (the built oncePerGameByName)", () => {
  const MASTER = "Hand Once Master";
  const board = (limits: HandLimit[]): GameState => {
    const s = handGame(def(MASTER, ["Master"], [{}], limits));
    s.seats[0]!.hand = [
      { id: "m1", name: MASTER },
      { id: "m2", name: MASTER },
    ];
    masterPhase(s, 2);
    return s;
  };

  it("a second copy is refused with code limit once the first is played", () => {
    const s = board([{ scope: "game", per: "table" }]);
    const engine = engineFor(s);
    const first = engine.decision()!;
    expect(offered(first, "m1")).toBe(true);
    expect(offered(first, "m2")).toBe(true);
    engine.choose(first.options.find((o) => o.kind === "playCard" && o.card === "m1")!.id);
    const dp = walk(engine, (d) => d.seat === "Alice" && d.window === "turn.master");
    expect(offered(dp, "m2")).toBe(false);
    expect(dp.unplayable?.["m2"]).toEqual({ code: "limit", detail: "once per game" });
  });

  it("another Methuselah's play counts: the table's limit", () => {
    const s = board([{ scope: "game", per: "table" }]);
    s.eventLog.push(played(MASTER, "x1", "Bob", null, "basic"));
    const dp = engineFor(s).decision()!;
    expect(dp.unplayable?.["m1"]?.code).toBe("limit");
  });

  it("CONTROL: with no limit both copies are played", () => {
    const s = board([]);
    const engine = engineFor(s);
    engine.choose(engine.decision()!.options.find((o) => o.kind === "playCard" && o.card === "m1")!.id);
    const dp = walk(engine, (d) => d.seat === "Alice" && d.window === "turn.master");
    expect(offered(dp, "m2")).toBe(true);
  });
});

describe("once a turn per vampire, on an action modifier (the built oncePerTurnPerVampire)", () => {
  const MOD = "Hand March";
  const board = (limits: HandLimit[]): GameState => {
    const s = handGame(def(MOD, ["Action Modifier"], [{ disciplines: ["dom"] }], limits));
    s.seats[0]!.minions.push(makeMinion("V2", "Alice", { disciplines: { dom: "basic" } }));
    s.seats[0]!.hand = [
      { id: "h1", name: MOD },
      { id: "h2", name: MOD },
    ];
    return s;
  };
  /** V1 bleeds and plays h1; the action is walked to its end. */
  const firstAction = (s: GameState): VtesEngine => {
    const engine = engineFor(s);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === `play:${MOD}:basic:V1:h1`));
    runTrace(engine, [["Alice", `play:${MOD}:basic:V1:h1`]]);
    walk(engine, actionGone(s));
    return engine;
  };

  it("the same vampire's second action this turn can't play it; another vampire's can", () => {
    const s = board([{ scope: "turn", per: "vampire" }]);
    const engine = firstAction(s);
    // A second action by V1 this turn (as if something had unlocked it).
    s.seats[0]!.minions[0]!.locked = false;
    // A hunt: V1 has bled once this turn already.
    runTrace(engine, [["Alice", "hunt:V1"]]);
    // The first decision at which h2 is either offered or refused for
    // something other than its window: where the control plays it.
    const dp = walk(
      engine,
      (d) => d.seat === "Alice" && (offered(d, "h2") || (d.unplayable?.["h2"]?.code ?? "window") !== "window"),
    );
    expect(offered(dp, "h2")).toBe(false);
    expect(dp.unplayable?.["h2"]).toEqual({ code: "limit", detail: "once each turn" });
  });

  it("CONTROL: another vampire's action this turn may play it", () => {
    const s = board([{ scope: "turn", per: "vampire" }]);
    const engine = firstAction(s);
    runTrace(engine, [["Alice", "bleed:V2"]]);
    walk(engine, (d) => d.options.some((o) => o.id === `play:${MOD}:basic:V2:h2`));
  });

  it("CONTROL: with no limit V1's second action may play it", () => {
    const s = board([]);
    const engine = firstAction(s);
    s.seats[0]!.minions[0]!.locked = false;
    runTrace(engine, [["Alice", "hunt:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === `play:${MOD}:basic:V1:h2`));
  });
});

// ---------------------------------------------------------------------------
// Enforced by withHandLimits (no built rule spells these)
// ---------------------------------------------------------------------------

describe("once a turn by the whole table, on an action card (Siphon's shape)", () => {
  const ACT = "Hand Siphon";
  const board = (): GameState => {
    const s = handGame(def(ACT, ["Action"], [{ stealth: 1 }], [{ scope: "turn", per: "table" }]));
    s.seats[0]!.minions.push(makeMinion("V2", "Alice", { disciplines: { dom: "basic" } }));
    s.seats[0]!.hand = [
      { id: "a1", name: ACT },
      { id: "a2", name: ACT },
    ];
    return s;
  };

  it("after one is played this turn, the next is refused with code limit", () => {
    const s = board();
    const engine = engineFor(s);
    runTrace(engine, [["Alice", `play:${ACT}:basic:V1:a1`]]);
    const dp = walk(engine, actionGone(s));
    expect(offered(dp, "a2")).toBe(false);
    expect(dp.unplayable?.["a2"]).toEqual({ code: "limit", detail: "once each turn" });
  });

  it("CONTROL: a play on an earlier turn does not count", () => {
    const s = board();
    s.eventLog.push(played(ACT, "x1", "Alice", "V1"), { type: "TurnBegan", seat: "Alice", turnNumber: 1 });
    expect(offered(engineFor(s).decision()!, "a1")).toBe(true);
  });

  it("p. 16: a cancelled action card may be played again", () => {
    const s = board();
    s.eventLog.push({ type: "TurnBegan", seat: "Alice", turnNumber: 1 }, played(ACT, "x1", "Alice", "V1"));
    expect(engineFor(s).decision()!.unplayable?.["a1"]?.code).toBe("limit");
    s.eventLog.push({ type: "CardCanceled", cardId: "x1" } as GameEvent);
    expect(offered(engineFor(s).decision()!, "a1")).toBe(true);
  });
});

describe("once a turn per Methuselah (Patronage's and Retribution's shape)", () => {
  const ACT = "Hand Patronage";
  const board = (): GameState => {
    const s = handGame(def(ACT, ["Action"], [{ stealth: 1 }], [{ scope: "turn", per: "seat" }]));
    s.seats[0]!.hand = [{ id: "a1", name: ACT }];
    s.eventLog.push({ type: "TurnBegan", seat: "Alice", turnNumber: 1 });
    return s;
  };

  it("NEGATIVE: the seat's own play this turn refuses it", () => {
    const s = board();
    s.eventLog.push(played(ACT, "x1", "Alice", "V1"));
    expect(engineFor(s).decision()!.unplayable?.["a1"]).toEqual({ code: "limit", detail: "once each turn per Methuselah" });
  });

  it("CONTROL: another seat's play this turn does not", () => {
    const s = board();
    s.eventLog.push(played(ACT, "x1", "Bob", "W"));
    expect(offered(engineFor(s).decision()!, "a1")).toBe(true);
  });
});

describe("one line limited, at a level (Dream World's and Hive Mind's shape)", () => {
  const ACT = "Hand Hive";
  const board = (): GameState => {
    const s = handGame(
      def(ACT, ["Action"], [{ disciplines: ["dom"] }, { level: "superior", disciplines: ["dom"] }], [
        { scope: "turn", per: "table", level: "basic", disciplines: ["dom"] },
      ]),
    );
    s.seats[0]!.minions[0]!.disciplines = { dom: "superior" };
    s.seats[0]!.hand = [{ id: "a1", name: ACT }];
    s.eventLog.push({ type: "TurnBegan", seat: "Alice", turnNumber: 1 });
    return s;
  };

  it("a basic play spends the basic line only; the superior line stays", () => {
    const s = board();
    s.eventLog.push(played(ACT, "x1", "Alice", "V1", "basic"));
    const dp = engineFor(s).decision()!;
    expect(ids(dp)).not.toContain(`play:${ACT}:basic:V1:a1`);
    expect(ids(dp)).toContain(`play:${ACT}:superior:V1:a1`);
  });

  it("CONTROL: a superior play does not spend the basic line", () => {
    const s = board();
    s.eventLog.push(played(ACT, "x1", "Alice", "V1", "superior"));
    const dp = engineFor(s).decision()!;
    expect(ids(dp)).toContain(`play:${ACT}:basic:V1:a1`);
  });

  it("NEGATIVE: a minion with only the basic line left is refused with code limit", () => {
    const s = board();
    s.seats[0]!.minions[0]!.disciplines = { dom: "basic" };
    s.eventLog.push(played(ACT, "x1", "Alice", "V1", "basic"));
    expect(engineFor(s).decision()!.unplayable?.["a1"]).toEqual({ code: "limit", detail: "once each turn at [dom]" });
  });
});

describe("once a turn per vampire at superior (Domain of Evernight's shape)", () => {
  const MOD = "Hand Evernight";
  const board = (): GameState => {
    const s = handGame(
      def(MOD, ["Action Modifier"], [{ disciplines: ["dom"] }, { level: "superior", disciplines: ["dom"] }], [
        { scope: "turn", per: "vampire", level: "superior" },
      ]),
    );
    s.seats[0]!.minions[0]!.disciplines = { dom: "superior" };
    s.seats[0]!.minions.push(makeMinion("V2", "Alice", { disciplines: { dom: "superior" } }));
    s.seats[0]!.hand = [{ id: "h1", name: MOD }];
    s.eventLog.push({ type: "TurnBegan", seat: "Alice", turnNumber: 1 });
    return s;
  };
  const modifierStep = (engine: VtesEngine, minion: string): DecisionPoint => {
    runTrace(engine, [["Alice", `bleed:${minion}`]]);
    return walk(engine, (d) => d.options.some((o) => o.id === `play:${MOD}:basic:${minion}:h1`));
  };

  it("NEGATIVE: the vampire that played it at superior this turn has only the basic line", () => {
    const s = board();
    s.eventLog.push(played(MOD, "x1", "Alice", "V1", "superior"));
    const dp = modifierStep(engineFor(s), "V1");
    expect(ids(dp)).not.toContain(`play:${MOD}:superior:V1:h1`);
  });

  it("CONTROL: another vampire keeps the superior line", () => {
    const s = board();
    s.eventLog.push(played(MOD, "x1", "Alice", "V1", "superior"));
    const dp = modifierStep(engineFor(s), "V2");
    expect(ids(dp)).toContain(`play:${MOD}:superior:V2:h1`);
  });
});

describe("once an action at one Discipline line, by the whole table (Hide the Heart's shape)", () => {
  const REA = "Hand Heart";
  const board = (limits: HandLimit[]): GameState => {
    const s = handGame(
      def(
        REA,
        ["Reaction"],
        [
          { disciplines: ["aus"] },
          { disciplines: ["dom"] },
          { level: "superior", disciplines: ["dom"] },
        ],
        limits,
      ),
    );
    const bob = s.seats[1]!;
    bob.minions[0]!.disciplines = { dom: "superior", aus: "basic" };
    bob.minions[1]!.disciplines = { dom: "superior", aus: "basic" };
    bob.hand = [
      { id: "b1", name: REA },
      { id: "b2", name: REA },
    ];
    return s;
  };
  /** Alice bleeds Bob; W reacts with b1 at basic [dom]; then M's turn to react. */
  const secondReaction = (s: GameState): DecisionPoint => {
    const engine = engineFor(s);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === `play:${REA}:basic:W:dom:b1`));
    runTrace(engine, [["Bob", `play:${REA}:basic:W:dom:b1`]]);
    return walk(engine, (d) => d.seat === "Bob" && d.options.some((o) => o.id.startsWith(`play:${REA}:`) && o.id.includes(":M:")));
  };

  it("NEGATIVE: once a [dom] basic is played this action, no minion may play that line", () => {
    const dp = secondReaction(board([{ scope: "action", per: "table", level: "basic", disciplines: ["dom"] }]));
    expect(ids(dp)).not.toContain(`play:${REA}:basic:M:dom:b2`);
    // The other lines are not limited.
    expect(ids(dp)).toContain(`play:${REA}:basic:M:aus:b2`);
    expect(ids(dp)).toContain(`play:${REA}:superior:M:dom2:b2`);
  });

  it("CONTROL: with no limit, the second minion may play the [dom] basic line", () => {
    const dp = secondReaction(board([]));
    expect(ids(dp)).toContain(`play:${REA}:basic:M:dom:b2`);
  });

  it("CONTROL: a play in an earlier action does not count", () => {
    const s = board([{ scope: "action", per: "table", level: "basic", disciplines: ["dom"] }]);
    s.eventLog.push({ ...played(REA, "x1", "Bob", "W", "basic"), variant: "dom" } as GameEvent);
    const engine = engineFor(s);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === `play:${REA}:basic:W:dom:b1`));
  });
});
