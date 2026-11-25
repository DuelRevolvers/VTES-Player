/**
 * Wave 121 — Keepers of Tradition votes (docs/keepers-of-tradition-design.md §2).
 *
 * Gustav Breidenstein (200550), Esgrima (100662), Honor the Elders (100933),
 * Johannes Castelein (200713), National Guard Support (101266). Every clause
 * is tested in both directions; each crypt ability is the REAL compiled
 * entry (`cryptEntry`).
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay, ReferendumFrame } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { currentStealth } from "../../src/engine/derived.ts";
import { buildHandlerRegistry, cardSpecs } from "../../src/cards/effects/cards.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const handlers = buildHandlerRegistry();

function must(state: GameState, id: string): MinionState {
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
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = handlers[cryptName]?.cryptEntry?.();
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
/** A seat permanent built from the compiled card, aura included (the aura
 *  lives on the spec, the table-referendums precedent). */
function inPlay(state: GameState, seatId: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  const aura = cardSpecs.find((s) => s.name === name)?.permanent?.aura;
  const p: PermanentInPlay = {
    card: { id, name },
    controller: seatId,
    owner: seatId,
    locked: false,
    usedThisPhase: false,
    statics: h?.permanentStatics ?? {},
    tags: h?.permanentTags ?? [],
    ...(aura ? { aura } : {}),
  };
  seat(state, seatId).permanents.push(p);
  return p;
}
const referendum = (s: GameState): ReferendumFrame | undefined => {
  const f = s.frames.find((x) => x.kind === "referendum");
  return f?.kind === "referendum" ? f : undefined;
};
const polling = (s: GameState) => referendum(s)?.step === "polling";
/** Drive the game until `until` holds; `pick` may answer, else pass, then
 *  end, then the first option. */
function walk(
  engine: VtesEngine,
  until: () => boolean,
  pick: (seat: string, options: string[]) => string | undefined = () => undefined,
  limit = 300,
): void {
  for (let i = 0; i < limit; i++) {
    if (until()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("game ended before the condition held");
    const o = dp.options.map((x) => x.id);
    const id = pick(dp.seat, o) ?? o.find((x) => x === "pass") ?? o.find((x) => x === "end") ?? o[0]!;
    runTrace(engine, [[dp.seat, id]]);
  }
  throw new Error("condition never held");
}
/** Every option offered until the stack is back to the turn. `prefer`
 *  answers first; otherwise pass, then end. Nobody votes unless told to. */
function allOffered(
  engine: VtesEngine,
  state: GameState,
  prefer: (seat: string, options: string[]) => string | undefined = () => undefined,
  limit = 200,
): string[] {
  const seen: string[] = [];
  for (let i = 0; i < limit; i++) {
    if (state.frames.every((f) => f.kind === "turn")) return seen;
    const dp = engine.decision();
    if (!dp) return seen;
    const o = dp.options.map((x) => x.id);
    seen.push(...o);
    const id =
      prefer(dp.seat, o) ??
      o.find((x) => x === "pass") ??
      o.find((x) => x === "end") ??
      o.find((x) => x.startsWith("terms:")) ??
      o.find((x) => x.startsWith("choice:"));
    if (!id) return seen;
    engine.choose(id);
  }
  return seen;
}
const first = (o: string[], prefix: string) => o.find((x) => x.startsWith(prefix));

/** Alice's V1, a prince, plays Honor the Elders from hand. */
function honorGame(tweak: (s: GameState) => void = () => {}) {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { title: "prince", sect: "camarilla" });
  seat(state, "Alice").hand.push({ id: "he", name: "Honor the Elders" });
  tweak(state);
  const engine = new VtesEngine(state, testRegistry);
  const play = first(ids(engine), "play:Honor the Elders:");
  if (!play) throw new Error("Honor the Elders not offered");
  runTrace(engine, [["Alice", play]]);
  return { state, engine };
}

// ---------------------------------------------------------------------------
// The cards are admitted
// ---------------------------------------------------------------------------

