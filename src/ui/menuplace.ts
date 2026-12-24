/**
 * The menu on a clicked card (docs/table-bars-design.md §2a). Pure: the
 * loop measures, this decides. A table card's menu opens to its right, then
 * its left, below, or above, so that all of it is on screen.
 */

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const GAP = 10;

const within = (v: number, low: number, high: number): number => Math.max(low, Math.min(v, high));

/** `left` and `top` are in the same coordinates as `card` and `bounds`. */
export function placeMenu(
  menu: { width: number; height: number },
  card: Box,
  bounds: Box,
): { left: number; top: number; maxHeight: number } {
  const maxHeight = bounds.bottom - bounds.top;
  const height = Math.min(menu.height, maxHeight);
  const clampX = (x: number): number => within(x, bounds.left, bounds.right - menu.width);
  const level = within(card.top, bounds.top, bounds.bottom - height);
  const right = card.right + GAP;
  const left = card.left - GAP - menu.width;
  if (right + menu.width <= bounds.right) return { left: right, top: level, maxHeight };
  if (left >= bounds.left) return { left, top: level, maxHeight };
  const centered = clampX((card.left + card.right - menu.width) / 2);
  if (card.bottom + GAP + height <= bounds.bottom) return { left: centered, top: card.bottom + GAP, maxHeight };
  if (card.top - GAP - height >= bounds.top) return { left: centered, top: card.top - GAP - height, maxHeight };
  return { left: clampX(right), top: level, maxHeight };
}

interface Holds<T> {
  contains(node: T): boolean;
}

/**
 * Whether the large preview would cover an open menu's own card: `target` is
 * the scan that menu was opened on. The menu is a child of that card's
 * element, whose first scan is the card. Tiles inside the menu still preview.
 */
export function menuHidesPreview<T>(
  target: T,
  menus: ReadonlyArray<Holds<T> & { parentElement: { querySelector(selector: string): unknown } | null }>,
): boolean {
  return menus.some((m) => !m.contains(target) && m.parentElement?.querySelector("[data-zoom]") === target);
}
