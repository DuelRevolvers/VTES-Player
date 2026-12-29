/**
 * Built cards with a by-hand version of their own
 * (docs/hand-play-built-cards-design.md, step 6 of §11, and
 * `byhand-cards.ts`): cancels, cards for a moment that no other card has
 * (an oust, a burn, a trip to torpor), Vox Senis both ways, and the cards
 * that have no by-hand version. Then the limits, the switch going off, and
 * replays, and the reason that a card with only by-hand plays keeps (§8).
 * The loop over every line is in `hand-play-built-registry.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { LEFT_OUT } from "../../src/cards/effects/byhand-cards.ts";
import type { DecisionPoint, GameEvent, GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import { HAND_PLAY_OFF, currentBleed, currentStealth } from "../../src/engine/index.ts";
import { narrate } from "../../src/ui/narrate.ts";
import type { PlayOption, Walk } from "./by-hand-fixture.ts";
import { builtOf, byHandOf, engineOf, fork, stepUntil, tableFor, walkTo, walksOf, whereIs, windowOf } from "./by-hand-fixture.ts";

type Fix = (s: GameState) => void;
const minion = (s: GameState, id: string): MinionState | undefined => s.seats.flatMap((x) => x.minions).find((m) => m.id === id);
const must = (s: GameState, id: string): MinionState => minion(s, id)!;
const seatOf = (s: GameState, id: string) => s.seats.find((x) => x.id === id)!;
const change = (id: string, over: Partial<MinionState>): Fix => (s) => void Object.assign(must(s, id), over);
const ids = (e: VtesEngine): string[] => (e.decision()?.options ?? []).map((o) => o.id);
const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

/** The game when `name` is first offered by hand, at a line that `pick`
 *  takes, with `fix` made to the table after the walk's own. */
function find(name: string, pick: (o: PlayOption) => boolean = () => true, fix: Fix = () => {}, of = byHandOf): VtesEngine | null {
  for (const w of walksOf(name)) {
    const walk: Walk = { ...w, fix: (s) => (w.fix?.(s), fix(s)) };
    const engine = walkTo(name, walk, (dp) => of(dp, name).some(pick));
    if (engine) return fork(engine);
  }
  return null;
}
const at = (name: string, pick?: (o: PlayOption) => boolean, fix?: Fix): VtesEngine => {
  const engine = find(name, pick, fix);
  if (!engine) throw new Error(`no walk offers ${name}`);
  return engine;
};

const line = (level: string | null, variant = "hand") => (o: PlayOption): boolean => o.mode === level && o.params["variant"] === variant;

function play(engine: VtesEngine, name: string, pick: (o: PlayOption) => boolean = () => true, of = byHandOf): void {
  const o = of(engine.decision(), name).find(pick);
  if (!o) throw new Error(`${name} isn't offered: ${ids(engine).join(", ")}`);
  engine.choose(o.id);
}

function go(engine: VtesEngine, ...wants: RegExp[]): void {
  for (const want of wants) {
    if (!stepUntil(engine, () => ids(engine).some((x) => want.test(x)))) throw new Error(`never offered ${want}: ${ids(engine).join(", ")}`);
    engine.choose(ids(engine).find((x) => want.test(x))!);
  }
}
/** The hand tools offered now, without the start of their IDs. */
const tools = (e: VtesEngine): string[] => ids(e).flatMap((x) => (x.includes(":hand:") ? [x.slice(x.lastIndexOf(":hand:") + 6)] : []));
const tool = (engine: VtesEngine, ...ends: string[]): void =>
  go(engine, ...ends.map((end) => new RegExp(`:hand:${end.replace("+", "\\+")}$`)));
/** Play it by hand, and wait for its window. */
function opened(name: string, pick?: (o: PlayOption) => boolean, fix?: Fix): VtesEngine {
  const engine = at(name, pick, fix);
  play(engine, name, pick);
  expect(stepUntil(engine, () => windowOf(engine, name) !== null), name).toBe(true);
  return engine;
}
/** Pass until nothing but the turn is left. Ancient Influence asks each
 *  Methuselah for a vampire, and nobody names one. */