describe("wave 121 cards are in the registry", () => {
  it("all five have a handler", () => {
    for (const n of [
      "Gustav Breidenstein (G4)",
      "Johannes Castelein (G4)",
      "Esgrima",
      "Honor the Elders",
      "National Guard Support",
    ]) {
      expect(handlers[n], n).toBeDefined();
    }
  });
});

// ---------------------------------------------------------------------------
// Honor the Elders
// ---------------------------------------------------------------------------

describe("Honor the Elders — capacity 8+ vampires gain 1 blood", () => {
  function run() {
    return honorGame((s) => {
      Object.assign(must(s, "V1"), { capacity: 8, blood: 2 });
      Object.assign(must(s, "M"), { capacity: 9, blood: 2 }); // Bob's
      Object.assign(must(s, "N"), { capacity: 7, blood: 2 }); // Carol's: too small
      Object.assign(must(s, "W"), { capacity: 8, blood: 1, inTorpor: true }); // not ready
      seat(s, "Carol").minions.push(makeMinion("FULL", "Carol", { capacity: 8, blood: 8 }));
      seat(s, "Carol").uncontrolled.push(
        { card: makeMinion("U8", "Carol", { capacity: 8, blood: 0 }), counters: 0 },
        { card: makeMinion("U5", "Carol", { capacity: 5, blood: 0 }), counters: 0 },
      );
      seat(s, "Bob").uncontrolled.push({ card: makeMinion("U11", "Bob", { capacity: 11 }), counters: 3 });
    });
  }
  it("on a pass: every seat's ready 8+ vampire and every uncontrolled 8+ vampire", () => {
    const { state, engine } = run();
    allOffered(engine, state, (_s, o) => o.find((x) => x === "vote:V1:for"));
    expect(must(state, "V1").blood).toBe(3);
    expect(must(state, "M").blood).toBe(3);
    const u = (s: string, id: string) => seat(state, s).uncontrolled.find((x) => x.card.id === id)!;
    expect(u("Carol", "U8").counters).toBe(1);
    expect(u("Bob", "U11").counters).toBe(4);
  });
  it("NEGATIVE SPACE: capacity 7, torpor, a full vampire and an uncontrolled 5 gain nothing", () => {
    const { state, engine } = run();
    allOffered(engine, state, (_s, o) => o.find((x) => x === "vote:V1:for"));
    expect(must(state, "N").blood).toBe(2);
    expect(must(state, "W").blood).toBe(1);
    expect(must(state, "FULL").blood).toBe(8);
    expect(seat(state, "Carol").uncontrolled.find((x) => x.card.id === "U5")!.counters).toBe(0);
  });
  it("NEGATIVE SPACE: a failed referendum gives nothing", () => {
    const { state, engine } = run();
    allOffered(engine, state); // nobody votes: a tie fails (p. 28)
    expect(must(state, "V1").blood).toBe(2);
    expect(must(state, "M").blood).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Gustav Breidenstein
// ---------------------------------------------------------------------------

describe("Gustav Breidenstein — lock in polling for +5 votes; +1 bleed", () => {
  const USE = "ability:Gustav Breidenstein (G4):M:votes";
  function setup(tweak: (s: GameState) => void = () => {}) {
    return honorGame((s) => {
      asVampire(must(s, "M"), "Gustav Breidenstein (G4)");
      tweak(s);
    });
  }
  it("is offered to Bob in the polling step of someone else's referendum", () => {
    const { state, engine } = setup();
    walk(engine, () => polling(state));
    expect(allOffered(engine, state)).toContain(USE);
  });
  it("locks Gustav and gives HIM five votes, which beat V1's", () => {
    const { state, engine } = setup((s) => Object.assign(must(s, "V1"), { capacity: 8, blood: 2 }));
    let used = false;
    allOffered(engine, state, (who, o) => {
      if (o.includes(USE)) {
        used = true;
        return USE;
      }
      if (who === "Alice") return o.find((x) => x === "vote:V1:for");
      if (who === "Bob") return o.find((x) => x === "vote:M:against");
      return undefined;
    });
    expect(used).toBe(true);
    expect(must(state, "M").locked).toBe(true);
    // A prince's votes lose to five: the referendum failed, nobody gained.
    expect(must(state, "V1").blood).toBe(2);
  });
  it("any referendum: a blood hunt too", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "anarch", capacity: 6, blood: 4 });
    Object.assign(must(state, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    asVampire(must(state, "N"), "Gustav Breidenstein (G4)");
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:W");
    expect(allOffered(engine, state)).toContain("ability:Gustav Breidenstein (G4):N:votes");
  });
  it("NEGATIVE SPACE: not while locked, not in torpor", () => {
    for (const t of [{ locked: true }, { inTorpor: true }]) {
      const { state, engine } = setup((s) => Object.assign(must(s, "M"), t));
      expect(allOffered(engine, state)).not.toContain(USE);
    }
  });
  it("NEGATIVE SPACE: not outside the polling step", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Gustav Breidenstein (G4)");
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((x) => x.startsWith("ability:Gustav"))).toBe(false);
  });
  it("+1 bleed: an unblocked bleed costs Bob 2", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Gustav Breidenstein (G4)");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, () => state.frames.every((f) => f.kind === "turn"));
    expect(seat(state, "Bob").pool).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// Esgrima
// ---------------------------------------------------------------------------

describe("Esgrima — lock for 3 votes to a capacity 7+ vampire; passes to your predator", () => {
  function setup(tweak: (s: GameState) => void = () => {}) {
    return honorGame((s) => {
      inPlay(s, "Alice", "es", "Esgrima");
      Object.assign(must(s, "M"), { capacity: 7, blood: 2 }); // Bob's, untitled
      Object.assign(must(s, "N"), { capacity: 6 }); // Carol's, too small
      tweak(s);
    });
  }
  it("offers any Methuselah's ready vampire above capacity 6, and only those", () => {
    const { state, engine } = setup();
    const seen = allOffered(engine, state).filter((x) => x.startsWith("ability:Esgrima"));
    expect(seen).toContain("ability:Esgrima:es:votes:M");
    expect(seen).not.toContain("ability:Esgrima:es:votes:N");
    // V1 is capacity 5 in the fixture.
    expect(seen).not.toContain("ability:Esgrima:es:votes:V1");
  });
  it("locks Esgrima; the 3 votes are M's, cast by Bob", () => {
    const { state, engine } = setup();
    let bobSaw: string[] = [];
    allOffered(engine, state, (who, o) => {
      if (o.includes("ability:Esgrima:es:votes:M")) return "ability:Esgrima:es:votes:M";
      if (who === "Bob" && o.includes("vote:M:against")) {
        bobSaw = o;
        return "vote:M:against";
      }
      if (who === "Alice") return o.find((x) => x === "vote:V1:for");
      return undefined;
    });
    expect(seat(state, "Alice").permanents.find((p) => p.card.id === "es")!.locked).toBe(true);
    expect(bobSaw).toContain("vote:M:against");
  });
  it("NEGATIVE SPACE: not while locked, not in a blood hunt", () => {
    const locked = setup((s) => { seat(s, "Alice").permanents.find((p) => p.card.id === "es")!.locked = true; });
    expect(allOffered(locked.engine, locked.state).some((x) => x.startsWith("ability:Esgrima"))).toBe(false);
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "anarch", capacity: 7, blood: 4 });
    Object.assign(must(state, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    inPlay(state, "Alice", "es", "Esgrima");
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:W");
    expect(allOffered(engine, state).some((x) => x.startsWith("ability:Esgrima"))).toBe(false);
  });
  it("in YOUR discard phase your predator takes control — not in anyone else's", () => {
    const state = threeSeatGame();
    const p = inPlay(state, "Alice", "es", "Esgrima");
    const engine = new VtesEngine(state, testRegistry);
    handlers["Esgrima"]!.onDiscardPhase!(p, { seat: "Alice", minion: null }, "Bob", engine);
    expect(state.seats.flatMap((s) => s.permanents).find((x) => x.card.id === "es")!.controller ?? "Alice").toBe("Alice");
    handlers["Esgrima"]!.onDiscardPhase!(p, { seat: "Alice", minion: null }, "Alice", engine);
    const now = state.seats.find((s) => s.permanents.some((x) => x.card.id === "es"))!;
    // Alice → Bob → Carol: Alice's predator is Carol.
    expect(now.permanents.find((x) => x.card.id === "es")!.controller ?? now.id).toBe("Carol");
  });
  it("is a trifle and unique: played in the master phase, not with a copy in play", () => {
    const build = (copy: boolean) => {
      const state = threeSeatGame();
      seat(state, "Alice").hand.push({ id: "e2", name: "Esgrima" });
      if (copy) inPlay(state, "Alice", "es", "Esgrima");
      const tf = state.frames[0]!;
      if (tf.kind === "turn") {
        tf.phase = "master";
        tf.masterActionsLeft = 1;
      }
      return ids(new VtesEngine(state, testRegistry)).some((x) => x.startsWith("play:Esgrima"));
    };
    expect(build(false)).toBe(true);
    expect(build(true)).toBe(false);
    expect(handlers["Esgrima"]!.isTrifle).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Johannes Castelein
// ---------------------------------------------------------------------------

describe("Johannes Castelein — whoever cancels his card or referendum burns 2 pool", () => {
  it("his political action card cancelled as played: the canceller burns 2", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Johannes Castelein (G4)").title = "prince";
    seat(state, "Alice").hand.push({ id: "he", name: "Honor the Elders" });
    seat(state, "Bob").hand.push({ id: "di", name: "Direct Intervention" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", first(ids(engine), "play:Honor the Elders:")!]]);
    let canceled = false;
    walk(
      engine,
      () => canceled && state.frames.every((f) => f.kind !== "cardPlay"),
      (who, o) => {
        const di = who === "Bob" ? first(o, "play:Direct Intervention") : undefined;
        if (di) canceled = true;
        return di;
      },
    );
    expect(canceled).toBe(true);
    // 1 for Direct Intervention, 2 for Johannes.
    expect(seat(state, "Bob").pool).toBe(7);
  });
  it("NEGATIVE SPACE: a cancelled non-political card costs the canceller nothing extra", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Johannes Castelein (G4)");
    seat(state, "Bob").hand.push({ id: "di", name: "Direct Intervention" });
    const engine = new VtesEngine(state, testRegistry);
    // Johannes bleeds and plays Conditioning (an action modifier).
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let canceled = false;
    let played = false;
    walk(
      engine,
      () => canceled && state.frames.every((f) => f.kind !== "cardPlay"),
      (who, o) => {
        if (who === "Alice" && !played) {
          const c = first(o, "play:Conditioning:");
          if (c) played = true;
          return c;
        }
        const di = who === "Bob" && played ? first(o, "play:Direct Intervention") : undefined;
        if (di) canceled = true;
        return di;
      },
    );
    expect(played).toBe(true);
    expect(canceled).toBe(true);
    expect(seat(state, "Bob").pool).toBe(9);
  });
  function cancelRef(johannes: boolean) {
    const state = threeSeatGame();
    const v1 = must(state, "V1");
    v1.title = "prince";
    if (johannes) asVampire(v1, "Johannes Castelein (G4)");
    seat(state, "Alice").hand.push({ id: "he", name: "Honor the Elders" });
    seat(state, "Bob").hand.push({ id: "dt", name: "Delaying Tactics" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", first(ids(engine), "play:Honor the Elders:")!]]);
    let played = false;
    allOffered(engine, state, (who, o) => {
      const dt = who === "Bob" && !played ? first(o, "play:Delaying Tactics") : undefined;
      if (dt) played = true;
      return dt;
    });
    expect(played).toBe(true);
    return state;
  }
  it("his referendum cancelled: the canceller burns 2", () => {
    expect(seat(cancelRef(true), "Bob").pool).toBe(8);
  });
  it("NEGATIVE SPACE: anyone else's referendum cancelled costs nothing", () => {
    expect(seat(cancelRef(false), "Bob").pool).toBe(10);
  });
  it("NEGATIVE SPACE: his referendum FAILING costs nobody anything", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Johannes Castelein (G4)").title = "prince";
    seat(state, "Alice").hand.push({ id: "he", name: "Honor the Elders" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", first(ids(engine), "play:Honor the Elders:")!]]);
    allOffered(engine, state, (who, o) => (who === "Alice" ? o.find((x) => x === "vote:V1:against") : undefined));
    expect(state.seats.map((s) => s.pool)).toEqual([10, 10, 10]);
  });
});

// ---------------------------------------------------------------------------
// National Guard Support
// ---------------------------------------------------------------------------

describe("National Guard Support", () => {
  function playable(tweak: (s: GameState) => void): boolean {
    const state = threeSeatGame();
    seat(state, "Alice").hand.push({ id: "ng", name: "National Guard Support" });
    tweak(state);
    return ids(new VtesEngine(state, testRegistry)).some((x) => x.startsWith("play:National Guard Support"));
  }
  it("requires a titled vampire", () => {
    expect(playable((s) => { must(s, "V1").title = "prince"; })).toBe(true);
    expect(playable(() => {})).toBe(false);
  });
  it("NEGATIVE SPACE: not while another copy is in play — anyone's", () => {
    expect(
      playable((s) => {
        must(s, "V1").title = "prince";
        inPlay(s, "Carol", "ng0", "National Guard Support");
      }),
    ).toBe(false);
  });
  it("a passed referendum puts it in play, and it radiates -1 stealth on directed actions", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { title: "prince" });
    seat(state, "Alice").hand.push({ id: "ng", name: "National Guard Support" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", first(ids(engine), "play:National Guard Support:")!]]);
    allOffered(engine, state, (_s, o) => o.find((x) => x === "vote:V1:for"));
    const p = seat(state, "Alice").permanents.find((x) => x.card.id === "ng");
    expect(p).toBeDefined();
    expect(p!.aura?.directedStealth).toBe(-1);
  });
  it("REGRESSION: every political action card put in play by its referendum keeps its aura", () => {
    // refPutInPlay passed no aura until wave 121, so Beyond Reproach and
    // Raising the Portcullis entered play radiating nothing. Their tests
    // built the entry by hand from the spec, which is why none failed.
    for (const name of ["Beyond Reproach", "Raising the Portcullis", "National Guard Support"]) {
      const state = threeSeatGame();
      // Raising the Portcullis requires a Lasombra; the others a title.
      Object.assign(must(state, "V1"), { title: "prince", sect: "camarilla", clan: "Lasombra" });
      seat(state, "Alice").hand.push({ id: "pa", name });
      const engine = new VtesEngine(state, testRegistry);
      const play = first(ids(engine), `play:${name}:`);
      expect(play, name).toBeDefined();
      runTrace(engine, [["Alice", play!]]);
      allOffered(engine, state, (_s, o) => o.find((x) => x === "vote:V1:for"));
      const p = state.seats.flatMap((s) => s.permanents).find((x) => x.card.id === "pa");
      expect(p?.aura, name).toEqual(cardSpecs.find((s) => s.name === name)?.permanent?.aura);
    }
  });
  function stealthOf(action: "bleed" | "hunt", ngs: boolean): number {
    const state = threeSeatGame();
    if (ngs) inPlay(state, "Carol", "ng0", "National Guard Support");
    if (action === "hunt") must(state, "V1").blood = 1;
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", `${action}:V1`]]);
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    return currentStealth(state, af.actionId);
  }
  it("a bleed — any Methuselah's minion, the controller's own included — is 1 easier to block", () => {
    expect(stealthOf("bleed", true)).toBe(stealthOf("bleed", false) - 1);
  });
  it("NEGATIVE SPACE: an undirected hunt is untouched", () => {
    expect(stealthOf("hunt", true)).toBe(stealthOf("hunt", false));
  });
  it("puts a counter on itself in its controller's unlock phase", () => {
    const state = threeSeatGame();
    const p = inPlay(state, "Alice", "ng0", "National Guard Support");
    const engine = new VtesEngine(state, testRegistry);
    handlers["National Guard Support"]!.onControllerUnlock!(p, { seat: "Alice", minion: null }, engine);
    handlers["National Guard Support"]!.onControllerUnlock!(p, { seat: "Alice", minion: null }, engine);
    expect(p.counters).toBe(2);
  });
  function burnReferendum(counters: number, bobAgainst: boolean, prince = true) {
    const state = threeSeatGame();
    const p = inPlay(state, "Carol", "ng0", "National Guard Support");
    p.counters = counters;
    if (prince) must(state, "M").title = "prince";
    const engine = new VtesEngine(state, testRegistry);
    const call = first(ids(engine), "act:National Guard Support:ng0:");
    if (!call) throw new Error("burn referendum not offered");
    runTrace(engine, [["Alice", call]]);
    walk(engine, () => polling(state));
    const rf = referendum(state)!;
    const decided = engine.referendumDecided(rf);
    allOffered(engine, state, (who, o) =>
      who === "Bob" && bobAgainst ? o.find((x) => x === "vote:M:against") : undefined,
    );
    const inPlayNow = state.seats.some((s) => s.permanents.some((x) => x.card.id === "ng0"));
    return { rf, decided, inPlayNow };
  }
  it("any vampire can call a referendum to burn it; each counter is a vote FOR, and it burns", () => {
    const r = burnReferendum(3, false);
    expect(r.rf.unownedVotesFor).toBe(3);
    expect(r.inPlayNow).toBe(false);
  });
  it("the counter votes beat a prince voting against", () => {
    expect(burnReferendum(3, true).inPlayNow).toBe(false);
  });
  it("NEGATIVE SPACE: with no counters and no votes the tie fails, and it stays", () => {
    const r = burnReferendum(0, false);
    expect(r.rf.unownedVotesFor ?? 0).toBe(0);
    expect(r.inPlayNow).toBe(true);
  });
  it("NEGATIVE SPACE: one counter loses to a prince voting against", () => {
    expect(burnReferendum(1, true).inPlayNow).toBe(true);
  });
  it("referendumDecided counts the counter votes: 3 FOR beats the caller's 1 vote either way", () => {
    // Without the shared helper this read undecided: 0 cast, 1 still open.
    expect(burnReferendum(3, false, false).decided).toBe("pass");
  });
  it("NEGATIVE SPACE: with no counters, the caller's open vote leaves it undecided", () => {
    expect(burnReferendum(0, false, false).decided).toBe(null);
  });
});

// 0.11.72: four locations print "during the polling step of a POLITICAL
// ACTION" and were offered in blood hunts. Ventrue Headquarters prints "any
// referendum" and is the control in the same fixture, so a blood hunt that
// offers nothing cannot pass for the wrong reason.
describe("political-action-only vote locations", () => {
  const ONLY = [
    "The Mausoleum, Venice",
    "Elysium: The Palace of Versailles",
    "Oxford University, England",
    "Power Structure",
  ];
  const stock = (s: GameState) => {
    // A titled Camarilla Lasombra qualifies for Versailles AND Power Structure.
    seat(s, "Alice").minions.push(
      makeMinion("L", "Alice", { clan: "Lasombra", sect: "camarilla", title: "prince" }),
    );
    seat(s, "Alice").pool = 10;
    ONLY.forEach((n, i) => inPlay(s, "Alice", `loc${i}`, n));
    inPlay(s, "Alice", "vhq", "Ventrue Headquarters");
  };
  it("are offered in a political action's polling", () => {
    const { state, engine } = honorGame(stock);
    const seen: string[] = [];
    walk(engine, () => polling(state));
    seen.push(...allOffered(engine, state));
    for (const n of [...ONLY, "Ventrue Headquarters"]) {
      expect(seen.some((x) => x.startsWith(`ability:${n}:`)), n).toBe(true);
    }
  });
  it("NEGATIVE SPACE: are not offered in a blood hunt; Ventrue Headquarters is", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "anarch", capacity: 6, blood: 4 });
    Object.assign(must(state, "W"), { inTorpor: true, blood: 1, capacity: 3 });
    stock(state);
    const engine = new VtesEngine(state, testRegistry);
    engine.choose("diablerize:V1:W");
    const seen = allOffered(engine, state);
    expect(seen.some((x) => x.startsWith("ability:Ventrue Headquarters:"))).toBe(true);
    for (const n of ONLY) expect(seen.some((x) => x.startsWith(`ability:${n}:`)), n).toBe(false);
  });
});
