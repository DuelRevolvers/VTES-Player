/**
 * Fitting the seat mats to the table's height. Card sizes come from CSS
 * (`--pcw` on a column), so this works before any scan has loaded.
 */

import { CARD_SIZES, type CardSize } from "./settings.ts";

/** The smallest and largest minion card widths that Auto picks, in px. */
export const FIT_MIN = 44;
export const FIT_MAX = 108;
/** Under this width a column takes the compact layout. */
export const COMPACT_BELOW = 80;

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

/** The text and tooltip of a mat's minimize button. */
export function minimizeLabel(minimized: boolean): { text: string; title: string } {
  return minimized
    ? { text: "+", title: "Restore this playfield" }
    : { text: "–", title: "Minimize this playfield" };
}

function setWidth(column: HTMLElement, width: number): void {
  column.style.setProperty("--pcw", `${width}px`);
  column.classList.toggle("sm", width < COMPACT_BELOW);
}

/** Size each column of the table. Synchronous, so nothing flickers. */
export function fitPlayfields(root: ParentNode, size: CardSize): void {
  const table = root.querySelector<HTMLElement>("#table");
  if (!table) return;
  const columns = Array.from(table.querySelectorAll<HTMLElement>(".pfcol"));
  const fixed = CARD_SIZES.find((c) => c.id === size)?.px;
  if (fixed) {
    for (const column of columns) setWidth(column, fixed);
    return;
  }
  if (!table.clientHeight) return; // no layout to measure
  const top = table.scrollTop;
  // `measure` lets a column be as short as its content, and hides the
  // scrollbar so that it takes no width.
  table.classList.add("measure");
  const fitAll = (): boolean => {
    let all = true;
    for (const column of columns) {
      const ok = (width: number): boolean => {
        setWidth(column, width);
        return column.getBoundingClientRect().height <= table.clientHeight + 0.5;
      };
      // The last check also leaves the column at the chosen width.
      if (!ok(largestFit(ok))) all = false;
    }
    return all;
  };
  // A column that can't fit makes the table scroll, so measure again with
  // the scrollbar's width taken.
  if (!fitAll()) {
    table.classList.add("scrolling");
    fitAll();
  }
  table.classList.remove("measure", "scrolling");
  table.scrollTop = top;
}
