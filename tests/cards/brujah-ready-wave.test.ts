/**
 * Bundle D, wave D2 — "a Methuselah who controls a ready X"
 * (docs/brujah-camarilla-design.md §7): Constanza Vinti (200289), Vasilis,
 * The Traitor of Don Cruez (201428) and Tomaine (201379).
 *
 * Each test measures the effect against a vampire with no ability, and
 * pins the condition from both sides: the clan or sect must be present,
 * and READY (not in torpor), on the right seat.
 *
 * In every fixture it is Alice's turn; her prey is Bob, Bob's is Carol,
 * Carol's is Alice.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handSizeOf } from "../../src/engine/derived.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}

/** Put a real crypt card's ability onto a minion, as a dealt deck does —
 *  its aura included. */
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
    ...(entry.aura ? { aura: entry.aura } : {}),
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

/** Pool Bob loses to Alice's V1 bleeding him, unblocked. */
function bleedFor(state: GameState): number {
  const engine = new VtesEngine(state, testRegistry);
  const before = seat(state, "Bob").pool;
  runTrace(engine, [["Alice", "bleed:V1"]]);
  drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
  return before - seat(state, "Bob").pool;
}

// ---------------------------------------------------------------------------
// Constanza Vinti
// ---------------------------------------------------------------------------

describe("Constanza Vinti (200289) — +2 bleed against a Methuselah who controls a ready Ventrue", () => {
  /** Alice's V1 is Constanza (or plain); Bob's W gets `w`. */
  function bleed(w: Partial<MinionState>, withText = true): number {
    const state = threeSeatGame();
    if (withText) asVampire(must(state, "V1"), "Constanza Vinti (G2)");
    Object.assign(must(state, "W"), w);
    return bleedFor(state);
  }

  it("bleeds for 3 when Bob controls a ready Ventrue", () => {
    expect(bleed({ clan: "Ventrue" })).toBe(3);
  });
  it("NEGATIVE SPACE: bleeds for 1 when Bob's Ventrue is in torpor", () => {
    expect(bleed({ clan: "Ventrue", inTorpor: true })).toBe(1);
  });
  it("NEGATIVE SPACE: bleeds for 1 when Bob controls a Ventrue antitribu, a different clan", () => {
    expect(bleed({ clan: "Ventrue antitribu" })).toBe(1);
  });
  it("NEGATIVE SPACE: the Ventrue must be the bled seat's — Carol's doesn't count", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Constanza Vinti (G2)");
    must(state, "N").clan = "Ventrue";
    expect(bleedFor(state)).toBe(1);
  });
  it("a vampire with no ability bleeds a Ventrue's controller for 1 — the control", () => {
    expect(bleed({ clan: "Ventrue" }, false)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Vasilis
// ---------------------------------------------------------------------------

describe("Vasilis (201428) — while ready, Giovanni get +1 bleed against a Methuselah who controls a ready Brujah", () => {
  /** Alice's V1 is a Giovanni bleeding Bob; Vasilis is `holder`. */
  function bleed(opts: {
    holder?: string;
    vasilisInTorpor?: boolean;
    actorClan?: string;
    bobsM?: Partial<MinionState>;
  }): number {
    const state = threeSeatGame();
    must(state, "V1").clan = opts.actorClan ?? "Giovanni";
    if (opts.holder) {
      const v = asVampire(must(state, opts.holder), "Vasilis, The Traitor of Don Cruez (G2)");
      v.clan = "Brujah";
      if (opts.vasilisInTorpor) v.inTorpor = true;
    }
    if (opts.bobsM) Object.assign(must(state, "M"), opts.bobsM);
    return bleedFor(state);
  }

  it("Carol's Vasilis gives Alice's Giovanni +1 against Bob's ready Brujah", () => {
    expect(bleed({ holder: "N", bobsM: { clan: "Brujah" } })).toBe(2);
  });
  it("THE TRAITOR: Bob's own Vasilis is a ready Brujah, so it reaches Bob", () => {
    expect(bleed({ holder: "W" })).toBe(2);
  });
  it("NEGATIVE SPACE: Vasilis in torpor gives nothing", () => {
    expect(bleed({ holder: "N", vasilisInTorpor: true, bobsM: { clan: "Brujah" } })).toBe(1);
  });
  it("NEGATIVE SPACE: Bob's Brujah in torpor doesn't count", () => {
    expect(bleed({ holder: "N", bobsM: { clan: "Brujah", inTorpor: true } })).toBe(1);
  });
  it("NEGATIVE SPACE: a Brujah antitribu isn't a Brujah", () => {
    expect(bleed({ holder: "N", bobsM: { clan: "Brujah antitribu" } })).toBe(1);
  });
  it("NEGATIVE SPACE: a non-Giovanni bleeder gets nothing", () => {
    expect(bleed({ holder: "N", actorClan: "Hecata", bobsM: { clan: "Brujah" } })).toBe(1);
  });
  it("no Vasilis in play — the control", () => {
    expect(bleed({ bobsM: { clan: "Brujah" } })).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Tomaine
// ---------------------------------------------------------------------------

describe("Tomaine (201379) — while ready, his controller's prey gets +1 hand size if it controls a ready Sabbat vampire", () => {
  /** Alice's V1 is Tomaine (or not); Bob's W gets `w`. Every seat's hand size. */
  function sizes(opts: { tomaine?: boolean; tomaineInTorpor?: boolean; w?: Partial<MinionState>; n?: Partial<MinionState> }) {
    const state = threeSeatGame();
    if (opts.tomaine !== false) {
      const t = asVampire(must(state, "V1"), "Tomaine (G4)");
      if (opts.tomaineInTorpor) t.inTorpor = true;
    }
    if (opts.w) Object.assign(must(state, "W"), opts.w);
    if (opts.n) Object.assign(must(state, "N"), opts.n);
    return { Alice: handSizeOf(state, "Alice"), Bob: handSizeOf(state, "Bob"), Carol: handSizeOf(state, "Carol") };
  }
  const base = sizes({ tomaine: false });

  it("Bob, Alice's prey, gets +1 with a ready Sabbat vampire; nobody else does", () => {
    expect(sizes({ w: { sect: "sabbat" } })).toEqual({ ...base, Bob: base.Bob + 1 });
  });
  it("NEGATIVE SPACE: nothing while Tomaine is in torpor", () => {
    expect(sizes({ tomaineInTorpor: true, w: { sect: "sabbat" } })).toEqual(base);
  });
  it("NEGATIVE SPACE: nothing when Bob's Sabbat vampire is in torpor", () => {
    expect(sizes({ w: { sect: "sabbat", inTorpor: true } })).toEqual(base);
  });
  it("NEGATIVE SPACE: a Sabbat ally isn't a Sabbat vampire", () => {
    expect(sizes({ w: { sect: "sabbat", kind: "ally" } })).toEqual(base);
  });
  it("NEGATIVE SPACE: Carol's Sabbat vampire pays nobody — she isn't Alice's prey", () => {
    expect(sizes({ n: { sect: "sabbat" } })).toEqual(base);
  });
  it("an oust moves it: with Bob ousted, Carol becomes Alice's prey and gets it", () => {
    const state = threeSeatGame();
    asVampire(must(state, "V1"), "Tomaine (G4)");
    must(state, "N").sect = "sabbat";
    const before = handSizeOf(state, "Carol");
    seat(state, "Bob").ousted = true;
    expect(handSizeOf(state, "Carol")).toBe(before + 1);
  });
});
