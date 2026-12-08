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
const body = (from: string, to: string): string => {
  const start = shell.indexOf(from);
  expect(start, `fixture: ${from} is in shell.ts`).toBeGreaterThan(-1);
  return shell.slice(start, shell.indexOf(to, start));
};

describe("Load a game", () => {
  it("is a menu button that opens its own screen", () => {
    expect(shell).toContain(`<button id="m-load">Load a game</button>`);
    expect(body(`this.on("#m-load`, "});")).toContain(`this.go("loadgame")`);
    expect(body(`case "loadgame":`, "default:")).toContain("this.loadGameScreen()");
  });

  it("holds Saved games and Backup, as two tabs", () => {
    const tabs = body("const LOAD_TABS", "];");
    expect(tabs).toContain(`{ id: "saves", label: "Saved games" }`);
    expect(tabs).toContain(`{ id: "backup", label: "Backup" }`);
    const screen = body("private loadGameScreen(", "private savedGamesPanel(");
    expect(screen).toContain("this.backupPanel()");
    expect(screen).toContain("this.savedGamesPanel()");
  });

  it("is no longer in Settings, which points to it instead", () => {
    expect(body("const SETTINGS_TABS", "];")).not.toContain("backup");
    const profile = body("private profileScreen(", "private loadGameScreen(");
    expect(profile).not.toContain("savedGamesPanel()");
    expect(profile).not.toContain("backupPanel()");
    expect(profile).toContain(`id="p-load"`);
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
