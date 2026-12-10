/**
 * Dropped seats (docs/meialua-ideas-design.md §6.1).
 *
 * When a seated peer's connection closes WITHOUT Leave, the seat is not
 * handed to a bot at once: the host starts a clock every table shows. A
 * player who comes back in time stops it. When it runs out, every
 * connected player votes **Give the seat to a bot** or **Wait longer**;
 * most votes win and the host breaks a tie (owner, question 11). There is
 * no "play on without the seat": a game of VTES can't skip a Methuselah.
 *
 * Everything here is pure, as `rewindask.ts` is: `host.ts` keeps the
 * clocks and the votes, `peer.ts` keeps what it was told, and `render.ts`
 * draws the banner this module describes.
 */

/** The host's own key among the voters. Not a seat id: the host's seat is
 *  the table's business, and the host votes whichever seat it holds. */
export const HOST_VOTER = "@host";

/** How long the table waits by default, in ms (owner, question 11). */
export const DROP_WAIT_MS = 120_000;

/** The waits the lobby offers. */
export const DROP_WAIT_CHOICES: readonly number[] = [60_000, 120_000, 300_000, 600_000];

/** A stored or sent wait, made one the lobby offers. Anything else is the
 *  default: this value decides when a seat may change hands. */
export function dropWaitOf(ms: unknown): number {
  return typeof ms === "number" && DROP_WAIT_CHOICES.includes(ms) ? ms : DROP_WAIT_MS;
}

/** One vote, as the HOST counts it. */
export interface DropVote {
  id: number;
  /** Every connected player when the clock ran out: `HOST_VOTER` and each
   *  seated peer. A voter whose connection drops is taken out. */
  voters: string[];
  /** Voter → true for a bot, false for waiting longer. */
  votes: Record<string, boolean>;
}

export function openDropVote(id: number, voters: readonly string[]): DropVote {
  return { id, voters: [...voters], votes: {} };
}

/** Record one vote. Only a voter counts, and the first vote stands. */
export function castDropVote(vote: DropVote, voter: string, bot: boolean): DropVote {
  if (!vote.voters.includes(voter) || voter in vote.votes) return vote;
  return { ...vote, votes: { ...vote.votes, [voter]: bot } };
}

/** A voter left the table: they no longer count either way. */
export function dropVoter(vote: DropVote, voter: string): DropVote {
  if (!vote.voters.includes(voter)) return vote;
  const votes = { ...vote.votes };
  delete votes[voter];
  return { ...vote, voters: vote.voters.filter((v) => v !== voter), votes };
}

/**
 * Where the vote stands. MORE THAN HALF of the voters decides at once;
 * with everybody in and the count even, the host's vote breaks the tie.
 */
export function dropVerdict(vote: DropVote): "bot" | "wait" | "pending" {
  const n = vote.voters.length;
  const cast = Object.values(vote.votes);
  const bot = cast.filter((b) => b).length;
  const wait = cast.length - bot;
  if (bot * 2 > n) return "bot";
  if (wait * 2 > n) return "wait";
  if (cast.length === n && n > 0) return vote.votes[HOST_VOTER] === true ? "bot" : "wait";
  return "pending";
}

/** Minutes, in words, for the log. */
export function waitWords(ms: number): string {
  const min = Math.round(ms / 60_000);
  return min === 1 ? "1 minute" : `${min} minutes`;
}

/** A countdown as m:ss, never negative. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * One dropped seat as a client sees it. The host fills it from its own
 * record; a peer from the sync, with the clock moved onto its own clock.
 */
export interface DropView {
  seat: string;
  /** The player who dropped. */
  name: string;
  /** When the clock runs out, on THIS client's clock; null while the
   *  table votes. */
  endsAt: number | null;
  /** The open vote, or null while the clock runs. */
  voteId: number | null;
  /** This client's vote so far. */
  mine: boolean | null;
  /** False for a spectator, who watches the vote. */
  canVote: boolean;
}

/** What the banner draws. */
export interface DropBanner {
  seat: string;
  voteId: number | null;
  text: string;
  status: string;
  /** When the clock runs out, on this client's clock; null while the
   *  table votes. */
  endsAt: number | null;
  /** The two buttons: a voter that hasn't voted. */
  canVote: boolean;
}

export function dropBanner(view: DropView): DropBanner {
  const base = { seat: view.seat, voteId: view.voteId, endsAt: view.endsAt };
  if (view.voteId === null) {
    return {
      ...base,
      text: `${view.name} lost connection.`,
      status: `Waiting for them to come back. If they don't, the table votes on giving ${view.seat} to a bot.`,
      canVote: false,
    };
  }
  const status = !view.canVote
    ? "The players are voting on whether a bot takes the seat."
    : view.mine === true
      ? "You voted to give the seat to a bot. Waiting for the rest of the table."
      : view.mine === false
        ? "You voted to wait longer. Waiting for the rest of the table."
        : `Give ${view.seat} to a bot, or wait longer? Most votes win, and the host breaks a tie.`;
  return {
    ...base,
    text: `${view.name} hasn't come back.`,
    status,
    canVote: view.canVote && view.mine === null,
  };
}
