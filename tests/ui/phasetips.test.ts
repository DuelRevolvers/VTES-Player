/**
 * Phase tips (docs/meialua-ideas-design.md §8.4): one line for the step
 * you're deciding, and a line on other players' turns only when the table
 * involves you.
 */

import { describe, expect, it } from "vitest";
import type { DecisionPoint, Frame, GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { phaseTipFor, WINDOW_TIP } from "../../src/ui/phasetips.ts";
import { phaseTipMarkup } from "../../src/ui/render.ts";

const seat = (state: GameState, id: string) => state.seats.find((s) => s.id === id)!;

/** Alice's minion V1 bleeds Bob, her prey. Returns the engine mid-action. */
function aliceBleedsBob(): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  const engine = new VtesEngine(state, testRegistry);
  const bleed = engine.decision()!.options.find((o) => o.id === "bleed:V1");
  expect(bleed, "the fixture offers V1 a bleed").toBeDefined();
  engine.choose(bleed!.id);
  const top = engine.state.frames.at(-1)!;
  expect(top.kind).toBe("action");
  if (top.kind === "action") expect(top.target).toBe("Bob");
  return { state: engine.state, engine };
}

describe("WINDOW_TIP", () => {
  it("every window has one short line", () => {
    for (const [w, text] of Object.entries(WINDOW_TIP)) {
      expect(text.trim().length, w).toBeGreaterThan(10);
      expect(text.length, w).toBeLessThanOrEqual(200);
    }
  });
});

describe("phaseTipFor: your own decision", () => {
  it("names the window you're deciding in", () => {
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    const dp = engine.decision()!;
    expect(dp.window).toBe("turn.minion");
    expect(phaseTipFor(state, dp, "Alice", true)).toEqual({
      kind: "window",
      text: WINDOW_TIP["turn.minion"],
    });
    // Hotseat: the deciding seat is "you".
    expect(phaseTipFor(state, dp, null, true)?.text).toBe(WINDOW_TIP["turn.minion"]);
  });

  it("a turn window out of turn says whose phase it is", () => {
    const state = threeSeatGame();
    const dp: DecisionPoint = {
      seq: 0,
      seat: "Bob",
      window: "turn.minion",
      options: [{ id: "pass", kind: "pass", label: "Pass" }],
    };
    const tip = phaseTipFor(state, dp, "Bob", true)!;
    expect(tip.text).toMatch(/^It's Alice's minion phase\./);
    expect(tip.text).not.toBe(WINDOW_TIP["turn.minion"]);
  });

  it("a block to make names the bleed and the choice", () => {
    const { state, engine } = aliceBleedsBob();
    let dp = engine.decision();
    // Walk past the as-announced and stealth openings to Bob's block.
    for (let i = 0; i < 20 && dp && !dp.options.some((o) => o.id.startsWith("block:")); i++) {
      engine.choose(dp.options.find((o) => o.kind === "pass")!.id);
      dp = engine.decision();
    }
    expect(dp?.seat).toBe("Bob");
    expect(dp!.options.some((o) => o.id.startsWith("block:"))).toBe(true);
    const tip = phaseTipFor(engine.state, dp, "Bob", true)!;
    expect(tip.kind).toBe("window");
    expect(tip.text).toBe("Alice is bleeding you. Block with a ready minion, or pass to let it through.");
    expect(state).toBe(engine.state);
  });

  it("no tip from a decision this client can't answer", () => {
    const state = threeSeatGame();
    const dp = new VtesEngine(state, testRegistry).decision()!;
    // Alice decides; Carol is watching and nothing involves her.
    expect(phaseTipFor(state, dp, "Carol", false)).toBeNull();
    // A bot thinking in hotseat: no seat to speak to.
    expect(phaseTipFor(state, dp, null, false)).toBeNull();
  });
});

describe("phaseTipFor: other players' turns", () => {
  it("being bled says so, and whether you can block", () => {
    const { state } = aliceBleedsBob();
    expect(phaseTipFor(state, null, "Bob", false)).toEqual({
      kind: "watch",
      text: "Alice is bleeding you. A ready minion can block.",
    });
    for (const m of seat(state, "Bob").minions) m.locked = true;
    expect(phaseTipFor(state, null, "Bob", false)?.text).toBe(
      "Alice is bleeding you. You have no ready minion to block with.",
    );
  });

  it("a bleed at someone else, or your own action, shows nothing", () => {
    const { state } = aliceBleedsBob();
    // Directed at Bob: only Bob may block (p. 25), so Carol isn't involved.
    expect(phaseTipFor(state, null, "Carol", false)).toBeNull();
    expect(phaseTipFor(state, null, "Alice", false)).toBeNull();
  });

  it("an undirected action names its blockers: prey and predator", () => {
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    const hunt = engine.decision()!.options.find((o) => o.id === "hunt:V1");
    expect(hunt, "the fixture offers V1 a hunt").toBeDefined();
    engine.choose(hunt!.id);
    const s = engine.state;
    expect(phaseTipFor(s, null, "Bob", false)?.text).toMatch(/^Alice's .+ is taking an action you may block\./);
    expect(phaseTipFor(s, null, "Carol", false)?.text).toMatch(/^Alice's .+ is taking an action you may block\./);
    expect(phaseTipFor(s, null, "Alice", false)).toBeNull();
  });

  it("combat speaks only to its two sides", () => {
    const state = threeSeatGame();
    state.frames.push({
      kind: "combat",
      acting: "V1",
      actingSeat: "Alice",
      opposing: "W",
      opposingSeat: "Bob",
    } as unknown as Frame);
    expect(phaseTipFor(state, null, "Bob", false)?.text).toMatch(/^Your .+ is in combat with Alice's /);
    expect(phaseTipFor(state, null, "Alice", false)?.text).toMatch(/^Your .+ is in combat with Bob's /);
    expect(phaseTipFor(state, null, "Carol", false)).toBeNull();
  });

  it("a referendum names your votes, or says you have none on the table", () => {
    const state = threeSeatGame();
    state.frames.push({
      kind: "referendum",
      caller: "Alice",
      variant: "political",
      bloodHuntTarget: null,
      cardName: "",
    } as unknown as Frame);
    expect(phaseTipFor(state, null, "Carol", false)?.text).toBe(
      "Alice called a referendum. You have no votes on the table, but a vote card in your hand can still be played.",
    );
    state.edge = "Carol";
    expect(phaseTipFor(state, null, "Carol", false)?.text).toBe(
      "Alice called a referendum. You can vote with the Edge when polling reaches you.",
    );
    seat(state, "Bob").minions[0]!.title = "prince";
    expect(phaseTipFor(state, null, "Bob", false)?.text).toBe(
      "Alice called a referendum. You can vote with your titled vampires when polling reaches you.",
    );
  });
});

describe("phaseTipMarkup", () => {
  it("draws nothing with no tip, and escapes the text", () => {
    expect(phaseTipMarkup(null)).toBe("");
    const html = phaseTipMarkup({ kind: "watch", text: "<b>x</b>" });
    expect(html).toContain('class="phasetip watch"');
    expect(html).not.toContain("<b>x</b>");
  });
});
