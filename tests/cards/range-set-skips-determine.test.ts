/**
 * Setting the range skips the Determine Range step (docs/hand-play-design.md
 * §14.17.5, built 0.13.55).
 *
 * High Ground (100925), Sniper Rifle (101816), Omael Kuman (101320), Target
 * Head (101939), Immortal Grapple (100959), the hand `range` tool and
 * Cailean (G2) by hand.
 *
 * Every one carries the same ruling: "Once the range is set, no other effect
 * can be used to reset the range that round, but other pre-range effects can
 * be played afterwards. Skip the Determine Range step for that round"
 * [RTR 19970630] [ANK 20180720], and "if another effect was already setting
 * that round's range, that effect has priority" [PIB 20120214].
 *
 * For each: (a) no Determine Range step follows the set, pinned by the step
 * with a positive control where the range was not set and a maneuver IS
 * offered; (b) another pre-range effect is still played after it; (c) a
 * second set-the-range option is refused while the mark is set, pinned by
 * clearing the mark alone on the same decision; (d) the mark clears at the
 * next round, which has its Determine Range step again.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { CombatFrame, DecisionPoint, GameState, HandCardDef, HandVampireDef, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { RANGE_ALREADY_SET, VtesEngine, rangeAlreadySet } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { makeMinion, registryWithout, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

const combat = (state: GameState): CombatFrame | undefined =>
  state.frames.find((f): f is CombatFrame => f.kind === "combat");

const ids = (dp: DecisionPoint | null | undefined): string[] => (dp ? dp.options.map((o) => o.id) : []);

/** A spec-compiled card in play, statics and all. */
function entry(id: string, name: string, over: Partial<PermanentInPlay> = {}): PermanentInPlay {
  const h = testRegistry[name];
  return {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
    ...over,
  };
}

const FLIGHT: PermanentInPlay = { card: { id: "wings", name: "wings" }, locked: false, usedThisPhase: false, statics: {}, tags: ["flight"] };

/** A hand combat card played before range, whose window has the tools. */
const HAND_RANGE = "Hand Before Range";
const HAND_RANGE_DEF: HandCardDef = {
  name: HAND_RANGE,
  types: ["Combat"],
  poolCost: 0,
  bloodCost: 0,
  modes: [{ level: "basic", disciplines: [], directed: false, bleed: false, combat: { window: "beforeRange" } }],
  requiresClans: [],
  requiresSects: [],
  requiresTitles: [],
  requiresTitled: false,
  text: "",
};

interface Setup {
  /** Alice's hand. */
  alice?: string[];
  /** Bob's hand (W is Bob's blocker, with Potence for Increased Strength). */
  bob?: string[];
  /** Cards on V1 and on W. */
  onV1?: PermanentInPlay[];
  onW?: PermanentInPlay[];
  /** V1 is this hand vampire. */
  vampire?: HandVampireDef;
}

/** Alice's V1 bleeds and Bob's W blocks: the combat, at its first decision. */
function intoCombat(s: Setup = {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.handPlay = { cards: { [HAND_RANGE]: HAND_RANGE_DEF }, ...(s.vampire ? { vampires: { [String(s.vampire.id)]: s.vampire } } : {}) };
  // A hand vampire that has since been built (Cailean, Bundle I wave I3)
  // stays the hand one here.
  const registry = registryFor(state, s.vampire ? registryWithout(s.vampire.name) : testRegistry);
  if (s.vampire) {
    const e = registry[s.vampire.name]!.cryptEntry!();
    state.seats[0]!.minions[0] = makeMinion("V1", "Alice", {
      name: s.vampire.name,
      attached: [{ card: { id: "V1", name: s.vampire.name }, controller: "Alice", owner: "Alice", locked: false, usedThisPhase: false, statics: e.statics, tags: e.tags }],
    });
  }
  Object.assign(find(state, "V1"), { blood: 8, strength: 1 });
  Object.assign(find(state, "W"), { blood: 8, strength: 1, disciplines: { pot: "basic" } });
  find(state, "V1").attached.push(...(s.onV1 ?? []));
  find(state, "W").attached.push(...(s.onW ?? []));
  state.seats[0]!.hand = (s.alice ?? []).map((name, i) => ({ id: `a${i}`, name }));
  state.seats[1]!.hand = (s.bob ?? []).map((name, i) => ({ id: `b${i}`, name }));
  const engine = new VtesEngine(state, registry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:W"],
  ]);
  walk(engine, () => combat(state) !== undefined);
  // W's rush-style credit: "1 optional maneuver during that combat". What
  // the Determine Range step offers, when there is one (the positive
  // control), and never spent when the step is skipped.
  combat(state)!.maneuverCredits.opposing = 1;
  return { state, engine };
}

