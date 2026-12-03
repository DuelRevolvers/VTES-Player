/**
 * Bundle B, wave 131 — torpor, blood and control
 * (docs/tremere-antitribu-design.md §9): Recure of the Homeland (101571),
 * Rapid Healing (101543), Regeneration (101585), Frondator (200485),
 * Terrell Harding (201356), Ayelea (200152) and Bryan Van Duesen (200225).
 *
 * In every fixture it is Alice's turn; her prey is Bob, her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState | undefined {
  return state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
}

function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}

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

/** A seat-level card in play, with the statics its handler declares. */
function entry(id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  return {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
  };
}

/** +1 intercept, enough to block a +1 stealth action. */
function interceptor(m: MinionState): MinionState {
  m.attached.push({
    card: { id: `${m.id}-eyes`, name: "Test Eyes" },
    locked: false,
    usedThisPhase: false,
    statics: { intercept: 1 },
    tags: [],
  });
  return m;
}

function ids(engine: VtesEngine): string[] {
  return (engine.decision()?.options ?? []).map((o) => o.id);
}

/** Which minions are offered a play of `card`. */
function playersOf(engine: VtesEngine, card: string): string[] {
  return (engine.decision()?.options ?? [])
    .filter((o) => o.id.startsWith(`play:${card}:`))
    .map((o) => (o.kind === "playCard" ? (o.minion ?? "") : ""))
    .sort();
}

/** One "do nothing" decision. */
function step(engine: VtesEngine): boolean {
  const dp = engine.decision();
  if (!dp) return false;
  const pick =
    dp.options.find((o) => o.id === "pass") ??
    dp.options.find((o) => o.id === "end") ??
    dp.options[0]!;
  runTrace(engine, [[dp.seat, pick.id]]);
  return true;
}

/** Steps until `seat` is offered an option starting with `prefix`; takes it. */
function take(engine: VtesEngine, s: string, prefix: string, limit = 80): void {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) break;
    const hit = dp.seat === s ? dp.options.find((o) => o.id.startsWith(prefix)) : undefined;
    if (hit) {
      runTrace(engine, [[s, hit.id]]);
      return;
    }
    step(engine);
  }
  throw new Error(`${s} was never offered ${prefix}`);
}

const busy = (state: GameState): boolean =>
  state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay");

/** Passes until the action is over. Reports whether a combat ever opened. */
function settle(engine: VtesEngine, state: GameState): { combat: boolean } {
  let combat = false;
  for (let i = 0; i < 80 && busy(state); i++) {
    if (state.frames.some((f) => f.kind === "combat")) combat = true;
    step(engine);
  }
  return { combat };
}

/** Steps until the action frame exists (the card has been announced). */
function untilAnnounced(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 20 && !state.frames.some((f) => f.kind === "action"); i++) step(engine);
  if (!state.frames.some((f) => f.kind === "action")) throw new Error("never announced");
}

/** Steps until `seat` is offered an option starting with `prefix`, without
 *  taking it. Reports whether a combat opened on the way. */
function offered(
  engine: VtesEngine,
  state: GameState,
  s: string,
  prefix: string,
): { offered: boolean; combat: boolean } {
  let combat = false;
  for (let i = 0; i < 80; i++) {
    if (state.frames.some((f) => f.kind === "combat")) combat = true;
    const dp = engine.decision();
    if (!dp) break;
    if (dp.seat === s && dp.options.some((o) => o.id.startsWith(prefix))) {
      return { offered: true, combat };
    }
    if (!busy(state) && !state.frames.some((f) => f.kind === "diablerieOffer")) break;
    step(engine);
  }
  return { offered: false, combat };
}

function burnedFrom(state: GameState, minion: string): number {
  return state.eventLog.reduce(
    (n, e) => (e.type === "BloodBurned" && e.minion === minion ? n + e.amount : n),
    0,
  );
}

const TA = "Tremere antitribu";

