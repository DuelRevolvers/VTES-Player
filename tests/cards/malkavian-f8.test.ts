/**
 * Bundle F, wave F8 (docs/malkavian-design.md §12): High Museum of Art,
 * Atlanta (100926), Bleeding the Vine (100178), Vox Senis (102133), Osric
 * Vladislav (201085) and Lutz von Hohenzollern (200890).
 *
 * Owner, 2026-12-18 (§12.8): winning a contest is gaining control of High
 * Museum (gain 4); yielding a contested copy burns nothing more; Vox Senis's
 * vote is each Methuselah's own, with no vampire, in blood hunts too.
 *
 * In every fixture Alice's prey is Bob, and Carol is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import supported from "../../config/supported.json";

const MUSEUM = "High Museum of Art, Atlanta";
const VINE = "Bleeding the Vine";
const VOX = "Vox Senis";
const OSRIC = "Osric Vladislav (G5)";
const LUTZ = "Lutz von Hohenzollern (G4)";

type Seen = { seat: string; window: string; ids: string[] };

function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function minion(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}

/** A master in play, with the statics and tags its spec prints. */
function master(id: string, name: string, controller: string, over: Partial<PermanentInPlay> = {}): PermanentInPlay {
  const spec = cardSpecs.find((s) => s.name === name);
  if (!spec?.permanent) throw new Error(`no spec for ${name}`);
  return {
    card: { id, name },
    controller,
    owner: controller,
    locked: false,
    usedThisPhase: false,
    statics: { ...(spec.permanent.statics ?? {}) },
    tags: [...(spec.permanent.tags ?? [])],
    ...over,
  };
}

/** A vampire's own crypt card, so its handler is reached. */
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

function turn(state: GameState, seatId: string, phase: "unlock" | "master" | "minion"): GameState {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.seat = seatId;
  tf.phase = phase;
  if (phase === "master") tf.masterActionsLeft = 1;
  if (phase === "unlock") {
    tf.unlockDone = false;
    tf.unlockAbilitiesDone = false;
  }
  return state;
}

/**
 * Answer decisions until `until` holds or the stack is back to the turn.
 * The script's head is taken when it is for that seat and offered, else
 * `pass`, then `end`, then the first option. Every decision is recorded; a
 * script step never offered is a failure, not a silent skip.
 */
function drive(
  engine: VtesEngine,
  state: GameState,
  script: Array<[string, string]>,
  until?: () => boolean,
): Seen[] {
  const queue = [...script];
  const seen: Seen[] = [];
  let moved = false;
  for (let i = 0; i < 300; i++) {
    if (until?.()) break;
    if (!until && moved && queue.length === 0 && state.frames.every((f) => f.kind === "turn")) break;
    const dp = engine.decision();
    if (!dp) break;
    const o = dp.options.map((x) => x.id);
    seen.push({ seat: dp.seat, window: dp.window, ids: o });
    const head = queue[0];
    let pick = head && head[0] === dp.seat ? o.find((id) => id.startsWith(head[1])) : undefined;
    if (pick) queue.shift();
    else pick = o.find((id) => id === "pass") ?? o.find((id) => id === "end") ?? o[0];
    engine.choose(pick!);
    moved = true;
  }
  if (queue.length > 0) throw new Error(`never offered: ${JSON.stringify(queue)}`);
  return seen;
}
function offered(seen: Seen[], seatId: string, prefix: string): boolean {
  return seen.some((s) => s.seat === seatId && s.ids.some((id) => id.startsWith(prefix)));
}

// ---------------------------------------------------------------------------

describe("F8 admission", () => {
  it("all five are supported", () => {
    for (const id of ["100926", "100178", "102133", "201085", "200890"]) {
      expect((supported as Record<string, boolean>)[id]).toBe(true);
    }
  });
});