/** Pass (or the plainest answer) until `until` holds; every decision seen
 *  on the way goes in `seen`. */
function walk(
  engine: VtesEngine,
  until: (dp: DecisionPoint) => boolean,
  seen: DecisionPoint[] = [],
  pick?: (dp: DecisionPoint) => string | undefined,
): DecisionPoint | null {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) return null;
    if (until(dp)) return dp;
    seen.push(dp);
    const answer =
      pick?.(dp) ??
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id ??
      dp.options[0]!.id;
    engine.choose(answer);
  }
  throw new Error("never reached");
}

const at = (seat: string, window: string) => (dp: DecisionPoint): boolean => dp.seat === seat && dp.window === window;
const offers = (prefix: string) => (dp: DecisionPoint): boolean => dp.options.some((o) => o.id.startsWith(prefix));
const choose = (engine: VtesEngine, prefix: string): void => {
  const id = ids(engine.decision()).find((o) => o.startsWith(prefix));
  if (!id) throw new Error(`no ${prefix} in ${ids(engine.decision()).join(", ")}`);
  engine.choose(id);
};

/** Walk the round out to Before Strikes, recording what came between. */
function toBeforeStrikes(engine: VtesEngine, round: number): DecisionPoint[] {
  const seen: DecisionPoint[] = [];
  const state = engine.state;
  walk(engine, () => combat(state)?.step === "beforeStrikes" && combat(state)?.round === round, seen);
  return seen;
}

/** (a): the round's Determine Range step never came, and W's maneuver
 *  credit was never offered; the credit is still there, unspent. */
function expectNoRangeStep(state: GameState, seen: DecisionPoint[]): void {
  expect(seen.filter((d) => d.window === "combat.range")).toEqual([]);
  expect(seen.some((d) => ids(d).includes("maneuver:credit"))).toBe(false);
  expect(combat(state)!.maneuverCredits.opposing).toBe(1);
  expect(combat(state)!.step).toBe("beforeStrikes");
}

/** (d): play the round out with a press to continue, and the next round
 *  opens unmarked, with its Determine Range step and W's maneuver. */
function expectNextRoundUnmarked(engine: VtesEngine): void {
  const state = engine.state;
  const round = combat(state)!.round;
  walk(engine, at("Alice", "combat.chooseStrike"));
  combat(state)!.presses.acting = 1;
  walk(engine, () => combat(state)?.round === round + 1, [], (dp) =>
    dp.window === "combat.press" && ids(dp).includes("press:continue") ? "press:continue" : undefined,
  );
  expect(combat(state)!.step).toBe("beforeRange");
  expect(rangeAlreadySet(combat(state)!)).toBe(false);
  const dp = walk(engine, (d) => d.window === "combat.range" && ids(d).includes("maneuver:credit"));
  expect(dp).not.toBeNull();
}

// ---------------------------------------------------------------------------
// The positive control: no range set, the step runs
// ---------------------------------------------------------------------------

describe("CONTROL: with no range set, the Determine Range step runs", () => {
  it("W's maneuver credit is offered at the range step", () => {
    const { state, engine } = intoCombat();
    expect(rangeAlreadySet(combat(state)!)).toBe(false);
    const dp = walk(engine, (d) => d.window === "combat.range" && ids(d).includes("maneuver:credit"));
    expect(dp?.seat).toBe("Bob");
  });
});

