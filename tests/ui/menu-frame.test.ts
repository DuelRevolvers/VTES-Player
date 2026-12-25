/** The Welcome screen and the Library's header (docs/status/ui-refresh.md, part 6). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const shell = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");

function section(from: string, to: string): string {
  const start = shell.indexOf(from);
  const end = shell.indexOf(to, start + from.length);
  expect(start, from).toBeGreaterThan(-1);
  expect(end, to).toBeGreaterThan(start);
  return shell.slice(start, end);
}

describe("the Welcome screen", () => {
  it("offers a backup whether or not the autosave file is still linked", () => {
    const welcome = section("private welcomeScreen(", "private drawWelcome(");
    expect(welcome.match(/cell\("bk-load"/g)).toHaveLength(2);
    expect(welcome).toContain(`cell("bk-restore-orphan"`);
  });

  it("is repainted when the linked file arrives, which is after the first paint", () => {
    expect(section("private async restoreBackupFile(", "private armAutosave(")).toContain("|| !this.profile) this.paint();");
  });

  it("updates the preview without a repaint, which would take the cursor away", () => {
    expect(section("private drawWelcome(", "private profileScreen(")).not.toContain("this.paint(");
  });

  it("keeps a chosen picture in the draft, so a repaint doesn't drop it", () => {
    expect(section("private keepProfileDraft(", "private welcomeScreen(")).toContain("avatar: this.profileDraft");
    expect(section(`this.on("#psave"`, `this.on("#pclear"`)).toContain("this.profileDraft.avatar");
  });
});

describe("the Library's header", () => {
  it("holds the way back, the title, the tabs, and the two switches", () => {
    const header = section(`<button id="db-back">`, "</header>");
    for (const part of ["<h1>Library</h1>", "DECK_TABS.map", `id="db-tips"`, `id="db-guideswitch"`]) {
      expect(header).toContain(part);
    }
  });

  it("keeps the place in the part that scrolls", () => {
    expect(section("const SCROLL_KEEPERS", "];")).toContain(`".fbody"`);
  });
});
