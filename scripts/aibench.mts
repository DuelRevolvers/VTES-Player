/**
 * Compare two AI policies on a fair table (docs/ai-bench-design.md).
 *
 *   npm run bench                          -- the control: A vs A
 *   npm run bench -- --deals 100
 *   npm run bench -- --weights bleedPrey=12,hunt=3
 *   npm run bench -- --precon "Hecata" --seats 5
 *   npm run bench -- --precon "Hecata,Ministry"   -- each deck, then pooled
 *   npm run bench -- --precon "Hecata+Toreador+Brujah+Nosferatu"  -- one deck per seat
 *   npm run bench -- --search 1 --against-search fitted=0,preyPool=40 --workers 14
 *   npm run bench -- --json result.json
 *
 * `--weights` builds the CHALLENGER by overriding those weights on the
 * default policy; with none given, both sides are the default policy and
 * the run is a control that must come out a dead heat.
 *
 * `--search` seats the lookahead agent on the challenger side and
 * `--against-search` on the baseline side; `--weights` and `--against` then
 * set that side's fallback-policy weights. `--workers N` splits the deals
 * across N processes and gives the same result as one.
 *
 * A mirror match: the same precon in every seat, dealt fresh, with the
 * policy assignment rotated through every seat (see src/ai/bench.ts).
 * It is a script rather than part of the AI, because it reaches into the
 * deck builder for a real table and the engine must not (principle 1).
 */

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  formatMatch,
  formatSearch,
  playGames,
  summarizeGames,
  type GameRow,
  type MatchOptions,
  type PolicySpec,
} from "../src/ai/bench.ts";
import { DEFAULT_SEARCH_WEIGHTS, SearchAgent, type SearchWeights } from "../src/ai/search.ts";
import { DEFAULT_WEIGHTS, HeuristicAgent, type Weights } from "../src/ai/heuristic.ts";
import { PLAYSTYLES, PLAYSTYLES_LIST, isPlaystyle, type Playstyle } from "../src/ai/playstyles.ts";
import { buildHandlerRegistry } from "../src/cards/effects/cards.ts";
import { preconDeck, supportedPrecons } from "../src/ui/deckimport.ts";
import { buildGame, validateDecks } from "../src/ui/decks.ts";
import { runPool, serveUnits, WORKER_ENV } from "./aibench-pool.mts";

function num(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = Number(process.argv[i + 1]);
  return Number.isFinite(v) ? v : fallback;
}
/** A flag's value: null when the flag is absent, "" when it has none. */
function str(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return null;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith("--") ? "" : v;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** `--weights bleedPrey=12,hunt=3` → a partial override, with every name
 *  checked against the real table so a typo is an error rather than a
 *  silently ignored setting.
 *
 *  `effectValue` is a table rather than a number, so one of its families
 *  is named with a dot: `--weights effectValue.bleed=5`. Same check, one
 *  level down — a typo in the family is an error too. */
function parseWeights(spec: string): Partial<Weights> {
  const out: Partial<Weights> = {};
  const effects: Partial<Record<string, number>> = {};
  for (const pair of spec.split(",")) {
    const [k, v] = pair.split("=");
    if (!k || v === undefined) throw new Error(`bad --weights entry: "${pair}"`);
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`weight "${k}" is not a number: "${v}"`);
    if (k.startsWith("effectValue.")) {
      const tag = k.slice("effectValue.".length);
      if (!(tag in DEFAULT_WEIGHTS.effectValue)) {
        const known = Object.keys(DEFAULT_WEIGHTS.effectValue).join(", ");
        throw new Error(`unknown effect family "${tag}"; known: ${known}`);
      }
      effects[tag] = n;
      continue;
    }
    if (!(k in DEFAULT_WEIGHTS)) {
      throw new Error(`unknown weight "${k}"; known: ${Object.keys(DEFAULT_WEIGHTS).join(", ")}`);
    }
    if (typeof DEFAULT_WEIGHTS[k as keyof Weights] !== "number") {
      throw new Error(`weight "${k}" is a table — name one family, e.g. "${k}.bleed=5"`);
    }
    (out as Record<string, number>)[k] = n;
  }
  if (Object.keys(effects).length > 0) {
    out.effectValue = { ...DEFAULT_WEIGHTS.effectValue, ...effects };
  }
  return out;
}

/** The hand-set prices that `fitted` replaces. */
const REPLACED_BY_FIT: ReadonlyArray<keyof SearchWeights> = [
  "pool", "preyPool", "predatorPool", "board", "uncontrolled",
  "contested", "contestedTitle", "inPlay", "blood", "hand",
];

/** `--search fitted=0,pool=4` → the search agent's value weights. A
 *  bare `--search 1` means "defaults", which is the common case. */
