/**
 * The combat and referendum windows (docs/meialua-ideas-design.md §3.10,
 * §3.11): a pure function over the state and the decision, derived on
 * every paint.
 *
 * The property that matters most is that THE WINDOW NEVER HIDES A LEGAL
 * MOVE: it covers the table area, so every option the decision draws on a
 * table card must reappear in the window's footer, which is the decision bar
 * itself while the window is open. A missing option looks exactly like an
 * illegal one.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type {
  CombatFrame,
  DecisionPoint,
  Frame,
  GameState,
  LegalOption,
  PermanentInPlay,
  ReferendumFrame,
} from "../../src/engine/index.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { actionsByTableCard, render } from "../../src/ui/render.ts";
import { stageWindowFor, stageWindowKey, voteBreakdown } from "../../src/ui/stagewindow.ts";
import { makeMinion, threeSeatGame } from "../engine/fixtures.ts";

const card = (id: string, name: string, extra: Partial<PermanentInPlay> = {}): PermanentInPlay =>
  ({
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
    ...extra,
  }) as PermanentInPlay;

/** A combat between Alice's V1 and Bob's W, round 2, close range. Only the
 *  fields the window reads are set. */
function combatFrame(over: Partial<CombatFrame> = {}): Frame {
  return {
    kind: "combat",
    step: "chooseStrike",
    round: 2,
    range: "close",
    acting: "V1",
    actingSeat: "Alice",
    opposing: "W",
    opposingSeat: "Bob",
    strikes: { acting: { source: "weapon", name: ".44 Magnum", handBonus: 0 }, opposing: null },
    pendingDamage: [{ minion: "W", amount: 2, aggravated: true }],
    ...over,
  } as unknown as Frame;
}

function referendumFrame(): Frame {
  return {
    kind: "referendum",
    variant: "political",
    step: "polling",
    caller: "Alice",
    cardName: "Kine Resources Contested",
    votes: [],
    usedSources: [],
    voteGrants: {},
    terms: {},
  } as unknown as Frame;
}

/** V1 carries a gun; Carol has a location in play. */
function table(): GameState {
  const state = threeSeatGame();
  state.seats[0]!.minions[0]!.attached.push(card("gun1", ".44 Magnum"));
  state.seats[2]!.permanents.push(card("loc1", "Rötschreck Ward"));
  return state;
}

const ability = (id: string, source: string): LegalOption =>
  ({ id, kind: "useAbility", label: id, source, params: {} }) as LegalOption;

const decision = (options: LegalOption[]): DecisionPoint =>
  ({ seat: "Alice", seq: 7, window: "combat.chooseStrike", options }) as unknown as DecisionPoint;

