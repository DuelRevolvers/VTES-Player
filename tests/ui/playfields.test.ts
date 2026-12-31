/**
 * The playfields (docs/still-table-design.md): which column each is in, their
 * sections, where every card goes, minimizing, the card size setting, and
 * Auto.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import type { Places } from "../../src/ui/places.ts";
import {
  AUTO_ROOM,
  autoWidth,
  FIT_MAX,
  FIT_MIN,
  fitPlayfields,
  largestFit,
  layoutMinimized,
  layoutPlayfield,
  MINI_WIDTH,
  scrollToShow,
  SECTIONS,
  spaces,
  type Counts,
  type Layout,
} from "../../src/ui/playfields.ts";
import { render, type RenderInput } from "../../src/ui/render.ts";
import { loadSettings } from "../../src/ui/settings.ts";
import { makeMinion, threeSeatGame } from "../engine/fixtures.ts";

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
  /** Each section drawn, and what's in each of its places: card ids or "". */
  const sections = (html: string): Record<string, string[]> =>
    Object.fromEntries(
      html
        .split(`<div class="pfgroup" data-section="`)
        .slice(1)
        .map((g) => [
          g.slice(0, g.indexOf(`"`)),
          g
            .split(`<div class="pfplace">`)
            .slice(1)
            .map((p) => /^\s*<div class="(?:minion|perm-card)[^>]*data-tcard="([^"]+)"/.exec(p)?.[1] ?? ""),
        ]),
    );
  /** One seat with these minions, and none of the fixture's other cards. */
  function own(...minions: MinionState[]): GameState {
    const state = seated(3);
    Object.assign(state.seats[0]!, { minions, uncontrolled: [], permanents: [] });
    return state;
  }
  const location = (id: string, name: string, over: Partial<PermanentInPlay> = {}): PermanentInPlay => ({
    card: { id, name },
    controller: "S0",
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
    ...over,
  });

  it("draws nothing for an empty one", () => {
    const html = mat(screen(own(makeMinion("A", "S0"))), "S0");
    expect(sections(html)).toEqual({ ready: ["A"] });
    expect(html).not.toContain("Empty");
  });

  it("names each one, and puts each card in its own", () => {
    const state = own(makeMinion("A", "S0"), makeMinion("T", "S0", { inTorpor: true }));
    state.seats[0]!.uncontrolled = [{ card: makeMinion("U", "S0"), counters: 2 }];
    state.seats[0]!.permanents = [location("L", "Elder Library")];
    const html = mat(screen(state), "S0");
    expect(sections(html)).toEqual({ ready: ["A"], torpor: ["T"], uncontrolled: ["U"], play: ["L"] });
    for (const name of ["Ready", "Torpor", "Uncontrolled", "Cards in play"]) {
      expect(html).toContain(`<div class="pflabel" title="${name}">`);
    }
  });

  it("turns a locked card in its slot, and says that it's locked", () => {
    const html = mat(screen(own(makeMinion("A", "S0", { locked: true }), makeMinion("B", "S0"))), "S0");
    expect([...html.matchAll(/class="cardslot turned"/g)]).toHaveLength(1);
    expect(html).toContain(`<span class="sr">locked</span>`);
    expect(html).not.toContain("badge lock");
  });

  it("lays badges and counters on the card, with all of them in the tooltip", () => {
    const m = makeMinion("A", "S0", { awake: true, votesGained: 2, counters: { hunger: 1 } });
    const html = mat(screen(own(m)), "S0");
    const slot = html.slice(html.indexOf(`<div class="cardslot`), html.indexOf(`<div class="mdisc`));
    expect(slot).toContain(`<div class="mline" title="hunger 1, awake, +2 votes">`);
    expect(slot).toContain(`class="blood-overlay"`);
  });

  it("says how many attached cards share a minion's space", () => {
    const m = makeMinion("A", "S0", { attached: [location("E1", "Flak Jacket"), location("E2", ".44 Magnum")] });
    expect(mat(screen(own(m)), "S0")).toContain(`<div class="attached-cards" style="--n:2">`);
    expect(mat(screen(own(makeMinion("A", "S0"))), "S0")).not.toContain("attached-cards");
  });

  it("counts every copy of a stack, so that one leaving it changes no count", () => {
    const state = own();
    const copies = ["V1", "V2", "V3"].map((id) => location(id, "Vessel"));
    state.seats[0]!.permanents = copies;
    const places: Places = new Map();
    const stacked = mat(screen(state, { places }), "S0");
    copies[0]!.locked = true;
    const split = mat(screen(state, { places }), "S0");
    expect(sections(stacked)["play"]).toEqual(["V1"]);
    // The two left keep the stack's place.
    expect(sections(split)["play"]).toEqual(["V2", "V1"]);
    for (const html of [stacked, split]) expect(html).toContain(`data-section="play" data-copies="3"`);
  });

  it("keeps a gap on the table, and draws none in the full-width view", () => {
    const [a, b] = [makeMinion("A", "S0"), makeMinion("B", "S0")];
    const places: Places = new Map();
    screen(own(a, b), { places });
    const html = screen(own(b), { places, matOpen: "S0" });
    expect(sections(mat(tableOf(html), "S0"))["ready"]).toEqual(["", "B"]);
    const view = html.slice(html.indexOf(`id="matview"`));
    expect(sections(view.slice(0, view.indexOf("</section>")))["ready"]).toEqual(["B"]);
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
      querySelectorAll: () => [],
    } as unknown as ParentNode;
    expect(() => fitPlayfields(flat, "auto")).not.toThrow();
  });
});

