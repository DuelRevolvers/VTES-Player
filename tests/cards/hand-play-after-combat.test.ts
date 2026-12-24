/**
 * Any card tables, §14.4 Tool C: a clause after combat ends
 * (docs/hand-play-design.md §14.4, §14.13, built 0.13.49).
 *
 * Oubliette: "[obt] Strike: combat ends. [OBT] As above, and the opposing
 * minion burns 1 blood or life after combat ends (even at long range)."
 *
 * The reader marks the superior line; Done puts a `burnWindow` rider on the
 * combat-ends strike, which the engine queues only as that strike RESOLVES
 * undodged [LSJ 19980526]. Once combat has ended, the rider opens the card's
 * window for its player, above the action, so it is asked before the action
 * goes on. The window offers the built blood tool on the opposing minion,
 * once. A new combat (Fast Reaction, Psyche!) loses it [RTR 20020501].
 * Every case has its negative space.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { ActionFrame, ChoiceFrame, CombatFrame, DecisionPoint, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { handPrecons } from "../../src/ui/handprecons.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { makeAlly, registryWithout, runTrace, threeSeatGame } from "../engine/fixtures.ts";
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
/** Oubliette with another text: the reader's own sentences under test. */
const variant = (text: string): CatalogCard => ({ ...card(OUB), text });

const OUB = "Oubliette";
const RANGE = "Hand Range";

