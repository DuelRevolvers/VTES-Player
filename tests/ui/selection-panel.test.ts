/**
 * The selection panel (docs/selection-panel-design.md): one row for each
 * player, minion, or card, in place of a button for each combination.
 *
 * Every decision here is one the ENGINE raised, so the shapes the panel
 * looks for are the shapes that it's given. `render()` is a pure function of
 * the state and the decision, so the screen is asserted on its markup.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DecisionPoint, GameState, LegalOption, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { redactFor } from "../../src/engine/agent.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { exitOption } from "../../src/ui/bars.ts";
import { guardMs } from "../../src/ui/misclick.ts";
import { hintPanelMarkup, render, type RenderInput } from "../../src/ui/render.ts";
import {
  autoSelection,
  canAdd,
  changeDraft,
  draftOf,
  draftStatus,
  optionFor,
  rowResult,
  selectionModel,
  selectionsOf,
  type Draft,
  type Selection,
  type SelectionContext,
  type SelectionModel,
} from "../../src/ui/selection.ts";
import { openSelection, selectionView, type SelectionView } from "../../src/ui/selectionpanel.ts";
import { staleScrolls } from "../../src/ui/viewstate.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

// ---------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

/** `card` is called by Alice's V1, up to its terms. */
function called(card: string, setUp: (state: GameState) => void): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.seats[0]!.hand.push({ id: "pol", name: card });
  setUp(state);
  const engine = new VtesEngine(state, testRegistry);
  const passes: Array<[string, string]> = [["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"]];
  runTrace(engine, [["Alice", `play:${card}`], ...passes, ...passes, ...passes, ...passes]);
  expect(engine.decision()!.window).toBe("referendum.terms");
  return { state, engine };
}

/** Pass to the end of the referendum, which Alice votes for. */
function resolve(engine: VtesEngine, state: GameState): void {
  for (let i = 0; i < 60 && state.frames.some((f) => f.kind === "referendum"); i++) {
    const dp = engine.decision();
    if (!dp) return;
    const pick = dp.options.find((o) => o.id === "vote:caller:for") ?? exitOption(dp) ?? dp.options[0]!;
    engine.choose(pick.id);
  }
}

const poolOf = (state: GameState): Record<string, number> =>
  Object.fromEntries(state.seats.map((s) => [s.id, s.pool]));

const empiresFall = () =>
  called("Empires Fall", (state) => {
    Object.assign(find(state, "V1"), { sect: "sabbat" });
    // Bob's is ready. Carol's is as big, and in torpor.
    Object.assign(find(state, "W"), { name: "Aelswith", capacity: 9 });
    state.seats[2]!.minions.push(makeMinion("T", "Carol", { capacity: 9, inTorpor: true }));
  });

const expulsion = () =>
  called("Expulsion", (state) => {
    Object.assign(find(state, "V1"), { title: "prince", titleCity: "Chicago", sect: "camarilla" });
    Object.assign(find(state, "W"), { name: "Aelswith", clan: "Malkavian", capacity: 9, locked: true });
  });

function attach(state: GameState, minion: string, id: string, name: string): void {
  const h = testRegistry[name]!;
  find(state, minion).attached.push({
    card: { id, name },
    controller: find(state, minion).controller,
    locked: false,
    usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) },
    tags: [...(h.permanentTags ?? [])],
  });
}

/** Alice's V1 may take cards from V2 and from T3, who is in torpor. */
function equipment(cards: ReadonlyArray<[minion: string, id: string, name: string]>): {
  state: GameState;
  dp: DecisionPoint;
} {
  const state = threeSeatGame();
  state.seats[0]!.minions.push(makeMinion("V2", "Alice"), makeMinion("T3", "Alice", { inTorpor: true }));
  for (const [minion, id, name] of cards) attach(state, minion, id, name);
  return { state, dp: new VtesEngine(state, testRegistry).decision()! };
}

const TWO_SOURCES = [
  ["V2", "gun", ".44 Magnum"],
  ["V2", "jacket", "Flak Jacket"],
  ["T3", "laptop", "Laptop Computer"],
] as const;