function settle(engine: VtesEngine): void {
  const done = (): boolean => engine.decision() !== null && engine.state.frames.length === 1;
  for (let i = 0; i < 10 && !stepUntil(engine, done); i++) {
    const none = ids(engine).find((x) => x.endsWith(":tableVampireChoice:none"));
    if (none === undefined) throw new Error(`stuck at ${ids(engine).join(", ")}`);
    engine.choose(none);
  }
  expect(done()).toBe(true);
}
const events = <T extends GameEvent["type"]>(e: VtesEngine, type: T): Array<Extract<GameEvent, { type: T }>> =>
  e.state.eventLog.filter((x): x is Extract<GameEvent, { type: T }> => x.type === type);
const versions = (dp: DecisionPoint | null, name: string): string[] => [
  ...(builtOf(dp, name).length > 0 ? ["built"] : []),
  ...(byHandOf(dp, name).length > 0 ? ["byHand"] : []),
];

// ---------------------------------------------------------------------------

describe("a card that cancels another as it's played", () => {
  const CANCELS: ReadonlyArray<[string, (o: PlayOption) => boolean, string]> = [
    ["Sudden Reversal", line(null), "The Barrens"],
    ["Wash", line(null), "The Barrens"],
    ["Direct Intervention", line(null), "Ancient Influence"],
    ["Dark Influences", line(null), "Ancient Influence"],
    ["Not to Be", line(null), "Torpid Blood"],
    ["Emergency Preparations", line(null), "Torpid Blood"],
    ["Contingency Planning", line(null), "Deflection"],
    ["Hide the Mind", line("basic"), "Read Intentions"],
    ["Hide the Mind", line("superior"), "Telepathic Misdirection"],
    ["Approximation of Loyalty", line("superior"), "Telepathic Misdirection"],
  ];
  const canceled = (e: VtesEngine): string[] => events(e, "CardCanceled").map((x) => x.name);

  it.each(CANCELS)("%s: the tool cancels the card, and only the tool", (name, pick, target) => {
    const start = opened(name, pick);
    // The window names the card, and nothing is canceled by itself.
    expect(tools(start)).toContain("cancel");
    expect(canceled(start)).toEqual([]);

    const yes = fork(start);
    tool(yes, "cancel");
    // Once: there's no second one.
    expect(tools(yes)).not.toContain("cancel");
    tool(yes, "done");
    settle(yes);
    expect(canceled(yes)).toEqual([target]);

    const no = fork(start);
    tool(no, "done");
    settle(no);
    expect(canceled(no)).toEqual([]);
  });

  it("keeps the card that it can cancel: not one of another type, and not one that's already canceled", () => {
    const walk = (name: string, w: Walk): VtesEngine | null => walkTo(name, w, (dp) => byHandOf(dp, name).length > 0);
    // Alice plays a political action, and then a master.
    const vote: Walk = { holder: "Bob", start: "play:Ancient Influence:", also: "Ancient Influence" };
    const master = walksOf("Sudden Reversal").find((w) => w.also === "The Barrens")!;
    expect(walk("Direct Intervention", vote)).not.toBeNull();
    expect(walk("Direct Intervention", master)).toBeNull();
    expect(walk("Sudden Reversal", master)).not.toBeNull();
    expect(walk("Sudden Reversal", vote)).toBeNull();
    expect(walk("Not to Be", vote)).toBeNull();
    // A second one has nothing to cancel once the first has.
    const engine = at("Sudden Reversal", undefined, (s) => void seatOf(s, "Carol").hand.push({ id: "Y", name: "Sudden Reversal" }));
    play(engine, "Sudden Reversal");
    tool(engine, "cancel", "done");
    for (let i = 0; i < 20 && engine.state.frames.length > 1; i++) {
      const dp = engine.decision()!;
      expect(dp.options.filter((o) => o.kind === "playCard" && o.name === "Sudden Reversal" && dp.seat === "Carol" && engine.state.frames.some((f) => f.kind === "cardPlay" && f.canceled))).toEqual([]);
      engine.choose("pass");
    }
  });

  it("Dark Influences and Not to Be go into play, and the others to the ash heap", () => {
    for (const [name, pick] of CANCELS) {
      const engine = opened(name, pick);
      const holder = engine.decision()!.seat;
      tool(engine, "cancel", "done");
      settle(engine);
      const stays = name === "Dark Influences" || name === "Not to Be";
      expect(whereIs(engine.state, "X"), name).toEqual([`${stays ? "seat" : "ashHeap"} ${holder}`]);
    }
  });

  it("an out-of-turn master is one, whichever way it's played (p. 17)", () => {
    for (const of of [builtOf, byHandOf]) {
      const engine = at("Sudden Reversal", undefined, (s) => void seatOf(s, "Bob").hand.push({ id: "Y", name: "Wash" }));
      expect(versions(engine.decision(), "Wash")).toEqual(["built", "byHand"]);
      expect(seatOf(engine.state, "Bob").outOfTurnMasterUsed ?? false).toBe(false);
      play(engine, "Sudden Reversal", () => true, of);
      expect(seatOf(engine.state, "Bob").outOfTurnMasterUsed).toBe(true);
      for (let i = 0; i < 20 && engine.state.frames.length > 1; i++) {
        expect(versions(engine.decision(), "Wash")).toEqual([]);
        engine.choose(ids(engine).find((x) => x.endsWith(":hand:done")) ?? "pass");
      }
    }
  });

  it("Hide the Mind's action modifier is once an action for a minion (p. 12)", () => {
    const engine = at("Hide the Mind", line("superior"), (s) => {
      seatOf(s, "Alice").hand.push({ id: "Y", name: "Hide the Mind" });
      seatOf(s, "Bob").hand.push({ id: "Z", name: "Telepathic Misdirection" });
    });
    play(engine, "Hide the Mind", (o) => o.card === "X" && o.mode === "superior");
    tool(engine, "cancel", "done");
    go(engine, /^play:Telepathic Misdirection:superior:B2:(?!hand)/);
    for (let i = 0; i < 5; i++) {
      const top = engine.state.frames.at(-1);
      if (top?.kind !== "cardPlay") break;
      expect(byHandOf(engine.decision(), "Hide the Mind").filter((o) => o.minion === "A1")).toEqual([]);
      engine.choose("pass");
    }
    // The control: she had one left.
    expect(whereIs(engine.state, "Y")).toEqual(["hand Alice"]);
  });
});

