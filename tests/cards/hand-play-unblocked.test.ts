/**
 * Any card tables, §14.3 Tool B: "the action continues as if unblocked"
 * (docs/hand-play-design.md §14.3, §14.12, built 0.13.48).
 *
 * Shadow Body: "[obt] Strike: combat ends. [OBT] As above, and if this
 * vampire was blocked while performing a non-bleed non-political action,
 * the action continues as if unblocked."
 *
 * The reader marks the line and the action it names; the strike window
 * offers `asIfUnblocked` beside the combat-ends strike, only to the blocked
 * actor of a block combat of such an action; Done queues the built Torrent
 * rider (`continueAction`, no blood, no stealth), so the action goes on as
 * a built card's does. Every case has its negative space.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { ActionFrame, CombatFrame, DecisionPoint, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { handPrecons } from "../../src/ui/handprecons.ts";
import { registryWithout, runTrace, threeSeatGame } from "../engine/fixtures.ts";
import { asHalfBuilt } from "./hand-precon-fixture.ts";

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
const why = (c: CatalogCard): string => {
  const v = handCardDef(c);
  return "refused" in v ? v.refused : "ADMITTED";
};
/** Shadow Body with another text: the reader's own sentences under test. */
const variant = (text: string): CatalogCard => ({ ...card("Shadow Body"), text });

const SB = "Shadow Body";
const FLOW = "Flow Within the Mountain";
const POLITICS = "Hand Politics";

function politicsDef(): HandCardDef {
  return {
    name: POLITICS,
    types: ["Political Action"],
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
  };
}

/** Alice's V1 has Obtenebration and Visceratika at superior and holds
 *  Shadow Body and Flow Within the Mountain, both read from the catalogue;
 *  `extra` defs are on the table too. */
function game(extra: HandCardDef[] = []): GameState {
  const state = threeSeatGame();
  const defs = [defOf(card(SB)), defOf(card(FLOW)), politicsDef(), ...extra];
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  const v1 = state.seats[0]!.minions[0]!;
  v1.disciplines = { obt: "superior", vis: "superior", ani: "basic" };
  v1.blood = 4;
  state.seats[0]!.hand = [
    { id: "sb", name: SB },
    { id: "fw", name: FLOW },
    { id: "pp", name: POLITICS },
  ];
  // W can block through a hunt's and a political action's +1 stealth
  // (p. 21, p. 24).
  state.seats[1]!.minions[0]!.attached.push({
    card: { id: "scope", name: "Scope" },
    locked: false,
    usedThisPhase: false,
    statics: { intercept: 2 },
    tags: [],
  });
  return state;
}

/** Bundle G's wave G5 built Shadow Body, and it's the one card that prints
 *  this rider with its condition, so these tests play it by hand as it was. */
const BASE = registryWithout(SB);
const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, BASE));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const tool = (name: string, id: string, answer: string): string => `choice:${name}:${id}:hand:${answer}`;
const combat = (state: GameState): CombatFrame | undefined =>
  state.frames.find((f): f is CombatFrame => f.kind === "combat");
const action = (state: GameState): ActionFrame | undefined =>
  state.frames.find((f): f is ActionFrame => f.kind === "action");

/** Pass, a hand strike, end the press or Done, until `until` holds. */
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
const isWindow = (name: string) => (dp: DecisionPoint): boolean =>
  dp.options.some((o) => o.id.startsWith(`choice:${name}:`) && o.id.includes(":hand:"));

/** Alice takes `announce` with V1, Bob's W blocks, and the strike step. */
function blockedStrike(engine: VtesEngine, announce: string): void {
  runTrace(engine, [["Alice", announce]]);
  walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
  engine.choose("block:W");
  walk(engine, at("Alice", "combat.chooseStrike"));
}

/** Plays `name` (id `id`) at `level` for `minion` by `seat`, and returns
 *  its strike window once it is past its as-played window (p. 7). A card
 *  with two lines at one level names the line by a variant
 *  (`play:Flow Within the Mountain:superior:V1:vis2:fw`). */