function parseSearchWeights(spec: string): Partial<SearchWeights> {
  const out: Partial<SearchWeights> = {};
  if (spec === "" || spec === "1" || spec === "on") return out;
  for (const pair of spec.split(",")) {
    const [k, v] = pair.split("=");
    if (!k || v === undefined) throw new Error(`bad --search entry: "${pair}"`);
    if (!(k in DEFAULT_SEARCH_WEIGHTS)) {
      const known = Object.keys(DEFAULT_SEARCH_WEIGHTS).join(", ");
      throw new Error(`unknown search weight "${k}"; known: ${known}`);
    }
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`search weight "${k}" is not a number: "${v}"`);
    (out as Record<string, number>)[k] = n;
  }
  const unused = REPLACED_BY_FIT.filter((k) => k in out);
  if (unused.length > 0 && (out.fitted ?? DEFAULT_SEARCH_WEIGHTS.fitted) !== 0) {
    throw new Error(`the fitted weights replace ${unused.join(", ")}; add fitted=0 to use them`);
  }
  return out;
}

interface Side {
  spec: PolicySpec;
  /** What this side IS, for the label at the top of the run. */
  label: string;
}

/** One side of the match. Weights are parsed here, once, so a typo stops
 *  the run before any game or worker starts. */
function side(
  flags: { style: string; search: string; weights: string },
  searchName: string,
  policyName: string,
  registry: ReturnType<typeof buildHandlerRegistry>,
): Side {
  const style = str(flags.style);
  const searchSpec = str(flags.search);
  const weightSpec = str(flags.weights);
  if (style !== null) {
    if (!isPlaystyle(style)) {
      fail(`--${flags.style}: unknown playstyle "${style}" — expected one of ${PLAYSTYLES_LIST.join(", ")}`);
    }
    if (searchSpec !== null || weightSpec !== null) {
      fail(`--${flags.style} cannot be combined with --${flags.search} or --${flags.weights}`);
    }
    return {
      label: `playstyle ${style}`,
      spec: {
        name: style,
        make: (s) => new HeuristicAgent({ seed: s, weights: PLAYSTYLES[style as Playstyle] }),
      },
    };
  }
  const policyWeights = weightSpec ? parseWeights(weightSpec) : undefined;
  if (searchSpec !== null) {
    const weights = parseSearchWeights(searchSpec);
    const shown = searchSpec || "1";
    return {
      label: `SEARCH agent (${shown})` + (weightSpec ? `, policy weights ${weightSpec}` : ""),
      spec: {
        name: `${searchName}(${shown})`,
        make: (s) =>
          new SearchAgent({
            registry,
            seed: s,
            weights,
            ...(policyWeights ? { policyWeights } : {}),
          }),
      },
    };
  }
  return {
    label: weightSpec ? `policy weights ${weightSpec}` : "default policy",
    spec: {
      name: policyWeights ? policyName : "current default",
      make: (s) =>
        new HeuristicAgent({ seed: s, ...(policyWeights ? { weights: policyWeights } : {}) }),
    },
  };
}

/** Everything the command line says, built the same way in the parent and
 *  in every worker. */
function setup() {
  const deals = num("deals", 40);
  const seed = num("seed", 1);
  const seatCount = num("seats", 4);
  const maxTurns = num("max-turns", 60);
  const workers = num("workers", 1);
  if (!Number.isInteger(deals) || deals < 1) fail("--deals must be a whole number of at least 1");
  if (!Number.isInteger(workers) || workers < 1) fail("--workers must be a whole number of at least 1");
  const registry = buildHandlerRegistry();

  const playable = supportedPrecons().filter((p) => p.playable);
  const wanted = (str("precon") ?? "")
    .split(",")
    .map((w) => w.trim())
    .filter((w) => w !== "");
  const findPrecon = (want: string): (typeof playable)[number] => {
    const found = playable.find((p) => p.name.toLowerCase().includes(want.toLowerCase()));
    if (!found) {
      fail(
        `no playable precon matching "${want}"\n` +
          `available: ${playable.map((p) => p.name).join(", ")}`,
      );
    }
    return found;
  };
  // One table per entry: a deck name is a mirror, and `A+B+C+D` seats a
  // different deck in each chair. The rotation still puts each side on
  // each deck equally often.
  const tables = (wanted.length > 0 ? wanted : [""]).map((want) => {
    const found = want.split("+").map((name) => findPrecon(name.trim()));
    if (found.length !== 1 && found.length !== seatCount) {
      fail(`"${want}" names ${found.length} decks for ${seatCount} seats`);
    }
    return found;
  });
  const nameOf = (t: (typeof tables)[number]): string => t.map((p) => p.name).join("+");
  if (new Set(tables.map(nameOf)).size !== tables.length) fail("--precon names the same table twice");

  const seats = Array.from({ length: seatCount }, (_, i) => String.fromCharCode(65 + i));
  const challenger = side(
    { style: "style", search: "search", weights: "weights" },
    "search",
    "challenger",
    registry,
  );
  const baseline = side(
    { style: "against-style", search: "against-search", weights: "against" },
    "base-search",
    "against",
    registry,
  );

  const matches = tables.map((table) => {
    const decks = seats.map((s, i) => {
      const precon = table[i % table.length]!;
      return preconDeck(precon.set, precon.name, s);
    });
    if (decks.some((d) => d === null)) fail(`could not build the precon table ${nameOf(table)}`);
    const deckList = decks as NonNullable<(typeof decks)[number]>[];
    // Refuse to measure against an illegal table — the simulate script's
    // own rule, and it matters more here, since the whole point is that the
    // number means something.
    const check = validateDecks(deckList);
    if (!check.ok) {
      fail(
        "the decks are not legal; not benchmarking:\n" +
          check.illegalDecks.map((p) => `  ${p}`).join("\n"),
      );
    }
    const options: MatchOptions = {
      policies: [challenger.spec, baseline.spec],
      seats,
      deals,
      seed,
      registry,
      buildState: (s) => buildGame({ decks: deckList, seed: s, maxTurns }),
    };
    return { set: table.length > 1 ? "mixed" : table[0]!.set, name: nameOf(table), options };
  });

  /** One unit of work is one deal of one deck, all its rotations. */
  const play = (unit: number): GameRow[] => {
    const m = matches[Math.floor(unit / deals)]!;
    return playGames(m.options, unit % deals, 1, m.name);
  };

  return { deals, seed, seats, maxTurns, workers, challenger, baseline, matches, play };
}

