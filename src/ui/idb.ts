/**
 * The one IndexedDB key-value helper.
 *
 * File and folder HANDLES cannot go in localStorage (they are not
 * strings), so the two things that remember one — the card-image folder
 * (`localcards.ts`) and the autosave file (`backupfile.ts`) — keep it
 * here. One database per use, one object store each, so neither can see
 * or clear the other's.
 *
 * EVERY FAILURE IS SWALLOWED: remembering a handle is a convenience,
 * never a requirement. A private window, blocked site data or a missing
 * IndexedDB reads as "nothing remembered".
 */

export interface KeyVal {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export function keyval(db: string, objectStore: string): KeyVal {
  const run = (mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest): Promise<unknown> =>
    new Promise((resolve) => {
      if (typeof indexedDB === "undefined") return resolve(undefined);
      try {
        const open = indexedDB.open(db, 1);
        open.onupgradeneeded = () => open.result.createObjectStore(objectStore);
        open.onerror = () => resolve(undefined);
        open.onsuccess = () => {
          try {
            const req = act(open.result.transaction(objectStore, mode).objectStore(objectStore));
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(undefined);
          } catch {
            resolve(undefined);
          }
        };
      } catch {
        resolve(undefined);
      }
    });
  return {
    get: (key) => run("readonly", (s) => s.get(key)),
    put: async (key, value) => {
      await run("readwrite", (s) => s.put(value, key));
    },
    del: async (key) => {
      await run("readwrite", (s) => s.delete(key));
    },
  };
}