// ---------------------------------------------------------------------------
// High Ground
// ---------------------------------------------------------------------------

describe("High Ground (100925): the flight mode sets the range", () => {
  const setup = (): Setup => ({ alice: ["High Ground"], bob: ["Increased Strength"], onV1: [{ ...FLIGHT }], onW: [entry("ok", "Omael Kuman", { life: 1 })] });
  const playHighGround = (engine: VtesEngine): void => {
    walk(engine, (d) => d.window === "combat.beforeRange" && offers("play:High Ground")(d));
    choose(engine, "play:High Ground");
    walk(engine, () => rangeAlreadySet(combat(engine.state)!));
  };

  it("(a) sets long and skips Determine Range", () => {
    const { state, engine } = intoCombat(setup());
    playHighGround(engine);
    expect(combat(state)!.range).toBe("long");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
    expect(state.eventLog).toContainEqual({ type: "RangeSet", range: "long" });
  });

  it("(b) Increased Strength is still played before range after it", () => {
    const { state, engine } = intoCombat(setup());
    playHighGround(engine);
    const dp = walk(engine, (d) => d.seat === "Bob" && offers("play:Increased Strength")(d));
    expect(dp?.window).toBe("combat.beforeRange");
    choose(engine, "play:Increased Strength");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
    expect(state.seats[1]!.hand.map((c) => c.name)).not.toContain("Increased Strength");
  });

  it("(c) Omael Kuman's set is refused after it, and only the mark refuses it", () => {
    const { state, engine } = intoCombat(setup());
    playHighGround(engine);
    const dp = walk(engine, at("Bob", "combat.beforeRange"))!;
    expect(ids(dp).filter((o) => o.startsWith("ability:Omael Kuman"))).toEqual([]);
    combat(state)!.rangeSetThisRound = false;
    expect(ids(engine.decision())).toContain("ability:Omael Kuman:ok:range:close");
  });

  it("(c) …and High Ground itself is refused once Omael Kuman set it, by the mark's reason", () => {
    const { state, engine } = intoCombat(setup());
    walk(engine, at("Bob", "combat.beforeRange"));
    engine.choose("ability:Omael Kuman:ok:range:close");
    const dp = walk(engine, at("Alice", "combat.beforeRange"))!;
    expect(ids(dp).some((o) => o.startsWith("play:High Ground"))).toBe(false);
    expect(dp.unplayable?.["a0"]).toEqual({ code: "barred", detail: RANGE_ALREADY_SET });
    combat(state)!.rangeSetThisRound = false;
    expect(ids(engine.decision()).some((o) => o.startsWith("play:High Ground"))).toBe(true);
  });

  it("(d) the mark clears at the next round", () => {
    const { engine } = intoCombat(setup());
    playHighGround(engine);
    expectNextRoundUnmarked(engine);
  });
});

// ---------------------------------------------------------------------------
// Sniper Rifle
// ---------------------------------------------------------------------------