describe("High Museum of Art, Atlanta (100926)", () => {
  it("gains 4 pool as it is put into play, and only its player gains", () => {
    const state = turn(threeSeatGame(), "Alice", "master");
    seat(state, "Alice").hand.push({ id: "hm", name: MUSEUM });
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [["Alice", `play:${MUSEUM}`]]);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "hm")).toBe(true);
    expect(seat(state, "Alice").pool).toBe(14);
    expect(seat(state, "Bob").pool).toBe(10);
    expect(seat(state, "Carol").pool).toBe(10);
  });

  it("NEGATIVE SPACE: Alice's vampires are not offered a steal of her own Museum", () => {
    const state = turn(threeSeatGame(), "Alice", "minion");
    seat(state, "Alice").permanents.push(master("hm", MUSEUM, "Alice"));
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((o) => o.startsWith(`act:${MUSEUM}:`))).toBe(false);
  });

  it("stolen as a Ⓓ action: the thief's controller gains 4, the old controller burns 4", () => {
    const state = turn(threeSeatGame(), "Bob", "minion");
    seat(state, "Alice").permanents.push(master("hm", MUSEUM, "Alice"));
    const engine = new VtesEngine(state, testRegistry);
    // Any of Bob's vampires may: both are offered.
    expect(ids(engine)).toEqual(
      expect.arrayContaining([`act:${MUSEUM}:hm:steal:W`, `act:${MUSEUM}:hm:steal:M`]),
    );
    drive(engine, state, [["Bob", `act:${MUSEUM}:hm:steal:W`]]);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "hm")).toBe(true);
    expect(seat(state, "Alice").pool).toBe(6);
    expect(seat(state, "Bob").pool).toBe(14);
    expect(seat(state, "Carol").pool).toBe(10);
  });

  it("a second copy: the holder burns 4; the newcomer gains 4, then burns 4 as it is contested", () => {
    const state = turn(threeSeatGame(), "Bob", "master");
    seat(state, "Alice").permanents.push(master("hm", MUSEUM, "Alice"));
    seat(state, "Bob").hand.push({ id: "hm2", name: MUSEUM });
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [["Bob", `play:${MUSEUM}`]]);
    expect((seat(state, "Alice").contested ?? []).map((c) => c.card.id)).toEqual(["hm"]);
    expect((seat(state, "Bob").contested ?? []).map((c) => c.card.id)).toEqual(["hm2"]);
    expect(seat(state, "Alice").pool).toBe(6);
    expect(seat(state, "Bob").pool).toBe(10);
    // The order is the card's: Bob's gain came before his burn.
    const bob = state.eventLog.flatMap((e) =>
      (e.type === "PoolGained" || e.type === "PoolBurned") && e.seat === "Bob" ? [e.type] : [],
    );
    expect(bob).toEqual(["PoolGained", "PoolBurned"]);
  });

  /** Alice's copy is face down; Bob's, if `rival`, is too. */
  function contested(rival: boolean): GameState {
    const state = turn(threeSeatGame(), "Alice", "unlock");
    const hm = master("hm", MUSEUM, "Alice");
    seat(state, "Alice").contested = [{ card: hm.card, permanent: hm }];
    if (rival) {
      const hm2 = master("hm2", MUSEUM, "Bob");
      seat(state, "Bob").contested = [{ card: hm2.card, permanent: hm2 }];
    }
    return state;
  }

  it("winning the contest is gaining control: 4 pool back (owner, 2026-12-18)", () => {
    const state = contested(false);
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [], () => seat(state, "Alice").permanents.some((p) => p.card.id === "hm"));
    expect(seat(state, "Alice").contested ?? []).toEqual([]);
    expect(seat(state, "Alice").pool).toBe(14);
  });

  it("yielding a contested copy burns nothing more (owner, 2026-12-18)", () => {
    const state = contested(true);
    const engine = new VtesEngine(state, testRegistry);
    const seen = drive(engine, state, [["Alice", "choice:contest:hm:contest:yield"]], () =>
      state.eventLog.some((e) => e.type === "ContestYielded"),
    );
    expect(offered(seen, "Alice", "choice:contest:hm:contest:pay")).toBe(true);
    expect(seat(state, "Alice").pool).toBe(10);
    expect(seat(state, "Bob").pool).toBe(10);
    expect(seat(state, "Alice").ashHeap?.some((c) => c.id === "hm")).toBe(true);
  });
});

