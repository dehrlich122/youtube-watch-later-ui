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
export function loadLibrary(store: KeyValueStore): Loaded<Library> {
  return loadStored(store, LIBRARY_STORAGE_KEY, "saved list", LIBRARY_SCHEMA_VERSION, "schema", (parsed) =>
    isStoredLibrary(parsed) ? parsed.library : null,
  );
}

/** Writes the library as a `StoredLibrary` with the current schema, replacing what was there. Throws what the store throws. */
export function saveLibrary(store: KeyValueStore, library: Library): void {
  const stored: StoredLibrary = { schema: LIBRARY_SCHEMA_VERSION, library };
  store.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(stored));
}

/**
 * Removes the stored library, so the app goes back to the sample (M2 decision 3 a: "Forget this list"). The import
 * log is kept; it has its own clear (`clearImportLog`).
 */
export function forgetLibrary(store: KeyValueStore): void {
  store.removeItem(LIBRARY_STORAGE_KEY);
}

/**
 * Reads one stored value for `loadLibrary` and `loadImportLog`: "empty" when nothing is there, "unreadable" (with a
 * reason that names `what`) when it is not JSON, when `read` finds the wrong shape (returns null), or when its
 * version number (the property `versionKey`) is newer than `currentVersion`. Never throws, and never changes the store.
 */
export function loadStored<T>(
  store: KeyValueStore,
  key: string,
  what: string,
  currentVersion: number,
  versionKey: string,
  read: (parsed: unknown) => T | null,
): Loaded<T> {
  let text: string | null;
  try {
    text = store.getItem(key);
  } catch {
    return { status: "unreadable", reason: `The browser would not let the ${what} be read (storage is switched off or blocked).` };
  }
  if (text === null) return { status: "empty" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: "unreadable", reason: `The ${what} is not valid JSON, so it could not be read.` };
  }
  const version = isRecord(parsed) ? parsed[versionKey] : undefined;
  if (typeof version === "number" && version > currentVersion) {
    return {
      status: "unreadable",
      reason: `The ${what} was written by a newer version of this app (${versionKey} ${version}; this version reads up to ${currentVersion}).`,
    };
  }
  const value = read(parsed);
  if (value === null) {
    return { status: "unreadable", reason: `The ${what} is not in a shape this app recognises, so it could not be read.` };
  }
  return { status: "ok", value };
}

/** Whether the value is a plain object (not null, not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A `StoredLibrary` of a schema this version reads, with a list whose videos have at least the fields every view needs. */
export function isStoredLibrary(value: unknown): value is StoredLibrary {
  if (!isRecord(value) || !Number.isInteger(value.schema) || (value.schema as number) < 1) return false;
  const library = value.library;
  if (!isRecord(library) || typeof library.updatedAt !== "string") return false;
  if (library.lastImportedAt !== undefined && typeof library.lastImportedAt !== "string") return false;
  // Older schemas would be migrated here (M3 adds the first one); schema 1 is the oldest there is.
  return isVideoList(library.videos) && (library.archive === undefined || isVideoList(library.archive));
}

function isVideoList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (video) =>
        isRecord(video) &&
        typeof video.id === "string" &&
        typeof video.title === "string" &&
        typeof video.firstSeenAt === "string" &&
        typeof video.watched === "boolean" &&
        typeof video.hidden === "boolean",
    )
  );
}

/** `window.localStorage`; a store that refuses everything when the browser will not even give it out. */
export function browserStore(): KeyValueStore {
  try {
    return window.localStorage;
  } catch {
    const blocked = () => {
      throw new Error("storage is blocked");
    };
    return { getItem: blocked, setItem: blocked, removeItem: blocked };
  }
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