describe("Sniper Rifle (101816): the blocking bearer sets long", () => {
  const SNIPE = "ability:Sniper Rifle:sr:snipe";
  const setup = (): Setup => ({ alice: ["High Ground"], bob: ["Increased Strength"], onV1: [{ ...FLIGHT }], onW: [entry("sr", "Sniper Rifle")] });
  const snipe = (engine: VtesEngine): void => {
    walk(engine, offers(SNIPE));
    engine.choose(SNIPE);
  };

  it("(a) sets long, commits the strike, and skips Determine Range", () => {
    const { state, engine } = intoCombat(setup());
    snipe(engine);
    expect(combat(state)!.range).toBe("long");
    expect(combat(state)!.committedStrike.opposing).toBe("sr");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
  });

  it("(b) Increased Strength is still played before range after it", () => {
    const { state, engine } = intoCombat(setup());
    snipe(engine);
    walk(engine, (d) => d.seat === "Bob" && offers("play:Increased Strength")(d));
    expect(engine.decision()!.window).toBe("combat.beforeRange");
    choose(engine, "play:Increased Strength");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
  });

  it("(c) High Ground's flight mode is refused after it, by the mark's reason", () => {
    const { state, engine } = intoCombat(setup());
    snipe(engine);
    const dp = walk(engine, at("Alice", "combat.beforeRange"))!;
    expect(ids(dp).some((o) => o.startsWith("play:High Ground"))).toBe(false);
    expect(dp.unplayable?.["a0"]).toEqual({ code: "barred", detail: RANGE_ALREADY_SET });
    combat(state)!.rangeSetThisRound = false;
    expect(ids(engine.decision()).some((o) => o.startsWith("play:High Ground"))).toBe(true);
  });

  it("(c) …and the snipe is refused once High Ground set it, only by the mark", () => {
    const { state, engine } = intoCombat({ ...setup(), onV1: [{ ...FLIGHT }] });
    walk(engine, (d) => d.window === "combat.beforeRange" && offers("play:High Ground")(d));
    choose(engine, "play:High Ground");
    walk(engine, () => rangeAlreadySet(combat(state)!));
    // High Ground set long; put it back to close so the Rifle's own "not
    // already long" gate can't be what refuses it.
    combat(state)!.range = "close";
    const dp = walk(engine, at("Bob", "combat.beforeRange"))!;
    expect(ids(dp)).not.toContain(SNIPE);
    combat(state)!.rangeSetThisRound = false;
    expect(ids(engine.decision())).toContain(SNIPE);
  });

  it("(d) the mark clears at the next round", () => {
    const { engine } = intoCombat(setup());
    snipe(engine);
    expectNextRoundUnmarked(engine);
  });
});

// ---------------------------------------------------------------------------
// Omael Kuman
// ---------------------------------------------------------------------------

