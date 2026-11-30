// The import log (M2 decision 8): an append-only, versioned record of every import, kept in the browser beside the
// library and downloadable as JSON. Its purpose is analysis (which genres and formats the backlog really holds, how
// the list changes), not display. It is the owner's viewing data: never committed, never sent anywhere.
//
// The first entry holds the full list as the bookmarklet read it; each later entry holds only what was added,
// removed or changed, so `rebuildLoggedList` can give the full list as of any entry.
import type { ExportedVideo, ExportPayload } from "shared";
import type { ImportResult, ImportSummary, ImportVia } from "./import";
import type { KeyValueStore, Loaded } from "./storage";

/** The local-storage key the log is kept under. */
export const IMPORT_LOG_STORAGE_KEY = "wlo.importLog";

/**
 * The log's shape version. Raise it when an entry's shape changes in a way an older reader would misread. Adding
 * an optional field (as M3 fills the ones already declared on `LoggedVideo`) needs no raise.
 */
export const IMPORT_LOG_VERSION = 1;

/**
 * One video as the log records it: everything the bookmarklet read, and room for what the Worker adds from M3 on.
 * The M3 fields are absent in M2. Genre, format and energy are plain strings, not the current fixed lists, so old
 * entries stay readable after those lists change.
 */
export interface LoggedVideo extends ExportedVideo {
  /** When the video was published on YouTube (M3). */
  uploadedAt?: string;
  /** YouTube's own category id, e.g. "27" (M3). */
  categoryId?: string;
  /** The uploader's tags (M3). */
  tags?: string[];
  /** YouTube's topic categories, as the URLs it gives (M3). */
  topicCategories?: string[];
  /** The video's language as YouTube reports it, e.g. "en" (M3). */
  language?: string;
  /** View count at the time it was fetched (M3). */
  viewCount?: number;
  /** What Gemini assigned (M3). */
  genre?: string;
  format?: string;
  energy?: string;
  summary?: string;
}

/** A field of `LoggedVideo` other than the id. */
export type LoggedField = Exclude<keyof LoggedVideo, "id">;

/** A video on the list before and after an import, with what changed. */
export interface LoggedChange {
  id: string;
  /** The new value of each field that changed to a value. */
  set: Partial<Omit<LoggedVideo, "id">>;
  /** Each field that was there before and is absent now. */
  cleared: LoggedField[];
}

/** What every entry says about its import. */
interface ImportLogEntryBase {
  /** When the app received the list (the merge's `importedAt`). */
  importedAt: string;
  /** From the payload. */
  bookmarkletVersion: string;
  pagePath: string;
  scrapeMs: number;
  headerCount?: number;
  hiddenUnavailableCount: number;
  via: ImportVia;
  /** Found, added, removed, updated and unavailable, as the import summary showed them. */
  summary: ImportSummary;
}

/** The first entry, and any entry after the list or the log was forgotten: the whole list as the bookmarklet read it. */
export interface FullLogEntry extends ImportLogEntryBase {
  kind: "full";
  /** In list order. */
  videos: LoggedVideo[];
}

/** Every other entry: only what this import changed against the one before. */
export interface ChangesLogEntry extends ImportLogEntryBase {
  kind: "changes";
  /** New to the list (including any back from the archive), as read, in list order. */
  added: LoggedVideo[];
  /** Ids of the videos that left the list. */
  removed: string[];
  /** Videos on both lists with any field changed, position included. */
  changed: LoggedChange[];
}

export type ImportLogEntry = FullLogEntry | ChangesLogEntry;

/** The whole log, as stored and as downloaded. */
export interface ImportLog {
  version: typeof IMPORT_LOG_VERSION;
  /** Oldest first. Only ever appended to; cleared as a whole. */
  entries: ImportLogEntry[];
}

/** A log with no entries, for when nothing is stored yet. */
export function emptyImportLog(): ImportLog {
  return { version: IMPORT_LOG_VERSION, entries: [] };
}

/**
 * A new log with one entry added for this import; the input log is not changed. The entry is "full" (the
 * payload's videos as read) when the log has no entries or `result.first` is true (there was no stored list to
 * compare with); otherwise it is "changes", built from `result.added`, `result.removed` and `result.changed`, so
 * that applying it to the list as of the previous entry gives exactly the payload's videos.
 */
export function appendImportLogEntry(
  _log: ImportLog,
  _payload: ExportPayload,
  _result: ImportResult,
  _via: ImportVia,
): ImportLog {
  // M2-2: implement, with tests in importLog.test.ts.
  throw new Error("not implemented");
}

/**
 * The full list as of entry `index` (from 0, after that entry is applied), in list order: start from the latest
 * "full" entry at or before `index` and apply each "changes" entry after it in turn (remove, then add, then set and
 * clear fields, then order by position). Throws a RangeError when `index` is not an entry of the log. The proof
 * that the log loses nothing: for every import, this equals the payload's videos.
 */
export function rebuildLoggedList(_log: ImportLog, _index: number): LoggedVideo[] {
  // M2-2: implement.
  throw new Error("not implemented");
}

/**
 * Reads the stored log, with the same rules as `loadLibrary`: "empty" when nothing is stored, "unreadable" (left in
 * place) when it is not JSON, not an `ImportLog`, or has a newer `version`. Never throws.
 */
export function loadImportLog(_store: KeyValueStore): Loaded<ImportLog> {
  // M2-2: implement.
  throw new Error("not implemented");
}

/** Writes the log under `IMPORT_LOG_STORAGE_KEY`, replacing what was there. Throws what the store throws. */
export function saveImportLog(_store: KeyValueStore, _log: ImportLog): void {
  // M2-2: implement.
  throw new Error("not implemented");
}

/** Removes the stored log. Only on the user's explicit request; forgetting the list does not clear the log. */
export function clearImportLog(_store: KeyValueStore): void {
  // M2-2: implement.
  throw new Error("not implemented");
}

/**
 * The log as a file to download: `text` is the whole `ImportLog` as JSON indented by two spaces, and `fileName` is
 * "watch-later-import-log-YYYY-MM-DD.json" with the UTC date of `now` (an ISO timestamp).
 */
export function serialiseImportLog(_log: ImportLog, _now: string): { fileName: string; text: string } {
  // M2-2: implement.
  throw new Error("not implemented");
}
