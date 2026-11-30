// The import log (M2 decision 8): an append-only, versioned record of every import, kept in the browser beside the
// library and downloadable as JSON. Its purpose is analysis (which genres and formats the backlog really holds, how
// the list changes), not display. It is the owner's viewing data: never committed, never sent anywhere.
//
// The first entry holds the full list as the bookmarklet read it; each later entry holds only what was added,
// removed or changed, so `rebuildLoggedList` can give the full list as of any entry.
import type { ExportedVideo, ExportPayload } from "shared";
import type { ImportResult, ImportSummary, ImportVia, VideoChange } from "./import";
import { isRecord, type KeyValueStore, type Loaded, loadStored } from "./storage";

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

/**
 * The first entry, and any entry that does not follow the import the stored list came from (the list or the log was
 * forgotten, or an entry was not saved): the whole list as the bookmarklet read it.
 */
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
 * A new log with one entry added for this import; the input log is not changed. The entry is "changes", built from
 * `result.added`, `result.removed` and `result.changed`, only when the log's last entry is the import that the stored
 * list came from: its `importedAt` equals `result.previousImportedAt`. Then applying it to the list as of that entry
 * gives exactly the payload's videos. In every other case the entry is "full" (the payload's videos as read): the log
 * is empty, there was no stored list (`result.first`), or the last entry is not the stored list's import (the log was
 * cleared or an entry was not saved while the library was). So no caller has to check that the log and the library
 * are in step; a mismatch costs a full entry, never a wrong rebuild.
 */
export function appendImportLogEntry(
  log: ImportLog,
  payload: ExportPayload,
  result: ImportResult,
  via: ImportVia,
): ImportLog {
  const base: ImportLogEntryBase = {
    importedAt: result.importedAt,
    bookmarkletVersion: payload.bookmarkletVersion,
    pagePath: payload.pagePath,
    scrapeMs: payload.scrapeMs,
    hiddenUnavailableCount: payload.hiddenUnavailableCount,
    via,
    summary: { ...result.summary },
  };
  if (payload.headerCount !== undefined) base.headerCount = payload.headerCount;

  let entry: ImportLogEntry;
  const last = log.entries[log.entries.length - 1];
  if (!last || result.first || last.importedAt !== result.previousImportedAt) {
    entry = { ...base, kind: "full", videos: payload.videos.map((row) => ({ ...row })) };
  } else {
    // New videos are logged as the bookmarklet read them (an explicit `unavailable`), not as the library keeps them.
    const addedIds = new Set(result.added.map((video) => video.id));
    entry = {
      ...base,
      kind: "changes",
      added: payload.videos.filter((row) => addedIds.has(row.id)).map((row) => ({ ...row })),
      removed: result.removed.map((video) => video.id),
      changed: result.changed.map(toLoggedChange),
    };
  }
  return { ...log, entries: [...log.entries, entry] };
}

/**
 * A video's `unavailable` flag is stored only when true, but a logged video holds the flag as the bookmarklet read
 * it, so "no longer unavailable" is logged as `unavailable: false`, not as a cleared field.
 */
function toLoggedChange(change: VideoChange): LoggedChange {
  const set: LoggedChange["set"] = { ...change.set };
  const cleared: LoggedField[] = change.cleared.filter((field) => field !== "unavailable");
  if (cleared.length < change.cleared.length) set.unavailable = false;
  return { id: change.id, set, cleared };
}

/**
 * The full list as of entry `index` (from 0, after that entry is applied), in list order: start from the latest
 * "full" entry at or before `index` and apply each "changes" entry after it in turn (remove, then add, then set and
 * clear fields, then order by position). Throws a RangeError when `index` is not an entry of the log. The proof
 * that the log loses nothing: for every import, this equals the payload's videos.
 */
export function rebuildLoggedList(log: ImportLog, index: number): LoggedVideo[] {
  if (!Number.isInteger(index) || index < 0 || index >= log.entries.length) {
    throw new RangeError(`Import log entry ${index} does not exist (the log has ${log.entries.length}).`);
  }
  let start = index;
  while (start > 0 && log.entries[start]?.kind !== "full") start -= 1;

  // A log that does not begin with a "full" entry (hand-edited) is rebuilt from an empty list.
  let list: LoggedVideo[] = [];
  for (let i = start; i <= index; i += 1) {
    const entry = log.entries[i];
    if (entry?.kind === "full") list = entry.videos.map((video) => ({ ...video }));
    else if (entry) list = applyChanges(list, entry);
  }
  return list;
}

function applyChanges(list: LoggedVideo[], entry: ChangesLogEntry): LoggedVideo[] {
  const gone = new Set(entry.removed);
  const changes = new Map(entry.changed.map((change) => [change.id, change]));
  const next = [...list.filter((video) => !gone.has(video.id)), ...entry.added.map((video) => ({ ...video }))];
  return next
    .map((video) => {
      const change = changes.get(video.id);
      if (!change) return video;
      const changedVideo: Partial<LoggedVideo> = { ...video, ...change.set };
      for (const field of change.cleared) delete changedVideo[field];
      return changedVideo as LoggedVideo;
    })
    .sort((a, b) => a.position - b.position);
}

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

/**
 * The log as a file to download: `text` is the whole `ImportLog` as JSON indented by two spaces, and `fileName` is
 * "watch-later-import-log-YYYY-MM-DD.json" with the UTC date of `now` (an ISO timestamp).
 */
export function serialiseImportLog(log: ImportLog, now: string): { fileName: string; text: string } {
  const time = Date.parse(now);
  const day = Number.isNaN(time) ? now.slice(0, 10) : new Date(time).toISOString().slice(0, 10);
  return { fileName: `watch-later-import-log-${day}.json`, text: JSON.stringify(log, null, 2) };
}
