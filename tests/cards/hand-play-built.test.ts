/**
 * Built one-shot cards played by hand
 * (docs/hand-play-built-cards-design.md, step 3 of §11): the table in §2 row
 * by row, limits and cancels across both versions (§6), a referendum, and
 * the switch going off in the middle of a play (§7). The loops over every
 * card are in `hand-play-built-registry.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { CardHandler, GameState, MinionState, PlayContext } from "../../src/engine/index.ts";
import { HAND_PLAY_OFF, HAND_PLAY_ON, VtesEngine, playedByHand } from "../../src/engine/index.ts";
import { testRegistry } from "../engine/fixtures.ts";
import type { PlayOption, Walk } from "./by-hand-fixture.ts";
import { builtOf, byHandOf, engineOf, fork, reach, step, stepUntil, tableFor, walkTo, walksOf, windowOf } from "./by-hand-fixture.ts";

const minion = (s: GameState, id: string): MinionState => s.seats.flatMap((x) => x.minions).find((m) => m.id === id)!;
const pools = (s: GameState): number[] => s.seats.map((x) => x.pool);
const bloods = (s: GameState): number[] => s.seats.flatMap((x) => x.minions).map((m) => m.blood);

/** Is `name` offered by hand anywhere on this walk? With `by`, by that
 *  minion; with `level`, at that level. */
function offeredOn(name: string, walk: Walk, by?: string, level?: string): boolean {
  const mine = (o: PlayOption) => (by === undefined || o.minion === by) && (level === undefined || o.mode === level);
  return walkTo(name, walk, (dp) => byHandOf(dp, name).some(mine)) !== null;
}

const change = (id: string, over: Partial<MinionState>) => (s: GameState): void => void Object.assign(minion(s, id), over);
const both = (...fixes: Array<(s: GameState) => void>) => (s: GameState): void => fixes.forEach((f) => f(s));
const locked = both(change("B1", { locked: true }), change("B2", { locked: true }));

const OWN: Walk = { holder: "Alice" };
const BLEED: Walk = { holder: "Alice", start: "bleed:A1" };
const BLED: Walk = { holder: "Bob", start: "bleed:A1" };

/** Choose the by-hand option of `name` that `pick` takes. */
function playByHand(engine: VtesEngine, name: string, pick: (o: PlayOption) => boolean = () => true): void {
  const o = byHandOf(engine.decision(), name).find(pick);
  if (!o) throw new Error(`${name} isn't offered by hand`);
  engine.choose(o.id);
}

/** Step until the hand window of `name` is open. */
function openWindow(engine: VtesEngine, name: string): void {
  expect(stepUntil(engine, () => windowOf(engine, name) !== null), `${name}: no window`).toBe(true);
}

const tool = (engine: VtesEngine, end: string): void => {
  const o = engine.decision()!.options.find((x) => x.id.endsWith(`:hand:${end}`));
  if (!o) throw new Error(`no tool ${end}: ${engine.decision()!.options.map((x) => x.id).join(", ")}`);
  engine.choose(o.id);
};