describe("Vox Senis, both ways", () => {
  it("in a referendum: 3 votes that are its player's, and an ash heap", () => {
    const engine = opened("Vox Senis", line(null, "hand-play-hand"));
    expect(engine.decision()!.seat).toBe("Bob");
    // Not a minion's votes, and nobody else's.
    expect(tools(engine).filter((x) => x.startsWith("votes:"))).toEqual(["votes:Bob:+1"]);
    tool(engine, "votes:Bob:+1", "votes:Bob:+1", "votes:Bob:+1", "done");
    // The log names the Methuselah.
    expect(narrate(events(engine, "HandToolUsed").at(-1)!, engine.state)!.text).toMatch(/\+1 vote to Bob/);
    expect(stepUntil(engine, () => ids(engine).some((x) => /^vote:.*X:against$/.test(x))), ids(engine).join(", ")).toBe(true);
    const before = events(engine, "VoteCast").length;
    go(engine, /^vote:.*X:against$/);
    expect(events(engine, "VoteCast").slice(before)).toMatchObject([{ seat: "Bob", count: 3, inFavor: false }]);
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["ashHeap Bob"]);
    expect(seatOf(engine.state, "Bob").outOfTurnMasterUsed).toBe(true);
  });

  it("in the master phase: into play as built, with no window", () => {
    const engine = at("Vox Senis", line(null, "hand-play"));
    play(engine, "Vox Senis", line(null, "hand-play"));
    settle(engine);
    expect(whereIs(engine.state, "X")).toEqual(["seat Alice"]);
    expect(events(engine, "HandToolUsed")).toEqual([]);
  });
});

