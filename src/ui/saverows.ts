/** What a saved game's row says, for the Load a game screen and the save list. */

export const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * "2 minutes ago", for a saved game's row.
 *
 * Relative rather than a timestamp because the question a player is
 * actually asking is "is this the one I was just playing?", and a clock
 * time makes them work that out. Falls back to the date once it stops
 * being a useful answer.
 */
export function ago(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const secs = Math.max(0, Math.round((now - then) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return new Date(then).toLocaleDateString();
}

/** Who was at the table. */
export const seatsText = (seats: string[]): string =>
  seats.length > 0 ? seats.join(", ") : "unknown table";

/** Turn 0 is a save that never recorded its turn (`savedgames.ts`). */
export const turnText = (turn: number): string => (turn > 0 ? `turn ${turn}` : "mid-game");
