/**
 * MOTION ON THE TABLE (docs/meialua-ideas-design.md §3.5, §3.6).
 *
 * Each paint rebuilds the table (`paint()` replaces the root's markup), so
 * a card that moved used to jump. This records where every card was before
 * a paint and slides each one that moved from its old place to its new one
 * (the "FLIP" technique: draw it at the new place, offset it back to the
 * old one, then let the offset go).
 *
 * WORKED OUT FROM THE SCREEN, NEVER FROM EVENTS, so a first paint or a
 * reload has nothing to compare and nothing moves. An animation never
 * blocks input, and the next paint ends it at once. Nothing moves when the
 * **Motion** switch is off or the system asks for reduced motion.
 *
 * On a guest, a card that goes face down gets a new stand-in id (`rekey` in
 * `AliasBook`), so the animation can't follow it and it fades. That is
 * right: the table can't follow it either.
 */

import type { GameState } from "../engine/index.ts";
import { MINI_WIDTH, shownRect } from "./playfields.ts";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The playfield that it's in, and how far that is scrolled. */
  pane?: string;
  scroll?: number;
}

export interface Moves {
  /** In both, and moved: the offset from the new place back to the old. */
  moved: Array<{ id: string; dx: number; dy: number }>;
  added: string[];
  removed: string[];
}

/** Compare two maps of card id to its rectangle. A move under `min`
 *  pixels on both axes is not a move. Centers are compared, because a card
 *  that turned in its place has another rectangle around the same center.
 *  A playfield that scrolled hasn't moved its cards. */
export function movesBetween(
  before: ReadonlyMap<string, Rect>,
  after: ReadonlyMap<string, Rect>,
  min = 2,
): Moves {
  const moved: Moves["moved"] = [];
  const added: string[] = [];
  const removed: string[] = [];
  for (const [id, a] of after) {
    const b = before.get(id);
    if (!b) {
      added.push(id);
      continue;
    }
    const scrolled = b.pane !== undefined && b.pane === a.pane ? (b.scroll ?? 0) - (a.scroll ?? 0) : 0;
    const dx = b.x + b.w / 2 - (a.x + a.w / 2);
    const dy = b.y + b.h / 2 - (a.y + a.h / 2) + scrolled;
    if (Math.abs(dx) >= min || Math.abs(dy) >= min) moved.push({ id, dx, dy });
  }
  for (const id of before.keys()) if (!after.has(id)) removed.push(id);
  return { moved, added, removed };
}

// ---------------------------------------------------------------------------
// BLOOD AND POOL FLOW (§3.6)
//
// When blood or pool changes between two paints, the number shows what it
// changed by. When one amount fell and another rose by the same amount in
// the same paint, drops fly from the first to the second. Worked out from
// the difference between two VIEWS, never from events, so a first paint or
// a reload shows nothing moving.

/** Every amount a flow can start or end at: a seat's pool, a minion's
 *  blood or life, and the counters on an uncontrolled vampire. Keyed the
 *  way the table's `data-flow` attributes are. */
export function flowValues(state: GameState): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of state.seats) {
    out.set(`pool:${s.id}`, s.pool);
    for (const m of s.minions) out.set(`blood:${m.id}`, m.blood);
    for (const u of s.uncontrolled) out.set(`unc:${u.card.id}`, u.counters);
  }
  return out;
}

export interface Flow {
  from: string;
  to: string;
  amount: number;
}

export interface Flows {
  /** Every amount that changed, by how much. */
  changes: Array<{ key: string; delta: number }>;
  /** The falls and rises that pair up beyond doubt. */
  drops: Flow[];
}

/**
 * What changed between two views, and which changes pair up.
 *
 * A fall pairs with a rise only when that rise is the ONLY one of the same
 * amount and the fall is the only fall it could match. When more than one
 * pair could match, the numbers still count but no drops are drawn: a
 * wrong arrow is worse than none. An amount that appeared or vanished (a
 * minion entering or leaving play) is not a change.
 */