async function main(): Promise<void> {
  const run = setup();
  if (process.env[WORKER_ENV]) {
    serveUnits(run.play);
    return;
  }
  const { deals, seed, seats, maxTurns, workers, challenger, baseline, matches, play } = run;
  const jsonPath = str("json");
  if (jsonPath === "") fail("--json needs a file path");

  const games = deals * seats.length;
  console.log(
    `match: ${matches.map((m) => `${m.set} / ${m.name}`).join(", ")}, ${seats.length} seats\n` +
      `${deals} deals x ${seats.length} rotations = ${games} games` +
      (matches.length > 1 ? ` per deck` : "") +
      (workers > 1 ? `, ${workers} workers` : "") +
      // Say which run this IS: a run labelled as its own opposite is
      // exactly the sort of thing that poisons a reading weeks later.
      `\nchallenger: ${challenger.label}\nbaseline:   ${baseline.label}` +
      (challenger.label === baseline.label ? `\nCONTROL RUN: both sides are the same` : ""),
  );

  const started = Date.now();
  const units = matches.length * deals;
  const perUnit =
    workers > 1
      ? await runPool<GameRow[]>(
          fileURLToPath(import.meta.url),
          process.argv.slice(2),
          units,
          workers,
        )
      : Array.from({ length: units }, (_, u) => play(u));
  const secs = (Date.now() - started) / 1000;

  const names: [string, string] = [challenger.spec.name, baseline.spec.name];
  const decks = matches.map((m, i) => ({
    set: m.set,
    name: m.name,
    summary: summarizeGames(perUnit.slice(i * deals, (i + 1) * deals).flat(), names),
  }));
  for (const d of decks) {
    console.log();
    if (decks.length > 1) console.log(`=== ${d.set} / ${d.name} ===`);
    console.log(formatMatch(d.summary, seats));
  }
  const summary = decks.length > 1 ? summarizeGames(perUnit.flat(), names) : decks[0]!.summary;
  if (decks.length > 1) {
    console.log();
    console.log(
      `POOLED ${decks.length} decks, ${summary.games} games, ${summary.errors} errors: ` +
        `difference ${summary.difference.toFixed(3)} VP, ` +
        `per-game margin ±${summary.margin.toFixed(3)}, ` +
        `per-deal margin ±${summary.dealMargin.toFixed(3)}`,
    );
    const searchLines = formatSearch(summary);
    if (searchLines.length > 0) console.log(searchLines.join("\n"));
  }
  console.log();
  console.log(`${secs.toFixed(1)}s  (${(summary.games / secs).toFixed(1)} games/sec)`);

  if (jsonPath !== null) {
    const config = {
      deals,
      seed,
      seats: seats.length,
      maxTurns,
      workers,
      challenger: challenger.label,
      baseline: baseline.label,
    };
    writeFileSync(jsonPath, JSON.stringify({ config, summary, decks, seconds: secs }, null, 2));
  }

  // An erroring run is a failing run, the same rule `simulate` follows:
  // the harness exists to find those, not to average over them.
  if (summary.errors > 0) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
  process.exit(1);
});