describe("Bleeding the Vine (100178)", () => {
  function upkeep(locked: boolean): { state: GameState; engine: VtesEngine } {
    const state = turn(threeSeatGame(), "Alice", "unlock");
    seat(state, "Alice").permanents.push(master("btv", VINE, "Alice", { locked }));
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [], () => engine.decision()?.window === "choice");
    return { state, engine };
  }

  it("unlock phase: asked AFTER the card unlocks, lock it or burn 1 pool, no decline", () => {
    const { state, engine } = upkeep(true);
    expect(seat(state, "Alice").permanents.find((p) => p.card.id === "btv")!.locked).toBe(false);
    expect(engine.decision()!.seat).toBe("Alice");
    expect(ids(engine).sort()).toEqual([
      `choice:${VINE}:btv:upkeep:lock`,
      `choice:${VINE}:btv:upkeep:pool`,
    ]);
  });

  it("burning 1 pool leaves it unlocked; locking it costs nothing", () => {
    const a = upkeep(false);
    a.engine.choose(`choice:${VINE}:btv:upkeep:pool`);
    expect(seat(a.state, "Alice").pool).toBe(9);
    expect(seat(a.state, "Alice").permanents.find((p) => p.card.id === "btv")!.locked).toBe(false);
    const b = upkeep(false);
    b.engine.choose(`choice:${VINE}:btv:upkeep:lock`);
    expect(seat(b.state, "Alice").pool).toBe(10);
    expect(seat(b.state, "Alice").permanents.find((p) => p.card.id === "btv")!.locked).toBe(true);
  });

  it("NEGATIVE SPACE: only Alice's own unlock phase asks", () => {
    const state = turn(threeSeatGame(), "Bob", "unlock");
    seat(state, "Alice").permanents.push(master("btv", VINE, "Alice"));
    const engine = new VtesEngine(state, testRegistry);
    const seen = drive(engine, state, [], () => {
      const tf = state.frames[0];
      return tf?.kind === "turn" && tf.phase !== "unlock";
    });
    expect(seen.some((s) => s.ids.some((id) => id.startsWith(`choice:${VINE}:`)))).toBe(false);
  });

  /** Bob, in his master phase, plays `card`; Alice holds Bleeding the Vine. */
  function bobPlays(card: string, vine: Partial<PermanentInPlay> = {}) {
    const state = turn(threeSeatGame(), "Bob", "master");
    seat(state, "Alice").permanents.push(master("btv", VINE, "Alice", vine));
    seat(state, "Bob").hand.push({ id: "bm", name: card });
    const engine = new VtesEngine(state, testRegistry);
    const seen = drive(engine, state, [["Bob", `play:${card}`]], () => {
      const top = state.frames.at(-1);
      return top?.kind === "cardPlay" && engine.decision()?.seat === "Alice";
    });
    return { state, engine, seen };
  }
  const CANCEL = `ability:${VINE}:btv:cancel`;

  it("locks to cancel another Methuselah's master: no effect, no cost, and he gets the action back", () => {
    // Bob's own Bleeding the Vine costs 1 pool: "no cost is paid".
    const { state, engine } = bobPlays(VINE);
    expect(ids(engine)).toContain(CANCEL);
    drive(engine, state, [["Alice", CANCEL]]);
    expect(seat(state, "Alice").permanents.find((p) => p.card.id === "btv")!.locked).toBe(true);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "bm")).toBe(false);
    expect(seat(state, "Bob").pool).toBe(10);
    const tf = state.frames[0]!;
    expect(tf.kind === "turn" && tf.masterActionsLeft).toBe(1);
  });

  it("Vox Senis played INTO play is a non-out-of-turn master: a target", () => {
    const { engine } = bobPlays(VOX);
    expect(ids(engine)).toContain(CANCEL);
  });

  it("NEGATIVE SPACE: not while the card is locked", () => {
    const { engine, seen } = bobPlays(VINE, { locked: true });
    expect(ids(engine)).not.toContain(CANCEL);
    expect(seen.some((s) => s.ids.includes(CANCEL))).toBe(false);
  });

  it("NEGATIVE SPACE: not on Alice's own master", () => {
    const state = turn(threeSeatGame(), "Alice", "master");
    seat(state, "Alice").permanents.push(master("btv", VINE, "Alice"));
    seat(state, "Alice").hand.push({ id: "rk", name: "The Rack" });
    const engine = new VtesEngine(state, testRegistry);
    const seen = drive(engine, state, [["Alice", "play:The Rack"]]);
    expect(seen.some((s) => s.window === "card.asPlayed" || s.ids.includes("pass"))).toBe(true);
    expect(seen.some((s) => s.ids.includes(CANCEL))).toBe(false);
  });

  it("NEGATIVE SPACE: not on an out-of-turn master (Vox Senis from hand), while Wash still could", () => {
    const state = votingGame();
    seat(state, "Alice").permanents.push(master("btv", VINE, "Alice"));
    seat(state, "Bob").hand.push({ id: "vs", name: VOX });
    // A positive control: Carol's Wash cancels any master by her predator.
    seat(state, "Carol").hand.push({ id: "wa", name: "Wash" });
    const engine = new VtesEngine(state, testRegistry);
    const voxOnTop = (): boolean => {
      const top = state.frames.at(-1);
      return top?.kind === "cardPlay" && top.card.name === VOX && engine.decision()?.seat === "Carol";
    };
    const seen = drive(engine, state, [CALL, ["Bob", `play:${VOX}:-:hand`]], voxOnTop);
    expect(voxOnTop()).toBe(true);
    const top = state.frames.at(-1);
    expect(top?.kind === "cardPlay" && top.isOutOfTurnMaster).toBe(true);
    expect(ids(engine).some((o) => o.startsWith("play:Wash"))).toBe(true);
    expect(seen.some((s) => s.ids.includes(CANCEL))).toBe(false);
  });
});

