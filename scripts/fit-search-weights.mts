/**
 * Fit the search agent's value function from recorded bot games
 * (docs/ai-value-function-design.md §5.9). Offline only: the game reads the
 * file this writes and never fits anything itself.
 *
 *   npx tsx scripts/fit-search-weights.mts --rows <dir> --workers 5
 *   npx tsx scripts/fit-search-weights.mts --rows <dir> --fit-only
 *   ... --out other.json      -- instead of config/search-weights.json
 *
 * RECORDING. At the start of every turn, each living seat's `features` and
 * the victory points it goes on to score. Every game is its own deal: two
 * policy-only games of one deal would be the same game twice. Each worker
 * writes its own chunk to `--rows`, and a second run plays only the chunks
 * that are missing.
 *
 * FITTING. Ridge regression, on 70% of the games. The other 30% are held
 * out as WHOLE games: the turns of one game share an ending, so a held-out
 * row from a game the fit had seen would be no test at all. The strength of
 * the ridge is chosen inside the 70%.
 *
 * Every model compared here is a straight line over the same features, so
 * all of the arithmetic runs on sums of products (`Moments`), one per game.
 * That is what makes resampling whole games cheap enough to give each
 * number a margin.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Agent } from "../src/engine/agent.ts";
import { redactFor } from "../src/engine/agent.ts";
import type { SeatId } from "../src/engine/state.ts";
import { runGame } from "../src/ai/batch.ts";
import { assignment } from "../src/ai/bench.ts";
import { FEATURES, POOL_SPLIT, features, type FeatureName } from "../src/ai/features.ts";
import { HeuristicAgent } from "../src/ai/heuristic.ts";
import { DEFAULT_SEARCH_WEIGHTS, SearchAgent, type SearchWeights } from "../src/ai/search.ts";
import { buildHandlerRegistry } from "../src/cards/effects/cards.ts";
import { preconDeck, supportedPrecons } from "../src/ui/deckimport.ts";
import { buildGame, validateDecks } from "../src/ui/decks.ts";
import { runPool, serveUnits, WORKER_ENV } from "./aibench-pool.mts";

// ---------------------------------------------------------------------------
// The regression
// ---------------------------------------------------------------------------

/** Sums of products over rows of `[1, ...x, y]`. */
export interface Moments {
  n: number;
  /** Row-major, `size` by `size`. */
  sums: Float64Array;
  size: number;
}

/** A prediction: `intercept + weights · x`. */
export interface Line {
  intercept: number;
  weights: number[];
}

export function moments(xs: number[][], ys: number[], width: number): Moments {
  const size = width + 2;
  const sums = new Float64Array(size * size);
  xs.forEach((x, row) => {
    const z = [1, ...x, ys[row]!];
    for (let i = 0; i < size; i++) {
      for (let j = 0; j < size; j++) sums[i * size + j]! += z[i]! * z[j]!;
    }
  });
  return { n: xs.length, sums, size };
}

export function pool(parts: Moments[]): Moments {
  const size = parts[0]!.size;
  const sums = new Float64Array(size * size);
  let n = 0;
  for (const p of parts) {
    n += p.n;
    for (let i = 0; i < sums.length; i++) sums[i]! += p.sums[i]!;
  }
  return { n, sums, size };
}

/** Solve `a · x = b` for a symmetric positive definite `a`. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[best]![c]!)) best = r;
    [m[c], m[best]] = [m[best]!, m[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = m[r]![c]! / m[c]![c]!;
      for (let j = c; j <= n; j++) m[r]![j]! -= k * m[c]![j]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

/**
 * Ridge regression. `lambda` acts on STANDARDIZED features, so one number
 * is fair to pool and to the Edge alike, and never on the intercept. A
 * feature that doesn't vary gets 0. `use` limits which features may be
 * weighed at all.
 */
