/**
 * Any card tables, step 4: combat cards by hand (docs/hand-play-design.md
 * §9.5, built 0.12.37; the owner's answer 4).
 *
 * A combat card's window comes from its printed shape, as a built card's
 * does through `combatWindowFor`. Its strike goes through
 * `chooseCardStrike`, its tools through the ops the built combat cards
 * call, and no combat step is new. Each case has its negative space: the
 * card or tool is NOT offered where the engine's own gates say no. The
 * defs are made up, except where the reader is under test, so no test
 * changes the day a real card of the same shape is built.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { CombatFrame, DecisionPoint, GameEvent, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];
const catalog = catalogFile as unknown as CatalogFile;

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

const STRIKE = "Hand Strike";
const RANGE = "Hand Before Range";
const PREVENT = "Hand Prevent";
const MANEUVER = "Hand Maneuver";
const PRESS = "Hand Press";

const DEFS: Record<string, HandCardDef> = {
  [STRIKE]: def(STRIKE, ["Combat"], [{ combat: { window: "chooseStrike", strike: true } }]),
  [RANGE]: def(RANGE, ["Combat"], [{ combat: { window: "beforeRange" } }]),
  [PREVENT]: def(PREVENT, ["Combat"], [{ combat: { window: "damageResolution" } }]),
  [MANEUVER]: def(MANEUVER, ["Combat"], [{ combat: { window: "range" } }]),
  [PRESS]: def(PRESS, ["Combat"], [{ combat: { window: "press" } }]),
};

const ID: Record<string, string> = { [STRIKE]: "s1", [RANGE]: "r1", [PREVENT]: "p1", [MANEUVER]: "m1", [PRESS]: "x1" };

/** Alice holds `cards` (all five by default); every def is on the table. */
function game(cards: string[] = Object.keys(DEFS), extra: HandCardDef[] = []): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: { ...DEFS, ...Object.fromEntries(extra.map((d) => [d.name, d])) } };
  state.seats[0]!.hand = cards.map((n) => ({ id: ID[n] ?? n, name: n }));
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const tool = (card: string, answer: string): string => `choice:${card}:${ID[card]}:hand:${answer}`;
const combat = (state: GameState): CombatFrame | undefined =>
  state.frames.find((f): f is CombatFrame => f.kind === "combat");

/** Pass, a hand strike, end the press or Done, until `until` holds; and
 *  every decision seen on the way. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean, seen: DecisionPoint[] = []): DecisionPoint {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    seen.push(dp);
    const answer =
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** Choose exactly `id`, as `seat`, and return the next decision. */
function use(engine: VtesEngine, seat: string, id: string): DecisionPoint {
  const dp = engine.decision();
  expect(dp?.seat).toBe(seat);
  expect(ids(dp), id).toContain(id);
  engine.choose(id);
  const next = engine.decision();
  if (!next) throw new Error(`no decision after ${id}`);
  return next;
}

const at = (seat: string, window: string) => (dp: DecisionPoint): boolean => dp.seat === seat && dp.window === window;

/** Alice bleeds with V1, W blocks: the combat. `seen` gathers what came
 *  before it. */
function toCombat(engine: VtesEngine, seen: DecisionPoint[] = []): void {
  runTrace(engine, [["Alice", "bleed:V1"]]);
  walk(engine, (d) => d.options.some((o) => o.id === "block:W"), seen);
  engine.choose("block:W");
  walk(engine, () => combat(engine.state) !== undefined, seen);
}

const isWindow = (card: string) => (dp: DecisionPoint): boolean =>
  dp.options.some((o) => o.id.startsWith(`choice:${card}:`) && o.id.includes(":hand:"));

/** Plays `card` for V1 at the decision in hand, and returns its window,
 *  once the card is past its as-played window (p. 7). */
function play(engine: VtesEngine, card: string): DecisionPoint {
  use(engine, "Alice", `play:${card}:basic:V1:${ID[card]}`);
  return walk(engine, isWindow(card));
}

/** Done in `card`'s window. */
const done = (engine: VtesEngine, card: string): DecisionPoint => use(engine, "Alice", tool(card, "done"));