/** Alice's V1: a Tremere antitribu in torpor, with Recure in hand. */
function recureGame(over: Partial<MinionState> = {}): GameState {
  const state = threeSeatGame();
  Object.assign(find(state, "V1")!, { clan: TA, inTorpor: true, blood: 1, ...over });
  seat(state, "Alice").hand = [{ id: "r1", name: "Recure of the Homeland" }];
  return state;
}

// ---------------------------------------------------------------------------

describe("Recure of the Homeland (101571) — an action by a vampire in torpor", () => {
  it("is offered to a torpid Tremere antitribu, locked or not; not to a ready one, another clan or a hostage", () => {
    const state = recureGame({ locked: true });
    const alice = seat(state, "Alice");
    alice.minions.push(
      makeMinion("V2", "Alice", { clan: TA, inTorpor: true }),
      makeMinion("V3", "Alice", { clan: TA }),
      makeMinion("V4", "Alice", { clan: "Ventrue", inTorpor: true }),
      makeMinion("V5", "Alice", { clan: TA, inTorpor: true, counters: { hostage: 1 } }),
    );
    const engine = new VtesEngine(state, testRegistry);
    expect(playersOf(engine, "Recure of the Homeland")).toEqual(["V1", "V2"]);
  });

  it("succeeds: he leaves torpor, pays no blood and stays locked", () => {
    const state = recureGame({ locked: true });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Recure of the Homeland:"]]);
    const { combat } = settle(engine, state);
    const v1 = find(state, "V1")!;
    expect(combat).toBe(false);
    expect(v1.inTorpor).toBe(false);
    expect(v1.blood).toBe(1);
    expect(v1.locked).toBe(true);
    expect(burnedFrom(state, "V1")).toBe(0);
    // Not a "leave torpor" action: no ruling says so (owner ruling, §9.5).
    const ann = state.eventLog.find((e) => e.type === "ActionAnnounced");
    expect(ann?.type === "ActionAnnounced" ? (ann.cardTags ?? []) : ["?"]).not.toContain("leaveTorpor");
  });

  it("blocked by a vampire: no combat, and the blocker's controller may diablerize the actor", () => {
    const state = recureGame();
    interceptor(find(state, "M")!);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Recure of the Homeland:"]]);
    take(engine, "Bob", "block:M");
    const r = offered(engine, state, "Bob", "diablerize:offer:M:V1");
    expect(r).toEqual({ offered: true, combat: false });
  });

  it("blocked by an ally: no combat, no diablerie offer, and he stays in torpor", () => {
    const state = recureGame();
    const ally = interceptor(makeAlly("A1", "Bob", 2));
    seat(state, "Bob").minions.push(ally);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Recure of the Homeland:"]]);
    take(engine, "Bob", "block:A1");
    const r = offered(engine, state, "Bob", "diablerize:offer");
    expect(r.offered).toBe(false);
    const { combat } = settle(engine, state);
    expect(r.combat || combat).toBe(false);
    expect(find(state, "V1")!.inTorpor).toBe(true);
  });

  it("fizzles if he has left torpor by resolution [ANK 20220218]", () => {
    const state = recureGame();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Recure of the Homeland:"]]);
    untilAnnounced(engine, state);
    find(state, "V1")!.inTorpor = false;
    settle(engine, state);
    expect(state.eventLog.some((e) => e.type === "LeftTorpor")).toBe(false);
    // A fizzle is a SUCCESS with nothing done, not a failure.
    expect(
      state.eventLog.some((e) => e.type === "ActionResolved" && e.success),
    ).toBe(true);
  });

  describe("with Torpid Blood (+1 blood for an action by a vampire in torpor)", () => {
    it("pays 1 blood on success, at resolution", () => {
      const state = recureGame();
      seat(state, "Bob").permanents.push(entry("tb", "Torpid Blood"));
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "play:Recure of the Homeland:"]]);
      untilAnnounced(engine, state);
      // Not at announcement (p. 27: the cost is paid only on success).
      expect(burnedFrom(state, "V1")).toBe(0);
      settle(engine, state);
      expect(find(state, "V1")!.inTorpor).toBe(false);
      expect(find(state, "V1")!.blood).toBe(0);
    });

    it("pays nothing when blocked", () => {
      const state = recureGame();
      seat(state, "Bob").permanents.push(entry("tb", "Torpid Blood"));
      seat(state, "Bob").minions.push(interceptor(makeAlly("A1", "Bob", 2)));
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "play:Recure of the Homeland:"]]);
      take(engine, "Bob", "block:A1");
      settle(engine, state);
      expect(find(state, "V1")!.blood).toBe(1);
    });

    it("is not offered to a vampire who cannot pay it", () => {
      const state = recureGame({ blood: 0 });
      seat(state, "Bob").permanents.push(entry("tb", "Torpid Blood"));
      const engine = new VtesEngine(state, testRegistry);
      expect(playersOf(engine, "Recure of the Homeland")).toEqual([]);
      // …and the leave-torpor default still asks for its 2 + 1.
      expect(ids(engine)).not.toContain("leave:V1");
    });
  });
});