describe("§2: the checks that are kept", () => {
  it("type and window: an action modifier on your own action, a reaction on another's", () => {
    expect(offeredOn("Bonding", BLEED, "A1")).toBe(true);
    // "Only usable during a bleed action", by the acting minion, and never
    // as an action of its own.
    expect(offeredOn("Bonding", BLEED, "A2")).toBe(false);
    expect(offeredOn("Bonding", { ...BLEED, start: "hunt:A1" })).toBe(false);
    expect(offeredOn("Bonding", OWN)).toBe(false);
    expect(offeredOn("Bonding", BLED)).toBe(false);
    expect(offeredOn("Enhanced Senses", BLED, "B1")).toBe(true);
    expect(offeredOn("Enhanced Senses", BLEED)).toBe(false);
  });

  it("printed timing: a locked vampire, a minion that attempts to block", () => {
    expect(offeredOn("Wake with Evening's Freshness", { ...BLED, fix: locked })).toBe(true);
    expect(offeredOn("Wake with Evening's Freshness", BLED)).toBe(false);
    // Timing that the built card keeps in its effect (§3).
    expect(offeredOn("Crocodile's Tongue", { ...BLEED, block: true, fix: change("B1", { capacity: 3, blood: 2 }) })).toBe(true);
    expect(offeredOn("Crocodile's Tongue", { ...BLEED, block: true })).toBe(false);
    expect(offeredOn("Crocodile's Tongue", { ...BLEED, fix: change("B1", { capacity: 3, blood: 2 }) })).toBe(false);
  });

  it("cost: the blood or the pool must be there, with every change that cards in play make", () => {
    expect(offeredOn("Aire of Elation", { ...BLEED, fix: change("A1", { blood: 1 }) }, "A1")).toBe(true);
    expect(offeredOn("Aire of Elation", { ...BLEED, fix: change("A1", { blood: 0 }) }, "A1")).toBe(false);
    const surcharge = (s: GameState): void => {
      minion(s, "A1").blood = 1;
      minion(s, "A1").attached.push({
        card: { id: "tax", name: "Bonding" },
        locked: false,
        usedThisPhase: false,
        statics: { playCostMod: { amount: 1, pays: "blood" } },
        tags: [],
      });
    };
    expect(offeredOn("Aire of Elation", { ...BLEED, fix: surcharge }, "A1")).toBe(false);
    // The changed cost is what's paid.
    const engine = walkTo(
      "Aire of Elation",
      { ...BLEED, fix: both(surcharge, change("A1", { blood: 5 })) },
      (dp) => byHandOf(dp).length > 0,
    )!;
    playByHand(engine, "Aire of Elation");
    openWindow(engine, "Aire of Elation");
    expect(minion(engine.state, "A1").blood).toBe(3);

    const [phase] = walksOf("Patronage");
    const poor = (s: GameState): void => void (s.seats[0]!.pool = 0);
    expect(offeredOn("Patronage", phase!)).toBe(true);
    expect(offeredOn("Patronage", { ...phase!, fix: poor })).toBe(false);
  });

  it.each([
    ["a Discipline", "Bonding", BLEED, { disciplines: {} }],
    ["a clan", "Art Scam", OWN, { clan: "Brujah" }],
    ["a sect", "Line Brawl", OWN, { sect: "camarilla", title: null }],
    ["a title", "Parity Shift", OWN, { title: null }],
    ["a capacity", "Tithings", OWN, { capacity: 6 }],
  ] as const)("a requirement: %s (%s)", (_what, name, walk, without) => {
    expect(offeredOn(name, walk, "A1")).toBe(true);
    expect(offeredOn(name, { ...walk, fix: change("A1", without as Partial<MinionState>) }, "A1")).toBe(false);
  });

  it("a requirement at one level: a basic Discipline plays the basic line only", () => {
    const basic = change("A1", { disciplines: { dom: "basic" } });
    expect(offeredOn("Bonding", BLEED, "A1", "superior")).toBe(true);
    expect(offeredOn("Bonding", { ...BLEED, fix: basic }, "A1", "basic")).toBe(true);
    expect(offeredOn("Bonding", { ...BLEED, fix: basic }, "A1", "superior")).toBe(false);
  });

  it("“a titled Sabbat vampire”: the title and the sect both", () => {
    const titled = (title: MinionState["title"], sect: string) => ({ ...OWN, fix: change("A1", { title, sect } as Partial<MinionState>) });
    expect(offeredOn("Cold War", titled("archbishop", "sabbat"), "A1")).toBe(true);
    expect(offeredOn("Cold War", titled(null, "sabbat"), "A1")).toBe(false);
    expect(offeredOn("Cold War", titled("prince", "camarilla"), "A1")).toBe(false);
    expect(offeredOn("Camarilla's Iron Fist", titled("prince", "camarilla"), "A1")).toBe(true);
    expect(offeredOn("Camarilla's Iron Fist", titled("archbishop", "sabbat"), "A1")).toBe(false);
  });

  it("“[ani] or [cel]”: either Discipline will do", () => {
    const only = (disciplines: MinionState["disciplines"]) => ({ ...BLED, fix: change("B1", { disciplines }) });
    expect(offeredOn("Ensnare a Beast", only({ ani: "basic" }), "B1")).toBe(true);
    expect(offeredOn("Ensnare a Beast", only({ cel: "basic" }), "B1")).toBe(true);
    expect(offeredOn("Ensnare a Beast", only({ dom: "superior" }), "B1")).toBe(false);
  });

  it("a bar from another card, which the engine applies", () => {
    const bar = (s: GameState): void => {
      minion(s, "A1").attached.push({
        card: { id: "bar", name: "Bonding" },
        locked: false,
        usedThisPhase: false,
        statics: { cannotPlayCardNames: ["Bonding"] },
        tags: [],
      });
    };
    expect(offeredOn("Bonding", { ...BLEED, fix: bar })).toBe(false);
    expect(offeredOn("Conditioning", { ...BLEED, fix: bar }, "A1")).toBe(true);
  });

  it("the card is in your hand: a card stored on another one has the built options only", () => {
    let seen: PlayContext | undefined;
    const state = tableFor("Arson", "Alice");
    const registry = registryFor(state, testRegistry);
    const spy: CardHandler = { ...registry["Arson"]!, options: (card, ctx) => registry["Arson"]!.options(card, (seen = ctx)) };
    const engine = new VtesEngine(state, { ...registry, Arson: spy });
    stepUntil(engine, () => byHandOf(engine.decision(), "Arson").length > 0);
    const ask = (id: string) => registry["Arson"]!.options({ id, name: "Arson" }, seen!).filter((o) => o.kind === "playCard" && playedByHand(o.params));
    expect(ask("X").length).toBeGreaterThan(0);
    expect(ask("stored")).toEqual([]);
  });
});

