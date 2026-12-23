/**
 * Bundle D, wave D5 — handling equipment
 * (docs/brujah-camarilla-design.md §10): Herbert Westin, G4 (200591), Nod
 * (101295), Phased Motion Detector (101398) and Illegal Search and Seizure
 * (100951).
 *
 * In every fixture it is Alice's turn; her prey is Bob, Bob's is Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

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
function holds(state: GameState, minion: string, card: string): boolean {
  return must(state, minion).attached.some((p) => p.card.id === card);
}

/** A card in play on `minion`, with the statics and tags its handler declares. */
function attach(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler for ${name}`);
  const p: PermanentInPlay = {
    card: { id, name },
    controller: must(state, minion).controller,
    locked: false,
    usedThisPhase: false,
    statics: h.permanentStatics ?? {},
    tags: h.permanentTags ?? [],
  };
  must(state, minion).attached.push(p);
  return p;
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

function masterPhase(state: GameState): void {
  const tf = state.frames.find((f) => f.kind === "turn");
  if (tf?.kind === "turn") Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
}

// ---------------------------------------------------------------------------
// Herbert Westin (G4)
// ---------------------------------------------------------------------------

describe("Herbert Westin (G4) (200591) — a draw after a successful equip action", () => {
  const DRAW = "choice:Herbert Westin (G4):V1:drawAfterAction:yes";

  function game(opts: { herbert?: boolean; library?: number } = {}) {
    const state = threeSeatGame();
    const v1 = must(state, "V1");
    if (opts.herbert !== false) asVampire(v1, "Herbert Westin (G4)");
    const alice = seat(state, "Alice");
    alice.hand.push({ id: "lap", name: "Laptop Computer" });
    for (let i = 0; i < (opts.library ?? 3); i++) alice.library.push({ id: `lib${i}`, name: "Conditioning" });
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  /** Run one action to its end, preferring pass; report whether Herbert's
   *  draw was ever offered, and stop there if it was. */
  function act(engine: VtesEngine, state: GameState, first: string): boolean {
    runTrace(engine, [["Alice", first]]);
    for (let i = 0; i < 200; i++) {
      if (ids(engine).includes(DRAW)) return true;
      if (!state.frames.some((f) => f.kind !== "turn")) return false;
      const dp = engine.decision();
      if (!dp) return false;
      const o = dp.options.map((x) => x.id);
      runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o[0]!]]);
    }
    throw new Error("the action never ended");
  }

  function equipId(engine: VtesEngine): string {
    const id = ids(engine).find((o) => o.startsWith("play:Laptop Computer") && o.includes(":V1:"));
    if (!id) throw new Error("no equip option");
    return id;
  }

  it("offers the draw after his equip action succeeds, and the draw comes from the library", () => {
    const { state, engine } = game();
    expect(act(engine, state, equipId(engine))).toBe(true);
    expect(holds(state, "V1", "lap")).toBe(true);
    const before = seat(state, "Alice").library.length;
    runTrace(engine, [["Alice", DRAW]]);
    expect(seat(state, "Alice").library.length).toBe(before - 1);
  });

  it("declining keeps the library as it was", () => {
    const { state, engine } = game();
    act(engine, state, equipId(engine));
    const before = seat(state, "Alice").library.length;
    runTrace(engine, [["Alice", "pass"]]);
    expect(seat(state, "Alice").library.length).toBe(before);
  });

  it("NEGATIVE SPACE: no offer after a bleed, for a vampire without his card, or from an empty library", () => {
    const bleed = game();
    expect(act(bleed.engine, bleed.state, "bleed:V1")).toBe(false);
    const other = game({ herbert: false });
    expect(act(other.engine, other.state, equipId(other.engine))).toBe(false);
    const empty = game({ library: 0 });
    expect(act(empty.engine, empty.state, equipId(empty.engine))).toBe(false);
    expect(holds(empty.state, "V1", "lap")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Phased Motion Detector
// ---------------------------------------------------------------------------

describe("Phased Motion Detector (101398) — intercept from a modifier", () => {
  const SOURCE = "Phased Motion Detector:pmd";

  function game(card: string, detector = true) {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { disciplines: { obf: "basic", dom: "basic" } });
    seat(state, "Alice").hand = [{ id: "mod", name: card }];
    if (detector) attach(state, "W", "pmd", "Phased Motion Detector");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, () => ids(engine).some((o) => o.startsWith(`play:${card}`)));
    const play = ids(engine).find((o) => o.startsWith(`play:${card}`))!;
    runTrace(engine, [["Alice", play]]);
    return { state, engine };
  }
  const grants = (state: GameState) =>
    state.eventLog.filter((e) => e.type === "InterceptModified" && e.source === SOURCE);

  it("an Obfuscate modifier gives the bearer +1 intercept before it blocks", () => {
    const { state } = game("Old Friends");
    const g = grants(state);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ minion: "W", delta: 1 });
  });

  it("only once each action [ANK 20230116]", () => {
    const { state, engine } = game("Old Friends");
    const h = testRegistry["Phased Motion Detector"]!;
    const entry = must(state, "W").attached.find((p) => p.card.id === "pmd")!;
    h.onCardPlayed!(
      entry,
      { seat: "Bob", minion: "W" },
      { cardId: "x", name: "Cloak the Gathering", seat: "Alice", tags: [], mode: "basic", minion: "V1" },
      engine,
    );
    expect(grants(state)).toHaveLength(1);
  });

  it("NEGATIVE SPACE: a Dominate modifier, or no Detector, gives nothing", () => {
    expect(grants(game("Conditioning").state)).toHaveLength(0);
    expect(game("Old Friends", false).state.eventLog.some((e) => e.type === "InterceptModified")).toBe(false);
  });

  it("a minion can have only one", () => {
    expect(testRegistry["Phased Motion Detector"]?.exclusiveKey).toBe("Phased Motion Detector");
  });
});

// ---------------------------------------------------------------------------
// Illegal Search and Seizure
// ---------------------------------------------------------------------------

describe("Illegal Search and Seizure (100951) — burn a big weapon", () => {
  const PLAY = "play:Illegal Search and Seizure";

  function game(extra?: (state: GameState) => void) {
    const state = threeSeatGame();
    masterPhase(state);
    seat(state, "Alice").hand = [{ id: "iss", name: "Illegal Search and Seizure" }];
    attach(state, "W", "shotgun", "Combat Shotgun"); // 3 pool
    attach(state, "N", "flame", "Flamethrower"); // aggravated
    attach(state, "V1", "mark", "Mark V"); // 4 damage
    attach(state, "M", "magnum", ".44 Magnum"); // 2 pool, 2 damage
    attach(state, "M", "saw", "Chainsaw"); // 2 pool, exactly 3 damage
    attach(state, "W", "lap", "Laptop Computer"); // not a weapon
    extra?.(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const offered = (engine: VtesEngine) =>
    ids(engine)
      .filter((o) => o.startsWith(PLAY))
      .map((o) => o.split(":").slice(-2, -1)[0]);

  it("offers any Methuselah's weapon over 2 pool, aggravated, or over 3 damage, and nothing else", () => {
    const { engine } = game();
    expect(offered(engine).sort()).toEqual(["flame", "mark", "shotgun"]);
  });

  it("burns the weapon, and its bearer takes 1 damage", () => {
    const { state, engine } = game();
    const blood = must(state, "W").blood;
    runTrace(engine, [["Alice", ids(engine).find((o) => o.startsWith(PLAY) && o.includes(":shotgun:"))!]]);
    drive(engine, () => !holds(state, "W", "shotgun"));
    expect(must(state, "W").blood).toBe(blood - 1);
    expect(holds(state, "W", "lap")).toBe(true);
  });

  it("counts a standing cost modifier: Centralized Background Check makes the .44 Magnum cost 3", () => {
    const { engine } = game((state) =>
      seat(state, "Bob").permanents.push({
        card: { id: "cbc", name: "Centralized Background Check" },
        controller: "Bob",
        locked: false,
        usedThisPhase: false,
        statics: testRegistry["Centralized Background Check"]!.permanentStatics ?? {},
        tags: testRegistry["Centralized Background Check"]!.permanentTags ?? [],
      }),
    );
    expect(offered(engine)).toContain("magnum");
    expect(offered(engine)).toContain("saw");
  });

  it("NEGATIVE SPACE: no qualifying weapon, no play", () => {
    const state = threeSeatGame();
    masterPhase(state);
    seat(state, "Alice").hand = [{ id: "iss", name: "Illegal Search and Seizure" }];
    attach(state, "M", "magnum", ".44 Magnum");
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((o) => o.startsWith(PLAY))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Nod
// ---------------------------------------------------------------------------

describe("Nod (101295) — rearrange the equipment on your ready minions", () => {
  const Q = "choice:Nod:nod:rearrangeEquipment:";

  function game(extra?: (state: GameState) => void) {
    const state = threeSeatGame();
    masterPhase(state);
    seat(state, "Alice").hand = [{ id: "nod", name: "Nod" }];
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice"));
    extra?.(state);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", ids(engine).find((o) => o.startsWith("play:Nod"))!]]);
    drive(engine, () => ids(engine).some((o) => o.startsWith(Q)));
    return { state, engine };
  }
  const answers = (engine: VtesEngine) =>
    ids(engine)
      .filter((o) => o.startsWith(Q))
      .map((o) => o.slice(Q.length));

  it("never gives equipment to a minion that can't have any (Bone Shambler)", () => {
    const { engine } = game((s) => {
      attach(s, "V1", "bat", "Baseball Bat");
      seat(s, "Alice").minions.push(makeMinion("Z", "Alice"));
      must(s, "Z").attached.push({
        card: { id: "Z", name: "Bone Shambler" },
        locked: false,
        usedThisPhase: false,
        statics: { cannotBeEquipped: { retainers: true } },
        tags: [],
      });
    });
    expect(answers(engine).sort()).toEqual(["bat:V1", "bat:V2", "done"]);
  });

  it("asks for a destination for each equipment, then moves it all at once", () => {
    const { state, engine } = game((s) => {
      attach(s, "V1", "bat", "Baseball Bat");
      attach(s, "V1", "lap", "Laptop Computer");
    });
    expect(engine.decision()?.seat).toBe("Alice");
    expect(answers(engine).sort()).toEqual(["bat:V1", "bat:V2", "done"]);
    runTrace(engine, [["Alice", `${Q}bat:V2`]]);
    // Nothing has moved yet [ANK 20190717-1].
    expect(holds(state, "V1", "bat")).toBe(true);
    expect(answers(engine).sort()).toEqual(["done", "lap:V1", "lap:V2"]);
    runTrace(engine, [["Alice", `${Q}lap:V1`]]);
    expect(holds(state, "V2", "bat")).toBe(true);
    expect(holds(state, "V1", "lap")).toBe(true);
  });

  it("goes clockwise from the player, and passes over a Methuselah with one ready minion", () => {
    const { state, engine } = game((s) => {
      attach(s, "V1", "bat", "Baseball Bat");
      attach(s, "W", "lap", "Laptop Computer");
      attach(s, "N", "magnum", ".44 Magnum"); // Carol has only N
    });
    runTrace(engine, [["Alice", `${Q}done`]]);
    expect(engine.decision()?.seat).toBe("Bob");
    expect(answers(engine).sort()).toEqual(["done", "lap:M", "lap:W"]);
    runTrace(engine, [["Bob", `${Q}lap:M`]]);
    expect(holds(state, "M", "lap")).toBe(true);
    expect(answers(engine)).toEqual([]);
    expect(holds(state, "N", "magnum")).toBe(true);
  });

  it("keeps 'only one per minion' on the finished board: a swap is offered, a pile-up is not", () => {
    const { state, engine } = game((s) => {
      attach(s, "V1", "lapA", "Laptop Computer");
      attach(s, "V2", "lapB", "Laptop Computer");
    });
    // A to V2 can still finish legally, by sending B to V1.
    expect(answers(engine).sort()).toEqual(["done", "lapA:V1", "lapA:V2"]);
    runTrace(engine, [["Alice", `${Q}lapA:V2`]]);
    // Now B must leave V2, and stopping here would leave two on V2.
    expect(answers(engine)).toEqual(["lapB:V1"]);
    runTrace(engine, [["Alice", `${Q}lapB:V1`]]);
    expect(holds(state, "V2", "lapA")).toBe(true);
    expect(holds(state, "V1", "lapB")).toBe(true);
  });

  it("NEGATIVE SPACE: equipment on a minion in torpor stays, and one in torpor is no destination", () => {
    const { engine } = game((s) => {
      s.seats[0]!.minions.push(makeMinion("V3", "Alice", { inTorpor: true }));
      attach(s, "V1", "bat", "Baseball Bat");
      attach(s, "V3", "lap", "Laptop Computer");
    });
    expect(answers(engine).sort()).toEqual(["bat:V1", "bat:V2", "done"]);
    runTrace(engine, [["Alice", `${Q}done`]]);
    expect(answers(engine).some((a) => a.startsWith("lap"))).toBe(false);
  });
});
