/**
 * Report a problem (docs/meialua-ideas-design.md §8.5).
 *
 * ONE FILE, DOWNLOADED, SENT NOWHERE. The player attaches it to their
 * report themselves; the platform has no backend to send it to and is not
 * getting one (profiles are local only).
 *
 * WHAT IT HOLDS DEPENDS ON WHO MADE IT:
 *  - The HOST holds the engine, so a host's report carries the whole
 *    saved game: the setup and every decision, which replays exactly.
 *    That means every hand and deck, and the dialog says so first.
 *  - A GUEST holds only the state the host sent its seat (`redactFor`,
 *    then `wireState`, which leaves off the command log and the RNG). Its
 *    report carries that and nothing more, so it cannot leak another
 *    player's hand, and it cannot be replayed.
 *
 * Both carry the log lines as this player's screen narrated them, so a
 * person reading the report can follow it without opening the game.
 */

import type { GameState } from "../engine/index.ts";
import { PLATFORM_VERSION } from "../version.ts";
import type { SavedGame } from "./history.ts";
import { downloadJson, isSavedGame } from "./history.ts";
import { narrate } from "./narrate.ts";

/** A guest's state as it goes in the report: no command log, no RNG. */
export type MaskedState = Omit<GameState, "commandLog" | "rngState">;

export interface GameReport {
  kind: "vtes-report";
  reportVersion: 1;
  /** The platform that wrote it, so a fix can be checked against it. */
  platformVersion: string;
  /** When it was made, as an ISO time. */
  createdAt: string;
  /** What the player typed about the problem. May be empty. */
  description: string;
  /** The log as this player's screen showed it, one line each. */
  log: string[];
  /** A host's report: the whole game, which replays exactly. */
  save?: SavedGame;
  /** A guest's report: their seat and what it could see. */
  guest?: { seat: string | null; state: MaskedState };
}

/** The log lines a state narrates, in order — the words on the screen. */
export function reportLog(state: GameState): string[] {
  const lines: string[] = [];
  for (const ev of state.eventLog) {
    const line = narrate(ev, state);
    if (line) lines.push(line.text);
  }
  return lines;
}

/**
 * A host's report. `state` is what this player's screen shows, for the
 * log; `save` is the whole game.
 */
export function hostReport(save: SavedGame, state: GameState, description: string, now = new Date()): GameReport {
  return {
    kind: "vtes-report",
    reportVersion: 1,
    platformVersion: PLATFORM_VERSION,
    createdAt: now.toISOString(),
    description,
    log: reportLog(state),
    save,
  };
}

/**
 * A guest's report. `state` is the state the host sent this seat. The
 * command log and the RNG are taken off again here, although the wire
 * already leaves them off: this file is the last place they could leak
 * from, so it does not depend on the sender.
 */
export function guestReport(
  seat: string | null,
  state: GameState,
  description: string,
  now = new Date(),
): GameReport {
  const { commandLog: _commands, rngState: _rng, ...masked } = state as GameState & { rngState?: unknown };
  return {
    kind: "vtes-report",
    reportVersion: 1,
    platformVersion: PLATFORM_VERSION,
    createdAt: now.toISOString(),
    description,
    log: reportLog(state),
    guest: { seat, state: masked as MaskedState },
  };
}

/** Whether a parsed file is a report this platform wrote. */
export function isGameReport(value: unknown): value is GameReport {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Partial<GameReport>;
  if (r.kind !== "vtes-report" || r.reportVersion !== 1) return false;
  if (typeof r.platformVersion !== "string" || typeof r.createdAt !== "string") return false;
  if (typeof r.description !== "string") return false;
  if (!Array.isArray(r.log) || !r.log.every((l) => typeof l === "string")) return false;
  // Exactly one of the two: a host's game or a guest's view.
  if ((r.save === undefined) === (r.guest === undefined)) return false;
  if (r.save !== undefined && !isSavedGame(r.save)) return false;
  if (r.guest !== undefined && (typeof r.guest !== "object" || r.guest === null)) return false;
  return true;
}

/**
 * What **Open a report** found in a file (§8.5): a game to step through
 * (a host's report, or a plain saved game, which a host's report holds
 * anyway), or a guest's report, which is a still picture.
 */
export type OpenedReport =
  | { kind: "game"; save: SavedGame; report: GameReport | null }
  | { kind: "guest"; report: GameReport & { guest: NonNullable<GameReport["guest"]> } };

export function openedReportFrom(parsed: unknown): OpenedReport {
  if (isGameReport(parsed)) {
    if (parsed.save) return { kind: "game", save: parsed.save, report: parsed };
    return { kind: "guest", report: parsed as GameReport & { guest: NonNullable<GameReport["guest"]> } };
  }
  if (isSavedGame(parsed)) return { kind: "game", save: parsed, report: null };
  throw new Error("that file is not a report or a saved game");
}

/** Read a picked file for the viewer. */
export async function readReportFile(file: File): Promise<OpenedReport> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error("that file is not a report or a saved game");
  }
  return openedReportFrom(parsed);
}

/** A guest's masked state, made whole enough to draw: it travelled with
 *  no command log, and a table that is only looked at needs none. */
export function guestStateOf(report: { guest: NonNullable<GameReport["guest"]> }): GameState {
  return { ...report.guest.state, commandLog: [] } as unknown as GameState;
}

/** Offer the report as a .json download. */
export function downloadReport(report: GameReport): void {
  downloadJson(report, "vtes-report");
}
