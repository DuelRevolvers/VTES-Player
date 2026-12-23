/**
 * The knowledge files: CLAUDE.md, which loads in every session, and the
 * detail files it points to.
 *
 * Two things go wrong with files like these. The index grows until every
 * session pays for history it doesn't need (it once reached 1,350 lines),
 * and a file it names gets moved, which sends a session searching for it.
 */

import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const INDEX = "CLAUDE.md";
const MAX_INDEX_LINES = 100;
const DETAILS = [
  "src/cards/CLAUDE.md",
  "src/engine/CLAUDE.md",
  "tests/CLAUDE.md",
  "docs/decisions.md",
  "docs/status/cards.md",
  "docs/status/hand-play.md",
];

/** Named on purpose, but not in Git, so a fresh clone doesn't have it. */
const NOT_IN_GIT = ["data/vtes-raw.json"];

/** Every repo path a file names in backticks. Patterns like `docs/<mechanic>-design.md` aren't paths. */
function pathsNamedIn(file: string): string[] {
  const spans = [...readFileSync(file, "utf8").matchAll(/`([^`\n]+)`/g)].map((match) => match[1]!);
  return spans.filter((span) => /^(src|tests|docs|scripts|config|data)\/[\w./-]*$/.test(span));
}

describe("the knowledge files", () => {
  it(`keeps ${INDEX} within ${MAX_INDEX_LINES} lines`, () => {
    // Over the limit? Move detail into the file it belongs to. Don't raise it.
    const lines = readFileSync(INDEX, "utf8").trimEnd().split("\n").length;
    expect(lines).toBeLessThanOrEqual(MAX_INDEX_LINES);
  });

  it.each([INDEX, ...DETAILS])("names only files that exist: %s", (file) => {
    const paths = pathsNamedIn(file);
    // Guards against a pattern that quietly matches nothing.
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((path) => !NOT_IN_GIT.includes(path) && !existsSync(path))).toEqual([]);
  });

  it(`reaches every detail file from ${INDEX}`, () => {
    const index = readFileSync(INDEX, "utf8");
    const isNamed = (file: string): boolean => index.includes(`\`${file.replace(/CLAUDE\.md$/, "")}\``);
    expect(DETAILS.filter((file) => !isNamed(file))).toEqual([]);
  });
});
