/**
 * Choices as a grouped grid on the table screen (docs/table-bars-design.md
 * §2a): six in the bar, the full list beyond that, the two special tiles,
 * the minion phase line, the card menus, and the pile row.
 */

import { describe, expect, it } from "vitest";
import type { DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import { redactFor, VtesEngine } from "../../src/engine/index.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { render, type RenderInput } from "../../src/ui/render.ts";

function screen(state: GameState, dp: DecisionPoint, over: Partial<RenderInput> = {}): string {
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

/** The bar under the hand, with whatever is open above it. */
const bar = (html: string): string => html.slice(html.indexOf(`id="decision"`), html.indexOf("<aside"));
/** The bar's middle only. */
const middle = (html: string): string => {
  const b = bar(html);
  return b.slice(b.indexOf(`id="picks"`), b.indexOf(`<div class="pass">`));
};
const sheet = (html: string): string => {
  const b = bar(html);
  const at = b.indexOf("overpanel sheet");
  return at < 0 ? "" : b.slice(at, b.indexOf(`<div class="ask">`));
};
/** The option ids of every button, in the order drawn. */
const ids = (html: string): string[] => [...html.matchAll(/data-opt="([^"]*)"/g)].map((m) => m[1]!);

const answer = (n: number): LegalOption =>
  ({ id: `choice:x:${n}`, kind: "answerChoice", label: `Answer ${n}`, params: {} }) as LegalOption;
const pass = { id: "pass", kind: "pass", label: "pass" } as LegalOption;

function decision(options: LegalOption[], window = "choice"): DecisionPoint {
  return { seq: 1, seat: "Alice", window: window as DecisionPoint["window"], options };
}

const answers = (n: number): DecisionPoint => decision([...Array.from({ length: n }, (_, i) => answer(i)), pass]);

describe("six choices or fewer", () => {
  const html = screen(threeSeatGame(), answers(6), { listOpen: true });

  it("sit in the bar's grid, each once", () => {
    expect(middle(html)).toContain("picks");
    expect(ids(middle(html))).toEqual([0, 1, 2, 3, 4, 5].map((n) => `choice:x:${n}`));
    expect(bar(html)).toContain(`class="opt answerChoice cell"`);
  });

  it("never show the list, even when it was left open", () => {
    expect(sheet(html)).toBe("");
    expect(html).not.toContain("data-list=");
  });
});

describe("seven choices", () => {
  const state = threeSeatGame();
  const closed = screen(state, answers(7));
  const open = screen(state, answers(7), { listOpen: true });

  it("closed: the first five and Show all", () => {
    expect(ids(middle(closed))).toHaveLength(5);
    expect(middle(closed)).toContain("Show all 7 choices");
    expect(sheet(closed)).toBe("");
  });

  it("open: every choice as a tile over the table, none of them twice", () => {
    expect(ids(sheet(open))).toHaveLength(7);
    expect(ids(middle(open))).toEqual([]);
    expect(middle(open)).toContain("All 7 choices are open over the table.");
    const all = ids(bar(open));
    expect(new Set(all).size).toBe(all.length);
    expect(count(open, `data-list="hide"`)).toBe(2);
  });

  it("outlines Show all when the hinted choice is out of sight", () => {
    const at = (picked: number): string =>
      middle(screen(state, answers(7), { hint: { entries: null, picked: `choice:x:${picked}` } }));
    expect(at(6)).toContain(`class="cell more hinted"`);
    expect(at(1)).toContain(`class="cell more"`);
  });

  it("opens itself for Learn to play when its option would be hidden", () => {
    const tut = (n: number): string =>
      screen(state, answers(7), {
        tutorial: {
          pointAt: `choice:x:${n}`,
          step: 1,
          total: 2,
          text: "Choose.",
          button: { label: "Answer", enabled: true },
          lost: false,
        },
      });
    expect(ids(sheet(tut(6)))).toContain("choice:x:6");
    expect(sheet(tut(1))).toBe("");
  });
});

/** Alice's influence phase, with a vampire to move pool onto and a card. */
function handAndTable(): { state: GameState; dp: DecisionPoint } {
  const state = threeSeatGame();
  state.seats[0]!.hand.push({ id: "h0", name: "Govern the Unaligned" });
  const play = { id: "play:h0", kind: "playCard", card: "h0", name: "Govern the Unaligned", label: "Play", params: {} };
  const dp = decision([...Array.from({ length: 2 }, (_, i) => answer(i)), play as unknown as LegalOption, pass]);
  return { state, dp };
}

describe("a transfer plan beside six choices or fewer", () => {
  const plan = (dp: DecisionPoint) => ({
    transferPlan: { seq: dp.seq, seat: "Alice", steps: ["inf:add:U1"] },
  });

  it("keeps them reachable through Show all, which a hint can outline", () => {
    const state = threeSeatGame();
    state.seats[0]!.uncontrolled.push({ card: { id: "U1", name: "Sully", capacity: 4, attached: [], disciplines: {} }, counters: 0 } as never);
    const add = { id: "inf:add:U1", kind: "transferToVampire", label: "Move 1 to Sully", minion: "U1" };
    const dp = decision([add as unknown as LegalOption, answer(0), pass], "turn.influence");
    const html = middle(screen(state, dp, plan(dp)));
    expect(html).toContain(`id="tplanbar"`);
    expect(html).toContain("Show all 2 choices");
    const hinted = screen(state, dp, { ...plan(dp), hint: { entries: null, picked: "choice:x:0" } });
    expect(middle(hinted)).toContain(`class="cell more hinted"`);
    expect(ids(sheet(screen(state, dp, { ...plan(dp), listOpen: true })))).toContain("choice:x:0");
  });
});

describe("plays from the hand", () => {
  it("are one tile beside the other choices", () => {
    const { state, dp } = handAndTable();
    const html = middle(screen(state, dp));
    expect(count(html, `data-list="hand"`)).toBe(1);
    expect(html).toContain("1 card lit");
    expect(html).not.toContain(`data-opt="play:h0"`);
  });

  it("are a line, not a tile, when there is nothing else", () => {
    const { state, dp } = handAndTable();
    const html = middle(screen(state, decision(dp.options.slice(2))));
    expect(html).toContain("Click or drag a lit card in your hand.");
    expect(html).not.toContain("data-list=");
  });
});

/** A permanent of Alice's with `n` abilities. */
function crowded(n: number): { state: GameState; dp: DecisionPoint } {
  const state = threeSeatGame();
  state.seats[0]!.permanents.push({ card: { id: "loc1", name: "Rötschreck Ward" }, statics: {}, tags: ["location"] } as never);
  const ability = (i: number): LegalOption =>
    ({ id: `ability:loc1:${i}`, kind: "useAbility", label: `Use ${i}`, source: "loc1", params: {} }) as LegalOption;
  return { state, dp: decision([...Array.from({ length: n }, (_, i) => ability(i)), answer(0), pass]) };
}

describe("a card with many choices", () => {
  it("lists each at eight", () => {
    const { state, dp } = crowded(8);
    const html = screen(state, dp, { listOpen: true });
    expect(ids(sheet(html))).toHaveLength(9);
    expect(html).not.toContain("data-cardmenu");
  });

  it("gets one tile at nine, which opens its menu", () => {
    const { state, dp } = crowded(9);
    const html = screen(state, dp);
    expect(count(middle(html), `data-cardmenu="loc1"`)).toBe(1);
    expect(middle(html)).toContain("9 choices");
    expect(ids(middle(html))).toEqual(["choice:x:0"]);
  });
});

/** Alice's minion phase with a hand card to play or discard. */
function minionPhase(): { state: GameState; dp: DecisionPoint } {
  const state = threeSeatGame();
  state.seats[0]!.hand.push({ id: "h0", name: "Govern the Unaligned" });
  return { state, dp: new VtesEngine(state, testRegistry).decision()! };
}

describe("the minion phase", () => {
  it("leaves a minion's actions on the minion and says to click a lit card", () => {
    const { state, dp } = minionPhase();
    expect(dp.options.some((o) => o.id === "bleed:V1")).toBe(true);
    const html = screen(state, dp);
    expect(ids(bar(html))).not.toContain("bleed:V1");
    expect(middle(html)).toContain("Click a lit card on the table");
  });
});

describe("the menu on a clicked card", () => {
  it("uses tiles under group labels, with the card's name and count", () => {
    const { state, dp } = minionPhase();
    for (const card of ["V1", "h0"]) {
      const html = screen(state, dp, { selectedCard: card });
      const menu = html.slice(html.indexOf(" tiled"));
      expect(menu).toContain(`class="phead"`);
      expect(menu).toMatch(/\d+ choices?</);
      expect(menu).toContain("<h4>");
      expect(menu).toContain(`class="ptiles"`);
    }
  });
});

describe("the pile row", () => {
  it("borders only the piles that open", () => {
    const { state, dp } = minionPhase();
    // As the viewer sees it: a hand they know nothing of doesn't open.
    const html = screen(redactFor(state, "Alice"), dp);
    expect(html).toContain(`class="pile ash opens"`);
    expect(html).toContain(`class="pile inhand" title="cards in hand">Hand <b>`);
    expect(html).not.toContain(`class="pile inhand opens"`);
  });
});
