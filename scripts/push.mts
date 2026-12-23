/**
 * Publishes the current commit, then updates the owner's main folder.
 *
 *   npm run push
 *
 * It pushes to `main` and to the current branch, fast-forwards the main
 * folder (the one `Play VTES.bat` runs from), and prints its version. The
 * main folder once fell 44 commits behind without anybody noticing, which is
 * why the two steps are one command.
 *
 * Whatever could stop it is checked before anything is sent. It never
 * forces, resets, or stashes: it says what's in the way and stops.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

function git(folder: string, ...args: string[]): string {
  return execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function succeeds(folder: string, ...args: string[]): boolean {
  try {
    git(folder, ...args);
    return true;
  } catch {
    return false;
  }
}

function stop(why: string): never {
  console.error(`Stopped: ${why}`);
  process.exit(1);
}

/** What Git said when a command failed, without Node's stack around it. */
const reason = (error: unknown): string => String((error as { stderr?: string }).stderr || error).trim();

const versionIn = (source: string): string => /PLATFORM_VERSION = "([\d.]+)"/.exec(source)?.[1] ?? "unknown";
const order = (version: string): number =>
  version.split(".").reduce((total, part) => total * 1000 + Number(part), 0);

const here = git(process.cwd(), "rev-parse", "--show-toplevel");
// `git worktree list` always names the main folder first.
const home = git(here, "worktree", "list", "--porcelain").split("\n")[0]!.slice("worktree ".length);
const isHome = path.resolve(here).toLowerCase() === path.resolve(home).toLowerCase();
const branch = git(here, "branch", "--show-current");

try {
  git(here, "fetch", "--quiet", "origin", "main");
} catch (error) {
  stop(`GitHub can't be reached.\n${reason(error)}`);
}

if (!succeeds(here, "merge-base", "--is-ancestor", "origin/main", "HEAD")) {
  const missing = git(here, "log", "--oneline", "HEAD..origin/main");
  stop(
    `main has commits that this branch doesn't:\n${missing}\n` +
      "Run `git merge origin/main` first. If the version lines conflict, keep either number; the commit hook raises it.",
  );
}

if (!isHome) {
  const homeBranch = git(home, "branch", "--show-current");
  if (homeBranch !== "main") stop(`the main folder is on "${homeBranch || "no branch"}", not main (${home}).`);
  const changed = git(home, "status", "--porcelain", "--untracked-files=no");
  if (changed) stop(`the main folder has uncommitted changes (${home}):\n${changed}`);
  if (!succeeds(home, "merge-base", "--is-ancestor", "HEAD", git(here, "rev-parse", "HEAD"))) {
    stop(`the main folder has commits that this branch doesn't (${home}).`);
  }
}

const commits = Number(git(here, "rev-list", "--count", "origin/main..HEAD"));
if (commits > 0) {
  const before = versionIn(git(here, "show", "origin/main:src/version.ts"));
  const after = versionIn(git(here, "show", "HEAD:src/version.ts"));
  if (order(after) <= order(before)) {
    stop(
      `the version is ${after}, and main is already at ${before}. To raise it, run \`git commit --amend --no-edit\`. ` +
        "If the number doesn't change, turn on the commit hooks with `npm install` first.",
    );
  }
  const targets = ["HEAD:refs/heads/main"];
  if (branch && branch !== "main") targets.push(`HEAD:refs/heads/${branch}`);
  try {
    // Atomic: either both branches move or neither does.
    git(here, "push", "--quiet", "--atomic", "origin", ...targets);
  } catch (error) {
    stop(`GitHub refused the push, so nothing changed.\n${reason(error)}`);
  }
  console.log(`Pushed ${commits} commit${commits === 1 ? "" : "s"} to main (${before} to ${after}).`);
} else {
  console.log("Nothing to push: main already has this commit.");
}

const homeBefore = git(home, "rev-parse", "HEAD");
if (!isHome) {
  try {
    git(home, "merge", "--ff-only", "--quiet", "origin/main");
  } catch (error) {
    stop(`the push is done, but the main folder couldn't be updated (${home}).\n${reason(error)}`);
  }
}
console.log(`The main folder is at ${versionIn(readFileSync(path.join(home, "src", "version.ts"), "utf8"))}.`);
if (git(home, "diff", "--name-only", homeBefore, "HEAD", "--", "package-lock.json")) {
  console.log("Dependencies changed: run `npm install` in the main folder, then restart `Play VTES.bat`.");
}

const left = git(here, "status", "--porcelain", "--untracked-files=no");
if (left) console.log(`Not included, because it isn't committed:\n${left}`);
