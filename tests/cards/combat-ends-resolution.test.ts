/**
 * Strikes that end combat: an "after combat ends" rider waits for its strike
 * (docs/hand-play-design.md §14.17.2, built 0.13.53).
 *
 * Torrent superior: "[CEL] Strike: combat ends. If this vampire was blocked
 * while performing an action, the action continues as if unblocked."
 * Form of Mist superior: "[PRO] Strike: combat ends. After combat ends, if
 * this vampire was blocked, they can burn 1 blood to continue the action
 * with +1 stealth as if unblocked, even if stealth is not yet needed."
 *
 * The rider rides `Strike.ridersOnResolve` and is queued only as the
 * combat-ends strike RESOLVES. A dodge cancels only the riders on the
 * dodging minion (p. 33, `ON_OPPOSING_MINION`): Oubliette's burn, Catatonic
 * Fear's damage, Kiss of Cathari's stun and Mercy for the Weak's blood, never
 * the action going on or Pass Through Shadow's attachment. The action goes on
 * only if its actor is ready as combat ends (p. 34, [LSJ 20060902]).
 *
 * Every case is a real block of a hunt, with real strike options, and every
 * negative has its positive control in the same fixture.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { compileSpec } from "../../src/cards/effects/compile.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { ActionFrame, CombatFrame, DecisionPoint, GameState, HandCardDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, stunned } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { registryWithout, runTrace, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const defOf = (c: CatalogCard): HandCardDef => {
  const v = handCardDef(c);
  if (!("def" in v)) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};

const OUB = "Oubliette";
/** One combat-ends strike that carries both a rider on the opposing minion
 *  (Oubliette's burn) and one on the action (as if unblocked), read by the
 *  hand reader from two sentences. */
const BOTH = "Hand Both";
function bothDef(): HandCardDef {
  return {
    ...defOf({
      ...card(OUB),
      text:
        "[obt] Strike: combat ends.\n[OBT] As above, and the opposing minion burns 1 blood or life after combat ends (even at long range). If this vampire was blocked while performing an action, the action continues as if unblocked.",
    }),
    name: BOTH,
  };
}

type Hand = Array<[id: string, name: string]>;

/**
 * Alice's V1 holds `alice`; Bob holds `bob`. V1 has every Discipline these
 * cards need at superior; W has them at basic. The `blocker` carries +2
 * intercept, so it can block through the hunt's +1 stealth (p. 21).
 */
function game(alice: Hand, bob: Hand = [], o: { blocker?: "W" | "M"; wBlood?: number } = {}): GameState {
  const state = threeSeatGame();
  const defs = [defOf(card(OUB)), bothDef()];
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  const v1 = state.seats[0]!.minions[0]!;
  v1.disciplines = { cel: "superior", pro: "superior", pre: "superior", obf: "superior", obl: "superior", obt: "superior" };
  v1.blood = 4;
  state.seats[0]!.hand = alice.map(([id, name]) => ({ id, name }));
  const w = state.seats[1]!.minions[0]!;
  Object.assign(w, { blood: o.wBlood ?? 4, capacity: 6, disciplines: { pro: "basic", pre: "superior", obt: "basic", aus: "basic" } });
  Object.assign(state.seats[1]!.minions[1]!, { blood: 4, capacity: 6 });
  state.seats[1]!.hand = bob.map(([id, name]) => ({ id, name }));
  const blocker = state.seats[1]!.minions.find((m) => m.id === (o.blocker ?? "W"))!;
  blocker.attached.push({
    card: { id: "scope", name: "Scope" },
    locked: false,
    usedThisPhase: false,
    statics: { intercept: 2 },
    tags: [],
  });
  return state;
}

/** Bundle G's wave G5 built Oubliette; here it's still played by hand. */
const BASE = registryWithout(OUB);
const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, BASE));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const tool = (name: string, id: string, answer: string): string => `choice:${name}:${id}:hand:${answer}`;
const combat = (state: GameState): CombatFrame | undefined =>
  state.frames.find((f): f is CombatFrame => f.kind === "combat");
