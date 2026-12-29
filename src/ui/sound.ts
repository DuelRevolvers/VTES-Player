/**
 * SOUND (docs/meialua-ideas-design.md §11).
 *
 * WORKED OUT FROM TWO VIEWS, NEVER FROM EVENTS, like card movement (§3.5)
 * and blood flow (§3.6): `soundSnap` records what a sound can follow in
 * the painted view, and `cuesBetween` compares the last snapshot with this
 * one. A first paint has nothing to compare, so joining a game or
 * reloading replays nothing (the one exception is the shuffle, §11.2).
 *
 * Off until the player turns it on (Settings > General). The files are
 * fetched only once sound is on, after the first paint, and a cue that
 * comes before its file is loaded is skipped. All of them are Kenney's,
 * CC0, from Patch's asset library: `sounds/CREDITS.md`.
 */

import type { GameState } from "../engine/index.ts";

export type Cue =
  | "draw"
  | "place"
  | "lose"
  | "gain"
  | "move"
  | "hit"
  | "oust"
  | "shuffle"
  | "decision";

/** What a sound can follow in one painted view. */
export interface SoundSnap {
  /** The viewing seat's library size, or null with no viewing seat. */
  library: number | null;
  /** Every card id in play: minions, seat permanents, cards on minions. */
  inPlay: Set<string>;
  /** Ash heap sizes by seat. */
  ash: Map<string, number>;
  /** Pools by seat. */
  pool: Map<string, number>;
  /** Blood (or an ally's life) by minion id. */
  blood: Map<string, number>;
  ousted: Set<string>;
  combat: boolean;
  /** Still in the first turn: one `TurnBegan` or none. */
  firstTurn: boolean;
}

export function soundSnap(state: GameState, viewSeat: string | null): SoundSnap {
  const inPlay = new Set<string>();
  const ash = new Map<string, number>();
  const pool = new Map<string, number>();
  const blood = new Map<string, number>();
  const ousted = new Set<string>();
  let library: number | null = null;
  for (const s of state.seats) {
    if (s.id === viewSeat) library = s.library.length;
    pool.set(s.id, s.pool);
    ash.set(s.id, s.ashHeap?.length ?? 0);
    if (s.ousted) ousted.add(s.id);
    for (const p of s.permanents) inPlay.add(p.card.id);
    for (const m of s.minions) {
      inPlay.add(m.id);
      blood.set(m.id, m.blood);
      // A card turned face down is still drawn there (Kerrie).
      for (const p of [...m.attached, ...(m.turnedDown ?? [])]) inPlay.add(p.card.id);
    }
  }
  let turns = 0;
  for (const e of state.eventLog) if (e.type === "TurnBegan") turns++;
  return {
    library,
    inPlay,
    ash,
    pool,
    blood,
    ousted,
    combat: state.frames.some((f) => f.kind === "combat"),
    firstTurn: turns <= 1,
  };
}

/**
 * The sounds one paint earns: each kind at most once, in a fixed order.
 * `before` is null on the first paint, which earns only the shuffle, and
 * that only while the game is in its first turn.
 */
export function cuesBetween(before: SoundSnap | null, after: SoundSnap): Cue[] {
  if (!before) return after.firstTurn ? ["shuffle"] : [];
  const out: Cue[] = [];
  if (before.library !== null && after.library !== null && after.library < before.library) {
    out.push("draw");
  }
  let placed = false;
  for (const id of after.inPlay) if (!before.inPlay.has(id)) placed = true;
  for (const [seat, n] of after.ash) if (n > (before.ash.get(seat) ?? n)) placed = true;
  if (placed) out.push("place");
  // A minion entering or leaving play is not a change of blood, as in
  // `flowsBetween`: only an amount in both views counts.
  let fell = false;
  let rose = false;
  let bloodFell = false;
  const compare = (was: number | undefined, now: number, isBlood: boolean): void => {
    if (was === undefined || was === now) return;
    if (now < was) {
      fell = true;
      if (isBlood) bloodFell = true;
    } else rose = true;
  };
  for (const [seat, n] of after.pool) compare(before.pool.get(seat), n, false);
  for (const [id, n] of after.blood) compare(before.blood.get(id), n, true);
  if (bloodFell && (before.combat || after.combat)) out.push("hit");
  else if (fell && rose) out.push("move");
  else if (fell) out.push("lose");
  else if (rose) out.push("gain");
  for (const seat of after.ousted) {
    if (!before.ousted.has(seat)) {
      out.push("oust");
      break;
    }
  }
  return out;
}

/** How many takes each sound has on disk (`sounds/<cue>-<n>.ogg`). */
export const TAKES: Record<Cue, number> = {
  draw: 3,
  place: 3,
  lose: 3,
  gain: 3,
  move: 3,
  hit: 3,
  oust: 3,
  shuffle: 1,
  decision: 3,
};

/** A take and a pitch, from a number in [0, 1) for each. Pure, so a test
 *  can pin the ranges. */
export function pickTake(cue: Cue, r1: number, r2: number): { file: string; rate: number } {
  const n = Math.min(TAKES[cue] - 1, Math.floor(r1 * TAKES[cue]));
  return { file: `${cue}-${n + 1}.ogg`, rate: 0.94 + r2 * 0.12 };
}

// ── What the browser does with it. Untested by design, like the alert
// tone it replaces: each is a call into an API the test environment does
// not have, and each fails silently. ───────────────────────────────────

const URLS = import.meta.glob("./sounds/*.ogg", {
  query: "?url",
  import: "default",
  eager: true,
}) as Record<string, string>;

let ctx: AudioContext | null = null;
let gain: GainNode | null = null;
const buffers = new Map<string, AudioBuffer>();
let loading = false;

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctx) return null;
  ctx = new Ctx();
  gain = ctx.createGain();
  gain.connect(ctx.destination);
  return ctx;
}

/** Fetch and decode every file, once. Called after a paint while sound
 *  is on, so the first paint never waits for it. */
export function loadSounds(): void {
  if (loading) return;
  const ac = context();
  if (!ac) return;
  loading = true;
  for (const [path, url] of Object.entries(URLS)) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    void fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => ac.decodeAudioData(b))
      .then((buf) => buffers.set(name, buf))
      .catch(() => {});
  }
}

/** Let the page make sound: browsers hold audio until a click, and the
 *  Sound switch is one. */
export function wakeSound(): void {
  try {
    const ac = context();
    if (ac && ac.state === "suspended") void ac.resume().catch(() => {});
  } catch {
    // Nothing to wake.
  }
}

/** Play each cue at `volume` (0 to 1). A cue whose file is not loaded
 *  yet is skipped. */
export function playCues(cues: readonly Cue[], volume: number): void {
  if (cues.length === 0) return;
  try {
    const ac = context();
    if (!ac || !gain) return;
    if (ac.state === "suspended") void ac.resume().catch(() => {});
    gain.gain.value = Math.max(0, Math.min(1, volume));
    for (const cue of cues) {
      const { file, rate } = pickTake(cue, Math.random(), Math.random());
      const buf = buffers.get(file);
      if (!buf) continue;
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      src.connect(gain);
      src.start();
    }
  } catch {
    // A sound is a courtesy; a browser that refuses one loses nothing.
  }
}