describe("§2: the checks that are dropped", () => {
  it("a legal target: Arson with no location in play is refused as built, and offered by hand", () => {
    const engine = reach("Arson");
    expect(builtOf(engine.decision(), "Arson")).toEqual([]);
    expect(byHandOf(engine.decision(), "Arson").map((o) => o.minion)).toContain("A1");
  });

  it("the effect would do something now: intercept with no block attempt, and a second limited bleed bonus", () => {
    const early = walkTo("Enhanced Senses", BLED, (dp) => byHandOf(dp, "Enhanced Senses").length > 0)!;
    expect(builtOf(early.decision(), "Enhanced Senses")).toEqual([]);

    const state = tableFor("Bonding", "Alice");
    state.seats[0]!.hand.push({ id: "C", name: "Conditioning" });
    const engine = engineOf(state);
    stepUntil(engine, () => engine.decision()!.options.some((o) => o.id === "bleed:A1"));
    engine.choose("bleed:A1");
    stepUntil(engine, () => builtOf(engine.decision(), "Conditioning").length > 0);
    // The control: before the first bonus, both versions are there.
    expect(builtOf(engine.decision(), "Bonding").map((o) => o.mode)).toContain("basic");
    engine.choose(builtOf(engine.decision(), "Conditioning")[0]!.id);
    stepUntil(engine, () => engine.state.frames.at(-1)?.kind === "action" && engine.decision()!.seat === "Alice");
    // "+1 stealth and +1 bleed (limited)" can still give its stealth, so
    // the built basic line is the one that has nothing to do.
    expect(builtOf(engine.decision(), "Bonding").map((o) => o.mode)).not.toContain("basic");
    expect(byHandOf(engine.decision(), "Bonding").map((o) => o.mode)).toEqual(["basic", "superior"]);
  });

  it("but a rush keeps whom it can be aimed at (§3, as built)", () => {
    // "Enter combat with a locked minion": no tool starts a combat.
    expect(offeredOn("Ambush", OWN)).toBe(false);
    expect(offeredOn("Ambush", { ...OWN, fix: change("B1", { locked: true }) })).toBe(true);
  });
});

