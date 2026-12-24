/**
 * The hand play menu (src/ui/handmenu.ts): every tool the engine offers is
 * in it once, Done is always on screen, and nothing is named that the
 * engine's own label doesn't name.
 */

import { describe, expect, it } from "vitest";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, LegalOption } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import {
  type HandMenu,
  type HandMenuView,
  type HandRow,
  handMenu,
  handMenuClick,
  handMenuMarkup,
  resolveHandMenuView,
  searchHandMenu,
} from "../../src/ui/handmenu.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { render } from "../../src/ui/render.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const draw = { esc, cardImage: (name: string, cls: string): string => `<i class="scanwrap ${cls}">${esc(name)}</i>` };

const CARD = "Hand Menu: Card";
const TEXT = 'Do <this> & "that".';

function def(types: string[], mode: Partial<HandCardDef["modes"][number]> = {}): HandCardDef {
  return {
    name: CARD,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false, ...mode }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: TEXT,
  };
}

function game(d: HandCardDef): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: { [CARD]: d } };
  state.seats[0]!.hand = [{ id: "h1", name: CARD }, { id: "h2", name: "Conditioning" }];
  return state;
}

/** Plays h1 at the first chance and returns its open window. */
function openWindow(state: GameState, first: Array<[string, string]> = []): { engine: VtesEngine; dp: DecisionPoint } {
  const engine = new VtesEngine(state, registryFor(state, testRegistry));
  runTrace(engine, first);
  for (let i = 0; i < 200; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (dp.options.some((o) => o.id === `choice:${CARD}:h1:hand:done`)) return { engine, dp };
    const ids = dp.options.map((o) => o.id);
    const answer =
      ids.find((id) => id.startsWith(`play:${CARD}:`)) ??
      ["pass", "strike:hand", "press:end"].find((id) => ids.includes(id));
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids.join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** A bleed, and a modifier played in it: the widest window there is. */
function actionWindow(change: (state: GameState) => void = () => {}): { state: GameState; engine: VtesEngine; dp: DecisionPoint } {
  const state = game(def(["Action Modifier"]));
  change(state);
  return { state, ...openWindow(state, [["Alice", "bleed:V1"]]) };
}

function combatWindow(): { state: GameState; dp: DecisionPoint } {
  const state = game(def(["Combat"], { combat: { window: "chooseStrike", strike: true } }));
  const engine = new VtesEngine(state, registryFor(state, testRegistry));
  runTrace(engine, [["Alice", "bleed:V1"]]);
  for (let i = 0; i < 50 && !engine.decision()!.options.some((o) => o.id === "block:W"); i++) engine.choose("pass");
  engine.choose("block:W");
  return { state, dp: openWindow(state).dp };
}

function masterWindow(): { state: GameState; dp: DecisionPoint } {
  const state = game(def(["Master"]));
  const turn = state.frames[0];
  if (turn?.kind !== "turn") throw new Error("no turn frame");
  turn.phase = "master";
  turn.masterActionsLeft = 1;
  const [alice, bob] = [state.seats[0]!, state.seats[1]!];
  // The first replaces the played card (p. 7).
  alice.library = [
    { id: "l0", name: "Blood Doll" },
    { id: "l1", name: "Govern the Unaligned" },
    { id: "l2", name: "Deflection" },
  ];
  alice.crypt = [makeMinion("AC", "Alice", { name: "Alice Crypt" })];
  alice.uncontrolled = [{ card: makeMinion("AU", "Alice", { name: "Alice Sleeper" }), counters: 1 }];
  alice.ashHeap = [{ id: "a1", name: ".44 Magnum" }, { id: "a2", name: ".44 Magnum" }];
  bob.uncontrolled = [{ card: makeMinion("BU", "Bob", { name: "Bob Sleeper" }), counters: 2 }];
  bob.ashHeap = [{ id: "b1", name: ".44 Magnum" }];
  return { state, dp: openWindow(state).dp };
}

const rowsOf = (menu: HandMenu, category?: string): HandRow[] =>
  menu.categories.filter((c) => !category || c.id === category).flatMap((c) => c.groups.flatMap((g) => g.rows));
const modelIds = (menu: HandMenu): string[] => rowsOf(menu).flatMap((r) => r.buttons.map((b) => b.option.id));
const row = (menu: HandMenu, category: string, name: string): HandRow => {
  const hits = rowsOf(menu, category).filter((r) => r.name === name);
  expect(hits.map((r) => r.name), `${name} in ${category}`).toEqual([name]);
  return hits[0]!;
};
const texts = (r: HandRow): string[] => r.buttons.map((b) => b.text);
const open = (menu: HandMenu, change: Partial<HandMenuView> = {}): HandMenuView => ({
  ...resolveHandMenuView(menu, null),
  ...change,
});
const need = (dp: Pick<DecisionPoint, "seat" | "options">, state: GameState): HandMenu => {
  const menu = handMenu(dp, state);
  if (!menu) throw new Error("not a hand window");
  return menu;
};

const DONE = `data-opt="choice:${CARD}:h1:hand:done"`;

describe("the model", () => {
  it.each([
    ["action", actionWindow, ["blood", "pool", "lock", "damage", "action", "move", "look"]],
    ["combat", combatWindow, ["blood", "pool", "lock", "damage", "combat", "move", "look"]],
    ["master", masterWindow, ["blood", "pool", "lock", "damage", "move", "look"]],
  ] as const)("holds every option of a real %s window exactly once", (_name, build, has) => {
    const { state, dp } = build();
    const menu = need(dp, state);
    expect(menu.key).toBe("h1");
    expect(menu.card).toBe(CARD);
    const offered = dp.options.map((o) => o.id).filter((id) => id !== menu.done.id);
    expect(offered.length).toBeGreaterThan(20);
    expect([...modelIds(menu)].sort()).toEqual([...offered].sort());
    expect(menu.buttons).toBe(offered.length);
    // Every tool the engine offers is placed, and every target is found.
    const ids = menu.categories.map((c) => c.id as string);
    expect(ids).toEqual(expect.arrayContaining([...has]));
    expect(ids).not.toContain("other");
    expect(rowsOf(menu).filter((r) => r.name === "")).toEqual([]);
  });

  it("is null for a decision that isn't a hand window", () => {
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    expect(handMenu(engine.decision(), state)).toBeNull();
    expect(handMenu(null, state)).toBeNull();
  });

  it("is one row to a target, minus before plus, with its counters now", () => {
    const { state, dp } = actionWindow((s) => {
      s.seats[1]!.minions[0]!.locked = true;
      s.seats[1]!.minions.push(makeAlly("AL", "Bob", 2));
    });
    const menu = need(dp, state);
    const w = row(menu, "blood", "W");
    expect(texts(w)).toEqual(["−1 blood", "+1 blood"]);
    expect([w.where, w.detail]).toEqual(["Bob", "3/5 blood · locked"]);
    expect(texts(row(menu, "blood", "AL"))).toEqual(["−1 life", "+1 life"]);
    expect(texts(row(menu, "pool", "Bob"))).toEqual(["−1 pool", "+1 pool"]);
    expect(row(menu, "pool", "Bob").detail).toBe("10 pool");
    expect(texts(row(menu, "action", "This action"))).toEqual(expect.arrayContaining(["−1 bleed", "+1 bleed", "+1 bleed (limited)"]));
  });

  it("puts a move's destinations on the card's row, under its pile", () => {
    const { state, dp } = masterWindow();
    const menu = need(dp, state);
    const move = menu.categories.find((c) => c.id === "move")!;
    expect(move.tabs).toBe(true);
    expect(move.groups.map((g) => g.label)).toEqual(["Hand", "Library", "Ash heap", "Crypt"]);
    expect(texts(row(menu, "move", "Conditioning"))).toEqual(["Discard", "Top of library", "Bottom of library"]);
    expect(texts(row(menu, "move", "Govern the Unaligned"))).toEqual(["Take into hand", "Reveal on top"]);
    // The top of a pile comes before the long list of what is in it.
    expect(move.groups[1]!.rows[0]!.name).toBe("Top of Alice's library");
  });

  it("puts a tool it doesn't know in Other, in the engine's words", () => {
    const { state, dp } = actionWindow();
    const odd: LegalOption = {
      id: `choice:${CARD}:h1:hand:teleport:W`,
      kind: "answerChoice",
      label: `${CARD} by hand: teleport W to the moon`,
      params: { tool: "teleport", target: "W" },
    };
    const menu = need({ seat: dp.seat, options: [...dp.options, odd] }, state);
    const last = menu.categories.at(-1)!;
    expect(last.id).toBe("other");
    expect(last.groups.flatMap((g) => g.rows).map(texts)).toEqual([["teleport W to the moon"]]);
    expect(modelIds(menu)).toHaveLength(dp.options.length);
  });

  it("keeps a known tool whose target it can't find, in the engine's words", () => {
    const { state, dp } = actionWindow();
    const lost: LegalOption = {
      id: `choice:${CARD}:h1:hand:burn:gone`,
      kind: "answerChoice",
      label: `${CARD} by hand: burn Somebody`,
      params: { tool: "burnMinion", target: "gone" },
    };
    const menu = need({ seat: dp.seat, options: [...dp.options, lost] }, state);
    expect(rowsOf(menu, "damage").filter((r) => r.name === "").map(texts)).toEqual([["burn Somebody"]]);
  });
});

describe("names", () => {
  it("tells two minions of one name apart, by seat and then by number", () => {
    const { state, dp } = actionWindow((s) => {
      // Allies: two vampires of one name would contest (p. 17).
      s.seats[0]!.minions.push(makeAlly("A2", "Alice", 1, { name: "Hired Hand" }));
      s.seats[1]!.minions.push(makeAlly("B2", "Bob", 1, { name: "Hired Hand" }));
      s.seats[2]!.minions.push(makeAlly("C2", "Carol", 1, { name: "War Ghoul" }), makeAlly("C3", "Carol", 1, { name: "War Ghoul" }));
    });
    const menu = need(dp, state);
    const seen = rowsOf(menu, "blood").map((r) => `${r.name}/${r.where}`);
    expect(seen).toEqual(expect.arrayContaining(["Hired Hand/Alice", "Hired Hand/Bob", "War Ghoul #1/Carol", "War Ghoul #2/Carol"]));
    expect(new Set(seen).size).toBe(seen.length);
    const html = handMenuMarkup(menu, open(menu, { category: "blood" }), state, draw);
    expect(html).toContain('<b>Hired Hand</b> <span class="hmwhere">Alice</span>');
    expect(html).toContain('<b>Hired Hand</b> <span class="hmwhere">Bob</span>');
  });

  it("names nothing the engine's label doesn't: another hand or uncontrolled region by place", () => {
    // The state here is the whole one, as an omniscient table's is.
    const { state, dp } = masterWindow();
    const menu = need(dp, state);
    expect(texts(row(menu, "move", "Bob's hand"))).toEqual(["Discard card 1", "Discard at random"]);
    expect(rowsOf(menu).some((r) => r.name === "Vampire 1" && r.where === "Bob's uncontrolled region")).toBe(true);
    // Deflection is in Bob's hand, and in Alice's own library search.
    expect(rowsOf(menu).filter((r) => r.name === "Deflection").map((r) => r.where)).toEqual(["Alice's library"]);
    for (const c of menu.categories) {
      for (const g of c.groups) {
        expect(handMenuMarkup(menu, open(menu, { category: c.id, subgroup: g.id }), state, draw)).not.toContain("Bob Sleeper");
      }
    }
    // POSITIVE: Alice's own is named.
    expect(rowsOf(menu, "blood").map((r) => r.name)).toContain("Alice Sleeper");
  });
});

describe("Done", () => {
  it("is there in every category, while searching, and with no results", () => {
    for (const { state, dp } of [actionWindow(), combatWindow(), masterWindow()]) {
      const menu = need(dp, state);
      const views = [
        ...menu.categories.flatMap((c) => c.groups.map((g) => open(menu, { category: c.id, subgroup: g.id }))),
        open(menu, { query: "blood" }),
        open(menu, { query: "zzzz" }),
      ];
      for (const v of views) {
        const html = handMenuMarkup(menu, v, state, draw);
        expect(html.split(DONE)).toHaveLength(2);
        expect(html).toMatch(/<button class="opt handdone"[^>]*>Done with this card</);
        // In the header, outside the pane that scrolls.
        expect(html.indexOf(DONE)).toBeLessThan(html.indexOf('id="handmenu-rows"'));
      }
      expect(handMenuMarkup(menu, open(menu, { query: "zzzz" }), state, draw)).toContain("No action matches");
    }
  });

  it("is there when it is the only option", () => {
    const { state, dp } = actionWindow();
    const menu = need({ seat: dp.seat, options: dp.options.slice(0, 1) }, state);
    expect(menu.categories).toEqual([]);
    expect(handMenuMarkup(menu, null, state, draw)).toContain(DONE);
  });
});

// docs/hand-play-merge-design.md §5
describe("an advanced vampire's window says whether its [MERGED] text applies", () => {
  const ON = "Merged: the [MERGED] text applies now.";
  const OFF = "Not merged: the [MERGED] text doesn't apply.";
  /** The header of the window of card "h1", with that card in play. */
  const header = (name: string, text: string, merged: "advanced" | "base" | null): string => {
    const { state, dp } = actionWindow();
    const other = { id: "other", name: "Somebody" };
    const m = makeMinion("h1", "Alice", { name });
    if (merged) {
      const own = { ...m, id: "h1", name };
      const second = { ...m, ...other };
      m.merged = merged === "advanced" ? { base: second, advanced: own } : { base: own, advanced: second };
    }
    state.seats[0]!.minions.push(m);
    state.handPlay!.cards[name] = { ...def(["Action"]), name, text };
    return handMenuMarkup({ ...need(dp, state), card: name }, null, state, draw);
  };

  it("only for an advanced card that prints one", () => {
    const line = "Camarilla: +1 bleed.\n[MERGED] +1 stealth.";
    expect(header("Menu Elder (G2 ADV)", line, "advanced")).toContain(ON);
    expect(header("Menu Elder (G2 ADV)", line, null)).toContain(OFF);
    for (const html of [
      header("Menu Elder (G2 ADV)", "Camarilla: +1 bleed.", "advanced"),
      header("Menu Elder (G2)", "Camarilla: +1 bleed.", "base"),
      header("Menu Elder (G2)", "Camarilla: +1 bleed.", null),
    ]) {
      expect(html).toContain("Playing by hand");
      expect(html).not.toContain(ON);
      expect(html).not.toContain(OFF);
    }
  });
});

describe("the view", () => {
  it("persists for the same card, falls back when its category empties, and resets for a new card", () => {
    const { state, engine, dp } = actionWindow();
    const menu = need(dp, state);
    expect(resolveHandMenuView(menu, null)).toEqual({ key: "h1", category: "blood", subgroup: null, query: "" });
    const view = open(menu, { category: "action", query: "bleed" });
    engine.choose(`choice:${CARD}:h1:hand:bleed:+1`);
    const next = need(engine.decision()!, state);
    expect(resolveHandMenuView(next, view)).toEqual(view);
    const without: HandMenu = { ...next, categories: next.categories.filter((c) => c.id !== "action") };
    expect(resolveHandMenuView(without, view)).toEqual({ ...view, category: "blood" });
    expect(resolveHandMenuView({ ...next, key: "h9" }, view)).toEqual({ key: "h9", category: "blood", subgroup: null, query: "" });
  });

  it("opens a pile's tab, and the first when that one has emptied", () => {
    const { state, dp } = masterWindow();
    const menu = need(dp, state);
    const move = handMenuClick(open(menu, { query: "x" }), { hmCat: "move" })!;
    expect(move).toMatchObject({ category: "move", query: "" });
    expect(resolveHandMenuView(menu, move).subgroup).toBe("hand");
    const ash = handMenuClick(move, { hmSub: "ashHeap" })!;
    expect(resolveHandMenuView(menu, ash).subgroup).toBe("ashHeap");
    expect(resolveHandMenuView(menu, { ...ash, subgroup: "gone" }).subgroup).toBe("hand");
    expect(handMenuClick({ ...ash, query: "x" }, { hmClear: "1" })?.query).toBe("");
    expect(handMenuClick(ash, { opt: "pass" })).toBeNull();
  });
});

describe("the search", () => {
  it("finds rows in a closed category, by every word, in any case and without accents", () => {
    const { state, dp } = actionWindow((s) => {
      s.seats[1]!.minions[0]!.name = "Étienne Fauberge";
    });
    const menu = need(dp, state);
    const html = handMenuMarkup(menu, open(menu, { category: "blood", query: "ETIENNE torpor send" }), state, draw);
    expect(html).toContain(`data-opt="choice:${CARD}:h1:hand:torpor:W"`);
    expect(html).toContain('<div class="hmheading">Damage, torpor, and burn</div>');
    expect(html).not.toContain(`data-opt="choice:${CARD}:h1:hand:torpor:M"`);
    // A hyphen finds the minus sign, and only the button that has it.
    const minus = searchHandMenu(menu, "etienne -1 blood").flatMap((c) => c.groups.flatMap((g) => g.rows.map(texts)));
    expect(minus).toEqual([["−1 blood"]]);
  });
});

describe("the markup", () => {
  it("draws an open category's buttons for the click handler, and no other's", () => {
    const { state, dp } = actionWindow();
    const menu = need(dp, state);
    const html = handMenuMarkup(menu, open(menu, { category: "lock" }), state, draw);
    expect(html).toContain(
      `<button class="opt answerChoice" data-opt="choice:${CARD}:h1:hand:lock:W" title="${CARD} by hand: lock W" data-targets="W">Lock</button>`,
    );
    expect(html).toContain('data-hm-cat="lock" aria-pressed="true"');
    expect(html).toContain('data-hm-cat="blood" aria-pressed="false"');
    expect(html).not.toContain(":hand:blood:");
  });

  it("escapes the card's text, names and labels", () => {
    const evil = '<img src=x onerror="1">';
    const { state, dp } = actionWindow((s) => {
      s.seats[1]!.minions[0]!.name = evil;
    });
    const menu = need(dp, state);
    const html = handMenuMarkup(menu, open(menu, { query: "<img" }), state, draw);
    expect(html).not.toContain("<img");
    expect(html).toContain('value="&lt;img"');
    expect(html).toContain("&lt;img src=x onerror=&quot;1&quot;&gt;");
    expect(html).toContain("Do &lt;this&gt; &amp; &quot;that&quot;.");
  });

  it("lists a small window whole, with no categories or search", () => {
    const { state, dp } = actionWindow();
    const few = dp.options.filter((o) => /:hand:(done|pool:Bob:.*|lock:W|torpor:W)$/.test(o.id));
    expect(few).toHaveLength(5);
    const html = handMenuMarkup(need({ seat: dp.seat, options: few }, state), null, state, draw);
    expect(html).not.toContain("data-hm-cat");
    expect(html).not.toContain("handmenu-search");
    for (const o of few) expect(html).toContain(`data-opt="${o.id}"`);
    expect(html).toContain('<div class="hmheading">Lock and unlock</div>');
  });

  it("outlines a hinted option, or the way to it", () => {
    const { state, dp } = masterWindow();
    const menu = need(dp, state);
    const hint = `choice:${CARD}:h1:hand:move:a1:hand`;
    const html = (v: Partial<HandMenuView>, id = hint): string => handMenuMarkup(menu, open(menu, v), state, draw, id);
    const outlined = (s: string): string[] => [...s.matchAll(/class="([^"]*) hinted"/g)].map((m) => m[1]!);
    expect(html({ category: "blood" })).toContain('class="hmcat hinted" data-hm-cat="move"');
    expect(html({ category: "move", subgroup: "hand" })).toContain('class="hmsub hinted" data-hm-sub="ashHeap"');
    expect(outlined(html({ category: "move", subgroup: "ashHeap" }))).toEqual(["opt answerChoice"]);
    expect(outlined(html({}, menu.done.id))).toEqual(["opt handdone"]);
    expect(outlined(handMenuMarkup(menu, null, state, draw))).toEqual([]);
  });
});

/** Alice's screen over the whole state, with the windows on. */
function screen(state: GameState, dp: DecisionPoint, extra: Partial<RenderInput> = {}): string {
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

const count = (html: string, part: string): number => html.split(part).length - 1;
const bottomOf = (html: string): string => html.slice(html.indexOf(`<div class="bottom">`), html.indexOf("<aside"));

describe("the menu on screen", () => {
  it("is the decision bar under the hand in an action window, with no card grid", () => {
    const { state, dp } = actionWindow();
    const html = screen(state, dp);
    expect(count(html, `id="handmenu"`)).toBe(1);
    const bottom = bottomOf(html);
    expect(bottom.indexOf(`id="handmenu"`)).toBeGreaterThan(bottom.indexOf(`id="decision"`));
    expect(html).not.toContain(`class="cardgrid`);
  });

  it("is inside the combat window, once", () => {
    const { state, dp } = combatWindow();
    const html = screen(state, dp);
    expect(count(html, `id="handmenu"`)).toBe(1);
    const at = html.indexOf(`<section class="stagewin`);
    expect(at).toBeGreaterThan(-1);
    expect(html.slice(at, html.indexOf("</section>", at))).toContain(`id="handmenu"`);
    expect(bottomOf(html)).not.toContain(`id="handmenu"`);
  });

  it("draws only what the search matches, and keeps Done", () => {
    const { state, dp } = actionWindow();
    const html = screen(state, dp, { handMenuView: { key: "h1", category: "blood", subgroup: null, query: "torpor" } });
    expect(html).toContain(`data-opt="choice:${CARD}:h1:hand:torpor:W"`);
    expect(html).not.toContain(":hand:blood:");
    expect(html).not.toContain(":hand:lock:");
    expect(count(html, DONE)).toBe(1);
  });

  it("never names a card in another player's hand, though its option does", () => {
    const { state, dp } = masterWindow();
    const theirs = state.seats[1]!.hand;
    expect(theirs.length).toBeGreaterThan(0);
    // A name nobody else's card has.
    theirs[0]!.name = "Bob Secret";
    const options = dp.options.map((o) =>
      o.kind === "answerChoice" && o.params["card"] === theirs[0]!.id ? { ...o, card: "Bob Secret" } : o,
    );
    expect(options.some((o) => "card" in o && o.card === "Bob Secret")).toBe(true);
    for (const subgroup of ["hand", "library"]) {
      const html = screen(state, { ...dp, options }, { handMenuView: { key: "h1", category: "move", subgroup, query: "" } });
      expect(html).toContain(`id="handmenu"`);
      expect(html.slice(html.indexOf(`id="handmenu"`), html.indexOf("<aside"))).not.toContain("Bob Secret");
    }
  });

  it("says when the damage tool is aggravated", () => {
    const state = game(def(["Action Modifier"], { damage: { amount: 1, aggravated: true } }));
    const { dp } = openWindow(state, [["Alice", "bleed:V1"]]);
    const html = screen(state, dp, { handMenuView: { key: "h1", category: "damage", subgroup: null, query: "" } });
    expect(html).toContain(">1 aggravated damage</button>");
  });
});