export function flowsBetween(
  before: ReadonlyMap<string, number> | null,
  after: ReadonlyMap<string, number>,
): Flows {
  if (!before) return { changes: [], drops: [] };
  const changes: Flows["changes"] = [];
  for (const [key, v] of after) {
    const was = before.get(key);
    if (was !== undefined && was !== v) changes.push({ key, delta: v - was });
  }
  const falls = changes.filter((c) => c.delta < 0);
  const rises = changes.filter((c) => c.delta > 0);
  const drops: Flow[] = [];
  for (const f of falls) {
    const match = rises.filter((r) => r.delta === -f.delta);
    const rivals = falls.filter((g) => g.delta === f.delta);
    const only = match[0];
    if (match.length === 1 && rivals.length === 1 && only) {
      drops.push({ from: f.key, to: only.key, amount: only.delta });
    }
  }
  return { changes, drops };
}

const FLOW_MS = 600;

/** Draw the flows: a +N or −N on each amount that changed, and drops from
 *  each paired fall to its rise. Never in the way of a click. */
export function playFlows(root: HTMLElement, flows: Flows): void {
  const elOf = (key: string): HTMLElement | null =>
    root.querySelector<HTMLElement>(`[data-flow="${CSS.escape(key)}"]`);
  for (const { key, delta } of flows.changes) {
    const el = elOf(key);
    if (!el) continue;
    const tag = document.createElement("span");
    tag.className = `flowdelta ${delta > 0 ? "up" : "down"}`;
    tag.textContent = delta > 0 ? `+${delta}` : `−${-delta}`;
    el.appendChild(tag);
    setTimeout(() => tag.remove(), FLOW_MS * 2);
  }
  for (const { from, to, amount } of flows.drops) {
    const [start, end] = [elOf(from), elOf(to)];
    if (!start || !end) continue;
    const a = shownRect(start);
    const b = shownRect(end);
    if (a.width === 0 || b.width === 0) continue;
    // One drop per point moved, up to five, a little apart.
    for (let i = 0; i < Math.min(amount, 5); i++) {
      const drop = document.createElement("span");
      drop.className = "motion-ghost flowdrop";
      drop.style.left = `${a.left + a.width / 2}px`;
      drop.style.top = `${a.top + a.height / 2}px`;
      document.body.appendChild(drop);
      void drop.offsetWidth;
      drop.style.transition = `transform ${FLOW_MS}ms ease-in ${i * 80}ms`;
      drop.style.transform = `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${
        b.top + b.height / 2 - (a.top + a.height / 2)
      }px)`;
      setTimeout(() => drop.remove(), FLOW_MS + i * 80 + 50);
    }
  }
}

/** Whether to animate at all: the switch, and the system's own setting. */
export function motionAllowed(on: boolean): boolean {
  if (!on) return false;
  if (typeof matchMedia !== "function") return false;
  return !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const SLIDE_MS = 250;

/** What a snapshot keeps of one card on screen. */
export interface CardSnap {
  rect: Rect;
  el: HTMLElement;
  /** The mat it sat on, for the pile a card that left can slide to. */
  seat: string | null;
  /** Whether it was scrolled out of its playfield's view. */
  unseen: boolean;
  /** Its playfield's card width (`--pcw`), or "" off the table, and whether
   *  that is the compact layout. */
  width: string;
  compact: boolean;
}

/** Where a card's space is. A tile's own box is its space, which stays the
 *  same when the scan inside it turns. */
function spaceOf(el: HTMLElement, seat: string | null): Rect {
  const r = el.getBoundingClientRect();
  const rect: Rect = { x: r.left, y: r.top, w: r.width, h: r.height };
  const body = el.closest<HTMLElement>("#table .pfbody");
  return body && seat !== null ? { ...rect, pane: seat, scroll: body.scrollTop } : rect;
}

/**
 * Every card on screen that carries its id: a table card (`data-tcard`) or
 * a hand card (`data-card`). A card nested in another card (an attached
 * card on its minion) rides with that card and is left out, or its move
 * would be counted twice.
 */
export function snapshotCards(root: HTMLElement): Map<string, CardSnap> {
  const out = new Map<string, CardSnap>();
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-tcard], [data-card]"))) {
    if (el.parentElement?.closest("[data-tcard]")) continue;
    const id = el.dataset["tcard"] ?? el.dataset["card"];
    if (!id || out.has(id)) continue;
    const seat = el.closest<HTMLElement>("[data-seat]")?.dataset["seat"] ?? null;
    const rect = spaceOf(el, seat);
    if (rect.w === 0 && rect.h === 0) continue;
    const column = el.closest<HTMLElement>(".pfcol");
    const mini = el.closest(".mat.mini") !== null;
    out.set(id, {
      rect,
      el,
      seat,
      unseen: shownRect(el).height <= 0,
      width: !column ? "" : mini ? `${MINI_WIDTH}px` : column.style.getPropertyValue("--pcw"),
      compact: mini || column?.classList.contains("sm") === true,
    });
  }
  return out;
}