describe("Rapid Healing (101543) and Regeneration (101585)", () => {
  function fortitude(name: string, level: "basic" | "superior", over: Partial<MinionState> = {}): GameState {
    const state = threeSeatGame();
    Object.assign(find(state, "V1")!, {
      inTorpor: true,
      blood: 1,
      disciplines: { for: level },
      ...over,
    });
    seat(state, "Alice").hand = [{ id: "h1", name }];
    return state;
  }

  it("neither is usable by a LOCKED vampire in torpor (Recure prints that, they do not)", () => {
    for (const name of ["Rapid Healing", "Regeneration"]) {
      const unlocked = new VtesEngine(fortitude(name, "basic"), testRegistry);
      expect(playersOf(unlocked, name)).toEqual(["V1"]);
      const locked = new VtesEngine(fortitude(name, "basic", { locked: true }), testRegistry);
      expect(playersOf(locked, name)).toEqual([]);
      const ready = new VtesEngine(fortitude(name, "basic", { inTorpor: false }), testRegistry);
      expect(playersOf(ready, name)).toEqual([]);
    }
  });

  it("Rapid Healing at superior: he leaves torpor and gains 1 blood; it is a 'leave torpor' action", () => {
    const state = fortitude("Rapid Healing", "superior");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Rapid Healing:superior"]]);
    settle(engine, state);
    const v1 = find(state, "V1")!;
    expect(v1.inTorpor).toBe(false);
    expect(v1.blood).toBe(2);
    const ann = state.eventLog.find((e) => e.type === "ActionAnnounced");
    expect(ann?.type === "ActionAnnounced" ? ann.cardTags : undefined).toContain("leaveTorpor");
  });

  it("Rapid Healing at basic leaves torpor with no blood gained", () => {
    const state = fortitude("Rapid Healing", "basic");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Rapid Healing:basic"]]);
    settle(engine, state);
    expect(find(state, "V1")!.inTorpor).toBe(false);
    expect(find(state, "V1")!.blood).toBe(1);
  });

  it("Regeneration at superior: he gains 5, capped at capacity, and STAYS in torpor", () => {
    const state = fortitude("Regeneration", "superior");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Regeneration:superior"]]);
    settle(engine, state);
    const v1 = find(state, "V1")!;
    expect(v1.inTorpor).toBe(true);
    expect(v1.blood).toBe(5); // 1 + 5, capacity 5; the excess drains (p. 8)
  });

  it("Regeneration at basic gains 4", () => {
    const state = fortitude("Regeneration", "basic", { capacity: 9 });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Regeneration:basic"]]);
    settle(engine, state);
    expect(find(state, "V1")!.blood).toBe(5);
  });

  it("a Regeneration that fizzles gains nothing and still pays Torpid Blood's tax", () => {
    const state = fortitude("Regeneration", "basic");
    seat(state, "Bob").permanents.push(entry("tb", "Torpid Blood"));
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Regeneration:basic"]]);
    untilAnnounced(engine, state);
    find(state, "V1")!.inTorpor = false;
    settle(engine, state);
    expect(find(state, "V1")!.blood).toBe(0);
  });
});

