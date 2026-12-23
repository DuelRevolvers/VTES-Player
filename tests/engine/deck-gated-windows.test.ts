/**
 * Windows that open only when someone COULD use them
 * (docs/meialua-ideas-design.md §2.2, owner rulings 2026-12-04).
 *
 * Asking "is a card in this hand playable now?" before opening a window
 * told the whole table that somebody held one. Since 0.12.06:
 *
 *  - SHAPE A: before a referendum and after it, the window ALWAYS opens and
 *    every seat is asked.
 *  - SHAPE B: after action resolution, each seat in the damage cycle, and
 *    (since Bundle E's wave E4) after strikes are chosen, open for a seat with an in-play ability for it or a HAND, LIBRARY or
 *    store holding a card the static index names.
 *
 * These tests drive the engine by hand, never through `runTrace`, whose
 * `passCeremony` exists to hide exactly the decisions asserted here.
 */

import { describe, expect, it } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { deckGatedIndex, VtesEngine } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "./fixtures.ts";

interface Asked {
  seat: string;
  window: string;
  ids: string[];
}

/**
 * Answer decisions until `stop` says so, preferring the first id in
 * `prefer` that is on offer, then Pass. Records every decision asked.
 * Throws rather than guess when neither is offered, so a walk can never
 * quietly play the board.
 */
function walk(
  engine: VtesEngine,
  prefer: string[],
  stop: (asked: Asked[]) => boolean,
): Asked[] {
  const asked: Asked[] = [];
  for (let i = 0; i < 400; i++) {
    if (stop(asked)) return asked;
    const dp = engine.decision();
    if (!dp) return asked;
    const ids = dp.options.map((o) => o.id);
    asked.push({ seat: dp.seat, window: dp.window, ids });
    const pick =
      prefer.map((p) => ids.find((id) => id.startsWith(p))).find((x) => x !== undefined) ??
      ids.find((id) => id === "pass");
    if (!pick) throw new Error(`no preferred option or pass for ${dp.seat} in ${dp.window}: ${ids.join(", ")}`);
    engine.choose(pick);
  }
  throw new Error("walk did not stop");
}

/** The action resolved AND its frame left the stack — the after-resolution
 *  window sits between the two. */
const resolvedAction = (state: GameState) => () =>
  state.eventLog.some((e) => e.type === "ActionResolved") &&
  !state.frames.some((f) => f.kind === "action");

const resolvedReferendum = (state: GameState) => () =>
  state.eventLog.some((e) => e.type === "ReferendumResolved");

describe("the static index", () => {
  it("names the cards a deck could answer each window with, by window", () => {
    const idx = deckGatedIndex(testRegistry);
    // A combat prevention card, a conditional after-resolution modifier
    // (the ACTOR only), and a bespoke out-of-turn master that declares it.
    expect(idx["combat.damageResolution"].has("Hidden Strength")).toBe(true);
    expect(idx["action.afterResolution"].has("Freak Drive")).toBe(true);
    expect(idx["action.afterResolution"].has("XTC-Laced Blood")).toBe(true);
    // Each in its own window only, and an ordinary reaction in neither.
    expect(idx["action.afterResolution"].has("Hidden Strength")).toBe(false);
    expect(idx["combat.damageResolution"].has("Freak Drive")).toBe(false);
    expect(idx["action.afterResolution"].has("Deflection")).toBe(false);
    expect(idx["combat.damageResolution"].has("Deflection")).toBe(false);
  });

  it("names the cards that can be played after strikes are chosen", () => {
    // docs/tzimisce-design.md §8.5. Ammunition, aggravated hands
    // [RTR 19960112], and a bespoke master that declares it.
    const late = deckGatedIndex(testRegistry)["combat.beforeResolution"];
    for (const name of [
      "Manstopper Rounds", "Claws of the Dead", "Wolf Claws", "Bone Spur", "Body Arsenal", "Chiropteran Marauder",
      "Rötschreck",
    ]) {
      expect(late.has(name), name).toBe(true);
    }
    // A strike, a card for before range, a prevention card, a reaction.
    for (const name of ["Starvation of Marena", "Horrid Form", "Hidden Strength", "Deflection"]) {
      expect(late.has(name), name).toBe(false);
    }
  });
});

