/**
 * Batch AI simulation (phase 5).
 *
 *   npm run simulate                 -- 20 games, seed 1
 *   npm run simulate -- --games 200 --seed 7
 *   npm run simulate -- --games 50 --verbose
 *   npm run simulate -- --games 200 --refusals
 *   npm run simulate:politics        -- the politics table
 *   npm run simulate -- --decks config/playtest-decks-politics.json
 *
 * `--decks` picks the table. The DEFAULT is unchanged and must stay so:
 * every AI measurement this project has taken was on
 * `config/playtest-decks.json`, and silently moving it would make those
 * numbers uncomparable (docs/ai-politics-bench-design.md §3).
 *
 * Plays whole games with an AI in every seat and prints a summary. It is
 * a script, not part of the engine: it reaches into the deck builder for
 * a realistic table, which the engine itself must not do (principle 1).
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { runBatch, formatSummary } from "../src/ai/batch.ts";
import { HeuristicAgent } from "../src/ai/heuristic.ts";
import { buildHandlerRegistry } from "../src/cards/effects/cards.ts";
import { buildGame, validateDecks, type DeckDef } from "../src/ui/decks.ts";
import type { Agent } from "../src/engine/agent.ts";
import type { SeatId } from "../src/engine/state.ts";

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = Number(process.argv[i + 1]);
  return Number.isFinite(v) ? v : fallback;
}
/** A string flag, or null when it was not given. Same shape as `arg`, and
 *  the same shape `aibench.mts` already uses — one spelling for one
 *  question. */
function str(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return null;
  return process.argv[i + 1] ?? null;
}
const VERBOSE = process.argv.includes("--verbose");
/** Tally why hand cards could not be played, by code and, for `other`, by
 *  card name (docs/meialua-ideas-design.md §4.6 point 5). Counted once per
 *  card per decision: how often a player would see that reason. */
const REFUSALS = process.argv.includes("--refusals");

async function main() {
  const games = arg("games", 20);
  const seed = arg("seed", 1);

  const wantDecks = str("decks");
  const cfgPath = wantDecks
    ? path.resolve(process.cwd(), wantDecks)
    : path.join(process.cwd(), "config", "playtest-decks.json");
  const config = JSON.parse(await readFile(cfgPath, "utf-8")) as {
    decks: DeckDef[];
    seed: number;
    maxTurns: number | null;
  };

  // Refuse to measure anything if the decks are not legal — a batch run
  // against a broken table is worse than no data.
  const check = validateDecks(config.decks);
  if (!check.ok) {
    console.error("playtest decks are invalid; not simulating:");
    if (check.unknown.length) console.error("  unknown cards:", check.unknown.join(", "));
    if (check.unsupported.length) {
      console.error("  unsupported cards:", check.unsupported.join(", "));
    }
    process.exit(1);
  }

  const registry = buildHandlerRegistry();
  const seats = config.decks.map((d) => d.seat);

  console.log(
    `simulating ${games} games, seeds ${seed}..${seed + games - 1}, ` +
      `${seats.length} seats: ${seats.join(", ")}\n` +
      // WHICH TABLE, always — a run whose numbers cannot be attributed to
      // a table is a run nobody can compare to anything later.
      `table: ${path.basename(cfgPath)}`,
  );

  const byCode = new Map<string, number>();
  const otherByName = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string): void => {
    m.set(k, (m.get(k) ?? 0) + 1);
  };

  const started = Date.now();
  const summary = runBatch({
    ...(REFUSALS
      ? {
          onDecision: (dp, state) => {
            const hand = state.seats.find((s) => s.id === dp.seat)?.hand ?? [];
            for (const [id, r] of Object.entries(dp.unplayable ?? {})) {
              bump(byCode, r.code);
              if (r.code !== "other") continue;
              const name = hand.find((c) => c.id === id)?.name ?? id;
              bump(otherByName, r.detail ? `${name} (${r.detail})` : name);
            }
          },
        }
      : {}),
    games,
    seed,
    registry,
    buildState: (s) =>
      buildGame({ decks: config.decks, seed: s, maxTurns: config.maxTurns ?? 40 }),
    agents: (s) => {
      const out: Record<SeatId, Agent> = {};
      // Each seat gets its own tie-breaking stream, so seats are not
      // accidentally correlated — and every stream is derived from the
      // game seed, so the whole run is reproducible.
      seats.forEach((id, i) => {
        out[id] = new HeuristicAgent({ seed: s * 1000 + i });
      });
      return out;
    },
    ...(VERBOSE
      ? {
          onGame: (r, i) =>
            console.log(
              `  #${String(i + 1).padStart(4)} seed ${r.seed}  ` +
                `winner ${r.winner ?? "-"}  turns ${r.turns}  ` +
                `decisions ${r.decisions}${r.error ? `  ERROR ${r.error}` : ""}`,
            ),
        }
      : {}),
  });
  const secs = (Date.now() - started) / 1000;

  console.log();
  console.log(formatSummary(summary));
  console.log();
  console.log(`${secs.toFixed(1)}s  (${(summary.games / secs).toFixed(1)} games/sec)`);

  if (REFUSALS) {
    const total = [...byCode.values()].reduce((a, b) => a + b, 0);
    const rows = (m: Map<string, number>, limit: number): string[] =>
      [...m.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, limit)
        .map(([k, n]) => `  ${String(n).padStart(8)}  ${((100 * n) / Math.max(total, 1)).toFixed(1).padStart(5)}%  ${k}`);
    console.log(`\nrefusals by code (${total} hand cards across all decisions):`);
    console.log(rows(byCode, 99).join("\n"));
    console.log(`\n"other" by card (top 60 of ${otherByName.size}):`);
    console.log(rows(otherByName, 60).join("\n"));
  }

  // A run with errors is a failing run: the point of the harness is to
  // find them, so exit non-zero for CI.
  if (summary.errors > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