describe("cards for a moment of their own", () => {
  it("Life Boon: pool from the tools keeps the Methuselah in, and the card is a boon on them", () => {
    const start = opened("Life Boon");
    expect(whereIs(start.state, "X")).toEqual(["seat Bob"]);
    expect(seatOf(start.state, "Bob").permanents.find((p) => p.card.id === "X")).toMatchObject({ boonTarget: "Carol" });
    const kept = fork(start);
    tool(kept, "pool:Bob:-1", "pool:Carol:+1", "done");
    settle(kept);
    expect(seatOf(kept.state, "Carol")).toMatchObject({ pool: 1 });
    expect(seatOf(kept.state, "Carol").ousted ?? false).toBe(false);
    // Without the pool, they're out.
    tool(start, "done");
    stepUntil(start, () => seatOf(start.state, "Carol").ousted === true);
    expect(seatOf(start.state, "Carol").ousted).toBe(true);
  });

  it("Life Boon: not for a Methuselah with pool, nor for yourself", () => {
    expect(walkTo("Life Boon", { holder: "Bob" }, (dp) => byHandOf(dp, "Life Boon").length > 0)).toBeNull();
    const own: Walk = { holder: "Bob", fix: (s) => void (seatOf(s, "Bob").pool = 0) };
    expect(walkTo("Life Boon", own, (dp) => byHandOf(dp, "Life Boon").length > 0)).toBeNull();
  });

  it("Extremis Boon: the high bidder keeps its player in, as built", () => {
    const run = (of: typeof byHandOf): VtesEngine => {
      const engine = find("Extremis Boon", () => true, () => {}, of)!;
      play(engine, "Extremis Boon", () => true, of);
      for (let i = 0; i < 60 && engine.state.frames.length > 1; i++) {
        const bid = ids(engine).find((x) => /^choice:Extremis Boon:X:.*[1-9]\d*$/.test(x));
        engine.choose(bid && !events(engine, "PoolGained").length ? bid : ids(engine).includes("pass") ? "pass" : ids(engine)[0]!);
      }
      return engine;
    };
    const [hand, built] = [run(byHandOf), run(builtOf)];
    expect(whereIs(hand.state, "X")).toEqual(["seat Bob"]);
    expect(plain(hand.state.seats)).toEqual(plain(built.state.seats));
  });

  it("Stealing Years: the diablerie, and then on the acting anarch, as built", () => {
    const run = (of: typeof byHandOf): VtesEngine => {
      const engine = find("Stealing Years", (o) => o.minion === "A1", () => {}, of)!;
      play(engine, "Stealing Years", (o) => o.minion === "A1", of);
      for (let i = 0; i < 100 && engine.state.frames.length > 1; i++) {
        // Nobody votes for the blood hunt.
        engine.choose(ids(engine).includes("pass") ? "pass" : ids(engine)[0]!);
      }
      return engine;
    };
    const [hand, built] = [run(byHandOf), run(builtOf)];
    expect(minion(hand.state, "B1")).toBeUndefined();
    expect(whereIs(hand.state, "X")).toEqual(["on A1"]);
    expect(plain(hand.state.seats)).toEqual(plain(built.state.seats));
    expect(windowOf(hand, "Stealing Years")).toBeNull();
  });

  it("Decapitate: the opposing vampire is burned by the tool, or goes to torpor", () => {
    const start = opened("Decapitate", line("superior"));
    expect(start.decision()!.seat).toBe("Alice");
    const burn = fork(start);
    tool(burn, "burn:B1", "done");
    settle(burn);
    expect(minion(burn.state, "B1")).toBeUndefined();
    tool(start, "done");
    settle(start);
    expect(must(start.state, "B1").inTorpor).toBe(true);
    // Its cost is paid either way, and only the vampire who fought plays it.
    expect(events(start, "CardPlayed").filter((e) => e.cardId === "X")).toMatchObject([{ byHand: true }]);
  });

  it("Decapitate's superior isn't offered for a vampire that stays up", () => {
    const strong = walksOf("Decapitate").map((w) => ({ ...w, fix: change("B1", { blood: 5 }) }));
    for (const w of strong) expect(walkTo("Decapitate", w, (dp) => byHandOf(dp, "Decapitate").some(line("superior")))).toBeNull();
  });

  it("Reform Body: torpor instead of the burn, and blood for the superior", () => {
    for (const level of ["basic", "superior"] as const) {
      const start = opened("Reform Body", line(level));
      const saved = fork(start);
      tool(saved, "torpor:B1");
      // It's done once, and the vampire can't be burned again by this burn.
      if (level === "superior") tool(saved, "blood:B1:+1", "blood:B1:+1");
      const blood = must(saved.state, "B1").blood;
      tool(saved, "done");
      settle(saved);
      expect(must(saved.state, "B1"), level).toMatchObject({ inTorpor: true, blood });
      expect(whereIs(saved.state, "X"), level).toEqual(["ashHeap Bob"]);
      // Without the tool, the vampire is burned.
      tool(start, "done");
      stepUntil(start, () => minion(start.state, "B1") === undefined);
      expect(minion(start.state, "B1"), level).toBeUndefined();
    }
  });

  it("Rötschreck: combat ends by the tool, and no strike resolves after it", () => {
    const engine = opened("Rötschreck");
    const [a, b] = [must(engine.state, "A1").blood, must(engine.state, "B1").blood];
    expect(whereIs(engine.state, "X")).toEqual(["on B1"]);
    const from = engine.state.eventLog.length;
    tool(engine, "endcombat", "lock:B1", "torpor:B1", "done");
    settle(engine);
    expect(must(engine.state, "B1")).toMatchObject({ inTorpor: true, locked: true });
    expect([must(engine.state, "A1").blood, must(engine.state, "B1").blood]).toEqual([a, b]);
    expect(engine.state.eventLog.slice(from).filter((e) => /Strike|Damage/.test(e.type)).map((e) => e.type)).toEqual([]);
    expect(whereIs(engine.state, "X")).toEqual(["on B1"]);
  });

  it("Tainted Vitae: on the hunter, under its player's control, with 2 more blood by the tools", () => {
    const engine = opened("Tainted Vitae");
    expect(whereIs(engine.state, "X")).toEqual(["on A1"]);
    const had = must(engine.state, "A1").blood;
    tool(engine, "blood:A1:+1", "blood:A1:+1", "done");
    expect(must(engine.state, "A1").blood).toBe(had + 2);
    expect(must(engine.state, "A1").attached.find((p) => p.card.id === "X")).toMatchObject({ controller: "Bob", statics: { bleedAgainstControllerBloodTax: 1 } });
  });

  it("Archon Investigation: the minion burns, the action fails, and no pool is lost", () => {
    const engine = opened("Archon Investigation");
    const pool = seatOf(engine.state, "Bob").pool;
    tool(engine, "burn:A1", "done");
    settle(engine);
    expect(minion(engine.state, "A1")).toBeUndefined();
    expect(seatOf(engine.state, "Bob").pool).toBe(pool);
    // The printed threshold is kept: not a bleed for 3.
    expect(find("Archon Investigation", undefined, change("A1", { bleedAmount: 3 }))).toBeNull();
  });

  it("Emergency Preparations to unlock: 2 Gehenna cards, your own minion phase, and 1 pool", () => {
    const own = line(null, "hand-unlock");
    const engine = opened("Emergency Preparations", own);
    tool(engine, "unlock:A1", "done");
    expect(must(engine.state, "A1").locked).toBe(false);
    const one: Fix = (s) => s.seats.forEach((x) => (x.permanents = x.permanents.slice(0, 1)));
    expect(find("Emergency Preparations", own, one)).toBeNull();
  });

  it("Special Report: before a block, but not in another Methuselah's", () => {
    const engine = at("Special Report");
    expect(engine.decision()!.seat).toBe("Bob");
    // Carol isn't bled, so she can't block.
    expect(walkTo("Special Report", { holder: "Carol", start: "bleed:A1" }, (dp) => byHandOf(dp, "Special Report").length > 0)).toBeNull();
    // Nor is it for your own turn.
    expect(walkTo("Special Report", { holder: "Alice", start: "bleed:A1" }, (dp) => byHandOf(dp, "Special Report").length > 0)).toBeNull();
  });

  it("Emissary: the votes are the chosen anarch's, who the player locks", () => {
    const engine = opened("Emissary", (o) => o.params["target"] === "A2");
    expect(tools(engine).filter((x) => x.startsWith("votes:"))).toEqual(["votes:A2:+1"]);
    expect(must(engine.state, "A2").locked).toBe(false);
    tool(engine, "lock:A2", "votes:A2:+1", "votes:A2:+1", "votes:A2:+1", "done");
    expect(must(engine.state, "A2").locked).toBe(true);
    // The title's votes and the 3 are the anarch's to cast.
    const cast = (e: VtesEngine): number => {
      settle(e);
      return events(e, "VoteCast").filter((x) => x.minion === "A2").reduce((n, x) => n + x.count, 0);
    };
    const without = opened("Emissary", (o) => o.params["target"] === "A2");
    tool(without, "done");
    expect(cast(fork(engine))).toBe(cast(without) + 3);
    // Not a locked anarch, who has nothing left to lock.
    expect(find("Emissary", (o) => o.params["target"] === "A2", change("A2", { locked: true }))).toBeNull();
  });

  it("The Platinum Protocol: stealth only when Obfuscate plays it, and the printed bleed is the player's", () => {
    for (const [variant, stealth] of [["hand-stealth", 1], ["hand", 0]] as const) {
      const engine = at("The Platinum Protocol", line("basic", variant));
      play(engine, "The Platinum Protocol", line("basic", variant));
      expect(stepUntil(engine, () => engine.state.frames.some((f) => f.kind === "action")), variant).toBe(true);
      const af = engine.state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no action");
      expect(currentStealth(engine.state, af.actionId), variant).toBe(stealth);
      expect(currentBleed(engine.state, af), variant).toBe(1);
      const only = (d: "obf" | "pre"): Fix => (s) => s.seats.forEach((x) => x.minions.forEach((m) => (m.disciplines = m.kind === "vampire" ? { [d]: "basic" } : {})));
      expect(find("The Platinum Protocol", line("basic", variant), only("obf")) !== null, variant).toBe(stealth === 1);
      expect(find("The Platinum Protocol", line("basic", variant), only("pre")) !== null, variant).toBe(stealth === 0);
    }
  });
});

