/**
 * Bundle F wave F6 — moving blood and minions (docs/malkavian-design.md §11).
 *
 * Apolonia Czarnecki (200123), Hannibal (200565), Virgil (201451), The Call
 * (100278), Blooding (100220), Memory's Fading Glimpse (101200).
 *
 * In every fixture it is Alice's turn; her prey is Bob, her predator Carol.
 * Each positive case sits beside the negatives that would catch a gate
 * written too wide.
 */

import { describe, expect, it } from "vitest";
import supported from "../../config/supported.json";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string): GameState["seats"][number] {
  const s = state.seats.find((x) => x.id === id);
  if (!s) throw new Error(`no seat ${id}`);
  return s;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function attach(state: GameState, minion: string, id: string, name: string, extra: Partial<PermanentInPlay> = {}): void {
  const h = testRegistry[name];
  const m = find(state, minion);
  m.attached.push({
    card: { id, name },
    controller: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
    ...extra,
  });
}
/** Make a fixture minion this crypt card: its entry carries the abilities. */
function asVampire(state: GameState, id: string, cryptName: string, over: Partial<MinionState>): MinionState {
  const m = find(state, id);
  const entry = testRegistry[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  Object.assign(m, { name: cryptName, ...over });
  return m;
}
/** An employed retainer: what its card declares, plus the "retainer" tag
 *  employ gives every retainer (`retainerTags`). Raven Spy, not a UNIQUE
 *  retainer: two players' copies of a unique card would be contested. */
function retainer(state: GameState, minion: string, id: string, life: number): void {
  const tags = testRegistry["Raven Spy"]?.permanentTags ?? [];
  attach(state, minion, id, "Raven Spy", { life, tags: [...tags, "retainer"] });
}
/** Black Hand as every reader asks it: a `blackHand` tag on any card on the
 *  vampire (Circumspect Revelation's requirement, Dominion's target, the
 *  "not Black Hand" party condition). */
function blackHand(m: MinionState): boolean {
  return m.attached.some((p) => p.tags.includes("blackHand"));
}
function uncontrolled(state: GameState, who: string, id: string, over: Partial<MinionState>, counters = 0): void {
  seat(state, who).uncontrolled.push({ card: makeMinion(id, who, over), counters });
}
/** Pass where possible (a hand strike in combat, end a press). */
function step(engine: VtesEngine): boolean {
  const dp = engine.decision();
  if (!dp) return false;
  const pick =
    dp.options.find((o) => o.id === "pass") ??
    dp.options.find((o) => o.id === "strike:hand") ??
    dp.options.find((o) => o.id === "press:end") ??
    dp.options[0]!;
  runTrace(engine, [[dp.seat, pick.id]]);
  return true;
}
/** Step until `who` is offered an option starting with `prefix`; take it. */
function take(engine: VtesEngine, who: string, prefix: string, limit = 120): string {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === who ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[who, hit.id]]);
      return hit.id;
    }
    step(engine);
  }
  throw new Error(`${who} was never offered ${prefix}`);
}
function busy(state: GameState): boolean {
  return state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay" || f.kind === "choice");
}
/** Step to the end of the action, recording every option offered. */
function runOutAction(engine: VtesEngine, state: GameState, limit = 200): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit; i++) {
    if (!busy(state)) break;
    const dp = engine.decision();
    if (!dp) break;
    seen.push(...dp.options.map((o) => `${dp.seat}|${o.id}`));
    step(engine);
  }
  expect(busy(state)).toBe(false);
  return seen;
}
/** Every option the choice frame offers, then the one taken. */
function answer(engine: VtesEngine, prefix: string, pick: string): string[] {
  for (let i = 0; i < 80; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const offered = dp.options.map((o) => o.id).filter((o) => o.startsWith(prefix));
    if (offered.length > 0) {
      runTrace(engine, [[dp.seat, `${prefix}${pick}`]]);
      return offered;
    }
    step(engine);
  }
  throw new Error(`never asked ${prefix}`);
}

