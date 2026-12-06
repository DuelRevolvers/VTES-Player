/**
 * EVENT PLAYBACK (docs/meialua-ideas-design.md §3.2).
 *
 * One move can make many events at once (a combat's damage, a torpor, a
 * burn), and they all land in one repaint. This turns the events since the
 * last paint into SCENES, one per narrated line, which the table plays as
 * a banner, one at a time.
 *
 * THE WORDS ARE THE LOG'S. Each scene is `narrate`'s line, so the banner
 * can never say something the log doesn't. On a guest the state is the
 * masked one, so the banner shows only what that player may see.
 *
 * THE BANNER NEVER HOLDS BACK A DECISION unless the player asks it to
 * (**Wait for events before my decision**, a setting on this client): the
 * pass clock runs on the host, and a prompt waiting behind a banner would
 * spend time its player never saw.
 */

import type { GameEvent, GameState } from "../engine/index.ts";
import { narrate, type LogLine, type LogWeight } from "./narrate.ts";

export interface Scene {
  /** The event the scene starts at, as an index into the log. */
  firstEvent: number;
  line: LogLine;
  /** Minor lines after it, which join it rather than taking a turn. */
  minor: string[];
  /** The card played, when the scene is a card being played. */
  card?: string;
  /** How long it shows, before any speed-up for a long queue. */
  ms: number;
}

/** How long a line shows, by weight. A minor line never gets a scene of
 *  its own, so its time is 0. */
export const SCENE_MS: Record<LogWeight, number> = { major: 3000, normal: 1500, minor: 0 };

/** The scenes for `events[from…]`, in event order. A minor line joins the
 *  scene before it, and is dropped when there is none in this batch. */
export function scenesFrom(
  events: readonly GameEvent[],
  from: number,
  state: GameState,
): Scene[] {
  const out: Scene[] = [];
  for (let i = Math.max(0, from); i < events.length; i++) {
    const ev = events[i];
    if (!ev) continue;
    const line = narrate(ev, state);
    if (!line) continue;
    if (line.weight === "minor") {
      out[out.length - 1]?.minor.push(line.text);
      continue;
    }
    out.push({
      firstEvent: i,
      line,
      minor: [],
      ...(ev.type === "CardPlayed" ? { card: ev.name } : {}),
      ms: SCENE_MS[line.weight],
    });
  }
  return out;
}

/**
 * How long a scene shows while `waiting` more are queued behind it.
 *
 * Bots move faster than the banner reads (Fast is 400 ms a move), so a
 * queue that only ever played at full length would fall further and
 * further behind the table. Past two waiting, each scene shortens in
 * proportion, never below 400 ms.
 */
export function sceneMs(scene: Scene, waiting: number): number {
  if (waiting <= 2) return scene.ms;
  return Math.max(400, Math.round((scene.ms * 2) / waiting));
}

/** What the table has seen of the log, and the scenes still to play. */
export interface Playback {
  /** The log length at the last paint. */
  seen: number;
  queue: Scene[];
}

/**
 * Catch the playback up with the log.
 *
 * The FIRST call queues nothing: joining a game or reloading starts at the
 * event count of the first paint, and never replays the past. A log that
 * got SHORTER was rewound (undo, a load, a restart), and its queue is
 * about events that no longer happened, so it is dropped.
 */
export function catchUp(pb: Playback | null, state: GameState): Playback {
  const len = state.eventLog.length;
  if (!pb || len < pb.seen) return { seen: len, queue: [] };
  if (len === pb.seen) return pb;
  return { seen: len, queue: [...pb.queue, ...scenesFrom(state.eventLog, pb.seen, state)] };
}
