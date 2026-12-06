/**
 * THE COMPACT LOG (docs/meialua-ideas-design.md §7.2).
 *
 * Consecutive identical log lines are drawn once, marked ×N: five "draws a
 * card" in a row are one line, not five. Two lines are identical when
 * their text and weight match, and a note between them (a seat changing
 * hands) keeps them apart, because it happened between them. A line being
 * undone by a rewind request never merges with one that is not.
 */

import type { LogWeight } from "./narrate.ts";

export type LogRow =
  | {
      kind: "event";
      text: string;
      weight: LogWeight;
      /** The engine's event name, in the debug view; part of the match. */
      tag?: string;
      /** A rewind request would undo it (§2.1). */
      undoing?: boolean;
    }
  | { kind: "note"; text: string };

export type CompactRow = LogRow & { count: number };

/** Merge each run of identical consecutive event lines into one, with
 *  its count. Notes are never merged. */
export function compactLines(rows: readonly LogRow[]): CompactRow[] {
  const out: CompactRow[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (
      last &&
      last.kind === "event" &&
      row.kind === "event" &&
      last.text === row.text &&
      last.weight === row.weight &&
      last.tag === row.tag &&
      (last.undoing ?? false) === (row.undoing ?? false)
    ) {
      last.count += 1;
      continue;
    }
    out.push({ ...row, count: 1 });
  }
  return out;
}
