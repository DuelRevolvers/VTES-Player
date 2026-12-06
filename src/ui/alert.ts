/**
 * "The table is waiting for you" (docs/meialua-ideas-design.md §5.1).
 *
 * A player in another browser tab had no way to know a decision had come
 * to them, so an online table sat waiting on somebody reading their mail.
 * This says so in up to three ways, each off a switch in Settings:
 *
 *  - a NOTICE on screen (`showNotice` in notice.ts),
 *  - a soft TONE, made here with the Web Audio API — an oscillator with a
 *    short fade, so there is no sound file to ship or fetch,
 *  - a blinking tab TITLE while the page is hidden.
 *
 * WHICH ONES is a pure question (`alertFor`), asked of the decision and
 * the page, and tested. What the browser does with the answer is the rest
 * of this file, and is not.
 *
 * NOTHING HERE ANSWERS ANYTHING. An alert is a nudge to the person; the
 * decision stays on the table exactly as it was.
 */

import type { DecisionPoint, SeatId } from "../engine/index.ts";

/** The three ways to say it. */
export type AlertKind = "notice" | "tone" | "title";

export interface AlertOptions {
  /** Whose turn it is — the seat on the turn frame — or null between
   *  turns. A decision on your OWN turn alerts only while the page is
   *  hidden: you are already playing. */
  turnSeat: SeatId | null;
  /** The two switches in Settings. Both default on. */
  alerts?: boolean;
  sound?: boolean;
}

/**
 * Is this decision one a player in view should still be told about —
 * a block, a vote or a combat choice? Each can arrive in somebody else's
 * turn with nothing on screen having moved for a while.
 */
export function isUrgent(dp: DecisionPoint): boolean {
  return (
    dp.options.some((o) => o.kind === "declareBlock") ||
    dp.window === "referendum.polling" ||
    dp.window.startsWith("combat.")
  );
}

/**
 * Which alerts a NEW decision for this client earns.
 *
 * `previousSeq` is the seq of the last decision this client could answer,
 * or `null` before the table's first paint. NULL MEANS "NOT LOOKED YET",
 * not "nothing seen": the decision on the table when the screen opens is
 * one the player is already looking at, so it alerts nobody. The loop
 * primes it with -1 when that first decision is not theirs.
 *
 * `dp` is the decision only when THIS client may answer it — the loop
 * passes null for a bot's pause, a remote seat's turn and a spectator,
 * which is how a spectator gets no alerts without a rule of its own.
 */
export function alertFor(
  previousSeq: number | null,
  dp: DecisionPoint | null,
  hidden: boolean,
  opts: AlertOptions,
): AlertKind[] {
  if (opts.alerts === false) return [];
  if (!dp || previousSeq === null || dp.seq === previousSeq) return [];
  const sound = opts.sound !== false;
  if (hidden) return sound ? ["title", "tone"] : ["title"];
  if (dp.seat === opts.turnSeat || !isUrgent(dp)) return [];
  return sound ? ["notice", "tone"] : ["notice"];
}

/** What the notice says. Names the KIND of question, never a card: the
 *  decision bar is where the detail is. */
export function alertMessage(dp: DecisionPoint): string {
  if (dp.options.some((o) => o.kind === "declareBlock")) return "You can block this action.";
  if (dp.window === "referendum.polling") return "Cast your vote.";
  if (dp.window.startsWith("combat.")) return "Your move in combat.";
  return "Your decision.";
}

/** The word the tab title alternates with. */
export const TITLE_ALERT = "Your decision";

// ── What the browser does with it. Untested by design: each is one call
// into an API the test environment does not have. ─────────────────────

let audio: AudioContext | null = null;

/**
 * A soft tone: a sine at 660 Hz, faded in over 20 ms and out over 350 ms
 * so it starts and stops without a click. Silent, not an error, where the
 * browser has no Web Audio or has not let this page make sound yet (most
 * hold audio until the page has had a click).
 */
export function playAlertTone(): void {
  try {
    const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    if (audio.state === "suspended") void audio.resume().catch(() => {});
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sine";
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.37);
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  } catch {
    // A tone is a courtesy; a browser that refuses one loses nothing.
  }
}

let blinkTimer: ReturnType<typeof setInterval> | null = null;
let blinkBase = "";

/**
 * Alternate the tab title with "Your decision" once a second until the
 * page is shown again. A second call while it blinks changes nothing, so
 * a run of decisions in a hidden tab is one blink, not several fighting.
 */
export function startTitleBlink(): void {
  if (typeof document === "undefined" || blinkTimer !== null) return;
  blinkBase = document.title;
  const stop = (): void => {
    if (document.hidden) return;
    if (blinkTimer !== null) clearInterval(blinkTimer);
    blinkTimer = null;
    document.title = blinkBase;
    document.removeEventListener("visibilitychange", stop);
  };
  blinkTimer = setInterval(() => {
    document.title = document.title === TITLE_ALERT ? blinkBase : TITLE_ALERT;
  }, 1000);
  document.addEventListener("visibilitychange", stop);
}