function rects(snaps: ReadonlyMap<string, CardSnap>): Map<string, Rect> {
  return new Map([...snaps].map(([id, s]) => [id, s.rect]));
}

/** End every animation still running: the paint about to happen replaces
 *  what they were moving. */
export function endMotion(): void {
  for (const g of Array.from(document.querySelectorAll(".motion-ghost"))) g.remove();
}

/**
 * Slide the cards that moved since `before`, and let the ones that left go:
 * to their mat's ash heap when that pile is on screen, fading otherwise.
 */
export function playMoves(root: HTMLElement, before: ReadonlyMap<string, CardSnap>): void {
  const after = snapshotCards(root);
  const { moved, removed } = movesBetween(rects(before), rects(after));
  for (const { id, dx, dy } of moved) {
    const el = after.get(id)?.el;
    // An open menu is fixed to the window, which a transform would undo.
    if (!el || el.querySelector(".playmenu")) continue;
    el.style.transition = "none";
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    // Read a layout value so the offset is drawn before it is let go.
    void el.offsetWidth;
    el.style.transition = `transform ${SLIDE_MS}ms ease`;
    el.style.transform = "";
    el.addEventListener("transitionend", () => (el.style.transition = ""), { once: true });
  }
  for (const id of removed) {
    const snap = before.get(id);
    if (!snap || snap.unseen) continue;
    const card = snap.el.cloneNode(true) as HTMLElement;
    card.querySelector(".playmenu")?.remove();
    card.removeAttribute("data-tcard");
    card.removeAttribute("data-card");
    // A table card takes its size from its playfield.
    const ghost = document.createElement("div");
    ghost.className = "motion-ghost";
    if (snap.width !== "") {
      ghost.classList.add("pfspace");
      ghost.classList.toggle("sm", snap.compact);
      ghost.style.setProperty("--pcw", snap.width);
    }
    ghost.appendChild(card);
    Object.assign(ghost.style, {
      left: `${snap.rect.x}px`,
      top: `${snap.rect.y}px`,
      width: `${snap.rect.w}px`,
      height: `${snap.rect.h}px`,
    });
    document.body.appendChild(ghost);
    const pile = snap.seat
      ? root.querySelector<HTMLElement>(`[data-ash="${CSS.escape(snap.seat)}"]`)
      : null;
    const p = pile?.getBoundingClientRect();
    const onScreen = p && p.width > 0 && p.bottom > 0 && p.top < innerHeight;
    void ghost.offsetWidth;
    ghost.style.transition = `transform ${SLIDE_MS * 2}ms ease, opacity ${SLIDE_MS * 2}ms ease`;
    if (onScreen && p) {
      const tx = p.left + p.width / 2 - (snap.rect.x + snap.rect.w / 2);
      const ty = p.top + p.height / 2 - (snap.rect.y + snap.rect.h / 2);
      ghost.style.transform = `translate(${tx}px, ${ty}px) scale(.3)`;
    }
    ghost.style.opacity = "0";
    setTimeout(() => ghost.remove(), SLIDE_MS * 2 + 50);
  }
}