describe("Frondator (200485) — rescuing costs him 1 fewer blood", () => {
  function rescueGame(name: string, blood: number): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    const v1 = asVampire(find(state, "V1")!, name);
    v1.blood = blood;
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { inTorpor: true, blood: 2 }));
    return { state, engine: new VtesEngine(state, testRegistry) };
  }
  const rescues = (engine: VtesEngine) => ids(engine).filter((id) => id.startsWith("rescue:V1:V2:")).sort();

  it("offers only the splits that add up to 1 [PIB 20110918]", () => {
    // The rescued vampire paying 2 (split 0) would overpay a cost of 1.
    expect(rescues(rescueGame("Frondator (G4)", 1).engine)).toEqual(["rescue:V1:V2:1", "rescue:V1:V2:2"]);
    // Doc Martina has the same clause and the same fix.
    expect(rescues(rescueGame("Doc Martina (G7)", 1).engine)).toEqual(["rescue:V1:V2:1", "rescue:V1:V2:2"]);
  });

  it("the rescued vampire can pay the whole 1", () => {
    const { state, engine } = rescueGame("Frondator (G4)", 1);
    runTrace(engine, [["Alice", "rescue:V1:V2:1"]]);
    settle(engine, state);
    expect(find(state, "V2")!.inTorpor).toBe(false);
    expect(find(state, "V2")!.blood).toBe(1);
    expect(find(state, "V1")!.blood).toBe(1);
  });

  it("…or Frondator can", () => {
    const { state, engine } = rescueGame("Frondator (G4)", 1);
    runTrace(engine, [["Alice", "rescue:V1:V2:2"]]);
    settle(engine, state);
    expect(find(state, "V2")!.blood).toBe(2);
    expect(find(state, "V1")!.blood).toBe(0);
  });

  it("a vampire without the discount still has all three splits", () => {
    const state = threeSeatGame();
    find(state, "V1")!.blood = 2;
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { inTorpor: true, blood: 2 }));
    expect(rescues(new VtesEngine(state, testRegistry))).toEqual([
      "rescue:V1:V2:0",
      "rescue:V1:V2:1",
      "rescue:V1:V2:2",
    ]);
  });
});

