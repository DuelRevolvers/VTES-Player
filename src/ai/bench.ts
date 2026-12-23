/**
 * Comparing two AI policies fairly (docs/ai-bench-design.md).
 *
 * `batch.ts` answers "does the AI play a whole game without falling
 * over". This answers a harder question: **is policy B better than policy
 * A** — and it exists because until now nothing could tell.
 *
 * Three things make an answer meaningless, and each is dealt with here:
 *
 *  1. **Different decks.** `npm run simulate` plays the playtest snapshot,
 *     where the seats hold different decks and different pools. A win
 *     there measures the deck. So a match is a MIRROR: the same deck in
 *     every seat, dealt fresh (p. 14), so the only thing that differs is
 *     who is deciding.
 *
 *  2. **Seat position.** Your prey and your predator are fixed by where
 *     you sit, and the seat that starts is chosen by the deal. So every
 *     seed is played once per ROTATION of the policy assignment: each
 *     policy sits in each seat the same number of times, against the same
 *     shuffle. That is a paired design, and it is what makes a few hundred
 *     games enough.
 *
 *  3. **Noise.** A difference is reported with a margin, so a 0.05 that
 *     means nothing looks like a 0.05 that means nothing.
 *
 * The metric is VICTORY POINTS, not wins. VTES is a multiplayer game
 * where "winning" is one seat out of four or five, so win counts throw
 * away most of what happened; VPs are the game's own measure and every
 * oust shows up in them (p. 43).
 *
 * Like `batch.ts`, this takes a `buildState` rather than importing the
 * deck builder: the AI layer must not reach into the UI's, so the caller
 * wires the decks (principle 1).
 *
 * It is in two halves so a run can be split across processes: `playGames`
 * plays and returns one raw row per game, and `summarizeGames` is pure
 * arithmetic over rows. Merge ROWS, in deal order, never averages.
 */

import type { Agent } from "../engine/agent.ts";
import type { HandlerRegistry } from "../engine/handlers.ts";
import type { GameState, SeatId } from "../engine/state.ts";
import { runGame, type GameResult } from "./batch.ts";

/** One contender. `make` is called per seat per game, so a policy that
 *  holds state cannot leak it from one game into the next. */
export interface PolicySpec {
  name: string;
  make: (seed: number) => Agent;
}

export interface MatchOptions {
  /** The two policies to compare. The same spec twice is the CONTROL
   *  run — see `AA` in the tests: it must come out a dead heat, or the
   *  harness is measuring itself. */
  policies: [PolicySpec, PolicySpec];
  /** Seat ids, in table order. Length decides the rotation count. */
  seats: SeatId[];
  /** How many distinct deals. Each is played `seats.length` times. */
  deals: number;
  /** First deal's seed; later deals use seed + n. */
  seed: number;
  buildState: (seed: number) => GameState;
  registry: HandlerRegistry;
  onGame?: (r: GameResult, policyBySeat: Record<SeatId, string>, index: number) => void;
}

export interface PolicyScore {
  name: string;
  /** How many seats-worth of games this policy played. */
  games: number;
  meanVictoryPoints: number;
  /** Standard error of that mean — the honest width of the answer. */
  standardError: number;
  /** Games in which this policy's seat held the most VPs (ties count for
   *  nobody, the way a shared lead is not a win). */
  wins: number;
  /** Games in which this policy's seat was ousted. */
  ousted: number;
}

export interface MatchSummary {
  policies: [PolicyScore, PolicyScore];
  /** Mean VP of the first policy minus the second. */
  difference: number;
  /** 95% margin on that difference. A difference smaller than its own
   *  margin is not a finding. */
  margin: number;
  /** True when the difference clears its margin. */
  significant: boolean;
  games: number;
  draws: number;
  errors: number;
  /** Mean VP by SEAT INDEX, whoever was sitting there — the seat bias the
   *  rotation exists to cancel. Reported so it can be seen rather than
   *  assumed away. */
  meanVictoryPointsBySeat: number[];
  /** One reproducing seed per distinct error message. */
  errorSeeds: Record<string, number>;
  /** 95% margin with each DEAL as one sample: the rotations of a deal share
   *  a shuffle, so they are averaged before the standard error is taken. */
  dealMargin: number;
  /** Per side: what a search agent did and overruled. `null` for a side
   *  whose agent exposes no counters (a plain policy). */
  search: [SearchStats | null, SearchStats | null];
  /** Per side: time spent in `decide`, for search agents only. Wall clock,
   *  so it is the one field two identical runs may disagree on. */
  timing: [TimingStats | null, TimingStats | null];
}

export interface OverruleTally {
  decisions: number;
  overruled: number;
}