describe("Omael Kuman (101320): the employer burns 1 blood to set the range", () => {
  const setup = (): Setup => ({ bob: ["Increased Strength"], onW: [entry("ok", "Omael Kuman", { life: 1 }), entry("sr", "Sniper Rifle")] });
  const omael = (engine: VtesEngine, range: "close" | "long"): void => {
    walk(engine, offers(`ability:Omael Kuman:ok:range:${range}`));
    engine.choose(`ability:Omael Kuman:ok:range:${range}`);
  };

  it("offers both ranges: close set at close still stops the maneuver", () => {
    const { state, engine } = intoCombat(setup());
    const dp = walk(engine, offers("ability:Omael Kuman"))!;
    expect(combat(state)!.range).toBe("close");
    expect(ids(dp).filter((o) => o.startsWith("ability:Omael Kuman")).sort()).toEqual([
      "ability:Omael Kuman:ok:range:close",
      "ability:Omael Kuman:ok:range:long",
    ]);
  });

  it("(a) sets close at close, and W's own maneuver never comes", () => {
    const { state, engine } = intoCombat(setup());
    const blood = find(state, "W").blood;
    omael(engine, "close");
    expect(find(state, "W").blood).toBe(blood - 1);
    expect(combat(state)!.range).toBe("close");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
  });

  it("(b) Increased Strength is still played before range after it", () => {
    const { state, engine } = intoCombat(setup());
    omael(engine, "long");
    walk(engine, (d) => d.seat === "Bob" && offers("play:Increased Strength")(d));
    expect(engine.decision()!.window).toBe("combat.beforeRange");
    choose(engine, "play:Increased Strength");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
    expect(combat(state)!.range).toBe("long");
  });

  it("(c) the Sniper Rifle and a second Omael set are refused after it, only by the mark", () => {
    const { state, engine } = intoCombat(setup());
    omael(engine, "close");
    const dp = walk(engine, at("Bob", "combat.beforeRange"))!;
    expect(ids(dp).filter((o) => o.startsWith("ability:Omael Kuman") || o === "ability:Sniper Rifle:sr:snipe")).toEqual([]);
    combat(state)!.rangeSetThisRound = false;
    expect(ids(engine.decision())).toEqual(expect.arrayContaining(["ability:Sniper Rifle:sr:snipe", "ability:Omael Kuman:ok:range:long"]));
  });

  it("(d) the mark clears at the next round", () => {
    const { engine } = intoCombat(setup());
    omael(engine, "close");
    expectNextRoundUnmarked(engine);
  });

  // §14.17.13 (0.13.58): the offer asks `rangeAlreadySet`, and so does the
  // resolve, BEFORE the blood is paid. Nothing in the game sets the range
  // between a card's offer and its use, so the test builds that state: the
  // option is taken from the decision, the mark is set, and the ability is
  // applied directly, as `applyOption` applies it.
  describe("a set refused as it resolves costs nothing (§14.17.13)", () => {
    /** Apply Omael's `range` option as the engine would, with `marked` the
     *  state of the round's mark at that moment. */
    function useOmael(marked: boolean) {
      const { state, engine } = intoCombat(setup());
      const dp = walk(engine, offers("ability:Omael Kuman"))!;
      const option = dp.options.find((o) => o.id === "ability:Omael Kuman:ok:range:long");
      if (option?.kind !== "useAbility") throw new Error("Omael's long option isn't offered");
      const w = find(state, "W");
      const entryOk = w.attached.find((p) => p.card.id === "ok")!;
      const before = { blood: w.blood, range: combat(state)!.range, events: state.eventLog.length };
      combat(state)!.rangeSetThisRound = marked;
      testRegistry["Omael Kuman"]!.useAbility!(entryOk, { seat: "Bob", minion: "W" }, option, engine);
      return { state, w, before, events: state.eventLog.slice(before.events) };
    }

    it("NEGATIVE: with the range already set as it resolves, no blood is burned and nothing changes", () => {
      const { state, w, before, events } = useOmael(true);
      expect(w.blood).toBe(before.blood);
      expect(combat(state)!.range).toBe(before.range);
      expect(combat(state)!.range).toBe("close");
      expect(events).toEqual([]);
    });

    it("POSITIVE control: with the range not set, the same call burns 1 blood and sets long", () => {
      const { state, w, before, events } = useOmael(false);
      expect(w.blood).toBe(before.blood - 1);
      expect(combat(state)!.range).toBe("long");
      expect(rangeAlreadySet(combat(state)!)).toBe(true);
      expect(events).toContainEqual({ type: "BloodBurned", minion: "W", amount: 1 });
    });
  });
});

// ---------------------------------------------------------------------------
// Target Head
// ---------------------------------------------------------------------------

