/**
 * Undo asks the table (docs/meialua-ideas-design.md §2.1).
 *
 * In a shared game the host's rewind buttons become requests. A rewind
 * replays the command log from the same seed, so a host who undoes a draw
 * knows what comes; consent does not stop that, it makes it visible, which
 * is the most a table with no server can do.
 *
 * Everything here is a pure function over one request, so the counting
 * rules are tested without a network: `host.ts` keeps the request and the
 * timer, `peer.ts` keeps what it was told, and `render.ts` draws the
 * banner this module describes.
 *
 * The rules, as the owner ruled them (§12 questions 2 and 3):
 *  - **One refusal cancels.**
 *  - **Every asked seat accepting** rewinds at once.
 *  - **Silence accepts**: when the countdown ends with no refusal, the
 *    rewind goes through, so an absent player cannot hold up the table. A
 *    peer that disconnects during the ask is silent.
 *  - **Bots don't vote**: only seats a connected peer held when the host
 *    asked are asked.
 */

import type { GameHistory, RewindKind } from "./transport.ts";

/** Do the rewind itself, with no asking: what each button did before
 *  §2.1, and still does in a game nobody else is seated at. */
export function runRewind(history: GameHistory, kind: RewindKind): Promise<void> {
  if (kind === "undo") return history.undo(1);
  if (kind === "undoAction") return history.undoToActionStart();
  return history.restart();
}

/** How long the table has to refuse, in ms. */
export const REWIND_ASK_MS = 30_000;

/** What each kind asks for, in words. A `Record`, so a new kind is a
 *  compile error until it says what it does. */
export const REWIND_WORDS: Record<RewindKind, string> = {
  undo: "undo the last move",
  undoAction: "undo back to the start of this action",
  restart: "restart the game from the deal",
};

/** One request, as the HOST counts it. */
export interface RewindRequest {
  id: number;
  kind: RewindKind;
  /** The event count the game goes back to. Each peer's masked log is as
   *  long as the host's, so this marks the same lines on every screen. */
  toEvent: number;
  /** The seats asked: every seat a connected peer held when the host
   *  asked. Fixed at the ask, so a seat whose player drops stays asked
   *  and is silent. */
  asked: string[];
  /** Seat → its answer. A seat that hasn't answered has no entry. */
  answers: Record<string, boolean>;
  /** When silence accepts, on the host's clock. */
  expiresAt: number;
}

export type RewindOutcome = "done" | "refused" | "expired";

export function openRewind(
  id: number,
  kind: RewindKind,
  toEvent: number,
  asked: readonly string[],
  now: number,
  ms: number = REWIND_ASK_MS,
): RewindRequest {
  return { id, kind, toEvent, asked: [...asked], answers: {}, expiresAt: now + ms };
}

/** Record one answer. Only an asked seat counts, and its first answer
 *  stands: an accept can't be turned into a refusal after the fact. */
export function answerRewind(req: RewindRequest, seat: string, accept: boolean): RewindRequest {
  if (!req.asked.includes(seat) || seat in req.answers) return req;
  return { ...req, answers: { ...req.answers, [seat]: accept } };
}

/** Where the request stands. A refusal wins over everything, then every
 *  asked seat accepting, then the countdown. */
export function rewindVerdict(req: RewindRequest, now: number): RewindOutcome | "pending" {
  if (Object.values(req.answers).some((a) => !a)) return "refused";
  if (req.asked.every((s) => req.answers[s] === true)) return "done";
  if (now >= req.expiresAt) return "expired";
  return "pending";
}

/** Whether an outcome rewinds the game. Silence accepts. */
export function rewinds(outcome: RewindOutcome): boolean {
  return outcome !== "refused";
}

/** The seat that refused, if one did. */
export function refuser(req: RewindRequest): string | null {
  return req.asked.find((s) => req.answers[s] === false) ?? null;
}

/** The note every log gets when the request ends. */
export function rewindNote(kind: RewindKind, outcome: RewindOutcome, refusedBy: string | null): string {
  const what = REWIND_WORDS[kind];
  if (outcome === "refused") {
    return `${refusedBy ?? "A player"} refused: the host's request to ${what} is cancelled.`;
  }
  if (outcome === "expired") {
    return `Nobody refused in time, so the host's request to ${what} went through.`;
  }
  return `Everyone agreed, so the host's request to ${what} went through.`;
}

/**
 * One request as a client sees it. The host fills it from its
 * `RewindRequest`; a peer from the `rewindAsk` it was sent, with the
 * deadline moved onto its own clock.
 */
export interface RewindView {
  kind: RewindKind;
  toEvent: number;
  /** On THIS client's clock. */
  expiresAt: number;
  /** "host" asked; "seated" may answer; "spectator" only watches. */
  role: "host" | "seated" | "spectator";
  /** A seated peer's answer so far, or null. */
  mine: boolean | null;
  /** The host's count: seats still to answer, and seats asked. */
  waiting?: number;
  asked?: number;
}

/** What the banner draws. */
export interface RewindBanner {
  text: string;
  /** How many lines of this client's log the rewind would undo. They are
   *  marked in the log, from `toEvent` on. */
  undoing: number;
  toEvent: number;
  secondsLeft: number;
  /** Accept and Refuse: a seated peer that hasn't answered. */
  canAnswer: boolean;
  status: string;
}

export function rewindBanner(view: RewindView, now: number, eventCount: number): RewindBanner {
  const what = REWIND_WORDS[view.kind];
  const undoing = Math.max(0, eventCount - view.toEvent);
  const secondsLeft = Math.max(0, Math.ceil((view.expiresAt - now) / 1000));
  const lines = undoing === 1 ? "1 line of the log" : `${undoing} lines of the log`;
  let text: string;
  let status: string;
  if (view.role === "host") {
    text = `You asked the table to ${what}.`;
    const waiting = view.waiting ?? 0;
    status =
      waiting === 1
        ? "Waiting for 1 player. If nobody refuses, it goes through when the time runs out."
        : `Waiting for ${waiting} players. If nobody refuses, it goes through when the time runs out.`;
  } else {
    text = `The host asks to ${what}.`;
    status =
      view.role === "spectator"
        ? "The seated players decide."
        : view.mine === true
          ? "You accepted. Waiting for the rest of the table."
          : view.mine === false
            ? "You refused."
            : "If nobody refuses, it goes through when the time runs out.";
  }
  return {
    text,
    undoing,
    toEvent: view.toEvent,
    secondsLeft,
    canAnswer: view.role === "seated" && view.mine === null,
    status: `${undoing > 0 ? `It undoes ${lines}, marked in the log. ` : ""}${status}`,
  };
}