export function ridge(m: Moments, lambda: number, use?: boolean[]): Line {
  const { n, size } = m;
  const y = size - 1;
  const mean = (i: number): number => m.sums[i]! / n;
  const cov = (i: number, j: number): number => m.sums[i * size + j]! / n - mean(i) * mean(j);
  const sd = Array.from({ length: size }, (_, i) => Math.sqrt(Math.max(cov(i, i), 0)));
  const cols: number[] = [];
  for (let i = 1; i < y; i++) if (sd[i]! > 1e-9 && (use?.[i - 1] ?? true)) cols.push(i);
  const a = cols.map((i) =>
    cols.map((j) => cov(i, j) / (sd[i]! * sd[j]!) + (i === j ? lambda : 0)),
  );
  const beta = solve(a, cols.map((i) => cov(i, y) / sd[i]!));
  const weights = new Array<number>(size - 2).fill(0);
  cols.forEach((i, k) => (weights[i - 1] = beta[k]! / sd[i]!));
  const intercept = mean(y) - weights.reduce((sum, w, i) => sum + w * mean(i + 1), 0);
  return { intercept, weights };
}

/** Mean squared error of a line, from the sums alone. */
export function meanSquaredError(m: Moments, line: Line): number {
  const v = [-line.intercept, ...line.weights.map((w) => -w), 1];
  let total = 0;
  for (let i = 0; i < m.size; i++) {
    for (let j = 0; j < m.size; j++) total += v[i]! * v[j]! * m.sums[i * m.size + j]!;
  }
  return total / m.n;
}

/** The best `a + k · (direction · x) + (shift · x)` over `a` and `k`. */
export function rescale(m: Moments, direction: number[], shift?: number[]): Line & { factor: number } {
  const { n, size } = m;
  const y = size - 1;
  const d = [0, ...direction, 0];
  const t = [0, ...(shift ?? direction.map(() => 0)).map((s) => -s), 1];
  const form = (p: number[], q: number[]): number => {
    let total = 0;
    for (let i = 0; i < size; i++) {
      if (p[i] === 0) continue;
      for (let j = 0; j < size; j++) total += p[i]! * q[j]! * m.sums[i * size + j]!;
    }
    return total / n;
  };
  const meanOf = (p: number[]): number => p.reduce((sum, v, i) => sum + v * m.sums[i]!, 0) / n;
  const factor = (form(d, t) - meanOf(d) * meanOf(t)) / (form(d, d) - meanOf(d) ** 2);
  return {
    factor,
    intercept: meanOf(t) - factor * meanOf(d),
    weights: direction.map((w, i) => factor * w + (shift?.[i] ?? 0)),
  };
}

// ---------------------------------------------------------------------------
// Today's evaluation, as weights on the same features
// ---------------------------------------------------------------------------

export function handWeights(w: SearchWeights = DEFAULT_SEARCH_WEIGHTS): Record<FeatureName, number> {
  return {
    victoryPoints: w.victoryPoints,
    poolLow: w.pool,
    poolHigh: w.pool,
    preyPoolLow: w.preyPool,
    preyPoolHigh: w.preyPool,
    predatorPool: w.predatorPool,
    capacity: w.board,
    unlockedCapacity: 0,
    blood: w.blood,
    uncontrolled: w.uncontrolled,
    hand: w.hand,
    cardsInPlay: w.inPlay,
    contested: w.contested,
    edge: 0,
    preyCapacity: 0,
    predatorCapacity: 0,
    othersCapacity: 0,
    seatsLeft: 0,
    ousted: w.ousted,
  };
}

/** What the fit weighs. Only living seats are recorded, so `ousted` never
 *  varies: an ousted seat scores nothing more, by the rules. */
const FITTED = FEATURES.filter((f) => f !== "ousted");
/** The facts `evaluate` has no term for (§4.4), for the ablation. */
const NEW_FACTS: FeatureName[] = [
  "unlockedCapacity",
  "edge",
  "preyCapacity",
  "predatorCapacity",
  "othersCapacity",
  "seatsLeft",
];

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

const MIRRORS = ["Hecata", "Toreador", "Brujah", "Nosferatu"];
const MIXED = [
  "Hecata+Toreador+Brujah+Nosferatu",
  "Malkavian+Tremere+Gangrel+Lasombra",
  "Ventrue+Ministry+Ravnos+Salubri",
];
const SEATS: SeatId[] = ["A", "B", "C", "D"];
const MAX_TURNS = 60;
const CHUNK = 7;
// On the hand-set weights, or the next fit would learn from the last one.
const SEARCHER: Partial<SearchWeights> = { contested: 4, finishActions: 1, fitted: 0 };