const action = (state: GameState): ActionFrame | undefined =>
  state.frames.find((f): f is ActionFrame => f.kind === "action");
const resolved = (state: GameState): boolean[] =>
  state.eventLog.flatMap((e) => (e.type === "ActionResolved" ? [e.success] : []));
const minion = (state: GameState, id: string): MinionState => {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
};
const mistStealth = (state: GameState): number =>
  state.eventLog.filter((e) => e.type === "StealthModified" && e.source === "Form of Mist").length;

/** Pass, a hand strike, end the press or Done, until `until` holds; every
 *  option offered on the way is recorded in `seen`. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean, seen: string[] = []): DecisionPoint | null {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) return null;
    if (until(dp)) return dp;
    seen.push(...ids(dp).map((id) => `${dp.seat}|${id}`));
    const answer =
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** Choose exactly `id`, as `seat`, and return the next decision. */
function use(engine: VtesEngine, seat: string, id: string): DecisionPoint | null {
  const dp = engine.decision();
  expect(dp?.seat).toBe(seat);
  expect(ids(dp), id).toContain(id);
  engine.choose(id);
  return engine.decision();
}

const at = (seat: string, window: string) => (dp: DecisionPoint): boolean => dp.seat === seat && dp.window === window;
const isWindow = (name: string) => (dp: DecisionPoint): boolean =>
  dp.options.some((o) => o.id.startsWith(`choice:${name}:`) && o.id.includes(":hand:"));
const done = (state: GameState) => (): boolean => resolved(state).length > 0;

/** Alice hunts with V1, Bob's `blocker` blocks; Alice's strike step. */
function blockedHunt(engine: VtesEngine, blocker = "W"): void {
  runTrace(engine, [["Alice", "hunt:V1"]]);
  walk(engine, (d) => d.options.some((o) => o.id === `block:${blocker}`));
  engine.choose(`block:${blocker}`);
  walk(engine, at("Alice", "combat.chooseStrike"));
  expect(action(engine.state)?.step).toBe("blocked");
}

/** Plays the built card `name` at `level` for `who`, as `seat`, from its
 *  strike step, then walks past its as-played window (p. 7). */
function strikeWith(engine: VtesEngine, seat: string, name: string, level: string, who: string, id: string): void {
  const stem = `play:${name}:${level}:${who}:`;
  const found = ids(engine.decision()).find((o) => o.startsWith(stem) && o.endsWith(`:${id}`));
  expect(found, stem).toBeDefined();
  use(engine, seat, found!);
  walk(engine, (d) => d.window !== "card.asPlayed");
}

/** Plays the hand card `name` at `level` for `who`; its strike window. */
function handPlay(engine: VtesEngine, seat: string, name: string, id: string, level: string, who: string): DecisionPoint {
  const stem = `play:${name}:${level}:${who}:`;
  const found = ids(engine.decision()).find((o) => o.startsWith(stem) && o.endsWith(`:${id}`));
  expect(found, stem).toBeDefined();
  use(engine, seat, found!);
  return walk(engine, isWindow(name))!;
}

/** Alice's Torrent superior, then Bob's strike step. */
function torrent(engine: VtesEngine): void {
  strikeWith(engine, "Alice", "Torrent", "superior", "V1", "t");
  walk(engine, at("Bob", "combat.chooseStrike"));
}

/** Alice's Form of Mist superior, then Bob's strike step. */
function mist(engine: VtesEngine): void {
  strikeWith(engine, "Alice", "Form of Mist", "superior", "V1", "fm");
  walk(engine, at("Bob", "combat.chooseStrike"));
}

/** Bob's W dodges with Form of Mist basic ("Strike: dodge"). */
function dodge(engine: VtesEngine, state: GameState): void {
  strikeWith(engine, "Bob", "Form of Mist", "basic", "W", "fm2");
  expect(combat(state)?.strikes.opposing?.dodge).toBe(true);
}