describe("F6 admission", () => {
  it("all six are supported", () => {
    for (const id of [200123, 200565, 201451, 100278, 100220, 101200]) {
      expect((supported as Record<string, boolean>)[String(id)], String(id)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------

describe("Apolonia Czarnecki (200123) — steal 1 blood from a younger vampire", () => {
  const APOLONIA = "Apolonia Czarnecki (G5)";
  const PREFIX = `act:${APOLONIA}:V1:granted:V1:blood:`;
  function game(): GameState {
    const state = threeSeatGame();
    asVampire(state, "V1", APOLONIA, { capacity: 7, blood: 3 });
    Object.assign(find(state, "W"), { capacity: 5, blood: 3 });
    Object.assign(find(state, "M"), { capacity: 7, blood: 3 });
    Object.assign(find(state, "N"), { capacity: 4, blood: 2, inTorpor: true });
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 3, blood: 2 }));
    return state;
  }

  it("offered against another Methuselah's younger vampires, torpor too; never equal age or her own", () => {
    const targets = ids(new VtesEngine(game(), testRegistry))
      .filter((i) => i.startsWith(PREFIX))
      .map((i) => i.slice(PREFIX.length))
      .sort();
    expect(targets).toEqual(["N", "W"]);
  });

  it("steals exactly 1, as a Ⓓ action at the target's Methuselah", () => {
    const state = game();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${PREFIX}W`]]);
    const seen = runOutAction(engine, state);
    expect(find(state, "W").blood).toBe(2);
    expect(find(state, "V1").blood).toBe(4);
    // Directed at Bob: his ready minions may block, Carol's may not.
    expect(seen.some((o) => o.startsWith("Bob|block:"))).toBe(true);
    expect(seen.some((o) => o.startsWith("Carol|block:"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Hannibal (200565) — steal up to 2 blood from a Sabbat vampire", () => {
  const HANNIBAL = "Hannibal (G2)";
  const PREFIX = `act:${HANNIBAL}:V1:granted:V1:blood:`;
  const CHOICE = `choice:${HANNIBAL}:V1:stealUpTo:`;
  function game(): GameState {
    const state = threeSeatGame();
    asVampire(state, "V1", HANNIBAL, { capacity: 10, blood: 3, sect: "sabbat" });
    Object.assign(find(state, "W"), { capacity: 5, blood: 3, sect: "sabbat" });
    Object.assign(find(state, "M"), { capacity: 4, blood: 3, sect: "camarilla" });
    Object.assign(find(state, "N"), { capacity: 4, blood: 1, sect: "sabbat", inTorpor: true });
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 3, blood: 2, sect: "sabbat" }));
    return state;
  }

  it("offered against other Methuselahs' Sabbat vampires of any age; never a non-Sabbat or his own", () => {
    const targets = ids(new VtesEngine(game(), testRegistry))
      .filter((i) => i.startsWith(PREFIX))
      .map((i) => i.slice(PREFIX.length))
      .sort();
    expect(targets).toEqual(["N", "W"]);
  });

  it("NEGATIVE SPACE: an ally is never a target, even one called Sabbat", () => {
    const state = game();
    Object.assign(find(state, "M"), { kind: "ally", sect: "sabbat" });
    const targets = ids(new VtesEngine(state, testRegistry)).filter((i) => i.startsWith(PREFIX));
    expect(targets.some((t) => t.endsWith(":M"))).toBe(false);
  });

  it("asks how much at resolution: 0, 1 or 2; takes 2", () => {
    const state = game();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${PREFIX}W`]]);
    const offered = answer(engine, CHOICE, "2");
    expect(offered.sort()).toEqual([`${CHOICE}0`, `${CHOICE}1`, `${CHOICE}2`]);
    runOutAction(engine, state);
    expect(find(state, "W").blood).toBe(1);
    expect(find(state, "V1").blood).toBe(5);
  });

  it("takes 1 when the player says 1, and nothing when they say 0", () => {
    for (const [pick, w, v] of [
      ["1", 2, 4],
      ["0", 3, 3],
    ] as const) {
      const state = game();
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", `${PREFIX}W`]]);
      answer(engine, CHOICE, pick);
      runOutAction(engine, state);
      expect(find(state, "W").blood, pick).toBe(w);
      expect(find(state, "V1").blood, pick).toBe(v);
    }
  });

  it("NEGATIVE SPACE: never offers more than the target has", () => {
    const state = game();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${PREFIX}N`]]);
    const offered = answer(engine, CHOICE, "1");
    expect(offered.sort()).toEqual([`${CHOICE}0`, `${CHOICE}1`]);
    runOutAction(engine, state);
    expect(find(state, "N").blood).toBe(0);
    expect(find(state, "V1").blood).toBe(4);
  });

  it("Secure Haven: a vampire that cannot be the target of others' actions is never offered", () => {
    const state = game();
    attach(state, "W", "sh", "Secure Haven", { statics: { untargetableByOthers: true } });
    const o = ids(new VtesEngine(state, testRegistry));
    expect(o).not.toContain(`${PREFIX}W`);
    expect(o).toContain(`${PREFIX}N`);
  });
});

// ---------------------------------------------------------------------------

describe("Virgil (201451) — steal a retainer; drain one on him", () => {
  const VIRGIL = "Virgil (G2)";
  const STEAL = `act:${VIRGIL}:V1:granted:V1:retainer:`;
  const DRAIN = `act:${VIRGIL}:V1:granted:V1:drain:`;
  function game(): GameState {
    const state = threeSeatGame();
    asVampire(state, "V1", VIRGIL, { capacity: 8, blood: 3, sect: "sabbat" });
    retainer(state, "W", "mwW", 1);
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 3, blood: 2 }));
    retainer(state, "V2", "mwV2", 1);
    return state;
  }

  it("steals another Methuselah's retainer, never his own seat's", () => {
    const o = ids(new VtesEngine(game(), testRegistry));
    expect(o.filter((i) => i.startsWith(STEAL))).toEqual([`${STEAL}mwW`]);
  });

  it("the retainer moves to Virgil, Ⓓ at its Methuselah", () => {
    const state = game();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${STEAL}mwW`]]);
    const seen = runOutAction(engine, state);
    expect(find(state, "W").attached.some((p) => p.card.id === "mwW")).toBe(false);
    const moved = find(state, "V1").attached.find((p) => p.card.id === "mwW");
    expect(moved?.controller).toBe("Alice");
    expect(seen.some((o) => o.startsWith("Bob|block:"))).toBe(true);
    expect(seen.some((o) => o.startsWith("Carol|block:"))).toBe(false);
  });

  it("Secure Haven on the bearer doesn't protect its retainer [TOM 19951208-1]", () => {
    const state = game();
    attach(state, "W", "sh", "Secure Haven", { statics: { untargetableByOthers: true } });
    const o = ids(new VtesEngine(state, testRegistry));
    expect(o.filter((i) => i.startsWith(STEAL))).toEqual([`${STEAL}mwW`]);
  });

  it("drains all the life from a retainer on him: life to blood, the retainer burned", () => {
    const state = game();
    retainer(state, "V1", "mwV1", 2);
    const engine = new VtesEngine(state, testRegistry);
    const o = ids(engine).filter((i) => i.startsWith(DRAIN));
    // Only what is on Virgil himself — not V2's, not Bob's.
    expect(o).toEqual([`${DRAIN}mwV1`]);
    runTrace(engine, [["Alice", `${DRAIN}mwV1`]]);
    const seen = runOutAction(engine, state);
    expect(find(state, "V1").blood).toBe(5);
    expect(find(state, "V1").attached.some((p) => p.card.id === "mwV1")).toBe(false);
    // Undirected: the predator may block too.
    expect(seen.some((o) => o.startsWith("Carol|block:"))).toBe(true);
  });

  it("NEGATIVE SPACE: no retainer on him, no drain", () => {
    expect(ids(new VtesEngine(game(), testRegistry)).some((i) => i.startsWith(DRAIN))).toBe(false);
  });

  it("[LSJ 20100909] the two are not cross-restrictive: each once a turn", () => {
    const state = game();
    retainer(state, "V1", "mwV1", 1);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${STEAL}mwW`]]);
    runOutAction(engine, state);
    find(state, "V1").locked = false;
    const o = ids(engine);
    expect(o.some((i) => i.startsWith(DRAIN))).toBe(true);
    expect(o.some((i) => i.startsWith(STEAL))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("The Call (100278)", () => {
  function game(disciplines: MinionState["disciplines"]): GameState {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { capacity: 7, blood: 3, disciplines });
    uncontrolled(state, "Alice", "U1", { capacity: 5, disciplines: { dem: "basic" } });
    uncontrolled(state, "Alice", "U2", { capacity: 5, disciplines: { aus: "basic" } });
    uncontrolled(state, "Alice", "U3", { capacity: 7, disciplines: { dem: "basic" } });
    uncontrolled(state, "Alice", "U4", { capacity: 4, disciplines: { dem: "superior" } }, 1);
    uncontrolled(state, "Bob", "U5", { capacity: 3, disciplines: { dem: "basic" } });
    seat(state, "Alice").hand.push({ id: "tc", name: "The Call" });
    return state;
  }
  const targets = (o: string[], level: string): string[] =>
    o
      .filter((i) => i.startsWith(`play:The Call:${level}:V1:`))
      .map((i) => i.split(":")[4]!)
      .sort();

  it("[aus][dem] offers younger Dementation vampires in her own uncontrolled region only", () => {
    const state = game({ aus: "basic", dem: "basic" });
    const o = ids(new VtesEngine(state, testRegistry));
    expect(targets(o, "basic")).toEqual(["U1", "U4"]);
    expect(targets(o, "superior")).toEqual([]);
  });

  it("[aus][dem] adds 2; [AUS][DEM] adds 3", () => {
    for (const [level, d, n] of [
      ["basic", "basic", 2],
      ["superior", "superior", 3],
    ] as const) {
      const state = game({ aus: d, dem: d });
      const engine = new VtesEngine(state, testRegistry);
      take(engine, "Alice", `play:The Call:${level}:V1:U1`);
      runOutAction(engine, state);
      expect(seat(state, "Alice").uncontrolled.find((u) => u.card.id === "U1")!.counters, level).toBe(n);
    }
  });

  it("NEGATIVE SPACE: [AUS] with only [dem] is the basic card; no Auspex, no card", () => {
    const mixed = ids(new VtesEngine(game({ aus: "superior", dem: "basic" }), testRegistry));
    expect(targets(mixed, "basic")).toContain("U1");
    expect(targets(mixed, "superior")).toEqual([]);
    const noAus = ids(new VtesEngine(game({ dem: "superior" }), testRegistry));
    expect(noAus.some((i) => i.startsWith("play:The Call"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Blooding (100220)", () => {
  function game(sect: "sabbat" | "camarilla"): GameState {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { capacity: 6, blood: 2, sect });
    seat(state, "Alice").hand.push({ id: "bl", name: "Blooding" });
    return state;
  }

  it("goes on the acting Sabbat vampire, adds 1 blood and makes it Black Hand", () => {
    const state = game("sabbat");
    const engine = new VtesEngine(state, testRegistry);
    expect(blackHand(find(state, "V1"))).toBe(false);
    take(engine, "Alice", "play:Blooding:basic:V1");
    runOutAction(engine, state);
    const v1 = find(state, "V1");
    expect(v1.attached.some((p) => p.card.name === "Blooding")).toBe(true);
    expect(v1.blood).toBe(3);
    expect(blackHand(v1)).toBe(true);
  });

  it("NEGATIVE SPACE: not by a non-Sabbat vampire, nor one that already has a Blooding", () => {
    expect(ids(new VtesEngine(game("camarilla"), testRegistry)).some((i) => i.startsWith("play:Blooding"))).toBe(
      false,
    );
    const state = game("sabbat");
    // What a resolved Blooding carries: its name (the duplicate bar) and the trait.
    attach(state, "V1", "bl0", "Blooding", { tags: ["Blooding", "blackHand"] });
    expect(ids(new VtesEngine(state, testRegistry)).some((i) => i.startsWith("play:Blooding"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Memory's Fading Glimpse (101200)", () => {
  const MFG = "Memory's Fading Glimpse";
  function game(level: "basic" | "superior"): GameState {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { capacity: 7, blood: 4, disciplines: { obf: level } });
    uncontrolled(state, "Bob", "X1", { capacity: 6 }, 2);
    uncontrolled(state, "Bob", "X2", { capacity: 4 }, 0);
    uncontrolled(state, "Carol", "X3", { capacity: 5 }, 1);
    uncontrolled(state, "Alice", "X4", { capacity: 5 }, 1);
    seat(state, "Bob").crypt.push(makeMinion("C1", "Bob"));
    seat(state, "Alice").hand.push({ id: "mfg", name: MFG });
    return state;
  }

  it("offers only the cards in her prey's uncontrolled region", () => {
    const o = ids(new VtesEngine(game("basic"), testRegistry))
      .filter((i) => i.startsWith(`play:${MFG}:basic:V1:`))
      .map((i) => i.split(":")[4]!)
      .sort();
    expect(o).toEqual(["X1", "X2"]);
  });

  it("[obf] the card goes to the bottom of Bob's crypt and its blood to his pool; Ⓓ at Bob", () => {
    const state = game("basic");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", `play:${MFG}:basic:V1:X1`);
    const seen = runOutAction(engine, state);
    const bob = seat(state, "Bob");
    expect(bob.uncontrolled.map((u) => u.card.id)).toEqual(["X2"]);
    expect(bob.crypt.map((c) => c.id)).toEqual(["C1", "X1"]);
    expect(bob.crypt[1]!.blood).toBe(0);
    expect(bob.pool).toBe(12);
    expect(find(state, "V1").blood).toBe(1);
    expect(seen.some((o) => o.startsWith("Bob|block:"))).toBe(true);
    expect(seen.some((o) => o.startsWith("Carol|block:"))).toBe(false);
  });

  it("[OBF] one of the blood goes to the acting vampire, the rest to the pool", () => {
    const state = game("superior");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", `play:${MFG}:superior:V1:X1`);
    runOutAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(11);
    expect(find(state, "V1").blood).toBe(2);
    expect(seat(state, "Bob").crypt.at(-1)!.id).toBe("X1");
  });

  it("a card with no blood still moves, and nobody gains anything", () => {
    const state = game("superior");
    const engine = new VtesEngine(state, testRegistry);
    take(engine, "Alice", `play:${MFG}:superior:V1:X2`);
    runOutAction(engine, state);
    expect(seat(state, "Bob").pool).toBe(10);
    expect(find(state, "V1").blood).toBe(1);
    expect(seat(state, "Bob").crypt.at(-1)!.id).toBe("X2");
  });

  it("NEGATIVE SPACE: nothing in the prey's region, no card", () => {
    const state = game("basic");
    seat(state, "Bob").uncontrolled = [];
    expect(ids(new VtesEngine(state, testRegistry)).some((i) => i.startsWith(`play:${MFG}`))).toBe(false);
  });
});