const count = (ready: number, torpor: number, uncontrolled: number, play: number, copies = play): Counts => ({
  ready,
  torpor,
  uncontrolled,
  play,
  copies,
});
/** Playfields from the smallest at 1366x768 to one alone at 1920x1080. */
const SIZES: Array<[number, number]> = [
  [306, 127],
  [306, 319],
  [491, 283],
  [491, 631],
  [900, 127],
];
const WIDTHS = [44, 56, 80, 108];

/** Every card's space in a layout. */
function boxes(layout: Layout, width: number): Array<{ name: string; x: number; y: number; w: number; h: number }> {
  const card = spaces(width);
  return SECTIONS.flatMap((s) =>
    layout.places[s].map((p, i) => ({
      name: `${s}${i}`,
      ...p,
      ...(s === "ready" || s === "torpor" ? card.minion : card[s]),
    })),
  );
}
const overlaps = (all: ReturnType<typeof boxes>): string[] =>
  all.flatMap((a, i) =>
    all
      .slice(0, i)
      .filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
      .map((b) => `${a.name} over ${b.name}`),
  );

describe("Auto", () => {
  it("is an even width from 44 to 108 px that never shrinks as the playfield grows", () => {
    for (let w = 150; w <= 1300; w += 50) {
      let last = 0;
      for (let h = 60; h <= 900; h += 20) {
        const width = autoWidth(w, h);
        expect(width % 2).toBe(0);
        expect(width).toBeGreaterThanOrEqual(FIT_MIN);
        expect(width).toBeLessThanOrEqual(FIT_MAX);
        expect(width, `${w} by ${h}`).toBeGreaterThanOrEqual(last);
        expect(autoWidth(w + 50, h), `${w} by ${h}, wider`).toBeGreaterThanOrEqual(width);
        last = width;
      }
    }
    expect(autoWidth(150, 60)).toBe(FIT_MIN);
    expect(autoWidth(1300, 900)).toBe(FIT_MAX);
  });

  it("fits what it makes room for, and any part of it", () => {
    for (const [w, h] of [[306, 319], [491, 283], [491, 631]] as const) {
      const width = autoWidth(w, h);
      expect(width).toBeGreaterThan(FIT_MIN);
      for (let r = 0; r <= AUTO_ROOM.ready; r++)
        for (let t = 0; t <= AUTO_ROOM.torpor; t++)
          for (let u = 0; u <= AUTO_ROOM.uncontrolled; u++)
            for (let p = 0; p <= AUTO_ROOM.play; p++) {
              expect(layoutPlayfield(w, h, width, count(r, t, u, p)).full, `${[w, h, r, t, u, p]}`).toBe(false);
            }
    }
  });
});