describe("Target Head (101939): \"you may set the range for the next round\"", () => {
  const AIM = "choice:Target Head:a0:aimSetRange";
  const setup = (alice: string[] = []): Setup => ({ alice: ["Target Head", ...alice], bob: ["Increased Strength"], onV1: [{ ...FLIGHT }] });

  /** Alice plays Target Head on V1's hand strike, it lands, and V1 presses
   *  to continue: the second round's question is on the table. */
  function toSecondRound(engine: VtesEngine): DecisionPoint {
    const state = engine.state;
    walk(engine, (d) => d.seat === "Alice" && offers("play:Target Head")(d));
    choose(engine, "play:Target Head");
    combat(state)!.presses.acting = 1;
    const dp = walk(engine, offers(AIM), [], (d) =>
      d.window === "combat.press" && ids(d).includes("press:continue") ? "press:continue" : undefined,
    )!;
    expect(combat(state)!.round).toBe(2);
    return dp;
  }

  it("(a) its answer sets the mark, and round 2 opens at Before Range, then skips Determine Range", () => {
    const { state, engine } = intoCombat(setup());
    const dp = toSecondRound(engine);
    expect(dp.seat).toBe("Alice");
    expect(ids(dp)).toEqual(expect.arrayContaining([`${AIM}:close`, `${AIM}:long`, "pass"]));
    engine.choose(`${AIM}:long`);
    // Not moved past Before Range, as it was before 0.13.55 [ANK 20180720].
    expect(combat(state)!.step).toBe("beforeRange");
    expect(rangeAlreadySet(combat(state)!)).toBe(true);
    expect(combat(state)!.range).toBe("long");
    expectNoRangeStep(state, toBeforeStrikes(engine, 2));
  });

  it("CONTROL: declined, round 2 has its Determine Range step", () => {
    const { state, engine } = intoCombat(setup());
    toSecondRound(engine);
    engine.choose("pass");
    expect(rangeAlreadySet(combat(state)!)).toBe(false);
    expect(walk(engine, (d) => d.window === "combat.range" && ids(d).includes("maneuver:credit"))).not.toBeNull();
  });

  it("(b) Increased Strength is still played before range after it", () => {
    const { state, engine } = intoCombat(setup());
    toSecondRound(engine);
    engine.choose(`${AIM}:close`);
    walk(engine, (d) => d.seat === "Bob" && offers("play:Increased Strength")(d));
    expect(engine.decision()!.window).toBe("combat.beforeRange");
    expect(combat(state)!.round).toBe(2);
    choose(engine, "play:Increased Strength");
    expectNoRangeStep(state, toBeforeStrikes(engine, 2));
  });

  it("(c) High Ground's flight mode is refused after it, by the mark's reason", () => {
    const { state, engine } = intoCombat(setup(["High Ground"]));
    toSecondRound(engine);
    engine.choose(`${AIM}:close`);
    const dp = walk(engine, at("Alice", "combat.beforeRange"))!;
    expect(ids(dp).some((o) => o.startsWith("play:High Ground"))).toBe(false);
    expect(dp.unplayable?.["a1"]).toEqual({ code: "barred", detail: RANGE_ALREADY_SET });
    combat(state)!.rangeSetThisRound = false;
    expect(ids(engine.decision()).some((o) => o.startsWith("play:High Ground"))).toBe(true);
  });

  it("(c) a second Target Head's question goes once the first is answered [PIB 20120214]", () => {
    const { state, engine } = intoCombat(setup());
    walk(engine, (d) => d.seat === "Alice" && offers("play:Target Head")(d));
    choose(engine, "play:Target Head");
    combat(state)!.presses.acting = 1;
    // Bob's W landed a Target Head of its own this round (the queue the
    // aim rider writes).
    walk(engine, () => (combat(state)!.pendingSetRange?.length ?? 0) === 1);
    combat(state)!.pendingSetRange!.push({ seat: "Bob", cardName: "Target Head", cardId: "b9" });
    const dp = walk(engine, (d) => offers("choice:Target Head:")(d), [], (d) =>
      d.window === "combat.press" && ids(d).includes("press:continue") ? "press:continue" : undefined,
    )!;
    const asked = state.frames.filter((f) => f.kind === "choice" && f.key === "aimSetRange");
    expect(asked).toHaveLength(2);
    engine.choose(ids(dp).find((o) => o.endsWith(":aimSetRange:long"))!);
    expect(state.frames.filter((f) => f.kind === "choice" && f.key === "aimSetRange")).toEqual([]);
    expect(combat(state)!.range).toBe("long");
    expect(engine.decision()!.window).toBe("combat.beforeRange");
  });

  it("NEGATIVE: not asked when Immortal Grapple superior already set the round [PIB 20120214]", () => {
    const { state, engine } = intoCombat(setup());
    walk(engine, (d) => d.seat === "Alice" && offers("play:Target Head")(d));
    choose(engine, "play:Target Head");
    combat(state)!.presses.acting = 1;
    walk(engine, () => (combat(state)!.pendingSetRange?.length ?? 0) === 1);
    combat(state)!.skipRangeNextRound = true;
    const seen: DecisionPoint[] = [];
    walk(engine, () => combat(state)?.round === 2, seen, (d) =>
      d.window === "combat.press" && ids(d).includes("press:continue") ? "press:continue" : undefined,
    );
    expect(state.frames.some((f) => f.kind === "choice" && f.key === "aimSetRange")).toBe(false);
    expect(rangeAlreadySet(combat(state)!)).toBe(true);
  });

  it("(d) the mark clears at round 3", () => {
    const { engine } = intoCombat(setup());
    toSecondRound(engine);
    engine.choose(`${AIM}:long`);
    expectNextRoundUnmarked(engine);
  });
});

