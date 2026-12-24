/**
 * The seat mats on smaller screens: which column each mat is in, the empty
 * sections, minimizing, the card size setting, and the search behind Auto.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { FIT_MAX, FIT_MIN, fitPlayfields, largestFit } from "../../src/ui/playfields.ts";
import { render, type RenderInput } from "../../src/ui/render.ts";
import { loadSettings } from "../../src/ui/settings.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

function screen(state: GameState, over: Partial<RenderInput> = {}): string {
  return render({
    state,
    dp: null,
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
    localSeat: null,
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

/** The fixture's seats, copied or cut to `n` of them, named S0, S1, ... */
function seated(n: number): GameState {
  const state = threeSeatGame();
  const base = state.seats;
  state.seats = Array.from({ length: n }, (_, i) => ({
    ...structuredClone(base[i % base.length]!),
    id: `S${i}`,
  }));
  return state;
}

const tableOf = (html: string): string => {
  const from = html.indexOf(`<div class="table" id="table">`);
  expect(from).toBeGreaterThan(-1);
  return html.slice(from, html.indexOf(`<div class="bottom">`));
};
/** The seats in each column, top to bottom. */
const columns = (html: string): string[][] =>
  tableOf(html)
    .split(`<div class="pfcol">`)
    .slice(1)
    .map((c) => [...c.matchAll(/<section class="mat[^"]*" data-seat="([^"]+)"/g)].map((m) => m[1]!));
const mat = (html: string, seat: string): string => {
  const found = new RegExp(`<section class="mat[^"]*" data-seat="${seat}">[\\s\\S]*?</section>`).exec(html);
  expect(found, `no mat for ${seat}`).not.toBeNull();
  return found![0];
};

afterEach(() => vi.unstubAllGlobals());

describe("the columns", () => {
  it("stacks two seats in one column", () => {
    expect(columns(screen(seated(2), { localSeat: "S0" }))).toEqual([["S0", "S1"]]);
  });

  it("goes clockwise round four seats in two columns", () => {
    expect(columns(screen(seated(4), { localSeat: "S0" }))).toEqual([
      ["S0", "S3"],
      ["S1", "S2"],
    ]);
  });

  it("lets your own mat fill its column at five seats", () => {
    expect(columns(screen(seated(5), { localSeat: "S0" }))).toEqual([
      ["S0"],
      ["S1", "S4"],
      ["S2", "S3"],
    ]);
  });

  it("puts two in each of three columns at six seats", () => {
    expect(columns(screen(seated(6), { localSeat: "S0" }))).toEqual([
      ["S0", "S5"],
      ["S1", "S4"],
      ["S2", "S3"],
    ]);
  });
});

describe("a mat's sections", () => {
  it("gives the empty ones a single line, and no group", () => {
    const state = seated(3);
    const seat = state.seats[0]!;
    seat.minions = seat.minions.filter((m) => !m.inTorpor);
    seat.permanents = [];
    expect(seat.minions.length).toBeGreaterThan(0);
    const html = mat(screen(state), "S0");
    const line = /<div class="pfempty" title="([^"]*)">([^<]*)<\/div>/.exec(html);
    expect(line).not.toBeNull();
    expect(line![2]).toContain("torpor");
    expect(line![2]).toContain("cards in play");
    expect(line![1]).toBe(line![2]);
    expect(html).toContain(`<div class="pfgroup" title="Ready"><div class="pflabel">Ready</div>`);
    expect(html).not.toContain(`title="Torpor"`);
    expect(html).not.toContain(`title="Cards in play"`);
  });

  it("marks a section other than Ready, and says who is locked", () => {
    const state = seated(3);
    const [first, second] = state.seats[0]!.minions;
    expect(first).toBeDefined();
    first!.locked = true;
    const torpid = second ?? structuredClone(first!);
    torpid.inTorpor = true;
    if (!second) state.seats[0]!.minions.push(torpid);
    const html = mat(screen(state), "S0");
    expect(html).toContain(`<div class="pfgroup ctl" title="Torpor">`);
    expect(html).toContain(`<span class="sr">locked</span>`);
    expect(html).not.toContain("badge lock");
  });

  it("names the prey and predator in the seat name's tooltip", () => {
    const html = mat(screen(seated(3)), "S0");
    expect(html).toContain("Show this player's area full width\nS0: prey S1 &middot; predator S2");
  });
});