describe("where the cards go", () => {
  const TABLES = [
    count(1, 0, 0, 0),
    count(3, 0, 3, 2),
    count(4, 1, 4, 2),
    count(8, 1, 4, 6),
    count(0, 2, 0, 3),
    count(0, 0, 5, 7),
    count(12, 3, 8, 14),
  ];

  it("no two cards overlap, none runs off the side, and the height holds them all", () => {
    for (const [w, h] of SIZES)
      for (const size of WIDTHS)
        for (const n of TABLES) {
          const layout = layoutPlayfield(w, h, size, n);
          const all = boxes(layout, size);
          const where = `${[w, h, size]}: ${JSON.stringify(n)}`;
          expect(overlaps(all), where).toEqual([]);
          for (const b of all) {
            expect(b.x, where).toBeGreaterThanOrEqual(0);
            expect(b.x + b.w, where).toBeLessThanOrEqual(w);
            expect(b.y, where).toBeGreaterThanOrEqual(0);
            expect(b.y + b.h, where).toBeLessThanOrEqual(layout.height);
          }
          if (!layout.full) expect(layout.height).toBe(h);
        }
  });

  it("puts each section in its own corner when there's room", () => {
    const { places } = layoutPlayfield(491, 631, 80, count(2, 1, 2, 2));
    const card = spaces(80);
    expect(places.ready[0]).toEqual({ x: 14, y: 0 });
    expect(places.torpor[0]).toEqual({ x: 491 - 14 - card.minion.w, y: 0 });
    expect(places.uncontrolled[0]).toEqual({ x: 14, y: 631 - card.uncontrolled.h });
    expect(places.play[0]).toEqual({ x: 491 - 14 - card.play.w, y: 631 - card.play.h });
    expect(places.play[1]!.x).toBeLessThan(places.play[0]!.x);
  });

  it("a copy that leaves its stack moves nothing else", () => {
    for (const [w, h] of SIZES)
      for (const size of WIDTHS)
        for (const n of TABLES.filter((t) => t.play > 0)) {
          const copies = n.play + 3;
          const before = layoutPlayfield(w, h, size, { ...n, copies }).places;
          for (let play = n.play + 1; play <= copies; play++) {
            const after = layoutPlayfield(w, h, size, { ...n, play, copies }).places;
            expect(after.play.slice(0, n.play)).toEqual(before.play);
            expect({ ...after, play: [] }).toEqual({ ...before, play: [] });
          }
        }
  });

  it("a card added to one lower section moves nothing in the other", () => {
    for (const [w, h] of SIZES)
      for (const size of WIDTHS) {
        const before = layoutPlayfield(w, h, size, count(3, 0, 2, 2)).places;
        expect(layoutPlayfield(w, h, size, count(3, 0, 6, 2)).places.play).toEqual(before.play);
        expect(layoutPlayfield(w, h, size, count(3, 0, 2, 9)).places.uncontrolled).toEqual(before.uncontrolled);
      }
  });

  it("puts what's added at the end of the scroll in a playfield that's too full", () => {
    const before = layoutPlayfield(306, 127, 56, count(8, 0, 4, 6));
    const after = layoutPlayfield(306, 127, 56, count(8, 0, 4, 9));
    expect(before.full).toBe(true);
    expect(after.places.play.slice(0, 6)).toEqual(before.places.play);
    expect(after.height).toBeGreaterThan(before.height);
  });

  it("gives every section of a minimized playfield its turn, with no overlap", () => {
    for (const n of TABLES) {
      const layout = layoutMinimized(316, n);
      const all = boxes(layout, MINI_WIDTH);
      expect(all).toHaveLength(n.ready + n.torpor + n.uncontrolled + n.play);
      expect(overlaps(all)).toEqual([]);
      for (const b of all) expect(b.x + b.w).toBeLessThanOrEqual(316);
    }
    const stacked = layoutMinimized(316, count(3, 0, 2, 2, 5));
    const split = layoutMinimized(316, count(3, 0, 2, 3, 5));
    expect(split.height).toBe(stacked.height);
    expect(split.places.play.slice(0, 2)).toEqual(stacked.places.play);
  });
});

describe("scrolling to a card", () => {
  const view = { top: 100, bottom: 300 };

  it("doesn't scroll to one that shows", () => {
    expect(scrollToShow({ top: 110, bottom: 200 }, view)).toBe(0);
  });

  it("scrolls just far enough, up or down", () => {
    expect(scrollToShow({ top: 40, bottom: 120 }, view)).toBe(-66);
    expect(scrollToShow({ top: 250, bottom: 340 }, view)).toBe(46);
  });

  it("shows the top of one that's taller than the view", () => {
    expect(scrollToShow({ top: 150, bottom: 600 }, view)).toBe(44);
  });
});