interface Plan {
  table: string;
  seed: number;
  /** Seat indexes held by the search agent; none in a policy-only game. */
  search: number[];
  heldOut: boolean;
}

/** Raise it when what a row holds changes, so old chunks are refused. */
const RECORDER = 2;

interface Row {
  turn: number;
  /** Index into `SEATS`, NOT the place at the table: the deal turns the
   *  table round, so the two differ in most games. */
  seat: number;
  /** Whether it is this seat's own turn. */
  active: boolean;
  x: number[];
}

interface Game extends Plan {
  victoryPoints: number[];
  turns: number;
  error?: string;
  rows: Row[];
}

interface Chunk {
  /** Which code and plan played it: chunks from two versions don't mix. */
  fingerprint: string;
  features: string[];
  games: Game[];
}

/** The same games for the same `games` and `seed`, whoever plays them.
 *  Tables take turns, so a part of a run is still a balanced sample. */
export function planGames(games: number, seed: number): Plan[] {
  const perMirror = Math.ceil(games / 2 / MIRRORS.length);
  const perMixed = Math.ceil(games / 2 / MIXED.length);
  const out: Plan[] = [];
  for (let i = 0; i < Math.max(perMirror, perMixed); i++) {
    const tables = [...(i < perMirror ? MIRRORS : []), ...(i < perMixed ? MIXED : [])];
    for (const table of tables) {
      // Even: policies only. Odd: two search agents, moved round the table.
      const pair = Math.floor(i / 2);
      const seats = assignment(pair % SEATS.length, SEATS.length);
      out.push({
        table,
        seed: seed + out.length,
        search: i % 2 === 0 ? [] : seats.flatMap((side, s) => (side === 0 ? [s] : [])),
        // Three of every ten, the same share of every table and kind.
        heldOut: [1, 4, 8].includes(pair % 10),
      });
    }
  }
  return out;
}

export function deckBuilder(): (table: string) => NonNullable<ReturnType<typeof preconDeck>>[] {
  const playable = supportedPrecons().filter((p) => p.playable);
  const cache = new Map<string, NonNullable<ReturnType<typeof preconDeck>>[]>();
  return (table) => {
    const known = cache.get(table);
    if (known) return known;
    const names = table.split("+");
    const decks = SEATS.map((s, i) => {
      const want = names[i % names.length]!.toLowerCase();
      const found = playable.find((p) => p.name.toLowerCase().includes(want));
      const deck = found && preconDeck(found.set, found.name, s);
      if (!deck) throw new Error(`no playable precon matching "${want}"`);
      return deck;
    });
    const check = validateDecks(decks);
    if (!check.ok) throw new Error(`illegal decks: ${check.illegalDecks.join("; ")}`);
    cache.set(table, decks);
    return decks;
  };
}

export function play(
  plan: Plan,
  registry: ReturnType<typeof buildHandlerRegistry>,
  decksFor: ReturnType<typeof deckBuilder>,
): Game {
  const agents: Record<SeatId, Agent> = {};
  SEATS.forEach((id, i) => {
    const seed = plan.seed * 1000 + i;
    agents[id] = plan.search.includes(i)
      ? new SearchAgent({ registry, seed, weights: SEARCHER })
      : new HeuristicAgent({ seed });
  });
  const rows: Row[] = [];
  let last = 0;
  const state = buildGame({ decks: decksFor(plan.table), seed: plan.seed, maxTurns: MAX_TURNS });
  const result = runGame(plan.seed, state, agents, registry, undefined, (_, s) => {
    const turn = s.frames[0];
    if (turn?.kind !== "turn" || turn.turnNumber === last) return;
    last = turn.turnNumber;
    for (const seat of s.seats) {
      if (seat.ousted) continue;
      // From the seat's own masked copy, so nothing hidden can get in.
      const f = features(redactFor(s, seat.id), seat.id);
      rows.push({
        turn: last,
        seat: SEATS.indexOf(seat.id),
        active: turn.seat === seat.id,
        x: FEATURES.map((n) => f[n]),
      });
    }
  });
  return {
    ...plan,
    victoryPoints: SEATS.map((id) => result.victoryPoints[id] ?? 0),
    turns: result.turns,
    ...(result.error === undefined ? {} : { error: result.error }),
    rows,
  };
}

