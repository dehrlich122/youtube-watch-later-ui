// Keeping the imported library in the browser (M2 decision 2 a): one key in local storage, behind a small interface
// so tests can use memory instead. The import log (importLog.ts) is kept the same way under its own key.
import type { Library } from "shared";

/**
 * The part of the Web Storage API this app uses. `window.localStorage` satisfies it as it is; tests use
 * `memoryStore()`. `setItem` may throw (the browser's quota is full, or storage is switched off); callers say so.
 */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The local-storage key the library is kept under. */
export const LIBRARY_STORAGE_KEY = "wlo.library";

/**
 * The shape version of what is stored under `LIBRARY_STORAGE_KEY`. Raise it when `Library` changes in a way an
 * older copy cannot be read as; `loadLibrary` then migrates older copies (M3 adds the first migration).
 */
export const LIBRARY_SCHEMA_VERSION = 1;

/** What is written under `LIBRARY_STORAGE_KEY`, as JSON. */
export interface StoredLibrary {
  schema: number;
  library: Library;
}

/**
 * The result of reading something stored: nothing there, the value, or something there that could not be read.
 * An unreadable value is left where it is (never deleted by a load), so nothing is lost before the user decides.
 */
export type Loaded<T> = { status: "empty" } | { status: "ok"; value: T } | { status: "unreadable"; reason: string };

/**
 * Reads the stored library. "empty" when nothing is stored (the app then shows the sample). "unreadable", with a
 * reason for the user, when the value is not JSON, is not a `StoredLibrary`, or has a `schema` newer than
 * `LIBRARY_SCHEMA_VERSION` (written by a newer version of the app); the app then shows the sample and says the
 * stored list could not be read, and the next import or forget replaces it. A copy with an older schema is migrated
 * on the way out. Never throws.
 */
export function loadLibrary(_store: KeyValueStore): Loaded<Library> {
  // M2-2: implement, with tests in storage.test.ts.
  throw new Error("not implemented");
}

/** Writes the library as a `StoredLibrary` with the current schema, replacing what was there. Throws what the store throws. */
export function saveLibrary(_store: KeyValueStore, _library: Library): void {
  // M2-2: implement.
  throw new Error("not implemented");
}

/**
 * Removes the stored library, so the app goes back to the sample (M2 decision 3 a: "Forget this list"). The import
 * log is kept; it has its own clear (`clearImportLog`).
 */
export function forgetLibrary(_store: KeyValueStore): void {
  // M2-2: implement.
  throw new Error("not implemented");
}

/** A `KeyValueStore` held in memory, empty to start with, for tests and for a browser with storage switched off. */
export function memoryStore(): KeyValueStore {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}