describe("the cards left out", () => {
  it.each(["Amaranth", "Banishment", "Two Wrongs", "Vox Domini", "Lay Low"])("%s has no by-hand option anywhere", (name) => {
    expect(LEFT_OUT[name]).toBeDefined();
    for (const w of walksOf(name)) expect(walkTo(name, w, (dp) => byHandOf(dp, name).length > 0)).toBeNull();
  });

  it("Amaranth keeps its built play while the switch is on", () => {
    const engine = walkTo("Amaranth", walksOf("Decapitate").at(-1)!, (dp) => builtOf(dp, "Amaranth").length > 0);
    expect(engine).not.toBeNull();
    expect(versions(engine!.decision(), "Amaranth")).toEqual(["built"]);
  });
});

describe("§7: the switch goes off, saves, and replays", () => {
  const OPEN: ReadonlyArray<[string, (o: PlayOption) => boolean, string[]]> = [
    ["Sudden Reversal", line(null), ["cancel"]],
    ["Hide the Mind", line("basic"), ["cancel"]],
    ["Vox Senis", line(null, "hand-play-hand"), ["votes:Bob:+1", "votes:Bob:+1"]],
    ["Reform Body", line("superior"), ["torpor:B1", "blood:B1:+1"]],
    ["Decapitate", line("superior"), ["burn:B1"]],
    ["Life Boon", line(null), ["pool:Carol:+1"]],
    ["Rötschreck", line(null), ["endcombat", "torpor:B1"]],
    ["Emissary", line(null), []],
  ];

  it.each(OPEN)("%s: its open window finishes the same, with the switch off or from a save", (name, pick, use) => {
    const start = opened(name, pick);
    const finish = (e: VtesEngine): unknown => {
      tool(e, ...use, "done");
      settle(e);
      return plain(e.state.seats);
    };
    const on = finish(fork(start));
    const off = fork(start);
    off.choose(HAND_PLAY_OFF);
    expect(finish(off)).toEqual(on);
    expect(finish(engineOf(JSON.parse(JSON.stringify(start.state)) as GameState))).toEqual(on);
    expect(whereIs(off.state, "X")).toHaveLength(1);
  });

  it.each(OPEN)("%s: a replay gives the same game, step by step, and so does an undo", (name, pick, use) => {
    // `opened` forks after the walk, so this log starts at the offer.
    const start = at(name, pick);
    const from = start.state.commandLog.length;
    const saved = structuredClone(start.state);
    play(start, name, pick);
    tool(start, ...use, "done");
    settle(start);
    const log = start.state.commandLog.slice(from).map((c) => c.option);
    // An undo is a replay of all but the last commands.
    const again = engineOf(structuredClone(saved));
    const undone = engineOf(structuredClone(saved));
    for (const c of log) again.choose(c);
    for (const c of log.slice(0, -1)) undone.choose(c);
    again.decision();
    expect(plain(again.state)).toEqual(plain(start.state));
    undone.choose(log.at(-1)!);
    undone.decision();
    expect(plain(undone.state)).toEqual(plain(start.state));
  });
});