/**
 * Alice calls Anarchist Uprising with V1, a prince (2 votes). Bob's W is a
 * prince too. A pass burns each Methuselah 1 pool per minion.
 */
function votingGame(): GameState {
  const state = threeSeatGame();
  Object.assign(minion(state, "V1"), { title: "prince", blood: 4 });
  seat(state, "Alice").hand.push({ id: "au1", name: "Anarchist Uprising" });
  minion(state, "W").title = "prince";
  return state;
}
const CALL: [string, string] = ["Alice", "play:Anarchist Uprising:basic:V1"];

function resolved(state: GameState): { passed: boolean; votesFor: number; votesAgainst: number } {
  const ev = state.eventLog.find((e) => e.type === "ReferendumResolved");
  if (!ev || ev.type !== "ReferendumResolved") throw new Error("no ReferendumResolved");
  return { passed: ev.passed, votesFor: ev.votesFor, votesAgainst: ev.votesAgainst };
}

describe("Vox Senis (102133)", () => {
  it("in play: every Methuselah gets one vote of its own — Carol, with no titled vampire, too", () => {
    const state = votingGame();
    seat(state, "Carol").permanents.push(master("vs", VOX, "Carol"));
    const engine = new VtesEngine(state, testRegistry);
    const seen = drive(engine, state, [
      CALL,
      ["Alice", "vote:V1:for"],
      ["Alice", "vote:table:vs:Alice:for"],
      ["Bob", "vote:table:vs:Bob:against"],
      ["Carol", "vote:table:vs:Carol:against"],
    ]);
    for (const s of ["Alice", "Bob", "Carol"]) {
      expect(offered(seen, s, `vote:table:vs:${s}:`)).toBe(true);
      // Never another seat's source.
      for (const o of ["Alice", "Bob", "Carol"].filter((x) => x !== s)) {
        expect(offered(seen, s, `vote:table:vs:${o}:`)).toBe(false);
      }
    }
    expect(resolved(state)).toMatchObject({ passed: true, votesFor: 3, votesAgainst: 2 });
  });

  it("each seat's vote is spent once", () => {
    const state = votingGame();
    seat(state, "Carol").permanents.push(master("vs", VOX, "Carol"));
    const engine = new VtesEngine(state, testRegistry);
    const seen = drive(engine, state, [CALL, ["Alice", "vote:table:vs:Alice:for"]]);
    const at = seen.findIndex((s) => s.ids.includes("vote:table:vs:Alice:for"));
    const after = seen.slice(at + 1).filter((s) => s.seat === "Alice");
    expect(after.length).toBeGreaterThan(0);
    expect(after.some((s) => s.ids.some((id) => id.startsWith("vote:table:vs:Alice:")))).toBe(false);
  });

  it("NEGATIVE SPACE: a Vox Senis in hand gives no table vote", () => {
    const state = votingGame();
    seat(state, "Carol").hand.push({ id: "vs", name: VOX });
    const engine = new VtesEngine(state, testRegistry);
    const seen = drive(engine, state, [CALL]);
    expect(seen.some((s) => s.ids.some((id) => id.startsWith("vote:table:")))).toBe(false);
  });

  it("in blood hunts too (owner, 2026-12-18)", () => {
    const state = threeSeatGame();
    Object.assign(minion(state, "V1"), { sect: "anarch", capacity: 6, blood: 4 });
    Object.assign(minion(state, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    seat(state, "Carol").permanents.push(master("vs", VOX, "Carol"));
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:W");
    const seen = drive(engine, state, [], () => state.frames.every((f) => f.kind === "turn"));
    expect(state.eventLog.some((e) => e.type === "DiablerieCommitted")).toBe(true);
    // The polling seen is the blood hunt's: no political card was played.
    expect(seen.some((s) => s.window === "referendum.polling")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "CardPlayed")).toBe(false);
    expect(offered(seen, "Bob", "vote:table:vs:Bob:")).toBe(true);
    expect(offered(seen, "Carol", "vote:table:vs:Carol:")).toBe(true);
  });

  it("into play, in the master phase: a master phase action, not the out-of-turn budget", () => {
    const state = turn(threeSeatGame(), "Alice", "master");
    seat(state, "Alice").hand.push({ id: "vs", name: VOX });
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [["Alice", `play:${VOX}`]]);
    const vs = seat(state, "Alice").permanents.find((p) => p.card.id === "vs");
    expect(vs?.statics.votePerSeat).toBe(1);
    expect(seat(state, "Alice").outOfTurnMasterUsed).toBe(false);
    const tf = state.frames[0]!;
    expect(tf.kind === "turn" && tf.masterActionsLeft).toBe(0);
  });

  it("from hand during a referendum: 3 votes, an out-of-turn master, then the ash heap", () => {
    const state = votingGame();
    seat(state, "Bob").hand.push({ id: "vs", name: VOX });
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [
      CALL,
      ["Alice", "vote:V1:for"],
      ["Bob", `play:${VOX}:-:hand:vs`],
      ["Bob", "vote:grant:vs:against"],
    ]);
    expect(resolved(state)).toMatchObject({ passed: false, votesFor: 2, votesAgainst: 3 });
    expect(seat(state, "Bob").outOfTurnMasterUsed).toBe(true);
    expect(seat(state, "Bob").ashHeap?.some((c) => c.id === "vs")).toBe(true);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "vs")).toBe(false);
  });

  it("NEGATIVE SPACE: not on your own turn, not with the budget spent, not outside a referendum", () => {
    const state = votingGame();
    seat(state, "Alice").hand.push({ id: "vsA", name: VOX });
    seat(state, "Bob").hand.push({ id: "vsB", name: VOX });
    seat(state, "Carol").hand.push({ id: "vsC", name: VOX });
    seat(state, "Carol").outOfTurnMasterUsed = true;
    const engine = new VtesEngine(state, testRegistry);
    // Alice's minion phase: no referendum yet.
    expect(ids(engine).some((o) => o.startsWith(`play:${VOX}`))).toBe(false);
    const seen = drive(engine, state, [CALL, ["Alice", "vote:V1:for"]]);
    expect(seen.some((s) => s.window === "referendum.polling")).toBe(true);
    expect(offered(seen, "Alice", `play:${VOX}`)).toBe(false);
    expect(offered(seen, "Carol", `play:${VOX}`)).toBe(false);
    expect(offered(seen, "Bob", `play:${VOX}:-:hand:vsB`)).toBe(true);
  });
});