export interface SearchStats {
  /** By the policy's option kind. */
  tally: Record<string, OverruleTally>;
  /** By `"<policy kind>-><chosen kind>"`. */
  overrules: Record<string, number>;
  simulationsRun: number;
  simulationFailures: number;
  /** Whatever else the agent counts, by its own names. Absent when it
   *  counts nothing else. */
  counters?: Record<string, number>;
}

export interface TimingStats {
  calls: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}

/** What the bench reads off an agent, structurally: a policy has none of
 *  it, and works all the same. */
interface SearchCounters {
  tally?: Record<string, OverruleTally>;
  overrules?: Record<string, number>;
  simulationsRun?: number;
  simulationFailures?: number;
  counters?: Record<string, number>;
}

/** One game, raw. Plain data, so it can cross a process boundary. */
export interface GameRow {
  /** Which match the deal belongs to (a deck name, when runs are pooled). */
  group: string;
  deal: number;
  seed: number;
  rotation: number;
  /** Policy index by seat index. */
  which: number[];
  /** By seat index, as is `ousted`. */
  victoryPoints: number[];
  ousted: boolean[];
  /** Seat index holding the most VPs alone, or null on a shared lead. */
  leader: number | null;
  draw: boolean;
  error?: string;
  /** Counters for this game, summed over each side's seats. */
  search: [SearchStats | null, SearchStats | null];
  decisionMs: [number[], number[]];
}

/**
 * Which policy sits in which seat, for one rotation.
 *
 * A BLOCK — the first half of the table to policy 0, the rest to policy 1
 * — rotated one seat per pass. Every policy sits in every seat the same
 * number of times across the full set of rotations.
 *
 * It was written as an ALTERNATING pattern first, and that was a real
 * bug: `[0,1,0,1]` rotated by one is `[1,0,1,0]` and then `[0,1,0,1]`
 * again, so a 4-seat table produced only TWO distinct assignments and
 * played each twice. Half the games were exact duplicates — same deal,
 * same seating, same dice — which wasted the time and, worse, told the
 * margin it had twice the sample it really did. The control run gave
 * exactly 0.000, which was the tell: a measurement that cannot come out
 * any other way is not a measurement.
 */
export function assignment(rotation: number, seats: number): number[] {
  const half = Math.ceil(seats / 2);
  const out: number[] = [];
  for (let i = 0; i < seats; i++) {
    // Which seat of the base pattern this seat is playing this rotation.
    const base = (i - rotation + seats * seats) % seats;
    out.push(base < half ? 0 : 1);
  }
  return out;
}

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Standard error of the mean. Zero for fewer than two samples, because
 *  one game says nothing about spread. */
function standardError(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  const variance = xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(variance / xs.length);
}

/** Add one set of counters into a running total (`null` when neither has
 *  any). Always copies, so no agent's own objects are ever mutated. */
function addCounters(into: SearchStats | null, from: SearchCounters | null): SearchStats | null {
  if (
    !from ||
    (from.tally === undefined &&
      from.overrules === undefined &&
      from.simulationsRun === undefined &&
      from.simulationFailures === undefined &&
      from.counters === undefined)
  ) {
    return into;
  }
  const out = into ?? { tally: {}, overrules: {}, simulationsRun: 0, simulationFailures: 0 };
  for (const [kind, t] of Object.entries(from.tally ?? {})) {
    const sum = (out.tally[kind] ??= { decisions: 0, overruled: 0 });
    sum.decisions += t.decisions;
    sum.overruled += t.overruled;
  }
  for (const [key, n] of Object.entries(from.overrules ?? {})) {
    out.overrules[key] = (out.overrules[key] ?? 0) + n;
  }
  out.simulationsRun += from.simulationsRun ?? 0;
  out.simulationFailures += from.simulationFailures ?? 0;
  if (from.counters) {
    const sums = (out.counters ??= {});
    for (const [key, n] of Object.entries(from.counters)) sums[key] = (sums[key] ?? 0) + n;
  }
  return out;
}

/** The same agent, with each `decide` call's duration pushed to `times`. */
function timed(agent: Agent, times: number[]): Agent {
  return {
    decide: (...args: Parameters<Agent["decide"]>) => {
      const t0 = performance.now();
      const choice = agent.decide(...args);
      times.push(performance.now() - t0);
      return choice;
    },
  };
}

/**
 * Play the deals `from .. from + count - 1` of a match, every rotation of
 * each, and return the raw rows. A deal's seed depends only on its number,
 * so any split of the deals plays the same games.
 */