// ---------------------------------------------------------------------------
// Immortal Grapple superior (its own "Set range" ruling)
// ---------------------------------------------------------------------------

describe("Immortal Grapple superior: the next round's range is set", () => {
  it("round 2 opens at Before Range marked: pre-range effects play, Determine Range is skipped", () => {
    const { state, engine } = intoCombat({ alice: ["Immortal Grapple"], bob: ["Increased Strength"], onW: [entry("ok", "Omael Kuman", { life: 1 })] });
    find(state, "V1").disciplines = { pot: "superior" };
    walk(engine, (d) => d.seat === "Alice" && offers("play:Immortal Grapple:superior")(d));
    choose(engine, "play:Immortal Grapple:superior");
    walk(engine, () => combat(state)?.skipRangeNextRound === true);
    walk(engine, () => combat(state)?.round === 2, [], (d) =>
      d.window === "combat.press" && ids(d).includes("press:continue") ? "press:continue" : undefined,
    );
    expect(combat(state)!.step).toBe("beforeRange");
    expect(combat(state)!.range).toBe("close");
    expect(rangeAlreadySet(combat(state)!)).toBe(true);
    expect(combat(state)!.skipRangeNextRound).toBe(false);
    // (b) a pre-range effect, and (c) no other set [PIB 20120214].
    const dp = walk(engine, at("Bob", "combat.beforeRange"))!;
    expect(ids(dp).some((o) => o.startsWith("play:Increased Strength"))).toBe(true);
    expect(ids(dp).filter((o) => o.startsWith("ability:Omael Kuman"))).toEqual([]);
    choose(engine, "play:Increased Strength");
    expectNoRangeStep(state, toBeforeStrikes(engine, 2));
  });
});

// ---------------------------------------------------------------------------
// The hand `range` tool
// ---------------------------------------------------------------------------

describe("the hand `range` tool", () => {
  const tool = (answer: string): string => `choice:${HAND_RANGE}:a0:hand:${answer}`;
  const setup = (): Setup => ({ alice: [HAND_RANGE], bob: ["Increased Strength"], onW: [entry("ok", "Omael Kuman", { life: 1 })] });
  /** Alice plays the hand card before range; its window. */
  function window(engine: VtesEngine): DecisionPoint {
    walk(engine, (d) => d.seat === "Alice" && offers(`play:${HAND_RANGE}`)(d));
    choose(engine, `play:${HAND_RANGE}`);
    return walk(engine, offers(tool("done")))!;
  }

  it("offers both ranges, the current one too", () => {
    const { state, engine } = intoCombat(setup());
    const w = window(engine);
    expect(combat(state)!.range).toBe("close");
    expect(ids(w)).toEqual(expect.arrayContaining([tool("range:close"), tool("range:long")]));
  });

  it("(a) sets the range, and Determine Range is skipped", () => {
    const { state, engine } = intoCombat(setup());
    window(engine);
    engine.choose(tool("range:long"));
    // (c) the same window offers no second set.
    const after = engine.decision()!;
    expect(ids(after).filter((o) => o.includes(":hand:range:"))).toEqual([]);
    engine.choose(tool("done"));
    expect(combat(state)!.range).toBe("long");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
  });

  it("(b) Increased Strength is still played before range after it", () => {
    const { state, engine } = intoCombat(setup());
    window(engine);
    engine.choose(tool("range:close"));
    engine.choose(tool("done"));
    walk(engine, (d) => d.seat === "Bob" && offers("play:Increased Strength")(d));
    expect(engine.decision()!.window).toBe("combat.beforeRange");
    choose(engine, "play:Increased Strength");
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
  });

  it("(c) Omael Kuman's set is refused after it, only by the mark; and the tool after Omael's", () => {
    const { state, engine } = intoCombat(setup());
    window(engine);
    engine.choose(tool("range:long"));
    engine.choose(tool("done"));
    const dp = walk(engine, at("Bob", "combat.beforeRange"))!;
    expect(ids(dp).filter((o) => o.startsWith("ability:Omael Kuman"))).toEqual([]);
    combat(state)!.rangeSetThisRound = false;
    expect(ids(engine.decision())).toContain("ability:Omael Kuman:ok:range:close");

    const second = intoCombat(setup());
    walk(second.engine, at("Bob", "combat.beforeRange"));
    second.engine.choose("ability:Omael Kuman:ok:range:close");
    const w = window(second.engine);
    expect(ids(w).filter((o) => o.includes(":hand:range:"))).toEqual([]);
    expect(ids(w)).toContain(tool("done"));
  });

  it("(d) the mark clears at the next round", () => {
    const { engine } = intoCombat(setup());
    window(engine);
    engine.choose(tool("range:long"));
    engine.choose(tool("done"));
    expectNextRoundUnmarked(engine);
  });
});