describe("shape A: the referendum windows always open", () => {
  /** Alice's prince calls Anarchist Uprising. No seat holds a card for
   *  either referendum window, which is the case the old gate kept shut. */
  function politicalGame(): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    state.seats[0]!.minions[0]!.title = "prince";
    state.seats[0]!.hand.push({ id: "au1", name: "Anarchist Uprising" });
    const engine = new VtesEngine(state, testRegistry);
    return { state, engine };
  }

  it("before the referendum: every seat is asked, and Pass is all it has", () => {
    const { engine } = politicalGame();
    const asked = walk(engine, ["play:Anarchist Uprising"], (a) =>
      a.some((x) => x.window.startsWith("referendum.")),
    );
    const before = asked.filter((a) => a.window === "action.beforeReferendum");
    expect(before.map((a) => a.seat)).toEqual(["Alice", "Bob", "Carol"]);
    for (const a of before) expect(a.ids).toEqual(["pass"]);
  });

  it("after the referendum: every seat is asked before it resolves", () => {
    const { state, engine } = politicalGame();
    const asked = walk(
      engine,
      ["play:Anarchist Uprising", "vote:V1:for"],
      resolvedReferendum(state),
    );
    const after = asked.filter((a) => a.window === "referendum.afterResolution");
    expect(after.map((a) => a.seat)).toEqual(["Alice", "Bob", "Carol"]);
    for (const a of after) expect(a.ids).toEqual(["pass"]);
    // The window sits BEFORE the result is announced, as it always has.
    expect(state.eventLog.some((e) => e.type === "ReferendumResolved" && e.passed)).toBe(true);
  });
});

describe("shape B: after action resolution", () => {
  /** Alice's V1 bleeds Bob and nobody blocks. */
  function bleed(setup: (state: GameState) => void): { state: GameState; asked: Asked[] } {
    const state = threeSeatGame();
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    const asked = walk(engine, ["bleed:V1"], resolvedAction(state));
    return { state, asked };
  }

  it("stays shut when no deck holds a card for it — a library alone is not enough", () => {
    // The control has a library, so "opens whenever a library is
    // non-empty" fails here.
    const { asked } = bleed((s) => s.seats[1]!.library.push({ id: "lib-d", name: "Deflection" }));
    expect(asked.some((a) => a.window === "action.afterResolution")).toBe(false);
  });

  it("opens when one LIBRARY holds a card for it, and asks every seat", () => {
    // Freak Drive is the ACTOR's card, so Bob could never play it here:
    // the window opens on what his deck could hold, never on what his hand
    // can do now.
    const { asked } = bleed((s) => s.seats[1]!.library.push({ id: "lib-fd", name: "Freak Drive" }));
    const after = asked.filter((a) => a.window === "action.afterResolution");
    expect(new Set(after.map((a) => a.seat))).toEqual(new Set(["Alice", "Bob", "Carol"]));
    for (const a of after) expect(a.ids).toEqual(["pass"]);
  });

  it("opens when a HAND holds one, the same as a library", () => {
    const { asked } = bleed((s) => s.seats[2]!.hand.push({ id: "h-fd", name: "Freak Drive" }));
    expect(asked.some((a) => a.window === "action.afterResolution" && a.seat === "Carol")).toBe(
      true,
    );
  });
});

describe("shape B: the damage cycle", () => {
  /** Alice's V1 bleeds Bob, Bob's W blocks, and both strike with hands.
   *  Carol is a bystander to the combat. */
  function blockedBleed(setup: (state: GameState) => void): Asked[] {
    const state = threeSeatGame();
    setup(state);
    const engine = new VtesEngine(state, testRegistry);
    return walk(engine, ["bleed:V1", "block:W", "strike:hand", "press:end"], resolvedAction(state));
  }

  it("after strikes are chosen, asks only a seat whose deck could hold a card for it", () => {
    const asks = (card: string): string[] => {
      const asked = blockedBleed((s) => s.seats[2]!.library.push({ id: "lib-c", name: card }));
      expect(asked.some((a) => a.window === "combat.damageResolution")).toBe(true);
      const late = asked.filter((a) => a.window === "combat.beforeResolution");
      for (const a of late) expect(a.ids).toEqual(["pass"]);
      return late.map((a) => a.seat);
    };
    expect(asks("Deflection")).toEqual([]);
    // Carol isn't in the combat, so all she can do is pass.
    expect(asks("Wolf Claws")).toEqual(["Carol"]);
  });

  it("never asks a bystander whose deck holds no prevention card", () => {
    const asked = blockedBleed((s) =>
      s.seats[2]!.library.push({ id: "lib-d", name: "Deflection" }),
    );
    const damage = asked.filter((a) => a.window === "combat.damageResolution");
    // The fixture must actually reach damage, or "Carol was never asked"
    // would be true for the wrong reason.
    expect(damage.some((a) => a.seat === "Alice")).toBe(true);
    expect(damage.some((a) => a.seat === "Bob")).toBe(true);
    expect(damage.some((a) => a.seat === "Carol")).toBe(false);
  });

  it("asks a bystander whose LIBRARY holds one, though she can play nothing", () => {
    const asked = blockedBleed((s) =>
      s.seats[2]!.library.push({ id: "lib-hs", name: "Hidden Strength" }),
    );
    const carol = asked.filter((a) => a.window === "combat.damageResolution" && a.seat === "Carol");
    expect(carol.length).toBeGreaterThan(0);
    // Hidden Strength protects only the minion taking damage, and Carol has
    // none in this combat: the question is asked, and Pass is the answer.
    for (const a of carol) expect(a.ids).toEqual(["pass"]);
  });
});