describe("the option", () => {
  it("is there only while the switch is on, and leaves the built options and their IDs alone", () => {
    const ids = (on: boolean | null): string[] => {
      const engine = engineOf(tableFor("Bonding", "Alice", on));
      stepUntil(engine, () => engine.decision()!.options.some((o) => o.id === "bleed:A1"));
      engine.choose("bleed:A1");
      expect(stepUntil(engine, () => builtOf(engine.decision(), "Bonding").length > 0)).toBe(true);
      return engine.decision()!.options.map((o) => o.id);
    };
    const never = ids(null);
    expect(ids(false)).toEqual(never);
    const on = ids(true);
    expect(on.filter((id) => !id.includes(":hand"))).toEqual(never);
    expect(on.filter((id) => id.includes(":hand"))).toEqual(["play:Bonding:basic:A1:hand:X", "play:Bonding:superior:A1:hand:X"]);
  });

  it("names what the tools can't do on the window, and keeps it there after a tool", () => {
    const plain = reach("Bonding");
    playByHand(plain, "Bonding");
    openWindow(plain, "Bonding");
    expect(windowOf(plain, "Bonding")!.params["cantDo"]).toBeUndefined();

    // Seduction: "Choose a younger vampire. That vampire cannot block …".
    const seduction = reach("Seduction");
    playByHand(seduction, "Seduction");
    openWindow(seduction, "Seduction");
    const text = windowOf(seduction, "Seduction")!.params["cantDo"];
    expect(text).toMatch(/cannot block/);
    tool(seduction, "pool:Alice:+1");
    expect(windowOf(seduction, "Seduction")!.params["cantDo"]).toBe(text);
  });
});

