/**
 * Where the cards of each playfield go, and how big they are
 * (docs/still-table-design.md). Everything is worked out from the playfield's
 * size, the card width, and how many places each section has, so locking a
 * card or adding a counter can't move anything.
 *
 * The card proportions are in style.css too ("On the table").
 */

import { CARD_SIZES, type CardSize } from "./settings.ts";

/** The smallest and largest minion card widths that Auto picks, in px. */
export const FIT_MIN = 44;
export const FIT_MAX = 108;
/** Under this width a column takes the compact layout. */
export const COMPACT_BELOW = 80;
/** A minimized playfield's card width. */
export const MINI_WIDTH = 40;

/** Between two places, and between two sections side by side. */
const GAP = 4;
const SECTION_GAP = 8;
/** A section's sideways label, and the line that stands for it when the
 *  playfield is minimized. */
const LABEL = 14;
const MINI_LABEL = 5;
/** The line of Disciplines under a card. */
const DISCIPLINES = 14;

export const SECTIONS = ["ready", "torpor", "uncontrolled", "play"] as const;
export type Section = (typeof SECTIONS)[number];

/** How many places each section has. */
export interface Counts extends Record<Section, number> {
  /** The cards in play with every copy in a stack counted: a copy that locks
   *  leaves its stack, and room for it is allowed for beforehand. */
  copies?: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Layout {
  places: Record<Section, Point[]>;
  /** Each section's label, or null for an empty section. */
  labels: Record<Section, (Point & { height: number }) | null>;
  height: number;
  /** Whether the cards need more height than the playfield has. */
  full: boolean;
}

interface Size {
  w: number;
  h: number;
}

/** The space of one card in each section. A card that can lock has a square
 *  as wide and as tall as its scan is tall. */
export function spaces(width: number): { minion: Size; uncontrolled: Size; play: Size } {
  const line = width < COMPACT_BELOW ? 0 : DISCIPLINES;
  const square = Math.ceil(width * 1.389);
  const play = Math.ceil(Math.max(40, width * 0.61) * 1.394);
  return {
    minion: { w: square, h: square + line },
    uncontrolled: { w: Math.ceil(width * 0.8), h: Math.ceil(width * 0.8 * 1.389) + line },
    play: { w: play, h: play },
  };
}

/** How many spaces of width `w` fit side by side. */
const across = (room: number, w: number): number => Math.floor((room + GAP) / (w + GAP));
/** The size of `n` spaces in a row or a column. */
const span = (n: number, size: number): number => (n > 0 ? n * (size + GAP) - GAP : 0);
const rowsOf = (n: number, per: number): number => Math.ceil(n / per);

/**
 * How many cards side by side Uncontrolled and Cards in play each get. Never
 * from what's in them, so a card added to one doesn't move the other. Four
 * uncontrolled cards and two cards in play take the least height possible,
 * and what's left is shared out.
 */
function share(width: number, card: ReturnType<typeof spaces>): { uncontrolled: number; play: number } {
  const room = width - 2 * LABEL - SECTION_GAP;
  const u = card.uncontrolled;
  const p = card.play;
  let best = { uncontrolled: 1, play: 1 };
  let least = Infinity;
  for (const play of [1, 2]) {
    const uncontrolled = Math.min(4, across(room - span(play, p.w), u.w));
    if (uncontrolled < 1) continue;
    const height = Math.max(span(rowsOf(4, uncontrolled), u.h), span(rowsOf(2, play), p.h));
    if (height < least) [best, least] = [{ uncontrolled, play }, height];
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const side of ["play", "uncontrolled"] as const) {
      const more = { ...best, [side]: best[side] + 1 };
      if (span(more.uncontrolled, u.w) + span(more.play, p.w) > room) continue;
      best = more;
      grew = true;
    }
  }
  return best;
}

const times = (n: number, at: (i: number) => Point): Point[] => Array.from({ length: n }, (_, i) => at(i));

/**
 * The cards of one playfield, each section growing from its own corner. A
 * lower section that needs more than `height` comes right under Ready instead
 * and grows downward, so what's added goes to the end of the scroll.
 */