/** Bob's W ends the combat by hand (Oubliette's window) before any strike
 *  resolves. */
function endByHand(engine: VtesEngine): void {
  handPlay(engine, "Bob", OUB, "ob2", "basic", "W");
  use(engine, "Bob", tool(OUB, "ob2", "endcombat"));
}

// ---------------------------------------------------------------------------
// Torrent
// ---------------------------------------------------------------------------

describe("Torrent superior: the action continues only as its strike resolves", () => {
  it("resolves: the blocked hunt continues and gains its blood (positive control)", () => {
    const state = game([["t", "Torrent"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    torrent(engine);
    use(engine, "Bob", "strike:hand");
    walk(engine, () => !combat(state));
    const af = action(state)!;
    expect(af.step).toBe("A");
    expect(af.blockedBy).toBeNull();
    const blood = minion(state, "V1").blood;
    walk(engine, done(state));
    expect(resolved(state)).toEqual([true]);
    expect(minion(state, "V1").blood).toBe(blood + 1); // the hunt's blood (p. 21)
  });

  it("NEGATIVE, before resolution: the rider rides the strike, and the combat holds none", () => {
    const state = game([["t", "Torrent"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    torrent(engine);
    const cf = combat(state)!;
    expect(cf.strikes.acting?.combatEnds).toBe(true);
    expect(cf.strikes.acting?.ridersOnResolve).toEqual([{ kind: "continueAction", minion: "V1", bloodCost: 0, stealth: 0 }]);
    expect(cf.afterCombatEnds.some((r) => r.kind === "continueAction")).toBe(false);
    // Positive control: as the strike resolves, it is queued, once.
    use(engine, "Bob", "strike:hand");
    expect(cf.afterCombatEnds.filter((r) => r.kind === "continueAction")).toHaveLength(1);
  });

  it("NEGATIVE, never resolves: combat ended by another effect after Torrent is chosen, and the hunt fails", () => {
    const state = game([["t", "Torrent"]], [["ob2", OUB]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    torrent(engine);
    const cf = combat(state)!;
    expect(cf.strikes.acting?.ridersOnResolve).toHaveLength(1);
    endByHand(engine);
    walk(engine, done(state));
    expect(state.eventLog.some((e) => e.type === "CombatEnded")).toBe(true);
    expect(cf.afterCombatEnds.some((r) => r.kind === "continueAction")).toBe(false);
    expect(resolved(state)).toEqual([false]);
  });

  it("dodged: the hunt still continues (p. 33: a dodge cancels only effects on the dodging minion)", () => {
    const state = game([["t", "Torrent"]], [["fm2", "Form of Mist"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    torrent(engine);
    dodge(engine, state);
    const cf = combat(state);
    walk(engine, () => !combat(state));
    expect(cf?.afterCombatEnds.filter((r) => r.kind === "continueAction")).toHaveLength(1);
    expect(action(state)?.step).toBe("A");
    walk(engine, done(state));
    expect(resolved(state)).toEqual([true]);
  });

  it("against a first strike: the hunt continues, and the first strike deals nothing (p. 33, p. 34)", () => {
    const state = game([["t", "Torrent"]], [["qj", "Quick Jab"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    torrent(engine);
    strikeWith(engine, "Bob", "Quick Jab", "basic", "W", "qj");
    expect(combat(state)?.strikes.opposing?.firstStrike).toBe(true);
    const blood = minion(state, "V1").blood;
    walk(engine, () => !combat(state));
    expect(minion(state, "V1").blood).toBe(blood);
    expect(state.eventLog.some((e) => e.type === "DamageInflicted")).toBe(false);
    expect(action(state)?.step).toBe("A");
    walk(engine, done(state));
    expect(resolved(state)).toEqual([true]);
  });

  it("both strikes combat ends: both resolve, and the hunt continues", () => {
    // W's Catatonic Fear superior: its own rider shows that its strike
    // resolved too (1 damage to V1 after combat, at close range).
    const state = game([["t", "Torrent"]], [["cf2", "Catatonic Fear"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    torrent(engine);
    strikeWith(engine, "Bob", "Catatonic Fear", "superior", "W", "cf2");
    const cf = combat(state)!;
    expect(cf.strikes.opposing?.combatEnds).toBe(true);
    const blood = minion(state, "V1").blood;
    walk(engine, () => !combat(state));
    expect(cf.afterCombatEnds.map((r) => r.kind)).toEqual(["continueAction", "damage"]);
    expect(minion(state, "V1").blood).toBe(blood - 1);
    expect(action(state)?.step).toBe("A");
    walk(engine, done(state));
    expect(resolved(state)).toEqual([true]);
  });

  it("NEGATIVE, actor in torpor at End of Round: the hunt fails; a ready actor in the same fixture continues", () => {
    // No pooled card sends the acting vampire to torpor in the End of Round
    // after a combat-ends strike, so the engine's own op does it there, at
    // the End of Round step Bob's Taste of Vitae keeps open.
    for (const torpor of [true, false]) {
      const state = game([["t", "Torrent"]], [["tv", "Taste of Vitae"]]);
      const engine = engineFor(state);
      blockedHunt(engine);
      torrent(engine);
      use(engine, "Bob", "strike:hand");
      const eor = walk(engine, at("Bob", "combat.endOfRound"))!;
      expect(ids(eor).some((id) => id.startsWith("play:Taste of Vitae:basic:W"))).toBe(true);
      const cf = combat(state)!;
      expect(cf.afterCombatEnds.filter((r) => r.kind === "continueAction")).toHaveLength(1);
      if (torpor) engine.sendToTorpor("V1");
      expect(minion(state, "V1").inTorpor).toBe(torpor);
      walk(engine, done(state));
      expect(resolved(state), torpor ? "in torpor" : "ready").toEqual([!torpor]);
    }
  });
});

// ---------------------------------------------------------------------------
// Form of Mist
// ---------------------------------------------------------------------------

describe("Form of Mist superior: 1 blood and +1 stealth only when the action goes on", () => {
  it("resolves: burns 1 blood, adds +1 stealth, and the hunt continues (positive control)", () => {
    const state = game([["fm", "Form of Mist"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    mist(engine);
    expect(combat(state)?.strikes.acting?.ridersOnResolve).toEqual([{ kind: "continueAction", minion: "V1", bloodCost: 1, stealth: 1 }]);
    const blood = minion(state, "V1").blood;
    use(engine, "Bob", "strike:hand");
    walk(engine, () => !combat(state));
    expect(minion(state, "V1").blood).toBe(blood - 1);
    expect(mistStealth(state)).toBe(1);
    expect(action(state)?.step).toBe("A");
    walk(engine, done(state));
    expect(resolved(state)).toEqual([true]);
  });

  it("NEGATIVE, never resolves: no blood, no stealth, and the hunt fails", () => {
    const state = game([["fm", "Form of Mist"]], [["ob2", OUB]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    mist(engine);
    expect(combat(state)?.strikes.acting?.ridersOnResolve).toHaveLength(1);
    const blood = minion(state, "V1").blood;
    endByHand(engine);
    walk(engine, done(state));
    expect(minion(state, "V1").blood).toBe(blood);
    expect(mistStealth(state)).toBe(0);
    expect(resolved(state)).toEqual([false]);
  });

  it("dodged: still burns 1 blood, adds +1 stealth and continues (p. 33)", () => {
    const state = game([["fm", "Form of Mist"]], [["fm2", "Form of Mist"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    mist(engine);
    const blood = minion(state, "V1").blood;
    dodge(engine, state);
    walk(engine, () => !combat(state));
    expect(minion(state, "V1").blood).toBe(blood - 1);
    expect(mistStealth(state)).toBe(1);
    walk(engine, done(state));
    expect(resolved(state)).toEqual([true]);
  });

  it("NEGATIVE, actor in torpor at End of Round: no blood, no stealth, the hunt fails; ready, it pays and continues", () => {
    for (const torpor of [true, false]) {
      const state = game([["fm", "Form of Mist"]], [["tv", "Taste of Vitae"]]);
      const engine = engineFor(state);
      blockedHunt(engine);
      mist(engine);
      use(engine, "Bob", "strike:hand");
      walk(engine, at("Bob", "combat.endOfRound"));
      if (torpor) engine.sendToTorpor("V1");
      const blood = minion(state, "V1").blood;
      walk(engine, () => !combat(state));
      const label = torpor ? "in torpor" : "ready";
      expect(minion(state, "V1").blood, label).toBe(torpor ? blood : blood - 1);
      expect(mistStealth(state), label).toBe(torpor ? 0 : 1);
      walk(engine, done(state));
      expect(resolved(state), label).toEqual([!torpor]);
    }
  });
});

// ---------------------------------------------------------------------------
// The blocker's Torrent or Form of Mist (§14.17.12, 0.13.57)
// ---------------------------------------------------------------------------

describe("a blocker's Torrent or Form of Mist ends combat but never continues the action", () => {
  // "If this vampire was blocked": the blocker wasn't. Its strike still ends
  // combat; no continue is queued, no rider blood is paid, and the hunt fails
  // as blocked. The blocked actor's own copy, in the same fixture, continues.
  const CASES = [
    { name: "Torrent", id: "t", cardCost: 2, rider: { kind: "continueAction", minion: "V1", bloodCost: 0, stealth: 0 } },
    { name: "Form of Mist", id: "fm", cardCost: 0, rider: { kind: "continueAction", minion: "V1", bloodCost: 1, stealth: 1 } },
  ] as const;

  for (const c of CASES) {
    it(`NEGATIVE: W blocks and plays ${c.name} superior; combat ends, the hunt fails, W pays only the card's cost`, () => {
      const state = game([], [[c.id, c.name]]);
      Object.assign(minion(state, "W").disciplines, { cel: "superior", pro: "superior" });
      const engine = engineFor(state);
      blockedHunt(engine);
      use(engine, "Alice", "strike:hand");
      walk(engine, at("Bob", "combat.chooseStrike"));
      const wBlood = minion(state, "W").blood;
      const stealthEvents = (): number => state.eventLog.filter((e) => e.type === "StealthModified").length;
      const stealthBefore = stealthEvents(); // the hunt's own +1 (p. 21)
      strikeWith(engine, "Bob", c.name, "superior", "W", c.id);
      const cf = combat(state)!;
      // The strike ends combat, and carries no continue.
      expect(cf.strikes.opposing?.combatEnds).toBe(true);
      expect(cf.strikes.opposing?.ridersOnResolve).toBeUndefined();
      const seen: string[] = [];
      walk(engine, () => !combat(state), seen);
      expect(state.eventLog.some((e) => e.type === "CombatEnded")).toBe(true);
      expect(cf.afterCombatEnds.some((r) => r.kind === "continueAction")).toBe(false);
      // The action was never rewound to state A: still blocked, it fails.
      expect(action(state)?.step).not.toBe("A");
      // No rider blood, no stealth; only the card's own cost (Torrent 2).
      // V1's hand strike never resolves: W's ended the combat first.
      expect(minion(state, "W").blood).toBe(wBlood - c.cardCost);
      expect(state.eventLog.some((e) => e.type === "DamageInflicted")).toBe(false);
      expect(mistStealth(state)).toBe(0);
      expect(seen.some((s) => s.includes(`choice:${c.name}:`))).toBe(false);
      walk(engine, done(state), seen);
      expect(resolved(state)).toEqual([false]);
      expect(stealthEvents()).toBe(stealthBefore);
    });

    it(`positive control: V1, blocked, plays ${c.name} superior in the same fixture, and the hunt continues`, () => {
      const state = game([[c.id, c.name]], [[`${c.id}2`, c.name]]);
      Object.assign(minion(state, "W").disciplines, { cel: "superior", pro: "superior" });
      const engine = engineFor(state);
      blockedHunt(engine);
      strikeWith(engine, "Alice", c.name, "superior", "V1", c.id);
      expect(combat(state)?.strikes.acting?.ridersOnResolve).toEqual([c.rider]);
      const v1Blood = minion(state, "V1").blood;
      walk(engine, at("Bob", "combat.chooseStrike"));
      use(engine, "Bob", "strike:hand");
      walk(engine, () => !combat(state));
      expect(action(state)?.step).toBe("A");
      expect(minion(state, "V1").blood).toBe(v1Blood - c.rider.bloodCost);
      walk(engine, done(state));
      expect(resolved(state)).toEqual([true]);
    });
  }

  it("backstop: a continue rider naming the blocker, queued by hand, is ignored as combat ends", () => {
    const state = game([], [["fm", "Form of Mist"]]);
    Object.assign(minion(state, "W").disciplines, { pro: "superior" });
    const engine = engineFor(state);
    blockedHunt(engine);
    use(engine, "Alice", "strike:hand");
    walk(engine, at("Bob", "combat.chooseStrike"));
    strikeWith(engine, "Bob", "Form of Mist", "superior", "W", "fm");
    const cf = combat(state)!;
    expect(cf.afterCombatEnds.some((r) => r.kind === "continueAction")).toBe(false);
    // What the pre-0.13.57 compiler queued for the blocker's strike.
    cf.afterCombatEnds.push({ kind: "continueAction", minion: "W", bloodCost: 1, stealth: 1 });
    const wBlood = minion(state, "W").blood;
    walk(engine, () => !combat(state));
    expect(state.eventLog.some((e) => e.type === "CombatEnded")).toBe(true);
    expect(minion(state, "W").blood).toBe(wBlood);
    expect(mistStealth(state)).toBe(0);
    expect(action(state)?.step).not.toBe("A");
    walk(engine, done(state));
    expect(resolved(state)).toEqual([false]);
  });
});

// ---------------------------------------------------------------------------
// Fast Reaction after Torrent (regression)
// ---------------------------------------------------------------------------

describe("Fast Reaction after Torrent", () => {
  it("NEGATIVE: Fast Reaction played, a new combat begins and nothing continues [LSJ 19980109]; passed, the hunt continues", () => {
    for (const react of [true, false]) {
      const state = game([["t", "Torrent"]], [["fr", "Fast Reaction"]], { blocker: "M" });
      const engine = engineFor(state);
      blockedHunt(engine, "M");
      torrent(engine);
      use(engine, "Bob", "strike:hand");
      const fr = walk(engine, (d) => d.seat === "Bob" && ids(d).some((id) => id.startsWith("play:Fast Reaction:basic:W")))!;
      expect(action(state)?.step).toBe("afterBlockCombat");
      if (react) engine.choose(ids(fr).find((id) => id.startsWith("play:Fast Reaction:basic:W"))!);
      walk(engine, done(state));
      expect(state.eventLog.filter((e) => e.type === "CombatBegan"), react ? "reacted" : "passed").toHaveLength(react ? 2 : 1);
      expect(resolved(state), react ? "reacted" : "passed").toEqual([!react]);
    }
  });
});

// ---------------------------------------------------------------------------
// The dodge, per rider
// ---------------------------------------------------------------------------

describe("a dodge cancels only the riders on the dodging minion (p. 33)", () => {
  it("one strike with both riders, dodged: no burn window, and the action continues; undodged, both", () => {
    for (const dodged of [true, false]) {
      const state = game([["hb", BOTH]], dodged ? [["fm2", "Form of Mist"]] : []);
      const engine = engineFor(state);
      blockedHunt(engine);
      handPlay(engine, "Alice", BOTH, "hb", "superior", "V1");
      use(engine, "Alice", tool(BOTH, "hb", "strike:kind:ends"));
      use(engine, "Alice", tool(BOTH, "hb", "asifunblocked"));
      use(engine, "Alice", tool(BOTH, "hb", "done"));
      const cf = combat(state)!;
      expect(cf.strikes.acting?.ridersOnResolve?.map((r) => r.kind)).toEqual(["burnWindow", "continueAction"]);
      walk(engine, at("Bob", "combat.chooseStrike"));
      if (dodged) dodge(engine, state);
      const seen: string[] = [];
      walk(engine, done(state), seen);
      const label = dodged ? "dodged" : "undodged";
      expect(
        cf.afterCombatEnds.map((r) => r.kind),
        label,
      ).toEqual(dodged ? ["continueAction"] : ["burnWindow", "continueAction"]);
      expect(seen.some((s) => s.startsWith(`Alice|${tool(BOTH, "hb", "blood:W:-1")}`)), label).toBe(!dodged);
      expect(resolved(state), label).toEqual([true]);
    }
  });

  it("a dodge that does not work this round (Sanguinary Wind) drops neither rider", () => {
    // The riders used to ask only the strike's own flag, not the striker's.
    const state = game([["hb", BOTH]], [["fm2", "Form of Mist"]]);
    const engine = engineFor(state);
    blockedHunt(engine);
    handPlay(engine, "Alice", BOTH, "hb", "superior", "V1");
    use(engine, "Alice", tool(BOTH, "hb", "strike:kind:ends"));
    use(engine, "Alice", tool(BOTH, "hb", "asifunblocked"));
    use(engine, "Alice", tool(BOTH, "hb", "done"));
    const cf = combat(state)!;
    cf.strikesUndodgeableRound = { acting: true, opposing: false };
    walk(engine, at("Bob", "combat.chooseStrike"));
    dodge(engine, state);
    walk(engine, done(state), []);
    expect(cf.afterCombatEnds.map((r) => r.kind)).toEqual(["burnWindow", "continueAction"]);
  });

  it("Oubliette dodged burns nothing, beside Torrent dodged, which continues", () => {
    const oub = game([["ob", OUB]], [["fm2", "Form of Mist"]]);
    const e1 = engineFor(oub);
    blockedHunt(e1);
    handPlay(e1, "Alice", OUB, "ob", "superior", "V1");
    use(e1, "Alice", tool(OUB, "ob", "strike:kind:ends"));
    use(e1, "Alice", tool(OUB, "ob", "done"));
    walk(e1, at("Bob", "combat.chooseStrike"));
    dodge(e1, oub);
    const seen: string[] = [];
    walk(e1, done(oub), seen);
    expect(seen.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);
    expect(resolved(oub)).toEqual([false]);

    const tor = game([["t", "Torrent"]], [["fm2", "Form of Mist"]]);
    const e2 = engineFor(tor);
    blockedHunt(e2);
    torrent(e2);
    dodge(e2, tor);
    walk(e2, done(tor));
    expect(resolved(tor)).toEqual([true]);
  });
});

// ---------------------------------------------------------------------------
// Question 4: the four siblings
// ---------------------------------------------------------------------------

describe("the four siblings ride their strike, and a dodge cancels three", () => {
  /** Alice's `name` superior (or `level`) against Bob's W, dodged or not. */
  function sibling(name: string, id: string, dodged: boolean, level = "superior", wBlood?: number) {
    const state = game([[id, name]], dodged ? [["fm2", "Form of Mist"]] : [], wBlood !== undefined ? { wBlood } : {});
    const engine = engineFor(state);
    blockedHunt(engine);
    strikeWith(engine, "Alice", name, level, "V1", id);
    walk(engine, at("Bob", "combat.chooseStrike"));
    const cf = combat(state)!;
    // Ridden, not queued.
    expect(cf.afterCombatEnds).toEqual([]);
    if (dodged) dodge(engine, state);
    const w = minion(state, "W");
    const before = { blood: w.blood };
    walk(engine, () => !combat(state));
    return { state, engine, cf, w, before };
  }

  it("Catatonic Fear dodged deals no damage [LSJ 19980526]; undodged, 1", () => {
    const hit = sibling("Catatonic Fear", "cf", false);
    expect(hit.cf.strikes.acting?.ridersOnResolve?.map((r) => r.kind)).toEqual(["damage"]);
    expect(hit.w.blood).toBe(hit.before.blood - 1);
    const miss = sibling("Catatonic Fear", "cf", true);
    expect(miss.cf.afterCombatEnds.some((r) => r.kind === "damage")).toBe(false);
    expect(miss.w.blood).toBe(miss.before.blood);
  });

  it("Kiss of Cathari dodged stuns nobody [LSJ 20070124]; undodged, W is stunned", () => {
    const hit = sibling("Kiss of Cathari", "kc", false);
    expect(hit.cf.strikes.acting?.ridersOnResolve?.map((r) => r.kind)).toEqual(["stun"]);
    expect(stunned(hit.w)).toBe(true);
    const miss = sibling("Kiss of Cathari", "kc", true);
    expect(miss.cf.afterCombatEnds.some((r) => r.kind === "stun")).toBe(false);
    expect(stunned(miss.w)).toBe(false);
  });

  it("Mercy for the Weak dodged gives no blood (p. 33); undodged, W gains 1", () => {
    const hit = sibling("Mercy for the Weak", "mw", false, "basic", 1);
    expect(hit.cf.strikes.acting?.ridersOnResolve).toEqual([{ kind: "gainBlood", minion: "W", amount: 1 }]);
    expect(hit.w.blood).toBe(hit.before.blood + 1);
    const miss = sibling("Mercy for the Weak", "mw", true, "basic", 1);
    expect(miss.cf.afterCombatEnds.some((r) => r.kind === "gainBlood")).toBe(false);
    expect(miss.w.blood).toBe(miss.before.blood);
  });

  it("Pass Through Shadow dodged still attaches (p. 33), as undodged does; its basic never does", () => {
    for (const dodged of [false, true]) {
      const s = sibling("Pass Through Shadow", "pts", dodged);
      expect(s.cf.afterCombatEnds.map((r) => r.kind), dodged ? "dodged" : "undodged").toEqual(["attachSelf"]);
      const entry = minion(s.state, "V1").attached.find((p) => p.card.id === "pts");
      expect(entry?.tags, dodged ? "dodged" : "undodged").toContain("burnForStealth");
    }
    const basic = sibling("Pass Through Shadow", "pts", true, "basic");
    expect(basic.cf.strikes.acting?.ridersOnResolve).toBeUndefined();
    expect(minion(basic.state, "V1").attached.some((p) => p.card.id === "pts")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The compile-time guard
// ---------------------------------------------------------------------------

describe("compileSpec: an after-combat rider needs its combat-ends strike", () => {
  const torrentSpec = cardSpecs.find((s) => s.name === "Torrent")!;

  it("compiles every built card that prints one (positive control)", () => {
    expect(torrentSpec).toBeDefined();
    for (const s of cardSpecs.filter((x) => x.modes.some((m) => m.effects.some((e) => e.kind === "afterCombatEnds")))) {
      expect(() => compileSpec(s), s.name).not.toThrow();
    }
  });

  it("NEGATIVE: throws for a mode with continueAction and no strikeCombatEnds", () => {
    const broken = {
      ...torrentSpec,
      modes: [
        torrentSpec.modes[0]!,
        { ...torrentSpec.modes[1]!, effects: torrentSpec.modes[1]!.effects.filter((e) => e.kind !== "strikeCombatEnds") },
      ],
    };
    expect(() => compileSpec(broken)).toThrow(/Torrent: an "after combat ends" rider \(afterCombatEnds\) needs a "Strike: combat ends"/);
  });
});
