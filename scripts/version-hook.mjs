/**
 * The Git hooks in scripts/git-hooks/ call this file so that nobody has to
 * raise the version by hand (owner rule: +0.0.1 with every change).
 *
 *   node scripts/version-hook.mjs bump            pre-commit
 *   node scripts/version-hook.mjs merge           pre-merge-commit
 *   node scripts/version-hook.mjs message <file>  commit-msg
 *   node scripts/version-hook.mjs settle          post-commit
 *
 * Plain JavaScript with no imports from node_modules, because a hook has to
 * run in a new worktree before anything is installed.
 *
 * An amended commit gets a new number, because a hook can't tell an amend
 * from a new commit. A skipped number does no harm.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

/** The two files that carry the version. tests/ui/version.test.ts pins that they agree. */
const FILES = [
  { path: "src/version.ts", pattern: /(PLATFORM_VERSION = ")(\d+\.\d+\.\d+)(")/ },
  { path: "package.json", pattern: /("version": ")(\d+\.\d+\.\d+)(")/ },
];

const git = (args, input) => execFileSync("git", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });

/** The version in `src/version.ts` at a commit, or in the index for "". Null when there's none. */
function versionAt(ref) {
  try {
    return FILES[0].pattern.exec(git(["show", `${ref}:${FILES[0].path}`]))?.[2] ?? null;
  } catch {
    return null;
  }
}

const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

/** 0.13.77 → 0.13.78, and 0.13.99 → 0.14.00: the last number has two digits. */
export function nextVersion(version) {
  const [major, minor, patch] = version.split(".").map(Number);
  return patch >= 99 ? `${major}.${minor + 1}.00` : `${major}.${minor}.${String(patch + 1).padStart(2, "0")}`;
}

/**
 * Writes the version into the index and nothing else of the file, so that
 * unstaged edits in package.json stay unstaged.
 */
function setInIndex(version) {
  for (const { path, pattern } of FILES) {
    const staged = git(["show", `:${path}`]);
    const updated = staged.replace(pattern, `$1${version}$3`);
    if (updated === staged) continue;
    const blob = git(["hash-object", "-w", "--stdin"], updated).trim();
    git(["update-index", "--cacheinfo", `100644,${blob},${path}`]);
  }
}

function setOnDisk(version) {
  for (const { path, pattern } of FILES) {
    const text = readFileSync(path, "utf8");
    const updated = text.replace(pattern, `$1${version}$3`);
    if (updated !== text) writeFileSync(path, updated);
  }
}

/**
 * The version this commit should carry: the staged one if it's already higher
 * than every version it has to beat, or the next number after the highest.
 * Those are both parents of a merge, and the published version, so that a
 * revert, which puts an old number back, can't lead to reusing a new one.
 */
function wanted() {
  const staged = versionAt("");
  if (!staged) throw new Error(`no version found in ${FILES[0].path}`);
  const highest = ["HEAD", "MERGE_HEAD", "origin/main"].map(versionAt).filter(Boolean).sort(compare).at(-1);
  return !highest || compare(staged, highest) > 0 ? staged : nextVersion(highest);
}

function bump() {
  const version = wanted();
  setInIndex(version);
  setOnDisk(version);
}

/**
 * Two branches that raised the version to the same number merge without a
 * conflict. Git ignores what a pre-merge-commit hook stages, so the merge
 * has to stop here and be finished by `git commit`, whose hook does count.
 */
function merge() {
  if (wanted() === versionAt("")) return;
  console.error("Both branches have the same version. To finish the merge with a new one, run: git commit --no-edit");
  process.exit(1);
}

/** Ends the subject line with this commit's version, replacing a wrong one. */
function message(file) {
  const version = versionAt("");
  const lines = readFileSync(file, "utf8").split("\n");
  const at = lines.findIndex((line) => line.trim() && !line.startsWith("#"));
  if (!version || at < 0 || /^(fixup|squash|amend)! /.test(lines[at])) return;
  lines[at] = `${lines[at].trimEnd().replace(/\s*\(\d+\.\d+\.\d+\)$/, "")} (${version})`;
  writeFileSync(file, lines.join("\n"));
}

/**
 * `git commit <files>` commits from a temporary index, so the real index
 * misses the new version and would show it as a staged change back.
 */
function settle() {
  const committed = versionAt("HEAD");
  const staged = versionAt("");
  if (committed && staged && compare(staged, committed) < 0) setInIndex(committed);
}

const [command, file] = process.argv.slice(2);
if (command === "bump") bump();
else if (command === "merge") merge();
else if (command === "message") message(file);
else if (command === "settle") settle();