/** A referendum's terms, as its handler lists them. */
function termsOf(card: string, state: GameState): DecisionPoint {
  const handler = testRegistry[card]!;
  const frame = {
    kind: "referendum",
    actionId: "a1",
    caller: "Alice",
    callingMinion: "V1",
    cardName: card,
    cardInstanceId: "pol",
    variant: "political",
    step: "terms",
    terms: {},
    votes: [],
    voteGrants: {},
    usedSources: [],
    played: [],
    bloodHuntTarget: null,
    cycle: { order: ["Alice", "Bob", "Carol"], cursor: 0, passes: 0 },
    ...(handler.referendumSeats ? { seatMap: handler.referendumSeats } : {}),
  } as unknown as Parameters<NonNullable<typeof handler.referendumTerms>>[0];
  state.frames.push(frame);
  const options = handler.referendumTerms!(frame, state);
  return { seat: "Alice", window: "referendum.terms", seq: 1, options } as DecisionPoint;
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

function modelOf(dp: DecisionPoint, state: GameState, contextKey: string | null = null): SelectionModel {
  const [selection, ...others] = selectionsOf(dp);
  expect(others).toEqual([]);
  return selectionModel(selection!, dp, state, "Alice", contextKey);
}

const rowsOf = (model: SelectionModel) => model.groups.flatMap((g) => g.rows);
const row = (model: SelectionModel, id: string) => rowsOf(model).find((r) => r.id === id)!;

function screen(state: GameState, dp: DecisionPoint | null, over: Partial<RenderInput> = {}): string {
  return render({
    state,
    dp,
    eventFilter: "",
    canUndo: false,
    canRewind: true,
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

const view = (key: string, draft: Draft, over: Partial<SelectionView> = {}): SelectionView => ({
  key,
  shown: true,
  draft,
  context: null,
  ...over,
});

const confirmOf = (html: string): string => /<button[^>]*id="sel-confirm"[^>]*>/.exec(html)?.[0] ?? "";

/** The option's draft, put together one click at a time the way a person
 *  does it. Fails at the first click that the panel would refuse. */
function clickTo(ctx: SelectionContext, draft: Draft): Draft {
  let now: Draft = {};
  for (const [id, n] of Object.entries(draft)) {
    for (let i = 0; i < n; i++) {
      expect(canAdd(ctx, now, id), `add ${id}`).toBe(true);
      now = changeDraft(ctx, now, id, 1);
    }
  }
  return now;
}

/** EVERY LEGAL OPTION CAN BE REACHED: from a draft, or as a button. */
function expectReachable(dp: DecisionPoint, state: GameState, card: string | null = null): void {
  const selections = selectionsOf(dp);
  const html = screen(state, dp, {
    listOpen: true,
    selectedCard: card,
    ...(autoSelection(dp) ? {} : { selection: null }),
  });
  for (const o of dp.options) {
    const own = selections.filter((s) => s.options.has(o.id));
    if (own.length === 0) {
      expect(html, `button for ${o.id}`).toContain(`data-opt="${o.id}"`);
      continue;
    }
    expect(own).toHaveLength(1);
    const at = draftOf(own[0]!, o.id)!;
    const ctx = own[0]!.contexts.find((c) => c.key === at.context)!;
    expect(optionFor(ctx, clickTo(ctx, at.draft))).toBe(o.id);
    // And never as a button beside the panel or the tile that opens it.
    expect(html).not.toContain(`data-opt="${o.id}"`);
  }
  for (const s of selections) {
    const opener = html.includes(`data-selopen="${s.key}"`);
    expect(opener || autoSelection(dp) === s || autoSelection(dp)?.key === s.key, `a way to open ${s.key}`).toBe(true);
  }
}

// ---------------------------------------------------------------------------

describe("what a chosen Methuselah burns", () => {
  it("Empires Fall: the panel's amounts are what the referendum burns", () => {
    const { state, engine } = empiresFall();
    const model = modelOf(engine.decision()!, state);
    expect(model.name).toBe("Empires Fall");
    expect(model.question).toBe("Which Methuselahs are chosen?");
    expect(model.rule).toBe(
      "Choose one or more. Each burns 1 pool, or 4 with a ready vampire of capacity 8 or more.",
    );
    expect(rowsOf(model).map((r) => [r.name, r.tag, r.sub, r.amount])).toEqual([
      ["You", null, "No ready vampire of capacity 8 or more", -1],
      ["Bob", "your prey", "Controls Aelswith, capacity 9", -4],
      // In torpor isn't ready.
      ["Carol", "your predator", "No ready vampire of capacity 8 or more", -1],
    ]);
    const all: Draft = { Alice: 1, Bob: 1, Carol: 1 };
    expect(rowResult(row(model, "Bob"), all, false)).toEqual({ text: "Burns 4 pool", detail: "10 → 6" });
    const status = draftStatus(model, all);
    expect(status.summary).toBe("You burn 1, Bob burns 4, Carol burns 1 pool.");

    const before = poolOf(state);
    engine.choose(status.option!);
    resolve(engine, state);
    const after = poolOf(state);
    for (const r of rowsOf(model)) expect(after[r.id]! - before[r.id]!, r.id).toBe(r.amount);
  });

  it("the referendum still burns in the order that its terms name", () => {
    const { state, engine } = empiresFall();
    engine.choose("terms:Alice,Bob,Carol");
    const from = state.eventLog.length;
    resolve(engine, state);
    const burned = state.eventLog.slice(from).filter((e) => e.type === "PoolBurned");
    expect(burned.map((e) => (e.type === "PoolBurned" ? [e.seat, e.amount] : null))).toEqual([
      ["Alice", 1],
      ["Bob", 4],
      ["Carol", 1],
    ]);
  });

  it("says ousted at 0", () => {
    const { state, engine } = empiresFall();
    state.seats[1]!.pool = 4;
    const model = modelOf(engine.decision()!, state);
    expect(rowResult(row(model, "Bob"), {}, false)).toEqual({ text: "Burns 4 pool", detail: "4 → 0, ousted" });
  });

  it("Eat the Rich: a ready titled vampire makes it 4", () => {
    const { state, engine } = called("Eat the Rich", (s) => {
      Object.assign(find(s, "V1"), { sect: "anarch" });
      Object.assign(find(s, "W"), { title: "prince", titleCity: "Chicago" });
    });
    const model = modelOf(engine.decision()!, state);
    expect(model.rule).toBe("Choose one or more. Each burns 1 pool, or 4 with a ready titled vampire.");
    expect(row(model, "Bob")).toMatchObject({ sub: "Controls W, a titled vampire", amount: -4 });
    expect(row(model, "Carol")).toMatchObject({ sub: "No ready titled vampire", amount: -1 });
    const before = poolOf(state);
    engine.choose(draftStatus(model, { Bob: 1, Carol: 1 }).option!);
    resolve(engine, state);
    expect(before["Bob"]! - state.seats[1]!.pool).toBe(4);
    expect(before["Carol"]! - state.seats[2]!.pool).toBe(1);
  });

  it("Finding the Path: at least half, and the others gain", () => {
    const state = threeSeatGame();
    const dp = termsOf("Finding the Path", state);
    const model = modelOf(dp, state);
    expect(model.rule).toBe("Choose two or more. Each burns 1 pool. Each of the others gains 1 pool.");
    expect(draftStatus(model, {})).toMatchObject({ summary: "Select at least two Methuselahs.", option: null });
    // One is a step on the way, and can't be confirmed.
    expect(draftStatus(model, { Bob: 1 })).toMatchObject({
      summary: "Bob burns 1 pool. Select at least two Methuselahs.",
      option: null,
    });
    expect(draftStatus(model, { Bob: 1, Carol: 1 }).option).toBe("terms:Bob,Carol");
    expect(rowResult(row(model, "Alice"), { Bob: 1, Carol: 1 }, false)).toEqual({
      text: "Gains 1 pool",
      detail: "10 → 11",
    });
    expect(rowResult(row(model, "Bob"), { Bob: 1, Carol: 1 }, false)!.text).toBe("Burns 1 pool");
  });
});

describe("Expulsion: up to two minions", () => {
  it("zero, one, and two are each an option, and a third can't be added", () => {
    const { state, engine } = expulsion();
    const model = modelOf(engine.decision()!, state);
    expect(model.rule).toMatch(/^Choose up to two\. They can’t play reaction cards/);
    expect(model.groups.map((g) => [g.label, g.note, g.rows.map((r) => r.id)])).toEqual([
      ["You", null, ["V1"]],
      ["Bob", "your prey", ["W", "M"]],
      ["Carol", "your predator", ["N"]],
    ]);
    expect(row(model, "W")).toMatchObject({ name: "Aelswith", sub: "Malkavian, capacity 9, locked", scan: "Aelswith" });

    expect(draftStatus(model, {})).toEqual({
      summary: "No minion is chosen. You can confirm this.",
      note: "",
      option: "terms:none",
    });
    expect(draftStatus(model, { W: 1 })).toMatchObject({ summary: "Aelswith.", option: "terms:W" });
    const two = { W: 1, N: 1 };
    expect(draftStatus(model, two)).toEqual({
      summary: "Aelswith, N.",
      note: "Two of two selected. To change one, clear it first.",
      option: "terms:W,N",
    });
    expect(changeDraft(model.context, two, "M", 1)).toEqual(two);
    expect(changeDraft(model.context, two, "W", -1)).toEqual({ N: 1 });
  });

  it("a face-down minion shows no name and no scan", () => {
    const { state, engine } = expulsion();
    find(state, "M").name = "";
    const html = screen(state, engine.decision());
    expect(html).toContain("A face-down card");
    expect(row(modelOf(engine.decision()!, state), "M").scan).toBeNull();
  });

  it("the misclick guard holds a Confirm that is on from the start", () => {
    const { state, engine } = expulsion();
    const dp = engine.decision()!;
    expect(guardMs(dp)).toBeGreaterThan(0);
    const held = screen(state, dp, { guard: { remainingMs: 900, totalMs: 1500 } });
    expect(confirmOf(held)).toMatch(/disabled data-guard/);
    expect(held).toContain("guardbar");
    expect(confirmOf(screen(state, dp))).not.toContain("disabled");
    // Every other panel's Confirm waits for a selection anyway.
    expect(guardMs(empiresFall().engine.decision())).toBe(0);
  });
});

describe("equipment from another minion", () => {
  it("one source at a time, and the summary says why", () => {
    const { state, dp } = equipment(TWO_SOURCES.map((x) => [...x]));
    const s = selectionsOf(dp).find((x) => x.actor === "V1")!;
    const model = selectionModel(s, dp, state, "Alice");
    expect(model.name).toBe("V1: equip from another minion");
    expect(model.question).toBe("Which equipment does V1 take?");
    expect(model.groups.map((g) => [g.label, g.rows.map((r) => [r.name, r.sub])])).toEqual([
      ["On V2", [[".44 Magnum", "Weapon: gun"], ["Flak Jacket", "Equipment"]]],
      ["On T3", [["Laptop Computer", "Equipment"]]],
    ]);
    expect(draftStatus(model, {}).summary).toBe("Select at least one card.");
    expect(canAdd(model.context, { gun: 1 }, "laptop")).toBe(false);
    expect(draftStatus(model, { gun: 1 })).toEqual({
      summary: ".44 Magnum.",
      note: "All the equipment must come from one minion. To take from the other minion, clear your selection.",
      option: "equip:V1:V2:gun",
    });
    expect(draftStatus(model, { jacket: 1, gun: 1 }).option).toBe("equip:V1:V2:gun,jacket");
  });

  it("two cards that say 'only one' are never together", () => {
    const { state, dp } = equipment([["V2", "heli", "Helicopter"], ["V2", "truck", "Delivery Truck"], ["V2", "lap", "Laptop Computer"]]);
    const s = selectionsOf(dp).find((x) => x.actor === "V1")!;
    const model = selectionModel(s, dp, state, "Alice");
    expect(canAdd(model.context, { heli: 1 }, "truck")).toBe(false);
    expect(draftStatus(model, { heli: 1 }).note).toBe("One minion can’t have the gray card and what you selected.");
  });

  it("the acting minion's menu has one tile for it, and nothing opens by itself", () => {
    const { state, dp } = equipment(TWO_SOURCES.map((x) => [...x]));
    const html = screen(state, dp, { selectedCard: "V1" });
    expect(html).toContain(`data-selopen="equip:V1"`);
    expect(html).toContain("Equip from another minion");
    expect(html).not.toContain(`data-opt="equip:`);
    expect(html).toContain(`data-opt="hunt:V1"`);
    expect(html).not.toContain(`id="sel-panel"`);

    const open = screen(state, dp, { selection: view("equip:V1", { gun: 1 }) });
    expect(open).toContain(`id="sel-panel"`);
    expect(open).toContain("Hide panel");
    // Hidden, the draft is one click away again.
    const hidden = screen(state, dp, { selection: view("equip:V1", { gun: 1 }, { shown: false }) });
    expect(hidden).not.toContain(`id="sel-panel"`);
    expect(hidden).toContain("Your selection is kept");
  });

  it("with one possible card, the plain button stays", () => {
    const { state, dp } = equipment([["V2", "gun", ".44 Magnum"], ["T3", "lap", "Laptop Computer"]]);
    expect(selectionsOf(dp)).toEqual([]);
    const html = screen(state, dp, { selectedCard: "V1" });
    expect(html).toContain(`data-opt="equip:V1:V2:gun"`);
    expect(html).not.toContain("data-selopen");
  });
});

describe("allocations (the old dialog)", () => {
  const kine = (state = threeSeatGame()) => ({ state, dp: termsOf("Kine Resources Contested", state) });

  it("a row for each player, and only an exact, legal split can be confirmed", () => {
    const { state, dp } = kine();
    const model = modelOf(dp, state);
    expect(model.question).toBe("How are the 4 points allocated?");
    expect(model.rule).toBe(
      "Allocate 4 points among two or more Methuselahs. Each burns 1 pool for each point.",
    );
    expect(rowsOf(model).map((r) => [r.name, r.sub])).toEqual([["You", "10 pool"], ["Bob", "10 pool"], ["Carol", "10 pool"]]);
    expect(draftStatus(model, { Bob: 2, Carol: 1 })).toEqual({
      summary: "Bob burns 2, Carol burns 1. 1 of 4 points left to allocate.",
      note: "",
      option: null,
    });
    expect(rowResult(row(model, "Bob"), { Bob: 2 }, true)!.text).toBe("10 → 8 pool");
    expect(draftStatus(model, { Bob: 3, Carol: 1 })).toEqual({
      summary: "Bob burns 3, Carol burns 1. All 4 points allocated.",
      note: "",
      option: "terms:Bob=3,Carol=1",
    });
    // Two or more: the fourth point can't go to Bob, and the panel says why.
    expect(canAdd(model.context, { Bob: 3 }, "Bob")).toBe(false);
    expect(draftStatus(model, { Bob: 3 }).note).toBe("The points must go to at least two Methuselahs.");
    expect(optionFor(model.context, { Bob: 4 })).toBeNull();
    expect(changeDraft(model.context, { Bob: 3, Carol: 1 }, "Alice", 1)).toEqual({ Bob: 3, Carol: 1 });
  });

  it("the bar has none of the splits, and its Confirm follows the draft", () => {
    const { state, dp } = kine();
    const short = screen(state, dp, { selection: view("chooseTerms:alloc", { Bob: 1 }) });
    expect(short).not.toContain(`data-opt="terms:`);
    expect(short).toContain(`aria-label="One point more for Bob"`);
    expect(confirmOf(short)).toContain("disabled data-off");
    const right = screen(state, dp, { selection: view("chooseTerms:alloc", { Bob: 3, Carol: 1 }) });
    expect(confirmOf(right)).not.toContain("disabled");
  });

  it("Camarilla's Iron Fist: who gains is a separate choice, and each has its own splits", () => {
    const state = threeSeatGame();
    const dp = termsOf("Camarilla's Iron Fist", state);
    const [s] = selectionsOf(dp);
    expect(s!.contexts.map((c) => c.label)).toEqual(["Alice gains", "Bob gains", "Carol gains"]);
    const bob = s!.contexts[1]!;
    // "Other" is measured from the chosen one, who has no row.
    expect(bob.ids).toEqual(["Alice", "Carol"]);
    expect(bob.points).toBe(5);
    expect(optionFor(bob, { Alice: 3, Carol: 2 })).toBe("terms:Bob:Alice=3,Carol=2");
    expect(optionFor(s!.contexts[0]!, { Alice: 3, Carol: 2 })).toBeNull();

    const html = screen(state, dp, { selection: view(s!.key, { Alice: 3, Carol: 2 }, { context: bob.key }) });
    expect(html).toContain(`id="sel-ctx"`);
    expect(html).toContain(`<option value="${bob.key}" selected>Bob gains</option>`);
    expect(html).toContain(">You gain</option>");
    expect(confirmOf(html)).not.toContain("disabled");
  });

  it("Parity Shift: the points are pool gained, and the label leaves the split out", () => {
    const state = threeSeatGame();
    state.seats[1]!.pool = 14;
    const dp = termsOf("Parity Shift", state);
    const model = modelOf(dp, state);
    expect(model.context.label).toBe("Take 3 pool from Bob");
    // "Other": Bob, who loses the pool, has no row.
    expect(model.rule).toBe("Allocate 3 points among one or more other Methuselahs. Each gains 1 pool for each point.");
    expect(draftStatus(model, { Alice: 3 })).toMatchObject({
      summary: "You gain 3. All 3 points allocated.",
      option: "terms:Bob:Alice=3",
    });
    expect(screen(state, dp)).toContain("Take 3 pool from Bob");
  });
});

describe("cards from your library (Black Market Cache)", () => {
  function search(): { state: GameState; dp: DecisionPoint } {
    const state = threeSeatGame();
    const turn = state.frames[0]!;
    if (turn.kind === "turn") Object.assign(turn, { phase: "master", masterActionsLeft: 1, masterActions: 1 });
    state.seats[0]!.permanents.push({
      card: { id: "bmc", name: "Black Market Cache" },
      controller: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [],
    });
    state.seats[0]!.library.push(
      { id: "l1", name: ".44 Magnum" },
      { id: "l2", name: "Assault Rifle" },
      { id: "l3", name: "Conditioning" },
    );
    state.frames.push({
      kind: "choice", seat: "Alice", cardName: "Black Market Cache", cardId: "bmc", key: "searchStore",
      params: {}, optional: false,
    });
    return { state, dp: new VtesEngine(state, testRegistry).decision()! };
  }

  it("names the cards it may take, and nothing else in the library", () => {
    const { state, dp } = search();
    // As the player sees it: their own library is face down.
    const seen = redactFor(state, "Alice");
    const model = modelOf(dp, seen);
    expect(model.name).toBe("Black Market Cache");
    expect(rowsOf(model).map((r) => r.name)).toEqual([".44 Magnum", "Assault Rifle"]);
    expect(draftStatus(model, {}).option).toBe("choice:Black Market Cache:bmc:searchStore:none");
    expect(draftStatus(model, { l1: 1, l2: 1 }).option).toBe("choice:Black Market Cache:bmc:searchStore:l1,l2");
    expectReachable(dp, seen);
  });
});

describe("what is a selection", () => {
  it("choosing one Methuselah stays a row of buttons", () => {
    const state = threeSeatGame();
    const dp = termsOf("Screw the Masquerade!", state);
    expect(selectionsOf(dp)).toEqual([]);
    expect(screen(state, dp)).toContain(`data-opt="terms:Bob"`);
  });

  it("a decision with none has no panel", () => {
    const dp = { seat: "Alice", window: "turn.master", seq: 3, options: [{ id: "pass", kind: "pass", label: "Pass" }] } as DecisionPoint;
    const html = screen(threeSeatGame(), dp, { selection: view("chooseTerms:alloc", {}) });
    expect(html).not.toContain("sel-panel");
    expect(html).not.toContain("data-selopen");
  });

  it("a second option for one draft stays a button", () => {
    const o = (id: string, seats: string): LegalOption =>
      ({ id, kind: "chooseTerms", label: id, params: { seats } }) as LegalOption;
    const dp = { seat: "Alice", window: "referendum.terms", seq: 1, options: [o("a", "Bob,Carol"), o("b", "Carol,Bob")] } as DecisionPoint;
    const [s] = selectionsOf(dp);
    expect([...s!.options]).toEqual(["a"]);
    expect(screen(threeSeatGame(), dp)).toContain(`data-opt="b"`);
  });
});

describe("opening, hiding, and keeping the draft", () => {
  it("opens by itself when nothing else is on offer, over a referendum window too", () => {
    const { state, engine } = empiresFall();
    const dp = engine.decision()!;
    expect(autoSelection(dp)?.key).toBe("chooseTerms:seats");
    const html = screen(state, dp);
    expect(html).toContain(`id="sel-panel"`);
    expect(html).toContain("Choose in the panel over the table.");
    expect(html).toContain("Hide panel");
    // One decision bar, the one under the hand, though a window is open.
    expect(html).toContain("stagewin votewin");
    expect(html.match(/id="decision"/g)).toHaveLength(1);
  });

  it("the option that moves on keeps its button, and doesn't stop it opening", () => {
    const { state, engine } = empiresFall();
    const dp = engine.decision()!;
    const withPass = { ...dp, options: [...dp.options, { id: "pass", kind: "pass", label: "Pass" } as LegalOption] };
    const html = screen(state, withPass);
    expect(html).toContain(`id="sel-panel"`);
    expect(html).toContain(`data-opt="pass"`);
  });

  it("anything else on offer, and one tile opens it", () => {
    const { state, engine } = empiresFall();
    const dp = engine.decision()!;
    const other = { id: "terms:x", kind: "chooseTerms", label: "Something else", params: { x: "1" } } as LegalOption;
    const html = screen(state, { ...dp, options: [...dp.options, other] });
    expect(html).not.toContain(`id="sel-panel"`);
    expect(html).toContain(`data-selopen="chooseTerms:seats"`);
    expect(html).not.toContain(`data-opt="terms:Bob`);
    expect(html).toContain(`data-opt="terms:x"`);
  });

  it("hiding keeps the draft; showing brings it back", () => {
    const { state, engine } = empiresFall();
    const dp = engine.decision()!;
    const hidden = view("chooseTerms:seats", { Bob: 1 }, { shown: false });
    const html = screen(state, dp, { selection: hidden });
    expect(html).not.toContain(`id="sel-panel"`);
    expect(html).toContain("The panel is hidden. Your selection is kept.");
    expect(html).toContain("Show panel");
    expect(openSelection(hidden, "chooseTerms:seats")).toEqual({ ...hidden, shown: true });
    expect(openSelection(hidden, "equip:V1").draft).toEqual({});
  });

  it("a draft lasts through a repaint and goes with its decision", () => {
    const { state, engine } = empiresFall();
    const dp = engine.decision()!;
    const keep = { seq: dp.seq, view: view("chooseTerms:seats", { Bob: 1 }) };
    // A repaint asks again, for the same decision.
    expect(selectionView(keep, { ...dp })).toBe(keep.view);
    expect(screen(state, dp, { selection: selectionView(keep, dp) })).toMatch(/data-selrow="Bob"[^>]*aria-pressed="true"/);
    const next = { ...dp, seq: dp.seq + 1 };
    expect(selectionView(keep, next)!.draft).toEqual({});
    expect(selectionView(keep, null)).toBeNull();
    expect(staleScrolls(dp.seq, dp.seq + 1)).toContain("sel-rows");
    expect(staleScrolls(dp.seq, dp.seq)).toEqual([]);
  });

  it("only the deciding player sees it", () => {
    const { state, engine } = empiresFall();
    const dp = engine.decision()!;
    const draft = { selection: view("chooseTerms:seats", { Bob: 1 }) };
    expect(screen(state, dp, { ...draft, waitingFor: "Alice", localSeat: "Bob" })).not.toContain("sel-panel");
    expect(screen(state, dp, { ...draft, thinking: true })).not.toContain("sel-panel");
    expect(screen(state, dp, { ...draft, holdDecision: true })).not.toContain("sel-panel");
  });

  it("rows are buttons, and a gray one keeps the focus", () => {
    const { state, engine } = expulsion();
    const html = screen(state, engine.decision(), { selection: view("chooseTerms:minions", { W: 1, N: 1 }) });
    const gray = /<button[^>]*data-selrow="M"[^>]*>/.exec(html)![0];
    expect(gray).toContain(`aria-disabled="true"`);
    expect(gray).not.toMatch(/ disabled/);
    expect(gray).toContain(`data-selfocus="row:M"`);
    expect(gray).not.toContain("data-opt");
  });

  it("the loop keeps the focus and scroll, and leaves Space to the panel's buttons", () => {
    const loop = readFileSync(new URL("../../src/ui/loop.ts", import.meta.url), "utf8");
    expect(loop).toContain(`"sel-rows"`);
    expect(loop).toContain("[data-selfocus=\"${CSS.escape(selectionFocus)}\"]");
    expect(loop).toContain("#handview, [data-selfocus]");
    expect(loop).toContain("#sel-confirm[data-guard]");
  });
});

describe("hints and the tutorial", () => {
  const hintOf = (picked: string) => ({ hint: { entries: null, picked } });

  it("outlines the rows of the option, then Confirm", () => {
    const { state, engine } = empiresFall();
    const dp = engine.decision()!;
    const html = screen(state, dp, hintOf("terms:Bob,Carol"));
    expect(html).toMatch(/class="selrow hinted"\s+data-selrow="Bob"/);
    expect(html).toMatch(/class="selrow"\s+data-selrow="Alice"/);
    const ready = screen(state, dp, { ...hintOf("terms:Bob,Carol"), selection: view("chooseTerms:seats", { Carol: 1, Bob: 1 }) });
    expect(confirmOf(ready)).toContain("hinted");
    const hidden = screen(state, dp, { ...hintOf("terms:Bob"), selection: view("chooseTerms:seats", {}, { shown: false }) });
    expect(hidden).toMatch(/seltoggle hinted/);
  });

  it("says how many points, and which choice comes first", () => {
    const state = threeSeatGame();
    const dp = termsOf("Camarilla's Iron Fist", state);
    const first = screen(state, dp, hintOf("terms:Bob:Alice=3,Carol=2"));
    expect(first).toContain(`class="selctx hinted"`);
    const there = screen(state, dp, {
      ...hintOf("terms:Bob:Alice=3,Carol=2"),
      selection: view("chooseTerms:alloc", {}, { context: "chosen=Bob" }),
    });
    expect(there).toContain("hint: 3");
  });

  it("the hint list says where the option is", () => {
    const { engine } = empiresFall();
    const entry = [{ id: "terms:Bob", label: "Choose: Bob", bar: 1 }] as unknown as Parameters<typeof hintPanelMarkup>[1];
    expect(hintPanelMarkup(engine.decision()!, entry, null, new Set())).toContain("the panel over the table");
  });

  it("equipment: the tile in the minion's menu is outlined", () => {
    const { state, dp } = equipment(TWO_SOURCES.map((x) => [...x]));
    const html = screen(state, dp, { ...hintOf("equip:V1:V2:gun,jacket"), selectedCard: "V1" });
    expect(html).toMatch(/class="opt selopen hinted"/);
  });
});

describe("every legal option can be reached", () => {
  it("in the decisions that the engine raised", () => {
    for (const { state, engine } of [empiresFall(), expulsion()]) expectReachable(engine.decision()!, state);
    const { state, dp } = equipment(TWO_SOURCES.map((x) => [...x]));
    const seen: Selection[] = selectionsOf(dp);
    // V2 can take only T3's one card, so V2 keeps the plain button.
    expect(seen.map((s) => s.key)).toEqual(["equip:V1"]);
    expect(screen(state, dp, { selectedCard: "V2" })).toContain(`data-opt="equip:V2:T3:laptop"`);
    for (const s of seen) {
      for (const id of s.options) {
        const at = draftOf(s, id)!;
        expect(optionFor(s.contexts[0]!, clickTo(s.contexts[0]!, at.draft))).toBe(id);
      }
      expect(screen(state, dp, { selectedCard: s.actor })).toContain(`data-selopen="${s.key}"`);
    }
  });

  it("in every built card's referendum terms", () => {
    const kinds = new Set<string>();
    let decisions = 0;
    for (const { name } of cardSpecs) {
      if (!testRegistry[name]?.referendumTerms) continue;
      const state = threeSeatGame();
      state.seats[1]!.pool = 14;
      Object.assign(find(state, "V1"), { clan: "Brujah", sect: "camarilla", title: "prince", titleCity: "Chicago" });
      Object.assign(find(state, "W"), { clan: "Brujah", sect: "sabbat" });
      const dp = termsOf(name, state);
      if (dp.options.length === 0) continue;
      decisions += 1;
      for (const s of selectionsOf(dp)) kinds.add(s.list);
      expectReachable(dp, state);
    }
    expect(decisions).toBeGreaterThan(10);
    expect([...kinds].sort()).toEqual(["alloc", "minions", "seats"]);
  });
});
