// The words and messages around an arriving list: reads the bookmarklet's hand-off messages, answers them, and words
// the import summary. The merge and the storing are the Worker's.
import { type AppMessage, type BookmarkletMessage, HANDOFF_MESSAGES, type ImportSummary, type Library, YOUTUBE_ORIGIN } from "shared";

/** What to post back to the bookmarklet once its list has been dealt with. */
export function receivedMessage(outcome: { ok: true } | { ok: false; reasons: string[] }): AppMessage {
  return outcome.ok
    ? { type: HANDOFF_MESSAGES.received, accepted: true, reasons: [] }
    : { type: HANDOFF_MESSAGES.received, accepted: false, reasons: outcome.reasons };
}

/**
 * The bookmarklet's message, or null for anything else: a message from any origin but YouTube's, or of a shape the
 * hand-off does not have. A `list` message's payload is not checked here; the Worker does that.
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