/** A combat card played before range, whose window has the range tool. */
function rangeDef(): HandCardDef {
  return {
    name: RANGE,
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
}

/** Alice's V1 has Obtenebration at superior and holds Oubliette, read from
 *  the catalogue; Bob's W has it at basic. */
function game(): GameState {
  const state = threeSeatGame();
  const defs = [defOf(card(OUB)), rangeDef()];
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  const v1 = state.seats[0]!.minions[0]!;
  v1.disciplines = { obt: "superior" };
  v1.blood = 4;
  state.seats[0]!.hand = [
    { id: "ob", name: OUB },
    { id: "hr", name: RANGE },
  ];
  const w = state.seats[1]!.minions[0]!;
  w.disciplines = { obt: "basic", cel: "superior" };
  return state;
}

/** Bundle G's wave G5 built Oubliette, and it's the one card that prints this
 *  clause, so these tests play it by hand as it was. */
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
const minion = (state: GameState, id: string) => state.seats.flatMap((s) => s.minions).find((m) => m.id === id);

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
/** The after-combat window: a hand window for the card with `burnOn`. */
const afterWindow = (state: GameState): ChoiceFrame | undefined => {
  const top = state.frames.at(-1);
  return top?.kind === "choice" && top.cardName === OUB && top.params["burnOn"] !== undefined ? top : undefined;
};

/** Alice bleeds with V1 and Bob's `blocker` blocks; the strike step. */
function blockedStrike(engine: VtesEngine, blocker = "W"): void {
  runTrace(engine, [["Alice", "bleed:V1"]]);
  walk(engine, (d) => d.options.some((o) => o.id === `block:${blocker}`));
  engine.choose(`block:${blocker}`);
  walk(engine, at("Alice", "combat.chooseStrike"));
}

/** Plays `name` (id `id`) at `level` for `who` by `seat`; its strike window. */
function play(engine: VtesEngine, seat: string, name: string, id: string, level: string, who: string): DecisionPoint {
  const stem = `play:${name}:${level}:${who}:`;
  const found = ids(engine.decision()).find((o) => o.startsWith(stem) && o.endsWith(`:${id}`));
  expect(found, stem).toBeDefined();
  use(engine, seat, found!);
  return walk(engine, isWindow(name))!;
}

/** Alice's Oubliette at `level`, its strike made `kind`, and Done. */
function oubliette(engine: VtesEngine, level: "basic" | "superior", kind = "ends"): void {
  play(engine, "Alice", OUB, "ob", level, "V1");
  if (kind !== "hand") use(engine, "Alice", tool(OUB, "ob", `strike:kind:${kind}`));
  use(engine, "Alice", tool(OUB, "ob", "done"));
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("handCardDef: after combat ends", () => {
  it("reads Oubliette: the superior line, and only it, burns 1 after combat ends", () => {
    expect(defOf(card(OUB)).modes.map((m) => [m.level, m.disciplines.join(), m.combat])).toEqual([
      ["basic", "obt", { window: "chooseStrike", strike: true }],
      ["superior", "obt", { window: "chooseStrike", strike: true, afterCombatBurn: 1 }],
    ]);
  });

  it("reads the clause on a line's own combat-ends strike too", () => {
    const def = defOf(
      variant("[obt] Strike: combat ends. The opposing minion burns 1 blood or life after combat ends (even at long range)."),
    );
    expect(def.modes[0]!.combat).toEqual({ window: "chooseStrike", strike: true, afterCombatBurn: 1 });
  });

  it("REFUSES the clause folded into the strike's own sentence (Loving Agony's shape)", () => {
    expect(
      why(variant("[obt] Strike: combat ends, and the opposing minion burns 1 blood or life after combat ends (even at long range).")),
    ).toMatch(/^what it does after combat ends can't be read yet: "Strike: combat ends, and/);
  });

  it("REFUSES the clause beside any strike but combat ends, own or repeated", () => {
    expect(
      why(variant("[obt] Strike: dodge. The opposing minion burns 1 blood or life after combat ends (even at long range).")),
    ).toMatch(/^"burns 1 blood or life after combat ends" is read only beside a "Strike: combat ends"/);
    expect(
      why(
        variant(
          "[obt] Strike: combat ends.\n[OBT] As above, but for 3 damage, and the opposing minion burns 1 blood or life after combat ends (even at long range).",
        ),
      ),
    ).toMatch(/is read only beside a "Strike: combat ends"/);
    expect(
      why(
        variant(
          "[obt] Maneuver.\n[OBT] As above, and the opposing minion burns 1 blood or life after combat ends (even at long range).",
        ),
      ),
    ).toMatch(/is read only beside a "Strike: combat ends"/);
  });

  it("REFUSES every near miss by its own reason, quoting the sentence", () => {
    const near = [
      // Another amount, another victim, a range condition, no "(even …)".
      "[obt] Strike: combat ends.\n[OBT] As above, and the opposing minion burns 2 blood or life after combat ends (even at long range).",
      "[obt] Strike: combat ends.\n[OBT] As above, and this vampire burns 1 blood after combat ends.",
      "[obt] Strike: combat ends.\n[OBT] As above, and after combat ends, if the range is close, the opposing minion burns 1 blood or life.",
      "[obt] Strike: combat ends.\n[OBT] As above, and the opposing minion burns 1 blood or life after combat ends.",
    ];
    for (const text of near) {
      expect(why(variant(text)), text).toMatch(/^what it does after combat ends can't be read yet: "/);
    }
    // The siblings that do something else after combat ends.
    expect(why(card("Loving Agony"))).toMatch(/^what it does after combat ends can't be read yet: "Strike: combat ends, and inflict 1 unpreventable damage/);
    expect(why(card("Imposing Phantasm"))).toMatch(/^what it does after combat ends can't be read yet: "After combat ends, if the opposing minion is ready/);
  });

  it("REFUSES the clause twice on one line", () => {
    expect(
      why(
        variant(
          "[obt] Strike: combat ends. The opposing minion burns 1 blood or life after combat ends (even at long range). The opposing minion burns 1 blood or life after combat ends (even at long range).",
        ),
      ),
    ).toMatch(/^a combat line that burns twice after combat ends can't be read/);
  });
});

// ---------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------

describe("Oubliette's window after combat ends", () => {
  it("opens for Alice right after combat ends, before the action goes on, with the blood tool on W, once", () => {
    const state = game();
    const engine = engineFor(state);
    blockedStrike(engine);
    const cf = combat(state)!;
    oubliette(engine, "superior");
    // Chosen, not yet resolved: nothing is queued at Done [LSJ 19980526].
    expect(cf.afterCombatEnds.some((r) => r.kind === "burnWindow")).toBe(false);
    const dp = walk(engine, () => afterWindow(state) !== undefined)!;
    // Combat has ended; the action is still blocked and has not resolved.
    expect(combat(state)).toBeUndefined();
    expect(state.eventLog.some((e) => e.type === "CombatEnded")).toBe(true);
    expect(action(state)?.step).toBe("blocked");
    expect(resolved(state)).toEqual([]);
    expect(state.frames.at(-2)?.kind).toBe("action");
    // The card's player, and only the clause: Done and W's 1 blood.
    expect(dp.seat).toBe("Alice");
    expect(ids(dp)).toEqual([tool(OUB, "ob", "done"), tool(OUB, "ob", "blood:W:-1")]);
    expect(dp.options[1]!.label).toMatch(/^Oubliette by hand: W burns 1 blood \("the opposing minion burns 1 blood or life after combat ends"\)$/);
    expect(cf.afterCombatEnds.filter((r) => r.kind === "burnWindow")).toHaveLength(1);
    const blood = minion(state, "W")!.blood;
    const next = use(engine, "Alice", tool(OUB, "ob", "blood:W:-1"));
    expect(minion(state, "W")!.blood).toBe(blood - 1);
    const used = state.eventLog.filter((e) => e.type === "HandToolUsed" && e.card === OUB && e.tool === "blood");
    expect(used).toEqual([{ type: "HandToolUsed", seat: "Alice", card: OUB, tool: "blood", target: "W", delta: -1, afterCombat: true }]);
    // The log line names the clause and when it applies.
    expect(narrate(used[0]!, state)?.text).toMatch(/^Alice applied Oubliette by hand: after combat ends, Bob's W burns 1 blood or life\.$/);
    // NEGATIVE: once only; the window stays until Done.
    expect(ids(next)).toEqual([tool(OUB, "ob", "done")]);
    use(engine, "Alice", tool(OUB, "ob", "done"));
    const seen: string[] = [];
    walk(engine, () => resolved(state).length > 0, seen);
    expect(resolved(state)).toEqual([false]);
    // NEGATIVE: never a second window.
    expect(seen.filter((s) => s.includes(`choice:${OUB}:`))).toEqual([]);
  });

  it("burns an ally's life, and an ally burned at 0 leaves only Done", () => {
    const state = game();
    state.seats[1]!.minions[0] = makeAlly("A1", "Bob", 1);
    const engine = engineFor(state);
    blockedStrike(engine, "A1");
    oubliette(engine, "superior");
    const dp = walk(engine, () => afterWindow(state) !== undefined)!;
    expect(ids(dp)).toEqual([tool(OUB, "ob", "done"), tool(OUB, "ob", "blood:A1:-1")]);
    expect(dp.options[1]!.label).toMatch(/A1 burns 1 life/);
    const next = use(engine, "Alice", tool(OUB, "ob", "blood:A1:-1"));
    expect(minion(state, "A1")).toBeUndefined();
    expect(state.eventLog.some((e) => e.type === "MinionBurned" && e.minion === "A1")).toBe(true);
    expect(ids(next)).toEqual([tool(OUB, "ob", "done")]);
  });

  it("is offered at long range (\"even at long range\")", () => {
    const state = game();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    walk(engine, (d) => d.seat === "Alice" && ids(d).some((id) => id.startsWith(`play:${RANGE}:basic:V1:`)));
    play(engine, "Alice", RANGE, "hr", "basic", "V1");
    use(engine, "Alice", tool(RANGE, "hr", "range:long"));
    use(engine, "Alice", tool(RANGE, "hr", "done"));
    walk(engine, at("Alice", "combat.chooseStrike"));
    const cf = combat(state)!;
    expect(cf.range).toBe("long");
    oubliette(engine, "superior");
    const dp = walk(engine, () => afterWindow(state) !== undefined)!;
    expect(cf.range).toBe("long");
    expect(ids(dp)).toContain(tool(OUB, "ob", "blood:W:-1"));
  });

  it("NEGATIVE: the basic line prints no clause, so no window", () => {
    const state = game();
    const engine = engineFor(state);
    blockedStrike(engine);
    const cf = combat(state)!;
    oubliette(engine, "basic");
    const seen: string[] = [];
    walk(engine, () => resolved(state).length > 0, seen);
    expect(cf.afterCombatEnds.some((r) => r.kind === "burnWindow")).toBe(false);
    expect(seen.filter((s) => s.includes(`choice:${OUB}:`))).toEqual([]);
    expect(resolved(state)).toEqual([false]);
  });

  it("NEGATIVE: the superior line with its strike made a dodge carries no clause", () => {
    const state = game();
    const engine = engineFor(state);
    blockedStrike(engine);
    const cf = combat(state)!;
    oubliette(engine, "superior", "dodge");
    expect(cf.strikes.acting?.ridersOnResolve).toBeUndefined();
    const seen: string[] = [];
    walk(engine, () => resolved(state).length > 0, seen);
    expect(seen.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);
  });

  it("NEGATIVE: a dodged strike burns nothing [LSJ 19980526]", () => {
    const state = game();
    state.seats[1]!.hand = [{ id: "ob2", name: OUB }];
    const engine = engineFor(state);
    blockedStrike(engine);
    const cf = combat(state)!;
    oubliette(engine, "superior");
    // Bob's W answers with Oubliette's basic line, made a dodge.
    walk(engine, (d) => d.seat === "Bob" && ids(d).some((id) => id.startsWith(`play:${OUB}:basic:W:`)));
    const bw = play(engine, "Bob", OUB, "ob2", "basic", "W");
    expect(bw.seat).toBe("Bob");
    use(engine, "Bob", tool(OUB, "ob2", "strike:kind:dodge"));
    use(engine, "Bob", tool(OUB, "ob2", "done"));
    expect(cf.strikes.opposing?.dodge).toBe(true);
    const seen: string[] = [];
    walk(engine, () => resolved(state).length > 0, seen);
    expect(state.eventLog.some((e) => e.type === "CombatEnded")).toBe(true);
    expect(cf.afterCombatEnds.some((r) => r.kind === "burnWindow")).toBe(false);
    expect(seen.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);
  });

  it("NEGATIVE: a strike that never resolves burns nothing (combat ended first)", () => {
    const state = game();
    state.seats[1]!.hand = [{ id: "ob2", name: OUB }];
    const engine = engineFor(state);
    blockedStrike(engine);
    const cf = combat(state)!;
    oubliette(engine, "superior");
    expect(cf.strikes.acting?.ridersOnResolve).toHaveLength(1);
    walk(engine, (d) => d.seat === "Bob" && ids(d).some((id) => id.startsWith(`play:${OUB}:basic:W:`)));
    play(engine, "Bob", OUB, "ob2", "basic", "W");
    // Bob ends combat by hand before any strike resolves.
    use(engine, "Bob", tool(OUB, "ob2", "endcombat"));
    const seen: string[] = [];
    walk(engine, () => resolved(state).length > 0, seen);
    expect(cf.afterCombatEnds.some((r) => r.kind === "burnWindow")).toBe(false);
    expect(seen.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);
  });

  it("NEGATIVE: an opposing minion gone by the end of combat leaves nothing to burn; one with no blood either", () => {
    // A one-fight ally (Blood Brother Ambush's static) is burned as the
    // combat ends, before its riders run.
    const gone = game();
    const a1 = makeAlly("A1", "Bob", 2);
    a1.attached.push({ card: { id: "A1", name: "One Fight" }, locked: false, usedThisPhase: false, statics: { burnAtCombatEnd: true }, tags: [] });
    gone.seats[1]!.minions[0] = a1;
    const e1 = engineFor(gone);
    blockedStrike(e1, "A1");
    const cf1 = combat(gone)!;
    oubliette(e1, "superior");
    const seen1: string[] = [];
    walk(e1, () => resolved(gone).length > 0, seen1);
    // The strike resolved and the rider was queued: only the minion is gone.
    expect(cf1.afterCombatEnds.filter((r) => r.kind === "burnWindow")).toHaveLength(1);
    expect(minion(gone, "A1")).toBeUndefined();
    expect(seen1.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);

    const dry = game();
    dry.seats[1]!.minions[0]!.blood = 0;
    const e2 = engineFor(dry);
    blockedStrike(e2);
    oubliette(e2, "superior");
    const seen2: string[] = [];
    walk(e2, () => resolved(dry).length > 0, seen2);
    expect(seen2.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);
  });

  it("NEGATIVE: lost to a real Psyche! after Oubliette [RTR 20020501]: no burn window, and the rematch starts; passed, the window opens", () => {
    // Bob's W has Celerity at superior. Psyche! superior "can interrupt the
    // resolution of an effect that ends a combat" (§14.17.3), so it is
    // offered in the End of Round after Oubliette's strike resolves.
    for (const play of [true, false]) {
      const label = play ? "Psyche! played" : "Psyche! passed";
      const state = game();
      state.seats[1]!.hand = [{ id: "psy", name: "Psyche!" }];
      const engine = engineFor(state);
      blockedStrike(engine);
      const first = combat(state)!;
      oubliette(engine, "superior");
      const eor = walk(engine, (d) => d.seat === "Bob" && d.window === "combat.endOfRound")!;
      // The strike resolved, so its rider is queued and the combat ended
      // by an effect.
      expect(first.endedPrematurely, label).toBe(true);
      expect(first.afterCombatEnds.map((r) => r.kind), label).toEqual(["burnWindow"]);
      const psyche = ids(eor).find((id) => id.startsWith("play:Psyche!:superior:W:") && id.endsWith(":psy"));
      expect(psyche, label).toBeDefined();
      if (play) engine.choose(psyche!);
      const seen: string[] = [];
      if (play) {
        walk(engine, () => resolved(state).length > 0, seen);
        expect(state.eventLog.filter((e) => e.type === "CombatBegan"), label).toHaveLength(2);
        expect(first.rematch, label).toBe(true);
        expect(first.afterCombatEnds.some((r) => r.kind === "burnWindow"), label).toBe(false);
        expect(seen.filter((s) => s.includes(`choice:${OUB}:ob:`)), label).toEqual([]);
        expect(resolved(state), label).toEqual([false]);
      } else {
        // Positive control in the same fixture: the window opens once.
        walk(engine, () => afterWindow(state) !== undefined, seen);
        expect(state.eventLog.filter((e) => e.type === "CombatBegan"), label).toHaveLength(1);
        expect(ids(engine.decision()), label).toContain(tool(OUB, "ob", "blood:W:-1"));
      }
    }
  });
});

// ---------------------------------------------------------------------------
// With a window after the block combat (Fast Reaction)
// ---------------------------------------------------------------------------

describe("Oubliette beside Fast Reaction's window after the block combat", () => {
  /** M blocks; W holds Fast Reaction ("a blocking minion you control other
   *  than this vampire"). */
  function table(): GameState {
    const state = game();
    const w = state.seats[1]!.minions[0]!;
    Object.assign(w, { blood: 5, capacity: 6, disciplines: { aus: "basic" } });
    Object.assign(state.seats[1]!.minions[1]!, { blood: 5, capacity: 6 });
    state.seats[1]!.hand = [{ id: "fr", name: "Fast Reaction" }];
    return state;
  }

  it("Fast Reaction's window comes first; passed, Oubliette's opens once, before the action resolves", () => {
    const state = table();
    const engine = engineFor(state);
    blockedStrike(engine, "M");
    oubliette(engine, "superior");
    const fr = walk(engine, (d) => d.seat === "Bob" && ids(d).some((id) => id.startsWith("play:Fast Reaction:basic:W")))!;
    expect(action(state)?.step).toBe("afterBlockCombat");
    // Held while the window is open.
    expect(afterWindow(state)).toBeUndefined();
    expect(ids(fr)).toContain("pass");
    const seen: string[] = [];
    const dp = walk(engine, () => afterWindow(state) !== undefined, seen)!;
    expect(seen.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);
    expect(action(state)?.step).toBe("blocked");
    expect(resolved(state)).toEqual([]);
    expect(ids(dp)).toEqual([tool(OUB, "ob", "done"), tool(OUB, "ob", "blood:M:-1")]);
    use(engine, "Alice", tool(OUB, "ob", "blood:M:-1"));
    use(engine, "Alice", tool(OUB, "ob", "done"));
    const after: string[] = [];
    walk(engine, () => resolved(state).length > 0, after);
    expect(after.filter((s) => s.includes(`choice:${OUB}:`))).toEqual([]);
    expect(minion(state, "M")!.blood).toBe(4);
  });

  it("NEGATIVE: Fast Reaction played, a new combat begins and nothing is burned [RTR 20020501]", () => {
    const state = table();
    const engine = engineFor(state);
    blockedStrike(engine, "M");
    oubliette(engine, "superior");
    walk(engine, (d) => d.seat === "Bob" && ids(d).some((id) => id.startsWith("play:Fast Reaction:basic:W")));
    runTrace(engine, [["Bob", ids(engine.decision()).find((id) => id.startsWith("play:Fast Reaction:basic:W"))!]]);
    const seen: string[] = [];
    walk(engine, () => resolved(state).length > 0, seen);
    expect(state.eventLog.filter((e) => e.type === "CombatBegan")).toHaveLength(2);
    expect(seen.filter((s) => s.includes(`choice:${OUB}:ob:`))).toEqual([]);
    expect(state.eventLog.some((e) => e.type === "HandToolUsed" && e.card === OUB && e.tool === "blood")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The deck
// ---------------------------------------------------------------------------

describe("Parliament of Shadows", () => {
  // Every card in it is built (Bundle G wave G8), so the registry deals it.
  // These tests ask whether hand play carries it with the two unbuilt.
  const deckOf = (file: CatalogFile) =>
    handPrecons(asHalfBuilt(file, "Sabbat Preconstructed", "Parliament of Shadows", [OUB, "Carolina Vález (G5)"]))[0];

  // Dealable from 0.13.49 until §14.16 (0.13.52), whose vampire-reader
  // audit refused Carolina Vález's "immune to damage from allies and
  // retainers", and again since §14.17.11 (0.13.56), which built it.
  it("is no longer held back by Oubliette, nor by Carolina Vález: it is dealable", () => {
    const deck = deckOf(catalog);
    expect(deck).toBeDefined();
    expect(deck!.byHand).toBeGreaterThan(0);
    expect(deck!.blocked).toEqual([]);
    expect(deck!.problems).toEqual([]);
    expect(deck!.dealable).toBe(true);
  });

  it("NEGATIVE control: with Carolina's immunity in other words, she blocks it again", () => {
    // Carolina is built (Bundle G wave G1), and a built card never blocks a
    // deck, so the control puts her back outside the pool as well.
    const other: CatalogFile = {
      ...catalog,
      cards: catalog.cards.map((c) =>
        c.name === "Carolina Vález (G5)" ? { ...c, status: "absent", text: "Sabbat Archbishop of Montreal: Carolina is immune to damage from allies." } : c,
      ),
    };
    const deck = deckOf(other);
    expect(deck!.blocked.map((b) => b.name)).toEqual(["Carolina Vález (G5)"]);
    expect(deck!.blocked[0]!.reason).toMatch(/an immunity is one the engine would have to apply by itself: "immune to"/);
    expect(deck!.dealable).toBe(false);
  });

  it("NEGATIVE control: with Oubliette's clause unread, Oubliette blocks it", () => {
    // Oubliette is built (Bundle G wave G5), so the control puts it back
    // outside the pool as well.
    const unread: CatalogFile = {
      ...catalog,
      cards: catalog.cards.map((c) =>
        c.name === OUB
          ? { ...c, status: "absent" as const, text: "[obt] Strike: combat ends.\n[OBT] As above, and the opposing minion burns 1 blood after combat ends." }
          : c,
      ),
    };
    const deck = deckOf(unread);
    expect(deck!.dealable).toBe(false);
    expect(deck!.blocked.map((b) => b.name)).toEqual([OUB]);
  });
});
