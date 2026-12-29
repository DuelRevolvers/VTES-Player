/**
 * The report viewer (docs/meialua-ideas-design.md §8.5).
 *
 * A READ-ONLY TRANSPORT. The table is drawn by the same class as a real
 * game (`DebugApp` in loop.ts), through the same `GameTransport` seam, so
 * nothing about the table had to learn what a report is. What makes it
 * read-only is all here:
 *  - `decision()` is always null, so no button is ever offered;
 *  - `choose()` always refuses;
 *  - `history` is null, so Undo, Save and Load are not drawn;
 *  - no agent is attached to any seat, so no bot ever acts.
 *
 * `view()` is the WHOLE state, unredacted: a viewer looks at every hand.
 * A host's report already holds every hand and deck, and its dialog said
 * so before it was downloaded.
 *
 * STEPPING IS THE REPLAY UNDO USES (`replay` in history.ts): a fresh engine
 * from the setup, with a prefix of the command log applied. Forward is one
 * more command on the live engine. Back would replay from the deal every
 * click, which is slow late in a long game, so the opening pass keeps a
 * copy of the state every `CHECKPOINT_EVERY` decisions and Back replays
 * from the nearest one. The engine keeps nothing outside `GameState`
 * between decisions (its transient fields are empty then), so an engine
 * built on a copied state carries on exactly as the original did; the
 * tests pin that against a straight replay.
 *
 * A GUEST'S REPORT has no command log to step through. It opens as a
 * still picture of the state that seat was sent: zero decisions, no step.
 */

import type { DecisionPoint, GameState, SeatId, VtesEngine } from "../engine/index.ts";
import { HAND_PLAY_ON, isHandPlaySwitch } from "../engine/index.ts";
import type { SavedGame } from "./history.ts";
import { engineOn, freshEngine, loggedOption } from "./history.ts";
import type { GameTransport } from "./transport.ts";

/** How far apart the opening pass keeps a copy of the state. */
export const CHECKPOINT_EVERY = 50;

/** A command the replay could not apply, and why. */
export interface ReplayFailure {
  /** Its index in the command log, from 0: decision `at + 1` failed. */
  at: number;
  reason: string;
}

/** What the next decision in the report was, for the viewer bar. */
export interface NextMove {
  seat: SeatId;
  /** The option's label as the table offered it, or its id when the
   *  option is not on the list (which a failed replay would show). */
  label: string;
}

/** How the last change moved the cursor: one step forward is played as
 *  events; anything else is a jump, and the table skips the playback. */
export type ReplayMove = "forward" | "jump";

export class ReplayTransport implements GameTransport {
  readonly history = null;
  private engine: VtesEngine;
  private pos: number;
  /** Decisions this report holds that replay cleanly. */
  readonly total: number;
  /** The first command that would not replay, or null. */
  readonly failure: ReplayFailure | null;
  /** True for a guest's report: one state, nothing to step through. */
  readonly still: boolean;
  private readonly save: SavedGame | null;
  private readonly checkpoints = new Map<number, GameState>();
  private readonly listeners = new Set<() => void>();
  private moved: ReplayMove = "jump";

  constructor(source: { save: SavedGame } | { state: GameState }) {
    if ("state" in source) {
      this.save = null;
      this.still = true;
      this.engine = engineOn(source.state);
      this.pos = 0;
      this.total = 0;
      this.failure = null;
      return;
    }
    this.save = source.save;
    this.still = false;
    // THE OPENING PASS replays the whole log once: it finds the first
    // command that will not apply, keeps the checkpoints, and leaves the
    // viewer at End, the moment the report was made.
    const engine = freshEngine(source.save.setup);
    this.checkpoints.set(0, structuredClone(engine.state));
    const commands = source.save.commands;
    let failure: ReplayFailure | null = null;
    let done = 0;
    for (const cmd of commands) {
      try {
        engine.choose(loggedOption(engine, cmd.option));
      } catch (err) {
        failure = { at: done, reason: err instanceof Error ? err.message : String(err) };
        break;
      }
      done++;
      if (done % CHECKPOINT_EVERY === 0) this.checkpoints.set(done, structuredClone(engine.state));
    }
    this.engine = engine;
    this.pos = done;
    this.total = done;
    this.failure = failure;
  }

  /** Decisions applied so far: the table shows the game after this many. */
  get position(): number {
    return this.pos;
  }

  /** How the cursor last moved. */
  get lastMove(): ReplayMove {
    return this.moved;
  }

  /** The decision that comes next in the report, or null at End. */
  nextMove(): NextMove | null {
    const cmd = this.save?.commands[this.pos];
    if (!cmd || this.pos >= this.total) return null;
    // The switch is a step here, as the report recorded it, but no option.
    if (isHandPlaySwitch(cmd.option)) {
      const way = cmd.option === HAND_PLAY_ON ? "on" : "off";
      return { seat: cmd.seat, label: `the host turns ${way} Play cards by hand` };
    }
    const id = loggedOption(this.engine, cmd.option);
    const option = this.engine.decision()?.options.find((o) => o.id === id);
    return { seat: cmd.seat, label: option?.label ?? cmd.option };
  }

  /** The seat that decides next, or null at End and in a still picture. */
  nextSeat(): SeatId | null {
    return this.nextMove()?.seat ?? null;
  }

  forward(): void {
    if (!this.save || this.pos >= this.total) return;
    this.engine.choose(loggedOption(this.engine, this.save.commands[this.pos]!.option));
    this.pos++;
    this.moved = "forward";
    this.emit();
  }

  back(): void {
    if (this.pos > 0) this.goTo(this.pos - 1);
  }

  start(): void {
    this.goTo(0);
  }

  end(): void {
    this.goTo(this.total);
  }

  /** Show the game after `n` decisions, clamped to the report. */
  goTo(n: number): void {
    if (!this.save) return;
    const target = Math.max(0, Math.min(this.total, Math.floor(n)));
    if (target === this.pos) return;
    // From the live engine when the target is ahead of it; otherwise from
    // the nearest checkpoint at or before the target.
    if (target < this.pos) {
      const from = Math.floor(target / CHECKPOINT_EVERY) * CHECKPOINT_EVERY;
      const kept = structuredClone(this.checkpoints.get(from)!);
      this.engine = engineOn(kept);
      this.pos = from;
    }
    while (this.pos < target) {
      this.engine.choose(loggedOption(this.engine, this.save.commands[this.pos]!.option));
      this.pos++;
    }
    this.moved = "jump";
    this.emit();
  }

  // -- GameTransport ---------------------------------------------------------

  /** Never a decision: nobody may choose in a report. */
  decision(): DecisionPoint | null {
    return null;
  }

  view(): GameState {
    return this.engine.state;
  }

  choose(_optionId: string): Promise<void> {
    return Promise.reject(new Error("a report is read-only"));
  }

  onChanged(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}