export function playGames(
  opts: MatchOptions,
  from = 0,
  count = opts.deals - from,
  group = "",
): GameRow[] {
  const { policies, seats, seed, buildState, registry } = opts;
  const rows: GameRow[] = [];

  for (let d = from; d < from + count; d++) {
    const gameSeed = seed + d;
    for (let rotation = 0; rotation < seats.length; rotation++) {
      const which = assignment(rotation, seats.length);
      const agents: Record<SeatId, Agent> = {};
      const made: Agent[] = [];
      const decisionMs: [number[], number[]] = [[], []];
      const policyBySeat: Record<SeatId, string> = {};
      seats.forEach((id, i) => {
        const side = which[i]!;
        const p = policies[side]!;
        // The tie-breaking stream belongs to the SEAT, not to the policy:
        // rotating the assignment must not also change the dice, or the
        // rotation would be measuring two things at once.
        const agent = p.make(gameSeed * 1000 + i);
        made.push(agent);
        const searches = (agent as SearchCounters).simulationsRun !== undefined;
        agents[id] = searches ? timed(agent, decisionMs[side]!) : agent;
        policyBySeat[id] = p.name;
      });

      // Every rotation replays the SAME DEAL. That is the whole point of
      // the pairing: the shuffle is held constant and only the seating of
      // the policies moves.
      const result = runGame(gameSeed, buildState(gameSeed), agents, registry);

      const search: GameRow["search"] = [null, null];
      made.forEach((agent, i) => {
        const side = which[i]!;
        search[side] = addCounters(search[side]!, agent as SearchCounters);
      });
      const points = seats.map((id) => result.victoryPoints[id] ?? 0);
      const best = Math.max(...points);
      const leaders = points.flatMap((v, i) => (v === best ? [i] : []));
      const row: GameRow = {
        group,
        deal: d,
        seed: gameSeed,
        rotation,
        which,
        victoryPoints: points,
        ousted: seats.map((id) => (result.pool[id] ?? 0) <= 0),
        // A shared lead is nobody's win — otherwise a four-way tie on
        // zero would count as four wins.
        leader: leaders.length === 1 ? leaders[0]! : null,
        draw: result.winner === null,
        search,
        decisionMs,
      };
      if (result.error) row.error = result.error;
      rows.push(row);
      opts.onGame?.(result, policyBySeat, d * seats.length + rotation);
    }
  }
  return rows;
}

function timingOf(times: number[]): TimingStats | null {
  if (times.length === 0) return null;
  const sorted = [...times].sort((a, b) => a - b);
  return {
    calls: sorted.length,
    meanMs: mean(sorted),
    p95Ms: sorted[Math.ceil(0.95 * sorted.length) - 1]!,
    maxMs: sorted[sorted.length - 1]!,
  };
}

/** Turn raw rows into the result. Pure: rows in the same order give the
 *  same numbers to the last bit, however they were played. */
export function summarizeGames(rows: GameRow[], names: [string, string]): MatchSummary {
  const vp: [number[], number[]] = [[], []];
  /**
   * Per GAME, policy 0's mean VP minus policy 1's.
   *
   * This is what the margin is computed from, and it has to be, because
   * the two policies' scores come out of the SAME game and are strongly
   * negatively correlated — the victory points in a game are close to a
   * fixed total (an oust each, plus one for the last standing, p. 43), so
   * one policy scoring more forces the other to score less.
   *
   * Treating them as two independent samples — `sqrt(seA² + seB²)` — gets
   * this exactly backwards: `Var(A-B) = Var(A) + Var(B) - 2Cov(A,B)`, and
   * a negative covariance makes the true variance LARGER than that
   * formula, not smaller. So the first version reported margins that were
   * too NARROW, which is the dangerous direction: it would have called
   * noise a finding. A paired difference measures the thing directly and
   * needs no covariance term at all.
   *
   * It is a mean per seat rather than a total, so an odd-sized table —
   * where one policy holds one more seat — is not counted as ahead for
   * having more chairs.
   */
  const perGameDiff: number[] = [];
  const diffsByDeal = new Map<string, number[]>();
  const wins = [0, 0];
  const ousted = [0, 0];
  const seatVp: number[][] = [];
  const errorSeeds: Record<string, number> = {};
  const search: MatchSummary["search"] = [null, null];
  const times: [number[], number[]] = [[], []];
  let draws = 0;
  let errors = 0;

  for (const row of rows) {
    if (row.error) {
      errors++;
      errorSeeds[row.error] ??= row.seed;
    }
    if (row.draw) draws++;

    const inGame: [number[], number[]] = [[], []];
    row.which.forEach((p, i) => {
      const points = row.victoryPoints[i]!;
      vp[p]!.push(points);
      inGame[p]!.push(points);
      (seatVp[i] ??= []).push(points);
      if (row.leader === i) wins[p]!++;
      if (row.ousted[i]) ousted[p]!++;
    });
    // Only when both policies actually had a seat: a one-sided game
    // says nothing about the difference between them.
    if (inGame[0].length > 0 && inGame[1].length > 0) {
      const diff = mean(inGame[0]) - mean(inGame[1]);
      perGameDiff.push(diff);
      const key = `${row.group}\n${row.deal}`;
      const deal = diffsByDeal.get(key);
      if (deal) deal.push(diff);
      else diffsByDeal.set(key, [diff]);
    }
    for (const side of [0, 1] as const) {
      search[side] = addCounters(search[side], row.search[side]);
      for (const ms of row.decisionMs[side]) times[side].push(ms);
    }
  }

  const score = (i: 0 | 1): PolicyScore => ({
    name: names[i],
    games: vp[i].length,
    meanVictoryPoints: mean(vp[i]),
    standardError: standardError(vp[i]),
    wins: wins[i]!,
    ousted: ousted[i]!,
  });
  const a = score(0);
  const b = score(1);
  // Both read off the SAME per-game differences, so the headline number
  // and the margin can never disagree about which way the result went.
  const difference = mean(perGameDiff);
  const margin = 1.96 * standardError(perGameDiff);

  return {
    policies: [a, b],
    difference,
    margin,
    significant: Math.abs(difference) > margin,
    games: rows.length,
    draws,
    errors,
    meanVictoryPointsBySeat: seatVp.map(mean),
    errorSeeds,
    dealMargin: 1.96 * standardError([...diffsByDeal.values()].map(mean)),
    search,
    timing: [timingOf(times[0]), timingOf(times[1])],
  };
}

