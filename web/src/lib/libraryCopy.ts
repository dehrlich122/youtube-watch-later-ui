// The browser's copy of the signed-in account's list (M3): the list itself lives on the Worker, and this copy only lets
// the app open quickly and show something when the Worker cannot be reached. One key, for one account at a time: a
// copy that belongs to another email is never read. It is not the M2 list (`wlo.library`, which holds the browser-only
// list until M3-5b offers it as a download). Nothing here throws: a copy that cannot be read is no copy, and one that
// cannot be saved is only a slower start.
import type { Library } from "shared";
import { isRecord, isStoredLibrary, type KeyValueStore, loadStored } from "./storage";

/** The local-storage key the copy is kept under. */
export const COPY_STORAGE_KEY = "wlo.copy";

/** The shape version of `LibraryCopy`; a copy of a newer one is not read. */
const COPY_SCHEMA_VERSION = 1;

/** What is stored under `COPY_STORAGE_KEY`, as JSON. */
export interface LibraryCopy {
  schema: number;
  /** The account the copy belongs to (the session's email). */
  email: string;
  /** Absent when the account has never imported. */
  library?: Library;
  /** Videos on the list still without `enrichment`, as the Worker last said. 0 when `library` is absent. */
  awaitingEnrichment: number;
}

/** A copy of the current schema for `email`, with `library` left out when there is none. */
export function copyOf(email: string, library: Library | undefined, awaitingEnrichment: number): LibraryCopy {
  return library === undefined
    ? { schema: COPY_SCHEMA_VERSION, email, awaitingEnrichment }
    : { schema: COPY_SCHEMA_VERSION, email, library, awaitingEnrichment };
}

function sameAccount(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * The stored copy for `email`, or null: nothing stored, not JSON, not the right shape, of a newer schema, or another
 * account's. Never throws and never changes the store.
 */
export function loadLibraryCopy(store: KeyValueStore, email: string): LibraryCopy | null {
  const loaded = loadStored(store, COPY_STORAGE_KEY, "saved copy of the list", COPY_SCHEMA_VERSION, "schema", (parsed) => {
    if (!isRecord(parsed) || typeof parsed.email !== "string" || !sameAccount(parsed.email, email)) return null;
    const waiting = parsed.awaitingEnrichment;
    if (typeof waiting !== "number" || !Number.isInteger(waiting) || waiting < 0) return null;
    if (parsed.library === undefined) return copyOf(parsed.email, undefined, 0);
    if (!isStoredLibrary({ schema: COPY_SCHEMA_VERSION, library: parsed.library })) return null;
    return copyOf(parsed.email, parsed.library as Library, waiting);
  });
  return loaded.status === "ok" ? loaded.value : null;
}

/** Keeps the copy, replacing any before it. Never throws. */
export function saveLibraryCopy(store: KeyValueStore, copy: LibraryCopy): void {
  try {
    store.setItem(COPY_STORAGE_KEY, JSON.stringify(copy));
  } catch {
    // Storage is full or blocked: the next start is slower, nothing else changes.
  }
}

/** Removes the copy (signing out, or the Worker refusing the session). Never throws. */
export function clearLibraryCopy(store: KeyValueStore): void {
  try {
    store.removeItem(COPY_STORAGE_KEY);
  } catch {
    // Storage is blocked; the page has dropped the list from its state all the same.
  }
}