describe("§6: with other cards", () => {
  it("Lost in Crowds and Into Thin Air: not both on one action, whichever way each is played", () => {
    const PAIR = ["Lost in Crowds", "Into Thin Air"] as const;
    for (const [first, second] of [PAIR, [PAIR[1], PAIR[0]]] as const) {
      for (const of of [builtOf, byHandOf]) {
        // Somebody blocks, so that the built one's stealth is needed.
        const start = walkTo(first, { ...BLEED, block: true, fix: (s) => void s.seats[0]!.hand.push({ id: "Y", name: second }) }, (dp) => of(dp, first).length > 0);
        expect(start, first).not.toBeNull();
        const engine = fork(start!);
        // The control: until the first is played, the second is there.
        expect(byHandOf(engine.decision(), second).some((o) => o.minion === "A1")).toBe(true);
        engine.choose(of(engine.decision(), first).find((o) => o.minion === "A1")!.id);
        let asked = 0;
        for (let i = 0; i < 60 && engine.state.frames.some((f) => f.kind === "action"); i++) {
          const dp = engine.decision()!;
          if (dp.seat === "Alice" && engine.state.frames.at(-1)?.kind === "action") asked++;
          expect([...builtOf(dp, second), ...byHandOf(dp, second)].map((o) => o.id), `${first}, then ${second}`).toEqual([]);
          const done = dp.options.find((o) => o.id.endsWith(":hand:done"));
          if (done) engine.choose(done.id);
          else if (!step(engine)) break;
        }
        expect(asked, first).toBeGreaterThan(0);
      }
    }
  });

  /** Play one version, and see which versions the same minion is offered
   *  for a second copy during the rest of the turn. */
  function afterPlaying(name: string, how: "built" | "byHand"): Set<string> {
    const found = walksOf(name)
      .map((w) =>
        walkTo(name, { ...w, fix: both(w.fix ?? (() => {}), TARGETS[name] ?? (() => {})) }, (dp) => byHandOf(dp, name).length > 0 && builtOf(dp, name).length > 0),
      )
      .find((e) => e !== null);
    if (!found) throw new Error(`no walk offers ${name} both ways`);
    const engine = fork(found);
    const seat = engine.decision()!.seat;
    engine.state.seats.find((s) => s.id === seat)!.hand.push({ id: "X2", name });
    const turn = engine.state.frames[0]!;
    if (turn.kind === "turn" && turn.phase === "master") turn.masterActionsLeft = 3;
    const of = how === "built" ? builtOf : byHandOf;
    const first = of(engine.decision(), name).filter((o) => o.card === "X").at(-1)!;
    engine.choose(first.id);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const dp = engine.decision();
      if (!dp || engine.state.frames[0]?.kind !== "turn" || engine.state.frames[0].turnNumber !== 1) break;
      for (const o of dp.options) {
        if (o.kind !== "playCard" || o.card !== "X2" || o.mode !== first.mode) continue;
        // "A vampire can play only one": another vampire still can.
        if (o.minion !== null && o.minion !== first.minion && PER_VAMPIRE.includes(name)) continue;
        seen.add(playedByHand(o.params) ? "byHand" : "built");
      }
      const done = dp.options.find((o) => o.id.endsWith(":hand:done"));
      if (done) engine.choose(done.id);
      else if (!step(engine)) {
        const next = dp.options.find((o) => o.id.startsWith("end")) ?? dp.options[0]!;
        engine.choose(next.id);
      }
    }
    return seen;
  }
  const PER_VAMPIRE = ["Fillip", "Forced March"];
  /** What the built version needs to be offered, twice over. */
  const TARGETS: Record<string, (s: GameState) => void> = {
    "Out of Control": both(
      change("B1", { clan: "Brujah antitribu", capacity: 5, blood: 2 }),
      change("B2", { clan: "Brujah antitribu", capacity: 5, blood: 2 }),
    ),
    // Three generations, so that a second vampire still has a younger one.
    Patronage: (s) => {
      const mine = s.seats[0]!.minions;
      change("A2", { capacity: 5, blood: 2 })(s);
      mine.push({ ...structuredClone(mine[0]!), id: "A3", name: "A3", capacity: 3, blood: 2 });
    },
    Fillip: change("B2", { capacity: 3, blood: 2, locked: true }),
  };

  it.each([
    // Once each game.
    "Ancient Influence",
    "Día de los Muertos",
    "Giant's Blood",
    "Out of Control",
    "Temptation of Greater Power",
    // Once each turn, for the Methuselah, a vampire, or one line of the card.
    "Patronage",
    "Fillip",
    "Forced March",
    "Veil the Legions",
  ])("a limit is shared both ways: %s", (name) => {
    expect([...afterPlaying(name, "built")]).toEqual([]);
    expect([...afterPlaying(name, "byHand")]).toEqual([]);
  });

  it.each(["Minion Tap", "Art Scam", "Kine Resources Contested"])("the control, a card with no limit: %s", (name) => {
    expect([...afterPlaying(name, "built")].sort()).toEqual(["built", "byHand"]);
    expect([...afterPlaying(name, "byHand")].sort()).toEqual(["built", "byHand"]);
  });

  it.each([
    ["Sudden Reversal", "Minion Tap"],
    ["Direct Intervention", "Art Scam"],
    ["Direct Intervention", "Bonding"],
  ])("%s cancels %s played by hand, and no window opens", (cancel, name) => {
    const engine = fork(reach(name));
    engine.state.seats[1]!.hand.push({ id: "NO", name: cancel });
    playByHand(engine, name);
    expect(stepUntil(engine, () => engine.decision()!.options.some((o) => o.id.startsWith(`play:${cancel}:`)))).toBe(true);
    const id = engine.decision()!.options.find((o) => o.id.startsWith(`play:${cancel}:`))!.id;
    engine.choose(id);
    expect(stepUntil(engine, () => windowOf(engine, name) !== null)).toBe(false);
    expect(engine.state.eventLog.map((e) => e.type)).toContain("CardCanceled");
  });

  it("the log says which way a card was played", () => {
    for (const [of, byHand] of [[builtOf, undefined], [byHandOf, true]] as const) {
      const engine = fork(reach("Bonding", (dp) => builtOf(dp, "Bonding").length > 0));
      engine.choose(of(engine.decision(), "Bonding")[0]!.id);
      const e = engine.state.eventLog.find((x) => x.type === "CardPlayed" && x.name === "Bonding")!;
      expect("byHand" in e).toBe(byHand === true);
    }
  });
});