describe("stageWindowFor (3.10)", () => {
  it("opens nothing when no combat or referendum is on the stack", () => {
    const state = table();
    expect(stageWindowFor(state, new Map())).toBeNull();
    expect(stageWindowKey(state)).toBeNull();
  });

  it("opens a combat window on a combat frame, with both combatants", () => {
    const state = table();
    state.frames.push(combatFrame());
    const win = stageWindowFor(state, new Map())!;
    expect(win.kind).toBe("combat");
    if (win.kind !== "combat") return;
    expect(win.header).toBe("Combat · Round 2 · Close range");
    expect(win.sides.map((s) => [s.role, s.id, s.seat])).toEqual([
      ["acting", "V1", "Alice"],
      ["opposing", "W", "Bob"],
    ]);
    expect(win.sides[0].strike).toBe(".44 Magnum");
    expect(win.sides[0].attached.map((p) => p.card.name)).toEqual([".44 Magnum"]);
    expect(win.sides[0].capacity).toBe(5);
    expect(win.sides[1].damage).toEqual([{ amount: 2, aggravated: true }]);
  });

  it("keys the window by its frame, so a Minimize is forgotten with it", () => {
    const state = table();
    state.frames.push(combatFrame());
    expect(stageWindowKey(state)).toBe(`combat:${state.frames.length - 1}`);
    state.frames.pop();
    expect(stageWindowKey(state)).toBeNull();
  });

  it("draws a combatant's weapon strike on it, and covers an ability elsewhere", () => {
    const state = table();
    state.frames.push(combatFrame());
    const strike = ability("ability:.44 Magnum:gun1:", "gun1");
    const elsewhere = ability("ability:Rötschreck Ward:loc1:", "loc1");
    const dp = decision([strike, elsewhere, { id: "pass", kind: "pass", label: "Pass" } as LegalOption]);
    const onTable = actionsByTableCard(dp, state);
    const win = stageWindowFor(state, onTable)!;
    if (win.kind !== "combat") throw new Error("expected a combat window");
    expect(win.sides[0].options.map((o) => o.id)).toEqual([strike.id]);
    expect(win.covered.map((o) => o.id)).toEqual([elsewhere.id]);
    // Pass is no table card's: it stays in the decision bar only.
    expect(win.covered.some((o) => o.id === "pass")).toBe(false);
  });

  it("loses no option drawn on a table card: each is on a combatant or covered", () => {
    const state = table();
    state.frames.push(combatFrame());
    const options = [
      ability("a1", "gun1"),
      ability("a2", "loc1"),
      ability("a3", "V1"),
      ability("a4", "M"),
      { id: "block:N", kind: "declareBlock", label: "N blocks", minion: "N" } as unknown as LegalOption,
    ];
    const onTable = actionsByTableCard(decision(options), state);
    const win = stageWindowFor(state, onTable)!;
    if (win.kind !== "combat") throw new Error("expected a combat window");
    const shown = [...win.sides.flatMap((s) => s.options), ...win.covered].map((o) => o.id);
    const drawn = new Set([...onTable.values()].flat().map((o) => o.id));
    expect(drawn.size).toBe(5);
    expect(new Set(shown)).toEqual(drawn);
    // And each is drawn once in the window.
    expect(shown.length).toBe(drawn.size);
  });

  it("shows a combatant that left the table as gone, by its ash-heap name, without throwing", () => {
    const state = table();
    state.seats[1]!.ashHeap = [{ id: "Gone1", name: "Lost Childe" }];
    state.frames.push(combatFrame({ opposing: "Gone1" }));
    const win = stageWindowFor(state, new Map())!;
    if (win.kind !== "combat") throw new Error("expected a combat window");
    expect(win.sides[1].minion).toBeNull();
    expect(win.sides[1].name).toBe("Lost Childe");
    const html = screen(state, null);
    expect(html).toContain("left combat");
    expect(html).toContain("Lost Childe");
  });

  it("gives an ally no capacity, so its life is drawn as plain blood", () => {
    const state = table();
    state.seats[1]!.minions.push(makeMinion("A1", "Bob", { kind: "ally", blood: 3, capacity: 3 }));
    state.frames.push(combatFrame({ opposing: "A1" }));
    const win = stageWindowFor(state, new Map())!;
    if (win.kind !== "combat") throw new Error("expected a combat window");
    expect(win.sides[1].capacity).toBeNull();
  });

  it("takes the inner of a combat and a referendum", () => {
    const state = table();
    state.frames.push(referendumFrame(), combatFrame());
    expect(stageWindowFor(state, new Map())?.kind).toBe("combat");
    state.frames.pop();
    state.frames.pop();
    state.frames.push(combatFrame(), referendumFrame());
    expect(stageWindowFor(state, new Map())?.kind).toBe("referendum");
  });
});

/** The referendum on the stack, as a mutable frame. */
function openReferendum(state: GameState): ReferendumFrame {
  const rf = referendumFrame() as unknown as ReferendumFrame;
  state.frames.push(rf as unknown as Frame);
  return rf;
}

function referendumWindow(state: GameState) {
  const win = stageWindowFor(state, new Map());
  if (!win || win.kind !== "referendum") throw new Error("expected a referendum window");
  return win;
}

const row = (state: GameState, seat: string) =>
  referendumWindow(state).seats.find((s) => s.seat === seat)!;

