/**
 * The project's four checks, side by side: the typecheck, the build, the AI
 * simulation, and every test.
 *
 *   npm run check
 *
 * It prints one line for each check and details only for a failure, so a
 * session doesn't pay to read 500 lines of passes. The full output of each
 * part is in logs/check/.
 *
 * Each fuzz seed is a long game in its own test file. The seeds run here in
 * their own processes, so that the longest parts start first. Nothing is
 * skipped: a seed that didn't run counts as a failure.
 *
 * It uses only what's idle when it starts, because a second session may be
 * running its own checks. The tests in tests/net/ wait on real timers and
 * fail falsely when every core is busy, so they run after the other tests.
 */

import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const LOGS = path.join("logs", "check");
const FUZZ = "tests/engine/fuzz/";
const TIMED = "tests/net/";
const GB_PER_PROCESS = 0.6;
const MAX_FAILURES_SHOWN = 15;

const require = createRequire(import.meta.url);
/** Runs a tool's own script with Node, which also works in a worktree without node_modules. */
const tool = (name: string, script: string): string =>
  path.join(path.dirname(require.resolve(`${name}/package.json`)), script);
const vitest = tool("vitest", "vitest.mjs");

interface Part {
  name: string;
  args: string[];
  /** For a test part: how many tests must pass, or "any" for one or more. */
  tests?: number | "any";
}
interface Result {
  part: Part;
  isOk: boolean;
  seconds: number;
  passed: number;
  skipped: number;
  files: number;
  details: string;
}
interface VitestReport {
  numPassedTests: number;
  numPendingTests: number;
  testResults: {
    name: string;
    status: string;
    message?: string;
    assertionResults: { status: string; fullName: string; failureMessages?: string[] }[];
  }[];
}

const seeds = readdirSync(FUZZ).filter((file) => file.endsWith(".test.ts"));
if (seeds.length === 0) throw new Error(`Can't find the seeds in ${FUZZ}. Update scripts/check.mts.`);

/** How many threads have been idle over the last second. */
async function idleThreads(): Promise<number> {
  const read = (): { idle: number; total: number }[] =>
    os.cpus().map(({ times }) => ({ idle: times.idle, total: Object.values(times).reduce((sum, t) => sum + t, 0) }));
  const before = read();
  await new Promise((done) => setTimeout(done, 1000));
  return read().reduce((sum, now, i) => sum + (now.idle - before[i]!.idle) / Math.max(1, now.total - before[i]!.total), 0);
}

// A quarter of the idle threads stay free, so that timers fire on time and
// the computer stays usable.
const room = Math.max(3, Math.floor(Math.min((await idleThreads()) * 0.75, os.freemem() / 1e9 / GB_PER_PROCESS)));
const workers = Math.max(1, Math.floor(room * 0.4));
const slots = room - workers;

const testArgs = (name: string, maxWorkers: number, ...extra: string[]): string[] => [
  vitest,
  "run",
  ...extra,
  // Without a minimum, Vitest starts one idle process for every thread.
  "--minWorkers=1",
  `--maxWorkers=${maxWorkers}`,
  // Other sessions' working copies live here, each with its own tests. Don't
  // write "**/.claude/**": inside a worktree, that matches every test.
  "--exclude",
  ".claude/**",
  "--reporter=default",
  "--reporter=json",
  `--outputFile.json=${path.join(LOGS, `${name}.json`)}`,
];

const suite: Part = {
  name: "tests",
  args: testArgs("tests", workers, "--exclude", `${FUZZ}**`, "--exclude", `${TIMED}**`),
  tests: "any",
};
const timed: Part = { name: "net-tests", args: testArgs("net-tests", workers, TIMED), tests: "any" };
const others: Part[] = [
  ...seeds.map((file) => {
    const name = `fuzz-${path.basename(file, ".test.ts")}`;
    return { name, args: testArgs(name, 1, `${FUZZ}${file}`), tests: 1 };
  }),
  { name: "typecheck", args: [tool("typescript", "bin/tsc"), "--noEmit"] },
  { name: "build", args: [tool("vite", "bin/vite.js"), "build"] },
  { name: "simulate", args: [tool("tsx", "dist/cli.mjs"), "scripts/simulate.mts"] },
];