export function layoutPlayfield(width: number, height: number, cardWidth: number, n: Counts): Layout {
  const card = spaces(cardWidth);
  const m = card.minion;

  // Torpor is beside Ready, or under it where that would leave Ready a
  // single column.
  const readyRoom = width - LABEL;
  const besideTorpor = across(readyRoom - SECTION_GAP - LABEL - m.w, m.w);
  const beside = n.torpor > 0 && besideTorpor > 1;
  const perReady = Math.max(1, beside ? besideTorpor : across(readyRoom, m.w));
  const readyHeight = span(rowsOf(n.ready, perReady), m.h);
  const torporTop = beside || n.ready === 0 ? 0 : readyHeight + GAP;
  const top = Math.max(readyHeight, n.torpor > 0 ? torporTop + span(n.torpor, m.h) : 0);

  const shared = share(width, card);
  const perUncontrolled =
    n.play > 0 ? shared.uncontrolled : Math.max(1, across(width - LABEL, card.uncontrolled.w));
  const perPlay = n.uncontrolled > 0 ? shared.play : Math.max(1, across(width - LABEL, card.play.w));
  const under = top > 0 ? top + GAP : 0;
  const u = lower(under, height, card.uncontrolled.h, rowsOf(n.uncontrolled, perUncontrolled));
  const p = lower(under, height, card.play.h, rowsOf(n.play, perPlay), rowsOf(n.copies ?? 0, perPlay));

  return {
    places: {
      ready: times(n.ready, (i) => ({
        x: LABEL + (i % perReady) * (m.w + GAP),
        y: Math.floor(i / perReady) * (m.h + GAP),
      })),
      torpor: times(n.torpor, (i) => ({ x: width - LABEL - m.w, y: torporTop + i * (m.h + GAP) })),
      uncontrolled: times(n.uncontrolled, (i) => ({
        x: LABEL + (i % perUncontrolled) * (card.uncontrolled.w + GAP),
        y: u.rowY(Math.floor(i / perUncontrolled)),
      })),
      play: times(n.play, (i) => ({
        x: width - LABEL - span((i % perPlay) + 1, card.play.w),
        y: p.rowY(Math.floor(i / perPlay)),
      })),
    },
    labels: {
      ready: n.ready > 0 ? { x: 0, y: 0, height: readyHeight } : null,
      torpor: n.torpor > 0 ? { x: width - LABEL, y: torporTop, height: span(n.torpor, m.h) } : null,
      uncontrolled: n.uncontrolled > 0 ? { x: 0, y: u.top, height: u.size } : null,
      play: n.play > 0 ? { x: width - LABEL, y: p.top, height: p.size } : null,
    },
    height: Math.max(height, top, u.top + u.size, p.top + p.size),
    full: top > height || u.full || p.full,
  };
}

/** One of the two lower sections: rows of height `h` that grow up from the
 *  bottom, or down from `under` when `room` rows wouldn't fit there. */
function lower(
  under: number,
  height: number,
  h: number,
  rows: number,
  room = rows,
): { full: boolean; top: number; size: number; rowY: (row: number) => number } {
  const size = span(rows, h);
  const full = rows > 0 && under + span(Math.max(rows, room), h) > height;
  return {
    full,
    size,
    top: full ? under : height - size,
    rowY: (row) => (full ? under + row * (h + GAP) : height - span(row + 1, h)),
  };
}

/** A minimized playfield: every section in turn, wrapping, and only as tall
 *  as the cards. */
export function layoutMinimized(width: number, n: Counts): Layout {
  const card = spaces(MINI_WIDTH);
  const row = card.minion.h;
  const layout: Layout = {
    places: { ready: [], torpor: [], uncontrolled: [], play: [] },
    labels: { ready: null, torpor: null, uncontrolled: null, play: null },
    height: 0,
    full: false,
  };
  let x = 0;
  let y = 0;
  for (const section of SECTIONS) {
    const w = section === "play" || section === "uncontrolled" ? card[section].w : card.minion.w;
    // Copies in a stack are counted as if they had left it.
    const rooms = section === "play" && n.play > 0 ? Math.max(n.play, n.copies ?? 0) : n[section];
    for (let i = 0; i < rooms; i++) {
      const label = i === 0 ? MINI_LABEL : 0;
      if (x > 0 && x + label + w > width) [x, y] = [0, y + row + GAP];
      if (label) layout.labels[section] = { x, y, height: row };
      x += label;
      if (i < n[section]) layout.places[section].push({ x, y });
      layout.height = y + row;
      x += w + GAP;
    }
  }
  return layout;
}

/**
 * The largest even width from `min` to `max` (both even) that `ok` accepts,
 * or `min` when none does. `ok` must accept every width below one it
 * accepts. The width returned has always been passed to `ok`.
 */
export function largestFit(ok: (width: number) => boolean, min = FIT_MIN, max = FIT_MAX): number {
  if (ok(max)) return max;
  let low = min / 2;
  let high = max / 2 - 1;
  let best = min;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (ok(mid * 2)) {
      best = mid * 2;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

/** What Auto makes room for, whatever is on the table. */
export const AUTO_ROOM: Counts = { ready: 4, torpor: 1, uncontrolled: 4, play: 2 };

/** Auto's card width for a playfield of this size. */
export function autoWidth(width: number, height: number): number {
  return largestFit((w) => !layoutPlayfield(width, height, w, AUTO_ROOM).full);
}

/** The text and tooltip of a mat's minimize button. */
export function minimizeLabel(minimized: boolean): { text: string; title: string } {
  return minimized
    ? { text: "+", title: "Restore this playfield" }
    : { text: "–", title: "Minimize this playfield" };
}

function setWidth(el: HTMLElement, width: number): void {
  el.style.setProperty("--pcw", `${width}px`);
  el.classList.toggle("sm", width < COMPACT_BELOW);
}

/** The room for cards inside a mat's body, without its padding or the
 *  scrollbar, whose width is always set aside. */
function roomIn(mat: HTMLElement): { width: number; height: number } {
  const body = mat.querySelector<HTMLElement>(".pfbody");
  if (!body) return { width: 0, height: 0 };
  const pad = getComputedStyle(body);
  return {
    width: body.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight),
    height: body.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom),
  };
}

