// Bringing a list from the bookmarklet into the stored library: merge, archive, and say what changed. Pure, and
// shared so the browser and the Worker run the same merge (docs/M3/M3.md): the caller validates the payload first
// (`validateExportPayload`), then saves the result and logs it (`appendImportLogEntry`, importLog.ts).
import type { ExportedVideo, ExportPayload } from "./export";
import type { Library, Video } from "./video";

/** How an import arrived: the tab hand-off (`postMessage`) or the paste box (the clipboard fallback). */
export type ImportVia = "tab" | "paste";

/** The numbers the import summary shows, and the import log records. */
export interface ImportSummary {
  /** Rows the bookmarklet read: `payload.videos.length`. */
  found: number;
  /** Videos on the list that were not on the stored list before, including any that came back from the archive. */
  added: number;
  /** Videos on the stored list that are no longer on Watch Later; they moved to the archive. */
  removed: number;
  /**
   * Videos on both lists whose title, channel name, channel id, length or unavailable flag changed. A change of
   * position alone is not counted (every addition or removal moves the videos after it), though it is still applied
   * and logged.
   */
  updated: number;
  /** Rows flagged unavailable plus `payload.hiddenUnavailableCount`. */
  unavailable: number;
}

/** The fields an import can change on a video that was already on the list. */
export const IMPORTED_FIELDS = ["title", "channelName", "channelId", "lengthSeconds", "position", "unavailable"] as const;
export type ImportedField = (typeof IMPORTED_FIELDS)[number];

/** One video that was on the list before and after, with what the import changed on it. */
export interface VideoChange {
  id: string;
  /** The new value of each field in `IMPORTED_FIELDS` that changed to a value. */
  set: Partial<Pick<Video, ImportedField>>;
  /** Each field in `IMPORTED_FIELDS` that was there before and is absent now (e.g. the channel went). */
  cleared: ImportedField[];
}

/** What `mergeImport` gives back. */
export interface ImportResult {
  /** The library to save and show. */
  library: Library;
  summary: ImportSummary;
  /** The import's time, as passed in: every new video's `firstSeenAt`, and the import log entry's time. */
  importedAt: string;
  /**
   * The stored library's `lastImportedAt`, i.e. the `importedAt` of the import the stored list came from. Absent when
   * there was no stored list, or it had never been imported. The import log uses it to tell whether the last log
   * entry is the list this import compared against (see `appendImportLogEntry`).
   */
  previousImportedAt?: string;
  /** True when there was no stored list to merge with: everything was added, and the log entry holds the full list. */
  first: boolean;
  /** The videos added (as they are in the new library), in list order. */
  added: Video[];
  /** The videos removed (as they were in the stored library), in their old list order. */
  removed: Video[];
  /** The videos on both lists with any field in `IMPORTED_FIELDS` changed, position included, in list order. */
  changed: VideoChange[];
}

/**
 * Merges a validated payload with the stored library (null when nothing is stored; the sample is never passed in).
 *
 * - A video new to the list is added with `firstSeenAt` = `importedAt`, `watched` and `hidden` false, and the
 *   title, channel name, channel id, length, position and unavailable flag from the payload (absent in the payload
 *   means absent on the video; `unavailable` is set only when true).
 * - A video already on the list keeps its `firstSeenAt`, `watched`, `hidden` and every classified field, and takes
 *   the payload's title, channel name, channel id, length, position and unavailable flag (a field the payload
 *   lacks is removed from the video).
 * - A video on the stored list but not in the payload moves to the archive, unchanged.
 * - A video in the archive that is in the payload again leaves the archive and comes back with its original
 *   `firstSeenAt`, `watched`, `hidden` and classified fields, taking the payload's fields as above. It counts as
 *   added.
 *
 * The new library's `videos` are in payload order; its `archive` holds the old archive less the videos that came
 * back, then the videos just removed; `updatedAt` and `lastImportedAt` are `importedAt`. Neither input is changed.
 *
 * The archive never holds an id twice and never holds an id that is on the new list. A stored value edited by hand
 * can hold an id in both `videos` and `archive` (or twice in `archive`); then one copy is kept, the one from
 * `videos` (the first one in `archive`, for a repeat there), with each classified field it lacks (`uploadedAt`,
 * `genre`, `subTopics`, `format`, `energy`, `summary`, `viewCount`) taken from the archived copy. That holds whether
 * the video leaves the list (the filled copy goes to the archive) or stays (the filled copy is the one on the list).
 */