function play(engine: VtesEngine, seat: string, name: string, id: string, level: string, minion: string): DecisionPoint {
  const stem = `play:${name}:${level}:${minion}:`;
  const found = ids(engine.decision()).find((o) => o.startsWith(stem) && o.endsWith(`:${id}`));
  expect(found, stem).toBeDefined();
  use(engine, seat, found!);
  return walk(engine, isWindow(name));
}

/** The window's strike made "combat ends". */
function ends(engine: VtesEngine, seat: string, name: string, id: string): DecisionPoint {
  return use(engine, seat, tool(name, id, "strike:kind:ends"));
}

const resolved = (state: GameState): boolean[] =>
  state.eventLog.flatMap((e) => (e.type === "ActionResolved" ? [e.success] : []));

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("handCardDef: as if unblocked", () => {
  it("reads Shadow Body: the superior line, and only it, continues a non-bleed non-political action", () => {
    expect(defOf(card(SB)).modes.map((m) => [m.level, m.disciplines.join(), m.combat])).toEqual([
      ["basic", "obt", { window: "chooseStrike", strike: true }],
      ["superior", "obt", { window: "chooseStrike", strike: true, unblocked: "nonBleedNonPolitical" }],
    ]);
  });

  it("reads Flow Within the Mountain: its superior line continues any action", () => {
    expect(defOf(card(FLOW)).modes.map((m) => [m.level, m.disciplines.join(), m.combat])).toEqual([
      ["basic", "tha", { window: "press" }],
      ["basic", "vis", { window: "chooseStrike", strike: true }],
      ["superior", "vis", { window: "chooseStrike", strike: true, unblocked: "any" }],
    ]);
  });

  it("reads each printed action: a non-bleed one, and one other than bleeding", () => {
    const line = (what: string) =>
      variant(`[obt] Strike: combat ends. If this vampire was blocked while performing ${what}, the action continues as if unblocked.`);
    expect(defOf(line("a non-bleed action")).modes[0]!.combat?.unblocked).toBe("nonBleed");
    expect(defOf(line("an action other than bleeding")).modes[0]!.combat?.unblocked).toBe("nonBleed");
  });

  it("REFUSES an action it can't read, by that reason", () => {
    expect(
      why(
        variant(
          "[obt] Strike: combat ends.\n[OBT] As above, and if this vampire was blocked while performing a hunt action, the action continues as if unblocked.",
        ),
      ),
    ).toMatch(/^the action it continues as if unblocked can't be read yet: .*a hunt action/);
  });

  it("REFUSES the clause beside any strike but combat ends, own or repeated", () => {
    expect(
      why(variant("[obt] Strike: dodge. If this vampire was blocked while performing an action, the action continues as if unblocked.")),
    ).toMatch(/is read only beside a "Strike: combat ends"/);
    // "As above, but for 3 damage" is no longer the combat-ends strike.
    expect(
      why(
        variant(
          "[obt] Strike: combat ends.\n[OBT] As above, but for 3 damage, and if this vampire was blocked while performing an action, the action continues as if unblocked.",
        ),
      ),
    ).toMatch(/is read only beside a "Strike: combat ends"/);
    // A line with no strike at all.
    expect(
      why(variant("[obt] Maneuver.\n[OBT] As above, and if this vampire was blocked while performing an action, the action continues as if unblocked.")),
    ).toMatch(/is read only beside a "Strike: combat ends"/);
  });

  it("NEGATIVE: the siblings keep the refusals they had, at other sentences", () => {
    expect(why(card("Toreador's Bane"))).toMatch(/its combat timing can't be read yet: "Only usable in combat with a Toreador/);
    expect(why(card("Morphean Blow"))).toMatch(/put on the opposing minion/);
    expect(why(card("Chameleon's Colors"))).toMatch(/no tool applies yet: "Press, or maneuver with an optional press\."/);
    expect(why(card("Mirror Image"))).toMatch(/Action Modifier\/Combat cards can't be played by hand yet/);
    expect(why(card("Shadow Boxing"))).toMatch(/Action Modifier\/Combat cards can't be played by hand yet/);
  });
});

// ---------------------------------------------------------------------------
// The offer, and the action going on
// ---------------------------------------------------------------------------

describe("the asIfUnblocked tool", () => {
  it("is offered to the blocked actor of a hunt beside combat ends, and the hunt then succeeds", () => {
    const state = game();
    const engine = engineFor(state);
    blockedStrike(engine, "hunt:V1");
    const w = play(engine, "Alice", SB, "sb", "superior", "V1");
    // NEGATIVE: not while the strike is a hand strike.
    expect(ids(w)).not.toContain(tool(SB, "sb", "asifunblocked"));
    const w2 = ends(engine, "Alice", SB, "sb");
    expect(ids(w2)).toContain(tool(SB, "sb", "asifunblocked"));
    const w3 = use(engine, "Alice", tool(SB, "sb", "asifunblocked"));
    // NEGATIVE: once only.
    expect(ids(w3)).not.toContain(tool(SB, "sb", "asifunblocked"));
    const af = action(state)!;
    use(engine, "Alice", tool(SB, "sb", "done"));
    // §14.17.2: the rider rides the combat-ends strike, and nothing is
    // queued on the combat until that strike resolves.
    expect(combat(state)?.strikes.acting?.ridersOnResolve).toEqual([{ kind: "continueAction", minion: "V1", bloodCost: 0, stealth: 0 }]);
    expect(combat(state)?.afterCombatEnds.some((r) => r.kind === "continueAction")).toBe(false);
    walk(engine, () => !combat(state));
    // The built rider: unblocked, back where blocks may still be declared.
    expect(af.blockedBy).toBeNull();
    expect(af.step).toBe("A");
    const blood = state.seats[0]!.minions[0]!.blood;
    walk(engine, () => resolved(state).length > 0);
    expect(resolved(state)).toEqual([true]);
    // The hunt's 1 blood (p. 21).
    expect(state.seats[0]!.minions[0]!.blood).toBe(blood + 1);
  });

  it("NEGATIVE control: without the tool, the blocked hunt fails", () => {
    const state = game();
    const engine = engineFor(state);
    blockedStrike(engine, "hunt:V1");
    play(engine, "Alice", SB, "sb", "superior", "V1");
    ends(engine, "Alice", SB, "sb");
    use(engine, "Alice", tool(SB, "sb", "done"));
    // The combat-ends strike is chosen, and carries no rider.
    expect(combat(state)?.strikes.acting?.combatEnds).toBe(true);
    expect(combat(state)?.strikes.acting?.ridersOnResolve).toBeUndefined();
    walk(engine, () => resolved(state).length > 0);
    expect(resolved(state)).toEqual([false]);
  });

  it("NEGATIVE: a strike changed away from combat ends takes the mark with it", () => {
    const state = game();
    const engine = engineFor(state);
    blockedStrike(engine, "hunt:V1");
    play(engine, "Alice", SB, "sb", "superior", "V1");
    ends(engine, "Alice", SB, "sb");
    use(engine, "Alice", tool(SB, "sb", "asifunblocked"));
    const w = use(engine, "Alice", tool(SB, "sb", "strike:kind:dodge"));
    expect(ids(w)).not.toContain(tool(SB, "sb", "asifunblocked"));
    // Back to combat ends: offered again, as the mark went with the kind.
    expect(ids(use(engine, "Alice", tool(SB, "sb", "strike:kind:ends")))).toContain(tool(SB, "sb", "asifunblocked"));
    engine.choose(tool(SB, "sb", "done"));
    // Done without marking again: the combat-ends strike carries no rider
    // (§14.17.2 reads the strike, where the rider would ride).
    expect(combat(state)?.strikes.acting?.combatEnds).toBe(true);
    expect(combat(state)?.strikes.acting?.ridersOnResolve).toBeUndefined();
  });

  it("NEGATIVE: Shadow Body's basic line prints no clause, so no tool", () => {
    const state = game();
    const engine = engineFor(state);
    blockedStrike(engine, "hunt:V1");
    play(engine, "Alice", SB, "sb", "basic", "V1");
    const w = ends(engine, "Alice", SB, "sb");
    expect(ids(w).some((id) => id.endsWith(":asifunblocked"))).toBe(false);
  });

  it("NEGATIVE: not for a blocked bleed; Flow Within the Mountain ('an action') is, on the same bleed", () => {
    const sb = game();
    const e1 = engineFor(sb);
    blockedStrike(e1, "bleed:V1");
    play(e1, "Alice", SB, "sb", "superior", "V1");
    expect(ids(ends(e1, "Alice", SB, "sb")).some((id) => id.endsWith(":asifunblocked"))).toBe(false);

    const flow = game();
    const e2 = engineFor(flow);
    blockedStrike(e2, "bleed:V1");
    play(e2, "Alice", FLOW, "fw", "superior", "V1");
    expect(ids(ends(e2, "Alice", FLOW, "fw"))).toContain(tool(FLOW, "fw", "asifunblocked"));
  });

  it("NEGATIVE: not for a blocked political action; a non-bleed line is, on the same action", () => {
    const sb = game();
    const e1 = engineFor(sb);
    blockedStrike(e1, `play:${POLITICS}:basic:V1:pp`);
    expect(action(sb)?.political).toBe(true);
    play(e1, "Alice", SB, "sb", "superior", "V1");
    expect(ids(ends(e1, "Alice", SB, "sb")).some((id) => id.endsWith(":asifunblocked"))).toBe(false);

    // Positive control: a non-bleed reading on the very same action.
    const nonBleed = defOf(
      variant(
        "[obt] Strike: combat ends. If this vampire was blocked while performing a non-bleed action, the action continues as if unblocked.",
      ),
    );
    const name = "Hand Non-Bleed";
    const pol = game([{ ...nonBleed, name }]);
    pol.seats[0]!.hand.push({ id: "nb", name });
    const e2 = engineFor(pol);
    blockedStrike(e2, `play:${POLITICS}:basic:V1:pp`);
    play(e2, "Alice", name, "nb", "basic", "V1");
    expect(ids(ends(e2, "Alice", name, "nb"))).toContain(tool(name, "nb", "asifunblocked"));
  });

  it("NEGATIVE: never for the blocking minion", () => {
    const state = game();
    const w = state.seats[1]!.minions[0]!;
    w.disciplines = { obt: "superior" };
    w.blood = 4;
    state.seats[1]!.hand = [{ id: "sb2", name: SB }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "hunt:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    walk(engine, (d) => d.seat === "Bob" && d.options.some((o) => o.id === "play:Shadow Body:superior:W:sb2"));
    const bw = play(engine, "Bob", SB, "sb2", "superior", "W");
    const bw2 = ends(engine, "Bob", SB, "sb2");
    expect(ids(bw).length).toBeGreaterThan(0);
    expect(ids(bw2).some((id) => id.endsWith(":asifunblocked"))).toBe(false);
  });

  it("NEGATIVE: never in a combat that no block began (a rush, [RTR 19970630])", () => {
    const state = game([defOf(card("Sense Death"))]);
    state.seats[0]!.hand.push({ id: "sd", name: "Sense Death" });
    state.seats[1]!.minions[0]!.capacity = 4; // W: younger
    const engine = engineFor(state);
    const rush = ids(engine.decision()).find((id) => id.startsWith("play:Sense Death:basic:V1") && /:W(:|$)/.test(id));
    expect(rush).toBeDefined();
    engine.choose(rush!);
    walk(engine, at("Alice", "combat.chooseStrike"));
    expect(combat(state)?.fromBlock).toBe(false);
    play(engine, "Alice", SB, "sb", "superior", "V1");
    expect(ids(ends(engine, "Alice", SB, "sb")).some((id) => id.endsWith(":asifunblocked"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// §14.17.2 (0.13.53): the rider waits for its strike
// ---------------------------------------------------------------------------

describe("Shadow Body's rider waits for its combat-ends strike to resolve", () => {
  /** A blocked hunt, Shadow Body superior made combat ends and marked, Done;
   *  Bob's W holds `bob` and has Obtenebration and Protean at basic. */
  function marked(bob: Array<[string, string]>): { state: GameState; engine: VtesEngine } {
    const state = game();
    const w = state.seats[1]!.minions[0]!;
    Object.assign(w, { blood: 4, disciplines: { obt: "basic", pro: "basic" } });
    state.seats[1]!.hand = bob.map(([id, name]) => ({ id, name }));
    const engine = engineFor(state);
    blockedStrike(engine, "hunt:V1");
    play(engine, "Alice", SB, "sb", "superior", "V1");
    ends(engine, "Alice", SB, "sb");
    use(engine, "Alice", tool(SB, "sb", "asifunblocked"));
    use(engine, "Alice", tool(SB, "sb", "done"));
    const cf = combat(state)!;
    // On the strike at Done, and not on the combat.
    expect(cf.strikes.acting?.ridersOnResolve).toEqual([{ kind: "continueAction", minion: "V1", bloodCost: 0, stealth: 0 }]);
    expect(cf.afterCombatEnds).toEqual([]);
    walk(engine, at("Bob", "combat.chooseStrike"));
    return { state, engine };
  }

  it("NEGATIVE, never resolves: W ends the combat by hand first, and the hunt fails", () => {
    const { state, engine } = marked([["sb2", SB]]);
    const cf = combat(state)!;
    play(engine, "Bob", SB, "sb2", "basic", "W");
    use(engine, "Bob", tool(SB, "sb2", "endcombat"));
    walk(engine, () => resolved(state).length > 0);
    expect(state.eventLog.some((e) => e.type === "CombatEnded")).toBe(true);
    expect(cf.afterCombatEnds.some((r) => r.kind === "continueAction")).toBe(false);
    expect(resolved(state)).toEqual([false]);
  });

  it("resolves: queued as the strike resolves, and the hunt continues (positive control)", () => {
    const { state, engine } = marked([["sb2", SB]]);
    const cf = combat(state)!;
    use(engine, "Bob", "strike:hand");
    expect(cf.afterCombatEnds.filter((r) => r.kind === "continueAction")).toHaveLength(1);
    walk(engine, () => resolved(state).length > 0);
    expect(resolved(state)).toEqual([true]);
  });

  it("dodged: the hunt still continues (p. 33: a dodge cancels only effects on the dodging minion)", () => {
    const { state, engine } = marked([["fm2", "Form of Mist"]]);
    const dodge = ids(engine.decision()).find((id) => id.startsWith("play:Form of Mist:basic:W:") && id.endsWith(":fm2"));
    expect(dodge).toBeDefined();
    engine.choose(dodge!);
    walk(engine, () => !combat(state) || combat(state)!.strikes.opposing !== null);
    expect(combat(state)?.strikes.opposing?.dodge).toBe(true);
    walk(engine, () => resolved(state).length > 0);
    expect(resolved(state)).toEqual([true]);
  });

  it("NEGATIVE, actor in torpor at End of Round: the hunt fails; a ready actor in the same fixture continues", () => {
    // No pooled card sends the actor to torpor there, so the engine's own
    // op does, at the End of Round step Bob's Taste of Vitae keeps open.
    for (const torpor of [true, false]) {
      const { state, engine } = marked([["tv", "Taste of Vitae"]]);
      use(engine, "Bob", "strike:hand");
      walk(engine, at("Bob", "combat.endOfRound"));
      if (torpor) engine.sendToTorpor("V1");
      walk(engine, () => resolved(state).length > 0);
      expect(resolved(state), torpor ? "in torpor" : "ready").toEqual([!torpor]);
    }
  });
});

// ---------------------------------------------------------------------------
// The deck
// ---------------------------------------------------------------------------

describe("Parliament of Shadows", () => {
  // §14.13 (0.13.49): Tool C read Oubliette, the last card that held it
  // back. §14.16 (0.13.52): the vampire-reader audit refused Carolina
  // Vález's immunity; §14.17.11 (0.13.56) built it, so nothing holds it
  // back (tests/cards/hand-play-carolina-valez.test.ts).
  // Every card in it is built now (Bundle G wave G8), so the registry deals
  // it. This asks whether hand play carries it with Shadow Body unbuilt.
  it("no longer waits on Shadow Body", () => {
    const deck = handPrecons(asHalfBuilt(catalog, "Sabbat Preconstructed", "Parliament of Shadows", [SB]))[0];
    expect(deck).toBeDefined();
    expect(deck!.byHand).toBeGreaterThan(0);
    const blocked = deck!.blocked.map((b) => b.name);
    expect(blocked).not.toContain(SB);
    expect(blocked).toEqual([]);
  });
});
