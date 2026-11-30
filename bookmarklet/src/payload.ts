import { EXPORT_PAYLOAD_VERSION, type ExportPayload } from "shared";
import { WATCH_LATER_PAGE_PATH } from "./page";
import type { ListReading } from "./readPage";

export interface PayloadInput {
  reading: ListReading;
  /** The bookmarklet's own version, e.g. "1" or "1-local". */
  version: string;
  /** Milliseconds (`Date.now()`) when the run began and when it finished reading. */
  startedAt: number;
  finishedAt: number;
}

/** Builds exactly what `ExportPayload` describes; an absent value is an absent property. */
export function buildPayload({ reading, version, startedAt, finishedAt }: PayloadInput): ExportPayload {
  const payload: ExportPayload = {
    version: EXPORT_PAYLOAD_VERSION,
    exportedAt: new Date(finishedAt).toISOString(),
    bookmarkletVersion: version,
    pagePath: WATCH_LATER_PAGE_PATH,
    scrapeMs: Math.max(0, Math.round(finishedAt - startedAt)),
    // YouTube's header counts unavailable videos that have no row (it hides them by default).
    hiddenUnavailableCount:
      reading.headerCount === undefined ? 0 : Math.max(0, reading.headerCount - reading.rowCount),
    videos: reading.videos,
  };
  if (reading.headerCount !== undefined) payload.headerCount = reading.headerCount;
  return payload;
}
