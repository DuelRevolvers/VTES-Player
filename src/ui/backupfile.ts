/**
 * The browser half of backups (docs/backup-design.md §2): the pickers, the
 * remembered autosave file, its permission, writing, and the download.
 *
 * AUTOSAVE NEEDS THE FILE SYSTEM ACCESS API — `showSaveFilePicker`, which
 * is Chrome, Edge and Opera. It is the only way a page can write one file
 * in place, again and again, without a download each time. Elsewhere
 * `canAutosave()` is false and the Backup panel says so; download and load
 * work in every browser.
 *
 * The API is not in TypeScript's DOM types, so the few members used are
 * declared here structurally — the same treatment `localcards.ts` gives
 * the folder picker.
 */

import { AUTOSAVE_FILE_NAME } from "./backup.ts";
import { keyval } from "./idb.ts";

export interface BackupFile {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(o: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "readwrite" }): Promise<PermissionState>;
}

interface PickerTypes {
  types: Array<{ description: string; accept: Record<string, string[]> }>;
}
type SavePicker = (o: PickerTypes & { suggestedName: string }) => Promise<BackupFile>;
type OpenPicker = (o: PickerTypes & { multiple?: boolean }) => Promise<BackupFile[]>;

const TYPES: PickerTypes["types"] = [
  { description: "VTES backup", accept: { "application/json": [".json"] } },
];

function pickers(): { showSaveFilePicker?: SavePicker; showOpenFilePicker?: OpenPicker } {
  return typeof window === "undefined"
    ? {}
    : (window as unknown as { showSaveFilePicker?: SavePicker; showOpenFilePicker?: OpenPicker });
}

/** Whether this browser can keep one file up to date by itself. */
export function canAutosave(): boolean {
  return typeof pickers().showSaveFilePicker === "function";
}

/** The player closing a picker is an answer, not an error. */
function cancelled(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === "AbortError";
}

// Its own database, so clearing the card folder can never forget the
// autosave file or the other way round.
const fileStore = keyval("vtes-backup-file", "file");

/** The autosave file chosen on an earlier visit, if the browser kept it. */
export async function rememberedFile(): Promise<BackupFile | null> {
  return ((await fileStore.get("file")) as BackupFile | undefined) ?? null;
}

export async function rememberFile(file: BackupFile | null): Promise<void> {
  await (file ? fileStore.put("file", file) : fileStore.del("file"));
}

/** Ask the player where autosave should write. Null when they cancel. */
export async function chooseAutosaveFile(): Promise<BackupFile | null> {
  const pick = pickers().showSaveFilePicker;
  if (!pick) return null;
  try {
    const file = await pick({ suggestedName: AUTOSAVE_FILE_NAME, types: TYPES });
    await rememberFile(file);
    return file;
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/**
 * Whether the page may write to `file` now. With `ask`, the browser is
 * asked — which it allows only inside a click, so `ask` is passed only
 * from a button's handler.
 */
export async function filePermission(file: BackupFile, ask: boolean): Promise<PermissionState> {
  try {
    const now = await file.queryPermission?.({ mode: "readwrite" });
    // No query method: the browser does not gate it, and a refused write
    // will say so.
    if (now === undefined) return "granted";
    if (now === "granted" || !ask) return now;
    return (await file.requestPermission?.({ mode: "readwrite" })) ?? "denied";
  } catch {
    return "denied";
  }
}

export async function writeBackupFile(file: BackupFile, text: string): Promise<void> {
  const out = await file.createWritable();
  await out.write(text);
  await out.close();
}

export async function readBackupFile(file: BackupFile): Promise<string> {
  return (await file.getFile()).text();
}

/**
 * Pick a backup to load: its text, and its handle where the browser gives
 * one (so the shell can keep autosaving to it, §3). Null on cancel.
 */
export async function openBackup(): Promise<{ text: string; file: BackupFile | null } | null> {
  const pick = pickers().showOpenFilePicker;
  if (pick) {
    try {
      const [file] = await pick({ types: TYPES, multiple: false });
      if (!file) return null;
      return { text: await readBackupFile(file), file };
    } catch (err) {
      if (cancelled(err)) return null;
      throw err;
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.addEventListener("cancel", () => resolve(null));
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then(
        (text) => resolve({ text, file: null }),
        () => resolve(null),
      );
    });
    input.click();
  });
}

/** Offer a backup as a download — works in every browser. */
export function downloadBackup(text: string, name: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
