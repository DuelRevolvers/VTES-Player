/**
 * Backups (docs/backup-design.md).
 *
 * The pure half is tested against a storage stub; the browser half
 * (pickers, file handles) has no Node equivalent and is exercised by hand.
 *
 * The round trip goes through the REAL stores — a deck saved by the deck
 * library, a profile saved by the profile module — because "a backup holds
 * what the platform keeps" is the only claim worth making about it, and a
 * test that wrote its own strings would pass whatever the modules did.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  backupText,
  describeBackup,
  hasProfile,
  type KeyStore,
  makeBackup,
  parseBackup,
  platformKeys,
  restoreBackup,
  STORE_PREFIX,
  storesSignature,
} from "../../src/ui/backup.ts";
import { loadDecks, saveDeck } from "../../src/ui/decklibrary.ts";
import type { DeckDef } from "../../src/ui/decks.ts";
import { toSave } from "../../src/ui/history.ts";
import { loadProfile, newProfile, saveProfile } from "../../src/ui/profile.ts";
import { AUTOSAVE_CHOICES, DEFAULT_SETTINGS, loadSettings } from "../../src/ui/settings.ts";

/** A Storage that behaves, including the `length`/`key` a backup walks. */
class MemoryStorage implements KeyStore {
  map = new Map<string, string>();
  /** Total characters storage will hold — a quota is about SIZE, so
   *  removing keys makes room again, which is what a rollback relies on. */
  quota = Infinity;
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    let used = 0;
    for (const [key, val] of this.map) if (key !== k) used += val.length;
    if (used + v.length > this.quota) throw new Error("QuotaExceededError");
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

let store: MemoryStorage;

beforeEach(() => {
  store = new MemoryStorage();
  vi.stubGlobal("localStorage", store);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what a backup holds", () => {
  it("is every vtes- key and nothing else", () => {
    store.setItem("vtes-decks", "[]");
    store.setItem("vtes-profile", "{}");
    store.setItem("some-other-app", "theirs");
    expect(platformKeys(store)).toEqual(["vtes-decks", "vtes-profile"]);
    expect(Object.keys(makeBackup(store).stores)).toEqual(["vtes-decks", "vtes-profile"]);
  });

  it("round-trips what the real stores wrote", () => {
    expect(saveProfile(newProfile("Aaron"))).toBeNull();
    expect(saveDeck("Malkavian", { kind: "paste", text: "Crypt (12)\n12x Arika" })).toBeNull();
    const before = { profile: loadProfile(), decks: loadDecks() };
    expect(before.profile?.name).toBe("Aaron");
    expect(before.decks).toHaveLength(1);

    const text = backupText(makeBackup(store));
    store.map.clear();
    expect(loadProfile()).toBeNull();

    restoreBackup(store, parseBackup(text));
    expect(loadProfile()).toEqual(before.profile);
    expect(loadDecks()).toEqual(before.decks);
  });

  it("is stamped with its format, version and time", () => {
    const b = makeBackup(store, new Date("2026-11-28T14:05:00Z"));
    expect(b.format).toBe(BACKUP_FORMAT);
    expect(b.version).toBe(BACKUP_VERSION);
    expect(b.savedAt).toBe("2026-11-28T14:05:00.000Z");
  });

  it("signs the STORES, not the time, so autosave skips an unchanged browser", () => {
    store.setItem("vtes-decks", "[]");
    const a = makeBackup(store, new Date(1000));
    const b = makeBackup(store, new Date(2000));
    expect(storesSignature(a)).toBe(storesSignature(b));
    store.setItem("vtes-decks", "[1]");
    expect(storesSignature(makeBackup(store))).not.toBe(storesSignature(a));
  });

  it("knows whether anybody lives here", () => {
    store.setItem("vtes-saves", "[]");
    expect(hasProfile(store)).toBe(false);
    store.setItem("vtes-profile", "{}");
    expect(hasProfile(store)).toBe(true);
  });
});

/**
 * THE PREFIX IS THE RULE (§0), so pin the reason rather than a list: every
 * key any module writes to localStorage must start with `vtes-`, or that
 * store is silently missing from every backup.
 */
describe("every store follows the prefix", () => {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts")) files.push(p);
    }
  };
  walk(join(__dirname, "../../src"));
  const writers = files.filter((f) => readFileSync(f, "utf8").includes("localStorage.setItem"));

  it("finds the stores it is checking", () => {
    // A guard clause would be a silent skip: assert the fixture is there.
    expect(writers.length).toBeGreaterThanOrEqual(5);
  });

  it.each(writers.map((f) => [f.replace(/.*src[\\/]/, "src/"), f]))("%s", (_, file) => {
    const src = readFileSync(file, "utf8");
    const keys = [...src.matchAll(/const \w*KEY\s*=\s*"([^"]+)"/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) expect(k.startsWith(STORE_PREFIX)).toBe(true);
    // And nothing is written under a key spelled inline instead.
    for (const m of src.matchAll(/localStorage\.setItem\(\s*([^,]+),/g)) {
      const arg = m[1]!.trim();
      expect(/^\w*KEY$/.test(arg) || arg.startsWith(`"${STORE_PREFIX}`)).toBe(true);
    }
  });
});

