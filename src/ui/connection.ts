/**
 * The connection banner (docs/meialua-ideas-design.md §6.2).
 *
 * A guest's table can be in one of four states about the host, and this
 * decides which one the banner shows. Everything here is pure, as
 * `dropseat.ts` is: `peer.ts` keeps what it knows about the link,
 * `src/net/rejoin.ts` runs the attempt to come back, and `render.ts` draws
 * the banner this module describes.
 *
 *  - **Connecting** — the guest's own answer has gone unanswered for more
 *    than 1.5 s. Never because no `sync` has arrived: the host syncs only
 *    when something changes, so a long think by another player is silence,
 *    not a fault.
 *  - **Lost** — the connection closed without a goodbye. Rejoin is a button
 *    and nothing retries by itself (owner, 2026-12-22).
 *  - **Rejoining** — an attempt is running.
 *  - **Failed** — it ended, and why.
 */

/** How long a guest's own answer may go unanswered before the table says it
 *  is connecting. */
export const CONNECT_AFTER_MS = 1500;

/** The banner's headline when the connection is gone. */
export const LOST_HEADLINE = "Connection to the host was lost.";

/** Why an in-flight answer was dropped, as an error message. */
export const LOST_PENDING = "the connection to the host was lost";

/** The same, as the sentence the join screen shows. */
export const LOST_SENTENCE = "The connection to the host was lost.";

/** An attempt to rejoin, as the banner needs it. */
export interface RejoinView {
  /** An attempt is running now. */
  trying: boolean;
  /** Why the last attempt failed, as a sentence; null before one and while
   *  one runs. */
  error: string | null;
}

export interface ConnectionBanner {
  kind: "connecting" | "lost" | "rejoining" | "failed";
  text: string;
  /** A second line, or "". */
  status: string;
  /** The Rejoin button: absent, drawn, or drawn and disabled. */
  button: "none" | "enabled" | "disabled";
}

export interface ConnectionInput {
  /** The transport says the connection is gone. */
  lost: boolean;
  /** The rejoin attempt, or null where the table has no way to rejoin. */
  rejoin: RejoinView | null;
  /** When this client's oldest unanswered answer was sent, or null. */
  awaitingSince: number | null;
  now: number;
  /** The last state this client holds is a finished game. */
  over: boolean;
}

/** The banner to draw, or null for none. */
export function connectionBanner(input: ConnectionInput): ConnectionBanner | null {
  // A finished game has nothing to rejoin and nothing to wait for, and the
  // end-of-game prompt is the player's to answer whatever the link did.
  if (input.over) return null;
  if (input.lost) {
    const button = input.rejoin ? "enabled" : "none";
    if (input.rejoin?.trying) {
      return { kind: "rejoining", text: "Rejoining…", status: "", button: "disabled" };
    }
    if (input.rejoin?.error) {
      return { kind: "failed", text: LOST_HEADLINE, status: input.rejoin.error, button };
    }
    return {
      kind: "lost",
      text: LOST_HEADLINE,
      status: input.rejoin ? "Rejoin to carry on." : "",
      button,
    };
  }
  if (input.awaitingSince !== null && input.now - input.awaitingSince > CONNECT_AFTER_MS) {
    return { kind: "connecting", text: "Connecting to the host…", status: "", button: "none" };
  }
  return null;
}

/** Is the game in this state already over? Scanned from the end, where
 *  `GameEnded` is. */
export function gameOver(state: { eventLog: ReadonlyArray<{ type: string }> }): boolean {
  for (let i = state.eventLog.length - 1; i >= 0; i--) {
    if (state.eventLog[i]!.type === "GameEnded") return true;
  }
  return false;
}

/** A reason off the wire or out of a library, made a sentence a player can
 *  read: capital first, full stop last. */
export function sentence(reason: string): string {
  const text = reason.trim();
  if (text === "") return "Something went wrong. Try again.";
  const capital = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}
