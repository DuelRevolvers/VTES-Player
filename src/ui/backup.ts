/**
 * A backup of everything this browser holds (docs/backup-design.md).
 *
 * PURE: storage is a parameter, so the rules are tested with a stub and the
 * browser half (pickers, file handles, the download) lives in
 * `backupfile.ts`.
 *
 * A backup is EVERY `vtes-` key, by prefix — never a list of the stores. A
 * list is a second answer to "what does this platform keep", and the next
 * store somebody adds would be missing from every backup with nothing to
 * say so (§0). Values are the raw strings storage holds, so a backup is
 * lossless and needs no model of any store: each module's own loader
 * cleans what it reads, restored or not.
 */

import { PLATFORM_VERSION } from "../version.ts";
import { isSavedGame } from "./history.ts";

export const BACKUP_FORMAT = "vtes-platform-backup";
export const BACKUP_VERSION = 1;
/** Every key this platform writes starts with this. */
export const STORE_PREFIX = "vtes-";
/**
 * The store whose absence means nobody lives in this browser (§3). The
 * profile is the sentinel because it is the one store written only when
 * the player saves it — everything else is written as a side effect of
 * playing.
 */
export const PROFILE_KEY = "vtes-profile";

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  /** The build that wrote it, for a bug report — never checked. */
  platformVersion: string;
  /** ISO time. */
  savedAt: string;
  /** Storage key → the exact string storage held. */
  stores: Record<string, string>;
}

/** The part of `Storage` a backup uses: localStorage, or a test's stub. */
export interface KeyStore {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Every key this platform owns in `store`, sorted. Never throws. */
export function platformKeys(store: KeyStore): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k !== null && k.startsWith(STORE_PREFIX)) keys.push(k);
    }
  } catch {
    // Site data blocked: there is nothing to back up.
  }
  return keys.sort();
}

/** Whether anyone has made a profile in this browser. Never throws. */
export function hasProfile(store: KeyStore): boolean {
  try {
    return store.getItem(PROFILE_KEY) !== null;
  } catch {
    return false;
  }
}

function collectStores(store: KeyStore): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of platformKeys(store)) {
    const v = store.getItem(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

export function makeBackup(store: KeyStore, now: Date = new Date()): Backup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    platformVersion: PLATFORM_VERSION,
    savedAt: now.toISOString(),
    stores: collectStores(store),
  };
}

/**
 * What a backup's stores ARE, for "has anything changed since the last
 * write". `savedAt` is left out on purpose — it differs every time, and
 * autosave would rewrite an unchanged file every tick. Keys arrive sorted
 * from `platformKeys`, so equal stores stringify equally.
 */
export function storesSignature(backup: Backup): string {
  return JSON.stringify(backup.stores);
}

export function backupText(backup: Backup): string {
  return JSON.stringify(backup, null, 2);
}

/** The name a downloaded backup is given: dated, so they sort. */
export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `vtes-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}.json`;
}

/** The name autosave suggests for its one file. */
export const AUTOSAVE_FILE_NAME = "vtes-backup.json";

/**
 * Read a backup back from a file's text, or throw a sentence the player
 * can act on. A backup is UNTRUSTED INPUT — it is whatever somebody chose
 * in a picker — so every way it can be wrong is an ordinary outcome.
 */
export function parseBackup(text: string): Backup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That file is not a VTES backup.");
  }
  // The likeliest wrong file: they look alike in a Downloads folder.
  if (isSavedGame(parsed)) {
    throw new Error(
      "That file is a saved game, not a backup. Load it from Settings → Profile → Saved games.",
    );
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("That file is not a VTES backup.");
  }
  const b = parsed as Partial<Backup>;
  if (b.format !== BACKUP_FORMAT) throw new Error("That file is not a VTES backup.");
  if (typeof b.version !== "number" || b.version > BACKUP_VERSION) {
    throw new Error(
      "That backup was made by a newer version of the platform. Update this one, then load it.",
    );
  }
  const stores = b.stores;
  if (typeof stores !== "object" || stores === null || Array.isArray(stores)) {
    throw new Error("That backup is damaged: it has no stores in it.");
  }
  for (const [k, v] of Object.entries(stores)) {
    // A key outside the prefix would be written into somebody else's part
    // of the origin's storage; a non-string cannot be stored at all.
    if (!k.startsWith(STORE_PREFIX) || typeof v !== "string") {
      throw new Error("That backup is damaged: it holds something that is not VTES data.");
    }
  }
  return {
    format: BACKUP_FORMAT,
    version: b.version,
    platformVersion: typeof b.platformVersion === "string" ? b.platformVersion : "unknown",
    savedAt: typeof b.savedAt === "string" ? b.savedAt : "",
    stores: { ...(stores as Record<string, string>) },
  };
}

/** How many entries a list store holds — 0 for a missing or damaged one. */
function listLength(raw: string | undefined): number {
  if (!raw) return 0;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.length : 0;
  } catch {
    return 0;
  }
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * One line saying what a backup holds, for the confirm before it replaces
 * anything — so the player can tell they picked the right file.
 *
 * DISPLAY ONLY, and deliberately shallow: it counts list stores and reads
 * a profile's name, and a store it cannot read counts as empty. The real
 * reading is done by each module's loader after the restore.
 */
export function describeBackup(backup: Backup): string {
  const s = backup.stores;
  let who = "no profile";
  try {
    const p: unknown = s[PROFILE_KEY] ? JSON.parse(s[PROFILE_KEY]) : null;
    const name = (p as { name?: unknown } | null)?.name;
    if (typeof name === "string" && name.trim()) who = `profile "${name.trim()}"`;
  } catch {
    // An unreadable profile reads as none.
  }
  const when = Date.parse(backup.savedAt);
  const date = Number.isFinite(when) ? new Date(when).toLocaleString() : "an unknown date";
  return (
    `Backup from ${date} (platform ${backup.platformVersion}): ${who}, ` +
    `${plural(listLength(s["vtes-decks"]), "deck", "decks")}, ` +
    `${plural(listLength(s["vtes-saves"]), "saved game", "saved games")}, ` +
    `${plural(listLength(s["vtes-results"]), "recorded result", "recorded results")}.`
  );
}

/**
 * Make `store` hold exactly what `backup` holds: every platform key not in
 * the backup is removed, every one in it is written.
 *
 * REPLACE, NOT MERGE (§1). And never half-done: if storage refuses part-way
 * (it is a few megabytes for the whole origin), what was there before is
 * put back and the error is thrown, so a failed restore leaves the browser
 * as it found it.
 */
export function restoreBackup(store: KeyStore, backup: Backup): void {
  const before = collectStores(store);
  const write = (stores: Record<string, string>): void => {
    for (const k of platformKeys(store)) store.removeItem(k);
    for (const [k, v] of Object.entries(stores)) store.setItem(k, v);
  };
  try {
    write(backup.stores);
  } catch {
    try {
      write(before);
    } catch {
      // Nothing more can be done; the error below says what happened.
    }
    throw new Error("This browser has no room for that backup. Nothing was changed.");
  }
}