// ---------------------------------------------------------------------------
// Cailean (G2) by hand
// ---------------------------------------------------------------------------

describe("Cailean (G2) by hand", () => {
  const CAILEAN = "Cailean (G2)";
  const card = (): CatalogCard => {
    const c = catalog.cards.find((x) => x.name === CAILEAN);
    if (!c) throw new Error("no Cailean in the catalogue");
    return c;
  };
  const def = (): HandVampireDef => {
    const v = handVampireDef(card());
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    return v.def;
  };
  const use = `ability:${CAILEAN}:V1:hand`;
  const tool = (answer: string): string => `choice:${CAILEAN}:V1:hand:${answer}`;

  it("is dealt, with his whole sentence as the ability he plays by hand", () => {
    expect(card().text).toContain("If he does so, skip the Determine Range step for that round.");
    expect(def().ability).toBe(
      "Each round of combat, before range is determined, Cailean can set the range for that round. If he does so, skip the Determine Range step for that round.",
    );
  });

  it("NEGATIVE: any other wording of the skip is still refused", () => {
    const other = { ...card(), text: card().text.replace("Cailean can set the range", "Cailean can set the range to long") };
    const v = handVampireDef(other);
    expect("refused" in v ? v.refused : "DEALT").toMatch(/^skipping the Determine Range step has no tool yet/);
  });

  it("his own window offers the range tool in Before Range, and it skips Determine Range", () => {
    const { state, engine } = intoCombat({ vampire: def() });
    const dp = walk(engine, (d) => d.window === "combat.beforeRange" && ids(d).includes(use))!;
    expect(dp.seat).toBe("Alice");
    engine.choose(use);
    const w = engine.decision()!;
    expect(ids(w)).toEqual(expect.arrayContaining([tool("range:close"), tool("range:long")]));
    engine.choose(tool("range:close"));
    expect(ids(engine.decision()).filter((o) => o.includes(":hand:range:"))).toEqual([]);
    engine.choose(tool("done"));
    expect(rangeAlreadySet(combat(state)!)).toBe(true);
    expectNoRangeStep(state, toBeforeStrikes(engine, 1));
    expect(combat(state)!.range).toBe("close");
  });

  it("CONTROL: not used, the Determine Range step runs and W may maneuver", () => {
    const { engine } = intoCombat({ vampire: def() });
    expect(walk(engine, (d) => d.window === "combat.range" && ids(d).includes("maneuver:credit"))).not.toBeNull();
  });

  it("NEGATIVE: his window has no range tool once the range is set", () => {
    const { state, engine } = intoCombat({ vampire: def(), onW: [entry("ok", "Omael Kuman", { life: 1 })] });
    walk(engine, at("Bob", "combat.beforeRange"));
    engine.choose("ability:Omael Kuman:ok:range:long");
    walk(engine, (d) => d.window === "combat.beforeRange" && ids(d).includes(use));
    engine.choose(use);
    expect(ids(engine.decision()).filter((o) => o.includes(":hand:range:"))).toEqual([]);
    expect(combat(state)!.range).toBe("long");
  });
});
