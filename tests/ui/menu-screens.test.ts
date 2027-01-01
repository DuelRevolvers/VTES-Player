/** Settings, Load a game, Leaderboard, and How to Play outside a game (src/ui/menuview.ts). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLAYSTYLES_LIST, PLAYSTYLE_DEFAULT_NOTE, PLAYSTYLE_LABELS, PLAYSTYLE_NOTES } from "../../src/ai/playstyles.ts";
import { DEFAULT_KEYBINDS, KEY_ACTIONS } from "../../src/ui/keybinds.ts";
import { esc } from "../../src/ui/saverows.ts";
import {
  DELETE_PROFILE_ASK,
  KEY_COLUMNS,
  backupScreenMarkup,
  botsScreenMarkup,
  controlsScreenMarkup,
  helpScreenMarkup,
  leaderboardMarkup,
  lookScreenMarkup,
  profileScreenMarkup,
  savedGamesMarkup,
  type BackupView,
  type HelpView,
} from "../../src/ui/menuview.ts";
import { DEFAULT_SORT } from "../../src/ui/playstats.ts";
import { CREDITS } from "../../src/ui/rules.ts";
import { loadSettings } from "../../src/ui/settings.ts";

const shell = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");

/** The source between two markers. */
function section(from: string, to: string): string {
  const start = shell.indexOf(from);
  const end = shell.indexOf(to, start + from.length);
  expect(start, from).toBeGreaterThan(-1);
  expect(end, to).toBeGreaterThan(start);
  return shell.slice(start, end);
}

const profile = profileScreenMarkup({
  name: "Alice",
  avatar: null,
  color: "#ffffff",
  problem: "",
  cards: { kind: "krcg" },
  play: { stats: { games: [], leaderboardAdded: true }, sort: DEFAULT_SORT, all: false },
});
const bots = botsScreenMarkup({ names: [], styles: [], levels: [], explain: true, problem: "" });
const controls = controlsScreenMarkup(DEFAULT_KEYBINDS, null, false);

const backup: BackupView = {
  canAutosave: true,
  file: "vtes.json",
  granted: true,
  lost: false,
  minutes: 5,
  lastSaved: null,
  problem: "",
};

const help: HelpView = {
  tab: "rules",
  back: "Main menu",
  search: "",
  section: "",
  judge: { query: "", data: null, canGoBack: false },
};

describe("Settings → Controls", () => {
  it("gives each group one column, in order, with every key exactly once", () => {
    expect(KEY_COLUMNS.map((c) => c.map((g) => g.title))).toEqual([
      ["Answering a decision"],
      ["Table buttons", "Windows and events"],
    ]);
    expect(KEY_COLUMNS[0]![0]!.actions).toEqual(["primary", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `option${n}`)]);
    const drawn = [...controls.matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]!);
    expect(drawn).toEqual(KEY_COLUMNS.flat().flatMap((g) => g.actions));
    expect([...drawn].sort()).toEqual([...KEY_ACTIONS].sort());
    expect(controls.match(/class="kcol"/g)).toHaveLength(2);
    expect(controls).toContain(`id="keybinds-reset"`);
  });
});

describe("Delete profile", () => {
  it("asks first, and Cancel changes nothing", () => {
    const click = section(`this.on("#pclear"`, "this.wireSavedGames();");
    expect(click.indexOf("if (!(await askConfirm(DELETE_PROFILE_ASK))) return;")).toBeGreaterThan(-1);
    expect(click.indexOf("askConfirm")).toBeLessThan(click.indexOf("clearProfile()"));
  });

  it("says what goes and what stays, which is what clearProfile does", () => {
    expect(DELETE_PROFILE_ASK.body).toContain("name, picture, chat name color, and play stats");
    expect(DELETE_PROFILE_ASK.body).toContain("saved decks, saved games, leaderboard, settings, and card folder stay");
    expect(profile).toContain("Your play stats go too. Decks and saves stay");
    expect(DELETE_PROFILE_ASK.danger).toBe(true);
    const source = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "profile.ts"), "utf8");
    const clear = source.slice(source.indexOf("export function clearProfile"));
    expect(clear.slice(0, clear.indexOf("\n}")).match(/removeItem/g)).toHaveLength(1);
  });

  it("is the only reset on these screens that asks", () => {
    expect(section(`this.on("#botnames-reset"`, "Pick a saved game back up")).not.toContain("askConfirm");
    expect(readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "keybinds.ts"), "utf8")).not.toContain("askConfirm");
  });
});