describe("§8: a card with only by-hand plays says why its built one can't be played", () => {
  const NAME = "Emergency Preparations";
  const own = line(null, "hand-unlock");
  /** Nobody is locked, so the built card has no vampire to unlock. */
  const nobody: Fix = (s) => s.seats.forEach((x) => x.minions.forEach((m) => (m.locked = false)));

  it("in `unplayable`, with the reason that it has when the switch is off", () => {
    const engine = at(NAME, own, nobody);
    const dp = engine.decision()!;
    expect(versions(dp, NAME)).toEqual(["byHand"]);
    expect(dp.unplayable?.["X"]).toBeDefined();
    const off = fork(engine);
    off.choose(HAND_PLAY_OFF);
    expect(byHandOf(off.decision(), NAME)).toEqual([]);
    expect(off.decision()!.unplayable).toEqual(dp.unplayable);
    // The control: with a vampire to unlock, there's no reason.
    const both = at(NAME, own);
    expect(versions(both.decision(), NAME)).toEqual(["built", "byHand"]);
    expect(both.decision()!.unplayable?.["X"]).toBeUndefined();
  });

  it("and `modeRefusals` is about the built versions only", () => {
    // Bonding at basic with too few Disciplines for its superior.
    const s = tableFor("Bonding", "Alice");
    const off = tableFor("Bonding", "Alice", null);
    for (const x of [s, off]) for (const m of seatOf(x, "Alice").minions) if (m.kind === "vampire") m.disciplines = { dom: "basic" };
    const walk = (state: GameState): DecisionPoint => {
      const e = engineOf(state);
      go(e, /^bleed:A1/);
      expect(stepUntil(e, () => builtOf(e.decision(), "Bonding").length > 0)).toBe(true);
      return e.decision()!;
    };
    const [a, b] = [walk(s), walk(off)];
    expect(versions(a, "Bonding")).toEqual(["built", "byHand"]);
    expect(b.modeRefusals?.["X"]).toBeDefined();
    expect(a.modeRefusals).toEqual(b.modeRefusals);
  });

  it("a table that never used the switch has the same decision as ever: no option by hand, and one answer for each card", () => {
    const engine = engineOf(tableFor(NAME, "Alice", null));
    for (let i = 0; i < 15; i++) {
      const dp = engine.decision()!;
      expect(byHandOf(dp)).toEqual([]);
      const offered = new Set(dp.options.flatMap((o) => ("card" in o ? [o.card] : [])));
      for (const c of seatOf(engine.state, dp.seat).hand) expect(offered.has(c.id), c.id).toBe(!(c.id in (dp.unplayable ?? {})));
      engine.choose(ids(engine).find((x) => x === "pass") ?? ids(engine)[0]!);
    }
    expect(engine.state.handPlayBuilt).toBeUndefined();
  });
});