describe("stageWindowFor (3.11)", () => {
  it("counts a titled vampire that hasn't voted under Not cast, and under For once it votes", () => {
    const state = table();
    state.seats[0]!.minions[0]!.title = "prince";
    const rf = openReferendum(state);
    expect(row(state, "Alice").notCast).toContainEqual({ label: "V1", count: 2 });
    expect(row(state, "Alice").for).toEqual([]);

    rf.votes.push({ seat: "Alice", source: "V1", minion: "V1", count: 2, inFavor: true } as never);
    expect(row(state, "Alice").for).toEqual([{ label: "V1", count: 2 }]);
    expect(row(state, "Alice").notCast.some((e) => e.label === "V1")).toBe(false);
    expect(referendumWindow(state).tally.for).toBe(2);
  });

  it("the strip's hover lists the same votes as the window's rows (§3.9)", () => {
    const state = table();
    state.seats[0]!.minions[0]!.title = "prince";
    const rf = openReferendum(state);
    rf.votes.push({ seat: "Alice", source: "V1", minion: "V1", count: 2, inFavor: true } as never);
    rf.votes.push({ seat: "Bob", source: "edge", minion: null, count: 1, inFavor: false } as never);
    expect(voteBreakdown(state, rf)).toEqual({
      for: [{ label: "Alice: V1", count: 2 }],
      against: [{ label: "Bob: the Edge", count: 1 }],
    });
  });

  it("counts an abstaining vampire nowhere", () => {
    const state = table();
    state.seats[0]!.minions[0]!.title = "prince";
    const rf = openReferendum(state);
    rf.abstaining = ["V1"];
    const alice = row(state, "Alice");
    for (const list of [alice.for, alice.against, alice.notCast]) {
      expect(list.some((e) => e.label === "V1")).toBe(false);
    }
  });

  it("reads a tie as Would fail, and one vote more as Would pass (p. 28)", () => {
    const state = table();
    const rf = openReferendum(state);
    rf.votes.push(
      { seat: "Alice", source: "caller", count: 1, inFavor: true } as never,
      { seat: "Bob", source: "edge", count: 1, inFavor: false } as never,
    );
    expect(referendumWindow(state).tally.wouldPass).toBe(false);
    expect(screen(state, null)).toContain("Would fail");
    rf.votes.push({ seat: "Carol", source: "card:x", count: 1, inFavor: true } as never);
    expect(referendumWindow(state).tally.wouldPass).toBe(true);
    expect(screen(state, null)).toContain("Would pass");
  });

  it("puts the votes no Methuselah casts in the tally, as resolveReferendum does", () => {
    const state = table();
    state.seats[2]!.permanents.push(
      card("uj", "Urban Jungle", { statics: { bloodHuntVotesAgainst: 2 } as never }),
    );
    const rf = openReferendum(state);
    rf.variant = "bloodHunt";
    const t = referendumWindow(state).tally;
    expect(t.against).toBe(2);
    expect(t.unowned).toEqual({ for: 0, against: 2 });
    expect(screen(state, null)).toContain("that no Methuselah casts");
  });

  it("leaves hand cards and blood purchases out of Not cast", () => {
    const state = table();
    state.seats[1]!.hand.push({ id: "pa1", name: "Kine Resources Contested" });
    const rf = openReferendum(state);
    rf.bloodVoteOffers = [{ votesPerBlood: 1 }] as never;
    for (const seat of ["Alice", "Bob", "Carol"]) {
      const labels = row(state, seat).notCast.map((e) => e.label);
      expect(labels.some((l) => l === "card from hand" || l.endsWith("with blood"))).toBe(false);
    }
  });

  /** Prisci V1 (Alice), W (Bob) and N (Carol); W has cast its ballot for. */
  function prisciTable(): { state: GameState; rf: ReferendumFrame } {
    const state = table();
    for (const s of state.seats) s.minions[0]!.title = "priscus";
    const rf = openReferendum(state);
    rf.ballots = [{ seat: "Bob", source: "ballot:W", minion: "W", count: 1, inFavor: true }];
    return { state, rf };
  }

  it("draws the prisci block apart from the seats' votes (p. 40)", () => {
    const { state, rf } = prisciTable();
    const { tally } = referendumWindow(state);
    expect(tally.for).toBe(3);
    expect(tally.block).toEqual({
      side: "for",
      votes: { for: 3, against: 0 },
      ballots: {
        for: [{ label: "Bob: W", count: 1 }],
        against: [],
        notCast: [{ label: "Alice: V1", count: 1 }, { label: "Carol: N", count: 1 }],
      },
    });
    // Ballots are in no seat's row: they aren't votes.
    expect(row(state, "Bob").for).toEqual([]);
    expect(row(state, "Carol").notCast.some((e) => e.label === "N")).toBe(false);
    expect(voteBreakdown(state, rf).for).toEqual([{ label: "the prisci block", count: 3 }]);
    expect(screen(state, null)).toContain("Prisci block:</b> 3 votes for");
    // Minimized, the top bar's total has the block and its tooltip says so.
    const bar = screen(state, null, { stageWindowMin: stageWindowKey(state) });
    expect(bar).toMatch(/<span class="facts">[^<]*3 for, 0 against/);
    expect(bar).toContain("Prisci block: 1 ballots for, 0 against; 3 votes for, 0 against");
  });

  it("counts the block under Not cast only while it abstains and a ballot is left", () => {
    const { state, rf } = prisciTable();
    const callerCard = 1; // the calling card's vote, still to come
    expect(referendumWindow(state).tally.notCast).toBe(callerCard);
    rf.ballots = [];
    expect(referendumWindow(state).tally.notCast).toBe(callerCard + 3);
    rf.abstaining = ["V1", "W", "N"];
    expect(referendumWindow(state).tally).toMatchObject({ notCast: callerCard, block: null });
  });

  it("draws no block at a table without prisci", () => {
    const state = table();
    openReferendum(state);
    expect(referendumWindow(state).tally.block).toBeNull();
    expect(screen(state, null)).not.toContain("Prisci");
  });

  it("draws a ballot on its vampire", () => {
    const { state } = prisciTable();
    const ballot = {
      id: "vote:ballot:V1:for", kind: "castVote", label: "V1 (priscus): 1 ballot for",
      source: "ballot:V1", minion: "V1", ballot: true, count: 1, inFavor: true,
    } as LegalOption;
    expect(actionsByTableCard(decision([ballot]), state).get("V1")).toEqual([ballot]);
  });

  it("is the engine's own count: both import votesNotCast from derived.ts", () => {
    const read = (p: string): string => readFileSync(new URL(p, import.meta.url), "utf8");
    const engine = read("../../src/engine/engine.ts");
    const win = read("../../src/ui/stagewindow.ts");
    for (const src of [engine, win]) expect(src).toMatch(/votesNotCast\(/);
    // No second walk of the polling options survives in the engine.
    expect(engine).not.toMatch(/bySource/);
  });
});

describe("the referendum window on screen (3.11)", () => {
  it("draws the tally and a row for each seat still in the game", () => {
    const state = table();
    state.seats[2]!.ousted = true;
    openReferendum(state);
    const html = screen(state, null);
    expect(html).toContain(`class="stagewin votewin"`);
    expect(html).toContain("not cast (on the table)");
    expect(html).toContain("Kine Resources Contested · called by Alice");
    const seats = html.slice(html.indexOf(`class="swseats"`));
    expect(seats).toContain("<td>Alice</td>");
    expect(seats).not.toContain("<td>Carol</td>");
    // The window shows the tally, so the top bar leaves it out.
    expect(html).not.toMatch(/<span class="facts">[^<]* against/);
  });

  it("minimized, draws the tally in the top bar with Restore", () => {
    const state = table();
    openReferendum(state);
    const html = screen(state, null, { stageWindowMin: stageWindowKey(state) });
    expect(html).not.toContain("votewin");
    expect(html).toContain(`id="stagewin-restore"`);
    expect(html).toMatch(/<span class="facts">[^<]* against/);
  });
});

describe("the window on screen (3.10)", () => {
  /** The top bar's **Now** section. */
  const now = (html: string): string => /<section class="nb-now"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";

  it("draws the window over the table, and no Restore", () => {
    const state = table();
    state.frames.push(combatFrame());
    const html = screen(state, null);
    expect(html).toContain(`class="stagewin combatwin"`);
    expect(html).toContain(`id="stagewin-min"`);
    expect(now(html)).toContain("Combat:");
    expect(html).not.toContain("stagewin-restore");
  });

  it("minimized, draws Restore in the top bar and no window", () => {
    const state = table();
    state.frames.push(combatFrame());
    const html = screen(state, null, { stageWindowMin: stageWindowKey(state) });
    expect(html).not.toContain("stagewin combatwin");
    expect(now(html)).toContain("Combat:");
    expect(now(html)).toContain(`id="stagewin-restore"`);
  });

  it("says the round and range in the window's title while open, in the top bar while minimized", () => {
    const state = table();
    state.frames.push(combatFrame());
    const facts = (html: string): string => /<span class="facts">([^<]*)</.exec(now(html))?.[1] ?? "";
    const open = screen(state, null);
    expect(windowHtml(open)).toContain("Combat · Round 2 · Close range");
    expect(facts(open)).toBe("");
    // The top bar's steps are the only steps on the screen.
    expect(windowHtml(open)).not.toContain("tracker");
    const min = screen(state, null, { stageWindowMin: stageWindowKey(state) });
    expect(facts(min)).toContain("Round 2 · Close range");
    expect(facts(min)).toContain("Strikes:");
    expect(facts(min)).toContain("Damage to come:");
  });

  it("says the terms and votes in the window while open, in the top bar while minimized", () => {
    const state = table();
    openReferendum(state).termsLabel = "3 pool damage";
    const open = screen(state, null);
    expect(windowHtml(open)).toContain("not cast (on the table)");
    expect(now(open)).not.toContain(`class="facts"`);
    expect(windowHtml(open)).not.toContain("tracker");
    // The card is named in the title, not again in a line about the step.
    expect(windowHtml(open)).not.toContain("trackline");
    const min = screen(state, null, { stageWindowMin: stageWindowKey(state) });
    expect(now(min)).toContain("3 pool damage · 0 for, 0 against · Would fail");
  });

  it("draws every covered option as a button with the same option id", () => {
    const state = table();
    state.frames.push(combatFrame());
    const dp = decision([ability("ability:Rötschreck Ward:loc1:", "loc1")]);
    const win = windowHtml(screen(state, dp));
    expect(win).toContain(`data-opt="ability:Rötschreck Ward:loc1:"`);
    // Its label names the card; the group says what kind of choice it is.
    expect(win).toContain("Play or use a card");
  });
});

/** The open window's markup, or "" when none is drawn. */
function windowHtml(html: string): string {
  const at = html.indexOf(`<section class="stagewin`);
  return at < 0 ? "" : html.slice(at, html.indexOf("</section>", at));
}

const count = (html: string, part: string): number => html.split(part).length - 1;

describe("the decision bar in the window (3.10)", () => {
  const pass = { id: "pass", kind: "pass", label: "Pass" } as LegalOption;

  it("is the window's footer while it's open, once on the page", () => {
    for (const frame of [combatFrame(), referendumFrame()]) {
      const state = table();
      state.frames.push(frame);
      const html = screen(state, decision([pass]));
      expect(count(html, `id="decision"`)).toBe(1);
      const foot = windowHtml(html).split(`class="swfoot"`)[1] ?? "";
      expect(foot).toContain(`id="decision"`);
      expect(foot).toContain(`data-opt="pass"`);
      // The hand stays where it was, without the bar.
      const bottom = html.slice(html.indexOf(`<div class="bottom">`), html.indexOf("<aside"));
      expect(bottom).toContain(`id="hand"`);
      expect(bottom).not.toContain(`id="decision"`);
    }
  });

  it("goes back under the hand when the window is minimized", () => {
    const state = table();
    state.frames.push(combatFrame());
    const key = stageWindowKey(state);
    const html = screen(state, decision([ability("a1", "loc1"), pass]), { stageWindowMin: key });
    expect(windowHtml(html)).toBe("");
    expect(count(html, `id="decision"`)).toBe(1);
    expect(html.indexOf(`id="decision"`)).toBeGreaterThan(html.indexOf(`<div class="bottom">`));
    // Outside the minion phase the table card's choice is listed too.
    expect(count(html.slice(html.indexOf(`<div class="bottom">`)), `data-opt="a1"`)).toBe(1);
  });

  it("carries the bars that stand in for the buttons", () => {
    const state = table();
    state.frames.push(combatFrame());
    const dp = decision([ability("a1", "loc1"), pass]);
    const variants: Array<[Partial<RenderInput>, string]> = [
      [{ holdDecision: true }, "your decision appears when the events"],
      [{ waitingFor: "Bob" }, "is deciding"],
      [{ thinking: true }, "is deciding"],
    ];
    for (const [extra, words] of variants) {
      const html = screen(state, dp, extra);
      expect(count(html, `id="decision"`)).toBe(1);
      expect(windowHtml(html)).toContain(words);
      // Not answerable now, so no option anywhere in the window.
      expect(windowHtml(html)).not.toContain("data-opt=");
    }
  });

  it("draws every option on a table card once, in the footer, under what it does", () => {
    const state = table();
    state.frames.push(combatFrame());
    const options = [
      ability("a1", "gun1"),
      ability("a2", "loc1"),
      ability("a3", "V1"),
      ability("a4", "W"),
      { id: "block:N", kind: "declareBlock", label: "N blocks", minion: "N" } as unknown as LegalOption,
      pass,
    ];
    const win = windowHtml(screen(state, decision(options)));
    const foot = win.split(`class="swfoot"`)[1] ?? "";
    for (const o of options) {
      expect(count(win, `data-opt="${o.id}"`), o.id).toBe(1);
      expect(foot).toContain(`data-opt="${o.id}"`);
    }
    for (const label of ["Play or use a card", "Block with"]) {
      expect(count(foot, `<div class="olabel">${label}</div>`), label).toBe(1);
    }
    // No signpost to the cards the window covers.
    expect(win).not.toContain("click a lit card on the table");
    // An option whose label doesn't name its card says which card it is.
    expect(foot).toContain("On Rötschreck Ward");
  });

  it("puts a covered vampire's vote with the other votes", () => {
    const state = table();
    openReferendum(state);
    const vote = (source: string): LegalOption =>
      ({ id: `vote:${source}:for`, kind: "castVote", label: `${source}: 2 votes for`, source, count: 2, inFavor: true }) as LegalOption;
    const win = windowHtml(screen(state, decision([vote("edge"), vote("V1"), pass])));
    expect(count(win, `<div class="olabel">Vote for</div>`)).toBe(1);
    expect(count(win, `data-opt="vote:edge:for"`)).toBe(1);
    expect(count(win, `data-opt="vote:V1:for"`)).toBe(1);
  });

  it("points down at the hand from the window, and up from under it", () => {
    const state = table();
    state.frames.push(combatFrame());
    state.seats[0]!.hand.push({ id: "h0", name: "Immortal Grapple" });
    const play = { id: "p:h0", kind: "playCard", card: "h0", name: "Immortal Grapple", label: "Play", params: {} };
    // A combat window that draws no row of playable cards, so the hint shows.
    const dp = { ...decision([play as unknown as LegalOption, pass]), window: "combat.endOfRound" } as DecisionPoint;
    expect(screen(state, dp)).toContain("in your hand ↓");
    // Under the hand, the lit hand is directly above, so no arrow is needed.
    expect(screen(state, dp, { stageWindowMin: stageWindowKey(state) })).toContain(
      "Click or drag a lit card in your hand.",
    );
  });
});

describe("cards in the window (3.10)", () => {
  it("draws a locked combatant and a locked card on it upright, and says Locked", () => {
    const state = table();
    const v1 = state.seats[0]!.minions[0]!;
    v1.locked = true;
    v1.attached[0]!.locked = true;
    state.seats[1]!.minions[0]!.locked = false;
    state.frames.push(combatFrame());
    const win = windowHtml(screen(state, null));
    expect(win).not.toMatch(/class="scanwrap[^"]*\blocked\b/);
    expect(count(win, `class="swlock">Locked<`)).toBe(2);
    expect(win).toContain(`class="swatt islocked"`);
  });

  it("sizes every scan through --cw and --ch, never a bare width", () => {
    // A width alone leaves the height at the default, which crops the card.
    const css = readFileSync(new URL("../../src/ui/style.css", import.meta.url), "utf8");
    const rules = [...css.matchAll(/([^{}]*\.scanwrap[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, selector, body] of rules) {
      const fromVars = body!.replace("width: var(--cw); height: var(--ch);", "");
      if (/\.scan(\.[a-z]+)?\s*$/.test(selector!)) continue; // the image inside
      expect(fromVars, selector).not.toMatch(/(^|[;\s])(width|height):/);
    }
  });
});

function screen(
  state: GameState,
  dp: DecisionPoint | null,
  extra: Partial<RenderInput> = {},
): string {
  return render({
    state,
    dp,
    eventFilter: "",
    canUndo: false,
    canRewind: true,
    omniscient: true,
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
    ashOpen: null,
    canLeave: false,
    canChat: false,
    canModerate: false,
    moderation: null,
    chatColor: "#c9a227",
    chatSettingsOpen: false,
    emojiOpen: false,
    emojiCategory: "vtes",
    ...extra,
  } as RenderInput);
}
