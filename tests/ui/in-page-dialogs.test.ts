/**
 * The platform's own questions in place of the browser's (owner request,
 * 2026-12-05; docs/in-page-dialogs-design.md). The screens are string-built
 * UI, so what they ask is pinned from the source, as deck-tiles.test does
 * for "Save successful".
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..");
const read = (...p: string[]): string => readFileSync(join(root, ...p), "utf8");
const dialog = read("src", "ui", "dialog.ts");
const shell = read("src", "ui", "shell.ts");
const loop = read("src", "ui", "loop.ts");

/** Every .ts file under src, by path. */
function sources(dir = join(root, "src")): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : [],
  );
}

/** A call to the browser's own box. A method of the same name (`x.confirm(`) is not one. */
const BROWSER_BOX = /(?<![\w.$])(?:window\.)?(?:confirm|prompt|alert)\s*\(/;

/** The source without its comments: "the end-of-game prompt (owner request)" is prose. */
const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("no browser pop-ups", () => {
  it("the pattern finds a browser box, and does not find ours", () => {
    // The positive control: a pattern that matched nothing would pass the
    // test below for the wrong reason.
    expect(BROWSER_BOX.test(`if (!confirm("Delete?")) return;`)).toBe(true);
    expect(BROWSER_BOX.test(`const n = prompt("Name:", "");`)).toBe(true);
    expect(BROWSER_BOX.test(`window.alert(message);`)).toBe(true);
    expect(BROWSER_BOX.test(`await askConfirm({ title: "Delete?" });`)).toBe(false);
    expect(BROWSER_BOX.test(`await askText({ title: "Name" });`)).toBe(false);
    expect(BROWSER_BOX.test(`dialog.confirm(x);`)).toBe(false);
    // Stripping comments keeps the code: a call after a comment is still found.
    expect(BROWSER_BOX.test(code(`// the end-of-game prompt (owner request)\nalert("x");`))).toBe(true);
    expect(BROWSER_BOX.test(code(`/** the end-of-game prompt (owner request) */`))).toBe(false);
  });

  it("no source file calls confirm, prompt or alert", () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((f) => BROWSER_BOX.test(code(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });
});

describe("dialog.ts", () => {
  it("lives outside the repainted root and holds the keyboard", () => {
    expect(dialog).toContain("document.body.append(box)");
    expect(dialog).toContain(`window.addEventListener("keydown", onKey, true)`);
    expect(dialog).toContain(`window.removeEventListener("keydown", onKey, true)`);
  });

  it("puts what people typed in as text, never as markup", () => {
    expect(code(dialog)).not.toContain("innerHTML");
    expect(dialog).toContain("title.textContent = ask.title");
    expect(dialog).toContain("p.textContent = para.trim()");
  });

  it("asks one question at a time", () => {
    expect(dialog).toMatch(/function inTurn[\s\S]{0,200}queue\.then\(open\)/);
  });
});

describe("what each screen asks", () => {
  it("saves the game as it was at the click, not at the answer", () => {
    // `this.snapshot` is the transport's save plus the play clock (§9.2).
    const at = loop.indexOf("const snapshot = this.snapshot(history);");
    const asked = loop.indexOf(`await askText({ title: "Save this game as"`);
    expect(at).toBeGreaterThan(-1);
    expect(asked).toBeGreaterThan(at);
    expect(loop).toContain("saveAs(name, snapshot, label)");
  });

  it("names the act on every delete, and marks it as one that cannot be undone", () => {
    const deletes = [...shell.matchAll(/askConfirm\(\{\s*title: [`"]Delete[\s\S]*?\}\)/g)].map((m) => m[0]);
    // The deck, every recorded result, and a saved game.
    expect(deletes).toHaveLength(3);
    for (const ask of deletes) {
      expect(ask).toContain(`ok: "Delete"`);
      expect(ask).toContain("danger: true");
    }
  });

  it("re-checks the deck after the question, because the page did not freeze", () => {
    expect(shell).toMatch(/const overwrite = await askConfirm[\s\S]{0,700}if \(this\.draft !== draft\) return false;/);
    expect(shell).toMatch(/title: `Remove \$\{doomed\.length\}[\s\S]{0,400}this\.draft !== draft/);
  });
});
