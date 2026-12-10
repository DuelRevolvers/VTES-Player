/**
 * The host's book of stand-in card IDs (docs/stand-in-ids-design.md §3.7).
 *
 * `src/engine/wire.ts` does the rewriting and draws no randomness; this
 * class holds what it is handed: the stable alias of every card, every
 * viewer's masked event log, and nothing else.
 *
 * STABLE ALIASES ARE RANDOM, from `crypto.getRandomValues` — never the
 * game's seeded RNG, which would change every later shuffle and break
 * replays (architecture principle 2). One per card for the whole table:
 * a random name tells nobody anything.
 *
 * THE MASKED LOG IS APPEND-ONLY, so each event is masked once per viewer
 * and kept. Every viewer's copy is made AT THE SAME MOMENT, in log order,
 * because a card that moves somewhere face down takes a new alias there
 * (`HiddenSight.rekey`), and an event must show the alias the card had
 * when it happened, whoever joins later. When the real log stops agreeing
 * with what was masked (an undo, a restart, a load), the caches are cut
 * back to where they agree.
 */

import type { DecisionPoint, GameEvent, GameState } from "../engine/index.ts";
import type { StandIns, Viewer } from "../engine/wire.ts";
import {
  collectCardIds,
  hiddenIdsOf,
  maskEvent,
  sightOf,
  wireDecision,
  wireState,
} from "../engine/wire.ts";

/** `k:` and 12 hexadecimal digits. */
function randomAlias(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return `k:${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export class AliasBook implements StandIns {
  readonly ids = new Set<string>();
  private readonly stableOf = new Map<string, string>();
  private readonly used = new Set<string>();
  /** The real events already masked, by reference, to see where the real
   *  log was rewritten under us. */
  private readonly seen: GameEvent[] = [];
  private readonly logs = new Map<Viewer, GameEvent[]>();

  constructor(private readonly fresh: () => string = randomAlias) {}

  stable(id: string): string {
    let alias = this.stableOf.get(id);
    if (alias === undefined) alias = this.rename(id);
    return alias;
  }

  private rename(id: string): string {
    let alias = this.fresh();
    while (this.used.has(alias)) alias = this.fresh();
    this.used.add(alias);
    const old = this.stableOf.get(id);
    if (old !== undefined) this.realOf.delete(old);
    this.stableOf.set(id, alias);
    this.realOf.set(alias, id);
    return alias;
  }

  /** Stable alias → real ID, for the aliases in use now. A card renamed
   *  when it went face down loses its old one. */
  private readonly realOf = new Map<string, string>();

  /** The real ID behind a stable alias, or undefined. */
  real(alias: string): string | undefined {
    return this.realOf.get(alias);
  }

  /** The alias a real card ID goes out under, or undefined for a string
   *  that names no card. Unlike `stable`, it never makes one up. */
  known(id: string): string | undefined {
    return this.ids.has(id) ? this.stable(id) : undefined;
  }

  /**
   * The cards face up to EVERY player, by alias, for Ping
   * (docs/meialua-ideas-design.md §6.3): the stable aliases in the state a
   * spectator is sent, the log left out. `spectator` is `redactFor` of the
   * real state for nobody.
   */
  publicAliases(spectator: GameState): Set<string> {
    const found = new Set<string>();
    // `collectCardIds` leaves the log out: a card named there may be face
    // down now.
    collectCardIds(this.state(spectator, null), found);
    for (const id of found) if (!this.realOf.has(id)) found.delete(id);
    return found;
  }

  /** The state one viewer is sent. `redacted` is `redactFor` of the real
   *  state for that viewer (a spectator's for `null`). */
  state(redacted: GameState, viewer: Viewer): GameState {
    this.refresh(redacted);
    return wireState(redacted, [...(this.logs.get(viewer) ?? [])], this);
  }

  /** The deciding viewer's own decision, and its way back. */
  decision(
    dp: DecisionPoint,
    redacted: GameState,
  ): { decision: DecisionPoint; answers: Map<string, string> } {
    this.refresh(redacted);
    return wireDecision(dp, redacted, this);
  }

  /**
   * Catch the masked logs up with the real one. Any redacted copy will do:
   * every copy holds every card ID and shares the real event objects.
   */
  private refresh(redacted: GameState): void {
    collectCardIds(redacted, this.ids);
    if (this.logs.size === 0) {
      for (const seat of redacted.seats) this.logs.set(seat.id, []);
      this.logs.set(null, []);
    }
    const log = redacted.eventLog;
    let agree = Math.min(this.seen.length, log.length);
    if (agree > 0 && log[agree - 1] !== this.seen[agree - 1]) {
      agree = 0;
      while (agree < this.seen.length && agree < log.length && log[agree] === this.seen[agree]) {
        agree += 1;
      }
    }
    this.seen.length = agree;
    for (const masked of this.logs.values()) masked.length = agree;
    for (let i = agree; i < log.length; i++) this.process(log[i]!);
  }

  private process(e: GameEvent): void {
    const sight = sightOf(e);
    if (sight !== "public") {
      const named = hiddenIdsOf(e, sight);
      // A card that left the state before the host ever saw it (removed
      // from the game before this session began) is known only here.
      for (const id of named) this.ids.add(id);
      if (sight.rekey && !sight.saw(e, null)) for (const id of named) this.rename(id);
    }
    for (const [viewer, masked] of this.logs) masked.push(maskEvent(e, viewer, this));
    this.seen.push(e);
  }
}