const root = fileURLToPath(new URL("..", import.meta.url));

function fingerprint(games: number, seed: number): string {
  const hash = createHash("sha1").update(`${RECORDER}:${games}:${seed}:${JSON.stringify(SEARCHER)}`);
  for (const file of ["ai/search.ts", "ai/heuristic.ts", "ai/features.ts", "version.ts"]) {
    hash.update(readFileSync(join(root, "src", file)));
  }
  return hash.digest("hex").slice(0, 12);
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

interface Sample {
  game: Game;
  m: Moments;
}

const column = (name: FeatureName): number => FEATURES.indexOf(name);

/** One game's sums, for `FITTED` features against further VP. */
function sampleOf(game: Game, extra: (r: Row) => number[] = () => []): Sample {
  const xs = game.rows.map((r) => [...FITTED.map((f) => r.x[column(f)]!), ...extra(r)]);
  const vp = column("victoryPoints");
  const ys = game.rows.map((r) => {
    const further = game.victoryPoints[r.seat]! - r.x[vp]!;
    // No card in these decks gives a point back, so this is a wrong label.
    if (further < 0) throw new Error(`seed ${game.seed}: a seat ends below its own score`);
    return further;
  });
  return { game, m: moments(xs, ys, FITTED.length + extra(game.rows[0]!).length) };
}

const LAMBDAS = [0, 0.0001, 0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1];

/** The ridge strength with the least error over five folds of whole games,
 *  all of them training games. */
function chooseLambda(train: Sample[]): number {
  const folds = Array.from({ length: 5 }, (_, k) => train.filter((_s, i) => i % 5 === k));
  const errors = LAMBDAS.map((lambda) =>
    folds.reduce((total, fold, k) => {
      const rest = pool(folds.flatMap((f, j) => (j === k ? [] : f)).map((s) => s.m));
      const m = pool(fold.map((s) => s.m));
      return total + meanSquaredError(m, ridge(rest, lambda)) * m.n;
    }, 0),
  );
  return LAMBDAS[errors.indexOf(Math.min(...errors))]!;
}

function dice(seed: number): (n: number) => number {
  let x = seed >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 0x100000000) * n);
  };
}

const RESAMPLES = 400;

/** `of`, over samples of whole games drawn with replacement. */
function resample<T>(samples: Sample[], of: (m: Moments) => T, seed = 1): T[] {
  const roll = dice(seed);
  return Array.from({ length: RESAMPLES }, () =>
    of(pool(samples.map(() => samples[roll(samples.length)]!.m))),
  );
}

const quantile = (xs: number[], q: number): number =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;
const round = (x: number, digits = 5): number => Number(x.toFixed(digits));