export function mergeImport(stored: Library | null, payload: ExportPayload, importedAt: string): ImportResult {
  const before = stored?.videos ?? [];
  const oldArchive = withoutRepeats(stored?.archive ?? []);
  const storedById = new Map(before.map((video) => [video.id, video]));
  const archivedById = new Map(oldArchive.map((video) => [video.id, video]));
  const payloadIds = new Set(payload.videos.map((row) => row.id));

  const videos: Video[] = [];
  const added: Video[] = [];
  const changed: VideoChange[] = [];
  let updated = 0;
  for (const row of payload.videos) {
    const onList = storedById.get(row.id);
    const archivedCopy = archivedById.get(row.id);
    const video = takeRow(onList ? withClassified(onList, archivedCopy) : archivedCopy, row, importedAt);
    videos.push(video);
    if (!onList) {
      added.push(video);
      continue;
    }
    const change = diffVideo(onList, video);
    if (!change) continue;
    changed.push(change);
    // Position moves whenever anything before the video is added or removed; it is not an update to the video.
    if (Object.keys(change.set).some((field) => field !== "position") || change.cleared.some((field) => field !== "position")) {
      updated += 1;
    }
  }

  const removed = before.filter((video) => !payloadIds.has(video.id));
  const archive = withoutRepeats([
    ...oldArchive.filter((video) => !payloadIds.has(video.id) && !storedById.has(video.id)),
    ...removed.map((video) => withClassified(video, archivedById.get(video.id))),
  ]);
  const result: ImportResult = {
    library: { ...stored, videos, updatedAt: importedAt, archive, lastImportedAt: importedAt },
    summary: {
      found: payload.videos.length,
      added: added.length,
      removed: removed.length,
      updated,
      unavailable: payload.videos.filter((row) => row.unavailable).length + payload.hiddenUnavailableCount,
    },
    importedAt,
    first: stored === null,
    added,
    removed,
    changed,
  };
  if (stored?.lastImportedAt !== undefined) result.previousImportedAt = stored.lastImportedAt;
  return result;
}

/** The fields the Worker fills in (M3): what an import never touches, so a copy that lacks one can borrow it. */
const CLASSIFIED_FIELDS = ["uploadedAt", "genre", "subTopics", "format", "energy", "summary", "viewCount"] as const;

/** The video as it is, with each classified field it lacks taken from `archived` (another copy of it), if any. */
function withClassified(video: Video, archived: Video | undefined): Video {
  if (!archived) return video;
  const filled: Video = { ...video };
  for (const field of CLASSIFIED_FIELDS) {
    if (filled[field] === undefined && archived[field] !== undefined) Object.assign(filled, { [field]: archived[field] });
  }
  return filled;
}

/** The videos with each id once, the first copy kept. */
function withoutRepeats(videos: Video[]): Video[] {
  const seen = new Set<string>();
  return videos.filter((video) => {
    if (seen.has(video.id)) return false;
    seen.add(video.id);
    return true;
  });
}

/** A new video, or the one already known (from the list or the archive) with the payload's fields taken over it. */
function takeRow(existing: Video | undefined, row: ExportedVideo, importedAt: string): Video {
  const video: Video = {
    ...existing,
    id: row.id,
    title: row.title,
    position: row.position,
    firstSeenAt: existing?.firstSeenAt ?? importedAt,
    watched: existing?.watched ?? false,
    hidden: existing?.hidden ?? false,
  };
  delete video.channelName;
  delete video.channelId;
  delete video.lengthSeconds;
  delete video.unavailable;
  if (row.channelName !== undefined) video.channelName = row.channelName;
  if (row.channelId !== undefined) video.channelId = row.channelId;
  if (row.lengthSeconds !== undefined) video.lengthSeconds = row.lengthSeconds;
  if (row.unavailable) video.unavailable = true;
  return video;
}

/** What changed in the imported fields between a video as it was stored and as it is now; null when nothing did. */
function diffVideo(was: Video, now: Video): VideoChange | null {
  const set: Record<string, unknown> = {};
  const cleared: ImportedField[] = [];
  for (const field of IMPORTED_FIELDS) {
    const from = fieldValue(was, field);
    const to = fieldValue(now, field);
    if (from === to) continue;
    if (to === undefined) cleared.push(field);
    else set[field] = to;
  }
  if (cleared.length === 0 && Object.keys(set).length === 0) return null;
  return { id: now.id, set: set as VideoChange["set"], cleared };
}

/** The field's value, with "not unavailable" (absent or false) read the same, as an import writes it. */
function fieldValue(video: Video, field: ImportedField): unknown {
  return field === "unavailable" ? (video.unavailable === true ? true : undefined) : video[field];
}