function run(part: Part): Promise<Result> {
  const started = Date.now();
  const log = path.join(LOGS, `${part.name}.log`);
  return new Promise((resolve) => {
    const out = createWriteStream(log);
    const child = spawn(process.execPath, part.args, { env: { ...process.env, NO_COLOR: "1" } });
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    child.on("close", (code) => {
      out.end(() => resolve(judge(part, code ?? 1, (Date.now() - started) / 1000, log)));
    });
  });
}

function judge(part: Part, code: number, seconds: number, log: string): Result {
  const tail = (): string => readFileSync(log, "utf8").trimEnd().split("\n").slice(-30).join("\n");
  const result: Result = { part, isOk: code === 0, seconds, passed: 0, skipped: 0, files: 0, details: "" };
  const reportFile = path.join(LOGS, `${part.name}.json`);
  if (part.tests === undefined || !existsSync(reportFile)) {
    if (part.tests !== undefined) result.isOk = false;
    if (!result.isOk) result.details = tail();
    return result;
  }

  const report = JSON.parse(readFileSync(reportFile, "utf8")) as VitestReport;
  result.passed = report.numPassedTests;
  result.skipped = report.numPendingTests;
  result.files = report.testResults.length;
  const failures = report.testResults.flatMap((file) => {
    const failed = file.assertionResults
      .filter((test) => test.status === "failed")
      .map((test) => `${test.fullName}\n${(test.failureMessages?.[0] ?? "").split("\n").slice(0, 6).join("\n")}`);
    // A file that fails to load has no failed test, only a message.
    if (failed.length === 0 && file.status === "failed") failed.push(file.message ?? "The file failed to load.");
    return failed.map((text) => `${path.relative(process.cwd(), file.name)}: ${text}`);
  });
  const isShort = part.tests === "any" ? result.passed === 0 : result.passed !== part.tests;
  if (isShort && failures.length === 0) failures.push(`Expected ${part.tests} passing test, and got ${result.passed}.`);
  if (failures.length > 0) result.isOk = false;
  if (!result.isOk) {
    const more = failures.length - MAX_FAILURES_SHOWN;
    result.details = failures.length
      ? failures.slice(0, MAX_FAILURES_SHOWN).join("\n\n") + (more > 0 ? `\n\n…and ${more} more.` : "")
      : tail();
  }
  return result;
}

const line = (isOk: boolean, name: string, seconds: number, note = ""): void =>
  console.log(`${isOk ? "ok  " : "FAIL"} ${name.padEnd(10)} ${`${Math.round(seconds)} s`.padStart(6)}  ${note}`.trimEnd());

/** Runs the parts in order, at most `slots` at a time, and prints each one as it ends. */
async function runAll(parts: Part[]): Promise<Result[]> {
  const results: Result[] = [];
  const queue = [...parts];
  const worker = async (): Promise<void> => {
    for (let part = queue.shift(); part; part = queue.shift()) {
      const result = await run(part);
      results.push(result);
      if (part.tests === undefined) line(result.isOk, part.name, result.seconds);
    }
  };
  await Promise.all(Array.from({ length: slots }, worker));
  const fuzz = results.filter((r) => r.part.tests !== undefined);
  const passed = fuzz.filter((r) => r.isOk).length;
  line(passed === seeds.length, "fuzz", Math.max(...fuzz.map((r) => r.seconds)), `${passed} of ${seeds.length} seeds`);
  return results;
}

async function runTests(): Promise<Result[]> {
  const results: Result[] = [];
  for (const part of [suite, timed]) {
    const r = await run(part);
    results.push(r);
    const skipped = r.skipped ? `, ${r.skipped} skipped` : "";
    line(r.isOk, part.name, r.seconds, `${r.files} files, ${r.passed} passed${skipped}`);
  }
  return results;
}

// Below-normal priority, which the child processes inherit, keeps the
// computer usable while they run.
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
rmSync(LOGS, { recursive: true, force: true });
mkdirSync(LOGS, { recursive: true });

console.log(`Running ${others.length + 2} parts, up to ${room} at a time. The fuzz seeds take several minutes.`);
const started = Date.now();
const results = (await Promise.all([runTests(), runAll(others)])).flat();
const failed = results.filter((r) => !r.isOk);
for (const r of failed) console.log(`\n--- ${r.part.name} (${path.join(LOGS, `${r.part.name}.log`)})\n${r.details}`);
const total = Math.round((Date.now() - started) / 1000);
console.log(failed.length ? `\n${failed.length} failed in ${total} s.` : `\nAll checks passed in ${total} s.`);
process.exit(failed.length ? 1 : 0);