describe("Settings → Bots, the Playstyle notes", () => {
  it("lists every choice in the dropdown, in its order, with its note", () => {
    const notes: Array<[string, string]> = [
      ["Default", PLAYSTYLE_DEFAULT_NOTE],
      ...PLAYSTYLES_LIST.map((p): [string, string] => [PLAYSTYLE_LABELS[p], PLAYSTYLE_NOTES[p]]),
    ];
    for (const [, note] of notes) expect(note).toBeTruthy();
    const listed = [...bots.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map((m) => [m[1], m[2]]);
    expect(listed).toEqual(notes.map(([name, note]) => [name, esc(note)]));
  });
});

describe("the bottom bar", () => {
  it("is on Profile and Bots only", () => {
    for (const html of [profile, bots]) expect(html).toContain(`class="fbar"`);
    const others = [
      controls,
      lookScreenMarkup(loadSettings()),
      savedGamesMarkup([], ""),
      backupScreenMarkup(backup),
      leaderboardMarkup([], []),
      helpScreenMarkup(help),
      helpScreenMarkup({ ...help, tab: "judge" }),
    ];
    for (const html of others) expect(html).not.toContain(`class="fbar"`);
  });
});

describe("the empty states", () => {
  it("says when there is nothing to load or rank, and offers no Clear", () => {
    expect(savedGamesMarkup([], "")).toContain("No saved games yet");
    expect(savedGamesMarkup([], "")).toContain(`id="save-file"`);
    const board = leaderboardMarkup([], []);
    expect(board).toContain("No finished games yet");
    expect(board).not.toContain("lb-clear");
  });

  it("says when a search or a question matches nothing", () => {
    expect(helpScreenMarkup({ ...help, search: "qqzzxx" })).toContain("Nothing matches");
  });
});

describe("each autosave state", () => {
  const offers = (v: Partial<BackupView>) => {
    const html = backupScreenMarkup({ ...backup, ...v });
    return {
      html,
      ids: ["bk-resume", "bk-interval", "bk-choose", "bk-now", "bk-forget"].filter((id) => html.includes(`id="${id}"`)),
    };
  };

  it("offers what that state can do", () => {
    const cases: Array<[Partial<BackupView>, string, string[]]> = [
      [{ file: null }, "No file chosen.", ["bk-interval", "bk-choose"]],
      [{}, "Autosave is on", ["bk-interval", "bk-choose", "bk-now", "bk-forget"]],
      [{ minutes: 0 }, "only when you press Save now", ["bk-interval", "bk-choose", "bk-now", "bk-forget"]],
      [{ granted: false }, "Autosave is paused", ["bk-resume", "bk-interval", "bk-choose", "bk-forget"]],
      [{ lost: true }, "Autosave has stopped", ["bk-interval", "bk-choose", "bk-forget"]],
      [{ canAutosave: false }, "Not available in this browser", []],
    ];
    for (const [view, says, ids] of cases) {
      const got = offers(view);
      expect(got.html, says).toContain(says);
      expect(got.ids, says).toEqual(ids);
      expect(got.html).toContain(`id="bk-download"`);
      expect(got.html).toContain(`id="bk-load"`);
    }
  });
});

describe("How to Play", () => {
  it("names where its back button goes", () => {
    expect(helpScreenMarkup(help)).toContain(`<button id="help-back">‹ Main menu</button>`);
    expect(helpScreenMarkup({ ...help, back: "Library" })).toContain(`<button id="help-back">‹ Library</button>`);
    expect(section("private helpScreen(", "private openHelp(")).toContain(
      `back: this.screen === "deckbuilder" ? "Library" : "Main menu"`,
    );
    // Opening it leaves `screen`, the tab and the open deck alone.
    const open = section("private openHelp(", "private closeHelp(");
    for (const field of ["this.screen", "this.deckTab", "this.draft", "this.cardQuery"]) {
      expect(open).not.toContain(`${field} =`);
    }
    expect(section("private closeHelp(", "// --- new game")).toContain("this.restoreScroll(");
  });

  it("keeps the credits on both tabs", () => {
    for (const tab of ["rules", "judge"] as const) {
      expect(helpScreenMarkup({ ...help, tab })).toContain(CREDITS);
    }
    expect(CREDITS).toContain("Dark Pack");
    expect(CREDITS).toContain("KRCG");
  });
});
