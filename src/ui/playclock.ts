/**
 * How long a game has been PLAYED, for the end screen's "48 minutes"
 * (docs/meialua-ideas-design.md §9.2).
 *
 * NOT GAME STATE. The engine is deterministic and has no clock; this is
 * the table's own stopwatch, kept in the UI and written into a save
 * beside the command log (`SavedGame.playedMs`), the same way `botSeats`
 * is. It runs only while a table is open, so a game saved on Monday and
 * finished on Friday counts the time spent playing it, not the four days
 * between (owner decision, 2026-12-10).
 *
 * Each client keeps its own. A peer who joined late shows the time it
 * watched, which is the honest answer to "how long did I play?".
 */
export class PlayClock {
  /** Time already played before `since`. */
  private banked: number;
  /** When the running stretch began, or null once stopped. */
  private since: number | null;

  constructor(playedMs = 0, now = Date.now()) {
    this.banked = Math.max(0, playedMs);
    this.since = now;
  }

  /** Milliseconds played so far. */
  ms(now = Date.now()): number {
    return this.banked + (this.since === null ? 0 : Math.max(0, now - this.since));
  }

  /** Freeze it — the game is over. Stopping twice changes nothing. */
  stop(now = Date.now()): void {
    if (this.since === null) return;
    this.banked = this.ms(now);
    this.since = null;
  }
}
