/**
 * Bundle D, wave D3 — who may block, and what blocking costs
 * (docs/brujah-camarilla-design.md §8): Speed of Thought (101844), Volker,
 * The Puppet Prince (201458) and Dónal O'Connor (200364).
 *
 * In every fixture it is Alice's turn; her prey is Bob, whose W and M are
 * the would-be blockers.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** Put a real crypt card's ability onto a minion, as a dealt deck does. */
function asVampire(m: MinionState, cryptName: string): MinionState {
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
  return m;
}

/** Step, preferring to do nothing, until `until` holds. */
function drive(engine: VtesEngine, until: () => boolean, limit = 200): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!]]);
  }
  throw new Error("condition never held");
}

/** Bob's block options for Alice's `play`, or [] if the action resolved
 *  with none ever offered. */
function blocksOffered(state: GameState, play: string): string[] {
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [["Alice", play]]);
  let blocks: string[] = [];
  drive(engine, () => {
    blocks = ids(engine).filter((id) => id.startsWith("block:"));
    return blocks.length > 0 || state.eventLog.some((e) => e.type === "ActionResolved");
  });
  if (blocks.length > 0) expect(engine.decision()!.seat).toBe("Bob");
  return blocks.sort();
}

// ---------------------------------------------------------------------------
// Speed of Thought
// ---------------------------------------------------------------------------

describe("Speed of Thought (101844)", () => {
  /** Alice's V1 has `cel` and Speed of Thought in hand; Bob's W and M get
   *  `w` and `m`, and Bob gets a plain ally A1. */
  function game(cel: "basic" | "superior", w: Partial<MinionState>, m: Partial<MinionState>): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { disciplines: { cel }, blood: 4 });
    seat(state, "Alice").hand.push({ id: "c", name: "Speed of Thought" });
    Object.assign(must(state, "W"), w);
    Object.assign(must(state, "M"), m);
    seat(state, "Bob").minions.push(makeAlly("A1", "Bob", 2));
    return state;
  }

  it("basic: only a minion with Celerity is offered a block", () => {
    const state = game("basic", { disciplines: { cel: "basic" } }, { disciplines: {} });
    expect(blocksOffered(state, "play:Speed of Thought:basic:V1:c")).toEqual(["block:W"]);
  });
  it("basic: superior Celerity is Celerity too", () => {
    const state = game("basic", { disciplines: { cel: "superior" } }, { disciplines: { cel: "basic" } });
    expect(blocksOffered(state, "play:Speed of Thought:basic:V1:c")).toEqual(["block:M", "block:W"]);
  });
  it("superior: basic Celerity isn't enough; superior is", () => {
    const state = game("superior", { disciplines: { cel: "basic" } }, { disciplines: { cel: "superior" } });
    expect(blocksOffered(state, "play:Speed of Thought:superior:V1:c")).toEqual(["block:M"]);
  });
  it("NEGATIVE SPACE: with no Celerity on Bob's side, nobody blocks — the ally included", () => {
    const state = game("basic", { disciplines: { dom: "superior" } }, { disciplines: {} });
    expect(blocksOffered(state, "play:Speed of Thought:basic:V1:c")).toEqual([]);
  });
  it("a plain bleed against the same table offers every blocker — the control", () => {
    const state = game("basic", { disciplines: { dom: "superior" } }, { disciplines: {} });
    expect(blocksOffered(state, "bleed:V1")).toEqual(["block:A1", "block:M", "block:W"]);
  });

  /** Pool Bob loses to Alice's V1 (bleed 3) acting unblocked with `play`. */
  function poolLost(play: string): number {
    const state = game("basic", { disciplines: {} }, { disciplines: {} });
    seat(state, "Bob").minions = seat(state, "Bob").minions.filter((x) => x.kind !== "ally");
    must(state, "V1").bleedAmount = 3;
    const before = seat(state, "Bob").pool;
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", play]]);
    drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
    return before - seat(state, "Bob").pool;
  }

  it("ignores any pool bled past 1", () => {
    expect(poolLost("play:Speed of Thought:basic:V1:c")).toBe(1);
  });
  it("NEGATIVE SPACE: the same vampire's plain bleed takes 3", () => {
    expect(poolLost("bleed:V1")).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Volker
// ---------------------------------------------------------------------------

describe("Volker (201458) — cannot attempt to block primogen", () => {
  function blocks(title: MinionState["title"], volker = true): string[] {
    const state = threeSeatGame();
    must(state, "V1").title = title;
    if (volker) asVampire(must(state, "W"), "Volker, The Puppet Prince (G2)");
    return blocksOffered(state, "bleed:V1");
  }

  it("isn't offered a block against a primogen", () => {
    expect(blocks("primogen")).toEqual(["block:M"]);
  });
  it("NEGATIVE SPACE: blocks a prince and an untitled vampire", () => {
    expect(blocks("prince")).toEqual(["block:M", "block:W"]);
    expect(blocks(null)).toEqual(["block:M", "block:W"]);
  });
  it("a plain vampire blocks a primogen — the control", () => {
    expect(blocks("primogen", false)).toEqual(["block:M", "block:W"]);
  });
});

// ---------------------------------------------------------------------------
// Dónal O'Connor
// ---------------------------------------------------------------------------

describe("Dónal O'Connor (200364) — any vampire blocking him burns 1 blood", () => {
  /** Alice's V1 (Dónal, or plain) bleeds; Bob blocks with `blocker`. The
   *  blocker's blood (or life) when the combat begins. */
  function afterBlock(blocker: "M" | "A1", blood: number, donal = true): number {
    const state = threeSeatGame();
    if (donal) asVampire(must(state, "V1"), "Dónal O'Connor (G2)");
    if (blocker === "A1") seat(state, "Bob").minions.push(makeAlly("A1", "Bob", blood));
    else must(state, "M").blood = blood;
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, () => ids(engine).includes(`block:${blocker}`));
    runTrace(engine, [["Bob", `block:${blocker}`]]);
    drive(engine, () => state.eventLog.some((e) => e.type === "BlockSucceeded"));
    expect(state.frames.some((f) => f.kind === "combat")).toBe(true);
    return must(state, blocker).blood;
  }

  it("a vampire that blocks him burns 1 blood before combat begins", () => {
    expect(afterBlock("M", 2)).toBe(1);
  });
  it("an empty vampire may still block him, and burns nothing [TOM 19951215-1]", () => {
    expect(afterBlock("M", 0)).toBe(0);
  });
  it("NEGATIVE SPACE: an ally isn't a vampire, and loses no life", () => {
    expect(afterBlock("A1", 2)).toBe(2);
  });
  it("a vampire blocking a plain vampire burns nothing — the control", () => {
    expect(afterBlock("M", 2, false)).toBe(2);
  });
  it("NEGATIVE SPACE: it isn't a toll — the empty vampire is offered the block", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Dónal O'Connor (G2)");
    must(state, "M").blood = 0;
    expect(blocksOffered(state, "bleed:V1")).toContain("block:M");
  });
});