describe("Osric Vladislav (201085)", () => {
  /** Alice's Osric bleeds Bob; Bob's W tries to block. */
  function bleed(osricActs = true): { state: GameState; engine: VtesEngine; seen: Seen[] } {
    const state = threeSeatGame();
    const osric = asVampire(
      makeMinion("O", "Alice", { capacity: 7, blood: 4, sect: "camarilla", clan: "Malkavian" }),
      OSRIC,
    );
    seat(state, "Alice").minions.push(osric);
    seat(state, "Alice").permanents.push(
      master("hm", MUSEUM, "Alice"),
      master("rk", "The Rack", "Alice"),
    );
    // A location Bob controls is never Osric's to burn. (Another name: a
    // second Rack would contest Alice's.)
    seat(state, "Bob").permanents.push(master("tbB", "Therbold Realty", "Bob"));
    const engine = new VtesEngine(state, testRegistry);
    const actor = osricActs ? "O" : "V1";
    const seen = drive(engine, state, [["Alice", `bleed:${actor}`], ["Bob", "block:W"]], () =>
      state.eventLog.some((e) => e.type === "BlockDeclared") &&
      engine.decision()?.seat === "Alice",
    );
    return { state, engine, seen };
  }

  it("while he is acting and stealth is needed: one burn per location he controls, and no other", () => {
    const { state, engine, seen } = bleed();
    const o = ids(engine);
    expect(o).toEqual(
      expect.arrayContaining([`ability:${OSRIC}:O:hm`, `ability:${OSRIC}:O:rk`]),
    );
    expect(o.some((x) => x === `ability:${OSRIC}:O:tbB`)).toBe(false);
    expect(seat(state, "Bob").permanents.some((p) => p.card.id === "tbB")).toBe(true);
    // Before the block attempt, stealth was not needed: never offered.
    expect(seen.some((s) => s.ids.some((id) => id.startsWith(`ability:${OSRIC}:`)))).toBe(false);
  });

  it("burns the location for +1 stealth — and High Museum costs its 4 pool", () => {
    const { state, engine } = bleed();
    engine.choose(`ability:${OSRIC}:O:hm`);
    expect(seat(state, "Alice").permanents.some((p) => p.card.id === "hm")).toBe(false);
    expect(seat(state, "Alice").pool).toBe(6);
    expect(
      state.eventLog.some((e) => e.type === "StealthModified" && e.delta === 1 && e.source === OSRIC),
    ).toBe(true);
  });

  // Found by fuzz seed 4, Bundle I wave I2: the passed referendum tried to
  // burn a card that had already left play.
  it("can burn the location that his own action calls a referendum to burn", () => {
    const ARBORETUM = "Elysium: The Arboretum";
    const state = threeSeatGame();
    seat(state, "Alice").minions.push(
      asVampire(makeMinion("O", "Alice", { capacity: 7, blood: 4, sect: "camarilla", clan: "Malkavian" }), OSRIC),
    );
    seat(state, "Alice").permanents.push(master("ar", ARBORETUM, "Alice"));
    // Enough to reach a political action's +1 stealth, so more is needed.
    minion(state, "W").attached.push({
      card: { id: "x", name: "x" }, locked: false, usedThisPhase: false, statics: { intercept: 1 }, tags: [],
    });
    const engine = new VtesEngine(state, testRegistry);
    drive(
      engine, state,
      [["Alice", `act:${ARBORETUM}:ar:vote:O`], ["Bob", "block:W"], ["Alice", `ability:${OSRIC}:O:ar`], ["Alice", "vote:caller:for"]],
      () => state.eventLog.some((e) => e.type === "ReferendumResolved") && !state.frames.some((f) => f.kind === "action"),
    );
    expect(state.eventLog.filter((e) => e.type === "ReferendumResolved").map((e) => e.passed)).toEqual([true]);
    expect(state.eventLog.filter((e) => e.type === "PermanentBurned").map((e) => e.cardId)).toEqual(["ar"]);
  });

  it("NEGATIVE SPACE: not when another of Alice's vampires is acting", () => {
    const { engine, seen } = bleed(false);
    expect(ids(engine).some((x) => x.startsWith(`ability:${OSRIC}:`))).toBe(false);
    expect(seen.some((s) => s.ids.some((id) => id.startsWith(`ability:${OSRIC}:`)))).toBe(false);
  });
});