const damage = (state: GameState, minion: string): Array<Extract<GameEvent, { type: "DamageInflicted" }>> =>
  state.eventLog.filter(
    (e): e is Extract<GameEvent, { type: "DamageInflicted" }> => e.type === "DamageInflicted" && e.minion === minion,
  );

/** The rest of the combat, plainly. */
const finish = (engine: VtesEngine, state: GameState): void => {
  walk(engine, () => !combat(state));
};

// ---------------------------------------------------------------------------
// Where a combat card is offered
// ---------------------------------------------------------------------------

describe("where a hand combat card is offered", () => {
  it("only in combat, and only to a combatant", () => {
    const state = game();
    state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
    // Carol holds one too, and has no minion in the combat.
    state.seats[2]!.hand = [{ id: "c9", name: RANGE }];
    const engine = engineFor(state);
    const before: DecisionPoint[] = [];
    toCombat(engine, before);
    // NEGATIVE: nothing during the action, before the combat.
    expect(before.length).toBeGreaterThan(0);
    for (const dp of before) {
      expect(ids(dp).filter((id) => id.startsWith("play:Hand "))).toEqual([]);
    }
    const seen: DecisionPoint[] = [];
    const w = walk(engine, at("Alice", "combat.beforeRange"), seen);
    expect(ids(w)).toContain(`play:${RANGE}:basic:V1:r1`);
    // NEGATIVE: not for V2, who is not in the combat; and Carol, whose
    // seat has no combatant, is offered nothing for hers.
    expect(ids(w).some((id) => id.includes(":V2:"))).toBe(false);
    engine.choose("pass");
    const carol = walk(engine, at("Carol", "combat.beforeRange"));
    expect(ids(carol).filter((id) => id.startsWith("play:"))).toEqual([]);
  });

  it("each in the step its shape names, and in no other", () => {
    const state = game();
    const engine = engineFor(state);
    toCombat(engine);
    const byStep = new Map<string, string[]>();
    const seen: DecisionPoint[] = [];
    walk(engine, () => !combat(state), seen);
    for (const dp of seen.filter((d) => d.seat === "Alice")) {
      byStep.set(dp.window, [...(byStep.get(dp.window) ?? []), ...ids(dp).filter((id) => id.startsWith("play:"))]);
    }
    const offered = (step: string): string[] => (byStep.get(step) ?? []).map((id) => id.split(":")[1]!);
    expect(offered("combat.beforeRange")).toEqual([RANGE]);
    expect(offered("combat.chooseStrike")).toEqual([STRIKE]);
    expect(offered("combat.damageResolution")).toContain(PREVENT);
    // NEGATIVE: the maneuver and press cards wait for a turn to move that
    // the plain walk never gives Alice (nobody maneuvers or presses).
    for (const step of byStep.keys()) {
      if (step !== "combat.chooseStrike") expect(offered(step)).not.toContain(STRIKE);
      if (step !== "combat.beforeRange") expect(offered(step)).not.toContain(RANGE);
      if (step !== "combat.damageResolution") expect(offered(step)).not.toContain(PREVENT);
    }
  });
});

// ---------------------------------------------------------------------------
// The strike
// ---------------------------------------------------------------------------

/** Alice's strike card's window at the strike step; with `long`, the
 *  range was set to long first, by the before-range card's tool. */
function strikeWindow(long = false): { state: GameState; engine: VtesEngine; w: DecisionPoint } {
  const state = game();
  const engine = engineFor(state);
  toCombat(engine);
  if (long) {
    walk(engine, at("Alice", "combat.beforeRange"));
    const w = play(engine, RANGE);
    expect(ids(w)).toContain(tool(RANGE, "range:long"));
    use(engine, "Alice", tool(RANGE, "range:long"));
    done(engine, RANGE);
  }
  walk(engine, at("Alice", "combat.chooseStrike"));
  return { state, engine, w: play(engine, STRIKE) };
}

