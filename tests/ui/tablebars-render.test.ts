/**
 * The two fixed bars on the table screen (docs/table-bars-design.md): one
 * `#decision` in every state, no engine window ids in the bar, the option
 * that moves on only on the right, Restore, Skip, and the menus a lit card
 * still opens.
 */

import { describe, expect, it } from "vitest";
import type { DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import { VtesEngine, newCycle } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { render, sceneBannerMarkup, type RenderInput } from "../../src/ui/render.ts";
import { stageWindowKey } from "../../src/ui/stagewindow.ts";
import { readFileSync } from "node:fs";

function screen(state: GameState, dp: DecisionPoint | null, over: Partial<RenderInput> = {}): string {
  return render({
    state,
    dp,
    eventFilter: "",
    canUndo: false,
    canRewind: false,
    omniscient: false,
    selectedCard: null,
    handOrder: [],
    settingsOpen: false,
    helpOpen: false,
    helpOpenSections: [],
    helpQuery: "",
    autoPass: {},
    aiSeats: {},
    thinking: false,
    waitingFor: null,
    notices: [],
    finished: null,
    aiDelayMs: 0,
    cardTextPx: 15,
    seatFaces: {},
    localSeat: "Alice",
    stageWindows: true,
    ashOpen: null,
    canLeave: false,
    canChat: false,
    canModerate: false,
    moderation: null,
    chatColor: "#c9a227",
    chatSettingsOpen: false,
    emojiOpen: false,
    emojiCategory: "vtes",
    ...over,
  });
}

const count = (html: string, part: string): number => html.split(part).length - 1;

/** The bar under the hand. */
const bottom = (html: string): string => html.slice(html.indexOf(`<div class="bottom">`), html.indexOf("<aside"));
/** One part of that bar: from its opening tag to the next part's. */
const part = (html: string, cls: "ask" | "picks" | "pass"): string => {
  const bar = bottom(html).slice(bottom(html).indexOf("askbar"));
  const from = bar.indexOf(`<div class="${cls}"`);
  const next = { ask: `<div class="picks"`, picks: `<div class="pass"`, pass: "</aside>" }[cls];
  const to = bar.indexOf(next, from + 1);
  return bar.slice(from, to < 0 ? undefined : to);
};

/** Alice's minion phase, with a card in hand she can play or discard. */
function minionPhase(): { state: GameState; dp: DecisionPoint } {
  const state = threeSeatGame();
  state.seats[0]!.hand.push({ id: "h0", name: "Govern the Unaligned" });
  const engine = new VtesEngine(state, testRegistry);
  return { state, dp: engine.decision()! };
}

function inCombat(): { state: GameState; dp: DecisionPoint } {
  const { state, dp } = minionPhase();
  state.frames.push({
    kind: "combat",
    acting: "V1",
    opposing: "W",
    actingSeat: "Alice",
    opposingSeat: "Bob",
    round: 1,
    range: "close",
    step: "chooseStrike",
    pendingDamage: [],
    strikes: {},
    cycle: newCycle(["Alice", "Bob"]),
  } as never);
  const pass = { id: "pass", kind: "pass", label: "pass" } as LegalOption;
  return { state, dp: { ...dp, window: "combat.chooseStrike", options: [pass] } };
}

describe("one #decision in every state", () => {
  const { state, dp } = minionPhase();
  const fight = inCombat();
  const states: Array<[string, string]> = [
    ["your decision", screen(state, dp)],
    ["somebody else's", screen(state, dp, { waitingFor: "Bob" })],
    ["a bot thinking", screen(state, dp, { thinking: true })],
    ["held for events", screen(state, dp, { holdDecision: true })],
    ["game over", screen(state, null)],
    ["link down", screen(state, null, { connection: { kind: "lost", text: "Lost", button: "none" } as never })],
    ["a window open", screen(fight.state, fight.dp)],
    ["a window minimized", screen(fight.state, fight.dp, { stageWindowMin: stageWindowKey(fight.state) })],
  ];

  it.each(states)("%s", (_name, html) => {
    expect(count(html, `id="decision"`)).toBe(1);
    // The bar under the hand is there, the same shape, either way.
    expect(count(bottom(html), "askbar")).toBe(1);
  });

  it.each(states)("%s: no window id or sequence number in the bar", (_name, html) => {
    const text = bottom(html).replace(/<div class="hand[\s\S]*?(?=<div class="decision)/, "");
    expect(text).not.toMatch(/turn\.minion|combat\.chooseStrike|class="dwindow"|seq \d/);
  });
});

