// What happens when a list arrives, by the tab hand-off or the paste box: check it, merge it with what is stored, save
// it, log it. Pure apart from the store it is given; the page and `useLibrary` do the showing. Also reads the
// hand-off messages and words the summary.
import {
  type AppMessage,
  appendImportLogEntry,
  type BookmarkletMessage,
  emptyImportLog,
  HANDOFF_MESSAGES,
  type ImportLog,
  type ImportSummary,
  type ImportVia,
  type Library,
  mergeImport,
  validateExportPayload,
  YOUTUBE_ORIGIN,
} from "shared";
import { loadImportLog, saveImportLog } from "./importLog";
import { type KeyValueStore, loadLibrary, saveLibrary } from "./storage";

/** Why a list was not imported: it is not JSON, the checker refused it, or the browser would not save it. */
type RefusedKind = "not-json" | "invalid" | "not-saved";

export type ReceiveOutcome =
  | {
      ok: true;
      /** The library that was saved and is now the list. */
      library: Library;
      /** The import log with this import in it; what the log holds in the store when `logSaved`. */
      log: ImportLog;
      /** False when the library saved and the log did not: the import happened, the log misses it. */
      logSaved: boolean;
      /** True when the log was not saved because the stored one could not be read; it is left exactly as it was. */
      logUnreadable: boolean;
      /** True for the first import of a list (nothing was stored before). */
      first: boolean;
      summary: ImportSummary;
    }
  | { ok: false; kind: RefusedKind; reasons: string[] };

/** Validates, merges, saves and logs one list. Nothing is stored unless the library saved. Never throws. */
export function receiveImport(value: unknown, via: ImportVia, store: KeyValueStore, now: string): ReceiveOutcome {
  const check = validateExportPayload(value);
  if (!check.ok) return { ok: false, kind: "invalid", reasons: check.reasons };

  // An unreadable stored list is replaced by this import, as `loadLibrary` promises.
  const stored = loadLibrary(store);
  const result = mergeImport(stored.status === "ok" ? stored.value : null, check.payload, now);
  try {
    saveLibrary(store, result.library);
  } catch {
    return {
      ok: false,
      kind: "not-saved",
      reasons: ["The browser would not save the list (its storage is full or switched off), so nothing was changed."],
    };
  }

  // A log that is there but cannot be read is not replaced by one entry: it stays as it is until the user decides.
  const loaded = loadImportLog(store);
  if (loaded.status === "unreadable") {
    return { ok: true, library: result.library, log: emptyImportLog(), logSaved: false, logUnreadable: true, first: result.first, summary: result.summary };
  }
  const log = appendImportLogEntry(loaded.status === "ok" ? loaded.value : emptyImportLog(), check.payload, result, via);
  let logSaved = true;
  try {
    saveImportLog(store, log);
  } catch {
    logSaved = false;
  }
  return { ok: true, library: result.library, log, logSaved, logUnreadable: false, first: result.first, summary: result.summary };
}

/** The paste box: the text must be JSON, then it goes the same way as a list from the tab. */
export function receivePastedText(text: string, store: KeyValueStore, now: string): ReceiveOutcome {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {
      ok: false,
      kind: "not-json",
      reasons: ["That text is not a list from the bookmarklet. Paste exactly what it copied, with nothing added."],
    };
  }
  return receiveImport(value, "paste", store, now);
}

/** What to post back to the bookmarklet once its list has been dealt with. */
export function receivedMessage(outcome: { ok: true } | { ok: false; reasons: string[] }): AppMessage {
  return outcome.ok
    ? { type: HANDOFF_MESSAGES.received, accepted: true, reasons: [] }
    : { type: HANDOFF_MESSAGES.received, accepted: false, reasons: outcome.reasons };
}

/**
 * The bookmarklet's message, or null for anything else: a message from any origin but YouTube's, or of a shape the
 * hand-off does not have. A `list` message's payload is not checked here; `receiveImport` does that.
 */
export function readBookmarkletMessage(origin: string, data: unknown): BookmarkletMessage | null {
  if (origin !== YOUTUBE_ORIGIN || typeof data !== "object" || data === null) return null;
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case HANDOFF_MESSAGES.progress:
      if (typeof message.loaded !== "number" || (message.total !== undefined && typeof message.total !== "number")) return null;
      return message.total === undefined
        ? { type: HANDOFF_MESSAGES.progress, loaded: message.loaded }
        : { type: HANDOFF_MESSAGES.progress, loaded: message.loaded, total: message.total };
    case HANDOFF_MESSAGES.list:
      return "payload" in message ? (message as unknown as BookmarkletMessage) : null;
    case HANDOFF_MESSAGES.error:
      return typeof message.message === "string" ? { type: HANDOFF_MESSAGES.error, message: message.message } : null;
    default:
      return null;
  }
}

/** "1,204 videos", "1 video". */
function videoCount(count: number): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "video" : "videos"}`;
}

/** "1,204 videos" for the list as the page shows it: the videos that are private or deleted are not counted. */
export function shownVideoCount(library: Library): string {
  return videoCount(library.videos.filter((video) => !video.unavailable).length);
}

/** The import summary as sentences a person reads easily; a number that is zero is left out. */
export function describeImport(summary: ImportSummary, first: boolean): string[] {
  const lines: string[] = [];
  if (first) {
    lines.push(`Read ${videoCount(summary.found)} on Watch Later. Your list is ready.`);
  } else {
    lines.push(`Read ${videoCount(summary.found)} on Watch Later.`);
    if (summary.added > 0) lines.push(`${videoCount(summary.added)} added since your last import.`);
    if (summary.removed > 0) {
      const were = summary.removed === 1 ? "it was" : "they were";
      lines.push(`${videoCount(summary.removed)} no longer on Watch Later, so ${were} taken off your list.`);
    }
    if (summary.updated > 0) lines.push(`${videoCount(summary.updated)} had a title, channel or length that changed.`);
    if (summary.added + summary.removed + summary.updated === 0) lines.push("Nothing has changed since your last import.");
  }
  if (summary.unavailable > 0) {
    const [is, it] = summary.unavailable === 1 ? ["is", "it is"] : ["are", "they are"];
    lines.push(`${videoCount(summary.unavailable)} ${is} private or deleted, so ${it} not shown.`);
  }
  return lines;
}
