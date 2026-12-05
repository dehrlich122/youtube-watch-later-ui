// The import log as the browser keeps it (M2 decision 8): stored beside the library, read and written through a
// `KeyValueStore`. What an entry is, building one and rebuilding the list from them are pure and live in shared
// (importLog.ts there), so the Worker builds the same entries when it keeps the log (M3). It is the owner's viewing
// data: never committed, never sent anywhere.
import { IMPORT_LOG_VERSION, type ImportLog } from "shared";
import { isRecord, type KeyValueStore, type Loaded, loadStored } from "./storage";

// The download button (components/ImportStored.tsx) reaches these through this module.
export { type ImportLog, serialiseImportLog } from "shared";

/** The local-storage key the log is kept under. */
export const IMPORT_LOG_STORAGE_KEY = "wlo.importLog";

/**
 * Reads the stored log, with the same rules as `loadLibrary`: "empty" when nothing is stored, "unreadable" (left in
 * place) when it is not JSON, not an `ImportLog`, or has a newer `version`. Never throws.
 */
export function loadImportLog(store: KeyValueStore): Loaded<ImportLog> {
  return loadStored(store, IMPORT_LOG_STORAGE_KEY, "import log", IMPORT_LOG_VERSION, "version", (parsed) =>
    isImportLog(parsed) ? parsed : null,
  );
}

/** Writes the log under `IMPORT_LOG_STORAGE_KEY`, replacing what was there. Throws what the store throws. */
export function saveImportLog(store: KeyValueStore, log: ImportLog): void {
  store.setItem(IMPORT_LOG_STORAGE_KEY, JSON.stringify(log));
}

/** Removes the stored log. Only on the user's explicit request; forgetting the list does not clear the log. */
export function clearImportLog(store: KeyValueStore): void {
  store.removeItem(IMPORT_LOG_STORAGE_KEY);
}

/** An `ImportLog` of a version this app reads, with entries that `rebuildLoggedList` can apply without failing. */
function isImportLog(value: unknown): value is ImportLog {
  return (
    isRecord(value) &&
    Number.isInteger(value.version) &&
    (value.version as number) >= 1 &&
    Array.isArray(value.entries) &&
    value.entries.every(isImportLogEntry)
  );
}

function isImportLogEntry(entry: unknown): boolean {
  if (!isRecord(entry) || typeof entry.importedAt !== "string") return false;
  if (entry.kind === "full") return isLoggedVideos(entry.videos);
  return (
    entry.kind === "changes" &&
    isLoggedVideos(entry.added) &&
    Array.isArray(entry.removed) &&
    entry.removed.every((id) => typeof id === "string") &&
    Array.isArray(entry.changed) &&
    entry.changed.every(
      (change) =>
        isRecord(change) && typeof change.id === "string" && isRecord(change.set) && Array.isArray(change.cleared),
    )
  );
}

function isLoggedVideos(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((video) => isRecord(video) && typeof video.id === "string" && typeof video.position === "number")
  );
}