describe("a referendum called by hand", () => {
  /** Alice calls Kine Resources Contested. */
  function called(how: typeof byHandOf): VtesEngine {
    const engine = fork(reach("Kine Resources Contested"));
    engine.choose(how(engine.decision(), "Kine Resources Contested")[0]!.id);
    return engine;
  }
  const passed = (s: GameState): boolean | undefined => {
    const e = s.eventLog.find((x) => x.type === "ReferendumResolved");
    return e?.type === "ReferendumResolved" ? e.passed : undefined;
  };

  it("has no terms, is voted on as usual, and burns nobody's pool until a tool does", () => {
    const engine = called(byHandOf);
    const before = pools(engine.state);
    openWindow(engine, "Kine Resources Contested");
    expect(passed(engine.state)).toBe(true);
    expect(engine.state.eventLog.map((e) => e.type)).toContain("VoteCast");
    expect(pools(engine.state)).toEqual(before);
    tool(engine, "pool:Bob:-1");
    tool(engine, "pool:Carol:-1");
    tool(engine, "done");
    expect(pools(engine.state)).toEqual([before[0], before[1]! - 1, before[2]! - 1]);
  });

  it("that fails opens no window", () => {
    const engine = called(byHandOf);
    for (let i = 0; i < 100 && passed(engine.state) === undefined; i++) {
      const dp = engine.decision()!;
      expect(windowOf(engine, "Kine Resources Contested")).toBeNull();
      engine.choose((dp.options.find((o) => /^vote:.*:against$/.test(o.id)) ?? dp.options.find((o) => o.id === "pass") ?? dp.options[0]!).id);
    }
    expect(passed(engine.state)).toBe(false);
    expect(stepUntil(engine, () => windowOf(engine, "Kine Resources Contested") !== null)).toBe(false);
  });

  it("the built one still asks for its terms", () => {
    const engine = called(builtOf);
    expect(stepUntil(engine, () => engine.decision()!.options.some((o) => o.id.startsWith("terms:")))).toBe(true);
  });
});

describe("§7: the switch goes off in the middle of a play", () => {
  it("an action that was announced by hand finishes by hand", () => {
    const engine = fork(reach("Art Scam"));
    const before = pools(engine.state);
    playByHand(engine, "Art Scam", (o) => o.minion === "A1");
    expect(stepUntil(engine, () => engine.state.frames.some((f) => f.kind === "action"))).toBe(true);
    engine.choose(HAND_PLAY_OFF);
    openWindow(engine, "Art Scam");
    // The built card's 2 pool didn't come by itself, and the tools work.
    expect(pools(engine.state)).toEqual(before);
    tool(engine, "pool:Alice:+1");
    tool(engine, "done");
    expect(pools(engine.state)).toEqual([before[0]! + 1, before[1], before[2]]);
  });

  it("an open window stays, and the option goes until the switch is on again", () => {
    const engine = fork(reach("Minion Tap"));
    engine.state.seats[0]!.hand.push({ id: "X2", name: "Minion Tap" });
    const turn = engine.state.frames[0]!;
    if (turn.kind !== "turn") throw new Error("no turn");
    turn.masterActionsLeft = 3;
    const blood = bloods(engine.state);
    playByHand(engine, "Minion Tap", (o) => o.card === "X");
    openWindow(engine, "Minion Tap");
    engine.choose(HAND_PLAY_OFF);
    expect(windowOf(engine, "Minion Tap")).not.toBeNull();
    tool(engine, "done");
    expect(bloods(engine.state)).toEqual(blood);
    expect(stepUntil(engine, () => builtOf(engine.decision(), "Minion Tap").length > 0)).toBe(true);
    expect(byHandOf(engine.decision())).toEqual([]);
    engine.choose(HAND_PLAY_ON);
    expect(byHandOf(engine.decision(), "Minion Tap").length).toBeGreaterThan(0);
  });
});