describe("minimizing", () => {
  it("draws the state it is given", () => {
    const html = screen(seated(3), { minimizedSeats: ["S1"] });
    expect(mat(html, "S1")).toMatch(/^<section class="mat[^"]* mini"/);
    expect(mat(html, "S1")).toContain(
      `data-pfmin="S1" title="Restore this playfield" aria-label="Restore this playfield" aria-expanded="false">+</button>`,
    );
    expect(mat(html, "S0")).not.toMatch(/^<section class="mat[^"]* mini"/);
    expect(mat(html, "S0")).toContain(
      `data-pfmin="S0" title="Minimize this playfield" aria-label="Minimize this playfield" aria-expanded="true">–</button>`,
    );
  });

  it("offers nothing to minimize in the full-width view", () => {
    const html = screen(seated(3), { matOpen: "S1", minimizedSeats: ["S1"] });
    const view = html.slice(html.indexOf(`id="matview"`));
    expect(view).toContain(`data-seat="S1"`);
    const section = view.slice(0, view.indexOf("</section>"));
    expect(section).not.toContain("data-pfmin");
    expect(section).not.toMatch(/class="mat[^"]*\bmini\b/);
  });
});

describe("the card size", () => {
  const pressed = (html: string): string[] =>
    [...html.matchAll(/data-pfsize="([a-z]+)" aria-pressed="true"/g)].map((m) => m[1]!);

  it("presses the chosen button, and Auto by default", () => {
    const html = screen(seated(3));
    expect(html).toContain(`aria-label="Card size"`);
    expect([...html.matchAll(/data-pfsize=/g)]).toHaveLength(4);
    expect(pressed(html)).toEqual(["auto"]);
    expect(pressed(screen(seated(3), { cardSize: "medium" }))).toEqual(["medium"]);
  });

  it("reads an old or bad stored value as Auto", () => {
    const stored = (value: string | null): void => {
      vi.stubGlobal("localStorage", { getItem: () => value, setItem: () => {} });
    };
    stored(null);
    expect(loadSettings().cardSize).toBe("auto");
    stored("{}");
    expect(loadSettings().cardSize).toBe("auto");
    stored(`{"cardSize":"huge"}`);
    expect(loadSettings().cardSize).toBe("auto");
    stored(`{"cardSize":"small"}`);
    expect(loadSettings().cardSize).toBe("small");
  });
});

describe("the fit search", () => {
  function search(limit: number): { width: number; checked: number[] } {
    const checked: number[] = [];
    const width = largestFit((w) => {
      checked.push(w);
      return w <= limit;
    });
    return { width, checked };
  }

  it("takes the largest width at once when it fits", () => {
    expect(search(200)).toEqual({ width: FIT_MAX, checked: [FIT_MAX] });
  });

  it("finds the largest even width that fits, and has checked it", () => {
    for (let limit = FIT_MIN; limit < FIT_MAX; limit++) {
      const { width, checked } = search(limit);
      expect(width).toBe(limit - (limit % 2));
      expect(checked).toContain(width);
      expect(checked.every((w) => w % 2 === 0 && w >= FIT_MIN && w <= FIT_MAX)).toBe(true);
    }
  });

  it("falls back to the smallest when nothing fits, having checked it", () => {
    const { width, checked } = search(0);
    expect(width).toBe(FIT_MIN);
    expect(checked).toContain(FIT_MIN);
  });

  it("does nothing without a table or a layout", () => {
    const none = { querySelector: () => null } as unknown as ParentNode;
    expect(() => fitPlayfields(none, "auto")).not.toThrow();
    const flat = {
      querySelector: () => ({ clientHeight: 0, querySelectorAll: () => [] }),
    } as unknown as ParentNode;
    expect(() => fitPlayfields(flat, "auto")).not.toThrow();
  });
});