describe("a strike by hand", () => {
  it("goes through the strike op, and only while the strike is unchosen", () => {
    const { state, engine, w } = strikeWindow();
    expect(ids(w)).toContain(tool(STRIKE, "strike:kind:damage"));
    expect(ids(w)).toContain(tool(STRIKE, "strike:first"));
    // NEGATIVE: the range is set before range only (p. 29).
    expect(ids(w).some((id) => id.includes(":hand:range:"))).toBe(false);
    done(engine, STRIKE);
    expect(state.eventLog).toContainEqual(expect.objectContaining({ type: "StrikeChosen", minion: "V1" }));
    finish(engine, state);
    expect(damage(state, "W")).toHaveLength(1);
  });

  it("a melee hand strike at long range does nothing (p. 29); a ranged one lands", () => {
    const melee = strikeWindow(true);
    expect(combat(melee.state)?.range).toBe("long");
    done(melee.engine, STRIKE);
    finish(melee.engine, melee.state);
    expect(damage(melee.state, "W")).toEqual([]);
    expect(damage(melee.state, "V1")).toEqual([]);

    const ranged = strikeWindow(true);
    use(ranged.engine, "Alice", tool(STRIKE, "strike:kind:damage"));
    use(ranged.engine, "Alice", tool(STRIKE, "strike:amount:+1"));
    use(ranged.engine, "Alice", tool(STRIKE, "strike:ranged"));
    done(ranged.engine, STRIKE);
    finish(ranged.engine, ranged.state);
    expect(damage(ranged.state, "W").map((d) => d.amount)).toEqual([2]);
    expect(damage(ranged.state, "V1")).toEqual([]);
  });

  it("first strike resolves first: W goes to torpor before it strikes", () => {
    const run = (first: boolean): GameState => {
      const { state, engine } = strikeWindow();
      use(engine, "Alice", tool(STRIKE, "strike:kind:damage"));
      for (let i = 0; i < 3; i++) use(engine, "Alice", tool(STRIKE, "strike:amount:+1"));
      if (first) use(engine, "Alice", tool(STRIKE, "strike:first"));
      done(engine, STRIKE);
      finish(engine, state);
      return state;
    };
    const firstState = run(true);
    expect(damage(firstState, "W").map((d) => d.amount)).toEqual([4]);
    expect(damage(firstState, "V1")).toEqual([]);
    // NEGATIVE: without first strike, the strikes are simultaneous.
    const plain = run(false);
    expect(damage(plain, "W").map((d) => d.amount)).toEqual([4]);
    expect(damage(plain, "V1").map((d) => d.amount)).toEqual([1]);
  });

  it("a dodge takes no damage and deals none", () => {
    const { state, engine } = strikeWindow();
    use(engine, "Alice", tool(STRIKE, "strike:kind:dodge"));
    done(engine, STRIKE);
    finish(engine, state);
    expect(damage(state, "V1")).toEqual([]);
    expect(damage(state, "W")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Prevention
// ---------------------------------------------------------------------------

describe("prevention by hand", () => {
  it("prevents only damage pending on its own minion", () => {
    const state = game();
    const engine = engineFor(state);
    toCombat(engine);
    const dp = walk(engine, (d) => d.seat === "Alice" && ids(d).includes(`play:${PREVENT}:basic:V1:p1`));
    expect(dp.window).toBe("combat.damageResolution");
    expect(combat(state)?.pendingDamage[0]?.minion).toBe("V1");
    const w = play(engine, PREVENT);
    expect(ids(w)).toContain(tool(PREVENT, "prevent:V1:+1"));
    // NEGATIVE: W's damage is not V1's to prevent.
    expect(ids(w)).not.toContain(tool(PREVENT, "prevent:W:+1"));
    use(engine, "Alice", tool(PREVENT, "prevent:V1:+1"));
    expect(state.eventLog).toContainEqual({ type: "DamagePrevented", minion: "V1", amount: 1 });
    done(engine, PREVENT);
    finish(engine, state);
    // The damage was inflicted, and none of it was taken: no blood burned.
    expect(state.eventLog.some((e) => e.type === "BloodBurned" && e.minion === "V1")).toBe(false);
    expect(state.eventLog.some((e) => e.type === "BloodBurned" && e.minion === "W")).toBe(true);
    expect(state.seats[0]!.minions[0]!.blood).toBe(2);
  });

  it("is not offered with no damage pending on V1", () => {
    const { state, engine } = strikeWindow();
    use(engine, "Alice", tool(STRIKE, "strike:kind:dodge"));
    done(engine, STRIKE);
    const seen: DecisionPoint[] = [];
    walk(engine, () => !combat(state), seen);
    for (const dp of seen) expect(ids(dp)).not.toContain(`play:${PREVENT}:basic:V1:p1`);
  });

  it("opens damage resolution for a seat holding one, and not for a seat without (deck gating)", () => {
    // The damaged minion's seat is always asked; Carol, outside the combat,
    // only when her hand could hold a card for the window (names, never
    // whether she could play it: `seatCouldPlayIn`).
    const asked = (carol: string[]): number => {
      const state = game([]);
      state.seats[2]!.hand = carol.map((n, i) => ({ id: `c${i}`, name: n }));
      const engine = engineFor(state);
      toCombat(engine);
      const seen: DecisionPoint[] = [];
      walk(engine, () => !combat(state), seen);
      return seen.filter((d) => d.seat === "Carol" && d.window === "combat.damageResolution").length;
    };
    expect(asked([PREVENT])).toBeGreaterThan(0);
    expect(asked([RANGE, STRIKE])).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Credits and the other tools
// ---------------------------------------------------------------------------

/** The before-range card's window, open in round 1. */
function beforeRange(cards?: string[]): { state: GameState; engine: VtesEngine; w: DecisionPoint } {
  const state = game(cards);
  const engine = engineFor(state);
  toCombat(engine);
  walk(engine, at("Alice", "combat.beforeRange"));
  return { state, engine, w: play(engine, RANGE) };
}

describe("combat tools", () => {
  it("a maneuver credit is used at the range step, unless the engine bars maneuvering", () => {
    for (const barred of [false, true]) {
      const { state, engine } = beforeRange([RANGE, MANEUVER]);
      use(engine, "Alice", tool(RANGE, "maneuver:V1"));
      done(engine, RANGE);
      if (barred) combat(state)!.restrict.acting.maneuver = true;
      const seen: DecisionPoint[] = [];
      walk(engine, (d) => d.seat === "Alice" && d.window === "combat.range", seen);
      const dp = engine.decision()!;
      expect(ids(dp).includes("maneuver:credit"), `barred ${barred}`).toBe(!barred);
      // The range-step card is under the same bar.
      expect(ids(dp).includes(`play:${MANEUVER}:basic:V1:m1`), `barred ${barred}`).toBe(!barred);
    }
  });

  it("a press for the whole combat only when the card prints one (owner, §9.5 answer 11)", () => {
    // "With an optional press" is this round only: the plain def offers no
    // lasting press.
    const { w } = beforeRange();
    expect(ids(w)).toContain(tool(RANGE, "press:V1"));
    expect(ids(w)).not.toContain(tool(RANGE, "press:V1:combat"));
    // A def printing "1 optional press this combat" offers both.
    const LASTING = "Hand Lasting Press";
    ID[LASTING] = "lp1";
    const lasting = def(LASTING, ["Combat"], [{ combat: { window: "beforeRange" } }], {
      text: "This minion gets 1 optional press this combat.",
    });
    const state = game([LASTING], [lasting]);
    const engine = engineFor(state);
    toCombat(engine);
    walk(engine, at("Alice", "combat.beforeRange"));
    const dp = play(engine, LASTING);
    expect(ids(dp)).toContain(tool(LASTING, "press:V1"));
    expect(ids(dp)).toContain(tool(LASTING, "press:V1:combat"));
  });

  it("a press credit continues combat, unless the engine bars pressing", () => {
    for (const barred of [false, true]) {
      const { state, engine } = beforeRange();
      use(engine, "Alice", tool(RANGE, "press:V1"));
      expect(state.eventLog).toContainEqual(expect.objectContaining({ type: "PressGranted" }));
      done(engine, RANGE);
      if (barred) combat(state)!.restrict.acting.press = true;
      const dp = walk(engine, at("Alice", "combat.press"));
      expect(ids(dp).includes("press:continue"), `barred ${barred}`).toBe(!barred);
    }
  });

  it("one additional strike (limited) a round; unlimited ones stay offered", () => {
    const { engine, w } = beforeRange();
    expect(ids(w)).toContain(tool(RANGE, "strikes:V1:+1:limited"));
    const after = use(engine, "Alice", tool(RANGE, "strikes:V1:+1:limited"));
    expect(ids(after)).not.toContain(tool(RANGE, "strikes:V1:+1:limited"));
    expect(ids(after)).toContain(tool(RANGE, "strikes:V1:+1"));
  });

  it("strength for either combatant, never below 0", () => {
    const { state, engine, w } = beforeRange();
    expect(ids(w)).toContain(tool(RANGE, "strength:W:-1:round"));
    let next = use(engine, "Alice", tool(RANGE, "strength:W:-1:round"));
    // NEGATIVE: W is at 0 now.
    expect(ids(next)).not.toContain(tool(RANGE, "strength:W:-1:round"));
    expect(ids(next)).not.toContain(tool(RANGE, "strength:W:-1:combat"));
    next = done(engine, RANGE);
    finish(engine, state);
    expect(damage(state, "V1")).toEqual([]);
  });

  it("combat ends from the before-range window: no strikes are chosen", () => {
    const { state, engine } = beforeRange();
    const after = use(engine, "Alice", tool(RANGE, "endcombat"));
    // Ended: the window offers no more combat tools (the table's own tools,
    // blood and pool, stay).
    expect(ids(after)).toContain(tool(RANGE, "done"));
    for (const t of ["endcombat", "maneuver:V1", "press:V1", "strength:V1:+1:round", "range:long", "firststrike:V1"]) {
      expect(ids(after)).not.toContain(tool(RANGE, t));
    }
    engine.choose(tool(RANGE, "done"));
    // End of round still runs (p. 32), and then the combat is over.
    expect(combat(state)?.step).toBe("endOfRound");
    finish(engine, state);
    expect(state.eventLog).toContainEqual(expect.objectContaining({ type: "CombatEnded" }));
    expect(state.eventLog.some((e) => e.type === "StrikeChosen")).toBe(false);
  });

  it("a bot is left only Done", () => {
    const { state, engine } = beforeRange();
    const dp = engine.decision()!;
    expect(dp.options.length).toBeGreaterThan(1);
    const kept = botOptions(state, registryFor(state, testRegistry), dp.options);
    expect(kept.map((o) => o.id)).toEqual([tool(RANGE, "done")]);
  });
});

// ---------------------------------------------------------------------------
// Rushes: "Ⓓ Enter combat with …" (owner answer 4)
// ---------------------------------------------------------------------------

const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const defOf = (name: string): HandCardDef => {
  const v = handCardDef(card(name));
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};

describe("a rush by hand", () => {
  it("Sense Death [ani]: enter combat with a younger vampire, and only one", () => {
    const sense = defOf("Sense Death");
    const state = game([], [sense]);
    state.seats[0]!.hand = [{ id: "sd", name: "Sense Death" }];
    state.seats[0]!.minions[0]!.disciplines = { ani: "basic" };
    state.seats[1]!.minions[0]!.capacity = 4; // W: younger
    state.seats[1]!.minions[1]!.capacity = 7; // M: older
    const engine = engineFor(state);
    const dp = engine.decision()!;
    const plays = ids(dp).filter((id) => id.startsWith("play:Sense Death:"));
    expect(plays.some((id) => id.includes(":W:") || id.endsWith(":W"))).toBe(true);
    // NEGATIVE: M is older and N the same age (5); neither is younger.
    expect(plays.some((id) => /:(M|N)(:|$)/.test(id))).toBe(false);
    engine.choose(plays.find((id) => /:W(:|$)/.test(id))!);
    walk(engine, () => state.eventLog.some((e) => e.type === "CombatBegan"));
    expect(state.eventLog).toContainEqual({ type: "CombatBegan", acting: "V1", opposing: "W" });
  });

  it("Nose of the Hound [aus]: a locked minion of another Methuselah, with a maneuver", () => {
    const nose = defOf("Nose of the Hound");
    expect(nose.modes[0]!.rush).toEqual({ targets: "minion", lockedOnly: true, othersOnly: true, riders: { maneuver: 1 } });
    const state = game([], [nose]);
    state.seats[0]!.hand = [{ id: "nh", name: "Nose of the Hound" }];
    state.seats[0]!.minions[0]!.disciplines = { aus: "basic" };
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { locked: true }));
    state.seats[1]!.minions[1]!.locked = true; // M
    const engine = engineFor(state);
    const plays = ids(engine.decision()).filter((id) => id.startsWith("play:Nose of the Hound:basic:V1"));
    expect(plays.some((id) => /:M(:|$)/.test(id))).toBe(true);
    // NEGATIVE: W is unlocked, and V2 is Alice's own.
    expect(plays.some((id) => /:(W|V2|N)(:|$)/.test(id))).toBe(false);
    engine.choose(plays.find((id) => /:M(:|$)/.test(id))!);
    walk(engine, () => state.eventLog.some((e) => e.type === "CombatBegan"));
    expect(combat(state)?.maneuverCredits.acting).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// The reader (handCardDef) on real cards
// ---------------------------------------------------------------------------

const why = (name: string): string => {
  const v = handCardDef(card(name));
  return "refused" in v ? v.refused : "ADMITTED";
};

describe("handCardDef: combat cards", () => {
  it("takes each line's step from its printed shape", () => {
    const win = (name: string) => defOf(name).modes.map((m) => [m.level, m.disciplines.join(), m.combat]);
    expect(win("Cold Aura")).toEqual([
      ["basic", "nec", { window: "beforeRange" }],
      ["superior", "nec", { window: "beforeRange" }],
    ]);
    expect(win("Dust to Dust")).toEqual([
      ["basic", "obf", { window: "press" }],
      ["basic", "thn", { window: "chooseStrike", strike: true }],
      ["superior", "thn", { window: "chooseStrike", strike: true }],
    ]);
    expect(win("Amria")).toEqual([
      ["basic", "chi", { window: "range" }],
      ["superior", "chi", { window: "chooseStrike", strike: true }],
    ]);
    // A whole-card timing line is the card's timing.
    expect(defOf("Shadow Parasite").timing).toEqual(["longRange"]);
    expect(defOf("Torment the Soul").timing).toEqual(["notFirstRound"]);
  });

  it("Shadow Parasite is offered at long range only", () => {
    const sp = defOf("Shadow Parasite");
    for (const long of [false, true]) {
      const state = game([RANGE], [sp]);
      state.seats[0]!.hand.push({ id: "sp", name: "Shadow Parasite" });
      state.seats[0]!.minions[0]!.disciplines = { obt: "basic" };
      const engine = engineFor(state);
      toCombat(engine);
      if (long) {
        walk(engine, at("Alice", "combat.beforeRange"));
        play(engine, RANGE);
        use(engine, "Alice", tool(RANGE, "range:long"));
        done(engine, RANGE);
      }
      const dp = walk(engine, at("Alice", "combat.chooseStrike"));
      expect(ids(dp).includes("play:Shadow Parasite:basic:V1:sp"), `long ${long}`).toBe(long);
    }
  });

  it.each([
    ["Growing Fury", /no tool applies/],
    // Big Game held this place until J2 built it.
    ["Siren's Lure", /starts a combat/],
    ["Charge of the Buffalo", /more than enter combat/],
    ["Blissful Agony", /another card's plays|limits/],
    ["Death of the Drum", /no tool applies/],
  ])("refuses %s", (name, reason) => {
    expect(why(name)).toMatch(reason);
  });

  it("refuses a combat card that names no step", () => {
    const base = card("Cold Aura");
    const v = handCardDef({ ...base, name: "No Step", text: "[nec] Only usable at long range." });
    expect("refused" in v && v.refused).toMatch(/names no combat step/);
  });
});
