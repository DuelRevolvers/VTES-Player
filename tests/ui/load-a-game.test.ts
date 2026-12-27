/**
 * The Load a game screen (owner request, 2026-12-06): Saved games moved
 * off Settings → Profile and Backup off Settings, onto their own menu
 * entry. Source-level, like the other shell tests: the shell has no jsdom.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (...p: string[]): string => readFileSync(join(import.meta.dirname, "..", "..", ...p), "utf8");
const shell = read("src", "ui", "shell.ts");
const menuview = read("src", "ui", "menuview.ts");
const body = (from: string, to: string, source = shell): string => {
  const start = source.indexOf(from);
  expect(start, `fixture: ${from} is there`).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf(to, start));
};

describe("Load a game", () => {
  it("is a menu button that opens its own screen", () => {
    expect(shell).toContain(`<button id="m-load">Load a game</button>`);
    expect(body(`this.on("#m-load`, "});")).toContain(`this.go("loadgame")`);
    expect(body(`case "loadgame":`, "default:")).toContain("this.loadGameScreen()");
  });

  it("holds Saved games and Backup, as two tabs", () => {
    const tabs = body("const LOAD_TABS", "];", menuview);
    expect(tabs).toContain(`{ id: "saves", label: "Saved games" }`);
    expect(tabs).toContain(`{ id: "backup", label: "Backup" }`);
    const screen = body("private loadGameScreen(", "// --- backup");
    expect(screen).toContain("backupScreenMarkup(");
    expect(screen).toContain("savedGamesMarkup(");
  });

  it("is no longer in Settings, which points to it instead", () => {
    expect(body("const SETTINGS_TABS", "];", menuview)).not.toContain("backup");
    const profile = body("private profileScreen(", "private loadGameScreen(");
    expect(profile).not.toContain("savedGamesMarkup");
    expect(profile).not.toContain("backupScreenMarkup");
    expect(body("export function profileScreenMarkup", "export const DELETE_PROFILE_ASK", menuview)).toContain(
      `"p-load"`,
    );
  });

  it("is where the autosave banner's Backup settings button goes", () => {
    const open = body(`this.on("#bk-open"`, "});");
    expect(open).toContain(`this.loadTab = "backup"`);
    expect(open).toContain(`this.go("loadgame")`);
    expect(body("private onBackupTab(", "}")).toContain(`this.screen === "loadgame"`);
  });

  it("is what the messages that name it say", () => {
    expect(read("src", "ui", "backup.ts")).toContain("Load a game → Saved games");
    expect(read("src", "ui", "loop.ts")).toContain("Load a game on the main menu");
    expect(shell).not.toContain("Settings → Backup");
  });
});
