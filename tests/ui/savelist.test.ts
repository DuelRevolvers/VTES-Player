/**
 * The table's Save and Load pop-ups (docs/saved-games-design.md §12). There
 * is no page in these tests, so they pin the store, the markup the list is
 * built from, and the wiring from the source.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { toSave } from "../../src/ui/history.ts";
import {
  autoSave,
  loadSaves,
  MAX_SAVES,
  overwriteSave,
  AUTO_ID,
  saveAs,
} from "../../src/ui/savedgames.ts";
import { loadListHtml, nextSaveName, openLoadList, openSaveList, saveListHtml } from "../../src/ui/savelist.ts";
import { ago } from "../../src/ui/saverows.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 60 };
const seats = config.decks.map((d) => d.seat);
const game = toSave(setup, []);
const label = { turn: 3, seats };

let store: Map<string, string>;
let full: boolean;

beforeEach(() => {
  store = new Map();
  full = false;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error("quota");
      store.set(k, v);
    },
    removeItem: (k: string) => void store.delete(k),
  });
});

const view = (name = "Game 1") => ({ slots: loadSaves(), now: Date.now(), error: "", name });

describe("overwriting a save", () => {
  it("keeps the id and the name, and takes the new game, label and time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    saveAs("Before the vote", game, label);
    const [old] = loadSaves();
    vi.setSystemTime(new Date("2026-02-01T00:00:00Z"));
    const later = toSave(setup, [], [seats[1]!]);
    expect(overwriteSave(old!.id, later, { turn: 9, seats: ["a"] })).toBeNull();
    vi.useRealTimers();

    const saves = loadSaves();
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ id: old!.id, name: "Before the vote", turn: 9, seats: ["a"] });
    expect(saves[0]!.savedAt).toBe("2026-02-01T00:00:00.000Z");
    expect(saves[0]!.game.botSeats).toEqual([seats[1]]);
  });

  it("refuses the automatic slot and a save that is gone", () => {
    autoSave(game, label);
    expect(overwriteSave(AUTO_ID, game, label)).toMatch(/table/);
    expect(overwriteSave("nope", game, label)).toMatch(/no longer there/);
  });

  it("leaves the old saves as they were when storage is full", () => {
    saveAs("one", game, label);
    const before = store.get("vtes-saves");
    full = true;
    expect(overwriteSave(loadSaves()[0]!.id, game, { turn: 12, seats })).toMatch(/would not store/);
    expect(saveAs("two", game, label)).toMatch(/would not store/);
    expect(store.get("vtes-saves")).toBe(before);
  });
});

describe("the limit", () => {
  it("is 20 named saves, and then there is no New save box", () => {
    expect(MAX_SAVES).toBe(20);
    for (let i = 1; i < 20; i++) expect(saveAs(`Game ${i}`, game, label)).toBeNull();
    expect(saveListHtml(view())).toContain(`data-act="new"`);
    expect(saveListHtml(view())).toContain("19 of 20 used");
    expect(saveAs("Game 20", game, label)).toBeNull();
    expect(saveAs("Game 21", game, label)).toMatch(/delete one/);
    const html = saveListHtml(view());
    expect(html).not.toContain(`data-act="new"`);
    expect(html).not.toContain("<input");
    expect(html).toContain("All 20 saves are used");
  });
});

describe("the lists", () => {
  it("offers the first free Game N", () => {
    expect(nextSaveName([])).toBe("Game 1");
    saveAs("Game 1", game, label);
    saveAs("game 3", game, label);
    expect(nextSaveName(loadSaves())).toBe("Game 2");
  });

  it("lists Last game in Load only, first, marked automatic and with no tools", () => {
    saveAs("mine", game, label);
    autoSave(game, label);
    const load = loadListHtml(view());
    expect(load.indexOf("Last game")).toBeGreaterThan(-1);
    expect(load.indexOf("Last game")).toBeLessThan(load.indexOf("mine"));
    expect(load).toContain("<i>automatic</i>");
    expect(load).not.toContain(`data-act="rename" data-id="${AUTO_ID}"`);
    expect(load).not.toContain(`data-act="delete" data-id="${AUTO_ID}"`);
    expect(load).toContain(`data-act="file"`);

    const save = saveListHtml(view());
    expect(save).not.toContain("Last game");
    expect(save).toContain("mine");
    expect(save).toContain("1 of 20 used");
  });

  it("has no Overwrite section, and a plain empty Load, with no saves", () => {
    autoSave(game, label);
    expect(saveListHtml(view())).not.toContain("Overwrite a save");
    store.clear();
    const load = loadListHtml(view());
    expect(load).toContain("No saved games yet.");
    expect(load).toContain(`data-act="file"`);
  });

  it("escapes every name, in rows and in the name box", () => {
    const bad = `<img src=x onerror="a">&`;
    expect(saveAs(bad, game, { turn: 2, seats: [bad] })).toBeNull();
    for (const html of [saveListHtml(view(bad)), loadListHtml(view())]) {
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;img src=x onerror=&quot;a&quot;&gt;&amp;");
    }
  });

  it("says when a save was made", () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    expect(ago("2026-12-24T11:59:30Z", now)).toBe("just now");
    expect(ago("2026-12-24T11:56:00Z", now)).toBe("4 minutes ago");
    expect(ago("2026-12-24T10:00:00Z", now)).toBe("2 hours ago");
    expect(ago("nonsense", now)).toBe("");
  });
});

describe("the pop-ups", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "savelist.ts"), "utf8");

  it("answer null where there is no page", async () => {
    await expect(openSaveList({ snapshot: game, label })).resolves.toBeNull();
    await expect(openLoadList()).resolves.toBeNull();
  });

  it("ask before they overwrite, load or delete", () => {
    for (const title of ["Overwrite this save?", "Load this game?", "Delete the saved game"]) {
      expect(source).toContain(title);
    }
    expect(source.indexOf("Overwrite this save?")).toBeLessThan(source.indexOf("overwriteSave(id"));
    expect(source.indexOf("await popup.askConfirm({\n      title: `Delete")).toBeLessThan(
      source.indexOf("deleteSave(id)"),
    );
  });
});