export function runMatch(opts: MatchOptions): MatchSummary {
  return summarizeGames(playGames(opts), [opts.policies[0].name, opts.policies[1].name]);
}

/** The overrule tally, simulation counts and decision times of each side
 *  that has them. Empty for a match between two plain policies. */
export function formatSearch(s: MatchSummary): string[] {
  const lines: string[] = [];
  for (const side of [0, 1] as const) {
    const stats = s.search[side];
    if (!stats) continue;
    const t = s.timing[side];
    lines.push(
      "",
      `${s.policies[side].name}: ${stats.simulationsRun} simulations, ` +
        `${stats.simulationFailures} failed`,
    );
    if (t) {
      lines.push(
        `  decide: mean ${t.meanMs.toFixed(1)} ms, p95 ${t.p95Ms.toFixed(1)} ms, ` +
          `max ${t.maxMs.toFixed(1)} ms (${t.calls} calls)`,
      );
    }
    // In the agent's own order, zeros included: a 0 here is a finding.
    const counted = Object.entries(stats.counters ?? {});
    if (counted.length > 0) lines.push("  counters:");
    for (const [key, n] of counted) lines.push(`    ${key.padEnd(24)} ${n}`);
    const kinds = Object.entries(stats.tally).sort((a, b) => b[1].overruled - a[1].overruled);
    if (kinds.length > 0) lines.push("  overruled / decisions, by the policy's kind:");
    for (const [kind, k] of kinds) lines.push(`    ${kind.padEnd(24)} ${k.overruled} / ${k.decisions}`);
    const pairs = Object.entries(stats.overrules).sort((a, b) => b[1] - a[1]);
    if (pairs.length > 0) lines.push("  overrules, policy -> chosen:");
    for (const [key, n] of pairs) lines.push(`    ${key.padEnd(40)} ${n}`);
  }
  return lines;
}

export function formatMatch(s: MatchSummary, seats: SeatId[]): string {
  const [a, b] = s.policies;
  const row = (p: PolicyScore): string =>
    `  ${p.name.padEnd(18)} ${p.meanVictoryPoints.toFixed(3)} VP ` +
    `±${(1.96 * p.standardError).toFixed(3)}   ` +
    `${p.wins} wins   ${p.ousted} ousted   (${p.games} seats played)`;

  const verdict = s.significant
    ? `${s.difference > 0 ? a.name : b.name} is ahead by ` +
      `${Math.abs(s.difference).toFixed(3)} VP (margin ±${s.margin.toFixed(3)})`
    : `NO DIFFERENCE PROVEN — gap ${s.difference.toFixed(3)} VP is inside ` +
      `its own margin of ±${s.margin.toFixed(3)}`;

  const bias = s.meanVictoryPointsBySeat
    .map((v, i) => `${seats[i] ?? i}=${v.toFixed(2)}`)
    .join("  ");

  return [
    `${s.games} games, ${s.draws} draws, ${s.errors} errors`,
    row(a),
    row(b),
    "",
    verdict,
    `difference ${s.difference.toFixed(3)} VP: per-game margin ±${s.margin.toFixed(3)}, ` +
      `per-deal margin ±${s.dealMargin.toFixed(3)}`,
    "",
    `seat bias (cancelled by rotation, shown so it can be judged): ${bias}`,
    ...Object.entries(s.errorSeeds).map(([msg, seed]) => `  ERROR seed ${seed}: ${msg}`),
    ...formatSearch(s),
  ].join("\n");
}