describe("the option that moves on", () => {
  it("is on the right, and nowhere in the middle", () => {
    const { state, dp } = minionPhase();
    const html = screen(state, dp);
    expect(part(html, "pass")).toContain(`data-opt="end"`);
    expect(part(html, "picks")).not.toContain(`data-opt="end"`);
    expect(count(html, `data-opt="end"`)).toBe(1);
  });

  it("is in the window's footer while a window is open, not under the hand", () => {
    const { state, dp } = inCombat();
    const html = screen(state, dp);
    expect(count(html, `data-opt="pass"`)).toBe(1);
    expect(bottom(html)).not.toContain("data-opt=");
    expect(bottom(html)).toContain("in the combat window over the table");
  });

  it("draws a hand play's Done once, on the right, with its menu above the hand", () => {
    const { state, dp } = minionPhase();
    const answer = (tool: string, label: string): LegalOption =>
      ({ id: `choice:Card:c1:hand:${tool}`, kind: "answerChoice", label, params: { tool } }) as LegalOption;
    const done = answer("done", "Card by hand: done");
    const gain = answer("pool", "Card by hand: gain 1 pool");
    const byHand = { ...dp, window: "choice", options: [done, gain] } as DecisionPoint;
    const html = screen(state, byHand);
    // The menu is the guard: without it this would be an ordinary choice.
    expect(html).toContain(`id="handmenu"`);
    expect(count(html, `data-opt="${done.id}"`)).toBe(1);
    expect(part(html, "pass")).toContain(`data-opt="${done.id}"`);
    expect(count(html, `data-opt="${gain.id}"`)).toBe(1);
    expect(html.indexOf(`class="overstack"`)).toBeGreaterThan(html.indexOf(`<div class="bottom">`));
  });
});

describe("Restore and Skip", () => {
  it("puts Restore in the top bar once the window is minimized, and only then", () => {
    const { state, dp } = inCombat();
    expect(screen(state, dp)).not.toContain("stagewin-restore");
    const html = screen(state, dp, { stageWindowMin: stageWindowKey(state) });
    const top = html.slice(html.indexOf(`class="nowbar"`), html.indexOf(`class="lower"`));
    expect(count(top, `id="stagewin-restore"`)).toBe(1);
  });

  it("draws Skip only when asked, under the id the key presses", () => {
    const scene = { line: { text: "Bob burns 1 pool.", weight: "normal" }, minor: [], card: null } as never;
    expect(sceneBannerMarkup(scene, 0)).not.toContain("pb-continue");
    expect(sceneBannerMarkup(scene, 0, true)).toMatch(/id="pb-continue"[^>]*>Skip</);
    expect(sceneBannerMarkup(scene, 4)).toContain("4 more");
    expect(sceneBannerMarkup(scene, 4)).toContain("pb-continue");
  });
});

describe("a lit card still opens its own menu", () => {
  it("from the hand, upward, inside the hand", () => {
    const { state, dp } = minionPhase();
    const plays = dp.options.filter((o) => "card" in o && o.card === "h0");
    expect(plays.length).toBeGreaterThan(0);
    const html = screen(state, dp, { selectedCard: "h0" });
    const hand = html.slice(html.indexOf(`id="hand"`), html.indexOf(`id="decision"`));
    expect(hand).toContain("playmenu up");
    for (const o of plays) expect(hand).toContain(`data-opt="${o.id}"`);
  });

  it("from the table, on the card", () => {
    const { state, dp } = minionPhase();
    expect(dp.options.some((o) => o.id === "bleed:V1")).toBe(true);
    const html = screen(state, dp, { selectedCard: "V1" });
    const table = html.slice(html.indexOf(`id="table"`), html.indexOf(`<div class="bottom">`));
    expect(table).toContain("playmenu down");
    expect(table).toContain(`data-opt="bleed:V1"`);
  });

  // Nothing here can lay a page out, so the rules that keep a menu from
  // being clipped or covered are pinned as written.
  it("is never clipped by the hand or covered by what opens above it", () => {
    const css = (f: string): string => readFileSync(new URL(`../../src/ui/${f}`, import.meta.url), "utf8");
    expect(css("style.css")).toMatch(/\.hand \{[^}]*overflow: visible/);
    expect(css("style.css")).toMatch(/\.hand \.playmenu, \.hand \.refusalnote \{ z-index: 36; \}/);
    expect(css("bars.css")).toMatch(/\.overstack \{[^}]*z-index: 34/);
  });
});

describe("the mats", () => {
  it("don't give the hand-count pile the player's hand class", () => {
    const { state, dp } = minionPhase();
    expect(screen(state, dp)).toContain(`class="pile inhand"`);
    expect(screen(state, dp)).not.toContain(`class="pile hand"`);
  });
});