describe("Lutz von Hohenzollern (200890)", () => {
  function game(where: "Alice" | "Bob", over: Partial<MinionState> = {}): GameState {
    const state = votingGame();
    const lutz = asVampire(
      makeMinion("LZ", where, { capacity: 11, blood: 5, sect: "camarilla", clan: "Malkavian", ...over }),
      LUTZ,
    );
    seat(state, where).minions.push(lutz);
    return state;
  }
  const burnsOf = (state: GameState, s: string): number[] => {
    const at = state.eventLog.findIndex((e) => e.type === "ReferendumResolved");
    return state.eventLog
      .slice(at + 1)
      .flatMap((e) => (e.type === "PoolBurned" && e.seat === s ? [e.amount] : []));
  };

  it("+2 bleed", () => {
    expect(testRegistry[LUTZ]?.cryptEntry?.().statics.bleed).toBe(2);
  });

  it("after the referendum passes, his prey burns 1 — after the referendum's own burns", () => {
    const state = game("Alice");
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [CALL, ["Alice", "vote:V1:for"]]);
    expect(resolved(state).passed).toBe(true);
    // Anarchist Uprising burns Bob 1 per minion (W, M), then Lutz's 1.
    expect(burnsOf(state, "Bob")).toEqual([2, 1]);
    expect(burnsOf(state, "Carol")).toEqual([1]);
  });

  it("on ANY Methuselah's political action: Bob's Lutz burns Bob's prey, Carol", () => {
    const state = game("Bob");
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [CALL, ["Alice", "vote:V1:for"]]);
    expect(resolved(state).passed).toBe(true);
    expect(burnsOf(state, "Carol")).toEqual([1, 1]);
    expect(burnsOf(state, "Alice")).toEqual([1]);
  });

  it("NEGATIVE SPACE: silent in torpor", () => {
    const state = game("Alice", { inTorpor: true });
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [CALL, ["Alice", "vote:V1:for"]]);
    expect(resolved(state).passed).toBe(true);
    expect(burnsOf(state, "Bob")).toEqual([2]);
  });

  it("NEGATIVE SPACE: silent when the referendum fails", () => {
    const state = game("Alice");
    const engine = new VtesEngine(state, testRegistry);
    drive(engine, state, [CALL, ["Bob", "vote:W:against"]]);
    expect(resolved(state).passed).toBe(false);
    expect(burnsOf(state, "Bob")).toEqual([]);
  });
});