describe("restoring", () => {
  it("REPLACES: a store not in the backup is removed, others' keys are left", () => {
    store.setItem("vtes-decks", "[1]");
    const backup = makeBackup(store);
    store.setItem("vtes-saves", "[2]");
    store.setItem("some-other-app", "theirs");
    restoreBackup(store, backup);
    expect(store.getItem("vtes-decks")).toBe("[1]");
    expect(store.getItem("vtes-saves")).toBeNull();
    expect(store.getItem("some-other-app")).toBe("theirs");
  });

  it("is never half-done: a full browser puts back what it had", () => {
    store.setItem("vtes-decks", "old decks");
    store.setItem("vtes-profile", "old profile");
    const backup = parseBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        platformVersion: "x",
        savedAt: "",
        stores: { "vtes-decks": "n".repeat(10), "vtes-profile": "n".repeat(10), "vtes-saves": "n".repeat(10) },
      }),
    );
    // The old 20 characters fit; the new 30 do not, on the third write.
    store.quota = 25;
    expect(() => restoreBackup(store, backup)).toThrow(/no room/i);
    store.quota = Infinity;
    expect(store.getItem("vtes-decks")).toBe("old decks");
    expect(store.getItem("vtes-profile")).toBe("old profile");
    expect(store.getItem("vtes-saves")).toBeNull();
  });
});

describe("reading a backup file", () => {
  const good = (over: Record<string, unknown> = {}): string =>
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      platformVersion: "0.11.75",
      savedAt: "2026-11-28T14:05:00.000Z",
      stores: { "vtes-decks": "[]" },
      ...over,
    });

  it("accepts a good one", () => {
    expect(parseBackup(good()).stores).toEqual({ "vtes-decks": "[]" });
  });

  it("refuses what is not JSON", () => {
    expect(() => parseBackup("not json")).toThrow(/not a VTES backup/);
  });

  it("says so when it is a SAVED GAME", () => {
    const decks = (playtestDecks as unknown as { decks: DeckDef[] }).decks;
    const save = toSave({ decks, seed: 1, maxTurns: 10 }, []);
    expect(() => parseBackup(JSON.stringify(save))).toThrow(/saved game, not a backup/);
  });

  it("refuses another format, and a newer version", () => {
    expect(() => parseBackup(good({ format: "something-else" }))).toThrow(/not a VTES backup/);
    expect(() => parseBackup(good({ version: BACKUP_VERSION + 1 }))).toThrow(/newer version/);
  });

  it("refuses stores that are not VTES data", () => {
    expect(() => parseBackup(good({ stores: [] }))).toThrow(/damaged/);
    expect(() => parseBackup(good({ stores: { "other-app": "x" } }))).toThrow(/damaged/);
    expect(() => parseBackup(good({ stores: { "vtes-decks": [] } }))).toThrow(/damaged/);
  });

  it("describes what it holds before anything is replaced", () => {
    const text = good({
      stores: {
        "vtes-profile": JSON.stringify({ name: "Aaron" }),
        "vtes-decks": "[1,2,3]",
        "vtes-saves": "[1]",
        "vtes-results": "not json",
      },
    });
    const line = describeBackup(parseBackup(text));
    expect(line).toContain(`profile "Aaron"`);
    expect(line).toContain("3 decks");
    expect(line).toContain("1 saved game,");
    // An unreadable store reads as empty, never throws.
    expect(line).toContain("0 recorded results");
  });
});

describe("the autosave interval setting", () => {
  it("defaults to every 5 minutes, an offered choice", () => {
    expect(loadSettings().autosaveMinutes).toBe(5);
    expect(AUTOSAVE_CHOICES.some((c) => c.minutes === DEFAULT_SETTINGS.autosaveMinutes)).toBe(true);
    expect(AUTOSAVE_CHOICES[0]!.minutes).toBe(0);
  });

  it("keeps an offered value and refuses one nobody could have chosen", () => {
    store.setItem("vtes-ui-settings", JSON.stringify({ autosaveMinutes: 30 }));
    expect(loadSettings().autosaveMinutes).toBe(30);
    store.setItem("vtes-ui-settings", JSON.stringify({ autosaveMinutes: 0 }));
    expect(loadSettings().autosaveMinutes).toBe(0);
    store.setItem("vtes-ui-settings", JSON.stringify({ autosaveMinutes: 0.001 }));
    expect(loadSettings().autosaveMinutes).toBe(5);
    store.setItem("vtes-ui-settings", JSON.stringify({ autosaveMinutes: "30" }));
    expect(loadSettings().autosaveMinutes).toBe(5);
  });
});