describe("Terrell Harding (201356) — steal 1 blood from a younger vampire", () => {
  const TERRELL = "Terrell Harding (G3)";
  const PREFIX = `act:${TERRELL}:V1:granted:V1:blood:`;

  function terrellGame(): GameState {
    const state = threeSeatGame();
    Object.assign(asVampire(find(state, "V1")!, TERRELL), { capacity: 7, blood: 3 });
    Object.assign(find(state, "W")!, { capacity: 5, blood: 3 });
    Object.assign(find(state, "M")!, { capacity: 7, blood: 3 });
    Object.assign(find(state, "N")!, { capacity: 4, blood: 2, inTorpor: true });
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 3, blood: 2 }));
    return state;
  }

  it("is offered against another Methuselah's younger vampires, in torpor too; never equal, older or his own", () => {
    const engine = new VtesEngine(terrellGame(), testRegistry);
    const targets = ids(engine)
      .filter((id) => id.startsWith(PREFIX))
      .map((id) => id.slice(PREFIX.length))
      .sort();
    expect(targets).toEqual(["N", "W"]);
  });

  it("steals 1 from a vampire in torpor", () => {
    const state = terrellGame();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${PREFIX}N`]]);
    settle(engine, state);
    expect(find(state, "N")!.blood).toBe(1);
    expect(find(state, "V1")!.blood).toBe(4);
  });

  it("at capacity, the stolen blood drains to the bank (p. 8)", () => {
    const state = terrellGame();
    find(state, "V1")!.blood = 7;
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${PREFIX}W`]]);
    settle(engine, state);
    expect(find(state, "W")!.blood).toBe(2);
    expect(find(state, "V1")!.blood).toBe(7);
  });

  it("fizzles if the target is no longer younger at resolution", () => {
    const state = terrellGame();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${PREFIX}W`]]);
    untilAnnounced(engine, state);
    find(state, "W")!.capacity = 7;
    settle(engine, state);
    expect(find(state, "W")!.blood).toBe(3);
  });
});

describe("Ayelea, The Manipulator (200152) — borrow a Tremere antitribu", () => {
  const AYELEA = "Ayelea, The Manipulator (G2)";
  const PREFIX = `act:${AYELEA}:V1:granted:V1:control:`;

  function ayeleaGame(): GameState {
    const state = threeSeatGame();
    Object.assign(asVampire(find(state, "V1")!, AYELEA), { clan: TA, capacity: 10, blood: 4 });
    Object.assign(find(state, "W")!, { clan: TA, inTorpor: true });
    Object.assign(find(state, "M")!, { clan: "Ventrue" });
    Object.assign(find(state, "N")!, { clan: TA, blood: 3 });
    seat(state, "Alice").minions.push(makeMinion("V2", "Alice", { clan: TA }));
    return state;
  }

  function turnSeat(state: GameState): string | undefined {
    const tf = state.frames.find((f) => f.kind === "turn");
    return tf?.kind === "turn" ? tf.seat : undefined;
  }

  /** Steps until it is `s`'s turn `times` turns from now. */
  function advanceTo(engine: VtesEngine, state: GameState, s: string): void {
    const from = turnSeat(state);
    let left = from === s ? 2 : 1;
    let prev = from;
    for (let i = 0; i < 400; i++) {
      const cur = turnSeat(state);
      if (cur !== prev) {
        prev = cur;
        if (cur === s && --left === 0) return;
      }
      if (!step(engine)) break;
    }
    throw new Error(`never reached ${s}'s turn`);
  }

  it("is offered for another Methuselah's Tremere antitribu, in torpor too; never another clan or her own", () => {
    const engine = new VtesEngine(ayeleaGame(), testRegistry);
    const targets = ids(engine)
      .filter((id) => id.startsWith(PREFIX))
      .map((id) => id.slice(PREFIX.length))
      .sort();
    expect(targets).toEqual(["N", "W"]);
  });

  it("the vampire returns at the end of the borrower's NEXT turn, not this one or her next unlock", () => {
    const state = ayeleaGame();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${PREFIX}N`]]);
    settle(engine, state);
    expect(find(state, "N")!.controller).toBe("Alice");
    // Past the end of this turn: still Alice's.
    advanceTo(engine, state, "Bob");
    expect(find(state, "N")!.controller).toBe("Alice");
    // Past Alice's next unlock phase: still Alice's, now an end-of-turn loan.
    advanceTo(engine, state, "Alice");
    for (let i = 0; i < 40; i++) {
      const tf = state.frames.find((f) => f.kind === "turn");
      if (tf?.kind === "turn" && tf.seat === "Alice" && tf.phase !== "unlock") break;
      step(engine);
    }
    expect(find(state, "N")!.controller).toBe("Alice");
    expect(find(state, "N")!.controlRevertsAt).toBeUndefined();
    // The end of that turn gives him back.
    advanceTo(engine, state, "Bob");
    expect(find(state, "N")!.controller).toBe("Carol");
  });
});

describe("Bryan Van Duesen (200225) — +1 bleed", () => {
  it("bleeds for 2", () => {
    const state = threeSeatGame();
    asVampire(find(state, "V1")!, "Bryan Van Duesen (G2)");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    settle(engine, state);
    expect(seat(state, "Bob").pool).toBe(8);
  });
});