function placeCards(mat: HTMLElement, layoutOf: (n: Counts) => Layout): void {
  const space = mat.querySelector<HTMLElement>(".pfspace");
  if (!space) return;
  const groups = new Map(
    SECTIONS.map((s) => [s, space.querySelector<HTMLElement>(`:scope > [data-section="${s}"]`)]),
  );
  const cardsOf = (s: Section): HTMLElement[] =>
    Array.from(groups.get(s)?.querySelectorAll<HTMLElement>(":scope > .pfplace") ?? []);
  const cards = { ready: cardsOf("ready"), torpor: cardsOf("torpor"), uncontrolled: cardsOf("uncontrolled"), play: cardsOf("play") };
  const layout = layoutOf({
    ready: cards.ready.length,
    torpor: cards.torpor.length,
    uncontrolled: cards.uncontrolled.length,
    play: cards.play.length,
    copies: Number(groups.get("play")?.dataset["copies"] ?? 0),
  });
  for (const section of SECTIONS) {
    cards[section].forEach((el, i) => {
      const at = layout.places[section][i]!;
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
    });
    const label = groups.get(section)?.querySelector<HTMLElement>(":scope > .pflabel");
    const at = layout.labels[section];
    if (label && at) Object.assign(label.style, { left: `${at.x}px`, top: `${at.y}px`, height: `${at.height}px` });
  }
  space.style.height = `${layout.height}px`;
}

/** Size and place the cards of every playfield. Synchronous, so nothing
 *  flickers. */
export function fitPlayfields(root: ParentNode, size: CardSize): void {
  const table = root.querySelector<HTMLElement>("#table");
  if (!table) return;
  const fixed = CARD_SIZES.find((c) => c.id === size)?.px;
  // The minimized ones first: the others share the height that they leave.
  // Twice, because one just minimized can overflow the table until its cards
  // are placed, and the table's scrollbar then narrows every column.
  const minis = table.clientHeight ? Array.from(table.querySelectorAll<HTMLElement>(".mat.mini")) : [];
  for (const mat of [...minis, ...minis]) {
    const { width } = roomIn(mat);
    placeCards(mat, (n) => layoutMinimized(width, n));
  }
  for (const column of Array.from(table.querySelectorAll<HTMLElement>(".pfcol"))) {
    if (fixed) setWidth(column, fixed);
    if (!table.clientHeight) continue; // no layout to measure
    const open = Array.from(column.querySelectorAll<HTMLElement>(":scope > .mat:not(.mini)"));
    if (open.length === 0) continue;
    const rooms = open.map(roomIn);
    // Equal but for a rounded pixel.
    const width = Math.min(...rooms.map((r) => r.width));
    const height = Math.floor(Math.min(...rooms.map((r) => r.height)));
    const cards = fixed ?? autoWidth(width, height);
    if (!fixed) setWidth(column, cards);
    for (const mat of open) placeCards(mat, (n) => layoutPlayfield(width, height, cards, n));
  }
  // One player's area at full width: as tall as its cards.
  for (const mat of Array.from(root.querySelectorAll<HTMLElement>(".matview .mat"))) {
    setWidth(mat, FIT_MAX);
    const { width } = roomIn(mat);
    if (width > 0) placeCards(mat, (n) => layoutPlayfield(width, 0, FIT_MAX, n));
  }
}

/** How far to scroll a view from `top` to `bottom` so that an item in it
 *  shows with `margin` to spare. 0 when it already shows. */
export function scrollToShow(
  item: { top: number; bottom: number },
  view: { top: number; bottom: number },
  margin = 6,
): number {
  const above = item.top - margin - view.top;
  if (above < 0) return above;
  const below = item.bottom + margin - view.bottom;
  return below > 0 ? Math.min(below, above) : 0;
}

/** The part of a table tile that is the card. */
export function cardOf(tile: Element): Element {
  return tile.querySelector(":scope > .cardslot") ?? tile;
}

/** Scroll a card into view in its own playfield. No other one moves. */
export function revealCard(tile: Element): void {
  for (const view of [tile.closest(".pfbody"), tile.closest("#table")]) {
    if (!view) continue;
    const { top } = view.getBoundingClientRect();
    view.scrollTop += scrollToShow(cardOf(tile).getBoundingClientRect(), { top, bottom: top + view.clientHeight });
  }
}

/** Where a card is on screen, kept inside its playfield when it's scrolled
 *  out of view. */
export function shownRect(el: Element): DOMRect {
  const r = el.getBoundingClientRect();
  const view = el.closest(".pfbody")?.getBoundingClientRect();
  if (!view) return r;
  const top = Math.min(Math.max(r.top, view.top), view.bottom);
  const bottom = Math.min(Math.max(r.bottom, view.top), view.bottom);
  return new DOMRect(r.left, top, r.width, bottom - top);
}