function fit(games: Game[], seed: number, print: string, out: string): void {
  const failed = games.filter((g) => g.error !== undefined);
  const samples = games.filter((g) => g.error === undefined).map((g) => sampleOf(g));
  const train = samples.filter((s) => !s.game.heldOut);
  const held = samples.filter((s) => s.game.heldOut);
  const all = pool(train.map((s) => s.m));
  const lambda = chooseLambda(train);
  const fitted = ridge(all, lambda);

  const hand = handWeights();
  const handLine = FITTED.map((f) => hand[f]);
  const vpColumn = FITTED.map((f) => (f === "victoryPoints" ? 1 : 0));
  const noVp = handLine.map((w, i) => (vpColumn[i] ? 0 : w));
  const constant: Line = {
    intercept: all.sums[all.size - 1]! / all.n,
    weights: FITTED.map(() => 0),
  };
  // Three readings of "today's weights, rescaled". The gate uses whichever
  // predicts the TRAINING games best, so the fit has to beat the strongest.
  const readings: Record<string, Line & { factor: number }> = {
    "future VP from the whole sum": rescale(all, handLine),
    "future VP from the sum without its VP term": rescale(all, noVp),
    "final VP from the whole sum, less the VP already scored": rescale(
      all,
      handLine,
      vpColumn.map((v) => -v),
    ),
  };
  const [reading, today] = Object.entries(readings).sort(
    (a, b) => meanSquaredError(all, a[1]) - meanSquaredError(all, b[1]),
  )[0]!;
  const oldFacts = ridge(all, lambda, FITTED.map((f) => !NEW_FACTS.includes(f)));

  const tables = [...MIRRORS, ...MIXED, "all tables"].map((table) => {
    const mine = table === "all tables" ? held : held.filter((s) => s.game.table === table);
    const m = pool(mine.map((s) => s.m));
    const gain = resample(mine, (r) => meanSquaredError(r, today) - meanSquaredError(r, fitted));
    return {
      table,
      games: mine.length,
      rows: m.n,
      constant: round(meanSquaredError(m, constant)),
      today: round(meanSquaredError(m, today)),
      todayReadings: Object.values(readings).map((r) => round(meanSquaredError(m, r))),
      oldFactsRefitted: round(meanSquaredError(m, oldFacts)),
      fitted: round(meanSquaredError(m, fitted)),
      gain95: [round(quantile(gain, 0.025)), round(quantile(gain, 0.975))],
    };
  });
  const gate = tables
    .filter((t) => MIRRORS.includes(t.table))
    .every((t) => t.fitted < Math.min(t.today, ...t.todayReadings));

  // How far to trust each weight.
  const spread = resample(train, (m) => ridge(m, lambda).weights);
  const perTable = [...MIRRORS, ...MIXED].map(
    (t) => ridge(pool(train.filter((s) => s.game.table === t).map((s) => s.m)), lambda).weights,
  );
  const ofKind = (search: boolean): number[] =>
    ridge(
      pool(train.filter((s) => s.game.search.length > 0 === search).map((s) => s.m)),
      lambda,
    ).weights;
  const [policyOnly, withSearch] = [ofKind(false), ofKind(true)];
  // The same fit, also told whose turn it is and how late it is.
  const controlled = ridge(
    pool(train.map((s) => sampleOf(s.game, (r) => [r.active ? 1 : 0, r.turn]).m)),
    lambda,
  ).weights;
  const sdOf = (i: number): number =>
    Math.sqrt(all.sums[(i + 1) * all.size + i + 1]! / all.n - (all.sums[i + 1]! / all.n) ** 2);
  const alone = FITTED.map((_, i) => ridge(all, 0, FITTED.map((_f, j) => j === i)).weights[i]!);
  const details = FITTED.map((name, i) => {
    const w = fitted.weights[i]!;
    return {
      name,
      weight: round(w),
      low: round(quantile(spread.map((s) => s[i]!), 0.025)),
      high: round(quantile(spread.map((s) => s[i]!), 0.975)),
      /** VP for one standard deviation of the feature. */
      perSd: round(w * sdOf(i), 4),
      alone: round(alone[i]!),
      tablesAgreeing: perTable.filter((t) => Math.sign(t[i]!) === Math.sign(w)).length,
      policyOnly: round(policyOnly[i]!),
      withSearch: round(withSearch[i]!),
      controlled: round(controlled[i]!),
    };
  });

  const rowsOf = (s: Sample[]): number => s.reduce((n, x) => n + x.m.n, 0);
  const seeds = games.map((g) => g.seed);
  const result = {
    about:
      "Fitted by scripts/fit-search-weights.mts (docs/ai-value-function-design.md §5.9). " +
      "An estimate of a living seat's final VP is victoryPoints + intercept + the sum of " +
      "weights x features (src/ai/features.ts). An ousted seat's is its victoryPoints.",
    reviewedByOwner: false,
    unit: "victory points still to be scored",
    poolSplit: POOL_SPLIT,
    intercept: round(fitted.intercept, 6),
    weights: Object.fromEntries(FITTED.map((f, i) => [f, round(fitted.weights[i]!, 6)])),
    /** What one VP is worth in today's hand-weight units. */
    policyUnitsPerVictoryPoint: round(1 / today.factor, 1),
    lambda,
    sample: {
      games: games.length,
      failedGames: failed.length,
      trainingGames: train.length,
      trainingRows: rowsOf(train),
      heldOutGames: held.length,
      heldOutRows: rowsOf(held),
      firstSeed: seed,
      lastSeed: Math.max(...seeds),
      heldOutRule: "whole games by seed: 6 of every 20 at each table, half of them with search bots",
      searchWeights: SEARCHER,
      maxTurns: MAX_TURNS,
      fingerprint: print,
    },
    heldOutMeanSquaredError: { today: reading, tables },
    gatePassed: gate,
    details,
  };
  writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);

  console.log(
    `${games.length} games (${failed.length} failed), ${rowsOf(train)} training rows, ` +
      `${rowsOf(held)} held-out rows; lambda ${lambda}`,
  );
  for (const g of failed.slice(0, 5)) console.log(`  failed: ${g.table} seed ${g.seed}: ${g.error}`);
  console.log(`(b) is: ${reading}; factor ${today.factor.toFixed(5)}\n`);
  console.table(
    Object.fromEntries(
      tables.map(({ table, todayReadings, gain95, ...t }) => [
        table,
        { ...t, readings: todayReadings.join(" "), gain95: gain95.join(" to ") },
      ]),
    ),
  );
  console.table(Object.fromEntries(details.map(({ name, ...d }) => [name, d])));
  console.log(`intercept ${fitted.intercept.toFixed(4)}`);
  console.log(`§5.9 gate, all four decks: ${gate ? "PASSED" : "FAILED"}\nwritten to ${out}`);
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const arg = (name: string): string | undefined => {
    const i = process.argv.indexOf(`--${name}`);
    return i < 0 ? undefined : process.argv[i + 1];
  };
  const games = Number(arg("games") ?? 2000);
  // Clear of the bench's tuning seeds (from 1) and confirming ones (from 1001).
  const seed = Number(arg("seed") ?? 20001);
  const workers = Number(arg("workers") ?? 5);
  const rows = arg("rows");
  if (!rows) throw new Error("--rows needs a folder for the recorded chunks");
  mkdirSync(rows, { recursive: true });

  const plans = planGames(games, seed);
  const units = Math.ceil(plans.length / CHUNK);
  const print = fingerprint(games, seed);
  const fileOf = (unit: number): string => join(rows, `chunk-${String(unit).padStart(4, "0")}.json`);
  const readChunk = (file: string): Chunk => JSON.parse(readFileSync(file, "utf8")) as Chunk;

  if (process.env[WORKER_ENV]) {
    const registry = buildHandlerRegistry();
    const decksFor = deckBuilder();
    serveUnits((unit) => {
      const file = fileOf(unit);
      if (existsSync(file) && readChunk(file).fingerprint === print) return "kept";
      const chunk: Chunk = {
        fingerprint: print,
        features: [...FEATURES],
        games: plans
          .slice(unit * CHUNK, (unit + 1) * CHUNK)
          .map((p) => play(p, registry, decksFor)),
      };
      // Renamed into place, so a stopped run never leaves half a file.
      writeFileSync(`${file}.tmp`, JSON.stringify(chunk));
      renameSync(`${file}.tmp`, file);
      return "played";
    });
    return;
  }

  if (!process.argv.includes("--fit-only")) {
    const started = Date.now();
    const script = fileURLToPath(import.meta.url);
    const did = await runPool<string>(script, process.argv.slice(2), units, workers);
    const played = did.filter((d) => d === "played").length;
    console.log(`${played} of ${units} chunks played in ${((Date.now() - started) / 1000).toFixed(0)}s`);
  }
  const chunks = readdirSync(rows)
    .filter((f) => /^chunk-\d+\.json$/.test(f))
    .sort()
    .map((f) => readChunk(join(rows, f)));
  const prints = new Set(chunks.map((c) => c.fingerprint));
  if (prints.size !== 1) throw new Error(`${rows} mixes ${prints.size} versions of the code`);
  if (chunks[0]!.features.join() !== FEATURES.join()) throw new Error("the features have changed");
  if (chunks.length < units) console.log(`PARTIAL: ${chunks.length} of ${units} chunks`);
  fit(
    chunks.flatMap((c) => c.games),
    seed,
    [...prints][0]!,
    arg("out") ?? join(root, "config", "search-weights.json"),
  );
}

// Tests import the arithmetic above without starting a run.
const entry = resolve(process.argv[1] ?? "").toLowerCase();
if (entry === resolve(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  });
}
